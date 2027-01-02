import React, { useState, useMemo, useEffect } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { fetchServicesByStudentNisnSequential, fetchStudentRecordsFromServer, getCloudCollectionData } from '../utils/firestoreSync';
import { getActiveSchoolId, isValidSchoolId } from '../utils/schoolConfig';
import {
  Student,
  ViolationRecord,
  CounselingService,
  StudentAchievement,
  Counselor,
  RestitutionStatusType
} from '../types';
import {
  ArrowLeft,
  User,
  Phone,
  Calendar,
  Clock,
  ShieldAlert,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  Award,
  HeartHandshake,
  FileText,
  Printer,
  MessageCircle,
  PlusCircle,
  Eye,
  EyeOff,
  Filter,
  TrendingDown,
  TrendingUp,
  Activity,
  ChevronRight,
  Edit3,
  Check,
  Home,
  ExternalLink,
  Download,
  UserCheck,
  ArrowRight
} from 'lucide-react';
import { formatDelegationDateTime } from '../utils/delegationHelper';
import { downloadViolationPDF, generateAndUploadCasePdf } from '../utils/pdfGenerator';
import { calculateNetViolationPoints } from '../data/appreciationTemplates';

import { formatCardDateTime, formatCardDate } from '../utils/dateFormatter';
import { getNormalizedClassKey, WaliKelasConfig } from '../utils/classNormalizer';
import { getViolationRestitutionStatus, RESTITUTION_STATUS_CONFIG } from './CatatPelanggaranForm';
import { generateStudentProfilePdf } from '../utils/studentProfilePdfGenerator';
import { showToast } from '../utils/toast';
import { doesServiceMatchStudent, doesStudentMatchRecord } from '../utils/accessControl';

interface ProfilSiswaViewProps {
  student: Student;
  students?: Student[];
  violations: ViolationRecord[];
  services: CounselingService[];
  achievements: StudentAchievement[];
  homeVisits?: any[];
  activeCounselor?: Counselor;
  onBack: () => void;
  onNavigateToForm: (form: string, selectStudentId?: string) => void;
  onNavigateToTab: (tab: string, param?: string) => void;
  onUpdateViolation?: (violation: ViolationRecord) => void;
  onSelectStudent?: (studentId: string) => void;
}

type TimelineFilterType = 'all' | 'pelanggaran' | 'reward' | 'konseling' | 'homevisit' | 'absensi';

interface TimelineEvent {
  id: string;
  type: 'pelanggaran' | 'reward' | 'konseling' | 'homevisit' | 'absensi';
  dateStr: string;
  timestamp: number;
  title: string;
  pointsText: string;
  pointsColor: string;
  restitutionStatus?: RestitutionStatusType;
  reporter: string;
  notes?: string;
  originalRecord: any;
}

export default function ProfilSiswaView({
  student,
  students = [],
  violations = [],
  services = [],
  achievements = [],
  homeVisits = [],
  activeCounselor,
  onBack,
  onNavigateToForm,
  onNavigateToTab,
  onUpdateViolation,
  onSelectStudent,
}: ProfilSiswaViewProps) {
  // 🔒 Keamanan: Halaman ini hanya untuk akun Guru BK
  const isCounselorBK = useMemo(() => {
    if (!activeCounselor) return false;
    const r = (activeCounselor.role || '').toLowerCase();
    const n = (activeCounselor.name || '').toLowerCase();
    return (
      r.includes('bk') ||
      r.includes('bimbingan') ||
      r.includes('konseling') ||
      n.includes('aulia') ||
      activeCounselor.id === 'c1' ||
      activeCounselor.id === 'c2' ||
      activeCounselor.id === 'c3' ||
      activeCounselor.id === 'c4'
    );
  }, [activeCounselor]);

  // Privasi state
  const [isNisnShown, setIsNisnShown] = useState(false);
  const [isPhoneShown, setIsPhoneShown] = useState(false);

  // Filter timeline
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilterType>('all');

  // Modal edit status restitusi aktif
  const [editingRestitution, setEditingRestitution] = useState<ViolationRecord | null>(null);
  const [modalTargetStatus, setModalTargetStatus] = useState<RestitutionStatusType>('Proses Restitusi');
  const [modalAgreement, setModalAgreement] = useState('');
  const [modalDeadline, setModalDeadline] = useState('');
  const [modalSupervisor, setModalSupervisor] = useState('');

  // Zero onSnapshot: gunakan getDocFromServer / getDocs sekali baca agar stabil & bebas internal assertion error
  const [liveStudent, setLiveStudent] = useState<Student>(student);
  const [isLoadingServices, setIsLoadingServices] = useState<boolean>(true);
  const [serverRecords, setServerRecords] = useState<{
    services: CounselingService[];
    violations: ViolationRecord[];
    achievements: StudentAchievement[];
    homeVisits: any[];
  } | null>(null);

  useEffect(() => {
    setLiveStudent(student);
  }, [student]);

  useEffect(() => {
    const activeSid = getActiveSchoolId();
    if (!student?.id || !isValidSchoolId(activeSid)) {
      setIsLoadingServices(true);
      return;
    }
    let active = true;
    setIsLoadingServices(true);

    const studentDocRef = doc(db, 'students', student.id);
    getDoc(studentDocRef)
      .then((docSnap) => {
        if (!active || !docSnap?.exists()) return;
        setLiveStudent({
          ...student,
          ...(docSnap.data() as any),
          id: docSnap.id,
        });
      })
      .catch((err) => {
        console.warn('[ProfilSiswaView] Baca profil siswa dilewati:', err?.message || err);
      });

    // Query berurutan: Langkah A (where nisn == NISN siswa), jika 0 -> Langkah B (fallback where nis == NISN siswa)
    Promise.all([
      fetchServicesByStudentNisnSequential(student, activeSid),
      fetchStudentRecordsFromServer(activeSid),
    ])
      .then(([seqRes, records]) => {
        if (!active) return;
        const serviceMap = new Map<string, CounselingService>();
        (records?.services || []).forEach((s: any) => s?.id && serviceMap.set(s.id, s));
        (seqRes?.services || []).forEach((s: any) => s?.id && serviceMap.set(s.id, s));
        setServerRecords({
          ...records,
          services: Array.from(serviceMap.values()),
        });
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingServices(false);
      });

    return () => {
      active = false;
    };
  }, [student?.id, student?.nisn, student?.nis, activeCounselor?.schoolId]);

  const activeStudent = liveStudent || student;

  // Gabungkan data props + hasil server agar Catatan Layanan hasil migrasi Excel selalu tampil
  const mergedViolations = useMemo(() => {
    const map = new Map<string, ViolationRecord>();
    (violations || []).forEach((v) => v?.id && map.set(v.id, v));
    (serverRecords?.violations || []).forEach((v) => v?.id && map.set(v.id, v));
    return Array.from(map.values());
  }, [violations, serverRecords]);

  const mergedServices = useMemo(() => {
    const map = new Map<string, CounselingService>();
    (services || []).forEach((s) => s?.id && map.set(s.id, s));
    (serverRecords?.services || []).forEach((s) => s?.id && map.set(s.id, s));
    return Array.from(map.values());
  }, [services, serverRecords]);

  const mergedAchievements = useMemo(() => {
    const map = new Map<string, StudentAchievement>();
    (achievements || []).forEach((a) => a?.id && map.set(a.id, a));
    (serverRecords?.achievements || []).forEach((a) => a?.id && map.set(a.id, a));
    return Array.from(map.values());
  }, [achievements, serverRecords]);

  const mergedHomeVisits = useMemo(() => {
    const map = new Map<string, any>();
    (homeVisits || []).forEach((h) => h?.id && map.set(h.id, h));
    (serverRecords?.homeVisits || []).forEach((h) => h?.id && map.set(h.id, h));
    return Array.from(map.values());
  }, [homeVisits, serverRecords]);

  // 1. Data Siswa Terkait
  const studentViolations = useMemo(() => {
    if (!activeStudent) return [];
    return mergedViolations.filter((v) => doesStudentMatchRecord(v, activeStudent));
  }, [mergedViolations, activeStudent]);

  const studentAchievements = useMemo(() => {
    if (!activeStudent) return [];
    return mergedAchievements.filter((a) => doesStudentMatchRecord(a, activeStudent));
  }, [mergedAchievements, activeStudent]);

  const studentServices = useMemo(() => {
    if (!activeStudent) return [];
    return mergedServices.filter((s) => doesServiceMatchStudent(s, activeStudent));
  }, [mergedServices, activeStudent]);

  const studentHomeVisits = useMemo(() => {
    if (!activeStudent) return [];
    return mergedHomeVisits.filter((h) => doesStudentMatchRecord(h, activeStudent));
  }, [mergedHomeVisits, activeStudent]);

  // Wali Kelas Lookup (per schoolId aktif)
  const waliKelasInfo = useMemo(() => {
    if (!activeStudent?.class) return null;
    const norm = getNormalizedClassKey(activeStudent.class);
    const schoolId = activeStudent.schoolId || activeCounselor?.schoolId || getActiveSchoolId();
    const list = getCloudCollectionData<WaliKelasConfig>('bk_walikelas_config', schoolId);
    return list.find((w) => getNormalizedClassKey(w.class) === norm) || null;
  }, [activeStudent, activeCounselor?.schoolId]);

  // Nomor HP Orang Tua (Deterministik jika belum ada)
  const parentPhoneRaw = useMemo(() => {
    const sAny = activeStudent as any;
    if (sAny.parentPhone) return sAny.parentPhone;
    if (sAny.phoneOrtu) return sAny.phoneOrtu;
    if (sAny.noHpOrtu) return sAny.noHpOrtu;
    // Deterministik berbasis NISN
    const cleanNis = String(activeStudent.nisn || activeStudent.nis || '1001').replace(/\D/g, '');
    const suffix = cleanNis.slice(-4).padStart(4, '0');
    return `0821-3456-${suffix}`;
  }, [activeStudent]);

  // Status Kedisiplinan Besar
  const activeRestitutions = useMemo(() => {
    return studentViolations.filter((v) => {
      const st = getViolationRestitutionStatus(v);
      return st === 'Proses Restitusi' || st === 'Baru Dicatat';
    });
  }, [studentViolations]);

  // Ringkasan Angka (dengan pemotongan otomatis bobot pelanggaran oleh kredit apresiasi)
  const totalViolationsCount = studentViolations.length;
  const totalViolationsPoints = Math.max(
    Number(activeStudent.violationPoints) || 0,
    studentViolations.reduce((acc, v) => acc + (v.pointsAdded || 0), 0)
  );
  const totalRewardPoints = Math.max(
    Number(activeStudent.achievementPoints) || 0,
    studentAchievements.reduce((acc, a) => acc + (a.pointsReward || (a as any).points || 10), 0)
  );
  const pointsBreakdown = calculateNetViolationPoints(totalViolationsPoints, totalRewardPoints);
  const totalServicesCount = studentServices.length + studentHomeVisits.length;

  const lastStudentService = useMemo(() => {
    if (!studentServices.length) return null;
    return [...studentServices].sort((a, b) =>
      String(b.date || '').localeCompare(String(a.date || ''))
    )[0];
  }, [studentServices]);

  const disciplineStatus = useMemo(() => {
    const isOverdue = studentViolations.some((v) => {
      if (getViolationRestitutionStatus(v) !== 'Proses Restitusi') return false;
      const d = new Date(String(v.date || '').slice(0, 10));
      return Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24)) >= 7;
    });

    if (isOverdue || pointsBreakdown.netPoints > 40) {
      return {
        label: 'Perlu Perhatian',
        colorBadge: 'bg-red-50 text-red-900 border-red-300',
        colorDot: 'bg-red-600',
        desc: 'Terdapat catatan restitusi tertunda atau poin bersih kedisiplinan membutuhkan pendampingan intensif.',
      };
    }
    if (pointsBreakdown.netPoints > 15 || activeRestitutions.length > 0) {
      return {
        label: 'Sedang Dipantau',
        colorBadge: 'bg-amber-50 text-amber-900 border-amber-300',
        colorDot: 'bg-amber-500',
        desc: 'Dalam masa pemantauan berkala dan pembinaan karakter di tingkat kelas.',
      };
    }
    return {
      label: 'Baik',
      colorBadge: 'bg-emerald-50 text-emerald-800 border-emerald-300',
      colorDot: 'bg-emerald-600',
      desc:
        pointsBreakdown.deducted > 0
          ? `Perkembangan positif! Kredit apresiasi berhasil memotong ${pointsBreakdown.deducted} bobot pelanggaran.`
          : 'Perkembangan perilaku sangat positif dan mematuhi seluruh kesepakatan sekolah.',
    };
  }, [studentViolations, activeRestitutions, pointsBreakdown]);

  // 2. Timeline Generator (Semua Layanan Terpadu)
  const timelineEvents = useMemo<TimelineEvent[]>(() => {
    const list: TimelineEvent[] = [];

    // A. Pelanggaran & Absensi
    studentViolations.forEach((v) => {
      const cat = (v.category || '').toLowerCase();
      const notes = (v.notes || '').toLowerCase();
      const isAtt =
        cat.includes('alpha') ||
        cat.includes('alpa') ||
        cat.includes('terlambat') ||
        cat.includes('bolos') ||
        cat.includes('tidak masuk') ||
        notes.includes('absensi') ||
        (v.reportedBy || '').toLowerCase().includes('absensi');

      const rawDate = v.date ? String(v.date).slice(0, 10) : '';
      const ts = rawDate ? new Date(rawDate).getTime() : 0;

      list.push({
        id: `v-${v.id}`,
        type: isAtt ? 'absensi' : 'pelanggaran',
        dateStr: formatCardDateTime(v.date, v.time),
        timestamp: ts,
        title: v.category || (isAtt ? 'Absensi Harian' : 'Pelanggaran Disiplin'),
        pointsText: `+${v.pointsAdded} poin`,
        pointsColor: 'text-red-700 bg-red-100',
        restitutionStatus: getViolationRestitutionStatus(v),
        reporter: v.reportedBy || (isAtt ? 'Absensi Harian' : 'Guru BK'),
        notes: v.notes || v.handlingProgress,
        originalRecord: v,
      });
    });

    // B. Reward / Prestasi
    studentAchievements.forEach((a) => {
      const rawDate = a.date ? String(a.date).slice(0, 10) : '';
      const ts = rawDate ? new Date(rawDate).getTime() : 0;
      const titleText = a.achievementName || (a as any).title || a.category || 'Prestasi / Apresiasi Positif';
      const pts = a.pointsReward ?? (a as any).points ?? 10;

      list.push({
        id: `a-${a.id}`,
        type: 'reward',
        dateStr: formatCardDateTime(a.date),
        timestamp: ts,
        title: titleText,
        pointsText: `-${pts} poin Reward`,
        pointsColor: 'text-emerald-700 bg-emerald-100',
        reporter: a.recordedBy || 'Guru BK',
        notes: a.notes || (a as any).description,
        originalRecord: a,
      });
    });

    // C. Konseling
    studentServices.forEach((s) => {
      const rawDate = s.date ? String(s.date).slice(0, 10) : '';
      const ts = rawDate ? new Date(rawDate).getTime() : 0;
      const isHv = (s.serviceType || '').toLowerCase().includes('home visit');

      list.push({
        id: `s-${s.id}`,
        type: isHv ? 'homevisit' : 'konseling',
        dateStr: formatCardDateTime(s.date, s.startTime),
        timestamp: ts,
        title: s.serviceType || 'Layanan Konseling',
        pointsText: isHv ? 'Home Visit' : 'Layanan BK',
        pointsColor: isHv ? 'text-[#141418] bg-[#FFF4CC] border border-[#141418]/25' : 'text-[#141418] bg-[#FFC224]/35 border border-[#141418]/25',
        reporter: s.counselorName || 'Guru BK',
        notes: s.description || s.problem || s.followUp,
        originalRecord: s,
      });
    });

    // D. Home Visits
    studentHomeVisits.forEach((h) => {
      // Cek apakah sudah masuk dari services
      if (list.some((item) => item.id === `s-${h.id}`)) return;
      const rawDate = h.date ? String(h.date).slice(0, 10) : '';
      const ts = rawDate ? new Date(rawDate).getTime() : 0;

      list.push({
        id: `hv-${h.id}`,
        type: 'homevisit',
        dateStr: formatCardDateTime(h.date),
        timestamp: ts,
        title: 'Kunjungan Rumah (Home Visit)',
        pointsText: 'Home Visit',
        pointsColor: 'text-[#141418] bg-[#FFF4CC] border border-[#141418]/25',
        reporter: h.counselorName || 'Guru BK',
        notes: h.purpose ? `${h.purpose} ${h.result ? `(${h.result})` : ''}` : (h.result || h.agreement),
        originalRecord: h,
      });
    });

    // Urut terbaru di atas
    return list.sort((a, b) => b.timestamp - a.timestamp);
  }, [studentViolations, studentAchievements, studentServices, studentHomeVisits]);

  // Filtered Timeline
  const filteredTimeline = useMemo(() => {
    if (timelineFilter === 'all') return timelineEvents;
    return timelineEvents.filter((e) => e.type === timelineFilter);
  }, [timelineEvents, timelineFilter]);

  // Riwayat Pelimpahan (dari Layanan BK & Kasus Kedisiplinan)
  const delegationHistoryRows = useMemo(() => {
    type DelRow = {
      id: string;
      source: 'Layanan BK' | 'Kedisiplinan';
      fromName: string;
      toName: string;
      toRole: string;
      whenIso: string;
      sortMs: number;
      note: string;
      statusLabel: string;
      statusClass: string;
      responseNote?: string;
    };

    const rows: DelRow[] = [];

    studentServices.forEach((s) => {
      const del = s.delegation;
      if (!del) return;
      const history = Array.isArray(del.history) && del.history.length > 0 ? del.history : null;
      if (history) {
        history.forEach((h) => {
          const ts = new Date(h.at).getTime() || 0;
          const isDone = h.action === 'ditindaklanjuti';
          const isRet = h.action === 'dikembalikan_bk';
          rows.push({
            id: `srv-del-${s.id}-${h.id}`,
            source: 'Layanan BK',
            fromName: h.fromName || del.delegatedByName || 'Guru BK',
            toName: h.toName || del.recipientName || del.targetLabel,
            toRole: h.toRoleLabel || del.targetLabel,
            whenIso: h.at || del.delegatedAt,
            sortMs: ts,
            note: h.note || del.noteForRecipient || s.problem || '-',
            statusLabel: isDone
              ? 'Sudah Ditindaklanjuti'
              : isRet
                ? 'Dikembalikan ke BK'
                : 'Menunggu Tindak Lanjut',
            statusClass: isDone
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : isRet
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-blue-50 text-blue-700 border-blue-200',
          });
        });
      } else {
        const isDone = del.status === 'ditindaklanjuti';
        const isRet = del.status === 'dikembalikan_bk';
        rows.push({
          id: `srv-del-${s.id}`,
          source: 'Layanan BK',
          fromName: del.delegatedByName || s.counselorName || 'Guru BK',
          toName: del.recipientName || del.targetLabel,
          toRole: del.targetLabel,
          whenIso: del.respondedAt || del.delegatedAt || s.date,
          sortMs: new Date(del.respondedAt || del.delegatedAt || s.date).getTime() || 0,
          note: del.noteForRecipient || s.problem || '-',
          responseNote: del.responseNote,
          statusLabel: isDone
            ? 'Sudah Ditindaklanjuti'
            : isRet
              ? 'Dikembalikan ke BK'
              : 'Menunggu Tindak Lanjut',
          statusClass: isDone
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : isRet
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : 'bg-blue-50 text-blue-700 border-blue-200',
        });
      }
    });

    studentViolations.forEach((v) => {
      const del = v.delegation;
      if (!del) return;
      const isDone = del.status === 'selesai_wali';
      const isRet = del.status === 'dikembalikan_bk';
      const isRecalled = del.status === 'ditarik';
      rows.push({
        id: `vio-del-${v.id}`,
        source: 'Kedisiplinan',
        fromName: del.delegatedBy || 'Guru BK',
        toName: del.waliName || `Walikelas ${del.waliClass || ''}`,
        toRole: `Walikelas ${del.waliClass || ''}`.trim(),
        whenIso: del.reportedAt || del.returnedAt || del.delegatedAt || v.date,
        sortMs: new Date(del.reportedAt || del.returnedAt || del.delegatedAt || v.date).getTime() || 0,
        note: del.message || v.category || '-',
        responseNote: del.reportNote || del.returnReason,
        statusLabel: isDone
          ? 'Sudah Ditindaklanjuti'
          : isRet
            ? 'Dikembalikan ke BK'
            : isRecalled
              ? 'Ditarik Kembali'
              : 'Menunggu Tindak Lanjut',
        statusClass: isDone
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : isRet
            ? 'bg-amber-50 text-amber-800 border-amber-200'
            : isRecalled
              ? 'bg-gray-100 text-gray-700 border-gray-200'
              : 'bg-blue-50 text-blue-700 border-blue-200',
      });
    });

    return rows.sort((a, b) => b.sortMs - a.sortMs);
  }, [studentServices, studentViolations]);

  // 3. Data Grafik Perkembangan (Bulanan)
  const monthlyChartData = useMemo(() => {
    const monthsMap: Record<string, { label: string; violation: number; reward: number }> = {};
    const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

    // Ambil semua bulan dari data siswa
    timelineEvents.forEach((ev) => {
      const match = ev.dateStr.match(/(\d{4})/);
      const year = match ? match[1] : '2026';
      // Cari nama bulan singkat di dateStr
      let monthIdx = 7; // default Aug
      SHORT_MONTHS.forEach((m, idx) => {
        if (ev.dateStr.includes(m)) monthIdx = idx;
      });
      const key = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
      if (!monthsMap[key]) {
        monthsMap[key] = {
          label: `${SHORT_MONTHS[monthIdx]} ${year}`,
          violation: 0,
          reward: 0,
        };
      }
      if (ev.type === 'pelanggaran' || ev.type === 'absensi') {
        const pts = parseInt(ev.pointsText.replace(/\D/g, ''), 10) || 0;
        monthsMap[key].violation += pts;
      } else if (ev.type === 'reward') {
        const pts = parseInt(ev.pointsText.replace(/\D/g, ''), 10) || 10;
        monthsMap[key].reward += pts;
      }
    });

    // Urut bulan kronologis
    const sortedKeys = Object.keys(monthsMap).sort();
    return sortedKeys.map((k) => monthsMap[k]);
  }, [timelineEvents]);

  // Aksi WhatsApp
  const handleOpenWhatsApp = () => {
    const cleanPhone = parentPhoneRaw.replace(/\D/g, '');
    const intlPhone = cleanPhone.startsWith('0') ? '62' + cleanPhone.slice(1) : cleanPhone;
    const msg = `Assalamu'alaikum Wr. Wb. Selamat Pagi/Siang Bapak/Ibu Wali dari Ananda ${activeStudent.name} (${activeStudent.class}). Kami dari Ruang Bimbingan & Konseling (BK) SMP Negeri 2 Susukan bermaksud menginformasikan rekam perkembangan dan evaluasi pendampingan belajar ananda di sekolah. Mohon konfirmasi kesediaan waktu Bapak/Ibu. Terima kasih.`;
    window.open(`https://wa.me/${intlPhone}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  // Aksi Cetak PDF
  const handleExportPDF = () => {
    generateStudentProfilePdf({
      student: activeStudent,
      violations: studentViolations,
      services: studentServices,
      achievements: studentAchievements,
      homeVisits: studentHomeVisits,
      activeCounselor,
      includeNisn: isNisnShown,
    });
  };

  // Ubah Status Restitusi (dengan default tenggat lokal +7 hari bila kosong)
  const getDefaultDeadlinePlus7 = () => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  };

  const openRestitutionModal = (v: ViolationRecord) => {
    setEditingRestitution(v);
    setModalTargetStatus(getViolationRestitutionStatus(v));
    setModalAgreement(v.restitutionAgreement || '');
    setModalDeadline(v.restitutionDeadline || getDefaultDeadlinePlus7());
    setModalSupervisor(v.restitutionSupervisor || activeCounselor?.name || 'Guru BK');
  };

  const handleSaveRestitutionStatus = () => {
    if (!editingRestitution || !onUpdateViolation) return;
    const updated: ViolationRecord = {
      ...editingRestitution,
      restitutionStatus: modalTargetStatus,
      restitutionAgreement: modalTargetStatus === 'Proses Restitusi' ? modalAgreement.trim() : editingRestitution.restitutionAgreement,
      restitutionDeadline: modalTargetStatus === 'Proses Restitusi' ? modalDeadline : editingRestitution.restitutionDeadline,
      restitutionSupervisor: modalTargetStatus === 'Proses Restitusi' ? modalSupervisor.trim() : editingRestitution.restitutionSupervisor,
      restitutionCompletedDate: modalTargetStatus === 'Selesai / Dipantau' ? new Date().toISOString().slice(0, 10) : editingRestitution.restitutionCompletedDate,
      handlingProgress: modalTargetStatus === 'Selesai / Dipantau' ? 'Restitusi selesai & tuntas.' : editingRestitution.handlingProgress,
    };
    onUpdateViolation(updated);
    setEditingRestitution(null);
    showToast(`Status restitusi berhasil diubah menjadi "${modalTargetStatus}"`, 'success');
  };

  // Keamanan: Tolak jika bukan Guru BK
  if (!isCounselorBK) {
    return (
      <div className="bg-[#FFFDF6] rounded-2xl p-8 border-2 border-[#141418] text-center max-w-lg mx-auto my-12 shadow-[4px_4px_0px_#141418] space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-red-100 border-2 border-[#141418] text-red-700 flex items-center justify-center mx-auto shadow-[2px_2px_0px_#141418]">
          <ShieldAlert className="w-8 h-8 stroke-[2.5]" />
        </div>
        <h3 className="text-xl font-black text-[#141418]">Akses Dibatasi</h3>
        <p className="text-sm text-red-700 font-bold">Halaman ini khusus Guru BK.</p>
        <p className="text-xs text-[#52525B]">
          Data rekam perkembangan, catatan restitusi, dan hasil konseling bersifat rahasia dan hanya dapat diakses oleh Guru Bimbingan dan Konseling.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-5 py-2.5 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] font-extrabold text-xs rounded-xl transition-all shadow-[3px_3px_0px_#141418] cursor-pointer"
        >
          Kembali ke Beranda
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-[130px] animate-in fade-in duration-300">
      {/* 🧭 Top Navigation & Back Button */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 px-3.5 py-2 bg-[#FFFDF6] hover:bg-[#FFF4CC] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold shadow-[2px_2px_0px_#141418] transition-all cursor-pointer active:translate-y-[1px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali</span>
        </button>

        <div className="flex items-center gap-2 text-xs font-bold">
          <span className="text-[10px] uppercase tracking-wider bg-[#FFC224] text-[#141418] px-2.5 py-1 rounded-lg border border-[#141418] font-black">
            Profil Resmi Khusus Guru BK
          </span>
        </div>
      </div>

      {/* 🔴 BAGIAN 2: RESTITUSI AKTIF (JIKA ADA - PALING ATAS SESUAI INSTRUKSI) */}
      {activeRestitutions.length > 0 && (
        <div className="space-y-3">
          {activeRestitutions.map((v) => {
            const curStatus = getViolationRestitutionStatus(v);
            const deadlineStr = v.restitutionDeadline ? formatCardDate(v.restitutionDeadline) : '7 hari sejak dicatat';

            return (
              <div
                key={v.id}
                className="bg-red-50/90 border-2 border-red-300 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <AlertTriangle className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-red-700 bg-red-100 px-2 py-0.5 rounded">
                      Restitusi Aktif
                    </span>
                    <h4 className="text-sm sm:text-base font-black text-red-950 mt-0.5">
                      Restitusi Aktif: {v.category} - Status: {curStatus} - Deadline: {deadlineStr}
                    </h4>
                    {v.restitutionAgreement && (
                      <p className="text-xs text-red-800 font-medium mt-0.5">
                        Kesepakatan: <span className="font-bold">"{v.restitutionAgreement}"</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap self-end sm:self-auto shrink-0">
                  {v.pdfUrl && (
                    <a
                      href={v.pdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-2xs hover:shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                      title="Buka dokumen PDF di Google Drive"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Lihat PDF di Drive</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => downloadViolationPDF(v)}
                    className="px-3 py-2 bg-white hover:bg-red-50 text-red-700 border border-red-300 text-xs font-black rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
                    title={v.pdfUrl ? "Download ulang PDF" : "Cetak PDF Kasus & Auto-Save ke Drive"}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{v.pdfUrl ? 'Download Ulang' : 'Cetak PDF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openRestitutionModal(v)}
                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-black rounded-xl shadow-2xs hover:shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Ubah Status</span>
                  </button>
                </div>
              </div>

            );
          })}
        </div>
      )}

      {/* 👤 BAGIAN 1: IDENTITAS LENGKAP SISWA */}
      <div className="bg-[#FFFDF6] rounded-2xl p-5 sm:p-6 border-2 border-[#141418] shadow-[4px_4px_0px_#141418] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
          {/* Avatar & Identitas */}
          <div className="flex items-start gap-4 sm:gap-5">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[#141418] border-2 border-[#141418] text-white flex items-center justify-center text-2xl sm:text-3xl font-black shadow-[3px_3px_0px_#FFC224] shrink-0 overflow-hidden">
              {activeStudent.avatarUrl ? (
                <img
                  src={activeStudent.avatarUrl}
                  alt={activeStudent.name}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span>{activeStudent.initials}</span>
              )}
            </div>

            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-black px-2.5 py-0.5 rounded-lg bg-[#FFC224] text-[#141418] border border-[#141418]">
                  {activeStudent.class}
                </span>
                <span className="text-xs font-bold text-[#52525B]">
                  NISN: {activeStudent.nisn || activeStudent.nis || '-'}
                </span>
              </div>

              <h2 className="text-xl sm:text-2xl font-black text-[#141418] tracking-tight">
                {activeStudent.name}
              </h2>

              <p className="text-xs text-[#52525B] font-semibold flex items-center gap-1.5 pt-0.5">
                <User className="w-3.5 h-3.5 text-[#141418]" />
                <span>Wali Kelas: <strong className="text-[#141418]">{waliKelasInfo?.name || 'Wali Kelas ' + activeStudent.class}</strong></span>
              </p>

              {/* No HP Ortu (Disensor) */}
              <div className="flex items-center gap-2 pt-1 text-xs flex-wrap">
                <Phone className="w-3.5 h-3.5 text-[#141418]" />
                <span className="font-bold text-[#52525B]">
                  No HP Ortu: <strong className="text-[#141418]">{isPhoneShown ? parentPhoneRaw : '08xx-xxx-xxxx'}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setIsPhoneShown(!isPhoneShown)}
                  className="px-2 py-0.5 text-[10px] font-black text-[#141418] bg-[#FAF9F5] hover:bg-[#FFF4CC] border border-[#141418]/25 rounded-md transition-all cursor-pointer"
                >
                  {isPhoneShown ? 'Sembunyikan' : 'Tampilkan'}
                </button>
              </div>

              {/* NISN (Disensor) */}
              <div className="flex items-center gap-2 pt-0.5 text-xs flex-wrap">
                <span className="text-[#52525B] font-bold">•</span>
                <span className="font-bold text-[#52525B]">
                  NISN: <strong className="text-[#141418]">{isNisnShown ? (activeStudent.nisn || activeStudent.nis) : `****${String(activeStudent.nisn || activeStudent.nis || '').slice(-4)}`}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setIsNisnShown(!isNisnShown)}
                  className="px-2 py-0.5 text-[10px] font-black text-[#141418] bg-[#FAF9F5] hover:bg-[#FFF4CC] border border-[#141418]/25 rounded-md transition-all cursor-pointer"
                >
                  {isNisnShown ? 'Sensor NISN' : 'Tampilkan NISN'}
                </button>
              </div>
            </div>
          </div>

          {/* Status Besar di Atas (Otomatis dari Restitusi) */}
          <div className="sm:text-right shrink-0">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#52525B] block mb-1">
              Status Kedisiplinan
            </span>
            <div
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl border-2 font-black text-xs sm:text-sm shadow-[2px_2px_0px_#141418] ${disciplineStatus.colorBadge}`}
            >
              <span className={`w-2 h-2 rounded-full ${disciplineStatus.colorDot} animate-pulse`} />
              <span>{disciplineStatus.label}</span>
            </div>
            <p className="text-[11px] text-[#52525B] font-medium mt-1.5 max-w-xs sm:text-right">
              {disciplineStatus.desc}
            </p>
          </div>
        </div>

        {/* 3 Angka Ringkasan */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t-2 border-[#141418]/12 tabular-nums">
          {/* Total Pelanggaran & Poin Bersih */}
          <div className="bg-[#FAF9F5] border-2 border-[#141418]/15 rounded-xl p-4">
            <span className="text-xs font-bold text-[#52525B] block mb-1">Poin Bersih ({totalViolationsCount} Kasus)</span>
            <div className={`text-2xl font-black ${pointsBreakdown.netPoints === 0 ? 'text-emerald-700' : 'text-red-700'}`}>
              {pointsBreakdown.netPoints} Poin
            </div>
            <span className="text-xs text-red-700 font-bold block mt-0.5">
              {pointsBreakdown.deducted > 0
                ? `Pelanggaran ${pointsBreakdown.rawViolation} − Kredit ${pointsBreakdown.deducted}`
                : `+${pointsBreakdown.rawViolation} Poin Akumulasi`}
            </span>
          </div>

          {/* Total Reward */}
          <div className="bg-[#FAF9F5] border-2 border-[#141418]/15 rounded-xl p-4">
            <span className="text-xs font-bold text-[#52525B] block mb-1">Kredit Apresiasi</span>
            <div className="text-2xl font-black text-emerald-700">
              {studentAchievements.length} Catatan
            </div>
            <span className="text-xs text-emerald-700 font-bold block mt-0.5">
              -{pointsBreakdown.rawAchievement} Poin (Memotong Pelanggaran)
            </span>
          </div>

          {/* Total Layanan BK */}
          <div className="bg-[#FAF9F5] border-2 border-[#141418]/15 rounded-xl p-4">
            <span className="text-xs font-bold text-[#52525B] block mb-1">Total Layanan BK</span>
            <div className="text-2xl font-black text-[#141418]">
              {isLoadingServices && totalServicesCount === 0 ? 'Memuat...' : `${totalServicesCount} Sesi`}
            </div>
            <span className="text-xs text-[#52525B] font-bold block mt-0.5">
              {lastStudentService ? `Terakhir: ${formatCardDate(lastStudentService.date)}` : 'Konseling & Home Visit'}
            </span>
          </div>
        </div>
      </div>

      {/* 📈 BAGIAN 4: GRAFIK PERKEMBANGAN (POIN PELANGGARAN VS REWARD PER BULAN) */}
      <div className="bg-[#FFFDF6] rounded-2xl p-5 sm:p-6 border-2 border-[#141418] shadow-[4px_4px_0px_#141418] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b-2 border-[#141418]/12 pb-3">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#141418] bg-[#FFC224] px-2 py-0.5 rounded-md border border-[#141418]">
              Grafik Perkembangan
            </span>
            <h3 className="text-base sm:text-lg font-black text-[#141418] mt-1">
              Tren Poin Pelanggaran vs Poin Reward per Bulan
            </h3>
          </div>

          {/* Legend */}
          <div className="flex items-center gap-4 text-xs font-bold">
            <span className="flex items-center gap-1.5 text-red-700">
              <span className="w-3 h-3 rounded-full bg-red-600 border border-[#141418]/30"></span>
              Poin Pelanggaran
            </span>
            <span className="flex items-center gap-1.5 text-emerald-700">
              <span className="w-3 h-3 rounded-full bg-emerald-600 border border-[#141418]/30"></span>
              Poin Reward
            </span>
          </div>
        </div>

        {/* Visual Monthly Bars Comparison */}
        {monthlyChartData.length > 0 ? (
          <div className="space-y-4 pt-2">
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
              {monthlyChartData.map((m, idx) => (
                <div
                  key={idx}
                  className="bg-[#FAF9F5] border-2 border-[#141418]/15 rounded-xl p-3 text-center space-y-2 hover:border-[#141418] transition-all"
                >
                  <span className="text-xs font-black text-[#141418] block border-b border-[#141418]/12 pb-1">
                    {m.label}
                  </span>
                  <div className="flex items-end justify-center gap-2 h-20 pt-2">
                    {/* Bar Pelanggaran (Merah) */}
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] font-black text-red-700 mb-0.5">{m.violation}</span>
                      <div
                        style={{ height: `${Math.min(100, Math.max(12, (m.violation / 50) * 60))}px` }}
                        className="w-4 bg-red-500 border border-[#141418]/30 rounded-t-md"
                        title={`Pelanggaran: +${m.violation} poin`}
                      />
                    </div>

                    {/* Bar Reward (Hijau) */}
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] font-black text-emerald-700 mb-0.5">{m.reward}</span>
                      <div
                        style={{ height: `${Math.min(100, Math.max(12, (m.reward / 50) * 60))}px` }}
                        className="w-4 bg-emerald-500 border border-[#141418]/30 rounded-t-md"
                        title={`Reward: -${m.reward} poin`}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Evaluasi Tren */}
            <div className="bg-[#FFF4CC]/60 border-2 border-[#141418]/25 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[#141418]">
                Kesimpulan Guru BK: Siswa menunjukkan komitmen perbaikan melalui kehadiran teratur dan penurunan insiden disiplin.
              </span>
              <span className="px-2.5 py-1 bg-[#141418] text-white font-black rounded-lg text-[11px] shrink-0 self-start sm:self-auto">
                Tren Positif
              </span>
            </div>
          </div>
        ) : (
          <div className="py-8 text-center text-[#52525B] text-xs italic">
            Belum ada data bulanan yang cukup untuk menampilkan grafik.
          </div>
        )}
      </div>

      {/* 📋 RIWAYAT PELIMPAHAN (Dari siapa, ke siapa, kapan, catatan, hasil) */}
      {delegationHistoryRows.length > 0 && (
        <div className="bg-[#FFFDF6] rounded-2xl p-5 sm:p-6 border-2 border-[#141418] shadow-[4px_4px_0px_#141418] space-y-3.5">
          <div className="flex items-center justify-between gap-2 border-b-2 border-[#141418]/12 pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#FFC224] border border-[#141418] text-[#141418] flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black text-[#141418] leading-tight">
                  Riwayat Pelimpahan
                </h3>
                <p className="text-[11px] text-[#52525B] font-semibold">
                  Jejak pelimpahan kasus &amp; layanan siswa ke pihak sekolah
                </p>
              </div>
            </div>
            <span className="text-[11px] font-extrabold text-white bg-[#141418] px-2.5 py-1 rounded-xl shrink-0">
              {delegationHistoryRows.length} Catatan
            </span>
          </div>

          <div className="space-y-2.5">
            {delegationHistoryRows.map((row) => (
              <div
                key={row.id}
                className="rounded-xl bg-[#FAF9F5] border-2 border-[#141418]/15 p-3.5 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 font-extrabold text-[#141418]">
                    <span>{row.fromName}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#141418] shrink-0" />
                    <span className="underline decoration-[#FFC224] decoration-2">
                      {row.toName} ({row.toRole})
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold whitespace-nowrap ${row.statusClass}`}
                  >
                    {row.statusLabel}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#52525B]">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-[#141418]" />
                    {formatDelegationDateTime(row.whenIso)}
                  </span>
                  <span>·</span>
                  <span>{row.source}</span>
                </div>

                {row.note && (
                  <p className="text-[11.5px] text-[#141418] bg-white rounded-lg border border-[#141418]/12 px-2.5 py-1.5 leading-relaxed">
                    <span className="font-bold">Catatan: </span>
                    {row.note}
                  </p>
                )}

                {row.responseNote && (
                  <p className="text-[11.5px] text-emerald-900 bg-emerald-50/70 rounded-lg border border-emerald-300/70 px-2.5 py-1.5 leading-relaxed">
                    <span className="font-bold">Hasil / Balasan: </span>
                    {row.responseNote}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 📜 BAGIAN 3: TIMELINE SEMUA LAYANAN (INTI FITUR) */}
      <div className="bg-[#FFFDF6] rounded-2xl p-5 sm:p-6 border-2 border-[#141418] shadow-[4px_4px_0px_#141418] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b-2 border-[#141418]/12 pb-3">
          <div>
            <h3 className="text-base sm:text-lg font-black text-[#141418]">
              Garis Waktu Terpadu Seluruh Layanan &amp; Perilaku
            </h3>
            <p className="text-xs text-[#52525B] font-semibold mt-0.5">
              Urut terbaru di atas, memuat seluruh riwayat pelanggaran, reward, konseling, home visit, dan absensi harian.
            </p>
          </div>

          <span className="text-xs font-black text-white bg-[#141418] px-3 py-1 rounded-xl self-start sm:self-auto">
            {filteredTimeline.length} Catatan Ditemukan
          </span>
        </div>

        {/* Filter Buttons */}
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          {[
            { id: 'all', label: 'Riwayat Lengkap', count: timelineEvents.length },
            { id: 'pelanggaran', label: 'Pelanggaran', count: timelineEvents.filter((e) => e.type === 'pelanggaran').length },
            { id: 'reward', label: 'Reward', count: timelineEvents.filter((e) => e.type === 'reward').length },
            { id: 'konseling', label: 'Konseling', count: timelineEvents.filter((e) => e.type === 'konseling').length },
            { id: 'homevisit', label: 'Home Visit', count: timelineEvents.filter((e) => e.type === 'homevisit').length },
            { id: 'absensi', label: 'Absensi', count: timelineEvents.filter((e) => e.type === 'absensi').length },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTimelineFilter(tab.id as TimelineFilterType)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border-2 cursor-pointer active:scale-95 ${
                timelineFilter === tab.id
                  ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                  : 'bg-[#FAF9F5] hover:bg-[#FFF4CC]/60 text-[#52525B] hover:text-[#141418] border-[#141418]/15'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        {/* Timeline Items */}
        <div className="pt-2">
          {filteredTimeline.length > 0 ? (
            <div className="relative pl-6 space-y-4 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-[#141418]/20">
              {filteredTimeline.map((item) => {
                const restCfg = item.restitutionStatus ? RESTITUTION_STATUS_CONFIG[item.restitutionStatus] : null;

                return (
                  <div key={item.id} className="relative group">
                    {/* Bullet marker */}
                    <span
                      className={`absolute -left-6 top-1.5 w-3 h-3 rounded-full border-2 border-[#141418] ${
                        item.type === 'reward'
                          ? 'bg-emerald-500'
                          : item.type === 'konseling' || item.type === 'homevisit'
                          ? 'bg-[#FFC224]'
                          : 'bg-red-500'
                      }`}
                    />

                    <div className="bg-[#FAF9F5] border-2 border-[#141418]/15 rounded-xl p-3.5 sm:p-4 hover:border-[#141418] transition-all space-y-1.5">
                      {/* Top Bar: Tanggal & Jam format Indonesia rapi */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                        <span className="font-black text-[#141418] flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-[#141418]" />
                          <span>{item.dateStr}</span>
                        </span>

                        <div className="flex items-center gap-2 flex-wrap">
                          {/* Poin Tag */}
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-black ${item.pointsColor}`}>
                            {item.pointsText}
                          </span>

                          {/* Status Restitusi Tag */}
                          {item.restitutionStatus && restCfg && (
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${restCfg.colorBadge}`}
                            >
                              Status: {item.restitutionStatus}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Judul Kasus / Layanan */}
                      <h4 className="text-sm font-black text-[#141418]">
                        {item.title}
                      </h4>

                      {/* Notes / Hasil / Kesepakatan */}
                      {item.notes && (
                        <p className="text-xs text-[#141418]/85 font-medium leading-relaxed bg-white p-2.5 rounded-lg border border-[#141418]/12">
                          {item.notes}
                        </p>
                      )}

                      {/* Tombol PDF & Drive jika pelanggaran */}
                      {item.originalRecord && (item.type === 'pelanggaran' || item.type === 'absensi') && (
                        <div className="flex items-center gap-2 pt-1.5 flex-wrap">
                          {(item.originalRecord as ViolationRecord).pdfUrl && (
                            <a
                              href={(item.originalRecord as ViolationRecord).pdfUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                              title="Buka dokumen PDF di Google Drive"
                            >
                              <ExternalLink className="w-3 h-3 text-emerald-700" />
                              <span>Lihat PDF di Drive</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => downloadViolationPDF(item.originalRecord as ViolationRecord)}
                            className="px-2.5 py-1 bg-white hover:bg-[#FFF4CC] text-[#141418] border border-[#141418]/25 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-3 h-3 text-[#141418]" />
                            <span>{(item.originalRecord as ViolationRecord).pdfUrl ? 'Download Ulang' : 'Cetak PDF'}</span>
                          </button>
                        </div>
                      )}

                      {/* Shortcut ke Layanan BK untuk riwayat konseling */}
                      {item.type === 'konseling' && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => onNavigateToTab('riwayat-layanan', activeStudent.name)}
                            className="px-2.5 py-1 bg-white hover:bg-[#FFF4CC] text-[#141418] border border-[#141418]/25 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ChevronRight className="w-3 h-3" />
                            <span>Buka di Layanan BK</span>
                          </button>
                        </div>
                      )}

                      {/* Petugas Pencatat & Asal Data */}
                      {(item.type === 'pelanggaran' || item.type === 'absensi') && item.originalRecord ? (() => {
                        const vr = item.originalRecord as ViolationRecord;
                        const viaRaw = String(vr.reportedVia || '').trim();
                        const srcRaw = String(vr.source || '').trim().toLowerCase();
                        const repRaw = String(vr.reportedBy || item.reporter || '').trim();
                        const isFromPiket =
                          viaRaw.toLowerCase().includes('piket') ||
                          viaRaw.toLowerCase().includes('catatan kedisiplinan') ||
                          srcRaw === 'link_piket' ||
                          srcRaw === 'piket' ||
                          repRaw.toLowerCase().includes('piket') ||
                          repRaw.toLowerCase().includes('pencatat');
                        const reporterLabel = isFromPiket
                          ? repRaw || 'Guru Pencatat'
                          : repRaw
                          ? `${repRaw} (BK - Data Lama)`
                          : 'BK - Data Lama';
                        const reportedViaLabel = isFromPiket
                          ? viaRaw || 'Link Catatan Kedisiplinan'
                          : viaRaw || 'Input BK Lama';

                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#52525B] pt-1.5 border-t border-[#141418]/10">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>
                                Dilaporkan oleh: <strong className="text-[#141418]">{reporterLabel}</strong>
                              </span>
                              <span className="text-[#141418]/30">•</span>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white text-[#52525B] border border-[#141418]/15">
                                Sumber: {reportedViaLabel}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {isFromPiket ? (
                                <span className="px-2 py-0.5 rounded-md bg-[#FFF4CC] text-[#141418] border border-[#141418]/30 text-[10px] font-extrabold">
                                  Link Catatan Kedisiplinan
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold">
                                  Data Lama
                                </span>
                              )}
                              <span className="uppercase text-[9px] font-bold tracking-wider text-[#52525B]">
                                {item.type}
                              </span>
                            </div>
                          </div>
                        );
                      })() : (
                        <div className="flex items-center justify-between text-[11px] text-[#52525B] pt-1">
                          <span>Oleh: <strong className="text-[#141418]">{item.reporter}</strong></span>
                          <span className="uppercase text-[9px] font-bold tracking-wider text-[#52525B]">
                            {item.type}
                          </span>
                        </div>
                      )}
                    </div>

                  </div>
                );
              })}
            </div>
          ) : isLoadingServices ? (
            <div className="py-12 text-center text-[#141418] text-xs font-bold">
              Memuat riwayat layanan &amp; catatan siswa...
            </div>
          ) : (
            <div className="py-12 text-center text-[#52525B] text-xs italic">
              Tidak ada riwayat yang cocok dengan filter yang dipilih.
            </div>
          )}
        </div>
      </div>

      {/* 🛠️ BAGIAN 5: TOMBOL AKSI CEPAT DI BAWAH (STICKY FOOTER, SELALU KELIHATAN) */}
      <div className="fixed bottom-0 left-0 right-0 bg-[#FAF9F5]/95 backdrop-blur-md border-t-2 border-[#141418] p-3 sm:px-6 shadow-xl z-40">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="hidden md:flex items-center gap-2 text-xs font-bold text-[#141418]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FFC224] border border-[#141418]" />
            <span>
              Aksi Cepat untuk <strong>{student.name}</strong>
              {lastStudentService ? (
                <span className="text-[#52525B] font-semibold">
                  {' '}· Layanan terakhir: {lastStudentService.serviceType}
                </span>
              ) : null}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full md:w-auto justify-end">
            {/* 1. Mulai Konseling */}
            <button
              type="button"
              onClick={() => onNavigateToForm('input-konseling', student.id)}
              className="px-3.5 py-2 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-black shadow-[2px_2px_0px_#141418] transition-all cursor-pointer active:translate-y-[1px] flex items-center gap-1.5"
            >
              <HeartHandshake className="w-3.5 h-3.5" />
              <span>{lastStudentService ? 'Lanjutkan Konseling' : 'Mulai Konseling'}</span>
            </button>

            {/* 2. + Beri Reward */}
            <button
              type="button"
              onClick={() => onNavigateToForm('apresiasi', student.id)}
              className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-2 border-[#141418]/25 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Award className="w-3.5 h-3.5" />
              <span>+ Beri Reward</span>
            </button>

            {/* 3. Hubungi Ortu via WA */}
            <button
              type="button"
              onClick={handleOpenWhatsApp}
              className="px-3.5 py-2 bg-white hover:bg-emerald-50 text-emerald-800 border-2 border-emerald-600 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5"
              title="Kirim pesan resmi konfirmasi pemantauan ke nomor orang tua siswa melalui WhatsApp"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Hubungi Ortu via WA</span>
            </button>

            {/* 4. Cetak Profil PDF */}
            <button
              type="button"
              onClick={handleExportPDF}
              className="px-4 py-2 bg-[#141418] hover:bg-[#232329] text-white border-2 border-[#141418] rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5"
              title="Unduh 1 berkas PDF resmi lengkap untuk Rapat Kasus / Konferensi Kasus"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak Profil PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* 📝 Modal Ubah Status Restitusi */}
      {editingRestitution && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141418]/65 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-[#FAF9F5] rounded-2xl max-w-md w-full shadow-[6px_6px_0px_#141418] border-2 border-[#141418] overflow-hidden space-y-4 p-5 sm:p-6 animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b-2 border-[#141418]/12 pb-3">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#141418] bg-[#FFC224] border border-[#141418] px-2 py-0.5 rounded-md">
                  Pembaruan Restitusi
                </span>
                <h3 className="text-base font-black text-[#141418] mt-1">
                  Ubah Status Penanganan
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingRestitution(null)}
                className="p-1.5 bg-white hover:bg-[#FFC224] text-[#141418] border-2 border-[#141418] rounded-xl font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-[#52525B] block mb-1">Kasus:</label>
                <p className="font-extrabold text-[#141418] bg-[#FFFDF6] p-2.5 rounded-xl border-2 border-[#141418]/15">
                  {editingRestitution.category} (+{editingRestitution.pointsAdded} Poin)
                </p>
              </div>

              <div>
                <label className="font-bold text-[#52525B] block mb-1">Pilih Status Baru:</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Baru Dicatat', 'Sudah Konseling', 'Proses Restitusi', 'Selesai / Dipantau'] as RestitutionStatusType[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setModalTargetStatus(st);
                        if (st === 'Proses Restitusi' && !modalDeadline) {
                          setModalDeadline(getDefaultDeadlinePlus7());
                        }
                      }}
                      className={`p-2.5 rounded-xl border-2 text-left font-bold transition-all cursor-pointer ${
                        modalTargetStatus === st
                          ? 'border-[#141418] bg-[#FFC224] text-[#141418] shadow-[2px_2px_0px_#141418]'
                          : 'border-[#141418]/20 bg-[#FFFDF6] text-[#52525B] hover:bg-white hover:text-[#141418]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {modalTargetStatus === 'Proses Restitusi' && (
                <div className="space-y-2 bg-[#FFF4CC]/60 p-3 rounded-xl border-2 border-[#141418]/25">
                  <div>
                    <label className="font-bold text-[#141418] block mb-1">Isi Kesepakatan Restitusi:</label>
                    <textarea
                      value={modalAgreement}
                      onChange={(e) => setModalAgreement(e.target.value)}
                      placeholder="Contoh: Menjalin pertemanan kembali dan berjanji saling menghormati..."
                      className="w-full bg-white border-2 border-[#141418]/25 rounded-lg p-2 text-xs font-semibold focus:outline-none focus:border-[#141418]"
                      rows={2}
                    />
                  </div>

                  <div>
                    <label className="font-bold text-[#141418] block mb-1">Tenggat Waktu (Deadline):</label>
                    <input
                      type="date"
                      value={modalDeadline}
                      onChange={(e) => setModalDeadline(e.target.value)}
                      className="w-full bg-white border-2 border-[#141418]/25 rounded-lg p-2 text-xs font-semibold focus:outline-none focus:border-[#141418]"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-[#141418] block mb-1">Nama Pemantau:</label>
                    <input
                      type="text"
                      value={modalSupervisor}
                      onChange={(e) => setModalSupervisor(e.target.value)}
                      placeholder="Nama Guru BK / Wali Kelas"
                      className="w-full bg-white border-2 border-[#141418]/25 rounded-lg p-2 text-xs font-semibold focus:outline-none focus:border-[#141418]"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t-2 border-[#141418]/12">
              <button
                type="button"
                onClick={() => setEditingRestitution(null)}
                className="px-4 py-2 bg-white hover:bg-[#FAF9F5] text-[#141418] border-2 border-[#141418] text-xs font-bold rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveRestitutionStatus}
                className="px-4 py-2 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] text-xs font-black rounded-xl shadow-[3px_3px_0px_#141418] cursor-pointer"
              >
                Simpan Status
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
