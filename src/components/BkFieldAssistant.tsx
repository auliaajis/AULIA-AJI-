import React, { useState } from 'react';
import { apiFetch } from '../utils/apiFetch';
import {
  AlertCircle,
  Check,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import type { Student } from '../types';
import {
  BkReminderItem,
  maskStudentNamesAndNisn,
} from '../utils/bkAssistantRules';

export type BkFieldKind =
  | 'pelaksanaan'
  | 'hasil'
  | 'kesepakatan'
  | 'tindak_lanjut'
  | 'kesimpulan_evaluasi';

export interface BkAssistantContext {
  komponen?: string;
  bidang?: string;
  teknik?: string;
  jenisMasalah?: string;
  tujuanLayanan?: string;
  sasaranScope?: string;
  pihakTerkait?: string;
  layananKe?: number;
  catatanLain?: string;
}

export interface BkSuggestionItem {
  approach: string;
  suggestionType: 'rapikan' | 'lanjutkan' | 'contoh';
  text: string;
  reason: string;
  recommendedTechnique?: string;
}

interface BkFieldAssistantProps {
  fieldKind: BkFieldKind;
  value: string;
  onApply: (nextText: string) => void;
  context: BkAssistantContext;
  students?: Student[];
  disabled?: boolean;
}

function getTypeLabel(type: BkSuggestionItem['suggestionType']): {
  label: string;
  className: string;
} {
  if (type === 'rapikan') {
    return {
      label: 'Rapikan Tulisan Saya',
      className: 'bg-[#E6F4F1] text-[#00685f] border-[#00685f]',
    };
  }
  if (type === 'lanjutkan') {
    return {
      label: 'Lanjutkan Kalimat',
      className: 'bg-[#E8F0FF] text-[#143B9E] border-[#143B9E]',
    };
  }
  return {
    label: 'Contoh — sesuaikan sebelum dipakai',
    className: 'bg-[#FFF4CC] text-[#7A5300] border-[#7A5300]',
  };
}

export const BkFieldAssistant: React.FC<BkFieldAssistantProps> = ({
  fieldKind,
  value,
  onApply,
  context,
  students = [],
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [suggestions, setSuggestions] = useState<BkSuggestionItem[]>([]);
  const [seenTexts, setSeenTexts] = useState<string[]>([]);
  const [variationSeed, setVariationSeed] = useState(0);
  const [privacyNotice, setPrivacyNotice] = useState<string>('');
  const [partialEditIndex, setPartialEditIndex] = useState<number | null>(null);
  const [partialDraft, setPartialDraft] = useState<string>('');

  const hasExistingText = String(value || '').trim().length > 0;

  const fetchSuggestions = async (nextSeed: number, excludeList: string[]) => {
    setIsOpen(true);
    setIsLoading(true);
    setErrorMsg('');
    setPartialEditIndex(null);
    setPrivacyNotice('');

    try {
      const maskedDraft = maskStudentNamesAndNisn(value, students);
      const maskedNotes = maskStudentNamesAndNisn(context.catatanLain || '', students);
      const totalReplaced = maskedDraft.replacedCount + maskedNotes.replacedCount;
      if (totalReplaced > 0) {
        setPrivacyNotice(
          `${totalReplaced} nama siswa atau NISN disamarkan sementara menjadi Siswa A/B sebelum meminta saran.`
        );
      }

      const res = await apiFetch('/api/gemini/bk-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fieldKind,
          currentText: maskedDraft.maskedText,
          context: {
            ...context,
            catatanLain: maskedNotes.maskedText,
          },
          excludeTexts: excludeList,
          variationSeed: nextSeed,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !Array.isArray(data?.suggestions)) {
        setErrorMsg(
          data?.error || 'Saran belum dapat dimuat saat ini. Silakan coba lagi atau tulis manual.'
        );
        setSuggestions([]);
        return;
      }

      const list: BkSuggestionItem[] = data.suggestions.slice(0, 3);
      setSuggestions(list);
      setSeenTexts((prev) => [...prev, ...list.map((s) => s.text)].slice(-9));
    } catch {
      setErrorMsg('Koneksi bermasalah saat meminta saran. Silakan coba lagi.');
      setSuggestions([]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenClick = () => {
    const nextSeed = variationSeed + 1;
    setVariationSeed(nextSeed);
    fetchSuggestions(nextSeed, []);
  };

  const handleAskAnother = () => {
    const nextSeed = variationSeed + 1;
    setVariationSeed(nextSeed);
    fetchSuggestions(nextSeed, seenTexts);
  };

  const handleClose = () => {
    setIsOpen(false);
    setSuggestions([]);
    setErrorMsg('');
    setPartialEditIndex(null);
    setPrivacyNotice('');
  };

  const handleApplyFull = (text: string) => {
    onApply(text);
    handleClose();
  };

  const handleStartPartial = (idx: number, text: string) => {
    setPartialEditIndex(idx);
    setPartialDraft(text);
  };

  const handleApplyPartial = () => {
    const clean = partialDraft.trim();
    if (!clean) return;
    if (hasExistingText) {
      const separator = value.trim().endsWith('.') ? ' ' : '. ';
      onApply(`${value.trim()}${separator}${clean}`);
    } else {
      onApply(clean);
    }
    handleClose();
  };

  return (
    <div className="mt-1.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={disabled || isLoading}
          onClick={handleOpenClick}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FAF9F5] hover:bg-[#FFF4CC] border-[1.5px] border-[#141418] text-[11px] font-extrabold text-[#141418] cursor-pointer disabled:opacity-50"
        >
          {isLoading ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <RefreshCw className="w-3 h-3 text-[#00685f]" />
          )}
          <span>Minta Saran</span>
        </button>

        {isOpen && (
          <button
            type="button"
            onClick={handleClose}
            className="text-[11px] font-bold text-[#52525B] hover:text-[#141418] inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>Tutup</span>
          </button>
        )}
      </div>

      {isOpen && (
        <div className="bg-[#FAF9F5] border-2 border-[#141418] rounded-xl p-3 space-y-2.5 shadow-[2px_2px_0px_#141418]">
          <div className="flex items-center justify-between border-b border-[#141418]/15 pb-1.5">
            <span className="text-[11px] font-extrabold text-[#00685f] tracking-wide">
              Ngelingake
            </span>
          </div>
          {privacyNotice && (
            <p className="text-[11px] font-semibold text-[#00685f] bg-[#E6F4F1] border border-[#00685f]/40 rounded-lg px-2.5 py-1.5">
              {privacyNotice}
            </p>
          )}

          {isLoading && (
            <div className="py-3 flex items-center gap-2 text-xs font-bold text-[#52525B]">
              <Loader2 className="w-4 h-4 animate-spin text-[#00685f]" />
              <span>Menyusun 3 pilihan berdasarkan data form...</span>
            </div>
          )}

          {!isLoading && errorMsg && (
            <div className="p-2.5 rounded-lg bg-[#FFF0F3] border border-[#B42318]/40 flex items-start gap-2 text-xs text-[#B42318] font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!isLoading && suggestions.length > 0 && (
            <div className="space-y-2.5">
              {suggestions.map((item, idx) => {
                const badge = getTypeLabel(item.suggestionType);
                const isEditingPartial = partialEditIndex === idx;

                return (
                  <div
                    key={`${idx}-${item.approach}`}
                    className="bg-white border-[1.5px] border-[#141418] rounded-xl p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-[#141418]">
                        {idx + 1}. {item.approach}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    {/* Side-by-side comparison if field already has content */}
                    {hasExistingText && !isEditingPartial ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px]">
                        <div className="p-2 rounded-lg bg-[#FAF9F5] border border-[#141418]/20">
                          <span className="text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                            Tulisan Saya
                          </span>
                          <p className="text-[#3d4947] leading-snug whitespace-pre-wrap">
                            {value}
                          </p>
                        </div>
                        <div className="p-2 rounded-lg bg-[#E6F4F1]/50 border border-[#00685f]/40">
                          <span className="text-[9.5px] font-bold uppercase text-[#00685f] block mb-0.5">
                            Versi Rapi
                          </span>
                          <p className="text-[#141418] font-medium leading-snug whitespace-pre-wrap">
                            {item.text}
                          </p>
                        </div>
                      </div>
                    ) : !isEditingPartial ? (
                      <p className="text-[12px] text-[#141418] font-medium leading-relaxed whitespace-pre-wrap">
                        {item.text}
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold uppercase text-[#52525B] block">
                          Pilih atau potong bagian yang ingin ditambahkan:
                        </label>
                        <textarea
                          rows={2}
                          value={partialDraft}
                          onChange={(e) => setPartialDraft(e.target.value)}
                          className="w-full p-2 bg-[#FAF9F5] border-[1.5px] border-[#141418] rounded-lg text-xs text-[#141418] font-medium"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleApplyPartial}
                            className="px-2.5 py-1 rounded-lg bg-[#00685f] text-white border border-[#141418] text-[11px] font-extrabold cursor-pointer inline-flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" />
                            <span>Sisipkan Bagian Ini</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPartialEditIndex(null)}
                            className="px-2.5 py-1 rounded-lg bg-white text-[#52525B] border border-[#141418]/40 text-[11px] font-bold cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    )}

                    <p className="text-[11px] text-[#52525B] font-medium leading-snug">
                      <span className="font-bold text-[#141418]">Alasan:</span> {item.reason}
                    </p>

                    {item.recommendedTechnique && (
                      <p className="text-[11px] text-[#00685f] font-semibold leading-snug">
                        <span className="font-bold">Teknik:</span> {item.recommendedTechnique}
                      </p>
                    )}

                    {!isEditingPartial && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {hasExistingText ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleApplyFull(item.text)}
                              className="px-2.5 py-1 rounded-lg bg-[#00685f] hover:bg-[#005049] text-white border border-[#141418] text-[11px] font-extrabold cursor-pointer"
                            >
                              Ganti dengan Saran
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartPartial(idx, item.text)}
                              className="px-2.5 py-1 rounded-lg bg-[#FAF9F5] hover:bg-[#FFF4CC] text-[#141418] border border-[#141418] text-[11px] font-bold cursor-pointer"
                            >
                              Pakai Sebagian
                            </button>
                            <button
                              type="button"
                              onClick={handleClose}
                              className="px-2.5 py-1 rounded-lg bg-white hover:bg-gray-100 text-[#52525B] border border-[#141418]/40 text-[11px] font-bold cursor-pointer"
                            >
                              Tetap Pakai Tulisan Saya
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleApplyFull(item.text)}
                              className="px-2.5 py-1 rounded-lg bg-[#00685f] hover:bg-[#005049] text-white border border-[#141418] text-[11px] font-extrabold cursor-pointer"
                            >
                              Pakai
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartPartial(idx, item.text)}
                              className="px-2.5 py-1 rounded-lg bg-[#FAF9F5] hover:bg-[#FFF4CC] text-[#141418] border border-[#141418] text-[11px] font-bold cursor-pointer"
                            >
                              Pakai Sebagian
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleAskAnother}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#FFF4CC] border-[1.5px] border-[#141418] text-[11px] font-extrabold text-[#141418] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Minta Saran Lain</span>
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-gray-100 border border-[#141418]/40 text-[11px] font-bold text-[#52525B] cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface BkReminderStripProps {
  reminders: BkReminderItem[];
  onApplyFix: (item: BkReminderItem) => void;
  onDismiss: (id: string) => void;
  onContinueAnyway?: () => void;
  continueLabel?: string;
}

export const BkReminderStrip: React.FC<BkReminderStripProps> = ({
  reminders,
  onApplyFix,
  onDismiss,
  onContinueAnyway,
  continueLabel = 'Tetap Lanjut',
}) => {
  if (!reminders || reminders.length === 0) return null;

  return (
    <div className="space-y-2">
      {reminders.slice(0, 2).map((item) => (
        <div
          key={item.id}
          className="px-3 py-2.5 rounded-xl bg-[#FFF8E1] border-2 border-[#141418] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-[#7A5300] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-extrabold text-[#141418] leading-snug">{item.issue}</p>
              <p className="text-[11px] font-medium text-[#52525B] mt-0.5 leading-snug">
                {item.why}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 pl-6 sm:pl-0">
            {item.actionLabel && item.fixType && (
              <button
                type="button"
                onClick={() => onApplyFix(item)}
                className="px-2.5 py-1 rounded-lg bg-[#00685f] hover:bg-[#005049] text-white border border-[#141418] text-[11px] font-extrabold whitespace-nowrap cursor-pointer"
              >
                {item.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDismiss(item.id)}
              className="px-2 py-1 rounded-lg bg-white hover:bg-gray-100 text-[#52525B] border border-[#141418]/40 text-[11px] font-bold whitespace-nowrap cursor-pointer"
            >
              Abaikan
            </button>
          </div>
        </div>
      ))}

      {onContinueAnyway && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onContinueAnyway}
            className="px-3 py-1.5 rounded-lg bg-[#141418] text-white text-[11px] font-extrabold cursor-pointer"
          >
            {continueLabel}
          </button>
        </div>
      )}
    </div>
  );
};
