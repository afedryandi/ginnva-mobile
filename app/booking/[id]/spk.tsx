import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView, Image, Modal } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { AppText as Text } from '@/components/ui/AppText';
import { SkeletonCards } from '@/components/ui/Skeleton';
import DamageDiagramView, { type DamageMarkView } from '@/components/spk/DamageDiagramView';
import { PinchZoomImage } from '@/components/ui/PinchZoomImage';
import { darkColors, fontSize, spacing } from '@/constants/theme';
import { apiFetch, ApiError } from '@/lib/api';
import { useAppTheme } from '@/lib/theme-context';

interface CustomerSpk {
  spk_number: string;
  booking_number: string;
  store_name: string | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  vehicle: {
    plate: string | null;
    brand: string | null;
    model: string | null;
    variant: string | null;
    year: string | null;
    body_type: string | null;
    km: number | null;
    fuel: string | null;
    battery_note: string | null;
  };
  checklist: { pekerjaan: string[]; extra_service: string[]; perlengkapan: string[] };
  damage_marks: DamageMarkView[];
  // Foto kondisi kendaraan saat diterima; sudut yang belum difoto tidak dikirim.
  intake_photos?: {
    angles: { key: string; label: string; photo_url: string }[];
    damages: { photo_url: string; note: string | null }[];
  };
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Belum dicatat';
  const d = new Date(iso);
  const time = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':');
  const date = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

  return `${date}, ${time}`;
}

// SPK booking milik pelanggan, hanya baca (2026-11-27): bukti kondisi kendaraan saat masuk, pekerjaan yang dikerjakan, dan perlengkapan
// yang diterima toko. Catatan internal dan nama installer sengaja tidak dikirim server.
export default function CustomerSpkScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark, insets.bottom), [colors, isDark, insets.bottom]);

  const [loading, setLoading] = useState(true);
  const [spk, setSpk] = useState<CustomerSpk | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewerUri, setViewerUri] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    apiFetch<{ data: CustomerSpk }>(`/api/customer/bookings/${id}/spk`)
      .then((res) => setSpk(res.data))
      .catch((err) => setError(err instanceof ApiError ? err.message : 'SPK tidak bisa dimuat. Periksa koneksi internet.'))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const topBar = (
    <View style={styles.header}>
      <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={8} accessibilityRole="button" accessibilityLabel="Kembali">
        <Ionicons name="chevron-back" size={22} color={colors.textSecondary} />
      </Pressable>
      <View style={styles.headerText}>
        <Text style={styles.title} numberOfLines={1}>SPK Kendaraan</Text>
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
          <Ionicons name="document-text-outline" size={40} color={colors.textMuted} />
          <Text style={styles.centerTitle}>SPK belum tersedia</Text>
          <Text style={styles.centerText}>{error ?? 'SPK untuk booking ini belum dibuat.'}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const intakeAngles = spk.intake_photos?.angles ?? [];
  const intakeDamages = spk.intake_photos?.damages ?? [];
  const v = spk.vehicle;
  const vehicleRows: { label: string; value: string }[] = [
    { label: 'Plat', value: v.plate ?? '-' },
    // Merek, model, dan varian ditampilkan sebagai satu nama (SPK lama menyimpan semuanya di merek); "Jenis" = jenis bodi (sedan, SUV, dst.).
    { label: 'Kendaraan', value: [v.brand, v.model, v.variant].filter(Boolean).join(' ') || '-' },
    { label: 'Tahun', value: v.year ?? '-' },
    { label: 'Jenis', value: v.body_type ?? '-' },
    { label: 'Kilometer', value: v.km != null ? `${v.km.toLocaleString('id-ID')} km` : '-' },
    { label: 'Bahan bakar', value: v.fuel ?? '-' },
    ...(v.battery_note ? [{ label: 'Battery', value: v.battery_note }] : []),
  ];

  const lists: { title: string; icon: React.ComponentProps<typeof Ionicons>['name']; items: string[] }[] = [
    { title: 'Pekerjaan', icon: 'construct-outline', items: spk.checklist.pekerjaan },
    { title: 'Layanan tambahan', icon: 'sparkles-outline', items: spk.checklist.extra_service },
    { title: 'Perlengkapan diterima toko', icon: 'briefcase-outline', items: spk.checklist.perlengkapan },
  ];

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {topBar}

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Kunjungan</Text>
          <View style={styles.kv}>
            <Text style={styles.kLabel}>Booking</Text>
            <Text style={styles.kValue}>{spk.booking_number}</Text>
          </View>
          {spk.store_name ? (
            <View style={styles.kv}>
              <Text style={styles.kLabel}>Toko</Text>
              <Text style={styles.kValue}>{spk.store_name}</Text>
            </View>
          ) : null}
          <View style={styles.kv}>
            <Text style={styles.kLabel}>Masuk</Text>
            <Text style={styles.kValue}>{formatDateTime(spk.checked_in_at)}</Text>
          </View>
          <View style={styles.kv}>
            <Text style={styles.kLabel}>Keluar</Text>
            <Text style={styles.kValue}>{formatDateTime(spk.checked_out_at)}</Text>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Data kendaraan saat masuk</Text>
          {vehicleRows.map((r) => (
            <View key={r.label} style={styles.kv}>
              <Text style={styles.kLabel}>{r.label}</Text>
              <Text style={styles.kValue}>{r.value}</Text>
            </View>
          ))}
        </View>

        {lists.map((l) => (
          <View key={l.title} style={styles.card}>
            <View style={styles.cardHead}>
              <Ionicons name={l.icon} size={18} color={colors.accent} />
              <Text style={styles.cardTitle}>{l.title}</Text>
            </View>
            {l.items.length === 0 ? (
              <Text style={styles.empty}>Tidak ada yang dicatat.</Text>
            ) : (
              l.items.map((item) => (
                <View key={item} style={styles.itemRow}>
                  <Ionicons name="checkmark-circle" size={18} color={colors.success} />
                  <Text style={styles.itemText}>{item}</Text>
                </View>
              ))
            )}
          </View>
        ))}

        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Ionicons name="car-sport-outline" size={18} color={colors.accent} />
            <Text style={styles.cardTitle}>Kondisi kendaraan saat masuk</Text>
          </View>
          <DamageDiagramView marks={spk.damage_marks} colors={colors} />
        </View>

        {intakeAngles.length > 0 || intakeDamages.length > 0 ? (
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Ionicons name="camera-outline" size={18} color={colors.accent} />
              <Text style={styles.cardTitle}>Foto kendaraan saat masuk</Text>
            </View>
            {intakeAngles.length > 0 ? (
              <View style={styles.photoGrid}>
                {intakeAngles.map((a) => (
                  <Pressable key={a.key} style={styles.photoTile} onPress={() => setViewerUri(a.photo_url)} accessibilityRole="button" accessibilityLabel={`Buka foto sisi ${a.label}`}>
                    <Image source={{ uri: a.photo_url }} style={styles.photoImage} resizeMode="cover" />
                    <Text style={styles.photoLabel}>{a.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {intakeDamages.length > 0 ? (
              <>
                <Text style={styles.photoSubtitle}>Kondisi yang sudah ada sebelum pengerjaan</Text>
                <View style={styles.photoGrid}>
                  {intakeDamages.map((d, i) => (
                    <Pressable key={`${d.photo_url}-${i}`} style={styles.photoTile} onPress={() => setViewerUri(d.photo_url)} accessibilityRole="button" accessibilityLabel="Buka foto kondisi kendaraan">
                      <Image source={{ uri: d.photo_url }} style={styles.photoImage} resizeMode="cover" />
                      {d.note ? <Text style={styles.photoLabel} numberOfLines={2}>{d.note}</Text> : null}
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <Modal visible={viewerUri !== null} transparent animationType="fade" onRequestClose={() => setViewerUri(null)}>
        <View style={styles.viewer}>
          {viewerUri ? <PinchZoomImage uri={viewerUri} centered /> : null}
          <Pressable onPress={() => setViewerUri(null)} style={styles.viewerClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Tutup foto">
            <Ionicons name="close" size={26} color="#ffffff" />
          </Pressable>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean, insetsBottom: number) {
  const screenBg = isDark ? colors.bg : '#f5f5f8';
  const card = isDark ? colors.surface : '#ffffff';
  const line = isDark ? colors.border : '#e8e8ee';
  const shadow = isDark
    ? {}
    : { shadowColor: '#14141b', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.06, shadowRadius: 20, elevation: 2 };

  return StyleSheet.create({
    container: { flex: 1, backgroundColor: screenBg },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4, paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: spacing.md },
    backButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: card, borderWidth: 1, borderColor: line },
    headerText: { flex: 1, gap: 2 },
    title: { fontSize: 26, fontWeight: '800', letterSpacing: -0.8, color: colors.textPrimary },
    subtitle: { fontSize: 12.5, fontWeight: '600', color: colors.textMuted, fontVariant: ['tabular-nums'] },

    centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingBottom: 60 },
    centerTitle: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3, color: colors.textPrimary },
    centerText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textMuted, textAlign: 'center', lineHeight: 22 },

    content: { paddingHorizontal: 20, paddingBottom: insetsBottom + spacing.xl, gap: 16 },
    card: { gap: 12, padding: 18, borderRadius: 26, backgroundColor: card, borderWidth: 1, borderColor: line, ...shadow },
    cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    cardTitle: { fontSize: fontSize.base, fontWeight: '800', letterSpacing: -0.2, color: colors.textPrimary },
    kv: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 },
    kLabel: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
    kValue: { flex: 1, textAlign: 'right', fontSize: 14, fontWeight: '700', color: colors.textPrimary },
    itemRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    itemText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
    empty: { fontSize: 13, fontWeight: '500', color: colors.textMuted },
    photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    photoTile: { width: '48%', gap: 6 },
    photoImage: { width: '100%', aspectRatio: 4 / 3, borderRadius: 16, backgroundColor: line },
    photoLabel: { fontSize: 12.5, fontWeight: '700', color: colors.textSecondary },
    photoSubtitle: { marginTop: 4, fontSize: 13, fontWeight: '700', color: colors.textMuted },
    viewer: { flex: 1, backgroundColor: '#000000' },
    viewerClose: { position: 'absolute', top: 48, right: 20, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  });
}
