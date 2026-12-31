import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Plus, X, ChevronRight } from 'lucide-react';
import { QUICK_INPUT_ITEMS, QuickInputId } from '../utils/navigationConfig';

interface QuickInputMenuProps {
  isOpen: boolean;
  anchor?: 'header' | 'sidebar' | 'mobile';
  onClose: () => void;
  onSelect: (id: QuickInputId) => void;
}

export const QuickInputMenu: React.FC<QuickInputMenuProps> = ({
  isOpen,
  anchor = 'mobile',
  onClose,
  onSelect,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const positionClass =
    anchor === 'sidebar'
      ? 'items-center justify-center md:items-start md:justify-start md:pt-14 md:pl-[90px]'
      : anchor === 'header'
        ? 'items-end md:items-start justify-center md:justify-end md:pt-[62px] md:pr-6'
        : 'items-end justify-center pb-[78px] md:pb-6 md:items-center';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="quick-input-overlay"
          data-no-sheet="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className={`fixed inset-0 z-[80] bg-[#141418]/30 backdrop-blur-[1.5px] flex p-3 ${positionClass}`}
        >
          <motion.div
            key="quick-input-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Pilih Input Cepat"
            initial={{ opacity: 0, y: anchor === 'header' ? -8 : 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: anchor === 'header' ? -6 : 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 480, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[320px] rounded-[20px] bg-white shadow-[0_12px_36px_rgba(20,20,24,0.14)] border border-[#141418]/12 overflow-hidden"
          >
            <div className="px-3.5 py-2.5 bg-[#FAF9F5] border-b border-[#141418]/10 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-full bg-[#FFC224] text-[#141418] flex items-center justify-center shrink-0">
                  <Plus className="w-4 h-4 stroke-[2.6]" />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-extrabold text-[#141418] leading-tight">
                    Input Baru
                  </p>
                  <p className="text-[10.5px] font-medium text-[#52525B] leading-tight">
                    Pilih data yang ingin dicatat
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup menu input"
                className="w-7 h-7 rounded-full bg-white hover:bg-[#ECEAE2] border border-[#141418]/12 text-[#141418] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-3.5 h-3.5 stroke-[2.3]" />
              </button>
            </div>

            <div className="p-2 space-y-1">
              {QUICK_INPUT_ITEMS.map((item) => {
                const IconComp = item.icon;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      onSelect(item.id);
                      onClose();
                    }}
                    className="w-full px-2.5 py-2 rounded-[13px] bg-white hover:bg-[#FAF9F5] flex items-center gap-2.5 text-left cursor-pointer transition-colors group"
                  >
                    <span
                      className={`w-8 h-8 rounded-[10px] border border-[#141418]/15 flex items-center justify-center shrink-0 ${item.iconBoxClass}`}
                    >
                      <IconComp className="w-4 h-4 stroke-[2.2]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="block text-[12.5px] font-bold text-[#141418] leading-tight">
                        {item.label}
                      </span>
                      <span className="block text-[10.5px] font-medium text-[#52525B] leading-snug">
                        {item.description}
                      </span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-[#52525B]/60 group-hover:text-[#141418] group-hover:translate-x-0.5 transition-all shrink-0" />
                  </motion.button>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default QuickInputMenu;
