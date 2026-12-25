import React, { useCallback, useMemo, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { AppText as Text } from '@/components/ui/AppText';
import { darkColors } from '@/constants/theme';
import { staffApiFetch } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';

interface Checklist {
  applies: boolean;
  items: { key: string; label: string; done: boolean; detail: string | null }[];
  awaiting_invoice: boolean;
  awaiting_invoice_reason: string | null;
}

/**
 * Checklist Selesai di detail booking (Fase 4 rombakan alur, 2026-11-29): apa yang menahan booking baru dari Selesai (SPK keluar, memo ditutup, invoice
 * terbit). Serah terima kini wajib setelah invoice lunas (tanpa pengecualian). Tidak tampil untuk booking lama atau saat aturan belum berlaku.
 */
export function CompletionChecklistCard({ bookingId }: { bookingId: number; onChanged?: () => void }) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [data, setData] = useState<Checklist | null>(null);

  const load = useCallback(() => {
    staffApiFetch<{ data: Checklist }>(`/api/staff/bookings/${bookingId}/completion-checklist`)
      .then((res) => setData(res.data))
      .catch(() => setData(null));
  }, [bookingId]);

  useFocusEffect(load);

  if (!data || !data.applies) return null;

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
    </View>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  const card = isDark ? colors.surface : '#ffffff';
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
  });
}
