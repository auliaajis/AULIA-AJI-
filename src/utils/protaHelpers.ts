import {
  CounselingService,
  ProgramEvaluation,
  ProtaBidang,
  ProtaDinamisData,
  ProtaKetercapaianNarrative,
  ProtaLayananItem,
  ProtaNeedAssessmentResult,
  ProtaNeedBidangItem,
  ProtaNeedInstrument,
  ProtaNextYearCarryOverItem,
  ProtaUnexecutedReasonEntry,
  ProtaUnexecutedReasonOption,
} from '../types';

export const PROTA_INSTRUMENT_OPTIONS: {
  id: ProtaNeedInstrument;
  label: string;
  desc: string;
  defaultPlatform: string;
  defaultBidang: ProtaBidang;
}[] = [
  {
    id: 'AKPD',
    label: 'AKPD',
    desc: 'Angket Kebutuhan Peserta Didik',
    defaultPlatform: 'Google Form',
    defaultBidang: 'Pribadi',
  },
  {
    id: 'DCM',
    label: 'DCM',
    desc: 'Daftar Cek Masalah',
    defaultPlatform: 'Google Form',
    defaultBidang: 'Pribadi',
  },
  {
    id: 'Sosiometri',
    label: 'Sosiometri',
    desc: 'Pemetaan relasi & dinamika teman sebaya',
    defaultPlatform: 'Google Form / Excel',
    defaultBidang: 'Sosial',
  },
  {
    id: 'ATP',
    label: 'ATP',
    desc: 'Alur Tujuan Pembelajaran / Asesmen Awal',
    defaultPlatform: 'Dokumen Sekolah',
    defaultBidang: 'Belajar',
  },
  {
    id: 'Gaya Belajar',
    label: 'Gaya Belajar',
    desc: 'Profil VAK / preferensi belajar siswa',
    defaultPlatform: 'Google Form / Quizizz',
    defaultBidang: 'Belajar',
  },
  {
    id: 'Minat Karier',
    label: 'Minat Karier',
    desc: 'Arah studi lanjut SMA/SMK & minat bakat',
    defaultPlatform: 'Google Form',
    defaultBidang: 'Karir',
  },
  {
    id: 'Data Absensi & Pelanggaran',
    label: 'Data Absensi & Pelanggaran',
    desc: 'Rekap kehadiran & kedisiplinan siswa',
    defaultPlatform: 'Rekap Internal SIKAP-BK',
    defaultBidang: 'Pribadi',
  },
  {
    id: 'Observasi & Wawancara',
    label: 'Observasi & Wawancara',
    desc: 'Catatan guru BK & masukan wali kelas',
    defaultPlatform: 'Catatan Lapangan / Excel',
    defaultBidang: 'Sosial',
  },
];

export const PROTA_MONTHS = [
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
] as const;

export const PROTA_BIDANG_OPTIONS: ProtaBidang[] = ['Pribadi', 'Sosial', 'Belajar', 'Karir'];

export const PROTA_JENIS_LAYANAN_OPTIONS = [
  'Bimbingan Klasikal',
  'Bimbingan Kelompok',
  'Layanan Informasi',
  'Layanan Penguasaan Konten',
  'Konseling Kelompok',
  'Konseling Perorangan (Individual)',
  'Layanan Mediasi',
  'Layanan Konsultasi',
  'Perencanaan Karir & Studi Lanjut',
  'Kolaborasi Guru & Wali Kelas',
  'Kunjungan Rumah (Home Visit)',
];

export const PROTA_PLATFORM_PRESETS = [
  'Google Form',
  'Quizizz',
  'Microsoft Forms',
  'Excel / Spreadsheet',
  'Aplikasi Asesmen Lain',
  'Rekap Internal SIKAP-BK',
  'Catatan Lapangan',
];

export const PROTA_TARGET_KELAS_PRESETS = ['Semua Kelas'];

export function buildProtaTargetKelasPresets(classLabels: string[] = []): string[] {
  const clean = Array.from(
    new Set(
      (classLabels || [])
        .map((c) => String(c || '').replace(/^kelas\s+/i, '').trim().toUpperCase())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));

  if (clean.length === 0) return ['Semua Kelas'];

  const byGrade = new Map<string, string[]>();
  clean.forEach((cls) => {
    const m = cls.match(/^(\d+)/);
    const grade = m ? m[1] : '';
    if (!grade) return;
    const arr = byGrade.get(grade) || [];
    arr.push(cls);
    byGrade.set(grade, arr);
  });

  const gradePresets: string[] = [];
  Array.from(byGrade.keys())
    .sort((a, b) => Number(a) - Number(b))
    .forEach((g) => {
      const items = byGrade.get(g) || [];
      if (items.length === 1) {
        gradePresets.push(`Kelas ${items[0]}`);
      } else if (items.length > 1) {
        gradePresets.push(`Kelas ${g} (${items[0]}-${items[items.length - 1]})`);
      }
    });

  return Array.from(new Set(['Semua Kelas', ...gradePresets, ...clean]));
}

export function buildProtaDinamisDocId(schoolId: string, tahunAjaran: string): string {
  const safeSchool = String(schoolId || 'sch_20320262').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeTa = String(tahunAjaran || '2026/2027').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `prota-dinamis-${safeSchool}-${safeTa}`;
}

export function formatRencanaBulan(months: string[]): string {
  const cleaned = Array.from(new Set((months || []).map((m) => String(m || '').trim()).filter(Boolean)));
  if (cleaned.length === 0) return 'Belum ditentukan';
  if (cleaned.length === 1) return cleaned[0];
  if (cleaned.length === 2) return `${cleaned[0]} & ${cleaned[1]}`;
  return `${cleaned.slice(0, -1).join(', ')} & ${cleaned[cleaned.length - 1]}`;
}

export const PROTA_BIDANG_META: {
  bidang: ProtaBidang;
  key: 'kebutuhanPribadi' | 'kebutuhanSosial' | 'kebutuhanBelajar' | 'kebutuhanKarir';
  label: string;
  placeholder: string;
  exampleHint: string;
}[] = [
  {
    bidang: 'Pribadi',
    key: 'kebutuhanPribadi',
    label: 'BIDANG PRIBADI',
    placeholder: 'Contoh: Kecemasan, kurang percaya diri',
    exampleHint: 'Emosi, percaya diri, kedisiplinan, kontrol diri',
  },
  {
    bidang: 'Sosial',
    key: 'kebutuhanSosial',
    label: 'BIDANG SOSIAL',
    placeholder: 'Contoh: Konflik teman, bullying',
    exampleHint: 'Relasi teman sebaya, komunikasi, perundungan',
  },
  {
    bidang: 'Belajar',
    key: 'kebutuhanBelajar',
    label: 'BIDANG BELAJAR',
    placeholder: 'Contoh: Malas belajar, sulit konsentrasi',
    exampleHint: 'Motivasi, manajemen waktu, persiapan ujian',
  },
  {
    bidang: 'Karir',
    key: 'kebutuhanKarir',
    label: 'BIDANG KARIR',
    placeholder: 'Contoh: Bingung pilih jurusan / studi lanjut',
    exampleHint: 'SMA/SMK, minat bakat, rencana masa depan',
  },
];

export function createEmptyBidangItem(prefix = 'kb'): ProtaNeedBidangItem {
  return {
    id: `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
    kebutuhan: '',
    persentase: 0,
  };
}

export function normalizeNeedAssessment(raw: any): ProtaNeedAssessmentResult {
  const hasNewStructure =
    Array.isArray(raw?.kebutuhanPribadi) ||
    Array.isArray(raw?.kebutuhanSosial) ||
    Array.isArray(raw?.kebutuhanBelajar) ||
    Array.isArray(raw?.kebutuhanKarir);

  const mapArr = (arr: any, prefix: string): ProtaNeedBidangItem[] => {
    if (!Array.isArray(arr) || arr.length === 0) return [createEmptyBidangItem(prefix)];
    return arr.slice(0, 5).map((item: any, idx: number) => ({
      id: item?.id || `${prefix}-${idx}-${Math.floor(Math.random() * 10000)}`,
      kebutuhan: String(item?.kebutuhan ?? item?.label ?? '').trim(),
      persentase: Math.max(0, Math.min(100, Number(item?.persentase ?? item?.percentage ?? 0) || 0)),
    }));
  };

  if (hasNewStructure) {
    return {
      ...raw,
      kebutuhanPribadi: mapArr(raw?.kebutuhanPribadi, 'pribadi'),
      kebutuhanSosial: mapArr(raw?.kebutuhanSosial, 'sosial'),
      kebutuhanBelajar: mapArr(raw?.kebutuhanBelajar, 'belajar'),
      kebutuhanKarir: mapArr(raw?.kebutuhanKarir, 'karir'),
    };
  }

  // Backward compatibility: migrate legacy single-bidang data without deleting it
  const legacyNeeds: ProtaNeedBidangItem[] = Array.isArray(raw?.topNeeds)
    ? raw.topNeeds
        .filter((n: any) => String(n?.label || n?.kebutuhan || '').trim().length > 0)
        .slice(0, 5)
        .map((n: any, idx: number) => ({
          id: n?.id || `legacy-${idx}-${Math.floor(Math.random() * 10000)}`,
          kebutuhan: String(n?.label ?? n?.kebutuhan ?? '').trim(),
          persentase: Math.max(0, Math.min(100, Number(n?.percentage ?? n?.persentase ?? 0) || 0)),
        }))
    : [];
  const legacyBidang: ProtaBidang =
    raw?.dominantBidang === 'Sosial' || raw?.dominantBidang === 'Belajar' || raw?.dominantBidang === 'Karir'
      ? raw.dominantBidang
      : 'Pribadi';

  return {
    ...raw,
    kebutuhanPribadi: legacyBidang === 'Pribadi' && legacyNeeds.length > 0 ? legacyNeeds : [createEmptyBidangItem('pribadi')],
    kebutuhanSosial: legacyBidang === 'Sosial' && legacyNeeds.length > 0 ? legacyNeeds : [createEmptyBidangItem('sosial')],
    kebutuhanBelajar: legacyBidang === 'Belajar' && legacyNeeds.length > 0 ? legacyNeeds : [createEmptyBidangItem('belajar')],
    kebutuhanKarir: legacyBidang === 'Karir' && legacyNeeds.length > 0 ? legacyNeeds : [createEmptyBidangItem('karir')],
    isLegacySingleBidang: legacyNeeds.length > 0,
  };
}

export function getAssessmentValidNeedsCountByBidang(
  assessments: ProtaNeedAssessmentResult[]
): Record<ProtaBidang, number> {
  const counts: Record<ProtaBidang, number> = { Pribadi: 0, Sosial: 0, Belajar: 0, Karir: 0 };
  (assessments || []).forEach((raw) => {
    const na = normalizeNeedAssessment(raw);
    PROTA_BIDANG_META.forEach((meta) => {
      const valid = (na[meta.key] || []).filter(
        (item) => item.kebutuhan.trim().length > 0 && item.persentase >= 1 && item.persentase <= 100
      );
      counts[meta.bidang] += valid.length;
    });
  });
  return counts;
}

export function createEmptyNeedAssessment(instrument: ProtaNeedInstrument): ProtaNeedAssessmentResult {
  const meta = PROTA_INSTRUMENT_OPTIONS.find((o) => o.id === instrument);
  return {
    id: `na-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    instrument,
    name: meta ? `${meta.label} — ${meta.desc}` : instrument,
    platform: meta?.defaultPlatform || 'Google Form',
    targetClasses: 'Semua Kelas',
    respondentCount: 0,
    kebutuhanPribadi: [createEmptyBidangItem('pribadi')],
    kebutuhanSosial: [createEmptyBidangItem('sosial')],
    kebutuhanBelajar: [createEmptyBidangItem('belajar')],
    kebutuhanKarir: [createEmptyBidangItem('karir')],
    resultLink: '',
    updatedAt: new Date().toISOString(),
  };
}

export function buildEmptyProtaDinamisData(tahunAjaran: string): ProtaDinamisData {
  return {
    tahunAjaran,
    selectedInstruments: [],
    needAssessments: [],
    layananItems: [],
    updatedAt: new Date().toISOString(),
  };
}

const STOP_WORDS = new Set([
  'dan', 'atau', 'yang', 'untuk', 'pada', 'dengan', 'dalam', 'dari', 'ke', 'di',
  'siswa', 'kelas', 'layanan', 'bimbingan', 'program', 'peningkatan', 'penguatan',
  'peserta', 'didik', 'sekolah', 'secara', 'lebih', 'baik', 'tentang', 'cara',
  'agar', 'bisa', 'dapat', 'terkait', 'kegiatan', 'sesi', 'materi',
]);

function extractKeywords(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
}

function normalizeBidangText(text: string): string {
  const t = String(text || '').toLowerCase();
  if (t.includes('karier') || t.includes('karir') || t.includes('studi lanjut')) return 'karir';
  if (t.includes('belajar') || t.includes('akademik') || t.includes('ujian') || t.includes('literasi')) return 'belajar';
  if (t.includes('sosial') || t.includes('teman') || t.includes('bully') || t.includes('perundung') || t.includes('konflik')) return 'sosial';
  if (t.includes('pribadi') || t.includes('emosi') || t.includes('cemas') || t.includes('percaya diri') || t.includes('disiplin')) return 'pribadi';
  return '';
}

function doesServiceMatchClassTarget(service: CounselingService, targetClasses: string): boolean {
  const target = String(targetClasses || '').toLowerCase().trim();
  if (!target || target.includes('semua') || target.includes('seluruh')) return true;

  const gradeMatches = target.match(/\b[789]\b/g) || [];
  const exactClassMatches = target.match(/\b[789][a-g]\b/gi) || [];

  const serviceClassTokens: string[] = [];
  if (Array.isArray(service.students)) {
    service.students.forEach((st) => {
      if (st?.class) serviceClassTokens.push(String(st.class).toLowerCase().replace(/\s+/g, ''));
    });
  }
  if ((service as any).className) {
    serviceClassTokens.push(String((service as any).className).toLowerCase().replace(/\s+/g, ''));
  }
  if ((service as any).targetClass) {
    serviceClassTokens.push(String((service as any).targetClass).toLowerCase().replace(/\s+/g, ''));
  }
  if (service.description) {
    const descClasses = String(service.description).toLowerCase().match(/\b[789][a-g]?\b/g) || [];
    serviceClassTokens.push(...descClasses);
  }

  // If service has no explicit class tag, don't falsely block a keyword match
  if (serviceClassTokens.length === 0) return true;

  if (exactClassMatches.length > 0) {
    const wanted = exactClassMatches.map((c) => c.toLowerCase());
    if (serviceClassTokens.some((tok) => wanted.some((w) => tok.includes(w)))) return true;
  }

  if (gradeMatches.length > 0) {
    if (serviceClassTokens.some((tok) => gradeMatches.some((g) => tok.startsWith(g)))) return true;
  }

  return exactClassMatches.length === 0 && gradeMatches.length === 0;
}

export interface ProtaExecutionMatch {
  count: number;
  lastDate: string | null;
  lastMonthLabel: string | null;
  matchedServices: {
    id: string;
    date: string;
    title: string;
    serviceType: string;
  }[];
  shiftedFromPlan: boolean;
}

const MONTH_ID_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export function formatShortRealisasiDate(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const clean = String(dateStr).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return dateStr;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!y || !m || !d || m < 1 || m > 12) return dateStr;
  return `${d} ${MONTH_ID_NAMES[m - 1].slice(0, 3)} ${y}`;
}

export function getMonthNameFromDate(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const clean = String(dateStr).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length < 2) return null;
  const m = Number(parts[1]);
  if (!m || m < 1 || m > 12) return null;
  return MONTH_ID_NAMES[m - 1];
}

/**
 * Mencocokkan layanan rencana Prota dengan data Layanan BK riil yang sudah diinput guru.
 * Status otomatis dihitung dari layanan yang benar-benar diberikan (bukan centang manual).
 * Fleksibel terhadap pergeseran bulan (tetap sah & terlaksana tanpa peringatan error).
 */
export function matchProtaItemWithServices(
  item: ProtaLayananItem,
  services: CounselingService[]
): ProtaExecutionMatch {
  const activeServices = (services || []).filter(
    (s) => s && (s as any).isDeleted !== true && s.status !== 'Dibatalkan'
  );

  const itemKeywords = extractKeywords(`${item.judul} ${item.dasarNeedAsesmen}`);
  const itemBidangNorm = normalizeBidangText(item.bidang);
  const matched: { id: string; date: string; title: string; serviceType: string }[] = [];

  for (const srv of activeServices) {
    // 1. Explicit link by protaItemId (when launched from "+ Catat Layanan Ini" button)
    const explicitProtaId = String((srv as any).protaItemId || '').trim();
    const isExplicitMatch = Boolean(explicitProtaId && explicitProtaId === item.id);

    let isKeywordMatch = false;
    if (!isExplicitMatch && itemKeywords.length > 0) {
      const srvText = [
        srv.problem,
        srv.description,
        srv.output,
        srv.followUp,
        (srv as any).topic,
        (srv as any).title,
        srv.serviceType,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      let hitCount = 0;
      for (const kw of itemKeywords) {
        if (srvText.includes(kw)) hitCount += 1;
      }

      const srvBidangNorm = normalizeBidangText(`${(srv as any).bidang || ''} ${srv.problem || ''} ${srv.serviceType || ''}`);
      const sameBidang = Boolean(itemBidangNorm && srvBidangNorm && itemBidangNorm === srvBidangNorm);
      const classOk = doesServiceMatchClassTarget(srv, item.kelasSasaran);

      // Strong match: >=2 shared keywords (or 1 keyword + same bidang), and compatible class target
      const titleLower = String(item.judul || '').toLowerCase().trim();
      const exactTitleHit = titleLower.length >= 6 && srvText.includes(titleLower);
      if (exactTitleHit || (hitCount >= 2 && classOk) || (hitCount >= 1 && itemKeywords.length <= 2 && sameBidang && classOk)) {
        isKeywordMatch = true;
      }
    }

    if (isExplicitMatch || isKeywordMatch) {
      matched.push({
        id: srv.id,
        date: String(srv.date || '').slice(0, 10),
        title: String(srv.problem || (srv as any).topic || srv.serviceType || item.judul),
        serviceType: String(srv.serviceType || item.jenisLayanan),
      });
    }
  }

  matched.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const lastDate = matched.length > 0 ? matched[0].date : null;
  const lastMonthLabel = getMonthNameFromDate(lastDate);

  const plannedMonths = (item.rencanaBulan || []).map((m) => String(m || '').toLowerCase());
  const shiftedFromPlan = Boolean(
    lastMonthLabel &&
      plannedMonths.length > 0 &&
      !plannedMonths.includes(lastMonthLabel.toLowerCase())
  );

  return {
    count: matched.length,
    lastDate,
    lastMonthLabel,
    matchedServices: matched,
    shiftedFromPlan,
  };
}

/**
 * Fallback lokal untuk men-generate daftar layanan Prota dari hasil Need Asesmen
 * apabila server AI tidak tersedia atau offline.
 */
export function buildFallbackProtaServices(assessments: ProtaNeedAssessmentResult[]): ProtaLayananItem[] {
  const results: ProtaLayananItem[] = [];
  const defaultMonthsCycle: Record<ProtaBidang, string[]> = {
    Pribadi: ['Agustus', 'Januari'],
    Sosial: ['September', 'Februari'],
    Belajar: ['Oktober', 'Maret'],
    Karir: ['November', 'April'],
  };
  let idx = 0;

  (assessments || []).forEach((raw) => {
    const na = normalizeNeedAssessment(raw);
    PROTA_BIDANG_META.forEach((meta) => {
      const validNeeds = (na[meta.key] || [])
        .filter((n) => n.kebutuhan.trim().length > 0 && n.persentase >= 1 && n.persentase <= 100)
        .slice(0, 5);

      validNeeds.forEach((need, needIdx) => {
        const label = need.kebutuhan.trim();
        const pct = Math.max(1, Math.min(100, Math.round(need.persentase)));
        const lower = label.toLowerCase();
        const bidang: ProtaBidang = meta.bidang;

        let jenis = 'Bimbingan Klasikal';
        let judul = `Penguatan ${label}`;

        if (bidang === 'Pribadi') {
          if (lower.includes('cemas') || lower.includes('stres') || lower.includes('emosi') || lower.includes('takut')) {
            judul = `Manajemen ${label}`;
            jenis = pct >= 55 ? 'Bimbingan Klasikal' : 'Konseling Kelompok';
          } else if (lower.includes('bolos') || lower.includes('alpa') || lower.includes('terlambat') || lower.includes('disiplin')) {
            judul = `Pembinaan Kedisiplinan: ${label}`;
            jenis = 'Layanan Informasi';
          } else {
            judul = `Pengembangan Diri: Mengatasi ${label}`;
            jenis = pct >= 50 ? 'Bimbingan Klasikal' : 'Bimbingan Kelompok';
          }
        } else if (bidang === 'Sosial') {
          judul = `Edukasi & Penguatan Relasi: ${label}`;
          jenis = pct >= 50 ? 'Bimbingan Klasikal' : 'Bimbingan Kelompok';
        } else if (bidang === 'Belajar') {
          judul = `Strategi Belajar: Mengatasi ${label}`;
          jenis = 'Bimbingan Klasikal';
        } else if (bidang === 'Karir') {
          judul = `Eksplorasi & Perencanaan ${label}`;
          jenis = 'Perencanaan Karir & Studi Lanjut';
        }

        const baseMonths = defaultMonthsCycle[bidang];
        const months =
          pct >= 60
            ? [baseMonths[0], baseMonths[1]]
            : [baseMonths[needIdx % baseMonths.length]];
        idx += 1;

        results.push({
          id: `prota-srv-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
          judul,
          bidang,
          jenisLayanan: jenis,
          kelasSasaran: na.targetClasses || 'Semua Kelas',
          dasarNeedAsesmen: `${na.instrument} Bidang ${bidang} - ${label} ${pct}%`,
          rencanaBulan: Array.from(new Set(months)),
          sourceInstrument: na.instrument,
          sourceNeedLabel: label,
          sourcePercentage: pct,
          createdByAi: true,
        });
      });
    });
  });

  return results;
}

export const PROTA_UNEXECUTED_REASONS: ProtaUnexecutedReasonOption[] = [
  'Kondisi lapangan berubah / ada kasus lebih mendesak',
  'Waktu tidak cukup',
  'Kelas/siswa tidak tersedia',
  'Sudah tertangani lewat layanan lain',
  'Lainnya',
];

export function getNextTahunAjaran(tahunAjaran: string): string {
  const m = String(tahunAjaran || '').match(/(\d{4})\s*\/\s*(\d{4})/);
  if (!m) return '2027/2028';
  const y1 = Number(m[1]) + 1;
  const y2 = Number(m[2]) + 1;
  return `${y1}/${y2}`;
}

export function parseNeedPercentage(item: ProtaLayananItem): number {
  if (typeof item.sourcePercentage === 'number' && !Number.isNaN(item.sourcePercentage) && item.sourcePercentage > 0) {
    return Math.max(0, Math.min(100, Math.round(item.sourcePercentage)));
  }
  const m = String(item.dasarNeedAsesmen || '').match(/(\d{1,3})\s*%/);
  if (m) return Math.max(0, Math.min(100, Number(m[1])));
  return 0;
}

export type ProtaEffectivenessCategory = 'efektif' | 'cukup' | 'kurang' | 'belum-dievaluasi';

export interface ProtaKetercapaianRow {
  item: ProtaLayananItem;
  needPercentage: number;
  isExecuted: boolean;
  executionCount: number;
  lastDate: string | null;
  lastMonthLabel: string | null;
  shiftedFromPlan: boolean;
  matchedServiceIds: string[];
  evalCount: number;
  evalScore100: number | null;
  evalLabel: string;
  effectivenessCategory: ProtaEffectivenessCategory;
}

export interface ProtaKetercapaianReport {
  tahunAjaran: string;
  hasProtaData: boolean;
  total: number;
  terlaksanaCount: number;
  terlaksanaPercent: number;
  tidakTerlaksanaCount: number;
  tidakTerlaksanaPercent: number;
  shiftedCount: number;
  rows: ProtaKetercapaianRow[];
  unexecutedSorted: ProtaKetercapaianRow[];
  executedEffective: ProtaKetercapaianRow[];
  executedLowEffect: ProtaKetercapaianRow[];
}

function getNormalizedEvalScore100(ev: ProgramEvaluation): number | null {
  if (typeof ev.skor100 === 'number' && ev.skor100 > 0) {
    return Math.max(0, Math.min(100, Math.round(ev.skor100)));
  }
  if (ev.scores6) {
    const vals = Object.values(ev.scores6).filter((v): v is number => typeof v === 'number' && v > 0);
    if (vals.length > 0) {
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      return Math.max(0, Math.min(100, Math.round(avg <= 5 ? avg * 20 : avg)));
    }
  }
  if (typeof ev.nilai === 'number' && ev.nilai > 0) {
    return Math.max(0, Math.min(100, Math.round(ev.nilai <= 5 ? ev.nilai * 20 : ev.nilai)));
  }
  return null;
}

export function findProtaDocForTahunAjaran(
  evaluations: ProgramEvaluation[],
  schoolId: string,
  tahunAjaran: string
): ProgramEvaluation | null {
  const targetId = buildProtaDinamisDocId(schoolId, tahunAjaran);
  return (
    (evaluations || []).find(
      (ev) =>
        ev &&
        !ev.isDeleted &&
        ev.evaluationScope === 'prota-dinamis' &&
        (ev.id === targetId ||
          (ev.tahunAjaran === tahunAjaran && String(ev.schoolId || schoolId) === String(schoolId)))
    ) || null
  );
}

export function computeProtaKetercapaianReport(params: {
  tahunAjaran: string;
  protaData?: ProtaDinamisData | null;
  services: CounselingService[];
  serviceEvaluations: ProgramEvaluation[];
}): ProtaKetercapaianReport {
  const { tahunAjaran, protaData, services, serviceEvaluations } = params;
  const items = Array.isArray(protaData?.layananItems) ? protaData!.layananItems : [];

  const evalByServiceId = new Map<string, ProgramEvaluation[]>();
  (serviceEvaluations || []).forEach((ev) => {
    if (!ev || ev.isDeleted) return;
    if (
      ev.evaluationScope === 'program' ||
      ev.evaluationScope === 'kebutuhan-awal' ||
      ev.evaluationScope === 'rencana-tahunan' ||
      ev.evaluationScope === 'prota-dinamis'
    ) {
      return;
    }
    const sid = String(ev.serviceId || '').trim();
    if (!sid) return;
    const list = evalByServiceId.get(sid) || [];
    list.push(ev);
    evalByServiceId.set(sid, list);
  });

  const rows: ProtaKetercapaianRow[] = items.map((item) => {
    const match = matchProtaItemWithServices(item, services);
    const isExecuted = match.count > 0;
    const matchedServiceIds = match.matchedServices.map((m) => m.id);

    const relatedEvals: ProgramEvaluation[] = [];
    matchedServiceIds.forEach((sid) => {
      const list = evalByServiceId.get(sid);
      if (list) relatedEvals.push(...list);
    });

    const scores = relatedEvals
      .map((ev) => getNormalizedEvalScore100(ev))
      .filter((v): v is number => typeof v === 'number');
    const avgScore = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;

    let effectivenessCategory: ProtaEffectivenessCategory = 'belum-dievaluasi';
    let evalLabel = 'Belum dievaluasi';
    if (avgScore !== null) {
      if (avgScore >= 75) {
        effectivenessCategory = 'efektif';
        evalLabel = `Efektif (${avgScore}/100)`;
      } else if (avgScore >= 60) {
        effectivenessCategory = 'cukup';
        evalLabel = `Cukup Efektif (${avgScore}/100)`;
      } else {
        effectivenessCategory = 'kurang';
        evalLabel = `Belum Efektif (${avgScore}/100)`;
      }
    } else if (relatedEvals.length > 0) {
      const anyTercapai = relatedEvals.some((e) => e.statusKetercapaian === 'Tercapai');
      const anyBelum = relatedEvals.some((e) => e.statusKetercapaian === 'Belum');
      if (anyTercapai) {
        effectivenessCategory = 'efektif';
        evalLabel = 'Efektif (Tercapai)';
      } else if (anyBelum) {
        effectivenessCategory = 'kurang';
        evalLabel = 'Belum Efektif (Perlu Penguatan)';
      } else {
        effectivenessCategory = 'cukup';
        evalLabel = 'Cukup Efektif (Sebagian)';
      }
    }

    return {
      item,
      needPercentage: parseNeedPercentage(item),
      isExecuted,
      executionCount: match.count,
      lastDate: match.lastDate,
      lastMonthLabel: match.lastMonthLabel,
      shiftedFromPlan: match.shiftedFromPlan,
      matchedServiceIds,
      evalCount: relatedEvals.length,
      evalScore100: avgScore,
      evalLabel,
      effectivenessCategory,
    };
  });

  const total = rows.length;
  const terlaksanaCount = rows.filter((r) => r.isExecuted).length;
  const tidakTerlaksanaCount = total - terlaksanaCount;
  const terlaksanaPercent = total > 0 ? Math.round((terlaksanaCount / total) * 100) : 0;
  const tidakTerlaksanaPercent = total > 0 ? Math.round((tidakTerlaksanaCount / total) * 100) : 0;
  const shiftedCount = rows.filter((r) => r.isExecuted && r.shiftedFromPlan).length;

  const unexecutedSorted = rows
    .filter((r) => !r.isExecuted)
    .sort((a, b) => b.needPercentage - a.needPercentage || a.item.judul.localeCompare(b.item.judul));

  const executedEffective = rows.filter(
    (r) => r.isExecuted && r.effectivenessCategory === 'efektif'
  );
  const executedLowEffect = rows.filter(
    (r) => r.isExecuted && (r.effectivenessCategory === 'kurang' || r.effectivenessCategory === 'cukup')
  );

  return {
    tahunAjaran,
    hasProtaData: total > 0,
    total,
    terlaksanaCount,
    terlaksanaPercent,
    tidakTerlaksanaCount,
    tidakTerlaksanaPercent,
    shiftedCount,
    rows,
    unexecutedSorted,
    executedEffective,
    executedLowEffect,
  };
}

function formatReasonPhrase(entry?: ProtaUnexecutedReasonEntry): string {
  const reason = String(entry?.reason || '').trim();
  const note = String(entry?.note || '').trim();
  if (!reason && !note) return 'penyesuaian kebutuhan lapangan';
  if (reason === 'Lainnya' && note) return note;
  if (reason && note) return `${reason.toLowerCase()} (${note})`;
  return reason.toLowerCase();
}

/**
 * Menyusun naskah sub-bab "Ketercapaian Program Berdasarkan Need Asesmen"
 * secara otomatis dengan bahasa profesional dan adil terhadap dinamika lapangan.
 * Dilarang menyalahkan guru ("guru gagal").
 */
export function generateProtaKetercapaianNarrative(
  report: ProtaKetercapaianReport,
  reasonsByProtaItemId: Record<string, ProtaUnexecutedReasonEntry> = {}
): Omit<ProtaKetercapaianNarrative, 'reasonsByProtaItemId' | 'updatedAt'> {
  if (report.total === 0) {
    return {
      pembahasan:
        'Belum terdapat daftar layanan pada Program Tahunan (Prota) hasil need asesmen untuk tahun ajaran ini.',
      pertimbangan:
        'Silakan susun daftar layanan di menu Program Tahunan (Prota) agar ketercapaian kebutuhan siswa dapat direkap otomatis di laporan ini.',
      masukanTahunDepan:
        'Masukkan hasil need asesmen awal tahun dari platform yang digunakan sekolah untuk memetakan prioritas layanan tahun berikutnya.',
    };
  }

  const executedRows = report.rows.filter((r) => r.isExecuted);

  // 1. Pembahasan
  const pembahasanParts: string[] = [
    `Berdasarkan daftar layanan Program Tahunan (Prota) hasil need asesmen Tahun Ajaran ${report.tahunAjaran}, sebanyak ${report.terlaksanaCount} dari ${report.total} layanan (${report.terlaksanaPercent}%) telah terlaksana dan ${report.tidakTerlaksanaCount} layanan (${report.tidakTerlaksanaPercent}%) belum terlaksana.`,
  ];

  if (executedRows.length > 0) {
    const names = executedRows
      .slice(0, 4)
      .map((r) => `${r.item.judul} (${r.item.dasarNeedAsesmen})`)
      .join(', ');
    const more = executedRows.length > 4 ? `, dan ${executedRows.length - 4} layanan lainnya` : '';
    pembahasanParts.push(`Kebutuhan siswa yang sudah tertangani antara lain: ${names}${more}.`);
  }

  if (report.shiftedCount > 0) {
    pembahasanParts.push(
      `Terdapat ${report.shiftedCount} layanan yang realisasinya bergeser dari rencana bulan administratif karena menyesuaikan kondisi lapangan; seluruhnya tetap sah dan dihitung terlaksana.`
    );
  }

  if (report.unexecutedSorted.length > 0) {
    const highUnexec = report.unexecutedSorted.slice(0, 4);
    const listText = highUnexec
      .map((r) => `${r.item.judul} (${r.item.dasarNeedAsesmen})`)
      .join(', ');
    pembahasanParts.push(
      `Adapun kebutuhan yang masih perlu ditindaklanjuti karena layanannya belum terlaksana adalah: ${listText}.`
    );
  } else {
    pembahasanParts.push(
      'Seluruh layanan yang direncanakan dari need asesmen pada tahun ajaran ini telah terlaksana seluruhnya.'
    );
  }

  // 2. Pertimbangan
  const pertimbanganLines: string[] = [];

  report.unexecutedSorted.forEach((r) => {
    const reasonPhrase = formatReasonPhrase(reasonsByProtaItemId[r.item.id]);
    const isHighNeed = r.needPercentage >= 40;
    if (isHighNeed) {
      pertimbanganLines.push(
        `Perhatian khusus: Layanan ${r.item.judul} (${r.item.dasarNeedAsesmen}) belum terlaksana karena ${reasonPhrase}, sehingga kebutuhan ini masih berisiko belum tertangani dan perlu diprioritaskan pada periode berikutnya.`
      );
    } else {
      pertimbanganLines.push(
        `Layanan ${r.item.judul} (${r.item.dasarNeedAsesmen}) tertunda karena ${reasonPhrase} dan dapat dipertimbangkan kembali sesuai kebutuhan lapangan.`
      );
    }
  });

  report.executedLowEffect.forEach((r) => {
    if (r.effectivenessCategory === 'kurang') {
      pertimbanganLines.push(
        `Layanan ${r.item.judul} (${r.item.dasarNeedAsesmen}, ${r.evalLabel}): Sudah terlaksana namun belum efektif, perlu pengulangan dengan teknik berbeda.`
      );
    } else {
      pertimbanganLines.push(
        `Layanan ${r.item.judul} (${r.item.dasarNeedAsesmen}, ${r.evalLabel}): Sudah terlaksana dengan capaian cukup baik, perlu penguatan metode agar hasil lebih optimal.`
      );
    }
  });

  report.executedEffective.forEach((r) => {
    pertimbanganLines.push(
      `Kekuatan program: Layanan ${r.item.judul} (${r.item.dasarNeedAsesmen}, ${r.evalLabel}) telah terlaksana secara efektif dan patut dipertahankan.`
    );
  });

  if (pertimbanganLines.length === 0) {
    pertimbanganLines.push(
      'Layanan yang telah terlaksana dapat dilengkapi evaluasi layanannya agar efektivitas program terukur secara lebih utuh.'
    );
  }

  // 3. Masukan / Rekomendasi tahun berikutnya
  const masukanLines: string[] = [];
  if (report.unexecutedSorted.length > 0) {
    const priorityItems = report.unexecutedSorted.filter((r) => r.needPercentage >= 40);
    const chosen = priorityItems.length > 0 ? priorityItems : report.unexecutedSorted.slice(0, 3);
    masukanLines.push(
      `Prioritas Prota tahun berikutnya: ${chosen.map((r) => `${r.item.judul} (${r.item.dasarNeedAsesmen})`).join(', ')} disarankan masuk prioritas utama karena belum terlaksana pada periode ini.`
    );
  }
  if (report.executedLowEffect.length > 0) {
    masukanLines.push(
      `Pengulangan/penyesuaian teknik: ${report.executedLowEffect.map((r) => r.item.judul).join(', ')} disarankan diulang dengan variasi metode atau pendampingan kelompok kecil.`
    );
  }
  if (report.executedEffective.length > 0) {
    masukanLines.push(
      `Lanjutkan praktik baik: ${report.executedEffective.map((r) => r.item.judul).join(', ')} disarankan tetap dilanjutkan karena terbukti efektif.`
    );
  }
  masukanLines.push(
    'Layanan yang sudah tidak relevan dengan dinamika siswa disarankan diganti atau disesuaikan berdasarkan hasil need asesmen baru pada awal tahun ajaran berikutnya.'
  );

  return {
    pembahasan: pembahasanParts.join(' '),
    pertimbangan: pertimbanganLines.map((l) => `• ${l}`).join('\n'),
    masukanTahunDepan: masukanLines.map((l) => `• ${l}`).join('\n'),
  };
}

export function buildCarryOverDraftsFromReport(
  report: ProtaKetercapaianReport,
  reasonsByProtaItemId: Record<string, ProtaUnexecutedReasonEntry> = {}
): ProtaNextYearCarryOverItem[] {
  const nowIso = new Date().toISOString();
  const drafts: ProtaNextYearCarryOverItem[] = [];

  report.unexecutedSorted.forEach((r) => {
    const entry = reasonsByProtaItemId[r.item.id];
    const reasonText = String(entry?.reason || '').trim();
    const noteText = String(entry?.note || '').trim();
    drafts.push({
      id: `carry-${report.tahunAjaran.replace(/[^0-9]/g, '')}-${r.item.id}`,
      sourceTahunAjaran: report.tahunAjaran,
      judul: r.item.judul,
      bidang: r.item.bidang,
      jenisLayanan: r.item.jenisLayanan,
      kelasSasaran: r.item.kelasSasaran,
      dasarNeedAsesmen: r.item.dasarNeedAsesmen,
      sourcePercentage: r.needPercentage,
      statusSumber: 'tidak-terlaksana',
      reason: reasonText || undefined,
      note: noteText || undefined,
      recommendation:
        r.needPercentage >= 40
          ? `Prioritas utama tahun depan: belum terlaksana (${r.item.dasarNeedAsesmen}).`
          : 'Pertimbangkan dijadwalkan kembali bila masih relevan dengan need asesmen baru.',
      createdAt: nowIso,
    });
  });

  report.executedLowEffect
    .filter((r) => r.effectivenessCategory === 'kurang')
    .forEach((r) => {
      drafts.push({
        id: `carry-eff-${report.tahunAjaran.replace(/[^0-9]/g, '')}-${r.item.id}`,
        sourceTahunAjaran: report.tahunAjaran,
        judul: r.item.judul,
        bidang: r.item.bidang,
        jenisLayanan: r.item.jenisLayanan,
        kelasSasaran: r.item.kelasSasaran,
        dasarNeedAsesmen: r.item.dasarNeedAsesmen,
        sourcePercentage: r.needPercentage,
        statusSumber: 'kurang-efektif',
        recommendation: `Sudah terlaksana (${r.evalLabel}) namun belum efektif — disarankan diulang dengan teknik berbeda.`,
        createdAt: nowIso,
      });
    });

  return drafts;
}

