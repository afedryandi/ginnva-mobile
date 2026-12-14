import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { darkColors, fontSize, radius, spacing } from '@/constants/theme';
import { useAppTheme } from '@/lib/theme-context';
import { API_BASE_URL, appVersionHeaders } from '@/lib/api';

// Pop up "ada versi baru" (opsional, bisa ditutup). Beda dengan UpgradeRequiredModal yang memblokir bila versi di bawah minimum.
// Tampil setiap aplikasi dibuka (keputusan pemilik 2026-11-30) selama server melaporkan update_available (GET /api/app/config,
// diisi APP_LATEST_VERSION_ANDROID/IOS). Kembali dari latar belakang dihitung "dibuka lagi" hanya bila sudah lama (REOPEN_AFTER_MS):
// kamera atau dialog izin juga memindahkan aplikasi ke latar belakang sebentar, dan pop up tidak boleh memotong alur absen.
const REOPEN_AFTER_MS = 30 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

interface ConfigResponse {
  success?: boolean;
  data?: { update_available?: boolean; upgrade_required?: boolean; latest_version?: string | null; store_url?: string | null };
}

export default function UpdateAvailablePrompt() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [info, setInfo] = useState<{ latest: string | null; storeUrl: string | null } | null>(null);
  const visibleRef = useRef(false);
  const backgroundAt = useRef<number | null>(null);

  const check = useCallback(async () => {
    if (visibleRef.current) return;

    const headers = appVersionHeaders();
    if (!headers['X-App-Version']) return; // web atau versi tidak diketahui: tidak ada yang dibandingkan

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const res = await fetch(`${API_BASE_URL}/api/app/config`, { headers: { Accept: 'application/json', ...headers }, signal: controller.signal });
      if (!res.ok) return;

      const json = (await res.json()) as ConfigResponse;
      const data = json.data;

      // Versi terlalu lama ditangani layar pemblokir; jangan tumpuk dua layar.
      if (!data || data.upgrade_required || !data.update_available || !data.store_url) return;

      visibleRef.current = true;
      setInfo({ latest: data.latest_version ?? null, storeUrl: data.store_url });
    } catch {
      // Tanpa sinyal atau server lambat: pop up ini hanya imbauan, jadi diam saja.
    } finally {
      clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    void check();

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        backgroundAt.current = Date.now();
        return;
      }

      if (state === 'active' && backgroundAt.current !== null && Date.now() - backgroundAt.current >= REOPEN_AFTER_MS) {
        backgroundAt.current = null;
        void check();
      }
    });

    return () => sub.remove();
  }, [check]);

  const dismiss = () => {
    visibleRef.current = false;
    setInfo(null);
  };

  if (!info || Platform.OS === 'web') return null;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={dismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <View style={styles.iconWrap}>
            <Ionicons name="cloud-download-outline" size={30} color={colors.accent} />
          </View>
          <Text style={styles.title}>Ada Versi Baru</Text>
          <Text style={styles.message}>
            {info.latest ? `Aplikasi Ginnva versi ${info.latest} sudah tersedia. ` : 'Versi terbaru aplikasi Ginnva sudah tersedia. '}
            Perbarui supaya dapat perbaikan dan fitur terbaru.
          </Text>

          <Pressable
            style={({ pressed }) => [styles.primary, pressed && { opacity: 0.85 }]}
            onPress={() => {
              Linking.openURL(info.storeUrl as string).catch(() => {});
              dismiss();
            }}
            accessibilityRole="button"
            accessibilityLabel="Perbarui aplikasi di toko aplikasi"
          >
            <Text style={styles.primaryText}>Perbarui</Text>
          </Pressable>

          <Pressable style={({ pressed }) => [styles.secondary, pressed && { opacity: 0.7 }]} onPress={dismiss} accessibilityRole="button">
            <Text style={styles.secondaryText}>Nanti</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function createStyles(colors: typeof darkColors) {
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(10,10,16,0.55)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
    card: {
      width: '100%',
      maxWidth: 360,
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.xl,
      borderRadius: 24,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    iconWrap: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs },
    title: { fontSize: fontSize.lg, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
    message: { fontSize: fontSize.base, color: colors.textSecondary, textAlign: 'center', lineHeight: 22 },
    primary: { marginTop: spacing.md, alignSelf: 'stretch', minHeight: 48, borderRadius: radius.pill, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
    primaryText: { color: '#ffffff', fontSize: fontSize.base, fontWeight: '700' },
    secondary: { alignSelf: 'stretch', minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    secondaryText: { color: colors.textMuted, fontSize: fontSize.base, fontWeight: '600' },
  });
}
