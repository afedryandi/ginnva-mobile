import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText as Text } from '@/components/ui/AppText';
import { PickerModal } from '@/components/ui/PickerModal';
import { darkColors, fontSize } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { hapticSuccess, hapticError, hapticLight } from '@/lib/haptics';
import { CollapsibleSection } from '@/components/staff/CollapsibleSection';

interface PartOption {
  position: string;
  group: string;
  product_type: 'ppf' | 'window_film';
}

interface ProductOption {
  id: number;
  label: string;
}

interface FilmRow {
  position: string | null;
  productId: number | null;
}

interface FilmPartsResponse {
  data: {
    applicable: boolean;
    editable: boolean;
    scope?: string | null;
    // Booking dari aplikasi pelanggan belum punya cakupan PPF: staf menetapkannya di sini.
    can_set_scope?: boolean;
    parts: PartOption[];
    products: Record<string, ProductOption[]>;
    rows: { position: string; film_product_id: number }[];
  };
}

/**
 * Produk per Bagian di Lembar Penerimaan (SPK): daftar panel PPF Part dan produk filmnya diisi di sini, setelah mobil diperiksa
 * (keputusan pemilik 2026-11-28). Datanya tetap tersimpan di booking. Kartu ini tidak tampil bila booking tidak punya bagian yang bisa dipilih
 * (mis. bukan PPF/Kaca Film, atau PPF Full Body).
 */
export function SpkFilmPartsCard({ spkId }: { spkId: number }) {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const accentText = isDark ? '#ff6b8f' : '#cc1042';

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<FilmPartsResponse['data'] | null>(null);
  const [rows, setRows] = useState<FilmRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [picker, setPicker] = useState<{ index: number; field: 'position' | 'product' } | null>(null);

  const load = useCallback(() => {
    staffApiFetch<FilmPartsResponse>(`/api/staff/spks/${spkId}/film-parts`)
      .then((res) => {
        setData(res.data);
        setRows(res.data.rows.map((r) => ({ position: r.position, productId: r.film_product_id })));
        setDirty(false);
      })
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [spkId]);

  useEffect(load, [load]);

  if (loading) {
    return (
      <View style={styles.section}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (!data || !data.applicable) return null;

  const parts = data.parts;
  const productsFor = (position: string | null): ProductOption[] => {
    const type = parts.find((p) => p.position === position)?.product_type;

    return type ? data.products[type] ?? [] : [];
  };
  const editable = data.editable;
  const updateRow = (index: number, patch: Partial<FilmRow>) => {
    setRows((current) => current.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    setDirty(true);
    setMessage(null);
  };

  const chooseScope = (scope: 'full_body' | 'partial') => {
    const run = async () => {
      setSaving(true);
      setMessage(null);

      try {
        await staffApiFetch(`/api/staff/spks/${spkId}/ppf-scope`, { method: 'PUT', body: JSON.stringify({ ppf_scope: scope }) });
        hapticSuccess();
        load();
      } catch (err) {
        hapticError();
        setMessage({ text: err instanceof ApiError ? err.message : 'Gagal menyimpan. Periksa koneksi internet.', ok: false });
      } finally {
        setSaving(false);
      }
    };

    Alert.alert(
      scope === 'full_body' ? 'Tetapkan PPF Full Body?' : 'Tetapkan PPF Part?',
      scope === 'full_body'
        ? 'Detailing dan Premium Wash ikut ditambahkan ke booking ini. Cakupan tidak bisa diubah lagi dari sini.'
        : 'Setelah ini Anda bisa memilih panel yang dipasang. Cakupan tidak bisa diubah lagi dari sini.',
      [{ text: 'Batal', style: 'cancel' }, { text: 'Tetapkan', onPress: run }],
    );
  };

  const save = async () => {
    if (rows.some((r) => !r.position || !r.productId)) {
      setMessage({ text: 'Lengkapi bagian dan produk, atau hapus baris yang kosong.', ok: false });
      return;
    }

    setSaving(true);
    setMessage(null);

    try {
      await staffApiFetch(`/api/staff/spks/${spkId}/film-products`, {
        method: 'PUT',
        body: JSON.stringify({ film_products: rows.map((r) => ({ position: r.position, film_product_id: r.productId })) }),
      });
      hapticSuccess();
      setDirty(false);
      setMessage({ text: 'Produk per bagian disimpan.', ok: true });
    } catch (err) {
      hapticError();
      setMessage({ text: err instanceof ApiError ? err.message : 'Gagal menyimpan. Periksa koneksi internet.', ok: false });
    } finally {
      setSaving(false);
    }
  };

  return (
    <CollapsibleSection icon="layers-outline" title="Pilih Produk" meta={rows.length > 0 ? `${rows.length} bagian` : null} defaultOpen>
      <Text style={styles.helper}>
        {data.scope === 'partial'
          ? 'Pilih panel yang jadi dipasang setelah mobil diperiksa, lalu produknya. Produk pertama menjadi produk utama booking.'
          : 'Pilih bagian kendaraan dan produknya. Produk pertama menjadi produk utama booking.'}
      </Text>

      {data.can_set_scope ? (
        <View style={styles.scopeBox}>
          <Text style={styles.scopeTitle}>Cakupan PPF belum dipilih</Text>
          <Text style={styles.helper}>Booking ini belum menentukan Full Body atau Part. Pilih setelah mobil diperiksa; kalau Part, daftar panel muncul setelahnya.</Text>
          <View style={styles.scopeRow}>
            <Pressable style={[styles.scopeBtn, saving && { opacity: 0.6 }]} disabled={saving} onPress={() => chooseScope('full_body')} accessibilityRole="button" accessibilityLabel="Tetapkan PPF Full Body">
              <Text style={[styles.scopeBtnText, { color: accentText }]}>Full Body</Text>
            </Pressable>
            <Pressable style={[styles.scopeBtn, saving && { opacity: 0.6 }]} disabled={saving} onPress={() => chooseScope('partial')} accessibilityRole="button" accessibilityLabel="Tetapkan PPF Part">
              <Text style={[styles.scopeBtnText, { color: accentText }]}>Part</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {rows.map((row, index) => (
        <View key={index} style={styles.rowCard}>
          <View style={styles.flex1}>
            <Pressable
              style={[styles.selectField, !editable && styles.optionOff]}
              disabled={!editable}
              onPress={() => setPicker({ index, field: 'position' })}
              accessibilityRole="button"
              accessibilityLabel="Pilih bagian"
            >
              <Text style={[styles.selectText, !row.position && { color: colors.textMuted }]} numberOfLines={1}>{row.position ?? 'Pilih bagian'}</Text>
              <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
            </Pressable>
            <Pressable
              style={[styles.selectField, (!row.position || !editable) && styles.optionOff]}
              disabled={!row.position || !editable}
              onPress={() => setPicker({ index, field: 'product' })}
              accessibilityRole="button"
              accessibilityLabel="Pilih produk"
            >
              <Text style={[styles.selectText, !row.productId && { color: colors.textMuted }]} numberOfLines={1}>
                {productsFor(row.position).find((p) => p.id === row.productId)?.label ?? 'Pilih produk'}
              </Text>
              <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
            </Pressable>
          </View>
          {editable ? (
            <Pressable
              style={styles.removeBtn}
              onPress={() => { setRows((current) => current.filter((_, i) => i !== index)); setDirty(true); setMessage(null); }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Hapus baris produk"
            >
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
            </Pressable>
          ) : null}
        </View>
      ))}

      {rows.length === 0 ? <Text style={styles.helper}>{editable ? 'Belum ada bagian dipilih.' : 'Tidak ada bagian tercatat.'}</Text> : null}

      {editable ? (
        <>
          <Pressable
            style={styles.addRowBtn}
            onPress={() => { hapticLight(); setRows((current) => [...current, { position: null, productId: null }]); setDirty(true); }}
            accessibilityRole="button"
          >
            <Ionicons name="add" size={18} color={accentText} />
            <Text style={[styles.addRowText, { color: accentText }]}>Tambah bagian</Text>
          </Pressable>

          {dirty ? (
            <Pressable style={[styles.saveBtn, saving && { opacity: 0.7 }]} disabled={saving} onPress={save} accessibilityRole="button">
              {saving ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.saveText}>Simpan Produk per Bagian</Text>}
            </Pressable>
          ) : null}
        </>
      ) : (
        <Text style={styles.helper}>Booking sudah selesai, daftar bagian tidak bisa diubah lagi.</Text>
      )}

      {message ? <Text style={[styles.message, { color: message.ok ? colors.success ?? colors.textSecondary : colors.danger }]}>{message.text}</Text> : null}

      <PickerModal
        visible={picker !== null}
        title={picker?.field === 'product' ? 'Pilih produk' : 'Pilih bagian'}
        options={picker === null ? [] : picker.field === 'position'
          ? parts.map((p) => p.position).filter((pos) => !rows.some((r, i) => i !== picker.index && r.position === pos))
          : productsFor(rows[picker.index]?.position ?? null).map((p) => p.label)}
        selected={picker === null ? null : picker.field === 'position'
          ? rows[picker.index]?.position ?? null
          : productsFor(rows[picker.index]?.position ?? null).find((p) => p.id === rows[picker.index]?.productId)?.label ?? null}
        onSelect={(value) => {
          if (!picker) return;
          if (picker.field === 'position') {
            // Ganti bagian mengosongkan produk bila jenisnya berbeda (PPF dan kaca tidak tertukar).
            const sameType = parts.find((p) => p.position === value)?.product_type === parts.find((p) => p.position === rows[picker.index]?.position)?.product_type;
            updateRow(picker.index, { position: value, productId: sameType ? rows[picker.index]?.productId ?? null : null });
          } else {
            updateRow(picker.index, { productId: productsFor(rows[picker.index]?.position ?? null).find((p) => p.label === value)?.id ?? null });
          }
          setPicker(null);
        }}
        onClose={() => setPicker(null)}
        searchPlaceholder="Cari..."
      />
    </CollapsibleSection>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  const card = isDark ? colors.surface : '#ffffff';
  const chipBg = isDark ? colors.surfaceElevated : '#efeff4';
  const line = isDark ? colors.border : '#e8e8ee';
  const shadow = isDark
    ? {}
    : { shadowColor: '#14141b', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.06, shadowRadius: 20, elevation: 2 };

  return StyleSheet.create({
    flex1: { flex: 1 },
    section: { gap: 14, padding: 18, borderRadius: 22, backgroundColor: card, borderWidth: StyleSheet.hairlineWidth, borderColor: line },
    helper: { fontSize: 12, fontWeight: '500', color: colors.textMuted, lineHeight: 18 },
    rowCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 18, backgroundColor: isDark ? colors.surfaceElevated : '#f7f7fa', borderWidth: 1, borderColor: line },
    selectField: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, marginVertical: 3, paddingHorizontal: 14, borderRadius: 14, backgroundColor: chipBg },
    selectText: { flex: 1, fontSize: fontSize.sm + 1, fontWeight: '600', color: colors.textPrimary },
    optionOff: { opacity: 0.4 },
    removeBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.dangerBg },
    addRowBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, borderRadius: 14, backgroundColor: colors.accentSoft },
    addRowText: { fontSize: 14, fontWeight: '700' },
    saveBtn: { alignItems: 'center', justifyContent: 'center', height: 50, borderRadius: 25, backgroundColor: colors.accent },
    saveText: { fontSize: fontSize.sm + 1, fontWeight: '700', color: '#ffffff' },
    message: { fontSize: 13, fontWeight: '600', lineHeight: 19 },
    scopeBox: { gap: 8, padding: 14, borderRadius: 18, backgroundColor: colors.accentSoft },
    scopeTitle: { fontSize: fontSize.sm + 1, fontWeight: '700', color: colors.textPrimary },
    scopeRow: { flexDirection: 'row', gap: 10 },
    scopeBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 46, borderRadius: 14, backgroundColor: card },
    scopeBtnText: { fontSize: 14, fontWeight: '800' },
  });
}
