import { 
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  writeBatch,
  getDocs,
  getDoc,
  runTransaction,
  enableNetwork,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  updateDoc,
  serverTimestamp,
  getDocFromCache,
  getCountFromServer,
  DocumentData,
  DocumentReference,
  DocumentSnapshot,
  QueryDocumentSnapshot
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { signInAnonymously } from 'firebase/auth';
import { app, db, auth, firebaseConfig, testConnection, FIRESTORE_DATABASE_ID, waitForAnonymousAuth } from '../firebase';
import {
  hashPassword,
  normalizeUsername,
  usernameToSyntheticEmail,
  verifyPasswordAgainstRecord
} from './passwordAuth';
import { getDeletedIds, registerDeletedId, unregisterDeletedId } from './deletionTracker';
import { isDummyRecord } from './purgeDummyData';
import { showToast } from './toast';
import { isValidDeleteId } from './safeDelete';
import { 
  getActiveSchoolId, 
  setActiveSchoolId,
  clearRuntimeActiveSchoolId,
  isValidSchoolId,
  CANONICAL_SCHOOL_ID,
  CANONICAL_NPSN,
  CANONICAL_SCHOOL_NAME,
  getSchoolConfig, 
  saveSchoolConfig,
  switchSchoolWorkspace as switchSchoolWorkspaceConfig,
  registerSchoolConfigWithoutActivating,
  getRegisteredSchools, 
  saveRegisteredSchools, 
  SchoolConfig,
  DEFAULT_SCHOOL_CONFIG,
  loadSchoolData,
  saveSchoolData,
  sanitizeSchoolId,
  deriveSchoolIdFromNpsn,
  resolveImmutableSchoolId,
  matchesSchoolOrLegacy,
  isLegacyUnassignedRecord,
  belongsToOtherSchool,
  extractRecordSchoolId,
  deriveSchoolCode,
  isBlockedTestSchool,
  isDeprecatedSusukanEntry,
  normalizeSchoolNameKey,
  DEPRECATED_SUSUKAN_NPSNS,
  removeSchoolFromLocalStorage,
  recordSchoolLoginHistory,
  getPreviousSchoolEntry,
  getSchoolLoginHistory,
  enforceCanonicalSchoolCacheRepair
} from './schoolConfig';
import { Counselor, HapusLogEntry, SchoolRequestDoc } from '../types';
import { initialStudents } from '../data/mockData';
import { isSuperAdmin, isSuperAdminIdentity } from './superAdminConfig';

export { db, auth, testConnection };
export { loadSchoolData, saveSchoolData, getActiveSchoolId, getSchoolConfig };
export { fixMissingSchoolId, runMultiSchoolMigrationOnce, ensureSchoolDocumentExists, stampDocumentSchoolInfo } from './multiSchoolMigration';
export type { FixMissingSchoolIdResult, CollectionMigrationStat } from './multiSchoolMigration';

let currentAuthCounselorProfile: Counselor | null = null;
let authRegistrationInProgress = false;

/**
 * Helper internal untuk memastikan schoolId query tidak pernah kosong/null.
 * Jika caller mengirim string kosong/null eksplisit, mengembalikan '' agar query dibatalkan (loading state).
 */
function resolveQuerySchoolId(schoolIdInput?: string | null): string {
  if (schoolIdInput !== undefined) {
    if (!isValidSchoolId(schoolIdInput)) return '';
    return sanitizeSchoolId(schoolIdInput);
  }
  const active = getActiveSchoolId();
  return isValidSchoolId(active) ? sanitizeSchoolId(active) : '';
}

/**
 * Ekspansi varian nama rombel agar query Firestore (`in`) cocok baik untuk format "8A" maupun "Kelas 8A".
 */
function expandClassFilterVariants(classes: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (val: string) => {
    const clean = String(val || '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };
  for (const raw of classes) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    add(trimmed);
    const bare = trimmed.replace(/^kelas\s+/i, '').trim();
    if (bare) {
      add(bare);
      add(`Kelas ${bare}`);
    }
  }
  return out.slice(0, 30);
}

/**
 * Gets the current authenticated user's deterministic schoolId from single source (getActiveSchoolId / users/{uid}).
 * If users/{uid} exists without schoolId, writes CANONICAL_SCHOOL_ID ('sch_20320262') immediately.
 */
export async function getCurrentUserSchoolId(): Promise<string> {
  try {
    if (auth.currentUser && !auth.currentUser.isAnonymous) {
      const tokenResult = await auth.currentUser.getIdTokenResult();
      if (tokenResult?.claims?.schoolId && isValidSchoolId(String(tokenResult.claims.schoolId))) {
        const sid = resolveImmutableSchoolId({ schoolId: String(tokenResult.claims.schoolId) });
        setActiveSchoolId(sid);
        return sid;
      }
      const userSnap = await getDoc(doc(db, 'users', auth.currentUser.uid));
      if (userSnap.exists()) {
        const ud = userSnap.data() as any;
        if (isValidSchoolId(ud?.schoolId) || isValidSchoolId(ud?.schoolNpsn) || isValidSchoolId(ud?.npsn)) {
          const sid = resolveImmutableSchoolId({
            schoolId: ud.schoolId,
            npsn: ud.npsn,
            schoolNpsn: ud.schoolNpsn,
            schoolName: ud.schoolName || ud.namaSekolah,
          });
          setActiveSchoolId(sid);
          return sid;
        }
        // Auto-repair users/{uid} yang kosong di Firestore
        await ensureUserDocSchoolFields({
          uid: auth.currentUser.uid,
          email: auth.currentUser.email,
          displayName: auth.currentUser.displayName,
        }).catch(() => {});
        return getActiveSchoolId();
      }
    }
  } catch (err) {
    console.warn('[FirestoreSync] Error reading schoolId from auth:', err);
  }
  return getActiveSchoolId();
}

export function setAuthRegistrationInProgress(inProgress: boolean): void {
  authRegistrationInProgress = inProgress;
}

export function isAuthRegistrationInProgress(): boolean {
  return authRegistrationInProgress;
}

export function setCurrentAuthCounselorProfile(counselor: Counselor | null): void {
  currentAuthCounselorProfile = counselor;
  if (counselor && (isValidSchoolId(counselor.schoolId) || isValidSchoolId(counselor.schoolNpsn))) {
    setActiveSchoolId(
      resolveImmutableSchoolId({
        schoolId: counselor.schoolId,
        schoolNpsn: counselor.schoolNpsn,
        schoolName: counselor.schoolName,
      })
    );
  }
}

export function getCurrentAuthCounselorProfile(): Counselor | null {
  return currentAuthCounselorProfile;
}

export function getCurrentUserSchoolIdSync(): string {
  return getActiveSchoolId();
}

// Mapping between internal cache keys and EXISTING Firestore Collection names (never create siswa/pelanggaran/layanan/agenda)
export const SYNC_MAP: Record<string, string> = {
  'bk_students': 'students',
  'bk_violations': 'violations',
  'bk_cases': 'violations',
  'bk_services': 'services',
  'bk_counseling': 'services',
  'bk_daily_journals': 'daily_journals',
  'bk_home_visits': 'home_visits',
  'bk_parent_summons': 'parent_summons',
  'bk_attendance_history': 'attendance_history',
  'bk_student_achievements': 'achievements',
  'bk_achievements': 'achievements',
  'bk_surat_perjanjian_list': 'surat_perjanjian_list',
  'bk_kontrak_perilaku_list': 'kontrak_perilaku_list',
  'bk_jurnal_pembinaan_disiplin_list': 'jurnal_pembinaan_disiplin_list',
  'bk_komitmen_rtl_list': 'komitmen_rtl_list',
  'bk_logs': 'activity_logs',
  'bk_counselors': 'counselors',
  'bk_users': 'counselors',
  'bk_teaching_schedule': 'teaching_schedule',
  'bk_class_teaching_progress': 'class_teaching_progress',
  'bk_sticky_notes': 'sticky_notes',
  'bk_parent_summon_templates': 'parent_summon_templates',
  'bk_walikelas_config': 'walikelas_config',
  'bk_akpd_class_sessions': 'akpd_class_sessions',
  'bk_violation_rules': 'violation_rules',
  'bk_program_evaluations': 'program_evaluations',
  'bk_service_evaluations': 'service_evaluations'
};

/**
 * Always resolves strictly to EXISTING Firestore root collections:
 * students, violations, services, counselors, daily_journals, etc.
 * Never creates or writes new collections (siswa, pelanggaran, restitusi, layanan, agenda).
 */
export function getCanonicalRootCollections(colName: string): string[] {
  switch (colName) {
    case 'students':
    case 'siswa':
      return ['students'];
    case 'violations':
    case 'cases':
    case 'pelanggaran':
    case 'restitusi':
      return ['violations'];
    case 'services':
    case 'counseling':
    case 'layanan':
    case 'layanan_bk':
    case 'catatan_layanan':
      return ['services'];
    case 'counselors':
      return ['counselors'];
    case 'users':
      return ['users'];
    case 'agenda':
      return ['daily_journals'];
    default:
      return [colName];
  }
}

/**
 * Resolves ALL legacy & Excel-import Firestore root collection aliases for READ queries only.
 * Never alters canonical write paths.
 */
export function getReadRootCollections(colName: string): string[] {
  switch (colName) {
    case 'students':
    case 'siswa':
      return ['students', 'siswa'];
    case 'services':
    case 'counseling':
    case 'layanan':
    case 'layanan_bk':
    case 'catatan_layanan':
      return ['services', 'counseling', 'layanan_bk', 'catatan_layanan', 'layanan'];
    case 'violations':
    case 'cases':
    case 'pelanggaran':
    case 'restitusi':
      return ['violations', 'cases'];
    case 'service_evaluations':
    case 'evaluations':
    case 'evaluasi_layanan':
      return ['service_evaluations', 'evaluations', 'evaluasi_layanan'];
    case 'daily_journals':
    case 'journals':
    case 'jurnal_kegiatan':
    case 'agenda':
      return ['daily_journals', 'journals', 'jurnal_kegiatan'];
    case 'attendance_history':
    case 'attendances':
      return ['attendance_history', 'attendances'];
    case 'komitmen_rtl_list':
    case 'follow_ups':
    case 'tindak_lanjut':
      return ['komitmen_rtl_list', 'follow_ups', 'tindak_lanjut'];
    case 'walikelas_config':
    case 'classes':
    case 'rombel':
      return ['walikelas_config', 'classes', 'rombel'];
    default:
      return [colName];
  }
}

/**
 * Normalizes Excel-imported / legacy fields in memory ONLY when reading from Firestore,
 * without ever mutating the source document in Firestore.
 */
function normalizeRecordOnRead(colName: string, rawItem: any): any {
  if (!rawItem || typeof rawItem !== 'object') return rawItem;
  const normalizedItem: any = { ...rawItem };

  if (colName === 'students') {
    const resolvedName = String(normalizedItem.name || normalizedItem.nama || '').trim();
    const resolvedClass = String(normalizedItem.class || normalizedItem.kelas || normalizedItem.className || normalizedItem.rombel || '').trim();
    const rawJk = String(normalizedItem.gender || normalizedItem.jenis_kelamin || '').trim().toUpperCase();
    const resolvedGender: 'L' | 'P' | '' =
      rawJk === 'P' || rawJk.startsWith('PEREMPUAN') ? 'P'
      : rawJk === 'L' || rawJk.startsWith('LAKI') ? 'L'
      : '';
    const initials =
      normalizedItem.initials ||
      (resolvedName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w: string) => w[0])
        .join('')
        .toUpperCase() || 'S');
    const rawNisn = String(normalizedItem.nisn || normalizedItem.nis || '').trim();
    const resolvedNisn = rawNisn === '-' ? '' : rawNisn;
    const rawBackupNis = String(normalizedItem.nis || resolvedNisn).trim();
    return {
      ...normalizedItem,
      name: resolvedName,
      class: resolvedClass,
      nisn: resolvedNisn,
      nis: rawBackupNis === '-' ? resolvedNisn : rawBackupNis,
      gender: resolvedGender,
      jenis_kelamin: String(normalizedItem.jenis_kelamin ?? resolvedGender),
      violationPoints: Number(normalizedItem.violationPoints) || 0,
      bkServicesCount: Number(normalizedItem.bkServicesCount) || 0,
      initials,
    };
  }

  if (colName === 'services') {
    const resolvedDate = String(
      normalizedItem.date ||
      normalizedItem.tanggalLayanan ||
      normalizedItem.tanggal ||
      normalizedItem.tgl ||
      normalizedItem.createdAt ||
      ''
    ).slice(0, 10);
    const resolvedServiceType = String(
      normalizedItem.serviceType ||
      normalizedItem.jenisLayanan ||
      normalizedItem.jenis ||
      normalizedItem.kategori ||
      'Konseling Individu'
    ).trim();
    const resolvedProblem = String(
      normalizedItem.problem ||
      normalizedItem.topik ||
      normalizedItem.permasalahan ||
      normalizedItem.isiCatatan ||
      normalizedItem.catatan ||
      normalizedItem.uraian ||
      normalizedItem.description ||
      ''
    ).trim();
    const resolvedDesc = String(
      normalizedItem.description ||
      normalizedItem.uraian ||
      normalizedItem.isiCatatan ||
      normalizedItem.catatan ||
      normalizedItem.notes ||
      normalizedItem.keterangan ||
      normalizedItem.problem ||
      ''
    ).trim();
    const resolvedCounselor = String(
      normalizedItem.counselorName ||
      normalizedItem.guruBk ||
      normalizedItem.namaGuru ||
      normalizedItem.konselor ||
      ''
    ).trim();
    const resolvedStudentId = String(normalizedItem.studentId || normalizedItem.siswaId || '').trim();
    const resolvedStudentName = String(normalizedItem.studentName || normalizedItem.namaSiswa || normalizedItem.nama || '').trim();
    const resolvedStudentClass = String(
      normalizedItem.studentClass ||
      normalizedItem.kelas ||
      normalizedItem.className ||
      normalizedItem.class ||
      normalizedItem.rombel ||
      ''
    ).trim();
    const firstStuNisn = Array.isArray(normalizedItem.students) && normalizedItem.students.length > 0
      ? String(normalizedItem.students[0]?.nisn || normalizedItem.students[0]?.nis || '').trim()
      : '';
    const rawTopNisn = String(
      normalizedItem.nisn ||
      normalizedItem.nis ||
      normalizedItem.studentNis ||
      (firstStuNisn === '-' ? '' : firstStuNisn) ||
      ''
    ).trim();
    const resolvedNisn = rawTopNisn === '-' ? '' : rawTopNisn;
    const resolvedBackupNis = String(normalizedItem.nis || resolvedNisn).trim();

    let resolvedStudents = Array.isArray(normalizedItem.students)
      ? normalizedItem.students.map((st: any) => {
          const stNisn = String(st?.nisn || st?.nis || resolvedNisn || '').trim();
          const cleanStNisn = stNisn === '-' ? '' : stNisn;
          return {
            ...st,
            nisn: cleanStNisn,
            nis: String(st?.nis || cleanStNisn || '').trim(),
          };
        })
      : [];
    if (resolvedStudents.length === 0 && (resolvedStudentName || resolvedStudentId || resolvedNisn)) {
      resolvedStudents = [
        {
          id: resolvedStudentId || resolvedNisn || `stu_${String(normalizedItem.id || '')}`,
          name: resolvedStudentName || (resolvedNisn ? `Siswa (${resolvedNisn})` : 'Siswa'),
          class: resolvedStudentClass,
          nisn: resolvedNisn,
          nis: resolvedBackupNis === '-' ? resolvedNisn : resolvedBackupNis,
        }
      ];
    }

    return {
      ...normalizedItem,
      date: resolvedDate || normalizedItem.date || '',
      serviceType: resolvedServiceType,
      problem: resolvedProblem,
      description: resolvedDesc,
      counselorName: resolvedCounselor || normalizedItem.counselorName || '',
      studentId: resolvedStudentId || normalizedItem.studentId,
      studentName: resolvedStudentName || normalizedItem.studentName,
      studentClass: resolvedStudentClass || normalizedItem.studentClass,
      nisn: resolvedNisn || normalizedItem.nisn || '',
      nis: (resolvedBackupNis === '-' ? resolvedNisn : resolvedBackupNis) || normalizedItem.nis || '',
      students: resolvedStudents,
    };
  }

  if (colName === 'violations' && normalizedItem.migratedAt === undefined) {
    normalizedItem.migratedAt = null;
  }

  if (
    colName === 'violations' ||
    colName === 'home_visits' ||
    colName === 'parent_summons' ||
    colName === 'achievements'
  ) {
    const recNisn = String(normalizedItem.nisn || normalizedItem.studentNisn || normalizedItem.nis || normalizedItem.studentNis || '').trim();
    if (recNisn && recNisn !== '-') {
      normalizedItem.nisn = recNisn;
      if (!normalizedItem.nis) normalizedItem.nis = recNisn;
      if (!normalizedItem.studentNisn) normalizedItem.studentNisn = recNisn;
    }
  }

  return normalizedItem;
}

export type FirestoreOperationType = 'create' | 'update' | 'delete' | 'list' | 'get' | 'write';

export interface FirestoreErrorInfo {
  error: string;
  operationType: FirestoreOperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    isAnonymous: boolean | undefined;
  };
}

export function isOfflineFirestoreError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || err || '').toLowerCase();
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('network request failed') ||
    msg.includes('failed to get document because the client is offline')
  );
}

export function isTargetAlreadyExistsError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    code === 'already-exists' ||
    msg.includes('target id already exists') ||
    msg.includes('[already-exists]')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: FirestoreOperationType,
  path: string | null
): string {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const errCode = (error as any)?.code ? `[${(error as any).code}] ` : '';
  const errInfo: FirestoreErrorInfo = {
    error: `${errCode}${rawMessage}`,
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      isAnonymous: auth.currentUser?.isAnonymous,
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  return `${errCode}${rawMessage}`;
}

let inFlightEnableNetwork: Promise<void> | null = null;
let hasEnabledNetworkOnce = false;

async function ensureFirestoreNetworkOnline(force = false): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (!force) return;
  if (inFlightEnableNetwork) return inFlightEnableNetwork;
  inFlightEnableNetwork = enableNetwork(db)
    .then(() => {
      hasEnabledNetworkOnce = true;
    })
    .catch(() => {})
    .finally(() => {
      inFlightEnableNetwork = null;
    });
  return inFlightEnableNetwork;
}

async function getDocResilient(
  docRef: DocumentReference<DocumentData>
): Promise<DocumentSnapshot<DocumentData> | null> {
  try {
    await ensureFirestoreNetworkOnline();
    return await getDoc(docRef);
  } catch (err: any) {
    if (isOfflineFirestoreError(err)) {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        try {
          await ensureFirestoreNetworkOnline(true);
          await new Promise((resolve) => setTimeout(resolve, 350));
          return await getDoc(docRef);
        } catch (retryErr: any) {
          if (!isOfflineFirestoreError(retryErr)) {
            throw retryErr;
          }
        }
      }
      try {
        return await getDocFromCache(docRef);
      } catch {
        return null;
      }
    }
    throw err;
  }
}

/**
 * Deduplicates and purges dummy items from a collection before sorting or persisting.
 */
export function deduplicateCollectionItems(key: string, items: any[], schoolId?: string): any[] {
  if (!Array.isArray(items) || items.length === 0) return items;
  const _currentSchoolId = sanitizeSchoolId(schoolId || getActiveSchoolId());
  void _currentSchoolId;

  if (key === 'bk_students') {
    const seenIds = new Set<string>();
    const seenNis = new Map<string, string>();
    const resultMap = new Map<string, any>();

    for (const item of items) {
      if (!item || !isValidDeleteId(item.id)) continue;
      const itemId = String(item.id).trim();
      if (item.isDeleted === true) continue;
      if (isDummyRecord(item, 'bk_students')) continue;

      if (seenIds.has(itemId)) {
        const existing = resultMap.get(itemId);
        if (existing) {
          resultMap.set(itemId, {
            ...existing,
            ...item,
            violationPoints: Math.max(existing.violationPoints || 0, item.violationPoints || 0),
            bkServicesCount: Math.max(existing.bkServicesCount || 0, item.bkServicesCount || 0),
            achievementPoints: Math.max(existing.achievementPoints || 0, item.achievementPoints || 0),
          });
        }
        continue;
      }

      const nis = String(item.nisn || item.nis || '').trim();
      const matchedByNis = nis ? seenNis.get(nis) : undefined;
      const isCurrentLegacy = /^s\d+$/.test(itemId);
      const isMatchedLegacy = matchedByNis ? /^s\d+$/.test(matchedByNis) : false;

      // Hanya gabungkan dua ID berbeda bila salah satunya adalah format legacy s1..s194 dengan NIS sama
      if (matchedByNis && matchedByNis !== itemId && (isCurrentLegacy || isMatchedLegacy)) {
        if (isCurrentLegacy && !isMatchedLegacy) {
          const existing = resultMap.get(matchedByNis);
          resultMap.delete(matchedByNis);
          seenIds.delete(matchedByNis);
          resultMap.set(itemId, {
            ...item,
            violationPoints: Math.max(item.violationPoints || 0, existing?.violationPoints || 0),
            bkServicesCount: Math.max(item.bkServicesCount || 0, existing?.bkServicesCount || 0),
            achievementPoints: Math.max(item.achievementPoints || 0, existing?.achievementPoints || 0),
          });
          seenIds.add(itemId);
          seenNis.set(nis, itemId);
        } else {
          const existing = resultMap.get(matchedByNis);
          if (existing) {
            existing.violationPoints = Math.max(existing.violationPoints || 0, item.violationPoints || 0);
            existing.bkServicesCount = Math.max(existing.bkServicesCount || 0, item.bkServicesCount || 0);
            existing.achievementPoints = Math.max(existing.achievementPoints || 0, item.achievementPoints || 0);
          }
        }
        continue;
      }

      seenIds.add(itemId);
      resultMap.set(itemId, item);
      if (nis && !seenNis.has(nis)) seenNis.set(nis, itemId);
    }
    return Array.from(resultMap.values());
  }

  if (key === 'bk_violations' || key === 'bk_cases') {
    const seenIds = new Set<string>();
    const result: any[] = [];
    for (const item of items) {
      if (!item || !isValidDeleteId(item.id)) continue;
      if (item.isDeleted === true) continue;
      if (isDummyRecord(item, 'bk_violations')) continue;
      const itemId = String(item.id).trim();
      if (seenIds.has(itemId)) continue;
      seenIds.add(itemId);
      result.push(item);
    }
    return result;
  }

  if (key === 'bk_services' || key === 'bk_counseling') {
    const seenIds = new Set<string>();
    const result: any[] = [];
    for (const item of items) {
      if (!item || !isValidDeleteId(item.id)) continue;
      if (item.isDeleted === true) continue;
      if (isDummyRecord(item, 'bk_services')) continue;
      const itemId = String(item.id).trim();
      if (seenIds.has(itemId)) continue;
      seenIds.add(itemId);
      result.push(item);
    }
    return result;
  }

  return items;
}

/**
 * Deterministically sorts collection records across devices
 */
export function sortCollectionData(key: string, items: any[], schoolId?: string): any[] {
  if (!Array.isArray(items) || items.length === 0) return items;
  const cleanItems = deduplicateCollectionItems(key, items, schoolId);
  if (cleanItems.length <= 1) return cleanItems;

  return [...cleanItems].sort((a, b) => {
    switch (key) {
      case 'bk_students': {
        const classComp = String(a.class || '').localeCompare(String(b.class || ''));
        if (classComp !== 0) return classComp;
        return String(a.name || '').localeCompare(String(b.name || ''));
      }
      case 'bk_violations': {
        const dateV = String(b.date || '').localeCompare(String(a.date || ''));
        if (dateV !== 0) return dateV;
        const timeV = String(b.time || '').localeCompare(String(a.time || ''));
        if (timeV !== 0) return timeV;
        return String(b.id || '').localeCompare(String(a.id || ''));
      }
      case 'bk_services': {
        const dateS = String(b.date || '').localeCompare(String(a.date || ''));
        if (dateS !== 0) return dateS;
        const timeS = String(b.startTime || '').localeCompare(String(a.startTime || ''));
        if (timeS !== 0) return timeS;
        return String(b.id || '').localeCompare(String(a.id || ''));
      }
      case 'bk_logs': {
        const timeLogA = new Date(a.timestamp || 0).getTime();
        const timeLogB = new Date(b.timestamp || 0).getTime();
        return timeLogB - timeLogA;
      }
      case 'bk_attendance_history': {
        return String(b.date || '').localeCompare(String(a.date || ''));
      }
      case 'bk_daily_journals': {
        const dateJ = String(b.date || '').localeCompare(String(a.date || ''));
        if (dateJ !== 0) return dateJ;
        return String(b.startTime || '').localeCompare(String(a.startTime || ''));
      }
      case 'bk_home_visits': {
        return String(b.visitDate || b.date || '').localeCompare(String(a.visitDate || a.date || ''));
      }
      case 'bk_parent_summons': {
        return String(b.summonDate || b.date || '').localeCompare(String(a.summonDate || a.date || ''));
      }
      case 'bk_achievements':
      case 'bk_student_achievements': {
        return String(b.date || '').localeCompare(String(a.date || ''));
      }
      case 'bk_counselors': {
        return String(a.name || '').localeCompare(String(b.name || ''));
      }
      case 'bk_program_evaluations':
      case 'bk_service_evaluations': {
        const dateE = String(b.tanggal || '').localeCompare(String(a.tanggal || ''));
        if (dateE !== 0) return dateE;
        return String(b.createdAt || b.id || '').localeCompare(String(a.createdAt || a.id || ''));
      }
      default:
        return String(b.id || '').localeCompare(String(a.id || ''));
    }
  });
}

let isSyncingActive = false;
export let isQuotaExceeded = false;
const unsubscribes: (() => void)[] = [];
const activeListenerMap = new Map<string, () => void>();
let syncGeneration = 0;
let activeInitPromise: Promise<void> | null = null;
let activeReconnectPromise: Promise<void> | null = null;
const inFlightFallbackFetches = new Map<string, Promise<any[]>>();
const lastSavedRemoteMap: Record<string, string> = {};
// Pure in-memory cloud snapshot store (NEVER populated from localStorage or mockData)
const cloudCollectionCache: Record<string, any[]> = {};
const loggedSnapshotCounts: Record<string, number> = {};

// Single-document Meta Sentinel (`meta/school_${schoolId}`) + lightweight server count cache
export interface ServerSchoolCounts {
  students: number;
  assignedStudents?: number;
  services?: number;
  violations?: number;
  updatedAtMs: number;
}

const serverSchoolCountsMap: Record<string, ServerSchoolCounts> = {};
const lastSyncedMetaMsBySchool: Record<string, number> = {};
const loadedCollectionsBySchool: Record<string, Set<string>> = {};
const inFlightDashboardSyncs = new Map<string, Promise<void>>();
const inFlightViewSyncs = new Map<string, Promise<void>>();
let isRefreshingCloudGlobal = false;

export function getCachedServerSchoolCounts(schoolId?: string): ServerSchoolCounts | null {
  const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
  return serverSchoolCountsMap[sid] || null;
}

export function setCachedServerSchoolCounts(schoolId: string, partial: Partial<ServerSchoolCounts>): ServerSchoolCounts {
  const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
  const prev = serverSchoolCountsMap[sid] || { students: 0, updatedAtMs: 0 };
  const next: ServerSchoolCounts = {
    ...prev,
    ...partial,
    updatedAtMs: Date.now()
  };
  serverSchoolCountsMap[sid] = next;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bk_student_counts_updated', { detail: { schoolId: sid, counts: next } }));
  }
  return next;
}

function markCollectionLoaded(schoolId: string, colName: string): void {
  const sid = sanitizeSchoolId(schoolId);
  if (!loadedCollectionsBySchool[sid]) loadedCollectionsBySchool[sid] = new Set<string>();
  loadedCollectionsBySchool[sid].add(colName);
}

function isCollectionLoaded(schoolId: string, colName: string): boolean {
  const sid = sanitizeSchoolId(schoolId);
  return Boolean(loadedCollectionsBySchool[sid]?.has(colName));
}

function resetLoadedCollections(schoolId?: string): void {
  if (schoolId) {
    const sid = sanitizeSchoolId(schoolId);
    delete loadedCollectionsBySchool[sid];
    delete lastSyncedMetaMsBySchool[sid];
  } else {
    Object.keys(loadedCollectionsBySchool).forEach((k) => delete loadedCollectionsBySchool[k]);
    Object.keys(lastSyncedMetaMsBySchool).forEach((k) => delete lastSyncedMetaMsBySchool[k]);
  }
}

export async function touchSchoolMeta(schoolIdInput?: string, updatedBy?: string): Promise<void> {
  if (isQuotaExceeded) return;
  try {
    const sid = sanitizeSchoolId(schoolIdInput || getActiveSchoolId());
    const nowMs = Date.now();
    const actor =
      updatedBy ||
      currentAuthCounselorProfile?.name ||
      auth.currentUser?.email ||
      auth.currentUser?.uid ||
      'Guru BK';
    await setDoc(
      doc(db, 'meta', `school_${sid}`),
      {
        schoolId: sid,
        lastUpdatedAt: serverTimestamp(),
        updatedAtMs: nowMs,
        lastUpdatedBy: actor,
        _lastModifiedByTab: CLIENT_TAB_ID
      },
      { merge: true }
    );
    lastSyncedMetaMsBySchool[sid] = nowMs;
  } catch {
    // Best-effort meta update
  }
}

export async function fetchSchoolMetaServer(schoolIdInput?: string): Promise<{ updatedAtMs: number; exists: boolean }> {
  const sid = sanitizeSchoolId(schoolIdInput || getActiveSchoolId());
  try {
    const snap = await getDoc(doc(db, 'meta', `school_${sid}`));
    if (!snap.exists()) return { updatedAtMs: 0, exists: false };
    const d = snap.data() as any;
    const serverTs = d?.lastUpdatedAt?.toMillis ? Number(d.lastUpdatedAt.toMillis()) : 0;
    const rawMs = typeof d?.updatedAtMs === 'number' ? d.updatedAtMs : 0;
    return { updatedAtMs: Math.max(serverTs, rawMs, 1), exists: true };
  } catch {
    return { updatedAtMs: 0, exists: false };
  }
}

function registerUniqueListener(listenerKey: string, attachFn: () => () => void): void {
  if (activeListenerMap.has(listenerKey)) {
    return;
  }
  const rawUnsub = attachFn();
  let disposed = false;
  const safeUnsub = () => {
    if (disposed) return;
    disposed = true;
    activeListenerMap.delete(listenerKey);
    try {
      rawUnsub();
    } catch {}
  };
  activeListenerMap.set(listenerKey, safeUnsub);
  unsubscribes.push(safeUnsub);
}

export function getCloudCollectionData<T = any>(localKey: string, schoolId?: string): T[] {
  const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
  const data = cloudCollectionCache[`${sid}_${localKey}`];
  return Array.isArray(data) ? (data as T[]) : [];
}

export function setCloudCollectionData(localKey: string, data: any[], schoolId?: string): void {
  const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
  const clean = Array.isArray(data) ? data : [];
  cloudCollectionCache[`${sid}_${localKey}`] = clean;
  if (localKey === 'bk_violations') cloudCollectionCache[`${sid}_bk_cases`] = clean;
  if (localKey === 'bk_cases') cloudCollectionCache[`${sid}_bk_violations`] = clean;
  if (localKey === 'bk_services') cloudCollectionCache[`${sid}_bk_counseling`] = clean;
  if (localKey === 'bk_counseling') cloudCollectionCache[`${sid}_bk_services`] = clean;
  if (localKey === 'bk_achievements') cloudCollectionCache[`${sid}_bk_student_achievements`] = clean;
  if (localKey === 'bk_student_achievements') cloudCollectionCache[`${sid}_bk_achievements`] = clean;
}

export function subscribeCloudCollection<T = any>(
  localKey: string,
  callback: (data: T[]) => void,
  schoolId?: string
): () => void {
  const getSid = () => sanitizeSchoolId(schoolId || getActiveSchoolId());
  callback(getCloudCollectionData<T>(localKey, getSid()));

  const handleSync = (e: any) => {
    const sid = getSid();
    const detailKey = e?.detail?.key;
    const detailSid = e?.detail?.schoolId ? sanitizeSchoolId(e.detail.schoolId) : sid;
    if (detailSid !== sid && localKey !== 'bk_counselors') return;

    const matchesKey =
      detailKey === localKey ||
      (localKey === 'bk_violations' && detailKey === 'bk_cases') ||
      (localKey === 'bk_cases' && detailKey === 'bk_violations') ||
      (localKey === 'bk_services' && detailKey === 'bk_counseling') ||
      (localKey === 'bk_counseling' && detailKey === 'bk_services') ||
      (localKey === 'bk_achievements' && detailKey === 'bk_student_achievements') ||
      (localKey === 'bk_student_achievements' && detailKey === 'bk_achievements');

    if (matchesKey) {
      if (Array.isArray(e?.detail?.data)) {
        setCloudCollectionData(localKey, e.detail.data, sid);
        callback(e.detail.data);
      } else {
        callback(getCloudCollectionData<T>(localKey, sid));
      }
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('bk_realtime_sync', handleSync);
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('bk_realtime_sync', handleSync);
    }
  };
}

// Unique session identifier for each open browser tab to detect cross-tab updates
export const CLIENT_TAB_ID: string = typeof window !== 'undefined'
  ? (() => {
      try {
        let tid = window.sessionStorage.getItem('bk_tab_session_id');
        if (!tid) {
          tid = 'tab_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now().toString(36);
          window.sessionStorage.setItem('bk_tab_session_id', tid);
        }
        return tid;
      } catch (e) {
        return 'tab_' + Math.random().toString(36).substring(2, 9);
      }
    })()
  : 'tab_server';

let conflictsPreventedCount = 0;
let lastConflictTime: string = '';

export function getConflictsPreventedCount(): number {
  return conflictsPreventedCount;
}

export type CloudStatus = 'connected' | 'syncing' | 'offline' | 'error' | 'quota_exceeded';

export interface CloudConnectionInfo {
  status: CloudStatus;
  activeCollections: number;
  lastSyncTime: string;
  isOnline: boolean;
  isRefreshing?: boolean;
  metaUpdatedAtMs?: number;
  dbName: string;
  activeSchoolId: string;
  activeSchoolName: string;
  lastError?: string;
  conflictsPrevented?: number;
  lastConflictTime?: string;
  clientTabId?: string;
}

export interface CloudSyncRecordInfo {
  syncedAtIso: string;
  timeLabel: string;
  dateTimeLabel: string;
  status: 'synced' | 'unsynced' | 'offline' | 'error';
  lastError?: string;
  counts?: Record<string, number>;
}

const CLOUD_LAST_SYNC_PREFIX = 'bk_cloud_last_sync_';
let lastCloudError: string | undefined;

function formatTimeHms(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function getLastCloudSyncInfo(schoolId?: string): CloudSyncRecordInfo {
  const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
  const pendingCount = getPendingCloudQueue().length;
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(`${CLOUD_LAST_SYNC_PREFIX}${sid}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.syncedAtIso) {
          return {
            syncedAtIso: parsed.syncedAtIso,
            timeLabel: parsed.timeLabel || formatTimeHms(new Date(parsed.syncedAtIso)),
            dateTimeLabel: parsed.dateTimeLabel || new Date(parsed.syncedAtIso).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            status: lastCloudError ? 'error' : !isOnline ? 'offline' : pendingCount > 0 ? 'unsynced' : 'synced',
            lastError: lastCloudError,
            counts: parsed.counts
          };
        }
      }
    } catch {}
  }

  return {
    syncedAtIso: '',
    timeLabel: '-',
    dateTimeLabel: 'Belum pernah sinkron',
    status: lastCloudError ? 'error' : !isOnline ? 'offline' : 'unsynced',
    lastError: lastCloudError
  };
}

export function markCloudSyncCompleted(schoolId?: string, counts?: Record<string, number>): CloudSyncRecordInfo {
  const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
  const now = new Date();
  const info: CloudSyncRecordInfo = {
    syncedAtIso: now.toISOString(),
    timeLabel: formatTimeHms(now),
    dateTimeLabel: now.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
    status: 'synced',
    counts
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(`${CLOUD_LAST_SYNC_PREFIX}${sid}`, JSON.stringify(info));
    } catch {}
  }
  return info;
}

let currentCloudStatus: CloudStatus = 'syncing';
let lastSyncTimestamp: string = (() => {
  const saved = getLastCloudSyncInfo();
  if (saved.syncedAtIso) return formatTimeHms(new Date(saved.syncedAtIso));
  return formatTimeHms(new Date());
})();

export function getCloudConnectionInfo(): CloudConnectionInfo {
  const currentSchool = getSchoolConfig();
  const sid = getActiveSchoolId();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const resolvedStatus: CloudStatus = isQuotaExceeded
    ? 'quota_exceeded'
    : lastCloudError || currentCloudStatus === 'error'
    ? 'error'
    : !isOnline
    ? 'error'
    : currentCloudStatus;
  return {
    status: resolvedStatus,
    activeCollections: Object.keys(SYNC_MAP).length,
    lastSyncTime: lastSyncTimestamp,
    isOnline,
    isRefreshing: isRefreshingCloudGlobal || currentCloudStatus === 'syncing',
    metaUpdatedAtMs: lastSyncedMetaMsBySchool[sid] || 0,
    dbName: FIRESTORE_DATABASE_ID,
    activeSchoolId: sid,
    activeSchoolName: currentSchool.schoolName || 'SMP N 2 Susukan',
    lastError: lastCloudError || (!isOnline ? 'unavailable: Perangkat sedang tidak tersambung ke internet' : undefined),
    conflictsPrevented: conflictsPreventedCount,
    lastConflictTime: lastConflictTime || undefined,
    clientTabId: CLIENT_TAB_ID
  };
}

/**
 * Safely extracts timestamp in milliseconds from a document record
 */
export function getItemTimestamp(item: any): number {
  if (!item || typeof item !== 'object') return 0;
  if (typeof item._updatedAt === 'number' && !isNaN(item._updatedAt)) return item._updatedAt;
  if (typeof item.updatedAt === 'number' && !isNaN(item.updatedAt)) return item.updatedAt;
  if (typeof item._updatedAt === 'string') {
    const t = new Date(item._updatedAt).getTime();
    if (!isNaN(t)) return t;
  }
  if (typeof item.updatedAt === 'string') {
    const t = new Date(item.updatedAt).getTime();
    if (!isNaN(t)) return t;
  }
  if (typeof item.timestamp === 'number' && !isNaN(item.timestamp)) return item.timestamp;
  if (typeof item.timestamp === 'string') {
    const t = new Date(item.timestamp).getTime();
    if (!isNaN(t)) return t;
  }
  if (typeof item.createdAt === 'string') {
    const t = new Date(item.createdAt).getTime();
    if (!isNaN(t)) return t;
  }
  if (typeof item.date === 'string') {
    const t = new Date(item.date).getTime();
    if (!isNaN(t)) return t;
  }
  return 0;
}

/**
 * Safely extracts version number from a document record
 */
export function getItemVersion(item: any): number {
  if (!item || typeof item !== 'object') return 0;
  const v = item._version ?? item.version;
  const parsed = Number(v);
  return typeof parsed === 'number' && !isNaN(parsed) ? parsed : 0;
}

/**
 * Evaluates whether an incoming write is stale relative to existing remote data
 * @param incomingItem The item being saved by the current tab
 * @param remoteData The existing document currently stored in Firestore
 * @param toleranceMs Millisecond threshold to tolerate minor clock skew
 */
export function isStaleUpdate(
  incomingItem: any, 
  remoteData: any, 
  toleranceMs: number = 300
): boolean {
  if (!remoteData || typeof remoteData !== 'object') return false;

  const remoteVersion = getItemVersion(remoteData);
  const incomingVersion = getItemVersion(incomingItem);

  // If remote document has been versioned and incoming is strictly older
  if (remoteVersion > 0 && incomingVersion > 0) {
    if (incomingVersion < remoteVersion) {
      return true;
    }
  }

  // If remote has already advanced past initial version (>= 2) and incoming has no version
  if (remoteVersion >= 2 && incomingVersion === 0) {
    return true;
  }

  // Compare timestamps
  const remoteTime = getItemTimestamp(remoteData);
  const incomingTime = getItemTimestamp(incomingItem);

  if (remoteTime > 0 && incomingTime > 0) {
    // If remote was updated noticeably later than incoming
    if (remoteTime - incomingTime > toleranceMs) {
      return true;
    }
  }

  return false;
}

export interface SaveOptions {
  customSchoolId?: string;
  force?: boolean;
  counselorId?: string;
  counselorName?: string;
}

export interface SaveResult {
  success: boolean;
  version?: number;
  updatedAt?: number;
  isStale?: boolean;
  remoteData?: any;
  error?: any;
}

/**
 * Updates a single document in the local cache when updated by another tab or remote source
 */
export function updateLocalDocWithRemote(localKey: string, remoteDoc: any, schoolId: string): void {
  if (!remoteDoc || !remoteDoc.id) return;
  try {
    const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
    const currentList = getCloudCollectionData<any>(localKey, sid);
    const targetId = String(remoteDoc.id);
    const exists = currentList.some((it: any) => String(it?.id) === targetId);
    const nextList = exists
      ? currentList.map((it: any) => String(it?.id) === targetId ? { ...it, ...remoteDoc } : it)
      : [remoteDoc, ...currentList];
    setCloudCollectionData(localKey, nextList, sid);
  } catch (e) {
    console.warn(`Failed updating cloud memory store for [${localKey}]:`, e);
  }
}

function notifyCloudStatusChange(status: CloudStatus, recordSync = false, errorMsg?: string) {
  if (status === 'error' && errorMsg && isTargetAlreadyExistsError(errorMsg)) {
    status = 'connected';
    errorMsg = undefined;
  }
  currentCloudStatus = status;
  isRefreshingCloudGlobal = status === 'syncing';
  if (status === 'connected' && recordSync) {
    lastSyncTimestamp = formatTimeHms(new Date());
    lastCloudError = undefined;
    markCloudSyncCompleted(getActiveSchoolId());
  } else if (status === 'connected') {
    lastCloudError = undefined;
  } else if (status === 'error' || status === 'quota_exceeded') {
    lastCloudError = errorMsg || 'Gagal menyinkronkan dengan Firestore.';
  } else if (status === 'offline') {
    lastCloudError = errorMsg;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bk_cloud_status', { detail: getCloudConnectionInfo() }));
  }
}

// Multi-platform cross-tab real-time communication channel (<1ms instant sync)
let syncBroadcastChannel: BroadcastChannel | null = null;

try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    syncBroadcastChannel = new BroadcastChannel('bk_cloud_realtime_channel');
    syncBroadcastChannel.onmessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.senderTabId === CLIENT_TAB_ID) return; // Prevent echoing self

      const activeSchoolId = getActiveSchoolId();

      if (msg.type === 'sync' && msg.key) {
        if (msg.schoolId && msg.schoolId !== activeSchoolId && msg.key !== 'bk_counselors') return;
        if (Array.isArray(msg.data)) {
          setCloudCollectionData(msg.key, msg.data, msg.schoolId || activeSchoolId);
        }
        window.dispatchEvent(new CustomEvent('bk_realtime_sync', {
          detail: {
            key: msg.key,
            data: msg.data,
            schoolId: msg.schoolId || activeSchoolId,
            fromBroadcastChannel: true
          }
        }));
        notifyCloudStatusChange('connected');
      } else if (msg.type === 'doc_saved' && msg.key && msg.doc) {
        if (msg.schoolId && msg.schoolId !== activeSchoolId && msg.key !== 'bk_counselors') return;
        updateLocalDocWithRemote(msg.key, msg.doc, msg.schoolId || activeSchoolId);
        const updatedList = getCloudCollectionData(msg.key, msg.schoolId || activeSchoolId);
        window.dispatchEvent(new CustomEvent('bk_realtime_sync', {
          detail: {
            key: msg.key,
            data: updatedList,
            schoolId: msg.schoolId || activeSchoolId,
            fromBroadcastChannel: true
          }
        }));
        notifyCloudStatusChange('connected');
      } else if (msg.type === 'doc_deleted' && msg.key && isValidDeleteId(msg.itemId)) {
        if (msg.schoolId && msg.schoolId !== activeSchoolId && msg.key !== 'bk_counselors') return;
        const targetSchool = msg.schoolId || activeSchoolId;
        const currentList = getCloudCollectionData<any>(msg.key, targetSchool);
        if (Array.isArray(currentList)) {
          const cleanTarget = String(msg.itemId).trim();
          const filtered = currentList.filter(item => !item || !isValidDeleteId(item.id) || String(item.id).trim() !== cleanTarget);
          if (currentList.length - filtered.length <= 5) {
            setCloudCollectionData(msg.key, filtered, targetSchool);
            window.dispatchEvent(new CustomEvent('bk_realtime_sync', {
              detail: {
                type: 'doc_deleted',
                key: msg.key,
                itemId: cleanTarget,
                data: filtered,
                schoolId: targetSchool,
                fromBroadcastChannel: true
              }
            }));
          }
        }
        notifyCloudStatusChange('connected');
      }
    };
  }
} catch (err) {
  console.warn('[FirestoreSync] BroadcastChannel init error:', err);
}

/**
 * Broadcasts an update across the current window and all other open browser tabs/windows instantaneously (<1ms)
 */
export function broadcastRealtimeChange(payload: {
  type: 'sync' | 'doc_saved' | 'doc_deleted';
  key: string;
  data?: any;
  doc?: any;
  itemId?: string;
  schoolId?: string;
}): void {
  const activeSchoolId = payload.schoolId || getActiveSchoolId();

  // 1. Dispatch locally in the current window immediately
  if (typeof window !== 'undefined') {
    if (payload.type === 'sync' && Array.isArray(payload.data)) {
      setCloudCollectionData(payload.key, payload.data, activeSchoolId);
      window.dispatchEvent(new CustomEvent('bk_realtime_sync', {
        detail: { type: 'sync', key: payload.key, data: payload.data, schoolId: activeSchoolId }
      }));
    } else if (payload.type === 'doc_saved' && payload.doc) {
      updateLocalDocWithRemote(payload.key, payload.doc, activeSchoolId);
      const updatedList = getCloudCollectionData(payload.key, activeSchoolId);
      window.dispatchEvent(new CustomEvent('bk_realtime_sync', {
        detail: { type: 'doc_saved', key: payload.key, data: updatedList, doc: payload.doc, schoolId: activeSchoolId }
      }));
    } else if (payload.type === 'doc_deleted' && isValidDeleteId(payload.itemId)) {
      const targetId = String(payload.itemId).trim();
      const updatedList = Array.isArray(payload.data)
        ? payload.data
        : getCloudCollectionData(payload.key, activeSchoolId).filter((it: any) => String(it?.id || '').trim() !== targetId);
      setCloudCollectionData(payload.key, updatedList, activeSchoolId);
      window.dispatchEvent(new CustomEvent('bk_realtime_sync', {
        detail: {
          type: 'doc_deleted',
          key: payload.key,
          itemId: targetId,
          data: updatedList,
          schoolId: activeSchoolId
        }
      }));
    }
  }

  // 2. Transmit to other browser tabs and windows in under 1 millisecond
  if (syncBroadcastChannel) {
    try {
      syncBroadcastChannel.postMessage({
        ...payload,
        schoolId: activeSchoolId,
        senderTabId: CLIENT_TAB_ID,
        timestamp: Date.now()
      });
    } catch (err) {
      console.warn('[FirestoreSync] BroadcastChannel postMessage error:', err);
    }
  }
}

// Helper to get school-partitioned collection reference
export function getSchoolColRef(colName: string, customSchoolId?: string) {
  const schoolId = customSchoolId || getActiveSchoolId();
  return collection(db, 'schools', schoolId, colName);
}

// Helper to get school-partitioned document reference
export function getSchoolDocRef(colName: string, docId: string, customSchoolId?: string) {
  const schoolId = customSchoolId || getActiveSchoolId();
  return doc(db, 'schools', schoolId, colName, String(docId));
}

// Window online/offline lifecycle event listeners (Meta-doc guarded refetch on resume)
if (typeof window !== 'undefined') {
  let lastResumeCheckMs = 0;

  window.addEventListener('online', () => {
    if (!isQuotaExceeded) {
      notifyCloudStatusChange('connected');
      void syncSchoolWithMetaGuard({ schoolId: getActiveSchoolId(), force: false, viewHint: 'dashboard' });
    }
  });

  window.addEventListener('offline', () => {
    notifyCloudStatusChange('error', false, 'unavailable: Koneksi internet perangkat terputus');
  });

  // Tab visibility / window focus return -> cek 1 dokumen meta/school_{schoolId} sebelum tarik ulang
  const handleResumeTrigger = () => {
    const now = Date.now();
    if (now - lastResumeCheckMs < 3000) return;
    if (!isSyncingActive || isQuotaExceeded) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    lastResumeCheckMs = now;
    void syncSchoolWithMetaGuard({ schoolId: getActiveSchoolId(), force: false, viewHint: 'current' });
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleResumeTrigger();
      }
    });
  }
  window.addEventListener('focus', handleResumeTrigger);

  // Listen to school switch events cleanly
  window.addEventListener('bk_school_changed', () => {
    if (!currentAuthCounselorProfile) return;
    void reconnectRealtimeFirestoreSync(150);
  });
}

function checkAndHandleQuotaError(err: any): boolean {
  const errStr = String(err?.message || err?.code || err || '') + ' ' + String(err?.cause || '');
  if (
    err?.code === 'resource-exhausted' ||
    errStr.includes('resource-exhausted') ||
    errStr.includes('Quota limit exceeded') ||
    errStr.includes('Quota exceeded')
  ) {
    console.warn('Firestore rate limit or temporary quota warning detected:', errStr);
    notifyCloudStatusChange('error', false, 'resource-exhausted: Kuota Firestore harian terlampaui');
    return true;
  }
  return false;
}

// Validate initial connection to Firestore non-blockingly on startup
if (typeof window !== 'undefined') {
  testConnection().then((res) => {
    if (res.ok) {
      notifyCloudStatusChange('connected');
    } else if (res.error) {
      notifyCloudStatusChange('error', false, res.error);
    }
  }).catch((err: any) => {
    notifyCloudStatusChange('error', false, err?.message || String(err));
  });
}

// Offline-to-Cloud Pending Mutations Queue
const PENDING_QUEUE_KEY = 'bk_pending_cloud_queue';

export interface PendingCloudItem {
  id: string;
  localKey: string;
  item: any;
  schoolId: string;
  enqueuedAt: number;
}

export function getPendingCloudQueue(): PendingCloudItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PENDING_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

export function enqueuePendingCloudWrite(entry: PendingCloudItem): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const queue = getPendingCloudQueue();
    const existingIndex = queue.findIndex(q => q.id === entry.id && q.localKey === entry.localKey && q.schoolId === entry.schoolId);
    if (existingIndex !== -1) {
      queue[existingIndex] = entry;
    } else {
      queue.push(entry);
    }
    localStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(queue));
  } catch (e) {}
}

export function removePendingCloudWrite(id: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const queue = getPendingCloudQueue().filter(q => q.id !== id);
    localStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(queue));
  } catch (e) {}
}

export async function flushPendingCloudQueue(): Promise<number> {
  const queue = getPendingCloudQueue();
  if (queue.length === 0 || isQuotaExceeded) return 0;

  let flushed = 0;
  let lastFlushError: string | undefined;
  const remaining: PendingCloudItem[] = [];
  const nowIso = new Date().toISOString();

  for (const entry of queue) {
    try {
      const colName = SYNC_MAP[entry.localKey] || entry.localKey;
      const docId = String(entry.id);
      const payload = {
        ...(entry.item || {}),
        id: docId,
        createdAt: entry.item?.createdAt || nowIso,
        updatedAt: entry.item?.updatedAt || nowIso,
      };
      const writes: Promise<any>[] = [
        setDoc(getSchoolDocRef(colName, docId, entry.schoolId), payload, { merge: true })
      ];
      getCanonicalRootCollections(colName).forEach((rootCol) => {
        writes.push(setDoc(doc(db, rootCol, docId), payload, { merge: true }));
      });
      await Promise.all(writes);
      flushed++;
    } catch (e: any) {
      remaining.push(entry);
      lastFlushError = handleFirestoreError(e, 'write', `schools/${entry.schoolId}/${SYNC_MAP[entry.localKey] || entry.localKey}/${entry.id}`);
    }
  }

  try {
    localStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(remaining));
  } catch (e) {}

  if (flushed > 0) {
    console.log(`[FirestoreSync] Flushed ${flushed} pending offline records to Firestore.`);
  }
  if (remaining.length === 0 && flushed > 0) {
    notifyCloudStatusChange('connected', true);
  } else if (lastFlushError) {
    notifyCloudStatusChange('error', false, lastFlushError);
  }
  return flushed;
}

/**
 * Reset quota error state and ensure network connectivity is active
 */
export async function resetQuotaState(): Promise<void> {
  isQuotaExceeded = false;
  await ensureFirestoreNetworkOnline(true);
}

// Ensure Firebase Anonymous Auth session is ready (waits up to 2s if needed)
export async function ensureFirebaseAuth(): Promise<void> {
  try {
    if (!auth.currentUser) {
      await waitForAnonymousAuth(2000);
    }
  } catch {
    // Ignore if Anonymous Auth provider is disabled on the project
  }
}

/**
 * Sync active school metadata to global schools registry in Firestore
 */
export async function syncSchoolMetadataToCloud(): Promise<void> {
  if (isQuotaExceeded) return;
  try {
    const config = getSchoolConfig();
    const schoolId = getActiveSchoolId();
    await registerSchoolToCloud(config, schoolId);
  } catch (err) {
    if (!checkAndHandleQuotaError(err)) {
      console.error('Failed to sync school metadata:', err);
    }
  }
}

/**
 * Register or update any school metadata in the Firestore global registry & `pengaturan` collection
 */
export async function registerSchoolToCloud(config: SchoolConfig, targetSchoolId?: string): Promise<void> {
  if (isQuotaExceeded) return;
  try {
    await ensureFirebaseAuth();
    const cleanNpsn = String(config.npsn || '').replace(/[^0-9]/g, '').trim();
    const schoolId = targetSchoolId
      ? sanitizeSchoolId(targetSchoolId)
      : (cleanNpsn.length >= 4 ? `sch_${cleanNpsn}` : (config.schoolId ? sanitizeSchoolId(config.schoolId) : getActiveSchoolId()));
    if (DEPRECATED_SUSUKAN_NPSNS.has(cleanNpsn) || schoolId === 'sch_20320123' || isDeprecatedSusukanEntry(config)) {
      return;
    }
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    // Protect existing school identity (schoolName & npsn) from accidental overwrite
    let existingData: Record<string, any> | null = null;
    try {
      const existingSnap = await getDoc(doc(db, 'schools', schoolId));
      if (existingSnap.exists()) {
        existingData = existingSnap.data() as Record<string, any>;
      }
    } catch {}

    const safeSchoolName = existingData?.schoolName || config.schoolName;
    const safeNamaSekolah = existingData?.namaSekolah || existingData?.schoolName || config.namaSekolah || config.schoolName;
    const safeNpsn = existingData?.npsn || config.npsn || (schoolId === CANONICAL_SCHOOL_ID ? CANONICAL_NPSN : cleanNpsn);

    const stampedPayload = {
      ...config,
      id: schoolId,
      schoolId,
      schoolName: safeSchoolName,
      namaSekolah: safeNamaSekolah,
      ...(safeNpsn ? { npsn: safeNpsn, schoolNpsn: safeNpsn } : {}),
      createdAt: existingData?.createdAt || (config as any).createdAt || nowIso,
      updatedAt: nowIso,
      _updatedAt: nowMs,
    };

    await Promise.all([
      setDoc(doc(db, 'schools_registry', schoolId), { ...stampedPayload, lastActiveAt: nowIso }, { merge: true }),
      setDoc(doc(db, 'schools', schoolId), stampedPayload, { merge: true }),
      setDoc(doc(db, 'pengaturan', schoolId), stampedPayload, { merge: true }),
    ]);
  } catch (err) {
    if (!checkAndHandleQuotaError(err)) {
      const msg = handleFirestoreError(err, 'write', `pengaturan/${targetSchoolId || config.schoolId || ''}`);
      notifyCloudStatusChange('error', false, msg);
    }
  }
}

/**
 * Sync school profile & operational settings immediately to `pengaturan/{schoolId}` and `schools/{schoolId}`
 */
export async function syncSettingsToPengaturan(
  schoolIdInput?: string,
  partialSettings?: {
    schoolConfig?: SchoolConfig;
    walikelasConfig?: any[];
    violationRules?: any[];
    parentSummonTemplates?: any[];
    akpdClassSessions?: any[];
    autoJournalSettings?: any;
    siBecikFabEnabled?: boolean | null;
  }
): Promise<{ success: boolean; error?: string }> {
  const schoolId = sanitizeSchoolId(schoolIdInput || getActiveSchoolId());
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const cfg = partialSettings?.schoolConfig || getSchoolConfig(schoolId);
  const schoolCode = deriveSchoolCode(cfg, schoolId);

  try {
    await ensureFirebaseAuth();
    notifyCloudStatusChange('syncing');

    // Guard: never overwrite an existing school's locked name/NPSN via routine settings sync
    let existingSchool: Record<string, any> | null = null;
    try {
      const existingSnap = await getDoc(doc(db, 'schools', schoolId));
      if (existingSnap.exists()) {
        existingSchool = existingSnap.data() as Record<string, any>;
      }
    } catch {}

    const lockedSchoolName = existingSchool?.schoolName || cfg.schoolName;
    const lockedNamaSekolah = existingSchool?.namaSekolah || existingSchool?.schoolName || cfg.namaSekolah || cfg.schoolName;
    const lockedNpsn = existingSchool?.npsn || cfg.npsn || (schoolId === CANONICAL_SCHOOL_ID ? CANONICAL_NPSN : '');

    const payload: Record<string, any> = {
      id: schoolId,
      schoolId,
      ...cfg,
      schoolName: lockedSchoolName,
      namaSekolah: lockedNamaSekolah,
      ...(lockedNpsn ? { npsn: lockedNpsn, schoolNpsn: lockedNpsn } : {}),
      schoolCode,
      ...(partialSettings?.walikelasConfig !== undefined ? { walikelasConfig: partialSettings.walikelasConfig } : {}),
      ...(partialSettings?.violationRules !== undefined ? { violationRules: partialSettings.violationRules } : {}),
      ...(partialSettings?.parentSummonTemplates !== undefined ? { parentSummonTemplates: partialSettings.parentSummonTemplates } : {}),
      ...(partialSettings?.akpdClassSessions !== undefined ? { akpdClassSessions: partialSettings.akpdClassSessions } : {}),
      ...(partialSettings?.autoJournalSettings !== undefined ? { autoJournalSettings: partialSettings.autoJournalSettings } : {}),
      ...(partialSettings?.siBecikFabEnabled !== undefined ? { siBecikFabEnabled: partialSettings.siBecikFabEnabled } : {}),
      createdAt: existingSchool?.createdAt || (cfg as any)?.createdAt || nowIso,
      updatedAt: nowIso,
      _updatedAt: nowMs,
      _lastModifiedByTab: CLIENT_TAB_ID,
    };

    await Promise.all([
      setDoc(doc(db, 'pengaturan', schoolId), payload, { merge: true }),
      setDoc(doc(db, 'schools', schoolId), payload, { merge: true }),
      setDoc(doc(db, 'schools', schoolId, 'settings', 'app_settings'), payload, { merge: true }),
    ]);
    void touchSchoolMeta(schoolId);
    notifyCloudStatusChange('connected', true);
    return { success: true };
  } catch (err: any) {
    const msg = handleFirestoreError(err, 'write', `pengaturan/${schoolId}`);
    notifyCloudStatusChange('error', false, msg);
    showToast(`Gagal menyinkronkan pengaturan ke Firestore: ${msg}`, 'error');
    return { success: false, error: msg };
  }
}

/**
 * Save or update a single document in Firestore Realtime with Version-Check and Timestamp Protection
 */
export async function saveToFirestore(
  localKey: string, 
  item: any, 
  customSchoolIdOrOptions?: string | SaveOptions,
  extraOptions?: SaveOptions
): Promise<SaveResult> {
  if (!item || !item.id || isQuotaExceeded) {
    return { success: false };
  }

  const options: SaveOptions = typeof customSchoolIdOrOptions === 'object' && customSchoolIdOrOptions !== null
    ? customSchoolIdOrOptions
    : (extraOptions || {});

  const customSchoolId = typeof customSchoolIdOrOptions === 'string'
    ? customSchoolIdOrOptions
    : options.customSchoolId;

  const itemId = String(item.id);
  const deletedSet = new Set(getDeletedIds());
  if (item.isDeleted === true || deletedSet.has(itemId)) {
    // Never write or restore items that were explicitly deleted
    return { success: false, isStale: false };
  }

  const colName = SYNC_MAP[localKey] || localKey;
  const rawExistingSchoolId = extractRecordSchoolId(item);
  const accountSchoolId = currentAuthCounselorProfile?.schoolId
    ? sanitizeSchoolId(currentAuthCounselorProfile.schoolId)
    : getActiveSchoolId();
  const schoolId = customSchoolId
    ? sanitizeSchoolId(customSchoolId)
    : (rawExistingSchoolId ? sanitizeSchoolId(rawExistingSchoolId) : accountSchoolId);
  const resolvedConfig = getSchoolConfig(schoolId);
  const schoolName =
    item.schoolName ||
    (options as any).schoolName ||
    (schoolId === 'sch_20320262'
      ? 'SMP N 2 Susukan'
      : (currentAuthCounselorProfile?.schoolId === schoolId ? currentAuthCounselorProfile.schoolName : '') ||
        resolvedConfig.schoolName ||
        'SMP N 2 Susukan');
  const resolvedNpsn = String(
    item.npsn ||
    item.schoolNpsn ||
    (currentAuthCounselorProfile?.schoolId === schoolId ? currentAuthCounselorProfile.schoolNpsn : '') ||
    resolvedConfig.npsn ||
    (schoolId === 'sch_20320262' ? '20320262' : schoolId.replace(/^sch_/, ''))
  ).trim();
  const docRef = getSchoolDocRef(colName, itemId, schoolId);

  const normalizeWriteNisnFields = (rawObj: any): Record<string, any> => {
    if (!rawObj || typeof rawObj !== 'object') return {};
    if (colName === 'students') {
      const cleanNisn = String(rawObj.nisn || rawObj.nis || '').trim();
      const finalNisn = cleanNisn === '-' ? '' : cleanNisn;
      return {
        nisn: finalNisn,
        nis: String(rawObj.nis || finalNisn).trim(),
      };
    }
    if (colName === 'services') {
      const normalizedStudents = Array.isArray(rawObj.students)
        ? rawObj.students.map((st: any) => {
            const stNisn = String(st?.nisn || st?.nis || '').trim();
            const cleanSt = stNisn === '-' ? '' : stNisn;
            return {
              ...st,
              nisn: cleanSt,
              nis: String(st?.nis || cleanSt).trim(),
            };
          })
        : rawObj.students;
      const firstNisn = Array.isArray(normalizedStudents) && normalizedStudents.length > 0
        ? String(normalizedStudents[0]?.nisn || normalizedStudents[0]?.nis || '').trim()
        : '';
      const topRaw = String(rawObj.nisn || rawObj.nis || rawObj.studentNis || firstNisn || '').trim();
      const finalNisn = topRaw === '-' ? '' : topRaw;
      return {
        ...(Array.isArray(normalizedStudents) ? { students: normalizedStudents } : {}),
        ...(finalNisn ? { nisn: finalNisn, nis: String(rawObj.nis && rawObj.nis !== '-' ? rawObj.nis : finalNisn).trim() } : {}),
      };
    }
    if (
      colName === 'violations' ||
      colName === 'home_visits' ||
      colName === 'parent_summons' ||
      colName === 'achievements'
    ) {
      const recNisn = String(rawObj.nisn || rawObj.studentNisn || rawObj.nis || rawObj.studentNis || '').trim();
      if (recNisn && recNisn !== '-') {
        return {
          nisn: recNisn,
          ...(rawObj.nis ? {} : { nis: recNisn }),
        };
      }
    }
    return {};
  };

  const nisnStamp = normalizeWriteNisnFields(item);

  // 1. Optimistic fast update: update local cache and broadcast immediately (<1ms response)
  const optimisticVersion = (getItemVersion(item) || 0) + 1;
  const optimisticNow = Date.now();
  const optimisticNowIso = new Date(optimisticNow).toISOString();
  const optimisticItem = {
    ...item,
    ...nisnStamp,
    id: itemId,
    isDeleted: false,
    schoolId,
    sekolahId: item.sekolahId || schoolId,
    schoolName,
    namaSekolah: item.namaSekolah || schoolName,
    ...(resolvedNpsn ? { npsn: resolvedNpsn, schoolNpsn: item.schoolNpsn || resolvedNpsn } : {}),
    ...(colName === 'violations' ? { migratedAt: item.migratedAt !== undefined ? item.migratedAt : null } : {}),
    createdAt: item.createdAt || optimisticNowIso,
    updatedAt: optimisticNowIso,
    _version: optimisticVersion,
    _updatedAt: optimisticNow,
    _lastModifiedByTab: CLIENT_TAB_ID,
    ...(options.counselorId ? { _lastModifiedByCounselorId: options.counselorId } : {}),
    ...(options.counselorName ? { _lastModifiedByCounselorName: options.counselorName } : {})
  };
  updateLocalDocWithRemote(localKey, optimisticItem, schoolId);
  broadcastRealtimeChange({
    type: 'doc_saved',
    key: localKey,
    doc: optimisticItem,
    schoolId
  });

  try {
    await ensureFirebaseAuth();
    notifyCloudStatusChange('syncing');

    let result: SaveResult = { success: false };

    // Use runTransaction to ensure atomic version-checking and prevent race conditions between open tabs
    try {
      await runTransaction(db, async (transaction) => {
        const docSnap = await transaction.get(docRef);
        let remoteData: any = null;
        let remoteVersion = 0;
        let remoteTime = 0;

        if (docSnap.exists()) {
          remoteData = docSnap.data();
          if (remoteData?.isDeleted === true && !options.force) {
            registerDeletedId(itemId);
            result = { success: false, isStale: false };
            return;
          }
          remoteVersion = getItemVersion(remoteData);
          remoteTime = getItemTimestamp(remoteData);
        }

        const incomingVersion = getItemVersion(item);
        const incomingTime = getItemTimestamp(item);

        // Check if incoming update is stale
        const isStale = isStaleUpdate(item, remoteData);

        if (isStale && !options.force) {
          // Stale data detected! Abort overwrite to preserve newer tab/remote edits
          conflictsPreventedCount++;
          lastConflictTime = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          const fullRemoteData = { id: docSnap.id, ...remoteData };

          result = {
            success: false,
            isStale: true,
            version: remoteVersion,
            updatedAt: remoteTime,
            remoteData: fullRemoteData
          };

          console.warn(
            `[FirestoreSync] Stale write prevented for ${colName}/${itemId}. ` +
            `Remote version ${remoteVersion} (${new Date(remoteTime).toLocaleTimeString('id-ID')}) ` +
            `vs incoming version ${incomingVersion} (${incomingTime ? new Date(incomingTime).toLocaleTimeString('id-ID') : 'unversioned'}).`
          );

          // Update local storage so current tab gets the latest data
          updateLocalDocWithRemote(localKey, fullRemoteData, schoolId);
          broadcastRealtimeChange({
            type: 'doc_saved',
            key: localKey,
            doc: fullRemoteData,
            schoolId
          });

          // Notify UI components and counselor
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('bk_stale_write_prevented', {
              detail: {
                localKey,
                colName,
                itemId,
                remoteData: fullRemoteData,
                incomingData: item,
                schoolId
              }
            }));
            window.dispatchEvent(new CustomEvent('bk_sync_conflict', {
              detail: {
                type: 'stale_write_prevented',
                localKey,
                itemId,
                remoteData: fullRemoteData
              }
            }));
          }

          showToast('Data telah diperbarui di tab/perangkat lain. Data terbaru telah dimuat agar tidak tertimpa.', 'warning');
          return;
        }

        // Fresh update: calculate next version and timestamp
        const nextVersion = Math.max(remoteVersion, incomingVersion) + 1;
        const now = Date.now();
        const nowIso = new Date(now).toISOString();

        const fixedSchoolId = remoteData?.schoolId ? sanitizeSchoolId(String(remoteData.schoolId)) : schoolId;
        const fixedNpsn = String(remoteData?.npsn || remoteData?.schoolNpsn || resolvedNpsn || '').trim();
        const fixedSchoolName = remoteData?.schoolName || schoolName;

        const stampedItem = {
          ...item,
          ...nisnStamp,
          id: itemId,
          isDeleted: false,
          schoolId: fixedSchoolId,
          sekolahId: item.sekolahId || fixedSchoolId,
          schoolName: fixedSchoolName,
          namaSekolah: item.namaSekolah || fixedSchoolName,
          ...(fixedNpsn ? { npsn: fixedNpsn, schoolNpsn: item.schoolNpsn || fixedNpsn } : {}),
          createdAt: remoteData?.createdAt || item.createdAt || nowIso,
          updatedAt: nowIso,
          _version: nextVersion,
          _updatedAt: now,
          _lastModifiedByTab: CLIENT_TAB_ID,
          ...(options.counselorId ? { _lastModifiedByCounselorId: options.counselorId } : {}),
          ...(options.counselorName ? { _lastModifiedByCounselorName: options.counselorName } : {})
        };

        transaction.set(docRef, stampedItem, { merge: true });

        // Mirror strictly to existing root collections (students, violations, services, counselors, etc.)
        const canonicalRoots = getCanonicalRootCollections(colName);
        canonicalRoots.forEach((rootCol) => {
          transaction.set(doc(db, rootCol, itemId), stampedItem, { merge: true });
        });

        // Update in-memory item
        item.updatedAt = nowIso;
        item.createdAt = stampedItem.createdAt;
        item._version = nextVersion;
        item._updatedAt = now;
        item._lastModifiedByTab = CLIENT_TAB_ID;

        // Keep local cache in sync with stamped version and broadcast
        updateLocalDocWithRemote(localKey, stampedItem, fixedSchoolId);
        broadcastRealtimeChange({
          type: 'doc_saved',
          key: localKey,
          doc: stampedItem,
          schoolId: fixedSchoolId
        });
        removePendingCloudWrite(itemId);

        result = {
          success: true,
          isStale: false,
          version: nextVersion,
          updatedAt: now
        };
      });
    } catch (txErr: any) {
      // Fallback to direct atomic setDoc (queued natively by IndexedDB offline cache when offline)
      const nextVersion = (getItemVersion(item) || 0) + 1;
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const stampedItem = {
        ...item,
        ...nisnStamp,
        id: itemId,
        isDeleted: false,
        schoolId,
        sekolahId: item.sekolahId || schoolId,
        schoolName,
        namaSekolah: item.namaSekolah || schoolName,
        ...(resolvedNpsn ? { npsn: resolvedNpsn, schoolNpsn: item.schoolNpsn || resolvedNpsn } : {}),
        createdAt: item.createdAt || nowIso,
        updatedAt: nowIso,
        _version: nextVersion,
        _updatedAt: now,
        _lastModifiedByTab: CLIENT_TAB_ID,
        ...(options.counselorId ? { _lastModifiedByCounselorId: options.counselorId } : {}),
        ...(options.counselorName ? { _lastModifiedByCounselorName: options.counselorName } : {})
      };
      item.createdAt = stampedItem.createdAt;
      item.updatedAt = nowIso;
      item._version = nextVersion;
      item._updatedAt = now;
      item.schoolId = schoolId;
      item.schoolName = schoolName;
      item._lastModifiedByTab = CLIENT_TAB_ID;

      try {
        const writePromises: Promise<void>[] = [setDoc(docRef, stampedItem, { merge: true })];
        getCanonicalRootCollections(colName).forEach((rootCol) => {
          writePromises.push(setDoc(doc(db, rootCol, itemId), stampedItem, { merge: true }));
        });
        await Promise.all(writePromises);
        removePendingCloudWrite(itemId);
        updateLocalDocWithRemote(localKey, stampedItem, schoolId);
        broadcastRealtimeChange({ type: 'doc_saved', key: localKey, doc: stampedItem, schoolId });
        void touchSchoolMeta(schoolId, options.counselorName);
        result = { success: true, isStale: false, version: nextVersion, updatedAt: now };
      } catch (setErr: any) {
        enqueuePendingCloudWrite({
          id: itemId,
          localKey,
          item: stampedItem,
          schoolId,
          enqueuedAt: Date.now()
        });
        const errMsg = handleFirestoreError(setErr, 'write', docRef.path);
        notifyCloudStatusChange('error', false, errMsg);
        showToast(`Gagal sinkron ke Firestore: ${errMsg}`, 'error');
        return { success: false, error: setErr };
      }
    }

    if (result.success) {
      void touchSchoolMeta(schoolId, options.counselorName);
    }
    notifyCloudStatusChange('connected', true);
    return result;
  } catch (err: any) {
    if (!checkAndHandleQuotaError(err)) {
      const errMsg = handleFirestoreError(err, 'write', docRef.path);
      notifyCloudStatusChange('error', false, errMsg);
      showToast(`Gagal sinkron ke Firestore: ${errMsg}`, 'error');
    }
    return { success: false, error: err };
  }
}

const ID_MONTHS_LONG = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

export function formatDeletedAtIndonesian(date: Date = new Date()): string {
  const day = date.getDate();
  const month = ID_MONTHS_LONG[date.getMonth()] || 'Januari';
  const year = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${day} ${month} ${year} ${hh}:${mm}`;
}

export interface SoftDeleteOptions {
  customSchoolId?: string;
  deletedBy?: string;
  reason?: string;
  deletedReason?: string;
  entityType?: string;
  studentId?: string;
  studentName?: string;
  nama?: string;
  studentClass?: string;
  kelas?: string;
}

export interface SoftDeletedTrashItem {
  id: string;
  localKey: string;
  colName: string;
  entityType: string;
  nama: string;
  kelas: string;
  deletedAt: string;
  deletedBy: string;
  alasan: string;
  schoolId: string;
  rawDoc: any;
  hapusLogId?: string;
  deletedAtMs?: number;
}

function getMirrorCollectionRefs(colName: string, itemId: string, schoolId: string) {
  const refs: ReturnType<typeof doc>[] = [
    getSchoolDocRef(colName, itemId, schoolId),
    ...getCanonicalRootCollections(colName).map((rootCol) => doc(db, rootCol, itemId))
  ];
  // Deduplicate by Firestore path
  const seen = new Set<string>();
  return refs.filter(r => {
    if (seen.has(r.path)) return false;
    seen.add(r.path);
    return true;
  });
}

function resolveEntityLabelAndMeta(localKey: string, item: any, options?: SoftDeleteOptions) {
  const key = localKey || '';
  let entityType = options?.entityType || 'Data BK';
  let nama = options?.nama || options?.studentName || item?.name || item?.studentName || item?.title || item?.namaProgram || item?.category || 'Tanpa Nama';
  let kelas = options?.kelas || options?.studentClass || item?.class || item?.studentClass || item?.kelas || '';
  let idSiswa = options?.studentId || item?.studentId || '';

  if (key === 'bk_students' || key === 'students') {
    entityType = options?.entityType || 'Siswa';
    nama = item?.name || options?.nama || options?.studentName || nama;
    kelas = item?.class || options?.kelas || options?.studentClass || kelas;
    idSiswa = item?.id || idSiswa;
  } else if (key === 'bk_violations' || key === 'bk_cases' || key === 'violations' || key === 'cases') {
    entityType = options?.entityType || 'Kasus / Pelanggaran';
    nama = `${item?.studentName || options?.nama || options?.studentName || 'Siswa'} — ${item?.category || 'Pelanggaran'}`;
    kelas = item?.studentClass || options?.kelas || options?.studentClass || '';
  } else if (key === 'bk_services' || key === 'bk_counseling' || key === 'services' || key === 'counseling') {
    entityType = options?.entityType || 'Layanan BK';
    const studentList = Array.isArray(item?.students) ? item.students : [];
    const stNames = studentList.map((s: any) => s?.name).filter(Boolean).join(', ');
    nama = `${stNames || options?.nama || options?.studentName || item?.serviceType || 'Layanan BK'} — ${item?.serviceType || 'Konseling'}`;
    kelas = studentList.map((s: any) => s?.class).filter(Boolean).join(', ') || options?.kelas || options?.studentClass || '';
    if (!idSiswa && studentList[0]?.id) idSiswa = studentList[0].id;
  } else if (key === 'bk_achievements' || key === 'bk_student_achievements' || key === 'achievements') {
    entityType = options?.entityType || 'Prestasi / Apresiasi';
    nama = `${item?.studentName || 'Siswa'} — ${item?.achievementName || 'Prestasi'}`;
    kelas = item?.studentClass || '';
  } else if (key === 'bk_home_visits' || key === 'home_visits') {
    entityType = options?.entityType || 'Home Visit';
    nama = `${item?.studentName || options?.nama || 'Siswa'} — Kunjungan Rumah`;
    kelas = item?.studentClass || options?.kelas || '';
  } else if (key === 'bk_parent_summons' || key === 'parent_summons') {
    entityType = options?.entityType || 'Panggilan Orang Tua';
    nama = `${item?.studentName || options?.nama || 'Siswa'} — ${item?.agenda || 'Panggilan Ortu'}`;
    kelas = item?.studentClass || options?.kelas || '';
  } else if (key === 'bk_attendance_history' || key === 'attendance_history') {
    entityType = options?.entityType || 'Rekap Absensi';
    nama = options?.nama || `Absensi Kelas ${item?.class || item?.className || '-'} (${item?.date || '-'})`;
    kelas = options?.kelas || item?.class || item?.className || '';
  } else if (key === 'bk_daily_journals' || key === 'daily_journals') {
    entityType = options?.entityType || 'Jurnal Harian';
    nama = options?.nama || item?.title || `${item?.activityType || 'Jurnal'} (${item?.date || '-'})`;
  } else if (key === 'bk_program_evaluations' || key === 'program_evaluations' || key === 'bk_service_evaluations' || key === 'service_evaluations') {
    entityType = options?.entityType || 'Evaluasi BK';
    nama = item?.namaProgram || item?.bidang || 'Evaluasi BK';
    kelas = item?.kelas || '';
  } else if (key.includes('surat_perjanjian')) {
    entityType = options?.entityType || 'Surat Perjanjian';
    nama = `${item?.studentName || options?.nama || 'Siswa'} — ${item?.letterNumber || 'Surat Perjanjian'}`;
    kelas = item?.studentClass || options?.kelas || '';
  } else if (key.includes('kontrak_perilaku')) {
    entityType = options?.entityType || 'Kontrak Perilaku';
    nama = `${item?.studentName || options?.nama || 'Siswa'} — ${item?.contractNumber || 'Kontrak Perilaku'}`;
    kelas = item?.studentClass || options?.kelas || '';
  } else if (key.includes('jurnal_pembinaan')) {
    entityType = options?.entityType || 'Jurnal Pembinaan';
    nama = `${item?.studentName || options?.nama || 'Siswa'} — ${item?.journalNumber || 'Jurnal Pembinaan'}`;
    kelas = item?.studentClass || options?.kelas || '';
  } else if (key.includes('komitmen_rtl')) {
    entityType = options?.entityType || 'Komitmen & RTL';
    nama = `${item?.studentName || options?.nama || 'Siswa'} — ${item?.commitmentNumber || 'RTL'}`;
    kelas = item?.studentClass || options?.kelas || '';
  }

  return { entityType, nama, kelas, idSiswa };
}

function getTrashStorageKey(schoolId: string) {
  return `bk_trash_${sanitizeSchoolId(schoolId)}`;
}

function getHapusLogStorageKey(schoolId: string) {
  return `bk_hapus_log_${sanitizeSchoolId(schoolId)}`;
}

function upsertLocalTrashCache(entry: SoftDeletedTrashItem) {
  if (typeof localStorage === 'undefined') return;
  try {
    const key = getTrashStorageKey(entry.schoolId);
    const raw = JSON.parse(localStorage.getItem(key) || '[]');
    const list: SoftDeletedTrashItem[] = Array.isArray(raw) ? raw : [];
    const filtered = list.filter(it => !(String(it.id) === String(entry.id) && it.colName === entry.colName));
    const next = [entry, ...filtered].slice(0, 300);
    localStorage.setItem(key, JSON.stringify(next));
  } catch (e) {}
}

function removeFromLocalTrashCache(itemId: string, schoolId: string, colName?: string) {
  if (typeof localStorage === 'undefined') return;
  try {
    const key = getTrashStorageKey(schoolId);
    const raw = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(raw)) {
      const next = raw.filter(it => !(String(it.id) === String(itemId) && (!colName || it.colName === colName || (colName === 'cases' && it.colName === 'violations') || (colName === 'counseling' && it.colName === 'services'))));
      localStorage.setItem(key, JSON.stringify(next));
    }
  } catch (e) {}
}

function appendLocalHapusLog(log: HapusLogEntry, schoolId: string) {
  if (typeof localStorage === 'undefined') return;
  try {
    const key = getHapusLogStorageKey(schoolId);
    const raw = JSON.parse(localStorage.getItem(key) || '[]');
    const list: HapusLogEntry[] = Array.isArray(raw) ? raw : [];
    const next = [log, ...list.filter(l => l.id !== log.id)].slice(0, 300);
    localStorage.setItem(key, JSON.stringify(next));
  } catch (e) {}
}

/**
 * SOFT DELETE PERMANEN:
 * Mengubah dokumen di Firestore menjadi { isDeleted: true, deletedAt, deletedBy }
 * dan mencatat audit log di collection `hapusLog`. Data tidak tampil lagi saat refresh/login/sync.
 */
export async function softDeleteFromFirestore(
  localKey: string,
  itemOrId: any,
  options: SoftDeleteOptions = {}
): Promise<{ success: boolean; logEntry?: HapusLogEntry }> {
  const rawId = typeof itemOrId === 'string' ? itemOrId : itemOrId?.id;
  if (!isValidDeleteId(rawId)) {
    showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
    return { success: false };
  }
  const cleanId = String(rawId).trim();

  const schoolId = options.customSchoolId ? sanitizeSchoolId(options.customSchoolId) : getActiveSchoolId();
  const colName = SYNC_MAP[localKey] || localKey;
  const cacheKey = `${schoolId}_${localKey}`;

  // Capture current snapshot from in-memory Firestore cache & enforce anti-mass-delete guard
  const currentList = getCloudCollectionData<any>(localKey, schoolId);
  let nextActiveList: any[] | null = null;
  if (Array.isArray(currentList) && currentList.length > 0) {
    const filtered = currentList.filter((it: any) => !it || !isValidDeleteId(it.id) || String(it.id).trim() !== cleanId);
    const dropped = currentList.length - filtered.length;
    if (dropped > 5) {
      showToast('Gagal: Terdeteksi hapus massal, dibatalkan', 'error');
      return { success: false };
    }
    nextActiveList = filtered;
  }

  // Register ID locally so sync/listeners immediately block resurrection
  registerDeletedId(cleanId);
  removePendingCloudWrite(cleanId);

  const foundInCloud = Array.isArray(currentList)
    ? currentList.find((it: any) => String(it?.id || '').trim() === cleanId)
    : undefined;
  const snapshotObj = typeof itemOrId === 'object' && itemOrId !== null
    ? { ...(foundInCloud || {}), ...itemOrId }
    : (foundInCloud || { id: cleanId });

  const deletedAt = formatDeletedAtIndonesian(new Date());
  const deletedAtMs = Date.now();
  const deletedBy =
    options.deletedBy ||
    currentAuthCounselorProfile?.name ||
    auth.currentUser?.displayName ||
    'Guru Pembimbing BK';
  const deletedReason = options.reason || options.deletedReason || 'Dihapus oleh pengguna';

  const meta = resolveEntityLabelAndMeta(localKey, snapshotObj, options);
  const logId = `hlog-${deletedAtMs}-${Math.random().toString(36).slice(2, 7)}`;

  const logEntry: HapusLogEntry = {
    id: logId,
    idSiswa: meta.idSiswa || undefined,
    recordId: cleanId,
    localKey,
    entityType: meta.entityType,
    nama: meta.nama,
    kelas: meta.kelas,
    tanggalHapus: deletedAt,
    oleh: deletedBy,
    alasan: deletedReason,
    schoolId
  };

  const softDeletedPayload = {
    ...snapshotObj,
    id: cleanId,
    schoolId,
    isDeleted: true,
    deletedAt,
    deletedBy,
    deletedReason,
    _deletedAtMs: deletedAtMs,
    _version: (getItemVersion(snapshotObj) || 0) + 1,
    _updatedAt: deletedAtMs,
    _lastModifiedByTab: CLIENT_TAB_ID
  };

  // Remove ONLY this 1 item from in-memory cloud state & broadcast immediately (Optimistic UI)
  if (Array.isArray(nextActiveList)) {
    setCloudCollectionData(localKey, nextActiveList, schoolId);
    broadcastRealtimeChange({
      type: 'doc_deleted',
      key: localKey,
      itemId: cleanId,
      schoolId,
      data: nextActiveList
    });
  } else {
    broadcastRealtimeChange({
      type: 'doc_deleted',
      key: localKey,
      itemId: cleanId,
      schoolId
    });
  }
  delete lastSavedRemoteMap[cacheKey];

  // Also update paired in-memory keys (e.g. bk_cases <-> bk_violations, bk_counseling <-> bk_services)
  if (localKey === 'bk_violations' || localKey === 'bk_cases') {
    const pairedKey = localKey === 'bk_violations' ? 'bk_cases' : 'bk_violations';
    const pList = getCloudCollectionData<any>(pairedKey, schoolId);
    if (Array.isArray(pList)) {
      const pFiltered = pList.filter((it: any) => !it || !isValidDeleteId(it.id) || String(it.id).trim() !== cleanId);
      setCloudCollectionData(pairedKey, pFiltered, schoolId);
    }
  } else if (localKey === 'bk_services' || localKey === 'bk_counseling') {
    const pairedKey = localKey === 'bk_services' ? 'bk_counseling' : 'bk_services';
    const pList = getCloudCollectionData<any>(pairedKey, schoolId);
    if (Array.isArray(pList)) {
      const pFiltered = pList.filter((it: any) => !it || !isValidDeleteId(it.id) || String(it.id).trim() !== cleanId);
      setCloudCollectionData(pairedKey, pFiltered, schoolId);
    }
  }

  // 4. Cache locally in Trash + HapusLog for instant Sampah access
  upsertLocalTrashCache({
    id: cleanId,
    localKey,
    colName,
    entityType: meta.entityType,
    nama: meta.nama,
    kelas: meta.kelas,
    deletedAt,
    deletedBy,
    alasan: deletedReason,
    schoolId,
    rawDoc: softDeletedPayload,
    hapusLogId: logId,
    deletedAtMs
  });
  appendLocalHapusLog(logEntry, schoolId);

  // 5. Persist soft-delete flag & hapusLog to Firestore (updateDoc primary, setDoc merge fallback)
  if (!isQuotaExceeded) {
    try {
      await ensureFirebaseAuth();
      notifyCloudStatusChange('syncing');

      const refs = getMirrorCollectionRefs(colName, cleanId, schoolId);
      await Promise.allSettled(
        refs.map((ref) =>
          updateDoc(ref, softDeletedPayload).catch(() =>
            setDoc(ref, softDeletedPayload, { merge: true })
          )
        )
      );

      // Write audit log to hapusLog collection (school-scoped + root)
      await Promise.allSettled([
        setDoc(getSchoolDocRef('hapusLog', logId, schoolId), logEntry, { merge: true }),
        setDoc(doc(db, 'hapusLog', logId), logEntry, { merge: true })
      ]);

      void touchSchoolMeta(schoolId, deletedBy);
      notifyCloudStatusChange('connected', true);
    } catch (err) {
      if (!checkAndHandleQuotaError(err)) {
        console.error(`Firestore soft delete error [${schoolId}/${colName}/${cleanId}]:`, err);
      }
    }
  }

  return { success: true, logEntry };
}

/**
 * Legacy signature compatibility wrapper: routes all deletes through permanent soft-delete
 */
export async function deleteFromFirestore(
  localKey: string,
  itemId: string,
  customSchoolId?: string,
  options?: SoftDeleteOptions
): Promise<void> {
  if (!itemId) return;
  await softDeleteFromFirestore(localKey, itemId, {
    ...(options || {}),
    customSchoolId: customSchoolId || options?.customSchoolId
  });
}

/**
 * Soft-delete banyak siswa sekaligus (untuk aksi darurat Kosongkan Data Siswa)
 */
export async function softDeleteBulkStudentsFromFirestore(
  students: any[],
  deletedBy?: string,
  customSchoolId?: string
): Promise<void> {
  if (!Array.isArray(students) || students.length === 0) return;
  const schoolId = customSchoolId ? sanitizeSchoolId(customSchoolId) : getActiveSchoolId();
  const deletedAt = formatDeletedAtIndonesian(new Date());
  const deletedAtMs = Date.now();
  const actor = deletedBy || 'Koordinator BK';

  students.forEach(s => {
    if (s?.id) {
      registerDeletedId(String(s.id));
      upsertLocalTrashCache({
        id: String(s.id),
        localKey: 'bk_students',
        colName: 'students',
        entityType: 'Siswa',
        nama: s.name || 'Siswa',
        kelas: s.class || '',
        deletedAt,
        deletedBy: actor,
        alasan: 'Kosongkan daftar siswa',
        schoolId,
        rawDoc: { ...s, isDeleted: true, deletedAt, deletedBy: actor, schoolId, _deletedAtMs: deletedAtMs },
        deletedAtMs
      });
    }
  });

  saveSchoolData('bk_students', [], schoolId);
  delete lastSavedRemoteMap[`${schoolId}_bk_students`];
  broadcastRealtimeChange({ type: 'sync', key: 'bk_students', data: [], schoolId });

  if (!isQuotaExceeded) {
    try {
      await ensureFirebaseAuth();
      const CHUNK = 150;
      for (let i = 0; i < students.length; i += CHUNK) {
        const chunk = students.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        chunk.forEach(s => {
          if (!s?.id) return;
          const sid = String(s.id);
          const payload = {
            ...s,
            schoolId,
            isDeleted: true,
            deletedAt,
            deletedBy: actor,
            deletedReason: 'Kosongkan daftar siswa',
            _deletedAtMs: deletedAtMs,
            _updatedAt: deletedAtMs
          };
          batch.set(getSchoolDocRef('students', sid, schoolId), payload, { merge: true });
          batch.set(doc(db, 'students', sid), payload, { merge: true });
        });
        await batch.commit();
      }
      const logId = `hlog-bulk-${deletedAtMs}`;
      const bulkLog: HapusLogEntry = {
        id: logId,
        recordId: 'bulk_students',
        localKey: 'bk_students',
        entityType: 'Siswa (Massal)',
        nama: `${students.length} Data Siswa Dikosongkan`,
        kelas: 'Semua Kelas',
        tanggalHapus: deletedAt,
        oleh: actor,
        alasan: 'Kosongkan daftar siswa darurat',
        schoolId
      };
      appendLocalHapusLog(bulkLog, schoolId);
      setDoc(getSchoolDocRef('hapusLog', logId, schoolId), bulkLog, { merge: true }).catch(() => {});
      void touchSchoolMeta(schoolId, actor);
    } catch (err) {
      checkAndHandleQuotaError(err);
    }
  }
}

const TRASH_COLLECTIONS: { localKey: string; colName: string }[] = [
  { localKey: 'bk_students', colName: 'students' },
  { localKey: 'bk_violations', colName: 'violations' },
  { localKey: 'bk_violations', colName: 'cases' },
  { localKey: 'bk_services', colName: 'services' },
  { localKey: 'bk_services', colName: 'counseling' },
  { localKey: 'bk_achievements', colName: 'achievements' },
  { localKey: 'bk_home_visits', colName: 'home_visits' },
  { localKey: 'bk_parent_summons', colName: 'parent_summons' },
  { localKey: 'bk_attendance_history', colName: 'attendance_history' },
  { localKey: 'bk_daily_journals', colName: 'daily_journals' },
  { localKey: 'bk_program_evaluations', colName: 'program_evaluations' },
  { localKey: 'bk_service_evaluations', colName: 'service_evaluations' },
  { localKey: 'bk_surat_perjanjian_list', colName: 'surat_perjanjian_list' },
  { localKey: 'bk_kontrak_perilaku_list', colName: 'kontrak_perilaku_list' },
  { localKey: 'bk_jurnal_pembinaan_disiplin_list', colName: 'jurnal_pembinaan_disiplin_list' },
  { localKey: 'bk_komitmen_rtl_list', colName: 'komitmen_rtl_list' },
];

/**
 * Mengambil seluruh data yang sudah di-soft-delete (isDeleted === true) & riwayat hapusLog
 * untuk ditampilkan pada menu [Sampah / Riwayat Hapus]
 */
export async function fetchSoftDeletedRecordsFromFirestore(customSchoolId?: string): Promise<{
  items: SoftDeletedTrashItem[];
  logs: HapusLogEntry[];
}> {
  const schoolId = customSchoolId ? sanitizeSchoolId(customSchoolId) : getActiveSchoolId();
  const itemMap = new Map<string, SoftDeletedTrashItem>();
  const logMap = new Map<string, HapusLogEntry>();

  const normalizeGroupKey = (colName: string, id: string) => {
    if (colName === 'cases' || colName === 'violations') return `cases_violations_${id}`;
    if (colName === 'counseling' || colName === 'services') return `counseling_services_${id}`;
    return `${colName}_${id}`;
  };

  // 1. Muat cache lokal Sampah & hapusLog terlebih dahulu
  if (typeof localStorage !== 'undefined') {
    try {
      const localTrash = JSON.parse(localStorage.getItem(getTrashStorageKey(schoolId)) || '[]');
      if (Array.isArray(localTrash)) {
        localTrash.forEach((it: SoftDeletedTrashItem) => {
          if (it && it.id) {
            itemMap.set(normalizeGroupKey(it.colName, String(it.id)), it);
          }
        });
      }
    } catch {}
    try {
      const localLogs = JSON.parse(localStorage.getItem(getHapusLogStorageKey(schoolId)) || '[]');
      if (Array.isArray(localLogs)) {
        localLogs.forEach((l: HapusLogEntry) => {
          if (l && l.id && !l.permanentlyDeleted) logMap.set(l.id, l);
        });
      }
    } catch {}
  }

  // 2. Query Firestore untuk isDeleted === true dan hapusLog
  if (!isQuotaExceeded) {
    try {
      await ensureFirebaseAuth();

      await Promise.all([
        ...TRASH_COLLECTIONS.map(async ({ localKey, colName }) => {
          const processSnap = (snap: any) => {
            snap.forEach((d: any) => {
              const data = d.data();
              if (!data || data.isDeleted !== true) return;
              if (belongsToOtherSchool(data, schoolId)) return;
              const cleanId = String(d.id);
              registerDeletedId(cleanId);
              const meta = resolveEntityLabelAndMeta(localKey, { id: cleanId, ...data });
              const key = normalizeGroupKey(colName, cleanId);
              const existing = itemMap.get(key);
              itemMap.set(key, {
                id: cleanId,
                localKey,
                colName: existing?.colName || colName,
                entityType: meta.entityType,
                nama: meta.nama,
                kelas: meta.kelas,
                deletedAt: data.deletedAt || existing?.deletedAt || '-',
                deletedBy: data.deletedBy || existing?.deletedBy || 'Pengguna',
                alasan: data.deletedReason || existing?.alasan || 'Dihapus oleh pengguna',
                schoolId,
                rawDoc: { id: cleanId, ...data },
                deletedAtMs: data._deletedAtMs || existing?.deletedAtMs || 0
              });
            });
          };

          try {
            const subQ = query(getSchoolColRef(colName, schoolId), where('isDeleted', '==', true));
            const subSnap = await getDocs(subQ);
            if (!subSnap.empty) processSnap(subSnap);
          } catch {}
          try {
            const rootQ = query(collection(db, colName), where('isDeleted', '==', true));
            const rootSnap = await getDocs(rootQ);
            if (!rootSnap.empty) processSnap(rootSnap);
          } catch {}
        }),
        (async () => {
          try {
            const subLogs = await getDocs(getSchoolColRef('hapusLog', schoolId));
            subLogs.forEach(d => {
              const l = { id: d.id, ...d.data() } as HapusLogEntry;
              if (l && !l.permanentlyDeleted) logMap.set(l.id, l);
            });
          } catch {}
          if (isValidSchoolId(schoolId)) {
            try {
              const rootLogsQ = query(collection(db, 'hapusLog'), where('schoolId', '==', schoolId));
              const rootLogs = await getDocs(rootLogsQ);
              rootLogs.forEach(d => {
                const l = { id: d.id, ...d.data() } as HapusLogEntry;
                if (l && !l.permanentlyDeleted) logMap.set(l.id, l);
              });
            } catch {}
          }
        })()
      ]);
    } catch (err) {
      checkAndHandleQuotaError(err);
    }
  }

  const items = Array.from(itemMap.values()).sort((a, b) => (b.deletedAtMs || 0) - (a.deletedAtMs || 0));
  const logs = Array.from(logMap.values()).sort((a, b) => (b.id > a.id ? 1 : -1));
  return { items, logs };
}

/**
 * PULIHKAN DATA DARI SAMPAH:
 * Menghapus penanda isDeleted: true di Firestore & mengembalikan dokumen ke daftar aktif.
 */
export async function restoreSoftDeletedFromFirestore(
  trashItem: SoftDeletedTrashItem,
  customSchoolId?: string
): Promise<{ success: boolean }> {
  const schoolId = customSchoolId ? sanitizeSchoolId(customSchoolId) : sanitizeSchoolId(trashItem.schoolId || getActiveSchoolId());
  const cleanId = String(trashItem.id);
  const colName = trashItem.colName || SYNC_MAP[trashItem.localKey] || 'students';
  const now = Date.now();

  // 1. Unblock from deletion tracker
  unregisterDeletedId(cleanId);
  removeFromLocalTrashCache(cleanId, schoolId, colName);

  const restoredDoc: any = {
    ...(trashItem.rawDoc || { id: cleanId }),
    id: cleanId,
    schoolId,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    deletedReason: null,
    restoredAt: formatDeletedAtIndonesian(new Date()),
    _version: (getItemVersion(trashItem.rawDoc) || 1) + 1,
    _updatedAt: now,
    _lastModifiedByTab: CLIENT_TAB_ID
  };

  // 2. Restore ke localStorage & broadcast ke seluruh UI
  const targetKeys = new Set<string>([trashItem.localKey]);
  if (trashItem.localKey === 'bk_violations' || colName === 'cases' || colName === 'violations') {
    targetKeys.add('bk_violations');
    targetKeys.add('bk_cases');
  } else if (trashItem.localKey === 'bk_services' || colName === 'counseling' || colName === 'services') {
    targetKeys.add('bk_services');
    targetKeys.add('bk_counseling');
  }

  targetKeys.forEach(k => {
    const cur = loadSchoolData<any[]>(k, [], schoolId);
    const list = Array.isArray(cur) ? cur.filter((it: any) => String(it?.id) !== cleanId) : [];
    const updated = sortCollectionData(k, [restoredDoc, ...list]);
    saveSchoolData(k, updated, schoolId);
    delete lastSavedRemoteMap[`${schoolId}_${k}`];
    broadcastRealtimeChange({ type: 'sync', key: k, data: updated, schoolId });
  });

  if (typeof localStorage !== 'undefined') {
    try {
      const logKey = getHapusLogStorageKey(schoolId);
      const rawLogs = JSON.parse(localStorage.getItem(logKey) || '[]');
      if (Array.isArray(rawLogs)) {
        localStorage.setItem(logKey, JSON.stringify(rawLogs.filter((l: HapusLogEntry) => String(l.recordId) !== cleanId)));
      }
    } catch {}
  }

  // 3. Update Firestore (subcollection + root + paired aliases)
  if (!isQuotaExceeded) {
    try {
      await ensureFirebaseAuth();
      const refs = getMirrorCollectionRefs(colName, cleanId, schoolId);
      await Promise.allSettled(refs.map(ref => setDoc(ref, restoredDoc, { merge: true })));
      void touchSchoolMeta(schoolId);
    } catch (err) {
      checkAndHandleQuotaError(err);
    }
  }

  return { success: true };
}

/**
 * HAPUS PERMANEN DARI SAMPAH (Hard delete deleteDoc di seluruh koleksi subcollection & root Firestore)
 */
export async function permanentDeleteFromFirestore(
  localKey: string,
  itemId: string,
  customSchoolId?: string,
  hapusLogId?: string
): Promise<{ success: boolean }> {
  const cleanId = String(itemId).trim();
  if (!cleanId) return { success: false };

  const schoolId = customSchoolId ? sanitizeSchoolId(customSchoolId) : getActiveSchoolId();
  const colName = SYNC_MAP[localKey] || localKey;

  // Keep ID registered in deleted tracker & remove from local Trash cache
  registerDeletedId(cleanId);
  removeFromLocalTrashCache(cleanId, schoolId, colName);

  if (typeof localStorage !== 'undefined') {
    try {
      const logKey = getHapusLogStorageKey(schoolId);
      const rawLogs = JSON.parse(localStorage.getItem(logKey) || '[]');
      if (Array.isArray(rawLogs)) {
        const filtered = rawLogs.filter((l: HapusLogEntry) => String(l.recordId) !== cleanId && (!hapusLogId || l.id !== hapusLogId));
        localStorage.setItem(logKey, JSON.stringify(filtered));
      }
    } catch {}
  }

  if (!isQuotaExceeded) {
    try {
      await ensureFirebaseAuth();
      notifyCloudStatusChange('syncing');
      const refs = getMirrorCollectionRefs(colName, cleanId, schoolId);
      await Promise.allSettled(refs.map(ref => deleteDoc(ref)));

      if (hapusLogId) {
        await Promise.allSettled([
          deleteDoc(getSchoolDocRef('hapusLog', hapusLogId, schoolId)),
          deleteDoc(doc(db, 'hapusLog', hapusLogId))
        ]);
      }
      void touchSchoolMeta(schoolId);
      notifyCloudStatusChange('connected', true);
    } catch (err) {
      checkAndHandleQuotaError(err);
    }
  }

  return { success: true };
}

/**
 * Bersihkan cache data lokal saat login agar state selalu segar dari Firestore (isDeleted != true),
 * TANPA menghapus `bk_deleted_ids`, `bk_trash_*`, `bk_hapus_log_*`, token Google, atau konfigurasi sekolah.
 */
export function clearLocalDataCachesOnLogin(schoolIdInput?: string): void {
  if (typeof localStorage === 'undefined') return;
  const sId = schoolIdInput ? sanitizeSchoolId(schoolIdInput) : getActiveSchoolId();
  const cachePrefixes = [
    'bk_students', 'bk_violations', 'bk_cases', 'bk_services', 'bk_counseling',
    'bk_achievements', 'bk_student_achievements', 'bk_home_visits', 'bk_attendance_history',
    'bk_daily_journals', 'bk_parent_summons', 'bk_program_evaluations', 'bk_service_evaluations',
    'bk_logs'
  ];
  cachePrefixes.forEach(base => {
    try {
      localStorage.removeItem(`${base}_${sId}`);
      localStorage.removeItem(base);
    } catch {}
    delete lastSavedRemoteMap[`${sId}_${base}`];
  });
}

/**
 * Push a collection list to Firestore with detailed success/count feedback
 */
export async function pushCollectionToFirestore(
  localKey: string,
  items: any[],
  customSchoolId?: string,
  isIntentionalWipe: boolean = false,
  options?: { stampMissingSchoolId?: boolean; bypassCache?: boolean }
): Promise<{ success: boolean; count: number; error?: string }> {
  if (!Array.isArray(items) || isQuotaExceeded) {
    return { success: false, count: 0, error: isQuotaExceeded ? 'Kuota Firestore terlampaui' : 'Data tidak valid' };
  }

  const deletedSet = new Set(getDeletedIds());
  const activeCleanItems = items.filter(
    (it: any) => it && it.id && it.isDeleted !== true && !deletedSet.has(String(it.id)) && !isDummyRecord(it, localKey)
  );

  const schoolId = customSchoolId || getActiveSchoolId();
  const cacheKey = `${schoolId}_${localKey}`;
  const sortedItems = sortCollectionData(localKey, activeCleanItems, schoolId);
  const currentStr = JSON.stringify(sortedItems);

  if (!options?.bypassCache && !options?.stampMissingSchoolId && lastSavedRemoteMap[cacheKey] === currentStr) {
    return { success: true, count: sortedItems.length };
  }

  const colName = SYNC_MAP[localKey] || localKey;
  try {
    await ensureFirebaseAuth();
    notifyCloudStatusChange('syncing');

    // If local collection was intentionally emptied by an explicit admin reset, soft-delete documents
    if (sortedItems.length === 0) {
      if (!isIntentionalWipe) {
        return { success: true, count: 0 };
      }
      const deletedAt = formatDeletedAtIndonesian(new Date());
      const deletedAtMs = Date.now();
      const colRef = getSchoolColRef(colName, schoolId);
      const snap = await getDocs(colRef);
      if (!snap.empty) {
        let batch = writeBatch(db);
        let count = 0;
        for (const docSnap of snap.docs) {
          registerDeletedId(docSnap.id);
          batch.set(docSnap.ref, {
            isDeleted: true,
            deletedAt,
            deletedBy: 'Koordinator BK',
            _deletedAtMs: deletedAtMs
          }, { merge: true });
          count++;
          if (count >= 400) {
            await batch.commit();
            batch = writeBatch(db);
            count = 0;
          }
        }
        if (count > 0) {
          await batch.commit();
        }
      }
      lastSavedRemoteMap[cacheKey] = currentStr;
      notifyCloudStatusChange('connected', true);
      return { success: true, count: 0 };
    }

    const CHUNK_SIZE = 400;
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    let writtenCount = 0;
    const defaultSchoolName = schoolId === 'sch_20320262'
      ? 'SMP N 2 Susukan'
      : (getSchoolConfig(schoolId).schoolName || 'SMP N 2 Susukan');
    const canonicalRoots = getCanonicalRootCollections(colName);
    const opsPerItem = 1 + canonicalRoots.length;
    const maxItemsPerChunk = Math.max(1, Math.floor(CHUNK_SIZE / opsPerItem));

    for (let i = 0; i < sortedItems.length; i += maxItemsPerChunk) {
      const chunk = sortedItems.slice(i, i + maxItemsPerChunk);
      const batch = writeBatch(db);
      let chunkOps = 0;
      for (const item of chunk) {
        if (item && item.id) {
          const itemId = String(item.id);
          const currentVersion = getItemVersion(item);
          const nextVersion = currentVersion > 0 ? currentVersion : 1;
          const currentTimestamp = getItemTimestamp(item) || now;

          const hasAssignedId = extractRecordSchoolId(item) !== '' && !item.isLegacyUnmigrated;
          if (!hasAssignedId && !options?.stampMissingSchoolId) continue;

          const itemSchoolName = item.schoolName || defaultSchoolName;
          const itemNpsn = String(
            item.npsn ||
            item.schoolNpsn ||
            getSchoolConfig(schoolId).npsn ||
            (schoolId === 'sch_20320262' ? '20320262' : schoolId.replace(/^sch_/, ''))
          ).trim();
          const ref = getSchoolDocRef(colName, itemId, schoolId);
          const cleanItem = { ...item };
          if (options?.stampMissingSchoolId) {
            delete cleanItem.isLegacyUnmigrated;
          }
          let extraNisnPayload: Record<string, any> = {};
          if (colName === 'students') {
            const stNisn = String(cleanItem.nisn || cleanItem.nis || '').trim();
            const cleanStNisn = stNisn === '-' ? '' : stNisn;
            extraNisnPayload = {
              nisn: cleanStNisn,
              nis: String(cleanItem.nis || cleanStNisn).trim(),
            };
          } else if (colName === 'services') {
            const normStudents = Array.isArray(cleanItem.students)
              ? cleanItem.students.map((st: any) => {
                  const sNisn = String(st?.nisn || st?.nis || '').trim();
                  const cleanS = sNisn === '-' ? '' : sNisn;
                  return { ...st, nisn: cleanS, nis: String(st?.nis || cleanS).trim() };
                })
              : cleanItem.students;
            const firstS = Array.isArray(normStudents) && normStudents.length > 0
              ? String(normStudents[0]?.nisn || normStudents[0]?.nis || '').trim()
              : '';
            const topRaw = String(cleanItem.nisn || cleanItem.nis || cleanItem.studentNis || firstS || '').trim();
            const cleanTop = topRaw === '-' ? '' : topRaw;
            extraNisnPayload = {
              ...(Array.isArray(normStudents) ? { students: normStudents } : {}),
              ...(cleanTop ? { nisn: cleanTop, nis: String(cleanItem.nis && cleanItem.nis !== '-' ? cleanItem.nis : cleanTop).trim() } : {}),
            };
          }
          const payload = {
            ...cleanItem,
            ...extraNisnPayload,
            id: itemId,
            isDeleted: false,
            schoolId,
            sekolahId: cleanItem.sekolahId || schoolId,
            schoolName: itemSchoolName,
            namaSekolah: cleanItem.namaSekolah || itemSchoolName,
            ...(itemNpsn ? { npsn: itemNpsn, schoolNpsn: cleanItem.schoolNpsn || itemNpsn } : {}),
            createdAt: cleanItem.createdAt || nowIso,
            updatedAt: nowIso,
            _version: nextVersion,
            _updatedAt: currentTimestamp,
            _lastModifiedByTab: CLIENT_TAB_ID,
          };
          batch.set(ref, payload, { merge: true });
          chunkOps++;
          canonicalRoots.forEach((rootCol) => {
            batch.set(doc(db, rootCol, itemId), payload, { merge: true });
            chunkOps++;
          });
          writtenCount++;
        }
      }
      if (chunkOps > 0) {
        await batch.commit();
      }
    }

    lastSavedRemoteMap[cacheKey] = currentStr;
    void touchSchoolMeta(schoolId);
    notifyCloudStatusChange('connected', true);
    return { success: true, count: writtenCount };
  } catch (err: any) {
    const errMsg = checkAndHandleQuotaError(err)
      ? 'resource-exhausted: Kuota Firestore harian terlampaui'
      : handleFirestoreError(err, 'write', `schools/${schoolId}/${colName}`);

    if (!isQuotaExceeded) {
      notifyCloudStatusChange('error', false, errMsg);
      const fallbackSchoolName = schoolId === 'sch_20320262'
        ? 'SMP N 2 Susukan'
        : (getSchoolConfig(schoolId).schoolName || 'SMP N 2 Susukan');
      const fallbackNpsn = String(
        getSchoolConfig(schoolId).npsn ||
        (schoolId === 'sch_20320262' ? '20320262' : schoolId.replace(/^sch_/, ''))
      ).trim();
      const fallbackIso = new Date().toISOString();
      for (const item of sortedItems) {
        if (item && item.id) {
          const hasAssignedId = extractRecordSchoolId(item) !== '' && !item.isLegacyUnmigrated;
          if (!hasAssignedId && !options?.stampMissingSchoolId) continue;
          try {
            const itemId = String(item.id);
            const itemSchoolName = item.schoolName || fallbackSchoolName;
            const itemNpsn = String(item.npsn || item.schoolNpsn || fallbackNpsn || '').trim();
            const payload = {
              ...item,
              id: itemId,
              isDeleted: false,
              schoolId,
              sekolahId: item.sekolahId || schoolId,
              schoolName: itemSchoolName,
              namaSekolah: item.namaSekolah || itemSchoolName,
              ...(itemNpsn ? { npsn: itemNpsn, schoolNpsn: item.schoolNpsn || itemNpsn } : {}),
              createdAt: item.createdAt || fallbackIso,
              updatedAt: fallbackIso,
              _version: getItemVersion(item) || 1,
              _updatedAt: getItemTimestamp(item) || Date.now(),
              _lastModifiedByTab: CLIENT_TAB_ID,
            };
            setDoc(getSchoolDocRef(colName, itemId, schoolId), payload, { merge: true }).catch(() => {});
            getCanonicalRootCollections(colName).forEach((rootCol) => {
              setDoc(doc(db, rootCol, itemId), payload, { merge: true }).catch(() => {});
            });
          } catch {}
        }
      }
    }
    return { success: false, count: 0, error: errMsg };
  }
}

/**
 * Save an entire list of array items to Firestore (School-scoped Batch)
 */
export async function saveBulkToFirestore(
  localKey: string,
  items: any[],
  customSchoolId?: string,
  isIntentionalWipe: boolean = false,
  options?: { stampMissingSchoolId?: boolean }
): Promise<void> {
  await pushCollectionToFirestore(localKey, items, customSchoolId, isIntentionalWipe, options);
}

/**
 * Fetch list of all counselors directly from Firestore for a given school
 */
export async function fetchCloudCounselors(schoolId?: string): Promise<any[]> {
  if (isQuotaExceeded) return [];
  try {
    await ensureFirebaseAuth();
    const targetSchoolId = schoolId || getActiveSchoolId();
    const colRef = getSchoolColRef('counselors', targetSchoolId);
    const snap = await getDocs(colRef);
    const cloudCounselors: any[] = [];
    snap.forEach((d) => {
      const data = d.data();
      if (data && data.name) {
        cloudCounselors.push({ id: d.id, ...data });
      }
    });
    if (cloudCounselors.length > 0) {
      saveSchoolData('bk_counselors', cloudCounselors, targetSchoolId);
      window.dispatchEvent(new CustomEvent('bk_realtime_sync', { 
        detail: { key: 'bk_counselors', data: cloudCounselors, schoolId: targetSchoolId } 
      }));
    }
    return cloudCounselors;
  } catch (err) {
    if (!checkAndHandleQuotaError(err)) {
      console.warn('Could not fetch cloud counselors:', err);
    }
    return [];
  }
}

/**
 * Fetch list of attendance history directly from Firestore in real-time
 */
export async function fetchCloudAttendance(schoolId?: string): Promise<any[]> {
  const targetSchoolId = schoolId ? sanitizeSchoolId(schoolId) : getActiveSchoolId();
  if (isQuotaExceeded) return getCloudCollectionData('bk_attendance_history', targetSchoolId);
  try {
    await ensureFirebaseAuth();
    const deletedSet = new Set(getDeletedIds());
    const attendanceMap = new Map<string, any>();
    const collectSnap = (snap: any) => {
      snap.forEach((d: any) => {
        const item = { id: d.id, ...d.data() } as any;
        if (!item || !item.id) return;
        const rid = String(item.id);
        if (item.isDeleted === true) {
          registerDeletedId(rid);
          deletedSet.add(rid);
          attendanceMap.delete(rid);
          return;
        }
        if (!deletedSet.has(rid) && !isDummyRecord(item, 'bk_attendance_history')) {
          if (matchesSchoolOrLegacy(item, targetSchoolId)) {
            const isLegacy = isLegacyUnassignedRecord(item);
            attendanceMap.set(rid, isLegacy ? { ...item, isLegacyUnmigrated: true } : item);
          }
        }
      });
    };

    const colRef = getSchoolColRef('attendance_history', targetSchoolId);
    const [subSnap, rootSnap] = await Promise.allSettled([
      getDocs(colRef),
      getDocs(collection(db, 'attendance_history'))
    ]);
    if (rootSnap.status === 'fulfilled' && !rootSnap.value.empty) collectSnap(rootSnap.value);
    if (subSnap.status === 'fulfilled' && !subSnap.value.empty) collectSnap(subSnap.value);

    const cloudAttendance: any[] = Array.from(attendanceMap.values());
    const sorted = sortCollectionData('bk_attendance_history', cloudAttendance, targetSchoolId);
    setCloudCollectionData('bk_attendance_history', sorted, targetSchoolId);
    window.dispatchEvent(new CustomEvent('bk_attendance_history_changed', { detail: sorted }));
    window.dispatchEvent(new CustomEvent('bk_realtime_sync', { 
      detail: { key: 'bk_attendance_history', data: sorted, schoolId: targetSchoolId } 
    }));
    return sorted;
  } catch (err) {
    if (!checkAndHandleQuotaError(err)) {
      const msg = handleFirestoreError(err, 'list', `schools/${targetSchoolId}/attendance_history`);
      notifyCloudStatusChange('error', false, msg);
    }
  }
  return getCloudCollectionData('bk_attendance_history', targetSchoolId);
}

/**
 * Legacy lookup deprecated: authentication uses Firebase Auth + Firestore users/{uid}.
 */
export async function searchCloudCounselor(
  _inputUser: string, 
  _inputPass: string
): Promise<{ counselor: any; schoolConfig?: SchoolConfig; schoolId: string } | null> {
  return null;
}

/**
 * Submit or save a new account registration (pengajuan akun baru) to cloud in real-time
 */
export async function saveAccountRequestToCloud(
  account: Counselor & { username?: string; password?: string },
  schoolConfig?: SchoolConfig
): Promise<void> {
  if (!account || !account.id) return;

  const targetSchoolId = account.schoolId ? sanitizeSchoolId(account.schoolId) : getActiveSchoolId();

  // 1. ALWAYS cache locally first under bk_all_account_requests and target school counselors
  // This guarantees zero data loss even if Firestore is offline or throttled
  try {
    const rawAll = localStorage.getItem('bk_all_account_requests');
    const allPending: any[] = rawAll ? JSON.parse(rawAll) : [];
    const filtered = allPending.filter((c) => c.id !== account.id);
    filtered.push({ ...account, schoolId: targetSchoolId });
    localStorage.setItem('bk_all_account_requests', JSON.stringify(filtered));

    // Also save into school-partitioned counselor storage
    const existingCounselors = loadSchoolData<any[]>('bk_counselors', [], targetSchoolId);
    const updated = [...existingCounselors.filter((c) => c.id !== account.id), account];
    saveSchoolData('bk_counselors', updated, targetSchoolId);

    // Notify local UI immediately
    window.dispatchEvent(
      new CustomEvent('bk_account_requests_updated', {
        detail: { requests: filtered, account, schoolId: targetSchoolId },
      })
    );
    window.dispatchEvent(
      new CustomEvent('bk_realtime_sync', {
        detail: { key: 'bk_counselors', data: updated, schoolId: targetSchoolId },
      })
    );
    window.dispatchEvent(new Event('storage'));
  } catch (localErr) {
    console.warn('Local caching for account request error:', localErr);
  }

  // 2. Try writing to Firestore Cloud
  try {
    if (isQuotaExceeded) {
      await resetQuotaState();
    }
    await ensureFirebaseAuth();
    notifyCloudStatusChange('syncing');

    // Save to global account_requests collection
    const reqDocRef = doc(db, 'account_requests', account.id);
    await setDoc(reqDocRef, { ...account, schoolId: targetSchoolId }, { merge: true });

    // Save directly to the target school's counselors collection
    const schoolDocRef = getSchoolDocRef('counselors', account.id, targetSchoolId);
    await setDoc(schoolDocRef, { ...account, schoolId: targetSchoolId }, { merge: true });

    // Register school config to schools_registry if provided
    if (schoolConfig) {
      await registerSchoolToCloud(schoolConfig, targetSchoolId);
    }

    notifyCloudStatusChange('connected');
  } catch (err) {
    if (!checkAndHandleQuotaError(err)) {
      console.warn('Could not write account request to Firestore cloud:', err);
    }
  }
}

/**
 * Update an account request in cloud (e.g. Approved / Rejected by Admin)
 */
export async function updateAccountRequestInCloud(account: Counselor): Promise<void> {
  if (!account || !account.id) return;

  const cleanNpsn = account.schoolNpsn ? String(account.schoolNpsn).replace(/[^0-9a-zA-Z]/g, '') : '';
  const targetSchoolId = (cleanNpsn ? sanitizeSchoolId(cleanNpsn) : '') || 
                         (account.schoolId ? sanitizeSchoolId(account.schoolId) : getActiveSchoolId());

  const enrichedAccount: Counselor = {
    ...account,
    schoolId: targetSchoolId,
    schoolNpsn: cleanNpsn || account.schoolNpsn
  };

  // 1. Update local cache immediately
  try {
    const rawAll = localStorage.getItem('bk_all_account_requests');
    let allPending: any[] = rawAll ? JSON.parse(rawAll) : [];
    if (enrichedAccount.approvalStatus === 'approved') {
      allPending = allPending.filter((c) => c.id !== account.id);
    } else {
      allPending = allPending.map((c) => (c.id === account.id ? enrichedAccount : c));
    }
    localStorage.setItem('bk_all_account_requests', JSON.stringify(allPending));

    // Update target school's counselors
    const existingCounselors = loadSchoolData<any[]>('bk_counselors', [], targetSchoolId);
    const exists = existingCounselors.some(c => c.id === account.id);
    const updated = exists
      ? existingCounselors.map(c => c.id === account.id ? enrichedAccount : c)
      : [...existingCounselors, enrichedAccount];
    saveSchoolData('bk_counselors', updated, targetSchoolId);

    // Also update current active school cache if present
    const activeSchoolId = getActiveSchoolId();
    if (targetSchoolId !== activeSchoolId) {
      const activeCounselors = loadSchoolData<any[]>('bk_counselors', [], activeSchoolId);
      if (activeCounselors.some(c => c.id === account.id)) {
        const updatedActive = activeCounselors.map(c => c.id === account.id ? enrichedAccount : c);
        saveSchoolData('bk_counselors', updatedActive, activeSchoolId);
      }
    }

    window.dispatchEvent(new CustomEvent('bk_account_requests_updated', { detail: { requests: allPending, account: enrichedAccount, schoolId: targetSchoolId } }));
    window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: 'bk_counselors', data: updated, schoolId: targetSchoolId } }));
    window.dispatchEvent(new Event('storage'));
  } catch (localErr) {}

  // 2. Update Firestore
  try {
    if (isQuotaExceeded) await resetQuotaState();
    await ensureFirebaseAuth();
    notifyCloudStatusChange('syncing');

    // Update global account_requests
    const reqDocRef = doc(db, 'account_requests', account.id);
    await setDoc(reqDocRef, enrichedAccount, { merge: true });

    // Update target school's counselors
    const schoolDocRef = getSchoolDocRef('counselors', account.id, targetSchoolId);
    await setDoc(schoolDocRef, enrichedAccount, { merge: true });

    // Register school in schools_registry if provided
    if (account.schoolName || cleanNpsn) {
      const schoolRegRef = doc(db, 'schools_registry', targetSchoolId);
      setDoc(schoolRegRef, {
        schoolId: targetSchoolId,
        schoolName: account.schoolName || 'Sekolah Terdaftar',
        npsn: cleanNpsn || '',
        updatedAt: new Date().toISOString()
      }, { merge: true }).catch(() => {});
    }

    notifyCloudStatusChange('connected');
  } catch (err) {
    if (!checkAndHandleQuotaError(err)) {
      console.error('Failed to update account request in cloud:', err);
    }
  }
}

/**
 * Delete an account request from cloud
 */
export async function deleteAccountRequestFromCloud(accountId: string, schoolId?: string): Promise<void> {
  if (!accountId) return;

  registerDeletedId(accountId);
  const targetSchoolId = schoolId ? sanitizeSchoolId(schoolId) : getActiveSchoolId();

  // 1. Update local cache
  try {
    const rawAll = localStorage.getItem('bk_all_account_requests');
    if (rawAll) {
      const allPending: any[] = JSON.parse(rawAll);
      localStorage.setItem('bk_all_account_requests', JSON.stringify(allPending.filter(c => c.id !== accountId)));
    }

    const existing = loadSchoolData<any[]>('bk_counselors', [], targetSchoolId);
    const updated = existing.filter(c => c.id !== accountId);
    saveSchoolData('bk_counselors', updated, targetSchoolId);

    window.dispatchEvent(new CustomEvent('bk_account_requests_updated', { detail: { deletedId: accountId, schoolId: targetSchoolId } }));
    window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: 'bk_counselors', data: updated, schoolId: targetSchoolId } }));
    window.dispatchEvent(new Event('storage'));
  } catch (localErr) {}

  // 2. Delete from Firestore
  try {
    if (isQuotaExceeded) await resetQuotaState();
    await ensureFirebaseAuth();
    notifyCloudStatusChange('syncing');

    // Delete from global account_requests
    const reqDocRef = doc(db, 'account_requests', accountId);
    await deleteDoc(reqDocRef);

    // Delete from target school's counselors
    const schoolDocRef = getSchoolDocRef('counselors', accountId, targetSchoolId);
    await deleteDoc(schoolDocRef);

    notifyCloudStatusChange('connected');
  } catch (err) {
    if (!checkAndHandleQuotaError(err)) {
      console.error('Failed to delete account request from cloud:', err);
    }
  }
}

/**
 * Comprehensive fetcher for all pending account registration requests across Firestore
 * Pure read operation without circular writes or quota leaks
 */
export async function fetchAllPendingAccountRequestsFromCloud(): Promise<Counselor[]> {
  const deletedSet = new Set(getDeletedIds());
  const map = new Map<string, Counselor>();

  // 1. Read from local cache first (guarantees instantaneous response)
  try {
    const rawAll = localStorage.getItem('bk_all_account_requests');
    if (rawAll) {
      const localList: Counselor[] = JSON.parse(rawAll);
      localList.forEach(c => {
        if (c && c.id && !deletedSet.has(String(c.id)) && c.approvalStatus === 'pending') {
          map.set(String(c.id), c);
        }
      });
    }

    // Check current school counselors cache as well
    const curCounselors = loadSchoolData<Counselor[]>('bk_counselors', []);
    curCounselors.forEach(c => {
      if (c && c.id && !deletedSet.has(String(c.id)) && c.approvalStatus === 'pending') {
        if (!map.has(String(c.id))) {
          map.set(String(c.id), c);
        }
      }
    });
  } catch (e) {}

  // 2. Query Firestore account_requests collection cleanly (zero write-backs)
  try {
    if (!isQuotaExceeded) {
      const colRef = collection(db, 'account_requests');
      const snap = await getDocs(colRef);
      snap.forEach((d) => {
        const item = { id: d.id, ...d.data() } as any;
        if (item && item.id && !deletedSet.has(String(item.id))) {
          if (item.approvalStatus === 'pending') {
            const cleanNpsn = item.schoolNpsn ? String(item.schoolNpsn).replace(/[^0-9a-zA-Z]/g, '') : '';
            const properSchoolId = cleanNpsn ? sanitizeSchoolId(cleanNpsn) : (item.schoolId || getActiveSchoolId());
            const sanitized: Counselor = {
              ...item,
              schoolId: properSchoolId,
              schoolNpsn: cleanNpsn || item.schoolNpsn,
              allowedClasses: Array.isArray(item.allowedClasses) ? item.allowedClasses : [],
              role: item.role || 'Guru Pembimbing BK',
              nip: item.nip || '-',
              avatar: item.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=120'
            };
            map.set(String(item.id), sanitized);
          }
        }
      });
    }
  } catch (e) {
    if (!checkAndHandleQuotaError(e)) {
      console.warn('Could not read account_requests directly:', e);
    }
  }

  const result = Array.from(map.values());
  try {
    localStorage.setItem('bk_all_account_requests', JSON.stringify(result));
  } catch (e) {}

  return result;
}

export function listenToAccountRequests(callback: (requests: Counselor[]) => void): () => void {
  let active = true;

  fetchAllPendingAccountRequestsFromCloud()
    .then((initialRequests) => {
      if (active) callback(initialRequests);
    })
    .catch(() => {});

  const handleLocalUpdate = () => {
    if (!active) return;
    fetchAllPendingAccountRequestsFromCloud()
      .then((reqs) => {
        if (active) callback(reqs);
      })
      .catch(() => {});
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('bk_account_requests_updated', handleLocalUpdate);
  }

  return () => {
    active = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('bk_account_requests_updated', handleLocalUpdate);
    }
  };
}

/**
 * Fetch list of all registered schools from cloud registry
 */
export async function fetchCloudRegisteredSchools(): Promise<SchoolConfig[]> {
  if (isQuotaExceeded) return getRegisteredSchools();
  try {
    const regCol = collection(db, 'schools_registry');
    const snap = await getDocs(regCol);
    const cloudSchools: SchoolConfig[] = [];
    snap.forEach(d => {
      const data = d.data() as SchoolConfig;
      if (data && data.schoolName && d.id !== 'sch_uptd_spf_smp_negeri_2_susuka') {
        cloudSchools.push({ ...data, schoolId: sanitizeSchoolId(data.schoolId || d.id) });
      }
    });

    // Also collect any registered schools from account_requests
    try {
      const reqCol = collection(db, 'account_requests');
      const reqSnap = await getDocs(reqCol);
      reqSnap.forEach(d => {
        const reqData = d.data() as any;
        if (reqData && reqData.schoolName && (reqData.schoolNpsn || reqData.schoolId)) {
          const cleanNpsn = reqData.schoolNpsn ? String(reqData.schoolNpsn).replace(/[^0-9a-zA-Z]/g, '') : '';
          const sId = cleanNpsn ? sanitizeSchoolId(cleanNpsn) : sanitizeSchoolId(reqData.schoolId || '');
          if (sId && sId !== 'sch_uptd_spf_smp_negeri_2_susuka') {
            if (!cloudSchools.some(s => s.schoolId === sId || (s.npsn && s.npsn === cleanNpsn))) {
              cloudSchools.push({
                schoolId: sId,
                schoolName: reqData.schoolName,
                npsn: cleanNpsn || '',
                schoolAddress: reqData.schoolAddress || 'Alamat Sekolah Terdaftar',
                principalName: reqData.principalName || 'Kepala Sekolah',
                principalNip: reqData.principalNip || '-',
                governmentName: 'PEMERINTAH KABUPATEN / KOTA',
                departmentName: 'DINAS PENDIDIKAN'
              });
            }
          }
        }
      });
    } catch (reqErr) {}

    if (cloudSchools.length > 0) {
      saveRegisteredSchools(cloudSchools);
      return getRegisteredSchools();
    }
  } catch (err) {
    console.warn('Could not fetch cloud schools registry:', err);
  }
  return getRegisteredSchools();
}

/**
 * One-time server read for a single collection scoped strictly by schoolId (`getDocsFromServer`).
 */
export async function fetchCollectionFallbackOnce(
  colName: string,
  schoolId?: string,
  maxDocs?: number
): Promise<any[]> {
  const currentSchoolId = resolveQuerySchoolId(schoolId);
  if (!currentSchoolId) {
    return [];
  }
  const canonicalCols = getCanonicalRootCollections(colName);
  const resolvedCol = canonicalCols[0] || colName;
  const dedupeKey = `${currentSchoolId}_${resolvedCol}_${maxDocs || 'all'}`;

  const existingPromise = inFlightFallbackFetches.get(dedupeKey);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    try {
      await ensureFirebaseAuth();
      await ensureFirestoreNetworkOnline();

      const localKeys = Object.entries(SYNC_MAP)
        .filter(([, mappedCol]) => mappedCol === resolvedCol)
        .map(([k]) => k);
      const effectiveLocalKeys = localKeys.length > 0 ? localKeys : [`bk_${resolvedCol}`];

      const deletedSet = new Set(getDeletedIds());
      const docMap = new Map<string, any>();

      const ingestSnap = (snap: any) => {
        snap.forEach((d: any) => {
          const item = { id: d.id, ...d.data() } as any;
          if (!item || !isValidDeleteId(item.id)) return;
          const rid = String(item.id).trim();
          if (item.isDeleted === true) {
            registerDeletedId(rid);
            docMap.delete(rid);
            return;
          }
          if (deletedSet.has(rid)) return;
          if (!isDummyRecord(item, effectiveLocalKeys[0]) && extractRecordSchoolId(item) === currentSchoolId) {
            docMap.set(rid, normalizeRecordOnRead(resolvedCol, item));
          } else if (!isDummyRecord(item, effectiveLocalKeys[0]) && d.ref?.path?.startsWith(`schools/${currentSchoolId}/`)) {
            const rawDocSid = extractRecordSchoolId(item);
            if (!rawDocSid || rawDocSid === currentSchoolId) {
              docMap.set(rid, normalizeRecordOnRead(resolvedCol, { ...item, schoolId: currentSchoolId }));
            }
          }
        });
      };

      const subQ = maxDocs
        ? query(getSchoolColRef(resolvedCol, currentSchoolId), limit(maxDocs))
        : getSchoolColRef(resolvedCol, currentSchoolId);

      const rootAliases = Array.from(new Set([resolvedCol, ...getReadRootCollections(colName)]));
      const primaryRootCol = rootAliases[0];
      const buildRootQ = (rc: string) =>
        maxDocs
          ? query(collection(db, rc), where('schoolId', '==', currentSchoolId), limit(maxDocs))
          : query(collection(db, rc), where('schoolId', '==', currentSchoolId));

      try {
        const primarySnap = await getDocs(buildRootQ(primaryRootCol));
        if (!primarySnap.empty) ingestSnap(primarySnap);
      } catch {}

      try {
        const subSnap = await getDocs(subQ);
        if (!subSnap.empty) ingestSnap(subSnap);
      } catch {}

      if (docMap.size === 0 && rootAliases.length > 1) {
        for (const aliasCol of rootAliases.slice(1)) {
          try {
            const aliasSnap = await getDocs(buildRootQ(aliasCol));
            if (!aliasSnap.empty) ingestSnap(aliasSnap);
          } catch {}
        }
      }

      const rawDocs = Array.from(docMap.values());
      let primarySorted: any[] = rawDocs;
      effectiveLocalKeys.forEach((lk, idx) => {
        let sortedDocs = sortCollectionData(lk, rawDocs, currentSchoolId);
        if (lk === 'bk_logs' && sortedDocs.length > 80) {
          sortedDocs = sortedDocs.slice(0, 80);
        }
        if (idx === 0) primarySorted = sortedDocs;
        const cacheKey = `${currentSchoolId}_${lk}`;
        const remoteStr = JSON.stringify(sortedDocs);
        if (lastSavedRemoteMap[cacheKey] !== remoteStr) {
          lastSavedRemoteMap[cacheKey] = remoteStr;
          setCloudCollectionData(lk, sortedDocs, currentSchoolId);
          if (lk === 'bk_attendance_history' && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('bk_attendance_history_changed', { detail: sortedDocs }));
          }
          broadcastRealtimeChange({
            type: 'sync',
            key: lk,
            data: sortedDocs,
            schoolId: currentSchoolId,
          });
        }
      });

      if (!maxDocs) {
        markCollectionLoaded(currentSchoolId, resolvedCol);
      }
      return primarySorted;
    } catch (err) {
      checkAndHandleQuotaError(err);
      return getCloudCollectionData(
        Object.entries(SYNC_MAP).find(([, c]) => c === resolvedCol)?.[0] || `bk_${resolvedCol}`,
        currentSchoolId
      );
    } finally {
      inFlightFallbackFetches.delete(dedupeKey);
    }
  })();

  inFlightFallbackFetches.set(dedupeKey, task);
  return task;
}

/**
 * Hitung jumlah siswa di server (`getCountFromServer`) tanpa mengunduh 595 dokumen sekaligus.
 */
export async function fetchServerStudentCountForSchool(
  schoolIdInput?: string,
  assignedClasses?: string[]
): Promise<{ totalStudents: number; assignedStudents?: number }> {
  const sid = resolveQuerySchoolId(schoolIdInput);
  if (!sid) {
    return { totalStudents: 0, assignedStudents: undefined };
  }
  try {
    await ensureFirebaseAuth();
    const [rootTotalRes, rootDelRes, subTotalRes, subDelRes] = await Promise.allSettled([
      getCountFromServer(query(collection(db, 'students'), where('schoolId', '==', sid))),
      getCountFromServer(query(collection(db, 'students'), where('schoolId', '==', sid), where('isDeleted', '==', true))),
      getCountFromServer(collection(db, 'schools', sid, 'students')),
      getCountFromServer(query(collection(db, 'schools', sid, 'students'), where('isDeleted', '==', true))),
    ]);

    const rootTotal = rootTotalRes.status === 'fulfilled' ? rootTotalRes.value.data().count : 0;
    const rootDel = rootDelRes.status === 'fulfilled' ? rootDelRes.value.data().count : 0;
    const subTotal = subTotalRes.status === 'fulfilled' ? subTotalRes.value.data().count : 0;
    const subDel = subDelRes.status === 'fulfilled' ? subDelRes.value.data().count : 0;

    const totalStudents = Math.max(Math.max(0, rootTotal - rootDel), Math.max(0, subTotal - subDel));
    let assignedStudents: number | undefined = undefined;

    if (Array.isArray(assignedClasses) && assignedClasses.length > 0) {
      const cleanClasses = expandClassFilterVariants(assignedClasses);
      if (cleanClasses.length > 0 && cleanClasses.length <= 30) {
        try {
          const [aRoot, aRootDel] = await Promise.all([
            getCountFromServer(
              query(collection(db, 'students'), where('schoolId', '==', sid), where('class', 'in', cleanClasses))
            ),
            getCountFromServer(
              query(collection(db, 'students'), where('schoolId', '==', sid), where('class', 'in', cleanClasses), where('isDeleted', '==', true))
            ).catch(() => ({ data: () => ({ count: 0 }) }))
          ]);
          const cnt = Math.max(0, aRoot.data().count - aRootDel.data().count);
          if (cnt > 0 || totalStudents === 0) {
            assignedStudents = cnt;
          }
        } catch {
          // Composite index might not exist yet; skip gracefully
        }
      }
    }

    setCachedServerSchoolCounts(sid, { students: totalStudents, assignedStudents });
    return { totalStudents, assignedStudents };
  } catch {
    return { totalStudents: serverSchoolCountsMap[sid]?.students || 0, assignedStudents: serverSchoolCountsMap[sid]?.assignedStudents };
  }
}

export interface StudentsServerPageResult {
  items: any[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  totalCount: number;
  usedFallback?: boolean;
}

/**
 * Paginasi Server-Side Daftar Siswa: 50 siswa per halaman (`limit(50)`, `startAfter`).
 * Tidak pernah menarik seluruh 595 siswa sekaligus saat membuka menu Siswa.
 */
export async function fetchStudentsPageFromServer(params: {
  schoolId?: string;
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
  classFilter?: string;
  assignedClasses?: string[];
}): Promise<StudentsServerPageResult> {
  const sid = resolveQuerySchoolId(params.schoolId);
  if (!sid) {
    return { items: [], lastDoc: null, hasMore: false, totalCount: 0 };
  }
  const pageSize = Math.min(Math.max(params.pageSize || 50, 10), 50);
  await ensureFirebaseAuth();

  const constraints: any[] = [where('schoolId', '==', sid)];
  const trimmedClass = params.classFilter && params.classFilter !== 'all' ? String(params.classFilter).trim() : '';

  const classFilterVariants = trimmedClass ? expandClassFilterVariants([trimmedClass]) : [];
  const assignedVariants = !trimmedClass && Array.isArray(params.assignedClasses) && params.assignedClasses.length > 0
    ? expandClassFilterVariants(params.assignedClasses)
    : [];

  if (classFilterVariants.length > 0) {
    constraints.push(
      classFilterVariants.length === 1
        ? where('class', '==', classFilterVariants[0])
        : where('class', 'in', classFilterVariants)
    );
  } else if (assignedVariants.length > 0) {
    constraints.push(where('class', 'in', assignedVariants));
  }

  let totalCount = serverSchoolCountsMap[sid]?.students || 0;
  try {
    if (!trimmedClass && assignedVariants.length === 0) {
      const cntRes = await fetchServerStudentCountForSchool(sid);
      totalCount = cntRes.totalStudents;
    } else {
      const countQ = constraints.length > 1
        ? query(collection(db, 'students'), ...constraints)
        : query(collection(db, 'students'), where('schoolId', '==', sid));
      const countSnap = await getCountFromServer(countQ);
      totalCount = countSnap.data().count;
    }
  } catch {
    const fallbackCnt = await fetchServerStudentCountForSchool(sid, params.assignedClasses);
    totalCount = params.assignedClasses?.length && fallbackCnt.assignedStudents !== undefined
      ? fallbackCnt.assignedStudents
      : fallbackCnt.totalStudents;
  }

  const deletedSet = new Set(getDeletedIds());
  const parseSnap = (snap: any) => {
    const items: any[] = [];
    snap.docs.forEach((d: any) => {
      const raw = { id: d.id, ...d.data() } as any;
      if (!raw || !isValidDeleteId(raw.id) || raw.isDeleted === true || deletedSet.has(String(raw.id))) return;
      if (isDummyRecord(raw, 'bk_students')) return;
      items.push(normalizeRecordOnRead('students', raw));
    });
    return items;
  };

  try {
    const qArgs: any[] = [...constraints, orderBy('name', 'asc'), limit(pageSize + 1)];
    if (params.cursorDoc) qArgs.splice(qArgs.length - 1, 0, startAfter(params.cursorDoc));
    const snap = await getDocs(query(collection(db, 'students'), ...qArgs));
    let slicedDocs = snap.docs.length > pageSize ? snap.docs.slice(0, pageSize) : snap.docs;
    let hasMore = snap.docs.length > pageSize;

    // Jika root collection kosong pada halaman pertama padahal server total > 0, baca subcollection schools/{sid}/students
    if (slicedDocs.length === 0 && !params.cursorDoc && totalCount > 0) {
      try {
        const subQArgs: any[] = [limit(pageSize + 1)];
        const subSnap = await getDocs(query(collection(db, 'schools', sid, 'students'), ...subQArgs));
        if (!subSnap.empty) {
          hasMore = subSnap.docs.length > pageSize;
          slicedDocs = hasMore ? subSnap.docs.slice(0, pageSize) : subSnap.docs;
        }
      } catch {}
    }

    return {
      items: parseSnap({ docs: slicedDocs }),
      lastDoc: slicedDocs.length > 0 ? slicedDocs[slicedDocs.length - 1] : null,
      hasMore,
      totalCount
    };
  } catch {
    // Fallback without orderBy('name') or without composite index
    try {
      const qNoOrder: any[] = [...constraints, limit(pageSize + 1)];
      if (params.cursorDoc) qNoOrder.splice(qNoOrder.length - 1, 0, startAfter(params.cursorDoc));
      const snap = await getDocs(query(collection(db, 'students'), ...qNoOrder));
      const hasMore = snap.docs.length > pageSize;
      const slicedDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
      return {
        items: parseSnap({ docs: slicedDocs }),
        lastDoc: slicedDocs.length > 0 ? slicedDocs[slicedDocs.length - 1] : null,
        hasMore,
        totalCount,
        usedFallback: true
      };
    } catch {
      const qBase: any[] = [where('schoolId', '==', sid), limit(pageSize + 1)];
      if (params.cursorDoc) qBase.splice(qBase.length - 1, 0, startAfter(params.cursorDoc));
      const snap = await getDocs(query(collection(db, 'students'), ...qBase));
      const hasMore = snap.docs.length > pageSize;
      const slicedDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
      const normalizeClassCmp = (v: string) => String(v || '').replace(/^kelas\s+/i, '').trim().toLowerCase();
      const items = parseSnap({ docs: slicedDocs }).filter((st: any) => {
        if (trimmedClass) return normalizeClassCmp(st.class) === normalizeClassCmp(trimmedClass);
        if (params.assignedClasses && params.assignedClasses.length > 0) {
          return params.assignedClasses.some((ac) => normalizeClassCmp(ac) === normalizeClassCmp(st.class));
        }
        return true;
      });
      return {
        items,
        lastDoc: slicedDocs.length > 0 ? slicedDocs[slicedDocs.length - 1] : null,
        hasMore,
        totalCount,
        usedFallback: true
      };
    }
  }
}

/**
 * Ambil seluruh catatan layanan / pelanggaran / prestasi / home visit milik 1 siswa saat Detail Siswa dibuka.
 */
export async function fetchServicesByStudentNisnSequential(
  student: { id?: string; nisn?: string; nis?: string; name?: string; class?: string },
  schoolIdInput?: string
): Promise<{
  services: any[];
  matchedStage: 'nisn' | 'nis-fallback' | 'collection-fallback' | 'empty';
}> {
  const sid = resolveQuerySchoolId(schoolIdInput);
  if (!sid) {
    return { services: [], matchedStage: 'empty' };
  }
  const rawNisn = String(student?.nisn || student?.nis || '').trim();
  const targetNisn = rawNisn === '-' ? '' : rawNisn;
  const serviceCollections = ['services', 'layanan_bk', 'catatan_layanan', 'counseling', 'layanan'];
  const deletedSet = new Set(getDeletedIds());
  const docMap = new Map<string, any>();

  const collectFromSnap = (snap: any) => {
    if (!snap || snap.empty) return;
    snap.forEach((d: any) => {
      const item = { id: d.id, ...d.data() } as any;
      if (!item || !isValidDeleteId(item.id)) return;
      const rid = String(item.id).trim();
      if (item.isDeleted === true || deletedSet.has(rid)) return;
      if (isDummyRecord(item, 'bk_services')) return;
      const itemSid = extractRecordSchoolId(item);
      if (itemSid && itemSid !== sid) return;
      docMap.set(rid, normalizeRecordOnRead('services', { ...item, schoolId: itemSid || sid }));
    });
  };

  try {
    await ensureFirebaseAuth();
    await ensureFirestoreNetworkOnline();

    let matchedStage: 'nisn' | 'nis-fallback' | 'collection-fallback' | 'empty' = 'empty';

    if (targetNisn) {
      // Langkah A (Utama): query where nisn == targetNisn dan schoolId == sid secara berurutan (hemat target stream)
      for (const col of serviceCollections) {
        try {
          const snap = await getDocs(
            query(collection(db, col), where('schoolId', '==', sid), where('nisn', '==', targetNisn))
          );
          collectFromSnap(snap);
        } catch {}
      }
      try {
        const subSnap = await getDocs(
          query(getSchoolColRef('services', sid), where('schoolId', '==', sid), where('nisn', '==', targetNisn))
        );
        collectFromSnap(subSnap);
      } catch {}
      if (docMap.size > 0) {
        matchedStage = 'nisn';
      }

      // Langkah B (Cadangan): hanya dijalankan jika Langkah A hasilnya 0 -> fallback where nis == targetNisn
      if (docMap.size === 0) {
        for (const col of serviceCollections) {
          try {
            const snap = await getDocs(
              query(collection(db, col), where('schoolId', '==', sid), where('nis', '==', targetNisn))
            );
            collectFromSnap(snap);
          } catch {}
        }
        try {
          const subSnap = await getDocs(
            query(getSchoolColRef('services', sid), where('schoolId', '==', sid), where('nis', '==', targetNisn))
          );
          collectFromSnap(subSnap);
        } catch {}
        if (docMap.size > 0) {
          matchedStage = 'nis-fallback';
        }
      }
    }

    // Juga gabungkan koleksi layanan sekolah untuk layanan kelompok/klasikal yang NISN-nya di array students[] atau belum termigrasi field top-level
    const schoolServices = await fetchCollectionFallbackOnce('services', sid);
    schoolServices.forEach((srv: any) => {
      if (srv?.id && !docMap.has(String(srv.id).trim())) {
        docMap.set(String(srv.id).trim(), srv);
      }
    });
    if (matchedStage === 'empty' && docMap.size > 0) {
      matchedStage = 'collection-fallback';
    }

    return {
      services: Array.from(docMap.values()),
      matchedStage,
    };
  } catch {
    return {
      services: getCloudCollectionData('bk_services', sid),
      matchedStage: 'empty',
    };
  }
}

export async function fetchStudentRecordsFromServer(
  schoolId?: string
): Promise<{
  services: any[];
  violations: any[];
  achievements: any[];
  homeVisits: any[];
}> {
  const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
  await Promise.allSettled([
    fetchCollectionFallbackOnce('services', sid),
    fetchCollectionFallbackOnce('violations', sid),
    fetchCollectionFallbackOnce('achievements', sid),
    fetchCollectionFallbackOnce('home_visits', sid)
  ]);
  return {
    services: getCloudCollectionData('bk_services', sid),
    violations: getCloudCollectionData('bk_violations', sid),
    achievements: getCloudCollectionData('bk_achievements', sid),
    homeVisits: getCloudCollectionData('bk_home_visits', sid),
  };
}

async function pullPengaturanFromServer(schoolId: string): Promise<void> {
  try {
    const snap = await getDoc(doc(db, 'pengaturan', schoolId));
    if (!snap.exists()) return;
    const data = snap.data() as any;
    if (data?.schoolName) {
      const currentCfg = getSchoolConfig(schoolId);
      saveSchoolConfig({ ...currentCfg, ...data, schoolId });
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('bk_school_config_updated'));
    }
    if (Array.isArray(data?.walikelasConfig) && data.walikelasConfig.length > 0) {
      setCloudCollectionData('bk_walikelas_config', data.walikelasConfig, schoolId);
      broadcastRealtimeChange({ type: 'sync', key: 'bk_walikelas_config', data: data.walikelasConfig, schoolId });
    }
    if (Array.isArray(data?.violationRules) && data.violationRules.length > 0) {
      setCloudCollectionData('bk_violation_rules', data.violationRules, schoolId);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bk_violation_rules_changed', { detail: { schoolId, categories: data.violationRules } }));
      }
    }
    if (Array.isArray(data?.parentSummonTemplates)) {
      setCloudCollectionData('bk_parent_summon_templates', data.parentSummonTemplates, schoolId);
      broadcastRealtimeChange({ type: 'sync', key: 'bk_parent_summon_templates', data: data.parentSummonTemplates, schoolId });
    }
    markCollectionLoaded(schoolId, 'pengaturan');
  } catch (e) {
    checkAndHandleQuotaError(e);
  }
}

async function pullTeachersFromServer(schoolId?: string): Promise<TeacherDirectoryEntry[]> {
  try {
    const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
    const snap = await getDocs(collection(db, 'teachers'));
    const list: TeacherDirectoryEntry[] = [];
    snap.forEach((d) => {
      const data = d.data() as any;
      if (!data || data.isDeleted === true) return;
      const docSchool = data.schoolId ? sanitizeSchoolId(data.schoolId) : '';
      if (docSchool && docSchool !== sid) return;
      const rawName = String(data.name || data.nama || data.fullName || data.displayName || '').trim();
      if (!rawName) return;
      list.push({
        id: d.id,
        name: rawName,
        nip: String(data.nip || '').trim() || undefined,
        subject: String(data.subject || data.mapel || '').trim() || undefined,
        phone: String(data.phone || data.telepon || '').trim() || undefined,
        isActive: data.isActive !== false,
        createdAt: data.createdAt,
        role: String(data.role || data.jabatan || data.posisi || data.subject || data.mapel || '').trim() || undefined,
        schoolId: docSchool || undefined,
      });
    });
    cachedTeachersList = list;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bk_teachers_updated', { detail: list }));
    }
    markCollectionLoaded(sid, 'teachers');
    return list;
  } catch {
    return cachedTeachersList;
  }
}

/**
 * Cold Dashboard Sync (< 100 Firestore reads):
 * - 1 read meta/school_{sid}
 * - 1 read pengaturan/{sid}
 * - ~2-4 aggregate reads count students (`getCountFromServer`)
 * - Bounded previews (`limit(25)` violations, `limit(25)` services, `limit(15)` daily_journals)
 */
export async function syncDashboardLightweight(
  schoolIdInput?: string,
  assignedClasses?: string[]
): Promise<void> {
  const sid = resolveQuerySchoolId(schoolIdInput);
  if (!sid) {
    return;
  }
  if (isSuperAdmin(currentAuthCounselorProfile) && !currentAuthCounselorProfile?.schoolId) {
    notifyCloudStatusChange('connected', true);
    return;
  }
  if (isQuotaExceeded) return;

  const existing = inFlightDashboardSyncs.get(sid);
  if (existing) {
    await existing;
    if (
      Array.isArray(assignedClasses) &&
      assignedClasses.length > 0 &&
      typeof serverSchoolCountsMap[sid]?.assignedStudents !== 'number'
    ) {
      await fetchServerStudentCountForSchool(sid, assignedClasses);
    }
    return;
  }

  const run = (async () => {
    notifyCloudStatusChange('syncing');
    try {
      await ensureFirebaseAuth();
      await ensureFirestoreNetworkOnline();

      const [metaRes, , , , fetchedServices] = await Promise.all([
        fetchSchoolMetaServer(sid),
        pullPengaturanFromServer(sid),
        fetchServerStudentCountForSchool(sid, assignedClasses),
        fetchCollectionFallbackOnce('violations', sid, 25),
        fetchCollectionFallbackOnce('services', sid),
        fetchCollectionFallbackOnce('daily_journals', sid, 15),
      ]);

      // Fetch accurate server counts for services & violations using getCountFromServer & full service fetch
      try {
        const [srvCnt, vioCnt] = await Promise.all([
          getCountFromServer(query(collection(db, 'services'), where('schoolId', '==', sid))),
          getCountFromServer(query(collection(db, 'violations'), where('schoolId', '==', sid)))
        ]);
        const resolvedServicesTotal = Math.max(
          Array.isArray(fetchedServices) ? fetchedServices.length : 0,
          srvCnt.data().count
        );
        setCachedServerSchoolCounts(sid, {
          services: resolvedServicesTotal,
          violations: vioCnt.data().count
        });
      } catch {
        if (Array.isArray(fetchedServices)) {
          setCachedServerSchoolCounts(sid, {
            services: fetchedServices.length,
          });
        }
      }

      lastSyncedMetaMsBySchool[sid] = Math.max(metaRes.updatedAtMs || 0, Date.now());
      markCollectionLoaded(sid, 'dashboard');
      notifyCloudStatusChange('connected', true);
    } catch (err: any) {
      if (!checkAndHandleQuotaError(err)) {
        const msg = handleFirestoreError(err, 'list', `schools/${sid}/dashboard`);
        notifyCloudStatusChange('error', false, msg);
      }
    } finally {
      inFlightDashboardSyncs.delete(sid);
    }
  })();

  inFlightDashboardSyncs.set(sid, run);
  return run;
}

const VIEW_COLLECTION_MAP: Record<string, string[]> = {
  dashboard: ['dashboard'],
  'data-siswa': ['students_count'],
  'diagnosa-data': ['students_count', 'services'],
  'layanan-bk': ['services', 'home_visits', 'parent_summons'],
  'tambah-layanan': ['services', 'students'],
  'input-konseling': ['services', 'students'],
  'layanan-konseling': ['services', 'students'],
  konseling: ['services', 'students'],
  'form-layanan': ['services', 'students'],
  riwayat: ['services', 'home_visits'],
  'riwayat-konseling': ['services', 'home_visits'],
  'evaluasi-bk': ['services', 'service_evaluations', 'program_evaluations', 'komitmen_rtl_list'],
  evaluasi: ['services', 'service_evaluations', 'program_evaluations', 'komitmen_rtl_list'],
  prota: ['program_evaluations', 'services'],
  'tindak-lanjut': ['komitmen_rtl_list', 'services', 'service_evaluations'],
  'rujukan-piket': ['violations'],
  rujukan: ['violations'],
  'arsip-pembinaan': ['violations', 'students', 'surat_perjanjian_list', 'kontrak_perilaku_list', 'jurnal_pembinaan_disiplin_list'],
  'arsip-pelanggaran': ['violations', 'students'],
  'arsip-restitusi': ['violations', 'students'],
  pelanggaran: ['violations', 'students'],
  absensi: ['attendance_history', 'students'],
  'jurnal-harian': ['daily_journals', 'teaching_schedule', 'class_teaching_progress', 'attendance_history'],
  'jurnal-bk': ['daily_journals', 'teaching_schedule', 'class_teaching_progress', 'attendance_history'],
  jurnal: ['daily_journals', 'teaching_schedule', 'class_teaching_progress', 'attendance_history'],
  'home-visit': ['home_visits', 'students'],
  homevisit: ['home_visits', 'students'],
  'panggilan-orang-tua': ['parent_summons', 'parent_summon_templates', 'students'],
  'panggilan-ortu': ['parent_summons', 'parent_summon_templates', 'students'],
  panggilan: ['parent_summons', 'parent_summon_templates', 'students'],
  'surat-panggilan': ['parent_summons', 'parent_summon_templates', 'students'],
  apresiasi: ['achievements', 'students'],
  'catat-apresiasi': ['achievements', 'students'],
  'kelola-guru-piket': ['teachers', 'counselors', 'pengaturan'],
  'guru-piket': ['teachers', 'counselors', 'pengaturan'],
  pengaturan: ['pengaturan', 'counselors', 'account_requests', 'walikelas_config', 'violation_rules'],
  lainnya: ['pengaturan', 'counselors', 'sticky_notes', 'logs'],
  akpd: ['akpd_class_sessions', 'students'],
};

let lastActiveViewName = 'dashboard';

/**
 * Lazy-load koleksi server hanya untuk halaman yang sedang dibuka (`getDocsFromServer`).
 */
export async function syncViewDataFromServer(
  viewName: string,
  schoolIdInput?: string,
  force = false,
  assignedClasses?: string[]
): Promise<void> {
  const sid = resolveQuerySchoolId(schoolIdInput);
  if (!sid) {
    return;
  }
  lastActiveViewName = viewName || 'dashboard';

  if (isSuperAdmin(currentAuthCounselorProfile) && !currentAuthCounselorProfile?.schoolId) {
    return;
  }
  if (isQuotaExceeded) return;

  const cols = VIEW_COLLECTION_MAP[lastActiveViewName] || [];
  if (cols.length === 0) return;

  if (cols.includes('dashboard')) {
    const needsAssignedCount =
      Array.isArray(assignedClasses) &&
      assignedClasses.length > 0 &&
      typeof serverSchoolCountsMap[sid]?.assignedStudents !== 'number';
    if (!force && isCollectionLoaded(sid, 'dashboard')) {
      if (needsAssignedCount) {
        await fetchServerStudentCountForSchool(sid, assignedClasses);
      }
      return;
    }
    await syncDashboardLightweight(sid, assignedClasses);
    return;
  }

  const missingCols = force ? cols : cols.filter((c) => !isCollectionLoaded(sid, c));
  if (missingCols.length === 0) return;

  const flightKey = `${sid}:${lastActiveViewName}`;
  const inFlight = inFlightViewSyncs.get(flightKey);
  if (inFlight) return inFlight;

  const run = (async () => {
    notifyCloudStatusChange('syncing');
    try {
      await ensureFirebaseAuth();
      await Promise.all(
        missingCols.map(async (col) => {
          if (col === 'students_count') {
            await fetchServerStudentCountForSchool(sid, assignedClasses);
            markCollectionLoaded(sid, 'students_count');
          } else if (col === 'pengaturan') {
            await pullPengaturanFromServer(sid);
          } else if (col === 'teachers') {
            await pullTeachersFromServer(sid);
          } else if (col === 'account_requests') {
            await fetchAllPendingAccountRequestsFromCloud();
            markCollectionLoaded(sid, 'account_requests');
          } else {
            await fetchCollectionFallbackOnce(col, sid);
          }
        })
      );
      notifyCloudStatusChange('connected', true);
    } catch (err) {
      checkAndHandleQuotaError(err);
      notifyCloudStatusChange('connected');
    } finally {
      inFlightViewSyncs.delete(flightKey);
    }
  })();

  inFlightViewSyncs.set(flightKey, run);
  return run;
}

/**
 * Cek 1 dokumen meta (`meta/school_{sid}`) dahulu sebelum refetch koleksi (`getDocFromServer` = 1 Read).
 */
export async function syncSchoolWithMetaGuard(params?: {
  schoolId?: string;
  force?: boolean;
  viewHint?: string;
  assignedClasses?: string[];
}): Promise<void> {
  const sid = resolveQuerySchoolId(params?.schoolId);
  if (!sid) {
    return;
  }
  if (isSuperAdmin(currentAuthCounselorProfile) && !currentAuthCounselorProfile?.schoolId) {
    notifyCloudStatusChange('connected', true);
    return;
  }
  if (isQuotaExceeded) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    notifyCloudStatusChange('offline', false, 'Perangkat sedang offline');
    return;
  }

  const targetView = params?.viewHint === 'current' || !params?.viewHint
    ? lastActiveViewName
    : params.viewHint;
  lastActiveViewName = targetView;

  if (params?.force) {
    resetLoadedCollections(sid);
    await syncDashboardLightweight(sid, params.assignedClasses);
    if (targetView !== 'dashboard') {
      await syncViewDataFromServer(targetView, sid, true, params.assignedClasses);
    }
    return;
  }

  // 1-Read Meta Check
  const remoteMeta = await fetchSchoolMetaServer(sid);
  const localMetaMs = lastSyncedMetaMsBySchool[sid] || 0;

  if (!isCollectionLoaded(sid, 'dashboard')) {
    await syncDashboardLightweight(sid, params?.assignedClasses);
    if (targetView !== 'dashboard') {
      await syncViewDataFromServer(targetView, sid, false, params?.assignedClasses);
    }
    return;
  }

  if (remoteMeta.updatedAtMs > localMetaMs) {
    resetLoadedCollections(sid);
    await syncDashboardLightweight(sid, params?.assignedClasses);
    if (targetView !== 'dashboard') {
      await syncViewDataFromServer(targetView, sid, true, params?.assignedClasses);
    }
    lastSyncedMetaMsBySchool[sid] = Math.max(remoteMeta.updatedAtMs, Date.now());
  } else {
    // Meta tidak berubah -> hanya muat jika view baru belum pernah dimuat
    await syncViewDataFromServer(targetView, sid, false, params?.assignedClasses);
  }
}

export async function triggerManualCloudRefresh(viewHint?: string, assignedClasses?: string[]): Promise<void> {
  await syncSchoolWithMetaGuard({
    schoolId: getActiveSchoolId(),
    force: true,
    viewHint: viewHint || 'current',
    assignedClasses
  });
}

/**
 * Cleanly stop any leftover sync state & run lightweight meta-guarded server refresh.
 */
export async function reconnectRealtimeFirestoreSync(
  waitMs = 150,
  assignedClasses?: string[]
): Promise<void> {
  if (activeReconnectPromise) return activeReconnectPromise;
  activeReconnectPromise = (async () => {
    try {
      stopRealtimeFirestoreSync();
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      await initRealtimeFirestoreSync(assignedClasses);
    } finally {
      activeReconnectPromise = null;
    }
  })();
  return activeReconnectPromise;
}

/**
 * Initialize lightweight server-backed sync (ZERO bulk onSnapshot listeners).
 */
export async function initRealtimeFirestoreSync(assignedClasses?: string[]): Promise<void> {
  if (isSuperAdmin(currentAuthCounselorProfile) && !currentAuthCounselorProfile?.schoolId) {
    notifyCloudStatusChange('connected', true);
    return;
  }
  if (isQuotaExceeded) return;
  if (activeInitPromise) return activeInitPromise;

  const currentSchoolId = getActiveSchoolId();
  if (!isValidSchoolId(currentSchoolId)) return;
  isSyncingActive = true;

  activeInitPromise = syncDashboardLightweight(currentSchoolId, assignedClasses)
    .finally(() => {
      activeInitPromise = null;
    });

  return activeInitPromise;
}

export interface TeacherDirectoryEntry {
  id: string;
  name: string;
  nip?: string;
  subject?: string;
  phone?: string;
  isActive?: boolean;
  createdAt?: string | number;
  role?: string;
  schoolId?: string;
}

let cachedTeachersList: TeacherDirectoryEntry[] = [];

export function getTeachersFromCloud(schoolId?: string): TeacherDirectoryEntry[] {
  const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
  return cachedTeachersList.filter((t) => !t.schoolId || t.schoolId === sid);
}

export function subscribeTeachers(
  callback: (teachers: TeacherDirectoryEntry[]) => void,
  schoolId?: string
): () => void {
  if (typeof window === 'undefined') return () => {};
  const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
  callback(getTeachersFromCloud(sid));
  const handler = () => {
    callback(getTeachersFromCloud(sid));
  };
  window.addEventListener('bk_teachers_updated', handler);
  return () => {
    window.removeEventListener('bk_teachers_updated', handler);
  };
}

const promotedGuestNamesSession = new Set<string>();

/**
 * Otomatis promosikan guru piket tamu (+ Nama Lain) yang sudah dipakai >= 3x di laporan Piket ke koleksi `teachers`
 */
export async function promoteFrequentGuestTeachers(
  violations: any[],
  schoolId?: string
): Promise<void> {
  if (!Array.isArray(violations) || violations.length === 0 || isQuotaExceeded) return;
  try {
    const counts = new Map<string, { displayName: string; count: number }>();
    violations.forEach((v) => {
      if (!v || v.isDeleted === true) return;
      const via = String(v.reportedVia || '').toLowerCase();
      const src = String(v.source || '').toLowerCase();
      if (!via.includes('piket') && !via.includes('catatan kedisiplinan') && src !== 'link_piket') return;
      const rawRep = String(v.reportedBy || '').trim();
      if (!rawRep) return;
      const key = rawRep.toLowerCase();
      if (key === 'guru piket' || key === 'guru pencatat' || key.includes('absensi')) return;
      const prev = counts.get(key);
      counts.set(key, {
        displayName: prev?.displayName || rawRep,
        count: (prev?.count || 0) + 1,
      });
    });

    const candidates = Array.from(counts.entries()).filter(
      ([key, info]) => info.count >= 3 && !promotedGuestNamesSession.has(key)
    );
    if (candidates.length === 0) return;

    await ensureFirebaseAuth();
    const targetSchoolId = sanitizeSchoolId(schoolId || getActiveSchoolId());
    const snap = await getDocs(collection(db, 'teachers'));
    const existingKeys = new Set<string>();
    snap.forEach((d) => {
      const data = d.data() as any;
      if (!data || data.isDeleted === true) return;
      const n = String(data.name || data.nama || '').trim().toLowerCase();
      if (n) existingKeys.add(n);
    });

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    for (const [key, info] of candidates) {
      promotedGuestNamesSession.add(key);
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      const docId = `tch_guest_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'teachers', docId), {
        id: docId,
        name: info.displayName,
        nip: '',
        subject: 'Guru Pencatat',
        phone: '',
        isActive: true,
        source: 'auto_guest_3x',
        createdAt: nowIso,
        schoolId: targetSchoolId,
        isDeleted: false,
      });
    }
  } catch {
    // Non-blocking best effort
  }
}

/**
 * Force a full pull synchronization from Firestore for all collections of the active school
 * Parallelizes all network requests via Promise.all (<300ms)
 */
export async function forceFullCloudSync(): Promise<void> {
  await syncSchoolWithMetaGuard({
    schoolId: getActiveSchoolId(),
    force: true,
    viewHint: 'current'
  });
}

/**
 * HAPUS CACHE LOKAL & AMBIL ULANG DARI CLOUD (via getDocsFromServer + getCountFromServer, TANPA onSnapshot massal).
 */
export async function clearLocalCacheAndReloadFromCloud(): Promise<{
  success: boolean;
  counts: {
    students: number;
    violations: number;
    services: number;
    homeVisits: number;
    journals: number;
    attendance: number;
    total: number;
  };
  error?: string;
}> {
  const currentSchoolId = getActiveSchoolId();
  notifyCloudStatusChange('syncing');

  if (typeof localStorage !== 'undefined') {
    const dataKeyPrefixes = [
      'bk_students', 'bk_violations', 'bk_cases', 'bk_services', 'bk_counseling',
      'bk_home_visits', 'bk_parent_summons', 'bk_daily_journals', 'bk_attendance_history',
      'bk_achievements', 'bk_student_achievements', 'bk_logs',
      'bk_teaching_schedule', 'bk_class_teaching_progress', 'bk_sticky_notes',
      'bk_program_evaluations', 'bk_service_evaluations',
      'bk_surat_perjanjian_list', 'bk_kontrak_perilaku_list',
      'bk_jurnal_pembinaan_disiplin_list', 'bk_komitmen_rtl_list',
      'bk_walikelas_config', 'bk_violation_rules', 'bk_parent_summon_templates',
      'bk_akpd_class_sessions', 'bk_initial_seeded', 'bk_seeded_',
      'bk_hv_seeded_', 'bk_att_seeded_', 'bk_pending_cloud_queue',
      'bk_deleted_ids', 'bk_trash_', 'bk_hapus_log_',
      'bk_cleared_', 'bk_students_cleared_', 'bk_summons_', 'bk_dummy_students_purged'
    ];
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && dataKeyPrefixes.some((p) => k.startsWith(p))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => {
        try {
          localStorage.removeItem(k);
        } catch {}
      });
    } catch {}
  }

  Object.keys(lastSavedRemoteMap).forEach((k) => delete lastSavedRemoteMap[k]);
  Object.keys(cloudCollectionCache).forEach((k) => delete cloudCollectionCache[k]);
  Object.keys(loggedSnapshotCounts).forEach((k) => delete loggedSnapshotCounts[k]);
  resetLoadedCollections(currentSchoolId);
  stopRealtimeFirestoreSync();

  const counts = {
    students: 0,
    violations: 0,
    services: 0,
    homeVisits: 0,
    journals: 0,
    attendance: 0,
    total: 0
  };

  try {
    await ensureFirebaseAuth();
    const conn = await testConnection();
    if (!conn.ok) {
      const msg = conn.error || 'Tidak dapat terhubung ke server Firebase Firestore';
      notifyCloudStatusChange('error', false, msg);
      return { success: false, counts, error: msg };
    }

    const [stCountRes, srvList, vioList, hvList, jrnList, attList] = await Promise.all([
      fetchServerStudentCountForSchool(currentSchoolId),
      fetchCollectionFallbackOnce('services', currentSchoolId),
      fetchCollectionFallbackOnce('violations', currentSchoolId),
      fetchCollectionFallbackOnce('home_visits', currentSchoolId),
      fetchCollectionFallbackOnce('daily_journals', currentSchoolId),
      fetchCollectionFallbackOnce('attendance_history', currentSchoolId),
      pullPengaturanFromServer(currentSchoolId)
    ]);

    counts.students = stCountRes.totalStudents;
    counts.services = srvList.length;
    counts.violations = vioList.length;
    counts.homeVisits = hvList.length;
    counts.journals = jrnList.length;
    counts.attendance = attList.length;
    counts.total =
      counts.students +
      counts.violations +
      counts.services +
      counts.homeVisits +
      counts.journals +
      counts.attendance;

    lastSyncedMetaMsBySchool[currentSchoolId] = Date.now();
    isSyncingActive = true;
    notifyCloudStatusChange('connected', true);
    return { success: true, counts };
  } catch (err: any) {
    const errMsg = handleFirestoreError(err, 'list', 'clearLocalCacheAndReloadFromCloud');
    notifyCloudStatusChange('error', false, errMsg);
    return { success: false, counts, error: errMsg };
  }
}

/**
 * Clean up subscriptions & in-flight state
 */
export function stopRealtimeFirestoreSync(): void {
  syncGeneration++;
  activeInitPromise = null;
  activeListenerMap.forEach((unsub) => {
    try {
      unsub();
    } catch {}
  });
  activeListenerMap.clear();
  unsubscribes.forEach((unsub) => {
    try {
      unsub();
    } catch {}
  });
  unsubscribes.length = 0;
  isSyncingActive = false;
}

/**
 * Syncs current school workspace datasets to Cloud Firestore without hardcoded credentials.
 */
export async function syncPreviewDataToAuliaAccount(): Promise<{
  success: boolean;
  counts: {
    students: number;
    violations: number;
    services: number;
    achievements: number;
    homeVisits: number;
    attendance: number;
    counselors: number;
  };
  error?: string;
}> {
  const targetSchoolId = getActiveSchoolId();

  try {
    notifyCloudStatusChange('syncing');

    const deletedSet = new Set(getDeletedIds());
    const rawStudents = loadSchoolData<any[]>('bk_students', [], targetSchoolId);
    const currentStudents = Array.isArray(rawStudents)
      ? rawStudents.filter(s => s && s.isDeleted !== true && !deletedSet.has(String(s.id)) && !isDummyRecord(s, 'bk_students'))
      : [];

    const currentViolations = loadSchoolData<any[]>('bk_violations', [], targetSchoolId);
    const currentServices = loadSchoolData<any[]>('bk_services', [], targetSchoolId);
    const currentAchievements = loadSchoolData<any[]>('bk_achievements', [], targetSchoolId);
    const currentHomeVisits = loadSchoolData<any[]>('bk_home_visits', [], targetSchoolId);
    const currentAttendance = loadSchoolData<any[]>('bk_attendance_history', [], targetSchoolId);
    const currentJournals = loadSchoolData<any[]>('bk_daily_journals', [], targetSchoolId);
    const currentCounselors = loadSchoolData<Counselor[]>('bk_counselors', [], targetSchoolId);

    const schoolCfg = getSchoolConfig(targetSchoolId);
    await registerSchoolToCloud(schoolCfg, targetSchoolId);

    await Promise.all([
      saveBulkToFirestore('bk_students', currentStudents, targetSchoolId, false),
      saveBulkToFirestore('bk_violations', currentViolations, targetSchoolId, false),
      saveBulkToFirestore('bk_services', currentServices, targetSchoolId, false),
      saveBulkToFirestore('bk_achievements', currentAchievements, targetSchoolId, false),
      saveBulkToFirestore('bk_home_visits', currentHomeVisits, targetSchoolId, false),
      saveBulkToFirestore('bk_attendance_history', currentAttendance, targetSchoolId, false),
      saveBulkToFirestore('bk_daily_journals', currentJournals, targetSchoolId, false),
    ]);

    broadcastRealtimeChange({ type: 'sync', key: 'bk_students', data: currentStudents, schoolId: targetSchoolId });
    broadcastRealtimeChange({ type: 'sync', key: 'bk_violations', data: currentViolations, schoolId: targetSchoolId });
    broadcastRealtimeChange({ type: 'sync', key: 'bk_services', data: currentServices, schoolId: targetSchoolId });

    notifyCloudStatusChange('connected');

    return {
      success: true,
      counts: {
        students: currentStudents.length,
        violations: currentViolations.length,
        services: currentServices.length,
        achievements: currentAchievements.length,
        homeVisits: currentHomeVisits.length,
        attendance: currentAttendance.length,
        counselors: Array.isArray(currentCounselors) ? currentCounselors.length : 0,
      }
    };
  } catch (err: any) {
    console.error('Error syncing school data to cloud:', err);
    return {
      success: false,
      counts: {
        students: 0,
        violations: 0,
        services: 0,
        achievements: 0,
        homeVisits: 0,
        attendance: 0,
        counselors: 0
      },
      error: err?.message || String(err)
    };
  }
}

/**
 * Format timestamp pengajuan akun sesuai format: "9 Nov 2026 • 15:00 WIB"
 */
export function formatTanggalPengajuan(timestamp: any): string {
  if (!timestamp) return 'Baru Saja';
  let d: Date;
  if (timestamp?.toDate && typeof timestamp.toDate === 'function') {
    d = timestamp.toDate();
  } else if (typeof timestamp === 'number') {
    d = new Date(timestamp);
  } else if (typeof timestamp === 'string') {
    d = new Date(timestamp);
  } else if (timestamp instanceof Date) {
    d = timestamp;
  } else {
    d = new Date();
  }
  if (isNaN(d.getTime())) return String(timestamp);

  const day = d.getDate();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const month = months[d.getMonth()];
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');

  return `${day} ${month} ${year} • ${hours}:${minutes} WIB`;
}

export interface UserAccountDoc {
  id?: string;
  uid?: string;
  name?: string;
  displayName?: string;
  email?: string;
  authEmail?: string;
  username?: string;
  passwordHash?: string;
  passwordSalt?: string;
  nip?: string;
  role?: string;
  jabatan?: string;
  schoolId?: string;
  schoolName?: string;
  schoolNpsn?: string;
  isApproved?: boolean;
  isActive?: boolean;
  isBlocked?: boolean;
  isDeleted?: boolean;
  status?: 'pending' | 'active' | 'rejected';
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  pendingSchoolRequestId?: string;
  createdAt?: any;
  approvedAt?: any;
  approvedBy?: string;
  rejectedAt?: any;
  rejectionReason?: string;
  allowedClasses?: string[];
  assignedClassIds?: string[];
  assignedRombel?: string[];
  counselorId?: string;
  avatar?: string;
  phone?: string;
}

/**
 * Ambil dokumen counselors/{counselorId} untuk sinkronisasi assignedClassIds / assignedRombel
 */
export async function getCounselorDocFromFirestore(
  counselorId: string,
  schoolId?: string | null
): Promise<Partial<UserAccountDoc> | null> {
  if (!counselorId) return null;
  try {
    const cSnap = await getDoc(doc(db, 'counselors', counselorId));
    if (cSnap.exists()) {
      return { id: cSnap.id, ...cSnap.data() } as Partial<UserAccountDoc>;
    }
  } catch {}
  if (schoolId) {
    try {
      const sid = sanitizeSchoolId(schoolId);
      const scSnap = await getDoc(doc(db, 'schools', sid, 'counselors', counselorId));
      if (scSnap.exists()) {
        return { id: scSnap.id, ...scSnap.data() } as Partial<UserAccountDoc>;
      }
    } catch {}
  }
  return null;
}

/**
 * Ambil dokumen users/{uid} langsung dari server Firestore (fallback ke cache jika offline sementara)
 */
export async function getUserDocFromFirestore(uid: string): Promise<UserAccountDoc | null> {
  if (!uid) return null;
  const userRef = doc(db, 'users', uid);
  let docData: UserAccountDoc | null = null;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      docData = { id: snap.id, uid: snap.id, ...snap.data() } as UserAccountDoc;
    }
  } catch (err: any) {
    if (err?.code === 'permission-denied') throw err;
    const snap = await getDocResilient(userRef);
    if (snap && snap.exists()) {
      docData = { id: snap.id, uid: snap.id, ...snap.data() } as UserAccountDoc;
    }
  }

  if (!docData) return null;

  // Fallback check counselors/{counselorId} (e.g. counselors/c1) if assignedClassIds/assignedRombel not yet present on users/{uid}
  const hasUserAssigned =
    (Array.isArray(docData.assignedClassIds) && docData.assignedClassIds.length > 0) ||
    (Array.isArray(docData.assignedRombel) && docData.assignedRombel.length > 0);
  if (!hasUserAssigned) {
    const candidateCounselorId =
      docData.counselorId ||
      (isSuperAdminIdentity({ uid, email: docData.email, username: docData.username }) ? 'c1' : '');
    if (candidateCounselorId) {
      const cMirror = await getCounselorDocFromFirestore(candidateCounselorId, docData.schoolId);
      if (cMirror) {
        const mirrorIds = Array.isArray(cMirror.assignedClassIds) ? cMirror.assignedClassIds : [];
        const mirrorRombel = Array.isArray(cMirror.assignedRombel) ? cMirror.assignedRombel : [];
        const mirrorAllowed = Array.isArray(cMirror.allowedClasses) ? cMirror.allowedClasses : [];
        const merged = mirrorIds.length > 0 ? mirrorIds : mirrorRombel.length > 0 ? mirrorRombel : mirrorAllowed;
        if (merged.length > 0) {
          docData = {
            ...docData,
            assignedClassIds: mirrorIds.length > 0 ? mirrorIds : merged,
            assignedRombel: mirrorRombel.length > 0 ? mirrorRombel : merged,
            allowedClasses: merged
          };
        }
      }
    }
  }

  return docData;
}

/**
 * Real-time listener for pending users in collection `users`
 */
export function listenToPendingUsersQuery(
  schoolIdAdmin: string,
  callback: (users: UserAccountDoc[]) => void
): () => void {
  const currentSchoolId = sanitizeSchoolId(schoolIdAdmin || getActiveSchoolId());
  let isCancelled = false;

  const fetchPending = async () => {
    try {
      const snapshot = await getDocs(collection(db, 'users'));
      if (isCancelled) return;
      const list: UserAccountDoc[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data() as any;
        if (isSuperAdminIdentity({ uid: docSnap.id, email: d.email, authEmail: d.authEmail, username: d.username, role: d.role })) {
          return;
        }
        if (String(d.role || '').toUpperCase() === 'SUPER_ADMIN') {
          return;
        }
        const docSchool = d.schoolId ? sanitizeSchoolId(d.schoolId) : '';
        const matchesSchool =
          docSchool === currentSchoolId ||
          (!docSchool && currentSchoolId === 'sch_20320262');
        const isPending =
          d.status === 'pending' ||
          d.approvalStatus === 'pending' ||
          d.isActive === false ||
          (d.isApproved === false && d.status !== 'rejected' && d.approvalStatus !== 'rejected');

        if (matchesSchool && isPending) {
          list.push({ id: docSnap.id, uid: docSnap.id, ...d } as UserAccountDoc);
        }
      });
      list.sort((a, b) => {
        const timeA = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : new Date(a.createdAt || 0).getTime();
        const timeB = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : new Date(b.createdAt || 0).getTime();
        return timeB - timeA;
      });
      callback(list);
    } catch (e: any) {
      console.warn('listenToPendingUsersQuery fetch error:', e?.message || e);
    }
  };

  void fetchPending();
  const onUpdate = () => { void fetchPending(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('bk_account_requests_updated', onUpdate);
  }

  return () => {
    isCancelled = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('bk_account_requests_updated', onUpdate);
    }
  };
}

/**
 * Event-driven + getDocsFromServer fetcher for ALL users in collection `users` filtered strictly by current school
 */
export function listenToSchoolUsers(
  schoolIdAdmin: string,
  callback: (res: { pending: UserAccountDoc[]; active: UserAccountDoc[]; rejected: UserAccountDoc[]; all: UserAccountDoc[] }) => void
): () => void {
  const currentSchoolId = sanitizeSchoolId(schoolIdAdmin || getActiveSchoolId());
  let isCancelled = false;

  const fetchSchoolUsers = async () => {
    try {
      const snapshot = await getDocs(collection(db, 'users'));
      if (isCancelled) return;
      const all: UserAccountDoc[] = [];
      const pending: UserAccountDoc[] = [];
      const active: UserAccountDoc[] = [];
      const rejected: UserAccountDoc[] = [];

      snapshot.forEach((docSnap) => {
        const d = docSnap.data() as any;
        if (isSuperAdminIdentity({ uid: docSnap.id, email: d.email, authEmail: d.authEmail, username: d.username, role: d.role })) {
          return;
        }
        if (String(d.role || '').toUpperCase() === 'SUPER_ADMIN') {
          return;
        }
        const docSchool = d.schoolId ? sanitizeSchoolId(d.schoolId) : '';
        const matchesSchool =
          docSchool === currentSchoolId ||
          (!docSchool && currentSchoolId === 'sch_20320262');
        if (!matchesSchool) return;

        const item: UserAccountDoc = { id: docSnap.id, uid: docSnap.id, ...d };
        all.push(item);

        const st = String(item.status || item.approvalStatus || '').toLowerCase();
        if (st === 'rejected') {
          rejected.push(item);
        } else if (
          item.isApproved === true &&
          item.isActive !== false &&
          (st === 'active' || st === 'approved' || !st)
        ) {
          active.push(item);
        } else {
          pending.push(item);
        }
      });

      const sortByDate = (arr: UserAccountDoc[]) => {
        return arr.sort((a, b) => {
          const timeA = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : new Date(a.createdAt || 0).getTime();
          const timeB = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : new Date(b.createdAt || 0).getTime();
          return timeB - timeA;
        });
      };

      callback({
        all: sortByDate(all),
        pending: sortByDate(pending),
        active: sortByDate(active),
        rejected: sortByDate(rejected)
      });
    } catch (e: any) {
      console.warn('listenToSchoolUsers fetch error:', e?.message || e);
    }
  };

  void fetchSchoolUsers();
  const onUpdate = () => { void fetchSchoolUsers(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('bk_account_requests_updated', onUpdate);
  }

  return () => {
    isCancelled = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('bk_account_requests_updated', onUpdate);
    }
  };
}

/**
 * Setujui pendaftaran user pada koleksi `users/{uid}` di Firestore
 */
export async function approveUserViaCloudFunction(
  uidToApprove: string,
  schoolId: string,
  approvedByUid?: string
): Promise<{ success: boolean; message: string }> {
  const currentSchoolId = sanitizeSchoolId(schoolId || getActiveSchoolId());

  const userRef = doc(db, 'users', uidToApprove);
  await setDoc(
    userRef,
    {
      isApproved: true,
      isActive: true,
      isBlocked: false,
      status: 'active',
      approvalStatus: 'approved',
      schoolId: currentSchoolId,
      approvedAt: serverTimestamp(),
      approvedBy: approvedByUid || auth.currentUser?.uid || 'admin'
    },
    { merge: true }
  );

  // Sync counselor mirror
  try {
    await setDoc(
      doc(db, 'counselors', uidToApprove),
      {
        isApproved: true,
        isActive: true,
        isBlocked: false,
        status: 'active',
        approvalStatus: 'approved'
      },
      { merge: true }
    );
  } catch {}

  try {
    await setDoc(
      doc(db, 'account_requests', uidToApprove),
      {
        isApproved: true,
        isActive: true,
        status: 'active',
        approvalStatus: 'approved',
        approvedAt: new Date().toISOString()
      },
      { merge: true }
    );
  } catch {}

  try {
    const functions = getFunctions(app);
    const approveUserFn = httpsCallable<{ uidToApprove: string; schoolId: string }, { success: boolean }>(
      functions,
      'approveUser'
    );
    approveUserFn({ uidToApprove, schoolId: currentSchoolId }).catch(() => {});
  } catch {}

  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));

  return {
    success: true,
    message: 'Akun disetujui. Guru sekarang dapat masuk menggunakan username dan kata sandi.'
  };
}

/**
 * Tolak pengajuan akun di Firestore `users/{uid}`
 */
export async function rejectUserInFirestore(
  uidToReject: string,
  schoolId: string,
  reason?: string
): Promise<{ success: boolean; message: string }> {
  const currentSchoolId = sanitizeSchoolId(schoolId || getActiveSchoolId());
  const rejectionReason = reason?.trim() || 'Ditolak oleh Administrator BK';

  const userRef = doc(db, 'users', uidToReject);
  await setDoc(
    userRef,
    {
      isApproved: false,
      isActive: false,
      status: 'rejected',
      approvalStatus: 'rejected',
      schoolId: currentSchoolId,
      rejectedAt: serverTimestamp(),
      rejectionReason
    },
    { merge: true }
  );

  try {
    await setDoc(
      doc(db, 'counselors', uidToReject),
      {
        isApproved: false,
        isActive: false,
        status: 'rejected',
        approvalStatus: 'rejected',
        rejectionReason
      },
      { merge: true }
    );
  } catch {}

  try {
    await setDoc(
      doc(db, 'account_requests', uidToReject),
      {
        isApproved: false,
        isActive: false,
        status: 'rejected',
        approvalStatus: 'rejected',
        rejectionReason
      },
      { merge: true }
    );
  } catch {}

  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));

  return {
    success: true,
    message: 'Permintaan pendaftaran akun telah ditolak.'
  };
}

/**
 * Hapus permanen dokumen user di Firestore `users/{uid}` dan mirror `counselors`
 */
export async function deleteUserInFirestore(
  uidToDelete: string
): Promise<{ success: boolean }> {
  if (!uidToDelete) return { success: false };
  await deleteDoc(doc(db, 'users', uidToDelete));
  try {
    await deleteDoc(doc(db, 'counselors', uidToDelete));
  } catch {}
  try {
    await deleteDoc(doc(db, 'account_requests', uidToDelete));
  } catch {}
  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));
  return { success: true };
}

/**
 * Perbarui profil/role/hak akses user pada koleksi `users/{uid}` tanpa menyimpan kata sandi
 */
export async function updateUserDocInFirestore(
  uid: string,
  updates: Partial<UserAccountDoc>
): Promise<void> {
  if (!uid) return;
  const { password: _ignored, ...safeUpdates } = updates as any;
  await setDoc(
    doc(db, 'users', uid),
    {
      ...safeUpdates,
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );

  // Mirror counselor profile / assignedClassIds / assignedRombel ke counselors/{counselorId} & schools/{sid}/counselors/{counselorId}
  const targetCounselorIds = new Set<string>([uid]);
  if (safeUpdates.counselorId) {
    targetCounselorIds.add(String(safeUpdates.counselorId));
  }
  if (isSuperAdminIdentity({ uid, email: safeUpdates.email, username: safeUpdates.username })) {
    targetCounselorIds.add('c1');
  }

  const mirrorPayload = {
    ...safeUpdates,
    updatedAt: serverTimestamp()
  };

  const mirrorPromises: Promise<any>[] = [];
  targetCounselorIds.forEach(cId => {
    if (!cId) return;
    mirrorPromises.push(
      setDoc(doc(db, 'counselors', cId), mirrorPayload, { merge: true }).catch(() => {})
    );
    if (safeUpdates.schoolId) {
      const sid = sanitizeSchoolId(safeUpdates.schoolId);
      mirrorPromises.push(
        setDoc(doc(db, 'schools', sid, 'counselors', cId), mirrorPayload, { merge: true }).catch(() => {})
      );
    }
  });
  await Promise.all(mirrorPromises);

  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));
}

/**
 * Ambil daftar sekolah AKTIF dari collection `schools` di Firestore
 */
export async function fetchSchoolsCollection(): Promise<SchoolConfig[]> {
  const map = new Map<string, SchoolConfig>();
  const seenNpsns = new Set<string>();
  const seenNames = new Set<string>();

  const normalizeFetchedSchool = (d: any): SchoolConfig | null => {
    const data = d.data() as any;
    if (data.isDeleted === true || data.status === 'pending_school' || data.status === 'rejected') return null;
    const rawNpsn = String(data.npsn || data.schoolNpsn || '').replace(/[^0-9]/g, '').trim();
    const rawDocId = String(d.id || data.schoolId || '').trim();
    const sId = rawDocId ? sanitizeSchoolId(rawDocId) : (rawNpsn.length >= 4 ? `sch_${rawNpsn}` : '');
    if (!sId) return null;
    if (isBlockedTestSchool({ schoolId: sId, schoolName: data.schoolName, npsn: data.npsn })) return null;
    if (isDeprecatedSusukanEntry({ schoolId: sId, schoolName: data.schoolName, npsn: rawNpsn })) return null;
    const resolvedName = String(data.schoolName || data.namaSekolah || '').trim();
    if (!resolvedName) return null;
    const isCanonical = sId === CANONICAL_SCHOOL_ID;
    return {
      schoolId: sId,
      schoolCode: deriveSchoolCode(data, sId),
      schoolName: resolvedName,
      namaSekolah: String(data.namaSekolah || resolvedName).trim(),
      npsn: rawNpsn || (isCanonical ? CANONICAL_NPSN : sId.replace(/^sch_/, '')),
      schoolAddress: data.schoolAddress || (isCanonical ? DEFAULT_SCHOOL_CONFIG.schoolAddress : 'Alamat Sekolah'),
      principalName: data.principalName || (isCanonical ? DEFAULT_SCHOOL_CONFIG.principalName : 'Kepala Sekolah'),
      principalNip: data.principalNip || (isCanonical ? DEFAULT_SCHOOL_CONFIG.principalNip : '-'),
      koordinatorBkName: data.koordinatorBkName || 'Koordinator BK',
      koordinatorBkNip: data.koordinatorBkNip || '-',
      governmentName: data.governmentName || (isCanonical ? DEFAULT_SCHOOL_CONFIG.governmentName : 'PEMERINTAH KABUPATEN / KOTA'),
      departmentName: data.departmentName || (isCanonical ? DEFAULT_SCHOOL_CONFIG.departmentName : 'DINAS PENDIDIKAN'),
      jenjang: data.jenjang || 'SMP',
      statusSekolah: data.statusSekolah || 'Negeri',
      tahunAjaran: data.tahunAjaran || '2024/2025',
      semester: data.semester || 'Ganjil',
      updatedAt: data.updatedAt,
    };
  };

  const addUniqueSchool = (entry: SchoolConfig | null) => {
    if (!entry || !entry.schoolId) return;
    const cleanNpsn = String(entry.npsn || '').replace(/[^0-9]/g, '').trim();
    const normName = normalizeSchoolNameKey(entry.schoolName || entry.namaSekolah);
    if (map.has(entry.schoolId)) return;
    if (cleanNpsn && seenNpsns.has(cleanNpsn)) return;
    if (normName && seenNames.has(normName)) return;
    map.set(entry.schoolId, entry);
    if (cleanNpsn) seenNpsns.add(cleanNpsn);
    if (normName) seenNames.add(normName);
  };

  try {
    const schoolsCol = collection(db, 'schools');
    const snap = await getDocs(schoolsCol);
    snap.forEach((d) => addUniqueSchool(normalizeFetchedSchool(d)));
  } catch (err) {
    console.warn('Could not read collection "schools":', err);
  }

  try {
    const regCol = collection(db, 'schools_registry');
    const snap = await getDocs(regCol);
    snap.forEach((d) => addUniqueSchool(normalizeFetchedSchool(d)));
  } catch {}

  // Ensure canonical SMP Negeri 2 Susukan (NPSN 20320262) is present as fallback ONLY if missing completely
  if (!map.has(CANONICAL_SCHOOL_ID)) {
    map.set(CANONICAL_SCHOOL_ID, {
      ...DEFAULT_SCHOOL_CONFIG,
      schoolId: CANONICAL_SCHOOL_ID,
      npsn: CANONICAL_NPSN,
      schoolName: CANONICAL_SCHOOL_NAME,
      namaSekolah: CANONICAL_SCHOOL_NAME,
    });
  }

  const result = Array.from(map.values());
  saveRegisteredSchools(result);
  return result;
}

export interface FixSchoolNpsnResult {
  success: boolean;
  updatedSchools: number;
  deletedOldSchools: number;
  updatedUserDoc: boolean;
  localFixed: boolean;
  message: string;
}

/**
 * Non-destructive repair ONLY for SMP N 2 Susukan (sch_20320262).
 * NEVER deletes or modifies other registered schools (e.g., sch_20320280).
 */
export async function fixSchoolNpsnTo20320262(): Promise<FixSchoolNpsnResult> {
  const nowIso = new Date().toISOString();
  let updatedSchools = 0;
  let cloudErrorMsg = '';

  enforceCanonicalSchoolCacheRepair();

  try {
    await ensureFirebaseAuth();
    const canonicalPayload: Record<string, any> = {
      id: CANONICAL_SCHOOL_ID,
      schoolId: CANONICAL_SCHOOL_ID,
      npsn: CANONICAL_NPSN,
      schoolNpsn: CANONICAL_NPSN,
      schoolName: 'SMP NEGERI 2 SUSUKAN',
      namaSekolah: 'SMP NEGERI 2 SUSUKAN',
      schoolCode: 'SMPN2SUSUKAN',
      status: 'active',
      isActive: true,
      updatedAt: nowIso,
    };
    await setDoc(doc(db, 'schools', CANONICAL_SCHOOL_ID), canonicalPayload, { merge: true });
    updatedSchools += 1;
    await setDoc(doc(db, 'schools_registry', CANONICAL_SCHOOL_ID), canonicalPayload, { merge: true }).catch(() => {});
  } catch (err: any) {
    cloudErrorMsg = err?.message || err?.code || 'Izin Super Admin diperlukan.';
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bk_school_config_updated'));
  }

  return {
    success: !cloudErrorMsg,
    updatedSchools,
    deletedOldSchools: 0,
    updatedUserDoc: false,
    localFixed: true,
    message: cloudErrorMsg
      ? `Gagal memperbarui dokumen sch_20320262 di Cloud: ${cloudErrorMsg}`
      : 'Dokumen sch_20320262 berhasil dipulihkan menjadi SMP NEGERI 2 SUSUKAN (NPSN 20320262). Sekolah lain tidak diubah.',
  };
}

/**
 * Real-time listener untuk collection `schools` di Firestore (hanya sekolah aktif)
 */
export function listenToSchoolsCollection(callback: (schools: SchoolConfig[]) => void): () => void {
  let isCancelled = false;

  const load = async () => {
    const list = await fetchSchoolsCollection();
    if (!isCancelled) callback(list);
  };
  void load();

  const onCfg = () => { void load(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('bk_school_config_updated', onCfg);
  }

  return () => {
    isCancelled = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('bk_school_config_updated', onCfg);
    }
  };
}

/**
 * Simpan pengajuan pendaftaran sekolah baru ke koleksi `school_requests` dengan status `pending_school`
 * beserta akun pendaftar berstatus `pending` (`role: 'admin'`, `isActive: false`, `isApproved: false`).
 * Sekolah TIDAK langsung masuk ke `schools` aktif dan pendaftar TIDAK bisa login sebelum disetujui SUPER_ADMIN.
 */
export async function submitNewSchoolRegistrationInFirestore(payload: {
  requesterUid?: string;
  schoolName: string;
  npsn: string;
  schoolAddress?: string;
  principalName?: string;
  principalNip?: string;
  requesterName: string;
  requesterNip?: string;
  requesterJabatan?: string;
  username: string;
  email?: string;
  authEmail?: string;
  password: string;
}): Promise<{ requestDoc: SchoolRequestDoc; userDoc: UserAccountDoc }> {
  await ensureFirebaseAuth();

  const cleanNpsn = payload.npsn.trim().replace(/[^0-9]/g, '');
  const cleanSchoolName = payload.schoolName.trim();
  const cleanUsername = normalizeUsername(payload.username);
  const cleanEmail = (payload.email || '').trim().toLowerCase();

  if (!cleanSchoolName || cleanNpsn.length < 6) {
    throw new Error('Nama Sekolah dan NPSN (minimal 6 digit angka) wajib diisi.');
  }
  if (!payload.requesterName.trim() || cleanUsername.length < 3 || payload.password.length < 6) {
    throw new Error('Nama pendaftar, username (min. 3 karakter), dan kata sandi (min. 6 karakter) wajib diisi.');
  }

  if (DEPRECATED_SUSUKAN_NPSNS.has(cleanNpsn)) {
    throw new Error('NPSN 20320123 merupakan data lama SMP Negeri 2 Susukan yang sudah digabung ke NPSN 20320262. Silakan pilih tab "Sekolah Sudah Ada" -> SMP Negeri 2 Susukan.');
  }

  // Enforce global uniqueness for username & email across all schools
  const dupCheck = await checkGlobalUsernameEmailConflict({
    username: cleanUsername,
    email: cleanEmail
  });
  if (dupCheck.usernameTaken) {
    throw new Error('Username ini sudah terdaftar di ELING BK. Silakan gunakan username lain.');
  }
  if (dupCheck.emailTaken) {
    throw new Error('Email ini sudah terdaftar di ELING BK. Silakan gunakan email lain.');
  }

  // Strictly derive schoolId from the registrant's OWN NPSN (e.g. 20320280 -> sch_20320280)
  const schoolId = deriveSchoolIdFromNpsn(cleanNpsn);
  if (!schoolId) {
    throw new Error('Format NPSN tidak valid. Gunakan angka NPSN resmi sekolah Anda.');
  }
  const schoolCode = deriveSchoolCode({ schoolName: cleanSchoolName, npsn: cleanNpsn, schoolId }, schoolId);
  const incomingNameKey = normalizeSchoolNameKey(cleanSchoolName);

  // Guard 1: Check direct document & NPSN + normalized school name query in `schools` and `schools_registry`
  const directSchoolSnap = await getDoc(doc(db, 'schools', schoolId)).catch(() => null);
  if (directSchoolSnap?.exists()) {
    const existingData = directSchoolSnap.data() as any;
    if (existingData.isDeleted !== true && existingData.status !== 'rejected') {
      const existingName = existingData.schoolName || existingData.namaSekolah || schoolId;
      throw new Error(`NPSN ${cleanNpsn} sudah terdaftar atas nama ${existingName}. Silakan pilih tab "Sekolah Sudah Ada" untuk bergabung.`);
    }
  }

  const existingSchools = await fetchSchoolsCollection();
  const duplicateSchool = existingSchools.find((s) => {
    const sNpsn = String(s.npsn || '').replace(/[^0-9]/g, '');
    const sNameKey = normalizeSchoolNameKey(s.schoolName || s.namaSekolah);
    return (
      s.schoolId === schoolId ||
      (cleanNpsn && sNpsn === cleanNpsn) ||
      (incomingNameKey && sNameKey && sNameKey === incomingNameKey)
    );
  });
  if (duplicateSchool) {
    throw new Error(`Sekolah "${duplicateSchool.schoolName}" (NPSN ${duplicateSchool.npsn || cleanNpsn}) sudah terdaftar. Silakan pilih tab "Sekolah Sudah Ada" untuk bergabung.`);
  }

  try {
    const reqSnap = await getDocs(collection(db, 'school_requests'));
    reqSnap.forEach((docSnap) => {
      const rd = docSnap.data() as any;
      const rdNpsn = String(rd.npsn || '').replace(/[^0-9]/g, '');
      const rdId = rd.schoolId ? sanitizeSchoolId(rd.schoolId) : (rdNpsn ? `sch_${rdNpsn}` : '');
      const rdNameKey = normalizeSchoolNameKey(rd.schoolName);
      if (
        (rd.status === 'pending_school' || rd.status === 'pending') &&
        (rdId === schoolId || (rdNpsn && rdNpsn === cleanNpsn) || (incomingNameKey && rdNameKey && rdNameKey === incomingNameKey))
      ) {
        throw new Error(`Pengajuan sekolah "${rd.schoolName || cleanSchoolName}" (NPSN ${rdNpsn || cleanNpsn}) sudah masuk antrian verifikasi Admin Utama.`);
      }
    });
  } catch (checkErr: any) {
    if (checkErr?.message?.includes('antrian verifikasi')) throw checkErr;
  }

  const requesterUid = payload.requesterUid || `usr_${cleanUsername}_${Date.now()}`;
  const requestId = `req_${schoolId}_${Date.now()}`;
  const { passwordHash, passwordSalt } = await hashPassword(payload.password);

  const reqData: Record<string, any> = {
    id: requestId,
    schoolId,
    schoolCode,
    schoolName: cleanSchoolName,
    npsn: cleanNpsn,
    schoolAddress: (payload.schoolAddress || '').trim() || 'Alamat Sekolah',
    principalName: (payload.principalName || '').trim() || 'Kepala Sekolah',
    principalNip: (payload.principalNip || '').trim() || '-',
    status: 'pending_school',
    requesterUid,
    requesterName: payload.requesterName.trim(),
    requesterNip: (payload.requesterNip || '').trim() || '-',
    requesterUsername: cleanUsername,
    requesterEmail: cleanEmail,
    requesterJabatan: (payload.requesterJabatan || '').trim() || 'Admin Sekolah & Koordinator BK',
    applicantUid: requesterUid,
    applicantName: payload.requesterName.trim(),
    applicantNip: (payload.requesterNip || '').trim() || '-',
    applicantUsername: cleanUsername,
    applicantEmail: cleanEmail,
    createdAt: serverTimestamp()
  };

  const userDocData: Record<string, any> = {
    uid: requesterUid,
    id: requesterUid,
    name: payload.requesterName.trim(),
    displayName: payload.requesterName.trim(),
    username: cleanUsername,
    email: cleanEmail,
    authEmail: payload.authEmail || usernameToSyntheticEmail(cleanUsername),
    passwordHash,
    passwordSalt,
    nip: (payload.requesterNip || '').trim() || '-',
    jabatan: (payload.requesterJabatan || '').trim() || 'Admin Sekolah & Koordinator BK',
    role: 'ADMIN_SEKOLAH',
    isApproved: false,
    isActive: false,
    isBlocked: false,
    status: 'pending',
    approvalStatus: 'pending',
    pendingSchoolRequestId: requestId,
    allowedClasses: [],
    schoolId,
    schoolName: cleanSchoolName,
    schoolNpsn: cleanNpsn,
    createdAt: serverTimestamp()
  };

  await setDoc(doc(db, 'school_requests', requestId), reqData);
  await setDoc(doc(db, 'users', requesterUid), userDocData, { merge: true });

  return {
    requestDoc: { ...reqData, createdAt: new Date().toISOString() } as SchoolRequestDoc,
    userDoc: { ...userDocData, createdAt: new Date().toISOString() } as UserAccountDoc
  };
}

/**
 * Real-time listener pengajuan sekolah baru (`school_requests`) khusus SUPER_ADMIN
 */
export function listenToSchoolRequests(
  callback: (requests: SchoolRequestDoc[]) => void
): () => void {
  let cancelled = false;

  const fetchReqs = async () => {
    try {
      const snapshot = await getDocs(collection(db, 'school_requests'));
      if (cancelled) return;
      const list: SchoolRequestDoc[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data() as any;
        list.push({ id: docSnap.id, ...d } as SchoolRequestDoc);
      });
      list.sort((a, b) => {
        const tA = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : new Date(a.createdAt || 0).getTime();
        const tB = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : new Date(b.createdAt || 0).getTime();
        return tB - tA;
      });
      callback(list);
    } catch (err: any) {
      console.warn('listenToSchoolRequests fetch error:', err?.message || err);
    }
  };

  void fetchReqs();
  const onUpdate = () => { void fetchReqs(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('bk_school_config_updated', onUpdate);
    window.addEventListener('bk_account_requests_updated', onUpdate);
  }

  return () => {
    cancelled = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('bk_school_config_updated', onUpdate);
      window.removeEventListener('bk_account_requests_updated', onUpdate);
    }
  };
}

/**
 * Super Admin menyetujui pendaftaran sekolah baru:
 * 1. Membuat dokumen sekolah aktif di `schools` & `schools_registry`
 * 2. Mengaktifkan akun pendaftar di `users` (`role: 'admin'`, `status: 'active'`, `isApproved: true`, `isActive: true`)
 * 3. Mengubah status `school_requests` menjadi `approved`
 */
export async function approveSchoolRequest(
  req: SchoolRequestDoc,
  reviewerUid?: string,
  reviewerName?: string
): Promise<void> {
  await ensureFirebaseAuth();
  const cleanNpsn = String(req.npsn || '').replace(/[^0-9]/g, '').trim();
  if (cleanNpsn.length < 6) {
    throw new Error('NPSN pada pengajuan sekolah tidak valid (minimal 6 digit angka).');
  }
  const cleanSchoolName = String(req.schoolName || '').trim();
  if (!cleanSchoolName) {
    throw new Error('Nama sekolah pada pengajuan tidak boleh kosong.');
  }

  if (DEPRECATED_SUSUKAN_NPSNS.has(cleanNpsn)) {
    throw new Error('NPSN 20320123 adalah duplikat lama SMP Negeri 2 Susukan dan tidak boleh diaktifkan lagi.');
  }

  // Strictly derive schoolId from the request's OWN NPSN — never fallback to sch_20320262
  const schoolId = deriveSchoolIdFromNpsn(cleanNpsn);
  const schoolCode = req.schoolCode || deriveSchoolCode({ schoolName: cleanSchoolName, npsn: cleanNpsn, schoolId }, schoolId);
  const nowIso = new Date().toISOString();
  const reqNameKey = normalizeSchoolNameKey(cleanSchoolName);

  // Safety guard: refuse to overwrite or duplicate ANY existing school by ID, NPSN, or normalized name
  const allSchoolsSnap = await getDocs(collection(db, 'schools'));
  allSchoolsSnap.forEach((docSnap) => {
    const existingData = docSnap.data() as any;
    if (existingData.isDeleted === true || existingData.status === 'rejected') return;
    const existingNpsn = String(existingData.npsn || existingData.schoolNpsn || '').replace(/[^0-9]/g, '').trim();
    const existingNameKey = normalizeSchoolNameKey(existingData.schoolName || existingData.namaSekolah);
    const matchesId = docSnap.id === schoolId;
    const matchesNpsn = Boolean(existingNpsn && existingNpsn === cleanNpsn);
    const matchesName = Boolean(reqNameKey && existingNameKey && existingNameKey === reqNameKey);
    if (matchesId || matchesNpsn || matchesName) {
      throw new Error(
        `Sekolah "${existingData.schoolName || docSnap.id}" (NPSN ${existingNpsn || '-'}) sudah terdaftar aktif. Persetujuan dibatalkan agar tidak terjadi data dobel.`
      );
    }
  });

  const activeSchoolDoc: SchoolConfig = {
    schoolId,
    schoolCode,
    schoolName: cleanSchoolName,
    namaSekolah: cleanSchoolName,
    npsn: cleanNpsn,
    schoolAddress: (req.schoolAddress || '').trim() || 'Alamat Sekolah',
    principalName: (req.principalName || '').trim() || 'Kepala Sekolah',
    principalNip: (req.principalNip || '').trim() || '-',
    governmentName: 'PEMERINTAH KABUPATEN / KOTA',
    departmentName: 'DINAS PENDIDIKAN'
  };

  await setDoc(
    doc(db, 'schools', schoolId),
    {
      ...activeSchoolDoc,
      id: schoolId,
      schoolNpsn: cleanNpsn,
      status: 'active',
      isActive: true,
      approvedBy: reviewerUid || 'SUPER_ADMIN',
      approvedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: nowIso
    }
  );

  await setDoc(
    doc(db, 'schools_registry', schoolId),
    {
      ...activeSchoolDoc,
      id: schoolId,
      schoolNpsn: cleanNpsn,
      status: 'active',
      isActive: true,
      updatedAt: nowIso
    }
  );

  if (req.requesterUid) {
    await setDoc(
      doc(db, 'users', req.requesterUid),
      {
        role: 'ADMIN_SEKOLAH',
        jabatan: req.requesterJabatan || 'Admin Sekolah & Koordinator BK',
        status: 'active',
        approvalStatus: 'approved',
        isApproved: true,
        isActive: true,
        isBlocked: false,
        schoolId,
        npsn: cleanNpsn,
        schoolName: activeSchoolDoc.schoolName,
        namaSekolah: activeSchoolDoc.schoolName,
        schoolNpsn: cleanNpsn,
        approvedAt: serverTimestamp(),
        approvedBy: reviewerUid || 'SUPER_ADMIN'
      },
      { merge: true }
    );

    const safeMirror = {
      id: req.requesterUid,
      uid: req.requesterUid,
      name: req.requesterName,
      username: req.requesterUsername,
      email: req.requesterEmail || '',
      nip: req.requesterNip || '-',
      jabatan: req.requesterJabatan || 'Admin Sekolah & Koordinator BK',
      role: 'ADMIN_SEKOLAH',
      isApproved: true,
      isActive: true,
      isBlocked: false,
      status: 'active',
      approvalStatus: 'approved',
      allowedClasses: [],
      schoolId,
      npsn: cleanNpsn,
      schoolName: activeSchoolDoc.schoolName,
      namaSekolah: activeSchoolDoc.schoolName,
      schoolNpsn: cleanNpsn
    };

    await Promise.all([
      setDoc(doc(db, 'counselors', req.requesterUid), safeMirror, { merge: true }).catch(() => {}),
      setDoc(doc(db, 'schools', schoolId, 'counselors', req.requesterUid), safeMirror, { merge: true }).catch(() => {})
    ]);
  }

  await setDoc(
    doc(db, 'school_requests', req.id),
    {
      schoolId,
      npsn: cleanNpsn,
      status: 'approved',
      reviewedAt: serverTimestamp(),
      reviewedBy: reviewerName || reviewerUid || 'Super Admin'
    },
    { merge: true }
  );

  window.dispatchEvent(new CustomEvent('bk_school_config_updated'));
  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));
}

/**
 * Super Admin menolak pendaftaran sekolah baru
 */
export async function rejectSchoolRequest(
  req: SchoolRequestDoc,
  reason?: string,
  reviewerName?: string
): Promise<void> {
  await ensureFirebaseAuth();
  const rejectionReason = reason?.trim() || 'Ditolak oleh Admin Utama';

  await setDoc(
    doc(db, 'school_requests', req.id),
    {
      status: 'rejected',
      rejectionReason,
      reviewedAt: serverTimestamp(),
      reviewedBy: reviewerName || 'Super Admin'
    },
    { merge: true }
  );

  if (req.requesterUid) {
    await setDoc(
      doc(db, 'users', req.requesterUid),
      {
        status: 'rejected',
        approvalStatus: 'rejected',
        isApproved: false,
        isActive: false,
        rejectionReason,
        rejectedAt: serverTimestamp()
      },
      { merge: true }
    ).catch(() => {});
  }
}

/**
 * Hapus permanen satu sekolah beserta seluruh data, pengguna, guru, siswa, dan pengajuannya dari Firestore & localStorage
 */
export async function deleteSchoolPermanently(schoolIdInput: string): Promise<{ deletedDocs: number }> {
  await ensureFirebaseAuth();
  const cleanId = sanitizeSchoolId(schoolIdInput);
  if (!cleanId || cleanId === 'sch_20320262') {
    throw new Error('Sekolah utama aplikasi tidak dapat dihapus.');
  }

  let deletedDocs = 0;

  const tryDeleteDoc = async (ref: any) => {
    try {
      await deleteDoc(ref);
      deletedDocs++;
    } catch {}
  };

  await Promise.all([
    tryDeleteDoc(doc(db, 'schools', cleanId)),
    tryDeleteDoc(doc(db, 'schools_registry', cleanId)),
    tryDeleteDoc(doc(db, 'pengaturan', cleanId)),
    tryDeleteDoc(doc(db, 'school_requests', cleanId))
  ]);

  const topCollections = [
    'users',
    'counselors',
    'account_requests',
    'students',
    'siswa',
    'teachers',
    'violations',
    'cases',
    'services',
    'counseling',
    'daily_journals',
    'home_visits',
    'parent_summons',
    'attendance_history',
    'student_achievements',
    'achievements',
    'program_evaluations',
    'service_evaluations',
    'school_requests'
  ];

  for (const colName of topCollections) {
    try {
      const snap = await getDocs(collection(db, colName));
      const deletes: Promise<void>[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as any;
        const docSchool = d.schoolId ? sanitizeSchoolId(d.schoolId) : '';
        const docNpsnId = d.npsn ? sanitizeSchoolId(String(d.npsn)) : '';
        const docSchoolNpsnId = d.schoolNpsn ? sanitizeSchoolId(String(d.schoolNpsn)) : '';
        if (docSchool === cleanId || docNpsnId === cleanId || docSchoolNpsnId === cleanId || docSnap.id === cleanId) {
          deletes.push(tryDeleteDoc(doc(db, colName, docSnap.id)));
        }
      });
      await Promise.all(deletes);
    } catch {}
  }

  const subCollections = [
    'students',
    'violations',
    'services',
    'counselors',
    'settings',
    'logs',
    'achievements',
    'home_visits',
    'daily_journals',
    'parent_summons',
    'attendance_history'
  ];
  for (const subCol of subCollections) {
    try {
      const snap = await getDocs(collection(db, 'schools', cleanId, subCol));
      const deletes: Promise<void>[] = [];
      snap.forEach((docSnap) => {
        deletes.push(tryDeleteDoc(doc(db, 'schools', cleanId, subCol, docSnap.id)));
      });
      await Promise.all(deletes);
    } catch {}
  }

  removeSchoolFromLocalStorage(cleanId);
  window.dispatchEvent(new CustomEvent('bk_school_config_updated'));
  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));

  return { deletedDocs };
}

/**
 * Hapus otomatis data uji coba palsu `Smp hihuu` (NPSN `1234` / `sch_1234`) & akun `hihuhihu` / `Hihuu, S.Pd.`
 */
export async function purgeTestHihuuData(): Promise<{ removedCount: number }> {
  await ensureFirebaseAuth();
  let removedCount = 0;

  const isFakeHihuuDoc = (id: string, d: any): boolean => {
    const lid = String(id || '').toLowerCase();
    const sId = String(d?.schoolId || '').toLowerCase();
    const npsn = String(d?.npsn || d?.schoolNpsn || '').replace(/[^0-9a-zA-Z]/g, '').toLowerCase();
    const sName = String(d?.schoolName || '').toLowerCase();
    const uName = String(d?.username || d?.requesterUsername || '').toLowerCase();
    const fullName = String(d?.name || d?.displayName || d?.requesterName || '').toLowerCase();

    return (
      lid.includes('1234') ||
      lid.includes('hihuu') ||
      lid.includes('hihuhihu') ||
      sId === 'sch_1234' ||
      sId === '1234' ||
      npsn === '1234' ||
      sName.includes('hihuu') ||
      uName === 'hihuhihu' ||
      uName.includes('hihuu') ||
      fullName.includes('hihuu')
    );
  };

  const collectionsToClean = [
    'schools',
    'schools_registry',
    'school_requests',
    'users',
    'counselors',
    'account_requests',
    'students',
    'teachers',
    'violations',
    'pengaturan'
  ];

  for (const colName of collectionsToClean) {
    try {
      const snap = await getDocs(collection(db, colName));
      const deletes: Promise<void>[] = [];
      snap.forEach((docSnap) => {
        if (isFakeHihuuDoc(docSnap.id, docSnap.data())) {
          deletes.push(
            deleteDoc(doc(db, colName, docSnap.id))
              .then(() => {
                removedCount++;
              })
              .catch(() => {})
          );
        }
      });
      await Promise.all(deletes);
    } catch {}
  }

  // Subcollections under sch_1234 if present
  const subCols = ['students', 'violations', 'services', 'counselors', 'settings'];
  for (const sc of subCols) {
    try {
      const snap = await getDocs(collection(db, 'schools', 'sch_1234', sc));
      const deletes: Promise<void>[] = [];
      snap.forEach((d) => {
        deletes.push(
          deleteDoc(doc(db, 'schools', 'sch_1234', sc, d.id))
            .then(() => {
              removedCount++;
            })
            .catch(() => {})
        );
      });
      await Promise.all(deletes);
    } catch {}
  }

  removeSchoolFromLocalStorage('sch_1234');
  if (removedCount > 0) {
    window.dispatchEvent(new CustomEvent('bk_school_config_updated'));
    window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));
  }
  return { removedCount };
}

/**
 * Cek keunikan username dan email secara GLOBAL di seluruh sekolah (`users` & `counselors`).
 * Tidak boleh ada dua akun dengan username atau email yang sama di sekolah berbeda.
 */
export async function checkGlobalUsernameEmailConflict(params: {
  username?: string;
  email?: string;
  excludeUid?: string;
}): Promise<{ usernameTaken: boolean; emailTaken: boolean; conflictDoc?: UserAccountDoc }> {
  const cleanUser = params.username ? normalizeUsername(params.username) : '';
  const cleanEmail = params.email ? String(params.email).trim().toLowerCase() : '';
  const excludeUid = params.excludeUid ? String(params.excludeUid).trim() : '';

  if (!cleanUser && !cleanEmail) {
    return { usernameTaken: false, emailTaken: false };
  }

  let usernameTaken = false;
  let emailTaken = false;
  let conflictDoc: UserAccountDoc | undefined;

  const inspectRecord = (id: string, d: any) => {
    const recUid = String(d?.uid || id || '').trim();
    if (excludeUid && (id === excludeUid || recUid === excludeUid)) return;
    if (d?.status === 'rejected' || d?.approvalStatus === 'rejected') return;

    const uName = normalizeUsername(d?.username || '');
    const uEmail = String(d?.email || '').trim().toLowerCase();

    if (cleanUser && uName && uName === cleanUser) {
      usernameTaken = true;
      if (!conflictDoc) conflictDoc = { id, uid: recUid, ...d } as UserAccountDoc;
    }
    if (cleanEmail && uEmail && uEmail === cleanEmail) {
      emailTaken = true;
      if (!conflictDoc) conflictDoc = { id, uid: recUid, ...d } as UserAccountDoc;
    }
  };

  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    usersSnap.forEach((docSnap) => inspectRecord(docSnap.id, docSnap.data()));
  } catch {}

  if (!usernameTaken || !emailTaken) {
    try {
      const counselorsSnap = await getDocs(collection(db, 'counselors'));
      counselorsSnap.forEach((docSnap) => inspectRecord(docSnap.id, docSnap.data()));
    } catch {}
  }

  return { usernameTaken, emailTaken, conflictDoc };
}

/**
 * Cari akun user di Firestore (`users` / `counselors`) berdasarkan username atau email secara GLOBAL.
 * Sengaja TIDAK memprioritaskan sekolah yang sedang terpilih di layar login agar setiap akun
 * selalu mengarah permanen ke sekolah miliknya sendiri.
 */
export async function findUserAccountByUsernameOrEmail(
  identifier: string,
  _ignoredPreferredSchoolId?: string
): Promise<UserAccountDoc | null> {
  const raw = String(identifier || '').trim().toLowerCase();
  if (!raw) return null;
  const cleanUser = normalizeUsername(raw);

  const candidates: UserAccountDoc[] = [];

  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    usersSnap.forEach((docSnap) => {
      const d = docSnap.data() as any;
      const uName = normalizeUsername(d.username || '');
      const uEmail = String(d.email || '').trim().toLowerCase();
      const uAuthEmail = String(d.authEmail || '').trim().toLowerCase();
      const emailPrefix = uEmail ? normalizeUsername(uEmail.split('@')[0]) : '';
      if (
        (uName && (uName === cleanUser || uName === raw)) ||
        (uEmail && uEmail === raw) ||
        (uAuthEmail && uAuthEmail === raw) ||
        (!raw.includes('@') && emailPrefix && emailPrefix === cleanUser)
      ) {
        candidates.push({ id: docSnap.id, uid: docSnap.id, ...d } as UserAccountDoc);
      }
    });
  } catch {}

  if (candidates.length === 0) {
    try {
      const counselorsSnap = await getDocs(collection(db, 'counselors'));
      counselorsSnap.forEach((docSnap) => {
        const d = docSnap.data() as any;
        const uName = normalizeUsername(d.username || '');
        const uEmail = String(d.email || '').trim().toLowerCase();
        if ((uName && uName === cleanUser) || (uEmail && uEmail === raw)) {
          candidates.push({
            id: docSnap.id,
            uid: d.uid || docSnap.id,
            isApproved: d.isApproved !== false && d.approvalStatus !== 'pending' && d.approvalStatus !== 'rejected',
            isActive: d.isActive !== false && d.approvalStatus !== 'pending' && d.approvalStatus !== 'rejected',
            status: d.status || (d.approvalStatus === 'pending' ? 'pending' : 'active'),
            ...d
          } as UserAccountDoc);
        }
      });
    } catch {}
  }

  if (candidates.length === 0) return null;

  // Prioritaskan kecocokan eksak (email penuh atau username penuh), lalu akun aktif/disetujui
  const score = (c: UserAccountDoc): number => {
    let s = 0;
    const uName = normalizeUsername(c.username || '');
    const uEmail = String(c.email || '').trim().toLowerCase();
    if (raw.includes('@') && uEmail === raw) s += 100;
    if (!raw.includes('@') && uName === cleanUser) s += 100;
    if (c.isApproved === true && c.isActive !== false && c.status !== 'pending' && c.status !== 'rejected') s += 20;
    if (c.passwordHash) s += 10;
    if (c.status !== 'rejected' && c.approvalStatus !== 'rejected') s += 5;
    return s;
  };
  candidates.sort((a, b) => score(b) - score(a));
  return candidates[0];
}

/**
 * Verifikasi login Username + Kata Sandi terhadap koleksi `users` / `counselors` secara GLOBAL.
 */
export async function verifyUsernamePasswordInFirestore(
  identifier: string,
  plainPassword: string,
  _ignoredPreferredSchoolId?: string
): Promise<
  | { status: 'ok'; userDoc: UserAccountDoc }
  | { status: 'not_found' | 'wrong_password' | 'pending' | 'rejected' | 'blocked'; userDoc?: UserAccountDoc; message: string }
> {
  const matched = await findUserAccountByUsernameOrEmail(identifier);
  if (!matched) {
    return {
      status: 'not_found',
      message: 'Username atau email tidak ditemukan. Periksa kembali atau daftar akun baru.'
    };
  }

  const validPass = await verifyPasswordAgainstRecord(plainPassword, matched as any);
  if (!validPass) {
    return {
      status: 'wrong_password',
      userDoc: matched,
      message: 'Kata sandi salah. Periksa kembali kata sandi Anda.'
    };
  }

  const accountSchoolLabel = String(
    matched.schoolName ||
    (matched.schoolId ? getSchoolConfig(sanitizeSchoolId(matched.schoolId)).schoolName : '') ||
    'sekolah Anda'
  ).trim();

  if (matched.status === 'rejected' || matched.approvalStatus === 'rejected') {
    return {
      status: 'rejected',
      userDoc: matched,
      message: matched.rejectionReason
        ? `Pendaftaran Anda ditolak: ${matched.rejectionReason}`
        : `Pendaftaran akun Anda ditolak oleh admin ${accountSchoolLabel}.`
    };
  }

  if (matched.isBlocked === true) {
    return {
      status: 'blocked',
      userDoc: matched,
      message: `Akun Anda dinonaktifkan oleh admin ${accountSchoolLabel}.`
    };
  }

  if (
    matched.isActive === false ||
    matched.isApproved !== true ||
    matched.status === 'pending' ||
    matched.approvalStatus === 'pending'
  ) {
    return {
      status: 'pending',
      userDoc: matched,
      message: matched.pendingSchoolRequestId
        ? `Akun Anda menunggu persetujuan Super Admin untuk sekolah ${accountSchoolLabel}.`
        : `Akun Anda masih menunggu persetujuan admin ${accountSchoolLabel}.`
    };
  }

  // Upgrade legacy plaintext password silently if present
  if ((matched as any).password && !matched.passwordHash && matched.uid) {
    try {
      const { passwordHash, passwordSalt } = await hashPassword(plainPassword);
      await setDoc(doc(db, 'users', matched.uid), { passwordHash, passwordSalt }, { merge: true });
    } catch {}
  }

  return { status: 'ok', userDoc: matched };
}

/**
 * Daftarkan akun Username + Kata Sandi ke Firestore `users/{uid}`.
 * Pendaftaran mandiri selalu berstatus `pending` (`role: 'guru_bk'`, `isApproved: false`, `isActive: false`)
 * sampai disetujui oleh Admin Sekolah. Tidak pernah ada auto-admin.
 */
export async function registerUsernameAccountInFirestore(userData: {
  uid?: string;
  name: string;
  username: string;
  password: string;
  email?: string;
  authEmail?: string;
  nip?: string;
  jabatan?: string;
  allowedClasses?: string[];
  schoolId: string;
  schoolName: string;
  schoolNpsn?: string;
  forceActiveRole?: 'ADMIN_SEKOLAH' | 'GURU_BK' | 'admin' | 'guru_bk' | 'guru';
}): Promise<{ userDoc: UserAccountDoc }> {
  await ensureFirebaseAuth();
  if ((userData as any).forceActiveRole === 'SUPER_ADMIN') {
    throw new Error('Role SUPER_ADMIN tidak dapat didaftarkan melalui formulir.');
  }
  const currentSchoolId = sanitizeSchoolId(userData.schoolId || getActiveSchoolId());
  const cleanUsername = normalizeUsername(userData.username);
  const cleanEmail = (userData.email || '').trim().toLowerCase();
  const uid = userData.uid || `usr_${cleanUsername}_${Date.now()}`;
  const isForceActive = Boolean(userData.forceActiveRole);

  // Enforce global uniqueness across all schools
  const dupCheck = await checkGlobalUsernameEmailConflict({
    username: cleanUsername,
    email: cleanEmail,
    excludeUid: userData.uid
  });
  if (dupCheck.usernameTaken) {
    throw new Error('Username ini sudah terdaftar di ELING BK. Gunakan username lain.');
  }
  if (dupCheck.emailTaken) {
    throw new Error('Email ini sudah terdaftar di ELING BK. Gunakan email lain.');
  }

  const { passwordHash, passwordSalt } = await hashPassword(userData.password);
  const role: string = userData.forceActiveRole || 'GURU_BK';
  const isAdminRole = role === 'ADMIN_SEKOLAH' || role === 'admin';

  const userDocData: Record<string, any> = {
    uid,
    id: uid,
    name: userData.name.trim(),
    displayName: userData.name.trim(),
    username: cleanUsername,
    email: (userData.email || '').trim().toLowerCase(),
    authEmail: userData.authEmail || usernameToSyntheticEmail(cleanUsername),
    passwordHash,
    passwordSalt,
    nip: userData.nip?.trim() || '-',
    jabatan:
      userData.jabatan?.trim() ||
      (isAdminRole ? 'Admin Sekolah & Koordinator BK' : 'Guru Pembimbing BK'),
    role,
    isApproved: isForceActive,
    isActive: isForceActive,
    isBlocked: false,
    status: isForceActive ? 'active' : 'pending',
    approvalStatus: isForceActive ? 'approved' : 'pending',
    allowedClasses: Array.isArray(userData.allowedClasses) ? userData.allowedClasses : [],
    schoolId: currentSchoolId,
    schoolName: userData.schoolName,
    schoolNpsn: userData.schoolNpsn || '',
    createdAt: serverTimestamp()
  };

  if (isForceActive) {
    userDocData.approvedAt = serverTimestamp();
    userDocData.approvedBy = auth.currentUser?.uid || 'admin';
  }

  await setDoc(doc(db, 'users', uid), userDocData, { merge: true });

  // Mirror safe counselor profile only when active (or safe mirror without privileges)
  const safeCounselorMirror = {
    id: uid,
    uid,
    name: userDocData.name,
    username: cleanUsername,
    email: userDocData.email,
    nip: userDocData.nip,
    jabatan: userDocData.jabatan,
    role: userDocData.role,
    isApproved: userDocData.isApproved,
    isActive: userDocData.isActive,
    isBlocked: false,
    status: userDocData.status,
    approvalStatus: userDocData.approvalStatus,
    allowedClasses: userDocData.allowedClasses,
    schoolId: currentSchoolId,
    schoolName: userData.schoolName,
    schoolNpsn: userData.schoolNpsn || ''
  };
  await Promise.all([
    setDoc(doc(db, 'counselors', uid), safeCounselorMirror, { merge: true }).catch(() => {}),
    setDoc(doc(db, 'schools', currentSchoolId, 'counselors', uid), safeCounselorMirror, { merge: true }).catch(() => {})
  ]);

  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));

  return {
    userDoc: {
      ...userDocData,
      createdAt: new Date().toISOString()
    } as UserAccountDoc
  };
}

/**
 * Perbarui passwordHash pengguna pada koleksi `users/{uid}` (tanpa pernah menyimpan plaintext password)
 */
export async function updateUserPasswordHashInFirestore(
  uid: string,
  newPlainPassword: string
): Promise<void> {
  if (!uid || !newPlainPassword || newPlainPassword.length < 6) {
    throw new Error('Kata sandi baru minimal 6 karakter.');
  }
  const { passwordHash, passwordSalt } = await hashPassword(newPlainPassword);
  await setDoc(
    doc(db, 'users', uid),
    {
      passwordHash,
      passwordSalt,
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}

/**
 * Buat pendaftaran akun baru ke collection `users/{uid}` di Firestore (untuk login Google / Firebase Auth).
 * Selalu berstatus `pending` (`role: 'guru_bk'`, `isApproved: false`, `isActive: false`) hingga disetujui Admin Sekolah.
 */
export async function createUserRegistrationInFirestore(userData: {
  uid: string;
  name: string;
  email: string;
  username?: string;
  nip?: string;
  jabatan?: string;
  role?: 'guru' | 'guru_bk' | 'GURU_BK' | 'admin' | 'ADMIN_SEKOLAH';
  allowedClasses?: string[];
  schoolId: string;
  schoolName: string;
  schoolNpsn?: string;
}): Promise<{ isPending: boolean }> {
  const currentSchoolId = sanitizeSchoolId(userData.schoolId || getActiveSchoolId());

  const userDocData: Record<string, any> = {
    uid: userData.uid,
    id: userData.uid,
    name: userData.name,
    displayName: userData.name,
    email: userData.email,
    username: normalizeUsername(userData.username || (userData.email ? userData.email.split('@')[0] : userData.name)),
    nip: userData.nip || '-',
    jabatan: userData.jabatan || 'Guru Pembimbing BK',
    role: 'GURU_BK',
    isApproved: false,
    isActive: false,
    isBlocked: false,
    status: 'pending',
    approvalStatus: 'pending',
    allowedClasses: Array.isArray(userData.allowedClasses) ? userData.allowedClasses : [],
    schoolId: currentSchoolId,
    schoolName: userData.schoolName,
    schoolNpsn: userData.schoolNpsn || '',
    createdAt: serverTimestamp()
  };

  const userDocRef = doc(db, 'users', userData.uid);
  await setDoc(userDocRef, userDocData, { merge: true });
  return { isPending: true };
}

/**
 * Preserves each user's OWN schoolId / npsn / schoolName in multi-tenant mode!
 * Only fills missing fields on legacy docs that have NO schoolId AND NO npsn at all.
 */
export async function ensureUserDocSchoolFields(params: {
  uid: string;
  userDoc?: UserAccountDoc | null;
  email?: string | null;
  displayName?: string | null;
  username?: string | null;
}): Promise<{
  schoolId: string;
  npsn: string;
  namaSekolah: string;
  userDoc: UserAccountDoc | null;
}> {
  const uid = String(params.uid || '').trim();
  let currentDoc = params.userDoc ?? null;

  if (uid && !currentDoc) {
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (snap.exists()) {
        currentDoc = { id: snap.id, uid: snap.id, ...(snap.data() as any) } as UserAccountDoc;
      }
    } catch {}
  }

  const existingSchoolId = isValidSchoolId((currentDoc as any)?.schoolId)
    ? sanitizeSchoolId((currentDoc as any).schoolId)
    : '';
  const existingNpsn = String((currentDoc as any)?.schoolNpsn || (currentDoc as any)?.npsn || '')
    .replace(/[^0-9]/g, '')
    .trim();
  const existingName = String((currentDoc as any)?.schoolName || (currentDoc as any)?.namaSekolah || '').trim();

  // Derive target identity from the user's OWN stored fields first!
  const resolvedSchoolId = existingSchoolId
    ? existingSchoolId
    : (existingNpsn.length >= 4 ? `sch_${existingNpsn}` : CANONICAL_SCHOOL_ID);
  const isCanonical = resolvedSchoolId === CANONICAL_SCHOOL_ID;
  const localCfg = getSchoolConfig(resolvedSchoolId);
  const resolvedNpsn =
    existingNpsn ||
    (isCanonical ? CANONICAL_NPSN : (localCfg.npsn || resolvedSchoolId.replace(/^sch_/, '')));
  const resolvedSchoolName =
    existingName ||
    (isCanonical ? CANONICAL_SCHOOL_NAME : (localCfg.schoolName || resolvedSchoolId));

  // Only repair if ANY required field is actually missing or blank — never overwrite another school!
  const needsRepair =
    !currentDoc ||
    !existingSchoolId ||
    !existingNpsn ||
    !existingName;

  const fallbackName = String(
    currentDoc?.name ||
    params.displayName ||
    params.username ||
    (params.email ? String(params.email).split('@')[0] : '') ||
    'Guru BK'
  ).trim().slice(0, 160) || 'Guru BK';
  const fallbackUsername = normalizeUsername(
    currentDoc?.username ||
    params.username ||
    (params.email ? String(params.email).split('@')[0] : '') ||
    uid ||
    'guru_bk'
  ).slice(0, 100) || 'guru_bk';
  const fallbackEmail = String(currentDoc?.email || params.email || '').trim();
  const fallbackRole = String(currentDoc?.role || 'guru_bk').trim();
  const allowedCreateRoles = ['guru', 'guru_bk', 'GURU_BK', 'admin', 'koordinator_bk', 'ADMIN_SEKOLAH', 'SUPER_ADMIN'];
  const safeCreateRole = allowedCreateRoles.includes(fallbackRole) ? fallbackRole : 'guru_bk';

  const patch: Record<string, any> = {
    schoolId: resolvedSchoolId,
    npsn: resolvedNpsn,
    schoolNpsn: resolvedNpsn,
    namaSekolah: resolvedSchoolName,
    schoolName: resolvedSchoolName,
    updatedAt: serverTimestamp(),
  };

  if (uid && needsRepair) {
    try {
      const writePayload = currentDoc
        ? patch
        : {
            uid,
            id: uid,
            name: fallbackName,
            displayName: fallbackName,
            username: fallbackUsername,
            ...(fallbackEmail ? { email: fallbackEmail } : {}),
            role: safeCreateRole,
            isApproved: true,
            isActive: true,
            status: 'approved',
            approvalStatus: 'approved',
            ...patch,
          };
      await setDoc(doc(db, 'users', uid), writePayload, { merge: true });
    } catch (err) {
      console.warn('[AutoRepair] Gagal menulis schoolId ke users/' + uid + ':', err);
    }
  }

  // Only populate auth.currentUser's doc if it is genuinely missing schoolId
  if (auth.currentUser && !auth.currentUser.isAnonymous && auth.currentUser.uid !== uid) {
    try {
      const authUid = auth.currentUser.uid;
      const authSnap = await getDoc(doc(db, 'users', authUid));
      const authData = authSnap.exists() ? (authSnap.data() as any) : null;
      if (!authData || !isValidSchoolId(authData.schoolId)) {
        const authDisplayName = String(auth.currentUser.displayName || fallbackName).trim().slice(0, 160) || 'Guru BK';
        const authUsername = normalizeUsername(
          authData?.username ||
          (auth.currentUser.email ? auth.currentUser.email.split('@')[0] : '') ||
          authUid
        ).slice(0, 100) || authUid;
        const authWritePayload = authData
          ? patch
          : {
              uid: authUid,
              id: authUid,
              name: authDisplayName,
              displayName: authDisplayName,
              username: authUsername,
              ...(auth.currentUser.email ? { email: auth.currentUser.email } : {}),
              role: 'guru_bk',
              isApproved: true,
              isActive: true,
              status: 'approved',
              approvalStatus: 'approved',
              ...patch,
            };
        await setDoc(doc(db, 'users', authUid), authWritePayload, { merge: true });
      }
    } catch {}
  }

  setActiveSchoolId(resolvedSchoolId);

  const mergedDoc: UserAccountDoc | null = currentDoc
    ? ({
        ...currentDoc,
        schoolId: resolvedSchoolId,
        npsn: resolvedNpsn,
        schoolNpsn: resolvedNpsn,
        namaSekolah: resolvedSchoolName,
        schoolName: resolvedSchoolName,
      } as UserAccountDoc)
    : null;

  return {
    schoolId: resolvedSchoolId,
    npsn: resolvedNpsn,
    namaSekolah: resolvedSchoolName,
    userDoc: mergedDoc,
  };
}

/**
 * Pastikan dokumen Super Admin default (`users/{uid}`) tersedia untuk akun yang masuk config SUPER_ADMIN.
 * Jika field schoolId / npsn / namaSekolah kosong, otomatis tulis sch_20320262 / 20320262 / SMP N 2 Susukan ke users/{uid}.
 */
export async function ensureDefaultSuperAdminDoc(
  uid: string,
  email?: string | null,
  displayName?: string | null,
  username?: string | null
): Promise<UserAccountDoc> {
  const cleanEmail = String(email || 'auliasasongko12@guru.smp.belajar.id').trim().toLowerCase();
  const cleanUsername = normalizeUsername(username || (cleanEmail ? cleanEmail.split('@')[0] : 'auliasasongko12'));
  const rawDisplay = String(displayName || '').trim();
  const cleanName =
    rawDisplay && rawDisplay.toLowerCase() !== 'super admin sikap-bk'
      ? rawDisplay.replace(/\s*\(Super Admin\)/gi, '').trim()
      : 'Aulia Aji Sasongko';

  const defaultSuperAdminPayload: Record<string, any> = {
    uid,
    id: uid,
    name: cleanName,
    displayName: cleanName,
    email: cleanEmail,
    username: cleanUsername || 'auliasasongko12',
    nip: '-',
    jabatan: 'Koordinator BK & Administrator Sekolah',
    role: 'Koordinator BK & Administrator Sekolah',
    isSuperAdmin: true,
    schoolId: CANONICAL_SCHOOL_ID,
    npsn: CANONICAL_NPSN,
    schoolNpsn: CANONICAL_NPSN,
    namaSekolah: CANONICAL_SCHOOL_NAME,
    schoolName: CANONICAL_SCHOOL_NAME,
    isApproved: true,
    isActive: true,
    isBlocked: false,
    status: 'active',
    approvalStatus: 'approved',
    allowedClasses: [],
    assignedClassIds: [],
    assignedRombel: [],
    counselorId: 'c1',
    updatedAt: serverTimestamp()
  };

  try {
    const [existingSnap, counselorC1] = await Promise.all([
      getDoc(doc(db, 'users', uid)),
      getCounselorDocFromFirestore('c1', CANONICAL_SCHOOL_ID)
    ]);

    const c1Ids = Array.isArray(counselorC1?.assignedClassIds) ? counselorC1!.assignedClassIds : [];
    const c1Rombel = Array.isArray(counselorC1?.assignedRombel) ? counselorC1!.assignedRombel : [];
    const c1Allowed = Array.isArray(counselorC1?.allowedClasses) ? counselorC1!.allowedClasses : [];
    const c1Effective = c1Ids.length > 0 ? c1Ids : c1Rombel.length > 0 ? c1Rombel : c1Allowed;

    if (!existingSnap.exists()) {
      const initClasses = c1Effective.length > 0 ? c1Effective : [];
      const payloadToCreate = {
        ...defaultSuperAdminPayload,
        allowedClasses: initClasses,
        assignedClassIds: initClasses,
        assignedRombel: initClasses,
        createdAt: serverTimestamp()
      };
      await setDoc(doc(db, 'users', uid), payloadToCreate, { merge: true });
      setActiveSchoolId(CANONICAL_SCHOOL_ID);
      await setDoc(doc(db, 'counselors', 'c1'), {
        id: 'c1',
        uid,
        counselorId: 'c1',
        name: cleanName,
        email: cleanEmail,
        username: cleanUsername || 'auliasasongko12',
        schoolId: CANONICAL_SCHOOL_ID,
        npsn: CANONICAL_NPSN,
        schoolNpsn: CANONICAL_NPSN,
        namaSekolah: CANONICAL_SCHOOL_NAME,
        schoolName: CANONICAL_SCHOOL_NAME,
        allowedClasses: initClasses,
        assignedClassIds: initClasses,
        assignedRombel: initClasses,
        updatedAt: serverTimestamp()
      }, { merge: true }).catch(() => {});
    } else {
      const existingData = existingSnap.data() as any;
      const existingRawName = String(existingData.name || '').trim();
      const resolvedExistingName =
        existingRawName && existingRawName.toLowerCase() !== 'super admin sikap-bk'
          ? existingRawName.replace(/\s*\(Super Admin\)/gi, '').trim()
          : cleanName;

      const uIds = Array.isArray(existingData.assignedClassIds) ? existingData.assignedClassIds : [];
      const uRombel = Array.isArray(existingData.assignedRombel) ? existingData.assignedRombel : [];
      const uAllowed = Array.isArray(existingData.allowedClasses) ? existingData.allowedClasses : [];
      const resolvedAssigned =
        uIds.length > 0 ? uIds :
        uRombel.length > 0 ? uRombel :
        uAllowed.length > 0 ? uAllowed :
        c1Effective;

      const resolvedFixedSchoolId =
        isValidSchoolId(existingData.schoolId) || isValidSchoolId(existingData.schoolNpsn) || isValidSchoolId(existingData.npsn)
          ? resolveImmutableSchoolId({
              schoolId: existingData.schoolId,
              npsn: existingData.npsn,
              schoolNpsn: existingData.schoolNpsn,
              schoolName: existingData.namaSekolah || existingData.schoolName,
            })
          : CANONICAL_SCHOOL_ID;

      const resolvedNpsn =
        String(existingData.npsn || existingData.schoolNpsn || '').trim() ||
        (resolvedFixedSchoolId === CANONICAL_SCHOOL_ID ? CANONICAL_NPSN : '');
      const resolvedSchoolName =
        String(existingData.namaSekolah || existingData.schoolName || '').trim() ||
        (resolvedFixedSchoolId === CANONICAL_SCHOOL_ID ? CANONICAL_SCHOOL_NAME : '');

      // Pastikan counselors/c1 selalu memiliki field assignedClassIds & assignedRombel
      if (!counselorC1 || !Array.isArray(counselorC1.assignedClassIds) || !Array.isArray(counselorC1.assignedRombel)) {
        setDoc(doc(db, 'counselors', 'c1'), {
          id: 'c1',
          uid,
          counselorId: 'c1',
          name: resolvedExistingName,
          email: existingData.email || cleanEmail,
          username: existingData.username || cleanUsername || 'auliasasongko12',
          schoolId: resolvedFixedSchoolId,
          npsn: resolvedNpsn || CANONICAL_NPSN,
          schoolNpsn: resolvedNpsn || CANONICAL_NPSN,
          namaSekolah: resolvedSchoolName || CANONICAL_SCHOOL_NAME,
          schoolName: resolvedSchoolName || CANONICAL_SCHOOL_NAME,
          allowedClasses: resolvedAssigned,
          assignedClassIds: resolvedAssigned,
          assignedRombel: resolvedAssigned,
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {});
      }

      if (
        !isValidSchoolId(existingData.schoolId) ||
        String(existingData.schoolId).trim() !== resolvedFixedSchoolId ||
        !String(existingData.npsn || '').trim() ||
        !String(existingData.schoolNpsn || '').trim() ||
        !String(existingData.namaSekolah || '').trim() ||
        !String(existingData.schoolName || '').trim()
      ) {
        await setDoc(doc(db, 'users', uid), {
          schoolId: resolvedFixedSchoolId,
          npsn: resolvedNpsn,
          schoolNpsn: resolvedNpsn,
          namaSekolah: resolvedSchoolName,
          schoolName: resolvedSchoolName,
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {});
      }

      setActiveSchoolId(resolvedFixedSchoolId);

      return {
        id: uid,
        uid,
        counselorId: existingData.counselorId || 'c1',
        ...existingData,
        schoolId: resolvedFixedSchoolId,
        npsn: resolvedNpsn,
        schoolNpsn: resolvedNpsn,
        namaSekolah: resolvedSchoolName,
        schoolName: resolvedSchoolName,
        name: resolvedExistingName,
        displayName: existingData.displayName && String(existingData.displayName).toLowerCase() !== 'super admin sikap-bk'
          ? existingData.displayName
          : resolvedExistingName,
        email: existingData.email || cleanEmail,
        username: existingData.username || cleanUsername || 'auliasasongko12',
        allowedClasses: resolvedAssigned,
        assignedClassIds: resolvedAssigned,
        assignedRombel: resolvedAssigned,
        isSuperAdmin: existingData.isSuperAdmin ?? true,
        isApproved: existingData.isApproved ?? true,
        isActive: existingData.isActive ?? true,
        isBlocked: existingData.isBlocked ?? false
      } as UserAccountDoc;
    }
  } catch (err) {
    console.warn('[SuperAdmin] Tidak dapat membaca users/{uid}, menggunakan profil sesi fallback:', err);
  }

  setActiveSchoolId(CANONICAL_SCHOOL_ID);
  return {
    ...defaultSuperAdminPayload,
    createdAt: new Date().toISOString()
  } as UserAccountDoc;
}

export interface GlobalSchoolRecord extends SchoolConfig {
  createdAt?: any;
  approvedAt?: any;
  status?: string;
}

/**
 * Real-time listener semua sekolah aktif lengkap dengan tanggal daftar (`createdAt`).
 */
export function listenToActiveSchoolsDetailed(callback: (schools: GlobalSchoolRecord[]) => void): () => void {
  let cancelled = false;

  const fetchSchools = async () => {
    try {
      const snapshot = await getDocs(collection(db, 'schools'));
      if (cancelled) return;
      const map = new Map<string, GlobalSchoolRecord>();
      snapshot.forEach((d) => {
        const data = d.data() as any;
        if (data.isDeleted === true || data.status === 'pending_school' || data.status === 'rejected') return;
        const sId = sanitizeSchoolId(data.schoolId || d.id);
        if (isBlockedTestSchool({ schoolId: sId, schoolName: data.schoolName, npsn: data.npsn })) return;
        if (sId && data.schoolName) {
          map.set(sId, {
            schoolId: sId,
            schoolCode: deriveSchoolCode(data, sId),
            schoolName: data.schoolName,
            npsn: data.npsn || '',
            schoolAddress: data.schoolAddress || 'Alamat Sekolah',
            principalName: data.principalName || 'Kepala Sekolah',
            principalNip: data.principalNip || '-',
            governmentName: data.governmentName || 'PEMERINTAH KABUPATEN / KOTA',
            departmentName: data.departmentName || 'DINAS PENDIDIKAN',
            createdAt: data.createdAt || data.approvedAt || data.updatedAt,
            approvedAt: data.approvedAt,
            status: data.status || 'active'
          });
        }
      });
      if (!map.has('sch_20320262')) {
        map.set('sch_20320262', { ...DEFAULT_SCHOOL_CONFIG, status: 'active' });
      }
      callback(Array.from(map.values()));
    } catch {
      fetchSchoolsCollection().then((list) => {
        if (!cancelled) callback(list.map((s) => ({ ...s, status: 'active' })));
      });
    }
  };

  void fetchSchools();
  const onUpdate = () => { void fetchSchools(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('bk_school_config_updated', onUpdate);
  }

  return () => {
    cancelled = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('bk_school_config_updated', onUpdate);
    }
  };
}

/**
 * Event-driven + getDocsFromServer fetcher semua akun user sekolah (`users`) khusus Dashboard Super Admin.
 */
export function listenToAllUsersGlobal(callback: (users: UserAccountDoc[]) => void): () => void {
  let cancelled = false;

  const fetchUsers = async () => {
    try {
      const snapshot = await getDocs(collection(db, 'users'));
      if (cancelled) return;
      const list: UserAccountDoc[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data() as any;
        if (d.isDeleted === true) return;
        list.push({ id: docSnap.id, uid: docSnap.id, ...d } as UserAccountDoc);
      });
      callback(list);
    } catch (err: any) {
      console.warn('listenToAllUsersGlobal fetch error:', err?.message || err);
    }
  };

  void fetchUsers();
  const onUpdate = () => { void fetchUsers(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('bk_account_requests_updated', onUpdate);
  }

  return () => {
    cancelled = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('bk_account_requests_updated', onUpdate);
    }
  };
}

function normalizeStudentDedupKey(raw: any, fallbackId: string): {
  docIdKey: string;
  nisnKey: string;
  nameClassKey: string;
} {
  const name = String(raw?.name || raw?.nama || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const cls = String(raw?.class || raw?.className || raw?.kelas || raw?.rombel || '')
    .toUpperCase()
    .replace(/^KELAS\s+/i, '')
    .replace(/\s+/g, '');
  const cleanNisn = String(raw?.nisn || '').replace(/[^0-9]/g, '');
  const validNisn = cleanNisn.length >= 4 && !/^0+$/.test(cleanNisn) ? cleanNisn : '';
  return {
    docIdKey: String(raw?.id || fallbackId || '').trim(),
    nisnKey: validNisn ? `nisn:${validNisn}` : '',
    nameClassKey: name ? `nc:${name}|${cls}` : '',
  };
}

/**
 * Hitung jumlah siswa UNIK per schoolId tanpa pernah menghitung ganda siswa yang sama
 * (baik antar koleksi root/subkoleksi maupun lintas 2 sekolah).
 */
export async function fetchSchoolStudentCounts(schoolIds: string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const uniqueIds = Array.from(new Set(schoolIds.map((id) => sanitizeSchoolId(id)).filter(Boolean)));
  // Prioritize canonical school IDs first so sch_20320262 always takes precedence over any legacy duplicate
  const orderedIds = [...uniqueIds].sort((a, b) => {
    if (a === CANONICAL_SCHOOL_ID) return -1;
    if (b === CANONICAL_SCHOOL_ID) return 1;
    if (a === 'sch_20320123') return 1;
    if (b === 'sch_20320123') return -1;
    return a.localeCompare(b);
  });

  orderedIds.forEach((sid) => {
    counts[sid] = 0;
  });

  try {
    const [rootStudentsSnap, rootSiswaSnap, ...subSnaps] = await Promise.all([
      getDocs(collection(db, 'students')).catch(() => null),
      getDocs(collection(db, 'siswa')).catch(() => null),
      ...orderedIds.map((sid) =>
        getDocs(collection(db, 'schools', sid, 'students')).catch(() => null)
      ),
    ]);

    const perSchoolDocs: Record<string, Array<{ id: string; data: any }>> = {};
    orderedIds.forEach((sid) => {
      perSchoolDocs[sid] = [];
    });

    const appendIfMatched = (snap: any, forcedSid?: string) => {
      if (!snap) return;
      snap.forEach((d: any) => {
        const data = d.data() as any;
        if (!data || data.isDeleted === true) return;
        const targetSid = forcedSid
          ? forcedSid
          : (() => {
              const rawSid = data.schoolId || data.sekolahId || '';
              if (rawSid && String(rawSid).trim()) return sanitizeSchoolId(String(rawSid));
              const rawNpsn = String(data.npsn || data.schoolNpsn || '').replace(/[^0-9]/g, '').trim();
              if (rawNpsn.length >= 4) return `sch_${rawNpsn}`;
              return CANONICAL_SCHOOL_ID;
            })();
        if (perSchoolDocs[targetSid]) {
          perSchoolDocs[targetSid].push({ id: d.id, data });
        }
      });
    };

    // Subcollections first, then root collections
    orderedIds.forEach((sid, idx) => {
      appendIfMatched(subSnaps[idx], sid);
    });
    appendIfMatched(rootStudentsSnap);
    appendIfMatched(rootSiswaSnap);

    const globalSeenDocIds = new Set<string>();
    const globalSeenNisns = new Set<string>();

    for (const sid of orderedIds) {
      const localSeenDocIds = new Set<string>();
      const localSeenNisns = new Set<string>();
      const localSeenNameClass = new Set<string>();
      let uniqueCount = 0;

      for (const entry of perSchoolDocs[sid]) {
        const keys = normalizeStudentDedupKey(entry.data, entry.id);
        if (keys.docIdKey && (localSeenDocIds.has(keys.docIdKey) || globalSeenDocIds.has(keys.docIdKey))) {
          continue;
        }
        if (keys.nisnKey && (localSeenNisns.has(keys.nisnKey) || globalSeenNisns.has(keys.nisnKey))) {
          continue;
        }
        if (keys.nameClassKey && localSeenNameClass.has(keys.nameClassKey)) {
          continue;
        }

        if (keys.docIdKey) {
          localSeenDocIds.add(keys.docIdKey);
          globalSeenDocIds.add(keys.docIdKey);
        }
        if (keys.nisnKey) {
          localSeenNisns.add(keys.nisnKey);
          globalSeenNisns.add(keys.nisnKey);
        }
        if (keys.nameClassKey) {
          localSeenNameClass.add(keys.nameClassKey);
        }
        uniqueCount += 1;
      }

      counts[sid] = uniqueCount;
    }

    return counts;
  } catch {
    // Fallback to aggregate server count if list query fails
    await Promise.all(
      orderedIds.map(async (sid) => {
        try {
          const rootQuery = query(
            collection(db, 'students'),
            where('schoolId', '==', sid),
            where('isDeleted', '==', false)
          );
          const subQuery = query(
            collection(db, 'schools', sid, 'students'),
            where('isDeleted', '==', false)
          );
          const [rootAgg, subAgg] = await Promise.all([
            getCountFromServer(rootQuery).catch(() => null),
            getCountFromServer(subQuery).catch(() => null)
          ]);
          const rootCount = rootAgg ? rootAgg.data().count : 0;
          const subCount = subAgg ? subAgg.data().count : 0;
          counts[sid] = Math.max(rootCount, subCount);
        } catch {
          counts[sid] = 0;
        }
      })
    );
    return counts;
  }
}

/**
 * Super Admin mengganti Admin Sekolah (1 sekolah = 1 Admin Sekolah aktif).
 * Mempromosikan guru BK terpilih menjadi `ADMIN_SEKOLAH`, dan menurunkan/menonaktifkan admin lama.
 */
export async function replaceSchoolAdmin(params: {
  schoolId: string;
  newAdminUid: string;
  oldAdminAction: 'demote' | 'deactivate';
  actorUid?: string;
}): Promise<void> {
  await ensureFirebaseAuth();
  const sid = sanitizeSchoolId(params.schoolId);
  if (!sid || !params.newAdminUid) {
    throw new Error('Data sekolah dan kandidat Admin baru wajib dipilih.');
  }

  const usersSnap = await getDocs(collection(db, 'users'));
  const updates: Promise<void>[] = [];
  let newAdminName = '';
  let newAdminNip = '-';

  usersSnap.forEach((docSnap) => {
    const d = docSnap.data() as any;
    const uid = docSnap.id;
    const docSid = d.schoolId ? sanitizeSchoolId(d.schoolId) : '';
    if (docSid !== sid) return;
    if (isSuperAdminIdentity({ uid, email: d.email, username: d.username, role: d.role })) return;

    const roleLower = String(d.role || '').toLowerCase().trim();
    const isCurrentAdmin =
      roleLower === 'admin_sekolah' ||
      roleLower === 'admin' ||
      roleLower === 'koordinator_bk';

    if (uid === params.newAdminUid) {
      newAdminName = String(d.name || d.displayName || '').trim();
      newAdminNip = String(d.nip || '-').trim();
      const promoPayload = {
        role: 'ADMIN_SEKOLAH',
        jabatan: 'Admin Sekolah & Koordinator BK',
        isApproved: true,
        isActive: true,
        isBlocked: false,
        status: 'active',
        approvalStatus: 'approved',
        allowedClasses: [],
        approvedAt: serverTimestamp(),
        approvedBy: params.actorUid || 'SUPER_ADMIN',
        updatedAt: serverTimestamp()
      };
      updates.push(setDoc(doc(db, 'users', uid), promoPayload, { merge: true }));
      updates.push(setDoc(doc(db, 'counselors', uid), promoPayload, { merge: true }).catch(() => {}));
      updates.push(setDoc(doc(db, 'schools', sid, 'counselors', uid), promoPayload, { merge: true }).catch(() => {}));
    } else if (isCurrentAdmin) {
      const oldPayload =
        params.oldAdminAction === 'deactivate'
          ? {
              role: 'GURU_BK',
              jabatan: 'Guru Pembimbing BK (Dinonaktifkan)',
              isActive: false,
              isBlocked: true,
              updatedAt: serverTimestamp()
            }
          : {
              role: 'GURU_BK',
              jabatan: 'Guru Pembimbing BK',
              isActive: true,
              isBlocked: false,
              updatedAt: serverTimestamp()
            };
      updates.push(setDoc(doc(db, 'users', uid), oldPayload, { merge: true }));
      updates.push(setDoc(doc(db, 'counselors', uid), oldPayload, { merge: true }).catch(() => {}));
      updates.push(setDoc(doc(db, 'schools', sid, 'counselors', uid), oldPayload, { merge: true }).catch(() => {}));
    }
  });

  if (newAdminName) {
    updates.push(
      setDoc(
        doc(db, 'schools', sid),
        { koordinatorBkName: newAdminName, koordinatorBkNip: newAdminNip, updatedAt: new Date().toISOString() },
        { merge: true }
      ).catch(() => {})
    );
  }

  await Promise.all(updates);
  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));
  window.dispatchEvent(new CustomEvent('bk_school_config_updated'));
}

/**
 * Super Admin ONLY: memindahkan akun Admin Sekolah / Guru BK ke 1 sekolah target.
 * Menjamin 1 user / 1 Admin Sekolah hanya terikat ke 1 `schoolId` dan menghapus mirror dari sekolah lama.
 */
export async function superAdminMoveSchoolUser(params: {
  uid: string;
  targetSchoolId: string;
  newRole?: 'ADMIN_SEKOLAH' | 'GURU_BK';
  actorUid?: string;
}): Promise<void> {
  await ensureFirebaseAuth();
  const uid = String(params.uid || '').trim();
  const targetSid = sanitizeSchoolId(params.targetSchoolId);
  if (!uid || !targetSid || targetSid === 'sch_20320123') {
    throw new Error('Akun pengguna dan sekolah tujuan yang valid wajib dipilih.');
  }

  const userSnap = await getDoc(doc(db, 'users', uid));
  if (!userSnap.exists()) {
    throw new Error('Dokumen akun pengguna tidak ditemukan.');
  }
  const userData = userSnap.data() as any;
  if (isSuperAdminIdentity({ uid, email: userData.email, authEmail: userData.authEmail, username: userData.username, role: userData.role })) {
    throw new Error('Akun Super Admin utama tidak dapat dipindahkan dari sekolah induk.');
  }

  const targetSchoolSnap = await getDoc(doc(db, 'schools', targetSid));
  if (!targetSchoolSnap.exists()) {
    throw new Error(`Sekolah tujuan (${targetSid}) tidak ditemukan.`);
  }
  const targetSchool = targetSchoolSnap.data() as any;
  const targetName = String(targetSchool.schoolName || targetSchool.namaSekolah || targetSid).trim();
  const targetNpsn = String(targetSchool.npsn || targetSchool.schoolNpsn || targetSid.replace(/^sch_/, '')).replace(/[^0-9]/g, '').trim();

  const resolvedRole: 'ADMIN_SEKOLAH' | 'GURU_BK' =
    params.newRole ||
    (String(userData.role || '').toLowerCase().includes('admin') ? 'ADMIN_SEKOLAH' : 'GURU_BK');

  const ops: Promise<any>[] = [];

  // Enforce 1 Admin Sekolah = 1 school: demote existing non-superadmin admin on target school if promoting
  const allSchoolsSnap = await getDocs(collection(db, 'schools')).catch(() => null);
  const allSchoolIds = new Set<string>([targetSid, 'sch_20320262', 'sch_20320280', 'sch_20320123']);
  allSchoolsSnap?.forEach((sDoc) => allSchoolIds.add(sDoc.id));
  if (userData.schoolId) allSchoolIds.add(sanitizeSchoolId(userData.schoolId));

  if (resolvedRole === 'ADMIN_SEKOLAH') {
    const allUsersSnap = await getDocs(collection(db, 'users'));
    allUsersSnap.forEach((otherSnap) => {
      if (otherSnap.id === uid) return;
      const od = otherSnap.data() as any;
      const oSid = od.schoolId ? sanitizeSchoolId(od.schoolId) : '';
      if (oSid !== targetSid) return;
      if (isSuperAdminIdentity({ uid: otherSnap.id, email: od.email, authEmail: od.authEmail, username: od.username, role: od.role })) return;
      const oRole = String(od.role || '').toLowerCase();
      if (oRole === 'admin_sekolah' || oRole === 'admin' || oRole === 'koordinator_bk') {
        const demotePatch = {
          role: 'GURU_BK',
          jabatan: 'Guru Pembimbing BK',
          updatedAt: serverTimestamp(),
        };
        ops.push(setDoc(doc(db, 'users', otherSnap.id), demotePatch, { merge: true }));
        ops.push(setDoc(doc(db, 'counselors', otherSnap.id), demotePatch, { merge: true }).catch(() => {}));
        ops.push(setDoc(doc(db, 'schools', targetSid, 'counselors', otherSnap.id), demotePatch, { merge: true }).catch(() => {}));
      }
    });

    ops.push(
      setDoc(
        doc(db, 'schools', targetSid),
        {
          koordinatorBkName: String(userData.name || userData.displayName || userData.username || 'Admin Sekolah').trim(),
          koordinatorBkNip: String(userData.nip || '-').trim(),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      ).catch(() => {})
    );
  }

  const userPatch = {
    schoolId: targetSid,
    sekolahId: targetSid,
    schoolName: targetName,
    namaSekolah: targetName,
    npsn: targetNpsn,
    schoolNpsn: targetNpsn,
    role: resolvedRole,
    jabatan: resolvedRole === 'ADMIN_SEKOLAH' ? 'Admin Sekolah & Koordinator BK' : 'Guru Pembimbing BK',
    isApproved: true,
    isActive: true,
    isBlocked: false,
    status: 'active',
    approvalStatus: 'approved',
    updatedAt: serverTimestamp(),
    movedBy: params.actorUid || 'SUPER_ADMIN',
  };

  const counselorMirror = {
    id: uid,
    uid,
    name: userData.name || userData.displayName || userData.username || 'Guru BK',
    username: userData.username || '',
    email: userData.email || '',
    nip: userData.nip || '-',
    jabatan: userPatch.jabatan,
    role: resolvedRole,
    isApproved: true,
    isActive: true,
    isBlocked: false,
    status: 'active',
    approvalStatus: 'approved',
    allowedClasses: Array.isArray(userData.allowedClasses) ? userData.allowedClasses : [],
    schoolId: targetSid,
    schoolName: targetName,
    namaSekolah: targetName,
    npsn: targetNpsn,
    schoolNpsn: targetNpsn,
  };

  ops.push(setDoc(doc(db, 'users', uid), userPatch, { merge: true }));
  ops.push(setDoc(doc(db, 'counselors', uid), counselorMirror, { merge: true }).catch(() => {}));
  ops.push(setDoc(doc(db, 'schools', targetSid, 'counselors', uid), counselorMirror, { merge: true }).catch(() => {}));

  // Remove mirror from all OTHER schools so the user is strictly bound to 1 schoolId
  allSchoolIds.forEach((otherSid) => {
    if (otherSid && otherSid !== targetSid) {
      ops.push(deleteDoc(doc(db, 'schools', otherSid, 'counselors', uid)).catch(() => {}));
    }
  });

  await Promise.all(ops);
  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));
  window.dispatchEvent(new CustomEvent('bk_school_config_updated'));
}

/**
 * Super Admin mengaktifkan atau menonaktifkan akun Admin Sekolah / Guru BK.
 */
export async function toggleSchoolUserActive(params: {
  uid: string;
  schoolId: string;
  makeActive: boolean;
}): Promise<void> {
  await ensureFirebaseAuth();
  const sid = sanitizeSchoolId(params.schoolId);
  const payload = {
    isActive: params.makeActive,
    isBlocked: !params.makeActive,
    isApproved: true,
    status: 'active',
    approvalStatus: 'approved',
    updatedAt: serverTimestamp()
  };

  await Promise.all([
    setDoc(doc(db, 'users', params.uid), payload, { merge: true }),
    setDoc(doc(db, 'counselors', params.uid), payload, { merge: true }).catch(() => {}),
    ...(sid ? [setDoc(doc(db, 'schools', sid, 'counselors', params.uid), payload, { merge: true }).catch(() => {})] : [])
  ]);

  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));
}

/**
 * Super Admin ONLY: update a school's official name and/or NPSN after checking no duplicate NPSN or school name exists.
 */
export async function superAdminUpdateSchoolIdentity(params: {
  schoolId: string;
  schoolName: string;
  npsn: string;
}): Promise<void> {
  await ensureFirebaseAuth();
  const sid = sanitizeSchoolId(params.schoolId);
  const cleanName = params.schoolName.trim();
  const cleanNpsn = params.npsn.replace(/[^0-9]/g, '').trim();

  if (!sid || !cleanName || cleanNpsn.length < 6) {
    throw new Error('Nama sekolah dan NPSN (minimal 6 digit angka) wajib diisi.');
  }
  if (DEPRECATED_SUSUKAN_NPSNS.has(cleanNpsn) || sid === 'sch_20320123') {
    throw new Error('NPSN 20320123 adalah duplikat lama yang dilarang digunakan.');
  }

  const targetNameKey = normalizeSchoolNameKey(cleanName);

  // Ensure NPSN and normalized school name are not already assigned to another school
  const schoolsSnap = await getDocs(collection(db, 'schools'));
  schoolsSnap.forEach((d) => {
    if (d.id === sid) return;
    const data = d.data() as any;
    if (data.isDeleted === true || data.status === 'rejected') return;
    const otherNpsn = String(data.npsn || '').replace(/[^0-9]/g, '').trim();
    const otherNameKey = normalizeSchoolNameKey(data.schoolName || data.namaSekolah);
    if (otherNpsn && otherNpsn === cleanNpsn) {
      throw new Error(`NPSN ${cleanNpsn} sudah digunakan oleh sekolah lain (${data.schoolName || d.id}).`);
    }
    if (targetNameKey && otherNameKey && otherNameKey === targetNameKey) {
      throw new Error(`Nama sekolah "${cleanName}" sudah digunakan oleh sekolah lain (${data.schoolName || d.id}).`);
    }
  });

  const nowIso = new Date().toISOString();
  const schoolCode = deriveSchoolCode({ schoolName: cleanName, npsn: cleanNpsn, schoolId: sid }, sid);
  const patch = {
    id: sid,
    schoolId: sid,
    schoolName: cleanName,
    namaSekolah: cleanName,
    npsn: cleanNpsn,
    schoolNpsn: cleanNpsn,
    schoolCode,
    updatedAt: nowIso,
  };

  await Promise.all([
    setDoc(doc(db, 'schools', sid), patch, { merge: true }),
    setDoc(doc(db, 'schools_registry', sid), patch, { merge: true }).catch(() => {}),
    setDoc(doc(db, 'pengaturan', sid), patch, { merge: true }).catch(() => {}),
  ]);

  // Also update localStorage cache for this specific school if present
  try {
    const existingRaw = localStorage.getItem(`bk_school_config_${sid}`);
    const existingCfg = existingRaw ? JSON.parse(existingRaw) : getSchoolConfig(sid);
    localStorage.setItem(`bk_school_config_${sid}`, JSON.stringify({ ...existingCfg, ...patch }));
  } catch {}

  window.dispatchEvent(new CustomEvent('bk_school_config_updated'));
}

export interface SusukanSuruhRepairResult {
  restoredSusukan: boolean;
  createdSuruh: boolean;
  movedTeachers: number;
  keptSusukanTeachers: number;
  repairedRequests: number;
}

/**
 * Super Admin ONLY: Safe, non-destructive recovery for the overwrite incident where
 * SMP Negeri 3 Suruh (20320280) overwrote SMP Negeri 2 Susukan (sch_20320262).
 *
 * - NEVER touches students, services, violations, prota, or need assessments!
 * - Restores sch_20320262 -> SMP NEGERI 2 SUSUKAN (NPSN 20320262, status active).
 * - Creates/ensures separate sch_20320280 -> SMP NEGERI 3 SURUH (NPSN 20320280, status active, 0 students copied).
 * - Moves ONLY the selected Suruh Guru BK UID(s) to sch_20320280.
 */
export async function superAdminRepairSusukanSuruhSplit(params: {
  suruhTeacherUids: string[];
  actorUid?: string;
}): Promise<SusukanSuruhRepairResult> {
  await ensureFirebaseAuth();
  const nowIso = new Date().toISOString();
  const SUSUKAN_ID = 'sch_20320262';
  const SUSUKAN_NAME = 'SMP NEGERI 2 SUSUKAN';
  const SUSUKAN_NPSN = '20320262';
  const SURUH_ID = 'sch_20320280';
  const SURUH_NAME = 'SMP NEGERI 3 SURUH';
  const SURUH_NPSN = '20320280';

  const suruhUidSet = new Set(params.suruhTeacherUids.map((u) => String(u || '').trim()).filter(Boolean));

  // 1. Restore sch_20320262 -> SMP NEGERI 2 SUSUKAN (all 194 students & data remain untouched!)
  const susukanPatch: Record<string, any> = {
    id: SUSUKAN_ID,
    schoolId: SUSUKAN_ID,
    schoolCode: 'SMPN2SUSUKAN',
    schoolName: SUSUKAN_NAME,
    namaSekolah: SUSUKAN_NAME,
    npsn: SUSUKAN_NPSN,
    schoolNpsn: SUSUKAN_NPSN,
    schoolAddress: DEFAULT_SCHOOL_CONFIG.schoolAddress,
    principalName: DEFAULT_SCHOOL_CONFIG.principalName,
    principalNip: DEFAULT_SCHOOL_CONFIG.principalNip,
    governmentName: DEFAULT_SCHOOL_CONFIG.governmentName,
    departmentName: DEFAULT_SCHOOL_CONFIG.departmentName,
    status: 'active',
    isActive: true,
    updatedAt: nowIso,
  };

  await Promise.all([
    setDoc(doc(db, 'schools', SUSUKAN_ID), susukanPatch, { merge: true }),
    setDoc(doc(db, 'schools_registry', SUSUKAN_ID), susukanPatch, { merge: true }),
    setDoc(doc(db, 'pengaturan', SUSUKAN_ID), susukanPatch, { merge: true }),
  ]);

  // 2. Create/ensure separate sch_20320280 -> SMP NEGERI 3 SURUH (ZERO students copied!)
  const existingSuruhSnap = await getDoc(doc(db, 'schools', SURUH_ID)).catch(() => null);
  const existingSuruh = existingSuruhSnap?.exists() ? (existingSuruhSnap.data() as any) : null;
  const suruhPayload: Record<string, any> = {
    id: SURUH_ID,
    schoolId: SURUH_ID,
    schoolCode: 'SMPN3SURUH',
    schoolName: SURUH_NAME,
    namaSekolah: SURUH_NAME,
    npsn: SURUH_NPSN,
    schoolNpsn: SURUH_NPSN,
    schoolAddress: existingSuruh?.schoolAddress || 'Suruh, Kab. Semarang',
    principalName: existingSuruh?.principalName || 'Kepala Sekolah',
    principalNip: existingSuruh?.principalNip || '-',
    governmentName: existingSuruh?.governmentName || 'PEMERINTAH KABUPATEN SEMARANG',
    departmentName: existingSuruh?.departmentName || 'DINAS PENDIDIKAN, KEBUDAYAAN, KEPEMUDAAN DAN OLAHRAGA',
    status: 'active',
    isActive: true,
    approvedBy: params.actorUid || 'SUPER_ADMIN',
    approvedAt: existingSuruh?.approvedAt || serverTimestamp(),
    createdAt: existingSuruh?.createdAt || serverTimestamp(),
    updatedAt: nowIso,
  };

  await Promise.all([
    setDoc(doc(db, 'schools', SURUH_ID), suruhPayload, { merge: true }),
    setDoc(doc(db, 'schools_registry', SURUH_ID), suruhPayload, { merge: true }),
    setDoc(doc(db, 'pengaturan', SURUH_ID), suruhPayload, { merge: true }),
  ]);

  // 3. Separate Guru BK accounts cleanly between sch_20320262 and sch_20320280
  let movedTeachers = 0;
  let keptSusukanTeachers = 0;
  let suruhAdminName = '';
  let suruhAdminNip = '-';

  const usersSnap = await getDocs(collection(db, 'users'));
  const userOps: Promise<any>[] = [];

  usersSnap.forEach((docSnap) => {
    const uid = docSnap.id;
    const d = docSnap.data() as any;
    if (
      isSuperAdminIdentity({ uid, email: d.email, authEmail: d.authEmail, username: d.username, role: d.role }) ||
      String(d.role || '').toUpperCase() === 'SUPER_ADMIN'
    ) {
      return;
    }

    if (suruhUidSet.has(uid)) {
      movedTeachers += 1;
      if (!suruhAdminName) {
        suruhAdminName = String(d.name || d.displayName || d.username || '').trim();
        suruhAdminNip = String(d.nip || '-').trim();
      }
      const suruhUserPatch = {
        schoolId: SURUH_ID,
        sekolahId: SURUH_ID,
        schoolName: SURUH_NAME,
        namaSekolah: SURUH_NAME,
        npsn: SURUH_NPSN,
        schoolNpsn: SURUH_NPSN,
        role: d.role || 'ADMIN_SEKOLAH',
        status: 'active',
        approvalStatus: 'approved',
        isApproved: true,
        isActive: true,
        isBlocked: false,
        updatedAt: serverTimestamp(),
      };
      const suruhMirror = {
        id: uid,
        uid,
        name: d.name || d.displayName || d.username || 'Guru BK',
        username: d.username || '',
        email: d.email || '',
        nip: d.nip || '-',
        jabatan: d.jabatan || 'Admin Sekolah & Koordinator BK',
        role: d.role || 'ADMIN_SEKOLAH',
        isApproved: true,
        isActive: true,
        isBlocked: false,
        status: 'active',
        approvalStatus: 'approved',
        allowedClasses: Array.isArray(d.allowedClasses) ? d.allowedClasses : [],
        schoolId: SURUH_ID,
        schoolName: SURUH_NAME,
        namaSekolah: SURUH_NAME,
        npsn: SURUH_NPSN,
        schoolNpsn: SURUH_NPSN,
      };
      userOps.push(setDoc(doc(db, 'users', uid), suruhUserPatch, { merge: true }));
      userOps.push(setDoc(doc(db, 'counselors', uid), suruhMirror, { merge: true }).catch(() => {}));
      userOps.push(setDoc(doc(db, 'schools', SURUH_ID, 'counselors', uid), suruhMirror, { merge: true }).catch(() => {}));
      userOps.push(deleteDoc(doc(db, 'schools', SUSUKAN_ID, 'counselors', uid)).catch(() => {}));
    } else {
      const curSid = d.schoolId ? sanitizeSchoolId(d.schoolId) : '';
      const curNpsn = String(d.schoolNpsn || d.npsn || '').replace(/[^0-9]/g, '').trim();
      const curName = String(d.schoolName || d.namaSekolah || '').toLowerCase();
      const isSusukanOrCorrupted =
        !curSid ||
        curSid === SUSUKAN_ID ||
        curNpsn === SUSUKAN_NPSN ||
        curName.includes('susukan') ||
        curName.includes('suruh');
      if (!isSusukanOrCorrupted) {
        return;
      }
      keptSusukanTeachers += 1;
      const susukanUserPatch = {
        schoolId: SUSUKAN_ID,
        sekolahId: SUSUKAN_ID,
        schoolName: SUSUKAN_NAME,
        namaSekolah: SUSUKAN_NAME,
        npsn: SUSUKAN_NPSN,
        schoolNpsn: SUSUKAN_NPSN,
        updatedAt: serverTimestamp(),
      };
      userOps.push(setDoc(doc(db, 'users', uid), susukanUserPatch, { merge: true }));
      userOps.push(setDoc(doc(db, 'counselors', uid), susukanUserPatch, { merge: true }).catch(() => {}));
      userOps.push(setDoc(doc(db, 'schools', SUSUKAN_ID, 'counselors', uid), susukanUserPatch, { merge: true }).catch(() => {}));
    }
  });

  if (suruhAdminName) {
    userOps.push(
      setDoc(
        doc(db, 'schools', SURUH_ID),
        { koordinatorBkName: suruhAdminName, koordinatorBkNip: suruhAdminNip, updatedAt: nowIso },
        { merge: true }
      ).catch(() => {})
    );
  }

  // 4. Repair any school_requests matching Suruh / 20320280 so schoolId is sch_20320280
  let repairedRequests = 0;
  try {
    const reqSnap = await getDocs(collection(db, 'school_requests'));
    reqSnap.forEach((docSnap) => {
      const rd = docSnap.data() as any;
      const rdNpsn = String(rd.npsn || '').replace(/[^0-9]/g, '').trim();
      const rdName = String(rd.schoolName || '').toLowerCase();
      if (rdNpsn === SURUH_NPSN || rdName.includes('suruh')) {
        repairedRequests += 1;
        userOps.push(
          setDoc(
            doc(db, 'school_requests', docSnap.id),
            { schoolId: SURUH_ID, npsn: SURUH_NPSN, schoolName: SURUH_NAME, status: 'approved' },
            { merge: true }
          ).catch(() => {})
        );
      }
    });
  } catch {}

  await Promise.all(userOps);

  // Sync localStorage registry immediately
  registerSchoolConfigWithoutActivating({
    ...susukanPatch,
    schoolId: SUSUKAN_ID,
    schoolName: SUSUKAN_NAME,
    npsn: SUSUKAN_NPSN,
  } as SchoolConfig);
  registerSchoolConfigWithoutActivating({
    ...suruhPayload,
    schoolId: SURUH_ID,
    schoolName: SURUH_NAME,
    npsn: SURUH_NPSN,
  } as SchoolConfig);

  try {
    localStorage.setItem(`bk_school_config_${SUSUKAN_ID}`, JSON.stringify(susukanPatch));
    localStorage.setItem(`bk_school_config_${SURUH_ID}`, JSON.stringify(suruhPayload));
  } catch {}

  window.dispatchEvent(new CustomEvent('bk_school_config_updated'));
  window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));

  return {
    restoredSusukan: true,
    createdSuruh: true,
    movedTeachers,
    keptSusukanTeachers,
    repairedRequests,
  };
}

export interface MergeSusukanAndFixAdminsResult {
  survivingStudentsCount: number;
  dedupedRemovedCount: number;
  migratedRootDocs: number;
  migratedSubDocs: number;
  movedTejoToSuruh: boolean;
  linkedAuliaToSusukan: boolean;
  deletedDuplicateSchoolDocs: number;
}

/**
 * Super Admin ONLY:
 * 1. Melebur sekolah duplikat salah NPSN `sch_20320123` ke induk `sch_20320262` (SMP Negeri 2 Susukan)
 *    beserta seluruh data siswa (dide-duplikasi agar tetap 194, bukan 388), layanan, Prota & need asesmen,
 *    jurnal, kasus, evaluasi, dll — lalu menghapus `sch_20320123` & NPSN `20320123`.
 * 2. Memastikan `sch_20320280` (SMP Negeri 3 Suruh) terpisah dengan 0 siswa Susukan.
 * 3. Memindahkan `Tejo Asmara` (`@tejoasmara`) menjadi ADMIN_SEKOLAH `sch_20320280` dan menghapus mirror-nya dari `sch_20320262`.
 * 4. Menetapkan akun `aulia` yang sudah ada (tanpa mengubah password atau membuat akun dobel) sebagai Admin `sch_20320262`.
 */
export async function superAdminMergeSusukanAndFixAdmins(params?: {
  actorUid?: string;
}): Promise<MergeSusukanAndFixAdminsResult> {
  await ensureFirebaseAuth();
  const nowIso = new Date().toISOString();

  const OLD_SUSUKAN_ID = 'sch_20320123';
  const OLD_SUSUKAN_NPSN = '20320123';
  const SUSUKAN_ID = 'sch_20320262';
  const SUSUKAN_NPSN = '20320262';
  const SUSUKAN_NAME = 'SMP Negeri 2 Susukan';
  const SURUH_ID = 'sch_20320280';
  const SURUH_NPSN = '20320280';
  const SURUH_NAME = 'SMP Negeri 3 Suruh';

  const isOldSusukanDoc = (d: any, docId?: string): boolean => {
    const sId = sanitizeSchoolId(d?.schoolId || d?.sekolahId || '');
    const npsn = String(d?.npsn || d?.schoolNpsn || '').replace(/[^0-9]/g, '').trim();
    const idLow = String(docId || d?.id || '').toLowerCase();
    return (
      d?.schoolId === OLD_SUSUKAN_ID ||
      d?.sekolahId === OLD_SUSUKAN_ID ||
      sId === OLD_SUSUKAN_ID ||
      npsn === OLD_SUSUKAN_NPSN ||
      idLow === OLD_SUSUKAN_ID
    );
  };

  const isSusukanAnyDoc = (d: any): boolean => {
    if (isOldSusukanDoc(d)) return true;
    const rawSid = String(d?.schoolId || d?.sekolahId || '').trim();
    const npsn = String(d?.npsn || d?.schoolNpsn || '').replace(/[^0-9]/g, '').trim();
    if (!rawSid && !npsn) return true;
    if (rawSid && sanitizeSchoolId(rawSid) === SUSUKAN_ID) return true;
    if (npsn === SUSUKAN_NPSN) return true;
    return false;
  };

  // 1. Ensure canonical Susukan (sch_20320262) and separate Suruh (sch_20320280)
  const susukanPatch: Record<string, any> = {
    id: SUSUKAN_ID,
    schoolId: SUSUKAN_ID,
    schoolCode: 'SMPN2SUSUKAN',
    schoolName: SUSUKAN_NAME,
    namaSekolah: SUSUKAN_NAME,
    npsn: SUSUKAN_NPSN,
    schoolNpsn: SUSUKAN_NPSN,
    schoolAddress: DEFAULT_SCHOOL_CONFIG.schoolAddress,
    principalName: DEFAULT_SCHOOL_CONFIG.principalName,
    principalNip: DEFAULT_SCHOOL_CONFIG.principalNip,
    governmentName: DEFAULT_SCHOOL_CONFIG.governmentName,
    departmentName: DEFAULT_SCHOOL_CONFIG.departmentName,
    status: 'active',
    isActive: true,
    updatedAt: nowIso,
  };

  const existingSuruhSnap = await getDoc(doc(db, 'schools', SURUH_ID)).catch(() => null);
  const existingSuruh = existingSuruhSnap?.exists() ? (existingSuruhSnap.data() as any) : null;
  const suruhPayload: Record<string, any> = {
    id: SURUH_ID,
    schoolId: SURUH_ID,
    schoolCode: 'SMPN3SURUH',
    schoolName: SURUH_NAME,
    namaSekolah: SURUH_NAME,
    npsn: SURUH_NPSN,
    schoolNpsn: SURUH_NPSN,
    schoolAddress: existingSuruh?.schoolAddress || 'Suruh, Kab. Semarang',
    principalName: existingSuruh?.principalName || 'Kepala Sekolah',
    principalNip: existingSuruh?.principalNip || '-',
    governmentName: existingSuruh?.governmentName || 'PEMERINTAH KABUPATEN SEMARANG',
    departmentName: existingSuruh?.departmentName || 'DINAS PENDIDIKAN, KEBUDAYAAN, KEPEMUDAAN DAN OLAHRAGA',
    status: 'active',
    isActive: true,
    approvedBy: params?.actorUid || existingSuruh?.approvedBy || 'SUPER_ADMIN',
    approvedAt: existingSuruh?.approvedAt || serverTimestamp(),
    createdAt: existingSuruh?.createdAt || serverTimestamp(),
    updatedAt: nowIso,
  };

  await Promise.all([
    setDoc(doc(db, 'schools', SUSUKAN_ID), susukanPatch, { merge: true }),
    setDoc(doc(db, 'schools_registry', SUSUKAN_ID), susukanPatch, { merge: true }),
    setDoc(doc(db, 'pengaturan', SUSUKAN_ID), susukanPatch, { merge: true }),
    setDoc(doc(db, 'schools', SURUH_ID), suruhPayload, { merge: true }),
    setDoc(doc(db, 'schools_registry', SURUH_ID), suruhPayload, { merge: true }),
    setDoc(doc(db, 'pengaturan', SURUH_ID), suruhPayload, { merge: true }),
  ]);

  // 2. Load & Deduplicate ALL Students from sch_20320123 and sch_20320262 (keep 194, NEVER 388)
  interface CollectedStudentDoc {
    colPath: 'students' | 'siswa' | 'sub_old' | 'sub_new';
    docId: string;
    data: Record<string, any>;
    isNewSchool: boolean;
  }
  const collectedStudents: CollectedStudentDoc[] = [];

  const [rootStudentsSnap, rootSiswaSnap, subOldSnap, subNewSnap] = await Promise.all([
    getDocs(collection(db, 'students')).catch(() => null),
    getDocs(collection(db, 'siswa')).catch(() => null),
    getDocs(collection(db, 'schools', OLD_SUSUKAN_ID, 'students')).catch(() => null),
    getDocs(collection(db, 'schools', SUSUKAN_ID, 'students')).catch(() => null),
  ]);

  rootStudentsSnap?.forEach((d) => {
    const data = d.data() as any;
    if (!data || data.isDeleted === true) return;
    if (isSusukanAnyDoc(data)) {
      collectedStudents.push({ colPath: 'students', docId: d.id, data, isNewSchool: !isOldSusukanDoc(data) });
    }
  });
  rootSiswaSnap?.forEach((d) => {
    const data = d.data() as any;
    if (!data || data.isDeleted === true) return;
    if (isSusukanAnyDoc(data)) {
      collectedStudents.push({ colPath: 'siswa', docId: d.id, data, isNewSchool: !isOldSusukanDoc(data) });
    }
  });
  subOldSnap?.forEach((d) => {
    const data = d.data() as any;
    if (!data || data.isDeleted === true) return;
    collectedStudents.push({ colPath: 'sub_old', docId: d.id, data, isNewSchool: false });
  });
  subNewSnap?.forEach((d) => {
    const data = d.data() as any;
    if (!data || data.isDeleted === true) return;
    collectedStudents.push({ colPath: 'sub_new', docId: d.id, data, isNewSchool: true });
  });

  // Union-Find grouping by docId, NISN, NIS, and normalized name+class
  const parentIdx = collectedStudents.map((_, i) => i);
  const findRoot = (i: number): number => {
    while (parentIdx[i] !== i) {
      parentIdx[i] = parentIdx[parentIdx[i]];
      i = parentIdx[i];
    }
    return i;
  };
  const unionIdx = (a: number, b: number) => {
    const ra = findRoot(a);
    const rb = findRoot(b);
    if (ra !== rb) parentIdx[rb] = ra;
  };

  const byKeyMap = new Map<string, number>();
  const registerMatchKey = (key: string, idx: number) => {
    if (!key) return;
    const prev = byKeyMap.get(key);
    if (prev !== undefined) {
      unionIdx(prev, idx);
    } else {
      byKeyMap.set(key, idx);
    }
  };

  collectedStudents.forEach((entry, idx) => {
    const keys = normalizeStudentDedupKey(entry.data, entry.docId);
    const cleanNis = String(entry.data?.nis || '').trim();
    const validNis = cleanNis && cleanNis !== '-' && cleanNis.length >= 3 ? `nis:${cleanNis.toLowerCase()}` : '';
    if (keys.docIdKey) registerMatchKey(`id:${keys.docIdKey}`, idx);
    if (keys.nisnKey) registerMatchKey(keys.nisnKey, idx);
    if (keys.nameClassKey) registerMatchKey(keys.nameClassKey, idx);
    if (validNis) registerMatchKey(validNis, idx);
  });

  const groups = new Map<number, CollectedStudentDoc[]>();
  collectedStudents.forEach((entry, idx) => {
    const root = findRoot(idx);
    const arr = groups.get(root) || [];
    arr.push(entry);
    groups.set(root, arr);
  });

  const scoreCompleteness = (entry: CollectedStudentDoc): number => {
    let score = entry.isNewSchool ? 2 : 0;
    if (entry.colPath === 'students' || entry.colPath === 'sub_new') score += 1;
    Object.entries(entry.data || {}).forEach(([k, v]) => {
      if (['schoolId', 'sekolahId', 'npsn', 'schoolNpsn', 'schoolName', 'namaSekolah', 'updatedAt', '_updatedAt'].includes(k)) {
        return;
      }
      if (v !== null && v !== undefined && String(v).trim() !== '' && String(v).trim() !== '-') {
        score += 1;
      }
    });
    return score;
  };

  const idRemap = new Map<string, string>();
  const survivingStudents: Array<{ id: string; payload: Record<string, any> }> = [];
  const rootStudentsToDelete = new Set<string>();
  const rootSiswaToDelete = new Set<string>();
  const subNewToDelete = new Set<string>();
  const subOldToDelete = new Set<string>();

  groups.forEach((members) => {
    const sorted = [...members].sort((a, b) => scoreCompleteness(b) - scoreCompleteness(a));
    const best = sorted[0];
    const preferredNew = sorted.find((m) => m.isNewSchool && (m.colPath === 'students' || m.colPath === 'sub_new'));
    const survivingId = String(preferredNew?.docId || best.docId).trim();

    const mergedData: Record<string, any> = {};
    // Apply from lowest completeness to highest so most complete fields win while missing fields are backfilled
    [...sorted].reverse().forEach((m) => {
      Object.entries(m.data || {}).forEach(([k, v]) => {
        const str = v !== null && v !== undefined ? String(v).trim() : '';
        if (v !== null && v !== undefined && str !== '' && str !== '-') {
          mergedData[k] = v;
        } else if (mergedData[k] === undefined) {
          mergedData[k] = v;
        }
      });
    });

    mergedData.id = survivingId;
    mergedData.schoolId = SUSUKAN_ID;
    mergedData.sekolahId = SUSUKAN_ID;
    mergedData.schoolName = SUSUKAN_NAME;
    mergedData.namaSekolah = SUSUKAN_NAME;
    mergedData.npsn = SUSUKAN_NPSN;
    mergedData.schoolNpsn = SUSUKAN_NPSN;
    mergedData.isDeleted = false;
    mergedData.updatedAt = nowIso;
    if (mergedData.canonicalSchoolId) mergedData.canonicalSchoolId = SUSUKAN_ID;

    survivingStudents.push({ id: survivingId, payload: mergedData });

    members.forEach((m) => {
      if (m.docId !== survivingId) {
        idRemap.set(m.docId, survivingId);
      }
      if (m.colPath === 'sub_old') {
        subOldToDelete.add(m.docId);
      } else if (m.colPath === 'siswa') {
        rootSiswaToDelete.add(m.docId);
      } else if (m.colPath === 'students' && m.docId !== survivingId) {
        rootStudentsToDelete.add(m.docId);
      } else if (m.colPath === 'sub_new' && m.docId !== survivingId) {
        subNewToDelete.add(m.docId);
      }
    });
  });

  // Write surviving students in batches (both root students & schools/sch_20320262/students)
  const BATCH_LIMIT = 150;
  for (let i = 0; i < survivingStudents.length; i += BATCH_LIMIT) {
    const chunk = survivingStudents.slice(i, i + BATCH_LIMIT);
    const batch = writeBatch(db);
    chunk.forEach((item) => {
      batch.set(doc(db, 'students', item.id), item.payload, { merge: true });
      batch.set(doc(db, 'schools', SUSUKAN_ID, 'students', item.id), item.payload, { merge: true });
    });
    await batch.commit();
  }

  // Delete duplicate / old student docs
  const deleteInBatches = async (refs: Array<ReturnType<typeof doc>>) => {
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      refs.slice(i, i + BATCH_LIMIT).forEach((r) => batch.delete(r));
      await batch.commit().catch(() => {});
    }
  };

  const studentDeleteRefs: Array<ReturnType<typeof doc>> = [
    ...Array.from(rootStudentsToDelete).map((id) => doc(db, 'students', id)),
    ...Array.from(rootSiswaToDelete).map((id) => doc(db, 'siswa', id)),
    ...Array.from(subNewToDelete).map((id) => doc(db, 'schools', SUSUKAN_ID, 'students', id)),
    ...Array.from(subOldToDelete).map((id) => doc(db, 'schools', OLD_SUSUKAN_ID, 'students', id)),
  ];
  await deleteInBatches(studentDeleteRefs);

  const dedupedRemovedCount = rootStudentsToDelete.size + rootSiswaToDelete.size + subNewToDelete.size + subOldToDelete.size;

  // Helper to remap studentId references if an old duplicate student ID was folded into survivingId
  const remapStudentRefs = (data: Record<string, any>): Record<string, any> => {
    const next: Record<string, any> = {
      ...data,
      schoolId: SUSUKAN_ID,
      sekolahId: SUSUKAN_ID,
      npsn: SUSUKAN_NPSN,
      schoolNpsn: SUSUKAN_NPSN,
      schoolName: SUSUKAN_NAME,
      namaSekolah: SUSUKAN_NAME,
      updatedAt: nowIso,
    };
    if (next.studentId && idRemap.has(String(next.studentId))) {
      next.studentId = idRemap.get(String(next.studentId));
    }
    if (next.siswaId && idRemap.has(String(next.siswaId))) {
      next.siswaId = idRemap.get(String(next.siswaId));
    }
    if (Array.isArray(next.students)) {
      next.students = next.students.map((st: any) => {
        if (!st || typeof st !== 'object') return st;
        const sidVal = String(st.id || st.studentId || '').trim();
        if (sidVal && idRemap.has(sidVal)) {
          const mapped = idRemap.get(sidVal)!;
          return { ...st, id: mapped, ...(st.studentId ? { studentId: mapped } : {}) };
        }
        return st;
      });
    }
    return next;
  };

  // Helper to merge Prota Dinamis & Need Assessments safely without dropping items from either record
  const mergeProgramEvalDocs = (target: Record<string, any> | null, source: Record<string, any>): Record<string, any> => {
    const remappedSource = remapStudentRefs(source);
    if (!target) return remappedSource;

    const merged = { ...remappedSource, ...target, ...remapStudentRefs(target) };
    const tProta = target.protaDinamis;
    const sProta = remappedSource.protaDinamis;
    if (tProta || sProta) {
      const mergeById = (arrA: any[], arrB: any[]) => {
        const m = new Map<string, any>();
        [...(Array.isArray(arrB) ? arrB : []), ...(Array.isArray(arrA) ? arrA : [])].forEach((item) => {
          if (item && typeof item === 'object') {
            const key = String(item.id || JSON.stringify(item));
            m.set(key, { ...(m.get(key) || {}), ...item });
          }
        });
        return Array.from(m.values());
      };
      merged.protaDinamis = {
        ...(sProta || {}),
        ...(tProta || {}),
        selectedInstruments: Array.from(
          new Set([
            ...(Array.isArray(tProta?.selectedInstruments) ? tProta.selectedInstruments : []),
            ...(Array.isArray(sProta?.selectedInstruments) ? sProta.selectedInstruments : []),
          ])
        ),
        needAssessments: mergeById(tProta?.needAssessments, sProta?.needAssessments),
        layananItems: mergeById(tProta?.layananItems, sProta?.layananItems),
      };
    }
    return merged;
  };

  // 3. Migrate ALL non-student root collections from sch_20320123 -> sch_20320262
  const rootCollectionsToMigrate = [
    'services', 'counseling', 'layanan_bk', 'catatan_layanan', 'layanan',
    'violations', 'cases',
    'program_evaluations', 'service_evaluations', 'evaluations', 'evaluasi_layanan',
    'daily_journals', 'journals', 'jurnal_kegiatan',
    'home_visits', 'parent_summons', 'attendance_history', 'attendances',
    'achievements', 'student_achievements',
    'surat_perjanjian_list', 'kontrak_perilaku_list', 'jurnal_pembinaan_disiplin_list',
    'komitmen_rtl_list', 'follow_ups', 'tindak_lanjut',
    'walikelas_config', 'classes', 'rombel', 'akpd_class_sessions',
    'violation_rules', 'parent_summon_templates', 'teaching_schedule',
    'class_teaching_progress', 'sticky_notes', 'activity_logs', 'hapusLog',
    'teachers', 'counselors', 'account_requests'
  ];

  let migratedRootDocs = 0;
  for (const colName of rootCollectionsToMigrate) {
    try {
      const snap = await getDocs(collection(db, colName));
      const ops: Promise<any>[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as any;
        if (!isOldSusukanDoc(d, docSnap.id)) return;
        migratedRootDocs += 1;
        const patched = remapStudentRefs(d);
        ops.push(setDoc(doc(db, colName, docSnap.id), patched, { merge: true }).catch(() => {}));
      });
      await Promise.all(ops);
    } catch {}
  }

  // 4. Migrate ALL subcollections under schools/sch_20320123/* -> schools/sch_20320262/*, then delete source
  const subCollectionsToMigrate = [
    'services', 'violations', 'program_evaluations', 'service_evaluations',
    'daily_journals', 'home_visits', 'parent_summons', 'attendance_history',
    'achievements', 'surat_perjanjian_list', 'kontrak_perilaku_list',
    'jurnal_pembinaan_disiplin_list', 'komitmen_rtl_list', 'walikelas_config',
    'akpd_class_sessions', 'violation_rules', 'parent_summon_templates',
    'teaching_schedule', 'class_teaching_progress', 'sticky_notes',
    'logs', 'hapusLog', 'counselors', 'settings'
  ];

  let migratedSubDocs = 0;
  for (const subCol of subCollectionsToMigrate) {
    try {
      const oldSnap = await getDocs(collection(db, 'schools', OLD_SUSUKAN_ID, subCol));
      if (oldSnap.empty) continue;
      for (const oldDoc of oldSnap.docs) {
        const srcData = oldDoc.data() as any;
        const targetRef = doc(db, 'schools', SUSUKAN_ID, subCol, oldDoc.id);
        const targetSnap = await getDoc(targetRef).catch(() => null);
        const targetData = targetSnap?.exists() ? (targetSnap.data() as any) : null;

        if (subCol === 'program_evaluations') {
          const mergedProg = mergeProgramEvalDocs(targetData, srcData);
          await setDoc(targetRef, mergedProg, { merge: true }).catch(() => {});
          await setDoc(doc(db, 'program_evaluations', oldDoc.id), mergedProg, { merge: true }).catch(() => {});
        } else if (subCol === 'settings') {
          const { schoolId: _s, sekolahId: _sk, npsn: _n, schoolNpsn: _sn, schoolName: _nm, namaSekolah: _nnm, ...restSrc } = srcData;
          if (!targetData) {
            await setDoc(targetRef, { ...restSrc, schoolId: SUSUKAN_ID, npsn: SUSUKAN_NPSN, schoolName: SUSUKAN_NAME }, { merge: true }).catch(() => {});
          } else {
            const backfilled: Record<string, any> = {};
            Object.entries(restSrc).forEach(([k, v]) => {
              if (targetData[k] === undefined || targetData[k] === null || targetData[k] === '') {
                backfilled[k] = v;
              }
            });
            if (Object.keys(backfilled).length > 0) {
              await setDoc(targetRef, backfilled, { merge: true }).catch(() => {});
            }
          }
        } else if (!targetData) {
          await setDoc(targetRef, remapStudentRefs(srcData), { merge: true }).catch(() => {});
        }
        await deleteDoc(doc(db, 'schools', OLD_SUSUKAN_ID, subCol, oldDoc.id)).catch(() => {});
        migratedSubDocs += 1;
      }
    } catch {}
  }

  // 5. Fix Admin Sekolah assignments WITHOUT touching aulia's password or creating duplicate user docs
  let movedTejoToSuruh = false;
  let linkedAuliaToSusukan = false;
  let auliaDisplayName = 'Aulia Aji Sasongko';
  let auliaDisplayNip = '-';
  let tejoDisplayName = 'Tejo Asmara';
  let tejoDisplayNip = '-';

  const usersSnap = await getDocs(collection(db, 'users'));
  const adminOps: Promise<any>[] = [];

  // Identify Tejo Asmara & Aulia docs from existing users
  const auliaCandidates: Array<{ uid: string; data: any }> = [];

  usersSnap.forEach((docSnap) => {
    const uid = docSnap.id;
    const d = docSnap.data() as any;
    if (d.isDeleted === true) return;
    const uNorm = normalizeUsername(d.username || '');
    const nameLow = String(d.name || d.displayName || '').toLowerCase();
    const emailLow = String(d.email || '').toLowerCase();

    const isTejo =
      uNorm === 'tejoasmara' ||
      nameLow.includes('tejo asmara') ||
      emailLow.includes('tejoasmara');

    if (isTejo) {
      movedTejoToSuruh = true;
      tejoDisplayName = String(d.name || d.displayName || 'Tejo Asmara').trim();
      tejoDisplayNip = String(d.nip || '-').trim();

      const tejoUserPatch = {
        schoolId: SURUH_ID,
        sekolahId: SURUH_ID,
        schoolName: SURUH_NAME,
        namaSekolah: SURUH_NAME,
        npsn: SURUH_NPSN,
        schoolNpsn: SURUH_NPSN,
        role: 'ADMIN_SEKOLAH',
        jabatan: 'Admin Sekolah & Koordinator BK',
        isApproved: true,
        isActive: true,
        isBlocked: false,
        status: 'active',
        approvalStatus: 'approved',
        updatedAt: serverTimestamp(),
      };
      const tejoMirror = {
        id: uid,
        uid,
        name: tejoDisplayName,
        username: d.username || 'tejoasmara',
        email: d.email || '',
        nip: tejoDisplayNip,
        jabatan: 'Admin Sekolah & Koordinator BK',
        role: 'ADMIN_SEKOLAH',
        isApproved: true,
        isActive: true,
        isBlocked: false,
        status: 'active',
        approvalStatus: 'approved',
        allowedClasses: Array.isArray(d.allowedClasses) ? d.allowedClasses : [],
        schoolId: SURUH_ID,
        schoolName: SURUH_NAME,
        namaSekolah: SURUH_NAME,
        npsn: SURUH_NPSN,
        schoolNpsn: SURUH_NPSN,
      };
      adminOps.push(setDoc(doc(db, 'users', uid), tejoUserPatch, { merge: true }));
      adminOps.push(setDoc(doc(db, 'counselors', uid), tejoMirror, { merge: true }).catch(() => {}));
      adminOps.push(setDoc(doc(db, 'schools', SURUH_ID, 'counselors', uid), tejoMirror, { merge: true }).catch(() => {}));
      adminOps.push(deleteDoc(doc(db, 'schools', SUSUKAN_ID, 'counselors', uid)).catch(() => {}));
      adminOps.push(deleteDoc(doc(db, 'schools', OLD_SUSUKAN_ID, 'counselors', uid)).catch(() => {}));
      return;
    }

    const isAulia =
      uNorm === 'aulia' ||
      isSuperAdminIdentity({ uid, email: d.email, authEmail: d.authEmail, username: d.username, role: d.role });

    if (isAulia) {
      auliaCandidates.push({ uid, data: d });
      linkedAuliaToSusukan = true;
      const roleStr = String(d.role || '').trim();
      const preserveRole =
        roleStr && roleStr.toLowerCase() !== 'guru_bk' && roleStr.toLowerCase() !== 'guru'
          ? roleStr
          : 'ADMIN_SEKOLAH';
      // NEVER touch passwordHash, passwordSalt, or username!
      const auliaPatch: Record<string, any> = {
        schoolId: SUSUKAN_ID,
        sekolahId: SUSUKAN_ID,
        schoolName: SUSUKAN_NAME,
        namaSekolah: SUSUKAN_NAME,
        npsn: SUSUKAN_NPSN,
        schoolNpsn: SUSUKAN_NPSN,
        role: preserveRole,
        jabatan: d.jabatan || 'Admin Sekolah & Koordinator BK',
        isSuperAdmin: true,
        isApproved: true,
        isActive: true,
        isBlocked: false,
        status: 'active',
        approvalStatus: 'approved',
        updatedAt: serverTimestamp(),
      };
      const auliaMirror = {
        id: uid,
        uid,
        name: String(d.name || d.displayName || 'Aulia Aji Sasongko').replace(/\s*\(Super Admin\)/gi, '').trim(),
        username: d.username || 'aulia',
        email: d.email || '',
        nip: d.nip || '-',
        jabatan: d.jabatan || 'Admin Sekolah & Koordinator BK',
        role: preserveRole,
        isSuperAdmin: true,
        isApproved: true,
        isActive: true,
        isBlocked: false,
        status: 'active',
        approvalStatus: 'approved',
        allowedClasses: Array.isArray(d.allowedClasses) ? d.allowedClasses : [],
        schoolId: SUSUKAN_ID,
        schoolName: SUSUKAN_NAME,
        namaSekolah: SUSUKAN_NAME,
        npsn: SUSUKAN_NPSN,
        schoolNpsn: SUSUKAN_NPSN,
      };
      adminOps.push(setDoc(doc(db, 'users', uid), auliaPatch, { merge: true }));
      adminOps.push(setDoc(doc(db, 'counselors', uid), auliaMirror, { merge: true }).catch(() => {}));
      adminOps.push(setDoc(doc(db, 'schools', SUSUKAN_ID, 'counselors', uid), auliaMirror, { merge: true }).catch(() => {}));
      return;
    }

    // Reassign any remaining non-Tejo users stuck on sch_20320123 -> sch_20320262
    if (isOldSusukanDoc(d, uid)) {
      const fixPatch = {
        schoolId: SUSUKAN_ID,
        sekolahId: SUSUKAN_ID,
        schoolName: SUSUKAN_NAME,
        namaSekolah: SUSUKAN_NAME,
        npsn: SUSUKAN_NPSN,
        schoolNpsn: SUSUKAN_NPSN,
        updatedAt: serverTimestamp(),
      };
      adminOps.push(setDoc(doc(db, 'users', uid), fixPatch, { merge: true }));
      adminOps.push(setDoc(doc(db, 'counselors', uid), fixPatch, { merge: true }).catch(() => {}));
      adminOps.push(setDoc(doc(db, 'schools', SUSUKAN_ID, 'counselors', uid), fixPatch, { merge: true }).catch(() => {}));
    }
  });

  // Prefer the exact `username === 'aulia'` doc if present for Susukan Koordinator display
  const primaryAulia =
    auliaCandidates.find((c) => normalizeUsername(c.data?.username || '') === 'aulia') ||
    auliaCandidates[0];
  if (primaryAulia) {
    auliaDisplayName = String(primaryAulia.data?.name || primaryAulia.data?.displayName || 'Aulia Aji Sasongko')
      .replace(/\s*\(Super Admin\)/gi, '')
      .trim() || 'Aulia Aji Sasongko';
    auliaDisplayNip = String(primaryAulia.data?.nip || '-').trim();
  }

  adminOps.push(
    setDoc(
      doc(db, 'schools', SUSUKAN_ID),
      {
        koordinatorBkName: auliaDisplayName,
        koordinatorBkNip: auliaDisplayNip,
        updatedAt: nowIso,
      },
      { merge: true }
    ).catch(() => {})
  );

  if (movedTejoToSuruh) {
    adminOps.push(
      setDoc(
        doc(db, 'schools', SURUH_ID),
        {
          koordinatorBkName: tejoDisplayName,
          koordinatorBkNip: tejoDisplayNip,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {})
    );
  }

  // Clean stray Tejo mirror from schools/sch_20320262/counselors if stored under another docId
  try {
    const susukanCounselorsSnap = await getDocs(collection(db, 'schools', SUSUKAN_ID, 'counselors'));
    susukanCounselorsSnap.forEach((cDoc) => {
      const cd = cDoc.data() as any;
      const cu = normalizeUsername(cd.username || '');
      const cn = String(cd.name || '').toLowerCase();
      if (cu === 'tejoasmara' || cn.includes('tejo asmara')) {
        adminOps.push(deleteDoc(doc(db, 'schools', SUSUKAN_ID, 'counselors', cDoc.id)).catch(() => {}));
      }
    });
  } catch {}

  await Promise.all(adminOps);

  // 6. Delete duplicate school sch_20320123 and any 20320123 school_requests
  let deletedDuplicateSchoolDocs = 0;
  const delCounted = async (ref: ReturnType<typeof doc>) => {
    try {
      await deleteDoc(ref);
      deletedDuplicateSchoolDocs += 1;
    } catch {}
  };

  await Promise.all([
    delCounted(doc(db, 'schools', OLD_SUSUKAN_ID)),
    delCounted(doc(db, 'schools_registry', OLD_SUSUKAN_ID)),
    delCounted(doc(db, 'pengaturan', OLD_SUSUKAN_ID)),
    delCounted(doc(db, 'meta', OLD_SUSUKAN_ID)),
    delCounted(doc(db, 'school_requests', OLD_SUSUKAN_ID)),
  ]);

  try {
    const reqSnap = await getDocs(collection(db, 'school_requests'));
    const reqOps: Promise<any>[] = [];
    reqSnap.forEach((docSnap) => {
      const rd = docSnap.data() as any;
      const rdNpsn = String(rd.npsn || '').replace(/[^0-9]/g, '').trim();
      const rdSid = rd.schoolId ? sanitizeSchoolId(rd.schoolId) : '';
      const rdName = String(rd.schoolName || '').toLowerCase();
      if (rdNpsn === OLD_SUSUKAN_NPSN || rdSid === OLD_SUSUKAN_ID) {
        reqOps.push(delCounted(doc(db, 'school_requests', docSnap.id)));
      } else if (rdNpsn === SURUH_NPSN || rdName.includes('suruh')) {
        reqOps.push(
          setDoc(
            doc(db, 'school_requests', docSnap.id),
            { schoolId: SURUH_ID, npsn: SURUH_NPSN, schoolName: SURUH_NAME, status: 'approved' },
            { merge: true }
          ).catch(() => {})
        );
      }
    });
    await Promise.all(reqOps);
  } catch {}

  // 7. Clean localStorage of 20320123 / sch_20320123 & refresh local school configs
  removeSchoolFromLocalStorage(OLD_SUSUKAN_ID);
  registerSchoolConfigWithoutActivating({
    ...susukanPatch,
    schoolId: SUSUKAN_ID,
    schoolName: SUSUKAN_NAME,
    npsn: SUSUKAN_NPSN,
    koordinatorBkName: auliaDisplayName,
    koordinatorBkNip: auliaDisplayNip,
  } as SchoolConfig);
  registerSchoolConfigWithoutActivating({
    ...suruhPayload,
    schoolId: SURUH_ID,
    schoolName: SURUH_NAME,
    npsn: SURUH_NPSN,
    ...(movedTejoToSuruh ? { koordinatorBkName: tejoDisplayName, koordinatorBkNip: tejoDisplayNip } : {}),
  } as SchoolConfig);

  try {
    localStorage.setItem(`bk_school_config_${SUSUKAN_ID}`, JSON.stringify({
      ...susukanPatch,
      koordinatorBkName: auliaDisplayName,
      koordinatorBkNip: auliaDisplayNip,
    }));
    localStorage.setItem(`bk_school_config_${SURUH_ID}`, JSON.stringify({
      ...suruhPayload,
      ...(movedTejoToSuruh ? { koordinatorBkName: tejoDisplayName, koordinatorBkNip: tejoDisplayNip } : {}),
    }));
  } catch {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bk_school_config_updated'));
    window.dispatchEvent(new CustomEvent('bk_account_requests_updated'));
  }

  return {
    survivingStudentsCount: survivingStudents.length,
    dedupedRemovedCount,
    migratedRootDocs,
    migratedSubDocs,
    movedTejoToSuruh,
    linkedAuliaToSusukan,
    deletedDuplicateSchoolDocs,
  };
}

/**
 * Bersihkan cache in-memory sesi aktif tanpa menghapus data partisi sekolah lain di localStorage.
 */
export function clearSessionMemoryCaches(): void {
  Object.keys(lastSavedRemoteMap).forEach((k) => delete lastSavedRemoteMap[k]);
  Object.keys(cloudCollectionCache).forEach((k) => delete cloudCollectionCache[k]);
  Object.keys(loggedSnapshotCounts).forEach((k) => delete loggedSnapshotCounts[k]);
  inFlightFallbackFetches.clear();
  try {
    localStorage.removeItem('bk_school_custom_classes_active_temp');
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bk_session_caches_cleared'));
  }
}

/**
 * Bersihkan cache sesi + matikan semua listener Firebase aktif + tunggu jeda aman (500ms)
 * sebelum berganti akun atau berganti sekolah agar tidak terjadi Target ID already exists.
 */
export async function cleanResetBeforeAccountSwitch(waitMs = 500): Promise<void> {
  stopRealtimeFirestoreSync();
  clearSessionMemoryCaches();
  setCurrentAuthCounselorProfile(null);
  clearRuntimeActiveSchoolId();
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem('bk_active_tab_uid');
      sessionStorage.removeItem('bk_session_logged_in');
    } catch {}
  }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem('bk_is_logged_in');
      localStorage.removeItem('bk_active_counselor_id');
      localStorage.removeItem('bk_active_counselor');
      localStorage.removeItem('sikap_activeRole');
      localStorage.removeItem('sikap_viewMode');
    } catch {}
  }
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

/**
 * Bersihkan seluruh cache data sekolah & pilihan sekolah di perangkat (khusus Logout perangkat bersama).
 * Data asli tetap aman di Cloud Firestore dan dimuat ulang saat guru login berikutnya.
 */
export function clearSharedDeviceSchoolData(): void {
  if (typeof localStorage === 'undefined') return;
  const prefixesToRemove = [
    'bk_students_',
    'bk_violations_',
    'bk_services_',
    'bk_logs_',
    'bk_home_visits_',
    'bk_achievements_',
    'bk_program_evaluations_',
    'bk_service_evaluations_',
    'bk_counselors_',
    'bk_attendance_',
    'bk_daily_journals_',
    'bk_parent_summons_',
    'bk_sticky_notes_',
    'bk_walikelas_config_',
    'bk_cached_server_counts',
    'bk_school_config_',
    'bk_cleared_'
  ];
  const exactKeysToRemove = [
    'bk_active_school_id',
    'activeSchool',
    'bk_school_config',
    'bk_previous_school_id',
    'bk_school_login_history',
    'bk_manual_school_override',
    'bk_login_school_notice',
    'bk_filter_scope_pref',
    'bk_google_access_token',
    'bk_google_access_token_acquired_at',
    'sikap_activeRole',
    'sikap_role_explicit',
    'sikap_viewMode',
    'bk_is_logged_in',
    'bk_active_counselor_id',
    'bk_active_counselor',
    'bk_custom_school_logo',
    'bk_custom_kabupaten_logo'
  ];
  try {
    exactKeysToRemove.forEach((k) => localStorage.removeItem(k));
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (prefixesToRemove.some((p) => k.startsWith(p))) {
        keys.push(k);
      }
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {}
  try {
    sessionStorage.removeItem('bk_active_tab_uid');
    sessionStorage.removeItem('bk_session_logged_in');
    sessionStorage.removeItem('bk_settings_subtab');
    sessionStorage.removeItem('bk_login_school_notice');
  } catch {}
}

/**
 * Cek apakah NPSN sudah terdaftar di Firestore (`schools`, `schools_registry`, `pengaturan`) TANPA membuat dokumen baru.
 */
export async function checkSchoolExistsByNpsn(npsnInput: string): Promise<{
  exists: boolean;
  schoolId: string;
  npsn: string;
  school?: SchoolConfig;
}> {
  const cleanNpsn = String(npsnInput || '').replace(/[^0-9a-zA-Z]/g, '').trim();
  const targetSchoolId = sanitizeSchoolId(cleanNpsn);
  await ensureFirebaseAuth();

  if (targetSchoolId === 'sch_20320262' || cleanNpsn === '20320262') {
    return {
      exists: true,
      schoolId: 'sch_20320262',
      npsn: '20320262',
      school: getSchoolConfig('sch_20320262')
    };
  }

  try {
    const [sDoc, regDoc, pengDoc] = await Promise.all([
      getDocResilient(doc(db, 'schools', targetSchoolId)),
      getDocResilient(doc(db, 'schools_registry', targetSchoolId)),
      getDocResilient(doc(db, 'pengaturan', targetSchoolId))
    ]);

    const foundSnap = [sDoc, regDoc, pengDoc].find((snap) => snap && snap.exists() && snap.data()?.isDeleted !== true);
    if (foundSnap && foundSnap.exists()) {
      const data = foundSnap.data() as any;
      return {
        exists: true,
        schoolId: targetSchoolId,
        npsn: String(data.npsn || cleanNpsn).trim(),
        school: {
          ...DEFAULT_SCHOOL_CONFIG,
          ...data,
          schoolId: targetSchoolId,
          npsn: String(data.npsn || cleanNpsn).trim(),
          schoolName: String(data.schoolName || data.namaSekolah || `Sekolah NPSN ${cleanNpsn}`).trim()
        }
      };
    }

    // Fallback scan schools collection by npsn field
    const allSchools = await fetchSchoolsCollection();
    const matched = allSchools.find(
      (s) =>
        sanitizeSchoolId(s.schoolId || '') === targetSchoolId ||
        (cleanNpsn && String(s.npsn || '').replace(/[^0-9a-zA-Z]/g, '').trim() === cleanNpsn)
    );
    if (matched) {
      return {
        exists: true,
        schoolId: sanitizeSchoolId(matched.schoolId || targetSchoolId),
        npsn: String(matched.npsn || cleanNpsn).trim(),
        school: matched
      };
    }
  } catch (err) {
    console.warn('[FirestoreSync] checkSchoolExistsByNpsn notice:', err);
  }

  return {
    exists: false,
    schoolId: targetSchoolId,
    npsn: cleanNpsn
  };
}

export interface SchoolCloudDiagnosticResult {
  schoolId: string;
  npsn: string;
  schoolName: string;
  cloudStudents: number;
  cloudServices: number;
  cloudViolations: number;
  cloudCounselors: number;
  cloudEvaluations?: number;
  cloudFollowUps?: number;
  cloudClasses?: number;
  cacheStudents: number;
  cacheServices: number;
  legacyUnassignedStudents: number;
  legacyUnassignedServices?: number;
  legacyUnassignedTotal?: number;
  checkedAt: string;
  error?: string;
}

export interface AuthVsProfileSchoolDiagnostic {
  authSchoolId: string;
  profileSchoolId: string;
  workspaceSchoolId: string;
  npsnSchoolId: string;
  authUid: string;
  isAnonymous: boolean;
  hasMismatch: boolean;
  mismatchReason?: string;
  error?: string;
}

/**
 * Bandingkan schoolId langsung dari Firebase Auth / users/{uid} server dengan profil user aktif.
 */
export async function diagnoseAuthVsProfileSchoolId(
  activeCounselor?: Counselor | null
): Promise<AuthVsProfileSchoolDiagnostic> {
  const unifiedSchoolId = getActiveSchoolId();
  const profileSchoolId = unifiedSchoolId;
  const workspaceSchoolId = unifiedSchoolId;
  const profileNpsn = String(
    activeCounselor?.schoolNpsn ||
    (unifiedSchoolId === CANONICAL_SCHOOL_ID ? CANONICAL_NPSN : unifiedSchoolId.replace(/^sch_/, ''))
  ).trim();

  let authSchoolId = '';
  let npsnSchoolId = profileNpsn ? resolveImmutableSchoolId({ npsn: profileNpsn }) : '';
  let authUid = '';
  let isAnonymous = false;
  let errorMsg = '';

  try {
    await ensureFirebaseAuth();
    const currentUser = auth.currentUser;
    authUid = currentUser?.uid || '';
    isAnonymous = Boolean(currentUser?.isAnonymous);

    const extractFromUserData = (d: any): string => {
      if (!d) return '';
      if (isValidSchoolId(d?.schoolId) || isValidSchoolId(d?.schoolNpsn) || isValidSchoolId(d?.npsn)) {
        return resolveImmutableSchoolId({
          schoolId: d.schoolId,
          npsn: d.npsn,
          schoolNpsn: d.schoolNpsn,
          schoolName: d.namaSekolah || d.schoolName,
        });
      }
      return '';
    };

    const candidateUids = Array.from(
      new Set(
        [
          currentUser?.uid,
          activeCounselor?.uid,
          activeCounselor?.id,
        ]
          .map((v) => String(v || '').trim())
          .filter(Boolean)
      )
    );

    if (currentUser) {
      const tokenRes = await currentUser.getIdTokenResult().catch(() => null);
      if (tokenRes?.claims?.schoolId && isValidSchoolId(String(tokenRes.claims.schoolId))) {
        authSchoolId = resolveImmutableSchoolId({ schoolId: String(tokenRes.claims.schoolId) });
      }
    }

    for (const cUid of candidateUids) {
      if (authSchoolId) break;
      const snap = await getDoc(doc(db, 'users', cUid)).catch(() => null);
      if (snap?.exists()) {
        authSchoolId = extractFromUserData(snap.data());
      }
    }

    // Fallback lookup users collection by username atau email jika login username tidak memakai docId == auth.uid
    if (!authSchoolId && (activeCounselor?.username || activeCounselor?.email || currentUser?.email)) {
      const byQuery = await findUserAccountByUsernameOrEmail(
        activeCounselor?.username || activeCounselor?.email || currentUser?.email || ''
      ).catch(() => null);
      if (byQuery) {
        authSchoolId = extractFromUserData(byQuery);
      }
    }

    const targetRepairUid =
      (currentUser && !currentUser.isAnonymous ? currentUser.uid : '') ||
      String(activeCounselor?.uid || activeCounselor?.id || currentUser?.uid || '').trim();

    // Auto-repair users/{uid} jika belum terbaca/belum ada field schoolId
    if (!authSchoolId && targetRepairUid) {
      const repaired = await ensureUserDocSchoolFields({
        uid: targetRepairUid,
        email: currentUser?.email || activeCounselor?.email,
        displayName: currentUser?.displayName || activeCounselor?.name,
        username: activeCounselor?.username,
      });
      authSchoolId = repaired.schoolId;
    }

    if (profileNpsn) {
      try {
        const schoolByNpsnSnap = await getDocs(
          query(collection(db, 'schools'), where('npsn', '==', profileNpsn), limit(1))
        );
        if (!schoolByNpsnSnap.empty) {
          const sd = schoolByNpsnSnap.docs[0].data() as any;
          npsnSchoolId = resolveImmutableSchoolId({
            schoolId: sd?.schoolId || schoolByNpsnSnap.docs[0].id,
            npsn: sd?.npsn || profileNpsn,
            schoolName: sd?.schoolName,
          });
        }
      } catch {}
    }
  } catch (err: any) {
    errorMsg = err?.code ? `[${err.code}] ${err.message}` : (err?.message || String(err));
  }

  const effectiveAuthSchoolId = authSchoolId || unifiedSchoolId;
  const mismatchReasons: string[] = [];
  if (profileSchoolId && effectiveAuthSchoolId && effectiveAuthSchoolId !== profileSchoolId) {
    mismatchReasons.push(`schoolId Auth (${effectiveAuthSchoolId}) berbeda dengan profil user (${profileSchoolId})`);
  }
  if (npsnSchoolId && profileSchoolId && npsnSchoolId !== profileSchoolId) {
    mismatchReasons.push(`Koleksi schools untuk NPSN ${profileNpsn} tercatat sebagai ${npsnSchoolId}`);
  }

  return {
    authSchoolId: effectiveAuthSchoolId,
    profileSchoolId,
    workspaceSchoolId,
    npsnSchoolId,
    authUid,
    isAnonymous,
    hasMismatch: mismatchReasons.length > 0,
    mismatchReason: mismatchReasons.join(' • ') || undefined,
    error: errorMsg || undefined,
  };
}

/**
 * Diagnosa jumlah data di Cloud Firestore vs Cache untuk satu `schoolId` tertentu.
 * Memisahkan secara jujur dokumen yang BENAR-BENAR sudah memiliki `schoolId == sid` (strict)
 * vs dokumen lama yang belum memiliki `schoolId` (`legacyUnassigned`).
 */
export async function diagnoseSchoolCloudCounts(schoolIdInput: string): Promise<SchoolCloudDiagnosticResult> {
  const sid = sanitizeSchoolId(schoolIdInput || getActiveSchoolId());
  const cfg = getSchoolConfig(sid);
  const npsn = String(cfg.npsn || (sid === 'sch_20320262' ? '20320262' : sid.replace(/^sch_/, ''))).trim();
  const schoolName = cfg.schoolName || (sid === 'sch_20320262' ? 'SMP N 2 Susukan' : sid);

  const cacheStudents = getCloudCollectionData<any>('bk_students', sid).filter((s) => s && s.isDeleted !== true).length;
  const cacheServices = getCloudCollectionData<any>('bk_services', sid).filter((s) => s && s.isDeleted !== true).length;

  try {
    await ensureFirebaseAuth();
    const deletedSet = new Set(getDeletedIds());
    const targetStudentNisns = new Set<string>();
    const activeOtherSchoolIds = new Set<string>();

    const countMatched = async (subCol: string, rootCols: string[], localKey: string) => {
      const strictSeen = new Map<string, any>();
      const legacySeen = new Map<string, any>();

      const collect = (snap: any, isSubCollection: boolean) => {
        snap.forEach((d: any) => {
          const item = { id: d.id, ...d.data() } as any;
          if (!item || !isValidDeleteId(item.id) || item.isDeleted === true) return;
          const rid = String(item.id).trim();
          if (deletedSet.has(rid) || isDummyRecord(item, localKey)) return;

          const exactSid = extractRecordSchoolId(item);
          const rawNpsn = String(item.npsn || item.schoolNpsn || '').replace(/[^0-9a-zA-Z]/g, '').trim();

          if (localKey === 'bk_students') {
            const stNisn = String(item.nisn || item.nis || '').trim();
            const isTarget =
              exactSid === sid ||
              (isSubCollection && exactSid === '') ||
              (isLegacyUnassignedRecord(item) && matchesSchoolOrLegacy(item, sid)) ||
              (exactSid !== '' && (sanitizeSchoolId(exactSid) === sid || (npsn && rawNpsn === npsn)));
            if (isTarget) {
              if (stNisn && stNisn !== '-') targetStudentNisns.add(stNisn);
            } else if (exactSid) {
              const otherSanitized = sanitizeSchoolId(exactSid);
              if (otherSanitized && otherSanitized !== sid) activeOtherSchoolIds.add(otherSanitized);
            }
          }

          let isLegacyOrphanService = false;
          if (localKey === 'bk_services' && exactSid !== sid && sid === CANONICAL_SCHOOL_ID) {
            const candNisns = [
              String(item.nisn ?? '').trim(),
              String(item.nis ?? '').trim(),
              String(item.studentNis ?? '').trim(),
              ...(Array.isArray(item.students)
                ? item.students.flatMap((st: any) => [String(st?.nisn ?? '').trim(), String(st?.nis ?? '').trim()])
                : []),
            ].filter((v) => v && v !== '-');
            const matchesStudent = candNisns.some((n) => targetStudentNisns.has(n));
            const sanitizedOther = exactSid ? sanitizeSchoolId(exactSid) : '';
            const isOrphanSchool = Boolean(sanitizedOther) && !activeOtherSchoolIds.has(sanitizedOther);
            if (matchesStudent || isOrphanSchool) {
              isLegacyOrphanService = true;
            }
          }

          if (exactSid === sid || (isSubCollection && exactSid === '')) {
            strictSeen.set(d.ref?.path || rid, item);
            legacySeen.delete(d.ref?.path || rid);
          } else if (
            isLegacyOrphanService ||
            (isLegacyUnassignedRecord(item) && matchesSchoolOrLegacy(item, sid)) ||
            (exactSid !== '' && exactSid !== sid && (sanitizeSchoolId(exactSid) === sid || (npsn && rawNpsn === npsn)))
          ) {
            if (!strictSeen.has(d.ref?.path || rid)) {
              legacySeen.set(d.ref?.path || rid, item);
            }
          }
        });
      };

      try {
        const subSnap = await getDocs(getSchoolColRef(subCol, sid));
        if (!subSnap.empty) collect(subSnap, true);
      } catch {}
      for (const rc of rootCols) {
        try {
          const rootSnap = await getDocs(collection(db, rc));
          if (!rootSnap.empty) collect(rootSnap, false);
        } catch {}
      }
      return { count: strictSeen.size, legacyCount: legacySeen.size };
    };

    // Hitung secara berurutan agar tidak membanjiri stream target Firestore
    const stRes = await countMatched('students', ['students', 'siswa'], 'bk_students');
    const srvRes = await countMatched('services', ['services', 'counseling', 'layanan_bk', 'catatan_layanan', 'layanan'], 'bk_services');
    const vioRes = await countMatched('violations', ['violations', 'cases'], 'bk_violations');
    const cnsRes = await countMatched('counselors', ['counselors'], 'bk_counselors');
    const evalRes = await countMatched('service_evaluations', ['service_evaluations', 'program_evaluations', 'evaluations', 'evaluasi_layanan'], 'bk_service_evaluations');
    const flwRes = await countMatched('komitmen_rtl_list', ['komitmen_rtl_list', 'follow_ups', 'tindak_lanjut'], 'bk_komitmen_rtl_list');
    const clsRes = await countMatched('walikelas_config', ['walikelas_config', 'classes', 'rombel'], 'bk_walikelas_config');

    const legacyUnassignedTotal =
      stRes.legacyCount +
      srvRes.legacyCount +
      vioRes.legacyCount +
      evalRes.legacyCount +
      flwRes.legacyCount +
      clsRes.legacyCount;

    return {
      schoolId: sid,
      npsn,
      schoolName,
      cloudStudents: stRes.count,
      cloudServices: srvRes.count,
      cloudViolations: vioRes.count,
      cloudCounselors: cnsRes.count,
      cloudEvaluations: evalRes.count,
      cloudFollowUps: flwRes.count,
      cloudClasses: clsRes.count,
      cacheStudents,
      cacheServices,
      legacyUnassignedStudents: stRes.legacyCount,
      legacyUnassignedServices: srvRes.legacyCount,
      legacyUnassignedTotal,
      checkedAt: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    };
  } catch (err: any) {
    return {
      schoolId: sid,
      npsn,
      schoolName,
      cloudStudents: cacheStudents,
      cloudServices: cacheServices,
      cloudViolations: 0,
      cloudCounselors: 0,
      cloudEvaluations: 0,
      cloudFollowUps: 0,
      cloudClasses: 0,
      cacheStudents,
      cacheServices,
      legacyUnassignedStudents: 0,
      legacyUnassignedTotal: 0,
      checkedAt: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      error: err?.message || String(err)
    };
  }
}

/**
 * Pindah ke sekolah yang sudah ada atau buat sekolah baru dengan aman setelah konfirmasi eksplisit user.
 * WAJIB: matikan semua listener + clear cache memory + tunggu 500ms sebelum konek ke sekolah target.
 */
export async function switchOrJoinSchoolSafely(params: {
  npsn: string;
  schoolName?: string;
  mode: 'join' | 'create';
  activeCounselor?: Counselor | null;
}): Promise<{
  schoolId: string;
  npsn: string;
  schoolName: string;
  config: SchoolConfig;
}> {
  const cleanNpsn = String(params.npsn || '').replace(/[^0-9a-zA-Z]/g, '').trim();
  const targetSchoolId = sanitizeSchoolId(cleanNpsn);
  if (!cleanNpsn || cleanNpsn.length < 4) {
    throw new Error('NPSN minimal 4 karakter.');
  }

  // Catat sekolah saat ini ke riwayat sebelum pindah
  if (params.activeCounselor?.schoolId || getActiveSchoolId()) {
    const prevId = params.activeCounselor?.schoolId || getActiveSchoolId();
    const prevCfg = getSchoolConfig(prevId);
    recordSchoolLoginHistory({
      schoolId: prevId,
      npsn: params.activeCounselor?.schoolNpsn || prevCfg.npsn,
      schoolName: params.activeCounselor?.schoolName || prevCfg.schoolName,
      email: params.activeCounselor?.email,
      counselorName: params.activeCounselor?.name
    });
  }

  await ensureFirebaseAuth();
  stopRealtimeFirestoreSync();
  clearSessionMemoryCaches();
  await new Promise((resolve) => setTimeout(resolve, 500));

  const checkRes = await checkSchoolExistsByNpsn(cleanNpsn);
  let targetConfig: SchoolConfig;

  if (params.mode === 'join') {
    if (!checkRes.exists || !checkRes.school) {
      throw new Error(`Sekolah dengan NPSN ${cleanNpsn} belum ditemukan di Cloud Firestore.`);
    }
    targetConfig = {
      ...checkRes.school,
      schoolId: checkRes.schoolId,
      npsn: checkRes.npsn || cleanNpsn
    };
  } else {
    const resolvedName = String(params.schoolName || '').trim();
    if (!resolvedName) {
      throw new Error('Nama sekolah baru wajib diisi.');
    }
    const existingCfg = checkRes.school || getSchoolConfig(targetSchoolId);
    targetConfig = {
      ...DEFAULT_SCHOOL_CONFIG,
      ...existingCfg,
      schoolId: targetSchoolId,
      schoolCode: deriveSchoolCode({ schoolName: resolvedName, npsn: cleanNpsn, schoolId: targetSchoolId }, targetSchoolId),
      schoolName: resolvedName,
      namaSekolah: resolvedName,
      npsn: cleanNpsn,
      koordinatorBkName: params.activeCounselor?.name || existingCfg.koordinatorBkName || 'Koordinator BK',
      updatedAt: new Date().toISOString()
    };
    await registerSchoolToCloud(targetConfig, targetSchoolId);
  }

  if (params.activeCounselor) {
    const uid = params.activeCounselor.uid || params.activeCounselor.id;
    const nextCounselor: Counselor = {
      ...params.activeCounselor,
      schoolId: targetConfig.schoolId || targetSchoolId,
      schoolNpsn: targetConfig.npsn || cleanNpsn,
      schoolName: targetConfig.schoolName
    };
    setCurrentAuthCounselorProfile(nextCounselor);
    if (uid) {
      await updateUserDocInFirestore(uid, {
        schoolId: targetConfig.schoolId || targetSchoolId,
        schoolNpsn: targetConfig.npsn || cleanNpsn,
        schoolName: targetConfig.schoolName
      }).catch(() => {});
    }
  }

  const switched = switchSchoolWorkspaceConfig(targetConfig, { skipReconnectEvent: true });
  setActiveSchoolId(targetConfig.schoolId || targetSchoolId);
  recordSchoolLoginHistory({
    schoolId: targetConfig.schoolId || targetSchoolId,
    npsn: targetConfig.npsn || cleanNpsn,
    schoolName: targetConfig.schoolName,
    email: params.activeCounselor?.email,
    counselorName: params.activeCounselor?.name
  });

  await reconnectRealtimeFirestoreSync(200);

  return {
    schoolId: targetConfig.schoolId || targetSchoolId,
    npsn: targetConfig.npsn || cleanNpsn,
    schoolName: targetConfig.schoolName,
    config: switched
  };
}

/**
 * Pulihkan data & workspace sekolah lama berdasarkan NPSN / schoolId dari riwayat login.
 * Memutus semua listener lama, membersihkan cache, menunggu 500ms, menarik data dari Firestore & storage partisi lama.
 */
export async function restoreOldSchoolWorkspace(params: {
  targetNpsnOrSchoolId: string;
  activeCounselor?: Counselor | null;
}): Promise<{
  success: boolean;
  schoolId: string;
  npsn: string;
  schoolName: string;
  studentsCount: number;
  servicesCount: number;
  violationsCount: number;
  message: string;
}> {
  const rawInput = String(params.targetNpsnOrSchoolId || '').trim();
  const targetSchoolId = sanitizeSchoolId(rawInput || '20320262');
  const cleanNpsn = targetSchoolId === 'sch_20320262'
    ? '20320262'
    : (rawInput.replace(/^sch_/, '').replace(/[^0-9a-zA-Z]/g, '') || getSchoolConfig(targetSchoolId).npsn || '');

  // Simpan sekolah sebelumnya jika berbeda
  const prevSid = params.activeCounselor?.schoolId || getActiveSchoolId();
  if (prevSid && sanitizeSchoolId(prevSid) !== targetSchoolId) {
    const prevCfg = getSchoolConfig(prevSid);
    recordSchoolLoginHistory({
      schoolId: prevSid,
      npsn: params.activeCounselor?.schoolNpsn || prevCfg.npsn,
      schoolName: params.activeCounselor?.schoolName || prevCfg.schoolName,
      email: params.activeCounselor?.email,
      counselorName: params.activeCounselor?.name
    });
  }

  await ensureFirebaseAuth();
  stopRealtimeFirestoreSync();
  clearSessionMemoryCaches();
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Cek konfigurasi sekolah di Firestore bila tersedia
  let targetConfig = getSchoolConfig(targetSchoolId);
  try {
    const cloudSchool = await checkSchoolExistsByNpsn(cleanNpsn || targetSchoolId);
    if (cloudSchool.exists && cloudSchool.school) {
      targetConfig = {
        ...targetConfig,
        ...cloudSchool.school,
        schoolId: targetSchoolId,
        npsn: cloudSchool.npsn || cleanNpsn || targetConfig.npsn
      };
    }
  } catch {}

  const resolvedSchoolName =
    targetSchoolId === 'sch_20320262'
      ? 'SMP N 2 Susukan'
      : (targetConfig.schoolName || `Sekolah ${cleanNpsn || targetSchoolId}`);

  if (params.activeCounselor) {
    const uid = params.activeCounselor.uid || params.activeCounselor.id;
    const restoredCounselor: Counselor = {
      ...params.activeCounselor,
      schoolId: targetSchoolId,
      schoolNpsn: cleanNpsn || targetConfig.npsn || '',
      schoolName: resolvedSchoolName
    };
    setCurrentAuthCounselorProfile(restoredCounselor);
    if (uid) {
      await updateUserDocInFirestore(uid, {
        schoolId: targetSchoolId,
        schoolNpsn: cleanNpsn || targetConfig.npsn || '',
        schoolName: resolvedSchoolName
      }).catch(() => {});
    }
  }

  switchSchoolWorkspaceConfig(
    {
      ...targetConfig,
      schoolId: targetSchoolId,
      npsn: cleanNpsn || targetConfig.npsn || '',
      schoolName: resolvedSchoolName
    },
    { skipReconnectEvent: true }
  );
  setActiveSchoolId(targetSchoolId);

  // Non-destructive pull & merge of original cloud/local records
  const { restoreOriginalUserData } = await import('./multiSchoolMigration');
  const restoreRes = await restoreOriginalUserData(targetSchoolId);

  const [fetchedStudents, fetchedServices, fetchedViolations] = await Promise.all([
    fetchCollectionFallbackOnce('students', targetSchoolId),
    fetchCollectionFallbackOnce('services', targetSchoolId),
    fetchCollectionFallbackOnce('violations', targetSchoolId),
    fetchCollectionFallbackOnce('home_visits', targetSchoolId),
    fetchCollectionFallbackOnce('attendance_history', targetSchoolId),
    fetchCollectionFallbackOnce('daily_journals', targetSchoolId),
    fetchCollectionFallbackOnce('achievements', targetSchoolId),
    fetchCollectionFallbackOnce('service_evaluations', targetSchoolId),
    fetchCollectionFallbackOnce('program_evaluations', targetSchoolId),
    fetchCollectionFallbackOnce('komitmen_rtl_list', targetSchoolId),
    fetchCollectionFallbackOnce('logs', targetSchoolId),
    fetchCollectionFallbackOnce('counselors', targetSchoolId)
  ]);

  const finalStudentsCount = Math.max(fetchedStudents.length, restoreRes.studentCount || 0);
  const finalServicesCount = Math.max(fetchedServices.length, restoreRes.serviceCount || 0);
  const finalViolationsCount = Math.max(fetchedViolations.length, restoreRes.violationCount || 0);

  recordSchoolLoginHistory({
    schoolId: targetSchoolId,
    npsn: cleanNpsn || targetConfig.npsn || '',
    schoolName: resolvedSchoolName,
    email: params.activeCounselor?.email,
    counselorName: params.activeCounselor?.name
  });

  await initRealtimeFirestoreSync();

  return {
    success: true,
    schoolId: targetSchoolId,
    npsn: cleanNpsn || targetConfig.npsn || '',
    schoolName: resolvedSchoolName,
    studentsCount: finalStudentsCount,
    servicesCount: finalServicesCount,
    violationsCount: finalViolationsCount,
    message: `Berhasil memulihkan ${resolvedSchoolName} (${cleanNpsn || targetSchoolId}): ${finalStudentsCount} siswa & ${finalServicesCount} layanan.`
  };
}


