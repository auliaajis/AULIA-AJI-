import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db, waitForAnonymousAuth } from '../firebase';
import {
  ATTENDANCE_ROLE_OPTIONS,
  formatClassLabelDisplay,
  normalizeAttendanceClassKey,
  normalizeAttendanceDateStr,
  saveClassAttendancesToCloud,
  subscribeSchoolAttendances,
  toAttendanceCode,
} from '../utils/attendanceSync';
import {
  AttendanceDoc,
  AttendanceInputRole,
  AttendanceStatusLabel,
  BKJournalEntry,
  StudentAttendance,
} from '../types';
import { deriveSchoolCode, normalizeSchoolCode, sanitizeSchoolId } from '../utils/schoolConfig';
import { compareClassNames, compareStudentNamesAZ } from '../utils/classNormalizer';
import { getUserDocFromFirestore } from '../utils/firestoreSync';
import { getAssignedRombelList, isClassAllowed } from '../utils/accessControl';
import RombelScopeToggle from './RombelScopeToggle';
import { SCHOOLS_BY_SLUG, getSchoolFromSlug } from './PiketPage';
import { showToast } from '../utils/toast';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Edit3,
  FileText,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

interface AbsensiSharePageProps {
  schoolSlug?: string | null;
}

interface ShareSchoolInfo {
  schoolId: string;
  schoolCode: string;
  schoolName: string;
}

interface ShareStudentOption {
  id: string;
  name: string;
  className: string;
  nis: string;
  schoolId: string;
}

interface ShareTeacherOption {
  id: string;
  name: string;
  role?: string;
  email?: string;
  nip?: string;
}

const GUEST_USES_STORAGE_KEY = 'piket_guest_teacher_uses_v1';
const SHARE_REPORTER_STORAGE_KEY = 'sikap_absensi_share_reporter_v2';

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

function getTodayYMD(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateDDMMYYYY(ymd: string): string {
  if (!ymd || ymd.length < 10) return ymd;
  const [y, m, d] = ymd.slice(0, 10).split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

function mapTeacherRoleToInputRole(rawRole?: string): AttendanceInputRole | null {
  const r = String(rawRole || '').trim().toLowerCase();
  if (!r) return null;
  if (r.includes('bk') || r.includes('konsel')) return 'Guru BK';
  if (r.includes('admin') || r.includes('koordinator')) return 'Admin Sekolah';
  if (r.includes('wali')) return 'Wali Kelas';
  if (r.includes('piket')) return 'Guru Piket';
  if (r.includes('mapel') || r.includes('guru')) return 'Guru Mapel';
  return null;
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

function readSavedReporter(): {
  name: string;
  role: AttendanceInputRole;
  email: string;
  teacherId: string;
  isManual: boolean;
} {
  try {
    const raw = localStorage.getItem(SHARE_REPORTER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        name: String(parsed?.name || '').trim(),
        role: (ATTENDANCE_ROLE_OPTIONS.includes(parsed?.role)
          ? parsed.role
          : 'Wali Kelas') as AttendanceInputRole,
        email: String(parsed?.email || '').trim(),
        teacherId: String(parsed?.teacherId || '').trim(),
        isManual: Boolean(parsed?.isManual),
      };
    }
  } catch {}
  return { name: '', role: 'Wali Kelas', email: '', teacherId: '', isManual: false };
}

function saveReporterPref(info: {
  name: string;
  role: AttendanceInputRole;
  email?: string;
  teacherId?: string;
  isManual?: boolean;
}) {
  try {
    localStorage.setItem(SHARE_REPORTER_STORAGE_KEY, JSON.stringify(info));
  } catch {}
}

const STATUS_STYLE_MAP: Record<
  AttendanceStatusLabel,
  { short: string; active: string; idle: string; badge: string }
> = {
  Hadir: {
    short: 'Hadir',
    active: '!bg-emerald-600 !text-white !border-emerald-700 shadow-xs',
    idle: 'bg-emerald-50/75 text-emerald-900 border-emerald-200 hover:bg-emerald-100',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  Sakit: {
    short: 'Sakit',
    active: '!bg-amber-500 !text-white !border-amber-600 shadow-xs',
    idle: 'bg-amber-50/75 text-amber-900 border-amber-200 hover:bg-amber-100',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  Izin: {
    short: 'Izin',
    active: '!bg-blue-600 !text-white !border-blue-700 shadow-xs',
    idle: 'bg-blue-50/75 text-blue-900 border-blue-200 hover:bg-blue-100',
    badge: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  Alpa: {
    short: 'Alpa',
    active: '!bg-rose-600 !text-white !border-rose-700 shadow-xs',
    idle: 'bg-rose-50/75 text-rose-900 border-rose-200 hover:bg-rose-100',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  Terlambat: {
    short: 'Telat',
    active: '!bg-orange-500 !text-white !border-orange-600 shadow-xs',
    idle: 'bg-orange-50/75 text-orange-900 border-orange-200 hover:bg-orange-100',
    badge: 'bg-orange-100 text-orange-800 border-orange-200',
  },
};

const QUICK_NOTE_PRESETS = [
  'Surat Dokter',
  'Izin Keluarga',
  'Tanpa Kabar',
  'Terlambat',
  'Di UKS',
];

export default function AbsensiSharePage({ schoolSlug }: AbsensiSharePageProps) {
  // Resolved School Info
  const [schoolInfo, setSchoolInfo] = useState<ShareSchoolInfo>(() => {
    const fallback = getSchoolFromSlug(schoolSlug);
    return {
      schoolId: fallback.id,
      schoolCode: normalizeSchoolCode(schoolSlug || 'SMPN2SUSUKAN') || 'SMPN2SUSUKAN',
      schoolName: fallback.name,
    };
  });
  const [schoolLoading, setSchoolLoading] = useState<boolean>(true);

  // School Roster & Teachers (sama persis dengan PiketPage / Catatan Kedisiplinan)
  const [students, setStudents] = useState<ShareStudentOption[]>([]);
  const [studentsLoading, setStudentsLoading] = useState<boolean>(true);
  const [studentsError, setStudentsError] = useState<string | null>(null);

  const [teachers, setTeachers] = useState<ShareTeacherOption[]>([]);
  const [teachersLoading, setTeachersLoading] = useState<boolean>(true);
  const [teachersError, setTeachersError] = useState<string | null>(null);
  const [teachersRetryKey, setTeachersRetryKey] = useState<number>(0);
  const [guestUsesVersion, setGuestUsesVersion] = useState<number>(0);

  // Logged-in Guru BK assigned rombels (anonymous share links remain unrestricted)
  const [assignedRombels, setAssignedRombels] = useState<string[]>([]);
  const [isGuruBkSession, setIsGuruBkSession] = useState<boolean>(false);
  const [showAllSchoolStudents, setShowAllSchoolStudents] = useState<boolean>(false);

  // Live attendances from Firestore `attendances` collection
  const [cloudAttendances, setCloudAttendances] = useState<AttendanceDoc[]>([]);

  // Bagian 1: Identitas Pelapor / Penginput
  const reporterSectionRef = useRef<HTMLElement | null>(null);
  const savedRep = useMemo(() => readSavedReporter(), []);
  const [useCustomTeacher, setUseCustomTeacher] = useState<boolean>(savedRep.isManual);
  const [selectedTeacherName, setSelectedTeacherName] = useState<string>(
    savedRep.isManual ? '' : savedRep.name
  );
  const [customTeacherName, setCustomTeacherName] = useState<string>(
    savedRep.isManual ? savedRep.name : ''
  );
  const [selectedTeacherEmail, setSelectedTeacherEmail] = useState<string>(savedRep.email);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(savedRep.teacherId);
  const [teacherDropdownOpen, setTeacherDropdownOpen] = useState<boolean>(false);
  const [teacherSearchQuery, setTeacherSearchQuery] = useState<string>('');
  const [inputByRole, setInputByRole] = useState<AttendanceInputRole>(savedRep.role);

  // Bagian 2: Absensi
  const [absDate, setAbsDate] = useState<string>(getTodayYMD);
  const [absClass, setAbsClass] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttendanceStatusLabel>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [dirtyStudentIds, setDirtyStudentIds] = useState<Set<string>>(() => new Set());
  const [expandedNoteStudentId, setExpandedNoteStudentId] = useState<string | null>(null);

  // Bagian 3: Jurnal Kegiatan (dalam 1 form yang sama)
  const [jTitle, setJTitle] = useState<string>('');
  const [jStartTime, setJStartTime] = useState<string>('07:30');
  const [jEndTime, setJEndTime] = useState<string>('08:50');
  const [jDescription, setJDescription] = useState<string>('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string>('');
  const [photoName, setPhotoName] = useState<string>('');
  const [photoCompressing, setPhotoCompressing] = useState<boolean>(false);

  // Bagian 4: Submit State
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastCombinedSuccess, setLastCombinedSuccess] = useState<string | null>(null);

  // 1. Resolve school from slug or code
  useEffect(() => {
    let active = true;
    const resolve = async () => {
      setSchoolLoading(true);
      const cleanRaw = String(schoolSlug || '').trim();
      const lowerSlug = cleanRaw.toLowerCase();
      const normCode = normalizeSchoolCode(cleanRaw);

      if (lowerSlug && SCHOOLS_BY_SLUG[lowerSlug]) {
        const s = SCHOOLS_BY_SLUG[lowerSlug];
        if (active) {
          setSchoolInfo({
            schoolId: s.id,
            schoolCode: deriveSchoolCode({ schoolId: s.id, schoolName: s.name }, s.id),
            schoolName: s.name,
          });
          setSchoolLoading(false);
        }
        return;
      }

      if (!cleanRaw) {
        if (active) {
          setSchoolInfo({
            schoolId: 'sch_20320123',
            schoolCode: 'SMPN2SUSUKAN',
            schoolName: 'SMP N 2 Susukan',
          });
          setSchoolLoading(false);
        }
        return;
      }

      try {
        await waitForAnonymousAuth(2000).catch(() => null);
        let found: ShareSchoolInfo | null = null;
        const scanSnap = (snap: any) => {
          snap.forEach((d: any) => {
            if (found) return;
            const data = d.data() || {};
            const docId = String(data.schoolId || d.id || '').trim();
            const docName = String(data.schoolName || data.namaSekolah || '').trim();
            if (!docId && !docName) return;
            const derived = deriveSchoolCode(
              { schoolId: docId, schoolCode: data.schoolCode, schoolName: docName, npsn: data.npsn },
              docId
            );
            const slugCandidate = docName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
            if (
              normalizeSchoolCode(data.schoolCode || '') === normCode ||
              normalizeSchoolCode(docId) === normCode ||
              derived === normCode ||
              slugCandidate === lowerSlug
            ) {
              found = {
                schoolId: sanitizeSchoolId(docId),
                schoolCode: derived,
                schoolName: docName || derived,
              };
            }
          });
        };

        const snapSchools = await getDocs(collection(db, 'schools'));
        scanSnap(snapSchools);
        if (!found) {
          try {
            const snapReg = await getDocs(collection(db, 'schools_registry'));
            scanSnap(snapReg);
          } catch {}
        }

        if (active) {
          if (found) {
            setSchoolInfo(found);
          } else {
            const fb = getSchoolFromSlug(cleanRaw);
            setSchoolInfo({
              schoolId: fb.id,
              schoolCode: deriveSchoolCode({ schoolId: fb.id, schoolName: fb.name }, fb.id),
              schoolName: fb.name,
            });
          }
        }
      } catch {
        if (active) {
          const fb = getSchoolFromSlug(cleanRaw);
          setSchoolInfo({
            schoolId: fb.id,
            schoolCode: deriveSchoolCode({ schoolId: fb.id, schoolName: fb.name }, fb.id),
            schoolName: fb.name,
          });
        }
      } finally {
        if (active) setSchoolLoading(false);
      }
    };

    void resolve();
    return () => {
      active = false;
    };
  }, [schoolSlug]);

  // 2A. Load daftar guru dari koleksi `teachers` dengan logika SAMA PERSIS dengan PiketPage (Catatan Kedisiplinan)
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
      const list: ShareTeacherOption[] = [];
      const seen = new Set<string>();
      snapshot.forEach((d: any) => {
        const data = d.data() as any;
        if (!data || data.isDeleted === true || data.isActive === false) return;

        const docSchoolId = typeof data.schoolId === 'string' ? data.schoolId.trim() : '';
        const docSchoolIds = Array.isArray(data.schoolIds)
          ? data.schoolIds.map((id: any) => String(id || '').trim()).filter(Boolean)
          : [];
        const hasSchoolScope = Boolean(docSchoolId) || docSchoolIds.length > 0;
        if (hasSchoolScope) {
          const matchesSchool =
            docSchoolId === schoolInfo.schoolId || docSchoolIds.includes(schoolInfo.schoolId);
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
          role:
            String(
              data.subject || data.mapel || data.role || data.jabatan || data.posisi || ''
            ).trim() || undefined,
          email: String(data.email || '').trim() || undefined,
          nip: String(data.nip || '').trim() || undefined,
        });
      });
      list.sort((a, b) => a.name.localeCompare(b.name, 'id'));
      return list;
    };

    const unsub = onSnapshot(
      teachersCol,
      (snapshot) => {
        if (!active) return;
        const list = parseTeachersSnapshot(snapshot);
        if (list.length > 0 || !snapshot.metadata?.fromCache) {
          settled = true;
          clearTimeout(timeoutId);
          setTeachers(list);
          setTeachersLoading(false);
          setTeachersError(null);
        }
      },
      (err) => {
        if (!active) return;
        settled = true;
        clearTimeout(timeoutId);
        console.warn('[AbsensiSharePage] Gagal memuat koleksi teachers:', err?.message || err);
        setTeachersLoading(false);
        setTeachersError('Gagal memuat daftar guru. Cek koneksi / Firestore Rules.');
      }
    );

    getDocs(teachersCol)
      .then((snap) => {
        if (!active) return;
        const list = parseTeachersSnapshot(snap);
        if (list.length > 0 || !settled) {
          settled = true;
          clearTimeout(timeoutId);
          setTeachers(list);
          setTeachersLoading(false);
          setTeachersError(null);
        }
      })
      .catch((err) => {
        if (!active || settled) return;
        settled = true;
        clearTimeout(timeoutId);
        console.warn('[AbsensiSharePage] getDocs teachers error:', err?.message || err);
        setTeachersLoading(false);
        setTeachersError('Gagal memuat daftar guru. Cek koneksi / Firestore Rules.');
      });

    return () => {
      active = false;
      clearTimeout(timeoutId);
      unsub();
    };
  }, [teachersRetryKey, schoolInfo.schoolId]);

  // 2B. Load daftar siswa sekolah ini
  useEffect(() => {
    let active = true;
    const sId = schoolInfo.schoolId;

    const loadStudents = async () => {
      setStudentsLoading(true);
      setStudentsError(null);
      try {
        await waitForAnonymousAuth(2000).catch(() => null);
        const collected = new Map<string, ShareStudentOption>();

        const ingest = (snap: any, strictMatch: boolean) => {
          snap.forEach((d: any) => {
            const data = d.data() || {};
            if (data.isDeleted === true) return;
            const recSchool = String(data.schoolId || data.sekolahId || '').trim();
            if (strictMatch && recSchool && sanitizeSchoolId(recSchool) !== sId) return;

            const name = String(data.name || data.nama || '').trim();
            const rawClass = String(data.class || data.kelas || '').trim();
            if (!name || !rawClass) return;

            collected.set(d.id, {
              id: d.id,
              name,
              className: formatClassLabelDisplay(rawClass),
              nis: String(data.nis || data.nisn || '').trim(),
              schoolId: recSchool ? sanitizeSchoolId(recSchool) : sId,
            });
          });
        };

        try {
          const qRoot = query(collection(db, 'students'), where('schoolId', '==', sId));
          ingest(await getDocs(qRoot), true);
        } catch {}

        try {
          const qSub = collection(db, 'schools', sId, 'students');
          ingest(await getDocs(qSub), false);
        } catch {}

        if (collected.size === 0) {
          try {
            const allRoot = await getDocs(collection(db, 'students'));
            ingest(allRoot, true);
          } catch {}
        }

        const sorted = Array.from(collected.values()).sort((a, b) => compareStudentNamesAZ(a, b));
        if (active) {
          setStudents(sorted);
          if (sorted.length === 0) {
            setStudentsError('Data siswa untuk sekolah ini belum tersedia.');
          }
        }
      } catch (err: any) {
        if (active) {
          setStudentsError(err?.message || 'Gagal memuat daftar siswa.');
        }
      } finally {
        if (active) setStudentsLoading(false);
      }
    };

    void loadStudents();
    return () => {
      active = false;
    };
  }, [schoolInfo.schoolId]);

  // 3. Subscribe directly to Firestore collection `attendances`
  useEffect(() => {
    const unsub = subscribeSchoolAttendances(schoolInfo.schoolId, (docs) => {
      setCloudAttendances(docs);
    });
    return () => unsub();
  }, [schoolInfo.schoolId]);

  // 3B. Detect logged-in Guru BK session to apply Siswa Ampu default filter (share links without login remain full school)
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

  // Merge teachers + frequent guest teachers (identik dengan PiketPage)
  const dropdownTeachers = useMemo(() => {
    const merged = [...teachers];
    const seen = new Set(teachers.map((t) => t.name.trim().toLowerCase()));
    const guestUses = readGuestTeacherUses();
    Object.entries(guestUses).forEach(([rawKey, entry]) => {
      if (!entry || entry.count < 3 || !entry.name) return;
      const entrySchool = entry.schoolId || 'sch_20320123';
      if (entrySchool !== schoolInfo.schoolId) return;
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
  }, [teachers, guestUsesVersion, schoolInfo.schoolId]);

  const filteredDropdownTeachers = useMemo(() => {
    const q = teacherSearchQuery.trim().toLowerCase();
    if (!q) return dropdownTeachers;
    return dropdownTeachers.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.role || '').toLowerCase().includes(q) ||
        (t.email || '').toLowerCase().includes(q)
    );
  }, [dropdownTeachers, teacherSearchQuery]);

  const activeReporterName = useMemo(() => {
    if (useCustomTeacher) return customTeacherName.trim();
    return selectedTeacherName.trim();
  }, [useCustomTeacher, customTeacherName, selectedTeacherName]);

  const isAmpuFilterActive = isGuruBkSession && assignedRombels.length > 0 && !showAllSchoolStudents;

  const scopedStudents = useMemo(() => {
    if (!isAmpuFilterActive) return students;
    return students.filter((s) => isClassAllowed(s.className, assignedRombels));
  }, [students, isAmpuFilterActive, assignedRombels]);

  const assignedStudentsCount = useMemo(() => {
    if (assignedRombels.length === 0) return students.length;
    return students.filter((s) => isClassAllowed(s.className, assignedRombels)).length;
  }, [students, assignedRombels]);

  // Classes list sorted naturally
  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    scopedStudents.forEach((s) => {
      if (s.className) set.add(s.className);
    });
    const list = Array.from(set).sort(compareClassNames);
    if (list.length > 0) return list;
    if (isAmpuFilterActive) {
      return assignedRombels.map((c) => formatClassLabelDisplay(c)).sort(compareClassNames);
    }
    return [
      'Kelas 7A', 'Kelas 7B', 'Kelas 7C', 'Kelas 7D', 'Kelas 7E', 'Kelas 7F',
      'Kelas 8A', 'Kelas 8B', 'Kelas 8C', 'Kelas 8D', 'Kelas 8E', 'Kelas 8F', 'Kelas 8G',
      'Kelas 9A', 'Kelas 9B', 'Kelas 9C', 'Kelas 9D', 'Kelas 9E', 'Kelas 9F', 'Kelas 9G',
    ];
  }, [scopedStudents, isAmpuFilterActive, assignedRombels]);

  useEffect(() => {
    if (availableClasses.length > 0 && (!absClass || !availableClasses.includes(absClass))) {
      setAbsClass(availableClasses[0]);
    }
  }, [availableClasses, absClass]);

  // Reset draft edits when changing date or class
  useEffect(() => {
    setDraftStatuses({});
    setDraftNotes({});
    setDirtyStudentIds(new Set());
    setExpandedNoteStudentId(null);
    setLastCombinedSuccess(null);
  }, [absDate, absClass]);

  const allStudentsInClass = useMemo(() => {
    const targetKey = normalizeAttendanceClassKey(absClass);
    return scopedStudents.filter((s) => normalizeAttendanceClassKey(s.className) === targetKey);
  }, [scopedStudents, absClass]);

  const filteredClassStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return allStudentsInClass;
    return allStudentsInClass.filter(
      (s) => s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q)
    );
  }, [allStudentsInClass, studentSearch]);

  const todayClassAttendances = useMemo(() => {
    const targetDate = normalizeAttendanceDateStr(absDate);
    const targetClassKey = normalizeAttendanceClassKey(absClass);
    return cloudAttendances
      .filter(
        (d) =>
          normalizeAttendanceDateStr(d.date) === targetDate &&
          normalizeAttendanceClassKey(d.className || d.classId) === targetClassKey
      )
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  }, [cloudAttendances, absDate, absClass]);

  const cloudByStudentId = useMemo(() => {
    const map = new Map<string, AttendanceDoc>();
    todayClassAttendances.forEach((docItem) => {
      if (!map.has(docItem.studentId)) {
        map.set(docItem.studentId, docItem);
      }
    });
    return map;
  }, [todayClassAttendances]);

  const getStudentEffectiveStatus = (studentId: string): AttendanceStatusLabel => {
    if (draftStatuses[studentId]) return draftStatuses[studentId];
    const cloudDoc = cloudByStudentId.get(studentId);
    if (cloudDoc) return cloudDoc.status;
    return 'Hadir';
  };

  const getStudentEffectiveNote = (studentId: string): string => {
    if (studentId in draftNotes) return draftNotes[studentId];
    return cloudByStudentId.get(studentId)?.note || '';
  };

  const liveClassSummary = useMemo(() => {
    let H = 0;
    let S = 0;
    let I = 0;
    let A = 0;
    let T = 0;
    allStudentsInClass.forEach((st) => {
      const status = getStudentEffectiveStatus(st.id);
      if (status === 'Sakit') S++;
      else if (status === 'Izin') I++;
      else if (status === 'Alpa') A++;
      else if (status === 'Terlambat') T++;
      else H++;
    });
    return {
      totalRoster: allStudentsInClass.length,
      recordedInCloud: cloudByStudentId.size,
      H,
      S,
      I,
      A,
      T,
    };
  }, [allStudentsInClass, draftStatuses, cloudByStudentId]);

  const handleSelectTeacherFromList = (teacher: ShareTeacherOption) => {
    setSelectedTeacherName(teacher.name);
    setSelectedTeacherEmail(teacher.email || '');
    setSelectedTeacherId(teacher.id || '');
    setUseCustomTeacher(false);
    setTeacherDropdownOpen(false);
    setTeacherSearchQuery('');
    setSubmitError(null);

    const mappedRole = mapTeacherRoleToInputRole(teacher.role);
    if (mappedRole) {
      setInputByRole(mappedRole);
    }
  };

  const handleTapStudentStatus = (student: ShareStudentOption, nextStatus: AttendanceStatusLabel) => {
    setDraftStatuses((prev) => ({ ...prev, [student.id]: nextStatus }));
    setDirtyStudentIds((prev) => {
      const next = new Set(prev);
      next.add(student.id);
      return next;
    });
    setLastCombinedSuccess(null);
  };

  const handleChangeStudentNote = (student: ShareStudentOption, nextNote: string) => {
    setDraftNotes((prev) => ({ ...prev, [student.id]: nextNote }));
    setDirtyStudentIds((prev) => {
      const next = new Set(prev);
      next.add(student.id);
      return next;
    });
    if (!(student.id in draftStatuses)) {
      const curr = getStudentEffectiveStatus(student.id);
      setDraftStatuses((prev) => ({ ...prev, [student.id]: curr }));
    }
  };

  const handleMarkAllPresent = () => {
    const nextStatuses: Record<string, AttendanceStatusLabel> = { ...draftStatuses };
    const nextDirty = new Set(dirtyStudentIds);
    allStudentsInClass.forEach((st) => {
      nextStatuses[st.id] = 'Hadir';
      nextDirty.add(st.id);
    });
    setDraftStatuses(nextStatuses);
    setDirtyStudentIds(nextDirty);
    setLastCombinedSuccess(null);
    showToast(`Semua ${allStudentsInClass.length} siswa di ${absClass} ditandai Hadir.`, 'info');
  };

  const handleResetEdits = () => {
    setDraftStatuses({});
    setDraftNotes({});
    setDirtyStudentIds(new Set());
    setExpandedNoteStudentId(null);
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('File harus berupa gambar (JPG/PNG).', 'error');
      return;
    }
    setPhotoCompressing(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      setPhotoDataUrl(compressed);
      setPhotoName(file.name);
      showToast('Foto kegiatan siap dilampirkan.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal memproses foto.', 'error');
    } finally {
      setPhotoCompressing(false);
    }
  };

  const handleInsertAbsentToJournal = () => {
    const nonPresent = allStudentsInClass.filter(
      (st) => getStudentEffectiveStatus(st.id) !== 'Hadir'
    );
    if (nonPresent.length === 0) {
      showToast(`Seluruh siswa di ${absClass} berstatus Hadir.`, 'info');
      return;
    }
    const line =
      'Ketidakhadiran/Terlambat: ' +
      nonPresent
        .map((st) => {
          const stLabel = getStudentEffectiveStatus(st.id);
          const noteStr = getStudentEffectiveNote(st.id).trim();
          return `${st.name} (${stLabel}${noteStr ? ` - ${noteStr}` : ''})`;
        })
        .join(', ');

    setJDescription((prev) => (prev.trim() ? `${prev.trim()}\n\n${line}` : line));
    showToast(`Menyisipkan ${nonPresent.length} siswa ke isi jurnal.`, 'success');
  };

  const handleSubmitCombined = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setLastCombinedSuccess(null);

    const cleanName = activeReporterName;
    if (!cleanName) {
      const msg = 'Mohon pilih atau isi Nama Pelapor / Penginput terlebih dahulu.';
      setSubmitError(msg);
      showToast(msg, 'error');
      reporterSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!absDate || !absClass) {
      const msg = 'Pilih Tanggal Absensi dan Kelas / Rombel terlebih dahulu.';
      setSubmitError(msg);
      showToast(msg, 'error');
      return;
    }
    if (allStudentsInClass.length === 0) {
      const msg = 'Daftar siswa untuk kelas ini belum tersedia.';
      setSubmitError(msg);
      showToast(msg, 'error');
      return;
    }

    const trimmedTitle = jTitle.trim();
    const trimmedDesc = jDescription.trim();
    const hasJournalContent = Boolean(trimmedTitle || trimmedDesc || photoDataUrl);

    setIsSubmitting(true);
    try {
      await waitForAnonymousAuth(2000).catch(() => null);
      const nowMs = Date.now();
      const nowIso = new Date().toISOString();

      // 1. Simpan seluruh absensi kelas ke collection `attendances`
      const recordsToSave: StudentAttendance[] = allStudentsInClass.map((st) => ({
        studentId: st.id,
        studentName: st.name,
        nis: st.nis,
        status: toAttendanceCode(getStudentEffectiveStatus(st.id)),
        notes: getStudentEffectiveNote(st.id).trim(),
      }));

      const nonPresentSummaryList = allStudentsInClass
        .filter((st) => getStudentEffectiveStatus(st.id) !== 'Hadir')
        .map((st) => {
          const stLabel = getStudentEffectiveStatus(st.id);
          const noteStr = getStudentEffectiveNote(st.id).trim();
          return `${st.name} (${stLabel}${noteStr ? ` - ${noteStr}` : ''})`;
        });

      const attendancePromise = saveClassAttendancesToCloud({
        schoolId: schoolInfo.schoolId,
        date: absDate,
        classId: absClass,
        records: recordsToSave,
        inputBy: cleanName,
        inputByName: cleanName,
        inputByRole,
        inputByEmail: useCustomTeacher ? undefined : selectedTeacherEmail || undefined,
        inputByTeacherId: useCustomTeacher ? undefined : selectedTeacherId || undefined,
      });

      // 2. Simpan Jurnal Kegiatan ke `daily_journals`, `journals`, & `jurnal_kegiatan`
      //    (jika Bagian 3 diisi atau selalu catat ringkas? Jika user mengisi Judul/Isi/Foto, pakai inputnya;
      //     jika user hanya mengisi salah satu, lengkapi otomatis; jika Bagian 3 diisi, simpan ke semua koleksi jurnal!)
      let savedJournalTitle = '';
      const writePromises: Promise<any>[] = [attendancePromise];

      if (hasJournalContent) {
        const finalTitle = trimmedTitle || `Kegiatan ${absClass}`;
        const finalDesc =
          trimmedDesc ||
          `${finalTitle} (${absClass} • Hadir: ${liveClassSummary.H}, S: ${liveClassSummary.S}, I: ${liveClassSummary.I}, A: ${liveClassSummary.A}, T: ${liveClassSummary.T})`;
        savedJournalTitle = finalTitle;
        const journalId = `j-share-${nowMs}-${Math.floor(Math.random() * 1000)}`;

        const journalPayload: BKJournalEntry & Record<string, any> = {
          id: journalId,
          schoolId: schoolInfo.schoolId,
          schoolName: schoolInfo.schoolName,
          date: normalizeAttendanceDateStr(absDate),
          tanggal: normalizeAttendanceDateStr(absDate),
          startTime: jStartTime || '07:30',
          endTime: jEndTime || '08:50',
          activityType: 'Kegiatan Mengajar Mata Pelajaran',
          title: finalTitle,
          judul: finalTitle,
          description: `${finalDesc}\n\n(Diinput oleh: ${cleanName} - ${inputByRole})`,
          isi: finalDesc,
          target: absClass,
          kelas: absClass,
          status: 'Selesai',
          counselorId: `share_${inputByRole.toLowerCase().replace(/\s+/g, '_')}`,
          inputBy: cleanName,
          inputByName: cleanName,
          inputByRole,
          ...(useCustomTeacher || !selectedTeacherEmail ? {} : { inputByEmail: selectedTeacherEmail }),
          ...(useCustomTeacher || !selectedTeacherId ? {} : { inputByTeacherId: selectedTeacherId }),
          source: 'form_share',
          ...(nonPresentSummaryList.length > 0
            ? { absentStudents: nonPresentSummaryList.join(', ') }
            : {}),
          ...(photoDataUrl
            ? {
                proofPhotoUrl: photoDataUrl,
                proofPhotoName: photoName || 'foto-kegiatan.jpg',
                foto: photoDataUrl,
              }
            : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
          isDeleted: false,
        };

        writePromises.push(
          setDoc(doc(db, 'daily_journals', journalId), journalPayload, { merge: true }),
          setDoc(doc(db, 'journals', journalId), journalPayload, { merge: true }),
          setDoc(doc(db, 'jurnal_kegiatan', journalId), journalPayload, { merge: true }),
          setDoc(
            doc(db, 'schools', schoolInfo.schoolId, 'daily_journals', journalId),
            journalPayload,
            { merge: true }
          ).catch(() => {})
        );
      }

      await Promise.all(writePromises);

      // Catat guru tamu (sama dengan PiketPage)
      const existsInTeachers = teachers.some(
        (t) => t.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (!existsInTeachers) {
        const guestEntry = recordGuestTeacherUse(cleanName, schoolInfo.schoolId);
        setGuestUsesVersion((v) => v + 1);
        if (guestEntry.count >= 3 && auth.currentUser) {
          const guestDocId = `tch_guest_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
          setDoc(doc(db, 'teachers', guestDocId), {
            id: guestDocId,
            name: guestEntry.name,
            nip: '',
            subject: inputByRole,
            phone: '',
            isActive: true,
            source: 'auto_guest_3x',
            createdAt: nowIso,
            schoolId: schoolInfo.schoolId,
            schoolName: schoolInfo.schoolName,
            isDeleted: false,
          }).catch(() => {});
        }
      }

      saveReporterPref({
        name: cleanName,
        role: inputByRole,
        email: useCustomTeacher ? '' : selectedTeacherEmail,
        teacherId: useCustomTeacher ? '' : selectedTeacherId,
        isManual: useCustomTeacher,
      });

      setDirtyStudentIds(new Set());
      setDraftStatuses({});
      setDraftNotes({});
      setExpandedNoteStudentId(null);
      if (hasJournalContent) {
        setJTitle('');
        setJDescription('');
        setPhotoDataUrl('');
        setPhotoName('');
      }

      const successMsg = hasJournalContent
        ? `Absensi (${recordsToSave.length} siswa ${absClass}) + Jurnal "${savedJournalTitle}" berhasil dikirim oleh ${cleanName} (${inputByRole}).`
        : `Absensi (${recordsToSave.length} siswa ${absClass}) berhasil dikirim oleh ${cleanName} (${inputByRole}).`;

      setLastCombinedSuccess(successMsg);
      showToast(
        hasJournalContent
          ? 'Absensi + Jurnal berhasil dikirim ke Guru BK!'
          : 'Absensi kelas berhasil dikirim ke Guru BK!',
        'success'
      );
    } catch (err: any) {
      console.error('Submit combined absensi + jurnal failed:', err);
      const msg = err?.message || 'Gagal mengirim data. Periksa koneksi internet.';
      setSubmitError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen liquid-canvas-bg text-[#0b1c30] py-4 px-3 sm:px-6 pb-28">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Header Bersih Tanpa Tab & Tanpa Tag <header> yang Terkena Override Height Mobile */}
        <div
          role="banner"
          className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-1.5"
        >
          <p className="text-xs font-extrabold text-[#00685f] flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 shrink-0" />
            <span>Form Kolaborasi Sekolah (Tanpa Login BK)</span>
          </p>
          <h1 className="text-lg sm:text-2xl font-black text-[#0b1c30] tracking-tight leading-snug">
            Absensi &amp; Jurnal Kegiatan Siswa - {schoolLoading ? 'Memuat...' : schoolInfo.schoolName}
          </h1>
          <p className="text-xs sm:text-sm font-medium text-[#3d4947]">
            Isi identitas pelapor, centang absensi kelas, dan catat jurnal kegiatan dalam 1 kali kirim.
          </p>
        </div>

        <form onSubmit={handleSubmitCombined} className="space-y-4">
          {/* BAGIAN 1 - IDENTITAS PELAPOR (PALING ATAS) */}
          <section
            ref={reporterSectionRef}
            className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#00685f]">
                  Bagian 1
                </p>
                <h2 className="text-sm sm:text-base font-black text-[#0b1c30]">
                  Identitas Pelapor / Penginput
                </h2>
              </div>

              <button
                type="button"
                onClick={() => {
                  setUseCustomTeacher((prev) => !prev);
                  setTeacherDropdownOpen(false);
                  setSubmitError(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-extrabold border border-[#00685f]/30 bg-[#e6f4f1] text-[#00685f] hover:bg-[#00685f] hover:text-white transition-colors cursor-pointer"
              >
                {useCustomTeacher ? (
                  <span>Pilih dari Daftar Guru</span>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    <span>Ketik Nama Manual</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* 1. Nama Pelapor / Penginput (Sumber data sama persis dengan Form Disiplin) */}
              <div className="space-y-1.5 relative">
                <label className="text-xs font-bold text-[#3d4947] block">
                  Nama Pelapor / Penginput <span className="text-rose-600">*</span>
                </label>

                {!useCustomTeacher ? (
                  <div className="space-y-2 relative">
                    <button
                      type="button"
                      onClick={() => setTeacherDropdownOpen((prev) => !prev)}
                      className="w-full bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 focus:border-[#00685f] hover:border-[#00685f] rounded-xl px-3.5 py-2.5 text-sm font-bold text-[#0b1c30] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                    >
                      <span className={selectedTeacherName ? 'text-[#0b1c30] truncate' : 'text-[#3d4947] truncate'}>
                        {selectedTeacherName
                          ? selectedTeacherName
                          : teachersLoading
                          ? 'Memuat daftar guru...'
                          : '-- Pilih Nama Guru --'}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#00685f] shrink-0 transition-transform ${
                          teacherDropdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {teacherDropdownOpen && (
                      <div className="liquid-glass-strong rounded-2xl overflow-hidden z-30">
                        <div className="p-2.5 border-b border-white/60 bg-white/55 flex items-center gap-2">
                          <Search className="w-4 h-4 text-[#00685f] shrink-0" />
                          <input
                            type="text"
                            autoFocus
                            value={teacherSearchQuery}
                            onChange={(e) => setTeacherSearchQuery(e.target.value)}
                            placeholder="Cari nama guru..."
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
                                  onClick={() => handleSelectTeacherFromList(t)}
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
                              setSelectedTeacherEmail('');
                              setSelectedTeacherId('');
                              setTeacherDropdownOpen(false);
                              setTeacherSearchQuery('');
                              setSubmitError(null);
                            }}
                            className="w-full px-3.5 py-2.5 flex items-center gap-1.5 text-left text-xs font-extrabold text-[#00685f] bg-[#f8faf9] hover:bg-[#e6f4f1] cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Ketik Nama Manual (Belum Terdaftar)...</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {selectedTeacherName && (selectedTeacherEmail || selectedTeacherId) && (
                      <p className="text-[11px] font-medium text-[#3d4947]">
                        {selectedTeacherEmail ? `Email: ${selectedTeacherEmail}` : ''}
                        {selectedTeacherEmail && selectedTeacherId ? ' · ' : ''}
                        {selectedTeacherId ? `ID: ${selectedTeacherId}` : ''}
                      </p>
                    )}

                    {teachersError && (
                      <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                        <span className="font-bold">{teachersError}</span>
                        <button
                          type="button"
                          onClick={() => setTeachersRetryKey((k) => k + 1)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-extrabold text-amber-900 hover:bg-amber-100 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Coba Lagi</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <input
                    type="text"
                    value={customTeacherName}
                    onChange={(e) => setCustomTeacherName(e.target.value)}
                    placeholder="Ketik nama lengkap guru pelapor..."
                    className="w-full text-sm bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                  />
                )}
              </div>

              {/* 2. Peran Penginput */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#3d4947] block">
                  Peran Penginput <span className="text-rose-600">*</span>
                </label>
                <select
                  value={inputByRole}
                  onChange={(e) => setInputByRole(e.target.value as AttendanceInputRole)}
                  className="w-full text-sm bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                >
                  {ATTENDANCE_ROLE_OPTIONS.map((roleOpt) => (
                    <option key={roleOpt} value={roleOpt}>
                      {roleOpt}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* BAGIAN 2 - ABSENSI */}
          <section className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#00685f]">
                  Bagian 2
                </p>
                <h2 className="text-sm sm:text-base font-black text-[#0b1c30]">
                  Absensi Kelas / Rombel
                </h2>
              </div>
              {isGuruBkSession && assignedRombels.length > 0 && (
                <RombelScopeToggle
                  showAllSchoolStudents={showAllSchoolStudents}
                  onToggle={setShowAllSchoolStudents}
                  assignedRombels={assignedRombels}
                  assignedCount={assignedStudentsCount}
                  totalSchoolCount={students.length}
                  compact
                />
              )}
            </div>

            {/* 3. Tanggal Absensi & 4. Kelas / Rombel */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#3d4947] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#00685f]" />
                    <span>Tanggal Absensi</span>
                  </span>
                  <span className="text-[11px] font-extrabold text-[#00685f] tabular-nums">
                    {formatDateDDMMYYYY(absDate)}
                  </span>
                </label>
                <input
                  type="date"
                  value={absDate}
                  onChange={(e) => setAbsDate(e.target.value)}
                  required
                  className="w-full text-sm bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#3d4947] flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#00685f]" />
                  <span>Kelas / Rombel</span>
                </label>
                <select
                  value={absClass}
                  onChange={(e) => {
                    setAbsClass(e.target.value);
                    setStudentSearch('');
                  }}
                  required
                  className="w-full text-sm bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                >
                  {availableClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 5. Rekap Kecil */}
            <div className="grid grid-cols-5 gap-1.5 text-center">
              <div className="p-2 rounded-xl bg-emerald-50/75 backdrop-blur-sm border border-emerald-200/80">
                <p className="text-[10px] font-extrabold text-emerald-800">Hadir</p>
                <p className="text-sm font-black text-emerald-900 tabular-nums">{liveClassSummary.H}</p>
              </div>
              <div className="p-2 rounded-xl bg-amber-50/75 backdrop-blur-sm border border-amber-200/80">
                <p className="text-[10px] font-extrabold text-amber-800">Sakit</p>
                <p className="text-sm font-black text-amber-900 tabular-nums">{liveClassSummary.S}</p>
              </div>
              <div className="p-2 rounded-xl bg-blue-50/75 backdrop-blur-sm border border-blue-200/80">
                <p className="text-[10px] font-extrabold text-blue-800">Izin</p>
                <p className="text-sm font-black text-blue-900 tabular-nums">{liveClassSummary.I}</p>
              </div>
              <div className="p-2 rounded-xl bg-rose-50/75 backdrop-blur-sm border border-rose-200/80">
                <p className="text-[10px] font-extrabold text-rose-800">Alpa</p>
                <p className="text-sm font-black text-rose-900 tabular-nums">{liveClassSummary.A}</p>
              </div>
              <div className="p-2 rounded-xl bg-orange-50/75 backdrop-blur-sm border border-orange-200/80">
                <p className="text-[10px] font-extrabold text-orange-800">Telat</p>
                <p className="text-sm font-black text-orange-900 tabular-nums">{liveClassSummary.T}</p>
              </div>
            </div>

            {/* 6. Cari nama atau NISN siswa & 7. Tombol "Tandai Hadir Semua" */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Cari nama atau NISN siswa..."
                  className="w-full text-xs sm:text-sm pl-9 pr-3 py-2 bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 rounded-xl font-semibold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleMarkAllPresent}
                  disabled={allStudentsInClass.length === 0}
                  className="flex-1 sm:flex-none px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-extrabold cursor-pointer transition-colors disabled:opacity-50"
                >
                  Tandai Hadir Semua
                </button>
                {dirtyStudentIds.size > 0 && (
                  <button
                    type="button"
                    onClick={handleResetEdits}
                    className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#3d4947] text-xs font-bold flex items-center gap-1 cursor-pointer"
                    title="Batalkan pilihan yang belum dikirim"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#3d4947]">
              <span>Tap langsung Sakit / Izin / Alpa / Hadir / Telat di samping nama siswa.</span>
              <span className="tabular-nums">
                {studentsLoading
                  ? 'Memuat siswa...'
                  : `${filteredClassStudents.length} dari ${allStudentsInClass.length} siswa`}
              </span>
            </div>

            {/* 8. Daftar Siswa per Kelas */}
            <div className="border border-white/60 bg-white/40 backdrop-blur-sm rounded-2xl overflow-hidden">
              {studentsError && students.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
                  <p className="text-xs font-bold text-[#0b1c30]">{studentsError}</p>
                </div>
              ) : filteredClassStudents.length === 0 ? (
                <div className="p-8 text-center text-xs font-semibold text-[#3d4947]">
                  Tidak ada siswa yang cocok dengan pencarian di {absClass}.
                </div>
              ) : (
                <div className="divide-y divide-white/50">
                  {filteredClassStudents.map((st, idx) => {
                    const currentStatus = getStudentEffectiveStatus(st.id);
                    const currentNote = getStudentEffectiveNote(st.id);
                    const cloudRecord = cloudByStudentId.get(st.id);
                    const isDirty = dirtyStudentIds.has(st.id);
                    const isNoteOpen = expandedNoteStudentId === st.id;

                    const rowTint = isDirty
                      ? 'bg-[#e6f4f1]/60'
                      : currentStatus === 'Sakit'
                      ? 'bg-amber-50/50'
                      : currentStatus === 'Izin'
                      ? 'bg-blue-50/50'
                      : currentStatus === 'Alpa'
                      ? 'bg-rose-50/50'
                      : currentStatus === 'Terlambat'
                      ? 'bg-orange-50/50'
                      : 'bg-white/55';

                    return (
                      <div key={st.id} className={`p-3 sm:px-4 sm:py-3 transition-colors ${rowTint}`}>
                        <div className="flex items-center justify-between gap-2.5 sm:gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-xs font-black text-[#00685f] tabular-nums shrink-0">
                                {idx + 1}.
                              </span>
                              <p className="text-[13px] sm:text-sm font-extrabold text-[#0b1c30] leading-snug break-words">
                                {st.name}
                              </p>
                            </div>
                            <div className="text-[11px] font-medium text-[#3d4947] mt-0.5 pl-4 space-y-0.5">
                              <p className="truncate">
                                {st.nis ? `NISN ${st.nis}` : absClass}
                                {cloudRecord ? ` · Tercatat: ${cloudRecord.status} (${cloudRecord.inputBy})` : ''}
                                {isDirty ? ' · Diedit' : ''}
                              </p>
                              {currentNote && (
                                <p className="text-[#00685f] font-bold break-words">
                                  Ket: {currentNote}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="w-[174px] sm:w-auto shrink-0 grid grid-cols-3 sm:flex sm:items-center gap-1 sm:gap-1.5">
                            {(['Sakit', 'Izin', 'Alpa', 'Hadir', 'Terlambat'] as AttendanceStatusLabel[]).map((lbl) => {
                              const stMeta = STATUS_STYLE_MAP[lbl];
                              const active = currentStatus === lbl;
                              return (
                                <button
                                  key={lbl}
                                  type="button"
                                  onClick={() => handleTapStudentStatus(st, lbl)}
                                  aria-pressed={active}
                                  className={`min-h-[34px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 rounded-lg border text-[11px] sm:text-xs font-extrabold transition-all cursor-pointer active:scale-95 text-center ${
                                    active ? stMeta.active : stMeta.idle
                                  }`}
                                >
                                  {stMeta.short}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedNoteStudentId(isNoteOpen ? null : st.id)
                              }
                              title="Tambah atau ubah keterangan"
                              aria-label={`Keterangan untuk ${st.name}`}
                              className={`min-h-[34px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                                isNoteOpen || currentNote
                                  ? 'bg-[#00685f]/10 border-[#00685f]/40 text-[#00685f]'
                                  : 'bg-[#f8faf9] border-[#bcc9c6]/60 text-[#3d4947] hover:bg-gray-100'
                              }`}
                            >
                              <Edit3 className="w-3 h-3 shrink-0" />
                              <span>Ket</span>
                            </button>
                          </div>
                        </div>

                        {isNoteOpen && (
                          <div className="mt-2.5 pt-2.5 border-t border-gray-200/70 space-y-2">
                            <div className="flex flex-wrap gap-1.5">
                              {QUICK_NOTE_PRESETS.map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => handleChangeStudentNote(st, preset)}
                                  className="text-[11px] font-bold bg-[#f8faf9] hover:bg-[#e6f4f1] text-[#0b1c30] hover:text-[#00685f] px-2 py-1 rounded-lg border border-[#bcc9c6]/50 cursor-pointer transition-colors"
                                >
                                  +{preset}
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={currentNote}
                                onChange={(e) => handleChangeStudentNote(st, e.target.value)}
                                placeholder={`Keterangan untuk ${st.name}...`}
                                className="flex-1 text-xs bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2 px-3 font-medium text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                              />
                              <button
                                type="button"
                                onClick={() => setExpandedNoteStudentId(null)}
                                className="px-3 py-2 rounded-xl bg-[#00685f] text-white text-xs font-extrabold cursor-pointer shrink-0"
                              >
                                Selesai
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* BAGIAN 3 - JURNAL KEGIATAN (DI BAWAH ABSENSI, DALAM FORM YANG SAMA) */}
          <section className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3.5">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#00685f]">
                Bagian 3
              </p>
              <h2 className="text-sm sm:text-base font-black text-[#0b1c30] flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#00685f]" />
                <span>Jurnal Kegiatan</span>
              </h2>
              <p className="text-xs text-[#3d4947] mt-0.5">
                Catat kegiatan kelas atau piket hari ini untuk dikirim bersamaan dengan absensi.
              </p>
            </div>

            {/* 9. Judul Kegiatan */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#3d4947] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#00685f]" />
                <span>Judul Kegiatan</span>
              </label>
              <input
                type="text"
                value={jTitle}
                onChange={(e) => setJTitle(e.target.value)}
                placeholder="Contoh: Piket Pagi / KBM / Upacara / Ekstrakurikuler"
                className="w-full text-sm bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
              />
            </div>

            {/* 10. Jam Mulai - Jam Selesai */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#3d4947] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#00685f]" />
                  <span>Jam Mulai</span>
                </label>
                <input
                  type="time"
                  value={jStartTime}
                  onChange={(e) => setJStartTime(e.target.value)}
                  className="w-full text-sm bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#3d4947] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#00685f]" />
                  <span>Jam Selesai</span>
                </label>
                <input
                  type="time"
                  value={jEndTime}
                  onChange={(e) => setJEndTime(e.target.value)}
                  className="w-full text-sm bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                />
              </div>
            </div>

            {/* 11. Isi Jurnal / Kegiatan yang dilakukan */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#3d4947]">
                  Isi Jurnal / Kegiatan yang Dilakukan
                </label>
                <button
                  type="button"
                  onClick={handleInsertAbsentToJournal}
                  className="text-[11px] font-extrabold text-[#00685f] bg-[#e6f4f1]/85 hover:bg-[#d2ece6] px-2.5 py-1 rounded-lg cursor-pointer transition-colors"
                >
                  + Sisipkan Siswa Tidak Hadir
                </button>
              </div>
              <textarea
                rows={3}
                value={jDescription}
                onChange={(e) => setJDescription(e.target.value)}
                placeholder="Tuliskan kegiatan yang dilakukan, kondisi kelas, atau catatan penting untuk Guru BK..."
                className="w-full text-sm bg-white/65 backdrop-blur-sm border border-[#bcc9c6]/70 rounded-xl py-2.5 px-3 font-medium text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
              />
            </div>

            {/* 12. Foto Kegiatan (opsional) */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#3d4947] flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-[#00685f]" />
                <span>Foto Kegiatan (Opsional)</span>
              </label>

              {photoDataUrl ? (
                <div className="p-3 rounded-xl bg-[#f8faf9] border border-[#bcc9c6]/60 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={photoDataUrl}
                      alt={photoName || 'Foto kegiatan'}
                      className="w-14 h-14 object-cover rounded-lg border border-gray-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0b1c30] truncate">
                        {photoName || 'foto-kegiatan.jpg'}
                      </p>
                      <p className="text-[11px] text-[#3d4947]">Foto siap dikirim bersama jurnal</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoDataUrl('');
                      setPhotoName('');
                    }}
                    className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer shrink-0"
                    title="Hapus foto"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <label className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-dashed border-[#00685f]/40 bg-[#f8faf9] hover:bg-[#e6f4f1] text-xs font-bold text-[#00685f] cursor-pointer transition-colors">
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>{photoCompressing ? 'Memproses foto...' : 'Pilih / Ambil Foto Kegiatan'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoSelect}
                    disabled={photoCompressing}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </section>

          {submitError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {lastCombinedSuccess && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 flex items-start gap-2 shadow-2xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{lastCombinedSuccess}</span>
            </div>
          )}

          {/* Rekap Real-time Tersimpan di Cloud */}
          <section className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3">
            <div>
              <h3 className="text-sm font-black text-[#0b1c30]">
                Tercatat di Cloud Guru BK — {absClass} ({formatDateDDMMYYYY(absDate)})
              </h3>
              <p className="text-[11px] font-semibold text-[#3d4947]">
                {todayClassAttendances.length} siswa tercatat di koleksi absensi untuk tanggal &amp; kelas ini.
              </p>
            </div>

            {todayClassAttendances.length === 0 ? (
              <p className="text-xs text-[#3d4947] bg-white/50 backdrop-blur-sm border border-dashed border-[#bcc9c6]/60 rounded-2xl p-4 text-center font-medium">
                Belum ada kiriman absensi untuk {absClass} pada {formatDateDDMMYYYY(absDate)}.
              </p>
            ) : (
              <div className="divide-y divide-white/50 border border-white/60 bg-white/45 backdrop-blur-sm rounded-2xl overflow-hidden">
                {todayClassAttendances.map((item) => {
                  const stStyle = STATUS_STYLE_MAP[item.status] || STATUS_STYLE_MAP.Hadir;
                  return (
                    <div key={item.id} className="p-3 bg-white/55 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-extrabold text-[#0b1c30] break-words">
                          {item.studentName}
                        </p>
                        {item.note && (
                          <p className="text-xs text-[#3d4947] mt-0.5 break-words">
                            Ket: {item.note}
                          </p>
                        )}
                        <p className="text-[10px] font-semibold text-gray-500 mt-1">
                          Diinput oleh: <strong className="text-[#0b1c30]">{item.inputByName || item.inputBy}</strong> ({item.inputByRole})
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-black shrink-0 ${stStyle.badge}`}
                      >
                        {item.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* BAGIAN 4 - HANYA 1 TOMBOL KIRIM DI BAWAH */}
          <div className="fixed bottom-2.5 inset-x-2.5 sm:inset-x-4 z-30 pointer-events-none">
            <div className="max-w-3xl mx-auto pointer-events-auto liquid-glass-dock rounded-2xl p-2 sm:p-2.5">
              <button
                type="submit"
                disabled={isSubmitting || allStudentsInClass.length === 0}
                className="w-full py-3.5 px-4 liquid-glass-primary disabled:opacity-50 text-white font-black text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.99]"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>
                  {isSubmitting
                    ? 'Mengirim Absensi + Jurnal...'
                    : `Kirim Absensi + Jurnal (${allStudentsInClass.length} Siswa)`}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
