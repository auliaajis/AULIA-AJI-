import { CaseAiAdvice, Counselor, ViolationRecord } from '../types';
import { getNormalizedClassKey, WaliKelasConfig } from './classNormalizer';
import { getCloudCollectionData } from './firestoreSync';
import { getRujukanCategoryLabel, getRujukanSpecificBehaviors } from './rujukanHelper';
import { getActiveSchoolId } from './schoolConfig';

export function formatShortClassLabelSimple(className?: string | null): string {
  const clean = String(className || '')
    .replace(/^kelas\s+/i, '')
    .replace(/^kls\s+/i, '')
    .trim();
  return clean || '-';
}

/**
 * Ambil data Wali Kelas dari pengaturan kelas sekolah (`bk_walikelas_config`).
 * Mengembalikan null bila belum diatur atau namanya masih kosong.
 */
export function getWaliKelasForClass(
  className: string | undefined | null,
  schoolId?: string
): WaliKelasConfig | null {
  const targetKey = getNormalizedClassKey(String(className || ''));
  if (!targetKey) return null;

  const sid = schoolId || getActiveSchoolId();
  const list = getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', sid);
  if (!Array.isArray(list) || list.length === 0) return null;

  const matched = list.find((item) => getNormalizedClassKey(item?.class || '') === targetKey);
  if (!matched) return null;

  const cleanName = String(matched.name || '').trim();
  if (!cleanName || cleanName === '-') return null;

  return {
    class: String(matched.class || className || '').trim(),
    name: cleanName,
    email: String(matched.email || '').trim(),
    phone: String(matched.phone || '').trim(),
  };
}

/**
 * Normalisasi nomor WhatsApp ke format internasional angka saja (628...).
 */
export function normalizeWhatsAppNumber(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits || digits.length < 9) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  if (digits.startsWith('62')) return digits;
  return digits;
}

/**
 * Buat URL WhatsApp aman (hanya https://wa.me/...).
 */
export function buildWhatsAppDelegationUrl(rawPhone: string | undefined, message: string): string | null {
  const normalized = normalizeWhatsAppNumber(rawPhone);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

/**
 * Buat draf pesan pelimpahan siap kirim untuk Wali Kelas.
 * Berisi: nama & kelas siswa, ringkasan masalah tanpa detail sensitif,
 * yang diminta dilakukan, konsekuensi edukatif (bila ada), dan batas waktu lapor kembali.
 */
export function buildDelegationMessage(params: {
  violation: ViolationRecord;
  waliName: string;
  advice?: CaseAiAdvice | null;
  counselorName?: string;
}): string {
  const { violation, waliName, advice, counselorName } = params;
  const classLabel = formatShortClassLabelSimple(violation.studentClass);
  const category = getRujukanCategoryLabel(violation);
  const behaviors = getRujukanSpecificBehaviors(violation);
  const summaryNonSensitive =
    behaviors.length > 0 ? `${category} (${behaviors.slice(0, 2).join(', ')})` : category;

  const isCollab = advice?.ranahPenanganan === 'Kolaborasi Wali Kelas dan Guru BK';
  const requestedFromAi = advice?.rekomendasiPenanganan?.pesanWaliKelas?.trim();
  const requestedAction =
    requestedFromAi ||
    advice?.rekomendasiPenanganan?.langkahPertama?.trim() ||
    (isCollab
      ? 'Mohon bantu pantauan harian di kelas serta laporkan perkembangan sikap siswa selama masa pendampingan bersama Guru BK.'
      : 'Mohon lakukan pembinaan awal secara persuasif di kelas, komunikasi ringan dengan siswa, dan pantau perkembangannya.');

  const consequenceLine =
    advice?.isPelanggaranTataTertib && advice?.konsekuensiEdukatif?.tindakan
      ? `\nKonsekuensi edukatif yang disarankan: ${advice.konsekuensiEdukatif.tindakan} (Tingkat: ${advice.konsekuensiEdukatif.tingkat}).`
      : '';

  const deadline =
    advice?.rekomendasiPenanganan?.batasWaktuLapor?.trim() ||
    '1 minggu ke depan, atau segera lapor kembali ke BK bila terulang/memburuk';

  const greeting = waliName ? `Yth. ${waliName} (Wali Kelas ${classLabel}),` : `Yth. Wali Kelas ${classLabel},`;

  if (requestedFromAi) {
    return [
      greeting,
      '',
      `Dengan hormat, berikut pelimpahan koordinasi pendampingan peserta didik:`,
      `Nama / Kelas: ${violation.studentName || 'Siswa'} / Kelas ${classLabel}`,
      `Ringkasan Masalah: ${summaryNonSensitive} (detail sensitif tidak dicantumkan demi privasi).`,
      '',
      `Pesan & Permintaan Penanganan:`,
      requestedFromAi,
      consequenceLine ? consequenceLine.trim() : '',
      '',
      `Batas waktu lapor kembali ke BK: ${deadline}.`,
      '',
      `Terima kasih atas kerja samanya.`,
      counselorName ? `Salam,\n${counselorName} (Guru BK)` : 'Salam,\nGuru BK',
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n');
  }

  return [
    greeting,
    '',
    `Dengan hormat, kami sampaikan pelimpahan ${isCollab ? 'kolaborasi ' : ''}pendampingan peserta didik:`,
    `Nama / Kelas: ${violation.studentName || 'Siswa'} / Kelas ${classLabel}`,
    `Ringkasan Masalah: ${summaryNonSensitive} (tanpa detail sensitif).`,
    `Yang Diminta Dilakukan: ${requestedAction}`,
    consequenceLine ? consequenceLine.trim() : '',
    `Batas Waktu Lapor Kembali ke BK: ${deadline}.`,
    '',
    `Mohon konfirmasi setelah ditindaklanjuti. Terima kasih.`,
    counselorName ? `Salam,\n${counselorName} (Guru BK)` : 'Salam,\nGuru BK',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Cek apakah akun yang sedang login adalah wali kelas untuk kasus limpahan ini.
 */
export function isCurrentUserWaliKelasFor(
  violation: ViolationRecord,
  activeCounselor: Partial<Counselor> | null | undefined,
  schoolId?: string
): boolean {
  if (!activeCounselor || !violation) return false;
  const del = violation.delegation;
  const userEmail = String(activeCounselor.email || '').trim().toLowerCase();
  const userName = String(activeCounselor.name || '').trim().toLowerCase();

  if (del) {
    const delEmail = String(del.waliEmail || '').trim().toLowerCase();
    const delName = String(del.waliName || '').trim().toLowerCase();
    if (userEmail && delEmail && userEmail === delEmail) return true;
    if (userName && delName && userName === delName) return true;
  }

  const classWali = getWaliKelasForClass(violation.studentClass, schoolId || violation.schoolId);
  if (classWali) {
    const wEmail = String(classWali.email || '').trim().toLowerCase();
    const wName = String(classWali.name || '').trim().toLowerCase();
    if (userEmail && wEmail && userEmail === wEmail) return true;
    if (userName && wName && userName === wName) return true;
  }

  return false;
}

/**
 * Cek apakah akun login terdaftar sebagai wali kelas di sekolah (untuk menampilkan tab Kasus Limpahan Saya).
 */
export function getWaliClassesForUser(
  activeCounselor: Partial<Counselor> | null | undefined,
  schoolId?: string
): string[] {
  if (!activeCounselor) return [];
  const sid = schoolId || activeCounselor.schoolId || getActiveSchoolId();
  const list = getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', sid);
  if (!Array.isArray(list)) return [];
  const userEmail = String(activeCounselor.email || '').trim().toLowerCase();
  const userName = String(activeCounselor.name || '').trim().toLowerCase();
  return list
    .filter((w) => {
      const we = String(w?.email || '').trim().toLowerCase();
      const wn = String(w?.name || '').trim().toLowerCase();
      return (userEmail && we && userEmail === we) || (userName && wn && userName === wn);
    })
    .map((w) => getNormalizedClassKey(w.class));
}
