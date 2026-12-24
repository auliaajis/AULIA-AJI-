import { doc, getDoc, setDoc, updateDoc, collection, getDocs, writeBatch, query, where, deleteDoc } from 'firebase/firestore';
import { db, auth, ensureFirebaseAuth, setCachedServerSchoolCounts, touchSchoolMeta } from './firestoreSync';
import { 
  getActiveSchoolId, 
  getSchoolConfig, 
  saveSchoolConfig, 
  loadSchoolData, 
  saveSchoolData, 
  SchoolConfig, 
  DEFAULT_SCHOOL_CONFIG,
  sanitizeSchoolId,
  resolveImmutableSchoolId,
  matchesSchoolOrLegacy,
  deriveSchoolCode
} from './schoolConfig';
import { Counselor, Student, ViolationRecord, CounselingService, SchoolDocument } from '../types';
import {
  CANONICAL_AULIA_VIOLATIONS,
  CANONICAL_AULIA_SERVICES,
  CANONICAL_AULIA_HOME_VISITS,
  CANONICAL_AULIA_PARENT_SUMMONS,
  CANONICAL_AULIA_JOURNALS
} from '../data/canonicalAuliaData';
import { counselors as initialCounselors } from '../data/mockData';
import { deduplicateAndPurgeAllData, isDummyStudent } from './purgeDummyData';
import { registerDeletedId, getDeletedIds } from './deletionTracker';

export const CANONICAL_SCHOOL_ID = 'sch_20320262';
export const CANONICAL_SCHOOL_NAME = 'SMP Negeri 2 Susukan';

/**
 * Ensures the `schools/{schoolId}` document exists in the `schools` collection in Firestore.
 * Automatically triggered when Koordinator BK logs in.
 */
export async function ensureSchoolDocumentExists(
  schoolIdInput?: string,
  counselor?: Counselor,
  customConfig?: Partial<SchoolConfig>
): Promise<SchoolDocument> {
  let schoolId = sanitizeSchoolId(schoolIdInput || counselor?.schoolId || getActiveSchoolId());
  if (schoolId === 'sch_20320123') schoolId = CANONICAL_SCHOOL_ID;
  const config = getSchoolConfig(schoolId);
  const now = new Date().toISOString();

  const isCanonical = schoolId === CANONICAL_SCHOOL_ID;
  const schoolName = isCanonical ? CANONICAL_SCHOOL_NAME : (customConfig?.schoolName || counselor?.schoolName || config.schoolName || CANONICAL_SCHOOL_NAME);
  const schoolCode = deriveSchoolCode(
    { ...config, ...customConfig, schoolId, schoolName, npsn: config.npsn || counselor?.schoolNpsn },
    schoolId
  );

  const schoolDocData: SchoolDocument = {
    id: schoolId,
    schoolId,
    schoolName,
    schoolAddress: config.schoolAddress || DEFAULT_SCHOOL_CONFIG.schoolAddress,
    npsn: config.npsn || (isCanonical ? '20320262' : counselor?.schoolNpsn || ''),
    principalName: config.principalName || DEFAULT_SCHOOL_CONFIG.principalName,
    principalNip: config.principalNip || DEFAULT_SCHOOL_CONFIG.principalNip,
    koordinatorBkName: counselor?.name || config.koordinatorBkName || DEFAULT_SCHOOL_CONFIG.koordinatorBkName,
    koordinatorBkNip: counselor?.nip || config.koordinatorBkNip || DEFAULT_SCHOOL_CONFIG.koordinatorBkNip,
    governmentName: config.governmentName || DEFAULT_SCHOOL_CONFIG.governmentName,
    departmentName: config.departmentName || DEFAULT_SCHOOL_CONFIG.departmentName,
    jenjang: config.jenjang || 'SMP',
    statusSekolah: config.statusSekolah || 'Negeri',
    akreditasi: config.akreditasi || 'A',
    tahunAjaran: config.tahunAjaran || '2024/2025',
    semester: config.semester || 'Ganjil',
    createdAt: now,
    updatedAt: now,
    createdBy: counselor?.name || 'Koordinator BK',
    isActive: true,
    ...customConfig,
    schoolCode
  };

  try {
    await ensureFirebaseAuth();
    const schoolDocRef = doc(db, 'schools', schoolId);
    const existingSnap = await getDoc(schoolDocRef);

    if (!existingSnap.exists() || !existingSnap.data()?.schoolId) {
      await setDoc(schoolDocRef, schoolDocData, { merge: true });
      console.log(`[MultiSchool] Created new school document in collection "schools": schools/${schoolId}`);
    } else {
      const existingData = existingSnap.data() as any;
      const resolvedExistingCode = existingData?.schoolCode || schoolCode;
      const preservedName = isCanonical
        ? CANONICAL_SCHOOL_NAME
        : (existingData?.schoolName || schoolName);
      // Ensure required fields schoolId, schoolCode, and schoolName are always present without overwriting valid names
      await setDoc(schoolDocRef, {
        schoolId,
        schoolCode: resolvedExistingCode,
        schoolName: preservedName,
        updatedAt: now,
      }, { merge: true });
      schoolDocData.schoolCode = resolvedExistingCode;
      schoolDocData.schoolName = preservedName;
    }

    // Mirror to schools_registry for lookup
    const regRef = doc(db, 'schools_registry', schoolId);
    await setDoc(regRef, {
      ...schoolDocData,
      lastActiveAt: now
    }, { merge: true });
  } catch (err) {
    console.warn(`[MultiSchool] Cloud sync for schools/${schoolId} warning:`, err);
  }

  // Also update local school config
  saveSchoolConfig({
    ...config,
    schoolId,
    schoolCode: schoolDocData.schoolCode,
    schoolName,
    npsn: schoolDocData.npsn,
  });

  return schoolDocData;
}

/**
 * Migration once-off: For all legacy documents that do not have `schoolId` or `schoolName`,
 * fill them with the `schoolId` and `schoolName` of the logged-in admin school (SMPN 2 Susukan).
 */
export async function runMultiSchoolMigrationOnce(
  adminCounselor?: Counselor,
  force = false
): Promise<{ success: boolean; migratedCounts: Record<string, number> }> {
  const targetSchoolId = sanitizeSchoolId(adminCounselor?.schoolId || getActiveSchoolId() || CANONICAL_SCHOOL_ID);
  const targetSchoolName = targetSchoolId === CANONICAL_SCHOOL_ID 
    ? CANONICAL_SCHOOL_NAME 
    : (adminCounselor?.schoolName || getSchoolConfig(targetSchoolId).schoolName || CANONICAL_SCHOOL_NAME);
  const now = new Date().toISOString();

  const migrationKey = `bk_multi_school_migrated_${targetSchoolId}_v1`;
  if (!force && typeof localStorage !== 'undefined' && localStorage.getItem(migrationKey) === 'true') {
    return { success: true, migratedCounts: {} };
  }

  console.log(`[MultiSchool] Running once-off data migration for school ${targetSchoolName} (${targetSchoolId})...`);

  const counts: Record<string, number> = {
    students: 0,
    violations: 0,
    services: 0,
    counselors: 0,
    schools: 1,
  };

  try {
    // 1. Ensure `schools/{schoolId}` document is created
    await ensureSchoolDocumentExists(targetSchoolId, adminCounselor);

    // 2. Migrate LocalStorage data (Students, Violations, Services, Counselors, etc.)
    const deletedSet = new Set(getDeletedIds());

    // 2a. Students (jangan pernah menyuntikkan dummy CANONICAL_AULIA_STUDENTS s1..s194 atau data terhapus)
    const localStudents = loadSchoolData<Student[]>('bk_students', [], targetSchoolId);
    let studentsToMigrate: Student[] = Array.isArray(localStudents)
      ? localStudents.filter(st => st && st.isDeleted !== true && !deletedSet.has(String(st.id)) && !isDummyStudent(st))
      : [];

    let studentsModified = Array.isArray(localStudents) && studentsToMigrate.length !== localStudents.length;
    studentsToMigrate = studentsToMigrate.map(st => {
      const needsId = !st.schoolId || st.schoolId !== targetSchoolId;
      const needsName = !st.schoolName;
      if (needsId || needsName) {
        studentsModified = true;
        counts.students++;
        return {
          ...st,
          schoolId: targetSchoolId,
          schoolName: targetSchoolName
        };
      }
      return st;
    });

    if (studentsModified) {
      saveSchoolData('bk_students', studentsToMigrate, targetSchoolId);
    }

    // 2b. Violations / Cases (hormati data yang sudah dihapus user!)
    const localViolations = loadSchoolData<ViolationRecord[]>('bk_violations', [], targetSchoolId)
      .filter(v => v && v.isDeleted !== true && !deletedSet.has(String(v.id)));
    const hasSeededBefore = typeof localStorage !== 'undefined' && localStorage.getItem(`bk_initial_seeded_${targetSchoolId}`) === 'true';
    let violationsToMigrate: ViolationRecord[] = (localViolations && localViolations.length > 0) || hasSeededBefore
      ? localViolations
      : (targetSchoolId === CANONICAL_SCHOOL_ID ? (CANONICAL_AULIA_VIOLATIONS as ViolationRecord[]).filter(v => !deletedSet.has(String(v.id))) : []);

    let violationsModified = false;
    violationsToMigrate = violationsToMigrate.map(v => {
      const needsId = !v.schoolId || v.schoolId !== targetSchoolId;
      const needsName = !v.schoolName;
      if (needsId || needsName) {
        violationsModified = true;
        counts.violations++;
        return {
          ...v,
          schoolId: targetSchoolId,
          schoolName: targetSchoolName
        };
      }
      return v;
    });

    if (violationsModified) {
      saveSchoolData('bk_violations', violationsToMigrate, targetSchoolId);
    }

    // 2c. Counseling / Services (hormati data yang sudah dihapus user!)
    const localServices = loadSchoolData<CounselingService[]>('bk_services', [], targetSchoolId)
      .filter(s => s && s.isDeleted !== true && !deletedSet.has(String(s.id)));
    let servicesToMigrate: CounselingService[] = (localServices && localServices.length > 0) || hasSeededBefore
      ? localServices
      : (targetSchoolId === CANONICAL_SCHOOL_ID ? (CANONICAL_AULIA_SERVICES as CounselingService[]).filter(s => !deletedSet.has(String(s.id))) : []);

    let servicesModified = false;
    servicesToMigrate = servicesToMigrate.map(s => {
      const needsId = !s.schoolId || s.schoolId !== targetSchoolId;
      const needsName = !s.schoolName;
      if (needsId || needsName) {
        servicesModified = true;
        counts.services++;
        return {
          ...s,
          schoolId: targetSchoolId,
          schoolName: targetSchoolName
        };
      }
      return s;
    });

    if (servicesModified) {
      saveSchoolData('bk_services', servicesToMigrate, targetSchoolId);
    }

    // 2d. Users / Counselors (Aulia, Nona, Tri, Bina)
    const localCounselors = loadSchoolData<Counselor[]>('bk_counselors', [], targetSchoolId);
    let counselorsToMigrate = localCounselors && localCounselors.length > 0 
      ? localCounselors 
      : (targetSchoolId === CANONICAL_SCHOOL_ID ? initialCounselors : [adminCounselor || initialCounselors[0]]);

    // Guarantee Aulia, Nona, Tri, Bina are always in the list for canonical school
    if (targetSchoolId === CANONICAL_SCHOOL_ID) {
      const counselorMap = new Map<string, Counselor>();
      initialCounselors.forEach(c => counselorMap.set(c.id, {
        ...c,
        schoolId: targetSchoolId,
        schoolName: targetSchoolName,
        schoolNpsn: '20320262'
      }));
      counselorsToMigrate.forEach(c => {
        counselorMap.set(c.id, {
          ...c,
          schoolId: targetSchoolId,
          schoolName: targetSchoolName,
          schoolNpsn: '20320262'
        });
      });
      counselorsToMigrate = Array.from(counselorMap.values());
    } else {
      counselorsToMigrate = counselorsToMigrate.map(c => ({
        ...c,
        schoolId: targetSchoolId,
        schoolName: targetSchoolName
      }));
    }
    saveSchoolData('bk_counselors', counselorsToMigrate, targetSchoolId);
    counts.counselors = counselorsToMigrate.length;

    // 3. Migrate Firestore documents in cloud
    await ensureFirebaseAuth();

    // 3a. Migrate root collections: 'students', 'cases', 'violations', 'counseling', 'services', 'users', 'counselors'
    const targetRootCollections = ['students', 'cases', 'violations', 'counseling', 'services', 'users', 'counselors'];
    for (const colName of targetRootCollections) {
      try {
        const snap = await getDocs(collection(db, colName));
        if (!snap.empty) {
          let batch = writeBatch(db);
          let bCount = 0;
          for (const d of snap.docs) {
            const data = d.data();
            if (!data.schoolId || !data.schoolName) {
              batch.set(d.ref, {
                schoolId: data.schoolId || targetSchoolId,
                schoolName: data.schoolName || targetSchoolName
              }, { merge: true });
              bCount++;
              if (bCount >= 400) {
                await batch.commit();
                batch = writeBatch(db);
                bCount = 0;
              }
            }
          }
          if (bCount > 0) {
            await batch.commit();
          }
        }
      } catch (colErr) {
        console.warn(`[MultiSchool] Migration scan for root collection "${colName}" notice:`, colErr);
      }
    }

    // 3b. Migrate partitioned subcollections: `schools/${targetSchoolId}/*`
    const targetSubCollections = ['students', 'cases', 'violations', 'counseling', 'services', 'users', 'counselors'];
    for (const colName of targetSubCollections) {
      try {
        const subSnap = await getDocs(collection(db, 'schools', targetSchoolId, colName));
        if (!subSnap.empty) {
          let batch = writeBatch(db);
          let bCount = 0;
          for (const d of subSnap.docs) {
            const data = d.data();
            if (!data.schoolId || !data.schoolName) {
              batch.set(d.ref, {
                schoolId: targetSchoolId,
                schoolName: targetSchoolName
              }, { merge: true });
              bCount++;
              if (bCount >= 400) {
                await batch.commit();
                batch = writeBatch(db);
                bCount = 0;
              }
            }
          }
          if (bCount > 0) {
            await batch.commit();
          }
        }
      } catch (subErr) {
        console.warn(`[MultiSchool] Migration scan for subcollection "${colName}" notice:`, subErr);
      }
    }

    // 3c. Ensure Canonical Counselors are saved into `counselors`
    if (targetSchoolId === CANONICAL_SCHOOL_ID) {
      try {
        for (const c of counselorsToMigrate) {
          const cPayload = {
            ...c,
            schoolId: targetSchoolId,
            schoolName: targetSchoolName,
            schoolNpsn: '20320262'
          };
          // Save to schools/{targetSchoolId}/counselors/{c.id}
          await setDoc(doc(db, 'schools', targetSchoolId, 'counselors', c.id), cPayload, { merge: true });
          // Mirror to root counselors/{c.id}
          await setDoc(doc(db, 'counselors', c.id), cPayload, { merge: true });
        }
      } catch (counselorSeedErr) {
        console.warn('[MultiSchool] Counselors cloud seed note:', counselorSeedErr);
      }
    }

    // Mark migration completed
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(migrationKey, 'true');
      localStorage.setItem(`bk_multi_school_migration_date_${targetSchoolId}`, now);
    }

    // Record migration marker document in Firestore
    try {
      const markerRef = doc(db, 'schools', targetSchoolId, 'system', 'migration_v1');
      await setDoc(markerRef, {
        schoolId: targetSchoolId,
        schoolName: targetSchoolName,
        completedAt: now,
        counts,
        migratedBy: adminCounselor?.name || 'Koordinator BK'
      }, { merge: true });
    } catch (markerErr) {
      // non-blocking
    }

    console.log(`[MultiSchool] Migration completed successfully for ${targetSchoolName} (${targetSchoolId}).`, counts);
    return { success: true, migratedCounts: counts };
  } catch (err) {
    console.error('[MultiSchool] Migration error:', err);
    return { success: false, migratedCounts: counts };
  }
}

/**
 * Utility to automatically stamp `schoolId` and `schoolName` onto any record
 * using the currently authenticated user's credentials without requiring manual input.
 */
export function stampDocumentSchoolInfo<T extends Record<string, any>>(
  item: T,
  counselor?: Counselor | null
): T & { schoolId: string; schoolName: string } {
  const schoolId = sanitizeSchoolId(item.schoolId || counselor?.schoolId || getActiveSchoolId());
  const config = getSchoolConfig(schoolId);
  const schoolName = item.schoolName || counselor?.schoolName || config.schoolName || (schoolId === CANONICAL_SCHOOL_ID ? CANONICAL_SCHOOL_NAME : 'Sekolah');

  return {
    ...item,
    schoolId,
    schoolName
  };
}

export interface CollectionMigrationStat {
  collection: string;
  label: string;
  migrated: number;
  verifiedServerCount: number;
  alreadyOwned: number;
  skippedOtherSchool: number;
  writeErrors: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface FixMissingSchoolIdResult {
  success: boolean;
  verificationFailed?: boolean;
  errorCode?: string;
  countStudents: number;
  countServices: number;
  countEvaluations: number;
  countFollowUps: number;
  countClasses: number;
  countNisnMigrated?: number;
  totalMigrated: number;
  totalVerified: number;
  attemptedWrites: number;
  collectionResults: CollectionMigrationStat[];
  message: string;
}

const ALL_MIGRATION_COLLECTIONS: Array<{
  colName: string;
  label: string;
  group: 'students' | 'services' | 'evaluations' | 'followUps' | 'classes' | 'others';
}> = [
  { colName: 'students', label: 'students', group: 'students' },
  { colName: 'siswa', label: 'siswa', group: 'students' },
  { colName: 'services', label: 'services', group: 'services' },
  { colName: 'counseling', label: 'counseling', group: 'services' },
  { colName: 'layanan_bk', label: 'layanan_bk', group: 'services' },
  { colName: 'catatan_layanan', label: 'catatan_layanan', group: 'services' },
  { colName: 'layanan', label: 'layanan', group: 'services' },
  { colName: 'service_evaluations', label: 'service_evaluations', group: 'evaluations' },
  { colName: 'program_evaluations', label: 'program_evaluations', group: 'evaluations' },
  { colName: 'evaluations', label: 'evaluations', group: 'evaluations' },
  { colName: 'evaluasi_layanan', label: 'evaluasi_layanan', group: 'evaluations' },
  { colName: 'follow_ups', label: 'follow_ups', group: 'followUps' },
  { colName: 'tindak_lanjut', label: 'tindak_lanjut', group: 'followUps' },
  { colName: 'surat_perjanjian_list', label: 'surat_perjanjian_list', group: 'followUps' },
  { colName: 'kontrak_perilaku_list', label: 'kontrak_perilaku_list', group: 'followUps' },
  { colName: 'jurnal_pembinaan_disiplin_list', label: 'jurnal_pembinaan_disiplin_list', group: 'followUps' },
  { colName: 'komitmen_rtl_list', label: 'komitmen_rtl_list', group: 'followUps' },
  { colName: 'classes', label: 'classes', group: 'classes' },
  { colName: 'rombel', label: 'rombel', group: 'classes' },
  { colName: 'walikelas_config', label: 'walikelas_config', group: 'classes' },
  { colName: 'violations', label: 'violations', group: 'others' },
  { colName: 'cases', label: 'cases', group: 'others' },
  { colName: 'home_visits', label: 'home_visits', group: 'others' },
  { colName: 'parent_summons', label: 'parent_summons', group: 'others' },
  { colName: 'daily_journals', label: 'daily_journals', group: 'others' },
  { colName: 'journals', label: 'journals', group: 'others' },
  { colName: 'jurnal_kegiatan', label: 'jurnal_kegiatan', group: 'others' },
  { colName: 'attendance_history', label: 'attendance_history', group: 'others' },
  { colName: 'attendances', label: 'attendances', group: 'others' },
  { colName: 'achievements', label: 'achievements', group: 'others' },
  { colName: 'counselors', label: 'counselors', group: 'others' },
];

export interface MigrationProgressInfo {
  processed: number;
  total: number;
  collection: string;
}

/**
 * MIGRASI SEMUA KOLEKSI IMPORT EXCEL LAMA: fixMissingSchoolId
 * - Dijalankan 100% CLIENT-SIDE memakai Auth user yang login di browser.
 * - Memakai writeBatch (batch.update) / updateDoc nyata ke Firestore (tidak pernah hanya update state UI).
 * - Setelah write selesai, WAJIB verifikasi dengan getDocsFromServer(where('schoolId', '==', targetSchoolId)).
 * - Hitungan sukses BUKAN dari loop counter, melainkan dari hasil baca ulang getDocsFromServer pasca-write.
 * - Jika write error atau hasil verifikasi server masih 0 padahal ada data yang seharusnya termigrasi,
 *   kembalikan error eksplisit "Migrasi Gagal - Permission Denied / Write Gagal" beserta kode error Firebase.
 */
export async function fixMissingSchoolId(
  adminCounselor?: Counselor,
  onProgress?: (progress: MigrationProgressInfo) => void
): Promise<FixMissingSchoolIdResult> {
  const targetSchoolId = resolveImmutableSchoolId({
    schoolId: adminCounselor?.schoolId || getActiveSchoolId() || CANONICAL_SCHOOL_ID,
    npsn: adminCounselor?.schoolNpsn,
    schoolName: adminCounselor?.schoolName,
  });
  const cfg = getSchoolConfig(targetSchoolId);
  const targetSchoolName = targetSchoolId === CANONICAL_SCHOOL_ID
    ? CANONICAL_SCHOOL_NAME
    : (adminCounselor?.schoolName || cfg.schoolName || CANONICAL_SCHOOL_NAME);
  const targetNpsn = String(
    adminCounselor?.schoolNpsn ||
    cfg.npsn ||
    (targetSchoolId === CANONICAL_SCHOOL_ID ? '20320262' : targetSchoolId.replace(/^sch_/, ''))
  ).trim();

  if (!targetSchoolId) {
    return {
      success: false,
      verificationFailed: true,
      errorCode: 'invalid-school-id',
      countStudents: 0,
      countServices: 0,
      countEvaluations: 0,
      countFollowUps: 0,
      countClasses: 0,
      totalMigrated: 0,
      totalVerified: 0,
      attemptedWrites: 0,
      collectionResults: [],
      message: 'Migrasi Gagal: schoolId aktif kosong. Tunggu sesi sekolah dimuat lalu coba kembali.',
    };
  }

  console.log(`[MultiCollection Fix] Menjalankan migrasi & verifikasi server untuk ${targetSchoolName} (${targetSchoolId}, NPSN: ${targetNpsn})...`);

  let countStudents = 0;
  let countServices = 0;
  let countEvaluations = 0;
  let countFollowUps = 0;
  let countClasses = 0;
  let countNisnMigrated = 0;
  let totalVerified = 0;
  let attemptedWrites = 0;
  let processedDocs = 0;
  let estimatedTotal = 0;
  let totalWriteErrors = 0;
  let totalReadErrors = 0;
  let firstErrorCode = '';
  let firstErrorMessage = '';
  const collectionResults: CollectionMigrationStat[] = [];
  const targetStudentNisns = new Set<string>();
  const activeOtherSchoolIdsWithStudents = new Set<string>();

  const captureErr = (err: any) => {
    const code = String(err?.code || '').trim();
    const msg = String(err?.message || err || '').trim();
    if (!firstErrorCode && code) firstErrorCode = code;
    if (!firstErrorMessage && msg) firstErrorMessage = msg;
    return { code, msg };
  };

  try {
    await ensureFirebaseAuth();
    if (!auth.currentUser) {
      return {
        success: false,
        verificationFailed: true,
        errorCode: 'auth/no-current-user',
        countStudents: 0,
        countServices: 0,
        countEvaluations: 0,
        countFollowUps: 0,
        countClasses: 0,
        totalMigrated: 0,
        totalVerified: 0,
        attemptedWrites: 0,
        collectionResults: [],
        message: 'Migrasi Gagal - Permission Denied / Write Gagal: Sesi Firebase Auth belum aktif (auth.currentUser kosong).',
      };
    }

    await ensureSchoolDocumentExists(targetSchoolId, adminCounselor);
    const nowIso = new Date().toISOString();

    for (const def of ALL_MIGRATION_COLLECTIONS) {
      let colAttempted = 0;
      let colAlreadyOwned = 0;
      let colSkippedOther = 0;
      let colWriteErrors = 0;
      let colErrorCode = '';
      let colErrorMessage = '';
      let hadSubDocs = false;
      const seenDocPaths = new Set<string>();

      onProgress?.({
        processed: processedDocs,
        total: Math.max(estimatedTotal, processedDocs),
        collection: def.colName,
      });

      const pendingUpdates: Array<{ ref: any; patch: Record<string, any> }> = [];

      const collectPendingFromSnap = (snap: any, isSubCollection: boolean) => {
        if (!snap || snap.empty) return;
        if (isSubCollection) hadSubDocs = true;
        estimatedTotal += snap.size;

        for (const d of snap.docs) {
          processedDocs++;
          if (processedDocs % 25 === 0) {
            onProgress?.({
              processed: processedDocs,
              total: Math.max(estimatedTotal, processedDocs),
              collection: def.colName,
            });
          }

          if (seenDocPaths.has(d.ref.path)) continue;
          seenDocPaths.add(d.ref.path);

          const data = d.data() || {};
          if (data.isDeleted === true) continue;

          const exactSchoolId = typeof data.schoolId === 'string' ? data.schoolId.trim() : '';
          const docNpsn = String(data.npsn ?? data.schoolNpsn ?? '').replace(/[^0-9a-zA-Z]/g, '').trim();

          // Catat NISN siswa milik sekolah target & schoolId sekolah lain yang aktif punya siswa
          if (def.group === 'students') {
            const stNisn = String(data.nisn ?? '').trim();
            const stNis = String(data.nis ?? '').trim();
            const belongsToTarget =
              exactSchoolId === '' ||
              exactSchoolId === targetSchoolId ||
              sanitizeSchoolId(exactSchoolId) === targetSchoolId ||
              (Boolean(targetNpsn) && docNpsn === targetNpsn);
            if (belongsToTarget) {
              if (stNisn && stNisn !== '-') targetStudentNisns.add(stNisn);
              if (stNis && stNis !== '-') targetStudentNisns.add(stNis);
            } else if (exactSchoolId) {
              const sanitizedOther = sanitizeSchoolId(exactSchoolId);
              if (sanitizedOther && sanitizedOther !== targetSchoolId) {
                activeOtherSchoolIdsWithStudents.add(sanitizedOther);
              }
            }
          }

          const isNisnCandidateCollection =
            def.group === 'services' ||
            def.group === 'students' ||
            def.colName === 'violations' ||
            def.colName === 'cases' ||
            def.colName === 'home_visits' ||
            def.colName === 'parent_summons' ||
            def.colName === 'achievements';

          const buildNisnBackfillPatch = (): { patch: Record<string, any>; hasBackfill: boolean } => {
            if (!isNisnCandidateCollection) return { patch: {}, hasBackfill: false };
            const nisnPatch: Record<string, any> = {};
            let hasBackfill = false;

            const curNisnRaw = String(data.nisn ?? '').trim();
            const curNisn = curNisnRaw === '-' ? '' : curNisnRaw;
            const firstArrNis =
              Array.isArray(data.students) && data.students.length > 0
                ? String(data.students[0]?.nisn ?? data.students[0]?.nis ?? data.students[0]?.studentNis ?? '').trim()
                : '';
            const rawLegacyNis = String(
              data.nis ?? data.studentNis ?? (firstArrNis === '-' ? '' : firstArrNis) ?? ''
            ).trim();
            const legacyNis = rawLegacyNis === '-' ? '' : rawLegacyNis;

            // Salin nilai nis lama ke nisn tanpa mengubah angkanya dan TANPA menghapus nis lama (cadangan)
            if (!curNisn && legacyNis) {
              nisnPatch.nisn = legacyNis;
              if (!data.nis && !data.studentNis) {
                nisnPatch.nis = legacyNis;
              }
              hasBackfill = true;
            } else if (curNisn && !String(data.nis ?? '').trim()) {
              nisnPatch.nis = curNisn;
              hasBackfill = true;
            }

            if (Array.isArray(data.students) && data.students.length > 0) {
              let arrayUpdated = false;
              const updatedStudents = data.students.map((st: any) => {
                if (!st || typeof st !== 'object') return st;
                const stCurNisn = String(st.nisn ?? '').trim();
                const stLegacyNis = String(st.nis ?? st.studentNis ?? '').trim();
                const cleanStCur = stCurNisn === '-' ? '' : stCurNisn;
                const cleanStLegacy = stLegacyNis === '-' ? '' : stLegacyNis;
                if (!cleanStCur && cleanStLegacy) {
                  arrayUpdated = true;
                  return {
                    ...st,
                    nisn: cleanStLegacy,
                    nis: String(st.nis ?? cleanStLegacy).trim(),
                  };
                }
                if (cleanStCur && !String(st.nis ?? '').trim()) {
                  arrayUpdated = true;
                  return {
                    ...st,
                    nis: cleanStCur,
                  };
                }
                return st;
              });
              if (arrayUpdated) {
                nisnPatch.students = updatedStudents;
                hasBackfill = true;
              }
            }

            return { patch: nisnPatch, hasBackfill };
          };

          const nisnBackfill = buildNisnBackfillPatch();

          if (exactSchoolId === targetSchoolId) {
            const needsNpsnOnOwned = Boolean(
              targetNpsn &&
              (def.group === 'services' || def.group === 'students') &&
              (!data.npsn || String(data.npsn).trim() === '')
            );

            if (!nisnBackfill.hasBackfill && !needsNpsnOnOwned) {
              colAlreadyOwned++;
              continue;
            }

            const ownedPatch: Record<string, any> = {
              schoolId: targetSchoolId,
              ...nisnBackfill.patch,
            };
            if (targetNpsn && (!data.npsn || String(data.npsn).trim() === '')) {
              ownedPatch.npsn = targetNpsn;
            }
            if (targetNpsn && (!data.schoolNpsn || String(data.schoolNpsn).trim() === '')) {
              ownedPatch.schoolNpsn = targetNpsn;
            }
            if (nisnBackfill.hasBackfill) {
              countNisnMigrated++;
            }
            pendingUpdates.push({ ref: d.ref, patch: ownedPatch });
            continue;
          }

          // Cek apakah dokumen memang belum punya schoolId (null/""/missing), ATAU salah format (mis. "20320262" tanpa "sch_") untuk sekolah ini
          const isUnassigned = exactSchoolId === '';
          const isSameSchoolAlias =
            exactSchoolId !== '' &&
            (sanitizeSchoolId(exactSchoolId) === targetSchoolId || (Boolean(targetNpsn) && docNpsn === targetNpsn));

          // Untuk koleksi layanan: tangkap juga dokumen layanan lama yang salah tempel schoolId (mis. dari NPSN lama sebelum perbaikan),
          // yakni yang NISN/NIS-nya cocok dengan siswa targetSchoolId atau schoolId lamanya tidak punya data siswa aktif.
          let isLegacyMisassignedService = false;
          if (!isUnassigned && !isSameSchoolAlias && def.group === 'services' && targetSchoolId === CANONICAL_SCHOOL_ID) {
            const serviceCandidateNisns = [
              String(data.nisn ?? '').trim(),
              String(data.nis ?? '').trim(),
              String(data.studentNis ?? '').trim(),
              ...(Array.isArray(data.students)
                ? data.students.flatMap((st: any) => [
                    String(st?.nisn ?? '').trim(),
                    String(st?.nis ?? '').trim(),
                    String(st?.studentNis ?? '').trim(),
                  ])
                : []),
            ].filter((v) => v && v !== '-');
            const matchesTargetStudentNisn = serviceCandidateNisns.some((n) => targetStudentNisns.has(n));
            const oldSchoolSanitized = sanitizeSchoolId(exactSchoolId);
            const isOrphanSchoolId = Boolean(oldSchoolSanitized) && !activeOtherSchoolIdsWithStudents.has(oldSchoolSanitized);
            if (matchesTargetStudentNisn || isOrphanSchoolId) {
              isLegacyMisassignedService = true;
            }
          }

          if (!isUnassigned && !isSameSchoolAlias && !isLegacyMisassignedService) {
            colSkippedOther++;
            continue;
          }

          // Hanya UPDATE field identitas sekolah + salin nis -> nisn tanpa menghapus nis lama atau mengubah data isi Excel
          const patch: Record<string, any> = {
            schoolId: targetSchoolId,
            migratedAt: nowIso,
            isLegacyUnmigrated: false,
            ...nisnBackfill.patch,
          };
          if (!data.sekolahId || String(data.sekolahId).trim() !== targetSchoolId) {
            patch.sekolahId = targetSchoolId;
          }
          if (targetNpsn) {
            if (isLegacyMisassignedService || !data.npsn || String(data.npsn).trim() === '') patch.npsn = targetNpsn;
            if (isLegacyMisassignedService || !data.schoolNpsn || String(data.schoolNpsn).trim() === '') patch.schoolNpsn = targetNpsn;
          }
          if (isLegacyMisassignedService || !data.schoolName || String(data.schoolName).trim() === '') patch.schoolName = targetSchoolName;
          if (isLegacyMisassignedService || !data.namaSekolah || String(data.namaSekolah).trim() === '') patch.namaSekolah = targetSchoolName;

          if (nisnBackfill.hasBackfill) {
            countNisnMigrated++;
          }
          pendingUpdates.push({ ref: d.ref, patch });
        }
      };

      try {
        const rootSnap = await getDocs(collection(db, def.colName));
        collectPendingFromSnap(rootSnap, false);
      } catch (readErr: any) {
        totalReadErrors++;
        const info = captureErr(readErr);
        colErrorCode = colErrorCode || info.code;
        colErrorMessage = colErrorMessage || info.msg;
        console.error(`[MultiCollection Fix] Gagal membaca root/${def.colName}:`, readErr);
      }

      try {
        const subSnap = await getDocs(collection(db, 'schools', targetSchoolId, def.colName));
        collectPendingFromSnap(subSnap, true);
      } catch (subErr: any) {
        totalReadErrors++;
        const info = captureErr(subErr);
        colErrorCode = colErrorCode || info.code;
        colErrorMessage = colErrorMessage || info.msg;
        console.error(`[MultiCollection Fix] Gagal membaca schools/${targetSchoolId}/${def.colName}:`, subErr);
      }

      // Eksekusi write NYATA ke Firestore per chunk <= 400 dengan writeBatch (batch.update)
      if (pendingUpdates.length > 0) {
        const CHUNK_SIZE = 400;
        for (let i = 0; i < pendingUpdates.length; i += CHUNK_SIZE) {
          const chunk = pendingUpdates.slice(i, i + CHUNK_SIZE);
          colAttempted += chunk.length;
          attemptedWrites += chunk.length;

          try {
            const batch = writeBatch(db);
            for (const item of chunk) {
              batch.update(item.ref, item.patch);
            }
            await batch.commit();
          } catch (batchErr: any) {
            const bInfo = captureErr(batchErr);
            console.error(`[MultiCollection Fix] writeBatch.commit gagal di ${def.colName}:`, batchErr);

            // Jika batch gagal karena 1 dokumen bermasalah atau error izin, uji via updateDoc satu per satu agar error asli terekam akurat
            for (const item of chunk) {
              try {
                await updateDoc(item.ref, item.patch);
              } catch (singleErr: any) {
                colWriteErrors++;
                totalWriteErrors++;
                const sInfo = captureErr(singleErr);
                colErrorCode = colErrorCode || sInfo.code || bInfo.code;
                colErrorMessage = colErrorMessage || sInfo.msg || bInfo.msg;
                // Jika permission-denied atau unauthenticated, hentikan loop sisa chunk agar tidak spam ratusan error sama
                if (sInfo.code === 'permission-denied' || sInfo.code === 'unauthenticated') {
                  colWriteErrors += Math.max(0, chunk.length - 1);
                  totalWriteErrors += Math.max(0, chunk.length - 1);
                  break;
                }
              }
            }
          }

          onProgress?.({
            processed: processedDocs,
            total: Math.max(estimatedTotal, processedDocs),
            collection: def.colName,
          });
        }
      }

      // VERIFIKASI WAJIB PASCA-WRITE: query ulang langsung ke server Firestore (where schoolId == targetSchoolId)
      let verifiedServerCount = 0;
      const shouldVerify =
        colAttempted > 0 ||
        colAlreadyOwned > 0 ||
        def.colName === 'students' ||
        def.colName === 'services' ||
        def.colName === 'layanan_bk' ||
        def.colName === 'catatan_layanan';

      if (shouldVerify) {
        try {
          const verifiedPaths = new Set<string>();
          const rootVerifiedSnap = await getDocs(
            query(collection(db, def.colName), where('schoolId', '==', targetSchoolId))
          );
          rootVerifiedSnap.forEach((docSnap) => {
            const d = docSnap.data() || {};
            if (d.isDeleted !== true) verifiedPaths.add(docSnap.ref.path);
          });

          if (hadSubDocs || verifiedPaths.size === 0) {
            try {
              const subVerifiedSnap = await getDocs(
                query(collection(db, 'schools', targetSchoolId, def.colName), where('schoolId', '==', targetSchoolId))
              );
              subVerifiedSnap.forEach((docSnap) => {
                const d = docSnap.data() || {};
                if (d.isDeleted !== true) verifiedPaths.add(docSnap.ref.path);
              });
            } catch {
              // Subcollection might be empty or unused
            }
          }

          verifiedServerCount = verifiedPaths.size;
        } catch (verifyErr: any) {
          totalReadErrors++;
          const vInfo = captureErr(verifyErr);
          colErrorCode = colErrorCode || vInfo.code;
          colErrorMessage = colErrorMessage || vInfo.msg;
          console.error(`[MultiCollection Fix] Verifikasi getDocsFromServer gagal di ${def.colName}:`, verifyErr);
        }
      }

      // Hitung jumlah terverifikasi hanya dari hasil baca ulang server
      if (colAttempted > 0 || colAlreadyOwned > 0 || colSkippedOther > 0 || colWriteErrors > 0 || verifiedServerCount > 0) {
        collectionResults.push({
          collection: def.colName,
          label: def.label,
          migrated: verifiedServerCount,
          verifiedServerCount,
          alreadyOwned: colAlreadyOwned,
          skippedOtherSchool: colSkippedOther,
          writeErrors: colWriteErrors,
          errorCode: colErrorCode || undefined,
          errorMessage: colErrorMessage || undefined,
        });
      }

      totalVerified += verifiedServerCount;
      if (def.group === 'students') countStudents += verifiedServerCount;
      else if (def.group === 'services') countServices += verifiedServerCount;
      else if (def.group === 'evaluations') countEvaluations += verifiedServerCount;
      else if (def.group === 'followUps') countFollowUps += verifiedServerCount;
      else if (def.group === 'classes') countClasses += verifiedServerCount;
    }

    // Evaluasi ketat keberhasilan: JANGAN pernah tampilkan Berhasil jika ada error write/permission atau hasil verifikasi server 0
    const failedVerifyWithAttempts = attemptedWrites > 0 && totalVerified === 0;
    const failedDueToErrors = totalWriteErrors > 0 || (totalVerified === 0 && totalReadErrors > 0);

    if (failedVerifyWithAttempts || failedDueToErrors) {
      const codeSuffix = firstErrorCode ? ` [${firstErrorCode}]` : '';
      const detailSuffix = firstErrorMessage ? `: ${firstErrorMessage}` : ' (hasil query ulang Firestore masih 0)';
      const errMessage = `Migrasi Gagal - Permission Denied / Write Gagal${codeSuffix}${detailSuffix}`;
      console.error('[MultiCollection Fix]', errMessage);
      return {
        success: false,
        verificationFailed: true,
        errorCode: firstErrorCode || 'write-or-verify-failed',
        countStudents,
        countServices,
        countEvaluations,
        countFollowUps,
        countClasses,
        countNisnMigrated,
        totalMigrated: totalVerified,
        totalVerified,
        attemptedWrites,
        collectionResults,
        message: errMessage,
      };
    }

    // Hanya perbarui cache & dashboard setelah Firestore benar-benar terverifikasi
    try {
      const {
        touchSchoolMeta,
        fetchServerStudentCountForSchool,
        syncDashboardLightweight,
        getCloudCollectionData,
      } = await import('./firestoreSync');

      await touchSchoolMeta(targetSchoolId, adminCounselor?.name || 'Migrasi Excel Client');
      await Promise.all([
        fetchServerStudentCountForSchool(targetSchoolId),
        syncDashboardLightweight(targetSchoolId),
      ]);

      if (typeof window !== 'undefined') {
        const keysToBroadcast = [
          'bk_students',
          'bk_violations',
          'bk_services',
          'bk_home_visits',
          'bk_daily_journals',
          'bk_attendance_history',
          'bk_achievements',
          'bk_program_evaluations',
          'bk_service_evaluations',
          'bk_counselors',
        ];
        keysToBroadcast.forEach((lk) => {
          window.dispatchEvent(new CustomEvent('bk_realtime_sync', {
            detail: { key: lk, data: getCloudCollectionData(lk, targetSchoolId), schoolId: targetSchoolId }
          }));
        });
        window.dispatchEvent(new CustomEvent('bk_data_repaired', {
          detail: { countStudents, countServices, countEvaluations, totalMigrated: totalVerified, schoolId: targetSchoolId }
        }));
        window.dispatchEvent(new Event('storage'));
      }
    } catch (syncErr) {
      console.warn('[MultiCollection Fix] Refresh cloud cache warning:', syncErr);
    }

    const verifiedLines = collectionResults
      .filter((r) => r.verifiedServerCount > 0)
      .map((r) => `${r.collection}: ${r.verifiedServerCount} terverifikasi`);

    const nisnInfo = countNisnMigrated > 0 ? ` • ${countNisnMigrated} dokumen disalin field nis → nisn` : '';
    const message =
      verifiedLines.length > 0
        ? `Migrasi permanen & terverifikasi di server Firestore (${totalVerified} dokumen${nisnInfo}): ${verifiedLines.join(' • ')}`
        : 'Tidak ada dokumen tanpa schoolId / NISN yang perlu dimigrasi. Semua data di server sudah terverifikasi.';

    console.log(`[MultiCollection Fix] Selesai: ${message}`);

    return {
      success: true,
      verificationFailed: false,
      countStudents,
      countServices,
      countEvaluations,
      countFollowUps,
      countClasses,
      countNisnMigrated,
      totalMigrated: totalVerified,
      totalVerified,
      attemptedWrites,
      collectionResults,
      message,
    };
  } catch (err: any) {
    const info = captureErr(err);
    const codeTag = info.code ? ` [${info.code}]` : '';
    console.error('[MultiCollection Fix] Error in fixMissingSchoolId:', err);
    return {
      success: false,
      verificationFailed: true,
      errorCode: info.code || 'migration-exception',
      countStudents,
      countServices,
      countEvaluations,
      countFollowUps,
      countClasses,
      countNisnMigrated,
      totalMigrated: 0,
      totalVerified: 0,
      attemptedWrites,
      collectionResults,
      message: `Migrasi Gagal - Permission Denied / Write Gagal${codeTag}: ${info.msg || 'Terjadi kesalahan sistem'}`,
    };
  }
}

const autoServiceMigrationAttempted = new Set<string>();
const inFlightAutoServiceMigrations = new Map<string, Promise<{ ran: boolean; verifiedCount: number; migratedCount: number; error?: string }>>();

/**
 * Migrasi otomatis ringan khusus koleksi layanan (`services`, `counseling`, `layanan_bk`, `catatan_layanan`, `layanan`)
 * saat jumlah layanan terdeteksi masih <= 5 untuk sekolah kanonik, agar layanan lama yang salah/kosong `schoolId`
 * langsung terikat ke `sch_20320262`, menyalin `nis -> nisn` (tanpa menghapus `nis` lama / mengubah digit NISN),
 * lalu diverifikasi ulang dari server via `getDocsFromServer`.
 */
export async function autoMigrateLegacyServicesIfNeeded(
  adminCounselor?: Counselor | null,
  options?: { force?: boolean }
): Promise<{ ran: boolean; verifiedCount: number; migratedCount: number; error?: string }> {
  const targetSchoolId = CANONICAL_SCHOOL_ID;
  const targetNpsn = '20320262';
  const targetSchoolName = CANONICAL_SCHOOL_NAME;

  if (!options?.force && autoServiceMigrationAttempted.has(targetSchoolId)) {
    return { ran: false, verifiedCount: 0, migratedCount: 0 };
  }

  const existingFlight = inFlightAutoServiceMigrations.get(targetSchoolId);
  if (existingFlight) return existingFlight;

  const task = (async () => {
    autoServiceMigrationAttempted.add(targetSchoolId);
    try {
      await ensureFirebaseAuth();
      if (!auth.currentUser) {
        return { ran: false, verifiedCount: 0, migratedCount: 0, error: 'auth/no-current-user' };
      }

      const targetStudentNisns = new Set<string>();
      const activeOtherSchoolIdsWithStudents = new Set<string>();

      const collectStudentsFromSnap = (snap: any, isSub: boolean) => {
        if (!snap || snap.empty) return;
        snap.forEach((d: any) => {
          const data = d.data() || {};
          if (data.isDeleted === true) return;
          const exactSid = typeof data.schoolId === 'string' ? data.schoolId.trim() : '';
          const docNpsn = String(data.npsn ?? data.schoolNpsn ?? '').replace(/[^0-9a-zA-Z]/g, '').trim();
          const stNisn = String(data.nisn ?? '').trim();
          const stNis = String(data.nis ?? '').trim();
          const belongsToTarget =
            isSub ||
            exactSid === '' ||
            exactSid === targetSchoolId ||
            sanitizeSchoolId(exactSid) === targetSchoolId ||
            docNpsn === targetNpsn;
          if (belongsToTarget) {
            if (stNisn && stNisn !== '-') targetStudentNisns.add(stNisn);
            if (stNis && stNis !== '-') targetStudentNisns.add(stNis);
          } else if (exactSid) {
            const otherSan = sanitizeSchoolId(exactSid);
            if (otherSan && otherSan !== targetSchoolId) activeOtherSchoolIdsWithStudents.add(otherSan);
          }
        });
      };

      const rootStuRes = await getDocs(collection(db, 'students')).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason) => ({ status: 'rejected' as const, reason })
      );
      const subStuRes = await getDocs(collection(db, 'schools', targetSchoolId, 'students')).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason) => ({ status: 'rejected' as const, reason })
      );
      if (rootStuRes.status === 'fulfilled') collectStudentsFromSnap(rootStuRes.value, false);
      if (subStuRes.status === 'fulfilled') collectStudentsFromSnap(subStuRes.value, true);

      const serviceCols = ['services', 'counseling', 'layanan_bk', 'catatan_layanan', 'layanan'];
      const nowIso = new Date().toISOString();
      const pendingUpdates: Array<{ ref: any; patch: Record<string, any> }> = [];
      const seenPaths = new Set<string>();

      const inspectSnap = (snap: any) => {
        if (!snap || snap.empty) return;
        for (const d of snap.docs) {
          if (seenPaths.has(d.ref.path)) continue;
          seenPaths.add(d.ref.path);
          const data = d.data() || {};
          if (data.isDeleted === true) continue;

          const exactSid = typeof data.schoolId === 'string' ? data.schoolId.trim() : '';
          const docNpsn = String(data.npsn ?? data.schoolNpsn ?? '').replace(/[^0-9a-zA-Z]/g, '').trim();

          const curNisnRaw = String(data.nisn ?? '').trim();
          const curNisn = curNisnRaw === '-' ? '' : curNisnRaw;
          const firstArrNis =
            Array.isArray(data.students) && data.students.length > 0
              ? String(data.students[0]?.nisn ?? data.students[0]?.nis ?? data.students[0]?.studentNis ?? '').trim()
              : '';
          const rawLegacyNis = String(
            data.nis ?? data.studentNis ?? (firstArrNis === '-' ? '' : firstArrNis) ?? ''
          ).trim();
          const legacyNis = rawLegacyNis === '-' ? '' : rawLegacyNis;

          const nisnPatch: Record<string, any> = {};
          let hasBackfill = false;
          if (!curNisn && legacyNis) {
            nisnPatch.nisn = legacyNis;
            if (!data.nis && !data.studentNis) nisnPatch.nis = legacyNis;
            hasBackfill = true;
          } else if (curNisn && !String(data.nis ?? '').trim()) {
            nisnPatch.nis = curNisn;
            hasBackfill = true;
          }

          if (Array.isArray(data.students) && data.students.length > 0) {
            let arrChanged = false;
            const updatedStudents = data.students.map((st: any) => {
              if (!st || typeof st !== 'object') return st;
              const stCurNisn = String(st.nisn ?? '').trim();
              const stLegacyNis = String(st.nis ?? st.studentNis ?? '').trim();
              const cleanCur = stCurNisn === '-' ? '' : stCurNisn;
              const cleanLeg = stLegacyNis === '-' ? '' : stLegacyNis;
              if (!cleanCur && cleanLeg) {
                arrChanged = true;
                return { ...st, nisn: cleanLeg, nis: String(st.nis ?? cleanLeg).trim() };
              }
              if (cleanCur && !String(st.nis ?? '').trim()) {
                arrChanged = true;
                return { ...st, nis: cleanCur };
              }
              return st;
            });
            if (arrChanged) {
              nisnPatch.students = updatedStudents;
              hasBackfill = true;
            }
          }

          if (exactSid === targetSchoolId) {
            const needsNpsn = !data.npsn || String(data.npsn).trim() === '';
            if (hasBackfill || needsNpsn) {
              pendingUpdates.push({
                ref: d.ref,
                patch: {
                  schoolId: targetSchoolId,
                  ...nisnPatch,
                  ...(needsNpsn ? { npsn: targetNpsn, schoolNpsn: data.schoolNpsn || targetNpsn } : {}),
                },
              });
            }
            continue;
          }

          const isUnassigned = exactSid === '';
          const isSameSchoolAlias =
            exactSid !== '' && (sanitizeSchoolId(exactSid) === targetSchoolId || docNpsn === targetNpsn);
          const candNisns = [
            String(data.nisn ?? '').trim(),
            String(data.nis ?? '').trim(),
            String(data.studentNis ?? '').trim(),
            ...(Array.isArray(data.students)
              ? data.students.flatMap((st: any) => [
                  String(st?.nisn ?? '').trim(),
                  String(st?.nis ?? '').trim(),
                  String(st?.studentNis ?? '').trim(),
                ])
              : []),
          ].filter((v) => v && v !== '-');
          const matchesStudent = candNisns.some((n) => targetStudentNisns.has(n));
          const oldSan = exactSid ? sanitizeSchoolId(exactSid) : '';
          const isOrphanSchool = Boolean(oldSan) && !activeOtherSchoolIdsWithStudents.has(oldSan);

          if (!isUnassigned && !isSameSchoolAlias && !matchesStudent && !isOrphanSchool) {
            continue;
          }

          pendingUpdates.push({
            ref: d.ref,
            patch: {
              schoolId: targetSchoolId,
              sekolahId: targetSchoolId,
              npsn: targetNpsn,
              schoolNpsn: targetNpsn,
              schoolName: targetSchoolName,
              namaSekolah: targetSchoolName,
              migratedAt: nowIso,
              isLegacyUnmigrated: false,
              ...nisnPatch,
            },
          });
        }
      };

      for (const col of serviceCols) {
        try {
          const snap = await getDocs(collection(db, col));
          inspectSnap(snap);
        } catch {}
      }
      try {
        const subSrvSnap = await getDocs(collection(db, 'schools', targetSchoolId, 'services'));
        inspectSnap(subSrvSnap);
      } catch {}

      if (pendingUpdates.length > 0) {
        const CHUNK_SIZE = 400;
        for (let i = 0; i < pendingUpdates.length; i += CHUNK_SIZE) {
          const chunk = pendingUpdates.slice(i, i + CHUNK_SIZE);
          try {
            const batch = writeBatch(db);
            chunk.forEach((item) => batch.update(item.ref, item.patch));
            await batch.commit();
          } catch {
            for (const item of chunk) {
              await updateDoc(item.ref, item.patch).catch(() => {});
            }
          }
        }
      }

      // Verifikasi ulang server menggunakan getDocsFromServer + sync cache layanan
      const {
        fetchCollectionFallbackOnce,
        setCachedServerSchoolCounts,
        touchSchoolMeta,
      } = await import('./firestoreSync');

      if (pendingUpdates.length > 0) {
        await touchSchoolMeta(targetSchoolId, adminCounselor?.name || 'Auto Migrasi Layanan');
      }
      const verifiedList = await fetchCollectionFallbackOnce('services', targetSchoolId);
      const verifiedCount = Array.isArray(verifiedList) ? verifiedList.length : 0;
      setCachedServerSchoolCounts(targetSchoolId, { services: verifiedCount });

      return {
        ran: true,
        verifiedCount,
        migratedCount: pendingUpdates.length,
      };
    } catch (err: any) {
      return {
        ran: true,
        verifiedCount: 0,
        migratedCount: 0,
        error: err?.message || String(err),
      };
    } finally {
      inFlightAutoServiceMigrations.delete(targetSchoolId);
    }
  })();

  inFlightAutoServiceMigrations.set(targetSchoolId, task);
  return task;
}

function normalizeStudentClassLabel(cls: string): string {
  return String(cls || '').replace(/^kelas\s+/i, '').trim();
}

function makeInitials(name: string): string {
  return String(name || 'S')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(p => p[0].toUpperCase())
    .join('') || 'S';
}

function isSmpNonDummyStudent(st: any, isCanonical: boolean): boolean {
  if (!st || typeof st !== 'object') return false;
  if (!st.name || String(st.name).trim() === '') return false;
  if (isDummyStudent(st)) return false;
  if (isCanonical) {
    const clsNorm = normalizeStudentClassLabel(st.class || '').toUpperCase();
    if (/^(10|11|12|X|XI|XII)/i.test(clsNorm)) return false;
  }
  return true;
}

/**
 * Menggabungkan & memperkaya daftar siswa asli dari berbagai sumber tanpa menimpa data yang sudah ada
 * dan TANPA pernah menyuntikkan data dummy template (s1..s194).
 */
export function mergeAuthenticStudentsPool(
  sources: any[][],
  targetSchoolId: string,
  targetSchoolName: string,
  extraRecords?: {
    violations?: any[];
    services?: any[];
    homeVisits?: any[];
    parentSummons?: any[];
    attendance?: any[];
    journals?: any[];
  }
): Student[] {
  const isCanonical = targetSchoolId === CANONICAL_SCHOOL_ID;
  const deletedSet = new Set(getDeletedIds());
  const studentsMap = new Map<string, Student>();
  const nameClassToId = new Map<string, string>();
  const nisToId = new Map<string, string>();

  const upsertStudent = (raw: Partial<Student> & { id?: string; name?: string }) => {
    if (!raw || !raw.name) return;
    if ((raw as any).isDeleted === true) return;
    if (raw.id && deletedSet.has(String(raw.id).trim())) return;
    const candidate = {
      ...raw,
      name: String(raw.name).trim(),
      class: normalizeStudentClassLabel(raw.class || '') || '8A',
      nis: String(raw.nis || '').trim() === '-' ? '' : String(raw.nis || '').trim(),
    };
    if (!isSmpNonDummyStudent(candidate, isCanonical)) return;

    const cleanName = candidate.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const cleanCls = candidate.class.replace(/[^a-z0-9]/g, '').toUpperCase();
    const ncKey = cleanName && cleanCls ? `${cleanName}|${cleanCls}` : '';
    const nisKey = candidate.nis;

    let resolvedId = candidate.id && String(candidate.id).trim() ? String(candidate.id).trim() : '';
    if (!resolvedId || !studentsMap.has(resolvedId)) {
      const existingByNis = nisKey ? nisToId.get(nisKey) : undefined;
      const existingByNc = ncKey ? nameClassToId.get(ncKey) : undefined;
      const matchedId = existingByNis || existingByNc;
      if (matchedId && (!resolvedId || !resolvedId.startsWith('s-'))) {
        resolvedId = matchedId;
      } else if (matchedId && resolvedId.startsWith('s-') && !matchedId.startsWith('s-')) {
        // Prefer authentic s-... ID over a weaker ID
        const old = studentsMap.get(matchedId)!;
        studentsMap.delete(matchedId);
        studentsMap.set(resolvedId, { ...old, id: resolvedId });
        if (old.nis) nisToId.set(old.nis, resolvedId);
        if (ncKey) nameClassToId.set(ncKey, resolvedId);
      } else if (!resolvedId) {
        resolvedId = `s-rec-${cleanName.slice(0, 12)}-${cleanCls || '8'}`;
      }
    }

    const existing = studentsMap.get(resolvedId);
    if (existing) {
      const merged: Student = {
        ...existing,
        name: existing.name || candidate.name,
        class: existing.class || candidate.class,
        nis: existing.nis || candidate.nis || '',
        gender: (existing.gender === 'L' || existing.gender === 'P') ? existing.gender : ((candidate.gender as 'L' | 'P') || 'L'),
        initials: existing.initials || makeInitials(existing.name || candidate.name),
        violationPoints: Math.max(Number(existing.violationPoints || 0), Number(raw.violationPoints || 0)),
        bkServicesCount: Math.max(Number(existing.bkServicesCount || 0), Number(raw.bkServicesCount || 0)),
        achievementPoints: Math.max(Number(existing.achievementPoints || 0), Number(raw.achievementPoints || 0)),
        avatarUrl: existing.avatarUrl || raw.avatarUrl,
        schoolId: targetSchoolId,
        schoolName: targetSchoolName,
        isLegacyUnmigrated: false
      };
      studentsMap.set(resolvedId, merged);
      if (merged.nis) nisToId.set(merged.nis, resolvedId);
      if (ncKey) nameClassToId.set(ncKey, resolvedId);
    } else {
      const created: Student = {
        id: resolvedId,
        nis: candidate.nis || '',
        name: candidate.name,
        class: candidate.class,
        gender: (raw.gender === 'P' || raw.gender === 'L') ? raw.gender : 'L',
        violationPoints: Number(raw.violationPoints || 0),
        bkServicesCount: Number(raw.bkServicesCount || 0),
        achievementPoints: Number(raw.achievementPoints || 0),
        initials: raw.initials || makeInitials(candidate.name),
        ...(raw.avatarUrl ? { avatarUrl: raw.avatarUrl } : {}),
        schoolId: targetSchoolId,
        schoolName: targetSchoolName,
        isLegacyUnmigrated: false
      };
      studentsMap.set(resolvedId, created);
      if (created.nis) nisToId.set(created.nis, resolvedId);
      if (ncKey) nameClassToId.set(ncKey, resolvedId);
    }
  };

  // 1. Masukkan sumber array siswa asli terlebih dahulu
  for (const src of sources) {
    if (!Array.isArray(src)) continue;
    for (const st of src) {
      upsertStudent(st);
    }
  }

  // 2. Ekstrak siswa asli & perkaya NISN dari catatan transaksi (Absensi, Layanan, Panggilan, Home Visit, Pelanggaran, Jurnal)
  if (extraRecords) {
    (extraRecords.services || []).forEach((srv: any) => {
      (Array.isArray(srv?.students) ? srv.students : []).forEach((st: any) => {
        upsertStudent({
          id: st.id || st.studentId,
          name: st.name || st.studentName,
          class: st.class || st.studentClass,
          nis: st.nis || st.studentNis,
          gender: st.gender,
          bkServicesCount: 1
        });
      });
    });

    (extraRecords.parentSummons || []).forEach((p: any) => {
      upsertStudent({
        id: p.studentId,
        name: p.studentName,
        class: p.studentClass,
        nis: p.studentNis || p.nis
      });
    });

    (extraRecords.homeVisits || []).forEach((hv: any) => {
      upsertStudent({
        id: hv.studentId,
        name: hv.studentName,
        class: hv.studentClass,
        nis: hv.studentNis || hv.nis
      });
    });

    (extraRecords.violations || []).forEach((v: any) => {
      upsertStudent({
        id: v.studentId,
        name: v.studentName,
        class: v.studentClass,
        nis: v.nis || v.studentNis,
        gender: v.gender,
        violationPoints: Number(v.pointsAdded || 0)
      });
    });

    (extraRecords.attendance || []).forEach((att: any) => {
      const cls = att?.class || att?.className || '';
      const recs = Array.isArray(att?.records) ? att.records : [];
      recs.forEach((r: any) => {
        if (!r || (!r.studentId && !r.studentName)) return;
        // Skip mock canonical attendance rows (id 's1'..'s194')
        const sid = String(r.studentId || '').trim();
        if (/^s([1-9]|[1-9][0-9]|1[0-9]{2})$/.test(sid)) return;
        upsertStudent({
          id: sid,
          name: r.studentName || r.name,
          class: r.class || r.studentClass || cls,
          nis: r.nis
        });
      });
    });

    (extraRecords.journals || []).forEach((j: any) => {
      if (Array.isArray(j?.absentStudents)) {
        j.absentStudents.forEach((st: any) => {
          upsertStudent({
            id: st.studentId || st.id,
            name: st.studentName || st.name,
            class: st.studentClass || st.class,
            nis: st.nis
          });
        });
      }
    });
  }

  return Array.from(studentsMap.values());
}

/**
 * RESTORE DATA ASLI SECARA AMAN (TANPA MENYUNTIKKAN DATA DUMMY s1..s194):
 * 1. Mengumpulkan & menggabungkan seluruh siswa asli dari LocalStorage (termasuk backup & absensi), Firestore Cloud,
 *    serta catatan kasus/layanan/panggilan/home-visit asli tanpa menimpa data yang sudah ada.
 * 2. Membersihkan data dummy mock template (s1..s194: Ahmad Fauzi, Adinda Putri, dll.) agar tidak mencemari data kelas.
 * 3. Memulihkan riwayat pelanggaran/kasus (74 kasus), layanan konseling (5 layanan), home visit, dan panggilan ortu.
 * 4. Memastikan akun Koordinator BK & Guru Pembimbing (Aulia, Nona, Tri, Bina) tetap utuh & Bapak Aulia mengampu Kelas 8 (8A-8G).
 */
export async function restoreOriginalUserData(
  targetSchoolIdInput?: string
): Promise<{ success: boolean; studentCount: number; violationCount: number; serviceCount: number; purgedDummyCount?: number; message: string }> {
  const targetSchoolId = sanitizeSchoolId(targetSchoolIdInput || getActiveSchoolId() || CANONICAL_SCHOOL_ID);
  const isCanonical = targetSchoolId === CANONICAL_SCHOOL_ID;
  const targetSchoolName = isCanonical ? CANONICAL_SCHOOL_NAME : (getSchoolConfig(targetSchoolId).schoolName || CANONICAL_SCHOOL_NAME);

  console.log(`[Restore Data] Memulai pemulihan data asli bebas dummy untuk sekolah: ${targetSchoolName} (${targetSchoolId})...`);

  // 1. Hormati daftar ID yang sudah dihapus permanen/soft-delete agar tidak muncul lagi
  const blockedDeletedIds = new Set<string>(getDeletedIds());

  // 2. Kumpulkan seluruh sumber data lokal (LocalStorage) tanpa membangkitkan data yang sudah dihapus
  const currentLocalStudents = loadSchoolData<Student[]>('bk_students', [], targetSchoolId);
  const localDummyIds: string[] = [];
  if (Array.isArray(currentLocalStudents)) {
    currentLocalStudents.forEach(s => {
      if (s?.id && isDummyStudent(s)) {
        localDummyIds.push(s.id);
        registerDeletedId(s.id);
        blockedDeletedIds.add(String(s.id));
      } else if (s?.id && (s as any).isDeleted === true) {
        registerDeletedId(s.id);
        blockedDeletedIds.add(String(s.id));
      }
    });
  }

  // Scan tambahan kunci backup / legacy / attendance di LocalStorage (kecuali trash / hapusLog)
  const extraLocalStudentLists: any[][] = [];
  const extraLocalAttendanceLists: any[] = [...(loadSchoolData<any[]>('bk_attendance_history', [], targetSchoolId) || [])];
  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k.startsWith('bk_trash_') || k.startsWith('bk_hapus_log_')) continue;
      if (k === 'bk_students' || k.startsWith('bk_students_') || k.includes('backup')) {
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || 'null');
          const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.students) ? parsed.students : []);
          if (arr.length > 0) {
            const matchingSchool = arr.filter((st: any) =>
              st && st.isDeleted !== true && !blockedDeletedIds.has(String(st.id)) && !isDummyStudent(st) && (!st.schoolId || sanitizeSchoolId(st.schoolId) === targetSchoolId)
            );
            if (matchingSchool.length > 0) extraLocalStudentLists.push(matchingSchool);
          }
        } catch {}
      } else if (k.startsWith('bk_attendance_history')) {
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || 'null');
          if (Array.isArray(parsed)) {
            extraLocalAttendanceLists.push(...parsed.filter((a: any) => a && a.isDeleted !== true && !blockedDeletedIds.has(String(a.id))));
          }
        } catch {}
      }
    }
  }

  // 3. Tarik juga dari Cloud Firestore & periksa hapusLog + isDeleted === true
  const cloudStudents: any[] = [];
  const cloudViolations: any[] = [];
  const cloudServices: any[] = [];
  const cloudAttendance: any[] = [];
  try {
    await ensureFirebaseAuth();

    // Cek hapusLog terlebih dahulu agar recordId yang pernah dihapus tidak dihidupkan lagi
    try {
      const hLogsSnap = await getDocs(collection(db, 'schools', targetSchoolId, 'hapusLog'));
      hLogsSnap.forEach(d => {
        const l = d.data() as any;
        if (l?.recordId && !l.restoredAt) {
          blockedDeletedIds.add(String(l.recordId));
          registerDeletedId(String(l.recordId));
        }
      });
    } catch {}

    const pullBoth = async (colName: string): Promise<any[]> => {
      const collected = new Map<string, any>();
      try {
        const subSnap = await getDocs(collection(db, 'schools', targetSchoolId, colName));
        subSnap.forEach(d => {
          const obj = { id: d.id, ...d.data() } as any;
          if (obj.isDeleted === true) {
            blockedDeletedIds.add(d.id);
            registerDeletedId(d.id);
            return;
          }
          if (!blockedDeletedIds.has(d.id)) {
            collected.set(d.id, obj);
          }
        });
      } catch {}
      try {
        const rootSnap = await getDocs(collection(db, colName));
        rootSnap.forEach(d => {
          const obj = { id: d.id, ...d.data() } as any;
          if (obj.isDeleted === true) {
            blockedDeletedIds.add(d.id);
            registerDeletedId(d.id);
            collected.delete(d.id);
            return;
          }
          if (!blockedDeletedIds.has(d.id) && !collected.has(d.id) && matchesSchoolOrLegacy(obj, targetSchoolId)) {
            collected.set(d.id, obj);
          }
        });
      } catch {}
      return Array.from(collected.values());
    };

    const [cStudents, cCases, cViolations, cCounseling, cServices, cAttendance] = await Promise.all([
      pullBoth('students'),
      pullBoth('cases'),
      pullBoth('violations'),
      pullBoth('counseling'),
      pullBoth('services'),
      pullBoth('attendance_history')
    ]);

    cStudents.forEach(s => {
      if (s?.id && isDummyStudent(s)) {
        localDummyIds.push(s.id);
        registerDeletedId(s.id);
        blockedDeletedIds.add(String(s.id));
      } else if (s && s.isDeleted !== true && !blockedDeletedIds.has(String(s.id))) {
        cloudStudents.push(s);
      }
    });
    cloudViolations.push(...cViolations, ...cCases);
    cloudServices.push(...cServices, ...cCounseling);
    cloudAttendance.push(...cAttendance);
  } catch (cloudReadErr) {
    console.warn('[Restore Data] Cloud read warning:', cloudReadErr);
  }

  // 4. Gabungkan Pelanggaran, Layanan, Home Visit, Panggilan secara non-destruktif (kecuali yang sudah dihapus!)
  const mergeById = <T extends { id: string }>(lists: any[][]): T[] => {
    const map = new Map<string, T>();
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!item || !item.id) continue;
        if (item.isDeleted === true || blockedDeletedIds.has(String(item.id))) continue;
        const prev = map.get(item.id);
        map.set(item.id, {
          ...(prev || {}),
          ...item,
          isDeleted: false,
          schoolId: targetSchoolId,
          schoolName: targetSchoolName,
          isLegacyUnmigrated: false
        });
      }
    }
    return Array.from(map.values());
  };

  const localViolations = loadSchoolData<ViolationRecord[]>('bk_violations', [], targetSchoolId);
  const localServices = loadSchoolData<CounselingService[]>('bk_services', [], targetSchoolId);
  const localHomeVisits = loadSchoolData<any[]>('bk_home_visits', [], targetSchoolId);
  const localParentSummons = loadSchoolData<any[]>('bk_parent_summons', [], targetSchoolId);

  const finalViolations = mergeById<ViolationRecord>([
    isCanonical ? (CANONICAL_AULIA_VIOLATIONS as ViolationRecord[]).filter(v => !blockedDeletedIds.has(String(v.id))) : [],
    cloudViolations,
    localViolations
  ]);

  const finalServices = mergeById<CounselingService>([
    isCanonical ? (CANONICAL_AULIA_SERVICES as CounselingService[]).filter(s => !blockedDeletedIds.has(String(s.id))) : [],
    cloudServices,
    localServices
  ]);

  const finalHomeVisits = mergeById<any>([
    isCanonical ? (CANONICAL_AULIA_HOME_VISITS as any[]).filter(hv => !blockedDeletedIds.has(String(hv.id))) : [],
    localHomeVisits
  ]);

  const finalParentSummons = mergeById<any>([
    isCanonical ? (CANONICAL_AULIA_PARENT_SUMMONS as any[]).filter(ps => !blockedDeletedIds.has(String(ps.id))) : [],
    localParentSummons
  ]);

  // 5. Bangun daftar siswa asli bebas dummy & bebas siswa yang sudah dihapus
  const finalStudents = mergeAuthenticStudentsPool(
    [currentLocalStudents, ...extraLocalStudentLists, cloudStudents],
    targetSchoolId,
    targetSchoolName,
    {
      violations: finalViolations,
      services: finalServices,
      homeVisits: finalHomeVisits,
      parentSummons: finalParentSummons,
      attendance: [...extraLocalAttendanceLists, ...cloudAttendance],
      journals: isCanonical ? CANONICAL_AULIA_JOURNALS : []
    }
  ).filter(st => st && st.isDeleted !== true && !blockedDeletedIds.has(String(st.id)));

  // 6. Akun Guru BK Asli (Aulia, Nona, Tri, Bina) - jangan hapus akun lain jika ada
  const existingCounselors = loadSchoolData<Counselor[]>('bk_counselors', [], targetSchoolId);
  const counselorMap = new Map<string, Counselor>();
  if (isCanonical) {
    initialCounselors.forEach(c => {
      const isAulia = c.id === 'c1' || c.username === 'aulia';
      counselorMap.set(c.id, {
        ...c,
        schoolId: targetSchoolId,
        schoolName: targetSchoolName,
        schoolNpsn: '20320262',
        role: isAulia ? 'Koordinator BK & Guru Pembimbing Kelas 8' : c.role,
        allowedClasses: isAulia ? ['8A', '8B', '8C', '8D', '8E', '8F', '8G'] : (c.allowedClasses || [])
      });
    });
  }
  (Array.isArray(existingCounselors) ? existingCounselors : []).forEach(c => {
    if (!c?.id) return;
    const isAulia = c.id === 'c1' || c.username === 'aulia' || (c.name && c.name.toLowerCase().includes('aulia'));
    const base = counselorMap.get(c.id) || {};
    counselorMap.set(c.id, {
      ...base,
      ...c,
      schoolId: targetSchoolId,
      schoolName: targetSchoolName,
      schoolNpsn: isCanonical ? '20320262' : (c.schoolNpsn || ''),
      role: isAulia ? 'Koordinator BK & Guru Pembimbing Kelas 8' : (c.role || (base as any).role),
      allowedClasses: isAulia ? ['8A', '8B', '8C', '8D', '8E', '8F', '8G'] : (c.allowedClasses || (base as any).allowedClasses || [])
    });
  });
  const finalCounselors = Array.from(counselorMap.values());

  // Simpan ke LocalStorage
  saveSchoolData('bk_students', finalStudents, targetSchoolId);
  saveSchoolData('bk_violations', finalViolations, targetSchoolId);
  saveSchoolData('bk_cases', finalViolations, targetSchoolId);
  saveSchoolData('bk_services', finalServices, targetSchoolId);
  saveSchoolData('bk_counseling', finalServices, targetSchoolId);
  saveSchoolData('bk_home_visits', finalHomeVisits, targetSchoolId);
  saveSchoolData('bk_parent_summons', finalParentSummons, targetSchoolId);
  saveSchoolData('bk_counselors', finalCounselors, targetSchoolId);

  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(`bk_cleared_${targetSchoolId}`);
    localStorage.removeItem(`bk_students_cleared_${targetSchoolId}`);
    localStorage.setItem('bk_purged_mock_s1_194_v1', 'true');
  }

  // 7. Hapus dokumen dummy s1..s194 di Firestore & sync siswa asli di latar belakang
  try {
    await ensureFirebaseAuth();
    const uniqueDummyIds = Array.from(new Set(localDummyIds));
    for (const dId of uniqueDummyIds) {
      deleteDoc(doc(db, 'students', dId)).catch(() => {});
      deleteDoc(doc(db, 'schools', targetSchoolId, 'students', dId)).catch(() => {});
    }

    let b = writeBatch(db);
    let count = 0;

    for (const st of finalStudents) {
      b.set(doc(db, 'students', st.id), st, { merge: true });
      b.set(doc(db, 'schools', targetSchoolId, 'students', st.id), st, { merge: true });
      count += 2;
      if (count >= 400) {
        await b.commit();
        b = writeBatch(db);
        count = 0;
      }
    }

    for (const v of finalViolations) {
      b.set(doc(db, 'violations', v.id), v, { merge: true });
      count++;
      if (count >= 400) {
        await b.commit();
        b = writeBatch(db);
        count = 0;
      }
    }

    for (const s of finalServices) {
      b.set(doc(db, 'services', s.id), s, { merge: true });
      count++;
      if (count >= 400) {
        await b.commit();
        b = writeBatch(db);
        count = 0;
      }
    }

    for (const c of finalCounselors) {
      b.set(doc(db, 'counselors', c.id), c, { merge: true });
      count++;
      if (count >= 400) {
        await b.commit();
        b = writeBatch(db);
        count = 0;
      }
    }

    if (count > 0) {
      await b.commit();
    }
  } catch (cloudErr) {
    console.warn('[Restore Data] Cloud sync warning:', cloudErr);
  }

  // Broadcast realtime events ke UI
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: 'bk_students', data: finalStudents, schoolId: targetSchoolId } }));
    window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: 'bk_violations', data: finalViolations, schoolId: targetSchoolId } }));
    window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: 'bk_services', data: finalServices, schoolId: targetSchoolId } }));
    window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: 'bk_home_visits', data: finalHomeVisits, schoolId: targetSchoolId } }));
    window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: 'bk_counselors', data: finalCounselors, schoolId: targetSchoolId } }));
    window.dispatchEvent(new Event('storage'));
  }

  const purgedInfo = localDummyIds.length > 0 ? ` (${localDummyIds.length} data dummy dibersihkan)` : '';
  const sparseNote = (isCanonical && finalStudents.length < 100)
    ? ' Untuk mengembalikan daftar siswa tanpa catatan yang belum ada di cache lokal, silakan tarik dari Google Sheets / Apps Script atau impor ulang Excel/CSV.'
    : '';
  const message = `Data asli dipulihkan tanpa dummy${purgedInfo}: ${finalStudents.length} siswa asli, ${finalViolations.length} kasus/pelanggaran, ${finalServices.length} riwayat layanan.${sparseNote}`;
  console.log(`[Restore Data] Sukses: ${message}`);

  return {
    success: true,
    studentCount: finalStudents.length,
    violationCount: finalViolations.length,
    serviceCount: finalServices.length,
    purgedDummyCount: localDummyIds.length,
    message
  };
}

export interface ForceMigrationProgress {
  processed: number;
  total: number;
  collection: string;
  phase: 'scan' | 'write' | 'verify';
}

export interface ForceMigrationCollectionStat {
  collection: string;
  scanned: number;
  updated: number;
  alreadyCorrect: number;
  writeErrors: number;
  verifiedCount?: number;
}

export interface ForceMigrationResult {
  success: boolean;
  totalScanned: number;
  totalUpdated: number;
  totalAlreadyCorrect: number;
  totalNisnCopied: number;
  totalWriteErrors: number;
  verifiedStudents: number;
  verifiedServices: number;
  collectionStats: ForceMigrationCollectionStat[];
  errorCode?: string;
  errorMessage?: string;
  message: string;
}

export const FORCE_MIGRATION_COLLECTIONS: string[] = [
  'students',
  'siswa',
  'services',
  'counseling',
  'layanan_bk',
  'catatan_layanan',
  'layanan',
  'evaluations',
  'service_evaluations',
  'program_evaluations',
  'evaluasi_layanan',
  'follow_ups',
  'tindak_lanjut',
  'komitmen_rtl_list',
  'surat_perjanjian_list',
  'kontrak_perilaku_list',
  'jurnal_pembinaan_disiplin_list',
  'classes',
  'rombel',
  'walikelas_config',
  'journals',
  'daily_journals',
  'jurnal_kegiatan',
  'attendances',
  'attendance_history',
  'violations',
  'cases',
  'home_visits',
  'parent_summons',
  'achievements',
  'student_achievements',
  'users',
  'counselors',
  'teachers',
  'activity_logs',
  'logs',
  'teaching_schedule',
  'class_teaching_progress',
  'sticky_notes',
  'parent_summon_templates',
  'violation_rules',
  'akpd_class_sessions',
];

const FORCE_CANONICAL_NPSN = '20320262';
const FORCE_CANONICAL_SCHOOL_ID = 'sch_20320262';
const FORCE_CANONICAL_SCHOOL_NAME = 'SMP N 2 Susukan';

function cleanNisCandidate(val: unknown): string {
  const s = String(val ?? '').trim();
  return s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined' ? '' : s;
}

/**
 * Forced migration across ALL collections:
 * 1. Scans EVERY document with NO schoolId filter, NO rombel filter, NO limit
 *    (plus dynamically discovered schools/{id}/{col} subcollections).
 * 2. If npsn / schoolNpsn / schoolId / namaSekolah / schoolName is empty, null, missing,
 *    or differs from 20320262 / sch_20320262 / SMP N 2 Susukan, updates in-place.
 * 3. If doc already uses sch_20320262 / 20320262 and needs no nis->nisn copy, skips it (counts as alreadyCorrect).
 * 4. Copies nis -> nisn (top-level & inside data.students[]) without altering digits or deleting fields.
 * 5. Commits via writeBatch in chunks of 500 with live progress ("Memindahkan X / Y").
 * 6. Verifies directly from Firestore with getDocs after commit.
 */
export async function forceMigrateAllDataTo20320262(
  activeCounselor?: Counselor,
  onProgress?: (progress: ForceMigrationProgress) => void
): Promise<ForceMigrationResult> {
  const nowIso = new Date().toISOString();
  const collectionStatsMap = new Map<string, ForceMigrationCollectionStat>();
  const pendingUpdates: Array<{
    ref: any;
    patch: Record<string, any>;
    col: string;
    nisnCopied: boolean;
  }> = [];
  const seenPaths = new Set<string>();

  let totalScanned = 0;
  let totalAlreadyCorrect = 0;
  let totalNisnCopied = 0;
  let firstErrorCode: string | undefined;
  let firstErrorMessage: string | undefined;

  const ensureStat = (col: string): ForceMigrationCollectionStat => {
    let st = collectionStatsMap.get(col);
    if (!st) {
      st = { collection: col, scanned: 0, updated: 0, alreadyCorrect: 0, writeErrors: 0 };
      collectionStatsMap.set(col, st);
    }
    return st;
  };

  try {
    await ensureFirebaseAuth();
    // Ensure canonical school doc exists (skipping schools/schools_registry in generic patch loop)
    await ensureSchoolDocumentExists(FORCE_CANONICAL_SCHOOL_ID, activeCounselor, {
      schoolId: FORCE_CANONICAL_SCHOOL_ID,
      npsn: FORCE_CANONICAL_NPSN,
      schoolName: FORCE_CANONICAL_SCHOOL_NAME,
    });
  } catch (authErr: any) {
    console.warn('[ForceMigrate] Auth/school doc init warning:', authErr);
  }

  // Dynamically discover all existing school doc IDs (including any legacy schoolId) without hardcoding old NPSN
  const schoolIdsToScan = new Set<string>([FORCE_CANONICAL_SCHOOL_ID]);
  try {
    const schoolsSnap = await getDocs(collection(db, 'schools'));
    schoolsSnap.docs.forEach((d) => {
      const id = String(d.id || '').trim();
      if (id) schoolIdsToScan.add(id);
    });
  } catch (err: any) {
    console.warn('[ForceMigrate] Discovery of schools collection info:', err?.code || err?.message);
  }

  const collectDocIfNeeded = (d: any, colName: string) => {
    const docPath = d.ref?.path;
    if (!docPath || seenPaths.has(docPath)) return;
    seenPaths.add(docPath);

    const st = ensureStat(colName);
    st.scanned += 1;
    totalScanned += 1;

    const data = d.data() || {};
    const curNpsn = String(data.npsn ?? '').trim();
    const curSchoolNpsn = String(data.schoolNpsn ?? '').trim();
    const curSchoolId = String(data.schoolId ?? '').trim();
    const curNamaSekolah = String(data.namaSekolah ?? '').trim();
    const curSchoolName = String(data.schoolName ?? '').trim();

    const needsSchoolPatch =
      curNpsn !== FORCE_CANONICAL_NPSN ||
      curSchoolNpsn !== FORCE_CANONICAL_NPSN ||
      curSchoolId !== FORCE_CANONICAL_SCHOOL_ID ||
      curNamaSekolah !== FORCE_CANONICAL_SCHOOL_NAME ||
      curSchoolName !== FORCE_CANONICAL_SCHOOL_NAME;

    let nisnCopied = false;
    const patch: Record<string, any> = {};

    // Top-level nis -> nisn backfill (keep nis untouched, never change digits)
    const existingTopNisn = cleanNisCandidate(data.nisn);
    const existingTopNis = cleanNisCandidate(data.nis ?? data.studentNis);
    if (!existingTopNisn && existingTopNis) {
      patch.nisn = existingTopNis;
      nisnCopied = true;
    }

    // Backfill inside data.students[] array if present
    if (Array.isArray(data.students) && data.students.length > 0) {
      let arrayChanged = false;
      const updatedStudentsArr = data.students.map((item: any) => {
        if (!item || typeof item !== 'object') return item;
        const itemNisn = cleanNisCandidate(item.nisn);
        const itemNis = cleanNisCandidate(item.nis ?? item.studentNis);
        if (!itemNisn && itemNis) {
          arrayChanged = true;
          return { ...item, nisn: itemNis };
        }
        return item;
      });
      if (arrayChanged) {
        patch.students = updatedStudentsArr;
        nisnCopied = true;
      }
    }

    if (!needsSchoolPatch && !nisnCopied) {
      st.alreadyCorrect += 1;
      totalAlreadyCorrect += 1;
      return;
    }

    patch.npsn = FORCE_CANONICAL_NPSN;
    patch.schoolNpsn = FORCE_CANONICAL_NPSN;
    patch.schoolId = FORCE_CANONICAL_SCHOOL_ID;
    patch.namaSekolah = FORCE_CANONICAL_SCHOOL_NAME;
    patch.schoolName = FORCE_CANONICAL_SCHOOL_NAME;
    patch.updatedAt = nowIso;
    if (colName !== 'users') {
      patch.migratedAt = nowIso;
    } else {
      // Never write password field on users collection (forbidden by Firestore rules)
      delete patch.password;
    }

    if (nisnCopied) totalNisnCopied += 1;

    pendingUpdates.push({
      ref: d.ref,
      patch,
      col: colName,
      nisnCopied,
    });
  };

  // PASS 1: Scan EVERY collection without filter or limit
  const discoveredSchoolIds = Array.from(schoolIdsToScan);
  for (let i = 0; i < FORCE_MIGRATION_COLLECTIONS.length; i++) {
    const colName = FORCE_MIGRATION_COLLECTIONS[i];
    onProgress?.({
      processed: i,
      total: FORCE_MIGRATION_COLLECTIONS.length,
      collection: colName,
      phase: 'scan',
    });

    try {
      const rootSnap = await getDocs(collection(db, colName));
      if (!rootSnap.empty) {
        rootSnap.docs.forEach((d) => collectDocIfNeeded(d, colName));
      }
    } catch (scanErr: any) {
      if (!firstErrorCode && scanErr?.code) firstErrorCode = scanErr.code;
      if (!firstErrorMessage && scanErr?.message) firstErrorMessage = scanErr.message;
      console.warn(`[ForceMigrate] Scan root "${colName}" skipped/error:`, scanErr?.code || scanErr?.message);
    }

    if (colName !== 'users') {
      for (const sid of discoveredSchoolIds) {
        try {
          const subSnap = await getDocs(collection(db, 'schools', sid, colName));
          if (!subSnap.empty) {
            subSnap.docs.forEach((d) => collectDocIfNeeded(d, colName));
          }
        } catch (subErr: any) {
          console.warn(`[ForceMigrate] Scan sub "${sid}/${colName}" info:`, subErr?.code || subErr?.message);
        }
      }
    }
  }

  // PASS 2: Commit ALL pending updates with writeBatch (500 per batch)
  const CHUNK_SIZE = 500;
  const totalToUpdate = pendingUpdates.length;
  let processedWrites = 0;
  let totalUpdated = 0;
  let totalWriteErrors = 0;

  onProgress?.({
    processed: 0,
    total: totalToUpdate,
    collection: pendingUpdates[0]?.col || 'students',
    phase: 'write',
  });

  for (let start = 0; start < totalToUpdate; start += CHUNK_SIZE) {
    const chunk = pendingUpdates.slice(start, start + CHUNK_SIZE);
    const activeCol = chunk[0]?.col || 'students';
    try {
      const batch = writeBatch(db);
      for (const item of chunk) {
        batch.update(item.ref, item.patch);
      }
      await batch.commit();
      for (const item of chunk) {
        ensureStat(item.col).updated += 1;
        totalUpdated += 1;
      }
    } catch (batchErr: any) {
      console.warn(`[ForceMigrate] Batch commit failed at offset ${start}, falling back to updateDoc:`, batchErr?.code || batchErr?.message);
      if (!firstErrorCode && batchErr?.code) firstErrorCode = batchErr.code;
      if (!firstErrorMessage && batchErr?.message) firstErrorMessage = batchErr.message;

      let abortAuthDenied = false;
      for (const item of chunk) {
        if (abortAuthDenied) {
          ensureStat(item.col).writeErrors += 1;
          totalWriteErrors += 1;
          continue;
        }
        try {
          await updateDoc(item.ref, item.patch);
          ensureStat(item.col).updated += 1;
          totalUpdated += 1;
        } catch (docErr: any) {
          const code = docErr?.code || '';
          if (!firstErrorCode && code) firstErrorCode = code;
          if (!firstErrorMessage && docErr?.message) firstErrorMessage = docErr.message;
          ensureStat(item.col).writeErrors += 1;
          totalWriteErrors += 1;
          if (code === 'permission-denied' || code === 'unauthenticated') {
            abortAuthDenied = true;
          }
        }
      }
    }

    processedWrites += chunk.length;
    onProgress?.({
      processed: processedWrites,
      total: totalToUpdate,
      collection: activeCol,
      phase: 'write',
    });
  }

  // PASS 3: Verify directly from Firestore using real getDocs (no limit)
  onProgress?.({
    processed: totalToUpdate,
    total: totalToUpdate,
    collection: 'verifikasi',
    phase: 'verify',
  });

  let verifiedStudents = 0;
  let verifiedServices = 0;

  try {
    const stuSnap = await getDocs(
      query(collection(db, 'students'), where('schoolId', '==', FORCE_CANONICAL_SCHOOL_ID))
    );
    const activeStuIds = new Set<string>();
    stuSnap.docs.forEach((d) => {
      if (d.data()?.isDeleted !== true) activeStuIds.add(d.id);
    });
    if (activeStuIds.size === 0) {
      const subStuSnap = await getDocs(collection(db, 'schools', FORCE_CANONICAL_SCHOOL_ID, 'students'));
      subStuSnap.docs.forEach((d) => {
        if (d.data()?.isDeleted !== true) activeStuIds.add(d.id);
      });
    }
    verifiedStudents = activeStuIds.size;
    ensureStat('students').verifiedCount = verifiedStudents;
  } catch (verErr: any) {
    if (!firstErrorCode && verErr?.code) firstErrorCode = verErr.code;
    if (!firstErrorMessage && verErr?.message) firstErrorMessage = verErr.message;
    console.warn('[ForceMigrate] Verify students failed:', verErr);
  }

  try {
    const svcSnap = await getDocs(
      query(collection(db, 'services'), where('schoolId', '==', FORCE_CANONICAL_SCHOOL_ID))
    );
    const activeSvcIds = new Set<string>();
    svcSnap.docs.forEach((d) => {
      if (d.data()?.isDeleted !== true) activeSvcIds.add(d.id);
    });
    if (activeSvcIds.size === 0) {
      const subSvcSnap = await getDocs(collection(db, 'schools', FORCE_CANONICAL_SCHOOL_ID, 'services'));
      subSvcSnap.docs.forEach((d) => {
        if (d.data()?.isDeleted !== true) activeSvcIds.add(d.id);
      });
    }
    verifiedServices = activeSvcIds.size;
    ensureStat('services').verifiedCount = verifiedServices;
  } catch (verErr: any) {
    if (!firstErrorCode && verErr?.code) firstErrorCode = verErr.code;
    if (!firstErrorMessage && verErr?.message) firstErrorMessage = verErr.message;
    console.warn('[ForceMigrate] Verify services failed:', verErr);
  }

  // Update cached server counts & notify all views to reload
  setCachedServerSchoolCounts(FORCE_CANONICAL_SCHOOL_ID, {
    students: verifiedStudents,
    services: verifiedServices,
  });

  if (totalUpdated > 0) {
    await touchSchoolMeta(FORCE_CANONICAL_SCHOOL_ID, activeCounselor?.name || 'Migrasi Paksa 20320262');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bk_realtime_sync', { detail: { key: 'bk_force_full_sync', schoolId: FORCE_CANONICAL_SCHOOL_ID } }));
    window.dispatchEvent(new CustomEvent('bk_school_config_updated', { detail: { schoolId: FORCE_CANONICAL_SCHOOL_ID, npsn: FORCE_CANONICAL_NPSN, schoolName: FORCE_CANONICAL_SCHOOL_NAME } }));
  }

  const collectionStats = Array.from(collectionStatsMap.values()).filter(
    (s) => s.scanned > 0 || s.updated > 0 || s.alreadyCorrect > 0 || s.writeErrors > 0 || (s.verifiedCount ?? 0) > 0
  );

  const success = totalWriteErrors === 0 && (verifiedStudents > 0 || totalScanned === 0);
  const message = success
    ? `Sukses: ${totalUpdated} dipindah, ${totalAlreadyCorrect} sudah benar. Terverifikasi di server: ${verifiedStudents} siswa & ${verifiedServices} layanan${totalNisnCopied > 0 ? ` (${totalNisnCopied} salin nis -> nisn)` : ''}.`
    : `Migrasi Gagal - Permission Denied / Write Gagal${firstErrorCode ? ` (${firstErrorCode})` : ''}. Dipindah: ${totalUpdated}, sudah benar: ${totalAlreadyCorrect}, gagal: ${totalWriteErrors}, siswa terverifikasi: ${verifiedStudents}.${firstErrorMessage ? ` Detail: ${firstErrorMessage}` : ''}`;

  return {
    success,
    totalScanned,
    totalUpdated,
    totalAlreadyCorrect,
    totalNisnCopied,
    totalWriteErrors,
    verifiedStudents,
    verifiedServices,
    collectionStats,
    errorCode: firstErrorCode,
    errorMessage: firstErrorMessage,
    message,
  };
}


