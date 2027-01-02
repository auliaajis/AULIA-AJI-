import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  HeartHandshake,
  HelpCircle,
  History,
  Loader2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Scale,
  Send,
  Settings,
  ShieldCheck,
  Undo2,
  UserCheck,
} from 'lucide-react';
import { CaseAiAdvice, CaseAiUrgency, Counselor, Student, ViolationRecord } from '../types';
import {
  buildCaseFingerprint,
  isAdviceStale,
  requestCaseAiAdvice,
} from '../utils/caseAiAdvisor';
import {
  buildDelegationMessage,
  buildWhatsAppDelegationUrl,
  formatShortClassLabelSimple,
  getWaliKelasForClass,
  isCurrentUserWaliKelasFor,
  normalizeWhatsAppNumber,
} from '../utils/waliKelasHelper';
import { showToast } from '../utils/toast';

export interface DelegationActionPayload {
  violationId: string;
  action: 'dilimpahkan' | 'ditarik' | 'laporan_wali' | 'selesai_wali' | 'dikembalikan_bk';
  waliName?: string;
  waliPhone?: string;
  waliEmail?: string;
  waliClass?: string;
  message?: string;
  batasWaktuLapor?: string;
  note?: string;
  reason?: string;
}

interface CaseAiAdvisorCardProps {
  violation: ViolationRecord;
  allViolations: ViolationRecord[];
  student?: Student | null;
  schoolId?: string;
  activeCounselor?: Partial<Counselor> | null;
  onSaveAdvice: (violationId: string, advice: CaseAiAdvice) => void;
  onDelegationAction?: (payload: DelegationActionPayload) => void;
  onOpenPengaturanKelas?: () => void;
  compact?: boolean;
}

const URGENCY_STYLES: Record<CaseAiUrgency, string> = {
  Rendah: 'bg-[#E7FBF0] text-[#05603A] border-[#141418]',
  Sedang: 'bg-[#FFF3CC] text-[#7A5300] border-[#141418]',
  Tinggi: 'bg-[#FFE5E0] text-[#B42318] border-[#141418]',
  Darurat: 'bg-[#B42318] text-white border-[#141418]',
};

const DOMAIN_STYLES: Record<string, string> = {
  'Wali Kelas': 'bg-[#E8F0FF] text-[#143B9E] border-[#141418]',
  'Guru BK': 'bg-[#FFF3CC] text-[#141418] border-[#141418]',
  'Kolaborasi Wali Kelas dan Guru BK': 'bg-[#E8F0FF] text-[#6B21A8] border-[#141418]',
  'Rujuk Pihak Lain': 'bg-[#FFE5E0] text-[#9A1B12] border-[#141418]',
};

function formatAdviceTime(iso?: string): string {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function CaseAiAdvisorCard({
  violation,
  allViolations,
  student,
  schoolId,
  activeCounselor,
  onSaveAdvice,
  onDelegationAction,
  onOpenPengaturanKelas,
  compact = false,
}: CaseAiAdvisorCardProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [waMessageDraft, setWaMessageDraft] = useState('');
  const [waliReportNote, setWaliReportNote] = useState('');
  const [showReturnForm, setShowReturnForm] = useState(false);
  const [returnReason, setReturnReason] = useState('');

  const savedAdvice = violation.aiCaseAdvice || null;
  const delegation = violation.delegation || null;
  const delegationHistory = Array.isArray(violation.delegationHistory)
    ? violation.delegationHistory
    : [];
  const isActivelyDelegated = delegation?.status === 'aktif';
  const isReturnedByWali = delegation?.status === 'dikembalikan_bk';
  const classLabel = formatShortClassLabelSimple(violation.studentClass);

  // Real homeroom teacher from school settings (never guessed by AI!)
  const waliKelas = useMemo(
    () => getWaliKelasForClass(violation.studentClass, schoolId || violation.schoolId),
    [violation.studentClass, violation.schoolId, schoolId]
  );

  const isWaliForThisCase = useMemo(
    () => isCurrentUserWaliKelasFor(violation, activeCounselor, schoolId || violation.schoolId),
    [violation, activeCounselor, schoolId]
  );

  const currentFingerprint = useMemo(
    () => buildCaseFingerprint(violation, allViolations, student, schoolId),
    [violation, allViolations, student, schoolId]
  );

  const isStale = useMemo(
    () => isAdviceStale(savedAdvice, currentFingerprint),
    [savedAdvice, currentFingerprint]
  );

  // Hydrate editable WhatsApp message draft whenever delegation or advice updates
  useEffect(() => {
    if (delegation?.message) {
      setWaMessageDraft(delegation.message);
      return;
    }
    if (
      savedAdvice &&
      (savedAdvice.ranahPenanganan === 'Wali Kelas' ||
        savedAdvice.ranahPenanganan === 'Kolaborasi Wali Kelas dan Guru BK')
    ) {
      setWaMessageDraft(
        buildDelegationMessage({
          violation,
          waliName: waliKelas?.name || '',
          advice: savedAdvice,
          counselorName: activeCounselor?.name,
        })
      );
    }
  }, [delegation?.message, savedAdvice, violation, waliKelas?.name, activeCounselor?.name]);

  const handleRequestAdvice = async () => {
    if (isLoading) return;
    setIsLoading(true);
    setErrorMsg('');
    try {
      const advice = await requestCaseAiAdvice(violation, allViolations, student, schoolId);
      onSaveAdvice(violation.id, advice);
      showToast('Saran Asisten AI berhasil dibuat dan disimpan pada kasus ini.', 'success');
    } catch {
      const msg = 'Saran AI belum bisa dibuat, coba lagi nanti.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyText = async (text: string, label = 'Pesan') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(true);
      showToast(`${label} berhasil disalin.`, 'success');
      setTimeout(() => setCopiedMsg(false), 2200);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedMsg(true);
      showToast(`${label} berhasil disalin.`, 'success');
      setTimeout(() => setCopiedMsg(false), 2200);
    }
  };

  const handleDelegateToWali = () => {
    if (!waliKelas?.name) {
      showToast(`Wali kelas ${classLabel} belum diatur, lengkapi di pengaturan kelas.`, 'warning');
      return;
    }
    if (!onDelegationAction) return;

    const draftMessage =
      waMessageDraft.trim() ||
      buildDelegationMessage({
        violation,
        waliName: waliKelas.name,
        advice: savedAdvice,
        counselorName: activeCounselor?.name,
      });

    onDelegationAction({
      violationId: violation.id,
      action: 'dilimpahkan',
      waliName: waliKelas.name,
      waliPhone: waliKelas.phone || '',
      waliEmail: waliKelas.email || '',
      waliClass: classLabel,
      message: draftMessage,
      batasWaktuLapor: savedAdvice?.rekomendasiPenanganan?.batasWaktuLapor || '1 minggu ke depan',
    });
  };

  const handleRecallDelegation = () => {
    if (!onDelegationAction) return;
    onDelegationAction({
      violationId: violation.id,
      action: 'ditarik',
      note: 'Pelimpahan ditarik kembali oleh Guru BK.',
    });
  };

  const handleWaliComplete = () => {
    if (!onDelegationAction) return;
    if (!waliReportNote.trim()) {
      showToast('Tuliskan laporan singkat hasil penanganan terlebih dahulu.', 'warning');
      return;
    }
    onDelegationAction({
      violationId: violation.id,
      action: 'selesai_wali',
      note: waliReportNote.trim(),
    });
    setWaliReportNote('');
  };

  const handleWaliReturnToBk = () => {
    if (!onDelegationAction) return;
    if (!returnReason.trim()) {
      showToast('Tuliskan alasan pengembalian ke BK (mis. berulang / memburuk).', 'warning');
      return;
    }
    onDelegationAction({
      violationId: violation.id,
      action: 'dikembalikan_bk',
      note: waliReportNote.trim(),
      reason: returnReason.trim(),
    });
    setWaliReportNote('');
    setReturnReason('');
    setShowReturnForm(false);
  };

  const effectivePhone = delegation?.waliPhone || waliKelas?.phone || '';
  const hasValidWaPhone = Boolean(normalizeWhatsAppNumber(effectivePhone));
  const waHref = useMemo(
    () => buildWhatsAppDelegationUrl(effectivePhone, waMessageDraft),
    [effectivePhone, waMessageDraft]
  );

  const renderDelegationStatusPanel = () => {
    if (!isActivelyDelegated && !isReturnedByWali && delegationHistory.length === 0) return null;

    return (
      <div className="space-y-2.5 mt-2">
        {/* Status Pelimpahan Aktif */}
        {isActivelyDelegated && delegation && (
          <div className="rounded-[12px] bg-[#E8F0FF] border-[1.6px] border-[#141418] p-3 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11.5px] font-extrabold text-[#143B9E] leading-snug">
                  Dilimpahkan ke Wali Kelas {delegation.waliClass}: {delegation.waliName}
                </p>
                <p className="text-[10px] font-semibold text-[#3F3F46] mt-0.5">
                  {formatAdviceTime(delegation.delegatedAt)} · oleh {delegation.delegatedBy}
                </p>
              </div>
              {onDelegationAction && !isWaliForThisCase && (
                <button
                  type="button"
                  onClick={handleRecallDelegation}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-white hover:bg-[#FFE5E0] text-[#B42318] border-[1.4px] border-[#141418] text-[10px] font-extrabold cursor-pointer whitespace-nowrap"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>Tarik Kembali</span>
                </button>
              )}
            </div>

            {/* Preview & Edit Pesan WhatsApp (Guru memeriksa dulu, tidak terkirim otomatis) */}
            <div className="rounded-[10px] bg-white border border-[#141418]/25 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[10.5px] font-extrabold text-[#141418] inline-flex items-center gap-1">
                  <MessageSquare className="w-3.5 h-3.5 text-[#141418]" />
                  <span>Periksa Pesan WhatsApp Wali Kelas</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyText(waMessageDraft, 'Pesan WhatsApp')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] bg-[#FAF9F5] border border-[#141418]/30 text-[10px] font-extrabold text-[#141418] cursor-pointer"
                >
                  {copiedMsg ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedMsg ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>

              <textarea
                rows={5}
                value={waMessageDraft}
                onChange={(e) => setWaMessageDraft(e.target.value)}
                className="w-full rounded-[8px] border border-[#141418]/25 bg-[#FAF9F5] p-2 text-[11px] font-medium text-[#141418] leading-relaxed focus:bg-white focus:outline-none focus:border-[#141418]"
              />

              {hasValidWaPhone && waHref ? (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[#00C875] hover:bg-[#00b167] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[11.5px] font-extrabold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Kirim ke WhatsApp Wali Kelas</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <div className="rounded-[8px] bg-[#FFF3CC] border border-[#7A5300]/40 p-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-bold text-[#7A5300]">
                  <span>Nomor WhatsApp wali kelas {delegation.waliClass} belum diisi.</span>
                  {onOpenPengaturanKelas && (
                    <button
                      type="button"
                      onClick={onOpenPengaturanKelas}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-[7px] bg-white border border-[#141418] text-[#141418] text-[10px] font-extrabold cursor-pointer"
                    >
                      <Settings className="w-3 h-3" />
                      <span>Pengaturan Kelas</span>
                    </button>
                  )}
                </div>
              )}
              <p className="text-[9.5px] font-medium text-[#52525B]">
                Pesan tidak terkirim otomatis. Anda dapat memeriksa dan mengubah isi pesan sebelum menekan kirim.
              </p>
            </div>

            {/* Aksi Khusus Akun Wali Kelas */}
            {onDelegationAction && isWaliForThisCase && (
              <div className="rounded-[10px] bg-white border-[1.5px] border-[#143B9E] p-2.5 space-y-2">
                <p className="text-[11px] font-extrabold text-[#143B9E]">
                  Laporan Penanganan Wali Kelas
                </p>
                <textarea
                  rows={2}
                  value={waliReportNote}
                  onChange={(e) => setWaliReportNote(e.target.value)}
                  placeholder="Tuliskan hasil penanganan awal di kelas..."
                  className="w-full rounded-[8px] border border-gray-300 bg-[#FAF9F5] p-2 text-[11px] text-[#141418] focus:bg-white focus:outline-none focus:border-[#143B9E]"
                />
                {!showReturnForm ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleWaliComplete}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-[9px] bg-[#E7FBF0] hover:bg-[#CCF5DE] text-[#05603A] border-[1.4px] border-[#141418] text-[11px] font-extrabold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Tandai Selesai</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowReturnForm(true)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-[9px] bg-[#FFE5E0] text-[#B42318] border border-[#B42318]/40 text-[11px] font-extrabold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Kembalikan ke BK</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2 rounded-[8px] bg-[#FFE5E0]/55 border border-[#B42318]/30 p-2">
                    <label className="text-[10.5px] font-extrabold text-[#7A1B14] block">
                      Alasan Pengembalian ke BK (wajib)
                    </label>
                    <input
                      type="text"
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                      placeholder="Contoh: Kejadian berulang / kondisi memburuk"
                      className="w-full rounded-[7px] border border-[#B42318]/40 bg-white px-2.5 py-1.5 text-[11px] text-[#141418]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowReturnForm(false)}
                        className="px-3 py-1 rounded-[7px] bg-white border border-gray-300 text-[10.5px] font-bold text-[#3F3F46] cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={handleWaliReturnToBk}
                        className="flex-1 px-3 py-1 rounded-[7px] bg-[#B42318] text-white text-[10.5px] font-extrabold cursor-pointer"
                      >
                        Konfirmasi Kembalikan ke BK
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tanda Kasus Dikembalikan Wali Kelas */}
        {isReturnedByWali && delegation && (
          <div className="rounded-[12px] bg-[#FFE5E0] border-[1.6px] border-[#B42318] p-2.5 space-y-1">
            <p className="text-[11px] font-extrabold text-[#9A1B12] flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Dikembalikan wali kelas ({delegation.waliName})</span>
            </p>
            <p className="text-[11px] font-semibold text-[#7A1B14]">
              Alasan: {delegation.returnReason || 'Memerlukan penanganan lanjut Guru BK.'}
            </p>
            {delegation.reportNote && (
              <p className="text-[10.5px] text-[#3F3F46]">
                Catatan wali kelas: {delegation.reportNote}
              </p>
            )}
          </div>
        )}

        {/* Riwayat Pelimpahan */}
        {delegationHistory.length > 0 && (
          <div className="rounded-[10px] bg-[#FAF9F5] border border-[#141418]/15 p-2.5 space-y-1.5">
            <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B] flex items-center gap-1">
              <History className="w-3 h-3" />
              <span>Riwayat Pelimpahan</span>
            </p>
            <div className="space-y-1">
              {delegationHistory
                .slice()
                .reverse()
                .slice(0, 4)
                .map((h) => (
                  <div
                    key={h.id}
                    className="text-[10.5px] text-[#3F3F46] border-l-2 border-[#141418]/25 pl-2 leading-snug"
                  >
                    <span className="font-bold text-[#141418]">
                      {h.action === 'dilimpahkan'
                        ? `Dilimpahkan ke ${h.waliName || 'Wali Kelas'}`
                        : h.action === 'ditarik'
                        ? 'Pelimpahan ditarik kembali'
                        : h.action === 'selesai_wali'
                        ? 'Diselesaikan wali kelas'
                        : h.action === 'dikembalikan_bk'
                        ? 'Dikembalikan wali kelas ke BK'
                        : 'Laporan wali kelas'}
                    </span>{' '}
                    · <span className="font-mono text-[9.5px]">{formatAdviceTime(h.at)}</span>
                    {(h.reason || h.note) && (
                      <span className="block text-[10px] text-[#52525B]">
                        {h.reason || h.note}
                      </span>
                    )}
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  // State 1: Belum ada saran tersimpan — TANPA lencana urgensi atau ranah penanganan
  if (!savedAdvice) {
    return (
      <div className="space-y-2 pt-2 border-t border-[#141418]/15">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <button
            type="button"
            disabled={isLoading}
            onClick={handleRequestAdvice}
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[10px] border-[1.6px] border-[#141418] text-[11.5px] font-extrabold transition-all cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed ${
              isLoading
                ? 'bg-[#ECEAE2] text-[#141418]'
                : 'bg-[#FFC224] hover:bg-[#f2b316] text-[#141418] shadow-[2px_2px_0px_#141418]'
            }`}
          >
            {isLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>Sedang menganalisis kasus</span>
              </>
            ) : (
              <>
                <BrainCircuit className="w-3.5 h-3.5 shrink-0" />
                <span>Minta Saran AI</span>
              </>
            )}
          </button>

          <span className="text-[10px] font-semibold text-[#52525B] inline-flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-[#141418] shrink-0" />
            <span>Privasi terjaga: hanya inisial &amp; kelas dikirim</span>
          </span>
        </div>

        {errorMsg && (
          <div className="rounded-[10px] bg-[#FFE5E0] border-[1.4px] border-[#B42318] px-3 py-2 text-[11px] font-semibold text-[#7A1B14]">
            {errorMsg}
          </div>
        )}

        {renderDelegationStatusPanel()}
      </div>
    );
  }

  const urgencyClass = URGENCY_STYLES[savedAdvice.urgensi] || URGENCY_STYLES.Sedang;
  const domainClass = DOMAIN_STYLES[savedAdvice.ranahPenanganan] || DOMAIN_STYLES['Guru BK'];
  const rp = savedAdvice.rekomendasiPenanganan;
  const isWaliKelas = savedAdvice.ranahPenanganan === 'Wali Kelas';
  const isCollab = savedAdvice.ranahPenanganan === 'Kolaborasi Wali Kelas dan Guru BK';
  const isRujukLain = savedAdvice.ranahPenanganan === 'Rujuk Pihak Lain';
  const isBkOrCollab = savedAdvice.ranahPenanganan === 'Guru BK' || isCollab;
  const involvesWaliKelas = isWaliKelas || isCollab;

  return (
    <div
      className={`rounded-[14px] bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] overflow-hidden ${
        compact ? 'mt-2' : 'mt-3'
      }`}
    >
      {/* Header Kartu — Flat Neo-Swiss White + Yellow + Black */}
      <div className="px-3.5 py-2.5 bg-[#FAF9F5] border-b-[1.6px] border-[#141418] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-[8px] bg-[#FFC224] border-[1.5px] border-[#141418] flex items-center justify-center shrink-0">
            <BrainCircuit className="w-4 h-4 text-[#141418]" />
          </div>
          <div className="min-w-0">
            <h4 className="font-display text-[12.5px] font-extrabold text-[#141418] leading-tight">
              Saran Asisten AI
            </h4>
            <p className="text-[10px] font-semibold text-[#52525B] leading-tight">
              {formatAdviceTime(savedAdvice.generatedAt)
                ? `Tersimpan ${formatAdviceTime(savedAdvice.generatedAt)} · `
                : ''}
              Keputusan akhir tetap oleh Guru BK
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] bg-white border border-[#141418]/40 text-[9.5px] font-mono font-bold text-[#3F3F46]">
          <ShieldCheck className="w-3 h-3 text-[#141418]" />
          <span>Anonim</span>
        </span>
      </div>

      {/* Peringatan Data Berubah & Tombol Minta Saran Ulang */}
      {isStale && (
        <div className="px-3.5 py-2.5 bg-[#FFF3CC] border-b-[1.6px] border-[#141418] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#7A5300]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Data berubah sejak saran terakhir</span>
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={handleRequestAdvice}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[9px] bg-[#141418] text-white border-[1.4px] border-[#141418] text-[10.5px] font-extrabold cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Sedang menganalisis kasus</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-3 h-3" />
                <span>Minta Saran Ulang</span>
              </>
            )}
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="mx-3.5 mt-3 rounded-[10px] bg-[#FFE5E0] border-[1.4px] border-[#B42318] px-3 py-2 text-[11px] font-semibold text-[#7A1B14]">
          {errorMsg}
        </div>
      )}

      {/* Isi Kartu Saran */}
      <div className="p-3.5 space-y-3 text-[11.5px] text-[#141418]">
        {/* Tingkat Urgensi & Ranah Penanganan */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center gap-1">
            <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B]">
              Urgensi:
            </span>
            <span
              className={`px-2 py-0.5 rounded-full border-[1.4px] font-mono text-[10px] font-extrabold uppercase ${urgencyClass}`}
            >
              {savedAdvice.urgensi}
            </span>
          </div>
          <div className="inline-flex items-center gap-1">
            <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B]">
              Ranah:
            </span>
            <span
              className={`px-2 py-0.5 rounded-full border-[1.4px] font-mono text-[10px] font-extrabold ${domainClass}`}
            >
              {savedAdvice.ranahPenanganan}
            </span>
          </div>
        </div>

        {/* Info Nama Wali Kelas dari Pengaturan Sekolah (wajib bila ranah Wali Kelas / Kolaborasi) */}
        {involvesWaliKelas && (
          waliKelas?.name ? (
            <div className="rounded-[10px] bg-[#E8F0FF] border-[1.4px] border-[#143B9E]/45 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold text-[#143B9E]">
                  {isActivelyDelegated ? 'Dilimpahkan ke' : 'Wali Kelas'} {classLabel}: {waliKelas.name}
                </p>
                {waliKelas.phone && waliKelas.phone !== '-' ? (
                  <p className="text-[10px] font-mono font-semibold text-[#3F3F46]">
                    WA: {waliKelas.phone}
                  </p>
                ) : (
                  <p className="text-[10px] font-semibold text-[#7A5300]">
                    Nomor WhatsApp belum diisi di pengaturan kelas.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-[10px] bg-[#FFF3CC] border-[1.5px] border-[#7A5300] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-extrabold text-[#7A5300]">
                Wali kelas {classLabel} belum diatur, lengkapi di pengaturan kelas.
              </p>
              {onOpenPengaturanKelas && (
                <button
                  type="button"
                  onClick={onOpenPengaturanKelas}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-white border-[1.4px] border-[#141418] text-[10.5px] font-extrabold text-[#141418] cursor-pointer whitespace-nowrap"
                >
                  <Settings className="w-3 h-3" />
                  <span>Buka Pengaturan Kelas</span>
                </button>
              )}
            </div>
          )
        )}

        {/* Alasan Singkat */}
        <div className="rounded-[10px] bg-[#FAF9F5] border border-[#141418]/20 p-2.5 space-y-0.5">
          <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B]">
            Alasan Singkat
          </p>
          <p className="text-[11.5px] font-medium text-[#141418] leading-relaxed">
            {savedAdvice.alasanSingkat}
          </p>
        </div>

        {/* Rekomendasi Penanganan */}
        <div className="rounded-[10px] bg-[#FFFDF6] border-[1.4px] border-[#141418]/30 p-2.5 space-y-2">
          <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#141418] flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5" />
            <span>Rekomendasi Penanganan</span>
          </p>

          {isBkOrCollab && (
            <div className="space-y-1.5">
              {rp.jenisLayanan && (
                <div>
                  <span className="text-[10px] font-bold text-[#52525B] block">
                    Layanan BK yang Disarankan:
                  </span>
                  <span className="inline-block mt-0.5 px-2.5 py-0.5 rounded-[8px] bg-[#141418] text-white text-[11px] font-extrabold capitalize">
                    {rp.jenisLayanan}
                  </span>
                </div>
              )}
              {rp.alasanLayanan && (
                <p className="text-[11.5px] leading-relaxed text-[#141418]">
                  <strong className="font-extrabold">Mengapa layanan ini: </strong>
                  {rp.alasanLayanan}
                </p>
              )}
            </div>
          )}

          {isWaliKelas && rp.pesanWaliKelas && !isActivelyDelegated && (
            <div className="rounded-[10px] bg-white border-[1.4px] border-[#141418]/30 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-extrabold text-[#143B9E] inline-flex items-center gap-1">
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Draf Pesan untuk Wali Kelas</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyText(rp.pesanWaliKelas || '', 'Draf pesan')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] bg-[#E8F0FF] text-[#143B9E] border border-[#143B9E]/30 text-[10px] font-extrabold cursor-pointer"
                >
                  {copiedMsg ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedMsg ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
              <p className="text-[11px] text-[#141418] whitespace-pre-wrap leading-relaxed">
                {rp.pesanWaliKelas}
              </p>
              {rp.batasWaktuLapor && (
                <p className="text-[10.5px] font-bold text-[#7A5300]">
                  Batas waktu lapor kembali ke BK: {rp.batasWaktuLapor}
                </p>
              )}
            </div>
          )}

          {isRujukLain && (
            <div className="space-y-1">
              {rp.pihakRujukan && (
                <p className="text-[11.5px] leading-relaxed">
                  <strong className="font-extrabold text-[#9A1B12]">Pihak Rujukan: </strong>
                  {rp.pihakRujukan}
                </p>
              )}
              {rp.alasanRujukan && (
                <p className="text-[11.5px] leading-relaxed">
                  <strong className="font-extrabold">Alasan Rujukan: </strong>
                  {rp.alasanRujukan}
                </p>
              )}
            </div>
          )}

          <div className="space-y-1 pt-1 border-t border-[#141418]/15">
            <p className="text-[11.5px] leading-relaxed">
              <strong className="font-extrabold">Langkah Pertama: </strong>
              {rp.langkahPertama}
            </p>
            <p className="text-[11.5px] leading-relaxed">
              <strong className="font-extrabold">Target Tindak Lanjut: </strong>
              {rp.targetTindakLanjut}
            </p>
          </div>
        </div>

        {/* Bagian Konsekuensi Edukatif (KHUSUS pelanggaran) ATAU Pendampingan (NON-pelanggaran) */}
        {savedAdvice.isPelanggaranTataTertib && savedAdvice.konsekuensiEdukatif ? (
          <div className="rounded-[10px] bg-[#FFFDF2] border-[1.4px] border-[#141418]/30 p-2.5 space-y-1.5">
            <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#7A5300] flex items-center gap-1">
              <Scale className="w-3.5 h-3.5" />
              <span>Rekomendasi Konsekuensi Edukatif</span>
            </p>
            <p className="text-[11.5px] font-extrabold text-[#141418]">
              Tingkat: {savedAdvice.konsekuensiEdukatif.tingkat}
            </p>
            <p className="text-[11.5px] leading-relaxed text-[#141418]">
              <strong className="font-extrabold">Alasan: </strong>
              {savedAdvice.konsekuensiEdukatif.alasan}
            </p>
            <p className="text-[11.5px] leading-relaxed text-[#141418]">
              <strong className="font-extrabold">Tindakan Relevan: </strong>
              {savedAdvice.konsekuensiEdukatif.tindakan}
            </p>
            {savedAdvice.konsekuensiEdukatif.acuanTataTertib && (
              <p className="text-[10.5px] font-semibold text-[#3F3F46] bg-white border border-[#141418]/15 rounded-[8px] px-2 py-1">
                Acuan Tata Tertib Sekolah: {savedAdvice.konsekuensiEdukatif.acuanTataTertib}
              </p>
            )}
            {savedAdvice.konsekuensiEdukatif.catatanKepalaSekolah && (
              <p className="text-[10.5px] font-semibold text-[#7A1B14] bg-[#FFE5E0] border border-[#B42318]/40 rounded-[8px] px-2 py-1">
                Bahan Pertimbangan Kepala Sekolah (bukan rekomendasi AI):{' '}
                {savedAdvice.konsekuensiEdukatif.catatanKepalaSekolah}
              </p>
            )}
          </div>
        ) : savedAdvice.pendampingan ? (
          <div className="rounded-[10px] bg-[#E8F0FF]/55 border-[1.4px] border-[#143B9E]/30 p-2.5 space-y-1.5">
            <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#143B9E] flex items-center gap-1">
              <HeartHandshake className="w-3.5 h-3.5" />
              <span>Rekomendasi Pendampingan</span>
            </p>
            <p className="text-[11.5px] font-extrabold text-[#141418]">
              Fokus: {savedAdvice.pendampingan.fokus}
            </p>
            {savedAdvice.pendampingan.langkah.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] leading-relaxed text-[#141418]">
                {savedAdvice.pendampingan.langkah.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ul>
            )}
            <p className="text-[11px] leading-relaxed text-[#3F3F46]">
              <strong className="font-extrabold text-[#141418]">Peran Pendukung: </strong>
              {savedAdvice.pendampingan.peranPendukung}
            </p>
          </div>
        ) : null}

        {/* Pertanyaan Pendalaman */}
        {savedAdvice.pertanyaanPendalaman.length > 0 && (
          <div className="rounded-[10px] bg-[#FAF9F5] border border-[#141418]/20 p-2.5 space-y-1.5">
            <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B] flex items-center gap-1">
              <HelpCircle className="w-3.5 h-3.5 text-[#141418]" />
              <span>Pertanyaan Pendalaman untuk Siswa</span>
            </p>
            <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed text-[#141418]">
              {savedAdvice.pertanyaanPendalaman.map((q, idx) => (
                <li key={idx}>{q}</li>
              ))}
            </ol>
          </div>
        )}

        {/* Tombol Terima Saran / Limpahkan ke Wali Kelas */}
        {onDelegationAction && involvesWaliKelas && !isActivelyDelegated && (
          <button
            type="button"
            disabled={!waliKelas?.name}
            onClick={handleDelegateToWali}
            className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[11px] border-[1.8px] border-[#141418] text-[12px] font-extrabold transition-all ${
              waliKelas?.name
                ? 'bg-[#2D6BFF] hover:bg-[#1f56d9] text-white shadow-[2px_2px_0px_#141418] cursor-pointer'
                : 'bg-[#ECEAE2] text-[#71717A] cursor-not-allowed'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              {isCollab
                ? `Limpahkan Kolaborasi ke Wali Kelas ${classLabel}`
                : `Limpahkan ke Wali Kelas ${classLabel}`}
            </span>
          </button>
        )}

        {/* Panel Pelimpahan Aktif + WhatsApp + Tarik Kembali + Aksi Wali Kelas + Riwayat */}
        {renderDelegationStatusPanel()}
      </div>
    </div>
  );
}
