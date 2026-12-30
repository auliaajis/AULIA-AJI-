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
      className="min-h-[100dvh] w-full bg-[#FAF9F5] flex flex-col items-center justify-center px-6 py-10 md:px-12 cursor-pointer select-none focus:outline-none"
    >
      <div className="flex flex-col md:flex-row md:items-center md:justify-center md:gap-12 items-center text-center md:text-left max-w-[360px] md:max-w-[920px] w-full">
        <div className="shrink-0">
          <img
            src={elingLogoMark}
            alt="Logo ELING BK"
            draggable={false}
            className="w-40 h-40 sm:w-44 sm:h-44 md:w-56 md:h-56 lg:w-64 lg:h-64 object-contain mb-5 md:mb-0"
          />
        </div>

        <div className="flex flex-col items-center md:items-start">
          <span className="hidden md:inline-flex items-center px-3 py-1 mb-4 rounded-full bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] font-mono text-[10.5px] font-bold uppercase tracking-wider">
            Aplikasi Bimbingan &amp; Konseling Sekolah
          </span>

          <h1
            className="text-[32px] sm:text-[38px] md:text-[52px] lg:text-[60px] font-extrabold tracking-[-0.04em] leading-none text-[#16367A]"
            style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
          >
            ELING <span className="text-[#F59E0B]">BK</span>
          </h1>

          <p className="mt-2.5 md:mt-3.5 text-[12.5px] sm:text-[13.5px] md:text-[16px] font-medium text-[#3d4947] leading-snug max-w-[320px] md:max-w-[440px]">
            Elektronik Layanan, Informasi, lan Ngelingake Guru BK
          </p>

          <span className="hidden md:inline-flex items-center justify-center mt-6 px-6 py-3 rounded-[14px] bg-[#141418] text-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#FFC224] text-[14px] font-extrabold hover:translate-y-[-1px] transition-transform">
            Masuk ke ELING BK
          </span>

          <p className="mt-9 md:mt-4 text-[11px] font-medium text-[#52525B]/55">
            <span className="lg:hidden">Ketuk untuk masuk</span>
            <span className="hidden lg:inline">Klik di mana saja untuk masuk</span>
          </p>
        </div>
      </div>
    </div>
  );
}
