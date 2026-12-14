import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView, ActivityIndicator, RefreshControl, Image, Alert, Modal } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { AppText as Text, AppTextInput } from '@/components/ui/AppText';
import { PickerModal } from '@/components/ui/PickerModal';
import { PinchZoomImage } from '@/components/ui/PinchZoomImage';
import { darkColors, fontSize, spacing, radius } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { hapticSuccess, hapticError } from '@/lib/haptics';

interface Failure {
  id: number;
  booking_number: string | null;
  customer_name: string | null;
  spk_id: number | null;
  part: string;
  product_type: string;
  cause_label: string;
  cause_note: string | null;
  photo_url: string | null;
  responsible: { id: number; name: string } | null;
  requested_by: string | null;
  status: string;
  reject_reason: string | null;
  can_verify: boolean;
  can_approve: boolean;
  can_cancel: boolean;
  can_withdraw: boolean;
}

const STATUS_LABEL: Record<string, string> = {
  diajukan: 'Menunggu verifikasi',
  diverifikasi: 'Menunggu persetujuan',
  disetujui: 'Disetujui, siap diambil',
  diambil: 'Bahan sudah diambil',
  ditolak: 'Ditolak',
  dibatalkan: 'Dibatalkan',
};

// Daftar dan tindakan gagal pasang (Fase 2c, 2026-11-28): leader memverifikasi, store manager menyetujui atau menolak, pengaju membatalkan.
export default function FailuresScreen() {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [tab, setTab] = useState<'inbox' | 'all'>('inbox');
  const [items, setItems] = useState<Failure[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  // Store manager boleh mengganti penanggung jawab sebelum menyetujui: pilihan per pengajuan, daftar installer dari server.
  const [override, setOverride] = useState<Record<number, { id: number; name: string }>>({});
  // Foto potongan yang gagal bisa dibuka layar penuh: cubit dua jari untuk zoom, ketuk dua kali untuk memperbesar.
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const [changing, setChanging] = useState<{ itemId: number; installers: { id: number; name: string }[] } | null>(null);

  const accentText = isDark ? '#ff6b8f' : '#cc1042';
  const statusColor = (status: string) =>
    status === 'diajukan' || status === 'diverifikasi' ? accentText : status === 'disetujui' || status === 'diambil' ? colors.success : status === 'ditolak' ? colors.danger : colors.textMuted;

  const openChange = async (item: Failure) => {
    if (!item.spk_id) return;
    try {
      const res = await staffApiFetch<{ data: { installers: { id: number; name: string }[] } }>(`/api/staff/spks/${item.spk_id}/failure-options`);
      setChanging({ itemId: item.id, installers: res.data.installers ?? [] });
    } catch {
      Alert.alert('Tidak berhasil', 'Daftar installer tidak bisa dimuat. Periksa koneksi internet.');
    }
  };

  const load = useCallback((which: 'inbox' | 'all') => {
    return staffApiFetch<{ data: Failure[] }>(`/api/staff/failures${which === 'inbox' ? '?scope=inbox' : ''}`)
      .then((res) => setItems(res.data ?? []))
      .catch(() => setItems([]));
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      load(tab).finally(() => setLoading(false));
    }, [tab, load])
  );

  const act = async (item: Failure, action: 'verify' | 'approve' | 'reject' | 'cancel', body?: object) => {
    setBusyId(item.id);
    try {
      await staffApiFetch(`/api/staff/failures/${item.id}/${action}`, { method: 'POST', body: JSON.stringify(body ?? {}) });
      hapticSuccess();
      setRejectingId(null);
      setReason('');
      await load(tab);
    } catch (err) {
      hapticError();
      Alert.alert('Tidak berhasil', err instanceof ApiError ? err.message : 'Periksa koneksi internet.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={8} accessibilityRole="button" accessibilityLabel="Kembali">
          <Ionicons name="chevron-back" size={22} color={colors.textSecondary} />
        </Pressable>
        <Text style={styles.title}>Gagal pasang</Text>
      </View>

      <View style={styles.tabs}>
        {([['inbox', 'Perlu tindakan'], ['all', 'Semua']] as const).map(([key, label]) => (
          <Pressable key={key} style={[styles.tab, tab === key && styles.tabOn]} onPress={() => setTab(key)} accessibilityRole="button">
            <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={colors.accent} /></View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(tab).finally(() => setRefreshing(false)); }} tintColor={colors.accent} />}
        >
          {items.length === 0 ? <Text style={styles.helper}>{tab === 'inbox' ? 'Tidak ada yang menunggu tindakan.' : 'Belum ada pengajuan gagal pasang.'}</Text> : null}

          {items.map((item) => (
            <View key={item.id} style={styles.card}>
              <View style={styles.cardHead}>
                <Text style={styles.part} numberOfLines={1}>{item.part}</Text>
                <Text style={[styles.pill, { color: statusColor(item.status) }]}>{STATUS_LABEL[item.status] ?? item.status}</Text>
              </View>
              <Text style={styles.customer} numberOfLines={1}>{item.booking_number}{item.customer_name ? ` · ${item.customer_name}` : ''}</Text>
              <Text style={styles.meta}>Penyebab: {item.cause_label}{item.cause_note ? `. ${item.cause_note}` : ''}</Text>
              <Text style={styles.meta}>Diajukan {item.requested_by ?? '-'} · Penanggung jawab {override[item.id]?.name ?? item.responsible?.name ?? '-'}</Text>
              {item.reject_reason ? <Text style={[styles.meta, { color: colors.danger }]}>Alasan ditolak: {item.reject_reason}</Text> : null}
              {item.photo_url ? (
                <Pressable onPress={() => setViewerImage(item.photo_url)} accessibilityRole="imagebutton" accessibilityLabel="Perbesar foto potongan yang gagal">
                  <Image source={{ uri: item.photo_url }} style={styles.photo} />
                </Pressable>
              ) : null}

              {rejectingId === item.id ? (
                <View style={styles.rejectBox}>
                  <AppTextInput style={styles.input} placeholder="Alasan penolakan" placeholderTextColor={colors.textMuted} value={reason} onChangeText={setReason} maxLength={500} />
                  <View style={styles.row}>
                    <Pressable style={styles.btnGhost} onPress={() => { setRejectingId(null); setReason(''); }} accessibilityRole="button"><Text style={styles.btnGhostText}>Batal</Text></Pressable>
                    <Pressable style={[styles.btnDanger, !reason.trim() && { opacity: 0.5 }]} disabled={!reason.trim() || busyId === item.id} onPress={() => act(item, 'reject', { reason: reason.trim() })} accessibilityRole="button">
                      <Text style={styles.btnText}>Tolak</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View style={styles.row}>
                  {item.can_verify ? (
                    <Pressable style={styles.btn} disabled={busyId === item.id} onPress={() => act(item, 'verify')} accessibilityRole="button"><Text style={styles.btnText}>Verifikasi</Text></Pressable>
                  ) : null}
                  {item.can_approve ? (
                    <Pressable
                      style={styles.btn}
                      disabled={busyId === item.id}
                      onPress={() => act(item, 'approve', override[item.id] ? { responsible_user_id: override[item.id].id } : undefined)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.btnText}>Setujui</Text>
                    </Pressable>
                  ) : null}
                  {item.can_approve ? (
                    <Pressable style={styles.btnGhost} onPress={() => openChange(item)} accessibilityRole="button"><Text style={styles.btnGhostText}>Ganti penanggung jawab</Text></Pressable>
                  ) : null}
                  {item.can_verify || item.can_approve ? (
                    <Pressable style={styles.btnGhost} onPress={() => setRejectingId(item.id)} accessibilityRole="button"><Text style={styles.btnGhostText}>Tolak</Text></Pressable>
                  ) : null}
                  {item.can_cancel ? (
                    <Pressable style={styles.btnGhost} disabled={busyId === item.id} onPress={() => act(item, 'cancel')} accessibilityRole="button"><Text style={styles.btnGhostText}>Batalkan</Text></Pressable>
                  ) : null}
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      )}

      <Modal visible={!!viewerImage} transparent animationType="fade" onRequestClose={() => setViewerImage(null)} statusBarTranslucent>
        <View style={styles.viewerBackdrop}>
          {viewerImage ? (
            <View style={styles.viewerStage}>
              <PinchZoomImage uri={viewerImage} centered />
            </View>
          ) : null}
          <View style={[styles.viewerBar, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
            <Pressable style={styles.viewerBtn} onPress={() => setViewerImage(null)} accessibilityRole="button" accessibilityLabel="Tutup foto">
              <Ionicons name="close" size={24} color="#ffffff" />
            </Pressable>
          </View>
        </View>
      </Modal>

      <PickerModal
        visible={changing !== null}
        title="Pilih penanggung jawab"
        options={changing?.installers.map((i) => i.name) ?? []}
        selected={changing ? override[changing.itemId]?.name ?? items.find((i) => i.id === changing.itemId)?.responsible?.name ?? null : null}
        onSelect={(value) => {
          const picked = changing?.installers.find((i) => i.name === value);
          if (changing && picked) setOverride((current) => ({ ...current, [changing.itemId]: picked }));
          setChanging(null);
        }}
        onClose={() => setChanging(null)}
        searchPlaceholder="Cari installer..."
      />
    </SafeAreaView>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  const screenBg = isDark ? colors.bg : '#f7f7f9';
  const card = isDark ? colors.surface : '#ffffff';
  const line = isDark ? colors.border : '#e8e8ee';
  const hair = { borderWidth: StyleSheet.hairlineWidth, borderColor: line } as const;

  return StyleSheet.create({
    container: { flex: 1, backgroundColor: screenBg },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4, paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: spacing.md },
    backButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: card, ...hair },
    title: { flex: 1, fontSize: 28, fontWeight: '700', letterSpacing: -0.6, color: colors.textPrimary },
    tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingBottom: 16 },
    tab: { paddingHorizontal: 16, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', ...hair },
    tabOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    tabText: { fontSize: 13.5, fontWeight: '600', color: colors.textSecondary },
    tabTextOn: { color: '#ffffff' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    list: { paddingHorizontal: 20, paddingBottom: 40, gap: 14 },
    helper: { fontSize: 14, fontWeight: '500', color: colors.textMuted, textAlign: 'center', marginTop: 40, lineHeight: 21 },
    card: { gap: 6, padding: 18, borderRadius: 22, backgroundColor: card, ...hair },
    cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    part: { flex: 1, fontSize: fontSize.base, fontWeight: '700', color: colors.textPrimary },
    pill: { fontSize: 12.5, fontWeight: '600' },
    customer: { fontSize: 13, fontWeight: '500', color: colors.textPrimary, marginBottom: 4 },
    meta: { fontSize: 13, fontWeight: '500', color: colors.textSecondary, lineHeight: 19 },
    photo: { width: '100%', height: 170, borderRadius: 16, marginTop: 8 },
    viewerBackdrop: { flex: 1, backgroundColor: '#000000' },
    viewerStage: { flex: 1 },
    viewerBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', paddingHorizontal: 16 },
    viewerBtn: { height: 44, width: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    btn: { paddingHorizontal: 18, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    btnText: { fontSize: 14, fontWeight: '600', color: '#ffffff' },
    btnGhost: { paddingHorizontal: 16, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', ...hair },
    btnGhostText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
    btnDanger: { paddingHorizontal: 18, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.danger },
    rejectBox: { gap: 10, marginTop: 10 },
    input: { minHeight: 50, paddingHorizontal: 16, borderRadius: 16, backgroundColor: screenBg, ...hair, color: colors.textPrimary, fontSize: fontSize.sm + 1 },
  });
}
