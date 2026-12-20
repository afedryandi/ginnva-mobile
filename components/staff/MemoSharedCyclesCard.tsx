import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ActivityIndicator, TextInput } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { AppText as Text } from '@/components/ui/AppText';
import { darkColors } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { hapticSuccess, hapticError, hapticLight } from '@/lib/haptics';
import { CollapsibleSection } from '@/components/staff/CollapsibleSection';

interface BookingRef { id: number; booking_number: string; customer_name: string | null; vehicle_plate: string | null }
interface Cycle { id: number; material: string | null; is_open: boolean; bookings: BookingRef[] }

const label = (b: BookingRef) => `${b.booking_number} · ${b.customer_name ?? '-'}${b.vehicle_plate ? ` · ${b.vehicle_plate}` : ''}`;

/**
 * Booking yang dilayani kemasan bahan pakai bersama (tabung semprot, clay), diatur admin dari memo (keputusan pemilik 2026-12-19; dulu dicentang di SPK).
 * Booking pada memo otomatis ikut. Daftar terkunci setelah kemasan habis supaya biaya per booking tidak berubah. Tidak tampil bila memo tak punya bahan itu.
 */
export function MemoSharedCyclesCard({ memoId, canEdit }: { memoId: number; canEdit: boolean }) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<BookingRef[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    staffApiFetch<{ data: Cycle[] }>(`/api/staff/memos/${memoId}/shared-cycles`).then((res) => setCycles(res.data)).catch(() => setCycles([]));
  }, [memoId]);

  useFocusEffect(load);

  const loadOptions = useCallback(async (q: string) => {
    try {
      const res = await staffApiFetch<{ data: BookingRef[] }>(`/api/staff/memos/${memoId}/shared-cycles/booking-options?search=${encodeURIComponent(q)}`);
      setOptions(res.data);
    } catch {
      setOptions([]);
    }
  }, [memoId]);

  if (cycles.length === 0) return null;

  const save = async (cycle: Cycle, ids: number[]) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await staffApiFetch(`/api/staff/memos/${memoId}/shared-cycles/${cycle.id}/bookings`, { method: 'PUT', body: JSON.stringify({ booking_ids: ids }) });
      hapticSuccess();
      load();
    } catch (err) {
      hapticError();
      setMessage(err instanceof ApiError ? err.message : 'Gagal menyimpan. Periksa koneksi internet.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <CollapsibleSection icon="color-fill-outline" title="Booking yang Dilayani" meta={`${cycles.reduce((n, c) => n + c.bookings.length, 0)}`} gap={10}>
      {busy ? <ActivityIndicator color={colors.accent} /> : null}

      {cycles.map((cycle) => (
        <View key={cycle.id} style={styles.block}>
          <Text style={styles.name}>{cycle.material}{cycle.is_open ? '' : ' · sudah habis'}</Text>
          {cycle.bookings.length === 0 ? <Text style={styles.helper}>Belum ada booking.</Text> : null}
          {cycle.bookings.map((b) => (
            <View key={b.id} style={styles.row}>
              <Text style={styles.rowText}>{label(b)}</Text>
              {canEdit && cycle.is_open ? (
                <Pressable hitSlop={8} disabled={busy} onPress={() => { hapticLight(); save(cycle, cycle.bookings.filter((x) => x.id !== b.id).map((x) => x.id)); }} accessibilityRole="button" accessibilityLabel="Hapus booking">
                  <Ionicons name="close-circle" size={22} color={colors.textMuted} />
                </Pressable>
              ) : null}
            </View>
          ))}

          {canEdit && cycle.is_open ? (
            adding === cycle.id ? (
              <View style={styles.block}>
                <TextInput
                  style={styles.input}
                  value={search}
                  onChangeText={(t) => { setSearch(t); loadOptions(t); }}
                  placeholder="Cari nomor booking, nama, atau plat"
                  placeholderTextColor={colors.textMuted}
                  autoFocus
                />
                {options.filter((o) => !cycle.bookings.some((b) => b.id === o.id)).map((o) => (
                  <Pressable key={o.id} style={styles.option} disabled={busy} onPress={() => { hapticLight(); save(cycle, [...cycle.bookings.map((b) => b.id), o.id]); setAdding(null); setSearch(''); }} accessibilityRole="button">
                    <Text style={styles.rowText}>{label(o)}</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => { setAdding(null); setSearch(''); }} accessibilityRole="button"><Text style={styles.link}>Tutup</Text></Pressable>
              </View>
            ) : (
              <Pressable onPress={() => { setAdding(cycle.id); setSearch(''); loadOptions(''); }} accessibilityRole="button">
                <Text style={styles.link}>+ Tambah Booking</Text>
              </Pressable>
            )
          ) : null}
        </View>
      ))}

      {message ? <Text style={[styles.helper, { color: colors.danger }]}>{message}</Text> : null}
      <Text style={styles.helper}>Satu kemasan bisa melayani beberapa booking. Biaya kemasan dibagi rata ke semua booking di sini setelah kemasan habis, lalu daftarnya terkunci.</Text>
    </CollapsibleSection>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  const line = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)';

  return StyleSheet.create({
    block: { gap: 8 },
    name: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    rowText: { flex: 1, fontSize: 13, color: colors.textPrimary },
    option: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: line },
    input: { height: 44, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: line, paddingHorizontal: 12, color: colors.textPrimary },
    link: { fontSize: 13, fontWeight: '700', color: colors.accent },
    helper: { fontSize: 12, fontWeight: '500', color: colors.textMuted, lineHeight: 18 },
  });
}
