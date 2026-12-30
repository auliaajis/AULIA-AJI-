import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  Lightbulb,
} from 'lucide-react';
import { Counselor, Student, CounselingService, ActiveRoleMode } from '../types';
import {
  getActiveSchoolId,
  getSchoolConfig,
  getSchoolLoginHistory,
  getPreviousSchoolEntry,
  sanitizeSchoolId,
  isValidSchoolId,
  SchoolLoginHistoryEntry,
} from '../utils/schoolConfig';
import {
  diagnoseSchoolCloudCounts,
  diagnoseAuthVsProfileSchoolId,
  restoreOldSchoolWorkspace,
  SchoolCloudDiagnosticResult,
  AuthVsProfileSchoolDiagnostic,
} from '../utils/firestoreSync';
import {
  fixMissingSchoolId,
  autoMigrateLegacyServicesIfNeeded,
  forceMigrateAllDataTo20320262,
  type FixMissingSchoolIdResult,
  type MigrationProgressInfo,
  type ForceMigrationProgress,
  type ForceMigrationResult,
} from '../utils/multiSchoolMigration';
import { getAssignedRombelList } from '../utils/accessControl';
import { showToast } from '../utils/toast';

interface DiagnosaDataViewProps {
  activeCounselor: Counselor;
  activeRole: ActiveRoleMode;
  students: Student[];
  filteredStudents: Student[];
  services: CounselingService[];
  filteredServices: CounselingService[];
  totalSchoolStudentsCount?: number;
  assignedOnlyStudentsCount?: number;
  totalServicesCount?: number;
  showAllSchoolStudents?: boolean;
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
  totalSchoolStudentsCount,
  assignedOnlyStudentsCount,
  totalServicesCount,
  showAllSchoolStudents = false,
  onWorkspaceUpdated,
  onSwitchAccountCleanly,
  onNavigate,
}: DiagnosaDataViewProps) {
  const accountSchoolId = getActiveSchoolId();
  const workspaceSchoolId = accountSchoolId;
  const hasValidSchool = isValidSchoolId(accountSchoolId);
  const schoolCfg = getSchoolConfig(accountSchoolId);
  const activeNpsn = String(
    activeCounselor.schoolNpsn ||
      schoolCfg.npsn ||
      (accountSchoolId === 'sch_20320262' ? '20320262' : accountSchoolId.replace(/^sch_/, ''))
  ).trim();
  const activeSchoolName = activeCounselor.schoolName || schoolCfg.schoolName || 'Sekolah Aktif';
  const assignedRombel = getAssignedRombelList(activeCounselor);

  const [historyList, setHistoryList] = useState<SchoolLoginHistoryEntry[]>(() => getSchoolLoginHistory());
  const [previousSchool, setPreviousSchool] = useState<SchoolLoginHistoryEntry | null>(() =>
    hasValidSchool ? getPreviousSchoolEntry(accountSchoolId) : null
  );
  const [cloudDiag, setCloudDiag] = useState<SchoolCloudDiagnosticResult | null>(null);
  const [isCheckingCloud, setIsCheckingCloud] = useState(false);
  const [authDiag, setAuthDiag] = useState<AuthVsProfileSchoolDiagnostic | null>(null);
  const [isCheckingAuthDiag, setIsCheckingAuthDiag] = useState(false);

  const [selectedRestoreTarget, setSelectedRestoreTarget] = useState<string>(() => {
    const prev = hasValidSchool ? getPreviousSchoolEntry(accountSchoolId) : null;
    if (prev?.npsn) return prev.npsn;
    if (prev?.schoolId) return prev.schoolId;
    return '20320262';
  });
  const [manualRestoreNpsn, setManualRestoreNpsn] = useState('');
  const [isRestoring, setIsRestoring] = useState(false);
  const [isFixingImport, setIsFixingImport] = useState(false);
  const [fixProgress, setFixProgress] = useState<MigrationProgressInfo | null>(null);
  const [fixImportResult, setFixImportResult] = useState<FixMissingSchoolIdResult | null>(null);
  const [isForcingAll, setIsForcingAll] = useState(false);
  const [forceProgress, setForceProgress] = useState<ForceMigrationProgress | null>(null);
  const [forceResult, setForceResult] = useState<ForceMigrationResult | null>(null);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);
  const [lastRestoreReport, setLastRestoreReport] = useState<string | null>(null);
  const [lastRestoreSuccess, setLastRestoreSuccess] = useState<boolean>(true);

  const onWorkspaceUpdatedRef = useRef(onWorkspaceUpdated);
  onWorkspaceUpdatedRef.current = onWorkspaceUpdated;
  const activeCounselorRef = useRef(activeCounselor);
  activeCounselorRef.current = activeCounselor;
  const activeNpsnRef = useRef(activeNpsn);
  activeNpsnRef.current = activeNpsn;
  const activeSchoolNameRef = useRef(activeSchoolName);
  activeSchoolNameRef.current = activeSchoolName;
  const hasAutoMigratedSchoolRef = useRef<string>('');

  const refreshHistory = useCallback(() => {
    setHistoryList(getSchoolLoginHistory());
    if (hasValidSchool) {
      setPreviousSchool(getPreviousSchoolEntry(accountSchoolId));
    }
  }, [accountSchoolId, hasValidSchool]);

  const runCloudDiagnostic = useCallback(async () => {
    if (!hasValidSchool) return;
    setIsCheckingCloud(true);
    setIsCheckingAuthDiag(true);
    try {
      const currentCounselor = activeCounselorRef.current;
      let [cloudRes, authRes] = await Promise.all([
        diagnoseSchoolCloudCounts(accountSchoolId),
        diagnoseAuthVsProfileSchoolId(currentCounselor),
      ]);
      if (
        accountSchoolId === 'sch_20320262' &&
        hasAutoMigratedSchoolRef.current !== accountSchoolId &&
        ((cloudRes.legacyUnassignedServices ?? 0) > 0 || cloudRes.cloudServices <= 1)
      ) {
        hasAutoMigratedSchoolRef.current = accountSchoolId;
        const autoRes = await autoMigrateLegacyServicesIfNeeded(currentCounselor);
        if (autoRes.ran && (autoRes.migratedCount > 0 || autoRes.verifiedCount > cloudRes.cloudServices)) {
          cloudRes = await diagnoseSchoolCloudCounts(accountSchoolId);
          onWorkspaceUpdatedRef.current({
            schoolId: accountSchoolId,
            npsn: activeNpsnRef.current,
            schoolName: activeSchoolNameRef.current,
          });
        }
      }
      setCloudDiag(cloudRes);
      setAuthDiag(authRes);
    } finally {
      setIsCheckingCloud(false);
      setIsCheckingAuthDiag(false);
    }
  }, [accountSchoolId, hasValidSchool]);

  useEffect(() => {
    if (!hasValidSchool) return;
    refreshHistory();
    void runCloudDiagnostic();
  }, [accountSchoolId, hasValidSchool, refreshHistory, runCloudDiagnostic]);

  const isAmpuFiltered = false;
  const totalSchoolStudentDisplay = Math.max(
    cloudDiag?.cloudStudents ?? 0,
    totalSchoolStudentsCount ?? 0,
    students.length
  );
  const dashboardStudentDisplay = Math.max(filteredStudents.length, totalSchoolStudentDisplay);
  const totalSchoolServiceDisplay = Math.max(
    cloudDiag?.cloudServices ?? 0,
    totalServicesCount ?? 0,
    services.length
  );
  const dashboardServiceDisplay = Math.max(filteredServices.length, totalSchoolServiceDisplay);

  const hasSchoolMismatch = false;
  const hasAuthProfileMismatch = Boolean(
    authDiag?.hasMismatch && authDiag.authSchoolId && authDiag.authSchoolId !== accountSchoolId
  );
  const hasEmptyRombelWarning = false;
  const hasFilterMismatchWarning = false;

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
      const [diagAfter, authAfter] = await Promise.all([
        diagnoseSchoolCloudCounts(res.schoolId),
        diagnoseAuthVsProfileSchoolId({ ...activeCounselor, schoolId: res.schoolId, schoolNpsn: res.npsn, schoolName: res.schoolName }),
      ]);
      setCloudDiag(diagAfter);
      setAuthDiag(authAfter);
      setLastRestoreSuccess(true);
      setLastRestoreReport(res.message);
      showToast(res.message, 'success');
    } catch (err: any) {
      setLastRestoreSuccess(false);
      setLastRestoreReport(err?.message || 'Gagal memulihkan data sekolah lama.');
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
    setFixImportResult(null);
    setFixProgress({ processed: 0, total: 0, collection: 'students' });
    try {
      const res = await fixMissingSchoolId(activeCounselor, (progress) => {
        setFixProgress(progress);
      });
      setFixImportResult(res);
      setLastRestoreSuccess(res.success && !res.verificationFailed);
      setLastRestoreReport(res.message);
      showToast(res.message, res.success && !res.verificationFailed ? 'success' : 'error');
      onWorkspaceUpdated({
        schoolId: accountSchoolId,
        npsn: activeNpsn,
        schoolName: activeSchoolName,
      });
      await runCloudDiagnostic();
    } catch (err: any) {
      const msg = `Migrasi Gagal - Permission Denied / Write Gagal (${err?.code || 'unknown'}): ${err?.message || String(err)}`;
      setLastRestoreSuccess(false);
      setLastRestoreReport(msg);
      setFixImportResult({
        success: false,
        verificationFailed: true,
        errorCode: err?.code,
        countStudents: 0,
        countServices: 0,
        countEvaluations: 0,
        countFollowUps: 0,
        countClasses: 0,
        totalMigrated: 0,
        totalVerified: 0,
        attemptedWrites: 0,
        collectionResults: [],
        message: msg,
      });
      showToast(msg, 'error');
    } finally {
      setIsFixingImport(false);
      setFixProgress(null);
    }
  };

  const handleForceMigrateAll = async () => {
    setIsForcingAll(true);
    setForceResult(null);
    setForceProgress({ processed: 0, total: 0, collection: 'students', phase: 'scan' });
    try {
      const res = await forceMigrateAllDataTo20320262(activeCounselor, (progress) => {
        setForceProgress(progress);
      });
      setForceResult(res);
      setLastRestoreSuccess(res.success);
      setLastRestoreReport(res.message);
      showToast(res.message, res.success ? 'success' : 'error');
      onWorkspaceUpdated({
        schoolId: 'sch_20320262',
        npsn: '20320262',
        schoolName: 'SMP N 2 Susukan',
      });
      await runCloudDiagnostic();
    } catch (err: any) {
      const msg = `Migrasi Gagal - Permission Denied / Write Gagal (${err?.code || 'unknown'}): ${err?.message || String(err)}`;
      setLastRestoreSuccess(false);
      setLastRestoreReport(msg);
      setForceResult({
        success: false,
        totalScanned: 0,
        totalUpdated: 0,
        totalAlreadyCorrect: 0,
        totalNisnCopied: 0,
        totalWriteErrors: 1,
        verifiedStudents: 0,
        verifiedServices: 0,
        collectionStats: [],
        errorCode: err?.code,
        errorMessage: err?.message || String(err),
        message: msg,
      });
      showToast(msg, 'error');
    } finally {
      setIsForcingAll(false);
      setForceProgress(null);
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
        npsn: h.npsn || (sid === 'sch_20320262' ? '20320262' : sid.replace(/^sch_/, '')),
        schoolName: h.schoolName || sid,
        loggedInAt: h.loggedInAt,
      });
    });
    if (!map.has('sch_20320262')) {
      map.set('sch_20320262', {
        schoolId: 'sch_20320262',
        npsn: '20320262',
        schoolName: 'SMP N 2 Susukan',
      });
    }
    return Array.from(map.values());
  })();

  if (!hasValidSchool) {
    return (
      <div className="max-w-3xl mx-auto my-12 p-8 liquid-glass-strong rounded-3xl text-center space-y-3">
        <RefreshCw className="w-7 h-7 text-[#00685f] animate-spin mx-auto" />
        <p className="text-sm font-black text-[#0b1c30]">Memuat identitas sekolah aktif...</p>
      </div>
    );
  }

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

        {(hasSchoolMismatch || hasAuthProfileMismatch || hasEmptyRombelWarning || hasFilterMismatchWarning) && (
          <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-500 flex items-start gap-3 shadow-xs">
            <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-950 space-y-1.5">
              <p className="font-black text-rose-800 uppercase tracking-wide">
                Peringatan Ketidaksesuaian schoolId / Filter Data
              </p>
              {hasAuthProfileMismatch && authDiag && (
                <div className="p-2.5 rounded-xl bg-rose-100/80 border border-rose-300 space-y-0.5">
                  <p className="font-black text-rose-900">
                    schoolId dari Auth: <code className="font-mono">{authDiag.authSchoolId}</code> &bull; schoolId dari profil user: <code className="font-mono">{accountSchoolId}</code>
                  </p>
                  {authDiag.mismatchReason && <p>• {authDiag.mismatchReason}</p>}
                </div>
              )}
              {hasSchoolMismatch && (
                <p>
                  • <code className="font-mono font-bold">schoolId</code> akun (<strong>{accountSchoolId}</strong>) berbeda dengan workspace aktif (<strong>{workspaceSchoolId}</strong>). Klik <strong>Pulihkan Data Sekolah Lama</strong> di bawah untuk menyelaraskan.
                </p>
              )}
              {hasEmptyRombelWarning && (
                <p>
                  • Akun memiliki <strong>{assignedRombel.length} Rombel Ampu</strong> ({assignedRombel.join(', ')}), tetapi data siswa di workspace saat ini masih <strong>0 siswa</strong>. Jika data di Cloud belum memiliki <code className="font-mono">schoolId</code>, jalankan migrasi di bawah.
                </p>
              )}
              {hasFilterMismatchWarning && (
                <p>
                  • Terdapat <strong>{totalSchoolStudentDisplay} siswa</strong> di sekolah ini, tetapi <strong>0 siswa</strong> cocok dengan checklist Rombel Ampu ({assignedRombel.join(', ')}). Periksa pengaturan Rombel Ampu di menu Pengaturan.
                </p>
              )}
            </div>
          </div>
        )}

        {lastRestoreReport && (
          <div
            className={`p-3.5 rounded-2xl border flex items-center gap-2.5 text-xs font-bold ${
              lastRestoreSuccess
                ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-2 border-rose-500 text-rose-950'
            }`}
          >
            {lastRestoreSuccess ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{lastRestoreReport}</span>
          </div>
        )}
      </div>

      {/* PAKSA SEMUA DATA KE 20320262 */}
      <div className="liquid-glass-strong p-5 sm:p-6 rounded-3xl border-2 border-[#00685f] ring-2 ring-[#00685f]/15 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-black text-[#0b1c30]">
              Migrasi Paksa 1 NPSN Tetap: 20320262
            </h2>
            <p className="text-xs text-[#3d4947]">
              Memindai <strong>SEMUA koleksi</strong> tanpa filter &amp; tanpa limit, lalu memindahkan semua dokumen ke{' '}
              <code className="font-mono font-bold text-[#00685f]">npsn = 20320262</code>,{' '}
              <code className="font-mono font-bold text-[#00685f]">schoolId = sch_20320262</code>, dan{' '}
              <code className="font-mono font-bold text-[#00685f]">SMP N 2 Susukan</code>. Menyalin{' '}
              <code className="font-mono font-bold">nis &rarr; nisn</code> tanpa menghapus field lama atau mengubah nilai NISN.
            </p>
          </div>
          <button
            type="button"
            disabled={isForcingAll || isFixingImport}
            onClick={() => { void handleForceMigrateAll(); }}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#00685f] hover:bg-[#005049] disabled:opacity-50 text-white text-xs sm:text-sm font-black shadow-sm cursor-pointer shrink-0 tracking-wide"
          >
            <Database className={`w-4 h-4 ${isForcingAll ? 'animate-spin' : ''}`} />
            <span>{isForcingAll ? 'Memproses...' : 'PINDAH SEMUA DATA KE 20320262'}</span>
          </button>
        </div>

        {isForcingAll && forceProgress && (
          <div className="p-4 rounded-2xl bg-[#e6f4f1] border border-[#00685f]/30 space-y-2">
            <div className="flex items-center justify-between gap-3 text-xs sm:text-sm font-black text-[#005049]">
              <span className="flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                {forceProgress.phase === 'scan'
                  ? `Memindai koleksi ${forceProgress.collection} (${forceProgress.processed} / ${forceProgress.total})`
                  : forceProgress.phase === 'verify'
                  ? 'Memverifikasi hasil tulis dari server Firestore...'
                  : `Memindahkan ${forceProgress.processed} / ${forceProgress.total}`}
              </span>
              <span className="font-mono text-[11px] font-bold text-[#00685f]">
                {forceProgress.phase === 'write' ? forceProgress.collection : forceProgress.phase.toUpperCase()}
              </span>
            </div>
            <div className="w-full h-2.5 bg-white rounded-full overflow-hidden border border-[#bcc9c6]/50">
              <div
                className="h-full bg-[#00685f] transition-all duration-200"
                style={{
                  width: `${forceProgress.total > 0 ? Math.min(100, Math.round((forceProgress.processed / forceProgress.total) * 100)) : 8}%`,
                }}
              />
            </div>
          </div>
        )}

        {forceResult && (
          <div
            className={`p-4 rounded-2xl space-y-3 ${
              forceResult.success
                ? 'bg-emerald-50/90 border border-emerald-200 text-[#0b1c30]'
                : 'bg-rose-50 border-2 border-rose-500 text-rose-950'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {forceResult.success ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 flex-1">
                <p className="text-xs sm:text-sm font-black">{forceResult.message}</p>
                <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-extrabold tabular-nums">
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-[#00685f]">
                    Dipindah: {forceResult.totalUpdated}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-[#00685f]">
                    Sudah benar: {forceResult.totalAlreadyCorrect}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-[#00685f]">
                    Siswa terverifikasi: {forceResult.verifiedStudents}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-[#00685f]">
                    Layanan terverifikasi: {forceResult.verifiedServices}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-[#bcc9c6]/60 text-[#0b1c30]">
                    Total dipindai: {forceResult.totalScanned}
                  </span>
                  {forceResult.totalNisnCopied > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-white border border-teal-200 text-teal-800">
                      Salin nis &rarr; nisn: {forceResult.totalNisnCopied}
                    </span>
                  )}
                  {forceResult.totalWriteErrors > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-rose-100 border border-rose-300 text-rose-900">
                      Gagal write: {forceResult.totalWriteErrors}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {forceResult.collectionStats.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {forceResult.collectionStats.map((st) => (
                  <span
                    key={st.collection}
                    className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold tabular-nums ${
                      st.writeErrors > 0
                        ? 'bg-rose-100 border-rose-300 text-rose-900'
                        : 'bg-white/90 border-[#bcc9c6]/50 text-[#3d4947]'
                    }`}
                  >
                    {st.collection}: {st.scanned} scan
                    {st.updated > 0 ? ` • +${st.updated} pindah` : ''}
                    {st.alreadyCorrect > 0 ? ` • ${st.alreadyCorrect} benar` : ''}
                    {st.writeErrors > 0 ? ` • ${st.writeErrors} gagal` : ''}
                  </span>
                ))}
              </div>
            )}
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
            <div
              className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                hasAuthProfileMismatch ? 'bg-rose-50 border-rose-400' : 'bg-white/70 border-white'
              }`}
            >
              <span className="text-gray-600 font-semibold">schoolId dari Auth</span>
              <span className={`font-mono font-bold text-right ${hasAuthProfileMismatch ? 'text-rose-700' : 'text-[#0b1c30]'}`}>
                {isCheckingAuthDiag ? 'Memuat...' : (authDiag?.authSchoolId || '-')}
              </span>
            </div>
            <div
              className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                hasAuthProfileMismatch ? 'bg-rose-50 border-rose-400' : 'bg-white/70 border-white'
              }`}
            >
              <span className="text-gray-600 font-semibold">schoolId dari profil user</span>
              <span className={`font-mono font-bold text-right ${hasAuthProfileMismatch ? 'text-rose-700' : 'text-[#0b1c30]'}`}>
                {accountSchoolId}
              </span>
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
              <p className="text-2xl font-black text-[#0b1c30] mt-0.5 tabular-nums">
                {isCheckingCloud && totalSchoolStudentDisplay === 0 && !cloudDiag ? 'Memuat...' : totalSchoolStudentDisplay}
              </p>
              <p className="text-[10px] text-[#3d4947]">Terverifikasi schoolId</p>
            </div>
            <div className="p-3 rounded-2xl bg-white/75 border border-white">
              <p className="text-[10px] font-bold text-gray-500 uppercase">Tampil di Dashboard</p>
              <p className="text-2xl font-black text-[#00685f] mt-0.5 tabular-nums">
                {isCheckingCloud && dashboardStudentDisplay === 0 && !cloudDiag ? 'Memuat...' : dashboardStudentDisplay}
              </p>
              <p className="text-[10px] text-[#3d4947]">
                {isAmpuFiltered ? `Sesuai ampu (dari ${totalSchoolStudentDisplay} total)` : 'Seluruh siswa sekolah'}
              </p>
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-teal-50/70 border border-teal-200/70 text-xs flex items-center justify-between gap-2">
            <span className="font-semibold text-[#3d4947] flex items-center gap-1.5">
              <Cloud className="w-4 h-4 text-[#00685f]" />
              Cloud Firestore ({accountSchoolId}):
            </span>
            <span className="font-black text-[#00685f] tabular-nums text-right">
              {isCheckingCloud ? 'Memuat...' : `${cloudDiag?.cloudStudents ?? totalSchoolStudentDisplay} siswa`}
            </span>
          </div>
          {(cloudDiag?.legacyUnassignedStudents ?? 0) > 0 && (
            <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
              +{cloudDiag?.legacyUnassignedStudents} siswa di Cloud belum punya schoolId (perlu migrasi permanen).
            </p>
          )}
        </div>

        <div className="liquid-glass p-5 rounded-3xl space-y-3">
          <div className="flex items-center gap-2 text-[#00685f]">
            <HeartHandshake className="w-5 h-5" />
            <h2 className="text-sm font-black text-[#0b1c30]">Diagnosa Layanan BK (services)</h2>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-2xl bg-white/75 border border-white">
              <p className="text-[10px] font-bold text-gray-500 uppercase">Total Sekolah</p>
              <p className="text-2xl font-black text-[#0b1c30] mt-0.5 tabular-nums">
                {isCheckingCloud && totalSchoolServiceDisplay === 0 && !cloudDiag ? 'Memuat...' : totalSchoolServiceDisplay}
              </p>
              <p className="text-[10px] text-[#3d4947]">Terverifikasi schoolId</p>
            </div>
            <div className="p-3 rounded-2xl bg-white/75 border border-white">
              <p className="text-[10px] font-bold text-gray-500 uppercase">Tampil di Dashboard</p>
              <p className="text-2xl font-black text-[#00685f] mt-0.5 tabular-nums">
                {isCheckingCloud && dashboardServiceDisplay === 0 && !cloudDiag ? 'Memuat...' : dashboardServiceDisplay}
              </p>
              <p className="text-[10px] text-[#3d4947]">
                {isAmpuFiltered ? 'Sesuai filter ampu' : 'Seluruh layanan sekolah'}
              </p>
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-teal-50/70 border border-teal-200/70 text-xs flex items-center justify-between gap-2">
            <span className="font-semibold text-[#3d4947] flex items-center gap-1.5">
              <Database className="w-4 h-4 text-[#00685f]" />
              Cloud Firestore ({accountSchoolId}):
            </span>
            <span className="font-black text-[#00685f] tabular-nums text-right">
              {isCheckingCloud ? 'Memuat...' : `${cloudDiag?.cloudServices ?? totalSchoolServiceDisplay} layanan`}
            </span>
          </div>
          {(cloudDiag?.legacyUnassignedServices ?? 0) > 0 && (
            <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
              +{cloudDiag?.legacyUnassignedServices} catatan layanan lama siap dimigrasi ke {accountSchoolId} &amp; NISN.
            </p>
          )}
          {cloudDiag?.checkedAt && (
            <p className="text-[10px] text-gray-500 text-right">
              Terakhir dicek pukul {cloudDiag.checkedAt} WIB
            </p>
          )}
        </div>
      </div>

      {/* Perbaiki Data Import Lama - Migrasi schoolId */}
      <div className={`liquid-glass-strong p-5 sm:p-6 rounded-3xl space-y-3 ${
        accountSchoolId === 'sch_20320262'
          ? 'border-2 border-[#00685f]/50 ring-2 ring-[#00685f]/15'
          : 'border border-[#00685f]/25'
      }`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-black text-[#0b1c30]">
              Perbaiki Data Import Lama - Migrasi schoolId &amp; NISN
            </h2>
            <p className="text-xs text-[#3d4947]">
              Dijalankan langsung dari browser Anda. Memindai dokumen hasil import Excel pada semua koleksi (<code className="font-mono">students</code>, <code className="font-mono">services / layanan_bk / catatan_layanan</code>, <code className="font-mono">evaluasi</code>, <code className="font-mono">tindak_lanjut</code>, <code className="font-mono">classes / rombel</code>): menyalin field <code className="font-mono font-bold">nis &rarr; nisn</code> (tanpa menghapus <code className="font-mono">nis</code> lama sebagai cadangan) serta menandai <code className="font-mono font-bold">{accountSchoolId}</code> &amp; NPSN <code className="font-mono font-bold">{activeNpsn}</code> tanpa mengubah nilai NISN atau isi catatan asli.
            </p>
          </div>
          <button
            type="button"
            disabled={isFixingImport}
            onClick={() => { void handleFixAllImportCollections(); }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#00685f] hover:bg-[#005049] disabled:opacity-50 text-white text-xs sm:text-sm font-black shadow-xs cursor-pointer shrink-0"
          >
            <Database className={`w-4 h-4 ${isFixingImport ? 'animate-spin' : ''}`} />
            <span>{isFixingImport ? 'Memigrasi Semua Koleksi...' : 'Perbaiki Data Import Lama (schoolId & NISN)'}</span>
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
          <div
            className={`p-4 rounded-2xl space-y-2.5 ${
              !fixImportResult.success || fixImportResult.verificationFailed
                ? 'bg-rose-50 border-2 border-rose-500 text-rose-950'
                : 'bg-teal-50/90 border border-teal-200 text-[#005049]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {!fixImportResult.success || fixImportResult.verificationFailed ? (
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 flex-1">
                <p className="text-xs sm:text-sm font-black">
                  {fixImportResult.message}
                </p>
                {(fixImportResult.countNisnMigrated ?? 0) > 0 && (
                  <p className="text-[11px] font-bold text-teal-800">
                    Field nis &rarr; nisn disalin pada {fixImportResult.countNisnMigrated} dokumen (field nis lama tetap disimpan sebagai cadangan).
                  </p>
                )}
                {fixImportResult.errorCode && (
                  <p className="text-[11px] font-mono font-bold text-rose-800">
                    Kode Error Firebase: {fixImportResult.errorCode}
                  </p>
                )}
              </div>
            </div>
            {fixImportResult.collectionResults.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {fixImportResult.collectionResults.map((colRes) => (
                  <span
                    key={colRes.collection}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-extrabold tabular-nums ${
                      colRes.writeErrors > 0
                        ? 'bg-rose-100 border-rose-300 text-rose-900'
                        : 'bg-white border-teal-200 text-[#0b1c30]'
                    }`}
                  >
                    {colRes.collection}: {colRes.verifiedServerCount} terverifikasi di server
                    {colRes.migrated > 0 ? ` (+${colRes.migrated} baru ditulis)` : ''}
                    {colRes.writeErrors > 0 ? ` • ${colRes.writeErrors} gagal write` : ''}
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
            placeholder="Atau ketik NPSN sekolah lama secara manual (contoh: 20320262)"
            className="flex-1 px-4 py-2.5 bg-white/85 border border-gray-300 rounded-xl text-xs font-mono font-bold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
          />
          <button
            type="button"
            disabled={isRestoring}
            onClick={() => { void handleRestoreSchool(manualRestoreNpsn.trim() || selectedRestoreTarget); }}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-black shadow-xs cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Lightbulb className="w-4 h-4" />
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
