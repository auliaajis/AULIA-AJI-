import {
  collection,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  startAfter,
  where,
  writeBatch,
  QueryDocumentSnapshot,
  DocumentData,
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
import { getActiveSchoolId, isValidSchoolId, sanitizeSchoolId, matchesSchoolOrLegacy } from './schoolConfig';
import { getSchoolSlugForCatatan } from './rujukanHelper';
import { formatIndonesianDate } from './pdfGenerator';
import { touchSchoolMeta } from './firestoreSync';
import { getDeletedIds } from './deletionTracker';
import {
  compareClassNames,
  compareStudentNamesAZ,
  getNormalizedClassKey,
  normalizeCanonicalClassName,
} from './classNormalizer';
import { isDummyRecord } from './purgeDummyData';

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
  return getNormalizedClassKey(String(raw || ''));
}

export function formatClassLabelDisplay(raw?: string | null): string {
  const canonical = normalizeCanonicalClassName(raw);
  if (!canonical) return 'Kelas -';
  return `Kelas ${canonical}`;
}

export function normalizeAttendanceDateStr(raw?: string | null): string {
  return String(raw || '').trim().slice(0, 10);
}

export function resolveAttendanceTargetSchoolId(rawSchoolId?: string | null): string {
  const cleaned = sanitizeSchoolId(rawSchoolId || getActiveSchoolId());
  if (cleaned === 'sch_20320123' || cleaned === '20320123') {
    return 'sch_20320262';
  }
  return cleaned;
}

export function buildAttendanceDocId(
  schoolId: string,
  date: string,
  classId: string,
  studentId: string
): string {
  const sId = resolveAttendanceTargetSchoolId(schoolId);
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
 * Bangun variasi penamaan kelas untuk query Firestore `in` (mis. "8A", "Kelas 8A", "8a", "kelas 8a")
 */
function buildClassQueryVariants(rawClass: string): string[] {
  const clean = String(rawClass || '').trim();
  const base = clean.replace(/^kelas\s+/i, '').replace(/^kls\s+/i, '').trim();
  if (!base) return [];
  const upper = base.toUpperCase();
  const lower = base.toLowerCase();
  const noSpaceUpper = upper.replace(/\s+/g, '');
  const noSpaceLower = lower.replace(/\s+/g, '');
  return Array.from(
    new Set([
      clean,
      base,
      upper,
      lower,
      noSpaceUpper,
      noSpaceLower,
      `Kelas ${upper}`,
      `Kelas ${base}`,
      `kelas ${lower}`,
      `Kelas ${noSpaceUpper}`,
    ].filter(Boolean))
  ).slice(0, 10);
}

function getStudentInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function normalizeStudentDocForAttendance(id: string, raw: Record<string, any>, schoolId: string): Student {
  const rawName = String(raw.name || raw.nama || raw.fullName || raw.namaLengkap || '').trim();
  const rawClass = String(raw.class || raw.kelas || raw.className || raw.rombel || '').trim();
  const canonicalCls = normalizeCanonicalClassName(rawClass);
  const formattedClass = canonicalCls
    ? `Kelas ${canonicalCls}`
    : rawClass
      ? /^kelas\s+/i.test(rawClass)
        ? rawClass.replace(/^kelas\s+/i, 'Kelas ')
        : `Kelas ${rawClass.toUpperCase()}`
      : 'Kelas -';
  const rawNisn = String(raw.nisn ?? '').trim();
  const rawNis = String(raw.nis ?? raw.studentNis ?? '').trim();
  const cleanNisn = rawNisn && rawNisn !== '-' ? rawNisn : (rawNis && rawNis !== '-' ? rawNis : '');
  const targetSid = resolveAttendanceTargetSchoolId(raw.schoolId || schoolId);

  return {
    ...(raw as any),
    id,
    schoolId: targetSid,
    name: rawName || 'Tanpa Nama',
    class: formattedClass,
    nisn: cleanNisn,
    nis: rawNis && rawNis !== '-' ? rawNis : cleanNisn,
    initials: raw.initials || getStudentInitials(rawName),
    gender: raw.gender === 'P' || String(raw.jenisKelamin || raw.jenis_kelamin || '').toUpperCase().startsWith('P') ? 'P' : 'L',
  } as Student;
}

const LEGACY_SUSUKAN_ID = 'sch_20320123';
const CANONICAL_SUSUKAN_ID = 'sch_20320262';
let _migratedSusukanStudentDocKeys = new Set<string>();

function isLegacySusukanStudentRaw(raw: Record<string, any>, sourceCol?: string): boolean {
  if (sourceCol === 'sub_legacy') return true;
  const rawSid = String(raw.schoolId || raw.sekolahId || '').trim().toLowerCase();
  const rawNpsn = String(raw.npsn || raw.schoolNpsn || '').replace(/[^0-9]/g, '').trim();
  return rawSid === LEGACY_SUSUKAN_ID || rawSid === '20320123' || rawNpsn === '20320123';
}

function isStudentMatchingTargetSchool(raw: Record<string, any>, targetSid: string, sourceCol?: string): boolean {
  if (sourceCol === 'sub_target') return true;
  if (targetSid === CANONICAL_SUSUKAN_ID && sourceCol === 'sub_legacy') return true;

  const rawSid = String(raw.schoolId || raw.sekolahId || '').trim();
  const rawNpsn = String(raw.npsn || raw.schoolNpsn || '').replace(/[^0-9]/g, '').trim();

  if (targetSid === CANONICAL_SUSUKAN_ID) {
    if (isLegacySusukanStudentRaw(raw, sourceCol)) return true;
    if (!rawSid && !rawNpsn) return true;
  }

  if (rawSid && resolveAttendanceTargetSchoolId(rawSid) === targetSid) return true;
  if (rawNpsn && resolveAttendanceTargetSchoolId(`sch_${rawNpsn}`) === targetSid) return true;
  return matchesSchoolOrLegacy(raw, targetSid);
}

async function migrateLegacySusukanStudentDocsInBackground(
  legacyEntries: Array<{ id: string; raw: Record<string, any>; sourceCol: 'root' | 'sub_legacy' | 'siswa' }>
): Promise<void> {
  const pending = legacyEntries.filter((entry) => !_migratedSusukanStudentDocKeys.has(`${entry.sourceCol}:${entry.id}`));
  if (pending.length === 0) return;

  pending.forEach((e) => _migratedSusukanStudentDocKeys.add(`${e.sourceCol}:${e.id}`));
  const nowIso = new Date().toISOString();

  try {
    for (let i = 0; i < pending.length; i += 150) {
      const chunk = pending.slice(i, i + 150);
      const batch = writeBatch(db);
      chunk.forEach((entry) => {
        const canonicalPayload: Record<string, any> = {
          ...entry.raw,
          id: entry.id,
          schoolId: CANONICAL_SUSUKAN_ID,
          sekolahId: CANONICAL_SUSUKAN_ID,
          npsn: '20320262',
          schoolNpsn: '20320262',
          schoolName: 'SMP Negeri 2 Susukan',
          namaSekolah: 'SMP Negeri 2 Susukan',
          migratedFromSchoolId: LEGACY_SUSUKAN_ID,
          isDeleted: false,
          updatedAt: nowIso,
        };
        batch.set(doc(db, 'students', entry.id), canonicalPayload, { merge: true });
        batch.set(doc(db, 'schools', CANONICAL_SUSUKAN_ID, 'students', entry.id), canonicalPayload, { merge: true });
        if (entry.sourceCol === 'sub_legacy') {
          batch.delete(doc(db, 'schools', LEGACY_SUSUKAN_ID, 'students', entry.id));
        }
      });
      await batch.commit();
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bk_students_migrated', { detail: { schoolId: CANONICAL_SUSUKAN_ID, count: pending.length } }));
    }
  } catch (err) {
    console.warn('[attendanceSync] Background migration sch_20320123 -> sch_20320262 gagal:', err);
    pending.forEach((e) => _migratedSusukanStudentDocKeys.delete(`${e.sourceCol}:${e.id}`));
  }
}

export interface FetchAttendanceStudentsResult {
  items: Student[];
  totalCount: number;
  hasMore: boolean;
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  schoolId: string;
}

/**
 * Ambil daftar siswa untuk halaman Absen secara akurat dari Firestore (`getDocs`, zero `onSnapshot`):
 * - Selalu memakai `getActiveSchoolId()` (tidak pernah query tanpa schoolId).
 * - Jika kelas dipilih (bukan `'ALL'` / `'Semua Kelas'`): ambil SEMUA siswa di kelas itu TANPA limit.
 * - Jika `'ALL'` / `'Semua Kelas'`: pagination 50 siswa per halaman, atau semua jika `loadAll: true`.
 * - Diurutkan nama ASC (`compareStudentNamesAZ`).
 */
export async function fetchAllStudentsForAttendance(params: {
  schoolId?: string;
  classFilter?: string;
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
  loadAll?: boolean;
}): Promise<FetchAttendanceStudentsResult> {
  const sid = resolveAttendanceTargetSchoolId(params.schoolId);
  if (!isValidSchoolId(sid)) {
    throw new Error('schoolId aktif belum valid. Muat ulang aplikasi atau periksa profil sekolah.');
  }

  const rawClass = String(params.classFilter || '').trim();
  const isAllClasses = !rawClass || rawClass.toUpperCase() === 'ALL' || rawClass.toLowerCase() === 'semua kelas';

  // Ambil snapshot terpadu seluruh siswa sekolah aktif (termasuk sch_20320123 jika sch_20320262 + auto-migrasi)
  const snapshot = await fetchAllSchoolStudentsSnapshot(sid);

  if (!isAllClasses) {
    const targetNorm = normalizeAttendanceClassKey(rawClass);
    const filtered = snapshot.students.filter((st) => normalizeAttendanceClassKey(st.class) === targetNorm);
    const sorted = [...filtered].sort(compareStudentNamesAZ);
    return {
      items: sorted,
      totalCount: sorted.length,
      hasMore: false,
      lastDoc: null,
      schoolId: sid,
    };
  }

  const pageSize = params.pageSize && params.pageSize > 0 ? params.pageSize : 50;
  const sorted = [...snapshot.students].sort(compareStudentNamesAZ);
  if (params.loadAll) {
    return {
      items: sorted,
      totalCount: sorted.length,
      hasMore: false,
      lastDoc: null,
      schoolId: sid,
    };
  }

  const startIdx = params.cursorDoc
    ? sorted.findIndex((s) => s.id === params.cursorDoc?.id) + 1
    : 0;
  const pageSlice = sorted.slice(Math.max(0, startIdx), Math.max(0, startIdx) + pageSize);
  return {
    items: pageSlice,
    totalCount: sorted.length,
    hasMore: Math.max(0, startIdx) + pageSlice.length < sorted.length,
    lastDoc: null,
    schoolId: sid,
  };
}

/**
 * Hitung jumlah siswa di kelas tertentu dari server (untuk mendeteksi jika X < Y).
 */
export async function fetchClassStudentCount(classFilter?: string, schoolIdInput?: string): Promise<number> {
  const sid = resolveAttendanceTargetSchoolId(schoolIdInput);
  if (!isValidSchoolId(sid)) return 0;
  const rawClass = String(classFilter || '').trim();
  const isAllClasses = !rawClass || rawClass.toUpperCase() === 'ALL' || rawClass.toLowerCase() === 'semua kelas';
  try {
    if (isAllClasses) {
      const cnt = await getCountFromServer(query(collection(db, 'students'), where('schoolId', '==', sid)));
      return cnt.data().count;
    }
    const variants = buildClassQueryVariants(rawClass);
    if (variants.length === 0) return 0;
    const cnt = await getCountFromServer(
      query(collection(db, 'students'), where('schoolId', '==', sid), where('class', 'in', variants))
    );
    return cnt.data().count;
  } catch {
    return 0;
  }
}

/**
 * Ambil SEMUA siswa sekolah aktif (`schoolIdInput` / `getActiveSchoolId()`) sekali via `getDocs`.
 * Untuk `sch_20320262`, otomatis ikut menampilkan & memigrasikan siswa `sch_20320123` (duplikat lama) tanpa duplikasi.
 */
export async function fetchAllSchoolStudentsSnapshot(schoolIdInput?: string): Promise<{
  students: Student[];
  totalStudents: number;
  schoolId: string;
}> {
  const sid = resolveAttendanceTargetSchoolId(schoolIdInput);
  if (!isValidSchoolId(sid)) {
    throw new Error('schoolId aktif belum valid. Muat ulang aplikasi atau periksa profil sekolah.');
  }
  await waitForAnonymousAuth(2500).catch(() => null);
  const deletedSet = new Set(getDeletedIds());

  interface CollectedEntry {
    id: string;
    student: Student;
    isCanonicalSource: boolean;
    completeness: number;
  }

  const collected: CollectedEntry[] = [];
  const legacyToMigrate: Array<{ id: string; raw: Record<string, any>; sourceCol: 'root' | 'sub_legacy' | 'siswa' }> = [];

  const scoreStudentCompleteness = (st: Student, raw: Record<string, any>, isCanonicalSource: boolean): number => {
    let score = isCanonicalSource ? 5 : 0;
    if (st.nisn && st.nisn !== '-') score += 3;
    if (st.class && st.class !== 'Kelas -') score += 2;
    Object.entries(raw || {}).forEach(([k, v]) => {
      if (['schoolId', 'sekolahId', 'npsn', 'schoolNpsn', 'schoolName', 'updatedAt'].includes(k)) return;
      if (v !== null && v !== undefined && String(v).trim() !== '' && String(v).trim() !== '-') {
        score += 1;
      }
    });
    return score;
  };

  const ingestDocs = (
    docs: Array<{ id: string; data: () => Record<string, any> }>,
    sourceCol: 'root' | 'sub_target' | 'sub_legacy' | 'siswa'
  ) => {
    docs.forEach((d) => {
      const data = d.data() || {};
      if (!d.id || data.isDeleted === true || deletedSet.has(String(d.id))) return;
      if (isDummyRecord({ id: d.id, ...data }, 'bk_students')) return;
      if (!isStudentMatchingTargetSchool(data, sid, sourceCol)) return;

      const isLegacy = sid === CANONICAL_SUSUKAN_ID && isLegacySusukanStudentRaw(data, sourceCol);
      if (isLegacy && (sourceCol === 'root' || sourceCol === 'sub_legacy' || sourceCol === 'siswa')) {
        legacyToMigrate.push({ id: d.id, raw: data, sourceCol });
      }

      const st = normalizeStudentDocForAttendance(d.id, data, sid);
      const canonicalCls = normalizeCanonicalClassName(st.class);
      if (canonicalCls) st.class = canonicalCls;

      collected.push({
        id: d.id,
        student: st,
        isCanonicalSource: !isLegacy && (sourceCol === 'root' || sourceCol === 'sub_target'),
        completeness: scoreStudentCompleteness(st, data, !isLegacy),
      });
    });
  };

  // Query paralel: root `students` + subcollection `schools/{sid}/students` + variasi `schoolId`/`npsn`/`siswa` + duplikat lama `sch_20320123` (bila Susukan)
  const rawNpsn = sid.replace(/^sch_/i, '').trim();
  const queries: Promise<void>[] = [
    getDocs(query(collection(db, 'students'), where('schoolId', '==', sid)))
      .then((snap) => ingestDocs(snap.docs, 'root'))
      .catch(() => {}),
    getDocs(collection(db, 'schools', sid, 'students'))
      .then((snap) => ingestDocs(snap.docs, 'sub_target'))
      .catch(() => {}),
    getDocs(query(collection(db, 'siswa'), where('schoolId', '==', sid)))
      .then((snap) => ingestDocs(snap.docs, 'siswa'))
      .catch(() => {}),
  ];

  if (rawNpsn && rawNpsn !== sid) {
    queries.push(
      getDocs(query(collection(db, 'students'), where('schoolId', '==', rawNpsn)))
        .then((snap) => ingestDocs(snap.docs, 'root'))
        .catch(() => {}),
      getDocs(query(collection(db, 'students'), where('npsn', '==', rawNpsn)))
        .then((snap) => ingestDocs(snap.docs, 'root'))
        .catch(() => {}),
      getDocs(query(collection(db, 'students'), where('schoolNpsn', '==', rawNpsn)))
        .then((snap) => ingestDocs(snap.docs, 'root'))
        .catch(() => {})
    );
  }

  if (sid === CANONICAL_SUSUKAN_ID) {
    queries.push(
      getDocs(query(collection(db, 'students'), where('schoolId', 'in', [LEGACY_SUSUKAN_ID, '20320123'])))
        .then((snap) => ingestDocs(snap.docs, 'root'))
        .catch(() => {}),
      getDocs(collection(db, 'schools', LEGACY_SUSUKAN_ID, 'students'))
        .then((snap) => ingestDocs(snap.docs, 'sub_legacy'))
        .catch(() => {}),
      getDocs(query(collection(db, 'students'), where('npsn', 'in', ['20320262', '20320123'])))
        .then((snap) => ingestDocs(snap.docs, 'root'))
        .catch(() => {}),
      getDocs(query(collection(db, 'students'), where('schoolNpsn', 'in', ['20320262', '20320123'])))
        .then((snap) => ingestDocs(snap.docs, 'root'))
        .catch(() => {}),
      getDocs(query(collection(db, 'students'), where('sekolahId', 'in', [CANONICAL_SUSUKAN_ID, LEGACY_SUSUKAN_ID])))
        .then((snap) => ingestDocs(snap.docs, 'root'))
        .catch(() => {})
    );
  }

  await Promise.all(queries);

  // Fallback luas jika query bertarget masih kosong (mis. field `schoolId` belum tertulis di doc lama / koleksi `siswa`)
  if (collected.length === 0) {
    const [allStudentsSnap, allSiswaSnap] = await Promise.all([
      getDocs(collection(db, 'students')).catch(() => null),
      getDocs(collection(db, 'siswa')).catch(() => null),
    ]);
    if (allStudentsSnap) ingestDocs(allStudentsSnap.docs, 'root');
    if (allSiswaSnap) ingestDocs(allSiswaSnap.docs, 'siswa');
  }

  // Deduplikasi pintar berdasarkan id, nisn, dan nama+kelas agar tidak dobel antara sch_20320123 & sch_20320262
  const sortedEntries = [...collected].sort((a, b) => b.completeness - a.completeness);
  const byUniqueId = new Map<string, Student>();
  const seenKeyToId = new Map<string, string>();

  sortedEntries.forEach((entry) => {
    const st = entry.student;
    const cleanNisn = String(st.nisn || '').trim().replace(/^'+/, '');
    const validNisnKey = cleanNisn && cleanNisn !== '-' && cleanNisn.length >= 4 ? `nisn:${cleanNisn}` : '';
    const normName = String(st.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const normCls = normalizeAttendanceClassKey(st.class);
    const nameClsKey = normName && normName !== 'tanpa nama' ? `nc:${normName}::${normCls}` : '';

    const existingId =
      (byUniqueId.has(st.id) ? st.id : '') ||
      (validNisnKey && seenKeyToId.get(validNisnKey)) ||
      (nameClsKey && seenKeyToId.get(nameClsKey)) ||
      '';

    if (existingId) {
      // Lengkapi field yang masih kosong pada record yang dipertahankan
      const current = byUniqueId.get(existingId);
      if (current) {
        byUniqueId.set(existingId, {
          ...st,
          ...current,
          nisn: current.nisn || st.nisn,
          nis: current.nis || st.nis,
          class: current.class && current.class !== 'Kelas -' ? current.class : st.class,
          schoolId: sid,
        });
      }
      return;
    }

    byUniqueId.set(st.id, { ...st, schoolId: sid });
    if (validNisnKey) seenKeyToId.set(validNisnKey, st.id);
    if (nameClsKey) seenKeyToId.set(nameClsKey, st.id);
  });

  // Migrasikan siswa sch_20320123 -> sch_20320262 di latar belakang tanpa memblokir tampilan
  if (sid === CANONICAL_SUSUKAN_ID && legacyToMigrate.length > 0) {
    void migrateLegacySusukanStudentDocsInBackground(legacyToMigrate);
  }

  const list = Array.from(byUniqueId.values()).sort(compareStudentNamesAZ);
  return {
    students: list,
    totalStudents: list.length,
    schoolId: sid,
  };
}

/**
 * Ambil daftar kelas unik yang tersedia di sekolah aktif,
 * ternormalisasi ke format pendek tanpa duplikat (`7A`, `7B`, ..., `9G`).
 */
export async function fetchAvailableClassesForAttendance(schoolIdInput?: string): Promise<{ classes: string[]; totalStudents: number }> {
  try {
    const res = await fetchAllSchoolStudentsSnapshot(schoolIdInput);
    const classSet = new Set<string>();
    res.students.forEach((st) => {
      const label = normalizeCanonicalClassName(st.class);
      if (!label) return;
      if (!/^(10|11|12|X|XI|XII)/i.test(label)) {
        classSet.add(label);
      }
    });
    return {
      classes: Array.from(classSet).sort(compareClassNames),
      totalStudents: res.totalStudents,
    };
  } catch {
    return { classes: [], totalStudents: 0 };
  }
}

/**
 * Fetch once (`getDocs`) & subscribe to local refresh events
 * (Zero Firestore onSnapshot listener — hemat reads & bebas internal assertion error).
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
  const resolvedSchoolId = resolveAttendanceTargetSchoolId(schoolId);
  if (!isValidSchoolId(resolvedSchoolId)) return [];
  await waitForAnonymousAuth(2000).catch(() => null);
  try {
    const snaps = await Promise.allSettled([
      getDocs(query(collection(db, 'attendances'), where('schoolId', '==', resolvedSchoolId))),
      ...(resolvedSchoolId === CANONICAL_SUSUKAN_ID
        ? [getDocs(query(collection(db, 'attendances'), where('schoolId', '==', LEGACY_SUSUKAN_ID)))]
        : []),
    ]);
    const byId = new Map<string, AttendanceDoc>();
    snaps.forEach((res) => {
      if (res.status !== 'fulfilled') return;
      res.value.docs.forEach((d) => {
        const mapped = mapSnapshotDoc(d.id, d.data() || {});
        if (!mapped.isDeleted && mapped.date && mapped.studentId) {
          byId.set(d.id, { ...mapped, schoolId: resolvedSchoolId });
        }
      });
    });
    return Array.from(byId.values());
  } catch {
    const snap = await getDocs(collection(db, 'attendances'));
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
  nisn?: string;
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

  const sId = resolveAttendanceTargetSchoolId(input.schoolId);
  if (!isValidSchoolId(sId)) {
    throw new Error('schoolId aktif belum valid.');
  }
  const dateStr = normalizeAttendanceDateStr(input.date);
  const classIdClean = String(input.classId || '').trim();
  const docId = buildAttendanceDocId(sId, dateStr, classIdClean, input.studentId);
  const nowIso = new Date().toISOString();
  const cleanInputBy = String(input.inputByName || input.inputBy || 'Guru').trim();
  const cleanNisn = String(input.nisn || input.nis || '').trim();

  const docPayload: AttendanceDoc & { nisn: string; kelas: string } = {
    id: docId,
    schoolId: sId,
    date: dateStr,
    classId: classIdClean,
    className: classIdClean,
    kelas: classIdClean,
    studentId: String(input.studentId).trim(),
    studentName: String(input.studentName).trim(),
    nisn: cleanNisn,
    nis: cleanNisn,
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

  const sId = resolveAttendanceTargetSchoolId(params.schoolId);
  if (!isValidSchoolId(sId)) {
    throw new Error('schoolId aktif belum valid.');
  }
  const dateStr = normalizeAttendanceDateStr(params.date);
  const defaultClassClean = String(params.classId || '').trim();
  const nowIso = new Date().toISOString();
  const inputByClean = String(params.inputByName || params.inputBy || 'Guru BK').trim();
  const inputByRoleClean = String(params.inputByRole || 'Guru BK').trim();
  const inputByEmailClean = params.inputByEmail ? String(params.inputByEmail).trim() : '';
  const inputByTeacherIdClean = params.inputByTeacherId ? String(params.inputByTeacherId).trim() : '';

  const docs: Array<AttendanceDoc & { nisn: string; kelas: string }> = params.records.map((rec) => {
    const recClassClean = String((rec as any).class || (rec as any).kelas || (rec as any).className || defaultClassClean).trim();
    const docId = buildAttendanceDocId(sId, dateStr, recClassClean, rec.studentId);
    const cleanNisn = String((rec as any).nisn || rec.nis || '').trim();
    return {
      id: docId,
      schoolId: sId,
      date: dateStr,
      classId: recClassClean,
      className: recClassClean,
      kelas: recClassClean,
      studentId: String(rec.studentId).trim(),
      studentName: String(rec.studentName).trim(),
      nisn: cleanNisn,
      nis: cleanNisn,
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
