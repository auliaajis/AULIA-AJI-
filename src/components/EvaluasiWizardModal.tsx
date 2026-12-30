import React, { useMemo, useState } from 'react';
import { apiFetch } from '../utils/apiFetch';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Brain,
  Calendar,
  Check,
  CheckCircle2,
  Loader2,
  Printer,
  Save,
  Search,
  Lightbulb,
  UserCheck,
  X,
} from 'lucide-react';
import {
  CounselingService,
  Counselor,
  EvaluationFollowUpStatus,
  EvaluationJenisMasalah,
  EvaluationTeknikType,
  EvaluationTujuanType,
  ProgramEvaluation,
  ServiceEvaluation6Scores,
  ServiceEvaluationAiAnalysis,
  ServiceEvaluationBaseline,
} from '../types';
import {
  EVALUATION_4_KLASIKAL_SCORES_META,
  EVALUATION_6_SCORES_META,
  EVALUATION_FOLLOWUP_STATUS_OPTIONS,
  EVALUATION_JENIS_MASALAH,
  EVALUATION_TEKNIK_OPTIONS,
  EVALUATION_TUJUAN_OPTIONS,
  STANDARD_EVALUATION_BIDANG,
  compute6ScoreSummary,
  computeBaselineKondisiAwal,
  extractClassesFromService,
  formatTanggalIndonesia,
  getSemesterFromDate,
  getStudentServiceOrdinal,
  getTahunAjaranFromDate,
  inferJenisMasalahFromService,
  inferTeknikFromService,
  inferTujuanFromService,
  isServiceKlasikalType,
  mapJenisMasalahToBidang,
  mapServiceToEvaluationBidang,
  normalizeTo4Bidang,
} from '../utils/evaluationHelpers';
import { getActiveSchoolId, getSchoolConfig } from '../utils/schoolConfig';
import { showToast } from '../utils/toast';
import { BkFieldAssistant, BkReminderStrip } from './BkFieldAssistant';
import { BkReminderItem, evaluateBkFormReminders } from '../utils/bkAssistantRules';

interface EvaluasiWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (evaluation: ProgramEvaluation, printPdfAfterSave?: boolean) => void;
  services: CounselingService[];
  activeCounselor: Counselor;
  initialEvaluation?: ProgramEvaluation | null;
  presetService?: CounselingService | null;
  availableClasses?: string[];
}

export default function EvaluasiWizardModal({
  isOpen,
  onClose,
  onSave,
  services,
  activeCounselor,
  initialEvaluation,
  presetService,
}: EvaluasiWizardModalProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const schoolConfig = getSchoolConfig();

  const resolvedInitialService = useMemo(() => {
    if (presetService) return presetService;
    if (initialEvaluation?.serviceId) {
      return services.find((s) => s.id === initialEvaluation.serviceId) || null;
    }
    return null;
  }, [presetService, initialEvaluation, services]);

  const [step, setStep] = useState<'A' | 'B'>('A');
  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    resolvedInitialService?.id || initialEvaluation?.serviceId || ''
  );
  const [serviceSearch, setServiceSearch] = useState('');
  const [evalReminders, setEvalReminders] = useState<BkReminderItem[]>([]);
  const [evalRemindersBypassed, setEvalRemindersBypassed] = useState(false);

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) || resolvedInitialService || null,
    [services, selectedServiceId, resolvedInitialService]
  );

  // Langkah A — Konteks + Baseline Retrospektif (otomatis pre-fill dari Blok B layanan bila ada)
  const [jenisMasalah, setJenisMasalah] = useState<EvaluationJenisMasalah>(() => {
    if (initialEvaluation?.jenisMasalah) return initialEvaluation.jenisMasalah;
    return inferJenisMasalahFromService(resolvedInitialService);
  });
  const [alasanMasalahLainnya, setAlasanMasalahLainnya] = useState<string>(
    initialEvaluation?.alasanMasalahLainnya ||
      resolvedInitialService?.specificDetails?.blokB?.alasanMasalahLainnya ||
      ''
  );
  const [bidang, setBidang] = useState<string>(() => {
    if (initialEvaluation?.bidang) return initialEvaluation.bidang;
    if (resolvedInitialService) return mapServiceToEvaluationBidang(resolvedInitialService);
    return mapJenisMasalahToBidang(inferJenisMasalahFromService(resolvedInitialService));
  });
  const [bidangManuallyChanged, setBidangManuallyChanged] = useState<boolean>(
    Boolean(initialEvaluation?.bidang)
  );
  const [teknikDipakai, setTeknikDipakai] = useState<EvaluationTeknikType>(() => {
    if (initialEvaluation?.teknikDipakai) {
      return initialEvaluation.teknikDipakai === 'Kelompok'
        ? 'Konseling Kelompok'
        : initialEvaluation.teknikDipakai;
    }
    return inferTeknikFromService(resolvedInitialService);
  });
  const [tujuanLayanan, setTujuanLayanan] = useState<EvaluationTujuanType>(() => {
    if (initialEvaluation?.tujuanLayanan) return initialEvaluation.tujuanLayanan;
    return inferTujuanFromService(resolvedInitialService);
  });

  const [keparahan, setKeparahan] = useState<number>(
    initialEvaluation?.baseline?.keparahan ??
      resolvedInitialService?.specificDetails?.blokB?.baseline?.keparahan ??
      3
  );
  const [frekuensi, setFrekuensi] = useState<number>(
    initialEvaluation?.baseline?.frekuensi ??
      resolvedInitialService?.specificDetails?.blokB?.baseline?.frekuensi ??
      3
  );
  const [motivasiAwal, setMotivasiAwal] = useState<number>(
    initialEvaluation?.baseline?.motivasiAwal ??
      resolvedInitialService?.specificDetails?.blokB?.baseline?.motivasiAwal ??
      3
  );

  // Langkah B — Skor + Tindak Lanjut + Hasil/Kendala
  const [scoresDraft, setScoresDraft] = useState<
    Pick<
      ServiceEvaluation6Scores,
      | 'ketercapaianTujuan'
      | 'perubahanPerilaku'
      | 'keterlibatanSiswa'
      | 'keterbukaanSiswa'
      | 'kesesuaianTeknik'
      | 'kesiapanTindakLanjut'
    >
  >(() => ({
    ketercapaianTujuan: initialEvaluation?.scores6?.ketercapaianTujuan ?? 4,
    perubahanPerilaku: initialEvaluation?.scores6?.perubahanPerilaku ?? 4,
    keterlibatanSiswa: initialEvaluation?.scores6?.keterlibatanSiswa ?? 4,
    keterbukaanSiswa: initialEvaluation?.scores6?.keterbukaanSiswa ?? 4,
    kesesuaianTeknik: initialEvaluation?.scores6?.kesesuaianTeknik ?? 4,
    kesiapanTindakLanjut: initialEvaluation?.scores6?.kesiapanTindakLanjut ?? 4,
  }));

  const defaultPlanDate = useMemo(() => {
    const blokDDate = resolvedInitialService?.specificDetails?.tindakLanjutPlan?.tindakLanjutTanggal;
    if (blokDDate) return blokDDate;
    const base = resolvedInitialService?.date ? new Date(resolvedInitialService.date) : new Date();
    base.setDate(base.getDate() + 14);
    return isNaN(base.getTime()) ? todayIso : base.toISOString().slice(0, 10);
  }, [resolvedInitialService, todayIso]);

  const [tindakLanjutApa, setTindakLanjutApa] = useState<string>(
    initialEvaluation?.tindakLanjut ||
      resolvedInitialService?.specificDetails?.tindakLanjutPlan?.tindakLanjutApa ||
      resolvedInitialService?.followUp ||
      ''
  );
  const [tanggalTindakLanjut, setTanggalTindakLanjut] = useState<string>(
    initialEvaluation?.tanggalTindakLanjut || defaultPlanDate
  );
  const [penanggungJawab, setPenanggungJawab] = useState<string>(
    initialEvaluation?.penanggungJawabTindakLanjut ||
      resolvedInitialService?.specificDetails?.tindakLanjutPlan?.penanggungJawab ||
      resolvedInitialService?.counselorName ||
      activeCounselor.name ||
      'Guru BK'
  );
  const [statusTindakLanjut, setStatusTindakLanjut] = useState<EvaluationFollowUpStatus>(
    initialEvaluation?.statusTindakLanjut || 'Belum Dikerjakan'
  );
  const [hasilSingkat, setHasilSingkat] = useState<string>(
    initialEvaluation?.hasil || resolvedInitialService?.output || ''
  );
  const [kendala, setKendala] = useState<string>(initialEvaluation?.kendala || '');

  // AI Counselor Brain state
  const [aiAnalysis, setAiAnalysis] = useState<ServiceEvaluationAiAnalysis | null>(
    initialEvaluation?.aiAnalysis || null
  );
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false);

  const filteredServices = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    return [...services]
      .filter((s) => {
        if (!q) return true;
        const hay = `${s.problem || ''} ${s.serviceType || ''} ${(s.students || [])
          .map((st) => `${st.name} ${st.class}`)
          .join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }, [services, serviceSearch]);

  if (!isOpen) return null;

  const isKlasikalMode = isServiceKlasikalType(selectedService?.serviceType, teknikDipakai);
  const scores6 = compute6ScoreSummary(scoresDraft, { isKlasikal: isKlasikalMode });
  const baselineObj: ServiceEvaluationBaseline = {
    keparahan,
    frekuensi,
    motivasiAwal,
    baselineDariIngatan: true,
    skorKondisiAwal: computeBaselineKondisiAwal({ keparahan, frekuensi, motivasiAwal }),
  };

  const layananKeBerapa = selectedService
    ? getStudentServiceOrdinal(services, selectedService)
    : initialEvaluation?.layananKeBerapa || 1;

  const primaryStudent = selectedService?.students?.[0];
  const studentDisplayLabel =
    primaryStudent
      ? selectedService!.students.length > 1
        ? `${primaryStudent.name} (+${selectedService!.students.length - 1} siswa)`
        : primaryStudent.name
      : initialEvaluation?.namaProgram || 'Peserta Didik';

  const serviceClassLabel = selectedService
    ? extractClassesFromService(selectedService)
    : initialEvaluation?.kelas || 'Umum';

  const handleSelectServiceInLangkahA = (srv: CounselingService) => {
    setSelectedServiceId(srv.id);
    const inferredMasalah = inferJenisMasalahFromService(srv);
    setJenisMasalah(inferredMasalah);
    if (srv.specificDetails?.blokB?.alasanMasalahLainnya) {
      setAlasanMasalahLainnya(srv.specificDetails.blokB.alasanMasalahLainnya);
    }
    if (!bidangManuallyChanged) {
      setBidang(mapServiceToEvaluationBidang(srv) || mapJenisMasalahToBidang(inferredMasalah));
    }
    setTeknikDipakai(inferTeknikFromService(srv));
    setTujuanLayanan(inferTujuanFromService(srv));
    if (srv.specificDetails?.blokB?.baseline) {
      setKeparahan(srv.specificDetails.blokB.baseline.keparahan ?? 3);
      setFrekuensi(srv.specificDetails.blokB.baseline.frekuensi ?? 3);
      setMotivasiAwal(srv.specificDetails.blokB.baseline.motivasiAwal ?? 3);
    }
    if (!tindakLanjutApa) {
      setTindakLanjutApa(srv.specificDetails?.tindakLanjutPlan?.tindakLanjutApa || srv.followUp || '');
    }
    if (!hasilSingkat && srv.output) setHasilSingkat(srv.output);
    if (srv.specificDetails?.tindakLanjutPlan?.tindakLanjutTanggal) {
      setTanggalTindakLanjut(srv.specificDetails.tindakLanjutPlan.tindakLanjutTanggal);
    }
    if (srv.specificDetails?.tindakLanjutPlan?.penanggungJawab || srv.counselorName) {
      setPenanggungJawab(
        srv.specificDetails?.tindakLanjutPlan?.penanggungJawab || srv.counselorName || 'Guru BK'
      );
    }
  };

  const handleJenisMasalahChange = (nextMasalah: EvaluationJenisMasalah) => {
    setJenisMasalah(nextMasalah);
    if (nextMasalah !== 'Lainnya') setAlasanMasalahLainnya('');
    if (!bidangManuallyChanged) {
      setBidang(mapJenisMasalahToBidang(nextMasalah));
    }
  };

  const handleAnalyzeWithAi = async () => {
    setIsAnalyzingAi(true);
    try {
      const response = await apiFetch('/api/gemini/analyze-service-evaluation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jenisMasalah,
          alasanMasalahLainnya,
          bidang,
          teknikDipakai,
          tujuanLayanan,
          baseline: baselineObj,
          scores6,
          isKlasikal: isKlasikalMode,
          layananKeBerapa,
          studentLabel: studentDisplayLabel,
          kelas: serviceClassLabel,
          specificDetails: selectedService?.specificDetails || {},
          serviceNotes: {
            problem: selectedService?.problem || initialEvaluation?.namaProgram || '',
            description: selectedService?.description || '',
            output: selectedService?.output || hasilSingkat || '',
            followUp: selectedService?.followUp || tindakLanjutApa || '',
          },
          tindakLanjutPlan: {
            apa: tindakLanjutApa,
            tanggal: tanggalTindakLanjut,
            penanggungJawab,
          },
          hasilSingkat,
          kendala,
        }),
      });
      const json = await response.json();
      if (json?.analysis) {
        setAiAnalysis(json.analysis);
        showToast('Analisis Otak Konselor AI selesai dirumuskan.', 'success');
      } else {
        showToast('AI belum mengembalikan hasil analisis.', 'warning');
      }
    } catch (err) {
      console.error('Analyze service evaluation AI error:', err);
      showToast('Gagal menghubungi layanan analisis AI.', 'error');
    } finally {
      setIsAnalyzingAi(false);
    }
  };

  const handleSaveEvaluation = (printPdf: boolean) => {
    if (!selectedService && !initialEvaluation) {
      showToast('Pilih layanan yang akan dinilai terlebih dahulu.', 'warning');
      setStep('A');
      return;
    }
    if (jenisMasalah === 'Lainnya' && !alasanMasalahLainnya.trim()) {
      showToast('Wajib isi 1 kalimat alasan saat memilih Jenis Masalah "Lainnya".', 'warning');
      setStep('A');
      return;
    }
    if (!tindakLanjutApa.trim()) {
      showToast('Isi rencana tindak lanjut ("Apa tindak lanjutnya") sebelum menyimpan.', 'warning');
      setStep('B');
      return;
    }

    if (!evalRemindersBypassed) {
      const checked = evaluateBkFormReminders({
        stage: 'save',
        bidang,
        komponen: selectedService?.bkComponent || 'Layanan Responsif',
        hasil: hasilSingkat,
        tindakLanjut: tindakLanjutApa,
        kesimpulanEvaluasi: kendala,
      });
      if (checked.length > 0) {
        setEvalReminders(checked);
        return;
      }
    }
    setEvalReminders([]);
    setEvalRemindersBypassed(false);

    const sDate = selectedService?.date || initialEvaluation?.tanggal || todayIso;
    const nowIso = new Date().toISOString();
    const realisasiCount =
      selectedService?.students?.length || initialEvaluation?.realisasi || 1;
    const computedSkor100 = Math.max(1, Math.min(100, Math.round(scores6.rataRata * 20)));
    const computedBidang4 = normalizeTo4Bidang(
      selectedService?.bidangBimbingan || bidang,
      jenisMasalah,
      selectedService?.problem || initialEvaluation?.namaProgram
    );
    const computedStatusKetercapaian =
      computedSkor100 >= 75 ? 'Tercapai' : computedSkor100 >= 50 ? 'Sebagian' : 'Belum';

    const finalDoc: ProgramEvaluation = {
      ...(initialEvaluation || {}),
      id:
        initialEvaluation?.id ||
        `eval-srv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      serviceId: selectedService?.id || initialEvaluation?.serviceId || '',
      bidang,
      bidang4: initialEvaluation?.bidang4 || computedBidang4,
      skor100: computedSkor100,
      statusKetercapaian: computedStatusKetercapaian,
      catatanKendala: kendala.trim(),
      namaProgram:
        selectedService?.problem ||
        initialEvaluation?.namaProgram ||
        `${teknikDipakai} — ${jenisMasalah}`,
      kelas: serviceClassLabel,
      target: initialEvaluation?.target ?? realisasiCount,
      realisasi: realisasiCount,
      kondisiAwal: `Baseline Retrospektif (Dari Ingatan): Keparahan ${keparahan}/5, Frekuensi ${frekuensi}/5, Motivasi Awal ${motivasiAwal}/5 (Indeks Awal: ${baselineObj.skorKondisiAwal}/5)`,
      kondisiSetelah:
        hasilSingkat.trim() ||
        `Rata-rata ${isKlasikalMode ? '4 Skor Klasikal' : '6 Skor'}: ${scores6.rataRata}/5 (${scores6.kategori}) setelah teknik ${teknikDipakai}.`,
      hasil:
        hasilSingkat.trim() ||
        aiAnalysis?.interpretasiKontekstual ||
        `Skor ${isKlasikalMode ? '4 indikator klasikal' : '6 indikator'} ${scores6.totalSkor}/${isKlasikalMode ? '20' : '30'} (rata-rata ${scores6.rataRata}/5 — ${scores6.kategori}).`,
      kendala: kendala.trim(),
      tindakLanjut: tindakLanjutApa.trim(),
      tanggalTindakLanjut: tanggalTindakLanjut || defaultPlanDate,
      penanggungJawabTindakLanjut: penanggungJawab.trim() || activeCounselor.name || 'Guru BK',
      statusTindakLanjut: initialEvaluation ? statusTindakLanjut : 'Belum Dikerjakan',
      nilai: Math.max(1, Math.min(5, Math.round(scores6.rataRata))),
      feedbackSiswaNilai: initialEvaluation?.feedbackSiswaNilai ?? 0,
      feedbackSiswaKomentar: initialEvaluation?.feedbackSiswaKomentar || '',
      feedbackWaliNama: initialEvaluation?.feedbackWaliNama || '',
      feedbackWaliKomentar: initialEvaluation?.feedbackWaliKomentar || '',
      buktiFoto: initialEvaluation?.buktiFoto || [],
      tanggal: sDate,
      createdBy: initialEvaluation?.createdBy || activeCounselor.name || 'Guru BK',
      evaluationScope: 'layanan',
      jenisMasalah,
      alasanMasalahLainnya: jenisMasalah === 'Lainnya' ? alasanMasalahLainnya.trim() : '',
      teknikDipakai,
      tujuanLayanan,
      baseline: baselineObj,
      baselineDariIngatan: true,
      scores6,
      isKlasikalEvaluation: isKlasikalMode,
      layananKeBerapa,
      aiAnalysis: aiAnalysis || initialEvaluation?.aiAnalysis,
      jenisLayanan: selectedService?.serviceType || teknikDipakai,
      guruBk: selectedService?.counselorName || activeCounselor.name || 'Guru BK',
      semester: getSemesterFromDate(sDate),
      tahunAjaran: getTahunAjaranFromDate(sDate),
      schoolId: initialEvaluation?.schoolId || getActiveSchoolId(),
      schoolName: initialEvaluation?.schoolName || schoolConfig.schoolName || 'SMP N 2 Susukan',
      counselorId: initialEvaluation?.counselorId || activeCounselor.id,
      createdAt: initialEvaluation?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    onSave(finalDoc, printPdf);
  };

  return (
    <div className="fixed inset-0 z-[72] bg-[#141418]/65 backdrop-blur-[2px] flex items-center justify-center p-2.5">
      <div className="bg-white w-full max-w-[392px] rounded-[20px] border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418] flex flex-col max-h-[88dvh] overflow-hidden">
        {/* Header + 2-Step Indicator */}
        <div className="px-4 pt-3.5 pb-3 border-b-[1.8px] border-[#141418] bg-[#FAF9F5] shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono text-[9px] font-bold uppercase tracking-wider text-white bg-[#141418] px-2 py-0.5 rounded-[7px]">
                  Evaluasi Layanan
                </span>
                {selectedService && (
                  <span className="font-mono text-[9px] font-bold text-[#141418] bg-[#FFC224] border border-[#141418] px-2 py-0.5 rounded-[7px]">
                    Sesi ke-{layananKeBerapa}
                  </span>
                )}
              </div>
              <h2 className="font-display text-[16px] font-extrabold text-[#141418] leading-snug mt-1">
                {step === 'A'
                  ? 'Konteks & Baseline Awal'
                  : isKlasikalMode
                    ? '4 Skor Klasikal & Tindak Lanjut'
                    : '6 Skor & Tindak Lanjut'}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-[10px] bg-white border-[1.6px] border-[#141418] text-[#141418] flex items-center justify-center shrink-0 cursor-pointer"
              title="Tutup Form Evaluasi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setStep('A')}
              className={`px-2.5 py-1.5 rounded-[10px] text-[11px] font-extrabold border-[1.6px] border-[#141418] flex items-center gap-1.5 cursor-pointer transition-all ${
                step === 'A'
                  ? 'bg-[#FFC224] text-[#141418] shadow-[2px_2px_0px_#141418]'
                  : 'bg-white text-[#52525B]'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-[6px] border border-[#141418] flex items-center justify-center font-mono text-[10px] font-bold shrink-0 ${
                  step === 'A' ? 'bg-[#141418] text-white' : 'bg-[#ECEAE2] text-[#141418]'
                }`}
              >
                A
              </span>
              <span className="truncate">Konteks</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!selectedService && !initialEvaluation) {
                  showToast('Pilih layanan terlebih dahulu di Langkah A.', 'warning');
                  return;
                }
                setStep('B');
              }}
              className={`px-2.5 py-1.5 rounded-[10px] text-[11px] font-extrabold border-[1.6px] border-[#141418] flex items-center gap-1.5 cursor-pointer transition-all ${
                step === 'B'
                  ? 'bg-[#FFC224] text-[#141418] shadow-[2px_2px_0px_#141418]'
                  : 'bg-white text-[#52525B]'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-[6px] border border-[#141418] flex items-center justify-center font-mono text-[10px] font-bold shrink-0 ${
                  step === 'B' ? 'bg-[#141418] text-white' : 'bg-[#ECEAE2] text-[#141418]'
                }`}
              >
                B
              </span>
              <span className="truncate">{isKlasikalMode ? '4 Skor & AI' : '6 Skor & AI'}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-3.5 overflow-y-auto flex-1 space-y-3.5 bg-[#FAF9F5]">
          {step === 'A' && (
            <div className="space-y-3.5">
              {/* Service Selector if not preset */}
              {!presetService && !initialEvaluation && (
                <div className="p-3 rounded-[14px] border-[1.6px] border-[#141418] bg-white space-y-2.5">
                  <h3 className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#141418]">
                    Pilih Layanan yang Dinilai
                  </h3>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#141418] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={serviceSearch}
                      onChange={(e) => setServiceSearch(e.target.value)}
                      placeholder="Cari siswa atau topik..."
                      className="neo-input w-full pl-8 pr-3 py-1.5 text-[12px] font-semibold"
                    />
                  </div>
                  <div className="max-h-44 overflow-y-auto divide-y divide-[#141418]/15 border-[1.5px] border-[#141418] rounded-[12px] bg-[#FAF9F5]">
                    {filteredServices.length === 0 ? (
                      <p className="p-3.5 text-[11.5px] text-center text-[#52525B]">
                        Belum ada layanan tercatat untuk dievaluasi.
                      </p>
                    ) : (
                      filteredServices.slice(0, 25).map((srv) => {
                        const active = srv.id === selectedServiceId;
                        const names = (srv.students || []).map((s) => `${s.name} (${s.class})`).join(', ');
                        return (
                          <button
                            key={srv.id}
                            type="button"
                            onClick={() => handleSelectServiceInLangkahA(srv)}
                            className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              active ? 'bg-[#FFF3CC]' : 'hover:bg-white'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-[12px] font-extrabold text-[#141418] truncate">
                                {names || 'Siswa'} · {srv.problem || srv.serviceType}
                              </p>
                              <p className="font-mono text-[9.5px] text-[#52525B] tabular-nums">
                                {srv.serviceType} · {formatTanggalIndonesia(srv.date)}
                              </p>
                            </div>
                            <span
                              className={`w-5 h-5 rounded-[6px] border-[1.4px] border-[#141418] flex items-center justify-center shrink-0 ${
                                active ? 'bg-[#141418] text-white' : 'bg-white'
                              }`}
                            >
                              {active && <Check className="w-3 h-3" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Selected Service Summary Strip */}
              {selectedService && (
                <div className="p-3 rounded-[14px] bg-[#E7FBF0] border-[1.6px] border-[#141418] flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#05603A] block">
                      {formatTanggalIndonesia(selectedService.date)}
                    </span>
                    <p className="text-[12.5px] font-extrabold text-[#141418] leading-snug">
                      {studentDisplayLabel} (Kelas {serviceClassLabel})
                    </p>
                    <p className="text-[11px] font-semibold text-[#3F3F46] truncate">
                      {selectedService.problem || selectedService.serviceType}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-[7px] bg-white border-[1.4px] border-[#141418] font-mono text-[9.5px] font-bold text-[#141418] shrink-0">
                    Ke-{layananKeBerapa}
                  </span>
                </div>
              )}

              {/* Klasikal Notice */}
              {isKlasikalMode && (
                <div className="p-3 rounded-[12px] bg-[#FFF3CC] border-[1.6px] border-[#141418] flex items-start gap-2 text-[11.5px]">
                  <AlertCircle className="w-4 h-4 text-[#7A5300] shrink-0 mt-0.5" />
                  <p className="font-bold text-[#141418] leading-snug">
                    Layanan klasikal: interpretasi untuk dinamika kelas (4 indikator aktif).
                  </p>
                </div>
              )}

              {/* Konteks Fields */}
              <div className="p-3 rounded-[14px] border-[1.6px] border-[#141418] bg-white space-y-3">
                <div>
                  <label className="block font-mono text-[10px] font-bold uppercase text-[#141418] mb-1">
                    1. Jenis Masalah
                  </label>
                  <select
                    value={jenisMasalah}
                    onChange={(e) => handleJenisMasalahChange(e.target.value)}
                    className="w-full px-3 py-2 text-[12.5px] font-semibold"
                  >
                    {EVALUATION_JENIS_MASALAH.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                  {jenisMasalah === 'Lainnya' && (
                    <div className="mt-2">
                      <label className="block font-mono text-[9.5px] font-bold uppercase text-[#B42318] mb-1">
                        Alasan Memilih "Lainnya" (Wajib)
                      </label>
                      <input
                        type="text"
                        value={alasanMasalahLainnya}
                        onChange={(e) => setAlasanMasalahLainnya(e.target.value)}
                        placeholder="Tuliskan 1 kalimat alasan spesifik..."
                        className="w-full px-3 py-2 text-[12px] font-semibold"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-mono text-[10px] font-bold uppercase text-[#141418] mb-1">
                    2. Bidang BK
                  </label>
                  <select
                    value={bidang}
                    onChange={(e) => {
                      setBidangManuallyChanged(true);
                      setBidang(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-[12.5px] font-semibold"
                  >
                    {STANDARD_EVALUATION_BIDANG.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-mono text-[10px] font-bold uppercase text-[#141418] mb-1">
                    3. Teknik yang Dipakai
                  </label>
                  <select
                    value={teknikDipakai}
                    onChange={(e) => setTeknikDipakai(e.target.value)}
                    className="w-full px-3 py-2 text-[12.5px] font-semibold"
                  >
                    {EVALUATION_TEKNIK_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-mono text-[10px] font-bold uppercase text-[#141418] mb-1">
                    4. Tujuan Layanan
                  </label>
                  <select
                    value={tujuanLayanan}
                    onChange={(e) => setTujuanLayanan(e.target.value)}
                    className="w-full px-3 py-2 text-[12.5px] font-semibold"
                  >
                    {EVALUATION_TUJUAN_OPTIONS.map((tj) => (
                      <option key={tj} value={tj}>
                        {tj}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Baseline Retrospektif */}
              <div className="p-3 rounded-[14px] border-[1.6px] border-[#141418] bg-[#FFF8E6] space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-mono text-[10px] font-bold uppercase text-[#141418]">
                      5. Baseline Sebelum Layanan
                    </h3>
                    <p className="text-[11px] text-[#52525B] leading-snug">
                      Pembanding untuk cek follow-up 14 hari.
                    </p>
                  </div>
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-[7px] bg-[#FFC224] text-[#141418] border-[1.4px] border-[#141418] shrink-0">
                    {baselineObj.skorKondisiAwal}/5
                  </span>
                </div>

                <div className="space-y-2">
                  {[
                    {
                      label: 'Keparahan Masalah (1–5)',
                      sub: '1 = Ringan · 5 = Sangat Parah',
                      val: keparahan,
                      setVal: setKeparahan,
                    },
                    {
                      label: 'Frekuensi Kejadian (1–5)',
                      sub: '1 = Jarang · 5 = Sangat Sering',
                      val: frekuensi,
                      setVal: setFrekuensi,
                    },
                    {
                      label: 'Motivasi Awal Siswa (1–5)',
                      sub: '1 = Pasif · 5 = Sangat Kooperatif',
                      val: motivasiAwal,
                      setVal: setMotivasiAwal,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-2.5 rounded-[12px] bg-white border-[1.5px] border-[#141418] space-y-2"
                    >
                      <div>
                        <p className="text-[12px] font-extrabold text-[#141418]">{item.label}</p>
                        <p className="text-[10px] text-[#52525B]">{item.sub}</p>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => item.setVal(n)}
                            className={`py-1.5 rounded-[8px] text-[12px] font-mono font-bold border-[1.5px] border-[#141418] cursor-pointer transition-colors tabular-nums ${
                              item.val === n
                                ? 'bg-[#141418] text-white shadow-[1.5px_1.5px_0px_#FFC224]'
                                : 'bg-[#FAF9F5] text-[#141418]'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 'B' && (
            <div className="space-y-3.5">
              {/* Skor Summary Strip */}
              <div className="p-3 rounded-[14px] bg-[#141418] text-white border-[1.8px] border-[#141418] flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[9.5px] font-bold uppercase text-[#FFC224] block">
                    {isKlasikalMode ? 'Skor 4 Indikator Klasikal' : 'Skor 6 Indikator Layanan'}
                  </span>
                  <div className="font-display text-[19px] font-extrabold leading-tight tabular-nums">
                    {scores6.rataRata.toFixed(2)}{' '}
                    <span className="font-mono text-[11px] font-normal text-white/75">/ 5.0</span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="inline-block px-2 py-0.5 rounded-[7px] bg-[#00C875] text-[#141418] font-mono text-[10px] font-bold uppercase">
                    {scores6.kategori}
                  </span>
                  <p className="font-mono text-[10px] text-white/75 mt-1 tabular-nums">
                    Total {scores6.totalSkor}/{isKlasikalMode ? 20 : 30}
                  </p>
                </div>
              </div>

              {isKlasikalMode && (
                <div className="p-2.5 rounded-[12px] bg-[#FFF3CC] border-[1.6px] border-[#141418] text-[11px] font-bold text-[#141418] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-[#7A5300] shrink-0 mt-0.5" />
                  <span>
                    Layanan klasikal: indikator Keterbukaan &amp; Perubahan Perilaku individual dinonaktifkan.
                  </span>
                </div>
              )}

              {/* Indikator Score Cards */}
              <div className="space-y-2">
                {(isKlasikalMode ? EVALUATION_4_KLASIKAL_SCORES_META : EVALUATION_6_SCORES_META).map((meta) => {
                  const currentVal = scoresDraft[meta.key];
                  return (
                    <div
                      key={meta.key}
                      className="p-3 rounded-[14px] bg-white border-[1.6px] border-[#141418] space-y-2"
                    >
                      <div>
                        <p className="text-[12px] font-extrabold text-[#141418]">{meta.label}</p>
                        <p className="text-[10.5px] text-[#52525B] leading-snug">{meta.hint}</p>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() =>
                              setScoresDraft((prev) => ({ ...prev, [meta.key]: n }))
                            }
                            className={`py-2 rounded-[9px] font-mono text-[12px] font-bold border-[1.5px] border-[#141418] cursor-pointer transition-all tabular-nums ${
                              currentVal === n
                                ? 'bg-[#00C875] text-[#141418] shadow-[2px_2px_0px_#141418]'
                                : 'bg-[#FAF9F5] text-[#141418]'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Rencana Tindak Lanjut */}
              <div className="p-3 rounded-[14px] bg-white border-[1.6px] border-[#141418] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-mono text-[10px] font-bold uppercase text-[#141418]">
                    Rencana Tindak Lanjut <span className="text-[#FF5C35]">*</span>
                  </h3>
                  <span className="font-mono text-[9.5px] font-bold px-2 py-0.5 rounded-[7px] bg-[#FFF3CC] text-[#7A5300] border border-[#141418]">
                    {initialEvaluation ? statusTindakLanjut : 'Belum'}
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#141418] mb-1">
                    Apa Tindak Lanjutnya?
                  </label>
                  <input
                    type="text"
                    value={tindakLanjutApa}
                    onChange={(e) => setTindakLanjutApa(e.target.value)}
                    placeholder="Contoh: Observasi kehadiran & koordinasi wali kelas"
                    className="w-full px-3 py-2 text-[12px]"
                  />
                </div>
                <div className="grid grid-cols-1 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-[#141418] mb-1">
                      Tanggal Rencana
                    </label>
                    <input
                      type="date"
                      value={tanggalTindakLanjut}
                      onChange={(e) => setTanggalTindakLanjut(e.target.value)}
                      className="w-full px-3 py-2 text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#141418] mb-1">
                      Penanggung Jawab
                    </label>
                    <input
                      type="text"
                      value={penanggungJawab}
                      onChange={(e) => setPenanggungJawab(e.target.value)}
                      placeholder="Guru BK / Wali Kelas"
                      className="w-full px-3 py-2 text-[12px]"
                    />
                  </div>
                </div>

                {initialEvaluation && (
                  <div className="space-y-1.5 pt-1">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block">
                      Status Tindak Lanjut
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {EVALUATION_FOLLOWUP_STATUS_OPTIONS.map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setStatusTindakLanjut(st)}
                          className={`px-2.5 py-1 rounded-[8px] text-[10.5px] font-extrabold border-[1.4px] border-[#141418] cursor-pointer ${
                            statusTindakLanjut === st
                              ? 'bg-[#141418] text-white'
                              : 'bg-[#FAF9F5] text-[#141418]'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Hasil Singkat & Kendala */}
              <div className="p-3 rounded-[14px] bg-white border-[1.6px] border-[#141418] space-y-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[#141418] mb-1">
                    Hasil Singkat (Opsional)
                  </label>
                  <input
                    type="text"
                    value={hasilSingkat}
                    onChange={(e) => setHasilSingkat(e.target.value)}
                    placeholder="Contoh: Siswa sepakat hadir tepat waktu."
                    className="w-full px-3 py-2 text-[12px]"
                  />
                  <BkFieldAssistant
                    fieldKind="hasil"
                    value={hasilSingkat}
                    onApply={setHasilSingkat}
                    context={{
                      komponen: selectedService?.bkComponent || 'Layanan Responsif',
                      bidang,
                      teknik: teknikDipakai,
                      jenisMasalah,
                      tujuanLayanan,
                      layananKe: layananKeBerapa,
                      catatanLain: kendala,
                    }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#141418] mb-1">
                    Kendala / Kesimpulan Evaluasi (Opsional)
                  </label>
                  <input
                    type="text"
                    value={kendala}
                    onChange={(e) => setKendala(e.target.value)}
                    placeholder="Contoh: Orang tua belum terhubung."
                    className="w-full px-3 py-2 text-[12px]"
                  />
                  <BkFieldAssistant
                    fieldKind="kesimpulan_evaluasi"
                    value={kendala}
                    onApply={setKendala}
                    context={{
                      komponen: selectedService?.bkComponent || 'Layanan Responsif',
                      bidang,
                      teknik: teknikDipakai,
                      jenisMasalah,
                      tujuanLayanan,
                      layananKe: layananKeBerapa,
                      catatanLain: hasilSingkat,
                    }}
                  />
                </div>
              </div>

              {/* AI Otak Konselor Profesional */}
              <div className="p-3 rounded-[14px] border-[1.6px] border-[#141418] bg-[#ECEAE2] space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-[10px] bg-[#141418] text-[#FFC224] flex items-center justify-center shrink-0">
                    <Brain className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-display text-[13.5px] font-extrabold text-[#141418]">
                      Analisis Konselor AI
                    </h4>
                    <p className="text-[11px] text-[#3F3F46] leading-snug">
                      {jenisMasalah} • {teknikDipakai} • Sesi ke-{layananKeBerapa}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isAnalyzingAi}
                  onClick={handleAnalyzeWithAi}
                  className="neo-btn-sm w-full py-2 px-3 bg-[#141418] text-[#FFC224] text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {isAnalyzingAi ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Lightbulb className="w-3.5 h-3.5" />
                  )}
                  <span>{isAnalyzingAi ? 'Menganalisis...' : 'Analisis Konselor AI'}</span>
                </button>

                {aiAnalysis && (
                  <div className="space-y-2 pt-1 text-[11.5px]">
                    <div className="bg-white p-2.5 rounded-[10px] border-[1.4px] border-[#141418]">
                      <span className="font-mono text-[9px] font-bold uppercase text-[#52525B] block">
                        Interpretasi Kontekstual
                      </span>
                      <p className="text-[#141418] mt-0.5 leading-relaxed">
                        {aiAnalysis.interpretasiKontekstual}
                      </p>
                    </div>
                    <div className="bg-[#E7FBF0] p-2.5 rounded-[10px] border-[1.4px] border-[#141418]">
                      <span className="font-mono text-[9px] font-bold uppercase text-[#05603A] block">
                        Kekuatan Spesifik
                      </span>
                      <p className="text-[#141418] mt-0.5 leading-relaxed">
                        {aiAnalysis.kekuatanSpesifik}
                      </p>
                    </div>
                    <div className="bg-[#FFF3CC] p-2.5 rounded-[10px] border-[1.4px] border-[#141418]">
                      <span className="font-mono text-[9px] font-bold uppercase text-[#7A5300] block">
                        Area Perbaikan
                      </span>
                      <p className="text-[#141418] mt-0.5 leading-relaxed">
                        {aiAnalysis.areaPerbaikanSpesifik}
                      </p>
                    </div>
                    <div className="bg-white p-2.5 rounded-[10px] border-[1.4px] border-[#141418] space-y-2">
                      <div>
                        <span className="font-mono text-[9px] font-bold uppercase text-[#52525B] block">
                          Rekomendasi Tindak Lanjut
                        </span>
                        <p className="text-[#141418] mt-0.5 leading-relaxed font-medium">
                          {aiAnalysis.rekomendasiTindakLanjut.ringkasan}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setTindakLanjutApa(aiAnalysis.rekomendasiTindakLanjut.apa);
                          if (aiAnalysis.rekomendasiTindakLanjut.siapa) {
                            setPenanggungJawab(aiAnalysis.rekomendasiTindakLanjut.siapa);
                          }
                          showToast('Rekomendasi AI disalin ke Rencana Tindak Lanjut.', 'success');
                        }}
                        className="neo-btn-sm w-full py-1.5 bg-[#FFC224] text-[#141418] text-[11px] font-extrabold"
                      >
                        Terapkan Rekomendasi
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-white border-t-[1.8px] border-[#141418] shrink-0">
          {step === 'A' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="neo-btn-sm px-4 py-2.5 bg-[#FAF9F5] text-[#141418] text-[12px] font-bold"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!selectedService && !initialEvaluation) {
                    showToast('Pilih salah satu layanan yang akan dinilai.', 'warning');
                    return;
                  }
                  setStep('B');
                }}
                className="neo-btn-sm flex-1 py-2.5 bg-[#141418] text-white text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5"
              >
                <span>Lanjut Langkah B</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {evalReminders.length > 0 && (
                <BkReminderStrip
                  reminders={evalReminders}
                  onDismiss={(id) => setEvalReminders((prev) => prev.filter((r) => r.id !== id))}
                  onApplyFix={(item) => {
                    if (item.fixType === 'change_bidang' && item.fixValue) {
                      setBidang(item.fixValue);
                    }
                    setEvalReminders((prev) => prev.filter((r) => r.id !== item.id));
                  }}
                  onContinueAnyway={() => {
                    setEvalRemindersBypassed(true);
                    setEvalReminders([]);
                    showToast('Klik Simpan sekali lagi untuk menyimpan evaluasi apa adanya.', 'info');
                  }}
                  continueLabel="Tetap Simpan"
                />
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveEvaluation(false)}
                  className="neo-btn-sm py-2.5 px-2 bg-[#00C875] text-[#141418] text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveEvaluation(true)}
                  className="neo-btn-sm py-2.5 px-2 bg-[#141418] text-white text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Simpan &amp; PDF</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setStep('A')}
                className="neo-btn-sm w-full py-1.5 bg-[#FAF9F5] text-[#141418] text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke Langkah A</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
