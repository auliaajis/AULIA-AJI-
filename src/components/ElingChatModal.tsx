import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  Send,
  Loader2,
  ShieldCheck,
  ArrowRight,
  CheckCircle2,
  ClipboardPlus,
} from 'lucide-react';
import { Counselor, Student } from '../types';
import { apiFetch } from '../utils/apiFetch';
import { maskStudentNamesAndNisn } from '../utils/bkAssistantRules';
import {
  ElingAvatarChoice,
  getElingAvatarMeta,
  getElingTimeGreeting,
  getTeacherPoliteCall,
} from '../utils/elingConfig';
import { ElingInsightItem, ElingPageInsightReport } from '../utils/elingInsights';

interface ChatMessage {
  id: string;
  role: 'eling' | 'user';
  text: string;
}

interface ElingChatModalProps {
  isOpen: boolean;
  avatarChoice: ElingAvatarChoice;
  activeCounselor?: Counselor | null;
  students: Student[];
  insightReport?: ElingPageInsightReport | null;
  onExecuteInsightAction?: (item: ElingInsightItem) => void;
  onOpenCatatLayanan?: () => void;
  onClose: () => void;
}

const getSeverityBadgeStyle = (severity: ElingInsightItem['severity']) => {
  if (severity === 'high') {
    return 'bg-[#FEE2E2]/95 text-[#B91C1C]';
  }
  if (severity === 'medium') {
    return 'bg-[#FEF3C7]/95 text-[#92400E]';
  }
  return 'bg-[#E6F4F1]/95 text-[#00685f]';
};

const TECHNICAL_ERROR_PATTERN =
  /rate\s*exceeded|rate\s*limit|too\s*many\s*requests|quota|resource_exhausted|429|500|502|503|504|failed\s*to\s*fetch|network\s*error|api\s*key|unauthorized|forbidden|timeout/i;

function buildLocalFallbackReply(
  report: ElingPageInsightReport | null | undefined,
  teacherCall: string
): string {
  if (!report) {
    return `${teacherCall}, berikut panduan cepat dari data lokal: Anda tetap bisa memeriksa temuan di kartu insight halaman ini atau langsung mencatat layanan bila diperlukan.`;
  }
  if (report.isAllClear) {
    return `${teacherCall}, untuk saat ini ${report.allClearTitle.toLowerCase()}. ${report.allClearReason}`;
  }
  const lines = report.insights.slice(0, 3).map(
    (item, idx) => `${idx + 1}. ${item.title} — ${item.finding} Saran: ${item.suggestion}`
  );
  return `${teacherCall}, ini rangkuman data lokal ${report.pageTitle} yang bisa langsung Anda pakai:\n\n${lines.join('\n\n')}`;
}

export const ElingChatModal: React.FC<ElingChatModalProps> = ({
  isOpen,
  avatarChoice,
  activeCounselor,
  students,
  insightReport,
  onExecuteInsightAction,
  onOpenCatatLayanan,
  onClose,
}) => {
  const meta = getElingAvatarMeta(avatarChoice);
  const teacherCall = getTeacherPoliteCall(avatarChoice, activeCounselor);
  const greeting = getElingTimeGreeting(new Date());
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const isSendingRef = useRef(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  // Reset chat history & scroll insight cards to top every time overlay opens
  useEffect(() => {
    if (isOpen) {
      setMessages([]);
      setInput('');
      window.setTimeout(() => {
        scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      }, 40);
    }
  }, [isOpen, insightReport?.pageKey, insightReport?.pageTitle]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen && messages.length > 0) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = input.trim();
    if (!raw || isSending || isSendingRef.current) return;

    isSendingRef.current = true;
    const { maskedText } = maskStudentNamesAndNisn(raw, students);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: raw,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsSending(true);

    try {
      const res = await apiFetch('/api/gemini/daily-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'chat',
          payload: {
            userQuery: maskedText,
            counselorName: activeCounselor?.name || teacherCall,
            mode: 'tanya-teknik',
          },
        }),
      });
      const json = await res.json().catch(() => null);
      const rawReply = typeof json?.message === 'string' ? json.message.trim() : '';

      // On any error, quota exhaustion, empty answer, or technical/rate-limit text,
      // fall back cleanly to local insights with zero technical jargon shown.
      if (!res.ok || !json?.success || !rawReply || TECHNICAL_ERROR_PATTERN.test(rawReply)) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'eling',
            text: buildLocalFallbackReply(insightReport, teacherCall),
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'eling',
          text: rawReply,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'eling',
          text: buildLocalFallbackReply(insightReport, teacherCall),
        },
      ]);
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="eling-insight-stage-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          onClick={onClose}
          className="fixed inset-0 z-[90] bg-[#0b1220]/58 backdrop-blur-md flex flex-col overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-label={insightReport?.pageTitle || 'Insight Eling'}
        >
          {/* Floating X button in top-right corner of the screen */}
          <motion.button
            type="button"
            initial={{ opacity: 0, scale: 0.78 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.78 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24 }}
            whileTap={{ scale: 0.9 }}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Tutup Eling"
            className="fixed top-[calc(max(14px,env(safe-area-inset-top)))] right-4 z-[95] w-10 h-10 rounded-full bg-white/85 hover:bg-white text-[#141418] border border-white/60 shadow-[0_8px_24px_rgba(0,0,0,0.22)] backdrop-blur-md flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5 stroke-[2.3]" />
          </motion.button>

          {/* Main floating stage ABOVE the bottom bar (Eling feet never overlap bottom bar) */}
          <div
            className="flex-1 min-h-0 w-full max-w-[600px] mx-auto flex items-end gap-2 sm:gap-4 px-2 sm:px-5 pt-14 sm:pt-16 pb-1"
            onClick={(e) => e.stopPropagation()}
          >
            {/* LEFT: Large full-body Eling (~55% screen height), zero box behind, silky bounce + gentle wave & bob */}
            <motion.div
              key="eling-fullbody-actor"
              initial={{ y: 120, opacity: 0, scaleX: 0.88, scaleY: 0.82 }}
              animate={{ y: 0, opacity: 1, scaleX: 1, scaleY: 1 }}
              exit={{
                y: 96,
                opacity: 0,
                scaleX: 0.88,
                scaleY: 0.82,
                transition: { duration: 0.22, ease: [0.4, 0, 1, 1] },
              }}
              transition={{
                type: 'spring',
                stiffness: 210,
                damping: 20,
                mass: 0.95,
                opacity: { duration: 0.26, ease: 'easeOut' },
              }}
              style={{ transformOrigin: 'bottom center' }}
              className="relative shrink-0 flex flex-col items-center pointer-events-none select-none z-20 will-change-transform"
            >
              <motion.img
                src={meta.image}
                alt={`Eling ${meta.label}`}
                draggable={false}
                animate={{
                  y: [0, -6, 0, -4, 0],
                  rotate: [-1.4, 1.5, -0.8, 1.6, -1.4],
                }}
                transition={{
                  duration: 4.4,
                  repeat: Infinity,
                  ease: 'easeInOut',
                  delay: 0.18,
                }}
                style={{ transformOrigin: 'bottom center' }}
                className="h-[52vh] min-h-[260px] max-h-[460px] sm:h-[55vh] sm:max-h-[520px] max-w-[36vw] sm:max-w-[240px] w-auto object-contain object-bottom drop-shadow-[0_14px_26px_rgba(0,0,0,0.42)] will-change-transform"
              />
              {/* Soft ground shadow right beneath Eling's shoes */}
              <motion.div
                aria-hidden="true"
                animate={{
                  scaleX: [1, 0.92, 0.99, 0.93, 1],
                  opacity: [0.42, 0.31, 0.4, 0.32, 0.42],
                }}
                transition={{
                  duration: 4.4,
                  repeat: Infinity,
                  ease: 'easeInOut',
                  delay: 0.18,
                }}
                className="w-[70px] sm:w-[96px] h-[10px] -mt-[5px] rounded-full"
                style={{
                  background:
                    'radial-gradient(ellipse at center, rgba(0, 0, 0, 0.52) 0%, rgba(0, 0, 0, 0.16) 55%, rgba(0, 0, 0, 0) 80%)',
                }}
              />
            </motion.div>

            {/* RIGHT: Small pinned cloud bubble at top + independently scrollable frosted glass insight cards */}
            <motion.div
              key="eling-insight-column"
              initial={{ opacity: 0, scale: 0.84, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{
                opacity: 0,
                scale: 0.82,
                y: 22,
                transition: { duration: 0.18, ease: [0.4, 0, 1, 1] },
              }}
              transition={{
                type: 'spring',
                stiffness: 240,
                damping: 22,
                mass: 0.88,
                delay: 0.06,
                opacity: { duration: 0.22, ease: 'easeOut', delay: 0.06 },
              }}
              style={{ transformOrigin: 'left bottom' }}
              className="flex-1 min-w-0 h-full flex flex-col justify-end gap-2.5 overflow-hidden pb-1.5 will-change-transform"
            >
              {/* Small comic cloud bubble: ONLY greeting + insight label, thin border, tail pointing left to Eling */}
              <div className="relative shrink-0 w-full max-w-[248px] sm:max-w-[280px] self-center ml-2 sm:ml-1">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 260 96"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full overflow-visible pointer-events-none drop-shadow-[0_10px_22px_rgba(0,0,0,0.22)]"
                >
                  <path
                    vectorEffect="non-scaling-stroke"
                    d="M 38 14 C 58 0, 92 2, 118 10 C 148 -2, 188 0, 210 12 C 236 8, 256 22, 254 42 C 264 60, 252 80, 228 82 C 206 94, 168 94, 144 84 C 118 96, 78 94, 56 84 C 30 88, 12 76, 12 58 L -14 54 L 12 40 C 12 22, 22 12, 38 14 Z"
                    fill="#FFFDF6"
                    stroke="#141418"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                </svg>

                <div className="relative z-10 px-6 py-4 text-center">
                  <p className="text-[12px] sm:text-[13px] font-extrabold text-[#141418] leading-snug">
                    {greeting} {teacherCall}
                  </p>
                  {insightReport && (
                    <p className="mt-0.5 text-[10.5px] sm:text-[11px] font-bold text-[#00685f] leading-tight">
                      {insightReport.pageTitle}
                    </p>
                  )}
                </div>
              </div>

              {/* Scrollable frosted-glass insight cards (Eling & cloud stay completely stationary) */}
              <div
                ref={scrollBodyRef}
                className="min-h-0 overflow-y-auto overscroll-contain space-y-2.5 pr-0.5 pb-1 custom-scrollbar"
              >
                {insightReport && (
                  <>
                    {insightReport.isAllClear ? (
                      <div className="p-3.5 rounded-[20px] bg-white/82 backdrop-blur-md shadow-[0_8px_24px_rgba(11,18,32,0.18)] text-center space-y-1.5">
                        <CheckCircle2 className="w-6 h-6 text-[#059669] mx-auto" />
                        <p className="text-[12.5px] sm:text-[13px] font-extrabold text-[#065F46] leading-tight">
                          {insightReport.allClearTitle}
                        </p>
                        <p className="text-[11px] sm:text-[11.5px] text-[#047857] leading-relaxed">
                          {insightReport.allClearReason}
                        </p>
                      </div>
                    ) : (
                      insightReport.insights.slice(0, 3).map((item) => (
                        <div
                          key={item.id}
                          className="p-3.5 rounded-[20px] bg-white/82 backdrop-blur-md shadow-[0_8px_24px_rgba(11,18,32,0.18)] space-y-1.5 text-left"
                        >
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-full text-[9.5px] font-extrabold leading-none ${getSeverityBadgeStyle(
                              item.severity
                            )}`}
                          >
                            {item.badge}
                          </span>

                          <h4 className="text-[12.5px] sm:text-[13px] font-extrabold text-[#0b1c30] leading-snug">
                            {item.title}
                          </h4>

                          <p className="text-[11px] sm:text-[11.5px] text-[#27272A] leading-relaxed">
                            <strong className="font-bold text-[#0b1c30]">Temuan:</strong>{' '}
                            {item.finding}
                          </p>

                          <p className="text-[11px] sm:text-[11.5px] text-[#3d4947] leading-relaxed">
                            <strong className="font-semibold text-[#0b1c30]">Saran:</strong>{' '}
                            {item.suggestion}
                          </p>

                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => onExecuteInsightAction?.(item)}
                              className="h-8 px-3.5 rounded-full bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] text-[11px] sm:text-[11.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform shadow-[0_4px_12px_rgba(255,194,36,0.38)]"
                            >
                              <span>{item.actionLabel}</span>
                              <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </>
                )}

                {/* Optional Q&A chat replies displayed as frosted-glass cards below insights */}
                {messages.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/75 backdrop-blur-md text-[9.5px] font-semibold text-[#05603A] shadow-xs">
                      <ShieldCheck className="w-3 h-3 shrink-0" />
                      <span>Nama &amp; NISN disamarkan otomatis</span>
                    </div>

                    {messages.map((m) => (
                      <div
                        key={m.id}
                        className={`px-3 py-2.5 rounded-[18px] text-[11.5px] leading-relaxed whitespace-pre-wrap break-words backdrop-blur-md shadow-[0_6px_18px_rgba(11,18,32,0.14)] ${
                          m.role === 'user'
                            ? 'bg-[#0b1c30]/88 text-white ml-4'
                            : 'bg-white/85 text-[#0b1c30] mr-2'
                        }`}
                      >
                        {m.text}
                      </div>
                    ))}
                  </div>
                )}

                {isSending && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/82 backdrop-blur-md text-[11px] font-semibold text-[#3d4947] shadow-xs">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FFC224]" />
                    <span>Eling sedang berpikir...</span>
                  </div>
                )}

                <div ref={endRef} />
              </div>
            </motion.div>
          </div>

          {/* Full-width bottom dock: Catat Layanan + free-question input (positioned BELOW Eling's feet) */}
          <div
            className="shrink-0 w-full max-w-[600px] mx-auto px-3 sm:px-5 pt-2 pb-[calc(max(12px,env(safe-area-inset-bottom)))] flex flex-col gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            {onOpenCatatLayanan && (
              <div className="flex justify-center sm:justify-start">
                <button
                  type="button"
                  onClick={onOpenCatatLayanan}
                  className="h-9 px-4 rounded-full text-[12px] font-extrabold bg-[#00685f] hover:bg-[#005049] text-white inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all shadow-[0_6px_18px_rgba(0,0,0,0.28)]"
                >
                  <ClipboardPlus className="w-4 h-4 stroke-[2.2]" />
                  <span>Catat Layanan</span>
                </button>
              </div>
            )}

            <form
              onSubmit={handleSend}
              className="w-full flex items-center gap-2 bg-white/90 backdrop-blur-md p-1.5 rounded-full shadow-[0_10px_28px_rgba(0,0,0,0.28)]"
            >
              <input
                type="text"
                value={input}
                readOnly={isSending}
                onChange={(e) => setInput(e.target.value)}
                placeholder={isSending ? 'Menunggu jawaban...' : 'Tanya bebas ke Eling...'}
                className="flex-1 min-w-0 h-9 px-3.5 rounded-full bg-transparent text-[12.5px] sm:text-[13px] text-[#0b1c30] placeholder:text-[#64748b] focus:outline-none read-only:opacity-65"
              />
              <button
                type="submit"
                disabled={!input.trim() || isSending}
                aria-label="Kirim pesan ke Eling"
                className="w-9 h-9 rounded-full bg-[#FFC224] hover:bg-[#f5b718] disabled:opacity-45 disabled:cursor-not-allowed text-[#141418] flex items-center justify-center shrink-0 cursor-pointer transition-colors shadow-xs"
              >
                {isSending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4 stroke-[2.3]" />
                )}
              </button>
            </form>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default ElingChatModal;
