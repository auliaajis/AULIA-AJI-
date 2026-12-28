import React, { useState, useMemo } from 'react';
import { Student, StudentAchievement, Counselor, ViolationRecord } from '../types';
import {
  Award,
  Search,
  PlusCircle,
  CheckCircle,
  Trash2,
  Edit3,
  UserCheck,
  Lightbulb,
  Filter,
  X,
  FileText,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';
import {
  APPRECIATION_TEMPLATES,
  SHORT_CATEGORY_LABEL,
  calculateNetViolationPoints,
  getCreditLevelBadgeClass,
  getCreditLevelLabel,
} from '../data/appreciationTemplates';
import { getSchoolConfig } from '../utils/schoolConfig';
import { formatCardDateTime } from '../utils/dateFormatter';
import { showToast } from '../utils/toast';
import { isValidDeleteId } from '../utils/safeDelete';

interface CatatApresiasiFormProps {
  students: Student[];
  achievements: StudentAchievement[];
  violations?: ViolationRecord[];
  activeCounselor: Counselor;
  preSelectedStudentId?: string;
  onSaveAchievement: (achievement: Omit<StudentAchievement, 'id'>) => void;
  onDeleteAchievement?: (id: string) => void;
  onUpdateAchievement?: (achievement: StudentAchievement) => void;
  onUpdateStudent?: (student: Student) => void;
  onDeleteStudent?: (id: string) => void;
  onCancel: () => void;
}

export default function CatatApresiasiForm({
  students,
  achievements,
  violations = [],
  activeCounselor,
  preSelectedStudentId,
  onSaveAchievement,
  onDeleteAchievement,
  onUpdateAchievement,
  onUpdateStudent,
  onDeleteStudent,
  onCancel,
}: CatatApresiasiFormProps) {
  // Navigation Tabs: 'input' | 'arsip'
  const [activeTab, setActiveTab] = useState<'input' | 'arsip'>('input');

  // Search & Filters in Archive Tab
  const [archiveSearch, setArchiveSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  // Student Edit Modal
  const [selectedStudentForEdit, setSelectedStudentForEdit] = useState<Student | null>(null);
  const [editStudentName, setEditStudentName] = useState('');
  const [editStudentClass, setEditStudentClass] = useState('');
  const [editStudentNis, setEditStudentNis] = useState('');
  const [confirmDeleteStudent, setConfirmDeleteStudent] = useState<Student | null>(null);
  const [pendingDeleteAchievement, setPendingDeleteAchievement] = useState<StudentAchievement | null>(null);

  // Selected Students for New Appreciation
  const [studentQuery, setStudentQuery] = useState('');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedStudents, setSelectedStudents] = useState<Student[]>(() => {
    if (preSelectedStudentId) {
      const found = students.find((s) => s.id === preSelectedStudentId);
      return found ? [found] : [];
    }
    return [];
  });

  // Category & Option Selection
  const [selectedCategory, setSelectedCategory] = useState<string>('Sosial');
  const [selectedOptionId, setSelectedOptionId] = useState<string>('');
  const [customAchievementName, setCustomAchievementName] = useState<string>('');
  const [pointsAdded, setPointsAdded] = useState<number>(10);

  // Date, Time & Context
  const [incidentDate, setIncidentDate] = useState<string>(() => {
    const today = new Date();
    const tzOffset = today.getTimezoneOffset() * 60000;
    return new Date(today.getTime() - tzOffset).toISOString().slice(0, 10);
  });
  const [incidentTime, setIncidentTime] = useState<string>(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });
  const [location, setLocation] = useState<string>('Lingkungan Sekolah');
  const [notes, setNotes] = useState<string>('');

  // Modal State for Editing Achievement in Archive
  const [editingAchievement, setEditingAchievement] = useState<StudentAchievement | null>(null);

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    (students || []).forEach((s) => {
      const cls = String(s?.class || '').trim();
      if (cls) set.add(cls);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  }, [students]);

  // Helper to get accurate violation/achievement/net points per student
  const getStudentPointsSummary = useMemo(() => {
    const vSumById = new Map<string, number>();
    (violations || []).forEach((v) => {
      if (!v || (v as any).isDeleted === true) return;
      const key = String(v.studentId || '').trim();
      if (!key) return;
      vSumById.set(key, (vSumById.get(key) || 0) + (Number(v.pointsAdded) || 0));
    });
    const aSumById = new Map<string, number>();
    (achievements || []).forEach((a) => {
      if (!a || (a as any).isDeleted === true) return;
      const key = String(a.studentId || '').trim();
      if (!key) return;
      aSumById.set(key, (aSumById.get(key) || 0) + (Number(a.pointsReward) || 0));
    });
    return (st: Student) => {
      const rawViolation = Math.max(Number(st.violationPoints) || 0, vSumById.get(st.id) || 0);
      const rawAchievement = Math.max(Number(st.achievementPoints) || 0, aSumById.get(st.id) || 0);
      return calculateNetViolationPoints(rawViolation, rawAchievement);
    };
  }, [violations, achievements]);

  // Student search filtered results (works with class filter or search query)
  const searchResults = useMemo(() => {
    if (!Array.isArray(students)) return [];
    const q = studentQuery.toLowerCase().trim();
    if (!q && selectedClassFilter === 'ALL') return [];
    return students
      .filter((s) => {
        if (!s) return false;
        if (selectedStudents.some((selected) => selected.id === s.id)) return false;
        const matchesClass =
          selectedClassFilter === 'ALL' || String(s.class || '').trim() === selectedClassFilter;
        if (!matchesClass) return false;
        if (!q) return true;
        return (
          String(s.name || '').toLowerCase().includes(q) ||
          String(s.nisn || s.nis || '').toLowerCase().includes(q) ||
          String(s.nis || '').toLowerCase().includes(q) ||
          String(s.class || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'id'))
      .slice(0, selectedClassFilter !== 'ALL' && !q ? 45 : 10);
  }, [students, studentQuery, selectedClassFilter, selectedStudents]);

  // Current options list based on category
  const currentCategoryObj = useMemo(() => {
    return APPRECIATION_TEMPLATES.find((cat) => cat.id === selectedCategory || cat.name === selectedCategory);
  }, [selectedCategory]);

  const currentOptions = useMemo(() => {
    return currentCategoryObj?.options || [];
  }, [currentCategoryObj]);

  // Handle Option selection
  const handleSelectOption = (optionId: string) => {
    setSelectedOptionId(optionId);
    if (!optionId || optionId === 'custom') {
      setCustomAchievementName('');
      setPointsAdded(10);
    } else {
      const opt = currentOptions.find((o) => o.id === optionId);
      if (opt) {
        setCustomAchievementName(opt.label);
        setPointsAdded(opt.points);
      }
    }
  };

  // Add Student to Selection
  const handleAddStudentToSelection = (student: Student) => {
    setSelectedStudents((prev) => [...prev, student]);
    setStudentQuery('');
    if (selectedClassFilter === 'ALL') {
      setShowDropdown(false);
    }
  };

  // Remove Student from Selection
  const handleRemoveStudentFromSelection = (studentId: string) => {
    setSelectedStudents((prev) => prev.filter((s) => s.id !== studentId));
  };

  // Submit Handler
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStudents.length === 0) {
      showToast('Pilih minimal satu siswa penerima apresiasi!', 'warning');
      return;
    }

    const achievementTitle = customAchievementName.trim();
    if (!achievementTitle) {
      showToast('Tuliskan atau pilih nama/deskripsi bentuk apresiasi!', 'warning');
      return;
    }

    selectedStudents.forEach((student) => {
      onSaveAchievement({
        studentId: student.id,
        studentName: student.name,
        studentClass: student.class,
        achievementName: achievementTitle,
        category: currentCategoryObj?.name || selectedCategory,
        pointsReward: Number(pointsAdded) || 10,
        date: incidentDate,
        time: incidentTime,
        recordedBy: activeCounselor.name,
        notes: notes.trim() || `Diapresiasi di ${location}`,
        extraNotes: `Diapresiasi pada ${incidentDate} oleh ${activeCounselor.name}`,
      });
    });

    const deductionSummaries = selectedStudents
      .map((st) => {
        const { netPoints } = getStudentPointsSummary(st);
        if (netPoints > 0) {
          const after = Math.max(0, netPoints - (Number(pointsAdded) || 0));
          return `${st.name} (${netPoints}→${after})`;
        }
        return null;
      })
      .filter(Boolean);

    showToast(
      deductionSummaries.length > 0
        ? `Kredit +${pointsAdded} disimpan! Memotong pelanggaran: ${deductionSummaries.slice(0, 2).join(', ')}.`
        : `Berhasil mencatat kredit apresiasi (+${pointsAdded}) untuk ${selectedStudents.length} siswa!`,
      'success'
    );

    // Reset form
    setSelectedStudents([]);
    setSelectedOptionId('');
    setCustomAchievementName('');
    setNotes('');
    setActiveTab('arsip');
  };

  // Filtered Archive List
  const filteredAchievements = useMemo(() => {
    if (!Array.isArray(achievements)) return [];
    const q = archiveSearch.toLowerCase().trim();
    return achievements.filter((ach) => {
      if (!ach) return false;
      const matchesSearch =
        !q ||
        String(ach.studentName || '').toLowerCase().includes(q) ||
        String(ach.studentClass || '').toLowerCase().includes(q) ||
        String(ach.achievementName || '').toLowerCase().includes(q) ||
        String(ach.category || '').toLowerCase().includes(q);

      const matchesCategory =
        categoryFilter === 'ALL' ||
        String(ach.category || '').toLowerCase() === categoryFilter.toLowerCase();

      return matchesSearch && matchesCategory;
    });
  }, [achievements, archiveSearch, categoryFilter]);

  // Statistics for Archive
  const stats = useMemo(() => {
    const totalCount = achievements.length;
    const totalPoints = achievements.reduce((sum, a) => sum + (a.pointsReward || 0), 0);
    const uniqueStudents = new Set(achievements.map((a) => a.studentId)).size;
    return { totalCount, totalPoints, uniqueStudents };
  }, [achievements]);

  // Update Achievement Handler
  const handleSaveEditModal = () => {
    if (!editingAchievement) return;
    if (onUpdateAchievement) {
      onUpdateAchievement(editingAchievement);
      showToast('Data apresiasi siswa berhasil diperbarui!', 'success');
    }
    setEditingAchievement(null);
  };

  return (
    <div className="space-y-3 pb-10">
      {/* Header Card — Tactile Neo-Swiss 412px */}
      <div className="neo-card p-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap mb-1">
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] bg-[#ECEAE2] border border-[#141418] font-mono text-[9.5px] font-bold text-[#141418] cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Beranda</span>
              </button>
              <span className="font-mono text-[9px] font-bold uppercase text-[#05603A] bg-[#E7FBF0] border border-[#141418] px-2 py-0.5 rounded-[7px]">
                {getSchoolConfig().schoolName}
              </span>
            </div>
            <h2 className="font-display text-[17px] font-extrabold text-[#141418] leading-tight">
              Apresiasi &amp; Kredit Positif
            </h2>
            <p className="text-[11px] font-semibold text-[#52525B] mt-0.5">
              Otomatis memotong bobot pelanggaran siswa (min. 0)
            </p>
          </div>
          <div className="w-10 h-10 rounded-[12px] bg-[#00C875] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
            <Award className="w-5 h-5 text-[#141418]" />
          </div>
        </div>

        {/* 2-Tab Switcher */}
        <div className="grid grid-cols-2 gap-1.5 bg-[#ECEAE2] p-1 rounded-[12px] border-[1.6px] border-[#141418]">
          <button
            type="button"
            onClick={() => setActiveTab('input')}
            className={`py-2 px-2 rounded-[9px] text-[11.5px] font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'input'
                ? 'bg-[#FFC224] text-[#141418] border-[1.5px] border-[#141418] shadow-[2px_2px_0px_#141418]'
                : 'text-[#52525B] border border-transparent'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Input Baru</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('arsip')}
            className={`py-2 px-2 rounded-[9px] text-[11.5px] font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'arsip'
                ? 'bg-[#FFC224] text-[#141418] border-[1.5px] border-[#141418] shadow-[2px_2px_0px_#141418]'
                : 'text-[#52525B] border border-transparent'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Arsip ({achievements.length})</span>
          </button>
        </div>
      </div>

      {activeTab === 'input' ? (
        <form onSubmit={handleSubmit} className="space-y-3">
          {/* Step 1: Pilih Siswa */}
          <div className="neo-card p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#141418]">
                1. Pilih Siswa Penerima
              </span>
              <span className="font-mono text-[9.5px] font-bold text-[#05603A] bg-[#E7FBF0] border border-[#141418] px-2 py-0.5 rounded-full">
                {selectedStudents.length} dipilih
              </span>
            </div>

            {/* Quick Class Filter */}
            <select
              value={selectedClassFilter}
              onChange={(e) => {
                setSelectedClassFilter(e.target.value);
                setShowDropdown(true);
              }}
              className="w-full px-3 py-2 text-[12.5px] font-semibold"
            >
              <option value="ALL">Filter Kelas: Semua Kelas</option>
              {availableClasses.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-4 h-4 text-[#141418] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Ketik nama, NISN, atau kelas..."
                value={studentQuery}
                onChange={(e) => {
                  setStudentQuery(e.target.value);
                  setShowDropdown(true);
                }}
                onFocus={() => setShowDropdown(true)}
                className="neo-input w-full pl-9 pr-3 py-2 text-[12.5px] font-semibold"
              />
            </div>

            {/* Results List */}
            {showDropdown && searchResults.length > 0 && (
              <div className="max-h-52 overflow-y-auto divide-y divide-[#141418]/15 border-[1.6px] border-[#141418] rounded-[12px] bg-[#FAF9F5] custom-scrollbar">
                {searchResults.map((st) => {
                  const ptInfo = getStudentPointsSummary(st);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => handleAddStudentToSelection(st)}
                      className="w-full text-left px-3 py-2.5 hover:bg-[#FFF3CC] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-extrabold text-[#141418] truncate">
                          {st.name}
                        </p>
                        <p className="font-mono text-[9.5px] text-[#52525B]">
                          Kelas {st.class} • NISN: {st.nisn || st.nis || '-'}
                        </p>
                        {ptInfo.netPoints > 0 && (
                          <p className="font-mono text-[9px] font-bold text-[#B42318] mt-0.5">
                            Poin Pelanggaran Aktif: {ptInfo.netPoints}
                          </p>
                        )}
                      </div>
                      <span className="font-mono text-[9.5px] font-bold text-[#05603A] bg-[#E7FBF0] border border-[#141418] px-2 py-0.5 rounded-[7px] shrink-0">
                        + Pilih
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Selected Students Chips & Live Deduction Preview */}
            {selectedStudents.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap gap-1.5">
                  {selectedStudents.map((st) => (
                    <span
                      key={st.id}
                      className="inline-flex items-center gap-1.5 bg-[#E7FBF0] text-[#141418] border-[1.5px] border-[#141418] px-2.5 py-1 rounded-[10px] text-[11.5px] font-extrabold"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-[#05603A] shrink-0" />
                      <span className="truncate max-w-[200px]">
                        {st.name} ({st.class})
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveStudentFromSelection(st.id)}
                        className="p-0.5 rounded bg-white border border-[#141418] text-[#B42318] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>

                {/* Live Deduction Callout */}
                <div className="rounded-[12px] bg-[#FFF8E1] border-[1.5px] border-[#141418] p-2.5 space-y-1.5">
                  <p className="font-mono text-[9.5px] font-bold uppercase text-[#7A5300] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Simulasi Potong Bobot Pelanggaran (+{pointsAdded} Kredit)</span>
                  </p>
                  {selectedStudents.map((st) => {
                    const info = getStudentPointsSummary(st);
                    const afterNet = Math.max(0, info.netPoints - (Number(pointsAdded) || 0));
                    const reduced = info.netPoints - afterNet;
                    return (
                      <div
                        key={`sim-${st.id}`}
                        className="flex items-center justify-between gap-2 text-[11px] bg-white rounded-[8px] px-2.5 py-1.5 border border-[#141418]/25"
                      >
                        <span className="font-bold text-[#141418] truncate">{st.name}</span>
                        {info.netPoints > 0 ? (
                          <span className="font-mono text-[10px] font-bold text-[#05603A] whitespace-nowrap shrink-0 tabular-nums">
                            {info.netPoints} → {afterNet} {afterNet === 0 ? '(Lunas!)' : `(-${reduced})`}
                          </span>
                        ) : (
                          <span className="font-mono text-[9.5px] font-bold text-[#05603A] whitespace-nowrap shrink-0 tabular-nums">
                            Bersih • +{info.rawAchievement + (Number(pointsAdded) || 0)} Kredit
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Kategori, Template & Kredit */}
          <div className="neo-card p-3.5 space-y-3">
            <div className="flex items-center gap-1.5">
              <Lightbulb className="w-4 h-4 text-[#05603A]" />
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#141418]">
                2. Kategori &amp; Bentuk Apresiasi
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {APPRECIATION_TEMPLATES.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat.id);
                      setSelectedOptionId('');
                      setCustomAchievementName('');
                    }}
                    className={`px-2.5 py-2 rounded-[11px] border-[1.5px] border-[#141418] text-left text-[11.5px] font-extrabold transition-all cursor-pointer flex items-center justify-between gap-1 ${
                      active
                        ? 'bg-[#00C875] text-[#141418] shadow-[2px_2px_0px_#141418]'
                        : 'bg-[#FAF9F5] text-[#3F3F46]'
                    }`}
                  >
                    <span className="truncate">{SHORT_CATEGORY_LABEL[cat.id] || cat.id}</span>
                    {active && <CheckCircle className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase">
                  Pilih Template ({currentOptions.length} Opsi)
                </label>
                <span className="font-mono text-[9px] font-bold text-[#05603A]">
                  Bobot Otomatis
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5 custom-scrollbar">
                {currentOptions.map((opt) => {
                  const isPicked = selectedOptionId === opt.id;
                  const levelText = opt.level || getCreditLevelLabel(opt.points);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectOption(opt.id)}
                      className={`w-full text-left p-2.5 rounded-[11px] border-[1.5px] border-[#141418] transition-all cursor-pointer flex items-start justify-between gap-2 ${
                        isPicked
                          ? 'bg-[#E7FBF0] shadow-[2px_2px_0px_#141418]'
                          : 'bg-[#FAF9F5] hover:bg-[#FFF8E1]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-bold text-[#141418] leading-snug">
                          {opt.label}
                        </p>
                        <span className="inline-block mt-1 font-mono text-[8.5px] font-bold uppercase text-[#52525B]">
                          Tingkat: {levelText}
                        </span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-[7px] border-[1.3px] border-[#141418] font-mono text-[10px] font-bold shrink-0 tabular-nums ${getCreditLevelBadgeClass(
                          opt.points
                        )}`}
                      >
                        +{opt.points}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block">
                Nama Pencapaian / Aksi Positif <span className="text-[#FF5C35]">*</span>
              </label>
              <input
                type="text"
                value={customAchievementName}
                onChange={(e) => {
                  setCustomAchievementName(e.target.value);
                  if (selectedOptionId) setSelectedOptionId('');
                }}
                placeholder="Klik template di atas atau ketik manual..."
                className="w-full px-3 py-2 text-[12.5px] font-semibold"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase">
                  Bobot Kredit Positif
                </label>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`font-mono text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-[6px] border border-[#141418] ${getCreditLevelBadgeClass(
                      pointsAdded
                    )}`}
                  >
                    {getCreditLevelLabel(pointsAdded)}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#05603A] bg-[#E7FBF0] border border-[#141418] px-2 py-0.5 rounded-[7px] tabular-nums">
                    +{pointsAdded} Kredit
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[5, 10, 15, 20, 25, 30, 40, 50].map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setPointsAdded(pt)}
                    className={`py-1.5 rounded-[8px] font-mono text-[10.5px] font-bold border-[1.4px] border-[#141418] cursor-pointer tabular-nums ${
                      pointsAdded === pt
                        ? 'bg-[#141418] text-[#FFC224]'
                        : 'bg-[#FAF9F5] text-[#141418]'
                    }`}
                  >
                    +{pt}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min="1"
                max="100"
                value={pointsAdded}
                onChange={(e) => setPointsAdded(Number(e.target.value))}
                className="w-full px-3 py-1.5 text-[12.5px] font-mono font-bold text-center"
                aria-label="Nilai kredit apresiasi"
              />
            </div>
          </div>

          {/* Step 3: Waktu, Lokasi & Catatan */}
          <div className="neo-card p-3.5 space-y-2.5">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#141418] block">
              3. Waktu &amp; Konteks
            </span>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-mono text-[9.5px] font-bold text-[#52525B] uppercase block mb-1">
                  Tanggal
                </label>
                <input
                  type="date"
                  value={incidentDate}
                  onChange={(e) => setIncidentDate(e.target.value)}
                  className="w-full px-2.5 py-2 text-[12px] font-semibold"
                />
              </div>
              <div>
                <label className="font-mono text-[9.5px] font-bold text-[#52525B] uppercase block mb-1">
                  Jam
                </label>
                <input
                  type="time"
                  value={incidentTime}
                  onChange={(e) => setIncidentTime(e.target.value)}
                  className="w-full px-2.5 py-2 text-[12px] font-semibold"
                />
              </div>
            </div>

            <div>
              <label className="font-mono text-[9.5px] font-bold text-[#52525B] uppercase block mb-1">
                Lokasi / Kegiatan
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Misal: Kelas, Lapangan, Ruang BK..."
                className="w-full px-3 py-2 text-[12.5px]"
              />
            </div>

            <div>
              <label className="font-mono text-[9.5px] font-bold text-[#52525B] uppercase block mb-1">
                Catatan Tambahan (Opsional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tulis konteks singkat atau apresiasi guru..."
                className="w-full px-3 py-2 text-[12px] resize-none"
              />
            </div>

            <div className="text-[10.5px] font-mono text-[#52525B] pt-1">
              Pencatat: <strong className="text-[#141418]">{activeCounselor.name}</strong>
            </div>
          </div>

          {/* Submit Actions */}
          <div className="space-y-2 pt-1">
            <button
              type="submit"
              disabled={selectedStudents.length === 0 || !customAchievementName.trim()}
              className={`neo-btn w-full py-3 px-4 text-[13px] font-extrabold flex items-center justify-center gap-2 ${
                selectedStudents.length === 0 || !customAchievementName.trim()
                  ? 'bg-[#ECEAE2] text-[#71717A] shadow-none cursor-not-allowed'
                  : 'bg-[#00C875] text-[#141418]'
              }`}
            >
              <Award className="w-4 h-4" />
              <span>Simpan &amp; Berikan Kredit (+{pointsAdded})</span>
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="neo-btn-sm w-full py-2 bg-white text-[#141418] text-[12px] font-bold"
            >
              Batal
            </button>
          </div>
        </form>
      ) : (
        /* ARCHIVE TAB */
        <div className="space-y-3">
          {/* Summary Stat Strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="neo-card p-2.5 text-center">
              <p className="font-mono text-[9px] font-bold text-[#52525B] uppercase">Log</p>
              <p className="font-display text-[17px] font-extrabold text-[#141418] tabular-nums">
                {stats.totalCount}
              </p>
            </div>
            <div className="neo-card p-2.5 text-center bg-[#E7FBF0]">
              <p className="font-mono text-[9px] font-bold text-[#05603A] uppercase">Kredit</p>
              <p className="font-display text-[17px] font-extrabold text-[#05603A] tabular-nums">
                +{stats.totalPoints}
              </p>
            </div>
            <div className="neo-card p-2.5 text-center">
              <p className="font-mono text-[9px] font-bold text-[#52525B] uppercase">Siswa</p>
              <p className="font-display text-[17px] font-extrabold text-[#141418] tabular-nums">
                {stats.uniqueStudents}
              </p>
            </div>
          </div>

          {/* Search & Filter */}
          <div className="neo-card p-3 space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-[#141418] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Cari nama, kelas, atau prestasi..."
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                className="neo-input w-full pl-9 pr-3 py-2 text-[12.5px] font-semibold"
              />
            </div>

            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-[#141418] shrink-0" />
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-3 py-2 text-[12px] font-bold"
              >
                <option value="ALL">Semua Kategori</option>
                {APPRECIATION_TEMPLATES.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Achievement List */}
          <div className="space-y-2.5">
            {filteredAchievements.length === 0 ? (
              <div className="neo-card p-6 text-center space-y-2">
                <Award className="w-9 h-9 mx-auto text-[#52525B]" />
                <p className="font-display text-[14.5px] font-extrabold text-[#141418]">
                  Belum Ada Log Apresiasi
                </p>
                <p className="text-[11.5px] text-[#52525B]">
                  Gunakan tab Input Baru untuk memberikan kredit positif pertama.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('input')}
                  className="neo-btn-sm px-4 py-2 bg-[#00C875] text-[#141418] text-[11.5px] font-extrabold"
                >
                  + Input Apresiasi
                </button>
              </div>
            ) : (
              filteredAchievements.map((ach) => (
                <div key={ach.id} className="neo-card p-3 space-y-2">
                  <div className="flex items-start gap-2.5">
                    <div className="w-10 h-10 rounded-[11px] bg-[#00C875] border-[1.6px] border-[#141418] text-[#141418] flex items-center justify-center font-mono font-bold text-[11.5px] shrink-0 tabular-nums">
                      +{ach.pointsReward}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            const st = students.find(
                              (s) => s.id === ach.studentId || s.name === ach.studentName
                            );
                            if (st) {
                              setSelectedStudentForEdit(st);
                              setEditStudentName(st.name);
                              setEditStudentClass(st.class);
                              setEditStudentNis(st.nisn || st.nis || '');
                            } else {
                              showToast(`Siswa: ${ach.studentName} (${ach.studentClass})`, 'info');
                            }
                          }}
                          className="text-[13px] font-extrabold text-[#141418] hover:underline cursor-pointer text-left"
                        >
                          {ach.studentName}
                        </button>
                        <span className="font-mono text-[9.5px] font-bold bg-[#141418] text-white px-1.5 py-0.5 rounded-[6px]">
                          {ach.studentClass}
                        </span>
                      </div>
                      <p className="text-[12px] font-bold text-[#05603A] mt-0.5 leading-snug">
                        {ach.achievementName}
                      </p>
                      <span className="inline-block mt-1 font-mono text-[9px] font-bold bg-[#ECEAE2] border border-[#141418] text-[#141418] px-1.5 py-0.5 rounded-[6px]">
                        {ach.category}
                      </span>
                      {ach.notes && (
                        <p className="text-[11px] text-[#52525B] italic mt-1">"{ach.notes}"</p>
                      )}
                      <p className="font-mono text-[9.5px] text-[#52525B] mt-1">
                        {ach.recordedBy || 'Guru BK'} • {formatCardDateTime(ach.date, ach.time)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1 border-t border-[#141418]/10">
                    <button
                      type="button"
                      onClick={() => setEditingAchievement(ach)}
                      className="neo-btn-sm flex-1 py-1.5 bg-[#FAF9F5] text-[#141418] text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    {onDeleteAchievement && (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteAchievement(ach)}
                        className="neo-btn-sm flex-1 py-1.5 bg-[#FFE5E0] text-[#B42318] text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Hapus</span>
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* EDIT MODAL */}
      {editingAchievement && (
        <div className="fixed inset-0 z-50 bg-[#141418]/65 backdrop-blur-[2px] flex items-center justify-center p-3">
          <div className="bg-white rounded-[20px] max-w-[392px] w-full p-4 space-y-3 border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418]">
            <div className="flex items-center justify-between border-b-[1.5px] border-[#141418]/20 pb-2.5">
              <h3 className="font-display font-extrabold text-[15px] text-[#141418]">
                Edit Bobot Apresiasi
              </h3>
              <button
                type="button"
                onClick={() => setEditingAchievement(null)}
                className="w-8 h-8 rounded-[9px] bg-[#FAF9F5] border-[1.5px] border-[#141418] flex items-center justify-center text-[#141418] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="font-mono text-[9.5px] font-bold text-[#52525B] uppercase block">
                  Siswa
                </label>
                <p className="text-[13px] font-extrabold text-[#141418]">
                  {editingAchievement.studentName} ({editingAchievement.studentClass})
                </p>
              </div>
              <div>
                <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block mb-1">
                  Nama Apresiasi / Prestasi
                </label>
                <input
                  type="text"
                  value={editingAchievement.achievementName}
                  onChange={(e) =>
                    setEditingAchievement({ ...editingAchievement, achievementName: e.target.value })
                  }
                  className="w-full px-3 py-2 text-[12.5px] font-bold"
                />
              </div>
              <div>
                <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block mb-1">
                  Bobot Kredit Apresiasi
                </label>
                <input
                  type="number"
                  value={editingAchievement.pointsReward}
                  onChange={(e) =>
                    setEditingAchievement({
                      ...editingAchievement,
                      pointsReward: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 text-[13px] font-mono font-bold text-[#05603A]"
                />
              </div>
              <div>
                <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block mb-1">
                  Catatan
                </label>
                <textarea
                  rows={2}
                  value={editingAchievement.notes}
                  onChange={(e) =>
                    setEditingAchievement({ ...editingAchievement, notes: e.target.value })
                  }
                  className="w-full px-3 py-2 text-[12px] resize-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingAchievement(null)}
                className="neo-btn-sm py-2 bg-[#FAF9F5] text-[#141418] text-[12px] font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveEditModal}
                className="neo-btn-sm py-2 bg-[#00C875] text-[#141418] text-[12px] font-extrabold"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK STUDENT EDIT MODAL */}
      {selectedStudentForEdit && (
        <div className="fixed inset-0 z-50 bg-[#141418]/65 backdrop-blur-[2px] flex items-center justify-center p-3">
          <div className="bg-white rounded-[20px] max-w-[392px] w-full p-4 space-y-3 border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418]">
            <div className="flex items-start justify-between border-b-[1.5px] border-[#141418]/20 pb-2.5 gap-2">
              <div>
                <h3 className="font-display font-extrabold text-[15px] text-[#141418]">
                  Profil &amp; Edit Data Siswa
                </h3>
                <p className="text-[11px] text-[#52525B]">
                  Ubah data siswa langsung dari arsip apresiasi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudentForEdit(null)}
                className="w-8 h-8 rounded-[9px] bg-[#FAF9F5] border-[1.5px] border-[#141418] flex items-center justify-center text-[#141418] shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  value={editStudentName}
                  onChange={(e) => setEditStudentName(e.target.value)}
                  className="w-full px-3 py-2 text-[12.5px] font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block mb-1">
                    Kelas
                  </label>
                  <input
                    type="text"
                    value={editStudentClass}
                    onChange={(e) => setEditStudentClass(e.target.value)}
                    className="w-full px-3 py-2 text-[12.5px] font-bold"
                  />
                </div>
                <div>
                  <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block mb-1">
                    NISN
                  </label>
                  <input
                    type="text"
                    value={editStudentNis}
                    onChange={(e) => setEditStudentNis(e.target.value)}
                    className="w-full px-3 py-2 text-[12.5px] font-bold"
                  />
                </div>
              </div>

              <div className="bg-[#FAF9F5] p-2.5 rounded-[12px] border-[1.5px] border-[#141418] text-[11.5px] space-y-1">
                <p className="font-mono text-[9.5px] font-bold uppercase text-[#52525B]">
                  Ringkasan Karakter
                </p>
                <p className="text-[#B42318] font-extrabold">
                  Bobot Pelanggaran: {selectedStudentForEdit.violationPoints}
                </p>
                <p className="text-[#05603A] font-extrabold">
                  Bobot Apresiasi: +{selectedStudentForEdit.achievementPoints || 0}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              {onDeleteStudent && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteStudent(selectedStudentForEdit)}
                  className="neo-btn-sm py-2 px-3 bg-[#FFE5E0] text-[#B42318] text-[11px] font-extrabold inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedStudentForEdit(null)}
                className="neo-btn-sm flex-1 py-2 bg-[#FAF9F5] text-[#141418] text-[11.5px] font-bold"
              >
                Tutup
              </button>
              {onUpdateStudent && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateStudent({
                      ...selectedStudentForEdit,
                      name: editStudentName,
                      class: editStudentClass,
                      nisn: editStudentNis,
                      nis: editStudentNis,
                    });
                    setSelectedStudentForEdit(null);
                  }}
                  className="neo-btn-sm flex-1 py-2 bg-[#00C875] text-[#141418] text-[11.5px] font-extrabold"
                >
                  Simpan
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {confirmDeleteStudent && (
        <div className="fixed inset-0 z-[120] bg-[#141418]/65 backdrop-blur-[2px] flex items-center justify-center p-3">
          <div className="bg-white w-full max-w-[360px] rounded-[20px] border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418] p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-[10px] bg-[#FFE5E0] border-[1.5px] border-[#141418] text-[#B42318] flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display text-[14.5px] font-extrabold text-[#141418]">
                  Konfirmasi Hapus Siswa
                </h3>
                <p className="text-[11.5px] text-[#52525B] mt-0.5 leading-snug">
                  Hapus {confirmDeleteStudent.name} ({confirmDeleteStudent.class}) saja? Siswa lain tidak akan terhapus.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteStudent(null)}
                className="neo-btn-sm py-2 bg-[#FAF9F5] text-[#141418] text-[11.5px] font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmDeleteStudent;
                  setConfirmDeleteStudent(null);
                  if (!isValidDeleteId(target?.id)) {
                    showToast('Gagal: ID siswa tidak valid, hapus dibatalkan', 'error');
                    return;
                  }
                  if (onDeleteStudent) {
                    onDeleteStudent(target.id);
                    setSelectedStudentForEdit(null);
                  }
                }}
                className="neo-btn-sm py-2 bg-[#FF5C35] text-white text-[11.5px] font-extrabold"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDeleteAchievement && (
        <div className="fixed inset-0 z-[120] bg-[#141418]/65 backdrop-blur-[2px] flex items-center justify-center p-3">
          <div className="bg-white w-full max-w-[360px] rounded-[20px] border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418] p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-[10px] bg-[#FFE5E0] border-[1.5px] border-[#141418] text-[#B42318] flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display text-[14.5px] font-extrabold text-[#141418]">
                  Konfirmasi Hapus Apresiasi
                </h3>
                <p className="text-[11.5px] text-[#52525B] mt-0.5 leading-snug">
                  Hapus apresiasi "{pendingDeleteAchievement.achievementName}" milik{' '}
                  {pendingDeleteAchievement.studentName} saja?
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteAchievement(null)}
                className="neo-btn-sm py-2 bg-[#FAF9F5] text-[#141418] text-[11.5px] font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingDeleteAchievement;
                  setPendingDeleteAchievement(null);
                  if (!isValidDeleteId(target?.id)) {
                    showToast('Gagal: ID apresiasi tidak valid, hapus dibatalkan', 'error');
                    return;
                  }
                  onDeleteAchievement?.(target.id);
                }}
                className="neo-btn-sm py-2 bg-[#FF5C35] text-white text-[11.5px] font-extrabold"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
