import React, { useState, useEffect } from 'react';
import {
  X,
  Lock,
  UserCheck,
  Calendar,
  CheckCircle2,
  HeartHandshake,
  Save,
  ArrowRight,
  ArrowLeft,
  Clock,
  FileText,
  ShieldCheck,
  Zap,
  Layers,
} from 'lucide-react';
import { ViolationRecord, Counselor, Student, CaseAiAdvice } from '../types';
import CaseAiAdvisorCard, { DelegationActionPayload } from './CaseAiAdvisorCard';
import { formatCardDate } from '../utils/dateFormatter';
import {
  getRujukanCategoryLabel,
  getRujukanPiketNotes,
  getRujukanReporterName,
  getRujukanSpecificBehaviors,
} from '../utils/rujukanHelper';
import { showToast } from '../utils/toast';

export interface PembinaanSubmitPayload {
  violation: ViolationRecord;
  pembinaanDate: string;
  pembinaanKronologi: string;
  pembinaanResult: string;
  pembinaanFollowUpPlan: string;
  pembinaanStatus: 'Proses' | 'Selesai';
  scheduleCounseling: boolean;
}

export interface PembinaanPrefillDraft {
  kronologi?: string;
  result?: string;
  followUpPlan?: string;
  date?: string;
  mode?: 'replace' | 'append';
}

interface FormPembinaanModalProps {
  violation: ViolationRecord | null;
  student?: Student | null;
  activeCounselor: Counselor;
  onClose: () => void;
  onSubmit: (payload: PembinaanSubmitPayload) => void;
  prefillDraft?: PembinaanPrefillDraft | null;
  onClearPrefillDraft?: () => void;
  allViolations?: ViolationRecord[];
  schoolId?: string;
  onSaveCaseAiAdvice?: (violationId: string, advice: CaseAiAdvice) => void;
  onDelegationAction?: (payload: DelegationActionPayload) => void;
  onOpenPengaturanKelas?: () => void;
}

const KRONOLOGI_TEMPLATES = [
  {
    id: 'stabilkan',
    label: '1. Stabilkan Identitas',
    text: 'Stabilkan Identitas: Siswa diajak berdialog tenang di ruang BK untuk menyadari bahwa setiap orang pernah berbuat keliru dan kini fokus pada pemulihan diri.',
  },
  {
    id: 'validasi',
    label: '2. Validasi Kebutuhan',
    text: 'Validasi Kebutuhan: Konselor menggali alasan di balik perilaku siswa untuk memahami kebutuhan dasar (rasa diterima/kebebasan/perhatian) secara empatik.',
  },
  {
    id: 'keyakinan',
    label: '3. Keyakinan & Restitusi',
    text: 'Menanyakan Keyakinan: Siswa menghubungkan tindakannya dengan keyakinan kelas/sekolah yang disepakati serta merumuskan solusi restitusi mandiri.',
  },
  {
    id: 'glasser',
    label: '4. Sebab-Akibat & Refleksi',
    text: 'Refleksi Sebab-Akibat & Glasser: Siswa mengevaluasi dampak perilaku terhadap diri sendiri dan teman, lalu menyepakati langkah perbaikan konkret.',
  },
];

const QUICK_RESULT_CHIPS = [
  'Siswa menyadari kekeliruannya dan berkomitmen memperbaiki sikap.',
  'Siswa telah menyampaikan permohonan maaf dan menyepakati langkah restitusi.',
  'Perlu pemantauan lanjutan bersama wali kelas dan komunikasi orang tua.',
];

export default function FormPembinaanModal({
  violation,
  student,
  activeCounselor,
  onClose,
  onSubmit,
  prefillDraft,
  onClearPrefillDraft,
  allViolations = [],
  schoolId,
  onSaveCaseAiAdvice,
  onDelegationAction,
  onOpenPengaturanKelas,
}: FormPembinaanModalProps) {
  const todayStr = new Date().toISOString().slice(0, 10);

  const [inputMode, setInputMode] = useState<'quick' | 'steps'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'quick' : 'steps'
  );
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [studentConfirmed, setStudentConfirmed] = useState(true);
  const [pembinaanDate, setPembinaanDate] = useState(todayStr);
  const [pembinaanKronologi, setPembinaanKronologi] = useState('');
  const [pembinaanResult, setPembinaanResult] = useState('');
  const [pembinaanFollowUpPlan, setPembinaanFollowUpPlan] = useState('');
  const [pembinaanStatus, setPembinaanStatus] = useState<'Proses' | 'Selesai'>('Proses');
  const [scheduleCounseling, setScheduleCounseling] = useState(false);

  useEffect(() => {
    if (!violation) return;
    setInputMode(typeof window !== 'undefined' && window.innerWidth < 768 ? 'quick' : 'steps');
    setStep(1);
    setStudentConfirmed(true);
    setPembinaanDate(violation.pembinaanDate || new Date().toISOString().slice(0, 10));
    setPembinaanKronologi(violation.pembinaanKronologi || '');
    setPembinaanResult(violation.pembinaanResult || violation.handlingProgress || '');
    setPembinaanFollowUpPlan(violation.pembinaanFollowUpPlan || violation.restitutionAgreement || '');
    setPembinaanStatus(
      violation.pembinaanStatus === 'Selesai' || violation.restitutionStatus === 'Selesai / Dipantau'
        ? 'Selesai'
        : 'Proses'
    );
    setScheduleCounseling(false);
  }, [violation]);

  useEffect(() => {
    if (!violation || !prefillDraft) return;
    const isAppend = prefillDraft.mode === 'append';
    const mergeText = (current: string, incoming?: string) => {
      const next = (incoming || '').trim();
      if (!next) return current;
      if (!isAppend || !current.trim()) return next;
      return `${current.trim()}\n\n${next}`;
    };
    if (prefillDraft.date && /^\d{4}-\d{2}-\d{2}$/.test(prefillDraft.date)) {
      setPembinaanDate(prefillDraft.date);
    }
    if (prefillDraft.kronologi) {
      setPembinaanKronologi((prev) => mergeText(prev, prefillDraft.kronologi));
    }
    if (prefillDraft.result) {
      setPembinaanResult((prev) => mergeText(prev, prefillDraft.result));
    }
    if (prefillDraft.followUpPlan) {
      setPembinaanFollowUpPlan((prev) => mergeText(prev, prefillDraft.followUpPlan));
    }
    if (onClearPrefillDraft) onClearPrefillDraft();
  }, [violation, prefillDraft, onClearPrefillDraft]);

  if (!violation) return null;

  const reporterName = getRujukanReporterName(violation);
  const formattedDate = formatCardDate(violation.date) || violation.date || '-';
  const categoryLabel = getRujukanCategoryLabel(violation);
  const behaviorChips = getRujukanSpecificBehaviors(violation);
  const piketNotes = getRujukanPiketNotes(violation);
  const resolvedNis = student?.nisn || (violation as any).nisn || student?.nis || violation.nis || '-';

  const handleApplyTemplate = (templateText: string) => {
    setPembinaanKronologi((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return `- ${templateText}`;
      if (trimmed.includes(templateText)) return prev;
      return `${trimmed}\n- ${templateText}`;
    });
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentConfirmed) {
      showToast('Centang konfirmasi siswa terlebih dahulu.', 'error');
      if (inputMode === 'steps') setStep(1);
      return;
    }
    if (!pembinaanDate) {
      showToast('Tanggal pembinaan wajib diisi.', 'error');
      if (inputMode === 'steps') setStep(1);
      return;
    }

    let finalKronologi = pembinaanKronologi.trim();
    const finalResult = pembinaanResult.trim();

    if (inputMode === 'quick') {
      if (!finalKronologi && !finalResult) {
        showToast('Pilih pendekatan restitusi atau isi hasil pembinaan singkat.', 'error');
        return;
      }
      if (!finalKronologi) {
        finalKronologi = `Klarifikasi dan dialog Segitiga Restitusi terkait ${categoryLabel} (${behaviorChips.join(', ') || 'catatan rujukan'}).`;
      }
      if (!finalResult) {
        showToast('Isi atau pilih hasil pembinaan terlebih dahulu.', 'error');
        return;
      }
    } else {
      if (!finalKronologi) {
        showToast('Isi kronologi & pendekatan Segitiga Restitusi pada Langkah 2.', 'error');
        setStep(2);
        return;
      }
      if (!finalResult) {
        showToast('Isi hasil pembinaan pada Langkah 3.', 'error');
        setStep(3);
        return;
      }
    }

    onSubmit({
      violation,
      pembinaanDate,
      pembinaanKronologi: finalKronologi,
      pembinaanResult: finalResult,
      pembinaanFollowUpPlan: pembinaanFollowUpPlan.trim() || 'Pemantauan berkala di kelas & komunikasi wali kelas.',
      pembinaanStatus,
      scheduleCounseling,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-[#141418]/65 flex items-center justify-center p-2.5 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-[#FAF9F5] w-full max-w-2xl rounded-2xl border-2 border-[#141418] shadow-[6px_6px_0px_#141418] overflow-hidden my-auto flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Bar */}
        <div className="bg-[#141418] text-white px-4 sm:px-5 py-3.5 sm:py-4 border-b-2 border-[#141418] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider bg-[#FFC224] text-[#141418] border border-[#141418] px-2 py-0.5 rounded-md">
                {inputMode === 'quick' ? 'Pembinaan Cepat 1 Layar' : 'Form Pembinaan 3 Langkah'}
              </span>
              {violation.ticketId && (
                <span className="text-[10px] font-mono bg-white text-[#141418] border border-[#141418] px-2 py-0.5 rounded-md tabular-nums">
                  #{violation.ticketId}
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-extrabold truncate mt-1">
              {violation.studentName} · {violation.studentClass}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white text-[#141418] border-2 border-[#141418] hover:bg-[#FFC224] transition-colors cursor-pointer shrink-0"
            title="Tutup Form Pembinaan"
            aria-label="Tutup Form Pembinaan"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="overflow-y-auto flex-1 p-4 sm:p-6 space-y-4">
          {/* READ-ONLY HEADER ATAS (TIDAK BISA DIEDIT) */}
          <div className="bg-[#FFFDF6] border-2 border-[#141418]/15 rounded-2xl p-3 sm:p-4 space-y-1.5 select-none">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#52525B]">
                <Lock className="w-3.5 h-3.5 text-[#52525B]" />
                <span>Data Rujukan (Terkunci)</span>
              </span>
              <span className="text-[11px] font-bold text-[#52525B] tabular-nums">
                {formattedDate}
              </span>
            </div>

            <p className="text-xs sm:text-[13px] font-semibold text-[#141418] leading-relaxed">
              <span className="text-[#141418] font-extrabold">{reporterName}</span>
              {' · '}
              <span className="text-rose-700 font-bold">{categoryLabel}</span>
              {' · '}
              <span>{behaviorChips.join(', ')}</span>
              {piketNotes && piketNotes !== '-' ? ` · "${piketNotes}"` : ''}
            </p>
          </div>

          {/* Asisten AI Konselor (Hanya saat diminta oleh Guru BK) */}
          {onSaveCaseAiAdvice && (
            <CaseAiAdvisorCard
              violation={violation}
              allViolations={allViolations.length > 0 ? allViolations : [violation]}
              student={student}
              schoolId={schoolId || violation.schoolId}
              activeCounselor={activeCounselor}
              onSaveAdvice={onSaveCaseAiAdvice}
              onDelegationAction={onDelegationAction}
              onOpenPengaturanKelas={onOpenPengaturanKelas}
            />
          )}

          {/* Mode Toggle: Mode Cepat vs 3 Langkah */}
          <div className="grid grid-cols-2 gap-1.5 bg-[#FFFDF6] p-1.5 rounded-xl border-2 border-[#141418]">
            <button
              type="button"
              onClick={() => setInputMode('quick')}
              className={`min-h-[44px] px-3 rounded-lg text-xs font-extrabold transition-colors cursor-pointer flex items-center justify-center gap-1.5 border-2 ${
                inputMode === 'quick'
                  ? 'bg-[#FFC224] text-[#141418] border-[#141418]'
                  : 'text-[#52525B] border-transparent hover:bg-[#FAF9F5] hover:text-[#141418]'
              }`}
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              <span>Mode Cepat (1 Layar)</span>
            </button>
            <button
              type="button"
              onClick={() => setInputMode('steps')}
              className={`min-h-[44px] px-3 rounded-lg text-xs font-extrabold transition-colors cursor-pointer flex items-center justify-center gap-1.5 border-2 ${
                inputMode === 'steps'
                  ? 'bg-[#141418] text-white border-[#141418]'
                  : 'text-[#52525B] border-transparent hover:bg-[#FAF9F5] hover:text-[#141418]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Mode Detail (3 Langkah)</span>
            </button>
          </div>

          {/* =============================================================== */}
          {/* MODE CEPAT (1 LAYAR - RAMAH HP)                                 */}
          {/* =============================================================== */}
          {inputMode === 'quick' ? (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-extrabold text-[#141418] flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-[#141418]" />
                    <span>Tanggal Pembinaan</span>
                  </label>
                  <input
                    type="date"
                    value={pembinaanDate}
                    onChange={(e) => setPembinaanDate(e.target.value)}
                    required
                    className="w-full min-h-[44px] bg-[#FFFDF6] border-2 border-[#141418]/25 rounded-xl px-3.5 py-2 text-sm font-bold text-[#141418] focus:bg-white focus:outline-none focus:border-[#141418] tabular-nums"
                  />
                </div>
                <label className="flex items-center gap-2.5 p-3 min-h-[44px] bg-[#FFFDF6] rounded-xl border-2 border-[#141418]/15 cursor-pointer sm:mt-5">
                  <input
                    type="checkbox"
                    checked={studentConfirmed}
                    onChange={(e) => setStudentConfirmed(e.target.checked)}
                    className="w-4 h-4 accent-[#141418] rounded border-[#141418]/40 cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-bold text-[#141418] leading-snug">
                    Siswa sesuai ({activeCounselor?.name || 'Guru BK'})
                  </span>
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-extrabold text-[#141418]">
                    1. Pendekatan Segitiga Restitusi (Ketuk Cepat)
                  </label>
                  {pembinaanKronologi.trim() && (
                    <button
                      type="button"
                      onClick={() => setPembinaanKronologi('')}
                      className="text-[11px] font-bold text-rose-600 cursor-pointer"
                    >
                      Bersihkan
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {KRONOLOGI_TEMPLATES.map((tpl) => {
                    const active = pembinaanKronologi.includes(tpl.text);
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleApplyTemplate(tpl.text)}
                        className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-extrabold text-left transition-all cursor-pointer flex items-center gap-2 border-2 ${
                          active
                            ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                            : 'bg-[#FFFDF6] hover:bg-[#FFF4CC]/60 text-[#141418] border-[#141418]/20'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 text-[#141418] shrink-0" />
                        <span>{tpl.label}</span>
                      </button>
                    );
                  })}
                </div>
                <textarea
                  rows={2}
                  value={pembinaanKronologi}
                  onChange={(e) => setPembinaanKronologi(e.target.value)}
                  placeholder="Opsional: tambah catatan kronologi singkat..."
                  className="w-full bg-[#FFFDF6] border-2 border-[#141418]/25 rounded-xl p-3 text-xs sm:text-sm text-[#141418] focus:bg-white focus:outline-none focus:border-[#141418]"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-extrabold text-[#141418] block">
                  2. Hasil Pembinaan <span className="text-rose-600">*</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_RESULT_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setPembinaanResult(chip)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-[11px] font-bold text-left border-2 transition-all cursor-pointer ${
                        pembinaanResult === chip
                          ? 'bg-[#141418] text-white border-[#141418]'
                          : 'bg-[#FFFDF6] text-[#141418] border-[#141418]/20 hover:bg-[#FFF4CC]/60'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={pembinaanResult}
                  onChange={(e) => setPembinaanResult(e.target.value)}
                  placeholder="Tuliskan hasil pembinaan bersama siswa..."
                  className="w-full bg-[#FFFDF6] border-2 border-[#141418]/25 rounded-xl p-3 text-xs sm:text-sm text-[#141418] focus:bg-white focus:outline-none focus:border-[#141418]"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-extrabold text-[#141418] block">
                  3. Status &amp; Rencana Tindak Lanjut
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPembinaanStatus('Proses')}
                    className={`min-h-[44px] px-3 py-2.5 rounded-xl border-2 text-left transition-all cursor-pointer flex items-center gap-2 ${
                      pembinaanStatus === 'Proses'
                        ? 'bg-[#FFF4CC] border-[#141418] text-[#141418] shadow-[2px_2px_0px_#141418]'
                        : 'bg-[#FFFDF6] border-[#141418]/20 text-[#52525B] hover:bg-white'
                    }`}
                  >
                    <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="text-xs font-extrabold">Proses</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPembinaanStatus('Selesai')}
                    className={`min-h-[44px] px-3 py-2.5 rounded-xl border-2 text-left transition-all cursor-pointer flex items-center gap-2 ${
                      pembinaanStatus === 'Selesai'
                        ? 'bg-emerald-50 border-[#141418] text-emerald-950 shadow-[2px_2px_0px_#141418]'
                        : 'bg-[#FFFDF6] border-[#141418]/20 text-[#52525B] hover:bg-white'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-xs font-extrabold">Selesai</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={pembinaanFollowUpPlan}
                  onChange={(e) => setPembinaanFollowUpPlan(e.target.value)}
                  placeholder="Rencana tindak lanjut (opsional, misal: pantau wali kelas 1 minggu)"
                  className="w-full min-h-[44px] bg-[#FFFDF6] border-2 border-[#141418]/25 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-[#141418] focus:bg-white focus:outline-none focus:border-[#141418]"
                />
                <label className="flex items-center gap-2.5 p-3 min-h-[44px] rounded-xl bg-[#FFF4CC]/45 border-2 border-[#141418]/25 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scheduleCounseling}
                    onChange={(e) => setScheduleCounseling(e.target.checked)}
                    className="w-4 h-4 accent-[#141418] rounded border-[#141418]/40 cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-extrabold text-[#141418] flex items-center gap-1.5">
                    <HeartHandshake className="w-4 h-4 text-[#141418] shrink-0" />
                    <span>Langsung Jadwalkan Sesi Layanan Konseling</span>
                  </span>
                </label>
              </div>

              <button
                type="submit"
                className="w-full min-h-[48px] px-5 py-3 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-sm font-extrabold shadow-[3px_3px_0px_#141418] active:translate-y-[1px] active:shadow-[2px_2px_0px_#141418] transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <Save className="w-4 h-4" />
                <span>Simpan Pembinaan</span>
              </button>
            </div>
          ) : (
            <>
              {/* 3-Step Indicator Bar */}
              <div className="grid grid-cols-3 gap-2 bg-[#FFFDF6] p-1.5 rounded-2xl border-2 border-[#141418]/15">
                {[
                  { num: 1 as const, label: '1. Konfirmasi Siswa' },
                  { num: 2 as const, label: '2. Kronologi & Restitusi' },
                  { num: 3 as const, label: '3. Hasil & Tindak Lanjut' },
                ].map((item) => {
                  const active = step === item.num;
                  const done = step > item.num;
                  return (
                    <button
                      key={item.num}
                      type="button"
                      onClick={() => setStep(item.num)}
                      className={`min-h-[44px] py-2 px-2.5 rounded-xl text-[11px] sm:text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 border-2 ${
                        active
                          ? 'bg-[#141418] text-white border-[#141418] shadow-[2px_2px_0px_#FFC224]'
                          : done
                          ? 'bg-[#FFC224]/30 text-[#141418] border-[#141418]/40'
                          : 'text-[#52525B] border-transparent hover:bg-[#FAF9F5] hover:text-[#141418]'
                      }`}
                    >
                      {done && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* LANGKAH 1: Konfirmasi Siswa + Tanggal Pembinaan */}
              {step === 1 && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div className="bg-[#FFFDF6] border-2 border-[#141418] rounded-2xl p-4 shadow-[3px_3px_0px_#141418] space-y-3">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-[#141418] uppercase tracking-wider">
                      <UserCheck className="w-4 h-4 text-[#141418]" />
                      <span>Langkah 1: Konfirmasi Siswa &amp; Tanggal Pembinaan</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#FAF9F5] p-3.5 rounded-xl border-2 border-[#141418]/15">
                      <div>
                        <span className="text-[11px] font-bold text-[#52525B] block">Nama Siswa</span>
                        <span className="text-sm font-extrabold text-[#141418]">{violation.studentName}</span>
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-[#52525B] block">Kelas</span>
                        <span className="text-sm font-extrabold text-[#141418]">{violation.studentClass}</span>
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-[#52525B] block">NISN / ID Tiket</span>
                        <span className="text-xs font-mono font-bold text-[#141418] tabular-nums">
                          {resolvedNis} {violation.ticketId ? `• #${violation.ticketId}` : ''}
                        </span>
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 p-3 min-h-[44px] bg-[#FAF9F5] rounded-xl border-2 border-[#141418]/20 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={studentConfirmed}
                        onChange={(e) => setStudentConfirmed(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-[#141418] rounded border-[#141418]/40 cursor-pointer"
                      />
                      <span className="text-xs font-bold text-[#141418] leading-snug">
                        Saya mengonfirmasi identitas siswa di atas sudah sesuai untuk dilakukan pembinaan oleh{' '}
                        <span className="text-[#141418] font-extrabold underline decoration-[#FFC224] decoration-2">
                          {activeCounselor?.name || 'Guru BK'}
                        </span>.
                      </span>
                    </label>

                    <div className="space-y-1.5">
                      <label className="text-xs font-extrabold text-[#141418] flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-[#141418]" />
                        <span>Tanggal Pembinaan (Otomatis Hari Ini)</span>
                      </label>
                      <input
                        type="date"
                        value={pembinaanDate}
                        onChange={(e) => setPembinaanDate(e.target.value)}
                        required
                        className="w-full sm:w-64 min-h-[44px] bg-white border-2 border-[#141418]/25 rounded-xl px-3.5 py-2.5 text-sm font-bold text-[#141418] focus:outline-none focus:border-[#141418]"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 bg-[#141418] hover:bg-[#232329] text-white border-2 border-[#141418] rounded-xl text-xs font-extrabold shadow-[3px_3px_0px_#FFC224] transition-colors cursor-pointer"
                    >
                      <span>Lanjut ke Langkah 2</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* LANGKAH 2: Kronologi & Pendekatan Segitiga Restitusi + 4 Template Kronologi */}
              {step === 2 && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div className="bg-[#FFFDF6] border-2 border-[#141418] rounded-2xl p-4 shadow-[3px_3px_0px_#141418] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-[#141418] uppercase tracking-wider">
                        <FileText className="w-4 h-4 text-[#141418]" />
                        <span>Langkah 2: Kronologi &amp; Pendekatan Segitiga Restitusi</span>
                      </div>
                      <span className="text-[10px] font-bold text-[#141418] bg-[#FFC224]/35 px-2.5 py-0.5 rounded-lg border border-[#141418]">
                        Klik Template untuk Mengisi Cepat
                      </span>
                    </div>

                    {/* 4 Tombol Template Kronologi */}
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold text-[#52525B]">Template Kronologi (4 Pilihan):</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {KRONOLOGI_TEMPLATES.map((tpl) => {
                          const active = pembinaanKronologi.includes(tpl.text);
                          return (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => handleApplyTemplate(tpl.text)}
                              className={`min-h-[44px] px-3 py-2 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold text-left transition-colors cursor-pointer flex items-center gap-2 ${
                                active
                                  ? 'bg-[#FFC224] shadow-[2px_2px_0px_#141418]'
                                  : 'bg-[#FAF9F5] hover:bg-[#FFF4CC]'
                              }`}
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0 text-[#141418]" />
                              <span>{tpl.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-extrabold text-[#141418] block">
                        Uraian Kronologi &amp; Dialog Segitiga Restitusi <span className="text-rose-600">*</span>
                      </label>
                      <textarea
                        rows={5}
                        value={pembinaanKronologi}
                        onChange={(e) => setPembinaanKronologi(e.target.value)}
                        placeholder="Tuliskan hasil klarifikasi kronologi bersama siswa dan dialog Segitiga Restitusi (atau klik tombol template di atas)..."
                        className="w-full bg-[#FAF9F5] border-2 border-[#141418]/25 rounded-xl p-3.5 text-xs sm:text-sm text-[#141418] focus:bg-white focus:outline-none focus:border-[#141418] leading-relaxed"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FFFDF6] hover:bg-white text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Kembali</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 bg-[#141418] hover:bg-[#232329] text-white border-2 border-[#141418] rounded-xl text-xs font-extrabold shadow-[3px_3px_0px_#FFC224] transition-colors cursor-pointer"
                    >
                      <span>Lanjut ke Langkah 3</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* LANGKAH 3: Hasil Pembinaan + Rencana Tindak Lanjut + Status + Checkbox Konseling + Simpan Pembinaan */}
              {step === 3 && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div className="bg-[#FFFDF6] border-2 border-[#141418] rounded-2xl p-4 shadow-[3px_3px_0px_#141418] space-y-4">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-[#141418] uppercase tracking-wider">
                      <CheckCircle2 className="w-4 h-4 text-[#141418]" />
                      <span>Langkah 3: Hasil Pembinaan &amp; Rencana Tindak Lanjut</span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-extrabold text-[#141418] block">
                        Hasil Pembinaan <span className="text-rose-600">*</span>
                      </label>
                      <textarea
                        rows={3}
                        value={pembinaanResult}
                        onChange={(e) => setPembinaanResult(e.target.value)}
                        placeholder="Contoh: Siswa memahami dampak perilakunya, menyampaikan permohonan maaf, dan berkomitmen menjaga ketertiban..."
                        className="w-full bg-white border-2 border-[#141418]/25 rounded-xl p-3 text-xs sm:text-sm text-[#141418] focus:outline-none focus:border-[#141418]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-extrabold text-[#141418] block">
                        Rencana Tindak Lanjut
                      </label>
                      <textarea
                        rows={2}
                        value={pembinaanFollowUpPlan}
                        onChange={(e) => setPembinaanFollowUpPlan(e.target.value)}
                        placeholder="Contoh: Pemantauan 2 minggu bersama Wali Kelas, atau komunikasi lanjutan dengan orang tua..."
                        className="w-full bg-white border-2 border-[#141418]/25 rounded-xl p-3 text-xs sm:text-sm text-[#141418] focus:outline-none focus:border-[#141418]"
                      />
                    </div>

                    {/* Status: Proses / Selesai */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-extrabold text-[#141418] block">
                        Status Pembinaan
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => setPembinaanStatus('Proses')}
                          className={`min-h-[44px] p-3 rounded-xl border-2 text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                            pembinaanStatus === 'Proses'
                              ? 'bg-[#FFF4CC] border-[#141418] text-[#141418] shadow-[2px_2px_0px_#141418]'
                              : 'bg-white border-[#141418]/20 text-[#52525B] hover:bg-[#FAF9F5]'
                          }`}
                        >
                          <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                          <div>
                            <span className="text-xs font-black block">Proses</span>
                            <span className="text-[10px] opacity-80 block">Masih dalam pemantauan / lanjutan</span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPembinaanStatus('Selesai')}
                          className={`min-h-[44px] p-3 rounded-xl border-2 text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                            pembinaanStatus === 'Selesai'
                              ? 'bg-emerald-50 border-[#141418] text-emerald-950 shadow-[2px_2px_0px_#141418]'
                              : 'bg-white border-[#141418]/20 text-[#52525B] hover:bg-[#FAF9F5]'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <div>
                            <span className="text-xs font-black block">Selesai</span>
                            <span className="text-[10px] opacity-80 block">Pembinaan &amp; restitusi tuntas</span>
                          </div>
                        </button>
                      </div>
                    </div>

                    {/* Checkbox Langsung Jadwalkan Sesi Layanan Konseling */}
                    <label className="flex items-start gap-3 p-3.5 min-h-[44px] rounded-xl bg-[#FFF4CC]/45 border-2 border-[#141418]/25 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={scheduleCounseling}
                        onChange={(e) => setScheduleCounseling(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-[#141418] rounded border-[#141418]/40 cursor-pointer"
                      />
                      <div className="flex-1">
                        <span className="text-xs font-extrabold text-[#141418] flex items-center gap-1.5">
                          <HeartHandshake className="w-4 h-4 text-[#141418]" />
                          <span>Langsung Jadwalkan Sesi Layanan Konseling</span>
                        </span>
                        <span className="text-[11px] text-[#52525B] block mt-0.5 leading-snug">
                          Buka form penjadwalan Layanan Konseling dengan data siswa &amp; topik pembinaan ini terisi otomatis setelah pembinaan disimpan.
                        </span>
                      </div>
                    </label>
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#FFFDF6] hover:bg-white text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Kembali ke Langkah 2</span>
                    </button>
                    <button
                      type="submit"
                      className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-sm font-extrabold shadow-[3px_3px_0px_#141418] active:translate-y-[1px] active:shadow-[2px_2px_0px_#141418] transition-all cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      <span>Simpan Pembinaan</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Tulisan kecil regulasi Permendikbudristek 46/2023 di bawah form */}
          <div className="pt-3 border-t border-[#141418]/12 flex items-start gap-2 text-[11px] text-[#52525B] leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[#141418] shrink-0 mt-0.5" />
            <p>
              Sesuai Permendikbudristek 46/2023, BK tidak memberikan sanksi. BK melakukan pembinaan, konseling, dan restitusi atas rujukan Catatan Kedisiplinan / Kesiswaan.
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}
