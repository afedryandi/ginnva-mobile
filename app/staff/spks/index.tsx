import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Pressable, FlatList, StyleSheet, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import SpkDetailScreen from '@/app/staff/spks/[id]';
import { SplitPane } from '@/components/staff/SplitPane';
import { useIsSplit } from '@/lib/split-layout';
import { StaffBottomNav, NAV_CLEARANCE } from '@/components/staff/StaffBottomNav';
import { useHideNavOnScroll } from '@/lib/staff-nav-visibility';
import { AppText as Text } from '@/components/ui/AppText';
import { SkeletonCards } from '@/components/ui/Skeleton';
import { PressableScale } from '@/components/ui/PressableScale';
import { FadeInUp } from '@/components/ui/FadeInUp';
import { ActivityIndicator } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { darkColors, fontSize, spacing, radius } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { useAppTheme } from '@/lib/theme-context';

interface SpkListItem {
  id: number;
  spk_number: string;
  customer_name: string;
  vehicle_plate: string | null;
  booking: { booking_number: string } | null;
  store: { name: string } | null;
  checked_in_at: string | null;
  created_at: string;
}

interface SpkListResponse {
  data: SpkListItem[];
  meta: { current_page: number; last_page: number; total: number };
}

// "08:40, 12 Nov" untuk waktu check-in; tanggal pembuatan dipakai bila belum ada check-in.
function formatCheckIn(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':');
  const date = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });

  return `${time}, ${date}`;
}

function formatCreated(iso: string): string {
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

// SPK (Surat Perintah Kerja) diisi langsung dari HP saat inspeksi
// kendaraan di lapangan (diminta user 2026-09-16) -- analog modul Memo
// Barang, tapi 1 booking cuma bisa punya 1 SPK (lihat SpkService).
// Tampilan dirancang ulang 2026-11-13: judul besar, kartu putih berlatar abu-putih, plat bergaya plat, status check-in berupa pil.
export default function SpkListScreen() {
  const hideNavOnScroll = useHideNavOnScroll();
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [spks, setSpks] = useState<SpkListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const fetchSpks = useCallback(async () => {
    setError(null);
    try {
      const res = await staffApiFetch<SpkListResponse>('/api/staff/spks?page=1');
      setSpks(res.data ?? []);
      setPage(res.meta?.current_page ?? 1);
      setLastPage(res.meta?.last_page ?? 1);
      setTotal(res.meta?.total ?? (res.data ?? []).length);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar SPK.');
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore || page >= lastPage) return;
    setLoadingMore(true);
    try {
      const res = await staffApiFetch<SpkListResponse>(`/api/staff/spks?page=${page + 1}`);
      setSpks((prev) => [...prev, ...(res.data ?? [])]);
      setPage(res.meta?.current_page ?? page + 1);
      setLastPage(res.meta?.last_page ?? lastPage);
    } catch {
      // Senyap — user masih bisa coba lagi dengan scroll/tap lagi.
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, page, lastPage]);

  const hasLoadedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!hasLoadedOnce.current) setLoading(true);
      fetchSpks().finally(() => {
        hasLoadedOnce.current = true;
        setLoading(false);
      });
    }, [fetchSpks])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchSpks();
    setRefreshing(false);
  }, [fetchSpks]);


  const subtitle = loading || error ? '' : spks.length === 0 ? 'Belum ada SPK' : `${total} SPK`;

  // Tablet lanskap: detail dibuka di panel kanan (SplitPane), bukan berpindah layar.
  const split = useIsSplit();
  const [selected, setSelected] = useState<number | null>(null);

  const screen = (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title} numberOfLines={2}>Surat perintah kerja</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
      </View>

      {loading ? (
        <SkeletonCards count={4} />
      ) : error ? (
        <View style={styles.centerState}>
          <View style={styles.emptyIconWrap}>
            <Ionicons name="alert-circle-outline" size={36} color={colors.danger} />
          </View>
          <Text style={styles.emptyTitle}>Daftar belum termuat</Text>
          <Text style={styles.centerStateText}>{error}</Text>
          <Pressable style={styles.retryBtn} onPress={onRefresh} accessibilityRole="button">
            <Text style={styles.retryBtnText}>Coba lagi</Text>
          </Pressable>
        </View>
      ) : spks.length === 0 ? (
        <View style={styles.centerState}>
          <View style={styles.emptyIconWrap}>
            <Ionicons name="clipboard-outline" size={38} color={colors.textMuted} />
          </View>
          <Text style={styles.emptyTitle}>Belum ada SPK</Text>
          <Text style={styles.centerStateText}>
            SPK dibuat dari detail booking saat mobil diterima (menu Aksi, Lembar Penerimaan).
          </Text>
        </View>
      ) : (
        <FlatList
          onScroll={hideNavOnScroll}
          scrollEventThrottle={16}
          data={spks}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.sm }} /> : null}
          renderItem={({ item, index }) => {
            const checkedIn = !!item.checked_in_at;

            return (
              <FadeInUp index={index} enabled={index < 8}>
                <PressableScale
                  style={styles.card}
                  onPress={() => (split ? setSelected(item.id) : router.push({ pathname: '/staff/spks/[id]', params: { id: String(item.id) } } as never))}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.spk_number}, ${item.customer_name}`}
                >
                  <View style={styles.cardTop}>
                    <View style={styles.plate}>
                      <Text style={styles.plateText} numberOfLines={1}>{item.vehicle_plate || 'Tanpa plat'}</Text>
                    </View>
                    <Text style={[styles.statusText, { color: checkedIn ? colors.success : colors.textMuted }]} numberOfLines={1}>
                      {checkedIn ? `Check-in ${formatCheckIn(item.checked_in_at as string)}` : 'Belum check-in'}
                    </Text>
                  </View>

                  <View style={styles.cardBody}>
                    <Text style={styles.customer} numberOfLines={1}>{item.customer_name}</Text>
                    <Text style={styles.numbers} numberOfLines={1}>
                      {item.spk_number}{item.booking?.booking_number ? ` · ${item.booking.booking_number}` : ''}
                    </Text>
                  </View>

                  <View style={styles.cardFoot}>
                    <View style={styles.footLeft}>
                      <Text style={styles.footText} numberOfLines={1}>{item.store?.name ?? 'Toko tidak diketahui'}</Text>
                    </View>
                    <Text style={styles.footText}>{formatCreated(item.created_at)}</Text>
                  </View>
                </PressableScale>
              </FadeInUp>
            );
          }}
        />
      )}
      <StaffBottomNav active="work" />
    </SafeAreaView>
  );

  return (
    <SplitPane
      detail={selected ? <SpkDetailScreen key={selected} idOverride={String(selected)} onClose={() => setSelected(null)} /> : null}
      emptyText="Pilih SPK di daftar untuk melihat detailnya."
    >
      {screen}
    </SplitPane>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean) {
  // Sama dengan Beranda dan Notifikasi: latar abu-putih dengan kartu putih di mode terang; tingkat abu bawaan di mode gelap.
  const screenBg = isDark ? colors.bg : '#f7f7f9';
  const card = isDark ? colors.surface : '#ffffff';
  const line = isDark ? colors.border : '#e8e8ee';
  const hair = { borderWidth: StyleSheet.hairlineWidth, borderColor: line } as const;

  return StyleSheet.create({
    container: { flex: 1, backgroundColor: screenBg },

    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: 20, paddingTop: spacing.md, paddingBottom: spacing.md },
    headerText: { flex: 1, gap: 4 },
    title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.6, lineHeight: 34, color: colors.textPrimary },
    subtitle: { fontSize: 14, fontWeight: '400', color: colors.textMuted },

    centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingBottom: 60 },
    centerStateText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.textMuted, textAlign: 'center', lineHeight: 22 },
    emptyIconWrap: { width: 72, height: 72, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs, ...hair },
    emptyTitle: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3, color: colors.textPrimary },
    retryBtn: { marginTop: spacing.xs, height: 48, paddingHorizontal: spacing.lg, alignItems: 'center', justifyContent: 'center', borderRadius: 16, ...hair },
    retryBtnText: { color: colors.textPrimary, fontWeight: '600', fontSize: fontSize.sm },

    listContent: { paddingHorizontal: 20, paddingBottom: NAV_CLEARANCE, gap: 12 },
    card: { gap: 14, padding: 18, borderRadius: 22, backgroundColor: card, ...hair },
    cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
    plate: { flexShrink: 1, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderWidth: 1.5, borderColor: colors.textSecondary },
    plateText: { fontSize: 13, fontWeight: '700', letterSpacing: 1, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    statusText: { flexShrink: 1, fontSize: 13, fontWeight: '500' },

    cardBody: { gap: 2 },
    customer: { fontSize: 17, fontWeight: '700', color: colors.textPrimary },
    numbers: { fontSize: 13, fontWeight: '500', color: colors.textMuted, fontVariant: ['tabular-nums'] },

    cardFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line },
    footLeft: { flex: 1, flexDirection: 'row', alignItems: 'center' },
    footText: { flexShrink: 1, fontSize: 13, fontWeight: '400', color: colors.textMuted },
  });
}
