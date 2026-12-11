import { Counselor } from '../types';

/**
 * Daftar UID Firebase, email, & username pemilik utama aplikasi (SUPER_ADMIN global).
 * Hanya akun di daftar ini yang dapat menjadi Super Admin.
 * Super Admin baru hanya dapat ditambahkan melalui file konfigurasi ini, tidak lewat form pendaftaran.
 */
export const SUPER_ADMIN_UIDS: string[] = [
  'xfLJhStzschLVQlldshy6Y6tCtF3',
  'uid-akun-utama',
  'usr_auliasasongko12',
];

export const SUPER_ADMIN_EMAILS: string[] = [
  'auliasasongko12@guru.smp.belajar.id',
];

export const SUPER_ADMIN_USERNAMES: string[] = [
  'auliasasongko12',
  'aulia',
];

export interface SuperAdminCandidate {
  id?: string;
  uid?: string;
  counselorId?: string;
  role?: string;
  email?: string;
  authEmail?: string;
  username?: string;
  isApproved?: boolean;
  isActive?: boolean;
  isBlocked?: boolean;
  status?: string;
  approvalStatus?: string;
  isSuperAdmin?: boolean;
}

/**
 * Mengembalikan ID dokumen konselor efektif (mis. 'c1' untuk akun utama Aulia)
 * agar semua data layanan BK terikat rapi ke schoolId dan counselorId yang benar.
 */
export function getEffectiveCounselorId(user?: Partial<Counselor> | SuperAdminCandidate | null): string {
  if (!user) return 'c1';
  if (user.counselorId && String(user.counselorId).trim()) {
    return String(user.counselorId).trim();
  }
  const uname = String(user.username || '').trim().toLowerCase();
  const idVal = String(user.id || '').trim();
  const uidVal = String(user.uid || '').trim();
  if (isSuperAdminIdentity(user) || uname === 'aulia' || idVal === 'c1' || uidVal === 'c1') {
    return 'c1';
  }
  return idVal || uidVal || 'c1';
}

/**
 * Memeriksa apakah identitas (UID / email / username) termasuk daftar SUPER_ADMIN hardcoded.
 * Digunakan saat login, Google Sign-In, dan pembuatan dokumen default Super Admin.
 */
export function isSuperAdminIdentity(user?: Partial<Counselor> | SuperAdminCandidate | null): boolean {
  if (!user) return false;

  const uid = String(user.uid || user.id || '').trim();
  const email = String(user.email || '').trim().toLowerCase();
  const authEmail = String((user as any).authEmail || '').trim().toLowerCase();
  const username = String(user.username || '').trim().toLowerCase();

  if (uid && SUPER_ADMIN_UIDS.includes(uid)) {
    return true;
  }

  if (email && SUPER_ADMIN_EMAILS.includes(email)) {
    return true;
  }

  if (authEmail && SUPER_ADMIN_EMAILS.includes(authEmail)) {
    return true;
  }

  if (username && SUPER_ADMIN_USERNAMES.includes(username)) {
    return true;
  }

  return false;
}

/**
 * Memeriksa apakah akun aktif saat ini merupakan SUPER_ADMIN pemilik aplikasi.
 * Akun dengan status pending, rejected, blocked, atau isActive === false selalu ditolak.
 * Role SUPER_ADMIN hanya diakui jika identitas cocok dengan daftar config hardcoded
 * atau merupakan dokumen Super Admin yang valid dan aktif.
 */
export function isSuperAdmin(user?: Partial<Counselor> | SuperAdminCandidate | null): boolean {
  if (!user) return false;
  if (user.isBlocked === true) return false;
  if (user.isActive === false) return false;
  if (user.isApproved === false) return false;

  const st = String(user.status || '').toLowerCase().trim();
  const ap = String(user.approvalStatus || '').toLowerCase().trim();
  if (st === 'pending' || st === 'rejected' || ap === 'pending' || ap === 'rejected') {
    return false;
  }

  if (isSuperAdminIdentity(user)) {
    return true;
  }

  const role = String(user.role || '').trim();
  const roleLower = role.toLowerCase();
  if (role === 'SUPER_ADMIN' || roleLower === 'super_admin') {
    // Only trust role === 'SUPER_ADMIN' if the account doesn't look like a self-registered school user
    const hasEmailOrUid = Boolean(user.uid || user.id || user.email || user.username);
    return hasEmailOrUid ? isSuperAdminIdentity(user) : false;
  }

  return false;
}

/**
 * Mengembalikan nama asli pengguna tanpa embel-embel placeholder peran seperti
 * "Super Admin SIKAP-BK" atau "(Super Admin)" agar judul profil tidak bertabrakan dengan peran aktif.
 */
export function getSafeUserDisplayName(user?: Partial<Counselor> | SuperAdminCandidate | null): string {
  if (!user) return 'Guru Pembimbing BK';
  const rawName = String((user as any).name || (user as any).displayName || '').trim();
  const lower = rawName.toLowerCase();
  const isPlaceholderRoleName =
    !rawName ||
    lower === 'super admin sikap-bk' ||
    lower === 'super admin' ||
    lower === 'superadmin';

  if (isPlaceholderRoleName && isSuperAdminIdentity(user)) {
    return 'Aulia Aji Sasongko';
  }

  const cleaned = rawName.replace(/\s*\(Super Admin\)/gi, '').trim();
  if (!cleaned) {
    return isSuperAdminIdentity(user) ? 'Aulia Aji Sasongko' : 'Guru Pembimbing BK';
  }
  return cleaned;
}
