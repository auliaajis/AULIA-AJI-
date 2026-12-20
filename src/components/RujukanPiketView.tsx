import React, { useMemo, useState, useEffect } from 'react';
import { ViolationRecord, Counselor, ActiveRoleMode, Student } from '../types';
import {
  Search,
  Copy,
  Check,
  ShieldCheck,
  Inbox,
  CheckCheck,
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
import {
  formatCompactRujukanDate,
  getPiketLinkUrl,
  getRujukanCategoryLabel,
  getRujukanItemStatus,
  getRujukanReporterName,
  getRujukanSpecificBehaviors,
  getViolationSortMs,
  isDataLamaViolation,
  isRujukanBaruPiket,
  RujukanStatusTab,
  sortRujukanList,
} from '../utils/rujukanHelper';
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
  onNavigateToProfile?: (studentIdOrName: string) => void;
  onOpenArsip?: () => void;
  onBulkMarkAlpaDone?: (items: ViolationRecord[]) => Promise<void> | void;
  onArchiveAllDataLama?: (items: ViolationRecord[]) => Promise<void> | void;
}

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
}

function getStatusBadgeClasses(status: TableStatusLabel): string {
  switch (status) {
    case 'Baru':
      return 'bg-rose-100 text-rose-800 border-rose-200';
    case 'Sudah Ditindaklanjuti':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Data Lama':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'Selesai':
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export default function RujukanPiketView({
  violations = [],
  students = [],
  activeSchoolId,
  initialSearch = '',
  onTindakLanjuti,
  onNavigateToProfile,
  onOpenArsip,
  onBulkMarkAlpaDone,
  onArchiveAllDataLama,
}: RujukanPiketViewProps) {
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState<RujukanStatusTab>('Semua');
  const [onlyPiketSource, setOnlyPiketSource] = useState(false);
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(50);
  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'alpa' | 'archive' | null>(null);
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

  const counts = useMemo(() => {
    let baru = 0;
    let ditindak = 0;
    let selesai = 0;
    baseActiveList.forEach((v) => {
      const st = getRujukanItemStatus(v);
      if (st === 'Baru') baru++;
      else if (st === 'Sudah Ditindaklanjuti') ditindak++;
      else selesai++;
    });
    return {
      Semua: baseActiveList.length,
      Baru: baru,
      'Sudah Ditindaklanjuti': ditindak,
      Selesai: selesai,
      'Data Lama': sortedDataLamaList.length,
    };
  }, [baseActiveList, sortedDataLamaList]);

  const filteredList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const sourceList =
      statusFilter === 'Data Lama'
        ? sortedDataLamaList
        : baseActiveList.filter((v) =>
            statusFilter === 'Semua' ? true : getRujukanItemStatus(v) === statusFilter
          );

    if (!q) return sourceList;

    return sourceList.filter((v) => {
      const name = String(v.studentName || '').toLowerCase();
      const cls = String(v.studentClass || '').toLowerCase();
      const resolvedNisn = (
        String((v as any).nisn || v.nis || '').trim() ||
        studentNisnLookup.byId.get(String(v.studentId || '')) ||
        studentNisnLookup.byName.get(String(v.studentName || '').trim().toLowerCase()) ||
        ''
      ).toLowerCase();
      const cat = getRujukanCategoryLabel(v).toLowerCase();
      const rawCat = String(v.category || '').toLowerCase();
      const chips = getRujukanSpecificBehaviors(v).join(' ').toLowerCase();
      const reporter = getRujukanReporterName(v).toLowerCase();
      const loc = String(v.location || '').toLowerCase();
      return (
        name.includes(q) ||
        cls.includes(q) ||
        resolvedNisn.includes(q) ||
        cat.includes(q) ||
        rawCat.includes(q) ||
        chips.includes(q) ||
        reporter.includes(q) ||
        loc.includes(q)
      );
    });
  }, [baseActiveList, sortedDataLamaList, statusFilter, searchTerm, studentNisnLookup]);

  // 1 baris = 1 siswa
  const studentGroups = useMemo<StudentReferralGroup[]>(() => {
    const map = new Map<string, ViolationRecord[]>();

    filteredList.forEach((v) => {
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
      if (statusFilter === 'Data Lama') {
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
      });
    });

    return groups.sort((a, b) => {
      const aHasBaru = a.baruCount > 0 ? 0 : 1;
      const bHasBaru = b.baruCount > 0 ? 0 : 1;
      if (aHasBaru !== bHasBaru) return aHasBaru - bHasBaru;
      return b.latestMs - a.latestMs;
    });
  }, [filteredList, studentNisnLookup, statusFilter]);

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

  const handleConfirmBulk = async () => {
    if (!confirmAction) return;
    setIsBulkProcessing(true);
    try {
      if (confirmAction === 'alpa' && onBulkMarkAlpaDone) {
        await onBulkMarkAlpaDone(unfinishedAlpaLamaItems);
      } else if (confirmAction === 'archive' && onArchiveAllDataLama) {
        await onArchiveAllDataLama(unarchivedDataLamaItems);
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

  return (
    <div className="max-w-7xl mx-auto space-y-3 pb-10">
      {/* Compact Header Banner */}
      <div className="bg-white rounded-2xl border border-[#bcc9c6]/45 px-4 py-3 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h2 className="text-base sm:text-lg font-black text-[#0b1c30] tracking-tight truncate">
            Rujukan &amp; Layanan BK
          </h2>
          <span className="text-[10px] font-black uppercase tracking-wider text-[#00685f] bg-[#e6f4f1] px-2 py-0.5 rounded-lg border border-[#00685f]/20 whitespace-nowrap">
            {totalGroups} Siswa
          </span>
          {counts.Baru > 0 && (
            <span className="text-[11px] font-black bg-rose-100 text-rose-800 border border-rose-200 px-2 py-0.5 rounded-full whitespace-nowrap">
              {counts.Baru} Baru
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={handleCopyLinkPiket}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#e6f4f1] hover:bg-[#00685f] text-[#00685f] hover:text-white border border-[#00685f]/25 text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'Tersalin' : 'Salin Link'}</span>
          </button>
          {onOpenArsip && (
            <button
              type="button"
              onClick={onOpenArsip}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-gray-50 text-[#0b1c30] border border-[#bcc9c6]/60 text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
            >
              <span>Arsip Pembinaan</span>
            </button>
          )}
        </div>
      </div>

      {/* Single-Row Controls Toolbar (Search + Tabs + Bulk Actions) */}
      <div className="bg-white rounded-2xl border border-[#bcc9c6]/45 p-2.5 shadow-2xs space-y-2">
        <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5">
          {/* Search */}
          <div className="relative shrink-0 w-48 sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#00685f] absolute left-2.5 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari siswa / NISN / kelas..."
              className="w-full bg-[#f8faf9] border border-[#bcc9c6]/60 focus:border-[#00685f] focus:bg-white rounded-xl pl-8 pr-7 py-1.5 text-xs font-semibold text-[#0b1c30] focus:outline-none transition-colors"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-1.5 top-1.5 p-0.5 rounded-md text-gray-500 hover:bg-gray-200 cursor-pointer"
                title="Hapus pencarian"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filter Tabs */}
          <div className="flex flex-nowrap items-center gap-1 bg-gray-100 p-1 rounded-xl border border-[#bcc9c6]/30 shrink-0">
            {(
              ['Semua', 'Baru', 'Sudah Ditindaklanjuti', 'Selesai', 'Data Lama'] as RujukanStatusTab[]
            ).map((tab) => {
              const active = statusFilter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                    active
                      ? 'bg-[#00685f] text-white shadow-2xs'
                      : 'text-[#3d4947] hover:text-[#0b1c30] hover:bg-gray-200/60'
                  }`}
                >
                  <span>{tab}</span>
                  <span
                    className={`px-1.5 py-0 rounded-full text-[10px] font-black tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-white text-[#3d4947]'
                    }`}
                  >
                    {counts[tab]}
                  </span>
                </button>
              );
            })}
          </div>

          {statusFilter !== 'Data Lama' &&
            piketOnlyCount > 0 &&
            piketOnlyCount < activeReferrals.length && (
              <button
                type="button"
                onClick={() => setOnlyPiketSource((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  onlyPiketSource
                    ? 'bg-[#e6f4f1] text-[#00685f] border-[#00685f]/30'
                    : 'bg-white text-[#3d4947] border-gray-200 hover:bg-gray-50'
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
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-extrabold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Tandai Semua Alpa Lama Sudah Dibina ({unfinishedAlpaLamaItems.length})</span>
            </button>
          )}

          {unarchivedDataLamaItems.length > 0 && onArchiveAllDataLama && (
            <button
              type="button"
              disabled={isBulkProcessing}
              onClick={() => setConfirmAction('archive')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-extrabold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Archive className="w-3.5 h-3.5 shrink-0" />
              <span>Arsipkan Semua Data Lama ({unarchivedDataLamaItems.length})</span>
            </button>
          )}
        </div>

        {confirmAction && (
          <div className="rounded-xl bg-[#f8faf9] border border-[#00685f]/30 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#0b1c30]">
              {confirmAction === 'alpa'
                ? `Tandai ${unfinishedAlpaLamaItems.length} catatan Alpa / Absensi lama sebagai Selesai dibina? Data tetap tersimpan aman di riwayat.`
                : `Arsipkan ${unarchivedDataLamaItems.length} data lama agar halaman Rujukan bersih? Semua data tetap aman & bisa dilihat kapan saja di tab Data Lama atau Arsip Pembinaan.`}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isBulkProcessing}
                onClick={() => setConfirmAction(null)}
                className="px-3 py-1 rounded-lg bg-white hover:bg-gray-100 text-[#3d4947] border border-gray-300 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isBulkProcessing}
                onClick={handleConfirmBulk}
                className="px-3 py-1 rounded-lg bg-[#00685f] hover:bg-[#005049] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {isBulkProcessing ? 'Menyimpan...' : 'Ya, Terapkan'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Compact Data Table: 1 baris = 1 siswa */}
      {totalGroups > 0 ? (
        <div className="bg-white rounded-2xl border border-[#bcc9c6]/50 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto max-h-[68vh] relative">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead className="sticky top-0 z-10 bg-[#eef3f2] border-b border-[#bcc9c6]/60 text-[#0b1c30]">
                <tr>
                  <th className="px-2.5 py-2 font-black text-[11px] uppercase tracking-wider whitespace-nowrap w-10 text-center">
                    No
                  </th>
                  <th className="px-2.5 py-2 font-black text-[11px] uppercase tracking-wider whitespace-nowrap min-w-[165px]">
                    Nama Siswa
                  </th>
                  <th className="px-2.5 py-2 font-black text-[11px] uppercase tracking-wider whitespace-nowrap w-16 text-center">
                    Kelas
                  </th>
                  <th className="px-2.5 py-2 font-black text-[11px] uppercase tracking-wider whitespace-nowrap">
                    Kategori
                  </th>
                  <th className="px-2.5 py-2 font-black text-[11px] uppercase tracking-wider whitespace-nowrap min-w-[180px] max-w-[260px]">
                    Masalah / Pelanggaran
                  </th>
                  <th className="px-2.5 py-2 font-black text-[11px] uppercase tracking-wider whitespace-nowrap w-16 text-center">
                    Jumlah
                  </th>
                  <th className="px-2.5 py-2 font-black text-[11px] uppercase tracking-wider whitespace-nowrap w-20">
                    Terakhir
                  </th>
                  <th className="px-2.5 py-2 font-black text-[11px] uppercase tracking-wider whitespace-nowrap">
                    Status
                  </th>
                  <th className="px-2.5 py-2 font-black text-[11px] uppercase tracking-wider whitespace-nowrap text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedGroups.map((group, idx) => (
                  <tr
                    key={group.key}
                    onClick={() => setSelectedGroupKey(group.key)}
                    className="odd:bg-white even:bg-[#f8faf9] hover:bg-[#e6f4f1]/60 transition-colors cursor-pointer"
                  >
                    <td className="px-2.5 py-1.5 text-center text-[#3d4947] font-semibold tabular-nums whitespace-nowrap">
                      {startIndex + idx + 1}
                    </td>
                    <td className="px-2.5 py-1.5 font-bold text-[#0b1c30] whitespace-nowrap">
                      {group.studentName}
                    </td>
                    <td className="px-2.5 py-1.5 text-center font-extrabold text-[#00685f] whitespace-nowrap">
                      {group.studentClass}
                    </td>
                    <td className="px-2.5 py-1.5 text-[#3d4947] font-semibold whitespace-nowrap">
                      {group.categoryLabel}
                    </td>
                    <td
                      className="px-2.5 py-1.5 text-[#0b1c30] max-w-[260px] truncate whitespace-nowrap"
                      title={group.problemSummary}
                    >
                      {group.problemSummary}
                    </td>
                    <td className="px-2.5 py-1.5 text-center font-extrabold text-[#0b1c30] tabular-nums whitespace-nowrap">
                      {group.count}x
                    </td>
                    <td className="px-2.5 py-1.5 text-[#3d4947] font-medium tabular-nums whitespace-nowrap">
                      {group.latestDateText}
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-extrabold leading-tight whitespace-nowrap ${getStatusBadgeClasses(
                          group.statusLabel
                        )}`}
                      >
                        {group.statusLabel}
                      </span>
                    </td>
                    <td
                      className="px-2.5 py-1.5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setSelectedGroupKey(group.key)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#f1f5f4] hover:bg-[#e6f4f1] text-[#00685f] border border-[#bcc9c6]/60 text-[11px] font-extrabold cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Lihat</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onTindakLanjuti(group.latestItem)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#00685f] hover:bg-[#005049] text-white text-[11px] font-extrabold cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <HeartHandshake className="w-3 h-3" />
                          <span>Tindak Lanjuti</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-3.5 py-2.5 border-t border-[#bcc9c6]/45 bg-[#f8faf9] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-3">
              <span className="font-bold text-[#3d4947] tabular-nums whitespace-nowrap">
                Menampilkan {startIndex + 1}-{endIndex} dari {totalGroups}
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#3d4947] whitespace-nowrap">
                <span>Per halaman:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value) as 25 | 50 | 100)}
                  className="bg-white border border-[#bcc9c6]/70 rounded-lg px-2 py-1 text-xs font-extrabold text-[#0b1c30] focus:outline-none focus:border-[#00685f] cursor-pointer"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-[#e6f4f1] border border-[#bcc9c6]/70 text-[#0b1c30] font-extrabold text-xs disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Sebelumnya</span>
              </button>
              <span className="px-2 font-extrabold text-[#00685f] tabular-nums whitespace-nowrap">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-[#e6f4f1] border border-[#bcc9c6]/70 text-[#0b1c30] font-extrabold text-xs disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <span>Berikutnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-[#bcc9c6]/45 p-8 text-center space-y-2.5 shadow-2xs">
          <div className="w-11 h-11 rounded-2xl bg-[#e6f4f1] text-[#00685f] flex items-center justify-center mx-auto">
            <Inbox className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-extrabold text-[#0b1c30]">
            Tidak ada rujukan pada filter ini
          </h3>
          <p className="text-xs text-[#3d4947] max-w-md mx-auto">
            {searchTerm
              ? `Tidak ditemukan rujukan dengan kata kunci "${searchTerm}".`
              : statusFilter === 'Data Lama'
              ? 'Belum ada data pelanggaran lama yang tersimpan.'
              : 'Belum ada rujukan aktif pada status ini. Bagikan Link Catatan Kedisiplinan atau buka tab Data Lama.'}
          </p>
          {(searchTerm || statusFilter !== 'Semua' || onlyPiketSource) && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('Semua');
                setOnlyPiketSource(false);
              }}
              className="px-4 py-1.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-extrabold cursor-pointer"
            >
              Tampilkan Semua Rujukan
            </button>
          )}
        </div>
      )}

      {/* Detail Popup Modal (Dibuka saat klik baris / tombol Lihat) */}
      {selectedGroup && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => setSelectedGroupKey(null)}
        >
          <div
            className="bg-[#f8faf9] rounded-2xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-xl border border-[#bcc9c6]/60 animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-white border-b border-[#bcc9c6]/45 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-black text-[#0b1c30] truncate">
                    {selectedGroup.studentName}
                  </h3>
                  <span className="px-2 py-0.5 rounded-lg bg-[#e6f4f1] text-[#00685f] text-xs font-extrabold">
                    Kelas {selectedGroup.studentClass}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-extrabold whitespace-nowrap ${getStatusBadgeClasses(
                      selectedGroup.statusLabel
                    )}`}
                  >
                    {selectedGroup.statusLabel}
                  </span>
                </div>
                <p className="text-xs font-semibold text-[#3d4947] mt-0.5 font-mono">
                  NISN: {selectedGroup.studentNisn || '-'} • {selectedGroup.count} catatan
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onNavigateToProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      handleOpenProfileByNisn(selectedGroup);
                      setSelectedGroupKey(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#e6f4f1] hover:bg-[#00685f] text-[#00685f] hover:text-white border border-[#00685f]/25 text-xs font-extrabold cursor-pointer transition-colors"
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>Profil Siswa</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedGroupKey(null)}
                  className="p-1.5 rounded-xl text-gray-500 hover:bg-gray-100 cursor-pointer"
                  aria-label="Tutup detail"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
              {selectedGroup.items.map((v) => (
                <RujukanCard
                  key={v.id}
                  violation={v}
                  onTindakLanjuti={(item) => {
                    setSelectedGroupKey(null);
                    onTindakLanjuti(item);
                  }}
                  onOpenProfile={
                    onNavigateToProfile
                      ? () => {
                          handleOpenProfileByNisn(selectedGroup);
                          setSelectedGroupKey(null);
                        }
                      : undefined
                  }
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Catatan Regulasi */}
      <div className="bg-[#f8faf9] border border-[#bcc9c6]/40 rounded-2xl px-3.5 py-2.5 flex items-start gap-2 text-xs text-[#3d4947]">
        <ShieldCheck className="w-4 h-4 text-[#00685f] shrink-0 mt-0.5" />
        <p>
          Sesuai Permendikbudristek 46/2023, BK tidak memberikan sanksi. BK melakukan pembinaan, konseling, dan restitusi atas rujukan Catatan Kedisiplinan / Kesiswaan.
        </p>
      </div>
    </div>
  );
}
