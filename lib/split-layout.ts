import { useWindowDimensions } from 'react-native';

/**
 * Tampilan dua panel untuk tablet (2026-12-20): daftar di kiri, detail di kanan. Aktif hanya saat layar cukup lebar (tablet lanskap);
 * di ponsel dan tablet potret yang sempit tetap satu kolom seperti biasa.
 */
export const SPLIT_MIN_WIDTH = 1000;
export const SPLIT_LIST_WIDTH = 400;

/** Rute daftar yang punya tampilan dua panel; layar ini tidak dibatasi lebar 820 px oleh bingkai staf saat mode dua panel aktif. */
export const SPLIT_LIST_ROUTE = /^\/staff\/(memos|spks|bookings)\/?$/;

export function useIsSplit(): boolean {
  const { width } = useWindowDimensions();
  return width >= SPLIT_MIN_WIDTH;
}
