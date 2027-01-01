import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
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
import { isServiceDelegatedToUser } from '../utils/delegationHelper';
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
  const [isIdlePulse, setIsIdlePulse] = useState(false);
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
    setAttendanceHistory(
      getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId)
    );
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

  const isOnFormView = FORM_VIEWS.has(currentView);
  const isHiddenByPref =
    prefs.visibility === 'hidden' ||
    (prefs.visibility === 'dashboard' && currentView !== 'dashboard');

  // Subtle occasional blink / micro-sway when visible & NOT filling a form
  useEffect(() => {
    if (isExpanded || isHiddenByPref || prefs.isQuickHidden || isOnFormView) {
      setIsIdlePulse(false);
      return;
    }
    const interval = window.setInterval(() => {
      setIsIdlePulse(true);
      window.setTimeout(() => setIsIdlePulse(false), 1150);
    }, 6400);
    return () => window.clearInterval(interval);
  }, [isExpanded, isHiddenByPref, prefs.isQuickHidden, isOnFormView]);

  // Auto-bloom ONCE when app opens (never on form views, never when quick-hidden)
  useEffect(() => {
    if (hasAutoBloomedRef.current || isHiddenByPref || prefs.isQuickHidden || isOnFormView) return;
    const hasOpenDialog =
      typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"]'));
    if (hasOpenDialog) return;

    hasAutoBloomedRef.current = true;
    const openTimer = window.setTimeout(() => {
      setIsExpanded(true);
      setIsWaving(true);
      window.setTimeout(() => setIsWaving(false), 1250);
      autoShrinkTimerRef.current = window.setTimeout(() => {
        setIsExpanded(false);
      }, 6000);
    }, 650);

    return () => {
      window.clearTimeout(openTimer);
      if (autoShrinkTimerRef.current) window.clearTimeout(autoShrinkTimerRef.current);
    };
  }, [isHiddenByPref, prefs.isQuickHidden, isOnFormView]);

  // Close comic bubble when clicking outside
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

  // Priority-ordered live reminders (exact same rules & order)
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
        message:
          newReferrals.length === 1
            ? `ada 1 rujukan baru untuk ${first.studentName || 'siswa'} (${cat}) dari ${reporter}.`
            : `ada ${newReferrals.length} rujukan baru belum ditangani. Terbaru: ${first.studentName || 'siswa'} dari ${reporter}.`,
        actionLabel: 'Tinjau Rujukan',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('rujukan-piket');
        },
      });
    }

    // 1b. Pelimpahan Layanan BK masuk untuk penerima / dikembalikan ke BK
    const incomingDelegations = realServices.filter(
      (s) =>
        s.delegation?.status === 'dilimpahkan' &&
        isServiceDelegatedToUser(s, activeCounselor, activeRole, schoolId)
    );
    if (incomingDelegations.length > 0) {
      const first = incomingDelegations[0];
      const studentName = first.students?.[0]?.name || 'siswa';
      const sender = first.delegation?.delegatedByName || first.counselorName || 'Guru BK';
      list.push({
        id: `del-in-${first.id}`,
        message:
          incomingDelegations.length === 1
            ? `ada 1 pelimpahan layanan untuk ${studentName} dari ${sender}.`
            : `ada ${incomingDelegations.length} pelimpahan layanan menunggu tindak lanjut Anda. Terbaru: ${studentName}.`,
        actionLabel: 'Buka Beranda',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('dashboard');
        },
      });
    }

    const returnedDelegations = realServices.filter(
      (s) => s.delegation?.status === 'dikembalikan_bk'
    );
    if (returnedDelegations.length > 0) {
      const first = returnedDelegations[0];
      const studentName = first.students?.[0]?.name || 'siswa';
      const byName = first.delegation?.respondedByName || first.delegation?.recipientName || 'penerima';
      list.push({
        id: `del-ret-${first.id}`,
        message: `pelimpahan ${studentName} dikembalikan ke BK oleh ${byName}.`,
        actionLabel: 'Tindak Lanjuti',
        action: () => {
          setIsExpanded(false);
          onNavigateToTab('dashboard');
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
        message:
          missingClasses.length === 1
            ? `kelas ${firstMissing} belum diabsen hari ini, mau saya bukakan?`
            : `ada ${missingClasses.length} kelas belum diabsen hari ini (${missingClasses.slice(0, 2).join(', ')}${missingClasses.length > 2 ? ', dll' : ''}).`,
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
        message:
          overdueCases.length === 1
            ? `tindak lanjut untuk ${first.studentName || 'siswa'} sudah perlu diperiksa lagi.`
            : `ada ${overdueCases.length} tindak lanjut yang sudah jatuh tempo menunggu evaluasi.`,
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
        message: `${highRiskStudent.student.name} (${highRiskStudent.student.class}) tercatat ${reasons.join(' · ')}, yuk kita pantau.`,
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
        message:
          todayServices.length === 1
            ? `ada jadwal ${first.serviceType} bersama ${targetName} hari ini${first.startTime ? ` pukul ${first.startTime}` : ''}.`
            : `ada ${todayServices.length} jadwal layanan BK hari ini.`,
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
  const isRight = prefs.side === 'right';

  const handleToggleQuickHide = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (autoShrinkTimerRef.current) {
      window.clearTimeout(autoShrinkTimerRef.current);
      autoShrinkTimerRef.current = null;
    }
    const nextHidden = !prefs.isQuickHidden;
    if (nextHidden) {
      setIsExpanded(false);
    } else {
      setIsWaving(true);
      window.setTimeout(() => setIsWaving(false), 1100);
    }
    const updated = saveElingPrefs(activeCounselor, { isQuickHidden: nextHidden });
    setPrefs(updated);
  };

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
      window.setTimeout(() => setIsWaving(false), 1150);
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
      window.setTimeout(() => {
        if (dragStartRef.current) dragStartRef.current.moved = false;
        dragStartRef.current = null;
      }, 40);
    } else {
      dragStartRef.current = null;
    }
  };

  const desktopLeftOffset = isSidebarPinned ? 'md:left-[252px]' : 'md:left-[84px]';
  const positionClass = isRight
    ? 'right-2.5 md:right-4'
    : `left-2 ${desktopLeftOffset}`;

  const goPrev = () => {
    if (reminderCount <= 1) return;
    setActiveIndex((prev) => (prev - 1 + reminderCount) % reminderCount);
  };

  const goNext = () => {
    if (reminderCount <= 1) return;
    setActiveIndex((prev) => (prev + 1) % reminderCount);
  };

  // Compact hidden state: ONLY the small circular eye button stays!
  if (prefs.isQuickHidden) {
    return (
      <>
        <div
          ref={containerRef}
          className={`fixed bottom-[calc(max(10px,env(safe-area-inset-bottom))+62px)] md:bottom-5 z-[45] ${positionClass}`}
        >
          <motion.button
            type="button"
            initial={{ scale: 0.75, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            whileTap={{ scale: 0.9 }}
            onClick={handleToggleQuickHide}
            aria-label="Munculkan Eling"
            title="Munculkan karakter Eling"
            className="relative w-10 h-10 rounded-full bg-white/92 backdrop-blur-md border border-[#141418]/12 shadow-[0_6px_18px_rgba(20,20,24,0.16)] text-[#141418] flex items-center justify-center cursor-pointer hover:bg-white transition-colors"
          >
            <Eye className="w-[18px] h-[18px] stroke-[2.2]" />
            {reminderCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#EF4444] text-white border-[1.5px] border-white text-[9px] font-extrabold flex items-center justify-center leading-none tabular-nums">
                {reminderCount > 9 ? '9+' : reminderCount}
              </span>
            )}
          </motion.button>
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
  }

  // Character idle/wave/still animation (completely calm on form views)
  const mascotAnimate = isOnFormView
    ? { rotate: 0, y: 0, scaleY: 1, scaleX: 1 }
    : isWaving
      ? {
          rotate: isRight ? [0, 5, -4, 3, -2, 0] : [0, -5, 4, -3, 2, 0],
          y: [0, -5, 0, -2, 0],
          scaleX: [1, 1.04, 1.02, 1],
          scaleY: [1, 1.04, 1.02, 1],
        }
      : isIdlePulse
        ? {
            rotate: isRight ? [0, 1.8, -1.4, 0] : [0, -1.8, 1.4, 0],
            y: [0, -2, 0],
            scaleY: [1, 0.96, 1.01, 1],
            scaleX: [1, 1.02, 0.99, 1],
          }
        : {
            rotate: 0,
            y: 0,
            scaleX: isExpanded ? 1.05 : 1,
            scaleY: isExpanded ? 1.05 : 1,
          };

  return (
    <>
      <div
        ref={containerRef}
        className={`fixed bottom-[calc(max(10px,env(safe-area-inset-bottom))+60px)] md:bottom-3 z-[45] flex items-end gap-1 max-w-[calc(100vw-16px)] pointer-events-none ${positionClass} ${
          isRight ? 'flex-row-reverse' : 'flex-row'
        }`}
        style={{
          transform: dragOffsetX ? `translateX(${dragOffsetX}px)` : undefined,
        }}
      >
        {/* Full-body standing 3D Eling character (NO circle, NO frame) */}
        <div className="relative shrink-0 flex flex-col items-center pointer-events-none">
          {/* Small circular eye-slash hide toggle button beside Eling's WAIST (outside body, never covers text/bubble) */}
          <button
            type="button"
            onClick={handleToggleQuickHide}
            aria-label="Sembunyikan Eling"
            title="Sembunyikan Eling sementara"
            className={`pointer-events-auto absolute top-[54%] -translate-y-1/2 z-20 w-[22px] h-[22px] rounded-full bg-white/88 hover:bg-white backdrop-blur-sm border border-[#141418]/14 shadow-[0_2px_8px_rgba(20,20,24,0.14)] text-[#52525B] hover:text-[#141418] flex items-center justify-center cursor-pointer active:scale-90 transition-all ${
              isRight ? '-left-[15px]' : '-right-[15px]'
            }`}
          >
            <EyeOff className="w-3 h-3 stroke-[2.2]" />
          </button>

          {/* Red comic starburst notification badge floating ABOVE & OUTSIDE top-left waving hand (never covers face/hair/hijab) */}
          <motion.div
            key={`badge-${reminderCount}`}
            initial={{ scale: 0.65, rotate: -14 }}
            animate={{ scale: 1, rotate: -6 }}
            transition={{ type: 'spring', stiffness: 460, damping: 18 }}
            aria-label={`${reminderCount} pengingat`}
            className="pointer-events-none absolute -top-[16px] -left-[11px] z-20 w-[30px] h-[30px] flex items-center justify-center drop-shadow-[0_3px_6px_rgba(220,38,38,0.42)]"
          >
            <svg viewBox="0 0 40 40" className="w-full h-full overflow-visible" aria-hidden="true">
              <path
                d="M20 1.5 L24.3 9.2 L32.8 6.8 L30.8 15.3 L38.5 19.5 L31 24 L33.2 32.5 L24.6 30.2 L20.2 38.2 L15.8 30.3 L7 32.7 L9.3 24.1 L1.5 19.8 L9.1 15.4 L6.9 6.9 L15.5 9.2 Z"
                fill={reminderCount > 0 ? '#EF4444' : '#00C875'}
                stroke="#FFFFFF"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[10.5px] font-black text-white leading-none tabular-nums">
              {reminderCount > 0 ? (reminderCount > 9 ? '9+' : reminderCount) : '✓'}
            </span>
          </motion.div>

          {/* Interactive standing 3D Korpri character button (compact height so it never covers "Perlu Perhatian") */}
          <motion.button
            type="button"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onClick={handleMascotClick}
            aria-label={isExpanded ? 'Buka chat AI Eling' : `Buka pengingat Eling (${reminderCount})`}
            title={
              isExpanded
                ? 'Ketuk Eling untuk ngobrol AI'
                : 'Eling — Pengingat Guru BK (ketuk untuk buka, geser kiri/kanan)'
            }
            animate={mascotAnimate}
            transition={{
              duration: isWaving ? 1.15 : isIdlePulse ? 1.05 : 0.28,
              ease: 'easeInOut',
            }}
            style={{ transformOrigin: 'bottom center' }}
            className="pointer-events-auto relative z-10 flex flex-col items-center cursor-grab active:cursor-grabbing select-none touch-none bg-transparent border-0 p-0 focus:outline-none"
          >
            <img
              src={avatarMeta.image}
              alt="Eling"
              draggable={false}
              className="h-[92px] sm:h-[106px] w-auto object-contain pointer-events-none select-none drop-shadow-[0_5px_10px_rgba(20,20,24,0.18)]"
            />
          </motion.button>

          {/* Soft ground shadow right beneath Eling's shoes */}
          <div
            aria-hidden="true"
            className="w-[38px] sm:w-[46px] h-[6px] -mt-[3px] rounded-full pointer-events-none"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(20, 20, 24, 0.28) 0%, rgba(20, 20, 24, 0.08) 55%, rgba(20, 20, 24, 0) 80%)',
            }}
          />
        </div>

        {/* Comic Cloud Speech Bubble (bouncy pop-in, soft thick golden border, tail pointing to Eling's mouth) */}
        <AnimatePresence>
          {isExpanded && (
            <motion.div
              key="eling-comic-cloud"
              initial={{ opacity: 0, scale: 0.42, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.52, y: 10 }}
              transition={{ type: 'spring', stiffness: 380, damping: 18, mass: 0.85 }}
              style={{ transformOrigin: isRight ? 'right bottom' : 'left bottom' }}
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
              className={`pointer-events-auto relative mb-[24px] sm:mb-[32px] ${
                isRight ? 'mr-[24px]' : 'ml-[24px]'
              } w-[min(234px,calc(100vw-116px))] sm:w-[260px] rounded-[26px] bg-[#FFFCF2]/98 border-[3px] border-[#FFD04E] shadow-[0_12px_32px_rgba(20,20,24,0.16),0_4px_0_rgba(255,194,36,0.22)] px-4 pt-3.5 pb-3 text-[#141418]`}
            >
              {/* Small close X button */}
              <button
                type="button"
                onClick={() => setIsExpanded(false)}
                aria-label="Tutup pengingat"
                className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full hover:bg-[#FCEEC2] text-[#71717A] hover:text-[#141418] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5 stroke-[2.4]" />
              </button>

              {/* Direct friendly comic message (NO formal "Pengingat Eling" title) */}
              <p className="pr-5 text-[12.5px] sm:text-[13px] text-[#27272A] leading-[1.45]">
                <strong className="font-extrabold text-[#141418]">
                  {greeting} {teacherCall},
                </strong>{' '}
                {activeReminder ? activeReminder.message : encouragement}
              </p>

              {/* Action yellow pill button */}
              <div className="mt-3 flex items-center gap-2">
                {activeReminder ? (
                  <button
                    type="button"
                    onClick={activeReminder.action}
                    className="h-8.5 px-3.5 rounded-full bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] text-[11.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform shadow-[0_3px_10px_rgba(255,194,36,0.38)] max-w-full"
                  >
                    <span className="truncate">{activeReminder.actionLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setIsExpanded(false);
                      setIsChatOpen(true);
                    }}
                    className="h-8.5 px-3.5 rounded-full bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] text-[11.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform shadow-[0_3px_10px_rgba(255,194,36,0.38)]"
                  >
                    <span>Ajak Eling Ngobrol</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
                  </button>
                )}
              </div>

              {/* Dots + prev/next micro controls when multiple reminders */}
              {reminderCount > 1 && (
                <div className="mt-2.5 flex items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Pengingat sebelumnya"
                    className="w-5 h-5 rounded-full hover:bg-[#FCEEC2] text-[#71717A] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <div className="flex items-center gap-1.5" aria-label="Indikator pengingat">
                    {reminders.map((r, i) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setActiveIndex(i)}
                        aria-label={`Lihat pengingat ${i + 1}`}
                        className={`h-2 rounded-full transition-all cursor-pointer ${
                          i === clampedIndex
                            ? 'w-4 bg-[#FFC224]'
                            : 'w-2 bg-[#141418]/18 hover:bg-[#141418]/36'
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Pengingat berikutnya"
                    className="w-5 h-5 rounded-full hover:bg-[#FCEEC2] text-[#71717A] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Rounded comic tail pointing straight toward Eling's mouth */}
              <svg
                aria-hidden="true"
                viewBox="0 0 26 26"
                className={`w-[24px] h-[24px] absolute bottom-[44px] sm:bottom-[48px] pointer-events-none ${
                  isRight ? '-right-[19px] -scale-x-100' : '-left-[19px]'
                }`}
              >
                <path
                  d="M25 2 L26 2 L26 24 L25 24 C15 20.5, 8 16.5, 2 13 C8 9.2, 15 5.2, 25 2 Z"
                  fill="#FFFCF2"
                />
                <path
                  d="M21.5 3.2 C14 5.8, 7.5 9.2, 2 13 C7.5 16.6, 14 19.8, 21.5 22.6"
                  fill="none"
                  stroke="#FFD04E"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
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
