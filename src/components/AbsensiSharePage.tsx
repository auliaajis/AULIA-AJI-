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
import { db, waitForAnonymousAuth } from '../firebase';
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
import { SCHOOLS_BY_SLUG, getSchoolFromSlug } from './PiketPage';
import { showToast } from '../utils/toast';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  FileText,
  RotateCcw,
  Search,
  Send,
  UserCheck,
  Users,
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
}

const SHARE_REPORTER_STORAGE_KEY = 'sikap_absensi_share_reporter_v1';

function getTodayYMD(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function readSavedReporter(): { name: string; role: AttendanceInputRole } {
  try {
    const raw = localStorage.getItem(SHARE_REPORTER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        name: String(parsed?.name || '').trim(),
        role: (ATTENDANCE_ROLE_OPTIONS.includes(parsed?.role)
          ? parsed.role
          : 'Wali Kelas') as AttendanceInputRole,
      };
    }
  } catch {}
  return { name: '', role: 'Wali Kelas' };
}

function saveReporterPref(name: string, role: AttendanceInputRole) {
  try {
    localStorage.setItem(SHARE_REPORTER_STORAGE_KEY, JSON.stringify({ name, role }));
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

const JOURNAL_ACTIVITY_TYPES: BKJournalEntry['activityType'][] = [
  'Kegiatan Mengajar Mata Pelajaran',
  'Bimbingan Klasikal',
  'Konsultasi Orang Tua',
  'Rapat Koordinasi',
  'Kasus Mendesak',
  'Administrasi BK',
  'Lain-lain',
];

export default function AbsensiSharePage({ schoolSlug }: AbsensiSharePageProps) {
  const [activeMode, setActiveMode] = useState<'absensi' | 'jurnal'>('absensi');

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

  // School Roster & Teachers
  const [students, setStudents] = useState<ShareStudentOption[]>([]);
  const [studentsLoading, setStudentsLoading] = useState<boolean>(true);
  const [studentsError, setStudentsError] = useState<string | null>(null);
  const [teachers, setTeachers] = useState<ShareTeacherOption[]>([]);

  // Live attendances from Firestore `attendances` collection
  const [cloudAttendances, setCloudAttendances] = useState<AttendanceDoc[]>([]);

  // Shared Reporter Identity
  const reporterSectionRef = useRef<HTMLElement | null>(null);
  const savedRep = useMemo(() => readSavedReporter(), []);
  const [reporterMode, setReporterMode] = useState<'select' | 'manual'>('select');
  const [inputBy, setInputBy] = useState<string>(savedRep.name);
  const [inputByRole, setInputByRole] = useState<AttendanceInputRole>(savedRep.role);

  // Absensi Form States (Daftar Siswa Langsung dengan Tombol S / I / A / H / T)
  const [absDate, setAbsDate] = useState<string>(getTodayYMD);
  const [absClass, setAbsClass] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttendanceStatusLabel>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [dirtyStudentIds, setDirtyStudentIds] = useState<Set<string>>(() => new Set());
  const [expandedNoteStudentId, setExpandedNoteStudentId] = useState<string | null>(null);
  const [isSubmittingAbsensi, setIsSubmittingAbsensi] = useState<boolean>(false);
  const [lastAbsensiSuccess, setLastAbsensiSuccess] = useState<string | null>(null);

  // Jurnal Kegiatan Form States
  const [jDate, setJDate] = useState<string>(getTodayYMD);
  const [jStartTime, setJStartTime] = useState<string>('07:30');
  const [jEndTime, setJEndTime] = useState<string>('08:50');
  const [jActivityType, setJActivityType] = useState<BKJournalEntry['activityType']>(
    'Kegiatan Mengajar Mata Pelajaran'
  );
  const [jTarget, setJTarget] = useState<string>('');
  const [jTitle, setJTitle] = useState<string>('');
  const [jDescription, setJDescription] = useState<string>('');
  const [jAbsentStudents, setJAbsentStudents] = useState<string>('');
  const [isSubmittingJournal, setIsSubmittingJournal] = useState<boolean>(false);
  const [lastJournalSuccess, setLastJournalSuccess] = useState<string | null>(null);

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

  // 2. Load Students & Teachers for this school
  useEffect(() => {
    let active = true;
    const sId = schoolInfo.schoolId;

    const loadStudentsAndTeachers = async () => {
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

    void loadStudentsAndTeachers();

    const unsubTeachers = onSnapshot(
      collection(db, 'teachers'),
      (snap) => {
        const list: ShareTeacherOption[] = [];
        snap.forEach((d) => {
          const data = d.data() || {};
          if (data.isDeleted === true) return;
          const recSchool = data.schoolId ? sanitizeSchoolId(data.schoolId) : '';
          if (recSchool && recSchool !== sId) return;
          const name = String(data.name || '').trim();
          if (name) {
            list.push({ id: d.id, name, role: data.role });
          }
        });
        list.sort((a, b) => a.name.localeCompare(b.name, 'id'));
        if (active) setTeachers(list);
      },
      () => {}
    );

    return () => {
      active = false;
      unsubTeachers();
    };
  }, [schoolInfo.schoolId]);

  useEffect(() => {
    if (teachers.length === 0) {
      setReporterMode('manual');
    } else if (inputBy && !teachers.some((t) => t.name.toLowerCase() === inputBy.toLowerCase())) {
      setReporterMode('manual');
    }
  }, [teachers]);

  // 3. Subscribe directly to Firestore collection `attendances`
  useEffect(() => {
    const unsub = subscribeSchoolAttendances(schoolInfo.schoolId, (docs) => {
      setCloudAttendances(docs);
    });
    return () => unsub();
  }, [schoolInfo.schoolId]);

  // Classes list sorted naturally
  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.className) set.add(s.className);
    });
    const list = Array.from(set).sort(compareClassNames);
    if (list.length > 0) return list;
    return [
      'Kelas 7A', 'Kelas 7B', 'Kelas 7C', 'Kelas 7D', 'Kelas 7E', 'Kelas 7F',
      'Kelas 8A', 'Kelas 8B', 'Kelas 8C', 'Kelas 8D', 'Kelas 8E', 'Kelas 8F', 'Kelas 8G',
      'Kelas 9A', 'Kelas 9B', 'Kelas 9C', 'Kelas 9D', 'Kelas 9E', 'Kelas 9F', 'Kelas 9G',
    ];
  }, [students]);

  useEffect(() => {
    if (availableClasses.length > 0 && (!absClass || !availableClasses.includes(absClass))) {
      setAbsClass(availableClasses[0]);
    }
    if (availableClasses.length > 0 && !jTarget) {
      setJTarget(availableClasses[0]);
    }
  }, [availableClasses]);

  // Reset draft edits when changing date or class
  useEffect(() => {
    setDraftStatuses({});
    setDraftNotes({});
    setDirtyStudentIds(new Set());
    setExpandedNoteStudentId(null);
    setLastAbsensiSuccess(null);
  }, [absDate, absClass]);

  // All students in selected class (unfiltered by search)
  const allStudentsInClass = useMemo(() => {
    const targetKey = normalizeAttendanceClassKey(absClass);
    return students.filter((s) => normalizeAttendanceClassKey(s.className) === targetKey);
  }, [students, absClass]);

  // Filtered students for display
  const filteredClassStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return allStudentsInClass;
    return allStudentsInClass.filter(
      (s) => s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q)
    );
  }, [allStudentsInClass, studentSearch]);

  // Live attendances recorded for selected date + class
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

  // Effective status & note for a student (local draft overrides cloud; default Hadir)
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

  // Summary counts combining live cloud + local edits across the whole selected class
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

  const handleTapStudentStatus = (student: ShareStudentOption, nextStatus: AttendanceStatusLabel) => {
    setDraftStatuses((prev) => ({ ...prev, [student.id]: nextStatus }));
    setDirtyStudentIds((prev) => {
      const next = new Set(prev);
      next.add(student.id);
      return next;
    });
    setLastAbsensiSuccess(null);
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
    setLastAbsensiSuccess(null);
    showToast(`Semua ${allStudentsInClass.length} siswa di ${absClass} ditandai Hadir. Klik Kirim untuk menyimpan.`, 'info');
  };

  const handleResetEdits = () => {
    setDraftStatuses({});
    setDraftNotes({});
    setDirtyStudentIds(new Set());
    setExpandedNoteStudentId(null);
  };

  const submitStudentsToCloud = async (targetStudents: ShareStudentOption[]) => {
    const cleanInputBy = inputBy.trim();

    if (!absDate) {
      showToast('Pilih tanggal absensi terlebih dahulu.', 'error');
      return;
    }
    if (!absClass) {
      showToast('Pilih kelas terlebih dahulu.', 'error');
      return;
    }
    if (!cleanInputBy) {
      showToast('Isi nama pelapor / penginput di bagian atas terlebih dahulu.', 'error');
      reporterSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (targetStudents.length === 0) {
      showToast('Tidak ada siswa yang dipilih untuk dikirim.', 'error');
      return;
    }

    setIsSubmittingAbsensi(true);
    setLastAbsensiSuccess(null);
    try {
      const recordsToSave: StudentAttendance[] = targetStudents.map((st) => ({
        studentId: st.id,
        studentName: st.name,
        nis: st.nis,
        status: toAttendanceCode(getStudentEffectiveStatus(st.id)),
        notes: getStudentEffectiveNote(st.id).trim(),
      }));

      await saveClassAttendancesToCloud({
        schoolId: schoolInfo.schoolId,
        date: absDate,
        classId: absClass,
        records: recordsToSave,
        inputBy: cleanInputBy,
        inputByRole,
      });

      saveReporterPref(cleanInputBy, inputByRole);

      const summaryLabels = recordsToSave.reduce(
        (acc, r) => {
          if (r.status === 'S') acc.S++;
          else if (r.status === 'I') acc.I++;
          else if (r.status === 'A') acc.A++;
          else if (r.status === 'T') acc.T++;
          else acc.H++;
          return acc;
        },
        { H: 0, S: 0, I: 0, A: 0, T: 0 }
      );

      setDirtyStudentIds(new Set());
      setDraftStatuses({});
      setDraftNotes({});
      setExpandedNoteStudentId(null);

      const msg = `${recordsToSave.length} siswa (${absClass}) berhasil dikirim oleh ${cleanInputBy} (${inputByRole}) — Hadir: ${summaryLabels.H}, Sakit: ${summaryLabels.S}, Izin: ${summaryLabels.I}, Alpa: ${summaryLabels.A}, Telat: ${summaryLabels.T}.`;
      setLastAbsensiSuccess(msg);
      showToast(`Absensi ${recordsToSave.length} siswa berhasil dikirim ke Guru BK!`, 'success');
    } catch (err: any) {
      console.error('Submit absensi share failed:', err);
      showToast(err?.message || 'Gagal mengirim absensi. Periksa koneksi internet.', 'error');
    } finally {
      setIsSubmittingAbsensi(false);
    }
  };

  const handleAutoFillAbsentForJournal = () => {
    const targetDate = normalizeAttendanceDateStr(jDate);
    const targetKey = normalizeAttendanceClassKey(jTarget);
    const matches = cloudAttendances.filter(
      (d) =>
        normalizeAttendanceDateStr(d.date) === targetDate &&
        (!targetKey || normalizeAttendanceClassKey(d.className || d.classId) === targetKey) &&
        toAttendanceCode(d.status) !== 'H'
    );

    if (matches.length === 0) {
      showToast(`Belum ada catatan ketidakhadiran / terlambat untuk ${jTarget || 'kelas ini'} pada ${targetDate}.`, 'info');
      return;
    }

    const formatted = matches
      .map((m) => `${m.studentName} (${m.status}${m.note ? ` - ${m.note}` : ''})`)
      .join(', ');
    setJAbsentStudents(formatted);
    showToast(`Memuat ${matches.length} siswa dari data absensi!`, 'success');
  };

  const handleSubmitJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanInputBy = inputBy.trim();
    if (!jDate || !jTitle.trim() || !jDescription.trim() || !jTarget.trim()) {
      showToast('Mohon lengkapi tanggal, sasaran kelas, judul, dan uraian kegiatan.', 'error');
      return;
    }
    if (!cleanInputBy) {
      showToast('Mohon isi Nama Penginput / Pelapor terlebih dahulu.', 'error');
      reporterSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setIsSubmittingJournal(true);
    setLastJournalSuccess(null);
    try {
      await waitForAnonymousAuth(2000).catch(() => null);
      const nowIso = new Date().toISOString();
      const journalId = `j-share-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

      const payload: BKJournalEntry & { schoolName: string; updatedAt: string } = {
        id: journalId,
        schoolId: schoolInfo.schoolId,
        schoolName: schoolInfo.schoolName,
        date: normalizeAttendanceDateStr(jDate),
        startTime: jStartTime || '07:30',
        endTime: jEndTime || '08:50',
        activityType: jActivityType,
        title: jTitle.trim(),
        description: `${jDescription.trim()}\n\n(Diinput oleh: ${cleanInputBy} - ${inputByRole})`,
        target: jTarget.trim(),
        status: 'Selesai',
        counselorId: `share_${inputByRole.toLowerCase().replace(/\s+/g, '_')}`,
        inputBy: cleanInputBy,
        inputByRole,
        source: 'form_share',
        absentStudents: jAbsentStudents.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
        isDeleted: false,
      };

      const cleanPayload = Object.fromEntries(
        Object.entries(payload).filter(([, v]) => v !== undefined)
      );

      await Promise.allSettled([
        setDoc(doc(db, 'daily_journals', journalId), cleanPayload, { merge: true }),
        setDoc(doc(db, 'schools', schoolInfo.schoolId, 'daily_journals', journalId), cleanPayload, { merge: true }),
      ]);

      saveReporterPref(cleanInputBy, inputByRole);
      setLastJournalSuccess(`Jurnal "${jTitle.trim()}" (${jTarget.trim()}) berhasil dikirim ke Guru BK!`);
      setJTitle('');
      setJDescription('');
      setJAbsentStudents('');
      showToast('Jurnal kegiatan berhasil dikirim ke Guru BK!', 'success');
    } catch (err: any) {
      console.error('Submit journal share failed:', err);
      showToast(err?.message || 'Gagal mengirim jurnal kegiatan.', 'error');
    } finally {
      setIsSubmittingJournal(false);
    }
  };

  const dirtyStudentsList = useMemo(
    () => allStudentsInClass.filter((st) => dirtyStudentIds.has(st.id)),
    [allStudentsInClass, dirtyStudentIds]
  );

  return (
    <div className="min-h-screen bg-[#f8faf9] text-[#0b1c30] py-4 px-3 sm:px-6 pb-28">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Header Sekolah */}
        <header className="bg-white rounded-2xl border border-[#bcc9c6]/45 shadow-2xs p-4 sm:p-5">
          <div className="space-y-1">
            <p className="text-xs font-extrabold text-[#00685f] flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Form Kolaborasi Sekolah (Tanpa Login BK)</span>
            </p>
            <h1 className="text-xl sm:text-2xl font-black text-[#0b1c30] tracking-tight">
              Absensi &amp; Jurnal Kegiatan Siswa
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-[#3d4947]">
              {schoolLoading ? 'Memuat identitas sekolah...' : schoolInfo.schoolName} &bull; Langsung masuk ke Rekap Guru BK
            </p>
          </div>

          {/* Segmented Mode Switch: Absensi | Jurnal Kegiatan */}
          <div className="mt-4 bg-gray-100 p-1.5 rounded-2xl grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setActiveMode('absensi')}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                activeMode === 'absensi'
                  ? '!bg-[#00685f] !text-white shadow-xs'
                  : 'text-[#3d4947] hover:text-[#0b1c30]'
              }`}
            >
              <ClipboardList className="w-4 h-4 shrink-0" />
              <span>Input Absensi Siswa</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('jurnal')}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                activeMode === 'jurnal'
                  ? '!bg-[#00685f] !text-white shadow-xs'
                  : 'text-[#3d4947] hover:text-[#0b1c30]'
              }`}
            >
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>Input Jurnal Kegiatan</span>
            </button>
          </div>
        </header>

        {/* Identitas Pelapor / Penginput Bersama */}
        <section
          ref={reporterSectionRef}
          className="bg-white rounded-2xl border border-[#bcc9c6]/45 shadow-2xs p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-black uppercase tracking-wider text-[#00685f]">
              Identitas Pelapor / Penginput
            </h2>
            {teachers.length > 0 && (
              <button
                type="button"
                onClick={() => setReporterMode(reporterMode === 'select' ? 'manual' : 'select')}
                className="text-[11px] font-extrabold text-[#00685f] hover:underline cursor-pointer"
              >
                {reporterMode === 'select' ? '+ Ketik Nama Manual' : 'Pilih dari Daftar Guru'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#3d4947] block">
                Nama Pelapor / Penginput <span className="text-rose-600">*</span>
              </label>
              {reporterMode === 'select' && teachers.length > 0 ? (
                <select
                  value={inputBy}
                  onChange={(e) => {
                    if (e.target.value === '__manual__') {
                      setReporterMode('manual');
                      setInputBy('');
                    } else {
                      setInputBy(e.target.value);
                    }
                  }}
                  className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                >
                  <option value="">-- Pilih Nama Guru --</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.name}>
                      {t.name}
                    </option>
                  ))}
                  <option value="__manual__">+ Ketik Nama Guru Lain...</option>
                </select>
              ) : (
                <input
                  type="text"
                  value={inputBy}
                  onChange={(e) => setInputBy(e.target.value)}
                  placeholder="Contoh: Ibu Siti / Pak Budi"
                  className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                />
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-[#3d4947] block">
                Peran Penginput <span className="text-rose-600">*</span>
              </label>
              <select
                value={inputByRole}
                onChange={(e) => setInputByRole(e.target.value as AttendanceInputRole)}
                className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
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

        {/* MODE 1: FORM ABSENSI LANGSUNG PER NAMA SISWA */}
        {activeMode === 'absensi' && (
          <div className="space-y-4">
            {/* Kontrol Tanggal, Kelas & Ringkasan Live */}
            <section className="bg-white rounded-2xl border border-[#bcc9c6]/45 shadow-2xs p-4 sm:p-5 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#3d4947] flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#00685f]" />
                    <span>Tanggal Absensi</span>
                  </label>
                  <input
                    type="date"
                    value={absDate}
                    onChange={(e) => setAbsDate(e.target.value)}
                    required
                    className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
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
                    className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                  >
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Ringkasan Hitungan Kelas */}
              <div className="grid grid-cols-5 gap-1.5 text-center">
                <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200">
                  <p className="text-[10px] font-extrabold text-emerald-800">Hadir</p>
                  <p className="text-sm font-black text-emerald-900 tabular-nums">{liveClassSummary.H}</p>
                </div>
                <div className="p-2 rounded-xl bg-amber-50 border border-amber-200">
                  <p className="text-[10px] font-extrabold text-amber-800">Sakit</p>
                  <p className="text-sm font-black text-amber-900 tabular-nums">{liveClassSummary.S}</p>
                </div>
                <div className="p-2 rounded-xl bg-blue-50 border border-blue-200">
                  <p className="text-[10px] font-extrabold text-blue-800">Izin</p>
                  <p className="text-sm font-black text-blue-900 tabular-nums">{liveClassSummary.I}</p>
                </div>
                <div className="p-2 rounded-xl bg-rose-50 border border-rose-200">
                  <p className="text-[10px] font-extrabold text-rose-800">Alpa</p>
                  <p className="text-sm font-black text-rose-900 tabular-nums">{liveClassSummary.A}</p>
                </div>
                <div className="p-2 rounded-xl bg-orange-50 border border-orange-200">
                  <p className="text-[10px] font-extrabold text-orange-800">Telat</p>
                  <p className="text-sm font-black text-orange-900 tabular-nums">{liveClassSummary.T}</p>
                </div>
              </div>

              {/* Cari Siswa & Tombol Cepat */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Cari nama atau NISN siswa..."
                    className="w-full text-xs sm:text-sm pl-9 pr-3 py-2 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl font-semibold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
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
                <span>Tap langsung tombol Sakit / Izin / Alpa / Hadir / Telat di samping nama siswa.</span>
                <span className="tabular-nums">
                  {studentsLoading ? 'Memuat siswa...' : `${filteredClassStudents.length} dari ${allStudentsInClass.length} siswa`}
                </span>
              </div>
            </section>

            {lastAbsensiSuccess && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 flex items-start gap-2 shadow-2xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{lastAbsensiSuccess}</span>
              </div>
            )}

            {/* DAFTAR SISWA: TIAP NAMA PUNYA TOMBOL SAKIT / IZIN / ALPA / HADIR / TELAT DI SAMPINGNYA */}
            <section className="bg-white rounded-2xl border border-[#bcc9c6]/45 shadow-2xs overflow-hidden">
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
                <div className="divide-y divide-gray-100">
                  {filteredClassStudents.map((st, idx) => {
                    const currentStatus = getStudentEffectiveStatus(st.id);
                    const currentNote = getStudentEffectiveNote(st.id);
                    const cloudRecord = cloudByStudentId.get(st.id);
                    const isDirty = dirtyStudentIds.has(st.id);
                    const isNoteOpen = expandedNoteStudentId === st.id;

                    const rowTint = isDirty
                      ? 'bg-[#e6f4f1]/45'
                      : currentStatus === 'Sakit'
                      ? 'bg-amber-50/35'
                      : currentStatus === 'Izin'
                      ? 'bg-blue-50/35'
                      : currentStatus === 'Alpa'
                      ? 'bg-rose-50/35'
                      : currentStatus === 'Terlambat'
                      ? 'bg-orange-50/35'
                      : 'bg-white';

                    return (
                      <div key={st.id} className={`p-3 sm:px-4 sm:py-3 transition-colors ${rowTint}`}>
                        <div className="flex items-center justify-between gap-2.5 sm:gap-3">
                          {/* Kiri: Nomor + Nama Siswa + Metadata singkat */}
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
                                {isDirty ? ' · Belum dikirim' : ''}
                              </p>
                              {currentNote && (
                                <p className="text-[#00685f] font-bold break-words">
                                  Ket: {currentNote}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Kanan (Di Samping Nama): Tombol Sakit / Izin / Alpa / Hadir / Telat + Ket */}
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

                        {/* Bar Keterangan Inline Saat Tombol Ket Dibuka */}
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
                                placeholder={`Catatan untuk ${st.name} (misal: Surat dokter / Izin acara keluarga)...`}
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
            </section>

            {/* Rekap Real-time Absensi Kelas Hari Dipilih */}
            <section className="bg-white rounded-2xl border border-[#bcc9c6]/45 shadow-2xs p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-[#0b1c30]">
                    Terkirim ke Guru BK — {absClass} ({absDate})
                  </h3>
                  <p className="text-[11px] font-semibold text-[#3d4947]">
                    {todayClassAttendances.length} catatan tersimpan di cloud untuk kelas &amp; tanggal ini.
                  </p>
                </div>
              </div>

              {todayClassAttendances.length === 0 ? (
                <p className="text-xs text-[#3d4947] bg-[#f8faf9] border border-dashed border-[#bcc9c6]/60 rounded-xl p-4 text-center font-medium">
                  Belum ada kiriman absensi untuk {absClass} pada {absDate}.
                </p>
              ) : (
                <div className="divide-y divide-gray-100 border border-gray-100 rounded-xl overflow-hidden">
                  {todayClassAttendances.map((item) => {
                    const stStyle = STATUS_STYLE_MAP[item.status] || STATUS_STYLE_MAP.Hadir;
                    return (
                      <div key={item.id} className="p-3 bg-white flex items-start justify-between gap-3">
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
                            Diinput oleh: <strong className="text-[#0b1c30]">{item.inputBy}</strong> ({item.inputByRole})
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
          </div>
        )}

        {/* MODE 2: FORM JURNAL KEGIATAN */}
        {activeMode === 'jurnal' && (
          <form
            onSubmit={handleSubmitJournal}
            className="bg-white rounded-2xl border border-[#bcc9c6]/45 shadow-2xs p-4 sm:p-5 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#3d4947] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#00685f]" />
                  <span>Tanggal</span>
                </label>
                <input
                  type="date"
                  value={jDate}
                  onChange={(e) => setJDate(e.target.value)}
                  required
                  className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#3d4947] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#00685f]" />
                  <span>Jam Mulai</span>
                </label>
                <input
                  type="time"
                  value={jStartTime}
                  onChange={(e) => setJStartTime(e.target.value)}
                  className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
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
                  className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#3d4947] block">
                  Jenis Kegiatan <span className="text-rose-600">*</span>
                </label>
                <select
                  value={jActivityType}
                  onChange={(e) => setJActivityType(e.target.value as BKJournalEntry['activityType'])}
                  className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                >
                  {JOURNAL_ACTIVITY_TYPES.map((typeOpt) => (
                    <option key={typeOpt} value={typeOpt}>
                      {typeOpt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#3d4947] block">
                  Kelas / Sasaran Kegiatan <span className="text-rose-600">*</span>
                </label>
                <select
                  value={availableClasses.includes(jTarget) ? jTarget : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      setJTarget(e.target.value);
                    }
                  }}
                  className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
                >
                  {availableClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                  <option value="__custom__">Sasaran Lain / Gabungan Kelas</option>
                </select>
                {!availableClasses.includes(jTarget) && (
                  <input
                    type="text"
                    value={jTarget}
                    onChange={(e) => setJTarget(e.target.value)}
                    placeholder="Contoh: Seluruh Siswa Kelas 8 / Piket Gerbang Pagi"
                    className="mt-1.5 w-full text-xs bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2 px-3 font-semibold text-[#0b1c30]"
                  />
                )}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-[#3d4947] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#00685f]" />
                <span>Judul / Topik Kegiatan</span> <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={jTitle}
                onChange={(e) => setJTitle(e.target.value)}
                required
                placeholder="Contoh: Pembelajaran Jam 1-2 Matematika / Piket Gerbang Pagi"
                className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-[#3d4947] block">
                Uraian Singkat Kegiatan / Catatan Kelas <span className="text-rose-600">*</span>
              </label>
              <textarea
                rows={3}
                value={jDescription}
                onChange={(e) => setJDescription(e.target.value)}
                required
                placeholder="Tuliskan ringkasan kegiatan, kondisi ketertiban kelas, atau hal yang perlu diperhatikan Guru BK..."
                className="w-full text-sm bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-medium text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#3d4947]">
                  Siswa Tidak Hadir / Terlambat (Opsional)
                </label>
                <button
                  type="button"
                  onClick={handleAutoFillAbsentForJournal}
                  className="text-[11px] font-extrabold text-[#00685f] bg-[#e6f4f1] hover:bg-[#d2ece6] px-2.5 py-1 rounded-lg cursor-pointer transition-colors"
                >
                  Muat dari Absensi {jTarget || 'Hari Ini'}
                </button>
              </div>
              <input
                type="text"
                value={jAbsentStudents}
                onChange={(e) => setJAbsentStudents(e.target.value)}
                placeholder="Kosongkan jika semua siswa hadir..."
                className="w-full text-xs bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl py-2.5 px-3 font-medium text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]/40"
              />
            </div>

            {lastJournalSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{lastJournalSuccess}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmittingJournal}
              className="w-full py-3 px-4 bg-[#00685f] hover:bg-[#005049] disabled:opacity-50 text-white font-black text-sm rounded-xl shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.99]"
            >
              <Send className="w-4 h-4" />
              <span>{isSubmittingJournal ? 'Mengirim Jurnal...' : 'Kirim Jurnal Kegiatan'}</span>
            </button>
          </form>
        )}
      </div>

      {/* Sticky Submit Bar Khusus Mode Absensi */}
      {activeMode === 'absensi' && allStudentsInClass.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#bcc9c6]/50 shadow-xl px-3 py-2.5 sm:px-6">
          <div className="max-w-3xl mx-auto flex items-center gap-2">
            {dirtyStudentsList.length > 0 ? (
              <>
                <button
                  type="button"
                  disabled={isSubmittingAbsensi}
                  onClick={() => void submitStudentsToCloud(dirtyStudentsList)}
                  className="flex-1 py-3 px-4 bg-[#00685f] hover:bg-[#005049] disabled:opacity-50 text-white font-black text-xs sm:text-sm rounded-xl shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.99]"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span>
                    {isSubmittingAbsensi
                      ? 'Mengirim...'
                      : `Kirim Perubahan (${dirtyStudentsList.length} Siswa)`}
                  </span>
                </button>
                {dirtyStudentsList.length < allStudentsInClass.length && (
                  <button
                    type="button"
                    disabled={isSubmittingAbsensi}
                    onClick={() => void submitStudentsToCloud(allStudentsInClass)}
                    className="py-3 px-3 sm:px-4 bg-[#e6f4f1] hover:bg-[#d2ece6] disabled:opacity-50 text-[#005049] border border-[#00685f]/25 font-black text-xs sm:text-sm rounded-xl cursor-pointer transition-all shrink-0"
                  >
                    Semua ({allStudentsInClass.length})
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                disabled={isSubmittingAbsensi}
                onClick={() => void submitStudentsToCloud(allStudentsInClass)}
                className="w-full py-3 px-4 bg-[#00685f] hover:bg-[#005049] disabled:opacity-50 text-white font-black text-xs sm:text-sm rounded-xl shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.99]"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>
                  {isSubmittingAbsensi
                    ? 'Mengirim Absensi...'
                    : `Kirim Absensi 1 Kelas (${allStudentsInClass.length} Siswa)`}
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
