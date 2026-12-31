import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, HeartHandshake } from 'lucide-react';
import { CounselingService, ViolationRecord } from '../types';

export type AttentionKind = 'Rujukan Guru' | 'Pelimpahan' | 'Tindak Lanjut' | 'Perlu Dibina';

export interface AttentionItem {
  key: string;
  kind: AttentionKind;
  studentId: string;
  studentName: string;
  studentClass: string;
  reason: string;
  reporterName?: string;
  urgencyScore: number;
  sortMs: number;
  violation?: ViolationRecord;
  service?: CounselingService;
}

interface DashboardAttentionModalProps {
  isOpen: boolean;
  items: AttentionItem[];
  onClose: () => void;
  onTangani: (item: AttentionItem) => void;
  onOpenItem: (item: AttentionItem) => void;
}

export const getAttentionBadgeClass = (kind: AttentionKind): string => {
  if (kind === 'Rujukan Guru') {
    return 'bg-[#FFEAE4] text-[#9E2B10] border-[#FF5C35]/40';
  }
  if (kind === 'Pelimpahan') {
    return 'bg-[#E8F0FF] text-[#1D4ED8] border-[#2D6BFF]/40';
  }
  if (kind === 'Tindak Lanjut') {
    return 'bg-[#FFF3CC] text-[#7A5300] border-[#FFC224]/70';
  }
  return 'bg-[#E8F0FF] text-[#1D4ED8] border-[#2D6BFF]/40';
};

export const DashboardAttentionModal: React.FC<DashboardAttentionModalProps> = ({
  isOpen,
  items,
  onClose,
  onTangani,
  onOpenItem,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="attention-modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="fixed inset-0 z-[80] bg-[#141418]/35 flex items-end md:items-center justify-center p-0 md:p-4"
        >
          <motion.div
            key="attention-modal-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Semua Daftar Perlu Perhatian"
            initial={{ y: 36, opacity: 0.92 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 36, opacity: 0.92 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[540px] max-h-[88dvh] flex flex-col bg-white rounded-t-[22px] md:rounded-[20px] border border-[#141418]/12 shadow-[0_14px_40px_rgba(20,20,24,0.18)] overflow-hidden"
          >
            <div className="px-4 py-3 bg-[#FAF9F5] border-b border-[#141418]/10 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h2
                  className="text-[15px] font-extrabold text-[#141418] leading-tight"
                  style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                >
                  Semua Perlu Perhatian
                </h2>
                <p className="text-[11px] font-medium text-[#52525B] mt-0.5 tabular-nums">
                  {items.length} siswa/kasus diurutkan dari paling mendesak
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup daftar"
                className="w-8 h-8 rounded-full bg-white hover:bg-[#ECEAE2] border border-[#141418]/12 text-[#141418] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 stroke-[2.2]" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-[#141418]/10 custom-scrollbar">
              {items.map((item) => (
                <div
                  key={item.key}
                  onClick={() => {
                    onClose();
                    onOpenItem(item);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClose();
                      onOpenItem(item);
                    }
                  }}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FFF8E1]/60 cursor-pointer transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center px-1.5 py-[1px] rounded-md border text-[9.5px] font-extrabold leading-tight whitespace-nowrap ${getAttentionBadgeClass(
                          item.kind
                        )}`}
                      >
                        {item.kind}
                      </span>
                      <span className="text-[11px] font-bold text-[#52525B]">
                        {item.studentClass}
                      </span>
                    </div>
                    <p className="text-[13px] font-extrabold text-[#141418] leading-snug break-words">
                      {item.studentName}
                    </p>
                    <p className="text-[11.5px] font-medium text-[#52525B] leading-snug">
                      {item.reason}
                      {(item.kind === 'Rujukan Guru' || item.kind === 'Pelimpahan') && item.reporterName
                        ? ` · Dari: ${item.reporterName}`
                        : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClose();
                      onTangani(item);
                    }}
                    className="h-9 px-3 rounded-[10px] bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418]/15 text-[11.5px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1"
                  >
                    <HeartHandshake className="w-3.5 h-3.5 shrink-0" />
                    <span>Tangani</span>
                  </button>
                </div>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default DashboardAttentionModal;
