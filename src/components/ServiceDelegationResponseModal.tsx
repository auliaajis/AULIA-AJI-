import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  CheckCircle2,
  RotateCcw,
  UserCheck,
  Calendar,
  MessageSquareText,
  History,
  Loader2,
} from 'lucide-react';
import { CounselingService, Counselor } from '../types';
import {
  formatDelegationDateTime,
  updateServiceDelegationStatus,
} from '../utils/delegationHelper';

interface ServiceDelegationResponseModalProps {
  service: CounselingService | null;
  activeCounselor?: Counselor | null;
  schoolId?: string;
  onClose: () => void;
  onUpdated?: (updated: CounselingService) => void;
}

export const ServiceDelegationResponseModal: React.FC<ServiceDelegationResponseModalProps> = ({
  service,
  activeCounselor,
  schoolId,
  onClose,
  onUpdated,
}) => {
  const [responseNote, setResponseNote] = useState('');
  const [submitting, setSubmitting] = useState<'ditindaklanjuti' | 'dikembalikan_bk' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setResponseNote('');
    setErrorMsg('');
    setSubmitting(null);
  }, [service?.id]);

  useEffect(() => {
    if (!service) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [service, onClose]);

  const handleAction = async (action: 'ditindaklanjuti' | 'dikembalikan_bk') => {
    if (!service) return;
    if (action === 'dikembalikan_bk' && !responseNote.trim()) {
      setErrorMsg('Tuliskan catatan singkat alasan dikembalikan ke Guru BK.');
      return;
    }
    setErrorMsg('');
    setSubmitting(action);
    try {
      const updated = await updateServiceDelegationStatus(
        service,
        action,
        responseNote.trim(),
        activeCounselor,
        schoolId
      );
      if (onUpdated) onUpdated(updated);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal memperbarui status pelimpahan.');
    } finally {
      setSubmitting(null);
    }
  };

  const student = service?.students?.[0];
  const del = service?.delegation;

  return (
    <AnimatePresence>
      {service && del && (
        <motion.div
          key="svc-del-modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="fixed inset-0 z-[90] bg-[#141418]/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            key="svc-del-modal-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Tindak Lanjut Pelimpahan Layanan BK"
            initial={{ y: 36, opacity: 0.94 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 36, opacity: 0.94 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[480px] max-h-[88dvh] flex flex-col bg-[#FFFDF6] rounded-t-[22px] sm:rounded-[20px] border-2 border-[#141418] shadow-[4px_4px_0px_#141418] overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3 bg-[#FAF9F5] border-b-[1.6px] border-[#141418] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E8F0FF] text-[#1D4ED8] text-[10px] font-extrabold">
                  <UserCheck className="w-3 h-3" />
                  <span>Pelimpahan {del.targetLabel}</span>
                </span>
                <h2 className="text-[15px] font-extrabold text-[#141418] leading-tight mt-1 truncate">
                  {student?.name || 'Siswa'}{' '}
                  <span className="text-[12px] font-bold text-[#52525B]">
                    ({student?.class || '-'})
                  </span>
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup"
                className="w-8 h-8 rounded-full bg-white hover:bg-[#ECEAE2] border border-[#141418]/12 text-[#141418] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                <div className="bg-[#FAF9F5] border border-[#141418]/8 rounded-xl p-2.5">
                  <span className="text-[10px] font-bold text-[#52525B] block">Dari</span>
                  <span className="font-extrabold text-[#141418]">
                    {del.delegatedByName || service.counselorName || 'Guru BK'}
                  </span>
                </div>
                <div className="bg-[#FAF9F5] border border-[#141418]/8 rounded-xl p-2.5">
                  <span className="text-[10px] font-bold text-[#52525B] block">Kepada</span>
                  <span className="font-extrabold text-[#141418]">
                    {del.recipientName || del.targetLabel}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#52525B]">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>Dilimpahkan: {formatDelegationDateTime(del.delegatedAt)}</span>
              </div>

              <div className="bg-[#F3F8FF] border border-[#2D6BFF]/20 rounded-xl p-3 space-y-1">
                <p className="text-[10.5px] font-extrabold text-[#1D4ED8] flex items-center gap-1">
                  <MessageSquareText className="w-3.5 h-3.5" />
                  <span>Masalah & Catatan untuk Penerima</span>
                </p>
                {service.problem && (
                  <p className="text-[12px] font-bold text-[#141418]">{service.problem}</p>
                )}
                <p className="text-[11.5px] font-medium text-[#3d4947] leading-relaxed">
                  {del.noteForRecipient || service.description || 'Mohon dibantu pemantauan dan tindak lanjut.'}
                </p>
              </div>

              {Array.isArray(del.history) && del.history.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10.5px] font-extrabold text-[#52525B] flex items-center gap-1">
                    <History className="w-3 h-3" />
                    <span>Riwayat Singkat</span>
                  </p>
                  <div className="space-y-1.5">
                    {del.history.slice(-3).map((h) => (
                      <div
                        key={h.id}
                        className="text-[11px] bg-[#FAF9F5] border border-[#141418]/8 rounded-lg px-2.5 py-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#141418]">
                            {h.fromName} → {h.toName}
                          </span>
                          <span className="text-[10px] text-[#52525B]">
                            {formatDelegationDateTime(h.at)}
                          </span>
                        </div>
                        {h.note && <p className="text-[#3d4947] mt-0.5">{h.note}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[11.5px] font-extrabold text-[#141418] block">
                  Catatan Tindak Lanjut / Balasan
                </label>
                <textarea
                  rows={3}
                  value={responseNote}
                  onChange={(e) => setResponseNote(e.target.value)}
                  placeholder="Contoh: Sudah diajak bicara di kelas dan siswa berkomitmen hadir tepat waktu..."
                  className="w-full rounded-xl border-[1.5px] border-[#141418]/35 bg-[#FAF9F5] focus:bg-white focus:border-[#141418] focus:ring-2 focus:ring-[#FFC224]/45 px-3 py-2 text-[12px] text-[#141418] outline-none resize-none"
                />
                {errorMsg && (
                  <p className="text-[11px] font-bold text-red-600">{errorMsg}</p>
                )}
              </div>
            </div>

            {/* Footer actions */}
            <div className="px-4 py-3 bg-[#FAF9F5] border-t-[1.6px] border-[#141418] grid grid-cols-1 sm:grid-cols-2 gap-2 shrink-0">
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => handleAction('dikembalikan_bk')}
                className="h-10 px-3 rounded-xl bg-white hover:bg-[#FFF3CC] text-[#7A5300] border-[1.5px] border-[#141418] text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-60"
              >
                {submitting === 'dikembalikan_bk' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RotateCcw className="w-4 h-4" />
                )}
                <span>Kembalikan ke BK</span>
              </button>

              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => handleAction('ditindaklanjuti')}
                className="h-10 px-3 rounded-xl bg-[#FFC224] hover:bg-[#FFB700] text-[#141418] border-[1.5px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-60"
              >
                {submitting === 'ditindaklanjuti' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>Sudah Ditindaklanjuti</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default ServiceDelegationResponseModal;
