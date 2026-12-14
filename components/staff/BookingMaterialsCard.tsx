import React, { useCallback, useMemo, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { AppText as Text } from '@/components/ui/AppText';
import { darkColors, fontSize } from '@/constants/theme';
import { staffApiFetch } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';

interface MaterialsResponse {
  data: {
    memos: {
      id: number;
      memo_number: string;
      status: string;
      items: { name: string; unit: string | null; qty_taken: number; qty_used: number | null; meters_used: number | null; car_part: string | null }[];
    }[];
    roll_usages: { id: number; roll_code: string | null; product: string | null; meters: number; note: string | null; by: string | null }[];
    roll_meters_total: number;
  };
}

const num = (value: number) => String(Math.round(value * 100) / 100).replace('.', ',');

/**
 * "Bahan terpakai" di detail booking (Fase 2 rombakan alur, 2026-11-28): memo barang dan pemakaian roll PPF/WF dalam satu tempat. Keduanya tetap
 * dua jalur terpisah; kartu ini hanya menggabungkan tampilannya per booking.
 */
export function BookingMaterialsCard({ bookingId }: { bookingId: number }) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const accentText = isDark ? '#ff6b8f' : '#cc1042';
  const [data, setData] = useState<MaterialsResponse['data'] | null>(null);

  useFocusEffect(
    useCallback(() => {
      staffApiFetch<MaterialsResponse>(`/api/staff/bookings/${bookingId}/materials`)
        .then((res) => setData(res.data))
        .catch(() => setData(null));
    }, [bookingId])
  );

  if (!data) return null;

  const empty = data.memos.length === 0 && data.roll_usages.length === 0;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Bahan terpakai</Text>
      </View>

      {empty ? <Text style={styles.muted}>Belum ada bahan tercatat.</Text> : null}

      {data.memos.map((memo) => (
        <View key={memo.id} style={styles.block}>
          <View style={styles.blockHead}>
            <Text style={styles.blockTitle}>Memo {memo.memo_number}</Text>
            <Text style={styles.pill}>{memo.status}</Text>
          </View>
          {memo.items.length === 0 ? <Text style={styles.muted}>Belum ada barang.</Text> : null}
          {memo.items.map((item, index) => (
            <Text key={index} style={styles.line} numberOfLines={2}>
              {item.name}{item.car_part ? ` (${item.car_part})` : ''} · {num(item.qty_taken)}{item.unit ? ` ${item.unit}` : ''}
              {item.meters_used !== null ? ` · ${num(item.meters_used)} m dipakai` : ''}
            </Text>
          ))}
        </View>
      ))}

      {data.roll_usages.length > 0 ? (
        <View style={styles.block}>
          <View style={styles.blockHead}>
            <Text style={styles.blockTitle}>Roll PPF/WF</Text>
            <Text style={styles.pill}>{num(data.roll_meters_total)} m</Text>
          </View>
          {data.roll_usages.map((usage) => (
            <Text key={usage.id} style={styles.line} numberOfLines={2}>
              {usage.roll_code ?? 'Roll'}{usage.product ? ` · ${usage.product}` : ''} · {num(usage.meters)} m
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  const card = isDark ? colors.surface : '#ffffff';
  const line = isDark ? colors.border : '#e8e8ee';

  return StyleSheet.create({
    section: { gap: 12, padding: 20, borderRadius: 22, backgroundColor: card, borderWidth: StyleSheet.hairlineWidth, borderColor: line },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    sectionTitle: { flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: colors.textPrimary },
    muted: { fontSize: 12, fontWeight: '500', color: colors.textMuted, lineHeight: 18 },
    block: { gap: 6, padding: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: line },
    blockHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    blockTitle: { flex: 1, fontSize: fontSize.sm + 1, fontWeight: '700', color: colors.textPrimary },
    pill: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
    line: { fontSize: 13, fontWeight: '500', color: colors.textSecondary, lineHeight: 19 },
  });
}
