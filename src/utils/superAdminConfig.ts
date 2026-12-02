import { Counselor } from '../types';

/**
 * Daftar UID Firebase / akun internal pemilik utama aplikasi (Super Admin).
 * Hanya Super Admin yang dapat menyetujui/menolak pendaftaran sekolah baru
 * (`school_requests`) dan menghapus sekolah secara permanen.
 */
export const SUPER_ADMIN_UIDS: string[] = [
  'uid-akun-utama',
  'usr_auliasasongko12',
];

export const SUPER_ADMIN_EMAILS: string[] = [
  'auliasasongko12@guru.smp.belajar.id',
];

export const SUPER_ADMIN_USERNAMES: string[] = [
  'auliasasongko12',
];

export interface SuperAdminCandidate {
  id?: string;
  uid?: string;
  role?: string;
  email?: string;
  username?: string;
  isApproved?: boolean;
  isActive?: boolean;
  isBlocked?: boolean;
  status?: string;
  approvalStatus?: string;
}

/**
 * Memeriksa apakah akun aktif saat ini merupakan SUPER_ADMIN pemilik aplikasi.
 * Akun dengan status pending, rejected, blocked, atau isActive === false selalu ditolak.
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

  const uid = String(user.uid || user.id || '').trim();
  const role = String(user.role || '').trim();
  const roleLower = role.toLowerCase();
  const email = String(user.email || '').trim().toLowerCase();
  const username = String(user.username || '').trim().toLowerCase();

  if (role === 'SUPER_ADMIN' || roleLower === 'super_admin') {
    return true;
  }

  if (uid && SUPER_ADMIN_UIDS.includes(uid)) {
    return true;
  }

  if (email && SUPER_ADMIN_EMAILS.includes(email)) {
    return true;
  }

  if (username && SUPER_ADMIN_USERNAMES.includes(username)) {
    return true;
  }

  return false;
}
