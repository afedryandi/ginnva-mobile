import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

/**
 * Draf formulir (Booking, SPK, Memo) yang tersimpan sendiri di perangkat, supaya isian tidak perlu diulang kalau admin pindah mengerjakan hal
 * lain. Satu berkas per akun dan per jenis formulir (akun lain di tablet yang sama tidak melihatnya). Draf hanya ditulis kalau isian berbeda
 * dari isian awal, dihapus setelah berhasil dikirim, dan kedaluwarsa setelah beberapa hari. Gagal baca atau tulis tidak mengganggu formulir.
 */

const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const SAVE_DELAY_MS = 500;

interface Stored<T> {
  v: 1;
  savedAt: number;
  summary: string;
  values: T;
}

// Di web (pratinjau di browser) tidak ada folder berkas, jadi draf disimpan di localStorage.
const isWeb = Platform.OS === 'web';

function uriFor(ownerId: number, key: string): string | null {
  if (isWeb) return typeof localStorage !== 'undefined' ? `form-draft-${key}-${ownerId}` : null;
  const dir = FileSystem.documentDirectory;
  return dir ? `${dir}form-draft-${key}-${ownerId}.json` : null;
}

async function remove(uri: string): Promise<void> {
  try {
    if (isWeb) return localStorage.removeItem(uri);
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // Draf tertinggal akan kedaluwarsa sendiri.
  }
}

async function read<T>(uri: string): Promise<Stored<T> | null> {
  try {
    let raw: string | null = null;
    if (isWeb) raw = localStorage.getItem(uri);
    else if ((await FileSystem.getInfoAsync(uri)).exists) raw = await FileSystem.readAsStringAsync(uri);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored<T>;
    if (parsed.v !== 1 || Date.now() - parsed.savedAt > MAX_AGE_MS) {
      await remove(uri);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function ago(savedAt: number): string {
  const minutes = Math.max(1, Math.round((Date.now() - savedAt) / 60000));
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} jam lalu` : `${Math.round(hours / 24)} hari lalu`;
}

interface Options<T> {
  ownerId: number | null | undefined;
  /** Jenis formulir, mis. "booking" atau "spk-12". */
  formKey: string;
  values: T;
  /** Keterangan singkat di dialog, mis. nama pelanggan dan plat. */
  summary: string;
  /** false selama formulir masih memuat isian awalnya. */
  enabled?: boolean;
  onResume: (values: T) => void;
}

export function useFormDraft<T>({ ownerId, formKey, values, summary, enabled = true, onResume }: Options<T>) {
  const uri = ownerId ? uriFor(ownerId, formKey) : null;
  const [ready, setReady] = useState(false);
  const latest = useRef({ values, summary, onResume });
  latest.current = { values, summary, onResume };
  const baseline = useRef('');
  const done = useRef(false);
  const readyRef = useRef(false);
  const json = JSON.stringify(values);

  const write = useCallback(async () => {
    if (!uri || done.current || !readyRef.current) return;
    const { values: current, summary: text } = latest.current;
    if (JSON.stringify(current) === baseline.current) {
      await remove(uri);
      return;
    }
    try {
      const body: Stored<T> = { v: 1, savedAt: Date.now(), summary: text, values: current };
      if (isWeb) localStorage.setItem(uri, JSON.stringify(body));
      else await FileSystem.writeAsStringAsync(uri, JSON.stringify(body));
    } catch {
      // Gagal menyimpan tidak boleh mengganggu pengisian.
    }
  }, [uri]);

  useEffect(() => {
    if (!uri || !enabled) return;
    let alive = true;
    const start = () => {
      readyRef.current = true;
      setReady(true);
    };
    read<T>(uri).then((draft) => {
      if (!alive) return;
      baseline.current = JSON.stringify(latest.current.values);
      if (!draft) return start();
      // Wajib memilih dulu, supaya formulir kosong tidak menimpa draf sebelum diputuskan.
      Alert.alert(
        'Ada isian yang belum selesai',
        [draft.summary, ago(draft.savedAt)].filter(Boolean).join(' · '),
        [
          { text: 'Mulai baru', style: 'destructive', onPress: () => { remove(uri); start(); } },
          { text: 'Lanjutkan', onPress: () => { latest.current.onResume(draft.values); start(); } },
        ],
        { cancelable: false },
      );
    });
    return () => { alive = false; };
  }, [uri, enabled]);

  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(write, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [json, ready, write]);

  // Keluar dari layar sebelum jeda simpan habis: tulis sekarang.
  useEffect(() => () => { write(); }, [write]);

  /** Dipanggil setelah formulir berhasil dikirim. */
  return useCallback(async () => {
    done.current = true;
    if (uri) await remove(uri);
  }, [uri]);
}
