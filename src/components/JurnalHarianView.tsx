import React, { useState, useEffect, useRef, useMemo } from 'react';
import { apiFetch } from '../utils/apiFetch';
import { motion } from 'motion/react';
import { SHAPE_MORPH_SPRING } from '../utils/shapeMorph';
import { Counselor, BKJournalEntry, CounselingService, ViolationRecord, Student, AttendanceDoc, ActiveRoleMode } from '../types';
import { 
  Calendar, 
  Clock, 
  Share2,
  Check, 
  Plus, 
  BookOpen, 
  Printer, 
  Trash2, 
  Edit3, 
  AlertCircle, 
  Lightbulb, 
  ChevronRight,
  ClipboardList,
  Camera,
  X,
  RefreshCw,
  History,
  Search,
  Eye,
  Download,
  Users,
  MapPin
} from 'lucide-react';
import { downloadJournalPDF, downloadJournalRangePDF, formatIndonesianDate } from '../utils/pdfGenerator';
import { formatCardTime } from '../utils/dateFormatter';
import { triggerBackgroundAutoSync } from '../utils/googleSync';
import { getDeletedIds, registerDeletedId } from '../utils/deletionTracker';
import {
  getCloudCollectionData,
  setCloudCollectionData,
  subscribeCloudCollection,
  softDeleteFromFirestore,
  saveToFirestore,
} from '../utils/firestoreSync';
import {
  fetchAllSchoolStudentsSnapshot,
  subscribeSchoolAttendances,
  mergeAttendancesToClassRecords,
  getAbsensiShareUrl,
  resolveAttendanceTargetSchoolId,
} from '../utils/attendanceSync';
import { showToast } from '../utils/toast';
import { isValidDeleteId, safeFilterSingleDelete } from '../utils/safeDelete';
import {
  filterAttendanceHistory,
  getAssignedRombelList,
  isClassAllowed,
  normalizeRombelCode,
  resolveImmutableCounselorSchoolId,
  shouldFilterByAssignedClasses,
} from '../utils/accessControl';
import { compareClassNames, normalizeCanonicalClassName } from '../utils/classNormalizer';
import { useSchoolCustomClasses } from '../utils/schoolClasses';
import { getActiveSchoolId, isValidSchoolId } from '../utils/schoolConfig';
import PageHeaderBanner from './PageHeaderBanner';
import JurnalWizardModal, { JurnalWizardPresetData } from './JurnalWizardModal';
import RombelScopeToggle from './RombelScopeToggle';
import type { PusatBerkasPreset } from './PusatBerkasView';

interface JurnalHarianViewProps {
  activeCounselor: Counselor;
  services: CounselingService[];
  violations: ViolationRecord[];
  students?: Student[];
  activeRole?: ActiveRoleMode;
  showAllSchoolStudents?: boolean;
  onToggleShowAllSchoolStudents?: (showAll: boolean) => void;
  totalSchoolStudentsCount?: number;
  assignedOnlyStudentsCount?: number;
  onAddActivityLog?: (log: any) => void;
  presetJournalData?: {
    className?: string;
    topic?: string;
    subject?: string;
    startTime?: string;
    endTime?: string;
    period?: string;
    title?: string;
    description?: string;
    activityType?: BKJournalEntry['activityType'];
    target?: string;
    absentStudents?: string;
    status?: BKJournalEntry['status'];
  } | null;
  onClearPresetJournalData?: () => void;
  onOpenPusatBerkas?: (preset: PusatBerkasPreset) => void;
  embeddedPdfOnly?: boolean;
  initialRangeStart?: string;
  initialRangeEnd?: string;
}

// Normalization helper for robust class name and date comparisons
const normalizeClassStr = (str: string = ''): string => {
  return String(str || '')
    .toLowerCase()
    .replace(/^kelas\s+/i, '')
    .replace(/^kls\s+/i, '')
    .replace(/^siswa\s+/i, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
};

const normalizeDateStr = (dateStr: string = ''): string => {
  if (!dateStr) return '';
  return String(dateStr).trim().slice(0, 10);
};

export default function JurnalHarianView({
  activeCounselor,
  services,
  violations,
  students,
  activeRole,
  showAllSchoolStudents = false,
  onToggleShowAllSchoolStudents,
  totalSchoolStudentsCount,
  assignedOnlyStudentsCount,
  onAddActivityLog,
  presetJournalData,
  onClearPresetJournalData,
  onOpenPusatBerkas,
  embeddedPdfOnly = false,
  initialRangeStart,
  initialRangeEnd,
}: JurnalHarianViewProps) {
  const assignedRombels = useMemo(() => getAssignedRombelList(activeCounselor), [activeCounselor]);
  const isAmpuFilterActive = shouldFilterByAssignedClasses(
    activeCounselor,
    activeRole,
    showAllSchoolStudents
  );
  const allowedStudentIdSet = useMemo(() => {
    const set = new Set<string>();
    (students || []).forEach((s) => {
      if (s?.id) set.add(String(s.id));
    });
    return set;
  }, [students]);

  const isTargetAllowedByAmpu = (targetOrClass?: string, studentId?: string): boolean => {
    if (!isAmpuFilterActive || assignedRombels.length === 0) return true;
    if (studentId && allowedStudentIdSet.size > 0 && allowedStudentIdSet.has(String(studentId))) {
      return true;
    }
    const raw = String(targetOrClass || '').trim();
    if (!raw) return true;
    const low = raw.toLowerCase();
    if (low.includes('semua kelas') || low === 'umum' || low === 'sekolah' || low === '-') {
      return true;
    }
    // Extract rombel tokens such as 7A, 8B, 9C from strings like "Kelas 7A", "Siswa X (8B)", "7A"
    const matches = raw.toUpperCase().match(/\b(?:[789]|VII|VIII|IX)\s*[A-Z]\b/g);
    if (matches && matches.length > 0) {
      return matches.some((token) => isClassAllowed(normalizeRombelCode(token), assignedRombels));
    }
    // Direct check if it's a single class string
    return isClassAllowed(raw, assignedRombels);
  };
  const isInitialMountJournal = useRef(true);

  // View Mode: 'daily' (Tanggal Terpilih) vs 'history' (Riwayat Semua Jurnal)
  const [viewMode, setViewMode] = useState<'daily' | 'history'>('daily');

  // History Filters
  const [historySearch, setHistorySearch] = useState('');
  const [historyActivityType, setHistoryActivityType] = useState('Semua');
  const [historySelectedMonth, setHistorySelectedMonth] = useState('Semua');
  const [selectedJournalDetail, setSelectedJournalDetail] = useState<any | null>(null);

  // Date State - default to today in local time format YYYY-MM-DD
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const d = new Date();
    const offset = d.getTimezoneOffset();
    const localDate = new Date(d.getTime() - (offset * 60 * 1000));
    return localDate.toISOString().split('T')[0];
  });

  // Range Date State
  const [rangeStartDate, setRangeStartDate] = useState<string>(() => {
    if (initialRangeStart) return initialRangeStart;
    const d = new Date();
    d.setDate(1); // Default to 1st of current month
    const offset = d.getTimezoneOffset();
    const localDate = new Date(d.getTime() - (offset * 60 * 1000));
    return localDate.toISOString().split('T')[0];
  });
  const [rangeEndDate, setRangeEndDate] = useState<string>(() => {
    if (initialRangeEnd) return initialRangeEnd;
    const d = new Date();
    const offset = d.getTimezoneOffset();
    const localDate = new Date(d.getTime() - (offset * 60 * 1000));
    return localDate.toISOString().split('T')[0];
  });

  const readCloudArray = (primaryKey: string, altKey?: string): any[] => {
    const sId = activeCounselor?.schoolId;
    const primaryCloud = getCloudCollectionData<any>(primaryKey, sId);
    if (Array.isArray(primaryCloud) && primaryCloud.length > 0) return primaryCloud;
    if (altKey) {
      const altCloud = getCloudCollectionData<any>(altKey, sId);
      if (Array.isArray(altCloud) && altCloud.length > 0) return altCloud;
    }
    return [];
  };

  const getRangeAutoActivities = (start: string, end: string) => {
    const rangeServices = services.filter(s => s.date >= start && s.date <= end);
    const rangeViolations = violations.filter(v => v.date >= start && v.date <= end);

    const homeVisits = readCloudArray('bk_home_visits');
    const rangeHomeVisits = homeVisits.filter(
      hv => hv.date >= start && hv.date <= end && isTargetAllowedByAmpu(hv.studentClass, hv.studentId)
    );

    const summons = readCloudArray('bk_parent_summons');
    const rangeSummons = summons.filter(
      sm =>
        (sm.summonDate || sm.date) >= start &&
        (sm.summonDate || sm.date) <= end &&
        isTargetAllowedByAmpu(sm.studentClass, sm.studentId)
    );

    const achievements = readCloudArray('bk_achievements', 'bk_student_achievements');
    const rangeAch = achievements.filter(
      a => a.date >= start && a.date <= end && isTargetAllowedByAmpu(a.studentClass, a.studentId)
    );

    const attendanceHistory = mergedAttendanceHistory;
    const rangeAtt = attendanceHistory.filter(att => {
      const d = normalizeDateStr(att.date);
      return d >= start && d <= end;
    });

    return [
      ...rangeServices.map(s => ({
        id: `auto-s-${s.id}`,
        date: s.date,
        time: `${s.startTime} - ${s.endTime}`,
        type: 'Layanan BK Konseling',
        title: `${s.serviceType}: ${s.problem}`,
        target: s.students.map(st => `${st.name} (${st.class})`).join(', '),
        notes: `Sesi ${s.status}. Deskripsi: ${s.description}. Rekomendasi Tindak Lanjut: ${s.followUp}`,
        status: s.status === 'Selesai' ? 'Selesai' : s.status === 'Terjadwal' ? 'Dalam Proses' : 'Perlu Tindak Lanjut',
        absentStudents: undefined
      })),
      ...rangeViolations.map(v => ({
        id: `auto-v-${v.id}`,
        date: v.date,
        time: v.time || '10:00',
        type: 'Pembinaan Karakter',
        title: `Dukungan Karakter: ${v.category}`,
        target: `${v.studentName} (${v.studentClass})`,
        notes: `Bobot Pendampingan: +${v.pointsAdded}. Kejadian di: ${v.location || 'Sekolah'}. Keterangan: ${v.notes || '-'}`,
        status: v.handledBy && v.handledBy !== 'Belum Ditangani' ? 'Selesai' : 'Perlu Tindak Lanjut',
        absentStudents: undefined
      })),
      ...rangeHomeVisits.map(hv => ({
        id: `auto-hv-${hv.id}`,
        date: hv.date,
        time: '09:00 - 10:30',
        type: 'Home Visit (Kunjungan Rumah)',
        title: `Home Visit No: ${hv.reportNumber}`,
        target: `Siswa ${hv.studentName} (${hv.studentClass}) & Ortu/Wali (${hv.parentNameMet})`,
        notes: `Alamat: ${hv.address}. Tujuan: ${hv.purpose}. Hasil: ${hv.result}. Kesepakatan: ${hv.agreement}`,
        status: 'Selesai',
        absentStudents: undefined
      })),
      ...rangeSummons.map(sm => ({
        id: `auto-sm-${sm.id}`,
        date: sm.summonDate || sm.date,
        time: sm.summonTime || '09:00',
        type: 'Pemanggilan Orang Tua',
        title: `Pemanggilan Orang Tua - No: ${sm.letterNumber}`,
        target: `Siswa ${sm.studentName} (${sm.studentClass}) & Ortu (${sm.parentName})`,
        notes: `Tempat: ${sm.summonPlace}. Agenda: ${sm.agenda}. Status Kehadiran: ${sm.status}`,
        status: sm.status === 'Hadir' ? 'Selesai' : 'Dalam Proses',
        absentStudents: undefined
      })),
      ...rangeAch.map(a => ({
        id: `auto-ach-${a.id}`,
        date: a.date,
        time: a.time || '08:00',
        type: 'Apresiasi & Prestasi',
        title: `Prestasi: ${a.achievementName}`,
        target: `${a.studentName} (${a.studentClass})`,
        notes: `Kategori: ${a.category}. Poin Reward: +${a.pointsReward}. Catatan: ${a.notes || '-'}`,
        status: 'Selesai',
        absentStudents: undefined
      })),
      ...rangeAtt.map(att => {
        const recs = att.records || [];
        const hCount = recs.filter((r: any) => r.status === 'H').length;
        const tCount = recs.filter((r: any) => r.status === 'T').length;
        const sCount = recs.filter((r: any) => r.status === 'S').length;
        const iCount = recs.filter((r: any) => r.status === 'I').length;
        const aCount = recs.filter((r: any) => r.status === 'A').length;
        const absentRecs = recs.filter((r: any) => r.status !== 'H');
        const absentStr = absentRecs.length > 0
          ? absentRecs.map((r: any) => `${r.studentName} (${r.status === 'S' ? 'Sakit' : r.status === 'I' ? 'Izin' : r.status === 'T' ? 'Terlambat' : 'Alpa'}${r.notes ? ` - ${r.notes}` : ''})`).join(', ')
          : 'Nihil (Semua siswa hadir)';
        const inputInfo = att.inputBy
          ? `${att.inputBy}${att.inputByRole ? ` (${att.inputByRole})` : ''}`
          : (att.submittedBy || 'Guru BK');

        return {
          id: `auto-att-${att.id || att.class}-${att.date}`,
          date: normalizeDateStr(att.date),
          time: '07:15 - 07:45',
          type: 'Presensi / Absensi Harian',
          title: `Presensi Siswa: ${att.class}`,
          target: att.class,
          notes: `Tingkat Kehadiran: ${recs.length > 0 ? Math.round(((hCount + tCount) / recs.length) * 100) : 100}% (${hCount} Hadir, ${tCount} Terlambat, ${sCount} Sakit, ${iCount} Izin, ${aCount} Alpa). Diinput oleh: ${inputInfo}.`,
          status: 'Selesai',
          absentStudents: absentStr
        };
      })
    ];
  };

  const handleDownloadRangePDF = () => {
    if (rangeStartDate > rangeEndDate) {
      showToast('Tanggal mulai tidak boleh melebihi tanggal selesai.', 'warning');
      return;
    }

    const filteredRangeManual = journalEntries.filter(
      entry =>
        entry.date >= rangeStartDate &&
        entry.date <= rangeEndDate &&
        (activeCounselor.id === 'admin' ||
          activeCounselor.id === 'c1' ||
          entry.counselorId === activeCounselor.id ||
          entry.source === 'form_share' ||
          entry.source === 'manual_wizard') &&
        isTargetAllowedByAmpu(entry.target)
    );

    const rangeAuto = getRangeAutoActivities(rangeStartDate, rangeEndDate);

    downloadJournalRangePDF(
      rangeStartDate,
      rangeEndDate,
      activeCounselor,
      filteredRangeManual,
      includeAutoInPrint,
      rangeAuto
    );
  };

  // Main Journal entries state strictly from Firestore cloud store
  const [journalEntries, setJournalEntries] = useState<BKJournalEntry[]>(() => {
    const deletedSet = new Set(getDeletedIds());
    const list = getCloudCollectionData<BKJournalEntry>('bk_daily_journals', activeCounselor?.schoolId);
    return list.filter((j) => j && j.isDeleted !== true && !deletedSet.has(String(j.id)));
  });

  const [cloudAttendances, setCloudAttendances] = useState<AttendanceDoc[]>([]);
  const [shareLinkCopied, setShareLinkCopied] = useState(false);

  // Reactive auxiliary collections for auto-activities summary
  const [cloudTick, setCloudTick] = useState(0);

  // Direct school students snapshot so Jurnal + Absensi always have full roster even if App.tsx is paginated
  const resolvedSchoolId = useMemo(() => {
    const raw = resolveImmutableCounselorSchoolId(activeCounselor as any) || activeCounselor?.schoolId || getActiveSchoolId();
    return resolveAttendanceTargetSchoolId(raw);
  }, [activeCounselor]);
  const { customClasses: schoolCustomClasses } = useSchoolCustomClasses(resolvedSchoolId);
  const [rosterStudents, setRosterStudents] = useState<Student[]>([]);

  useEffect(() => {
    if (!isValidSchoolId(resolvedSchoolId)) return;
    let active = true;
    fetchAllSchoolStudentsSnapshot(resolvedSchoolId)
      .then((res) => {
        if (active && Array.isArray(res.students)) {
          setRosterStudents(res.students);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [resolvedSchoolId, cloudTick]);

  const effectiveStudents = useMemo(() => {
    const byId = new Map<string, Student>();
    const deletedSet = new Set(getDeletedIds());
    const pushSt = (st: Student) => {
      if (!st || !st.id || (st as any).isDeleted === true || deletedSet.has(String(st.id))) return;
      const canonicalCls = normalizeCanonicalClassName(st.class || (st as any).kelas || (st as any).className || '');
      const normalizedSt: Student = {
        ...st,
        class: canonicalCls ? `Kelas ${canonicalCls}` : st.class,
      };
      if (!byId.has(normalizedSt.id)) {
        byId.set(normalizedSt.id, normalizedSt);
      }
    };
    rosterStudents.forEach(pushSt);
    (students || []).forEach(pushSt);
    return Array.from(byId.values());
  }, [rosterStudents, students]);

  const mergedAttendanceHistory = useMemo(() => {
    const legacy = readCloudArray('bk_attendance_history');
    const merged = mergeAttendancesToClassRecords(cloudAttendances, legacy, effectiveStudents);
    return filterAttendanceHistory(merged, activeCounselor, activeRole, {
      showAllSchoolStudents,
    });
  }, [cloudAttendances, cloudTick, effectiveStudents, activeCounselor, activeRole, showAllSchoolStudents]);

  // Wizard Modal State
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<BKJournalEntry | null>(null);
  const [wizardPresetData, setWizardPresetData] = useState<JurnalWizardPresetData | null>(null);
  const [includeAutoInPrint, setIncludeAutoInPrint] = useState(true);
  const [pendingDeleteJournalId, setPendingDeleteJournalId] = useState<string | null>(null);

  // List of classes strictly from this school's students & admin-created classes
  const classList = React.useMemo(() => {
    const set = new Set<string>();
    effectiveStudents.forEach((s) => {
      if (s.class && s.class !== 'Kelas -') set.add(s.class);
    });
    (schoolCustomClasses || []).forEach((item) => {
      const raw = typeof item === 'string' ? item : item?.label || '';
      const clean = normalizeCanonicalClassName(raw) || String(raw).trim();
      if (!clean) return;
      if (!isAmpuFilterActive || assignedRombels.length === 0 || isClassAllowed(clean, assignedRombels)) {
        set.add(clean.startsWith('Kelas') ? clean : `Kelas ${clean}`);
      }
    });
    if (set.size > 0) {
      return Array.from(set).filter(Boolean).sort(compareClassNames);
    }
    if (isAmpuFilterActive && assignedRombels.length > 0) {
      return assignedRombels
        .map((c) => (c.startsWith('Kelas') ? c : `Kelas ${c}`))
        .sort(compareClassNames);
    }
    return [];
  }, [effectiveStudents, schoolCustomClasses, isAmpuFilterActive, assignedRombels]);

  // AI Jurnal Analyzer States
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<{
    summary?: string;
    highlights?: string[];
    suggestions?: string[];
    teacherWellbeing?: string;
  } | string | null>(null);
  const [offlineAnalysisObj, setOfflineAnalysisObj] = useState<any | null>(null);

  // Handle incoming journal preset navigation if provided
  useEffect(() => {
    if (presetJournalData) {
      setEditingEntry(null);
      setWizardPresetData({
        ...presetJournalData,
        activityType: presetJournalData.activityType || 'Bimbingan Klasikal',
      });
      setIsWizardOpen(true);
      if (onClearPresetJournalData) {
        onClearPresetJournalData();
      }
    }
  }, [presetJournalData]);

  // Background Google sync trigger on journal edits
  useEffect(() => {
    setCloudCollectionData('bk_daily_journals', journalEntries, activeCounselor?.schoolId);
    if (isInitialMountJournal.current) {
      isInitialMountJournal.current = false;
      return;
    }
    triggerBackgroundAutoSync();
  }, [journalEntries, activeCounselor?.schoolId]);

  // Realtime subscriber for Firestore changes
  useEffect(() => {
    const sId = activeCounselor?.schoolId;
    const unsubJournals = subscribeCloudCollection<BKJournalEntry>(
      'bk_daily_journals',
      (data) => {
        const deletedSet = new Set(getDeletedIds());
        setJournalEntries(data.filter((j) => j && j.isDeleted !== true && !deletedSet.has(String(j.id))));
      },
      sId
    );
    const bump = () => setCloudTick((t) => t + 1);
    const unsubHv = subscribeCloudCollection('bk_home_visits', bump, sId);
    const unsubSm = subscribeCloudCollection('bk_parent_summons', bump, sId);
    const unsubAch = subscribeCloudCollection('bk_achievements', bump, sId);
    const unsubAtt = subscribeCloudCollection('bk_attendance_history', bump, sId);
    const unsubAttendances = subscribeSchoolAttendances(sId, (docs) => {
      setCloudAttendances(docs);
    });
    const unsubProg = subscribeCloudCollection('bk_class_teaching_progress', bump, sId);

    return () => {
      unsubJournals();
      unsubHv();
      unsubSm();
      unsubAch();
      unsubAtt();
      unsubAttendances();
      unsubProg();
    };
  }, [activeCounselor?.schoolId]);

  // Open wizard when editing an existing manual entry
  useEffect(() => {
    if (editingEntry) {
      setWizardPresetData(null);
      setIsWizardOpen(true);
    }
  }, [editingEntry]);

  const handleOpenNewWizard = () => {
    setEditingEntry(null);
    setWizardPresetData(null);
    setIsWizardOpen(true);
  };

  const handleCloseWizard = () => {
    setIsWizardOpen(false);
    setEditingEntry(null);
    setWizardPresetData(null);
  };

  const handleWizardSaved = (savedEntry: BKJournalEntry, savedAttendancesCount: number) => {
    const isEdit = Boolean(editingEntry && editingEntry.id === savedEntry.id);
    if (isEdit) {
      setJournalEntries((prev) =>
        prev.map((item) => (item.id === savedEntry.id ? savedEntry : item))
      );
    } else {
      setJournalEntries((prev) => [savedEntry, ...prev.filter((item) => item.id !== savedEntry.id)]);
      if (onAddActivityLog) {
        onAddActivityLog({
          type: 'attendance',
          title: `Log Jurnal: ${savedEntry.activityType}`,
          description: `${savedEntry.title} (${savedEntry.target})`,
          studentName: '-',
          studentClass: '-',
        });
      }
    }
    if (savedEntry.date && savedEntry.date !== selectedDate) {
      setSelectedDate(savedEntry.date);
    }
    handleCloseWizard();
    showToast(
      savedAttendancesCount > 0
        ? `Jurnal & absensi (${savedAttendancesCount} siswa) berhasil disimpan`
        : 'Jurnal berhasil disimpan',
      'success'
    );
  };

  const handleDeleteEntry = (id: string) => {
    setPendingDeleteJournalId(id);
  };

  const executeDeleteEntry = async (id: string) => {
    setPendingDeleteJournalId(null);
    if (!isValidDeleteId(id)) {
      showToast('Gagal: ID jurnal tidak valid, hapus dibatalkan', 'error');
      return;
    }
    const res = safeFilterSingleDelete(journalEntries, id);
    if (!res.ok) return;
    const targetEntry = res.removed;
    setJournalEntries((prev) => {
      const next = safeFilterSingleDelete(prev, id);
      return next.ok ? next.next : prev;
    });
    registerDeletedId(id);
    await softDeleteFromFirestore('bk_daily_journals', targetEntry || id, {
      deletedBy: activeCounselor?.name || 'Guru BK',
      deletedReason: 'Dihapus dari Jurnal Harian',
      entityType: 'Jurnal Harian',
      nama: targetEntry?.title || id,
      kelas: targetEntry?.target || '',
    });
    showToast('Catatan jurnal dihapus', 'info');
  };

  // Scan current day automatic activities
  const currentDayServices = services.filter(s => s.date === selectedDate);
  const currentDayViolations = violations.filter(v => v.date === selectedDate);
  const currentSchoolId = activeCounselor?.schoolId;

  const homeVisits: any[] = getCloudCollectionData('bk_home_visits', currentSchoolId);
  const currentDayHomeVisits = homeVisits.filter(
    hv => hv.date === selectedDate && isTargetAllowedByAmpu(hv.studentClass, hv.studentId)
  );

  const summons: any[] = getCloudCollectionData('bk_parent_summons', currentSchoolId);
  const currentDaySummons = summons.filter(
    sm => (sm.summonDate || sm.date) === selectedDate && isTargetAllowedByAmpu(sm.studentClass, sm.studentId)
  );

  const achievements: any[] = getCloudCollectionData('bk_achievements', currentSchoolId);
  const currentDayAchievements = achievements.filter(
    a => a.date === selectedDate && isTargetAllowedByAmpu(a.studentClass, a.studentId)
  );

  const attendanceHistory: any[] = mergedAttendanceHistory;
  const currentDayAttendance = attendanceHistory.filter(att => normalizeDateStr(att.date) === normalizeDateStr(selectedDate));

  // Map services & violations to standard structures
  const mappedAutoActivities = [
    ...currentDayServices.map(s => ({
      id: `auto-s-${s.id}`,
      time: `${s.startTime} - ${s.endTime}`,
      type: 'Layanan BK Konseling',
      title: `${s.serviceType}: ${s.problem}`,
      target: s.students.map(st => `${st.name} (${st.class})`).join(', '),
      notes: `Sesi ${s.status}. Deskripsi: ${s.description}. Rekomendasi Tindak Lanjut: ${s.followUp}`,
      status: s.status === 'Selesai' ? 'Selesai' : s.status === 'Terjadwal' ? 'Dalam Proses' : 'Perlu Tindak Lanjut',
      absentStudents: undefined as string | undefined,
      raw: s
    })),
    ...currentDayViolations.map(v => ({
      id: `auto-v-${v.id}`,
      time: v.time || '10:00',
      type: 'Pembinaan Karakter',
      title: `Dukungan Karakter: ${v.category}`,
      target: `${v.studentName} (${v.studentClass})`,
      notes: `Bobot Pendampingan: +${v.pointsAdded}. Kejadian di: ${v.location || 'Sekolah'}. Keterangan: ${v.notes || '-'}`,
      status: v.handledBy && v.handledBy !== 'Belum Ditangani' ? 'Selesai' : 'Perlu Tindak Lanjut',
      absentStudents: undefined as string | undefined,
      raw: v
    })),
    ...currentDayHomeVisits.map(hv => ({
      id: `auto-hv-${hv.id}`,
      time: '09:00 - 10:30',
      type: 'Home Visit (Kunjungan Rumah)',
      title: `Home Visit No: ${hv.reportNumber}`,
      target: `Siswa ${hv.studentName} (${hv.studentClass}) & Ortu/Wali (${hv.parentNameMet})`,
      notes: `Alamat: ${hv.address}. Tujuan: ${hv.purpose}. Hasil: ${hv.result}. Kesepakatan: ${hv.agreement}`,
      status: 'Selesai',
      absentStudents: undefined as string | undefined,
      raw: hv
    })),
    ...currentDaySummons.map(sm => ({
      id: `auto-sm-${sm.id}`,
      time: sm.summonTime || '09:00',
      type: 'Pemanggilan Orang Tua',
      title: `Pemanggilan Orang Tua - No: ${sm.letterNumber}`,
      target: `Siswa ${sm.studentName} (${sm.studentClass}) & Ortu (${sm.parentName})`,
      notes: `Tempat: ${sm.summonPlace}. Agenda: ${sm.agenda}. Status Kehadiran: ${sm.status}`,
      status: sm.status === 'Hadir' ? 'Selesai' : 'Dalam Proses',
      absentStudents: undefined as string | undefined,
      raw: sm
    })),
    ...currentDayAchievements.map(a => ({
      id: `auto-ach-${a.id}`,
      time: a.time || '08:00',
      type: 'Apresiasi & Prestasi',
      title: `Prestasi: ${a.achievementName}`,
      target: `${a.studentName} (${a.studentClass})`,
      notes: `Kategori: ${a.category}. Poin Reward: +${a.pointsReward}. Catatan: ${a.notes || '-'}`,
      status: 'Selesai',
      absentStudents: undefined as string | undefined,
      raw: a
    })),
    ...currentDayAttendance.map(att => {
      const recs = att.records || [];
      const hCount = recs.filter((r: any) => r.status === 'H').length;
      const tCount = recs.filter((r: any) => r.status === 'T').length;
      const sCount = recs.filter((r: any) => r.status === 'S').length;
      const iCount = recs.filter((r: any) => r.status === 'I').length;
      const aCount = recs.filter((r: any) => r.status === 'A').length;
      const absentRecs = recs.filter((r: any) => r.status !== 'H');
      const absentStr = absentRecs.length > 0
        ? absentRecs.map((r: any) => `${r.studentName} (${r.status === 'S' ? 'Sakit' : r.status === 'I' ? 'Izin' : r.status === 'T' ? 'Terlambat' : 'Alpa'}${r.notes ? ` - ${r.notes}` : ''})`).join(', ')
        : 'Nihil (Semua siswa hadir)';
      const inputInfo = att.inputBy
        ? `${att.inputBy}${att.inputByRole ? ` (${att.inputByRole})` : ''}`
        : (att.submittedBy || 'Guru BK');

      return {
        id: `auto-att-${att.id || att.class}-${att.date}`,
        time: '07:15 - 07:45',
        type: 'Presensi / Absensi Harian',
        title: `Presensi Siswa: ${att.class}`,
        target: att.class,
        notes: `Tingkat Kehadiran: ${recs.length > 0 ? Math.round(((hCount + tCount) / recs.length) * 100) : 100}% (${hCount} Hadir, ${tCount} Terlambat, ${sCount} Sakit, ${iCount} Izin, ${aCount} Alpa dari ${recs.length} siswa). Diinput oleh: ${inputInfo}.`,
        status: 'Selesai',
        absentStudents: absentStr,
        raw: att
      };
    })
  ];

  // Fast quick-add from auto activities to wizard modal
  const handleImportAutoToManual = (auto: typeof mappedAutoActivities[0]) => {
    const times = auto.time.split(' - ');
    const sTime = times[0] || '08:00';
    const eTime = times[1] || '08:45';

    let manualActType: BKJournalEntry['activityType'] = 'Lain-lain';
    if (auto.type.includes('Layanan')) {
      manualActType = auto.title.includes('Konseling') ? 'Lain-lain' : 'Bimbingan Klasikal';
    } else if (auto.type.includes('Disiplin') || auto.type.includes('Pembinaan')) {
      manualActType = 'Kasus Mendesak';
    } else if (auto.type.includes('Presensi') || auto.type.includes('Absensi')) {
      manualActType = 'Bimbingan Klasikal';
    }

    setEditingEntry(null);
    setWizardPresetData({
      startTime: sTime,
      endTime: eTime,
      activityType: manualActType,
      title: auto.title,
      description: auto.notes,
      target: auto.target,
      className: auto.target,
      absentStudents: auto.absentStudents,
      status: auto.status as BKJournalEntry['status'],
    });
    setIsWizardOpen(true);
  };

  // Batch import all auto activities for selected date into manual journal
  const handleImportAllTodayAutoToManual = () => {
    if (mappedAutoActivities.length === 0) {
      showToast('Tidak ada aktivitas otomatis untuk tanggal ini.', 'info');
      return;
    }

    const newEntries: BKJournalEntry[] = mappedAutoActivities.map((auto, idx) => {
      const times = auto.time.split(' - ');
      const sTime = times[0] || '08:00';
      const eTime = times[1] || '08:45';

      let manualActType: BKJournalEntry['activityType'] = 'Lain-lain';
      if (auto.type.includes('Layanan')) {
        manualActType = 'Bimbingan Klasikal';
      } else if (auto.type.includes('Pembinaan')) {
        manualActType = 'Kasus Mendesak';
      } else if (auto.type.includes('Presensi') || auto.type.includes('Absensi')) {
        manualActType = 'Bimbingan Klasikal';
      }

      return {
        id: `j-auto-batch-${Date.now()}-${idx}`,
        date: selectedDate,
        startTime: sTime,
        endTime: eTime,
        activityType: manualActType,
        title: auto.title,
        description: auto.notes,
        target: auto.target,
        absentStudents: auto.absentStudents || undefined,
        status: (auto.status === 'Selesai' ? 'Selesai' : 'Perlu Tindak Lanjut') as BKJournalEntry['status'],
        counselorId: activeCounselor.id,
        createdAt: new Date().toISOString()
      };
    });

    setJournalEntries(prev => [...newEntries, ...prev]);
    newEntries.forEach(ne => saveToFirestore('bk_daily_journals', ne));
    showToast(`Berhasil mengimpor ${mappedAutoActivities.length} kegiatan otomatis ke Jurnal Harian permanen!`, 'success');
  };

  // Filter journal manual entries for selected date (include Guru/Wali entries via Form Share & Wizard)
  const filteredManualEntries = journalEntries.filter(
    entry =>
      entry.date === selectedDate &&
      (activeCounselor.id === 'admin' ||
        activeCounselor.id === 'c1' ||
        entry.counselorId === activeCounselor.id ||
        entry.source === 'form_share' ||
        entry.source === 'manual_wizard') &&
      isTargetAllowedByAmpu(entry.target)
  );

  // Total events on this day
  const totalItemsCount = filteredManualEntries.length + (includeAutoInPrint ? mappedAutoActivities.length : 0);

  // Handle formal PDF print export
  const handlePrintPDF = () => {
    downloadJournalPDF(
      selectedDate,
      activeCounselor,
      filteredManualEntries,
      includeAutoInPrint,
      mappedAutoActivities
    );
  };

  // Reset analysis when date shifts
  useEffect(() => {
    setAnalysisResult(null);
    setOfflineAnalysisObj(null);
  }, [selectedDate]);

  const handleAnalyzeDay = async () => {
    const activities = [
      ...filteredManualEntries.map(e => ({
        type: `Manual: ${e.activityType}`,
        title: e.title,
        target: e.target,
        notes: e.description,
        status: e.status
      })),
      ...mappedAutoActivities.map(a => ({
        type: `Otomatis: ${a.type}`,
        title: a.title,
        target: a.target,
        notes: a.notes,
        status: a.status
      }))
    ];

    if (activities.length === 0) {
      showToast('Tidak ada kegiatan (manual maupun otomatis) yang tercatat pada tanggal ini untuk dianalisis.', 'info');
      return;
    }

    setIsAnalyzing(true);
    setAnalysisResult(null);
    setOfflineAnalysisObj(null);

    // Try server API first
    try {
      const response = await apiFetch('/api/gemini/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'daily_journal',
          date: selectedDate,
          activities
        })
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success && data.recommendation) {
          setAnalysisResult(data.recommendation);
          setIsAnalyzing(false);
          return;
        }
      }
    } catch (e) {
      console.warn('Daily analysis API failed or server-side key missing. Falling back to offline rule-based playbook.');
    }

    // Offline fallback analyzer (Dynamic, non-monotonous, non-repetitive!)
    setTimeout(() => {
      const allText = activities.map(a => `${a.title} ${a.notes} ${a.type}`).join(' ').toLowerCase();

      const isMapelHeavy = activities.some(a =>
        a.type.toLowerCase().includes('mengajar') ||
        a.title.toLowerCase().includes('mapel') ||
        a.title.toLowerCase().includes('kbm') ||
        a.title.toLowerCase().includes('pembelajaran') ||
        a.title.toLowerCase().includes('praktikum') ||
        a.title.toLowerCase().includes('asesmen')
      );

      let detectedFocus: string[] = [];
      if (allText.includes('mengajar') || allText.includes('kbm') || allText.includes('mapel')) detectedFocus.push('Kegiatan Belajar Mengajar (KBM Mapel)');
      if (allText.includes('praktikum') || allText.includes('proyek') || allText.includes('p5')) detectedFocus.push('Praktikum & Pembelajaran Berbasis Proyek');
      if (allText.includes('asesmen') || allText.includes('ujian') || allText.includes('kuis') || allText.includes('nilai')) detectedFocus.push('Asesmen & Evaluasi Pembelajaran');
      if (allText.includes('klasikal') || allText.includes('bimbingan')) detectedFocus.push('Layanan Bimbingan Klasikal/Kelompok');
      if (allText.includes('konseling') || allText.includes('mediasi')) detectedFocus.push('Konseling & Pendampingan Siswa');
      if (allText.includes('orang tua') || allText.includes('wali murid')) detectedFocus.push('Konsultasi & Sinergi Orang Tua');
      if (allText.includes('rapat') || allText.includes('koordinasi')) detectedFocus.push('Rapat & Pembinaan Sekolah');

      if (detectedFocus.length === 0) {
        detectedFocus.push(isMapelHeavy ? 'Pengelolaan Pembelajaran Kelas & Pendampingan' : 'Pengembangan Iklim Belajar & Pembinaan Pendidik');
      }

      setOfflineAnalysisObj({
        tren: `Aktivitas harian hari ini berfokus pada: ${detectedFocus.join(', ')}. Suasana pelaksanaan agenda belajar mengajar dan pembinaan siswa terpantau berjalan lancar dan produktif.`,
        prioritas: activities.length > 0 ? activities[0].target : 'Peserta didik & Kelas sasaran hari ini.',
        rekomendasi: [
          isMapelHeavy
            ? 'Gunakan metode pembelajaran variatif (diskusi interaktif/PBL/praktikum) untuk meningkatkan keterlibatan siswa di kelas.'
            : 'Pertahankan komunikasi empatik dan sinergi bersama wali kelas untuk memantau perkembangan siswa secara berkala.',
          'Sediakan waktu 5-10 menit di akhir kegiatan untuk memberikan umpan balik (feedback) apresiatif kepada peserta didik.',
          'Pastikan catatan jurnal dan instrumen penilaian/bimbingan terdokumentasi dengan rapi sebagai bahan evaluasi mingguan.'
        ],
        wellbeing: 'Apresiasi yang tinggi untuk dedikasi tulus Anda hari ini. Luangkan waktu sejenak untuk memejamkan mata, mengatur napas rileks, dan nikmati waktu istirahat yang berkualitas bersama keluarga.'
      });
      setIsAnalyzing(false);
    }, 1200);
  };

  // Quick navigation dates
  const handleSetRelativeDate = (daysOffset: number) => {
    const today = new Date();
    const targetDate = new Date(today.setDate(today.getDate() + daysOffset));
    const offset = targetDate.getTimezoneOffset();
    const localDate = new Date(targetDate.getTime() - (offset * 60 * 1000));
    setSelectedDate(localDate.toISOString().split('T')[0]);
  };

  // All historical entries combined (manual + auto)
  const allHistoryEntries = useMemo(() => {
    const manual = journalEntries
      .filter(
        e =>
          (activeCounselor.id === 'admin' ||
            activeCounselor.id === 'c1' ||
            e.counselorId === activeCounselor.id ||
            e.source === 'form_share' ||
            e.source === 'manual_wizard') &&
          isTargetAllowedByAmpu(e.target)
      )
      .map(e => ({
        id: e.id,
        date: e.date,
        time: `${e.startTime} - ${e.endTime}`,
        activityType: e.activityType,
        title: e.title,
        description: e.description,
        target: e.target,
        status: e.status,
        absentStudents: e.absentStudents,
        proofPhotoUrl: e.proofPhotoUrl,
        proofPhotoName: e.proofPhotoName,
        counselorId: e.counselorId,
        isAuto: false,
        rawEntry: e
      }));

    const auto = getRangeAutoActivities('2000-01-01', '2099-12-31').map(a => ({
      id: a.id,
      date: a.date,
      time: a.time,
      activityType: a.type,
      title: a.title,
      description: a.notes,
      target: a.target,
      status: a.status,
      absentStudents: a.absentStudents || undefined,
      proofPhotoUrl: undefined,
      proofPhotoName: undefined,
      counselorId: 'system',
      isAuto: true,
      rawEntry: null
    }));

    const list: any[] = [...manual];
    if (includeAutoInPrint) {
      list.push(...auto);
    }

    return list.sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time));
  }, [journalEntries, services, violations, activeCounselor, includeAutoInPrint, isAmpuFilterActive, assignedRombels, mergedAttendanceHistory]);

  const filteredHistoryEntries = useMemo(() => {
    const q = historySearch.toLowerCase().trim();
    return allHistoryEntries.filter(entry => {
      const matchQuery = !q ||
        entry.title.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q) ||
        entry.target.toLowerCase().includes(q) ||
        entry.activityType.toLowerCase().includes(q) ||
        entry.date.includes(q);

      const matchType = historyActivityType === 'Semua' || entry.activityType === historyActivityType;
      
      let matchMonth = true;
      if (historySelectedMonth !== 'Semua') {
        matchMonth = entry.date.startsWith(historySelectedMonth);
      }

      return matchQuery && matchType && matchMonth;
    });
  }, [allHistoryEntries, historySearch, historyActivityType, historySelectedMonth]);

  if (embeddedPdfOnly) {
    return (
      <div className="bg-white border-2 border-[#141418] rounded-2xl p-4 sm:p-5 space-y-4 shadow-[3px_3px_0px_#141418]">
        <div>
          <h3 className="text-[16px] font-extrabold text-[#141418]">
            Rekap Jurnal Harian (Rentang Tanggal)
          </h3>
          <p className="text-[12px] text-[#52525B] font-medium mt-0.5 leading-relaxed">
            Unduh rekapitulasi semua kegiatan jurnal dalam rentang tanggal tertentu ke file PDF resmi.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10.5px] font-extrabold text-[#52525B] uppercase tracking-wider block">
              Mulai Tanggal
            </label>
            <input
              type="date"
              value={rangeStartDate}
              onChange={(e) => setRangeStartDate(e.target.value)}
              className="w-full px-3 py-2.5 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-extrabold text-[#141418]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10.5px] font-extrabold text-[#52525B] uppercase tracking-wider block">
              Sampai Tanggal
            </label>
            <input
              type="date"
              value={rangeEndDate}
              onChange={(e) => setRangeEndDate(e.target.value)}
              className="w-full px-3 py-2.5 bg-[#FAF9F5] border-2 border-[#141418] rounded-xl text-xs font-extrabold text-[#141418]"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-bold text-[#141418] cursor-pointer">
          <input
            type="checkbox"
            checked={includeAutoInPrint}
            onChange={(e) => setIncludeAutoInPrint(e.target.checked)}
            className="w-4 h-4 rounded border-2 border-[#141418] accent-[#00685f]"
          />
          <span>Sertakan aktivitas otomatis (layanan, pelanggaran, absensi)</span>
        </label>

        <div className="flex justify-end pt-2 border-t-2 border-[#141418]/10">
          <button
            type="button"
            onClick={handleDownloadRangePDF}
            className="px-5 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] shadow-[2px_2px_0px_#141418] font-extrabold text-xs rounded-xl flex items-center gap-2 cursor-pointer active:translate-y-[1px] active:shadow-none"
          >
            <Printer className="w-4 h-4" />
            <span>Unduh Rekap Jurnal</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-[110px] md:pb-8 min-w-0">
      
      {/* Header Banner */}
      <PageHeaderBanner
        category="Beranda & Jurnal"
        title="Jurnal Harian Kegiatan Guru BK"
        description="Catatan formal harian pelaksanaan bimbingan klasikal, konseling individual, mediasi kasus, rapat dinas, serta arsip cetak format dinas."
        icon={<ClipboardList className="w-5 h-5" />}
        badge={formatIndonesianDate(selectedDate)}
        workflowHint="1. Pilih Tanggal Jurnal › 2. Tambah Aktivitas Manual atau Impor Otomatis › 3. Klik Cetak PDF untuk format rekap resmi"
        stats={[
          { label: 'Tanggal', value: selectedDate },
          { label: 'Catatan Manual', value: filteredManualEntries.length },
          { label: 'Aktivitas Otomatis', value: mappedAutoActivities.length },
          { label: 'Total Hari Ini', value: totalItemsCount, color: 'text-[#00685f]' }
        ]}
        actions={
          <div className="w-full space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={async () => {
                  const shareUrl = getAbsensiShareUrl(activeCounselor?.schoolId);
                  try {
                    await navigator.clipboard.writeText(shareUrl);
                  } catch {}
                  setShareLinkCopied(true);
                  showToast('Link Form Jurnal & Absensi berhasil disalin untuk dibagikan ke guru!', 'success');
                  setTimeout(() => setShareLinkCopied(false), 3000);
                }}
                className="neo-btn-sm flex items-center justify-center gap-1.5 px-3 py-2 bg-[#FAF9F5] text-[#141418] text-[11.5px] font-extrabold"
                title="Salin link Form Share Jurnal & Absensi untuk Guru lain"
              >
                {shareLinkCopied ? <Check className="w-3.5 h-3.5 text-[#00A862]" /> : <Share2 className="w-3.5 h-3.5" />}
                <span>{shareLinkCopied ? 'Tersalin' : 'Bagikan Form'}</span>
              </button>

              <button
                onClick={handlePrintPDF}
                className="neo-btn-sm flex items-center justify-center gap-1.5 px-3 py-2 bg-[#141418] text-[#FFFFFF] text-[11.5px] font-extrabold"
                title="Cetak/Unduh Jurnal Hari Ini (PDF)"
              >
                <Printer className="w-3.5 h-3.5 text-[#FFC224]" />
                <span>Cetak PDF</span>
              </button>
            </div>

            <label className="flex items-center gap-2 text-[11.5px] font-bold text-[#141418] bg-[#FAF9F5] border-[1.4px] border-[#141418]/30 rounded-[10px] px-3 py-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeAutoInPrint}
                onChange={(e) => setIncludeAutoInPrint(e.target.checked)}
                className="w-4 h-4 rounded accent-[#141418] cursor-pointer"
              />
              <span>Sertakan layanan otomatis di PDF</span>
            </label>
          </div>
        }
      />

      {activeRole === 'guru_bk' && assignedRombels.length > 0 && onToggleShowAllSchoolStudents && (
        <RombelScopeToggle
          showAllSchoolStudents={Boolean(showAllSchoolStudents)}
          onToggle={onToggleShowAllSchoolStudents}
          assignedRombels={assignedRombels}
          assignedCount={assignedOnlyStudentsCount ?? students?.length ?? 0}
          totalSchoolCount={totalSchoolStudentsCount ?? students?.length ?? 0}
        />
      )}

      {/* Mode Switcher Navigation Tabs */}
      <div className="grid grid-cols-2 gap-1.5 bg-[#ECEAE2] border-[1.8px] border-[#141418] p-1.5 rounded-[14px]">
        <button
          onClick={() => setViewMode('daily')}
          className={`relative min-h-[42px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[10px] text-[11.5px] font-extrabold transition-colors cursor-pointer ${
            viewMode === 'daily'
              ? 'text-[#141418]'
              : 'text-[#52525B] hover:text-[#141418]'
          }`}
        >
          {viewMode === 'daily' && (
            <motion.span
              layoutId="jurnal-tab-morph"
              transition={SHAPE_MORPH_SPRING}
              aria-hidden="true"
              className="absolute inset-0 rounded-[10px] bg-[#FFC224] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418]"
            />
          )}
          <Calendar className="relative z-10 w-3.5 h-3.5 shrink-0" />
          <span className="relative z-10 truncate">Catat Hari Ini</span>
        </button>

        <button
          onClick={() => setViewMode('history')}
          className={`relative min-h-[42px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[10px] text-[11.5px] font-extrabold transition-colors cursor-pointer ${
            viewMode === 'history'
              ? 'text-[#141418]'
              : 'text-[#52525B] hover:text-[#141418]'
          }`}
        >
          {viewMode === 'history' && (
            <motion.span
              layoutId="jurnal-tab-morph"
              transition={SHAPE_MORPH_SPRING}
              aria-hidden="true"
              className="absolute inset-0 rounded-[10px] bg-[#FFC224] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418]"
            />
          )}
          <History className="relative z-10 w-3.5 h-3.5 shrink-0" />
          <span className="relative z-10 truncate">Riwayat ({allHistoryEntries.length})</span>
        </button>
      </div>

      {viewMode === 'history' ? (
        /* HISTORY MODE VIEW */
        <div className="space-y-4 animate-in fade-in duration-200">
          {/* History Search & Filters Bar */}
          <div className="neo-card p-3.5 space-y-3">
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#52525B] pointer-events-none" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Cari judul, deskripsi, sasaran..."
                  className="neo-input w-full pl-9 pr-8 py-2 text-[12.5px] font-semibold"
                />
                {historySearch && (
                  <button
                    onClick={() => setHistorySearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#141418] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <select
                  value={historyActivityType}
                  onChange={(e) => setHistoryActivityType(e.target.value)}
                  className="neo-input w-full min-w-0 px-2.5 py-2 text-[12px] font-bold"
                >
                  <option value="Semua">Semua Kegiatan</option>
                  <option value="Bimbingan Klasikal">Bimbingan Klasikal</option>
                  <option value="Bimbingan Kelompok">Bimbingan Kelompok</option>
                  <option value="Konseling Individual">Konseling Individual</option>
                  <option value="Konsultasi Guru & Ortu">Konsultasi Guru & Ortu</option>
                  <option value="Mediasi & Konferensi Kasus">Mediasi & Konferensi Kasus</option>
                  <option value="Home Visit (Kunjungan Rumah)">Home Visit</option>
                  <option value="Administrasi & Pengembangan BK">Administrasi & Pengembangan BK</option>
                  <option value="Layanan BK Konseling">Layanan BK Konseling (Auto)</option>
                  <option value="Pembinaan Karakter">Pembinaan Karakter (Auto)</option>
                </select>

                <select
                  value={historySelectedMonth}
                  onChange={(e) => setHistorySelectedMonth(e.target.value)}
                  className="neo-input w-full min-w-0 px-2.5 py-2 text-[12px] font-bold"
                >
                  <option value="Semua">Semua Bulan</option>
                  <option value="2026-07">Juli 2026</option>
                  <option value="2026-08">Agustus 2026</option>
                  <option value="2026-09">September 2026</option>
                  <option value="2026-10">Oktober 2026</option>
                  <option value="2026-11">November 2026</option>
                  <option value="2026-12">Desember 2026</option>
                  <option value="2026-01">Januari 2026</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() =>
                  onOpenPusatBerkas
                    ? onOpenPusatBerkas({
                        docId: 'rekap-jurnal',
                        startDate: rangeStartDate,
                        endDate: rangeEndDate,
                      })
                    : handleDownloadRangePDF()
                }
                className="neo-btn-sm w-full px-3.5 py-2.5 bg-[#FAF9F5] text-[#141418] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak</span>
              </button>
            </div>

            {/* Quick Metrics */}
            <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-gray-100 text-xs">
              <div className="p-3 bg-teal-50/60 rounded-xl border border-teal-100">
                <span className="text-gray-500 text-[10px] font-bold block uppercase">Total Jurnal Tampil</span>
                <span className="text-base font-black text-[#00685f]">{filteredHistoryEntries.length} Sesi</span>
              </div>
              <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-100">
                <span className="text-gray-500 text-[10px] font-bold block uppercase">Bimbingan Klasikal</span>
                <span className="text-base font-black text-blue-700">
                  {filteredHistoryEntries.filter(e => e.activityType === 'Bimbingan Klasikal').length} Sesi
                </span>
              </div>
              <div className="p-3 bg-amber-50/60 rounded-xl border border-amber-100">
                <span className="text-gray-500 text-[10px] font-bold block uppercase">Konseling & Mediasi</span>
                <span className="text-base font-black text-amber-700">
                  {filteredHistoryEntries.filter(e => e.activityType.includes('Konseling') || e.activityType.includes('Mediasi')).length} Sesi
                </span>
              </div>
              <div className="p-3 bg-[#EEF3FF]/60 rounded-xl border border-[#141418]/20">
                <span className="text-gray-500 text-[10px] font-bold block uppercase">Jurnal Manual Guru</span>
                <span className="text-base font-black text-[#143B9E]">
                  {filteredHistoryEntries.filter(e => !e.isAuto).length} Catatan
                </span>
              </div>
            </div>
          </div>

          {/* Entries Cards List */}
          {filteredHistoryEntries.length === 0 ? (
            <div className="bg-white rounded-2xl p-12 text-center border border-gray-200 space-y-3">
              <BookOpen className="w-10 h-10 text-gray-300 mx-auto" />
              <h4 className="text-base font-bold text-gray-700">Tidak Ada Riwayat Jurnal Ditemukan</h4>
              <p className="text-xs text-gray-500 max-w-md mx-auto">
                Coba ubah kata kunci pencarian atau filter kategori/bulan di atas.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              {filteredHistoryEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="bg-white rounded-2xl p-5 border border-[#bcc9c6]/30 shadow-xs hover:border-[#00685f]/50 transition-all space-y-3 relative group"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-1 bg-[#00685f] text-white rounded-lg text-[11px] font-black tracking-wide flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        <span>{formatIndonesianDate(entry.date)}</span>
                      </span>

                      <span className="px-2.5 py-1 bg-gray-100 text-gray-700 rounded-lg text-[11px] font-bold flex items-center gap-1">
                        <Clock className="w-3 h-3 text-gray-500" />
                        <span>{entry.time}</span>
                      </span>

                      <span className="px-2.5 py-1 bg-teal-50 text-[#00685f] border border-teal-200 rounded-lg text-[11px] font-bold">
                        {entry.activityType}
                      </span>

                      {entry.isAuto && (
                        <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded-md text-[10px] font-extrabold uppercase">
                          Rekam Otomatis
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 self-end sm:self-auto">
                      <button
                        onClick={() => setSelectedJournalDetail(entry)}
                        className="px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                        title="Lihat Detail Lengkap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Detail</span>
                      </button>

                      {!entry.isAuto && entry.rawEntry && (
                        <>
                          <button
                            onClick={() => {
                              setSelectedDate(entry.date);
                              setEditingEntry(entry.rawEntry);
                              setViewMode('daily');
                            }}
                            className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                            title="Ubah Jurnal Ini"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Ubah</span>
                          </button>

                          <button
                            onClick={() => handleDeleteEntry(entry.id)}
                            className="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                            title="Hapus Catatan"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Title & Target */}
                  <div>
                    <h4 className="text-base font-extrabold text-[#0b1c30] leading-snug">
                      {entry.title}
                    </h4>
                    <p className="text-xs font-bold text-[#00685f] mt-1 flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" />
                      <span>Sasaran / Peserta: {entry.target}</span>
                    </p>
                  </div>

                  {/* Description */}
                  <p className="text-xs text-gray-700 leading-relaxed bg-gray-50 p-3 rounded-xl border border-gray-100">
                    {entry.description}
                  </p>

                  {/* Additional details */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-gray-500 font-medium">
                    {entry.absentStudents && (
                      <div className="text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                        <strong>Ketidakhadiran:</strong> {entry.absentStudents}
                      </div>
                    )}

                    {entry.proofPhotoUrl && (
                      <div className="flex items-center gap-2">
                        <img
                          src={entry.proofPhotoUrl}
                          alt="Bukti Foto"
                          className="w-10 h-10 object-cover rounded-lg border border-gray-300"
                        />
                        <span className="text-[10px] text-gray-500 font-semibold">{entry.proofPhotoName || 'Lampiran Foto Kegiatan'}</span>
                      </div>
                    )}

                    <span className="ml-auto px-2 py-0.5 bg-emerald-50 text-emerald-700 font-extrabold rounded text-[10px] uppercase">
                      Status: {entry.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Journal Detail Modal */}
          {selectedJournalDetail && (
            <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs animate-in fade-in">
              <div className="bg-white rounded-3xl p-6 max-w-2xl w-full space-y-5 shadow-2xl border border-gray-200 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                  <div className="flex items-center gap-2 text-[#00685f]">
                    <ClipboardList className="w-5 h-5" />
                    <h3 className="text-base font-extrabold text-[#0b1c30]">
                      Detail Jurnal BK ({formatIndonesianDate(selectedJournalDetail.date)})
                    </h3>
                  </div>
                  <button
                    onClick={() => setSelectedJournalDetail(null)}
                    className="text-gray-400 hover:text-gray-600 font-black text-sm"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-2 gap-3 bg-gray-50 p-4 rounded-2xl border border-gray-100">
                    <div>
                      <span className="text-gray-400 font-bold uppercase text-[10px]">Waktu Pelaksanaan:</span>
                      <p className="font-extrabold text-gray-800 text-sm mt-0.5">{selectedJournalDetail.time}</p>
                    </div>
                    <div>
                      <span className="text-gray-400 font-bold uppercase text-[10px]">Jenis Kegiatan:</span>
                      <p className="font-extrabold text-[#00685f] text-sm mt-0.5">{selectedJournalDetail.activityType}</p>
                    </div>
                  </div>

                  <div>
                    <span className="text-gray-400 font-bold uppercase text-[10px]">Topik / Judul Kegiatan:</span>
                    <h4 className="text-base font-black text-[#0b1c30] mt-0.5">{selectedJournalDetail.title}</h4>
                  </div>

                  <div>
                    <span className="text-gray-400 font-bold uppercase text-[10px]">Sasaran / Peserta Didik:</span>
                    <p className="font-bold text-gray-800 bg-teal-50/60 p-2.5 rounded-xl border border-teal-100 mt-1">
                      {selectedJournalDetail.target}
                    </p>
                  </div>

                  <div>
                    <span className="text-gray-400 font-bold uppercase text-[10px]">Uraian Pelaksanaan & Evaluasi:</span>
                    <p className="text-gray-700 leading-relaxed bg-gray-50 p-3.5 rounded-xl border border-gray-200 whitespace-pre-line mt-1">
                      {selectedJournalDetail.description}
                    </p>
                  </div>

                  {selectedJournalDetail.absentStudents && (
                    <div>
                      <span className="text-amber-800 font-bold uppercase text-[10px]">Catatan Ketidakhadiran Siswa:</span>
                      <p className="text-amber-900 bg-amber-50 p-3 rounded-xl border border-amber-200 mt-1 font-semibold">
                        {selectedJournalDetail.absentStudents}
                      </p>
                    </div>
                  )}

                  {selectedJournalDetail.proofPhotoUrl && (
                    <div>
                      <span className="text-gray-400 font-bold uppercase text-[10px] block mb-1">Lampiran Foto Dokumentasi:</span>
                      <img
                        src={selectedJournalDetail.proofPhotoUrl}
                        alt="Foto Dokumentasi"
                        className="w-full max-h-64 object-cover rounded-2xl border border-gray-200"
                      />
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-gray-100 flex justify-end">
                  <button
                    onClick={() => setSelectedJournalDetail(null)}
                    className="px-5 py-2 bg-[#00685f] text-white rounded-xl text-xs font-bold hover:bg-[#005049]"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* DAILY MODE VIEW (Single-column mobile-safe Tactile Neo-Swiss flow) */
        <div className="space-y-5 min-w-0">
          {/* Date Control Bar */}
          <div className="neo-card p-3.5 space-y-3">
            {/* Quick buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSetRelativeDate(-1)}
                  className="neo-btn-sm px-3 py-1.5 bg-[#FAF9F5] text-[#141418] text-xs font-extrabold cursor-pointer"
                >
                  Kemarin
                </button>
                <button
                  type="button"
                  onClick={() => handleSetRelativeDate(0)}
                  className="neo-btn-sm px-3 py-1.5 bg-[#E7FBF0] text-[#05603A] text-xs font-extrabold cursor-pointer"
                >
                  Hari Ini
                </button>
              </div>
              <span className="text-[11px] font-extrabold text-[#141418] bg-[#FFF5D6] border-[1.5px] border-[#141418] px-2.5 py-1 rounded-lg uppercase tracking-wide whitespace-nowrap">
                {formatIndonesianDate(selectedDate)}
              </span>
            </div>

            {/* Formal picker */}
            <div className="space-y-1">
              <label className="text-[10.5px] font-extrabold text-[#52525B] uppercase tracking-wider block">
                Tanggal Jurnal
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#52525B]">
                  <Calendar className="w-4 h-4" />
                </span>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="neo-input w-full min-w-0 pl-9 pr-3 py-2 text-[13px] font-extrabold text-[#141418]"
                />
              </div>
            </div>
          </div>

          {/* Main Single-Column Stack: Form, Manual List, Rekap Rentang, Analyzer & Auto Logs */}
          <div className="flex flex-col gap-5 min-w-0">
            <div className="space-y-5 min-w-0">
              {/* Batch Import Today's Activities Banner */}
              {mappedAutoActivities.length > 0 && (
                <div className="neo-card p-3.5 bg-[#E7FBF0] flex flex-col gap-3">
                  <div className="flex items-start gap-2.5">
                    <span className="p-2 bg-[#141418] text-[#00C875] rounded-xl shrink-0">
                      <Lightbulb className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <h4 className="text-xs font-extrabold text-[#141418]">
                        Terdeteksi {mappedAutoActivities.length} Rekam Sesi Layanan & Pembinaan Hari Ini
                      </h4>
                      <p className="text-[11px] text-[#3F3F48] font-semibold mt-0.5 leading-snug">
                        Impor otomatis seluruh sesi konseling dan pembinaan karakter menjadi catatan jurnal permanen.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleImportAllTodayAutoToManual}
                    className="neo-btn-sm w-full px-4 py-2 bg-[#00C875] text-[#141418] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Impor Semua (1-Klik)</span>
                  </button>
                </div>
              )}

              {/* Trigger Button to Open 4-Step Wizard Modal */}
              <button
                type="button"
                onClick={handleOpenNewWizard}
                className="w-full flex items-center justify-center gap-2 py-3.5 px-4 bg-[#E7FBF0] border-2 border-dashed border-[#141418] rounded-2xl text-[#141418] text-xs font-extrabold shadow-[2px_2px_0px_#141418] active:translate-y-0.5 active:shadow-none transition-all cursor-pointer"
              >
                <Plus className="w-4.5 h-4.5" strokeWidth={2.6} />
                <span>Input Catat Kegiatan Baru (Manual)</span>
              </button>

              {/* List of Manual entries for selected date */}
              <div className="space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-extrabold text-[#141418] text-[15px] leading-tight">
                    Kegiatan Manual ({filteredManualEntries.length})
                  </h3>
                  <span className="text-[10.5px] text-[#141418] font-extrabold bg-[#FFF5D6] border-[1.5px] border-[#141418] px-2.5 py-1 rounded-lg uppercase tracking-wide whitespace-nowrap">
                    {formatIndonesianDate(selectedDate)}
                  </span>
                </div>

                {filteredManualEntries.length === 0 ? (
                  <div className="neo-card p-5 text-center space-y-2.5">
                    <div className="w-11 h-11 bg-[#FFF5D6] border-[1.6px] border-[#141418] rounded-xl flex items-center justify-center mx-auto text-[#141418]">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[13px] font-extrabold text-[#141418]">
                        Belum ada kegiatan manual untuk tanggal ini.
                      </p>
                      <p className="text-[11px] text-[#52525B] font-semibold max-w-sm mx-auto mt-1 leading-relaxed">
                        Catat aktivitas Anda secara manual atau gunakan log otomatis di bagian bawah untuk mengisi jurnal harian dengan cepat.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-stretch">
                    {filteredManualEntries.map(entry => {
                      let badgeColor = 'bg-[#00685f]/10 text-[#00685f]';
                      if (entry.status === 'Perlu Tindak Lanjut') badgeColor = 'bg-[#ba1a1a]/10 text-[#ba1a1a]';
                      else if (entry.status === 'Dalam Proses') badgeColor = 'bg-[#6b38d4]/10 text-[#6b38d4]';

                      let categoryColor = 'bg-blue-50 text-blue-700';
                      if (entry.activityType === 'Bimbingan Klasikal') categoryColor = 'bg-emerald-50 text-emerald-700';
                      else if (entry.activityType === 'Kegiatan Mengajar Mata Pelajaran') categoryColor = 'bg-[#EEF3FF] text-[#143B9E]';
                      else if (entry.activityType === 'Konsultasi Orang Tua') categoryColor = 'bg-amber-50 text-amber-700';
                      else if (entry.activityType === 'Kasus Mendesak') categoryColor = 'bg-rose-50 text-rose-700';

                      return (
                        <div
                          key={entry.id}
                          className="neo-card p-4 flex flex-col justify-between gap-3 min-w-0 overflow-hidden"
                        >
                      <div className="space-y-2">
                        {/* Meta Category Row */}
                        <div className="flex justify-between items-start flex-wrap gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-lg ${categoryColor}`}>
                              {entry.activityType}
                            </span>
                            <span className="text-[10px] bg-gray-100 text-gray-600 font-bold px-2 py-0.5 rounded flex items-center gap-1">
                              <Clock className="w-3 h-3 text-gray-400" />
                              <span>{formatCardTime(entry.startTime).replace(' WIB', '')} - {formatCardTime(entry.endTime || entry.startTime)}</span>
                            </span>
                          </div>

                          <div className="flex items-center gap-1">
                            <span className={`text-[9px] font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider ${badgeColor}`}>
                              {entry.status}
                            </span>
                          </div>
                        </div>

                        {/* Title & Target */}
                        <div>
                          <h4 className="font-extrabold text-[#0b1c30] text-sm leading-snug">
                            {entry.title}
                          </h4>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <p className="text-[10px] text-[#00685f] font-bold uppercase tracking-wider">
                              Sasaran: {entry.target}
                            </p>
                            {entry.location && (
                              <span className="text-[10px] font-bold bg-gray-100 text-[#3d4947] px-2 py-0.5 rounded flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-[#00685f]" />
                                <span>{entry.location}</span>
                              </span>
                            )}
                            {entry.inputBy && (
                              <span className="text-[10px] font-bold bg-teal-50 text-[#00685f] px-2 py-0.5 rounded border border-teal-200">
                                Penginput: {entry.inputBy}{entry.inputByRole ? ` (${entry.inputByRole})` : ''}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Description */}
                        <p className="text-xs text-gray-600 leading-relaxed font-semibold whitespace-pre-wrap">
                          {entry.description}
                        </p>

                        {/* Siswa Tidak Hadir */}
                        {entry.absentStudents && (
                          <div className="mt-2.5 bg-rose-50 border border-rose-100 p-3 rounded-xl">
                            <span className="text-[10px] font-extrabold text-rose-800 uppercase tracking-wider block mb-1">
                              Siswa Tidak Berangkat / Hadir:
                            </span>
                            <span className="text-xs text-rose-950 font-bold leading-normal whitespace-pre-wrap">
                              {entry.absentStudents}
                            </span>
                          </div>
                        )}

                        {/* Proof Photos thumbnail(s) */}
                        {((entry.proofPhotos && entry.proofPhotos.length > 0) || entry.proofPhotoUrl) && (
                          <div className="mt-3 p-2 bg-gray-50 border border-gray-100 rounded-xl max-w-md">
                            <p className="text-[9px] text-[#00685f] font-bold mb-1.5 uppercase tracking-wider flex items-center gap-1">
                              <Camera className="w-3 h-3" />
                              <span>Foto Bukti Kegiatan</span>
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {(entry.proofPhotos && entry.proofPhotos.length > 0
                                ? entry.proofPhotos
                                : entry.proofPhotoUrl
                                  ? [{ url: entry.proofPhotoUrl, name: entry.proofPhotoName || 'Bukti Jurnal' }]
                                  : []
                              ).map((photoItem, pIdx) => (
                                <img
                                  key={pIdx}
                                  src={photoItem.url}
                                  alt={photoItem.name}
                                  className="rounded-lg h-24 w-24 object-cover border border-gray-200"
                                  referrerPolicy="no-referrer"
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Card Actions Bottom footer */}
                      <div className="flex justify-end items-center gap-1.5 pt-3 border-t border-gray-100">
                        <button
                          onClick={() => setEditingEntry(entry)}
                          className="flex items-center gap-1.5 px-3.5 py-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-600 rounded-lg text-[10px] font-bold transition-all cursor-pointer active:scale-95"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Ubah</span>
                        </button>
                        <button
                          onClick={() => handleDeleteEntry(entry.id)}
                          className="flex items-center gap-1.5 px-3.5 py-1.5 bg-red-50 hover:bg-red-100 border border-red-100 text-[#ba1a1a] rounded-lg text-[10px] font-bold transition-all cursor-pointer active:scale-95"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

          </div>

        </div>

        {/* Secondary Stack - Rekap Rentang Tanggal, Analyzer & Auto Logs */}
        <div className="space-y-5 min-w-0">
          
          {/* Rekap Jurnal (Rentang Tanggal) dipindahkan ke Pusat Berkas */}

          {/* DYNAMIC SMART DAILY JOURNAL ANALYZER (Attractive, professional & stable) */}
          <div className="bg-[#FAF9F5] rounded-2xl p-5 border border-[#6b38d4]/20 shadow-xs space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <h3 className="font-extrabold text-[#0b1c30] text-sm flex items-center gap-1.5">
                  <Lightbulb className="w-4.5 h-4.5 text-[#6b38d4]" />
                  <span>Analisis Solusi Strategis Hari Ini</span>
                </h3>
                <p className="text-[10px] text-gray-500 font-semibold mt-0.5">
                  Evaluasi otomatis kasus-kasus hari ini dan rekomendasi tindak lanjut bagi Guru BK.
                </p>
              </div>
            </div>

            {isAnalyzing ? (
              <div className="py-6 text-center space-y-2">
                <RefreshCw className="w-6 h-6 text-[#6b38d4] animate-spin mx-auto" />
                <p className="text-[10px] font-extrabold text-[#6b38d4] animate-pulse">
                  Menganalisis seluruh catatan manual & log otomatis hari ini...
                </p>
              </div>
            ) : analysisResult ? (
              <div className="space-y-3.5">
                {typeof analysisResult === 'string' ? (
                  <div className="text-xs text-gray-700 font-semibold leading-relaxed whitespace-pre-wrap max-h-60 overflow-y-auto custom-scrollbar select-text pr-1.5">
                    {analysisResult}
                  </div>
                ) : (
                  <div className="space-y-3.5 max-h-72 overflow-y-auto custom-scrollbar pr-1.5">
                    {analysisResult.summary && (
                      <div className="bg-[#eff4ff]/70 border border-blue-100 p-3 rounded-xl">
                        <h4 className="text-[10px] font-black uppercase text-[#00685f] tracking-wider mb-1">
                          Ringkasan Dinamika Hari Ini
                        </h4>
                        <p className="text-xs font-bold text-[#0b1c30] leading-relaxed">
                          {analysisResult.summary}
                        </p>
                      </div>
                    )}

                    {analysisResult.highlights && analysisResult.highlights.length > 0 && (
                      <div className="space-y-1.5">
                        <h4 className="text-[10px] font-black uppercase text-gray-500 tracking-wider">
                          Poin Kunci & Capaian
                        </h4>
                        <ul className="space-y-1 text-[11px] font-semibold text-gray-700 list-disc pl-4 leading-normal">
                          {analysisResult.highlights.map((h: string, i: number) => (
                            <li key={i}>{h}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {analysisResult.suggestions && analysisResult.suggestions.length > 0 && (
                      <div className="space-y-1.5">
                        <h4 className="text-[10px] font-black uppercase text-[#6b38d4] tracking-wider">
                          Rekomendasi Tindak Lanjut Prioritas
                        </h4>
                        <ul className="space-y-1 text-[11px] font-semibold text-[#0b1c30] list-disc pl-4 leading-normal">
                          {analysisResult.suggestions.map((s: string, i: number) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {analysisResult.teacherWellbeing && (
                      <div className="p-3 bg-[#E7FBF0] rounded-xl border border-teal-100/60">
                        <h4 className="text-[9px] font-black uppercase text-teal-800 tracking-widest mb-1">
                          Well-being Support Guru ❤️
                        </h4>
                        <p className="text-[11px] font-bold text-teal-900 leading-normal italic">
                          {analysisResult.teacherWellbeing}
                        </p>
                      </div>
                    )}
                  </div>
                )}
                <div className="pt-2.5 border-t border-gray-100 flex items-center justify-between text-[9px] text-[#6b38d4] font-bold">
                  <span>Hasil Analisis Gemini AI Terkini</span>
                  <button
                    onClick={handleAnalyzeDay}
                    className="hover:underline cursor-pointer flex items-center gap-0.5"
                  >
                    <RefreshCw className="w-2.5 h-2.5" /> Segarkan
                  </button>
                </div>
              </div>
            ) : offlineAnalysisObj ? (
              <div className="space-y-3.5">
                <div className="bg-[#eff4ff]/60 border border-blue-100 p-3 rounded-xl">
                  <h4 className="text-[10px] font-black uppercase text-[#00685f] tracking-wider mb-1.5">
                    Tren Utama Kasus Hari Ini
                  </h4>
                  <p className="text-[11px] font-bold text-[#0b1c30] leading-relaxed">
                    {offlineAnalysisObj.tren}
                  </p>
                </div>

                <div className="space-y-2">
                  <h4 className="text-[10px] font-black uppercase text-gray-500 tracking-wider">
                    Rencana Intervensi Prioritas Besok
                  </h4>
                  <ul className="space-y-1.5 text-[11px] font-semibold text-gray-700 list-disc pl-4 leading-normal">
                    {offlineAnalysisObj.rekomendasi.map((r: string, i: number) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>

                <div className="p-3 bg-[#E7FBF0] rounded-xl border border-teal-100/50">
                  <h4 className="text-[9px] font-black uppercase text-teal-800 tracking-widest mb-1">
                    Well-being Support Guru BK ❤️
                  </h4>
                  <p className="text-[11px] font-bold text-teal-900 leading-normal italic">
                    {offlineAnalysisObj.wellbeing}
                  </p>
                </div>

                <div className="pt-2 border-t border-gray-100 flex justify-between items-center text-[9px] text-gray-400 font-bold">
                  <span>Selesai dianalisis secara offline</span>
                  <button
                    onClick={handleAnalyzeDay}
                    className="hover:underline text-[#00685f] flex items-center gap-0.5 cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" /> Ulangi Analisis
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-gray-50 rounded-xl p-4 border border-dashed border-gray-200 text-center space-y-2">
                <p className="text-[10px] text-gray-500 font-bold">
                  Butuh asisten cepat merangkum agenda dan strategi tindak lanjut hari ini?
                </p>
                <button
                  type="button"
                  onClick={handleAnalyzeDay}
                  className="mx-auto flex items-center gap-1.5 px-4 py-2 bg-[#6b38d4] hover:bg-[#6b38d4]/90 text-white rounded-xl text-xs font-black tracking-wider shadow-xs transition-all active:scale-95 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  <span>Analisis Jurnal Hari Ini</span>
                </button>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl p-5 border border-[#bcc9c6]/30 shadow-xs space-y-4">
            <div className="border-b border-gray-100 pb-3 flex justify-between items-center">
              <div>
                <h3 className="font-extrabold text-[#0b1c30] text-sm flex items-center gap-1.5">
                  <Lightbulb className="w-4.5 h-4.5 text-[#00685f]" />
                  <span>Sesi Otomatis Hari Ini</span>
                </h3>
                <p className="text-[10px] text-[#3d4947]/70 font-semibold mt-0.5">
                  Layanan & pembinaan perilaku yang diinput pada tab lain di tanggal ini.
                </p>
              </div>
              <span className="bg-[#00685f]/10 text-[#00685f] text-xs font-black px-2.5 py-1 rounded-full">
                {mappedAutoActivities.length}
              </span>
            </div>

            {mappedAutoActivities.length === 0 ? (
              <div className="py-6 text-center text-gray-400 space-y-1.5">
                <AlertCircle className="w-8 h-8 text-gray-300 mx-auto" />
                <p className="text-xs font-bold text-[#0b1c30]">Tidak ada rekam otomatis.</p>
                <p className="text-[10px] text-gray-500 font-semibold leading-relaxed max-w-[200px] mx-auto">
                  Silakan tambahkan layanan konseling, bimbingan kelompok, atau catatan pembinaan perilaku murid untuk memunculkan aktivitas otomatis.
                </p>
              </div>
            ) : (
              <div className="space-y-3.5 overflow-y-auto max-h-[480px] pr-1">
                {mappedAutoActivities.map(act => (
                  <div 
                    key={act.id} 
                    className="p-3.5 bg-[#f8fafa] rounded-xl border border-gray-200 hover:border-[#bcc9c6] transition-all space-y-2 flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex justify-between items-start gap-1">
                        <span className="text-[9px] bg-[#00685f]/10 text-[#00685f] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider">
                          {act.type}
                        </span>
                        <span className="text-[9px] text-gray-400 font-bold">{act.time}</span>
                      </div>
                      
                      <h5 className="font-extrabold text-[#0b1c30] text-xs leading-snug">
                        {act.title}
                      </h5>
                      <p className="text-[9px] text-gray-500 font-semibold">
                        <strong className="text-[#0b1c30]">Sasaran:</strong> {act.target}
                      </p>
                      <p className="text-[10px] text-gray-600 line-clamp-3 leading-relaxed">
                        {act.notes}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-dashed border-gray-200 mt-2 flex justify-between items-center">
                      <span className="text-[8px] bg-gray-200/50 text-gray-600 px-1.5 py-0.5 rounded uppercase tracking-wider font-extrabold">
                        {act.status}
                      </span>

                      <button
                        onClick={() => handleImportAutoToManual(act)}
                        className="flex items-center gap-1 text-[9px] font-extrabold text-[#00685f] hover:text-[#005049] transition-colors cursor-pointer"
                      >
                        <span>Salin ke Jurnal</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Quick Guidance Box */}
          <div className="bg-[#6b38d4]/5 rounded-2xl p-5 border border-[#6b38d4]/15 shadow-xs space-y-2">
            <h4 className="font-extrabold text-[#6b38d4] text-xs uppercase tracking-wider flex items-center gap-1.5">
              <ClipboardList className="w-4 h-4" />
              <span>Petunjuk Jurnal BK</span>
            </h4>
            <p className="text-xs text-gray-600 font-semibold leading-relaxed">
              Jurnal ini dirancang sesuai format resmi pengawasan BK sekolah. Anda dapat menggabungkan laporan manual (seperti bimbingan klasikal, administrasi, sosiometri) dengan laporan konseling individual & kelompok yang telah diisi sebelumnya.
            </p>
            <p className="text-[10px] text-gray-500 font-bold">
              Tip: Aktifkan "Sertakan Rekam Layanan Otomatis" untuk cetakan laporan gabungan instan.
            </p>
          </div>

        </div>
      </div>
    </div>
  )}

  {pendingDeleteJournalId && (() => {
    const targetJournal = journalEntries.find((j) => j.id === pendingDeleteJournalId);
    return (
    <div className="fixed inset-0 z-[120] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-sm rounded-2xl border border-[#bcc9c6]/50 shadow-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-[#0b1c30]">Konfirmasi Hapus Jurnal</h3>
            <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
              Hapus catatan jurnal "{targetJournal?.title || 'ini'}" saja? Jurnal lain tidak akan terhapus.
            </p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setPendingDeleteJournalId(null)}
            className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => executeDeleteEntry(pendingDeleteJournalId)}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            Ya, Hapus 1 Ini Saja
          </button>
        </div>
      </div>
    </div>
    );
  })()}

  <JurnalWizardModal
    isOpen={isWizardOpen}
    onClose={handleCloseWizard}
    activeCounselor={activeCounselor}
    students={effectiveStudents}
    classList={classList}
    initialDate={selectedDate}
    daySchedules={[]}
    editingEntry={editingEntry}
    presetData={wizardPresetData}
    onSaved={handleWizardSaved}
  />

</div>
  );
}
