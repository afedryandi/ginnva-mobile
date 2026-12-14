import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { AppText as Text, AppTextInput } from '@/components/ui/AppText';
import { darkColors, fontSize } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { hapticSuccess, hapticError } from '@/lib/haptics';

interface Extension {
  id: number;
  from_days: number;
  to_days: number;
  paused_dates: string[];
  proposed_end_date: string;
  reason: string | null;
  requested_by: string | null;
  status: string;
  can_decide: boolean;
  can_cancel: boolean;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const shortDate = (key: string) => {
  const [, m, d] = key.split('-').map(Number);

  return `${d} ${MONTHS[m - 1]}`;
};

/**
 * Usulan perpanjangan pengerjaan yang melewati hari penuh (keputusan pemilik 2026-11-28): installer mengusulkan dari SPK, store manager menyetujui atau
 * menolak di sini. Hanya usulan yang masih menunggu yang tampil; tidak tampil sama sekali bila tidak ada.
 */
export function DurationExtensionCard({ bookingId, onChanged }: { bookingId: number; onChanged?: () => void }) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [items, setItems] = useState<Extension[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(() => {
    staffApiFetch<{ data: Extension[] }>(`/api/staff/duration-extensions?booking_id=${bookingId}&status=menunggu`)
      .then((res) => setItems(res.data ?? []))
      .catch(() => setItems([]));
  }, [bookingId]);

  useFocusEffect(load);

  if (items.length === 0) return null;

  const act = async (item: Extension, action: 'approve' | 'reject' | 'cancel', body?: object) => {
    setBusy(item.id);
    try {
      await staffApiFetch(`/api/staff/duration-extensions/${item.id}/${action}`, { method: 'POST', body: JSON.stringify(body ?? {}) });
      hapticSuccess();
      setRejecting(null);
      setReason('');
      load();
      onChanged?.();
    } catch (err) {
      hapticError();
      Alert.alert('Tidak berhasil', err instanceof ApiError ? err.message : 'Periksa koneksi internet.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.title}>Usulan perpanjangan</Text>
      </View>

      {items.map((item) => (
        <View key={item.id} style={styles.block}>
          <Text style={styles.main}>{item.from_days} menjadi {item.to_days} hari kerja, selesai sekitar {shortDate(item.proposed_end_date)}</Text>
          {item.paused_dates.length > 0 ? <Text style={styles.meta}>Hari penuh dilewati: {item.paused_dates.map(shortDate).join(', ')}. Mobil tetap di toko.</Text> : null}
          <Text style={styles.meta}>Diusulkan {item.requested_by ?? '-'}{item.reason ? `: ${item.reason}` : ''}</Text>

          {rejecting === item.id ? (
            <View style={styles.form}>
              <AppTextInput style={styles.input} placeholder="Alasan penolakan" placeholderTextColor={colors.textMuted} value={reason} onChangeText={setReason} maxLength={500} />
              <View style={styles.row}>
                <Pressable style={styles.ghost} onPress={() => { setRejecting(null); setReason(''); }} accessibilityRole="button"><Text style={styles.ghostText}>Batal</Text></Pressable>
                <Pressable style={[styles.danger, !reason.trim() && { opacity: 0.5 }]} disabled={!reason.trim() || busy === item.id} onPress={() => act(item, 'reject', { reason: reason.trim() })} accessibilityRole="button">
                  <Text style={styles.primaryText}>Tolak</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.row}>
              {item.can_decide ? (
                <>
                  <Pressable style={styles.primary} disabled={busy === item.id} onPress={() => act(item, 'approve')} accessibilityRole="button">
                    {busy === item.id ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.primaryText}>Setujui</Text>}
                  </Pressable>
                  <Pressable style={styles.ghost} onPress={() => setRejecting(item.id)} accessibilityRole="button"><Text style={styles.ghostText}>Tolak</Text></Pressable>
                </>
              ) : null}
              {item.can_cancel ? (
                <Pressable style={styles.ghost} disabled={busy === item.id} onPress={() => act(item, 'cancel')} accessibilityRole="button"><Text style={styles.ghostText}>Batalkan</Text></Pressable>
              ) : null}
              {!item.can_decide && !item.can_cancel ? <Text style={styles.meta}>Menunggu persetujuan store manager.</Text> : null}
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  const card = isDark ? colors.surface : '#ffffff';
  const chipBg = isDark ? colors.surfaceElevated : '#efeff4';
  const line = isDark ? colors.border : '#e8e8ee';

  return StyleSheet.create({
    section: { gap: 10, padding: 20, borderRadius: 22, backgroundColor: card, borderWidth: StyleSheet.hairlineWidth, borderColor: line },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    title: { flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: colors.textPrimary },
    block: { gap: 6, padding: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: line },
    main: { fontSize: 14, fontWeight: '700', color: colors.textPrimary, lineHeight: 20 },
    meta: { fontSize: 12.5, fontWeight: '500', color: colors.textSecondary, lineHeight: 18 },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
    form: { gap: 8 },
    input: { minHeight: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: chipBg, color: colors.textPrimary, fontSize: fontSize.sm + 1 },
    primary: { paddingHorizontal: 18, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    primaryText: { fontSize: 13.5, fontWeight: '600', color: '#ffffff' },
    danger: { paddingHorizontal: 18, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.danger },
    ghost: { paddingHorizontal: 18, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: chipBg },
    ghostText: { fontSize: 13.5, fontWeight: '600', color: colors.textSecondary },
  });
}
