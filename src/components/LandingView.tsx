import React from 'react';
import elingLogoMark from '../assets/images/eling_bk_mark.png';

interface LandingViewProps {
  onTap: () => void;
}

export default function LandingView({ onTap }: LandingViewProps) {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onTap();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="ELING BK — Ketuk untuk masuk"
      onClick={onTap}
      onKeyDown={handleKeyDown}
      className="min-h-[100dvh] w-full bg-[#FAF9F5] flex flex-col items-center justify-center px-6 py-10 text-center cursor-pointer select-none focus:outline-none"
    >
      <div className="flex flex-col items-center max-w-[360px] w-full">
        <img
          src={elingLogoMark}
          alt="Logo ELING BK"
          draggable={false}
          className="w-40 h-40 sm:w-44 sm:h-44 lg:w-48 lg:h-48 max-w-[192px] max-h-[192px] object-contain mb-5"
        />

        <h1
          className="text-[32px] sm:text-[38px] font-extrabold tracking-[-0.04em] leading-none text-[#16367A]"
          style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
        >
          ELING <span className="text-[#F59E0B]">BK</span>
        </h1>

        <p className="mt-2.5 text-[12.5px] sm:text-[13.5px] font-medium text-[#3d4947] leading-snug max-w-[320px]">
          Elektronik Layanan, Informasi, lan Ngelingake Guru BK
        </p>

        <p className="mt-9 text-[11px] font-medium text-[#52525B]/55">
          <span className="lg:hidden">Ketuk untuk masuk</span>
          <span className="hidden lg:inline">Klik untuk masuk</span>
        </p>
      </div>
    </div>
  );
}
