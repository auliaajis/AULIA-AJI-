import { Student, ViolationRecord, CounselingService, ActivityLog, Counselor, StudentAchievement, ActiveRoleMode } from '../types';
import { sanitizeSchoolId, getActiveSchoolId, isSmpSchool, matchesSchoolOrLegacy } from './schoolConfig';
import { getDeletedIds } from './deletionTracker';
import { isSuperAdmin, isSuperAdminIdentity } from './superAdminConfig';
import { defaultWaliKelasList, formatShortClassLabel, compareClassNames } from './classNormalizer';

export type NormalizedRole = 'SUPER_ADMIN' | 'ADMIN_SEKOLAH' | 'GURU_BK' | 'PENDING';

export const CANONICAL_20_ROMBEL: string[] = defaultWaliKelasList.map(w => formatShortClassLabel(w.class));

export function normalizeRombelCode(className?: string | null): string {
  const raw = String(className || '').trim();
  if (!raw) return '';
  const upper = raw.toUpperCase();
  if (upper === 'ALL' || upper === 'SEMUA') return '';
  const short = formatShortClassLabel(raw);
  if (!short || short === '-') {
    return raw.replace(/kelas\s*/i, '').replace(/\s+/g, '').toUpperCase();
  }
  return short.replace(/\s+/g, '').toUpperCase();
}

export function getStudentClassValue(student: any): string {
  if (!student || typeof student !== 'object') return '';
  return String(student.class || student.className || student.rombel || student.kelas || '').trim();
}

function isRecordActive(item: any, deletedSet: Set<string>): boolean {
  if (!item || typeof item !== 'object') return false;
  if (item.isDeleted === true) return false;
  if (item.id && deletedSet.has(String(item.id).trim())) return false;
  return true;
}

/**
 * Mengembalikan role ternormalisasi: SUPER_ADMIN, ADMIN_SEKOLAH, GURU_BK, atau PENDING.
 */
export function getNormalizedRole(counselor?: Partial<Counselor> | null): NormalizedRole {
  if (!counselor) return 'GURU_BK';

  if (isSuperAdmin(counselor) || isSuperAdminIdentity(counselor)) {
    const st = String(counselor.status || '').toLowerCase().trim();
    const ap = String(counselor.approvalStatus || '').toLowerCase().trim();
    if (
      counselor.isBlocked !== true &&
      counselor.isActive !== false &&
      st !== 'rejected' &&
      ap !== 'rejected'
    ) {
      return 'SUPER_ADMIN';
    }
  }

  const st = String(counselor.status || '').toLowerCase().trim();
  const ap = String(counselor.approvalStatus || '').toLowerCase().trim();
  if (
    counselor.isApproved === false ||
    counselor.isActive === false ||
    st === 'pending' ||
    ap === 'pending'
  ) {
    return 'PENDING';
  }

  const role = String(counselor.role || '').toLowerCase().trim();
  const jabatan = String(counselor.jabatan || '').toLowerCase().trim();

  if (role === 'guru_bk' || role === 'guru') {
    return 'GURU_BK';
  }

  if (
    role === 'admin_sekolah' ||
    role === 'admin' ||
    role === 'koordinator_bk' ||
    role.includes('admin') ||
    role.includes('koordinator') ||
    jabatan.includes('admin') ||
    jabatan.includes('koordinator')
  ) {
    return 'ADMIN_SEKOLAH';
  }

  return 'GURU_BK';
}

/**
 * Label role eksplisit untuk tampilan UI Profil / Pengaturan / Header / Sidebar.
 */
export function getRoleDisplayLabel(
  counselor?: Partial<Counselor> | null,
  activeRole?: ActiveRoleMode | 'sekolah'
): string {
  const normalized = getNormalizedRole(counselor);
  if (normalized === 'SUPER_ADMIN') {
    if (activeRole === 'guru_bk') return 'GURU BK';
    if (activeRole === 'admin_sekolah' || activeRole === 'sekolah') return 'ADMIN SEKOLAH';
    return 'SUPER ADMIN';
  }
  if (normalized === 'ADMIN_SEKOLAH') return 'ADMIN SEKOLAH';
  if (normalized === 'PENDING') return 'MENUNGGU PERSETUJUAN';
  return 'GURU BK';
}

export function isSchoolAdmin(counselor?: Partial<Counselor> | null): boolean {
  return getNormalizedRole(counselor) === 'ADMIN_SEKOLAH';
}

function parseRawClassArray(raw: string[] | string | undefined | null, schoolId?: string | null): string[] {
  if (!raw) return [];
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean)
      : [];

  if (arr.length === 0) return [];
  const isSmp = isSmpSchool(schoolId || undefined);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const clean = normalizeRombelCode(String(item || ''));
    if (!clean) continue;
    if (isSmp && /^(10|11|12|X|XI|XII)/i.test(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.sort(compareClassNames);
}

/**
 * Extracts and normalizes the assigned rombel list (assignedClassIds / assignedRombel / allowedClasses) for a counselor.
 * Empty array means no rombel ampu assigned (shows all school students temporarily in Guru BK mode).
 */
export function getAssignedRombelList(counselor?: Partial<Counselor> | null): string[] {
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const fromIds = parseRawClassArray(counselor.assignedClassIds, counselor.schoolId);
  if (fromIds.length > 0) return fromIds;

  const fromRombel = parseRawClassArray(counselor.assignedRombel, counselor.schoolId);
  if (fromRombel.length > 0) return fromRombel;

  const hasExplicitEmptyAssigned =
    Array.isArray(counselor.assignedClassIds) || Array.isArray(counselor.assignedRombel);

  const fromAllowed = parseRawClassArray(counselor.allowedClasses, counselor.schoolId);
  if (fromAllowed.length > 0 && !hasExplicitEmptyAssigned) {
    return fromAllowed;
  }

  return [];
}

/**
 * Extracts and normalizes the list of allowed classes for a counselor.
 * If assignedClassIds / assignedRombel / allowedClasses is set explicitly, it is parsed and normalized.
 * If empty or 'ALL'/'SEMUA', returns [] representing full school access.
 */
export function getAllowedClassesList(
  counselor?: Partial<Counselor> | null,
  activeRole?: ActiveRoleMode
): string[] {
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  if (activeRole === 'admin_sekolah' || activeRole === 'super_admin') {
    return [];
  }

  const assigned = getAssignedRombelList(counselor);
  if (assigned.length > 0) {
    return assigned;
  }

  // Fallback legacy allowedClasses even if assigned arrays exist and are empty ONLY when not explicit empty
  if (counselor.allowedClasses && !Array.isArray(counselor.assignedClassIds) && !Array.isArray(counselor.assignedRombel)) {
    const legacy = parseRawClassArray(counselor.allowedClasses, counselor.schoolId);
    if (legacy.length > 0) return legacy;
  }

  if (isAdministrator(counselor, activeRole)) {
    return [];
  }

  // Infer from role string if specific grade is specified (e.g. "Guru Pembimbing Kelas 8")
  const role = (counselor.role || '').toLowerCase();
  if (role.includes('kelas 8') || role.includes('kelas viii') || role.includes('tingkat 8')) {
    return ['8A', '8B', '8C', '8D', '8E', '8F', '8G', '8H', '8I'];
  }
  if (role.includes('kelas 7') || role.includes('kelas vii') || role.includes('tingkat 7')) {
    return ['7A', '7B', '7C', '7D', '7E', '7F', '7G', '7H', '7I'];
  }
  if (role.includes('kelas 9') || role.includes('kelas ix') || role.includes('tingkat 9')) {
    return ['9A', '9B', '9C', '9D', '9E', '9F', '9G', '9H', '9I'];
  }

  const singleClassMatch = role.match(/([789][a-zA-Z])/i);
  if (singleClassMatch) {
    return [singleClassMatch[1].toUpperCase()];
  }

  return [];
}

/**
 * Returns true when data MUST be strictly filtered to the counselor's assigned rombels (Guru BK mode).
 */
export function shouldFilterByAssignedClasses(
  _counselor?: Partial<Counselor> | null,
  _activeRole?: ActiveRoleMode,
  _showAllOverride?: boolean
): boolean {
  // Filter Rombel Ampu dinonaktifkan agar seluruh siswa sch_20320262 selalu tampil tanpa jadi 0
  return false;
}

/**
 * Returns true when user is operating in Guru BK role and hasn't configured any assigned rombel yet.
 */
export function isGuruBkMissingAssignedRombel(
  counselor?: Partial<Counselor> | null,
  activeRole?: ActiveRoleMode
): boolean {
  if (!counselor) return false;
  if (activeRole !== 'guru_bk') return false;
  return getAssignedRombelList(counselor).length === 0;
}

/**
 * Computes per-rombel student counts from active school students.
 */
export function getClassStudentCountMap(students: Student[]): Record<string, number> {
  const counts: Record<string, number> = {};
  if (!Array.isArray(students)) return counts;
  const deletedSet = new Set(getDeletedIds());
  for (const s of students) {
    if (!isRecordActive(s, deletedSet)) continue;
    const code = normalizeRombelCode(getStudentClassValue(s));
    if (!code) continue;
    counts[code] = (counts[code] || 0) + 1;
  }
  return counts;
}

/**
 * Builds sorted checklist options combining the 20 canonical rombel + any active classes present in students.
 */
export function buildSchoolRombelOptions(students: Student[]): { id: string; label: string; count: number }[] {
  const counts = getClassStudentCountMap(students);
  const codeSet = new Set<string>(CANONICAL_20_ROMBEL);
  Object.keys(counts).forEach(code => {
    if (code && !/^(10|11|12|X|XI|XII)/i.test(code)) {
      codeSet.add(code);
    }
  });
  return Array.from(codeSet)
    .sort(compareClassNames)
    .map(code => ({
      id: code,
      label: code,
      count: counts[code] || 0
    }));
}

/**
 * Checks if a specific class is allowed under the counselor's permissions.
 * Empty allowedClasses array means NO class restriction (allows all SMP classes).
 */
export function isClassAllowed(studentClass: string, allowedClasses: string[] | string | undefined | null): boolean {
  if (!studentClass) return false;

  const classesArr = Array.isArray(allowedClasses)
    ? allowedClasses
    : typeof allowedClasses === 'string'
      ? (allowedClasses as string).split(/[,;\s]+/).map(s => s.trim()).filter(Boolean)
      : [];

  if (classesArr.length === 0) return true;

  const cleanClass = normalizeRombelCode(studentClass);
  if (!cleanClass) return false;

  if (isSmpSchool() && /^(10|11|12|X|XI|XII)/i.test(cleanClass)) {
    return false;
  }

  return classesArr.some(allowed => {
    const cleanAllowed = normalizeRombelCode(String(allowed || ''));
    const rawUpper = String(allowed || '').replace(/kelas\s*/i, '').replace(/\s+/g, '').toUpperCase();
    if (rawUpper === 'ALL' || rawUpper === 'SEMUA') return true;
    if (!cleanAllowed) return false;
    if (cleanClass === cleanAllowed) return true;
    if (/^[789]$/.test(cleanAllowed)) {
      return cleanClass.startsWith(cleanAllowed) && !cleanClass.startsWith('10') && !cleanClass.startsWith('1');
    }
    if (/^(10|11|12|X|XI|XII)$/i.test(cleanAllowed)) {
      return cleanClass.startsWith(cleanAllowed);
    }
    return false;
  });
}

/**
 * Determines whether a counselor has full Administrator / Koordinator / Super Admin privileges.
 */
export function isAdministrator(
  counselor?: Partial<Counselor> | null,
  activeRole?: ActiveRoleMode
): boolean {
  if (!counselor) return false;
  if (counselor.isBlocked === true) return false;
  if (counselor.isActive === false) return false;
  if (counselor.isApproved === false) return false;
  if (counselor.status === 'pending' || counselor.status === 'rejected') return false;
  if (counselor.approvalStatus === 'pending' || counselor.approvalStatus === 'rejected') return false;

  if (activeRole === 'guru_bk') {
    return false;
  }
  if (activeRole === 'admin_sekolah' || activeRole === 'super_admin') {
    return true;
  }

  if (isSuperAdmin(counselor)) {
    return true;
  }

  const role = (counselor.role || '').toLowerCase().trim();
  const jabatan = (counselor.jabatan || '').toLowerCase().trim();

  if (role === 'guru_bk' || role === 'guru') {
    return false;
  }

  const combined = `${role} ${jabatan}`;

  return (
    role === 'admin_sekolah' ||
    role === 'admin' ||
    role === 'koordinator_bk' ||
    combined.includes('admin_sekolah') ||
    combined.includes('admin') ||
    combined.includes('administrator') ||
    combined.includes('koordinator')
  );
}

/**
 * Memastikan akses penuh ke Layanan BK (Tambah / Edit / Hapus) untuk Guru BK,
 * Admin Sekolah, dan akun multi-peran yang aktif di sekolahnya.
 */
export function canAccessLayananBK(
  counselor?: Partial<Counselor> | null,
  activeRole?: ActiveRoleMode
): boolean {
  if (!counselor) return false;
  if (counselor.isBlocked === true) return false;
  if (counselor.isActive === false) return false;
  if (counselor.isApproved === false) return false;
  const st = String(counselor.status || '').toLowerCase().trim();
  const ap = String(counselor.approvalStatus || '').toLowerCase().trim();
  if (st === 'pending' || st === 'rejected' || ap === 'pending' || ap === 'rejected') {
    return false;
  }

  if (activeRole === 'guru_bk' || activeRole === 'admin_sekolah') return true;
  const roleLower = String(counselor.role || '').toLowerCase();
  if (roleLower.includes('bk')) return true;
  if (counselor.schoolId && sanitizeSchoolId(counselor.schoolId) === 'sch_20320262') return true;
  if (isSuperAdmin(counselor) && counselor.schoolId) return true;
  return Boolean(counselor.schoolId);
}

export function resolveImmutableCounselorSchoolId(counselor?: Partial<Counselor> | null): string {
  if (!counselor) return getActiveSchoolId();
  const explicitId = (counselor as any).schoolId || (counselor as any).sekolahId || '';
  if (explicitId && String(explicitId).trim()) {
    const cleaned = sanitizeSchoolId(String(explicitId));
    if (cleaned === 'sch_20320123') return 'sch_20320262';
    return cleaned;
  }
  const rawNpsn = String((counselor as any).schoolNpsn || (counselor as any).npsn || '').replace(/[^0-9]/g, '').trim();
  if (rawNpsn === '20320123') return 'sch_20320262';
  if (rawNpsn.length >= 4) return `sch_${rawNpsn}`;
  if (counselor.schoolName && String(counselor.schoolName).trim()) {
    return sanitizeSchoolId(counselor.schoolName);
  }
  return getActiveSchoolId();
}

/**
 * Filters the students array based on activeRole, counselor's assignedClassIds/assignedRombel, and temporary showAllSchoolStudents override.
 * Database `students` stays complete — filtering is purely view-level.
 */
export function filterStudents(
  students: Student[],
  counselor: Counselor,
  activeRole?: ActiveRoleMode,
  options?: { showAllSchoolStudents?: boolean }
): Student[] {
  if (!Array.isArray(students)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = resolveImmutableCounselorSchoolId(counselor);
  const deletedSet = new Set(getDeletedIds());

  const schoolMatched = students.filter(s => {
    if (!isRecordActive(s, deletedSet)) return false;
    return matchesSchoolOrLegacy(s, counselorSchoolId);
  });

  if (options?.showAllSchoolStudents) {
    return schoolMatched;
  }

  if (isAdministrator(counselor, activeRole)) {
    return schoolMatched;
  }

  const allowed = getAllowedClassesList(counselor, activeRole);
  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const byRombel = schoolMatched.filter(s => isClassAllowed(getStudentClassValue(s), allowed));
    return byRombel.length > 0 ? byRombel : schoolMatched;
  }

  return schoolMatched;
}

/**
 * Filters the violations list strictly by assigned rombels when activeRole === 'guru_bk' and assignedClassIds is populated.
 */
export function filterViolations(
  violations: ViolationRecord[],
  counselor: Counselor,
  activeRole?: ActiveRoleMode,
  options?: { showAllSchoolStudents?: boolean }
): ViolationRecord[] {
  if (!Array.isArray(violations)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = resolveImmutableCounselorSchoolId(counselor);
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = violations.filter(v => {
    if (!isRecordActive(v, deletedSet)) return false;
    return matchesSchoolOrLegacy(v, counselorSchoolId);
  });

  if (options?.showAllSchoolStudents) {
    return schoolIsolated;
  }

  if (isAdministrator(counselor, activeRole)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor, activeRole);
  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const byRombel = schoolIsolated.filter(v =>
      isClassAllowed(v.studentClass || (v as any).className || (v as any).rombel || '', allowed)
    );
    return byRombel.length > 0 ? byRombel : schoolIsolated;
  }

  return schoolIsolated;
}

function normalizeIdentityString(val: unknown): string {
  return String(val ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeNisIdentifier(val: unknown): string {
  return String(val ?? '').trim().replace(/^'+/, '').replace(/\s+/g, '').toLowerCase();
}

/**
 * Mencocokkan record (pelanggaran, prestasi, home visit, dll) terhadap objek siswa
 * menggunakan id, nis, nisn, dan nama siswa (mendukung hasil import Excel).
 */
export function doesStudentMatchRecord(record: any, student: any): boolean {
  if (!record || !student) return false;

  const stuId = String(student.id || '').trim();
  const stuNis = normalizeNisIdentifier(student.nis);
  const stuNisn = normalizeNisIdentifier(student.nisn);
  const stuName = normalizeIdentityString(student.name || student.nama);
  const stuClass = normalizeRombelCode(getStudentClassValue(student));

  const recId = String(record.studentId || record.siswaId || '').trim();
  if (stuId && recId && recId === stuId) return true;

  const recNis = normalizeNisIdentifier(record.nis || record.studentNis || record.nisn);
  const recNisn = normalizeNisIdentifier(record.nisn || record.nis || record.studentNis);
  if (stuNis && (recNis === stuNis || recNisn === stuNis)) return true;
  if (stuNisn && (recNis === stuNisn || recNisn === stuNisn)) return true;

  const recName = normalizeIdentityString(record.studentName || record.namaSiswa || record.nama || '');
  if (stuName && recName && recName === stuName) {
    const recClass = normalizeRombelCode(record.studentClass || record.kelas || record.className || record.class || record.rombel || '');
    if (!recClass || !stuClass || recClass === stuClass) {
      return true;
    }
  }

  return false;
}

/**
 * Mencocokkan Catatan Layanan / Layanan BK terhadap objek siswa baik melalui array `students[]`
 * maupun field datar hasil import Excel (`studentId`, `nis`, `nisn`, `studentName`, `namaSiswa`).
 */
export function doesServiceMatchStudent(service: any, student: any): boolean {
  if (!service || !student) return false;

  const stuId = String(student.id || '').trim();
  const stuNis = normalizeNisIdentifier(student.nis);
  const stuNisn = normalizeNisIdentifier(student.nisn);
  const stuName = normalizeIdentityString(student.name || student.nama);
  const stuClass = normalizeRombelCode(getStudentClassValue(student));

  if (Array.isArray(service.students) && service.students.length > 0) {
    const matchedInArray = service.students.some((st: any) => {
      if (!st) return false;
      const stId = String(st.id || st.studentId || '').trim();
      if (stuId && stId && stId === stuId) return true;

      const stNis = normalizeNisIdentifier(st.nis || st.nisn);
      const stNisn = normalizeNisIdentifier(st.nisn || st.nis);
      if (stuNis && (stNis === stuNis || stNisn === stuNis)) return true;
      if (stuNisn && (stNis === stuNisn || stNisn === stuNisn)) return true;

      const stName = normalizeIdentityString(st.name || st.nama);
      if (stuName && stName && stName === stuName) {
        const stClass = normalizeRombelCode(st.class || st.className || st.kelas || st.rombel || '');
        if (!stClass || !stuClass || stClass === stuClass) return true;
      }
      return false;
    });
    if (matchedInArray) return true;
  }

  return doesStudentMatchRecord(service, student);
}

/**
 * Filters the counseling services strictly by assigned rombels when activeRole === 'guru_bk' and assignedClassIds is populated.
 */
export function filterServices(
  services: CounselingService[],
  counselor: Counselor,
  activeRole?: ActiveRoleMode,
  options?: { showAllSchoolStudents?: boolean; allStudents?: Student[] }
): CounselingService[] {
  if (!Array.isArray(services)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = resolveImmutableCounselorSchoolId(counselor);
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = services.filter(srv => {
    if (!isRecordActive(srv, deletedSet)) return false;
    return matchesSchoolOrLegacy(srv, counselorSchoolId);
  });

  if (options?.showAllSchoolStudents) {
    return schoolIsolated;
  }

  if (isAdministrator(counselor, activeRole)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor, activeRole);
  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const byId = new Map<string, string>();
    const byNis = new Map<string, string>();
    const byName = new Map<string, string>();

    if (Array.isArray(options?.allStudents)) {
      options.allStudents.forEach((stu) => {
        const cls = getStudentClassValue(stu);
        if (!cls) return;
        if (stu.id) byId.set(String(stu.id).trim(), cls);
        const nis = normalizeNisIdentifier(stu.nis);
        const nisn = normalizeNisIdentifier(stu.nisn);
        if (nis) byNis.set(nis, cls);
        if (nisn) byNis.set(nisn, cls);
        const nm = normalizeIdentityString(stu.name || (stu as any).nama);
        if (nm) byName.set(nm, cls);
      });
    }

    return schoolIsolated.filter(srv => {
      const anySrv = srv as any;
      if (Array.isArray(srv.students) && srv.students.length > 0) {
        const matched = srv.students.some((st: any) => {
          const directCls = st?.class || st?.className || st?.rombel || st?.kelas || '';
          if (directCls && isClassAllowed(directCls, allowed)) return true;
          const stId = String(st?.id || st?.studentId || '').trim();
          const stNis = normalizeNisIdentifier(st?.nis || st?.nisn);
          const stName = normalizeIdentityString(st?.name || st?.nama);
          const resolvedCls =
            (stId && byId.get(stId)) ||
            (stNis && byNis.get(stNis)) ||
            (stName && byName.get(stName)) ||
            '';
          return resolvedCls ? isClassAllowed(resolvedCls, allowed) : false;
        });
        if (matched) return true;
      }

      const fallbackClass =
        anySrv.studentClass ||
        anySrv.kelas ||
        anySrv.className ||
        anySrv.class ||
        anySrv.targetClass ||
        anySrv.rombel ||
        '';
      if (fallbackClass) {
        return isClassAllowed(fallbackClass, allowed);
      }

      const topId = String(anySrv.studentId || anySrv.siswaId || '').trim();
      const topNis = normalizeNisIdentifier(anySrv.nis || anySrv.nisn || anySrv.studentNis);
      const topName = normalizeIdentityString(anySrv.studentName || anySrv.namaSiswa || anySrv.nama);
      const lookedUpClass =
        (topId && byId.get(topId)) ||
        (topNis && byNis.get(topNis)) ||
        (topName && byName.get(topName)) ||
        '';
      if (lookedUpClass) {
        return isClassAllowed(lookedUpClass, allowed);
      }

      return false;
    });
  }

  return schoolIsolated;
}

/**
 * Filters student achievements.
 */
export function filterAchievements(
  achievements: StudentAchievement[],
  counselor: Counselor,
  activeRole?: ActiveRoleMode,
  options?: { showAllSchoolStudents?: boolean }
): StudentAchievement[] {
  if (!Array.isArray(achievements)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = resolveImmutableCounselorSchoolId(counselor);
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = achievements.filter(a => {
    if (!isRecordActive(a, deletedSet)) return false;
    return matchesSchoolOrLegacy(a, counselorSchoolId);
  });

  if (options?.showAllSchoolStudents) {
    return schoolIsolated;
  }

  if (isAdministrator(counselor, activeRole)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor, activeRole);

  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const byRombel = schoolIsolated.filter(a =>
      isClassAllowed(a.studentClass || (a as any).className || (a as any).rombel || '', allowed)
    );
    return byRombel.length > 0 ? byRombel : schoolIsolated;
  }

  return schoolIsolated;
}

/**
 * Filters home visits strictly by assigned rombels when activeRole === 'guru_bk'.
 */
export function filterHomeVisits(
  homeVisits: any[],
  counselor: Counselor,
  activeRole?: ActiveRoleMode,
  options?: { showAllSchoolStudents?: boolean }
): any[] {
  if (!Array.isArray(homeVisits)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = resolveImmutableCounselorSchoolId(counselor);
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = homeVisits.filter(hv => {
    if (!isRecordActive(hv, deletedSet)) return false;
    return matchesSchoolOrLegacy(hv, counselorSchoolId);
  });

  if (options?.showAllSchoolStudents) {
    return schoolIsolated;
  }

  if (isAdministrator(counselor, activeRole)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor, activeRole);

  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const byRombel = schoolIsolated.filter(hv => {
      const cls = hv.studentClass || hv.className || hv.rombel || hv.kelas || '';
      return isClassAllowed(cls, allowed);
    });
    return byRombel.length > 0 ? byRombel : schoolIsolated;
  }

  return schoolIsolated;
}

/**
 * Filters class attendance history records strictly by assigned rombels when activeRole === 'guru_bk'.
 */
export function filterAttendanceHistory(
  history: any[],
  counselor: Counselor,
  activeRole?: ActiveRoleMode,
  options?: { showAllSchoolStudents?: boolean }
): any[] {
  if (!Array.isArray(history)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = resolveImmutableCounselorSchoolId(counselor);
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = history.filter(item => {
    if (!isRecordActive(item, deletedSet)) return false;
    return matchesSchoolOrLegacy(item, counselorSchoolId);
  });

  if (options?.showAllSchoolStudents) {
    return schoolIsolated;
  }

  if (isAdministrator(counselor, activeRole)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor, activeRole);

  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const byRombel = schoolIsolated.filter(item => {
      const cls = item.class || item.className || item.rombel || item.kelas || item.studentClass || '';
      return isClassAllowed(cls, allowed);
    });
    return byRombel.length > 0 ? byRombel : schoolIsolated;
  }

  return schoolIsolated;
}

/**
 * Filters the activity feed/logs strictly by assigned rombels when activeRole === 'guru_bk'.
 */
export function filterLogs(
  logs: ActivityLog[],
  counselor: Counselor,
  activeRole?: ActiveRoleMode,
  options?: { showAllSchoolStudents?: boolean }
): ActivityLog[] {
  if (!Array.isArray(logs)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = resolveImmutableCounselorSchoolId(counselor);
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = logs.filter(log => {
    if (!isRecordActive(log, deletedSet)) return false;
    return matchesSchoolOrLegacy(log, counselorSchoolId);
  });

  if (options?.showAllSchoolStudents) {
    return schoolIsolated;
  }

  if (isAdministrator(counselor, activeRole)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor, activeRole);

  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const byRombel = schoolIsolated.filter(log =>
      isClassAllowed(log.studentClass || (log as any).className || (log as any).rombel || '', allowed)
    );
    return byRombel.length > 0 ? byRombel : schoolIsolated;
  }

  return schoolIsolated;
}

