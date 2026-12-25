import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import { auth, db, waitForAnonymousAuth } from '../firebase';
import {
  AttendanceDoc,
  AttendanceInputRole,
  AttendanceStatusLabel,
  BKJournalEntry,
  Counselor,
  Student,
  StudentAttendance,
} from '../types';
import {
  ATTENDANCE_ROLE_OPTIONS,
  fetchAllSchoolStudentsSnapshot,
  formatClassLabelDisplay,
  normalizeAttendanceClassKey,
  normalizeAttendanceDateStr,
  resolveAttendanceTargetSchoolId,
  saveClassAttendancesToCloud,
  subscribeSchoolAttendances,
  toAttendanceCode,
} from '../utils/attendanceSync';
import { getValidatedSchoolIdentity, isValidSchoolId } from '../utils/schoolConfig';
import { saveToFirestore, setCloudCollectionData, getCloudCollectionData } from '../utils/firestoreSync';
import {
  compareClassNames,
  compareStudentNamesAZ,
  normalizeCanonicalClassName,
} from '../utils/classNormalizer';
import { useSchoolCustomClasses } from '../utils/schoolClasses';
import { resolveImmutableCounselorSchoolId } from '../utils/accessControl';
import { getDeletedIds } from '../utils/deletionTracker';
import { generateUniqueId } from '../utils/safeDelete';
import { showToast } from '../utils/toast';
import { formatIndonesianDate } from '../utils/pdfGenerator';
import {
  AlertCircle,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  FileText,
  Image as ImageIcon,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

interface WizardTeacherOption {
  id: string;
  name: string;
  role?: string;
  email?: string;
  nip?: string;
}

interface WizardPhotoItem {
  url: string;
  name: string;
}

export interface JurnalWizardPresetData {
  className?: string;
  topic?: string;
  subject?: string;
  startTime?: string;
  endTime?: string;
  period?: string;
  title?: string;
  description?: string;
  activityType?: BKJournalEntry['activityType'];
  target?: string;
  absentStudents?: string;
  status?: BKJournalEntry['status'];
}

interface JurnalWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeCounselor: Counselor;
  students: Student[];
  classList: string[];
  initialDate: string;
  daySchedules?: any[];
  editingEntry?: BKJournalEntry | null;
  presetData?: JurnalWizardPresetData | null;
  onSaved: (savedEntry: BKJournalEntry, savedAttendancesCount: number) => void;
}

const GUEST_USES_STORAGE_KEY = 'piket_guest_teacher_uses_v1';
const ALL_CLASSES_LABEL = 'Semua Kelas / Tanpa Kelas';

const STEP_META = [
  { step: 1, label: 'Identitas & Tanggal', short: 'Siapa yang Input' },
  { step: 2, label: 'Detail Kegiatan', short: 'Kegiatan Apa' },
  { step: 3, label: 'Isi Jurnal & Absensi', short: 'Isi Jurnal + Absensi' },
  { step: 4, label: 'Cek Ulang & Simpan', short: 'Cek Ulang & Kirim' },
] as const;

const ACTIVITY_TITLE_PRESETS: {
  label: string;
  activityType: BKJournalEntry['activityType'];
  defaultLocation: string;
}[] = [
  { label: 'Piket Pagi', activityType: 'Lain-lain', defaultLocation: 'Gerbang & Lingkungan Sekolah' },
  { label: 'KBM / Mengajar', activityType: 'Kegiatan Mengajar Mata Pelajaran', defaultLocation: 'Ruang Kelas' },
  { label: 'Upacara', activityType: 'Lain-lain', defaultLocation: 'Lapangan Upacara' },
  { label: 'Ekstrakurikuler', activityType: 'Lain-lain', defaultLocation: 'Lingkungan Sekolah' },
  { label: 'Konseling', activityType: 'Kasus Mendesak', defaultLocation: 'Ruang BK' },
  { label: 'Rapat', activityType: 'Rapat Koordinasi', defaultLocation: 'Ruang Guru / Aula' },
  { label: 'Layanan BK', activityType: 'Bimbingan Klasikal', defaultLocation: 'Ruang Kelas / Ruang BK' },
  { label: 'Lainnya', activityType: 'Lain-lain', defaultLocation: 'Lingkungan Sekolah' },
];

const ATTENDANCE_STATUS_STYLE: Record<
  AttendanceStatusLabel,
  { short: string; active: string; idle: string }
> = {
  Hadir: {
    short: 'Hadir',
    active: 'bg-emerald-600 text-white border-emerald-700 shadow-xs',
    idle: 'bg-emerald-50/80 text-emerald-900 border-emerald-200 hover:bg-emerald-100',
  },
  Sakit: {
    short: 'Sakit',
    active: 'bg-amber-500 text-white border-amber-600 shadow-xs',
    idle: 'bg-amber-50/80 text-amber-900 border-amber-200 hover:bg-amber-100',
  },
  Izin: {
    short: 'Izin',
    active: 'bg-blue-600 text-white border-blue-700 shadow-xs',
    idle: 'bg-blue-50/80 text-blue-900 border-blue-200 hover:bg-blue-100',
  },
  Alpa: {
    short: 'Alpa',
    active: 'bg-rose-600 text-white border-rose-700 shadow-xs',
    idle: 'bg-rose-50/80 text-rose-900 border-rose-200 hover:bg-rose-100',
  },
  Terlambat: {
    short: 'Telat',
    active: 'bg-orange-500 text-white border-orange-600 shadow-xs',
    idle: 'bg-orange-50/80 text-orange-900 border-orange-200 hover:bg-orange-100',
  },
};

const QUICK_NOTE_CHIPS = ['Surat Dokter', 'Izin Keluarga', 'Tanpa Kabar', 'Terlambat'];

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

function mapTitleToActivityType(titleText: string, presetLabel: string): BKJournalEntry['activityType'] {
  const foundPreset = ACTIVITY_TITLE_PRESETS.find((p) => p.label === presetLabel);
  if (foundPreset && presetLabel !== 'Lainnya') return foundPreset.activityType;
  const t = titleText.toLowerCase();
  if (t.includes('kbm') || t.includes('mengajar') || t.includes('mapel') || t.includes('praktikum')) {
    return 'Kegiatan Mengajar Mata Pelajaran';
  }
  if (t.includes('konseling') || t.includes('kasus') || t.includes('mediasi')) {
    return 'Kasus Mendesak';
  }
  if (t.includes('rapat') || t.includes('koordinasi')) {
    return 'Rapat Koordinasi';
  }
  if (t.includes('layanan bk') || t.includes('klasikal') || t.includes('bimbingan')) {
    return 'Bimbingan Klasikal';
  }
  if (t.includes('orang tua') || t.includes('wali murid')) {
    return 'Konsultasi Orang Tua';
  }
  return 'Lain-lain';
}

function readGuestTeacherUses(): Record<string, { name: string; count: number; schoolId?: string }> {
  try {
    const raw = localStorage.getItem(GUEST_USES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function recordGuestTeacherUse(name: string, schoolId: string) {
  const clean = name.trim();
  const key = `${schoolId}__${clean.toLowerCase()}`;
  const map = readGuestTeacherUses();
  const prev = map[key];
  const next = {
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

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format foto tidak valid'));
      img.onload = () => {
        const maxDim = 800;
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
        resolve(canvas.toDataURL('image/jpeg', 0.65));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export default function JurnalWizardModal({
  isOpen,
  onClose,
  activeCounselor,
  students,
  classList,
  initialDate,
  daySchedules = [],
  editingEntry = null,
  presetData = null,
  onSaved,
}: JurnalWizardModalProps) {
  const schoolValidation = useMemo(() => getValidatedSchoolIdentity(activeCounselor), [activeCounselor]);
  const schoolId = useMemo(
    () =>
      resolveAttendanceTargetSchoolId(
        resolveImmutableCounselorSchoolId(activeCounselor as any) ||
          schoolValidation.schoolId ||
          activeCounselor?.schoolId ||
          'sch_20320262'
      ),
    [activeCounselor, schoolValidation.schoolId]
  );
  const schoolName = schoolValidation.schoolName || activeCounselor?.schoolName || 'SMP N 2 Susukan';
  const { customClasses: schoolCustomClasses } = useSchoolCustomClasses(schoolId);

  // Wizard Step
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Student Directory (fetched directly from Firestore so Step 3 never renders 0 siswa when App.tsx is paginated)
  const [rosterStudents, setRosterStudents] = useState<Student[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState<string | null>(null);
  const [studentsRetryKey, setStudentsRetryKey] = useState(0);

  // Teacher Directory (same source & filtering as PiketPage / AbsensiSharePage)
  const [teachers, setTeachers] = useState<WizardTeacherOption[]>([]);
  const [teachersLoading, setTeachersLoading] = useState(true);
  const [teachersError, setTeachersError] = useState<string | null>(null);
  const [teachersRetryKey, setTeachersRetryKey] = useState(0);
  const [guestUsesVersion, setGuestUsesVersion] = useState(0);

  // Step 1 State: Siapa yang Input
  const [useCustomTeacher, setUseCustomTeacher] = useState(false);
  const [selectedTeacherName, setSelectedTeacherName] = useState('');
  const [customTeacherName, setCustomTeacherName] = useState('');
  const [selectedTeacherEmail, setSelectedTeacherEmail] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [teacherDropdownOpen, setTeacherDropdownOpen] = useState(false);
  const [teacherSearchQuery, setTeacherSearchQuery] = useState('');
  const [inputByRole, setInputByRole] = useState<AttendanceInputRole>('Guru BK');
  const [activityDate, setActivityDate] = useState(initialDate || getTodayYMD());

  // Step 2 State: Kegiatan Apa
  const [selectedPresetLabel, setSelectedPresetLabel] = useState('');
  const [title, setTitle] = useState('');
  const [activityType, setActivityType] = useState<BKJournalEntry['activityType']>('Bimbingan Klasikal');
  const [selectedClass, setSelectedClass] = useState(ALL_CLASSES_LABEL);
  const [startTime, setStartTime] = useState('07:30');
  const [endTime, setEndTime] = useState('08:50');
  const [location, setLocation] = useState('');

  // Step 3 State: Isi Jurnal + Absensi (Opsional)
  const [description, setDescription] = useState('');
  const [isGeneratingNarasi, setIsGeneratingNarasi] = useState(false);
  const [photos, setPhotos] = useState<WizardPhotoItem[]>([]);
  const [photoCompressing, setPhotoCompressing] = useState(false);
  const [absentStudentsNote, setAbsentStudentsNote] = useState('');
  const [status, setStatus] = useState<BKJournalEntry['status']>('Selesai');
  const [includeAttendance, setIncludeAttendance] = useState(false);
  const [attendanceClassOverride, setAttendanceClassOverride] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttendanceStatusLabel>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [expandedNoteStudentId, setExpandedNoteStudentId] = useState<string | null>(null);
  const [cloudAttendances, setCloudAttendances] = useState<AttendanceDoc[]>([]);

  // Camera state for Step 3
  const [showCamera, setShowCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Submit State
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Load Firestore school students whenever modal opens (merges sch_20320123 -> sch_20320262 cleanly)
  useEffect(() => {
    if (!isOpen || !isValidSchoolId(schoolId)) return;
    let active = true;
    setStudentsLoading(true);
    setStudentsError(null);
    fetchAllSchoolStudentsSnapshot(schoolId)
      .then((res) => {
        if (!active) return;
        setRosterStudents(res.students);
        setStudentsError(null);
      })
      .catch((err: any) => {
        if (!active) return;
        console.warn('[JurnalWizardModal] gagal memuat siswa:', err);
        setStudentsError(err?.message || 'Gagal memuat data siswa sekolah.');
      })
      .finally(() => {
        if (active) setStudentsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, schoolId, studentsRetryKey]);

  // Merged deduplicated students (Firestore snapshot + props.students)
  const effectiveStudents = useMemo(() => {
    const byId = new Map<string, Student>();
    const seenKeyToId = new Map<string, string>();
    const deletedSet = new Set(getDeletedIds());

    const pushSt = (st: Student) => {
      if (!st || !st.id || (st as any).isDeleted === true || deletedSet.has(String(st.id))) return;
      const canonicalCls = normalizeCanonicalClassName(st.class || (st as any).kelas || (st as any).className || '');
      const normalizedSt: Student = {
        ...st,
        schoolId,
        class: canonicalCls ? `Kelas ${canonicalCls}` : st.class || 'Kelas -',
      };
      const cleanNisn = String(normalizedSt.nisn || normalizedSt.nis || '').trim().replace(/^'+/, '');
      const nisnKey = cleanNisn && cleanNisn !== '-' && cleanNisn.length >= 4 ? `nisn:${cleanNisn}` : '';
      const normName = String(normalizedSt.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const normCls = normalizeAttendanceClassKey(normalizedSt.class);
      const nameClsKey = normName ? `nc:${normName}::${normCls}` : '';

      const existingId =
        (byId.has(normalizedSt.id) ? normalizedSt.id : '') ||
        (nisnKey && seenKeyToId.get(nisnKey)) ||
        (nameClsKey && seenKeyToId.get(nameClsKey)) ||
        '';
      if (existingId) return;

      byId.set(normalizedSt.id, normalizedSt);
      if (nisnKey) seenKeyToId.set(nisnKey, normalizedSt.id);
      if (nameClsKey) seenKeyToId.set(nameClsKey, normalizedSt.id);
    };

    rosterStudents.forEach(pushSt);
    (students || []).forEach(pushSt);
    return Array.from(byId.values()).sort(compareStudentNamesAZ);
  }, [rosterStudents, students, schoolId]);

  const classStudentCounts = useMemo(() => {
    const counts = new Map<string, number>();
    effectiveStudents.forEach((s) => {
      const k = normalizeAttendanceClassKey(s.class);
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    });
    return counts;
  }, [effectiveStudents]);

  // Sorted classes strictly from this school's real students, classList prop, and admin-created classes
  const sortedClasses = useMemo(() => {
    const byKey = new Map<string, string>();
    const addCls = (raw: string) => {
      const canonical = normalizeCanonicalClassName(raw);
      const key = normalizeAttendanceClassKey(canonical || raw);
      if (!key) return;
      if (/^(10|11|12|X|XI|XII)/i.test(canonical || raw)) return;
      if (!byKey.has(key)) {
        byKey.set(key, canonical ? `Kelas ${canonical}` : formatClassLabelDisplay(raw));
      }
    };
    (schoolCustomClasses || []).forEach((c) => addCls(c.label));
    (classList || []).forEach(addCls);
    effectiveStudents.forEach((s) => {
      if (s.class) addCls(s.class);
    });
    return Array.from(byKey.values()).sort(compareClassNames);
  }, [schoolCustomClasses, classList, effectiveStudents]);

  // Reset & hydrate whenever wizard opens
  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setErrors({});
    setTeacherDropdownOpen(false);
    setTeacherSearchQuery('');
    setStudentSearch('');
    setExpandedNoteStudentId(null);

    if (editingEntry) {
      const existingName = editingEntry.inputByName || editingEntry.inputBy || activeCounselor?.name || '';
      setUseCustomTeacher(false);
      setSelectedTeacherName(existingName);
      setCustomTeacherName('');
      setSelectedTeacherEmail(editingEntry.inputByEmail || '');
      setSelectedTeacherId(editingEntry.inputByTeacherId || '');
      const mappedRole = mapTeacherRoleToInputRole(editingEntry.inputByRole || activeCounselor?.role);
      setInputByRole(mappedRole || 'Guru BK');
      setActivityDate(editingEntry.date || initialDate || getTodayYMD());

      setSelectedPresetLabel('');
      setTitle(editingEntry.title || '');
      setActivityType(editingEntry.activityType || 'Bimbingan Klasikal');

      const matchedCls = sortedClasses.find(
        (c) => normalizeAttendanceClassKey(c) === normalizeAttendanceClassKey(editingEntry.target || '')
      );
      setSelectedClass(matchedCls || ALL_CLASSES_LABEL);
      setStartTime(editingEntry.startTime || '07:30');
      setEndTime(editingEntry.endTime || '08:50');
      setLocation(editingEntry.location || '');

      setDescription(editingEntry.description || '');
      const initialPhotos: WizardPhotoItem[] =
        Array.isArray(editingEntry.proofPhotos) && editingEntry.proofPhotos.length > 0
          ? editingEntry.proofPhotos
          : editingEntry.proofPhotoUrl
            ? [{ url: editingEntry.proofPhotoUrl, name: editingEntry.proofPhotoName || 'foto-kegiatan.jpg' }]
            : [];
      setPhotos(initialPhotos);
      setAbsentStudentsNote(editingEntry.absentStudents || '');
      setStatus(editingEntry.status || 'Selesai');
      setIncludeAttendance(false);
      setAttendanceClassOverride(matchedCls || sortedClasses[0] || '');
      setDraftStatuses({});
      setDraftNotes({});
      return;
    }

    if (presetData) {
      setUseCustomTeacher(false);
      setSelectedTeacherName('');
      setCustomTeacherName('');
      setSelectedTeacherEmail('');
      setSelectedTeacherId('');
      setInputByRole(mapTeacherRoleToInputRole(activeCounselor?.role) || 'Guru BK');
      setActivityDate(initialDate || getTodayYMD());

      const matchedCls = sortedClasses.find(
        (c) => normalizeAttendanceClassKey(c) === normalizeAttendanceClassKey(presetData.className || presetData.target || '')
      );
      const presetTitleVal =
        presetData.title ||
        presetData.subject ||
        (presetData.className ? `Bimbingan Klasikal - ${presetData.className}` : '');
      setSelectedPresetLabel(presetTitleVal ? 'Layanan BK' : '');
      setTitle(presetTitleVal);
      setActivityType(presetData.activityType || 'Bimbingan Klasikal');
      setSelectedClass(matchedCls || ALL_CLASSES_LABEL);
      setStartTime(presetData.startTime || '07:30');
      setEndTime(presetData.endTime || '08:50');
      setLocation(matchedCls ? `Ruang ${matchedCls}` : '');

      let desc = presetData.description || '';
      if (!desc && presetTitleVal) {
        const periodText = presetData.period ? ` (${presetData.period})` : '';
        const timeText =
          presetData.startTime && presetData.endTime
            ? ` jam ${presetData.startTime} - ${presetData.endTime} WIB`
            : '';
        desc = presetData.topic
          ? `Pelaksanaan ${presetTitleVal}${periodText}${timeText} di ${presetData.className || 'kelas'}.\nCatatan Materi / Topik: ${presetData.topic}`
          : `Pelaksanaan ${presetTitleVal} tatap muka${periodText}${timeText} di ${presetData.className || 'kelas'}.`;
      }
      setDescription(desc);
      setPhotos([]);
      setAbsentStudentsNote(presetData.absentStudents || '');
      setStatus(presetData.status || 'Selesai');
      setIncludeAttendance(false);
      setAttendanceClassOverride(matchedCls || sortedClasses[0] || '');
      setDraftStatuses({});
      setDraftNotes({});
      return;
    }

    // Fresh entry
    setUseCustomTeacher(false);
    setSelectedTeacherName('');
    setCustomTeacherName('');
    setSelectedTeacherEmail('');
    setSelectedTeacherId('');
    setInputByRole(mapTeacherRoleToInputRole(activeCounselor?.role) || 'Guru BK');
    setActivityDate(initialDate || getTodayYMD());

    setSelectedPresetLabel('');
    setTitle('');
    setActivityType('Bimbingan Klasikal');
    setSelectedClass(ALL_CLASSES_LABEL);
    setStartTime('07:30');
    setEndTime('08:50');
    setLocation('');

    setDescription('');
    setPhotos([]);
    setAbsentStudentsNote('');
    setStatus('Selesai');
    setIncludeAttendance(false);
    setAttendanceClassOverride(sortedClasses[0] || '');
    setDraftStatuses({});
    setDraftNotes({});
  }, [isOpen, editingEntry, presetData, initialDate]);

  // Clean up camera stream when closed/unmounted
  useEffect(() => {
    if (!isOpen && cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      setCameraStream(null);
      setShowCamera(false);
    }
    return () => {
      if (cameraStream) {
        cameraStream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [isOpen, cameraStream]);

  // Load Firestore `teachers` collection identically to PiketPage / AbsensiSharePage
  useEffect(() => {
    if (!isOpen) return;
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
      const list: WizardTeacherOption[] = [];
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
          const matchesSchool = docSchoolId === schoolId || docSchoolIds.includes(schoolId);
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

    getDocs(teachersCol)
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
        console.warn('[JurnalWizardModal] getDocs teachers error:', err?.message || err);
        setTeachersLoading(false);
        setTeachersError('Gagal memuat daftar guru. Cek koneksi / Firestore Rules.');
      });

    return () => {
      active = false;
      clearTimeout(timeoutId);
    };
  }, [isOpen, teachersRetryKey, schoolId]);

  // Subscribe cloud attendances for Step 3 sync
  useEffect(() => {
    if (!isOpen) return;
    const unsub = subscribeSchoolAttendances(schoolId, (docs) => {
      setCloudAttendances(docs);
    });
    return () => unsub();
  }, [isOpen, schoolId]);

  // Merged teacher dropdown options
  const dropdownTeachers = useMemo(() => {
    const merged = [...teachers];
    const seen = new Set(teachers.map((t) => t.name.trim().toLowerCase()));
    const guestUses = readGuestTeacherUses();
    Object.entries(guestUses).forEach(([rawKey, entry]) => {
      if (!entry || entry.count < 3 || !entry.name) return;
      const entrySchool = entry.schoolId || 'sch_20320262';
      if (entrySchool !== schoolId) return;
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
  }, [teachers, guestUsesVersion, schoolId]);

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
    return useCustomTeacher ? customTeacherName.trim() : selectedTeacherName.trim();
  }, [useCustomTeacher, customTeacherName, selectedTeacherName]);

  // Effective class for Step 3 attendance
  const effectiveAttendanceClass = useMemo(() => {
    if (selectedClass && selectedClass !== ALL_CLASSES_LABEL) return selectedClass;
    if (attendanceClassOverride) return attendanceClassOverride;
    return sortedClasses[0] || '';
  }, [selectedClass, attendanceClassOverride, sortedClasses]);

  const effectiveAttendanceClassDisplay = useMemo(
    () => (effectiveAttendanceClass ? formatClassLabelDisplay(effectiveAttendanceClass) : 'Kelas'),
    [effectiveAttendanceClass]
  );

  const attendanceStudentsInClass = useMemo(() => {
    if (!effectiveAttendanceClass) return [];
    const targetKey = normalizeAttendanceClassKey(effectiveAttendanceClass);
    return effectiveStudents
      .filter((s) => normalizeAttendanceClassKey(s.class) === targetKey && s.isDeleted !== true)
      .sort(compareStudentNamesAZ);
  }, [effectiveStudents, effectiveAttendanceClass]);

  const filteredAttendanceStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return attendanceStudentsInClass;
    return attendanceStudentsInClass.filter(
      (s) => s.name.toLowerCase().includes(q) || (s.nisn || s.nis || '').toLowerCase().includes(q)
    );
  }, [attendanceStudentsInClass, studentSearch]);

  const cloudAttendanceLookup = useMemo(() => {
    const targetDate = normalizeAttendanceDateStr(activityDate);
    const targetClassKey = normalizeAttendanceClassKey(effectiveAttendanceClass);
    const byId = new Map<string, AttendanceDoc>();
    const byNisn = new Map<string, AttendanceDoc>();
    cloudAttendances
      .filter(
        (d) =>
          !d.isDeleted &&
          normalizeAttendanceDateStr(d.date) === targetDate &&
          normalizeAttendanceClassKey(d.className || d.classId) === targetClassKey
      )
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
      .forEach((docItem) => {
        if (docItem.studentId && !byId.has(docItem.studentId)) {
          byId.set(docItem.studentId, docItem);
        }
        const docNisn = String(docItem.nis || (docItem as any).nisn || '').trim();
        if (docNisn && docNisn !== '-' && !byNisn.has(docNisn)) {
          byNisn.set(docNisn, docItem);
        }
      });
    return { byId, byNisn };
  }, [cloudAttendances, activityDate, effectiveAttendanceClass]);

  const findCloudAttendanceForStudent = (stId: string): AttendanceDoc | undefined => {
    const direct = cloudAttendanceLookup.byId.get(stId);
    if (direct) return direct;
    const stu = attendanceStudentsInClass.find((s) => s.id === stId);
    const stNisn = String(stu?.nisn || stu?.nis || '').trim();
    if (stNisn && stNisn !== '-') {
      return cloudAttendanceLookup.byNisn.get(stNisn);
    }
    return undefined;
  };

  const getStudentEffectiveStatus = (studentId: string): AttendanceStatusLabel => {
    if (draftStatuses[studentId]) return draftStatuses[studentId];
    const cloudDoc = findCloudAttendanceForStudent(studentId);
    if (cloudDoc) return cloudDoc.status;
    return 'Hadir';
  };

  const getStudentEffectiveNote = (studentId: string): string => {
    if (studentId in draftNotes) return draftNotes[studentId];
    return findCloudAttendanceForStudent(studentId)?.note || '';
  };

  const attendanceSummary = useMemo(() => {
    let H = 0;
    let S = 0;
    let I = 0;
    let A = 0;
    let T = 0;
    attendanceStudentsInClass.forEach((st) => {
      const s = getStudentEffectiveStatus(st.id);
      if (s === 'Sakit') S++;
      else if (s === 'Izin') I++;
      else if (s === 'Alpa') A++;
      else if (s === 'Terlambat') T++;
      else H++;
    });
    return {
      total: attendanceStudentsInClass.length,
      H,
      S,
      I,
      A,
      T,
    };
  }, [attendanceStudentsInClass, draftStatuses, cloudAttendanceLookup]);

  const handleSelectTeacher = (teacher: WizardTeacherOption) => {
    setSelectedTeacherName(teacher.name);
    setSelectedTeacherEmail(teacher.email || '');
    setSelectedTeacherId(teacher.id || '');
    setUseCustomTeacher(false);
    setTeacherDropdownOpen(false);
    setTeacherSearchQuery('');
    setErrors((prev) => {
      const next = { ...prev };
      delete next.reporter;
      return next;
    });
    const mapped = mapTeacherRoleToInputRole(teacher.role);
    if (mapped) {
      setInputByRole(mapped);
    }
  };

  const handleUseCurrentCounselor = () => {
    const counselorName = (activeCounselor?.name || '').trim();
    if (!counselorName) return;
    const matched = dropdownTeachers.find(
      (t) => t.name.trim().toLowerCase() === counselorName.toLowerCase()
    );
    if (matched) {
      handleSelectTeacher(matched);
      return;
    }
    setUseCustomTeacher(false);
    setSelectedTeacherName(counselorName);
    setSelectedTeacherEmail(activeCounselor?.email || '');
    setSelectedTeacherId(activeCounselor?.id || '');
    const mapped = mapTeacherRoleToInputRole(activeCounselor?.role);
    if (mapped) setInputByRole(mapped);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.reporter;
      return next;
    });
  };

  const handleSelectPresetChip = (preset: (typeof ACTIVITY_TITLE_PRESETS)[number]) => {
    setSelectedPresetLabel(preset.label);
    if (preset.label !== 'Lainnya') {
      const clsSuffix =
        selectedClass && selectedClass !== ALL_CLASSES_LABEL ? ` - ${selectedClass}` : '';
      setTitle(`${preset.label}${clsSuffix}`);
      if (!location.trim()) {
        setLocation(
          selectedClass && selectedClass !== ALL_CLASSES_LABEL
            ? selectedClass
            : preset.defaultLocation
        );
      }
    }
    setActivityType(preset.activityType);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.title;
      return next;
    });
  };

  const handleApplyScheduleItem = (sch: any) => {
    let sTime = '07:30';
    let eTime = '08:50';
    if (sch.timeRange) {
      const parts = sch.timeRange.split('-').map((p: string) => p.trim());
      if (parts.length === 2 && parts[0] && parts[1]) {
        sTime = parts[0];
        eTime = parts[1];
      }
    }
    setStartTime(sTime);
    setEndTime(eTime);
    setActivityType('Bimbingan Klasikal');
    setSelectedPresetLabel('Layanan BK');
    const matchedCls = sortedClasses.find(
      (c) => normalizeAttendanceClassKey(c) === normalizeAttendanceClassKey(sch.className || '')
    );
    setSelectedClass(matchedCls || ALL_CLASSES_LABEL);
    setTitle(sch.subject || `Bimbingan Klasikal - ${sch.className}`);
    setLocation(sch.room || sch.className || 'Ruang Kelas');
    if (!description.trim()) {
      setDescription(
        `Pelaksanaan KBM / Bimbingan Klasikal (${sch.period || 'Jam KBM'}) pukul ${sTime} - ${eTime} WIB di ${sch.className}.\nMateri / Topik: ${sch.subject || 'Bimbingan Klasikal'}.`
      );
    }
    setErrors({});
    showToast(`Jadwal ${sch.className} diterapkan`, 'info');
  };

  const handleSmartGenerateNarasi = async () => {
    if (!title.trim()) {
      setErrors((prev) => ({
        ...prev,
        description: 'Isi Judul Kegiatan di Langkah 2 terlebih dahulu atau tulis manual di bawah.',
      }));
      return;
    }
    setIsGeneratingNarasi(true);
    const targetStr =
      selectedClass && selectedClass !== ALL_CLASSES_LABEL ? selectedClass : 'peserta didik';
    try {
      const response = await fetch('/api/gemini/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'journal_narration',
          title,
          activityType,
          target: targetStr,
        }),
      });
      if (response.ok) {
        const data = await response.json();
        if (data.success && data.narration) {
          const finalNarration =
            typeof data.narration === 'string'
              ? data.narration
              : data.narration?.narration || String(data.narration);
          setDescription(finalNarration);
          setErrors((prev) => {
            const next = { ...prev };
            delete next.description;
            return next;
          });
          setIsGeneratingNarasi(false);
          return;
        }
      }
    } catch {}

    const locText = location.trim() ? ` di ${location.trim()}` : '';
    const fallback = `Pelaksanaan kegiatan "${title.trim()}" untuk ${targetStr}${locText} pukul ${startTime} - ${endTime} WIB. Kegiatan berjalan tertib dan kondusif dengan keterlibatan aktif peserta, serta dicatat tindak lanjut pendampingan siswa sesuai kebutuhan.`;
    setDescription(fallback);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.description;
      return next;
    });
    setIsGeneratingNarasi(false);
  };

  const handleMultiPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) {
      showToast('Pilih file gambar (JPG/PNG).', 'error');
      return;
    }
    const remainingSlots = Math.max(0, 4 - photos.length);
    if (remainingSlots === 0) {
      showToast('Maksimal 4 foto per jurnal.', 'info');
      return;
    }
    const chosen = files.slice(0, remainingSlots);
    setPhotoCompressing(true);
    try {
      const compressedItems: WizardPhotoItem[] = [];
      for (const file of chosen) {
        const url = await compressImageToDataUrl(file);
        compressedItems.push({ url, name: file.name });
      }
      setPhotos((prev) => [...prev, ...compressedItems]);
      showToast(`${compressedItems.length} foto ditambahkan.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal memproses foto.', 'error');
    } finally {
      setPhotoCompressing(false);
      e.target.value = '';
    }
  };

  const startCamera = async () => {
    if (photos.length >= 4) {
      showToast('Maksimal 4 foto per jurnal.', 'info');
      return;
    }
    setShowCamera(true);
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play();
      }
    } catch {
      setCameraError('Gagal mengakses kamera. Pastikan izin kamera diberikan.');
    }
  };

  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      setCameraStream(null);
    }
    setShowCamera(false);
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    try {
      const rawW = videoRef.current.videoWidth || 640;
      const rawH = videoRef.current.videoHeight || 480;
      const maxDim = 800;
      let w = rawW;
      let h = rawH;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(videoRef.current, 0, 0, w, h);
        const url = canvas.toDataURL('image/jpeg', 0.65);
        const name = `Kamera_${activityDate}_${photos.length + 1}.jpg`;
        setPhotos((prev) => [...prev, { url, name }]);
        stopCamera();
      }
    } catch {
      setCameraError('Gagal mengambil gambar dari kamera.');
    }
  };

  const handleMarkAllPresent = () => {
    const next: Record<string, AttendanceStatusLabel> = { ...draftStatuses };
    attendanceStudentsInClass.forEach((st) => {
      next[st.id] = 'Hadir';
    });
    setDraftStatuses(next);
    showToast(`Semua ${attendanceStudentsInClass.length} siswa ${effectiveAttendanceClass} ditandai Hadir.`, 'info');
  };

  // Per-step validation
  const validateStep = (targetStep: 1 | 2 | 3): boolean => {
    const nextErrors: Record<string, string> = {};

    if (targetStep === 1) {
      if (!activeReporterName) {
        nextErrors.reporter = useCustomTeacher
          ? 'Nama pelapor wajib diisi.'
          : 'Pilih nama guru dari daftar atau klik "+ Ketik Nama Manual".';
      }
      if (!inputByRole) {
        nextErrors.role = 'Pilih peran penginput.';
      }
      if (!activityDate) {
        nextErrors.date = 'Tanggal kegiatan wajib dipilih.';
      }
    }

    if (targetStep === 2) {
      if (!title.trim()) {
        nextErrors.title = 'Judul kegiatan wajib diisi atau dipilih.';
      }
      if (!startTime || !endTime) {
        nextErrors.time = 'Jam mulai dan jam selesai wajib diisi.';
      } else if (endTime < startTime) {
        nextErrors.time = 'Jam selesai tidak boleh lebih awal dari jam mulai.';
      }
    }

    if (targetStep === 3) {
      if (!description.trim()) {
        nextErrors.description = 'Isi jurnal / apa yang dilakukan wajib diisi.';
      }
      if (includeAttendance && !effectiveAttendanceClass) {
        nextErrors.attendance = 'Pilih kelas untuk menyimpan absensi.';
      }
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleNext = () => {
    if (step === 1 && !validateStep(1)) return;
    if (step === 2 && !validateStep(2)) return;
    if (step === 3 && !validateStep(3)) return;
    if (step < 4) {
      setStep((s) => (s + 1) as 1 | 2 | 3 | 4);
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBack = () => {
    setErrors({});
    if (step > 1) {
      setStep((s) => (s - 1) as 1 | 2 | 3 | 4);
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      onClose();
    }
  };

  const jumpToStep = (targetStep: 1 | 2 | 3) => {
    setErrors({});
    setStep(targetStep);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitFinal = async () => {
    if (!validateStep(1)) {
      setStep(1);
      return;
    }
    if (!validateStep(2)) {
      setStep(2);
      return;
    }
    if (!validateStep(3)) {
      setStep(3);
      return;
    }

    setIsSubmitting(true);
    try {
      await waitForAnonymousAuth(2000).catch(() => null);
      const nowIso = new Date().toISOString();
      const cleanName = activeReporterName;
      const targetStr =
        selectedClass && selectedClass !== ALL_CLASSES_LABEL ? selectedClass : ALL_CLASSES_LABEL;
      const resolvedActivityType =
        activityType || mapTitleToActivityType(title.trim(), selectedPresetLabel);

      // Compute absent summary string if attendance is included
      let computedAbsentText = absentStudentsNote.trim();
      let savedAttendanceCount = 0;

      if (includeAttendance && effectiveAttendanceClass && attendanceStudentsInClass.length > 0) {
        const nonPresent = attendanceStudentsInClass
          .filter((st) => getStudentEffectiveStatus(st.id) !== 'Hadir')
          .map((st) => {
            const stLabel = getStudentEffectiveStatus(st.id);
            const noteStr = getStudentEffectiveNote(st.id).trim();
            return `${st.name} (${stLabel}${noteStr ? ` - ${noteStr}` : ''})`;
          });
        computedAbsentText =
          nonPresent.length > 0
            ? nonPresent.join(', ')
            : `Nihil (Semua ${attendanceStudentsInClass.length} siswa hadir)`;
      }

      const journalId = editingEntry?.id || generateUniqueId('j');
      const normalizedDate = normalizeAttendanceDateStr(activityDate) || getTodayYMD();
      const firstPhoto = photos[0];

      const savedEntry: BKJournalEntry & Record<string, any> = {
        ...(editingEntry || {}),
        id: journalId,
        schoolId,
        schoolName,
        date: normalizedDate,
        tanggal: normalizedDate,
        startTime,
        endTime,
        activityType: resolvedActivityType,
        title: title.trim(),
        judul: title.trim(),
        description: description.trim(),
        isi: description.trim(),
        target: targetStr,
        kelas: targetStr,
        location: location.trim() || undefined,
        status,
        counselorId: editingEntry?.counselorId || activeCounselor?.id || 'c1',
        inputBy: cleanName,
        inputByName: cleanName,
        inputByRole,
        ...(useCustomTeacher || !selectedTeacherEmail ? {} : { inputByEmail: selectedTeacherEmail }),
        ...(useCustomTeacher || !selectedTeacherId ? {} : { inputByTeacherId: selectedTeacherId }),
        source: editingEntry?.source || 'manual_wizard',
        ...(computedAbsentText ? { absentStudents: computedAbsentText } : {}),
        ...(photos.length > 0
          ? {
              proofPhotos: photos,
              proofPhotoUrl: firstPhoto.url,
              proofPhotoName: firstPhoto.name,
            }
          : {
              proofPhotos: undefined,
              proofPhotoUrl: undefined,
              proofPhotoName: undefined,
            }),
        createdAt: editingEntry?.createdAt || nowIso,
        updatedAt: nowIso,
        isDeleted: false,
      };

      const writePromises: Promise<any>[] = [
        setDoc(doc(db, 'daily_journals', journalId), savedEntry, { merge: true }).catch(() => {}),
        setDoc(doc(db, 'journals', journalId), savedEntry, { merge: true }).catch(() => {}),
        setDoc(doc(db, 'jurnal_kegiatan', journalId), savedEntry, { merge: true }).catch(() => {}),
        setDoc(
          doc(db, 'schools', schoolId, 'daily_journals', journalId),
          savedEntry,
          { merge: true }
        ).catch(() => {}),
      ];

      // Save to bk_daily_journals cloud store helper too
      saveToFirestore('bk_daily_journals', savedEntry, schoolId);

      // Save Attendance if enabled
      if (includeAttendance && effectiveAttendanceClass && attendanceStudentsInClass.length > 0) {
        const recordsToSave: StudentAttendance[] = attendanceStudentsInClass.map((st) => ({
          studentId: st.id,
          studentName: st.name,
          nisn: st.nisn || st.nis || '',
          nis: st.nisn || st.nis || '',
          status: toAttendanceCode(getStudentEffectiveStatus(st.id)),
          notes: getStudentEffectiveNote(st.id).trim(),
        }));
        savedAttendanceCount = recordsToSave.length;

        writePromises.push(
          saveClassAttendancesToCloud({
            schoolId,
            date: normalizedDate,
            classId: effectiveAttendanceClass,
            records: recordsToSave,
            inputBy: cleanName,
            inputByName: cleanName,
            inputByRole,
            inputByEmail: useCustomTeacher ? undefined : selectedTeacherEmail || undefined,
            inputByTeacherId: useCustomTeacher ? undefined : selectedTeacherId || undefined,
          })
        );
      }

      await Promise.all(writePromises);

      // Update class teaching progress if specific class was selected
      if (selectedClass && selectedClass !== ALL_CLASSES_LABEL) {
        const progressItem = {
          id: selectedClass,
          className: selectedClass,
          lastDate: normalizedDate,
          lastTopic: title.trim(),
          notes: description.trim(),
          updatedAt: nowIso,
        };
        const curList = getCloudCollectionData<any>('bk_class_teaching_progress', schoolId);
        const nextList = [
          progressItem,
          ...curList.filter((p: any) => p && p.className !== selectedClass && p.id !== selectedClass),
        ];
        setCloudCollectionData('bk_class_teaching_progress', nextList, schoolId);
        saveToFirestore('bk_class_teaching_progress', progressItem, schoolId);
      }

      // Guest teacher tracking
      const existsInTeachers = teachers.some(
        (t) => t.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (!existsInTeachers && cleanName) {
        const guestEntry = recordGuestTeacherUse(cleanName, schoolId);
        setGuestUsesVersion((v) => v + 1);
        if (guestEntry.count >= 3 && auth.currentUser) {
          const guestDocId = `tch_guest_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          setDoc(doc(db, 'teachers', guestDocId), {
            id: guestDocId,
            name: guestEntry.name,
            nip: '',
            subject: inputByRole,
            phone: '',
            isActive: true,
            source: 'auto_guest_3x',
            createdAt: nowIso,
            schoolId,
            schoolName,
            isDeleted: false,
          }).catch(() => {});
        }
      }

      onSaved(savedEntry, savedAttendanceCount);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan jurnal.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const currentStepInfo = STEP_META[step - 1];
  const progressPercent = (step / 4) * 100;

  return (
    <div
      className="fixed inset-0 z-[85] bg-[#0b1c30]/50 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="jurnal-wizard-title"
    >
      <div className="w-full h-[100dvh] sm:h-auto sm:max-h-[92vh] sm:max-w-3xl liquid-canvas-bg sm:rounded-3xl shadow-2xl border border-white/70 dark:border-white/15 flex flex-col overflow-hidden">
        {/* Top Progress Header — using <div> instead of <header> to avoid index.css mobile height rule */}
        <div
          role="banner"
          className="liquid-glass-strong border-b border-white/60 dark:border-white/10 px-4 sm:px-6 pt-3.5 pb-3.5 shrink-0 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-bold text-[#00685f] tabular-nums">
                <span>Langkah {step} dari 4</span>
                <span aria-hidden="true">·</span>
                <span>{currentStepInfo.short}</span>
              </div>
              <h2
                id="jurnal-wizard-title"
                className="text-base sm:text-lg font-extrabold text-[#0b1c30] truncate mt-0.5"
              >
                {editingEntry ? `Ubah Jurnal: ${currentStepInfo.label}` : currentStepInfo.label}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Wizard"
              className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl liquid-glass-btn text-[#3d4947] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Linear Progress Bar + Step Labels */}
          <div className="space-y-1.5">
            <div className="w-full h-2 bg-white/65 dark:bg-slate-800/70 border border-white/60 dark:border-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#007b70] to-[#14b8a6] rounded-full transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <div className="grid grid-cols-4 gap-1 text-[10px] sm:text-[11px] font-bold">
              {STEP_META.map((item) => {
                const isDone = step > item.step;
                const isCurrent = step === item.step;
                return (
                  <div
                    key={item.step}
                    className={`truncate ${
                      isCurrent
                        ? 'text-[#00685f]'
                        : isDone
                          ? 'text-emerald-700'
                          : 'text-gray-400'
                    }`}
                  >
                    {item.step}. {item.short}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Scrollable Step Content */}
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
          {/* ================= LANGKAH 1: SIAPA YANG INPUT ================= */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#00685f]" />
                    <h3 className="text-sm font-extrabold text-[#0b1c30]">
                      Identitas Pelapor & Tanggal Kegiatan
                    </h3>
                  </div>
                  {activeCounselor?.name && (
                    <button
                      type="button"
                      onClick={handleUseCurrentCounselor}
                      className="text-xs font-bold text-[#00685f] bg-[#e6f4f1] hover:bg-emerald-100 px-3 py-1.5 rounded-xl border border-[#00685f]/20 transition-colors cursor-pointer"
                    >
                      Pakai Nama Saya ({activeCounselor.name})
                    </button>
                  )}
                </div>

                {/* Nama Pelapor / Penginput */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#0b1c30]">
                      Nama Pelapor / Penginput <span className="text-rose-600">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setUseCustomTeacher((v) => !v);
                        setTeacherDropdownOpen(false);
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.reporter;
                          return next;
                        });
                      }}
                      className="text-xs font-bold text-[#00685f] hover:underline cursor-pointer"
                    >
                      {useCustomTeacher ? '← Pilih dari Daftar Guru' : '+ Ketik Nama Manual'}
                    </button>
                  </div>

                  {!useCustomTeacher ? (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setTeacherDropdownOpen((o) => !o)}
                        className={`w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border rounded-xl text-sm font-semibold text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          errors.reporter
                            ? 'border-rose-400 bg-rose-50/40'
                            : 'border-[#bcc9c6]/60 hover:border-[#00685f]'
                        }`}
                      >
                        <span className={selectedTeacherName ? 'text-[#0b1c30] font-bold' : 'text-gray-400'}>
                          {selectedTeacherName || '-- Pilih Nama Guru --'}
                        </span>
                        <ChevronDown className="w-4 h-4 text-gray-500 shrink-0" />
                      </button>

                      {teacherDropdownOpen && (
                        <div className="mt-1.5 liquid-glass-strong rounded-2xl overflow-hidden z-20 relative">
                          <div className="p-2 border-b border-white/60 flex items-center gap-2 bg-white/50">
                            <Search className="w-4 h-4 text-gray-400 shrink-0" />
                            <input
                              type="text"
                              value={teacherSearchQuery}
                              onChange={(e) => setTeacherSearchQuery(e.target.value)}
                              placeholder="Cari nama guru / mapel..."
                              autoFocus
                              className="w-full text-sm bg-transparent focus:outline-none text-[#0b1c30] font-medium"
                            />
                            {teacherSearchQuery && (
                              <button
                                type="button"
                                onClick={() => setTeacherSearchQuery('')}
                                className="text-gray-400 hover:text-gray-600 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="max-h-56 overflow-y-auto divide-y divide-gray-100">
                            {teachersLoading ? (
                              <div className="p-4 text-center text-xs text-gray-500 font-semibold flex items-center justify-center gap-2">
                                <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#00685f]" />
                                <span>Memuat daftar guru...</span>
                              </div>
                            ) : teachersError && dropdownTeachers.length === 0 ? (
                              <div className="p-3 text-center space-y-2">
                                <p className="text-xs text-rose-600 font-semibold">{teachersError}</p>
                                <button
                                  type="button"
                                  onClick={() => setTeachersRetryKey((k) => k + 1)}
                                  className="px-3 py-1 bg-rose-50 text-rose-700 rounded-lg text-xs font-bold cursor-pointer"
                                >
                                  Coba Lagi
                                </button>
                              </div>
                            ) : filteredDropdownTeachers.length === 0 ? (
                              <div className="p-3 text-center space-y-2">
                                <p className="text-xs text-gray-500 font-semibold">
                                  Nama guru tidak ditemukan di daftar.
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setUseCustomTeacher(true);
                                    setCustomTeacherName(teacherSearchQuery.trim());
                                    setTeacherDropdownOpen(false);
                                  }}
                                  className="px-3 py-1.5 bg-[#e6f4f1] text-[#00685f] rounded-lg text-xs font-bold cursor-pointer"
                                >
                                  + Ketik Nama Manual
                                </button>
                              </div>
                            ) : (
                              filteredDropdownTeachers.map((t) => {
                                const active =
                                  selectedTeacherName.trim().toLowerCase() === t.name.trim().toLowerCase();
                                return (
                                  <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => handleSelectTeacher(t)}
                                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[#e6f4f1]/70 transition-colors cursor-pointer ${
                                      active ? 'bg-[#e6f4f1]' : ''
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <p className="text-sm font-bold text-[#0b1c30] truncate">{t.name}</p>
                                      {(t.role || t.email) && (
                                        <p className="text-[11px] text-[#3d4947] truncate">
                                          {[t.role, t.email].filter(Boolean).join(' · ')}
                                        </p>
                                      )}
                                    </div>
                                    {active && <Check className="w-4 h-4 text-[#00685f] shrink-0" />}
                                  </button>
                                );
                              })
                            )}
                          </div>

                          <div className="p-2 border-t border-gray-100 bg-gray-50 flex justify-between items-center">
                            <button
                              type="button"
                              onClick={() => {
                                setUseCustomTeacher(true);
                                setTeacherDropdownOpen(false);
                              }}
                              className="text-xs font-bold text-[#00685f] hover:underline cursor-pointer"
                            >
                              + Ketik Nama Manual
                            </button>
                            <button
                              type="button"
                              onClick={() => setTeacherDropdownOpen(false)}
                              className="text-xs font-bold text-gray-500 hover:text-gray-700 cursor-pointer"
                            >
                              Tutup
                            </button>
                          </div>
                        </div>
                      )}

                      {selectedTeacherEmail && (
                        <p className="text-[11px] text-[#00685f] font-semibold mt-1">
                          Email terdeteksi: {selectedTeacherEmail}
                        </p>
                      )}
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={customTeacherName}
                      onChange={(e) => {
                        setCustomTeacherName(e.target.value);
                        if (e.target.value.trim()) {
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.reporter;
                            return next;
                          });
                        }
                      }}
                      placeholder="Ketik nama lengkap pelapor / guru..."
                      className={`w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border rounded-xl text-sm font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f] ${
                        errors.reporter ? 'border-rose-400 bg-rose-50/40' : 'border-[#bcc9c6]/60'
                      }`}
                    />
                  )}

                  {errors.reporter && (
                    <p className="text-xs font-semibold text-rose-600">{errors.reporter}</p>
                  )}
                </div>

                {/* Peran Penginput */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#0b1c30] block">
                    Peran Penginput <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={inputByRole}
                    onChange={(e) => setInputByRole(e.target.value as AttendanceInputRole)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border border-[#bcc9c6]/60 rounded-xl text-sm font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  >
                    {ATTENDANCE_ROLE_OPTIONS.map((roleOpt) => (
                      <option key={roleOpt} value={roleOpt}>
                        {roleOpt}
                      </option>
                    ))}
                  </select>
                  {errors.role && <p className="text-xs font-semibold text-rose-600">{errors.role}</p>}
                </div>

                {/* Tanggal Kegiatan */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#0b1c30]">
                      Tanggal Kegiatan <span className="text-rose-600">*</span>
                    </label>
                    {activityDate && (
                      <span className="text-xs font-bold text-[#00685f] tabular-nums">
                        {formatDateDDMMYYYY(activityDate)} · {formatIndonesianDate(activityDate)}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <Calendar className="w-4 h-4" />
                    </span>
                    <input
                      type="date"
                      value={activityDate}
                      onChange={(e) => {
                        setActivityDate(e.target.value);
                        if (e.target.value) {
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.date;
                            return next;
                          });
                        }
                      }}
                      className={`w-full min-h-[44px] pl-10 pr-3.5 py-2.5 bg-gray-50 border rounded-xl text-sm font-bold text-[#0b1c30] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#00685f] ${
                        errors.date ? 'border-rose-400 bg-rose-50/40' : 'border-[#bcc9c6]/60'
                      }`}
                    />
                  </div>
                  {errors.date && <p className="text-xs font-semibold text-rose-600">{errors.date}</p>}
                </div>
              </div>
            </div>
          )}

          {/* ================= LANGKAH 2: KEGIATAN APA ================= */}
          {step === 2 && (
            <div className="space-y-4">
              {daySchedules.length > 0 && (
                <div className="liquid-hero-teal rounded-3xl p-3.5 space-y-2">
                  <p className="text-xs font-extrabold text-[#00685f] flex items-center gap-1.5">
                    <Clock className="w-4 h-4" />
                    <span>Isi Cepat dari Jadwal Terjadwal ({daySchedules.length}):</span>
                  </p>
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {daySchedules.map((sch: any, idx: number) => (
                      <button
                        key={sch.id || idx}
                        type="button"
                        onClick={() => handleApplyScheduleItem(sch)}
                        className="px-3 py-2 liquid-glass-btn rounded-xl text-left shrink-0 cursor-pointer transition-colors"
                      >
                        <p className="text-xs font-extrabold text-[#00685f]">
                          {sch.className} · {sch.timeRange || '07:30 - 08:50'}
                        </p>
                        <p className="text-[11px] text-[#3d4947] truncate max-w-[180px]">
                          {sch.subject || 'Bimbingan Klasikal'}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#00685f]" />
                  <h3 className="text-sm font-extrabold text-[#0b1c30]">Detail Kegiatan</h3>
                </div>

                {/* Preset Jenis Judul + Text Input Judul Kegiatan */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-[#0b1c30] block">
                    Judul Kegiatan <span className="text-rose-600">*</span>
                  </label>

                  <div className="flex flex-wrap gap-1.5">
                    {ACTIVITY_TITLE_PRESETS.map((preset) => {
                      const active = selectedPresetLabel === preset.label;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => handleSelectPresetChip(preset)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#00685f] text-white border-[#00685f]'
                              : 'bg-gray-50 text-[#3d4947] border-[#bcc9c6]/60 hover:bg-[#e6f4f1] hover:text-[#00685f]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="text"
                    value={title}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTitle(val);
                      setActivityType(mapTitleToActivityType(val, selectedPresetLabel));
                      if (val.trim()) {
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.title;
                          return next;
                        });
                      }
                    }}
                    placeholder="Contoh: Piket Pagi, KBM Matematika, Bimbingan Klasikal Kelas 8A..."
                    className={`w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border rounded-xl text-sm font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f] ${
                      errors.title ? 'border-rose-400 bg-rose-50/40' : 'border-[#bcc9c6]/60'
                    }`}
                  />
                  {errors.title && <p className="text-xs font-semibold text-rose-600">{errors.title}</p>}
                </div>

                {/* Kelas / Rombel yang Terkait */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#0b1c30] block">
                    Kelas / Rombel yang Terkait
                  </label>
                  <select
                    value={selectedClass}
                    onChange={(e) => {
                      const cls = e.target.value;
                      setSelectedClass(cls);
                      if (cls !== ALL_CLASSES_LABEL) {
                        setAttendanceClassOverride(cls);
                      }
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border border-[#bcc9c6]/60 rounded-xl text-sm font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  >
                    <option value={ALL_CLASSES_LABEL}>{ALL_CLASSES_LABEL}</option>
                    {sortedClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Jam Mulai - Jam Selesai */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#0b1c30] block">
                    Jam Mulai - Jam Selesai <span className="text-rose-600">*</span>
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <span className="text-[11px] font-semibold text-[#3d4947]">Jam Mulai</span>
                      <input
                        type="time"
                        value={startTime}
                        onChange={(e) => {
                          setStartTime(e.target.value);
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.time;
                            return next;
                          });
                        }}
                        className={`w-full min-h-[44px] px-3 py-2 bg-gray-50 border rounded-xl text-sm font-bold text-[#0b1c30] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#00685f] ${
                          errors.time ? 'border-rose-400 bg-rose-50/40' : 'border-[#bcc9c6]/60'
                        }`}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-semibold text-[#3d4947]">Jam Selesai</span>
                      <input
                        type="time"
                        value={endTime}
                        onChange={(e) => {
                          setEndTime(e.target.value);
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.time;
                            return next;
                          });
                        }}
                        className={`w-full min-h-[44px] px-3 py-2 bg-gray-50 border rounded-xl text-sm font-bold text-[#0b1c30] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#00685f] ${
                          errors.time ? 'border-rose-400 bg-rose-50/40' : 'border-[#bcc9c6]/60'
                        }`}
                      />
                    </div>
                  </div>
                  {errors.time && <p className="text-xs font-semibold text-rose-600">{errors.time}</p>}
                </div>

                {/* Tempat / Lokasi */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#0b1c30] block">
                    Tempat / Lokasi
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <MapPin className="w-4 h-4" />
                    </span>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="Contoh: Lapangan / Kelas 7A / Ruang BK"
                      className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 bg-gray-50 border border-[#bcc9c6]/60 rounded-xl text-sm font-semibold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= LANGKAH 3: ISI JURNAL + ABSENSI (OPSIONAL) ================= */}
          {step === 3 && (
            <div className="space-y-4">
              {/* Isi Jurnal */}
              <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-bold text-[#0b1c30]">
                    Isi Jurnal / Apa yang Dilakukan <span className="text-rose-600">*</span>
                  </label>
                  <button
                    type="button"
                    disabled={isGeneratingNarasi}
                    onClick={handleSmartGenerateNarasi}
                    className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-800 border border-amber-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${isGeneratingNarasi ? 'animate-spin' : ''}`} />
                    <span>{isGeneratingNarasi ? 'Menyusun...' : 'Bantu Susun Narasi'}</span>
                  </button>
                </div>

                <textarea
                  rows={5}
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    if (e.target.value.trim()) {
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.description;
                        return next;
                      });
                    }
                  }}
                  placeholder="Tulis apa yang dilakukan, hasil, dan tindak lanjut..."
                  className={`w-full px-3.5 py-3 bg-gray-50 border rounded-xl text-sm font-medium text-[#0b1c30] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#00685f] ${
                    errors.description ? 'border-rose-400 bg-rose-50/40' : 'border-[#bcc9c6]/60'
                  }`}
                />
                {errors.description && (
                  <p className="text-xs font-semibold text-rose-600">{errors.description}</p>
                )}

                <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                  <label className="text-xs font-bold text-[#3d4947]">Status Pelaksanaan</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as BKJournalEntry['status'])}
                    className="min-h-[40px] px-3 py-1.5 bg-gray-50 border border-[#bcc9c6]/60 rounded-xl text-xs font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  >
                    <option value="Selesai">Selesai</option>
                    <option value="Perlu Tindak Lanjut">Perlu Tindak Lanjut</option>
                    <option value="Dalam Proses">Dalam Proses</option>
                  </select>
                </div>
              </div>

              {/* Foto Kegiatan (Multiple) */}
              <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Camera className="w-4 h-4 text-[#00685f]" />
                    <span className="text-xs font-bold text-[#0b1c30]">
                      Foto Kegiatan (Opsional, maks. 4 foto)
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[#3d4947] tabular-nums">
                    {photos.length}/4
                  </span>
                </div>

                {photos.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {photos.map((item, idx) => (
                      <div
                        key={`${item.name}-${idx}`}
                        className="relative rounded-xl overflow-hidden border border-[#bcc9c6]/50 bg-gray-50 aspect-square"
                      >
                        <img
                          src={item.url}
                          alt={item.name}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                        <button
                          type="button"
                          onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Hapus foto"
                          className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-md cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {showCamera ? (
                  <div className="relative bg-black rounded-xl overflow-hidden border border-gray-300">
                    {cameraError ? (
                      <div className="p-4 text-center text-xs text-rose-400 font-semibold space-y-2">
                        <AlertCircle className="w-6 h-6 mx-auto" />
                        <p>{cameraError}</p>
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="px-3 py-1.5 bg-white text-[#0b1c30] rounded-lg text-xs font-bold cursor-pointer"
                        >
                          Tutup Kamera
                        </button>
                      </div>
                    ) : (
                      <>
                        <video ref={videoRef} playsInline className="w-full h-56 object-cover" />
                        <div className="absolute bottom-3 inset-x-0 flex justify-center gap-2 px-4">
                          <button
                            type="button"
                            onClick={capturePhoto}
                            className="bg-[#00685f] hover:bg-[#005049] text-white px-4 py-2 rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center gap-1.5"
                          >
                            <Camera className="w-4 h-4" />
                            <span>Ambil Foto</span>
                          </button>
                          <button
                            type="button"
                            onClick={stopCamera}
                            className="bg-gray-800/80 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-md cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  photos.length < 4 && (
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={startCamera}
                        className="min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 border border-dashed border-[#bcc9c6] bg-gray-50 hover:bg-[#e6f4f1]/60 hover:border-[#00685f] rounded-xl text-xs font-bold text-[#0b1c30] transition-colors cursor-pointer"
                      >
                        <Camera className="w-4 h-4 text-[#00685f]" />
                        <span>Kamera</span>
                      </button>

                      <label className="min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 border border-dashed border-[#bcc9c6] bg-gray-50 hover:bg-[#e6f4f1]/60 hover:border-[#00685f] rounded-xl text-xs font-bold text-[#0b1c30] transition-colors cursor-pointer">
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={handleMultiPhotoChange}
                          className="sr-only"
                        />
                        <ImageIcon className="w-4 h-4 text-[#00685f]" />
                        <span>{photoCompressing ? 'Memproses...' : 'Unggah Foto'}</span>
                      </label>
                    </div>
                  )
                )}
              </div>

              {/* Apakah kegiatan ini sekaligus absensi? */}
              <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#00685f]" />
                    <span className="text-sm font-extrabold text-[#0b1c30]">
                      Apakah kegiatan ini sekaligus absensi?
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:w-48">
                    <button
                      type="button"
                      onClick={() => setIncludeAttendance(true)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                        includeAttendance
                          ? 'bg-[#00685f] text-white border-[#00685f]'
                          : 'bg-gray-50 text-[#3d4947] border-[#bcc9c6]/60 hover:bg-gray-100'
                      }`}
                    >
                      Ya
                    </button>
                    <button
                      type="button"
                      onClick={() => setIncludeAttendance(false)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                        !includeAttendance
                          ? 'bg-[#0b1c30] text-white border-[#0b1c30]'
                          : 'bg-gray-50 text-[#3d4947] border-[#bcc9c6]/60 hover:bg-gray-100'
                      }`}
                    >
                      Tidak
                    </button>
                  </div>
                </div>

                {includeAttendance && (
                  <div className="space-y-3 pt-2 border-t border-gray-100">
                    {/* Class picker if step 2 had Semua Kelas */}
                    {selectedClass === ALL_CLASSES_LABEL && (
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-[#0b1c30] block">
                          Pilih Kelas untuk Absensi
                        </label>
                        {sortedClasses.length === 0 ? (
                          <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
                            Belum ada data kelas atau siswa di sekolah ini. Tambahkan siswa di menu Data Siswa atau buat kelas di Pengaturan Kelas.
                          </p>
                        ) : (
                          <select
                            value={effectiveAttendanceClass}
                            onChange={(e) => setAttendanceClassOverride(e.target.value)}
                            className="w-full min-h-[44px] px-3 py-2 bg-gray-50 border border-[#bcc9c6]/60 rounded-xl text-sm font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                          >
                            {sortedClasses.map((cls) => {
                              const cnt = classStudentCounts.get(normalizeAttendanceClassKey(cls)) || 0;
                              return (
                                <option key={cls} value={cls}>
                                  {formatClassLabelDisplay(cls)}{effectiveStudents.length > 0 ? ` (${cnt} siswa)` : ''}
                                </option>
                              );
                            })}
                          </select>
                        )}
                      </div>
                    )}

                    {/* Summary & Tandai Hadir Semua */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#f8faf9] p-3 rounded-xl border border-[#bcc9c6]/40">
                      <div className="text-xs font-bold text-[#0b1c30] tabular-nums">
                        <span>{effectiveAttendanceClassDisplay}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{studentsLoading && attendanceStudentsInClass.length === 0 ? 'Memuat...' : `${attendanceSummary.total} siswa`}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="text-emerald-700">H {attendanceSummary.H}</span>
                        <span aria-hidden="true"> / </span>
                        <span className="text-amber-700">S {attendanceSummary.S}</span>
                        <span aria-hidden="true"> / </span>
                        <span className="text-blue-700">I {attendanceSummary.I}</span>
                        <span aria-hidden="true"> / </span>
                        <span className="text-rose-700">A {attendanceSummary.A}</span>
                        <span aria-hidden="true"> / </span>
                        <span className="text-orange-700">T {attendanceSummary.T}</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleMarkAllPresent}
                        disabled={attendanceStudentsInClass.length === 0}
                        className="px-3 py-1.5 bg-[#e6f4f1] hover:bg-emerald-100 disabled:opacity-50 text-[#00685f] rounded-xl text-xs font-extrabold transition-colors cursor-pointer shrink-0"
                      >
                        Tandai Hadir Semua
                      </button>
                    </div>

                    {/* Search Student */}
                    <div className="relative">
                      <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={studentSearch}
                        onChange={(e) => setStudentSearch(e.target.value)}
                        placeholder="Cari nama atau NISN siswa..."
                        className="w-full min-h-[40px] pl-9 pr-3 py-2 bg-gray-50 border border-[#bcc9c6]/60 rounded-xl text-xs font-semibold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                      />
                    </div>

                    {/* Student Roster */}
                    {studentsLoading && attendanceStudentsInClass.length === 0 ? (
                      <div className="py-6 text-center space-y-2">
                        <RefreshCw className="w-5 h-5 mx-auto text-[#00685f] animate-spin" />
                        <p className="text-xs font-bold text-[#3d4947]">
                          Memuat data siswa {effectiveAttendanceClassDisplay}...
                        </p>
                      </div>
                    ) : studentsError && effectiveStudents.length === 0 ? (
                      <div className="py-5 text-center space-y-2 bg-rose-50/70 rounded-xl border border-rose-200 px-3">
                        <p className="text-xs font-bold text-rose-800">{studentsError}</p>
                        <button
                          type="button"
                          onClick={() => setStudentsRetryKey((k) => k + 1)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-bold cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Muat Ulang Siswa</span>
                        </button>
                      </div>
                    ) : filteredAttendanceStudents.length === 0 ? (
                      <p className="text-xs text-gray-500 font-semibold py-4 text-center">
                        {studentSearch.trim()
                          ? `Tidak ada siswa bernama "${studentSearch.trim()}" di ${effectiveAttendanceClassDisplay}.`
                          : `Belum ada data siswa di ${effectiveAttendanceClassDisplay}.`}
                      </p>
                    ) : (
                      <div className="divide-y divide-white/50 border border-white/60 bg-white/45 backdrop-blur-sm rounded-2xl overflow-hidden max-h-72 overflow-y-auto">
                        {filteredAttendanceStudents.map((st, idx) => {
                          const currentStatus = getStudentEffectiveStatus(st.id);
                          const currentNote = getStudentEffectiveNote(st.id);
                          const isNoteOpen = expandedNoteStudentId === st.id || Boolean(currentNote);

                          return (
                            <div key={st.id} className="p-2.5 sm:p-3 bg-white/60 space-y-2">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs sm:text-sm font-bold text-[#0b1c30] truncate">
                                    <span className="text-gray-400 tabular-nums mr-1.5">{idx + 1}.</span>
                                    {st.name}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-1 shrink-0">
                                  {(
                                    ['Hadir', 'Sakit', 'Izin', 'Alpa', 'Terlambat'] as AttendanceStatusLabel[]
                                  ).map((stOpt) => {
                                    const isActive = currentStatus === stOpt;
                                    const sty = ATTENDANCE_STATUS_STYLE[stOpt];
                                    return (
                                      <button
                                        key={stOpt}
                                        type="button"
                                        onClick={() =>
                                          setDraftStatuses((prev) => ({ ...prev, [st.id]: stOpt }))
                                        }
                                        className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                          isActive ? sty.active : sty.idle
                                        }`}
                                      >
                                        {sty.short}
                                      </button>
                                    );
                                  })}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedNoteStudentId((prev) => (prev === st.id ? null : st.id))
                                    }
                                    className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                      isNoteOpen
                                        ? 'bg-[#0b1c30] text-white border-[#0b1c30]'
                                        : 'bg-gray-50 text-[#3d4947] border-gray-200 hover:bg-gray-100'
                                    }`}
                                  >
                                    Ket
                                  </button>
                                </div>
                              </div>

                              {isNoteOpen && (
                                <div className="space-y-1.5 pt-1">
                                  <input
                                    type="text"
                                    value={currentNote}
                                    onChange={(e) =>
                                      setDraftNotes((prev) => ({ ...prev, [st.id]: e.target.value }))
                                    }
                                    placeholder={`Keterangan untuk ${st.name}...`}
                                    className="w-full px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-medium text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                                  />
                                  <div className="flex flex-wrap gap-1">
                                    {QUICK_NOTE_CHIPS.map((chip) => (
                                      <button
                                        key={chip}
                                        type="button"
                                        onClick={() =>
                                          setDraftNotes((prev) => ({ ...prev, [st.id]: chip }))
                                        }
                                        className="px-2 py-0.5 bg-gray-100 hover:bg-[#e6f4f1] text-[10px] font-bold text-[#3d4947] rounded-md cursor-pointer"
                                      >
                                        +{chip}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {errors.attendance && (
                      <p className="text-xs font-semibold text-rose-600">{errors.attendance}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= LANGKAH 4: CEK ULANG & KIRIM ================= */}
          {step === 4 && (
            <div className="space-y-3.5">
              {/* Summary Card 1: Pelapor & Tanggal */}
              <div className="liquid-glass rounded-3xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 border-b border-white/60 pb-2">
                  <span className="text-xs font-extrabold text-[#00685f]">1. Identitas & Tanggal</span>
                  <button
                    type="button"
                    onClick={() => jumpToStep(1)}
                    className="flex items-center gap-1 text-xs font-bold text-[#00685f] hover:underline cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-gray-400 font-semibold block">Pelapor</span>
                    <span className="font-bold text-[#0b1c30]">{activeReporterName}</span>
                  </div>
                  <div>
                    <span className="text-gray-400 font-semibold block">Peran</span>
                    <span className="font-bold text-[#0b1c30]">{inputByRole}</span>
                  </div>
                  <div>
                    <span className="text-gray-400 font-semibold block">Tanggal</span>
                    <span className="font-bold text-[#0b1c30] tabular-nums">
                      {formatDateDDMMYYYY(activityDate)} ({formatIndonesianDate(activityDate)})
                    </span>
                  </div>
                </div>
              </div>

              {/* Summary Card 2: Detail Kegiatan */}
              <div className="liquid-glass rounded-3xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 border-b border-white/60 pb-2">
                  <span className="text-xs font-extrabold text-[#00685f]">2. Detail Kegiatan</span>
                  <button
                    type="button"
                    onClick={() => jumpToStep(2)}
                    className="flex items-center gap-1 text-xs font-bold text-[#00685f] hover:underline cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div>
                    <span className="text-gray-400 font-semibold block">Judul Kegiatan</span>
                    <span className="text-sm font-extrabold text-[#0b1c30]">{title}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <div>
                      <span className="text-gray-400 font-semibold block">Kelas / Rombel</span>
                      <span className="font-bold text-[#0b1c30]">{selectedClass}</span>
                    </div>
                    <div>
                      <span className="text-gray-400 font-semibold block">Jam</span>
                      <span className="font-bold text-[#0b1c30] tabular-nums">
                        {startTime} - {endTime} WIB
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 font-semibold block">Lokasi</span>
                      <span className="font-bold text-[#0b1c30]">{location.trim() || '-'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Summary Card 3: Isi Jurnal, Foto & Rekap Absensi */}
              <div className="liquid-glass rounded-3xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 border-b border-white/60 pb-2">
                  <span className="text-xs font-extrabold text-[#00685f]">3. Isi Jurnal & Absensi</span>
                  <button
                    type="button"
                    onClick={() => jumpToStep(3)}
                    className="flex items-center gap-1 text-xs font-bold text-[#00685f] hover:underline cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>

                <div className="text-xs space-y-2">
                  <div>
                    <span className="text-gray-400 font-semibold block mb-0.5">Isi Jurnal ({status})</span>
                    <p className="text-[#0b1c30] font-medium whitespace-pre-wrap leading-relaxed bg-[#f8faf9] p-3 rounded-xl border border-gray-100">
                      {description}
                    </p>
                  </div>

                  {photos.length > 0 && (
                    <div>
                      <span className="text-gray-400 font-semibold block mb-1">
                        Foto Kegiatan ({photos.length})
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {photos.map((p, idx) => (
                          <img
                            key={idx}
                            src={p.url}
                            alt={p.name}
                            className="w-16 h-16 rounded-xl object-cover border border-gray-200"
                            referrerPolicy="no-referrer"
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-1">
                    <span className="text-gray-400 font-semibold block mb-1">Rekap Absensi</span>
                    {includeAttendance && effectiveAttendanceClass ? (
                      <div className="bg-[#e6f4f1] border border-[#00685f]/20 p-3 rounded-xl text-xs font-bold text-[#0b1c30] tabular-nums">
                        <p>
                          {effectiveAttendanceClassDisplay}: {attendanceSummary.total} siswa — Hadir{' '}
                          {attendanceSummary.H}, Sakit {attendanceSummary.S}, Izin{' '}
                          {attendanceSummary.I}, Alpa {attendanceSummary.A}, Telat{' '}
                          {attendanceSummary.T}
                        </p>
                        <p className="text-[11px] font-semibold text-[#00685f] mt-0.5">
                          Absensi dan jurnal akan disimpan sekaligus dalam 1 klik.
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs font-semibold text-gray-500">
                        Tanpa input absensi siswa.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Bottom Footer Bar — Always Above BottomNavBar */}
        <div className="liquid-glass-dock border-t border-white/70 dark:border-white/10 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={handleBack}
            disabled={isSubmitting}
            className="min-h-[44px] px-4 py-2.5 liquid-glass-btn text-[#0b1c30] rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{step === 1 ? 'Batal' : 'Kembali'}</span>
          </button>

          {step < 4 ? (
            <button
              type="button"
              onClick={handleNext}
              className="min-h-[44px] px-5 py-2.5 liquid-glass-primary text-white rounded-xl text-xs sm:text-sm font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Lanjut</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmitFinal}
              disabled={isSubmitting}
              className="min-h-[44px] px-5 py-2.5 liquid-glass-primary disabled:opacity-60 text-white rounded-xl text-xs sm:text-sm font-extrabold flex items-center gap-2 transition-colors cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Simpan Jurnal</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
