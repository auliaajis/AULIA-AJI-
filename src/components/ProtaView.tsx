import React, { useState, useMemo, useEffect } from 'react';
import { apiFetch } from '../utils/apiFetch';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  ExternalLink,
  Info,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Lightbulb,
  Trash2,
  X,
} from 'lucide-react';
import {
  AttendanceDoc,
  ClassAttendanceRecord,
  CounselingService,
  Counselor,
  ProgramEvaluation,
  ProtaBidang,
  ProtaDinamisData,
  ProtaLayananItem,
  ProtaNeedAssessmentResult,
  ProtaNeedInstrument,
  ProtaNextYearCarryOverItem,
  Student,
  ViolationRecord,
} from '../types';
import {
  PROTA_BIDANG_META,
  PROTA_BIDANG_OPTIONS,
  PROTA_INSTRUMENT_OPTIONS,
  PROTA_JENIS_LAYANAN_OPTIONS,
  PROTA_MONTHS,
  PROTA_PLATFORM_PRESETS,
  buildProtaTargetKelasPresets,
  buildEmptyProtaDinamisData,
  buildFallbackProtaServices,
  buildProtaDinamisDocId,
  createEmptyBidangItem,
  createEmptyNeedAssessment,
  formatRencanaBulan,
  formatShortRealisasiDate,
  getAssessmentValidNeedsCountByBidang,
  matchProtaItemWithServices,
  normalizeNeedAssessment,
} from '../utils/protaHelpers';
import { buildSchoolClassGroups, useSchoolCustomClasses } from '../utils/schoolClasses';
import { showToast } from '../utils/toast';
import { getTahunAjaranFromDate } from '../utils/evaluationHelpers';
import {
  fetchAllSchoolStudentsSnapshot,
  fetchSchoolAttendances,
  mergeAttendancesToClassRecords,
  resolveAttendanceTargetSchoolId,
  toAttendanceCode,
} from '../utils/attendanceSync';
import { getCloudCollectionData } from '../utils/firestoreSync';
import { resolveImmutableCounselorSchoolId } from '../utils/accessControl';

interface ProtaViewProps {
  evaluations: ProgramEvaluation[];
  services: CounselingService[];
  violations?: ViolationRecord[];
  students?: Student[];
  activeCounselor: Counselor | null;
  onSaveEvaluation: (ev: ProgramEvaluation) => void;
  onNavigateToTab: (tab: string) => void;
  onBack: () => void;
}

const TAHUN_AJARAN_OPTIONS = ['2025/2026', '2026/2027', '2027/2028'];

const BIDANG_STYLE: Record<ProtaBidang, { bg: string; text: string; border: string }> = {
  Pribadi: { bg: 'bg-[#FFF5D6]', text: 'text-[#8C5C00]', border: 'border-[#E6B800]' },
  Sosial: { bg: 'bg-[#FFEAF4]', text: 'text-[#9B1554]', border: 'border-[#FF3B9A]' },
  Belajar: { bg: 'bg-[#EEF3FF]', text: 'text-[#1843A8]', border: 'border-[#2D6BFF]' },
  Karir: { bg: 'bg-[#E7FBF0]', text: 'text-[#006B41]', border: 'border-[#00C875]' },
};

const createEmptyManualService = (): ProtaLayananItem => ({
  id: `prota-srv-manual-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
  judul: '',
  bidang: 'Pribadi',
  jenisLayanan: 'Bimbingan Klasikal',
  kelasSasaran: 'Semua Kelas',
  dasarNeedAsesmen: 'Tambahan Manual Guru BK',
  rencanaBulan: ['September'],
  createdByAi: false,
});

const ProtaView: React.FC<ProtaViewProps> = ({
  evaluations,
  services,
  violations = [],
  students = [],
  activeCounselor,
  onSaveEvaluation,
  onNavigateToTab,
  onBack,
}) => {
  const schoolId = resolveAttendanceTargetSchoolId(
    activeCounselor ? resolveImmutableCounselorSchoolId(activeCounselor) : undefined
  );
  const schoolName = String(activeCounselor?.schoolName || 'SMP Negeri 2 Susukan');
  const npsn = String(activeCounselor?.schoolNpsn || '20320262');
  const { customClasses: schoolCustomClasses } = useSchoolCustomClasses(schoolId);
  const targetKelasPresets = useMemo(
    () => buildProtaTargetKelasPresets(buildSchoolClassGroups(students, schoolCustomClasses).allLabels),
    [students, schoolCustomClasses]
  );

  const [cloudAttendanceDocs, setCloudAttendanceDocs] = useState<AttendanceDoc[]>([]);
  const [cloudStudentsCount, setCloudStudentsCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    fetchSchoolAttendances(schoolId)
      .then((docs) => {
        if (active) setCloudAttendanceDocs(docs);
      })
      .catch(() => {});
    fetchAllSchoolStudentsSnapshot(schoolId)
      .then((res) => {
        if (active) setCloudStudentsCount(res.totalStudents);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [schoolId]);

  const attendanceViolationRecap = useMemo(() => {
    const legacyAtt = getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', schoolId);
    const mergedRecords = mergeAttendancesToClassRecords(cloudAttendanceDocs, legacyAtt, students);
    const uniqueDates = new Set<string>();
    const alpaStudents = new Set<string>();
    const terlambatStudents = new Set<string>();
    const sakitIzinStudents = new Set<string>();
    let alpaCount = 0;
    let terlambatCount = 0;
    let sakitCount = 0;
    let izinCount = 0;

    mergedRecords.forEach((rec) => {
      if (rec?.date) uniqueDates.add(String(rec.date).slice(0, 10));
      (rec.records || []).forEach((r) => {
        const code = toAttendanceCode(r.status);
        const stKey = String(r.studentId || r.studentName || '').trim();
        if (code === 'A') {
          alpaCount += 1;
          if (stKey) alpaStudents.add(stKey);
        } else if (code === 'T') {
          terlambatCount += 1;
          if (stKey) terlambatStudents.add(stKey);
        } else if (code === 'S') {
          sakitCount += 1;
          if (stKey) sakitIzinStudents.add(stKey);
        } else if (code === 'I') {
          izinCount += 1;
          if (stKey) sakitIzinStudents.add(stKey);
        }
      });
    });

    const activeViolations = (violations || []).filter((v) => v && (v as any).isDeleted !== true);
    const violationStudentSet = new Set<string>();
    const catCount = new Map<string, number>();
    activeViolations.forEach((v) => {
      const sKey = String(v.studentId || v.studentName || '').trim();
      if (sKey) violationStudentSet.add(sKey);
      const cat = String(v.category || 'Kedisiplinan').trim();
      catCount.set(cat, (catCount.get(cat) || 0) + 1);
    });
    const topCategoryEntry = Array.from(catCount.entries()).sort((a, b) => b[1] - a[1])[0];

    const totalStudents = Math.max(students.length, cloudStudentsCount, 1);
    const toPct = (num: number) => Math.min(100, Math.max(1, Math.round((num / totalStudents) * 100)));

    const alpaPct = alpaStudents.size > 0 ? toPct(alpaStudents.size) : 0;
    const terlambatPct = terlambatStudents.size > 0 ? toPct(terlambatStudents.size) : 0;
    const sakitIzinPct = sakitIzinStudents.size > 0 ? toPct(sakitIzinStudents.size) : 0;
    const violationPct = violationStudentSet.size > 0 ? toPct(violationStudentSet.size) : 0;

    return {
      totalStudents: Math.max(students.length, cloudStudentsCount),
      recordedDays: uniqueDates.size,
      alpaCount,
      terlambatCount,
      sakitCount,
      izinCount,
      alpaStudentCount: alpaStudents.size,
      terlambatStudentCount: terlambatStudents.size,
      violationsCount: activeViolations.length,
      violationStudentCount: violationStudentSet.size,
      topViolationCategory: topCategoryEntry?.[0] || 'Kedisiplinan',
      alpaPct,
      terlambatPct,
      sakitIzinPct,
      violationPct,
    };
  }, [cloudAttendanceDocs, schoolId, students, cloudStudentsCount, violations]);

  const defaultTa = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const derived = getTahunAjaranFromDate(today);
    return derived || '2026/2027';
  }, []);

  const [selectedTa, setSelectedTa] = useState<string>(defaultTa);

  const taOptions = useMemo(() => {
    const set = new Set<string>([...TAHUN_AJARAN_OPTIONS, defaultTa, selectedTa]);
    evaluations.forEach((ev) => {
      if (ev?.evaluationScope === 'prota-dinamis' && ev.tahunAjaran) {
        set.add(ev.tahunAjaran);
      }
    });
    return Array.from(set).sort();
  }, [evaluations, defaultTa, selectedTa]);

  const currentDocId = useMemo(
    () => buildProtaDinamisDocId(schoolId, selectedTa),
    [schoolId, selectedTa]
  );

  const savedDoc = useMemo(() => {
    return (
      evaluations.find(
        (ev) =>
          !ev.isDeleted &&
          ev.evaluationScope === 'prota-dinamis' &&
          (ev.id === currentDocId ||
            (ev.tahunAjaran === selectedTa &&
              String(ev.schoolId || schoolId) === schoolId))
      ) || null
    );
  }, [evaluations, currentDocId, selectedTa, schoolId]);

  const [draft, setDraft] = useState<ProtaDinamisData>(() => {
    if (savedDoc?.protaDinamis) {
      return {
        ...savedDoc.protaDinamis,
        needAssessments: Array.isArray(savedDoc.protaDinamis.needAssessments)
          ? savedDoc.protaDinamis.needAssessments.map(normalizeNeedAssessment)
          : [],
      };
    }
    return buildEmptyProtaDinamisData(selectedTa);
  });

  useEffect(() => {
    if (savedDoc?.protaDinamis) {
      setDraft({
        tahunAjaran: savedDoc.protaDinamis.tahunAjaran || selectedTa,
        selectedInstruments: Array.isArray(savedDoc.protaDinamis.selectedInstruments)
          ? savedDoc.protaDinamis.selectedInstruments
          : [],
        needAssessments: Array.isArray(savedDoc.protaDinamis.needAssessments)
          ? savedDoc.protaDinamis.needAssessments.map(normalizeNeedAssessment)
          : [],
        layananItems: Array.isArray(savedDoc.protaDinamis.layananItems)
          ? savedDoc.protaDinamis.layananItems
          : [],
        carryOverInputs: Array.isArray(savedDoc.protaDinamis.carryOverInputs)
          ? savedDoc.protaDinamis.carryOverInputs
          : [],
        updatedAt: savedDoc.protaDinamis.updatedAt,
      });
    } else {
      setDraft(buildEmptyProtaDinamisData(selectedTa));
    }
  }, [savedDoc, selectedTa]);

  // Accordion open state keyed by `${assessmentId}:${bidang}` (default all 4 open so fields are obvious)
  const [closedAccordions, setClosedAccordions] = useState<Record<string, boolean>>({});
  const isAccordionOpen = (assessmentId: string, bidang: ProtaBidang) =>
    !closedAccordions[`${assessmentId}:${bidang}`];
  const toggleAccordion = (assessmentId: string, bidang: ProtaBidang) => {
    const key = `${assessmentId}:${bidang}`;
    setClosedAccordions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const [activeTab, setActiveTab] = useState<'pengingat' | 'need-asesmen'>(() =>
    (savedDoc?.protaDinamis?.layananItems || []).length > 0 ? 'pengingat' : 'need-asesmen'
  );

  useEffect(() => {
    // Only auto-switch on TA change when empty vs filled
    if (!savedDoc?.protaDinamis?.layananItems?.length && activeTab === 'pengingat' && !draft.layananItems.length) {
      setActiveTab('need-asesmen');
    }
  }, [selectedTa]); // eslint-disable-line react-hooks/exhaustive-deps

  const [statusFilter, setStatusFilter] = useState<'semua' | 'belum' | 'sudah'>('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);

  // Need Asesmen generation state
  const [isGenerating, setIsGenerating] = useState(false);
  const [previewItems, setPreviewItems] = useState<ProtaLayananItem[] | null>(null);
  const [previewSource, setPreviewSource] = useState<'gemini' | 'fallback' | null>(null);
  const [showPreviewModal, setShowPreviewModal] = useState(false);

  // Single item edit/add modal (for main Pengingat list or Preview list)
  const [editingItem, setEditingItem] = useState<ProtaLayananItem | null>(null);
  const [editingTarget, setEditingTarget] = useState<'main' | 'preview'>('main');
  const [isNewItem, setIsNewItem] = useState(false);

  // Confirm delete modal (Neo-Swiss, zero window.confirm)
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const persistDraft = (nextData: ProtaDinamisData, toastMessage?: string) => {
    const nowIso = new Date().toISOString();
    const cleaned: ProtaDinamisData = {
      ...nextData,
      tahunAjaran: selectedTa,
      updatedAt: nowIso,
    };
    setDraft(cleaned);

    const deliveredCount = cleaned.layananItems.filter(
      (item) => matchProtaItemWithServices(item, services).count > 0
    ).length;

    const doc: ProgramEvaluation = {
      ...(savedDoc || ({} as ProgramEvaluation)),
      id: currentDocId,
      serviceId: currentDocId,
      bidang: 'Dukungan Sistem',
      namaProgram: `Prota Dinamis TA ${selectedTa}`,
      kelas: 'Semua Kelas',
      target: cleaned.layananItems.length,
      realisasi: deliveredCount,
      kondisiAwal: `${cleaned.needAssessments.length} hasil Need Asesmen eksternal`,
      kondisiSetelah: `${deliveredCount} dari ${cleaned.layananItems.length} layanan sudah diberikan`,
      hasil: `${cleaned.layananItems.length} rencana layanan dari ${cleaned.needAssessments.length} hasil Need Asesmen`,
      kendala: '-',
      tindakLanjut: 'Gunakan daftar layanan sebagai pengingat pelaksanaan yang fleksibel.',
      tanggalTindakLanjut: '',
      statusTindakLanjut: 'Sedang Berjalan',
      nilai: 0,
      feedbackSiswaNilai: 0,
      feedbackSiswaKomentar: '-',
      feedbackWaliNama: '-',
      feedbackWaliKomentar: '-',
      buktiFoto: [],
      tanggal: nowIso.slice(0, 10),
      createdBy: activeCounselor?.name || 'Guru BK',
      guruBk: activeCounselor?.name || 'Guru BK',
      evaluationScope: 'prota-dinamis',
      tahunAjaran: selectedTa,
      schoolId,
      schoolName,
      counselorId: activeCounselor?.uid || activeCounselor?.id || '',
      protaDinamis: cleaned,
      createdAt: savedDoc?.createdAt || nowIso,
      updatedAt: nowIso,
      isDeleted: false,
    };

    onSaveEvaluation(doc);
    if (toastMessage) {
      showToast(toastMessage, 'success');
    }
  };

  // Auto-match every planned service against real CounselingService entries
  const enrichedItems = useMemo(() => {
    return draft.layananItems.map((item) => ({
      item,
      match: matchProtaItemWithServices(item, services),
    }));
  }, [draft.layananItems, services]);

  const summary = useMemo(() => {
    const total = enrichedItems.length;
    const delivered = enrichedItems.filter((e) => e.match.count > 0).length;
    const pending = total - delivered;
    return { total, delivered, pending };
  }, [enrichedItems]);

  const filteredEnrichedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedItems.filter(({ item, match }) => {
      if (statusFilter === 'belum' && match.count > 0) return false;
      if (statusFilter === 'sudah' && match.count === 0) return false;
      if (q) {
        const hay = `${item.judul} ${item.bidang} ${item.jenisLayanan} ${item.kelasSasaran} ${item.dasarNeedAsesmen} ${formatRencanaBulan(item.rencanaBulan)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedItems, statusFilter, searchQuery]);

  // Toggle Need Asesmen instrument chip
  const handleToggleInstrument = (instrument: ProtaNeedInstrument) => {
    const isSelected = draft.selectedInstruments.includes(instrument);
    if (isSelected) {
      const existing = draft.needAssessments.find((a) => a.instrument === instrument);
      const hasContent = Boolean(
        existing &&
          (existing.respondentCount > 0 ||
            existing.resultLink?.trim() ||
            PROTA_BIDANG_META.some((meta) =>
              (existing[meta.key] || []).some((n) => n.kebutuhan.trim().length > 0)
            ))
      );

      const performRemove = () => {
        setDraft((prev) => ({
          ...prev,
          selectedInstruments: prev.selectedInstruments.filter((i) => i !== instrument),
          needAssessments: prev.needAssessments.filter((a) => a.instrument !== instrument),
        }));
      };

      if (hasContent) {
        setConfirmState({
          title: `Hapus ${instrument}?`,
          message: `Hasil input untuk instrumen ${instrument} sudah terisi. Hapus dari daftar tahun ini?`,
          confirmLabel: 'Hapus Instrumen',
          onConfirm: () => {
            performRemove();
            setConfirmState(null);
          },
        });
      } else {
        performRemove();
      }
    } else {
      setDraft((prev) => {
        const hasCard = prev.needAssessments.some((a) => a.instrument === instrument);
        return {
          ...prev,
          selectedInstruments: [...prev.selectedInstruments, instrument],
          needAssessments: hasCard
            ? prev.needAssessments
            : [...prev.needAssessments, createEmptyNeedAssessment(instrument)],
        };
      });
    }
  };

  const updateAssessment = (id: string, patch: Partial<ProtaNeedAssessmentResult>) => {
    setDraft((prev) => ({
      ...prev,
      needAssessments: prev.needAssessments.map((na) =>
        na.id === id ? { ...na, ...patch, updatedAt: new Date().toISOString() } : na
      ),
    }));
  };

  type BidangArrayKey = 'kebutuhanPribadi' | 'kebutuhanSosial' | 'kebutuhanBelajar' | 'kebutuhanKarir';

  const updateBidangNeed = (
    assessmentId: string,
    key: BidangArrayKey,
    index: number,
    patch: { kebutuhan?: string; persentase?: number }
  ) => {
    setDraft((prev) => ({
      ...prev,
      needAssessments: prev.needAssessments.map((na) => {
        if (na.id !== assessmentId) return na;
        const norm = normalizeNeedAssessment(na);
        const list = [...(norm[key] || [])];
        if (!list[index]) return norm;
        list[index] = { ...list[index], ...patch };
        return {
          ...norm,
          [key]: list,
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
  };

  const addBidangNeedRow = (assessmentId: string, key: BidangArrayKey) => {
    setDraft((prev) => ({
      ...prev,
      needAssessments: prev.needAssessments.map((na) => {
        if (na.id !== assessmentId) return na;
        const norm = normalizeNeedAssessment(na);
        const list = norm[key] || [];
        if (list.length >= 5) return norm;
        return {
          ...norm,
          [key]: [...list, createEmptyBidangItem(key)],
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
  };

  const removeBidangNeedRow = (assessmentId: string, key: BidangArrayKey, index: number) => {
    setDraft((prev) => ({
      ...prev,
      needAssessments: prev.needAssessments.map((na) => {
        if (na.id !== assessmentId) return na;
        const norm = normalizeNeedAssessment(na);
        const list = norm[key] || [];
        if (list.length <= 1) {
          return { ...norm, [key]: [createEmptyBidangItem(key)] };
        }
        return {
          ...norm,
          [key]: list.filter((_, idx) => idx !== index),
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
  };

  const handleSaveNeedAssessments = () => {
    persistDraft(draft, 'Hasil Need Asesmen per bidang berhasil disimpan.');
  };

  const executeGenerateServices = async () => {
    const normalizedAssessments = draft.needAssessments.map(normalizeNeedAssessment);
    // Save current Need Asesmen inputs first
    persistDraft({ ...draft, needAssessments: normalizedAssessments });
    setIsGenerating(true);

    try {
      const resp = await apiFetch('/api/gemini/prota-generate-services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tahunAjaran: selectedTa,
          schoolName,
          assessments: normalizedAssessments,
        }),
      });
      const json = await resp.json().catch(() => null);
      if (resp.ok && json?.success && Array.isArray(json.items) && json.items.length > 0) {
        setPreviewItems(json.items);
        setPreviewSource(json.source === 'gemini' ? 'gemini' : 'fallback');
        setShowPreviewModal(true);
      } else {
        const fallback = buildFallbackProtaServices(normalizedAssessments);
        setPreviewItems(fallback);
        setPreviewSource('fallback');
        setShowPreviewModal(true);
      }
    } catch {
      const fallback = buildFallbackProtaServices(normalizedAssessments);
      setPreviewItems(fallback);
      setPreviewSource('fallback');
      setShowPreviewModal(true);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateServices = () => {
    const normalizedAssessments = draft.needAssessments.map(normalizeNeedAssessment);
    const countsByBidang = getAssessmentValidNeedsCountByBidang(normalizedAssessments);
    const totalValid = Object.values(countsByBidang).reduce((a, b) => a + b, 0);

    // Count rows that have label filled but invalid 0%
    let zeroPctCount = 0;
    normalizedAssessments.forEach((na) => {
      PROTA_BIDANG_META.forEach((meta) => {
        (na[meta.key] || []).forEach((item) => {
          if (item.kebutuhan.trim().length > 0 && !(item.persentase >= 1 && item.persentase <= 100)) {
            zeroPctCount += 1;
          }
        });
      });
    });

    if (totalValid === 0) {
      showToast(
        zeroPctCount > 0
          ? 'Persentase kebutuhan wajib diisi angka 1–100% (tidak boleh 0%).'
          : 'Isi minimal 1 kebutuhan dengan persentase 1–100% pada salah satu bidang.',
        'error'
      );
      return;
    }

    const emptyBidangs = PROTA_BIDANG_OPTIONS.filter((b) => countsByBidang[b] === 0);
    if (emptyBidangs.length > 0 || zeroPctCount > 0) {
      const missingText =
        emptyBidangs.length > 0
          ? `Bidang ${emptyBidangs.join(emptyBidangs.length === 2 ? ' dan ' : ', ')} belum diisi, layanan dari bidang itu tidak akan di-generate.`
          : '';
      const zeroText =
        zeroPctCount > 0
          ? ` Terdapat ${zeroPctCount} kebutuhan dengan persentase 0% yang akan dilewati.`
          : '';
      setConfirmState({
        title: 'Lanjutkan Generate Layanan?',
        message: `${missingText}${zeroText} Lanjutkan?`.trim(),
        confirmLabel: 'Lanjutkan',
        onConfirm: () => {
          setConfirmState(null);
          void executeGenerateServices();
        },
      });
      return;
    }

    void executeGenerateServices();
  };

  const handleCommitPreview = (mode: 'merge' | 'replace') => {
    if (!previewItems || previewItems.length === 0) {
      showToast('Daftar hasil generate masih kosong.', 'error');
      return;
    }
    const nextLayanan =
      mode === 'replace' ? previewItems : [...draft.layananItems, ...previewItems];
    persistDraft(
      { ...draft, layananItems: nextLayanan },
      `${previewItems.length} layanan disimpan ke Pengingat Prota.`
    );
    setShowPreviewModal(false);
    setPreviewItems(null);
    setActiveTab('pengingat');
  };

  const openAddManualModal = (target: 'main' | 'preview') => {
    setEditingTarget(target);
    setIsNewItem(true);
    setEditingItem(createEmptyManualService());
  };

  const openEditModal = (item: ProtaLayananItem, target: 'main' | 'preview') => {
    setEditingTarget(target);
    setIsNewItem(false);
    setEditingItem({
      ...item,
      rencanaBulan: [...(item.rencanaBulan || [])],
    });
  };

  const handleSaveEditingItem = () => {
    if (!editingItem) return;
    const judul = editingItem.judul.trim();
    if (!judul) {
      showToast('Judul layanan wajib diisi.', 'error');
      return;
    }
    const cleanedItem: ProtaLayananItem = {
      ...editingItem,
      judul,
      kelasSasaran: editingItem.kelasSasaran.trim() || 'Semua Kelas',
      dasarNeedAsesmen: editingItem.dasarNeedAsesmen.trim() || 'Manual Guru BK',
      rencanaBulan:
        editingItem.rencanaBulan.length > 0 ? editingItem.rencanaBulan : ['September'],
    };

    if (editingTarget === 'preview') {
      setPreviewItems((prev) => {
        const list = prev || [];
        if (isNewItem) return [...list, cleanedItem];
        return list.map((it) => (it.id === cleanedItem.id ? cleanedItem : it));
      });
    } else {
      const nextList = isNewItem
        ? [...draft.layananItems, cleanedItem]
        : draft.layananItems.map((it) => (it.id === cleanedItem.id ? cleanedItem : it));
      persistDraft(
        { ...draft, layananItems: nextList },
        isNewItem ? 'Layanan manual ditambahkan.' : 'Perubahan layanan disimpan.'
      );
    }

    setEditingItem(null);
  };

  const handleDeleteMainItem = (item: ProtaLayananItem) => {
    setConfirmState({
      title: 'Hapus Layanan Prota?',
      message: `"${item.judul}" akan dihapus dari pengingat Prota TA ${selectedTa}. Data layanan riil yang sudah dicatat tidak ikut terhapus.`,
      confirmLabel: 'Hapus',
      onConfirm: () => {
        persistDraft(
          {
            ...draft,
            layananItems: draft.layananItems.filter((it) => it.id !== item.id),
          },
          'Layanan dihapus dari pengingat Prota.'
        );
        setConfirmState(null);
      },
    });
  };

  const toggleEditingMonth = (month: string) => {
    if (!editingItem) return;
    const exists = editingItem.rencanaBulan.includes(month);
    setEditingItem({
      ...editingItem,
      rencanaBulan: exists
        ? editingItem.rencanaBulan.filter((m) => m !== month)
        : [...editingItem.rencanaBulan, month],
    });
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Header Bar */}
      <div className="bg-[#FFFFFF] border-2 border-[#141418] rounded-2xl p-4 shadow-[3px_3px_0_#141418]">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="w-9 h-9 shrink-0 rounded-xl bg-[#FFFDF7] border-2 border-[#141418] flex items-center justify-center shadow-[2px_2px_0_#141418] active:translate-y-0.5 active:shadow-none transition-all"
              aria-label="Kembali ke Menu Lainnya"
            >
              <ArrowLeft className="w-4 h-4 text-[#141418]" strokeWidth={2.5} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-lg bg-[#EEF3FF] text-[#1843A8] border border-[#2D6BFF]">
                  ELING BK
                </span>
                <span className="text-[10px] font-bold text-[#5C5C66] truncate">
                  NPSN {npsn}
                </span>
              </div>
              <h1 className="text-base font-extrabold text-[#141418] leading-tight mt-0.5">
                Program Tahunan (Prota)
              </h1>
              <p className="text-[11px] font-medium text-[#5C5C66] truncate">
                {schoolName} • Pengingat layanan fleksibel
              </p>
            </div>
          </div>

          <select
            value={selectedTa}
            onChange={(e) => setSelectedTa(e.target.value)}
            className="shrink-0 text-[11px] font-extrabold bg-[#FFF5D6] text-[#141418] border-2 border-[#141418] rounded-xl px-2 py-1.5 shadow-[2px_2px_0_#141418] focus:outline-none"
            aria-label="Pilih Tahun Ajaran"
          >
            {taOptions.map((ta) => (
              <option key={ta} value={ta}>
                TA {ta}
              </option>
            ))}
          </select>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-3 gap-2 mt-3.5">
          <div className="bg-[#FFF5D6] border-2 border-[#141418] rounded-xl p-2 text-center">
            <div className="text-lg font-extrabold text-[#141418] leading-none">
              {summary.pending}
            </div>
            <div className="text-[10px] font-bold text-[#6E5200] mt-1">
              Belum Diberikan
            </div>
          </div>
          <div className="bg-[#E7FBF0] border-2 border-[#141418] rounded-xl p-2 text-center">
            <div className="text-lg font-extrabold text-[#005B36] leading-none">
              {summary.delivered}
            </div>
            <div className="text-[10px] font-bold text-[#005B36] mt-1">
              Sudah Diberikan
            </div>
          </div>
          <div className="bg-[#F4F4F8] border-2 border-[#141418] rounded-xl p-2 text-center">
            <div className="text-lg font-extrabold text-[#141418] leading-none">
              {summary.total}
            </div>
            <div className="text-[10px] font-bold text-[#5C5C66] mt-1">
              Total Rencana
            </div>
          </div>
        </div>
      </div>

      {/* Segmented Tabs */}
      <div className="grid grid-cols-2 gap-1.5 bg-[#ECEAE2] p-1.5 rounded-2xl border-2 border-[#141418]">
        <button
          type="button"
          onClick={() => setActiveTab('pengingat')}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-extrabold transition-all ${
            activeTab === 'pengingat'
              ? 'bg-[#141418] text-[#FFFFFF] shadow-[2px_2px_0_#00C875]'
              : 'text-[#3F3F48] hover:bg-[#FFFFFF]/70'
          }`}
        >
          <Clock className="w-3.5 h-3.5" strokeWidth={2.5} />
          Pengingat ({summary.total})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('need-asesmen')}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-extrabold transition-all ${
            activeTab === 'need-asesmen'
              ? 'bg-[#141418] text-[#FFFFFF] shadow-[2px_2px_0_#FFC224]'
              : 'text-[#3F3F48] hover:bg-[#FFFFFF]/70'
          }`}
        >
          <ClipboardList className="w-3.5 h-3.5" strokeWidth={2.5} />
          Need Asesmen ({draft.needAssessments.length})
        </button>
      </div>

      {/* TAB 1: PENGINGAT LAYANAN */}
      {activeTab === 'pengingat' && (
        <div className="space-y-3">
          {/* Principle Note */}
          <div className="bg-[#EEF3FF] border-2 border-[#2D6BFF] rounded-2xl p-3 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-[#1843A8] shrink-0 mt-0.5" strokeWidth={2.4} />
            <p className="text-[11px] font-semibold text-[#1843A8] leading-snug">
              <strong>Rencana bulan</strong> hanya untuk laporan administrasi. Guru bebas
              melaksanakan layanan kapan saja sesuai kondisi lapangan — status otomatis
              berubah saat Layanan BK dicatat, tanpa peringatan terlambat.
            </p>
          </div>

          {/* Search & Add */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#5C5C66] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari layanan, bidang, kelas..."
                className="w-full pl-8 pr-3 py-2 text-xs font-semibold bg-[#FFFFFF] border-2 border-[#141418] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
              />
            </div>
            <button
              type="button"
              onClick={() => openAddManualModal('main')}
              className="shrink-0 flex items-center gap-1 px-3 py-2 rounded-xl bg-[#00C875] text-[#141418] text-xs font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418] active:translate-y-0.5 active:shadow-none transition-all"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.8} />
              Manual
            </button>
          </div>

          {/* Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                { id: 'semua', label: `Semua (${summary.total})` },
                { id: 'belum', label: `Belum (${summary.pending})` },
                { id: 'sudah', label: `Sudah (${summary.delivered})` },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setStatusFilter(chip.id)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold border-2 border-[#141418] transition-all ${
                  statusFilter === chip.id
                    ? 'bg-[#FFC224] text-[#141418] shadow-[2px_2px_0_#141418]'
                    : 'bg-[#FFFFFF] text-[#3F3F48]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Service Cards */}
          {filteredEnrichedItems.length === 0 ? (
            <div className="bg-[#FFFFFF] border-2 border-dashed border-[#141418] rounded-2xl p-6 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FFF5D6] border-2 border-[#141418] flex items-center justify-center">
                <Calendar className="w-6 h-6 text-[#141418]" strokeWidth={2.2} />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#141418]">
                  {draft.layananItems.length === 0
                    ? 'Belum ada daftar layanan Prota'
                    : 'Tidak ada layanan sesuai filter'}
                </h3>
                <p className="text-xs font-medium text-[#5C5C66] mt-1">
                  {draft.layananItems.length === 0
                    ? 'Input hasil Need Asesmen eksternal untuk generate otomatis, atau tambahkan layanan secara manual.'
                    : 'Coba ubah filter status atau kata kunci pencarian.'}
                </p>
              </div>
              {draft.layananItems.length === 0 && (
                <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('need-asesmen')}
                    className="w-full px-4 py-2.5 rounded-xl bg-[#FFC224] text-[#141418] text-xs font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418]"
                  >
                    Isi Hasil Need Asesmen
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddManualModal('main')}
                    className="w-full px-4 py-2.5 rounded-xl bg-[#FFFFFF] text-[#141418] text-xs font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418]"
                  >
                    + Tambah Layanan Manual
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredEnrichedItems.map(({ item, match }) => {
                const isDone = match.count > 0;
                const bStyle = BIDANG_STYLE[item.bidang] || BIDANG_STYLE.Pribadi;
                const isExpanded = expandedItemId === item.id;

                return (
                  <div
                    key={item.id}
                    className="bg-[#FFFFFF] border-2 border-[#141418] rounded-2xl p-3.5 shadow-[3px_3px_0_#141418] space-y-2.5"
                  >
                    {/* Top Row: Bidang + Auto Status */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-lg border ${bStyle.bg} ${bStyle.text} ${bStyle.border}`}
                      >
                        {item.bidang}
                      </span>

                      {isDone ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2.5 py-0.5 rounded-lg bg-[#E7FBF0] text-[#005B36] border border-[#00C875]">
                          <CheckCircle2 className="w-3 h-3" strokeWidth={2.6} />
                          Sudah Diberikan {match.count}x
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2.5 py-0.5 rounded-lg bg-[#FFF5D6] text-[#6E5200] border border-[#E6B800]">
                          <Clock className="w-3 h-3" strokeWidth={2.6} />
                          Belum Diberikan
                        </span>
                      )}
                    </div>

                    {/* Title */}
                    <div>
                      <h3 className="text-sm font-extrabold text-[#141418] leading-snug">
                        {item.judul}
                      </h3>
                      <p className="text-[11px] font-semibold text-[#5C5C66] mt-0.5">
                        {item.jenisLayanan} • {item.kelasSasaran}
                      </p>
                    </div>

                    {/* Metadata Grid */}
                    <div className="bg-[#FFFDF7] border border-[#D8D4C8] rounded-xl p-2.5 space-y-1.5 text-[11px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-[#5C5C66] shrink-0">
                          Dasar Asesmen:
                        </span>
                        <span className="font-extrabold text-[#141418] text-right">
                          {item.dasarNeedAsesmen}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-[#5C5C66] shrink-0">
                          Rencana Bulan:
                        </span>
                        <span className="font-extrabold text-[#1843A8] text-right">
                          {formatRencanaBulan(item.rencanaBulan)}
                        </span>
                      </div>
                      {isDone && match.lastDate && (
                        <div className="flex items-start justify-between gap-2 pt-1 border-t border-[#ECEAE2]">
                          <span className="font-semibold text-[#005B36] shrink-0">
                            Realisasi Terakhir:
                          </span>
                          <span className="font-extrabold text-[#005B36] text-right">
                            {formatShortRealisasiDate(match.lastDate)}
                          </span>
                        </div>
                      )}
                      {isDone && match.shiftedFromPlan && match.lastMonthLabel && (
                        <div className="text-[10px] font-semibold text-[#3F3F48] bg-[#EEF3FF] border border-[#C7D8FF] rounded-lg px-2 py-1">
                          Realisasi: {match.lastMonthLabel} (Rencana:{' '}
                          {formatRencanaBulan(item.rencanaBulan)}) — tetap sah & terlaksana
                        </div>
                      )}
                    </div>

                    {/* Matched Real Services Toggle */}
                    {isDone && match.matchedServices.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedItemId(isExpanded ? null : item.id)
                          }
                          className="text-[11px] font-extrabold text-[#1843A8] underline underline-offset-2"
                        >
                          {isExpanded
                            ? 'Sembunyikan catatan realisasi'
                            : `Lihat ${match.matchedServices.length} catatan layanan terkait`}
                        </button>
                        {isExpanded && (
                          <div className="mt-2 space-y-1.5">
                            {match.matchedServices.map((ms) => (
                              <div
                                key={ms.id}
                                className="flex items-center justify-between gap-2 text-[11px] bg-[#F4FBF7] border border-[#BCE8D1] rounded-lg px-2.5 py-1.5"
                              >
                                <span className="font-bold text-[#141418] truncate">
                                  {ms.title}
                                </span>
                                <span className="text-[10px] font-bold text-[#005B36] shrink-0">
                                  {formatShortRealisasiDate(ms.date)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onNavigateToTab('tambah-layanan')}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#00C875] text-[#141418] text-[11px] font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418] active:translate-y-0.5 active:shadow-none transition-all"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={2.8} />
                        Catat Layanan
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(item, 'main')}
                        className="w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-[#FFFDF7] text-[#141418] border-2 border-[#141418] shadow-[2px_2px_0_#141418] active:translate-y-0.5 active:shadow-none transition-all"
                        aria-label="Edit Layanan Prota"
                      >
                        <Pencil className="w-3.5 h-3.5" strokeWidth={2.4} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMainItem(item)}
                        className="w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-[#FFEAEA] text-[#B42318] border-2 border-[#141418] shadow-[2px_2px_0_#141418] active:translate-y-0.5 active:shadow-none transition-all"
                        aria-label="Hapus Layanan Prota"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={2.4} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: NEED ASESMEN (HASIL DARI PLATFORM LAIN) */}
      {activeTab === 'need-asesmen' && (
        <div className="space-y-4">
          {/* Draf Masukan Evaluasi Tahun Sebelumnya (Opsional) */}
          {(draft.carryOverInputs || []).filter((c) => !c.dismissed && !c.addedToList).length > 0 && (
            <div className="bg-[#EEF3FF] border-2 border-[#141418] rounded-2xl p-3.5 shadow-[3px_3px_0_#141418] space-y-2.5">
              <div>
                <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-lg bg-[#2D6BFF] text-[#FFFFFF]">
                  Pertimbangan Tahun Sebelumnya
                </span>
                <h2 className="text-xs font-extrabold text-[#141418] mt-1">
                  Draf Masukan dari Evaluasi Program ({(draft.carryOverInputs || []).filter((c) => !c.dismissed && !c.addedToList).length})
                </h2>
                <p className="text-[11px] font-medium text-[#1843A8]">
                  Bersifat opsional — guru bebas memasukkan ke daftar layanan tahun ini atau mengabaikannya.
                </p>
              </div>
              <div className="space-y-2">
                {(draft.carryOverInputs || [])
                  .filter((c) => !c.dismissed && !c.addedToList)
                  .map((co: ProtaNextYearCarryOverItem) => (
                    <div
                      key={co.id}
                      className="bg-[#FFFFFF] border-2 border-[#141418] rounded-xl p-2.5 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-[#141418] leading-snug">
                            {co.judul}
                          </div>
                          <div className="text-[10px] font-semibold text-[#5C5C66]">
                            {co.bidang} • {co.kelasSasaran} • {co.dasarNeedAsesmen}
                          </div>
                        </div>
                        <span className="shrink-0 text-[9px] font-extrabold px-1.5 py-0.5 rounded-md bg-[#FFF5D6] text-[#6E5200] border border-[#E6B800]">
                          {co.statusSumber === 'kurang-efektif' ? 'Perlu Teknik Baru' : 'Belum Terlaksana'}
                        </span>
                      </div>
                      <p className="text-[10px] font-medium text-[#3F3F48]">
                        {co.recommendation}
                        {co.reason ? ` (${co.reason}${co.note ? `: ${co.note}` : ''})` : ''}
                      </p>
                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            const newItem: ProtaLayananItem = {
                              id: `prota-srv-carry-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                              judul: co.judul,
                              bidang: co.bidang,
                              jenisLayanan: co.jenisLayanan,
                              kelasSasaran: co.kelasSasaran,
                              dasarNeedAsesmen: `${co.dasarNeedAsesmen} (Masukan TA ${co.sourceTahunAjaran})`,
                              rencanaBulan: ['September'],
                              sourceNeedLabel: co.judul,
                              sourcePercentage: co.sourcePercentage,
                              createdByAi: false,
                            };
                            persistDraft(
                              {
                                ...draft,
                                layananItems: [...draft.layananItems, newItem],
                                carryOverInputs: (draft.carryOverInputs || []).map((x) =>
                                  x.id === co.id ? { ...x, addedToList: true } : x
                                ),
                              },
                              `"${co.judul}" ditambahkan ke Pengingat Prota.`
                            );
                          }}
                          className="flex-1 py-1.5 px-2 rounded-lg bg-[#00C875] text-[#141418] text-[10px] font-extrabold border border-[#141418]"
                        >
                          + Masukkan ke Prota
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            persistDraft(
                              {
                                ...draft,
                                carryOverInputs: (draft.carryOverInputs || []).map((x) =>
                                  x.id === co.id ? { ...x, dismissed: true } : x
                                ),
                              },
                              'Draf masukan diabaikan.'
                            )
                          }
                          className="py-1.5 px-2.5 rounded-lg bg-[#F4F4F8] text-[#3F3F48] text-[10px] font-bold border border-[#141418]"
                        >
                          Abaikan
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* External Assessment Clarification Notice */}
          <div className="bg-[#FFF5D6] border-2 border-[#141418] rounded-2xl p-3.5 shadow-[3px_3px_0_#141418] flex items-start gap-2.5">
            <Info className="w-4 h-4 text-[#141418] shrink-0 mt-0.5" strokeWidth={2.5} />
            <div className="text-[11px] font-semibold text-[#141418] leading-snug">
              <strong>Asesmen awal dikerjakan di platform lain</strong> (Google Form,
              Quizizz, dll.), bukan di ELING BK. Tidak ada form angket siswa di sini —
              cukup masukkan <strong>hasil rekapnya</strong> saja untuk diubah menjadi
              daftar pengingat layanan.
            </div>
          </div>

          {/* Instrument Multi-Select */}
          <div className="bg-[#FFFFFF] border-2 border-[#141418] rounded-2xl p-3.5 shadow-[3px_3px_0_#141418] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#141418]">
                1. Pilih Need Asesmen Tahun Ini
              </h2>
              <span className="text-[10px] font-extrabold text-[#5C5C66]">
                {draft.selectedInstruments.length} dipilih
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {PROTA_INSTRUMENT_OPTIONS.map((opt) => {
                const selected = draft.selectedInstruments.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleToggleInstrument(opt.id)}
                    className={`text-left p-2.5 rounded-xl border-2 border-[#141418] transition-all ${
                      selected
                        ? 'bg-[#00C875] text-[#141418] shadow-[2px_2px_0_#141418]'
                        : 'bg-[#FFFDF7] text-[#141418] hover:bg-[#F4F4F8]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-extrabold leading-tight">
                        {opt.label}
                      </span>
                      {selected && (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2.8} />
                      )}
                    </div>
                    <p
                      className={`text-[10px] font-medium mt-0.5 leading-snug ${
                        selected ? 'text-[#083B25]' : 'text-[#5C5C66]'
                      }`}
                    >
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Assessment Result Forms */}
          {draft.needAssessments.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#141418] px-1">
                2. Input Hasil Need Asesmen (Platform Asal)
              </h2>

              {draft.needAssessments.map((na) => (
                <div
                  key={na.id}
                  className="bg-[#FFFFFF] border-2 border-[#141418] rounded-2xl p-3.5 shadow-[3px_3px_0_#141418] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#ECEAE2]">
                    <span className="text-xs font-extrabold px-2.5 py-1 rounded-lg bg-[#141418] text-[#FFFFFF]">
                      {na.instrument}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleInstrument(na.instrument)}
                      className="text-[11px] font-bold text-[#B42318] flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus
                    </button>
                  </div>

                  {/* Nama Asesmen */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-extrabold uppercase text-[#3F3F48]">
                      Nama Asesmen
                    </label>
                    <input
                      type="text"
                      value={na.name}
                      onChange={(e) => updateAssessment(na.id, { name: e.target.value })}
                      placeholder="Contoh: AKPD Kelas 9 Semester Ganjil"
                      className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFDF7] border-2 border-[#141418] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
                    />
                  </div>

                  {/* Platform Asal */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-extrabold uppercase text-[#3F3F48]">
                      Platform Asal
                    </label>
                    <input
                      type="text"
                      value={na.platform}
                      onChange={(e) =>
                        updateAssessment(na.id, { platform: e.target.value })
                      }
                      placeholder="Contoh: Google Form"
                      className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFDF7] border-2 border-[#141418] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
                    />
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {PROTA_PLATFORM_PRESETS.slice(0, 5).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => updateAssessment(na.id, { platform: preset })}
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                            na.platform === preset
                              ? 'bg-[#141418] text-[#FFFFFF] border-[#141418]'
                              : 'bg-[#F4F4F8] text-[#3F3F48] border-[#D0D0D8]'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Kelas Sasaran & Jumlah Responden */}
                  <div className="grid grid-cols-5 gap-2">
                    <div className="col-span-3 space-y-1">
                      <label className="text-[10px] font-extrabold uppercase text-[#3F3F48]">
                        Kelas Sasaran
                      </label>
                      <input
                        type="text"
                        value={na.targetClasses}
                        onChange={(e) =>
                          updateAssessment(na.id, { targetClasses: e.target.value })
                        }
                        placeholder="Contoh: Semua Kelas / Kelas 7"
                        className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFDF7] border-2 border-[#141418] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <label className="text-[10px] font-extrabold uppercase text-[#3F3F48]">
                        Responden
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={na.respondentCount || ''}
                        onChange={(e) =>
                          updateAssessment(na.id, {
                            respondentCount: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        placeholder="0"
                        className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFDF7] border-2 border-[#141418] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1 -mt-1.5">
                    {targetKelasPresets.slice(0, 4).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateAssessment(na.id, { targetClasses: preset })}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                          na.targetClasses === preset
                            ? 'bg-[#2D6BFF] text-[#FFFFFF] border-[#141418]'
                            : 'bg-[#EEF3FF] text-[#1843A8] border-[#C7D8FF]'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  {/* Data Pendukung Otomatis Khusus Instrumen Data Absensi & Pelanggaran */}
                  {na.instrument === 'Data Absensi & Pelanggaran' && (
                    <div className="bg-[#E7FBF0] border-2 border-[#141418] rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#141418] text-[#00C875]">
                          Rekap ELING BK Tersedia
                        </span>
                        <span className="text-[10px] font-bold text-[#05603A]">
                          {attendanceViolationRecap.recordedDays} hari absensi &bull; {attendanceViolationRecap.violationsCount} catatan disiplin
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-center">
                        <div className="bg-[#FFFFFF] border border-[#141418] rounded-lg p-1.5">
                          <div className="text-xs font-extrabold text-[#B42318]">
                            {attendanceViolationRecap.alpaCount}
                          </div>
                          <div className="text-[9px] font-bold text-[#52525B]">Alpa (A)</div>
                        </div>
                        <div className="bg-[#FFFFFF] border border-[#141418] rounded-lg p-1.5">
                          <div className="text-xs font-extrabold text-[#9A5B00]">
                            {attendanceViolationRecap.terlambatCount}
                          </div>
                          <div className="text-[9px] font-bold text-[#52525B]">Terlambat</div>
                        </div>
                        <div className="bg-[#FFFFFF] border border-[#141418] rounded-lg p-1.5">
                          <div className="text-xs font-extrabold text-[#141418]">
                            {attendanceViolationRecap.violationsCount}
                          </div>
                          <div className="text-[9px] font-bold text-[#52525B]">Pelanggaran</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const r = attendanceViolationRecap;
                          if (r.recordedDays === 0 && r.violationsCount === 0) {
                            showToast('Belum ada data absensi atau catatan pelanggaran tersimpan untuk direkap.', 'info');
                            return;
                          }
                          const pribadiRows = [];
                          if (r.alpaPct > 0) {
                            pribadiRows.push({
                              ...createEmptyBidangItem('pribadi'),
                              kebutuhan: `Ketidakhadiran Tanpa Keterangan / Alpa (${r.alpaStudentCount} siswa)`,
                              persentase: r.alpaPct,
                            });
                          }
                          if (r.terlambatPct > 0) {
                            pribadiRows.push({
                              ...createEmptyBidangItem('pribadi'),
                              kebutuhan: `Keterlambatan Masuk Sekolah (${r.terlambatStudentCount} siswa)`,
                              persentase: r.terlambatPct,
                            });
                          }
                          if (r.violationPct > 0) {
                            pribadiRows.push({
                              ...createEmptyBidangItem('pribadi'),
                              kebutuhan: `Pembinaan ${r.topViolationCategory} (${r.violationStudentCount} siswa)`,
                              persentase: r.violationPct,
                            });
                          }
                          const belajarRows = [];
                          if (r.alpaPct > 0 || r.sakitIzinPct > 0) {
                            belajarRows.push({
                              ...createEmptyBidangItem('belajar'),
                              kebutuhan: 'Pendampingan Keteraturan Belajar Siswa Sering Absen',
                              persentase: Math.max(r.alpaPct, r.sakitIzinPct, 1),
                            });
                          }
                          updateAssessment(na.id, {
                            platform: 'Rekap Internal ELING BK',
                            targetClasses: 'Semua Kelas',
                            respondentCount: r.totalStudents > 0 ? r.totalStudents : na.respondentCount,
                            ...(pribadiRows.length > 0 ? { kebutuhanPribadi: pribadiRows.slice(0, 5) } : {}),
                            ...(belajarRows.length > 0 ? { kebutuhanBelajar: belajarRows.slice(0, 5) } : {}),
                          });
                          showToast('Rekap absensi & kedisiplinan berhasil dimasukkan ke form Need Asesmen.', 'success');
                        }}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-[#00C875] text-[#141418] text-[11px] font-extrabold border border-[#141418] shadow-[1.5px_1.5px_0_#141418] active:translate-y-0.5 active:shadow-none transition-all cursor-pointer"
                      >
                        Gunakan Data Rekap Absensi & Pelanggaran ke Form
                      </button>
                    </div>
                  )}

                  {/* Legacy Data Preservation Notice (if migrated from old single-bidang record) */}
                  {na.isLegacySingleBidang && (
                    <div className="bg-[#FFF5D6] border border-[#E6B800] rounded-xl px-3 py-2 text-[11px] font-semibold text-[#6E5200]">
                      <strong>Data lama dipertahankan:</strong> kebutuhan lama pada bidang{' '}
                      <strong>{na.dominantBidang || 'Pribadi'}</strong> tetap ada. Silakan lengkapi 3 bidang lainnya.
                    </div>
                  )}

                  {/* 4 SEKSI BIDANG (ACCORDION): PRIBADI, SOSIAL, BELAJAR, KARIR */}
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[10px] font-extrabold uppercase tracking-wide text-[#141418]">
                        Hasil Kebutuhan per Bidang (4 Bidang)
                      </label>
                      <span className="text-[10px] font-bold text-[#5C5C66]">
                        Persentase wajib 1–100%
                      </span>
                    </div>

                    {PROTA_BIDANG_META.map((meta) => {
                      const bStyle = BIDANG_STYLE[meta.bidang];
                      const rows = na[meta.key] || [createEmptyBidangItem(meta.key)];
                      const validCount = rows.filter(
                        (r) => r.kebutuhan.trim().length > 0 && r.persentase >= 1 && r.persentase <= 100
                      ).length;
                      const invalidZeroCount = rows.filter(
                        (r) => r.kebutuhan.trim().length > 0 && !(r.persentase >= 1 && r.persentase <= 100)
                      ).length;
                      const open = isAccordionOpen(na.id, meta.bidang);

                      return (
                        <div
                          key={meta.key}
                          className={`rounded-2xl border-2 overflow-hidden ${bStyle.border}`}
                        >
                          {/* Accordion Header */}
                          <button
                            type="button"
                            onClick={() => toggleAccordion(na.id, meta.bidang)}
                            className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left ${bStyle.bg}`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-wrap">
                              <span className={`text-[11px] font-extrabold tracking-wide ${bStyle.text}`}>
                                {meta.label}
                              </span>
                              {validCount > 0 ? (
                                <span className="text-[10px] font-extrabold text-[#006B41] bg-[#FFFFFF]/85 border border-[#00C875] px-1.5 py-0.5 rounded-md">
                                  ✓ {validCount} kebutuhan
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold text-[#5C5C66] bg-[#FFFFFF]/75 border border-[#D0D0D8] px-1.5 py-0.5 rounded-md">
                                  • Belum diisi
                                </span>
                              )}
                              {invalidZeroCount > 0 && (
                                <span className="text-[10px] font-extrabold text-[#B42318] bg-[#FFEAEA] border border-[#F04438] px-1.5 py-0.5 rounded-md">
                                  % 0 tidak valid
                                </span>
                              )}
                            </div>
                            {open ? (
                              <ChevronUp className={`w-4 h-4 shrink-0 ${bStyle.text}`} strokeWidth={2.6} />
                            ) : (
                              <ChevronDown className={`w-4 h-4 shrink-0 ${bStyle.text}`} strokeWidth={2.6} />
                            )}
                          </button>

                          {/* Accordion Body */}
                          {open && (
                            <div className="p-2.5 bg-[#FFFFFF] space-y-2">
                              <p className="text-[10px] font-medium text-[#5C5C66]">
                                {meta.exampleHint}
                              </p>
                              {rows.map((item, idx) => {
                                const hasLabel = item.kebutuhan.trim().length > 0;
                                const isZeroPct = hasLabel && !(item.persentase >= 1 && item.persentase <= 100);
                                return (
                                  <div key={item.id || `${meta.key}-${idx}`} className="space-y-1">
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="text"
                                        value={item.kebutuhan}
                                        onChange={(e) =>
                                          updateBidangNeed(na.id, meta.key, idx, {
                                            kebutuhan: e.target.value,
                                          })
                                        }
                                        placeholder={idx === 0 ? meta.placeholder : `Kebutuhan #${idx + 1}`}
                                        className="flex-1 min-w-0 px-2.5 py-2 text-xs font-semibold bg-[#FFFDF7] border-2 border-[#141418] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
                                      />
                                      <div className="relative w-16 shrink-0">
                                        <input
                                          type="number"
                                          min={1}
                                          max={100}
                                          value={item.persentase > 0 ? item.persentase : ''}
                                          onChange={(e) => {
                                            const rawVal = e.target.value;
                                            const num = rawVal === '' ? 0 : Math.max(0, Math.min(100, Math.round(Number(rawVal) || 0)));
                                            updateBidangNeed(na.id, meta.key, idx, { persentase: num });
                                          }}
                                          placeholder="%"
                                          className={`w-full pl-2 pr-5 py-2 text-xs font-extrabold rounded-xl text-right focus:outline-none focus:ring-2 ${
                                            isZeroPct
                                              ? 'bg-[#FFEAEA] border-2 border-[#F04438] text-[#B42318] focus:ring-[#F04438]'
                                              : 'bg-[#FFFDF7] border-2 border-[#141418] text-[#141418] focus:ring-[#2D6BFF]'
                                          }`}
                                        />
                                        <span
                                          className={`text-[10px] font-extrabold absolute right-2 top-1/2 -translate-y-1/2 ${
                                            isZeroPct ? 'text-[#B42318]' : 'text-[#5C5C66]'
                                          }`}
                                        >
                                          %
                                        </span>
                                      </div>
                                      {rows.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={() => removeBidangNeedRow(na.id, meta.key, idx)}
                                          className="w-7 h-7 shrink-0 rounded-lg bg-[#FFEAEA] text-[#B42318] border border-[#141418] flex items-center justify-center"
                                          aria-label={`Hapus kebutuhan ${meta.bidang}`}
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                    {isZeroPct && (
                                      <p className="text-[10px] font-bold text-[#B42318] px-1">
                                        Persentase wajib diisi 1–100% agar kebutuhan ini ikut di-generate.
                                      </p>
                                    )}
                                  </div>
                                );
                              })}

                              {rows.length < 5 && (
                                <button
                                  type="button"
                                  onClick={() => addBidangNeedRow(na.id, meta.key)}
                                  className="w-full py-1.5 rounded-xl border border-dashed border-[#141418] bg-[#FFFDF7] text-[11px] font-extrabold text-[#141418] flex items-center justify-center gap-1"
                                >
                                  <Plus className="w-3 h-3" strokeWidth={2.8} />
                                  Tambah Kebutuhan ({rows.length}/5)
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Link / File Hasil Opsional */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-extrabold uppercase text-[#3F3F48] flex items-center gap-1">
                      <Link2 className="w-3 h-3" />
                      Link / File Hasil (Opsional)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="url"
                        value={na.resultLink || ''}
                        onChange={(e) =>
                          updateAssessment(na.id, { resultLink: e.target.value })
                        }
                        placeholder="https://drive.google.com/... atau spreadsheet"
                        className="flex-1 min-w-0 px-3 py-2 text-xs font-medium bg-[#FFFDF7] border-2 border-[#141418] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
                      />
                      {na.resultLink?.trim() && (
                        <a
                          href={na.resultLink.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-9 h-9 shrink-0 rounded-xl bg-[#EEF3FF] border-2 border-[#141418] flex items-center justify-center text-[#1843A8]"
                          aria-label="Buka tautan hasil"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ))}

              {/* Save & Generate Actions */}
              <div className="sticky bottom-20 z-10 bg-[#FFFDF7]/95 backdrop-blur-xs border-2 border-[#141418] rounded-2xl p-3 shadow-[3px_3px_0_#141418] flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleGenerateServices}
                  disabled={isGenerating}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#2D6BFF] text-[#FFFFFF] text-xs font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418] active:translate-y-0.5 active:shadow-none transition-all disabled:opacity-70"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Menyusun Daftar Layanan...
                    </>
                  ) : (
                    <>
                      <Lightbulb className="w-4 h-4" strokeWidth={2.5} />
                      Generate Daftar Layanan (AI)
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleSaveNeedAssessments}
                  className="w-full py-2 px-4 rounded-xl bg-[#FFFFFF] text-[#141418] text-xs font-extrabold border-2 border-[#141418]"
                >
                  Simpan Hasil Need Asesmen
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL: PREVIEW HASIL GENERATE AI (EDITABLE BEFORE SAVING) */}
      {showPreviewModal && previewItems && (
        <div className="fixed inset-0 z-50 bg-[#141418]/60 flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="w-full max-w-[400px] max-h-[88vh] bg-[#FFFDF7] border-2 border-[#141418] rounded-2xl shadow-[4px_4px_0_#141418] flex flex-col overflow-hidden">
            <div className="p-3.5 bg-[#FFFFFF] border-b-2 border-[#141418] flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-[#141418]">
                  Review Daftar Layanan Prota
                </h3>
                <p className="text-[11px] font-medium text-[#5C5C66]">
                  {previewSource === 'gemini'
                    ? 'Disusun oleh AI dari hasil Need Asesmen.'
                    : 'Disusun otomatis dari hasil Need Asesmen.'}{' '}
                  Edit, hapus, atau tambah manual sebelum disimpan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="w-8 h-8 shrink-0 rounded-xl bg-[#F4F4F8] border-2 border-[#141418] flex items-center justify-center"
              >
                <X className="w-4 h-4 text-[#141418]" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3.5">
              {PROTA_BIDANG_OPTIONS.map((bidang) => {
                const groupItems = previewItems.filter((it) => it.bidang === bidang);
                if (groupItems.length === 0) return null;
                const bStyle = BIDANG_STYLE[bidang] || BIDANG_STYLE.Pribadi;
                return (
                  <div key={bidang} className="space-y-2">
                    <div className={`px-2.5 py-1.5 rounded-xl border-2 flex items-center justify-between ${bStyle.bg} ${bStyle.border}`}>
                      <span className={`text-[11px] font-extrabold ${bStyle.text}`}>
                        Layanan {bidang}
                      </span>
                      <span className={`text-[10px] font-extrabold ${bStyle.text}`}>
                        {groupItems.length} layanan
                      </span>
                    </div>
                    {groupItems.map((it) => (
                      <div
                        key={it.id}
                        className="bg-[#FFFFFF] border-2 border-[#141418] rounded-xl p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${bStyle.bg} ${bStyle.text} ${bStyle.border}`}
                          >
                            {it.bidang}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(it, 'preview')}
                              className="w-7 h-7 rounded-lg bg-[#FFFDF7] border border-[#141418] flex items-center justify-center"
                              aria-label="Edit item preview"
                            >
                              <Pencil className="w-3 h-3 text-[#141418]" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewItems((prev) =>
                                  (prev || []).filter((p) => p.id !== it.id)
                                )
                              }
                              className="w-7 h-7 rounded-lg bg-[#FFEAEA] border border-[#141418] flex items-center justify-center text-[#B42318]"
                              aria-label="Hapus item preview"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <div className="text-xs font-extrabold text-[#141418] leading-snug">
                          {it.judul}
                        </div>
                        <div className="text-[10px] font-semibold text-[#5C5C66]">
                          {it.jenisLayanan} • {it.kelasSasaran}
                        </div>
                        <div className="flex items-start justify-between gap-2 text-[10px] pt-1 border-t border-[#ECEAE2]">
                          <span className="font-bold text-[#3F3F48]">
                            Dasar: {it.dasarNeedAsesmen}
                          </span>
                          <span className="font-extrabold text-[#1843A8] shrink-0">
                            {formatRencanaBulan(it.rencanaBulan)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => openAddManualModal('preview')}
                className="w-full py-2.5 rounded-xl bg-[#FFFDF7] border-2 border-dashed border-[#141418] text-xs font-extrabold text-[#141418] flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2.8} />
                Tambah Layanan Manual
              </button>
            </div>

            <div className="p-3 bg-[#FFFFFF] border-t-2 border-[#141418] space-y-2">
              {draft.layananItems.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleCommitPreview('merge')}
                    className="py-2.5 px-2 rounded-xl bg-[#00C875] text-[#141418] text-[11px] font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418]"
                  >
                    Tambahkan ({previewItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCommitPreview('replace')}
                    className="py-2.5 px-2 rounded-xl bg-[#FFC224] text-[#141418] text-[11px] font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418]"
                  >
                    Ganti Semua
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleCommitPreview('replace')}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#00C875] text-[#141418] text-xs font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418]"
                >
                  Simpan ke Pengingat Prota ({previewItems.length})
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: TAMBAH / EDIT LAYANAN PROTA (BULAN SAJA, TANPA TANGGAL) */}
      {editingItem && (
        <div className="fixed inset-0 z-[60] bg-[#141418]/65 flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div className="w-full max-w-[400px] max-h-[88vh] bg-[#FFFDF7] border-2 border-[#141418] rounded-2xl shadow-[4px_4px_0_#141418] flex flex-col overflow-hidden">
            <div className="p-3.5 bg-[#FFFFFF] border-b-2 border-[#141418] flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#141418]">
                {isNewItem ? 'Tambah Layanan Prota' : 'Edit Layanan Prota'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="w-8 h-8 rounded-xl bg-[#F4F4F8] border-2 border-[#141418] flex items-center justify-center"
              >
                <X className="w-4 h-4 text-[#141418]" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold uppercase text-[#3F3F48]">
                  Judul Layanan
                </label>
                <input
                  type="text"
                  value={editingItem.judul}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, judul: e.target.value })
                  }
                  placeholder="Contoh: Manajemen Kecemasan Ujian"
                  className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFFFF] border-2 border-[#141418] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold uppercase text-[#3F3F48]">
                  Bidang
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {PROTA_BIDANG_OPTIONS.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setEditingItem({ ...editingItem, bidang: b })}
                      className={`py-1.5 rounded-xl text-[11px] font-extrabold border-2 border-[#141418] ${
                        editingItem.bidang === b
                          ? 'bg-[#FFC224] text-[#141418]'
                          : 'bg-[#FFFFFF] text-[#3F3F48]'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold uppercase text-[#3F3F48]">
                  Jenis Layanan
                </label>
                <select
                  value={editingItem.jenisLayanan}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, jenisLayanan: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFFFF] border-2 border-[#141418] rounded-xl focus:outline-none"
                >
                  {PROTA_JENIS_LAYANAN_OPTIONS.map((j) => (
                    <option key={j} value={j}>
                      {j}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold uppercase text-[#3F3F48]">
                  Kelas Sasaran
                </label>
                <input
                  type="text"
                  value={editingItem.kelasSasaran}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, kelasSasaran: e.target.value })
                  }
                  placeholder="Contoh: Semua Kelas / Kelas 9"
                  className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFFFF] border-2 border-[#141418] rounded-xl focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold uppercase text-[#3F3F48]">
                  Dasar Need Asesmen
                </label>
                <input
                  type="text"
                  value={editingItem.dasarNeedAsesmen}
                  onChange={(e) =>
                    setEditingItem({
                      ...editingItem,
                      dasarNeedAsesmen: e.target.value,
                    })
                  }
                  placeholder="Contoh: AKPD 68%"
                  className="w-full px-3 py-2 text-xs font-semibold bg-[#FFFFFF] border-2 border-[#141418] rounded-xl focus:outline-none"
                />
              </div>

              {/* Rencana Bulan ONLY (NO type="date") */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[10px] font-extrabold uppercase text-[#3F3F48]">
                    Rencana Bulan (Bulan Saja)
                  </label>
                  <span className="text-[10px] font-extrabold text-[#1843A8]">
                    {formatRencanaBulan(editingItem.rencanaBulan)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {PROTA_MONTHS.map((m) => {
                    const checked = editingItem.rencanaBulan.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleEditingMonth(m)}
                        className={`py-1.5 px-2 rounded-xl text-[11px] font-extrabold border-2 border-[#141418] transition-all ${
                          checked
                            ? 'bg-[#2D6BFF] text-[#FFFFFF] shadow-[1.5px_1.5px_0_#141418]'
                            : 'bg-[#FFFFFF] text-[#3F3F48]'
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] font-medium text-[#5C5C66]">
                  Rencana bulan bersifat fleksibel dan tidak mengunci jadwal pelaksanaan.
                </p>
              </div>
            </div>

            <div className="p-3 bg-[#FFFFFF] border-t-2 border-[#141418] grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="py-2.5 rounded-xl bg-[#F4F4F8] text-[#141418] text-xs font-extrabold border-2 border-[#141418]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveEditingItem}
                className="py-2.5 rounded-xl bg-[#00C875] text-[#141418] text-xs font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418]"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: KONFIRMASI NEO-SWISS */}
      {confirmState && (
        <div className="fixed inset-0 z-[70] bg-[#141418]/65 flex items-center justify-center p-4">
          <div className="w-full max-w-[360px] bg-[#FFFDF7] border-2 border-[#141418] rounded-2xl p-4 shadow-[4px_4px_0_#141418] space-y-3">
            <h3 className="text-sm font-extrabold text-[#141418]">
              {confirmState.title}
            </h3>
            <p className="text-xs font-medium text-[#3F3F48] leading-relaxed">
              {confirmState.message}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmState(null)}
                className="py-2 rounded-xl bg-[#FFFFFF] text-[#141418] text-xs font-extrabold border-2 border-[#141418]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmState.onConfirm}
                className="py-2 rounded-xl bg-[#FF4D4F] text-[#FFFFFF] text-xs font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418]"
              >
                {confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProtaView;
