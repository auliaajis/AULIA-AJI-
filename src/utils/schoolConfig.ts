import { safeSetItem, safeGetItem, safeRemoveItem, sanitizeLogsArray, sanitizeViolationsArray, compactAttendanceHistory } from './storageQuota';

export interface SchoolConfig {
  schoolId?: string;
  schoolCode?: string;
  schoolName: string;
  namaSekolah?: string;
  kecamatan?: string;
  schoolAddress: string;
  principalName: string;
  principalNip: string;
  koordinatorBkName?: string;
  koordinatorBkNip?: string;
  governmentName: string;
  departmentName: string;
  npsn?: string;
  phoneEmail?: string;
  jenjang?: 'SD' | 'MI' | 'SMP' | 'MTs' | 'SMA' | 'MA' | 'SMK' | string;
  statusSekolah?: 'Negeri' | 'Swasta' | string;
  akreditasi?: 'A' | 'B' | 'C' | 'Belum Terakreditasi' | string;
  tahunAjaran?: string; // e.g. '2024/2025'
  semester?: 'Ganjil' | 'Genap' | string;
  nomorSuratPrefix?: string; // e.g. '421.3 / BK-SMP2 / '
  customLogo?: string;
  customSchoolLogo?: string;
  customKabupatenLogo?: string;
  updatedAt?: string;
  // Konfigurasi Standar Panduan BK & PPKSP Permendikbudristek No. 46/2023
  kurikulum?: string; // e.g. 'Kurikulum Merdeka'
  bkGuidelineVersion?: string; // e.g. 'Panduan BK Kurikulum Merdeka & PPKSP 2023/2024'
  tppkKetua?: string; // Nama Ketua TPPK Satuan Pendidikan
  tppkKontakPengaduan?: string; // Hotline/WhatsApp Pengaduan TPPK Satuan Pendidikan
  tppkSkPenetapan?: string; // Nomor SK Penetapan TPPK Sekolah
}

export const DEFAULT_SCHOOL_CONFIG: SchoolConfig = {
  schoolId: 'sch_20320262',
  schoolCode: 'SMPN2SUSUKAN',
  schoolName: 'SMP N 2 Susukan',
  namaSekolah: 'SMP Negeri 2 Susukan',
  kecamatan: 'Susukan',
  schoolAddress: 'Jl. Kyai Hasan Anwar No. 16, Susukan, Kec. Susukan, Kab. Semarang, Jawa Tengah 50777',
  principalName: 'Agus Setiawan, S.Pd. Fis',
  principalNip: '19680831 199103 1 007',
  koordinatorBkName: 'Koordinator BK',
  koordinatorBkNip: '-',
  governmentName: 'PEMERINTAH KABUPATEN SEMARANG',
  departmentName: 'DINAS PENDIDIKAN, KEBUDAYAAN, KEPEMUDAAN DAN OLAHRAGA',
  npsn: '20320262',
  phoneEmail: 'Email: smpn2susukan@sch.id | Telp: (0298) 123456',
  jenjang: 'SMP',
  statusSekolah: 'Negeri',
  akreditasi: 'A',
  tahunAjaran: '2024/2025',
  semester: 'Ganjil',
  kurikulum: 'Kurikulum Merdeka',
  nomorSuratPrefix: '421.3 / BK-SMP2 / ',
  bkGuidelineVersion: 'Panduan BK Kurikulum Merdeka & PPKSP Permendikbudristek No. 46/2023',
  tppkKetua: 'Koordinator BK & Tim Kesiswaan',
  tppkKontakPengaduan: 'Hotline SAPA 129 / Pengaduan Sekolah: 0812-3456-7890',
  tppkSkPenetapan: 'SK/TPPK-SMP2SSK/2024/01',
};

export function getKopSuratSchoolName(cfg?: Partial<SchoolConfig> | null): string {
  if (!cfg) return 'SMP Negeri 2 Susukan';
  const explicitOfficial = String(cfg.namaSekolah || '').trim();
  if (explicitOfficial) return explicitOfficial;
  const rawName = String(cfg.schoolName || '').trim();
  if (!rawName) return 'SMP Negeri 2 Susukan';
  const low = rawName.toLowerCase();
  if (low === 'smp n 2 susukan' || low === 'smpn 2 susukan' || low === 'smp negeri 2 susukan') {
    return 'SMP Negeri 2 Susukan';
  }
  return rawName;
}

// Preset Logo Data URLs (High-Resolution Official Emblems for Kop Surat)
export const PRESET_LOGOS = {
  tutwuri: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><circle cx="100" cy="100" r="96" fill="%230b427b" stroke="%23f5c518" stroke-width="6"/><circle cx="100" cy="100" r="82" fill="%23ffffff" stroke="%230b427b" stroke-width="2"/><path d="M100 35 L120 70 L160 75 L130 105 L138 150 L100 130 L62 150 L70 105 L40 75 L80 70 Z" fill="%23f5c518" stroke="%23b8860b" stroke-width="2"/><path d="M70 115 Q100 140 130 115 Q100 130 70 115 Z" fill="%2300685f"/><path d="M85 85 L100 60 L115 85 Q100 75 85 85 Z" fill="%23ba1a1a"/><text x="100" y="172" font-family="Arial,sans-serif" font-size="11" font-weight="bold" text-anchor="middle" fill="%230b427b">TUT WURI HANDAYANI</text></svg>`,
  kemenag: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><polygon points="100,10 185,55 185,145 100,190 15,145 15,55" fill="%2300685f" stroke="%23f5c518" stroke-width="5"/><circle cx="100" cy="100" r="60" fill="%23ffffff" stroke="%23f5c518" stroke-width="3"/><path d="M75 90 L100 70 L125 90 L100 110 Z" fill="%23f5c518"/><path d="M70 110 Q100 135 130 110 L125 135 Q100 155 75 135 Z" fill="%2300685f"/><text x="100" y="165" font-family="Arial,sans-serif" font-size="10" font-weight="bold" text-anchor="middle" fill="%23ffffff">IKHLAS BERAMAL</text><text x="100" y="50" font-family="Arial,sans-serif" font-size="11" font-weight="bold" text-anchor="middle" fill="%23ffffff">KEMENAG RI</text></svg>`,
  pemda: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><path d="M100 15 L175 45 L175 110 Q175 170 100 190 Q25 170 25 110 L25 45 Z" fill="%230b427b" stroke="%23f5c518" stroke-width="6"/><path d="M100 30 L160 55 L160 105 Q160 155 100 175 Q40 155 40 105 L40 55 Z" fill="%23ffffff"/><polygon points="100,45 112,75 145,78 120,100 128,135 100,118 72,135 80,100 55,78 88,75" fill="%23f5c518" stroke="%23b8860b" stroke-width="1.5"/><text x="100" y="155" font-family="Arial,sans-serif" font-size="11" font-weight="bold" text-anchor="middle" fill="%230b427b">PEMERINTAH DAERAH</text></svg>`,
  toga: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><circle cx="100" cy="100" r="92" fill="%2300685f" stroke="%2389f5e7" stroke-width="5"/><circle cx="100" cy="100" r="78" fill="%23ffffff"/><polygon points="100,50 160,80 100,110 40,80" fill="%2300685f"/><path d="M100 110 L150 85 L150 125 Q150 145 100 150 Q50 145 50 125 L50 85 Z" fill="%23005049"/><circle cx="160" cy="100" r="4" fill="%23f5c518"/><path d="M160 80 L160 120" stroke="%23f5c518" stroke-width="3"/><text x="100" y="172" font-family="Arial,sans-serif" font-size="12" font-weight="bold" text-anchor="middle" fill="%2300685f">PENDIDIKAN</text></svg>`
};

export function isSmpSchool(schoolId?: string): boolean {
  if (typeof localStorage === 'undefined') return true;
  const cfg = getSchoolConfig(schoolId);
  const jenjang = (cfg.jenjang || '').toUpperCase();
  if (jenjang === 'SMA' || jenjang === 'SMK' || jenjang === 'MA') return false;
  if (jenjang === 'SD' || jenjang === 'MI') return false;
  const name = (cfg.schoolName || '').toLowerCase();
  if (name.includes('sma') || name.includes('smk') || name.includes('kejuruan') || name.includes('madrasah aliyah')) {
    return false;
  }
  return true;
}

export function sanitizeSchoolId(_input?: string): string {
  return 'sch_20320262';
}

export function generateSchoolIdFromConfig(_cfg?: Partial<SchoolConfig>): string {
  return 'sch_20320262';
}

/**
 * Single deterministic source of truth for resolving schoolId.
 * Permanently locked to NPSN 20320262 / sch_20320262 (SMP N 2 Susukan).
 */
export function resolveImmutableSchoolId(_params?: {
  schoolId?: string | null;
  npsn?: string | null;
  schoolNpsn?: string | null;
  schoolName?: string | null;
}): string {
  return 'sch_20320262';
}

export const CANONICAL_SCHOOL_ID = 'sch_20320262';
export const CANONICAL_NPSN = '20320262';
export const CANONICAL_SCHOOL_NAME = 'SMP N 2 Susukan';

let _runtimeActiveSchoolId: string | null = null;

export function isValidSchoolId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const low = trimmed.toLowerCase();
  return low !== 'null' && low !== 'undefined' && low !== 'nan';
}

export function clearRuntimeActiveSchoolId(): void {
  _runtimeActiveSchoolId = null;
}

export interface ActiveSchoolIdentity {
  schoolId: string;
  npsn: string;
  schoolName: string;
  namaSekolah: string;
}

/**
 * Single canonical source of truth for the active school.
 * ALWAYS returns sch_20320262 / 20320262 / SMP N 2 Susukan and automatically overwrites
 * stale localStorage entries (activeSchool, bk_active_school_id, bk_school_config*) on read.
 */
export function getActiveSchool(): ActiveSchoolIdentity {
  const canonical: ActiveSchoolIdentity = {
    schoolId: CANONICAL_SCHOOL_ID,
    npsn: CANONICAL_NPSN,
    schoolName: CANONICAL_SCHOOL_NAME,
    namaSekolah: CANONICAL_SCHOOL_NAME,
  };
  _runtimeActiveSchoolId = CANONICAL_SCHOOL_ID;

  if (typeof localStorage !== 'undefined') {
    try {
      if (localStorage.getItem('bk_active_school_id') !== CANONICAL_SCHOOL_ID) {
        localStorage.setItem('bk_active_school_id', CANONICAL_SCHOOL_ID);
      }
      const rawActive = localStorage.getItem('activeSchool');
      let needsActiveOverwrite = !rawActive;
      if (rawActive) {
        try {
          const parsed = JSON.parse(rawActive);
          if (
            String(parsed?.schoolId || '').trim() !== CANONICAL_SCHOOL_ID ||
            String(parsed?.npsn || '').trim() !== CANONICAL_NPSN
          ) {
            needsActiveOverwrite = true;
          }
        } catch {
          needsActiveOverwrite = true;
        }
      }
      if (needsActiveOverwrite) {
        localStorage.setItem('activeSchool', JSON.stringify(canonical));
      }
    } catch {}
  }

  return canonical;
}

export function getActiveSchoolId(): string {
  return getActiveSchool().schoolId;
}

export function setActiveSchoolId(_schoolId?: string): void {
  const prev = _runtimeActiveSchoolId;
  _runtimeActiveSchoolId = CANONICAL_SCHOOL_ID;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem('bk_active_school_id', CANONICAL_SCHOOL_ID);
      localStorage.setItem(
        'activeSchool',
        JSON.stringify({
          schoolId: CANONICAL_SCHOOL_ID,
          npsn: CANONICAL_NPSN,
          schoolName: CANONICAL_SCHOOL_NAME,
          namaSekolah: CANONICAL_SCHOOL_NAME,
        })
      );
    } catch {}
  }
  if (typeof window !== 'undefined' && prev !== CANONICAL_SCHOOL_ID) {
    window.dispatchEvent(new CustomEvent('bk_active_school_id_changed', { detail: { schoolId: CANONICAL_SCHOOL_ID } }));
  }
}

export function normalizeSchoolCode(input: string): string {
  return String(input || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 32);
}

export function deriveSchoolCode(cfg?: Partial<SchoolConfig> | null, fallbackSchoolId?: string): string {
  const explicit = normalizeSchoolCode(cfg?.schoolCode || '');
  if (explicit) return explicit;

  const sId = String(cfg?.schoolId || fallbackSchoolId || '').trim();
  const npsn = String(cfg?.npsn || '').replace(/[^0-9]/g, '');
  const rawName = String(cfg?.schoolName || cfg?.namaSekolah || '').toLowerCase();

  if (
    sId === 'sch_20320262' ||
    npsn === '20320262' ||
    rawName.includes('smp n 2 susukan') ||
    rawName.includes('smpn 2 susukan') ||
    rawName.includes('smp negeri 2 susukan')
  ) {
    return 'SMPN2SUSUKAN';
  }

  const fromName = normalizeSchoolCode(cfg?.schoolName || cfg?.namaSekolah || '');
  if (fromName) return fromName;

  const fromId = normalizeSchoolCode(sId.replace(/^sch_/i, '') || npsn);
  return fromId || 'SMPN2SUSUKAN';
}

export function extractRecordSchoolId(item: any): string {
  if (!item || typeof item !== 'object') return '';
  const raw = item.schoolId ?? item.sekolahId ?? '';
  return String(raw || '').trim();
}

export function isLegacyUnassignedRecord(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  return extractRecordSchoolId(item) === '';
}

export function matchesSchoolOrLegacy(item: any, targetSchoolId?: string): boolean {
  if (!item || typeof item !== 'object') return false;
  const raw = extractRecordSchoolId(item);
  const rawNpsn = String(item.npsn || item.schoolNpsn || '').replace(/[^0-9a-zA-Z]/g, '').trim();
  const currentId = sanitizeSchoolId(targetSchoolId || getActiveSchoolId());

  // Data lama tanpa schoolId & tanpa npsn hanya berlaku untuk sekolah utama (sch_20320262), jangan bocor ke sekolah lain
  if (!raw && !rawNpsn) return currentId === 'sch_20320262';
  if (raw && sanitizeSchoolId(raw) === currentId) return true;

  const canonicalRaw = item.canonicalSchoolId ? sanitizeSchoolId(String(item.canonicalSchoolId)) : '';
  if (canonicalRaw && canonicalRaw === currentId) return true;

  if (!raw && rawNpsn && sanitizeSchoolId(rawNpsn) === currentId) return true;

  return false;
}

export function belongsToOtherSchool(item: any, targetSchoolId?: string): boolean {
  if (!item || typeof item !== 'object') return false;
  const raw = extractRecordSchoolId(item);
  const rawNpsn = String(item.npsn || item.schoolNpsn || '').replace(/[^0-9a-zA-Z]/g, '').trim();
  if (!raw && !rawNpsn) return false;
  return !matchesSchoolOrLegacy(item, targetSchoolId);
}

export function hasConfiguredSchool(counselor?: { schoolId?: string | null; schoolName?: string; namaSekolah?: string; sekolahId?: string } | null): boolean {
  if (typeof localStorage === 'undefined') return true;
  const activeId = (localStorage.getItem('bk_active_school_id') || '').trim();
  const cSchoolId = String(counselor?.schoolId || counselor?.sekolahId || '').trim();
  const cSchoolName = String(counselor?.schoolName || counselor?.namaSekolah || '').trim();

  if (counselor) {
    if (!cSchoolId && !cSchoolName) return false;
    if (cSchoolName === 'Sekolah Terdaftar') return false;
  }

  const resolvedId = cSchoolId || activeId;
  if (!resolvedId) return false;
  const cfg = getSchoolConfig(resolvedId);
  const resolvedName = cSchoolName || String(cfg.schoolName || '').trim();
  if (!resolvedName || resolvedName === 'Sekolah Terdaftar') return false;
  return true;
}

export interface ValidatedSchoolIdentity {
  ok: boolean;
  schoolId: string;
  schoolName: string;
  npsn: string;
  errorMessage?: string;
}

export function getValidatedSchoolIdentity(
  counselor?: { schoolId?: string | null; schoolName?: string; namaSekolah?: string; sekolahId?: string; schoolNpsn?: string } | null
): ValidatedSchoolIdentity {
  if (!hasConfiguredSchool(counselor)) {
    return {
      ok: false,
      schoolId: '',
      schoolName: '',
      npsn: '',
      errorMessage: 'Gagal: Sekolah belum diatur'
    };
  }
  const rawId = String(counselor?.schoolId || counselor?.sekolahId || getActiveSchoolId() || '').trim();
  const schoolId = sanitizeSchoolId(rawId);
  const cfg = getSchoolConfig(schoolId);
  const schoolName = String(
    counselor?.schoolName ||
    counselor?.namaSekolah ||
    cfg.schoolName ||
    (schoolId === 'sch_20320262' ? 'SMP N 2 Susukan' : '')
  ).trim();
  const npsn = String(
    counselor?.schoolNpsn ||
    cfg.npsn ||
    (schoolId === 'sch_20320262' ? '20320262' : schoolId.replace(/^sch_/, ''))
  ).trim();

  if (!schoolId || !schoolName) {
    return {
      ok: false,
      schoolId: '',
      schoolName: '',
      npsn: '',
      errorMessage: 'Gagal: Sekolah belum diatur'
    };
  }
  return { ok: true, schoolId, schoolName, npsn };
}

export function buildSchoolStamp(
  identity: ValidatedSchoolIdentity,
  authorName?: string,
  existingCreatedAt?: string
): Record<string, any> {
  const createdAt = existingCreatedAt || new Date().toISOString();
  const resolvedNpsn = identity.npsn || (identity.schoolId === 'sch_20320262' ? '20320262' : '');
  return {
    schoolId: identity.schoolId,
    sekolahId: identity.schoolId,
    schoolName: identity.schoolName,
    namaSekolah: identity.schoolName,
    ...(resolvedNpsn ? { npsn: resolvedNpsn, schoolNpsn: resolvedNpsn } : {}),
    createdAt,
    ...(authorName ? { createdBy: authorName, dibuatOleh: authorName } : {})
  };
}

export function getSchoolStorageKey(baseKey: string, schoolId?: string): string {
  const sId = schoolId ? sanitizeSchoolId(schoolId) : getActiveSchoolId();
  return `${baseKey}_${sId}`;
}

export function loadSchoolData<T>(baseKey: string, fallback: T, schoolId?: string): T {
  if (typeof localStorage === 'undefined') return fallback;
  const sId = schoolId ? sanitizeSchoolId(schoolId) : getActiveSchoolId();
  const partitionedKey = `${baseKey}_${sId}`;

  const isExplicitlyCleared = safeGetItem(`bk_cleared_${sId}`) === 'true';
  let deletedIdsSet = new Set<string>();
  try {
    const rawDel = JSON.parse(localStorage.getItem('bk_deleted_ids') || '[]');
    if (Array.isArray(rawDel)) {
      deletedIdsSet = new Set(rawDel.map((id: any) => String(id).trim()).filter(Boolean));
    }
  } catch (e) {}

  const isNotSoftDeleted = (item: any): boolean => {
    if (!item || typeof item !== 'object') return false;
    if (item.isDeleted === true) return false;
    if (item.id && deletedIdsSet.has(String(item.id).trim())) return false;
    return true;
  };

  const savedPartitioned = safeGetItem(partitionedKey);
  if (savedPartitioned !== null) {
    try {
      const parsed = JSON.parse(savedPartitioned);
      if (Array.isArray(parsed)) {
        if (parsed.length === 0) {
          return [] as unknown as T;
        }
        const sanitized = parsed.filter((item: any) => {
          if (!isNotSoftDeleted(item)) return false;
          // Aturan 2 syarat: tampilkan jika schoolId === sId ATAU schoolId kosong/null/tidak ada (data lama)
          return matchesSchoolOrLegacy(item, sId);
        });
        return sanitized as unknown as T;
      } else if (parsed !== null && parsed !== undefined) {
        if (typeof parsed === 'object' && parsed.isDeleted === true) {
          return fallback;
        }
        return parsed;
      }
    } catch (e) {}
  }

  if (isExplicitlyCleared) {
    return (Array.isArray(fallback) ? [] : fallback) as unknown as T;
  }

  // Fallback to unpartitioned legacy storage for ANY school (data lama sebelum multi-sekolah)
  const savedBase = safeGetItem(baseKey);
  if (savedBase !== null) {
    try {
      const parsed = JSON.parse(savedBase);
      if (Array.isArray(parsed)) {
        const cleanLegacy = parsed.filter((item: any) => isNotSoftDeleted(item) && matchesSchoolOrLegacy(item, sId));
        return cleanLegacy as unknown as T;
      }
    } catch (e) {}
  }

  // Return filtered fallback
  if (Array.isArray(fallback)) {
    return (fallback as any[]).filter(isNotSoftDeleted) as unknown as T;
  }
  return fallback;
}

export function saveSchoolData<T>(baseKey: string, data: T, schoolId?: string): void {
  if (typeof localStorage === 'undefined') return;
  const sId = schoolId ? sanitizeSchoolId(schoolId) : getActiveSchoolId();
  const partitionedKey = `${baseKey}_${sId}`;

  // Jangan menimpa data lama yang belum memiliki schoolId di cache lokal — biarkan status aslinya terbaca untuk Audit & Migrasi manual
  const preparedData: any = Array.isArray(data)
    ? data.map((item: any) => {
        if (item && typeof item === 'object') {
          const existingId = extractRecordSchoolId(item);
          if (!existingId) {
            return {
              ...item,
              isLegacyUnmigrated: true
            };
          }
          return item;
        }
        return item;
      })
    : data;

  // Automatically cap and sanitize payloads to prevent quota bloat
  let payload: any = preparedData;
  if (baseKey === 'bk_logs' && Array.isArray(preparedData)) {
    payload = sanitizeLogsArray(preparedData, 50);
  } else if (baseKey === 'bk_violations' && Array.isArray(preparedData)) {
    payload = sanitizeViolationsArray(preparedData);
  } else if (baseKey === 'bk_attendance_history' && Array.isArray(preparedData)) {
    payload = compactAttendanceHistory(preparedData, 35);
  }

  // Manage cleared flag if student data is explicitly emptied or populated
  if (baseKey === 'bk_students') {
    if (Array.isArray(data) && data.length === 0) {
      safeSetItem(`bk_cleared_${sId}`, 'true');
    } else if (Array.isArray(data) && data.length > 0) {
      safeRemoveItem(`bk_cleared_${sId}`);
    }
  }

  const serialized = JSON.stringify(payload);
  safeSetItem(partitionedKey, serialized);
  // Remove redundant unpartitioned key if it exists
  safeRemoveItem(baseKey);
}

export function isBlockedTestSchool(school?: Partial<SchoolConfig> | null): boolean {
  if (!school) return false;
  const cleanNpsn = String(school.npsn || '').replace(/[^0-9a-zA-Z]/g, '').toLowerCase();
  const cleanId = String(school.schoolId || '').trim().toLowerCase();
  const cleanName = String(school.schoolName || school.namaSekolah || '').trim().toLowerCase();
  if (cleanNpsn === '1234' || cleanId === 'sch_1234' || cleanId === '1234') return true;
  if (cleanName.includes('hihuu') || cleanName.includes('hihihu')) return true;
  return false;
}

export function removeSchoolFromLocalStorage(schoolId: string): void {
  if (typeof localStorage === 'undefined' || !schoolId) return;
  const cleanId = sanitizeSchoolId(schoolId);
  try {
    const raw = localStorage.getItem('bk_registered_schools');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const filtered = parsed.filter((s: any) => {
          const sid = sanitizeSchoolId(s?.schoolId || s?.npsn || s?.schoolName || '');
          return sid !== cleanId && !isBlockedTestSchool(s);
        });
        safeSetItem('bk_registered_schools', JSON.stringify(filtered));
      }
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.includes(cleanId) || k.includes('sch_1234')) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => safeRemoveItem(k));
    if (localStorage.getItem('bk_active_school_id') === cleanId) {
      safeSetItem('bk_active_school_id', 'sch_20320262');
    }
  } catch {}
}

export function getRegisteredSchools(): SchoolConfig[] {
  if (typeof localStorage === 'undefined') return [DEFAULT_SCHOOL_CONFIG];
  const saved = localStorage.getItem('bk_registered_schools');
  let list: SchoolConfig[] = [];
  if (saved) {
    try {
      list = JSON.parse(saved);
    } catch (e) {}
  }

  // Deduplicate and filter out redundant duplicate partitions for SMP N 2 Susukan
  const seenIds = new Set<string>();
  const seenNpsn = new Set<string>();
  const deduplicated: SchoolConfig[] = [];

  // Always ensure canonical SMP N 2 Susukan is present first
  const hasCanonical = list.find(s => s.schoolId === 'sch_20320262' || (s.npsn && s.npsn.replace(/[^0-9]/g, '') === '20320262'));
  const canonicalSchool: SchoolConfig = {
    ...DEFAULT_SCHOOL_CONFIG,
    ...(hasCanonical || {}),
    schoolId: 'sch_20320262',
    npsn: '20320262'
  };
  deduplicated.push(canonicalSchool);
  seenIds.add('sch_20320262');
  seenNpsn.add('20320262');

  list.forEach(s => {
    if (!s || !s.schoolName) return;
    if (isBlockedTestSchool(s)) return;
    const cleanNpsn = (s.npsn || '').replace(/[^0-9]/g, '');
    const cleanId = sanitizeSchoolId(s.schoolId || s.npsn || s.schoolName);

    // Ignore duplicate entries for SMP N 2 Susukan
    if (cleanNpsn === '20320262' || cleanId === 'sch_20320262' || cleanId === 'sch_uptd_spf_smp_negeri_2_susuka') {
      return;
    }
    if (seenIds.has(cleanId) || (cleanNpsn && seenNpsn.has(cleanNpsn))) {
      return;
    }
    seenIds.add(cleanId);
    if (cleanNpsn) seenNpsn.add(cleanNpsn);
    deduplicated.push({ ...s, schoolId: cleanId });
  });

  return deduplicated;
}

export function saveRegisteredSchools(list: SchoolConfig[]): void {
  if (typeof localStorage !== 'undefined') {
    const seenIds = new Set<string>();
    const cleanList: SchoolConfig[] = [];
    list.forEach(s => {
      if (!s || isBlockedTestSchool(s)) return;
      const cleanId = sanitizeSchoolId(s.schoolId || s.npsn || s.schoolName);
      if (s.schoolId === 'sch_uptd_spf_smp_negeri_2_susuka') return;
      if (!seenIds.has(cleanId)) {
        seenIds.add(cleanId);
        cleanList.push({ ...s, schoolId: cleanId });
      }
    });
    safeSetItem('bk_registered_schools', JSON.stringify(cleanList));
  }
}

export function getSchoolConfig(_forSchoolId?: string): SchoolConfig {
  const active = getActiveSchool();
  if (typeof localStorage === 'undefined') {
    return {
      ...DEFAULT_SCHOOL_CONFIG,
      schoolId: active.schoolId,
      npsn: active.npsn,
      schoolName: active.schoolName,
      namaSekolah: active.namaSekolah,
    };
  }
  const targetId = active.schoolId;

  // Try reading school-specific config, always locking schoolId / npsn / schoolName to canonical 20320262
  const specific = localStorage.getItem(`bk_school_config_${targetId}`);
  if (specific) {
    try {
      const parsed = JSON.parse(specific);
      const merged: SchoolConfig = {
        ...DEFAULT_SCHOOL_CONFIG,
        ...parsed,
        schoolId: targetId,
        npsn: CANONICAL_NPSN,
        schoolName: CANONICAL_SCHOOL_NAME,
        namaSekolah: CANONICAL_SCHOOL_NAME,
        schoolCode: deriveSchoolCode({ ...parsed, npsn: CANONICAL_NPSN }, targetId),
      };
      if (String(parsed?.npsn || '').trim() !== CANONICAL_NPSN || String(parsed?.schoolId || '').trim() !== targetId) {
        safeSetItem(`bk_school_config_${targetId}`, JSON.stringify(merged));
        safeSetItem('bk_school_config', JSON.stringify(merged));
      }
      return merged;
    } catch (e) {}
  }

  // Fallback to general config, forcing canonical identity
  const saved = localStorage.getItem('bk_school_config');
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      const merged: SchoolConfig = {
        ...DEFAULT_SCHOOL_CONFIG,
        ...parsed,
        schoolId: targetId,
        npsn: CANONICAL_NPSN,
        schoolName: CANONICAL_SCHOOL_NAME,
        namaSekolah: CANONICAL_SCHOOL_NAME,
        schoolCode: deriveSchoolCode({ ...parsed, npsn: CANONICAL_NPSN }, targetId),
      };
      if (String(parsed?.npsn || '').trim() !== CANONICAL_NPSN || String(parsed?.schoolId || '').trim() !== targetId) {
        safeSetItem(`bk_school_config_${targetId}`, JSON.stringify(merged));
        safeSetItem('bk_school_config', JSON.stringify(merged));
      }
      return merged;
    } catch (e) {}
  }

  return {
    ...DEFAULT_SCHOOL_CONFIG,
    schoolId: targetId,
    npsn: CANONICAL_NPSN,
    schoolName: CANONICAL_SCHOOL_NAME,
    namaSekolah: CANONICAL_SCHOOL_NAME,
    schoolCode: deriveSchoolCode({ schoolId: targetId, npsn: CANONICAL_NPSN }, targetId),
  };
}

/**
 * Daftarkan sekolah lain ke daftar sekolah lokal tanpa mengubah sekolah yang sedang aktif.
 * Digunakan oleh listener global `account_requests` / `schools` agar akun sekolah lain
 * tidak membajak identitas `bk_active_school_id` atau `bk_school_config` pengguna saat ini.
 */
export function registerSchoolConfigWithoutActivating(config: SchoolConfig): void {
  if (typeof localStorage === 'undefined' || !config?.schoolName) return;

  const schoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : generateSchoolIdFromConfig(config);
  // Jangan timpa konfigurasi kanonik SMP N 2 Susukan dengan stub minimal dari request akun
  if (schoolId === 'sch_20320262' && localStorage.getItem('bk_school_config_sch_20320262')) {
    return;
  }

  const updatedConfig: SchoolConfig = {
    ...config,
    schoolId,
    updatedAt: config.updatedAt || new Date().toISOString()
  };

  if (!localStorage.getItem(`bk_school_config_${schoolId}`)) {
    safeSetItem(`bk_school_config_${schoolId}`, JSON.stringify(updatedConfig));
  }

  const currentSchools = getRegisteredSchools();
  if (!currentSchools.some(s => s.schoolId === schoolId || (config.npsn && s.npsn === config.npsn))) {
    saveRegisteredSchools([...currentSchools, updatedConfig]);
  }
}

export function saveSchoolConfig(config: SchoolConfig): void {
  if (typeof localStorage === 'undefined') return;

  const schoolId = config.schoolId ? sanitizeSchoolId(config.schoolId) : generateSchoolIdFromConfig(config);
  const schoolCode = deriveSchoolCode(config, schoolId);
  const updatedConfig: SchoolConfig = {
    ...config,
    schoolId,
    schoolCode,
    namaSekolah: config.namaSekolah || (schoolId === 'sch_20320262' && config.schoolName === 'SMP N 2 Susukan' ? 'SMP Negeri 2 Susukan' : config.schoolName),
    updatedAt: new Date().toISOString()
  };

  safeSetItem('bk_active_school_id', schoolId);
  safeSetItem('bk_school_config', JSON.stringify(updatedConfig));
  safeSetItem(`bk_school_config_${schoolId}`, JSON.stringify(updatedConfig));

  // Update registered schools registry
  const currentSchools = getRegisteredSchools();
  const existingIdx = currentSchools.findIndex(s => s.schoolId === schoolId);
  let updatedList: SchoolConfig[];
  if (existingIdx !== -1) {
    updatedList = [...currentSchools];
    updatedList[existingIdx] = updatedConfig;
  } else {
    updatedList = [...currentSchools, updatedConfig];
  }
  saveRegisteredSchools(updatedList);

  // Trigger events for reactive UI and Cloud Sync
  window.dispatchEvent(new Event('bk_school_config_updated'));
}

export interface SchoolLoginHistoryEntry {
  schoolId: string;
  npsn: string;
  schoolName: string;
  email?: string;
  counselorName?: string;
  loggedInAt: string;
  isCanonical?: boolean;
}

const SCHOOL_HISTORY_KEY = 'bk_school_login_history';
const PREVIOUS_SCHOOL_ID_KEY = 'bk_previous_school_id';

export function getSchoolLoginHistory(): SchoolLoginHistoryEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SCHOOL_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const list: SchoolLoginHistoryEntry[] = Array.isArray(parsed) ? parsed : [];
    const cleanMap = new Map<string, SchoolLoginHistoryEntry>();
    for (const item of list) {
      if (!item || !item.schoolId) continue;
      const sid = sanitizeSchoolId(item.schoolId);
      if (isBlockedTestSchool({ schoolId: sid, schoolName: item.schoolName, npsn: item.npsn })) continue;
      if (!cleanMap.has(sid)) {
        cleanMap.set(sid, {
          ...item,
          schoolId: sid,
          npsn: String(item.npsn || (sid === 'sch_20320262' ? '20320262' : sid.replace(/^sch_/, ''))).trim(),
          schoolName: String(item.schoolName || getSchoolConfig(sid).schoolName || sid).trim(),
          isCanonical: sid === 'sch_20320262'
        });
      }
    }
    return Array.from(cleanMap.values()).sort((a, b) =>
      String(b.loggedInAt || '').localeCompare(String(a.loggedInAt || ''))
    );
  } catch {
    return [];
  }
}

export function recordSchoolLoginHistory(entry: {
  schoolId: string;
  npsn?: string;
  schoolName?: string;
  email?: string;
  counselorName?: string;
}): void {
  if (typeof localStorage === 'undefined' || !entry?.schoolId) return;
  const sid = sanitizeSchoolId(entry.schoolId);
  if (isBlockedTestSchool({ schoolId: sid, schoolName: entry.schoolName, npsn: entry.npsn })) return;

  try {
    const prevActive = localStorage.getItem('bk_active_school_id');
    if (prevActive && sanitizeSchoolId(prevActive) !== sid) {
      safeSetItem(PREVIOUS_SCHOOL_ID_KEY, sanitizeSchoolId(prevActive));
    }

    const cfg = getSchoolConfig(sid);
    const resolvedNpsn = String(
      entry.npsn || cfg.npsn || (sid === 'sch_20320262' ? '20320262' : sid.replace(/^sch_/, ''))
    ).trim();
    const resolvedName = String(
      entry.schoolName || cfg.schoolName || (sid === 'sch_20320262' ? 'SMP N 2 Susukan' : sid)
    ).trim();

    const current = getSchoolLoginHistory().filter((item) => item.schoolId !== sid);
    const updated: SchoolLoginHistoryEntry[] = [
      {
        schoolId: sid,
        npsn: resolvedNpsn,
        schoolName: resolvedName,
        email: entry.email || '',
        counselorName: entry.counselorName || '',
        loggedInAt: new Date().toISOString(),
        isCanonical: sid === 'sch_20320262'
      },
      ...current
    ].slice(0, 20);

    safeSetItem(SCHOOL_HISTORY_KEY, JSON.stringify(updated));
  } catch {}
}

export function getPreviousSchoolEntry(currentSchoolId?: string): SchoolLoginHistoryEntry | null {
  if (typeof localStorage === 'undefined') return null;
  const curId = sanitizeSchoolId(currentSchoolId || getActiveSchoolId());
  const history = getSchoolLoginHistory();

  const explicitPrev = localStorage.getItem(PREVIOUS_SCHOOL_ID_KEY);
  if (explicitPrev && sanitizeSchoolId(explicitPrev) !== curId) {
    const prevId = sanitizeSchoolId(explicitPrev);
    const fromHistory = history.find((h) => h.schoolId === prevId);
    if (fromHistory) return fromHistory;
    const prevCfg = getSchoolConfig(prevId);
    return {
      schoolId: prevId,
      npsn: prevCfg.npsn || (prevId === 'sch_20320262' ? '20320262' : prevId.replace(/^sch_/, '')),
      schoolName: prevCfg.schoolName || (prevId === 'sch_20320262' ? 'SMP N 2 Susukan' : prevId),
      loggedInAt: prevCfg.updatedAt || '',
      isCanonical: prevId === 'sch_20320262'
    };
  }

  const fromHistory = history.find((h) => h.schoolId !== curId);
  if (fromHistory) return fromHistory;

  if (curId !== 'sch_20320262') {
    const canonicalCfg = getSchoolConfig('sch_20320262');
    return {
      schoolId: 'sch_20320262',
      npsn: canonicalCfg.npsn || '20320262',
      schoolName: canonicalCfg.schoolName || 'SMP N 2 Susukan',
      loggedInAt: canonicalCfg.updatedAt || '',
      isCanonical: true
    };
  }

  return null;
}

export function switchSchoolWorkspace(
  targetSchool: Partial<SchoolConfig> & { schoolId?: string; npsn?: string; schoolName: string },
  options?: { skipReconnectEvent?: boolean }
): SchoolConfig {
  if (typeof localStorage === 'undefined') return DEFAULT_SCHOOL_CONFIG;

  const targetId = targetSchool.schoolId 
    ? sanitizeSchoolId(targetSchool.schoolId) 
    : generateSchoolIdFromConfig(targetSchool);

  const prevId = localStorage.getItem('bk_active_school_id');
  if (prevId && sanitizeSchoolId(prevId) !== targetId) {
    safeSetItem(PREVIOUS_SCHOOL_ID_KEY, sanitizeSchoolId(prevId));
  }

  const existingConfig = getSchoolConfig(targetId);
  const newConfig: SchoolConfig = {
    ...DEFAULT_SCHOOL_CONFIG,
    ...existingConfig,
    ...targetSchool,
    schoolId: targetId,
    schoolCode: deriveSchoolCode(
      { ...existingConfig, ...targetSchool, schoolId: targetId },
      targetId
    ),
  };

  setActiveSchoolId(targetId);
  saveSchoolConfig(newConfig);

  // Trigger school switch event only when caller wants automatic listener reconnect
  if (!options?.skipReconnectEvent) {
    window.dispatchEvent(new CustomEvent('bk_school_changed', { detail: { schoolId: targetId, config: newConfig } }));
  }
  window.dispatchEvent(new Event('bk_school_config_updated'));
  window.dispatchEvent(new Event('storage'));

  return newConfig;
}

export function resetSchoolConfigToDefault(): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('bk_manual_school_override');
    setActiveSchoolId('sch_20320262');
    saveSchoolConfig(DEFAULT_SCHOOL_CONFIG);
    localStorage.removeItem('bk_custom_school_logo');
    localStorage.removeItem('bk_custom_kabupaten_logo');
    window.dispatchEvent(new CustomEvent('bk_school_changed', { detail: { schoolId: 'sch_20320262', config: DEFAULT_SCHOOL_CONFIG } }));
    window.dispatchEvent(new Event('bk_school_config_updated'));
  }
}

export const IDENTITY_CACHE_VERSION = 'v2026_12_22_npsn_20320262';

export function markManualSchoolIdentitySaved(): void {
  if (typeof localStorage !== 'undefined') {
    safeSetItem('bk_manual_school_override', 'true');
  }
}

/**
 * Overwrites ANY stale localStorage school identity / old NPSN unconditionally
 * to canonical sch_20320262 / 20320262 / SMP N 2 Susukan on app startup.
 */
export function enforceCanonicalSchoolCacheRepair(): void {
  if (typeof localStorage === 'undefined') return;

  const existingCanonicalRaw =
    localStorage.getItem('bk_school_config_sch_20320262') ||
    localStorage.getItem('bk_school_config');
  let existingCanonical: Partial<SchoolConfig> = {};
  if (existingCanonicalRaw) {
    try {
      existingCanonical = JSON.parse(existingCanonicalRaw) || {};
    } catch {}
  }

  const needsRepair =
    localStorage.getItem('bk_identity_cache_version') !== IDENTITY_CACHE_VERSION ||
    localStorage.getItem('bk_active_school_id') !== CANONICAL_SCHOOL_ID ||
    String(existingCanonical?.npsn || '').trim() !== CANONICAL_NPSN ||
    String(existingCanonical?.schoolId || '').trim() !== CANONICAL_SCHOOL_ID ||
    !localStorage.getItem('activeSchool');

  if (needsRepair) {
    const repairedConfig: SchoolConfig = {
      ...DEFAULT_SCHOOL_CONFIG,
      ...existingCanonical,
      schoolId: CANONICAL_SCHOOL_ID,
      schoolName: CANONICAL_SCHOOL_NAME,
      namaSekolah: CANONICAL_SCHOOL_NAME,
      kecamatan: existingCanonical.kecamatan || 'Susukan',
      npsn: CANONICAL_NPSN,
      jenjang:
        existingCanonical.jenjang && String(existingCanonical.jenjang).toUpperCase() !== 'SMA'
          ? existingCanonical.jenjang
          : 'SMP',
      koordinatorBkName: existingCanonical.koordinatorBkName || 'Koordinator BK',
      koordinatorBkNip: existingCanonical.koordinatorBkNip || '-',
    };

    safeSetItem('bk_active_school_id', CANONICAL_SCHOOL_ID);
    safeSetItem(
      'activeSchool',
      JSON.stringify({
        schoolId: CANONICAL_SCHOOL_ID,
        npsn: CANONICAL_NPSN,
        schoolName: CANONICAL_SCHOOL_NAME,
        namaSekolah: CANONICAL_SCHOOL_NAME,
      })
    );
    safeSetItem('bk_school_config', JSON.stringify(repairedConfig));
    safeSetItem('bk_school_config_sch_20320262', JSON.stringify(repairedConfig));
    safeSetItem('bk_registered_schools', JSON.stringify([repairedConfig]));
    safeSetItem('bk_identity_cache_version', IDENTITY_CACHE_VERSION);

    // Also scrub stale NPSN entries from login history so UI never renders old NPSN anywhere
    try {
      const rawHist = localStorage.getItem('bk_school_login_history');
      if (rawHist) {
        const parsedHist = JSON.parse(rawHist);
        if (Array.isArray(parsedHist)) {
          const cleaned = parsedHist.map((item: any) => ({
            ...item,
            schoolId: CANONICAL_SCHOOL_ID,
            npsn: CANONICAL_NPSN,
            schoolName: CANONICAL_SCHOOL_NAME,
          }));
          safeSetItem('bk_school_login_history', JSON.stringify(cleaned.slice(0, 1)));
        }
      }
    } catch {}
  }

  // Always guarantee runtime activeSchool matches canonical identity
  getActiveSchool();
}

