import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  FileCheck2,
  MoreVertical,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { Counselor, CounselingService, Student, ViolationRecord } from '../types';
import { SiBecikOwlMark } from './FloatingSiBecik';
import {
  SiBecikFormResult,
  SiBecikTarget,
  detectTargetFromView,
  formatDateLongId,
  formatResultToPlainText,
  parseNoteLocallyToForm,
  resolveRelativeDates,
  sanitizePrivacyNotes,
  toLocalYmd,
} from '../utils/siBecikFormatter';
import { showToast } from '../utils/toast';

export interface AiAssistantWidgetProps {
  counselor: Counselor;
  students?: Student[];
  services?: CounselingService[];
  violations?: ViolationRecord[];
  currentView?: string;
  onNavigateToTab?: (tab: string, searchQuery?: string) => void;
  onNavigateToForm?: (form: string, selectStudentId?: string) => void;
  isOpenModalOnStart?: boolean;
  fabEnabled?: boolean;
  onToggleFabEnabled?: (next: boolean) => void;
  onInputFocusChange?: (focused: boolean) => void;
  onClose?: () => void;
  hasExistingDraft?: (target: SiBecikTarget) => boolean;
  onApplyToForm?: (result: SiBecikFormResult, applyMode: 'replace' | 'append') => void;
}

const TARGET_OPTIONS: Array<{ id: SiBecikTarget; label: string; hint: string }> = [
  { id: 'jurnal', label: 'Jurnal Kegiatan', hint: '4 kolom ringkas' },
  { id: 'layanan', label: 'Laporan Layanan BK', hint: 'Konseling / klasikal / home visit' },
  { id: 'kasus', label: 'Catatan Kasus / Kedisiplinan', hint: 'Kejadian & kesepakatan' },
];

const EXAMPLE_JURNAL_8B =
  'Tadi masuk kelas 8B ketemu wali kelas, bahas siswa A yang sering alpa hari Senin dan belum kumpul tugas. Siswa A janji mulai besok masuk tepat waktu, rencana dicek lagi Senin depan bareng wali kelas.';

interface StoredSiBecikState {
  target?: SiBecikTarget;
  rawNote?: string;
  result?: SiBecikFormResult | null;
  privacyNotice?: string | null;
}

export default function AiAssistantWidget({
  counselor,
  students = [],
  currentView = '',
  fabEnabled = true,
  onToggleFabEnabled,
  onInputFocusChange,
  onClose,
  hasExistingDraft,
  onApplyToForm,
}: AiAssistantWidgetProps) {
  const storageKey = useMemo(
    () => `sikap_sibecik_form_draft_${counselor?.id || 'default'}`,
    [counselor?.id]
  );

  const autoTarget = useMemo<SiBecikTarget>(
    () => detectTargetFromView(currentView),
    [currentView]
  );

  const loadInitialState = (): StoredSiBecikState => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  };

  const initial = useMemo(loadInitialState, [storageKey]);

  const [target, setTarget] = useState<SiBecikTarget>(
    currentView ? autoTarget : initial.target || 'jurnal'
  );
  const [rawNote, setRawNote] = useState<string>(initial.rawNote || '');
  const [result, setResult] = useState<SiBecikFormResult | null>(
    initial.result && initial.result.target === (currentView ? autoTarget : initial.target || 'jurnal')
      ? initial.result
      : null
  );
  const [privacyNotice, setPrivacyNotice] = useState<string | null>(initial.privacyNotice || null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState<boolean>(false);
  const [applyConflictOpen, setApplyConflictOpen] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);

  // Sync auto-selection when opened from Jurnal / Layanan / Kedisiplinan
  useEffect(() => {
    if (!currentView) return;
    const detected = detectTargetFromView(currentView);
    setTarget(detected);
    setApplyConflictOpen(false);
    setResult((prev) => (prev && prev.target === detected ? prev : null));
  }, [currentView]);

  // Persist lightweight draft locally so "Hapus Chat" resets real saved state
  useEffect(() => {
    try {
      if (!rawNote.trim() && !result && !privacyNotice) {
        localStorage.removeItem(storageKey);
        return;
      }
      const payload: StoredSiBecikState = { target, rawNote, result, privacyNotice };
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
  }, [storageKey, target, rawNote, result, privacyNotice]);

  // Close overflow menu on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const handleSelectTarget = (nextTarget: SiBecikTarget) => {
    if (nextTarget === target) return;
    setTarget(nextTarget);
    setErrorMessage(null);
    setApplyConflictOpen(false);
    // Kembalikan ke editor jika hasil sebelumnya berbeda tujuan agar guru tidak salah pakai
    if (result && result.target !== nextTarget) {
      setResult(null);
    }
  };

  const handleConfirmClearAll = () => {
    setRawNote('');
    setResult(null);
    setPrivacyNotice(null);
    setErrorMessage(null);
    setApplyConflictOpen(false);
    setConfirmClearOpen(false);
    setMenuOpen(false);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore
    }
    showToast('Catatan Si Becik telah dihapus.', 'info');
  };

  const handleUseExample = () => {
    setTarget('jurnal');
    setRawNote(EXAMPLE_JURNAL_8B);
    setResult(null);
    setPrivacyNotice(null);
    setErrorMessage(null);
    setApplyConflictOpen(false);
  };

  const handleFormatNote = async () => {
    const trimmed = rawNote.trim();
    if (!trimmed) {
      setErrorMessage('Tempel atau tulis catatan acak terlebih dahulu.');
      return;
    }

    setErrorMessage(null);
    setApplyConflictOpen(false);
    setIsProcessing(true);

    const now = new Date();
    const referenceDateIso = toLocalYmd(now);
    const referenceDateLabel = formatDateLongId(now);

    // 1. Samarkan nama siswa asli / NISN / no. HP / ortu / alamat SEBELUM diproses
    const privacy = sanitizePrivacyNotes(trimmed, students);
    setPrivacyNotice(privacy.summaryMessage);

    // 2. Ubah tanggal relatif (besok, lusa, Senin depan, dst.) menjadi tanggal nyata hari ini
    const dateResolved = resolveRelativeDates(privacy.sanitizedText, now);

    try {
      const resp = await fetch('/api/gemini/daily-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rapikan-jadi-form',
          payload: {
            target,
            sanitizedNote: dateResolved.text,
            referenceDateIso,
            referenceDateLabel,
          },
        }),
      });

      let formatted: SiBecikFormResult | null = null;
      if (resp.ok) {
        const json = await resp.json().catch(() => null);
        if (json?.success && json?.source === 'ai' && json?.data && typeof json.data === 'object') {
          const d = json.data as Record<string, unknown>;
          const str = (key: string) => (typeof d[key] === 'string' ? (d[key] as string).trim() : '');
          const detectedClass = str('detectedClass') || undefined;

          if (target === 'jurnal') {
            formatted = {
              target: 'jurnal',
              jurnal: {
                kegiatan: str('kegiatan'),
                pelaksanaan: str('pelaksanaan'),
                hasil: str('hasil'),
                rencanaTindakLanjut: str('rencanaTindakLanjut'),
                detectedClass,
              },
              dateConversions: dateResolved.conversions,
              referenceDateFormatted: referenceDateLabel,
              source: 'ai',
            };
          } else if (target === 'layanan') {
            const ymd = str('tanggalTindakLanjutYmd');
            formatted = {
              target: 'layanan',
              layanan: {
                jenisLayanan: str('jenisLayanan'),
                pelaksanaan: str('pelaksanaan'),
                hasil: str('hasil'),
                kesepakatan: str('kesepakatan'),
                rencanaTindakLanjut: str('rencanaTindakLanjut'),
                tanggalTindakLanjut: str('tanggalTindakLanjut'),
                tanggalTindakLanjutYmd: /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : undefined,
                detectedClass,
              },
              dateConversions: dateResolved.conversions,
              referenceDateFormatted: referenceDateLabel,
              source: 'ai',
            };
          } else {
            const ymd = str('tanggalTindakLanjutYmd');
            formatted = {
              target: 'kasus',
              kasus: {
                kejadian: str('kejadian'),
                keterangan: str('keterangan'),
                kesepakatan: str('kesepakatan'),
                rencanaTindakLanjut: str('rencanaTindakLanjut'),
                tanggalTindakLanjut: str('tanggalTindakLanjut'),
                tanggalTindakLanjutYmd: /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : undefined,
                detectedClass,
              },
              dateConversions: dateResolved.conversions,
              referenceDateFormatted: referenceDateLabel,
              source: 'ai',
            };
          }
        }
      }

      // Fallback deterministik lokal (tanpa mengarang fakta / template)
      if (!formatted) {
        formatted = parseNoteLocallyToForm(target, privacy.sanitizedText, now);
      }

      setResult(formatted);
    } catch {
      const localFallback = parseNoteLocallyToForm(target, privacy.sanitizedText, now);
      setResult(localFallback);
    } finally {
      setIsProcessing(false);
    }
  };

  const updateJurnalField = (
    field: 'kegiatan' | 'pelaksanaan' | 'hasil' | 'rencanaTindakLanjut',
    value: string
  ) => {
    setResult((prev) =>
      prev && prev.jurnal
        ? { ...prev, jurnal: { ...prev.jurnal, [field]: value } }
        : prev
    );
  };

  const updateLayananField = (
    field:
      | 'jenisLayanan'
      | 'pelaksanaan'
      | 'hasil'
      | 'kesepakatan'
      | 'rencanaTindakLanjut'
      | 'tanggalTindakLanjut',
    value: string
  ) => {
    setResult((prev) =>
      prev && prev.layanan
        ? { ...prev, layanan: { ...prev.layanan, [field]: value } }
        : prev
    );
  };

  const updateKasusField = (
    field: 'kejadian' | 'keterangan' | 'kesepakatan' | 'rencanaTindakLanjut' | 'tanggalTindakLanjut',
    value: string
  ) => {
    setResult((prev) =>
      prev && prev.kasus
        ? { ...prev, kasus: { ...prev.kasus, [field]: value } }
        : prev
    );
  };

  const handleCopyAll = async () => {
    if (!result) return;
    const text = formatResultToPlainText(result);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showToast('Hasil berhasil disalin.', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast('Tidak dapat menyalin otomatis. Silakan salin manual.', 'error');
    }
  };

  const handleApplyClick = () => {
    if (!result) return;
    if (hasExistingDraft && hasExistingDraft(result.target)) {
      setApplyConflictOpen(true);
      return;
    }
    if (onApplyToForm) {
      onApplyToForm(result, 'replace');
    } else {
      handleCopyAll();
    }
  };

  const handleConfirmApplyMode = (mode: 'replace' | 'append') => {
    if (!result) return;
    setApplyConflictOpen(false);
    if (onApplyToForm) {
      onApplyToForm(result, mode);
    }
  };

  const handleResetAll = () => {
    setRawNote('');
    setResult(null);
    setPrivacyNotice(null);
    setErrorMessage(null);
    setApplyConflictOpen(false);
  };

  const renderEditableField = ({
    id,
    label,
    value,
    onChange,
    multiline = true,
    rows = 2,
    placeholder,
  }: {
    id: string;
    label: string;
    value: string;
    onChange: (val: string) => void;
    multiline?: boolean;
    rows?: number;
    placeholder?: string;
  }) => {
    const isEmpty = !value.trim();
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={id}
            className="text-[12px] font-extrabold uppercase tracking-wide text-[#141418]"
          >
            {label}
          </label>
          {isEmpty && (
            <span className="text-[11px] font-semibold text-[#64748b]">
              Belum ada di catatan
            </span>
          )}
        </div>
        {multiline ? (
          <textarea
            id={id}
            rows={rows}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={() => onInputFocusChange?.(true)}
            onBlur={() => onInputFocusChange?.(false)}
            placeholder={placeholder || 'Kosong — isi bila perlu'}
            className={`w-full rounded-xl border-2 px-3 py-2.5 text-[14px] leading-relaxed text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#141418]/20 resize-y ${
              isEmpty
                ? 'border-[#cbd5e1] bg-[#FAF9F5] placeholder:text-[#94a3b8]'
                : 'border-[#141418] bg-white'
            }`}
          />
        ) : (
          <input
            id={id}
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={() => onInputFocusChange?.(true)}
            onBlur={() => onInputFocusChange?.(false)}
            placeholder={placeholder || 'Kosong — isi bila perlu'}
            className={`w-full min-h-[44px] rounded-xl border-2 px-3 py-2 text-[14px] text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#141418]/20 ${
              isEmpty
                ? 'border-[#cbd5e1] bg-[#FAF9F5] placeholder:text-[#94a3b8]'
                : 'border-[#141418] bg-white'
            }`}
          />
        )}
      </div>
    );
  };

  return (
    <section
      aria-label="Si Becik — Rapikan Jadi Form"
      className="w-full bg-white border-2 border-[#141418] rounded-[18px] shadow-[5px_5px_0px_#141418] overflow-hidden flex flex-col"
    >
      {/* Header flat Tactile Neo-Swiss */}
      <header className="flex items-center justify-between gap-2 px-4 py-3 bg-[#FAF9F5] border-b-2 border-[#141418] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white border-2 border-[#141418] flex items-center justify-center shrink-0">
            <SiBecikOwlMark className="w-5 h-5 text-[#141418]" />
          </div>
          <div className="min-w-0">
            <h2
              className="text-[18px] font-extrabold text-[#141418] leading-tight truncate"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
            >
              Si Becik
            </h2>
            <p className="text-[12px] font-semibold text-[#3d4947] leading-tight truncate">
              Rapikan Jadi Form
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => {
                setMenuOpen((prev) => !prev);
                setConfirmClearOpen(false);
              }}
              aria-label="Menu Si Becik"
              aria-expanded={menuOpen}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white border-2 border-[#141418] flex items-center justify-center text-[#141418] hover:bg-[#FFC224]/25 active:translate-y-[1px] cursor-pointer"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-[50px] z-30 w-64 bg-white border-2 border-[#141418] rounded-xl shadow-[4px_4px_0px_#141418] p-2 space-y-1">
                {typeof onToggleFabEnabled === 'function' && (
                  <button
                    type="button"
                    onClick={() => onToggleFabEnabled(!fabEnabled)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-left text-[13px] font-bold text-[#141418] hover:bg-[#FAF9F5] cursor-pointer"
                  >
                    <span>Tombol Melayang</span>
                    <span
                      className={`px-2 py-0.5 rounded-md border border-[#141418] text-[11px] font-extrabold ${
                        fabEnabled ? 'bg-[#00685f] text-white' : 'bg-[#e2e8f0] text-[#334155]'
                      }`}
                    >
                      {fabEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(true)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg flex items-center gap-2 text-left text-[13px] font-bold text-[#B42318] hover:bg-[#FFE5E0]/60 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Hapus Chat</span>
                </button>

                {confirmClearOpen && (
                  <div className="mt-1 p-2.5 rounded-lg bg-[#FFE5E0] border-2 border-[#141418] space-y-2">
                    <p className="text-[12px] font-bold text-[#141418] leading-snug">
                      Hapus semua catatan dan hasil yang sedang terbuka?
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleConfirmClearAll}
                        className="flex-1 min-h-[38px] rounded-lg bg-[#B42318] text-white border border-[#141418] text-[12px] font-extrabold cursor-pointer"
                      >
                        Ya, Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearOpen(false)}
                        className="flex-1 min-h-[38px] rounded-lg bg-white text-[#141418] border border-[#141418] text-[12px] font-bold cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Si Becik"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white border-2 border-[#141418] flex items-center justify-center text-[#141418] hover:bg-[#FFE5E0]/70 active:translate-y-[1px] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </header>

      {/* Isi 3 langkah dalam 1 panel */}
      <div className="p-4 sm:p-5 space-y-5 overflow-y-auto">
        {/* Langkah 1: Pilih tujuan */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-extrabold uppercase tracking-wider text-[#141418]">
              1. Mau dijadikan apa?
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="Pilih tujuan form">
            {TARGET_OPTIONS.map((opt) => {
              const active = target === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleSelectTarget(opt.id)}
                  className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border-2 border-[#141418] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#141418] text-white shadow-[2px_2px_0px_#FFC224]'
                      : 'bg-[#FAF9F5] text-[#141418] hover:bg-[#FFC224]/25'
                  }`}
                >
                  <span className="text-[14px] font-extrabold leading-tight">{opt.label}</span>
                  <span
                    className={`text-[11px] font-semibold shrink-0 ${
                      active ? 'text-[#FFC224]' : 'text-[#3d4947]'
                    }`}
                  >
                    {opt.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Langkah 2: Tempel catatan */}
        {!result && (
          <div className="space-y-2.5">
            <label
              htmlFor="sibecik-raw-note"
              className="block text-[12px] font-extrabold uppercase tracking-wider text-[#141418]"
            >
              2. Tempel catatan acak
            </label>

            <textarea
              id="sibecik-raw-note"
              rows={6}
              value={rawNote}
              onChange={(e) => {
                setRawNote(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              onFocus={() => onInputFocusChange?.(true)}
              onBlur={() => onInputFocusChange?.(false)}
              placeholder="Tempel catatan acak di sini. Contoh: tadi ketemu wali kelas, siswa A sering alpa Senin, sudah janji..."
              className="w-full min-h-[144px] rounded-xl border-2 border-[#141418] bg-white px-3.5 py-3 text-[15px] leading-relaxed text-[#141418] placeholder:text-[#64748b] focus:outline-none focus:ring-2 focus:ring-[#141418]/20 resize-y"
            />

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
              <p className="text-[12px] font-semibold text-[#3d4947]">
                Jangan tulis nama asli/NISN, cukup Siswa A, Siswa B.
              </p>
              <button
                type="button"
                onClick={handleUseExample}
                className="self-start sm:self-auto text-[12px] font-extrabold text-[#00685f] underline underline-offset-2 hover:text-[#005049] cursor-pointer"
              >
                Contoh catatan jurnal 8B
              </button>
            </div>

            {errorMessage && (
              <p className="text-[12px] font-bold text-[#B42318] bg-[#FFE5E0] border border-[#141418] rounded-lg px-3 py-2">
                {errorMessage}
              </p>
            )}

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleFormatNote}
              className="w-full min-h-[48px] mt-1 rounded-xl bg-[#FFC224] hover:bg-[#f5b716] disabled:opacity-60 text-[#141418] border-2 border-[#141418] shadow-[3px_3px_0px_#141418] active:translate-y-[1px] text-[15px] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
            >
              <FileCheck2 className="w-5 h-5" />
              <span>{isProcessing ? 'Merapikan...' : 'Rapikan Sekarang'}</span>
            </button>
          </div>
        )}

        {/* Langkah 3: Hasil dalam field terpisah yang bisa diedit */}
        {result && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-extrabold uppercase tracking-wider text-[#141418]">
                3. Periksa &amp; edit hasil
              </p>
              <span className="text-[11px] font-bold text-[#3d4947]">
                {result.source === 'ai' ? 'Dirapikan otomatis' : 'Dirapikan lokal'}
              </span>
            </div>

            {privacyNotice && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[#e6f4f1] border-2 border-[#141418] text-[#0b1c30]">
                <ShieldCheck className="w-4 h-4 text-[#00685f] shrink-0 mt-0.5" />
                <p className="text-[12px] font-bold leading-snug">{privacyNotice}</p>
              </div>
            )}

            {result.dateConversions.length > 0 && (
              <div className="p-3 rounded-xl bg-[#FAF9F5] border-2 border-[#cbd5e1] text-[12px] text-[#3d4947] space-y-1">
                <p className="font-extrabold text-[#141418]">
                  Tanggal relatif disesuaikan (acuan: {result.referenceDateFormatted}):
                </p>
                <p className="leading-snug">
                  {result.dateConversions
                    .map((c) => `"${c.phrase}" → ${c.formattedDate}`)
                    .join(' · ')}
                </p>
              </div>
            )}

            <div className="space-y-3">
              {result.target === 'jurnal' && result.jurnal && (
                <>
                  {renderEditableField({
                    id: 'sibecik-jurnal-kegiatan',
                    label: 'Kegiatan',
                    value: result.jurnal.kegiatan,
                    onChange: (v) => updateJurnalField('kegiatan', v),
                    rows: 2,
                  })}
                  {renderEditableField({
                    id: 'sibecik-jurnal-pelaksanaan',
                    label: 'Pelaksanaan',
                    value: result.jurnal.pelaksanaan,
                    onChange: (v) => updateJurnalField('pelaksanaan', v),
                    rows: 3,
                  })}
                  {renderEditableField({
                    id: 'sibecik-jurnal-hasil',
                    label: 'Hasil',
                    value: result.jurnal.hasil,
                    onChange: (v) => updateJurnalField('hasil', v),
                    rows: 2,
                  })}
                  {renderEditableField({
                    id: 'sibecik-jurnal-rtl',
                    label: 'Rencana Tindak Lanjut',
                    value: result.jurnal.rencanaTindakLanjut,
                    onChange: (v) => updateJurnalField('rencanaTindakLanjut', v),
                    rows: 2,
                  })}
                </>
              )}

              {result.target === 'layanan' && result.layanan && (
                <>
                  {renderEditableField({
                    id: 'sibecik-layanan-jenis',
                    label: 'Jenis Layanan',
                    value: result.layanan.jenisLayanan,
                    onChange: (v) => updateLayananField('jenisLayanan', v),
                    multiline: false,
                  })}
                  {renderEditableField({
                    id: 'sibecik-layanan-pelaksanaan',
                    label: 'Pelaksanaan',
                    value: result.layanan.pelaksanaan,
                    onChange: (v) => updateLayananField('pelaksanaan', v),
                    rows: 3,
                  })}
                  {renderEditableField({
                    id: 'sibecik-layanan-hasil',
                    label: 'Hasil Pembicaraan',
                    value: result.layanan.hasil,
                    onChange: (v) => updateLayananField('hasil', v),
                    rows: 2,
                  })}
                  {renderEditableField({
                    id: 'sibecik-layanan-kesepakatan',
                    label: 'Kesepakatan',
                    value: result.layanan.kesepakatan,
                    onChange: (v) => updateLayananField('kesepakatan', v),
                    rows: 2,
                  })}
                  {renderEditableField({
                    id: 'sibecik-layanan-rtl',
                    label: 'Rencana Tindak Lanjut',
                    value: result.layanan.rencanaTindakLanjut,
                    onChange: (v) => updateLayananField('rencanaTindakLanjut', v),
                    rows: 2,
                  })}
                  {renderEditableField({
                    id: 'sibecik-layanan-tanggal',
                    label: 'Tanggal Tindak Lanjut',
                    value: result.layanan.tanggalTindakLanjut,
                    onChange: (v) => updateLayananField('tanggalTindakLanjut', v),
                    multiline: false,
                  })}
                </>
              )}

              {result.target === 'kasus' && result.kasus && (
                <>
                  {renderEditableField({
                    id: 'sibecik-kasus-kejadian',
                    label: 'Kejadian',
                    value: result.kasus.kejadian,
                    onChange: (v) => updateKasusField('kejadian', v),
                    rows: 2,
                  })}
                  {renderEditableField({
                    id: 'sibecik-kasus-keterangan',
                    label: 'Keterangan yang Digali',
                    value: result.kasus.keterangan,
                    onChange: (v) => updateKasusField('keterangan', v),
                    rows: 3,
                  })}
                  {renderEditableField({
                    id: 'sibecik-kasus-kesepakatan',
                    label: 'Kesepakatan',
                    value: result.kasus.kesepakatan,
                    onChange: (v) => updateKasusField('kesepakatan', v),
                    rows: 2,
                  })}
                  {renderEditableField({
                    id: 'sibecik-kasus-rtl',
                    label: 'Rencana Tindak Lanjut',
                    value: result.kasus.rencanaTindakLanjut,
                    onChange: (v) => updateKasusField('rencanaTindakLanjut', v),
                    rows: 2,
                  })}
                  {renderEditableField({
                    id: 'sibecik-kasus-tanggal',
                    label: 'Tanggal Tindak Lanjut',
                    value: result.kasus.tanggalTindakLanjut,
                    onChange: (v) => updateKasusField('tanggalTindakLanjut', v),
                    multiline: false,
                  })}
                </>
              )}
            </div>

            <p className="text-[12px] font-semibold text-[#3d4947]">
              Pakai ke Form hanya mengisi kolom. Data belum tersimpan sebelum Anda menekan Simpan.
            </p>

            {applyConflictOpen && (
              <div className="p-3.5 rounded-xl bg-[#FFC224]/25 border-2 border-[#141418] space-y-2.5">
                <p className="text-[13px] font-extrabold text-[#141418]">
                  Form tujuan sudah berisi data. Pilih cara memasukkan hasil:
                </p>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleConfirmApplyMode('replace')}
                    className="min-h-[44px] rounded-xl bg-[#141418] text-white border-2 border-[#141418] text-[13px] font-extrabold cursor-pointer"
                  >
                    Timpa
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmApplyMode('append')}
                    className="min-h-[44px] rounded-xl bg-[#00685f] text-white border-2 border-[#141418] text-[13px] font-extrabold cursor-pointer"
                  >
                    Tambahkan
                  </button>
                  <button
                    type="button"
                    onClick={() => setApplyConflictOpen(false)}
                    className="min-h-[44px] rounded-xl bg-white text-[#141418] border-2 border-[#141418] text-[13px] font-bold cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                onClick={handleApplyClick}
                className="w-full min-h-[48px] rounded-xl bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] shadow-[3px_3px_0px_#141418] active:translate-y-[1px] text-[15px] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileCheck2 className="w-5 h-5" />
                <span>Pakai ke Form</span>
              </button>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleCopyAll}
                  className="min-h-[44px] px-2 rounded-xl bg-white hover:bg-[#FAF9F5] text-[#141418] border-2 border-[#141418] text-[13px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-4 h-4 text-[#00685f]" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Disalin' : 'Salin'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="min-h-[44px] px-2 rounded-xl bg-white hover:bg-[#FAF9F5] text-[#141418] border-2 border-[#141418] text-[13px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Ulangi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setApplyConflictOpen(false);
                  }}
                  className="min-h-[44px] px-2 rounded-xl bg-white hover:bg-[#FAF9F5] text-[#141418] border-2 border-[#141418] text-[13px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Edit Catatan</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
