export interface WaliKelasConfig {
  class: string;
  name: string;
  email: string;
  phone?: string;
}

export const defaultWaliKelasList: WaliKelasConfig[] = [];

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
 * Bangun ringkasan grid kelas HANYA dari data siswa nyata + kelas custom sekolah itu sendiri.
 * Tidak pernah mengisi template hardcode kelas sekolah mana pun.
 */
export function buildClassGridSummaries(
  studentsList: any[],
  customClassLabels: string[] = []
): ClassGridSummary[] {
  const map = new Map<string, ClassGridSummary>();

  for (const rawLabel of customClassLabels || []) {
    const label = normalizeCanonicalClassName(rawLabel);
    const key = getNormalizedClassKey(label);
    if (!key || !label) continue;
    if (!map.has(key)) {
      map.set(key, { key, label, total: 0, male: 0, female: 0, unknownGender: 0 });
    }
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
