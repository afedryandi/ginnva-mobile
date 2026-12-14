import { Alert, Platform, type AlertButton } from 'react-native';

/**
 * Di versi web (pratinjau di browser), Alert.alert bawaan React Native tidak melakukan apa-apa, sehingga semua pop-up konfirmasi (Keluar, Hapus, dan
 * lainnya) seolah tidak bisa diketuk. Pengganti ini memakai dialog browser: satu tombol = pemberitahuan, dua tombol atau lebih = konfirmasi (OK menjalankan
 * tombol aksi, Batal menjalankan tombol batal). Aplikasi di HP tidak terpengaruh.
 */
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
    const text = [title, message].filter(Boolean).join('\n\n');

    if (!buttons || buttons.length <= 1) {
      window.alert(text);
      buttons?.[0]?.onPress?.();

      return;
    }

    const cancel = buttons.find((button) => button.style === 'cancel');
    // Tombol aksi utama biasanya yang terakhir (mis. [Buang, Lanjutkan]), jadi OK menjalankan yang terakhir bukan yang pertama.
    const actions = buttons.filter((button) => button !== cancel);
    const action = actions[actions.length - 1] ?? buttons[0];

    if (window.confirm(text)) {
      action.onPress?.();
    } else {
      // Tanpa tombol batal (mis. [Buang, Lanjutkan]), Batal menjalankan tombol pertama supaya layar tidak menggantung menunggu pilihan.
      (cancel ?? buttons.find((button) => button !== action))?.onPress?.();
    }
  };
}
