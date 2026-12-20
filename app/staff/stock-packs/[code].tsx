import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { AppText as Text } from '@/components/ui/AppText';
import { darkColors, fontSize, spacing } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import { useAppTheme } from '@/lib/theme-context';

type Pack = {
  code: string;
  status: 'baru' | 'diambil' | 'dibuka' | 'habis';
  status_label: string;
  raw_material: { id: number; name: string | null; unit: string | null };
  received_date: string | null;
  opened_at: string | null;
  taken_at: string | null;
  finished_at: string | null;
  taken_by: { id: number; name: string } | null;
  can_take: boolean;
  can_return: boolean;
  can_finish: boolean;
  events?: { event: string; label: string; by: string | null; note: string | null; at: string | null }[];
};

function fmt(iso: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Hasil scan label kemasan bernomor (Bahan Pakai Bersama). Hanya status: Baru, Sedang Dibawa, Dibuka (pakai dulu), Habis. Tanpa angka sisa.
export default function StockPackScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark, insets.bottom), [colors, isDark, insets.bottom]);

  const [pack, setPack] = useState<Pack | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    return staffApiFetch<{ data: Pack }>(`/api/staff/stock-packs/${encodeURIComponent(String(code))}`)
      .then((res) => setPack(res.data))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Gagal memuat kemasan.'))
      .finally(() => setLoading(false));
  }, [code]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (action: 'take' | 'return' | 'finish') => {
    if (busy || !pack) return;
    setBusy(true);
    try {
      const res = await staffApiFetch<{ data: Pack }>(`/api/staff/stock-packs/${encodeURIComponent(pack.code)}/${action}`, { method: 'POST' });
      setPack(res.data);
      hapticSuccess();
    } catch (e) {
      hapticError();
      Alert.alert('Gagal', e instanceof ApiError ? e.message : 'Gagal menyimpan.');
    } finally {
      setBusy(false);
    }
  };

  const confirmFinish = () => {
    Alert.alert('Tandai habis?', 'Kemasan ini dicatat sudah habis dan tidak muncul lagi di daftar pakai dulu.', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Tandai Habis', style: 'destructive', onPress: () => run('finish') },
    ]);
  };

  const statusColor = pack?.status === 'dibuka' ? colors.accent : pack?.status === 'habis' ? colors.textMuted : colors.textSecondary;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back} hitSlop={8} accessibilityRole="button" accessibilityLabel="Kembali">
          <Ionicons name="chevron-back" size={22} color={colors.textSecondary} />
        </Pressable>
        <Text style={styles.title}>Kemasan {code}</Text>
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={colors.accent} />
      ) : error || !pack ? (
        <View style={styles.center}>
          <Text style={styles.sub}>{error ?? 'Kemasan tidak ditemukan.'}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.card}>
            <Text style={styles.name}>{pack.raw_material.name}</Text>
            <Text style={[styles.status, { color: statusColor }]}>{pack.status_label}</Text>
            {pack.status === 'dibuka' ? <Text style={styles.hint}>Sudah pernah dibuka. Pakai kemasan ini lebih dulu sebelum yang baru.</Text> : null}
            <View style={styles.row}><Text style={styles.label}>Diterima</Text><Text style={styles.value}>{pack.received_date ? fmt(pack.received_date) : '-'}</Text></View>
            <View style={styles.row}><Text style={styles.label}>Pertama dibuka</Text><Text style={styles.value}>{fmt(pack.opened_at)}</Text></View>
            {pack.taken_by ? <View style={styles.row}><Text style={styles.label}>Dibawa oleh</Text><Text style={styles.value}>{pack.taken_by.name}</Text></View> : null}
            {pack.finished_at ? <View style={styles.row}><Text style={styles.label}>Habis</Text><Text style={styles.value}>{fmt(pack.finished_at)}</Text></View> : null}
          </View>

          <View style={styles.actions}>
            {pack.can_take ? (
              <Pressable style={[styles.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => run('take')} accessibilityRole="button">
                <Text style={styles.btnText}>Ambil Kemasan Ini</Text>
              </Pressable>
            ) : null}
            {pack.can_return ? (
              <Pressable style={[styles.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => run('return')} accessibilityRole="button">
                <Text style={styles.btnText}>Kembalikan ke Gudang</Text>
              </Pressable>
            ) : null}
            {pack.can_finish ? (
              <Pressable style={[styles.btnGhost, busy && { opacity: 0.6 }]} disabled={busy} onPress={confirmFinish} accessibilityRole="button">
                <Text style={[styles.btnText, { color: colors.danger }]}>Tandai Habis</Text>
              </Pressable>
            ) : null}
          </View>

          {pack.events && pack.events.length > 0 ? (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Riwayat</Text>
              {pack.events.map((e, i) => (
                <View key={`${e.event}-${i}`} style={styles.event}>
                  <Text style={styles.value}>{e.label}{e.by ? ` · ${e.by}` : ''}</Text>
                  <Text style={styles.sub}>{fmt(e.at)}{e.note ? ` · ${e.note}` : ''}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean, bottom: number) {
  const line = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)';
  const card = isDark ? 'rgba(255,255,255,0.05)' : '#ffffff';

  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: spacing.md, paddingVertical: 10 },
    back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
    title: { fontSize: fontSize.lg, fontWeight: '700', color: colors.textPrimary },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
    content: { padding: spacing.md, gap: 12, paddingBottom: bottom + 24 },
    card: { backgroundColor: card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: line, padding: 16, gap: 8 },
    name: { fontSize: fontSize.lg, fontWeight: '700', color: colors.textPrimary },
    status: { fontSize: fontSize.base, fontWeight: '700' },
    hint: { fontSize: fontSize.sm, color: colors.textSecondary },
    row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
    label: { fontSize: fontSize.sm, color: colors.textMuted },
    value: { fontSize: fontSize.sm, color: colors.textPrimary, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
    sub: { fontSize: fontSize.sm, color: colors.textSecondary },
    sectionTitle: { fontSize: fontSize.base, fontWeight: '700', color: colors.textPrimary },
    event: { gap: 2, paddingVertical: 4 },
    actions: { gap: 10 },
    btn: { height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    btnGhost: { height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: line },
    btnText: { color: '#ffffff', fontWeight: '700', fontSize: fontSize.base },
  });
}
