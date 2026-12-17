import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Activity,
  Building2,
  Database,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  CheckCircle2,
  Users,
  HeartHandshake,
  LogOut,
  History,
  Cloud,
  Sparkles,
} from 'lucide-react';
import { Counselor, Student, CounselingService, ActiveRoleMode } from '../types';
import {
  getActiveSchoolId,
  getSchoolConfig,
  getSchoolLoginHistory,
  getPreviousSchoolEntry,
  sanitizeSchoolId,
  SchoolLoginHistoryEntry,
} from '../utils/schoolConfig';
import {
  diagnoseSchoolCloudCounts,
  restoreOldSchoolWorkspace,
  SchoolCloudDiagnosticResult,
} from '../utils/firestoreSync';
import { fixMissingSchoolId, type FixMissingSchoolIdResult, type MigrationProgressInfo } from '../utils/multiSchoolMigration';
import { getAssignedRombelList } from '../utils/accessControl';
import { showToast } from '../utils/toast';

interface DiagnosaDataViewProps {
  activeCounselor: Counselor;
  activeRole: ActiveRoleMode;
  students: Student[];
  filteredStudents: Student[];
  services: CounselingService[];
  filteredServices: CounselingService[];
  onWorkspaceUpdated: (info: { schoolId: string; npsn: string; schoolName: string }) => void;
  onSwitchAccountCleanly: () => Promise<void>;
  onNavigate: (view: string) => void;
}

export default function DiagnosaDataView({
  activeCounselor,
  activeRole,
  students,
  filteredStudents,
  services,
  filteredServices,
  onWorkspaceUpdated,
  onSwitchAccountCleanly,
  onNavigate,
}: DiagnosaDataViewProps) {
  const accountSchoolId = sanitizeSchoolId(activeCounselor.schoolId || getActiveSchoolId());
  const workspaceSchoolId = getActiveSchoolId();
  const schoolCfg = getSchoolConfig(accountSchoolId);
  const activeNpsn = String(
    activeCounselor.schoolNpsn ||
      schoolCfg.npsn ||
      (accountSchoolId === 'sch_20320123' ? '20320123' : accountSchoolId.replace(/^sch_/, ''))
  ).trim();
  const activeSchoolName = activeCounselor.schoolName || schoolCfg.schoolName || 'Sekolah Aktif';
  const assignedRombel = getAssignedRombelList(activeCounselor);

  const [historyList, setHistoryList] = useState<SchoolLoginHistoryEntry[]>(() => getSchoolLoginHistory());
  const [previousSchool, setPreviousSchool] = useState<SchoolLoginHistoryEntry | null>(() =>
    getPreviousSchoolEntry(accountSchoolId)
  );
  const [cloudDiag, setCloudDiag] = useState<SchoolCloudDiagnosticResult | null>(null);
  const [isCheckingCloud, setIsCheckingCloud] = useState(false);

  const [selectedRestoreTarget, setSelectedRestoreTarget] = useState<string>(() => {
    const prev = getPreviousSchoolEntry(accountSchoolId);
    if (prev?.npsn) return prev.npsn;
    if (prev?.schoolId) return prev.schoolId;
    return '20320123';
  });
  const [manualRestoreNpsn, setManualRestoreNpsn] = useState('');
  const [isRestoring, setIsRestoring] = useState(false);
  const [isFixingImport, setIsFixingImport] = useState(false);
  const [fixProgress, setFixProgress] = useState<MigrationProgressInfo | null>(null);
  const [fixImportResult, setFixImportResult] = useState<FixMissingSchoolIdResult | null>(null);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);
  const [lastRestoreReport, setLastRestoreReport] = useState<string | null>(null);

  const refreshHistory = useCallback(() => {
    setHistoryList(getSchoolLoginHistory());
    setPreviousSchool(getPreviousSchoolEntry(accountSchoolId));
  }, [accountSchoolId]);

  const runCloudDiagnostic = useCallback(async () => {
    setIsCheckingCloud(true);
    try {
      const res = await diagnoseSchoolCloudCounts(accountSchoolId);
      setCloudDiag(res);
    } finally {
      setIsCheckingCloud(false);
    }
  }, [accountSchoolId]);

  useEffect(() => {
    refreshHistory();
    void runCloudDiagnostic();
  }, [accountSchoolId, refreshHistory, runCloudDiagnostic]);

  const hasSchoolMismatch = accountSchoolId !== workspaceSchoolId;
  const hasEmptyRombelWarning = assignedRombel.length > 0 && students.length === 0;
  const hasFilterMismatchWarning = students.length > 0 && filteredStudents.length === 0 && assignedRombel.length > 0;

  const handleRestoreSchool = async (targetInput: string) => {
    const cleanTarget = String(targetInput || '').trim();
    if (!cleanTarget) {
      showToast('Pilih sekolah lama atau masukkan NPSN yang akan dipulihkan.', 'error');
      return;
    }
    setIsRestoring(true);
    setLastRestoreReport(null);
    try {
      const res = await restoreOldSchoolWorkspace({
        targetNpsnOrSchoolId: cleanTarget,
        activeCounselor,
      });
      onWorkspaceUpdated({
        schoolId: res.schoolId,
        npsn: res.npsn,
        schoolName: res.schoolName,
      });
      refreshHistory();
      const diagAfter = await diagnoseSchoolCloudCounts(res.schoolId);
      setCloudDiag(diagAfter);
      setLastRestoreReport(res.message);
      showToast(res.message, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal memulihkan data sekolah lama.', 'error');
    } finally {
      setIsRestoring(false);
    }
  };

  const handleCleanSwitchAccount = async () => {
    setIsSwitchingAccount(true);
    try {
      await onSwitchAccountCleanly();
    } finally {
      setIsSwitchingAccount(false);
    }
  };

  const handleFixAllImportCollections = async () => {
    setIsFixingImport(true);
    setFixProgress({ processed: 0, total: 0, collection: 'students' });
    try {
      const res = await fixMissingSchoolId(activeCounselor, (progress) => {
        setFixProgress(progress);
      });
      setFixImportResult(res);
      setLastRestoreReport(res.message);
      showToast(res.message, res.success ? 'success' : 'error');
      onWorkspaceUpdated({
        schoolId: accountSchoolId,
        npsn: activeNpsn,
        schoolName: activeSchoolName,
      });
      await runCloudDiagnostic();
    } catch (err: any) {
      showToast(err?.message || 'Gagal memigrasi data import lama.', 'error');
    } finally {
      setIsFixingImport(false);
      setFixProgress(null);
    }
  };

  // Gabungkan riwayat login + opsi default SMP N 2 Susukan bila belum ada
  const restoreOptions: Array<{ schoolId: string; npsn: string; schoolName: string; loggedInAt?: string }> = (() => {
    const map = new Map<string, { schoolId: string; npsn: string; schoolName: string; loggedInAt?: string }>();
    historyList.forEach((h) => {
      const sid = sanitizeSchoolId(h.schoolId || h.npsn);
      if (!sid) return;
      map.set(sid, {
        schoolId: sid,
        npsn: h.npsn || (sid === 'sch_20320123' ? '20320123' : sid.replace(/^sch_/, '')),
        schoolName: h.schoolName || sid,
        loggedInAt: h.loggedInAt,
      });
    });
    if (!map.has('sch_20320123')) {
      map.set('sch_20320123', {
        schoolId: 'sch_20320123',
        npsn: '20320123',
        schoolName: 'SMP N 2 Susukan',
      });
    }
    return Array.from(map.values());
  })();

  return (
    <div className="space-y-5 max-w-5xl mx-auto pb-[104px] animate-in fade-in duration-300">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="inline-flex items-center gap-2 px-4 py-2 liquid-glass-btn text-[#00685f] rounded-xl text-sm font-extrabold cursor-pointer active:scale-95"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Beranda</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {previousSchool && sanitizeSchoolId(previousSchool.schoolId) !== accountSchoolId && (
            <button
              type="button"
              disabled={isRestoring}
              onClick={() => { void handleRestoreSchool(previousSchool.npsn || previousSchool.schoolId); }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs sm:text-sm font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className={`w-4 h-4 ${isRestoring ? 'animate-spin' : ''}`} />
              <span>Kembali ke Sekolah Sebelumnya ({previousSchool.schoolName})</span>
            </button>
          )}

          <button
            type="button"
            disabled={isCheckingCloud}
            onClick={() => { void runCloudDiagnostic(); }}
            className="inline-flex items-center gap-2 px-4 py-2 liquid-glass-primary text-white rounded-xl text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isCheckingCloud ? 'animate-spin' : ''}`} />
            <span>{isCheckingCloud ? 'Mengecek Cloud...' : 'Cek Ulang Cloud Firestore'}</span>
          </button>
        </div>
      </div>

      {/* Hero Title Card */}
      <div className="liquid-glass-strong p-5 sm:p-6 rounded-3xl space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-[#00685f] bg-teal-500/10 px-2.5 py-0.5 rounded-md border border-teal-500/20">
              <Activity className="w-3.5 h-3.5" />
              Diagnosa Isolasi Data Sekolah (NPSN)
            </span>
            <h1 className="text-xl sm:text-2xl font-black text-[#0b1c30] tracking-tight">
              Diagnosa Data &amp; Pemulihan Sekolah
            </h1>
            <p className="text-xs sm:text-sm text-[#3d4947]">
              Pantau <code className="font-mono font-bold">schoolId</code> aktif, jumlah data siswa &amp; layanan BK di Cloud Firestore, dan pulihkan data sekolah lama kapan saja tanpa bentrok sesi.
            </p>
          </div>
          <div className="px-3.5 py-2.5 rounded-2xl bg-white/75 border border-white text-right shrink-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Peran Aktif</p>
            <p className="text-xs font-black text-[#00685f]">
              {activeRole === 'admin_sekolah'
                ? 'Admin Sekolah'
                : activeRole === 'super_admin'
                ? 'Super Admin - Global'
                : 'Guru BK'}
            </p>
          </div>
        </div>

        {(hasSchoolMismatch || hasEmptyRombelWarning || hasFilterMismatchWarning) && (
          <div className="p-3.5 rounded-2xl bg-rose-50/90 border border-rose-200 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-900 space-y-1">
              <p className="font-black">Terdeteksi Ketidaksesuaian Data Sekolah / Filter</p>
              {hasSchoolMismatch && (
                <p>
                  • <code className="font-mono font-bold">schoolId</code> akun (<strong>{accountSchoolId}</strong>) berbeda dengan workspace aktif (<strong>{workspaceSchoolId}</strong>). Klik <strong>Pulihkan Data Sekolah Lama</strong> di bawah untuk menyelaraskan.
                </p>
              )}
              {hasEmptyRombelWarning && (
                <p>
                  • Akun memiliki <strong>{assignedRombel.length} Rombel Ampu</strong> ({assignedRombel.join(', ')}), tetapi data siswa di workspace saat ini masih <strong>0 siswa</strong>. Jika Anda baru saja berpindah NPSN, gunakan tombol pemulihan sekolah lama di bawah.
                </p>
              )}
              {hasFilterMismatchWarning && (
                <p>
                  • Terdapat <strong>{students.length} siswa</strong> di sekolah ini, tetapi <strong>0 siswa</strong> cocok dengan checklist Rombel Ampu ({assignedRombel.join(', ')}). Periksa pengaturan Rombel Ampu di menu Pengaturan.
                </p>
              )}
            </div>
          </div>
        )}

        {lastRestoreReport && (
          <div className="p-3.5 rounded-2xl bg-emerald-50/90 border border-emerald-200 flex items-center gap-2.5 text-xs text-emerald-900 font-bold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{lastRestoreReport}</span>
          </div>
        )}
      </div>

      {/* Identitas SchoolId & NPSN + Statistik */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="liquid-glass p-5 rounded-3xl space-y-3">
          <div className="flex items-center gap-2 text-[#00685f]">
            <Building2 className="w-5 h-5" />
            <h2 className="text-sm font-black text-[#0b1c30]">Identitas Sekolah Aktif</h2>
          </div>
          <div className="space-y-2 text-xs">
            <div className="p-2.5 rounded-xl bg-white/70 border border-white flex items-center justify-between gap-2">
              <span className="text-gray-500 font-semibold">Nama Sekolah</span>
              <span className="font-black text-[#0b1c30] text-right">{activeSchoolName}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-white/70 border border-white flex items-center justify-between gap-2">
              <span className="text-gray-500 font-semibold">NPSN Aktif</span>
              <span className="font-mono font-black text-[#00685f]">{activeNpsn || '-'}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-white/70 border border-white flex items-center justify-between gap-2">
              <span className="text-gray-500 font-semibold">schoolId Akun</span>
              <span className="font-mono font-bold text-[#0b1c30]">{accountSchoolId}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-white/70 border border-white flex items-center justify-between gap-2">
              <span className="text-gray-500 font-semibold">Workspace Aktif</span>
              <span className={`font-mono font-bold ${hasSchoolMismatch ? 'text-rose-600' : 'text-emerald-700'}`}>
                {workspaceSchoolId}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-white/70 border border-white flex items-center justify-between gap-2">
              <span className="text-gray-500 font-semibold">Rombel Ampu</span>
              <span className="font-bold text-[#0b1c30]">
                {assignedRombel.length > 0 ? `${assignedRombel.length} Rombel` : 'Semua Kelas'}
              </span>
            </div>
          </div>
        </div>

        <div className="liquid-glass p-5 rounded-3xl space-y-3">
          <div className="flex items-center gap-2 text-[#00685f]">
            <Users className="w-5 h-5" />
            <h2 className="text-sm font-black text-[#0b1c30]">Diagnosa Data Siswa (students)</h2>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-2xl bg-white/75 border border-white">
              <p className="text-[10px] font-bold text-gray-500 uppercase">Total Sekolah</p>
              <p className="text-2xl font-black text-[#0b1c30] mt-0.5 tabular-nums">{students.length}</p>
              <p className="text-[10px] text-[#3d4947]">Semua kelas</p>
            </div>
            <div className="p-3 rounded-2xl bg-white/75 border border-white">
              <p className="text-[10px] font-bold text-gray-500 uppercase">Tampil di Dashboard</p>
              <p className="text-2xl font-black text-[#00685f] mt-0.5 tabular-nums">{filteredStudents.length}</p>
              <p className="text-[10px] text-[#3d4947]">Sesuai filter ampu</p>
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-teal-50/70 border border-teal-200/70 text-xs flex items-center justify-between">
            <span className="font-semibold text-[#3d4947] flex items-center gap-1.5">
              <Cloud className="w-4 h-4 text-[#00685f]" />
              Cloud Firestore ({accountSchoolId}):
            </span>
            <span className="font-black text-[#00685f] tabular-nums">
              {isCheckingCloud ? '...' : `${cloudDiag?.cloudStudents ?? students.length} siswa`}
            </span>
          </div>
        </div>

        <div className="liquid-glass p-5 rounded-3xl space-y-3">
          <div className="flex items-center gap-2 text-[#00685f]">
            <HeartHandshake className="w-5 h-5" />
            <h2 className="text-sm font-black text-[#0b1c30]">Diagnosa Layanan BK (services)</h2>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-2xl bg-white/75 border border-white">
              <p className="text-[10px] font-bold text-gray-500 uppercase">Total Sekolah</p>
              <p className="text-2xl font-black text-[#0b1c30] mt-0.5 tabular-nums">{services.length}</p>
              <p className="text-[10px] text-[#3d4947]">Semua layanan</p>
            </div>
            <div className="p-3 rounded-2xl bg-white/75 border border-white">
              <p className="text-[10px] font-bold text-gray-500 uppercase">Tampil di Dashboard</p>
              <p className="text-2xl font-black text-[#00685f] mt-0.5 tabular-nums">{filteredServices.length}</p>
              <p className="text-[10px] text-[#3d4947]">Sesuai filter ampu</p>
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-teal-50/70 border border-teal-200/70 text-xs flex items-center justify-between">
            <span className="font-semibold text-[#3d4947] flex items-center gap-1.5">
              <Database className="w-4 h-4 text-[#00685f]" />
              Cloud Firestore ({accountSchoolId}):
            </span>
            <span className="font-black text-[#00685f] tabular-nums">
              {isCheckingCloud ? '...' : `${cloudDiag?.cloudServices ?? services.length} layanan`}
            </span>
          </div>
          {cloudDiag?.checkedAt && (
            <p className="text-[10px] text-gray-500 text-right">
              Terakhir dicek pukul {cloudDiag.checkedAt} WIB
            </p>
          )}
        </div>
      </div>

      {/* Perbaiki Data Import Lama - Migrasi schoolId */}
      <div className={`liquid-glass-strong p-5 sm:p-6 rounded-3xl space-y-3 ${
        accountSchoolId === 'sch_20320123'
          ? 'border-2 border-[#00685f]/50 ring-2 ring-[#00685f]/15'
          : 'border border-[#00685f]/25'
      }`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-black text-[#0b1c30]">
              Perbaiki Data Import Lama - Migrasi schoolId
            </h2>
            <p className="text-xs text-[#3d4947]">
              Dijalankan langsung dari browser Anda. Memindai dokumen hasil import Excel yang belum memiliki <code className="font-mono font-bold">schoolId</code> pada semua koleksi (<code className="font-mono">students</code>, <code className="font-mono">services / layanan_bk / catatan_layanan</code>, <code className="font-mono">evaluasi</code>, <code className="font-mono">tindak_lanjut</code>, <code className="font-mono">classes / rombel</code>) dan menambahkan <code className="font-mono font-bold">{accountSchoolId}</code> &amp; NPSN <code className="font-mono font-bold">{activeNpsn}</code> tanpa membuat duplikat atau mengubah isi catatan asli.
            </p>
          </div>
          <button
            type="button"
            disabled={isFixingImport}
            onClick={() => { void handleFixAllImportCollections(); }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#00685f] hover:bg-[#005049] disabled:opacity-50 text-white text-xs sm:text-sm font-black shadow-xs cursor-pointer shrink-0"
          >
            <Database className={`w-4 h-4 ${isFixingImport ? 'animate-spin' : ''}`} />
            <span>{isFixingImport ? 'Memigrasi Semua Koleksi...' : 'Perbaiki Data Import Lama - Migrasi schoolId'}</span>
          </button>
        </div>

        {isFixingImport && fixProgress && (
          <div className="p-3 rounded-2xl bg-teal-50/90 border border-teal-200 flex items-center justify-between gap-3 text-xs font-extrabold text-[#005049]">
            <span className="flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
              Memproses {fixProgress.processed} dari {fixProgress.total || fixProgress.processed} ({fixProgress.collection})...
            </span>
          </div>
        )}

        {cloudDiag && (
          <div className="flex flex-wrap gap-2 text-[11px] font-bold">
            <span className="px-2.5 py-1 rounded-lg bg-white/80 border border-white text-[#0b1c30] tabular-nums">
              Evaluasi Cloud: {cloudDiag.cloudEvaluations ?? 0}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/80 border border-white text-[#0b1c30] tabular-nums">
              Tindak Lanjut Cloud: {cloudDiag.cloudFollowUps ?? 0}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/80 border border-white text-[#0b1c30] tabular-nums">
              Rombel / Kelas Cloud: {cloudDiag.cloudClasses ?? 0}
            </span>
            {(cloudDiag.legacyUnassignedTotal ?? 0) > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-amber-100 border border-amber-200 text-amber-900 tabular-nums">
                Terdeteksi tanpa schoolId: {cloudDiag.legacyUnassignedTotal} dokumen
              </span>
            )}
          </div>
        )}

        {fixImportResult && (
          <div className="p-3.5 rounded-2xl bg-teal-50/90 border border-teal-200 space-y-2">
            <p className="text-xs font-bold text-[#005049]">{fixImportResult.message}</p>
            {fixImportResult.collectionResults.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {fixImportResult.collectionResults.map((colRes) => (
                  <span
                    key={colRes.collection}
                    className="px-2.5 py-1 rounded-lg bg-white border border-teal-200 text-[11px] font-extrabold text-[#0b1c30] tabular-nums"
                  >
                    {colRes.collection}: {colRes.migrated} dimigrasi
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Pulihkan Data Sekolah Lama */}
      <div className="liquid-glass-strong p-5 sm:p-6 rounded-3xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-2xl bg-amber-100 text-amber-700 shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-[#0b1c30]">Pulihkan Data Sekolah Lama</h2>
              <p className="text-xs text-[#3d4947] mt-0.5">
                Jika Anda baru saja mencoba akun/NPSN baru lalu data sekolah lama ({(cloudDiag?.cloudStudents ?? students.length) > 0 ? `${cloudDiag?.cloudStudents ?? students.length} siswa & layanan BK` : 'data siswa & layanan BK sekolah lama'}) tidak terlihat, pilih NPSN sekolah lama di bawah untuk memutus sesi cache baru dan memuat ulang data sekolah lama dari Cloud Firestore tanpa input ulang.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {restoreOptions.map((opt) => {
            const isSelected = selectedRestoreTarget === opt.npsn || selectedRestoreTarget === opt.schoolId;
            const isCurrent = opt.schoolId === accountSchoolId;
            return (
              <button
                key={opt.schoolId}
                type="button"
                onClick={() => {
                  setSelectedRestoreTarget(opt.npsn || opt.schoolId);
                  setManualRestoreNpsn('');
                }}
                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#e6f4f1] border-[#00685f] ring-1 ring-[#00685f]'
                    : 'bg-white/75 hover:bg-white border-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-[#0b1c30] truncate">{opt.schoolName}</span>
                  {isCurrent && (
                    <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 shrink-0">
                      Aktif
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-mono font-bold text-[#00685f] mt-1">
                  NPSN: {opt.npsn || '-'} • {opt.schoolId}
                </p>
                {opt.loggedInAt && (
                  <p className="text-[10px] text-gray-500 mt-0.5">
                    Terakhir dibuka: {new Date(opt.loggedInAt).toLocaleString('id-ID')}
                  </p>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center pt-1">
          <input
            type="text"
            value={manualRestoreNpsn}
            onChange={(e) => setManualRestoreNpsn(e.target.value)}
            placeholder="Atau ketik NPSN sekolah lama secara manual (contoh: 20320123)"
            className="flex-1 px-4 py-2.5 bg-white/85 border border-gray-300 rounded-xl text-xs font-mono font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
          />
          <button
            type="button"
            disabled={isRestoring}
            onClick={() => { void handleRestoreSchool(manualRestoreNpsn.trim() || selectedRestoreTarget); }}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-black shadow-xs cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            <span>{isRestoring ? 'Memulihkan Data...' : 'Pulihkan Data Sekolah Lama'}</span>
          </button>
        </div>
      </div>

      {/* Ganti Sekolah / Pindah Akun Bersih */}
      <div className="liquid-glass p-5 sm:p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-rose-200/70">
        <div className="space-y-1">
          <h2 className="text-sm sm:text-base font-black text-[#0b1c30]">Ganti Sekolah / Pindah Akun</h2>
          <p className="text-xs text-[#3d4947]">
            Memutus seluruh listener Firebase secara bersih, mengosongkan cache memori, menunggu 500ms agar tidak terjadi error <code className="font-mono">Target ID already exists</code>, lalu mengarahkan ke halaman login untuk memilih akun atau sekolah lain.
          </p>
        </div>
        <button
          type="button"
          disabled={isSwitchingAccount}
          onClick={() => { void handleCleanSwitchAccount(); }}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-50 shrink-0"
        >
          <LogOut className="w-4 h-4" />
          <span>{isSwitchingAccount ? 'Membersihkan Sesi...' : 'Ganti Sekolah / Pindah Akun'}</span>
        </button>
      </div>
    </div>
  );
}
