import type { LucideIcon } from 'lucide-react';
import {
  Home,
  HeartHandshake,
  Users,
  UserCheck,
  Inbox,
  Award,
  FileText,
  BookOpen,
  FileSpreadsheet,
  ClipboardCheck,
  Grid,
  Building2,
  Settings,
} from 'lucide-react';

export type NavGroupId = 'utama' | 'layanan' | 'data' | 'laporan';

export interface NavItemConfig {
  key: string;
  label: string;
  description?: string;
  icon: LucideIcon;
  iconBoxClass: string;
  group: NavGroupId;
  matchViews: string[];
  badgeSource?: 'rujukan' | 'pending';
}

export interface NavGroupConfig {
  id: NavGroupId;
  label: string;
  items: NavItemConfig[];
}

export type QuickInputId =
  | 'layanan-bk'
  | 'absensi'
  | 'kedisiplinan'
  | 'apresiasi'
  | 'kegiatan-jurnal';

export interface QuickInputItemConfig {
  id: QuickInputId;
  label: string;
  description: string;
  icon: LucideIcon;
  iconBoxClass: string;
}

export const SIDEBAR_PINNED_STORAGE_KEY = 'eling_bk_sidebar_pinned';

/**
 * Palet ikon warna-warni persis mengikuti tampilan ELING BK sebelum Part 1:
 * - Cyan (#00B4D8): Siswa
 * - Emerald (#00C875): Absensi, Apresiasi
 * - Mustard (#FFC224): Beranda, Dokumen BK, Jurnal BK
 * - Cobalt (#2D6BFF): Data Layanan
 * - Coral (#FF5C35): Kedisiplinan, Rekap
 * - Berry Pink (#FF3B9A): Evaluasi
 * - Netral (#ECEAE2): Menu Lainnya
 */
export const NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'utama',
    label: 'Utama',
    items: [
      {
        key: 'dashboard',
        label: 'Beranda',
        icon: Home,
        iconBoxClass: 'bg-[#FFC224] text-[#141418]',
        group: 'utama',
        matchViews: ['dashboard', 'peringatan'],
        badgeSource: 'pending',
      },
      {
        key: 'layanan-bk',
        label: 'Data Layanan',
        icon: HeartHandshake,
        iconBoxClass: 'bg-[#2D6BFF] text-white',
        group: 'utama',
        matchViews: [
          'layanan-bk',
          'layanan',
          'riwayat-layanan',
          'riwayat',
          'riwayat-konseling',
          'tambah-layanan',
          'input-konseling',
          'layanan-konseling',
          'konseling',
          'form-layanan',
          'home-visit',
          'homevisit',
        ],
      },
      {
        key: 'data-siswa',
        label: 'Siswa',
        icon: Users,
        iconBoxClass: 'bg-[#00B4D8] text-[#141418]',
        group: 'utama',
        matchViews: ['data-siswa', 'profil-siswa', 'profil'],
      },
    ],
  },
  {
    id: 'layanan',
    label: 'Layanan',
    items: [
      {
        key: 'absensi',
        label: 'Absensi',
        icon: UserCheck,
        iconBoxClass: 'bg-[#00C875] text-[#141418]',
        group: 'layanan',
        matchViews: ['absensi'],
      },
      {
        key: 'rujukan-piket',
        label: 'Kedisiplinan',
        icon: Inbox,
        iconBoxClass: 'bg-[#FF5C35] text-white',
        group: 'layanan',
        matchViews: [
          'rujukan-piket',
          'rujukan',
          'catat',
          'catat-pelanggaran',
          'catat-kasus',
          'arsip-pembinaan',
          'arsip-pelanggaran',
          'arsip-restitusi',
          'pelanggaran',
          'pembinaan-pendisiplinan',
          'pembinaan',
          'pendisiplinan',
        ],
        badgeSource: 'rujukan',
      },
      {
        key: 'apresiasi',
        label: 'Apresiasi',
        icon: Award,
        iconBoxClass: 'bg-[#00C875] text-[#141418]',
        group: 'layanan',
        matchViews: ['apresiasi', 'catat-apresiasi'],
      },
    ],
  },
  {
    id: 'data',
    label: 'Data',
    items: [
      {
        key: 'pusat-berkas',
        label: 'Dokumen BK',
        icon: FileText,
        iconBoxClass: 'bg-[#FFC224] text-[#141418]',
        group: 'data',
        matchViews: [
          'pusat-berkas',
          'dokumen-bk',
          'studio-pdf',
          'pdf-maker',
          'studio-pdf-maker',
          'panggilan-ortu',
          'panggilan-orang-tua',
          'panggilan',
          'surat-panggilan',
        ],
      },
    ],
  },
  {
    id: 'laporan',
    label: 'Laporan',
    items: [
      {
        key: 'jurnal-harian',
        label: 'Jurnal BK',
        icon: BookOpen,
        iconBoxClass: 'bg-[#FFC224] text-[#141418]',
        group: 'laporan',
        matchViews: ['jurnal-harian', 'jurnal'],
      },
      {
        key: 'laporan-rekap',
        label: 'Rekap',
        icon: FileSpreadsheet,
        iconBoxClass: 'bg-[#FF5C35] text-white',
        group: 'laporan',
        matchViews: ['laporan-rekap', 'laporan'],
      },
      {
        key: 'evaluasi-program',
        label: 'Evaluasi',
        icon: ClipboardCheck,
        iconBoxClass: 'bg-[#FF3B9A] text-white',
        group: 'laporan',
        matchViews: ['evaluasi-program', 'evaluasi-bk', 'evaluasi'],
      },
      {
        key: 'lainnya',
        label: 'Menu Lainnya',
        icon: Grid,
        iconBoxClass: 'bg-[#ECEAE2] text-[#141418]',
        group: 'laporan',
        matchViews: [
          'lainnya',
          'menu-lainnya',
          'prota',
          'program-tahunan',
          'asesmen-bk',
          'asesmen',
          'diagnosa-data',
          'google-sync',
          'backup-restore',
          'kelola-guru-piket',
          'guru-piket',
        ],
      },
    ],
  },
];

export const SUPER_ADMIN_NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'utama',
    label: 'Super Admin',
    items: [
      {
        key: 'persetujuan-sekolah',
        label: 'Kelola Sekolah',
        icon: Building2,
        iconBoxClass: 'bg-[#FFC224] text-[#141418]',
        group: 'utama',
        matchViews: ['persetujuan-sekolah', 'dashboard'],
      },
      {
        key: 'pengaturan',
        label: 'Pengaturan',
        icon: Settings,
        iconBoxClass: 'bg-[#ECEAE2] text-[#141418]',
        group: 'utama',
        matchViews: ['pengaturan'],
      },
    ],
  },
];

/** Menu HP: hanya berisi item yang TIDAK ada di kapsul bawah (Beranda, Siswa, +, Data Layanan, Menu). */
export const MOBILE_MENU_GROUPS: NavGroupConfig[] = NAV_GROUPS.filter(
  (group) => group.id !== 'utama'
);

/**
 * Daftar pilihan tombol Plus (+) khusus input cepat.
 * Home Visit tidak dicantumkan sendiri karena merupakan jenis di dalam Layanan BK.
 * Panggilan Orang Tua tidak dicantumkan karena dibuat dari Dokumen BK.
 */
export const QUICK_INPUT_ITEMS: QuickInputItemConfig[] = [
  {
    id: 'layanan-bk',
    label: 'Layanan BK',
    description: 'Konseling, klasikal, kelompok & Home Visit',
    icon: HeartHandshake,
    iconBoxClass: 'bg-[#2D6BFF] text-white',
  },
  {
    id: 'absensi',
    label: 'Absensi',
    description: 'Catat presensi kehadiran siswa hari ini',
    icon: UserCheck,
    iconBoxClass: 'bg-[#00C875] text-[#141418]',
  },
  {
    id: 'kedisiplinan',
    label: 'Kedisiplinan',
    description: 'Catat & tindak lanjut rujukan siswa',
    icon: Inbox,
    iconBoxClass: 'bg-[#FF5C35] text-white',
  },
  {
    id: 'apresiasi',
    label: 'Apresiasi',
    description: 'Prestasi & kredit positif siswa',
    icon: Award,
    iconBoxClass: 'bg-[#00C875] text-[#141418]',
  },
  {
    id: 'kegiatan-jurnal',
    label: 'Kegiatan Jurnal',
    description: 'Catat aktivitas harian guru BK',
    icon: BookOpen,
    iconBoxClass: 'bg-[#FFC224] text-[#141418]',
  },
];

export const isNavItemActive = (item: NavItemConfig, currentView: string): boolean => {
  return item.matchViews.includes(currentView);
};

export const isMobileMenuActive = (currentView: string): boolean => {
  if (currentView === 'pengaturan') return true;
  return MOBILE_MENU_GROUPS.some((group) =>
    group.items.some((item) => item.matchViews.includes(currentView))
  );
};

export const isBottomCapsuleTabActive = (
  tab: 'dashboard' | 'data-siswa' | 'layanan-bk',
  currentView: string
): boolean => {
  const utamaGroup = NAV_GROUPS.find((g) => g.id === 'utama');
  const item = utamaGroup?.items.find((i) => i.key === tab);
  if (!item) return currentView === tab;
  return item.matchViews.includes(currentView);
};
