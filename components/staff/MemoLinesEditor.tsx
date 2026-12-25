import React, { useEffect, useState } from 'react';
import { View, Pressable, StyleSheet, ActivityIndicator, Modal, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppText as Text, AppTextInput as TextInput } from '@/components/ui/AppText';
import { staffApiFetch } from '@/lib/staff-api';
import { hapticLight } from '@/lib/haptics';
import { useKeyboardLift } from '@/lib/use-keyboard-lift';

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
  // Isi satu botol setelah dicampur air, untuk keterangan.
  diluted?: number | null;
  // Sebutan satu kemasan (botol, pcs); kosong berarti botol.
  packageLabel?: string | null;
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
  package_label?: string | null;
  is_non_stock?: boolean;
}

interface Props {
  lines: MemoLine[];
  onChange: (lines: MemoLine[]) => void;
  colors: { textPrimary: string; textSecondary: string; textMuted: string; accent: string; danger: string; border: string; surface?: string };
  isDark: boolean;
}

/** "100 ml murni · 300 ml campuran air" untuk sejumlah botol; tanpa data campuran cukup "100 ml". */
export function bottleAmountText(bottles: number, size: number, diluted?: number | string | null, unit?: string | null): string {
  const fmt = (n: number) => `${(Math.round(n * 100) / 100).toLocaleString('id-ID')} ${unit ?? ''}`.trim();
  const mixed = Number(diluted);
  return mixed > 0 ? `${fmt(bottles * size)} murni · ${fmt(bottles * mixed)} campuran air` : fmt(bottles * size);
}

/** Stok untuk tampilan: bahan berkelipatan dalam botol (bagian ml-nya disembunyikan), selain itu satuan dasar. */
function stockText(stock: string | number | undefined, unit?: string | null, multiple?: number | string | null, packageLabel?: string | null): string {
  if (stock === undefined) return unit ?? '';
  const m = Number(multiple);
  if (m > 0) return `${Math.floor(Number(stock) / m)} ${packageLabel || 'botol'}`;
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
  const [nonStock, setNonStock] = useState(false);
  const insets = useSafeAreaInsets();
  const { keyboardVisible, lift, onBoxLayout } = useKeyboardLift();

  const line = isDark ? '#2a2a33' : '#e8e8ee';
  const bg = isDark ? '#15151a' : '#f7f7f9';

  useEffect(() => {
    if (!adding || picked) return;
    setLoading(true);
    const endpoint = type === 'raw_material' ? '/api/staff/materials' : '/api/staff/consumables';
    const t = setTimeout(() => {
      staffApiFetch<{ data: Found[] }>(`${endpoint}?search=${encodeURIComponent(search)}${type === 'raw_material' ? `&non_stock=${nonStock ? 1 : 0}` : ''}`)
        .then((res) => setResults((res.data ?? []).slice(0, 100)))
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 300);

    return () => clearTimeout(t);
  }, [adding, type, search, picked, nonStock]);

  const reset = () => {
    setAdding(false);
    setPicked(null);
    setSearch('');
    setQty('');
    setError(null);
    setNonStock(false);
  };

  // Batas isian = stok sekarang dikurangi yang sudah ada di daftar, dalam satuan yang diisi (botol bila berkelipatan). Non Stok tanpa batas.
  const maxFor = (item: Found | null): number => {
    if (!item || item.is_non_stock || item.current_stock === undefined) return Infinity;
    const size = Number(item.withdrawal_multiple) > 0 ? Number(item.withdrawal_multiple) : null;
    const listed = lines.filter((l) => l.item_type === type && l.item_id === item.id).reduce((sum, l) => sum + Number(l.qty), 0);
    const left = Math.max(0, Number(item.current_stock) - listed);

    return size ? Math.floor(left / size + 1e-9) : left;
  };
  const max = maxFor(picked);
  const current = Number(qty.replace(',', '.')) || 0;

  const add = () => {
    const unitSize = picked && Number(picked.withdrawal_multiple) > 0 ? Number(picked.withdrawal_multiple) : null;
    const entered = Number(qty.replace(',', '.'));
    // Bahan berkelipatan: angka yang diisi adalah jumlah botol, dan yang dikirim adalah botol x isi botol (satuan dasar).
    const n = unitSize ? entered * unitSize : entered;
    if (!picked) return setError('Pilih barangnya dulu.');
    if (!Number.isFinite(n) || n <= 0) return setError(unitSize ? `Isi jumlah ${picked?.package_label || 'botol'} lebih dari 0.` : 'Isi jumlah lebih dari 0.');
    if (unitSize && !Number.isInteger(entered)) return setError(`Jumlah ${picked?.package_label || 'botol'} harus bilangan bulat.`);
    if (entered > max + 1e-9) return setError('Jumlah melebihi stok sekarang.');
    const existing = lines.findIndex((l) => l.item_type === type && l.item_id === picked.id);
    if (existing >= 0) {
      onChange(lines.map((l, i) => (i === existing ? { ...l, qty: String(Number(l.qty) + n) } : l)));
    } else {
      onChange([...lines, { item_type: type, item_id: picked.id, item_name: picked.name, unit: picked.unit ?? null, qty: String(n), multiple: unitSize, diluted: Number(picked.diluted_volume) || null, packageLabel: picked.package_label ?? null }]);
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
    result: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: line },
    addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, borderRadius: 14, borderWidth: 1, borderColor: colors.accent },
    addBtnText: { fontSize: 14, fontWeight: '600', color: colors.accent },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    stepBtn: { width: 46, height: 46, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: line, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' },
    stepValue: { fontSize: 22, fontWeight: '800', color: colors.textPrimary },
    qtyInput: { alignSelf: 'stretch', textAlign: 'center', paddingVertical: 6 },
    ok: { height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    okText: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
    err: { fontSize: 12.5, color: colors.danger },
    overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
    sheet: { width: '100%', maxWidth: 560, alignSelf: 'center', maxHeight: '85%', paddingHorizontal: 20, paddingTop: 16, gap: 10, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.surface ?? (isDark ? '#1d1d24' : '#ffffff') },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { fontSize: 20, fontWeight: '800', color: colors.textPrimary },
    tabs: { flexDirection: 'row', gap: 8 },
    tab: { flex: 1, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: line },
  });

  return (
    <View style={{ gap: 10 }}>
      {lines.length === 0 ? <Text style={s.sub}>Belum ada barang. Tambahkan barang yang diminta installer.</Text> : null}
      {lines.map((l, i) => (
        <View key={`${l.item_type}-${l.item_id}`} style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.name}>{l.item_name}</Text>
            <Text style={s.sub}>{TYPE_LABEL[l.item_type]}</Text>
            {l.multiple ? <Text style={s.sub}>{bottleAmountText(Number(l.qty) / l.multiple, l.multiple, l.diluted, l.unit)}</Text> : null}
          </View>
          <Text style={s.qty}>{l.multiple ? `${Number(l.qty) / l.multiple} ${l.packageLabel || 'botol'}` : `${l.qty}${l.unit ? ` ${l.unit}` : ''}`}</Text>
          <Pressable onPress={() => onChange(lines.filter((_, idx) => idx !== i))} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Hapus ${l.item_name}`}>
            <Ionicons name="close-circle" size={22} color={colors.danger} />
          </Pressable>
        </View>
      ))}

      <Pressable style={s.addBtn} onPress={() => setAdding(true)} accessibilityRole="button">
        <Ionicons name="add" size={18} color={colors.accent} />
        <Text style={s.addBtnText}>Tambah Barang</Text>
      </Pressable>

      {/* Popup pilih barang: cari di tab Bahan Stok atau Non Stok, ketuk barangnya, atur jumlah, lalu tambahkan. */}
      <Modal visible={adding} transparent animationType="fade" onRequestClose={picked ? () => setPicked(null) : reset}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }} onLayout={onBoxLayout}>
          <Pressable style={s.overlay} onPress={reset} accessibilityLabel="Tutup" />
          <View style={[s.sheet, { marginBottom: lift, paddingBottom: keyboardVisible ? 12 : insets.bottom + 16 }]}>
            <View style={s.head}>
              {picked ? (
                <Pressable onPress={() => { setPicked(null); setQty(''); setError(null); }} hitSlop={12} style={{ marginRight: 10 }} accessibilityRole="button" accessibilityLabel="Kembali ke daftar barang">
                  <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
                </Pressable>
              ) : null}
              <Text style={[s.title, { flex: 1 }]}>{picked ? 'Atur Jumlah' : 'Pilih Barang'}</Text>
              <Pressable onPress={reset} hitSlop={12} accessibilityRole="button" accessibilityLabel="Tutup">
                <Ionicons name="close" size={22} color={colors.textPrimary} />
              </Pressable>
            </View>

            {picked ? (
              <>
                <Pressable onPress={() => { setPicked(null); setQty(''); setError(null); }} style={s.result} accessibilityRole="button" accessibilityLabel="Ganti barang">
                  <Text style={s.name}>{picked.name}</Text>
                  <Text style={s.sub}>{picked.is_non_stock ? 'Non Stok' : picked.current_stock !== undefined ? `Stok ${stockText(picked.current_stock, picked.unit, picked.withdrawal_multiple, picked.package_label)}` : ''}</Text>
                </Pressable>
                {/* Bahan stok diatur dengan tombol + dan -, Non Stok diketik (satuan: kemasan bila bahan berkelipatan, selain itu satuan dasarnya). */}
                <View style={s.stepper}>
                  {picked.is_non_stock ? null : (
                  <Pressable style={[s.stepBtn, !(current > 0) && { opacity: 0.4 }]} disabled={!(current > 0)} onPress={() => { hapticLight(); setQty(String(Math.max(0, current - 1))); }} accessibilityRole="button" accessibilityLabel="Kurangi jumlah">
                    <Ionicons name="remove" size={22} color={colors.accent} />
                  </Pressable>
                  )}
                  <View style={{ alignItems: 'center', flex: 1 }}>
                    {/* Non Stok tidak dibatasi stok, jadi jumlahnya juga bisa diketik langsung. */}
                    {picked.is_non_stock ? (
                      <TextInput style={[s.input, s.stepValue, s.qtyInput]} value={qty} onChangeText={(v) => { setQty(v.replace(/[^0-9.,]/g, '')); setError(null); }} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={colors.textMuted} maxLength={7} accessibilityLabel="Jumlah" />
                    ) : (
                      <Text style={s.stepValue}>{current}</Text>
                    )}
                    <Text style={s.sub}>{Number(picked.withdrawal_multiple) > 0 ? picked.package_label || 'botol' : picked.unit ?? ''}</Text>
                    {Number(picked.withdrawal_multiple) > 0 ? (
                      <Text style={[s.sub, { textAlign: 'center' }]}>
                        {current > 0 ? '' : `1 ${picked.package_label || 'botol'} = `}{bottleAmountText(current > 0 ? current : 1, Number(picked.withdrawal_multiple), picked.diluted_volume, picked.unit)}
                      </Text>
                    ) : null}
                  </View>
                  {picked.is_non_stock ? null : (
                  <Pressable style={[s.stepBtn, current >= max && { opacity: 0.4 }]} onPress={() => { hapticLight(); setQty(String(Math.min(max, current + 1))); setError(null); }} disabled={current >= max} accessibilityRole="button" accessibilityLabel="Tambah jumlah">
                    <Ionicons name="add" size={22} color={colors.accent} />
                  </Pressable>
                  )}
                </View>
                {max <= 0 ? <Text style={s.err}>Stok habis atau semuanya sudah masuk daftar.</Text> : null}
                {error ? <Text style={s.err}>{error}</Text> : null}
                <Pressable style={s.ok} onPress={add} accessibilityRole="button"><Text style={s.okText}>Tambahkan ke Daftar</Text></Pressable>
              </>
            ) : (
              <>
                <View style={s.tabs}>
                  {[false, true].map((value) => (
                    <Pressable key={String(value)} style={[s.tab, nonStock === value && s.chipOn]} onPress={() => { hapticLight(); setResults([]); setNonStock(value); }} accessibilityRole="button" accessibilityState={{ selected: nonStock === value }}>
                      <Text style={[s.chipText, nonStock === value && s.chipTextOn]}>{value ? 'Non Stok' : 'Bahan Stok'}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput style={s.input} placeholder="Cari barang" placeholderTextColor={colors.textMuted} value={search} onChangeText={setSearch} />
                {loading ? <ActivityIndicator color={colors.accent} /> : null}
                <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
                  {results.map((r) => (
                    <Pressable key={r.id} style={s.result} onPress={() => setPicked(r)} accessibilityRole="button">
                      <Text style={s.name}>{r.name}</Text>
                      <Text style={s.sub}>{r.is_non_stock ? 'Non Stok' : r.current_stock !== undefined ? `Stok ${stockText(r.current_stock, r.unit, r.withdrawal_multiple, r.package_label)}` : r.unit ?? ''}</Text>
                    </Pressable>
                  ))}
                  {!loading && results.length === 0 ? <Text style={[s.sub, { textAlign: 'center', paddingVertical: 24 }]}>Tidak ada barang yang cocok.</Text> : null}
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** Bentuk yang dikirim ke API (qty angka, catatan opsional). */
export function toPayload(lines: MemoLine[]) {
  return lines.map((l) => ({ item_type: l.item_type, item_id: l.item_id, qty: Number(l.qty), note: l.note?.trim() || null }));
}
