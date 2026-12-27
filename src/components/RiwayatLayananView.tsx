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
  Sparkles,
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
  | 'Dukungan Sistem';
export type ServiceTeacherFilter = 'semua' | 'saya';

interface RiwayatLayananViewProps {
  services: CounselingService[];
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
  return true;
}

function getServiceCategoryBadge(srv: CounselingService): string {
  if (isTanpaSiswaService(srv)) return 'Dukungan Sistem';
  if (srv.targetType) return srv.targetType;
  const t = String(srv.serviceType || '').toLowerCase();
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

export const RiwayatLayananView: React.FC<RiwayatLayananViewProps> = ({
  services: propServices = [],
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

  const services = propServices.length > 0 ? propServices : fallbackServices;

  // Search & 3 Quick Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [timeFilter, setTimeFilter] = useState<ServiceTimeFilter>('semua');
  const [kindFilter, setKindFilter] = useState<ServiceKindFilter>('semua');
  const [scopeFilter, setScopeFilter] = useState<'semua' | ServiceTargetScope>('semua');
  const [teacherFilter, setTeacherFilter] = useState<ServiceTeacherFilter>('semua');

  // Detail Modal & PDF Modals
  const [detailService, setDetailService] = useState<CounselingService | null>(null);
  const [showStudentPdfModal, setShowStudentPdfModal] = useState(false);
  const [selectedStudentForPdf, setSelectedStudentForPdf] = useState<Student | null>(null);
  const [studentSearchForPdf, setStudentSearchForPdf] = useState('');
  const [aiStudentSummary, setAiStudentSummary] = useState('');
  const [isGeneratingAiSummary, setIsGeneratingAiSummary] = useState(false);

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

      if (timeFilter !== 'semua') {
        const d = String(srv.date || '').slice(0, 10);
        if (timeFilter === 'hari-ini' && d !== todayYmd) return false;
        if (timeFilter === 'minggu-ini' && (d < weekStartYmd || d > weekEndYmd)) return false;
        if (timeFilter === 'bulan-ini' && !d.startsWith(monthPrefix)) return false;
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

  // Helper for Meta AI Student Summary
  const handleGenerateStudentAiSummary = (st: Student) => {
    setIsGeneratingAiSummary(true);
    const stServices = services.filter((srv) =>
      (srv.students || []).some((s) => s.id === st.id || s.name.toLowerCase() === st.name.toLowerCase())
    );

    const total = stServices.length;
    const latestService = stServices[0];
    const topProblems = Array.from(new Set(stServices.map((s) => s.problem).filter(Boolean)))
      .slice(0, 3)
      .join(', ');

    setTimeout(() => {
      let summary = '';
      if (total === 0) {
        summary = `Peserta didik ${st.name} (Kelas ${st.class}) memiliki rekam jejak bimbingan yang bersih tanpa catatan kasus maupun masalah perilaku yang memerlukan penanganan khusus.`;
      } else {
        const monthName = new Date().toLocaleString('id-ID', { month: 'long', year: 'numeric' });
        summary = `Berdasarkan rekam jejak bimbingan per ${monthName}, ${st.name} (Kelas ${st.class}) telah menerima ${total} kali layanan bimbingan dan konseling, terutama berfokus pada topik "${topProblems || 'pengembangan disiplin & belajar'}". Siswa menunjukkan respon reflektif positif (${latestService?.followUp || 'pemantauan berkala'}).`;
      }
      setAiStudentSummary(summary);
      setIsGeneratingAiSummary(false);
    }, 300);
  };

  const filteredStudentsForPdf = useMemo(() => {
    const q = studentSearchForPdf.trim().toLowerCase();
    if (!q) return students.slice(0, 10);
    return students
      .filter((s) => s.name.toLowerCase().includes(q) || s.class.toLowerCase().includes(q))
      .slice(0, 10);
  }, [students, studentSearchForPdf]);

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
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
      {/* HEADER LAYANAN BK + TOMBOL UTAMA (+ INPUT LAYANAN & EVALUASI PROGRAM)     */}
      {/* ========================================================================= */}
      {!embeddedMode && (
        <div className="neo-card p-4 space-y-3.5">
          <div className="space-y-3">
            <div>
              <span className="inline-block font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#143B9E] bg-[#E8F0FF] border-[1.4px] border-[#141418] px-2 py-0.5 rounded-full">
                Layanan Bimbingan &amp; Konseling
              </span>
              <h1
                className="text-[20px] font-extrabold text-[#141418] tracking-[-0.02em] mt-1.5 leading-tight"
                style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
              >
                Daftar Layanan BK
              </h1>
              <p className="text-[11.5px] text-[#52525B] font-medium mt-0.5">
                Semua sesi bimbingan, konseling &amp; dokumentasi sekolah tersimpan aman.
              </p>
            </div>

            {/* Action Buttons (412px-friendly) */}
            <div className="space-y-2">
              {onNavigateToForm && (
                <button
                  type="button"
                  onClick={() => onNavigateToForm('tambah-layanan')}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#00C875] text-[#141418] border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-[12px] text-[13px] font-extrabold transition-all cursor-pointer active:translate-y-[2px] active:shadow-none"
                >
                  <Plus className="w-4 h-4 stroke-[2.6]" />
                  <span>Input Layanan Baru</span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                {onNavigateToTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateToTab('evaluasi-program')}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1 px-2 bg-[#FFE6F2] text-[#9E1053] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] rounded-[10px] text-[11px] font-extrabold cursor-pointer active:translate-y-[1px] active:shadow-none whitespace-nowrap"
                    title="Buka Evaluasi Layanan & Program"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Evaluasi</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (onOpenPusatBerkas) {
                      onOpenPusatBerkas({ docId: 'rekap-layanan' });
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
                  className="min-h-[38px] inline-flex items-center justify-center gap-1 px-2 bg-[#FAF9F5] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] rounded-[10px] text-[11px] font-extrabold cursor-pointer active:translate-y-[1px] active:shadow-none whitespace-nowrap"
                  title="Cetak rekap layanan di Pusat Berkas"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak</span>
                </button>
              </div>
            </div>
          </div>

          {/* Ringkasan Terpisah: Layanan Siswa, Kelas, Dukungan Sistem */}
          <div className="grid grid-cols-3 gap-2 tabular-nums">
            <button
              type="button"
              onClick={() => setScopeFilter((prev) => (prev === 'siswa' ? 'semua' : 'siswa'))}
              className={`min-h-[60px] p-2.5 rounded-xl border-2 border-[#141418] text-left cursor-pointer transition-colors ${
                scopeFilter === 'siswa'
                  ? 'bg-[#00685f] text-white shadow-[2px_2px_0px_#141418]'
                  : 'bg-[#FAF9F5] text-[#141418] hover:bg-[#e6f4f1]'
              }`}
            >
              <span className={`block text-[10px] font-extrabold uppercase tracking-wide truncate ${
                scopeFilter === 'siswa' ? 'text-white/85' : 'text-[#52525B]'
              }`}>
                Siswa
              </span>
              <span className="block text-xl font-black leading-tight mt-0.5">
                {scopeCounts.siswa}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setScopeFilter((prev) => (prev === 'kelas' ? 'semua' : 'kelas'))}
              className={`min-h-[60px] p-2.5 rounded-xl border-2 border-[#141418] text-left cursor-pointer transition-colors ${
                scopeFilter === 'kelas'
                  ? 'bg-[#2D6BFF] text-white shadow-[2px_2px_0px_#141418]'
                  : 'bg-[#FAF9F5] text-[#141418] hover:bg-[#E8F0FF]'
              }`}
            >
              <span className={`block text-[10px] font-extrabold uppercase tracking-wide truncate ${
                scopeFilter === 'kelas' ? 'text-white/85' : 'text-[#52525B]'
              }`}>
                Kelas
              </span>
              <span className="block text-xl font-black leading-tight mt-0.5">
                {scopeCounts.kelas}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setScopeFilter((prev) => (prev === 'tanpa_siswa' ? 'semua' : 'tanpa_siswa'))}
              className={`min-h-[60px] p-2.5 rounded-xl border-2 border-[#141418] text-left cursor-pointer transition-colors ${
                scopeFilter === 'tanpa_siswa'
                  ? 'bg-[#FFC224] text-[#141418] shadow-[2px_2px_0px_#141418]'
                  : 'bg-[#FAF9F5] text-[#141418] hover:bg-[#FFF3CC]'
              }`}
            >
              <span className={`block text-[10px] font-extrabold uppercase tracking-wide truncate ${
                scopeFilter === 'tanpa_siswa' ? 'text-[#141418]' : 'text-[#52525B]'
              }`}>
                Dukungan Sistem
              </span>
              <span className="block text-xl font-black leading-tight mt-0.5">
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
              className="w-full pl-9 pr-9 py-2.5 bg-[#FAF9F5] border-[1.6px] border-[#141418] rounded-[12px] text-[12.5px] font-semibold text-[#141418] focus:outline-none focus:bg-white"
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

          {/* 3 Filter Cepat: Waktu, Jenis, Guru */}
          <div className="space-y-2 pt-0.5">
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
                  onClick={() => setTimeFilter(item.id)}
                  className={`px-2.5 py-1.5 rounded-[10px] text-[11px] font-extrabold transition-all cursor-pointer whitespace-nowrap shrink-0 border-[1.5px] ${
                    timeFilter === item.id
                      ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                      : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/25 hover:text-[#141418]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(['semua', 'Klasikal', 'Kelompok', 'Individu', 'Konseling', 'Dukungan Sistem'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`px-2.5 py-1.5 rounded-[10px] text-[11px] font-extrabold transition-all cursor-pointer whitespace-nowrap shrink-0 border-[1.5px] ${
                    kindFilter === k
                      ? 'bg-[#2D6BFF] text-white border-[#141418] shadow-[2px_2px_0px_#141418]'
                      : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/25 hover:text-[#141418]'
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
          <div className="w-14 h-14 rounded-[14px] bg-[#E8F0FF] border-[1.8px] border-[#141418] text-[#2D6BFF] flex items-center justify-center mx-auto">
            <HeartHandshake className="w-7 h-7" />
          </div>
          <h3
            className="text-[16px] font-extrabold text-[#141418]"
            style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
          >
            {services.length === 0 ? 'Belum Ada Layanan Tercatat' : 'Tidak Ada Layanan Sesuai Filter'}
          </h3>
          <p className="text-[12px] text-[#52525B] max-w-md mx-auto">
            {services.length === 0
              ? 'Tekan "Input Layanan Baru" di atas untuk mencatat bimbingan klasikal, kelompok, atau konseling.'
              : 'Coba ubah kata kunci pencarian atau tekan Reset Filter.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setTimeFilter('semua');
                  setKindFilter('semua');
                  setTeacherFilter('semua');
                }}
                className="min-h-[42px] px-4 bg-[#FAF9F5] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[#141418] text-xs font-extrabold rounded-[12px] cursor-pointer"
              >
                Reset Filter
              </button>
            )}
            {onNavigateToForm && (
              <button
                type="button"
                onClick={() => onNavigateToForm('tambah-layanan')}
                className="min-h-[42px] px-4 bg-[#00C875] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[#141418] text-xs font-extrabold rounded-[12px] cursor-pointer"
              >
                + Input Layanan Baru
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
                              onClick={() => onEditService(srv)}
                              className="px-2 py-1 rounded-[8px] bg-white border border-[#141418] text-[10.5px] font-bold text-[#141418] cursor-pointer"
                              title="Edit Layanan"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetailService(srv)}
                            className="px-2.5 py-1 rounded-[8px] bg-[#2D6BFF] border border-[#141418] text-[10.5px] font-extrabold text-white cursor-pointer"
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
          if (onEditService) onEditService(srv);
        }}
        onDelete={(id) => {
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 border border-[#bcc9c6]/40 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-blue-50 text-blue-700 rounded-xl">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase text-blue-700">Export Laporan Terpadu</span>
                  <h3 className="text-lg font-black text-[#0b1c30]">Download PDF Layanan Per Siswa</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowStudentPdfModal(false)}
                className="p-2 text-gray-400 hover:text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-full cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">1. Pilih Nama Siswa:</label>
                <div className="relative">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={studentSearchForPdf}
                    onChange={(e) => setStudentSearchForPdf(e.target.value)}
                    placeholder="Ketik nama siswa..."
                    className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:bg-white"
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
                          handleGenerateStudentAiSummary(st);
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-blue-50 border-blue-500 shadow-xs ring-2 ring-blue-300'
                            : 'bg-gray-50 hover:bg-gray-100 border-gray-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-black text-[#0b1c30] truncate">{st.name}</p>
                          <p className="text-[10px] text-gray-500 truncate">
                            Kelas {st.class} • {stServicesCount} Sesi Layanan
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-md shrink-0 ${
                            isSelected ? 'bg-blue-600 text-white' : 'bg-white border text-gray-600'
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

            <div className="flex items-center justify-between pt-3 border-t border-gray-100 gap-3">
              <button
                type="button"
                onClick={() => setShowStudentPdfModal(false)}
                className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                Batal
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!selectedStudentForPdf) {
                    showToast('⚠️ Silakan pilih nama siswa terlebih dahulu.', 'warning');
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
                className="px-5 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 cursor-pointer shadow-sm"
              >
                <Download className="w-4 h-4 text-white" />
                <span>Unduh PDF Siswa Ini</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL PERBAIKI KLASIFIKASI DATA LAMA (TANPA MENGHAPUS DATA)               */}
      {/* ========================================================================= */}
      {fixClassifyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 border border-[#bcc9c6]/40 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md">
                  Migrasi Klasifikasi Terstandar
                </span>
                <h3 className="text-base sm:text-lg font-black text-[#0b1c30] mt-1">Perbaiki Klasifikasi Layanan</h3>
                <p className="text-xs text-gray-500">{fixClassifyTarget.serviceType} · Data lama tetap tersimpan utuh.</p>
              </div>
              <button
                type="button"
                onClick={() => setFixClassifyTarget(null)}
                className="p-2 text-gray-400 hover:text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-full cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs">
              <span className="font-bold text-gray-500">Catatan Topik Lama: </span>
              <span className="font-black text-[#0b1c30]">{fixClassifyTarget.problem || '-'}</span>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-extrabold text-[#0b1c30] block mb-1">
                  Jenis Masalah (Daftar Standar 9 Kategori)
                </label>
                <select
                  value={fixJenisMasalah}
                  onChange={(e) => setFixJenisMasalah(e.target.value as EvaluationJenisMasalah)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white font-bold text-[#0b1c30]"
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
                  <label className="font-extrabold text-amber-900 block mb-1">
                    Alasan Memilih &quot;Lainnya&quot; (Wajib 1 Kalimat)
                  </label>
                  <input
                    type="text"
                    value={fixAlasanLainnya}
                    onChange={(e) => setFixAlasanLainnya(e.target.value)}
                    placeholder="Contoh: Kesulitan penyesuaian siswa pindahan dari luar kota."
                    className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-amber-50/40 font-semibold text-[#0b1c30]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-extrabold text-[#0b1c30] block mb-1">Tujuan Layanan</label>
                  <select
                    value={fixTujuan}
                    onChange={(e) => setFixTujuan(e.target.value as EvaluationTujuanType)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white font-bold text-[#0b1c30]"
                  >
                    {EVALUATION_TUJUAN_OPTIONS.map((tj) => (
                      <option key={tj} value={tj}>
                        {tj}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-extrabold text-[#0b1c30] block mb-1">Teknik Dipakai</label>
                  <select
                    value={fixTeknik}
                    onChange={(e) => setFixTeknik(e.target.value as EvaluationTeknikType)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white font-bold text-[#0b1c30]"
                  >
                    {EVALUATION_TEKNIK_OPTIONS.map((tk) => (
                      <option key={tk} value={tk}>
                        {tk}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#f8faf9] border border-[#00685f]/20 space-y-2">
                <p className="font-extrabold text-[#00685f]">Baseline Retrospektif (Skala 1–5)</p>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-gray-600 block mb-1">Keparahan</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={fixKeparahan}
                      onChange={(e) => setFixKeparahan(Math.min(5, Math.max(1, Number(e.target.value) || 1)))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white font-black text-center"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-600 block mb-1">Frekuensi</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={fixFrekuensi}
                      onChange={(e) => setFixFrekuensi(Math.min(5, Math.max(1, Number(e.target.value) || 1)))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white font-black text-center"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-600 block mb-1">Motivasi Awal</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={fixMotivasiAwal}
                      onChange={(e) => setFixMotivasiAwal(Math.min(5, Math.max(1, Number(e.target.value) || 1)))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white font-black text-center"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setFixClassifyTarget(null)}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveFixClassification}
                className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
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
