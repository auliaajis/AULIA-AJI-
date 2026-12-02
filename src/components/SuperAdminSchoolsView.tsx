import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
  X,
  XCircle,
  Search,
  RefreshCw,
  MapPin,
  Hash
} from 'lucide-react';
import { deleteDoc, doc } from 'firebase/firestore';
import { db } from '../firebase';
import { Counselor, SchoolRequestDoc } from '../types';
import { isSuperAdmin } from '../utils/superAdminConfig';
import {
  approveSchoolRequest,
  deleteSchoolPermanently,
  formatTanggalPengajuan,
  listenToSchoolRequests,
  listenToSchoolsCollection,
  purgeTestHihuuData,
  rejectSchoolRequest
} from '../utils/firestoreSync';
import { SchoolConfig, sanitizeSchoolId } from '../utils/schoolConfig';
import { showToast } from '../utils/toast';

interface SuperAdminSchoolsViewProps {
  activeCounselor: Counselor;
}

export default function SuperAdminSchoolsView({ activeCounselor }: SuperAdminSchoolsViewProps) {
  const canAccess = isSuperAdmin(activeCounselor);

  const [activeTab, setActiveTab] = useState<'pending' | 'active' | 'rejected'>('pending');
  const [schoolRequests, setSchoolRequests] = useState<SchoolRequestDoc[]>([]);
  const [activeSchools, setActiveSchools] = useState<SchoolConfig[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isPurgingTest, setIsPurgingTest] = useState(false);

  // Modal Tolak Sekolah
  const [rejectTarget, setRejectTarget] = useState<SchoolRequestDoc | null>(null);
  const [rejectReason, setRejectReason] = useState('Data sekolah / NPSN tidak valid atau belum terverifikasi');

  // Modal Konfirmasi Hapus Sekolah Permanen
  const [deleteTargetSchool, setDeleteTargetSchool] = useState<SchoolConfig | null>(null);

  useEffect(() => {
    if (!canAccess) return;

    // Bersihkan otomatis sisa data uji coba `Smp hihuu` (NPSN 1234 / hihuhihu) jika masih ada di Firestore
    purgeTestHihuuData()
      .then((res) => {
        if (res.removedCount > 0) {
          showToast(`Berhasil membersihkan ${res.removedCount} sisa data uji coba (NPSN 1234 / hihuu).`, 'info');
        }
      })
      .catch(() => {});

    const unsubReqs = listenToSchoolRequests((list) => {
      setSchoolRequests(list);
    });
    const unsubSchools = listenToSchoolsCollection((list) => {
      setActiveSchools(list);
    });

    return () => {
      unsubReqs();
      unsubSchools();
    };
  }, [canAccess]);

  const pendingRequests = useMemo(
    () => schoolRequests.filter((r) => r.status === 'pending_school'),
    [schoolRequests]
  );

  const rejectedRequests = useMemo(
    () => schoolRequests.filter((r) => r.status === 'rejected'),
    [schoolRequests]
  );

  const filteredPending = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return pendingRequests;
    return pendingRequests.filter(
      (r) =>
        r.schoolName.toLowerCase().includes(q) ||
        r.npsn.toLowerCase().includes(q) ||
        r.requesterName.toLowerCase().includes(q) ||
        r.requesterUsername.toLowerCase().includes(q)
    );
  }, [pendingRequests, searchQuery]);

  const filteredActiveSchools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeSchools;
    return activeSchools.filter(
      (s) =>
        s.schoolName.toLowerCase().includes(q) ||
        (s.npsn && s.npsn.toLowerCase().includes(q)) ||
        (s.schoolId && s.schoolId.toLowerCase().includes(q))
    );
  }, [activeSchools, searchQuery]);

  const filteredRejected = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rejectedRequests;
    return rejectedRequests.filter(
      (r) =>
        r.schoolName.toLowerCase().includes(q) ||
        r.npsn.toLowerCase().includes(q) ||
        r.requesterName.toLowerCase().includes(q)
    );
  }, [rejectedRequests, searchQuery]);

  if (!canAccess) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center max-w-lg mx-auto my-10 shadow-xs space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-200">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="text-base font-extrabold text-[#0b1c30]">Akses Ditolak</h3>
        <p className="text-xs text-[#3d4947] leading-relaxed">
          Halaman Persetujuan Sekolah Baru hanya dapat diakses oleh Super Admin (Pemilik Utama Aplikasi).
        </p>
      </div>
    );
  }

  const handleApprove = async (req: SchoolRequestDoc) => {
    setBusyId(req.id);
    try {
      await approveSchoolRequest(req, activeCounselor.uid || activeCounselor.id, activeCounselor.name);
      showToast(
        `Sekolah "${req.schoolName}" disetujui dan akun admin @${req.requesterUsername} telah diaktifkan.`,
        'success'
      );
    } catch (err: any) {
      showToast('Gagal menyetujui sekolah: ' + (err?.message || err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    const target = rejectTarget;
    const reason = rejectReason.trim() || 'Ditolak oleh Admin Utama';
    setRejectTarget(null);
    setBusyId(target.id);
    try {
      await rejectSchoolRequest(target, reason, activeCounselor.name);
      showToast(`Pengajuan sekolah "${target.schoolName}" telah ditolak.`, 'info');
    } catch (err: any) {
      showToast('Gagal menolak pengajuan: ' + (err?.message || err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRejectedRequest = async (req: SchoolRequestDoc) => {
    setBusyId(req.id);
    try {
      await deleteDoc(doc(db, 'school_requests', req.id));
      if (req.requesterUid) {
        await deleteDoc(doc(db, 'users', req.requesterUid)).catch(() => {});
      }
      showToast(`Riwayat pengajuan "${req.schoolName}" dihapus.`, 'success');
    } catch (err: any) {
      showToast('Gagal menghapus riwayat: ' + (err?.message || err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeleteSchool = async () => {
    if (!deleteTargetSchool) return;
    const target = deleteTargetSchool;
    const sid = sanitizeSchoolId(target.schoolId || target.npsn || target.schoolName);
    setDeleteTargetSchool(null);
    setBusyId(sid);
    try {
      await deleteSchoolPermanently(sid);
      showToast(`Sekolah "${target.schoolName}" beserta seluruh akun dan datanya berhasil dihapus permanen.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus sekolah.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleManualPurgeTest = async () => {
    setIsPurgingTest(true);
    try {
      const res = await purgeTestHihuuData();
      showToast(
        res.removedCount > 0
          ? `Berhasil menghapus ${res.removedCount} dokumen uji coba (1234 / hihuu).`
          : 'Tidak ditemukan sisa data uji coba (1234 / hihuu) di Firestore.',
        'success'
      );
    } catch (err: any) {
      showToast('Gagal membersihkan data uji coba: ' + (err?.message || err), 'error');
    } finally {
      setIsPurgingTest(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#e6f4f1] border border-[#00685f]/25 text-[#00685f] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-extrabold text-[#0b1c30] tracking-tight">
                Persetujuan Sekolah Baru
              </h2>
              <span className="px-2.5 py-0.5 bg-[#00685f] text-white text-[10px] font-black rounded-full uppercase">
                Super Admin
              </span>
            </div>
            <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
              Verifikasi pengajuan sekolah baru sebelum aktif di aplikasi dan kelola daftar sekolah aktif secara terpusat.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleManualPurgeTest}
          disabled={isPurgingTest}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-all cursor-pointer self-start lg:self-center disabled:opacity-50"
        >
          {isPurgingTest ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
          <span>Bersihkan Data Uji (1234 / Hihuu)</span>
        </button>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-amber-200/80 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800/80">Menunggu Verifikasi</p>
            <p className="text-2xl font-black text-[#0b1c30] mt-1">{pendingRequests.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#00685f]">Sekolah Aktif</p>
            <p className="text-2xl font-black text-[#0b1c30] mt-1">{activeSchools.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#e6f4f1] border border-[#00685f]/20 text-[#00685f] flex items-center justify-center">
            <Building2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-rose-200/60 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Ditolak</p>
            <p className="text-2xl font-black text-[#0b1c30] mt-1">{rejectedRequests.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
            <XCircle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Tabs & Search */}
      <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 p-5 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center bg-gray-100 p-1.5 rounded-2xl self-start flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'pending'
                  ? 'bg-[#00685f] text-white shadow-2xs'
                  : 'text-[#3d4947] hover:text-[#0b1c30]'
              }`}
            >
              <span>Menunggu Persetujuan</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                  activeTab === 'pending'
                    ? 'bg-amber-400 text-amber-950'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {pendingRequests.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('active')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'active'
                  ? 'bg-[#00685f] text-white shadow-2xs'
                  : 'text-[#3d4947] hover:text-[#0b1c30]'
              }`}
            >
              <span>Sekolah Aktif</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                  activeTab === 'active' ? 'bg-white/25 text-white' : 'bg-[#e6f4f1] text-[#00685f]'
                }`}
              >
                {activeSchools.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('rejected')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'rejected'
                  ? 'bg-[#00685f] text-white shadow-2xs'
                  : 'text-[#3d4947] hover:text-[#0b1c30]'
              }`}
            >
              <span>Ditolak</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                  activeTab === 'rejected' ? 'bg-white/25 text-white' : 'bg-rose-100 text-rose-800'
                }`}
              >
                {rejectedRequests.length}
              </span>
            </button>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama sekolah, NPSN, atau pendaftar..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
            />
          </div>
        </div>

        {/* TAB 1: MENUNGGU PERSETUJUAN */}
        {activeTab === 'pending' && (
          <div className="space-y-3">
            {filteredPending.length === 0 ? (
              <div className="p-8 text-center bg-[#f8faf9] border border-dashed border-[#bcc9c6] rounded-2xl space-y-1.5">
                <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
                <p className="text-xs font-extrabold text-[#0b1c30]">
                  Tidak ada pengajuan sekolah baru yang menunggu verifikasi
                </p>
                <p className="text-[11px] text-[#3d4947]">
                  Semua pengajuan pendaftaran sekolah dari halaman registrasi akan muncul otomatis di sini.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100 border border-[#bcc9c6]/40 rounded-2xl overflow-hidden">
                {filteredPending.map((req) => {
                  const isBusy = busyId === req.id;
                  return (
                    <div
                      key={req.id}
                      className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-amber-50/25 transition-colors"
                    >
                      <div className="space-y-2 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-extrabold text-[#0b1c30]">{req.schoolName}</h4>
                          <span className="px-2 py-0.5 bg-amber-100 text-amber-900 border border-amber-200 rounded-full text-[10px] font-black">
                            pending_school
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#e6f4f1] text-[#00685f] rounded-lg text-[10px] font-mono font-bold">
                            <Hash className="w-3 h-3" />
                            NPSN: {req.npsn}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-[#3d4947]">
                          <div className="flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-[#00685f] shrink-0" />
                            <span>
                              Pendaftar: <strong className="text-[#0b1c30]">{req.requesterName}</strong>
                            </span>
                          </div>
                          <div>
                            NIP: <strong className="font-mono text-[#0b1c30]">{req.requesterNip || '-'}</strong>
                          </div>
                          <div>
                            Username: <strong className="font-mono text-[#00685f]">@{req.requesterUsername}</strong>
                            {req.requesterEmail ? ` • ${req.requesterEmail}` : ''}
                          </div>
                          <div>
                            Tanggal Daftar: <strong className="text-[#0b1c30]">{formatTanggalPengajuan(req.createdAt)}</strong>
                          </div>
                        </div>

                        {req.schoolAddress && (
                          <p className="text-[11px] text-gray-500 flex items-center gap-1">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span>{req.schoolAddress}</span>
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectReason('Data sekolah / NPSN tidak valid atau belum terverifikasi');
                            setRejectTarget(req);
                          }}
                          className="px-3.5 py-2 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Tolak</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApprove(req)}
                          className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {isBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                          <span>Setujui</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: SEKOLAH AKTIF */}
        {activeTab === 'active' && (
          <div className="divide-y divide-gray-100 border border-[#bcc9c6]/40 rounded-2xl overflow-hidden">
            {filteredActiveSchools.map((s) => {
              const sid = sanitizeSchoolId(s.schoolId || s.npsn || s.schoolName);
              const isPrimaryOwnerSchool = sid === 'sch_20320123';
              const isBusy = busyId === sid;
              return (
                <div
                  key={sid}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50/70 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-xs sm:text-sm font-extrabold text-[#0b1c30]">{s.schoolName}</h4>
                      <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-full text-[10px] font-bold">
                        Aktif
                      </span>
                      {isPrimaryOwnerSchool && (
                        <span className="px-2 py-0.5 bg-purple-100 text-purple-800 border border-purple-200 rounded-full text-[10px] font-bold">
                          Sekolah Utama
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#3d4947] font-mono">
                      NPSN: {s.npsn || '-'} • ID: {sid} • Kode: {s.schoolCode || '-'}
                    </p>
                    {s.schoolAddress && (
                      <p className="text-[11px] text-gray-500 truncate">{s.schoolAddress}</p>
                    )}
                  </div>

                  {!isPrimaryOwnerSchool && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setDeleteTargetSchool(s)}
                      className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 self-end sm:self-center shrink-0 disabled:opacity-50"
                    >
                      {isBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      <span>Hapus Sekolah</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: RIWAYAT DITOLAK */}
        {activeTab === 'rejected' && (
          <div className="space-y-3">
            {filteredRejected.length === 0 ? (
              <div className="p-8 text-center bg-[#f8faf9] border border-dashed border-[#bcc9c6] rounded-2xl">
                <p className="text-xs font-bold text-[#3d4947]">Belum ada pengajuan sekolah yang ditolak.</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100 border border-rose-200/60 rounded-2xl overflow-hidden">
                {filteredRejected.map((req) => {
                  const isBusy = busyId === req.id;
                  return (
                    <div
                      key={req.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-rose-50/20"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-xs sm:text-sm font-extrabold text-[#0b1c30]">{req.schoolName}</h4>
                          <span className="px-2 py-0.5 bg-rose-100 text-rose-800 rounded-full text-[10px] font-bold">
                            Ditolak
                          </span>
                          <span className="text-[11px] font-mono text-gray-600">NPSN: {req.npsn}</span>
                        </div>
                        <p className="text-[11px] text-[#3d4947]">
                          Pendaftar: <strong>{req.requesterName}</strong> (@{req.requesterUsername})
                        </p>
                        <p className="text-[11px] text-rose-700 font-medium">
                          Alasan: {req.rejectionReason || 'Ditolak oleh Admin Utama'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteRejectedRequest(req)}
                          className="px-3 py-1.5 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApprove(req)}
                          className="px-3.5 py-1.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1 disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Setujui</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal Alasan Penolakan Sekolah */}
      {rejectTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#bcc9c6]/40 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h3 className="font-extrabold text-sm text-[#0b1c30]">Tolak Pengajuan Sekolah</h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#3d4947]">
              Anda akan menolak pendaftaran sekolah <strong>{rejectTarget.schoolName}</strong> (NPSN: {rejectTarget.npsn}) atas nama <strong>{rejectTarget.requesterName}</strong>.
            </p>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-gray-700 block">Alasan Penolakan</label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Tolak Pengajuan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Sekolah Permanen */}
      {deleteTargetSchool && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-rose-200 space-y-4">
            <div className="flex items-center gap-2.5 text-rose-700">
              <div className="p-2 bg-rose-50 rounded-xl border border-rose-200">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm text-[#0b1c30]">Hapus Sekolah Permanen?</h3>
                <p className="text-[11px] text-rose-700 font-semibold">Tindakan ini tidak dapat dibatalkan</p>
              </div>
            </div>
            <p className="text-xs text-[#3d4947] leading-relaxed">
              Sekolah <strong>{deleteTargetSchool.schoolName}</strong> (NPSN: {deleteTargetSchool.npsn || '-'}) beserta seluruh akun guru, data siswa, dan catatan pelanggaran di dalamnya akan dihapus permanen dari Firestore.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setDeleteTargetSchool(null)}
                className="px-4 py-2 border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteSchool}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Ya, Hapus Permanen</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
