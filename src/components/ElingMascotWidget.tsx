import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ActiveRoleMode,
  ClassAttendanceRecord,
  CounselingService,
  Counselor,
  Student,
  ViolationRecord,
} from '../types';
import { getCloudCollectionData, subscribeCloudCollection } from '../utils/firestoreSync';
import { buildSchoolClassGroups, useSchoolCustomClasses } from '../utils/schoolClasses';
import { getAssignedRombelList, isAdministrator } from '../utils/accessControl';
import {
  getRujukanCategoryLabel,
  getRujukanItemStatus,
  getRujukanReporterName,
  isCaseDelegatedToWali,
  isRujukanBaruPiket,
} from '../utils/rujukanHelper';
import { isRealNonDummyService, isRealNonDummyViolation } from '../utils/purgeDummyData';
import {
  ELING_PREFS_UPDATED_EVENT,
  ElingPreferences,
  getDailyEncouragement,
  getElingAccountKey,
  getElingAvatarMeta,
  getElingTimeGreeting,
  getTeacherPoliteCall,
  loadElingPrefs,
  saveElingPrefs,
} from '../utils/elingConfig';
import ElingChatModal from './ElingChatModal';

interface ElingReminder {
  id: string;
  badge: string;
  badgeClass: string;
  message: string;
  actionLabel: string;
  action: () => void;
}

interface ElingMascotWidgetProps {
  currentView: string;
  activeCounselor?: Counselor | null;
  activeRole?: ActiveRoleMode;
  schoolId: string;
  students: Student[];
  violations: ViolationRecord[];
  services: CounselingService[];
  isSidebarPinned?: boolean;
  onNavigateToTab: (tab: string, searchQuery?: string) => void;
  onOpenAbsensiClass: (className: string) => void;
}

const FORM_VIEWS = new Set([
  'tambah-layanan',
  'input-konseling',
  'layanan-konseling',
  'konseling',
  'form-layanan',
  'catat',
  'catat-pelanggaran',
  'catat-kasus',
  'apresiasi',
  'catat-apresiasi',
  'pusat-berkas',
  'dokumen-bk',
  'studio-pdf',
  'pdf-maker',
  'studio-pdf-maker',
  'panggilan-ortu',
  'panggilan-orang-tua',
  'panggilan',
  'surat-panggilan',
  'home-visit',
  'homevisit',
  'jurnal-harian',
  'jurnal',
]);

const toLocalYmd = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const ElingMascotWidget: React.FC<ElingMascotWidgetProps> = ({
  currentView,
  activeCounselor,
  activeRole,
  schoolId,
  students,
  violations,
  services,
  isSidebarPinned = false,
  onNavigateToTab,
  onOpenAbsensiClass,
}) => {
  const accountKey = getElingAccountKey(activeCounselor);
  const [prefs, setPrefs] = useState<ElingPreferences>(() => loadElingPrefs(activeCounselor));
  const [isExpanded, setIsExpanded] = useState(false);
  const [isWaving, setIsWaving] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [attendanceHistory, setAttendanceHistory] = useState<ClassAttendanceRecord[]>(() =>
    getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId)
  );
  const [now, setNow] = useState<Date>(() => new Date());

  const containerRef = useRef<HTMLDivElement | null>(null);
  const hasAutoBloomedRef = useRef(false);
  const autoShrinkTimerRef = useRef<number | null>(null);
  const dragStartRef = useRef<{ x: number; side: 'left' | 'right'; moved: boolean } | null>(null);
  const swipeStartXRef = useRef<number | null>(null);
  const [dragOffsetX, setDragOffsetX] = useState(0);

  // Sync prefs per account & listen to live changes from Profil
  useEffect(() => {
    setPrefs(loadElingPrefs(activeCounselor));
  }, [accountKey, activeCounselor]);

  useEffect(() => {
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || detail.accountKey === accountKey) {
        setPrefs(loadElingPrefs(activeCounselor));
      }
    };
    window.addEventListener(ELING_PREFS_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(ELING_PREFS_UPDATED_EVENT, onUpdated);
  }, [accountKey, activeCounselor]);

  // Live Firestore attendance subscription so counts decrease instantly when done
  useEffect(() => {
    setAttendanceHistory(getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId));
    const unsub = subscribeCloudCollection<ClassAttendanceRecord>(
      'bk_attendance_history',
      (list) => setAttendanceHistory(list),
      schoolId
    );
    return () => unsub();
  }, [schoolId]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(t);
  }, []);

  // Occasional gentle blink when collapsed
  useEffect(() => {
    if (isExpanded || prefs.visibility === 'hidden') return;
    const interval = window.setInterval(() => {
      setIsBlinking(true);
      window.setTimeout(() => setIsBlinking(false), 260);
    }, 6800);
    return () => window.clearInterval(interval);
  }, [isExpanded, prefs.visibility]);

  const isOnFormView = FORM_VIEWS.has(currentView);
  const isHiddenByPref =
    prefs.visibility === 'hidden' ||
    (prefs.visibility === 'dashboard' && currentView !== 'dashboard');

  // Auto-bloom ONCE when app opens (never on form views)
  useEffect(() => {
    if (hasAutoBloomedRef.current || isHiddenByPref || isOnFormView) return;
    const hasOpenDialog =
      typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"]'));
    if (hasOpenDialog) return;

    hasAutoBloomedRef.current = true;
    const openTimer = window.setTimeout(() => {
      setIsExpanded(true);
      setIsWaving(true);
      window.setTimeout(() => setIsWaving(false), 1100);
      autoShrinkTimerRef.current = window.setTimeout(() => {
        setIsExpanded(false);
      }, 5600);
    }, 650);

    return () => {
      window.clearTimeout(openTimer);
      if (autoShrinkTimerRef.current) window.clearTimeout(autoShrinkTimerRef.current);
    };
  }, [isHiddenByPref, isOnFormView]);

  // Close when clicking outside Eling
  useEffect(() => {
    if (!isExpanded) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsExpanded(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
    };
  }, [isExpanded]);

  const { customClasses } = useSchoolCustomClasses(schoolId);
  const activeStudents = useMemo(
    () => (students || []).filter((s) => s && s.isDeleted !== true),
    [students]
  );
  const schoolClassGroups = useMemo(
    () => buildSchoolClassGroups(activeStudents, customClasses, schoolId),
    [activeStudents, customClasses, schoolId]
  );

  const isAdminOrSuper = isAdministrator(activeCounselor || undefined, activeRole);
  const assignedRombels = useMemo(
    () => getAssignedRombelList(activeCounselor || undefined),
    [activeCounselor]
  );

  const realViolations = useMemo(
    () => (violations || []).filter((v) => v && v.isDeleted !== true && isRealNonDummyViolation(v)),
    [violations]
  );
  const realServices = useMemo(
    () => (services || []).filter((s) => s && s.isDeleted !== true && isRealNonDummyService(s)),
    [services]
  );

  const todayStr = useMemo(() => toLocalYmd(now), [now]);

  // Priority-ordered live reminders
  const reminders = useMemo<ElingReminder[]>(() => {
    const list: ElingReminder[] = [];

    // 1. Rujukan baru belum ditangani
    const newReferrals = realViolations.filter(
      (v) =>
        isRujukanBaruPiket(v) &&
        !v.archivedFromRujukan &&
        getRujukanItemStatus(v) === 'Baru' &&
        !isCaseDelegatedToWali(v)
    );
    if (newReferrals.length > 0) {
      const first = newReferrals[0];
      const reporter = getRujukanReporterName(first);
      const cat = getRujukanCategoryLabel(first);
      list.push({
        id: `ref-${first.id}`,
        badge: 'Rujukan Baru',
        badgeClass: 'bg-[#FFEAE4] text-[#9E2B10] border-[#FF5C35]/40',
        message:
          newReferrals.length === 1
            ? `Ada rujukan baru untuk ${first.studentName || 'siswa'} (${cat}) dari ${reporter}.`
            : `Ada ${newReferrals.length} rujukan baru belum ditangani. Terbaru: ${first.studentName || 'siswa'} dari ${reporter}.`,
        actionLabel: 'Tinjau Rujukan',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('rujukan-piket');
        },
      });
    }

    // 2. Kelas ampuan belum diabsen hari ini (Admin/Super: semua kelas)
    const attendedTodaySet = new Set<string>();
    attendanceHistory.forEach((rec) => {
      if (!rec || rec.isDeleted === true) return;
      if (String(rec.date || '').slice(0, 10) !== todayStr) return;
      const clsKey = String(rec.class || '').replace(/kelas\s*/i, '').replace(/\s+/g, '').toUpperCase();
      if (clsKey) attendedTodaySet.add(clsKey);
    });

    const targetClasses = isAdminOrSuper
      ? schoolClassGroups.allLabels
      : assignedRombels.length > 0
        ? assignedRombels
        : schoolClassGroups.allLabels;

    const missingClasses = targetClasses.filter((cls) => {
      const key = String(cls || '').replace(/kelas\s*/i, '').replace(/\s+/g, '').toUpperCase();
      return key && !attendedTodaySet.has(key);
    });

    if (missingClasses.length > 0) {
      const firstMissing = missingClasses[0];
      list.push({
        id: `abs-${todayStr}-${firstMissing}`,
        badge: 'Absensi Hari Ini',
        badgeClass: 'bg-[#E7FBF0] text-[#05603A] border-[#00C875]/45',
        message:
          missingClasses.length === 1
            ? `Kelas ${firstMissing} belum diabsen hari ini, mau saya bukakan?`
            : `Ada ${missingClasses.length} kelas belum diabsen hari ini (${missingClasses.slice(0, 2).join(', ')}${missingClasses.length > 2 ? ', dll' : ''}).`,
        actionLabel: `Bukakan Absensi ${firstMissing}`,
        action: () => {
          setIsExpanded(false);
          onOpenAbsensiClass(firstMissing);
        },
      });
    }

    // 3. Tindak lanjut jatuh tempo
    const overdueCases = realViolations.filter((v) => {
      const st = getRujukanItemStatus(v);
      if (st === 'Selesai') return false;
      const dueDate = String(v.delegation?.batasWaktuLapor || v.restitutionDeadline || '').slice(0, 10);
      if (dueDate && dueDate <= todayStr) return true;
      const vDate = String(v.date || '').slice(0, 10);
      return Boolean(vDate && vDate < todayStr && st === 'Sudah Ditindaklanjuti');
    });
    if (overdueCases.length > 0) {
      const first = overdueCases[0];
      list.push({
        id: `due-${first.id}`,
        badge: 'Jatuh Tempo',
        badgeClass: 'bg-[#FFF3CC] text-[#7A5300] border-[#FFC224]/70',
        message:
          overdueCases.length === 1
            ? `Tindak lanjut untuk ${first.studentName || 'siswa'} sudah perlu diperiksa lagi.`
            : `${overdueCases.length} tindak lanjut sudah jatuh tempo dan menunggu evaluasi.`,
        actionLabel: 'Buka Tindak Lanjut',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('rujukan-piket');
        },
      });
    }

    // 4. Siswa Alpa beruntun / poin naik tajam
    const alpaCountMap = new Map<string, number>();
    attendanceHistory.forEach((rec) => {
      if (!rec || rec.isDeleted === true || !Array.isArray(rec.records)) return;
      rec.records.forEach((r: any) => {
        const st = String(r?.status || '').toUpperCase();
        if (st !== 'A' && st !== 'ALPA') return;
        const id = String(r.studentId || '').trim();
        if (id) alpaCountMap.set(id, (alpaCountMap.get(id) || 0) + 1);
      });
    });

    const highRiskStudent = activeStudents
      .map((st) => ({
        student: st,
        alpa: alpaCountMap.get(String(st.id)) || 0,
        pts: Number(st.violationPoints || 0),
      }))
      .filter((x) => x.alpa >= 3 || x.pts >= 25)
      .sort((a, b) => b.pts + b.alpa * 10 - (a.pts + a.alpa * 10))[0];

    if (highRiskStudent) {
      const reasons: string[] = [];
      if (highRiskStudent.alpa >= 3) reasons.push(`${highRiskStudent.alpa}x Alpa`);
      if (highRiskStudent.pts >= 25) reasons.push(`${highRiskStudent.pts} poin`);
      list.push({
        id: `risk-${highRiskStudent.student.id}`,
        badge: 'Perlu Dibina',
        badgeClass: 'bg-[#E0F7FC] text-[#005B6E] border-[#00B4D8]/45',
        message: `${highRiskStudent.student.name} (${highRiskStudent.student.class}) tercatat ${reasons.join(' · ')}.`,
        actionLabel: 'Buka Profil Siswa',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('profil-siswa', highRiskStudent.student.id);
        },
      });
    }

    // 5. Jadwal layanan hari ini
    const todayServices = realServices.filter(
      (s) => String(s.date || '').slice(0, 10) === todayStr && s.status === 'Terjadwal'
    );
    if (todayServices.length > 0) {
      const first = todayServices[0];
      const targetName = first.students?.[0]?.name || first.targetType || 'siswa';
      list.push({
        id: `srv-${first.id}`,
        badge: 'Jadwal Hari Ini',
        badgeClass: 'bg-[#E8F0FF] text-[#143B9E] border-[#2D6BFF]/35',
        message:
          todayServices.length === 1
            ? `Ada jadwal ${first.serviceType} bersama ${targetName} hari ini${first.startTime ? ` pukul ${first.startTime}` : ''}.`
            : `Ada ${todayServices.length} jadwal layanan BK hari ini.`,
        actionLabel: 'Lihat Layanan',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('layanan-bk');
        },
      });
    }

    return list;
  }, [
    realViolations,
    attendanceHistory,
    todayStr,
    isAdminOrSuper,
    schoolClassGroups.allLabels,
    assignedRombels,
    activeStudents,
    realServices,
    onNavigateToTab,
    onOpenAbsensiClass,
  ]);

  const reminderCount = reminders.length;
  const clampedIndex = reminderCount > 0 ? Math.min(activeIndex, reminderCount - 1) : 0;
  const activeReminder = reminderCount > 0 ? reminders[clampedIndex] : null;

  useEffect(() => {
    if (activeIndex >= reminders.length && reminders.length > 0) {
      setActiveIndex(reminders.length - 1);
    }
  }, [reminders.length, activeIndex]);

  if (isHiddenByPref) {
    return null;
  }

  const avatarMeta = getElingAvatarMeta(prefs.avatar);
  const teacherCall = getTeacherPoliteCall(prefs.avatar, activeCounselor);
  const greeting = getElingTimeGreeting(now);
  const encouragement = getDailyEncouragement(now);

  const handleMascotClick = () => {
    if (dragStartRef.current?.moved) return;
    if (autoShrinkTimerRef.current) {
      window.clearTimeout(autoShrinkTimerRef.current);
      autoShrinkTimerRef.current = null;
    }
    if (isExpanded) {
      setIsExpanded(false);
      setIsChatOpen(true);
    } else {
      setIsExpanded(true);
      setIsWaving(true);
      window.setTimeout(() => setIsWaving(false), 950);
    }
  };

  // Drag left / right along bottom and persist side per account
  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragStartRef.current = { x: e.clientX, side: prefs.side, moved: false };
    setDragOffsetX(0);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    if (Math.abs(dx) > 8) {
      dragStartRef.current.moved = true;
    }
    setDragOffsetX(dx);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragStartRef.current) return;
    const { moved } = dragStartRef.current;
    const clientX = e.clientX;
    setDragOffsetX(0);

    if (moved && typeof window !== 'undefined') {
      const nextSide = clientX > window.innerWidth / 2 ? 'right' : 'left';
      if (nextSide !== prefs.side) {
        const nextPrefs = saveElingPrefs(activeCounselor, { side: nextSide });
        setPrefs(nextPrefs);
      }
      // Clear moved flag on next tick so click handler ignores the drag release
      window.setTimeout(() => {
        if (dragStartRef.current) dragStartRef.current.moved = false;
        dragStartRef.current = null;
      }, 40);
    } else {
      dragStartRef.current = null;
    }
  };

  const desktopLeftOffset = isSidebarPinned ? 'md:left-[256px]' : 'md:left-[88px]';
  const positionClass =
    prefs.side === 'right'
      ? 'right-3 md:right-5'
      : `left-3 ${desktopLeftOffset}`;

  const goPrev = () => {
    if (reminderCount <= 1) return;
    setActiveIndex((prev) => (prev - 1 + reminderCount) % reminderCount);
  };

  const goNext = () => {
    if (reminderCount <= 1) return;
    setActiveIndex((prev) => (prev + 1) % reminderCount);
  };

  return (
    <>
      <div
        ref={containerRef}
        className={`fixed bottom-[78px] md:bottom-5 z-[45] flex items-end gap-2.5 max-w-[calc(100vw-24px)] pointer-events-none ${positionClass} ${
          prefs.side === 'right' ? 'flex-row-reverse' : 'flex-row'
        }`}
        style={{
          transform: dragOffsetX ? `translateX(${dragOffsetX}px)` : undefined,
        }}
      >
        {/* Floating circular mascot button */}
        <motion.button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onClick={handleMascotClick}
          aria-label={isExpanded ? 'Buka chat AI Eling' : `Buka pengingat Eling (${reminderCount})`}
          title={isExpanded ? 'Ketuk Eling untuk chat AI' : 'Eling — Pengingat Guru BK (geser kiri/kanan)'}
          animate={
            isWaving
              ? { rotate: [0, -10, 10, -7, 5, 0], scale: [1, 1.06, 1.04, 1] }
              : isBlinking
                ? { scaleY: [1, 0.94, 1], scaleX: [1, 1.03, 1] }
                : { rotate: 0, scale: isExpanded ? 1.06 : 1 }
          }
          transition={{ duration: isWaving ? 0.95 : 0.25 }}
          className={`pointer-events-auto relative shrink-0 rounded-full bg-white p-[3px] border-2 border-[#FFC224] shadow-[0_8px_24px_rgba(20,20,24,0.18)] cursor-grab active:cursor-grabbing select-none touch-none ${
            isExpanded ? 'w-[68px] h-[68px]' : 'w-[54px] h-[54px]'
          }`}
        >
          <span className="w-full h-full rounded-full overflow-hidden block bg-[#FAF9F5]">
            <img
              src={avatarMeta.image}
              alt="Eling"
              draggable={false}
              className="w-full h-full object-cover pointer-events-none"
            />
          </span>

          {/* Reminder counter badge */}
          <span
            className={`absolute -top-1 -right-1 min-w-[20px] h-[20px] px-1 rounded-full border-2 border-white text-[10px] font-extrabold flex items-center justify-center leading-none tabular-nums shadow-xs ${
              reminderCount > 0
                ? 'bg-[#FF5C35] text-white'
                : 'bg-[#00C875] text-[#141418]'
            }`}
          >
            {reminderCount > 0 ? (reminderCount > 9 ? '9+' : reminderCount) : '✓'}
          </span>

          {/* Tiny chat hint when expanded */}
          {isExpanded && (
            <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-1.5 py-[1px] rounded-full bg-[#141418] text-[#FFC224] text-[8px] font-extrabold whitespace-nowrap shadow-xs">
              Chat AI
            </span>
          )}
        </motion.button>

        {/* Comic speech bubble */}
        <AnimatePresence>
          {isExpanded && (
            <motion.div
              key="eling-comic-bubble"
              initial={{ opacity: 0, scale: 0.86, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.86, y: 8 }}
              transition={{ type: 'spring', stiffness: 460, damping: 28 }}
              onTouchStart={(e) => {
                swipeStartXRef.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                if (swipeStartXRef.current === null) return;
                const endX = e.changedTouches[0]?.clientX ?? swipeStartXRef.current;
                const dx = endX - swipeStartXRef.current;
                swipeStartXRef.current = null;
                if (dx < -35) goNext();
                else if (dx > 35) goPrev();
              }}
              className="pointer-events-auto relative w-[min(276px,calc(100vw-110px))] rounded-[18px] bg-white/95 backdrop-blur-md border border-[#141418]/12 shadow-[0_12px_32px_rgba(20,20,24,0.16)] p-3 text-[#141418]"
            >
              {/* Header greeting */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[12.5px] font-extrabold text-[#141418] leading-snug">
                    {greeting} {teacherCall},
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsExpanded(false)}
                  aria-label="Tutup pengingat"
                  className="w-6 h-6 rounded-full hover:bg-[#ECEAE2] text-[#52525B] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {activeReminder ? (
                <div className="mt-1.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`inline-flex items-center px-1.5 py-[1px] rounded-md border text-[9.5px] font-extrabold leading-tight ${activeReminder.badgeClass}`}
                    >
                      {activeReminder.badge}
                    </span>
                    {reminderCount > 1 && (
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={goPrev}
                          aria-label="Pengingat sebelumnya"
                          className="w-5 h-5 rounded-full hover:bg-[#ECEAE2] text-[#52525B] flex items-center justify-center cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={goNext}
                          aria-label="Pengingat berikutnya"
                          className="w-5 h-5 rounded-full hover:bg-[#ECEAE2] text-[#52525B] flex items-center justify-center cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="text-[12px] font-medium text-[#3F3F46] leading-snug">
                    {activeReminder.message}
                  </p>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={activeReminder.action}
                      className="h-8 px-3 rounded-full bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-transform shadow-xs"
                    >
                      <span className="truncate max-w-[165px]">{activeReminder.actionLabel}</span>
                      <ArrowRight className="w-3 h-3 shrink-0" />
                    </button>

                    {/* Dot indicators */}
                    {reminderCount > 1 && (
                      <div className="flex items-center gap-1 shrink-0" aria-label="Indikator pengingat">
                        {reminders.map((r, i) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setActiveIndex(i)}
                            aria-label={`Lihat pengingat ${i + 1}`}
                            className={`h-1.5 rounded-full transition-all cursor-pointer ${
                              i === clampedIndex
                                ? 'w-3.5 bg-[#FFC224]'
                                : 'w-1.5 bg-[#141418]/20 hover:bg-[#141418]/40'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="mt-1.5 space-y-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E7FBF0] border border-[#00C875]/35 text-[#05603A] text-[9.5px] font-extrabold">
                    <Sparkles className="w-3 h-3" />
                    <span>Semua Beres</span>
                  </span>
                  <p className="text-[12px] font-medium text-[#3F3F46] leading-snug">
                    {encouragement}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsExpanded(false);
                      setIsChatOpen(true);
                    }}
                    className="h-8 px-3 rounded-full bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-transform"
                  >
                    <span>Ajak Eling Ngobrol</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Subtle comic speech bubble tail */}
              <span
                aria-hidden="true"
                className={`w-3 h-3 bg-white border-[#141418]/12 rotate-45 absolute bottom-4 ${
                  prefs.side === 'right'
                    ? '-right-[6px] border-t border-r'
                    : '-left-[6px] border-b border-l'
                }`}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <ElingChatModal
        isOpen={isChatOpen}
        avatarChoice={prefs.avatar}
        activeCounselor={activeCounselor}
        students={activeStudents}
        onClose={() => setIsChatOpen(false)}
      />
    </>
  );
};

export default ElingMascotWidget;
