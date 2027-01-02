import React, { useState, useMemo, useEffect } from 'react';
import {
  HeartHandshake,
  Search,
  Calendar,
  FileText,
  Download,
  Eye,
  Edit2,
  X,
  CheckCircle2,
  UserCheck,
  Tag,
  Plus,
  ClipboardCheck,
  Clock,
  User,
  Users,
  Printer,
} from 'lucide-react';
import type { PusatBerkasPreset } from './PusatBerkasView';
import {
  BKComponentType,
  Student,
  CounselingService,
  Counselor,
  ProgramEvaluation,
  EvaluationJenisMasalah,
  EvaluationTeknikType,
  EvaluationTujuanType,
  HomeVisitRecord,
} from '../types';
import { getEffectiveCounselorId } from '../utils/superAdminConfig';
import {
  getServiceSasaranDisplay,
  getServiceTargetScope,
  isTanpaSiswaService,
  ServiceTargetScope,
} from '../utils/serviceTargetHelper';
import {
  EVALUATION_JENIS_MASALAH,
  EVALUATION_TEKNIK_OPTIONS,
  EVALUATION_TUJUAN_OPTIONS,
  LEGACY_PROBLEM_LABELS,
  getEffectiveServiceEvalScore,
  inferJenisMasalahFromService,
  inferTeknikFromService,
  inferTujuanFromService,
  isLegacyJenisMasalah,
  mapJenisMasalahToBidang,
  mapLegacyProblemToStandardJenisMasalah,
} from '../utils/evaluationHelpers';
import {
  downloadRekapSemuaLayananPDF,
  downloadRekapLayananPerSiswaPDF,
} from '../utils/pdfGenerator';
import { exportServicesToIcs } from '../utils/calendarSync';
import { showToast } from '../utils/toast';
import { formatCardDate, formatCardTime } from '../utils/dateFormatter';
import { fetchCollectionFallbackOnce } from '../utils/firestoreSync';
import LayananDetailModal from './LayananDetailModal';

export type ServiceTimeFilter = 'semua' | 'hari-ini' | 'minggu-ini' | 'bulan-ini';
export type ServiceKindFilter =
  | 'semua'
  | 'Klasikal'
  | 'Kelompok'
  | 'Individu'
  | 'Konseling'
  | 'Home Visit'
  | 'Dukungan Sistem';
export type ServiceTeacherFilter = 'semua' | 'saya';

interface RiwayatLayananViewProps {
  services: CounselingService[];
  homeVisits?: HomeVisitRecord[];
  students: Student[];
  serviceEvaluations?: ProgramEvaluation[];
  activeCounselor?: Counselor;
  onNavigateToTab?: (tab: string, query?: string) => void;
  onNavigateToForm?: (form: string, studentId?: string) => void;
  onEditService?: (service: CounselingService) => void;
  onUpdateService?: (service: CounselingService) => void;
  onUpdateServiceStatus?: (serviceId: string, status: 'Terjadwal' | 'Selesai' | 'Dibatalkan') => void;
  onSaveServiceEvaluation?: (evaluation: ProgramEvaluation) => void;
  onDeleteService?: (serviceId: string, skipConfirm?: boolean) => void;
  onEvaluateService?: (service: CounselingService) => void;
  embeddedMode?: boolean;
  onOpenPusatBerkas?: (preset: PusatBerkasPreset) => void;
}

function getLocalYmd(dateObj: Date): string {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getWeekBoundsYmd(now: Date): { startYmd: string; endYmd: string } {
  const day = now.getDay(); // 0 = Sun, 1 = Mon...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return {
    startYmd: getLocalYmd(monday),
    endYmd: getLocalYmd(sunday),
  };
}

function matchesKindFilter(srv: CounselingService, filter: ServiceKindFilter): boolean {
  if (filter === 'semua') return true;
  if (filter === 'Dukungan Sistem') return isTanpaSiswaService(srv);
  if (isTanpaSiswaService(srv)) return false;
  const t = String(srv.serviceType || '').toLowerCase();
  const tgt = String(srv.targetType || '').toLowerCase();
  if (filter === 'Klasikal') return tgt === 'klasikal' || t.includes('klasikal');
  if (filter === 'Kelompok') return tgt === 'kelompok' || t.includes('kelompok');
  if (filter === 'Individu') return tgt === 'individu' || t.includes('individual') || t.includes('perorangan');
  if (filter === 'Konseling') return t.includes('konseling');
  if (filter === 'Home Visit') {
    return t.includes('home visit') || t.includes('kunjungan rumah') || tgt === 'home visit';
  }
  return true;
}

function getServiceCategoryBadge(srv: CounselingService): string {
  if (isTanpaSiswaService(srv)) return 'Dukungan Sistem';
  const t = String(srv.serviceType || '').toLowerCase();
  if (t.includes('home visit') || t.includes('kunjungan rumah')) return 'Home Visit';
  if (srv.targetType) return srv.targetType;
  if (t.includes('klasikal')) return 'Klasikal';
  if (t.includes('kelompok')) return 'Kelompok';
  if (t.includes('konseling')) return 'Konseling';
  return 'Layanan BK';
}

function getDisplayStudentOrClass(srv: CounselingService): string {
  return getServiceSasaranDisplay(srv, {
    includeClassCount: true,
    compactPreview: true,
  });
}

function getSortScore(srv: CounselingService): string {
  const d = String(srv.date || '0000-00-00');
  const t = String(srv.startTime || '00:00');
  const u = String((srv as any).updatedAt || (srv as any).createdAt || '');
  return `${d}T${t}|${u}`;
}

function normalizeClassLabel(raw: unknown): string {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!cleaned || cleaned === '-' || cleaned === 'SEMUA' || cleaned === 'NULL' || cleaned === 'UNDEFINED') {
    return '';
  }
  return cleaned;
}

function getServiceClasses(srv: CounselingService): string[] {
  const found = new Set<string>();
  const add = (raw: unknown) => {
    const label = normalizeClassLabel(raw);
    if (label) found.add(label);
  };
  (srv.students || []).forEach((st) => add(st?.class));
  const anySrv = srv as any;
  add(anySrv.studentClass);
  add(anySrv.kelas);
  add(anySrv.className);
  add(anySrv.rombel);
  add(srv.specificDetails?.klasikal?.kelas);
  add(srv.specificDetails?.blokC?.klasikal?.kelas);
  return Array.from(found);
}

export const RiwayatLayananView: React.FC<RiwayatLayananViewProps> = ({
  services: propServices = [],
  homeVisits = [],
  students = [],
  serviceEvaluations = [],
  activeCounselor,
  onNavigateToTab,
  onNavigateToForm,
  onEditService,
  onUpdateService,
  onUpdateServiceStatus,
  onSaveServiceEvaluation,
  onDeleteService,
  onEvaluateService,
  embeddedMode = false,
  onOpenPusatBerkas,
}) => {
  const [fallbackServices, setFallbackServices] = useState<CounselingService[]>([]);

  useEffect(() => {
    if (embeddedMode) return;
    if (propServices.length > 0) {
      if (fallbackServices.length > 0) setFallbackServices([]);
      return;
    }
    let cancelled = false;
    fetchCollectionFallbackOnce('services', activeCounselor?.schoolId)
      .then((docs) => {
        if (!cancelled && Array.isArray(docs) && docs.length > 0) {
          setFallbackServices(docs as CounselingService[]);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [embeddedMode, propServices.length, activeCounselor?.schoolId]);

  const rawServices = propServices.length > 0 ? propServices : fallbackServices;

  // Gabungkan catatan Home Visit yang belum terwakili di daftar layanan agar satu pintu Data Layanan lengkap
  const services = useMemo<CounselingService[]>(() => {
    if (!homeVisits || homeVisits.length === 0) return rawServices;

    const existingHvKeys = new Set<string>();
    rawServices.forEach((srv) => {
      const t = String(srv.serviceType || '').toLowerCase();
      if (!t.includes('home visit') && !t.includes('kunjungan rumah')) return;
      const d = String(srv.date || '').slice(0, 10);
      (srv.students || []).forEach((st) => {
        if (st.id) existingHvKeys.add(`${d}|id:${st.id}`);
        if (st.name) existingHvKeys.add(`${d}|name:${st.name.trim().toLowerCase()}`);
      });
    });

    const mappedHomeVisits: CounselingService[] = [];
    homeVisits.forEach((hv) => {
      if (!hv || hv.isDeleted) return;
      const d = String(hv.date || '').slice(0, 10);
      const nameKey = `${d}|name:${String(hv.studentName || '').trim().toLowerCase()}`;
      const idKey = `${d}|id:${String(hv.studentId || '').trim()}`;
      if (existingHvKeys.has(nameKey) || (hv.studentId && existingHvKeys.has(idKey))) {
        return;
      }
      mappedHomeVisits.push({
        id: `hv_${hv.id}`,
        date: hv.date || '',
        startTime: '',
        endTime: '',
        serviceType: 'Kunjungan Rumah (Home Visit)',
        bkComponent: 'Layanan Responsif',
        bidangBimbingan: hv.bidangBimbingan,
        targetType: 'Individu',
        students: hv.studentName
          ? [
              {
                id: hv.studentId || `hv_st_${hv.id}`,
                name: hv.studentName,
                class: hv.studentClass || '-',
                nis: hv.studentNis || '',
                nisn: hv.nisn || hv.studentNisn || '',
                initials: hv.studentName
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0] || '')
                  .join('')
                  .toUpperCase(),
                gender: 'L',
                status: 'Aktif',
                violationPoints: 0,
                bkServicesCount: 0,
              } as Student,
            ]
          : [],
        problem: hv.purpose || `Home Visit: ${hv.studentName || 'Siswa'}`,
        description: hv.result || '',
        output: hv.result || '',
        followUp: hv.agreement || '',
        attachments: hv.photoUrl
          ? [{ name: hv.photoName || 'Foto Home Visit', size: '' }]
          : [],
        status: 'Selesai',
        counselorName: hv.counselorName || activeCounselor?.name || 'Guru BK',
        counselorId: hv.counselorId || activeCounselor?.id || '',
        schoolId: hv.schoolId || activeCounselor?.schoolId,
        specificDetails: {
          alamatKunjungan: hv.address,
          pihakDitemui: hv.parentNameMet,
          hasilObservasiKeluarga: hv.result,
          isHomeVisitRecord: true,
          homeVisitRecordId: hv.id,
        } as any,
      });
    });

    return [...rawServices, ...mappedHomeVisits];
  }, [rawServices, homeVisits, activeCounselor?.name, activeCounselor?.id, activeCounselor?.schoolId]);

  // Search & Filter (Jenis, Kelas, Siswa, Bulan, Waktu, Guru)
  const [searchTerm, setSearchTerm] = useState('');
  const [timeFilter, setTimeFilter] = useState<ServiceTimeFilter>('semua');
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [classFilter, setClassFilter] = useState<string>('semua');
  const [studentFilter, setStudentFilter] = useState<string>('');
  const [kindFilter, setKindFilter] = useState<ServiceKindFilter>('semua');
  const [scopeFilter, setScopeFilter] = useState<'semua' | ServiceTargetScope>('semua');
  const [teacherFilter, setTeacherFilter] = useState<ServiceTeacherFilter>('semua');

  // Detail Modal & PDF Modals
  const [detailService, setDetailService] = useState<CounselingService | null>(null);
  const [showStudentPdfModal, setShowStudentPdfModal] = useState(false);
  const [selectedStudentForPdf, setSelectedStudentForPdf] = useState<Student | null>(null);
  const [studentSearchForPdf, setStudentSearchForPdf] = useState('');

  // Perbaiki Klasifikasi Modal State
  const [fixClassifyTarget, setFixClassifyTarget] = useState<CounselingService | null>(null);
  const [fixJenisMasalah, setFixJenisMasalah] = useState<EvaluationJenisMasalah>('Terlambat');
  const [fixAlasanLainnya, setFixAlasanLainnya] = useState('');
  const [fixTujuan, setFixTujuan] = useState<EvaluationTujuanType>('Mengubah Perilaku');
  const [fixTeknik, setFixTeknik] = useState<EvaluationTeknikType>('Konseling Kelompok');
  const [fixKeparahan, setFixKeparahan] = useState(3);
  const [fixFrekuensi, setFixFrekuensi] = useState(3);
  const [fixMotivasiAwal, setFixMotivasiAwal] = useState(3);

  // Map evaluated serviceId -> ProgramEvaluation
  const evalByServiceId = useMemo(() => {
    const map = new Map<string, ProgramEvaluation>();
    (serviceEvaluations || []).forEach((ev) => {
      if (ev && ev.serviceId) map.set(ev.serviceId, ev);
    });
    return map;
  }, [serviceEvaluations]);

  const isLegacyServiceRecord = (srv: CounselingService, linkedEval?: ProgramEvaluation): boolean => {
    const blokB = srv.specificDetails?.blokB;
    if (blokB?.jenisMasalah) {
      if (isLegacyJenisMasalah(blokB.jenisMasalah)) return true;
      if (blokB.jenisMasalah === 'Lainnya' && !String(blokB.alasanMasalahLainnya || '').trim()) return true;
      return false;
    }
    const lowerType = String(srv.serviceType || '').toLowerCase();
    const isFourRevisedType =
      lowerType.includes('kelompok') ||
      lowerType.includes('mediasi') ||
      lowerType.includes('klasikal') ||
      lowerType.includes('observasi') ||
      lowerType.includes('wawancara') ||
      lowerType.includes('alih tangan') ||
      lowerType.includes('referral');
    if (isFourRevisedType) return true;
    const probLower = String(srv.problem || '').toLowerCase();
    if (LEGACY_PROBLEM_LABELS.some((lbl) => probLower.includes(lbl.toLowerCase()))) return true;
    if (linkedEval && (isLegacyJenisMasalah(linkedEval.jenisMasalah) || linkedEval.jenisMasalah === 'Lainnya')) {
      return true;
    }
    return false;
  };

  const openFixClassifyModal = (srv: CounselingService) => {
    const linkedEval = evalByServiceId.get(srv.id);
    const blokB = srv.specificDetails?.blokB;
    const rawCandidate = blokB?.jenisMasalah || linkedEval?.jenisMasalah || srv.problem || '';
    const mapped =
      EVALUATION_JENIS_MASALAH.includes(rawCandidate as EvaluationJenisMasalah)
        ? (rawCandidate as EvaluationJenisMasalah)
        : mapLegacyProblemToStandardJenisMasalah(rawCandidate) !== 'Lainnya'
          ? mapLegacyProblemToStandardJenisMasalah(rawCandidate)
          : inferJenisMasalahFromService(srv);

    setFixJenisMasalah(mapped);
    setFixAlasanLainnya(blokB?.alasanMasalahLainnya || linkedEval?.alasanMasalahLainnya || '');
    setFixTujuan(blokB?.tujuanLayanan || linkedEval?.tujuanLayanan || inferTujuanFromService(srv));
    setFixTeknik(blokB?.teknik || linkedEval?.teknikDipakai || inferTeknikFromService(srv));
    setFixKeparahan(blokB?.baseline?.keparahan ?? linkedEval?.baseline?.keparahan ?? 3);
    setFixFrekuensi(blokB?.baseline?.frekuensi ?? linkedEval?.baseline?.frekuensi ?? 3);
    setFixMotivasiAwal(blokB?.baseline?.motivasiAwal ?? linkedEval?.baseline?.motivasiAwal ?? 3);
    setFixClassifyTarget(srv);
  };

  const handleSaveFixClassification = () => {
    if (!fixClassifyTarget || !onUpdateService) return;
    if (fixJenisMasalah === 'Lainnya' && !fixAlasanLainnya.trim()) {
      showToast('⚠️ Jika memilih "Lainnya", wajib mengisi 1 kalimat alasan.', 'warning');
      return;
    }

    const prevDetails = fixClassifyTarget.specificDetails || {};
    const nextBlokB = {
      jenisMasalah: fixJenisMasalah,
      alasanMasalahLainnya: fixJenisMasalah === 'Lainnya' ? fixAlasanLainnya.trim() : undefined,
      tujuanLayanan: fixTujuan,
      teknik: fixTeknik,
      baseline: {
        keparahan: fixKeparahan,
        frekuensi: fixFrekuensi,
        motivasiAwal: fixMotivasiAwal,
        baselineDariIngatan: true as const,
      },
    };
    const nextBidang = mapJenisMasalahToBidang(fixJenisMasalah);
    const mappedBkComp: BKComponentType =
      nextBidang === 'Perencanaan Individual'
        ? 'Peminatan & Perencanaan Individual'
        : nextBidang === 'Dukungan Sistem'
          ? 'Layanan Dukungan Sistem'
          : nextBidang;
    const updatedService: CounselingService = {
      ...fixClassifyTarget,
      bkComponent: fixClassifyTarget.bkComponent || mappedBkComp,
      specificDetails: {
        ...prevDetails,
        blokB: nextBlokB,
      },
    };

    onUpdateService(updatedService);
    if (detailService?.id === updatedService.id) {
      setDetailService(updatedService);
    }

    const linkedEval = evalByServiceId.get(fixClassifyTarget.id);
    if (linkedEval && onSaveServiceEvaluation) {
      onSaveServiceEvaluation({
        ...linkedEval,
        bidang: nextBidang,
        jenisMasalah: fixJenisMasalah,
        alasanMasalahLainnya: fixJenisMasalah === 'Lainnya' ? fixAlasanLainnya.trim() : undefined,
        tujuanLayanan: fixTujuan,
        teknikDipakai: fixTeknik,
        baseline: {
          ...linkedEval.baseline,
          keparahan: fixKeparahan,
          frekuensi: fixFrekuensi,
          motivasiAwal: fixMotivasiAwal,
          baselineDariIngatan: true,
        },
        updatedAt: new Date().toISOString(),
      });
    }

    showToast('✅ Klasifikasi layanan lama berhasil diperbarui tanpa menghapus data.', 'success');
    setFixClassifyTarget(null);
  };

  // Date & Week calculations for filtering and summary
  const { todayYmd, weekStartYmd, weekEndYmd, monthPrefix, thisWeekCount } = useMemo(() => {
    const now = new Date();
    const today = getLocalYmd(now);
    const { startYmd, endYmd } = getWeekBoundsYmd(now);
    const mPrefix = today.slice(0, 7); // YYYY-MM
    const countWeek = services.filter((srv) => {
      const d = String(srv.date || '').slice(0, 10);
      return d >= startYmd && d <= endYmd;
    }).length;
    return {
      todayYmd: today,
      weekStartYmd: startYmd,
      weekEndYmd: endYmd,
      monthPrefix: mPrefix,
      thisWeekCount: countWeek,
    };
  }, [services]);

  // Base filtered services (search + time + counselor) used for accurate 3-scope summary counts
  const baseScopedServices = useMemo(() => {
    return [...services].filter((srv) => {
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const anySrv = srv as any;
        const matchStudent = (srv.students || []).some(
          (st) =>
            String(st.name || '').toLowerCase().includes(q) ||
            String(st.class || '').toLowerCase().includes(q) ||
            String(st.nisn || st.nis || '').toLowerCase().includes(q) ||
            String(st.nis || '').toLowerCase().includes(q)
        );
        const matchTopStudent =
          String(anySrv.studentName || anySrv.namaSiswa || anySrv.nama || '').toLowerCase().includes(q) ||
          String(anySrv.studentClass || anySrv.kelas || anySrv.className || anySrv.rombel || '').toLowerCase().includes(q) ||
          String(anySrv.nisn || anySrv.nis || anySrv.studentNis || '').toLowerCase().includes(q);
        const klasikalClass = String(
          srv.specificDetails?.klasikal?.kelas || srv.specificDetails?.blokC?.klasikal?.kelas || ''
        ).toLowerCase();
        const matchClass = klasikalClass.includes(q);
        const matchType = String(srv.serviceType || '').toLowerCase().includes(q);
        const matchProblem =
          String(srv.problem || '').toLowerCase().includes(q) ||
          String(anySrv.description || anySrv.isiCatatan || anySrv.catatan || '').toLowerCase().includes(q);
        const matchCounselor = String(srv.counselorName || '').toLowerCase().includes(q);
        const matchPihak = String(srv.specificDetails?.pihakTerkait || '').toLowerCase().includes(q);
        if (!matchStudent && !matchTopStudent && !matchClass && !matchType && !matchProblem && !matchCounselor && !matchPihak) {
          return false;
        }
      }

      if (monthFilter) {
        const d = String(srv.date || '').slice(0, 7);
        if (d !== monthFilter) return false;
      } else if (timeFilter !== 'semua') {
        const d = String(srv.date || '').slice(0, 10);
        if (timeFilter === 'hari-ini' && d !== todayYmd) return false;
        if (timeFilter === 'minggu-ini' && (d < weekStartYmd || d > weekEndYmd)) return false;
        if (timeFilter === 'bulan-ini' && !d.startsWith(monthPrefix)) return false;
      }

      if (classFilter !== 'semua') {
        const srvClasses = getServiceClasses(srv);
        if (!srvClasses.includes(classFilter)) return false;
      }

      if (studentFilter) {
        const sf = studentFilter.trim().toLowerCase();
        const matchSt = (srv.students || []).some(
          (st) =>
            String(st.id || '').trim().toLowerCase() === sf ||
            String(st.name || '').trim().toLowerCase() === sf
        );
        const anySrv = srv as any;
        const matchTop =
          String(anySrv.studentId || '').trim().toLowerCase() === sf ||
          String(anySrv.studentName || '').trim().toLowerCase() === sf;
        if (!matchSt && !matchTop) return false;
      }

      if (teacherFilter === 'saya' && activeCounselor) {
        const myId = String(activeCounselor.id || '').trim().toLowerCase();
        const myEffectiveId = String(getEffectiveCounselorId(activeCounselor) || '').trim().toLowerCase();
        const myName = String(activeCounselor.name || '').trim().toLowerCase();
        const sId = String(srv.counselorId || '').trim().toLowerCase();
        const sName = String(srv.counselorName || '').trim().toLowerCase();
        const isMatch = (myId && sId === myId) || (myEffectiveId && sId === myEffectiveId) || (myName && sName === myName);
        if (!isMatch) return false;
      }

      return true;
    });
  }, [
    services,
    searchTerm,
    timeFilter,
    monthFilter,
    classFilter,
    studentFilter,
    teacherFilter,
    activeCounselor,
    todayYmd,
    weekStartYmd,
    weekEndYmd,
    monthPrefix,
  ]);

  const scopeCounts = useMemo(() => {
    let siswa = 0;
    let kelas = 0;
    let tanpaSiswa = 0;
    for (const srv of baseScopedServices) {
      const scope = getServiceTargetScope(srv);
      if (scope === 'tanpa_siswa') tanpaSiswa += 1;
      else if (scope === 'kelas') kelas += 1;
      else siswa += 1;
    }
    return { siswa, kelas, tanpaSiswa };
  }, [baseScopedServices]);

  // Filtered Services List (Sorted Newest First)
  const filteredServices = useMemo(() => {
    return baseScopedServices
      .filter((srv) => {
        if (scopeFilter !== 'semua' && getServiceTargetScope(srv) !== scopeFilter) {
          return false;
        }
        if (!matchesKindFilter(srv, kindFilter)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => getSortScore(b).localeCompare(getSortScore(a)));
  }, [baseScopedServices, scopeFilter, kindFilter]);

  const filteredStudentsForPdf = useMemo(() => {
    const q = studentSearchForPdf.trim().toLowerCase();
    if (!q) return students.slice(0, 10);
    return students
      .filter((s) => s.name.toLowerCase().includes(q) || s.class.toLowerCase().includes(q))
      .slice(0, 10);
  }, [students, studentSearchForPdf]);

  const studentFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    (students || []).forEach((s) => {
      if (!s || s.isDeleted || !s.name) return;
      const key = s.name.trim().toLowerCase();
      if (!map.has(key)) map.set(key, `${s.name}${s.class ? ` (${s.class})` : ''}`);
    });
    services.forEach((srv) => {
      (srv.students || []).forEach((s) => {
        if (!s || !s.name) return;
        const key = s.name.trim().toLowerCase();
        if (!map.has(key)) map.set(key, `${s.name}${s.class ? ` (${s.class})` : ''}`);
      });
    });
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id'));
  }, [students, services]);

  const availableClasses = useMemo(() => {
    const classSet = new Set<string>();
    services.forEach((srv) => {
      getServiceClasses(srv).forEach((cls) => classSet.add(cls));
    });
    return Array.from(classSet).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  }, [services]);

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    Boolean(monthFilter) ||
    classFilter !== 'semua' ||
    Boolean(studentFilter) ||
    timeFilter !== 'semua' ||
    kindFilter !== 'semua' ||
    scopeFilter !== 'semua' ||
    teacherFilter !== 'semua';

  const counselorLabel = activeCounselor?.name
    ? activeCounselor.name.split(',')[0].trim()
    : 'Guru Saya';

  return (
    <div className={embeddedMode ? 'space-y-4' : 'space-y-5 max-w-[1100px] mx-auto pb-24 md:pb-8 animate-in fade-in duration-200'}>
      {/* ========================================================================= */}
      {/* HEADER DATA LAYANAN + TOMBOL UTAMA                                        */}
      {/* ========================================================================= */}
      {!embeddedMode && (
        <div className="neo-card p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="min-w-0">
              <h1
                className="text-[17px] font-extrabold text-[#141418] tracking-[-0.02em] leading-tight"
                style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
              >
                Data Layanan
              </h1>
              <p className="text-[11px] text-[#52525B] font-medium mt-0.5">
                Semua layanan yang sudah diinput termasuk Home Visit. Tekan baris untuk lihat atau ubah.
              </p>
            </div>

            {/* Compact Action Buttons (mustard primary, clean white secondary) */}
            <div className="flex items-center gap-1.5 flex-wrap shrink-0">
              {onNavigateToForm && (
                <button
                  type="button"
                  onClick={() => onNavigateToForm('tambah-layanan')}
                  className="h-9 inline-flex items-center justify-center gap-1.5 px-3.5 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418]/15 shadow-[0_2px_6px_rgba(255,194,36,0.24)] rounded-[10px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Input Layanan</span>
                </button>
              )}

              {onNavigateToTab && (
                <button
                  type="button"
                  onClick={() => onNavigateToTab('evaluasi-program')}
                  className="h-9 inline-flex items-center justify-center gap-1 px-2.5 bg-white hover:bg-[#FAF9F5] text-[#141418] border border-[#141418]/14 rounded-[10px] text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors"
                  title="Buka Evaluasi Layanan & Program"
                >
                  <ClipboardCheck className="w-3.5 h-3.5 text-[#52525B]" />
                  <span>Evaluasi</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (onOpenPusatBerkas) {
                    onOpenPusatBerkas({
                      docId: 'rekap-layanan',
                      searchQuery: searchTerm.trim() || undefined,
                    });
                    return;
                  }
                  if (filteredServices.length === 0) {
                    showToast('Tidak ada data layanan untuk diekspor ke PDF.', 'warning');
                    return;
                  }
                  downloadRekapSemuaLayananPDF({
                    services: filteredServices,
                    filterInfo: 'Daftar Layanan BK',
                    counselorOverride: activeCounselor,
                  });
                }}
                className="h-9 inline-flex items-center justify-center gap-1 px-2.5 bg-white hover:bg-[#FAF9F5] text-[#141418] border border-[#141418]/14 rounded-[10px] text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors"
                title="Cetak rekap layanan di Dokumen BK"
              >
                <Printer className="w-3.5 h-3.5 text-[#52525B]" />
                <span>Cetak</span>
              </button>
            </div>
          </div>

          {/* Ringkasan Terpisah: Layanan Siswa, Kelas, Dukungan Sistem */}
          <div className="grid grid-cols-3 gap-2 tabular-nums">
            <button
              type="button"
              onClick={() => setScopeFilter((prev) => (prev === 'siswa' ? 'semua' : 'siswa'))}
              className={`p-2 rounded-[11px] border text-left cursor-pointer transition-colors ${
                scopeFilter === 'siswa'
                  ? 'bg-[#FFC224] text-[#141418] border-[#141418]/20 shadow-xs'
                  : 'bg-[#FAF9F5] text-[#141418] border-[#141418]/10 hover:bg-[#FFF4CC]/60'
              }`}
            >
              <span className={`block text-[9.5px] font-bold uppercase tracking-wide truncate ${
                scopeFilter === 'siswa' ? 'text-[#141418]/80' : 'text-[#52525B]'
              }`}>
                Siswa
              </span>
              <span className="block text-[17px] font-extrabold leading-tight mt-0.5">
                {scopeCounts.siswa}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setScopeFilter((prev) => (prev === 'kelas' ? 'semua' : 'kelas'))}
              className={`p-2 rounded-[11px] border text-left cursor-pointer transition-colors ${
                scopeFilter === 'kelas'
                  ? 'bg-[#141418] text-white border-[#141418] shadow-xs'
                  : 'bg-[#FAF9F5] text-[#141418] border-[#141418]/10 hover:bg-[#FFF4CC]/60'
              }`}
            >
              <span className={`block text-[9.5px] font-bold uppercase tracking-wide truncate ${
                scopeFilter === 'kelas' ? 'text-white/80' : 'text-[#52525B]'
              }`}>
                Kelas
              </span>
              <span className="block text-[17px] font-extrabold leading-tight mt-0.5">
                {scopeCounts.kelas}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setScopeFilter((prev) => (prev === 'tanpa_siswa' ? 'semua' : 'tanpa_siswa'))}
              className={`p-2 rounded-[11px] border text-left cursor-pointer transition-colors ${
                scopeFilter === 'tanpa_siswa'
                  ? 'bg-[#FFC224] text-[#141418] border-[#141418]/20 shadow-xs'
                  : 'bg-[#FAF9F5] text-[#141418] border-[#141418]/10 hover:bg-[#FFF4CC]/60'
              }`}
            >
              <span className={`block text-[9.5px] font-bold uppercase tracking-wide truncate ${
                scopeFilter === 'tanpa_siswa' ? 'text-[#141418]/80' : 'text-[#52525B]'
              }`}>
                Dukungan Sistem
              </span>
              <span className="block text-[17px] font-extrabold leading-tight mt-0.5">
                {scopeCounts.tanpaSiswa}
              </span>
            </button>
          </div>

          {/* Search Bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#52525B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari siswa, kelas, pihak terkait, jenis, topik..."
              className="w-full pl-9 pr-9 py-2 bg-[#FAF9F5] border border-[#141418]/20 rounded-[10px] text-[12px] font-medium text-[#141418] focus:outline-none focus:bg-white focus:border-[#141418]"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#141418] text-xs font-extrabold cursor-pointer"
                aria-label="Hapus pencarian"
              >
                ✕
              </button>
            )}
          </div>

          {/* Filter Cepat Kelas (Chips) */}
          {availableClasses.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setClassFilter('semua')}
                className={`px-2.5 py-1 rounded-[9px] text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
                  classFilter === 'semua'
                    ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-2xs'
                    : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/15 hover:bg-[#FFF4CC]/60 hover:text-[#141418]'
                }`}
              >
                Semua Kelas
              </button>
              {availableClasses.map((cls) => (
                <button
                  key={cls}
                  type="button"
                  onClick={() => setClassFilter((prev) => (prev === cls ? 'semua' : cls))}
                  className={`px-2.5 py-1 rounded-[9px] text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 border tabular-nums ${
                    classFilter === cls
                      ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-2xs'
                      : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/15 hover:bg-[#FFF4CC]/60 hover:text-[#141418]'
                  }`}
                >
                  {cls}
                </button>
              ))}
            </div>
          )}

          {/* Filter Cepat: Jenis, Siswa, Bulan, Waktu, Guru */}
          <div className="space-y-2 pt-0.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex items-center gap-2 px-2.5 py-1.5 bg-[#FAF9F5] border border-[#141418]/15 rounded-[10px] text-[11.5px]">
                <User className="w-3.5 h-3.5 text-[#52525B] shrink-0" />
                <select
                  value={studentFilter}
                  onChange={(e) => setStudentFilter(e.target.value)}
                  aria-label="Saring berdasarkan siswa"
                  className="w-full min-w-0 bg-transparent text-[11.5px] font-semibold text-[#141418] focus:outline-none cursor-pointer"
                >
                  <option value="">Semua Siswa</option>
                  {studentFilterOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 px-2.5 py-1.5 bg-[#FAF9F5] border border-[#141418]/12 rounded-[10px] text-[11.5px]">
                <Calendar className="w-3.5 h-3.5 text-[#52525B] shrink-0" />
                <input
                  type="month"
                  value={monthFilter}
                  onChange={(e) => {
                    setMonthFilter(e.target.value);
                    if (e.target.value) setTimeFilter('semua');
                  }}
                  aria-label="Saring berdasarkan bulan"
                  className="w-full min-w-0 bg-transparent text-[12px] font-bold text-[#141418] focus:outline-none cursor-pointer"
                />
                {monthFilter && (
                  <button
                    type="button"
                    onClick={() => setMonthFilter('')}
                    aria-label="Hapus filter bulan"
                    className="text-[#52525B] hover:text-[#141418] text-xs font-extrabold cursor-pointer shrink-0"
                  >
                    ✕
                  </button>
                )}
              </label>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'semua', label: 'Semua' },
                  { id: 'hari-ini', label: 'Hari Ini' },
                  { id: 'minggu-ini', label: 'Minggu Ini' },
                  { id: 'bulan-ini', label: 'Bulan Ini' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMonthFilter('');
                    setTimeFilter(item.id);
                  }}
                  className={`px-2.5 py-1 rounded-[9px] text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
                    !monthFilter && timeFilter === item.id
                      ? 'bg-[#FFC224] text-[#141418] border-[#141418]/20 shadow-2xs'
                      : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/10 hover:text-[#141418]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(['semua', 'Klasikal', 'Kelompok', 'Individu', 'Konseling', 'Home Visit', 'Dukungan Sistem'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`px-2.5 py-1 rounded-[9px] text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
                    kindFilter === k
                      ? 'bg-[#141418] text-white border-[#141418] shadow-2xs'
                      : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/15 hover:text-[#141418]'
                  }`}
                >
                  {k === 'semua' ? 'Semua Jenis' : k}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t-[1.5px] border-[#141418]/10 text-[11.5px]">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTeacherFilter('semua')}
                  className={`px-2.5 py-1 rounded-[8px] text-[10.5px] font-extrabold border-[1.4px] cursor-pointer whitespace-nowrap ${
                    teacherFilter === 'semua'
                      ? 'bg-[#141418] text-white border-[#141418]'
                      : 'bg-white text-[#52525B] border-[#141418]/25'
                  }`}
                >
                  Semua Guru
                </button>
                <button
                  type="button"
                  onClick={() => setTeacherFilter('saya')}
                  className={`px-2.5 py-1 rounded-[8px] text-[10.5px] font-extrabold border-[1.4px] cursor-pointer whitespace-nowrap ${
                    teacherFilter === 'saya'
                      ? 'bg-[#141418] text-white border-[#141418]'
                      : 'bg-white text-[#52525B] border-[#141418]/25'
                  }`}
                >
                  {counselorLabel}
                </button>
              </div>

              <div className="font-mono text-[10.5px] font-bold text-[#141418] tabular-nums flex items-center gap-1.5 shrink-0">
                <span>{filteredServices.length} Data</span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setMonthFilter('');
                      setClassFilter('semua');
                      setStudentFilter('');
                      setTimeFilter('semua');
                      setKindFilter('semua');
                      setScopeFilter('semua');
                      setTeacherFilter('semua');
                    }}
                    className="text-[#FF5C35] underline font-extrabold cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TABEL LAYANAN BK (RAPI, STICKY HEADER, ZEBRA, SCROLL SAMPING DI HP)      */}
      {/* ========================================================================= */}
      {filteredServices.length === 0 ? (
        <div className="neo-card p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-[12px] bg-[#FFF4CC] border-2 border-[#141418]/20 text-[#141418] flex items-center justify-center mx-auto">
            <HeartHandshake className="w-6 h-6" />
          </div>
          <h3
            className="text-[15px] font-extrabold text-[#141418]"
            style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
          >
            {services.length === 0 ? 'Belum Ada Layanan Tercatat' : 'Tidak Ada Layanan Sesuai Filter'}
          </h3>
          <p className="text-[11.5px] text-[#52525B] max-w-md mx-auto">
            {services.length === 0
              ? 'Tekan "Input Layanan" di atas untuk mencatat bimbingan klasikal, kelompok, konseling, atau Home Visit.'
              : 'Coba ubah kata kunci pencarian atau tekan Reset Filter.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setMonthFilter('');
                  setClassFilter('semua');
                  setStudentFilter('');
                  setTimeFilter('semua');
                  setKindFilter('semua');
                  setScopeFilter('semua');
                  setTeacherFilter('semua');
                }}
                className="h-9 px-3.5 bg-[#FAF9F5] border border-[#141418]/14 text-[#141418] text-xs font-bold rounded-[10px] cursor-pointer"
              >
                Reset Filter
              </button>
            )}
            {onNavigateToForm && (
              <button
                type="button"
                onClick={() => onNavigateToForm('tambah-layanan')}
                className="h-9 px-3.5 bg-[#FFC224] hover:bg-[#f5b718] border border-[#141418]/15 shadow-xs text-[#141418] text-xs font-bold rounded-[10px] cursor-pointer"
              >
                + Input Layanan
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="neo-card overflow-hidden">
          <div className="overflow-x-auto max-h-[68vh]">
            <table className="w-full min-w-[680px] border-collapse text-left text-[12.5px]">
              <thead className="sticky top-0 z-10 bg-[#141418] text-white">
                <tr className="font-mono text-[10px] uppercase tracking-wider">
                  <th className="py-2.5 px-2.5 text-center w-10">No</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">Tanggal</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">Layanan</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">Sasaran</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Eval</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141418]/12">
                {filteredServices.map((srv, idx) => {
                  const targetDisplay = getDisplayStudentOrClass(srv);
                  const categoryLabel = getServiceCategoryBadge(srv);
                  const statusLabel =
                    srv.status === 'Terjadwal'
                      ? 'Terdata'
                      : srv.status === 'Dibatalkan'
                        ? 'Batal'
                        : 'Selesai';
                  const statusBadgeClass =
                    statusLabel === 'Selesai'
                      ? 'bg-[#E7FBF0] text-[#05603A] border-[#00C875]'
                      : statusLabel === 'Batal'
                        ? 'bg-[#FFE5E0] text-[#B42318] border-[#FF5C35]'
                        : 'bg-[#FFF3CC] text-[#7A5300] border-[#FFC224]';
                  const linkedEval = evalByServiceId.get(srv.id);

                  return (
                    <tr
                      key={srv.id}
                      onClick={() => setDetailService(srv)}
                      className={`cursor-pointer transition-colors hover:bg-[#FFF4CC] ${
                        idx % 2 === 0 ? 'bg-white' : 'bg-[#F3F1EA]'
                      }`}
                    >
                      <td className="py-2.5 px-2.5 text-center font-mono text-[11px] font-bold text-[#52525B] tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <span className="font-bold text-[#141418] text-[12px] block">
                          {formatCardDate(srv.date)}
                        </span>
                        {srv.startTime && (
                          <span className="font-mono text-[10px] text-[#52525B]">
                            {formatCardTime(srv.startTime)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 max-w-[180px]">
                        <span className="font-extrabold text-[#141418] block truncate">
                          {srv.serviceType}
                        </span>
                        <span className="text-[10.5px] text-[#52525B] block truncate">
                          {srv.problem || categoryLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 max-w-[160px]">
                        <span className="font-bold text-[#141418] block truncate">
                          {targetDisplay}
                        </span>
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-center whitespace-nowrap"
                        onClick={(e) => {
                          if (onEvaluateService) {
                            e.stopPropagation();
                            onEvaluateService(srv);
                          }
                        }}
                      >
                        {linkedEval ? (
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full border border-[#00C875] bg-[#E7FBF0] text-[#05603A] font-mono text-[10px] font-bold tabular-nums ${
                              onEvaluateService ? 'cursor-pointer hover:bg-[#d2f5e2]' : ''
                            }`}
                            title={onEvaluateService ? 'Klik untuk lihat/edit Evaluasi Layanan' : undefined}
                          >
                            {getEffectiveServiceEvalScore(linkedEval).toFixed(1)}/5
                          </span>
                        ) : (
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full border border-[#141418] bg-[#FFC224] text-[#141418] font-mono text-[10px] font-bold ${
                              onEvaluateService ? 'cursor-pointer hover:bg-[#f4b619]' : ''
                            }`}
                            title={onEvaluateService ? 'Klik untuk isi Evaluasi Layanan' : undefined}
                          >
                            Nilai
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded-full border font-mono text-[10px] font-bold whitespace-nowrap ${statusBadgeClass}`}>
                          {statusLabel}
                        </span>
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {onEvaluateService && (
                            <button
                              type="button"
                              onClick={() => onEvaluateService(srv)}
                              className={`px-2 py-1 rounded-[8px] border border-[#141418] text-[10.5px] font-extrabold text-[#141418] cursor-pointer ${
                                linkedEval ? 'bg-[#E7FBF0]' : 'bg-[#FFC224]'
                              }`}
                              title={linkedEval ? 'Edit Evaluasi Layanan' : 'Isi Evaluasi Layanan'}
                            >
                              {linkedEval ? 'Eval' : 'Nilai'}
                            </button>
                          )}
                          {onUpdateService && isLegacyServiceRecord(srv, linkedEval) && (
                            <button
                              type="button"
                              onClick={() => openFixClassifyModal(srv)}
                              className="px-2 py-1 rounded-[8px] bg-white border border-[#141418] text-[10.5px] font-bold text-[#141418] cursor-pointer"
                              title="Perbaiki Klasifikasi"
                            >
                              <Tag className="w-3 h-3" />
                            </button>
                          )}
                          {onEditService && (
                            <button
                              type="button"
                              onClick={() => {
                                if ((srv.specificDetails as any)?.isHomeVisitRecord) {
                                  onNavigateToTab?.('home-visit');
                                } else {
                                  onEditService(srv);
                                }
                              }}
                              className="px-2 py-1 rounded-[8px] bg-white border border-[#141418] text-[10.5px] font-bold text-[#141418] cursor-pointer"
                              title="Edit Layanan"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetailService(srv)}
                            className="px-2.5 py-1 rounded-[8px] bg-[#141418] hover:bg-[#232329] border border-[#141418] text-[10.5px] font-extrabold text-white cursor-pointer"
                          >
                            Lihat
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-3 py-2 bg-[#FAF9F5] border-t-[1.5px] border-[#141418]/15 font-mono text-[10px] font-bold text-[#52525B] flex items-center justify-between">
            <span>Menampilkan {filteredServices.length} layanan</span>
            <span>Geser tabel ↔</span>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL DETAIL LAYANAN LENGKAP (Tanggal, Tujuan, Materi, Hasil, RTL, Aksi)  */}
      {/* ========================================================================= */}
      <LayananDetailModal
        service={detailService}
        isOpen={Boolean(detailService)}
        onClose={() => setDetailService(null)}
        onEdit={(srv) => {
          if ((srv.specificDetails as any)?.isHomeVisitRecord) {
            setDetailService(null);
            onNavigateToTab?.('home-visit');
            return;
          }
          if (onEditService) onEditService(srv);
        }}
        onDelete={(id) => {
          if (id.startsWith('hv_')) {
            setDetailService(null);
            onNavigateToTab?.('home-visit');
            return;
          }
          if (onDeleteService) {
            onDeleteService(id, true);
          }
          setDetailService(null);
        }}
        onUpdateStatus={
          onUpdateServiceStatus
            ? (serviceId, nextStatus) => {
                onUpdateServiceStatus(serviceId, nextStatus);
                setDetailService((prev) => (prev ? { ...prev, status: nextStatus } : null));
              }
            : undefined
        }
        evaluation={detailService ? evalByServiceId.get(detailService.id) || null : null}
        onEvaluateService={onEvaluateService}
      />

      {/* ========================================================================= */}
      {/* MODAL DOWNLOAD PDF PER SISWA                                              */}
      {/* ========================================================================= */}
      {showStudentPdfModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141418]/65 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-[#FAF9F5] rounded-2xl max-w-2xl w-full p-6 border-2 border-[#141418] shadow-[6px_6px_0px_#141418] space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b-2 border-[#141418]/12">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-[#FFC224] text-[#141418] border-2 border-[#141418] rounded-xl">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#52525B]">Export Laporan Terpadu</span>
                  <h3 className="text-lg font-black text-[#141418]">Download PDF Layanan Per Siswa</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowStudentPdfModal(false)}
                className="p-2 text-[#141418] bg-white hover:bg-[#FFC224] border-2 border-[#141418] rounded-xl cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-extrabold text-[#141418] block mb-1">1. Pilih Nama Siswa:</label>
                <div className="relative">
                  <Search className="w-4 h-4 text-[#52525B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={studentSearchForPdf}
                    onChange={(e) => setStudentSearchForPdf(e.target.value)}
                    placeholder="Ketik nama siswa..."
                    className="w-full pl-10 pr-4 py-2.5 bg-[#FFFDF6] border-2 border-[#141418]/25 rounded-xl text-xs font-bold text-[#141418] focus:outline-none focus:border-[#141418] focus:bg-white"
                  />
                </div>

                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-1">
                  {filteredStudentsForPdf.map((st) => {
                    const isSelected = selectedStudentForPdf?.id === st.id;
                    const stServicesCount = services.filter((srv) =>
                      (srv.students || []).some((s) => s.id === st.id || s.name.toLowerCase() === st.name.toLowerCase())
                    ).length;

                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setSelectedStudentForPdf(st);
                        }}
                        className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-[#FFF4CC] border-[#141418] shadow-[2px_2px_0px_#141418]'
                            : 'bg-[#FFFDF6] hover:bg-white border-[#141418]/15'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-black text-[#141418] truncate">{st.name}</p>
                          <p className="text-[10px] text-[#52525B] truncate">
                            Kelas {st.class} • {stServicesCount} Sesi Layanan
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-md shrink-0 ${
                            isSelected ? 'bg-[#141418] text-white' : 'bg-white border border-[#141418]/20 text-[#52525B]'
                          }`}
                        >
                          {isSelected ? '✓ Terpilih' : 'Pilih'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

            </div>

            <div className="flex items-center justify-between pt-3 border-t-2 border-[#141418]/12 gap-3">
              <button
                type="button"
                onClick={() => setShowStudentPdfModal(false)}
                className="px-4 py-2.5 bg-white hover:bg-[#FAF9F5] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-bold cursor-pointer"
              >
                Batal
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!selectedStudentForPdf) {
                    showToast('Silakan pilih nama siswa terlebih dahulu.', 'warning');
                    return;
                  }
                  if (onOpenPusatBerkas) {
                    setShowStudentPdfModal(false);
                    onOpenPusatBerkas({
                      docId: 'rekap-layanan-siswa',
                      mode: 'single',
                      studentId: selectedStudentForPdf.id,
                      searchQuery: selectedStudentForPdf.name,
                    });
                    return;
                  }
                  const stServices = services.filter((srv) =>
                    (srv.students || []).some(
                      (s) => s.id === selectedStudentForPdf.id || s.name.toLowerCase() === selectedStudentForPdf.name.toLowerCase()
                    )
                  );

                  downloadRekapLayananPerSiswaPDF({
                    student: selectedStudentForPdf,
                    services: stServices,
                    counselorOverride: activeCounselor,
                  });
                  setShowStudentPdfModal(false);
                }}
                className="px-5 py-2.5 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 cursor-pointer shadow-[3px_3px_0px_#141418]"
              >
                <Download className="w-4 h-4 text-[#141418]" />
                <span>Buka di Dokumen BK</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL PERBAIKI KLASIFIKASI DATA LAMA (TANPA MENGHAPUS DATA)               */}
      {/* ========================================================================= */}
      {fixClassifyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141418]/65 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-[#FAF9F5] rounded-2xl max-w-lg w-full p-5 sm:p-6 border-2 border-[#141418] shadow-[6px_6px_0px_#141418] space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b-2 border-[#141418]/12">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-[#141418] bg-[#FFC224] border border-[#141418] px-2 py-0.5 rounded-md">
                  Migrasi Klasifikasi Terstandar
                </span>
                <h3 className="text-base sm:text-lg font-black text-[#141418] mt-1">Perbaiki Klasifikasi Layanan</h3>
                <p className="text-xs text-[#52525B]">{fixClassifyTarget.serviceType} · Data lama tetap tersimpan utuh.</p>
              </div>
              <button
                type="button"
                onClick={() => setFixClassifyTarget(null)}
                className="p-2 text-[#141418] bg-white hover:bg-[#FFC224] border-2 border-[#141418] rounded-xl cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-[#FFFDF6] rounded-xl border-2 border-[#141418]/15 text-xs">
              <span className="font-bold text-[#52525B]">Catatan Topik Lama: </span>
              <span className="font-black text-[#141418]">{fixClassifyTarget.problem || '-'}</span>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-extrabold text-[#141418] block mb-1">
                  Jenis Masalah (Daftar Standar 9 Kategori)
                </label>
                <select
                  value={fixJenisMasalah}
                  onChange={(e) => setFixJenisMasalah(e.target.value as EvaluationJenisMasalah)}
                  className="w-full px-3 py-2 rounded-xl border-2 border-[#141418]/25 bg-[#FFFDF6] font-bold text-[#141418] focus:outline-none focus:border-[#141418]"
                >
                  {EVALUATION_JENIS_MASALAH.map((jm) => (
                    <option key={jm} value={jm}>
                      {jm}
                    </option>
                  ))}
                </select>
              </div>

              {fixJenisMasalah === 'Lainnya' && (
                <div>
                  <label className="font-extrabold text-[#141418] block mb-1">
                    Alasan Memilih &quot;Lainnya&quot; (Wajib 1 Kalimat)
                  </label>
                  <input
                    type="text"
                    value={fixAlasanLainnya}
                    onChange={(e) => setFixAlasanLainnya(e.target.value)}
                    placeholder="Contoh: Kesulitan penyesuaian siswa pindahan dari luar kota."
                    className="w-full px-3 py-2 rounded-xl border-2 border-[#141418]/30 bg-[#FFF4CC]/50 font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-extrabold text-[#141418] block mb-1">Tujuan Layanan</label>
                  <select
                    value={fixTujuan}
                    onChange={(e) => setFixTujuan(e.target.value as EvaluationTujuanType)}
                    className="w-full px-3 py-2 rounded-xl border-2 border-[#141418]/25 bg-[#FFFDF6] font-bold text-[#141418] focus:outline-none focus:border-[#141418]"
                  >
                    {EVALUATION_TUJUAN_OPTIONS.map((tj) => (
                      <option key={tj} value={tj}>
                        {tj}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-extrabold text-[#141418] block mb-1">Teknik Dipakai</label>
                  <select
                    value={fixTeknik}
                    onChange={(e) => setFixTeknik(e.target.value as EvaluationTeknikType)}
                    className="w-full px-3 py-2 rounded-xl border-2 border-[#141418]/25 bg-[#FFFDF6] font-bold text-[#141418] focus:outline-none focus:border-[#141418]"
                  >
                    {EVALUATION_TEKNIK_OPTIONS.map((tk) => (
                      <option key={tk} value={tk}>
                        {tk}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#FFF4CC]/40 border-2 border-[#141418]/25 space-y-2">
                <p className="font-extrabold text-[#141418]">Baseline Retrospektif (Skala 1–5)</p>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-[#52525B] block mb-1">Keparahan</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={fixKeparahan}
                      onChange={(e) => setFixKeparahan(Math.min(5, Math.max(1, Number(e.target.value) || 1)))}
                      className="w-full px-2.5 py-1.5 rounded-lg border-2 border-[#141418]/25 bg-white font-black text-center text-[#141418] focus:outline-none focus:border-[#141418]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#52525B] block mb-1">Frekuensi</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={fixFrekuensi}
                      onChange={(e) => setFixFrekuensi(Math.min(5, Math.max(1, Number(e.target.value) || 1)))}
                      className="w-full px-2.5 py-1.5 rounded-lg border-2 border-[#141418]/25 bg-white font-black text-center text-[#141418] focus:outline-none focus:border-[#141418]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#52525B] block mb-1">Motivasi Awal</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={fixMotivasiAwal}
                      onChange={(e) => setFixMotivasiAwal(Math.min(5, Math.max(1, Number(e.target.value) || 1)))}
                      className="w-full px-2.5 py-1.5 rounded-lg border-2 border-[#141418]/25 bg-white font-black text-center text-[#141418] focus:outline-none focus:border-[#141418]"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t-2 border-[#141418]/12">
              <button
                type="button"
                onClick={() => setFixClassifyTarget(null)}
                className="px-4 py-2 bg-white hover:bg-[#FAF9F5] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveFixClassification}
                className="px-4 py-2 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-[3px_3px_0px_#141418]"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Simpan Klasifikasi</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
