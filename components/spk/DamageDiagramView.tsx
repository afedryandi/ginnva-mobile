import React, { useMemo } from 'react';
import { View, StyleSheet, Image } from 'react-native';
import { darkColors } from '@/constants/theme';
import { AppText as Text } from '@/components/ui/AppText';

export interface DamageMarkView {
  x_percent: number;
  y_percent: number;
  code: string;
  label?: string;
  note?: string | null;
}

// Rasio asli gambar assets/images/car-diagram-top.png (sama dengan DamageDiagram milik staf).
const DIAGRAM_ASPECT_RATIO = 1120 / 1400;

const CODE_COLORS: Record<string, string> = {
  C: '#ef4444',
  B: '#f97316',
  P: '#eab308',
  G: '#3b82f6',
  M: '#8b5cf6',
  OS: '#22c55e',
};

// Versi hanya-baca diagram kondisi kendaraan untuk pelanggan (2026-11-27): gambar tampak atas, titik kerusakan, dan daftar
// keterangannya. Tanpa gestur dan tanpa kontrol tambah/hapus titik seperti di layar staf.
export default function DamageDiagramView({ marks, colors }: { marks: DamageMarkView[]; colors: typeof darkColors }) {
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Ringkasan jumlah titik per jenis kerusakan (mis. Cat Luka/Belang: 3), bukan satu baris per titik.
  const summary = useMemo(() => {
    const byCode = new Map<string, { code: string; label: string; count: number }>();
    marks.forEach((m) => {
      const row = byCode.get(m.code) ?? { code: m.code, label: m.label ?? m.code, count: 0 };
      row.count += 1;
      byCode.set(m.code, row);
    });

    return Array.from(byCode.values());
  }, [marks]);

  return (
    <View style={styles.root}>
      <View style={styles.diagramBox}>
        <Image source={require('@/assets/images/car-diagram-top.png')} style={styles.image} resizeMode="contain" />
        {marks.map((m, index) => (
          <View
            key={index}
            style={[styles.markDot, { left: `${m.x_percent}%`, top: `${m.y_percent}%`, backgroundColor: CODE_COLORS[m.code] ?? '#666' }]}
            pointerEvents="none"
          >
            <Text style={styles.markDotText}>{m.code}</Text>
          </View>
        ))}
      </View>

      {summary.length === 0 ? (
        <Text style={styles.empty}>Tidak ada titik kerusakan yang dicatat saat kendaraan masuk.</Text>
      ) : (
        <View style={styles.list}>
          {summary.map((s) => (
            <View key={s.code} style={styles.listRow}>
              <View style={[styles.listDot, { backgroundColor: CODE_COLORS[s.code] ?? '#666' }]}>
                <Text style={styles.listDotText}>{s.code}</Text>
              </View>
              <Text style={styles.listLabel}>{s.label}</Text>
              <Text style={styles.listCount}>{s.count}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function createStyles(colors: typeof darkColors) {
  const isDark = colors.bg === darkColors.bg;

  return StyleSheet.create({
    root: { gap: 14 },
    diagramBox: {
      width: '100%',
      aspectRatio: DIAGRAM_ASPECT_RATIO,
      backgroundColor: '#ffffff',
      borderRadius: 20,
      borderWidth: 1,
      borderColor: isDark ? colors.border : '#e8e8ee',
      overflow: 'hidden',
    },
    image: { width: '100%', height: '100%' },
    markDot: {
      position: 'absolute',
      width: 18,
      height: 18,
      marginLeft: -9,
      marginTop: -9,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: '#ffffff',
    },
    markDotText: { color: '#ffffff', fontSize: 7, fontWeight: '800' },
    empty: { fontSize: 13, fontWeight: '500', color: colors.textMuted, lineHeight: 20 },
    list: { gap: 10 },
    listRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    listDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    listDotText: { color: '#ffffff', fontSize: 11, fontWeight: '800' },
    listLabel: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.textPrimary },
    listCount: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  });
}
