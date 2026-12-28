import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ChevronRight,
  ClipboardCheck,
  Database,
  Download,
  FileBarChart,
  FileSpreadsheet,
  FileText,
  HeartHandshake,
  Home,
  Mail,
  Search,
  UserCheck,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { CARD_SHAPE_MORPH_VARIANTS, SHAPE_MORPH_EASE } from '../utils/shapeMorph';
import {
  ActiveRoleMode,
  CounselingService,
  Counselor,
  ProgramEvaluation,
  Student,
  StudentAchievement,
  ViolationRecord,
} from '../types';
import {
  downloadRekapHomeVisitPDF,
  downloadRekapLayananPerSiswaPDF,
  downloadRekapSemuaLayananPDF,
} from '../utils/pdfGenerator';
import { StudioPdfTemplateType } from '../utils/studioPdfGenerator';
import { exportAllSummaryPDF, LiveAppDataInput } from '../utils/backupRestore';
import { showToast } from '../utils/toast';
import { getSchoolConfig } from '../utils/schoolConfig';
import { getNormalizedRole } from '../utils/accessControl';
import AbsensiView from './AbsensiView';
import JurnalHarianView from './JurnalHarianView';
import EvaluasiProgramView from './EvaluasiProgramView';
import RekapSemesterView from './RekapSemesterView';
import StudioPdfMakerView from './StudioPdfMakerView';
import PanggilanOrangTuaView from './PanggilanOrangTuaView';

export type PusatBerkasDocId =
  | 'rekap-absensi'
  | 'rekap-jurnal'
  | 'evaluasi-program'
  | 'rekap-layanan'
  | 'rekap-layanan-siswa'
  | 'rekap-semester'
  | 'rekap-home-visit'
  | 'studio-laporan'
  | 'surat-panggilan'
  | 'ringkasan-lengkap';

export interface PusatBerkasPreset {
  docId: PusatBerkasDocId;
  className?: string;
  startDate?: string;
  endDate?: string;
  templateId?: StudioPdfTemplateType;
  studentId?: string;
  searchQuery?: string;
}

interface PusatBerkasViewProps {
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
  preset?: PusatBerkasPreset | null;
  onClearPreset?: () => void;
  liveBackupState?: LiveAppDataInput;
  onNavigateToTab?: (tab: string, query?: string) => void;
  onSaveEvaluation?: (evaluation: ProgramEvaluation) => void;
  onDeleteEvaluation?: (id: string) => void;
  onSaveServiceEvaluation?: (evaluation: ProgramEvaluation) => void;
  onDeleteServiceEvaluation?: (id: string) => void;
  onEvaluateService?: (service: CounselingService) => void;
  onAddActivityLog?: (
    title: string,
    description: string,
    studentName: string,
    studentClass: string,
    type: 'attendance'
  ) => void;
  onAttendanceChanged?: () => void;
  onSyncAttendanceViolations?: (
    records: any[],
    date: string,
    className: string,
    pointWeight: number
  ) => number;
}

interface DocCatalogItem {
  id: PusatBerkasDocId;
  title: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
  iconBg: string;
}

interface DocGroup {
  key: 'kehadiran' | 'jurnal' | 'layanan-bk' | 'lainnya';
  label: string;
  items: DocCatalogItem[];
}

function isNonBkOnlyTeacher(counselor?: Counselor | null): boolean {
  if (!counselor) return false;
  const normalized = getNormalizedRole(counselor);
  if (normalized === 'SUPER_ADMIN' || normalized === 'ADMIN_SEKOLAH' || normalized === 'GURU_BK') {
    const raw = `${counselor.role || ''} ${counselor.jabatan || ''}`.toLowerCase();
    const mentionsNonBk =
      raw.includes('guru_mapel') ||
      raw.includes('guru mapel') ||
      raw.includes('guru_piket') ||
      raw.includes('guru piket') ||
      raw.includes('wali_kelas') ||
      raw.includes('wali kelas');
    const mentionsBkOrAdmin =
      raw.includes('bk') ||
      raw.includes('konsel') ||
      raw.includes('admin') ||
      raw.includes('koordinator') ||
      raw.includes('kepala');
    return mentionsNonBk && !mentionsBkOrAdmin;
  }
  return false;
}

function getTodayYmd(): string {
  return new Date().toISOString().split('T')[0];
}

function getFirstDayOfYearYmd(): string {
  const now = new Date();
  return new Date(now.getFullYear(), 0, 1).toISOString().split('T')[0];
}

function getFirstDayOfMonthYmd(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
}

const DOC_GROUPS: DocGroup[] = [
  {
    key: 'kehadiran',
    label: 'Kehadiran',
    items: [
      {
        id: 'rekap-absensi',
        title: 'Rekap Absensi Kelas',
        desc: 'PDF rekap kehadiran siswa per kelas dan rentang tanggal',
        icon: FileSpreadsheet,
        iconBg: 'bg-[#E7FBF0] text-[#05603A]',
      },
    ],
  },
  {
    key: 'jurnal',
    label: 'Jurnal',
    items: [
      {
        id: 'rekap-jurnal',
        title: 'Rekap Jurnal Harian',
        desc: 'PDF daftar jurnal kegiatan dalam rentang tanggal tertentu',
        icon: BookOpen,
        iconBg: 'bg-[#E8F0FF] text-[#143B9E]',
      },
    ],
  },
  {
    key: 'layanan-bk',
    label: 'Layanan BK',
    items: [
      {
        id: 'evaluasi-program',
        title: 'Evaluasi Program BK',
        desc: 'Laporan resmi evaluasi layanan dan ketercapaian program BK',
        icon: ClipboardCheck,
        iconBg: 'bg-[#FFE6F2] text-[#9E1053]',
      },
      {
        id: 'rekap-layanan',
        title: 'Rekap Semua Layanan BK',
        desc: 'PDF daftar sesi bimbingan, konseling, dan dukungan sistem',
        icon: HeartHandshake,
        iconBg: 'bg-[#E6F4F1] text-[#00685f]',
      },
      {
        id: 'rekap-layanan-siswa',
        title: 'Rekap Layanan per Siswa',
        desc: 'PDF riwayat layanan BK khusus satu siswa terpilih',
        icon: UserCheck,
        iconBg: 'bg-[#FFF4CC] text-[#7A5300]',
      },
      {
        id: 'rekap-semester',
        title: 'Rekap Semester BK',
        desc: 'PDF rekap total layanan per semester dan tahun ajaran',
        icon: Calendar,
        iconBg: 'bg-[#ECEAE2] text-[#141418]',
      },
      {
        id: 'rekap-home-visit',
        title: 'Rekap Home Visit',
        desc: 'Buku register kunjungan rumah berdasarkan tanggal dan kelas',
        icon: Home,
        iconBg: 'bg-[#E6F9FC] text-[#0B5D6B]',
      },
      {
        id: 'studio-laporan',
        title: 'Laporan Periodik & Register',
        desc: '7 templat PDF resmi: agenda, pilar, kasus, prestasi, matriks',
        icon: FileBarChart,
        iconBg: 'bg-[#FFF0EC] text-[#B42318]',
      },
    ],
  },
  {
    key: 'lainnya',
    label: 'Lainnya',
    items: [
      {
        id: 'surat-panggilan',
        title: 'Surat Panggilan Orang Tua',
        desc: 'Cetak surat undangan resmi dan berita acara kehadiran',
        icon: Mail,
        iconBg: 'bg-[#FAF9F5] text-[#141418]',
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

export default function PusatBerkasView({
  students,
  services,
  violations,
  achievements = [],
  homeVisits = [],
  programEvaluations = [],
  serviceEvaluations = [],
  activeCounselor,
  allCounselors = [],
  activeRole,
  preset,
  onClearPreset,
  liveBackupState,
  onNavigateToTab,
  onSaveEvaluation,
  onDeleteEvaluation,
  onSaveServiceEvaluation,
  onDeleteServiceEvaluation,
  onEvaluateService,
  onAddActivityLog,
  onAttendanceChanged,
  onSyncAttendanceViolations,
}: PusatBerkasViewProps) {
  const [activeDoc, setActiveDoc] = useState<PusatBerkasDocId | null>(preset?.docId || null);
  const [activePreset, setActivePreset] = useState<PusatBerkasPreset | null>(preset || null);

  // Sync incoming preset (when navigating from a module's "Cetak" button or redirected route)
  useEffect(() => {
    if (preset?.docId) {
      setActiveDoc(preset.docId);
      setActivePreset(preset);
    }
  }, [preset]);

  const hideLayananGroup = useMemo(() => isNonBkOnlyTeacher(activeCounselor), [activeCounselor]);

  const visibleGroups = useMemo(
    () => DOC_GROUPS.filter((g) => (g.key === 'layanan-bk' ? !hideLayananGroup : true)),
    [hideLayananGroup]
  );

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    (students || []).forEach((s) => {
      if (s?.class && !s.isDeleted) set.add(s.class.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [students]);

  const schoolConfig = getSchoolConfig(activeCounselor?.schoolId);

  // State for lightweight filter views that directly invoke existing PDF generators
  const [layananStartDate, setLayananStartDate] = useState<string>(
    preset?.startDate || getFirstDayOfYearYmd()
  );
  const [layananEndDate, setLayananEndDate] = useState<string>(preset?.endDate || getTodayYmd());
  const [layananClass, setLayananClass] = useState<string>(preset?.className || 'semua');
  const [layananSearch, setLayananSearch] = useState<string>(preset?.searchQuery || '');

  const [studentQuery, setStudentQuery] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    preset?.studentId || students[0]?.id || ''
  );

  const [hvStartDate, setHvStartDate] = useState<string>(preset?.startDate || getFirstDayOfYearYmd());
  const [hvEndDate, setHvEndDate] = useState<string>(preset?.endDate || getTodayYmd());
  const [hvClass, setHvClass] = useState<string>(preset?.className || 'semua');

  useEffect(() => {
    if (!preset) return;
    if (preset.startDate) {
      setLayananStartDate(preset.startDate);
      setHvStartDate(preset.startDate);
    }
    if (preset.endDate) {
      setLayananEndDate(preset.endDate);
      setHvEndDate(preset.endDate);
    }
    if (preset.className) {
      setLayananClass(preset.className);
      setHvClass(preset.className);
    }
    if (preset.searchQuery !== undefined) {
      setLayananSearch(preset.searchQuery);
    }
    if (preset.studentId) {
      setSelectedStudentId(preset.studentId);
    }
  }, [preset]);

  const handleOpenDoc = (docId: PusatBerkasDocId) => {
    setActiveDoc(docId);
    setActivePreset({ docId });
  };

  const handleBackToCatalog = () => {
    setActiveDoc(null);
    setActivePreset(null);
    onClearPreset?.();
  };

  const activeDocMeta = useMemo(() => {
    for (const g of DOC_GROUPS) {
      const found = g.items.find((i) => i.id === activeDoc);
      if (found) return found;
    }
    return null;
  }, [activeDoc]);

  // Filtered services for `rekap-layanan`
  const filteredServicesForPdf = useMemo(() => {
    const q = layananSearch.trim().toLowerCase();
    return (services || []).filter((srv) => {
      if (layananStartDate && srv.date && srv.date < layananStartDate) return false;
      if (layananEndDate && srv.date && srv.date > layananEndDate) return false;
      if (layananClass !== 'semua') {
        const clsNorm = layananClass.trim().toLowerCase();
        const legacyClass = String(
          (srv as any).targetClass || (srv.specificDetails as any)?.targetClass || (srv.specificDetails as any)?.className || ''
        )
          .trim()
          .toLowerCase();
        const hasClass =
          (srv.students || []).some((st) => String(st.class || '').trim().toLowerCase() === clsNorm) ||
          legacyClass === clsNorm;
        if (!hasClass) return false;
      }
      if (q) {
        const hay = `${srv.serviceType || ''} ${srv.problem || ''} ${srv.counselorName || ''} ${(srv.students || [])
          .map((st) => `${st.name} ${st.class}`)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [services, layananStartDate, layananEndDate, layananClass, layananSearch]);

  // Filtered students for `rekap-layanan-siswa`
  const matchingStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    return (students || [])
      .filter((s) => !s?.isDeleted)
      .filter((s) => {
        if (!q) return true;
        return `${s.name || ''} ${s.class || ''} ${s.nisn || ''}`.toLowerCase().includes(q);
      })
      .slice(0, 60);
  }, [students, studentQuery]);

  const selectedStudent = useMemo(
    () => (students || []).find((s) => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const selectedStudentServices = useMemo(() => {
    if (!selectedStudent) return [];
    return (services || []).filter((srv) =>
      (srv.students || []).some(
        (s) =>
          s.id === selectedStudent.id ||
          (s.name || '').toLowerCase() === (selectedStudent.name || '').toLowerCase()
      )
    );
  }, [services, selectedStudent]);

  // Filtered home visits for `rekap-home-visit`
  const filteredHomeVisitsForPdf = useMemo(() => {
    return (homeVisits || []).filter((v) => {
      if (hvStartDate && v?.date && v.date < hvStartDate) return false;
      if (hvEndDate && v?.date && v.date > hvEndDate) return false;
      if (hvClass !== 'semua') {
        const clsNorm = hvClass.trim().toLowerCase();
        if (String(v?.studentClass || v?.class || '').trim().toLowerCase() !== clsNorm) return false;
      }
      return true;
    });
  }, [homeVisits, hvStartDate, hvEndDate, hvClass]);

  // ---------------------------------------------------------------------------
  // VIEW 1 & 2 WITH SMOOTH SHAPE MORPH TRANSITION
  // ---------------------------------------------------------------------------
  return (
    <AnimatePresence mode="wait" initial={false}>
      {!activeDoc ? (
      <motion.div
        key="pusat-berkas-catalog"
        variants={CARD_SHAPE_MORPH_VARIANTS}
        initial="initial"
        animate="animate"
        exit="exit"
        transition={{ duration: 0.22, ease: SHAPE_MORPH_EASE }}
        className="space-y-5 pb-[110px] md:pb-8"
      >
        {/* Flat Header */}
        <div className="bg-white border-2 border-[#141418] rounded-2xl p-4 flex items-center gap-3 shadow-[3px_3px_0px_#141418]">
          <span className="w-10 h-10 rounded-xl bg-[#00685f] text-white border-2 border-[#141418] flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h1
              className="text-[19px] font-extrabold text-[#141418] leading-tight tracking-[-0.02em]"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
            >
              Pusat Berkas
            </h1>
            <p className="text-[12px] font-semibold text-[#52525B] mt-0.5">
              Semua dokumen resmi di satu tempat
            </p>
          </div>
        </div>

        {/* Grouped Tight Row Lists */}
        <div className="space-y-4">
          {visibleGroups.map((group) => (
            <section key={group.key} data-aos="fade-up" data-aos-duration="600" className="space-y-1.5">
              <h2 className="font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#52525B] px-1">
                {group.label}
              </h2>
              <div
                className={
                  group.items.length > 1
                    ? 'bg-white border-2 border-[#141418] rounded-2xl divide-y-2 divide-[#141418]/15 overflow-hidden shadow-[3px_3px_0px_#141418] lg:grid lg:grid-cols-2 lg:gap-2.5 lg:bg-transparent lg:border-0 lg:shadow-none lg:divide-y-0 lg:overflow-visible'
                    : 'bg-white border-2 border-[#141418] rounded-2xl overflow-hidden shadow-[3px_3px_0px_#141418]'
                }
              >
                {group.items.map((item) => {
                  const IconComp = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-gsap-card
                      onClick={() => handleOpenDoc(item.id)}
                      className={`w-full px-3.5 py-3 flex items-center gap-3 text-left bg-white hover:bg-[#FAF9F5] active:bg-[#FFF4CC] transition-colors cursor-pointer ${
                        group.items.length > 1
                          ? 'lg:border-2 lg:border-[#141418] lg:rounded-2xl lg:shadow-[2px_2px_0px_#141418]'
                          : ''
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-xl border-2 border-[#141418] flex items-center justify-center shrink-0 ${item.iconBg}`}
                      >
                        <IconComp className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-extrabold text-[#141418] leading-tight truncate">
                          {item.title}
                        </p>
                        <p className="text-[11.5px] font-medium text-[#52525B] leading-snug truncate mt-0.5">
                          {item.desc}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#141418] shrink-0" />
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </motion.div>
      ) : (
    <motion.div
      key={`pusat-berkas-doc-${activeDoc}`}
      variants={CARD_SHAPE_MORPH_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={{ duration: 0.22, ease: SHAPE_MORPH_EASE }}
      className="space-y-4 pb-[110px] md:pb-8"
    >
      {/* Compact Back Header */}
      <div className="bg-white border-2 border-[#141418] rounded-2xl px-3.5 py-3 flex items-center justify-between gap-2.5 shadow-[2px_2px_0px_#141418]">
        <button
          type="button"
          onClick={handleBackToCatalog}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FAF9F5] hover:bg-[#FFF4CC] border-2 border-[#141418] text-[12px] font-extrabold text-[#141418] cursor-pointer shrink-0 active:translate-y-[1px]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Pusat Berkas</span>
        </button>
        <div className="min-w-0 text-right">
          <p className="text-[13px] font-extrabold text-[#141418] truncate leading-tight">
            {activeDocMeta?.title || 'Cetak Dokumen'}
          </p>
          <p className="text-[10.5px] font-semibold text-[#52525B] truncate">
            {schoolConfig.schoolName}
          </p>
        </div>
      </div>

      {/* 1. REKAP ABSENSI (Reuses exact AbsensiView recap state + downloadAttendanceRecapPDF) */}
      {activeDoc === 'rekap-absensi' && (
        <AbsensiView
          key={`pb-absensi-${activeCounselor?.schoolId || ''}-${activePreset?.className || ''}-${activePreset?.startDate || ''}`}
          students={students}
          activeCounselor={activeCounselor}
          activeRole={activeRole}
          embeddedRecapOnly
          initialRecapClass={activePreset?.className}
          initialRecapStart={activePreset?.startDate}
          initialRecapEnd={activePreset?.endDate}
          onAddActivityLog={onAddActivityLog || (() => {})}
          onAttendanceChanged={onAttendanceChanged}
          onSyncAttendanceViolations={onSyncAttendanceViolations}
        />
      )}

      {/* 2. REKAP JURNAL RENTANG TANGGAL (Reuses exact JurnalHarianView handler + downloadJournalRangePDF) */}
      {activeDoc === 'rekap-jurnal' && (
        <JurnalHarianView
          key={`pb-jurnal-${activeCounselor?.schoolId || ''}-${activePreset?.startDate || ''}`}
          activeCounselor={activeCounselor}
          activeRole={activeRole}
          services={services}
          violations={violations}
          students={students}
          embeddedPdfOnly
          initialRangeStart={activePreset?.startDate || getFirstDayOfMonthYmd()}
          initialRangeEnd={activePreset?.endDate || getTodayYmd()}
        />
      )}

      {/* 3. EVALUASI PROGRAM BK (Exact EvaluasiProgramView with Program & PDF tab preselected) */}
      {activeDoc === 'evaluasi-program' && (
        <EvaluasiProgramView
          evaluations={programEvaluations}
          serviceEvaluations={serviceEvaluations}
          services={services}
          students={students}
          activeCounselor={activeCounselor}
          initialTab="program"
          onSaveEvaluation={onSaveEvaluation || (() => {})}
          onDeleteEvaluation={onDeleteEvaluation || (() => {})}
          onSaveServiceEvaluation={onSaveServiceEvaluation}
          onDeleteServiceEvaluation={onDeleteServiceEvaluation}
          onEvaluateService={onEvaluateService}
          onBack={handleBackToCatalog}
        />
      )}

      {/* 4. REKAP SEMUA LAYANAN (Exact downloadRekapSemuaLayananPDF) */}
      {activeDoc === 'rekap-layanan' && (
        <div className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-5 space-y-4 shadow-[3px_3px_0px_#141418]">
          <div>
            <h2 className="text-[16px] font-extrabold text-[#141418]">Rekap Semua Layanan BK</h2>
            <p className="text-[12px] font-medium text-[#52525B] mt-0.5">
              Unduh PDF daftar layanan bimbingan, konseling, dan dukungan sistem sesuai filter.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#52525B] block">
                Mulai Tanggal
              </label>
              <input
                type="date"
                value={layananStartDate}
                onChange={(e) => setLayananStartDate(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-bold text-[#141418]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#52525B] block">
                Sampai Tanggal
              </label>
              <input
                type="date"
                value={layananEndDate}
                onChange={(e) => setLayananEndDate(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-bold text-[#141418]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#52525B] block">
                Kelas
              </label>
              <select
                value={layananClass}
                onChange={(e) => setLayananClass(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-bold text-[#141418]"
              >
                <option value="semua">Semua Kelas</option>
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#52525B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={layananSearch}
              onChange={(e) => setLayananSearch(e.target.value)}
              placeholder="Filter kata kunci topik, jenis layanan, atau nama siswa (opsional)"
              className="w-full pl-9 pr-3 py-2 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-semibold text-[#141418]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t-2 border-[#141418]/10">
            <span className="text-xs font-bold text-[#3d4947]">
              Ditemukan <strong className="text-[#141418]">{filteredServicesForPdf.length}</strong> sesi layanan
            </span>
            <button
              type="button"
              onClick={() => {
                if (filteredServicesForPdf.length === 0) {
                  showToast('Tidak ada data layanan untuk diekspor ke PDF.', 'warning');
                  return;
                }
                const infoParts = [`${layananStartDate} s.d. ${layananEndDate}`];
                if (layananClass !== 'semua') infoParts.push(`Kelas ${layananClass}`);
                if (layananSearch.trim()) infoParts.push(`Cari: ${layananSearch.trim()}`);
                downloadRekapSemuaLayananPDF({
                  services: filteredServicesForPdf,
                  filterInfo: infoParts.join(' • '),
                  counselorOverride: activeCounselor,
                });
              }}
              className="px-4 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] shadow-[2px_2px_0px_#141418] rounded-xl text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer active:translate-y-[1px] active:shadow-none"
            >
              <Download className="w-4 h-4" />
              <span>Unduh PDF Rekap Layanan</span>
            </button>
          </div>
        </div>
      )}

      {/* 5. REKAP LAYANAN PER SISWA (Exact downloadRekapLayananPerSiswaPDF) */}
      {activeDoc === 'rekap-layanan-siswa' && (
        <div className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-5 space-y-4 shadow-[3px_3px_0px_#141418]">
          <div>
            <h2 className="text-[16px] font-extrabold text-[#141418]">Rekap Layanan per Siswa</h2>
            <p className="text-[12px] font-medium text-[#52525B] mt-0.5">
              Pilih satu siswa untuk mencetak riwayat lengkap layanan BK siswa tersebut.
            </p>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#52525B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={studentQuery}
              onChange={(e) => setStudentQuery(e.target.value)}
              placeholder="Cari nama siswa, kelas, atau NISN..."
              className="w-full pl-9 pr-3 py-2 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-semibold text-[#141418]"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#52525B] block">
              Pilih Siswa
            </label>
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="w-full px-3 py-2.5 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-bold text-[#141418]"
            >
              {matchingStudents.length === 0 ? (
                <option value="">Tidak ada siswa cocok</option>
              ) : (
                matchingStudents.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name} — {st.class}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t-2 border-[#141418]/10">
            <span className="text-xs font-bold text-[#3d4947]">
              {selectedStudent ? (
                <>
                  <strong className="text-[#141418]">{selectedStudentServices.length}</strong> sesi tercatat untuk{' '}
                  <strong className="text-[#141418]">{selectedStudent.name}</strong>
                </>
              ) : (
                'Pilih siswa terlebih dahulu'
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                if (!selectedStudent) {
                  showToast('Silakan pilih nama siswa terlebih dahulu.', 'warning');
                  return;
                }
                downloadRekapLayananPerSiswaPDF({
                  student: selectedStudent,
                  services: selectedStudentServices,
                  counselorOverride: activeCounselor,
                });
              }}
              className="px-4 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] shadow-[2px_2px_0px_#141418] rounded-xl text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer active:translate-y-[1px] active:shadow-none"
            >
              <Download className="w-4 h-4" />
              <span>Unduh PDF Siswa Ini</span>
            </button>
          </div>
        </div>
      )}

      {/* 6. REKAP SEMESTER (Exact RekapSemesterView) */}
      {activeDoc === 'rekap-semester' && (
        <RekapSemesterView
          services={services}
          activeCounselor={activeCounselor}
          students={students}
          onBack={handleBackToCatalog}
        />
      )}

      {/* 7. REKAP HOME VISIT (Exact downloadRekapHomeVisitPDF) */}
      {activeDoc === 'rekap-home-visit' && (
        <div className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-5 space-y-4 shadow-[3px_3px_0px_#141418]">
          <div>
            <h2 className="text-[16px] font-extrabold text-[#141418]">Rekap Home Visit</h2>
            <p className="text-[12px] font-medium text-[#52525B] mt-0.5">
              Unduh buku register kunjungan rumah dalam rentang tanggal dan kelas pilihan.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#52525B] block">
                Mulai Tanggal
              </label>
              <input
                type="date"
                value={hvStartDate}
                onChange={(e) => setHvStartDate(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-bold text-[#141418]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#52525B] block">
                Sampai Tanggal
              </label>
              <input
                type="date"
                value={hvEndDate}
                onChange={(e) => setHvEndDate(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-bold text-[#141418]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#52525B] block">
                Kelas
              </label>
              <select
                value={hvClass}
                onChange={(e) => setHvClass(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-bold text-[#141418]"
              >
                <option value="semua">Semua Kelas</option>
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t-2 border-[#141418]/10">
            <span className="text-xs font-bold text-[#3d4947]">
              Ditemukan <strong className="text-[#141418]">{filteredHomeVisitsForPdf.length}</strong> kunjungan rumah
            </span>
            <button
              type="button"
              onClick={() => {
                downloadRekapHomeVisitPDF({
                  startDate: hvStartDate,
                  endDate: hvEndDate,
                  selectedClass: hvClass,
                  homeVisits: filteredHomeVisitsForPdf,
                  activeCounselor,
                });
              }}
              className="px-4 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] shadow-[2px_2px_0px_#141418] rounded-xl text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer active:translate-y-[1px] active:shadow-none"
            >
              <Download className="w-4 h-4" />
              <span>Unduh PDF Rekap Home Visit</span>
            </button>
          </div>
        </div>
      )}

      {/* 8. STUDIO LAPORAN PERIODIK & REGISTER (Exact StudioPdfMakerView with 7 existing templates) */}
      {activeDoc === 'studio-laporan' && (
        <StudioPdfMakerView
          key={`pb-studio-${activePreset?.templateId || 'default'}-${activePreset?.className || ''}`}
          students={students}
          services={services}
          violations={violations}
          achievements={achievements}
          homeVisits={homeVisits}
          activeCounselor={activeCounselor}
          allCounselors={allCounselors}
          initialTemplateId={activePreset?.templateId}
          initialClass={activePreset?.className}
          initialStartDate={activePreset?.startDate}
          initialEndDate={activePreset?.endDate}
          onNavigateToTab={onNavigateToTab}
        />
      )}

      {/* 9. SURAT PANGGILAN ORANG TUA (Exact PanggilanOrangTuaView) */}
      {activeDoc === 'surat-panggilan' && (
        <PanggilanOrangTuaView students={students} activeCounselor={activeCounselor} />
      )}

      {/* 10. RINGKASAN LENGKAP DATA BK (Exact exportAllSummaryPDF) */}
      {activeDoc === 'ringkasan-lengkap' && (
        <div className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-5 space-y-4 shadow-[3px_3px_0px_#141418]">
          <div>
            <h2 className="text-[16px] font-extrabold text-[#141418]">Ringkasan Lengkap Data BK</h2>
            <p className="text-[12px] font-medium text-[#52525B] mt-0.5">
              Unduh PDF resmi yang merangkum jumlah seluruh data administrasi sekolah Anda saat ini.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center tabular-nums">
            <div className="p-2.5 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl">
              <span className="text-[10px] font-bold uppercase text-[#52525B] block">Siswa</span>
              <span className="text-lg font-extrabold text-[#141418]">{students.length}</span>
            </div>
            <div className="p-2.5 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl">
              <span className="text-[10px] font-bold uppercase text-[#52525B] block">Layanan</span>
              <span className="text-lg font-extrabold text-[#141418]">{services.length}</span>
            </div>
            <div className="p-2.5 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl">
              <span className="text-[10px] font-bold uppercase text-[#52525B] block">Kasus</span>
              <span className="text-lg font-extrabold text-[#141418]">{violations.length}</span>
            </div>
            <div className="p-2.5 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl">
              <span className="text-[10px] font-bold uppercase text-[#52525B] block">Home Visit</span>
              <span className="text-lg font-extrabold text-[#141418]">{homeVisits.length}</span>
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t-2 border-[#141418]/10">
            <button
              type="button"
              onClick={() => {
                try {
                  const res = exportAllSummaryPDF(activeCounselor, liveBackupState || {
                    students,
                    violations,
                    services,
                    achievements,
                    homeVisits,
                    programEvaluations,
                    serviceEvaluations,
                    allCounselors,
                  });
                  showToast(`PDF ringkasan berhasil diunduh: ${res.fileName}`, 'success');
                } catch (err: any) {
                  showToast(`Gagal mengunduh PDF: ${err?.message || String(err)}`, 'error');
                }
              }}
              className="px-4 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] shadow-[2px_2px_0px_#141418] rounded-xl text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer active:translate-y-[1px] active:shadow-none"
            >
              <Download className="w-4 h-4" />
              <span>Unduh PDF Ringkasan Lengkap</span>
            </button>
          </div>
        </div>
      )}
    </motion.div>
      )}
    </AnimatePresence>
  );
}
