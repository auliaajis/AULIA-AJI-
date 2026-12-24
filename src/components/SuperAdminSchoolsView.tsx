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
  UserCheck,
  UserCog,
  Users,
  X,
  XCircle,
  Search,
  RefreshCw,
  MapPin,
  GraduationCap,
  Lock,
  Pencil,
  Wrench,
  ArrowRightLeft
} from 'lucide-react';
import { deleteDoc, doc } from 'firebase/firestore';
import { db } from '../firebase';
import { Counselor, SchoolRequestDoc } from '../types';
import { isSuperAdmin, isSuperAdminIdentity } from '../utils/superAdminConfig';
import { getNormalizedRole, getRoleDisplayLabel } from '../utils/accessControl';
import { normalizeUsername } from '../utils/passwordAuth';
import {
  approveSchoolRequest,
  deleteSchoolPermanently,
  fetchSchoolStudentCounts,
  formatTanggalPengajuan,
  GlobalSchoolRecord,
  listenToActiveSchoolsDetailed,
  listenToAllUsersGlobal,
  listenToSchoolRequests,
  purgeTestHihuuData,
  rejectSchoolRequest,
  replaceSchoolAdmin,
  superAdminMergeSusukanAndFixAdmins,
  superAdminMoveSchoolUser,
  superAdminUpdateSchoolIdentity,
  toggleSchoolUserActive,
  UserAccountDoc
} from '../utils/firestoreSync';
import { SchoolConfig, sanitizeSchoolId, isDeprecatedSusukanEntry } from '../utils/schoolConfig';
import { showToast } from '../utils/toast';

interface SuperAdminSchoolsViewProps {
  activeCounselor: Counselor;
}

type SuperAdminTab = 'all' | 'pending' | 'admins' | 'rejected';

interface UnifiedSchoolRow {
  rowKey: string;
  schoolId: string;
  schoolName: string;
  npsn: string;
  studentCount: number | null;
  adminName: string;
  adminUsername?: string;
  status: 'active' | 'pending' | 'rejected';
  registeredAt: any;
  schoolConfig?: GlobalSchoolRecord;
  requestDoc?: SchoolRequestDoc;
}

export default function SuperAdminSchoolsView({ activeCounselor }: SuperAdminSchoolsViewProps) {
  const canAccess = isSuperAdmin(activeCounselor);

  const [activeTab, setActiveTab] = useState<SuperAdminTab>('all');
  const [schoolRequests, setSchoolRequests] = useState<SchoolRequestDoc[]>([]);
  const [activeSchools, setActiveSchools] = useState<GlobalSchoolRecord[]>([]);
  const [globalUsers, setGlobalUsers] = useState<UserAccountDoc[]>([]);
  const [studentCounts, setStudentCounts] = useState<Record<string, number>>({});
  const [loadingCounts, setLoadingCounts] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isPurgingTest, setIsPurgingTest] = useState(false);

  // Modal Tolak Sekolah
  const [rejectTarget, setRejectTarget] = useState<SchoolRequestDoc | null>(null);
  const [rejectReason, setRejectReason] = useState('Data sekolah / NPSN tidak valid atau belum terverifikasi');

  // Modal Konfirmasi 2-Langkah Hapus Sekolah Permanen
  const [deleteTargetSchool, setDeleteTargetSchool] = useState<SchoolConfig | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');

  // Modal Ganti Admin Sekolah
  const [replaceAdminSchool, setReplaceAdminSchool] = useState<GlobalSchoolRecord | null>(null);
  const [selectedNewAdminUid, setSelectedNewAdminUid] = useState('');
  const [oldAdminAction, setOldAdminAction] = useState<'demote' | 'deactivate'>('demote');
  const [isReplacingAdmin, setIsReplacingAdmin] = useState(false);

  // Modal Edit Identitas Sekolah (Khusus Super Admin)
  const [editSchoolTarget, setEditSchoolTarget] = useState<GlobalSchoolRecord | null>(null);
  const [editSchoolName, setEditSchoolName] = useState('');
  const [editSchoolNpsn, setEditSchoolNpsn] = useState('');
  const [editSchoolConfirmStep, setEditSchoolConfirmStep] = useState<1 | 2>(1);
  const [isSavingSchoolEdit, setIsSavingSchoolEdit] = useState(false);

  // Modal Peleburan Sekolah Duplikat Susukan & Perbaikan Admin (aulia & tejoasmara)
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [isRunningMerge, setIsRunningMerge] = useState(false);

  // Modal Pindah Sekolah Akun (Admin Sekolah / Guru BK -> 1 schoolId)
  const [moveUserTarget, setMoveUserTarget] = useState<UserAccountDoc | null>(null);
  const [moveTargetSchoolId, setMoveTargetSchoolId] = useState('');
  const [moveTargetRole, setMoveTargetRole] = useState<'ADMIN_SEKOLAH' | 'GURU_BK'>('GURU_BK');
  const [isMovingUser, setIsMovingUser] = useState(false);

  useEffect(() => {
    if (!canAccess) return;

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
    const unsubSchools = listenToActiveSchoolsDetailed((list) => {
      setActiveSchools(list);
    });
    const unsubUsers = listenToAllUsersGlobal((list) => {
      setGlobalUsers(list);
    });

    return () => {
      unsubReqs();
      unsubSchools();
      unsubUsers();
    };
  }, [canAccess]);

  // Ambil hanya AGREGAT jumlah siswa per sekolah aktif (tanpa membaca detail profil/konseling siswa)
  useEffect(() => {
    if (!canAccess || activeSchools.length === 0) return;
    let cancelled = false;
    setLoadingCounts(true);
    const ids = activeSchools.map((s) => sanitizeSchoolId(s.schoolId || s.npsn || s.schoolName));
    fetchSchoolStudentCounts(ids)
      .then((counts) => {
        if (!cancelled) setStudentCounts(counts);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingCounts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canAccess, activeSchools]);

  const pendingRequests = useMemo(
    () => schoolRequests.filter((r) => r.status === 'pending_school' || r.status === 'pending'),
    [schoolRequests]
  );

  const rejectedRequests = useMemo(
    () => schoolRequests.filter((r) => r.status === 'rejected'),
    [schoolRequests]
  );

  // Kelompokkan user per sekolah (Admin Sekolah & Guru BK)
  const usersBySchool = useMemo(() => {
    const map: Record<string, { admins: UserAccountDoc[]; teachers: UserAccountDoc[]; all: UserAccountDoc[] }> = {};
    globalUsers.forEach((u) => {
      const sid = u.schoolId ? sanitizeSchoolId(u.schoolId) : '';
      if (!sid) return;
      if (!map[sid]) map[sid] = { admins: [], teachers: [], all: [] };
      const st = String(u.status || u.approvalStatus || '').toLowerCase();
      if (st === 'rejected' || u.isDeleted === true) return;

      const norm = getNormalizedRole(u as any);
      const isPrimarySuperAdminUser = isSuperAdminIdentity({
        uid: u.uid || u.id,
        email: u.email,
        authEmail: u.authEmail,
        username: u.username,
        role: u.role,
      });

      if (norm === 'ADMIN_SEKOLAH' || (norm === 'SUPER_ADMIN' && Boolean(sid)) || isPrimarySuperAdminUser) {
        // Hindari duplikasi tampilan jika akun aulia & auliasasongko12 sama-sama tercatat di sekolah yang sama
        const existingSaIdx = map[sid].admins.findIndex((existingAdm) =>
          isSuperAdminIdentity({
            uid: existingAdm.uid || existingAdm.id,
            email: existingAdm.email,
            authEmail: existingAdm.authEmail,
            username: existingAdm.username,
            role: existingAdm.role,
          })
        );
        if (isPrimarySuperAdminUser && existingSaIdx >= 0) {
          const currentUsername = normalizeUsername(u.username || '');
          const existingUsername = normalizeUsername(map[sid].admins[existingSaIdx]?.username || '');
          if (currentUsername === 'aulia' && existingUsername !== 'aulia') {
            map[sid].admins[existingSaIdx] = u;
          }
          return;
        }
        map[sid].admins.push(u);
        map[sid].all.push(u);
      } else if (u.isApproved === true && st !== 'pending') {
        map[sid].teachers.push(u);
        map[sid].all.push(u);
      }
    });

    // Urutkan admin: utamakan admin non-pending, username 'aulia', atau nama alfabetis
    Object.values(map).forEach((group) => {
      group.admins.sort((a, b) => {
        const aIsAulia = normalizeUsername(a.username || '') === 'aulia' ? 0 : 1;
        const bIsAulia = normalizeUsername(b.username || '') === 'aulia' ? 0 : 1;
        if (aIsAulia !== bIsAulia) return aIsAulia - bIsAulia;
        const aSa = isSuperAdminIdentity(a as any) ? 1 : 0;
        const bSa = isSuperAdminIdentity(b as any) ? 1 : 0;
        if (aSa !== bSa) return aSa - bSa;
        return String(a.name || a.username || '').localeCompare(String(b.name || b.username || ''));
      });
    });

    return map;
  }, [globalUsers]);

  // Statistik Global
  const totalStudentsGlobal = useMemo(
    () => Object.values(studentCounts).reduce((sum, n) => sum + (Number(n) || 0), 0),
    [studentCounts]
  );

  const totalGuruBkGlobal = useMemo(() => {
    let seenPrimarySuperAdmin = false;
    return globalUsers.filter((u) => {
      const st = String(u.status || u.approvalStatus || '').toLowerCase();
      const isOk =
        u.isDeleted !== true &&
        u.isApproved === true &&
        u.isActive !== false &&
        u.isBlocked !== true &&
        st !== 'pending' &&
        st !== 'rejected';
      if (!isOk) return false;
      const isPrimarySa = isSuperAdminIdentity({
        uid: u.uid || u.id,
        email: u.email,
        authEmail: u.authEmail,
        username: u.username,
        role: u.role,
      });
      if (isPrimarySa) {
        if (seenPrimarySuperAdmin) return false;
        seenPrimarySuperAdmin = true;
      }
      return true;
    }).length;
  }, [globalUsers]);

  // Gabungan Daftar Semua Sekolah (Aktif + Menunggu + Ditolak)
  const unifiedSchools = useMemo<UnifiedSchoolRow[]>(() => {
    const rows: UnifiedSchoolRow[] = [];
    const activeIds = new Set<string>();

    activeSchools.forEach((s) => {
      const sid = sanitizeSchoolId(s.schoolId || s.npsn || s.schoolName);
      activeIds.add(sid);
      const schoolUsers = usersBySchool[sid];
      const activeAdmin =
        schoolUsers?.admins.find((a) => a.isActive !== false && a.isBlocked !== true) ||
        schoolUsers?.admins[0];

      rows.push({
        rowKey: `active_${sid}`,
        schoolId: sid,
        schoolName: s.schoolName,
        npsn: s.npsn || '-',
        studentCount: studentCounts[sid] ?? 0,
        adminName: activeAdmin?.name || activeAdmin?.displayName || s.koordinatorBkName || 'Belum Ada Admin',
        adminUsername: activeAdmin?.username,
        status: 'active',
        registeredAt: s.createdAt || s.approvedAt,
        schoolConfig: s
      });
    });

    pendingRequests.forEach((req) => {
      const sid = sanitizeSchoolId(req.schoolId || req.npsn || req.schoolName);
      rows.push({
        rowKey: `pending_${req.id}`,
        schoolId: sid,
        schoolName: req.schoolName,
        npsn: req.npsn || '-',
        studentCount: null,
        adminName: req.requesterName || '-',
        adminUsername: req.requesterUsername,
        status: 'pending',
        registeredAt: req.createdAt,
        requestDoc: req
      });
    });

    rejectedRequests.forEach((req) => {
      const sid = sanitizeSchoolId(req.schoolId || req.npsn || req.schoolName);
      if (activeIds.has(sid)) return;
      rows.push({
        rowKey: `rejected_${req.id}`,
        schoolId: sid,
        schoolName: req.schoolName,
        npsn: req.npsn || '-',
        studentCount: null,
        adminName: req.requesterName || '-',
        adminUsername: req.requesterUsername,
        status: 'rejected',
        registeredAt: req.createdAt,
        requestDoc: req
      });
    });

    return rows;
  }, [activeSchools, pendingRequests, rejectedRequests, usersBySchool, studentCounts]);

  const filteredUnifiedSchools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return unifiedSchools;
    return unifiedSchools.filter(
      (r) =>
        r.schoolName.toLowerCase().includes(q) ||
        r.npsn.toLowerCase().includes(q) ||
        r.adminName.toLowerCase().includes(q) ||
        r.schoolId.toLowerCase().includes(q)
    );
  }, [unifiedSchools, searchQuery]);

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
          Dashboard Super Admin hanya dapat diakses oleh pemilik utama aplikasi yang terdaftar di konfigurasi sistem.
        </p>
      </div>
    );
  }

  const handleApprove = async (req: SchoolRequestDoc) => {
    setBusyId(req.id);
    try {
      await approveSchoolRequest(req, activeCounselor.uid || activeCounselor.id, activeCounselor.name);
      showToast(
        `Sekolah "${req.schoolName}" disetujui dan pendaftar @${req.requesterUsername} aktif sebagai ADMIN SEKOLAH.`,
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
    const reason = rejectReason.trim() || 'Ditolak oleh Super Admin';
    setRejectTarget(null);
    setBusyId(target.id);
    try {
      await rejectSchoolRequest(target, reason, activeCounselor.name);
      showToast(`Pengajuan sekolah "${target.schoolName}" ditolak dan akun tidak dapat login.`, 'info');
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

  const openDeleteModal = (school: SchoolConfig) => {
    setDeleteTargetSchool(school);
    setDeleteStep(1);
    setDeleteConfirmName('');
  };

  const handleConfirmDeleteSchool = async () => {
    if (!deleteTargetSchool) return;
    if (deleteConfirmName.trim() !== deleteTargetSchool.schoolName.trim()) {
      showToast('Ketik nama sekolah persis seperti yang ditampilkan untuk mengonfirmasi penghapusan.', 'error');
      return;
    }
    const target = deleteTargetSchool;
    const sid = sanitizeSchoolId(target.schoolId || target.npsn || target.schoolName);
    setDeleteTargetSchool(null);
    setDeleteStep(1);
    setDeleteConfirmName('');
    setBusyId(sid);
    try {
      const res = await deleteSchoolPermanently(sid);
      showToast(
        `Sekolah "${target.schoolName}" beserta seluruh akun dan datanya dihapus permanen (${res.deletedDocs} dokumen).`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus sekolah.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openReplaceAdminModal = (school: GlobalSchoolRecord) => {
    const sid = sanitizeSchoolId(school.schoolId || school.npsn || school.schoolName);
    const group = usersBySchool[sid];
    const firstTeacher = group?.teachers.find((t) => t.isActive !== false && t.isBlocked !== true) || group?.teachers[0];
    setReplaceAdminSchool(school);
    setSelectedNewAdminUid(firstTeacher?.uid || firstTeacher?.id || '');
    setOldAdminAction('demote');
  };

  const handleConfirmReplaceAdmin = async () => {
    if (!replaceAdminSchool || !selectedNewAdminUid) {
      showToast('Pilih guru BK yang akan dijadikan Admin Sekolah baru.', 'error');
      return;
    }
    const sid = sanitizeSchoolId(replaceAdminSchool.schoolId || replaceAdminSchool.npsn || replaceAdminSchool.schoolName);
    setIsReplacingAdmin(true);
    try {
      await replaceSchoolAdmin({
        schoolId: sid,
        newAdminUid: selectedNewAdminUid,
        oldAdminAction,
        actorUid: activeCounselor.uid || activeCounselor.id
      });
      showToast(`Admin Sekolah untuk "${replaceAdminSchool.schoolName}" berhasil diperbarui.`, 'success');
      setReplaceAdminSchool(null);
    } catch (err: any) {
      showToast('Gagal mengganti Admin Sekolah: ' + (err?.message || err), 'error');
    } finally {
      setIsReplacingAdmin(false);
    }
  };

  const handleToggleAdminStatus = async (userDoc: UserAccountDoc, sid: string) => {
    const uid = userDoc.uid || userDoc.id || '';
    if (!uid) return;
    const currentlyActive = userDoc.isActive !== false && userDoc.isBlocked !== true;
    setBusyId(uid);
    try {
      await toggleSchoolUserActive({ uid, schoolId: sid, makeActive: !currentlyActive });
      showToast(
        currentlyActive
          ? `Akun ${userDoc.name || userDoc.username} dinonaktifkan.`
          : `Akun ${userDoc.name || userDoc.username} diaktifkan kembali.`,
        'success'
      );
    } catch (err: any) {
      showToast('Gagal memperbarui status akun: ' + (err?.message || err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  // Deteksi apakah ada sekolah duplikat 20320123 / sch_20320123, data tertimpa, atau admin sekolah belum sesuai
  const susukanRecord = useMemo(
    () => activeSchools.find((s) => sanitizeSchoolId(s.schoolId) === 'sch_20320262'),
    [activeSchools]
  );
  const oldSusukanRecord = useMemo(
    () =>
      activeSchools.find(
        (s) =>
          sanitizeSchoolId(s.schoolId) === 'sch_20320123' ||
          String(s.npsn || '').replace(/[^0-9]/g, '') === '20320123' ||
          isDeprecatedSusukanEntry(s)
      ),
    [activeSchools]
  );
  const suruhRecord = useMemo(
    () => activeSchools.find((s) => sanitizeSchoolId(s.schoolId) === 'sch_20320280'),
    [activeSchools]
  );
  const isSusukanOverwritten = useMemo(() => {
    if (!susukanRecord) return false;
    const npsn = String(susukanRecord.npsn || '').replace(/[^0-9]/g, '').trim();
    const name = String(susukanRecord.schoolName || '').toLowerCase();
    return npsn !== '20320262' || name.includes('suruh') || !name.includes('susukan');
  }, [susukanRecord]);

  const tejoUser = useMemo(
    () =>
      globalUsers.find((u) => {
        const uNorm = normalizeUsername(u.username || '');
        const nLow = String(u.name || u.displayName || '').toLowerCase();
        return uNorm === 'tejoasmara' || nLow.includes('tejo asmara');
      }),
    [globalUsers]
  );

  const tejoOnWrongSchool = useMemo(() => {
    if (!tejoUser) return false;
    const sid = sanitizeSchoolId(tejoUser.schoolId || '');
    const roleNorm = getNormalizedRole(tejoUser as any);
    return sid !== 'sch_20320280' || roleNorm !== 'ADMIN_SEKOLAH';
  }, [tejoUser]);

  const susukanMissingAdmin = useMemo(() => {
    const admins = usersBySchool['sch_20320262']?.admins || [];
    const coord = String(susukanRecord?.koordinatorBkName || '').toLowerCase();
    return admins.length === 0 || coord.includes('belum ada');
  }, [usersBySchool, susukanRecord]);

  const suruhMissingAdmin = useMemo(() => {
    if (!tejoUser) return false;
    const admins = usersBySchool['sch_20320280']?.admins || [];
    const coord = String(suruhRecord?.koordinatorBkName || '').toLowerCase();
    return admins.length === 0 || coord.includes('belum ada');
  }, [usersBySchool, suruhRecord, tejoUser]);

  const hasDuplicateSusukan = Boolean(oldSusukanRecord);
  const needsMergeOrAdminFix =
    hasDuplicateSusukan ||
    isSusukanOverwritten ||
    !suruhRecord ||
    tejoOnWrongSchool ||
    susukanMissingAdmin ||
    suruhMissingAdmin;

  const handleConfirmMergeAndFixAdmins = async () => {
    setIsRunningMerge(true);
    try {
      const res = await superAdminMergeSusukanAndFixAdmins({
        actorUid: activeCounselor.uid || activeCounselor.id,
      });
      setShowMergeModal(false);
      const counts = await fetchSchoolStudentCounts(['sch_20320262', 'sch_20320280']);
      setStudentCounts(counts);
      showToast(
        `Berhasil! SMP Negeri 2 Susukan (${res.survivingStudentsCount} siswa, ${res.dedupedRemovedCount} duplikat dilebur, Admin: aulia) & SMP Negeri 3 Suruh (${counts['sch_20320280'] ?? 0} siswa, Admin: ${res.movedTejoToSuruh ? '@tejoasmara' : 'terpisah'}).`,
        'success'
      );
    } catch (err: any) {
      showToast('Gagal melebur data sekolah: ' + (err?.message || err), 'error');
    } finally {
      setIsRunningMerge(false);
    }
  };

  const openMoveUserModal = (userDoc: UserAccountDoc, currentSid: string) => {
    const otherSchool = activeSchools.find(
      (s) => sanitizeSchoolId(s.schoolId || s.npsn) !== currentSid && sanitizeSchoolId(s.schoolId || s.npsn) !== 'sch_20320123'
    );
    const defaultTarget = otherSchool
      ? sanitizeSchoolId(otherSchool.schoolId || otherSchool.npsn)
      : (currentSid === 'sch_20320262' ? 'sch_20320280' : 'sch_20320262');
    const norm = getNormalizedRole(userDoc as any);
    setMoveUserTarget(userDoc);
    setMoveTargetSchoolId(defaultTarget);
    setMoveTargetRole(norm === 'ADMIN_SEKOLAH' ? 'ADMIN_SEKOLAH' : 'GURU_BK');
  };

  const handleConfirmMoveUser = async () => {
    if (!moveUserTarget || !moveTargetSchoolId) return;
    const uid = moveUserTarget.uid || moveUserTarget.id || '';
    if (!uid) return;
    setIsMovingUser(true);
    try {
      await superAdminMoveSchoolUser({
        uid,
        targetSchoolId: moveTargetSchoolId,
        newRole: moveTargetRole,
        actorUid: activeCounselor.uid || activeCounselor.id,
      });
      const counts = await fetchSchoolStudentCounts(
        activeSchools.map((s) => sanitizeSchoolId(s.schoolId || s.npsn || s.schoolName))
      );
      setStudentCounts(counts);
      showToast(
        `Akun ${moveUserTarget.name || moveUserTarget.username} dipindahkan ke ${moveTargetSchoolId} (${moveTargetRole === 'ADMIN_SEKOLAH' ? 'Admin Sekolah' : 'Guru BK'}).`,
        'success'
      );
      setMoveUserTarget(null);
    } catch (err: any) {
      showToast('Gagal memindahkan akun: ' + (err?.message || err), 'error');
    } finally {
      setIsMovingUser(false);
    }
  };

  const openEditSchoolModal = (school: GlobalSchoolRecord) => {
    setEditSchoolTarget(school);
    setEditSchoolName(school.schoolName || '');
    setEditSchoolNpsn(String(school.npsn || '').replace(/[^0-9]/g, ''));
    setEditSchoolConfirmStep(1);
  };

  const handleSaveSchoolEdit = async () => {
    if (!editSchoolTarget) return;
    const cleanName = editSchoolName.trim();
    const cleanNpsn = editSchoolNpsn.replace(/[^0-9]/g, '').trim();
    if (!cleanName || cleanNpsn.length < 6) {
      showToast('Nama sekolah dan NPSN (minimal 6 digit angka) wajib diisi.', 'error');
      return;
    }
    if (editSchoolConfirmStep === 1) {
      setEditSchoolConfirmStep(2);
      return;
    }
    setIsSavingSchoolEdit(true);
    try {
      await superAdminUpdateSchoolIdentity({
        schoolId: editSchoolTarget.schoolId,
        schoolName: cleanName,
        npsn: cleanNpsn
      });
      setEditSchoolTarget(null);
      setEditSchoolConfirmStep(1);
      showToast(`Identitas sekolah "${cleanName}" (NPSN ${cleanNpsn}) berhasil diperbarui.`, 'success');
    } catch (err: any) {
      showToast('Gagal memperbarui identitas sekolah: ' + (err?.message || err), 'error');
    } finally {
      setIsSavingSchoolEdit(false);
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

  const renderStatusBadge = (status: 'active' | 'pending' | 'rejected') => {
    if (status === 'active') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Aktif</span>
        </span>
      );
    }
    if (status === 'pending') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-700">
          <Clock className="w-3.5 h-3.5" />
          <span>Menunggu</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700">
        <XCircle className="w-3.5 h-3.5" />
        <span>Ditolak</span>
      </span>
    );
  };

  const replaceCandidates = useMemo(() => {
    if (!replaceAdminSchool) return [];
    const sid = sanitizeSchoolId(replaceAdminSchool.schoolId || replaceAdminSchool.npsn || replaceAdminSchool.schoolName);
    const group = usersBySchool[sid];
    return (group?.all || []).filter((u) => {
      const norm = getNormalizedRole(u as any);
      return norm === 'GURU_BK';
    });
  }, [replaceAdminSchool, usersBySchool]);

  return (
    <div className="space-y-6 pb-10">
      {/* Header Banner */}
      <div className="liquid-glass rounded-3xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-teal-500/12 border border-white/75 text-[#00685f] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-[#0b1c30] tracking-tight">
              Dashboard Super Admin
            </h2>
            <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
              Kelola seluruh sekolah terdaftar, persetujuan sekolah baru, dan penunjukan Admin Sekolah secara global. Data konseling siswa tetap terisolasi per sekolah.
            </p>
            <div className="mt-1.5 flex items-center gap-2 text-xs text-[#3d4947]">
              <span className="font-bold text-[#00685f]">{getRoleDisplayLabel(activeCounselor)}</span>
              <span aria-hidden="true">·</span>
              <span>Akses Lintas Sekolah</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Lock className="w-3 h-3 text-[#00685f]" />
                Hanya Statistik Agregat Siswa
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleManualPurgeTest}
          disabled={isPurgingTest}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-50/85 hover:bg-rose-100/90 backdrop-blur-sm text-rose-700 border border-rose-200/80 rounded-xl text-xs font-bold transition-all cursor-pointer self-start lg:self-center whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {isPurgingTest ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
          <span>Bersihkan Data Uji (1234 / Hihuu)</span>
        </button>
      </div>

      {/* Peringatan Otomatis & Tombol Peleburan Sekolah Duplikat / Perbaikan Admin */}
      {needsMergeOrAdminFix && (
        <div
          className={`rounded-2xl border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            hasDuplicateSusukan || isSusukanOverwritten || tejoOnWrongSchool ? 'bg-[#FFF0EB]' : 'bg-[#FFFBEB]'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white border-[1.6px] border-[#141418] text-[#DC2626] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-[#141418]">
                {hasDuplicateSusukan
                  ? 'Terdeteksi Sekolah Duplikat Susukan (NPSN 20320123)'
                  : tejoOnWrongSchool || susukanMissingAdmin || suruhMissingAdmin
                    ? 'Penugasan Admin Sekolah Belum Sesuai'
                    : 'Sinkronisasi Data SMP Negeri 2 Susukan & SMP Negeri 3 Suruh'}
              </h3>
              <p className="text-xs text-[#3d4947] mt-0.5 leading-relaxed">
                Lebur <strong className="font-mono">sch_20320123</strong> ke <strong className="font-mono">sch_20320262</strong> (tetap 194 siswa, 0 data hilang), tetapkan <strong>@aulia</strong> sebagai Admin Susukan (<strong className="font-mono">20320262</strong>), dan pindahkan <strong>Tejo Asmara (@tejoasmara)</strong> sebagai Admin SMP Negeri 3 Suruh (<strong className="font-mono">20320280</strong>, 0 siswa).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowMergeModal(true)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#FFC224] hover:bg-[#f5b614] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] rounded-xl text-xs font-extrabold cursor-pointer whitespace-nowrap shrink-0 active:translate-y-[1px] active:shadow-none"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>Lebur Data &amp; Betulkan Admin</span>
          </button>
        </div>
      )}

      {/* Statistik Global */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="liquid-tile-emerald rounded-3xl p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-[#3d4947]">Total Sekolah Aktif</p>
            <p className="text-2xl font-extrabold text-[#0b1c30] mt-1 tabular-nums">{activeSchools.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-white/65 border border-white/80 text-[#00685f] flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
        </div>

        <div className="liquid-tile-blue rounded-3xl p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-[#3d4947]">Total Siswa Semua Sekolah</p>
            <p className="text-2xl font-extrabold text-[#0b1c30] mt-1 tabular-nums">
              {loadingCounts && totalStudentsGlobal === 0 ? '...' : totalStudentsGlobal.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-white/65 border border-white/80 text-[#00685f] flex items-center justify-center shrink-0">
            <GraduationCap className="w-5 h-5" />
          </div>
        </div>

        <div className="liquid-tile-purple rounded-3xl p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-[#3d4947]">Total Guru BK</p>
            <p className="text-2xl font-extrabold text-[#0b1c30] mt-1 tabular-nums">
              {totalGuruBkGlobal.toLocaleString('id-ID')}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-white/65 border border-white/80 text-[#00685f] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="liquid-tile-rose rounded-3xl p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-amber-900">Menunggu Persetujuan</p>
            <p className="text-2xl font-extrabold text-[#0b1c30] mt-1 tabular-nums">{pendingRequests.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-white/65 border border-white/80 text-amber-700 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <div className="liquid-glass rounded-3xl p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center bg-slate-900/5 backdrop-blur-sm border border-white/65 p-1.5 rounded-2xl self-start flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'all'
                  ? 'liquid-glass-primary text-white'
                  : 'text-[#3d4947] hover:text-[#0b1c30] hover:bg-white/55'
              }`}
            >
              <span>Daftar Semua Sekolah</span>
              <span className="tabular-nums opacity-85">({unifiedSchools.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'pending'
                  ? 'liquid-glass-primary text-white'
                  : 'text-[#3d4947] hover:text-[#0b1c30] hover:bg-white/55'
              }`}
            >
              <span>Persetujuan Sekolah Baru</span>
              <span className="tabular-nums opacity-85">({pendingRequests.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('admins')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'admins'
                  ? 'liquid-glass-primary text-white'
                  : 'text-[#3d4947] hover:text-[#0b1c30] hover:bg-white/55'
              }`}
            >
              <span>Kelola Admin Sekolah</span>
              <span className="tabular-nums opacity-85">({activeSchools.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('rejected')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'rejected'
                  ? 'bg-[#00685f] text-white shadow-2xs'
                  : 'text-[#3d4947] hover:text-[#0b1c30]'
              }`}
            >
              <span>Ditolak</span>
              <span className="tabular-nums opacity-85">({rejectedRequests.length})</span>
            </button>
          </div>

          <div className="relative w-full xl:w-80">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama sekolah, NPSN, atau admin..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
            />
          </div>
        </div>

        {/* TAB 1: DAFTAR SEMUA SEKOLAH */}
        {activeTab === 'all' && (
          <div className="overflow-x-auto border border-[#bcc9c6]/40 rounded-2xl">
            {filteredUnifiedSchools.length === 0 ? (
              <div className="p-8 text-center bg-[#f8faf9]">
                <p className="text-xs font-bold text-[#3d4947]">Tidak ada sekolah yang cocok dengan pencarian.</p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="bg-[#f8faf9] border-b border-[#bcc9c6]/40 text-[11px] font-bold text-[#3d4947]">
                    <th className="py-3 px-4">Nama Sekolah</th>
                    <th className="py-3 px-4">NPSN</th>
                    <th className="py-3 px-4 text-right">Jumlah Siswa</th>
                    <th className="py-3 px-4">Nama Admin Sekolah</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Tanggal Daftar</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {filteredUnifiedSchools.map((row) => {
                    const isPrimarySchool = row.schoolId === 'sch_20320262';
                    const isBusy = busyId === row.schoolId || (row.requestDoc && busyId === row.requestDoc.id);
                    return (
                      <tr key={row.rowKey} className="hover:bg-[#f8faf9]/80 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-bold text-[#0b1c30]">{row.schoolName}</div>
                          <div className="text-[11px] text-[#3d4947] mt-0.5 font-mono">
                            {row.schoolId}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-[#0b1c30] tabular-nums">
                          {row.npsn}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-[#0b1c30] tabular-nums">
                          {row.studentCount === null
                            ? '-'
                            : loadingCounts && row.studentCount === 0
                              ? '...'
                              : row.studentCount.toLocaleString('id-ID')}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#0b1c30]">{row.adminName}</div>
                          {row.adminUsername && (
                            <div className="text-[11px] font-mono text-[#00685f]">@{row.adminUsername}</div>
                          )}
                        </td>
                        <td className="py-3 px-4">{renderStatusBadge(row.status)}</td>
                        <td className="py-3 px-4 text-[#3d4947] tabular-nums">
                          {formatTanggalPengajuan(row.registeredAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {row.status === 'active' && row.schoolConfig && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditSchoolModal(row.schoolConfig!)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-gray-50 text-[#0b1c30] border border-[#bcc9c6] rounded-xl text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openReplaceAdminModal(row.schoolConfig!)}
                                  className="px-2.5 py-1.5 bg-[#e6f4f1] hover:bg-[#d2ebe5] text-[#00685f] rounded-xl text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  Kelola Admin
                                </button>
                                {!isPrimarySchool && (
                                  <button
                                    type="button"
                                    disabled={Boolean(isBusy)}
                                    onClick={() => openDeleteModal(row.schoolConfig!)}
                                    className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                                  >
                                    Hapus Sekolah
                                  </button>
                                )}
                              </>
                            )}
                            {row.status === 'pending' && row.requestDoc && (
                              <>
                                <button
                                  type="button"
                                  disabled={Boolean(isBusy)}
                                  onClick={() => handleApprove(row.requestDoc!)}
                                  className="px-2.5 py-1.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                                >
                                  Setujui
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(isBusy)}
                                  onClick={() => {
                                    setRejectReason('Data sekolah / NPSN tidak valid atau belum terverifikasi');
                                    setRejectTarget(row.requestDoc!);
                                  }}
                                  className="px-2.5 py-1.5 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                                >
                                  Tolak
                                </button>
                              </>
                            )}
                            {row.status === 'rejected' && row.requestDoc && (
                              <>
                                <button
                                  type="button"
                                  disabled={Boolean(isBusy)}
                                  onClick={() => handleApprove(row.requestDoc!)}
                                  className="px-2.5 py-1.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                                >
                                  Setujui
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(isBusy)}
                                  onClick={() => handleDeleteRejectedRequest(row.requestDoc!)}
                                  className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                                >
                                  Hapus
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB 2: PERSETUJUAN SEKOLAH BARU */}
        {activeTab === 'pending' && (
          <div className="space-y-3">
            {filteredPending.length === 0 ? (
              <div className="p-8 text-center bg-[#f8faf9] border border-dashed border-[#bcc9c6] rounded-2xl space-y-1.5">
                <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
                <p className="text-xs font-extrabold text-[#0b1c30]">
                  Tidak ada pengajuan sekolah baru yang menunggu persetujuan
                </p>
                <p className="text-[11px] text-[#3d4947]">
                  Pengajuan sekolah baru dari halaman pendaftaran akan tampil otomatis di sini untuk diverifikasi Super Admin.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100 border border-[#bcc9c6]/40 rounded-2xl overflow-hidden">
                {filteredPending.map((req) => {
                  const isBusy = busyId === req.id;
                  return (
                    <div
                      key={req.id}
                      className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-amber-50/20 transition-colors"
                    >
                      <div className="space-y-2 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-extrabold text-[#0b1c30]">{req.schoolName}</h4>
                          <span className="text-xs text-[#3d4947]">·</span>
                          <span className="text-xs font-mono font-bold text-[#00685f] tabular-nums">
                            NPSN {req.npsn}
                          </span>
                          <span className="text-xs text-[#3d4947]">·</span>
                          {renderStatusBadge('pending')}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-[#3d4947]">
                          <div className="flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-[#00685f] shrink-0" />
                            <span>
                              Calon Admin Sekolah: <strong className="text-[#0b1c30]">{req.requesterName}</strong>
                            </span>
                          </div>
                          <div>
                            NIP: <strong className="font-mono text-[#0b1c30]">{req.requesterNip || '-'}</strong>
                          </div>
                          <div>
                            Username: <strong className="font-mono text-[#00685f]">@{req.requesterUsername}</strong>
                            {req.requesterEmail ? ` · ${req.requesterEmail}` : ''}
                          </div>
                          <div>
                            Tanggal Daftar: <strong className="text-[#0b1c30] tabular-nums">{formatTanggalPengajuan(req.createdAt)}</strong>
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

        {/* TAB 3: KELOLA ADMIN SEKOLAH */}
        {activeTab === 'admins' && (
          <div className="space-y-4">
            <div className="p-3.5 bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl text-xs text-[#3d4947]">
              Setiap sekolah memiliki tepat <strong className="text-[#0b1c30]">1 Admin Sekolah aktif</strong>. Anda dapat mengganti Admin Sekolah dari daftar Guru BK aktif di sekolah tersebut atau menonaktifkan Admin lama.
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredActiveSchools.map((school) => {
                const sid = sanitizeSchoolId(school.schoolId || school.npsn || school.schoolName);
                const group = usersBySchool[sid] || { admins: [], teachers: [], all: [] };
                const activeAdmins = group.admins;
                const teachers = group.teachers;
                const isPrimaryOwnerSchool = sid === 'sch_20320262';

                return (
                  <div
                    key={sid}
                    className="rounded-2xl border border-[#bcc9c6]/50 p-4 sm:p-5 bg-white space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h4 className="text-sm font-extrabold text-[#0b1c30] truncate">{school.schoolName}</h4>
                        <p className="text-[11px] text-[#3d4947] font-mono mt-0.5 tabular-nums">
                          NPSN: {school.npsn || '-'} · {(studentCounts[sid] ?? 0).toLocaleString('id-ID')} siswa
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openReplaceAdminModal(school)}
                          className="px-3 py-1.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap"
                        >
                          <UserCog className="w-3.5 h-3.5" />
                          <span>Ganti Admin</span>
                        </button>
                        {!isPrimaryOwnerSchool && (
                          <button
                            type="button"
                            onClick={() => openDeleteModal(school)}
                            className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl cursor-pointer"
                            title="Hapus Sekolah"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Daftar Admin Sekolah Saat Ini */}
                    <div className="space-y-2 pt-2 border-t border-gray-100">
                      <p className="text-[11px] font-bold text-[#3d4947]">Admin Sekolah Saat Ini</p>
                      {activeAdmins.length === 0 ? (
                        <p className="text-xs text-amber-700 font-semibold">
                          Belum ada akun ADMIN SEKOLAH terdaftar untuk sekolah ini.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {activeAdmins.map((adm) => {
                            const admUid = adm.uid || adm.id || '';
                            const isAdmActive = adm.isActive !== false && adm.isBlocked !== true;
                            const isRowBusy = busyId === admUid;
                            const isProtectedSa = isSuperAdminIdentity({
                              uid: admUid,
                              email: adm.email,
                              authEmail: adm.authEmail,
                              username: adm.username,
                              role: adm.role,
                            });
                            return (
                              <div
                                key={admUid}
                                className="flex items-center justify-between gap-2 py-2 px-3 rounded-xl bg-[#f8faf9] border border-[#bcc9c6]/40"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-[#0b1c30] truncate">
                                    {String(adm.name || adm.displayName || adm.username || '')
                                      .replace(/\s*\(Super Admin\)/gi, '')
                                      .trim()}
                                  </p>
                                  <p className="text-[11px] text-[#3d4947] font-mono truncate">
                                    @{adm.username || '-'} · ADMIN SEKOLAH · {isAdmActive ? 'Aktif' : 'Nonaktif'}
                                  </p>
                                </div>
                                {isProtectedSa ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#e6f4f1] text-[#00685f] border border-[#00685f]/20 text-[11px] font-bold whitespace-nowrap shrink-0">
                                    <Lock className="w-3 h-3" />
                                    <span>Utama</span>
                                  </span>
                                ) : (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      disabled={isRowBusy}
                                      onClick={() => openMoveUserModal(adm, sid)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border border-[#bcc9c6] bg-white hover:bg-amber-50 text-[#0b1c30] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                                      title="Pindah ke Sekolah Lain"
                                    >
                                      <ArrowRightLeft className="w-3 h-3" />
                                      <span>Pindah</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isRowBusy}
                                      onClick={() => handleToggleAdminStatus(adm, sid)}
                                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                                        isAdmActive
                                          ? 'bg-white hover:bg-rose-50 text-rose-700 border-rose-200'
                                          : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                                      }`}
                                    >
                                      {isAdmActive ? 'Nonaktifkan' : 'Aktifkan'}
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Daftar Guru BK di Sekolah */}
                    <div className="space-y-1.5 pt-2 border-t border-gray-100">
                      <p className="text-[11px] font-bold text-[#3d4947]">
                        Guru BK Terdaftar ({teachers.length})
                      </p>
                      {teachers.length === 0 ? (
                        <p className="text-[11px] text-gray-500">Belum ada Guru BK lain di sekolah ini.</p>
                      ) : (
                        <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                          {teachers.map((t) => {
                            const tUid = t.uid || t.id || '';
                            const isTActive = t.isActive !== false && t.isBlocked !== true;
                            return (
                              <div
                                key={tUid}
                                className="flex items-center justify-between gap-2 text-xs py-1 px-2 rounded-lg hover:bg-gray-50"
                              >
                                <span className="truncate font-medium text-[#0b1c30]">
                                  {t.name || t.displayName}{' '}
                                  <span className="text-[#3d4947] font-mono text-[11px]">(@{t.username || '-'})</span>
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => openMoveUserModal(t, sid)}
                                    className="text-[11px] font-bold text-[#00685f] hover:underline cursor-pointer"
                                  >
                                    Pindah
                                  </button>
                                  <span className={`text-[11px] font-semibold ${isTActive ? 'text-emerald-700' : 'text-rose-600'}`}>
                                    {isTActive ? 'GURU BK' : 'Nonaktif'}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: RIWAYAT DITOLAK */}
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
                          <span className="text-xs text-[#3d4947]">·</span>
                          <span className="text-[11px] font-mono text-gray-600 tabular-nums">NPSN: {req.npsn}</span>
                          <span className="text-xs text-[#3d4947]">·</span>
                          {renderStatusBadge('rejected')}
                        </div>
                        <p className="text-[11px] text-[#3d4947]">
                          Pendaftar: <strong>{req.requesterName}</strong> (@{req.requesterUsername})
                        </p>
                        <p className="text-[11px] text-rose-700 font-medium">
                          Alasan: {req.rejectionReason || 'Ditolak oleh Super Admin'}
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
              Anda akan menolak pendaftaran sekolah <strong>{rejectTarget.schoolName}</strong> (NPSN: {rejectTarget.npsn}) atas nama <strong>{rejectTarget.requesterName}</strong>. Akun pendaftar tidak akan dapat login.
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

      {/* Modal Ganti Admin Sekolah */}
      {replaceAdminSchool && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#bcc9c6]/40 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-[#e6f4f1] text-[#00685f] rounded-xl">
                  <UserCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-[#0b1c30]">Ganti Admin Sekolah</h3>
                  <p className="text-[11px] text-[#3d4947]">{replaceAdminSchool.schoolName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReplaceAdminSchool(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {replaceCandidates.length === 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
                Belum ada akun <strong>GURU BK</strong> lain yang aktif di sekolah ini untuk dijadikan Admin Sekolah baru.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#0b1c30] block">
                    Pilih Guru BK Pengganti (jadi ADMIN SEKOLAH)
                  </label>
                  <select
                    value={selectedNewAdminUid}
                    onChange={(e) => setSelectedNewAdminUid(e.target.value)}
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/70 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-semibold text-[#0b1c30]"
                  >
                    {replaceCandidates.map((cand) => {
                      const uid = cand.uid || cand.id || '';
                      return (
                        <option key={uid} value={uid}>
                          {cand.name || cand.displayName} (@{cand.username || '-'})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-[#0b1c30] block">
                    Tindakan untuk Admin Sekolah Lama
                  </label>
                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-[#bcc9c6]/50 cursor-pointer hover:bg-gray-50">
                    <input
                      type="radio"
                      name="oldAdminAction"
                      checked={oldAdminAction === 'demote'}
                      onChange={() => setOldAdminAction('demote')}
                      className="mt-0.5 accent-[#00685f]"
                    />
                    <span className="text-xs text-[#3d4947]">
                      <strong className="text-[#0b1c30] block">Ubah menjadi GURU BK biasa</strong>
                      Admin lama tetap dapat masuk ke sekolahnya sebagai Guru BK.
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-[#bcc9c6]/50 cursor-pointer hover:bg-gray-50">
                    <input
                      type="radio"
                      name="oldAdminAction"
                      checked={oldAdminAction === 'deactivate'}
                      onChange={() => setOldAdminAction('deactivate')}
                      className="mt-0.5 accent-rose-600"
                    />
                    <span className="text-xs text-[#3d4947]">
                      <strong className="text-rose-700 block">Nonaktifkan Admin lama</strong>
                      Admin lama diblokir dan tidak dapat masuk lagi.
                    </span>
                  </label>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setReplaceAdminSchool(null)}
                className="px-4 py-2 border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl text-xs font-bold cursor-pointer"
              >
                Tutup
              </button>
              {replaceCandidates.length > 0 && (
                <button
                  type="button"
                  disabled={isReplacingAdmin || !selectedNewAdminUid}
                  onClick={handleConfirmReplaceAdmin}
                  className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isReplacingAdmin ? 'Menyimpan...' : 'Simpan Admin Baru'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi 2x Hapus Sekolah Permanen */}
      {deleteTargetSchool && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-rose-200 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-rose-700">
                <div className="p-2 bg-rose-50 rounded-xl border border-rose-200">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-[#0b1c30]">
                    {deleteStep === 1 ? 'Konfirmasi 1/2: Hapus Sekolah?' : 'Konfirmasi 2/2: Ketik Nama Sekolah'}
                  </h3>
                  <p className="text-[11px] text-rose-700 font-semibold">Penghapusan permanen seluruh data sekolah</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTargetSchool(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {deleteStep === 1 ? (
              <>
                <p className="text-xs text-[#3d4947] leading-relaxed">
                  Sekolah <strong>{deleteTargetSchool.schoolName}</strong> (NPSN: {deleteTargetSchool.npsn || '-'}) beserta seluruh Admin Sekolah, Guru BK, data siswa, dan catatan pelanggaran di dalamnya akan dihapus permanen.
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
                    onClick={() => setDeleteStep(2)}
                    className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Lanjutkan Konfirmasi
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <p className="text-xs text-[#3d4947] leading-relaxed">
                    Untuk melanjutkan penghapusan permanen, ketik persis nama sekolah di bawah ini:
                  </p>
                  <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-extrabold text-rose-900 select-all">
                    {deleteTargetSchool.schoolName}
                  </div>
                  <input
                    type="text"
                    value={deleteConfirmName}
                    onChange={(e) => setDeleteConfirmName(e.target.value)}
                    placeholder={`Ketik "${deleteTargetSchool.schoolName}"`}
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-rose-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 font-semibold text-[#0b1c30]"
                    autoFocus
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setDeleteStep(1)}
                    className="px-4 py-2 border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Kembali
                  </button>
                  <button
                    type="button"
                    disabled={deleteConfirmName.trim() !== deleteTargetSchool.schoolName.trim()}
                    onClick={handleConfirmDeleteSchool}
                    className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Sekolah Permanen</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal Edit Nama & NPSN Sekolah (Khusus Super Admin) */}
      {editSchoolTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border-[1.8px] border-[#141418] shadow-[4px_4px_0px_#141418] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-[#e6f4f1] text-[#00685f] rounded-xl">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-[#0b1c30]">
                    {editSchoolConfirmStep === 1 ? 'Edit Identitas Sekolah' : 'Konfirmasi Perubahan Identitas'}
                  </h3>
                  <p className="text-[11px] font-mono text-[#3d4947]">{editSchoolTarget.schoolId}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditSchoolTarget(null);
                  setEditSchoolConfirmStep(1);
                }}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editSchoolConfirmStep === 1 ? (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#0b1c30] block">Nama Resmi Sekolah</label>
                  <input
                    type="text"
                    value={editSchoolName}
                    onChange={(e) => setEditSchoolName(e.target.value)}
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-semibold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#0b1c30] block">NPSN (angka)</label>
                  <input
                    type="text"
                    value={editSchoolNpsn}
                    onChange={(e) => setEditSchoolNpsn(e.target.value.replace(/[^0-9]/g, ''))}
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-mono font-bold"
                  />
                </div>
                <p className="text-[11px] text-[#3d4947] bg-amber-50 border border-amber-200 rounded-xl p-2.5 leading-snug">
                  Hanya Super Admin yang dapat mengubah nama &amp; NPSN sekolah. Data siswa dan layanan di dalam <strong>{editSchoolTarget.schoolId}</strong> tidak akan dihapus.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-[#0b1c30]">
                <p className="font-bold">Pastikan perubahan berikut sudah benar:</p>
                <div className="space-y-1 font-mono text-[11px]">
                  <div>ID: <strong>{editSchoolTarget.schoolId}</strong></div>
                  <div>Nama Lama: {editSchoolTarget.schoolName}</div>
                  <div>Nama Baru: <strong className="text-[#00685f]">{editSchoolName.trim()}</strong></div>
                  <div>NPSN Lama: {editSchoolTarget.npsn || '-'}</div>
                  <div>NPSN Baru: <strong className="text-[#00685f]">{editSchoolNpsn.replace(/[^0-9]/g, '')}</strong></div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                disabled={isSavingSchoolEdit}
                onClick={() => {
                  if (editSchoolConfirmStep === 2) {
                    setEditSchoolConfirmStep(1);
                  } else {
                    setEditSchoolTarget(null);
                  }
                }}
                className="px-4 py-2 border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {editSchoolConfirmStep === 2 ? 'Kembali' : 'Batal'}
              </button>
              <button
                type="button"
                disabled={isSavingSchoolEdit}
                onClick={handleSaveSchoolEdit}
                className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isSavingSchoolEdit
                  ? 'Menyimpan...'
                  : editSchoolConfirmStep === 1
                    ? 'Lanjutkan'
                    : 'Ya, Simpan Perubahan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Peleburan Sekolah Duplikat Susukan (sch_20320123 -> sch_20320262) & Perbaikan Admin */}
      {showMergeModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 border-[1.8px] border-[#141418] shadow-[4px_4px_0px_#141418] space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-[#FFC224] text-[#141418] rounded-xl border border-[#141418]">
                  <Wrench className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-[#0b1c30]">
                    Lebur Data Susukan &amp; Betulkan Admin
                  </h3>
                  <p className="text-[11px] text-[#3d4947]">
                    Tanpa menghapus 194 siswa, layanan, Prota, need asesmen, jurnal, atau kasus
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isRunningMerge}
                onClick={() => setShowMergeModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
                <p className="font-extrabold text-rose-800">1. Lebur Duplikat sch_20320123 → sch_20320262</p>
                <p className="text-[11px] text-rose-900 leading-snug">
                  Seluruh data siswa (dide-duplikasi agar tetap 194, bukan 388), layanan, Prota &amp; need asesmen, jurnal, kasus, dan evaluasi dari <code className="font-mono">sch_20320123</code> digabung ke <code className="font-mono">sch_20320262</code>, lalu NPSN salah <code className="font-mono">20320123</code> dihapus permanen.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[#e6f4f1] border border-[#00685f]/30 space-y-1">
                  <p className="font-mono text-[10px] font-bold text-[#00685f]">sch_20320262 · Aktif</p>
                  <p className="font-extrabold text-[#0b1c30]">SMP Negeri 2 Susukan</p>
                  <p className="text-[11px] text-[#3d4947] font-mono">NPSN: 20320262</p>
                  <p className="text-[11px] text-emerald-800 font-semibold">
                    Admin Sekolah: <strong>@aulia</strong> (tetap 194 siswa, sandi tidak diubah)
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#FFFBEB] border border-amber-300 space-y-1">
                  <p className="font-mono text-[10px] font-bold text-amber-800">sch_20320280 · Aktif</p>
                  <p className="font-extrabold text-[#0b1c30]">SMP Negeri 3 Suruh</p>
                  <p className="text-[11px] text-[#3d4947] font-mono">NPSN: 20320280</p>
                  <p className="text-[11px] text-amber-900 font-semibold">
                    Admin Sekolah: <strong>Tejo Asmara (@tejoasmara)</strong> · 0 siswa Susukan
                  </p>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                disabled={isRunningMerge}
                onClick={() => setShowMergeModal(false)}
                className="px-4 py-2 border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isRunningMerge}
                onClick={handleConfirmMergeAndFixAdmins}
                className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                {isRunningMerge ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>{isRunningMerge ? 'Melebur Data...' : 'Jalankan Peleburan & Perbaikan'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Pindah Sekolah Akun (Khusus Super Admin) */}
      {moveUserTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border-[1.8px] border-[#141418] shadow-[4px_4px_0px_#141418] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-[#e6f4f1] text-[#00685f] rounded-xl">
                  <ArrowRightLeft className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-[#0b1c30]">Pindahkan Sekolah Akun</h3>
                  <p className="text-[11px] text-[#3d4947]">
                    {moveUserTarget.name || moveUserTarget.displayName} (@{moveUserTarget.username || '-'})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isMovingUser}
                onClick={() => setMoveUserTarget(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-[#0b1c30] block">Sekolah Tujuan (1 Akun = 1 Sekolah)</label>
                <select
                  value={moveTargetSchoolId}
                  onChange={(e) => setMoveTargetSchoolId(e.target.value)}
                  className="w-full p-2.5 bg-[#f8faf9] border border-[#bcc9c6] rounded-xl font-semibold text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                >
                  {activeSchools
                    .filter((s) => sanitizeSchoolId(s.schoolId || s.npsn) !== 'sch_20320123')
                    .map((s) => {
                      const targetId = sanitizeSchoolId(s.schoolId || s.npsn || s.schoolName);
                      return (
                        <option key={targetId} value={targetId}>
                          {s.schoolName} (NPSN {s.npsn || '-'})
                        </option>
                      );
                    })}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-[#0b1c30] block">Peran di Sekolah Tujuan</label>
                <select
                  value={moveTargetRole}
                  onChange={(e) => setMoveTargetRole(e.target.value as 'ADMIN_SEKOLAH' | 'GURU_BK')}
                  className="w-full p-2.5 bg-[#f8faf9] border border-[#bcc9c6] rounded-xl font-semibold text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                >
                  <option value="ADMIN_SEKOLAH">ADMIN SEKOLAH (Koordinator BK)</option>
                  <option value="GURU_BK">GURU BK</option>
                </select>
              </div>

              <p className="text-[11px] text-[#3d4947] bg-amber-50 border border-amber-200 rounded-xl p-2.5 leading-snug">
                Setelah dipindahkan, akun ini hanya dapat mengakses data siswa &amp; layanan di sekolah tujuan dan tidak bisa lagi melihat data sekolah sebelumnya.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                disabled={isMovingUser}
                onClick={() => setMoveUserTarget(null)}
                className="px-4 py-2 border border-gray-200 text-gray-600 hover:bg-gray-50 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isMovingUser || !moveTargetSchoolId}
                onClick={handleConfirmMoveUser}
                className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isMovingUser ? 'Memindahkan...' : 'Simpan Pemindahan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
