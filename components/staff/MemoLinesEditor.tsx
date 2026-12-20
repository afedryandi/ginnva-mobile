import React, { useEffect, useState } from 'react';
import { View, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText as Text, AppTextInput as TextInput } from '@/components/ui/AppText';
import { staffApiFetch } from '@/lib/staff-api';
import { hapticLight } from '@/lib/haptics';

export type MemoLineType = 'raw_material' | 'consumable_item';

export interface MemoLine {
  item_type: MemoLineType;
  item_id: number;
  item_name: string;
  unit?: string | null;
  qty: string;
  note?: string;
  // Isi satu botol/kemasan (kelipatan pengambilan) bila bahan ini dipecah; untuk menampilkan jumlah botol.
  multiple?: number | null;
}

interface Found {
  id: number;
  name: string;
  unit?: string;
  current_stock?: string | number;
  // Bahan yang dipecah ke botol/kemasan kecil (mis. 30 ml): jumlah diisi dalam botol, sistem mengalikannya.
  withdrawal_multiple?: string | number | null;
  // Isi botol setelah dicampur air (label saja).
  diluted_volume?: string | number | null;
}

interface Props {
  lines: MemoLine[];
  onChange: (lines: MemoLine[]) => void;
  colors: { textPrimary: string; textSecondary: string; textMuted: string; accent: string; danger: string; border: string; surface?: string };
  isDark: boolean;
}

/** Stok untuk tampilan: bahan berkelipatan dalam botol (bagian ml-nya disembunyikan), selain itu satuan dasar. */
function stockText(stock: string | number | undefined, unit?: string | null, multiple?: number | string | null): string {
  if (stock === undefined) return unit ?? '';
  const m = Number(multiple);
  if (m > 0) return `${Math.floor(Number(stock) / m)} botol`;
  return `${stock}${unit ? ` ${unit}` : ''}`;
}

const TYPE_LABEL: Record<MemoLineType, string> = { raw_material: 'Bahan Baku', consumable_item: 'Barang Habis Pakai' };

// Daftar barang yang diminta admin pada memo (alur admin 2026-12-17): jenis, barang, jumlah. Belum menyentuh stok; stok berkurang saat gudang menekan Serahkan.
export default function MemoLinesEditor({ lines, onChange, colors, isDark }: Props) {
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<MemoLineType>('raw_material');
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Found[]>([]);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Found | null>(null);
  const [qty, setQty] = useState('');
  const [error, setError] = useState<string | null>(null);

  const line = isDark ? '#2a2a33' : '#e8e8ee';
  const bg = isDark ? '#15151a' : '#f7f7f9';

  useEffect(() => {
    if (!adding || picked) return;
    setLoading(true);
    const endpoint = type === 'raw_material' ? '/api/staff/materials' : '/api/staff/consumables';
    const t = setTimeout(() => {
      staffApiFetch<{ data: Found[] }>(`${endpoint}?search=${encodeURIComponent(search)}`)
        .then((res) => setResults((res.data ?? []).slice(0, 30)))
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 300);

    return () => clearTimeout(t);
  }, [adding, type, search, picked]);

  const reset = () => {
    setAdding(false);
    setPicked(null);
    setSearch('');
    setQty('');
    setError(null);
  };

  const add = () => {
    const unitSize = picked && Number(picked.withdrawal_multiple) > 0 ? Number(picked.withdrawal_multiple) : null;
    const entered = Number(qty.replace(',', '.'));
    // Bahan berkelipatan: angka yang diisi adalah jumlah botol, dan yang dikirim adalah botol x isi botol (satuan dasar).
    const n = unitSize ? entered * unitSize : entered;
    if (!picked) return setError('Pilih barangnya dulu.');
    if (!Number.isFinite(n) || n <= 0) return setError(unitSize ? 'Isi jumlah botol lebih dari 0.' : 'Isi jumlah lebih dari 0.');
    if (unitSize && !Number.isInteger(entered)) return setError('Jumlah botol harus bilangan bulat.');
    const existing = lines.findIndex((l) => l.item_type === type && l.item_id === picked.id);
    if (existing >= 0) {
      onChange(lines.map((l, i) => (i === existing ? { ...l, qty: String(Number(l.qty) + n) } : l)));
    } else {
      onChange([...lines, { item_type: type, item_id: picked.id, item_name: picked.name, unit: picked.unit ?? null, qty: String(n), multiple: unitSize }]);
    }
    hapticLight();
    reset();
  };

  const s = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: line },
    name: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
    sub: { fontSize: 12, color: colors.textMuted },
    qty: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
    chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    chip: { height: 36, paddingHorizontal: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: line },
    chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    chipText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
    chipTextOn: { color: '#ffffff' },
    input: { minHeight: 46, paddingHorizontal: 14, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: line, backgroundColor: bg, fontSize: 14, color: colors.textPrimary },
    panel: { gap: 10, padding: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: line, backgroundColor: bg },
    result: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: line },
    addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, borderRadius: 14, borderWidth: 1, borderColor: colors.accent },
    addBtnText: { fontSize: 14, fontWeight: '600', color: colors.accent },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    stepBtn: { width: 46, height: 46, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: line, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' },
    stepValue: { fontSize: 22, fontWeight: '800', color: colors.textPrimary },
    ok: { height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    okText: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
    err: { fontSize: 12.5, color: colors.danger },
  });

  return (
    <View style={{ gap: 10 }}>
      {lines.length === 0 ? <Text style={s.sub}>Belum ada barang. Tambahkan barang yang diminta installer.</Text> : null}
      {lines.map((l, i) => (
        <View key={`${l.item_type}-${l.item_id}`} style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.name}>{l.item_name}</Text>
            <Text style={s.sub}>{TYPE_LABEL[l.item_type]}</Text>
          </View>
          <Text style={s.qty}>{l.multiple ? `${Number(l.qty) / l.multiple} botol` : `${l.qty}${l.unit ? ` ${l.unit}` : ''}`}</Text>
          <Pressable onPress={() => onChange(lines.filter((_, idx) => idx !== i))} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Hapus ${l.item_name}`}>
            <Ionicons name="close-circle" size={22} color={colors.danger} />
          </Pressable>
        </View>
      ))}

      {adding ? (
        <View style={s.panel}>
          {/* Memo hanya melacak Bahan Baku: tombol jenis barang disembunyikan (jenis lain tetap didukung di kode bila nanti dibutuhkan). */}
          {picked ? (
            <Pressable onPress={() => setPicked(null)} style={s.result} accessibilityRole="button" accessibilityLabel="Ganti barang">
              <Text style={s.name}>{picked.name}</Text>
              <Text style={s.sub}>Ketuk untuk ganti{picked.current_stock !== undefined ? ` · stok ${stockText(picked.current_stock, picked.unit, picked.withdrawal_multiple)}` : ''}</Text>
            </Pressable>
          ) : (
            <>
              <TextInput style={s.input} placeholder="Cari barang" placeholderTextColor={colors.textMuted} value={search} onChangeText={setSearch} />
              {loading ? <ActivityIndicator color={colors.accent} /> : null}
              {results.map((r) => (
                <Pressable key={r.id} style={s.result} onPress={() => setPicked(r)} accessibilityRole="button">
                  <Text style={s.name}>{r.name}</Text>
                  <Text style={s.sub}>{r.current_stock !== undefined ? `Stok ${stockText(r.current_stock, r.unit, r.withdrawal_multiple)}` : r.unit ?? ''}</Text>
                </Pressable>
              ))}
            </>
          )}
          {/* Jumlah diatur dengan tombol + dan - saja (satuan: botol bila bahan berkelipatan, selain itu satuan dasarnya). */}
          <View style={s.stepper}>
            <Pressable style={[s.stepBtn, !(Number(qty) > 0) && { opacity: 0.4 }]} disabled={!(Number(qty) > 0)} onPress={() => { hapticLight(); setQty(String(Math.max(0, (Number(qty) || 0) - 1))); }} accessibilityRole="button" accessibilityLabel="Kurangi jumlah">
              <Ionicons name="remove" size={22} color={colors.accent} />
            </Pressable>
            <View style={{ alignItems: 'center', flex: 1 }}>
              <Text style={s.stepValue}>{Number(qty) || 0}</Text>
              <Text style={s.sub}>{picked && Number(picked.withdrawal_multiple) > 0 ? (Number(picked.diluted_volume) > 0 ? `botol (isi ${Number(picked.diluted_volume)} ${picked.unit ?? ''} campuran)` : 'botol') : picked?.unit ?? ''}</Text>
            </View>
            <Pressable style={s.stepBtn} onPress={() => { hapticLight(); setQty(String((Number(qty) || 0) + 1)); }} accessibilityRole="button" accessibilityLabel="Tambah jumlah">
              <Ionicons name="add" size={22} color={colors.accent} />
            </Pressable>
          </View>
          {error ? <Text style={s.err}>{error}</Text> : null}
          <Pressable style={s.ok} onPress={add} accessibilityRole="button"><Text style={s.okText}>Tambahkan ke Daftar</Text></Pressable>
          <Pressable onPress={reset} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 6 }}><Text style={s.sub}>Batal</Text></Pressable>
        </View>
      ) : (
        <Pressable style={s.addBtn} onPress={() => setAdding(true)} accessibilityRole="button">
          <Ionicons name="add" size={18} color={colors.accent} />
          <Text style={s.addBtnText}>Tambah Barang</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Bentuk yang dikirim ke API (qty angka, catatan opsional). */
export function toPayload(lines: MemoLine[]) {
  return lines.map((l) => ({ item_type: l.item_type, item_id: l.item_id, qty: Number(l.qty), note: l.note?.trim() || null }));
}
