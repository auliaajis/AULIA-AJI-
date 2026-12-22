export interface WaliKelasConfig {
  class: string;
  name: string;
  email: string;
  phone?: string;
}

export const defaultWaliKelasList: WaliKelasConfig[] = [
  { class: 'Kelas 7A', name: 'Ibu Nona Marlina, S.Pd.', email: 'wali.kelas.7a@smpn2susukan.sch.id', phone: '081234567801' },
  { class: 'Kelas 7B', name: 'Bapak Budi Santoso, S.Pd.', email: 'wali.kelas.7b@smpn2susukan.sch.id', phone: '081234567802' },
  { class: 'Kelas 7C', name: 'Ibu Citra Lestari, S.Pd.', email: 'wali.kelas.7c@smpn2susukan.sch.id', phone: '081234567803' },
  { class: 'Kelas 7D', name: 'Ibu Dewi Setyowati, S.Pd.', email: 'wali.kelas.7d@smpn2susukan.sch.id', phone: '081234567804' },
  { class: 'Kelas 7E', name: 'Bapak Eko Prasetyo, S.Pd.', email: 'wali.kelas.7e@smpn2susukan.sch.id', phone: '081234567805' },
  { class: 'Kelas 7F', name: 'Ibu Farida Asri, S.Pd.', email: 'wali.kelas.7f@smpn2susukan.sch.id', phone: '081234567806' },
  { class: 'Kelas 8A', name: 'Wali Kelas 8A', email: 'wali.kelas.8a@sekolah.sch.id', phone: '-' },
  { class: 'Kelas 8B', name: 'Bapak Heri Wibowo, S.Pd.', email: 'wali.kelas.8b@smpn2susukan.sch.id', phone: '081234567808' },
  { class: 'Kelas 8C', name: 'Ibu Indah Permata, S.Pd.', email: 'wali.kelas.8c@smpn2susukan.sch.id', phone: '081234567809' },
  { class: 'Kelas 8D', name: 'Ibu Joko Susilo, S.Pd.', email: 'wali.kelas.8d@smpn2susukan.sch.id', phone: '081234567810' },
  { class: 'Kelas 8E', name: 'Bapak Kusuma Wijaya, S.Pd.', email: 'wali.kelas.8e@smpn2susukan.sch.id', phone: '081234567811' },
  { class: 'Kelas 8F', name: 'Ibu Lilis Handayani, S.Pd.', email: 'wali.kelas.8f@smpn2susukan.sch.id', phone: '081234567812' },
  { class: 'Kelas 8G', name: 'Bapak Mujiyono, S.Pd.', email: 'wali.kelas.8g@smpn2susukan.sch.id', phone: '081234567813' },
  { class: 'Kelas 9A', name: 'Ibu Tri Handayani, S.Pd.', email: 'wali.kelas.9a@smpn2susukan.sch.id', phone: '081234567814' },
  { class: 'Kelas 9B', name: 'Bapak Nurdin, S.Pd.', email: 'wali.kelas.9b@smpn2susukan.sch.id', phone: '081234567815' },
  { class: 'Kelas 9C', name: 'Ibu Oki Rahmawati, S.Pd.', email: 'wali.kelas.9c@smpn2susukan.sch.id', phone: '081234567816' },
  { class: 'Kelas 9D', name: 'Bapak Purwanto, S.Pd.', email: 'wali.kelas.9d@smpn2susukan.sch.id', phone: '081234567817' },
  { class: 'Kelas 9E', name: 'Ibu Qori Lestari, S.Pd.', email: 'wali.kelas.9e@smpn2susukan.sch.id', phone: '081234567818' },
  { class: 'Kelas 9F', name: 'Bapak Roni Wijaya, S.Pd.', email: 'wali.kelas.9f@smpn2susukan.sch.id', phone: '081234567819' },
  { class: 'Kelas 9G', name: 'Ibu Siti Aminah, S.Pd.', email: 'wali.kelas.9g@smpn2susukan.sch.id', phone: '081234567820' },
];

export function getNormalizedClassKey(className: string): string {
  if (!className) return '';
  let clean = className.toLowerCase()
    .replace(/kelas/g, '')
    .replace(/[\s\-_]/g, '') // remove spaces, hyphens, underscores
    .trim();
  
  if (clean.startsWith('viii')) {
    clean = clean.replace('viii', '8');
  } else if (clean.startsWith('vii')) {
    clean = clean.replace('vii', '7');
  } else if (clean.startsWith('xii')) {
    clean = clean.replace('xii', '12');
  } else if (clean.startsWith('xi')) {
    clean = clean.replace('xi', '11');
  } else if (clean.startsWith('ix')) {
    clean = clean.replace('ix', '9');
  } else if (clean.startsWith('x')) {
    clean = clean.replace('x', '10');
  }
  
  return clean;
}

export function parseClassRank(className: string): {
  grade: number;
  suffix: string;
  label: string;
  normalizedKey: string;
} {
  const key = getNormalizedClassKey(className);
  if (!key) {
    return { grade: 999, suffix: '', label: '-', normalizedKey: '' };
  }
  const match = key.match(/^(\d+)(.*)$/);
  if (match) {
    const grade = parseInt(match[1], 10);
    const suffix = (match[2] || '').toUpperCase();
    return {
      grade: Number.isNaN(grade) ? 999 : grade,
      suffix,
      label: `${grade}${suffix}`,
      normalizedKey: key,
    };
  }
  const cleanLabel = String(className || '')
    .replace(/^kelas\s+/i, '')
    .replace(/^kls\s+/i, '')
    .trim()
    .toUpperCase();
  return {
    grade: 999,
    suffix: cleanLabel,
    label: cleanLabel || '-',
    normalizedKey: key,
  };
}

export function formatShortClassLabel(className: string): string {
  return parseClassRank(className).label;
}

export function compareClassNames(a: string, b: string): number {
  const ra = parseClassRank(a);
  const rb = parseClassRank(b);
  if (ra.grade !== rb.grade) {
    return ra.grade - rb.grade;
  }
  return ra.suffix.localeCompare(rb.suffix, 'id', { numeric: true, sensitivity: 'base' });
}

export function compareStudentNamesAZ(
  a: { name?: string },
  b: { name?: string }
): number {
  const na = String(a?.name || '').trim();
  const nb = String(b?.name || '').trim();
  return na.localeCompare(nb, 'id', { sensitivity: 'base' });
}

export function compareStudentsByClassAndName(
  a: { class?: string; name?: string },
  b: { class?: string; name?: string }
): number {
  const clsCmp = compareClassNames(a?.class || '', b?.class || '');
  if (clsCmp !== 0) return clsCmp;
  return compareStudentNamesAZ(a, b);
}

/**
 * Daftar kelas kanonik SMP N 2 Susukan (urut 7A -> 9G).
 */
export const CANONICAL_CLASS_LABELS: string[] = [
  '7A', '7B', '7C', '7D', '7E', '7F', '7G',
  '8A', '8B', '8C', '8D', '8E', '8F', '8G',
  '9A', '9B', '9C', '9D', '9E', '9F', '9G',
];

/**
 * Normalisasi nama kelas agar konsisten tanpa duplikat:
 * "7 A" / "Kelas 7A" / "VII-A" / "vii a" -> "7A"
 */
export function normalizeCanonicalClassName(raw?: string | null): string {
  const label = parseClassRank(String(raw || '')).label;
  return label === '-' ? '' : label;
}

export function getStudentGenderCode(student: any): 'L' | 'P' | '' {
  const raw = String(
    student?.gender ?? student?.jenis_kelamin ?? student?.jenisKelamin ?? student?.jk ?? ''
  )
    .trim()
    .toUpperCase();
  if (raw === 'P' || raw.startsWith('PEREMPUAN') || raw === 'W' || raw === 'WANITA' || raw === 'F') return 'P';
  if (raw === 'L' || raw.startsWith('LAKI') || raw === 'PRIA' || raw === 'M') return 'L';
  return '';
}

export interface ClassGridSummary {
  key: string;
  label: string;
  total: number;
  male: number;
  female: number;
  unknownGender: number;
}

/**
 * Bangun ringkasan grid kelas (7A -> 9G + kelas ekstra jika ada di data).
 * Semua kelas 7A..9G selalu muncul walaupun jumlah siswanya 0.
 */
export function buildClassGridSummaries(studentsList: any[]): ClassGridSummary[] {
  const map = new Map<string, ClassGridSummary>();

  for (const label of CANONICAL_CLASS_LABELS) {
    const key = getNormalizedClassKey(label);
    map.set(key, { key, label, total: 0, male: 0, female: 0, unknownGender: 0 });
  }

  for (const st of studentsList || []) {
    if (!st || st.isDeleted === true) continue;
    const rawClass = String(st.class || st.kelas || st.className || st.rombel || '').trim();
    const label = normalizeCanonicalClassName(rawClass);
    const key = getNormalizedClassKey(label);
    if (!key || !label) continue;
    if (/^(10|11|12|X|XI|XII)/i.test(label)) continue;

    if (!map.has(key)) {
      map.set(key, { key, label, total: 0, male: 0, female: 0, unknownGender: 0 });
    }
    const entry = map.get(key)!;
    entry.total += 1;
    const g = getStudentGenderCode(st);
    if (g === 'L') entry.male += 1;
    else if (g === 'P') entry.female += 1;
    else entry.unknownGender += 1;
  }

  return Array.from(map.values()).sort((a, b) => compareClassNames(a.label, b.label));
}
