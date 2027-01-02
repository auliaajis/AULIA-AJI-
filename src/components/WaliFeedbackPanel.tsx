import React, { useMemo, useState } from 'react';
import { MessageSquarePlus, MessageSquareText, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { ViolationRecord } from '../types';
import type { DelegationActionPayload } from './CaseAiAdvisorCard';

interface WaliFeedbackPanelProps {
  violation: ViolationRecord;
  onDelegationAction?: (payload: DelegationActionPayload) => void;
}

const QUICK_FEEDBACK_CHIPS = [
  'Siswa sudah diajak bicara secara pribadi',
  'Orang tua sudah dihubungi lewat WA',
  'Kondisi membaik, dipantau 1 minggu',
  'Perlu tindak lanjut bersama Guru BK',
];

function formatFeedbackDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function WaliFeedbackPanel({
  violation,
  onDelegationAction,
}: WaliFeedbackPanelProps) {
  const [isOpenForm, setIsOpenForm] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [showAllNotes, setShowAllNotes] = useState(false);

  const delegation = violation.delegation || null;
  const isActivelyDelegated = delegation?.status === 'aktif';

  const feedbackEntries = useMemo(() => {
    const history = Array.isArray(violation.delegationHistory) ? violation.delegationHistory : [];
    return history
      .filter((entry) => entry && entry.action === 'laporan_wali' && String(entry.note || '').trim().length > 0)
      .slice()
      .reverse();
  }, [violation.delegationHistory]);

  const hasFallbackReportNote =
    Boolean(delegation?.reportNote && String(delegation.reportNote).trim().length > 0) &&
    feedbackEntries.length === 0;

  if (!isActivelyDelegated && feedbackEntries.length === 0 && !hasFallbackReportNote) {
    return null;
  }

  const visibleEntries = showAllNotes ? feedbackEntries : feedbackEntries.slice(0, 3);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = noteText.trim();
    if (!cleaned) {
      setErrorMsg('Tuliskan catatan umpan balik singkat terlebih dahulu.');
      return;
    }
    if (!onDelegationAction) return;

    onDelegationAction({
      violationId: violation.id,
      action: 'laporan_wali',
      waliName: delegation?.waliName,
      waliClass: delegation?.waliClass || violation.studentClass,
      note: cleaned,
    });
    setNoteText('');
    setErrorMsg('');
    setIsOpenForm(false);
  };

  return (
    <div className="rounded-[13px] bg-[#FFFDF6] border-[1.6px] border-[#141418] p-3 space-y-2.5 shadow-[2px_2px_0px_#141418]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <MessageSquareText className="w-4 h-4 text-[#141418] shrink-0" />
          <div className="min-w-0">
            <p className="text-[11.5px] font-extrabold text-[#141418] leading-snug">
              Catatan Umpan Balik Wali Kelas
            </p>
            {delegation?.waliName && (
              <p className="text-[10px] font-semibold text-[#52525B] leading-tight">
                {delegation.waliName}
                {delegation.waliClass ? ` · Kelas ${delegation.waliClass}` : ''}
              </p>
            )}
          </div>
        </div>

        <span
          className={`px-2 py-0.5 rounded-full border-[1.3px] border-[#141418] font-mono text-[9.5px] font-bold uppercase whitespace-nowrap shrink-0 ${
            isActivelyDelegated
              ? 'bg-[#E8F0FF] text-[#143B9E]'
              : delegation?.status === 'dikembalikan_bk'
                ? 'bg-[#FFE5E0] text-[#B42318]'
                : 'bg-[#E7FBF0] text-[#05603A]'
          }`}
        >
          {isActivelyDelegated
            ? 'Aktif'
            : delegation?.status === 'dikembalikan_bk'
              ? 'Dikembalikan'
              : 'Tercatat'}
        </span>
      </div>

      {/* Daftar Catatan Umpan Balik */}
      {feedbackEntries.length > 0 ? (
        <div className="space-y-1.5">
          {visibleEntries.map((entry) => (
            <div
              key={entry.id}
              className="rounded-[10px] bg-white border border-[#141418]/20 px-2.5 py-2 space-y-0.5"
            >
              <p className="text-[11.5px] font-medium text-[#141418] leading-snug whitespace-pre-line">
                {entry.note}
              </p>
              <p className="text-[10px] font-semibold text-[#52525B] tabular-nums">
                {entry.byName || entry.waliName || 'Wali Kelas'}
                {entry.at ? ` · ${formatFeedbackDate(entry.at)}` : ''}
              </p>
            </div>
          ))}

          {feedbackEntries.length > 3 && (
            <button
              type="button"
              onClick={() => setShowAllNotes((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-[#143B9E] hover:underline cursor-pointer"
            >
              {showAllNotes ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Ringkas catatan</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>Lihat semua catatan ({feedbackEntries.length})</span>
                </>
              )}
            </button>
          )}
        </div>
      ) : hasFallbackReportNote ? (
        <div className="rounded-[10px] bg-white border border-[#141418]/20 px-2.5 py-2 space-y-0.5">
          <p className="text-[11.5px] font-medium text-[#141418] leading-snug whitespace-pre-line">
            {delegation?.reportNote}
          </p>
          <p className="text-[10px] font-semibold text-[#52525B] tabular-nums">
            {delegation?.waliName || 'Wali Kelas'}
            {delegation?.reportedAt ? ` · ${formatFeedbackDate(delegation.reportedAt)}` : ''}
          </p>
        </div>
      ) : (
        <p className="text-[11px] font-medium text-[#52525B] leading-snug">
          Belum ada catatan perkembangan dari wali kelas.
        </p>
      )}

      {/* Tombol / Form Tambah Catatan Cepat */}
      {isActivelyDelegated && onDelegationAction && (
        !isOpenForm ? (
          <button
            type="button"
            onClick={() => {
              setIsOpenForm(true);
              setErrorMsg('');
            }}
            className="w-full min-h-[38px] px-3 rounded-[10px] bg-[#FFC224] hover:bg-[#FFB700] text-[#141418] border-[1.5px] border-[#141418] shadow-[1.5px_1.5px_0px_#141418] text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
            <span>Tambah Catatan Umpan Balik</span>
          </button>
        ) : (
          <form onSubmit={handleSave} className="rounded-[10px] bg-white border border-[#141418]/30 p-2.5 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_FEEDBACK_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setNoteText((prev) => (prev.trim() ? `${prev.trim()}\n${chip}` : chip));
                    setErrorMsg('');
                  }}
                  className="px-2 py-1 rounded-[8px] bg-[#FAF9F5] hover:bg-[#FFF3CC] border border-[#141418]/25 text-[10px] font-bold text-[#141418] text-left cursor-pointer transition-colors"
                >
                  + {chip}
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              value={noteText}
              onChange={(e) => {
                setNoteText(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="Tulis perkembangan singkat dari wali kelas..."
              className="w-full rounded-[9px] border-[1.4px] border-[#141418]/30 bg-[#FAF9F5] px-2.5 py-2 text-[11.5px] font-medium text-[#141418] leading-snug focus:bg-white focus:outline-none focus:border-[#141418]"
            />

            {errorMsg && (
              <p className="text-[10.5px] font-bold text-[#B42318]">{errorMsg}</p>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsOpenForm(false);
                  setNoteText('');
                  setErrorMsg('');
                }}
                className="min-h-[38px] px-3 rounded-[9px] bg-[#FAF9F5] hover:bg-[#ECEAE2] border-[1.4px] border-[#141418]/35 text-[11px] font-bold text-[#141418] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[38px] flex-1 px-3 rounded-[9px] bg-[#FFC224] hover:bg-[#FFB700] text-[#141418] border-[1.5px] border-[#141418] shadow-[1.5px_1.5px_0px_#141418] text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Simpan Catatan</span>
              </button>
            </div>
          </form>
        )
      )}
    </div>
  );
}
