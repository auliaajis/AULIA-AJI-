import elingHijabImg from '../assets/images/eling_3d_hijab.png';
import elingNonHijabImg from '../assets/images/eling_3d_nonhijab.png';
import elingBapakImg from '../assets/images/eling_3d_bapak.png';
import type { Counselor } from '../types';

export type ElingAvatarChoice = 'hijab' | 'nonhijab' | 'bapak';
export type ElingVisibility = 'always' | 'dashboard' | 'hidden';
export type ElingSidePosition = 'left' | 'right';

export interface ElingPreferences {
  avatar: ElingAvatarChoice;
  visibility: ElingVisibility;
  side: ElingSidePosition;
  /** Optional clamped horizontal offset fraction (0 = far left, 1 = far right). */
  xRatio: number | null;
  /** Persisted quick hide/show toggle from the small eye-slash button beside Eling. */
  isQuickHidden: boolean;
}

export interface ElingAvatarMeta {
  id: ElingAvatarChoice;
  label: string;
  salutation: 'Bu' | 'Pak';
  image: string;
}

export const ELING_AVATAR_OPTIONS: ElingAvatarMeta[] = [
  {
    id: 'hijab',
    label: 'Ibu Berhijab',
    salutation: 'Bu',
    image: elingHijabImg,
  },
  {
    id: 'nonhijab',
    label: 'Ibu Tanpa Hijab',
    salutation: 'Bu',
    image: elingNonHijabImg,
  },
  {
    id: 'bapak',
    label: 'Bapak',
    salutation: 'Pak',
    image: elingBapakImg,
  },
];

export const ELING_VISIBILITY_OPTIONS: { id: ElingVisibility; label: string }[] = [
  { id: 'always', label: 'Tampil Selalu' },
  { id: 'dashboard', label: 'Hanya Beranda' },
  { id: 'hidden', label: 'Sembunyi' },
];

export const ELING_DAILY_ENCOURAGEMENTS: string[] = [
  'Semua tugas hari ini sudah beres! Terima kasih sudah membersamai siswa dengan sabar dan hangat.',
  'Luar biasa, tidak ada pengingat tertunda hari ini. Ambil jeda sebentar dan nikmati teh hangat.',
  'Hebat sekali! Kehadiran Anda yang tenang adalah ruang aman terbaik bagi anak-anak di sekolah.',
  'Semua rapi dan terpantau hari ini. Semoga langkah baik Anda dibalas energi positif sepanjang hari.',
  'Tidak ada rujukan atau absensi tertunda. Tetap semangat menebar empati dan senyum di sekolah!',
  'Kerja yang luar biasa! Satu percakapan hangat dari Anda bisa mengubah hari seorang siswa.',
  'Hari ini terasa lega karena semua catatan beres. Jangan lupa jaga kesehatan dan waktu istirahat Anda.',
];

export const ELING_PREFS_UPDATED_EVENT = 'eling_prefs_updated';

export const getElingAccountKey = (counselor?: Counselor | null): string => {
  const raw =
    counselor?.uid ||
    counselor?.id ||
    counselor?.email ||
    counselor?.username ||
    'default';
  return String(raw).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
};

const getStorageKey = (counselor?: Counselor | null): string =>
  `eling_bk_mascot_prefs_${getElingAccountKey(counselor)}`;

export const DEFAULT_ELING_PREFS: ElingPreferences = {
  avatar: 'hijab',
  visibility: 'always',
  side: 'left',
  xRatio: null,
  isQuickHidden: false,
};

export const loadElingPrefs = (counselor?: Counselor | null): ElingPreferences => {
  try {
    const raw = localStorage.getItem(getStorageKey(counselor));
    if (!raw) return { ...DEFAULT_ELING_PREFS };
    const parsed = JSON.parse(raw);
    const avatar: ElingAvatarChoice =
      parsed?.avatar === 'hijab' ||
      parsed?.avatar === 'nonhijab' ||
      parsed?.avatar === 'bapak'
        ? parsed.avatar
        : 'hijab';
    const visibility: ElingVisibility =
      parsed?.visibility === 'always' ||
      parsed?.visibility === 'dashboard' ||
      parsed?.visibility === 'hidden'
        ? parsed.visibility
        : 'always';
    const side: ElingSidePosition = parsed?.side === 'right' ? 'right' : 'left';
    const xRatio =
      typeof parsed?.xRatio === 'number' && !Number.isNaN(parsed.xRatio)
        ? Math.min(1, Math.max(0, parsed.xRatio))
        : null;
    const isQuickHidden = Boolean(parsed?.isQuickHidden);
    return { avatar, visibility, side, xRatio, isQuickHidden };
  } catch {
    return { ...DEFAULT_ELING_PREFS };
  }
};

export const saveElingPrefs = (
  counselor: Counselor | null | undefined,
  partial: Partial<ElingPreferences>
): ElingPreferences => {
  const current = loadElingPrefs(counselor);
  const next: ElingPreferences = { ...current, ...partial };
  try {
    localStorage.setItem(getStorageKey(counselor), JSON.stringify(next));
    window.dispatchEvent(
      new CustomEvent(ELING_PREFS_UPDATED_EVENT, {
        detail: { accountKey: getElingAccountKey(counselor), prefs: next },
      })
    );
  } catch {}
  return next;
};

export const getElingAvatarMeta = (choice: ElingAvatarChoice): ElingAvatarMeta => {
  return (
    ELING_AVATAR_OPTIONS.find((opt) => opt.id === choice) || ELING_AVATAR_OPTIONS[0]
  );
};

export const getTeacherFirstName = (counselor?: Counselor | null): string => {
  const cleaned = String(counselor?.name || 'Guru BK')
    .replace(/,\s*(S\.?Pd|M\.?Pd|S\.?Psi|S\.?Ag|S\.?Kom|M\.?Si).*$/i, '')
    .trim();
  const first = cleaned.split(/\s+/).filter(Boolean)[0] || 'Guru BK';
  return first;
};

export const getTeacherPoliteCall = (
  avatar: ElingAvatarChoice,
  counselor?: Counselor | null
): string => {
  const meta = getElingAvatarMeta(avatar);
  const firstName = getTeacherFirstName(counselor);
  return `${meta.salutation} ${firstName}`;
};

export const getElingTimeGreeting = (date: Date): string => {
  const h = date.getHours();
  if (h < 11) return 'Selamat pagi';
  if (h < 15) return 'Selamat siang';
  if (h < 18) return 'Selamat sore';
  return 'Selamat malam';
};

export const getDailyEncouragement = (date: Date): string => {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - start.getTime();
  const dayOfYear = Math.floor(diff / 86400000);
  return ELING_DAILY_ENCOURAGEMENTS[Math.abs(dayOfYear) % ELING_DAILY_ENCOURAGEMENTS.length];
};
