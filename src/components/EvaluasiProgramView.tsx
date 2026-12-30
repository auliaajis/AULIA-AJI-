import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../utils/apiFetch';
import { motion } from 'motion/react';
import { SHAPE_MORPH_SPRING } from '../utils/shapeMorph';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  FileText,
  Layers,
  Loader2,
  PieChart as PieChartIcon,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Lightbulb,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CounselingService,
  Counselor,
  EvaluasiBidang4,
  EvaluasiKetercapaianStatus,
  EvaluasiPeriodeJenis,
  EvaluasiProgramAiDraft,
  EvaluasiProgramSaranRow,
  ProgramEvaluation,
  ProtaKetercapaianNarrative,
  Student,
} from '../types';
import {
  BULAN_TAHUN_AJARAN_OPTIONS,
  DEFAULT_TAHUN_AJARAN_OPTIONS,
  EVALUASI_BIDANG_4_COLORS,
  EVALUASI_BIDANG_4_LIST,
  EVALUASI_STATUS_OPTIONS,
  EvaluasiServiceRow,
  TRIWULAN_OPTIONS,
  computePeriodEvaluasiAggregation,
  formatTanggalIndonesia,
  getCurrentPeriodDefaults,
  getSemesterFromDate,
  getTahunAjaranFromDate,
  mapServiceToEvaluationBidang,
  resolveEvaluasiPeriode,
} from '../utils/evaluationHelpers';
import {
  buildCarryOverDraftsFromReport,
  buildEmptyProtaDinamisData,
  buildProtaDinamisDocId,
  computeProtaKetercapaianReport,
  findProtaDocForTahunAjaran,
  generateProtaKetercapaianNarrative,
  getNextTahunAjaran,
} from '../utils/protaHelpers';
import EvaluasiProtaSection from './EvaluasiProtaSection';
import { downloadOfficialEvaluasiProgramPDF } from '../utils/evaluationPdfGenerator';
import { getActiveSchoolId, getKopSuratSchoolName, getSchoolConfig } from '../utils/schoolConfig';
import { showToast } from '../utils/toast';
import type { PusatBerkasPreset } from './PusatBerkasView';

interface EvaluasiProgramViewProps {
  evaluations: ProgramEvaluation[];
  serviceEvaluations?: ProgramEvaluation[];
  services: CounselingService[];
  students: Student[];
  activeCounselor: Counselor;
  onSaveEvaluation: (evaluation: ProgramEvaluation) => void;
  onDeleteEvaluation: (id: string) => void;
  onSaveServiceEvaluation?: (evaluation: ProgramEvaluation) => void;
  onDeleteServiceEvaluation?: (id: string) => void;
  onEvaluateService?: (service: CounselingService) => void;
  onBack?: () => void;
  initialTab?: 'layanan' | 'program';
  onOpenPusatBerkas?: (preset: PusatBerkasPreset) => void;
}

const QUICK_KENDALA_CHIPS = [
  'Jadwal bentrok dengan jam pelajaran',
  'Siswa kurang terbuka saat sesi awal',
  'Orang tua/wali sulit dihubungi',
  'Waktu konseling terbatas',
  'Kehadiran siswa belum konsisten',
];

const STATUS_PIE_COLORS: Record<EvaluasiKetercapaianStatus, string> = {
  Tercapai: '#059669',
  Sebagian: '#d97706',
  Belum: '#dc2626',
};

function buildProgramDraftDocId(schoolId: string, periodeKey: string): string {
  const safeSchool = (schoolId || 'sch_default').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeKey = (periodeKey || 'periode').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `eval-prog-draft-${safeSchool}-${safeKey}`;
}

export default function EvaluasiProgramView({
  evaluations,
  serviceEvaluations = [],
  services,
  activeCounselor,
  onSaveEvaluation,
  onSaveServiceEvaluation,
  onDeleteServiceEvaluation,
  onEvaluateService,
  onBack,
  initialTab = 'layanan',
  onOpenPusatBerkas,
}: EvaluasiProgramViewProps) {
  const currentDefaults = useMemo(() => getCurrentPeriodDefaults(), []);
  const activeSchoolId = getActiveSchoolId();
  const schoolConfig = getSchoolConfig(activeSchoolId);
  const schoolNameOfficial = getKopSuratSchoolName(schoolConfig);

  // Dynamic Tahun Ajaran options (include defaults + any years from real services)
  const tahunAjaranOptions = useMemo(() => {
    const set = new Set<string>(DEFAULT_TAHUN_AJARAN_OPTIONS);
    set.add(currentDefaults.tahunAjaran);
    (services || []).forEach((s) => {
      if (s?.date) set.add(getTahunAjaranFromDate(s.date));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [services, currentDefaults.tahunAjaran]);

  // Open directly on Evaluasi Layanan + Evaluasi Program tabs; user can click "Ganti Periode" anytime
  const [periodConfirmed, setPeriodConfirmed] = useState<boolean>(true);
  const [periodeJenis, setPeriodeJenis] = useState<EvaluasiPeriodeJenis>('semester');
  const [selectedTahunAjaran, setSelectedTahunAjaran] = useState<string>(currentDefaults.tahunAjaran);
  const [selectedSemester, setSelectedSemester] = useState<'Ganjil' | 'Genap'>(currentDefaults.semester);
  const [selectedTriwulan, setSelectedTriwulan] = useState<1 | 2 | 3>(() => {
    const m = new Date().getMonth() + 1;
    if (m >= 7 && m <= 10) return 1;
    if (m >= 11 || m <= 2) return 2;
    return 3;
  });
  const [selectedBulan, setSelectedBulan] = useState<number>(new Date().getMonth() + 1);
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const resolvedPeriode = useMemo(
    () =>
      resolveEvaluasiPeriode({
        jenis: periodeJenis,
        tahunAjaran: selectedTahunAjaran,
        semester: selectedSemester,
        triwulan: selectedTriwulan,
        bulan: selectedBulan,
        customStart,
        customEnd,
      }),
    [periodeJenis, selectedTahunAjaran, selectedSemester, selectedTriwulan, selectedBulan, customStart, customEnd]
  );

  // Merge any legacy service evaluations stored in evaluations prop
  const mergedServiceEvaluations = useMemo(() => {
    const map = new Map<string, ProgramEvaluation>();
    (evaluations || []).forEach((ev) => {
      if (
        ev &&
        !ev.isDeleted &&
        ev.serviceId &&
        ev.evaluationScope !== 'program' &&
        ev.evaluationScope !== 'kebutuhan-awal' &&
        ev.evaluationScope !== 'rencana-tahunan' &&
        ev.evaluationScope !== 'prota-dinamis'
      ) {
        map.set(ev.id, ev);
      }
    });
    (serviceEvaluations || []).forEach((ev) => {
      if (ev && !ev.isDeleted) {
        map.set(ev.id, ev);
      }
    });
    return Array.from(map.values());
  }, [evaluations, serviceEvaluations]);

  // Automatic real-time aggregation for the selected period
  const aggregation = useMemo(
    () =>
      computePeriodEvaluasiAggregation({
        periode: resolvedPeriode,
        services,
        serviceEvaluations: mergedServiceEvaluations,
        programEvaluations: evaluations,
        activeCounselor,
        activeSchoolId,
      }),
    [resolvedPeriode, services, mergedServiceEvaluations, evaluations, activeCounselor, activeSchoolId]
  );

  // Auto-pull Prota ketercapaian report for the selected Tahun Ajaran
  const protaDocForTa = useMemo(
    () => findProtaDocForTahunAjaran(evaluations, activeSchoolId, selectedTahunAjaran),
    [evaluations, activeSchoolId, selectedTahunAjaran]
  );

  const protaReport = useMemo(
    () =>
      computeProtaKetercapaianReport({
        tahunAjaran: selectedTahunAjaran,
        protaData: protaDocForTa?.protaDinamis || null,
        services,
        serviceEvaluations: mergedServiceEvaluations,
      }),
    [selectedTahunAjaran, protaDocForTa, services, mergedServiceEvaluations]
  );

  // Active tab inside Evaluasi BK (Tab 1: Evaluasi Layanan | Tab 2: Evaluasi Program)
  const [activeTab, setActiveTab] = useState<'layanan' | 'program'>(initialTab);

  // If neither evaluated services nor Prota data exist while on Tab 2, force back to Tab 1
  useEffect(() => {
    if (aggregation.sudahDievaluasi === 0 && !protaReport.hasProtaData && activeTab === 'program') {
      setActiveTab('layanan');
    }
  }, [aggregation.sudahDievaluasi, protaReport.hasProtaData, activeTab]);

  // Tab 1 Filters
  const [serviceSearch, setServiceSearch] = useState('');
  const [evalStatusFilter, setEvalStatusFilter] = useState<'semua' | 'belum' | 'sudah'>('semua');
  const [bidangFilter, setBidangFilter] = useState<'Semua' | EvaluasiBidang4>('Semua');

  const filteredServiceRows = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    return aggregation.serviceRows.filter((row) => {
      if (evalStatusFilter === 'belum' && row.isEvaluated) return false;
      if (evalStatusFilter === 'sudah' && !row.isEvaluated) return false;
      if (bidangFilter !== 'Semua' && row.bidang !== bidangFilter) return false;
      if (q) {
        const hay = `${row.namaLayanan} ${row.siswaLabel} ${row.kelasLabel} ${row.bidang} ${row.catatanKendala}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [aggregation.serviceRows, serviceSearch, evalStatusFilter, bidangFilter]);

  // Modal State for Isi / Edit Evaluasi Layanan
  const [modalRow, setModalRow] = useState<EvaluasiServiceRow | null>(null);
  const [formNamaLayanan, setFormNamaLayanan] = useState('');
  const [formTanggal, setFormTanggal] = useState('');
  const [formBidang, setFormBidang] = useState<EvaluasiBidang4>('Pribadi');
  const [formSkor100, setFormSkor100] = useState<number>(80);
  const [formStatus, setFormStatus] = useState<EvaluasiKetercapaianStatus>('Tercapai');
  const [formKendala, setFormKendala] = useState('');

  const openServiceEvalModal = (row: EvaluasiServiceRow) => {
    if (onEvaluateService) {
      onEvaluateService(row.service);
      return;
    }
    setModalRow(row);
    setFormNamaLayanan(row.namaLayanan);
    setFormTanggal(row.tanggal || new Date().toISOString().slice(0, 10));
    setFormBidang(row.bidang);
    setFormSkor100(row.skor100 ?? 80);
    setFormStatus(row.status ?? 'Tercapai');
    setFormKendala(row.catatanKendala || '');
  };

  const handleSaveServiceEvalModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalRow) return;
    const cleanSkor = Math.max(1, Math.min(100, Math.round(Number(formSkor100) || 1)));
    const nowIso = new Date().toISOString();
    const srv = modalRow.service;
    const existing = modalRow.evaluation;

    const payload: ProgramEvaluation = {
      ...(existing || {}),
      id: existing?.id || `eval-srv-${srv.id}`,
      serviceId: srv.id,
      bidang: existing?.bidang || mapServiceToEvaluationBidang(srv),
      bidang4: formBidang,
      namaProgram: formNamaLayanan.trim() || srv.problem || srv.serviceType || 'Layanan BK',
      kelas: modalRow.kelasLabel,
      target: existing?.target ?? (srv.students?.length || 1),
      realisasi: srv.students?.length || existing?.realisasi || 1,
      kondisiAwal: existing?.kondisiAwal || '-',
      kondisiSetelah:
        existing?.kondisiSetelah ||
        `Evaluasi Layanan bidang ${formBidang}: Skor ${cleanSkor}/100 (${formStatus}).`,
      hasil:
        existing?.hasil ||
        `Layanan "${formNamaLayanan.trim() || srv.problem || srv.serviceType}" memperoleh skor ${cleanSkor}/100 dengan status ${formStatus}.`,
      kendala: formKendala.trim(),
      catatanKendala: formKendala.trim(),
      skor100: cleanSkor,
      statusKetercapaian: formStatus,
      tindakLanjut: existing?.tindakLanjut || srv.followUp || 'Pemantauan perkembangan siswa',
      tanggalTindakLanjut: existing?.tanggalTindakLanjut || formTanggal || srv.date,
      statusTindakLanjut:
        formStatus === 'Tercapai'
          ? 'Selesai'
          : existing?.statusTindakLanjut === 'Selesai'
            ? 'Sedang Berjalan'
            : existing?.statusTindakLanjut || 'Sedang Berjalan',
      nilai: Math.max(1, Math.min(5, Math.round(cleanSkor / 20))),
      feedbackSiswaNilai: existing?.feedbackSiswaNilai ?? 0,
      feedbackSiswaKomentar: existing?.feedbackSiswaKomentar || '',
      feedbackWaliNama: existing?.feedbackWaliNama || '',
      feedbackWaliKomentar: existing?.feedbackWaliKomentar || '',
      buktiFoto: existing?.buktiFoto || [],
      tanggal: formTanggal || srv.date || nowIso.slice(0, 10),
      createdBy: existing?.createdBy || activeCounselor.name || 'Guru BK',
      evaluationScope: 'layanan',
      jenisLayanan: srv.serviceType,
      guruBk: srv.counselorName || activeCounselor.name || 'Guru BK',
      semester: getSemesterFromDate(formTanggal || srv.date),
      tahunAjaran: getTahunAjaranFromDate(formTanggal || srv.date),
      schoolId: existing?.schoolId || activeSchoolId,
      schoolName: existing?.schoolName || schoolConfig.schoolName || 'SMP N 2 Susukan',
      counselorId: existing?.counselorId || activeCounselor.id,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    if (onSaveServiceEvaluation) {
      onSaveServiceEvaluation(payload);
    } else {
      onSaveEvaluation(payload);
    }
    showToast(`Evaluasi "${payload.namaProgram}" berhasil disimpan!`, 'success');
    setModalRow(null);
  };

  // Tab 2: AI Draft State (loaded per period from saved program evaluations)
  const savedPeriodProgramDoc = useMemo(() => {
    const targetId = buildProgramDraftDocId(activeSchoolId, resolvedPeriode.key);
    return (
      (evaluations || []).find(
        (ev) =>
          !ev.isDeleted &&
          ev.evaluationScope === 'program' &&
          (ev.id === targetId || ev.periodeKey === resolvedPeriode.key) &&
          (ev.evaluasiProgramAiDraft || ev.protaKetercapaian)
      ) || null
    );
  }, [evaluations, activeSchoolId, resolvedPeriode.key]);

  const [aiDraft, setAiDraft] = useState<EvaluasiProgramAiDraft | null>(null);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiErrorMsg, setAiErrorMsg] = useState<string | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [sentToNextYear, setSentToNextYear] = useState(false);

  const [protaNarrative, setProtaNarrative] = useState<ProtaKetercapaianNarrative>(() => {
    const auto = generateProtaKetercapaianNarrative(protaReport, {});
    return {
      ...auto,
      reasonsByProtaItemId: {},
      updatedAt: new Date().toISOString(),
    };
  });

  // Sync AI draft & Prota ketercapaian narrative when period changes or saved doc loads
  useEffect(() => {
    if (savedPeriodProgramDoc?.evaluasiProgramAiDraft) {
      setAiDraft(savedPeriodProgramDoc.evaluasiProgramAiDraft);
      setDraftDirty(false);
    } else {
      setAiDraft(null);
      setDraftDirty(false);
    }

    if (savedPeriodProgramDoc?.protaKetercapaian) {
      setProtaNarrative(savedPeriodProgramDoc.protaKetercapaian);
    } else {
      const auto = generateProtaKetercapaianNarrative(protaReport, {});
      setProtaNarrative({
        ...auto,
        reasonsByProtaItemId: {},
        updatedAt: new Date().toISOString(),
      });
    }
    setSentToNextYear(false);
    setAiErrorMsg(null);
  }, [resolvedPeriode.key, savedPeriodProgramDoc, protaReport.total, protaReport.terlaksanaCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRegenerateProtaNarrative = () => {
    const auto = generateProtaKetercapaianNarrative(
      protaReport,
      protaNarrative.reasonsByProtaItemId || {}
    );
    setProtaNarrative({
      ...auto,
      reasonsByProtaItemId: protaNarrative.reasonsByProtaItemId || {},
      updatedAt: new Date().toISOString(),
    });
    setDraftDirty(true);
    showToast('Naskah sub-bab Ketercapaian Prota diperbarui dari data & alasan terbaru.', 'success');
  };

  const handleSendToNextYearProta = () => {
    const nextTa = getNextTahunAjaran(selectedTahunAjaran);
    const nextDocId = buildProtaDinamisDocId(activeSchoolId, nextTa);
    const existingNextDoc = findProtaDocForTahunAjaran(evaluations, activeSchoolId, nextTa);
    const existingData = existingNextDoc?.protaDinamis || buildEmptyProtaDinamisData(nextTa);

    const newCarryOvers = buildCarryOverDraftsFromReport(
      protaReport,
      protaNarrative.reasonsByProtaItemId || {}
    );

    if (newCarryOvers.length === 0) {
      showToast('Semua layanan Prota sudah terlaksana dengan baik — tidak ada draf tertunda untuk tahun depan.', 'success');
      return;
    }

    // Merge by id, preserving dismissed/added state only if same id? Better refresh recommendation while keeping non-matching existing drafts
    const newIdSet = new Set(newCarryOvers.map((c) => c.id));
    const keptOld = (existingData.carryOverInputs || []).filter((c) => !newIdSet.has(c.id));
    const mergedCarryOvers = [...newCarryOvers, ...keptOld];
    const nowIso = new Date().toISOString();

    const nextProtaDoc: ProgramEvaluation = {
      ...(existingNextDoc || ({} as ProgramEvaluation)),
      id: nextDocId,
      serviceId: nextDocId,
      bidang: 'Dukungan Sistem',
      namaProgram: `Prota Dinamis TA ${nextTa}`,
      kelas: 'Semua Kelas',
      target: existingData.layananItems.length,
      realisasi: existingNextDoc?.realisasi || 0,
      kondisiAwal: `${mergedCarryOvers.length} draf masukan dari evaluasi tahun sebelumnya`,
      kondisiSetelah: existingNextDoc?.kondisiSetelah || 'Menunggu penyusunan Prota',
      hasil: `${mergedCarryOvers.length} draf masukan dari evaluasi TA ${selectedTahunAjaran}`,
      kendala: '-',
      tindakLanjut: 'Tinjau draf masukan bersama hasil need asesmen baru.',
      tanggalTindakLanjut: '',
      statusTindakLanjut: 'Sedang Berjalan',
      nilai: 0,
      feedbackSiswaNilai: 0,
      feedbackSiswaKomentar: '-',
      feedbackWaliNama: '-',
      feedbackWaliKomentar: '-',
      buktiFoto: [],
      tanggal: nowIso.slice(0, 10),
      createdBy: activeCounselor.name || 'Guru BK',
      guruBk: activeCounselor.name || 'Guru BK',
      evaluationScope: 'prota-dinamis',
      tahunAjaran: nextTa,
      schoolId: activeSchoolId,
      schoolName: schoolConfig.schoolName || 'SMP N 2 Susukan',
      counselorId: activeCounselor.uid || activeCounselor.id || '',
      protaDinamis: {
        ...existingData,
        tahunAjaran: nextTa,
        carryOverInputs: mergedCarryOvers,
        updatedAt: nowIso,
      },
      createdAt: existingNextDoc?.createdAt || nowIso,
      updatedAt: nowIso,
      isDeleted: false,
    };

    onSaveEvaluation(nextProtaDoc);
    setSentToNextYear(true);
    showToast(`${newCarryOvers.length} masukan berhasil dikirim ke draf Prota TA ${nextTa}.`, 'success');
  };

  const handleGenerateAiSaran = async () => {
    if (aggregation.sudahDievaluasi === 0) {
      showToast('Belum ada layanan yang dievaluasi di periode ini. Isi Evaluasi Layanan dulu.', 'warning');
      return;
    }
    setIsGeneratingAi(true);
    setAiErrorMsg(null);
    try {
      const resp = await apiFetch('/api/gemini/evaluasi-program-saran', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolName: schoolNameOfficial,
          counselorName: activeCounselor?.name || 'Guru BK',
          periodeLabel: aggregation.periode.label,
          tahunAjaran: aggregation.periode.tahunAjaran,
          totalLayanan: aggregation.totalLayanan,
          sudahDievaluasi: aggregation.sudahDievaluasi,
          belumDievaluasi: aggregation.belumDievaluasi,
          rataRataSkorKeseluruhan: aggregation.rataRataSkorKeseluruhan,
          persenKetercapaian: aggregation.persenKetercapaian,
          tercapaiCount: aggregation.tercapaiCount,
          sebagianCount: aggregation.sebagianCount,
          belumCount: aggregation.belumCount,
          perBidang: aggregation.perBidang,
          bidangTerkuat: aggregation.bidangTerkuat,
          bidangTerlemah: aggregation.bidangTerlemah,
          top3Kendala: aggregation.top3Kendala,
          sasaranKelasList: aggregation.sasaranKelasList,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json?.success || !json?.draft) {
        throw new Error(json?.error || 'Gagal menghasilkan saran AI.');
      }
      setAiDraft(json.draft);
      setDraftDirty(true);
      showToast('Saran & Analisis Resmi AI berhasil dibuat. Anda dapat menyuntingnya sebelum menyimpan atau mencetak.', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Gagal menghubungi layanan Gemini AI.';
      setAiErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleSaveProgramDraft = () => {
    if (!aiDraft && !protaReport.hasProtaData) {
      showToast('Generate Saran AI terlebih dahulu sebelum menyimpan draf.', 'warning');
      return;
    }
    const nowIso = new Date().toISOString();
    const docId = buildProgramDraftDocId(activeSchoolId, aggregation.periode.key);
    const updatedDraft: EvaluasiProgramAiDraft | undefined = aiDraft
      ? { ...aiDraft, updatedAt: nowIso }
      : undefined;

    const programDoc: ProgramEvaluation = {
      ...(savedPeriodProgramDoc || {}),
      id: docId,
      serviceId: '',
      bidang: 'Semua 4 Bidang BK',
      namaProgram: `Evaluasi Program BK - ${aggregation.periode.label}`,
      kelas: aggregation.sasaranKelasList.join(', ') || 'Semua Kelas',
      target: aggregation.totalLayanan || protaReport.total,
      realisasi: aggregation.sudahDievaluasi || protaReport.terlaksanaCount,
      kondisiAwal: `Total ${aggregation.totalLayanan} layanan pada ${aggregation.periode.label}`,
      kondisiSetelah: `Rata-rata skor ${aggregation.rataRataSkorKeseluruhan}/100, ketercapaian ${aggregation.persenKetercapaian}%`,
      hasil: updatedDraft?.ringkasanEksekutif || protaNarrative.pembahasan,
      kendala: aggregation.top3Kendala.map((k) => `${k.kendala} (${k.count}x)`).join('; '),
      tindakLanjut: updatedDraft?.rekomendasiPeriodeBerikutnya || protaNarrative.masukanTahunDepan,
      tanggalTindakLanjut: aggregation.periode.endDate,
      statusTindakLanjut: aggregation.belumDievaluasi === 0 ? 'Selesai' : 'Sedang Berjalan',
      nilai: Math.max(1, Math.min(5, Math.round(aggregation.rataRataSkorKeseluruhan / 20))),
      skor100: Math.round(aggregation.rataRataSkorKeseluruhan),
      feedbackSiswaNilai: 0,
      feedbackSiswaKomentar: '',
      feedbackWaliNama: '',
      feedbackWaliKomentar: '',
      buktiFoto: [],
      tanggal: nowIso.slice(0, 10),
      createdBy: savedPeriodProgramDoc?.createdBy || activeCounselor.name || 'Guru BK',
      evaluationScope: 'program',
      periodeKey: aggregation.periode.key,
      periodeLabel: aggregation.periode.label,
      periodeSelection: aggregation.periode,
      evaluasiProgramAiDraft: updatedDraft,
      protaKetercapaian: {
        ...protaNarrative,
        updatedAt: nowIso,
      },
      guruBk: activeCounselor.name || 'Guru BK',
      semester: aggregation.periode.semester || getSemesterFromDate(aggregation.periode.startDate),
      tahunAjaran: aggregation.periode.tahunAjaran,
      schoolId: activeSchoolId,
      schoolName: schoolConfig.schoolName || 'SMP N 2 Susukan',
      counselorId: activeCounselor.id,
      createdAt: savedPeriodProgramDoc?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    if (updatedDraft) setAiDraft(updatedDraft);
    setDraftDirty(false);
    onSaveEvaluation(programDoc);
    showToast('Draf Evaluasi Program BK berhasil disimpan ke Cloud!', 'success');
  };

  const handlePrintOfficialPdf = () => {
    if (onOpenPusatBerkas) {
      onOpenPusatBerkas({
        docId: 'evaluasi-program',
        semester: aggregation.periode.semester === 'Genap' ? 'Genap' : 'Ganjil',
        tahunAjaran: aggregation.periode.tahunAjaran,
      });
      return;
    }
    if (!aiDraft && !protaReport.hasProtaData) {
      showToast('Klik "Generate Saran AI" terlebih dahulu sebelum mencetak Laporan Evaluasi Program.', 'warning');
      return;
    }
    const effectiveAiDraft: EvaluasiProgramAiDraft = aiDraft || {
      ringkasanEksekutif: protaNarrative.pembahasan,
      analisisKekuatan: '-',
      analisisKelemahan: '-',
      analisisKendalaUtama: '-',
      saranTindakLanjut: [],
      rekomendasiPeriodeBerikutnya: protaNarrative.masukanTahunDepan,
      generatedAt: new Date().toISOString(),
    };
    downloadOfficialEvaluasiProgramPDF({
      aggregation,
      aiDraft: effectiveAiDraft,
      activeCounselor,
      protaReport,
      protaNarrative,
    });
  };

  const updateSaranRow = (rowId: string, patch: Partial<EvaluasiProgramSaranRow>) => {
    if (!aiDraft) return;
    setAiDraft({
      ...aiDraft,
      saranTindakLanjut: aiDraft.saranTindakLanjut.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    });
    setDraftDirty(true);
  };

  const addSaranRow = () => {
    if (!aiDraft) return;
    const newRow: EvaluasiProgramSaranRow = {
      id: `saran-${Date.now()}`,
      masalah: '',
      saranAi: '',
      bidang: aggregation.bidangTerlemah?.bidang || 'Pribadi',
      sasaran: aggregation.sasaranKelasList[0] || 'Seluruh Kelas Binaan',
      jumlahLayananDisarankan: 2,
      targetWaktu: 'Periode Berikutnya',
    };
    setAiDraft({
      ...aiDraft,
      saranTindakLanjut: [...aiDraft.saranTindakLanjut, newRow],
    });
    setDraftDirty(true);
  };

  const removeSaranRow = (rowId: string) => {
    if (!aiDraft) return;
    setAiDraft({
      ...aiDraft,
      saranTindakLanjut: aiDraft.saranTindakLanjut.filter((r) => r.id !== rowId),
    });
    setDraftDirty(true);
  };

  const barChartData = useMemo(
    () =>
      aggregation.perBidang.map((b) => ({
        bidang: b.bidang,
        skor: b.rataRataSkor,
        ketercapaian: b.persenKetercapaian,
        evaluated: b.evaluatedCount,
        total: b.totalLayanan,
      })),
    [aggregation.perBidang]
  );

  const pieChartData = useMemo(
    () =>
      [
        { name: 'Tercapai', value: aggregation.tercapaiCount, color: STATUS_PIE_COLORS.Tercapai },
        { name: 'Sebagian', value: aggregation.sebagianCount, color: STATUS_PIE_COLORS.Sebagian },
        { name: 'Belum', value: aggregation.belumCount, color: STATUS_PIE_COLORS.Belum },
      ].filter((d) => d.value > 0),
    [aggregation.tercapaiCount, aggregation.sebagianCount, aggregation.belumCount]
  );

  const canOpenProgramTab = aggregation.sudahDievaluasi > 0 || protaReport.hasProtaData;
  const canPrintPdf = (aggregation.sudahDievaluasi > 0 && Boolean(aiDraft)) || protaReport.hasProtaData;

  // ===========================================================================
  // RENDER STEP 1: HALAMAN PILIH PERIODE (WAJIB PERTAMA KALI DIBUKA)
  // ===========================================================================
  if (!periodConfirmed) {
    return (
      <div className="space-y-5 max-w-4xl mx-auto pb-[100px] animate-in fade-in duration-200">
        {onBack && (
          <div>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 px-4 py-2 liquid-glass-btn text-[#00685f] rounded-xl text-sm font-extrabold transition-all cursor-pointer active:scale-95 group"
            >
              <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
              <span>Kembali ke Menu Lainnya</span>
            </button>
          </div>
        )}

        <div className="neo-card p-4 space-y-4">
          {/* Header */}
          <div className="flex items-start gap-3 pb-3 border-b-[1.5px] border-[#141418]/15">
            <div className="w-11 h-11 rounded-[14px] bg-[#FF3B9A] text-white border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <span className="inline-block font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#9E1053] bg-[#FFE6F2] border-[1.4px] border-[#141418] px-2 py-0.5 rounded-full">
                Langkah 1 • Pilih Periode
              </span>
              <h1
                className="text-[19px] font-extrabold text-[#141418] mt-1.5 leading-tight tracking-[-0.02em]"
                style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
              >
                Evaluasi Program BK
              </h1>
              <p className="text-[11.5px] font-medium text-[#52525B] mt-0.5">
                {schoolNameOfficial} • Pilih periode untuk merekap evaluasi &amp; cetak PDF.
              </p>
            </div>
          </div>

          {/* 5 Period Mode Tabs */}
          <div className="space-y-2">
            <label className="block font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#141418]">
              1. Jenis Periode Evaluasi
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'semester', label: 'Per Semester', sub: 'Ganjil / Genap' },
                { id: 'triwulan', label: 'Per Triwulan', sub: 'Triwulan 1, 2, 3' },
                { id: 'bulanan', label: 'Per Bulanan', sub: 'Juli – Juni' },
                { id: 'tahun-ajaran', label: '1 Tahun Ajaran', sub: 'Full 1 Tahun' },
                { id: 'custom', label: 'Custom Tanggal', sub: 'Pilih Rentang' },
              ].map((opt) => {
                const active = periodeJenis === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeriodeJenis(opt.id as EvaluasiPeriodeJenis)}
                    className={`p-3 rounded-[12px] border-[1.8px] border-[#141418] text-left transition-all cursor-pointer active:translate-y-[1.5px] active:shadow-none ${
                      active
                        ? 'bg-[#FFC224] text-[#141418] shadow-[2px_2px_0px_#141418]'
                        : 'bg-[#FAF9F5] hover:bg-white text-[#141418]'
                    } ${opt.id === 'custom' ? 'col-span-2' : ''}`}
                  >
                    <p className="text-[12.5px] font-extrabold leading-tight">{opt.label}</p>
                    <p className="text-[10.5px] mt-0.5 text-[#52525B] font-medium">
                      {opt.sub}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dynamic Sub-Controls per Period Mode */}
          <div className="p-4 rounded-2xl bg-white/75 border border-[#bcc9c6]/45 space-y-4">
            {periodeJenis !== 'custom' && (
              <div>
                <label className="block text-xs font-extrabold text-[#0b1c30] mb-1.5">
                  Tahun Ajaran
                </label>
                <div className="flex flex-wrap gap-2">
                  {tahunAjaranOptions.map((ta) => (
                    <button
                      key={ta}
                      type="button"
                      onClick={() => setSelectedTahunAjaran(ta)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border cursor-pointer transition-all tabular-nums ${
                        selectedTahunAjaran === ta
                          ? 'bg-[#0b1c30] text-white border-[#0b1c30]'
                          : 'bg-white text-[#3d4947] border-[#bcc9c6]/60 hover:bg-gray-50'
                      }`}
                    >
                      {ta}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {periodeJenis === 'semester' && (
              <div>
                <label className="block text-xs font-extrabold text-[#0b1c30] mb-1.5">
                  Pilih Semester
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {(['Ganjil', 'Genap'] as const).map((sem) => (
                    <button
                      key={sem}
                      type="button"
                      onClick={() => setSelectedSemester(sem)}
                      className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                        selectedSemester === sem
                          ? 'bg-[#e6f4f1] border-[#00685f] text-[#00685f]'
                          : 'bg-white border-[#bcc9c6]/50 text-[#0b1c30] hover:bg-gray-50'
                      }`}
                    >
                      <p className="text-sm font-black">Semester {sem}</p>
                      <p className="text-[11px] opacity-80">
                        {sem === 'Ganjil' ? 'Juli – Desember' : 'Januari – Juni'}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {periodeJenis === 'triwulan' && (
              <div>
                <label className="block text-xs font-extrabold text-[#0b1c30] mb-1.5">
                  Pilih Triwulan (1 Tahun Ajaran)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {TRIWULAN_OPTIONS.map((tw) => (
                    <button
                      key={tw.value}
                      type="button"
                      onClick={() => setSelectedTriwulan(tw.value)}
                      className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                        selectedTriwulan === tw.value
                          ? 'bg-[#e6f4f1] border-[#00685f] text-[#00685f]'
                          : 'bg-white border-[#bcc9c6]/50 text-[#0b1c30] hover:bg-gray-50'
                      }`}
                    >
                      <p className="text-sm font-black">{tw.label}</p>
                      <p className="text-[11px] opacity-80">{tw.rangeLabel}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {periodeJenis === 'bulanan' && (
              <div>
                <label className="block text-xs font-extrabold text-[#0b1c30] mb-1.5">
                  Pilih Bulan (Juli – Juni)
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {BULAN_TAHUN_AJARAN_OPTIONS.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setSelectedBulan(m.value)}
                      className={`py-2 px-2.5 rounded-xl border text-xs font-extrabold cursor-pointer transition-all ${
                        selectedBulan === m.value
                          ? 'bg-[#00685f] text-white border-[#00685f]'
                          : 'bg-white text-[#0b1c30] border-[#bcc9c6]/50 hover:bg-gray-50'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {periodeJenis === 'tahun-ajaran' && (
              <div className="p-3 rounded-xl bg-[#e6f4f1]/60 border border-[#00685f]/25 text-xs text-[#0b1c30] font-semibold">
                Cakupan penuh 1 Tahun Ajaran {selectedTahunAjaran}:{' '}
                <strong className="text-[#00685f]">
                  {formatTanggalIndonesia(resolvedPeriode.startDate)} s.d.{' '}
                  {formatTanggalIndonesia(resolvedPeriode.endDate)}
                </strong>
              </div>
            )}

            {periodeJenis === 'custom' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-[#0b1c30] mb-1">
                    Tanggal Mulai
                  </label>
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#bcc9c6]/70 bg-white text-xs sm:text-sm font-bold text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-[#0b1c30] mb-1">
                    Tanggal Selesai
                  </label>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#bcc9c6]/70 bg-white text-xs sm:text-sm font-bold text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Live Summary Preview for Selected Period */}
          <div className="p-4 rounded-2xl bg-[#f8faf9] border border-[#00685f]/25 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#00685f]">
                <Calendar className="w-4 h-4" />
                <span>Pratinjau Periode: {resolvedPeriode.label}</span>
              </div>
              <span className="text-[11px] font-bold text-[#3d4947] tabular-nums">
                {formatTanggalIndonesia(resolvedPeriode.startDate)} – {formatTanggalIndonesia(resolvedPeriode.endDate)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5 tabular-nums">
              <div className="p-3 rounded-xl bg-white border border-[#bcc9c6]/45">
                <span className="text-[10px] font-bold uppercase text-[#3d4947] block">
                  Total Layanan
                </span>
                <span className="text-xl sm:text-2xl font-black text-[#0b1c30]">
                  {aggregation.totalLayanan}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <span className="text-[10px] font-bold uppercase text-emerald-800 block">
                  Sudah Dievaluasi
                </span>
                <span className="text-xl sm:text-2xl font-black text-emerald-700">
                  {aggregation.sudahDievaluasi}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                <span className="text-[10px] font-bold uppercase text-amber-800 block">
                  Belum Dievaluasi
                </span>
                <span className="text-xl sm:text-2xl font-black text-amber-700">
                  {aggregation.belumDievaluasi}
                </span>
              </div>
            </div>
          </div>

          {/* Confirm Period CTA */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                setPeriodConfirmed(true);
                setActiveTab('layanan');
              }}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-[14px] bg-[#00C875] text-[#141418] border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] text-[13.5px] font-extrabold cursor-pointer active:translate-y-[2px] active:shadow-none transition-all"
            >
              <span>Buka Evaluasi Periode Ini</span>
              <ArrowRight className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // RENDER STEP 2: PERIOD SUMMARY + 2 TABS (EVALUASI LAYANAN & EVALUASI PROGRAM)
  // ===========================================================================
  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-[105px] animate-in fade-in duration-200">
      {/* Back button */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-4 py-2 liquid-glass-btn text-[#00685f] rounded-xl text-sm font-extrabold transition-all cursor-pointer active:scale-95 group"
          >
            <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
            <span>Kembali ke Menu Lainnya</span>
          </button>
        )}

        <div className="flex items-center gap-2">
          {onOpenPusatBerkas && (
            <button
              type="button"
              onClick={() =>
                onOpenPusatBerkas({
                  docId: 'evaluasi-program',
                  semester: aggregation.periode.semester === 'Genap' ? 'Genap' : 'Ganjil',
                  tahunAjaran: aggregation.periode.tahunAjaran,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FAF9F5] hover:bg-[#FFF4CC] border-2 border-[#141418] text-xs font-extrabold text-[#141418] cursor-pointer"
              title="Buka Evaluasi Program di Dokumen BK"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setPeriodConfirmed(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/80 hover:bg-white border border-[#bcc9c6]/60 text-xs font-extrabold text-[#0b1c30] cursor-pointer transition-all"
          >
            <Calendar className="w-3.5 h-3.5 text-[#00685f]" />
            <span>Ganti Periode</span>
          </button>
        </div>
      </div>

      {/* Period Summary Header Card (Neo-Swiss Dark Card + Marigold Progress Bar) */}
      <div className="neo-card-dark p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#FFC224]">
              <span className="w-2 h-2 rounded-full bg-[#FFC224]" />
              {aggregation.periode.label}
            </span>
            <h1
              className="text-[19px] font-extrabold text-white mt-1 leading-tight tracking-[-0.02em]"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif', color: '#FFFFFF' }}
            >
              Ringkasan Evaluasi BK
            </h1>
            <p className="text-[11px] text-white/75 mt-0.5 tabular-nums">
              {formatTanggalIndonesia(aggregation.periode.startDate)} – {formatTanggalIndonesia(aggregation.periode.endDate)}
            </p>
          </div>
          <span className="font-mono text-[13px] font-bold text-[#FFC224] tabular-nums shrink-0">
            {aggregation.totalLayanan > 0
              ? `${Math.round((aggregation.sudahDievaluasi / aggregation.totalLayanan) * 100)}%`
              : '0%'}
          </span>
        </div>

        {/* Marigold Progress Bar */}
        <div className="h-2.5 w-full rounded-full bg-white/15 border border-white/25 overflow-hidden">
          <div
            className="h-full bg-[#FFC224] transition-all duration-300"
            style={{
              width: `${
                aggregation.totalLayanan > 0
                  ? Math.min(100, Math.round((aggregation.sudahDievaluasi / aggregation.totalLayanan) * 100))
                  : 0
              }%`,
            }}
          />
        </div>

        <div className="grid grid-cols-3 gap-2 tabular-nums">
          <div className="px-2.5 py-2 rounded-[10px] bg-white/10 border border-white/20 text-center">
            <span className="font-mono text-[9px] font-bold text-white/75 uppercase block">Total</span>
            <span className="text-[18px] font-extrabold text-white">{aggregation.totalLayanan}</span>
          </div>
          <div className="px-2.5 py-2 rounded-[10px] bg-[#00C875]/20 border border-[#00C875]/50 text-center">
            <span className="font-mono text-[9px] font-bold text-[#7CF0BE] uppercase block">Selesai</span>
            <span className="text-[18px] font-extrabold text-[#7CF0BE]">{aggregation.sudahDievaluasi}</span>
          </div>
          <div className="px-2.5 py-2 rounded-[10px] bg-[#FFC224]/20 border border-[#FFC224]/50 text-center">
            <span className="font-mono text-[9px] font-bold text-[#FFE08A] uppercase block">Belum</span>
            <span className="text-[18px] font-extrabold text-[#FFE08A]">{aggregation.belumDievaluasi}</span>
          </div>
        </div>
      </div>

      {/* Exact Validation Banners */}
      {aggregation.sudahDievaluasi === 0 ? (
        <div className="p-3 rounded-[14px] bg-[#FFE5E0] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-start gap-2 text-xs">
          <AlertTriangle className="w-4 h-4 text-[#B42318] shrink-0 mt-0.5" />
          <p className="font-extrabold text-[#B42318]">
            Belum ada layanan yang dievaluasi di periode ini. Isi Evaluasi Layanan dulu.
          </p>
        </div>
      ) : aggregation.belumDievaluasi > 0 ? (
        <div className="p-3 rounded-[14px] bg-[#FFF3CC] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-start gap-2 text-xs">
          <AlertTriangle className="w-4 h-4 text-[#7A5300] shrink-0 mt-0.5" />
          <p className="font-extrabold text-[#7A5300]">
            Masih ada {aggregation.belumDievaluasi} layanan belum dievaluasi. Evaluasi Program belum final.
          </p>
        </div>
      ) : (
        <div className="p-3 rounded-[14px] bg-[#E7FBF0] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center gap-2 text-xs">
          <CheckCircle2 className="w-4 h-4 text-[#05603A] shrink-0" />
          <p className="font-extrabold text-[#05603A]">
            Semua {aggregation.totalLayanan} layanan sudah dievaluasi &amp; siap cetak PDF.
          </p>
        </div>
      )}

      {/* 2 Tabs Switcher */}
      <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-[#ECEAE2] rounded-[14px] border-[1.8px] border-[#141418]">
        <button
          type="button"
          onClick={() => setActiveTab('layanan')}
          className={`relative min-h-[42px] px-2.5 py-2 rounded-[10px] text-[12px] font-extrabold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
            activeTab === 'layanan'
              ? 'text-[#141418]'
              : 'text-[#52525B] hover:text-[#141418]'
          }`}
        >
          {activeTab === 'layanan' && (
            <motion.span
              layoutId="evaluasi-tab-morph"
              transition={SHAPE_MORPH_SPRING}
              className="absolute inset-0 bg-[#FFC224] rounded-[10px] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418]"
            />
          )}
          <Layers className="relative z-10 w-3.5 h-3.5 shrink-0" />
          <span className="relative z-10 truncate">Eval. Layanan ({aggregation.totalLayanan})</span>
        </button>

        <button
          type="button"
          disabled={!canOpenProgramTab}
          onClick={() => canOpenProgramTab && setActiveTab('program')}
          title={
            !canOpenProgramTab
              ? 'Belum ada layanan yang dievaluasi di periode ini. Isi Evaluasi Layanan dulu.'
              : 'Buka ringkasan agregasi otomatis, grafik, Saran AI, & Cetak PDF'
          }
          className={`relative min-h-[42px] px-2.5 py-2 rounded-[10px] text-[12px] font-extrabold transition-colors flex items-center justify-center gap-1.5 ${
            !canOpenProgramTab
              ? 'opacity-45 cursor-not-allowed text-[#52525B]'
              : activeTab === 'program'
                ? 'text-[#141418] cursor-pointer'
                : 'text-[#52525B] hover:text-[#141418] cursor-pointer'
          }`}
        >
          {activeTab === 'program' && canOpenProgramTab && (
            <motion.span
              layoutId="evaluasi-tab-morph"
              transition={SHAPE_MORPH_SPRING}
              className="absolute inset-0 bg-[#FFC224] rounded-[10px] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418]"
            />
          )}
          <BarChart3 className="relative z-10 w-3.5 h-3.5 shrink-0" />
          <span className="relative z-10 truncate">Program &amp; PDF</span>
        </button>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: EVALUASI LAYANAN                                             */}
      {/* =================================================================== */}
      {activeTab === 'layanan' && (
        <div className="liquid-glass rounded-3xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-black text-[#141418]">
                Evaluasi Tiap Layanan &bull; {aggregation.periode.label}
              </h2>
              <p className="text-[11.5px] font-medium text-[#52525B] mt-0.5">
                Klik <strong>Isi Evaluasi</strong> untuk membuka form evaluasi layanan lengkap (skor, baseline, kendala &amp; AI). Data otomatis direkap ke tab <strong>Program &amp; PDF</strong>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-[#00685f] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                  placeholder="Cari layanan / siswa / kelas..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#bcc9c6]/60 bg-white text-xs font-semibold text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                />
              </div>

              <select
                value={evalStatusFilter}
                onChange={(e) => setEvalStatusFilter(e.target.value as any)}
                className="px-3 py-2 rounded-xl border border-[#bcc9c6]/60 bg-white text-xs font-bold text-[#0b1c30]"
              >
                <option value="semua">Semua Status ({aggregation.totalLayanan})</option>
                <option value="belum">Belum Dievaluasi ({aggregation.belumDievaluasi})</option>
                <option value="sudah">Sudah Dievaluasi ({aggregation.sudahDievaluasi})</option>
              </select>

              <select
                value={bidangFilter}
                onChange={(e) => setBidangFilter(e.target.value as any)}
                className="px-3 py-2 rounded-xl border border-[#bcc9c6]/60 bg-white text-xs font-bold text-[#0b1c30]"
              >
                <option value="Semua">Semua Bidang</option>
                {EVALUASI_BIDANG_4_LIST.map((b) => (
                  <option key={b} value={b}>
                    Bidang {b}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredServiceRows.length === 0 ? (
            <div className="p-6 rounded-[14px] bg-[#FAF9F5] border-[1.8px] border-dashed border-[#141418]/40 text-center space-y-2.5">
              <FileText className="w-8 h-8 text-[#52525B] mx-auto" />
              <p className="text-[13px] font-extrabold text-[#141418]">
                {aggregation.totalLayanan === 0
                  ? 'Belum ada catatan layanan BK pada periode ini.'
                  : 'Tidak ada layanan yang cocok dengan filter pencarian.'}
              </p>
              <p className="text-[11.5px] font-medium text-[#52525B]">
                {aggregation.totalLayanan === 0
                  ? 'Silakan pilih periode lain atau catat layanan terlebih dahulu di menu Layanan BK.'
                  : 'Ubah kata kunci atau reset filter status/bidang.'}
              </p>
              {aggregation.totalLayanan === 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setPeriodConfirmed(false)}
                    className="neo-btn-sm inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FFC224] text-[#141418] text-xs font-extrabold"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Ganti Periode</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredServiceRows.map((row) => (
                <div
                  key={row.service.id}
                  className={`p-3.5 rounded-[14px] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] space-y-2.5 ${
                    row.isEvaluated ? 'bg-white' : 'bg-[#FFF8E1]'
                  }`}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full border font-mono text-[9.5px] font-bold ${
                          row.isEvaluated
                            ? 'bg-[#E7FBF0] text-[#05603A] border-[#00C875]'
                            : 'bg-[#FFF3CC] text-[#7A5300] border-[#FFC224]'
                        }`}
                      >
                        {row.isEvaluated ? 'Sudah' : 'Belum'}
                      </span>

                      <span
                        className="px-2 py-0.5 rounded-full text-[9.5px] font-extrabold text-white border border-[#141418]"
                        style={{ backgroundColor: EVALUASI_BIDANG_4_COLORS[row.bidang] }}
                      >
                        {row.bidang}
                      </span>

                      {row.isEvaluated && row.skor100 !== null && (
                        <span className="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-bold bg-[#141418] text-[#FFC224] tabular-nums">
                          {row.skor100}/100
                        </span>
                      )}

                      {row.isEvaluated && row.status && (
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono text-[9.5px] font-bold border ${
                            row.status === 'Tercapai'
                              ? 'bg-[#E7FBF0] text-[#05603A] border-[#00C875]'
                              : row.status === 'Sebagian'
                                ? 'bg-[#FFF3CC] text-[#7A5300] border-[#FFC224]'
                                : 'bg-[#FFE5E0] text-[#B42318] border-[#FF5C35]'
                          }`}
                        >
                          {row.status}
                        </span>
                      )}
                    </div>

                    <h3 className="text-[13.5px] font-extrabold text-[#141418] leading-snug">
                      {row.namaLayanan}
                    </h3>

                    <p className="text-[11px] font-medium text-[#52525B] tabular-nums">
                      {formatTanggalIndonesia(row.tanggal)} &bull; {row.service.serviceType} &bull;{' '}
                      <strong className="text-[#141418]">{row.siswaLabel}</strong> ({row.kelasLabel})
                    </p>

                    {row.isEvaluated && row.catatanKendala && (
                      <p className="text-[11px] text-[#7A5300] bg-[#FFF3CC] px-2.5 py-1 rounded-[8px] border border-[#FFC224]">
                        <strong>Kendala:</strong> {row.catatanKendala}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-1.5 border-t border-[#141418]/10">
                    <button
                      type="button"
                      onClick={() => openServiceEvalModal(row)}
                      className={`flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[10px] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[12px] font-extrabold cursor-pointer active:translate-y-[1px] active:shadow-none transition-all ${
                        row.isEvaluated
                          ? 'bg-[#E7FBF0] text-[#05603A]'
                          : 'bg-[#00C875] text-[#141418]'
                      }`}
                    >
                      {row.isEvaluated ? <Edit3 className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>{row.isEvaluated ? 'Edit Evaluasi' : 'Isi Evaluasi'}</span>
                    </button>

                    {row.isEvaluated && row.evaluation && onDeleteServiceEvaluation && (
                      <button
                        type="button"
                        onClick={() => onDeleteServiceEvaluation(row.evaluation!.id)}
                        className="w-10 h-10 flex items-center justify-center rounded-[10px] bg-[#FFE5E0] text-[#B42318] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] cursor-pointer active:translate-y-[1px] active:shadow-none"
                        title="Hapus Evaluasi Layanan Ini"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {canOpenProgramTab && (
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveTab('program')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00685f] hover:bg-[#005049] text-white text-xs sm:text-sm font-extrabold cursor-pointer"
              >
                <span>Lihat Agregasi di Tab Evaluasi Program</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: EVALUASI PROGRAM (AUTO AGGREGATION + CHARTS + AI + PDF)      */}
      {/* =================================================================== */}
      {activeTab === 'program' && canOpenProgramTab && (
        <div className="space-y-5">
          {/* 0. Ketercapaian Prota Berdasarkan Need Asesmen (Auto-pulled) */}
          <EvaluasiProtaSection
            report={protaReport}
            narrative={protaNarrative}
            onChangeNarrative={(next) => {
              setProtaNarrative(next);
              setDraftDirty(true);
            }}
            onRegenerateNarrative={handleRegenerateProtaNarrative}
            onSendToNextYearProta={handleSendToNextYearProta}
            sentToNextYear={sentToNextYear}
          />

          {/* 1. KPI Cards (Total Dievaluasi, Rata-rata Skor, % Ketercapaian, Terkuat vs Terlemah) */}
          <div className="grid grid-cols-2 gap-2.5 tabular-nums">
            <div className="liquid-glass rounded-2xl p-4 space-y-1">
              <span className="text-[11px] font-bold uppercase text-[#3d4947]">
                Total Layanan Dievaluasi
              </span>
              <p className="text-2xl sm:text-3xl font-black text-[#0b1c30]">
                {aggregation.sudahDievaluasi}{' '}
                <span className="text-sm font-bold text-[#3d4947]">/ {aggregation.totalLayanan}</span>
              </p>
              <p className="text-[11px] text-[#00685f] font-semibold">
                Terlaksana: {aggregation.terlaksanaCount} layanan
              </p>
            </div>

            <div className="liquid-glass rounded-2xl p-4 space-y-1">
              <span className="text-[11px] font-bold uppercase text-[#3d4947]">
                Rata-rata Skor Keseluruhan
              </span>
              <p className="text-2xl sm:text-3xl font-black text-[#00685f]">
                {aggregation.rataRataSkorKeseluruhan}{' '}
                <span className="text-sm font-bold text-[#3d4947]">/ 100</span>
              </p>
              <p className="text-[11px] text-[#3d4947] font-semibold">
                Dari {aggregation.sudahDievaluasi} evaluasi layanan
              </p>
            </div>

            <div className="liquid-glass rounded-2xl p-4 space-y-1">
              <span className="text-[11px] font-bold uppercase text-[#3d4947]">
                % Ketercapaian
              </span>
              <p className="text-2xl sm:text-3xl font-black text-emerald-700">
                {aggregation.persenKetercapaian}%
              </p>
              <p className="text-[11px] text-[#3d4947] font-semibold">
                ({aggregation.tercapaiCount} Tercapai / {aggregation.totalLayanan} Total) × 100%
              </p>
            </div>

            <div className="liquid-glass rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-700">
                <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Terkuat: {aggregation.bidangTerkuat ? `${aggregation.bidangTerkuat.bidang} (${aggregation.bidangTerkuat.rataRataSkor})` : '-'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-700">
                <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Terlemah: {aggregation.bidangTerlemah ? `${aggregation.bidangTerlemah.bidang} (${aggregation.bidangTerlemah.rataRataSkor})` : '-'}
                </span>
              </div>
              <p className="text-[10px] text-[#3d4947]">
                Perbandingan skor rata-rata 4 bidang BK
              </p>
            </div>
          </div>

          {/* 2. Rata-rata Skor per Bidang (Pribadi, Sosial, Belajar, Karir) */}
          <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-black text-[#0b1c30]">
              Rata-rata Skor per Bidang (Skala 1–100)
            </h3>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
              {aggregation.perBidang.map((b) => (
                <div
                  key={b.bidang}
                  className="p-3.5 rounded-2xl bg-white/80 border border-[#bcc9c6]/45 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="px-2 py-0.5 rounded-md text-[11px] font-black text-white"
                      style={{ backgroundColor: EVALUASI_BIDANG_4_COLORS[b.bidang] }}
                    >
                      {b.bidang}
                    </span>
                    <span className="text-[11px] font-bold text-[#3d4947]">
                      {b.evaluatedCount}/{b.totalLayanan} ev
                    </span>
                  </div>
                  <p className="text-xl sm:text-2xl font-black text-[#0b1c30]">
                    {b.evaluatedCount > 0 ? b.rataRataSkor : '-'}{' '}
                    <span className="text-xs font-bold text-[#3d4947]">/ 100</span>
                  </p>
                  <p className="text-[11px] text-[#3d4947]">
                    Tercapai: <strong>{b.tercapaiCount}</strong> &bull; Sebagian:{' '}
                    <strong>{b.sebagianCount}</strong> &bull; Belum: <strong>{b.belumCount}</strong>
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Grafik Batang per Bidang & Grafik Pie Ketercapaian */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#00685f]" />
                <h3 className="text-sm font-black text-[#0b1c30]">
                  Grafik Batang Rata-rata Skor per Bidang
                </h3>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barChartData} margin={{ top: 10, right: 16, left: -10, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#d9e3e0" />
                    <XAxis dataKey="bidang" tick={{ fontSize: 12, fontWeight: 700, fill: '#0b1c30' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#3d4947' }} />
                    <Tooltip
                      formatter={(val: any) => [`${val} / 100`, 'Rata-rata Skor']}
                      contentStyle={{ borderRadius: '12px', border: '1px solid #bcc9c6', fontSize: '12px' }}
                    />
                    <Bar dataKey="skor" radius={[8, 8, 0, 0]} maxBarSize={56}>
                      {barChartData.map((entry) => (
                        <Cell
                          key={entry.bidang}
                          fill={EVALUASI_BIDANG_4_COLORS[entry.bidang as EvaluasiBidang4]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="liquid-glass rounded-3xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <PieChartIcon className="w-4 h-4 text-[#00685f]" />
                  <h3 className="text-sm font-black text-[#0b1c30]">
                    Grafik Pie Status Ketercapaian
                  </h3>
                </div>
                <span className="text-xs font-black text-[#00685f] bg-[#e6f4f1] px-2.5 py-1 rounded-lg">
                  {aggregation.persenKetercapaian}% Tercapai
                </span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieChartData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="48%"
                      innerRadius={48}
                      outerRadius={82}
                      paddingAngle={3}
                      label={({ name, value }) => `${name}: ${value}`}
                    >
                      {pieChartData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: any, name: any) => [`${val} layanan`, String(name)]}
                      contentStyle={{ borderRadius: '12px', border: '1px solid #bcc9c6', fontSize: '12px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px', fontWeight: 700 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* 4. Top 3 Kendala + Tabel Rekap Rencana Prota vs Terlaksana vs Dievaluasi */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 liquid-glass rounded-3xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-black text-[#0b1c30]">
                3 Kendala yang Paling Sering Muncul
              </h3>
              {aggregation.top3Kendala.length === 0 ? (
                <p className="text-xs text-[#3d4947] bg-white/70 p-3.5 rounded-2xl border border-[#bcc9c6]/40">
                  Belum ada catatan kendala yang diisi pada evaluasi layanan periode ini.
                </p>
              ) : (
                <div className="space-y-2">
                  {aggregation.top3Kendala.map((item, idx) => (
                    <div
                      key={`${item.kendala}-${idx}`}
                      className="p-3 rounded-2xl bg-white/80 border border-amber-200 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-amber-100 text-amber-900 font-black text-xs flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <p className="text-xs font-bold text-[#0b1c30] leading-snug">{item.kendala}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-black text-amber-900 shrink-0 tabular-nums">
                        {item.count}x
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 liquid-glass rounded-3xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-black text-[#0b1c30]">
                  Rekap: Rencana Prota vs Terlaksana vs Dievaluasi
                </h3>
                {!aggregation.protaConfigured && (
                  <span className="text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                    Menggunakan proyeksi target Prota standar
                  </span>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-[#0b1c30] text-white">
                      <th className="p-2.5 rounded-tl-xl">Komponen Prota</th>
                      <th className="p-2.5 text-center">Rencana Prota</th>
                      <th className="p-2.5 text-center">Terlaksana</th>
                      <th className="p-2.5 text-center">Dievaluasi</th>
                      <th className="p-2.5 text-center rounded-tr-xl">Realisasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white/80 tabular-nums">
                    {aggregation.protaComparison.map((row) => (
                      <tr key={row.komponen}>
                        <td className="p-2.5 font-bold text-[#0b1c30]">{row.komponen}</td>
                        <td className="p-2.5 text-center font-semibold">{row.rencanaProta}</td>
                        <td className="p-2.5 text-center font-semibold text-[#00685f]">{row.terlaksana}</td>
                        <td className="p-2.5 text-center font-semibold text-emerald-700">{row.dievaluasi}</td>
                        <td className="p-2.5 text-center font-black">{row.persenRealisasi}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* 5. SARAN & ANALISIS RESMI + EDITABLE DRAFT + CETAK PDF RESMI */}
          <div className="bg-white rounded-2xl p-4 sm:p-6 space-y-4 border-2 border-[#141418] shadow-[3px_3px_0px_#141418]">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b-2 border-[#141418]/12">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#141418] text-[#FFC224] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
                  <Lightbulb className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#141418]">
                    Saran &amp; Analisis Resmi (Bahasa Dinas Formal)
                  </h3>
                  <p className="text-xs text-[#3d4947]">
                    AI membaca data agregasi periode ini untuk menyusun ringkasan eksekutif, kekuatan/kelemahan, dan rencana tindak lanjut konkret yang dapat Anda edit sebelum cetak PDF.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!aiDraft ? (
                  <>
                    <button
                      type="button"
                      disabled={isGeneratingAi || aggregation.sudahDievaluasi === 0}
                      onClick={handleGenerateAiSaran}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2D6BFF] hover:bg-[#2D6BFF] text-white text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {isGeneratingAi ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Lightbulb className="w-4 h-4" />
                      )}
                      <span>{isGeneratingAi ? 'Menyusun Naskah Dinas AI...' : 'Generate Saran AI'}</span>
                    </button>
                    {protaReport.hasProtaData && (
                      <button
                        type="button"
                        onClick={handleSaveProgramDraft}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00685f] hover:bg-[#005049] text-white text-xs font-extrabold cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{draftDirty ? 'Simpan Draf *' : 'Simpan Draf'}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isGeneratingAi}
                      onClick={handleGenerateAiSaran}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E8F0FF] hover:bg-[#E8F0FF] text-[#141418] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {isGeneratingAi ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>Regenerate</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSaveProgramDraft}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00685f] hover:bg-[#005049] text-white text-xs font-extrabold cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{draftDirty ? 'Simpan Draf *' : 'Simpan Draf'}</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  disabled={!canPrintPdf}
                  onClick={handlePrintOfficialPdf}
                  title={
                    !canPrintPdf
                      ? 'Aktif setelah minimal 1 layanan dievaluasi dan Saran AI di-generate'
                      : 'Cetak Laporan Evaluasi Program BK Resmi (A4 Portrait)'
                  }
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
                    canPrintPdf
                      ? 'bg-[#0b1c30] hover:bg-slate-800 text-white cursor-pointer shadow-xs'
                      : 'bg-gray-200 text-gray-500 cursor-not-allowed'
                  }`}
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Laporan Evaluasi Program</span>
                </button>
              </div>
            </div>

            {aiErrorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800">
                {aiErrorMsg}
              </div>
            )}

            {!aiDraft ? (
              <div className="p-6 rounded-2xl bg-white/75 border border-dashed border-[#2D6BFF]/45 text-center space-y-2">
                <p className="text-sm font-extrabold text-[#0b1c30]">
                  Klik tombol &ldquo;Generate Saran AI&rdquo; untuk menyusun naskah laporan dinas.
                </p>
                <p className="text-xs text-[#3d4947]">
                  Tombol &ldquo;Cetak Laporan Evaluasi Program&rdquo; akan aktif otomatis setelah Saran AI selesai dibuat.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-black text-[#0b1c30] mb-1">
                    1. Ringkasan Eksekutif (1 Paragraf Resmi)
                  </label>
                  <textarea
                    rows={3}
                    value={aiDraft.ringkasanEksekutif}
                    onChange={(e) => {
                      setAiDraft({ ...aiDraft, ringkasanEksekutif: e.target.value });
                      setDraftDirty(true);
                    }}
                    className="w-full p-3 rounded-xl border border-[#bcc9c6]/70 bg-white text-xs sm:text-sm text-[#0b1c30] leading-relaxed focus:outline-none focus:border-[#00685f]"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-black text-emerald-800 mb-1">
                      2. Analisis Kekuatan
                    </label>
                    <textarea
                      rows={4}
                      value={aiDraft.analisisKekuatan}
                      onChange={(e) => {
                        setAiDraft({ ...aiDraft, analisisKekuatan: e.target.value });
                        setDraftDirty(true);
                      }}
                      className="w-full p-3 rounded-xl border border-emerald-200 bg-white text-xs text-[#0b1c30] leading-relaxed focus:outline-none focus:border-[#00685f]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-amber-800 mb-1">
                      3. Analisis Kelemahan
                    </label>
                    <textarea
                      rows={4}
                      value={aiDraft.analisisKelemahan}
                      onChange={(e) => {
                        setAiDraft({ ...aiDraft, analisisKelemahan: e.target.value });
                        setDraftDirty(true);
                      }}
                      className="w-full p-3 rounded-xl border border-amber-200 bg-white text-xs text-[#0b1c30] leading-relaxed focus:outline-none focus:border-[#00685f]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black text-rose-800 mb-1">
                      4. Analisis Kendala Utama
                    </label>
                    <textarea
                      rows={4}
                      value={aiDraft.analisisKendalaUtama}
                      onChange={(e) => {
                        setAiDraft({ ...aiDraft, analisisKendalaUtama: e.target.value });
                        setDraftDirty(true);
                      }}
                      className="w-full p-3 rounded-xl border border-rose-200 bg-white text-xs text-[#0b1c30] leading-relaxed focus:outline-none focus:border-[#00685f]"
                    />
                  </div>
                </div>

                {/* Editable Saran & Rencana Tindak Lanjut Table */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-black text-[#0b1c30]">
                      5. Saran Tindak Lanjut Konkret &amp; Terukur (Bidang, Sasaran, Jumlah Layanan)
                    </label>
                    <button
                      type="button"
                      onClick={addSaranRow}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#e6f4f1] hover:bg-[#d5ece7] text-[#00685f] text-[11px] font-extrabold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Baris</span>
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {aiDraft.saranTindakLanjut.map((row, idx) => (
                      <div
                        key={row.id}
                        className="p-3.5 rounded-2xl bg-white/90 border border-[#bcc9c6]/60 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-black text-[#00685f]">
                            Butir Tindak Lanjut #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeSaranRow(row.id)}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                            title="Hapus baris"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-bold text-[#3d4947] mb-0.5">
                              Masalah
                            </label>
                            <input
                              type="text"
                              value={row.masalah}
                              onChange={(e) => updateSaranRow(row.id, { masalah: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-[#0b1c30]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-[#3d4947] mb-0.5">
                              Bidang
                            </label>
                            <select
                              value={row.bidang}
                              onChange={(e) =>
                                updateSaranRow(row.id, { bidang: e.target.value as EvaluasiBidang4 })
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-[#0b1c30]"
                            >
                              {EVALUASI_BIDANG_4_LIST.map((b) => (
                                <option key={b} value={b}>
                                  {b}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-[#3d4947] mb-0.5">
                              Sasaran / Kelas
                            </label>
                            <input
                              type="text"
                              value={row.sasaran}
                              onChange={(e) => updateSaranRow(row.id, { sasaran: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-[#0b1c30]"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <div>
                              <label className="block text-[10px] font-bold text-[#3d4947] mb-0.5">
                                Jml Layanan
                              </label>
                              <input
                                type="number"
                                min={1}
                                value={row.jumlahLayananDisarankan}
                                onChange={(e) =>
                                  updateSaranRow(row.id, {
                                    jumlahLayananDisarankan: Math.max(1, Number(e.target.value) || 1),
                                  })
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-bold text-[#0b1c30] tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-[#3d4947] mb-0.5">
                                Target Waktu
                              </label>
                              <input
                                type="text"
                                value={row.targetWaktu}
                                onChange={(e) => updateSaranRow(row.id, { targetWaktu: e.target.value })}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-[#0b1c30]"
                              />
                            </div>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-[#3d4947] mb-0.5">
                            Saran AI (Bahasa Dinas)
                          </label>
                          <textarea
                            rows={2}
                            value={row.saranAi}
                            onChange={(e) => updateSaranRow(row.id, { saranAi: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs text-[#0b1c30] leading-relaxed"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-black text-[#0b1c30] mb-1">
                    6. Rekomendasi untuk Periode Berikutnya
                  </label>
                  <textarea
                    rows={3}
                    value={aiDraft.rekomendasiPeriodeBerikutnya}
                    onChange={(e) => {
                      setAiDraft({ ...aiDraft, rekomendasiPeriodeBerikutnya: e.target.value });
                      setDraftDirty(true);
                    }}
                    className="w-full p-3 rounded-xl border border-[#bcc9c6]/70 bg-white text-xs sm:text-sm text-[#0b1c30] leading-relaxed focus:outline-none focus:border-[#00685f]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL ISI / EDIT EVALUASI LAYANAN                                   */}
      {/* =================================================================== */}
      {modalRow && (
        <div
          className="fixed inset-0 z-[75] bg-[#0b1c30]/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setModalRow(null)}
        >
          <form
            onSubmit={handleSaveServiceEvalModal}
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass-strong w-full max-w-xl rounded-3xl p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#bcc9c6]/40">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#00685f] bg-[#e6f4f1] px-2.5 py-0.5 rounded-md">
                  Evaluasi Tiap Layanan
                </span>
                <h3 className="text-base sm:text-lg font-black text-[#0b1c30] mt-1">
                  {modalRow.isEvaluated ? 'Edit Evaluasi Layanan' : 'Isi Evaluasi Layanan'}
                </h3>
                <p className="text-xs text-[#3d4947]">
                  {modalRow.siswaLabel} ({modalRow.kelasLabel}) &bull; {modalRow.service.serviceType}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalRow(null)}
                className="p-1.5 rounded-full hover:bg-gray-100 text-gray-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-extrabold text-[#0b1c30] mb-1">
                  Nama Layanan
                </label>
                <input
                  type="text"
                  required
                  value={formNamaLayanan}
                  onChange={(e) => setFormNamaLayanan(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#bcc9c6]/70 bg-white text-xs sm:text-sm font-semibold text-[#0b1c30]"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold text-[#0b1c30] mb-1">
                  Tanggal
                </label>
                <input
                  type="date"
                  required
                  value={formTanggal}
                  onChange={(e) => setFormTanggal(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#bcc9c6]/70 bg-white text-xs sm:text-sm font-semibold text-[#0b1c30]"
                />
              </div>
            </div>

            {/* Bidang 4 Pilihan */}
            <div>
              <label className="block text-xs font-extrabold text-[#0b1c30] mb-1.5">
                Bidang Layanan
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {EVALUASI_BIDANG_4_LIST.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setFormBidang(b)}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border cursor-pointer transition-all ${
                      formBidang === b
                        ? 'text-white border-transparent shadow-xs'
                        : 'bg-white text-[#0b1c30] border-[#bcc9c6]/60 hover:bg-gray-50'
                    }`}
                    style={
                      formBidang === b ? { backgroundColor: EVALUASI_BIDANG_4_COLORS[b] } : undefined
                    }
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>

            {/* Skor 1 - 100 */}
            <div className="p-3.5 rounded-2xl bg-[#f8faf9] border border-[#bcc9c6]/50 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-[#0b1c30]">
                  Skor Ketercapaian Layanan (1 – 100)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={formSkor100}
                  onChange={(e) => {
                    const v = Math.max(1, Math.min(100, Number(e.target.value) || 1));
                    setFormSkor100(v);
                  }}
                  className="w-20 px-2.5 py-1 rounded-xl border border-[#00685f]/50 bg-white text-center text-sm font-black text-[#00685f] tabular-nums"
                />
              </div>
              <input
                type="range"
                min={1}
                max={100}
                value={formSkor100}
                onChange={(e) => setFormSkor100(Number(e.target.value))}
                className="w-full accent-[#00685f] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-[#3d4947] font-semibold">
                <span>1 (Belum Efektif)</span>
                <span>50 (Sebagian)</span>
                <span>100 (Sangat Tercapai)</span>
              </div>
            </div>

            {/* Status: Tercapai / Sebagian / Belum */}
            <div>
              <label className="block text-xs font-extrabold text-[#0b1c30] mb-1.5">
                Status Ketercapaian
              </label>
              <div className="grid grid-cols-3 gap-2">
                {EVALUASI_STATUS_OPTIONS.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setFormStatus(st)}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border cursor-pointer transition-all ${
                      formStatus === st
                        ? 'text-white border-transparent shadow-xs'
                        : 'bg-white text-[#0b1c30] border-[#bcc9c6]/60 hover:bg-gray-50'
                    }`}
                    style={formStatus === st ? { backgroundColor: STATUS_PIE_COLORS[st] } : undefined}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Catatan Kendala */}
            <div>
              <label className="block text-xs font-extrabold text-[#0b1c30] mb-1">
                Catatan Kendala (Opsional)
              </label>
              <textarea
                rows={3}
                value={formKendala}
                onChange={(e) => setFormKendala(e.target.value)}
                placeholder="Tuliskan kendala yang dihadapi saat pelaksanaan layanan..."
                className="w-full px-3 py-2 rounded-xl border border-[#bcc9c6]/70 bg-white text-xs sm:text-sm text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {QUICK_KENDALA_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() =>
                      setFormKendala((prev) =>
                        prev.trim() ? `${prev.trim()}; ${chip}` : chip
                      )
                    }
                    className="px-2 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-[10px] font-bold text-[#3d4947] cursor-pointer"
                  >
                    + {chip}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#bcc9c6]/35">
              <button
                type="button"
                onClick={() => setModalRow(null)}
                className="px-4 py-2 rounded-xl bg-white border border-gray-200 text-xs font-bold text-[#3d4947] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#00685f] hover:bg-[#005049] text-white text-xs sm:text-sm font-extrabold cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>Simpan Evaluasi</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
