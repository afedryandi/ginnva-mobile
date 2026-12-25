import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView, KeyboardAvoidingView } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { StatusBar } from 'expo-status-bar';
import BookingPicker, { BookingOption } from '@/components/staff/BookingPicker';
import SpkPicker, { SpkOption } from '@/components/staff/SpkPicker';
import MemoLinesEditor, { MemoLine, toPayload } from '@/components/staff/MemoLinesEditor';
import { AppText as Text, AppTextInput as TextInput } from '@/components/ui/AppText';
import { PressableScale } from '@/components/ui/PressableScale';
import { FadeInUp } from '@/components/ui/FadeInUp';
import { darkColors, fontSize, spacing, radius, shadow } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { useStaffAuth } from '@/lib/staff-auth-context';
import { useFormDraft } from '@/lib/form-draft';
import { hapticSuccess, hapticError, hapticLight } from '@/lib/haptics';

const SHOW_BOOKING_LINK = false;

interface CreateMemoResponse {
  data: { id: number; flow?: string };
}

interface StoreOption {
  id: number;
  name: string;
}

function Section({ icon, title, optional, hint, styles, accentText, children }: {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  optional?: boolean;
  hint?: string;
  styles: ReturnType<typeof createStyles>;
  accentText: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {optional ? <Text style={styles.optionalTag}>Opsional</Text> : null}
      </View>
      {hint ? <Text style={styles.helperText}>{hint}</Text> : null}
      {children}
    </View>
  );
}

// Header memo dulu — barang ditambahkan satu-satu di layar detail setelah ini, supaya stok langsung berkurang begitu barang ditambah
// (bukan ditunda sampai seluruh form disubmit sekaligus).
export default function CreateMemoScreen() {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const accentText = isDark ? '#ff6b8f' : '#cc1042';
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, insets.bottom, isDark), [colors, insets.bottom, isDark]);
  const { staff } = useStaffAuth();
  // Sama pola dengan needsStorePicker di staff/inventory/[code].tsx — akun super_admin/direksi tidak terikat 1 toko, jadi WAJIB pilih
  // toko manual (backend menolak tanpa store_id untuk akun full-access, lihat MaterialMemoController::store()). Staff toko biasa tidak
  // melihat bagian ini sama sekali, otomatis pakai toko akunnya sendiri.
  const isFullAccess = staff?.role === 'super_admin' || staff?.role === 'direksi';

  const [stores, setStores] = useState<StoreOption[]>([]);
  const [storeId, setStoreId] = useState<number | null>(null);
  const [vehicleBrand, setVehicleBrand] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleVariant, setVehicleVariant] = useState('');
  const [vehicleYear, setVehicleYear] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  // Installer / Installer Leader wajib mengisi kendaraan, dan memo mereka diajukan ke store manager (barang dicatat gudang setelah disetujui).
  const isRequester = !!staff?.can_request_memo || !isFullAccess;
  const vehicleRequired = !!staff?.can_request_memo;
  const [spkNumber, setSpkNumber] = useState('');
  // SPK terkait (opsional), alur Booking -> SPK -> Memo. Datang dari tombol "Buat Memo Barang" di layar SPK (params) atau dipilih lewat tanda panah
  // di kolom Nomor SPK. Nomor yang diketik manual tetap boleh untuk memo tanpa SPK terdaftar (tidak tertaut).
  const params = useLocalSearchParams<{ spkId?: string; spkNumber?: string; spkCustomer?: string; spkStoreId?: string; spkLinked?: string; spkBrand?: string; spkModel?: string; spkVariant?: string; spkYear?: string; spkPlate?: string }>();
  const [spk, setSpk] = useState<{ id: number; spk_number: string; customer_name: string | null } | null>(null);
  const prefilledStore = useRef<number | null>(null);
  // Tautan ke booking (opsional): hanya booking toko memo yang belum selesai dan belum bermemo.
  const [booking, setBooking] = useState<BookingOption | null>(null);
  // SPK terpilih yang terikat booking: kendaraan dibaca dari booking dan tidak bisa diketik (Fase 0 rombakan alur).
  const [spkHasBooking, setSpkHasBooking] = useState(false);
  const vehicleLocked = !!booking || (spkHasBooking && !!spk);
  // Dibuka dari tombol di Detail SPK: SPK dan data kendaraan yang ikut terbawa tidak bisa diubah di sini (koreksinya di SPK). Kolom kendaraan yang
  // kosong di SPK tetap boleh diisi, supaya syarat wajib isi tetap bisa dipenuhi.
  const fromSpk = Number(params.spkId) > 0;
  const carriedLocked = (carried?: string) => fromSpk && !!carried?.trim();
  const [notes, setNotes] = useState('');
  // Alur admin (2026-12-17): admin mengajukan lengkap dengan installer pengambil dan daftar barang.
  const isAdminRequester = !!staff?.can_request_memo;
  const [pickupStaff, setPickupStaff] = useState<{ id: number; name: string }[]>([]);
  const [takenBy, setTakenBy] = useState<{ id: number; name: string } | null>(null);
  const [pickupSearch, setPickupSearch] = useState('');
  const [lines, setLines] = useState<MemoLine[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFullAccess) return;
    staffApiFetch<{ data: StoreOption[] }>('/api/stores', { skipAuth: true })
      .then((res) => setStores(res.data ?? []))
      .catch(() => setStores([]));
  }, [isFullAccess]);

  // Karyawan dicari lewat nama (server membatasi 20 hasil), bukan memuat semuanya.
  useEffect(() => {
    if (!isAdminRequester || takenBy) return;
    const t = setTimeout(() => {
      staffApiFetch<{ data: { id: number; name: string }[] }>(`/api/staff/memos/pickup-staff?search=${encodeURIComponent(pickupSearch.trim())}`)
        .then((res) => setPickupStaff(res.data ?? []))
        .catch(() => setPickupStaff([]));
    }, 300);

    return () => clearTimeout(t);
  }, [isAdminRequester, pickupSearch, takenBy]);

  // Isi awal dari layar SPK (params): SPK, nomornya, toko (akses penuh), dan kendaraan. Hanya sekali saat layar dibuka.
  useEffect(() => {
    const id = Number(params.spkId);
    if (!id) return;
    setSpk({ id, spk_number: params.spkNumber ?? '', customer_name: params.spkCustomer ?? null });
    setSpkHasBooking(params.spkLinked === '1');
    setSpkNumber(params.spkNumber ?? '');
    applyVehicle({ brand: params.spkBrand, model: params.spkModel, variant: params.spkVariant, year: params.spkYear, plate: params.spkPlate });
    const store = Number(params.spkStoreId);
    if (isFullAccess && store) {
      prefilledStore.current = store;
      setStoreId(store);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ganti toko (akses penuh) membatalkan booking dan SPK yang sudah dipilih, karena keduanya harus milik toko memo.
  // Toko yang baru saja diisi dari SPK dilewati (SPK itu memang milik toko tersebut).
  // Lewati saat layar pertama dibuka: tanpa ini SPK yang baru terbawa dari Detail SPK langsung terhapus lagi (galat "Pilih SPK dulu").
  const storeEffectReady = useRef(false);
  useEffect(() => {
    if (!storeEffectReady.current) {
      storeEffectReady.current = true;
      return;
    }
    setBooking(null);
    if (storeId !== null && storeId === prefilledStore.current) return;
    setSpk(null);
  }, [storeId]);

  // Kendaraan dari SPK atau booking terisi apa adanya per kolom (merek, model, varian, tahun, plat), tanpa menebak dari satu teks. Hanya mengisi yang
  // masih kosong. SPK lama menyimpan merek + model + varian di kolom merek; itu ikut utuh ke kolom Merek dan bisa dirapikan manual.
  const applyVehicle = (v: { brand?: string | null; model?: string | null; variant?: string | null; year?: string | number | null; plate?: string | null }) => {
    if (v.brand) setVehicleBrand((cur) => cur || String(v.brand));
    if (v.model) setVehicleModel((cur) => cur || String(v.model));
    if (v.variant) setVehicleVariant((cur) => cur || String(v.variant));
    if (v.year) setVehicleYear((cur) => cur || String(v.year));
    if (v.plate) setVehiclePlate((cur) => cur || String(v.plate));
  };

  const pickBooking = (picked: BookingOption | null) => {
    setBooking(picked);
    if (picked) {
      applyVehicle({ brand: picked.vehicle_brand, model: picked.vehicle_model, variant: picked.vehicle_variant, year: picked.vehicle_year, plate: picked.vehicle_plate });
    }
  };

  const pickSpk = (picked: SpkOption) => {
    setSpk({ id: picked.id, spk_number: picked.spk_number, customer_name: picked.customer_name });
    setSpkHasBooking(!!picked.booking_id);
    setSpkNumber(picked.spk_number);
    applyVehicle({ brand: picked.vehicle_brand, model: picked.vehicle_model, variant: picked.vehicle_variant, year: picked.vehicle_year, plate: picked.vehicle_plate });
  };

  // Mengetik nomor yang berbeda dari SPK yang dipilih melepas tautan (nomor manual = memo tanpa SPK terdaftar).
  const changeSpkNumber = (text: string) => {
    setSpkNumber(text);
    if (spk && text.trim() !== spk.spk_number) setSpk(null);
  };

  const clearDraft = useFormDraft({
    ownerId: staff?.id,
    formKey: params.spkId ? `memo-spk-${params.spkId}` : 'memo',
    values: { storeId, vehicleBrand, vehicleModel, vehicleVariant, vehicleYear, vehiclePlate, spkNumber, spk, spkHasBooking, notes, takenBy, lines },
    summary: [spkNumber.trim(), vehiclePlate.trim()].filter(Boolean).join(' · '),
    onResume: (d) => {
      // Ganti toko membatalkan SPK; toko dari draf memang pasangan SPK-nya.
      prefilledStore.current = d.storeId;
      setStoreId(d.storeId);
      setSpk(d.spk);
      setSpkHasBooking(d.spkHasBooking);
      setSpkNumber(d.spkNumber);
      setVehicleBrand(d.vehicleBrand);
      setVehicleModel(d.vehicleModel);
      setVehicleVariant(d.vehicleVariant);
      setVehicleYear(d.vehicleYear);
      setVehiclePlate(d.vehiclePlate);
      setNotes(d.notes);
      setTakenBy(d.takenBy);
      setLines(d.lines);
    },
  });

  const handleSubmit = async () => {
    if (submitting) return;
    if (isFullAccess && !storeId) {
      setError('Pilih toko dulu.');
      return;
    }
    if (!spk && !booking) {
      setError('Pilih SPK dulu. Memo selalu terikat ke pekerjaan.');
      return;
    }
    if (vehicleRequired && (!vehicleBrand.trim() || !vehicleModel.trim() || !vehiclePlate.trim())) {
      setError('Isi merek, model, dan plat nomor kendaraan.');
      return;
    }
    if (isAdminRequester && !takenBy) {
      setError('Pilih installer yang mengambil barang.');
      return;
    }
    if (isAdminRequester && lines.length === 0) {
      setError('Tambahkan minimal satu barang yang diminta.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await staffApiFetch<CreateMemoResponse>('/api/staff/memos', {
        method: 'POST',
        body: JSON.stringify({
          vehicle_brand: vehicleBrand.trim() || null,
          vehicle_model: vehicleModel.trim() || null,
          vehicle_variant: vehicleVariant.trim() || null,
          vehicle_year: vehicleYear.trim() ? Number(vehicleYear) : null,
          vehicle_plate: vehiclePlate.trim() || null,
          spk_number: spkNumber.trim() || null,
          spk_id: spk?.id ?? null,
          booking_id: booking?.id ?? null,
          notes: notes.trim() || null,
          ...(isFullAccess ? { store_id: storeId } : {}),
          ...(isAdminRequester ? { taken_by_user_id: takenBy?.id ?? null, lines: toPayload(lines) } : {}),
        }),
      });
      await clearDraft();
      hapticSuccess();
      // Memo pengajuan dibuka di layar pengajuan; memo langsung (akses penuh) tetap lanjut menambah barang.
      if ((res.data as { flow?: string }).flow === 'request') {
        router.replace({ pathname: '/staff/memos/request/[id]', params: { id: String(res.data.id) } } as never);
      } else {
        router.replace({ pathname: '/staff/memos/[id]', params: { id: String(res.data.id) } } as never);
      }
    } catch (err) {
      hapticError();
      setError(err instanceof ApiError ? err.message : 'Gagal membuat memo.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.roundButton} hitSlop={8} accessibilityRole="button" accessibilityLabel="Kembali">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={styles.title} numberOfLines={1}>Memo Baru</Text>
          {isFullAccess ? <Text style={styles.subtitle} numberOfLines={1}>Barang ditambah di langkah berikutnya</Text> : null}
        </View>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {isFullAccess ? (
            <FadeInUp index={0}>
              <Section
                icon="storefront-outline"
                title="Toko"
                hint="Akun ini tidak terikat ke satu toko, jadi pilih toko untuk memo ini."
                styles={styles}
                accentText={accentText}
              >
                <View style={styles.storeChips}>
                  {stores.map((s) => {
                    const active = storeId === s.id;

                    return (
                      <Pressable
                        key={s.id}
                        style={[styles.storeChip, active && styles.storeChipActive, fromSpk && !active && { opacity: 0.4 }]}
                        disabled={fromSpk}
                        onPress={() => {
                          hapticLight();
                          setStoreId(s.id);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        <Text style={[styles.storeChipText, active && styles.storeChipTextActive]}>{s.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </Section>
            </FadeInUp>
          ) : null}

          {/* Tautan booking disembunyikan dulu (2026-11-17); ubah SHOW_BOOKING_LINK untuk menampilkannya lagi. */}
          {SHOW_BOOKING_LINK ? (
          <FadeInUp index={1}>
            <Section
              icon="link-outline"
              title="Booking"
              hint="Pilih booking atau SPK; salah satunya wajib. Hanya booking toko ini yang belum selesai dan belum bermemo."
              styles={styles}
              accentText={accentText}
            >
              <BookingPicker value={booking} onChange={pickBooking} storeId={isFullAccess ? storeId : null} requireStore={isFullAccess} colors={colors} />
            </Section>
          </FadeInUp>
          ) : null}

          <FadeInUp index={2}>
            <Section icon="car-sport-outline" title="Kendaraan dan SPK" styles={styles} accentText={accentText} hint={vehicleLocked ? 'Kendaraan dibaca dari booking. Untuk mengoreksinya, ubah di booking.' : fromSpk ? 'Data dari SPK tidak bisa diubah di sini. Untuk mengoreksinya, ubah di SPK.' : undefined}>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Merek{vehicleRequired ? ' *' : ''}</Text>
                <TextInput style={[styles.input, (vehicleLocked || carriedLocked(params.spkBrand)) && { opacity: 0.55 }]} editable={!vehicleLocked && !carriedLocked(params.spkBrand)} placeholder="Mis. Toyota" placeholderTextColor={colors.textMuted} value={vehicleBrand} onChangeText={setVehicleBrand} maxLength={80} />
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Model{vehicleRequired ? ' *' : ''}</Text>
                <TextInput style={[styles.input, (vehicleLocked || carriedLocked(params.spkModel)) && { opacity: 0.55 }]} editable={!vehicleLocked && !carriedLocked(params.spkModel)} placeholder="Mis. Avanza" placeholderTextColor={colors.textMuted} value={vehicleModel} onChangeText={setVehicleModel} maxLength={120} />
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Varian</Text>
                <TextInput style={[styles.input, (vehicleLocked || carriedLocked(params.spkVariant)) && { opacity: 0.55 }]} editable={!vehicleLocked && !carriedLocked(params.spkVariant)} placeholder="Mis. 1.5 G" placeholderTextColor={colors.textMuted} value={vehicleVariant} onChangeText={setVehicleVariant} maxLength={120} />
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Tahun</Text>
                <TextInput style={[styles.input, (vehicleLocked || carriedLocked(String(params.spkYear ?? ''))) && { opacity: 0.55 }]} editable={!vehicleLocked && !carriedLocked(String(params.spkYear ?? ''))} placeholder="Mis. 2022" placeholderTextColor={colors.textMuted} value={vehicleYear} onChangeText={setVehicleYear} keyboardType="number-pad" maxLength={4} />
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Plat nomor{vehicleRequired ? ' *' : ''}</Text>
                <TextInput
                  style={[styles.input, (vehicleLocked || carriedLocked(params.spkPlate)) && { opacity: 0.55 }]}
                  editable={!vehicleLocked && !carriedLocked(params.spkPlate)}
                  placeholder="Mis. B 1234 XYZ"
                  placeholderTextColor={colors.textMuted}
                  value={vehiclePlate}
                  onChangeText={setVehiclePlate}
                  autoCapitalize="characters"
                />
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>SPK</Text>
                {fromSpk ? (
                  // Dari Detail SPK: SPK tidak bisa diganti di sini.
                  <TextInput
                    style={[styles.input, { opacity: 0.55 }]}
                    editable={false}
                    value={`${spkNumber}${spk?.customer_name ? ` — ${spk.customer_name}` : ''}`}
                  />
                ) : (
                  <SpkPicker
                    number={spkNumber}
                    onChangeNumber={changeSpkNumber}
                    linked={spk}
                    onPick={pickSpk}
                    storeId={isFullAccess ? storeId : null}
                    requireStore={isFullAccess}
                    borderColor={isDark ? colors.border : '#e8e8ee'}
                    pickOnly
                    colors={colors}
                  />
                )}
              </View>
            </Section>
          </FadeInUp>

          {isAdminRequester ? (
            <>
              <FadeInUp index={3}>
                <Section icon="person-outline" title="Installer Pengambil" hint="Installer yang meminta dan akan mengambil barang." styles={styles} accentText={accentText}>
                  {takenBy ? (
                    <View style={styles.storeChips}>
                      <View style={[styles.storeChip, styles.storeChipActive]}>
                        <Text style={[styles.storeChipText, styles.storeChipTextActive]}>{takenBy.name}</Text>
                      </View>
                      <Pressable
                        style={styles.storeChip}
                        onPress={() => {
                          hapticLight();
                          setTakenBy(null);
                          setPickupSearch('');
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Ganti installer pengambil"
                      >
                        <Text style={styles.storeChipText}>Ganti</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={{ gap: 8 }}>
                      <TextInput style={styles.input} placeholder="Cari nama installer" placeholderTextColor={colors.textMuted} value={pickupSearch} onChangeText={setPickupSearch} autoCapitalize="words" />
                      {pickupStaff.map((p) => (
                        <Pressable
                          key={p.id}
                          style={[styles.input, { justifyContent: 'center' }]}
                          onPress={() => {
                            hapticLight();
                            setTakenBy(p);
                          }}
                          accessibilityRole="button"
                        >
                          <Text style={styles.storeChipText}>{p.name}</Text>
                        </Pressable>
                      ))}
                      {pickupStaff.length === 0 ? <Text style={styles.helperText}>Tidak ada karyawan dengan nama itu.</Text> : null}
                    </View>
                  )}
                </Section>
              </FadeInUp>
              <FadeInUp index={3}>
                <Section icon="cube-outline" title="Barang yang Diminta" styles={styles} accentText={accentText}>
                  <MemoLinesEditor lines={lines} onChange={setLines} colors={colors} isDark={isDark} />
                </Section>
              </FadeInUp>
            </>
          ) : null}

          <FadeInUp index={4}>
            <Section icon="chatbox-ellipses-outline" title="Catatan" optional styles={styles} accentText={accentText}>
              <TextInput
                style={[styles.input, styles.textarea]}
                placeholder="Catatan tambahan"
                placeholderTextColor={colors.textMuted}
                value={notes}
                onChangeText={setNotes}
                multiline
              />
            </Section>
          </FadeInUp>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <PressableScale style={[styles.submitBtn, submitting && styles.submitBtnOff]} onPress={handleSubmit} disabled={submitting} accessibilityRole="button">
            <Text style={styles.submitText}>{submitting ? 'Mengirim...' : isFullAccess ? 'Buat memo dan tambah barang' : 'Ajukan pengambilan barang'}</Text>
          </PressableScale>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function createStyles(colors: typeof darkColors, insetsBottom: number, isDark: boolean) {
  const line = isDark ? colors.border : '#e8e8ee';
  const screenBg = isDark ? colors.bg : '#f7f7f9';
  const card = isDark ? colors.surface : '#ffffff';
  const hair = { borderWidth: StyleSheet.hairlineWidth, borderColor: line } as const;

  return StyleSheet.create({
    flex: { flex: 1 },
    container: { flex: 1, backgroundColor: screenBg },

    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4, paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: spacing.md },
    roundButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: card, ...hair },
    headerText: { flex: 1, gap: 2 },
    title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.4, color: colors.textPrimary },
    subtitle: { fontSize: 12.5, fontWeight: '500', color: colors.textMuted },

    form: { paddingHorizontal: 20, paddingTop: spacing.xs, gap: 14, paddingBottom: spacing.xxl + insetsBottom },

    section: {
      gap: 12,
      padding: 18,
      borderRadius: 22,
      backgroundColor: card,
      ...hair,
    },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    sectionTitle: { flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: colors.textPrimary },
    optionalTag: { fontSize: 13, fontWeight: '500', color: colors.textMuted },
    helperText: { fontSize: 12.5, color: colors.textMuted, lineHeight: 19 },

    fieldGroup: { gap: 6 },
    fieldLabel: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
    input: {
      minHeight: 50,
      paddingHorizontal: 16,
      borderRadius: 16,
      ...hair,
      backgroundColor: screenBg,
      fontSize: fontSize.sm,
      color: colors.textPrimary,
    },
    textarea: { minHeight: 96, paddingTop: 14, textAlignVertical: 'top' },

    storeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    storeChip: { flexDirection: 'row', alignItems: 'center', height: 40, paddingHorizontal: 16, borderRadius: 14, ...hair },
    storeChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    storeChipText: { fontSize: 13.5, fontWeight: '600', color: colors.textSecondary },
    storeChipTextActive: { color: '#ffffff' },

    errorBox: { padding: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.danger },
    errorText: { flex: 1, fontSize: fontSize.sm, fontWeight: '500', color: colors.danger, lineHeight: 20 },

    submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 54, borderRadius: 18, backgroundColor: colors.accent, marginTop: spacing.xs },
    submitBtnOff: { opacity: 0.6 },
    submitText: { color: '#ffffff', fontSize: fontSize.base, fontWeight: '600' },
  });
}
