import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Toggle } from '@/components/ui/Toggle';
import { View, Pressable, StyleSheet, ScrollView, ActivityIndicator, KeyboardAvoidingView, type TextInputProps } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { AppText as Text, AppTextInput } from '@/components/ui/AppText';
import { PressableScale } from '@/components/ui/PressableScale';
import DateField, { todayKey } from '@/components/ui/DateField';
import { darkColors, fontSize, spacing, radius } from '@/constants/theme';
import { apiFetch } from '@/lib/api';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { useStaffAuth } from '@/lib/staff-auth-context';
import { useFormDraft } from '@/lib/form-draft';
import { hapticSuccess, hapticError, hapticLight } from '@/lib/haptics';

interface ServiceOption {
  key: string;
  label: string;
  capacity_category: 'berat' | 'ringan';
  estimated_duration_days?: number;
}

// Ketersediaan toko per tanggal (GET /api/staff/bookings/capacity-overview): layanan berat per hari, layanan ringan per slot jam.
interface CapacityDay {
  date: string;
  closed: boolean;
  used?: number;
  default_capacity?: number;
  pending_count?: number;
  light_slots?: { slot: string; capacity: number; used: number; available: boolean }[];
  installers?: { total: number; available: number };
}

const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** "Sen 30 Nov" dari 'YYYY-MM-DD' tanpa bergantung pada Intl perangkat. */
function shortDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);

  return `${DAY_NAMES[new Date(y, m - 1, d).getDay()]} ${d} ${MONTH_NAMES[m - 1]}`;
}

interface StoreOption {
  id: number;
  name: string;
}

// Cadangan bila katalog layanan gagal dimuat (urutan dan kunci sama dengan server).
const FALLBACK_SERVICES: ServiceOption[] = [
  { key: 'kaca_film', label: 'Kaca Film (Window Film)', capacity_category: 'berat' },
  { key: 'ppf', label: 'Pelindung Cat (PPF)', capacity_category: 'berat' },
  { key: 'detailing', label: 'Detailing', capacity_category: 'ringan' },
  { key: 'premium_wash', label: 'Premium Wash', capacity_category: 'ringan' },
];

const SOURCES: { value: 'walk_in' | 'whatsapp'; label: string }[] = [
  { value: 'walk_in', label: 'Datang langsung' },
  { value: 'whatsapp', label: 'WhatsApp' },
];

// Kategori booking: Giveaway dan Maintenance tetap lewat alur booking biasa tetapi bukan penjualan (hanya peran tertentu yang boleh memilih).
const CATEGORIES: { value: 'penjualan' | 'giveaway' | 'maintenance'; label: string }[] = [
  { value: 'penjualan', label: 'Penjualan' },
  { value: 'giveaway', label: 'Giveaway' },
  { value: 'maintenance', label: 'Maintenance' },
];

const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];

const POWERS: { value: string; label: string }[] = [
  { value: 'bensin', label: 'Bensin' },
  { value: 'listrik', label: 'Listrik' },
  { value: 'hybrid', label: 'Hybrid' },
];

// Kolom isian berlabel, sama dengan form SPK.
function Field({ label, styles, focusColor, ...input }: { label: string; styles: ReturnType<typeof createStyles>; focusColor: string } & TextInputProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <AppTextInput
        {...input}
        onFocus={(e) => { setFocused(true); input.onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); input.onBlur?.(e); }}
        style={[styles.input, input.multiline && styles.textarea, focused && { borderColor: focusColor }]}
      />
    </View>
  );
}

// Staf membuat booking untuk pelanggan walk-in atau WhatsApp tanpa akun aplikasi (2026-11-27). Aturan dicek server: tanggal, toko buka,
// kapasitas (layanan berat) atau slot jam (layanan ringan), dan booking ganda. Produk per bagian dilengkapi kemudian di panel.
export default function CreateBookingScreen() {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark, insets.bottom), [colors, isDark, insets.bottom]);
  const { staff } = useStaffAuth();
  const isFullAccess = staff?.role === 'super_admin' || staff?.role === 'direksi';

  const [source, setSource] = useState<'walk_in' | 'whatsapp'>('walk_in');
  const [category, setCategory] = useState<'penjualan' | 'giveaway' | 'maintenance'>('penjualan');
  const canSetCategory = staff?.can_set_booking_category === true;
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');

  const [services, setServices] = useState<ServiceOption[]>(FALLBACK_SERVICES);
  const [selected, setSelected] = useState<string[]>([]);
  const [ppfInteriorDays, setPpfInteriorDays] = useState(1);
  const [overview, setOverview] = useState<CapacityDay[]>([]);
  // Sama dengan aplikasi pelanggan (2026-11-28): area PPF kosong saat PPF dicentang, staf memilih Eksterior, Interior, atau keduanya.
  const [ppfExterior, setPpfExterior] = useState(false);
  const [ppfInterior, setPpfInterior] = useState(false);
  const [ppfScope, setPpfScope] = useState<'full_body' | 'partial' | null>(null);

  const [stores, setStores] = useState<StoreOption[]>([]);
  const [storeId, setStoreId] = useState<number | null>(null);
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState<{ slot: string; available: boolean }[]>([]);
  const [time, setTime] = useState<string | null>(null);

  const [plate, setPlate] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [variant, setVariant] = useState('');
  const [year, setYear] = useState('');
  const [color, setColor] = useState('');
  const [size, setSize] = useState<string | null>(null);
  const [power, setPower] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [confirm, setConfirm] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ data: { services: ServiceOption[]; ppf_interior_days?: number } }>('/api/booking/services', { skipAuth: true })
      .then((res) => {
        if (res.data?.services?.length) setServices(res.data.services);
        setPpfInteriorDays(res.data?.ppf_interior_days ?? 1);
      })
      .catch(() => {});

    if (isFullAccess) {
      apiFetch<{ data: StoreOption[] }>('/api/stores', { skipAuth: true })
        .then((res) => setStores(res.data ?? []))
        .catch(() => setStores([]));
    }
  }, [isFullAccess]);

  const effectiveStoreId = isFullAccess ? storeId : staff?.store_id ?? null;
  const wantsPpf = selected.includes('ppf');
  const selectedOptions = services.filter((s) => selected.includes(s.key));
  const lightOnly = selectedOptions.length > 0 && selectedOptions.every((s) => s.capacity_category === 'ringan');
  const ppfAreaChosen = ppfExterior || ppfInterior;
  const showScope = wantsPpf && ppfExterior;

  // PPF Full Body sudah termasuk Detailing dan Premium Wash (server menyalakannya). Di layar, kedua chip ikut tercentang dan terkunci selama Full Body
  // aktif; bila Full Body dilepas atau diganti, hanya yang dinyalakan otomatis ikut dilepas, pilihan staf sendiri tetap (2026-11-28).
  const fullBodyActive = showScope && ppfScope === 'full_body';
  const [autoServices, setAutoServices] = useState<string[]>([]);
  useEffect(() => {
    if (fullBodyActive) {
      const added = ['detailing', 'premium_wash'].filter((k) => !selected.includes(k));
      if (added.length > 0) {
        setSelected((prev) => [...prev, ...added.filter((k) => !prev.includes(k))]);
        setAutoServices(added);
      }
    } else if (autoServices.length > 0) {
      setSelected((prev) => prev.filter((k) => !autoServices.includes(k)));
      setAutoServices([]);
    }
  }, [fullBodyActive]);

  // Ketersediaan 30 hari ke depan untuk toko yang dipilih (staf melihat angka sebenarnya: terpakai dari kapasitas, bukan penanda kasar).
  useEffect(() => {
    setOverview([]);
    if (!effectiveStoreId) return;
    staffApiFetch<{ data: CapacityDay[] }>(`/api/staff/bookings/capacity-overview?days=30${isFullAccess ? `&store_id=${effectiveStoreId}` : ''}`)
      .then((res) => setOverview(res.data ?? []))
      .catch(() => setOverview([]));
  }, [effectiveStoreId, isFullAccess]);

  // Lama pengerjaan perkiraan awal layanan berat yang dipilih (PPF mengikuti area; sama dengan aplikasi pelanggan). Lama sebenarnya diatur di SPK.
  const heavySelected = selectedOptions.filter((s) => s.capacity_category !== 'ringan');
  const estimatedDays = heavySelected.reduce((max, s) => {
    const days = s.key === 'ppf' ? (ppfExterior || !ppfInterior ? s.estimated_duration_days ?? 4 : ppfInteriorDays) : s.estimated_duration_days ?? 1;

    return Math.max(max, days);
  }, 0);

  // Hari kerja pengerjaan sejak tanggal terpilih: hari libur toko dilewati, seperti hitungan server. Hanya yang masuk jendela 30 hari.
  const workingDays = useMemo(() => {
    if (heavySelected.length === 0 || !date || overview.length === 0) return [] as CapacityDay[];
    const start = overview.findIndex((d) => d.date === date);
    if (start < 0) return [] as CapacityDay[];
    const list: CapacityDay[] = [];
    for (let i = start; i < overview.length && list.length < estimatedDays; i++) {
      if (!overview[i].closed) list.push(overview[i]);
    }

    return list;
  }, [heavySelected.length, date, overview, estimatedDays]);
  const pickedDay = overview.find((d) => d.date === date) ?? null;
  const fullDays = workingDays.filter((d) => (d.used ?? 0) >= (d.default_capacity ?? Infinity));
  const lightInfo = new Map((pickedDay?.light_slots ?? []).map((l) => [l.slot, l]));

  // Jam dari draf dipasang lewat efek ini, karena ganti toko atau tanggal mengosongkan jam.
  const draftTime = useRef<string | null>(null);

  const clearDraft = useFormDraft({
    ownerId: staff?.id,
    formKey: 'booking',
    values: { source, category, customerName, phone, selected, autoServices, ppfExterior, ppfInterior, ppfScope, storeId, date, time, plate, brand, model, variant, year, color, size, power, notes, confirm },
    summary: [customerName.trim(), plate.trim()].filter(Boolean).join(' · '),
    onResume: (d) => {
      draftTime.current = d.time;
      setSource(d.source);
      setCategory(d.category);
      setCustomerName(d.customerName);
      setPhone(d.phone);
      setSelected(d.selected);
      setAutoServices(d.autoServices);
      setPpfExterior(d.ppfExterior);
      setPpfInterior(d.ppfInterior);
      setPpfScope(d.ppfScope);
      setStoreId(d.storeId);
      // Tanggal yang sudah lewat tidak dipakai lagi.
      setDate(d.date >= todayKey() ? d.date : '');
      setPlate(d.plate);
      setBrand(d.brand);
      setModel(d.model);
      setVariant(d.variant);
      setYear(d.year);
      setColor(d.color);
      setSize(d.size);
      setPower(d.power);
      setNotes(d.notes);
      setConfirm(d.confirm);
    },
  });

  // Slot jam layanan ringan untuk toko dan tanggal yang dipilih.
  useEffect(() => {
    setTime(draftTime.current);
    draftTime.current = null;
    setSlots([]);
    if (!lightOnly || !effectiveStoreId || !date) return;
    apiFetch<{ data: { slots: { slot: string; available: boolean }[] } }>(`/api/stores/${effectiveStoreId}/light-slots?date=${date}`, { skipAuth: true })
      .then((res) => setSlots(res.data?.slots ?? []))
      .catch(() => setSlots([]));
  }, [lightOnly, effectiveStoreId, date]);

  const toggleService = (key: string) => {
    // Selama PPF Full Body aktif, Detailing dan Premium Wash ikut paket dan tidak bisa dilepas.
    if (fullBodyActive && (key === 'detailing' || key === 'premium_wash')) return;

    hapticLight();

    // PPF baru dicentang: area dan cakupan dikosongkan, pilih ulang (sama dengan aplikasi pelanggan).
    if (key === 'ppf' && !selected.includes('ppf')) {
      setPpfExterior(false);
      setPpfInterior(false);
      setPpfScope(null);
    }

    setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handleSubmit = async () => {
    if (submitting) return;

    if (!customerName.trim()) return setError('Isi nama pelanggan.');
    if (!phone.trim()) return setError('Isi nomor WhatsApp atau telepon pelanggan.');
    if (selected.length === 0) return setError('Pilih minimal satu layanan.');
    if (wantsPpf && !ppfAreaChosen) return setError('Pilih bagian PPF: Eksterior, Interior, atau keduanya.');
    if (isFullAccess && !storeId) return setError('Pilih toko dulu.');
    if (!date) return setError('Pilih tanggal.');
    if (lightOnly && confirm && !time) return setError('Pilih jam kedatangan untuk layanan ini.');

    setSubmitting(true);
    setError(null);

    try {
      const res = await staffApiFetch<{ data: { id: number }; message?: string }>('/api/staff/bookings', {
        method: 'POST',
        body: JSON.stringify({
          source,
          ...(canSetCategory && category !== 'penjualan' ? { booking_category: category } : {}),
          customer_name: customerName.trim(),
          phone_number: phone.trim(),
          ...(isFullAccess ? { store_id: storeId } : {}),
          services: selected,
          ...(wantsPpf ? { ppf_exterior: ppfExterior, ppf_interior: ppfInterior, ppf_scope: showScope ? ppfScope : null } : {}),
          preferred_date: date,
          preferred_time: lightOnly ? time : null,
          vehicle_plate: plate.trim() || null,
          vehicle_brand: brand.trim() || null,
          vehicle_model: model.trim() || null,
          vehicle_variant: variant.trim() || null,
          vehicle_year: year.trim() ? Number(year) : null,
          vehicle_color: color.trim() || null,
          vehicle_size: size,
          vehicle_power: power,
          notes: notes.trim() || null,
          confirm,
        }),
      });
      await clearDraft();
      hapticSuccess();
      router.replace({ pathname: '/staff/bookings/[id]', params: { id: String(res.data.id) } } as never);
    } catch (err) {
      hapticError();
      setError(err instanceof ApiError ? err.message : 'Booking gagal dibuat. Periksa koneksi internet.');
    } finally {
      setSubmitting(false);
    }
  };

  const chip = (label: string, active: boolean, onPress: () => void, key?: string) => (
    <Pressable key={key ?? label} style={[styles.option, active && styles.optionActive]} onPress={() => { hapticLight(); onPress(); }} accessibilityRole="button" accessibilityState={{ selected: active }}>
      <Text style={[styles.optionText, active && styles.optionTextActive]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );

  const sectionHead = (title: string) => <Text style={styles.sectionTitle}>{title}</Text>;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={8} accessibilityRole="button" accessibilityLabel="Kembali">
          <Ionicons name="chevron-back" size={22} color={colors.textSecondary} />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={styles.title} numberOfLines={1}>Buat booking</Text>
        </View>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.section}>
            {sectionHead('Pelanggan')}
            <View style={styles.optionRow}>{SOURCES.map((s) => chip(s.label, source === s.value, () => setSource(s.value), s.value))}</View>
            {canSetCategory ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Kategori</Text>
                <View style={styles.optionRow}>{CATEGORIES.map((c) => chip(c.label, category === c.value, () => setCategory(c.value), c.value))}</View>
              </View>
            ) : null}
            <Field label="Nama" styles={styles} focusColor={colors.accent} placeholder="Nama pelanggan" placeholderTextColor={colors.textMuted} value={customerName} onChangeText={setCustomerName} maxLength={255} />
            <Field label="No. WhatsApp / Telepon" styles={styles} focusColor={colors.accent} placeholder="08xxxxxxxxxx" placeholderTextColor={colors.textMuted} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={50} />
          </View>

          <View style={styles.section}>
            {sectionHead('Layanan')}
            <View style={styles.optionWrap}>{services.map((s) => chip(s.label, selected.includes(s.key), () => toggleService(s.key), s.key))}</View>

            {wantsPpf ? (
              <>
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Bagian PPF</Text>
                  <View style={styles.optionRow}>
                    {chip('Eksterior', ppfExterior, () => setPpfExterior((v) => !v))}
                    {chip('Interior', ppfInterior, () => setPpfInterior((v) => !v))}
                  </View>
                  {!ppfAreaChosen ? <Text style={styles.helper}>Pilih Eksterior, Interior, atau keduanya.</Text> : null}
                </View>
                {showScope ? (
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>Cakupan eksterior</Text>
                    <View style={styles.optionRow}>
                      {chip('Full Body', ppfScope === 'full_body', () => setPpfScope((v) => (v === 'full_body' ? null : 'full_body')))}
                      {chip('Part', ppfScope === 'partial', () => setPpfScope((v) => (v === 'partial' ? null : 'partial')))}
                    </View>
                  </View>
                ) : null}
              </>
            ) : null}
          </View>

          <View style={styles.section}>
            {sectionHead('Jadwal')}
            {isFullAccess ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Toko</Text>
                <View style={styles.optionWrap}>{stores.map((s) => chip(s.name, storeId === s.id, () => setStoreId(s.id), String(s.id)))}</View>
              </View>
            ) : null}
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Tanggal</Text>
              <DateField value={date} onChange={setDate} placeholder="Pilih tanggal" minDate={todayKey()} colors={colors} />
            </View>
            {date && pickedDay?.closed ? <Text style={styles.warnText}>Toko tutup di tanggal ini.</Text> : null}
            {workingDays.length > 0 ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Kapasitas toko ({workingDays.length} hari kerja)</Text>
                <View style={styles.capRow}>
                  {workingDays.map((d) => {
                    const cap = d.default_capacity ?? 0;
                    const used = d.used ?? 0;
                    const full = used >= cap;

                    return (
                      <View key={d.date} style={[styles.capChip, full && styles.capChipFull]}>
                        <Text style={[styles.capDate, full && styles.capTextFull]}>{shortDate(d.date)}</Text>
                        <Text style={[styles.capNum, full && styles.capTextFull]}>{used}/{cap}</Text>
                      </View>
                    );
                  })}
                </View>
                {fullDays.length > 0 && confirm ? <Text style={styles.warnText}>Ada hari penuh, pilih tanggal lain.</Text> : null}
              </View>
            ) : null}
            {lightOnly ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Jam kedatangan{confirm ? ' (wajib)' : ''}</Text>
                {slots.length === 0 ? (
                  <Text style={styles.helper}>{effectiveStoreId && date ? 'Tidak ada slot jam untuk tanggal ini.' : 'Pilih toko dan tanggal dulu.'}</Text>
                ) : (
                  <View style={styles.optionWrap}>
                    {slots.map((s) => (
                      <Pressable
                        key={s.slot}
                        disabled={!s.available}
                        style={[styles.option, time === s.slot && styles.optionActive, !s.available && styles.optionOff]}
                        onPress={() => { hapticLight(); setTime(s.slot); }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: time === s.slot, disabled: !s.available }}
                      >
                        <Text style={[styles.optionText, time === s.slot && styles.optionTextActive]}>
                          {s.slot}{lightInfo.get(s.slot) ? ` · ${lightInfo.get(s.slot)!.used}/${lightInfo.get(s.slot)!.capacity}` : ''}{s.available ? '' : ' (penuh)'}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            ) : null}
          </View>

          <View style={styles.section}>
            {sectionHead('Kendaraan')}
            <Field label="Plat nomor" styles={styles} focusColor={colors.accent} placeholder="B 1234 ABC" placeholderTextColor={colors.textMuted} value={plate} onChangeText={setPlate} autoCapitalize="characters" maxLength={20} />
            <View style={styles.row2}>
              <View style={styles.flex1}><Field label="Merek" styles={styles} focusColor={colors.accent} placeholder="Toyota" placeholderTextColor={colors.textMuted} value={brand} onChangeText={setBrand} maxLength={80} /></View>
              <View style={styles.flex1}><Field label="Model" styles={styles} focusColor={colors.accent} placeholder="Fortuner" placeholderTextColor={colors.textMuted} value={model} onChangeText={setModel} maxLength={120} /></View>
            </View>
            <View style={styles.row2}>
              <View style={styles.flex1}><Field label="Varian" styles={styles} focusColor={colors.accent} placeholder="VRZ" placeholderTextColor={colors.textMuted} value={variant} onChangeText={setVariant} maxLength={120} /></View>
              <View style={styles.flex1}><Field label="Tahun" styles={styles} focusColor={colors.accent} placeholder="2024" placeholderTextColor={colors.textMuted} value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} /></View>
            </View>
            <Field label="Warna" styles={styles} focusColor={colors.accent} placeholder="Hitam" placeholderTextColor={colors.textMuted} value={color} onChangeText={setColor} maxLength={40} />
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Jenis bahan bakar</Text>
              <View style={styles.optionRow}>{POWERS.map((p) => chip(p.label, power === p.value, () => setPower((v) => (v === p.value ? null : p.value)), p.value))}</View>
            </View>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Ukuran mobil</Text>
              <View style={styles.optionRow}>{SIZES.map((s) => chip(s, size === s, () => setSize((v) => (v === s ? null : s)), s))}</View>
            </View>
          </View>

          <View style={styles.section}>
            {sectionHead('Catatan')}
            <Field label="Catatan (opsional)" styles={styles} focusColor={colors.accent} placeholder="Permintaan khusus pelanggan" placeholderTextColor={colors.textMuted} value={notes} onChangeText={setNotes} multiline maxLength={2000} />
            <View style={styles.switchRow}>
              <View style={styles.flex1}>
                <Text style={styles.switchTitle}>Langsung dikonfirmasi</Text>
                <Text style={styles.helper}>{confirm ? 'Kapasitas toko langsung terpakai.' : 'Disimpan sebagai menunggu konfirmasi; kapasitas belum terpakai.'}</Text>
              </View>
              <Toggle value={confirm} onValueChange={setConfirm} />
            </View>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <PressableScale style={[styles.submit, submitting && styles.submitDisabled]} onPress={handleSubmit} disabled={submitting} accessibilityRole="button" accessibilityLabel="Buat booking">
            {submitting ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.submitText}>Buat booking</Text>
            )}
          </PressableScale>
        </View>
      </KeyboardAvoidingView>

    </SafeAreaView>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean, insetsBottom: number) {
  const screenBg = isDark ? colors.bg : '#f7f7f9';
  const card = isDark ? colors.surface : '#ffffff';
  const chipBg = isDark ? colors.surfaceElevated : '#efeff4';
  const line = isDark ? colors.border : '#e8e8ee';
  const border = { borderWidth: StyleSheet.hairlineWidth, borderColor: line } as const;

  return StyleSheet.create({
    flex: { flex: 1 },
    flex1: { flex: 1 },
    container: { flex: 1, backgroundColor: screenBg },

    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: spacing.md },
    backButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: card, ...border },
    headerText: { flex: 1, gap: 2 },
    title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.4, color: colors.textPrimary },

    form: { paddingHorizontal: 20, paddingBottom: spacing.xl, gap: 14 },
    section: { gap: 16, padding: 20, borderRadius: 22, backgroundColor: card, ...border },
    sectionTitle: { fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: colors.textPrimary },

    field: { gap: 6 },
    fieldLabel: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
    helper: { fontSize: 12, fontWeight: '500', color: colors.textMuted, lineHeight: 18 },
    capRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    capChip: { alignItems: 'center', minWidth: 68, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 14, backgroundColor: chipBg, ...border },
    capChipFull: { backgroundColor: colors.dangerBg },
    capDate: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
    capNum: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
    capTextFull: { color: colors.danger },
    warnText: { fontSize: 12, fontWeight: '600', color: colors.danger, lineHeight: 18 },
    input: { height: 52, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: line, backgroundColor: card, fontSize: fontSize.sm + 1, color: colors.textPrimary },
    textarea: { height: undefined, minHeight: 96, paddingTop: 14, textAlignVertical: 'top' },
    row2: { flexDirection: 'row', gap: 12 },

    optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    optionWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    option: { minHeight: 44, paddingHorizontal: 16, borderRadius: 14, alignItems: 'center', justifyContent: 'center', ...border },
    optionActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    optionOff: { opacity: 0.4 },
    optionText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
    optionTextActive: { color: '#ffffff' },

    helperRow: { flexDirection: 'row' },
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    switchTitle: { fontSize: fontSize.sm + 1, fontWeight: '600', color: colors.textPrimary },

    errorBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, padding: 14, borderRadius: 16, backgroundColor: colors.dangerBg },
    errorText: { flex: 1, fontSize: fontSize.sm, fontWeight: '600', color: colors.danger, lineHeight: 20 },

    footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(insetsBottom, 12), backgroundColor: screenBg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line },
    submit: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 54, borderRadius: 18, backgroundColor: colors.accent,
    },
    submitDisabled: { opacity: 0.7 },
    submitText: { fontSize: fontSize.base, fontWeight: '600', color: '#ffffff' },
  });
}
