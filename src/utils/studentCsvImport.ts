import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db, waitForAnonymousAuth } from '../firebase';
import { Counselor, Student } from '../types';
import {
  getCloudCollectionData,
  setCloudCollectionData,
  broadcastRealtimeChange,
  getCurrentUserSchoolIdSync,
  getCurrentAuthCounselorProfile,
  touchSchoolMeta,
  fetchServerStudentCountForSchool,
} from './firestoreSync';
import { getActiveSchoolId, getSchoolConfig, sanitizeSchoolId } from './schoolConfig';

export interface ParsedCsvStudentRow {
  rowNumber: number;
  rawLine: string;
  nisn: string;
  nama: string;
  kelas: string;
  jenis_kelamin: 'L' | 'P' | '';
  gender: 'L' | 'P' | '';
  schoolId?: string;
  npsn?: string;
  parseError?: string;
}

export interface CsvParseResult {
  ok: boolean;
  error?: string;
  mode: 'header' | 'headerless';
  headers: string[];
  rows: ParsedCsvStudentRow[];
}

export interface CsvImportFailedRow {
  rowNumber: number;
  nisn: string;
  nama: string;
  kelas: string;
  jenis_kelamin: string;
  rawLine: string;
  error: string;
}

export interface CsvImportSkippedRow {
  rowNumber: number;
  nisn: string;
  nama: string;
  kelas: string;
  reason: string;
}

export interface CsvImportResult {
  abortedReason?: string;
  schoolId?: string;
  totalRows: number;
  successCount: number;
  skippedDuplicateCount: number;
  failCount: number;
  importedStudents: Student[];
  skippedRows: CsvImportSkippedRow[];
  failedRows: CsvImportFailedRow[];
}

type CanonicalHeaderKey = 'nama' | 'kelas' | 'nisn' | 'jenis_kelamin' | 'schoolid' | 'npsn';

const HEADER_ALIAS_MAP: Record<string, CanonicalHeaderKey> = {
  nama: 'nama',
  'nama siswa': 'nama',
  nama_siswa: 'nama',
  'nama lengkap': 'nama',
  kelas: 'kelas',
  nis: 'nisn',
  nisn: 'nisn',
  jenis_kelamin: 'jenis_kelamin',
  'jenis kelamin': 'jenis_kelamin',
  jk: 'jenis_kelamin',
  'l/p': 'jenis_kelamin',
  gender: 'jenis_kelamin',
  schoolid: 'schoolid',
  school_id: 'schoolid',
  id_sekolah: 'schoolid',
  npsn: 'npsn',
  npsn_sekolah: 'npsn',
};

export const INVALID_CSV_HEADER_MESSAGE =
  'Header CSV tidak dikenali, pakai: nisn,nama,kelas,jenis_kelamin (atau langsung data tanpa header)';
export const NOT_LOGGED_IN_BK_MESSAGE = 'Silakan login dulu sebagai BK';

/**
 * Cek sesi login BK menggunakan state/sesi lokal aplikasi (bukan auth.currentUser Firebase Auth),
 * sehingga tetap berfungsi meski login memakai sesi lokal / username-password Firestore.
 */
export function hasActiveBkSession(
  counselorOverride?: Partial<Counselor> | null,
  schoolIdOverride?: string
): boolean {
  if (
    counselorOverride &&
    (counselorOverride.id || counselorOverride.uid || counselorOverride.schoolId || counselorOverride.name)
  ) {
    return true;
  }

  const profile = getCurrentAuthCounselorProfile();
  if (profile && (profile.id || profile.uid || profile.schoolId || profile.name)) {
    return true;
  }

  if (typeof sessionStorage !== 'undefined') {
    if (
      sessionStorage.getItem('bk_active_tab_uid') ||
      sessionStorage.getItem('bk_session_logged_in') ||
      sessionStorage.getItem('user')
    ) {
      return true;
    }
  }

  if (typeof localStorage !== 'undefined') {
    if (
      localStorage.getItem('user') ||
      localStorage.getItem('bk_active_counselor') ||
      localStorage.getItem('bk_active_counselor_id') ||
      localStorage.getItem('bk_active_school_id')
    ) {
      return true;
    }
  }

  return Boolean(schoolIdOverride || getActiveSchoolId());
}

function detectDelimiter(line: string): ',' | ';' | '\t' {
  const commaCount = (line.match(/,/g) || []).length;
  const semiCount = (line.match(/;/g) || []).length;
  const tabCount = (line.match(/\t/g) || []).length;
  if (tabCount > commaCount && tabCount >= semiCount) return '\t';
  if (semiCount > commaCount) return ';';
  return ',';
}

export function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Memecah 1 baris CSV:
 * - Jika hasil split utama hanya punya 1 kolom dan berisi koma (mis. dari Excel 1 kolom "0118019827,ALISA RAMADHANI,9A,P"),
 *   split ulang isi kolom itu berdasarkan koma menjadi bagian-bagian terpisah.
 */
function parseRowColumnsWithSingleColFallback(line: string, delimiter: string): string[] {
  const cols = splitCsvLine(line, delimiter);
  while (cols.length > 1 && cols[cols.length - 1] === '') {
    cols.pop();
  }
  if (cols.length === 1 && cols[0].includes(',')) {
    const innerCols = splitCsvLine(cols[0], ',');
    while (innerCols.length > 1 && innerCols[innerCols.length - 1] === '') {
      innerCols.pop();
    }
    return innerCols;
  }
  return cols;
}

function cleanNisnString(raw: unknown): string {
  // Pertahankan leading zero (mis. 0118019827), bersihkan hanya tanda petik tunggal awal Excel jika ada
  return String(raw ?? '')
    .trim()
    .replace(/^'+/, '');
}

export function normalizeStudentGenderValue(rawValue: unknown): 'L' | 'P' | '' {
  const norm = String(rawValue ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  if (!norm) return '';
  if (norm === 'L' || norm === 'LAKI-LAKI' || norm === 'LAKI LAKI' || norm === 'LAKILAKI') {
    return 'L';
  }
  if (norm === 'P' || norm === 'PEREMPUAN') {
    return 'P';
  }
  return '';
}

export function computeStudentInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'S';
  return (
    parts
      .slice(0, 2)
      .map((p) => p[0] || '')
      .join('')
      .toUpperCase() || 'S'
  );
}

function stripUndefinedAndNull<T extends Record<string, any>>(obj: T): Record<string, any> {
  const clean: Record<string, any> = {};
  Object.keys(obj).forEach((key) => {
    const val = obj[key];
    if (val !== undefined && val !== null) {
      clean[key] = val;
    }
  });
  return clean;
}

function isHeaderlessDataLine(firstLine: string, firstCols: string[]): boolean {
  const commaCount = (firstLine.match(/,/g) || []).length;
  const trimmedLine = firstLine.trim().replace(/^["']+/, '');
  const startsWithDigit = /^\d/.test(trimmedLine);

  // Deteksi sesuai spesifikasi: jika baris pertama diawali angka dan ada >= 3 koma, anggap data (bukan header)
  if (startsWithDigit && commaCount >= 3) {
    return true;
  }

  // Juga tangani jika delimiter ; atau tab namun baris pertama diawali angka dan punya >= 3 kolom
  const firstColClean = cleanNisnString(firstCols[0] ?? '');
  if (firstCols.length >= 4 && /^\d+$/.test(firstColClean)) {
    return true;
  }

  return false;
}

/**
 * Validasi & parsing CSV siswa dalam 2 mode:
 * a. Ada header: nisn/nis, nama, kelas, jenis kelamin (case-insensitive, urutan bebas)
 * b. Tanpa header: nisn,nama,kelas,jenis kelamin (termasuk format Excel 1 kolom dipisah koma)
 */
export function parseStudentCsvContent(csvText: string): CsvParseResult {
  const cleanedText = String(csvText || '').replace(/^\uFEFF/, '');
  const rawLines = cleanedText.split(/\r?\n/);

  const nonEmptyLines: { lineNumber: number; text: string }[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (trimmed.length > 0) {
      nonEmptyLines.push({ lineNumber: i + 1, text: trimmed });
    }
  }

  if (nonEmptyLines.length === 0) {
    return {
      ok: false,
      error: INVALID_CSV_HEADER_MESSAGE,
      mode: 'header',
      headers: [],
      rows: [],
    };
  }

  const firstEntry = nonEmptyLines[0];
  const delimiter = detectDelimiter(firstEntry.text);
  const firstCols = parseRowColumnsWithSingleColFallback(firstEntry.text, delimiter);

  // Cek Mode B: Tanpa Header (baris pertama langsung data)
  if (isHeaderlessDataLine(firstEntry.text, firstCols)) {
    const rows: ParsedCsvStudentRow[] = [];
    for (let i = 0; i < nonEmptyLines.length; i++) {
      const entry = nonEmptyLines[i];
      const lineDelim = detectDelimiter(entry.text);
      const cols = parseRowColumnsWithSingleColFallback(entry.text, lineDelim);

      let nisn = '';
      let nama = '';
      let kelas = '';
      let rawJk = '';

      if (cols.length >= 4) {
        nisn = cleanNisnString(cols[0]);
        if (cols.length === 4) {
          nama = String(cols[1] ?? '').trim();
          kelas = String(cols[2] ?? '').trim().toUpperCase();
          rawJk = String(cols[3] ?? '').trim();
        } else {
          // Jika nama mengandung koma sehingga > 4 kolom: col0=nisn, 2 terakhir=kelas & jk, tengah=nama
          rawJk = String(cols[cols.length - 1] ?? '').trim();
          kelas = String(cols[cols.length - 2] ?? '').trim().toUpperCase();
          nama = cols
            .slice(1, cols.length - 2)
            .join(', ')
            .trim();
        }
      } else {
        // Baris tidak lengkap
        nisn = cleanNisnString(cols[0] ?? '');
        nama = String(cols[1] ?? '').trim();
        kelas = String(cols[2] ?? '').trim().toUpperCase();
      }

      const normalizedJk = normalizeStudentGenderValue(rawJk);

      let parseError: string | undefined;
      if (cols.length < 3) {
        parseError = 'Format baris tidak lengkap (harus nisn,nama,kelas,jenis_kelamin)';
      } else if (!nama) {
        parseError = 'Kolom nama kosong';
      } else if (!kelas) {
        parseError = 'Kolom kelas kosong';
      }

      rows.push({
        rowNumber: entry.lineNumber,
        rawLine: entry.text,
        nisn,
        nama,
        kelas,
        jenis_kelamin: normalizedJk,
        gender: normalizedJk,
        parseError,
      });
    }

    return {
      ok: true,
      mode: 'headerless',
      headers: ['nisn', 'nama', 'kelas', 'jenis_kelamin'],
      rows,
    };
  }

  // Mode A: Ada Header
  const rawHeaders = firstCols.map((h) => h.trim().toLowerCase());
  if (rawHeaders.length === 0) {
    return {
      ok: false,
      error: INVALID_CSV_HEADER_MESSAGE,
      mode: 'header',
      headers: [],
      rows: [],
    };
  }

  const canonicalIndexMap: Partial<Record<CanonicalHeaderKey, number>> = {};
  for (let idx = 0; idx < rawHeaders.length; idx++) {
    const rawH = rawHeaders[idx];
    const canonical = HEADER_ALIAS_MAP[rawH];
    if (!canonical || canonicalIndexMap[canonical] !== undefined) {
      return {
        ok: false,
        error: INVALID_CSV_HEADER_MESSAGE,
        mode: 'header',
        headers: rawHeaders,
        rows: [],
      };
    }
    canonicalIndexMap[canonical] = idx;
  }

  if (canonicalIndexMap.nama === undefined || canonicalIndexMap.kelas === undefined) {
    return {
      ok: false,
      error: INVALID_CSV_HEADER_MESSAGE,
      mode: 'header',
      headers: rawHeaders,
      rows: [],
    };
  }

  const namaIdx = canonicalIndexMap.nama;
  const kelasIdx = canonicalIndexMap.kelas;
  const nisnIdx = canonicalIndexMap.nisn;
  const jkIdx = canonicalIndexMap.jenis_kelamin;
  const schoolIdIdx = canonicalIndexMap.schoolid;
  const npsnIdx = canonicalIndexMap.npsn;

  const rows: ParsedCsvStudentRow[] = [];
  for (let i = 1; i < nonEmptyLines.length; i++) {
    const entry = nonEmptyLines[i];
    const cols = parseRowColumnsWithSingleColFallback(entry.text, delimiter);
    const nama = String(cols[namaIdx] ?? '').trim();
    const kelas = String(cols[kelasIdx] ?? '').trim().toUpperCase();
    const nisn = nisnIdx !== undefined ? cleanNisnString(cols[nisnIdx]) : '';
    const rawJk = jkIdx !== undefined ? cols[jkIdx] ?? '' : '';
    const normalizedJk = normalizeStudentGenderValue(rawJk);
    const rowSchoolId = schoolIdIdx !== undefined ? String(cols[schoolIdIdx] ?? '').trim() : '';
    const rowNpsn = npsnIdx !== undefined ? cleanNisnString(cols[npsnIdx]) : '';

    let parseError: string | undefined;
    if (!nama) {
      parseError = 'Kolom nama kosong';
    } else if (!kelas) {
      parseError = 'Kolom kelas kosong';
    }

    rows.push({
      rowNumber: entry.lineNumber,
      rawLine: entry.text,
      nisn,
      nama,
      kelas,
      jenis_kelamin: normalizedJk,
      gender: normalizedJk,
      ...(rowSchoolId ? { schoolId: rowSchoolId } : {}),
      ...(rowNpsn ? { npsn: rowNpsn } : {}),
      parseError,
    });
  }

  return {
    ok: true,
    mode: 'header',
    headers: rawHeaders,
    rows,
  };
}

export async function importParsedStudentRowsToFirestore(params: {
  rows: Array<{
    rowNumber: number;
    rawLine: string;
    nisn?: string;
    nis?: string;
    nama: string;
    kelas: string;
    jenis_kelamin?: unknown;
    gender?: unknown;
    schoolId?: string;
    npsn?: string;
    parseError?: string;
  }>;
  schoolId?: string;
  schoolName?: string;
  activeCounselor?: Partial<Counselor> | null;
  existingStudents?: Student[];
  onProgress?: (processed: number, total: number) => void;
}): Promise<CsvImportResult> {
  if (!hasActiveBkSession(params.activeCounselor, params.schoolId)) {
    return {
      abortedReason: NOT_LOGGED_IN_BK_MESSAGE,
      totalRows: params.rows.length,
      successCount: 0,
      skippedDuplicateCount: 0,
      failCount: 0,
      importedStudents: [],
      skippedRows: [],
      failedRows: [],
    };
  }

  // Tunggu Anonymous Auth siap (maks 2 detik) sebelum menulis ke Firestore
  const anonAuth = await waitForAnonymousAuth(2000);
  if (!anonAuth.user) {
    const isAnonDisabled =
      anonAuth.errorCode === 'auth/operation-not-allowed' ||
      anonAuth.errorCode === 'auth/admin-restricted-operation';
    return {
      abortedReason: isAnonDisabled
        ? 'Anonymous Auth belum diaktifkan di Firebase Console (Authentication > Sign-in method > Anonymous > Enable).'
        : `Anonymous Auth Firebase belum siap (${anonAuth.errorMessage || 'coba muat ulang halaman'}).`,
      totalRows: params.rows.length,
      successCount: 0,
      skippedDuplicateCount: 0,
      failCount: 0,
      importedStudents: [],
      skippedRows: [],
      failedRows: [],
    };
  }

  const activeSchoolId = sanitizeSchoolId(
    params.schoolId ||
      params.activeCounselor?.schoolId ||
      getCurrentUserSchoolIdSync() ||
      getActiveSchoolId()
  );
  if (!activeSchoolId) {
    return {
      abortedReason: 'Sekolah aktif belum diatur.',
      totalRows: params.rows.length,
      successCount: 0,
      skippedDuplicateCount: 0,
      failCount: 0,
      importedStudents: [],
      skippedRows: [],
      failedRows: [],
    };
  }

  const activeSchoolName = String(
    params.schoolName ||
      params.activeCounselor?.schoolName ||
      getSchoolConfig(activeSchoolId).schoolName ||
      'Sekolah'
  ).trim();
  const activeNpsn = String(
    params.activeCounselor?.schoolNpsn ||
      getSchoolConfig(activeSchoolId).npsn ||
      (activeSchoolId === 'sch_20320262' ? '20320262' : activeSchoolId.replace(/^sch_/, ''))
  ).trim();
  const importedByUid = String(
    auth.currentUser?.uid ||
      params.activeCounselor?.uid ||
      params.activeCounselor?.id ||
      'bk_user'
  ).trim();

  const importedStudents: Student[] = [];
  const skippedRows: CsvImportSkippedRow[] = [];
  const failedRows: CsvImportFailedRow[] = [];
  const total = params.rows.length;

  // Bangun himpunan NISN yang sudah terdaftar di sekolah aktif (menjaga awalan 0)
  const existingNisnSet = new Set<string>();
  const registerExistingList = (list: Student[] | undefined) => {
    if (!Array.isArray(list)) return;
    list.forEach((st) => {
      if (!st || st.isDeleted) return;
      const n = cleanNisnString((st as any).nisn || st.nis || '');
      if (n && n !== '-') {
        existingNisnSet.add(n);
      }
    });
  };
  registerExistingList(getCloudCollectionData<Student>('bk_students', activeSchoolId));
  registerExistingList(params.existingStudents);
  const seenNisnInBatch = new Set<string>();

  for (let i = 0; i < total; i++) {
    const row = params.rows[i];
    const cleanNisn = cleanNisnString(row.nisn ?? row.nis ?? '');
    const cleanNama = String(row.nama ?? '').trim();
    const cleanKelas = String(row.kelas ?? '').trim().toUpperCase();
    const rawJkInput =
      row.jenis_kelamin !== undefined && row.jenis_kelamin !== null && String(row.jenis_kelamin).trim() !== ''
        ? row.jenis_kelamin
        : row.gender;
    const normalizedJk = normalizeStudentGenderValue(rawJkInput);
    const cleanRowNpsn = cleanNisnString(row.npsn ?? '');
    const cleanRowSchoolId = String(row.schoolId ?? '').trim();

    try {
      if (row.parseError) {
        throw new Error(row.parseError);
      }
      if (!cleanNama) {
        throw new Error('Nama siswa wajib diisi');
      }
      if (!cleanKelas) {
        throw new Error('Kelas siswa wajib diisi');
      }
      if (cleanRowNpsn && activeNpsn && cleanRowNpsn !== activeNpsn) {
        throw new Error(`Baris ke-${row.rowNumber} NPSN-nya beda`);
      }
      if (cleanRowSchoolId && sanitizeSchoolId(cleanRowSchoolId) !== activeSchoolId) {
        throw new Error(`Baris ke-${row.rowNumber} NPSN-nya beda`);
      }

      // Lewati otomatis jika NISN sudah terdaftar di sekolah atau duplikat dalam file
      if (cleanNisn && cleanNisn !== '-') {
        if (existingNisnSet.has(cleanNisn)) {
          skippedRows.push({
            rowNumber: row.rowNumber,
            nisn: cleanNisn,
            nama: cleanNama,
            kelas: cleanKelas,
            reason: 'NISN sudah ada di daftar siswa',
          });
          params.onProgress?.(i + 1, total);
          continue;
        }
        if (seenNisnInBatch.has(cleanNisn)) {
          skippedRows.push({
            rowNumber: row.rowNumber,
            nisn: cleanNisn,
            nama: cleanNama,
            kelas: cleanKelas,
            reason: 'NISN duplikat di dalam file',
          });
          params.onProgress?.(i + 1, total);
          continue;
        }
      }

      // Simpan ke `students`: nisn (string, jaga 0 di depan), nama, kelas (uppercase), jenis_kelamin, gender, dan identitas sekolah aktif
      const firestorePayload = stripUndefinedAndNull({
        nisn: cleanNisn,
        nis: cleanNisn,
        nama: cleanNama,
        name: cleanNama,
        kelas: cleanKelas,
        class: cleanKelas,
        jenis_kelamin: normalizedJk,
        gender: normalizedJk,
        schoolId: activeSchoolId,
        sekolahId: activeSchoolId,
        npsn: activeNpsn,
        schoolNpsn: activeNpsn,
        schoolName: activeSchoolName,
        namaSekolah: activeSchoolName,
        importedBy: importedByUid,
        createdAt: serverTimestamp(),
      });

      const docRef = await addDoc(collection(db, 'students'), firestorePayload);

      const initials = computeStudentInitials(cleanNama);
      const createdStudent: Student = {
        id: docRef.id,
        nis: cleanNisn,
        nisn: cleanNisn,
        name: cleanNama,
        nama: cleanNama,
        class: cleanKelas,
        kelas: cleanKelas,
        gender: normalizedJk,
        jenis_kelamin: normalizedJk,
        violationPoints: 0,
        bkServicesCount: 0,
        initials,
        schoolId: activeSchoolId,
        sekolahId: activeSchoolId,
        npsn: activeNpsn,
        schoolNpsn: activeNpsn,
        schoolName: activeSchoolName,
        namaSekolah: activeSchoolName,
        isDeleted: false,
      };
      importedStudents.push(createdStudent);
      if (cleanNisn && cleanNisn !== '-') {
        seenNisnInBatch.add(cleanNisn);
        existingNisnSet.add(cleanNisn);
      }
    } catch (err: any) {
      const code = err?.code ? `[${err.code}] ` : '';
      const errMsg = `${code}${err?.message || String(err)}`;
      console.error(`[Import CSV Siswa] Baris ${row.rowNumber} gagal (${cleanNama || '-'}):`, err);
      failedRows.push({
        rowNumber: row.rowNumber,
        nisn: cleanNisn || '-',
        nama: cleanNama || '-',
        kelas: cleanKelas || '-',
        jenis_kelamin: normalizedJk || '-',
        rawLine: row.rawLine,
        error: errMsg,
      });
    }

    params.onProgress?.(i + 1, total);
  }

  if (importedStudents.length > 0) {
    const existing = getCloudCollectionData<Student>('bk_students', activeSchoolId);
    const existingIds = new Set(existing.map((s) => s.id));
    const merged = [
      ...importedStudents.filter((s) => !existingIds.has(s.id)),
      ...existing,
    ];
    setCloudCollectionData('bk_students', merged, activeSchoolId);
    broadcastRealtimeChange({
      type: 'sync',
      key: 'bk_students',
      data: merged,
      schoolId: activeSchoolId,
    });
    await touchSchoolMeta(activeSchoolId, params.activeCounselor?.name || 'Import CSV');
    await fetchServerStudentCountForSchool(activeSchoolId);
  }

  return {
    schoolId: activeSchoolId,
    totalRows: total,
    successCount: importedStudents.length,
    skippedDuplicateCount: skippedRows.length,
    failCount: failedRows.length,
    importedStudents,
    skippedRows,
    failedRows,
  };
}

export function downloadStudentCsvTemplate(): void {
  const sample = [
    'nisn,nama,kelas,jenis_kelamin',
    '0118019827,ALISA RAMADHANI,9A,P',
    '0116224309,ALVIS HYLMI SETIYAWAN,9A,L',
  ].join('\n');
  const blob = new Blob(['\uFEFF' + sample], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'template_import_siswa.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
