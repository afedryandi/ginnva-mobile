import React, { useCallback, useMemo, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { AppText as Text } from '@/components/ui/AppText';
import { darkColors, fontSize } from '@/constants/theme';
import { staffApiFetch } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';

interface InvoiceStatus {
  exists: boolean;
  status: string | null;
  status_label: string;
  invoice_number?: string;
  total?: number;
  amount_paid?: number;
  remaining?: number;
}

const rupiah = (value: number) => `Rp${Math.round(value).toLocaleString('id-ID')}`;

/**
 * Status invoice booking di aplikasi staf, HANYA baca (Fase 3 rombakan alur, 2026-11-28): invoice dikelola di panel admin oleh spv finance dan akses
 * penuh. Kartu ini memberi tahu apa yang menahan booking (invoice belum ada, draf, belum lunas, atau lunas). Nominal hanya tampil untuk yang
 * mengelola invoice.
 */
export function BookingInvoiceCard({ bookingId }: { bookingId: number }) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const accentText = isDark ? '#ff6b8f' : '#cc1042';
  const [data, setData] = useState<InvoiceStatus | null>(null);

  useFocusEffect(
    useCallback(() => {
      staffApiFetch<{ data: InvoiceStatus }>(`/api/staff/bookings/${bookingId}/invoice`)
        .then((res) => setData(res.data))
        .catch(() => setData(null));
    }, [bookingId])
  );

  if (!data) return null;

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.title}>Invoice</Text>
        <Text style={styles.pill}>{data.status_label}</Text>
      </View>
      {data.invoice_number ? <Text style={styles.line}>{data.invoice_number}</Text> : null}
      {data.total !== undefined ? (
        <Text style={styles.line}>
          Total {rupiah(data.total)} · Terbayar {rupiah(data.amount_paid ?? 0)} · Sisa {rupiah(data.remaining ?? 0)}
        </Text>
      ) : null}
    </View>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  const card = isDark ? colors.surface : '#ffffff';
  const line = isDark ? colors.border : '#e8e8ee';

  return StyleSheet.create({
    section: { gap: 8, padding: 20, borderRadius: 22, backgroundColor: card, borderWidth: StyleSheet.hairlineWidth, borderColor: line },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    title: { flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: colors.textPrimary },
    pill: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
    line: { fontSize: 13, fontWeight: '500', color: colors.textSecondary, lineHeight: 19 },
  });
}
