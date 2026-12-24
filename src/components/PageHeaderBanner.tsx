import React from 'react';
import { Sparkles, Info } from 'lucide-react';

export interface PageHeaderBannerProps {
  title: string;
  category: string;
  description: string;
  icon: React.ReactNode;
  badge?: string | React.ReactNode;
  actions?: React.ReactNode;
  stats?: {
    label: string;
    value: string | number;
    color?: string;
  }[];
  workflowHint?: string;
}

export const PageHeaderBanner: React.FC<PageHeaderBannerProps> = ({
  title,
  category,
  description,
  icon,
  badge,
  actions,
  stats,
  workflowHint
}) => {
  return (
    <div className="neo-card overflow-hidden mb-4">
      <div className="p-4 flex flex-col gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-11 h-11 rounded-[13px] bg-[#FFC224] text-[#141418] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
            {icon}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-mono text-[9px] font-bold uppercase tracking-[0.06em] text-[#141418] bg-[#FAF9F5] px-2 py-0.5 rounded-full border-[1.3px] border-[#141418]">
                {category}
              </span>
              {badge && (
                typeof badge === 'string' ? (
                  <span className="font-mono text-[9px] font-bold text-[#141418] bg-[#E7FBF0] px-2 py-0.5 rounded-full border-[1.3px] border-[#141418]">
                    {badge}
                  </span>
                ) : (
                  badge
                )
              )}
            </div>

            <h1 className="font-display text-[19px] font-extrabold text-[#141418] tracking-[-0.02em] leading-tight">
              {title}
            </h1>

            <p className="text-[11.5px] text-[#52525B] font-medium leading-[1.4]">
              {description}
            </p>
          </div>
        </div>

        {actions && (
          <div className="flex items-center gap-2 flex-wrap pt-2.5 border-t-[1.5px] border-[#141418]/12 w-full">
            {actions}
          </div>
        )}
      </div>

      {(stats || workflowHint) && (
        <div className="bg-[#FAF9F5] px-4 py-2.5 border-t-[1.6px] border-[#141418] flex flex-col gap-2 text-xs">
          {workflowHint && (
            <div className="flex items-center gap-1.5 text-[#141418] font-bold text-[10.5px] min-w-0">
              <Info className="w-3.5 h-3.5 shrink-0 text-[#2D6BFF]" />
              <span className="text-[#52525B] font-semibold shrink-0">Alur:</span>
              <span className="truncate">{workflowHint}</span>
            </div>
          )}

          {stats && stats.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5">
              {stats.map((s, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-[9px] bg-white border-[1.3px] border-[#141418]/25"
                >
                  <span className="font-mono text-[9px] font-bold uppercase text-[#52525B] truncate">
                    {s.label}
                  </span>
                  <span className="font-mono text-[10.5px] font-bold text-[#141418] tabular-nums shrink-0">
                    {s.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PageHeaderBanner;
