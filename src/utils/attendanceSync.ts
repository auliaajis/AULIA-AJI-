import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, waitForAnonymousAuth } from '../firebase';
import {
  AttendanceDoc,
  AttendanceInputRole,
  AttendanceStatusCode,
  AttendanceStatusLabel,
  ClassAttendanceRecord,
  Student,
  StudentAttendance,
} from '../types';
import { getActiveSchoolId, sanitizeSchoolId, matchesSchoolOrLegacy } from './schoolConfig';
import { getSchoolSlugForCatatan } from './rujukanHelper';
import { formatIndonesianDate } from './pdfGenerator';
import { touchSchoolMeta } from './firestoreSync';

export const ATTENDANCE_ROLE_OPTIONS: AttendanceInputRole[] = [
  'Wali Kelas',
  'Guru Piket',
  'Guru Mapel',
  'Guru BK',
  'Admin Sekolah',
];

export const ATTENDANCE_STATUS_OPTIONS: Array<{
  code: AttendanceStatusCode;
  label: AttendanceStatusLabel;
}> = [
  { code: 'H', label: 'Hadir' },
  { code: 'S', label: 'Sakit' },
  { code: 'I', label: 'Izin' },
  { code: 'A', label: 'Alpa' },
  { code: 'T', label: 'Terlambat' },
];

export function toAttendanceLabel(raw?: string | null): AttendanceStatusLabel {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 's' || s === 'sakit') return 'Sakit';
  if (s === 'i' || s === 'izin') return 'Izin';
  if (s === 'a' || s === 'alpa' || s === 'alpha' || s === 'tanpa keterangan') return 'Alpa';
  if (s === 't' || s === 'terlambat' || s === 'telat') return 'Terlambat';
  return 'Hadir';
}

export function toAttendanceCode(raw?: string | null): AttendanceStatusCode {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 's' || s === 'sakit') return 'S';
  if (s === 'i' || s === 'izin') return 'I';
  if (s === 'a' || s === 'alpa' || s === 'alpha' || s === 'tanpa keterangan') return 'A';
  if (s === 't' || s === 'terlambat' || s === 'telat') return 'T';
  return 'H';
}

export function normalizeAttendanceClassKey(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/^kelas\s+/i, '')
    .replace(/^kls\s+/i, '')
    .replace(/^siswa\s+/i, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function formatClassLabelDisplay(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'Kelas -';
  if (/^kelas\s+/i.test(clean)) return clean.replace(/^kelas\s+/i, 'Kelas ');
  return `Kelas ${clean.toUpperCase()}`;
}

export function normalizeAttendanceDateStr(raw?: string | null): string {
  return String(raw || '').trim().slice(0, 10);
}

export function buildAttendanceDocId(
  schoolId: string,
  date: string,
  classId: string,
  studentId: string
): string {
  const sId = sanitizeSchoolId(schoolId || getActiveSchoolId());
  const dStr = normalizeAttendanceDateStr(date).replace(/[^0-9-]/g, '');
  const cKey = normalizeAttendanceClassKey(classId) || 'kelas';
  const stKey = String(studentId || 'siswa').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${sId}_${dStr}_${cKey}_${stKey}`;
}

export function getAbsensiShareUrl(schoolId?: string): string {
  const slug = getSchoolSlugForCatatan(schoolId);
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/absensi/${slug}`;
  }
  return `https://bk-gridasus.vercel.app/absensi/${slug}`;
}

function formatWibTimestampLabel(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return iso || '-';
  const datePart = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} WIB`;
  return `${formatIndonesianDate(datePart)}, ${timeStr}`;
}

function mapSnapshotDoc(id: string, data: Record<string, any>): AttendanceDoc {
  return {
    id,
    schoolId: sanitizeSchoolId(data.schoolId || getActiveSchoolId()),
    date: normalizeAttendanceDateStr(data.date),
    classId: String(data.classId || data.className || data.class || '').trim(),
    className: String(data.className || data.classId || data.class || '').trim(),
    studentId: String(data.studentId || '').trim(),
    studentName: String(data.studentName || '').trim(),
    nis: String(data.nisn || data.nis || '').trim(),
    status: toAttendanceLabel(data.status),
    note: String(data.note ?? data.notes ?? '').trim(),
    inputBy: String(data.inputBy || data.submittedBy || 'Guru').trim(),
    inputByRole: String(data.inputByRole || data.role || 'Guru BK').trim(),
    createdAt: String(data.createdAt || new Date().toISOString()),
    updatedAt: String(data.updatedAt || data.createdAt || new Date().toISOString()),
    isDeleted: data.isDeleted === true,
  };
}

/**
 * Fetch once from server (`getDocsFromServer`) & subscribe to local refresh events
 * (Zero Firestore onSnapshot listener — hemat reads).
 */
export function subscribeSchoolAttendances(
  schoolId: string | undefined,
  callback: (docs: AttendanceDoc[]) => void
): () => void {
  const resolvedSchoolId = sanitizeSchoolId(schoolId || getActiveSchoolId());
  let active = true;

  const runFetch = () => {
    fetchSchoolAttendances(resolvedSchoolId)
      .then((list) => {
        if (active) callback(list);
      })
      .catch((err) => {
        console.warn('[attendanceSync] fetch error:', err);
      });
  };

  runFetch();

  const onLocalRefresh = () => {
    if (active) runFetch();
  };
  const onRealtimeSync = (e: any) => {
    const k = e?.detail?.key;
    if (!k || k === 'bk_attendances' || k === 'bk_attendance_history') {
      if (active) runFetch();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('bk_attendance_history_changed', onLocalRefresh);
    window.addEventListener('bk_realtime_sync', onRealtimeSync);
  }

  return () => {
    active = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('bk_attendance_history_changed', onLocalRefresh);
      window.removeEventListener('bk_realtime_sync', onRealtimeSync);
    }
  };
}

export async function fetchSchoolAttendances(schoolId?: string): Promise<AttendanceDoc[]> {
  if (schoolId !== undefined && !String(schoolId || '').trim()) return [];
  const resolvedSchoolId = sanitizeSchoolId(schoolId || getActiveSchoolId());
  if (!resolvedSchoolId) return [];
  await waitForAnonymousAuth(2000).catch(() => null);
  try {
    const q = query(collection(db, 'attendances'), where('schoolId', '==', resolvedSchoolId));
    const snap = await getDocsFromServer(q).catch(() => getDocs(q));
    return snap.docs
      .map((d) => mapSnapshotDoc(d.id, d.data() || {}))
      .filter((d) => !d.isDeleted && d.date && d.studentId);
  } catch (err) {
    // Fallback query scan filtered client-side in case index/legacy schoolId differs
    const snap = await getDocsFromServer(collection(db, 'attendances')).catch(() =>
      getDocs(collection(db, 'attendances'))
    );
    return snap.docs
      .map((d) => mapSnapshotDoc(d.id, d.data() || {}))
      .filter((d) => !d.isDeleted && d.date && d.studentId && matchesSchoolOrLegacy(d, resolvedSchoolId));
  }
}

export interface SaveSingleAttendanceInput {
  schoolId: string;
  date: string;
  classId: string;
  studentId: string;
  studentName: string;
  nis?: string;
  status: AttendanceStatusCode | AttendanceStatusLabel;
  note?: string;
  inputBy: string;
  inputByName?: string;
  inputByRole: AttendanceInputRole | string;
  inputByEmail?: string;
  inputByTeacherId?: string;
}

export async function saveSingleAttendanceToCloud(input: SaveSingleAttendanceInput): Promise<AttendanceDoc> {
  await waitForAnonymousAuth(2000).catch(() => null);

  const sId = sanitizeSchoolId(input.schoolId || getActiveSchoolId());
  const dateStr = normalizeAttendanceDateStr(input.date);
  const classIdClean = String(input.classId || '').trim();
  const docId = buildAttendanceDocId(sId, dateStr, classIdClean, input.studentId);
  const nowIso = new Date().toISOString();
  const cleanInputBy = String(input.inputByName || input.inputBy || 'Guru').trim();

  const docPayload: AttendanceDoc = {
    id: docId,
    schoolId: sId,
    date: dateStr,
    classId: classIdClean,
    className: classIdClean,
    studentId: String(input.studentId).trim(),
    studentName: String(input.studentName).trim(),
    nis: String((input as any).nisn || input.nis || '').trim(),
    ...(input.nis || (input as any).nisn ? { nisn: String((input as any).nisn || input.nis || '').trim() } : {}),
    status: toAttendanceLabel(input.status),
    note: String(input.note || '').trim(),
    inputBy: cleanInputBy,
    inputByName: cleanInputBy,
    inputByRole: String(input.inputByRole || 'Guru BK').trim(),
    ...(input.inputByEmail ? { inputByEmail: String(input.inputByEmail).trim() } : {}),
    ...(input.inputByTeacherId ? { inputByTeacherId: String(input.inputByTeacherId).trim() } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
    isDeleted: false,
  };

  await setDoc(doc(db, 'attendances', docId), docPayload, { merge: true });
  touchSchoolMeta(sId, cleanInputBy).catch(() => {});
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('bk_attendance_history_changed'));
  }
  return docPayload;
}

export async function saveClassAttendancesToCloud(params: {
  schoolId: string;
  date: string;
  classId: string;
  records: StudentAttendance[];
  inputBy: string;
  inputByName?: string;
  inputByRole: AttendanceInputRole | string;
  inputByEmail?: string;
  inputByTeacherId?: string;
}): Promise<AttendanceDoc[]> {
  await waitForAnonymousAuth(2000).catch(() => null);

  const sId = sanitizeSchoolId(params.schoolId || getActiveSchoolId());
  const dateStr = normalizeAttendanceDateStr(params.date);
  const classIdClean = String(params.classId || '').trim();
  const nowIso = new Date().toISOString();
  const inputByClean = String(params.inputByName || params.inputBy || 'Guru BK').trim();
  const inputByRoleClean = String(params.inputByRole || 'Guru BK').trim();
  const inputByEmailClean = params.inputByEmail ? String(params.inputByEmail).trim() : '';
  const inputByTeacherIdClean = params.inputByTeacherId ? String(params.inputByTeacherId).trim() : '';

  const docs: AttendanceDoc[] = params.records.map((rec) => {
    const docId = buildAttendanceDocId(sId, dateStr, classIdClean, rec.studentId);
    return {
      id: docId,
      schoolId: sId,
      date: dateStr,
      classId: classIdClean,
      className: classIdClean,
      studentId: String(rec.studentId).trim(),
      studentName: String(rec.studentName).trim(),
      nis: String((rec as any).nisn || rec.nis || '').trim(),
      ...((rec as any).nisn || rec.nis ? { nisn: String((rec as any).nisn || rec.nis || '').trim() } : {}),
      status: toAttendanceLabel(rec.status),
      note: String(rec.notes || '').trim(),
      inputBy: inputByClean,
      inputByName: inputByClean,
      inputByRole: inputByRoleClean,
      ...(inputByEmailClean ? { inputByEmail: inputByEmailClean } : {}),
      ...(inputByTeacherIdClean ? { inputByTeacherId: inputByTeacherIdClean } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
      isDeleted: false,
    };
  });

  // Chunk into batches of <= 450 docs (Firestore batch max is 500)
  for (let i = 0; i < docs.length; i += 450) {
    const chunk = docs.slice(i, i + 450);
    const batch = writeBatch(db);
    chunk.forEach((d) => {
      batch.set(doc(db, 'attendances', d.id), d, { merge: true });
    });
    await batch.commit();
  }

  touchSchoolMeta(sId, inputByClean).catch(() => {});
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('bk_attendance_history_changed'));
  }
  return docs;
}

export async function softDeleteClassAttendancesInCloud(
  schoolId: string,
  date: string,
  classId: string,
  deletedBy: string
): Promise<void> {
  await waitForAnonymousAuth(2000).catch(() => null);
  if (!String(schoolId || '').trim() && !getActiveSchoolId()) return;
  const sId = sanitizeSchoolId(schoolId || getActiveSchoolId());
  if (!sId) return;
  const dateStr = normalizeAttendanceDateStr(date);
  const targetClassKey = normalizeAttendanceClassKey(classId);

  const q = query(
    collection(db, 'attendances'),
    where('schoolId', '==', sId),
    where('date', '==', dateStr)
  );
  const snap = await getDocs(q);
  const matching = snap.docs.filter((d) => {
    const data = d.data() || {};
    return normalizeAttendanceClassKey(data.classId || data.className || data.class) === targetClassKey;
  });

  if (matching.length === 0) return;

  const nowIso = new Date().toISOString();
  for (let i = 0; i < matching.length; i += 450) {
    const chunk = matching.slice(i, i + 450);
    const batch = writeBatch(db);
    chunk.forEach((d) => {
      batch.set(
        doc(db, 'attendances', d.id),
        {
          isDeleted: true,
          deletedAt: nowIso,
          deletedBy: deletedBy || 'Guru BK',
          updatedAt: nowIso,
        },
        { merge: true }
      );
    });
    await batch.commit();
  }
  touchSchoolMeta(sId, deletedBy || 'Guru BK').catch(() => {});
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('bk_attendance_history_changed'));
  }
}

/**
 * Merges individual student docs from `attendances` (canonical shared collection)
 * with legacy `bk_attendance_history` grouped records into a single coherent
 * ClassAttendanceRecord[] view (preserving full class roster and latest `inputBy` metadata).
 */
export function mergeAttendancesToClassRecords(
  attendanceDocs: AttendanceDoc[],
  legacyHistory: ClassAttendanceRecord[],
  students: Student[]
): ClassAttendanceRecord[] {
  const byClassDate = new Map<
    string,
    {
      id: string;
      classLabel: string;
      date: string;
      schoolId?: string;
      studentMap: Map<string, StudentAttendance>;
      lastInputBy: string;
      lastInputByRole: string;
      lastTimestampMs: number;
      lastTimestampIso: string;
      legacyUpdatedLabel?: string;
    }
  >();

  // Helper to resolve canonical display class name from students if available
  const classDisplayByKey = new Map<string, string>();
  (students || []).forEach((s) => {
    const key = normalizeAttendanceClassKey(s.class);
    if (key && !classDisplayByKey.has(key)) {
      classDisplayByKey.set(key, s.class);
    }
  });

  const getGroup = (classRaw: string, dateRaw: string, schoolId?: string, legacyId?: string) => {
    const date = normalizeAttendanceDateStr(dateRaw);
    const classKey = normalizeAttendanceClassKey(classRaw);
    const compositeKey = `${classKey}__${date}`;
    let group = byClassDate.get(compositeKey);
    if (!group) {
      const displayClass = classDisplayByKey.get(classKey) || classRaw;
      const slugClass = displayClass.replace(/\s+/g, '-').toLowerCase();
      group = {
        id: legacyId || `att-${slugClass}-${date}`,
        classLabel: displayClass,
        date,
        schoolId,
        studentMap: new Map<string, StudentAttendance>(),
        lastInputBy: 'Guru BK',
        lastInputByRole: 'Guru BK',
        lastTimestampMs: 0,
        lastTimestampIso: '',
      };
      byClassDate.set(compositeKey, group);
    }
    return group;
  };

  // 1. Seed with legacy history first (so shared `attendances` overrides if newer or present)
  (legacyHistory || []).forEach((h) => {
    if (!h || h.isDeleted) return;
    const rawClass = h.class || (h as any).className || (h as any).kelas || '';
    const date = normalizeAttendanceDateStr(h.date);
    if (!rawClass || !date) return;

    const group = getGroup(rawClass, date, h.schoolId, h.id);
    if (h.submittedBy) group.lastInputBy = h.submittedBy;
    if (h.inputBy) group.lastInputBy = h.inputBy;
    if (h.inputByRole) group.lastInputByRole = h.inputByRole;
    if (h.updatedAt) group.legacyUpdatedLabel = h.updatedAt;
    if (h.lastUpdatedIso) {
      const ms = new Date(h.lastUpdatedIso).getTime();
      if (!Number.isNaN(ms) && ms > group.lastTimestampMs) {
        group.lastTimestampMs = ms;
        group.lastTimestampIso = h.lastUpdatedIso;
      }
    }

    (h.records || []).forEach((r) => {
      if (!r || !r.studentId) return;
      group.studentMap.set(r.studentId, {
        studentId: r.studentId,
        studentName: r.studentName,
        nisn: (r as any).nisn || r.nis || '',
        nis: (r as any).nisn || r.nis || '',
        status: toAttendanceCode(r.status),
        notes: r.notes || '',
        inputBy: r.inputBy || h.inputBy || h.submittedBy,
        inputByRole: r.inputByRole || h.inputByRole,
        updatedAt: r.updatedAt,
      });
    });
  });

  // 2. Overlay live docs from canonical `attendances` collection
  (attendanceDocs || []).forEach((docItem) => {
    if (!docItem || docItem.isDeleted) return;
    const rawClass = docItem.className || docItem.classId;
    const date = normalizeAttendanceDateStr(docItem.date);
    if (!rawClass || !date || !docItem.studentId) return;

    const group = getGroup(rawClass, date, docItem.schoolId);
    const tsIso = docItem.updatedAt || docItem.createdAt || '';
    const tsMs = tsIso ? new Date(tsIso).getTime() : 0;

    if (!Number.isNaN(tsMs) && tsMs >= group.lastTimestampMs) {
      group.lastTimestampMs = tsMs;
      group.lastTimestampIso = tsIso;
      group.lastInputBy = docItem.inputBy || group.lastInputBy;
      group.lastInputByRole = docItem.inputByRole || group.lastInputByRole;
    } else if (!group.lastTimestampIso && docItem.inputBy) {
      group.lastInputBy = docItem.inputBy;
      group.lastInputByRole = docItem.inputByRole || 'Guru';
    }

    group.studentMap.set(docItem.studentId, {
      studentId: docItem.studentId,
      studentName: docItem.studentName,
      nisn: (docItem as any).nisn || docItem.nis || '',
      nis: (docItem as any).nisn || docItem.nis || '',
      status: toAttendanceCode(docItem.status),
      notes: docItem.note || '',
      inputBy: docItem.inputBy,
      inputByRole: docItem.inputByRole,
      updatedAt: tsIso,
    });
  });

  // 3. Ensure every student in the class appears (defaulting unmarked peers to 'H' when class date exists)
  const result: ClassAttendanceRecord[] = [];
  byClassDate.forEach((group) => {
    const classKey = normalizeAttendanceClassKey(group.classLabel);
    const classStudents = (students || []).filter(
      (s) => !s.isDeleted && normalizeAttendanceClassKey(s.class) === classKey
    );

    classStudents.forEach((st) => {
      if (!group.studentMap.has(st.id)) {
        group.studentMap.set(st.id, {
          studentId: st.id,
          studentName: st.name,
          nisn: st.nisn || st.nis || '',
          nis: st.nisn || st.nis || '',
          status: 'H',
          notes: '',
        });
      }
    });

    const records = Array.from(group.studentMap.values());
    if (records.length === 0) return;

    const updatedLabel = group.lastTimestampIso
      ? formatWibTimestampLabel(group.lastTimestampIso)
      : group.legacyUpdatedLabel || formatWibTimestampLabel();

    result.push({
      id: group.id,
      class: group.classLabel,
      date: group.date,
      records,
      updatedAt: updatedLabel,
      submittedBy: group.lastInputBy || 'Guru BK',
      inputBy: group.lastInputBy || 'Guru BK',
      inputByRole: group.lastInputByRole || 'Guru BK',
      lastUpdatedIso: group.lastTimestampIso || undefined,
      schoolId: group.schoolId,
    });
  });

  return result.sort((a, b) => b.date.localeCompare(a.date));
}
