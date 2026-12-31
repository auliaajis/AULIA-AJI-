import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Award,
  BarChart3,
  Calendar,
  CalendarCheck2,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  HeartHandshake,
  LineChart,
  Monitor,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  ClassAttendanceRecord,
  CounselingService,
  StudentAchievement,
  ViolationRecord,
} from '../types';
import {
  getRujukanCategoryLabel,
  getRujukanItemStatus,
  isCaseDelegatedToWali,
} from '../utils/rujukanHelper';

export type UnifiedCardTabId =
  | 'monitor'
  | 'layanan'
  | 'pelanggaran'
  | 'absensi'
  | 'apresiasi'
  | 'tren';

export type ChartDisplayMode = 'garis' | 'batang';

export type PeriodPresetId =
  | 'bulan-ini'
  | '3-bulan'
  | '6-bulan'
  | 'semester-ini'
  | 'tahun-ajaran'
  | 'custom';

interface SavedPeriodConfig {
  preset: PeriodPresetId;
  customStart: string;
  customEnd: string;
}

interface PeriodRange {
  preset: PeriodPresetId;
  startYmd: string;
  endYmd: string;
  label: string;
  shortLabel: string;
}

const TAB_STORAGE_KEY = 'eling_bk_unified_card_tab';
const MODE_STORAGE_KEY = 'eling_bk_unified_card_mode';
const PERIOD_STORAGE_KEY = 'eling_bk_unified_card_period';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const PERIOD_OPTIONS: { id: PeriodPresetId; label: string; desc: string }[] = [
  { id: 'bulan-ini', label: 'Bulan Ini', desc: 'Data bulan berjalan' },
  { id: '3-bulan', label: '3 Bulan Terakhir', desc: 'Termasuk 2 bulan sebelumnya' },
  { id: '6-bulan', label: '6 Bulan Terakhir', desc: 'Termasuk 5 bulan sebelumnya' },
  { id: 'semester-ini', label: 'Semester Ini', desc: 'Ganjil (Jul–Des) / Genap (Jan–Jun)' },
  { id: 'tahun-ajaran', label: 'Tahun Ajaran Ini', desc: 'Juli sampai Juni berikutnya' },
  { id: 'custom', label: 'Pilih Sendiri', desc: 'Dari tanggal sampai tanggal' },
];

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
  prefixSubtitle: string;
  icon: typeof Monitor;
}

const UNIFIED_TABS: TabDef[] = [
  {
    id: 'monitor',
    label: 'Monitor',
    targetView: 'rujukan-piket',
    prefixSubtitle: 'Ringkasan kasus',
    icon: Monitor,
  },
  {
    id: 'layanan',
    label: 'Layanan',
    targetView: 'layanan-bk',
    prefixSubtitle: 'Per jenis layanan',
    icon: HeartHandshake,
  },
  {
    id: 'pelanggaran',
    label: 'Pelanggaran',
    targetView: 'rujukan-piket',
    prefixSubtitle: 'Per kategori',
    icon: ShieldAlert,
  },
  {
    id: 'absensi',
    label: 'Absensi',
    targetView: 'absensi',
    prefixSubtitle: 'Rekap Alpa, Izin & Sakit',
    icon: CalendarCheck2,
  },
  {
    id: 'apresiasi',
    label: 'Apresiasi',
    targetView: 'apresiasi',
    prefixSubtitle: 'Per kategori apresiasi',
    icon: Award,
  },
  {
    id: 'tren',
    label: 'Tren',
    targetView: 'laporan-rekap',
    prefixSubtitle: 'Layanan & kasus',
    icon: TrendingUp,
  },
];

const toYmd = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatReadableYmd = (ymd: string, includeYear = false): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!match) return ymd;
  const year = Number(match[1]);
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  const day = Number(match[3]);
  return includeYear ? `${day} ${SHORT_MONTHS[monthIdx]} ${year}` : `${day} ${SHORT_MONTHS[monthIdx]}`;
};

const extractYmd = (raw: string | undefined): string => {
  const s = String(raw || '').trim();
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (iso) return iso[1];
  if (!s) return '';
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return toYmd(parsed);
  return '';
};

const isDateInRange = (rawDate: string | undefined, startYmd: string, endYmd: string): boolean => {
  const ymd = extractYmd(rawDate);
  if (!ymd) return false;
  return ymd >= startYmd && ymd <= endYmd;
};

const computePeriodRange = (cfg: SavedPeriodConfig, now: Date): PeriodRange => {
  const y = now.getFullYear();
  const m = now.getMonth();

  if (cfg.preset === '3-bulan') {
    const start = new Date(y, m - 2, 1);
    const end = new Date(y, m + 1, 0);
    return {
      preset: '3-bulan',
      startYmd: toYmd(start),
      endYmd: toYmd(end),
      label: '3 Bulan Terakhir',
      shortLabel: '3 Bulan Terakhir',
    };
  }

  if (cfg.preset === '6-bulan') {
    const start = new Date(y, m - 5, 1);
    const end = new Date(y, m + 1, 0);
    return {
      preset: '6-bulan',
      startYmd: toYmd(start),
      endYmd: toYmd(end),
      label: '6 Bulan Terakhir',
      shortLabel: '6 Bulan Terakhir',
    };
  }

  if (cfg.preset === 'semester-ini') {
    if (m >= 6) {
      return {
        preset: 'semester-ini',
        startYmd: `${y}-07-01`,
        endYmd: `${y}-12-31`,
        label: `Semester Ganjil ${y}`,
        shortLabel: 'Semester Ini',
      };
    }
    return {
      preset: 'semester-ini',
      startYmd: `${y}-01-01`,
      endYmd: `${y}-06-30`,
      label: `Semester Genap ${y}`,
      shortLabel: 'Semester Ini',
    };
  }

  if (cfg.preset === 'tahun-ajaran') {
    if (m >= 6) {
      return {
        preset: 'tahun-ajaran',
        startYmd: `${y}-07-01`,
        endYmd: `${y + 1}-06-30`,
        label: `TA ${y}/${y + 1}`,
        shortLabel: `TA ${y}/${y + 1}`,
      };
    }
    return {
      preset: 'tahun-ajaran',
      startYmd: `${y - 1}-07-01`,
      endYmd: `${y}-06-30`,
      label: `TA ${y - 1}/${y}`,
      shortLabel: `TA ${y - 1}/${y}`,
    };
  }

  if (cfg.preset === 'custom') {
    const fallbackStart = toYmd(new Date(y, m, 1));
    const fallbackEnd = toYmd(now);
    let s = /^\d{4}-\d{2}-\d{2}$/.test(cfg.customStart) ? cfg.customStart : fallbackStart;
    let e = /^\d{4}-\d{2}-\d{2}$/.test(cfg.customEnd) ? cfg.customEnd : fallbackEnd;
    if (s > e) {
      const tmp = s;
      s = e;
      e = tmp;
    }
    const sameYear = s.slice(0, 4) === e.slice(0, 4);
    const label = `${formatReadableYmd(s, !sameYear)} – ${formatReadableYmd(e, true)}`;
    return {
      preset: 'custom',
      startYmd: s,
      endYmd: e,
      label,
      shortLabel: label,
    };
  }

  // Default: Bulan Ini
  const start = new Date(y, m, 1);
  const end = new Date(y, m + 1, 0);
  const monthLabel = `${SHORT_MONTHS[m] || ''} ${y}`;
  return {
    preset: 'bulan-ini',
    startYmd: toYmd(start),
    endYmd: toYmd(end),
    label: `Bulan Ini (${monthLabel})`,
    shortLabel: monthLabel,
  };
};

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

const readSavedPeriod = (now: Date): SavedPeriodConfig => {
  const defaultStart = toYmd(new Date(now.getFullYear(), now.getMonth(), 1));
  const defaultEnd = toYmd(now);
  try {
    const raw = localStorage.getItem(PERIOD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const validPresets: PeriodPresetId[] = [
        'bulan-ini',
        '3-bulan',
        '6-bulan',
        'semester-ini',
        'tahun-ajaran',
        'custom',
      ];
      if (parsed && validPresets.includes(parsed.preset)) {
        return {
          preset: parsed.preset,
          customStart: /^\d{4}-\d{2}-\d{2}$/.test(parsed.customStart)
            ? parsed.customStart
            : defaultStart,
          customEnd: /^\d{4}-\d{2}-\d{2}$/.test(parsed.customEnd)
            ? parsed.customEnd
            : defaultEnd,
        };
      }
    }
  } catch {}
  return {
    preset: 'bulan-ini',
    customStart: defaultStart,
    customEnd: defaultEnd,
  };
};

const useCountUpValue = (target: number, durationMs = 850, triggerKey = 0): number => {
  const [val, setVal] = useState(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setVal(target);
      return;
    }

    let rafId = 0;
    const startTs = performance.now();
    const tick = (nowTs: number) => {
      const elapsed = nowTs - startTs;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(Math.round(target * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setVal(target);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs, triggerKey]);

  return val;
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

const buildMonthsBetween = (startYmd: string, endYmd: string): { ym: string; label: string; fullLabel: string }[] => {
  const sy = Number(startYmd.slice(0, 4));
  const sm = Number(startYmd.slice(5, 7)) - 1;
  const ey = Number(endYmd.slice(0, 4));
  const em = Number(endYmd.slice(5, 7)) - 1;
  const list: { ym: string; label: string; fullLabel: string }[] = [];
  const cur = new Date(sy, sm, 1);
  const limit = new Date(ey, em, 1);
  let guard = 0;
  while (cur <= limit && guard < 18) {
    const ym = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`;
    const mName = SHORT_MONTHS[cur.getMonth()] || ym;
    list.push({ ym, label: mName, fullLabel: `${mName} ${cur.getFullYear()}` });
    cur.setMonth(cur.getMonth() + 1);
    guard += 1;
  }
  return list;
};

interface ChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  value: number;
  gradientIdx: number;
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
  const isDense = count > 6;
  const totalWindowMs = 1150;
  const barDurationMs = 520;
  const staggerMs =
    count > 1 ? Math.min(140, Math.max(38, (totalWindowMs - barDurationMs) / (count - 1))) : 0;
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

    const tick = (nowTs: number) => {
      const elapsed = nowTs - startTs;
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
      <div
        className={`relative h-[168px] flex items-end justify-around ${
          isDense ? 'gap-1 px-0.5' : 'gap-2 sm:gap-3 px-1'
        } border-b border-white/12`}
      >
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
              className={`flex-1 ${isDense ? 'max-w-[34px]' : 'max-w-[66px]'} h-full flex flex-col items-center justify-end min-w-0`}
              title={`${item.fullLabel}: ${item.value}`}
            >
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

              <motion.span
                initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
                animate={started ? { opacity: 1, y: 0 } : { opacity: 0, y: 4 }}
                transition={{
                  duration: reducedMotion ? 0 : 0.3,
                  delay: reducedMotion ? 0 : (idx * staggerMs) / 1000,
                }}
                className={`${
                  isDense ? 'text-[10px]' : 'text-[12.5px]'
                } font-extrabold text-white tabular-nums leading-none mb-1.5 drop-shadow-xs`}
              >
                {displayValues[idx] ?? 0}
              </motion.span>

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
                  className={`w-full ${isDense ? 'max-w-[22px] rounded-t-[6px]' : 'max-w-[40px] rounded-t-[11px]'}`}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className={`flex items-start justify-around ${isDense ? 'gap-0.5 px-0.5' : 'gap-1.5 px-1'} pt-2`}>
        {data.map((item) => (
          <span
            key={`lbl-${item.key}`}
            title={item.fullLabel}
            className={`flex-1 ${
              isDense ? 'max-w-[34px] text-[8.5px]' : 'max-w-[66px] text-[10px]'
            } text-center font-semibold text-white/78 leading-tight truncate`}
          >
            {isDense ? item.label.slice(0, 3) : item.label}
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
  const padLeft = 22;
  const padRight = 22;
  const padTop = 36;
  const padBottom = 30;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;
  const baseY = padTop + innerH;

  const isDense = data.length > 6;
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

        <line
          x1={padLeft - 6}
          y1={padTop + innerH * 0.16}
          x2={width - padRight + 6}
          y2={padTop + innerH * 0.16}
          stroke="rgba(255,255,255,0.1)"
          strokeDasharray="3 4"
        />
        <line
          x1={padLeft - 6}
          y1={padTop + innerH * 0.56}
          x2={width - padRight + 6}
          y2={padTop + innerH * 0.56}
          stroke="rgba(255,255,255,0.1)"
          strokeDasharray="3 4"
        />
        <line
          x1={padLeft - 6}
          y1={baseY}
          x2={width - padRight + 6}
          y2={baseY}
          stroke="rgba(255,255,255,0.16)"
          strokeWidth={1}
        />

        <path d={areaPath} fill={`url(#${areaGradId})`} clipPath={`url(#${clipId})`} />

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
                r={isPeak ? 5.5 : isDense ? 3.5 : 4.5}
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
                y={pt.y - 10}
                textAnchor="middle"
                fontSize={isDense ? '9.5' : '11.5'}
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
                    y={Math.max(1, pt.y - 34)}
                    width={50}
                    height={14}
                    rx={7}
                    fill="#FFC224"
                  />
                  <text
                    x={Math.min(width - 29, Math.max(29, pt.x))}
                    y={Math.max(11, pt.y - 24)}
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
                fontSize={isDense ? '8.5' : '10'}
                fontWeight="600"
                fill="rgba(255,255,255,0.75)"
              >
                {isDense ? pt.label.slice(0, 3) : pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface DashboardMonitorAnalyticsCardProps {
  services: CounselingService[];
  violations: ViolationRecord[];
  attendanceHistory: ClassAttendanceRecord[];
  achievements: StudentAchievement[];
  now: Date;
  onNavigateToTab: (tab: string) => void;
}

export const DashboardMonitorAnalyticsCard: React.FC<DashboardMonitorAnalyticsCardProps> = ({
  services,
  violations,
  attendanceHistory,
  achievements,
  now,
  onNavigateToTab,
}) => {
  const [activeTab, setActiveTab] = useState<UnifiedCardTabId>(() => readSavedTab());
  const [chartMode, setChartMode] = useState<ChartDisplayMode>(() => readSavedMode());
  const [periodConfig, setPeriodConfig] = useState<SavedPeriodConfig>(() => readSavedPeriod(now));
  const [showPeriodSheet, setShowPeriodSheet] = useState(false);
  const [draftCustomStart, setDraftCustomStart] = useState(periodConfig.customStart);
  const [draftCustomEnd, setDraftCustomEnd] = useState(periodConfig.customEnd);
  const [showCustomForm, setShowCustomForm] = useState(periodConfig.preset === 'custom');

  const [animKey, setAnimKey] = useState<number>(0);
  const [monitorAnimKey, setMonitorAnimKey] = useState<number>(0);
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [monitorBarReady, setMonitorBarReady] = useState<boolean>(false);
  const cardRef = useRef<HTMLElement | null>(null);
  const hasPlayedRef = useRef<boolean>(false);
  const reducedMotion = usePrefersReducedMotion();

  const periodRange = useMemo(
    () => computePeriodRange(periodConfig, now),
    [periodConfig, now]
  );

  // Close sheet on Escape
  useEffect(() => {
    if (!showPeriodSheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPeriodSheet(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showPeriodSheet]);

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
          setMonitorAnimKey((k) => k + 1);
        }
      },
      { threshold: 0.15 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const persistPeriod = (next: SavedPeriodConfig) => {
    setPeriodConfig(next);
    try {
      localStorage.setItem(PERIOD_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    setMonitorBarReady(false);
    requestAnimationFrame(() => {
      setMonitorBarReady(true);
      setMonitorAnimKey((k) => k + 1);
      setAnimKey((k) => k + 1);
    });
  };

  const handleOpenPeriodSheet = () => {
    setDraftCustomStart(periodConfig.customStart || periodRange.startYmd);
    setDraftCustomEnd(periodConfig.customEnd || periodRange.endYmd);
    setShowCustomForm(periodConfig.preset === 'custom');
    setShowPeriodSheet(true);
  };

  const handleChoosePreset = (preset: PeriodPresetId) => {
    if (preset === 'custom') {
      setShowCustomForm(true);
      return;
    }
    const next: SavedPeriodConfig = {
      ...periodConfig,
      preset,
    };
    persistPeriod(next);
    setShowPeriodSheet(false);
  };

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftCustomStart || !draftCustomEnd) return;
    let start = draftCustomStart;
    let end = draftCustomEnd;
    if (start > end) {
      const tmp = start;
      start = end;
      end = tmp;
    }
    persistPeriod({
      preset: 'custom',
      customStart: start,
      customEnd: end,
    });
    setShowPeriodSheet(false);
  };

  const handleSelectTab = (tabId: UnifiedCardTabId) => {
    setActiveTab(tabId);
    try {
      localStorage.setItem(TAB_STORAGE_KEY, tabId);
    } catch {}
    setIsVisible(true);
    if (tabId === 'monitor') {
      setMonitorBarReady(false);
      requestAnimationFrame(() => {
        setMonitorBarReady(true);
        setMonitorAnimKey((k) => k + 1);
      });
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
      requestAnimationFrame(() => {
        setMonitorBarReady(true);
        setMonitorAnimKey((k) => k + 1);
      });
    } else {
      setAnimKey((k) => k + 1);
    }
  };

  const activeTabDef = UNIFIED_TABS.find((t) => t.id === activeTab) || UNIFIED_TABS[0];

  // Monitor stats filtered STRICTLY by active periodRange
  // Exact invariant: Total Kasus === Baru + Proses + Dilimpahkan + Selesai
  const monitorStats = useMemo(() => {
    let baru = 0;
    let proses = 0;
    let dilimpahkan = 0;
    let selesai = 0;

    violations.forEach((v) => {
      if (!isDateInRange(v.date, periodRange.startYmd, periodRange.endYmd)) return;
      if (!v.archivedFromRujukan && isCaseDelegatedToWali(v)) {
        dilimpahkan += 1;
        return;
      }
      const st = getRujukanItemStatus(v);
      if (st === 'Selesai') {
        selesai += 1;
      } else if (st === 'Sudah Ditindaklanjuti') {
        proses += 1;
      } else {
        baru += 1;
      }
    });

    // Include delegated CounselingService records in Monitor counts
    services.forEach((s) => {
      if (!s || s.isDeleted) return;
      if (!s.delegation && s.status !== 'Dilimpahkan') return;
      if (!isDateInRange(s.date, periodRange.startYmd, periodRange.endYmd)) return;
      const dStatus = s.delegation?.status;
      if (dStatus === 'ditindaklanjuti') {
        selesai += 1;
      } else if (dStatus === 'dikembalikan_bk') {
        proses += 1;
      } else {
        dilimpahkan += 1;
      }
    });

    const totalKasus = baru + proses + dilimpahkan + selesai;
    const selesaiPercent = totalKasus > 0 ? Math.round((selesai / totalKasus) * 100) : 0;
    const baruPct = totalKasus > 0 ? (baru / totalKasus) * 100 : 0;
    const prosesPct = totalKasus > 0 ? (proses / totalKasus) * 100 : 0;
    const dilimpahkanPct = totalKasus > 0 ? (dilimpahkan / totalKasus) * 100 : 0;
    const selesaiPct = totalKasus > 0 ? (selesai / totalKasus) * 100 : 0;

    return {
      totalKasus,
      baru,
      proses,
      dilimpahkan,
      selesai,
      selesaiPercent,
      baruPct,
      prosesPct,
      dilimpahkanPct,
      selesaiPct,
    };
  }, [violations, services, periodRange.startYmd, periodRange.endYmd]);

  const animTotalKasus = useCountUpValue(monitorStats.totalKasus, 820, monitorAnimKey);
  const animBaru = useCountUpValue(monitorStats.baru, 820, monitorAnimKey);
  const animProses = useCountUpValue(monitorStats.proses, 820, monitorAnimKey);
  const animDilimpahkan = useCountUpValue(monitorStats.dilimpahkan, 820, monitorAnimKey);
  const animSelesai = useCountUpValue(monitorStats.selesai, 820, monitorAnimKey);
  const animSelesaiPercent = useCountUpValue(monitorStats.selesaiPercent, 900, monitorAnimKey);

  // Chart data filtered STRICTLY by active periodRange
  const chartData = useMemo<ChartPoint[]>(() => {
    const { startYmd, endYmd } = periodRange;

    if (activeTab === 'layanan') {
      const counts = new Map<string, number>();
      services.forEach((s) => {
        if (!isDateInRange(s.date, startYmd, endYmd)) return;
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
        if (!isDateInRange(v.date, startYmd, endYmd)) return;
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
        if (!rec || rec.isDeleted === true || !Array.isArray(rec.records)) return;
        if (!isDateInRange(rec.date, startYmd, endYmd)) return;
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
        if (!isDateInRange(a.date, startYmd, endYmd)) return;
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
      const startDt = new Date(`${startYmd}T00:00:00`);
      const endDt = new Date(`${endYmd}T00:00:00`);
      const spanDays = Math.max(
        1,
        Math.round((endDt.getTime() - startDt.getTime()) / 86400000) + 1
      );

      // Single month or short range <= 35 days -> split into 4 weekly buckets
      if (spanDays <= 35) {
        const bucketSize = Math.max(1, Math.ceil(spanDays / 4));
        const buckets: { key: string; label: string; fullLabel: string; from: string; to: string; value: number }[] = [];
        for (let i = 0; i < 4; i++) {
          const bs = new Date(startDt.getTime() + i * bucketSize * 86400000);
          if (bs > endDt) break;
          const beRaw = new Date(bs.getTime() + (bucketSize - 1) * 86400000);
          const be = beRaw > endDt ? endDt : beRaw;
          const from = toYmd(bs);
          const to = toYmd(be);
          buckets.push({
            key: `wk-${i + 1}`,
            label: `Mgg ${i + 1}`,
            fullLabel: `${formatReadableYmd(from)} – ${formatReadableYmd(to)}`,
            from,
            to,
            value: 0,
          });
        }

        const addToBucket = (rawDate: string | undefined) => {
          const ymd = extractYmd(rawDate);
          if (!ymd || ymd < startYmd || ymd > endYmd) return;
          const b = buckets.find((x) => ymd >= x.from && ymd <= x.to);
          if (b) b.value += 1;
        };

        services.forEach((s) => addToBucket(s.date));
        violations.forEach((v) => addToBucket(v.date));

        return buckets.map((b, idx) => ({
          key: b.key,
          label: b.label,
          fullLabel: b.fullLabel,
          value: b.value,
          gradientIdx: idx % VIVID_BAR_GRADIENTS.length,
        }));
      }

      // Multi-month range -> group per month
      const months = buildMonthsBetween(startYmd, endYmd);
      const counts = new Map<string, number>();
      services.forEach((s) => {
        if (!isDateInRange(s.date, startYmd, endYmd)) return;
        const ym = extractYmd(s.date).slice(0, 7);
        if (ym) counts.set(ym, (counts.get(ym) || 0) + 1);
      });
      violations.forEach((v) => {
        if (!isDateInRange(v.date, startYmd, endYmd)) return;
        const ym = extractYmd(v.date).slice(0, 7);
        if (ym) counts.set(ym, (counts.get(ym) || 0) + 1);
      });
      return months.map((mo, idx) => ({
        key: mo.ym,
        label: mo.label,
        fullLabel: `Bulan ${mo.fullLabel}`,
        value: counts.get(mo.ym) || 0,
        gradientIdx: idx % VIVID_BAR_GRADIENTS.length,
      }));
    }

    return [];
  }, [activeTab, services, violations, attendanceHistory, achievements, periodRange]);

  const isChartEmpty =
    activeTab !== 'monitor' &&
    (chartData.length === 0 || chartData.every((d) => d.value === 0));

  const dynamicSubtitle = `${activeTabDef.prefixSubtitle} · ${periodRange.shortLabel}`;

  return (
    <>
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
                background:
                  'linear-gradient(135deg, rgba(125,180,255,0.42) 0%, rgba(99,60,255,0.34) 100%)',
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
              <p className="text-[11px] font-medium text-white/68 truncate mt-0.5">
                {dynamicSubtitle}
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
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#FFC224]">
                    Total Kasus
                  </span>
                  <p
                    className="text-[30px] font-extrabold text-white leading-none mt-1 tabular-nums"
                    style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                  >
                    {monitorStats.totalKasus === 0 ? '0' : animTotalKasus}
                  </p>
                  <p className="text-[11.5px] font-medium text-white/75 mt-1.5 tabular-nums">
                    {monitorStats.totalKasus === 0
                      ? 'Belum ada data kasus pada periode ini'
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

              <div className="space-y-3">
                <div className="h-3 w-full rounded-full bg-white/10 border border-white/12 overflow-hidden flex">
                  <div
                    className="h-full transition-[width] duration-700 ease-out"
                    style={{
                      width: monitorBarReady ? `${monitorStats.baruPct}%` : '0%',
                      background: 'linear-gradient(90deg, #FF7B54, #FF4D4F)',
                    }}
                  />
                  <div
                    className="h-full transition-[width] duration-700 ease-out"
                    style={{
                      width: monitorBarReady ? `${monitorStats.prosesPct}%` : '0%',
                      background: 'linear-gradient(90deg, #FFD34E, #F59E0B)',
                    }}
                  />
                  <div
                    className="h-full transition-[width] duration-700 ease-out"
                    style={{
                      width: monitorBarReady ? `${monitorStats.dilimpahkanPct}%` : '0%',
                      background: 'linear-gradient(90deg, #60A5FA, #3B82F6)',
                    }}
                  />
                  <div
                    className="h-full transition-[width] duration-700 ease-out"
                    style={{
                      width: monitorBarReady ? `${monitorStats.selesaiPct}%` : '0%',
                      background: 'linear-gradient(90deg, #4EFFA9, #00C875)',
                    }}
                  />
                </div>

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

              <div className="flex-1 min-h-0">
                {isChartEmpty ? (
                  <div
                    onClick={handleOpenPeriodSheet}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenPeriodSheet();
                      }
                    }}
                    className="h-full rounded-[14px] bg-white/6 border border-dashed border-white/20 flex flex-col items-center justify-center text-center px-4 cursor-pointer hover:bg-white/10 transition-colors"
                  >
                    <Calendar className="w-6 h-6 text-[#5EE7FF]/80 mb-2" />
                    <p className="text-[12.5px] font-bold text-white">
                      Belum ada data pada periode ini
                    </p>
                    <p className="text-[11px] text-white/62 mt-1">
                      Ketuk untuk memilih rentang periode lain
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

        {/* Footer with clickable Periode picker */}
        <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
          <button
            type="button"
            onClick={handleOpenPeriodSheet}
            aria-label="Pilih periode grafik dan monitor"
            aria-haspopup="dialog"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/9 hover:bg-white/16 border border-white/14 text-white/90 font-semibold min-w-0 max-w-[68%] cursor-pointer transition-colors"
          >
            <Clock className="w-3.5 h-3.5 text-[#FFC224] shrink-0" />
            <span className="truncate">Periode: {periodRange.label}</span>
            <ChevronDown className="w-3.5 h-3.5 text-white/70 shrink-0" />
          </button>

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

      {/* Period Picker Modal Sheet */}
      <AnimatePresence>
        {showPeriodSheet && (
          <motion.div
            key="period-sheet-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={() => setShowPeriodSheet(false)}
            className="fixed inset-0 z-[85] bg-[#0B1224]/45 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-4"
          >
            <motion.div
              key="period-sheet-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Pilih Periode Monitor dan Grafik"
              data-glass="true"
              initial={{ y: 36, opacity: 0.92 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 36, opacity: 0.92 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[420px] max-h-[88dvh] flex flex-col bg-white rounded-t-[24px] md:rounded-[22px] border border-[#141418]/10 shadow-[0_18px_48px_rgba(11,18,36,0.28)] overflow-hidden"
            >
              <div className="px-4 py-3.5 bg-[#FAF9F5] border-b border-[#141418]/10 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-8 h-8 rounded-[10px] bg-[#0D162E] text-[#FFC224] flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h3
                      className="text-[14.5px] font-extrabold text-[#141418] leading-tight"
                      style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                    >
                      Pilih Periode
                    </h3>
                    <p className="text-[11px] font-medium text-[#52525B] truncate">
                      Berlaku untuk Monitor dan semua grafik
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPeriodSheet(false)}
                  aria-label="Tutup pilihan periode"
                  className="w-8 h-8 rounded-full bg-white hover:bg-[#ECEAE2] border border-[#141418]/12 text-[#141418] flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4 stroke-[2.2]" />
                </button>
              </div>

              <div className="p-3 overflow-y-auto space-y-1.5">
                {PERIOD_OPTIONS.map((opt) => {
                  const isActive =
                    opt.id === 'custom'
                      ? showCustomForm || periodConfig.preset === 'custom'
                      : periodConfig.preset === opt.id && !showCustomForm;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleChoosePreset(opt.id)}
                      className={`w-full px-3.5 py-2.5 rounded-[14px] border flex items-center justify-between gap-3 text-left cursor-pointer transition-all ${
                        isActive
                          ? 'bg-[#FFF7DD] border-[#FFC224] text-[#141418] shadow-[0_2px_10px_rgba(255,194,36,0.2)]'
                          : 'bg-white border-[#141418]/10 hover:bg-[#FAF9F5] text-[#141418]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-extrabold leading-snug">{opt.label}</p>
                        <p className="text-[11px] font-medium text-[#52525B] leading-snug">
                          {opt.desc}
                        </p>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                          isActive
                            ? 'bg-[#FFC224] border-[#141418]/15 text-[#141418]'
                            : 'bg-[#F4F4F5] border-[#141418]/12 text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    </button>
                  );
                })}

                {showCustomForm && (
                  <form
                    onSubmit={handleApplyCustom}
                    className="mt-2 p-3 rounded-[14px] bg-[#FAF9F5] border border-[#141418]/12 space-y-2.5"
                  >
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-bold text-[#52525B]">Dari Tanggal</span>
                        <input
                          type="date"
                          value={draftCustomStart}
                          onChange={(e) => setDraftCustomStart(e.target.value)}
                          required
                          className="w-full px-2.5 h-9 rounded-[10px] border border-[#141418]/16 bg-white text-[12px] font-semibold text-[#141418]"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] font-bold text-[#52525B]">Sampai Tanggal</span>
                        <input
                          type="date"
                          value={draftCustomEnd}
                          onChange={(e) => setDraftCustomEnd(e.target.value)}
                          required
                          className="w-full px-2.5 h-9 rounded-[10px] border border-[#141418]/16 bg-white text-[12px] font-semibold text-[#141418]"
                        />
                      </label>
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setShowCustomForm(false)}
                        className="h-9 px-3 rounded-[10px] bg-white border border-[#141418]/14 text-[12px] font-bold text-[#52525B] cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        className="h-9 px-4 rounded-[10px] bg-[#FFC224] hover:bg-[#f5b718] border border-[#141418]/12 text-[12px] font-extrabold text-[#141418] cursor-pointer"
                      >
                        Terapkan
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default DashboardMonitorAnalyticsCard;
