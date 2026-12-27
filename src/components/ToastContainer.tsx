import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ToastItem, ToastType } from '../utils/toast';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';

export const ToastContainer: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const handleToastEvent = (e: Event) => {
      const customEvent = e as CustomEvent<ToastItem>;
      if (customEvent.detail && customEvent.detail.message) {
        const newToast = customEvent.detail;
        setToasts((prev) => [...prev.slice(-3), newToast]);

        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== newToast.id));
        }, 3200);
      }
    };

    window.addEventListener('app-toast', handleToastEvent);
    return () => window.removeEventListener('app-toast', handleToastEvent);
  }, []);

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const getIcon = (type: ToastType) => {
    switch (type) {
      case 'success':
        return <CheckCircle2 className="w-4.5 h-4.5 text-[#141418] shrink-0" />;
      case 'error':
        return <XCircle className="w-4.5 h-4.5 text-[#141418] shrink-0" />;
      case 'warning':
        return <AlertTriangle className="w-4.5 h-4.5 text-[#141418] shrink-0" />;
      case 'info':
      default:
        return <Info className="w-4.5 h-4.5 text-[#141418] shrink-0" />;
    }
  };

  const getStyle = (type: ToastType) => {
    switch (type) {
      case 'success':
        return 'bg-[#E7FBF0] text-[#141418]';
      case 'error':
        return 'bg-[#FFE5E0] text-[#141418]';
      case 'warning':
        return 'bg-[#FFF3CC] text-[#141418]';
      case 'info':
      default:
        return 'bg-[#E6F4FF] text-[#141418]';
    }
  };

  return (
    <div className="toast-container fixed top-3 left-1/2 -translate-x-1/2 z-[9999] pointer-events-none flex flex-col gap-2 w-[calc(100%-24px)] max-w-[388px]">
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            initial={{ opacity: 0, y: -16, scale: 0.78, borderRadius: 999 }}
            animate={{ opacity: 1, y: 0, scale: 1, borderRadius: 14 }}
            exit={{ opacity: 0, y: -12, scale: 0.82, borderRadius: 999 }}
            transition={{ type: 'spring', stiffness: 460, damping: 30, mass: 0.65 }}
            className={`pointer-events-auto flex items-center justify-between gap-2.5 px-4 py-3 border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] ${getStyle(
              toast.type
            )}`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {getIcon(toast.type)}
              <span className="text-[13px] font-bold leading-snug break-words">
                {toast.message}
              </span>
            </div>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              aria-label="Tutup notifikasi"
              className="p-1 rounded-lg text-[#141418] hover:bg-black/10 transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

export default ToastContainer;
