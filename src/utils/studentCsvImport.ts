import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { Student } from '../types';
import {
  getCloudCollectionData,
  setCloudCollectionData,
  broadcastRealtimeChange,
  getCurrentUserSchoolIdSync
} from './firestoreSync';
import { getActiveSchoolId, getSchoolConfig, sanitizeSchoolId } from './schoolConfig';

export interface ParsedCsvStudentRow {
  rowNumber: number;
  rawLine: string;
  nama: string;
  kelas: string;
  nis: string;
  jenis_kelamin: 'L' | 'P' | '';
  gender: 'L' | 'P' | '';
  parseError?: string;
}

export interface CsvParseResult {
  ok: boolean;
  error?: string;
  headers: string[];
  rows: ParsedCsvStudentRow[];
}

export interface CsvImportFailedRow {
  rowNumber: number;
  nama: string;
  kelas: string;
  nis: string;
  jenis_kelamin: string;
  rawLine: string;
  error: string;
}

export interface CsvImportResult {
  abortedReason?: string;
  totalRows: number;
  successCount: number;
  failCount: number;
  importedStudents: Student[];
  failedRows: CsvImportFailedRow[];
}

type CanonicalHeaderKey = 'nama' | 'kelas' | 'nis' | 'jenis_kelamin';

const HEADER_ALIAS_MAP: Record<string, CanonicalHeaderKey> = {
  nama: 'nama',
  'nama siswa': 'nama',
  nama_siswa: 'nama',
  kelas: 'kelas',
  nis: 'nis',
  nisn: 'nis',
  jenis_kelamin: 'jenis_kelamin',
  'jenis kelamin': 'jenis_kelamin',
  jk: 'jenis_kelamin',
  'l/p': 'jenis_kelamin',
  gender: 'jenis_kelamin',
};

export const INVALID_CSV_HEADER_MESSAGE =
  'Header CSV tidak dikenali, pakai: nama,kelas,nis,jenis_kelamin';
export const NOT_LOGGED_IN_BK_MESSAGE = 'Silakan login dulu sebagai BK';

function detectDelimiter(headerLine: string): ',' | ';' | '\t' {
  const commaCount = (headerLine.match(/,/g) || []).length;
  const semiCount = (headerLine.match(/;/g) || []).length;
  const tabCount = (headerLine.match(/\t/g) || []).length;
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

export function normalizeStudentGenderValue(rawValue: unknown): 'L' | 'P' | '' {
  const norm = String(rawValue ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!norm) return '';
  if (norm === 'l' || norm === 'laki-laki' || norm === 'laki laki' || norm === 'lakilaki') {
    return 'L';
  }
  if (norm === 'p' || norm === 'perempuan') {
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

function stripUndefined<T extends Record<string, any>>(obj: T): Record<string, any> {
  const clean: Record<string, any> = {};
  Object.keys(obj).forEach((key) => {
    const val = obj[key];
    if (val !== undefined) {
      clean[key] = val;
    }
  });
  return clean;
}

/**
 * Validasi header & parsing CSV siswa.
 * Header yang diterima (case-insensitive, trim spasi):
 * - nama / Nama Siswa / NAMA
 * - kelas / Kelas
 * - nis / NIS / NISN
 * - jenis_kelamin / Jenis Kelamin / JK / L/P / Gender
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
      headers: [],
      rows: [],
    };
  }

  const headerEntry = nonEmptyLines[0];
  const delimiter = detectDelimiter(headerEntry.text);
  const rawHeaders = splitCsvLine(headerEntry.text, delimiter).map((h) => h.trim().toLowerCase());

  while (rawHeaders.length > 0 && rawHeaders[rawHeaders.length - 1] === '') {
    rawHeaders.pop();
  }

  if (rawHeaders.length === 0) {
    return {
      ok: false,
      error: INVALID_CSV_HEADER_MESSAGE,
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
      headers: rawHeaders,
      rows: [],
    };
  }

  const namaIdx = canonicalIndexMap.nama;
  const kelasIdx = canonicalIndexMap.kelas;
  const nisIdx = canonicalIndexMap.nis;
  const jkIdx = canonicalIndexMap.jenis_kelamin;

  const rows: ParsedCsvStudentRow[] = [];
  for (let i = 1; i < nonEmptyLines.length; i++) {
    const entry = nonEmptyLines[i];
    const cols = splitCsvLine(entry.text, delimiter);
    const nama = (cols[namaIdx] ?? '').trim();
    const kelas = (cols[kelasIdx] ?? '').trim().toUpperCase();
    const nis = nisIdx !== undefined ? String(cols[nisIdx] ?? '').trim() : '';
    const rawJk = jkIdx !== undefined ? cols[jkIdx] ?? '' : '';
    const normalizedJk = normalizeStudentGenderValue(rawJk);

    let parseError: string | undefined;
    if (!nama) {
      parseError = 'Kolom nama kosong';
    } else if (!kelas) {
      parseError = 'Kolom kelas kosong';
    }

    rows.push({
      rowNumber: entry.lineNumber,
      rawLine: entry.text,
      nama,
      kelas,
      nis,
      jenis_kelamin: normalizedJk,
      gender: normalizedJk,
      parseError,
    });
  }

  return {
    ok: true,
    headers: rawHeaders,
    rows,
  };
}

export async function importParsedStudentRowsToFirestore(params: {
  rows: Array<{
    rowNumber: number;
    rawLine: string;
    nama: string;
    kelas: string;
    nis: string;
    jenis_kelamin?: unknown;
    gender?: unknown;
    parseError?: string;
  }>;
  schoolId?: string;
  schoolName?: string;
  onProgress?: (processed: number, total: number) => void;
}): Promise<CsvImportResult> {
  if (!auth.currentUser) {
    return {
      abortedReason: NOT_LOGGED_IN_BK_MESSAGE,
      totalRows: params.rows.length,
      successCount: 0,
      failCount: 0,
      importedStudents: [],
      failedRows: [],
    };
  }

  const activeSchoolId = sanitizeSchoolId(
    params.schoolId || getCurrentUserSchoolIdSync() || getActiveSchoolId()
  );
  if (!activeSchoolId) {
    return {
      abortedReason: 'Sekolah aktif belum diatur.',
      totalRows: params.rows.length,
      successCount: 0,
      failCount: 0,
      importedStudents: [],
      failedRows: [],
    };
  }

  const activeSchoolName = String(
    params.schoolName || getSchoolConfig(activeSchoolId).schoolName || 'Sekolah'
  ).trim();

  const importedStudents: Student[] = [];
  const failedRows: CsvImportFailedRow[] = [];
  const total = params.rows.length;

  for (let i = 0; i < total; i++) {
    const row = params.rows[i];
    const cleanNama = String(row.nama ?? '').trim();
    const cleanKelas = String(row.kelas ?? '').trim().toUpperCase();
    const cleanNis = String(row.nis ?? '').trim();
    const rawJkInput =
      row.jenis_kelamin !== undefined && row.jenis_kelamin !== null && String(row.jenis_kelamin).trim() !== ''
        ? row.jenis_kelamin
        : row.gender;
    const normalizedJk = normalizeStudentGenderValue(rawJkInput);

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
      if (!auth.currentUser) {
        throw new Error(NOT_LOGGED_IN_BK_MESSAGE);
      }

      // Kirim hanya field wajib: nama, kelas, nis, jenis_kelamin, gender, schoolId, createdAt (tanpa undefined)
      const firestorePayload = stripUndefined({
        nama: cleanNama,
        kelas: cleanKelas,
        nis: cleanNis,
        jenis_kelamin: normalizedJk,
        gender: normalizedJk,
        schoolId: activeSchoolId,
        createdAt: serverTimestamp(),
      });

      const docRef = await addDoc(collection(db, 'students'), firestorePayload);

      const initials = computeStudentInitials(cleanNama);
      const createdStudent: Student = {
        id: docRef.id,
        nis: cleanNis,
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
        schoolName: activeSchoolName,
        isDeleted: false,
      };
      importedStudents.push(createdStudent);
    } catch (err: any) {
      const code = err?.code ? `[${err.code}] ` : '';
      const errMsg = `${code}${err?.message || String(err)}`;
      console.error(`[Import CSV Siswa] Baris ${row.rowNumber} gagal (${cleanNama || '-'}):`, err);
      failedRows.push({
        rowNumber: row.rowNumber,
        nama: cleanNama || '-',
        kelas: cleanKelas || '-',
        nis: cleanNis || '-',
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
  }

  return {
    totalRows: total,
    successCount: importedStudents.length,
    failCount: failedRows.length,
    importedStudents,
    failedRows,
  };
}

export function downloadStudentCsvTemplate(): void {
  const sample = [
    'nama,kelas,nis,jenis_kelamin',
    'Ahmad Fauzi,7A,2425001,L',
    'Siti Aisyah,7A,2425002,P',
    'Budi Santoso,8B,2324015,Laki-laki',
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
