import { useState, useEffect, useCallback } from 'react';
import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, waitForAnonymousAuth } from '../firebase';
import { Student } from '../types';
import {
  ClassGridSummary,
  compareClassNames,
  getNormalizedClassKey,
  getStudentGenderCode,
  normalizeCanonicalClassName,
} from './classNormalizer';
import {
  getActiveSchoolId,
  isValidSchoolId,
  sanitizeSchoolId,
  matchesSchoolOrLegacy,
} from './schoolConfig';
import {
  getCloudCollectionData,
  setCloudCollectionData,
  broadcastRealtimeChange,
} from './firestoreSync';

export interface SchoolCustomClass {
  id: string;
  label: string;
  key: string;
  schoolId: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  isDeleted?: boolean;
}

export interface SchoolClassGroups {
  populatedClasses: ClassGridSummary[];
  emptyCustomClasses: ClassGridSummary[];
  allClasses: ClassGridSummary[];
  allLabels: string[];
}

const STORAGE_PREFIX = 'bk_school_custom_classes_';
export const SCHOOL_CLASSES_UPDATED_EVENT = 'bk_school_classes_updated';

const schoolClassesCache = new Map<string, SchoolCustomClass[]>();
const schoolClassesInFlight = new Map<string, Promise<SchoolCustomClass[]>>();

export function clearSchoolClassesMemoryCache(): void {
  schoolClassesCache.clear();
  schoolClassesInFlight.clear();
}

if (typeof window !== 'undefined') {
  window.addEventListener('bk_session_caches_cleared', () => {
    clearSchoolClassesMemoryCache();
  });
}

function resolveTargetSchoolId(schoolId?: string | null): string {
  const sid = sanitizeSchoolId(schoolId || getActiveSchoolId());
  if (sid === 'sch_20320123') return 'sch_20320262';
  return sid;
}

function readLocalCustomClasses(schoolId: string): SchoolCustomClass[] {
  if (typeof localStorage === 'undefined' || !isValidSchoolId(schoolId)) return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${schoolId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return deduplicateCustomClasses(
      parsed.filter((item) => item && item.isDeleted !== true && (!item.schoolId || resolveTargetSchoolId(item.schoolId) === schoolId)),
      schoolId
    );
  } catch {
    return [];
  }
}

function writeLocalCustomClasses(schoolId: string, items: SchoolCustomClass[]): void {
  if (typeof localStorage === 'undefined' || !isValidSchoolId(schoolId)) return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${schoolId}`, JSON.stringify(items));
  } catch {}
}

function deduplicateCustomClasses(items: any[], schoolId: string): SchoolCustomClass[] {
  const byKey = new Map<string, SchoolCustomClass>();
  for (const raw of items || []) {
    if (!raw || raw.isDeleted === true) continue;
    const rawLabel = String(raw.label || raw.classCode || raw.name || raw.class || '').trim();
    const label = normalizeCanonicalClassName(rawLabel);
    const key = getNormalizedClassKey(label);
    if (!label || !key) continue;
    if (!byKey.has(key)) {
      byKey.set(key, {
        id: String(raw.id || key).trim() || key,
        label,
        key,
        schoolId,
        createdBy: raw.createdBy ? String(raw.createdBy) : undefined,
        createdAt: raw.createdAt ? String(raw.createdAt) : undefined,
        updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
        isDeleted: false,
      });
    }
  }
  return Array.from(byKey.values()).sort((a, b) => compareClassNames(a.label, b.label));
}

function dispatchClassesUpdated(schoolId: string, items: SchoolCustomClass[]): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(SCHOOL_CLASSES_UPDATED_EVENT, {
        detail: { schoolId, items },
      })
    );
  }
}

export function getCachedSchoolCustomClasses(schoolId?: string | null): SchoolCustomClass[] {
  const sid = resolveTargetSchoolId(schoolId);
  if (!isValidSchoolId(sid)) return [];
  if (schoolClassesCache.has(sid)) {
    return schoolClassesCache.get(sid) || [];
  }
  const fromStorage = readLocalCustomClasses(sid);
  schoolClassesCache.set(sid, fromStorage);
  return fromStorage;
}

export async function fetchSchoolCustomClasses(
  schoolId?: string | null,
  forceRefresh = false
): Promise<SchoolCustomClass[]> {
  const sid = resolveTargetSchoolId(schoolId);
  if (!isValidSchoolId(sid)) return [];

  if (!forceRefresh && schoolClassesInFlight.has(sid)) {
    return schoolClassesInFlight.get(sid)!;
  }

  const task = (async () => {
    try {
      await waitForAnonymousAuth();
      const subColRef = collection(db, 'schools', sid, 'classes');
      const snap = await getDocs(subColRef);
      const rawDocs: any[] = [];
      snap.forEach((d) => {
        const data = d.data() as any;
        if (!data || data.isDeleted === true) return;
        rawDocs.push({
          id: d.id,
          ...data,
          schoolId: sid,
        });
      });

      const cleaned = deduplicateCustomClasses(rawDocs, sid);
      schoolClassesCache.set(sid, cleaned);
      writeLocalCustomClasses(sid, cleaned);
      dispatchClassesUpdated(sid, cleaned);
      return cleaned;
    } catch (err) {
      console.warn('[schoolClasses] Gagal memuat daftar kelas sekolah dari Firestore:', err);
      return getCachedSchoolCustomClasses(sid);
    } finally {
      schoolClassesInFlight.delete(sid);
    }
  })();

  schoolClassesInFlight.set(sid, task);
  return task;
}

/**
 * Mengurai input nama kelas tunggal ("7A"), daftar ("7A, 7B, 7C"), atau rentang ("7A-7D").
 * Semua hasil dinormalisasi menjadi format kanonik: "7A", "8B", "9C".
 */
export function parseCustomClassTokens(rawInput: string): string[] {
  const input = String(rawInput || '').trim();
  if (!input) return [];

  const tokens = input
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const out: string[] = [];
  const seen = new Set<string>();

  const pushLabel = (lbl: string) => {
    const clean = normalizeCanonicalClassName(lbl);
    if (!clean) return;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  };

  for (const token of tokens) {
    const rangeMatch = token.match(
      /^(?:kelas\s+|kls\s+)?(\d{1,2})\s*([a-zA-Z])\s*(?:-|s\/d|sd|sampai|\.\.)\s*(?:kelas\s+|kls\s+)?(\d{1,2})?\s*([a-zA-Z])$/i
    );
    if (rangeMatch) {
      const startGrade = rangeMatch[1];
      const startChar = rangeMatch[2].toUpperCase().charCodeAt(0);
      const endGrade = rangeMatch[3] || startGrade;
      const endChar = rangeMatch[4].toUpperCase().charCodeAt(0);

      if (startGrade === endGrade && startChar <= endChar && endChar - startChar <= 25) {
        for (let code = startChar; code <= endChar; code++) {
          pushLabel(`${startGrade}${String.fromCharCode(code)}`);
        }
        continue;
      }
    }

    pushLabel(token);
  }

  return out.sort(compareClassNames);
}

export async function addSchoolCustomClasses(
  schoolId: string,
  rawInput: string,
  actorName?: string
): Promise<{ added: string[]; all: SchoolCustomClass[] }> {
  const sid = resolveTargetSchoolId(schoolId);
  if (!isValidSchoolId(sid)) {
    throw new Error('Identitas sekolah belum valid.');
  }

  const parsedLabels = parseCustomClassTokens(rawInput);
  if (parsedLabels.length === 0) {
    throw new Error('Format kelas tidak valid. Gunakan format seperti 7A, 8B, 9C atau 7A-7D.');
  }

  await waitForAnonymousAuth();
  const current = getCachedSchoolCustomClasses(sid);
  const existingKeys = new Set(current.map((c) => c.key));

  const nowIso = new Date().toISOString();
  const added: string[] = [];
  const nextList = [...current];
  const batch = writeBatch(db);

  for (const label of parsedLabels) {
    const key = getNormalizedClassKey(label);
    if (!key || existingKeys.has(key)) continue;

    const item: SchoolCustomClass = {
      id: key,
      label,
      key,
      schoolId: sid,
      createdBy: actorName || 'Admin Sekolah',
      createdAt: nowIso,
      updatedAt: nowIso,
      isDeleted: false,
    };

    const ref = doc(db, 'schools', sid, 'classes', key);
    batch.set(ref, {
      ...item,
      classCode: label,
      name: label,
    }, { merge: true });

    existingKeys.add(key);
    nextList.push(item);
    added.push(label);
  }

  if (added.length > 0) {
    await batch.commit();
  }

  const sorted = deduplicateCustomClasses(nextList, sid);
  schoolClassesCache.set(sid, sorted);
  writeLocalCustomClasses(sid, sorted);
  dispatchClassesUpdated(sid, sorted);

  return { added, all: sorted };
}

export async function renameSchoolClassAndStudents(
  schoolId: string,
  oldLabelRaw: string,
  newLabelRaw: string,
  actorName?: string
): Promise<{ oldLabel: string; newLabel: string; updatedStudentsCount: number }> {
  const sid = resolveTargetSchoolId(schoolId);
  if (!isValidSchoolId(sid)) {
    throw new Error('Identitas sekolah belum valid.');
  }

  const oldLabel = normalizeCanonicalClassName(oldLabelRaw);
  const oldKey = getNormalizedClassKey(oldLabel);
  const newLabel = normalizeCanonicalClassName(newLabelRaw);
  const newKey = getNormalizedClassKey(newLabel);

  if (!oldLabel || !oldKey || !newLabel || !newKey) {
    throw new Error('Nama kelas lama dan baru wajib valid (misal: 7A, 8B, 9C).');
  }

  if (oldKey === newKey) {
    return { oldLabel, newLabel, updatedStudentsCount: 0 };
  }

  await waitForAnonymousAuth();
  const nowIso = new Date().toISOString();

  // 1. Update custom class docs in schools/{sid}/classes
  const currentCustom = await fetchSchoolCustomClasses(sid, true);
  const oldRef = doc(db, 'schools', sid, 'classes', oldKey);
  const newRef = doc(db, 'schools', sid, 'classes', newKey);

  await setDoc(newRef, {
    id: newKey,
    key: newKey,
    label: newLabel,
    classCode: newLabel,
    name: newLabel,
    schoolId: sid,
    updatedBy: actorName || 'Admin Sekolah',
    updatedAt: nowIso,
    isDeleted: false,
  }, { merge: true });

  const hadOldDoc = currentCustom.some((c) => c.key === oldKey);
  if (hadOldDoc) {
    try {
      await deleteDoc(oldRef);
    } catch {
      await setDoc(oldRef, { isDeleted: true, updatedAt: nowIso }, { merge: true });
    }
  }

  // 2. Update all students of this school whose class matches oldKey
  let updatedStudentsCount = 0;
  const studentRefsToUpdate: Array<{ ref: any }> = [];

  try {
    const subSnap = await getDocs(collection(db, 'schools', sid, 'students'));
    subSnap.forEach((d) => {
      const data = d.data() as any;
      if (!data || data.isDeleted === true) return;
      const clsKey = getNormalizedClassKey(String(data.class || data.kelas || data.className || ''));
      if (clsKey === oldKey) {
        studentRefsToUpdate.push({ ref: d.ref });
      }
    });

    const rootSnap = await getDocs(query(collection(db, 'students'), where('schoolId', '==', sid)));
    rootSnap.forEach((d) => {
      const data = d.data() as any;
      if (!data || data.isDeleted === true) return;
      const clsKey = getNormalizedClassKey(String(data.class || data.kelas || data.className || ''));
      if (clsKey === oldKey) {
        studentRefsToUpdate.push({ ref: d.ref });
      }
    });
  } catch (err) {
    console.warn('[schoolClasses] Gagal memindai siswa saat ubah nama kelas:', err);
  }

  // Commit in chunks of 400
  for (let i = 0; i < studentRefsToUpdate.length; i += 400) {
    const chunk = studentRefsToUpdate.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach(({ ref }) => {
      batch.set(ref, {
        class: newLabel,
        kelas: newLabel,
        className: newLabel,
        updatedAt: nowIso,
      }, { merge: true });
    });
    await batch.commit();
    updatedStudentsCount += chunk.length;
  }

  // 3. Update cached students in memory & localStorage
  const cachedStudents = getCloudCollectionData<Student>('bk_students', sid);
  if (Array.isArray(cachedStudents) && cachedStudents.length > 0) {
    let localUpdated = false;
    const nextStudents = cachedStudents.map((st) => {
      const clsKey = getNormalizedClassKey(String(st.class || (st as any).kelas || ''));
      if (clsKey === oldKey && matchesSchoolOrLegacy(st, sid)) {
        localUpdated = true;
        return { ...st, class: newLabel };
      }
      return st;
    });
    if (localUpdated) {
      setCloudCollectionData('bk_students', nextStudents, sid);
      broadcastRealtimeChange({
        type: 'sync',
        key: 'bk_students',
        data: nextStudents,
        schoolId: sid,
      });
    }
  }

  // 4. Refresh custom classes cache
  await fetchSchoolCustomClasses(sid, true);

  return { oldLabel, newLabel, updatedStudentsCount };
}

export async function deleteEmptySchoolCustomClass(
  schoolId: string,
  classLabelRaw: string,
  studentsList: Student[]
): Promise<SchoolCustomClass[]> {
  const sid = resolveTargetSchoolId(schoolId);
  if (!isValidSchoolId(sid)) {
    throw new Error('Identitas sekolah belum valid.');
  }

  const label = normalizeCanonicalClassName(classLabelRaw);
  const key = getNormalizedClassKey(label);
  if (!label || !key) {
    throw new Error('Nama kelas tidak valid.');
  }

  const activeCount = (studentsList || []).filter((st) => {
    if (!st || (st as any).isDeleted === true) return false;
    if (!matchesSchoolOrLegacy(st, sid)) return false;
    return getNormalizedClassKey(String(st.class || (st as any).kelas || '')) === key;
  }).length;

  if (activeCount > 0) {
    throw new Error(`Kelas ${label} masih memiliki ${activeCount} siswa dan tidak dapat dihapus.`);
  }

  await waitForAnonymousAuth();
  const ref = doc(db, 'schools', sid, 'classes', key);
  try {
    await deleteDoc(ref);
  } catch {
    await setDoc(ref, { isDeleted: true, updatedAt: new Date().toISOString() }, { merge: true });
  }

  const current = getCachedSchoolCustomClasses(sid).filter((c) => c.key !== key);
  schoolClassesCache.set(sid, current);
  writeLocalCustomClasses(sid, current);
  dispatchClassesUpdated(sid, current);
  return current;
}

/**
 * Bangun daftar kelas milik sekolah dari 2 sumber saja:
 * (a) Kelas yang benar-benar ada siswanya di `studentsList` (total > 0)
 * (b) Kelas 0 siswa yang sengaja dibuat admin di Pengaturan Kelas (`customClasses`)
 * Tidak pernah menggunakan template global hardcode 7A-9G.
 */
export function buildSchoolClassGroups(
  studentsList: any[],
  customClasses: SchoolCustomClass[] = [],
  schoolId?: string
): SchoolClassGroups {
  const sid = schoolId ? resolveTargetSchoolId(schoolId) : '';
  const map = new Map<string, ClassGridSummary>();
  const customKeySet = new Set<string>();

  for (const custom of customClasses || []) {
    if (!custom || custom.isDeleted === true) continue;
    const label = normalizeCanonicalClassName(custom.label);
    const key = getNormalizedClassKey(label);
    if (!label || !key) continue;
    customKeySet.add(key);
    if (!map.has(key)) {
      map.set(key, { key, label, total: 0, male: 0, female: 0, unknownGender: 0 });
    }
  }

  for (const st of studentsList || []) {
    if (!st || st.isDeleted === true) continue;
    if (sid && !matchesSchoolOrLegacy(st, sid)) continue;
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

  const allSorted = Array.from(map.values()).sort((a, b) => compareClassNames(a.label, b.label));
  const populatedClasses = allSorted.filter((c) => c.total > 0);
  const emptyCustomClasses = allSorted.filter((c) => c.total === 0 && customKeySet.has(c.key));
  const allClasses = [...populatedClasses, ...emptyCustomClasses].sort((a, b) =>
    compareClassNames(a.label, b.label)
  );

  return {
    populatedClasses,
    emptyCustomClasses,
    allClasses,
    allLabels: allClasses.map((c) => c.label),
  };
}

/**
 * React hook untuk memuat dan menyimak daftar kelas buatan admin (Pengaturan Kelas)
 * per `schoolId`. Reset otomatis saat pindah akun/sekolah.
 */
export function useSchoolCustomClasses(schoolId?: string | null) {
  const resolvedSid = resolveTargetSchoolId(schoolId);
  const [customClasses, setCustomClasses] = useState<SchoolCustomClass[]>(() =>
    getCachedSchoolCustomClasses(resolvedSid)
  );
  const [isLoadingClasses, setIsLoadingClasses] = useState<boolean>(true);

  const refreshClasses = useCallback(
    async (force = true) => {
      if (!isValidSchoolId(resolvedSid)) {
        setCustomClasses([]);
        setIsLoadingClasses(false);
        return;
      }
      setIsLoadingClasses(true);
      try {
        const list = await fetchSchoolCustomClasses(resolvedSid, force);
        setCustomClasses(list);
      } finally {
        setIsLoadingClasses(false);
      }
    },
    [resolvedSid]
  );

  useEffect(() => {
    setCustomClasses(getCachedSchoolCustomClasses(resolvedSid));
    void refreshClasses(true);

    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || resolveTargetSchoolId(detail.schoolId) === resolvedSid) {
        setCustomClasses(
          Array.isArray(detail?.items)
            ? detail.items
            : getCachedSchoolCustomClasses(resolvedSid)
        );
      }
    };

    window.addEventListener(SCHOOL_CLASSES_UPDATED_EVENT, onUpdated);
    return () => {
      window.removeEventListener(SCHOOL_CLASSES_UPDATED_EVENT, onUpdated);
    };
  }, [resolvedSid, refreshClasses]);

  return {
    resolvedSchoolId: resolvedSid,
    customClasses,
    isLoadingClasses,
    refreshClasses,
  };
}
