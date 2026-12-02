import { Student, ViolationRecord, CounselingService, ActivityLog, Counselor, StudentAchievement, ActiveRoleMode } from '../types';
import { sanitizeSchoolId, getActiveSchoolId, isSmpSchool, matchesSchoolOrLegacy } from './schoolConfig';
import { getDeletedIds } from './deletionTracker';
import { isSuperAdmin, isSuperAdminIdentity, getEffectiveCounselorId } from './superAdminConfig';

export type NormalizedRole = 'SUPER_ADMIN' | 'ADMIN_SEKOLAH' | 'GURU_BK' | 'PENDING';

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

/**
 * Extracts and normalizes the list of allowed classes for a counselor.
 * If allowedClasses is set explicitly, it is parsed and normalized.
 * If empty or 'ALL'/'SEMUA', returns [] representing full school access.
 * If not set, infers classes from the counselor's assigned role.
 */
export function getAllowedClassesList(counselor?: Counselor): string[] {
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  // 1. Explicitly configured allowedClasses
  if (counselor.allowedClasses) {
    const classesArr = Array.isArray(counselor.allowedClasses)
      ? counselor.allowedClasses
      : typeof counselor.allowedClasses === 'string'
        ? (counselor.allowedClasses as string).split(/[,;\s]+/).map(s => s.trim()).filter(Boolean)
        : [];

    if (classesArr.length > 0) {
      const isSmp = isSmpSchool(counselor.schoolId || undefined);
      const normalized = classesArr
        .map(c => c.replace(/kelas\s*/i, '').trim().toUpperCase())
        .filter(c => !isSmp || !/^(10|11|12|X|XI|XII)/i.test(c));

      if (normalized.includes('ALL') || normalized.includes('SEMUA')) {
        return [];
      }
      return normalized;
    }
  }

  // 2. If Administrator / Koordinator BK with no specific allowedClasses, empty array represents full school access
  if (isAdministrator(counselor)) {
    return [];
  }

  // 3. Infer from role if specific grade is specified (e.g. "Guru Pembimbing Kelas 8")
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

  // Match specific single class pattern like "Wali Kelas 8B" or "8C"
  const singleClassMatch = role.match(/([789][a-zA-Z])/i);
  if (singleClassMatch) {
    return [singleClassMatch[1].toUpperCase()];
  }

  return [];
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

  const cleanClass = studentClass.replace(/kelas\s*/i, '').replace(/\s+/g, '').toUpperCase();

  if (isSmpSchool() && /^(10|11|12|X|XI|XII)/i.test(cleanClass)) {
    return false;
  }

  return classesArr.some(allowed => {
    const cleanAllowed = String(allowed).replace(/kelas\s*/i, '').replace(/\s+/g, '').toUpperCase();
    if (cleanAllowed === 'ALL' || cleanAllowed === 'SEMUA') return true;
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

  if (isSuperAdmin(counselor)) {
    if (activeRole === 'guru_bk') return false;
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
  if (counselor.schoolId && sanitizeSchoolId(counselor.schoolId) === 'sch_20320123') return true;
  if (isSuperAdmin(counselor) && counselor.schoolId) return true;
  return Boolean(counselor.schoolId);
}

/**
 * Filters the students array based on the counselor's allowed classes and account.
 * SUPER_ADMIN global TIDAK boleh melihat detail profil/konseling siswa.
 */
export function filterStudents(students: Student[], counselor: Counselor): Student[] {
  if (!Array.isArray(students)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = counselor.schoolId ? sanitizeSchoolId(counselor.schoolId) : getActiveSchoolId();
  const deletedSet = new Set(getDeletedIds());

  const schoolMatched = students.filter(s => {
    if (!isRecordActive(s, deletedSet)) return false;
    return matchesSchoolOrLegacy(s, counselorSchoolId);
  });

  if (isAdministrator(counselor)) {
    return schoolMatched;
  }

  const allowed = getAllowedClassesList(counselor);
  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    return schoolMatched.filter(s => isClassAllowed(s.class, allowed));
  }

  return schoolMatched;
}

/**
 * Filters the violations list.
 * SUPER_ADMIN global TIDAK boleh mengakses detail catatan pelanggaran siswa.
 */
export function filterViolations(violations: ViolationRecord[], counselor: Counselor): ViolationRecord[] {
  if (!Array.isArray(violations)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = counselor.schoolId ? sanitizeSchoolId(counselor.schoolId) : getActiveSchoolId();
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = violations.filter(v => {
    if (!isRecordActive(v, deletedSet)) return false;
    return matchesSchoolOrLegacy(v, counselorSchoolId);
  });

  if (isAdministrator(counselor)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor);
  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const counselorNameLower = (counselor.name || '').toLowerCase().trim();
    const counselorUsernameLower = (counselor.username || '').toLowerCase().trim();
    const effectiveCounselorId = getEffectiveCounselorId(counselor);

    return schoolIsolated.filter(v => {
      const isAssignedClass = isClassAllowed(v.studentClass, allowed);
      const isAuthorOrHandler = Boolean(
        (v.counselorId && (v.counselorId === counselor.id || v.counselorId === effectiveCounselorId)) ||
        (counselorNameLower && (
          (v.reportedBy && v.reportedBy.toLowerCase().includes(counselorNameLower)) ||
          (v.handledBy && v.handledBy.toLowerCase().includes(counselorNameLower))
        )) ||
        (counselorUsernameLower && v.reportedBy && v.reportedBy.toLowerCase().includes(counselorUsernameLower))
      );

      return isAssignedClass || isAuthorOrHandler;
    });
  }

  return schoolIsolated;
}

/**
 * Filters the counseling services.
 * SUPER_ADMIN global TIDAK boleh mengakses detail layanan konseling siswa.
 */
export function filterServices(services: CounselingService[], counselor: Counselor): CounselingService[] {
  if (!Array.isArray(services)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = counselor.schoolId ? sanitizeSchoolId(counselor.schoolId) : getActiveSchoolId();
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = services.filter(srv => {
    if (!isRecordActive(srv, deletedSet)) return false;
    return matchesSchoolOrLegacy(srv, counselorSchoolId);
  });

  if (isAdministrator(counselor)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor);
  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const counselorNameLower = (counselor.name || '').toLowerCase().trim();
    const effectiveCounselorId = getEffectiveCounselorId(counselor);
    return schoolIsolated.filter(srv => {
      const studentMatch = Array.isArray(srv.students) && srv.students.some(st => isClassAllowed(st.class, allowed));
      const counselorMatch = Boolean(
        (srv as any).counselorId === counselor.id ||
        (srv as any).counselorId === effectiveCounselorId ||
        (counselorNameLower && (
          ((srv as any).counselorName && (srv as any).counselorName.toLowerCase().includes(counselorNameLower)) ||
          ((srv as any).recordedBy && (srv as any).recordedBy.toLowerCase().includes(counselorNameLower))
        ))
      );
      return studentMatch || counselorMatch;
    });
  }

  return schoolIsolated;
}

/**
 * Filters student achievements.
 * SUPER_ADMIN global TIDAK boleh mengakses detail prestasi siswa.
 */
export function filterAchievements(achievements: StudentAchievement[], counselor: Counselor): StudentAchievement[] {
  if (!Array.isArray(achievements)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = counselor.schoolId ? sanitizeSchoolId(counselor.schoolId) : getActiveSchoolId();
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = achievements.filter(a => {
    if (!isRecordActive(a, deletedSet)) return false;
    return matchesSchoolOrLegacy(a, counselorSchoolId);
  });

  if (isAdministrator(counselor)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor);

  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    return schoolIsolated.filter(a => isClassAllowed(a.studentClass, allowed));
  }

  return schoolIsolated;
}

/**
 * Filters home visits.
 * SUPER_ADMIN global TIDAK boleh mengakses detail home visit siswa.
 */
export function filterHomeVisits(homeVisits: any[], counselor: Counselor): any[] {
  if (!Array.isArray(homeVisits)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = counselor.schoolId ? sanitizeSchoolId(counselor.schoolId) : getActiveSchoolId();
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = homeVisits.filter(hv => {
    if (!isRecordActive(hv, deletedSet)) return false;
    return matchesSchoolOrLegacy(hv, counselorSchoolId);
  });

  if (isAdministrator(counselor)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor);

  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const counselorNameLower = (counselor.name || '').toLowerCase().trim();
    const effectiveCounselorId = getEffectiveCounselorId(counselor);
    return schoolIsolated.filter(hv => {
      const cls = hv.studentClass || hv.className || hv.kelas || '';
      const classMatch = isClassAllowed(cls, allowed);
      const counselorMatch = Boolean(
        (hv.counselorId && (hv.counselorId === counselor.id || hv.counselorId === effectiveCounselorId)) ||
        (counselorNameLower && (
          (hv.counselorName && hv.counselorName.toLowerCase().includes(counselorNameLower)) ||
          (hv.reportedBy && hv.reportedBy.toLowerCase().includes(counselorNameLower))
        ))
      );
      return classMatch || counselorMatch;
    });
  }

  return schoolIsolated;
}

/**
 * Filters class attendance history records.
 */
export function filterAttendanceHistory(history: any[], counselor: Counselor): any[] {
  if (!Array.isArray(history)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = counselor.schoolId ? sanitizeSchoolId(counselor.schoolId) : getActiveSchoolId();
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = history.filter(item => {
    if (!isRecordActive(item, deletedSet)) return false;
    return matchesSchoolOrLegacy(item, counselorSchoolId);
  });

  if (isAdministrator(counselor)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor);

  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    return schoolIsolated.filter(item => {
      const cls = item.class || item.className || item.kelas || '';
      return isClassAllowed(cls, allowed);
    });
  }

  return schoolIsolated;
}

/**
 * Filters the activity feed/logs.
 */
export function filterLogs(logs: ActivityLog[], counselor: Counselor): ActivityLog[] {
  if (!Array.isArray(logs)) return [];
  if (!counselor) return [];
  if (isSuperAdmin(counselor) && !counselor.schoolId) return [];

  const counselorSchoolId = counselor.schoolId ? sanitizeSchoolId(counselor.schoolId) : getActiveSchoolId();
  const deletedSet = new Set(getDeletedIds());

  const schoolIsolated = logs.filter(log => {
    if (!isRecordActive(log, deletedSet)) return false;
    return matchesSchoolOrLegacy(log, counselorSchoolId);
  });

  if (isAdministrator(counselor)) {
    return schoolIsolated;
  }

  const allowed = getAllowedClassesList(counselor);

  if (allowed.length > 0 && !allowed.includes('ALL') && !allowed.includes('SEMUA')) {
    const counselorNameLower = (counselor.name || '').toLowerCase().trim();
    const effectiveCounselorId = getEffectiveCounselorId(counselor);
    return schoolIsolated.filter(log => {
      const classMatch = isClassAllowed(log.studentClass, allowed);
      const counselorMatch = Boolean(
        (log.counselorId && (log.counselorId === counselor.id || log.counselorId === effectiveCounselorId)) ||
        (counselorNameLower && (
          (log.studentName && log.studentName.toLowerCase().includes(counselorNameLower)) ||
          (log.description && log.description.toLowerCase().includes(counselorNameLower))
        ))
      );
      return classMatch || counselorMatch;
    });
  }

  return schoolIsolated;
}
