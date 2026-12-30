import React, { useState, useEffect, useMemo } from 'react';
import {
  Eye,
  EyeOff,
  ArrowLeft,
  Lock,
  User,
  CheckCircle2,
  ShieldAlert,
  ArrowRight,
  UserPlus,
  Building2,
  Search,
  Plus,
  RefreshCw,
  X,
  ShieldCheck
} from 'lucide-react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
  sendPasswordResetEmail,
  signInWithPopup,
  GoogleAuthProvider
} from 'firebase/auth';
import { auth } from '../firebase';
import { Counselor } from '../types';
import SchoolLogo from './SchoolLogo';
import KabupatenLogo from './KabupatenLogo';
import {
  fetchSchoolsCollection,
  listenToSchoolsCollection,
  submitNewSchoolRegistrationInFirestore,
  registerUsernameAccountInFirestore,
  verifyUsernamePasswordInFirestore,
  findUserAccountByUsernameOrEmail,
  checkGlobalUsernameEmailConflict,
  checkSchoolExistsByNpsn,
  getUserDocFromFirestore,
  setAuthRegistrationInProgress,
  ensureFirebaseAuth,
  ensureDefaultSuperAdminDoc,
  ensureUserDocSchoolFields,
  UserAccountDoc
} from '../utils/firestoreSync';
import { normalizeUsername, usernameToSyntheticEmail } from '../utils/passwordAuth';
import {
  getActiveSchool,
  enforceCanonicalSchoolCacheRepair,
  getSchoolConfig,
  getRegisteredSchools,
  switchSchoolWorkspace,
  setActiveSchoolId,
  sanitizeSchoolId,
  resolveImmutableSchoolId,
  recordSchoolLoginHistory,
  DEPRECATED_SUSUKAN_NPSNS,
  normalizeSchoolNameKey,
  SchoolConfig
} from '../utils/schoolConfig';
import { isSuperAdminIdentity, SUPER_ADMIN_EMAILS, getEffectiveCounselorId } from '../utils/superAdminConfig';
import { showToast } from '../utils/toast';

import appLogo from '../assets/images/eling_bk_mark.png';

interface LoginViewProps {
  allCounselors?: Counselor[];
  externalAuthMessage?: string | null;
  onClearExternalAuthMessage?: () => void;
  onLoginSuccess: (counselor: Counselor, schoolMismatchNotice?: string | null) => void;
  onCreateNewCounselor?: (newCounselor: Counselor, makeActive?: boolean) => void;
  onBackToLanding?: () => void;
  initialRegisterMode?: 'existing' | 'new_school' | null;
}

function mapFirebaseAuthError(err: any): string {
  const code = String(err?.code || '').toLowerCase();
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Email atau kata sandi salah. Periksa kembali akun Anda.';
  }
  if (code === 'auth/invalid-email') {
    return 'Format alamat email tidak valid.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Email ini sudah terdaftar. Silakan login atau tunggu persetujuan Admin.';
  }
  if (code === 'auth/weak-password') {
    return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Terlalu banyak percobaan login. Silakan tunggu beberapa saat lalu coba lagi.';
  }
  if (code === 'auth/user-disabled') {
    return 'Akun ini dinonaktifkan oleh Administrator.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Login Google dibatalkan.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Koneksi internet bermasalah. Periksa jaringan Anda lalu coba lagi.';
  }
  return err?.message || 'Terjadi kesalahan saat autentikasi.';
}

function buildCounselorFromUserDoc(uid: string, userDoc: UserAccountDoc, fallbackEmail?: string | null, fallbackName?: string | null): Counselor {
  const isSa = isSuperAdminIdentity({
    uid,
    email: userDoc.email || fallbackEmail || undefined,
    authEmail: userDoc.authEmail,
    username: userDoc.username,
    role: userDoc.role
  });

  if (isSa) {
    const cleanNpsn = userDoc.schoolNpsn ? String(userDoc.schoolNpsn).replace(/[^0-9a-zA-Z]/g, '') : '';
    const resolvedSchoolId = resolveImmutableSchoolId({
      schoolId: userDoc.schoolId,
      schoolNpsn: cleanNpsn,
      schoolName: userDoc.schoolName
    });
    const resolvedSchoolCfg = getSchoolConfig(resolvedSchoolId);
    const rawDisplayName = String(userDoc.name || userDoc.displayName || fallbackName || '').trim();
    const cleanDisplayName =
      rawDisplayName && rawDisplayName.toLowerCase() !== 'super admin sikap-bk'
        ? rawDisplayName.replace(/\s*\(Super Admin\)/gi, '').trim()
        : 'Aulia Aji Sasongko';
    const saClasses =
      Array.isArray(userDoc.assignedClassIds) && userDoc.assignedClassIds.length > 0
        ? userDoc.assignedClassIds
        : Array.isArray(userDoc.assignedRombel) && userDoc.assignedRombel.length > 0
          ? userDoc.assignedRombel
          : Array.isArray(userDoc.allowedClasses)
            ? userDoc.allowedClasses
            : [];
    return {
      id: uid,
      uid,
      counselorId: userDoc.counselorId || 'c1',
      name: cleanDisplayName || 'Aulia Aji Sasongko',
      role: userDoc.role || 'Koordinator BK & Administrator Sekolah',
      jabatan: userDoc.jabatan || 'Koordinator BK & Administrator Sekolah',
      nip: userDoc.nip || '-',
      avatar: userDoc.avatar || '',
      allowedClasses: saClasses,
      assignedClassIds: Array.isArray(userDoc.assignedClassIds) ? userDoc.assignedClassIds : saClasses,
      assignedRombel: Array.isArray(userDoc.assignedRombel) ? userDoc.assignedRombel : saClasses,
      email: userDoc.email || fallbackEmail || SUPER_ADMIN_EMAILS[0],
      phone: userDoc.phone || '',
      username: userDoc.username || 'auliasasongko12',
      isSuperAdmin: true,
      isApproved: true,
      isActive: true,
      status: (userDoc.status as any) || 'active',
      approvalStatus: 'approved',
      isBlocked: false,
      schoolId: resolvedSchoolId,
      schoolNpsn: cleanNpsn || resolvedSchoolCfg.npsn || (resolvedSchoolId === 'sch_20320262' ? '20320262' : ''),
      schoolName: userDoc.schoolName || resolvedSchoolCfg.schoolName || 'SMP Negeri 2 Susukan'
    };
  }

  const cleanNpsn = userDoc.schoolNpsn ? String(userDoc.schoolNpsn).replace(/[^0-9a-zA-Z]/g, '') : '';
  const resolvedSchoolId = resolveImmutableSchoolId({
    schoolId: userDoc.schoolId,
    schoolNpsn: cleanNpsn,
    schoolName: userDoc.schoolName
  });
  const resolvedSchoolCfg = getSchoolConfig(resolvedSchoolId);
  const rawRole = String(userDoc.role || 'GURU_BK').trim();
  const isAdmin =
    rawRole.toLowerCase() === 'admin_sekolah' ||
    rawRole.toLowerCase() === 'admin' ||
    rawRole.toLowerCase() === 'koordinator_bk';

  const userClasses =
    Array.isArray(userDoc.assignedClassIds) && userDoc.assignedClassIds.length > 0
      ? userDoc.assignedClassIds
      : Array.isArray(userDoc.assignedRombel) && userDoc.assignedRombel.length > 0
        ? userDoc.assignedRombel
        : Array.isArray(userDoc.allowedClasses)
          ? userDoc.allowedClasses
          : [];

  return {
    id: uid,
    uid,
    counselorId: userDoc.counselorId || getEffectiveCounselorId({ id: uid, uid, username: userDoc.username }),
    name: userDoc.name || userDoc.displayName || fallbackName || 'Guru Pembimbing BK',
    role: rawRole || 'GURU_BK',
    jabatan: userDoc.jabatan || (isAdmin ? 'Admin Sekolah & Koordinator BK' : 'Guru Pembimbing BK'),
    nip: userDoc.nip || '-',
    avatar: userDoc.avatar || '',
    allowedClasses: userClasses,
    assignedClassIds: Array.isArray(userDoc.assignedClassIds) ? userDoc.assignedClassIds : userClasses,
    assignedRombel: Array.isArray(userDoc.assignedRombel) ? userDoc.assignedRombel : userClasses,
    email: userDoc.email || fallbackEmail || '',
    phone: userDoc.phone || '',
    username: userDoc.username || (userDoc.email ? userDoc.email.split('@')[0] : ''),
    isApproved: userDoc.isApproved === true,
    isActive: userDoc.isActive !== false,
    status: userDoc.status || 'active',
    approvalStatus: userDoc.approvalStatus || 'approved',
    isBlocked: userDoc.isBlocked === true,
    schoolId: resolvedSchoolId,
    schoolNpsn: cleanNpsn || resolvedSchoolCfg.npsn || (resolvedSchoolId === 'sch_20320262' ? '20320262' : ''),
    schoolName: userDoc.schoolName || resolvedSchoolCfg.schoolName || ''
  };
}

export default function LoginView({
  externalAuthMessage,
  onClearExternalAuthMessage,
  onLoginSuccess,
  onBackToLanding,
  initialRegisterMode = null,
}: LoginViewProps) {
  const [currentSchool, setCurrentSchool] = useState<SchoolConfig>(() => {
    enforceCanonicalSchoolCacheRepair();
    const active = getActiveSchool();
    const cfg = getSchoolConfig(active.schoolId);
    return {
      ...cfg,
      schoolId: active.schoolId,
      npsn: active.npsn,
      schoolName: active.schoolName,
      namaSekolah: active.namaSekolah,
    };
  });
  const [registeredSchools, setRegisteredSchools] = useState<SchoolConfig[]>(() => getRegisteredSchools());
  const [showSchoolModal, setShowSchoolModal] = useState(false);
  const [schoolSearch, setSchoolSearch] = useState('');

  // State modal registrasi akun (mode: existing school vs new school)
  const [regMode, setRegMode] = useState<'existing' | 'new_school'>('existing');

  // State login: selalu kosong saat pertama dibuka (zero autofill)
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unregisteredGooglePrompt, setUnregisteredGooglePrompt] = useState(false);
  const [loading, setLoading] = useState(false);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Modal lupa sandi & registrasi guru baru
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Form registrasi akun guru / sekolah baru (NPSN Guru BK selalu kosong agar tidak mengikuti pilihan layar)
  const [regSchoolNpsn, setRegSchoolNpsn] = useState<string>('');
  const [regSchoolName, setRegSchoolName] = useState<string>('');
  const [regNpsnStatus, setRegNpsnStatus] = useState<'idle' | 'checking' | 'found' | 'not_found' | 'deprecated'>('idle');
  const [newSchoolNameInput, setNewSchoolNameInput] = useState('');
  const [newSchoolNpsnInput, setNewSchoolNpsnInput] = useState('');
  const [newSchoolAddressInput, setNewSchoolAddressInput] = useState('');
  const [newPrincipalNameInput, setNewPrincipalNameInput] = useState('');
  const [regName, setRegName] = useState('');
  const [regNip, setRegNip] = useState('');
  const [regJabatan, setRegJabatan] = useState('Guru Pembimbing BK');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regClasses, setRegClasses] = useState('');
  const [isSubmittingReg, setIsSubmittingReg] = useState(false);

  useEffect(() => {
    if (externalAuthMessage) {
      setError(externalAuthMessage);
    }
  }, [externalAuthMessage]);

  useEffect(() => {
    enforceCanonicalSchoolCacheRepair();
    const syncCanonical = () => {
      const active = getActiveSchool();
      const cfg = getSchoolConfig(active.schoolId);
      setCurrentSchool({
        ...cfg,
        schoolId: active.schoolId,
        npsn: active.npsn,
        schoolName: active.schoolName,
        namaSekolah: active.namaSekolah,
      });
      setRegisteredSchools(getRegisteredSchools());
    };
    syncCanonical();

    window.addEventListener('bk_school_config_updated', syncCanonical);
    window.addEventListener('bk_school_changed', syncCanonical);

    fetchSchoolsCollection().then((schools) => {
      if (schools && schools.length > 0) {
        setRegisteredSchools(schools);
      }
      syncCanonical();
    });

    const unsubSchools = listenToSchoolsCollection((schools) => {
      if (schools && schools.length > 0) {
        setRegisteredSchools(schools);
      }
      syncCanonical();
    });

    return () => {
      window.removeEventListener('bk_school_config_updated', syncCanonical);
      window.removeEventListener('bk_school_changed', syncCanonical);
      unsubSchools();
    };
  }, []);

  const handleSelectSchool = (school: SchoolConfig) => {
    const cleanSelectedNpsn = String(school.npsn || '').replace(/[^0-9]/g, '');
    const targetSchoolId = school.schoolId
      ? sanitizeSchoolId(school.schoolId)
      : (cleanSelectedNpsn.length >= 4 ? `sch_${cleanSelectedNpsn}` : sanitizeSchoolId(school.schoolName));
    const targetSchool: SchoolConfig = {
      ...school,
      schoolId: targetSchoolId,
      npsn: cleanSelectedNpsn || school.npsn || '',
      schoolName: school.schoolName,
      namaSekolah: school.namaSekolah || school.schoolName,
    };
    const switched = switchSchoolWorkspace(targetSchool, { skipReconnectEvent: true });
    setCurrentSchool(switched);
    setShowSchoolModal(false);
    setError(null);
    setUnregisteredGooglePrompt(false);
    setUsername('');
    setPassword('');
    setSuccessNotice(
      `Tampilan & halaman publik diatur ke ${switched.schoolName}${switched.npsn ? ` (NPSN: ${switched.npsn})` : ''}. Setelah login, data tetap mengikuti sekolah akun Anda.`
    );
  };

  const lookupRegistrationNpsn = async (rawNpsn: string) => {
    const clean = rawNpsn.replace(/[^0-9]/g, '').trim();
    if (!clean) {
      setRegSchoolName('');
      setRegNpsnStatus('idle');
      return;
    }
    if (DEPRECATED_SUSUKAN_NPSNS.has(clean)) {
      setRegSchoolName('');
      setRegNpsnStatus('deprecated');
      return;
    }
    if (clean.length < 6) {
      setRegSchoolName('');
      setRegNpsnStatus('idle');
      return;
    }

    const localMatch = registeredSchools.find(
      (s) =>
        String(s.npsn || '').replace(/[^0-9]/g, '') === clean ||
        sanitizeSchoolId(s.schoolId || '') === `sch_${clean}`
    );
    if (localMatch) {
      setRegSchoolName(localMatch.schoolName || localMatch.namaSekolah || `Sekolah NPSN ${clean}`);
      setRegNpsnStatus('found');
      return;
    }

    setRegNpsnStatus('checking');
    try {
      const res = await checkSchoolExistsByNpsn(clean);
      if (res.exists && res.school) {
        setRegSchoolName(res.school.schoolName || res.school.namaSekolah || `Sekolah NPSN ${clean}`);
        setRegNpsnStatus('found');
      } else {
        setRegSchoolName('');
        setRegNpsnStatus('not_found');
      }
    } catch {
      setRegSchoolName('');
      setRegNpsnStatus('not_found');
    }
  };

  useEffect(() => {
    if (!showRegisterModal || regMode !== 'existing') return;
    const clean = regSchoolNpsn.replace(/[^0-9]/g, '').trim();
    if (clean.length < 6 && !DEPRECATED_SUSUKAN_NPSNS.has(clean)) {
      setRegSchoolName('');
      setRegNpsnStatus('idle');
      return;
    }
    const timer = window.setTimeout(() => {
      void lookupRegistrationNpsn(clean);
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regSchoolNpsn, regMode, showRegisterModal]);

  const openRegisterModal = (mode: 'existing' | 'new_school' = 'existing', prefillNpsn = '') => {
    setRegMode(mode);
    setRegName('');
    setRegNip('');
    setRegJabatan(mode === 'new_school' ? 'Koordinator BK & Administrator Sekolah' : 'Guru Pembimbing BK');
    setRegUsername('');
    setRegEmail('');
    setRegPassword('');
    setRegClasses('');
    setNewSchoolNameInput('');
    setNewSchoolNpsnInput(mode === 'new_school' ? prefillNpsn.replace(/[^0-9]/g, '') : '');
    setNewSchoolAddressInput('');
    setNewPrincipalNameInput('');
    // Daftar Guru BK wajib mengisi NPSN sekolahnya sendiri (tidak pernah pre-fill dari sekolah layar)
    setRegSchoolNpsn('');
    setRegSchoolName('');
    setRegNpsnStatus('idle');
    setUnregisteredGooglePrompt(false);
    setShowSchoolModal(false);
    setShowRegisterModal(true);
  };

  useEffect(() => {
    if (initialRegisterMode === 'new_school' || initialRegisterMode === 'existing') {
      openRegisterModal(initialRegisterMode);
    }
  }, [initialRegisterMode]);

  const proceedWithUserDoc = async (uid: string, userDoc: UserAccountDoc, userEmail?: string | null, displayName?: string | null) => {
    // Catat sekolah yang sedang tampil di layar login SEBELUM dialihkan ke sekolah milik akun
    const displayedSchoolId = sanitizeSchoolId(currentSchool.schoolId || currentSchool.npsn || '');
    const displayedSchoolName =
      currentSchool.schoolName || getSchoolConfig(displayedSchoolId).schoolName || 'sekolah sebelumnya';

    const repaired = await ensureUserDocSchoolFields({
      uid,
      userDoc,
      email: userEmail || userDoc.email,
      displayName: displayName || userDoc.name,
      username: userDoc.username,
    });
    const finalUserDoc = repaired.userDoc || userDoc;
    const counselor = buildCounselorFromUserDoc(uid, finalUserDoc, userEmail, displayName);
    const sid = repaired.schoolId;
    const canonicalNpsn = repaired.npsn || counselor.schoolNpsn || (sid === 'sch_20320262' ? '20320262' : getSchoolConfig(sid).npsn || '');
    const resolvedName = counselor.schoolName || repaired.namaSekolah || getSchoolConfig(sid).schoolName || 'SMP Negeri 2 Susukan';

    if (sid) {
      const targetCfg = getSchoolConfig(sid);
      switchSchoolWorkspace(
        {
          ...targetCfg,
          schoolId: sid,
          schoolName: resolvedName,
          namaSekolah: resolvedName,
          npsn: canonicalNpsn || targetCfg.npsn
        },
        { skipReconnectEvent: true }
      );
      setActiveSchoolId(sid);
      recordSchoolLoginHistory({
        schoolId: sid,
        npsn: canonicalNpsn || targetCfg.npsn,
        schoolName: resolvedName,
        email: counselor.email,
        counselorName: counselor.name
      });
    }

    const schoolMismatchNotice =
      sid && displayedSchoolId && sanitizeSchoolId(sid) !== displayedSchoolId
        ? `Anda masuk sebagai guru ${resolvedName}, bukan ${displayedSchoolName}.`
        : null;

    if (schoolMismatchNotice) {
      showToast(schoolMismatchNotice, 'info');
    }

    // Saat pertama login, default activeRole = 'guru_bk' untuk akun multi-peran yang punya sekolah
    if (isSuperAdminIdentity(counselor)) {
      try {
        localStorage.setItem('sikap_activeRole', counselor.schoolId ? 'guru_bk' : 'super_admin');
        localStorage.removeItem('sikap_viewMode');
      } catch {}
    }
    onLoginSuccess(
      {
        ...counselor,
        schoolId: sid,
        schoolNpsn: canonicalNpsn,
        schoolName: resolvedName,
      },
      schoolMismatchNotice
    );
  };

  const verifyUserDocAndProceed = async (
    uid: string,
    userEmail?: string | null,
    displayName?: string | null,
    preloadedDoc?: UserAccountDoc | null
  ) => {
    const isHardcodedSuperAdmin = isSuperAdminIdentity({ uid, email: userEmail || undefined });
    const userDoc = preloadedDoc || (await getUserDocFromFirestore(uid));

    if (isHardcodedSuperAdmin) {
      const saDoc = await ensureDefaultSuperAdminDoc(
        uid,
        userEmail || userDoc?.email,
        displayName || userDoc?.name,
        userDoc?.username
      );
      await proceedWithUserDoc(uid, saDoc, userEmail, displayName);
      return;
    }

    if (!userDoc) {
      await signOut(auth).catch(() => {});
      setUnregisteredGooglePrompt(true);
      setError('Email Google ini belum terdaftar. Silakan gunakan Daftar Guru BK atau Daftar Sekolah Baru.');
      return;
    }

    const accountSchoolLabel = String(
      userDoc.schoolName ||
      (userDoc.schoolId ? getSchoolConfig(sanitizeSchoolId(userDoc.schoolId)).schoolName : '') ||
      'sekolah Anda'
    ).trim();

    if (userDoc.status === 'rejected' || userDoc.approvalStatus === 'rejected') {
      await signOut(auth).catch(() => {});
      setError(
        userDoc.rejectionReason
          ? `Pendaftaran Anda ditolak: ${userDoc.rejectionReason}`
          : `Pendaftaran akun Anda ditolak oleh admin ${accountSchoolLabel}.`
      );
      return;
    }

    if (userDoc.isBlocked === true) {
      await signOut(auth).catch(() => {});
      setError(`Akun Anda dinonaktifkan oleh admin ${accountSchoolLabel}.`);
      return;
    }

    if (
      userDoc.isActive === false ||
      userDoc.isApproved !== true ||
      userDoc.status === 'pending' ||
      userDoc.approvalStatus === 'pending'
    ) {
      await signOut(auth).catch(() => {});
      setError(
        userDoc.pendingSchoolRequestId
          ? `Akun Anda menunggu persetujuan Super Admin untuk sekolah ${accountSchoolLabel}.`
          : `Akun Anda masih menunggu persetujuan admin ${accountSchoolLabel}.`
      );
      return;
    }

    await proceedWithUserDoc(userDoc.uid || userDoc.id || uid, userDoc, userEmail, displayName);
  };

  // Submit Login dengan Username/Email + Kata Sandi (GLOBAL — mengabaikan pilihan sekolah di layar)
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setUnregisteredGooglePrompt(false);
    setSuccessNotice(null);
    onClearExternalAuthMessage?.();

    const rawInput = username.trim();
    if (!rawInput || !password) {
      setError('Silakan masukkan Username atau Email dan Kata Sandi.');
      return;
    }

    setLoading(true);
    setAuthRegistrationInProgress(true);
    try {
      const cleanInput = rawInput.toLowerCase();

      // 1. Cari akun secara GLOBAL di Firestore `users` / `counselors` (tidak memfilter sekolah layar)
      const firestoreCheck = await verifyUsernamePasswordInFirestore(cleanInput, password);
      if (firestoreCheck.status === 'ok') {
        const matched = firestoreCheck.userDoc;
        const candidateAuthEmail = matched.authEmail || matched.email || usernameToSyntheticEmail(cleanInput);
        if (candidateAuthEmail) {
          try {
            await signInWithEmailAndPassword(auth, candidateAuthEmail, password);
          } catch {
            // Jika Firebase Email/Password belum aktif atau akun tersimpan via hash Firestore, lanjut dengan sesi anonim jika tersedia
            await ensureFirebaseAuth();
          }
        } else {
          await ensureFirebaseAuth();
        }

        const uid = matched.uid || matched.id || `usr_${normalizeUsername(cleanInput)}`;
        await proceedWithUserDoc(uid, matched, matched.email, matched.name);
        return;
      }

      if (
        firestoreCheck.status === 'pending' ||
        firestoreCheck.status === 'rejected' ||
        firestoreCheck.status === 'blocked'
      ) {
        setError(firestoreCheck.message);
        return;
      }

      // 2. Fallback: coba Firebase Auth langsung jika akun terdaftar lewat Firebase Email/Password tanpa hash lokal
      const matchedDoc = firestoreCheck.userDoc || (await findUserAccountByUsernameOrEmail(cleanInput));
      const isSuperAdminAttempt = isSuperAdminIdentity({ email: cleanInput, username: cleanInput });
      const candidateEmails = Array.from(
        new Set(
          [
            cleanInput.includes('@') ? cleanInput : '',
            isSuperAdminAttempt ? SUPER_ADMIN_EMAILS[0] : '',
            matchedDoc?.authEmail || '',
            matchedDoc?.email || '',
            !cleanInput.includes('@') ? usernameToSyntheticEmail(cleanInput) : ''
          ].filter(Boolean)
        )
      );

      let firebaseLoginSuccess = false;
      let lastAuthErr: any = null;
      for (const candidateEmail of candidateEmails) {
        try {
          const credential = await signInWithEmailAndPassword(auth, candidateEmail, password);
          await verifyUserDocAndProceed(credential.user.uid, credential.user.email, credential.user.displayName);
          firebaseLoginSuccess = true;
          break;
        } catch (authErr: any) {
          lastAuthErr = authErr;
        }
      }

      if (!firebaseLoginSuccess) {
        if (firestoreCheck.status === 'wrong_password') {
          setError('Username atau kata sandi salah. Periksa kembali akun Anda.');
        } else if (lastAuthErr && lastAuthErr?.code !== 'auth/operation-not-allowed' && lastAuthErr?.code !== 'auth/user-not-found') {
          setError(mapFirebaseAuthError(lastAuthErr).replace('Email atau kata sandi salah', 'Username atau kata sandi salah'));
        } else {
          setError('Username atau kata sandi salah. Jika belum memiliki akun, silakan klik "Daftar Guru BK" atau "Daftar Sekolah Baru".');
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Terjadi kesalahan saat masuk.');
    } finally {
      setAuthRegistrationInProgress(false);
      setLoading(false);
    }
  };

  // Login dengan Google (mencocokkan email/UID ke akun terdaftar — TIDAK membuat pendaftaran otomatis)
  const handleGoogleLogin = async () => {
    setError(null);
    setUnregisteredGooglePrompt(false);
    setSuccessNotice(null);
    onClearExternalAuthMessage?.();
    setLoading(true);
    setAuthRegistrationInProgress(true);

    try {
      const googleProvider = new GoogleAuthProvider();
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, googleProvider);
      const fbUser = result.user;

      // Cek SUPER_ADMIN terlebih dahulu
      if (isSuperAdminIdentity({ uid: fbUser.uid, email: fbUser.email || undefined })) {
        const saDoc = await ensureDefaultSuperAdminDoc(fbUser.uid, fbUser.email, fbUser.displayName);
        await proceedWithUserDoc(fbUser.uid, saDoc, fbUser.email, fbUser.displayName);
        return;
      }

      // Cari akun yang sudah terdaftar: utamakan UID, lalu cocokkan email secara GLOBAL di seluruh sekolah
      let existingDoc = await getUserDocFromFirestore(fbUser.uid);
      if (!existingDoc && fbUser.email) {
        existingDoc = await findUserAccountByUsernameOrEmail(fbUser.email);
      }

      if (!existingDoc) {
        await signOut(auth).catch(() => {});
        setUnregisteredGooglePrompt(true);
        setError('Email Google ini belum terdaftar. Silakan gunakan Daftar Guru BK atau Daftar Sekolah Baru.');
        return;
      }

      await verifyUserDocAndProceed(existingDoc.uid || existingDoc.id || fbUser.uid, fbUser.email, fbUser.displayName, existingDoc);
    } catch (err: any) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setAuthRegistrationInProgress(false);
      setLoading(false);
    }
  };

  // Submit Registrasi Akun Baru (Sekolah Terdaftar ATAU Pengajuan Sekolah Baru)
  const handleSaveNewAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessNotice(null);

    const cleanName = regName.trim();
    const cleanUsername = normalizeUsername(regUsername);
    const cleanEmail = regEmail.trim().toLowerCase();
    const cleanPassword = regPassword;

    if (!cleanName || !cleanUsername || !cleanPassword) {
      showToast('Nama Lengkap, Username, dan Kata Sandi wajib diisi.', 'error');
      return;
    }
    if (cleanUsername.length < 3) {
      showToast('Username minimal 3 karakter (huruf/angka tanpa spasi).', 'error');
      return;
    }
    if (cleanPassword.length < 6) {
      showToast('Kata Sandi minimal 6 karakter.', 'error');
      return;
    }

    if (isSuperAdminIdentity({ username: cleanUsername, email: cleanEmail })) {
      showToast('Akun Super Admin hanya dapat diatur melalui konfigurasi sistem.', 'error');
      return;
    }

    setIsSubmittingReg(true);
    setAuthRegistrationInProgress(true);
    try {
      // Validasi NPSN sekolah tujuan SEBELUM membuat akun di Firebase Auth
      let verifiedTargetSchoolId = '';
      let verifiedTargetSchoolName = '';
      let verifiedTargetSchoolNpsn = '';

      if (regMode === 'existing') {
        const typedNpsn = regSchoolNpsn.trim().replace(/[^0-9]/g, '');
        if (typedNpsn.length < 6) {
          showToast('Wajib mengisi NPSN sekolah Anda (minimal 6 digit angka).', 'error');
          return;
        }
        if (DEPRECATED_SUSUKAN_NPSNS.has(typedNpsn)) {
          showToast('NPSN 20320123 sudah digabung ke NPSN resmi 20320262 (SMP Negeri 2 Susukan).', 'error');
          return;
        }
        const localMatch = registeredSchools.find(
          (s) =>
            String(s.npsn || '').replace(/[^0-9]/g, '') === typedNpsn ||
            sanitizeSchoolId(s.schoolId || '') === `sch_${typedNpsn}`
        );
        if (localMatch) {
          verifiedTargetSchoolId = sanitizeSchoolId(localMatch.schoolId || `sch_${typedNpsn}`);
          verifiedTargetSchoolName = localMatch.schoolName || localMatch.namaSekolah || `Sekolah NPSN ${typedNpsn}`;
          verifiedTargetSchoolNpsn = String(localMatch.npsn || typedNpsn).replace(/[^0-9]/g, '');
        } else {
          const remoteCheck = await checkSchoolExistsByNpsn(typedNpsn);
          if (!remoteCheck.exists || !remoteCheck.school) {
            setRegNpsnStatus('not_found');
            showToast(
              `NPSN ${typedNpsn} belum terdaftar. Silakan ajukan lewat Daftar Sekolah Baru.`,
              'error'
            );
            return;
          }
          verifiedTargetSchoolId = sanitizeSchoolId(remoteCheck.schoolId || `sch_${typedNpsn}`);
          verifiedTargetSchoolName = remoteCheck.school.schoolName || remoteCheck.school.namaSekolah || `Sekolah NPSN ${typedNpsn}`;
          verifiedTargetSchoolNpsn = String(remoteCheck.npsn || typedNpsn).replace(/[^0-9]/g, '');
        }
      }

      // Wajib unik global: cek username DAN email di seluruh sekolah sebelum menulis apa pun
      const dupCheck = await checkGlobalUsernameEmailConflict({
        username: cleanUsername,
        email: cleanEmail
      });
      if (dupCheck.usernameTaken) {
        showToast('Username ini sudah terdaftar di ELING BK. Silakan gunakan username lain.', 'error');
        return;
      }
      if (dupCheck.emailTaken) {
        showToast('Email ini sudah terdaftar di ELING BK. Silakan gunakan email lain.', 'error');
        return;
      }

      const authEmailForFirebase = cleanEmail || usernameToSyntheticEmail(cleanUsername);
      let createdUid: string | undefined;

      try {
        const cred = await createUserWithEmailAndPassword(auth, authEmailForFirebase, cleanPassword);
        await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
        createdUid = cred.user.uid;
      } catch (fbRegErr: any) {
        const code = String(fbRegErr?.code || '').toLowerCase();
        if (code !== 'auth/operation-not-allowed' && code !== 'auth/email-already-in-use') {
          console.warn('[Register] Firebase Auth optional create note:', fbRegErr?.message || fbRegErr);
        }
      }

      if (regMode === 'new_school') {
        const cleanNewSchoolName = newSchoolNameInput.trim();
        const cleanNewNpsn = newSchoolNpsnInput.trim().replace(/[^0-9]/g, '');
        if (!cleanNewSchoolName || cleanNewNpsn.length < 6) {
          showToast('Nama Sekolah dan NPSN (minimal 6 digit angka) wajib diisi.', 'error');
          return;
        }

        if (DEPRECATED_SUSUKAN_NPSNS.has(cleanNewNpsn)) {
          setRegMode('existing');
          setRegSchoolNpsn('20320262');
          setRegJabatan('Guru Pembimbing BK');
          showToast(
            'NPSN 20320123 sudah digabung ke NPSN resmi 20320262 (SMP Negeri 2 Susukan). Dialihkan ke Daftar Guru BK.',
            'error'
          );
          return;
        }

        const newNameKey = normalizeSchoolNameKey(cleanNewSchoolName);
        const dupSchool = registeredSchools.find((s) => {
          const sNpsn = String(s.npsn || '').replace(/[^0-9]/g, '');
          const sNameKey = normalizeSchoolNameKey(s.schoolName || s.namaSekolah);
          return (
            sNpsn === cleanNewNpsn ||
            s.schoolId === `sch_${cleanNewNpsn}` ||
            (Boolean(newNameKey) && sNameKey === newNameKey)
          );
        });
        if (dupSchool) {
          setRegMode('existing');
          setRegSchoolNpsn(String(dupSchool.npsn || cleanNewNpsn).replace(/[^0-9]/g, ''));
          setRegJabatan('Guru Pembimbing BK');
          showToast(
            `Sekolah "${dupSchool.schoolName}" (NPSN ${dupSchool.npsn || cleanNewNpsn}) sudah terdaftar. Dialihkan ke Daftar Guru BK untuk bergabung.`,
            'error'
          );
          return;
        }

        await submitNewSchoolRegistrationInFirestore({
          requesterUid: createdUid,
          schoolName: newSchoolNameInput.trim(),
          npsn: cleanNewNpsn,
          schoolAddress: newSchoolAddressInput.trim(),
          principalName: newPrincipalNameInput.trim(),
          requesterName: cleanName,
          requesterNip: regNip.trim(),
          requesterJabatan: regJabatan.trim() || 'Admin Sekolah & Koordinator BK',
          username: cleanUsername,
          email: cleanEmail,
          authEmail: authEmailForFirebase,
          password: cleanPassword
        });

        setUsername('');
        setPassword('');
        setShowRegisterModal(false);
        if (auth.currentUser && !auth.currentUser.isAnonymous) {
          await signOut(auth).catch(() => {});
        }
        setSuccessNotice(
          `Menunggu persetujuan Super Admin untuk sekolah ${cleanNewSchoolName}. Pengajuan sekolah baru Anda akan aktif setelah disetujui.`
        );
        return;
      }

      // Mode: Daftar Guru BK — selalu kirim ke admin sekolah dari NPSN yang diisi (BUKAN sekolah layar)
      const parsedClasses = regClasses
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);

      await registerUsernameAccountInFirestore({
        uid: createdUid,
        name: cleanName,
        username: cleanUsername,
        password: cleanPassword,
        email: cleanEmail,
        authEmail: authEmailForFirebase,
        nip: regNip.trim() || '-',
        jabatan: regJabatan.trim() || 'Guru Pembimbing BK',
        allowedClasses: parsedClasses,
        schoolId: verifiedTargetSchoolId,
        schoolName: verifiedTargetSchoolName,
        schoolNpsn: verifiedTargetSchoolNpsn
      });

      setUsername('');
      setPassword('');
      setShowRegisterModal(false);
      if (auth.currentUser && !auth.currentUser.isAnonymous) {
        await signOut(auth).catch(() => {});
      }
      setSuccessNotice(
        `Pendaftaran berhasil! Akun guru Anda menunggu persetujuan admin ${verifiedTargetSchoolName}.`
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal mendaftarkan akun baru.', 'error');
    } finally {
      setAuthRegistrationInProgress(false);
      setIsSubmittingReg(false);
    }
  };

  const handleSendPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = forgotEmail.trim();
    if (!targetEmail) {
      showToast('Masukkan alamat email akun Anda.', 'error');
      return;
    }
    setIsSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      showToast('Tautan reset kata sandi telah dikirim ke email Anda.', 'success');
      setShowForgotModal(false);
      setForgotEmail('');
    } catch (err: any) {
      showToast(mapFirebaseAuthError(err), 'error');
    } finally {
      setIsSendingReset(false);
    }
  };

  const filteredSchools = useMemo(() => {
    if (!schoolSearch.trim()) return registeredSchools;
    const q = schoolSearch.toLowerCase();
    return registeredSchools.filter(
      (s) => s.schoolName.toLowerCase().includes(q) || (s.npsn && s.npsn.includes(q))
    );
  }, [registeredSchools, schoolSearch]);

  return (
    <div className="neo-auth-bg font-sans">
      <div className="neo-auth-shell flex flex-col justify-between p-4 sm:p-6 md:p-0 gap-4 md:gap-5">
        {/* Top Bar (Mobile < 768px unchanged) */}
        <header className="md:hidden w-full flex items-center justify-between gap-2 px-3 py-3 rounded-[16px] bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418]">
          <div className="flex items-center gap-2 min-w-0">
            {onBackToLanding && (
              <button
                type="button"
                onClick={onBackToLanding}
                aria-label="Kembali ke halaman pembuka"
                title="Kembali"
                className="w-8 h-8 rounded-[9px] bg-[#FAF9F5] hover:bg-[#F3F1EA] text-[#141418] border-[1.6px] border-[#141418] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" strokeWidth={2.4} />
              </button>
            )}
            <div className="w-9 h-9 rounded-[10px] bg-white border-[1.5px] border-[#141418] overflow-hidden flex items-center justify-center p-0.5 shrink-0">
              <img
                src={appLogo}
                alt="ELING BK"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <h1
                className="text-[20px] font-extrabold text-[#141418] tracking-[-0.04em] leading-none"
                style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
              >
                ELING BK<span className="text-[#FF5C35]">.</span>
              </h1>
              <p className="text-[9.5px] text-[#52525B] font-semibold mt-1 truncate">
                elektronik layanan, informasi, lan ngelingake guru bk
              </p>
              <p className="font-mono text-[9px] text-[#52525B]/80 font-bold mt-0.5 truncate">
                {currentSchool.schoolName} {currentSchool.npsn ? `• NPSN ${currentSchool.npsn}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSchoolModal(true)}
            className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#FFC224] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] rounded-[10px] text-[10.5px] font-extrabold cursor-pointer whitespace-nowrap shrink-0 active:translate-y-[1.5px] active:shadow-none"
            title="Ganti database sekolah"
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Ganti</span>
          </button>
        </header>

        {/* Main Adaptive Content: Mobile 1-col unchanged, Tablet/Laptop wide 2-col */}
        <main className="w-full my-auto md:grid md:grid-cols-12 md:gap-6 md:items-stretch">
          {/* Desktop / Tablet Left Brand & School Panel */}
          <aside className="hidden md:flex md:col-span-6 lg:col-span-7 flex-col justify-between bg-[#141418] text-white border-[2px] border-[#141418] shadow-[4px_4px_0px_#FFC224] rounded-[24px] p-7 lg:p-9 space-y-6">
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {onBackToLanding && (
                    <button
                      type="button"
                      onClick={onBackToLanding}
                      aria-label="Kembali ke halaman pembuka"
                      title="Kembali"
                      className="w-10 h-10 rounded-[12px] bg-white/10 hover:bg-white/20 text-white border border-white/25 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    >
                      <ArrowLeft className="w-4 h-4" strokeWidth={2.4} />
                    </button>
                  )}
                  <div className="w-12 h-12 rounded-[14px] bg-white border-[1.8px] border-[#141418] overflow-hidden flex items-center justify-center p-1 shrink-0">
                    <img
                      src={appLogo}
                      alt="ELING BK"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <h1
                      className="text-[28px] lg:text-[32px] font-extrabold text-white tracking-[-0.04em] leading-none"
                      style={{ fontFamily: '"Bricolage Grotesque", sans-serif', color: '#FFFFFF' }}
                    >
                      ELING BK<span className="text-[#FFC224]">.</span>
                    </h1>
                    <p className="text-[11.5px] text-white/75 font-semibold mt-1">
                      Elektronik Layanan, Informasi, lan Ngelingake Guru BK
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-2">
                <span className="inline-block font-mono text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#FFC224] text-[#141418]">
                  Ruang Kerja Bimbingan &amp; Konseling
                </span>
                <h2
                  className="text-[24px] lg:text-[28px] font-extrabold leading-[1.15] tracking-[-0.025em] text-white"
                  style={{ fontFamily: '"Bricolage Grotesque", sans-serif', color: '#FFFFFF' }}
                >
                  Eling layanane, rapi laporane, tepat tindak lanjute.
                </h2>
                <p className="text-[13px] lg:text-[13.5px] text-white/75 leading-relaxed max-w-[460px]">
                  Kelola rujukan guru, absensi, jurnal harian, layanan konseling, evaluasi program, dan dokumen PDF standar dinas dalam satu platform yang aman per sekolah.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 pt-1">
                {[
                  { title: 'Rujukan & Wali', desc: 'Pantau kasus & pelimpahan cepat', accent: 'bg-[#FF5C35]' },
                  { title: 'Layanan & Jurnal', desc: 'Catat harian & riwayat per siswa', accent: 'bg-[#2D6BFF]' },
                  { title: 'Dokumen BK PDF', desc: 'Cetak rekap & surat standar dinas', accent: 'bg-[#00C875]' },
                ].map((feat) => (
                  <div
                    key={feat.title}
                    className="p-3 rounded-[14px] bg-white/[0.07] border border-white/15 space-y-1.5"
                  >
                    <span className={`block w-2.5 h-2.5 rounded-full ${feat.accent}`} />
                    <p className="text-[12px] font-extrabold text-white leading-tight">{feat.title}</p>
                    <p className="text-[10.5px] text-white/65 leading-snug">{feat.desc}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Active School Display & Switcher */}
            <div className="p-4 rounded-[16px] bg-white text-[#141418] border-[1.8px] border-[#141418] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B]">
                  Tampilan Sebelum Login
                </p>
                <p className="text-[14px] font-extrabold text-[#141418] truncate mt-0.5">
                  {currentSchool.schoolName}
                </p>
                {currentSchool.npsn && (
                  <p className="font-mono text-[10px] font-bold text-[#52525B]">
                    NPSN {currentSchool.npsn}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowSchoolModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-[#FFC224] hover:bg-[#FFB700] text-[#141418] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] rounded-[12px] text-[11.5px] font-extrabold cursor-pointer whitespace-nowrap shrink-0 active:translate-y-[1px] active:shadow-none"
                title="Ganti database sekolah"
              >
                <Building2 className="w-4 h-4" />
                <span>Ganti Sekolah</span>
              </button>
            </div>
          </aside>

          {/* Right Column: Login Card */}
          <div className="md:col-span-6 lg:col-span-5 bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] md:shadow-[4px_4px_0px_#141418] p-5 md:p-7 rounded-[20px] md:rounded-[24px] flex flex-col justify-center space-y-4">
          <div className="text-center md:text-left space-y-1 pb-1">
            <h2 className="text-xl md:text-[22px] font-extrabold text-[#0b1c30] tracking-tight">
              Masuk Guru &amp; Petugas BK
            </h2>
            <p className="text-xs md:text-[13px] text-[#3d4947]">
              Silakan masuk menggunakan username dan kata sandi akun Anda.
            </p>
          </div>

          {error && (
            <div className="p-3 bg-red-50/80 backdrop-blur-md border border-red-200/80 rounded-2xl text-xs text-red-800 font-semibold space-y-2">
              <div className="flex gap-2 items-start">
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {unregisteredGooglePrompt && (
                <div className="flex flex-wrap gap-2 pl-6">
                  <button
                    type="button"
                    onClick={() => openRegisterModal('existing')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#00685f] text-white text-[11px] font-bold cursor-pointer hover:bg-[#005049]"
                  >
                    Daftar Guru BK
                  </button>
                  <button
                    type="button"
                    onClick={() => openRegisterModal('new_school')}
                    className="px-2.5 py-1.5 rounded-lg bg-white text-[#141418] border border-[#141418]/25 text-[11px] font-bold cursor-pointer hover:bg-gray-50"
                  >
                    Daftar Sekolah Baru
                  </button>
                </div>
              )}
            </div>
          )}

          {successNotice && (
            <div className="p-3 bg-emerald-50/80 backdrop-blur-md border border-emerald-200/80 rounded-2xl text-xs text-emerald-800 font-semibold flex gap-2 items-center">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successNotice}</span>
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit} autoComplete="off">
            <div className="space-y-1">
              <label htmlFor="login-username" className="block text-xs font-bold text-[#0b1c30]">
                Username
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-500">
                  <User className="h-4 w-4" />
                </div>
                <input
                  id="login-username"
                  name="bk_login_username"
                  type="text"
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setError(null);
                    setUnregisteredGooglePrompt(false);
                    onClearExternalAuthMessage?.();
                  }}
                  className="block w-full pl-10 pr-3 py-2.5 bg-white border-[1.8px] border-[#141418] rounded-[12px] text-sm text-[#141418] placeholder-[#52525B]/60 focus:outline-none focus:border-[#2D6BFF] focus:shadow-[2px_2px_0px_#2D6BFF] transition-all"
                  placeholder="Masukkan username atau email"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between items-center">
                <label htmlFor="login-password" className="block text-xs font-bold text-[#0b1c30]">
                  Kata Sandi
                </label>
                <button
                  type="button"
                  onClick={() => setShowForgotModal(true)}
                  className="text-[11px] text-[#00685f] hover:underline font-semibold cursor-pointer"
                >
                  Lupa sandi?
                </button>
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-500">
                  <Lock className="h-4 w-4" />
                </div>
                <input
                  id="login-password"
                  name="bk_login_password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                    onClearExternalAuthMessage?.();
                  }}
                  className="block w-full pl-10 pr-10 py-2.5 bg-white border-[1.8px] border-[#141418] rounded-[12px] text-sm text-[#141418] placeholder-[#52525B]/60 focus:outline-none focus:border-[#2D6BFF] focus:shadow-[2px_2px_0px_#2D6BFF] transition-all"
                  placeholder="Masukkan kata sandi"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-600 transition-colors cursor-pointer"
                  title={showPassword ? 'Sembunyikan' : 'Tampilkan'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="pt-1 space-y-2.5">
              <button
                type="submit"
                disabled={loading}
                className="w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-[12px] text-sm font-extrabold text-white liquid-glass-primary focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#141418] cursor-pointer disabled:opacity-50"
              >
                {loading ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>Masuk</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl liquid-glass-btn text-xs font-bold text-[#0b1c30] cursor-pointer disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                  <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.08.72-2.46 1.16-4.225 1.16-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.2 7.23 24 12 24Z" />
                  <path fill="#FBBC05" d="M5.02 14.01c-.25-.74-.39-1.53-.39-2.34s.14-1.6.39-2.34V6.19H1.01C.37 7.47 0 8.9 0 11.67c0 2.77.37 4.2 1.01 5.48l4.01-3.14Z" />
                  <path fill="#EA4335" d="M12 4.75c1.79 0 3.4.62 4.66 1.83l3.5-3.5C18.07 1.19 15.3 0 12 0 7.23 0 3.05 2.8 1.01 6.86l4.01 3.14c.98-2.95 3.73-5.25 6.98-5.25Z" />
                </svg>
                <span>Masuk dengan Google</span>
              </button>
            </div>
          </form>

          <div className="pt-4 border-t border-[#bcc9c6]/30 flex flex-col items-center gap-1.5 text-center">
            <div className="w-full flex items-center justify-between text-xs text-[#3d4947]">
              <span className="text-gray-500 text-[11px]">Belum memiliki akun?</span>
              <button
                type="button"
                onClick={() => openRegisterModal('existing')}
                className="inline-flex items-center gap-1 font-bold text-[#00685f] hover:underline cursor-pointer text-xs"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Daftar Guru BK</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => openRegisterModal('new_school')}
              className="text-[11px] font-semibold text-[#52525B] hover:text-[#00685f] hover:underline cursor-pointer"
            >
              Daftar Sekolah Baru
            </button>
          </div>

          <div className="pt-3 border-t border-[#bcc9c6]/25 flex items-center justify-center gap-1.5 text-[10px] text-gray-500">
            <ShieldCheck className="w-3.5 h-3.5 text-[#00685f]" />
            <span>Login aman dengan Username &amp; Persetujuan Admin</span>
          </div>
        </div>
      </main>

      <footer className="w-full text-center text-[11px] text-[#3d4947]/80 font-semibold pt-4">
        ELING BK • Eling layanane, rapi laporane.
      </footer>

      {/* Modal Lupa Sandi */}
      {showForgotModal && (
        <div className="fixed inset-0 bg-[#0b1c30]/45 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="liquid-glass-strong rounded-3xl max-w-sm w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200/50">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-teal-50/80 text-[#00685f] rounded-xl">
                  <Lock className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-sm text-[#0b1c30]">Reset Kata Sandi</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendPasswordReset} className="space-y-3">
              <p className="text-xs text-[#3d4947] leading-relaxed">
                Untuk akun Username biasa, silakan hubungi Koordinator BK / Admin sekolah untuk mengatur ulang kata sandi di menu Pengaturan &gt; Hak Akses. Jika akun terhubung dengan email Firebase, masukkan email di bawah:
              </p>
              <input
                type="email"
                required
                autoComplete="off"
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                placeholder="email@sekolah.sch.id"
                className="w-full text-xs p-2.5 bg-white/65 border border-white/80 rounded-xl focus:bg-white/90 focus:ring-2 focus:ring-[#00685f]/25 focus:border-[#00685f]/60"
              />
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowForgotModal(false)}
                  className="px-4 py-2 liquid-glass-btn text-gray-600 text-xs font-bold rounded-xl cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={isSendingReset}
                  className="px-4 py-2 liquid-glass-primary text-white text-xs font-bold rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {isSendingReset ? 'Mengirim...' : 'Kirim Reset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Switch Sekolah */}
      {showSchoolModal && (
        <div className="fixed inset-0 bg-[#0b1c30]/45 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="liquid-glass-strong rounded-3xl max-w-md w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-teal-50 text-[#00685f] rounded-xl">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[#0b1c30]">Pilih Sekolah</h3>
                  <p className="text-[10px] text-gray-500">Hanya mengganti tampilan &amp; halaman publik sebelum login</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSchoolModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">

              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-gray-700">Sekolah Terdaftar Aktif</span>
                <button
                  type="button"
                  onClick={() => openRegisterModal('new_school')}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#00685f] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Daftarkan Sekolah Baru</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-[#00685f]" />
                <input
                  type="text"
                  placeholder="Cari nama sekolah atau NPSN..."
                  value={schoolSearch}
                  onChange={(e) => setSchoolSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white/65 backdrop-blur-sm border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] shadow-[inset_0_1px_2px_rgba(11,28,48,0.04)]"
                />
              </div>

              <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                {filteredSchools.map((s) => {
                  const isCurrent = (s.schoolId || s.npsn) === (currentSchool.schoolId || currentSchool.npsn);
                  return (
                    <div
                      key={s.schoolId || s.npsn || s.schoolName}
                      className={`p-2.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                        isCurrent
                          ? 'bg-teal-500/12 border-[#00685f]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]'
                          : 'bg-white/55 hover:bg-white/80 border-white/75'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0b1c30] truncate">{s.schoolName}</p>
                        <p className="text-[10px] text-gray-500 truncate">
                          NPSN: {s.npsn || '20320262'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSelectSchool(s)}
                        disabled={isCurrent}
                        className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all ${
                          isCurrent
                            ? 'bg-teal-100/80 text-[#00685f] cursor-default'
                            : 'liquid-glass-primary text-white cursor-pointer'
                        }`}
                      >
                        {isCurrent ? 'Aktif' : 'Pilih'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Registrasi Akun Guru / Sekolah Baru */}
      {showRegisterModal && (
        <div className="fixed inset-0 bg-[#0b1c30]/45 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="liquid-glass-strong rounded-3xl max-w-md w-full p-6 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-white/60">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-teal-500/12 text-[#00685f] rounded-xl border border-white/70">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[#0b1c30]">
                    {regMode === 'new_school' ? 'Daftarkan Sekolah Baru' : 'Daftar Akun Guru BK Baru'}
                  </h3>
                  <p className="text-[10px] text-gray-500">
                    {regMode === 'new_school'
                      ? 'Menunggu persetujuan Super Admin sebelum sekolah aktif & bisa login'
                      : 'Akun menunggu persetujuan Admin Sekolah sebelum dapat login'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="text-gray-400 hover:text-gray-700 p-1.5 rounded-xl hover:bg-white/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Segmented Mode Switcher */}
            <div className="grid grid-cols-2 gap-1.5 bg-slate-900/5 backdrop-blur-sm border border-white/60 p-1 rounded-2xl">
              <button
                type="button"
                onClick={() => {
                  setRegMode('existing');
                  if (regJabatan === 'Koordinator BK & Administrator Sekolah' || regJabatan === 'Admin Sekolah & Koordinator BK') {
                    setRegJabatan('Guru Pembimbing BK');
                  }
                }}
                className={`py-2 px-2.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                  regMode === 'existing'
                    ? 'liquid-glass-primary text-white'
                    : 'text-[#3d4947] hover:text-[#0b1c30] hover:bg-white/50'
                }`}
              >
                Sekolah Sudah Ada
              </button>
              <button
                type="button"
                onClick={() => {
                  setRegMode('new_school');
                  setRegJabatan('Admin Sekolah & Koordinator BK');
                }}
                className={`py-2 px-2.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                  regMode === 'new_school'
                    ? 'liquid-glass-primary text-white'
                    : 'text-[#3d4947] hover:text-[#0b1c30] hover:bg-white/50'
                }`}
              >
                Daftarkan Sekolah Baru
              </button>
            </div>

            <form onSubmit={handleSaveNewAccount} className="space-y-3" autoComplete="off">
              {regMode === 'existing' ? (
                <div className="space-y-2 p-3 bg-teal-500/8 backdrop-blur-sm rounded-2xl border border-teal-500/20">
                  <label className="text-[11px] font-bold text-gray-800 block">
                    NPSN Sekolah Anda <span className="text-red-500">*</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      autoComplete="off"
                      value={regSchoolNpsn}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/[^0-9]/g, '');
                        setRegSchoolNpsn(cleaned);
                      }}
                      placeholder="Masukkan 8 digit NPSN sekolah Anda"
                      className="flex-1 text-xs p-2.5 bg-white/85 border border-white/90 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-mono font-bold text-[#0b1c30]"
                    />
                    <button
                      type="button"
                      onClick={() => void lookupRegistrationNpsn(regSchoolNpsn)}
                      disabled={regNpsnStatus === 'checking' || regSchoolNpsn.length < 6}
                      className="px-3 py-2 rounded-xl bg-[#00685f] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {regNpsnStatus === 'checking' ? 'Cek...' : 'Cek'}
                    </button>
                  </div>

                  {regNpsnStatus === 'found' && regSchoolName && (
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 space-y-0.5">
                      <p className="font-bold flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>{regSchoolName}</span>
                      </p>
                      <p className="text-[10px] text-emerald-800 pl-5">
                        NPSN <span className="font-mono font-bold">{regSchoolNpsn}</span> • Pendaftaran akan dikirim ke admin <strong>{regSchoolName}</strong> untuk disetujui.
                      </p>
                    </div>
                  )}

                  {regNpsnStatus === 'deprecated' && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-900 space-y-1.5">
                      <p className="font-semibold">
                        NPSN 20320123 sudah digabung ke NPSN resmi 20320262 (SMP Negeri 2 Susukan).
                      </p>
                      <button
                        type="button"
                        onClick={() => setRegSchoolNpsn('20320262')}
                        className="px-2.5 py-1 rounded-lg bg-[#00685f] text-white text-[10px] font-bold cursor-pointer"
                      >
                        Gunakan 20320262
                      </button>
                    </div>
                  )}

                  {regNpsnStatus === 'not_found' && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-900 space-y-1.5">
                      <p className="font-semibold">
                        NPSN <span className="font-mono">{regSchoolNpsn}</span> belum terdaftar. Silakan ajukan lewat Daftar Sekolah Baru.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setNewSchoolNpsnInput(regSchoolNpsn);
                          setRegMode('new_school');
                          setRegJabatan('Admin Sekolah & Koordinator BK');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#141418] text-white text-[10px] font-bold cursor-pointer"
                      >
                        Buka Daftar Sekolah Baru
                      </button>
                    </div>
                  )}

                  {regNpsnStatus === 'idle' && (
                    <p className="text-[10px] text-gray-500">
                      Pendaftaran dikirim ke admin sekolah sesuai NPSN yang Anda isi, bukan sekolah yang sedang tampil di layar.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5 p-3 bg-amber-50/70 backdrop-blur-sm rounded-2xl border border-amber-300/60">
                  <p className="text-[11px] text-amber-900 font-semibold leading-snug">
                    Menunggu persetujuan Super Admin: sekolah dan akun Admin Sekolah baru hanya aktif setelah disetujui oleh Super Admin.
                  </p>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-gray-700 block">
                      Nama Sekolah <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={newSchoolNameInput}
                      onChange={(e) => setNewSchoolNameInput(e.target.value)}
                      placeholder="Contoh: SMP Negeri 1 Contoh"
                      className="w-full text-xs p-2.5 bg-white/75 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-gray-700 block">
                        NPSN <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={newSchoolNpsnInput}
                        onChange={(e) => setNewSchoolNpsnInput(e.target.value.replace(/[^0-9]/g, ''))}
                        placeholder="8 digit NPSN"
                        className="w-full text-xs p-2.5 bg-white/75 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-mono font-bold text-[#00685f]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-gray-700 block">
                        Kepala Sekolah
                      </label>
                      <input
                        type="text"
                        value={newPrincipalNameInput}
                        onChange={(e) => setNewPrincipalNameInput(e.target.value)}
                        placeholder="Opsional"
                        className="w-full text-xs p-2.5 bg-white/75 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-gray-700 block">
                      Alamat Sekolah
                    </label>
                    <input
                      type="text"
                      value={newSchoolAddressInput}
                      onChange={(e) => setNewSchoolAddressInput(e.target.value)}
                      placeholder="Jl. Raya Utama No. 12"
                      className="w-full text-xs p-2.5 bg-white/75 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">
                  Nama Lengkap &amp; Gelar <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Contoh: Dra. Siti Rahayu, M.Pd."
                  className="w-full text-xs p-2.5 bg-white/65 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">
                    NIP Guru (Opsional)
                  </label>
                  <input
                    type="text"
                    value={regNip}
                    onChange={(e) => setRegNip(e.target.value)}
                    placeholder="NIP"
                    className="w-full text-xs p-2.5 bg-white/65 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">
                    Jabatan / Peran
                  </label>
                  <input
                    type="text"
                    value={regJabatan}
                    onChange={(e) => setRegJabatan(e.target.value)}
                    placeholder={regMode === 'new_school' ? 'Koordinator BK Sekolah' : 'Guru Pembimbing BK'}
                    className="w-full text-xs p-2.5 bg-white/65 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">
                    Username <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    name="reg_username"
                    required
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value.replace(/\s+/g, ''))}
                    placeholder="Contoh: budi_bk"
                    className="w-full text-xs p-2.5 bg-white/65 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-medium text-[#0b1c30]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">
                    Email (Opsional)
                  </label>
                  <input
                    type="email"
                    name="reg_email"
                    autoComplete="off"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="Opsional"
                    className="w-full text-xs p-2.5 bg-white/65 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-medium text-[#0b1c30]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">
                  Kata Sandi (min. 6 karakter) <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showRegPassword ? 'text' : 'password'}
                    name="reg_password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Buat kata sandi minimal 6 karakter"
                    className="w-full text-xs p-2.5 pr-8 bg-white/65 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword(!showRegPassword)}
                    className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer"
                  >
                    {showRegPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              {regMode === 'existing' && (
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">
                    Kelas Bimbingan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={regClasses}
                    onChange={(e) => setRegClasses(e.target.value)}
                    placeholder="Contoh: 7A, 7B, 7C (kosongkan jika semua kelas)"
                    className="w-full text-xs p-2.5 bg-white/65 border border-white/80 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-white/60">
                <button
                  type="button"
                  onClick={() => setShowRegisterModal(false)}
                  disabled={isSubmittingReg}
                  className="px-4 py-2 liquid-glass-btn text-[#3d4947] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingReg}
                  className="px-4 py-2 liquid-glass-primary disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
                >
                  {isSubmittingReg ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Mengirim...</span>
                    </>
                  ) : (
                    <span>{regMode === 'new_school' ? 'Ajukan Sekolah Baru' : 'Ajukan Pendaftaran'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
