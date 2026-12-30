import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import { auth, db, waitForAnonymousAuth } from '../firebase';
import {
  PRESET_KURIKULUM_MERDEKA_PPKSP,
  ViolationCategory,
  getBehaviorUsageCount,
  getCustomBehaviorsForCategory,
  recordBehaviorUsage,
} from '../utils/violationRulesConfig';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  MapPin,
  Plus,
  Search,
  Send,
  ShieldAlert,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { showToast } from '../utils/toast';
import { getUserDocFromFirestore } from '../utils/firestoreSync';
import { getAssignedRombelList, isClassAllowed } from '../utils/accessControl';
import { compareClassNames, normalizeCanonicalClassName } from '../utils/classNormalizer';
import { fetchSchoolCustomClasses } from '../utils/schoolClasses';
import RombelScopeToggle from './RombelScopeToggle';

export const SCHOOLS_BY_SLUG: Record<string, { id: string; name: string }> = {
  'smpn-2-susukan': { id: 'sch_20320262', name: 'SMP N 2 Susukan' },
  'smpn-1-susukan': { id: 'sch_20320124', name: 'SMP N 1 Susukan' },
};

export function extractSchoolSlugFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname || '';
  const hash = window.location.hash || '';

  const pathMatch = path.match(/^\/(?:catatan|piket)\/([^/?#]+)/i);
  if (pathMatch && pathMatch[1]) {
    return decodeURIComponent(pathMatch[1]).trim().toLowerCase();
  }

  const hashMatch = hash.match(/^#\/(?:catatan|piket)\/([^/?#]+)/i);
  if (hashMatch && hashMatch[1]) {
    return decodeURIComponent(hashMatch[1]).trim().toLowerCase();
  }

  return null;
}

export function getSchoolFromSlug(slug?: string | null): { id: string; name: string } {
  const clean = String(slug || '').trim().toLowerCase();
  if (clean && SCHOOLS_BY_SLUG[clean]) {
    return SCHOOLS_BY_SLUG[clean];
  }
  const compact = clean.replace(/[^a-z0-9]/g, '');
  if (compact === 'smpn1susukan' || compact === 'smpnegeri1susukan' || compact === '20320124') {
    return SCHOOLS_BY_SLUG['smpn-1-susukan'];
  }
  if (compact === 'smpn2susukan' || compact === 'smpnegeri2susukan' || compact === '20320262') {
    return SCHOOLS_BY_SLUG['smpn-2-susukan'];
  }
  return SCHOOLS_BY_SLUG['smpn-2-susukan'];
}

interface PiketTeacherOption {
  id: string;
  name: string;
  role?: string;
}

const GUEST_USES_STORAGE_KEY = 'piket_guest_teacher_uses_v1';

interface GuestTeacherUseEntry {
  name: string;
  count: number;
  schoolId?: string;
}

function readGuestTeacherUses(): Record<string, GuestTeacherUseEntry> {
  try {
    const raw = localStorage.getItem(GUEST_USES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function recordGuestTeacherUse(name: string, schoolId: string): GuestTeacherUseEntry {
  const clean = name.trim();
  const key = `${schoolId}__${clean.toLowerCase()}`;
  const map = readGuestTeacherUses();
  const prev = map[key];
  const next: GuestTeacherUseEntry = {
    name: prev?.name || clean,
    count: (prev?.count || 0) + 1,
    schoolId,
  };
  map[key] = next;
  try {
    localStorage.setItem(GUEST_USES_STORAGE_KEY, JSON.stringify(map));
  } catch {}
  return next;
}

interface PiketStudentSearchItem {
  id: string;
  name: string;
  className: string;
  nisSearch: string;
  avatarUrl?: string;
  initials: string;
  schoolId: string;
  schoolName: string;
  isManual?: boolean;
}

const LOCATION_OPTIONS = [
  'Kelas',
  'Kantin',
  'Lapangan',
  'Koridor',
  'Gerbang',
  'Lainnya',
] as const;

const CATEGORY_SHORT_LABEL_MAP: Record<string, string> = {
  ppksp_perundungan: 'Perundungan',
  ppksp_fisik: 'Kekerasan Fisik',
  ppksp_seksual: 'Kekerasan Seksual',
  ppksp_diskriminasi: 'Diskriminasi',
  disiplin_positif_kelas: 'Kedisiplinan',
  integritas_karakter: 'Integritas Akademik',
};

const CATEGORY_STYLE_MAP: Record<string, { border: string; activeBg: string; badge: string }> = {
  ppksp_perundungan: {
    border: 'border-rose-200 hover:border-rose-400',
    activeBg: 'bg-rose-600 text-white border-rose-600 shadow-xs',
    badge: 'bg-rose-50 text-rose-700',
  },
  ppksp_fisik: {
    border: 'border-red-200 hover:border-red-400',
    activeBg: 'bg-red-600 text-white border-red-600 shadow-xs',
    badge: 'bg-red-50 text-red-700',
  },
  ppksp_seksual: {
    border: 'border-[#141418]/20 hover:border-[#2D6BFF]/45',
    activeBg: 'bg-[#2D6BFF] text-white border-[#141418] shadow-xs',
    badge: 'bg-[#EEF3FF] text-[#143B9E]',
  },
  ppksp_diskriminasi: {
    border: 'border-amber-200 hover:border-amber-400',
    activeBg: 'bg-amber-600 text-white border-amber-600 shadow-xs',
    badge: 'bg-amber-50 text-amber-800',
  },
  disiplin_positif_kelas: {
    border: 'border-emerald-200 hover:border-emerald-400',
    activeBg: 'bg-[#00685f] text-white border-[#00685f] shadow-xs',
    badge: 'bg-[#e6f4f1] text-[#00685f]',
  },
  integritas_karakter: {
    border: 'border-sky-200 hover:border-sky-400',
    activeBg: 'bg-sky-600 text-white border-sky-600 shadow-xs',
    badge: 'bg-sky-50 text-sky-700',
  },
};

function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function getCurrentTimeHHMM(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getTodayISODate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatIndonesianFullDate(date: Date = new Date()): string {
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format foto tidak valid'));
      img.onload = () => {
        const maxDim = 900;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak tersedia'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.72);
        resolve(compressed);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export default function PiketPage({ schoolSlug: schoolSlugProp }: { schoolSlug?: string | null }) {
  const [routeSlug, setRouteSlug] = useState<string | null>(() =>
    schoolSlugProp ?? extractSchoolSlugFromLocation()
  );

  useEffect(() => {
    if (schoolSlugProp !== undefined) {
      setRouteSlug(schoolSlugProp);
    }
  }, [schoolSlugProp]);

  useEffect(() => {
    const handleRouteChange = () => {
      setRouteSlug(schoolSlugProp ?? extractSchoolSlugFromLocation());
    };
    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);
    return () => {
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
    };
  }, [schoolSlugProp]);

  const school = useMemo(() => getSchoolFromSlug(routeSlug), [routeSlug]);

  // Daftar guru pencatat dari koleksi `teachers` (difilter per sekolah aktif)
  const [teachers, setTeachers] = useState<PiketTeacherOption[]>([]);
  const [teachersLoading, setTeachersLoading] = useState(true);
  const [teachersError, setTeachersError] = useState<string | null>(null);
  const [teachersRetryKey, setTeachersRetryKey] = useState(0);
  const [selectedTeacherName, setSelectedTeacherName] = useState('');
  const [teacherDropdownOpen, setTeacherDropdownOpen] = useState(false);
  const [teacherSearchQuery, setTeacherSearchQuery] = useState('');
  const [useCustomTeacher, setUseCustomTeacher] = useState(false);
  const [customTeacherName, setCustomTeacherName] = useState('');
  const [guestUsesVersion, setGuestUsesVersion] = useState(0);

  // Direktori pencarian siswa (disimpan di memori hanya untuk pencarian >= 2 karakter, tidak pernah ditampilkan utuh)
  const [searchableStudents, setSearchableStudents] = useState<PiketStudentSearchItem[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(true);
  const [studentsError, setStudentsError] = useState(false);
  const [studentsRetryKey, setStudentsRetryKey] = useState(0);
  const [studentQuery, setStudentQuery] = useState('');
  const [selectedStudents, setSelectedStudents] = useState<PiketStudentSearchItem[]>([]);
  const [showManualStudentForm, setShowManualStudentForm] = useState(false);
  const [manualStudentName, setManualStudentName] = useState('');
  const [manualStudentClass, setManualStudentClass] = useState<string>('');
  const [schoolCustomClasses, setSchoolCustomClasses] = useState<string[]>([]);
  const [assignedRombels, setAssignedRombels] = useState<string[]>([]);
  const [isGuruBkSession, setIsGuruBkSession] = useState<boolean>(false);
  const [showAllSchoolStudents, setShowAllSchoolStudents] = useState<boolean>(true);

  // Form 2 Tingkat (6 Kategori PPKSP & Perilaku Spesifik)
  const categories: ViolationCategory[] = PRESET_KURIKULUM_MERDEKA_PPKSP;
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [selectedBehaviors, setSelectedBehaviors] = useState<string[]>([]);
  const [behaviorSearchQuery, setBehaviorSearchQuery] = useState<string>('');
  const [showCustomBehaviorInput, setShowCustomBehaviorInput] = useState<boolean>(false);
  const [customBehaviorInput, setCustomBehaviorInput] = useState<string>('');
  const [sessionCustomBehaviors, setSessionCustomBehaviors] = useState<Record<string, string[]>>({});
  const [behaviorUsageVersion, setBehaviorUsageVersion] = useState<number>(0);
  const [urgentSexualConfirmed, setUrgentSexualConfirmed] = useState(false);

  // Lokasi, waktu otomatis, catatan, foto (tertutup default)
  const [locationChoice, setLocationChoice] = useState<string>('Kelas');
  const [customLocation, setCustomLocation] = useState<string>('');
  const [currentTime, setCurrentTime] = useState<string>(() => getCurrentTimeHHMM());
  const [notes, setNotes] = useState('');
  const [isPhotoOpen, setIsPhotoOpen] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState<string>('');
  const [photoName, setPhotoName] = useState<string>('');
  const [photoCompressing, setPhotoCompressing] = useState(false);

  // Status submit & sukses
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedSummary, setSubmittedSummary] = useState<{
    reporterName: string;
    studentNames: string[];
    categoryLabel: string;
  } | null>(null);

  const todayDisplay = useMemo(() => formatIndonesianFullDate(new Date()), []);

  // Update waktu otomatis setiap 30 detik agar selalu jam sekarang
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(getCurrentTimeHHMM());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // Reset pilihan guru/siswa dan muat kelas milik sekolah aktif
  useEffect(() => {
    setSelectedTeacherName('');
    setTeacherSearchQuery('');
    setSelectedStudents([]);
    setStudentQuery('');
    setManualStudentClass('');
    let active = true;
    fetchSchoolCustomClasses(school.id)
      .then((list) => {
        if (active) setSchoolCustomClasses(list.map((c) => c.label));
      })
      .catch(() => {
        if (active) setSchoolCustomClasses([]);
      });
    return () => {
      active = false;
    };
  }, [school.id]);

  // Ambil daftar guru pencatat secara real-time dari Firestore koleksi `teachers` (difilter per sekolah)
  useEffect(() => {
    let active = true;
    let settled = false;
    setTeachersLoading(true);
    setTeachersError(null);

    const timeoutId = setTimeout(() => {
      if (!active || settled) return;
      settled = true;
      setTeachersLoading(false);
      setTeachersError('Gagal memuat daftar guru. Cek koneksi / Firestore Rules.');
    }, 5000);

    const teachersCol = collection(db, 'teachers');
    const parseTeachersSnapshot = (snapshot: any) => {
      const list: PiketTeacherOption[] = [];
      const seen = new Set<string>();
      snapshot.forEach((d: any) => {
        const data = d.data() as any;
        if (!data || data.isDeleted === true || data.isActive === false) return;

        // Filter sekolah: dukung schoolId (string) dan schoolIds (array string).
        // Jika dokumen lama tidak punya schoolId maupun schoolIds, tetap tampilkan (fallback).
        const docSchoolId = typeof data.schoolId === 'string' ? data.schoolId.trim() : '';
        const docSchoolIds = Array.isArray(data.schoolIds)
          ? data.schoolIds.map((id: any) => String(id || '').trim()).filter(Boolean)
          : [];
        const hasSchoolScope = Boolean(docSchoolId) || docSchoolIds.length > 0;
        if (hasSchoolScope) {
          const matchesSchool =
            docSchoolId === school.id || docSchoolIds.includes(school.id);
          if (!matchesSchool) return;
        }

        const rawName = String(
          data.name || data.nama || data.fullName || data.displayName || ''
        ).trim();
        if (!rawName) return;
        const key = rawName.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        list.push({
          id: d.id,
          name: rawName,
          role: String(data.subject || data.mapel || data.role || data.jabatan || data.posisi || '').trim() || undefined,
        });
      });
      list.sort((a, b) => a.name.localeCompare(b.name, 'id'));
      return list;
    };

    waitForAnonymousAuth(2000)
      .catch(() => null)
      .then(() => getDocs(teachersCol))
      .then((snap) => {
        if (!active) return;
        const list = parseTeachersSnapshot(snap);
        settled = true;
        clearTimeout(timeoutId);
        setTeachers(list);
        setTeachersLoading(false);
        setTeachersError(null);
      })
      .catch((err) => {
        if (!active || settled) return;
        settled = true;
        clearTimeout(timeoutId);
        console.warn('[PiketPage] getDocs teachers error:', err?.message || err);
        setTeachersLoading(false);
        setTeachersError('Gagal memuat daftar guru. Cek koneksi / Firestore Rules.');
      });

    return () => {
      active = false;
      clearTimeout(timeoutId);
    };
  }, [teachersRetryKey, school.id]);

  // Muat indeks pencarian minimal dari `students` (hanya id, name, class, avatarUrl, initials; batas waktu 5 detik)
  useEffect(() => {
    let active = true;
    let settled = false;

    const timeoutId = setTimeout(() => {
      if (!active || settled) return;
      settled = true;
      setStudentsLoading(false);
      setStudentsError(true);
    }, 5000);

    const loadSearchDirectory = async () => {
      setStudentsLoading(true);
      setStudentsError(false);
      try {
        const map = new Map<string, PiketStudentSearchItem>();
        const ingestSnapshot = (snap: any) => {
          snap.forEach((d: any) => {
            const data = d.data() as any;
            if (!data || data.isDeleted === true) return;
            const rawName = String(data.name || data.nama || '').trim();
            if (!rawName) return;
            const lowName = rawName.toLowerCase();
            if (lowName.startsWith('siswa demo') || lowName.startsWith('dummy ')) return;
            const className = String(data.class || data.kelas || '-').trim();
            const nisSearch = String(data.nisn || data.nis || '').trim();
            const avatarUrl =
              typeof data.avatarUrl === 'string' && data.avatarUrl.trim()
                ? data.avatarUrl.trim()
                : undefined;
            const schoolId = String(data.schoolId || 'sch_20320262').trim() || 'sch_20320262';
            const schoolName = String(data.schoolName || 'SMP N 2 Susukan').trim() || 'SMP N 2 Susukan';
            map.set(d.id, {
              id: d.id,
              name: rawName,
              className,
              nisSearch,
              avatarUrl,
              initials: String(data.initials || getInitials(rawName)).slice(0, 3),
              schoolId,
              schoolName,
            });
          });
        };

        await waitForAnonymousAuth(2000);
        const rootSnap = await getDocs(collection(db, 'students'));
        ingestSnapshot(rootSnap);

        if (active) {
          settled = true;
          clearTimeout(timeoutId);
          setSearchableStudents(
            Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'id'))
          );
          setStudentsLoading(false);
          setStudentsError(false);
        }
      } catch (err: any) {
        console.warn('[PiketPage] Pencarian siswa cloud belum termuat:', err?.message || err);
        if (active) {
          settled = true;
          clearTimeout(timeoutId);
          setStudentsLoading(false);
          setStudentsError(true);
        }
      }
    };

    void loadSearchDirectory();
    return () => {
      active = false;
      clearTimeout(timeoutId);
    };
  }, [studentsRetryKey]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) || null,
    [categories, selectedCategoryId]
  );

  const isSexualCategory = selectedCategory?.id === 'ppksp_seksual';

  const tingkat2Behaviors = useMemo(() => {
    if (!selectedCategory) return [];
    const customFromStorage = getCustomBehaviorsForCategory(school.id, selectedCategory.id);
    const customFromSession = sessionCustomBehaviors[selectedCategory.id] || [];

    const combined: Array<{
      id: string;
      label: string;
      points: number;
      isCustom: boolean;
      orderIdx: number;
      usageCount: number;
    }> = [];
    const seen = new Set<string>();

    selectedCategory.options.forEach((opt, idx) => {
      const norm = opt.label.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!norm || seen.has(norm)) return;
      seen.add(norm);
      combined.push({
        id: opt.id,
        label: opt.label,
        points: opt.points,
        isCustom: false,
        orderIdx: idx,
        usageCount: getBehaviorUsageCount(school.id, selectedCategory.id, opt.label),
      });
    });

    [...customFromSession, ...customFromStorage].forEach((rawLabel, idx) => {
      const clean = String(rawLabel || '').trim();
      const norm = clean.toLowerCase().replace(/\s+/g, ' ');
      if (!clean || !norm || seen.has(norm)) return;
      seen.add(norm);
      combined.push({
        id: `custom_${selectedCategory.id}_${idx}`,
        label: clean,
        points: isSexualCategory ? 50 : 15,
        isCustom: true,
        orderIdx: 1000 + idx,
        usageCount: getBehaviorUsageCount(school.id, selectedCategory.id, clean),
      });
    });

    combined.sort((a, b) => {
      const aUsed = a.usageCount >= 1 ? 1 : 0;
      const bUsed = b.usageCount >= 1 ? 1 : 0;
      if (aUsed !== bUsed) return bUsed - aUsed;
      if (aUsed === 1 && a.usageCount !== b.usageCount) {
        return b.usageCount - a.usageCount;
      }
      return a.orderIdx - b.orderIdx;
    });

    const q = behaviorSearchQuery.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter((item) => item.label.toLowerCase().includes(q));
  }, [
    selectedCategory,
    school.id,
    sessionCustomBehaviors,
    behaviorSearchQuery,
    behaviorUsageVersion,
    isSexualCategory,
  ]);

  const activeReporterName = useMemo(() => {
    if (useCustomTeacher) return customTeacherName.trim();
    return selectedTeacherName.trim();
  }, [useCustomTeacher, customTeacherName, selectedTeacherName]);

  // Gabungkan daftar guru aktif A-Z + guru tamu yang sudah dipakai >= 3x di sekolah ini
  const dropdownTeachers = useMemo(() => {
    const merged = [...teachers];
    const seen = new Set(teachers.map((t) => t.name.trim().toLowerCase()));
    const guestUses = readGuestTeacherUses();
    Object.entries(guestUses).forEach(([rawKey, entry]) => {
      if (!entry || entry.count < 3 || !entry.name) return;
      const entrySchool = entry.schoolId || 'sch_20320262';
      if (entrySchool !== school.id) return;
      const nameKey = entry.name.trim().toLowerCase();
      if (!seen.has(nameKey)) {
        seen.add(nameKey);
        merged.push({
          id: `guest_${rawKey}`,
          name: entry.name,
          role: 'Guru Tamu',
        });
      }
    });
    return merged.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [teachers, guestUsesVersion, school.id]);

  const filteredDropdownTeachers = useMemo(() => {
    const q = teacherSearchQuery.trim().toLowerCase();
    if (!q) return dropdownTeachers;
    return dropdownTeachers.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.role || '').toLowerCase().includes(q)
    );
  }, [dropdownTeachers, teacherSearchQuery]);

  // Deteksi sesi login Guru BK (link anonim guru piket tetap tampil semua siswa sekolah)
  useEffect(() => {
    let active = true;
    const detectLoggedInGuruBk = async () => {
      let uid = '';
      try {
        const cu = auth.currentUser;
        if (cu && !cu.isAnonymous) {
          uid = cu.uid;
        } else {
          uid = sessionStorage.getItem('bk_active_tab_uid') || '';
        }
      } catch {
        uid = '';
      }
      if (!uid) {
        if (active) {
          setIsGuruBkSession(false);
          setAssignedRombels([]);
        }
        return;
      }
      let storedRole = '';
      try {
        storedRole = localStorage.getItem('sikap_activeRole') || '';
      } catch {}
      if (storedRole === 'admin_sekolah' || storedRole === 'super_admin') {
        if (active) {
          setIsGuruBkSession(false);
          setAssignedRombels([]);
        }
        return;
      }
      try {
        const userDoc = await getUserDocFromFirestore(uid);
        if (!active || !userDoc) return;
        const rawRole = String(userDoc.role || '').toLowerCase();
        const isBkMode = storedRole === 'guru_bk' || (!storedRole && rawRole !== 'admin_sekolah' && rawRole !== 'super_admin');
        const rombels = getAssignedRombelList(userDoc);
        if (isBkMode && rombels.length > 0) {
          setIsGuruBkSession(true);
          setAssignedRombels(rombels);
          setManualStudentClass(rombels[0]);
        } else {
          setIsGuruBkSession(false);
          setAssignedRombels([]);
        }
      } catch {}
    };
    void detectLoggedInGuruBk();
    return () => {
      active = false;
    };
  }, []);

  const isAmpuFilterActive = false;

  const schoolStudentsTotalCount = useMemo(
    () => searchableStudents.filter((s) => s.schoolId === school.id).length,
    [searchableStudents, school.id]
  );

  const availableClassOptions = useMemo(() => {
    const set = new Set<string>();
    const pushCls = (raw: string) => {
      const clean = normalizeCanonicalClassName(raw) || String(raw || '').trim();
      if (clean && clean !== '-') set.add(clean);
    };
    searchableStudents.forEach((s) => {
      if (s.schoolId === school.id) pushCls(s.className);
    });
    schoolCustomClasses.forEach(pushCls);
    assignedRombels.forEach(pushCls);
    return Array.from(set).sort(compareClassNames);
  }, [searchableStudents, school.id, schoolCustomClasses, assignedRombels]);

  useEffect(() => {
    if (!manualStudentClass && availableClassOptions.length > 0) {
      setManualStudentClass(availableClassOptions[0]);
    }
  }, [availableClassOptions, manualStudentClass]);

  const assignedStudentsCount = useMemo(() => {
    if (assignedRombels.length === 0) return schoolStudentsTotalCount;
    return searchableStudents.filter(
      (s) => s.schoolId === school.id && isClassAllowed(s.className, assignedRombels)
    ).length;
  }, [searchableStudents, school.id, assignedRombels, schoolStudentsTotalCount]);

  // Hasil pencarian siswa: HANYA tampil jika query >= 2 karakter, difilter sekolah aktif & rombel ampu jika Guru BK, maksimal 10 hasil
  const filteredStudentResults = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const selectedIds = new Set(selectedStudents.map((s) => s.id));
    return searchableStudents
      .filter((s) => {
        if (s.schoolId !== school.id) return false;
        if (isAmpuFilterActive && !isClassAllowed(s.className, assignedRombels)) return false;
        if (selectedIds.has(s.id)) return false;
        return (
          s.name.toLowerCase().includes(q) ||
          s.nisSearch.toLowerCase().includes(q)
        );
      })
      .slice(0, 10);
  }, [studentQuery, searchableStudents, selectedStudents, school.id, isAmpuFilterActive, assignedRombels]);

  const handleSelectCategory = (catId: string) => {
    if (catId !== selectedCategoryId) {
      setSelectedBehaviors([]);
      setBehaviorSearchQuery('');
      setShowCustomBehaviorInput(false);
      setCustomBehaviorInput('');
    }
    setSelectedCategoryId(catId);
    setUrgentSexualConfirmed(false);
    setSubmitError(null);
  };

  const handleToggleBehavior = (label: string) => {
    setSelectedBehaviors((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
    setSubmitError(null);
  };

  const handleAddCustomBehavior = () => {
    if (!selectedCategory) return;
    const clean = customBehaviorInput.trim();
    if (!clean) {
      showToast('Ketik perilaku spesifik terlebih dahulu.', 'warning');
      return;
    }
    const norm = clean.toLowerCase().replace(/\s+/g, ' ');
    const matchedTemplate = selectedCategory.options.find(
      (o) => o.label.trim().toLowerCase().replace(/\s+/g, ' ') === norm
    );
    const finalLabel = matchedTemplate ? matchedTemplate.label : clean;

    if (!matchedTemplate) {
      setSessionCustomBehaviors((prev) => {
        const current = prev[selectedCategory.id] || [];
        if (current.some((x) => x.trim().toLowerCase().replace(/\s+/g, ' ') === norm)) {
          return prev;
        }
        return {
          ...prev,
          [selectedCategory.id]: [finalLabel, ...current],
        };
      });
    }

    setSelectedBehaviors((prev) =>
      prev.some((x) => x.trim().toLowerCase().replace(/\s+/g, ' ') === norm)
        ? prev
        : [...prev, finalLabel]
    );
    setCustomBehaviorInput('');
    setShowCustomBehaviorInput(false);
    setBehaviorSearchQuery('');
    setSubmitError(null);
  };

  const handleAddStudent = (student: PiketStudentSearchItem) => {
    setSelectedStudents((prev) =>
      prev.some((s) => s.id === student.id) ? prev : [...prev, student]
    );
    setStudentQuery('');
    setSubmitError(null);
  };

  const handleRemoveStudent = (studentId: string) => {
    setSelectedStudents((prev) => prev.filter((s) => s.id !== studentId));
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Pilih file gambar (JPG/PNG).', 'error');
      return;
    }
    setPhotoCompressing(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      if (compressed.length > 480000) {
        showToast('Ukuran foto terlalu besar, silakan pilih foto yang lebih ringan.', 'error');
        return;
      }
      setPhotoDataUrl(compressed);
      setPhotoName(file.name.slice(0, 120));
    } catch (err: any) {
      showToast(err?.message || 'Gagal memproses foto.', 'error');
    } finally {
      setPhotoCompressing(false);
    }
  };

  const submitReport = async (forceUrgentSexual: boolean = false) => {
    setSubmitError(null);

    if (!activeReporterName) {
      setSubmitError('Pilih nama Guru Pencatat yang bertugas terlebih dahulu.');
      showToast('Pilih nama Guru Pencatat yang bertugas.', 'warning');
      return;
    }

    if (!selectedCategory) {
      setSubmitError('Pilih 1 kategori perilaku pada Tingkat 1.');
      showToast('Pilih kategori perilaku terlebih dahulu.', 'warning');
      return;
    }

    const pendingManual =
      showCustomBehaviorInput && customBehaviorInput.trim()
        ? customBehaviorInput.trim()
        : '';
    const mergedSelectedBehaviors = pendingManual
      ? Array.from(new Set([...selectedBehaviors, pendingManual]))
      : selectedBehaviors;

    const behaviorsToSubmit =
      forceUrgentSexual && isSexualCategory && mergedSelectedBehaviors.length === 0
        ? ['Laporan Segera ke BK (PPKSP - Penanganan Khusus)']
        : mergedSelectedBehaviors;

    if (behaviorsToSubmit.length === 0) {
      setSubmitError('Pilih minimal 1 perilaku spesifik pada Tingkat 2.');
      showToast('Pilih minimal 1 perilaku spesifik.', 'warning');
      return;
    }

    if (selectedStudents.length === 0) {
      setSubmitError('Cari dan pilih minimal 1 siswa yang perlu dibina.');
      showToast('Pilih minimal 1 siswa terlebih dahulu.', 'warning');
      return;
    }

    if (isSexualCategory && !forceUrgentSexual && !urgentSexualConfirmed) {
      setUrgentSexualConfirmed(true);
    }

    const finalLocation =
      locationChoice === 'Lainnya' && customLocation.trim()
        ? `Lainnya: ${customLocation.trim()}`
        : locationChoice;

    const reportDate = getTodayISODate();
    const reportTime = getCurrentTimeHHMM();
    setCurrentTime(reportTime);

    const categoryShort =
      CATEGORY_SHORT_LABEL_MAP[selectedCategory.id] || selectedCategory.name;

    const templateNormSet = new Set(
      selectedCategory.options.map((o) => o.label.trim().toLowerCase().replace(/\s+/g, ' '))
    );
    const customBehaviorsUsed = behaviorsToSubmit.filter(
      (lbl) => !templateNormSet.has(lbl.trim().toLowerCase().replace(/\s+/g, ' '))
    );

    // Hitung poin referensi tanpa membebani UI piket
    const pointsSum =
      forceUrgentSexual && isSexualCategory && mergedSelectedBehaviors.length === 0
        ? 100
        : behaviorsToSubmit.reduce((acc, label) => {
            const matched = selectedCategory.options.find((o) => o.label === label);
            return acc + (matched?.points || (isSexualCategory ? 50 : 15));
          }, 0);
    const boundedPoints = Math.min(Math.max(pointsSum, 0), 100);

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const trimmedNotes = notes.trim().slice(0, 1000);

    setIsSubmitting(true);
    try {
      await Promise.all(
        selectedStudents.map((stu, idx) => {
          const rand = Math.random().toString(36).slice(2, 7);
          const docId = `pkt_${nowMs}_${idx}_${rand}`;
          const ticketId = `PKT-${String(nowMs).slice(-6)}-${idx + 1}`;
          const payload: Record<string, any> = {
            id: docId,
            ticketId,
            studentId: stu.isManual ? 'manual' : stu.id,
            studentName: stu.name,
            studentClass: stu.className,
            ...(stu.nisSearch ? { nisn: stu.nisSearch, nis: stu.nisSearch } : {}),
            category: categoryShort,
            specificBehaviors: behaviorsToSubmit,
            reportedBy: activeReporterName,
            date: reportDate,
            time: reportTime,
            location: finalLocation,
            notes: trimmedNotes,
            piketNotes: trimmedNotes,
            reportedVia: 'Link Catatan Kedisiplinan',
            source: 'link_piket',
            reporterRole: 'Guru Pencatat',
            handledBy: 'Belum Ditangani',
            restitutionStatus: 'Baru Dicatat',
            pointsAdded: boundedPoints,
            schoolId: stu.schoolId || school.id,
            schoolName: stu.schoolName || school.name,
            migratedAt: null,
            isDeleted: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          if (photoDataUrl) {
            payload.proofPhotoUrl = photoDataUrl;
            payload.proofPhotoName = photoName || 'foto-catatan.jpg';
          }
          return setDoc(doc(db, 'violations', docId), payload);
        })
      );

      // Jika nama berasal dari guru tamu (+ Nama Lain) dan belum ada di daftar teachers, hitung pemakaian
      const existsInTeachers = teachers.some(
        (t) => t.name.trim().toLowerCase() === activeReporterName.toLowerCase()
      );
      if (!existsInTeachers) {
        const guestEntry = recordGuestTeacherUse(activeReporterName, school.id);
        setGuestUsesVersion((v) => v + 1);
        if (guestEntry.count >= 3 && auth.currentUser) {
          const guestDocId = `tch_guest_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
          setDoc(doc(db, 'teachers', guestDocId), {
            id: guestDocId,
            name: guestEntry.name,
            nip: '',
            subject: 'Guru Pencatat',
            phone: '',
            isActive: true,
            source: 'auto_guest_3x',
            createdAt: nowIso,
            schoolId: school.id,
            schoolName: school.name,
            isDeleted: false,
          }).catch(() => {});
        }
      }

      recordBehaviorUsage(
        school.id,
        selectedCategory.id,
        behaviorsToSubmit,
        customBehaviorsUsed
      );
      if (pendingManual) {
        const pendingNorm = pendingManual.toLowerCase().replace(/\s+/g, ' ');
        if (!templateNormSet.has(pendingNorm)) {
          setSessionCustomBehaviors((prev) => {
            const current = prev[selectedCategory.id] || [];
            if (current.some((x) => x.trim().toLowerCase().replace(/\s+/g, ' ') === pendingNorm)) {
              return prev;
            }
            return { ...prev, [selectedCategory.id]: [pendingManual, ...current] };
          });
        }
        setSelectedBehaviors(mergedSelectedBehaviors);
        setCustomBehaviorInput('');
        setShowCustomBehaviorInput(false);
      }
      setBehaviorUsageVersion((v) => v + 1);

      setSubmittedSummary({
        reporterName: activeReporterName,
        studentNames: selectedStudents.map((s) => `${s.name} (${s.className})`),
        categoryLabel: categoryShort,
      });
      showToast('Laporan berhasil diteruskan ke Guru BK.', 'success');
    } catch (err: any) {
      const msg = err?.message || String(err);
      setSubmitError(`Gagal mengirim laporan ke cloud: ${msg}`);
      showToast('Gagal mengirim laporan. Periksa koneksi internet.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUrgentSexualClick = () => {
    setUrgentSexualConfirmed(true);
    if (activeReporterName && selectedStudents.length > 0) {
      void submitReport(true);
    } else {
      setSubmitError(
        'Mode Laporan Segera aktif. Pastikan Guru Pencatat & Siswa sudah dipilih, lalu klik tombol kirim.'
      );
      showToast('Lengkapi nama Guru Pencatat & Siswa untuk mengirim laporan segera.', 'info');
    }
  };

  const handleCatatLagi = () => {
    setSubmittedSummary(null);
    setSelectedCategoryId('');
    setSelectedBehaviors([]);
    setBehaviorSearchQuery('');
    setShowCustomBehaviorInput(false);
    setCustomBehaviorInput('');
    setUrgentSexualConfirmed(false);
    setSelectedStudents([]);
    setStudentQuery('');
    setLocationChoice('Kelas');
    setCustomLocation('');
    setNotes('');
    setPhotoDataUrl('');
    setPhotoName('');
    setIsPhotoOpen(false);
    setCurrentTime(getCurrentTimeHHMM());
    setSubmitError(null);
  };

  const handleCatatSiswaLain = () => {
    setSubmittedSummary(null);
    setSelectedStudents([]);
    setStudentQuery('');
    setCurrentTime(getCurrentTimeHHMM());
    setSubmitError(null);
  };

  return (
    <div className="min-h-screen liquid-canvas-bg text-[#0b1c30] py-5 px-3.5 sm:px-6 md:py-8">
      <div className="max-w-5xl mx-auto space-y-4">
        {/* Header Publik Catatan Kedisiplinan */}
        <header className="bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-3xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#e6f4f1]/85 backdrop-blur-sm text-[#00685f] border border-[#00685f]/20 text-[11px] font-extrabold uppercase tracking-wider">
                Formulir Catatan Kedisiplinan
              </span>
              <h1 className="text-xl sm:text-2xl font-black text-[#0b1c30] tracking-tight">
                Catatan Kedisiplinan - {school.name}
              </h1>
              <p className="text-xs sm:text-sm font-semibold text-[#3d4947]">
                {todayDisplay}
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/65 backdrop-blur-sm border border-white/75 text-xs font-extrabold text-[#00685f]">
              <Clock className="w-3.5 h-3.5" />
              <span>{currentTime} WIB</span>
            </div>
          </div>
        </header>

        {/* Layar Sukses Setelah Kirim */}
        {submittedSummary ? (
          <section className="bg-white border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418] border-emerald-200/70 rounded-3xl p-6 sm:p-8 text-center space-y-5">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50/85 backdrop-blur-sm border border-emerald-200/80 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>

            <div className="space-y-2">
              <h2 className="text-lg sm:text-xl font-black text-[#0b1c30]">
                Terima kasih {submittedSummary.reporterName}, laporan sudah diteruskan ke Guru BK.
              </h2>
              <p className="text-xs sm:text-sm text-[#3d4947]">
                Kategori: <span className="font-bold text-[#0b1c30]">{submittedSummary.categoryLabel}</span>
              </p>
              <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                {submittedSummary.studentNames.map((nameLabel, i) => (
                  <span
                    key={`${nameLabel}-${i}`}
                    className="px-2.5 py-1 rounded-xl bg-[#e6f4f1]/85 text-[#00685f] border border-[#00685f]/20 text-xs font-bold"
                  >
                    {nameLabel}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={handleCatatLagi}
                className="w-full py-3.5 px-4 rounded-xl bg-[#141418] hover:bg-[#27272A] text-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#FFC224] text-white font-extrabold text-sm transition-all cursor-pointer"
              >
                Catat Lagi
              </button>
              <button
                type="button"
                onClick={handleCatatSiswaLain}
                className="w-full py-3.5 px-4 rounded-xl bg-[#FF5C35] hover:bg-[#E84D28] border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] text-white font-extrabold text-sm border border-white/30  transition-all cursor-pointer"
              >
                Catat Siswa Lain
              </button>
            </div>
          </section>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitReport(false);
            }}
            className="space-y-4"
          >
            {/* 1. Bertugas: Pilih Nama Guru Piket dari koleksi `teachers` + [+ Nama Lain] */}
            <section className="bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-3xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-sm font-extrabold text-[#0b1c30] flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#00685f]" />
                  <span>Bertugas:</span>
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setUseCustomTeacher((prev) => !prev);
                    setSubmitError(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold border border-[#00685f]/30 bg-[#e6f4f1]/85 text-[#00685f] hover:bg-[#00685f] hover:text-white transition-colors cursor-pointer"
                >
                  {useCustomTeacher ? (
                    <span>Pilih dari Daftar Guru</span>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Nama Lain</span>
                    </>
                  )}
                </button>
              </div>

              {!useCustomTeacher ? (
                <div className="space-y-2 relative">
                  <button
                    type="button"
                    onClick={() => setTeacherDropdownOpen((prev) => !prev)}
                    className="w-full bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 focus:border-[#00685f] hover:border-[#00685f] rounded-xl px-3.5 py-3 text-sm font-bold text-[#0b1c30] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                  >
                    <span className={selectedTeacherName ? 'text-[#0b1c30] truncate' : 'text-[#3d4947] truncate'}>
                      {selectedTeacherName
                        ? selectedTeacherName
                        : teachersLoading
                        ? 'Memuat daftar guru...'
                        : 'Pilih Nama Guru Pencatat'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#00685f] shrink-0 transition-transform ${
                        teacherDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {teacherDropdownOpen && (
                    <div className="bg-white border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418] rounded-2xl overflow-hidden z-30">
                      {/* Kolom pencarian di dalam dropdown */}
                      <div className="p-2.5 border-b border-white/60 bg-white/55 flex items-center gap-2">
                        <Search className="w-4 h-4 text-[#00685f] shrink-0" />
                        <input
                          type="text"
                          autoFocus
                          value={teacherSearchQuery}
                          onChange={(e) => setTeacherSearchQuery(e.target.value)}
                          placeholder="Cari nama guru (misal: Bud)..."
                          className="w-full bg-transparent text-xs sm:text-sm font-semibold text-[#0b1c30] focus:outline-none"
                        />
                        {teacherSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setTeacherSearchQuery('')}
                            className="p-0.5 text-gray-400 hover:text-gray-700 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                        {teachersLoading && dropdownTeachers.length === 0 ? (
                          <div className="p-3 text-xs text-[#3d4947] font-medium">
                            Memuat daftar guru...
                          </div>
                        ) : filteredDropdownTeachers.length > 0 ? (
                          filteredDropdownTeachers.map((t) => {
                            const active = selectedTeacherName === t.name;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => {
                                  setSelectedTeacherName(t.name);
                                  setTeacherDropdownOpen(false);
                                  setTeacherSearchQuery('');
                                  setSubmitError(null);
                                }}
                                className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs sm:text-sm transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#e6f4f1] text-[#00685f] font-extrabold'
                                    : 'hover:bg-[#f8faf9] text-[#0b1c30] font-bold'
                                }`}
                              >
                                <span className="truncate">
                                  {t.name}
                                  {t.role ? (
                                    <span className="text-[11px] font-medium text-[#3d4947] ml-1.5">
                                      ({t.role})
                                    </span>
                                  ) : null}
                                </span>
                                {active && <Check className="w-4 h-4 text-[#00685f] shrink-0" />}
                              </button>
                            );
                          })
                        ) : (
                          <div className="p-3 text-xs text-[#3d4947] font-medium">
                            Nama guru "{teacherSearchQuery}" tidak ditemukan di daftar.
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setUseCustomTeacher(true);
                            setCustomTeacherName(teacherSearchQuery.trim());
                            setSelectedTeacherName('');
                            setTeacherDropdownOpen(false);
                            setTeacherSearchQuery('');
                            setSubmitError(null);
                          }}
                          className="w-full px-3.5 py-2.5 flex items-center gap-1.5 text-left text-xs font-extrabold text-[#00685f] bg-[#f8faf9] hover:bg-[#e6f4f1] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Nama Lain (Guru Tamu)...</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {teachersError && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                      <span className="font-bold">{teachersError}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setTeachersRetryKey((k) => k + 1)}
                          className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-extrabold text-amber-900 hover:bg-amber-100 cursor-pointer"
                        >
                          Coba Lagi
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUseCustomTeacher(true);
                            setSubmitError(null);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#00685f] text-white font-extrabold hover:bg-[#005049] cursor-pointer"
                        >
                          + Nama Lain
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <input
                  type="text"
                  value={customTeacherName}
                  onChange={(e) => {
                    setCustomTeacherName(e.target.value);
                    setSubmitError(null);
                  }}
                  placeholder="Ketik nama Guru Pencatat tamu yang bertugas..."
                  className="w-full bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 focus:border-[#00685f] focus:bg-white rounded-xl px-3.5 py-3 text-sm font-bold text-[#0b1c30] focus:outline-none"
                />
              )}
            </section>

            {/* 2. Form 2 Tingkat: Kategori (6) & Chip Perilaku Spesifik */}
            <section className="bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-3xl p-4 sm:p-5 space-y-4">
              <div className="space-y-2">
                <h2 className="text-sm font-extrabold text-[#0b1c30]">
                  Tingkat 1 — Pilih Kategori Perilaku
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {categories.map((cat) => {
                    const active = selectedCategoryId === cat.id;
                    const shortLabel = CATEGORY_SHORT_LABEL_MAP[cat.id] || cat.name;
                    const style = CATEGORY_STYLE_MAP[cat.id] || {
                      border: 'border-gray-200',
                      activeBg: 'bg-[#00685f] text-white border-[#00685f]',
                      badge: 'bg-gray-100 text-gray-700',
                    };
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => handleSelectCategory(cat.id)}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          active
                            ? style.activeBg
                            : `bg-white/60 backdrop-blur-sm hover:bg-white/85 text-[#0b1c30] ${style.border}`
                        }`}
                      >
                        <span className="text-xs sm:text-sm font-extrabold leading-snug">
                          {shortLabel}
                        </span>
                        {active && <Check className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tingkat 2 */}
              {selectedCategory && (
                <div className="pt-3 border-t-[1.6px] border-[#141418]/20 space-y-3">
                  {isSexualCategory && (
                    <div className="bg-[#EEF3FF] border-[1.6px] border-[#141418] rounded-2xl p-3.5 space-y-2.5 shadow-[2px_2px_0px_#141418]">
                      <div className="flex items-start gap-2.5">
                        <ShieldAlert className="w-4 h-4 text-[#141418] shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <p className="text-xs font-extrabold text-[#141418]">
                            Penanganan Khusus &amp; Rahasia (PPKSP)
                          </p>
                          <p className="text-[11px] text-[#141418] leading-relaxed">
                            Laporan diteruskan secara rahasia ke Guru BK / Tim TPPK. Anda dapat memilih perilaku spesifik di bawah atau langsung mengirim laporan segera.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={handleUrgentSexualClick}
                        className={`w-full py-2 px-3.5 rounded-xl border-[1.6px] border-[#141418] font-extrabold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          urgentSexualConfirmed
                            ? 'bg-[#141418] text-white shadow-[2px_2px_0px_#141418]'
                            : 'bg-[#2D6BFF] hover:bg-[#141418] text-white shadow-[2px_2px_0px_#141418]'
                        }`}
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>
                          {urgentSexualConfirmed
                            ? 'Laporkan ke BK Segera (Siap Dikirim)'
                            : 'Laporkan ke BK Segera Tanpa Pilih Detail'}
                        </span>
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-[#141418]">
                      Tingkat 2 — Pilih Perilaku Spesifik (boleh lebih dari 1)
                    </h3>
                    {selectedBehaviors.length > 0 && (
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#E7FBF0] border-[1.4px] border-[#141418] text-[#141418] text-[11px] font-extrabold">
                        {selectedBehaviors.length} dipilih
                      </span>
                    )}
                  </div>

                  {/* Pencarian kecil di Tingkat 2 */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#141418] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={behaviorSearchQuery}
                      onChange={(e) => setBehaviorSearchQuery(e.target.value)}
                      placeholder="Cari perilaku..."
                      className="w-full bg-white border-[1.6px] border-[#141418] rounded-xl pl-8 pr-8 py-2 text-xs font-semibold text-[#141418] placeholder:text-[#52525B] focus:outline-none focus:ring-2 focus:ring-[#141418]/15"
                    />
                    {behaviorSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setBehaviorSearchQuery('')}
                        aria-label="Hapus pencarian perilaku"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#141418] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Daftar Perilaku Spesifik (10-12 per kategori, tanpa label ringan/berat) */}
                  <div className="flex flex-col gap-1.5">
                    {tingkat2Behaviors.length > 0 ? (
                      tingkat2Behaviors.map((opt) => {
                        const selected = selectedBehaviors.includes(opt.label);
                        const isFrequentlyUsed = opt.usageCount >= 1;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleToggleBehavior(opt.label)}
                            className={`w-full px-3.5 py-2.5 rounded-xl border-[1.6px] text-xs font-bold text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                              selected
                                ? 'bg-[#141418] text-white border-[#141418] shadow-[2px_2px_0px_#00C875]'
                                : 'bg-white text-[#141418] border-[#141418] hover:bg-[#FAF9F5] shadow-[1.5px_1.5px_0px_#141418]'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-4 h-4 rounded-md border-[1.5px] flex items-center justify-center shrink-0 ${
                                  selected
                                    ? 'bg-[#00C875] border-[#00C875] text-[#141418]'
                                    : 'bg-[#FAF9F5] border-[#141418]'
                                }`}
                              >
                                {selected && <Check className="w-3 h-3 stroke-[3]" />}
                              </span>
                              <span className="leading-snug">{opt.label}</span>
                            </span>
                            {isFrequentlyUsed && (
                              <span
                                className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-extrabold tracking-tight border ${
                                  selected
                                    ? 'bg-[#FFC224] text-[#141418] border-[#FFC224]'
                                    : 'bg-[#FFF4CC] text-[#141418] border-[#141418]/40'
                                }`}
                              >
                                Sering dipakai
                              </span>
                            )}
                          </button>
                        );
                      })
                    ) : (
                      <div className="p-3 rounded-xl border-[1.5px] border-dashed border-[#141418]/40 bg-[#FAF9F5] text-xs font-semibold text-[#52525B]">
                        Tidak ada perilaku yang cocok dengan pencarian &ldquo;{behaviorSearchQuery}&rdquo;. Gunakan tombol [+ Perilaku Lainnya] di bawah.
                      </div>
                    )}
                  </div>

                  {/* Tombol [+ Perilaku Lainnya] di bawah setiap kategori */}
                  <div className="pt-1 space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        const nextOpen = !showCustomBehaviorInput;
                        setShowCustomBehaviorInput(nextOpen);
                        if (nextOpen && behaviorSearchQuery.trim() && !customBehaviorInput.trim()) {
                          setCustomBehaviorInput(behaviorSearchQuery.trim());
                        }
                      }}
                      className="w-full py-2.5 px-3.5 rounded-xl border-[1.6px] border-dashed border-[#141418] bg-[#FAF9F5] hover:bg-[#FFF4CC] text-[#141418] text-xs font-extrabold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Perilaku Lainnya</span>
                    </button>

                    {showCustomBehaviorInput && (
                      <div className="bg-[#FAF9F5] border-[1.6px] border-[#141418] rounded-xl p-3 space-y-2 shadow-[2px_2px_0px_#141418]">
                        <input
                          type="text"
                          value={customBehaviorInput}
                          onChange={(e) => setCustomBehaviorInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddCustomBehavior();
                            }
                          }}
                          placeholder="Ketik perilaku spesifik lainnya..."
                          className="w-full bg-white border-[1.6px] border-[#141418] rounded-xl px-3 py-2 text-xs font-bold text-[#141418] placeholder:text-[#52525B] focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setShowCustomBehaviorInput(false);
                              setCustomBehaviorInput('');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-white border-[1.5px] border-[#141418] text-xs font-bold text-[#141418] cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={handleAddCustomBehavior}
                            className="px-3.5 py-1.5 rounded-lg bg-[#141418] hover:bg-[#27272A] text-white border-[1.5px] border-[#141418] text-xs font-extrabold cursor-pointer shadow-[2px_2px_0px_#00C875]"
                          >
                            Tambahkan
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* 3. Pilih Siswa (Cari Nama / NISN, bisa banyak; hanya tampilkan Nama + Kelas + Foto kecil dari hasil pencarian) */}
            <section className="bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-3xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-sm font-extrabold text-[#0b1c30] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#00685f]" />
                  <span>Pilih Siswa (bisa lebih dari 1)</span>
                </label>
                {selectedStudents.length > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#e6f4f1] text-[#00685f] text-[11px] font-extrabold">
                    {selectedStudents.length} dipilih
                  </span>
                )}
              </div>

              {isGuruBkSession && assignedRombels.length > 0 && (
                <RombelScopeToggle
                  showAllSchoolStudents={showAllSchoolStudents}
                  onToggle={setShowAllSchoolStudents}
                  assignedRombels={assignedRombels}
                  assignedCount={assignedStudentsCount}
                  totalSchoolCount={schoolStudentsTotalCount}
                  compact
                />
              )}

              {/* Siswa terpilih */}
              {selectedStudents.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {selectedStudents.map((stu) => (
                    <div
                      key={stu.id}
                      className="inline-flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-xl bg-[#e6f4f1] border border-[#00685f]/25 text-[#0b1c30]"
                    >
                      {stu.avatarUrl ? (
                        <img
                          src={stu.avatarUrl}
                          alt={stu.name}
                          className="w-6 h-6 rounded-full object-cover shrink-0 border border-white"
                        />
                      ) : (
                        <span className="w-6 h-6 rounded-full bg-[#00685f] text-white text-[10px] font-black flex items-center justify-center shrink-0">
                          {stu.initials}
                        </span>
                      )}
                      <span className="text-xs font-extrabold">{stu.name}</span>
                      <span className="text-[11px] font-bold text-[#00685f]">
                        {stu.className}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveStudent(stu.id)}
                        className="p-0.5 rounded-lg hover:bg-red-100 text-gray-500 hover:text-red-700 cursor-pointer"
                        aria-label={`Hapus ${stu.name}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Kotak pencarian siswa */}
              <div className="relative">
                <Search className="w-4 h-4 text-[#00685f] absolute left-3.5 top-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Cari Nama / NISN siswa (ketik minimal 2 huruf)..."
                  className="w-full bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 focus:border-[#00685f] focus:bg-white rounded-xl pl-10 pr-10 py-3 text-sm font-semibold text-[#0b1c30] focus:outline-none"
                />
                {studentQuery && (
                  <button
                    type="button"
                    onClick={() => setStudentQuery('')}
                    className="absolute right-3 top-3 text-gray-400 hover:text-gray-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Hasil pencarian: HANYA Nama + Kelas + Foto kecil (tidak tampilkan daftar semua siswa) */}
              {studentQuery.trim().length >= 2 && (
                <div className="bg-white border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418] rounded-2xl divide-y divide-white/50 overflow-hidden max-h-64 overflow-y-auto">
                  {studentsLoading ? (
                    <div className="p-3 text-xs text-[#3d4947] font-medium">
                      Mencari data siswa...
                    </div>
                  ) : filteredStudentResults.length > 0 ? (
                    filteredStudentResults.map((stu) => (
                      <button
                        key={stu.id}
                        type="button"
                        onClick={() => handleAddStudent(stu)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[#e6f4f1]/60 transition-colors text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {stu.avatarUrl ? (
                            <img
                              src={stu.avatarUrl}
                              alt={stu.name}
                              className="w-8 h-8 rounded-full object-cover shrink-0 border border-gray-200"
                            />
                          ) : (
                            <span className="w-8 h-8 rounded-full bg-[#e6f4f1] text-[#00685f] text-xs font-black flex items-center justify-center shrink-0">
                              {stu.initials}
                            </span>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#0b1c30] truncate">
                              {stu.name}
                            </p>
                            <p className="text-xs font-semibold text-[#00685f]">
                              Kelas {stu.className}
                            </p>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-[#f8faf9] border border-[#bcc9c6]/60 text-[11px] font-extrabold text-[#00685f] shrink-0">
                          + Pilih
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="p-3.5 text-xs text-[#3d4947] space-y-2">
                      <p className="font-semibold">
                        Tidak ditemukan / Gagal memuat. Coba ketik NISN atau pakai tombol [Tambah Siswa Manual].
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {studentsError && (
                          <button
                            type="button"
                            onClick={() => setStudentsRetryKey((k) => k + 1)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#f8faf9] border border-[#bcc9c6]/70 text-[#0b1c30] font-extrabold hover:bg-gray-100 cursor-pointer"
                          >
                            Coba Muat Ulang
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setShowManualStudentForm(true);
                            if (studentQuery.trim() && !manualStudentName.trim()) {
                              setManualStudentName(studentQuery.trim());
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#00685f] text-white font-extrabold hover:bg-[#005049] cursor-pointer"
                        >
                          Tambah Siswa Manual
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tombol darurat di bawah pencarian siswa: [Input Siswa Manual - Ketik Nama + Kelas] */}
              <div className="pt-1 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setShowManualStudentForm((prev) => !prev)}
                  className="w-full py-2.5 px-3.5 rounded-xl border border-dashed border-[#00685f]/50 bg-[#f8faf9] hover:bg-[#e6f4f1] text-[#00685f] text-xs font-extrabold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Input Siswa Manual - Ketik Nama + Kelas</span>
                </button>

                {showManualStudentForm && (
                  <div className="bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl p-3.5 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={manualStudentName}
                        onChange={(e) => setManualStudentName(e.target.value)}
                        placeholder="Ketik nama lengkap siswa..."
                        className="sm:col-span-2 bg-white border border-[#bcc9c6]/70 focus:border-[#00685f] rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-[#0b1c30] focus:outline-none"
                      />
                      {availableClassOptions.length > 0 ? (
                        <select
                          value={manualStudentClass}
                          onChange={(e) => setManualStudentClass(e.target.value)}
                          className="bg-white border border-[#bcc9c6]/70 focus:border-[#00685f] rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-[#0b1c30] focus:outline-none"
                        >
                          {availableClassOptions.map((cls) => (
                            <option key={cls} value={cls}>
                              Kelas {cls}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={manualStudentClass}
                          onChange={(e) => setManualStudentClass(e.target.value)}
                          placeholder="Kelas (mis. 7A)"
                          className="bg-white border border-[#bcc9c6]/70 focus:border-[#00685f] rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-[#0b1c30] focus:outline-none"
                        />
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowManualStudentForm(false)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-xs font-bold text-[#3d4947] cursor-pointer"
                      >
                        Tutup
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cleanName = manualStudentName.trim();
                          if (!cleanName) {
                            showToast('Ketik nama siswa terlebih dahulu.', 'warning');
                            return;
                          }
                          const resolvedCls =
                            normalizeCanonicalClassName(manualStudentClass) ||
                            manualStudentClass.trim() ||
                            '-';
                          handleAddStudent({
                            id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                            name: cleanName,
                            className: resolvedCls,
                            nisSearch: '',
                            initials: getInitials(cleanName),
                            schoolId: school.id,
                            schoolName: school.name,
                            isManual: true,
                          });
                          setManualStudentName('');
                          setShowManualStudentForm(false);
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-[#00685f] hover:bg-[#005049] text-white text-xs font-extrabold cursor-pointer"
                      >
                        + Tambah Siswa
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* 4. Lokasi & Waktu + Catatan & Foto Opsional */}
            <section className="bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-3xl p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-extrabold text-[#0b1c30] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#00685f]" />
                    <span>Lokasi Kejadian</span>
                  </label>
                  <select
                    value={locationChoice}
                    onChange={(e) => setLocationChoice(e.target.value)}
                    className="w-full bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 focus:border-[#00685f] focus:bg-white rounded-xl px-3.5 py-2.5 text-sm font-bold text-[#0b1c30] focus:outline-none"
                  >
                    {LOCATION_OPTIONS.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                  {locationChoice === 'Lainnya' && (
                    <input
                      type="text"
                      value={customLocation}
                      onChange={(e) => setCustomLocation(e.target.value)}
                      placeholder="Sebutkan lokasi (opsional)..."
                      className="w-full mt-1.5 bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 focus:border-[#00685f] rounded-xl px-3 py-2 text-xs font-semibold text-[#0b1c30] focus:outline-none"
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-extrabold text-[#0b1c30] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#00685f]" />
                    <span>Waktu Kejadian (Otomatis)</span>
                  </label>
                  <div className="w-full bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 rounded-xl px-3.5 py-2.5 text-sm font-extrabold text-[#00685f] flex items-center justify-between">
                    <span>{currentTime} WIB</span>
                    <span className="text-[11px] font-semibold text-[#3d4947]">
                      Jam Sekarang
                    </span>
                  </div>
                </div>
              </div>

              {/* Catatan Singkat (Opsional) */}
              <div className="space-y-1.5">
                <label className="text-xs font-extrabold text-[#0b1c30] flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#00685f]" />
                  <span>Catatan Singkat (Opsional)</span>
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Tuliskan keterangan singkat kejadian jika diperlukan..."
                  className="w-full bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 focus:border-[#00685f] focus:bg-white rounded-xl px-3.5 py-2.5 text-sm text-[#0b1c30] focus:outline-none resize-none"
                />
              </div>

              {/* Foto (Opsional, tertutup default) */}
              <div className="border border-white/65 rounded-2xl overflow-hidden bg-white/45 backdrop-blur-sm">
                <button
                  type="button"
                  onClick={() => setIsPhotoOpen((prev) => !prev)}
                  className="w-full px-3.5 py-2.5 bg-white/50 hover:bg-white/80 flex items-center justify-between text-xs font-extrabold text-[#3d4947] cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <Camera className="w-4 h-4 text-[#00685f]" />
                    <span>
                      Foto Bukti (Opsional){photoDataUrl ? ' — 1 Foto Terlampir' : ''}
                    </span>
                  </span>
                  {isPhotoOpen ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>

                {isPhotoOpen && (
                  <div className="p-3.5 bg-white space-y-2.5 border-t border-gray-200">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoChange}
                      className="block w-full text-xs text-[#3d4947] file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-extrabold file:bg-[#e6f4f1] file:text-[#00685f] hover:file:bg-[#00685f] hover:file:text-white cursor-pointer"
                    />
                    {photoCompressing && (
                      <p className="text-xs text-[#00685f] font-semibold">
                        Mengompres foto...
                      </p>
                    )}
                    {photoDataUrl && (
                      <div className="relative inline-block">
                        <img
                          src={photoDataUrl}
                          alt="Pratinjau foto catatan kedisiplinan"
                          className="max-h-40 rounded-xl border border-gray-200 object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoDataUrl('');
                            setPhotoName('');
                          }}
                          className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:underline cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Hapus Foto</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {submitError && (
              <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-xs sm:text-sm font-bold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            {/* Tombol Besar Full Lebar Oranye [Kirim ke Guru BK] */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-4 px-5 rounded-2xl bg-[#FF5C35] hover:bg-[#E84D28] border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] disabled:opacity-60 text-white font-black text-base border border-white/30  transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-[0.99]"
            >
              <Send className="w-5 h-5" />
              <span>
                {isSubmitting ? 'Mengirim ke Guru BK...' : 'Kirim ke Guru BK'}
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
