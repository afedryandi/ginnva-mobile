import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, FlatList, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { AppText as Text } from '@/components/ui/AppText';
import { darkColors, fontSize, spacing } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';

type Row = {
  booking_id: number;
  permit_number: string;
  vehicle_plate: string | null;
  vehicle_name: string | null;
  pickup_name: string;
  pickup_relation_label: string;
  expires_at: string | null;
};

function formatTime(iso: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// Daftar mobil di toko yang punya surat izin keluar berlaku. Penjaga memilih mobil, lalu memasukkan kode dari pengambil di layar
// berikutnya. Tidak butuh menu Booking: hak dicek server (User::canVerifyAnyExitPermit).
export default function ExitPermitListScreen() {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark, insets.bottom), [colors, isDark, insets.bottom]);

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    return staffApiFetch<{ data: Row[] }>('/api/staff/exit-permits')
      .then((res) => setRows(res.data))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Gagal memuat daftar izin keluar.'))
      .finally(() => { setLoading(false); setRefreshing(false); });
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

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
        <Text style={styles.title}>Izin Keluar Kendaraan</Text>
      </View>

      {loading ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.lg }} /> : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <FlatList
        data={rows}
        keyExtractor={(r) => r.permit_number}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.accent} />}
        ListEmptyComponent={!loading && !error ? <Text style={styles.empty}>Belum ada mobil dengan surat izin keluar yang berlaku.</Text> : null}
        renderItem={({ item }) => (
          <Pressable
            style={styles.card}
            onPress={() => router.push({ pathname: '/staff/bookings/exit-permit', params: { bookingId: String(item.booking_id) } } as never)}
            accessibilityRole="button"
          >
            <View style={styles.cardText}>
              <Text style={styles.plate}>{item.vehicle_plate ?? '-'}</Text>
              {item.vehicle_name ? <Text style={styles.row}>{item.vehicle_name}</Text> : null}
              <Text style={styles.row}>Pengambil: {item.pickup_name} ({item.pickup_relation_label})</Text>
              <Text style={styles.meta}>{item.permit_number} · berlaku sampai {formatTime(item.expires_at)}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>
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
    card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, borderRadius: 20, backgroundColor: card, ...border },
    cardText: { flex: 1, gap: 4 },
    plate: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
    row: { fontSize: fontSize.sm + 1, color: colors.textSecondary, lineHeight: 20 },
    meta: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
    empty: { fontSize: fontSize.sm + 1, color: colors.textMuted, textAlign: 'center', paddingTop: spacing.xl },
    errorText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.danger, paddingHorizontal: 20, lineHeight: 20 },
  });
}
