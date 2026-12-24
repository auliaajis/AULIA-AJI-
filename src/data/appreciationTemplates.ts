export interface AppreciationOption {
  id: string;
  label: string;
  points: number;
  level?: 'Rutin' | 'Teladan' | 'Berprestasi' | 'Istimewa';
}

export interface AppreciationCategory {
  id: string;
  name: string;
  shortName: string;
  options: AppreciationOption[];
}

export const SHORT_CATEGORY_LABEL: Record<string, string> = {
  Akademik: 'Akademik',
  'Olahraga & Seni': 'Olahraga & Seni',
  Kedisiplinan: 'Kedisiplinan',
  Sosial: 'Sosial & Peduli',
  Keagamaan: 'Keagamaan',
  Kebersihan: 'Kebersihan',
  Kepemimpinan: 'Kepemimpinan',
  'Literasi & Digital': 'Literasi & Digital',
};

export function getCreditLevelLabel(points: number): 'Rutin' | 'Teladan' | 'Berprestasi' | 'Istimewa' {
  if (points >= 30) return 'Istimewa';
  if (points >= 20) return 'Berprestasi';
  if (points >= 15) return 'Teladan';
  return 'Rutin';
}

export function getCreditLevelBadgeClass(points: number): string {
  if (points >= 30) return 'bg-[#FFC224] text-[#141418]';
  if (points >= 20) return 'bg-[#2D6BFF] text-white';
  if (points >= 15) return 'bg-[#00C875] text-[#141418]';
  return 'bg-[#E7FBF0] text-[#05603A]';
}

/**
 * Menghitung poin pelanggaran bersih setelah dipotong kredit apresiasi positif.
 * Minimal 0 (kredit positif tidak membuat poin menjadi negatif).
 */
export function calculateNetViolationPoints(
  violationPoints: number,
  achievementPoints: number
): {
  rawViolation: number;
  rawAchievement: number;
  deducted: number;
  netPoints: number;
  surplusCredit: number;
} {
  const rawViolation = Math.max(0, Number(violationPoints) || 0);
  const rawAchievement = Math.max(0, Number(achievementPoints) || 0);
  const deducted = Math.min(rawViolation, rawAchievement);
  const netPoints = Math.max(0, rawViolation - rawAchievement);
  const surplusCredit = Math.max(0, rawAchievement - rawViolation);
  return { rawViolation, rawAchievement, deducted, netPoints, surplusCredit };
}

export const APPRECIATION_TEMPLATES: AppreciationCategory[] = [
  {
    id: 'Akademik',
    name: 'Prestasi Akademik',
    shortName: 'Akademik',
    options: [
      { id: 'ap_ak_nas', label: 'Juara lomba akademik / olimpiade (OSN) tingkat Nasional', points: 50, level: 'Istimewa' },
      { id: 'ap_ak_prov', label: 'Juara lomba akademik / olimpiade (OSN) tingkat Provinsi', points: 40, level: 'Istimewa' },
      { id: 'ap1', label: 'Menjuarai lomba akademis tingkat sekolah / Kabupaten / Kota', points: 30, level: 'Istimewa' },
      { id: 'ap5', label: 'Juara kelas (peringkat 1, 2, atau 3) tingkat paralel / kelas', points: 25, level: 'Berprestasi' },
      { id: 'ap_ak_kec', label: 'Mewakili sekolah dalam lomba akademik / cerdas cermat tingkat Kecamatan', points: 20, level: 'Berprestasi' },
      { id: 'ap2', label: 'Meraih nilai harian tertinggi, nilai sempurna (100), atau peningkatan nilai signifikan', points: 15, level: 'Teladan' },
      { id: 'ap3', label: 'Menjadi tutor sebaya membantu teman sekelas belajar secara berkala', points: 15, level: 'Teladan' },
      { id: 'ap_ak_6', label: 'Konsisten mengumpulkan tugas sekolah lengkap dan tepat waktu (1 bulan)', points: 10, level: 'Rutin' },
      { id: 'ap_ak_aktif', label: 'Aktif bertanya, berdiskusi, atau membantu presentasi kelas dengan baik', points: 5, level: 'Rutin' },
    ],
  },
  {
    id: 'Olahraga & Seni',
    name: 'Prestasi Olahraga & Seni (Bakat/Minat)',
    shortName: 'Olahraga & Seni',
    options: [
      { id: 'ap_os_nas', label: 'Juara kejuaraan olahraga / seni (O2SN/FLS2N/POPDA) tingkat Nasional', points: 50, level: 'Istimewa' },
      { id: 'ap_os_prov', label: 'Juara kejuaraan olahraga / seni (O2SN/FLS2N/POPDA) tingkat Provinsi', points: 40, level: 'Istimewa' },
      { id: 'ap6', label: 'Menjuarai kejuaraan olahraga resmi (O2SN, POPDA, klub daerah) mewakili sekolah', points: 30, level: 'Istimewa' },
      { id: 'ap7', label: 'Juara festival seni/budaya resmi (FLS2N, tari, lukis, menyanyi, musik) tingkat Kabupaten', points: 25, level: 'Berprestasi' },
      { id: 'ap_os_wakil', label: 'Menjadi perwakilan sekolah dalam lomba olahraga, seni, atau budaya resmi', points: 20, level: 'Berprestasi' },
      { id: 'ap8', label: 'Aktif berkontribusi dan berdedikasi tinggi dalam kepengurusan ekstrakurikuler', points: 15, level: 'Teladan' },
      { id: 'ap9', label: 'Menjadi petugas upacara bendera hari Senin atau hari besar nasional dengan sangat baik', points: 15, level: 'Teladan' },
      { id: 'ap_os_tampil', label: 'Tampil mengisi acara sekolah (pentas seni, HUT sekolah, perpisahan)', points: 10, level: 'Rutin' },
      { id: 'ap10', label: 'Menunjukkan sportivitas tinggi selama turnamen antar kelas (Classmeeting)', points: 10, level: 'Rutin' },
    ],
  },
  {
    id: 'Kedisiplinan',
    name: 'Kedisiplinan, Kerapihan & Ketertiban',
    shortName: 'Kedisiplinan',
    options: [
      { id: 'ap16', label: 'Kehadiran sempurna 100% (Tanpa Alpa/Sakit/Izin) selama satu semester penuh', points: 30, level: 'Istimewa' },
      { id: 'ap17', label: 'Menunjukkan komitmen perubahan perilaku yang sangat signifikan ke arah positif', points: 25, level: 'Berprestasi' },
      { id: 'ap_kd_restitusi', label: 'Menuntaskan kontrak restitusi / pembinaan tepat waktu tanpa pelanggaran ulang', points: 20, level: 'Berprestasi' },
      { id: 'ap18', label: 'Selalu berpakaian rapi, bersih, berambut sesuai aturan, dan lengkap sebulan penuh', points: 15, level: 'Teladan' },
      { id: 'ap19', label: 'Selalu hadir tepat waktu di sekolah (sebelum bel masuk) selama sebulan penuh', points: 15, level: 'Teladan' },
      { id: 'ap20', label: 'Menjadi pelopor kedisiplinan dan mematuhi tata tertib di kelas', points: 10, level: 'Rutin' },
      { id: 'ap_kd_lapor', label: 'Tertib menyerahkan surat izin resmi tepat waktu dan mengejar ketertinggalan tugas', points: 5, level: 'Rutin' },
    ],
  },
  {
    id: 'Sosial',
    name: 'Kepedulian Sosial & Karakter Mulia',
    shortName: 'Sosial & Peduli',
    options: [
      { id: 'ap11', label: 'Aksi kejujuran luar biasa (mengembalikan dompet/uang/barang berharga temuan)', points: 30, level: 'Istimewa' },
      { id: 'ap_so_cegah', label: 'Melaporkan atau mencegah tindakan perundungan (bullying) demi keamanan teman', points: 25, level: 'Berprestasi' },
      { id: 'ap12', label: 'Membantu melerai konflik, pertikaian, atau kesalahpahaman antar rekan (Mediator Sebaya)', points: 20, level: 'Berprestasi' },
      { id: 'ap13', label: 'Menolong teman yang sedang sakit, terluka, atau tertimpa musibah di sekolah', points: 15, level: 'Teladan' },
      { id: 'ap15', label: 'Aktif menginisiasi atau berpartisipasi dalam aksi bakti sosial / donasi sekolah', points: 15, level: 'Teladan' },
      { id: 'ap14', label: 'Secara sukarela membantu guru, staf, atau tamu sekolah dengan sangat sopan', points: 10, level: 'Rutin' },
      { id: 'ap_kebersihan', label: 'Secara sukarela membantu merapikan atau membersihkan fasilitas kelas/sekolah', points: 10, level: 'Rutin' },
      { id: 'ap_so_5s', label: 'Konsisten menerapkan budaya 5S (Senyum, Sapa, Salam, Sopan, Santun)', points: 5, level: 'Rutin' },
    ],
  },
  {
    id: 'Keagamaan',
    name: 'Penguatan Karakter Keagamaan',
    shortName: 'Keagamaan',
    options: [
      { id: 'ap_ag_kab', label: 'Juara lomba keagamaan (MTQ, khitobah, tahfidz, kaligrafi) tingkat Kabupaten/Provinsi', points: 35, level: 'Istimewa' },
      { id: 'ap22', label: 'Juara dalam lomba keagamaan (MTQ, khitobah, hafalan juz) mewakili sekolah', points: 25, level: 'Berprestasi' },
      { id: 'ap_ag_panitia', label: 'Aktif menjadi panitia / pengisi acara peringatan hari besar keagamaan di sekolah', points: 15, level: 'Teladan' },
      { id: 'ap21', label: 'Menjadi imam shalat berjamaah atau muadzin secara rutin di masjid sekolah', points: 15, level: 'Teladan' },
      { id: 'ap24', label: 'Menunjukkan sikap toleransi tinggi dan menghargai keberagaman di sekolah', points: 15, level: 'Teladan' },
      { id: 'ap23', label: 'Konsisten membantu menjaga kebersihan dan kesucian sarana ibadah sekolah', points: 10, level: 'Rutin' },
      { id: 'ap_ag_doa', label: 'Tertib memimpin doa bersama atau tadarus pagi di kelas', points: 5, level: 'Rutin' },
    ],
  },
  {
    id: 'Kebersihan',
    name: 'Kebersihan & Lingkungan Sekolah',
    shortName: 'Kebersihan',
    options: [
      { id: 'ap_kb_inov', label: 'Membuat inovasi / proyek daur ulang atau penghijauan yang diakui sekolah', points: 25, level: 'Berprestasi' },
      { id: 'ap_kb_2', label: 'Pelopor pemilahan sampah organik & anorganik serta pengelolaan bank sampah sekolah', points: 20, level: 'Berprestasi' },
      { id: 'ap_kb_4', label: 'Inisiator kegiatan kerja bakti atau penghijauan lingkungan sekolah', points: 20, level: 'Berprestasi' },
      { id: 'ap_kb_1', label: 'Secara sukarela membersihkan area kelas, taman, atau fasilitas umum sekolah', points: 15, level: 'Teladan' },
      { id: 'ap_kb_3', label: 'Konsisten melaksanakan piket kelas dengan sangat bersih dan tepat waktu', points: 10, level: 'Rutin' },
      { id: 'ap_kb_5', label: 'Menjaga kebersihan dan kerapian tempat wudhu / fasilitas sanitasi sekolah', points: 10, level: 'Rutin' },
      { id: 'ap_kb_hemat', label: 'Disiplin mematikan lampu/kipas/keran air setelah selesai dipakai di kelas', points: 5, level: 'Rutin' },
    ],
  },
  {
    id: 'Kepemimpinan',
    name: 'Kepemimpinan & Organisasi',
    shortName: 'Kepemimpinan',
    options: [
      { id: 'ap_kp_osis', label: 'Pengurus inti OSIS / MPK / Pramuka / PMR berkinerja sangat baik selama 1 periode', points: 30, level: 'Istimewa' },
      { id: 'ap_kp_ketua', label: 'Menjadi koordinator kegiatan besar sekolah (LDKS, MPLS, P5, Classmeeting)', points: 25, level: 'Berprestasi' },
      { id: 'ap_kp_kls', label: 'Menjalankan amanah Ketua / Wakil / Sekretaris / Bendahara kelas dengan baik', points: 15, level: 'Teladan' },
      { id: 'ap_kp_uks', label: 'Aktif bertugas di UKS / PMR / Kader Kesehatan Remaja sekolah', points: 15, level: 'Teladan' },
      { id: 'ap_kp_kump', label: 'Mengajak teman sekelas tertib saat guru belum hadir atau saat transisi pelajaran', points: 10, level: 'Rutin' },
    ],
  },
  {
    id: 'Literasi & Digital',
    name: 'Literasi, Karya & Etika Digital',
    shortName: 'Literasi & Digital',
    options: [
      { id: 'ap_ld_karya', label: 'Menerbitkan karya tulis / poster / video edukasi terbaik tingkat Kabupaten atau lebih', points: 30, level: 'Istimewa' },
      { id: 'ap_ld_duta', label: 'Menjadi Duta Literasi / tim mading / kontributor aktif konten positif sekolah', points: 20, level: 'Berprestasi' },
      { id: 'ap_ld_resensi', label: 'Menyelesaikan resensi buku / jurnal literasi secara konsisten tiap bulan', points: 15, level: 'Teladan' },
      { id: 'ap4', label: 'Menunjukkan kebiasaan membaca tinggi (literasi teraktif di perpustakaan)', points: 10, level: 'Rutin' },
      { id: 'ap_ld_etika', label: 'Menerapkan etika digital positif & bebas komentar negatif di grup kelas/media sosial', points: 10, level: 'Rutin' },
    ],
  },
];
