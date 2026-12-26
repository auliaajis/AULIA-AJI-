import React, { useRef, useState } from 'react';

interface FloatingSiBecikProps {
  visible: boolean;
  badgeCount: number;
  onClick: () => void;
}

export const SiBecikOwlMark: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M6 9.5V5.5L9.2 7.5C10.1 7.2 11 7 12 7s1.9.2 2.8.5L18 5.5v4c0 4.6-2.5 8.5-6 8.5s-6-3.9-6-8.5Z" />
    <circle cx="9.5" cy="11" r="1.4" />
    <circle cx="14.5" cy="11" r="1.4" />
    <path d="M10.8 13.5 12 15l1.2-1.5" />
    <path d="M9.5 18v2M14.5 18v2" />
  </svg>
);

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
      aria-label="Buka Si Becik"
      title="Si Becik — Rapikan Jadi Form (tekan untuk buka, geser vertikal untuk ubah posisi)"
      style={{
        position: 'fixed',
        top: `${topPercent}%`,
        right: '0px',
        transform: 'translateY(-50%)',
        width: '44px',
        height: '48px',
        zIndex: 950,
        touchAction: 'none',
      }}
      className="flex items-center justify-center bg-[#FFC224] text-[#141418] rounded-l-xl rounded-r-none border-2 border-r-0 border-[#141418] shadow-[-2px_3px_0px_#141418] cursor-pointer active:translate-y-[calc(-50%+1px)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#141418]"
    >
      <SiBecikOwlMark className="w-5 h-5" />

      {badgeCount > 0 && (
        <span
          aria-label={`${badgeCount} pemberitahuan Si Becik`}
          className="absolute -top-2 -left-2 min-w-[20px] h-[20px] px-1 rounded-full bg-[#FF5C35] text-white text-[10px] font-bold flex items-center justify-center border-2 border-[#141418] leading-none tabular-nums"
        >
          {displayBadge}
        </span>
      )}
    </button>
  );
}
