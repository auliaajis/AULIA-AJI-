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
  TeachingScheduleItem,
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
  Calendar,
  ChevronRight,
  Inbox,
  Activity,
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

const DAY_NAMES_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;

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

  // Real Firestore cloud collections for journals & schedule
  const [dailyJournals, setDailyJournals] = useState<BKJournalEntry[]>(() =>
    getCloudCollectionData<BKJournalEntry>('bk_daily_journals', schoolId)
  );
  const [scheduleItems, setScheduleItems] = useState<TeachingScheduleItem[]>(() =>
    (getCloudCollectionData<TeachingScheduleItem>('bk_teaching_schedule', schoolId) || []).filter(
      (item) => item && (item as any).isDeleted !== true
    )
  );

  useEffect(() => {
    setDailyJournals(getCloudCollectionData<BKJournalEntry>('bk_daily_journals', schoolId));
    const unsubJ = subscribeCloudCollection<BKJournalEntry>(
      'bk_daily_journals',
      (list) => setDailyJournals(list),
      schoolId
    );
    const unsubS = subscribeCloudCollection<TeachingScheduleItem>(
      'bk_teaching_schedule',
      (list) => setScheduleItems((list || []).filter((item) => item && (item as any).isDeleted !== true)),
      schoolId
    );
    return () => {
      unsubJ();
      unsubS();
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
  const todayDayName = DAY_NAMES_ID[now.getDay()];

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

  const scheduledServiceCount = useMemo(
    () => realServices.filter((s) => s.status === 'Terjadwal').length,
    [realServices]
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

  // Real next schedule card data (from Firestore bk_teaching_schedule or scheduled counseling services)
  const nextScheduleInfo = useMemo(() => {
    const todaySchedule = scheduleItems.filter(
      (item) => String(item.day || '').toLowerCase() === todayDayName.toLowerCase()
    );
    if (todaySchedule.length > 0) {
      const first = todaySchedule[0];
      return {
        label: 'JADWAL HARI INI',
        time: first.timeRange || todayDayName,
        title: first.subject || 'Bimbingan dan Konseling',
        subtitle: `${first.className || 'Semua Kelas'}${first.period ? ` • ${first.period}` : ''}`,
        ctaLabel: 'Isi Absen',
        ctaTarget: 'absensi',
      };
    }

    const nextScheduledService = realServices
      .filter((s) => s.status === 'Terjadwal' && String(s.date || '').slice(0, 10) >= todayStr)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))[0];

    if (nextScheduledService) {
      const studentName = nextScheduledService.students?.[0]?.name || 'Siswa';
      return {
        label: 'LAYANAN TERJADWAL',
        time: nextScheduledService.startTime
          ? `${nextScheduledService.startTime}${nextScheduledService.endTime ? ` - ${nextScheduledService.endTime}` : ''}`
          : String(nextScheduledService.date || '').slice(0, 10),
        title: nextScheduledService.serviceType || 'Layanan BK',
        subtitle: `${studentName} • ${String(nextScheduledService.date || '').slice(0, 10)}`,
        ctaLabel: 'Buka',
        ctaTarget: 'layanan-bk',
      };
    }

    return {
      label: 'STATUS SEKOLAH',
      time: `NPSN ${schoolCfg.npsn || '20320262'}`,
      title: 'Bimbingan dan Konseling',
      subtitle: `${schoolCfg.schoolName || 'SMP N 2 Susukan'} • ${realStudentTotal > 0 ? `${realStudentTotal} Siswa` : 'Siap Input'}`,
      ctaLabel: 'Isi Absen',
      ctaTarget: 'absensi',
    };
  }, [scheduleItems, todayDayName, realServices, todayStr, schoolCfg, realStudentTotal]);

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
      id: 'layanan-bk',
      title: 'Layanan BK',
      desc: 'Konseling & tindak lanjut',
      icon: HeartHandshake,
      iconBg: 'bg-[#FF3B9A] text-white',
      badge:
        scheduledServiceCount > 0
          ? `${scheduledServiceCount} Jadwal`
          : `${isLoadingCounts && realServiceTotal === 0 ? '...' : realServiceTotal} Data`,
      badgeClass: 'bg-[#FFE6F2] text-[#9E1053] border-[#FF3B9A]',
      target: 'layanan-bk',
    },
    {
      id: 'data-siswa',
      title: 'Daftar Siswa',
      desc: 'Grid kelas 7A sampai 9G',
      icon: Users,
      iconBg: 'bg-[#00B4D8] text-[#141418]',
      badge: `${isLoadingCounts && realStudentTotal === 0 ? '...' : realStudentTotal} Siswa`,
      badgeClass: 'bg-[#E0F7FC] text-[#005B6E] border-[#00B4D8]',
      target: 'data-siswa',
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
      id: 'jadwal',
      title: 'Jadwal',
      desc: 'Agenda layanan & kelas',
      icon: Calendar,
      iconBg: 'bg-[#2D6BFF] text-white',
      badge: `${scheduleItems.length} Agenda`,
      badgeClass: 'bg-[#E8F0FF] text-[#143B9E] border-[#2D6BFF]',
      target: 'jadwal',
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

      {/* 2. BLACK CARD: JADWAL BERIKUTNYA */}
      <section className="neo-card-dark p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FFC224] shrink-0" />
            <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#FFC224] truncate">
              {nextScheduleInfo.label}
            </span>
          </div>
          <span className="font-mono text-[11px] font-bold text-white/90 whitespace-nowrap shrink-0 tabular-nums">
            {nextScheduleInfo.time}
          </span>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h2
              className="text-[19px] font-extrabold text-white leading-tight tracking-[-0.02em] truncate"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif', color: '#FFFFFF' }}
            >
              {nextScheduleInfo.title}
            </h2>
            <p className="text-[12.5px] font-medium text-white/75 mt-1 truncate">
              {nextScheduleInfo.subtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigateToTab(nextScheduleInfo.ctaTarget)}
            className="min-h-[44px] px-4 rounded-[12px] bg-[#00C875] text-[#141418] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#FFFFFF] text-[13px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer active:translate-y-[1.5px] active:shadow-none transition-all"
          >
            {nextScheduleInfo.ctaLabel}
          </button>
        </div>
      </section>

      {/* 3. MENU UTAMA HEADER */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#52525B]">
            MENU SIMAGU
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-white border-[1.4px] border-[#141418]/25 font-mono text-[10.5px] font-bold text-[#141418]">
            6 Modul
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
                  <span className={`w-11 h-11 rounded-[12px] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0 ${item.iconBg}`}>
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

        {/* QUICK SECONDARY LINKS: Kedisiplinan, Diagnosa, Lainnya */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => onNavigateToTab('rujukan-piket')}
            className="neo-card-interactive px-2 py-2.5 flex flex-col items-center justify-center gap-1 text-center cursor-pointer"
          >
            <div className="relative">
              <Inbox className="w-4 h-4 text-[#141418]" />
              {rujukanBaruPiketCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 px-1 min-w-[16px] h-4 rounded-full bg-[#FF5C35] text-white border border-[#141418] font-mono text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {rujukanBaruPiketCount}
                </span>
              )}
            </div>
            <span className="text-[11px] font-extrabold text-[#141418] leading-tight">Kedisiplinan</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateToTab('diagnosa-data')}
            className="neo-card-interactive px-2 py-2.5 flex flex-col items-center justify-center gap-1 text-center cursor-pointer"
          >
            <Activity className="w-4 h-4 text-[#141418]" />
            <span className="text-[11px] font-extrabold text-[#141418] leading-tight">Diagnosa</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateToTab('lainnya')}
            className="neo-card-interactive px-2 py-2.5 flex flex-col items-center justify-center gap-1 text-center cursor-pointer"
          >
            <Grid className="w-4 h-4 text-[#141418]" />
            <span className="text-[11px] font-extrabold text-[#141418] leading-tight">Lainnya</span>
          </button>
        </div>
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
