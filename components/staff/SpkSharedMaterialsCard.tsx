import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { AppText as Text } from '@/components/ui/AppText';
import { darkColors, fontSize } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { hapticSuccess, hapticError, hapticLight } from '@/lib/haptics';
import { CollapsibleSection } from '@/components/staff/CollapsibleSection';

interface SharedItem {
  material_id: number;
  name: string;
  unit: string | null;
  cycle_id: number | null;
  booking_count: number | null;
  used: boolean;
}

interface Payload {
  editable: boolean;
  items: SharedItem[];
}

/**
 * Bahan pakai bersama di detail SPK (permintaan pemilik 2026-11-30): bahan yang tidak bisa diambil sedikit-sedikit (tabung semprot, clay). Installer
 * mencentang yang dipakai pekerjaan ini; sistem mencatat satu kemasan melayani berapa booking sampai habis dan membagi biayanya. Tidak tampil bila toko
 * tidak punya bahan bertanda "pakai bersama".
 */
export function SpkSharedMaterialsCard({ spkId }: { spkId: number }) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [data, setData] = useState<Payload | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(() => {
    staffApiFetch<{ data: Payload }>(`/api/staff/spks/${spkId}/shared-materials`)
      .then((res) => setData(res.data))
      .catch(() => setData(null));
  }, [spkId]);

  useFocusEffect(load);

  if (!data || data.items.length === 0) return null;

  const toggle = async (item: SharedItem) => {
    if (!data.editable || busy) return;
    hapticLight();
    setBusy(true);
    setMessage(null);

    const nextIds = data.items
      .filter((i) => (i.material_id === item.material_id ? !i.used : i.used))
      .map((i) => i.material_id);

    try {
      const res = await staffApiFetch<{ data: Payload }>(`/api/staff/spks/${spkId}/shared-materials`, { method: 'PUT', body: JSON.stringify({ material_ids: nextIds }) });
      setData(res.data);
      hapticSuccess();
    } catch (err) {
      hapticError();
      setMessage({ text: err instanceof ApiError ? err.message : 'Gagal menyimpan. Periksa koneksi internet.', ok: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <CollapsibleSection icon="color-fill-outline" title="Bahan Habis Pakai" meta={`${data.items.filter((i) => i.used).length}/${data.items.length}`} gap={10}>
      {busy ? <ActivityIndicator color={colors.accent} /> : null}

      {data.items.map((item) => (
        <Pressable
          key={item.material_id}
          style={[styles.row, !item.cycle_id && styles.rowOff]}
          disabled={!data.editable || busy || (!item.cycle_id && !item.used)}
          onPress={() => toggle(item)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: item.used, disabled: !data.editable || (!item.cycle_id && !item.used) }}
        >
          <Ionicons name={item.used ? 'checkbox' : 'square-outline'} size={24} color={item.used ? colors.accent : colors.textMuted} />
          <View style={styles.rowText}>
            <Text style={styles.name}>{item.name}</Text>
            {!item.cycle_id ? <Text style={styles.meta}>Belum ada kemasan yang diambil di toko ini</Text> : null}
          </View>
        </Pressable>
      ))}

      {!data.editable ? <Text style={styles.helper}>Booking sudah selesai, pilihan tidak bisa diubah.</Text> : null}
      {message ? <Text style={[styles.helper, { color: message.ok ? colors.textSecondary : colors.danger }]}>{message.text}</Text> : null}
    </CollapsibleSection>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  return StyleSheet.create({
    helper: { fontSize: 12, fontWeight: '500', color: colors.textMuted, lineHeight: 18 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
    rowOff: { opacity: 0.5 },
    rowText: { flex: 1, gap: 2 },
    name: { fontSize: 14.5, fontWeight: '700', color: colors.textPrimary },
    meta: { fontSize: 12, fontWeight: '500', color: colors.textSecondary },
  });
}
