import {
  ActiveRoleMode,
  ClassAttendanceRecord,
  CounselingService,
  Counselor,
  Student,
  ViolationRecord,
} from '../types';
import { getNormalizedClassKey } from './classNormalizer';
import {
  computeStudentAiStats,
  evaluateRuleBasedSuggestion,
  getDelegationTargetLabel,
} from './delegationHelper';
import {
  getRujukanCategoryLabel,
  getRujukanItemStatus,
  getRujukanReporterName,
  getViolationSortMs,
  isCaseDelegatedToWali,
  isRujukanBaruPiket,
} from './rujukanHelper';

import { getCloudCollectionData } from './firestoreSync';
import { loadDokumenSchoolSettings } from './dokumenSettings';

export type ElingPageKey =
  | 'dashboard'
  | 'absensi'
  | 'data-siswa'
  | 'profil-siswa'
  | 'layanan-bk'
  | 'rujukan-piket'
  | 'dokumen-bk';

export type ElingInsightActionType =
  | 'navigate'
  | 'open-absensi'
  | 'open-student'
  | 'catat-layanan';

export type ElingInsightSeverity = 'high' | 'medium' | 'info';

export interface ElingInsightItem {
  id: string;
  severity: ElingInsightSeverity;
  badge: string;
  title: string;
  finding: string;
  suggestion: string;
  actionLabel: string;
  actionType: ElingInsightActionType;
  targetTab?: string;
  targetParam?: string;
}

export interface ElingPageInsightReport {
  pageKey: ElingPageKey;
  pageTitle: string;
  pageSubtitle: string;
  isAllClear: boolean;
  allClearTitle: string;
  allClearReason: string;
  insights: ElingInsightItem[];
  summaryNote: string;
}

export interface BuildElingInsightsInput {
  currentView: string;
  targetStudent?: Student | null;
  students: Student[];
  violations: ViolationRecord[];
  services: CounselingService[];
  attendanceHistory: ClassAttendanceRecord[];
  allClasses: string[];
  assignedRombels: string[];
  isAdminOrSuper: boolean;
  activeCounselor?: Counselor | null;
  activeRole?: ActiveRoleMode;
  schoolId: string;
  now?: Date;
}

const toLocalYmd = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const addDaysLocal = (base: Date, delta: number): Date => {
  const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  copy.setDate(copy.getDate() + delta);
  return copy;
};

const parseYmdMs = (ymd: string): number => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || '').trim());
  if (!m) return 0;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
};

const diffDaysFromToday = (todayYmd: string, dateYmd: string): number => {
  const tMs = parseYmdMs(todayYmd);
  const dMs = parseYmdMs(dateYmd);
  if (!tMs || !dMs) return 0;
  return Math.max(0, Math.round((tMs - dMs) / 86400000));
};

const normalizeClassDisplay = (raw?: string): string => {
  const clean = String(raw || '').replace(/kelas\s*/i, '').trim();
  return clean || 'Tanpa Kelas';
};

const isAlpaCode = (raw?: string): boolean => {
  const st = String(raw || '').trim().toUpperCase();
  return st === 'A' || st === 'ALPA' || st === 'ALPHA';
};

const isHadirCode = (raw?: string): boolean => {
  const st = String(raw || '').trim().toUpperCase();
  return st === 'H' || st === 'HADIR' || st === 'T' || st === 'TERLAMBAT';
};

export const resolveElingPageKey = (currentView: string): ElingPageKey => {
  const v = String(currentView || '').toLowerCase();
  if (
    v === 'dokumen-bk' ||
    v === 'pusat-berkas' ||
    v === 'studio-pdf' ||
    v === 'pdf-maker' ||
    v === 'studio-pdf-maker'
  ) {
    return 'dokumen-bk';
  }
  if (v === 'absensi') return 'absensi';
  if (v === 'data-siswa') return 'data-siswa';
  if (v === 'profil-siswa' || v === 'profil' || v === 'profile') return 'profil-siswa';
  if (
    v === 'rujukan-piket' ||
    v === 'rujukan' ||
    v === 'catat' ||
    v === 'catat-pelanggaran' ||
    v === 'catat-kasus'
  ) {
    return 'rujukan-piket';
  }
  if (
    v === 'layanan-bk' ||
    v === 'layanan' ||
    v === 'riwayat-layanan' ||
    v === 'riwayat' ||
    v === 'riwayat-konseling' ||
    v === 'arsip-pembinaan' ||
    v === 'arsip-pelanggaran' ||
    v === 'arsip-restitusi' ||
    v === 'pelanggaran' ||
    v === 'peringatan' ||
    v === 'laporan-rekap' ||
    v === 'laporan' ||
    v === 'home-visit' ||
    v === 'homevisit' ||
    v === 'panggilan-orang-tua' ||
    v === 'panggilan-ortu' ||
    v === 'panggilan'
  ) {
    return 'layanan-bk';
  }
  return 'dashboard';
};

function computeStudentPointsMap(
  students: Student[],
  violations: ViolationRecord[]
): Map<string, number> {
  const sumByStudentId = new Map<string, number>();
  const sumByStudentName = new Map<string, number>();

  violations.forEach((v) => {
    const pts = Number(v.pointsAdded) || 0;
    if (pts <= 0) return;
    const sid = String(v.studentId || '').trim();
    if (sid && sid !== 'manual') {
      sumByStudentId.set(sid, (sumByStudentId.get(sid) || 0) + pts);
    }
    const nm = String(v.studentName || '').trim().toLowerCase();
    if (nm) {
      sumByStudentName.set(nm, (sumByStudentName.get(nm) || 0) + pts);
    }
  });

  const out = new Map<string, number>();
  students.forEach((st) => {
    const base = Number(st.violationPoints) || 0;
    const byId = sumByStudentId.get(String(st.id)) || 0;
    const byName = sumByStudentName.get(String(st.name || '').trim().toLowerCase()) || 0;
    out.set(String(st.id), Math.max(base, byId, byName));
  });
  return out;
}

function getAttendedTodaySet(
  attendanceHistory: ClassAttendanceRecord[],
  todayYmd: string
): Set<string> {
  const set = new Set<string>();
  attendanceHistory.forEach((rec) => {
    if (!rec || rec.isDeleted === true) return;
    if (String(rec.date || '').slice(0, 10) !== todayYmd) return;
    const key = getNormalizedClassKey(rec.class || '');
    if (key) set.add(key);
  });
  return set;
}

function getTargetClasses(
  allClasses: string[],
  assignedRombels: string[],
  isAdminOrSuper: boolean
): string[] {
  if (isAdminOrSuper) return allClasses;
  if (assignedRombels.length > 0) return assignedRombels;
  return allClasses;
}

function getOverdueViolations(violations: ViolationRecord[], todayYmd: string): ViolationRecord[] {
  return violations.filter((v) => {
    const st = getRujukanItemStatus(v);
    if (st === 'Selesai') return false;
    const dueDate = String(v.delegation?.batasWaktuLapor || v.restitutionDeadline || '').slice(0, 10);
    if (dueDate && dueDate <= todayYmd) return true;
    const vDate = String(v.date || '').slice(0, 10);
    return Boolean(vDate && vDate < todayYmd && st === 'Sudah Ditindaklanjuti');
  });
}

function getNewUnprocessedReferrals(violations: ViolationRecord[]): ViolationRecord[] {
  return violations.filter(
    (v) =>
      isRujukanBaruPiket(v) &&
      !v.archivedFromRujukan &&
      getRujukanItemStatus(v) === 'Baru' &&
      !isCaseDelegatedToWali(v)
  );
}

function computeConsecutiveAlpaList(
  students: Student[],
  attendanceHistory: ClassAttendanceRecord[]
): Array<{ student: Student; streak: number; totalAlpa: number; latestAlpaDate: string }> {
  const byStudent = new Map<string, Map<string, string>>();
  const studentById = new Map<string, Student>();
  const studentByName = new Map<string, Student>();

  students.forEach((st) => {
    studentById.set(String(st.id), st);
    const nm = String(st.name || '').trim().toLowerCase();
    if (nm) studentByName.set(nm, st);
  });

  attendanceHistory.forEach((rec) => {
    if (!rec || rec.isDeleted === true || !Array.isArray(rec.records)) return;
    const dateKey = String(rec.date || '').slice(0, 10);
    if (!dateKey) return;
    rec.records.forEach((r: any) => {
      const sid = String(r?.studentId || '').trim();
      const sName = String(r?.studentName || r?.name || '').trim().toLowerCase();
      const matched = (sid && studentById.get(sid)) || (sName && studentByName.get(sName));
      if (!matched) return;
      const mapKey = String(matched.id);
      let dateMap = byStudent.get(mapKey);
      if (!dateMap) {
        dateMap = new Map<string, string>();
        byStudent.set(mapKey, dateMap);
      }
      dateMap.set(dateKey, String(r?.status || '').toUpperCase());
    });
  });

  const results: Array<{ student: Student; streak: number; totalAlpa: number; latestAlpaDate: string }> = [];

  byStudent.forEach((dateMap, studentId) => {
    const student = studentById.get(studentId);
    if (!student) return;
    const sortedDates = Array.from(dateMap.keys()).sort();
    let maxStreak = 0;
    let currentStreak = 0;
    let totalAlpa = 0;
    let latestAlpaDate = '';

    sortedDates.forEach((d) => {
      const code = dateMap.get(d) || '';
      if (isAlpaCode(code)) {
        totalAlpa += 1;
        currentStreak += 1;
        latestAlpaDate = d;
        if (currentStreak > maxStreak) maxStreak = currentStreak;
      } else if (isHadirCode(code)) {
        currentStreak = 0;
      }
    });

    if (maxStreak >= 2) {
      results.push({ student, streak: maxStreak, totalAlpa, latestAlpaDate });
    }
  });

  return results.sort((a, b) => {
    if (b.streak !== a.streak) return b.streak - a.streak;
    if (b.totalAlpa !== a.totalAlpa) return b.totalAlpa - a.totalAlpa;
    return b.latestAlpaDate.localeCompare(a.latestAlpaDate);
  });
}

function computeTopAlpaClassLast7Days(
  attendanceHistory: ClassAttendanceRecord[],
  today: Date
): { className: string; alpaCount: number; studentCount: number } | null {
  const startYmd = toLocalYmd(addDaysLocal(today, -6));
  const todayYmd = toLocalYmd(today);

  const countByClass = new Map<string, { label: string; seenKeys: Set<string>; studentIds: Set<string> }>();

  attendanceHistory.forEach((rec) => {
    if (!rec || rec.isDeleted === true || !Array.isArray(rec.records)) return;
    const dateKey = String(rec.date || '').slice(0, 10);
    if (!dateKey || dateKey < startYmd || dateKey > todayYmd) return;
    const clsKey = getNormalizedClassKey(rec.class || '');
    if (!clsKey) return;
    const label = normalizeClassDisplay(rec.class);

    rec.records.forEach((r: any) => {
      if (!isAlpaCode(r?.status)) return;
      const sid = String(r?.studentId || r?.studentName || '').trim().toLowerCase();
      if (!sid) return;
      let bucket = countByClass.get(clsKey);
      if (!bucket) {
        bucket = { label, seenKeys: new Set(), studentIds: new Set() };
        countByClass.set(clsKey, bucket);
      }
      bucket.seenKeys.add(`${dateKey}__${sid}`);
      bucket.studentIds.add(sid);
    });
  });

  const sorted = Array.from(countByClass.values())
    .map((b) => ({
      className: b.label,
      alpaCount: b.seenKeys.size,
      studentCount: b.studentIds.size,
    }))
    .filter((x) => x.alpaCount > 0)
    .sort((a, b) => b.alpaCount - a.alpaCount);

  return sorted[0] || null;
}

function getLinkedServiceCountMap(
  students: Student[],
  services: CounselingService[]
): Map<string, number> {
  const byId = new Map<string, number>();
  const byName = new Map<string, number>();

  services.forEach((s) => {
    if (!s || s.isDeleted === true || s.status === 'Dibatalkan') return;
    const seen = new Set<string>();
    (s.students || []).forEach((st) => {
      const sid = String(st?.id || '').trim();
      const nm = String(st?.name || '').trim().toLowerCase();
      if (sid && !seen.has(`id:${sid}`)) {
        seen.add(`id:${sid}`);
        byId.set(sid, (byId.get(sid) || 0) + 1);
      }
      if (nm && !seen.has(`nm:${nm}`)) {
        seen.add(`nm:${nm}`);
        byName.set(nm, (byName.get(nm) || 0) + 1);
      }
    });
  });

  const out = new Map<string, number>();
  students.forEach((st) => {
    const cId = byId.get(String(st.id)) || 0;
    const cName = byName.get(String(st.name || '').trim().toLowerCase()) || 0;
    out.set(String(st.id), Math.max(cId, cName));
  });
  return out;
}

function getRecentNewBkStudents(
  students: Student[],
  violations: ViolationRecord[],
  services: CounselingService[],
  today: Date
): Array<{ student: Student; enteredDate: string; source: 'Layanan' | 'Rujukan/Kasus' }> {
  const cutoffYmd = toLocalYmd(addDaysLocal(today, -13));
  const studentById = new Map<string, Student>();
  const studentByName = new Map<string, Student>();
  students.forEach((s) => {
    studentById.set(String(s.id), s);
    const nm = String(s.name || '').trim().toLowerCase();
    if (nm) studentByName.set(nm, s);
  });

  const earliestByStudent = new Map<
    string,
    { student: Student; enteredDate: string; source: 'Layanan' | 'Rujukan/Kasus' }
  >();

  const register = (student: Student, rawDate: string, source: 'Layanan' | 'Rujukan/Kasus') => {
    const dateYmd = String(rawDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) return;
    const sid = String(student.id);
    const prev = earliestByStudent.get(sid);
    if (!prev || dateYmd < prev.enteredDate) {
      earliestByStudent.set(sid, { student, enteredDate: dateYmd, source });
    }
  };

  violations.forEach((v) => {
    const sid = String(v.studentId || '').trim();
    const nm = String(v.studentName || '').trim().toLowerCase();
    const st = (sid && studentById.get(sid)) || (nm && studentByName.get(nm));
    if (st) register(st, v.date, 'Rujukan/Kasus');
  });

  services.forEach((s) => {
    if (s.status === 'Dibatalkan') return;
    (s.students || []).forEach((ref) => {
      const sid = String(ref?.id || '').trim();
      const nm = String(ref?.name || '').trim().toLowerCase();
      const st = (sid && studentById.get(sid)) || (nm && studentByName.get(nm));
      if (st) register(st, s.date, 'Layanan');
    });
  });

  return Array.from(earliestByStudent.values())
    .filter((entry) => entry.enteredDate >= cutoffYmd)
    .sort((a, b) => b.enteredDate.localeCompare(a.enteredDate));
}

export function buildElingPageInsights(input: BuildElingInsightsInput): ElingPageInsightReport {
  const {
    currentView,
    targetStudent,
    students,
    violations,
    services,
    attendanceHistory,
    allClasses,
    assignedRombels,
    isAdminOrSuper,
  } = input;

  const now = input.now || new Date();
  const todayYmd = toLocalYmd(now);
  const pageKey = resolveElingPageKey(currentView);
  const targetClasses = getTargetClasses(allClasses, assignedRombels, isAdminOrSuper);
  const attendedTodaySet = getAttendedTodaySet(attendanceHistory, todayYmd);
  const missingClasses = targetClasses.filter((cls) => {
    const k = getNormalizedClassKey(cls);
    return Boolean(k && !attendedTodaySet.has(k));
  });

  const insights: ElingInsightItem[] = [];

  if (pageKey === 'dashboard') {
    const newRefs = getNewUnprocessedReferrals(violations);
    const overdue = getOverdueViolations(violations, todayYmd);

    if (newRefs.length > 0) {
      const latest = newRefs[0];
      insights.push({
        id: 'home-new-ref',
        severity: 'high',
        badge: 'Mendesak',
        title: `${newRefs.length} Rujukan Belum Ditangani`,
        finding: `Terbaru: ${latest.studentName || 'Siswa'} (${normalizeClassDisplay(latest.studentClass)}) dari ${getRujukanReporterName(latest)} kategori ${getRujukanCategoryLabel(latest)}.`,
        suggestion: 'Segera tinjau rujukan agar kasus tidak menumpuk dan siswa mendapat penanganan awal.',
        actionLabel: 'Buka Rujukan',
        actionType: 'navigate',
        targetTab: 'rujukan-piket',
      });
    }

    if (missingClasses.length > 0) {
      const firstCls = missingClasses[0];
      insights.push({
        id: 'home-missing-att',
        severity: 'medium',
        badge: 'Hari Ini',
        title: `${missingClasses.length} Kelas Belum Diabsen`,
        finding:
          missingClasses.length === 1
            ? `Kelas ${firstCls} belum memiliki catatan absensi hari ini (${todayYmd}).`
            : `Belum tercatat hari ini: ${missingClasses.slice(0, 3).join(', ')}${missingClasses.length > 3 ? ` +${missingClasses.length - 3} kelas lain` : ''}.`,
        suggestion: `Mulai dari kelas ${firstCls} agar rekap kehadiran harian tetap lengkap.`,
        actionLabel: `Bukakan Absensi`,
        actionType: 'open-absensi',
        targetParam: firstCls,
      });
    }

    if (overdue.length > 0) {
      const firstOverdue = overdue[0];
      insights.push({
        id: 'home-overdue',
        severity: 'medium',
        badge: 'Jatuh Tempo',
        title: `${overdue.length} Pantauan Jatuh Tempo`,
        finding: `Salah satunya ${firstOverdue.studentName || 'siswa'} (${normalizeClassDisplay(firstOverdue.studentClass)}) masih menunggu evaluasi tindak lanjut.`,
        suggestion: 'Periksa hasil pantauan dan perbarui status kasus ke selesai atau tindak lanjut baru.',
        actionLabel: 'Buka Rujukan',
        actionType: 'navigate',
        targetTab: 'rujukan-piket',
      });
    }

    const totalScope = targetClasses.length;
    return {
      pageKey,
      pageTitle: 'Insight Beranda',
      pageSubtitle: `Data hari ini · ${students.length} siswa`,
      isAllClear: insights.length === 0,
      allClearTitle: 'Halaman ini aman',
      allClearReason:
        totalScope > 0
          ? `Tidak ada rujukan baru yang menunggu, seluruh ${totalScope} kelas sudah diabsen hari ini, dan tidak ada pantauan jatuh tempo.`
          : 'Tidak ada rujukan baru yang menunggu dan tidak ada pantauan jatuh tempo saat ini.',
      insights: insights.slice(0, 3),
      summaryNote: 'Dihitung langsung dari data Beranda.',
    };
  }

  if (pageKey === 'absensi') {
    const streakList = computeConsecutiveAlpaList(students, attendanceHistory);
    const topAlpaClass = computeTopAlpaClassLast7Days(attendanceHistory, now);

    if (missingClasses.length > 0) {
      const firstCls = missingClasses[0];
      insights.push({
        id: 'att-missing',
        severity: 'high',
        badge: 'Belum Absen',
        title: `${missingClasses.length} Kelas Belum Diabsen Hari Ini`,
        finding:
          missingClasses.length === 1
            ? `Kelas ${firstCls} belum terisi pada tanggal ${todayYmd}.`
            : `${missingClasses.slice(0, 3).join(', ')}${missingClasses.length > 3 ? ` dan ${missingClasses.length - 3} kelas lain` : ''} belum diabsen hari ini.`,
        suggestion: 'Isi presensi sekarang agar data kehadiran tidak terlewat.',
        actionLabel: 'Buka Kelas',
        actionType: 'open-absensi',
        targetParam: firstCls,
      });
    }

    if (streakList.length > 0) {
      const top = streakList[0];
      insights.push({
        id: 'att-streak',
        severity: 'high',
        badge: 'Alpa Beruntun',
        title: `${streakList.length} Siswa Alpa Beruntun`,
        finding: `Tertinggi: ${top.student.name} (${normalizeClassDisplay(top.student.class)}) alpa ${top.streak} hari beruntun (total ${top.totalAlpa}x alpa).`,
        suggestion: 'Cek profil siswa untuk menelusuri alasan ketidakhadiran atau jadwalkan komunikasi dengan orang tua.',
        actionLabel: 'Buka Profil',
        actionType: 'open-student',
        targetParam: top.student.id,
      });
    }

    if (topAlpaClass) {
      insights.push({
        id: 'att-top-class',
        severity: 'medium',
        badge: '7 Hari Terakhir',
        title: `Alpa Terbanyak: Kelas ${topAlpaClass.className}`,
        finding: `Tercatat ${topAlpaClass.alpaCount} kejadian alpa dari ${topAlpaClass.studentCount} siswa dalam 7 hari terakhir.`,
        suggestion: 'Buka rekap kelas ini untuk memetakan apakah masalah terpusat pada siswa tertentu.',
        actionLabel: 'Buka Kelas',
        actionType: 'open-absensi',
        targetParam: topAlpaClass.className,
      });
    }

    const totalScope = targetClasses.length;
    return {
      pageKey,
      pageTitle: 'Insight Absensi',
      pageSubtitle: `Rekap langsung · ${attendanceHistory.length} sesi tersimpan`,
      isAllClear: insights.length === 0,
      allClearTitle: 'Halaman ini aman',
      allClearReason:
        totalScope > 0
          ? `Semua ${totalScope} kelas sudah diabsen hari ini, tidak ada siswa alpa beruntun, dan tidak ada catatan alpa dalam 7 hari terakhir.`
          : 'Tidak ada siswa alpa beruntun maupun catatan alpa dalam 7 hari terakhir.',
      insights: insights.slice(0, 3),
      summaryNote: 'Dihitung langsung dari riwayat Absensi.',
    };
  }

  if (pageKey === 'data-siswa') {
    const pointsMap = computeStudentPointsMap(students, violations);
    const serviceCountMap = getLinkedServiceCountMap(students, services);

    const rankedByPoints = students
      .map((st) => ({ student: st, points: pointsMap.get(String(st.id)) || 0 }))
      .filter((x) => x.points > 0)
      .sort((a, b) => b.points - a.points);

    if (rankedByPoints.length > 0) {
      const top = rankedByPoints[0];
      insights.push({
        id: 'stu-top-points',
        severity: top.points >= 40 ? 'high' : 'medium',
        badge: 'Poin Tertinggi',
        title: `${top.student.name} (${top.points} Poin)`,
        finding: `Siswa kelas ${normalizeClassDisplay(top.student.class)} memiliki akumulasi poin tertinggi dari ${students.length} siswa aktif.`,
        suggestion: 'Tinjau riwayat pelanggaran serta layanan yang pernah diberikan untuk evaluasi pembinaan.',
        actionLabel: 'Buka Profil',
        actionType: 'open-student',
        targetParam: top.student.id,
      });
    }

    const recentNew = getRecentNewBkStudents(students, violations, services, now);
    if (recentNew.length > 0) {
      const newest = recentNew[0];
      insights.push({
        id: 'stu-new-bk',
        severity: 'info',
        badge: '14 Hari Terakhir',
        title: `${recentNew.length} Siswa Baru Masuk BK`,
        finding: `Terbaru: ${newest.student.name} (${normalizeClassDisplay(newest.student.class)}) tercatat mulai ${newest.enteredDate} lewat ${newest.source}.`,
        suggestion: 'Kenali konteks awalnya lebih cepat agar pendampingan berjalan hangat sejak dini.',
        actionLabel: 'Buka Profil',
        actionType: 'open-student',
        targetParam: newest.student.id,
      });
    }

    const unservedWithPoints = rankedByPoints.filter(
      (x) => (serviceCountMap.get(String(x.student.id)) || 0) === 0
    );
    if (unservedWithPoints.length > 0) {
      const first = unservedWithPoints[0];
      insights.push({
        id: 'stu-unserved',
        severity: 'high',
        badge: 'Belum Dilayani',
        title: `${unservedWithPoints.length} Siswa Berpoin Belum Dilayani`,
        finding: `Prioritas tertinggi: ${first.student.name} (${normalizeClassDisplay(first.student.class)}) sudah ${first.points} poin namun belum memiliki sesi layanan BK.`,
        suggestion: 'Jadwalkan atau catat sesi konseling awal agar poin tidak terus bertambah tanpa pendampingan.',
        actionLabel: 'Catat Layanan',
        actionType: 'catat-layanan',
        targetParam: first.student.id,
      });
    }

    return {
      pageKey,
      pageTitle: 'Insight Daftar Siswa',
      pageSubtitle: `Data aktif · ${students.length} siswa`,
      isAllClear: insights.length === 0,
      allClearTitle: 'Halaman ini aman',
      allClearReason: `Dari ${students.length} siswa aktif, belum ada poin pelanggaran tercatat, belum ada siswa baru masuk BK dalam 14 hari terakhir, dan tidak ada siswa berpoin yang terlewat layanan.`,
      insights: insights.slice(0, 3),
      summaryNote: 'Dihitung langsung dari Daftar Siswa.',
    };
  }

  if (pageKey === 'profil-siswa') {
    if (!targetStudent) {
      return {
        pageKey,
        pageTitle: 'Insight Profil Siswa',
        pageSubtitle: 'Belum ada siswa dipilih',
        isAllClear: true,
        allClearTitle: 'Pilih siswa terlebih dahulu',
        allClearReason: 'Buka salah satu profil siswa agar Eling bisa merangkum riwayat, pola masalah, dan saran tindak lanjutnya.',
        insights: [],
        summaryNote: 'Dihitung langsung dari data Profil Siswa.',
      };
    }

    const stats = computeStudentAiStats(targetStudent, services, violations, attendanceHistory);
    const achPts = Number(targetStudent.achievementPoints || 0);
    const sid = String(targetStudent.id || '').trim();
    const sNameLow = String(targetStudent.name || '').trim().toLowerCase();

    const studentViolations = violations.filter((v) => {
      if (sid && String(v.studentId || '') === sid) return true;
      return Boolean(sNameLow && String(v.studentName || '').trim().toLowerCase() === sNameLow);
    });
    const studentServices = services.filter((s) =>
      (s.students || []).some(
        (ref) =>
          (sid && String(ref?.id || '') === sid) ||
          (sNameLow && String(ref?.name || '').trim().toLowerCase() === sNameLow)
      )
    );

    const hasAnyRecord =
      stats.points > 0 ||
      stats.previousViolationsCount > 0 ||
      stats.previousServicesCount > 0 ||
      stats.alpaCount > 0;

    if (!hasAnyRecord) {
      return {
        pageKey,
        pageTitle: `Insight ${targetStudent.name}`,
        pageSubtitle: `Kelas ${normalizeClassDisplay(targetStudent.class)} · 0 poin${achPts > 0 ? ` · ${achPts} apresiasi` : ''}`,
        isAllClear: true,
        allClearTitle: 'Halaman ini aman',
        allClearReason: `${targetStudent.name} (${normalizeClassDisplay(targetStudent.class)}) belum memiliki catatan pelanggaran, alpa, maupun sesi layanan BK sejauh ini${achPts > 0 ? `, bahkan tercatat ${achPts} poin apresiasi.` : '.'}`,
        insights: [],
        summaryNote: 'Dihitung langsung dari riwayat siswa ini.',
      };
    }

    // 1. Ringkasan riwayat
    const historyParts = [
      `${stats.points} poin pelanggaran`,
      `${stats.previousViolationsCount} catatan kasus`,
      `${stats.previousServicesCount} layanan BK`,
      `${stats.alpaCount}x alpa${stats.consecutiveAlpa >= 2 ? ` (beruntun ${stats.consecutiveAlpa}x)` : ''}`,
    ];
    if (achPts > 0) historyParts.push(`${achPts} poin apresiasi`);

    insights.push({
      id: 'prof-summary',
      severity: stats.points >= 40 || stats.consecutiveAlpa >= 2 ? 'high' : 'info',
      badge: 'Ringkasan',
      title: 'Ringkasan Riwayat Siswa',
      finding: `${targetStudent.name} (${normalizeClassDisplay(targetStudent.class)}) tercatat: ${historyParts.join(', ')}.`,
      suggestion:
        stats.previousServicesCount === 0 && (stats.points > 0 || stats.alpaCount > 0)
          ? 'Siswa belum pernah mendapat layanan BK. Catat sesi pembinaan pertama.'
          : 'Gunakan ringkasan ini sebagai pijakan saat mendokumentasikan sesi berikutnya.',
      actionLabel: 'Catat Layanan',
      actionType: 'catat-layanan',
      targetParam: targetStudent.id,
    });

    // 2. Pola masalah
    const catCount = new Map<string, number>();
    studentViolations.forEach((v) => {
      const cat = getRujukanCategoryLabel(v);
      catCount.set(cat, (catCount.get(cat) || 0) + 1);
    });
    const topCategory = Array.from(catCount.entries()).sort((a, b) => b[1] - a[1])[0];

    let patternFinding = '';
    if (topCategory) {
      patternFinding = `Pola paling sering: ${topCategory[0]} (${topCategory[1]} dari ${studentViolations.length} catatan)`;
      if (stats.consecutiveAlpa >= 2) {
        patternFinding += `, disertai pola alpa beruntun ${stats.consecutiveAlpa} hari.`;
      } else {
        patternFinding += '.';
      }
    } else if (stats.consecutiveAlpa >= 2) {
      patternFinding = `Terlihat pola ketidakhadiran beruntun (${stats.consecutiveAlpa}x alpa berturut-turut, total ${stats.alpaCount}x).`;
    } else if (stats.alpaCount > 0) {
      patternFinding = `Tercatat ${stats.alpaCount}x alpa tanpa pola kategori pelanggaran berat lainnya.`;
    } else if (studentServices.length > 0) {
      const latestSrv = studentServices
        .slice()
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
      patternFinding = `Fokus layanan terakhir terkait "${latestSrv.problem || latestSrv.serviceType}".`;
    } else {
      patternFinding = 'Belum tampak pola masalah berulang dari riwayat yang tercatat.';
    }

    insights.push({
      id: 'prof-pattern',
      severity: (topCategory && topCategory[1] >= 2) || stats.consecutiveAlpa >= 2 ? 'medium' : 'info',
      badge: 'Pola Masalah',
      title: topCategory ? `Dominan: ${topCategory[0]}` : 'Pola Catatan Siswa',
      finding: patternFinding,
      suggestion: 'Sesuaikan pendekatan konseling dengan pola utama yang paling sering muncul.',
      actionLabel: 'Catat Layanan',
      actionType: 'catat-layanan',
      targetParam: targetStudent.id,
    });

    // 3. Saran tindak lanjut berikutnya (using existing deterministic Saran Eling engine)
    const latestProblem =
      studentServices[0]?.problem || studentViolations[0]?.category || '';
    const latestNotes =
      studentServices[0]?.description || studentViolations[0]?.notes || '';
    const advice = evaluateRuleBasedSuggestion(stats, latestProblem, latestNotes);
    const adviceTitle =
      advice.followUpOption === 'Limpahkan' && advice.delegateTarget
        ? `Limpahkan ke ${getDelegationTargetLabel(advice.delegateTarget)}`
        : advice.followUpOption;

    insights.push({
      id: 'prof-next',
      severity:
        advice.followUpOption === 'Panggil Ortu' || advice.followUpOption === 'Limpahkan'
          ? 'high'
          : 'medium',
      badge: 'Saran Berikutnya',
      title: `Rekomendasi: ${adviceTitle}`,
      finding: advice.reason,
      suggestion: 'Buka form layanan untuk mendokumentasikan langkah tindak lanjut ini secara resmi.',
      actionLabel: 'Catat Layanan',
      actionType: 'catat-layanan',
      targetParam: targetStudent.id,
    });

    return {
      pageKey,
      pageTitle: `Insight ${targetStudent.name}`,
      pageSubtitle: `Kelas ${normalizeClassDisplay(targetStudent.class)} · ${stats.points} poin · ${stats.previousServicesCount} layanan`,
      isAllClear: false,
      allClearTitle: '',
      allClearReason: '',
      insights: insights.slice(0, 3),
      summaryNote: 'Dihitung langsung dari riwayat siswa ini.',
    };
  }

  if (pageKey === 'layanan-bk') {
    const unfinishedServices = services.filter(
      (s) => s.status === 'Terjadwal' || s.status === 'Dilimpahkan'
    );
    const overdueCases = getOverdueViolations(violations, todayYmd);
    const overdueServices = services.filter(
      (s) => s.status === 'Terjadwal' && String(s.date || '').slice(0, 10) < todayYmd
    );
    const totalOverdue = overdueCases.length + overdueServices.length;

    const pendingServiceDelegations = services.filter(
      (s) => s.delegation?.status === 'dilimpahkan'
    );
    const pendingCaseDelegations = violations.filter(
      (v) => v.delegation?.status === 'aktif'
    );
    const totalPendingDelegations =
      pendingServiceDelegations.length + pendingCaseDelegations.length;

    if (unfinishedServices.length > 0) {
      const sample = unfinishedServices[0];
      const who = sample.students?.[0]?.name || sample.targetType || 'siswa';
      insights.push({
        id: 'srv-unfinished',
        severity: 'medium',
        badge: 'Belum Selesai',
        title: `${unfinishedServices.length} Sesi Layanan Belum Selesai`,
        finding: `Terdiri dari ${services.filter((s) => s.status === 'Terjadwal').length} terjadwal dan ${services.filter((s) => s.status === 'Dilimpahkan').length} dilimpahkan (mis. ${who}).`,
        suggestion: 'Selesaikan sesi yang sudah berjalan dan perbarui hasilnya agar progres monitor akurat.',
        actionLabel: 'Buka Layanan',
        actionType: 'navigate',
        targetTab: 'layanan-bk',
      });
    }

    if (totalOverdue > 0) {
      const parts: string[] = [];
      if (overdueCases.length > 0) parts.push(`${overdueCases.length} kasus rujukan`);
      if (overdueServices.length > 0) parts.push(`${overdueServices.length} sesi terjadwal lewat tanggal`);
      insights.push({
        id: 'srv-overdue',
        severity: 'high',
        badge: 'Jatuh Tempo',
        title: `${totalOverdue} Pantauan Jatuh Tempo`,
        finding: `Mencakup ${parts.join(' dan ')}.`,
        suggestion: 'Prioritaskan pengecekan hari ini agar tidak ada tindak lanjut yang terlewat.',
        actionLabel: overdueCases.length > 0 ? 'Buka Rujukan' : 'Buka Layanan',
        actionType: 'navigate',
        targetTab: overdueCases.length > 0 ? 'rujukan-piket' : 'layanan-bk',
      });
    }

    if (totalPendingDelegations > 0) {
      const parts: string[] = [];
      if (pendingServiceDelegations.length > 0) {
        parts.push(`${pendingServiceDelegations.length} pelimpahan layanan`);
      }
      if (pendingCaseDelegations.length > 0) {
        parts.push(`${pendingCaseDelegations.length} pelimpahan kasus`);
      }
      const targetTab =
        pendingServiceDelegations.length >= pendingCaseDelegations.length
          ? 'layanan-bk'
          : 'rujukan-piket';
      insights.push({
        id: 'srv-delegation',
        severity: 'medium',
        badge: 'Menunggu Jawaban',
        title: `${totalPendingDelegations} Pelimpahan Belum Dijawab`,
        finding: `Tercatat ${parts.join(' dan ')} masih menunggu konfirmasi penerima.`,
        suggestion: 'Ingatkan penerima terkait untuk menandai Sudah Ditindaklanjuti atau mengembalikan catatan ke BK.',
        actionLabel: targetTab === 'layanan-bk' ? 'Buka Layanan' : 'Buka Rujukan',
        actionType: 'navigate',
        targetTab,
      });
    }

    return {
      pageKey,
      pageTitle: 'Insight Monitor & Layanan',
      pageSubtitle: `${services.length} layanan · ${violations.length} kasus tercatat`,
      isAllClear: insights.length === 0,
      allClearTitle: 'Halaman ini aman',
      allClearReason: `Seluruh ${services.length} layanan BK sudah selesai/ditutup, tidak ada pantauan jatuh tempo, dan tidak ada pelimpahan yang masih menunggu jawaban.`,
      insights: insights.slice(0, 3),
      summaryNote: 'Dihitung langsung dari data Monitor & Layanan.',
    };
  }

  if (pageKey === 'dokumen-bk') {
    const sid = input.schoolId;
    const journals = (getCloudCollectionData<any>('bk_daily_journals', sid) || []).filter(
      (j) => j && j.isDeleted !== true
    );
    const homeVisits = (getCloudCollectionData<any>('bk_home_visits', sid) || []).filter(
      (h) => h && h.isDeleted !== true
    );
    const summons = (getCloudCollectionData<any>('bk_parent_summons', sid) || []).filter(
      (p) => p && p.isDeleted !== true
    );
    const evalDrafts = (getCloudCollectionData<any>('bk_evaluasi_program_drafts', sid) || []).filter(
      (d) => d && d.isDeleted !== true
    );
    const docSettings = loadDokumenSchoolSettings(sid, input.activeCounselor);

    const hasAttachment = (item: any): boolean => {
      if (item?.pdfUrl && String(item.pdfUrl).trim()) return true;
      if (Array.isArray(item?.attachments) && item.attachments.length > 0) return true;
      if (item?.photoUrl && String(item.photoUrl).trim()) return true;
      return false;
    };

    const allDocRecords = [
      ...services.filter((s) => s.status !== 'Dibatalkan'),
      ...violations,
      ...homeVisits,
    ];
    const uploadedCompleteCount = allDocRecords.filter(hasAttachment).length;
    const notUploadedCount = Math.max(0, allDocRecords.length - uploadedCompleteCount);

    // Check local document categories completeness
    const categoryChecks = [
      { label: 'Jurnal Harian', count: journals.length },
      { label: 'Absensi Kelas', count: attendanceHistory.length },
      { label: 'Layanan BK', count: services.length },
      { label: 'Home Visit', count: homeVisits.length },
      { label: 'Surat Panggilan', count: summons.length },
      { label: 'Evaluasi Program', count: evalDrafts.length },
    ];
    const readyCategories = categoryChecks.filter((c) => c.count > 0);
    const emptyCategories = categoryChecks.filter((c) => c.count === 0);

    const incompleteSettingsFields: string[] = [];
    if (!docSettings.headmasterName || docSettings.headmasterName === 'Kepala Sekolah') {
      incompleteSettingsFields.push('nama Kepala Sekolah');
    }
    if (!docSettings.headmasterNip || docSettings.headmasterNip === '-') {
      incompleteSettingsFields.push('NIP Kepala Sekolah');
    }
    if (!docSettings.counselorNip || docSettings.counselorNip === '-') {
      incompleteSettingsFields.push('NIP Guru BK');
    }

    // 1. Dokumen lengkap (sudah berlampiran / siap cetak)
    insights.push({
      id: 'doc-complete',
      severity: 'info',
      badge: 'Dokumen Lengkap',
      title: `${uploadedCompleteCount} Berkas Sudah Terunggah`,
      finding: `Dari ${allDocRecords.length} catatan layanan/kasus/home visit, ${uploadedCompleteCount} sudah memiliki PDF/lampiran dan ${readyCategories.length} dari ${categoryChecks.length} jenis dokumen siap dicetak.`,
      suggestion: 'Pertahankan pengarsipan berkas setelah layanan selesai agar administrasi selalu rapi.',
      actionLabel: 'Buka Dokumen',
      actionType: 'navigate',
      targetTab: 'pusat-berkas',
    });

    // 2. Dokumen belum lengkap (catatan tanpa lampiran / identitas kop belum lengkap)
    if (notUploadedCount > 0 || incompleteSettingsFields.length > 0) {
      const reasons: string[] = [];
      if (notUploadedCount > 0) {
        reasons.push(`${notUploadedCount} catatan layanan/kasus/home visit belum memiliki lampiran PDF/foto`);
      }
      if (incompleteSettingsFields.length > 0) {
        reasons.push(`pengaturan dokumen belum lengkap (${incompleteSettingsFields.join(', ')})`);
      }
      insights.push({
        id: 'doc-incomplete',
        severity: notUploadedCount >= 5 ? 'high' : 'medium',
        badge: 'Belum Lengkap',
        title:
          notUploadedCount > 0
            ? `${notUploadedCount} Dokumen Belum Diunggah`
            : 'Pengaturan Kop Belum Lengkap',
        finding: reasons.join('; ') + '.',
        suggestion: 'Cetak atau unggah PDF pendukung dan lengkapi identitas penandatangan di Dokumen BK.',
        actionLabel: 'Lengkapi Dokumen',
        actionType: 'navigate',
        targetTab: 'pusat-berkas',
      });
    }

    // 3. Jenis dokumen yang belum ada / belum terisi sama sekali
    if (emptyCategories.length > 0) {
      insights.push({
        id: 'doc-missing-cat',
        severity: 'medium',
        badge: 'Belum Terisi',
        title: `${emptyCategories.length} Jenis Dokumen Kosong`,
        finding: `Belum ada data untuk: ${emptyCategories.map((c) => c.label).join(', ')}.`,
        suggestion: 'Mulai isi data dari menu terkait agar semua arsip Dokumen BK terisi lengkap.',
        actionLabel: 'Buka Dokumen',
        actionType: 'navigate',
        targetTab: 'pusat-berkas',
      });
    }

    const isAllClear =
      notUploadedCount === 0 &&
      incompleteSettingsFields.length === 0 &&
      emptyCategories.length === 0 &&
      allDocRecords.length > 0;

    return {
      pageKey,
      pageTitle: 'Insight Dokumen BK',
      pageSubtitle: `${uploadedCompleteCount} lengkap · ${notUploadedCount} belum diunggah`,
      isAllClear,
      allClearTitle: 'Halaman ini aman',
      allClearReason: `Seluruh ${categoryChecks.length} jenis dokumen memiliki data, ${uploadedCompleteCount} berkas sudah terunggah, dan pengaturan penandatangan sudah lengkap.`,
      insights: isAllClear ? [] : insights.slice(0, 3),
      summaryNote: 'Dihitung langsung dari data lokal Dokumen BK.',
    };
  }

  // rujukan-piket
  const activeReferrals = violations.filter(
    (v) => isRujukanBaruPiket(v) && !v.archivedFromRujukan
  );
  const waitingReferrals = activeReferrals.filter(
    (v) => getRujukanItemStatus(v) === 'Baru' && !isCaseDelegatedToWali(v)
  );

  if (waitingReferrals.length > 0) {
    const oldest = waitingReferrals
      .slice()
      .sort((a, b) => getViolationSortMs(a) - getViolationSortMs(b))[0];
    const oldestDate = String(oldest.date || '').slice(0, 10);
    const waitDays = diffDaysFromToday(todayYmd, oldestDate);
    insights.push({
      id: 'ref-oldest',
      severity: waitDays >= 2 ? 'high' : 'medium',
      badge: 'Paling Lama',
      title:
        waitDays > 0
          ? `Rujukan Menunggu ${waitDays} Hari`
          : 'Rujukan Baru Menunggu Hari Ini',
      finding: `${oldest.studentName || 'Siswa'} (${normalizeClassDisplay(oldest.studentClass)}) dari ${getRujukanReporterName(oldest)} masuk sejak ${oldestDate || '-'} belum ditangani.`,
      suggestion: 'Tangani rujukan paling lama terlebih dahulu agar waktu respons tetap cepat.',
      actionLabel: 'Buka Rujukan',
      actionType: 'navigate',
      targetTab: 'rujukan-piket',
      targetParam: oldest.studentName || '',
    });
  }

  if (activeReferrals.length > 0) {
    const reporterCounts = new Map<string, number>();
    activeReferrals.forEach((v) => {
      const name = getRujukanReporterName(v);
      reporterCounts.set(name, (reporterCounts.get(name) || 0) + 1);
    });
    const topReporter = Array.from(reporterCounts.entries()).sort((a, b) => b[1] - a[1])[0];
    if (topReporter) {
      insights.push({
        id: 'ref-top-reporter',
        severity: 'info',
        badge: 'Pengirim Terbanyak',
        title: `${topReporter[0]} (${topReporter[1]} Rujukan)`,
        finding: `Mengirim ${topReporter[1]} dari total ${activeReferrals.length} rujukan aktif saat ini.`,
        suggestion: 'Koordinasikan pola temuan di lapangan dengan pengirim agar penanganan selaras.',
        actionLabel: 'Buka Rujukan',
        actionType: 'navigate',
        targetTab: 'rujukan-piket',
        targetParam: topReporter[0],
      });
    }

    const classCounts = new Map<string, number>();
    activeReferrals.forEach((v) => {
      const cls = normalizeClassDisplay(v.studentClass);
      classCounts.set(cls, (classCounts.get(cls) || 0) + 1);
    });
    const topClass = Array.from(classCounts.entries()).sort((a, b) => b[1] - a[1])[0];
    if (topClass) {
      insights.push({
        id: 'ref-top-class',
        severity: topClass[1] >= 3 ? 'medium' : 'info',
        badge: 'Kelas Terbanyak',
        title: `Kelas ${topClass[0]} (${topClass[1]} Rujukan)`,
        finding: `Kelas dengan rujukan aktif terbanyak dari ${activeReferrals.length} rujukan yang belum diarsipkan.`,
        suggestion: 'Pertimbangkan bimbingan klasikal atau koordinasi bersama Walikelas terkait.',
        actionLabel: 'Buka Rujukan',
        actionType: 'navigate',
        targetTab: 'rujukan-piket',
        targetParam: topClass[0],
      });
    }
  }

  return {
    pageKey,
    pageTitle: 'Insight Rujukan',
    pageSubtitle: `${waitingReferrals.length} baru · ${activeReferrals.length} rujukan aktif`,
    isAllClear: insights.length === 0,
    allClearTitle: 'Halaman ini aman',
    allClearReason: 'Tidak ada rujukan baru yang menunggu maupun rujukan aktif saat ini. Semua catatan sudah ditangani dengan rapi.',
    insights: insights.slice(0, 3),
    summaryNote: 'Dihitung langsung dari daftar Rujukan.',
  };
}
