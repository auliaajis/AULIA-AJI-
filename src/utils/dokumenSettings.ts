import { Counselor } from '../types';
import { getActiveSchoolId, getSchoolConfig } from './schoolConfig';

export interface DokumenSchoolSettings {
  paperSize: 'A4' | 'F4';
  orientation: 'portrait' | 'landscape';
  margin: 'compact' | 'standard' | 'spacious';
  showLetterhead: boolean;
  showLogo: boolean;
  showDoubleLine: boolean;
  showDocumentNumber: boolean;
  customDocNumber: string;
  showExecutiveSummary: boolean;
  showAnalysisEvaluation: boolean;
  showSignatures: boolean;
  titimangsaCity: string;
  titimangsaDate: string;
  headmasterTitle: string;
  headmasterName: string;
  headmasterNip: string;
  counselorTitle: string;
  counselorName: string;
  counselorNip: string;
}

const STORAGE_PREFIX = 'elingbk_dokumen_settings_v1_';

function formatIndoToday(): string {
  const now = new Date();
  return now.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function getStorageKey(schoolId?: string): string {
  const sid = (schoolId || getActiveSchoolId() || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${STORAGE_PREFIX}${sid}`;
}

export function getDefaultDokumenSettings(
  schoolId?: string,
  counselor?: Partial<Counselor> | null
): DokumenSchoolSettings {
  const sc = getSchoolConfig(schoolId);
  const year = new Date().getFullYear();
  const cityGuess = sc.schoolAddress?.toLowerCase().includes('susukan')
    ? 'Susukan'
    : sc.schoolAddress?.split(',').slice(-1)[0]?.trim() || 'Kota';
  const rawHeadNip = (sc.principalNip || '').trim();
  const headNip =
    rawHeadNip && rawHeadNip !== '-'
      ? rawHeadNip.startsWith('NIP')
        ? rawHeadNip
        : `NIP. ${rawHeadNip}`
      : '-';
  const rawCounselorNip = (counselor?.nip || '').trim();
  const counselorNip =
    rawCounselorNip && rawCounselorNip !== '-'
      ? rawCounselorNip.startsWith('NIP')
        ? rawCounselorNip
        : `NIP. ${rawCounselorNip}`
      : '-';

  return {
    paperSize: 'A4',
    orientation: 'portrait',
    margin: 'standard',
    showLetterhead: true,
    showLogo: true,
    showDoubleLine: true,
    showDocumentNumber: true,
    customDocNumber: `421.3/BK/${year}`,
    showExecutiveSummary: true,
    showAnalysisEvaluation: true,
    showSignatures: true,
    titimangsaCity: cityGuess,
    titimangsaDate: formatIndoToday(),
    headmasterTitle: 'Mengetahui,\nKepala Sekolah',
    headmasterName: sc.principalName || 'Kepala Sekolah',
    headmasterNip: headNip,
    counselorTitle: 'Guru Pembimbing BK',
    counselorName: counselor?.name || 'Guru BK',
    counselorNip,
  };
}

export function loadDokumenSchoolSettings(
  schoolId?: string,
  counselor?: Partial<Counselor> | null
): DokumenSchoolSettings {
  const defaults = getDefaultDokumenSettings(schoolId, counselor);
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(getStorageKey(schoolId));
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<DokumenSchoolSettings>;
    return {
      ...defaults,
      ...parsed,
      titimangsaDate: parsed.titimangsaDate || defaults.titimangsaDate,
    };
  } catch {
    return defaults;
  }
}

export function saveDokumenSchoolSettings(
  settings: DokumenSchoolSettings,
  schoolId?: string
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(schoolId), JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function getPdfFormatDimensions(
  paperSize: 'A4' | 'F4',
  orientation: 'portrait' | 'landscape'
): { format: 'a4' | [number, number]; widthMm: number; heightMm: number } {
  if (paperSize === 'F4') {
    return orientation === 'landscape'
      ? { format: [330, 215], widthMm: 330, heightMm: 215 }
      : { format: [215, 330], widthMm: 215, heightMm: 330 };
  }
  return orientation === 'landscape'
    ? { format: 'a4', widthMm: 297, heightMm: 210 }
    : { format: 'a4', widthMm: 210, heightMm: 297 };
}
