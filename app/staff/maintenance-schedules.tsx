import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, FlatList, ActivityIndicator, RefreshControl, Alert } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { AppText as Text } from '@/components/ui/AppText';
import DateField, { todayKey } from '@/components/ui/DateField';
import { PressableScale } from '@/components/ui/PressableScale';
import { darkColors, fontSize, spacing } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { hapticSuccess, hapticError } from '@/lib/haptics';

type Row = {
  id: number;
  sequence: number;
  quota: number | null;
  scheduled_date: string;
  valid_until: string;
  status: string;
  warranty_code: string;
  customer_name: string | null;
  phone_number: string | null;
  car_plate: string | null;
  car_type: string | null;
};

function dayKey(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function pretty(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

// Maintenance PPF dari sisi staf (2026-12-18): jadwal tokonya yang belum diproses. Setelah pelanggan dihubungi dan setuju datang, staf memilih
// tanggal lalu Buatkan Booking (booking Menunggu, kategori Maintenance; pelanggan diberi tahu). Aturan tanggal, toko tutup, dan kapasitas dicek server.
export default function MaintenanceSchedulesScreen() {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark, insets.bottom), [colors, isDark, insets.bottom]);

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError(null);
    return staffApiFetch<{ data: Row[] }>('/api/staff/maintenance-schedules')
      .then((res) => setRows(res.data))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Gagal memuat jadwal maintenance.'))
      .finally(() => { setLoading(false); setRefreshing(false); });
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const open = (row: Row) => {
    if (openId === row.id) {
      setOpenId(null);
      return;
    }
    setOpenId(row.id);
    // Tanggal jadwal bila belum lewat, kalau sudah lewat mulai dari hari ini.
    setDate(row.scheduled_date > todayKey() ? row.scheduled_date : todayKey());
  };

  const book = (row: Row) => {
    if (!date || busy) return;
    Alert.alert('Buatkan Booking?', `Booking maintenance ${row.customer_name ?? ''} untuk ${pretty(date)}. Pelanggan diberi tahu.`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Buatkan',
        onPress: async () => {
          setBusy(true);
          try {
            await staffApiFetch(`/api/staff/maintenance-schedules/${row.id}/book`, { method: 'POST', body: JSON.stringify({ preferred_date: date }) });
            hapticSuccess();
            setOpenId(null);
            Alert.alert('Berhasil', 'Booking maintenance dibuat.');
            load();
          } catch (e) {
            hapticError();
            Alert.alert('Belum Berhasil', e instanceof ApiError ? e.message : 'Terjadi kesalahan, coba lagi.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/staff' as never))}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Kembali"
        >
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.title}>Jadwal Maintenance</Text>
      </View>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.lg }} /> : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <FlatList
        data={rows}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.accent} />}
        ListEmptyComponent={!loading && !error ? <Text style={styles.empty}>Tidak ada jadwal maintenance yang menunggu.</Text> : null}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Pressable style={styles.cardTop} onPress={() => open(item)} accessibilityRole="button" accessibilityState={{ expanded: openId === item.id }}>
              <View style={styles.cardText}>
                <Text style={styles.plate}>{item.car_plate ?? '-'}{item.car_type ? ` · ${item.car_type}` : ''}</Text>
                <Text style={styles.row}>{item.customer_name ?? '-'}{item.phone_number ? ` · ${item.phone_number}` : ''}</Text>
                <Text style={styles.meta}>
                  Maintenance ke-{item.sequence}{item.quota ? ` dari ${item.quota}` : ''} · jadwal {pretty(item.scheduled_date)} · berlaku sampai {pretty(item.valid_until)}
                </Text>
              </View>
              <Ionicons name={openId === item.id ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textMuted} />
            </Pressable>
            {openId === item.id ? (
              <View style={styles.form}>
                <Text style={styles.label}>Tanggal kedatangan</Text>
                <DateField value={date} onChange={setDate} placeholder="Pilih tanggal" minDate={dayKey(0)} maxDate={dayKey(30)} colors={colors} />
                <Text style={styles.hint}>Maksimal 30 hari ke depan. Toko tidak boleh tutup dan kapasitas harus cukup.</Text>
                <PressableScale style={[styles.submit, (busy || !date) && { opacity: 0.6 }]} disabled={busy || !date} onPress={() => book(item)} accessibilityRole="button">
                  {busy ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.submitText}>Buatkan Booking</Text>}
                </PressableScale>
              </View>
            ) : null}
          </View>
        )}
      />
    </SafeAreaView>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean, insetsBottom: number) {
  const screenBg = isDark ? colors.bg : '#f7f7f9';
  const card = isDark ? colors.surface : '#ffffff';
  const line = isDark ? colors.border : '#e8e8ee';
  const border = { borderWidth: StyleSheet.hairlineWidth, borderColor: line } as const;

  return StyleSheet.create({
    container: { flex: 1, backgroundColor: screenBg },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: spacing.md },
    backButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: card, ...border },
    title: { flex: 1, fontSize: 22, fontWeight: '700', letterSpacing: -0.4, color: colors.textPrimary },
    list: { paddingHorizontal: 20, paddingBottom: Math.max(insetsBottom, 24) + spacing.xl, gap: 12 },
    card: { padding: 18, borderRadius: 20, backgroundColor: card, gap: 12, ...border },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    cardText: { flex: 1, gap: 4 },
    plate: { fontSize: 17, fontWeight: '700', color: colors.textPrimary },
    row: { fontSize: fontSize.sm + 1, color: colors.textSecondary, lineHeight: 20 },
    meta: { fontSize: 12, fontWeight: '500', color: colors.textMuted, lineHeight: 18 },
    form: { gap: 8 },
    label: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
    hint: { fontSize: 12, color: colors.textMuted, lineHeight: 18 },
    submit: { height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent, marginTop: 4 },
    submitText: { color: '#ffffff', fontSize: fontSize.base, fontWeight: '600' },
    empty: { fontSize: fontSize.sm + 1, color: colors.textMuted, textAlign: 'center', paddingTop: spacing.xl },
    errorText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.danger, paddingHorizontal: 20, lineHeight: 20 },
  });
}
