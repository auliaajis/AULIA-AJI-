import React, { useRef, useState } from 'react';
import { Bot } from 'lucide-react';

interface FloatingSiBecikProps {
  visible: boolean;
  badgeCount: number;
  onClick: () => void;
}

export default function FloatingSiBecik({
  visible,
  badgeCount,
  onClick,
}: FloatingSiBecikProps) {
  const [topPercent, setTopPercent] = useState<number>(48);
  const dragStateRef = useRef<{
    active: boolean;
    startY: number;
    startPercent: number;
    moved: boolean;
  }>({
    active: false,
    startY: 0,
    startPercent: 48,
    moved: false,
  });

  if (!visible) return null;

  const displayBadge = badgeCount > 9 ? '9+' : String(badgeCount);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragStateRef.current = {
      active: true,
      startY: e.clientY,
      startPercent: topPercent,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragStateRef.current.active) return;
    const deltaY = e.clientY - dragStateRef.current.startY;
    if (Math.abs(deltaY) > 6) {
      dragStateRef.current.moved = true;
    }
    if (dragStateRef.current.moved && typeof window !== 'undefined' && window.innerHeight > 0) {
      const deltaPercent = (deltaY / window.innerHeight) * 100;
      const next = Math.max(20, Math.min(72, dragStateRef.current.startPercent + deltaPercent));
      setTopPercent(next);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragStateRef.current.active) return;
    const wasDragged = dragStateRef.current.moved;
    dragStateRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    if (!wasDragged) {
      onClick();
    }
  };

  return (
    <button
      type="button"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      aria-label="Buka Asisten AI Si Becik"
      title="Si Becik — Asisten AI Guru BK (tekan untuk buka, geser vertikal untuk ubah posisi)"
      style={{
        position: 'fixed',
        top: `${topPercent}%`,
        right: '0px',
        transform: 'translateY(-50%)',
        width: '42px',
        height: '46px',
        zIndex: 950,
        touchAction: 'none',
        backdropFilter: 'blur(18px) saturate(180%)',
        WebkitBackdropFilter: 'blur(18px) saturate(180%)',
        boxShadow:
          'inset 0 1.5px 0 rgba(255,255,255,0.45), -4px 8px 20px -4px rgba(0, 104, 95, 0.36)',
        background: 'linear-gradient(145deg, rgba(0, 128, 114, 0.88), rgba(0, 82, 74, 0.94))',
      }}
      className="flex items-center justify-center text-white rounded-l-2xl rounded-r-none border border-r-0 border-white/45 cursor-pointer transition-[background,box-shadow] duration-200 hover:brightness-110 active:scale-95 focus:outline-none focus:ring-2 focus:ring-[#00685f]/50"
    >
      <Bot className="w-5 h-5 text-white" strokeWidth={2.2} />

      {badgeCount > 0 && (
        <span
          aria-label={`${badgeCount} pemberitahuan Si Becik`}
          className="absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center border-2 border-white shadow-sm leading-none"
        >
          {displayBadge}
        </span>
      )}
    </button>
  );
}
