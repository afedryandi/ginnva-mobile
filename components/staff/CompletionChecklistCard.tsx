import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { AppText as Text, AppTextInput } from '@/components/ui/AppText';
import { darkColors, fontSize } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { hapticSuccess, hapticError } from '@/lib/haptics';

interface Checklist {
  applies: boolean;
  items: { key: string; label: string; done: boolean; detail: string | null }[];
  awaiting_invoice: boolean;
  awaiting_invoice_reason: string | null;
  can_record_handover_without_invoice: boolean;
}

/**
 * Checklist Selesai di detail booking (Fase 4 rombakan alur, 2026-11-29): apa yang menahan booking baru dari Selesai (SPK keluar, memo ditutup, invoice
 * terbit), dan pengecualian "serah terima dulu, bayar menyusul" untuk store manager. Tidak tampil untuk booking lama atau saat aturan belum berlaku.
 */
export function CompletionChecklistCard({ bookingId, onChanged }: { bookingId: number; onChanged?: () => void }) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [data, setData] = useState<Checklist | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    staffApiFetch<{ data: Checklist }>(`/api/staff/bookings/${bookingId}/completion-checklist`)
      .then((res) => setData(res.data))
      .catch(() => setData(null));
  }, [bookingId]);

  useFocusEffect(load);

  if (!data || !data.applies) return null;

  const submit = async () => {
    if (reason.trim().length < 5 || saving) return;
    setSaving(true);
    try {
      await staffApiFetch(`/api/staff/bookings/${bookingId}/handover-without-invoice`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      hapticSuccess();
      setAsking(false);
      setReason('');
      load();
      onChanged?.();
    } catch (err) {
      hapticError();
      Alert.alert('Tidak berhasil', err instanceof ApiError ? err.message : 'Periksa koneksi internet.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.title}>Checklist selesai</Text>
      </View>

      {data.items.map((item) => (
        <View key={item.key} style={styles.row}>
          <Ionicons name={item.done ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={item.done ? colors.success : colors.textMuted} />
          <Text style={[styles.label, item.done && { color: colors.textSecondary }]}>{item.label}{item.detail ? ` · ${item.detail}` : ''}</Text>
        </View>
      ))}

      {data.awaiting_invoice ? (
        <View style={styles.notice}>
          <Text style={styles.noticeTitle}>Menunggu invoice</Text>
          <Text style={styles.noticeText}>Unit sudah diserahkan{data.awaiting_invoice_reason ? `: ${data.awaiting_invoice_reason}` : ''}. Selesai terbuka setelah spv finance menerbitkan invoice.</Text>
        </View>
      ) : null}

      {data.can_record_handover_without_invoice ? (
        asking ? (
          <View style={styles.form}>
            <AppTextInput style={styles.input} placeholder="Alasan serah terima sebelum invoice terbit" placeholderTextColor={colors.textMuted} value={reason} onChangeText={setReason} maxLength={500} multiline />
            <View style={styles.buttons}>
              <Pressable style={styles.ghost} onPress={() => { setAsking(false); setReason(''); }} accessibilityRole="button"><Text style={styles.ghostText}>Batal</Text></Pressable>
              <Pressable style={[styles.primary, (reason.trim().length < 5 || saving) && { opacity: 0.5 }]} disabled={reason.trim().length < 5 || saving} onPress={submit} accessibilityRole="button">
                {saving ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.primaryText}>Catat serah terima</Text>}
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable style={styles.ghostWide} onPress={() => setAsking(true)} accessibilityRole="button">
            <Text style={styles.ghostText}>Serah terima dulu, invoice menyusul</Text>
          </Pressable>
        )
      ) : null}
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
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    label: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
    notice: { gap: 2, padding: 12, borderRadius: 14, backgroundColor: colors.warningBg },
    noticeTitle: { fontSize: 13, fontWeight: '600', color: colors.warning },
    noticeText: { fontSize: 12.5, fontWeight: '500', color: colors.textSecondary, lineHeight: 18 },
    form: { gap: 10 },
    input: { minHeight: 70, paddingHorizontal: 14, paddingTop: 12, borderRadius: 14, backgroundColor: chipBg, color: colors.textPrimary, fontSize: fontSize.sm + 1, textAlignVertical: 'top' },
    buttons: { flexDirection: 'row', gap: 8 },
    primary: { flex: 1, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    primaryText: { fontSize: 13.5, fontWeight: '600', color: '#ffffff' },
    ghost: { paddingHorizontal: 18, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: chipBg },
    ghostWide: { height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: chipBg },
    ghostText: { fontSize: 13.5, fontWeight: '600', color: colors.textSecondary },
  });
}
