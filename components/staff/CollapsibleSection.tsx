import React, { useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText as Text } from '@/components/ui/AppText';
import { darkColors, fontSize } from '@/constants/theme';
import { useAppTheme } from '@/lib/theme-context';
import { hapticLight } from '@/lib/haptics';

interface Props {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  /** Keterangan kecil di kanan judul (mis. "2/5" atau "3 bagian"); tetap terlihat saat kartu ditutup. */
  meta?: string | null;
  /** Terbuka saat pertama tampil; sesudahnya mengikuti ketukan pengguna. */
  defaultOpen?: boolean;
  /** Bagian ini masih kosong dan perlu diisi: tampil ikon peringatan di kanan judul supaya tidak terlewat. */
  needsAttention?: boolean;
  /** Jarak antar isi kartu. */
  gap?: number;
  children: React.ReactNode;
}

/**
 * Kartu bagian di Detail SPK yang bisa dibuka/ditutup lewat ketukan di judulnya, supaya halaman tidak terlalu panjang. Isi yang ditutup hanya
 * disembunyikan: keadaan (isian, pilihan) tetap disimpan oleh komponen pemanggil.
 */
export function CollapsibleSection({ icon, title, meta, needsAttention = false, defaultOpen = false, gap = 14, children }: Props) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [open, setOpen] = useState(defaultOpen);

  return (
    <View style={[styles.section, { gap }]}>
      <Pressable
        style={styles.header}
        onPress={() => { hapticLight(); setOpen((o) => !o); }}
        accessibilityRole="button"
        accessibilityLabel={`${title}${needsAttention ? ', belum diisi' : ''}, ${open ? 'tutup' : 'buka'}`}
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.title}>{title}</Text>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
        {needsAttention ? <Ionicons name="alert-circle" size={20} color={colors.warning} /> : null}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  const card = isDark ? colors.surface : '#ffffff';
  const line = isDark ? colors.border : '#e8e8ee';

  return StyleSheet.create({
    section: { padding: 18, borderRadius: 22, backgroundColor: card, borderWidth: StyleSheet.hairlineWidth, borderColor: line },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28 },
    title: { flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: colors.textPrimary },
    meta: { fontSize: 13, fontWeight: '500', color: colors.textMuted, fontVariant: ['tabular-nums'] },
  });
}
