import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText as Text } from '@/components/ui/AppText';
import { useAppTheme } from '@/lib/theme-context';
import { SPLIT_LIST_WIDTH, useIsSplit } from '@/lib/split-layout';

/**
 * Pembungkus dua panel untuk layar daftar staf di tablet lanskap: `children` (daftar) di kiri, `detail` di kanan. Di layar sempit hanya `children`
 * yang tampil, jadi perilaku ponsel tidak berubah. Detail yang kosong menampilkan petunjuk memilih item.
 */
export function SplitPane({ children, detail, emptyText = 'Pilih item di daftar untuk melihat detailnya.' }: { children: React.ReactNode; detail: React.ReactNode | null; emptyText?: string }) {
  const split = useIsSplit();
  const { colors } = useAppTheme();

  if (!split) return <>{children}</>;

  return (
    <View style={styles.row}>
      <View style={[styles.left, { width: SPLIT_LIST_WIDTH, borderColor: colors.border }]}>{children}</View>
      <View style={[styles.right, { backgroundColor: colors.bg }]}>
        {detail ?? (
          <View style={styles.empty}>
            <Ionicons name="albums-outline" size={44} color={colors.textMuted} />
            <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: 'center' }}>{emptyText}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row' },
  left: { borderRightWidth: StyleSheet.hairlineWidth },
  right: { flex: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
});
