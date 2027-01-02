import React, { useMemo, useState, useEffect } from 'react';
import { ViolationRecord, Counselor, ActiveRoleMode, Student, CaseAiAdvice } from '../types';
import {
  Search,
  Copy,
  Check,
  ShieldCheck,
  Inbox,
  CheckCheck,
  CheckCircle2,
  Archive,
  ChevronLeft,
  ChevronRight,
  X,
  User,
  Eye,
  HeartHandshake,
} from 'lucide-react';
import { isRealNonDummyViolation } from '../utils/purgeDummyData';
import { isAttendanceViolation } from './CatatPelanggaranForm';
import RujukanCard from './RujukanCard';
import CaseAiAdvisorCard, { DelegationActionPayload } from './CaseAiAdvisorCard';
import WaliFeedbackPanel from './WaliFeedbackPanel';
import {
  formatCompactRujukanDate,
  getPiketLinkUrl,
  getRujukanCategoryLabel,
  getRujukanItemStatus,
  getRujukanReporterName,
  getRujukanSpecificBehaviors,
  getViolationSortMs,
  isCaseDelegatedToWali,
  isCaseReturnedByWali,
  isDataLamaViolation,
  isRujukanBaruPiket,
  sortRujukanList,
} from '../utils/rujukanHelper';
import { isCurrentUserWaliKelasFor } from '../utils/waliKelasHelper';
import { showToast } from '../utils/toast';

interface RujukanPiketViewProps {
  violations: ViolationRecord[];
  students?: Student[];
  activeSchoolId?: string;
  activeCounselor?: Counselor;
  activeRole?: ActiveRoleMode;
  showAllSchoolStudents?: boolean;
  onToggleShowAllSchoolStudents?: (showAll: boolean) => void;
  totalSchoolStudentsCount?: number;
  assignedOnlyStudentsCount?: number;
  initialSearch?: string;
  onTindakLanjuti: (violation: ViolationRecord) => void;
  onQuickComplete?: (violation: ViolationRecord) => Promise<void> | void;
  onBulkCompletePending?: (items: ViolationRecord[]) => Promise<void> | void;
  onNavigateToProfile?: (studentIdOrName: string) => void;
  onOpenArsip?: () => void;
  onBulkMarkAlpaDone?: (items: ViolationRecord[]) => Promise<void> | void;
  onArchiveAllDataLama?: (items: ViolationRecord[]) => Promise<void> | void;
  onSaveCaseAiAdvice?: (violationId: string, advice: CaseAiAdvice) => void;
  onDelegationAction?: (payload: DelegationActionPayload) => void;
  onOpenPengaturanKelas?: () => void;
}

type MonitorFilterTab = 'Semua' | 'Perlu Tindak' | 'Baru' | 'Proses' | 'Dilimpahkan' | 'Selesai' | 'Data Lama' | 'Limpahan Saya';
type TableStatusLabel = 'Baru' | 'Sudah Ditindaklanjuti' | 'Selesai' | 'Data Lama';

interface StudentReferralGroup {
  key: string;
  studentId: string;
  studentNisn: string;
  studentName: string;
  studentClass: string;
  items: ViolationRecord[];
  latestItem: ViolationRecord;
  categoryLabel: string;
  problemSummary: string;
  count: number;
  baruCount: number;
  isAllDataLama: boolean;
  isAllArchived: boolean;
  statusLabel: TableStatusLabel;
  latestDateText: string;
  latestMs: number;
  delegatedWaliName?: string;
  isReturnedByWali?: boolean;
  waliFeedbackCount?: number;
}

function getStatusBadgeClasses(status: TableStatusLabel): string {
  switch (status) {
    case 'Baru':
      return 'bg-[#FFE5E0] text-[#B42318] border-[#141418]';
    case 'Sudah Ditindaklanjuti':
      return 'bg-[#FFF3CC] text-[#7A5300] border-[#141418]';
    case 'Data Lama':
      return 'bg-[#ECEAE2] text-[#3F3F46] border-[#141418]';
    case 'Selesai':
    default:
      return 'bg-[#E7FBF0] text-[#05603A] border-[#141418]';
  }
}

function getStatusDisplayLabel(status: TableStatusLabel): string {
  return status === 'Sudah Ditindaklanjuti' ? 'Proses' : status;
}

function buildStudentGroupsFromList(
  list: ViolationRecord[],
  studentNisnLookup: { byId: Map<string, string>; byName: Map<string, string> },
  forceDataLama = false
): StudentReferralGroup[] {
  const map = new Map<string, ViolationRecord[]>();

  list.forEach((v) => {
    const rawNisn =
      String((v as any).nisn || v.nis || '').trim() ||
      studentNisnLookup.byId.get(String(v.studentId || '')) ||
      studentNisnLookup.byName.get(String(v.studentName || '').trim().toLowerCase()) ||
      '';
    const cleanNisn = rawNisn === '-' ? '' : rawNisn;
    const sId = String(v.studentId || '').trim();
    const sName = String(v.studentName || 'Siswa').trim().toLowerCase();
    const sClass = String(v.studentClass || '').trim().toLowerCase();

    const key = cleanNisn
      ? `nisn:${cleanNisn}`
      : sId && sId !== 'manual'
      ? `id:${sId}`
      : `nc:${sName}__${sClass}`;

    const existing = map.get(key);
    if (existing) {
      existing.push(v);
    } else {
      map.set(key, [v]);
    }
  });

  const groups: StudentReferralGroup[] = [];

  map.forEach((rawItems, key) => {
    const items = rawItems.slice().sort((a, b) => getViolationSortMs(b) - getViolationSortMs(a));
    const latest = items[0];
    const baruCount = items.filter((it) => getRujukanItemStatus(it) === 'Baru').length;
    const ditindakCount = items.filter(
      (it) => getRujukanItemStatus(it) === 'Sudah Ditindaklanjuti'
    ).length;
    const isAllDataLama = items.every((it) => isDataLamaViolation(it));
    const isAllArchived = items.every((it) => Boolean(it.archivedFromRujukan));

    let statusLabel: TableStatusLabel = 'Selesai';
    if (forceDataLama) {
      statusLabel = 'Data Lama';
    } else if (baruCount > 0) {
      statusLabel = 'Baru';
    } else if (ditindakCount > 0) {
      statusLabel = 'Sudah Ditindaklanjuti';
    } else if (isAllDataLama && items.every((it) => getRujukanItemStatus(it) !== 'Selesai')) {
      statusLabel = 'Data Lama';
    } else {
      statusLabel = 'Selesai';
    }

    const studentNisn =
      String((latest as any).nisn || latest.nis || '').trim() ||
      studentNisnLookup.byId.get(String(latest.studentId || '')) ||
      studentNisnLookup.byName.get(String(latest.studentName || '').trim().toLowerCase()) ||
      '';

    const categoryLabel = getRujukanCategoryLabel(latest);
    const latestBehaviors = getRujukanSpecificBehaviors(latest);
    const problemSummary = latestBehaviors[0] || categoryLabel;

    const activeDelegatedItem = items.find((it) => isCaseDelegatedToWali(it));
    const returnedItem = items.find((it) => isCaseReturnedByWali(it));
    const waliFeedbackCount = items.reduce((sum, it) => {
      const historyCount = Array.isArray(it.delegationHistory)
        ? it.delegationHistory.filter(
            (h) => h && h.action === 'laporan_wali' && String(h.note || '').trim().length > 0
          ).length
        : 0;
      const hasNote =
        historyCount === 0 && Boolean(it.delegation?.reportNote && String(it.delegation.reportNote).trim());
      return sum + historyCount + (hasNote ? 1 : 0);
    }, 0);

    groups.push({
      key,
      studentId: latest.studentId || '',
      studentNisn: studentNisn === '-' ? '' : studentNisn,
      studentName: latest.studentName || 'Siswa',
      studentClass: latest.studentClass || '-',
      items,
      latestItem: latest,
      categoryLabel,
      problemSummary,
      count: items.length,
      baruCount,
      isAllDataLama,
      isAllArchived,
      statusLabel,
      latestDateText: formatCompactRujukanDate(latest.date),
      latestMs: getViolationSortMs(latest),
      delegatedWaliName: activeDelegatedItem?.delegation?.waliName,
      isReturnedByWali: Boolean(returnedItem && !activeDelegatedItem),
      waliFeedbackCount,
    });
  });

  return groups.sort((a, b) => {
    const aHasBaru = a.baruCount > 0 ? 0 : 1;
    const bHasBaru = b.baruCount > 0 ? 0 : 1;
    if (aHasBaru !== bHasBaru) return aHasBaru - bHasBaru;
    return b.latestMs - a.latestMs;
  });
}

export default function RujukanPiketView({
  violations = [],
  students = [],
  activeSchoolId,
  activeCounselor,
  initialSearch = '',
  onTindakLanjuti,
  onQuickComplete,
  onBulkCompletePending,
  onNavigateToProfile,
  onOpenArsip,
  onBulkMarkAlpaDone,
  onArchiveAllDataLama,
  onSaveCaseAiAdvice,
  onDelegationAction,
  onOpenPengaturanKelas,
}: RujukanPiketViewProps) {
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState<MonitorFilterTab>('Semua');
  const [onlyPiketSource, setOnlyPiketSource] = useState(false);
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(50);
  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'alpa' | 'archive' | 'pending' | null>(null);
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);

  // Map student lookup for exact NISN verification
  const studentNisnLookup = useMemo(() => {
    const byId = new Map<string, string>();
    const byName = new Map<string, string>();
    (students || []).forEach((s) => {
      const nisn = String(s.nisn || s.nis || '').trim();
      if (!nisn || nisn === '-') return;
      if (s.id) byId.set(s.id, nisn);
      if (s.name) byName.set(s.name.trim().toLowerCase(), nisn);
    });
    return { byId, byName };
  }, [students]);

  const realViolations = useMemo(
    () => (violations || []).filter((v) => v && v.isDeleted !== true && isRealNonDummyViolation(v)),
    [violations]
  );

  // Rujukan aktif (belum diarsipkan dari halaman Rujukan)
  const activeReferrals = useMemo(
    () => realViolations.filter((v) => !v.archivedFromRujukan),
    [realViolations]
  );

  // Semua Data Lama (termasuk Absensi Harian / input BK lama, tetap tampil di tab Data Lama)
  const dataLamaList = useMemo(
    () => realViolations.filter((v) => isDataLamaViolation(v)),
    [realViolations]
  );

  const piketOnlyCount = useMemo(
    () => activeReferrals.filter((v) => isRujukanBaruPiket(v)).length,
    [activeReferrals]
  );

  const unfinishedAlpaLamaItems = useMemo(
    () =>
      realViolations.filter(
        (v) =>
          isDataLamaViolation(v) &&
          isAttendanceViolation(v) &&
          getRujukanItemStatus(v) !== 'Selesai'
      ),
    [realViolations]
  );

  const unarchivedDataLamaItems = useMemo(
    () => realViolations.filter((v) => isDataLamaViolation(v) && !v.archivedFromRujukan),
    [realViolations]
  );

  const baseActiveList = useMemo(() => {
    const src = onlyPiketSource
      ? activeReferrals.filter((v) => isRujukanBaruPiket(v))
      : activeReferrals;
    return sortRujukanList(src);
  }, [activeReferrals, onlyPiketSource]);

  const sortedDataLamaList = useMemo(() => sortRujukanList(dataLamaList), [dataLamaList]);

  // Group per student first so filter counts (Semua / Baru / Proses / Selesai) match Beranda black card
  const allActiveStudentGroups = useMemo(
    () => buildStudentGroupsFromList(baseActiveList, studentNisnLookup, false),
    [baseActiveList, studentNisnLookup]
  );

  const allDataLamaStudentGroups = useMemo(
    () => buildStudentGroupsFromList(sortedDataLamaList, studentNisnLookup, true),
    [sortedDataLamaList, studentNisnLookup]
  );

  const myDelegatedGroups = useMemo(
    () =>
      allActiveStudentGroups.filter((g) =>
        g.items.some(
          (it) =>
            isCaseDelegatedToWali(it) &&
            isCurrentUserWaliKelasFor(it, activeCounselor, activeSchoolId)
        )
      ),
    [allActiveStudentGroups, activeCounselor, activeSchoolId]
  );

  const allDelegatedGroups = useMemo(
    () =>
      allActiveStudentGroups.filter((g) =>
        g.items.some((it) => isCaseDelegatedToWali(it))
      ),
    [allActiveStudentGroups]
  );

  const studentCounts = useMemo(() => {
    let baru = 0;
    let proses = 0;
    let selesai = 0;
    allActiveStudentGroups.forEach((g) => {
      if (g.statusLabel === 'Baru') baru++;
      else if (g.statusLabel === 'Sudah Ditindaklanjuti') proses++;
      else selesai++;
    });
    return {
      Semua: allActiveStudentGroups.length,
      'Perlu Tindak': baru + proses,
      Baru: baru,
      Proses: proses,
      Dilimpahkan: allDelegatedGroups.length,
      Selesai: selesai,
      'Data Lama': allDataLamaStudentGroups.length,
      'Limpahan Saya': myDelegatedGroups.length,
    };
  }, [allActiveStudentGroups, allDataLamaStudentGroups, allDelegatedGroups.length, myDelegatedGroups.length]);

  // Filter student groups by status tab (per student) & search query
  const studentGroups = useMemo<StudentReferralGroup[]>(() => {
    const q = searchTerm.trim().toLowerCase();
    const baseGroups =
      statusFilter === 'Data Lama'
        ? allDataLamaStudentGroups
        : statusFilter === 'Limpahan Saya'
        ? myDelegatedGroups
        : statusFilter === 'Dilimpahkan'
        ? allDelegatedGroups
        : allActiveStudentGroups.filter((g) => {
            if (statusFilter === 'Semua') return true;
            if (statusFilter === 'Perlu Tindak') {
              return g.statusLabel === 'Baru' || g.statusLabel === 'Sudah Ditindaklanjuti';
            }
            if (statusFilter === 'Baru') return g.statusLabel === 'Baru';
            if (statusFilter === 'Proses') return g.statusLabel === 'Sudah Ditindaklanjuti';
            if (statusFilter === 'Selesai') return g.statusLabel === 'Selesai';
            return true;
          });

    if (!q) return baseGroups;

    return baseGroups.filter((g) => {
      if (
        g.studentName.toLowerCase().includes(q) ||
        g.studentClass.toLowerCase().includes(q) ||
        g.studentNisn.toLowerCase().includes(q) ||
        g.categoryLabel.toLowerCase().includes(q) ||
        g.problemSummary.toLowerCase().includes(q)
      ) {
        return true;
      }
      return g.items.some((v) => {
        const cat = getRujukanCategoryLabel(v).toLowerCase();
        const rawCat = String(v.category || '').toLowerCase();
        const chips = getRujukanSpecificBehaviors(v).join(' ').toLowerCase();
        const reporter = getRujukanReporterName(v).toLowerCase();
        const loc = String(v.location || '').toLowerCase();
        return (
          cat.includes(q) ||
          rawCat.includes(q) ||
          chips.includes(q) ||
          reporter.includes(q) ||
          loc.includes(q)
        );
      });
    });
  }, [allActiveStudentGroups, allDataLamaStudentGroups, myDelegatedGroups, allDelegatedGroups, statusFilter, searchTerm]);

  useEffect(() => {
    setPageNumber(1);
  }, [searchTerm, statusFilter, onlyPiketSource, pageSize]);

  const totalGroups = studentGroups.length;
  const totalPages = Math.max(1, Math.ceil(totalGroups / pageSize));
  const safePage = Math.min(pageNumber, totalPages);
  const startIndex = totalGroups === 0 ? 0 : (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalGroups);
  const paginatedGroups = useMemo(
    () => studentGroups.slice(startIndex, endIndex),
    [studentGroups, startIndex, endIndex]
  );

  const selectedGroup = useMemo(
    () => (selectedGroupKey ? studentGroups.find((g) => g.key === selectedGroupKey) || null : null),
    [selectedGroupKey, studentGroups]
  );

  const handleCopyLinkPiket = async () => {
    const url = getPiketLinkUrl(activeSchoolId);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      showToast('Link Catatan Kedisiplinan berhasil disalin ke clipboard!', 'success');
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      const el = document.createElement('textarea');
      el.value = url;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedLink(true);
      showToast('Link Catatan Kedisiplinan berhasil disalin!', 'success');
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const pendingVisibleItems = useMemo(() => {
    if (statusFilter !== 'Perlu Tindak' && statusFilter !== 'Baru' && statusFilter !== 'Proses') {
      return [];
    }
    const items: ViolationRecord[] = [];
    studentGroups.forEach((g) => {
      g.items.forEach((it) => {
        if (getRujukanItemStatus(it) !== 'Selesai') {
          items.push(it);
        }
      });
    });
    return items;
  }, [studentGroups, statusFilter]);

  const handleConfirmBulk = async () => {
    if (!confirmAction) return;
    setIsBulkProcessing(true);
    try {
      if (confirmAction === 'alpa' && onBulkMarkAlpaDone) {
        await onBulkMarkAlpaDone(unfinishedAlpaLamaItems);
      } else if (confirmAction === 'archive' && onArchiveAllDataLama) {
        await onArchiveAllDataLama(unarchivedDataLamaItems);
      } else if (confirmAction === 'pending' && onBulkCompletePending) {
        await onBulkCompletePending(pendingVisibleItems);
      }
      setConfirmAction(null);
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleOpenProfileByNisn = (group: StudentReferralGroup) => {
    if (!onNavigateToProfile) return;
    onNavigateToProfile(group.studentNisn || group.studentId || group.studentName);
  };

  const filterTabs: { id: MonitorFilterTab; label: string; dotColor: string }[] = [
    ...(myDelegatedGroups.length > 0
      ? [{ id: 'Limpahan Saya' as const, label: 'Limpahan Saya', dotColor: 'bg-[#2D6BFF]' }]
      : []),
    { id: 'Semua', label: 'Semua', dotColor: 'bg-[#141418]' },
    { id: 'Perlu Tindak', label: 'Perlu Tindak', dotColor: 'bg-[#FF5C35]' },
    { id: 'Baru', label: 'Baru', dotColor: 'bg-[#FF5C35]' },
    { id: 'Proses', label: 'Proses', dotColor: 'bg-[#FFC224]' },
    { id: 'Dilimpahkan', label: 'Dilimpahkan', dotColor: 'bg-[#2D6BFF]' },
    { id: 'Selesai', label: 'Selesai', dotColor: 'bg-[#00C875]' },
    { id: 'Data Lama', label: 'Data Lama', dotColor: 'bg-[#71717A]' },
  ];

  return (
    <div className="space-y-3 pb-10">
      {/* Header Card — Neo-Swiss 412px */}
      <div className="neo-card p-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <span className="inline-block font-mono text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-[7px] bg-[#141418] text-white">
              Monitor Penanganan
            </span>
            <h2 className="font-display text-[17px] font-extrabold text-[#141418] leading-tight mt-1">
              Rujukan &amp; Layanan BK
            </h2>
            <p className="text-[11px] font-semibold text-[#52525B] mt-0.5">
              Status unik per siswa • {totalGroups} tampil
            </p>
          </div>
          <div className="w-10 h-10 rounded-[12px] bg-[#FF5C35] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
            <HeartHandshake className="w-5 h-5 text-white" />
          </div>
        </div>

        {/* Mini Per-Student Status Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => setStatusFilter((prev) => (prev === 'Baru' ? 'Semua' : 'Baru'))}
            className={`p-2 rounded-[11px] border-[1.6px] border-[#141418] text-left cursor-pointer transition-all ${
              statusFilter === 'Baru'
                ? 'bg-[#FF5C35] text-white shadow-[2px_2px_0px_#141418]'
                : 'bg-[#FFE5E0] text-[#B42318]'
            }`}
          >
            <div className="font-mono text-[9px] font-bold uppercase">Baru</div>
            <div className="font-display text-[17px] font-extrabold leading-tight tabular-nums">
              {studentCounts.Baru}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter((prev) => (prev === 'Proses' ? 'Semua' : 'Proses'))}
            className={`p-2 rounded-[11px] border-[1.6px] border-[#141418] text-left cursor-pointer transition-all ${
              statusFilter === 'Proses'
                ? 'bg-[#FFC224] text-[#141418] shadow-[2px_2px_0px_#141418]'
                : 'bg-[#FFF3CC] text-[#7A5300]'
            }`}
          >
            <div className="font-mono text-[9px] font-bold uppercase">Proses</div>
            <div className="font-display text-[17px] font-extrabold leading-tight tabular-nums">
              {studentCounts.Proses}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter((prev) => (prev === 'Dilimpahkan' ? 'Semua' : 'Dilimpahkan'))}
            className={`p-2 rounded-[11px] border-[1.6px] border-[#141418] text-left cursor-pointer transition-all ${
              statusFilter === 'Dilimpahkan'
                ? 'bg-[#2D6BFF] text-white shadow-[2px_2px_0px_#141418]'
                : 'bg-[#E8F0FF] text-[#143B9E]'
            }`}
          >
            <div className="font-mono text-[9px] font-bold uppercase">Dilimpahkan</div>
            <div className="font-display text-[17px] font-extrabold leading-tight tabular-nums">
              {studentCounts.Dilimpahkan}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter((prev) => (prev === 'Selesai' ? 'Semua' : 'Selesai'))}
            className={`p-2 rounded-[11px] border-[1.6px] border-[#141418] text-left cursor-pointer transition-all ${
              statusFilter === 'Selesai'
                ? 'bg-[#00C875] text-[#141418] shadow-[2px_2px_0px_#141418]'
                : 'bg-[#E7FBF0] text-[#05603A]'
            }`}
          >
            <div className="font-mono text-[9px] font-bold uppercase">Selesai</div>
            <div className="font-display text-[17px] font-extrabold leading-tight tabular-nums">
              {studentCounts.Selesai}
            </div>
          </button>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyLinkPiket}
            className="neo-btn-sm flex-1 px-3 py-2 bg-[#00C875] text-[#141418] text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'Tersalin' : 'Salin Link'}</span>
          </button>
          {onOpenArsip && (
            <button
              type="button"
              onClick={onOpenArsip}
              className="neo-btn-sm flex-1 px-3 py-2 bg-[#FAF9F5] text-[#141418] text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Arsip Pembinaan</span>
            </button>
          )}
        </div>
      </div>

      {/* Controls Toolbar: Search + Per-Student Filter Chips + Bulk Actions */}
      <div className="neo-card p-3 space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-[#141418] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari siswa / NISN / kelas / masalah..."
            className="neo-input w-full pl-9 pr-9 py-2 text-[12.5px] font-semibold"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-[7px] bg-[#ECEAE2] text-[#141418] cursor-pointer"
              title="Hapus pencarian"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Chips — Per Siswa */}
        <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1.5 rounded-[10px] border-[1.6px] border-[#141418] text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#FFC224] text-[#141418] shadow-[2px_2px_0px_#141418]'
                    : 'bg-[#FAF9F5] text-[#3F3F46] hover:bg-[#ECEAE2]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full border border-[#141418] ${tab.dotColor}`} />
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0 rounded-full font-mono text-[9.5px] font-bold tabular-nums border border-[#141418] ${
                    active ? 'bg-[#141418] text-white' : 'bg-white text-[#141418]'
                  }`}
                >
                  {studentCounts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Secondary toggles & bulk actions */}
        {((statusFilter !== 'Data Lama' &&
          piketOnlyCount > 0 &&
          piketOnlyCount < activeReferrals.length) ||
          (pendingVisibleItems.length > 0 && onBulkCompletePending) ||
          (unfinishedAlpaLamaItems.length > 0 && onBulkMarkAlpaDone) ||
          (unarchivedDataLamaItems.length > 0 && onArchiveAllDataLama)) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#141418]/10">
            {pendingVisibleItems.length > 0 && onBulkCompletePending && (
              <button
                type="button"
                disabled={isBulkProcessing}
                onClick={() => setConfirmAction('pending')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] bg-[#E7FBF0] hover:bg-[#CCF5DE] text-[#05603A] border-[1.5px] border-[#141418] text-[10.5px] font-extrabold cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>Selesaikan Tampil ({pendingVisibleItems.length})</span>
              </button>
            )}

            {statusFilter !== 'Data Lama' &&
              piketOnlyCount > 0 &&
              piketOnlyCount < activeReferrals.length && (
                <button
                  type="button"
                  onClick={() => setOnlyPiketSource((prev) => !prev)}
                  className={`px-2.5 py-1 rounded-[9px] text-[10.5px] font-extrabold border-[1.5px] border-[#141418] transition-colors cursor-pointer whitespace-nowrap ${
                    onlyPiketSource ? 'bg-[#2D6BFF] text-white' : 'bg-white text-[#141418]'
                  }`}
                >
                  {onlyPiketSource ? `Piket (${piketOnlyCount}) ✓` : `Piket (${piketOnlyCount})`}
                </button>
              )}

            {unfinishedAlpaLamaItems.length > 0 && onBulkMarkAlpaDone && (
              <button
                type="button"
                disabled={isBulkProcessing}
                onClick={() => setConfirmAction('alpa')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] bg-[#E7FBF0] text-[#05603A] border-[1.5px] border-[#141418] text-[10.5px] font-extrabold cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <CheckCheck className="w-3 h-3 shrink-0" />
                <span>Tandai Alpa Lama ({unfinishedAlpaLamaItems.length})</span>
              </button>
            )}

            {unarchivedDataLamaItems.length > 0 && onArchiveAllDataLama && (
              <button
                type="button"
                disabled={isBulkProcessing}
                onClick={() => setConfirmAction('archive')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] bg-[#FFF3CC] text-[#7A5300] border-[1.5px] border-[#141418] text-[10.5px] font-extrabold cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Archive className="w-3 h-3 shrink-0" />
                <span>Arsipkan Data Lama ({unarchivedDataLamaItems.length})</span>
              </button>
            )}
          </div>
        )}

        {confirmAction && (
          <div className="rounded-[12px] bg-[#FFF8E6] border-[1.6px] border-[#141418] p-3 space-y-2">
            <p className="text-[11.5px] font-semibold text-[#141418] leading-snug">
              {confirmAction === 'alpa'
                ? `Tandai ${unfinishedAlpaLamaItems.length} catatan Alpa / Absensi lama sebagai Selesai dibina? Data tetap tersimpan aman di riwayat.`
                : confirmAction === 'pending'
                ? `Tandai ${pendingVisibleItems.length} kasus tindak lanjut yang sedang tampil sebagai Selesai? Semua riwayat tetap tersimpan aman.`
                : `Arsipkan ${unarchivedDataLamaItems.length} data lama agar halaman Rujukan bersih? Semua data tetap aman & bisa dilihat kapan saja di tab Data Lama atau Arsip Pembinaan.`}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isBulkProcessing}
                onClick={() => setConfirmAction(null)}
                className="neo-btn-sm flex-1 px-3 py-1.5 bg-white text-[#141418] text-[11px] font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isBulkProcessing}
                onClick={handleConfirmBulk}
                className="neo-btn-sm flex-1 px-3 py-1.5 bg-[#141418] text-white text-[11px] font-extrabold disabled:opacity-60"
              >
                {isBulkProcessing ? 'Menyimpan...' : 'Ya, Terapkan'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Compact Data Table: 1 baris = 1 siswa */}
      {totalGroups > 0 ? (
        <div className="neo-card overflow-hidden">
          <div className="overflow-x-auto max-h-[62vh] relative custom-scrollbar">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead className="sticky top-0 z-10 bg-[#141418] text-white">
                <tr>
                  <th className="px-2 py-2.5 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap w-9 text-center">
                    No
                  </th>
                  <th className="px-2.5 py-2.5 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap min-w-[140px]">
                    Nama Siswa
                  </th>
                  <th className="px-2 py-2.5 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap w-14 text-center">
                    Kelas
                  </th>
                  <th className="px-2.5 py-2.5 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap">
                    Status
                  </th>
                  <th className="px-2.5 py-2.5 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap min-w-[150px]">
                    Masalah / Kategori
                  </th>
                  <th className="px-2 py-2.5 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap w-12 text-center">
                    Jml
                  </th>
                  <th className="px-2 py-2.5 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap">
                    Tgl
                  </th>
                  <th className="px-2.5 py-2.5 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginatedGroups.map((group, idx) => (
                  <tr
                    key={group.key}
                    onClick={() => setSelectedGroupKey(group.key)}
                    className="cursor-pointer transition-colors"
                  >
                    <td className="px-2 py-2 text-center text-[#52525B] font-mono text-[11px] font-bold tabular-nums whitespace-nowrap">
                      {startIndex + idx + 1}
                    </td>
                    <td className="px-2.5 py-2 font-bold text-[#141418] whitespace-nowrap">
                      {group.studentName}
                    </td>
                    <td className="px-2 py-2 text-center font-mono text-[11px] font-bold text-[#141418] whitespace-nowrap">
                      {group.studentClass}
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-0.5">
                        {group.delegatedWaliName ? (
                          <>
                            <span className="inline-block px-2 py-0.5 rounded-full border-[1.4px] border-[#141418] bg-[#E8F0FF] text-[#143B9E] font-mono text-[9.5px] font-bold uppercase leading-tight whitespace-nowrap">
                              Dilimpahkan
                            </span>
                            <span className="text-[9.5px] font-bold text-[#143B9E] max-w-[130px] truncate">
                              {group.delegatedWaliName}
                            </span>
                            {(group.waliFeedbackCount || 0) > 0 && (
                              <span className="inline-block px-1.5 py-[1px] rounded-md bg-[#E7FBF0] text-[#05603A] border border-[#05603A]/40 font-mono text-[8.5px] font-bold leading-tight whitespace-nowrap">
                                {group.waliFeedbackCount} catatan wali
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full border-[1.4px] font-mono text-[9.5px] font-bold uppercase leading-tight whitespace-nowrap ${getStatusBadgeClasses(
                                group.statusLabel
                              )}`}
                            >
                              {getStatusDisplayLabel(group.statusLabel)}
                            </span>
                            {group.isReturnedByWali && (
                              <span className="text-[9.5px] font-extrabold text-[#B42318] whitespace-nowrap">
                                Dikembalikan wali kelas
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                    <td
                      className="px-2.5 py-2 text-[#3F3F46] max-w-[190px] truncate whitespace-nowrap"
                      title={`${group.categoryLabel} — ${group.problemSummary}`}
                    >
                      {group.problemSummary}
                    </td>
                    <td className="px-2 py-2 text-center font-mono text-[11px] font-bold text-[#141418] tabular-nums whitespace-nowrap">
                      {group.count}x
                    </td>
                    <td className="px-2 py-2 text-[#52525B] font-mono text-[10.5px] tabular-nums whitespace-nowrap">
                      {group.latestDateText}
                    </td>
                    <td
                      className="px-2.5 py-2 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setSelectedGroupKey(group.key)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[8px] bg-[#FAF9F5] text-[#141418] border-[1.4px] border-[#141418] text-[10.5px] font-extrabold cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Lihat</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onTindakLanjuti(group.latestItem)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[8px] bg-[#141418] text-white border-[1.4px] border-[#141418] text-[10.5px] font-extrabold cursor-pointer whitespace-nowrap"
                        >
                          <HeartHandshake className="w-3 h-3" />
                          <span>Tindak</span>
                        </button>
                        {group.statusLabel !== 'Selesai' && onQuickComplete && (
                          <button
                            type="button"
                            onClick={() => onQuickComplete(group.latestItem)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-[8px] bg-[#E7FBF0] hover:bg-[#CCF5DE] text-[#05603A] border-[1.4px] border-[#141418] text-[10.5px] font-extrabold cursor-pointer whitespace-nowrap"
                            title="Tandai selesai dalam 1 ketukan"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Selesai</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-3 py-2.5 border-t-[1.8px] border-[#141418] bg-[#FAF9F5] flex flex-col gap-2 text-[11.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] font-bold text-[#3F3F46] tabular-nums whitespace-nowrap">
                {startIndex + 1}-{endIndex} dari {totalGroups} siswa
              </span>
              <label className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-[#3F3F46] whitespace-nowrap">
                <span>Hal:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value) as 25 | 50 | 100)}
                  className="bg-white border-[1.5px] border-[#141418] rounded-[8px] px-2 py-0.5 text-[11px] font-bold text-[#141418] min-h-[28px]"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                className="neo-btn-sm px-2.5 py-1 bg-white text-[#141418] text-[11px] font-extrabold inline-flex items-center gap-1 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Sebelumnya</span>
              </button>
              <span className="font-mono text-[11px] font-bold text-[#141418] tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}
                className="neo-btn-sm px-2.5 py-1 bg-white text-[#141418] text-[11px] font-extrabold inline-flex items-center gap-1 disabled:opacity-40"
              >
                <span>Berikutnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="neo-card p-6 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-[13px] bg-[#ECEAE2] border-[1.8px] border-[#141418] text-[#141418] flex items-center justify-center mx-auto">
            <Inbox className="w-5 h-5" />
          </div>
          <h3 className="font-display text-[15px] font-extrabold text-[#141418]">
            Tidak ada siswa pada filter ini
          </h3>
          <p className="text-[12px] text-[#52525B] leading-relaxed">
            {searchTerm
              ? `Tidak ditemukan rujukan dengan kata kunci "${searchTerm}".`
              : statusFilter === 'Data Lama'
              ? 'Belum ada data pelanggaran lama yang tersimpan.'
              : `Belum ada siswa berstatus "${statusFilter}". Bagikan Link Catatan Kedisiplinan atau pilih filter lain.`}
          </p>
          {(searchTerm || statusFilter !== 'Semua' || onlyPiketSource) && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('Semua');
                setOnlyPiketSource(false);
              }}
              className="neo-btn-sm px-4 py-2 bg-[#FFC224] text-[#141418] text-[11.5px] font-extrabold"
            >
              Tampilkan Semua Siswa
            </button>
          )}
        </div>
      )}

      {/* Detail Popup Modal (Dibuka saat klik baris / tombol Lihat) */}
      {selectedGroup && (
        <div
          className="fixed inset-0 z-50 bg-[#141418]/65 backdrop-blur-[2px] flex items-center justify-center p-3"
          onClick={() => setSelectedGroupKey(null)}
        >
          <div
            className="bg-white rounded-[20px] max-w-[420px] sm:max-w-[540px] w-full max-h-[88dvh] flex flex-col overflow-hidden border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-[#FAF9F5] border-b-[1.8px] border-[#141418] flex items-start justify-between gap-2.5 shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  <span className="px-2 py-0.5 rounded-[7px] bg-[#141418] text-white font-mono text-[9.5px] font-bold uppercase">
                    Kelas {selectedGroup.studentClass}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full border-[1.4px] font-mono text-[9.5px] font-bold uppercase whitespace-nowrap ${getStatusBadgeClasses(
                      selectedGroup.statusLabel
                    )}`}
                  >
                    {getStatusDisplayLabel(selectedGroup.statusLabel)}
                  </span>
                </div>
                <h3 className="font-display text-[16px] font-extrabold text-[#141418] leading-snug">
                  {selectedGroup.studentName}
                </h3>
                <p className="font-mono text-[10px] font-bold text-[#52525B] mt-0.5">
                  NISN: {selectedGroup.studentNisn || '-'} • {selectedGroup.count} catatan
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedGroupKey(null)}
                className="w-8 h-8 rounded-[10px] bg-white border-[1.6px] border-[#141418] flex items-center justify-center text-[#141418] shrink-0 cursor-pointer"
                aria-label="Tutup detail"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 overflow-y-auto space-y-2.5 flex-1 bg-[#FAF9F5]">
              {selectedGroup.items.map((v) => {
                const matchedStudent =
                  (students || []).find(
                    (s) =>
                      (v.studentId && s.id === v.studentId) ||
                      (v.studentName &&
                        s.name &&
                        s.name.trim().toLowerCase() === v.studentName.trim().toLowerCase())
                  ) || null;
                return (
                  <RujukanCard
                    key={v.id}
                    violation={v}
                    onTindakLanjuti={(item) => {
                      setSelectedGroupKey(null);
                      onTindakLanjuti(item);
                    }}
                    onQuickComplete={
                      onQuickComplete
                        ? (item) => {
                            onQuickComplete(item);
                          }
                        : undefined
                    }
                    onOpenProfile={
                      onNavigateToProfile
                        ? () => {
                            handleOpenProfileByNisn(selectedGroup);
                            setSelectedGroupKey(null);
                          }
                        : undefined
                    }
                    footerSlot={
                      <div className="space-y-2.5">
                        <WaliFeedbackPanel
                          violation={v}
                          onDelegationAction={onDelegationAction}
                        />
                        {onSaveCaseAiAdvice && (
                          <CaseAiAdvisorCard
                            violation={v}
                            allViolations={realViolations}
                            student={matchedStudent}
                            schoolId={activeSchoolId}
                            activeCounselor={activeCounselor}
                            onSaveAdvice={onSaveCaseAiAdvice}
                            onDelegationAction={onDelegationAction}
                            onOpenPengaturanKelas={onOpenPengaturanKelas}
                            compact
                          />
                        )}
                      </div>
                    }
                  />
                );
              })}
            </div>

            {onNavigateToProfile && (
              <div className="p-3 bg-white border-t-[1.8px] border-[#141418] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    handleOpenProfileByNisn(selectedGroup);
                    setSelectedGroupKey(null);
                  }}
                  className="neo-btn-sm w-full py-2 bg-[#2D6BFF] text-white text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Buka Profil Siswa</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Catatan Regulasi */}
      <div className="bg-[#ECEAE2] border-[1.6px] border-[#141418] rounded-[14px] px-3 py-2.5 flex items-start gap-2 text-[11px] font-medium text-[#3F3F46]">
        <ShieldCheck className="w-4 h-4 text-[#141418] shrink-0 mt-0.5" />
        <p className="leading-snug">
          Sesuai Permendikbudristek 46/2023, BK tidak memberikan sanksi. BK melakukan pembinaan, konseling, dan restitusi atas rujukan Catatan Kedisiplinan / Kesiswaan.
        </p>
      </div>
    </div>
  );
}
