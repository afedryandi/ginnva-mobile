import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView, ActivityIndicator, KeyboardAvoidingView, type TextInputProps } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { AppText as Text, AppTextInput } from '@/components/ui/AppText';
import { PressableScale } from '@/components/ui/PressableScale';
import { darkColors, fontSize, spacing, radius } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { useStaffAuth } from '@/lib/staff-auth-context';
import { useFormDraft } from '@/lib/form-draft';
import { hapticSuccess, hapticError, hapticLight } from '@/lib/haptics';

interface ConfirmedBooking {
  id: number;
  booking_number: string;
  customer_name: string;
  phone_number: string | null;
}

interface ChecklistTemplate {
  pekerjaan: string[];
  extra_service: string[];
  perlengkapan: string[];
}

interface ChecklistRow {
  custom?: boolean;
  label: string;
  is_checked: boolean;
}

type Checklist = Record<'pekerjaan' | 'extra_service' | 'perlengkapan', ChecklistRow[]>;

// Menambah perlengkapan ketikan sendiri. Nama yang sudah ada (tanpa melihat huruf besar) tidak digandakan, cukup dicentang.
function withCustomItem(rows: ChecklistRow[], text: string): ChecklistRow[] {
  const label = text.trim();
  if (!label) return rows;

  const same = (row: ChecklistRow) => row.label.toLowerCase() === label.toLowerCase();

  return rows.some(same)
    ? rows.map((row) => (same(row) ? { ...row, is_checked: true } : row))
    : [...rows, { label, is_checked: true, custom: true }];
}

const CATEGORY_LABELS: Record<keyof Checklist, string> = {
  pekerjaan: 'Uraian pekerjaan',
  extra_service: 'Extra services',
  perlengkapan: 'Perlengkapan kendaraan',
};

const VEHICLE_TYPES: { value: string; label: string }[] = [
  { value: 'sedan', label: 'Sedan' },
  { value: 'suv', label: 'SUV' },
  { value: 'mpv', label: 'MPV' },
  { value: 'jeep', label: 'Jeep' },
];

const FUEL_LEVELS: { value: string; label: string }[] = [
  { value: 'e', label: 'E' },
  { value: 'quarter', label: '1/4' },
  { value: 'half', label: '1/2' },
  { value: 'three_quarter', label: '3/4' },
  { value: 'f', label: 'F' },
];

// Kolom isian berlabel: label kecil di atas, kotak lembut tanpa garis tepi, dan cincin merah tipis saat sedang diisi.
function Field({ label, styles, focusColor, locked, ...input }: { label: string; styles: ReturnType<typeof createStyles>; focusColor: string; locked?: boolean } & TextInputProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <AppTextInput
        {...input}
        onFocus={(e) => { setFocused(true); input.onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); input.onBlur?.(e); }}
        editable={!locked}
        style={[styles.input, input.multiline && styles.textarea, focused && { borderColor: focusColor }, locked && { opacity: 0.55 }]}
      />
    </View>
  );
}

// SPK diisi langsung dari HP saat inspeksi kendaraan di lapangan
// (diminta user 2026-09-16). Checklist dicentang/tidak; khusus Perlengkapan kendaraan bisa ditambah item ketikan sendiri (2026-12-23).
// Tampilan dirancang ulang 2026-11-13: kartu putih di atas latar abu-putih, kolom isian berlabel, checklist yang bisa diketuk per baris,
// dan tombol simpan yang selalu terlihat di bawah.
export default function CreateSpkScreen() {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark, insets.bottom), [colors, isDark, insets.bottom]);
  const accentText = isDark ? '#ff6b8f' : '#cc1042';

  // Dibuka dari detail booking: bookingId terisi, jadi langsung ke form untuk booking itu tanpa memilih lagi.
  const { bookingId: bookingIdParam } = useLocalSearchParams<{ bookingId?: string }>();
  // Lembar Penerimaan hanya dibuka dari detail booking (Fase 1 rombakan alur, 2026-11-28): tanpa bookingId tidak ada form.
  const [step, setStep] = useState<'empty' | 'form'>('empty');
  const [loadingBookings, setLoadingBookings] = useState(!!bookingIdParam);
  const [selectedBooking, setSelectedBooking] = useState<ConfirmedBooking | null>(null);

  const [vehiclePlate, setVehiclePlate] = useState('');
  const [vehicleVin, setVehicleVin] = useState('');
  const [vehicleBrand, setVehicleBrand] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleVariant, setVehicleVariant] = useState('');
  const [vehicleYear, setVehicleYear] = useState('');
  const [vehicleType, setVehicleType] = useState<string | null>(null);
  const [vehicleKm, setVehicleKm] = useState('');
  const [fuelLevel, setFuelLevel] = useState<string | null>(null);
  // Jenis tenaga dan kolom yang dibaca dari booking (Fase 0 rombakan alur): BBM untuk bensin, Battery untuk listrik, keduanya untuk hybrid atau bila belum diketahui.
  const [vehicleInfo, setVehicleInfo] = useState<{ shows_fuel: boolean; shows_battery: boolean; locked: string[] }>({ shows_fuel: true, shows_battery: true, locked: [] });
  const [batteryNote, setBatteryNote] = useState('');
  const [notes, setNotes] = useState('');
  const [checklist, setChecklist] = useState<Checklist>({ pekerjaan: [], extra_service: [], perlengkapan: [] });

  const [newItem, setNewItem] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Draf baru aktif setelah checklist dan data booking selesai dimuat, supaya isian draf tidak tertimpa.
  const [formLoaded, setFormLoaded] = useState(false);
  const { staff } = useStaffAuth();
  const clearDraft = useFormDraft({
    ownerId: staff?.id,
    formKey: `spk-${bookingIdParam ?? 'baru'}`,
    enabled: formLoaded,
    values: { vehiclePlate, vehicleVin, vehicleBrand, vehicleModel, vehicleVariant, vehicleYear, vehicleType, vehicleKm, fuelLevel, batteryNote, notes, checklist, newItem },
    summary: [selectedBooking?.customer_name, vehiclePlate.trim()].filter(Boolean).join(' · '),
    onResume: (d) => {
      setVehiclePlate(d.vehiclePlate);
      setVehicleVin(d.vehicleVin);
      setVehicleBrand(d.vehicleBrand);
      setVehicleModel(d.vehicleModel);
      setVehicleVariant(d.vehicleVariant);
      setVehicleYear(d.vehicleYear);
      setVehicleType(d.vehicleType);
      setVehicleKm(d.vehicleKm);
      setFuelLevel(d.fuelLevel);
      setBatteryNote(d.batteryNote);
      setNotes(d.notes);
      setChecklist(d.checklist);
      setNewItem(d.newItem);
    },
  });

  useEffect(() => {
    if (!bookingIdParam) return;

    staffApiFetch<{ data: { id: number; booking_number?: string; customer_name?: string | null; phone_number?: string | null; customer?: { name?: string | null; phone_number?: string | null } | null } }>(`/api/staff/bookings/${bookingIdParam}`)
      .then((res) => pickBooking({
        id: res.data.id,
        booking_number: res.data.booking_number ?? '',
        // Nama dan telepon di booking sendiri didahulukan: booking buatan staf (tanpa akun pelanggan) tidak punya relasi pelanggan.
        customer_name: res.data.customer_name || res.data.customer?.name || '',
        phone_number: res.data.phone_number || res.data.customer?.phone_number || null,
      }))
      .catch(() => hapticError())
      .finally(() => setLoadingBookings(false));
  }, []);

  const pickBooking = (booking: ConfirmedBooking) => {
    setSelectedBooking(booking);
    openForm(booking.id);
  };

  // Dengan bookingId, kendaraan (plat, merek/model, tahun, VIN), catatan, dan Uraian Pekerjaan yang dipesan pelanggan terisi otomatis dari
  // booking, sama dengan form SPK di panel (2026-11-27). Semuanya tetap bisa diubah. Gagal menarik data booking tidak menghalangi form.
  const openForm = (bookingId?: number) => {
    hapticLight();
    setStep('form');

    const templateReq = staffApiFetch<{ data: ChecklistTemplate }>('/api/staff/spks/checklist-template');
    const prefillReq = bookingId
      ? staffApiFetch<{ data: { fields: Record<string, string | number | null>; work_items: string[]; vehicle?: { shows_fuel: boolean; shows_battery: boolean; locked: string[] } } }>(`/api/staff/spks/prefill-from-booking?booking_id=${bookingId}`).catch(() => null)
      : Promise.resolve(null);

    Promise.all([templateReq, prefillReq])
      .then(([tpl, pre]) => {
        const template = tpl.data;
        const workItems = pre?.data.work_items ?? [];
        setChecklist((prev) => ({
          pekerjaan: template.pekerjaan.map((label) => ({ label, is_checked: workItems.includes(label) })),
          extra_service: template.extra_service.map((label) => ({ label, is_checked: false })),
          // Item ketikan sendiri yang sudah ditambahkan sebelum daftar bawaan selesai dimuat tidak boleh hilang.
          perlengkapan: prev.perlengkapan.reduce(
            (rows, row) => withCustomItem(rows, row.label),
            template.perlengkapan.map((label): ChecklistRow => ({ label, is_checked: false })),
          ),
        }));

        if (pre) {
          const f = pre.data.fields;
          if (pre.data.vehicle) setVehicleInfo(pre.data.vehicle);
          // Hanya mengisi kolom yang masih kosong, supaya ketikan staf tidak tertimpa.
          setVehiclePlate((v) => v || String(f.vehicle_plate ?? ''));
          setVehicleVin((v) => v || String(f.vehicle_vin ?? ''));
          setVehicleBrand((v) => v || String(f.vehicle_brand ?? ''));
          setVehicleModel((v) => v || String(f.vehicle_model ?? ''));
          setVehicleVariant((v) => v || String(f.vehicle_variant ?? ''));
          setVehicleYear((v) => v || String(f.vehicle_year ?? ''));
          setNotes((v) => v || String(f.notes ?? ''));
        }
        setFormLoaded(true);
      })
      .catch(() => hapticError());
  };

  const toggleItem = (category: keyof Checklist, index: number) => {
    hapticLight();
    setChecklist((prev) => ({
      ...prev,
      [category]: prev[category].map((row, i) => (i === index ? { ...row, is_checked: !row.is_checked } : row)),
    }));
  };

  const addItem = () => {
    if (!newItem.trim()) return;
    hapticLight();
    setChecklist((prev) => ({ ...prev, perlengkapan: withCustomItem(prev.perlengkapan, newItem) }));
    setNewItem('');
  };

  const removeItem = (label: string) => {
    hapticLight();
    setChecklist((prev) => ({ ...prev, perlengkapan: prev.perlengkapan.filter((row) => row.label !== label) }));
  };

  const handleSubmit = async () => {
    if (!selectedBooking || submitting) return;

    setSubmitting(true);
    setError(null);

    const checklistItems = (['pekerjaan', 'extra_service', 'perlengkapan'] as const).flatMap((category) =>
      // Teks yang sudah diketik tapi belum ditekan Tambah tetap ikut tersimpan.
      (category === 'perlengkapan' ? withCustomItem(checklist[category], newItem) : checklist[category]).map((row) => ({ category, label: row.label, is_checked: row.is_checked }))
    );

    try {
      const res = await staffApiFetch<{ data: { id: number } }>('/api/staff/spks', {
        method: 'POST',
        body: JSON.stringify({
          booking_id: selectedBooking.id,
          customer_name: selectedBooking.customer_name,
          phone_number: selectedBooking.phone_number,
          vehicle_plate: vehiclePlate.trim() || undefined,
          vehicle_vin: vehicleVin.trim() || undefined,
          vehicle_brand: vehicleBrand.trim() || undefined,
          vehicle_model: vehicleModel.trim() || undefined,
          vehicle_variant: vehicleVariant.trim() || undefined,
          vehicle_year: vehicleYear.trim() || undefined,
          vehicle_type: vehicleType ?? undefined,
          vehicle_km: vehicleKm.trim() ? Number(vehicleKm) : undefined,
          fuel_level: fuelLevel ?? undefined,
          battery_note: batteryNote.trim() || undefined,
          checked_in_at: new Date().toISOString(),
          notes: notes.trim() || undefined,
          checklist_items: checklistItems,
        }),
      });
      await clearDraft();
      hapticSuccess();
      // SPK sudah tersimpan: buka detailnya, lalu langsung lanjut ke inspeksi Kondisi Kendaraan. Kalau inspeksi ditunda (kembali atau aplikasi
      // ditutup), SPK tetap ada dan kartu Kondisi Kendaraan di detailnya bisa dilanjutkan kapan saja.
      const spkId = String(res.data.id);
      router.replace({ pathname: '/staff/spks/[id]', params: { id: spkId } } as never);
      router.push({ pathname: '/staff/spks/damage', params: { id: spkId } } as never);
    } catch (err) {
      hapticError();
      setError(err instanceof ApiError ? err.message : 'Gagal membuat SPK. Periksa koneksi internet.');
    } finally {
      setSubmitting(false);
    }
  };

  const inForm = step === 'form';

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Kembali"
        >
          <Ionicons name="chevron-back" size={22} color={colors.textSecondary} />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={styles.title} numberOfLines={1}>Lembar penerimaan</Text>
        </View>
      </View>

      {!inForm ? (
        <View style={styles.centerState}>
          {loadingBookings ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <Text style={styles.centerStateText}>Lembar Penerimaan dibuka dari detail booking: menu Aksi, lalu Lembar Penerimaan.</Text>
          )}
        </View>
      ) : (
        <KeyboardAvoidingView style={styles.flex} behavior="padding">
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {/* Booking yang dipilih */}
            <View style={styles.bookingSummary}>
              <View style={styles.bookingText}>
                <Text style={styles.bookingCustomer} numberOfLines={1}>{selectedBooking?.customer_name}</Text>
                <Text style={styles.bookingNumber} numberOfLines={1}>{selectedBooking?.booking_number}</Text>
              </View>
            </View>

            {/* Data kendaraan */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Data kendaraan</Text>
              </View>

              <Field label="No. polisi" styles={styles} focusColor={colors.accent} placeholder="B 1234 ABC" placeholderTextColor={colors.textMuted} value={vehiclePlate} onChangeText={setVehiclePlate} autoCapitalize="characters" locked={vehicleInfo.locked.includes('vehicle_plate')} />
              <Field label="No. rangka" styles={styles} focusColor={colors.accent} placeholder="Nomor rangka (VIN)" placeholderTextColor={colors.textMuted} value={vehicleVin} onChangeText={setVehicleVin} autoCapitalize="characters" />
              {/* Istilah sama dengan Booking dan Memo: Merek, Model, Varian, Tahun. */}
              <View style={styles.row2}>
                <View style={styles.flex1}>
                  <Field label="Merek" styles={styles} focusColor={colors.accent} placeholder="Toyota" placeholderTextColor={colors.textMuted} value={vehicleBrand} onChangeText={setVehicleBrand} maxLength={80} locked={vehicleInfo.locked.includes('vehicle_brand')} />
                </View>
                <View style={styles.flex1}>
                  <Field label="Model" styles={styles} focusColor={colors.accent} placeholder="Fortuner" placeholderTextColor={colors.textMuted} value={vehicleModel} onChangeText={setVehicleModel} maxLength={120} locked={vehicleInfo.locked.includes('vehicle_model')} />
                </View>
              </View>
              <View style={styles.row2}>
                <View style={styles.flex1}>
                  <Field label="Varian" styles={styles} focusColor={colors.accent} placeholder="VRZ" placeholderTextColor={colors.textMuted} value={vehicleVariant} onChangeText={setVehicleVariant} maxLength={120} locked={vehicleInfo.locked.includes('vehicle_variant')} />
                </View>
                <View style={styles.flex1}>
                  <Field label="Tahun" styles={styles} focusColor={colors.accent} placeholder="2024" placeholderTextColor={colors.textMuted} value={vehicleYear} onChangeText={setVehicleYear} keyboardType="number-pad" maxLength={4} locked={vehicleInfo.locked.includes('vehicle_year')} />
                </View>
              </View>

              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Jenis</Text>
                <View style={styles.optionRow}>
                  {VEHICLE_TYPES.map((t) => {
                    const active = vehicleType === t.value;

                    return (
                      <Pressable key={t.value} style={[styles.option, active && styles.optionActive]} onPress={() => { hapticLight(); setVehicleType((prev) => (prev === t.value ? null : t.value)); }} accessibilityRole="button" accessibilityState={{ selected: active }}>
                        <Text style={[styles.optionText, active && styles.optionTextActive]}>{t.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.row2}>
                <View style={styles.flex1}>
                  <Field label="Kilometer" styles={styles} focusColor={colors.accent} placeholder="0" placeholderTextColor={colors.textMuted} value={vehicleKm} onChangeText={setVehicleKm} keyboardType="number-pad" />
                </View>
                {vehicleInfo.shows_battery ? (
                <View style={styles.flex1}>
                  <Field label="Battery" styles={styles} focusColor={colors.accent} placeholder="Kondisi battery (mobil listrik)" placeholderTextColor={colors.textMuted} value={batteryNote} onChangeText={setBatteryNote} />
                </View>
                ) : null}
              </View>

              {vehicleInfo.shows_fuel ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>BBM</Text>
                <View style={styles.optionRow}>
                  {FUEL_LEVELS.map((f) => {
                    const active = fuelLevel === f.value;

                    return (
                      <Pressable key={f.value} style={[styles.option, styles.optionFuel, active && styles.optionActive]} onPress={() => { hapticLight(); setFuelLevel((prev) => (prev === f.value ? null : f.value)); }} accessibilityRole="button" accessibilityLabel={`BBM ${f.label}`} accessibilityState={{ selected: active }}>
                        <Text style={[styles.optionText, active && styles.optionTextActive]}>{f.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              ) : null}
            </View>

            {/* Daftar periksa */}
            {(['pekerjaan', 'extra_service', 'perlengkapan'] as const).map((category) => {
              const rows = checklist[category];
              const done = rows.filter((r) => r.is_checked).length;

              return (
                <View key={category} style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionTitle}>{CATEGORY_LABELS[category]}</Text>
                    {rows.length > 0 ? <Text style={styles.counter}>{done}/{rows.length}</Text> : null}
                  </View>

                  <View style={styles.checklist}>
                    {rows.map((row, index) => (
                      <Pressable
                        key={row.label}
                        style={[styles.checkRow, index > 0 && styles.checkRowBorder]}
                        onPress={category === 'pekerjaan' ? undefined : () => toggleItem(category, index)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: row.is_checked }}
                      >
                        <View style={[styles.checkBox, row.is_checked && styles.checkBoxOn]}>
                          {row.is_checked ? <Ionicons name="checkmark" size={16} color="#ffffff" /> : null}
                        </View>
                        <Text style={[styles.checkLabel, row.is_checked && styles.checkLabelOn]}>{row.label}</Text>
                        {row.custom ? (
                          <Pressable onPress={() => removeItem(row.label)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Hapus ${row.label}`}>
                            <Ionicons name="close-circle-outline" size={22} color={colors.textMuted} />
                          </Pressable>
                        ) : null}
                      </Pressable>
                    ))}
                  </View>

                  {category === 'perlengkapan' ? (
                    <View style={styles.addRow}>
                      <AppTextInput
                        style={[styles.input, styles.flex1]}
                        placeholder="Perlengkapan lain"
                        placeholderTextColor={colors.textMuted}
                        value={newItem}
                        onChangeText={setNewItem}
                        onSubmitEditing={addItem}
                        maxLength={255}
                        returnKeyType="done"
                      />
                      <PressableScale style={styles.addButton} onPress={addItem} accessibilityRole="button" accessibilityLabel="Tambah perlengkapan">
                        <Ionicons name="add" size={24} color="#ffffff" />
                      </PressableScale>
                    </View>
                  ) : null}
                </View>
              );
            })}

            {/* Catatan */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Catatan</Text>
                <Text style={styles.optionalTag}>opsional</Text>
              </View>
              <Field label="Catatan tambahan" styles={styles} focusColor={colors.accent} placeholder="Kondisi khusus, permintaan pelanggan, dan sebagainya" placeholderTextColor={colors.textMuted} value={notes} onChangeText={setNotes} multiline />
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Tombol simpan selalu terlihat di bawah */}
          <View style={styles.footer}>
            <PressableScale
              style={[styles.submit, submitting && styles.submitDisabled]}
              onPress={handleSubmit}
              disabled={submitting}
              accessibilityRole="button"
              accessibilityLabel="Simpan SPK"
            >
              {submitting ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.submitText}>Simpan SPK</Text>
              )}
            </PressableScale>
          </View>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean, insetsBottom: number) {
  // Sama dengan Beranda, Notifikasi, dan daftar SPK: latar abu-putih dengan kartu putih di mode terang; tingkat abu bawaan di mode gelap.
  const screenBg = isDark ? colors.bg : '#f7f7f9';
  const card = isDark ? colors.surface : '#ffffff';
  const chip = isDark ? colors.surfaceElevated : '#efeff4';
  const line = isDark ? colors.border : '#e8e8ee';
  const accentText = isDark ? '#ff6b8f' : '#cc1042';
  const border = { borderWidth: StyleSheet.hairlineWidth, borderColor: line } as const;

  return StyleSheet.create({
    flex: { flex: 1 },
    flex1: { flex: 1 },
    container: { flex: 1, backgroundColor: screenBg },

    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4, paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: spacing.md },
    backButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: card, ...border },
    headerText: { flex: 1, gap: 2 },
    title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.4, color: colors.textPrimary },
    subtitle: { fontSize: 12.5, fontWeight: '500', color: colors.textMuted },

    centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingBottom: 60 },
    centerStateText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textMuted, textAlign: 'center', lineHeight: 22 },
    emptyIconWrap: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs, backgroundColor: card, ...border },
    emptyTitle: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3, color: colors.textPrimary },

    bookingList: { paddingHorizontal: 20, paddingBottom: spacing.xxl, gap: 12 },
    bookingCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4, padding: 18, borderRadius: 22, backgroundColor: card, ...border },
    bookingSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4, padding: 20, borderRadius: 22, backgroundColor: card, ...border },
    bookingText: { flex: 1, gap: 2 },
    bookingCustomer: { fontSize: fontSize.base + 1, fontWeight: '600', color: colors.textPrimary },
    bookingNumber: { fontSize: 13, fontWeight: '500', color: colors.textMuted, fontVariant: ['tabular-nums'] },
    changeLink: { fontSize: 13, fontWeight: '600', color: accentText },

    form: { paddingHorizontal: 20, paddingBottom: spacing.xl, gap: 14 },
    section: { gap: 16, padding: 20, borderRadius: 22, backgroundColor: card, ...border },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    sectionTitle: { flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: colors.textPrimary },
    counter: { fontSize: 13, fontWeight: '600', color: colors.textMuted, fontVariant: ['tabular-nums'] },
    optionalTag: { fontSize: 12, fontWeight: '600', color: colors.textMuted },

    field: { gap: 6 },
    fieldLabel: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
    input: {
      height: 52, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: line,
      backgroundColor: card, fontSize: fontSize.sm + 1, color: colors.textPrimary,
    },
    textarea: { height: undefined, minHeight: 96, paddingTop: 14, textAlignVertical: 'top' },
    row2: { flexDirection: 'row', gap: 12 },

    optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    selectField: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, ...border },
    selectText: { flex: 1, fontSize: fontSize.sm + 1, fontWeight: '500', color: colors.textPrimary },
    sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
    sheet: { maxHeight: '70%', gap: 12, paddingHorizontal: 20, paddingTop: 18, paddingBottom: Math.max(insetsBottom, 16), borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: card },
    sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    sheetTitle: { fontSize: fontSize.base + 1, fontWeight: '700', color: colors.textPrimary },
    sheetList: { flexGrow: 0 },    option: { flex: 1, minWidth: 56, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', ...border },
    optionFuel: { height: 44, minWidth: 0 },
    optionActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    optionText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
    optionTextActive: { color: '#ffffff' },

    checklist: { marginHorizontal: -4 },
    addRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    addButton: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    checkRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingHorizontal: 4 },
    checkRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line },
    checkBox: { width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: isDark ? '#4b4b57' : '#cfcfd8' },
    checkBoxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    checkLabel: { flex: 1, fontSize: fontSize.sm + 1, fontWeight: '500', color: colors.textPrimary, lineHeight: 21 },
    checkLabelOn: { color: colors.textMuted },

    errorBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, padding: 14, borderRadius: 16, backgroundColor: colors.dangerBg },
    errorText: { flex: 1, fontSize: fontSize.sm, fontWeight: '600', color: colors.danger, lineHeight: 20 },

    footer: {
      paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(insetsBottom, 12),
      backgroundColor: screenBg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line,
    },
    submit: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 54, borderRadius: 18, backgroundColor: colors.accent,
    },
    submitDisabled: { opacity: 0.7 },
    submitText: { fontSize: fontSize.base, fontWeight: '600', color: '#ffffff' },
  });
}
