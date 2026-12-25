import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { AppText as Text } from '@/components/ui/AppText';
import { darkColors, fontSize } from '@/constants/theme';
import { staffApiFetch } from '@/lib/staff-api';
import { useStaffAuth } from '@/lib/staff-auth-context';
import { useAppTheme } from '@/lib/theme-context';
import { CollapsibleSection } from '@/components/staff/CollapsibleSection';

interface Failure {
  id: number;
  part: string;
  status: string;
}

const STATUS_LABEL: Record<string, string> = {
  diajukan: 'Menunggu persetujuan',
  diverifikasi: 'Menunggu persetujuan',
  disetujui: 'Disetujui',
  diambil: 'Bahan diambil',
  ditolak: 'Ditolak',
  dibatalkan: 'Dibatalkan',
};

/** Gagal pasang PPF/WF di detail SPK (Fase 2c rombakan alur): daftar pengajuan booking ini dan tombol mengajukan baru. */
export function SpkFailureCard({ spkId, bookingId }: { spkId: number; bookingId: number }) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const accentText = isDark ? '#ff6b8f' : '#cc1042';
  const [items, setItems] = useState<Failure[] | null>(null);
  // Hanya admin, store manager, dan akses penuh yang menginput (2026-12-22).
  const canSubmit = !!useStaffAuth().staff?.can_submit_install_failure;

  useFocusEffect(
    useCallback(() => {
      staffApiFetch<{ data: Failure[] }>(`/api/staff/failures?booking_id=${bookingId}`)
        .then((res) => setItems(res.data ?? []))
        .catch(() => setItems(null));
    }, [bookingId])
  );

  // Akun tanpa akses gagal pasang (server menolak) tidak melihat kartu ini.
  if (items === null) return null;

  return (
    <CollapsibleSection icon="alert-circle-outline" title="Gagal pasang" meta={items.length > 0 ? `${items.length} pengajuan` : null} gap={12}>
      {items.length === 0 ? <Text style={styles.muted}>Belum ada pengajuan.</Text> : null}
      {items.map((item) => (
        <View key={item.id} style={styles.line}>
          <Text style={styles.lineText} numberOfLines={1}>{item.part}</Text>
          <Text style={[styles.pill, { color: item.status === 'diajukan' || item.status === 'diverifikasi' ? accentText : item.status === 'disetujui' || item.status === 'diambil' ? colors.success : item.status === 'ditolak' ? colors.danger : colors.textMuted }]}>{STATUS_LABEL[item.status] ?? item.status}</Text>
        </View>
      ))}

      {canSubmit ? (
        <Pressable style={styles.btn} onPress={() => router.push({ pathname: '/staff/failures/new', params: { spkId: String(spkId) } } as never)} accessibilityRole="button">
          <Text style={[styles.btnText, { color: accentText }]}>Ajukan gagal pasang</Text>
        </Pressable>
      ) : null}
    </CollapsibleSection>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  return StyleSheet.create({
    muted: { fontSize: 13, fontWeight: '500', color: colors.textMuted },
    line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    lineText: { flex: 1, fontSize: 13.5, fontWeight: '600', color: colors.textPrimary },
    pill: { fontSize: 12.5, fontWeight: '600' },
    btn: { alignItems: 'center', justifyContent: 'center', height: 48, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: isDark ? colors.border : '#e8e8ee' },
    btnText: { fontSize: 14, fontWeight: '600' },
  });
}
