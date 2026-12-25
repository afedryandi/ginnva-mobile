import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet, ScrollView, ActivityIndicator, KeyboardAvoidingView, Alert, Image } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';
import { AppText as Text, AppTextInput } from '@/components/ui/AppText';
import { PickerModal } from '@/components/ui/PickerModal';
import { darkColors, fontSize, spacing, radius } from '@/constants/theme';
import { staffApiFetch, ApiError } from '@/lib/staff-api';
import { shrinkForUpload, appendImage, LOCATION_PHOTO_UPLOAD } from '@/lib/image-compress';
import { useAppTheme } from '@/lib/theme-context';
import { hapticSuccess, hapticError, hapticLight } from '@/lib/haptics';

interface Options {
  parts: { part: string; product_type: string }[];
  causes: { key: string; label: string }[];
  can_choose_responsible: boolean;
  installers: { id: number; name: string }[];
}

// Ajukan gagal pasang PPF/WF dari SPK (Fase 2c rombakan alur, 2026-11-28). Tanpa jumlah meter: meter dicatat saat pengambilan bahan.
export default function NewFailureScreen() {
  const { spkId } = useLocalSearchParams<{ spkId?: string }>();
  const { theme, colors } = useAppTheme();
  const isDark = theme === 'dark';
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark, insets.bottom), [colors, isDark, insets.bottom]);

  const [options, setOptions] = useState<Options | null>(null);
  const [loading, setLoading] = useState(true);
  const [part, setPart] = useState<string | null>(null);
  const [cause, setCause] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [responsibleId, setResponsibleId] = useState<number | null>(null);
  const [picker, setPicker] = useState<'part' | 'responsible' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    staffApiFetch<{ data: Options }>(`/api/staff/spks/${spkId}/failure-options`)
      .then((res) => setOptions(res.data))
      .catch(() => setError('Tidak bisa memuat pilihan bagian. Periksa koneksi internet.'))
      .finally(() => setLoading(false));
  }, [spkId]);

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Kamera dibutuhkan', 'Izinkan kamera untuk memotret potongan yang gagal.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 });
    if (!result.canceled && result.assets[0]) setPhoto(result.assets[0]);
  };

  const pickFromGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
    if (!result.canceled && result.assets[0]) setPhoto(result.assets[0]);
  };

  // Foto wajib: boleh dari kamera atau galeri.
  const choosePhoto = () => {
    hapticLight();
    Alert.alert('Foto potongan yang gagal', 'Pilih sumber foto', [
      { text: 'Kamera', onPress: () => { void takePhoto(); } },
      { text: 'Galeri', onPress: () => { void pickFromGallery(); } },
      ...(photo ? [{ text: 'Hapus foto', style: 'destructive' as const, onPress: () => setPhoto(null) }] : []),
      { text: 'Batal', style: 'cancel' as const },
    ]);
  };

  const submit = async () => {
    if (submitting) return;
    if (!part) return setError('Pilih bagian yang gagal dipasang.');
    if (!cause) return setError('Pilih penyebabnya.');
    if (!responsibleId) return setError('Pilih installer penanggung jawab.');
    if (!photo) return setError('Tambahkan foto potongan yang gagal.');

    setSubmitting(true);
    setError(null);

    try {
      const form = new FormData();
      form.append('part', part);
      form.append('cause', cause);
      if (note.trim()) form.append('cause_note', note.trim());
      if (responsibleId) form.append('responsible_user_id', String(responsibleId));
      const shrunk = await shrinkForUpload(photo, photo.fileName ?? 'gagal.jpg', LOCATION_PHOTO_UPLOAD);
      await appendImage(form, 'photo', shrunk);
      await staffApiFetch(`/api/staff/spks/${spkId}/failures`, { method: 'POST', body: form });
      hapticSuccess();
      Alert.alert('Pengajuan terkirim', 'Menunggu persetujuan store manager.');
      router.replace('/staff/failures' as never);
    } catch (err) {
      hapticError();
      setError(err instanceof ApiError ? err.message : 'Gagal mengirim. Periksa koneksi internet.');
    } finally {
      setSubmitting(false);
    }
  };

  const responsibleName = options?.installers.find((i) => i.id === responsibleId)?.name ?? null;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={8} accessibilityRole="button" accessibilityLabel="Kembali">
          <Ionicons name="chevron-back" size={22} color={colors.textSecondary} />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>Ajukan gagal pasang</Text>
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={colors.accent} /></View>
      ) : !options ? (
        <View style={styles.center}><Text style={styles.helper}>{error ?? 'Pengajuan tidak tersedia untuk SPK ini.'}</Text></View>
      ) : (
        <KeyboardAvoidingView style={styles.flex} behavior="padding">
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.section}>
              <Text style={styles.label}>Bagian yang gagal</Text>
              <Pressable style={styles.select} onPress={() => setPicker('part')} accessibilityRole="button">
                <Text style={[styles.selectText, !part && { color: colors.textMuted }]}>{part ?? 'Pilih bagian'}</Text>
                <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
              </Pressable>

              <Text style={styles.label}>Penyebab</Text>
              <View style={styles.chips}>
                {options.causes.map((c) => (
                  <Pressable key={c.key} style={[styles.chip, cause === c.key && styles.chipOn]} onPress={() => { hapticLight(); setCause(c.key); }} accessibilityRole="button">
                    <Text style={[styles.chipText, cause === c.key && styles.chipTextOn]}>{c.label}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.label}>Catatan (opsional)</Text>
              <AppTextInput style={[styles.input, styles.textarea]} multiline placeholder="Keterangan singkat" placeholderTextColor={colors.textMuted} value={note} onChangeText={setNote} maxLength={1000} />

              <Text style={styles.label}>Foto potongan yang gagal</Text>
              {photo ? <Image source={{ uri: photo.uri }} style={styles.preview} /> : null}
              <Pressable style={styles.photoBtn} onPress={choosePhoto} accessibilityRole="button">
                <Text style={styles.photoBtnText}>{photo ? 'Ganti foto' : 'Tambah foto'}</Text>
              </Pressable>

              {options.installers.length > 0 ? (
                <>
                  <Text style={styles.label}>Installer penanggung jawab</Text>
                  <Pressable style={styles.select} onPress={() => setPicker('responsible')} accessibilityRole="button">
                    <Text style={[styles.selectText, !responsibleName && { color: colors.textMuted }]}>{responsibleName ?? 'Pilih installer'}</Text>
                    <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
                  </Pressable>
                </>
              ) : null}
            </View>

            {error ? <View style={styles.errorBox}><Text style={styles.errorText}>{error}</Text></View> : null}
          </ScrollView>

          <View style={styles.footer}>
            <Pressable style={[styles.submit, submitting && { opacity: 0.7 }]} disabled={submitting} onPress={submit} accessibilityRole="button">
              {submitting ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.submitText}>Kirim pengajuan</Text>}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      )}

      <PickerModal
        visible={picker !== null}
        title={picker === 'responsible' ? 'Pilih installer penanggung jawab' : 'Pilih bagian'}
        options={picker === 'responsible' ? (options?.installers.map((i) => i.name) ?? []) : options?.parts.map((p) => p.part) ?? []}
        selected={picker === 'responsible' ? responsibleName : part}
        onSelect={(value) => {
          if (picker === 'part') setPart(value);
          else setResponsibleId(options?.installers.find((i) => i.name === value)?.id ?? null);
          setPicker(null);
        }}
        onClose={() => setPicker(null)}
        searchPlaceholder="Cari..."
      />
    </SafeAreaView>
  );
}

function createStyles(colors: typeof darkColors, isDark: boolean, insetsBottom: number) {
  const screenBg = isDark ? colors.bg : '#f7f7f9';
  const card = isDark ? colors.surface : '#ffffff';
  const line = isDark ? colors.border : '#e8e8ee';
  const hair = { borderWidth: StyleSheet.hairlineWidth, borderColor: line } as const;
  const field = isDark ? colors.bg : '#f7f7f9';

  return StyleSheet.create({
    flex: { flex: 1 },
    container: { flex: 1, backgroundColor: screenBg },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4, paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: spacing.md },
    backButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: card, ...hair },
    title: { flex: 1, fontSize: 22, fontWeight: '700', letterSpacing: -0.4, color: colors.textPrimary },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    helper: { fontSize: 13, fontWeight: '500', color: colors.textMuted, lineHeight: 19, textAlign: 'center' },
    form: { paddingHorizontal: 20, paddingBottom: spacing.xl, gap: 16 },
    section: { gap: 10, padding: 18, borderRadius: 22, backgroundColor: card, ...hair },
    label: { fontSize: 13, fontWeight: '500', color: colors.textSecondary, marginTop: 8 },
    select: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingHorizontal: 16, borderRadius: 16, backgroundColor: field, ...hair },
    selectText: { flex: 1, fontSize: fontSize.sm + 1, fontWeight: '500', color: colors.textPrimary },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 14, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', ...hair },
    chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    chipText: { fontSize: 13.5, fontWeight: '600', color: colors.textSecondary },
    chipTextOn: { color: '#ffffff' },
    input: { minHeight: 50, paddingHorizontal: 16, borderRadius: 16, backgroundColor: field, ...hair, color: colors.textPrimary, fontSize: fontSize.sm + 1 },
    textarea: { minHeight: 84, paddingTop: 12, textAlignVertical: 'top' },
    preview: { width: '100%', height: 200, borderRadius: 16 },
    photoBtn: { alignItems: 'center', justifyContent: 'center', height: 48, borderRadius: 16, ...hair, borderColor: colors.accent },
    photoBtnText: { fontSize: 14.5, fontWeight: '600', color: isDark ? '#ff6b8f' : '#cc1042' },
    errorBox: { padding: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.danger },
    errorText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.danger, lineHeight: 20 },
    footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(insetsBottom, 12), backgroundColor: screenBg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line },
    submit: { alignItems: 'center', justifyContent: 'center', height: 54, borderRadius: 18, backgroundColor: colors.accent },
    submitText: { fontSize: fontSize.base, fontWeight: '600', color: '#ffffff' },
  });
}
