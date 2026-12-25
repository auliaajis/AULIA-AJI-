import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  Calendar,
  FileText,
  Columns3,
  Share2,
  UserCheck,
  Settings,
  Database,
  Award,
  BookOpen,
  ChevronRight,
  LogOut,
  Bot,
  Mail,
  Users,
  Link2,
  Copy,
  Check,
  Search,
  X,
  ClipboardCheck,
  BellRing,
  Activity,
  Image as ImageIcon,
  Gavel,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import { Counselor, CounselingService, Student, ViolationRecord } from '../types';
import PanduanGabunganModal from './PanduanGabunganModal';
import { subscribeTeachers, TeacherDirectoryEntry } from '../utils/firestoreSync';
import { getPiketLinkUrl } from '../utils/rujukanHelper';
import { getAbsensiShareUrl } from '../utils/attendanceSync';
import { loadSchoolData } from '../utils/schoolConfig';
import { showToast } from '../utils/toast';

interface LainnyaViewProps {
  onNavigate: (view: string) => void;
  activeCounselor?: Counselor;
  allCounselors?: Counselor[];
  onLogout?: () => void;
  students?: Student[];
  violations?: ViolationRecord[];
  services?: CounselingService[];
  onClearAllStudents?: () => void;
  onAddStudent?: (student: Omit<Student, 'id' | 'initials'>) => void;
}

interface MenuItemCard {
  id: string;
  title: string;
  desc: string;
  urlPreview?: string;
  icon: React.ReactNode;
  iconBg: string;
  tag: string;
  tagBg?: string;
  trailingIcon?: React.ReactNode;
  action: () => void;
}

export const LainnyaView: React.FC<LainnyaViewProps> = ({
  onNavigate,
  activeCounselor,
  allCounselors = [],
  onLogout,
}) => {
  const [showAlihTanganModal, setShowAlihTanganModal] = useState(false);
  const [showPilarModal, setShowPilarModal] = useState(false);
  const [showPanduanModal, setShowPanduanModal] = useState(false);
  const [showDaftarGuruModal, setShowDaftarGuruModal] = useState(false);
  const [guruSearch, setGuruSearch] = useState('');
  const [copiedPiketLink, setCopiedPiketLink] = useState(false);
  const [copiedAbsensiLink, setCopiedAbsensiLink] = useState(false);
  const [teachersList, setTeachersList] = useState<TeacherDirectoryEntry[]>([]);

  useEffect(() => {
    const unsub = subscribeTeachers((list) => {
      setTeachersList(list);
    }, activeCounselor?.schoolId);
    return () => unsub();
  }, [activeCounselor?.schoolId]);

  const piketUrl = useMemo(
    () => getPiketLinkUrl(activeCounselor?.schoolId),
    [activeCounselor?.schoolId]
  );

  const absensiUrl = useMemo(
    () => getAbsensiShareUrl(activeCounselor?.schoolId),
    [activeCounselor?.schoolId]
  );

  const handleCopyLinkPiket = async () => {
    try {
      await navigator.clipboard.writeText(piketUrl);
      setCopiedPiketLink(true);
      showToast('Link Catatan Kedisiplinan berhasil disalin! Bagikan ke Guru Pencatat.', 'success');
      setTimeout(() => setCopiedPiketLink(false), 3000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = piketUrl;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedPiketLink(true);
      showToast('Link Catatan Kedisiplinan berhasil disalin!', 'success');
      setTimeout(() => setCopiedPiketLink(false), 3000);
    }
  };

  const handleCopyLinkAbsensi = async () => {
    try {
      await navigator.clipboard.writeText(absensiUrl);
      setCopiedAbsensiLink(true);
      showToast('Link Form Absensi & Jurnal berhasil disalin! Bagikan ke Wali Kelas / Guru.', 'success');
      setTimeout(() => setCopiedAbsensiLink(false), 3000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = absensiUrl;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedAbsensiLink(true);
      showToast('Link Form Absensi & Jurnal berhasil disalin!', 'success');
      setTimeout(() => setCopiedAbsensiLink(false), 3000);
    }
  };

  const openSettingsSubtab = (subtab: string) => {
    try {
      sessionStorage.setItem('bk_settings_subtab', subtab);
    } catch {
      // ignore storage errors
    }
    onNavigate('pengaturan');
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('bk_switch_settings_tab', { detail: { tab: subtab } }));
    }, 50);
  };

  // Gabungkan daftar guru dari Firestore `teachers`, Guru BK aktif (`allCounselors`), & Wali Kelas
  const combinedTeachers = useMemo(() => {
    const map = new Map<string, { name: string; role: string; source: string; extra?: string }>();

    teachersList.forEach((t) => {
      const cleanName = String(t.name || '').trim();
      if (!cleanName) return;
      map.set(cleanName.toLowerCase(), {
        name: cleanName,
        role: t.role || 'Guru / Guru Pencatat',
        source: 'Cloud Teachers',
      });
    });

    (allCounselors || []).forEach((c) => {
      const cleanName = String(c.name || '').trim();
      if (!cleanName || map.has(cleanName.toLowerCase())) return;
      map.set(cleanName.toLowerCase(), {
        name: cleanName,
        role: c.role || 'Guru BK',
        source: 'Guru BK',
        extra: c.nip && c.nip !== '-' ? c.nip : undefined,
      });
    });

    const waliList = loadSchoolData('bk_walikelas_config', [], activeCounselor?.schoolId);
    (waliList || []).forEach((w: any) => {
      const cleanName = String(w.name || '').trim();
      if (!cleanName) return;
      const existing = map.get(cleanName.toLowerCase());
      if (existing) {
        if (!existing.extra && w.class) existing.extra = `Wali Kelas ${w.class}`;
      } else {
        map.set(cleanName.toLowerCase(), {
          name: cleanName,
          role: `Wali Kelas ${w.class || ''}`.trim(),
          source: 'Wali Kelas',
          extra: w.phone || w.email || undefined,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [teachersList, allCounselors, activeCounselor?.schoolId]);

  const filteredTeachers = useMemo(() => {
    const q = guruSearch.trim().toLowerCase();
    if (!q) return combinedTeachers;
    return combinedTeachers.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.role.toLowerCase().includes(q) ||
        (t.extra || '').toLowerCase().includes(q)
    );
  }, [combinedTeachers, guruSearch]);

  // 1. PERANGKAT & ADMINISTRASI BK (9 kartu)
  const perangkatItems: MenuItemCard[] = [
    {
      id: 'si-becik',
      title: 'Si Becik (Asisten AI BK)',
      desc: 'Konsultasi teknik konseling, rapikan laporan, & buat RPL otomatis',
      icon: <Bot className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#00C875]',
      tag: 'Asisten AI',
      tagBg: 'bg-[#E7FBF0]',
      action: () => onNavigate('si-becik'),
    },
    {
      id: 'prota',
      title: 'Program Tahunan (Prota)',
      desc: 'Input hasil Need Asesmen eksternal, generate layanan & pengingat fleksibel',
      icon: <Calendar className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#2D6BFF]',
      tag: 'Perencanaan',
      tagBg: 'bg-[#EEF3FF]',
      action: () => onNavigate('prota'),
    },
    {
      id: 'evaluasi-bk',
      title: 'Evaluasi BK',
      desc: 'Evaluasi layanan & program per periode, grafik 4 bidang, saran AI, & cetak PDF resmi A4',
      icon: <ClipboardCheck className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#FF3B9A]',
      tag: 'Evaluasi',
      tagBg: 'bg-[#FFEAF4]',
      action: () => onNavigate('evaluasi-bk'),
    },
    {
      id: 'tindak-lanjut',
      title: 'Tindak Lanjut',
      desc: 'Pusat pengingat restitusi kasus, layanan belum dievaluasi, & tindak lanjut BK',
      icon: <BellRing className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#FFC224]',
      tag: 'Monitoring',
      tagBg: 'bg-[#FFF5D6]',
      action: () => onNavigate('peringatan'),
    },
    {
      id: 'pilar',
      title: 'Pilar 1-4 Bimbingan Konseling',
      desc: 'Layanan Dasar, Perencanaan Individual, Responsif, & Dukungan Sistem',
      icon: <Columns3 className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#00B4D8]',
      tag: 'Komprehensif',
      tagBg: 'bg-[#E6F9FC]',
      action: () => setShowPilarModal(true),
    },
    {
      id: 'rpl',
      title: 'RPL (Rencana Pelaksanaan Layanan)',
      desc: 'Format RPL 1 Lembar Kurikulum Merdeka untuk bimbingan klasikal & kelompok',
      icon: <FileText className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#141418]',
      tag: 'RPL BK',
      tagBg: 'bg-[#F3F1EA]',
      action: () => onNavigate('studio-pdf'),
    },
    {
      id: 'sosiometri',
      title: 'Sosiometri Lanjutan',
      desc: 'Pemetaan hubungan pertemanan, dinamika sosial siswa, & sosiogram kelas',
      icon: <Share2 className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#FF3B9A]',
      tag: 'Asesmen',
      tagBg: 'bg-[#FFEAF4]',
      action: () => onNavigate('asesmen-bk'),
    },
    {
      id: 'panggilan-ortu',
      title: 'Surat Panggilan Orang Tua',
      desc: 'Pembuatan surat undangan pemanggilan resmi, berita acara, & tanda tangan',
      icon: <Mail className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#FF5C35]',
      tag: 'Undangan',
      tagBg: 'bg-[#FFF0EC]',
      action: () => onNavigate('panggilan-ortu'),
    },
    {
      id: 'alih-tangan',
      title: 'Alih Tangan Kasus (Referral)',
      desc: 'Prosedur & rujukan kasus siswa ke pihak ahli eksternal (Psikolog/Puskesmas)',
      icon: <UserCheck className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#FFC224]',
      tag: 'Rujukan',
      tagBg: 'bg-[#FFF5D6]',
      action: () => setShowAlihTanganModal(true),
    },
  ];

  // 2. DATA & KEAMANAN (2 kartu)
  const dataKeamananItems: MenuItemCard[] = [
    {
      id: 'diagnosa-data',
      title: 'Diagnosa Data & Pulihkan Sekolah',
      desc: 'Cek schoolId & NPSN aktif, jumlah siswa/layanan di Cloud Firestore, & pulihkan data lama',
      icon: <Activity className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#FFC224]',
      tag: 'Diagnosa',
      tagBg: 'bg-[#FFF5D6]',
      action: () => onNavigate('diagnosa-data'),
    },
    {
      id: 'backup-restore',
      title: 'Backup, Perbaikan & Keamanan',
      desc: 'Backup & Restore (JSON/CSV/Excel/PDF), perbaikan data & sampah, serta audit sekolah',
      icon: <Database className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#00C875]',
      tag: '3 Tab Data',
      tagBg: 'bg-[#E7FBF0]',
      action: () => onNavigate('backup-restore'),
    },
  ];

  // 3. ALAT BANTU & REFERENSI (3 kartu)
  const alatBantuItems: MenuItemCard[] = [
    {
      id: 'apresiasi',
      title: 'Apresiasi & Prestasi Siswa',
      desc: 'Pencatatan penghargaan karakter baik, bakat, minat, & prestasi siswa',
      icon: <Award className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#FFC224]',
      tag: 'Prestasi',
      tagBg: 'bg-[#FFF5D6]',
      action: () => onNavigate('apresiasi'),
    },
    {
      id: 'jurnal',
      title: 'Jurnal Harian Guru BK',
      desc: 'Buku catatan harian kegiatan bimbingan siap cetak untuk pengawas sekolah',
      icon: <FileText className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#2D6BFF]',
      tag: 'Jurnal',
      tagBg: 'bg-[#EEF3FF]',
      action: () => onNavigate('jurnal-harian'),
    },
    {
      id: 'panduan-gabungan',
      title: 'Panduan Aplikasi & BK',
      desc: 'Cara pakai aplikasi (Ekspor PDF) & Panduan Resmi BK BSKAP 2022',
      icon: <BookOpen className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#00B4D8]',
      tag: '2 Tab Panduan',
      tagBg: 'bg-[#E6F9FC]',
      action: () => setShowPanduanModal(true),
    },
  ];

  // 3b. KONFIGURASI SEKOLAH & SISTEM (dipindahkan dari Menu Profil agar Profil fokus akun pribadi)
  const konfigurasiSekolahItems: MenuItemCard[] = [
    {
      id: 'cfg-identitas',
      title: 'Identitas & Logo Kop Dinas',
      desc: 'Nama sekolah, alamat, kepala sekolah, NPSN, serta logo kabupaten & kop surat PDF',
      icon: <ImageIcon className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#00B4D8]',
      tag: 'Kop Surat',
      tagBg: 'bg-[#E6F9FC]',
      action: () => openSettingsSubtab('identitas'),
    },
    {
      id: 'cfg-kelas',
      title: 'Pengaturan Kelas',
      desc: 'Tambah kelas (7A atau 7A-7D), ubah nama kelas, dan hapus kelas kosong sekolah',
      icon: <Columns3 className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#FFC224]',
      tag: 'Rombel',
      tagBg: 'bg-[#FFF5D6]',
      action: () => openSettingsSubtab('kelas'),
    },
    {
      id: 'cfg-walikelas',
      title: 'Wali Kelas & Email',
      desc: 'Kelola daftar nama dan email Wali Kelas untuk notifikasi & laporan otomatis',
      icon: <Users className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#2D6BFF]',
      tag: 'Wali Kelas',
      tagBg: 'bg-[#EEF3FF]',
      action: () => openSettingsSubtab('walikelas'),
    },
    {
      id: 'cfg-tatatertib',
      title: 'Bobot & Tata Tertib Pelanggaran',
      desc: 'Atur standar kategori, poin pelanggaran, dan panduan kedisiplinan sekolah',
      icon: <Gavel className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#E63946]',
      tag: 'Tata Tertib',
      tagBg: 'bg-[#FFE5E7]',
      action: () => openSettingsSubtab('tata-tertib'),
    },
    {
      id: 'cfg-otomatisasi',
      title: 'Otomatisasi Jurnal',
      desc: 'Atur pencatatan otomatis ke Jurnal Harian dari layanan, pelanggaran, & apresiasi',
      icon: <Sparkles className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#FFC224]',
      tag: 'Otomatis',
      tagBg: 'bg-[#FFF5D6]',
      action: () => openSettingsSubtab('otomatisasi'),
    },
    {
      id: 'cfg-akses',
      title: 'Hak Akses & Pengguna',
      desc: 'Kelola akun Guru BK, persetujuan (ACC) pendaftar baru, dan hak akses admin',
      icon: <ShieldCheck className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#7C3AED]',
      tag: 'Admin',
      tagBg: 'bg-[#F3E8FF]',
      action: () => openSettingsSubtab('akses'),
    },
    {
      id: 'cfg-database',
      title: 'Database & Cadangan Sistem',
      desc: 'Pengaturan sinkronisasi, ekspor arsip, dan manajemen database tingkat lanjut',
      icon: <Database className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#00C875]',
      tag: 'Database',
      tagBg: 'bg-[#E7FBF0]',
      action: () => openSettingsSubtab('database'),
    },
  ];

  // 4. PENGATURAN, DAFTAR GURU, & LINK PIKET (5 kartu)
  const pengaturanItems: MenuItemCard[] = [
    {
      id: 'pengaturan',
      title: 'Pengaturan',
      desc: 'Profil Guru BK, rombel kelas asuhan, tanda tangan, & konfigurasi sekolah',
      icon: <Settings className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#141418]',
      tag: 'Sistem',
      tagBg: 'bg-[#F3F1EA]',
      action: () => onNavigate('pengaturan'),
    },
    {
      id: 'kelola-guru-piket',
      title: 'Kelola Guru Pencatat (CSV)',
      desc: `Tambah & kelola daftar guru pencatat via CSV (${teachersList.length} guru di cloud)`,
      icon: <Users className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: 'bg-[#00C875]',
      tag: `${teachersList.length} Guru`,
      tagBg: 'bg-[#E7FBF0]',
      action: () => onNavigate('kelola-guru-piket'),
    },
    {
      id: 'daftar-guru',
      title: 'Daftar Guru Lengkap',
      desc: `Direktori gabungan Guru Pencatat, Wali Kelas, & Guru BK (${combinedTeachers.length} guru)`,
      icon: <Users className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: 'bg-[#2D6BFF]',
      tag: `${combinedTeachers.length} Guru`,
      tagBg: 'bg-[#EEF3FF]',
      action: () => setShowDaftarGuruModal(true),
    },
    {
      id: 'salin-link-piket',
      title: copiedPiketLink ? 'Link Catatan Kedisiplinan Tersalin' : 'Salin Link Catatan Kedisiplinan',
      desc: 'Tautan form rujukan untuk Guru Pencatat tanpa perlu login penuh',
      urlPreview: piketUrl,
      icon: copiedPiketLink
        ? <Check className="w-5 h-5 text-[#141418]" strokeWidth={2.5} />
        : <Link2 className="w-5 h-5 text-[#FFFFFF]" strokeWidth={2.2} />,
      iconBg: copiedPiketLink ? 'bg-[#00C875]' : 'bg-[#FF5C35]',
      tag: copiedPiketLink ? 'Tersalin' : 'Salin URL',
      tagBg: copiedPiketLink ? 'bg-[#E7FBF0]' : 'bg-[#FFF0EC]',
      trailingIcon: copiedPiketLink
        ? <Check className="w-4 h-4 text-[#00A862]" strokeWidth={2.5} />
        : <Copy className="w-4 h-4 text-[#141418]" strokeWidth={2.2} />,
      action: handleCopyLinkPiket,
    },
    {
      id: 'salin-link-absensi',
      title: copiedAbsensiLink ? 'Link Form Absensi & Jurnal Tersalin' : 'Salin Link Form Absensi & Jurnal',
      desc: 'Bagikan ke Wali Kelas / Guru Piket / Guru Mapel tanpa login BK',
      urlPreview: absensiUrl,
      icon: copiedAbsensiLink
        ? <Check className="w-5 h-5 text-[#141418]" strokeWidth={2.5} />
        : <Link2 className="w-5 h-5 text-[#141418]" strokeWidth={2.2} />,
      iconBg: copiedAbsensiLink ? 'bg-[#00C875]' : 'bg-[#00B4D8]',
      tag: copiedAbsensiLink ? 'Tersalin' : 'Share URL',
      tagBg: copiedAbsensiLink ? 'bg-[#E7FBF0]' : 'bg-[#E6F9FC]',
      trailingIcon: copiedAbsensiLink
        ? <Check className="w-4 h-4 text-[#00A862]" strokeWidth={2.5} />
        : <Copy className="w-4 h-4 text-[#141418]" strokeWidth={2.2} />,
      action: handleCopyLinkAbsensi,
    },
  ];

  const renderSection = (title: string, dotClass: string, items: MenuItemCard[]) => (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2.5 h-2.5 rounded-[4px] border-[1.5px] border-[#141418] shrink-0 ${dotClass}`} />
          <h2 className="font-mono text-[10.5px] font-bold text-[#141418] uppercase tracking-[0.06em] truncate">
            {title}
          </h2>
        </div>
        <span className="font-mono text-[9.5px] font-bold text-[#141418] bg-[#FFFFFF] border-[1.4px] border-[#141418] rounded-full px-2 py-0.5 shrink-0">
          {items.length} MENU
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={item.action}
            className="neo-card-interactive w-full flex items-center gap-3 p-3.5 text-left cursor-pointer group"
          >
            <div
              className={`w-11 h-11 rounded-[13px] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0 ${item.iconBg}`}
            >
              {item.icon}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="font-display text-[14px] font-extrabold text-[#141418] leading-snug">
                {item.title}
              </h3>

              <p className="text-[11.5px] font-medium text-[#52525B] leading-[1.4] line-clamp-2">
                {item.desc}
              </p>

              <div className="flex items-center gap-1.5 pt-0.5 min-w-0">
                <span
                  className={`font-mono text-[8.5px] font-bold uppercase tracking-[0.04em] text-[#141418] px-2 py-0.5 rounded-full border-[1.3px] border-[#141418] shrink-0 whitespace-nowrap ${item.tagBg || 'bg-[#FAF9F5]'}`}
                >
                  {item.tag}
                </span>
                {item.urlPreview && (
                  <span className="min-w-0 flex-1 truncate font-mono text-[9.5px] text-[#3F3F46] bg-[#F3F1EA] border border-[#141418]/25 rounded-md px-2 py-0.5">
                    {item.urlPreview}
                  </span>
                )}
              </div>
            </div>

            <div className="w-7 h-7 rounded-lg bg-[#FAF9F5] border-[1.4px] border-[#141418]/25 group-hover:border-[#141418] group-hover:bg-[#FFC224] flex items-center justify-center shrink-0 transition-colors">
              {item.trailingIcon || (
                <ChevronRight className="w-4 h-4 text-[#141418]" strokeWidth={2.4} />
              )}
            </div>
          </button>
        ))}
      </div>
    </section>
  );

  return (
    <div className="space-y-5 pb-[100px]">
      {/* Tombol Kembali */}
      <div>
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="neo-btn-sm inline-flex items-center gap-2 px-3.5 py-2 bg-[#FFFFFF] text-[#141418] text-xs font-extrabold group"
        >
          <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" strokeWidth={2.4} />
          <span>Kembali ke Beranda</span>
        </button>
      </div>

      {/* Header Halaman */}
      <div className="neo-card p-4 space-y-3.5">
        <div className="space-y-1.5">
          <span className="inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.06em] text-[#141418] bg-[#FFC224] border-[1.4px] border-[#141418] px-2 py-0.5 rounded-full">
            Administrasi &amp; Perangkat BK
          </span>
          <h1 className="font-display text-[22px] font-extrabold text-[#141418] leading-tight tracking-[-0.03em]">
            Menu Lainnya
          </h1>
          <p className="text-[12px] font-medium text-[#52525B] leading-relaxed">
            Program tahunan, evaluasi, RPL, sosiometri, backup &amp; diagnosa data, daftar guru, dan link rujukan.
          </p>
        </div>

        {activeCounselor && (
          <div className="flex items-center gap-3 p-2.5 bg-[#FAF9F5] rounded-[13px] border-[1.5px] border-[#141418]">
            <div className="w-9 h-9 rounded-[11px] bg-[#FFC224] border-[1.6px] border-[#141418] shadow-[1.5px_1.5px_0px_#141418] text-[#141418] flex items-center justify-center font-display font-extrabold text-sm shrink-0">
              {activeCounselor.name ? activeCounselor.name.charAt(0).toUpperCase() : 'G'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-display text-[13px] font-extrabold text-[#141418] truncate leading-tight">
                {activeCounselor.name}
              </p>
              <p className="font-mono text-[10px] font-bold text-[#52525B] uppercase tracking-[0.03em] truncate mt-0.5">
                {activeCounselor.role || 'Guru BK'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 1. PERANGKAT & ADMINISTRASI BK */}
      {renderSection('Perangkat & Administrasi BK', 'bg-[#00C875]', perangkatItems)}

      {/* 2. DATA & KEAMANAN */}
      {renderSection('Data & Keamanan', 'bg-[#FFC224]', dataKeamananItems)}

      {/* 3. ALAT BANTU & REFERENSI */}
      {renderSection('Alat Bantu & Referensi', 'bg-[#2D6BFF]', alatBantuItems)}

      {/* 3b. KONFIGURASI SEKOLAH & SISTEM (dipindahkan dari Profil) */}
      {renderSection('Konfigurasi Sekolah & Sistem', 'bg-[#7C3AED]', konfigurasiSekolahItems)}

      {/* 4. PENGATURAN, DAFTAR GURU & LINK CATATAN KEDISIPLINAN */}
      {renderSection('Pengaturan, Guru & Link', 'bg-[#FF5C35]', pengaturanItems)}

      {/* Tombol Keluar / Ganti Akun */}
      {onLogout && (
        <div className="pt-1">
          <button
            type="button"
            onClick={onLogout}
            className="neo-card-interactive w-full flex items-center gap-3 p-3.5 !bg-[#FFF0F3] text-left cursor-pointer group"
          >
            <div className="w-11 h-11 rounded-[13px] bg-[#FF5C35] text-[#FFFFFF] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
              <LogOut className="w-5 h-5" strokeWidth={2.2} />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h3 className="font-display text-[14px] font-extrabold text-[#141418] leading-tight">
                Ganti Sekolah / Pindah Akun
              </h3>
              <p className="text-[11.5px] font-medium text-[#52525B] leading-[1.4]">
                Bersihkan cache sesi secara aman lalu masuk dengan akun atau sekolah lainnya.
              </p>
            </div>
            <div className="w-7 h-7 rounded-lg bg-[#FFFFFF] border-[1.4px] border-[#141418] flex items-center justify-center shrink-0">
              <ChevronRight className="w-4 h-4 text-[#141418]" strokeWidth={2.4} />
            </div>
          </button>
        </div>
      )}

      {/* Modal Daftar Guru */}
      {showDaftarGuruModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141418]/55 backdrop-blur-[2px]"
          onClick={() => setShowDaftarGuruModal(false)}
        >
          <div
            className="bg-[#FFFFFF] border-[2px] border-[#141418] shadow-[5px_5px_0px_#141418] rounded-[20px] max-w-[392px] w-full p-4 space-y-3.5 max-h-[86vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b-[1.8px] border-[#141418]/15 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-[12px] bg-[#2D6BFF] text-[#FFFFFF] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" strokeWidth={2.2} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-[15px] font-extrabold text-[#141418] leading-tight">
                    Daftar Guru &amp; Pencatat
                  </h3>
                  <p className="font-mono text-[10px] font-bold text-[#52525B] uppercase mt-0.5">
                    {combinedTeachers.length} guru terdaftar
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDaftarGuruModal(false)}
                className="w-8 h-8 rounded-lg bg-[#FAF9F5] border-[1.6px] border-[#141418] text-[#141418] flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" strokeWidth={2.5} />
              </button>
            </div>

            <div className="relative shrink-0">
              <Search className="w-4 h-4 text-[#141418] absolute left-3.5 top-3.5 pointer-events-none" strokeWidth={2.2} />
              <input
                type="text"
                value={guruSearch}
                onChange={(e) => setGuruSearch(e.target.value)}
                placeholder="Cari nama guru atau jabatan..."
                className="neo-input w-full pl-10 pr-3.5 py-2.5 text-[13px] font-semibold"
              />
            </div>

            <div className="overflow-y-auto flex-1 space-y-2 pr-0.5">
              {filteredTeachers.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#52525B] font-semibold bg-[#FAF9F5] border-[1.6px] border-dashed border-[#141418]/40 rounded-[14px]">
                  Tidak ada data guru yang cocok dengan pencarian &ldquo;{guruSearch}&rdquo;.
                </div>
              ) : (
                filteredTeachers.map((t, idx) => (
                  <div
                    key={`${t.name}-${idx}`}
                    className="p-3 rounded-[13px] bg-[#FAF9F5] border-[1.6px] border-[#141418] flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="font-display text-[13px] font-extrabold text-[#141418] truncate leading-tight">
                        {t.name}
                      </p>
                      <p className="text-[11px] font-medium text-[#52525B] truncate mt-0.5">
                        {t.role} {t.extra ? `• ${t.extra}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-[8.5px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#FFFFFF] border-[1.4px] border-[#141418] text-[#141418] shrink-0 whitespace-nowrap">
                      {t.source}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="pt-3 border-t-[1.8px] border-[#141418]/15 flex flex-col gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyLinkPiket}
                className="neo-btn-sm w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-[#E7FBF0] text-[#141418] text-xs font-extrabold"
              >
                {copiedPiketLink ? <Check className="w-4 h-4" strokeWidth={2.5} /> : <Copy className="w-4 h-4" strokeWidth={2.2} />}
                <span>{copiedPiketLink ? 'Link Catatan Kedisiplinan Tersalin' : 'Salin Link Catatan Kedisiplinan'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDaftarGuruModal(false);
                  onNavigate('pengaturan');
                }}
                className="neo-btn-sm w-full px-4 py-2.5 bg-[#141418] text-[#FFFFFF] text-xs font-extrabold"
              >
                Kelola di Pengaturan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Alih Tangan Kasus */}
      {showAlihTanganModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141418]/55 backdrop-blur-[2px]"
          onClick={() => setShowAlihTanganModal(false)}
        >
          <div
            className="bg-[#FFFFFF] border-[2px] border-[#141418] shadow-[5px_5px_0px_#141418] rounded-[20px] max-w-[392px] w-full p-4 space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b-[1.8px] border-[#141418]/15">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-[12px] bg-[#FFC224] text-[#141418] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" strokeWidth={2.2} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-[15px] font-extrabold text-[#141418] leading-tight">
                    Alih Tangan Kasus (Referral)
                  </h3>
                  <p className="text-[11px] font-medium text-[#52525B] mt-0.5">
                    Prosedur rujukan kasus siswa ke pihak ahli
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAlihTanganModal(false)}
                className="w-8 h-8 rounded-lg bg-[#FAF9F5] border-[1.6px] border-[#141418] text-[#141418] flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" strokeWidth={2.5} />
              </button>
            </div>

            <div className="text-[12px] text-[#3F3F46] space-y-3 leading-relaxed">
              <p>
                <strong className="text-[#141418]">Kapan Alih Tangan Kasus dilakukan?</strong>
                <br />
                Dilakukan saat masalah siswa berada di luar kewenangan guru BK, seperti gangguan klinis/kejiwaan berat, kecanduan narkoba, kekerasan seksual/hukum, atau penyakit fisik kronis.
              </p>
              <div className="p-3 bg-[#FFF5D6] rounded-[14px] border-[1.6px] border-[#141418] space-y-1">
                <p className="font-display font-extrabold text-[#141418] text-[12.5px]">
                  Alur Standar Referral:
                </p>
                <ol className="list-decimal pl-4 space-y-0.5 text-[#3F3F46] font-medium">
                  <li>Konsultasi dengan Kepala Sekolah &amp; orang tua/wali.</li>
                  <li>Pembuatan Surat Pengantar / Berita Acara Alih Tangan.</li>
                  <li>Pemberian rujukan ke Lembaga Ahli (Psikolog/Puskesmas/Dinsos).</li>
                  <li>Pemantauan berkala (follow-up) perkembangan siswa di sekolah.</li>
                </ol>
              </div>
            </div>

            <div className="flex items-center justify-end pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowAlihTanganModal(false);
                  onNavigate('layanan-bk');
                }}
                className="neo-btn-sm w-full px-4 py-2.5 bg-[#141418] text-[#FFFFFF] text-xs font-extrabold"
              >
                Buka Format Surat Rujukan di Layanan BK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 4 Pilar BK */}
      {showPilarModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141418]/55 backdrop-blur-[2px]"
          onClick={() => setShowPilarModal(false)}
        >
          <div
            className="bg-[#FFFFFF] border-[2px] border-[#141418] shadow-[5px_5px_0px_#141418] rounded-[20px] max-w-[392px] w-full p-4 space-y-3.5 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b-[1.8px] border-[#141418]/15">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-[12px] bg-[#00B4D8] text-[#141418] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center shrink-0">
                  <Columns3 className="w-5 h-5" strokeWidth={2.2} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-[15px] font-extrabold text-[#141418] leading-tight">
                    4 Pilar BK Komprehensif
                  </h3>
                  <p className="text-[11px] font-medium text-[#52525B] mt-0.5">
                    Struktur program resmi Kemendikbudristek &amp; POP BK
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPilarModal(false)}
                className="w-8 h-8 rounded-lg bg-[#FAF9F5] border-[1.6px] border-[#141418] text-[#141418] flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" strokeWidth={2.5} />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 text-[12px]">
              <div className="p-3 rounded-[14px] bg-[#E7FBF0] border-[1.6px] border-[#141418] space-y-1">
                <p className="font-display font-extrabold text-[#141418] text-[13.5px]">1. Layanan Dasar</p>
                <p className="text-[#3F3F46] font-medium leading-relaxed">
                  Bimbingan klasikal tatap muka di kelas, bimbingan kelompok, serta papan bimbingan untuk seluruh siswa tanpa terkecuali.
                </p>
              </div>
              <div className="p-3 rounded-[14px] bg-[#EEF3FF] border-[1.6px] border-[#141418] space-y-1">
                <p className="font-display font-extrabold text-[#141418] text-[13.5px]">2. Perencanaan Individual</p>
                <p className="text-[#3F3F46] font-medium leading-relaxed">
                  Membantu siswa merencanakan masa depan, studi lanjut ke SMA/SMK, asesmen minat bakat, dan pemilihan karir.
                </p>
              </div>
              <div className="p-3 rounded-[14px] bg-[#FFF0EC] border-[1.6px] border-[#141418] space-y-1">
                <p className="font-display font-extrabold text-[#141418] text-[13.5px]">3. Layanan Responsif</p>
                <p className="text-[#3F3F46] font-medium leading-relaxed">
                  Konseling individual, mediasi masalah teman sebaya, home visit, pemanggilan ortu, serta penanganan kasus darurat.
                </p>
              </div>
              <div className="p-3 rounded-[14px] bg-[#FFEAF4] border-[1.6px] border-[#141418] space-y-1">
                <p className="font-display font-extrabold text-[#141418] text-[13.5px]">4. Dukungan Sistem</p>
                <p className="text-[#3F3F46] font-medium leading-relaxed">
                  Pengembangan keprofesian berkelanjutan, manajemen prota/prosem, riset sosiometri, dan kolaborasi pihak sekolah.
                </p>
              </div>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowPilarModal(false)}
                className="neo-btn-sm w-full px-4 py-2.5 bg-[#FAF9F5] text-[#141418] text-xs font-extrabold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Panduan Gabungan (Tab 1: Cara Pakai Aplikasi | Tab 2: Panduan Resmi BK BSKAP 2022) */}
      <PanduanGabunganModal
        isOpen={showPanduanModal}
        onClose={() => setShowPanduanModal(false)}
      />
    </div>
  );
};

export default LainnyaView;
