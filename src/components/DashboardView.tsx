import { useState, useMemo, useEffect } from 'react';
import {
  Student,
  ViolationRecord,
  CounselingService,
  ActivityLog,
  StudentAchievement,
  Counselor,
  ProgramEvaluation,
  BKJournalEntry,
  ActiveRoleMode,
} from '../types';
import { getCloudCollectionData, subscribeCloudCollection } from '../utils/firestoreSync';
import { isRealNonDummyService, isRealNonDummyViolation } from '../utils/purgeDummyData';
import {
  formatCompactRujukanTime,
  getRujukanCategoryLabel,
  getRujukanItemStatus,
  getRujukanSpecificBehaviors,
  getViolationSortMs,
  isRujukanBaruPiket,
} from '../utils/rujukanHelper';
import {
  UserCheck,
  BookOpen,
  HeartHandshake,
  Users,
  BarChart3,
  ClipboardCheck,
  Award,
  ShieldAlert,
  ChevronRight,
  Grid,
  X,
} from 'lucide-react';
import {
  isAdministrator,
  getAssignedRombelList,
  shouldFilterByAssignedClasses,
  isClassAllowed,
} from '../utils/accessControl';
import { getActiveSchoolId, getSchoolConfig } from '../utils/schoolConfig';

interface DashboardViewProps {
  students: Student[];
  totalSchoolStudentsCount?: number;
  assignedOnlyStudentsCount?: number;
  totalServicesCount?: number;
  isLoadingCounts?: boolean;
  showAllSchoolStudents?: boolean;
  onToggleShowAllSchoolStudents?: (showAll: boolean) => void;
  onOpenRombelAmpuSetting?: () => void;
  violations: ViolationRecord[];
  services: CounselingService[];
  logs: ActivityLog[];
  achievements?: StudentAchievement[];
  serviceEvaluations?: ProgramEvaluation[];
  programEvaluations?: ProgramEvaluation[];
  activeCounselor?: Counselor;
  activeRole?: ActiveRoleMode;
  onNavigateToTab: (
    tab: string,
    searchQuery?: string,
    presetJournal?: {
      className?: string;
      topic?: string;
      subject?: string;
      startTime?: string;
      endTime?: string;
      period?: string;
    }
  ) => void;
  onNavigateToForm: (form: string, selectStudentId?: string) => void;
  onOpenViolationDetail?: (violation: ViolationRecord) => void;
  onTindakLanjuti?: (violation: ViolationRecord) => void;
  onUpdateViolationStatus?: (id: string, status: any, progress: string) => void;
  onUpdateServiceStatus?: (id: string, status: any, followUp?: string) => void;
  onEditService?: (service: CounselingService) => void;
  onEvaluateService?: (service: CounselingService) => void;
  onSaveServiceEvaluation?: (evaluation: ProgramEvaluation) => void;
  onLogout?: () => void;
}

const DAILY_BK_TIPS: string[] = [
  'Luangkan waktu sejenak menandai kasus prioritas minggu depan agar Senin pagi lebih tenang dan terarah.',
  'Siswa yang sering telat biasanya bukan malas, tapi kurang tidur. Coba tanya jam tidurnya dulu.',
  'Sebelum menasihati siswa yang emosional, dengarkan ceritanya 3 menit tanpa menyela agar ia merasa aman.',
  'Anak SMP lebih terbuka diajak bicara sambil duduk sejajar dan santai, bukan berhadapan di meja formal.',
  'Jika dua siswa berkonflik, tanyakan dulu apa kebutuhan mereka yang belum terpenuhi sebelum mencari siapa yang salah.',
  'Catat 1 hal positif kecil dari siswa yang sedang dalam pembinaan, lalu sampaikan ke wali kelas atau orang tuanya.',
  'Siswa yang nilainya tiba-tiba turun atau menjadi pendiam sering menyimpan masalah di rumah—lakukan check-in singkat.',
];

const toLocalYmd = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const getInitials = (name: string): string => {
  const clean = String(name || 'BK')
    .replace(/,\s*(S\.?Pd|M\.?Pd|S\.?Psi|S\.?Ag|S\.?Kom|M\.?Si).*$/i, '')
    .trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

export default function DashboardView({
  students = [],
  totalSchoolStudentsCount,
  assignedOnlyStudentsCount,
  totalServicesCount,
  isLoadingCounts = false,
  showAllSchoolStudents = true,
  violations = [],
  services = [],
  achievements = [],
  serviceEvaluations = [],
  programEvaluations = [],
  activeCounselor,
  activeRole,
  onNavigateToTab,
  onOpenViolationDetail,
  onTindakLanjuti,
}: DashboardViewProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [showTipBanner, setShowTipBanner] = useState<boolean>(true);
  const schoolId = activeCounselor?.schoolId || getActiveSchoolId();
  const schoolCfg = getSchoolConfig(schoolId);
  const isAdmin = useMemo(() => isAdministrator(activeCounselor, activeRole), [activeCounselor, activeRole]);
  const assignedRombels = useMemo(() => getAssignedRombelList(activeCounselor), [activeCounselor]);
  const isAmpuFilteredNow = useMemo(
    () => shouldFilterByAssignedClasses(activeCounselor, activeRole, showAllSchoolStudents),
    [activeCounselor, activeRole, showAllSchoolStudents]
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  // Real Firestore cloud collection for daily journals
  const [dailyJournals, setDailyJournals] = useState<BKJournalEntry[]>(() =>
    getCloudCollectionData<BKJournalEntry>('bk_daily_journals', schoolId)
  );

  useEffect(() => {
    setDailyJournals(getCloudCollectionData<BKJournalEntry>('bk_daily_journals', schoolId));
    const unsubJ = subscribeCloudCollection<BKJournalEntry>(
      'bk_daily_journals',
      (list) => setDailyJournals(list),
      schoolId
    );
    return () => {
      unsubJ();
    };
  }, [schoolId]);

  const activeStudents = useMemo(
    () => (students || []).filter((s) => s && s.isDeleted !== true),
    [students]
  );

  const realStudentTotal = useMemo(() => {
    if (isAmpuFilteredNow) return Math.max(activeStudents.length, assignedOnlyStudentsCount ?? 0);
    return Math.max(activeStudents.length, totalSchoolStudentsCount ?? 0);
  }, [isAmpuFilteredNow, activeStudents.length, assignedOnlyStudentsCount, totalSchoolStudentsCount]);

  const activeClassCount = useMemo(
    () => new Set(activeStudents.map((s) => String(s.class || '').trim()).filter(Boolean)).size,
    [activeStudents]
  );

  const realViolations = useMemo(
    () => (violations || []).filter((v) => v && v.isDeleted !== true && isRealNonDummyViolation(v)),
    [violations]
  );

  const realServices = useMemo(
    () => (services || []).filter((s) => s && s.isDeleted !== true && isRealNonDummyService(s)),
    [services]
  );

  const realServiceTotal = useMemo(() => {
    if (!isAmpuFilteredNow && typeof totalServicesCount === 'number') {
      return Math.max(realServices.length, totalServicesCount);
    }
    return realServices.length;
  }, [isAmpuFilteredNow, totalServicesCount, realServices.length]);

  const realAchievementCount = useMemo(
    () => (achievements || []).filter((a) => a && (a as any).isDeleted !== true).length,
    [achievements]
  );

  const activeJournals = useMemo(() => {
    const base = (dailyJournals || []).filter((j) => j && j.isDeleted !== true);
    if (!isAmpuFilteredNow || assignedRombels.length === 0) return base;
    return base.filter((j) => {
      const target = String(j.target || '').trim();
      const targetLower = target.toLowerCase();
      if (!target || targetLower.includes('semua') || targetLower.includes('umum') || targetLower.includes('individu') || targetLower.includes('kelompok')) {
        if (Array.isArray(j.absentStudents) && j.absentStudents.length > 0) {
          return j.absentStudents.some((st) => isClassAllowed(st.className || '', assignedRombels));
        }
        return true;
      }
      if (/^[789][a-zA-Z]?$/i.test(target.replace(/kelas\s*/i, '').replace(/\s+/g, ''))) {
        return isClassAllowed(target, assignedRombels);
      }
      return true;
    });
  }, [dailyJournals, isAmpuFilteredNow, assignedRombels]);

  const todayStr = useMemo(() => toLocalYmd(now), [now]);

  const agendaTodayCount = useMemo(
    () => activeJournals.filter((j) => String(j.date || '').slice(0, 10) === todayStr).length,
    [activeJournals, todayStr]
  );

  const newPiketOnlyList = useMemo(
    () => realViolations.filter((v) => isRujukanBaruPiket(v) && !v.archivedFromRujukan),
    [realViolations]
  );

  const rujukanBaruPiketCount = useMemo(
    () => newPiketOnlyList.filter((v) => getRujukanItemStatus(v) === 'Baru').length,
    [newPiketOnlyList]
  );

  const todayCompactReferrals = useMemo(() => {
    return newPiketOnlyList
      .filter(
        (v) =>
          getRujukanItemStatus(v) === 'Baru' &&
          String(v.date || '').slice(0, 10) === todayStr
      )
      .sort((a, b) => getViolationSortMs(b) - getViolationSortMs(a))
      .slice(0, 5);
  }, [newPiketOnlyList, todayStr]);

  // Real Evaluasi Program summary from Firestore evaluations & services
  const evalStats = useMemo(() => {
    const activeProg = (programEvaluations || []).filter(
      (e) => e && e.isDeleted !== true && e.evaluationScope !== 'prota-dinamis'
    );
    const programOnly = activeProg.filter(
      (e) =>
        e.evaluationScope === 'program' ||
        e.evaluationScope === 'rencana-tahunan' ||
        e.evaluationScope === 'kebutuhan-awal' ||
        !e.serviceId
    );

    if (programOnly.length > 0) {
      const done = programOnly.filter(
        (e) => e.statusTindakLanjut === 'Selesai' || e.statusKetercapaian === 'Tercapai'
      ).length;
      const total = programOnly.length;
      const pending = Math.max(0, total - done);
      const percent = total > 0 ? Math.round((done / total) * 100) : 0;
      return { total, done, pending, percent };
    }

    const evalServiceIds = new Set<string>();
    [...activeProg, ...(serviceEvaluations || [])].forEach((e) => {
      if (e && e.isDeleted !== true && e.serviceId) {
        evalServiceIds.add(String(e.serviceId).trim());
      }
    });
    const total = realServices.length > 0 ? realServices.length : evalServiceIds.size;
    const done =
      realServices.length > 0
        ? realServices.filter((s) => evalServiceIds.has(String(s.id).trim())).length
        : evalServiceIds.size;
    const pending = Math.max(0, total - done);
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    return { total, done, pending, percent };
  }, [programEvaluations, serviceEvaluations, realServices]);

  // Real student case handling monitor from Firestore violations (grouped by unique student)
  const handlingStats = useMemo(() => {
    const statusByStudent = new Map<string, 'Baru' | 'Sudah Ditindaklanjuti' | 'Selesai'>();
    const rank = { Baru: 3, 'Sudah Ditindaklanjuti': 2, Selesai: 1 } as const;

    realViolations.forEach((v) => {
      const key = String(
        v.studentId ||
          (v as any).nisn ||
          `${String(v.studentName || '').trim().toLowerCase()}|${String(v.studentClass || '').trim().toLowerCase()}`
      ).trim();
      if (!key) return;
      const st = getRujukanItemStatus(v);
      const prev = statusByStudent.get(key);
      if (!prev || rank[st] > rank[prev]) {
        statusByStudent.set(key, st);
      }
    });

    let perluPenanganan = 0;
    let sedangProses = 0;
    let selesai = 0;
    statusByStudent.forEach((st) => {
      if (st === 'Baru') perluPenanganan += 1;
      else if (st === 'Sudah Ditindaklanjuti') sedangProses += 1;
      else selesai += 1;
    });

    const totalSiswa = statusByStudent.size;
    const totalKasus = realViolations.length;
    const selesaiPercent = totalSiswa > 0 ? Math.round((selesai / totalSiswa) * 100) : 0;
    const prosesPercent = totalSiswa > 0 ? Math.round((sedangProses / totalSiswa) * 100) : 0;

    return {
      totalSiswa,
      totalKasus,
      perluPenanganan,
      sedangProses,
      selesai,
      selesaiPercent,
      prosesPercent,
    };
  }, [realViolations]);

  const counselorName = activeCounselor?.name || 'Guru BK';
  const roleText = isAdmin ? 'Admin Sekolah' : 'Guru BK';
  const schoolNameUpper = String(schoolCfg.schoolName || 'SMP N 2 Susukan').toUpperCase();
  const initials = getInitials(counselorName);
  const todayTip = DAILY_BK_TIPS[now.getDay()] || DAILY_BK_TIPS[1];

  const handleTindakLanjuti = (v: ViolationRecord) => {
    if (onTindakLanjuti) {
      onTindakLanjuti(v);
      return;
    }
    if (onOpenViolationDetail) {
      onOpenViolationDetail(v);
      return;
    }
    onNavigateToTab('rujukan-piket', v.studentName);
  };

  const mainMenuItems = [
    {
      id: 'data-siswa',
      title: 'Siswa',
      desc: 'Grid kelas 7A sampai 9G',
      icon: Users,
      iconBg: 'bg-[#00B4D8] text-[#141418]',
      badge: `${isLoadingCounts && realStudentTotal === 0 ? '...' : realStudentTotal} Siswa`,
      badgeClass: 'bg-[#E0F7FC] text-[#005B6E] border-[#00B4D8]',
      target: 'data-siswa',
    },
    {
      id: 'absensi',
      title: 'Absensi',
      desc: 'Catat hadir H/I/S/A',
      icon: UserCheck,
      iconBg: 'bg-[#00C875] text-[#141418]',
      badge: activeClassCount > 0 ? `${activeClassCount} Kelas` : '7A-9G',
      badgeClass: 'bg-[#E7FBF0] text-[#05603A] border-[#00C875]',
      target: 'absensi',
    },
    {
      id: 'layanan-bk',
      title: 'Layanan BK',
      desc: 'Konseling & tindak lanjut',
      icon: HeartHandshake,
      iconBg: 'bg-[#2D6BFF] text-white',
      badge: `${isLoadingCounts && realServiceTotal === 0 ? '...' : realServiceTotal} Data`,
      badgeClass: 'bg-[#E8F0FF] text-[#143B9E] border-[#2D6BFF]',
      target: 'layanan-bk',
    },
    {
      id: 'jurnal-harian',
      title: 'Jurnal',
      desc: 'Kegiatan & catatan BK',
      icon: BookOpen,
      iconBg: 'bg-[#FFC224] text-[#141418]',
      badge: agendaTodayCount > 0 ? `${agendaTodayCount} Hari Ini` : 'Belum diisi',
      badgeClass: agendaTodayCount > 0
        ? 'bg-[#E7FBF0] text-[#05603A] border-[#00C875]'
        : 'bg-[#FFF3CC] text-[#7A5300] border-[#FFC224]',
      target: 'jurnal-harian',
    },
    {
      id: 'laporan-rekap',
      title: 'Rekap',
      desc: 'Laporan bulanan & PDF',
      icon: BarChart3,
      iconBg: 'bg-[#FF5C35] text-white',
      badge: 'Siap Cetak',
      badgeClass: 'bg-[#FFEAE4] text-[#9E2B10] border-[#FF5C35]',
      target: 'laporan-rekap',
    },
    {
      id: 'evaluasi-program',
      title: 'Evaluasi',
      desc: 'Layanan & Program BK',
      icon: ClipboardCheck,
      iconBg: 'bg-[#FF3B9A] text-white',
      badge: `${evalStats.done}/${evalStats.total} Dinilai`,
      badgeClass: 'bg-[#FFE6F2] text-[#9E1053] border-[#FF3B9A]',
      target: 'evaluasi-program',
    },
    {
      id: 'rujukan-piket',
      title: 'Kedisiplinan',
      desc: 'Catatan & tindak lanjut kasus',
      icon: ShieldAlert,
      iconBg: 'bg-[#E63946] text-white',
      badge: rujukanBaruPiketCount > 0 ? `${rujukanBaruPiketCount} Baru` : `${realViolations.length} Kasus`,
      badgeClass: rujukanBaruPiketCount > 0
        ? 'bg-[#FFE5E7] text-[#9B1C26] border-[#E63946]'
        : 'bg-[#F4F4F5] text-[#3F3F46] border-[#71717A]',
      target: 'rujukan-piket',
    },
    {
      id: 'apresiasi',
      title: 'Apresiasi',
      desc: 'Kredit positif & potong poin',
      icon: Award,
      iconBg: 'bg-[#059669] text-white',
      badge: `${realAchievementCount} Kredit`,
      badgeClass: 'bg-[#E7FBF0] text-[#05603A] border-[#059669]',
      target: 'apresiasi',
    },
  ];

  return (
    <div className="space-y-4 pb-4">
      {/* 1. SAPAAN + AVATAR INITIALS */}
      <section className="flex items-start justify-between gap-3 pt-1">
        <div className="min-w-0">
          <h1
            className="text-[26px] font-extrabold text-[#141418] leading-[1.08] tracking-[-0.03em] break-words"
            style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
          >
            Halo, {counselorName},
          </h1>
          <p className="mt-1.5 text-[12px] font-bold text-[#52525B] tracking-wide">
            {roleText} &bull; {schoolNameUpper}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateToTab('pengaturan')}
          aria-label="Buka Profil Saya"
          className="w-12 h-12 rounded-[14px] bg-[#FFC224] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center font-extrabold text-[15px] text-[#141418] shrink-0 cursor-pointer active:translate-y-[1.5px] active:shadow-none transition-all"
          style={{ fontFamily: '"Space Mono", monospace' }}
        >
          {initials}
        </button>
      </section>

      {/* 2. BLACK CARD: MONITOR PENANGANAN SISWA */}
      <section className="neo-card-dark p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                handlingStats.perluPenanganan > 0 ? 'bg-[#FF5C35]' : 'bg-[#00C875]'
              }`}
            />
            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#FFC224] truncate">
              MONITOR PENANGANAN SISWA
            </span>
          </div>
          <span className="font-mono text-[10.5px] font-bold text-white/90 whitespace-nowrap shrink-0 tabular-nums">
            {handlingStats.selesaiPercent}% Tuntas
          </span>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2
              className="text-[19px] font-extrabold text-white leading-tight tracking-[-0.02em] truncate tabular-nums"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif', color: '#FFFFFF' }}
            >
              {handlingStats.totalSiswa === 0
                ? 'Semua Siswa Aman'
                : handlingStats.perluPenanganan > 0
                  ? `${handlingStats.perluPenanganan} Perlu Penanganan`
                  : `${handlingStats.selesai} / ${handlingStats.totalSiswa} Tuntas`}
            </h2>
            <p className="text-[11.5px] font-medium text-white/75 mt-1 truncate tabular-nums">
              {handlingStats.totalSiswa === 0
                ? 'Belum ada kasus siswa aktif saat ini'
                : `${handlingStats.totalKasus} kasus • ${handlingStats.sedangProses} proses • ${handlingStats.selesai} selesai`}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigateToTab('rujukan-piket')}
            className="min-h-[44px] px-3.5 rounded-[12px] bg-[#00C875] text-[#141418] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#FFFFFF] text-[12.5px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer active:translate-y-[1.5px] active:shadow-none transition-all"
          >
            Monitor Siswa
          </button>
        </div>

        <div className="space-y-2">
          <div className="h-2.5 w-full rounded-full bg-white/15 border border-white/25 overflow-hidden flex">
            <div
              className="h-full bg-[#00C875] transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, handlingStats.selesaiPercent))}%` }}
            />
            <div
              className="h-full bg-[#FFC224] transition-all duration-300"
              style={{ width: `${Math.min(100 - handlingStats.selesaiPercent, Math.max(0, handlingStats.prosesPercent))}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 font-mono text-[9.5px] font-bold tabular-nums">
            <span className="text-[#FF9E88]">Baru: {handlingStats.perluPenanganan}</span>
            <span className="text-[#FFE08A]">Proses: {handlingStats.sedangProses}</span>
            <span className="text-[#7CF0BE]">Selesai: {handlingStats.selesai}</span>
          </div>
        </div>
      </section>

      {/* 3. MENU UTAMA HEADER */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#52525B]">
            MENU SIKAP-BK
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-white border-[1.4px] border-[#141418]/25 font-mono text-[10.5px] font-bold text-[#141418]">
            8 Modul
          </span>
        </div>

        {/* 2-COLUMN TACTILE MODULE GRID */}
        <div className="grid grid-cols-2 gap-3">
          {mainMenuItems.map((item) => {
            const IconComp = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigateToTab(item.target)}
                className="neo-card-interactive p-3.5 text-left flex flex-col justify-between min-h-[144px] cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2 w-full">
                  <span className={`w-11 h-11 rounded-[14px] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0 ${item.iconBg}`}>
                    <IconComp className="w-5 h-5 stroke-[2.2]" />
                  </span>
                  <span className={`px-2 py-0.5 rounded-full border-[1.3px] font-mono text-[9.5px] font-bold leading-tight whitespace-nowrap truncate max-w-[92px] tabular-nums ${item.badgeClass}`}>
                    {item.badge}
                  </span>
                </div>

                <div className="mt-4">
                  <h3
                    className="text-[16px] font-extrabold text-[#141418] leading-tight tracking-[-0.02em]"
                    style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                  >
                    {item.title}
                  </h3>
                  <p className="text-[11.5px] font-medium text-[#52525B] mt-0.5 leading-snug">
                    {item.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* MENU LAINNYA (Berisi Prota, RPL, Sosiometri, Diagnosa Data & Pengaturan) */}
        <button
          type="button"
          onClick={() => onNavigateToTab('lainnya')}
          className="neo-card-interactive w-full p-3 bg-[#FFFFFF] flex items-center justify-between gap-2.5 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-[12px] bg-[#ECEAE2] text-[#141418] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
              <Grid className="w-5 h-5 stroke-[2.2]" />
            </span>
            <div className="min-w-0">
              <h3
                className="text-[14px] font-extrabold text-[#141418] leading-tight truncate"
                style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
              >
                Menu Lainnya
              </h3>
              <p className="text-[11px] font-semibold text-[#52525B] truncate mt-0.5">
                Prota, RPL, Sosiometri, Diagnosa Data &amp; Pengaturan
              </p>
            </div>
          </div>
          <span className="w-8 h-8 rounded-[10px] bg-[#FAF9F5] border-[1.5px] border-[#141418] flex items-center justify-center shrink-0">
            <ChevronRight className="w-4 h-4 text-[#141418]" />
          </span>
        </button>
      </section>

      {/* 4. PERLU DIBINA HARI INI (REAL DATA ONLY) */}
      <section className="neo-card overflow-hidden">
        <div className="px-3.5 py-3 border-b-[1.8px] border-[#141418] bg-[#141418] text-white flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-bold uppercase tracking-[0.05em]">
            Perlu Dibina Hari Ini
          </span>
          <span className="px-2 py-0.5 rounded-full bg-[#FFC224] text-[#141418] font-mono text-[10px] font-bold tabular-nums">
            {todayCompactReferrals.length} Baru
          </span>
        </div>

        {todayCompactReferrals.length === 0 ? (
          <div className="p-4 text-center space-y-2.5">
            <p className="text-[12.5px] font-medium text-[#52525B]">
              Belum ada rujukan baru hari ini.
            </p>
            <button
              type="button"
              onClick={() => onNavigateToTab('rujukan-piket')}
              className="neo-btn-sm px-3.5 py-1.5 bg-[#E7FBF0] text-[#141418] text-[12px] inline-flex items-center gap-1"
            >
              <span>Lihat {realViolations.length} Rujukan</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#141418]/15">
            {todayCompactReferrals.map((v) => {
              const catLabel = getRujukanCategoryLabel(v);
              const firstBehavior = getRujukanSpecificBehaviors(v)[0];
              const categoryDisplay =
                firstBehavior && firstBehavior.toLowerCase() !== catLabel.toLowerCase()
                  ? `${catLabel} - ${firstBehavior}`
                  : catLabel;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleTindakLanjuti(v)}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#FFF4CC] transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-extrabold text-[#141418] truncate">
                      {v.studentName || 'Siswa'} {v.studentClass ? `• ${v.studentClass}` : ''}
                    </p>
                    <p className="text-[11.5px] text-[#52525B] truncate">{categoryDisplay}</p>
                  </div>
                  <span className="font-mono text-[10px] font-bold text-[#141418] bg-[#FAF9F5] border border-[#141418] rounded-full px-2 py-0.5 shrink-0 tabular-nums">
                    {formatCompactRujukanTime(v)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. TIPS BK HARIAN */}
      {showTipBanner && (
        <section className="neo-card bg-[#FFF8E1] p-3.5 flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#7A5300]">
              Tips BK Hari Ini
            </p>
            <p className="text-[12.5px] font-medium text-[#141418] mt-1 leading-snug">
              {todayTip}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowTipBanner(false)}
            aria-label="Tutup Tips"
            className="p-1 rounded-lg hover:bg-black/10 text-[#141418] shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </section>
      )}
    </div>
  );
}
