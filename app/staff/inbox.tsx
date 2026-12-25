import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, FlatList, ActivityIndicator, RefreshControl } from 'react-native';
import { AppText as Text } from '@/components/ui/AppText';
import { FadeInUp } from '@/components/ui/FadeInUp';
import { SkeletonCards } from '@/components/ui/Skeleton';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { darkColors, fontSize, spacing, radius } from '@/constants/theme';
import { staffApiFetch } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';
import { isAllowedRoute } from '@/lib/notifications';

interface InboxItem {
  id: string;
  title: string;
  body: string;
  color: string;
  route: string | null;
  params: Record<string, string> | null;
  type: string | null;
  source: 'staff_inbox' | 'panel';
  read_at: string | null;
  created_at: string | null;
}

interface InboxResponse {
  data: InboxItem[];
  has_more: boolean;
  unread_count: number;
}

type Group = { label: string; items: InboxItem[] };

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'baru saja';
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} hari lalu`;
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

// Kelompok hari untuk judul bagian daftar.
function dayGroup(iso: string | null): string {
  if (!iso) return 'Lebih lama';
  const diff = Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / 86400000);
  if (diff <= 0) return 'Hari ini';
  if (diff === 1) return 'Kemarin';
  if (diff < 7) return 'Minggu ini';
  return 'Lebih lama';
}

// Ikon menurut topik judul, supaya jenis notifikasi dikenali sekilas.
function iconFor(title: string): React.ComponentProps<typeof Ionicons>['name'] {
  const t = title.toLowerCase();
  if (/lembur/.test(t)) return 'moon-outline';
  if (/dinas luar/.test(t)) return 'navigate-outline';
  if (/surat peringatan/.test(t)) return 'alert-circle-outline';
  if (/izin|cuti|sakit/.test(t)) return 'calendar-outline';
  if (/absen|absensi|koreksi/.test(t)) return 'time-outline';
  if (/gaji|slip/.test(t)) return 'cash-outline';
  if (/booking|jadwal|penugasan|instalasi|spk/.test(t)) return 'car-sport-outline';
  if (/stok|bahan|barang|pembelian|memo/.test(t)) return 'cube-outline';
  if (/pesan|chat/.test(t)) return 'chatbubble-ellipses-outline';
  if (/lead|quotation/.test(t)) return 'megaphone-outline';
  if (/dokumen|peraturan|kontrak/.test(t)) return 'document-text-outline';
  return 'notifications-outline';
}

// Tujuan cadangan untuk notifikasi yang tidak membawa rute (notifikasi lama, atau pengirim di server yang belum mengisinya): dipilih dari
// judul dan hanya untuk hal yang punya layar sendiri di aplikasi (daftar/detail memo, booking, SPK, dst.). Hal yang tidak punya layarnya
// (absensi, lembur, izin, dinas luar, gaji, jadwal kerja, kontrak, dst.) SENGAJA tanpa tujuan: ketukan hanya menandai dibaca, bukan
// melempar ke halaman umum yang tidak menampilkan catatannya. Notifikasi yang membawa rute sendiri selalu didahulukan. Pola spesifik di atas.
const FALLBACK_ROUTES: { pattern: RegExp; route: string }[] = [
  { pattern: /memo/, route: '/staff/memos' },
  { pattern: /gagal pasang/, route: '/staff/failures' },
  { pattern: /spk/, route: '/staff/spks' },
  { pattern: /booking|invoice|jadwal instalasi|penugasan|jadwal ulang|pembatalan|pesan pelanggan/, route: '/staff/bookings' },
  { pattern: /permohonan pembelian/, route: '/staff/purchase-requests' },
  { pattern: /stok opname|bahan/, route: '/staff/materials' },
  { pattern: /barang habis pakai|stok barang/, route: '/staff/consumables' },
  { pattern: /lead|pengajuan (customer|pelanggan)|review negatif/, route: '/staff/leads' },
  { pattern: /(pengeluaran|transaksi).*menunggu|menunggu.*(pengeluaran|transaksi)/, route: '/staff/finance/approvals' },
  { pattern: /surat peringatan/, route: '/staff/attendance/warning-letters' },
  { pattern: /dokumen|peraturan/, route: '/staff/policies' },
];

function routeFor(item: { route: string | null; title: string }): string | null {
  if (item.route && isAllowedRoute(item.route)) return item.route;
  if (item.route) return null;

  const t = item.title.toLowerCase();
  return FALLBACK_ROUTES.find((r) => r.pattern.test(t))?.route ?? null;
}

// Kotak masuk notifikasi staf (Notifikasi Fase 2). Membaca tabel notifikasi yang sama dengan lonceng panel; push hanyalah pengingat,
// pesan yang terlewat tetap ada di sini. Menekan baris menandainya dibaca dan membuka layar tujuan kalau rutenya diizinkan; tanpa tujuan, baris membuka isi lengkapnya di tempat.
// Tampilan dirancang ulang 2026-11-13: satu kartu per hari berisi baris-baris bergaris tipis, bukan satu kartu per notifikasi.
export default function StaffInboxScreen() {
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [items, setItems] = useState<InboxItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [onlyUnread, setOnlyUnread] = useState(false);
  // Baris tanpa layar tujuan yang sedang dibuka penuh.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const load = useCallback(async (targetPage: number, append: boolean) => {
    try {
      const res = await staffApiFetch<InboxResponse>(`/api/staff/inbox?page=${targetPage}`);
      setItems((current) => (append ? [...current, ...res.data] : res.data));
      setHasMore(res.has_more);
      setUnread(res.unread_count);
      setPage(targetPage);
      setError(null);
    } catch {
      setError('Gagal memuat notifikasi. Periksa koneksi internet.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      load(1, false).finally(() => setLoading(false));
    }, [load])
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load(1, false);
    setRefreshing(false);
  }, [load]);

  const loadMore = useCallback(async () => {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    await load(page + 1, true);
    setLoadingMore(false);
  }, [hasMore, loadingMore, load, page]);

  const open = useCallback(async (item: InboxItem) => {
    if (!item.read_at) {
      setItems((current) => current.map((i) => (i.id === item.id ? { ...i, read_at: new Date().toISOString() } : i)));
      setUnread((n) => Math.max(0, n - 1));
      staffApiFetch(`/api/staff/inbox/${item.id}/read`, { method: 'POST' }).catch(() => undefined);
    }
    const target = routeFor(item);
    if (target) {
      router.push({ pathname: target as never, params: item.route ? (item.params ?? undefined) : undefined });
    } else {
      setExpanded((current) => ({ ...current, [item.id]: !current[item.id] }));
    }
  }, []);

  const markAll = useCallback(async () => {
    setItems((current) => current.map((i) => ({ ...i, read_at: i.read_at ?? new Date().toISOString() })));
    setUnread(0);
    try {
      await staffApiFetch('/api/staff/inbox/read-all', { method: 'POST' });
    } catch {
      load(1, false);
    }
  }, [load]);

  const infoColor = isDark ? '#7aa8ff' : '#2563c8';
  const infoBg = isDark ? 'rgba(122,168,255,0.16)' : '#e6eefb';
  const accentText = isDark ? '#ff6b8f' : '#cc1042';

  const toneColor = (tone: string) =>
    tone === 'success' ? colors.success : tone === 'warning' ? colors.warning : tone === 'danger' ? colors.danger : infoColor;
  const toneBg = (tone: string) =>
    tone === 'success' ? colors.successBg : tone === 'warning' ? colors.warningBg : tone === 'danger' ? colors.dangerBg : infoBg;

  // Dikelompokkan per hari; filter "Belum dibaca" dikerjakan di sisi aplikasi.
  const groups = useMemo<Group[]>(() => {
    const visible = onlyUnread ? items.filter((i) => !i.read_at) : items;
    const out: Group[] = [];

    for (const item of visible) {
      const label = dayGroup(item.created_at);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(item);
      else out.push({ label, items: [item] });
    }

    return out;
  }, [items, onlyUnread]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Kembali">
          <Ionicons name="chevron-back" size={22} color={colors.textSecondary} />
        </Pressable>
        <Pressable
          onPress={markAll}
          disabled={unread === 0}
          style={styles.markAll}
          hitSlop={8}
          accessibilityLabel="Tandai semua dibaca"
        >
          <Text style={[styles.markAllText, unread === 0 && { color: colors.textMuted }]}>Tandai semua dibaca</Text>
        </Pressable>
      </View>

      <View style={styles.titleBlock}>
        <Text style={styles.title}>Notifikasi</Text>
        <Text style={styles.subtitle}>{unread > 0 ? `${unread} belum dibaca` : 'Semua sudah dibaca'}</Text>
      </View>

      <View style={styles.tabs}>
        <Pressable style={[styles.tab, !onlyUnread && styles.tabActive]} onPress={() => setOnlyUnread(false)} accessibilityRole="button" accessibilityState={{ selected: !onlyUnread }}>
          <Text style={[styles.tabText, !onlyUnread && styles.tabTextActive]}>Semua</Text>
        </Pressable>
        <Pressable style={[styles.tab, onlyUnread && styles.tabActive]} onPress={() => setOnlyUnread(true)} accessibilityRole="button" accessibilityState={{ selected: onlyUnread }}>
          <Text style={[styles.tabText, onlyUnread && styles.tabTextActive]}>{unread > 0 ? `Belum dibaca (${unread > 99 ? '99+' : unread})` : 'Belum dibaca'}</Text>
        </Pressable>
      </View>

      {loading ? (
        <SkeletonCards count={6} />
      ) : error && items.length === 0 ? (
        <View style={styles.centerState}><Text style={styles.errorText}>{error}</Text></View>
      ) : (
        <FlatList
          data={groups}
          keyExtractor={(group) => group.label}
          contentContainerStyle={groups.length === 0 ? styles.emptyContent : styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>{onlyUnread ? 'Tidak ada yang belum dibaca' : 'Belum ada notifikasi'}</Text>
              <Text style={styles.emptyText}>
                {onlyUnread ? 'Notifikasi baru akan muncul di sini.' : 'Pengingat absen, kabar pengajuan, dan jadwal pekerjaan akan muncul di sini.'}
              </Text>
            </View>
          }
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.accent} style={{ margin: spacing.md }} /> : null}
          renderItem={({ item: group, index: groupIndex }) => (
            <FadeInUp index={groupIndex} enabled={groupIndex < 3}>
              <View style={styles.group}>
                <Text style={styles.groupTitle}>{group.label}</Text>
                <View style={styles.groupCard}>
                  {group.items.map((item, rowIndex) => {
                    const tint = item.color === 'info' || !['success', 'warning', 'danger'].includes(item.color) ? colors.textSecondary : toneColor(item.color);
                    const unreadItem = !item.read_at;
                    const tappable = !!routeFor(item);
                    const isOpen = !!expanded[item.id];

                    return (
                      <React.Fragment key={item.id}>
                        {rowIndex > 0 ? <View style={styles.divider} /> : null}
                        <Pressable
                          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                          onPress={() => open(item)}
                          accessibilityRole="button"
                          accessibilityState={tappable ? undefined : { expanded: isOpen }}
                          accessibilityLabel={`${item.title}${unreadItem ? ', belum dibaca' : ''}`}
                        >
                          {unreadItem ? <View style={styles.dot} /> : null}
                          <View style={styles.iconChip}>
                            <Ionicons name={iconFor(item.title)} size={20} color={tint} />
                          </View>
                          <View style={styles.rowBody}>
                            <View style={styles.rowHead}>
                              <Text style={[styles.rowTitle, unreadItem && styles.rowTitleUnread]} numberOfLines={isOpen ? undefined : 2}>{item.title}</Text>
                              <Text style={styles.rowTime}>{timeAgo(item.created_at)}</Text>
                            </View>
                            <Text style={styles.rowText} numberOfLines={isOpen ? undefined : 3}>{item.body}</Text>
                          </View>
                          <Ionicons name={tappable ? 'chevron-forward' : isOpen ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} style={styles.rowChevron} />
                        </Pressable>
                      </React.Fragment>
                    );
                  })}
                </View>
              </View>
            </FadeInUp>
          )}
        />
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  // Sama dengan Beranda: latar abu-putih dengan kartu putih di mode terang; tingkat abu bawaan aplikasi di mode gelap.
  const screenBg = isDark ? colors.bg : '#f7f7f9';
  const card = isDark ? colors.surface : '#ffffff';
  const chip = isDark ? colors.surfaceElevated : '#f0f0f4';
  const line = isDark ? colors.border : '#e8e8ee';
  const accentText = isDark ? '#ff6b8f' : '#cc1042';

  return StyleSheet.create({
    container: { flex: 1, backgroundColor: screenBg },
    centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },

    topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: spacing.sm },
    backButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: card, borderWidth: 1, borderColor: line },
    markAll: { height: 44, justifyContent: 'center' },
    markAllText: { fontSize: 14, fontWeight: '600', color: accentText },

    titleBlock: { gap: 2, paddingHorizontal: 20, paddingTop: 12 },
    title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.6, color: colors.textPrimary },
    subtitle: { fontSize: 14, color: colors.textMuted },

    // Dua tab teks dengan garis bawah pada yang aktif, bukan kontrol segmen berlatar dan berbayang.
    tabs: { flexDirection: 'row', gap: 24, marginHorizontal: 20, marginTop: 20, marginBottom: 20, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line },
    tab: { paddingBottom: 10, marginBottom: -StyleSheet.hairlineWidth, borderBottomWidth: 2, borderBottomColor: 'transparent' },
    tabActive: { borderBottomColor: colors.accent },
    tabText: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
    tabTextActive: { fontWeight: '700', color: colors.textPrimary },

    listContent: { paddingHorizontal: 20, paddingBottom: spacing.xxl, gap: 24 },
    group: { gap: 10 },
    groupTitle: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
    groupCard: { borderRadius: 20, overflow: 'hidden', backgroundColor: card, borderWidth: 1, borderColor: line },
    divider: { height: StyleSheet.hairlineWidth, marginLeft: 70, backgroundColor: line },

    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingVertical: 16, paddingLeft: 22, paddingRight: 16 },
    rowPressed: { backgroundColor: chip },
    // Titik merah = belum dibaca; satu-satunya penanda warna di baris, ditambah judul yang lebih tebal.
    dot: { position: 'absolute', left: 8, top: 29, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
    iconChip: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: chip },
    rowBody: { flex: 1, gap: 4 },
    rowChevron: { marginTop: 3 },
    rowHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
    rowTitle: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '500', color: colors.textPrimary },
    rowTitleUnread: { fontWeight: '700' },
    rowText: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
    rowTime: { fontSize: 12, lineHeight: 21, color: colors.textMuted },

    emptyContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
    empty: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingBottom: 60 },
    emptyTitle: { fontSize: 17, fontWeight: '700', color: colors.textPrimary },
    emptyText: { fontSize: fontSize.sm, lineHeight: 21, textAlign: 'center', color: colors.textMuted },
    errorText: { color: colors.danger, fontSize: fontSize.sm, textAlign: 'center' },
  });
}
