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
} from 'lucide-react';
import { Counselor, CounselingService, Student, ViolationRecord } from '../types';
import PanduanGabunganModal from './PanduanGabunganModal';
import { subscribeTeachers, TeacherDirectoryEntry } from '../utils/firestoreSync';
import { getPiketLinkUrl } from '../utils/rujukanHelper';
import { getAbsensiShareUrl } from '../utils/attendanceSync';
import { defaultWaliKelasList } from '../utils/classNormalizer';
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
  icon: React.ReactNode;
  tag: string;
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

    const waliList = loadSchoolData('bk_walikelas_config', defaultWaliKelasList, activeCounselor?.schoolId);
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

  // PERANGKAT & ADMINISTRASI BK (7 kartu)
  const perangkatItems: MenuItemCard[] = [
    {
      id: 'si-becik',
      title: 'Si Becik (Asisten AI BK)',
      desc: 'Konsultasi teknik konseling, rapikan laporan, & buat RPL otomatis',
      icon: <Bot className="w-5 h-5 text-[#00685f]" />,
      tag: 'Asisten AI',
      action: () => onNavigate('si-becik'),
    },
    {
      id: 'prota',
      title: 'Program Tahunan (Prota)',
      desc: 'Rencana kerja operasional & rekap laporan bimbingan konseling tahunan',
      icon: <Calendar className="w-5 h-5 text-teal-600" />,
      tag: 'Perencanaan',
      action: () => onNavigate('laporan-rekap'),
    },
    {
      id: 'evaluasi-bk',
      title: 'Evaluasi BK',
      desc: 'Evaluasi layanan & program per periode, grafik 4 bidang, saran AI, & cetak PDF resmi A4',
      icon: <ClipboardCheck className="w-5 h-5 text-[#00685f]" />,
      tag: 'Evaluasi',
      action: () => onNavigate('evaluasi-bk'),
    },
    {
      id: 'tindak-lanjut',
      title: 'Tindak Lanjut',
      desc: 'Pusat pengingat restitusi kasus, layanan belum dievaluasi, & jadwal tindak lanjut BK',
      icon: <BellRing className="w-5 h-5 text-amber-600" />,
      tag: 'Monitoring',
      action: () => onNavigate('peringatan'),
    },
    {
      id: 'pilar',
      title: 'Pilar 1-4 Bimbingan Konseling',
      desc: 'Layanan Dasar, Perencanaan Individual, Responsif, & Dukungan Sistem',
      icon: <Columns3 className="w-5 h-5 text-indigo-600" />,
      tag: 'Komprehensif',
      action: () => setShowPilarModal(true),
    },
    {
      id: 'rpl',
      title: 'RPL (Rencana Pelaksanaan Layanan)',
      desc: 'Format RPL 1 Lembar Kurikulum Merdeka untuk bimbingan klasikal & kelompok',
      icon: <FileText className="w-5 h-5 text-blue-600" />,
      tag: 'RPL BK',
      action: () => onNavigate('studio-pdf'),
    },
    {
      id: 'sosiometri',
      title: 'Sosiometri Lanjutan',
      desc: 'Pemetaan hubungan pertemanan, dinamika sosial siswa, & sosiogram kelas',
      icon: <Share2 className="w-5 h-5 text-purple-600" />,
      tag: 'Asesmen',
      action: () => onNavigate('asesmen-bk'),
    },
    {
      id: 'panggilan-ortu',
      title: 'Surat Panggilan Orang Tua',
      desc: 'Pembuatan surat undangan pemanggilan resmi, berita acara, & tanda tangan',
      icon: <Mail className="w-5 h-5 text-rose-600" />,
      tag: 'Undangan',
      action: () => onNavigate('panggilan-ortu'),
    },
    {
      id: 'alih-tangan',
      title: 'Alih Tangan Kasus (Referral)',
      desc: 'Prosedur & rujukan kasus siswa ke pihak ahli eksternal (Psikolog/Puskesmas)',
      icon: <UserCheck className="w-5 h-5 text-purple-600" />,
      tag: 'Rujukan',
      action: () => setShowAlihTanganModal(true),
    },
  ];

  // DATA & KEAMANAN (Backup & Restore + Diagnosa Data & Pemulihan Sekolah)
  const dataKeamananItems: MenuItemCard[] = [
    {
      id: 'diagnosa-data',
      title: 'Diagnosa Data & Pulihkan Sekolah Lama',
      desc: 'Cek schoolId & NPSN aktif, jumlah siswa/layanan di Cloud Firestore, kembali ke sekolah sebelumnya, & pulihkan data lama',
      icon: <Activity className="w-5 h-5 text-amber-600" />,
      tag: 'Diagnosa',
      action: () => onNavigate('diagnosa-data'),
    },
    {
      id: 'backup-restore',
      title: 'Backup, Perbaikan & Keamanan Data',
      desc: '3 Tab Lengkap: Backup & Restore (JSON/CSV/Excel/PDF), Perbaikan Data & Sampah, serta Audit Identitas Sekolah',
      icon: <Database className="w-5 h-5 text-[#00685f]" />,
      tag: '3 Tab Data',
      action: () => onNavigate('backup-restore'),
    },
  ];

  // ALAT BANTU & REFERENSI (3 kartu: Apresiasi, Jurnal Harian, Panduan Aplikasi & BK)
  const alatBantuItems: MenuItemCard[] = [
    {
      id: 'apresiasi',
      title: 'Apresiasi & Prestasi Siswa',
      desc: 'Pencatatan penghargaan karakter baik, bakat, minat, & prestasi siswa',
      icon: <Award className="w-5 h-5 text-amber-600" />,
      tag: 'Prestasi',
      action: () => onNavigate('apresiasi'),
    },
    {
      id: 'jurnal',
      title: 'Jurnal Harian Guru BK',
      desc: 'Buku catatan harian kegiatan bimbingan siap cetak untuk pengawas sekolah',
      icon: <FileText className="w-5 h-5 text-teal-600" />,
      tag: 'Jurnal',
      action: () => onNavigate('jurnal-harian'),
    },
    {
      id: 'panduan-gabungan',
      title: 'Panduan Aplikasi & BK',
      desc: '2 Tab Lengkap: Cara Pakai Aplikasi (Ekspor PDF) & Panduan Resmi BK BSKAP 2022',
      icon: <BookOpen className="w-5 h-5 text-sky-600" />,
      tag: '2 Tab Panduan',
      action: () => setShowPanduanModal(true),
    },
  ];

  // PENGATURAN, DAFTAR GURU, & LINK PIKET (3 kartu)
  const pengaturanItems: MenuItemCard[] = [
    {
      id: 'pengaturan',
      title: 'Pengaturan',
      desc: 'Profil Guru BK, penetapan rombel kelas asuhan, tanda tangan, & konfigurasi sekolah',
      icon: <Settings className="w-5 h-5 text-slate-700" />,
      tag: 'Sistem',
      action: () => onNavigate('pengaturan'),
    },
    {
      id: 'kelola-guru-piket',
      title: 'Kelola Guru Pencatat (Upload CSV)',
      desc: `Tambah & kelola daftar guru pencatat via CSV (${teachersList.length} guru di cloud)`,
      icon: <Users className="w-5 h-5 text-[#00685f]" />,
      tag: `${teachersList.length} Guru`,
      action: () => onNavigate('kelola-guru-piket'),
    },
    {
      id: 'daftar-guru',
      title: 'Daftar Guru Lengkap',
      desc: `Direktori gabungan Guru Pencatat, Wali Kelas, & Guru BK (${combinedTeachers.length} guru)`,
      icon: <Users className="w-5 h-5 text-slate-600" />,
      tag: `${combinedTeachers.length} Guru`,
      action: () => setShowDaftarGuruModal(true),
    },
    {
      id: 'salin-link-piket',
      title: copiedPiketLink ? 'Link Catatan Kedisiplinan Tersalin ✓' : 'Salin Link Catatan Kedisiplinan',
      desc: `Salin tautan form rujukan untuk Guru Pencatat: ${piketUrl}`,
      icon: copiedPiketLink ? <Check className="w-5 h-5 text-emerald-600" /> : <Link2 className="w-5 h-5 text-[#00685f]" />,
      tag: copiedPiketLink ? 'Tersalin' : 'Salin URL',
      action: handleCopyLinkPiket,
    },
    {
      id: 'salin-link-absensi',
      title: copiedAbsensiLink ? 'Link Form Absensi & Jurnal Tersalin ✓' : 'Salin Link Form Absensi & Jurnal',
      desc: `Bagikan ke Wali Kelas / Guru Piket / Guru Mapel tanpa login BK: ${absensiUrl}`,
      icon: copiedAbsensiLink ? <Check className="w-5 h-5 text-emerald-600" /> : <Link2 className="w-5 h-5 text-teal-700" />,
      tag: copiedAbsensiLink ? 'Tersalin' : 'Share URL',
      action: handleCopyLinkAbsensi,
    },
  ];

  const renderSection = (
    title: string,
    dotClass: string,
    items: MenuItemCard[],
    colsClass: string = 'grid-cols-1 md:grid-cols-2'
  ) => (
    <div className="space-y-3">
      <div className="flex items-center gap-2 px-1">
        <div className={`w-2.5 h-2.5 rounded-full ${dotClass}`} />
        <h2 className="text-xs sm:text-sm font-black text-[#0b1c30] uppercase tracking-wider">
          {title}
        </h2>
      </div>
      <div className={`grid ${colsClass} gap-3.5`}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={item.action}
            className="flex items-start gap-4 p-4 liquid-glass hover:border-[#00685f]/40 hover:-translate-y-0.5 rounded-2xl text-left transition-all cursor-pointer group active:scale-98"
          >
            <div className="p-3 rounded-xl bg-white/65 group-hover:bg-teal-500/12 transition-colors border border-white/80 shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
              {item.icon}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-black text-[#0b1c30] group-hover:text-[#00685f] transition-colors leading-snug">
                  {item.title}
                </h3>
                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-white/75 border border-white/80 text-gray-700 shrink-0">
                  {item.tag}
                </span>
              </div>
              <p className="text-xs text-[#3d4947] opacity-80 mt-1 line-clamp-2 leading-relaxed">
                {item.desc}
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-[#00685f] group-hover:translate-x-0.5 transition-all shrink-0 mt-3" />
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-[100px]">
      {/* Tombol Kembali */}
      <div>
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="inline-flex items-center gap-2 px-4 py-2 liquid-glass-btn text-[#00685f] rounded-xl text-sm font-extrabold transition-all cursor-pointer active:scale-95 group"
        >
          <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
          <span>Kembali ke Beranda</span>
        </button>
      </div>

      {/* Judul Halaman */}
      <div className="liquid-glass p-5 sm:p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#00685f] bg-teal-500/10 px-2.5 py-0.5 rounded-md border border-teal-500/20">
            Administrasi &amp; Perangkat BK
          </span>
          <h1 className="text-2xl sm:text-3xl font-black text-[#0b1c30] mt-1 tracking-tight">
            Menu Lainnya
          </h1>
          <p className="text-xs sm:text-sm text-[#3d4947] mt-1 font-medium">
            Program tahunan, instrumen sosiometri, RPL, backup &amp; keamanan data, daftar guru, serta salin link catatan kedisiplinan.
          </p>
        </div>

        {activeCounselor && (
          <div className="flex items-center gap-3 p-3 bg-white/60 backdrop-blur-sm rounded-2xl border border-white/80 self-start sm:self-auto shrink-0">
            <div className="w-10 h-10 rounded-full liquid-glass-primary text-white flex items-center justify-center font-bold text-sm">
              {activeCounselor.name ? activeCounselor.name.charAt(0) : 'G'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black text-[#0b1c30] truncate">{activeCounselor.name}</p>
              <p className="text-[11px] text-gray-500 truncate">{activeCounselor.role || 'Guru BK'}</p>
            </div>
          </div>
        )}
      </div>

      {/* 1. PERANGKAT & ADMINISTRASI BK */}
      {renderSection('Perangkat & Administrasi BK', 'bg-[#00685f]', perangkatItems, 'grid-cols-1 md:grid-cols-2')}

      {/* 2. DATA & KEAMANAN */}
      {renderSection('Data & Keamanan', 'bg-emerald-600', dataKeamananItems, 'grid-cols-1 md:grid-cols-2')}

      {/* 3. ALAT BANTU & REFERENSI */}
      {renderSection('Alat Bantu & Referensi', 'bg-blue-600', alatBantuItems, 'grid-cols-1 md:grid-cols-2')}

      {/* 4. PENGATURAN, DAFTAR GURU & LINK CATATAN KEDISIPLINAN */}
      {renderSection('Pengaturan, Daftar Guru & Link Catatan Kedisiplinan', 'bg-slate-600', pengaturanItems, 'grid-cols-1 md:grid-cols-2')}

      {/* Tombol Keluar / Ganti Akun */}
      {onLogout && (
        <div className="pt-1">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-between gap-4 p-4 bg-rose-50/75 hover:bg-rose-100/80 backdrop-blur-md border border-rose-200/80 rounded-2xl text-left transition-all cursor-pointer active:scale-99 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="p-2.5 rounded-xl bg-white/80 text-rose-600 border border-rose-200/80 shrink-0">
                <LogOut className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-rose-900">Ganti Sekolah / Pindah Akun</h3>
                <p className="text-xs text-rose-700 mt-0.5">
                  Bersihkan cache sesi &amp; listener Firebase secara aman lalu masuk dengan akun atau sekolah lainnya.
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-rose-500 shrink-0" />
          </button>
        </div>
      )}

      {/* Modal Daftar Guru */}
      {showDaftarGuruModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b1c30]/45 backdrop-blur-md"
          onClick={() => setShowDaftarGuruModal(false)}
        >
          <div
            className="liquid-glass-strong rounded-3xl max-w-2xl w-full p-5 sm:p-6 space-y-4 max-h-[88vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[#e6f4f1] text-[#00685f]">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#0b1c30]">Daftar Guru &amp; Tim Pencatat</h3>
                  <p className="text-xs text-gray-500">
                    Total {combinedTeachers.length} guru (Cloud Teachers, Guru BK, &amp; Wali Kelas)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDaftarGuruModal(false)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-full hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative shrink-0">
              <Search className="w-4 h-4 text-[#00685f] absolute left-3.5 top-3 pointer-events-none" />
              <input
                type="text"
                value={guruSearch}
                onChange={(e) => setGuruSearch(e.target.value)}
                placeholder="Cari nama guru atau jabatan..."
                className="w-full bg-[#f8faf9] border border-[#bcc9c6]/60 focus:border-[#00685f] rounded-xl pl-10 pr-4 py-2.5 text-xs sm:text-sm font-semibold text-[#0b1c30] focus:outline-none"
              />
            </div>

            <div className="overflow-y-auto flex-1 space-y-2 pr-1">
              {filteredTeachers.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500 font-semibold">
                  Tidak ada data guru yang cocok dengan pencarian "{guruSearch}".
                </div>
              ) : (
                filteredTeachers.map((t, idx) => (
                  <div
                    key={`${t.name}-${idx}`}
                    className="p-3 rounded-xl bg-[#f8faf9] border border-[#bcc9c6]/40 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-extrabold text-[#0b1c30] truncate">
                        {t.name}
                      </p>
                      <p className="text-[11px] text-[#3d4947] truncate">
                        {t.role} {t.extra ? `• ${t.extra}` : ''}
                      </p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-lg bg-white border border-gray-200 text-[10px] font-bold text-[#00685f] shrink-0">
                      {t.source}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyLinkPiket}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#e6f4f1] hover:bg-[#00685f] text-[#00685f] hover:text-white rounded-xl text-xs font-extrabold transition-colors cursor-pointer"
              >
                {copiedPiketLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedPiketLink ? 'Link Catatan Kedisiplinan Tersalin' : 'Salin Link Catatan Kedisiplinan'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDaftarGuruModal(false);
                  onNavigate('pengaturan');
                }}
                className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-extrabold cursor-pointer"
              >
                Kelola di Pengaturan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Alih Tangan Kasus */}
      {showAlihTanganModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b1c30]/45 backdrop-blur-md">
          <div className="liquid-glass-strong rounded-3xl max-w-lg w-full p-6 space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-white/60">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-rose-100/90 text-rose-700">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#0b1c30]">Alih Tangan Kasus (Referral)</h3>
                  <p className="text-xs text-gray-500">Prosedur rujukan kasus siswa ke pihak ahli</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAlihTanganModal(false)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-full hover:bg-white/60 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="text-xs text-[#3d4947] space-y-3 leading-relaxed">
              <p>
                <strong>Kapan Alih Tangan Kasus dilakukan?</strong>
                <br />
                Dilakukan saat masalah siswa berada di luar kewenangan guru BK, seperti gangguan klinis/kejiwaan berat, kecanduan narkoba, kekerasan seksual/hukum, atau penyakit fisik kronis.
              </p>
              <div className="p-3 bg-amber-50/80 rounded-2xl border border-amber-200/80 space-y-1">
                <p className="font-bold text-amber-900">Alur Standar Referral:</p>
                <ol className="list-decimal pl-4 space-y-0.5 text-amber-800">
                  <li>Konsultasi dengan Kepala Sekolah &amp; orang tua/wali.</li>
                  <li>Pembuatan Surat Pengantar / Berita Acara Alih Tangan.</li>
                  <li>Pemberian rujukan ke Lembaga Ahli (Psikolog/Puskesmas/Dinsos).</li>
                  <li>Pemantauan berkala (follow-up) perkembangan siswa di sekolah.</li>
                </ol>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAlihTanganModal(false);
                  onNavigate('layanan-bk');
                }}
                className="px-4 py-2 liquid-glass-primary text-white rounded-xl text-xs font-black cursor-pointer"
              >
                Buka Format Surat Rujukan di Layanan BK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 4 Pilar BK */}
      {showPilarModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b1c30]/45 backdrop-blur-md">
          <div className="liquid-glass-strong rounded-3xl max-w-2xl w-full p-6 space-y-4 animate-in fade-in zoom-in-95 duration-200 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700">
                  <Columns3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#0b1c30]">4 Pilar Bimbingan Konseling Komprehensif</h3>
                  <p className="text-xs text-gray-500">Struktur program resmi Kemendikbudristek &amp; POP BK</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPilarModal(false)}
                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-full hover:bg-gray-100 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 space-y-1">
                <p className="font-black text-teal-900 text-sm">1. Layanan Dasar</p>
                <p className="text-teal-800 leading-relaxed">
                  Bimbingan klasikal tatap muka di kelas, bimbingan kelompok, serta papan bimbingan untuk seluruh siswa tanpa terkecuali.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 space-y-1">
                <p className="font-black text-blue-900 text-sm">2. Perencanaan Individual</p>
                <p className="text-blue-800 leading-relaxed">
                  Membantu siswa merencanakan masa depan, studi lanjut ke SMA/SMK, asesmen minat bakat, dan pemilihan karir.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
                <p className="font-black text-rose-900 text-sm">3. Layanan Responsif</p>
                <p className="text-rose-800 leading-relaxed">
                  Konseling individual, mediasi masalah teman sebaya, home visit, pemanggilan ortu, serta penanganan kasus darurat.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-200 space-y-1">
                <p className="font-black text-purple-900 text-sm">4. Dukungan Sistem</p>
                <p className="text-purple-800 leading-relaxed">
                  Pengembangan keprofesian berkelanjutan, manajemen prota/prosem, riset sosiometri, dan kolaborasi pihak sekolah.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowPilarModal(false)}
                className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-xl text-xs font-bold cursor-pointer"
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
