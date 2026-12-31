import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Award,
  BarChart3,
  CalendarCheck2,
  ChevronRight,
  Clock,
  HeartHandshake,
  LineChart,
  Monitor,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import {
  ClassAttendanceRecord,
  CounselingService,
  StudentAchievement,
  ViolationRecord,
} from '../types';
import { getRujukanCategoryLabel } from '../utils/rujukanHelper';

export type UnifiedCardTabId =
  | 'monitor'
  | 'layanan'
  | 'pelanggaran'
  | 'absensi'
  | 'apresiasi'
  | 'tren';

export type ChartDisplayMode = 'garis' | 'batang';

const TAB_STORAGE_KEY = 'eling_bk_unified_card_tab';
const MODE_STORAGE_KEY = 'eling_bk_unified_card_mode';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

// Palet gradasi modern menyala (sesuai mockup Monitor & Grafik)
const VIVID_BAR_GRADIENTS = [
  { from: '#3EF2FF', to: '#1A8CFF', glow: 'rgba(56, 210, 255, 0.35)' }, // Cyan -> Blue
  { from: '#AE8DFF', to: '#633CFF', glow: 'rgba(130, 92, 255, 0.35)' }, // Lavender -> Violet
  { from: '#FF8AC5', to: '#E84393', glow: 'rgba(255, 105, 180, 0.35)' }, // Pink -> Magenta
  { from: '#FFB74D', to: '#F56A1B', glow: 'rgba(255, 148, 52, 0.35)' }, // Amber -> Orange
  { from: '#4EFFA9', to: '#00C875', glow: 'rgba(0, 224, 130, 0.32)' }, // Mint -> Emerald
  { from: '#74D8FF', to: '#4C6EF5', glow: 'rgba(76, 110, 245, 0.32)' }, // Sky -> Indigo
];

interface TabDef {
  id: UnifiedCardTabId;
  label: string;
  targetView: string;
  subtitle: string;
  icon: typeof Monitor;
}

const UNIFIED_TABS: TabDef[] = [
  {
    id: 'monitor',
    label: 'Monitor',
    targetView: 'rujukan-piket',
    subtitle: 'Ringkasan penanganan kasus aktif',
    icon: Monitor,
  },
  {
    id: 'layanan',
    label: 'Layanan',
    targetView: 'layanan-bk',
    subtitle: 'Per jenis layanan bulan berjalan',
    icon: HeartHandshake,
  },
  {
    id: 'pelanggaran',
    label: 'Pelanggaran',
    targetView: 'rujukan-piket',
    subtitle: 'Per kategori bulan berjalan',
    icon: ShieldAlert,
  },
  {
    id: 'absensi',
    label: 'Absensi',
    targetView: 'absensi',
    subtitle: 'Rekap Alpa, Izin & Sakit bulan ini',
    icon: CalendarCheck2,
  },
  {
    id: 'apresiasi',
    label: 'Apresiasi',
    targetView: 'apresiasi',
    subtitle: 'Per kategori apresiasi bulan ini',
    icon: Award,
  },
  {
    id: 'tren',
    label: 'Tren',
    targetView: 'laporan-rekap',
    subtitle: 'Layanan & kasus 6 bulan terakhir',
    icon: TrendingUp,
  },
];

const readSavedTab = (): UnifiedCardTabId => {
  try {
    const raw = localStorage.getItem(TAB_STORAGE_KEY);
    if (
      raw === 'monitor' ||
      raw === 'layanan' ||
      raw === 'pelanggaran' ||
      raw === 'absensi' ||
      raw === 'apresiasi' ||
      raw === 'tren'
    ) {
      return raw;
    }
  } catch {}
  return 'monitor';
};

const readSavedMode = (): ChartDisplayMode => {
  try {
    const raw = localStorage.getItem(MODE_STORAGE_KEY);
    if (raw === 'garis' || raw === 'batang') return raw;
  } catch {}
  return 'batang';
};

const getServiceBucketLabel = (serviceType: string): string => {
  const lower = String(serviceType || '').toLowerCase();
  if (lower.includes('perorangan') || lower.includes('individual')) return 'Individu';
  if (lower.includes('konseling kelompok')) return 'Kons. Kel';
  if (lower.includes('klasikal')) return 'Klasikal';
  if (lower.includes('bimbingan kelompok')) return 'Bim. Kel';
  if (lower.includes('home visit') || lower.includes('kunjungan rumah')) return 'Home Visit';
  if (lower.includes('mediasi')) return 'Mediasi';
  if (lower.includes('konsultasi')) return 'Konsultasi';
  if (lower.includes('referal') || lower.includes('referral') || lower.includes('alih tangan')) return 'Rujukan';
  if (lower.includes('observasi') || lower.includes('wawancara')) return 'Observasi';
  return 'Lainnya';
};

const getShortCategory = (raw: string): string => {
  const clean = String(raw || 'Lainnya').trim();
  if (clean.length <= 10) return clean;
  if (/akademik/i.test(clean)) return 'Akademik';
  if (/non[- ]?akademik/i.test(clean)) return 'Non-Akad';
  if (/sosial|peduli/i.test(clean)) return 'Sosial';
  if (/disiplin|sikap|perilaku|karakter/i.test(clean)) return 'Disiplin';
  if (/keagamaan|ibadah|religi/i.test(clean)) return 'Religi';
  if (/kebersihan|lingkungan/i.test(clean)) return 'Lingk.';
  if (/kekerasan fisik/i.test(clean)) return 'Fisik';
  if (/kekerasan seksual/i.test(clean)) return 'Seksual';
  if (/perundung/i.test(clean)) return 'Bully';
  if (/diskrimin/i.test(clean)) return 'Diskrim';
  if (/integritas/i.test(clean)) return 'Integritas';
  return `${clean.slice(0, 8)}…`;
};

const buildSmoothSplinePath = (pts: { x: number; y: number }[]): string => {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
};

const usePrefersReducedMotion = (): boolean => {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);
  return reduced;
};

interface ChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  value: number;
  gradientIdx: number;
}

interface MonitorStats {
  totalKasus: number;
  baru: number;
  proses: number;
  dilimpahkan: number;
  selesai: number;
  selesaiPercent: number;
  baruPct: number;
  prosesPct: number;
  dilimpahkanPct: number;
  selesaiPct: number;
}

interface DarkBarChartProps {
  data: ChartPoint[];
  animKey: number;
  reducedMotion: boolean;
  onSelect: () => void;
}

const DarkGradientBarChart: React.FC<DarkBarChartProps> = ({
  data,
  animKey,
  reducedMotion,
  onSelect,
}) => {
  const maxVal = Math.max(0, ...data.map((d) => d.value));
  const maxIdx = maxVal > 0 ? data.findIndex((d) => d.value === maxVal) : -1;
  const count = Math.max(1, data.length);
  const totalWindowMs = 1150;
  const barDurationMs = 520;
  const staggerMs =
    count > 1 ? Math.min(140, Math.max(65, (totalWindowMs - barDurationMs) / (count - 1))) : 0;
  const peakDelayMs = Math.min(1380, barDurationMs + staggerMs * (count - 1) + 70);

  const [displayValues, setDisplayValues] = useState<number[]>(() =>
    reducedMotion ? data.map((d) => d.value) : data.map(() => 0)
  );
  const [started, setStarted] = useState(reducedMotion);
  const [showPeak, setShowPeak] = useState(reducedMotion);

  useEffect(() => {
    if (reducedMotion) {
      setStarted(true);
      setShowPeak(true);
      setDisplayValues(data.map((d) => d.value));
      return;
    }

    setStarted(false);
    setShowPeak(false);
    setDisplayValues(data.map(() => 0));

    let rafId = 0;
    const startTs = performance.now();
    const startFrame = requestAnimationFrame(() => setStarted(true));

    const tick = (now: number) => {
      const elapsed = now - startTs;
      let done = true;
      const next = data.map((d, i) => {
        const t = Math.min(1, Math.max(0, (elapsed - i * staggerMs) / barDurationMs));
        if (t < 1) done = false;
        const eased = 1 - Math.pow(1 - t, 3);
        return Math.round(d.value * eased);
      });
      setDisplayValues(next);
      if (!done) rafId = requestAnimationFrame(tick);
      else setDisplayValues(data.map((d) => d.value));
    };

    rafId = requestAnimationFrame(tick);
    const badgeTimer = window.setTimeout(() => setShowPeak(true), peakDelayMs);

    return () => {
      cancelAnimationFrame(startFrame);
      cancelAnimationFrame(rafId);
      window.clearTimeout(badgeTimer);
    };
  }, [animKey, data, reducedMotion, staggerMs, peakDelayMs]);

  return (
    <div
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className="h-full flex flex-col justify-end cursor-pointer select-none"
    >
      <div className="relative h-[168px] flex items-end justify-around gap-2 sm:gap-3 px-1 border-b border-white/12">
        {/* Subtle dashed horizontal guide lines */}
        <div className="pointer-events-none absolute inset-x-0 top-7 border-t border-dashed border-white/10" />
        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-white/10" />

        {data.map((item, idx) => {
          const grad = VIVID_BAR_GRADIENTS[item.gradientIdx % VIVID_BAR_GRADIENTS.length];
          const pct =
            maxVal > 0 ? Math.max(item.value > 0 ? 12 : 3, (item.value / maxVal) * 100) : 3;
          const isPeak = idx === maxIdx && maxVal > 0;

          return (
            <div
              key={`${animKey}-${item.key}`}
              className="flex-1 max-w-[66px] h-full flex flex-col items-center justify-end min-w-0"
              title={`${item.fullLabel}: ${item.value}`}
            >
              {/* Peak marker */}
              <div className="h-[18px] flex items-end justify-center mb-0.5">
                {isPeak && (
                  <motion.span
                    initial={{ opacity: 0, scale: 0.72, y: 4 }}
                    animate={
                      showPeak
                        ? { opacity: 1, scale: 1, y: 0 }
                        : { opacity: 0, scale: 0.72, y: 4 }
                    }
                    transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                    className="px-1.5 py-[1px] rounded-full bg-[#FFC224] text-[#141418] text-[8px] font-extrabold leading-tight whitespace-nowrap shadow-[0_2px_8px_rgba(255,194,36,0.4)]"
                  >
                    Tertinggi
                  </motion.span>
                )}
              </div>

              {/* Count-up integer */}
              <motion.span
                initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
                animate={started ? { opacity: 1, y: 0 } : { opacity: 0, y: 4 }}
                transition={{
                  duration: reducedMotion ? 0 : 0.3,
                  delay: reducedMotion ? 0 : (idx * staggerMs) / 1000,
                }}
                className="text-[12.5px] font-extrabold text-white tabular-nums leading-none mb-1.5 drop-shadow-xs"
              >
                {displayValues[idx] ?? 0}
              </motion.span>

              {/* Vibrant rounded-top gradient bar */}
              <div className="w-full flex items-end justify-center" style={{ height: '112px' }}>
                <motion.div
                  initial={{ height: reducedMotion ? `${pct}%` : '0%' }}
                  animate={{ height: started ? `${pct}%` : '0%' }}
                  transition={{
                    duration: reducedMotion ? 0 : barDurationMs / 1000,
                    delay: reducedMotion ? 0 : (idx * staggerMs) / 1000,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{
                    background: `linear-gradient(180deg, ${grad.from} 0%, ${grad.to} 100%)`,
                    boxShadow: `0 0 14px ${grad.glow}, inset 0 1px 0 rgba(255,255,255,0.45)`,
                  }}
                  className="w-full max-w-[40px] rounded-t-[11px]"
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Labels */}
      <div className="flex items-start justify-around gap-1.5 px-1 pt-2">
        {data.map((item) => (
          <span
            key={`lbl-${item.key}`}
            title={item.fullLabel}
            className="flex-1 max-w-[66px] text-center text-[10px] font-semibold text-white/78 leading-tight truncate"
          >
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
};

interface DarkLineChartProps {
  data: ChartPoint[];
  animKey: number;
  reducedMotion: boolean;
  onSelect: () => void;
}

const DarkCurvedLineChart: React.FC<DarkLineChartProps> = ({
  data,
  animKey,
  reducedMotion,
  onSelect,
}) => {
  const width = 340;
  const height = 192;
  const padLeft = 26;
  const padRight = 26;
  const padTop = 36;
  const padBottom = 30;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;
  const baseY = padTop + innerH;

  const rawMax = Math.max(0, ...data.map((d) => d.value));
  const maxVal = Math.max(1, rawMax);
  const maxIdx = rawMax > 0 ? data.findIndex((d) => d.value === rawMax) : -1;

  const points = useMemo(() => {
    const step = data.length > 1 ? innerW / (data.length - 1) : 0;
    return data.map((d, idx) => ({
      ...d,
      x: data.length === 1 ? width / 2 : padLeft + idx * step,
      y: baseY - (d.value / maxVal) * (innerH * 0.84),
    }));
  }, [data, innerW, innerH, baseY, maxVal]);

  const splinePath = useMemo(() => buildSmoothSplinePath(points), [points]);
  const areaPath = useMemo(() => {
    if (points.length === 0) return '';
    if (points.length === 1) {
      return `M ${points[0].x - 24} ${baseY} L ${points[0].x - 24} ${points[0].y} L ${points[0].x + 24} ${points[0].y} L ${points[0].x + 24} ${baseY} Z`;
    }
    const first = points[0];
    const last = points[points.length - 1];
    return `${splinePath} L ${last.x.toFixed(1)} ${baseY.toFixed(1)} L ${first.x.toFixed(1)} ${baseY.toFixed(1)} Z`;
  }, [splinePath, points, baseY]);

  const strokeGradId = `dark-line-stroke-${animKey}`;
  const areaGradId = `dark-line-area-${animKey}`;
  const clipId = `dark-line-clip-${animKey}`;
  const drawDurationSec = 1.1;
  const [showPeak, setShowPeak] = useState(reducedMotion);

  useEffect(() => {
    if (reducedMotion) {
      setShowPeak(true);
      return;
    }
    setShowPeak(false);
    const t = window.setTimeout(() => setShowPeak(true), 1260);
    return () => window.clearTimeout(t);
  }, [animKey, reducedMotion]);

  return (
    <div
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className="h-full flex items-center justify-center cursor-pointer select-none"
    >
      <svg
        key={`line-svg-${animKey}`}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full max-h-[196px] overflow-visible"
        role="img"
        aria-label="Grafik garis melengkung"
      >
        <defs>
          <linearGradient id={strokeGradId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#3EF2FF" />
            <stop offset="50%" stopColor="#9B7CFF" />
            <stop offset="100%" stopColor="#FF72B6" />
          </linearGradient>
          <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3EF2FF" stopOpacity="0.34" />
            <stop offset="55%" stopColor="#7C5CFF" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#0B1224" stopOpacity="0" />
          </linearGradient>
          <clipPath id={clipId}>
            <motion.rect
              x={0}
              y={0}
              height={height}
              initial={{ width: reducedMotion ? width : 0 }}
              animate={{ width }}
              transition={{
                duration: reducedMotion ? 0 : drawDurationSec,
                ease: [0.22, 1, 0.36, 1],
              }}
            />
          </clipPath>
        </defs>

        {/* Horizontal dashed guides */}
        <line
          x1={padLeft - 8}
          y1={padTop + innerH * 0.16}
          x2={width - padRight + 8}
          y2={padTop + innerH * 0.16}
          stroke="rgba(255,255,255,0.1)"
          strokeDasharray="3 4"
        />
        <line
          x1={padLeft - 8}
          y1={padTop + innerH * 0.56}
          x2={width - padRight + 8}
          y2={padTop + innerH * 0.56}
          stroke="rgba(255,255,255,0.1)"
          strokeDasharray="3 4"
        />
        <line
          x1={padLeft - 8}
          y1={baseY}
          x2={width - padRight + 8}
          y2={baseY}
          stroke="rgba(255,255,255,0.16)"
          strokeWidth={1}
        />

        {/* Gradient area under spline */}
        <path d={areaPath} fill={`url(#${areaGradId})`} clipPath={`url(#${clipId})`} />

        {/* Soft glow behind line */}
        <motion.path
          d={splinePath}
          fill="none"
          stroke={`url(#${strokeGradId})`}
          strokeWidth={6}
          strokeLinecap="round"
          strokeOpacity={0.25}
          initial={{ pathLength: reducedMotion ? 1 : 0 }}
          animate={{ pathLength: 1 }}
          transition={{
            duration: reducedMotion ? 0 : drawDurationSec,
            ease: [0.22, 1, 0.36, 1],
          }}
        />

        {/* Crisp curved spline line */}
        <motion.path
          d={splinePath}
          fill="none"
          stroke={`url(#${strokeGradId})`}
          strokeWidth={3}
          strokeLinecap="round"
          initial={{ pathLength: reducedMotion ? 1 : 0 }}
          animate={{ pathLength: 1 }}
          transition={{
            duration: reducedMotion ? 0 : drawDurationSec,
            ease: [0.22, 1, 0.36, 1],
          }}
        />

        {/* Dots + values + peak badge */}
        {points.map((pt, idx) => {
          const arrivalDelay = reducedMotion
            ? 0
            : (idx / Math.max(1, points.length - 1)) * (drawDurationSec * 0.9);
          const isPeak = idx === maxIdx && rawMax > 0;
          const grad = VIVID_BAR_GRADIENTS[pt.gradientIdx % VIVID_BAR_GRADIENTS.length];

          return (
            <g key={`ln-pt-${animKey}-${pt.key}`}>
              <motion.circle
                cx={pt.x}
                cy={pt.y}
                r={isPeak ? 6 : 4.5}
                fill={isPeak ? '#FFC224' : grad.from}
                stroke="#0E172D"
                strokeWidth={2}
                style={{ transformOrigin: `${pt.x}px ${pt.y}px` }}
                initial={reducedMotion ? { scale: 1, opacity: 1 } : { scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{
                  delay: arrivalDelay,
                  type: 'spring',
                  stiffness: 460,
                  damping: 18,
                }}
              />

              <motion.text
                x={pt.x}
                y={pt.y - 11}
                textAnchor="middle"
                fontSize="11.5"
                fontWeight="800"
                fill="#FFFFFF"
                initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  delay: arrivalDelay + (reducedMotion ? 0 : 0.06),
                  duration: reducedMotion ? 0 : 0.25,
                }}
              >
                {pt.value}
              </motion.text>

              {isPeak && (
                <motion.g
                  initial={{ opacity: 0, y: 4 }}
                  animate={showPeak ? { opacity: 1, y: 0 } : { opacity: 0, y: 4 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                >
                  <rect
                    x={Math.min(width - 54, Math.max(4, pt.x - 25))}
                    y={Math.max(1, pt.y - 35)}
                    width={50}
                    height={14}
                    rx={7}
                    fill="#FFC224"
                  />
                  <text
                    x={Math.min(width - 29, Math.max(29, pt.x))}
                    y={Math.max(11, pt.y - 25)}
                    textAnchor="middle"
                    fontSize="8.2"
                    fontWeight="800"
                    fill="#141418"
                  >
                    Tertinggi
                  </text>
                </motion.g>
              )}

              <text
                x={pt.x}
                y={baseY + 18}
                textAnchor="middle"
                fontSize="10"
                fontWeight="600"
                fill="rgba(255,255,255,0.75)"
              >
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface DashboardMonitorAnalyticsCardProps {
  monitorStats: MonitorStats;
  animTotalKasus: number;
  animBaru: number;
  animProses: number;
  animDilimpahkan: number;
  animSelesai: number;
  animSelesaiPercent: number;
  services: CounselingService[];
  violations: ViolationRecord[];
  attendanceHistory: ClassAttendanceRecord[];
  achievements: StudentAchievement[];
  now: Date;
  onNavigateToTab: (tab: string) => void;
}

export const DashboardMonitorAnalyticsCard: React.FC<DashboardMonitorAnalyticsCardProps> = ({
  monitorStats,
  animTotalKasus,
  animBaru,
  animProses,
  animDilimpahkan,
  animSelesai,
  animSelesaiPercent,
  services,
  violations,
  attendanceHistory,
  achievements,
  now,
  onNavigateToTab,
}) => {
  const [activeTab, setActiveTab] = useState<UnifiedCardTabId>(() => readSavedTab());
  const [chartMode, setChartMode] = useState<ChartDisplayMode>(() => readSavedMode());
  const [animKey, setAnimKey] = useState<number>(0);
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [monitorBarReady, setMonitorBarReady] = useState<boolean>(false);
  const cardRef = useRef<HTMLElement | null>(null);
  const hasPlayedRef = useRef<boolean>(false);
  const reducedMotion = usePrefersReducedMotion();

  const currentYm = useMemo(() => {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }, [now]);

  const monthLabel = `${SHORT_MONTHS[now.getMonth()] || ''} ${now.getFullYear()}`;

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      setMonitorBarReady(true);
      hasPlayedRef.current = true;
      return;
    }

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !hasPlayedRef.current) {
          hasPlayedRef.current = true;
          setIsVisible(true);
          setMonitorBarReady(true);
          setAnimKey((k) => k + 1);
        }
      },
      { threshold: 0.15 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const handleSelectTab = (tabId: UnifiedCardTabId) => {
    setActiveTab(tabId);
    try {
      localStorage.setItem(TAB_STORAGE_KEY, tabId);
    } catch {}
    setIsVisible(true);
    if (tabId === 'monitor') {
      setMonitorBarReady(false);
      requestAnimationFrame(() => setMonitorBarReady(true));
    } else {
      setAnimKey((k) => k + 1);
    }
  };

  const handleSelectMode = (mode: ChartDisplayMode) => {
    setChartMode(mode);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {}
    setAnimKey((k) => k + 1);
  };

  const handleReplay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (activeTab === 'monitor') {
      setMonitorBarReady(false);
      requestAnimationFrame(() => setMonitorBarReady(true));
    } else {
      setAnimKey((k) => k + 1);
    }
  };

  const activeTabDef = UNIFIED_TABS.find((t) => t.id === activeTab) || UNIFIED_TABS[0];

  const chartData = useMemo<ChartPoint[]>(() => {
    if (activeTab === 'layanan') {
      const counts = new Map<string, number>();
      services.forEach((s) => {
        if (String(s.date || '').slice(0, 7) !== currentYm) return;
        const lbl = getServiceBucketLabel(s.serviceType);
        counts.set(lbl, (counts.get(lbl) || 0) + 1);
      });
      return Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([lbl, value], idx) => ({
          key: lbl,
          label: lbl,
          fullLabel: lbl,
          value,
          gradientIdx: idx,
        }));
    }

    if (activeTab === 'pelanggaran') {
      const counts = new Map<string, number>();
      violations.forEach((v) => {
        if (String(v.date || '').slice(0, 7) !== currentYm) return;
        const cat = getRujukanCategoryLabel(v);
        counts.set(cat, (counts.get(cat) || 0) + 1);
      });
      return Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([cat, value], idx) => ({
          key: cat,
          label: getShortCategory(cat),
          fullLabel: cat,
          value,
          gradientIdx: (idx + 2) % VIVID_BAR_GRADIENTS.length,
        }));
    }

    if (activeTab === 'absensi') {
      let alpa = 0;
      let izin = 0;
      let sakit = 0;
      attendanceHistory.forEach((rec) => {
        if (!rec || rec.isDeleted === true) return;
        if (String(rec.date || '').slice(0, 7) !== currentYm || !Array.isArray(rec.records)) return;
        rec.records.forEach((r) => {
          const st = String(r?.status || '').toUpperCase();
          if (st === 'A' || st === 'ALPA') alpa += 1;
          else if (st === 'I' || st === 'IZIN') izin += 1;
          else if (st === 'S' || st === 'SAKIT') sakit += 1;
        });
      });
      if (alpa === 0 && izin === 0 && sakit === 0) return [];
      return [
        { key: 'alpa', label: 'Alpa', fullLabel: 'Alpa (Tanpa Keterangan)', value: alpa, gradientIdx: 3 },
        { key: 'izin', label: 'Izin', fullLabel: 'Izin', value: izin, gradientIdx: 2 },
        { key: 'sakit', label: 'Sakit', fullLabel: 'Sakit', value: sakit, gradientIdx: 0 },
      ];
    }

    if (activeTab === 'apresiasi') {
      const counts = new Map<string, number>();
      achievements.forEach((a) => {
        if (!a || a.isDeleted === true) return;
        if (String(a.date || '').slice(0, 7) !== currentYm) return;
        const cat = String(a.category || 'Prestasi').trim() || 'Prestasi';
        counts.set(cat, (counts.get(cat) || 0) + 1);
      });
      return Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([cat, value], idx) => ({
          key: cat,
          label: getShortCategory(cat),
          fullLabel: cat,
          value,
          gradientIdx: (idx + 4) % VIVID_BAR_GRADIENTS.length,
        }));
    }

    if (activeTab === 'tren') {
      const months: { ym: string; label: string }[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        months.push({ ym, label: SHORT_MONTHS[d.getMonth()] || ym });
      }
      const counts = new Map<string, number>();
      services.forEach((s) => {
        const ym = String(s.date || '').slice(0, 7);
        if (ym) counts.set(ym, (counts.get(ym) || 0) + 1);
      });
      violations.forEach((v) => {
        const ym = String(v.date || '').slice(0, 7);
        if (ym) counts.set(ym, (counts.get(ym) || 0) + 1);
      });
      return months.map((m, idx) => ({
        key: m.ym,
        label: m.label,
        fullLabel: `Bulan ${m.label}`,
        value: counts.get(m.ym) || 0,
        gradientIdx: idx % VIVID_BAR_GRADIENTS.length,
      }));
    }

    return [];
  }, [activeTab, services, violations, attendanceHistory, achievements, currentYm, now]);

  const isChartEmpty =
    activeTab !== 'monitor' &&
    (chartData.length === 0 || chartData.every((d) => d.value === 0));

  const footerLabel =
    activeTab === 'monitor'
      ? 'Sumber data kasus aktif'
      : activeTab === 'tren'
        ? 'Periode 6 bulan terakhir'
        : `Periode ${monthLabel}`;

  return (
    <motion.section
      ref={cardRef}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.42, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
      aria-label="Monitor dan Grafik"
      className="relative overflow-hidden rounded-[22px] p-4 text-white"
      style={{
        background:
          'radial-gradient(120% 80% at 95% 0%, rgba(56, 210, 255, 0.16) 0%, rgba(11, 18, 36, 0) 55%), radial-gradient(90% 70% at 100% 35%, rgba(168, 85, 247, 0.2) 0%, rgba(11, 18, 36, 0) 55%), linear-gradient(160deg, #0D162E 0%, #091021 55%, #0D1730 100%)',
        border: '1px solid rgba(255, 255, 255, 0.13)',
        boxShadow:
          '0 14px 36px rgba(10, 16, 34, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
      }}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 border border-white/18"
            style={{
              background: 'linear-gradient(135deg, rgba(125,180,255,0.42) 0%, rgba(99,60,255,0.34) 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.35)',
            }}
          >
            <Activity className="w-5 h-5 text-white" />
          </span>
          <div className="min-w-0">
            <h2
              className="text-[16.5px] font-extrabold text-white leading-tight tracking-[-0.015em]"
              style={{ fontFamily: '"Bricolage Grotesque", sans-serif', color: '#FFFFFF' }}
            >
              Monitor dan Grafik
            </h2>
            <p className="text-[11px] font-medium text-white/65 truncate mt-0.5">
              {activeTabDef.subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.88, rotate: -90 }}
            transition={{ type: 'spring', stiffness: 460, damping: 20 }}
            onClick={handleReplay}
            aria-label="Putar ulang animasi"
            title="Putar ulang animasi"
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/18 border border-white/15 text-white/90 flex items-center justify-center cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </motion.button>
          <span className="h-7 px-2.5 rounded-full bg-[#00C875]/16 border border-[#00C875]/35 text-[#6CF7BA] text-[10px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00E68A]" />
            <span>Terupdate</span>
          </span>
        </div>
      </div>

      {/* 6 scrollable pill tabs */}
      <div
        role="tablist"
        aria-label="Pilihan Monitor dan Grafik"
        className="mt-3.5 flex items-center gap-1.5 overflow-x-auto pb-0.5"
        style={{ scrollbarWidth: 'none' }}
      >
        {UNIFIED_TABS.map((tab) => {
          const IconComp = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => handleSelectTab(tab.id)}
              className={`shrink-0 h-8 px-2.5 rounded-[10px] border text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all ${
                selected
                  ? 'bg-[#FFC224] text-[#141418] border-[#FFC224] shadow-[0_2px_10px_rgba(255,194,36,0.35)]'
                  : 'bg-white/8 text-white/82 border-white/12 hover:bg-white/14'
              }`}
            >
              <IconComp className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Fixed-height body area so switching tabs never jumps the layout */}
      <div className="mt-3 h-[252px] flex flex-col justify-between">
        {activeTab === 'monitor' ? (
          <div className="h-full flex flex-col justify-between py-2">
            {/* Top summary row */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#FFC224]">
                  Total Kasus Aktif
                </span>
                <p
                  className="text-[30px] font-extrabold text-white leading-none mt-1 tabular-nums"
                  style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                >
                  {monitorStats.totalKasus === 0 ? '0' : animTotalKasus}
                </p>
                <p className="text-[11.5px] font-medium text-white/75 mt-1.5 tabular-nums">
                  {monitorStats.totalKasus === 0
                    ? 'Semua catatan kedisiplinan dan rujukan aman'
                    : `${animSelesai} selesai dari ${animTotalKasus} kasus`}
                </p>
              </div>

              <div className="flex flex-col items-end gap-2 shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-[#00C875]/18 border border-[#00C875]/40 text-[#75F8BF] font-mono text-[11px] font-extrabold tabular-nums whitespace-nowrap">
                  {animSelesaiPercent}% Tuntas
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateToTab('rujukan-piket')}
                  className="h-9 px-3 rounded-[10px] bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] text-[11.5px] font-extrabold whitespace-nowrap cursor-pointer active:scale-95 transition-transform"
                >
                  Monitor Siswa
                </button>
              </div>
            </div>

            {/* Proportional luminous progress bar */}
            <div className="space-y-3">
              <div className="h-3 w-full rounded-full bg-white/10 border border-white/12 overflow-hidden flex">
                <div
                  className="h-full transition-[width] duration-1000 ease-out"
                  style={{
                    width: monitorBarReady ? `${monitorStats.baruPct}%` : '0%',
                    background: 'linear-gradient(90deg, #FF7B54, #FF4D4F)',
                  }}
                />
                <div
                  className="h-full transition-[width] duration-1000 ease-out"
                  style={{
                    width: monitorBarReady ? `${monitorStats.prosesPct}%` : '0%',
                    background: 'linear-gradient(90deg, #FFD34E, #F59E0B)',
                  }}
                />
                <div
                  className="h-full transition-[width] duration-1000 ease-out"
                  style={{
                    width: monitorBarReady ? `${monitorStats.dilimpahkanPct}%` : '0%',
                    background: 'linear-gradient(90deg, #60A5FA, #3B82F6)',
                  }}
                />
                <div
                  className="h-full transition-[width] duration-1000 ease-out"
                  style={{
                    width: monitorBarReady ? `${monitorStats.selesaiPct}%` : '0%',
                    background: 'linear-gradient(90deg, #4EFFA9, #00C875)',
                  }}
                />
              </div>

              {/* Single-row clickable status strip (Baru, Proses, Dilimpahkan, Selesai) */}
              <div className="grid grid-cols-4 gap-1.5 tabular-nums">
                {[
                  { label: 'Baru', count: animBaru, dot: '#FF6B4A', text: '#FFB09E' },
                  { label: 'Proses', count: animProses, dot: '#FFC224', text: '#FFE28F' },
                  { label: 'Dilimpahkan', count: animDilimpahkan, dot: '#5B9DFF', text: '#A8CBFF' },
                  { label: 'Selesai', count: animSelesai, dot: '#00E082', text: '#7FF5C4' },
                ].map((stat) => (
                  <button
                    key={stat.label}
                    type="button"
                    onClick={() => onNavigateToTab('rujukan-piket')}
                    title={`${stat.label}: ${stat.count} kasus`}
                    className="py-2 px-1 rounded-[12px] bg-white/7 hover:bg-white/14 border border-white/10 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors min-w-0"
                  >
                    <span className="font-mono text-[15px] font-extrabold text-white leading-none">
                      {stat.count}
                    </span>
                    <span className="flex items-center justify-center gap-1 mt-0.5 max-w-full">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0 hidden sm:inline-block"
                        style={{ backgroundColor: stat.dot }}
                      />
                      <span
                        className="text-[8.5px] sm:text-[9.5px] font-bold leading-none whitespace-nowrap"
                        style={{ color: stat.text }}
                      >
                        {stat.label}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="h-full flex flex-col">
            {/* Switcher Garis / Batang */}
            <div className="flex justify-end mb-1.5 shrink-0">
              <div className="inline-flex items-center p-0.5 rounded-[10px] bg-white/10 border border-white/12">
                <button
                  type="button"
                  onClick={() => handleSelectMode('garis')}
                  className={`h-7 px-2.5 rounded-[8px] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-all ${
                    chartMode === 'garis'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-white/72 hover:text-white'
                  }`}
                >
                  <LineChart className="w-3.5 h-3.5" />
                  <span>Garis</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMode('batang')}
                  className={`h-7 px-2.5 rounded-[8px] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-all ${
                    chartMode === 'batang'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-white/72 hover:text-white'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Batang</span>
                </button>
              </div>
            </div>

            {/* Chart canvas */}
            <div className="flex-1 min-h-0">
              {isChartEmpty ? (
                <div
                  onClick={() => onNavigateToTab(activeTabDef.targetView)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onNavigateToTab(activeTabDef.targetView);
                    }
                  }}
                  className="h-full rounded-[14px] bg-white/6 border border-dashed border-white/18 flex flex-col items-center justify-center text-center px-4 cursor-pointer hover:bg-white/10 transition-colors"
                >
                  <p className="text-[12.5px] font-bold text-white">
                    Belum ada data {activeTabDef.label.toLowerCase()}
                  </p>
                  <p className="text-[11px] text-white/60 mt-1">
                    Ketuk untuk membuka halaman {activeTabDef.label}
                  </p>
                </div>
              ) : !isVisible ? (
                <div className="h-full" />
              ) : chartMode === 'garis' ? (
                <DarkCurvedLineChart
                  data={chartData}
                  animKey={animKey}
                  reducedMotion={reducedMotion}
                  onSelect={() => onNavigateToTab(activeTabDef.targetView)}
                />
              ) : (
                <DarkGradientBarChart
                  data={chartData}
                  animKey={animKey}
                  reducedMotion={reducedMotion}
                  onSelect={() => onNavigateToTab(activeTabDef.targetView)}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 text-white/65 font-medium truncate">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{footerLabel}</span>
        </span>
        <button
          type="button"
          onClick={() => onNavigateToTab(activeTabDef.targetView)}
          className="inline-flex items-center gap-0.5 text-[#5EE7FF] hover:text-white font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <span>Lihat Semua</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </motion.section>
  );
};

export default DashboardMonitorAnalyticsCard;
