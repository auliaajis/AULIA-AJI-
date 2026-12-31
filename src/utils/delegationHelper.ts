import {
  ActiveRoleMode,
  ClassAttendanceRecord,
  CounselingService,
  Counselor,
  ServiceDelegation,
  ServiceDelegationHistoryEntry,
  ServiceDelegationStatus,
  ServiceDelegationTarget,
  Student,
  ViolationRecord,
} from '../types';
import { getNormalizedClassKey, WaliKelasConfig } from './classNormalizer';
import {
  broadcastRealtimeChange,
  getCloudCollectionData,
  getTeachersFromCloud,
  saveToFirestore,
  setCloudCollectionData,
} from './firestoreSync';
import { getActiveSchoolId } from './schoolConfig';
import { isAdministrator } from './accessControl';

export interface DelegationTargetDef {
  id: ServiceDelegationTarget;
  label: string;
  shortLabel: string;
  description: string;
}

export const DELEGATION_TARGETS: DelegationTargetDef[] = [
  {
    id: 'walikelas',
    label: 'Walikelas',
    shortLabel: 'Walikelas',
    description: 'Pembinaan & pemantauan kebiasaan di kelas',
  },
  {
    id: 'guru-mapel',
    label: 'Guru Mapel',
    shortLabel: 'Guru Mapel',
    description: 'Koordinasi sikap & belajar saat mata pelajaran',
  },
  {
    id: 'kesiswaan',
    label: 'Kesiswaan',
    shortLabel: 'Kesiswaan',
    description: 'Penanganan tata tertib & pelanggaran berat',
  },
  {
    id: 'kepala-sekolah',
    label: 'Kepala Sekolah',
    shortLabel: 'Kepsek',
    description: 'Eskalasi khusus / keputusan pimpinan sekolah',
  },
];

export function getDelegationTargetLabel(target?: ServiceDelegationTarget | string): string {
  const found = DELEGATION_TARGETS.find((t) => t.id === target);
  return found ? found.label : 'Pihak Sekolah';
}

export interface SchoolDirectoryPerson {
  id: string;
  name: string;
  roleLabel: string;
  email?: string;
  phone?: string;
  subject?: string;
  classAssigned?: string;
}

/**
 * Resolves the configured Walikelas for a given student class from `bk_walikelas_config`.
 */
export function resolveWaliKelasForClass(
  className?: string,
  schoolId?: string
): { name: string; email?: string; phone?: string; classLabel: string } | null {
  const sid = schoolId || getActiveSchoolId();
  const key = getNormalizedClassKey(className || '');
  if (!key) return null;

  const waliList = getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', sid) || [];
  const exact = waliList.find((w) => w && getNormalizedClassKey(w.class) === key);
  if (exact && exact.name && exact.name.trim()) {
    return {
      name: exact.name.trim(),
      email: exact.email?.trim() || undefined,
      phone: exact.phone?.trim() || undefined,
      classLabel: exact.class || className || '',
    };
  }
  return null;
}

/**
 * Builds a deduplicated teacher directory combining:
 * 1. `getTeachersFromCloud` (master teacher directory)
 * 2. `bk_users` (registered school staff / counselor / admin accounts)
 * 3. `bk_walikelas_config` (homeroom teachers)
 */
export function getSchoolTeacherDirectory(schoolId?: string): SchoolDirectoryPerson[] {
  const sid = schoolId || getActiveSchoolId();
  const map = new Map<string, SchoolDirectoryPerson>();

  const register = (entry: SchoolDirectoryPerson) => {
    const nameClean = String(entry.name || '').trim();
    if (!nameClean) return;
    const emailClean = String(entry.email || '').trim().toLowerCase();
    const dedupKey = emailClean || nameClean.toLowerCase().replace(/\s+/g, ' ');
    const existing = map.get(dedupKey);
    if (existing) {
      if (!existing.email && entry.email) existing.email = entry.email.trim();
      if (!existing.phone && entry.phone) existing.phone = entry.phone.trim();
      if (!existing.subject && entry.subject) existing.subject = entry.subject.trim();
      if (!existing.classAssigned && entry.classAssigned) existing.classAssigned = entry.classAssigned;
      return;
    }
    map.set(dedupKey, {
      ...entry,
      name: nameClean,
      email: entry.email?.trim() || undefined,
      phone: entry.phone?.trim() || undefined,
    });
  };

  try {
    const teachers = getTeachersFromCloud(sid) || [];
    teachers.forEach((t) => {
      if (t.isActive === false) return;
      register({
        id: t.id || `t-${t.name}`,
        name: t.name,
        roleLabel: t.subject ? `Guru ${t.subject}` : t.role || 'Guru',
        subject: t.subject,
        phone: t.phone,
      });
    });
  } catch {}

  try {
    const users = getCloudCollectionData<Counselor>('bk_users', sid) || [];
    users.forEach((u) => {
      if (!u || !u.name) return;
      register({
        id: u.id || `u-${u.email || u.name}`,
        name: u.name,
        roleLabel: u.role || 'Staf Sekolah',
        email: u.email,
        phone: u.phone,
      });
    });
  } catch {}

  try {
    const walis = getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', sid) || [];
    walis.forEach((w) => {
      if (!w || !w.name) return;
      register({
        id: `wali-${getNormalizedClassKey(w.class)}-${w.name}`,
        name: w.name,
        roleLabel: w.class ? `Walikelas ${w.class}` : 'Walikelas',
        email: w.email,
        phone: w.phone,
        classAssigned: w.class,
      });
    });
  } catch {}

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export interface StudentAiStats {
  points: number;
  alpaCount: number;
  consecutiveAlpa: number;
  previousServicesCount: number;
  previousViolationsCount: number;
  recentTopics: string[];
  studentClass: string;
}

/**
 * Computes factual student metrics for Saran AI / Saran Eling (without exposing full student name).
 */
export function computeStudentAiStats(
  student: Student | null | undefined,
  services: CounselingService[],
  violations: ViolationRecord[],
  attendanceHistory: ClassAttendanceRecord[]
): StudentAiStats {
  if (!student) {
    return {
      points: 0,
      alpaCount: 0,
      consecutiveAlpa: 0,
      previousServicesCount: 0,
      previousViolationsCount: 0,
      recentTopics: [],
      studentClass: '',
    };
  }

  const sid = String(student.id || '').trim();
  const sNameLow = String(student.name || '').trim().toLowerCase();
  const sClsKey = getNormalizedClassKey(student.class || '');

  const studentServices = (services || []).filter((s) => {
    if (!s || s.isDeleted) return false;
    return (s.students || []).some(
      (st) =>
        (sid && String(st.id) === sid) ||
        (sNameLow && String(st.name || '').trim().toLowerCase() === sNameLow)
    );
  });

  const studentViolations = (violations || []).filter((v) => {
    if (!v || v.isDeleted) return false;
    if (sid && String(v.studentId || '') === sid) return true;
    const vn = String(v.studentName || '').trim().toLowerCase();
    const vc = getNormalizedClassKey(v.studentClass || '');
    return Boolean(sNameLow && vn === sNameLow && (!sClsKey || !vc || vc === sClsKey));
  });

  const violationPointsSum = studentViolations.reduce(
    (sum, v) => sum + (Number(v.pointsAdded) || 0),
    0
  );
  const points = Math.max(Number(student.violationPoints) || 0, violationPointsSum);

  // Build chronological attendance statuses for this student to compute total & consecutive Alpa
  const statusByDate = new Map<string, string>();
  (attendanceHistory || []).forEach((rec) => {
    if (!rec || rec.isDeleted || !Array.isArray(rec.records)) return;
    const dateKey = String(rec.date || '').slice(0, 10);
    if (!dateKey) return;
    const recClsKey = getNormalizedClassKey(rec.class || '');
    if (sClsKey && recClsKey && recClsKey !== sClsKey) return;

    const entry = rec.records.find((r: any) => {
      if (sid && String(r?.studentId || '') === sid) return true;
      const rn = String(r?.studentName || r?.name || '').trim().toLowerCase();
      return Boolean(sNameLow && rn === sNameLow);
    });
    if (entry) {
      statusByDate.set(dateKey, String(entry.status || '').toUpperCase());
    }
  });

  const sortedDates = Array.from(statusByDate.keys()).sort();
  let alpaCount = 0;
  let maxConsecutive = 0;
  let currentStreak = 0;

  sortedDates.forEach((d) => {
    const st = statusByDate.get(d) || '';
    if (st === 'A' || st === 'ALPA') {
      alpaCount += 1;
      currentStreak += 1;
      if (currentStreak > maxConsecutive) maxConsecutive = currentStreak;
    } else if (st === 'H' || st === 'HADIR') {
      currentStreak = 0;
    }
  });

  const recentTopics = [
    ...studentServices
      .slice()
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, 3)
      .map((s) => s.problem || s.serviceType || 'Layanan BK'),
    ...studentViolations
      .slice()
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, 2)
      .map((v) => v.category || 'Pelanggaran'),
  ]
    .map((t) => String(t).trim())
    .filter(Boolean)
    .slice(0, 5);

  return {
    points,
    alpaCount,
    consecutiveAlpa: maxConsecutive,
    previousServicesCount: studentServices.length,
    previousViolationsCount: studentViolations.length,
    recentTopics,
    studentClass: student.class || '',
  };
}

export type LayananFollowUpChoice =
  | 'Kasih Nasehat'
  | 'Pantau 1 Minggu'
  | 'Panggil Ortu'
  | 'Limpahkan';

export interface LayananAiSuggestion {
  followUpOption: LayananFollowUpChoice;
  delegateTarget: ServiceDelegationTarget | '';
  reason: string;
  noteForRecipient: string;
  source: 'gemini-ai' | 'saran-eling';
}

/**
 * Layer 2 Fallback ("Saran Eling"): rule-based counseling recommendation using real student data.
 */
export function evaluateRuleBasedSuggestion(
  stats: StudentAiStats,
  problemText: string,
  descriptionText = ''
): LayananAiSuggestion {
  const combined = `${problemText || ''} ${descriptionText || ''}`.toLowerCase();

  // 1. Alpa beruntun / alpa tinggi -> Panggil Ortu
  if (stats.consecutiveAlpa >= 2 || stats.alpaCount >= 3 || /bolos|alpa|tidak masuk|absen terus/.test(combined)) {
    const alpaDetail =
      stats.consecutiveAlpa >= 2
        ? `tercatat ${stats.consecutiveAlpa}x alpa beruntun (total ${stats.alpaCount}x alpa)`
        : stats.alpaCount > 0
          ? `tercatat total ${stats.alpaCount}x alpa`
          : 'terindikasi masalah kehadiran dari catatan layanan';
    return {
      followUpOption: 'Panggil Ortu',
      delegateTarget: '',
      reason: `Karena ${alpaDetail}, perlu koordinasi langsung dengan orang tua agar kehadiran siswa kembali terpantau di rumah dan sekolah.`,
      noteForRecipient: '',
      source: 'saran-eling',
    };
  }

  // 2. Kasus sangat berat / eskalasi pimpinan
  if (stats.points >= 75 || /narkoba|senjata|tawuran besar|kriminal|ancaman berat|skorsing|dikeluarkan/.test(combined)) {
    return {
      followUpOption: 'Limpahkan',
      delegateTarget: 'kepala-sekolah',
      reason: `Total poin sudah ${stats.points} dan kasus berisiko tinggi sehingga perlu eskalasi dan arahan langsung dari Kepala Sekolah.`,
      noteForRecipient: `Mohon arahan dan tindak lanjut pimpinan terkait kasus dengan akumulasi ${stats.points} poin dan riwayat ${stats.previousViolationsCount} pelanggaran.`,
      source: 'saran-eling',
    };
  }

  // 3. Poin tinggi / pelanggaran berat -> Limpahkan ke Kesiswaan
  if (
    stats.points >= 40 ||
    /berkelahi|perundungan|bullying|merokok|vape|pencurian|kekerasan|berat|membangkang/.test(combined)
  ) {
    return {
      followUpOption: 'Limpahkan',
      delegateTarget: 'kesiswaan',
      reason: `Siswa sudah memiliki ${stats.points} poin pelanggaran (${stats.previousViolationsCount} catatan kasus), sehingga perlu dukungan penegakan tata tertib oleh Kesiswaan.`,
      noteForRecipient: `Mohon bantu pembinaan dan tindak lanjut tata tertib. Siswa tercatat memiliki ${stats.points} poin pelanggaran dan ${stats.previousServicesCount} riwayat layanan BK sebelumnya.`,
      source: 'saran-eling',
    };
  }

  // 4. Masalah saat pelajaran / akademik tertentu -> Limpahkan ke Guru Mapel
  if (/mapel|pelajaran|ulangan|tugas kosong|tidur di kelas|gaduh saat|matematika|ipa|bahasa/.test(combined)) {
    return {
      followUpOption: 'Limpahkan',
      delegateTarget: 'guru-mapel',
      reason: `Keluhan berkaitan langsung dengan proses belajar di kelas (${stats.previousServicesCount} layanan sebelumnya). Koordinasi dengan Guru Mapel membantu pemantauan harian.`,
      noteForRecipient: `Mohon pantau keterlibatan dan sikap siswa saat jam pelajaran serta beri catatan perkembangan setelah pembinaan BK ini.`,
      source: 'saran-eling',
    };
  }

  // 5. Pelanggaran berulang -> Limpahkan ke Walikelas
  if (stats.previousViolationsCount >= 2 || stats.previousServicesCount >= 2 || stats.points >= 20) {
    return {
      followUpOption: 'Limpahkan',
      delegateTarget: 'walikelas',
      reason: `Kasus tampak berulang (${stats.previousViolationsCount} pelanggaran, ${stats.previousServicesCount} layanan BK, ${stats.points} poin). Walikelas perlu membantu pemantauan rutin di kelas.`,
      noteForRecipient: `Mohon bantuan pemantauan kebiasaan siswa di kelas dalam 1–2 minggu ke depan. Saat ini tercatat ${stats.points} poin dan ${stats.previousViolationsCount} catatan pelanggaran.`,
      source: 'saran-eling',
    };
  }

  // 6. Masalah ringan / pertama kali
  if (stats.previousViolationsCount === 0 && stats.points < 10 && stats.alpaCount <= 1) {
    return {
      followUpOption: 'Kasih Nasehat',
      delegateTarget: '',
      reason: `Ini merupakan catatan ringan/awal (${stats.points} poin, ${stats.alpaCount}x alpa). Pendekatan hangat melalui nasehat singkat dan penguatan positif sudah memadai.`,
      noteForRecipient: '',
      source: 'saran-eling',
    };
  }

  return {
    followUpOption: 'Pantau 1 Minggu',
    delegateTarget: '',
    reason: `Dengan ${stats.points} poin dan ${stats.alpaCount}x alpa, siswa cukup dipantau selama 1 minggu ke depan untuk memastikan perubahan perilaku berjalan baik.`,
    noteForRecipient: '',
    source: 'saran-eling',
  };
}

/**
 * Checks whether a delegated CounselingService is addressed to the currently logged-in user.
 */
export function isServiceDelegatedToUser(
  srv: CounselingService,
  counselor?: Counselor | null,
  activeRole?: ActiveRoleMode,
  schoolId?: string
): boolean {
  const del = srv?.delegation;
  if (!del) return false;

  const isAdmin = isAdministrator(counselor || undefined, activeRole);
  if (isAdmin) return true;
  if (!counselor) return false;

  const userEmail = String(counselor.email || '').trim().toLowerCase();
  const userName = String(counselor.name || '').trim().toLowerCase();
  const userId = String(counselor.id || '').trim();
  const userRole = String(counselor.role || '').toLowerCase();

  if (del.recipientId && userId && String(del.recipientId) === userId) return true;
  if (del.recipientEmail && userEmail && del.recipientEmail.trim().toLowerCase() === userEmail) {
    return true;
  }
  if (del.recipientName && userName) {
    const rName = del.recipientName.trim().toLowerCase();
    if (rName === userName || rName.includes(userName) || userName.includes(rName)) {
      return true;
    }
  }

  // Fallback role match for Kesiswaan / Kepala Sekolah / Walikelas
  if (del.targetType === 'kepala-sekolah' && /kepala\s*sekolah|kepsek/.test(userRole)) {
    return true;
  }
  if (del.targetType === 'kesiswaan' && /kesiswaan/.test(userRole)) {
    return true;
  }
  if (del.targetType === 'walikelas') {
    const studentClass = srv.students?.[0]?.class || '';
    const wali = resolveWaliKelasForClass(studentClass, schoolId);
    if (wali && wali.email && userEmail && wali.email.toLowerCase() === userEmail) {
      return true;
    }
  }

  return false;
}

/**
 * Updates a delegated CounselingService when the recipient marks it as
 * "Sudah Ditindaklanjuti" or "Kembalikan ke BK" (with note).
 * Persists immediately to local cache, broadcasts realtime, and saves to Firestore.
 */
export async function updateServiceDelegationStatus(
  service: CounselingService,
  action: Exclude<ServiceDelegationStatus, 'dilimpahkan'>,
  responseNote: string,
  actor?: Counselor | null,
  schoolId?: string
): Promise<CounselingService> {
  const sid = schoolId || service.schoolId || getActiveSchoolId();
  const nowIso = new Date().toISOString();
  const actorName = actor?.name || 'Penerima Pelimpahan';
  const actorRole = actor?.role || '';

  const prevDel: ServiceDelegation = service.delegation || {
    targetType: 'walikelas',
    targetLabel: 'Walikelas',
    recipientName: actorName,
    noteForRecipient: '',
    status: 'dilimpahkan',
    delegatedByName: service.counselorName || 'Guru BK',
    delegatedAt: service.date || nowIso,
    history: [],
  };

  const entry: ServiceDelegationHistoryEntry = {
    id: `sdh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    at: nowIso,
    action,
    fromName: actorName,
    fromRole: actorRole,
    toName: action === 'dikembalikan_bk' ? prevDel.delegatedByName || 'Guru BK' : prevDel.recipientName,
    toRoleLabel: action === 'dikembalikan_bk' ? 'Guru BK' : prevDel.targetLabel,
    note: responseNote.trim(),
    result:
      action === 'ditindaklanjuti' ? 'Sudah Ditindaklanjuti' : 'Dikembalikan ke BK',
  };

  const updatedDelegation: ServiceDelegation = {
    ...prevDel,
    status: action,
    respondedAt: nowIso,
    respondedByName: actorName,
    responseNote: responseNote.trim(),
    history: [...(prevDel.history || []), entry],
  };

  const updatedService: CounselingService = {
    ...service,
    status: action === 'ditindaklanjuti' ? 'Selesai' : 'Terjadwal',
    delegation: updatedDelegation,
  };

  const currentList = getCloudCollectionData<CounselingService>('bk_services', sid) || [];
  const nextList = currentList.some((s) => s.id === service.id)
    ? currentList.map((s) => (s.id === service.id ? updatedService : s))
    : [updatedService, ...currentList];

  setCloudCollectionData('bk_services', nextList, sid);
  broadcastRealtimeChange({
    type: 'doc_saved',
    key: 'bk_services',
    doc: updatedService,
    schoolId: sid,
  });

  try {
    await saveToFirestore('bk_services', updatedService, sid);
  } catch (err) {
    console.warn('[Delegation] Gagal menyimpan status pelimpahan ke Firestore:', err);
  }

  return updatedService;
}

export function formatDelegationDateTime(isoOrDate?: string): string {
  if (!isoOrDate) return '-';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
