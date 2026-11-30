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

const ALLOWED_HEADER_KEYS = new Set(['nama', 'kelas', 'nis']);
export const INVALID_CSV_HEADER_MESSAGE = 'Header CSV tidak dikenali, pakai: nama,kelas,nis';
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

export function computeStudentInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'S';
  return parts
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase() || 'S';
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

/**
 * Validasi header & parsing CSV siswa.
 * Header yang diterima: nama / Nama / NAMA, kelas / Kelas, nis / NIS (case-insensitive, trim spasi).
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

  const seenHeaders = new Set<string>();
  for (const h of rawHeaders) {
    if (!ALLOWED_HEADER_KEYS.has(h) || seenHeaders.has(h)) {
      return {
        ok: false,
        error: INVALID_CSV_HEADER_MESSAGE,
        headers: rawHeaders,
        rows: [],
      };
    }
    seenHeaders.add(h);
  }

  if (!seenHeaders.has('nama') || !seenHeaders.has('kelas')) {
    return {
      ok: false,
      error: INVALID_CSV_HEADER_MESSAGE,
      headers: rawHeaders,
      rows: [],
    };
  }

  const namaIdx = rawHeaders.indexOf('nama');
  const kelasIdx = rawHeaders.indexOf('kelas');
  const nisIdx = rawHeaders.indexOf('nis');

  const rows: ParsedCsvStudentRow[] = [];
  for (let i = 1; i < nonEmptyLines.length; i++) {
    const entry = nonEmptyLines[i];
    const cols = splitCsvLine(entry.text, delimiter);
    const nama = (cols[namaIdx] ?? '').trim();
    const kelas = (cols[kelasIdx] ?? '').trim().toUpperCase();
    const nis = nisIdx >= 0 ? (cols[nisIdx] ?? '').trim() : '';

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
    gender?: 'L' | 'P';
    parseError?: string;
  }>;
  schoolId?: string;
  schoolName?: string;
  onProgress?: (processed: number, total: number) => void;
}): Promise<CsvImportResult> {
  // 1. Wajib cek auth.currentUser sebelum memulai import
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
    const cleanNama = String(row.nama || '').trim();
    const cleanKelas = String(row.kelas || '').trim().toUpperCase();
    const cleanNis = String(row.nis || '').trim();
    const cleanGender: 'L' | 'P' = row.gender === 'P' ? 'P' : 'L';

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

      const initials = computeStudentInitials(cleanNama);
      const rawPayload = {
        nama: cleanNama,
        name: cleanNama,
        kelas: cleanKelas,
        class: cleanKelas,
        nis: cleanNis,
        gender: cleanGender,
        initials,
        violationPoints: 0,
        bkServicesCount: 0,
        schoolId: activeSchoolId,
        schoolName: activeSchoolName,
        source: 'csv_import',
        isDeleted: false,
        createdAt: serverTimestamp(),
      };

      const cleanPayload = stripUndefinedAndNull(rawPayload);
      const docRef = await addDoc(collection(db, 'students'), cleanPayload);

      const createdStudent: Student & { nama?: string; kelas?: string } = {
        id: docRef.id,
        nis: cleanNis,
        name: cleanNama,
        nama: cleanNama,
        class: cleanKelas,
        kelas: cleanKelas,
        gender: cleanGender,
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
    'nama,kelas,nis',
    'Ahmad Fauzi,7A,2425001',
    'Siti Aisyah,7A,2425002',
    'Budi Santoso,8B,2324015',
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
