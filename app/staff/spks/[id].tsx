import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView, ActivityIndicator, KeyboardAvoidingView, Alert, type TextInputProps } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { AppText as Text, AppTextInput } from '@/components/ui/AppText';
import { PressableScale } from '@/components/ui/PressableScale';
import { SpkFilmPartsCard } from '@/components/staff/SpkFilmPartsCard';
import { SpkAddServicesCard, type SpkServicesInfo } from '@/components/staff/SpkAddServicesCard';
import { SpkFailureCard } from '@/components/staff/SpkFailureCard';
import { CollapsibleSection } from '@/components/staff/CollapsibleSection';
import { SkeletonCards } from '@/components/ui/Skeleton';
import { darkColors, fontSize, spacing, radius } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { useStaffAuth } from '@/lib/staff-auth-context';
import { hapticSuccess, hapticError, hapticLight } from '@/lib/haptics';
import { DamageMark } from '@/components/spk/DamageDiagram';

interface SpkChecklistItem {
  id: number;
  category: 'pekerjaan' | 'extra_service' | 'perlengkapan';
  label: string;
  is_checked: boolean;
}

interface SpkDetail {
  id: number;
  spk_number: string;
  customer_name: string;
  phone_number: string | null;
  address: string | null;
  vehicle_plate: string | null;
  vehicle_vin: string | null;
  vehicle_brand: string | null;
  vehicle_model: string | null;
  vehicle_variant: string | null;
  vehicle_year: string | null;
  vehicle_type: string | null;
  vehicle_km: number | null;
  fuel_level: string | null;
  battery_note: string | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  notes: string | null;
  checklist_items: SpkChecklistItem[];
  damage_marks: DamageMark[];
  booking: { booking_number: string; installers?: { id: number; name: string }[] } | null;
  booking_id?: number | null;
  installers?: { id: number; name: string }[];
  store_id?: number | null;
  // Memo barang yang dibuat dari SPK ini (alur Booking -> SPK -> Memo).
  material_memos?: { id: number; memo_number: string; flow?: string | null; request_status?: string | null }[];
}

// Lama pengerjaan booking yang terikat SPK ini; baru diketahui setelah kondisi kendaraan diperiksa, jadi bisa diatur dari SPK.
interface DurationInfo {
  days: number;
  start_date: string | null;
  end_date: string | null;
  can_change: boolean;
  // Sudah ditetapkan dari SPK? Sebelum itu pelanggan belum melihat angka hari (hanya perkiraan internal).
  confirmed: boolean;
  min: number;
  max: number;
}

interface LinkableBooking {
  id: number;
  booking_number: string;
  customer_name: string;
}

type Category = 'pekerjaan' | 'extra_service' | 'perlengkapan';

const CATEGORY_LABELS: Record<Category, string> = {
  pekerjaan: 'Uraian pekerjaan',
  extra_service: 'Extra services',
  perlengkapan: 'Perlengkapan kendaraan',
};

const CATEGORY_ICONS: Record<Category, React.ComponentProps<typeof Ionicons>['name']> = {
  pekerjaan: 'construct-outline',
  extra_service: 'sparkles-outline',
  perlengkapan: 'briefcase-outline',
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

// "08:40" dan "12 Nov" dipisah supaya jam bisa tampil besar; kosong ditandai "--:--".
function splitDateTime(iso: string | null): { time: string; date: string } {
  if (!iso) return { time: '--:--', date: 'Belum dicatat' };
  const d = new Date(iso);

  return {
    time: d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':'),
    date: d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }),
  };
}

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

// Tampilan dirancang ulang 2026-11-13, selaras dengan formulir Buat SPK: kartu ringkasan di atas, kartu putih berujung membulat,
// checklist yang bisa diketuk per baris, dan tombol simpan yang selalu terlihat di bawah.
// idOverride + onClose: dipakai tampilan dua panel tablet (detail di panel kanan daftar SPK) tanpa berpindah rute.
export default function SpkDetailScreen({ idOverride, onClose }: { idOverride?: string; onClose?: () => void } = {}) {
  const routeParams = useLocalSearchParams<{ id: string }>();
  const id = idOverride ?? routeParams.id;
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark, insets.bottom), [colors, isDark, insets.bottom]);
  const accentText = isDark ? '#ff6b8f' : '#cc1042';
  const { staff } = useStaffAuth();
  // Installer dan leader hanya melihat SPK (2026-12-21): tidak ada tombol simpan atau tautkan, server menolaknya.
  const readOnly = !!staff?.booking_spk_read_only;
  // Boleh membuat memo: akun dengan menu Memo di Hak Akses, atau installer/leader yang boleh mengajukan memo. Server tetap memeriksa.
  const canCreateMemo = !!staff?.has_material_memo_access || !!staff?.can_request_memo;

  const [loading, setLoading] = useState(true);
  const [spk, setSpk] = useState<SpkDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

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
  const [checklist, setChecklist] = useState<Record<Category, { label: string; is_checked: boolean }[]>>({
    pekerjaan: [],
    extra_service: [],
    perlengkapan: [],
  });

  const [saving, setSaving] = useState(false);

  // SPK manual (tanpa booking) boleh ditautkan ke booking terkonfirmasi yang belum punya SPK, sekali saja.
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkBookings, setLinkBookings] = useState<LinkableBooking[]>([]);

  const [duration, setDuration] = useState<DurationInfo | null>(null);
  const [durationDraft, setDurationDraft] = useState(1);
  const [durationReason, setDurationReason] = useState('');
  // Layanan booking yang boleh ditambah dari SPK; servicesVersion memuat ulang kartu Produk per Bagian setelah layanan bertambah.
  const [services, setServices] = useState<SpkServicesInfo | null>(null);
  const [servicesVersion, setServicesVersion] = useState(0);
  // Pemakaian gulungan PPF/WF untuk SPK ini (hanya baca; dicatat lewat menu Produk PPF/WF).
  const [rollUsages, setRollUsages] = useState<{ items: { id: number; roll_code: string | null; product: string | null; meters: number; note: string | null; by: string | null }[]; total_meters: number } | null>(null);

  const fetchSpk = useCallback(() => {
    return staffApiFetch<{ data: SpkDetail; duration?: DurationInfo | null; services?: SpkServicesInfo | null; roll_usages?: { items: { id: number; roll_code: string | null; product: string | null; meters: number; note: string | null; by: string | null }[]; total_meters: number }; vehicle?: { shows_fuel: boolean; shows_battery: boolean; locked: string[] } }>(`/api/staff/spks/${id}`)
      .then((res) => {
        const d = res.data;
        setServices(res.services ?? null);
        setRollUsages(res.roll_usages ?? null);
        if (res.vehicle) setVehicleInfo(res.vehicle);
        setSpk(d);
        setDuration(res.duration ?? null);
        setDurationDraft(res.duration?.days ?? 1);
        setVehiclePlate(d.vehicle_plate ?? '');
        setVehicleVin(d.vehicle_vin ?? '');
        setVehicleBrand(d.vehicle_brand ?? '');
        setVehicleModel(d.vehicle_model ?? '');
        setVehicleVariant(d.vehicle_variant ?? '');
        setVehicleYear(d.vehicle_year ?? '');
        setVehicleType(d.vehicle_type);
        setVehicleKm(d.vehicle_km ? String(d.vehicle_km) : '');
        setFuelLevel(d.fuel_level);
        setBatteryNote(d.battery_note ?? '');
        setNotes(d.notes ?? '');
        setChecklist({
          pekerjaan: d.checklist_items.filter((i) => i.category === 'pekerjaan').map((i) => ({ label: i.label, is_checked: i.is_checked })),
          extra_service: d.checklist_items.filter((i) => i.category === 'extra_service').map((i) => ({ label: i.label, is_checked: i.is_checked })),
          perlengkapan: d.checklist_items.filter((i) => i.category === 'perlengkapan').map((i) => ({ label: i.label, is_checked: i.is_checked })),
        });
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : 'SPK tidak ditemukan.'));
  }, [id]);

  // Refetch tiap kembali fokus (mis. balik dari halaman "Kondisi
  // Kendaraan") supaya ringkasan jumlah titik kerusakan ikut update --
  // spinner penuh cuma tampil di load pertama.
  const hasLoadedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!hasLoadedOnce.current) setLoading(true);
      fetchSpk().finally(() => {
        hasLoadedOnce.current = true;
        setLoading(false);
      });
    }, [fetchSpk])
  );

  const buildPayload = (extra: Record<string, unknown> = {}) => {
    const checklistItems = (['pekerjaan', 'extra_service', 'perlengkapan'] as const).flatMap((category) =>
      checklist[category].map((row) => ({ category, label: row.label, is_checked: row.is_checked }))
    );

    return {
      customer_name: spk?.customer_name,
      phone_number: spk?.phone_number,
      address: spk?.address,
      vehicle_plate: vehiclePlate.trim() || null,
      vehicle_vin: vehicleVin.trim() || null,
      vehicle_brand: vehicleBrand.trim() || null,
      vehicle_model: vehicleModel.trim() || null,
      vehicle_variant: vehicleVariant.trim() || null,
      vehicle_year: vehicleYear.trim() || null,
      vehicle_type: vehicleType,
      vehicle_km: vehicleKm.trim() ? Number(vehicleKm) : null,
      fuel_level: fuelLevel,
      battery_note: batteryNote.trim() || null,
      checked_in_at: spk?.checked_in_at,
      notes: notes.trim() || null,
      checklist_items: checklistItems,
      ...extra,
    };
  };

  const handleSaveVin = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await staffApiFetch(`/api/staff/spks/${id}`, { method: 'PUT', body: JSON.stringify(buildPayload()) });
      hapticSuccess();
      Alert.alert('Berhasil', 'No. Rangka disimpan.');
      fetchSpk();
    } catch (err) {
      hapticError();
      Alert.alert('Gagal', err instanceof ApiError ? err.message : 'Gagal menyimpan No. Rangka. Periksa koneksi internet.');
    } finally {
      setSaving(false);
    }
  };

  const stepDuration = (delta: number) => {
    if (!duration) return;
    hapticLight();
    setDurationDraft((d) => Math.min(duration.max, Math.max(duration.min, d + delta)));
  };

  const confirmDuration = () => {
    if (saving || !duration || (durationDraft === duration.days && duration.confirmed)) return;
    const firstTime = !duration.confirmed;
    Alert.alert(
      firstTime ? 'Tetapkan lama pengerjaan?' : 'Ubah lama pengerjaan?',
      firstTime
        ? `Lama pengerjaan ditetapkan ${durationDraft} hari kerja. Pelanggan akan menerima pemberitahuan lama dan perkiraan tanggal selesai.`
        : `Lama pengerjaan menjadi ${durationDraft} hari kerja. Pelanggan akan menerima pemberitahuan lama pengerjaan yang baru.`,
      [
        { text: 'Batal', style: 'cancel' },
        { text: firstTime ? 'Tetapkan' : 'Ubah', onPress: handleDuration },
      ],
    );
  };

  const handleDuration = async () => {
    if (saving) return;
    setSaving(true);
    try {
      // Hari tambahan yang penuh dilewati: installer mengusulkan (menunggu store manager), store manager langsung berlaku. Server menjelaskan lewat message.
      const res = await staffApiFetch<{ message?: string; status?: string }>(`/api/staff/spks/${id}/duration`, {
        method: 'PUT',
        body: JSON.stringify({ duration_days: durationDraft, reason: durationReason.trim() || null }),
      });
      hapticSuccess();
      setDurationReason('');
      Alert.alert(res.status === 'proposed' ? 'Usulan terkirim' : 'Berhasil', res.message ?? 'Lama pengerjaan disimpan dan pelanggan diberi tahu.');
      fetchSpk();
    } catch (err) {
      hapticError();
      Alert.alert('Gagal', err instanceof ApiError ? err.message : 'Gagal mengubah lama pengerjaan. Periksa koneksi internet.');
    } finally {
      setSaving(false);
    }
  };

  const toggleLinkList = () => {
    hapticLight();
    const next = !linkOpen;
    setLinkOpen(next);

    if (next && linkBookings.length === 0) {
      setLinkLoading(true);
      staffApiFetch<{ data: LinkableBooking[] }>('/api/staff/bookings?status=confirmed&without_spk=1')
        .then((res) => setLinkBookings(res.data ?? []))
        .catch(() => hapticError())
        .finally(() => setLinkLoading(false));
    }
  };

  const confirmLink = (b: LinkableBooking) => {
    if (saving) return;
    Alert.alert(
      'Tautkan ke booking?',
      `SPK ini akan ditautkan ke ${b.booking_number} (${b.customer_name}). Tautan tidak bisa diubah lagi dari aplikasi.`,
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Tautkan', onPress: () => handleLink(b) },
      ],
    );
  };

  const handleLink = async (b: LinkableBooking) => {
    setSaving(true);
    try {
      await staffApiFetch(`/api/staff/spks/${id}`, { method: 'PUT', body: JSON.stringify(buildPayload({ booking_id: b.id })) });
      hapticSuccess();
      setLinkOpen(false);
      setLinkBookings([]);
      fetchSpk();
    } catch (err) {
      hapticError();
      Alert.alert('Gagal', err instanceof ApiError ? err.message : 'Gagal menautkan booking. Periksa koneksi internet.');
    } finally {
      setSaving(false);
    }
  };

  // Jam keluar tidak lagi ditandai dari sini: terisi otomatis saat penjaga memverifikasi Surat Izin Keluar (2026-12-18).
  const topBar = (
    <View style={styles.header}>
      <Pressable onPress={() => (onClose ? onClose() : router.back())} style={styles.backButton} hitSlop={8} accessibilityRole="button" accessibilityLabel={onClose ? 'Tutup' : 'Kembali'}>
        <Ionicons name="chevron-back" size={22} color={colors.textSecondary} />
      </Pressable>
      <View style={styles.headerText}>
        <Text style={styles.title} numberOfLines={1}>Detail SPK</Text>
        {spk ? <Text style={styles.subtitle} numberOfLines={1}>{spk.spk_number}</Text> : null}
      </View>
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        {topBar}
        <SkeletonCards count={3} />
      </SafeAreaView>
    );
  }

  if (error || !spk) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        {topBar}
        <View style={styles.centerState}>
          <View style={styles.emptyIconWrap}>
            <Ionicons name="alert-circle-outline" size={36} color={colors.danger} />
          </View>
          <Text style={styles.emptyTitle}>SPK tidak bisa dibuka</Text>
          <Text style={styles.centerStateText}>{error ?? 'SPK tidak ditemukan.'}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const checkedIn = splitDateTime(spk.checked_in_at);
  const checkedOut = splitDateTime(spk.checked_out_at);
  const finished = !!spk.checked_out_at;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {topBar}

      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* Ringkasan */}
          <View style={styles.hero}>
            <View style={styles.heroTop}>
              <View style={styles.plate}>
                <Text style={styles.plateText} numberOfLines={1}>{vehiclePlate.trim() || spk.vehicle_plate || 'Tanpa plat'}</Text>
              </View>
              <View style={[styles.statusPill, { borderColor: finished ? colors.success : accentText }]}>
                <Text style={[styles.statusText, { color: finished ? colors.success : accentText }]}>{finished ? 'Selesai' : 'Sedang dikerjakan'}</Text>
              </View>
            </View>

            <View style={styles.heroBody}>
              <Text style={styles.customer} numberOfLines={2}>{spk.customer_name}</Text>
              <Text style={styles.numbers} numberOfLines={1}>
                {spk.spk_number}{spk.booking?.booking_number ? ` · ${spk.booking.booking_number}` : ''}
              </Text>
              {/* Installer mengikuti booking; SPK manual tanpa booking memakai installer milik SPK */}
              {(spk.booking ? spk.booking.installers : spk.installers)?.length ? (
                <View style={styles.installerRow}>
                  <Text style={styles.installerText} numberOfLines={2}>
                    Installer: {(spk.booking ? spk.booking.installers : spk.installers)!.map((i) => i.name).join(', ')}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.timesRow}>
              <View style={styles.timeTile}>
                <Text style={styles.timeLabel}>Masuk</Text>
                <Text style={styles.timeValue}>{checkedIn.time}</Text>
                <Text style={styles.timeDate}>{checkedIn.date}</Text>
              </View>
              <View style={styles.timeTile}>
                <Text style={styles.timeLabel}>Keluar</Text>
                <Text style={[styles.timeValue, !finished && styles.timeEmpty]}>{checkedOut.time}</Text>
                <Text style={styles.timeDate}>{checkedOut.date}</Text>
              </View>
            </View>

          </View>

          {/* SPK manual: installer dan tautan ke booking */}
          {!spk.booking ? (
            <CollapsibleSection icon="link-outline" title="SPK manual" defaultOpen>
              {spk.installers && spk.installers.length > 0 ? (
                <Text style={styles.fieldLabel}>Installer: {spk.installers.map((i) => i.name).join(', ')}</Text>
              ) : null}
              {readOnly ? null : (
                <PressableScale style={styles.linkBtn} onPress={toggleLinkList} disabled={saving} accessibilityRole="button">
                  <Text style={styles.linkBtnText}>{linkOpen ? 'Tutup daftar booking' : 'Tautkan ke booking'}</Text>
                </PressableScale>
              )}
              {linkOpen ? (
                linkLoading ? (
                  <ActivityIndicator color={colors.accent} />
                ) : linkBookings.length === 0 ? (
                  <Text style={styles.fieldLabel}>Tidak ada booking terkonfirmasi yang belum punya SPK.</Text>
                ) : (
                  linkBookings.map((b) => (
                    <Pressable key={b.id} style={styles.linkRow} onPress={() => confirmLink(b)} accessibilityRole="button">
                      <Text style={styles.linkRowTitle} numberOfLines={1}>{b.customer_name}</Text>
                      <Text style={styles.linkRowSub} numberOfLines={1}>{b.booking_number}</Text>
                    </Pressable>
                  ))
                )
              ) : null}
            </CollapsibleSection>
          ) : null}

          {/* Lama pengerjaan booking (PPF / Kaca Film): baru pasti setelah kondisi kendaraan diperiksa */}
          {duration?.can_change ? (
            <CollapsibleSection icon="time-outline" title="Lama pengerjaan" needsAttention={!duration.confirmed} meta={`${durationDraft} hari kerja`} defaultOpen={!duration.confirmed}>
              {duration.confirmed ? (
                <Text style={styles.fieldLabel}>
                  {`Sekarang ${duration.days} hari kerja${duration.end_date ? `, selesai sekitar ${new Date(duration.end_date).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}` : ''}. Kalau perlu berubah, sesuaikan di sini.`}
                </Text>
              ) : null}
              <View style={styles.stepperRow}>
                <Pressable style={styles.stepBtn} onPress={() => stepDuration(-1)} disabled={saving || durationDraft <= duration.min} accessibilityRole="button" accessibilityLabel="Kurangi satu hari">
                  <Ionicons name="remove" size={22} color={colors.textPrimary} />
                </Pressable>
                <View style={styles.stepValueWrap}>
                  <Text style={styles.stepValue}>{durationDraft}</Text>
                  <Text style={styles.stepUnit}>hari kerja</Text>
                </View>
                <Pressable style={styles.stepBtn} onPress={() => stepDuration(1)} disabled={saving || durationDraft >= duration.max} accessibilityRole="button" accessibilityLabel="Tambah satu hari">
                  <Ionicons name="add" size={22} color={colors.textPrimary} />
                </Pressable>
              </View>
              {durationDraft !== duration.days ? (
                <Field
                  label="Alasan (opsional, ikut dikirim ke pelanggan)"
                  value={durationReason}
                  onChangeText={setDurationReason}
                  placeholder="Mis. cat perlu dipoles dulu"
                  placeholderTextColor={colors.textMuted}
                  maxLength={500}
                  styles={styles}
                  focusColor={accentText}
                />
              ) : null}
              {durationDraft !== duration.days || !duration.confirmed ? (
                <PressableScale
                  style={styles.linkBtn}
                  onPress={confirmDuration}
                  disabled={saving}
                  accessibilityRole="button"
                  accessibilityLabel={duration.confirmed ? 'Simpan lama pengerjaan' : 'Tetapkan lama pengerjaan'}
                >
                  <Text style={styles.linkBtnText}>{duration.confirmed ? 'Simpan lama pengerjaan' : 'Tetapkan lama pengerjaan'}</Text>
                </PressableScale>
              ) : null}
            </CollapsibleSection>
          ) : null}

          {/* Memo barang dari SPK ini */}
          <CollapsibleSection icon="archive-outline" title="Memo barang" needsAttention={!spk.material_memos || spk.material_memos.length === 0} meta={spk.material_memos && spk.material_memos.length > 0 ? `${spk.material_memos.length} memo` : null}>
            {spk.material_memos && spk.material_memos.length > 0 ? (
              spk.material_memos.map((m) => (
                <Pressable
                  key={m.id}
                  style={styles.linkRow}
                  onPress={() =>
                    router.push((m.flow === 'request'
                      ? { pathname: '/staff/memos/request/[id]', params: { id: String(m.id) } }
                      : { pathname: '/staff/memos/[id]', params: { id: String(m.id) } }) as never)
                  }
                  accessibilityRole="button"
                >
                  <Text style={styles.linkRowTitle} numberOfLines={1}>{m.memo_number}</Text>
                </Pressable>
              ))
            ) : (
              <Text style={styles.fieldLabel}>Belum ada memo barang dari SPK ini.</Text>
            )}
            {canCreateMemo ? (
              <PressableScale
                style={styles.linkBtn}
                onPress={() => {
                  hapticLight();
                  router.push({
                    pathname: '/staff/memos/create',
                    params: {
                      spkId: String(spk.id),
                      spkNumber: spk.spk_number,
                      spkCustomer: spk.customer_name ?? '',
                      spkStoreId: spk.store_id ? String(spk.store_id) : '',
                      spkLinked: spk.booking ? '1' : '',
                      spkBrand: spk.vehicle_brand ?? '',
                      spkModel: spk.vehicle_model ?? '',
                      spkVariant: spk.vehicle_variant ?? '',
                      spkYear: spk.vehicle_year ?? '',
                      spkPlate: spk.vehicle_plate ?? '',
                    },
                  } as never);
                }}
                accessibilityRole="button"
                accessibilityLabel={staff?.can_request_memo ? 'Ajukan memo barang dari SPK ini' : 'Buat memo barang dari SPK ini'}
              >
                <Text style={styles.linkBtnText}>{staff?.can_request_memo ? 'Ajukan memo barang' : 'Buat memo barang'}</Text>
              </PressableScale>
            ) : null}
          </CollapsibleSection>

          {/* Pemakaian roll PPF/WF untuk SPK ini (hanya baca) */}
          <CollapsibleSection icon="layers-outline" title="Pemakaian roll" needsAttention={!rollUsages || rollUsages.items.length === 0} meta={rollUsages && rollUsages.items.length > 0 ? `${rollUsages.total_meters.toLocaleString('id-ID')} m` : null}>
            {rollUsages && rollUsages.items.length > 0 ? (
              rollUsages.items.map((u) => (
                <View key={u.id} style={styles.linkRow}>
                  <Text style={styles.linkRowTitle} numberOfLines={2}>
                    {u.roll_code ?? '—'}{u.product ? ` · ${u.product}` : ''}{u.by ? ` · ${u.by}` : ''}{u.note ? ` · ${u.note}` : ''}
                  </Text>
                  <Text style={styles.linkRowTitle}>{u.meters.toLocaleString('id-ID')} m</Text>
                </View>
              ))
            ) : (
              <Text style={styles.fieldLabel}>Belum ada pemakaian roll untuk SPK ini. Dicatat lewat menu Produk PPF/WF.</Text>
            )}
          </CollapsibleSection>

          {/* Data kendaraan */}
          <CollapsibleSection icon="car-sport-outline" title="Data kendaraan" needsAttention={!(vehiclePlate.trim() || spk.vehicle_plate)} meta={vehiclePlate.trim() || spk.vehicle_plate || null}>

            <Field label="No. Polisi" styles={styles} focusColor={colors.accent} placeholder="B 1234 ABC" placeholderTextColor={colors.textMuted} value={vehiclePlate} locked autoCapitalize="characters" />
            <Field label="No. Rangka" styles={styles} focusColor={colors.accent} placeholder="Nomor rangka (VIN)" placeholderTextColor={colors.textMuted} value={vehicleVin} onChangeText={setVehicleVin} locked={readOnly} autoCapitalize="characters" />
            {/* Satu-satunya kolom lembar penerimaan yang boleh dikoreksi di sini; kolom lain terkunci. */}
            {!readOnly && vehicleVin.trim() !== (spk.vehicle_vin ?? '') ? (
              <PressableScale style={styles.linkBtn} onPress={handleSaveVin} disabled={saving} accessibilityRole="button" accessibilityLabel="Simpan No. Rangka">
                <Text style={styles.linkBtnText}>Simpan No. Rangka</Text>
              </PressableScale>
            ) : null}
            {/* Istilah sama dengan Booking dan Memo: Merek, Model, Varian, Tahun. */}
            <View style={styles.row2}>
              <View style={styles.flex1}>
                <Field label="Merek" styles={styles} focusColor={colors.accent} placeholder="Toyota" placeholderTextColor={colors.textMuted} value={vehicleBrand} locked maxLength={80} />
              </View>
              <View style={styles.flex1}>
                <Field label="Model" styles={styles} focusColor={colors.accent} placeholder="Fortuner" placeholderTextColor={colors.textMuted} value={vehicleModel} locked maxLength={120} />
              </View>
            </View>
            <View style={styles.row2}>
              <View style={styles.flex1}>
                <Field label="Varian" styles={styles} focusColor={colors.accent} placeholder="VRZ" placeholderTextColor={colors.textMuted} value={vehicleVariant} locked maxLength={120} />
              </View>
              <View style={styles.flex1}>
                <Field label="Tahun" styles={styles} focusColor={colors.accent} placeholder="2024" placeholderTextColor={colors.textMuted} value={vehicleYear} locked keyboardType="number-pad" maxLength={4} />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Jenis</Text>
              <View style={styles.optionRow}>
                {VEHICLE_TYPES.map((t) => {
                  const active = vehicleType === t.value;

                  return (
                    <Pressable key={t.value} style={[styles.option, active && styles.optionActive]} disabled accessibilityRole="button" accessibilityState={{ selected: active }}>
                      <Text style={[styles.optionText, active && styles.optionTextActive]}>{t.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.row2}>
              <View style={styles.flex1}>
                <Field label="Kilometer" styles={styles} focusColor={colors.accent} placeholder="0" placeholderTextColor={colors.textMuted} value={vehicleKm} locked keyboardType="number-pad" />
              </View>
              {vehicleInfo.shows_battery ? (
              <View style={styles.flex1}>
                <Field label="Battery" styles={styles} focusColor={colors.accent} placeholder="Kondisi battery (mobil listrik)" placeholderTextColor={colors.textMuted} value={batteryNote} locked />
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
                    <Pressable key={f.value} style={[styles.option, styles.optionFuel, active && styles.optionActive]} disabled accessibilityRole="button" accessibilityLabel={`BBM ${f.label}`} accessibilityState={{ selected: active }}>
                      <Text style={[styles.optionText, active && styles.optionTextActive]}>{f.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            ) : null}
          </CollapsibleSection>

          {/* Kondisi kendaraan */}
          <PressableScale
            style={styles.damageCard}
            onPress={() => router.push({ pathname: '/staff/spks/damage', params: { id: String(id) } } as never)}
            accessibilityRole="button"
            accessibilityLabel="Kondisi kendaraan"
          >
            <View style={styles.damageText}>
              <Text style={styles.sectionTitle}>Kondisi kendaraan</Text>
              <Text style={styles.damageSub}>
                {spk.damage_marks.length > 0
                  ? `${spk.damage_marks.length} titik kerusakan ditandai`
                  : 'Belum ada titik kerusakan'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </PressableScale>

          {/* Produk per Bagian (daftar panel PPF Part diisi di sini, 2026-11-28) */}
          {spk.booking ? <SpkAddServicesCard spkId={Number(id)} info={services} onAdded={() => { fetchSpk(); setServicesVersion((v) => v + 1); }} /> : null}
          {spk.booking ? <SpkFilmPartsCard key={servicesVersion} spkId={Number(id)} /> : null}
          {spk.booking && spk.booking_id ? <SpkFailureCard spkId={Number(id)} bookingId={spk.booking_id} /> : null}

          {/* Daftar periksa */}
          {(['pekerjaan', 'extra_service', 'perlengkapan'] as const).map((category) => {
            const rows = checklist[category];
            const done = rows.filter((r) => r.is_checked).length;

            return (
              <CollapsibleSection key={category} icon={CATEGORY_ICONS[category]} title={CATEGORY_LABELS[category]} needsAttention={rows.length > 0 && done === 0} meta={rows.length > 0 ? `${done}/${rows.length}` : null}>
                <View style={styles.checklist}>
                  {rows.map((row, index) => (
                    <Pressable
                      key={row.label}
                      style={[styles.checkRow, index > 0 && styles.checkRowBorder]}
                      disabled
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: row.is_checked }}
                    >
                      <View style={[styles.checkBox, row.is_checked && styles.checkBoxOn]}>
                        {row.is_checked ? <Ionicons name="checkmark" size={16} color="#ffffff" /> : null}
                      </View>
                      <Text style={[styles.checkLabel, row.is_checked && styles.checkLabelOn]}>{row.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </CollapsibleSection>
            );
          })}

          {/* Catatan */}
          <CollapsibleSection icon="chatbox-ellipses-outline" title="Catatan" meta={notes.trim() ? 'ada isi' : 'opsional'}>
            <Field label="Catatan tambahan" styles={styles} focusColor={colors.accent} placeholder="Kondisi khusus, permintaan pelanggan, dan sebagainya" placeholderTextColor={colors.textMuted} value={notes} multiline locked />
          </CollapsibleSection>
        </ScrollView>

      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean, insetsBottom: number) {
  // Sama dengan Beranda, Notifikasi, daftar SPK, dan Buat SPK: latar abu-putih dengan kartu putih di mode terang; tingkat abu bawaan di mode gelap.
  const screenBg = isDark ? colors.bg : '#f7f7f9';
  const card = isDark ? colors.surface : '#ffffff';
  const chip = isDark ? colors.surfaceElevated : '#efeff4';
  const line = isDark ? colors.border : '#e8e8ee';
  const accentText = isDark ? '#ff6b8f' : '#cc1042';
  const hair = { borderWidth: StyleSheet.hairlineWidth, borderColor: line } as const;

  return StyleSheet.create({
    flex: { flex: 1 },
    flex1: { flex: 1 },
    container: { flex: 1, backgroundColor: screenBg },

    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4, paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: spacing.md },
    backButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: card, ...hair },
    headerText: { flex: 1, gap: 2 },
    title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.4, color: colors.textPrimary },
    subtitle: { fontSize: 12.5, fontWeight: '600', color: colors.textMuted, fontVariant: ['tabular-nums'] },

    centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingBottom: 60 },
    centerStateText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textMuted, textAlign: 'center', lineHeight: 22 },
    emptyIconWrap: { width: 72, height: 72, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs, ...hair },
    emptyTitle: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3, color: colors.textPrimary },

    form: { paddingHorizontal: 20, paddingBottom: spacing.xl, gap: 16 },

    hero: { gap: 18, padding: 20, borderRadius: 22, backgroundColor: card, ...hair },
    heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
    plate: { flexShrink: 1, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderWidth: 1.5, borderColor: colors.textSecondary },
    plateText: { fontSize: 13, fontWeight: '700', letterSpacing: 1, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    statusPill: { flexShrink: 1, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, borderWidth: 1 },
    statusText: { flexShrink: 1, fontSize: 12.5, fontWeight: '600' },
    heroBody: { gap: 3 },
    customer: { fontSize: 24, fontWeight: '700', letterSpacing: -0.5, lineHeight: 29, color: colors.textPrimary },
    numbers: { fontSize: 13, fontWeight: '500', color: colors.textMuted, fontVariant: ['tabular-nums'] },
    installerRow: { marginTop: 6 },
    installerText: { fontSize: 13.5, fontWeight: '500', lineHeight: 20, color: colors.textSecondary },
    timesRow: { flexDirection: 'row', gap: 12 },
    timeTile: { flex: 1, gap: 2, padding: 14, borderRadius: 16, ...hair },
    timeLabel: { fontSize: 13, fontWeight: '500', color: colors.textMuted },
    timeValue: { fontSize: 24, fontWeight: '700', letterSpacing: -0.5, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    timeEmpty: { color: isDark ? '#4b4b57' : '#c3c3cd' },
    timeDate: { fontSize: 12, fontWeight: '500', color: colors.textMuted },

    lockBanner: { paddingHorizontal: 4 },
    lockBannerText: { fontSize: 13, fontWeight: '400', lineHeight: 19, color: colors.textSecondary },

    section: { gap: 14, padding: 18, borderRadius: 22, backgroundColor: card, ...hair },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    sectionIcon: { width: 32, height: 32, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentSoft },
    sectionTitle: { flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: colors.textPrimary },
    counter: { fontSize: 12, fontWeight: '800', color: colors.textMuted, fontVariant: ['tabular-nums'] },
    optionalTag: { fontSize: 12, fontWeight: '600', color: colors.textMuted },

    field: { gap: 6 },
    fieldLabel: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
    linkBtn: { height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', ...hair, borderColor: isDark ? '#ff6b8f' : '#cc1042' },
    linkBtnText: { fontSize: 14.5, fontWeight: '600', color: isDark ? '#ff6b8f' : '#cc1042' },
    stepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    stepBtn: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', ...hair },
    stepValueWrap: { flex: 1, alignItems: 'center' },
    stepValue: { fontSize: 32, fontWeight: '700', letterSpacing: -1, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    stepUnit: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
    linkRow: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, ...hair, gap: 2 },
    linkRowTitle: { fontSize: fontSize.sm + 1, fontWeight: '600', color: colors.textPrimary },
    linkRowSub: { fontSize: 12.5, fontWeight: '500', color: colors.textMuted },
    input: {
      height: 50, paddingHorizontal: 16, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: line,
      backgroundColor: card, fontSize: fontSize.sm + 1, color: colors.textPrimary,
    },
    textarea: { height: undefined, minHeight: 96, paddingTop: 14, textAlignVertical: 'top' },
    row2: { flexDirection: 'row', gap: 12 },

    optionRow: { flexDirection: 'row', gap: 8 },
    option: { flex: 1, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', ...hair },
    optionFuel: { height: 42 },
    optionActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    optionText: { fontSize: 13.5, fontWeight: '600', color: colors.textSecondary },
    optionTextActive: { color: '#ffffff' },

    damageCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderRadius: 22, backgroundColor: card, ...hair },
    damageText: { flex: 1, gap: 2 },
    damageSub: { fontSize: 13, fontWeight: '500', lineHeight: 19, color: colors.textMuted },

    checklist: { marginHorizontal: -4 },
    checkRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingHorizontal: 4 },
    checkRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line },
    checkBox: { width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: isDark ? '#4b4b57' : '#cfcfd8' },
    checkBoxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    checkLabel: { flex: 1, fontSize: fontSize.sm + 1, fontWeight: '500', color: colors.textPrimary, lineHeight: 21 },
    checkLabelOn: { color: colors.textMuted },
  });
}
