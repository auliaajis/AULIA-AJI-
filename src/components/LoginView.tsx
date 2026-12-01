import React, { useState, useEffect, useMemo } from 'react';
import {
  Eye,
  EyeOff,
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
  registerSchoolToFirestore,
  createUserRegistrationInFirestore,
  registerUsernameAccountInFirestore,
  verifyUsernamePasswordInFirestore,
  findUserAccountByUsernameOrEmail,
  hasActiveAdminInSchool,
  ensureFirebaseAuth,
  getUserDocFromFirestore,
  setAuthRegistrationInProgress,
  UserAccountDoc
} from '../utils/firestoreSync';
import { normalizeUsername, usernameToSyntheticEmail } from '../utils/passwordAuth';
import {
  getSchoolConfig,
  getRegisteredSchools,
  switchSchoolWorkspace,
  sanitizeSchoolId,
  SchoolConfig
} from '../utils/schoolConfig';
import { showToast } from '../utils/toast';

interface LoginViewProps {
  allCounselors?: Counselor[];
  externalAuthMessage?: string | null;
  onClearExternalAuthMessage?: () => void;
  onLoginSuccess: (counselor: Counselor) => void;
  onCreateNewCounselor?: (newCounselor: Counselor, makeActive?: boolean) => void;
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
  const cleanNpsn = userDoc.schoolNpsn ? String(userDoc.schoolNpsn).replace(/[^0-9a-zA-Z]/g, '') : '';
  const resolvedSchoolId =
    (userDoc.schoolId ? sanitizeSchoolId(userDoc.schoolId) : '') ||
    (cleanNpsn ? sanitizeSchoolId(cleanNpsn) : 'sch_20320123');

  return {
    id: uid,
    uid,
    name: userDoc.name || userDoc.displayName || fallbackName || 'Guru Pembimbing BK',
    role: userDoc.role || 'guru',
    jabatan: userDoc.jabatan || (userDoc.role === 'admin' ? 'Koordinator BK & Administrator Sekolah' : 'Guru Pembimbing BK'),
    nip: userDoc.nip || '-',
    avatar: userDoc.avatar || '',
    allowedClasses: Array.isArray(userDoc.allowedClasses) ? userDoc.allowedClasses : [],
    email: userDoc.email || fallbackEmail || '',
    phone: userDoc.phone || '',
    username: userDoc.username || (userDoc.email ? userDoc.email.split('@')[0] : ''),
    isApproved: userDoc.isApproved === true,
    status: userDoc.status || 'active',
    approvalStatus: userDoc.approvalStatus || 'approved',
    isBlocked: userDoc.isBlocked === true,
    schoolId: resolvedSchoolId,
    schoolNpsn: cleanNpsn || '',
    schoolName: userDoc.schoolName || getSchoolConfig(resolvedSchoolId).schoolName || ''
  };
}

export default function LoginView({
  externalAuthMessage,
  onClearExternalAuthMessage,
  onLoginSuccess
}: LoginViewProps) {
  const [currentSchool, setCurrentSchool] = useState<SchoolConfig>(() => getSchoolConfig());
  const [registeredSchools, setRegisteredSchools] = useState<SchoolConfig[]>(() => getRegisteredSchools());
  const [showSchoolModal, setShowSchoolModal] = useState(false);
  const [schoolSearch, setSchoolSearch] = useState('');

  // Form registrasi sekolah baru
  const [isRegisteringSchool, setIsRegisteringSchool] = useState(false);
  const [newSchoolName, setNewSchoolName] = useState('');
  const [newSchoolNpsn, setNewSchoolNpsn] = useState('');
  const [newSchoolAddress, setNewSchoolAddress] = useState('');
  const [newPrincipalName, setNewPrincipalName] = useState('');
  const [newPrincipalNip, setNewPrincipalNip] = useState('');

  // State login: selalu kosong saat pertama dibuka (zero autofill)
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Modal lupa sandi & registrasi guru baru
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [schoolHasAdmin, setSchoolHasAdmin] = useState<boolean>(true);

  // Form registrasi akun guru baru (kosong saat dibuka)
  const [regSchoolId, setRegSchoolId] = useState<string>(() => currentSchool.schoolId || 'sch_20320123');
  const [regSchoolNpsn, setRegSchoolNpsn] = useState<string>(() => currentSchool.npsn || '20320123');
  const [regSchoolName, setRegSchoolName] = useState<string>(() => currentSchool.schoolName || 'SMP N 2 Susukan');
  const [regSchoolAddress, setRegSchoolAddress] = useState<string>(() => currentSchool.schoolAddress || '');
  const [regName, setRegName] = useState('');
  const [regNip, setRegNip] = useState('');
  const [regJabatan, setRegJabatan] = useState('Guru Pembimbing BK');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regClasses, setRegClasses] = useState('');
  const [isSubmittingReg, setIsSubmittingReg] = useState(false);

  // Sub-modal Daftarkan Sekolah Baru dari form registrasi akun
  const [showNewSchoolSubModal, setShowNewSchoolSubModal] = useState(false);
  const [subNewSchoolName, setSubNewSchoolName] = useState('');
  const [subNewSchoolNpsn, setSubNewSchoolNpsn] = useState('');
  const [subNewSchoolAddress, setSubNewSchoolAddress] = useState('');
  const [isRegisteringSubSchool, setIsRegisteringSubSchool] = useState(false);

  useEffect(() => {
    if (externalAuthMessage) {
      setError(externalAuthMessage);
    }
  }, [externalAuthMessage]);

  useEffect(() => {
    if (!showRegisterModal) return;
    let cancelled = false;
    hasActiveAdminInSchool(regSchoolId).then((hasAdm) => {
      if (!cancelled) setSchoolHasAdmin(hasAdm);
    });
    return () => {
      cancelled = true;
    };
  }, [showRegisterModal, regSchoolId]);

  useEffect(() => {
    const handleSchoolUpdated = () => {
      const cfg = getSchoolConfig();
      setCurrentSchool(cfg);
      setRegisteredSchools(getRegisteredSchools());
    };
    window.addEventListener('bk_school_config_updated', handleSchoolUpdated);
    window.addEventListener('bk_school_changed', handleSchoolUpdated);

    fetchSchoolsCollection().then((schools) => {
      if (schools && schools.length > 0) {
        setRegisteredSchools(schools);
      }
    });

    const unsubSchools = listenToSchoolsCollection((schools) => {
      if (schools && schools.length > 0) {
        setRegisteredSchools(schools);
      }
    });

    return () => {
      window.removeEventListener('bk_school_config_updated', handleSchoolUpdated);
      window.removeEventListener('bk_school_changed', handleSchoolUpdated);
      unsubSchools();
    };
  }, []);

  const handleSelectSchool = (school: SchoolConfig) => {
    const switched = switchSchoolWorkspace(school);
    setCurrentSchool(switched);
    setShowSchoolModal(false);
    setError(null);
    setUsername('');
    setPassword('');
    setSuccessNotice(`Sekolah aktif diatur ke ${switched.schoolName} (NPSN: ${switched.npsn || '-'}).`);
  };

  const handleSaveNewSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSchoolName.trim() || !newSchoolNpsn.trim()) {
      showToast('Nama Sekolah dan NPSN wajib diisi.', 'error');
      return;
    }
    const cleanNpsn = newSchoolNpsn.trim().replace(/[^0-9a-zA-Z]/g, '');
    const newSchool: SchoolConfig = {
      schoolName: newSchoolName.trim(),
      npsn: cleanNpsn,
      schoolAddress: newSchoolAddress.trim() || 'Alamat Sekolah',
      principalName: newPrincipalName.trim() || 'Kepala Sekolah',
      principalNip: newPrincipalNip.trim() || '-',
      governmentName: 'PEMERINTAH KABUPATEN / KOTA',
      departmentName: 'DINAS PENDIDIKAN'
    };
    const created = await registerSchoolToFirestore(newSchool);
    const switched = switchSchoolWorkspace(created);
    setCurrentSchool(switched);
    setRegisteredSchools(getRegisteredSchools());
    setIsRegisteringSchool(false);
    setShowSchoolModal(false);

    setNewSchoolName('');
    setNewSchoolNpsn('');
    setNewSchoolAddress('');
    setNewPrincipalName('');
    setNewPrincipalNip('');
    setSuccessNotice(`Sekolah "${switched.schoolName}" berhasil didaftarkan.`);
  };

  const proceedWithUserDoc = (uid: string, userDoc: UserAccountDoc, userEmail?: string | null, displayName?: string | null) => {
    const counselor = buildCounselorFromUserDoc(uid, userDoc, userEmail, displayName);
    const targetCfg = getSchoolConfig(counselor.schoolId);
    switchSchoolWorkspace({
      ...targetCfg,
      schoolId: counselor.schoolId,
      schoolName: counselor.schoolName || targetCfg.schoolName,
      npsn: counselor.schoolNpsn || targetCfg.npsn
    });
    onLoginSuccess(counselor);
  };

  const verifyUserDocAndProceed = async (uid: string, userEmail?: string | null, displayName?: string | null) => {
    const userDoc = await getUserDocFromFirestore(uid);

    if (!userDoc) {
      await signOut(auth).catch(() => {});
      setError('Akun kamu masih menunggu persetujuan Admin. Hubungi Koordinator BK.');
      return;
    }

    if (userDoc.status === 'rejected' || userDoc.approvalStatus === 'rejected') {
      await signOut(auth).catch(() => {});
      setError('Pendaftaran akun Anda ditolak oleh Admin. Hubungi Koordinator BK.');
      return;
    }

    if (userDoc.isBlocked === true) {
      await signOut(auth).catch(() => {});
      setError('Akun Anda dinonaktifkan oleh Admin. Hubungi Koordinator BK.');
      return;
    }

    if (userDoc.isApproved !== true || userDoc.status === 'pending' || userDoc.approvalStatus === 'pending') {
      await signOut(auth).catch(() => {});
      setError('Akun kamu masih menunggu persetujuan Admin. Hubungi Koordinator BK.');
      return;
    }

    proceedWithUserDoc(uid, userDoc, userEmail, displayName);
  };

  // Submit Login dengan Username + Kata Sandi
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessNotice(null);
    onClearExternalAuthMessage?.();

    const rawInput = username.trim();
    if (!rawInput || !password) {
      setError('Silakan masukkan Username dan Kata Sandi.');
      return;
    }

    setLoading(true);
    setAuthRegistrationInProgress(true);
    try {
      const cleanInput = rawInput.toLowerCase();
      const preferredSchoolId = currentSchool.schoolId || 'sch_20320123';

      // 1. Cek kecocokan akun di Firestore `users` / `counselors` via username atau email
      const firestoreCheck = await verifyUsernamePasswordInFirestore(cleanInput, password, preferredSchoolId);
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
        proceedWithUserDoc(uid, matched, matched.email, matched.name);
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
      const matchedDoc = firestoreCheck.userDoc || (await findUserAccountByUsernameOrEmail(cleanInput, preferredSchoolId));
      const candidateEmails = Array.from(
        new Set(
          [
            cleanInput.includes('@') ? cleanInput : '',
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
          setError('Username atau kata sandi salah. Jika belum memiliki akun, silakan klik "Daftar Guru BK".');
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Terjadi kesalahan saat masuk.');
    } finally {
      setAuthRegistrationInProgress(false);
      setLoading(false);
    }
  };

  // Login / Registrasi dengan Google
  const handleGoogleLogin = async () => {
    setError(null);
    setSuccessNotice(null);
    onClearExternalAuthMessage?.();
    setLoading(true);
    setAuthRegistrationInProgress(true);

    try {
      const googleProvider = new GoogleAuthProvider();
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, googleProvider);
      const fbUser = result.user;

      const existingDoc = await getUserDocFromFirestore(fbUser.uid);
      if (!existingDoc) {
        const targetSchoolId = sanitizeSchoolId(currentSchool.schoolId || currentSchool.npsn || 'sch_20320123');
        const { isFirstAdmin } = await createUserRegistrationInFirestore({
          uid: fbUser.uid,
          name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Guru BK',
          email: fbUser.email || '',
          jabatan: 'Guru Pembimbing BK',
          role: 'guru',
          allowedClasses: [],
          schoolId: targetSchoolId,
          schoolName: currentSchool.schoolName || 'SMP N 2 Susukan',
          schoolNpsn: currentSchool.npsn || '20320123'
        });

        if (isFirstAdmin) {
          await verifyUserDocAndProceed(fbUser.uid, fbUser.email, fbUser.displayName);
          return;
        }

        await signOut(auth);
        setSuccessNotice('Pendaftaran berhasil! Akun kamu masih menunggu persetujuan Admin. Hubungi Koordinator BK.');
        return;
      }

      await verifyUserDocAndProceed(fbUser.uid, fbUser.email, fbUser.displayName);
    } catch (err: any) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setAuthRegistrationInProgress(false);
      setLoading(false);
    }
  };

  // Daftarkan Sekolah Baru langsung dari modal registrasi akun
  const handleRegisterSubSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subNewSchoolName.trim() || !subNewSchoolNpsn.trim()) {
      showToast('Nama Sekolah dan NPSN wajib diisi.', 'error');
      return;
    }
    setIsRegisteringSubSchool(true);
    try {
      const cleanNpsn = subNewSchoolNpsn.trim().replace(/[^0-9a-zA-Z]/g, '');
      const created = await registerSchoolToFirestore({
        schoolName: subNewSchoolName.trim(),
        npsn: cleanNpsn,
        schoolAddress: subNewSchoolAddress.trim() || 'Alamat Sekolah Terdaftar'
      });
      setRegSchoolId(created.schoolId || cleanNpsn);
      setRegSchoolName(created.schoolName);
      setRegSchoolNpsn(created.npsn || '');
      setRegSchoolAddress(created.schoolAddress || '');
      setShowNewSchoolSubModal(false);
      setSubNewSchoolName('');
      setSubNewSchoolNpsn('');
      setSubNewSchoolAddress('');
      showToast(`Sekolah "${created.schoolName}" berhasil didaftarkan.`, 'success');
    } catch (err: any) {
      showToast('Gagal mendaftarkan sekolah: ' + (err?.message || err), 'error');
    } finally {
      setIsRegisteringSubSchool(false);
    }
  };

  // Submit Registrasi Akun Baru dengan Username + Kata Sandi
  const handleSaveNewAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessNotice(null);

    const cleanName = regName.trim();
    const cleanUsername = normalizeUsername(regUsername);
    const cleanEmail = regEmail.trim().toLowerCase();
    const cleanPassword = regPassword;
    const cleanNpsn = regSchoolNpsn.trim().replace(/[^0-9a-zA-Z]/g, '');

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
    if (!cleanNpsn && !regSchoolId) {
      showToast('Sekolah / NPSN wajib dipilih.', 'error');
      return;
    }

    setIsSubmittingReg(true);
    setAuthRegistrationInProgress(true);
    try {
      const targetSchoolId = sanitizeSchoolId(regSchoolId || cleanNpsn);
      const targetSchoolName = regSchoolName.trim() || currentSchool.schoolName || 'Sekolah Terdaftar';
      const parsedClasses = regClasses
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);

      const existingUser = await findUserAccountByUsernameOrEmail(cleanUsername, targetSchoolId);
      if (existingUser && normalizeUsername(existingUser.username || '') === cleanUsername) {
        showToast('Username ini sudah terdaftar. Silakan gunakan username lain.', 'error');
        return;
      }

      const authEmailForFirebase = cleanEmail || usernameToSyntheticEmail(cleanUsername);
      let createdUid: string | undefined;

      try {
        const cred = await createUserWithEmailAndPassword(auth, authEmailForFirebase, cleanPassword);
        await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
        createdUid = cred.user.uid;
      } catch (fbRegErr: any) {
        // Jika Email/Password Auth di Firebase Console belum diaktifkan, lanjut simpan dengan hash aman di Firestore
        const code = String(fbRegErr?.code || '').toLowerCase();
        if (code !== 'auth/operation-not-allowed' && code !== 'auth/email-already-in-use') {
          console.warn('[Register] Firebase Auth optional create note:', fbRegErr?.message || fbRegErr);
        }
      }

      const { userDoc, autoActivatedAsFirstAdmin } = await registerUsernameAccountInFirestore({
        uid: createdUid,
        name: cleanName,
        username: cleanUsername,
        password: cleanPassword,
        email: cleanEmail,
        authEmail: authEmailForFirebase,
        nip: regNip.trim() || '-',
        jabatan: regJabatan.trim() || (schoolHasAdmin ? 'Guru Pembimbing BK' : 'Koordinator BK & Administrator Sekolah'),
        allowedClasses: parsedClasses,
        schoolId: targetSchoolId,
        schoolName: targetSchoolName,
        schoolNpsn: cleanNpsn
      });

      setUsername('');
      setPassword('');
      setShowRegisterModal(false);
      setRegName('');
      setRegNip('');
      setRegUsername('');
      setRegEmail('');
      setRegPassword('');
      setRegClasses('');

      if (autoActivatedAsFirstAdmin) {
        await ensureFirebaseAuth();
        showToast('Akun Administrator pertama berhasil dibuat dan langsung aktif!', 'success');
        proceedWithUserDoc(userDoc.uid || userDoc.id || '', userDoc, userDoc.email, userDoc.name);
        return;
      }

      if (auth.currentUser && !auth.currentUser.isAnonymous) {
        await signOut(auth).catch(() => {});
      }
      setSuccessNotice('Pendaftaran berhasil! Akun kamu masih menunggu persetujuan Admin. Hubungi Koordinator BK.');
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
    <div className="min-h-screen bg-[#f8faf9] flex flex-col justify-between py-8 px-4 sm:px-6 lg:px-8 font-sans">
      {/* Top Bar: Identitas Sekolah */}
      <header className="w-full max-w-xl mx-auto flex items-center justify-between gap-3 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <KabupatenLogo size={38} className="shadow-2xs border border-amber-600/10 bg-white" />
            <SchoolLogo size={38} className="shadow-2xs border border-[#00685f]/15" />
          </div>
          <div>
            <h1 className="text-lg font-black text-[#0b1c30] tracking-tight leading-none">
              SIKAP-BK
            </h1>
            <p className="text-[11px] text-[#00685f] font-bold mt-1">
              {currentSchool.schoolName || 'SMP N 2 Susukan'} • NPSN {currentSchool.npsn || '20320123'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowSchoolModal(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-gray-50 text-[#0b1c30] border border-[#bcc9c6]/60 rounded-xl text-xs font-bold transition-all shadow-2xs hover:shadow-xs cursor-pointer"
          title="Ganti database sekolah"
        >
          <Building2 className="w-3.5 h-3.5 text-[#00685f]" />
          <span>Ganti Sekolah</span>
        </button>
      </header>

      {/* Main Login Card */}
      <main className="w-full max-w-xl mx-auto my-auto">
        <div className="bg-white p-5 sm:p-7 rounded-2xl border border-[#bcc9c6]/50 shadow-xs space-y-4">
          <div className="text-center space-y-1 pb-1">
            <h2 className="text-xl font-extrabold text-[#0b1c30] tracking-tight">
              Masuk Guru &amp; Petugas BK
            </h2>
            <p className="text-xs text-[#3d4947]">
              Silakan masuk menggunakan username dan kata sandi akun Anda.
            </p>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 font-semibold flex gap-2 items-center">
              <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successNotice && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-semibold flex gap-2 items-center">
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
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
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
                    onClearExternalAuthMessage?.();
                  }}
                  className="block w-full pl-10 pr-3 py-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl text-xs text-[#0b1c30] placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] transition-all"
                  placeholder="Masukkan username"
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
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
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
                  className="block w-full pl-10 pr-10 py-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl text-xs text-[#0b1c30] placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] transition-all"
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
                className="w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl shadow-xs text-xs font-bold text-white bg-[#00685f] hover:bg-[#005049] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#00685f] transition-all cursor-pointer disabled:opacity-50"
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
                className="w-full flex justify-center items-center gap-2 py-2.5 px-4 rounded-xl border border-[#bcc9c6]/70 bg-white hover:bg-gray-50 text-xs font-bold text-[#0b1c30] transition-all cursor-pointer disabled:opacity-50"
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

          <div className="pt-4 border-t border-gray-100 flex items-center justify-between text-xs text-[#3d4947]">
            <span className="text-gray-500 text-[11px]">Belum memiliki akun?</span>
            <button
              type="button"
              onClick={() => {
                setRegName('');
                setRegNip('');
                setRegUsername('');
                setRegEmail('');
                setRegPassword('');
                setRegClasses('');
                setShowRegisterModal(true);
              }}
              className="inline-flex items-center gap-1 font-bold text-[#00685f] hover:underline cursor-pointer text-xs"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Daftar Guru BK</span>
            </button>
          </div>

          <div className="pt-3 border-t border-gray-100 flex items-center justify-center gap-1.5 text-[10px] text-gray-400">
            <ShieldCheck className="w-3.5 h-3.5 text-[#00685f]" />
            <span>Login aman dengan Username &amp; Persetujuan Admin</span>
          </div>
        </div>
      </main>

      <footer className="w-full text-center text-[11px] text-gray-400 font-medium pt-4">
        SIKAP-BK • Sistem Informasi Konseling &amp; Bimbingan Konseling Sekolah
      </footer>

      {/* Modal Lupa Sandi */}
      {showForgotModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-2xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl border border-[#bcc9c6]/40 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-teal-50 text-[#00685f] rounded-xl">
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
                className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
              />
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowForgotModal(false)}
                  className="px-4 py-2 border border-gray-200 text-gray-600 hover:bg-gray-50 text-xs font-bold rounded-xl cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={isSendingReset}
                  className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white text-xs font-bold rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSendingReset ? 'Mengirim...' : 'Kirim Reset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Switch / Daftarkan Sekolah */}
      {showSchoolModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-2xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-[#bcc9c6]/40 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-teal-50 text-[#00685f] rounded-xl">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[#0b1c30]">Pilih Sekolah</h3>
                  <p className="text-[10px] text-gray-400">Database siswa dan layanan tersimpan terpisah</p>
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

            {!isRegisteringSchool ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-700">Pangkalan Data Terdaftar</span>
                  <button
                    type="button"
                    onClick={() => setIsRegisteringSchool(true)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#00685f] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Sekolah Baru</span>
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Cari nama sekolah atau NPSN..."
                    value={schoolSearch}
                    onChange={(e) => setSchoolSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                  />
                </div>

                <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1 divide-y divide-gray-100">
                  {filteredSchools.map((s) => {
                    const isCurrent = (s.schoolId || s.npsn) === (currentSchool.schoolId || currentSchool.npsn);
                    return (
                      <div
                        key={s.schoolId || s.npsn || s.schoolName}
                        className={`pt-2 first:pt-0 p-2.5 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                          isCurrent ? 'bg-[#e6f4f1] border-[#00685f]/30' : 'hover:bg-gray-50 border-gray-100'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#0b1c30] truncate">{s.schoolName}</p>
                          <p className="text-[10px] text-gray-500 truncate">
                            NPSN: {s.npsn || '-'}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleSelectSchool(s)}
                          disabled={isCurrent}
                          className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all ${
                            isCurrent
                              ? 'bg-teal-100 text-[#00685f] cursor-default'
                              : 'bg-[#00685f] hover:bg-[#005049] text-white cursor-pointer shadow-2xs'
                          }`}
                        >
                          {isCurrent ? 'Aktif' : 'Pilih'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveNewSchool} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">
                    Nama Sekolah <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newSchoolName}
                    onChange={(e) => setNewSchoolName(e.target.value)}
                    placeholder="Contoh: SMP Negeri 1 Bawang"
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">
                    NPSN (Nomor Pokok Sekolah Nasional) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newSchoolNpsn}
                    onChange={(e) => setNewSchoolNpsn(e.target.value)}
                    placeholder="Contoh: 20320456"
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-mono font-bold"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-gray-700 block">
                    Alamat Sekolah
                  </label>
                  <input
                    type="text"
                    value={newSchoolAddress}
                    onChange={(e) => setNewSchoolAddress(e.target.value)}
                    placeholder="Jl. Raya Utama No. 12"
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-gray-700 block">
                      Nama Kepala Sekolah
                    </label>
                    <input
                      type="text"
                      value={newPrincipalName}
                      onChange={(e) => setNewPrincipalName(e.target.value)}
                      placeholder="Nama Kepala Sekolah"
                      className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-gray-700 block">
                      NIP Kepala Sekolah
                    </label>
                    <input
                      type="text"
                      value={newPrincipalNip}
                      onChange={(e) => setNewPrincipalNip(e.target.value)}
                      placeholder="NIP"
                      className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setIsRegisteringSchool(false)}
                    className="px-4 py-2 border border-gray-300 text-gray-600 hover:bg-gray-50 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                  >
                    Simpan Sekolah Baru
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal Registrasi Akun Guru Baru */}
      {showRegisterModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-2xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-[#bcc9c6]/40 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-teal-50 text-[#00685f] rounded-xl">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[#0b1c30]">Daftar Akun Guru BK Baru</h3>
                  <p className="text-[10px] text-gray-400">
                    {schoolHasAdmin
                      ? 'Memerlukan persetujuan Admin sebelum dapat login'
                      : 'Admin pertama untuk sekolah ini langsung aktif'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!schoolHasAdmin && (
              <div className="p-3 bg-[#e6f4f1] border border-[#00685f]/25 rounded-xl text-[11px] text-[#005049] font-semibold">
                Belum ada Admin aktif di sekolah ini. Pendaftar pertama otomatis aktif sebagai Admin / Koordinator BK.
              </div>
            )}

            <form onSubmit={handleSaveNewAccount} className="space-y-3" autoComplete="off">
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
                  className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                />
              </div>

              <div className="space-y-1.5 p-3 bg-teal-50/50 rounded-xl border border-teal-200/60">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-gray-800 block">
                    Pilih Sekolah <span className="text-red-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewSchoolSubModal(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#00685f] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Daftarkan Sekolah Baru</span>
                  </button>
                </div>
                <select
                  required
                  value={regSchoolId}
                  onChange={(e) => {
                    const chosen = e.target.value;
                    setRegSchoolId(chosen);
                    const matched = registeredSchools.find((s) => (s.schoolId || s.npsn) === chosen);
                    if (matched) {
                      setRegSchoolName(matched.schoolName);
                      setRegSchoolNpsn(matched.npsn || '');
                      setRegSchoolAddress(matched.schoolAddress || '');
                    }
                  }}
                  className="w-full text-xs p-2.5 bg-white border border-[#bcc9c6]/70 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-semibold text-[#0b1c30]"
                >
                  <option value="" disabled>-- Pilih Sekolah --</option>
                  {registeredSchools.map((s) => (
                    <option key={s.schoolId || s.npsn} value={s.schoolId || s.npsn}>
                      {s.schoolName} {s.npsn ? `(NPSN: ${s.npsn})` : ''}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between text-[10px] text-gray-500 px-0.5">
                  <span>Nama: <strong className="text-[#00685f]">{regSchoolName}</strong></span>
                  <span>NPSN: <strong className="font-mono text-gray-700">{regSchoolNpsn || '-'}</strong></span>
                </div>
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
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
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
                    placeholder="Guru Pembimbing BK"
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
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
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-medium text-[#0b1c30]"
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
                    className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-medium text-[#0b1c30]"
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
                    className="w-full text-xs p-2.5 pr-8 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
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

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">
                  Kelas Bimbingan (Opsional)
                </label>
                <input
                  type="text"
                  value={regClasses}
                  onChange={(e) => setRegClasses(e.target.value)}
                  placeholder="Contoh: 7A, 7B, 7C (kosongkan jika semua kelas)"
                  className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowRegisterModal(false)}
                  disabled={isSubmittingReg}
                  className="px-4 py-2 border border-gray-300 text-gray-600 hover:bg-gray-50 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingReg}
                  className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] disabled:bg-gray-400 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  {isSubmittingReg ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Mendaftarkan...</span>
                    </>
                  ) : (
                    <span>Ajukan Pendaftaran</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Daftarkan Sekolah Baru (dari dropdown daftar akun baru) */}
      {showNewSchoolSubModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-2xs flex items-center justify-center p-4 z-60 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-teal-50 text-[#00685f] rounded-xl border border-teal-200">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[#0b1c30]">Daftarkan Sekolah Baru</h3>
                  <p className="text-[10px] text-gray-500">Tambahkan sekolah baru ke daftar sekolah</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNewSchoolSubModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRegisterSubSchool} className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">
                  Nama Sekolah <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={subNewSchoolName}
                  onChange={(e) => setSubNewSchoolName(e.target.value)}
                  placeholder="Contoh: SMP Negeri 1 Bawang"
                  className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">
                  NPSN (Nomor Pokok Sekolah Nasional) <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={subNewSchoolNpsn}
                  onChange={(e) => setSubNewSchoolNpsn(e.target.value)}
                  placeholder="Contoh: 20320456"
                  className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f] font-mono font-bold text-[#00685f]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-gray-700 block">
                  Alamat Sekolah
                </label>
                <input
                  type="text"
                  value={subNewSchoolAddress}
                  onChange={(e) => setSubNewSchoolAddress(e.target.value)}
                  placeholder="Jl. Raya Utama No. 12"
                  className="w-full text-xs p-2.5 bg-[#f8faf9] border border-[#bcc9c6]/60 rounded-xl focus:ring-2 focus:ring-[#00685f]/20 focus:border-[#00685f]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowNewSchoolSubModal(false)}
                  disabled={isRegisteringSubSchool}
                  className="px-4 py-2 border border-gray-300 text-gray-600 hover:bg-gray-50 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isRegisteringSubSchool}
                  className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isRegisteringSubSchool ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <span>Simpan &amp; Pilih Sekolah</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
