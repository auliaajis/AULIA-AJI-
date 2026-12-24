import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import {
  closeNeoDialog,
  NeoDialogRequest,
  NeoDialogTone,
  subscribeNeoDialog,
} from '../utils/neoDialog';

const TONE_META: Record<
  NeoDialogTone,
  { badge: string; iconBg: string; confirmBg: string; Icon: typeof Info }
> = {
  info: {
    badge: 'INFO',
    iconBg: 'bg-[#E8F0FF] text-[#2D6BFF]',
    confirmBg: 'bg-[#2D6BFF] text-white',
    Icon: Info,
  },
  success: {
    badge: 'BERHASIL',
    iconBg: 'bg-[#E7FBF0] text-[#05603A]',
    confirmBg: 'bg-[#00C875] text-[#141418]',
    Icon: CheckCircle2,
  },
  warning: {
    badge: 'KONFIRMASI',
    iconBg: 'bg-[#FFF3CC] text-[#7A5300]',
    confirmBg: 'bg-[#FFC224] text-[#141418]',
    Icon: AlertTriangle,
  },
  danger: {
    badge: 'PERHATIAN',
    iconBg: 'bg-[#FFE5E0] text-[#B42318]',
    confirmBg: 'bg-[#FF5C35] text-white',
    Icon: XCircle,
  },
};

export default function NeoDialogModal() {
  const [req, setReq] = useState<NeoDialogRequest | null>(null);

  useEffect(() => {
    return subscribeNeoDialog(setReq);
  }, []);

  useEffect(() => {
    if (!req) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeNeoDialog(false);
      } else if (e.key === 'Enter' && req.kind === 'alert') {
        closeNeoDialog(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [req]);

  if (!req) return null;

  const meta = TONE_META[req.tone] || TONE_META.info;
  const IconComp = meta.Icon;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="neo-dialog-title"
      className="fixed inset-0 z-[1200] bg-[#141418]/55 flex items-center justify-center p-4"
      onClick={() => closeNeoDialog(false)}
    >
      <div
        className="w-full max-w-[372px] bg-white rounded-[18px] border-[2px] border-[#141418] shadow-[5px_5px_0px_#141418] p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-11 h-11 rounded-[12px] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0 ${meta.iconBg}`}
          >
            <IconComp className="w-5 h-5 stroke-[2.3]" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="inline-block font-mono text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#FAF9F5] border-[1.4px] border-[#141418] text-[#141418]">
              {meta.badge}
            </span>
            <h3
              id="neo-dialog-title"
              className="text-[17px] font-extrabold text-[#141418] leading-tight mt-1.5"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
            >
              {req.title}
            </h3>
          </div>
        </div>

        <p className="text-[13px] font-medium text-[#3F3F46] leading-relaxed whitespace-pre-line max-h-[45vh] overflow-y-auto pr-1">
          {req.message}
        </p>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t-[1.5px] border-[#141418]/15">
          {req.kind === 'confirm' && (
            <button
              type="button"
              onClick={() => closeNeoDialog(false)}
              className="min-h-[44px] px-4 rounded-[12px] bg-[#FAF9F5] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[12.5px] font-extrabold text-[#141418] cursor-pointer active:translate-y-[1.5px] active:shadow-none transition-all"
            >
              {req.cancelLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => closeNeoDialog(true)}
            className={`min-h-[44px] px-5 rounded-[12px] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] text-[12.5px] font-extrabold cursor-pointer active:translate-y-[1.5px] active:shadow-none transition-all ${meta.confirmBg}`}
          >
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
