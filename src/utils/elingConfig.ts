import elingMaskotIbuImg from '../assets/images/eling_maskot_ibu.png';
import elingHeadIbuImg from '../assets/images/eling_head_ibu.png';
import elingMaskotNonHijabImg from '../assets/images/eling_maskot_nonhijab.png';
import elingHeadNonHijabImg from '../assets/images/eling_head_nonhijab.png';
import elingMaskotBapakImg from '../assets/images/eling_maskot_bapak.png';
import elingHeadBapakImg from '../assets/images/eling_head_bapak.png';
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
  headImage: string;
}

export const ELING_AVATAR_OPTIONS: ElingAvatarMeta[] = [
  {
    id: 'hijab',
    label: 'Ibu Berhijab',
    salutation: 'Bu',
    image: elingMaskotIbuImg,
    headImage: elingHeadIbuImg,
  },
  {
    id: 'nonhijab',
    label: 'Ibu Tanpa Hijab',
    salutation: 'Bu',
    image: elingMaskotNonHijabImg,
    headImage: elingHeadNonHijabImg,
  },
  {
    id: 'bapak',
    label: 'Bapak',
    salutation: 'Pak',
    image: elingMaskotBapakImg,
    headImage: elingHeadBapakImg,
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

const MALE_NAME_TOKENS = new Set([
  'pak', 'bapak', 'aji', 'agung', 'agus', 'ahmad', 'akbar', 'andi', 'andika', 'angga',
  'anton', 'arif', 'arya', 'bagas', 'bagus', 'bambang', 'bayu', 'bima', 'budi', 'candra',
  'dani', 'danu', 'darma', 'dedi', 'deni', 'didik', 'dimas', 'doni', 'eko', 'fajar',
  'farid', 'fauzi', 'ferry', 'galang', 'galih', 'guntur', 'hadi', 'hafiz', 'hanif', 'hari',
  'haris', 'hendra', 'hengky', 'heri', 'herman', 'ilham', 'imam', 'indra', 'iqbal', 'irfan',
  'irwan', 'jaka', 'joko', 'kurniawan', 'lukman', 'muhammad', 'moh', 'mohammad', 'mulya',
  'nanda', 'nugroho', 'panji', 'prasetio', 'prasetyo', 'putra', 'rahmat', 'raka', 'rama',
  'rendi', 'reza', 'ridho', 'ridwan', 'rifki', 'rio', 'rizal', 'rizki', 'rizky', 'robi',
  'rudy', 'rudi', 'ryan', 'sandi', 'sasongko', 'satria', 'setiawan', 'slamet', 'sugeng',
  'suharto', 'surya', 'susanto', 'syahrul', 'taufik', 'teguh', 'tri', 'wahyu', 'wibowo',
  'widodo', 'wijaya', 'wisnu', 'yanto', 'yoga', 'yudi', 'yusuf', 'zainal',
]);

const FEMALE_NAME_TOKENS = new Set([
  'bu', 'ibu', 'ani', 'anisa', 'ayu', 'bella', 'citra', 'dewi', 'dina', 'dini', 'eka',
  'endah', 'erni', 'fika', 'fitri', 'fitria', 'hana', 'indah', 'intan', 'kartika', 'lestari',
  'lina', 'lisa', 'maya', 'mega', 'melati', 'mita', 'nadia', 'nina', 'novi', 'nur', 'nurul',
  'putri', 'rahma', 'rani', 'ratna', 'rina', 'rini', 'rita', 'sari', 'sekar', 'siti', 'sri',
  'suci', 'tari', 'tika', 'titik', 'tuti', 'utami', 'vera', 'vina', 'wati', 'widya', 'wulan',
  'yuli', 'yuni', 'zahra',
]);

export const inferDefaultElingAvatar = (counselor?: Counselor | null): 'hijab' | 'bapak' => {
  if (!counselor) return 'hijab';
  const rawGender = String((counselor as any)?.gender || '').trim().toLowerCase();
  if (rawGender === 'l' || rawGender === 'laki-laki' || rawGender === 'male' || rawGender === 'pria') {
    return 'bapak';
  }
  if (rawGender === 'p' || rawGender === 'perempuan' || rawGender === 'female' || rawGender === 'wanita') {
    return 'hijab';
  }

  const nameClean = String(counselor.name || '')
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .trim();
  const tokens = nameClean.split(/\s+/).filter(Boolean);
  if (tokens.some((t) => t === 'pak' || t === 'bapak' || t === 'drs')) return 'bapak';
  if (tokens.some((t) => t === 'bu' || t === 'ibu' || t === 'dra')) return 'hijab';

  let maleHits = 0;
  let femaleHits = 0;
  tokens.forEach((t) => {
    if (MALE_NAME_TOKENS.has(t)) maleHits += 1;
    if (FEMALE_NAME_TOKENS.has(t)) femaleHits += 1;
  });
  if (maleHits > femaleHits) return 'bapak';
  return 'hijab';
};

export const loadElingPrefs = (counselor?: Counselor | null): ElingPreferences => {
  const inferredAvatar = inferDefaultElingAvatar(counselor);
  try {
    const raw = localStorage.getItem(getStorageKey(counselor));
    if (!raw) return { ...DEFAULT_ELING_PREFS, avatar: inferredAvatar };
    const parsed = JSON.parse(raw);
    const avatar: ElingAvatarChoice =
      parsed?.avatar === 'bapak'
        ? 'bapak'
        : parsed?.avatar === 'nonhijab'
          ? 'nonhijab'
          : parsed?.avatar === 'hijab'
            ? 'hijab'
            : inferredAvatar;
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
    return { ...DEFAULT_ELING_PREFS, avatar: inferredAvatar };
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

const getSeenAutoIdsKey = (counselor?: Counselor | null): string =>
  `eling_bk_seen_auto_ids_${getElingAccountKey(counselor)}`;

export const loadSeenElingAutoIds = (counselor?: Counselor | null): Set<string> => {
  try {
    const raw = localStorage.getItem(getSeenAutoIdsKey(counselor));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((x) => typeof x === 'string'));
  } catch {
    return new Set();
  }
};

export const markElingAutoIdsSeen = (
  counselor: Counselor | null | undefined,
  ids: string[]
): void => {
  if (!ids || ids.length === 0) return;
  try {
    const current = Array.from(loadSeenElingAutoIds(counselor));
    const merged = Array.from(new Set([...current, ...ids])).slice(-200);
    localStorage.setItem(getSeenAutoIdsKey(counselor), JSON.stringify(merged));
  } catch {}
};
