import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView, ActivityIndicator, Alert, Linking, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { AppText as Text, AppTextInput } from '@/components/ui/AppText';
import { darkColors, fontSize, spacing } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { hapticSuccess, hapticError } from '@/lib/haptics';

type Permit = {
  permit_number: string;
  status: 'active' | 'used' | 'locked' | 'expired' | 'void';
  pickup_name: string;
  pickup_relation_label: string;
  expires_at: string | null;
  issued_by: string | null;
  used_at: string | null;
  used_by: string | null;
  pdf_url: string;
};

type State = { permit: Permit | null; can_issue: boolean; can_verify: boolean; booking_ready: boolean; vehicle_plate?: string | null };

const RELATIONS: { key: 'owner' | 'representative'; label: string }[] = [
  { key: 'owner', label: 'Pemilik' },
  { key: 'representative', label: 'Perwakilan' },
];

const STATUS_LABEL: Record<Permit['status'], string> = {
  active: 'Berlaku',
  used: 'Sudah dipakai',
  locked: 'Terkunci (terlalu banyak kode salah)',
  expired: 'Kedaluwarsa',
  void: 'Dibatalkan',
};

function formatTime(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// Surat izin keluar kendaraan (2026-12-15). Kasir/admin menerbitkan: kode 6 angka hanya dikirim ke pemilik mobil. Penjaga memasukkan kode
// dari pengambil lalu melihat surat (PDF) di layar. Aturan dicek server; layar ini hanya menampilkan sesuai hak akun.
export default function ExitPermitScreen() {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark, insets.bottom), [colors, isDark, insets.bottom]);
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();

  const [state, setState] = useState<State | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickupName, setPickupName] = useState('');
  const [relation, setRelation] = useState<'owner' | 'representative'>('owner');
  const [code, setCode] = useState('');
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    staffApiFetch<{ data: State }>(`/api/staff/bookings/${bookingId}/exit-permit`)
      .then((res) => setState(res.data))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Gagal memuat surat izin keluar.'))
      .finally(() => setLoading(false));
  }, [bookingId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      hapticError();
      setError(e instanceof ApiError ? e.message : 'Permintaan gagal. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  const issue = () => run(async () => {
    const res = await staffApiFetch<{ message: string; data: { whatsapp_url: string | null } }>(`/api/staff/bookings/${bookingId}/exit-permit`, {
      method: 'POST',
      body: JSON.stringify({ pickup_name: pickupName.trim(), pickup_relation: relation }),
    });
    hapticSuccess();
    setNotice(res.message);
    setWhatsappUrl(res.data.whatsapp_url);
    setPickupName('');
    load();
  });

  const verify = () => run(async () => {
    const res = await staffApiFetch<{ message: string }>(`/api/staff/bookings/${bookingId}/exit-permit/verify`, {
      method: 'POST',
      body: JSON.stringify({ code: code.trim() }),
    });
    hapticSuccess();
    setNotice(res.message);
    setCode('');
    load();
  });

  const voidPermit = () => {
    Alert.alert('Batalkan surat?', 'Kode yang sudah dikirim ke pemilik tidak berlaku lagi.', [
      { text: 'Kembali', style: 'cancel' },
      {
        text: 'Batalkan surat',
        style: 'destructive',
        onPress: () => run(async () => {
          await staffApiFetch(`/api/staff/bookings/${bookingId}/exit-permit/void`, { method: 'POST' });
          setNotice('Surat dibatalkan.');
          setWhatsappUrl(null);
          load();
        }),
      },
    ]);
  };

  const permit = state?.permit ?? null;
  const active = permit?.status === 'active';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/staff/bookings' as never))}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Kembali"
        >
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.title}>{state?.vehicle_plate ? `Izin Keluar ${state.vehicle_plate}` : 'Surat Izin Keluar'}</Text>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {loading ? <ActivityIndicator color={colors.accent} /> : null}
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          {notice ? <Text style={styles.noticeText}>{notice}</Text> : null}

          {state && !state.booking_ready && !permit ? (
            <View style={styles.card}>
              <Text style={styles.helper}>Surat izin keluar baru bisa diterbitkan setelah Quality Check lulus atau booking selesai.</Text>
            </View>
          ) : null}

          {permit ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{permit.permit_number}</Text>
              <Text style={[styles.status, active ? styles.statusOk : styles.statusOff]}>{STATUS_LABEL[permit.status]}</Text>
              <Text style={styles.row}>Pengambil: {permit.pickup_name} ({permit.pickup_relation_label})</Text>
              <Text style={styles.row}>Berlaku sampai: {formatTime(permit.expires_at)}</Text>
              <Text style={styles.row}>Diterbitkan oleh: {permit.issued_by ?? '-'}</Text>
              {permit.used_at ? <Text style={styles.row}>Dipakai: {formatTime(permit.used_at)}{permit.used_by ? ` oleh ${permit.used_by}` : ''}</Text> : null}
              <Pressable style={styles.secondary} onPress={() => Linking.openURL(permit.pdf_url)} accessibilityRole="button">
                <Ionicons name="document-text-outline" size={18} color={colors.accent} />
                <Text style={styles.secondaryText}>Lihat surat (PDF)</Text>
              </Pressable>
            </View>
          ) : null}

          {whatsappUrl ? (
            <Pressable style={styles.primary} onPress={() => Linking.openURL(whatsappUrl)} accessibilityRole="button">
              <Ionicons name="logo-whatsapp" size={20} color="#ffffff" />
              <Text style={styles.primaryText}>Kirim kode lewat WhatsApp</Text>
            </Pressable>
          ) : null}

          {state?.can_verify && active ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Periksa kode</Text>
              <Text style={styles.helper}>Minta pengambil menyebut kode 6 angka dari pemilik mobil.</Text>
              <AppTextInput
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                maxLength={6}
                placeholder="000000"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, styles.codeInput]}
              />
              <Pressable style={[styles.primary, (busy || code.length !== 6) && styles.disabled]} disabled={busy || code.length !== 6} onPress={verify} accessibilityRole="button">
                <Text style={styles.primaryText}>{busy ? 'Memeriksa...' : 'Periksa kode'}</Text>
              </Pressable>
            </View>
          ) : null}

          {state?.can_issue && state.booking_ready ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{active ? 'Terbitkan ulang' : 'Terbitkan surat'}</Text>
              {active ? <Text style={styles.helper}>Menerbitkan lagi membatalkan surat yang berlaku dan membuat kode baru.</Text> : null}
              <Text style={styles.label}>Nama pengambil</Text>
              <AppTextInput value={pickupName} onChangeText={setPickupName} placeholder="Nama lengkap" placeholderTextColor={colors.textMuted} style={styles.input} maxLength={120} />
              <Text style={styles.label}>Hubungan dengan pemilik</Text>
              <View style={styles.optionRow}>
                {RELATIONS.map((r) => (
                  <Pressable key={r.key} onPress={() => setRelation(r.key)} style={[styles.option, relation === r.key && styles.optionActive]} accessibilityRole="button">
                    <Text style={[styles.optionText, relation === r.key && styles.optionTextActive]}>{r.label}</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable style={[styles.primary, (busy || pickupName.trim() === '') && styles.disabled]} disabled={busy || pickupName.trim() === ''} onPress={issue} accessibilityRole="button">
                <Text style={styles.primaryText}>{busy ? 'Mengirim...' : 'Terbitkan dan kirim kode'}</Text>
              </Pressable>
              {active ? (
                <Pressable style={styles.dangerButton} onPress={voidPermit} accessibilityRole="button">
                  <Text style={styles.dangerText}>Batalkan surat</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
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
    container: { flex: 1, backgroundColor: screenBg },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: spacing.md },
    backButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: card, ...border },
    title: { flex: 1, fontSize: 22, fontWeight: '700', letterSpacing: -0.4, color: colors.textPrimary },
    body: { paddingHorizontal: 20, paddingBottom: Math.max(insetsBottom, 24) + spacing.xl, gap: 14 },
    card: { gap: 10, padding: 20, borderRadius: 22, backgroundColor: card, ...border },
    cardTitle: { fontSize: 17, fontWeight: '700', color: colors.textPrimary },
    row: { fontSize: fontSize.sm + 1, color: colors.textSecondary, lineHeight: 20 },
    helper: { fontSize: 13, fontWeight: '500', color: colors.textMuted, lineHeight: 19 },
    label: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
    status: { fontSize: 14, fontWeight: '700' },
    statusOk: { color: '#22a06b' },
    statusOff: { color: colors.danger },
    input: { height: 52, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: line, backgroundColor: card, fontSize: fontSize.sm + 1, color: colors.textPrimary },
    codeInput: { fontSize: 28, fontWeight: '700', letterSpacing: 10, textAlign: 'center', height: 64 },
    optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    option: { minHeight: 44, paddingHorizontal: 16, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: chipBg, ...border },
    optionActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    optionText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
    optionTextActive: { color: '#ffffff' },
    primary: { minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, backgroundColor: colors.accent },
    primaryText: { fontSize: 15, fontWeight: '700', color: '#ffffff' },
    secondary: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
    secondaryText: { fontSize: 14, fontWeight: '600', color: colors.accent },
    disabled: { opacity: 0.45 },
    dangerButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    dangerText: { fontSize: 14, fontWeight: '600', color: colors.danger },
    errorText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.danger, lineHeight: 20 },
    noticeText: { fontSize: fontSize.sm, fontWeight: '600', color: '#22a06b', lineHeight: 20 },
  });
}
