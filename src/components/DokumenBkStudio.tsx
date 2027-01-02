import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  Eye,
  FileBarChart,
  FileCheck,
  FileSpreadsheet,
  FileText,
  HeartHandshake,
  Home,
  Layers,
  Mail,
  MessageSquare,
  Printer,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  Sliders,
  UserCheck,
  Users,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { SHAPE_MORPH_SPRING, CARD_SHAPE_MORPH_VARIANTS, SHAPE_MORPH_EASE } from '../utils/shapeMorph';
import {
  ActiveRoleMode,
  BKJournalEntry,
  ClassAttendanceRecord,
  CounselingService,
  Counselor,
  EvaluasiProgramAiDraft,
  ProgramEvaluation,
  Student,
  StudentAchievement,
  ViolationRecord,
} from '../types';
import {
  downloadAttendanceRecapPDF,
  downloadHomeVisitPDF,
  downloadJournalRangePDF,
  downloadParentAttendancePDF,
  downloadParentSummonPDF,
  downloadRekapHomeVisitPDF,
  downloadRekapLayananPerSiswaPDF,
  downloadRekapPelanggaranPDF,
  downloadRekapSemesterPDF,
  downloadRekapSemuaLayananPDF,
  downloadRekapSiswaKritisPDF,
  formatIndonesianDate,
  generateServicePDF,
} from '../utils/pdfGenerator';
import {
  downloadGlobalEvaluationPDF,
  downloadOfficialEvaluasiProgramPDF,
  downloadSingleEvaluationCardPDF,
} from '../utils/evaluationPdfGenerator';
import {
  generateStudioPdf,
  StudioPdfConfig,
  StudioPdfTemplateType,
} from '../utils/studioPdfGenerator';
import { exportAllSummaryPDF, LiveAppDataInput } from '../utils/backupRestore';
import {
  buildAbsensiPerSiswaSpec,
  buildEvaluasiLayananSpec,
  buildLayananByTypeSpec,
  buildRekapTindakLanjutSpec,
  saveUnifiedPdf,
  UnifiedPdfSpec,
} from '../utils/dokumenBkExtraPdf';
import {
  DokumenSchoolSettings,
  getDefaultDokumenSettings,
  loadDokumenSchoolSettings,
  saveDokumenSchoolSettings,
} from '../utils/dokumenSettings';
import {
  computePeriodEvaluasiAggregation,
  DEFAULT_TAHUN_AJARAN_OPTIONS,
  getCurrentPeriodDefaults,
  resolveEvaluasiPeriode,
} from '../utils/evaluationHelpers';
import {
  computeProtaKetercapaianReport,
  findProtaDocForTahunAjaran,
  generateProtaKetercapaianNarrative,
} from '../utils/protaHelpers';
import { getCloudCollectionData, subscribeCloudCollection } from '../utils/firestoreSync';
import { getActiveSchoolId, getKopSuratSchoolName, getSchoolConfig } from '../utils/schoolConfig';
import { getRujukanCategoryLabel, getRujukanItemStatus } from '../utils/rujukanHelper';
import { showToast } from '../utils/toast';
import KabupatenLogo from './KabupatenLogo';
import SchoolLogo from './SchoolLogo';
import PanggilanOrangTuaView from './PanggilanOrangTuaView';

export type DokumenBkDocId =
  // 1. Jurnal dan Absensi
  | 'rekap-jurnal'
  | 'rekap-absensi-kelas'
  | 'rekap-absensi' // legacy alias
  | 'rekap-absensi-siswa'
  // 2. Layanan BK
  | 'rekap-layanan'
  | 'rekap-layanan-siswa'
  | 'layanan-klasikal'
  | 'bimbingan-kelompok'
  | 'konseling-individu'
  | 'konseling-kelompok'
  | 'konsultasi'
  | 'mediasi'
  | 'rekap-home-visit'
  // 3. Evaluasi
  | 'evaluasi-program'
  | 'evaluasi-layanan'
  // 4. Surat dan Lainnya
  | 'rekap-semester'
  | 'studio-laporan'
  | 'surat-panggilan'
  | 'daftar-siswa-kasus'
  | 'rekap-tindak-lanjut'
  | 'ringkasan-lengkap';

export interface DokumenBkPreset {
  docId: DokumenBkDocId;
  mode?: 'rekap' | 'single';
  className?: string;
  startDate?: string;
  endDate?: string;
  templateId?: StudioPdfTemplateType;
  studentId?: string;
  recordId?: string;
  searchQuery?: string;
  semester?: 'Ganjil' | 'Genap';
  tahunAjaran?: string;
}

export type StudioStep = 'jenis' | 'filter' | 'layout' | 'pengesahan' | 'pratinjau';

interface DokumenBkStudioProps {
  students: Student[];
  services: CounselingService[];
  violations: ViolationRecord[];
  achievements?: StudentAchievement[];
  homeVisits?: any[];
  programEvaluations?: ProgramEvaluation[];
  serviceEvaluations?: ProgramEvaluation[];
  activeCounselor: Counselor;
  allCounselors?: Counselor[];
  activeRole?: ActiveRoleMode;
  preset?: DokumenBkPreset | null;
  onClearPreset?: () => void;
  liveBackupState?: LiveAppDataInput;
  onNavigateToTab?: (tab: string, query?: string) => void;
  // Optional backward-compatible callbacks passed from App.tsx
  onSaveEvaluation?: (evaluation: ProgramEvaluation) => void | Promise<any>;
  onDeleteEvaluation?: (id: string, reason?: string) => void | Promise<any>;
  onSaveServiceEvaluation?: (evaluation: ProgramEvaluation) => void | Promise<any>;
  onDeleteServiceEvaluation?: (id: string, reason?: string) => void | Promise<any>;
  onEvaluateService?: (service: CounselingService) => void;
  onAddActivityLog?: (...args: any[]) => any;
  onAttendanceChanged?: () => void;
  onSyncAttendanceViolations?: (...args: any[]) => any;
}

interface DocCatalogItem {
  id: DokumenBkDocId;
  title: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
  iconBg: string;
  supportsSingle?: boolean;
  defaultOrientation?: 'portrait' | 'landscape';
}

interface DocGroup {
  key: 'jurnal-absensi' | 'layanan-bk' | 'evaluasi' | 'surat-lainnya';
  label: string;
  dotColor: string;
  items: DocCatalogItem[];
}

const DOC_GROUPS: DocGroup[] = [
  {
    key: 'jurnal-absensi',
    label: 'Jurnal dan Absensi',
    dotColor: 'bg-[#00C875]',
    items: [
      {
        id: 'rekap-jurnal',
        title: 'Rekap Jurnal Harian',
        desc: 'Daftar jurnal kegiatan BK sesuai rentang tanggal',
        icon: BookOpen,
        iconBg: 'bg-[#E8F0FF] text-[#143B9E]',
      },
      {
        id: 'rekap-absensi-kelas',
        title: 'Rekap Absensi per Kelas',
        desc: 'Rekap kehadiran H/I/S/A per rombel dan tanggal',
        icon: FileSpreadsheet,
        iconBg: 'bg-[#E7FBF0] text-[#05603A]',
      },
      {
        id: 'rekap-absensi-siswa',
        title: 'Rekap Absensi per Siswa',
        desc: 'Riwayat kehadiran khusus satu peserta didik',
        icon: UserCheck,
        iconBg: 'bg-[#E6F9FC] text-[#0B5D6B]',
      },
    ],
  },
  {
    key: 'layanan-bk',
    label: 'Layanan BK',
    dotColor: 'bg-[#2D6BFF]',
    items: [
      {
        id: 'rekap-layanan',
        title: 'Rekap Semua Layanan BK',
        desc: 'Seluruh sesi bimbingan, konseling, dan dukungan sistem',
        icon: HeartHandshake,
        iconBg: 'bg-[#E8F0FF] text-[#143B9E]',
        defaultOrientation: 'landscape',
      },
      {
        id: 'rekap-layanan-siswa',
        title: 'Rekap Layanan per Siswa',
        desc: 'Riwayat layanan BK lengkap khusus satu siswa',
        icon: Users,
        iconBg: 'bg-[#FFF4CC] text-[#7A5300]',
      },
      {
        id: 'layanan-klasikal',
        title: 'Layanan Klasikal',
        desc: 'Rekap semua atau per kegiatan bimbingan klasikal',
        icon: Users,
        iconBg: 'bg-[#E7FBF0] text-[#05603A]',
        supportsSingle: true,
      },
      {
        id: 'bimbingan-kelompok',
        title: 'Bimbingan Kelompok',
        desc: 'Rekap semua atau per kegiatan/siswa bimbingan kelompok',
        icon: Users,
        iconBg: 'bg-[#E6F9FC] text-[#0B5D6B]',
        supportsSingle: true,
      },
      {
        id: 'konseling-individu',
        title: 'Konseling Individu',
        desc: 'Rekap semua atau per siswa konseling perorangan',
        icon: HeartHandshake,
        iconBg: 'bg-[#FFE6F2] text-[#9E1053]',
        supportsSingle: true,
      },
      {
        id: 'konseling-kelompok',
        title: 'Konseling Kelompok',
        desc: 'Rekap semua atau per kegiatan/siswa konseling kelompok',
        icon: Users,
        iconBg: 'bg-[#E8F0FF] text-[#143B9E]',
        supportsSingle: true,
      },
      {
        id: 'konsultasi',
        title: 'Konsultasi',
        desc: 'Rekap semua atau per kegiatan/siswa layanan konsultasi',
        icon: MessageSquare,
        iconBg: 'bg-[#FFF4CC] text-[#7A5300]',
        supportsSingle: true,
      },
      {
        id: 'mediasi',
        title: 'Mediasi',
        desc: 'Rekap semua atau per kegiatan/siswa layanan mediasi',
        icon: Scale,
        iconBg: 'bg-[#FFF0EC] text-[#B42318]',
        supportsSingle: true,
      },
      {
        id: 'rekap-home-visit',
        title: 'Home Visit',
        desc: 'Rekap kunjungan rumah atau bukti per siswa/kegiatan',
        icon: Home,
        iconBg: 'bg-[#E6F9FC] text-[#0B5D6B]',
        supportsSingle: true,
      },
    ],
  },
  {
    key: 'evaluasi',
    label: 'Evaluasi',
    dotColor: 'bg-[#FF3B9A]',
    items: [
      {
        id: 'evaluasi-program',
        title: 'Evaluasi Program BK',
        desc: 'Hasil evaluasi & ketercapaian program per periode',
        icon: ClipboardCheck,
        iconBg: 'bg-[#FFE6F2] text-[#9E1053]',
      },
      {
        id: 'evaluasi-layanan',
        title: 'Evaluasi Layanan',
        desc: 'Hasil evaluasi layanan yang sudah diisi guru',
        icon: CheckCircle2,
        iconBg: 'bg-[#E7FBF0] text-[#05603A]',
        supportsSingle: true,
      },
    ],
  },
  {
    key: 'surat-lainnya',
    label: 'Surat dan Lainnya',
    dotColor: 'bg-[#FFC224]',
    items: [
      {
        id: 'rekap-semester',
        title: 'Rekap Semester BK',
        desc: 'Rekap total layanan per semester & tahun ajaran',
        icon: Calendar,
        iconBg: 'bg-[#ECEAE2] text-[#141418]',
      },
      {
        id: 'studio-laporan',
        title: 'Laporan Periodik & Register',
        desc: '7 templat resmi: agenda, pilar, kasus, prestasi, matriks',
        icon: FileBarChart,
        iconBg: 'bg-[#FFF0EC] text-[#B42318]',
        defaultOrientation: 'landscape',
      },
      {
        id: 'surat-panggilan',
        title: 'Surat Panggilan Orang Tua',
        desc: 'Cetak undangan resmi & berita acara kehadiran wali',
        icon: Mail,
        iconBg: 'bg-[#FAF9F5] text-[#141418]',
        supportsSingle: true,
      },
      {
        id: 'daftar-siswa-kasus',
        title: 'Daftar Siswa Bermasalah / Kasus',
        desc: 'Register pelanggaran & daftar siswa prioritas pembinaan',
        icon: ShieldAlert,
        iconBg: 'bg-[#FFE5E7] text-[#9B1C26]',
        defaultOrientation: 'landscape',
      },
      {
        id: 'rekap-tindak-lanjut',
        title: 'Rekap Tindak Lanjut',
        desc: 'Status penanganan baru, proses, dan selesai per siswa',
        icon: AlertTriangle,
        iconBg: 'bg-[#FFF4CC] text-[#7A5300]',
        defaultOrientation: 'landscape',
      },
      {
        id: 'ringkasan-lengkap',
        title: 'Ringkasan Lengkap Data BK',
        desc: 'PDF ringkasan jumlah seluruh arsip administrasi sekolah',
        icon: Database,
        iconBg: 'bg-[#ECEAE2] text-[#141418]',
      },
    ],
  },
];

const STUDIO_TEMPLATES: { id: StudioPdfTemplateType; title: string; desc: string; badge: string }[] = [
  { id: 'jurnal-agenda', title: 'Buku Agenda & Jurnal Layanan', desc: 'Format buku agenda kerja BK resmi', badge: 'Agenda' },
  { id: 'rekap-bidang-pilar', title: 'Rekap 4 Bidang & 4 Pilar BK', desc: 'Pribadi, Sosial, Belajar, Karir x 4 Pilar', badge: 'Komprehensif' },
  { id: 'register-kasus', title: 'Buku Register Pelanggaran Siswa', desc: 'Catatan kasus, pembinaan, dan poin', badge: 'Kedisiplinan' },
  { id: 'rekap-homevisit-panggilan', title: 'Rekap Home Visit & Panggilan Ortu', desc: 'Kolaborasi kunjungan rumah & temu ortu', badge: 'Orang Tua' },
  { id: 'rekap-prestasi', title: 'Buku Prestasi & Apresiasi Siswa', desc: 'Penghargaan, kejuaraan, dan poin positif', badge: 'Apresiasi' },
  { id: 'laporan-periodik', title: 'Laporan Periodik Komprehensif', desc: 'Laporan bulanan/semesteran untuk Kepsek', badge: 'Periodik' },
  { id: 'matriks-kustom', title: 'Matriks Data Siswa Binaan', desc: 'NISN, kelas, poin, dan frekuensi layanan', badge: 'Data Induk' },
];

const SERVICE_TYPE_MATCHERS: Partial<Record<DokumenBkDocId, { label: string; match: (t: string) => boolean }>> = {
  'layanan-klasikal': {
    label: 'Layanan Klasikal',
    match: (t) => t.includes('klasikal'),
  },
  'bimbingan-kelompok': {
    label: 'Bimbingan Kelompok',
    match: (t) => t.includes('bimbingan kelompok'),
  },
  'konseling-individu': {
    label: 'Konseling Individu',
    match: (t) => t.includes('perorangan') || t.includes('individual') || t.includes('individu'),
  },
  'konseling-kelompok': {
    label: 'Konseling Kelompok',
    match: (t) => t.includes('konseling kelompok'),
  },
  konsultasi: {
    label: 'Layanan Konsultasi',
    match: (t) => t.includes('konsultasi'),
  },
  mediasi: {
    label: 'Layanan Mediasi',
    match: (t) => t.includes('mediasi'),
  },
};

function normalizeDocId(docId?: DokumenBkDocId | null): DokumenBkDocId {
  if (!docId) return 'rekap-layanan';
  if (docId === 'rekap-absensi') return 'rekap-absensi-kelas';
  return docId;
}

function getTodayYmd(): string {
  return new Date().toISOString().split('T')[0];
}

function getFirstDayOfMonthYmd(): string {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), 1).toISOString().split('T')[0];
}

function getFirstDayOfYearYmd(): string {
  return `${new Date().getFullYear()}-01-01`;
}

export default function DokumenBkStudio({
  students = [],
  services = [],
  violations = [],
  achievements = [],
  homeVisits = [],
  programEvaluations = [],
  serviceEvaluations = [],
  activeCounselor,
  allCounselors = [],
  preset,
  onClearPreset,
  liveBackupState,
}: DokumenBkStudioProps) {
  const schoolId = activeCounselor?.schoolId || getActiveSchoolId();
  const schoolConfig = getSchoolConfig(schoolId);
  const schoolNameOfficial = getKopSuratSchoolName(schoolConfig);
  const periodDefaults = useMemo(() => getCurrentPeriodDefaults(), []);

  // Shared per-school settings (persisted automatically across all docs!)
  const [settings, setSettings] = useState<DokumenSchoolSettings>(() =>
    loadDokumenSchoolSettings(schoolId, activeCounselor)
  );

  useEffect(() => {
    setSettings(loadDokumenSchoolSettings(schoolId, activeCounselor));
  }, [schoolId, activeCounselor?.id]);

  const updateSettings = (patch: Partial<DokumenSchoolSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveDokumenSchoolSettings(next, schoolId);
      return next;
    });
  };

  // Live auxiliary collections from Firestore cache
  const [journals, setJournals] = useState<BKJournalEntry[]>(() =>
    getCloudCollectionData<BKJournalEntry>('bk_daily_journals', schoolId)
  );
  const [attendanceHistory, setAttendanceHistory] = useState<ClassAttendanceRecord[]>(() =>
    getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId)
  );
  const [summons, setSummons] = useState<any[]>(() =>
    getCloudCollectionData<any>('bk_parent_summons', schoolId)
  );

  useEffect(() => {
    setJournals(getCloudCollectionData<BKJournalEntry>('bk_daily_journals', schoolId));
    setAttendanceHistory(getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId));
    setSummons(getCloudCollectionData<any>('bk_parent_summons', schoolId));

    const u1 = subscribeCloudCollection<BKJournalEntry>('bk_daily_journals', (l) => setJournals(l || []), schoolId);
    const u2 = subscribeCloudCollection<ClassAttendanceRecord>('bk_attendance_history', (l) => setAttendanceHistory(l || []), schoolId);
    const u3 = subscribeCloudCollection<any>('bk_parent_summons', (l) => setSummons(l || []), schoolId);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [schoolId]);

  // Unified Studio State
  const [selectedDocId, setSelectedDocId] = useState<DokumenBkDocId>(
    preset?.docId ? normalizeDocId(preset.docId) : 'rekap-layanan'
  );
  const [activeStep, setActiveStep] = useState<StudioStep>(preset?.docId ? 'filter' : 'jenis');
  const [docMode, setDocMode] = useState<'rekap' | 'single'>(preset?.mode || 'rekap');
  const [studioTemplateId, setStudioTemplateId] = useState<StudioPdfTemplateType>(
    preset?.templateId || 'jurnal-agenda'
  );
  const [kasusVariant, setKasusVariant] = useState<'semua' | 'kritis'>('semua');
  const [summonVariant, setSummonVariant] = useState<'undangan' | 'berita-acara'>('undangan');
  const [showManageSummons, setShowManageSummons] = useState(false);

  // Filter State
  const [startDate, setStartDate] = useState<string>(preset?.startDate || getFirstDayOfMonthYmd());
  const [endDate, setEndDate] = useState<string>(preset?.endDate || getTodayYmd());
  const [classFilter, setClassFilter] = useState<string>(preset?.className || 'semua');
  const [studentId, setStudentId] = useState<string>(preset?.studentId || '');
  const [recordId, setRecordId] = useState<string>(preset?.recordId || '');
  const [searchQuery, setSearchQuery] = useState<string>(preset?.searchQuery || '');
  const [semester, setSemester] = useState<'Ganjil' | 'Genap'>(
    preset?.semester || (new Date().getMonth() >= 6 ? 'Ganjil' : 'Genap')
  );
  const [tahunAjaran, setTahunAjaran] = useState<string>(
    preset?.tahunAjaran || periodDefaults.tahunAjaran
  );
  const [isGenerating, setIsGenerating] = useState(false);

  // Sync incoming preset from origin pages ("Cetak" / "Unduh PDF" buttons)
  const lastAppliedPresetKeyRef = useRef<string>('');
  useEffect(() => {
    if (!preset?.docId) {
      lastAppliedPresetKeyRef.current = '';
      return;
    }
    const presetKey = JSON.stringify([
      preset.docId,
      preset.mode || '',
      preset.templateId || '',
      preset.startDate || '',
      preset.endDate || '',
      preset.className || '',
      preset.studentId || '',
      preset.recordId || '',
      preset.searchQuery ?? '',
      preset.semester || '',
      preset.tahunAjaran || '',
    ]);
    if (presetKey === lastAppliedPresetKeyRef.current) return;
    lastAppliedPresetKeyRef.current = presetKey;

    const norm = normalizeDocId(preset.docId);
    setSelectedDocId(norm);
    setDocMode(preset.mode || (preset.recordId ? 'single' : 'rekap'));
    if (preset.templateId) setStudioTemplateId(preset.templateId);
    if (preset.startDate) setStartDate(preset.startDate);
    if (preset.endDate) setEndDate(preset.endDate);
    if (preset.className) setClassFilter(preset.className);
    if (preset.studentId) setStudentId(preset.studentId);
    if (preset.recordId) setRecordId(preset.recordId);
    if (preset.searchQuery !== undefined) setSearchQuery(preset.searchQuery);
    if (preset.semester) setSemester(preset.semester);
    if (preset.tahunAjaran) setTahunAjaran(preset.tahunAjaran);
    // Jump directly to Pratinjau when single record is pre-selected, otherwise Filter Data
    setActiveStep(preset.recordId ? 'pratinjau' : 'filter');
    setShowManageSummons(false);
  }, [preset]);

  // Derived Metadata
  const activeDocMeta = useMemo(() => {
    for (const g of DOC_GROUPS) {
      const hit = g.items.find((it) => it.id === selectedDocId);
      if (hit) return { ...hit, groupLabel: g.label };
    }
    return { ...DOC_GROUPS[0].items[0], groupLabel: DOC_GROUPS[0].label };
  }, [selectedDocId]);

  const activeStudents = useMemo(
    () => (students || []).filter((s) => s && !s.isDeleted),
    [students]
  );

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    activeStudents.forEach((s) => {
      if (s.class) set.add(String(s.class).trim());
    });
    return Array.from(set).sort();
  }, [activeStudents]);

  const matchingStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeStudents.filter((s) => {
      if (classFilter !== 'semua' && String(s.class || '').trim().toUpperCase() !== classFilter.trim().toUpperCase()) {
        return false;
      }
      if (q) {
        return `${s.name} ${s.class} ${s.nisn || ''}`.toLowerCase().includes(q);
      }
      return true;
    });
  }, [activeStudents, classFilter, searchQuery]);

  const selectedStudent = useMemo(
    () => activeStudents.find((s) => s.id === studentId) || matchingStudents[0] || null,
    [activeStudents, studentId, matchingStudents]
  );

  // Filtered Live Data per Document Type
  const filteredJournals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (journals || []).filter((j) => {
      if (!j || j.isDeleted) return false;
      const d = String(j.date || '').slice(0, 10);
      if (startDate && d && d < startDate) return false;
      if (endDate && d && d > endDate) return false;
      if (q && !`${j.activityType || ''} ${j.title || ''} ${j.target || ''} ${j.description || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [journals, startDate, endDate, searchQuery]);

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const typeMatcher = SERVICE_TYPE_MATCHERS[selectedDocId];
    return (services || []).filter((srv) => {
      if (!srv || srv.isDeleted) return false;
      const d = String(srv.date || '').slice(0, 10);
      if (startDate && d && d < startDate) return false;
      if (endDate && d && d > endDate) return false;
      if (typeMatcher && !typeMatcher.match(String(srv.serviceType || '').toLowerCase())) {
        return false;
      }
      if (classFilter !== 'semua') {
        const clsNorm = classFilter.trim().toUpperCase();
        const legacyCls = String((srv as any).targetClass || (srv.specificDetails as any)?.targetClass || '').trim().toUpperCase();
        const matchCls = (srv.students || []).some((st) => String(st.class || '').trim().toUpperCase() === clsNorm) || legacyCls === clsNorm;
        if (!matchCls) return false;
      }
      if (studentId && docMode === 'single') {
        const matchSt = (srv.students || []).some((st) => st.id === studentId);
        if (!matchSt) return false;
      }
      if (q) {
        const hay = `${srv.serviceType || ''} ${(srv as any).topic || ''} ${srv.problem || ''} ${(srv.students || []).map((st) => `${st.name} ${st.class}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [services, startDate, endDate, classFilter, searchQuery, selectedDocId, studentId, docMode]);

  const filteredHomeVisits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (homeVisits || []).filter((hv) => {
      if (!hv || hv.isDeleted) return false;
      const d = String(hv.date || '').slice(0, 10);
      if (startDate && d && d < startDate && !(docMode === 'single' && recordId && hv.id === recordId)) return false;
      if (endDate && d && d > endDate && !(docMode === 'single' && recordId && hv.id === recordId)) return false;
      if (classFilter !== 'semua' && String(hv.studentClass || hv.class || '').trim().toUpperCase() !== classFilter.trim().toUpperCase()) {
        if (!(docMode === 'single' && recordId && hv.id === recordId)) return false;
      }
      if (studentId && docMode === 'single') {
        if (hv.studentId && hv.studentId !== studentId && hv.id !== recordId) return false;
      }
      if (q && !(docMode === 'single' && recordId && hv.id === recordId)) {
        if (!`${hv.studentName || ''} ${hv.studentClass || ''} ${hv.purpose || ''} ${hv.reportNumber || ''}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [homeVisits, startDate, endDate, classFilter, searchQuery, studentId, docMode, recordId]);

  const selectedHomeVisit = useMemo(
    () =>
      (recordId ? (homeVisits || []).find((h) => h.id === recordId) : null) ||
      filteredHomeVisits[0] ||
      null,
    [homeVisits, recordId, filteredHomeVisits]
  );

  const selectedServiceRecord = useMemo(
    () =>
      (recordId ? (services || []).find((s) => s.id === recordId) : null) ||
      filteredServices[0] ||
      null,
    [services, recordId, filteredServices]
  );

  const allServiceEvaluations = useMemo(() => {
    const merged = [...(serviceEvaluations || []), ...(programEvaluations || []).filter((e) => Boolean(e?.serviceId))];
    const seen = new Set<string>();
    return merged.filter((ev) => {
      if (!ev || ev.isDeleted) return false;
      const key = String(ev.id || `${ev.serviceId}_${ev.tanggal || ''}`);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [serviceEvaluations, programEvaluations]);

  const filteredServiceEvaluations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allServiceEvaluations.filter((ev) => {
      const d = String(ev.tanggal || (ev as any).tanggalEvaluasi || (ev as any).date || '').slice(0, 10);
      if (startDate && d && d < startDate) return false;
      if (endDate && d && d > endDate) return false;
      if (q && !`${ev.namaProgram || ''} ${ev.jenisLayanan || ''} ${ev.kelas || ''} ${ev.hasil || ''} ${ev.catatanKendala || ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [allServiceEvaluations, startDate, endDate, searchQuery]);

  const selectedEvaluationRecord = useMemo(
    () =>
      (recordId ? allServiceEvaluations.find((e) => e.id === recordId || e.serviceId === recordId) : null) ||
      filteredServiceEvaluations[0] ||
      null,
    [allServiceEvaluations, recordId, filteredServiceEvaluations]
  );

  const filteredViolations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (violations || []).filter((v) => {
      if (!v || v.isDeleted) return false;
      const d = String(v.date || '').slice(0, 10);
      if (startDate && d && d < startDate) return false;
      if (endDate && d && d > endDate) return false;
      if (classFilter !== 'semua' && String(v.studentClass || '').trim().toUpperCase() !== classFilter.trim().toUpperCase()) return false;
      if (q && !`${v.studentName || ''} ${v.studentClass || ''} ${v.category || ''} ${v.notes || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [violations, startDate, endDate, classFilter, searchQuery]);

  const filteredSummons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (summons || []).filter((s) => {
      if (!s || s.isDeleted) return false;
      const d = String(s.date || s.summonDate || '').slice(0, 10);
      if (startDate && d && d < startDate && !(docMode === 'single' && recordId && s.id === recordId)) return false;
      if (endDate && d && d > endDate && !(docMode === 'single' && recordId && s.id === recordId)) return false;
      if (classFilter !== 'semua' && String(s.studentClass || '').trim().toUpperCase() !== classFilter.trim().toUpperCase()) {
        if (!(docMode === 'single' && recordId && s.id === recordId)) return false;
      }
      if (q && !`${s.studentName || ''} ${s.parentName || ''} ${s.agenda || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [summons, startDate, endDate, classFilter, searchQuery, docMode, recordId]);

  const selectedSummon = useMemo(
    () => (recordId ? (summons || []).find((s) => s.id === recordId) : null) || filteredSummons[0] || null,
    [summons, recordId, filteredSummons]
  );

  // Critical students derived from real violation records
  const criticalStudentsList = useMemo(() => {
    const map = new Map<string, any>();
    filteredViolations.forEach((v) => {
      const key = v.studentId || `${v.studentName}|${v.studentClass}`;
      const prev = map.get(key) || {
        studentName: v.studentName,
        studentClass: v.studentClass,
        totalPoints: 0,
        violationCount: 0,
        latestNote: '',
        status: 'Pembinaan',
      };
      prev.totalPoints += Number(v.pointsAdded || 0);
      prev.violationCount += 1;
      prev.latestNote = v.handlingProgress || v.notes || prev.latestNote;
      prev.status = prev.totalPoints >= 40 ? 'Kritis' : prev.totalPoints >= 20 ? 'Segera' : 'Pantau';
      map.set(key, prev);
    });
    return Array.from(map.values()).sort((a, b) => b.totalPoints - a.totalPoints);
  }, [filteredViolations]);

  // Student-scoped services for rekap-layanan-siswa
  const selectedStudentServices = useMemo(() => {
    if (!selectedStudent) return [];
    return (services || []).filter((srv) =>
      (srv.students || []).some(
        (st) =>
          st.id === selectedStudent.id ||
          String(st.name || '').trim().toLowerCase() === selectedStudent.name.trim().toLowerCase()
      )
    );
  }, [services, selectedStudent]);

  // Evaluation Program Aggregation (reusing real evaluator logic!)
  const evalProgramPeriode = useMemo(
    () =>
      resolveEvaluasiPeriode({
        jenis: 'semester',
        semester,
        tahunAjaran,
      }),
    [semester, tahunAjaran]
  );

  const evalProgramAggregation = useMemo(
    () =>
      computePeriodEvaluasiAggregation({
        periode: evalProgramPeriode,
        services,
        serviceEvaluations: allServiceEvaluations,
      }),
    [evalProgramPeriode, services, allServiceEvaluations]
  );

  // Semester service counts (reusing real services!)
  const semesterStats = useMemo(() => {
    const startYear = parseInt(tahunAjaran.split('/')[0], 10) || new Date().getFullYear();
    const semStart = semester === 'Ganjil' ? `${startYear}-07-01` : `${startYear + 1}-01-01`;
    const semEnd = semester === 'Ganjil' ? `${startYear}-12-31` : `${startYear + 1}-06-30`;
    const list = (services || []).filter((s) => {
      if (!s || s.isDeleted) return false;
      const d = String(s.date || '').slice(0, 10);
      return d >= semStart && d <= semEnd;
    });

    const counts = {
      klasikal: 0,
      bimbinganKelompok: 0,
      konselingIndividual: 0,
      konselingKelompok: 0,
      homeVisit: 0,
      konferensiKasus: 0,
      lainnya: 0,
      total: list.length,
    };
    const stuSet = new Set<string>();
    const stuMap = new Map<string, { name: string; class: string; count: number; typesSet: Set<string> }>();

    list.forEach((s) => {
      const t = String(s.serviceType || '').toLowerCase();
      if (t.includes('klasikal')) counts.klasikal += 1;
      else if (t.includes('bimbingan kelompok')) counts.bimbinganKelompok += 1;
      else if (t.includes('perorangan') || t.includes('individual')) counts.konselingIndividual += 1;
      else if (t.includes('konseling kelompok')) counts.konselingKelompok += 1;
      else if (t.includes('home visit') || t.includes('kunjungan')) counts.homeVisit += 1;
      else if (t.includes('konferensi')) counts.konferensiKasus += 1;
      else counts.lainnya += 1;

      (s.students || []).forEach((st) => {
        const key = st.id || `${st.name}|${st.class}`;
        stuSet.add(key);
        const cur = stuMap.get(key) || { name: st.name, class: st.class, count: 0, typesSet: new Set<string>() };
        cur.count += 1;
        cur.typesSet.add(s.serviceType || 'Layanan');
        stuMap.set(key, cur);
      });
    });

    const topStudents = Array.from(stuMap.values())
      .map((x) => ({ name: x.name, class: x.class, count: x.count, types: Array.from(x.typesSet).join(', ') }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    const pendingFollowUps = list
      .filter((s) => s.status !== 'Selesai')
      .slice(0, 20)
      .map((s) => ({
        studentName: (s.students || []).map((st) => st.name).join(', ') || 'Klasikal / Umum',
        studentClass: (s.students || [])[0]?.class || '-',
        serviceType: s.serviceType || '-',
        date: s.date || '-',
        followUp: s.followUp || '-',
        status: s.status || 'Terjadwal',
      }));

    return {
      counts,
      totalUniqueStudents: stuSet.size,
      topStudents,
      pendingFollowUps,
    };
  }, [services, semester, tahunAjaran]);

  // Unified Preview Rows (for crisp live paper preview in Step 5!)
  const previewData = useMemo((): {
    title: string;
    subtitle: string;
    kpis: { label: string; value: string }[];
    headers: string[];
    rows: string[][];
    countLabel: string;
  } => {
    const periodText = `${formatIndonesianDate(startDate)} s.d. ${formatIndonesianDate(endDate)}`;

    if (selectedDocId === 'rekap-jurnal') {
      return {
        title: 'REKAPITULASI JURNAL HARIAN BK',
        subtitle: periodText,
        kpis: [
          { label: 'Total Jurnal', value: String(filteredJournals.length) },
          { label: 'Klasikal', value: String(filteredJournals.filter((j) => j.activityType === 'Bimbingan Klasikal').length) },
        ],
        headers: ['Tanggal', 'Jenis Kegiatan', 'Sasaran', 'Ringkasan'],
        rows: filteredJournals.slice(0, 8).map((j) => [
          formatIndonesianDate(String(j.date || '')),
          j.activityType || '-',
          j.target || '-',
          j.title || j.description || '-',
        ]),
        countLabel: `${filteredJournals.length} jurnal`,
      };
    }

    if (selectedDocId === 'rekap-absensi-kelas') {
      const relevant = attendanceHistory.filter((rec) => {
        const d = String(rec.date || '').slice(0, 10);
        if (startDate && d && d < startDate) return false;
        if (endDate && d && d > endDate) return false;
        if (classFilter !== 'semua' && String(rec.class || '').trim().toUpperCase() !== classFilter.trim().toUpperCase()) return false;
        return true;
      });
      return {
        title: 'REKAPITULASI ABSENSI KELAS',
        subtitle: `${classFilter === 'semua' ? 'Semua Kelas' : `Kelas ${classFilter}`} • ${periodText}`,
        kpis: [
          { label: 'Catatan Hari', value: String(relevant.length) },
          { label: 'Kelas', value: classFilter === 'semua' ? 'Semua' : classFilter },
        ],
        headers: ['Tanggal', 'Kelas', 'Jumlah Siswa'],
        rows: relevant.slice(0, 8).map((r) => [
          formatIndonesianDate(String(r.date || '')),
          r.class || '-',
          `${Array.isArray(r.records) ? r.records.length : 0} siswa`,
        ]),
        countLabel: `${relevant.length} catatan harian`,
      };
    }

    if (selectedDocId === 'rekap-absensi-siswa') {
      const spec = selectedStudent
        ? buildAbsensiPerSiswaSpec(selectedStudent, attendanceHistory, startDate, endDate)
        : null;
      return {
        title: 'REKAPITULASI ABSENSI PER SISWA',
        subtitle: selectedStudent ? `${selectedStudent.name} (${selectedStudent.class}) • ${periodText}` : 'Pilih siswa di Filter Data',
        kpis: spec?.summaryStats?.slice(0, 4) || [],
        headers: ['Tanggal', 'Kelas', 'Status', 'Keterangan'],
        rows: (spec?.rows || []).slice(0, 8).map((r) => r.slice(1)),
        countLabel: `${spec?.rows?.length || 0} hari tercatat`,
      };
    }

    if (selectedDocId === 'rekap-layanan-siswa') {
      return {
        title: 'REKAPITULASI LAYANAN BK PER SISWA',
        subtitle: selectedStudent ? `${selectedStudent.name} (${selectedStudent.class})` : 'Pilih siswa di Filter Data',
        kpis: [
          { label: 'Total Sesi', value: String(selectedStudentServices.length) },
          { label: 'Selesai', value: String(selectedStudentServices.filter((s) => s.status === 'Selesai').length) },
        ],
        headers: ['Tanggal', 'Jenis Layanan', 'Topik / Masalah', 'Status'],
        rows: selectedStudentServices.slice(0, 8).map((s) => [
          formatIndonesianDate(String(s.date || '')),
          s.serviceType || '-',
          (s as any).topic || s.problem || '-',
          s.status || '-',
        ]),
        countLabel: `${selectedStudentServices.length} sesi`,
      };
    }

    if (selectedDocId === 'rekap-home-visit') {
      if (docMode === 'single' && selectedHomeVisit) {
        return {
          title: 'LAPORAN KUNJUNGAN RUMAH (HOME VISIT)',
          subtitle: `${selectedHomeVisit.studentName || '-'} (${selectedHomeVisit.studentClass || '-'})`,
          kpis: [
            { label: 'Nomor', value: String(selectedHomeVisit.reportNumber || '-') },
            { label: 'Tanggal', value: formatIndonesianDate(String(selectedHomeVisit.date || '')) },
          ],
          headers: ['Komponen', 'Keterangan'],
          rows: [
            ['Peserta Didik', `${selectedHomeVisit.studentName || '-'} (${selectedHomeVisit.studentClass || '-'})`],
            ['Tujuan Kunjungan', selectedHomeVisit.purpose || selectedHomeVisit.reason || '-'],
            ['Orang Tua / Wali', selectedHomeVisit.parentName || '-'],
            ['Hasil / Kesepakatan', selectedHomeVisit.result || selectedHomeVisit.agreement || '-'],
          ],
          countLabel: '1 kegiatan terpilih',
        };
      }
      return {
        title: 'REKAPITULASI HOME VISIT',
        subtitle: `${classFilter === 'semua' ? 'Semua Kelas' : `Kelas ${classFilter}`} • ${periodText}`,
        kpis: [{ label: 'Total Kunjungan', value: String(filteredHomeVisits.length) }],
        headers: ['Tanggal', 'Siswa / Kelas', 'Tujuan / Hasil'],
        rows: filteredHomeVisits.slice(0, 8).map((h) => [
          formatIndonesianDate(String(h.date || '')),
          `${h.studentName || '-'} (${h.studentClass || '-'})`,
          h.purpose || h.result || '-',
        ]),
        countLabel: `${filteredHomeVisits.length} kunjungan`,
      };
    }

    if (selectedDocId === 'evaluasi-program') {
      return {
        title: 'LAPORAN EVALUASI PROGRAM BK',
        subtitle: evalProgramAggregation.periode.label,
        kpis: [
          { label: 'Total Layanan', value: String(evalProgramAggregation.totalLayanan) },
          { label: 'Dievaluasi', value: String(evalProgramAggregation.sudahDievaluasi) },
          { label: 'Belum', value: String(evalProgramAggregation.belumDievaluasi) },
        ],
        headers: ['Bidang', 'Jumlah', 'Tercapai'],
        rows: (evalProgramAggregation.perBidang || []).map((b: any) => [
          String(b.bidang || '-'),
          String(b.jumlah ?? b.total ?? 0),
          `${b.tercapaiPersen ?? b.persentase ?? 0}%`,
        ]),
        countLabel: `${evalProgramAggregation.sudahDievaluasi}/${evalProgramAggregation.totalLayanan} dievaluasi`,
      };
    }

    if (selectedDocId === 'evaluasi-layanan') {
      if (docMode === 'single' && selectedEvaluationRecord) {
        return {
          title: 'KARTU HASIL EVALUASI LAYANAN BK',
          subtitle: selectedEvaluationRecord.namaProgram || selectedEvaluationRecord.jenisLayanan || 'Evaluasi Layanan',
          kpis: [
            { label: 'Ketercapaian', value: String(selectedEvaluationRecord.statusKetercapaian || '-') },
          ],
          headers: ['Aspek', 'Hasil Diisi Guru'],
          rows: [
            ['Layanan', selectedEvaluationRecord.namaProgram || selectedEvaluationRecord.jenisLayanan || '-'],
            ['Sasaran', selectedEvaluationRecord.kelas || '-'],
            ['Status', selectedEvaluationRecord.statusKetercapaian || '-'],
            ['Catatan / RTL', String(selectedEvaluationRecord.hasil || selectedEvaluationRecord.tindakLanjut || selectedEvaluationRecord.catatanKendala || '-')],
          ],
          countLabel: '1 hasil evaluasi',
        };
      }
      const spec = buildEvaluasiLayananSpec(filteredServiceEvaluations, services, startDate, endDate, classFilter);
      return {
        title: 'REKAP HASIL EVALUASI LAYANAN BK',
        subtitle: periodText,
        kpis: spec.summaryStats || [],
        headers: ['Tanggal', 'Layanan', 'Hasil', 'Catatan'],
        rows: spec.rows.slice(0, 8).map((r) => [r[1], r[2], r[4], r[5]]),
        countLabel: `${filteredServiceEvaluations.length} hasil evaluasi`,
      };
    }

    if (selectedDocId === 'rekap-semester') {
      return {
        title: `REKAP SEMESTER ${semester.toUpperCase()} BK`,
        subtitle: `Tahun Ajaran ${tahunAjaran}`,
        kpis: [
          { label: 'Total Layanan', value: String(semesterStats.counts.total) },
          { label: 'Siswa Unik', value: String(semesterStats.totalUniqueStudents) },
        ],
        headers: ['Jenis Layanan', 'Jumlah'],
        rows: [
          ['Bimbingan Klasikal', String(semesterStats.counts.klasikal)],
          ['Bimbingan Kelompok', String(semesterStats.counts.bimbinganKelompok)],
          ['Konseling Individu', String(semesterStats.counts.konselingIndividual)],
          ['Konseling Kelompok', String(semesterStats.counts.konselingKelompok)],
          ['Home Visit', String(semesterStats.counts.homeVisit)],
          ['Konferensi Kasus', String(semesterStats.counts.konferensiKasus)],
        ],
        countLabel: `${semesterStats.counts.total} sesi semester ini`,
      };
    }

    if (selectedDocId === 'surat-panggilan') {
      return {
        title: summonVariant === 'undangan' ? 'SURAT PANGGILAN ORANG TUA' : 'BERITA ACARA KEHADIRAN ORANG TUA',
        subtitle: selectedSummon ? `${selectedSummon.studentName || '-'} (${selectedSummon.studentClass || '-'})` : 'Daftar surat tersimpan',
        kpis: [{ label: 'Surat Tersimpan', value: String(filteredSummons.length) }],
        headers: ['Tanggal', 'Siswa / Kelas', 'Orang Tua / Agenda'],
        rows: filteredSummons.slice(0, 8).map((s) => [
          formatIndonesianDate(String(s.date || s.summonDate || '')),
          `${s.studentName || '-'} (${s.studentClass || '-'})`,
          `${s.parentName || '-'} — ${s.agenda || s.customAgenda || '-'}`,
        ]),
        countLabel: `${filteredSummons.length} surat`,
      };
    }

    if (selectedDocId === 'daftar-siswa-kasus') {
      return {
        title: kasusVariant === 'kritis' ? 'DAFTAR SISWA PRIORITAS PEMBINAAN' : 'DAFTAR SISWA BERMASALAH / KASUS',
        subtitle: periodText,
        kpis: [
          { label: 'Catatan Kasus', value: String(filteredViolations.length) },
          { label: 'Siswa Tercatat', value: String(criticalStudentsList.length) },
        ],
        headers: ['Siswa / Kelas', 'Poin', 'Status', 'Catatan'],
        rows: criticalStudentsList.slice(0, 8).map((c) => [
          `${c.studentName} (${c.studentClass})`,
          String(c.totalPoints),
          c.status,
          c.latestNote || '-',
        ]),
        countLabel: `${filteredViolations.length} catatan`,
      };
    }

    if (selectedDocId === 'rekap-tindak-lanjut') {
      const spec = buildRekapTindakLanjutSpec(violations, startDate, endDate, classFilter);
      return {
        title: 'REKAPITULASI TINDAK LANJUT SISWA',
        subtitle: periodText,
        kpis: spec.summaryStats || [],
        headers: ['Tanggal', 'Siswa', 'Kategori', 'Status'],
        rows: spec.rows.slice(0, 8).map((r) => [r[1], r[2], r[3], r[4]]),
        countLabel: `${spec.rows.length} catatan`,
      };
    }

    if (selectedDocId === 'ringkasan-lengkap') {
      return {
        title: 'RINGKASAN LENGKAP DATA BK',
        subtitle: schoolNameOfficial,
        kpis: [
          { label: 'Siswa', value: String(activeStudents.length) },
          { label: 'Layanan', value: String(services.length) },
          { label: 'Kasus', value: String(violations.length) },
          { label: 'Home Visit', value: String(homeVisits.length) },
        ],
        headers: ['Kategori Arsip', 'Jumlah'],
        rows: [
          ['Peserta Didik', String(activeStudents.length)],
          ['Layanan BK', String(services.length)],
          ['Catatan Kasus', String(violations.length)],
          ['Kunjungan Rumah', String(homeVisits.length)],
          ['Jurnal Harian', String(journals.length)],
          ['Evaluasi Layanan', String(allServiceEvaluations.length)],
        ],
        countLabel: 'Seluruh arsip aktif',
      };
    }

    // Default: Rekap Semua Layanan, 6 Service Types, or Studio Laporan
    if (selectedDocId === 'studio-laporan') {
      const tmpl = STUDIO_TEMPLATES.find((t) => t.id === studioTemplateId) || STUDIO_TEMPLATES[0];
      return {
        title: tmpl.title.toUpperCase(),
        subtitle: `${classFilter === 'semua' ? 'Semua Kelas' : `Kelas ${classFilter}`} • ${periodText}`,
        kpis: [
          { label: 'Layanan', value: String(filteredServices.length) },
          { label: 'Kasus', value: String(filteredViolations.length) },
          { label: 'Prestasi', value: String(achievements.length) },
        ],
        headers: ['Tanggal', 'Layanan / Kegiatan', 'Sasaran', 'Bidang'],
        rows: filteredServices.slice(0, 8).map((s) => [
          formatIndonesianDate(String(s.date || '')),
          s.serviceType || '-',
          (s.students || []).map((st) => st.name).join(', ') || 'Klasikal',
          String(s.bidangBimbingan || '-'),
        ]),
        countLabel: `${filteredServices.length} sesi`,
      };
    }

    if (docMode === 'single' && selectedServiceRecord) {
      return {
        title: `REKAM ${String(selectedServiceRecord.serviceType || activeDocMeta.title).toUpperCase()}`,
        subtitle: formatIndonesianDate(String(selectedServiceRecord.date || '')),
        kpis: [{ label: 'Status', value: selectedServiceRecord.status || '-' }],
        headers: ['Komponen', 'Keterangan'],
        rows: [
          ['Jenis Layanan', selectedServiceRecord.serviceType || '-'],
          ['Sasaran', (selectedServiceRecord.students || []).map((st) => `${st.name} (${st.class})`).join(', ') || 'Klasikal / Umum'],
          ['Topik / Masalah', (selectedServiceRecord as any).topic || selectedServiceRecord.problem || '-'],
          ['Tindak Lanjut', selectedServiceRecord.followUp || '-'],
        ],
        countLabel: '1 kegiatan terpilih',
      };
    }

    return {
      title: `REKAP ${activeDocMeta.title.toUpperCase()}`,
      subtitle: `${classFilter === 'semua' ? 'Semua Kelas' : `Kelas ${classFilter}`} • ${periodText}`,
      kpis: [
        { label: 'Total Sesi', value: String(filteredServices.length) },
        { label: 'Selesai', value: String(filteredServices.filter((s) => s.status === 'Selesai').length) },
      ],
      headers: ['Tanggal', 'Jenis Layanan', 'Sasaran', 'Topik / Masalah'],
      rows: filteredServices.slice(0, 8).map((s) => [
        formatIndonesianDate(String(s.date || '')),
        s.serviceType || '-',
        (s.students || []).map((st) => st.name).join(', ') || 'Klasikal',
        (s as any).topic || s.problem || '-',
      ]),
      countLabel: `${filteredServices.length} sesi layanan`,
    };
  }, [
    selectedDocId,
    activeDocMeta.title,
    startDate,
    endDate,
    classFilter,
    filteredJournals,
    attendanceHistory,
    selectedStudent,
    selectedStudentServices,
    docMode,
    selectedHomeVisit,
    filteredHomeVisits,
    evalProgramAggregation,
    selectedEvaluationRecord,
    filteredServiceEvaluations,
    semester,
    tahunAjaran,
    semesterStats,
    summonVariant,
    selectedSummon,
    filteredSummons,
    kasusVariant,
    filteredViolations,
    criticalStudentsList,
    activeStudents.length,
    services,
    violations,
    homeVisits.length,
    journals.length,
    allServiceEvaluations.length,
    studioTemplateId,
    filteredServices,
    achievements.length,
    schoolNameOfficial,
    selectedServiceRecord,
  ]);

  // Execute PDF Download or Print using exact existing generators + unified helper
  const executeExport = (mode: 'download' | 'print') => {
    setIsGenerating(true);
    window.setTimeout(() => {
      try {
        // Persist school settings before generating
        saveDokumenSchoolSettings(settings, schoolId);

        // 1. Jurnal Harian
        if (selectedDocId === 'rekap-jurnal') {
          if (filteredJournals.length === 0) {
            showToast('Tidak ada jurnal pada rentang tanggal ini.', 'warning');
            return;
          }
          downloadJournalRangePDF(startDate, endDate, activeCounselor, filteredJournals, false, []);
          return;
        }

        // 2. Absensi per Kelas
        if (selectedDocId === 'rekap-absensi-kelas') {
          downloadAttendanceRecapPDF(
            classFilter === 'semua' ? 'Semua Kelas' : classFilter,
            startDate,
            endDate,
            activeStudents,
            attendanceHistory
          );
          return;
        }

        // 3. Absensi per Siswa (new unified generator!)
        if (selectedDocId === 'rekap-absensi-siswa') {
          if (!selectedStudent) {
            showToast('Silakan pilih siswa terlebih dahulu.', 'warning');
            return;
          }
          const spec = buildAbsensiPerSiswaSpec(selectedStudent, attendanceHistory, startDate, endDate);
          const doc = saveUnifiedPdf(spec, settings, schoolId, mode === 'download');
          if (mode === 'print') {
            doc.autoPrint();
            window.open(doc.output('bloburl'), '_blank');
          }
          return;
        }

        // 4. Rekap Semua Layanan
        if (selectedDocId === 'rekap-layanan') {
          if (filteredServices.length === 0) {
            showToast('Tidak ada data layanan pada filter ini.', 'warning');
            return;
          }
          downloadRekapSemuaLayananPDF({
            services: filteredServices,
            filterInfo: `${startDate} s.d. ${endDate}${classFilter !== 'semua' ? ` • Kelas ${classFilter}` : ''}`,
            counselorOverride: activeCounselor,
          });
          return;
        }

        // 5. Rekap Layanan per Siswa
        if (selectedDocId === 'rekap-layanan-siswa') {
          if (!selectedStudent) {
            showToast('Silakan pilih siswa terlebih dahulu.', 'warning');
            return;
          }
          downloadRekapLayananPerSiswaPDF({
            student: selectedStudent,
            services: selectedStudentServices,
            counselorOverride: activeCounselor,
          });
          return;
        }

        // 6. 6 Specific Service Types (Rekap Semua or Per Siswa / Per Kegiatan)
        if (SERVICE_TYPE_MATCHERS[selectedDocId]) {
          if (docMode === 'single') {
            if (!selectedServiceRecord) {
              showToast('Pilih satu kegiatan layanan terlebih dahulu.', 'warning');
              return;
            }
            generateServicePDF(selectedServiceRecord);
            return;
          }
          const spec = buildLayananByTypeSpec(
            activeDocMeta.title,
            filteredServices,
            startDate,
            endDate,
            classFilter,
            studentId ? selectedStudent?.name : undefined
          );
          const doc = saveUnifiedPdf(spec, settings, schoolId, mode === 'download');
          if (mode === 'print') {
            doc.autoPrint();
            window.open(doc.output('bloburl'), '_blank');
          }
          return;
        }

        // 7. Home Visit (Rekap or Single Visit)
        if (selectedDocId === 'rekap-home-visit') {
          if (docMode === 'single') {
            if (!selectedHomeVisit) {
              showToast('Pilih satu catatan Home Visit terlebih dahulu.', 'warning');
              return;
            }
            downloadHomeVisitPDF(selectedHomeVisit);
            return;
          }
          downloadRekapHomeVisitPDF({
            startDate,
            endDate,
            selectedClass: classFilter,
            homeVisits: filteredHomeVisits,
            activeCounselor,
          });
          return;
        }

        // 8. Evaluasi Program BK (uses filled evaluation results!)
        if (selectedDocId === 'evaluasi-program') {
          const protaDoc = findProtaDocForTahunAjaran(programEvaluations || [], schoolId, tahunAjaran);
          const protaReport = protaDoc
            ? computeProtaKetercapaianReport({
                tahunAjaran,
                protaData: protaDoc.protaDinamis || null,
                services,
                serviceEvaluations: allServiceEvaluations,
              })
            : null;
          const rawProtaNarrative = protaReport ? generateProtaKetercapaianNarrative(protaReport) : null;
          const protaNarrative = rawProtaNarrative
            ? {
                ...rawProtaNarrative,
                reasonsByProtaItemId: protaDoc?.protaKetercapaian?.reasonsByProtaItemId || {},
                updatedAt: new Date().toISOString(),
              }
            : null;
          const savedDrafts = getCloudCollectionData<any>('bk_evaluasi_program_drafts', schoolId);
          const matchedDraft = savedDrafts.find(
            (d: any) => d?.periodeKey === evalProgramPeriode.key || d?.id?.includes(evalProgramPeriode.key)
          );
          const aiDraft: EvaluasiProgramAiDraft = matchedDraft?.aiDraft || {
            ringkasanEksekutif: `Rekap evaluasi program periode ${evalProgramPeriode.label}: ${evalProgramAggregation.sudahDievaluasi} dari ${evalProgramAggregation.totalLayanan} layanan telah dievaluasi.`,
            analisisKekuatan: '-',
            analisisKelemahan: '-',
            analisisKendalaUtama: '-',
            saranTindakLanjut: [],
            rekomendasiPeriodeBerikutnya: protaNarrative?.masukanTahunDepan || '-',
            generatedAt: new Date().toISOString(),
          };
          downloadOfficialEvaluasiProgramPDF({
            aggregation: evalProgramAggregation,
            aiDraft,
            activeCounselor,
            protaReport,
            protaNarrative,
          });
          return;
        }

        // 9. Evaluasi Layanan (filled results!)
        if (selectedDocId === 'evaluasi-layanan') {
          if (docMode === 'single') {
            if (!selectedEvaluationRecord) {
              showToast('Belum ada hasil evaluasi layanan terpilih.', 'warning');
              return;
            }
            downloadSingleEvaluationCardPDF(selectedEvaluationRecord, activeCounselor);
            return;
          }
          if (filteredServiceEvaluations.length === 0) {
            showToast('Belum ada hasil evaluasi layanan pada filter ini.', 'warning');
            return;
          }
          downloadGlobalEvaluationPDF({
            evaluations: programEvaluations,
            serviceEvaluations: filteredServiceEvaluations,
            services,
            students: activeStudents,
            journals,
            activeCounselor,
            semesterFilter: semester,
            tahunAjaranFilter: tahunAjaran,
            classFilter: classFilter === 'semua' ? 'Semua' : classFilter,
          });
          return;
        }

        // 10. Rekap Semester BK
        if (selectedDocId === 'rekap-semester') {
          downloadRekapSemesterPDF({
            semester,
            tahunAjaran,
            activeCounselor,
            serviceCounts: semesterStats.counts,
            totalUniqueStudents: semesterStats.totalUniqueStudents,
            topStudents: semesterStats.topStudents,
            pendingFollowUps: semesterStats.pendingFollowUps,
          });
          return;
        }

        // 11. Laporan Periodik & Register (7 templates!)
        if (selectedDocId === 'studio-laporan') {
          const studioCfg: StudioPdfConfig = {
            templateId: studioTemplateId,
            paperSize: settings.paperSize,
            orientation: settings.orientation,
            margin: settings.margin,
            startDate,
            endDate,
            dateRangeLabel: `${formatIndonesianDate(startDate)} s.d. ${formatIndonesianDate(endDate)}`,
            selectedClass: classFilter,
            selectedCounselorId: 'semua',
            selectedBidang: 'semua',
            selectedPilar: 'semua',
            selectedStatus: 'semua',
            showLetterhead: settings.showLetterhead,
            showDoubleLine: settings.showDoubleLine,
            showDocumentNumber: settings.showDocumentNumber,
            customDocNumber: settings.customDocNumber,
            customDocTitle: (STUDIO_TEMPLATES.find((t) => t.id === studioTemplateId)?.title || 'LAPORAN BK').toUpperCase(),
            customDocSubtitle: `Tahun Ajaran ${tahunAjaran} (Semester ${semester})`,
            showExecutiveSummary: settings.showExecutiveSummary,
            showAnalysisEvaluation: settings.showAnalysisEvaluation,
            customEvaluationNotes: 'Pelaksanaan layanan Bimbingan dan Konseling terdokumentasi sesuai Standar Dinas Pendidikan.',
            showStudentNisn: true,
            showProblemDescription: true,
            showFollowUpRtl: true,
            showSignatures: settings.showSignatures,
            titimangsaCity: settings.titimangsaCity,
            titimangsaDate: settings.titimangsaDate,
            headmasterName: settings.headmasterName,
            headmasterNip: settings.headmasterNip,
            headmasterTitle: settings.headmasterTitle,
            counselorName: settings.counselorName,
            counselorNip: settings.counselorNip,
            counselorTitle: settings.counselorTitle,
            primaryColorHex: '#141418',
          };
          const doc = generateStudioPdf(
            studioCfg,
            {
              students: activeStudents,
              services,
              violations,
              achievements,
              homeVisits,
              summons,
              allCounselors,
              activeCounselor,
            },
            { download: mode === 'download' }
          );
          if (mode === 'print') {
            doc.autoPrint();
            window.open(doc.output('bloburl'), '_blank');
          }
          return;
        }

        // 12. Surat Panggilan Orang Tua
        if (selectedDocId === 'surat-panggilan') {
          if (!selectedSummon) {
            showToast('Belum ada surat panggilan tersimpan. Klik "Kelola / Buat Surat".', 'warning');
            return;
          }
          if (summonVariant === 'berita-acara') {
            downloadParentAttendancePDF(selectedSummon, activeCounselor);
          } else {
            downloadParentSummonPDF(selectedSummon, activeCounselor);
          }
          return;
        }

        // 13. Daftar Siswa Bermasalah / Kasus
        if (selectedDocId === 'daftar-siswa-kasus') {
          if (kasusVariant === 'kritis') {
            downloadRekapSiswaKritisPDF({
              startDate,
              endDate,
              selectedClass: classFilter,
              criticalStudentsList,
              activeCounselor,
            });
          } else {
            downloadRekapPelanggaranPDF({
              startDate,
              endDate,
              selectedClass: classFilter,
              violations: filteredViolations,
              activeCounselor,
            });
          }
          return;
        }

        // 14. Rekap Tindak Lanjut
        if (selectedDocId === 'rekap-tindak-lanjut') {
          const spec = buildRekapTindakLanjutSpec(violations, startDate, endDate, classFilter);
          const doc = saveUnifiedPdf(spec, settings, schoolId, mode === 'download');
          if (mode === 'print') {
            doc.autoPrint();
            window.open(doc.output('bloburl'), '_blank');
          }
          return;
        }

        // 15. Ringkasan Lengkap Data BK
        if (selectedDocId === 'ringkasan-lengkap') {
          const res = exportAllSummaryPDF(
            activeCounselor,
            liveBackupState || {
              students: activeStudents,
              violations,
              services,
              achievements,
              homeVisits,
              programEvaluations,
              serviceEvaluations,
              allCounselors,
            }
          );
          showToast(`PDF ringkasan berhasil diunduh: ${res.fileName}`, 'success');
        }
      } catch (err: any) {
        console.error('Dokumen BK export error:', err);
        showToast(`Gagal memproses PDF: ${err?.message || 'Periksa data filter.'}`, 'error');
      } finally {
        setIsGenerating(false);
      }
    }, 120);
  };

  // Live Document Readiness Tracking (strictly local calculation, zero AI calls)
  const docReadiness = useMemo(() => {
    const cleanArr = (arr: any[]) => (arr || []).filter((item) => item && !item.isDeleted);
    const liveJournals = cleanArr(journals);
    const liveAttendance = cleanArr(attendanceHistory);
    const liveServices = cleanArr(services);
    const liveHomeVisits = cleanArr(homeVisits);
    const liveProgramEvals = cleanArr(programEvaluations);
    const liveServiceEvals = cleanArr(allServiceEvaluations);
    const liveSummons = cleanArr(summons);
    const liveViolations = cleanArr(violations);
    const liveAchievements = cleanArr(achievements);

    const hasAttachment = (item: any): boolean => {
      if (!item) return false;
      if (item.pdfUrl || item.attachmentUrl || item.photoUrl || item.documentUrl || item.buktiUrl || item.fotoUrl) return true;
      if (Array.isArray(item.attachments) && item.attachments.length > 0) return true;
      if (Array.isArray(item.photos) && item.photos.length > 0) return true;
      if (Array.isArray(item.documentationPhotos) && item.documentationPhotos.length > 0) return true;
      if (item.specificDetails && (item.specificDetails.photoUrl || item.specificDetails.attachmentUrl || (Array.isArray(item.specificDetails.attachments) && item.specificDetails.attachments.length > 0))) return true;
      return false;
    };

    const counts: Record<string, number> = {
      'rekap-jurnal': liveJournals.length,
      'rekap-absensi-kelas': liveAttendance.length,
      'rekap-absensi-siswa': liveAttendance.length,
      'rekap-layanan': liveServices.length,
      'rekap-layanan-siswa': liveServices.length,
      'rekap-home-visit': liveHomeVisits.length,
      'evaluasi-program': liveProgramEvals.length,
      'evaluasi-layanan': liveServiceEvals.length,
      'rekap-semester': liveServices.length + liveJournals.length + liveHomeVisits.length + liveViolations.length,
      'studio-laporan': liveServices.length + liveViolations.length + liveHomeVisits.length + liveAchievements.length + liveJournals.length,
      'surat-panggilan': liveSummons.length,
      'daftar-siswa-kasus': liveViolations.length,
      'rekap-tindak-lanjut': liveViolations.length,
      'ringkasan-lengkap': activeStudents.length + liveServices.length + liveViolations.length + liveHomeVisits.length + liveAchievements.length,
    };

    Object.entries(SERVICE_TYPE_MATCHERS).forEach(([docId, matcher]) => {
      if (!matcher) return;
      counts[docId] = liveServices.filter((s) => matcher.match(String(s.serviceType || '').toLowerCase())).length;
    });

    const allDocItems = DOC_GROUPS.flatMap((g) => g.items);
    const totalDocs = allDocItems.length;
    const readyDocsCount = allDocItems.filter((item) => (counts[item.id] || 0) > 0).length;
    const emptyDocsCount = Math.max(0, totalDocs - readyDocsCount);
    const readinessPct = totalDocs > 0 ? Math.round((readyDocsCount / totalDocs) * 100) : 0;

    const evidencePool = [...liveServices, ...liveHomeVisits, ...liveJournals, ...liveViolations, ...liveAchievements, ...liveSummons];
    const attachedCount = evidencePool.filter(hasAttachment).length;

    const missingKopFields: string[] = [];
    const hName = String(settings.headmasterName || '').trim();
    const hNip = String(settings.headmasterNip || '').trim();
    const cName = String(settings.counselorName || '').trim();
    const cNip = String(settings.counselorNip || '').trim();
    const docNum = String(settings.customDocNumber || '').trim();
    if (!hName || hName.toLowerCase() === 'kepala sekolah') missingKopFields.push('Nama Kepsek');
    if (!hNip || hNip === '-') missingKopFields.push('NIP Kepsek');
    if (!cName || cName.toLowerCase() === 'guru bk') missingKopFields.push('Nama Guru BK');
    if (!cNip || cNip === '-') missingKopFields.push('NIP Guru BK');
    if (!docNum) missingKopFields.push('Nomor Surat');

    return {
      counts,
      totalDocs,
      readyDocsCount,
      emptyDocsCount,
      readinessPct,
      attachedCount,
      totalRecords: evidencePool.length,
      missingKopFields,
      kopComplete: missingKopFields.length === 0,
    };
  }, [journals, attendanceHistory, services, homeVisits, programEvaluations, allServiceEvaluations, summons, violations, achievements, activeStudents, settings]);

  const applyDatePreset = (key: 'bulan-ini' | 'semester' | 'tahun-ini') => {
    const today = getTodayYmd();
    if (key === 'bulan-ini') {
      setStartDate(getFirstDayOfMonthYmd());
      setEndDate(today);
    } else if (key === 'semester') {
      const m = new Date().getMonth();
      const y = new Date().getFullYear();
      setStartDate(`${y}-${m >= 6 ? '07' : '01'}-01`);
      setEndDate(today);
    } else {
      setStartDate(getFirstDayOfYearYmd());
      setEndDate(today);
    }
  };

  const STEPS: { id: StudioStep; num: string; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'jenis', num: '1', label: 'Jenis Dokumen', icon: FileText },
    { id: 'filter', num: '2', label: 'Filter Data', icon: Sliders },
    { id: 'layout', num: '3', label: 'Tata Letak', icon: Layers },
    { id: 'pengesahan', num: '4', label: 'Pengesahan', icon: FileCheck },
    { id: 'pratinjau', num: '5', label: 'Pratinjau', icon: Eye },
  ];

  const currentStepIdx = STEPS.findIndex((s) => s.id === activeStep);

  // Embedded compose/manage screen for Surat Panggilan Orang Tua
  if (showManageSummons) {
    return (
      <div className="space-y-4 pb-[110px] md:pb-8">
        <div className="bg-white border-2 border-[#141418] rounded-2xl p-3 flex items-center justify-between gap-2 shadow-[2px_2px_0px_#141418]">
          <button
            type="button"
            onClick={() => setShowManageSummons(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FFC224] border-2 border-[#141418] text-xs font-extrabold text-[#141418] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Studio Dokumen BK</span>
          </button>
          <span className="font-mono text-[10px] font-bold uppercase text-[#52525B]">Kelola Surat</span>
        </div>
        <PanggilanOrangTuaView students={activeStudents} activeCounselor={activeCounselor} />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-[110px] md:pb-8">
      {/* FLAT NEO-SWISS HEADER: White + Yellow + Black Border (NO green gradient, NO Salin Pesan) */}
      <section data-aos="fade-up" data-aos-duration="600" className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-5 shadow-[3px_3px_0px_#141418]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-11 h-11 rounded-xl bg-[#FFC224] text-[#141418] border-2 border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5 stroke-[2.4]" />
            </span>
            <div className="min-w-0">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FFC224] text-[#141418] border-[1.4px] border-[#141418] font-mono text-[9.5px] font-bold uppercase tracking-wider">
                Standar Dinas Pendidikan
              </span>
              <h1
                className="text-[20px] sm:text-[22px] font-extrabold text-[#141418] leading-tight tracking-[-0.02em] mt-1"
                style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
              >
                Dokumen BK
              </h1>
              <p className="text-[12px] font-semibold text-[#52525B] mt-0.5">
                Buat dan cetak rekap, laporan, dan surat.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => executeExport('print')}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#FAF9F5] hover:bg-[#FFF4CC] text-[#141418] border-2 border-[#141418] shadow-[2px_2px_0px_#141418] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak</span>
            </button>
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => executeExport('download')}
              className="min-h-[42px] px-4 rounded-xl bg-[#FFC224] hover:bg-[#FFB700] text-[#141418] border-2 border-[#141418] shadow-[2px_2px_0px_#141418] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isGenerating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              <span>{isGenerating ? 'Memproses...' : 'Unduh PDF'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* UNIFIED 5-STEP BAR WITH SHAPE MORPH */}
      <div className="bg-[#ECEAE2] border-2 border-[#141418] rounded-2xl p-1.5 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max sm:grid sm:grid-cols-5 sm:min-w-0">
          {STEPS.map((st) => {
            const isActive = activeStep === st.id;
            const Icon = st.icon;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setActiveStep(st.id)}
                className={`relative min-h-[40px] px-3 py-1.5 rounded-xl text-[11.5px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  isActive ? 'text-[#141418]' : 'text-[#52525B] hover:text-[#141418]'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="dokumen-bk-step-morph"
                    transition={SHAPE_MORPH_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 bg-[#FFC224] rounded-xl border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418]"
                  />
                )}
                <Icon className="relative z-10 w-3.5 h-3.5 shrink-0" />
                <span className="relative z-10">{st.num}. {st.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ACTIVE DOCUMENT STATUS STRIP */}
      <div className="bg-[#FFF9E6] border-[1.6px] border-[#141418] rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <span className="font-bold text-[#141418]">
          Aktif: <strong>{activeDocMeta.title}</strong> ({activeDocMeta.groupLabel})
        </span>
        <span className="font-mono text-[10.5px] font-bold text-[#52525B]">
          {settings.paperSize} • {settings.orientation === 'landscape' ? 'Landscape' : 'Portrait'} • {previewData.countLabel}
        </span>
      </div>

      {/* STEP CONTENT WITH SHAPE MORPH */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeStep}
          variants={CARD_SHAPE_MORPH_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={{ duration: 0.2, ease: SHAPE_MORPH_EASE }}
          className="space-y-4"
        >
          {/* STEP 1: JENIS DOKUMEN */}
          {activeStep === 'jenis' && (
            <div className="space-y-4">
              {/* RINGKASAN KELENGKAPAN DOKUMEN */}
              <section className="bg-[#FFFDF6] border-2 border-[#141418] rounded-2xl p-3.5 sm:p-4 shadow-[3px_3px_0px_#141418] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-xl bg-[#FFC224] border-[1.6px] border-[#141418] flex items-center justify-center shrink-0">
                      <FileCheck className="w-4 h-4 text-[#141418]" />
                    </span>
                    <div>
                      <h2 className="text-[13.5px] font-extrabold text-[#141418] leading-tight">
                        Ringkasan Kelengkapan Dokumen
                      </h2>
                      <p className="text-[11px] font-semibold text-[#52525B]">
                        {docReadiness.readyDocsCount} dari {docReadiness.totalDocs} jenis dokumen sudah berisi data siap cetak ({docReadiness.readinessPct}%).
                      </p>
                    </div>
                  </div>
                  {!docReadiness.kopComplete && (
                    <button
                      type="button"
                      onClick={() => setActiveStep('pengesahan')}
                      className="px-3 py-1.5 rounded-xl bg-[#FFC224] hover:bg-[#FFB700] border-[1.6px] border-[#141418] shadow-[1.5px_1.5px_0px_#141418] text-[11px] font-extrabold text-[#141418] cursor-pointer whitespace-nowrap"
                    >
                      Lengkapi Kop &amp; TTD
                    </button>
                  )}
                </div>

                {/* Progress bar */}
                <div className="w-full h-2.5 rounded-full bg-[#ECEAE2] border-[1.5px] border-[#141418] overflow-hidden">
                  <div
                    className="h-full bg-[#FFC224] transition-all duration-300"
                    style={{ width: `${docReadiness.readinessPct}%` }}
                  />
                </div>

                {/* 4 compact status tiles */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="bg-white border-[1.5px] border-[#141418] rounded-xl px-2.5 py-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-bold uppercase text-[#05603A]">
                      <CheckCircle2 className="w-3 h-3" />
                      Siap Cetak
                    </span>
                    <p className="text-[16px] font-extrabold text-[#141418] leading-tight mt-0.5 tabular-nums">
                      {docReadiness.readyDocsCount}{' '}
                      <span className="text-[11px] font-bold text-[#52525B]">/ {docReadiness.totalDocs}</span>
                    </p>
                  </div>
                  <div className="bg-white border-[1.5px] border-[#141418] rounded-xl px-2.5 py-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-bold uppercase text-[#52525B]">
                      <Database className="w-3 h-3" />
                      Kosong
                    </span>
                    <p className="text-[16px] font-extrabold text-[#141418] leading-tight mt-0.5 tabular-nums">
                      {docReadiness.emptyDocsCount}{' '}
                      <span className="text-[11px] font-bold text-[#52525B]">jenis</span>
                    </p>
                  </div>
                  <div className="bg-white border-[1.5px] border-[#141418] rounded-xl px-2.5 py-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-bold uppercase text-[#143B9E]">
                      <FileText className="w-3 h-3" />
                      Berlampiran
                    </span>
                    <p className="text-[16px] font-extrabold text-[#141418] leading-tight mt-0.5 tabular-nums">
                      {docReadiness.attachedCount}{' '}
                      <span className="text-[11px] font-bold text-[#52525B]">/ {docReadiness.totalRecords}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStep('pengesahan')}
                    className={`text-left border-[1.5px] border-[#141418] rounded-xl px-2.5 py-2 cursor-pointer transition-colors ${
                      docReadiness.kopComplete
                        ? 'bg-[#E7FBF0] hover:bg-[#D5F5E3]'
                        : 'bg-[#FFF3CC] hover:bg-[#FFE9A3]'
                    }`}
                  >
                    <span className={`inline-flex items-center gap-1 font-mono text-[9.5px] font-bold uppercase ${
                      docReadiness.kopComplete ? 'text-[#05603A]' : 'text-[#7A5300]'
                    }`}>
                      {docReadiness.kopComplete ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                      Kop &amp; TTD
                    </span>
                    <p className="text-[14px] font-extrabold text-[#141418] leading-tight mt-0.5">
                      {docReadiness.kopComplete ? 'Lengkap' : `${docReadiness.missingKopFields.length} perlu diisi`}
                    </p>
                  </button>
                </div>

                {!docReadiness.kopComplete && (
                  <p className="text-[11px] font-semibold text-[#7A5300] bg-[#FFF4CC] border-[1.4px] border-[#141418]/40 rounded-xl px-3 py-1.5">
                    Belum lengkap di Pengesahan: {docReadiness.missingKopFields.join(', ')}.
                  </p>
                )}
              </section>

              {DOC_GROUPS.map((group) => (
                <section key={group.key} data-aos="fade-up" data-aos-duration="600" className="space-y-2">
                  <div className="flex items-center justify-between px-0.5">
                    <div className="flex items-center gap-2">
                      <span className={`w-2.5 h-2.5 rounded-[4px] border-[1.5px] border-[#141418] ${group.dotColor}`} />
                      <h2 className="font-mono text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#141418]">
                        {group.label}
                      </h2>
                    </div>
                    <span className="font-mono text-[9.5px] font-bold text-[#52525B]">
                      {group.items.length} jenis
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isSelected = selectedDocId === item.id;
                      const itemCount = docReadiness.counts[item.id] || 0;
                      const isReady = itemCount > 0;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setSelectedDocId(item.id);
                            setDocMode('rekap');
                            setRecordId('');
                            onClearPreset?.();
                            if (item.defaultOrientation) {
                              updateSettings({ orientation: item.defaultOrientation });
                            }
                            setActiveStep('filter');
                          }}
                          className={`p-3 rounded-2xl border-2 border-[#141418] text-left flex items-start gap-3 cursor-pointer transition-all ${
                            isSelected
                              ? 'bg-[#FFC224] shadow-[3px_3px_0px_#141418]'
                              : 'bg-[#FFFDF6] hover:bg-[#FAF9F5] shadow-[2px_2px_0px_#141418]'
                          }`}
                        >
                          <span className={`w-9 h-9 rounded-xl border-[1.6px] border-[#141418] flex items-center justify-center shrink-0 ${item.iconBg}`}>
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-extrabold text-[#141418] leading-tight">
                              {item.title}
                            </p>
                            <p className="text-[11px] font-medium text-[#3F3F46] mt-0.5 leading-snug line-clamp-2">
                              {item.desc}
                            </p>
                            <div className="mt-1.5 flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border-[1.2px] text-[9.5px] font-extrabold tabular-nums ${
                                  isSelected
                                    ? 'bg-white text-[#141418] border-[#141418]'
                                    : isReady
                                    ? 'bg-[#E7FBF0] text-[#05603A] border-[#05603A]/35'
                                    : 'bg-[#ECEAE2] text-[#52525B] border-[#141418]/20'
                                }`}
                              >
                                {isReady ? `${itemCount} data · Siap` : 'Kosong'}
                              </span>
                            </div>
                          </div>
                          {isSelected && <Check className="w-4 h-4 text-[#141418] shrink-0 mt-0.5" />}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

          {/* STEP 2: FILTER DATA */}
          {activeStep === 'filter' && (
            <section data-aos="fade-up" data-aos-duration="600" className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-5 space-y-4 shadow-[3px_3px_0px_#141418]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-extrabold text-[#141418]">Filter Data — {activeDocMeta.title}</h2>
                  <p className="text-[12px] font-medium text-[#52525B]">Sesuaikan rentang waktu, kelas, siswa, atau kegiatan yang dicetak.</p>
                </div>
                {selectedDocId === 'surat-panggilan' && (
                  <button
                    type="button"
                    onClick={() => setShowManageSummons(true)}
                    className="px-3.5 py-2 rounded-xl bg-[#FFC224] border-2 border-[#141418] text-xs font-extrabold text-[#141418] cursor-pointer"
                  >
                    Kelola / Buat Surat Baru
                  </button>
                )}
              </div>

              {/* Mode toggle for docs that support both Rekap Semua & Per Siswa/Kegiatan */}
              {activeDocMeta.supportsSingle && (
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#ECEAE2] border-[1.6px] border-[#141418] rounded-xl max-w-md">
                  <button
                    type="button"
                    onClick={() => setDocMode('rekap')}
                    className={`py-2 px-3 rounded-lg text-xs font-extrabold cursor-pointer ${
                      docMode === 'rekap' ? 'bg-[#FFC224] text-[#141418] border-[1.4px] border-[#141418]' : 'text-[#52525B]'
                    }`}
                  >
                    Rekap Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocMode('single')}
                    className={`py-2 px-3 rounded-lg text-xs font-extrabold cursor-pointer ${
                      docMode === 'single' ? 'bg-[#FFC224] text-[#141418] border-[1.4px] border-[#141418]' : 'text-[#52525B]'
                    }`}
                  >
                    Per Siswa / Per Kegiatan
                  </button>
                </div>
              )}

              {/* Template picker for Laporan Periodik & Register */}
              {selectedDocId === 'studio-laporan' && (
                <div className="space-y-2">
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-[#52525B] block">
                    Pilih Templat Laporan &amp; Register (7 Templat)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {STUDIO_TEMPLATES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setStudioTemplateId(t.id)}
                        className={`p-3 rounded-xl border-2 text-left cursor-pointer ${
                          studioTemplateId === t.id
                            ? 'bg-[#FFC224] border-[#141418]'
                            : 'bg-[#FAF9F5] border-[#141418]/25 hover:border-[#141418]'
                        }`}
                      >
                        <p className="text-xs font-extrabold text-[#141418]">{t.title}</p>
                        <p className="text-[11px] text-[#3F3F46] mt-0.5">{t.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Variant selectors for Kasus & Surat Panggilan */}
              {selectedDocId === 'daftar-siswa-kasus' && (
                <div className="grid grid-cols-2 gap-2 max-w-md">
                  <button
                    type="button"
                    onClick={() => setKasusVariant('semua')}
                    className={`py-2 px-3 rounded-xl border-2 text-xs font-extrabold cursor-pointer ${
                      kasusVariant === 'semua' ? 'bg-[#FFC224] border-[#141418]' : 'bg-white border-[#141418]/30'
                    }`}
                  >
                    Register Semua Kasus
                  </button>
                  <button
                    type="button"
                    onClick={() => setKasusVariant('kritis')}
                    className={`py-2 px-3 rounded-xl border-2 text-xs font-extrabold cursor-pointer ${
                      kasusVariant === 'kritis' ? 'bg-[#FFC224] border-[#141418]' : 'bg-white border-[#141418]/30'
                    }`}
                  >
                    Siswa Prioritas / Kritis
                  </button>
                </div>
              )}

              {selectedDocId === 'surat-panggilan' && (
                <div className="grid grid-cols-2 gap-2 max-w-md">
                  <button
                    type="button"
                    onClick={() => setSummonVariant('undangan')}
                    className={`py-2 px-3 rounded-xl border-2 text-xs font-extrabold cursor-pointer ${
                      summonVariant === 'undangan' ? 'bg-[#FFC224] border-[#141418]' : 'bg-white border-[#141418]/30'
                    }`}
                  >
                    Surat Undangan
                  </button>
                  <button
                    type="button"
                    onClick={() => setSummonVariant('berita-acara')}
                    className={`py-2 px-3 rounded-xl border-2 text-xs font-extrabold cursor-pointer ${
                      summonVariant === 'berita-acara' ? 'bg-[#FFC224] border-[#141418]' : 'bg-white border-[#141418]/30'
                    }`}
                  >
                    Berita Acara Hadir
                  </button>
                </div>
              )}

              {/* Semester & Tahun Ajaran for Rekap Semester / Evaluasi Program / Evaluasi Layanan */}
              {(selectedDocId === 'rekap-semester' || selectedDocId === 'evaluasi-program' || selectedDocId === 'evaluasi-layanan') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-[#52525B] block mb-1">Semester</label>
                    <select
                      value={semester}
                      onChange={(e) => setSemester(e.target.value as 'Ganjil' | 'Genap')}
                      className="w-full px-3 py-2 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-bold"
                    >
                      <option value="Ganjil">Semester Ganjil</option>
                      <option value="Genap">Semester Genap</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#52525B] block mb-1">Tahun Ajaran</label>
                    <select
                      value={tahunAjaran}
                      onChange={(e) => setTahunAjaran(e.target.value)}
                      className="w-full px-3 py-2 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-bold"
                    >
                      {Array.from(new Set([periodDefaults.tahunAjaran, ...DEFAULT_TAHUN_AJARAN_OPTIONS])).map((ta) => (
                        <option key={ta} value={ta}>{ta}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Date Range + Quick Presets */}
              {selectedDocId !== 'rekap-semester' && selectedDocId !== 'ringkasan-lengkap' && (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => applyDatePreset('bulan-ini')} className="px-2.5 py-1.5 rounded-lg bg-[#FAF9F5] hover:bg-[#FFF4CC] border-[1.5px] border-[#141418] text-[11px] font-bold cursor-pointer">
                      Bulan Ini
                    </button>
                    <button type="button" onClick={() => applyDatePreset('semester')} className="px-2.5 py-1.5 rounded-lg bg-[#FAF9F5] hover:bg-[#FFF4CC] border-[1.5px] border-[#141418] text-[11px] font-bold cursor-pointer">
                      Semester Ini
                    </button>
                    <button type="button" onClick={() => applyDatePreset('tahun-ini')} className="px-2.5 py-1.5 rounded-lg bg-[#FAF9F5] hover:bg-[#FFF4CC] border-[1.5px] border-[#141418] text-[11px] font-bold cursor-pointer">
                      Tahun Ini
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-[#52525B] block mb-1">Dari Tanggal</label>
                      <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 rounded-xl text-xs font-bold" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#52525B] block mb-1">Sampai Tanggal</label>
                      <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 rounded-xl text-xs font-bold" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[#52525B] block mb-1">Kelas</label>
                      <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className="w-full px-3 py-2 rounded-xl text-xs font-bold">
                        <option value="semua">Semua Kelas</option>
                        {availableClasses.map((cls) => (
                          <option key={cls} value={cls}>Kelas {cls}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </>
              )}

              {/* Search Input */}
              {selectedDocId !== 'ringkasan-lengkap' && selectedDocId !== 'rekap-semester' && (
                <div className="relative">
                  <Search className="w-4 h-4 text-[#52525B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama siswa, kelas, topik, atau keterangan..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl text-xs font-semibold"
                  />
                </div>
              )}

              {/* Student Picker */}
              {(selectedDocId === 'rekap-layanan-siswa' || selectedDocId === 'rekap-absensi-siswa') && (
                <div>
                  <label className="text-[11px] font-bold text-[#52525B] block mb-1">Pilih Siswa</label>
                  <select
                    value={selectedStudent?.id || ''}
                    onChange={(e) => setStudentId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold"
                  >
                    {matchingStudents.length === 0 ? (
                      <option value="">Tidak ada siswa cocok</option>
                    ) : (
                      matchingStudents.map((st) => (
                        <option key={st.id} value={st.id}>{st.name} — Kelas {st.class}</option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {/* Specific Record Picker when Mode === 'single' */}
              {selectedDocId === 'rekap-home-visit' && docMode === 'single' && (
                <div>
                  <label className="text-[11px] font-bold text-[#52525B] block mb-1">Pilih Kegiatan Home Visit</label>
                  <select
                    value={selectedHomeVisit?.id || ''}
                    onChange={(e) => setRecordId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold"
                  >
                    {filteredHomeVisits.length === 0 ? (
                      <option value="">Belum ada data Home Visit cocok</option>
                    ) : (
                      filteredHomeVisits.map((hv) => (
                        <option key={hv.id} value={hv.id}>
                          {hv.studentName} ({hv.studentClass}) — {formatIndonesianDate(String(hv.date || ''))}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {SERVICE_TYPE_MATCHERS[selectedDocId] && docMode === 'single' && (
                <div>
                  <label className="text-[11px] font-bold text-[#52525B] block mb-1">Pilih Kegiatan {activeDocMeta.title}</label>
                  <select
                    value={selectedServiceRecord?.id || ''}
                    onChange={(e) => setRecordId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold"
                  >
                    {filteredServices.length === 0 ? (
                      <option value="">Belum ada sesi cocok</option>
                    ) : (
                      filteredServices.map((s) => (
                        <option key={s.id} value={s.id}>
                          {formatIndonesianDate(String(s.date || ''))} — {(s.students || []).map((st) => st.name).join(', ') || 'Klasikal'} ({(s as any).topic || s.problem || s.serviceType})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {selectedDocId === 'evaluasi-layanan' && docMode === 'single' && (
                <div>
                  <label className="text-[11px] font-bold text-[#52525B] block mb-1">Pilih Hasil Evaluasi Layanan</label>
                  <select
                    value={selectedEvaluationRecord?.id || ''}
                    onChange={(e) => setRecordId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold"
                  >
                    {filteredServiceEvaluations.length === 0 ? (
                      <option value="">Belum ada evaluasi tersimpan</option>
                    ) : (
                      filteredServiceEvaluations.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.namaProgram || ev.jenisLayanan || 'Evaluasi'} — {ev.statusKetercapaian || '-'}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {selectedDocId === 'surat-panggilan' && (
                <div>
                  <label className="text-[11px] font-bold text-[#52525B] block mb-1">Pilih Surat Tersimpan</label>
                  <select
                    value={selectedSummon?.id || ''}
                    onChange={(e) => setRecordId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl text-xs font-bold"
                  >
                    {filteredSummons.length === 0 ? (
                      <option value="">Belum ada surat panggilan tersimpan</option>
                    ) : (
                      filteredSummons.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.studentName || '-'} ({s.studentClass || '-'}) — {formatIndonesianDate(String(s.date || s.summonDate || ''))}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}
            </section>
          )}

          {/* STEP 3: TATA LETAK (Shared Per School!) */}
          {activeStep === 'layout' && (
            <section data-aos="fade-up" data-aos-duration="600" className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-5 space-y-4 shadow-[3px_3px_0px_#141418]">
              <div>
                <h2 className="text-[16px] font-extrabold text-[#141418]">Tata Letak Kertas &amp; Kop Dinas</h2>
                <p className="text-[12px] font-medium text-[#52525B]">
                  Pengaturan ini disimpan otomatis per sekolah dan berlaku untuk semua dokumen.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-[#52525B] block mb-1">Ukuran Kertas</label>
                  <select
                    value={settings.paperSize}
                    onChange={(e) => updateSettings({ paperSize: e.target.value as 'A4' | 'F4' })}
                    className="w-full px-3 py-2 rounded-xl text-xs font-bold"
                  >
                    <option value="A4">A4 (210 × 297 mm)</option>
                    <option value="F4">F4 / Folio (215 × 330 mm)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-[#52525B] block mb-1">Orientasi</label>
                  <select
                    value={settings.orientation}
                    onChange={(e) => updateSettings({ orientation: e.target.value as 'portrait' | 'landscape' })}
                    className="w-full px-3 py-2 rounded-xl text-xs font-bold"
                  >
                    <option value="portrait">Portrait (Tegak)</option>
                    <option value="landscape">Landscape (Mendatar)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-[#52525B] block mb-1">Margin</label>
                  <select
                    value={settings.margin}
                    onChange={(e) => updateSettings({ margin: e.target.value as 'compact' | 'standard' | 'spacious' })}
                    className="w-full px-3 py-2 rounded-xl text-xs font-bold"
                  >
                    <option value="compact">Rapat (10 mm)</option>
                    <option value="standard">Standar (14 mm)</option>
                    <option value="spacious">Lebar (20 mm)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-[#52525B] block mb-1">Nomor Dokumen Standar</label>
                <input
                  type="text"
                  value={settings.customDocNumber}
                  onChange={(e) => updateSettings({ customDocNumber: e.target.value })}
                  placeholder="Contoh: 421.3/BK/2026"
                  className="w-full px-3 py-2 rounded-xl text-xs font-mono font-bold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {[
                  { key: 'showLetterhead' as const, label: 'Tampilkan Kop Surat Dinas Resmi' },
                  { key: 'showLogo' as const, label: 'Tampilkan Logo Kabupaten & Sekolah' },
                  { key: 'showDoubleLine' as const, label: 'Garis Ganda Kop Dinas' },
                  { key: 'showDocumentNumber' as const, label: 'Nomor Dokumen Administrasi' },
                  { key: 'showExecutiveSummary' as const, label: 'Kotak Ringkasan Statistik' },
                  { key: 'showSignatures' as const, label: 'Kolom Pengesahan & Tanda Tangan' },
                ].map((opt) => (
                  <label key={opt.key} className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#FAF9F5] border-[1.5px] border-[#141418]/20 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(settings[opt.key])}
                      onChange={(e) => updateSettings({ [opt.key]: e.target.checked })}
                      className="w-4 h-4 accent-[#141418]"
                    />
                    <span className="text-xs font-bold text-[#141418]">{opt.label}</span>
                  </label>
                ))}
              </div>
            </section>
          )}

          {/* STEP 4: PENGESAHAN (Shared Per School!) */}
          {activeStep === 'pengesahan' && (
            <section data-aos="fade-up" data-aos-duration="600" className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-5 space-y-4 shadow-[3px_3px_0px_#141418]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-extrabold text-[#141418]">Titimangsa &amp; Penandatangan</h2>
                  <p className="text-[12px] font-medium text-[#52525B]">Berlaku serentak untuk seluruh dokumen di {schoolNameOfficial}.</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const fresh = getDefaultDokumenSettings(schoolId, activeCounselor);
                    updateSettings({
                      titimangsaCity: fresh.titimangsaCity,
                      titimangsaDate: fresh.titimangsaDate,
                      headmasterName: fresh.headmasterName,
                      headmasterNip: fresh.headmasterNip,
                      counselorName: fresh.counselorName,
                      counselorNip: fresh.counselorNip,
                    });
                    showToast('Data pengesahan disinkronkan dari pengaturan sekolah.', 'success');
                  }}
                  className="px-3 py-2 rounded-xl bg-[#FAF9F5] hover:bg-[#FFF4CC] border-2 border-[#141418] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Sinkronkan Sekolah</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-[#52525B] block mb-1">Kota Titimangsa</label>
                  <input type="text" value={settings.titimangsaCity} onChange={(e) => updateSettings({ titimangsaCity: e.target.value })} className="w-full px-3 py-2 rounded-xl text-xs font-bold" />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-[#52525B] block mb-1">Tanggal Titimangsa</label>
                  <input type="text" value={settings.titimangsaDate} onChange={(e) => updateSettings({ titimangsaDate: e.target.value })} className="w-full px-3 py-2 rounded-xl text-xs font-bold" />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-[#FAF9F5] border-[1.6px] border-[#141418] space-y-2.5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#141418]">Pejabat Mengetahui (Kepala Sekolah)</h3>
                  <input type="text" value={settings.headmasterTitle} onChange={(e) => updateSettings({ headmasterTitle: e.target.value })} placeholder="Mengetahui, Kepala Sekolah" className="w-full px-3 py-2 rounded-xl text-xs font-semibold" />
                  <input type="text" value={settings.headmasterName} onChange={(e) => updateSettings({ headmasterName: e.target.value })} placeholder="Nama Kepala Sekolah" className="w-full px-3 py-2 rounded-xl text-xs font-bold" />
                  <input type="text" value={settings.headmasterNip} onChange={(e) => updateSettings({ headmasterNip: e.target.value })} placeholder="NIP Kepala Sekolah" className="w-full px-3 py-2 rounded-xl text-xs font-mono" />
                </div>

                <div className="p-3.5 rounded-xl bg-[#FAF9F5] border-[1.6px] border-[#141418] space-y-2.5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#141418]">Guru Pembimbing BK</h3>
                  <input type="text" value={settings.counselorTitle} onChange={(e) => updateSettings({ counselorTitle: e.target.value })} placeholder="Guru Pembimbing BK" className="w-full px-3 py-2 rounded-xl text-xs font-semibold" />
                  <input type="text" value={settings.counselorName} onChange={(e) => updateSettings({ counselorName: e.target.value })} placeholder="Nama Guru BK" className="w-full px-3 py-2 rounded-xl text-xs font-bold" />
                  <input type="text" value={settings.counselorNip} onChange={(e) => updateSettings({ counselorNip: e.target.value })} placeholder="NIP Guru BK" className="w-full px-3 py-2 rounded-xl text-xs font-mono" />
                </div>
              </div>
            </section>
          )}

          {/* STEP 5: PRATINJAU KERTAS STANDAR DINAS */}
          {activeStep === 'pratinjau' && (
            <section data-aos="fade-up" data-aos-duration="600" className="space-y-3">
              <div className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-7 shadow-[4px_4px_0px_#141418] space-y-4">
                {/* Kop Surat Live Preview */}
                {settings.showLetterhead && (
                  <div className={`pb-3 ${settings.showDoubleLine ? 'border-b-[3px] border-double border-[#141418]' : 'border-b-2 border-[#141418]'}`}>
                    <div className="flex items-center justify-between gap-3">
                      {settings.showLogo ? (
                        <div className="w-12 h-12 shrink-0 flex items-center justify-center">
                          <KabupatenLogo size={44} />
                        </div>
                      ) : <span className="w-8" />}
                      <div className="text-center min-w-0 flex-1 leading-snug">
                        <p className="text-[10px] sm:text-[11px] font-bold uppercase text-[#141418]">Pemerintah Kabupaten Semarang</p>
                        <p className="text-[10px] sm:text-[11px] font-bold uppercase text-[#141418]">Dinas Pendidikan, Kebudayaan, Kepemudaan dan Olahraga</p>
                        <p className="text-[14px] sm:text-[17px] font-extrabold uppercase text-[#141418] tracking-tight">{schoolNameOfficial}</p>
                        <p className="text-[9.5px] sm:text-[10.5px] text-[#52525B]">{schoolConfig.schoolAddress}{schoolConfig.npsn ? ` • NPSN: ${schoolConfig.npsn}` : ''}</p>
                      </div>
                      {settings.showLogo ? (
                        <div className="w-12 h-12 shrink-0 flex items-center justify-center">
                          <SchoolLogo size={44} />
                        </div>
                      ) : <span className="w-8" />}
                    </div>
                  </div>
                )}

                {/* Document Title */}
                <div className="text-center space-y-0.5">
                  <h2 className="text-[14px] sm:text-[16px] font-extrabold text-[#141418] uppercase tracking-tight">
                    {previewData.title}
                  </h2>
                  <p className="text-[11.5px] font-semibold text-[#3F3F46]">{previewData.subtitle}</p>
                  {settings.showDocumentNumber && settings.customDocNumber && (
                    <p className="font-mono text-[10.5px] text-[#52525B]">Nomor: {settings.customDocNumber}</p>
                  )}
                </div>

                {/* Summary KPIs */}
                {settings.showExecutiveSummary && previewData.kpis.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    {previewData.kpis.map((k) => (
                      <div key={k.label} className="p-2 rounded-xl bg-[#FAF9F5] border-[1.5px] border-[#141418]">
                        <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block">{k.label}</span>
                        <span className="text-sm font-extrabold text-[#141418] tabular-nums">{k.value}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Preview Table */}
                <div className="overflow-x-auto border-[1.6px] border-[#141418] rounded-xl">
                  <table>
                    <thead>
                      <tr>
                        {previewData.headers.map((h) => (
                          <th key={h} className="px-3 py-2 text-left">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {previewData.rows.length === 0 ? (
                        <tr>
                          <td colSpan={previewData.headers.length} className="px-3 py-6 text-center text-xs font-medium text-[#52525B]">
                            Tidak ada data untuk filter ini. Coba ubah rentang tanggal atau kelas di langkah 2. Filter Data.
                          </td>
                        </tr>
                      ) : (
                        previewData.rows.map((r, ri) => (
                          <tr key={ri}>
                            {r.map((cell, ci) => (
                              <td key={ci} className="px-3 py-2 text-xs font-medium">{cell}</td>
                            ))}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Signatures Preview */}
                {settings.showSignatures && (
                  <div className="pt-4 grid grid-cols-2 gap-6 text-xs text-[#141418]">
                    <div>
                      <p className="whitespace-pre-line">{settings.headmasterTitle}</p>
                      <div className="h-12" />
                      <p className="font-extrabold underline">{settings.headmasterName || '-'}</p>
                      <p className="font-mono text-[10.5px]">{settings.headmasterNip || '-'}</p>
                    </div>
                    <div className="text-right sm:text-left sm:pl-10">
                      <p>{settings.titimangsaCity}, {settings.titimangsaDate}</p>
                      <p className="whitespace-pre-line">{settings.counselorTitle}</p>
                      <div className="h-12" />
                      <p className="font-extrabold underline">{settings.counselorName || '-'}</p>
                      <p className="font-mono text-[10.5px]">{settings.counselorNip || '-'}</p>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Bottom Step Navigation Bar */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <button
          type="button"
          disabled={currentStepIdx === 0}
          onClick={() => setActiveStep(STEPS[Math.max(0, currentStepIdx - 1)].id)}
          className="min-h-[44px] px-4 rounded-xl bg-white border-2 border-[#141418] text-xs font-extrabold text-[#141418] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Sebelumnya</span>
        </button>

        {currentStepIdx < STEPS.length - 1 ? (
          <button
            type="button"
            onClick={() => setActiveStep(STEPS[Math.min(STEPS.length - 1, currentStepIdx + 1)].id)}
            className="min-h-[44px] px-5 rounded-xl bg-[#141418] text-white border-2 border-[#141418] shadow-[2px_2px_0px_#FFC224] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span>Lanjut: {STEPS[currentStepIdx + 1].label}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => executeExport('download')}
            className="min-h-[44px] px-5 rounded-xl bg-[#FFC224] hover:bg-[#FFB700] text-[#141418] border-2 border-[#141418] shadow-[2px_2px_0px_#141418] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Unduh PDF Standar Dinas</span>
          </button>
        )}
      </div>
    </div>
  );
}
