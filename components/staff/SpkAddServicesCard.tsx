import React, { useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText as Text } from '@/components/ui/AppText';
import { darkColors, fontSize } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { hapticSuccess, hapticError, hapticLight } from '@/lib/haptics';
import { CollapsibleSection } from '@/components/staff/CollapsibleSection';

export interface SpkServicesInfo {
  current: { key: string; label: string }[];
  addable: { key: string; label: string }[];
  can_add: boolean;
}

/**
 * Tambah Layanan di SPK: pelanggan menambah pekerjaan saat datang ke toko (mis. booking PPF jadi PPF + Kaca Film). Layanan ditulis ke booking,
 * Uraian Pekerjaan ikut menyesuaikan, dan baris invoice draf bertambah. Hanya menambah. Tampil hanya untuk store manager, leader installer, dan
 * akses penuh (server yang menentukan lewat can_add).
 */
export function SpkAddServicesCard({ spkId, info, onAdded }: { spkId: number; info: SpkServicesInfo | null | undefined; onAdded: () => void }) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const accentText = isDark ? '#ff6b8f' : '#cc1042';

  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!info || !info.can_add) return null;

  const toggle = (key: string) => {
    hapticLight();
    setError(null);
    setPicked((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]));
  };

  const submit = async () => {
    setSaving(true);
    setError(null);

    try {
      const res = await staffApiFetch<{ message?: string; warnings?: string[]; invoice_note?: string | null }>(`/api/staff/spks/${spkId}/services`, {
        method: 'POST',
        body: JSON.stringify({ services: picked }),
      });
      hapticSuccess();
      setOpen(false);
      setPicked([]);
      onAdded();

      const notes = [...(res.warnings ?? []), ...(res.invoice_note ? [res.invoice_note] : [])];
      Alert.alert('Layanan ditambahkan', notes.length > 0 ? notes.join('\n\n') : res.message ?? 'Layanan ditambahkan ke booking.');
    } catch (err) {
      hapticError();
      setError(err instanceof ApiError ? err.message : 'Gagal menambah layanan. Periksa koneksi internet.');
    } finally {
      setSaving(false);
    }
  };

  const confirm = () => {
    if (picked.length === 0 || saving) return;

    const names = info.addable.filter((s) => picked.includes(s.key)).map((s) => s.label).join(', ');

    Alert.alert(
      'Tambah layanan?',
      `${names} ditambahkan ke booking ini. Layanan tidak bisa dikurangi dari sini, dan harganya perlu diisi di invoice.`,
      [{ text: 'Batal', style: 'cancel' }, { text: 'Tambahkan', onPress: submit }],
    );
  };

  return (
    <CollapsibleSection icon="add-circle-outline" title="Layanan Booking" meta={`${info.current.length} layanan`}>
      <View style={styles.chips}>
        {info.current.map((s) => (
          <View key={s.key} style={styles.chip}>
            <Text style={styles.chipText}>{s.label}</Text>
          </View>
        ))}
      </View>

      {!open ? (
        <Pressable style={styles.openBtn} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Tambah layanan">
          <Ionicons name="add" size={18} color={accentText} />
          <Text style={[styles.openText, { color: accentText }]}>Tambah Layanan</Text>
        </Pressable>
      ) : (
        <>
          <Text style={styles.helper}>Pelanggan menambah pekerjaan saat datang? Pilih layanannya. Setelah ini periksa Lama Pengerjaan dan isi harga di invoice.</Text>
          {info.addable.map((s) => {
            const on = picked.includes(s.key);

            return (
              <Pressable key={s.key} style={styles.checkRow} onPress={() => toggle(s.key)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                <View style={[styles.checkBox, on && styles.checkBoxOn]}>{on ? <Ionicons name="checkmark" size={16} color="#ffffff" /> : null}</View>
                <Text style={styles.checkLabel}>{s.label}</Text>
              </Pressable>
            );
          })}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <Pressable style={styles.cancelBtn} onPress={() => { setOpen(false); setPicked([]); setError(null); }} accessibilityRole="button">
              <Text style={styles.cancelText}>Batal</Text>
            </Pressable>
            <Pressable style={[styles.saveBtn, (picked.length === 0 || saving) && { opacity: 0.5 }]} disabled={picked.length === 0 || saving} onPress={confirm} accessibilityRole="button">
              {saving ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.saveText}>Tambahkan</Text>}
            </Pressable>
          </View>
        </>
      )}
    </CollapsibleSection>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  const chipBg = isDark ? colors.surfaceElevated : '#efeff4';

  return StyleSheet.create({
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 12, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: chipBg },
    chipText: { fontSize: 12.5, fontWeight: '700', color: colors.textSecondary },
    helper: { fontSize: 12, fontWeight: '500', color: colors.textMuted, lineHeight: 18 },
    openBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, borderRadius: 14, backgroundColor: colors.accentSoft },
    openText: { fontSize: 14, fontWeight: '700' },
    checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
    checkBox: { width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.textMuted },
    checkBoxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    checkLabel: { flex: 1, fontSize: fontSize.sm + 1, fontWeight: '600', color: colors.textPrimary },
    error: { fontSize: 13, fontWeight: '600', lineHeight: 19, color: colors.danger },
    actions: { flexDirection: 'row', gap: 10 },
    cancelBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 48, borderRadius: 24, backgroundColor: chipBg },
    cancelText: { fontSize: fontSize.sm + 1, fontWeight: '700', color: colors.textSecondary },
    saveBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 48, borderRadius: 24, backgroundColor: colors.accent },
    saveText: { fontSize: fontSize.sm + 1, fontWeight: '700', color: '#ffffff' },
  });
}
