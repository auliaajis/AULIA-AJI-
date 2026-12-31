import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, Send, Loader2, ShieldCheck } from 'lucide-react';
import { Counselor, Student } from '../types';
import { apiFetch } from '../utils/apiFetch';
import { maskStudentNamesAndNisn } from '../utils/bkAssistantRules';
import {
  ElingAvatarChoice,
  getElingAvatarMeta,
  getTeacherPoliteCall,
} from '../utils/elingConfig';

type ChatMode = 'tanya-teknik' | 'rapikan-laporan' | 'buatkan-rpl';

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
  onClose: () => void;
}

const MODE_CHIPS: { id: ChatMode; label: string; placeholder: string }[] = [
  {
    id: 'tanya-teknik',
    label: 'Tanya Teknik',
    placeholder: 'Ceritakan situasi siswa tanpa nama lengkap...',
  },
  {
    id: 'rapikan-laporan',
    label: 'Rapikan Laporan',
    placeholder: 'Tempel catatan singkat untuk dirapikan jadi laporan...',
  },
  {
    id: 'buatkan-rpl',
    label: 'Buatkan RPL',
    placeholder: 'Tulis topik layanan klasikal, mis. etika media sosial...',
  },
];

export const ElingChatModal: React.FC<ElingChatModalProps> = ({
  isOpen,
  avatarChoice,
  activeCounselor,
  students,
  onClose,
}) => {
  const meta = getElingAvatarMeta(avatarChoice);
  const teacherCall = getTeacherPoliteCall(avatarChoice, activeCounselor);
  const [mode, setMode] = useState<ChatMode>('tanya-teknik');
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      role: 'eling',
      text: `Halo ${teacherCall}! Saya Eling. Ada yang ingin didiskusikan seputar teknik konseling, merapikan catatan laporan, atau menyusun RPL hari ini?`,
    },
  ]);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const activeChip = MODE_CHIPS.find((m) => m.id === mode) || MODE_CHIPS[0];

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = input.trim();
    if (!raw || isSending) return;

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
            mode,
          },
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const errHint =
          json?.error ||
          'Sambungan AI sedang sibuk. Silakan coba kirim ulang sebentar lagi.';
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'eling',
            text: `Maaf ${teacherCall}, ${errHint}`,
          },
        ]);
        return;
      }
      const replyText =
        json?.message ||
        `Maaf ${teacherCall}, Eling belum mendapat jawaban saat ini. Coba kirim ulang sebentar lagi ya.`;
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'eling',
          text: String(replyText),
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'eling',
          text: `Maaf ${teacherCall}, koneksi ke Eling sedang terganggu. Silakan coba lagi sebentar ya.`,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="eling-chat-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="fixed inset-0 z-[90] bg-[#141418]/35 flex items-end md:items-center justify-center p-0 md:p-4"
        >
          <motion.div
            key="eling-chat-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Chat AI Eling"
            initial={{ y: 40, opacity: 0.92 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0.92 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] h-[82dvh] max-h-[640px] flex flex-col bg-[#FAF9F5] rounded-t-[24px] md:rounded-[22px] border border-[#141418]/12 shadow-[0_18px_48px_rgba(20,20,24,0.2)] overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3 bg-white border-b border-[#141418]/10 flex items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-full overflow-hidden border-2 border-[#FFC224] bg-gradient-to-b from-[#FFF8E1] to-[#F3EBD1] shrink-0 flex items-start justify-center">
                  <img
                    src={meta.image}
                    alt="Eling"
                    className="w-[185%] max-w-none h-auto -mt-[4px] pointer-events-none select-none"
                  />
                </span>
                <div className="min-w-0">
                  <p
                    className="text-[15px] font-extrabold text-[#141418] leading-tight"
                    style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                  >
                    Eling
                  </p>
                  <p className="text-[11px] font-medium text-[#52525B] truncate">
                    Teman diskusi BK &bull; Privasi terjaga
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup chat Eling"
                className="w-8 h-8 rounded-full bg-[#FAF9F5] hover:bg-[#ECEAE2] border border-[#141418]/12 text-[#141418] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 stroke-[2.2]" />
              </button>
            </div>

            {/* Mode chips */}
            <div className="px-3.5 py-2 bg-white/80 border-b border-[#141418]/8 flex items-center gap-1.5 overflow-x-auto shrink-0" style={{ scrollbarWidth: 'none' }}>
              {MODE_CHIPS.map((c) => {
                const selected = mode === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setMode(c.id)}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#FFC224] text-[#141418] border-[#141418]/18'
                        : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/10 hover:text-[#141418]'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>

            {/* Messages */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-3 space-y-2.5 custom-scrollbar">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] bg-[#E7FBF0] border border-[#00C875]/30 text-[10.5px] font-semibold text-[#05603A]">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Nama siswa &amp; NISN otomatis disamarkan sebelum dikirim.</span>
              </div>

              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] px-3 py-2 rounded-[14px] text-[12.5px] leading-relaxed whitespace-pre-wrap break-words ${
                      m.role === 'user'
                        ? 'bg-[#141418] text-white rounded-br-[4px]'
                        : 'bg-white text-[#141418] border border-[#141418]/10 shadow-xs rounded-bl-[4px]'
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              ))}

              {isSending && (
                <div className="flex justify-start">
                  <div className="px-3 py-2 rounded-[14px] bg-white border border-[#141418]/10 text-[12px] font-semibold text-[#52525B] inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FFC224]" />
                    <span>Eling sedang berpikir...</span>
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </div>

            {/* Input */}
            <form
              onSubmit={handleSend}
              className="p-3 bg-white border-t border-[#141418]/10 flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={activeChip.placeholder}
                className="flex-1 min-w-0 h-[40px] px-3.5 rounded-[12px] bg-[#FAF9F5] border border-[#141418]/14 text-[12.5px] text-[#141418] focus:outline-none focus:border-[#FFC224]"
              />
              <button
                type="submit"
                disabled={!input.trim() || isSending}
                aria-label="Kirim pesan ke Eling"
                className="w-[40px] h-[40px] rounded-[12px] bg-[#FFC224] hover:bg-[#f5b718] disabled:opacity-45 text-[#141418] border border-[#141418]/15 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <Send className="w-4 h-4 stroke-[2.2]" />
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default ElingChatModal;
