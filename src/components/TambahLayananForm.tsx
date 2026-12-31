import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Student, 
  CounselingService, 
  BKServiceType, 
  BKComponentType, 
  PresetServiceData, 
  ViolationRecord,
  BidangBimbinganType,
  HomeVisitRecord,
  ServiceHomeVisitDetails,
  ServiceIndividualDetails,
  ServiceKelompokParticipant,
  ServiceMediasiDetails,
  ServiceKlasikalDetails,
  ServiceObservasiWawancaraReferalDetails,
  Counselor,
  ServiceDelegation,
  ServiceDelegationTarget,
  ClassAttendanceRecord
} from '../types';
import {
  DELEGATION_TARGETS,
  getDelegationTargetLabel,
  getSchoolTeacherDirectory,
  resolveWaliKelasForClass,
  LayananFollowUpChoice,
} from '../utils/delegationHelper';
import ServiceSaranAiPanel from './ServiceSaranAiPanel';
import {
  ServiceTargetScope,
  getTargetScopeForServiceType,
  getServicePihakTerkait,
  isTanpaSiswaService,
} from '../utils/serviceTargetHelper';
import { 
  Search, 
  Check, 
  CheckCircle2, 
  ArrowLeft, 
  ArrowRight,
  BookOpen, 
  Clock, 
  Users, 
  Smartphone, 
  Zap, 
  Home, 
  MessageSquare, 
  Mail, 
  Eye, 
  X, 
  Scale,
  UserPlus,
  HelpCircle,
  Compass,
  FileCheck,
  Target,
  GraduationCap,
  Award,
  Network,
  Building2,
  Settings,
  Layers,
  ChevronRight,
  AlertTriangle,
  User,
  Calendar,
  Wand2,
  RotateCcw,
  Bot,
  FileText,
  ChevronDown,
  ShieldCheck,
  CheckSquare,
  Square,
  MapPin,
  PenTool,
  Download,
  ExternalLink,
  Camera,
  Upload,
  Phone,
  UserCheck,
  Plus,
  Trash2,
  Info
} from 'lucide-react';
import { showToast } from '../utils/toast';
import { generateServicePDF, downloadHomeVisitPDF } from '../utils/pdfGenerator';
import { formatCardDateTime, formatCardDate, formatCardTime, formatTanggalIndonesia } from '../utils/dateFormatter';
import { getCloudCollectionData, setCloudCollectionData, saveToFirestore, broadcastRealtimeChange, auth } from '../utils/firestoreSync';
import { getActiveSchoolId, getSchoolConfig } from '../utils/schoolConfig';
import {
  StandardBlokAIdentitas,
  StandardBlokBKonteks,
  StandardBlokDTindakLanjut,
  StandardizedBlokBState,
  StandardizedBlokDState,
  StandardizedServiceFormKind,
  getDefaultBlokDState,
  buildLocalContextAwareRecommendation,
  requestContextualServiceFormAi,
} from './ServiceFormSharedBlocks';
import { BIDANG_HEX_COLORS, mapJenisMasalahToBidang } from '../utils/evaluationHelpers';
import { getEffectiveCounselorId } from '../utils/superAdminConfig';
import { compareClassNames } from '../utils/classNormalizer';
import { useSchoolCustomClasses } from '../utils/schoolClasses';
import { resolveRelativeDates, formalizeIndonesianClause } from '../utils/siBecikFormatter';
import {
  BkAssistantContext,
  BkFieldAssistant,
  BkReminderStrip,
} from './BkFieldAssistant';
import {
  BkReminderItem,
  evaluateBkFormReminders,
  maskStudentNamesAndNisn,
} from '../utils/bkAssistantRules';

interface TambahLayananFormProps {
  students: Student[];
  violations?: ViolationRecord[];
  existingServices?: CounselingService[];
  activeCounselor?: Counselor | null;
  preSelectedStudentId?: string;
  presetServiceData?: PresetServiceData | null;
  onClearPresetServiceData?: () => void;
  onSaveService: (service: Omit<CounselingService, 'id'>) => void;
  onCancel: () => void;
  onNavigateToRiwayat?: () => void;
}

// Model data layanan
export interface ServiceDefinition {
  type: BKServiceType;
  label: string;
  group: 'Layanan Dasar' | 'Layanan Responsif' | 'Perencanaan Individual' | 'Dukungan Sistem';
  pilarId: BKComponentType;
  bidangDefault: BidangBimbinganType;
  desc: string;
  defaultMode: 'Individu' | 'Kelompok' | 'Klasikal';
  targetScope?: ServiceTargetScope;
  icon: React.ComponentType<{ className?: string }>;
  accentColor: string;
}

function getServiceCardModeLabel(srv: ServiceDefinition): string {
  const scope =
    srv.targetScope ||
    getTargetScopeForServiceType(srv.type, srv.defaultMode, srv.pilarId);
  if (scope === 'tanpa_siswa') return 'Dukungan Sistem';
  return srv.defaultMode;
}

// 16+ Layanan Resmi BK Komprehensif / POP BK Terorganisir dalam 4 Grup
export const ALL_16_SERVICES: ServiceDefinition[] = [
  // GRUP 1: LAYANAN DASAR
  {
    type: 'Bimbingan Klasikal',
    label: 'Bimbingan Klasikal',
    group: 'Layanan Dasar',
    pilarId: 'Layanan Dasar',
    bidangDefault: 'Belajar',
    desc: 'Layanan terencana tatap muka di kelas untuk seluruh siswa',
    defaultMode: 'Klasikal',
    icon: Users,
    accentColor: 'border-teal-200 bg-teal-50/70 text-teal-900 hover:border-teal-400',
  },
  {
    type: 'Bimbingan Kelompok',
    label: 'Bimbingan Kelompok',
    group: 'Layanan Dasar',
    pilarId: 'Layanan Dasar',
    bidangDefault: 'Sosial',
    desc: 'Dinamika kelompok kecil untuk mengembangkan potensi & empati',
    defaultMode: 'Kelompok',
    icon: Users,
    accentColor: 'border-teal-200 bg-teal-50/70 text-teal-900 hover:border-teal-400',
  },
  {
    type: 'Layanan Penguasaan Konten',
    label: 'Penguasaan Konten Belajar',
    group: 'Layanan Dasar',
    pilarId: 'Layanan Dasar',
    bidangDefault: 'Belajar',
    desc: 'Metode belajar efektif, literasi, dan manajemen waktu belajar',
    defaultMode: 'Kelompok',
    icon: BookOpen,
    accentColor: 'border-teal-200 bg-teal-50/70 text-teal-900 hover:border-teal-400',
  },
  {
    type: 'Layanan Informasi',
    label: 'Layanan Informasi',
    group: 'Layanan Dasar',
    pilarId: 'Layanan Dasar',
    bidangDefault: 'Pribadi',
    desc: 'Pemberian informasi pendidikan, wawasan sosial, dan pencegahan',
    defaultMode: 'Klasikal',
    icon: Info,
    accentColor: 'border-teal-200 bg-teal-50/70 text-teal-900 hover:border-teal-400',
  },
  {
    type: 'Layanan Orientasi',
    label: 'Layanan Orientasi',
    group: 'Layanan Dasar',
    pilarId: 'Layanan Dasar',
    bidangDefault: 'Sosial',
    desc: 'Pengenalan lingkungan sekolah dan adaptasi budaya belajar baru',
    defaultMode: 'Klasikal',
    icon: Compass,
    accentColor: 'border-teal-200 bg-teal-50/70 text-teal-900 hover:border-teal-400',
  },
  {
    type: 'Papan Bimbingan & Media BK',
    label: 'Papan Bimbingan & Media',
    group: 'Layanan Dasar',
    pilarId: 'Layanan Dasar',
    bidangDefault: 'Pribadi',
    desc: 'Publikasi infografis, poster, dan media edukasi karakter',
    defaultMode: 'Klasikal',
    icon: BookOpen,
    accentColor: 'border-teal-200 bg-teal-50/70 text-teal-900 hover:border-teal-400',
  },
  {
    type: 'Asesmen Kebutuhan (Need Assessment)',
    label: 'Asesmen Kebutuhan (AKPD)',
    group: 'Layanan Dasar',
    pilarId: 'Layanan Dasar',
    bidangDefault: 'Pribadi',
    desc: 'Pemetaan instrumen angket kebutuhan, sosiometri, dan profil siswa',
    defaultMode: 'Klasikal',
    icon: FileCheck,
    accentColor: 'border-teal-200 bg-teal-50/70 text-teal-900 hover:border-teal-400',
  },

  // GRUP 2: LAYANAN RESPONSIF (KONSELING)
  {
    type: 'Layanan Konseling Perorangan (Individual)',
    label: 'Konseling Individual',
    group: 'Layanan Responsif',
    pilarId: 'Layanan Responsif',
    bidangDefault: 'Pribadi',
    desc: 'Sesi tatap muka personal pengentasan masalah krisis, emosi & perilaku',
    defaultMode: 'Individu',
    icon: MessageSquare,
    accentColor: 'border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-400',
  },
  {
    type: 'Layanan Konseling Kelompok',
    label: 'Konseling Kelompok',
    group: 'Layanan Responsif',
    pilarId: 'Layanan Responsif',
    bidangDefault: 'Sosial',
    desc: 'Pengentasan masalah bersama melalui dinamika terapeutik kelompok',
    defaultMode: 'Kelompok',
    icon: Users,
    accentColor: 'border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-400',
  },
  {
    type: 'Layanan Konsultasi',
    label: 'Konsultasi / Kolaborasi',
    group: 'Layanan Responsif',
    pilarId: 'Layanan Responsif',
    bidangDefault: 'Sosial',
    desc: 'Koordinasi bersama wali kelas, orang tua, atau dewan guru',
    defaultMode: 'Individu',
    icon: HelpCircle,
    accentColor: 'border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-400',
  },
  {
    type: 'Konferensi Kasus (Case Conference)',
    label: 'Konferensi Kasus (Rapat Kasus)',
    group: 'Layanan Responsif',
    pilarId: 'Layanan Responsif',
    bidangDefault: 'Pribadi',
    desc: 'Pembahasan kasus komprehensif bersama guru, pimpinan & pihak ahli',
    defaultMode: 'Individu',
    icon: Scale,
    accentColor: 'border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-400',
  },
  {
    type: 'Kunjungan Rumah (Home Visit)',
    label: 'Home Visit (Kunjungan Rumah)',
    group: 'Layanan Responsif',
    pilarId: 'Layanan Responsif',
    bidangDefault: 'Sosial',
    desc: 'Kunjungan langsung ke kediaman orang tua/wali siswa',
    defaultMode: 'Individu',
    icon: Home,
    accentColor: 'border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-400',
  },
  {
    type: 'Alih Tangan Kasus (Referral)',
    label: 'Alih Tangan Kasus (Referral)',
    group: 'Layanan Responsif',
    pilarId: 'Layanan Responsif',
    bidangDefault: 'Pribadi',
    desc: 'Rujukan kasus ke pihak luar (Psikolog, Puskesmas, Rumah Sakit, Dinsos)',
    defaultMode: 'Individu',
    icon: UserPlus,
    accentColor: 'border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-400',
  },
  {
    type: 'Layanan Mediasi',
    label: 'Mediasi Konflik Siswa',
    group: 'Layanan Responsif',
    pilarId: 'Layanan Responsif',
    bidangDefault: 'Sosial',
    desc: 'Penyelesaian perselisihan, pertikaian, dan pemulihan relasi pertemanan',
    defaultMode: 'Kelompok',
    icon: Scale,
    accentColor: 'border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-400',
  },
  {
    type: 'Observasi & Wawancara',
    label: 'Observasi / Wawancara',
    group: 'Layanan Responsif',
    pilarId: 'Layanan Responsif',
    bidangDefault: 'Pribadi',
    desc: 'Asesmen perilaku langsung (observasi) atau penggalian data (wawancara siswa/guru/ortu)',
    defaultMode: 'Individu',
    icon: Eye,
    accentColor: 'border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-400',
  },

  // GRUP 3: PERENCANAAN INDIVIDUAL
  {
    type: 'Perencanaan Karir & Studi Lanjut',
    label: 'Perencanaan Karir & Studi',
    group: 'Perencanaan Individual',
    pilarId: 'Peminatan & Perencanaan Individual',
    bidangDefault: 'Karir',
    desc: 'Eksplorasi cita-cita, profil profesi, dan persiapan SMA/SMK',
    defaultMode: 'Individu',
    icon: GraduationCap,
    accentColor: 'border-blue-200 bg-blue-50/70 text-blue-900 hover:border-blue-400',
  },
  {
    type: 'Layanan Penempatan dan Penyaluran',
    label: 'Penempatan & Penyaluran',
    group: 'Perencanaan Individual',
    pilarId: 'Peminatan & Perencanaan Individual',
    bidangDefault: 'Karir',
    desc: 'Penyaluran minat bakat ekstrakurikuler & potensi unggulan',
    defaultMode: 'Individu',
    icon: Target,
    accentColor: 'border-blue-200 bg-blue-50/70 text-blue-900 hover:border-blue-400',
  },
  {
    type: 'Peminatan Studi & Ekstrakurikuler',
    label: 'Peminatan Ekstrakurikuler',
    group: 'Perencanaan Individual',
    pilarId: 'Peminatan & Perencanaan Individual',
    bidangDefault: 'Karir',
    desc: 'Pendampingan pemilihan klub bakat, olahraga, seni & kepemimpinan',
    defaultMode: 'Individu',
    icon: Award,
    accentColor: 'border-blue-200 bg-blue-50/70 text-blue-900 hover:border-blue-400',
  },
  {
    type: 'Konseling Perencanaan Individual',
    label: 'Konseling Masa Depan',
    group: 'Perencanaan Individual',
    pilarId: 'Peminatan & Perencanaan Individual',
    bidangDefault: 'Karir',
    desc: 'Sesi tatap muka khusus pemetaan rencana karir dan cita-cita pribadi',
    defaultMode: 'Individu',
    icon: Target,
    accentColor: 'border-blue-200 bg-blue-50/70 text-blue-900 hover:border-blue-400',
  },
  {
    type: 'Eksplorasi Bakat & Potensi',
    label: 'Eksplorasi Bakat & Potensi',
    group: 'Perencanaan Individual',
    pilarId: 'Peminatan & Perencanaan Individual',
    bidangDefault: 'Pribadi',
    desc: 'Identifikasi kecerdasan majemuk, kelebihan diri, dan minat spesifik',
    defaultMode: 'Individu',
    icon: Compass,
    accentColor: 'border-blue-200 bg-blue-50/70 text-blue-900 hover:border-blue-400',
  },
  {
    type: 'Portofolio & Rekam Jejak Siswa',
    label: 'Portofolio Rekam Jejak',
    group: 'Perencanaan Individual',
    pilarId: 'Peminatan & Perencanaan Individual',
    bidangDefault: 'Karir',
    desc: 'Penyusunan portofolio prestasi dan peta kemajuan belajar siswa',
    defaultMode: 'Individu',
    icon: Award,
    accentColor: 'border-blue-200 bg-blue-50/70 text-blue-900 hover:border-blue-400',
  },

  // GRUP 4: DUKUNGAN SISTEM (TANPA SISWA WAJIB)
  {
    type: 'Kolaborasi Guru & Wali Kelas',
    label: 'Kolaborasi Guru & Wali Kelas',
    group: 'Dukungan Sistem',
    pilarId: 'Layanan Dukungan Sistem',
    bidangDefault: 'Non-Bidang (Dukungan Sistem)',
    desc: 'Rapat koordinasi dan sinkronisasi penanganan perkembangan siswa',
    defaultMode: 'Klasikal',
    targetScope: 'tanpa_siswa',
    icon: Network,
    accentColor: 'border-[#141418]/20 bg-[#EEF3FF]/70 text-[#141418] hover:border-[#2D6BFF]/45',
  },
  {
    type: 'Kemitraan (Puskesmas/Psikolog/Mitra)',
    label: 'Kemitraan Mitra Ahli',
    group: 'Dukungan Sistem',
    pilarId: 'Layanan Dukungan Sistem',
    bidangDefault: 'Non-Bidang (Dukungan Sistem)',
    desc: 'Kerjasama dengan Puskesmas, Kepolisian, Psikolog, atau lembaga mitra',
    defaultMode: 'Klasikal',
    targetScope: 'tanpa_siswa',
    icon: Building2,
    accentColor: 'border-[#141418]/20 bg-[#EEF3FF]/70 text-[#141418] hover:border-[#2D6BFF]/45',
  },
  {
    type: 'Manajemen & Administrasi BK',
    label: 'Manajemen & Administrasi BK',
    group: 'Dukungan Sistem',
    pilarId: 'Layanan Dukungan Sistem',
    bidangDefault: 'Non-Bidang (Dukungan Sistem)',
    desc: 'Penyusunan program tahunan, RPL, rekap data & arsip layanan BK',
    defaultMode: 'Klasikal',
    targetScope: 'tanpa_siswa',
    icon: Settings,
    accentColor: 'border-[#141418]/20 bg-[#EEF3FF]/70 text-[#141418] hover:border-[#2D6BFF]/45',
  },
  {
    type: 'Pengembangan Keprofesian (MGBK/PKB)',
    label: 'Pengembangan Profesi (MGBK)',
    group: 'Dukungan Sistem',
    pilarId: 'Layanan Dukungan Sistem',
    bidangDefault: 'Non-Bidang (Dukungan Sistem)',
    desc: 'Keikutsertaan pelatihan keprofesian, workshop MGBK & riset BK',
    defaultMode: 'Individu',
    targetScope: 'tanpa_siswa',
    icon: Layers,
    accentColor: 'border-[#141418]/20 bg-[#EEF3FF]/70 text-[#141418] hover:border-[#2D6BFF]/45',
  },
  {
    type: 'Evaluasi & Supervisi Program',
    label: 'Evaluasi & Supervisi Program',
    group: 'Dukungan Sistem',
    pilarId: 'Layanan Dukungan Sistem',
    bidangDefault: 'Non-Bidang (Dukungan Sistem)',
    desc: 'Audit berkala akuntabilitas, ketercapaian program & supervisi',
    defaultMode: 'Klasikal',
    targetScope: 'tanpa_siswa',
    icon: FileCheck,
    accentColor: 'border-[#141418]/20 bg-[#EEF3FF]/70 text-[#141418] hover:border-[#2D6BFF]/45',
  },
];

// Topik Populer Khusus Konseling Individual
const TOPIK_POPULER = [
  { id: 'Motivasi', label: 'Motivasi Belajar', desc: 'Malas, nilai turun, tugas menumpuk' },
  { id: 'Disiplin & Telat', label: 'Disiplin & Telat', desc: 'Sering terlambat, bolos, seragam' },
  { id: 'Pertemanan', label: 'Pertemanan & Ejekan', desc: 'Diejek teman, dikucilkan, perselisihan' },
  { id: 'Game & Gadget', label: 'Game & Gadget', desc: 'Kecanduan HP, begadang main game' },
  { id: 'Emosi', label: 'Emosi & Perilaku', desc: 'Mudah marah, membangkang, gelisah' },
  { id: 'Masalah Rumah', label: 'Masalah Rumah', desc: 'Keluarga, ekonomi, kurang perhatian' },
];

// Materi Pilihan Khusus Bimbingan Klasikal
const MATERI_KLASIKAL_OPTIONS = [
  'Motivasi Belajar',
  'Anti Bullying',
  'Manajemen Waktu',
  'Karir & Masa Depan'
];

// Jenis Pelanggaran Catat Kasus
const PELANGGARAN_OPTIONS = [
  { name: 'Terlambat Hadir', points: 5 },
  { name: 'Membolos Sekolah / Jam Pelajaran', points: 15 },
  { name: 'Perselisihan / Berkelahi', points: 25 },
  { name: 'Perundungan (Bullying) & Ejekan', points: 25 },
  { name: 'Merokok / Rokok Elektrik', points: 30 },
  { name: 'Penggunaan HP saat KBM tanpa Izin', points: 10 },
  { name: 'Atribut Seragam Tidak Lengkap', points: 5 },
  { name: 'Membangkang Perintah Guru', points: 20 },
];

/**
 * Perapian catatan lokal tanpa mengarang fakta, diagnosis, atau kalimat template.
 * Hanya merapikan singkatan, ejaan formal BK, tanda baca, dan mengubah tanggal relatif menjadi tanggal nyata.
 */
function rapikanCatatanLokal(rawText: string): string {
  const clean = (rawText || '').trim();
  if (!clean) return '';

  const { text: withDates } = resolveRelativeDates(clean, new Date());
  const parts = withDates.split(/(\r?\n)+/).map((segment) => {
    if (!segment.trim() || /^\r?\n+$/.test(segment)) return segment;
    return segment
      .split(/(?<=[.!?])\s+/)
      .map((sentence) => formalizeIndonesianClause(sentence))
      .filter(Boolean)
      .join(' ');
  });

  return parts.join('').replace(/\n{3,}/g, '\n\n').trim();
}

export default function TambahLayananForm({
  students = [],
  violations = [],
  existingServices = [],
  activeCounselor = null,
  preSelectedStudentId,
  presetServiceData,
  onClearPresetServiceData,
  onSaveService,
  onCancel,
  onNavigateToRiwayat,
}: TambahLayananFormProps) {
  // SUCCESS SCREEN STATE
  const [savedSuccessService, setSavedSuccessService] = useState<CounselingService | null>(null);

  // MOBILE QUICK MODE TOGGLE (1-screen workflow for HP)
  const [quickMobileMode, setQuickMobileMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') return window.innerWidth < 768;
    return false;
  });
  const [quickProblemText, setQuickProblemText] = useState<string>(
    () => presetServiceData?.problem || ''
  );

  // WIZARD STEP STATE: 1 = Pilih Layanan, 2 = Pilih Siswa & Mode, 3 = Form Sesuai Layanan
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);

  // LANGKAH 1 STATES
  const [selectedService, setSelectedService] = useState<ServiceDefinition>(() => {
    if (presetServiceData?.serviceType) {
      const match = ALL_16_SERVICES.find((s) => s.type === presetServiceData.serviceType);
      if (match) return match;
    }
    return ALL_16_SERVICES.find((s) => s.type === 'Layanan Konseling Perorangan (Individual)') || ALL_16_SERVICES[7];
  });
  const [serviceSearchTerm, setServiceSearchTerm] = useState('');
  const [activeGroupFilter, setActiveGroupFilter] = useState<string>('semua');

  // LANGKAH 2 STATES
  const [mode, setMode] = useState<'Individu' | 'Kelompok' | 'Klasikal'>('Individu');
  const [selectedStudents, setSelectedStudents] = useState<Student[]>([]);
  const [studentSearchTerm, setStudentSearchTerm] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('');

  // LANGKAH 3 STATES (TAILORED FIELDS)
  // Shared fields
  const [date, setDate] = useState<string>(() => {
    const today = new Date();
    const tzOffset = today.getTimezoneOffset() * 60000;
    return new Date(today.getTime() - tzOffset).toISOString().slice(0, 10);
  });
  const [time, setTime] = useState<string>(() => {
    const today = new Date();
    return `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;
  });
  const [status, setStatus] = useState<'Selesai' | 'Terjadwal' | 'Dilimpahkan'>('Selesai');

  // Counselor resolution from activeCounselor prop, Firebase Auth user, or school config
  const activeCounselorInfo = useMemo(() => {
    const resolvedSchoolId = activeCounselor?.schoolId || getActiveSchoolId() || 'sch_20320262';
    if (activeCounselor) {
      return {
        id: getEffectiveCounselorId(activeCounselor),
        name: activeCounselor.name || auth.currentUser?.displayName || 'Guru Pembimbing BK',
        nip: activeCounselor.nip || '-',
        schoolId: resolvedSchoolId,
      };
    }
    try {
      const cfg = getSchoolConfig(resolvedSchoolId);
      const list = getCloudCollectionData<any>('bk_counselors', resolvedSchoolId);
      const currentEmail = auth.currentUser?.email?.toLowerCase();
      const currentUid = auth.currentUser?.uid;
      if (Array.isArray(list) && list.length > 0 && (currentUid || currentEmail)) {
        const found = list.find(
          (c: any) =>
            (currentUid && (c.uid === currentUid || c.id === currentUid)) ||
            (currentEmail && c.email && String(c.email).toLowerCase() === currentEmail)
        );
        if (found) {
          return {
            id: getEffectiveCounselorId(found),
            name: found.name || auth.currentUser?.displayName || 'Guru Pembimbing BK',
            nip: found.nip || '-',
            schoolId: resolvedSchoolId,
          };
        }
      }
      if (auth.currentUser?.displayName) {
        return {
          id: getEffectiveCounselorId({ uid: currentUid, email: currentEmail || undefined }),
          name: auth.currentUser.displayName,
          nip: '-',
          schoolId: resolvedSchoolId,
        };
      }
      if (cfg?.koordinatorBkName && cfg.koordinatorBkName !== 'Koordinator BK') {
        return {
          id: 'c1',
          name: cfg.koordinatorBkName,
          nip: cfg.koordinatorBkNip || '-',
          schoolId: resolvedSchoolId,
        };
      }
    } catch (e) {
      // ignore
    }
    return {
      id: 'c1',
      name: 'Guru Pembimbing BK',
      nip: '-',
      schoolId: resolvedSchoolId,
    };
  }, [activeCounselor]);

  // 1. KONSELING INDIVIDUAL STANDAR BK (ACCORDION BAGIAN A - F)
  // Accordion active tab: 'A' is OPEN by default, B-F are CLOSED by default
  const [activeAccordion, setActiveAccordion] = useState<string | null>('A');

  // Bagian A - Identitas
  const [counselingTempat, setCounselingTempat] = useState<'Ruang BK' | 'Kelas' | string>('Ruang BK');
  const [counselingPertemuanKe, setCounselingPertemuanKe] = useState<number>(1);
  const [counselingSifat, setCounselingSifat] = useState<'Sukarela' | 'Rujukan'>('Sukarela');

  // Bagian B - Masalah
  const [counselingTopic, setCounselingTopic] = useState('Motivasi');
  const [counselingRawStory, setCounselingRawStory] = useState('');
  const [counselingAiPolishedStory, setCounselingAiPolishedStory] = useState('');
  const [counselingUseAiStory, setCounselingUseAiStory] = useState(false);
  const [counselingTingkat, setCounselingTingkat] = useState<'Ringan' | 'Sedang' | 'Berat'>('Sedang');

  // Bagian C - Proses
  const [counselingTeknik, setCounselingTeknik] = useState<string[]>([
    'Solution-Focused Brief Counseling (SFBC)',
    'Mendengarkan Aktif (Active Listening)',
  ]);
  const [counselingDinamika, setCounselingDinamika] = useState<string>('');
  const [indivProsesPendekatan, setIndivProsesPendekatan] = useState<string>(
    'Solution-Focused Brief Counseling (SFBC) & Active Listening'
  );
  const [indivResponSiswa, setIndivResponSiswa] = useState<string>('');

  // Bagian D - Hasil
  const [counselingHasilKategori, setCounselingHasilKategori] = useState<
    'Paham Masalah' | 'Temukan Solusi' | 'Komitmen Perubahan' | 'Perlu Lanjut' | 'Dirujuk'
  >('Temukan Solusi');
  const [counselingKesimpulan, setCounselingKesimpulan] = useState<string>('');
  const [counselingKomitmenSiswa, setCounselingKomitmenSiswa] = useState<string>('');

  // Bagian E - Tindak Lanjut & Pelimpahan
  const [counselingFollowUp, setCounselingFollowUp] = useState<LayananFollowUpChoice>('Pantau 1 Minggu');
  const [delegateTarget, setDelegateTarget] = useState<ServiceDelegationTarget>('walikelas');
  const [delegateRecipientName, setDelegateRecipientName] = useState<string>('');
  const [delegateRecipientEmail, setDelegateRecipientEmail] = useState<string>('');
  const [delegateRecipientId, setDelegateRecipientId] = useState<string>('');
  const [delegateNote, setDelegateNote] = useState<string>('');
  const [counselingTindakLanjutMulti, setCounselingTindakLanjutMulti] = useState<string[]>([
    'Pantau 1 Minggu',
  ]);
  const [counselingJadwalEvaluasi, setCounselingJadwalEvaluasi] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const [counselingStatusAkhir, setCounselingStatusAkhir] = useState<'Selesai' | 'Berlanjut' | 'Dirujuk'>('Selesai');

  const schoolTeacherDirectory = useMemo(() => {
    return getSchoolTeacherDirectory(activeCounselorInfo.schoolId);
  }, [activeCounselorInfo.schoolId]);

  const attendanceHistoryForAi = useMemo(() => {
    try {
      return getCloudCollectionData<ClassAttendanceRecord>('bk_attendance_history', activeCounselorInfo.schoolId) || [];
    } catch {
      return [];
    }
  }, [activeCounselorInfo.schoolId]);

  const firstSelectedStudentClass = selectedStudents[0]?.class || '';
  useEffect(() => {
    if (counselingFollowUp !== 'Limpahkan') return;
    if (delegateTarget === 'walikelas') {
      const wali = resolveWaliKelasForClass(firstSelectedStudentClass, activeCounselorInfo.schoolId);
      if (wali) {
        setDelegateRecipientName(wali.name);
        setDelegateRecipientEmail(wali.email || '');
        setDelegateRecipientId('');
      }
    }
  }, [counselingFollowUp, delegateTarget, firstSelectedStudentClass, activeCounselorInfo.schoolId]);

  // Bagian F - Penutup
  const [counselingAgreedConfidentiality, setCounselingAgreedConfidentiality] = useState<boolean>(true);

  // Helper toggle teknik
  const handleToggleTeknik = (t: string) => {
    setCounselingTeknik((prev) =>
      prev.includes(t) ? prev.filter((item) => item !== t) : [...prev, t]
    );
  };

  // Helper toggle tindak lanjut multi
  const handleToggleTindakLanjutMulti = (tl: string) => {
    setCounselingTindakLanjutMulti((prev) =>
      prev.includes(tl) ? prev.filter((item) => item !== tl) : [...prev, tl]
    );
  };

  // Helper AI bantu tulis dinamika sesi BK
  const handleBantuTulisDinamika = () => {
    const studentName = selectedStudents[0]?.name || 'Siswa';
    const teknikStr = counselingTeknik.length > 0 ? counselingTeknik.join(', ') : 'Mendengarkan Aktif & Empati';
    const draft = `Pada sesi ini, ${studentName} awalnya tampak tertutup dan cemas, namun berangsur terbuka setelah konselor menerapkan teknik ${teknikStr}. Konseli secara mandiri mampu mengekspresikan kendala yang dialami seputar ${counselingTopic}, memahami konsekuensi perilaku diri, dan merespons bimbingan secara aktif serta menyepakati arah perubahan diri yang positif.`;
    setCounselingDinamika(draft);
    showToast('✨ Dinamika sesi berhasil disusun dengan bahasa resmi BK!', 'success');
  };

  // 2. Bimbingan Klasikal Specific (Standar RPL & POP BK)
  // Accordion active tab: 'A' is open by default, B-D are closed
  const [activeAccordionKlasikal, setActiveAccordionKlasikal] = useState<string | null>('A');

  // Tahap 2 Klasikal States
  const [klasikalHadir, setKlasikalHadir] = useState<number>(32);
  const [klasikalTidakHadir, setKlasikalTidakHadir] = useState<number>(0);
  const [klasikalJamKe, setKlasikalJamKe] = useState<string>('Jam Ke- 1 - 2 (07.15 - 08.35 WIB)');
  const [klasikalTempat, setKlasikalTempat] = useState<string>('Ruang Kelas');

  // Tahap 3 Klasikal - Bagian A (RPL)
  const [klasikalBidang, setKlasikalBidang] = useState<BidangBimbinganType>('Belajar');
  const [klasikalTopik, setKlasikalTopik] = useState<string>('Motivasi Belajar & Manajemen Waktu');
  const [klasikalTujuan, setKlasikalTujuan] = useState<string>(
    '1. Peserta didik dapat menganalisis faktor penghambat motivasi belajar (Kognitif).\n2. Peserta didik mampu membangun kesadaran positif untuk tidak menunda tugas sekolah (Afektif).\n3. Peserta didik dapat merumuskan jadwal belajar mandiri harian secara teratur (Psikomotorik).'
  );

  // Tahap 3 Klasikal - Bagian B (Pelaksanaan)
  const [klasikalMateriUraian, setKlasikalMateriUraian] = useState<string>(
    'Pemberian pemahaman mengenai pentingnya motivasi intrinsik dalam belajar, bahaya prokrastinasi (kebiasaan menunda tugas), serta strategi pembagian waktu belajar dan istirahat menggunakan teknik manajemen waktu teratur.'
  );
  const [klasikalMetode, setKlasikalMetode] = useState<string[]>([
    'Ceramah',
    'Diskusi Kelompok',
    'Tanya Jawab',
  ]);
  const [klasikalMedia, setKlasikalMedia] = useState<string[]>([
    'PPT',
    'Video',
    'Lembar Kerja',
  ]);

  // Tahap 3 Klasikal - Bagian C (Evaluasi)
  const [klasikalLaiseg, setKlasikalLaiseg] = useState<string>(
    'Siswa merasa antusias, aktif bertanya dan berdiskusi kelompok, serta memahami materi dengan baik.'
  );
  const [klasikalLaijapen, setKlasikalLaijapen] = useState<string>(
    'Siswa mulai mengumpulkan tugas tepat waktu dan mengurangi waktu bermain gadget dalam 1 minggu ke depan.'
  );
  const [klasikalLaijapang, setKlasikalLaijapang] = useState<string>(
    'Terbentuknya kemandirian belajar dan peningkatan prestasi akademik konsisten sepanjang semester.'
  );
  const [klasikalHasilEvaluasi, setKlasikalHasilEvaluasi] = useState<'Tercapai' | 'Sebagian' | 'Belum Tercapai'>('Tercapai');

  // Tahap 3 Klasikal - Bagian D (Tindak Lanjut)
  const [klasikalTindakLanjutChecklist, setKlasikalTindakLanjutChecklist] = useState<string[]>([
    'Lanjut Materi Berikutnya',
  ]);
  const [klasikalSiswaPerluLanjut, setKlasikalSiswaPerluLanjut] = useState<string>('');
  const [klasikalRencanaBerikutnya, setKlasikalRencanaBerikutnya] = useState<string>(
    'Pertemuan ke-2 minggu depan: Strategi Menghadapi Ujian & Regulasi Emosi Belajar'
  );

  // Fallbacks for compatibility with legacy klasikal fields
  const [klasikalMateri, setKlasikalMateri] = useState('Motivasi Belajar');
  const [klasikalCustomMateri, setKlasikalCustomMateri] = useState('');
  const [klasikalRawSummary, setKlasikalRawSummary] = useState('');
  const [klasikalAiSummary, setKlasikalAiSummary] = useState('');
  const [klasikalUseAi, setKlasikalUseAi] = useState(false);
  const [klasikalFollowUp, setKlasikalFollowUp] = useState<'Evaluasi' | 'Lanjut ke Sesi Berikutnya'>('Evaluasi');

  // Helper toggle Klasikal metode
  const handleToggleMetode = (m: string) => {
    setKlasikalMetode((prev) =>
      prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
    );
  };

  // Helper toggle Klasikal media
  const handleToggleMedia = (med: string) => {
    setKlasikalMedia((prev) =>
      prev.includes(med) ? prev.filter((item) => item !== med) : [...prev, med]
    );
  };

  // Helper toggle Klasikal tindak lanjut
  const handleToggleKlasikalTindakLanjut = (tl: string) => {
    setKlasikalTindakLanjutChecklist((prev) =>
      prev.includes(tl) ? prev.filter((item) => item !== tl) : [...prev, tl]
    );
  };

  // Helper AI buatkan tujuan dari topik
  const handleBuatkanTujuanDariTopik = () => {
    const t = klasikalTopik.trim() || 'Pengembangan Diri Siswa';
    const b = klasikalBidang || 'Belajar';
    const tujuan = `1. Peserta didik dapat menganalisis konsep dan urgensi ${t} pada bidang bimbingan ${b} (Aspek Kognitif/Pengenalan).\n2. Peserta didik mampu merefleksikan nilai-nilai positif serta menunjukkan sikap terbuka terhadap ${t} (Aspek Afektif/Akomodasi).\n3. Peserta didik dapat merumuskan langkah nyata dan mempraktikkan keterampilan ${t} dalam kehidupan sehari-hari (Aspek Tindakan/Psikomotorik).`;
    setKlasikalTujuan(tujuan);
    showToast('✨ Tujuan layanan berhasil dirumuskan secara komprehensif!', 'success');
  };

  // Helper AI bantu tulis materi klasikal
  const handleBantuTulisMateriKlasikal = () => {
    const t = klasikalTopik.trim() || 'Motivasi Belajar';
    const draft = `Materi Pokok Bimbingan Klasikal: "${t}"\n\n1. Pengertian & Esensi Topik:\nMenjelaskan pengertian ${t}, faktor-faktor pendukung internal (dalam diri) dan eksternal (lingkungan belajar), serta mengapa topik ini sangat penting bagi siswa.\n\n2. Refleksi Masalah Nyata di Sekolah:\nSiswa diajak mengidentifikasi kendala atau godaan nyata yang sering timbul dan menganalisis dampaknya terhadap masa depan.\n\n3. Langkah Solusi & Komitmen Nyata:\nSiswa merumuskan komitmen 3 tindakan nyata yang segera diterapkan dalam rutinitas sekolah dan belajar mandiri.`;
    setKlasikalMateriUraian(draft);
    showToast('✨ Uraian materi berhasil disusun dengan struktur standar BK!', 'success');
  };

  // Helper select class specifically for Klasikal
  const handleSelectKlasikalClass = (cls: string) => {
    setSelectedClass(cls);
    const inClass = students.filter((s) => s.class === cls);
    setSelectedStudents(inClass);
    setKlasikalHadir(inClass.length > 0 ? inClass.length : 32);
    setKlasikalTidakHadir(0);
    setKlasikalTempat(`Ruang Kelas ${cls}`);
  };

  // 3. Bimbingan Kelompok Specific
  const [bimbKelTema, setBimbKelTema] = useState('');
  const [bimbKelRawDinamika, setBimbKelRawDinamika] = useState('');
  const [bimbKelAiDinamika, setBimbKelAiDinamika] = useState('');
  const [bimbKelUseAi, setBimbKelUseAi] = useState(false);

  // 4. Konseling Kelompok Specific (Terstandar Blok A-D)
  const [konsKelPeranSiswa, setKonsKelPeranSiswa] = useState('');
  const [konsKelRawSummary, setKonsKelRawSummary] = useState('');
  const [konsKelAiSummary, setKonsKelAiSummary] = useState('');
  const [konsKelUseAi, setKonsKelUseAi] = useState(false);

  // Standardized Blok A / B / D shared across 4 revised forms (Kelompok, Mediasi, Klasikal, Observasi/Wawancara+Referal)
  const [stdTempat, setStdTempat] = useState<string>('Ruang BK');
  const [stdPertemuanKe, setStdPertemuanKe] = useState<number>(1);
  const [stdSifatLayanan, setStdSifatLayanan] = useState<'Baru' | 'Lanjutan'>('Baru');
  const [stdBlokB, setStdBlokB] = useState<StandardizedBlokBState>({
    jenisMasalah: 'Motivasi Belajar Rendah',
    alasanMasalahLainnya: '',
    tujuanLayanan: 'Mengubah Perilaku',
    teknik: 'Konseling Kelompok',
    baseline: {
      keparahan: 3,
      frekuensi: 3,
      motivasiAwal: 3,
      baselineDariIngatan: true,
    },
  });
  const [stdBlokD, setStdBlokD] = useState<StandardizedBlokDState>(() =>
    getDefaultBlokDState(activeCounselorInfo.name)
  );
  const [stdAiCustomRec, setStdAiCustomRec] = useState<string>('');
  const [isGeneratingStdAi, setIsGeneratingStdAi] = useState<boolean>(false);
  const [isPolishingBlokC, setIsPolishingBlokC] = useState<boolean>(false);

  // Blok C1: Konseling Kelompok Peserta
  const [kelompokParticipants, setKelompokParticipants] = useState<ServiceKelompokParticipant[]>([]);
  const [kelompokKomitmenBersama, setKelompokKomitmenBersama] = useState<string>('');
  const [kelompokAddStudentId, setKelompokAddStudentId] = useState<string>('');

  // Blok C2: Mediasi
  const [mediasiData, setMediasiData] = useState<ServiceMediasiDetails>({
    pihak1Nama: '',
    pihak2Nama: '',
    versiPihak1: '',
    versiPihak2: '',
    titikKonflikUtama: '',
    statusMediasi: 'Sepakat',
    kesepakatanBersama: '',
    alasanTidakSepakat: '',
    rencanaBerikutnya: '',
  });

  // Blok C3: Bimbingan Klasikal tambahan
  const [klasikalTotalSiswa, setKlasikalTotalSiswa] = useState<number>(32);
  const [klasikalDinamikaKelas, setKlasikalDinamikaKelas] = useState<'Aktif' | 'Pasif' | 'Gaduh' | 'Campuran'>('Aktif');
  const [klasikalResponSiswa, setKlasikalResponSiswa] = useState<string>('');

  // Blok C4: Observasi / Wawancara + Referal
  const [obsWawRefData, setObsWawRefData] = useState<ServiceObservasiWawancaraReferalDetails>({
    subJenis: 'Observasi',
    yangDiamati: '',
    tempat: 'Ruang Kelas',
    durasi: '20 menit',
    hasilPengamatan: '',
    diwawancarai: 'Siswa',
    pertanyaanKunci: '',
    ringkasanJawaban: '',
    alasanDirujuk: '',
    dirujukKe: 'Psikolog',
    statusRujukan: 'Menunggu',
  });

  // 5. Home Visit (Kunjungan Rumah) Specific
  // Tahap 2 States
  const [homeVisitAlamat, setHomeVisitAlamat] = useState('');
  const [homeVisitNamaOrtu, setHomeVisitNamaOrtu] = useState('');
  const [homeVisitNoHpOrtu, setHomeVisitNoHpOrtu] = useState('');
  const [homeVisitTanggal, setHomeVisitTanggal] = useState<string>(() => {
    const today = new Date();
    const tzOffset = today.getTimezoneOffset() * 60000;
    return new Date(today.getTime() - tzOffset).toISOString().slice(0, 10);
  });
  const [homeVisitJamBerangkat, setHomeVisitJamBerangkat] = useState('09:00 WIB');
  const [homeVisitPetugas, setHomeVisitPetugas] = useState('Guru BK + Wali Kelas');
  const [homeVisitTujuan, setHomeVisitTujuan] = useState<'Absen Lama' | 'Masalah Perilaku' | 'Tindak Lanjut Konseling' | 'Masalah Ekonomi' | 'Lainnya'>('Absen Lama');
  const [homeVisitTujuanCustom, setHomeVisitTujuanCustom] = useState('');

  // Tahap 3 Accordion: 'A' is open by default, 'B' and 'C' closed
  const [activeAccordionHomeVisit, setActiveAccordionHomeVisit] = useState<'A' | 'B' | 'C' | null>('A');

  // Accordion A: Pelaksanaan
  const [homeVisitYangDitemui, setHomeVisitYangDitemui] = useState<'Ayah' | 'Ibu' | 'Wali' | 'Lainnya'>('Ibu');
  const [homeVisitYangDitemuiLainnya, setHomeVisitYangDitemuiLainnya] = useState('');
  const [homeVisitKondisiRumah, setHomeVisitKondisiRumah] = useState('');
  const [homeVisitRawHasil, setHomeVisitRawHasil] = useState('');
  const [homeVisitAiHasil, setHomeVisitAiHasil] = useState('');
  const [homeVisitUseAi, setHomeVisitUseAi] = useState(false);

  // Accordion B: Kesepakatan
  const [homeVisitKesepakatanOrtu, setHomeVisitKesepakatanOrtu] = useState('');
  const [homeVisitKomitmenOrtu, setHomeVisitKomitmenOrtu] = useState('');
  const [homeVisitKomitmenSiswa, setHomeVisitKomitmenSiswa] = useState('');
  const [homeVisitKomitmenSekolah, setHomeVisitKomitmenSekolah] = useState('');

  // Accordion C: Bukti & Penutup
  const [homeVisitFotoBukti, setHomeVisitFotoBukti] = useState<string | null>(null);
  const [homeVisitFotoName, setHomeVisitFotoName] = useState<string>('');
  const [homeVisitTtdOrtu, setHomeVisitTtdOrtu] = useState('');
  const [homeVisitStatus, setHomeVisitStatus] = useState<'Berhasil Ditemui' | 'Rumah Kosong' | 'Ditolak'>('Berhasil Ditemui');
  const [homeVisitTindakLanjut, setHomeVisitTindakLanjut] = useState<string[]>([
    'Pantau 1 Minggu'
  ]);
  const [homeVisitJadwalPantau, setHomeVisitJadwalPantau] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });

  // Helper toggle Home Visit tindak lanjut
  const handleToggleHomeVisitTindakLanjut = (item: string) => {
    setHomeVisitTindakLanjut((prev) =>
      prev.includes(item) ? prev.filter((i) => i !== item) : [...prev, item]
    );
  };

  // Helper AI rapikan hasil pembicaraan Home Visit
  const handleBantuRapikanHasilHomeVisit = () => {
    const st = selectedStudents[0];
    const stName = st ? st.name : 'Siswa';
    const person = homeVisitYangDitemui === 'Lainnya' ? (homeVisitYangDitemuiLainnya || 'Keluarga') : homeVisitYangDitemui;
    const parentLabel = homeVisitNamaOrtu ? `Bapak/Ibu ${homeVisitNamaOrtu}` : `Orang Tua / Wali`;
    const raw = homeVisitRawHasil.trim();

    const polished = `1. Pelaksanaan & Penerimaan:\nTelah dilaksanakan kunjungan rumah (Home Visit) ke kediaman ananda ${stName} dan diterima secara baik oleh ${person} (${parentLabel}). Pertemuan berlangsung dalam suasana terbuka, komunikatif, dan penuh kekeluargaan.\n\n2. Kondisi Lingkungan & Temuan Fakta:\n${homeVisitKondisiRumah ? `Kondisi tempat tinggal: ${homeVisitKondisiRumah}. ` : ''}${raw || 'Pihak sekolah dan keluarga mendiskusikan kendala kehadiran serta faktor pemicu kesulitan belajar siswa di rumah.'}\n\n3. Hasil Pembicaraan:\nStatus kunjungan "${homeVisitStatus}". Pihak orang tua menyambut positif perhatian dari sekolah dan bersepakat membangun komunikasi aktif demi masa depan ananda.`;

    setHomeVisitAiHasil(polished);
    setHomeVisitUseAi(true);
    showToast('✨ Narasi hasil pembicaraan berhasil dirapikan dengan standar laporan BK!', 'success');
  };

  // Helper photo upload for Home Visit
  const handleHomeVisitPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        showToast('⚠️ Ukuran foto maksimal 5 MB', 'warning');
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        setHomeVisitFotoBukti(event.target?.result as string);
        setHomeVisitFotoName(file.name);
        showToast('📷 Foto dokumentasi home visit berhasil dimuat!', 'success');
      };
      reader.readAsDataURL(file);
    }
  };

  // 6. Konsultasi / Kolaborasi Specific
  const [konsultasiDiajakSiapa, setKonsultasiDiajakSiapa] = useState<'Wali Kelas' | 'Ortu' | 'Dewan Guru' | 'Psikolog'>('Wali Kelas');
  const [konsultasiRawMasalah, setKonsultasiRawMasalah] = useState('');
  const [konsultasiRawHasil, setKonsultasiRawHasil] = useState('');
  const [konsultasiAiHasil, setKonsultasiAiHasil] = useState('');
  const [konsultasiUseAi, setKonsultasiUseAi] = useState(false);

  // 6b. Dukungan Sistem (Tanpa Siswa Wajib) Specific
  const [dsPihakTerkait, setDsPihakTerkait] = useState('');
  const [dsNamaKegiatan, setDsNamaKegiatan] = useState('');
  const [dsUraian, setDsUraian] = useState('');
  const [dsHasilOutput, setDsHasilOutput] = useState('');
  const [dsTindakLanjut, setDsTindakLanjut] = useState('');
  const [dsShowOptionalStudentPicker, setDsShowOptionalStudentPicker] = useState(false);
  const [bkFormReminders, setBkFormReminders] = useState<BkReminderItem[]>([]);
  const [bkRemindersBypassed, setBkRemindersBypassed] = useState(false);

  // 7. Konferensi Kasus / Rapat Kasus Specific
  const [konferensiKasus, setKonferensiKasus] = useState('');
  const [konferensiPeserta, setKonferensiPeserta] = useState<string[]>(['Guru BK', 'Wali Kelas']);
  const [konferensiRawKeputusan, setKonferensiRawKeputusan] = useState('');
  const [konferensiAiKeputusan, setKonferensiAiKeputusan] = useState('');
  const [konferensiUseAi, setKonferensiUseAi] = useState(false);

  // 8. Alih Tangan Kasus Specific
  const [alihTanganDirujukKe, setAlihTanganDirujukKe] = useState<'Psikolog' | 'Pihak Luar' | 'Guru BK Lain'>('Psikolog');
  const [alihTanganRawAlasan, setAlihTanganRawAlasan] = useState('');
  const [alihTanganAiSurat, setAlihTanganAiSurat] = useState('');
  const [alihTanganUseAi, setAlihTanganUseAi] = useState(false);

  // 9. Catat Kasus Specific
  const [catatKasusJenis, setCatatKasusJenis] = useState('Terlambat Hadir');
  const [catatKasusPoin, setCatatKasusPoin] = useState(5);
  const [catatKasusRawKronologi, setCatatKasusRawKronologi] = useState('');
  const [catatKasusAiKronologi, setCatatKasusAiKronologi] = useState('');
  const [catatKasusUseAi, setCatatKasusUseAi] = useState(false);
  const [catatKasusSanksi, setCatatKasusSanksi] = useState<'Kasih Nasehat' | 'Surat Peringatan' | 'Panggil Ortu'>('Kasih Nasehat');

  // 10. Absen Kelas Specific
  const [absenAttendanceMap, setAbsenAttendanceMap] = useState<Record<string, 'Hadir' | 'Sakit' | 'Izin' | 'Alpa'>>({});

  // Sync address, parent name & phone from student when selected
  useEffect(() => {
    if (selectedStudents.length > 0) {
      const s = selectedStudents[0];
      if (!homeVisitAlamat) {
        setHomeVisitAlamat(`Alamat Kediaman Siswa ${s.name}`);
      }
      if (!homeVisitNamaOrtu) {
        const pName = `Bapak / Ibu Wali dari ${s.name}`;
        setHomeVisitNamaOrtu(pName);
        if (!homeVisitTtdOrtu) setHomeVisitTtdOrtu(pName);
      }
      if (!homeVisitNoHpOrtu) {
        const rawNisn = String(s.nisn || s.nis || '').trim();
        const nisDigits = rawNisn ? rawNisn.replace(/\D/g, '').slice(-4) : '2489';
        setHomeVisitNoHpOrtu(`0812-34${nisDigits}-7890`);
      }
    }
  }, [selectedStudents]);

  // Sync unhandled violation for Konferensi Kasus / Catat Kasus
  useEffect(() => {
    if (selectedStudents.length > 0 && violations && violations.length > 0) {
      const v = violations.find((item) => item.studentId === selectedStudents[0].id);
      if (v) {
        setKonferensiKasus(v.category);
        if (!catatKasusRawKronologi) {
          setCatatKasusRawKronologi(v.notes || v.category);
        }
      }
    }
  }, [selectedStudents, violations, catatKasusRawKronologi]);

  // Auto preset data handling
  useEffect(() => {
    if (preSelectedStudentId && students.length > 0) {
      const found = students.find((s) => s.id === preSelectedStudentId);
      if (found) {
        setSelectedStudents((prev) => (prev.length === 1 && prev[0]?.id === found.id ? prev : [found]));
        setMode((prev) => (prev === 'Individu' ? prev : 'Individu'));
      }
    }
  }, [preSelectedStudentId, students]);

  useEffect(() => {
    if (presetServiceData) {
      if (presetServiceData.serviceType) {
        const matched = ALL_16_SERVICES.find((s) => s.type === presetServiceData.serviceType);
        if (matched) {
          setSelectedService(matched);
          setMode(matched.defaultMode);
        }
      }
      if (presetServiceData.studentIds && presetServiceData.studentIds.length > 0) {
        const list = students.filter((s) => presetServiceData.studentIds?.includes(s.id));
        if (list.length > 0) {
          setSelectedStudents(list);
          if (list.length > 1) setMode('Kelompok');
        }
      }
      if (
        presetServiceData.targetType === 'Individu' ||
        presetServiceData.targetType === 'Kelompok' ||
        presetServiceData.targetType === 'Klasikal'
      ) {
        setMode(presetServiceData.targetType);
      }
      if (presetServiceData.problem) {
        setCounselingTopic(presetServiceData.problem);
        setQuickProblemText(presetServiceData.problem);
        setKonsultasiRawMasalah(presetServiceData.problem);
        setKonferensiKasus(presetServiceData.problem);
        setAlihTanganRawAlasan(presetServiceData.problem);
        setDsNamaKegiatan(presetServiceData.problem);
      }
      if (presetServiceData.description) {
        setCounselingRawStory(presetServiceData.description);
        setKlasikalRawSummary(presetServiceData.description);
        setHomeVisitRawHasil(presetServiceData.description);
        setKonsultasiRawHasil(presetServiceData.description);
        setDsUraian(presetServiceData.description);
      }
      if (presetServiceData.specificDetails?.pihakTerkait || presetServiceData.specificDetails?.mitraTerlibat) {
        setDsPihakTerkait(
          presetServiceData.specificDetails.pihakTerkait ||
            presetServiceData.specificDetails.mitraTerlibat ||
            ''
        );
      }
      if (presetServiceData.output) {
        setCounselingKesimpulan(presetServiceData.output);
        setKelompokKomitmenBersama(presetServiceData.output);
        setHomeVisitKesepakatanOrtu(presetServiceData.output);
      }
      if (presetServiceData.followUp) {
        setCounselingKomitmenSiswa(presetServiceData.followUp);
        setKlasikalRencanaBerikutnya(presetServiceData.followUp);
        setHomeVisitKomitmenSekolah(presetServiceData.followUp);
      }
      if (presetServiceData.scheduleDate && /^\d{4}-\d{2}-\d{2}$/.test(presetServiceData.scheduleDate)) {
        setDate(presetServiceData.scheduleDate);
        setCounselingJadwalEvaluasi(presetServiceData.scheduleDate);
      }
    }
  }, [presetServiceData, students]);

  // Sync mode & standardized Blok B defaults when selected service changes
  const handleSelectService = (srv: ServiceDefinition) => {
    setSelectedService(srv);
    setMode(srv.defaultMode);
    setStdAiCustomRec('');
    if (srv.type === 'Layanan Konseling Perorangan (Individual)') {
      setStdTempat('Ruang BK');
      setStdBlokB((prev) => ({
        ...prev,
        jenisMasalah: 'Motivasi Belajar Rendah',
        tujuanLayanan: 'Mengubah Perilaku',
        teknik: 'Konseling Individual',
      }));
    } else if (srv.type === 'Kunjungan Rumah (Home Visit)') {
      setStdTempat('Rumah Siswa');
      setStdBlokB((prev) => ({
        ...prev,
        jenisMasalah: 'Bolos',
        tujuanLayanan: 'Memberi Dukungan',
        teknik: 'Home Visit',
      }));
    } else if (srv.type === 'Layanan Konseling Kelompok') {
      setStdTempat('Ruang BK');
      setStdBlokB((prev) => ({
        ...prev,
        jenisMasalah: 'Motivasi Belajar Rendah',
        tujuanLayanan: 'Mengubah Perilaku',
        teknik: 'Konseling Kelompok',
      }));
    } else if (srv.type === 'Layanan Mediasi') {
      setStdTempat('Ruang BK');
      setStdBlokB((prev) => ({
        ...prev,
        jenisMasalah: 'Konflik Teman',
        tujuanLayanan: 'Menyelesaikan Konflik',
        teknik: 'Mediasi',
      }));
    } else if (srv.type === 'Bimbingan Klasikal') {
      setStdBlokB((prev) => ({
        ...prev,
        jenisMasalah: 'Motivasi Belajar Rendah',
        tujuanLayanan: 'Memahami Masalah',
        teknik: 'Bimbingan Klasikal',
      }));
    } else if (srv.type === 'Alih Tangan Kasus (Referral)') {
      setObsWawRefData((prev) => ({ ...prev, subJenis: 'Referal' }));
      setStdBlokB((prev) => ({
        ...prev,
        jenisMasalah: 'Kecemasan',
        tujuanLayanan: 'Memberi Dukungan',
        teknik: 'Referal',
      }));
    } else if (srv.type === 'Observasi & Wawancara') {
      setObsWawRefData((prev) => ({ ...prev, subJenis: 'Observasi' }));
      setStdBlokB((prev) => ({
        ...prev,
        jenisMasalah: 'Disiplin',
        tujuanLayanan: 'Memahami Masalah',
        teknik: 'Observasi',
      }));
    }
  };

  // Seed Konseling Kelompok participants & Mediasi parties whenever selectedStudents changes
  useEffect(() => {
    if (selectedService.type === 'Layanan Konseling Kelompok' && selectedStudents.length > 0) {
      setKelompokParticipants((prev) => {
        const existingMap = new Map(prev.map((p) => [p.studentId || p.nama, p]));
        return selectedStudents.map((st, idx) => {
          const hit = existingMap.get(st.id) || existingMap.get(st.name);
          return (
            hit || {
              id: `kp-${st.id}-${idx}`,
              studentId: st.id,
              nama: st.name,
              kelas: st.class,
              peran: 'Aktif',
              keterbukaan: 3,
              kesepakatanSiswa: '',
            }
          );
        });
      });
    }
    if (selectedService.type === 'Layanan Mediasi' && selectedStudents.length > 0) {
      setMediasiData((prev) => ({
        ...prev,
        pihak1Nama: prev.pihak1Nama || selectedStudents[0]?.name || '',
        pihak2Nama: prev.pihak2Nama || selectedStudents[1]?.name || '',
      }));
    }
  }, [selectedStudents, selectedService.type]);

  // Sync Klasikal total count when class changes
  useEffect(() => {
    if (selectedService.type === 'Bimbingan Klasikal' && selectedStudents.length > 0) {
      setKlasikalTotalSiswa(selectedStudents.length);
      setKlasikalHadir(selectedStudents.length);
    }
  }, [selectedStudents.length, selectedService.type]);

  const { customClasses: schoolCustomClasses } = useSchoolCustomClasses(
    activeCounselor?.schoolId || getActiveSchoolId()
  );

  // Available classes for Klasikal & Absen (strictly from this school's students & admin-created classes)
  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.class && s.class !== 'Kelas -') set.add(s.class);
    });
    (schoolCustomClasses || []).forEach((cls) => {
      const clean = String(cls || '').trim();
      if (clean) set.add(clean);
    });
    return Array.from(set).filter(Boolean).sort(compareClassNames);
  }, [students, schoolCustomClasses]);

  useEffect(() => {
    if (availableClasses.length > 0 && (!selectedClass || !availableClasses.includes(selectedClass))) {
      setSelectedClass(availableClasses[0]);
    } else if (availableClasses.length === 0 && selectedClass) {
      setSelectedClass('');
    }
  }, [availableClasses, selectedClass]);

  // Quick Action List: "Kasus Perlu Tindak Lanjut" (Ahmad Nur Wahid, dll)
  const quickCases = useMemo(() => {
    const list: { student: Student; reason: string; points: number }[] = [];
    const addedIds = new Set<string>();

    (violations || []).forEach((v) => {
      if (!v.handledBy || v.handledBy === 'Belum Ditangani' || !v.handlingProgress) {
        if (!addedIds.has(v.studentId)) {
          const s = students.find((st) => st.id === v.studentId);
          if (s) {
            list.push({
              student: s,
              reason: v.category,
              points: v.pointsAdded || 0,
            });
            addedIds.add(s.id);
          }
        }
      }
    });

    students.forEach((s) => {
      if (!addedIds.has(s.id) && (s.violationPoints || 0) >= 10) {
        list.push({
          student: s,
          reason: `${s.violationPoints} Poin Pelanggaran`,
          points: s.violationPoints,
        });
        addedIds.add(s.id);
      }
    });

    if (list.length === 0) {
      students.slice(0, 4).forEach((s) => {
        list.push({
          student: s,
          reason: s.violationPoints > 0 ? `${s.violationPoints} Poin Kasus` : 'Siswa Sekolah',
          points: s.violationPoints || 0,
        });
      });
    }

    return list.slice(0, 6);
  }, [violations, students]);

  // Filtered students for Step 2
  const filteredStudents = useMemo(() => {
    const q = studentSearchTerm.trim().toLowerCase();
    if (!q) return students.slice(0, 8);
    return students
      .filter((s) => {
        return (
          s.name.toLowerCase().includes(q) ||
          s.class.toLowerCase().includes(q) ||
          String(s.nisn || s.nis || '').toLowerCase().includes(q) ||
          String(s.nis || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 10);
  }, [students, studentSearchTerm]);

  // Filtered services for Step 1
  const filteredServices = useMemo(() => {
    let result = ALL_16_SERVICES;
    if (activeGroupFilter !== 'semua') {
      result = result.filter((s) => s.group === activeGroupFilter);
    }
    if (serviceSearchTerm.trim()) {
      const q = serviceSearchTerm.toLowerCase();
      result = result.filter(
        (s) =>
          s.label.toLowerCase().includes(q) ||
          s.desc.toLowerCase().includes(q) ||
          s.group.toLowerCase().includes(q)
      );
    }
    return result;
  }, [serviceSearchTerm, activeGroupFilter]);

  const handleSelectAllStudentsInClass = (className: string) => {
    const inClass = students.filter((s) => s.class === className);
    setSelectedStudents(inClass);
    // Init attendance map for Absen Kelas
    const map: Record<string, 'Hadir' | 'Sakit' | 'Izin' | 'Alpa'> = {};
    inClass.forEach((st) => {
      map[st.id] = 'Hadir';
    });
    setAbsenAttendanceMap(map);
    showToast(`✅ ${inClass.length} siswa kelas ${className} terpilih.`, 'info');
  };

  const handleToggleStudent = (student: Student) => {
    if (mode === 'Individu') {
      setSelectedStudents([student]);
      setStudentSearchTerm('');
    } else {
      const exists = selectedStudents.some((s) => s.id === student.id);
      if (exists) {
        setSelectedStudents((prev) => prev.filter((s) => s.id !== student.id));
      } else {
        setSelectedStudents((prev) => [...prev, student]);
      }
    }
  };

  // Student display name for Step 3
  const studentDisplayText = useMemo(() => {
    if (selectedStudents.length === 0) return 'Belum ada siswa';
    if (mode === 'Individu') {
      return `${selectedStudents[0].name} (${selectedStudents[0].class})`;
    }
    if (mode === 'Klasikal') {
      return `Kelas ${selectedClass || selectedStudents[0]?.class || 'Semua'} (${selectedStudents.length} Siswa)`;
    }
    return `${selectedStudents[0].name} + ${selectedStudents.length - 1} lainnya (${selectedStudents.length} Siswa)`;
  }, [selectedStudents, mode, selectedClass]);

  // Determine which specialized form is active in Step 3
  const serviceTypeLower = selectedService.type.toLowerCase();
  const serviceLabelLower = selectedService.label.toLowerCase();

  const isFormAbsen = serviceLabelLower.includes('absen') || serviceTypeLower.includes('absen');
  const isFormCatatKasus = serviceLabelLower.includes('catat kasus') || (serviceTypeLower.includes('kasus') && !serviceLabelLower.includes('konferensi') && !serviceTypeLower.includes('alih tangan'));
  const isFormKonselingIndividual = selectedService.type === 'Layanan Konseling Perorangan (Individual)';
  const isBimbinganKlasikalOnly = selectedService.type === 'Bimbingan Klasikal';
  const isFormBimbinganKlasikal = isBimbinganKlasikalOnly || selectedService.type === 'Layanan Informasi' || selectedService.type === 'Layanan Orientasi' || selectedService.type === 'Papan Bimbingan & Media BK';
  const isFormBimbinganKelompok = selectedService.type === 'Bimbingan Kelompok' || selectedService.type === 'Layanan Penguasaan Konten';
  const isFormKonselingKelompok = selectedService.type === 'Layanan Konseling Kelompok';
  const isFormMediasi = selectedService.type === 'Layanan Mediasi';
  const isHomeVisitOnly = selectedService.type === 'Kunjungan Rumah (Home Visit)' || serviceLabelLower.includes('home visit') || serviceTypeLower.includes('kunjungan rumah');
  const isFormHomeVisit = isHomeVisitOnly;
  const selectedTargetScope: ServiceTargetScope =
    selectedService.targetScope ||
    getTargetScopeForServiceType(
      selectedService.type,
      selectedService.defaultMode,
      selectedService.pilarId
    );
  const isTanpaSiswa = selectedTargetScope === 'tanpa_siswa';
  const isFormKonsultasi = selectedService.type === 'Layanan Konsultasi';
  const isFormKonferensiKasus = selectedService.type === 'Konferensi Kasus (Case Conference)';
  const isFormObservasiWawancaraReferal = selectedService.type === 'Observasi & Wawancara' || selectedService.type === 'Alih Tangan Kasus (Referral)';
  const isFormAlihTangan = isFormObservasiWawancaraReferal;

  const activeRevisedFormKind: StandardizedServiceFormKind | null =
    isFormKonselingIndividual
      ? 'individual'
      : isHomeVisitOnly
        ? 'home-visit'
        : isFormKonselingKelompok
          ? 'kelompok'
          : isFormMediasi
            ? 'mediasi'
            : isBimbinganKlasikalOnly
              ? 'klasikal'
              : isFormObservasiWawancaraReferal
                ? 'observasi-wawancara-referal'
                : null;

  const activeAssistantBidang: string = isTanpaSiswa
    ? 'Non-Bidang (Dukungan Sistem)'
    : isBimbinganKlasikalOnly
      ? klasikalBidang
      : selectedService.bidangDefault || mapJenisMasalahToBidang(stdBlokB.jenisMasalah);

  const sharedAssistantContext: BkAssistantContext = useMemo(
    () => ({
      komponen: selectedService.pilarId,
      bidang: activeAssistantBidang,
      teknik: stdBlokB.teknik,
      jenisMasalah: isTanpaSiswa
        ? dsNamaKegiatan.trim() || selectedService.label
        : stdBlokB.jenisMasalah,
      tujuanLayanan: stdBlokB.tujuanLayanan,
      sasaranScope: isTanpaSiswa
        ? 'Dukungan Sistem (tanpa siswa wajib)'
        : selectedTargetScope === 'kelas'
          ? `Kelas ${selectedClass || ''}`.trim()
          : 'Siswa',
      pihakTerkait: isTanpaSiswa ? dsPihakTerkait : undefined,
      layananKe: stdPertemuanKe,
      catatanLain: isTanpaSiswa
        ? [dsUraian, dsHasilOutput].filter(Boolean).join(' | ')
        : isHomeVisitOnly
          ? [homeVisitUseAi && homeVisitAiHasil ? homeVisitAiHasil : homeVisitRawHasil, homeVisitKesepakatanOrtu]
              .filter(Boolean)
              .join(' | ')
          : counselingRawStory || undefined,
    }),
    [
      selectedService.pilarId,
      selectedService.label,
      activeAssistantBidang,
      stdBlokB.teknik,
      stdBlokB.jenisMasalah,
      stdBlokB.tujuanLayanan,
      isTanpaSiswa,
      selectedTargetScope,
      selectedClass,
      dsNamaKegiatan,
      dsPihakTerkait,
      dsUraian,
      dsHasilOutput,
      stdPertemuanKe,
      isHomeVisitOnly,
      homeVisitUseAi,
      homeVisitAiHasil,
      homeVisitRawHasil,
      homeVisitKesepakatanOrtu,
      counselingRawStory,
    ]
  );

  const handleApplyBkReminderFix = (item: BkReminderItem) => {
    if (item.fixType === 'change_bidang' && item.fixValue) {
      const nextBidang = item.fixValue as BidangBimbinganType;
      if (isBimbinganKlasikalOnly) {
        setKlasikalBidang(nextBidang);
      } else {
        setSelectedService((prev) => ({ ...prev, bidangDefault: nextBidang }));
      }
      setBkFormReminders((prev) => prev.filter((r) => r.id !== item.id));
      showToast(`Bidang layanan disesuaikan ke ${nextBidang}.`, 'info');
      return;
    }

    if (item.fixType === 'mask_privacy') {
      const mask = (v: string) => maskStudentNamesAndNisn(v, students).maskedText;
      if (isTanpaSiswa) {
        setDsUraian((v) => mask(v));
        setDsHasilOutput((v) => mask(v));
        setDsTindakLanjut((v) => mask(v));
      }
      if (isHomeVisitOnly) {
        setHomeVisitRawHasil((v) => mask(v));
        setHomeVisitAiHasil((v) => mask(v));
        setHomeVisitKesepakatanOrtu((v) => mask(v));
      }
      if (counselingRawStory) setCounselingRawStory((v) => mask(v));
      setStdBlokD((prev) => ({
        ...prev,
        kesepakatan: mask(prev.kesepakatan || ''),
        tindakLanjutApa: mask(prev.tindakLanjutApa || ''),
      }));
      setBkFormReminders((prev) => prev.filter((r) => r.id !== item.id));
      showToast('Identitas siswa di narasi disamarkan menjadi Siswa A/B dan [NISN].', 'info');
    }
  };

  const indivBlokCPayload: ServiceIndividualDetails = useMemo(
    () => ({
      uraianMasalah:
        counselingUseAiStory && counselingAiPolishedStory
          ? counselingAiPolishedStory
          : counselingRawStory,
      prosesPendekatan: indivProsesPendekatan,
      responSiswa: indivResponSiswa || counselingDinamika,
      hasilKategori: counselingHasilKategori,
      jaminanKerahasiaan: counselingAgreedConfidentiality,
    }),
    [
      counselingUseAiStory,
      counselingAiPolishedStory,
      counselingRawStory,
      indivProsesPendekatan,
      indivResponSiswa,
      counselingDinamika,
      counselingHasilKategori,
      counselingAgreedConfidentiality,
    ]
  );

  const hvBlokCPayload: ServiceHomeVisitDetails = useMemo(
    () => ({
      yangDitemui: homeVisitYangDitemui,
      yangDitemuiLainnya:
        homeVisitYangDitemui === 'Lainnya' && homeVisitYangDitemuiLainnya.trim()
          ? homeVisitYangDitemuiLainnya.trim()
          : undefined,
      alamat: homeVisitAlamat,
      namaOrtu: homeVisitNamaOrtu,
      noHpOrtu: homeVisitNoHpOrtu,
      kondisiRumahSingkat: homeVisitKondisiRumah,
      hasilPembicaraan:
        homeVisitUseAi && homeVisitAiHasil ? homeVisitAiHasil : homeVisitRawHasil,
      kesepakatanOrtu: homeVisitKesepakatanOrtu,
      statusKunjungan: homeVisitStatus,
      fotoBuktiUrl: homeVisitFotoBukti || undefined,
    }),
    [
      homeVisitYangDitemui,
      homeVisitYangDitemuiLainnya,
      homeVisitAlamat,
      homeVisitNamaOrtu,
      homeVisitNoHpOrtu,
      homeVisitKondisiRumah,
      homeVisitUseAi,
      homeVisitAiHasil,
      homeVisitRawHasil,
      homeVisitKesepakatanOrtu,
      homeVisitStatus,
      homeVisitFotoBukti,
    ]
  );

  const currentContextualAiText = useMemo(() => {
    if (!activeRevisedFormKind) return '';
    if (stdAiCustomRec) return stdAiCustomRec;
    return buildLocalContextAwareRecommendation({
      formKind: activeRevisedFormKind,
      mode: 'recommendation',
      blokB: stdBlokB,
      blokC: {
        individual: indivBlokCPayload,
        homeVisit: hvBlokCPayload,
        kelompokParticipants,
        mediasi: mediasiData,
        klasikal: {
          kelas: selectedClass || availableClasses[0] || '-',
          jumlahHadir: klasikalHadir,
          totalSiswa: klasikalTotalSiswa,
          topikKlasikal: klasikalTopik,
          dinamikaKelas: klasikalDinamikaKelas,
          responSiswa: klasikalResponSiswa,
        },
        observasiWawancaraReferal: obsWawRefData,
      },
      blokD: {
        apa: stdBlokD.tindakLanjutApa,
        tanggal: stdBlokD.tindakLanjutTanggal,
        penanggungJawab: stdBlokD.penanggungJawab,
      },
      layananKeBerapa: stdPertemuanKe,
      sasaranLabel: studentDisplayText,
    });
  }, [
    activeRevisedFormKind,
    stdAiCustomRec,
    stdBlokB,
    indivBlokCPayload,
    hvBlokCPayload,
    kelompokParticipants,
    mediasiData,
    selectedClass,
    klasikalHadir,
    klasikalTotalSiswa,
    klasikalTopik,
    klasikalDinamikaKelas,
    klasikalResponSiswa,
    obsWawRefData,
    stdBlokD,
    stdPertemuanKe,
    studentDisplayText,
  ]);

  const handleRefreshContextualAi = async () => {
    if (!activeRevisedFormKind) return;
    setIsGeneratingStdAi(true);
    try {
      const res = await requestContextualServiceFormAi({
        formKind: activeRevisedFormKind,
        mode: 'recommendation',
        blokB: stdBlokB,
        blokC: {
          individual: indivBlokCPayload,
          homeVisit: hvBlokCPayload,
          kelompokParticipants,
          mediasi: mediasiData,
          klasikal: {
            kelas: selectedClass || availableClasses[0] || '-',
            jumlahHadir: klasikalHadir,
            totalSiswa: klasikalTotalSiswa,
            topikKlasikal: klasikalTopik,
            dinamikaKelas: klasikalDinamikaKelas,
            responSiswa: klasikalResponSiswa,
          },
          observasiWawancaraReferal: obsWawRefData,
        },
        blokD: {
          apa: stdBlokD.tindakLanjutApa,
          tanggal: stdBlokD.tindakLanjutTanggal,
          penanggungJawab: stdBlokD.penanggungJawab,
        },
        layananKeBerapa: stdPertemuanKe,
        sasaranLabel: studentDisplayText,
      });
      setStdAiCustomRec(res.text);
      showToast('✨ Rekomendasi AI kontekstual diperbarui!', 'success');
    } finally {
      setIsGeneratingStdAi(false);
    }
  };

  const handlePolishBlokCText = (
    _formKind: StandardizedServiceFormKind,
    draft: string,
    onApply: (text: string) => void
  ) => {
    const cleaned = rapikanCatatanLokal(draft);
    if (!cleaned) {
      showToast('Tulis catatan singkat terlebih dahulu sebelum dirapikan.', 'warning');
      return;
    }
    setIsPolishingBlokC(true);
    try {
      onApply(cleaned);
      showToast('Catatan dirapikan tanpa menambah fakta baru.', 'success');
    } finally {
      setIsPolishingBlokC(false);
    }
  };

  // Helper build complete official BK Counseling Record for Konseling Individual (Blok A-D Terstandar)
  const buildKonselingIndividualRecord = (): CounselingService => {
    const finalStory = counselingUseAiStory && counselingAiPolishedStory
      ? counselingAiPolishedStory
      : (counselingRawStory || `Siswa berkonsultasi mengenai ${stdBlokB.jenisMasalah}.`);

    const indDetails: ServiceIndividualDetails = {
      uraianMasalah: finalStory,
      prosesPendekatan: indivProsesPendekatan,
      responSiswa: indivResponSiswa || counselingDinamika || 'Siswa kooperatif mengikuti sesi.',
      hasilKategori: counselingHasilKategori,
      jaminanKerahasiaan: counselingAgreedConfidentiality,
    };

    const descParts = [
      `[IDENTITAS] Layanan Ke-${stdPertemuanKe} (${stdSifatLayanan}) di ${stdTempat || counselingTempat} • ${formatTanggalIndonesia(date)}. Konselor: ${activeCounselorInfo.name}.`,
      `[BLOK B - KONTEKS] Masalah: ${stdBlokB.jenisMasalah}${stdBlokB.alasanMasalahLainnya ? ` (${stdBlokB.alasanMasalahLainnya})` : ''} | Tujuan: ${stdBlokB.tujuanLayanan} | Teknik: ${stdBlokB.teknik}.`,
      `[BLOK C - PROSES & HASIL] Uraian: ${finalStory} | Pendekatan: ${indDetails.prosesPendekatan} | Respon: ${indDetails.responSiswa}`,
    ].filter(Boolean).join('\n\n');

    const outputParts = [
      `[HASIL KONSELING] Kategori: ${counselingHasilKategori}.`,
      stdBlokD.kesepakatan ? `Kesepakatan: ${stdBlokD.kesepakatan}` : '',
    ].filter(Boolean).join(' ');

    const followUpParts = [
      stdBlokD.tindakLanjutApa || 'Review komitmen konseling individual',
      stdBlokD.tindakLanjutTanggal ? `(${formatTanggalIndonesia(stdBlokD.tindakLanjutTanggal)} - PJ: ${stdBlokD.penanggungJawab})` : '',
    ].filter(Boolean).join(' ');

    const startH = time.split(':')[0] || '08';
    const startM = time.split(':')[1] || '00';
    const endH = String((parseInt(startH, 10) + 1) % 24).padStart(2, '0');
    const endTimeStr = `${endH}:${startM}`;

    const primaryNisn = String(selectedStudents[0]?.nisn || selectedStudents[0]?.nis || '').trim();
    const cleanPrimaryNisn = primaryNisn === '-' ? '' : primaryNisn;
    const activeNpsn = String((activeCounselorInfo as any)?.schoolNpsn || (activeCounselorInfo.schoolId === 'sch_20320262' ? '20320262' : '') || '').trim();

    return {
      id: `srv-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      serviceType: selectedService.type,
      bkComponent: mapJenisMasalahToBidang(stdBlokB.jenisMasalah) as BKComponentType,
      bidangBimbingan: selectedService.bidangDefault,
      students: selectedStudents.map((s) => {
        const stNisn = String(s.nisn || s.nis || '').trim();
        const cleanSt = stNisn === '-' ? '' : stNisn;
        return {
          id: s.id,
          name: s.name,
          class: s.class,
          nisn: cleanSt,
          nis: String(s.nis && s.nis !== '-' ? s.nis : cleanSt || '-').trim(),
        };
      }),
      ...(cleanPrimaryNisn ? { nisn: cleanPrimaryNisn, nis: cleanPrimaryNisn } : {}),
      problem: `Konseling Individual: ${stdBlokB.jenisMasalah}${stdBlokB.alasanMasalahLainnya ? ` (${stdBlokB.alasanMasalahLainnya})` : ''}`,
      description: descParts,
      output: outputParts || `Siswa telah menyelesaikan konseling individual dengan capaian ${counselingHasilKategori}.`,
      followUp: followUpParts || 'Pantau 14 hari',
      status: (counselingStatusAkhir === 'Dirujuk' ? 'Selesai' : counselingStatusAkhir) as any,
      date,
      startTime: time,
      endTime: endTimeStr,
      attachments: [],
      targetType: mode,
      counselorId: activeCounselorInfo.id,
      counselorName: activeCounselorInfo.name,
      schoolId: activeCounselorInfo.schoolId,
      ...(activeNpsn ? { npsn: activeNpsn, schoolNpsn: activeNpsn } : {}),
      specificDetails: {
        akarMasalah: `${stdBlokB.jenisMasalah}${stdBlokB.alasanMasalahLainnya ? ` (${stdBlokB.alasanMasalahLainnya})` : ''}`,
        pendekatanKonseling: indDetails.prosesPendekatan,
        komitmenKonseli: stdBlokD.kesepakatan || counselingKomitmenSiswa,
        evaluasiProses: indDetails.responSiswa,
        evaluasiHasil: outputParts,
        rencanaAksiSiswa: stdBlokD.kesepakatan,
        blokA: {
          tanggal: date,
          jam: time,
          tempat: stdTempat || counselingTempat,
          pertemuanKe: stdPertemuanKe,
          sifatLayanan: stdSifatLayanan,
        },
        blokB: stdBlokB,
        blokC: {
          individual: indDetails,
        },
        individual: indDetails,
        tindakLanjutPlan: stdBlokD,
        aiContextualRecommendation: currentContextualAiText,
      },
      linkedViolationId: presetServiceData?.linkedViolationId,
      linkedTicketId: presetServiceData?.linkedTicketId,
    };
  };

  const handleDownloadKonselingIndividualPdf = () => {
    if (selectedStudents.length === 0) {
      showToast('⚠️ Silakan pilih minimal 1 siswa di Langkah 2.', 'warning');
      setCurrentStep(2);
      return;
    }
    const record = buildKonselingIndividualRecord();
    onSaveService(record);
    setSavedSuccessService(record);
    generateServicePDF(record);
    showToast('📄 Laporan PDF resmi konseling individual berhasil diunduh dan dibukukan!', 'success');
  };

  // Helper build complete official BK Klasikal & RPL Record (Blok A-D Terstandar)
  const buildKlasikalRecord = (): CounselingService => {
    const startH = time.split(':')[0] || '08';
    const startM = time.split(':')[1] || '00';
    const endH = String((parseInt(startH, 10) + 1) % 24).padStart(2, '0');
    const endTimeStr = `${endH}:${startM}`;
    const totalSiswaVal = Math.max(klasikalTotalSiswa, klasikalHadir);

    const klasikalDetails: ServiceKlasikalDetails = {
      kelas: selectedClass || availableClasses[0] || '-',
      jumlahHadir: klasikalHadir,
      totalSiswa: totalSiswaVal,
      topikKlasikal: klasikalTopik,
      dinamikaKelas: klasikalDinamikaKelas,
      responSiswa: klasikalResponSiswa,
    };

    const descParts = [
      `[LAYANAN KLASIKAL - DINAMIKA KELAS] Kelas: ${klasikalDetails.kelas} | Hadir: ${klasikalHadir}/${totalSiswaVal} siswa | Tempat: ${stdTempat || klasikalTempat} (${formatTanggalIndonesia(date)}).`,
      `[BLOK B - KONTEKS] Masalah: ${stdBlokB.jenisMasalah}${stdBlokB.alasanMasalahLainnya ? ` (${stdBlokB.alasanMasalahLainnya})` : ''} | Tujuan: ${stdBlokB.tujuanLayanan} | Teknik: ${stdBlokB.teknik}.`,
      `[BLOK C - DINAMIKA KELAS] Topik Klasikal: ${klasikalTopik} | Dinamika Kelas: ${klasikalDinamikaKelas} | Contoh Respon Siswa: ${klasikalResponSiswa || '-'}`,
      klasikalTujuan ? `[TUJUAN RPL]\n${klasikalTujuan}` : '',
      klasikalMateriUraian ? `[MATERI]\n${klasikalMateriUraian}` : '',
    ].filter(Boolean).join('\n\n');

    const outputParts = [
      stdBlokD.kesepakatan ? `Kesepakatan Kelas: ${stdBlokD.kesepakatan}.` : '',
      `Dinamika kelas teramati ${klasikalDinamikaKelas} (${klasikalHadir}/${totalSiswaVal} hadir).`,
      klasikalResponSiswa ? `Respon siswa: ${klasikalResponSiswa}.` : '',
    ].filter(Boolean).join(' ');

    const followUpParts = [
      stdBlokD.tindakLanjutApa ? `Tindak Lanjut: ${stdBlokD.tindakLanjutApa}` : klasikalRencanaBerikutnya,
      stdBlokD.tindakLanjutTanggal ? `Jadwal: ${formatTanggalIndonesia(stdBlokD.tindakLanjutTanggal)}` : '',
      stdBlokD.penanggungJawab ? `PJ: ${stdBlokD.penanggungJawab}` : '',
    ].filter(Boolean).join(' | ');

    const primaryNisn = String(selectedStudents[0]?.nisn || selectedStudents[0]?.nis || '').trim();
    const cleanPrimaryNisn = primaryNisn === '-' ? '' : primaryNisn;
    const activeNpsn = String((activeCounselorInfo as any)?.schoolNpsn || (activeCounselorInfo.schoolId === 'sch_20320262' ? '20320262' : '') || '').trim();

    return {
      id: `srv-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      serviceType: 'Bimbingan Klasikal',
      bkComponent: mapJenisMasalahToBidang(stdBlokB.jenisMasalah) as BKComponentType,
      bidangBimbingan: klasikalBidang,
      students: selectedStudents.map((s) => {
        const stNisn = String(s.nisn || s.nis || '').trim();
        const cleanSt = stNisn === '-' ? '' : stNisn;
        return {
          id: s.id,
          name: s.name,
          class: s.class,
          nisn: cleanSt,
          nis: String(s.nis && s.nis !== '-' ? s.nis : cleanSt || '-').trim(),
        };
      }),
      ...(cleanPrimaryNisn ? { nisn: cleanPrimaryNisn, nis: cleanPrimaryNisn } : {}),
      problem: `Bimbingan Klasikal (${klasikalDetails.kelas}): ${klasikalTopik}`,
      description: descParts,
      output: outputParts,
      followUp: followUpParts || 'Evaluasi dinamika kelas',
      status: status,
      date,
      startTime: time,
      endTime: endTimeStr,
      attachments: [],
      targetType: 'Klasikal',
      counselorId: activeCounselorInfo.id,
      counselorName: activeCounselorInfo.name,
      schoolId: activeCounselorInfo.schoolId,
      ...(activeNpsn ? { npsn: activeNpsn, schoolNpsn: activeNpsn } : {}),
      specificDetails: {
        bidangBimbingan: klasikalBidang,
        aspekSkkpd: klasikalTopik,
        metodeLayanan: klasikalMetode.join(', '),
        mediaLayanan: klasikalMedia.join(', '),
        evaluasiProses: `Dinamika ${klasikalDinamikaKelas}: ${klasikalResponSiswa || klasikalLaiseg}`,
        evaluasiHasil: outputParts,
        rencanaAksiSiswa: stdBlokD.kesepakatan || klasikalTujuan,
        blokA: {
          tanggal: date,
          jam: time,
          tempat: stdTempat || klasikalTempat,
          pertemuanKe: stdPertemuanKe,
          sifatLayanan: stdSifatLayanan,
        },
        blokB: stdBlokB,
        blokC: {
          klasikal: klasikalDetails,
        },
        klasikal: klasikalDetails,
        tindakLanjutPlan: stdBlokD,
        aiContextualRecommendation: currentContextualAiText,
      },
      linkedViolationId: presetServiceData?.linkedViolationId,
      linkedTicketId: presetServiceData?.linkedTicketId,
    };
  };

  const handleDownloadKlasikalPdf = () => {
    if (selectedStudents.length === 0) {
      showToast('⚠️ Silakan pilih kelas terlebih dahulu di Langkah 2.', 'warning');
      setCurrentStep(2);
      return;
    }
    const record = buildKlasikalRecord();
    onSaveService(record);
    setSavedSuccessService(record);
    generateServicePDF(record);
    showToast('📄 Laporan PDF RPL Bimbingan Klasikal berhasil diunduh dan dibukukan!', 'success');
  };

  // Builder for Home Visit Record (Blok A-D Terstandar)
  const buildHomeVisitRecord = () => {
    const st = selectedStudents[0] || {
      id: 'unknown',
      name: 'Siswa',
      class: availableClasses[0] || '-',
      nisn: '',
      nis: '-'
    };
    const stNisn = String((st as any).nisn || st.nis || '').trim();
    const cleanStNisn = stNisn === '-' ? '' : stNisn;
    const activeNpsn = String((activeCounselorInfo as any)?.schoolNpsn || (activeCounselorInfo.schoolId === 'sch_20320262' ? '20320262' : '') || '').trim();
    const effectivePerson = homeVisitYangDitemui === 'Lainnya' && homeVisitYangDitemuiLainnya.trim()
      ? homeVisitYangDitemuiLainnya.trim()
      : homeVisitYangDitemui;
    const effectiveResult = homeVisitUseAi && homeVisitAiHasil
      ? homeVisitAiHasil
      : (homeVisitRawHasil || `Kunjungan rumah terlaksana dengan status ${homeVisitStatus}. Ditemui ${effectivePerson}.`);
    const effectiveKesepakatanOrtu = homeVisitKesepakatanOrtu || stdBlokD.kesepakatan || '-';
    const hvDetails: ServiceHomeVisitDetails = {
      yangDitemui: homeVisitYangDitemui,
      yangDitemuiLainnya:
        homeVisitYangDitemui === 'Lainnya' && homeVisitYangDitemuiLainnya.trim()
          ? homeVisitYangDitemuiLainnya.trim()
          : undefined,
      alamat: homeVisitAlamat || `Kediaman siswa ${st.name}`,
      namaOrtu: homeVisitNamaOrtu,
      noHpOrtu: homeVisitNoHpOrtu,
      kondisiRumahSingkat: homeVisitKondisiRumah,
      hasilPembicaraan: effectiveResult,
      kesepakatanOrtu: effectiveKesepakatanOrtu,
      statusKunjungan: homeVisitStatus,
      fotoBuktiUrl: homeVisitFotoBukti || undefined,
    };

    const repNum = `HV-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`;

    const hvRecord: HomeVisitRecord = {
      id: `hv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      reportNumber: repNum,
      date: date,
      studentId: st.id,
      studentName: st.name,
      studentClass: st.class,
      nisn: cleanStNisn,
      studentNisn: cleanStNisn,
      studentNis: String(st.nis && st.nis !== '-' ? st.nis : cleanStNisn || '-'),
      parentNameMet: homeVisitNamaOrtu || effectivePerson,
      address: hvDetails.alamat,
      bidangBimbingan: 'Sosial',
      purpose: `${stdBlokB.jenisMasalah} — ${stdBlokB.tujuanLayanan}`,
      result: effectiveResult,
      agreement: effectiveKesepakatanOrtu,
      photoUrl: homeVisitFotoBukti || undefined,
      photoName: homeVisitFotoName || undefined,
      counselorName: activeCounselorInfo.name,
      counselorId: activeCounselorInfo.id,
      schoolId: activeCounselorInfo.schoolId,
      createdAt: new Date().toISOString()
    };

    const followUpLine = `${stdBlokD.tindakLanjutApa || 'Koordinasi perkembangan dengan orang tua & wali kelas'} (${formatTanggalIndonesia(stdBlokD.tindakLanjutTanggal)} - PJ: ${stdBlokD.penanggungJawab})`;

    const serviceRecord: CounselingService = {
      id: `srv-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      serviceType: 'Kunjungan Rumah (Home Visit)',
      bkComponent: mapJenisMasalahToBidang(stdBlokB.jenisMasalah) as BKComponentType,
      bidangBimbingan: 'Sosial',
      students: [{
        id: st.id,
        name: st.name,
        class: st.class,
        nisn: cleanStNisn,
        nis: String(st.nis && st.nis !== '-' ? st.nis : cleanStNisn || '-').trim()
      }],
      ...(cleanStNisn ? { nisn: cleanStNisn, nis: cleanStNisn } : {}),
      problem: `Home Visit: ${st.name} (${st.class}) - ${stdBlokB.jenisMasalah}`,
      description: `[IDENTITAS] Layanan Ke-${stdPertemuanKe} (${stdSifatLayanan}) di ${hvDetails.alamat} (${formatTanggalIndonesia(date)}).\n[BLOK B] Masalah: ${stdBlokB.jenisMasalah}${stdBlokB.alasanMasalahLainnya ? ` (${stdBlokB.alasanMasalahLainnya})` : ''} | Tujuan: ${stdBlokB.tujuanLayanan}.\n[BLOK C - HOME VISIT] Ditemui: ${effectivePerson} (${homeVisitNamaOrtu || '-'}, HP: ${homeVisitNoHpOrtu || '-'})\nKondisi Rumah: ${homeVisitKondisiRumah || '-'}\nHasil Pembicaraan: ${effectiveResult}`,
      output: `Status Kunjungan: ${homeVisitStatus}. Kesepakatan Orang Tua: ${effectiveKesepakatanOrtu}`,
      followUp: followUpLine,
      status: 'Selesai',
      date: date,
      startTime: time,
      endTime: time,
      attachments: homeVisitFotoName ? [{ name: homeVisitFotoName, size: 'Foto Bukti' }] : [],
      targetType: 'Individu',
      counselorId: activeCounselorInfo.id,
      counselorName: activeCounselorInfo.name,
      schoolId: activeCounselorInfo.schoolId,
      ...(activeNpsn ? { npsn: activeNpsn, schoolNpsn: activeNpsn } : {}),
      specificDetails: {
        bidangBimbingan: 'Sosial',
        aspekSkkpd: stdBlokB.jenisMasalah,
        evaluasiProses: homeVisitKondisiRumah,
        evaluasiHasil: effectiveResult,
        rencanaAksiSiswa: effectiveKesepakatanOrtu,
        blokA: {
          tanggal: date,
          jam: time,
          tempat: stdTempat || hvDetails.alamat,
          pertemuanKe: stdPertemuanKe,
          sifatLayanan: stdSifatLayanan,
        },
        blokB: {
          ...stdBlokB,
          teknik: 'Home Visit',
        },
        blokC: {
          homeVisit: hvDetails,
        },
        homeVisit: hvDetails,
        tindakLanjutPlan: stdBlokD,
        aiContextualRecommendation: currentContextualAiText,
      },
      linkedViolationId: presetServiceData?.linkedViolationId,
      linkedTicketId: presetServiceData?.linkedTicketId
    };

    return { serviceRecord, hvRecord };
  };

  const handleDownloadHomeVisitPdf = () => {
    if (selectedStudents.length === 0) {
      showToast('⚠️ Silakan pilih 1 siswa terlebih dahulu di Langkah 2.', 'warning');
      setCurrentStep(2);
      return;
    }
    const { serviceRecord, hvRecord } = buildHomeVisitRecord();
    onSaveService(serviceRecord);
    setSavedSuccessService(serviceRecord);
    const activeSid = getActiveSchoolId();
    const prevVisits = getCloudCollectionData<HomeVisitRecord>('bk_home_visits', activeSid);
    const nextVisits = [hvRecord, ...prevVisits.filter((v) => v.id !== hvRecord.id)];
    setCloudCollectionData('bk_home_visits', nextVisits, activeSid);
    void saveToFirestore('bk_home_visits', hvRecord, activeSid);
    broadcastRealtimeChange({ type: 'sync', key: 'bk_home_visits', data: nextVisits, schoolId: activeSid });
    try {
      downloadHomeVisitPDF(hvRecord);
    } catch (err) {
      generateServicePDF(serviceRecord);
    }
    showToast('📄 Berkas PDF Laporan Home Visit berhasil diunduh dan dibukukan!', 'success');
  };

  // Builder 1: Konseling Kelompok (Blok A-D Terstandar)
  const buildKonselingKelompokRecord = (): CounselingService => {
    const startH = time.split(':')[0] || '08';
    const startM = time.split(':')[1] || '00';
    const endH = String((parseInt(startH, 10) + 1) % 24).padStart(2, '0');
    const prosesSummary = konsKelUseAi && konsKelAiSummary ? konsKelAiSummary : konsKelRawSummary;
    const participantSummary = kelompokParticipants
      .map((p) => `- ${p.nama} (${p.kelas || '-'}) | Peran: ${p.peran} | Keterbukaan: ${p.keterbukaan}/5 | Kesepakatan: ${p.kesepakatanSiswa || '-'}`)
      .join('\n');

    const primaryNisn = String(selectedStudents[0]?.nisn || selectedStudents[0]?.nis || '').trim();
    const cleanPrimaryNisn = primaryNisn === '-' ? '' : primaryNisn;
    const activeNpsn = String((activeCounselorInfo as any)?.schoolNpsn || (activeCounselorInfo.schoolId === 'sch_20320262' ? '20320262' : '') || '').trim();

    return {
      id: `srv-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      serviceType: 'Layanan Konseling Kelompok',
      bkComponent: mapJenisMasalahToBidang(stdBlokB.jenisMasalah) as BKComponentType,
      bidangBimbingan: 'Sosial',
      students: selectedStudents.map((s) => {
        const stNisn = String(s.nisn || s.nis || '').trim();
        const cleanSt = stNisn === '-' ? '' : stNisn;
        return {
          id: s.id,
          name: s.name,
          class: s.class,
          nisn: cleanSt,
          nis: String(s.nis && s.nis !== '-' ? s.nis : cleanSt || '-').trim(),
        };
      }),
      ...(cleanPrimaryNisn ? { nisn: cleanPrimaryNisn, nis: cleanPrimaryNisn } : {}),
      problem: `Konseling Kelompok: ${stdBlokB.jenisMasalah}${stdBlokB.alasanMasalahLainnya ? ` (${stdBlokB.alasanMasalahLainnya})` : ''}`,
      description: `[BLOK B - KONTEKS] Masalah: ${stdBlokB.jenisMasalah} | Tujuan: ${stdBlokB.tujuanLayanan} | Teknik: ${stdBlokB.teknik}\n\n[BLOK C - PESERTA KELOMPOK]\n${participantSummary || '-'}\n\n[PROSES KELOMPOK]\n${prosesSummary || '-'}`,
      output: kelompokKomitmenBersama || stdBlokD.kesepakatan || 'Peserta kelompok menyepakati komitmen perubahan bersama.',
      followUp: `${stdBlokD.tindakLanjutApa || 'Review komitmen kelompok'} (${formatTanggalIndonesia(stdBlokD.tindakLanjutTanggal)} - PJ: ${stdBlokD.penanggungJawab})`,
      status,
      date,
      startTime: time,
      endTime: `${endH}:${startM}`,
      attachments: [],
      targetType: 'Kelompok',
      counselorId: activeCounselorInfo.id,
      counselorName: activeCounselorInfo.name,
      schoolId: activeCounselorInfo.schoolId,
      ...(activeNpsn ? { npsn: activeNpsn, schoolNpsn: activeNpsn } : {}),
      specificDetails: {
        bidangBimbingan: 'Sosial',
        aspekSkkpd: stdBlokB.jenisMasalah,
        evaluasiProses: prosesSummary,
        evaluasiHasil: kelompokKomitmenBersama || stdBlokD.kesepakatan,
        rencanaAksiSiswa: stdBlokD.kesepakatan,
        blokA: {
          tanggal: date,
          jam: time,
          tempat: stdTempat,
          pertemuanKe: stdPertemuanKe,
          sifatLayanan: stdSifatLayanan,
        },
        blokB: stdBlokB,
        blokC: {
          kelompokParticipants,
          kelompokRingkasanProses: prosesSummary,
          kelompokKomitmenBersama,
        },
        kelompokParticipants,
        tindakLanjutPlan: stdBlokD,
        aiContextualRecommendation: currentContextualAiText,
      },
      linkedViolationId: presetServiceData?.linkedViolationId,
      linkedTicketId: presetServiceData?.linkedTicketId,
    };
  };

  // Builder 2: Mediasi (Blok A-D Terstandar)
  const buildMediasiRecord = (): CounselingService => {
    const startH = time.split(':')[0] || '08';
    const startM = time.split(':')[1] || '00';
    const endH = String((parseInt(startH, 10) + 1) % 24).padStart(2, '0');
    const kesepakatanText =
      mediasiData.statusMediasi === 'Sepakat'
        ? mediasiData.kesepakatanBersama
        : `Tidak Sepakat (${mediasiData.alasanTidakSepakat}). Rencana Berikutnya: ${mediasiData.rencanaBerikutnya}`;

    const primaryNisn = String(selectedStudents[0]?.nisn || selectedStudents[0]?.nis || '').trim();
    const cleanPrimaryNisn = primaryNisn === '-' ? '' : primaryNisn;
    const activeNpsn = String((activeCounselorInfo as any)?.schoolNpsn || (activeCounselorInfo.schoolId === 'sch_20320262' ? '20320262' : '') || '').trim();

    return {
      id: `srv-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      serviceType: 'Layanan Mediasi',
      bkComponent: 'Layanan Responsif',
      bidangBimbingan: 'Sosial',
      students: selectedStudents.map((s) => {
        const stNisn = String(s.nisn || s.nis || '').trim();
        const cleanSt = stNisn === '-' ? '' : stNisn;
        return {
          id: s.id,
          name: s.name,
          class: s.class,
          nisn: cleanSt,
          nis: String(s.nis && s.nis !== '-' ? s.nis : cleanSt || '-').trim(),
        };
      }),
      ...(cleanPrimaryNisn ? { nisn: cleanPrimaryNisn, nis: cleanPrimaryNisn } : {}),
      problem: `Mediasi: ${mediasiData.pihak1Nama || 'Pihak 1'} vs ${mediasiData.pihak2Nama || 'Pihak 2'} (${stdBlokB.jenisMasalah})`,
      description: `[BLOK B] Masalah: ${stdBlokB.jenisMasalah} | Tujuan: ${stdBlokB.tujuanLayanan}\n\n[BLOK C - MEDIASI]\nPihak 1 (${mediasiData.pihak1Nama}): ${mediasiData.versiPihak1 || '-'}\nPihak 2 (${mediasiData.pihak2Nama}): ${mediasiData.versiPihak2 || '-'}\nTitik Konflik Utama: ${mediasiData.titikKonflikUtama}\nStatus: ${mediasiData.statusMediasi}`,
      output: kesepakatanText,
      followUp: `${stdBlokD.tindakLanjutApa || (mediasiData.statusMediasi === 'Tidak Sepakat' ? mediasiData.rencanaBerikutnya : 'Cek kepatuhan kesepakatan dua pihak')} (${formatTanggalIndonesia(stdBlokD.tindakLanjutTanggal)} - PJ: ${stdBlokD.penanggungJawab})`,
      status,
      date,
      startTime: time,
      endTime: `${endH}:${startM}`,
      attachments: [],
      targetType: 'Kelompok',
      counselorId: activeCounselorInfo.id,
      counselorName: activeCounselorInfo.name,
      schoolId: activeCounselorInfo.schoolId,
      ...(activeNpsn ? { npsn: activeNpsn, schoolNpsn: activeNpsn } : {}),
      specificDetails: {
        bidangBimbingan: 'Sosial',
        aspekSkkpd: mediasiData.titikKonflikUtama,
        evaluasiProses: `Versi P1: ${mediasiData.versiPihak1} | Versi P2: ${mediasiData.versiPihak2}`,
        evaluasiHasil: kesepakatanText,
        rencanaAksiSiswa: stdBlokD.kesepakatan || mediasiData.kesepakatanBersama || mediasiData.rencanaBerikutnya,
        blokA: {
          tanggal: date,
          jam: time,
          tempat: stdTempat,
          pertemuanKe: stdPertemuanKe,
          sifatLayanan: stdSifatLayanan,
        },
        blokB: stdBlokB,
        blokC: {
          mediasi: mediasiData,
        },
        mediasi: mediasiData,
        tindakLanjutPlan: stdBlokD,
        aiContextualRecommendation: currentContextualAiText,
      },
      linkedViolationId: presetServiceData?.linkedViolationId,
      linkedTicketId: presetServiceData?.linkedTicketId,
    };
  };

  // Builder 3: Observasi / Wawancara + Referal (Blok A-D Terstandar)
  const buildObservasiWawancaraReferalRecord = (): CounselingService => {
    const startH = time.split(':')[0] || '08';
    const startM = time.split(':')[1] || '00';
    const endH = String((parseInt(startH, 10) + 1) % 24).padStart(2, '0');
    const isRef = obsWawRefData.subJenis === 'Referal';
    const isWaw = obsWawRefData.subJenis === 'Wawancara';
    const finalServiceType: BKServiceType = isRef ? 'Alih Tangan Kasus (Referral)' : 'Observasi & Wawancara';
    const detailText = isRef
      ? `Dirujuk Ke: ${obsWawRefData.dirujukKe} | Status: ${obsWawRefData.statusRujukan} | Alasan: ${obsWawRefData.alasanDirujuk}`
      : isWaw
        ? `Narasumber: ${obsWawRefData.diwawancarai} | Pertanyaan Kunci: ${obsWawRefData.pertanyaanKunci || '-'} | Ringkasan Jawaban: ${obsWawRefData.ringkasanJawaban}`
        : `Yang Diamati: ${obsWawRefData.yangDiamati || '-'} | Tempat: ${obsWawRefData.tempat || '-'} | Durasi: ${obsWawRefData.durasi || '-'} | Hasil Pengamatan: ${obsWawRefData.hasilPengamatan}`;

    const primaryNisn = String(selectedStudents[0]?.nisn || selectedStudents[0]?.nis || '').trim();
    const cleanPrimaryNisn = primaryNisn === '-' ? '' : primaryNisn;
    const activeNpsn = String((activeCounselorInfo as any)?.schoolNpsn || (activeCounselorInfo.schoolId === 'sch_20320262' ? '20320262' : '') || '').trim();

    return {
      id: `srv-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      serviceType: finalServiceType,
      bkComponent: 'Layanan Responsif',
      bidangBimbingan: 'Pribadi',
      students: selectedStudents.map((s) => {
        const stNisn = String(s.nisn || s.nis || '').trim();
        const cleanSt = stNisn === '-' ? '' : stNisn;
        return {
          id: s.id,
          name: s.name,
          class: s.class,
          nisn: cleanSt,
          nis: String(s.nis && s.nis !== '-' ? s.nis : cleanSt || '-').trim(),
        };
      }),
      ...(cleanPrimaryNisn ? { nisn: cleanPrimaryNisn, nis: cleanPrimaryNisn } : {}),
      problem: isRef
        ? `Referal ke ${obsWawRefData.dirujukKe}: ${stdBlokB.jenisMasalah}`
        : `${obsWawRefData.subJenis}: ${stdBlokB.jenisMasalah} (${selectedStudents[0]?.name || 'Siswa'})`,
      description: `[BLOK B] Masalah: ${stdBlokB.jenisMasalah}${stdBlokB.alasanMasalahLainnya ? ` (${stdBlokB.alasanMasalahLainnya})` : ''} | Tujuan: ${stdBlokB.tujuanLayanan} | Teknik: ${obsWawRefData.subJenis}\n\n[BLOK C - ${obsWawRefData.subJenis.toUpperCase()}]\n${detailText}`,
      output: stdBlokD.kesepakatan || (isRef ? `Rujukan profesional ke ${obsWawRefData.dirujukKe} (${obsWawRefData.statusRujukan}).` : detailText),
      followUp: `${stdBlokD.tindakLanjutApa || (isRef ? 'Koordinasi hasil rujukan' : 'Tinjau kebutuhan konseling lanjutan')} (${formatTanggalIndonesia(stdBlokD.tindakLanjutTanggal)} - PJ: ${stdBlokD.penanggungJawab})`,
      status,
      date,
      startTime: time,
      endTime: `${endH}:${startM}`,
      attachments: [],
      targetType: mode,
      counselorId: activeCounselorInfo.id,
      counselorName: activeCounselorInfo.name,
      schoolId: activeCounselorInfo.schoolId,
      ...(activeNpsn ? { npsn: activeNpsn, schoolNpsn: activeNpsn } : {}),
      specificDetails: {
        bidangBimbingan: 'Pribadi',
        aspekSkkpd: stdBlokB.jenisMasalah,
        evaluasiProses: detailText,
        evaluasiHasil: stdBlokD.kesepakatan || detailText,
        rencanaAksiSiswa: stdBlokD.tindakLanjutApa,
        blokA: {
          tanggal: date,
          jam: time,
          tempat: stdTempat,
          pertemuanKe: stdPertemuanKe,
          sifatLayanan: stdSifatLayanan,
        },
        blokB: {
          ...stdBlokB,
          teknik: obsWawRefData.subJenis,
        },
        blokC: {
          observasiWawancaraReferal: obsWawRefData,
        },
        observasiWawancaraReferal: obsWawRefData,
        tindakLanjutPlan: stdBlokD,
        aiContextualRecommendation: currentContextualAiText,
      },
      linkedViolationId: presetServiceData?.linkedViolationId,
      linkedTicketId: presetServiceData?.linkedTicketId,
    };
  };

  // Handler for Final Save
  const handleFinalSubmit = (bypassArg?: boolean | React.MouseEvent) => {
    const skipReminders = bypassArg === true;
    // Validasi mengikuti tipe sasaran:
    // - Tanpa Siswa (Dukungan Sistem): boleh disimpan tanpa siswa & tanpa kelas
    // - Siswa / Kelas: tetap wajib memilih siswa / kelas seperti sebelumnya
    if (!isTanpaSiswa && selectedStudents.length === 0 && !isFormMediasi) {
      showToast(
        selectedTargetScope === 'kelas'
          ? '⚠️ Silakan pilih kelas terlebih dahulu di Langkah 2.'
          : '⚠️ Silakan pilih minimal 1 siswa terlebih dahulu di Langkah 2.',
        'warning'
      );
      setCurrentStep(2);
      return;
    }

    if (!skipReminders && !bkRemindersBypassed) {
      const effectivePelaksanaan = isTanpaSiswa
        ? dsUraian
        : isHomeVisitOnly
          ? homeVisitUseAi && homeVisitAiHasil
            ? homeVisitAiHasil
            : homeVisitRawHasil
          : counselingRawStory;
      const effectiveHasil = isTanpaSiswa ? dsHasilOutput : '';
      const effectiveKesepakatan = isHomeVisitOnly
        ? [homeVisitKesepakatanOrtu, stdBlokD.kesepakatan].filter(Boolean).join(' ')
        : stdBlokD.kesepakatan;
      const effectiveTindakLanjut = isTanpaSiswa
        ? dsTindakLanjut
        : stdBlokD.tindakLanjutApa;

      const reminders = evaluateBkFormReminders({
        stage: 'save',
        bidang: activeAssistantBidang,
        komponen: selectedService.pilarId,
        sasaranScope: selectedTargetScope,
        status,
        pelaksanaan: effectivePelaksanaan,
        hasil: effectiveHasil,
        kesepakatan: effectiveKesepakatan,
        tindakLanjut: effectiveTindakLanjut,
        pihakTerkait: dsPihakTerkait,
        kelasLabel: selectedClass,
        students,
      });

      if (reminders.length > 0) {
        setBkFormReminders(reminders);
        return;
      }
    }
    setBkFormReminders([]);

    if (isTanpaSiswa) {
      const startH = time.split(':')[0] || '08';
      const startM = time.split(':')[1] || '00';
      const endH = String((parseInt(startH, 10) + 1) % 24).padStart(2, '0');
      const endTimeStr = `${endH}:${startM}`;
      const activeNpsn = String(
        (activeCounselorInfo as any)?.schoolNpsn ||
          (activeCounselorInfo.schoolId === 'sch_20320262' ? '20320262' : '') ||
          ''
      ).trim();
      const pihak = dsPihakTerkait.trim();
      const topic = dsNamaKegiatan.trim() || selectedService.label;
      const desc =
        dsUraian.trim() ||
        `Pelaksanaan kegiatan ${selectedService.label}${pihak ? ` bersama ${pihak}` : ''}.`;
      const out = dsHasilOutput.trim();
      const follow = dsTindakLanjut.trim();

      const savedRecord: CounselingService = {
        id: `srv-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
        serviceType: selectedService.type,
        bkComponent: selectedService.pilarId,
        bidangBimbingan: 'Non-Bidang (Dukungan Sistem)',
        students: selectedStudents.map((s) => {
          const stNisn = String(s.nisn || s.nis || '').trim();
          const cleanSt = stNisn === '-' ? '' : stNisn;
          return {
            id: s.id,
            name: s.name,
            class: s.class,
            nisn: cleanSt,
            nis: String(s.nis && s.nis !== '-' ? s.nis : cleanSt || '-').trim(),
          };
        }),
        problem: topic,
        description: desc,
        output: out,
        followUp: follow,
        status,
        date,
        startTime: time,
        endTime: endTimeStr,
        attachments: [],
        targetType: 'Dukungan Sistem',
        specificDetails: {
          targetScope: 'tanpa_siswa',
          bidangBimbingan: 'Non-Bidang (Dukungan Sistem)',
          pihakTerkait: pihak || undefined,
          mitraTerlibat: pihak || undefined,
          subAktivitasSistem: selectedService.label,
          bentukKegiatan: selectedService.label,
          dokumenOutput: out || undefined,
        },
        counselorId: activeCounselorInfo.id,
        counselorName: activeCounselorInfo.name,
        schoolId: activeCounselorInfo.schoolId,
        ...(activeNpsn ? { npsn: activeNpsn, schoolNpsn: activeNpsn } : {}),
        linkedViolationId: presetServiceData?.linkedViolationId,
        linkedTicketId: presetServiceData?.linkedTicketId,
      };

      onSaveService(savedRecord);
      setSavedSuccessService(savedRecord);
      showToast(`✅ Kegiatan "${selectedService.label}" berhasil disimpan!`, 'success');
      return;
    }

    if (activeRevisedFormKind && stdBlokB.jenisMasalah === 'Lainnya' && !stdBlokB.alasanMasalahLainnya.trim()) {
      showToast('⚠️ Wajib isi 1 kalimat alasan saat memilih Jenis Masalah "Lainnya".', 'warning');
      return;
    }

    if (isFormKonselingIndividual) {
      const record = buildKonselingIndividualRecord();
      onSaveService(record);
      setSavedSuccessService(record);
      showToast(`✅ Laporan Resmi Konseling Individual berhasil disimpan!`, 'success');
      return;
    }

    if (isBimbinganKlasikalOnly) {
      const record = buildKlasikalRecord();
      onSaveService(record);
      setSavedSuccessService(record);
      showToast(`✅ Laporan Bimbingan Klasikal & RPL berhasil disimpan!`, 'success');
      return;
    }

    if (isFormKonselingKelompok) {
      if (kelompokParticipants.length === 0) {
        showToast('⚠️ Tambahkan minimal 1 peserta di Daftar Peserta Kelompok.', 'warning');
        return;
      }
      const record = buildKonselingKelompokRecord();
      onSaveService(record);
      setSavedSuccessService(record);
      showToast(`✅ Laporan Konseling Kelompok berhasil disimpan!`, 'success');
      return;
    }

    if (isFormMediasi) {
      if (!mediasiData.pihak1Nama.trim() || !mediasiData.pihak2Nama.trim() || !mediasiData.titikKonflikUtama.trim()) {
        showToast('⚠️ Lengkapi Pihak 1, Pihak 2, dan Titik Konflik Utama.', 'warning');
        return;
      }
      if (mediasiData.statusMediasi === 'Sepakat' && !mediasiData.kesepakatanBersama?.trim()) {
        showToast('⚠️ Status Sepakat mewajibkan pengisian Kesepakatan Bersama.', 'warning');
        return;
      }
      if (
        mediasiData.statusMediasi === 'Tidak Sepakat' &&
        (!mediasiData.alasanTidakSepakat?.trim() || !mediasiData.rencanaBerikutnya?.trim())
      ) {
        showToast('⚠️ Status Tidak Sepakat mewajibkan Alasan & Rencana Berikutnya.', 'warning');
        return;
      }
      const record = buildMediasiRecord();
      onSaveService(record);
      setSavedSuccessService(record);
      showToast(`✅ Laporan Layanan Mediasi berhasil disimpan!`, 'success');
      return;
    }

    if (isFormObservasiWawancaraReferal) {
      if (obsWawRefData.subJenis === 'Referal' && !obsWawRefData.alasanDirujuk?.trim()) {
        showToast('⚠️ Alasan Dirujuk wajib diisi untuk layanan Referal.', 'warning');
        return;
      }
      if (obsWawRefData.subJenis === 'Observasi' && !obsWawRefData.hasilPengamatan?.trim()) {
        showToast('⚠️ Hasil Pengamatan wajib diisi untuk layanan Observasi.', 'warning');
        return;
      }
      if (obsWawRefData.subJenis === 'Wawancara' && !obsWawRefData.ringkasanJawaban?.trim()) {
        showToast('⚠️ Ringkasan Jawaban wajib diisi untuk layanan Wawancara.', 'warning');
        return;
      }
      const record = buildObservasiWawancaraReferalRecord();
      onSaveService(record);
      setSavedSuccessService(record);
      showToast(`✅ Laporan ${obsWawRefData.subJenis} berhasil disimpan!`, 'success');
      return;
    }

    if (isHomeVisitOnly) {
      const { serviceRecord, hvRecord } = buildHomeVisitRecord();
      onSaveService(serviceRecord);
      setSavedSuccessService(serviceRecord);
      const activeSid = getActiveSchoolId();
      const prevVisits = getCloudCollectionData<HomeVisitRecord>('bk_home_visits', activeSid);
      const nextVisits = [hvRecord, ...prevVisits.filter((v) => v.id !== hvRecord.id)];
      setCloudCollectionData('bk_home_visits', nextVisits, activeSid);
      void saveToFirestore('bk_home_visits', hvRecord, activeSid);
      broadcastRealtimeChange({ type: 'sync', key: 'bk_home_visits', data: nextVisits, schoolId: activeSid });
      showToast(`✅ Laporan Home Visit (Kunjungan Rumah) berhasil disimpan!`, 'success');
      return;
    }

    let finalProblem = '';
    let finalDesc = '';
    let finalOutput = '';
    let finalFollowUp = '';

    if (isFormBimbinganKlasikal) {
      finalProblem = klasikalCustomMateri.trim() || klasikalMateri;
      finalDesc = klasikalUseAi && klasikalAiSummary ? klasikalAiSummary : (klasikalRawSummary || `Pemberian materi ${finalProblem} di kelas ${selectedClass || selectedStudents[0]?.class || ''}.`);
      finalFollowUp = klasikalFollowUp;
      finalOutput = `Seluruh siswa memahami materi ${finalProblem} dan siap menerapkan dalam kehidupan sekolah.`;
    } else if (isFormBimbinganKelompok) {
      finalProblem = bimbKelTema.trim() || `Bimbingan Kelompok: Pengembangan Diri`;
      finalDesc = bimbKelUseAi && bimbKelAiDinamika ? bimbKelAiDinamika : (bimbKelRawDinamika || `Dinamika kelompok bimbingan bersama ${selectedStudents.length} siswa.`);
      finalFollowUp = 'Pemantauan interaksi kelompok di kelas.';
      finalOutput = `Kelompok menunjukkan keterbukaan dan saling mendukung solusi bersama.`;
    } else if (isFormHomeVisit) {
      finalProblem = `Home Visit: ${selectedStudents[0]?.name}`;
      finalDesc = `Alamat: ${homeVisitAlamat}. Pihak Ditemui: ${homeVisitYangDitemui}. Hasil: ${homeVisitUseAi && homeVisitAiHasil ? homeVisitAiHasil : (homeVisitRawHasil || 'Kunjungan rumah terlaksana.')}. Kesepakatan Ortu: ${homeVisitKesepakatanOrtu || '-'}.`;
      finalFollowUp = 'Koordinasi lanjutan bersama keluarga.';
      finalOutput = `Tercapai komitmen bersama keluarga untuk mendampingi siswa di rumah.`;
    } else if (isFormKonsultasi) {
      finalProblem = `Konsultasi bersama ${konsultasiDiajakSiapa}`;
      finalDesc = `Masalah: ${konsultasiRawMasalah || 'Koordinasi siswa'}. Hasil: ${konsultasiUseAi && konsultasiAiHasil ? konsultasiAiHasil : (konsultasiRawHasil || 'Telah disepakati strategi bersama.')}.`;
      finalFollowUp = 'Evaluasi kemajuan siswa 1 minggu mendatang.';
      finalOutput = `Sinergi penanganan siswa bersama ${konsultasiDiajakSiapa}.`;
    } else if (isFormKonferensiKasus) {
      finalProblem = konferensiKasus || 'Konferensi Kasus Khusus Siswa';
      finalDesc = `Peserta: ${konferensiPeserta.join(', ')}. Keputusan: ${konferensiUseAi && konferensiAiKeputusan ? konferensiAiKeputusan : (konferensiRawKeputusan || 'Telah dicapai mufakat penanganan kasus.')}.`;
      finalFollowUp = 'Pelaksanaan butir keputusan rapat kasus.';
      finalOutput = `Berita acara konferensi kasus telah disepakati seluruh pihak terkait.`;
    } else if (isFormCatatKasus) {
      finalProblem = catatKasusJenis;
      finalDesc = `Kronologi: ${catatKasusUseAi && catatKasusAiKronologi ? catatKasusAiKronologi : (catatKasusRawKronologi || catatKasusJenis)}. Poin: +${catatKasusPoin}. Sanksi/Pembinaan: ${catatKasusSanksi}.`;
      finalFollowUp = catatKasusSanksi;
      finalOutput = `Catatan kasus telah dibukukan dengan bobot ${catatKasusPoin} poin.`;
    } else if (isFormAbsen) {
      finalProblem = `Absensi Harian Kelas ${selectedClass || selectedStudents[0]?.class}`;
      finalDesc = `Presensi kehadiran lengkap untuk ${selectedStudents.length} siswa kelas ${selectedClass || ''}.`;
      finalFollowUp = 'Rekapitulasi presensi bulanan.';
      finalOutput = `Catatan kehadiran siswa telah tervalidasi.`;
    } else {
      finalProblem = selectedService.label;
      finalDesc = `Pelaksanaan layanan ${selectedService.label} bersama ${selectedStudents.length} siswa.`;
      finalFollowUp = 'Evaluasi berkala.';
      finalOutput = `Layanan ${selectedService.label} berjalan optimal.`;
    }

    const startH = time.split(':')[0] || '08';
    const startM = time.split(':')[1] || '00';
    const endH = String((parseInt(startH, 10) + 1) % 24).padStart(2, '0');
    const endTimeStr = `${endH}:${startM}`;

    const primaryNisn = String(selectedStudents[0]?.nisn || selectedStudents[0]?.nis || '').trim();
    const cleanPrimaryNisn = primaryNisn === '-' ? '' : primaryNisn;
    const activeNpsn = String((activeCounselorInfo as any)?.schoolNpsn || (activeCounselorInfo.schoolId === 'sch_20320262' ? '20320262' : '') || '').trim();

    const newServicePayload: Omit<CounselingService, 'id'> = {
      serviceType: selectedService.type,
      bkComponent: selectedService.pilarId,
      bidangBimbingan: selectedService.bidangDefault,
      students: selectedStudents.map((s) => {
        const stNisn = String(s.nisn || s.nis || '').trim();
        const cleanSt = stNisn === '-' ? '' : stNisn;
        return {
          id: s.id,
          name: s.name,
          class: s.class,
          nisn: cleanSt,
          nis: String(s.nis && s.nis !== '-' ? s.nis : cleanSt || '-').trim(),
        };
      }),
      ...(cleanPrimaryNisn ? { nisn: cleanPrimaryNisn, nis: cleanPrimaryNisn } : {}),
      problem: finalProblem,
      description: finalDesc,
      output: finalOutput,
      followUp: finalFollowUp || 'Kasih Nasehat',
      status,
      date,
      startTime: time,
      endTime: endTimeStr,
      attachments: [],
      targetType: mode,
      counselorId: activeCounselorInfo.id,
      counselorName: activeCounselorInfo.name,
      schoolId: activeCounselorInfo.schoolId,
      ...(activeNpsn ? { npsn: activeNpsn, schoolNpsn: activeNpsn } : {}),
      linkedViolationId: presetServiceData?.linkedViolationId,
      linkedTicketId: presetServiceData?.linkedTicketId,
    };

    const savedRecord: CounselingService = {
      ...newServicePayload,
      id: `srv-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
    };

    onSaveService(savedRecord);
    setSavedSuccessService(savedRecord);
    showToast(`✅ Catatan "${selectedService.label}" berhasil disimpan!`, 'success');
  };

  // Handler Quick Save (Mode Cepat HP 1 Layar)
  const handleQuickSaveService = () => {
    if (!isTanpaSiswa && selectedStudents.length === 0) {
      showToast(
        selectedTargetScope === 'kelas'
          ? 'Pilih kelas terlebih dahulu.'
          : 'Pilih minimal 1 siswa terlebih dahulu.',
        'warning'
      );
      return;
    }

    const resolvedTopic = isTanpaSiswa
      ? dsNamaKegiatan.trim() || quickProblemText.trim() || selectedService.label
      : quickProblemText.trim() ||
        counselingTopic.trim() ||
        selectedService.label;
    const rawStory = isTanpaSiswa
      ? (dsUraian.trim() || counselingRawStory.trim())
      : counselingRawStory.trim();

    if (!isTanpaSiswa && !quickProblemText.trim() && !rawStory) {
      showToast('Pilih topik atau isi catatan singkat layanan.', 'warning');
      return;
    }

    if (isTanpaSiswa && !dsNamaKegiatan.trim() && !quickProblemText.trim() && !rawStory) {
      showToast('Isi nama/topik kegiatan atau ringkasan singkat terlebih dahulu.', 'warning');
      return;
    }

    if (isTanpaSiswa) {
      const startH = time.split(':')[0] || '08';
      const startM = time.split(':')[1] || '00';
      const endH = String((parseInt(startH, 10) + 1) % 24).padStart(2, '0');
      const endTimeStr = `${endH}:${startM}`;
      const activeNpsn = String(
        (activeCounselorInfo as any)?.schoolNpsn ||
          (activeCounselorInfo.schoolId === 'sch_20320262' ? '20320262' : '') ||
          ''
      ).trim();
      const pihak = dsPihakTerkait.trim();
      const quickDsPayload: CounselingService = {
        id: `srv-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
        serviceType: selectedService.type,
        bkComponent: selectedService.pilarId,
        bidangBimbingan: 'Non-Bidang (Dukungan Sistem)',
        students: selectedStudents.map((s) => {
          const stNisn = String(s.nisn || s.nis || '').trim();
          const cleanSt = stNisn === '-' ? '' : stNisn;
          return {
            id: s.id,
            name: s.name,
            class: s.class,
            nisn: cleanSt,
            nis: String(s.nis && s.nis !== '-' ? s.nis : cleanSt || '-').trim(),
          };
        }),
        problem: resolvedTopic,
        description:
          rawStory ||
          `Pelaksanaan kegiatan ${selectedService.label}${pihak ? ` bersama ${pihak}` : ''}.`,
        output: dsHasilOutput.trim(),
        followUp: dsTindakLanjut.trim(),
        status,
        date,
        startTime: time,
        endTime: endTimeStr,
        attachments: [],
        targetType: 'Dukungan Sistem',
        specificDetails: {
          targetScope: 'tanpa_siswa',
          bidangBimbingan: 'Non-Bidang (Dukungan Sistem)',
          pihakTerkait: pihak || undefined,
          mitraTerlibat: pihak || undefined,
          subAktivitasSistem: selectedService.label,
          bentukKegiatan: selectedService.label,
          dokumenOutput: dsHasilOutput.trim() || undefined,
        },
        counselorId: activeCounselorInfo.id,
        counselorName: activeCounselorInfo.name,
        schoolId: activeCounselorInfo.schoolId,
        ...(activeNpsn ? { npsn: activeNpsn, schoolNpsn: activeNpsn } : {}),
        linkedViolationId: presetServiceData?.linkedViolationId,
        linkedTicketId: presetServiceData?.linkedTicketId,
      };

      onSaveService(quickDsPayload);
      setSavedSuccessService(quickDsPayload);
      showToast(`✅ Kegiatan "${selectedService.label}" berhasil disimpan!`, 'success');
      return;
    }

    const isDelegating = counselingFollowUp === 'Limpahkan';
    if (isDelegating && !delegateRecipientName.trim()) {
      showToast('Pilih atau isi nama penerima pelimpahan terlebih dahulu.', 'error');
      return;
    }

    const buildServiceDelegationObj = (): ServiceDelegation | undefined => {
      if (!isDelegating) return undefined;
      const nowIso = new Date().toISOString();
      const targetLabel = getDelegationTargetLabel(delegateTarget);
      const cleanRecipientName = delegateRecipientName.trim();
      const cleanNote = delegateNote.trim();
      return {
        targetType: delegateTarget,
        targetLabel,
        recipientName: cleanRecipientName,
        ...(delegateRecipientEmail.trim() ? { recipientEmail: delegateRecipientEmail.trim() } : {}),
        ...(delegateRecipientId.trim() ? { recipientId: delegateRecipientId.trim() } : {}),
        noteForRecipient: cleanNote,
        status: 'dilimpahkan',
        delegatedById: activeCounselorInfo.id,
        delegatedByName: activeCounselorInfo.name,
        delegatedAt: nowIso,
        history: [
          {
            id: `sdh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            at: nowIso,
            action: 'dilimpahkan',
            fromName: activeCounselorInfo.name,
            fromRole: activeCounselor?.role || 'Guru BK',
            toName: cleanRecipientName,
            toRoleLabel: targetLabel,
            note: cleanNote,
            result: 'Menunggu Tindak Lanjut',
          },
        ],
      };
    };

    const delegationObj = buildServiceDelegationObj();
    const effectiveStatus: 'Selesai' | 'Terjadwal' | 'Dilimpahkan' = isDelegating ? 'Dilimpahkan' : status;
    const finalFollowUp = isDelegating
      ? `Dilimpahkan ke ${getDelegationTargetLabel(delegateTarget)}${delegateRecipientName.trim() ? ` (${delegateRecipientName.trim()})` : ''}`
      : counselingFollowUp || 'Pantau 1 Minggu';

    if (isHomeVisitOnly) {
      const hvPayload = buildHomeVisitRecord();
      const customDesc = rawStory || hvPayload.serviceRecord.description;
      const updatedService: CounselingService = {
        ...hvPayload.serviceRecord,
        problem: resolvedTopic.startsWith('Home Visit') ? resolvedTopic : `Home Visit: ${resolvedTopic}`,
        description: customDesc,
        followUp: finalFollowUp || hvPayload.serviceRecord.followUp,
        status: effectiveStatus,
        ...(delegationObj ? { delegation: delegationObj } : {}),
      };
      onSaveService(updatedService);
      setSavedSuccessService(updatedService);
      const activeSid = getActiveSchoolId();
      const prevVisits = getCloudCollectionData<HomeVisitRecord>('bk_home_visits', activeSid);
      const nextVisits = [
        { ...hvPayload.hvRecord, reason: resolvedTopic, notes: customDesc },
        ...prevVisits.filter((v) => v.id !== hvPayload.hvRecord.id),
      ];
      setCloudCollectionData('bk_home_visits', nextVisits, activeSid);
      void saveToFirestore('bk_home_visits', nextVisits[0], activeSid);
      broadcastRealtimeChange({ type: 'sync', key: 'bk_home_visits', data: nextVisits, schoolId: activeSid });
      showToast(`✅ Laporan Home Visit berhasil disimpan!`, 'success');
      return;
    }

    const startH = time.split(':')[0] || '08';
    const startM = time.split(':')[1] || '00';
    const endH = String((parseInt(startH, 10) + 1) % 24).padStart(2, '0');
    const endTimeStr = `${endH}:${startM}`;

    const primaryNisn = String(selectedStudents[0]?.nisn || selectedStudents[0]?.nis || '').trim();
    const cleanPrimaryNisn = primaryNisn === '-' ? '' : primaryNisn;
    const activeNpsn = String(
      (activeCounselorInfo as any)?.schoolNpsn ||
        (activeCounselorInfo.schoolId === 'sch_20320262' ? '20320262' : '') ||
        ''
    ).trim();

    const finalDesc =
      rawStory ||
      `Pelaksanaan ${selectedService.label} topik ${resolvedTopic} bersama ${studentDisplayText}.`;

    const quickPayload: CounselingService = {
      id: `srv-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      serviceType: selectedService.type,
      bkComponent: selectedService.pilarId,
      bidangBimbingan: selectedService.bidangDefault,
      students: selectedStudents.map((s) => {
        const stNisn = String(s.nisn || s.nis || '').trim();
        const cleanSt = stNisn === '-' ? '' : stNisn;
        return {
          id: s.id,
          name: s.name,
          class: s.class,
          nisn: cleanSt,
          nis: String(s.nis && s.nis !== '-' ? s.nis : cleanSt || '-').trim(),
        };
      }),
      ...(cleanPrimaryNisn ? { nisn: cleanPrimaryNisn, nis: cleanPrimaryNisn } : {}),
      problem: resolvedTopic,
      description: finalDesc,
      output: isDelegating
        ? `${selectedService.label} dilimpahkan kepada ${delegateRecipientName.trim()} (${getDelegationTargetLabel(delegateTarget)}).`
        : `${selectedService.label} terlaksana dengan fokus tindak lanjut: ${finalFollowUp}.`,
      followUp: finalFollowUp,
      status: effectiveStatus,
      ...(delegationObj ? { delegation: delegationObj } : {}),
      date,
      startTime: time,
      endTime: endTimeStr,
      attachments: [],
      targetType: mode,
      counselorId: activeCounselorInfo.id,
      counselorName: activeCounselorInfo.name,
      schoolId: activeCounselorInfo.schoolId,
      ...(activeNpsn ? { npsn: activeNpsn, schoolNpsn: activeNpsn } : {}),
      linkedViolationId: presetServiceData?.linkedViolationId,
      linkedTicketId: presetServiceData?.linkedTicketId,
    };

    onSaveService(quickPayload);
    setSavedSuccessService(quickPayload);
    showToast(
      isDelegating
        ? `✅ Layanan disimpan & dilimpahkan ke ${delegateRecipientName.trim()}!`
        : `✅ Catatan "${selectedService.label}" berhasil disimpan!`,
      'success'
    );
  };

  // =========================================================================
  // HALAMAN SUKSES: "Berhasil Disimpan! ✅" SESUAI PERMINTAAN USER
  // =========================================================================
  if (savedSuccessService) {
    const savedIsTanpaSiswa = isTanpaSiswaService(savedSuccessService);
    const savedPihak = getServicePihakTerkait(savedSuccessService);
    const studentNames = savedSuccessService.students.map((s) => `${s.name} (${s.class})`).join(', ');
    return (
      <div className="max-w-2xl mx-auto space-y-6 py-6 px-4 animate-in fade-in zoom-in-95 duration-200 pb-28">
        <div className="bg-white rounded-3xl p-6 sm:p-8 border-2 border-emerald-500/30 shadow-xl text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-inner">
            <CheckCircle2 className="w-9 h-9 stroke-[2.5]" />
          </div>

          <div>
            <span className="text-xs font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
              Pencatatan Sukses
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-[#0b1c30] mt-2">
              Berhasil Disimpan! ✅
            </h2>
            <p className="text-xs sm:text-sm text-gray-500 font-medium mt-1">
              Data rekam layanan bimbingan dan konseling telah aman dibukukan dan disinkronkan ke arsip.
            </p>
          </div>

          {/* Rincian Ringkas: Sasaran / Pihak Terkait / Nama Siswa, Layanan, Tanggal */}
          <div className="bg-gray-50/80 rounded-2xl p-4 sm:p-5 border border-gray-200/80 text-left space-y-2.5 text-xs sm:text-sm">
            {savedIsTanpaSiswa ? (
              <>
                <div className="flex items-center justify-between border-b border-gray-200/60 pb-2 gap-3">
                  <span className="text-gray-500 font-bold">Pihak Terkait:</span>
                  <span className="font-black text-[#0b1c30] text-right">{savedPihak || '-'}</span>
                </div>
                {studentNames && (
                  <div className="flex items-center justify-between border-b border-gray-200/60 pb-2 gap-3">
                    <span className="text-gray-500 font-bold">Siswa Terkait:</span>
                    <span className="font-bold text-[#0b1c30] text-right">{studentNames}</span>
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center justify-between border-b border-gray-200/60 pb-2 gap-3">
                <span className="text-gray-500 font-bold">Nama Siswa:</span>
                <span className="font-black text-[#0b1c30] text-right">{studentNames || '-'}</span>
              </div>
            )}
            <div className="flex items-center justify-between border-b border-gray-200/60 pb-2">
              <span className="text-gray-500 font-bold">Layanan yang Diinput:</span>
              <span className="font-extrabold text-[#00685f] text-right">{savedSuccessService.serviceType}</span>
            </div>
            <div className="flex items-center justify-between border-b border-gray-200/60 pb-2">
              <span className="text-gray-500 font-bold">Tanggal:</span>
              <span className="font-bold text-gray-700 text-right">{formatCardDateTime(savedSuccessService.date, savedSuccessService.startTime)}</span>
            </div>
            <div className="flex items-center justify-between border-b border-gray-200/60 pb-2">
              <span className="text-gray-500 font-bold">Topik:</span>
              <span className="font-bold text-[#0b1c30] text-right max-w-[65%] truncate">{savedSuccessService.problem}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-gray-500 font-bold">Tindak Lanjut:</span>
              <span className="font-bold text-[#141418] text-right">{savedSuccessService.followUp || '-'}</span>
            </div>
            {savedSuccessService.delegation && (
              <div className="flex items-start justify-between border-t border-gray-200/60 pt-2 gap-3">
                <span className="text-gray-500 font-bold">Pelimpahan:</span>
                <div className="text-right">
                  <span className="font-extrabold text-blue-700 block">
                    {savedSuccessService.delegation.targetLabel} — {savedSuccessService.delegation.recipientName}
                  </span>
                  {savedSuccessService.delegation.noteForRecipient && (
                    <span className="text-[11px] text-gray-600 block mt-0.5">
                      {savedSuccessService.delegation.noteForRecipient}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 3 Tombol Besar: [Lihat Riwayat Layanan] [Download PDF Layanan Ini] [Input Layanan Lain] */}
          <div className="space-y-3 pt-2">
            {/* 1. Lihat Riwayat Layanan */}
            <button
              type="button"
              onClick={() => {
                if (onNavigateToRiwayat) {
                  onNavigateToRiwayat();
                } else {
                  onCancel();
                }
              }}
              className="w-full min-h-[48px] py-3.5 px-5 bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] rounded-2xl font-black text-sm sm:text-base flex items-center justify-center gap-3 shadow-[3px_3px_0px_#141418] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[2px_2px_0px_#141418] transition-all cursor-pointer"
            >
              <Users className="w-5 h-5 text-white" />
              <span>Lihat Riwayat Layanan</span>
            </button>

            {/* 2. Tombol Lihat PDF di Drive jika ada */}
            {savedSuccessService.pdfUrl && (
              <a
                href={savedSuccessService.pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3 px-5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-2 border-emerald-300 rounded-2xl font-black text-xs sm:text-sm flex items-center justify-center gap-2.5 shadow-sm transition-all cursor-pointer active:scale-98"
              >
                <ExternalLink className="w-4 h-4 text-emerald-700" />
                <span>Lihat PDF di Drive</span>
              </a>
            )}

            {/* 3. Tombol [Generate Layanan] / [Download Ulang PDF] */}
            <button
              type="button"
              onClick={async () => {
                const res = await generateServicePDF(savedSuccessService);
                if (res?.success && res.pdfUrl) {
                  setSavedSuccessService((prev) => (prev ? { ...prev, pdfUrl: res.pdfUrl } : null));
                }
              }}
              className="w-full py-3.5 px-5 bg-white hover:bg-gray-50 text-[#00685f] border-2 border-[#00685f]/40 hover:border-[#00685f] rounded-2xl font-black text-xs sm:text-sm flex items-center justify-center gap-2.5 shadow-sm transition-all cursor-pointer active:scale-98"
            >
              <FileText className="w-4 h-4 text-[#00685f]" />
              <span>{savedSuccessService.pdfUrl ? 'Download Ulang PDF Layanan' : 'Generate Layanan (Auto-Save ke Drive)'}</span>
            </button>


            {/* 3. Input Layanan Lain */}
            <button
              type="button"
              onClick={() => {
                setSavedSuccessService(null);
                setCurrentStep(1);
                setSelectedStudents([]);
                setQuickProblemText('');
                setCounselingRawStory('');
                setCounselingAiPolishedStory('');
                setKlasikalRawSummary('');
                setHomeVisitRawHasil('');
              }}
              className="w-full py-3 px-5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-gray-600" />
              <span>Input Layanan Lain</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const QUICK_SERVICES: ServiceDefinition[] = [
    'Layanan Konseling Perorangan (Individual)',
    'Bimbingan Klasikal',
    'Bimbingan Kelompok',
    'Kunjungan Rumah (Home Visit)',
    'Kolaborasi Guru & Wali Kelas',
    'Manajemen & Administrasi BK',
  ]
    .map((typeKey) => ALL_16_SERVICES.find((srv) => srv.type === typeKey))
    .filter((item): item is ServiceDefinition => Boolean(item));

  return (
    <div className="max-w-4xl mx-auto space-y-4 sm:space-y-5 pb-[110px] md:pb-8 animate-in fade-in duration-200">
      
      {/* ========================================================================= */}
      {/* TOP HEADER & MODE SWITCHER (MODE CEPAT HP VS MODE LENGKAP 3 LANGKAH)      */}
      {/* ========================================================================= */}
      <div className="neo-card p-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onCancel}
              className="min-w-[44px] min-h-[44px] rounded-[10px] bg-[#FAF9F5] border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] flex items-center justify-center text-[#141418] cursor-pointer shrink-0 active:translate-y-[1px] active:shadow-none"
              title="Batal & Kembali"
              aria-label="Batal"
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
            </button>
            <div className="min-w-0">
              <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#143B9E] bg-[#E8F0FF] border-[1.3px] border-[#141418] px-2 py-0.5 rounded-full inline-block">
                {quickMobileMode ? 'Form Cepat BK' : 'Form Layanan BK'}
              </span>
              <h1
                className="text-[16px] font-extrabold text-[#141418] leading-tight mt-1 break-words"
                style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
              >
                {quickMobileMode
                  ? selectedService.label
                  : currentStep === 1
                  ? 'Pilih Jenis Layanan'
                  : currentStep === 2
                  ? selectedTargetScope === 'kelas'
                    ? 'Pilih Kelas Sasaran'
                    : 'Pilih Siswa Sasaran'
                  : `${selectedService.label}`}
              </h1>
              {(quickMobileMode || currentStep === 3) && (
                isTanpaSiswa ? (
                  <p className="text-[11px] font-semibold text-[#52525B] truncate mt-0.5">
                    {dsPihakTerkait.trim()
                      ? `Pihak terkait: ${dsPihakTerkait.trim()}`
                      : 'Dukungan Sistem • Tanpa siswa wajib'}
                  </p>
                ) : selectedStudents.length > 0 ? (
                  <p className="text-[11px] font-semibold text-[#52525B] truncate mt-0.5">
                    {studentDisplayText}
                  </p>
                ) : null
              )}
            </div>
          </div>

          {!quickMobileMode && (
            <span className="font-mono text-[10px] font-bold text-[#141418] bg-[#FFC224] border-[1.5px] border-[#141418] shadow-[1.5px_1.5px_0px_#141418] px-2 py-1 rounded-[8px] shrink-0 tabular-nums">
              {isTanpaSiswa ? `${currentStep === 1 ? 1 : 2}/2` : `${currentStep}/3`}
            </span>
          )}
        </div>

        {/* Switcher Mode Cepat vs Mode Lengkap */}
        <div className="grid grid-cols-2 gap-1.5 bg-[#FAF9F5] p-1 rounded-xl border-[1.5px] border-[#141418]/15">
          <button
            type="button"
            onClick={() => setQuickMobileMode(true)}
            className={`min-h-[44px] px-3 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              quickMobileMode
                ? 'bg-[#141418] text-white shadow-xs'
                : 'text-[#52525B] hover:bg-white'
            }`}
          >
            <Zap className="w-3.5 h-3.5 shrink-0" />
            <span>Mode Cepat (1 Layar)</span>
          </button>
          <button
            type="button"
            onClick={() => setQuickMobileMode(false)}
            className={`min-h-[44px] px-3 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              !quickMobileMode
                ? 'bg-[#00685f] text-white shadow-xs'
                : 'text-[#52525B] hover:bg-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>Mode Lengkap (RPL)</span>
          </button>
        </div>

        {/* Visual Stepper Bar (Hanya di Mode Lengkap) */}
        {!quickMobileMode && (
          isTanpaSiswa ? (
            <div className="grid grid-cols-2 gap-1.5 pt-2 border-t-[1.5px] border-[#141418]/12">
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className={`min-h-[44px] p-2 rounded-[10px] border-[1.6px] text-left transition-all cursor-pointer ${
                  currentStep === 1
                    ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                    : 'bg-[#E7FBF0] text-[#05603A] border-[#00C875]'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-4.5 h-4.5 rounded-full flex items-center justify-center text-[9.5px] font-extrabold shrink-0 border border-[#141418] ${
                      currentStep === 1 ? 'bg-white text-[#141418]' : 'bg-[#00C875] text-[#141418]'
                    }`}
                  >
                    {currentStep === 1 ? '1' : <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  <span className="text-[11px] font-extrabold truncate">Layanan</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCurrentStep(3)}
                className={`min-h-[44px] p-2 rounded-[10px] border-[1.6px] text-left transition-all cursor-pointer ${
                  currentStep === 3
                    ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                    : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/20'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-4.5 h-4.5 rounded-full flex items-center justify-center text-[9.5px] font-extrabold shrink-0 border border-[#141418] bg-white text-[#141418]">
                    2
                  </span>
                  <span className="text-[11px] font-extrabold truncate">Isi Kegiatan</span>
                </div>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 pt-2 border-t-[1.5px] border-[#141418]/12">
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className={`min-h-[44px] p-2 rounded-[10px] border-[1.6px] text-left transition-all cursor-pointer ${
                  currentStep === 1
                    ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                    : currentStep > 1
                      ? 'bg-[#E7FBF0] text-[#05603A] border-[#00C875]'
                      : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/20'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-4.5 h-4.5 rounded-full flex items-center justify-center text-[9.5px] font-extrabold shrink-0 border border-[#141418] ${
                      currentStep === 1
                        ? 'bg-white text-[#141418]'
                        : currentStep > 1
                          ? 'bg-[#00C875] text-[#141418]'
                          : 'bg-white text-[#52525B]'
                    }`}
                  >
                    {currentStep > 1 ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : '1'}
                  </span>
                  <span className="text-[11px] font-extrabold truncate">Layanan</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className={`min-h-[44px] p-2 rounded-[10px] border-[1.6px] text-left transition-all cursor-pointer ${
                  currentStep === 2
                    ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                    : currentStep > 2
                      ? 'bg-[#E7FBF0] text-[#05603A] border-[#00C875]'
                      : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/20'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-4.5 h-4.5 rounded-full flex items-center justify-center text-[9.5px] font-extrabold shrink-0 border border-[#141418] ${
                      currentStep === 2
                        ? 'bg-white text-[#141418]'
                        : currentStep > 2
                          ? 'bg-[#00C875] text-[#141418]'
                          : 'bg-white text-[#52525B]'
                    }`}
                  >
                    {currentStep > 2 ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : '2'}
                  </span>
                  <span className="text-[11px] font-extrabold truncate">
                    {selectedTargetScope === 'kelas' ? 'Kelas' : 'Siswa'}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (selectedStudents.length > 0 || isFormMediasi) setCurrentStep(3);
                  else {
                    showToast(
                      selectedTargetScope === 'kelas'
                        ? 'Pilih kelas terlebih dahulu.'
                        : 'Pilih minimal 1 siswa terlebih dahulu.',
                      'warning'
                    );
                  }
                }}
                className={`min-h-[44px] p-2 rounded-[10px] border-[1.6px] text-left transition-all cursor-pointer ${
                  currentStep === 3
                    ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                    : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/20'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-4.5 h-4.5 rounded-full flex items-center justify-center text-[9.5px] font-extrabold shrink-0 border border-[#141418] ${
                      currentStep === 3 ? 'bg-white text-[#141418]' : 'bg-white text-[#52525B]'
                    }`}
                  >
                    3
                  </span>
                  <span className="text-[11px] font-extrabold truncate">Isi Form</span>
                </div>
              </button>
            </div>
          )
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODE CEPAT (1 LAYAR - ALUR HARIAN GURU BK DI HP)                          */}
      {/* ========================================================================= */}
      {quickMobileMode && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* 1. Pilih Jenis Layanan Harian */}
          <div className="neo-card p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#141418]">
                1. Jenis Layanan
              </h2>
              <button
                type="button"
                onClick={() => {
                  setQuickMobileMode(false);
                  setCurrentStep(1);
                }}
                className="text-[11px] font-extrabold text-[#00685f] cursor-pointer"
              >
                Lihat 16 Layanan →
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {QUICK_SERVICES.map((srv) => {
                const isSelected = selectedService.type === srv.type;
                const Icon = srv.icon;
                return (
                  <button
                    key={srv.type}
                    type="button"
                    onClick={() => handleSelectService(srv)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border-[1.6px] text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 ${
                      isSelected
                        ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                        : 'bg-[#FAF9F5] text-[#141418] border-[#141418]/20 hover:bg-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{srv.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Pilih Siswa / Kelas / Pihak Terkait (Opsional untuk Tanpa Siswa) */}
          <div className="neo-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#141418]">
                {isTanpaSiswa
                  ? '2. Pihak Terkait (Opsional)'
                  : `2. Sasaran ${selectedTargetScope === 'kelas' ? 'Kelas' : 'Siswa'}`}
              </h2>
              {!isTanpaSiswa && (
                <span className="text-[11px] font-mono font-bold text-[#00685f] tabular-nums">
                  {selectedStudents.length} terpilih
                </span>
              )}
            </div>

            {isTanpaSiswa ? (
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={dsPihakTerkait}
                  onChange={(e) => setDsPihakTerkait(e.target.value)}
                  placeholder="Contoh: Wali kelas 8B, Kepala Sekolah, MGBK Kabupaten, Orang tua siswa"
                  className="w-full min-h-[44px] px-3.5 py-2 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs sm:text-sm font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                />
                <p className="text-[11px] font-medium text-[#52525B]">
                  Boleh dikosongkan. Layanan Dukungan Sistem bisa disimpan tanpa memilih siswa maupun kelas.
                </p>

                <button
                  type="button"
                  onClick={() => setDsShowOptionalStudentPicker((prev) => !prev)}
                  className="text-[11px] font-extrabold text-[#00685f] hover:underline cursor-pointer"
                >
                  {dsShowOptionalStudentPicker
                    ? 'Sembunyikan Siswa Terkait (Opsional)'
                    : `+ Tautkan Siswa Terkait (Opsional)${selectedStudents.length > 0 ? ` · ${selectedStudents.length}` : ''}`}
                </button>

                {dsShowOptionalStudentPicker && (
                  <div className="space-y-2 pt-1">
                    {selectedStudents.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedStudents.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => handleToggleStudent(st)}
                            className="min-h-[38px] px-3 py-1 rounded-xl bg-[#e6f4f1] border border-[#00685f] text-[#005049] text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                          >
                            <span>{st.name} · {st.class}</span>
                            <X className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#52525B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={studentSearchTerm}
                        onChange={(e) => setStudentSearchTerm(e.target.value)}
                        placeholder="Cari siswa jika memang dibahas..."
                        className="w-full min-h-[44px] pl-10 pr-4 py-2 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                      />
                    </div>
                    {studentSearchTerm.trim() && (
                      <div className="max-h-40 overflow-y-auto divide-y divide-[#141418]/10 border border-[#141418]/15 rounded-xl bg-white">
                        {filteredStudents.map((st) => {
                          const isPicked = selectedStudents.some((s) => s.id === st.id);
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => {
                                setSelectedStudents((prev) =>
                                  prev.some((x) => x.id === st.id)
                                    ? prev.filter((x) => x.id !== st.id)
                                    : [...prev, st]
                                );
                              }}
                              className={`w-full min-h-[44px] px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer ${
                                isPicked ? 'bg-[#e6f4f1] text-[#005049]' : 'hover:bg-[#FAF9F5]'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-extrabold truncate">{st.name}</p>
                                <p className="text-[10px] font-semibold text-[#52525B]">{st.class}</p>
                              </div>
                              {isPicked ? <Check className="w-4 h-4 text-[#00685f]" /> : <Plus className="w-4 h-4 text-[#52525B]" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : selectedTargetScope === 'kelas' ? (
              availableClasses.length === 0 ? (
                <p className="text-xs font-semibold text-[#52525B] py-2">
                  Belum ada data kelas di sekolah ini. Tambahkan siswa atau kelas terlebih dahulu.
                </p>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {availableClasses.map((cls) => {
                    const isPicked = selectedClass === cls && selectedStudents.length > 0;
                    const count = students.filter((s) => s.class === cls).length;
                    return (
                      <button
                        key={cls}
                        type="button"
                        onClick={() => handleSelectKlasikalClass(cls)}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border-[1.6px] text-xs font-extrabold transition-all cursor-pointer flex flex-col items-center justify-center ${
                          isPicked
                            ? 'bg-[#00685f] text-white border-[#141418]'
                            : 'bg-[#FAF9F5] text-[#141418] border-[#141418]/20'
                        }`}
                      >
                        <span>{cls}</span>
                        <span className="text-[10px] opacity-80 tabular-nums">{count} siswa</span>
                      </button>
                    );
                  })}
                </div>
              )
            ) : (
              <div className="space-y-2.5">
                {selectedStudents.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedStudents.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => handleToggleStudent(st)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#e6f4f1] border border-[#00685f] text-[#005049] text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{st.name} · {st.class}</span>
                        <X className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="relative">
                  <Search className="w-4 h-4 text-[#52525B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={studentSearchTerm}
                    onChange={(e) => setStudentSearchTerm(e.target.value)}
                    placeholder="Cari nama siswa, kelas, atau NISN..."
                    className="w-full min-h-[44px] pl-10 pr-4 py-2 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs sm:text-sm font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                </div>

                {selectedStudents.length === 0 && !studentSearchTerm.trim() && quickCases.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold text-[#52525B]">Perlu Perhatian Cepat:</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {quickCases.slice(0, 4).map((qc) => (
                        <button
                          key={qc.student.id}
                          type="button"
                          onClick={() => handleToggleStudent(qc.student)}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-[#FAF9F5] hover:bg-[#e6f4f1] border border-[#141418]/15 text-left cursor-pointer flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#141418] truncate">{qc.student.name}</p>
                            <p className="text-[10px] font-semibold text-[#52525B] truncate">
                              {qc.student.class} · {qc.reason}
                            </p>
                          </div>
                          <Plus className="w-4 h-4 text-[#00685f] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {studentSearchTerm.trim() && (
                  <div className="max-h-48 overflow-y-auto divide-y divide-[#141418]/10 border border-[#141418]/15 rounded-xl bg-white">
                    {filteredStudents.length === 0 ? (
                      <p className="p-3 text-xs font-semibold text-[#52525B] text-center">
                        Siswa tidak ditemukan.
                      </p>
                    ) : (
                      filteredStudents.map((st) => {
                        const isPicked = selectedStudents.some((s) => s.id === st.id);
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => handleToggleStudent(st)}
                            className={`w-full min-h-[44px] px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer ${
                              isPicked ? 'bg-[#e6f4f1] text-[#005049]' : 'hover:bg-[#FAF9F5]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-extrabold truncate">{st.name}</p>
                              <p className="text-[10px] font-semibold text-[#52525B] tabular-nums">
                                {st.class} · NISN {st.nisn || st.nis || '-'}
                              </p>
                            </div>
                            {isPicked ? (
                              <Check className="w-4 h-4 text-[#00685f] shrink-0" />
                            ) : (
                              <Plus className="w-4 h-4 text-[#52525B] shrink-0" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. Waktu, Topik, Catatan & Tindak Lanjut */}
          <div className="neo-card p-4 space-y-3.5">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#141418]">
              3. Catatan &amp; Tindak Lanjut
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#52525B] block">Tanggal</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs font-bold text-[#141418] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#52525B] block">Jam</label>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs font-bold text-[#141418] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                />
              </div>
            </div>

            {isTanpaSiswa ? (
              <>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-[#52525B] block">
                    Nama / Topik Kegiatan
                  </label>
                  <input
                    type="text"
                    value={dsNamaKegiatan}
                    onChange={(e) => setDsNamaKegiatan(e.target.value)}
                    placeholder={`Contoh: ${selectedService.label}...`}
                    className="w-full min-h-[44px] px-3.5 py-2 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs sm:text-sm font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#52525B] block">
                    Ringkasan Pelaksanaan
                  </label>
                  <textarea
                    rows={3}
                    value={dsUraian}
                    onChange={(e) => setDsUraian(e.target.value)}
                    placeholder="Catat poin kegiatan, koordinasi, atau administrasi yang dikerjakan..."
                    className="w-full p-3 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs sm:text-sm font-medium text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#52525B] block">
                      Hasil / Dokumen (Opsional)
                    </label>
                    <input
                      type="text"
                      value={dsHasilOutput}
                      onChange={(e) => setDsHasilOutput(e.target.value)}
                      placeholder="Notulen, RPL, rekap, MoU..."
                      className="w-full min-h-[44px] px-3.5 py-2 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#52525B] block">
                      Tindak Lanjut (Opsional)
                    </label>
                    <input
                      type="text"
                      value={dsTindakLanjut}
                      onChange={(e) => setDsTindakLanjut(e.target.value)}
                      placeholder="Evaluasi lanjutan bila ada..."
                      className="w-full min-h-[44px] px-3.5 py-2 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-[#52525B] block">Topik / Fokus Masalah</label>
                  <div className="flex flex-wrap gap-1.5">
                    {TOPIK_POPULER.map((t) => {
                      const picked = quickProblemText === t.label;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setQuickProblemText(t.label);
                            setCounselingTopic(t.id);
                          }}
                          className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-all ${
                            picked
                              ? 'bg-[#00685f] text-white border-[#00685f]'
                              : 'bg-[#FAF9F5] text-[#141418] border-[#141418]/20 hover:bg-white'
                          }`}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={quickProblemText}
                    onChange={(e) => setQuickProblemText(e.target.value)}
                    placeholder="Atau ketik topik/masalah singkat..."
                    className="w-full min-h-[44px] px-3.5 py-2 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs sm:text-sm font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#52525B] block">
                    Ringkasan Proses &amp; Hasil Layanan
                  </label>
                  <textarea
                    rows={3}
                    value={counselingRawStory}
                    onChange={(e) => setCounselingRawStory(e.target.value)}
                    placeholder="Catat poin inti sesi, kesepakatan siswa, atau temuan lapangan..."
                    className="w-full p-3 bg-[#FAF9F5] border-[1.6px] border-[#141418]/25 rounded-xl text-xs sm:text-sm font-medium text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                  <BkFieldAssistant
                    fieldKind="pelaksanaan"
                    value={counselingRawStory}
                    onApply={(nextText) => setCounselingRawStory(nextText)}
                    context={sharedAssistantContext}
                    students={students}
                  />
                </div>

                <div className="space-y-3 pt-1">
                  {/* Saran AI Dua Lapis (Gemini AI + Fallback Saran Eling) */}
                  <ServiceSaranAiPanel
                    student={selectedStudents[0] || null}
                    allStudents={students}
                    existingServices={existingServices}
                    violations={violations}
                    attendanceHistory={attendanceHistoryForAi}
                    serviceType={selectedService.label}
                    problemText={quickProblemText}
                    descriptionText={counselingRawStory}
                    onApplySuggestion={(sug) => {
                      setCounselingFollowUp(sug.followUpOption);
                      if (sug.followUpOption === 'Limpahkan') {
                        setStatus('Dilimpahkan');
                        if (sug.delegateTarget) {
                          setDelegateTarget(sug.delegateTarget);
                          if (sug.delegateTarget === 'walikelas') {
                            const wali = resolveWaliKelasForClass(
                              selectedStudents[0]?.class || '',
                              activeCounselorInfo.schoolId
                            );
                            if (wali) {
                              setDelegateRecipientName(wali.name);
                              setDelegateRecipientEmail(wali.email || '');
                              setDelegateRecipientId('');
                            }
                          }
                        }
                        if (sug.noteForRecipient) {
                          setDelegateNote(sug.noteForRecipient);
                        }
                      } else if (status === 'Dilimpahkan') {
                        setStatus('Selesai');
                      }
                      showToast('✨ Saran tindak lanjut berhasil diisi!', 'success');
                    }}
                  />

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-[#52525B] block">Tindak Lanjut</label>
                    <div className="flex flex-wrap gap-1.5">
                      {(['Kasih Nasehat', 'Pantau 1 Minggu', 'Panggil Ortu', 'Limpahkan'] as const).map((fu) => (
                        <button
                          key={fu}
                          type="button"
                          onClick={() => {
                            setCounselingFollowUp(fu);
                            if (fu === 'Limpahkan') {
                              setStatus('Dilimpahkan');
                              if (delegateTarget === 'walikelas' && !delegateRecipientName) {
                                const wali = resolveWaliKelasForClass(
                                  selectedStudents[0]?.class || '',
                                  activeCounselorInfo.schoolId
                                );
                                if (wali) {
                                  setDelegateRecipientName(wali.name);
                                  setDelegateRecipientEmail(wali.email || '');
                                  setDelegateRecipientId('');
                                }
                              }
                            } else if (status === 'Dilimpahkan') {
                              setStatus('Selesai');
                            }
                          }}
                          className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-all ${
                            counselingFollowUp === fu
                              ? fu === 'Limpahkan'
                                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-xs'
                                : 'bg-[#141418] text-white border-[#141418]'
                              : 'bg-[#FAF9F5] text-[#141418] border-[#141418]/20 hover:bg-white'
                          }`}
                        >
                          {fu === 'Limpahkan' ? 'Limpahkan ke...' : fu}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Panel Pelimpahan saat "Limpahkan" dipilih */}
                  {counselingFollowUp === 'Limpahkan' && (
                    <div className="rounded-2xl bg-[#F3F8FF] border border-[#2D6BFF]/30 p-3.5 space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-extrabold text-[#1D4ED8] block">
                          Limpahkan ke Pihak Sekolah
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                          {DELEGATION_TARGETS.map((tgt) => {
                            const active = delegateTarget === tgt.id;
                            return (
                              <button
                                key={tgt.id}
                                type="button"
                                onClick={() => {
                                  setDelegateTarget(tgt.id);
                                  if (tgt.id === 'walikelas') {
                                    const wali = resolveWaliKelasForClass(
                                      selectedStudents[0]?.class || '',
                                      activeCounselorInfo.schoolId
                                    );
                                    setDelegateRecipientName(wali?.name || '');
                                    setDelegateRecipientEmail(wali?.email || '');
                                    setDelegateRecipientId('');
                                  } else {
                                    setDelegateRecipientName('');
                                    setDelegateRecipientEmail('');
                                    setDelegateRecipientId('');
                                  }
                                }}
                                className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold cursor-pointer transition-all ${
                                  active
                                    ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                                    : 'bg-white text-[#141418] border-[#141418]/15 hover:bg-[#E8F0FF]/60'
                                }`}
                              >
                                {tgt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold text-[#3d4947] block">
                          {delegateTarget === 'walikelas'
                            ? `Nama Walikelas ${selectedStudents[0]?.class || ''} (terisi otomatis bila sudah diatur)`
                            : `Pilih ${getDelegationTargetLabel(delegateTarget)}`}
                        </label>
                        {delegateTarget !== 'walikelas' && schoolTeacherDirectory.length > 0 && (
                          <select
                            value={
                              schoolTeacherDirectory.find(
                                (p) => p.name === delegateRecipientName
                              )?.id || ''
                            }
                            onChange={(e) => {
                              const picked = schoolTeacherDirectory.find(
                                (p) => p.id === e.target.value
                              );
                              if (picked) {
                                setDelegateRecipientName(picked.name);
                                setDelegateRecipientEmail(picked.email || '');
                                setDelegateRecipientId(picked.id || '');
                              }
                            }}
                            className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#2D6BFF]/30 rounded-xl text-xs font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]/30"
                          >
                            <option value="">-- Pilih dari daftar guru sekolah --</option>
                            {schoolTeacherDirectory.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.roleLabel})
                              </option>
                            ))}
                          </select>
                        )}
                        <input
                          type="text"
                          value={delegateRecipientName}
                          onChange={(e) => {
                            setDelegateRecipientName(e.target.value);
                            setDelegateRecipientId('');
                          }}
                          placeholder={
                            delegateTarget === 'walikelas'
                              ? 'Nama Walikelas (otomatis jika ada di Pengaturan)'
                              : `Atau ketik nama ${getDelegationTargetLabel(delegateTarget)}...`
                          }
                          className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#2D6BFF]/30 rounded-xl text-xs font-bold text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]/30"
                        />
                        {delegateTarget === 'walikelas' && delegateRecipientEmail && (
                          <p className="text-[10.5px] font-semibold text-[#1D4ED8]">
                            Email terhubung: {delegateRecipientEmail}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-[#3d4947] block">
                          Catatan untuk Penerima
                        </label>
                        <textarea
                          rows={2}
                          value={delegateNote}
                          onChange={(e) => setDelegateNote(e.target.value)}
                          placeholder="Tuliskan arahan singkat atau hal yang perlu dipantau penerima..."
                          className="w-full p-2.5 bg-white border border-[#2D6BFF]/30 rounded-xl text-xs font-medium text-[#141418] focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]/30 resize-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            <div className="grid grid-cols-1 gap-3">
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-[#52525B] block">Status Sesi</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Selesai', 'Terjadwal', 'Dilimpahkan'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatus(st)}
                      className={`min-h-[42px] px-2.5 py-2 rounded-xl border text-[11.5px] font-extrabold cursor-pointer transition-all ${
                        status === st
                          ? st === 'Dilimpahkan'
                            ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                            : 'bg-[#00685f] text-white border-[#00685f]'
                          : 'bg-[#FAF9F5] text-[#141418] border-[#141418]/20'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Bottom CTA Mode Cepat */}
          <div className="sticky bottom-20 z-20">
            <button
              type="button"
              onClick={handleQuickSaveService}
              className="w-full min-h-[48px] px-6 py-3.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-2xl border-[2px] border-[#141418] shadow-[3px_3px_0px_#141418] text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer active:translate-y-[1px] active:shadow-none transition-all"
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>Simpan Layanan Sekarang</span>
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODE LENGKAP 3 LANGKAH                                                    */}
      {/* ========================================================================= */}
      {!quickMobileMode && (
        <>
          {/* LANGKAH 1: PILIH DARI 16 LAYANAN (Dikelompokkan 4 Grup)                   */}
          {currentStep === 1 && (
        <div className="space-y-4 animate-in fade-in duration-200">
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="relative w-full sm:w-80">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={serviceSearchTerm}
                  onChange={(e) => setServiceSearchTerm(e.target.value)}
                  placeholder="Cari layanan (misal: Konseling, Home Visit)..."
                  className="w-full pl-10 pr-8 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:bg-white"
                />
                {serviceSearchTerm && (
                  <button
                    type="button"
                    onClick={() => setServiceSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs font-bold"
                  >
                    ✕
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0">
                {(['semua', 'Layanan Responsif', 'Layanan Dasar', 'Perencanaan Individual', 'Dukungan Sistem'] as const).map((grp) => (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => setActiveGroupFilter(grp)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-colors cursor-pointer ${
                      activeGroupFilter === grp
                        ? 'bg-[#00685f] text-white shadow-2xs'
                        : 'bg-gray-100 hover:bg-gray-200 text-gray-600'
                    }`}
                  >
                    {grp === 'semua' ? 'Semua (16+)' : grp}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {(['Layanan Responsif', 'Layanan Dasar', 'Perencanaan Individual', 'Dukungan Sistem'] as const).map((groupName) => {
            const groupServices = filteredServices.filter((s) => s.group === groupName);
            if (groupServices.length === 0) return null;
            const groupHex = BIDANG_HEX_COLORS[groupName];

            return (
              <div key={groupName} className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: groupHex }}
                    />
                    <h2 className="text-xs sm:text-sm font-black text-[#0b1c30] uppercase tracking-wider">
                      {groupName} ({groupServices.length})
                    </h2>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 min-[1200px]:grid-cols-4 gap-2.5 sm:gap-3">
                  {groupServices.map((srv) => {
                    const isSelected = selectedService.type === srv.type;
                    const Icon = srv.icon;

                    return (
                      <button
                        key={srv.type}
                        type="button"
                        onClick={() => handleSelectService(srv)}
                        style={{
                          backgroundColor: isSelected ? groupHex : `${groupHex}10`,
                          borderColor: isSelected ? groupHex : `${groupHex}40`,
                          color: isSelected ? '#ffffff' : '#0b1c30',
                        }}
                        className={`p-3 sm:p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5 relative active:scale-98 ${
                          isSelected ? 'shadow-md' : 'hover:shadow-2xs'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div
                              className="p-2 rounded-xl shrink-0"
                              style={{
                                backgroundColor: isSelected ? 'rgba(255,255,255,0.2)' : '#ffffff',
                                color: isSelected ? '#ffffff' : groupHex,
                              }}
                            >
                              <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                            </div>

                            {isSelected ? (
                              <div
                                className="w-5 h-5 rounded-full bg-white flex items-center justify-center shadow-2xs shrink-0"
                                style={{ color: groupHex }}
                              >
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </div>
                            ) : (
                              <span
                                className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-white/90 border shrink-0"
                                style={{ borderColor: `${groupHex}40`, color: groupHex }}
                              >
                                {getServiceCardModeLabel(srv)}
                              </span>
                            )}
                          </div>

                          <h3
                            className={`text-xs sm:text-sm font-black mt-2.5 leading-snug line-clamp-2 ${
                              isSelected ? 'text-white' : 'text-[#0b1c30]'
                            }`}
                          >
                            {srv.label}
                          </h3>
                        </div>

                        <div
                          className="pt-2 border-t flex items-center justify-between text-[10px] sm:text-[11px] font-bold"
                          style={{
                            borderColor: isSelected ? 'rgba(255,255,255,0.25)' : `${groupHex}22`,
                          }}
                        >
                          <span style={{ color: isSelected ? 'rgba(255,255,255,0.88)' : '#3d4947' }}>
                            {getServiceCardModeLabel(srv)}
                          </span>
                          <span
                            className="font-extrabold"
                            style={{ color: isSelected ? '#ffffff' : groupHex }}
                          >
                            {isSelected ? '✓ Terpilih' : 'Pilih →'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="bg-white p-4 rounded-2xl border border-[#bcc9c6]/40 shadow-lg flex items-center justify-between gap-4 sticky bottom-20 z-20">
            <div>
              <p className="text-xs text-gray-500">Layanan yang dipilih:</p>
              <p className="text-sm font-black text-[#00685f]">{selectedService.label}</p>
            </div>

            <button
              type="button"
              onClick={() => setCurrentStep(isTanpaSiswa ? 3 : 2)}
              className="px-6 py-3 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-sm font-black flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer active:scale-95"
            >
              <span>
                {isTanpaSiswa
                  ? 'Lanjut Isi Kegiatan'
                  : selectedTargetScope === 'kelas'
                  ? 'Lanjut ke Langkah 2: Pilih Kelas'
                  : 'Lanjut ke Langkah 2: Pilih Siswa'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* LANGKAH 2: PILIH SISWA & MODE (Individu / Kelompok / Klasikal)             */}
      {/* ========================================================================= */}
      {currentStep === 2 && (
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* TAHAP 2 KHUSUS BIMBINGAN KLASIKAL (PILIH KELAS & PRESENSI KEHADIRAN) */}
          {isBimbinganKlasikalOnly ? (
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-5 animate-in fade-in duration-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-teal-100 text-teal-800">
                      Langkah 2: Data Kelas & Pelaksanaan
                    </span>
                    <span className="text-xs font-bold text-gray-500">Bimbingan Klasikal</span>
                  </div>
                  <h3 className="text-base sm:text-lg font-black text-[#0b1c30]">
                    Pilih Kelas & Presensi Kehadiran Siswa
                  </h3>
                  <p className="text-xs text-gray-500 font-medium">
                    Format bimbingan klasikal diselenggarakan tatap muka di ruang kelas untuk seluruh siswa rombel.
                  </p>
                </div>

                <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-right shrink-0">
                  <span className="text-[10px] font-bold text-teal-800 uppercase block">Rombel Terpilih:</span>
                  <span className="text-sm font-black text-[#00685f]">
                    Kelas {selectedClass || '-'} • {klasikalHadir} Hadir
                  </span>
                </div>
              </div>

              {/* 1. Pilih Kelas Asuhan */}
              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                  1. Pilih Kelas:
                </label>
                {availableClasses.length === 0 ? (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800">
                    Belum ada data kelas atau siswa di sekolah ini. Tambahkan siswa di menu Data Siswa atau buat kelas di Pengaturan Kelas.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {availableClasses.map((cls) => {
                      const isSelected = selectedClass === cls;
                      const countInClass = students.filter((s) => s.class === cls).length;

                      return (
                        <button
                          key={cls}
                          type="button"
                          onClick={() => handleSelectKlasikalClass(cls)}
                          className={`p-3 rounded-xl border-2 text-center transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-[#00685f] text-white border-[#00685f] shadow-xs ring-2 ring-[#00685f]/30 font-black scale-102'
                              : 'bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-800'
                          }`}
                        >
                          <p className="text-sm font-black">{cls}</p>
                          <p className={`text-[10px] mt-0.5 ${isSelected ? 'text-teal-100' : 'text-gray-500'}`}>
                            {countInClass} Siswa
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 2. Jumlah Siswa Hadir & Tidak Hadir */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-1.5">
                  <label className="text-xs font-black text-emerald-950 uppercase tracking-wider flex items-center justify-between">
                    <span>2. Jumlah Siswa Hadir:</span>
                    <span className="text-[10px] text-emerald-700 font-bold bg-white px-2 py-0.5 rounded border border-emerald-300">
                      Tatap Muka
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={klasikalHadir}
                      onChange={(e) => setKlasikalHadir(Number(e.target.value))}
                      className="w-full bg-white border-2 border-emerald-300 focus:border-[#00685f] rounded-xl p-2.5 text-sm font-black text-[#0b1c30] focus:outline-none"
                    />
                    <span className="text-xs font-bold text-emerald-900 whitespace-nowrap">Siswa</span>
                  </div>
                  <p className="text-[11px] text-emerald-800 font-medium">
                    *Jumlah siswa yang hadir mengikuti layanan bimbingan klasikal hari ini.
                  </p>
                </div>

                <div className="p-4 bg-rose-50/70 border border-rose-200 rounded-2xl space-y-1.5">
                  <label className="text-xs font-black text-rose-950 uppercase tracking-wider flex items-center justify-between">
                    <span>3. Jumlah Siswa Tidak Hadir:</span>
                    <span className="text-[10px] text-rose-700 font-bold bg-white px-2 py-0.5 rounded border border-rose-300">
                      Sakit / Izin / Alpa
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={klasikalTidakHadir}
                      onChange={(e) => setKlasikalTidakHadir(Number(e.target.value))}
                      className="w-full bg-white border-2 border-rose-300 focus:border-[#00685f] rounded-xl p-2.5 text-sm font-black text-[#0b1c30] focus:outline-none"
                    />
                    <span className="text-xs font-bold text-rose-900 whitespace-nowrap">Siswa</span>
                  </div>
                  <p className="text-[11px] text-rose-800 font-medium">
                    *Siswa berhalangan akan dipantau melalui jurnal kelas atau konseling lanjutan.
                  </p>
                </div>
              </div>

              {/* 3. Waktu & Tempat: Tanggal, Jam Ke-, Tempat */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1">
                {/* Tanggal */}
                <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-xl space-y-1">
                  <label className="text-[10px] uppercase font-bold text-gray-500 block">
                    Tanggal Pelaksanaan:
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full bg-white border border-gray-300 rounded-lg p-2 text-xs font-black text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                  />
                </div>

                {/* Jam Ke- */}
                <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-xl space-y-1">
                  <label className="text-[10px] uppercase font-bold text-gray-500 block">
                    Jam Ke- (Jam Pelajaran):
                  </label>
                  <input
                    type="text"
                    value={klasikalJamKe}
                    onChange={(e) => setKlasikalJamKe(e.target.value)}
                    placeholder="Contoh: Jam Ke- 1 - 2"
                    className="w-full bg-white border border-gray-300 rounded-lg p-2 text-xs font-black text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                  />
                  <div className="flex flex-wrap gap-1 pt-1">
                    {['Jam Ke- 1-2', 'Jam Ke- 3-4', 'Jam Ke- 5-6'].map((jk) => (
                      <button
                        key={jk}
                        type="button"
                        onClick={() => setKlasikalJamKe(jk)}
                        className="text-[9px] font-bold px-1.5 py-0.5 bg-white border border-gray-200 rounded text-gray-600 hover:border-[#00685f] cursor-pointer"
                      >
                        {jk.replace('Jam Ke- ', '')}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tempat */}
                <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-xl space-y-1">
                  <label className="text-[10px] uppercase font-bold text-gray-500 block">
                    Tempat Pelaksanaan:
                  </label>
                  <input
                    type="text"
                    value={klasikalTempat}
                    onChange={(e) => setKlasikalTempat(e.target.value)}
                    placeholder="Contoh: Ruang Kelas 8A"
                    className="w-full bg-white border border-gray-300 rounded-lg p-2 text-xs font-black text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                  />
                  <div className="flex flex-wrap gap-1 pt-1">
                    {[selectedClass ? `Ruang Kelas ${selectedClass}` : 'Ruang Kelas', 'Ruang Multimedia', 'Aula'].map((tmp) => (
                      <button
                        key={tmp}
                        type="button"
                        onClick={() => setKlasikalTempat(tmp)}
                        className="text-[9px] font-bold px-1.5 py-0.5 bg-white border border-gray-200 rounded text-gray-600 hover:border-[#00685f] cursor-pointer truncate max-w-[110px]"
                      >
                        {tmp}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : isHomeVisitOnly ? (
            /* ========================================================================= */
            /* TAHAP 2 KHUSUS HOME VISIT (PILIH 1 SISWA & RENCANA KUNJUNGAN RUMAH)       */
            /* ========================================================================= */
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-5 animate-in fade-in duration-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800">
                      Langkah 2: Data Siswa & Rencana Kunjungan
                    </span>
                    <span className="text-xs font-bold text-gray-500">Home Visit (Kunjungan Rumah)</span>
                  </div>
                  <h3 className="text-base sm:text-lg font-black text-[#0b1c30]">
                    Pilih 1 Siswa & Rencana Kunjungan Rumah
                  </h3>
                  <p className="text-xs text-gray-500 font-medium">
                    Pilih 1 siswa yang akan dikunjungi tempat tinggalnya. Data alamat dan orang tua akan terisi otomatis dan dapat disesuaikan.
                  </p>
                </div>

                {selectedStudents.length > 0 && (
                  <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-right shrink-0">
                    <span className="text-[10px] font-bold text-teal-800 uppercase block">Siswa Terpilih:</span>
                    <span className="text-sm font-black text-[#00685f]">
                      {selectedStudents[0].name} ({selectedStudents[0].class})
                    </span>
                  </div>
                )}
              </div>

              {/* 1. Pilih 1 Siswa */}
              {selectedStudents.length === 0 ? (
                <div className="space-y-3">
                  <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block">
                    1. Cari & Pilih 1 Siswa yang Akan Dikunjungi:
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={studentSearchTerm}
                      onChange={(e) => setStudentSearchTerm(e.target.value)}
                      placeholder="Ketik nama atau kelas siswa (misal: Ahmad, 8C)..."
                      className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                    {filteredStudents.slice(0, 10).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setSelectedStudents([st]);
                          setMode('Individu');
                          setHomeVisitAlamat(`RT 02 / RW 04, Kediaman Siswa ${st.name}, Susukan`);
                          const pName = `Bapak / Ibu Wali dari ${st.name}`;
                          setHomeVisitNamaOrtu(pName);
                          setHomeVisitTtdOrtu(pName);
                          const rawStNisn = String(st.nisn || st.nis || '').trim();
                          const nisDigits = rawStNisn ? rawStNisn.replace(/\D/g, '').slice(-4) : '2489';
                          setHomeVisitNoHpOrtu(`0812-34${nisDigits}-7890`);
                        }}
                        className="p-3 rounded-xl border border-gray-200 bg-gray-50/70 hover:bg-teal-50 hover:border-teal-300 transition-all text-left flex items-center justify-between cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-teal-100 text-teal-800 font-black text-xs flex items-center justify-center shrink-0">
                            {st.initials || st.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <p className="text-xs font-black text-[#0b1c30]">{st.name}</p>
                            <p className="text-[10px] text-gray-500 font-semibold">Kelas {st.class} • NISN: {st.nisn || st.nis || '-'}</p>
                          </div>
                        </div>
                        <span className="text-xs font-bold text-[#00685f]">Pilih →</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-4 bg-teal-50/80 border border-teal-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-[#00685f] text-white font-black text-sm flex items-center justify-center shadow-xs shrink-0">
                      {selectedStudents[0].initials || selectedStudents[0].name.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <span className="text-[10px] font-black uppercase text-teal-800 bg-white px-2 py-0.5 rounded border border-teal-200">
                        Siswa Terpilih untuk Home Visit
                      </span>
                      <h4 className="text-base font-black text-[#0b1c30] mt-0.5">{selectedStudents[0].name}</h4>
                      <p className="text-xs text-gray-600 font-medium">Kelas {selectedStudents[0].class} • NISN: {selectedStudents[0].nisn || selectedStudents[0].nis || '-'}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedStudents([])}
                    className="px-3.5 py-1.5 bg-white hover:bg-gray-100 text-gray-700 border border-gray-300 rounded-xl text-xs font-black transition-colors cursor-pointer self-start sm:self-auto"
                  >
                    Ganti Siswa
                  </button>
                </div>
              )}

              {/* 2. Data Otomatis Muncul (Bisa Diedit Langsung) */}
              <div className="space-y-3 pt-1">
                <div>
                  <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider flex items-center gap-1.5 mb-1.5">
                    <MapPin className="w-3.5 h-3.5 text-rose-600" />
                    <span>Alamat Lengkap Siswa:</span>
                  </label>
                  <input
                    type="text"
                    value={homeVisitAlamat}
                    onChange={(e) => setHomeVisitAlamat(e.target.value)}
                    placeholder="Alamat lengkap tempat tinggal siswa..."
                    className="w-full p-3 bg-gray-50 border border-gray-300 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider flex items-center gap-1.5 mb-1.5">
                      <User className="w-3.5 h-3.5 text-[#143B9E]" />
                      <span>Nama Orang Tua / Wali:</span>
                    </label>
                    <input
                      type="text"
                      value={homeVisitNamaOrtu}
                      onChange={(e) => {
                        setHomeVisitNamaOrtu(e.target.value);
                        if (!homeVisitTtdOrtu) setHomeVisitTtdOrtu(e.target.value);
                      }}
                      placeholder="Nama orang tua atau wali..."
                      className="w-full p-3 bg-gray-50 border border-gray-300 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider flex items-center gap-1.5 mb-1.5">
                      <Phone className="w-3.5 h-3.5 text-emerald-600" />
                      <span>No HP / WhatsApp Orang Tua:</span>
                    </label>
                    <input
                      type="text"
                      value={homeVisitNoHpOrtu}
                      onChange={(e) => setHomeVisitNoHpOrtu(e.target.value)}
                      placeholder="08xxxxxxxxxx"
                      className="w-full p-3 bg-gray-50 border border-gray-300 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* 3. Input Rencana Kunjungan */}
              <div className="pt-2 border-t border-gray-100 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Tanggal Kunjungan */}
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl space-y-1">
                    <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-[#00685f]" />
                      <span>Tanggal Kunjungan:</span>
                    </label>
                    <input
                      type="date"
                      value={homeVisitTanggal}
                      onChange={(e) => setHomeVisitTanggal(e.target.value)}
                      className="w-full bg-white border border-gray-300 rounded-lg p-2 text-xs font-black text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                    />
                  </div>

                  {/* Jam Berangkat */}
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl space-y-1">
                    <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#00685f]" />
                      <span>Jam Berangkat:</span>
                    </label>
                    <input
                      type="text"
                      value={homeVisitJamBerangkat}
                      onChange={(e) => setHomeVisitJamBerangkat(e.target.value)}
                      placeholder="Contoh: 09:00 WIB"
                      className="w-full bg-white border border-gray-300 rounded-lg p-2 text-xs font-black text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                    />
                    <div className="flex flex-wrap gap-1 pt-1">
                      {['08:30 WIB', '09:00 WIB', '10:00 WIB', '13:00 WIB'].map((jb) => (
                        <button
                          key={jb}
                          type="button"
                          onClick={() => setHomeVisitJamBerangkat(jb)}
                          className="text-[9px] font-bold px-1.5 py-0.5 bg-white border border-gray-200 rounded text-gray-600 hover:border-[#00685f] cursor-pointer"
                        >
                          {jb}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Petugas */}
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl space-y-1">
                    <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                      <Users className="w-3 h-3 text-[#00685f]" />
                      <span>Petugas Kunjungan:</span>
                    </label>
                    <input
                      type="text"
                      value={homeVisitPetugas}
                      onChange={(e) => setHomeVisitPetugas(e.target.value)}
                      placeholder="Guru BK + Wali Kelas"
                      className="w-full bg-white border border-gray-300 rounded-lg p-2 text-xs font-black text-[#0b1c30] focus:outline-none focus:border-[#00685f]"
                    />
                    <div className="flex flex-wrap gap-1 pt-1">
                      {['Guru BK + Wali Kelas', 'Guru BK Saja', 'Guru BK + Tim Disiplin'].map((pt) => (
                        <button
                          key={pt}
                          type="button"
                          onClick={() => setHomeVisitPetugas(pt)}
                          className="text-[9px] font-bold px-1.5 py-0.5 bg-white border border-gray-200 rounded text-gray-600 hover:border-[#00685f] cursor-pointer truncate max-w-[120px]"
                        >
                          {pt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Tujuan Kunjungan */}
                <div>
                  <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                    Tujuan Kunjungan Rumah (Klik 1):
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(['Absen Lama', 'Masalah Perilaku', 'Tindak Lanjut Konseling', 'Masalah Ekonomi', 'Lainnya'] as const).map((tj) => {
                      const isSelected = homeVisitTujuan === tj;
                      return (
                        <button
                          key={tj}
                          type="button"
                          onClick={() => setHomeVisitTujuan(tj)}
                          className={`p-3 rounded-xl border-2 text-center text-xs font-black transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-[#00685f] text-white border-[#00685f] shadow-xs'
                              : 'bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-700'
                          }`}
                        >
                          {tj}
                        </button>
                      );
                    })}
                  </div>

                  {homeVisitTujuan === 'Lainnya' && (
                    <div className="mt-2.5">
                      <input
                        type="text"
                        value={homeVisitTujuanCustom}
                        onChange={(e) => setHomeVisitTujuanCustom(e.target.value)}
                        placeholder="Ketik tujuan khusus kunjungan rumah..."
                        className="w-full p-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-4">
            
            <div>
              <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                Pilih Format / Mode Layanan:
              </label>
              <div className="grid grid-cols-3 gap-2 p-1.5 bg-gray-100 rounded-2xl border border-[#bcc9c6]/30">
                {(['Individu', 'Kelompok', 'Klasikal'] as const).map((m) => {
                  const isActive = mode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setMode(m);
                        if (m === 'Klasikal' && selectedClass) {
                          handleSelectAllStudentsInClass(selectedClass);
                        }
                      }}
                      className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        isActive
                          ? 'bg-[#00685f] text-white shadow-xs'
                          : 'text-[#3d4947] hover:bg-gray-200/60'
                      }`}
                    >
                      {m === 'Individu' && <User className="w-4 h-4" />}
                      {m === 'Kelompok' && <Users className="w-4 h-4" />}
                      {m === 'Klasikal' && <BookOpen className="w-4 h-4" />}
                      <span>{m}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sub-mode 1: INDIVIDU */}
            {mode === 'Individu' && (
              <div className="space-y-4 pt-2">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1.5">
                    Cari Nama Siswa:
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={studentSearchTerm}
                      onChange={(e) => setStudentSearchTerm(e.target.value)}
                      placeholder="Ketik nama siswa atau kelas (misal: Ahmad, 8C)..."
                      className="w-full pl-10 pr-4 py-3 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-bold focus:bg-white focus:outline-none"
                    />
                  </div>

                  {studentSearchTerm.trim() && (
                    <div className="mt-2 p-2 bg-white rounded-xl border border-gray-200 shadow-lg max-h-56 overflow-y-auto space-y-1">
                      {filteredStudents.length > 0 ? (
                        filteredStudents.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => {
                              setSelectedStudents([st]);
                              setStudentSearchTerm('');
                            }}
                            className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-[#e6f4f1] text-left cursor-pointer group"
                          >
                            <div className="flex items-center gap-2.5">
                              <div className="w-7 h-7 rounded-lg bg-[#00685f]/10 text-[#00685f] flex items-center justify-center font-bold text-xs">
                                {st.initials || st.name.charAt(0)}
                              </div>
                              <div>
                                <p className="text-xs font-black text-[#0b1c30] group-hover:text-[#00685f]">{st.name}</p>
                                <p className="text-[10px] text-gray-500">Kelas {st.class} {(st.nisn || st.nis) ? `• NISN: ${st.nisn || st.nis}` : ''}</p>
                              </div>
                            </div>
                            <span className="text-xs font-bold text-[#00685f]">Pilih Siswa →</span>
                          </button>
                        ))
                      ) : (
                        <p className="p-3 text-center text-xs text-gray-500">Siswa tidak ditemukan.</p>
                      )}
                    </div>
                  )}
                </div>

                {selectedStudents.length > 0 && (
                  <div className="p-4 bg-[#e6f4f1] border-2 border-[#00685f] rounded-2xl flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#00685f] text-white flex items-center justify-center font-black text-sm shrink-0">
                        {selectedStudents[0].initials || selectedStudents[0].name.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-black text-[#0b1c30] truncate">{selectedStudents[0].name}</p>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-white text-[#00685f] border border-[#00685f]/30">
                            Kelas {selectedStudents[0].class}
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 mt-0.5">
                          NISN: {selectedStudents[0].nisn || selectedStudents[0].nis || '-'} • Poin Kasus: {selectedStudents[0].violationPoints || 0}
                        </p>
                      </div>
                    </div>
                    <span className="px-3 py-1 bg-white text-emerald-800 border border-emerald-300 rounded-lg text-xs font-black shrink-0">
                      ✓ Terpilih
                    </span>
                  </div>
                )}

                <div className="space-y-2 pt-2 border-t border-gray-100">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <span className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                      Tombol Cepat: Kasus Perlu Tindak Lanjut
                    </span>
                  </div>
                  <p className="text-xs text-gray-500">
                    Siswa dengan catatan pelanggaran aktif atau poin kedisiplinan yang perlu segera dikonseling:
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {quickCases.map((item) => {
                      const isSelected = selectedStudents[0]?.id === item.student.id;
                      return (
                        <button
                          key={item.student.id}
                          type="button"
                          onClick={() => setSelectedStudents([item.student])}
                          className={`p-3 rounded-xl border-2 text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'bg-amber-100/80 border-amber-500 shadow-xs ring-2 ring-amber-300'
                              : 'bg-amber-50/50 hover:bg-amber-50 border-amber-200'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center font-bold text-xs shrink-0">
                              {item.student.initials || item.student.name.charAt(0)}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-black text-[#0b1c30] truncate">{item.student.name}</p>
                              <p className="text-[10px] text-amber-800 truncate">
                                Kelas {item.student.class} • {item.reason}
                              </p>
                            </div>
                          </div>

                          <span className={`text-[11px] font-black shrink-0 px-2 py-0.5 rounded-md ${
                            isSelected ? 'bg-amber-600 text-white' : 'bg-white border border-amber-300 text-amber-800'
                          }`}>
                            {isSelected ? '✓ Terpilih' : '+ Pilih'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Sub-mode 2: KELOMPOK */}
            {mode === 'Kelompok' && (
              <div className="space-y-4 pt-2">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1.5">
                    Cari & Tambah Anggota Kelompok:
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={studentSearchTerm}
                      onChange={(e) => setStudentSearchTerm(e.target.value)}
                      placeholder="Ketik nama siswa untuk menambah ke kelompok..."
                      className="w-full pl-10 pr-4 py-3 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-bold focus:bg-white focus:outline-none"
                    />
                  </div>

                  {studentSearchTerm.trim() && (
                    <div className="mt-2 p-2 bg-white rounded-xl border border-gray-200 shadow-lg max-h-56 overflow-y-auto space-y-1">
                      {filteredStudents.map((st) => {
                        const isAdded = selectedStudents.some((s) => s.id === st.id);
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => handleToggleStudent(st)}
                            className={`w-full flex items-center justify-between p-2.5 rounded-lg text-left cursor-pointer ${
                              isAdded ? 'bg-emerald-50 text-emerald-900' : 'hover:bg-gray-100'
                            }`}
                          >
                            <p className="text-xs font-bold">{st.name} (Kelas {st.class})</p>
                            <span className="text-xs font-black text-[#00685f]">
                              {isAdded ? '✓ Ditambahkan' : '+ Tambah'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-gray-700">
                      Daftar Anggota Kelompok Terpilih ({selectedStudents.length} Siswa):
                    </span>
                    {selectedStudents.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedStudents([])}
                        className="text-xs font-bold text-red-600 hover:underline"
                      >
                        Batal Pilih Semua
                      </button>
                    )}
                  </div>

                  {selectedStudents.length > 0 ? (
                    <div className="flex flex-wrap gap-2 p-3 bg-gray-50 rounded-xl border border-gray-200 min-h-[60px]">
                      {selectedStudents.map((st) => (
                        <span
                          key={st.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#00685f]/30 text-[#00685f] rounded-xl text-xs font-black shadow-2xs"
                        >
                          <span>{st.name} ({st.class})</span>
                          <button
                            type="button"
                            onClick={() => handleToggleStudent(st)}
                            className="p-0.5 hover:bg-gray-200 rounded-full cursor-pointer text-gray-500 hover:text-red-600"
                            title="Hapus dari kelompok"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="p-4 text-center text-xs text-gray-500 border border-dashed rounded-xl bg-gray-50">
                      Belum ada siswa yang ditambahkan ke kelompok. Gunakan kolom pencarian di atas untuk memilih siswa.
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Sub-mode 3: KLASIKAL */}
            {mode === 'Klasikal' && (
              <div className="space-y-4 pt-2">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1.5">
                    Pilih Kelas Asuhan:
                  </label>
                  {availableClasses.length === 0 ? (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800">
                      Belum ada data kelas atau siswa di sekolah ini.
                    </div>
                  ) : (
                    <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                      {availableClasses.map((cls) => {
                        const isSelected = selectedClass === cls;
                        const countInClass = students.filter((s) => s.class === cls).length;

                        return (
                          <button
                            key={cls}
                            type="button"
                            onClick={() => {
                              setSelectedClass(cls);
                              handleSelectAllStudentsInClass(cls);
                            }}
                            className={`p-2.5 rounded-xl border-2 text-center transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-[#00685f] text-white border-[#00685f] shadow-xs ring-2 ring-[#00685f]/30'
                                : 'bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-800'
                            }`}
                          >
                            <p className="text-sm font-black">{cls}</p>
                            <p className="text-[10px] opacity-80">{countInClass} Siswa</p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="p-4 bg-teal-50 border border-teal-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-teal-800">Kelas Aktif: Kelas {selectedClass || '-'}</p>
                    <p className="text-sm font-black text-teal-950 mt-0.5">
                      {selectedStudents.length} siswa akan otomatis tercatat pada layanan klasikal ini
                    </p>
                  </div>

                  {availableClasses.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleSelectAllStudentsInClass(selectedClass || availableClasses[0])}
                      className="px-4 py-2 bg-[#00685f] hover:bg-[#005049] text-white text-xs font-black rounded-xl shadow-xs cursor-pointer active:scale-95"
                    >
                      Tambah Seluruh Siswa 1 Kelas ✓
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          )}

          <div className="bg-white p-4 rounded-2xl border border-[#bcc9c6]/40 shadow-lg flex items-center justify-between gap-3 sticky bottom-20 z-20">
            <button
              type="button"
              onClick={() => setCurrentStep(1)}
              className="px-5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke Langkah 1</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!isTanpaSiswa && selectedStudents.length === 0 && !isFormMediasi) {
                  showToast(
                    selectedTargetScope === 'kelas'
                      ? '⚠️ Silakan pilih kelas terlebih dahulu.'
                      : '⚠️ Silakan pilih minimal 1 siswa terlebih dahulu.',
                    'warning'
                  );
                  return;
                }
                setCurrentStep(3);
              }}
              className="px-6 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer active:scale-95"
            >
              <span>{isBimbinganKlasikalOnly ? 'Lanjut ke Langkah 3: Form RPL & Pelaksanaan' : 'Lanjut ke Langkah 3: Form Layanan'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* LANGKAH 3: FORM SESUAI LAYANAN + DIBANTU META AI                          */}
      {/* ========================================================================= */}
      {currentStep === 3 && (
        <div className="space-y-5 animate-in fade-in duration-200">
          
          {/* Metadata Tanggal, Jam, dan Status untuk Layanan Non-Konseling, Non-Klasikal & Non-HomeVisit */}
          {!isFormKonselingIndividual && !isBimbinganKlasikalOnly && !isHomeVisitOnly && (
            <div className="bg-white p-4 rounded-2xl border border-[#bcc9c6]/40 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-teal-50 text-[#00685f]">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-gray-500">Tanggal:</span>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="font-black text-[#0b1c30] block bg-transparent border-b border-gray-300 focus:outline-none focus:border-[#00685f]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-teal-50 text-[#00685f]">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-gray-500">Jam:</span>
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="font-black text-[#0b1c30] block bg-transparent border-b border-gray-300 focus:outline-none focus:border-[#00685f]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[10px] uppercase font-bold text-gray-500">Status:</span>
                <div className="flex rounded-xl bg-gray-100 p-1 border">
                  {(['Selesai', 'Terjadwal'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatus(st)}
                      className={`px-3 py-1 rounded-lg text-xs font-black transition-all cursor-pointer ${
                        status === st ? 'bg-[#00685f] text-white shadow-2xs' : 'text-gray-600'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* 1. FORM KONSELING INDIVIDUAL (BLOK A-D TERSTANDAR)        */}
          {/* ========================================================= */}
          {isFormKonselingIndividual && (
            <div className="space-y-4">
              <StandardBlokAIdentitas
                sasaranLabel={studentDisplayText}
                sasaranSubLabel="Layanan Konseling Individual • Standar Kode Etik Kerahasiaan ABKIN"
                counselorName={activeCounselorInfo.name}
                counselorNip={activeCounselorInfo.nip}
                date={date}
                onDateChange={setDate}
                time={time}
                onTimeChange={setTime}
                tempat={stdTempat || counselingTempat}
                onTempatChange={(v) => {
                  setStdTempat(v);
                  setCounselingTempat(v);
                }}
                pertemuanKe={stdPertemuanKe}
                onPertemuanKeChange={(n) => {
                  setStdPertemuanKe(n);
                  setCounselingPertemuanKe(n);
                }}
                sifatLayanan={stdSifatLayanan}
                onSifatLayananChange={(sf) => {
                  setStdSifatLayanan(sf);
                  setCounselingSifat(sf === 'Baru' ? 'Sukarela' : 'Rujukan');
                }}
                extraBadge="Konseling Individual"
              />

              <StandardBlokBKonteks value={stdBlokB} onChange={setStdBlokB} />

              {/* BLOK C: ISI KHAS KONSELING INDIVIDUAL */}
              <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 shadow-xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between bg-[#f8faf9]/70">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-teal-100 text-[#00685f] font-black flex items-center justify-center text-sm shadow-2xs">
                      C
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-[#0b1c30]">
                        Blok C - Isi Khas Konseling Individual
                      </h4>
                      <p className="text-[11px] text-gray-500 font-medium">
                        Uraian masalah, proses pendekatan, respon konseli, dan kategori capaian sesi.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                        Uraian Masalah / Cerita Konseli:
                      </label>
                      <button
                        type="button"
                        disabled={isPolishingBlokC}
                        onClick={() =>
                          handlePolishBlokCText(
                            'individual',
                            counselingUseAiStory && counselingAiPolishedStory
                              ? counselingAiPolishedStory
                              : counselingRawStory,
                            (text) => {
                              setCounselingAiPolishedStory(text);
                              setCounselingUseAiStory(true);
                            }
                          )
                        }
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold cursor-pointer disabled:opacity-60 shadow-[2px_2px_0px_#141418] transition-colors"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Rapikan Catatan</span>
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={
                        counselingUseAiStory && counselingAiPolishedStory
                          ? counselingAiPolishedStory
                          : counselingRawStory
                      }
                      onChange={(e) => {
                        if (counselingUseAiStory) setCounselingAiPolishedStory(e.target.value);
                        else setCounselingRawStory(e.target.value);
                      }}
                      placeholder="Tuliskan inti cerita/keluhan konseli (contoh: sering begadang main game, mengantuk di kelas)..."
                      className="w-full p-3 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                        Proses &amp; Pendekatan Konseling:
                      </label>
                      <input
                        type="text"
                        value={indivProsesPendekatan}
                        onChange={(e) => setIndivProsesPendekatan(e.target.value)}
                        placeholder="Contoh: SFBC, Active Listening, Behavior Contract"
                        className="w-full px-3 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                        Respon Konseli Saat Sesi:
                      </label>
                      <input
                        type="text"
                        value={indivResponSiswa || counselingDinamika}
                        onChange={(e) => {
                          setIndivResponSiswa(e.target.value);
                          setCounselingDinamika(e.target.value);
                        }}
                        placeholder="Contoh: Awalnya malu lalu terbuka dan bersedia berubah"
                        className="w-full px-3 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                      Pencapaian Hasil Konseling:
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {(
                        [
                          'Paham Masalah',
                          'Temukan Solusi',
                          'Komitmen Perubahan',
                          'Perlu Lanjut',
                          'Dirujuk',
                        ] as const
                      ).map((res) => {
                        const selected = counselingHasilKategori === res;
                        return (
                          <button
                            key={res}
                            type="button"
                            onClick={() => setCounselingHasilKategori(res)}
                            className={`p-2.5 rounded-xl border-2 text-center text-xs font-black transition-all cursor-pointer ${
                              selected
                                ? 'bg-[#00685f] text-white border-[#00685f] shadow-2xs'
                                : 'bg-gray-50 text-[#0b1c30] border-gray-200 hover:bg-gray-100'
                            }`}
                          >
                            {res === 'Komitmen Perubahan' ? 'Komitmen' : res}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    onClick={() => setCounselingAgreedConfidentiality(!counselingAgreedConfidentiality)}
                    className={`p-3 rounded-xl border flex items-center gap-2.5 cursor-pointer text-xs ${
                      counselingAgreedConfidentiality
                        ? 'bg-teal-50/70 border-teal-300 text-teal-950'
                        : 'bg-gray-50 border-gray-200 text-gray-600'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4 text-[#00685f] shrink-0" />
                    <span className="font-bold">
                      Asas Kerahasiaan ABKIN: Data sesi ini dijaga kerahasiaannya oleh {activeCounselorInfo.name}.
                    </span>
                  </div>
                </div>
              </div>

              <StandardBlokDTindakLanjut
                value={stdBlokD}
                onChange={setStdBlokD}
                aiRecommendation={currentContextualAiText}
                isGeneratingAi={isGeneratingStdAi}
                onGenerateAiRecommendation={handleRefreshContextualAi}
                assistantContext={sharedAssistantContext}
                students={students}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleFinalSubmit}
                  className="w-full min-h-[48px] py-3.5 px-5 bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] rounded-xl font-black text-sm flex items-center justify-center gap-2.5 shadow-[3px_3px_0px_#141418] transition-all cursor-pointer"
                >
                  <CheckCircle2 className="w-5 h-5 text-white" />
                  <span>Simpan Laporan Resmi</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadKonselingIndividualPdf}
                  className="w-full py-3.5 px-5 bg-white hover:bg-teal-50 text-[#00685f] border-2 border-[#00685f] rounded-xl font-black text-sm flex items-center justify-center gap-2.5 shadow-xs transition-all cursor-pointer active:scale-98"
                >
                  <Download className="w-4 h-4 text-[#00685f]" />
                  <span>Download PDF Laporan Ini</span>
                </button>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* 2. FORM BIMBINGAN KLASIKAL STANDAR RPL & PELAKSANAAN BK   */}
          {/* ========================================================= */}
          {isBimbinganKlasikalOnly && (
            <div className="space-y-4">
              {/* Peringatan Khas Klasikal (Wajib Jelas di Atas) */}
              <div className="p-4 bg-amber-50 border-2 border-amber-300 rounded-2xl flex items-start gap-3 shadow-2xs">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs sm:text-sm font-black text-amber-950">
                    Ini layanan klasikal, interpretasi untuk dinamika kelas, bukan 1 siswa.
                  </p>
                  <p className="text-[11px] text-amber-800 font-medium mt-0.5">
                    Evaluasi Bimbingan Klasikal menilai ketercapaian tujuan kelas, partisipasi kelas, kesesuaian metode, dan kesiapan tindak lanjut (tanpa skor keterbukaan/perilaku individual).
                  </p>
                </div>
              </div>

              {/* BLOK A: IDENTITAS */}
              <StandardBlokAIdentitas
                sasaranLabel={`Kelas ${selectedClass || '-'} (${klasikalHadir}/${klasikalTotalSiswa} Siswa)`}
                sasaranSubLabel="Layanan Bimbingan Klasikal • Dinamika Rombongan Belajar"
                counselorName={activeCounselorInfo.name}
                counselorNip={activeCounselorInfo.nip}
                date={date}
                onDateChange={setDate}
                time={time}
                onTimeChange={setTime}
                tempat={stdTempat || klasikalTempat}
                onTempatChange={(v) => {
                  setStdTempat(v);
                  setKlasikalTempat(v);
                }}
                pertemuanKe={stdPertemuanKe}
                onPertemuanKeChange={setStdPertemuanKe}
                sifatLayanan={stdSifatLayanan}
                onSifatLayananChange={setStdSifatLayanan}
                extraBadge="Bimbingan Klasikal"
              />

              {/* BLOK B: KONTEKS TERSTANDAR */}
              <StandardBlokBKonteks value={stdBlokB} onChange={setStdBlokB} />

              {/* BLOK C: ISI KHAS BIMBINGAN KLASIKAL */}
              <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 shadow-xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between bg-[#f8faf9]/70">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-[#E8F0FF] text-[#141418] font-black flex items-center justify-center text-sm">
                      C
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-[#0b1c30]">
                        Blok C - Isi Khas Bimbingan Klasikal (Dinamika Kelas)
                      </h4>
                      <p className="text-[11px] text-gray-500 font-medium">
                        Kelas, kehadiran rombel, topik klasikal, dinamika kelas, dan contoh respon siswa di kelas.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                        Kelas Sasaran:
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {availableClasses.slice(0, 8).map((cls) => (
                          <button
                            key={cls}
                            type="button"
                            onClick={() => handleSelectKlasikalClass(cls)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-black border transition-all cursor-pointer ${
                              selectedClass === cls
                                ? 'bg-[#00685f] text-white border-[#00685f]'
                                : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                            }`}
                          >
                            {cls}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                        Jumlah Siswa Hadir:
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={klasikalHadir}
                        onChange={(e) => setKlasikalHadir(Number(e.target.value))}
                        className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-black text-[#0b1c30]"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                        Total Siswa Rombel:
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={klasikalTotalSiswa}
                        onChange={(e) => setKlasikalTotalSiswa(Number(e.target.value))}
                        className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-black text-[#0b1c30]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                        Topik Klasikal:
                      </label>
                      <button
                        type="button"
                        onClick={handleBuatkanTujuanDariTopik}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold cursor-pointer shadow-[2px_2px_0px_#141418] transition-colors"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Buatkan Tujuan RPL</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {MATERI_KLASIKAL_OPTIONS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setKlasikalTopik(m);
                            setKlasikalMateri(m);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                            klasikalTopik === m
                              ? 'bg-teal-50 border-[#00685f] text-[#00685f]'
                              : 'bg-gray-50 border-gray-200 text-gray-600'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={klasikalTopik}
                      onChange={(e) => {
                        setKlasikalTopik(e.target.value);
                        setKlasikalMateri(e.target.value);
                      }}
                      placeholder="Tulis topik bimbingan klasikal..."
                      className="w-full px-3 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                      Dinamika Kelas:
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['Aktif', 'Pasif', 'Gaduh'] as const).map((din) => (
                        <button
                          key={din}
                          type="button"
                          onClick={() => setKlasikalDinamikaKelas(din)}
                          className={`py-2.5 px-3 rounded-xl border text-xs font-black transition-all cursor-pointer ${
                            klasikalDinamikaKelas === din
                              ? 'bg-[#00685f] text-white border-[#00685f] shadow-2xs'
                              : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                          }`}
                        >
                          {din}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                        Contoh Respon Siswa di Kelas (1 kalimat):
                      </label>
                      <button
                        type="button"
                        disabled={isPolishingBlokC}
                        onClick={() =>
                          handlePolishBlokCText('klasikal', klasikalResponSiswa, setKlasikalResponSiswa)
                        }
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold cursor-pointer shadow-[2px_2px_0px_#141418] transition-colors"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Rapikan Catatan</span>
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={klasikalResponSiswa}
                      onChange={(e) => setKlasikalResponSiswa(e.target.value)}
                      placeholder="Contoh: Mayoritas siswa antusias berdiskusi studi kasus, namun 2 barisan belakang masih pasif."
                      className="w-full p-3 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                    />
                  </div>
                </div>
              </div>

              {/* BLOK D: KESEPAKATAN & TINDAK LANJUT */}
              <StandardBlokDTindakLanjut
                value={stdBlokD}
                onChange={setStdBlokD}
                aiRecommendation={currentContextualAiText}
                isGeneratingAi={isGeneratingStdAi}
                onGenerateAiRecommendation={handleRefreshContextualAi}
                assistantContext={sharedAssistantContext}
                students={students}
              />

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={handleDownloadKlasikalPdf}
                  className="w-full sm:w-auto py-3 px-5 bg-white hover:bg-teal-50 text-[#00685f] border-2 border-[#00685f] rounded-xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#00685f]" />
                  <span>Simpan & Download PDF RPL</span>
                </button>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* 2B. FORM INFORMASI / ORIENTASI (LAINNYA)                   */}
          {/* ========================================================= */}
          {!isBimbinganKlasikalOnly && isFormBimbinganKlasikal && (
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-4">
              {/* Materi: Pilihan Tombol */}
              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                  Materi Bimbingan:
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {MATERI_KLASIKAL_OPTIONS.map((m) => {
                    const isSelected = klasikalMateri === m && !klasikalCustomMateri;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setKlasikalMateri(m);
                          setKlasikalCustomMateri('');
                        }}
                        className={`p-3 rounded-xl border-2 text-center text-xs font-black transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#00685f] text-white border-[#00685f] shadow-xs'
                            : 'bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-700'
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-2">
                  <input
                    type="text"
                    value={klasikalCustomMateri}
                    onChange={(e) => {
                      setKlasikalCustomMateri(e.target.value);
                      if (e.target.value) setKlasikalMateri(e.target.value);
                    }}
                    placeholder="Atau ketik materi khusus lainnya..."
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#00685f]"
                  />
                </div>
              </div>

              {/* Kelas & Jumlah Siswa Otomatis */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl">
                  <span className="text-[10px] text-gray-500 font-bold uppercase">Kelas:</span>
                  <p className="text-sm font-black text-[#0b1c30]">Kelas {selectedClass || selectedStudents[0]?.class || '-'}</p>
                </div>
                <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl">
                  <span className="text-[10px] text-gray-500 font-bold uppercase">Jumlah Siswa:</span>
                  <p className="text-sm font-black text-[#00685f]">{selectedStudents.length} Siswa</p>
                </div>
              </div>

              {/* Ringkasan Materi + Tombol Rapikan Catatan */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                    Ringkasan Materi:
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const raw = klasikalUseAi && klasikalAiSummary ? klasikalAiSummary : klasikalRawSummary;
                      const polished = rapikanCatatanLokal(raw);
                      if (!polished) {
                        showToast('Tulis catatan singkat terlebih dahulu sebelum dirapikan.', 'warning');
                        return;
                      }
                      setKlasikalAiSummary(polished);
                      setKlasikalUseAi(true);
                      showToast('Catatan dirapikan tanpa menambah fakta baru.', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold shadow-[2px_2px_0px_#141418] transition-colors cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Rapikan Catatan</span>
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={klasikalUseAi && klasikalAiSummary ? klasikalAiSummary : klasikalRawSummary}
                  onChange={(e) => {
                    if (klasikalUseAi) setKlasikalAiSummary(e.target.value);
                    else setKlasikalRawSummary(e.target.value);
                  }}
                  placeholder="Tulis ringkasan singkat materi yang disampaikan..."
                  className="w-full p-3.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Tindak Lanjut */}
              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                  Tindak Lanjut:
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {(['Evaluasi', 'Lanjut ke Sesi Berikutnya'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setKlasikalFollowUp(opt)}
                      className={`p-3 rounded-xl border-2 text-center text-xs font-black transition-all cursor-pointer ${
                        klasikalFollowUp === opt
                          ? 'bg-[#00685f] text-white border-[#00685f]'
                          : 'bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-700'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* 3. FORM BIMBINGAN KELOMPOK                                */}
          {/* ========================================================= */}
          {isFormBimbinganKelompok && (
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-4">
              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                  Tema Kelompok:
                </label>
                <input
                  type="text"
                  value={bimbKelTema}
                  onChange={(e) => setBimbKelTema(e.target.value)}
                  placeholder="Contoh: Mengasah Percaya Diri, Literasi Digital, Solidaritas Kelas..."
                  className="w-full px-3.5 py-2.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-bold focus:bg-white focus:outline-none"
                />
              </div>

              {/* Daftar Siswa yang Dipilih di Tahap 2 */}
              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                  Daftar Siswa Peserta Kelompok ({selectedStudents.length} Siswa):
                </label>
                <div className="flex flex-wrap gap-1.5 p-3 bg-gray-50 border border-gray-200 rounded-xl">
                  {selectedStudents.map((st) => (
                    <span key={st.id} className="px-2.5 py-1 bg-white border border-[#00685f]/30 text-[#00685f] rounded-lg text-xs font-black shadow-2xs">
                      {st.name} ({st.class})
                    </span>
                  ))}
                </div>
              </div>

              {/* Dinamika Kelompok + Tombol Rapikan Catatan */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                    Dinamika Kelompok:
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const raw = bimbKelUseAi && bimbKelAiDinamika ? bimbKelAiDinamika : bimbKelRawDinamika;
                      const polished = rapikanCatatanLokal(raw);
                      if (!polished) {
                        showToast('Tulis catatan singkat terlebih dahulu sebelum dirapikan.', 'warning');
                        return;
                      }
                      setBimbKelAiDinamika(polished);
                      setBimbKelUseAi(true);
                      showToast('Catatan dirapikan tanpa menambah fakta baru.', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold shadow-[2px_2px_0px_#141418] transition-colors cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Rapikan Catatan</span>
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={bimbKelUseAi && bimbKelAiDinamika ? bimbKelAiDinamika : bimbKelRawDinamika}
                  onChange={(e) => {
                    if (bimbKelUseAi) setBimbKelAiDinamika(e.target.value);
                    else setBimbKelRawDinamika(e.target.value);
                  }}
                  placeholder="Tulis jalannya dinamika kelompok, keterbukaan siswa, dan hasil diskusi..."
                  className="w-full p-3.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* 4A. FORM KONSELING KELOMPOK (BLOK A-D TERSTANDAR)         */}
          {/* ========================================================= */}
          {isFormKonselingKelompok && (
            <div className="space-y-4">
              <StandardBlokAIdentitas
                sasaranLabel={
                  kelompokParticipants.length > 0
                    ? `${kelompokParticipants.map((p) => p.nama).slice(0, 3).join(', ')}${kelompokParticipants.length > 3 ? ` +${kelompokParticipants.length - 3}` : ''} (${kelompokParticipants.length} Peserta)`
                    : studentDisplayText
                }
                sasaranSubLabel="Layanan Konseling Kelompok • Format Terstandar"
                counselorName={activeCounselorInfo.name}
                counselorNip={activeCounselorInfo.nip}
                date={date}
                onDateChange={setDate}
                time={time}
                onTimeChange={setTime}
                tempat={stdTempat}
                onTempatChange={setStdTempat}
                pertemuanKe={stdPertemuanKe}
                onPertemuanKeChange={setStdPertemuanKe}
                sifatLayanan={stdSifatLayanan}
                onSifatLayananChange={setStdSifatLayanan}
                extraBadge="Konseling Kelompok"
              />

              <StandardBlokBKonteks value={stdBlokB} onChange={setStdBlokB} />

              {/* BLOK C KHAS KONSELING KELOMPOK */}
              <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 shadow-xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2 bg-[#f8faf9]/70">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-[#E8F0FF] text-[#141418] font-black flex items-center justify-center text-sm">
                      C
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-[#0b1c30]">
                        Blok C - Daftar Peserta & Ringkasan Kelompok
                      </h4>
                      <p className="text-[11px] text-gray-500 font-medium">
                        Catat peran, keterbukaan (1-5), dan kesepakatan tiap siswa dalam kelompok.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={kelompokAddStudentId}
                      onChange={(e) => setKelompokAddStudentId(e.target.value)}
                      className="px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-bold text-[#0b1c30]"
                    >
                      <option value="">-- Pilih siswa untuk ditambah --</option>
                      {students.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name} ({st.class})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const found = students.find((s) => s.id === kelompokAddStudentId);
                        const newParticipant: ServiceKelompokParticipant = found
                          ? {
                              id: `kp-${found.id}-${Date.now()}`,
                              studentId: found.id,
                              nama: found.name,
                              kelas: found.class,
                              peran: 'Aktif',
                              keterbukaan: 3,
                              kesepakatanSiswa: '',
                            }
                          : {
                              id: `kp-${Date.now()}`,
                              nama: `Peserta ${kelompokParticipants.length + 1}`,
                              kelas: selectedClass || '-',
                              peran: 'Aktif',
                              keterbukaan: 3,
                              kesepakatanSiswa: '',
                            };
                        setKelompokParticipants((prev) => [...prev, newParticipant]);
                        if (found && !selectedStudents.some((s) => s.id === found.id)) {
                          setSelectedStudents((prev) => [...prev, found]);
                        }
                        setKelompokAddStudentId('');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-black cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ Tambah Siswa</span>
                    </button>
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {kelompokParticipants.map((p, idx) => (
                      <div key={p.id} className="p-3.5 bg-[#f8faf9] rounded-xl border border-gray-200 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            value={p.nama}
                            onChange={(e) => {
                              const val = e.target.value;
                              setKelompokParticipants((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, nama: val } : item))
                              );
                            }}
                            placeholder="Nama Siswa"
                            className="flex-1 px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-black text-[#0b1c30]"
                          />
                          <span className="text-[10px] font-bold px-2 py-0.5 bg-white border border-gray-200 rounded text-gray-600">
                            {p.kelas || '-'}
                          </span>
                          {kelompokParticipants.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setKelompokParticipants((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="Hapus peserta"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div>
                          <span className="text-[10px] uppercase font-bold text-gray-500 block mb-1">
                            Peran Siswa:
                          </span>
                          <div className="grid grid-cols-4 gap-1">
                            {(['Dominan', 'Aktif', 'Pendiam', 'Pasif'] as const).map((role) => (
                              <button
                                key={role}
                                type="button"
                                onClick={() =>
                                  setKelompokParticipants((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, peran: role } : item))
                                  )
                                }
                                className={`py-1 px-1.5 rounded-lg text-[11px] font-black border cursor-pointer ${
                                  p.peran === role
                                    ? 'bg-[#00685f] text-white border-[#00685f]'
                                    : 'bg-white text-gray-700 border-gray-200'
                                }`}
                              >
                                {role}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] uppercase font-bold text-gray-500">
                              Keterbukaan Siswa:
                            </span>
                            <span className="text-[11px] font-black text-[#00685f]">{p.keterbukaan}/5</span>
                          </div>
                          <div className="grid grid-cols-5 gap-1">
                            {[1, 2, 3, 4, 5].map((sc) => (
                              <button
                                key={sc}
                                type="button"
                                onClick={() =>
                                  setKelompokParticipants((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, keterbukaan: sc } : item))
                                  )
                                }
                                className={`py-1 rounded-lg text-xs font-black border cursor-pointer ${
                                  p.keterbukaan === sc
                                    ? 'bg-[#00685f] text-white border-[#00685f]'
                                    : 'bg-white text-gray-700 border-gray-200'
                                }`}
                              >
                                {sc}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <span className="text-[10px] uppercase font-bold text-gray-500 block mb-1">
                            Kesepakatan yang Disetujui Siswa Ini (1 kalimat):
                          </span>
                          <input
                            type="text"
                            value={p.kesepakatanSiswa}
                            onChange={(e) => {
                              const val = e.target.value;
                              setKelompokParticipants((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, kesepakatanSiswa: val } : item
                                )
                              );
                            }}
                            placeholder="Contoh: Berkomitmen mematikan game pukul 21.00 WIB."
                            className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-semibold text-[#0b1c30]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Ringkasan Kelompok (Proses + Komitmen Bersama) */}
                  <div className="space-y-2 pt-2 border-t border-gray-100">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                        Ringkasan Proses Kelompok:
                      </label>
                      <button
                        type="button"
                        disabled={isPolishingBlokC}
                        onClick={() =>
                          handlePolishBlokCText(
                            'kelompok',
                            konsKelUseAi && konsKelAiSummary ? konsKelAiSummary : konsKelRawSummary,
                            (text) => {
                              setKonsKelAiSummary(text);
                              setKonsKelUseAi(true);
                            }
                          )
                        }
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold cursor-pointer shadow-[2px_2px_0px_#141418] transition-colors"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Rapikan Catatan</span>
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={konsKelUseAi && konsKelAiSummary ? konsKelAiSummary : konsKelRawSummary}
                      onChange={(e) => {
                        if (konsKelUseAi) setKonsKelAiSummary(e.target.value);
                        else setKonsKelRawSummary(e.target.value);
                      }}
                      placeholder="Tuliskan alur proses dinamika konseling kelompok..."
                      className="w-full p-3 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1">
                      Kesepakatan Komitmen Bersama Kelompok:
                    </label>
                    <input
                      type="text"
                      value={kelompokKomitmenBersama}
                      onChange={(e) => setKelompokKomitmenBersama(e.target.value)}
                      placeholder="Contoh: Saling mengingatkan di kelas dan menjaga kerahasiaan kelompok."
                      className="w-full px-3 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                    />
                  </div>
                </div>
              </div>

              <StandardBlokDTindakLanjut
                value={stdBlokD}
                onChange={setStdBlokD}
                aiRecommendation={currentContextualAiText}
                isGeneratingAi={isGeneratingStdAi}
                onGenerateAiRecommendation={handleRefreshContextualAi}
                assistantContext={sharedAssistantContext}
                students={students}
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* 4B. FORM LAYANAN MEDIASI (BLOK A-D TERSTANDAR)            */}
          {/* ========================================================= */}
          {isFormMediasi && (
            <div className="space-y-4">
              <StandardBlokAIdentitas
                sasaranLabel={`${mediasiData.pihak1Nama || 'Pihak 1'} vs ${mediasiData.pihak2Nama || 'Pihak 2'}`}
                sasaranSubLabel="Layanan Mediasi Konflik • Pemulihan Relasi Kedua Pihak"
                counselorName={activeCounselorInfo.name}
                counselorNip={activeCounselorInfo.nip}
                date={date}
                onDateChange={setDate}
                time={time}
                onTimeChange={setTime}
                tempat={stdTempat}
                onTempatChange={setStdTempat}
                pertemuanKe={stdPertemuanKe}
                onPertemuanKeChange={setStdPertemuanKe}
                sifatLayanan={stdSifatLayanan}
                onSifatLayananChange={setStdSifatLayanan}
                extraBadge="Mediasi"
              />

              <StandardBlokBKonteks value={stdBlokB} onChange={setStdBlokB} />

              {/* BLOK C KHAS MEDIASI */}
              <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 shadow-xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between bg-[#f8faf9]/70">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-[#E8F0FF] text-[#141418] font-black flex items-center justify-center text-sm">
                      C
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-[#0b1c30]">
                        Blok C - Isi Khas Mediasi (Berimbang Dua Pihak)
                      </h4>
                      <p className="text-[11px] text-gray-500 font-medium">
                        Catat identitas, versi masing-masing pihak, titik konflik, dan status kesepakatan.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3.5 bg-[#f8faf9] rounded-xl border border-gray-200 space-y-2">
                      <label className="text-xs font-black text-[#0b1c30] block">Pihak 1 (Nama):</label>
                      <input
                        type="text"
                        value={mediasiData.pihak1Nama}
                        onChange={(e) => setMediasiData({ ...mediasiData, pihak1Nama: e.target.value })}
                        placeholder="Ketik nama Pihak 1"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs font-bold text-[#0b1c30]"
                      />
                      <label className="text-[11px] font-bold text-gray-600 block">Versi Pihak 1 (1 kalimat):</label>
                      <textarea
                        rows={2}
                        value={mediasiData.versiPihak1}
                        onChange={(e) => setMediasiData({ ...mediasiData, versiPihak1: e.target.value })}
                        placeholder="Ringkasan sudut pandang Pihak 1..."
                        className="w-full p-2.5 bg-white border border-gray-300 rounded-lg text-xs font-semibold text-[#0b1c30]"
                      />
                    </div>

                    <div className="p-3.5 bg-[#f8faf9] rounded-xl border border-gray-200 space-y-2">
                      <label className="text-xs font-black text-[#0b1c30] block">Pihak 2 (Nama):</label>
                      <input
                        type="text"
                        value={mediasiData.pihak2Nama}
                        onChange={(e) => setMediasiData({ ...mediasiData, pihak2Nama: e.target.value })}
                        placeholder="Ketik nama Pihak 2"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-xs font-bold text-[#0b1c30]"
                      />
                      <label className="text-[11px] font-bold text-gray-600 block">Versi Pihak 2 (1 kalimat):</label>
                      <textarea
                        rows={2}
                        value={mediasiData.versiPihak2}
                        onChange={(e) => setMediasiData({ ...mediasiData, versiPihak2: e.target.value })}
                        placeholder="Ringkasan sudut pandang Pihak 2..."
                        className="w-full p-2.5 bg-white border border-gray-300 rounded-lg text-xs font-semibold text-[#0b1c30]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                        Titik Konflik Utama (1 kalimat):
                      </label>
                      <button
                        type="button"
                        disabled={isPolishingBlokC}
                        onClick={() =>
                          handlePolishBlokCText('mediasi', mediasiData.titikKonflikUtama, (txt) =>
                            setMediasiData({ ...mediasiData, titikKonflikUtama: txt })
                          )
                        }
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold cursor-pointer shadow-[2px_2px_0px_#141418] transition-colors"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Rapikan Catatan</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      value={mediasiData.titikKonflikUtama}
                      onChange={(e) => setMediasiData({ ...mediasiData, titikKonflikUtama: e.target.value })}
                      placeholder="Contoh: Salah paham komentar di grup kelas yang memicu saling ejek."
                      className="w-full px-3 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                      Status Mediasi:
                    </label>
                    <div className="grid grid-cols-2 gap-2.5">
                      {(['Sepakat', 'Tidak Sepakat'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setMediasiData({ ...mediasiData, statusMediasi: st })}
                          className={`py-2.5 px-4 rounded-xl border text-xs sm:text-sm font-black cursor-pointer transition-all ${
                            mediasiData.statusMediasi === st
                              ? st === 'Sepakat'
                                ? 'bg-[#00685f] text-white border-[#00685f]'
                                : 'bg-rose-600 text-white border-rose-600'
                              : 'bg-gray-50 text-gray-700 border-gray-200'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  {mediasiData.statusMediasi === 'Sepakat' ? (
                    <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1.5">
                      <label className="text-xs font-black text-emerald-950 block">
                        Kesepakatan Bersama (WAJIB — apa yang disepakati & siapa melakukan apa):
                      </label>
                      <textarea
                        rows={2}
                        value={mediasiData.kesepakatanBersama || ''}
                        onChange={(e) => setMediasiData({ ...mediasiData, kesepakatanBersama: e.target.value })}
                        placeholder="Contoh: Pihak 1 menghapus unggahan & meminta maaf; Pihak 2 tidak membalas komentar negatif dan keduanya berinteraksi normal."
                        className="w-full p-2.5 bg-white border border-emerald-300 rounded-lg text-xs font-semibold text-[#0b1c30]"
                      />
                    </div>
                  ) : (
                    <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl space-y-2.5">
                      <div>
                        <label className="text-xs font-black text-rose-950 block mb-1">
                          Alasan Tidak Sepakat (WAJIB):
                        </label>
                        <input
                          type="text"
                          value={mediasiData.alasanTidakSepakat || ''}
                          onChange={(e) => setMediasiData({ ...mediasiData, alasanTidakSepakat: e.target.value })}
                          placeholder="Contoh: Pihak 1 belum bersedia mengakui kesalahan dan emosi masih tinggi."
                          className="w-full px-3 py-2 bg-white border border-rose-300 rounded-lg text-xs font-semibold text-[#0b1c30]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-black text-rose-950 block mb-1">
                          Rencana Berikutnya (WAJIB — misal panggil wali kelas / mediasi ulang):
                        </label>
                        <input
                          type="text"
                          value={mediasiData.rencanaBerikutnya || ''}
                          onChange={(e) => setMediasiData({ ...mediasiData, rencanaBerikutnya: e.target.value })}
                          placeholder="Contoh: Libatkan Wali Kelas 8A untuk mediasi ulang 3 hari lagi."
                          className="w-full px-3 py-2 bg-white border border-rose-300 rounded-lg text-xs font-semibold text-[#0b1c30]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <StandardBlokDTindakLanjut
                value={stdBlokD}
                onChange={setStdBlokD}
                aiRecommendation={currentContextualAiText}
                isGeneratingAi={isGeneratingStdAi}
                onGenerateAiRecommendation={handleRefreshContextualAi}
                assistantContext={sharedAssistantContext}
                students={students}
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* 5. FORM HOME VISIT (BLOK A-D TERSTANDAR)                   */}
          {/* ========================================================= */}
          {isHomeVisitOnly && (
            <div className="space-y-4">
              <StandardBlokAIdentitas
                sasaranLabel={studentDisplayText}
                sasaranSubLabel={`Kunjungan Rumah (Home Visit) • ${homeVisitAlamat || 'Alamat Siswa'}`}
                counselorName={activeCounselorInfo.name}
                counselorNip={activeCounselorInfo.nip}
                date={date}
                onDateChange={(v) => {
                  setDate(v);
                  setHomeVisitTanggal(v);
                }}
                time={time}
                onTimeChange={setTime}
                tempat={stdTempat || homeVisitAlamat || 'Rumah Siswa'}
                onTempatChange={(v) => {
                  setStdTempat(v);
                  setHomeVisitAlamat(v);
                }}
                pertemuanKe={stdPertemuanKe}
                onPertemuanKeChange={setStdPertemuanKe}
                sifatLayanan={stdSifatLayanan}
                onSifatLayananChange={setStdSifatLayanan}
                extraBadge="Home Visit"
              />

              <StandardBlokBKonteks value={stdBlokB} onChange={setStdBlokB} />

              {/* BLOK C: ISI KHAS HOME VISIT */}
              <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 shadow-xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between bg-[#f8faf9]/70">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-teal-100 text-[#00685f] font-black flex items-center justify-center text-sm shadow-2xs">
                      C
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-[#0b1c30]">
                        Blok C - Isi Khas Kunjungan Rumah (Home Visit)
                      </h4>
                      <p className="text-[11px] text-gray-500 font-medium">
                        Pihak yang ditemui, alamat, kontak orang tua, kondisi rumah, hasil pembicaraan, status kunjungan, &amp; dokumentasi.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  {/* Siapa yang Ditemui */}
                  <div>
                    <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                      Siapa yang Ditemui di Rumah:
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(['Ayah', 'Ibu', 'Wali', 'Lainnya'] as const).map((p) => {
                        const isSelected = homeVisitYangDitemui === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setHomeVisitYangDitemui(p)}
                            className={`p-2.5 rounded-xl border-2 text-center text-xs font-black transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-[#00685f] text-white border-[#00685f] shadow-2xs'
                                : 'bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-700'
                            }`}
                          >
                            {p}
                          </button>
                        );
                      })}
                    </div>
                    {homeVisitYangDitemui === 'Lainnya' && (
                      <input
                        type="text"
                        value={homeVisitYangDitemuiLainnya}
                        onChange={(e) => setHomeVisitYangDitemuiLainnya(e.target.value)}
                        placeholder="Ketik hubungan keluarga (contoh: Kakek, Paman, Kakak Kandung)..."
                        className="mt-2 w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs font-bold focus:outline-none focus:border-[#00685f]"
                      />
                    )}
                  </div>

                  {/* Alamat, Nama Ortu, No HP */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] font-black text-[#0b1c30] uppercase tracking-wider block mb-1">
                        Alamat Rumah:
                      </label>
                      <input
                        type="text"
                        value={homeVisitAlamat}
                        onChange={(e) => {
                          setHomeVisitAlamat(e.target.value);
                          setStdTempat(e.target.value);
                        }}
                        placeholder="Alamat kunjungan..."
                        className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-black text-[#0b1c30] uppercase tracking-wider block mb-1">
                        Nama Orang Tua / Wali:
                      </label>
                      <input
                        type="text"
                        value={homeVisitNamaOrtu}
                        onChange={(e) => {
                          setHomeVisitNamaOrtu(e.target.value);
                          setHomeVisitTtdOrtu(e.target.value);
                        }}
                        placeholder="Nama orang tua..."
                        className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-black text-[#0b1c30] uppercase tracking-wider block mb-1">
                        No. HP Orang Tua:
                      </label>
                      <input
                        type="text"
                        value={homeVisitNoHpOrtu}
                        onChange={(e) => setHomeVisitNoHpOrtu(e.target.value)}
                        placeholder="08xx-xxxx-xxxx"
                        className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                      />
                    </div>
                  </div>

                  {/* Kondisi Rumah Singkat */}
                  <div>
                    <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1">
                      Kondisi Rumah &amp; Lingkungan Singkat (1 kalimat):
                    </label>
                    <input
                      type="text"
                      value={homeVisitKondisiRumah}
                      onChange={(e) => setHomeVisitKondisiRumah(e.target.value)}
                      placeholder="Contoh: Rumah layak huni, suasana tenang, siswa tinggal bersama nenek saat orang tua bekerja."
                      className="w-full px-3 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                    />
                  </div>

                  {/* Hasil Pembicaraan + AI Polish */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                        Hasil Pembicaraan:
                      </label>
                      <button
                        type="button"
                        disabled={isPolishingBlokC}
                        onClick={() =>
                          handlePolishBlokCText(
                            'home-visit',
                            homeVisitUseAi && homeVisitAiHasil ? homeVisitAiHasil : homeVisitRawHasil,
                            (text) => {
                              setHomeVisitAiHasil(text);
                              setHomeVisitUseAi(true);
                            }
                          )
                        }
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold cursor-pointer disabled:opacity-60 shadow-[2px_2px_0px_#141418] transition-colors"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Rapikan Catatan</span>
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={homeVisitUseAi && homeVisitAiHasil ? homeVisitAiHasil : homeVisitRawHasil}
                      onChange={(e) => {
                        if (homeVisitUseAi) setHomeVisitAiHasil(e.target.value);
                        else setHomeVisitRawHasil(e.target.value);
                      }}
                      placeholder="Tuliskan pokok dialog dengan orang tua/wali dan faktor penyebab dari lingkungan keluarga..."
                      className="w-full p-3 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                    />
                    <BkFieldAssistant
                      fieldKind="pelaksanaan"
                      value={homeVisitUseAi && homeVisitAiHasil ? homeVisitAiHasil : homeVisitRawHasil}
                      onApply={(nextText) => {
                        if (homeVisitUseAi) setHomeVisitAiHasil(nextText);
                        else setHomeVisitRawHasil(nextText);
                      }}
                      context={sharedAssistantContext}
                      students={students}
                    />
                  </div>

                  {/* Kesepakatan Orang Tua & Status Kunjungan */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                        Kesepakatan dengan Orang Tua:
                      </label>
                      <input
                        type="text"
                        value={homeVisitKesepakatanOrtu}
                        onChange={(e) => setHomeVisitKesepakatanOrtu(e.target.value)}
                        placeholder="Contoh: Orang tua mengawasi jam tidur & mengantar anak tepat waktu."
                        className="w-full px-3 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-[#0b1c30] focus:bg-white focus:outline-none focus:border-[#00685f]"
                      />
                      <BkFieldAssistant
                        fieldKind="kesepakatan"
                        value={homeVisitKesepakatanOrtu}
                        onApply={(nextText) => setHomeVisitKesepakatanOrtu(nextText)}
                        context={sharedAssistantContext}
                        students={students}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                        Status Kunjungan:
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['Berhasil Ditemui', 'Rumah Kosong', 'Ditolak'] as const).map((st) => {
                          const isSelected = homeVisitStatus === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setHomeVisitStatus(st)}
                              className={`py-2 px-2 rounded-xl border-2 text-center text-[11px] font-black transition-all cursor-pointer ${
                                isSelected
                                  ? st === 'Berhasil Ditemui'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : st === 'Rumah Kosong'
                                      ? 'bg-amber-600 text-white border-amber-600'
                                      : 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-700'
                              }`}
                            >
                              {st}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Upload Foto Bukti (Opsional) */}
                  <div>
                    <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                      Foto Bukti Kunjungan (Opsional):
                    </label>
                    {homeVisitFotoBukti ? (
                      <div className="p-3 bg-gray-50 border border-teal-200 rounded-xl flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <img
                            src={homeVisitFotoBukti}
                            alt="Dokumentasi Home Visit"
                            className="w-14 h-14 object-cover rounded-lg border border-gray-200"
                          />
                          <div>
                            <p className="text-xs font-black text-[#0b1c30]">{homeVisitFotoName || 'foto_kunjungan.jpg'}</p>
                            <p className="text-[10px] text-teal-700 font-bold">✓ Foto siap dilampirkan</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setHomeVisitFotoBukti(null);
                            setHomeVisitFotoName('');
                          }}
                          className="px-3 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-lg text-xs font-bold border border-rose-200 cursor-pointer"
                        >
                          Hapus
                        </button>
                      </div>
                    ) : (
                      <label className="border-2 border-dashed border-gray-300 hover:border-[#00685f] rounded-xl p-3 flex items-center justify-center gap-2 cursor-pointer bg-gray-50/70 hover:bg-teal-50/30 transition-all text-xs font-bold text-gray-700">
                        <Camera className="w-4 h-4 text-[#00685f]" />
                        <span>Ambil / Upload Foto Bukti Kunjungan (Maks. 5 MB)</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleHomeVisitPhotoUpload}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>
                </div>
              </div>

              <StandardBlokDTindakLanjut
                value={stdBlokD}
                onChange={setStdBlokD}
                aiRecommendation={currentContextualAiText}
                isGeneratingAi={isGeneratingStdAi}
                onGenerateAiRecommendation={handleRefreshContextualAi}
                assistantContext={sharedAssistantContext}
                students={students}
              />

              <div className="flex flex-col sm:flex-row items-center gap-3">
                <button
                  type="button"
                  onClick={handleFinalSubmit}
                  className="w-full sm:flex-1 min-h-[48px] py-3.5 px-5 bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] rounded-xl font-black text-sm flex items-center justify-center gap-2 shadow-[3px_3px_0px_#141418] transition-all cursor-pointer"
                >
                  <CheckCircle2 className="w-5 h-5 text-white" />
                  <span>Simpan Laporan Home Visit</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadHomeVisitPdf}
                  className="w-full sm:w-auto py-3.5 px-5 bg-white hover:bg-teal-50 text-[#00685f] border-2 border-[#00685f] rounded-xl font-black text-sm flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer active:scale-98 shrink-0"
                >
                  <Download className="w-4 h-4 text-[#00685f]" />
                  <span>Download PDF</span>
                </button>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* 5b. FORM KEGIATAN DUKUNGAN SISTEM (TANPA SISWA WAJIB)     */}
          {/* ========================================================= */}
          {isTanpaSiswa && (
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-4">
              <div className="pb-3 border-b border-gray-100">
                <span className="inline-block text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-[#E8F0FF] text-[#141418]">
                  Dukungan Sistem • Tanpa Siswa Wajib
                </span>
                <h3 className="text-base font-black text-[#0b1c30] mt-1.5">
                  {selectedService.label}
                </h3>
                <p className="text-xs text-gray-500 font-medium mt-0.5">
                  {selectedService.desc}
                </p>
              </div>

              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                  Pihak Terkait <span className="font-semibold normal-case text-gray-500">(Opsional)</span>
                </label>
                <input
                  type="text"
                  value={dsPihakTerkait}
                  onChange={(e) => setDsPihakTerkait(e.target.value)}
                  placeholder="Contoh: Wali kelas 8B, Kepala Sekolah, MGBK Kabupaten, Orang tua siswa"
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-bold text-[#0b1c30] focus:bg-white focus:outline-none"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Isian bebas. Boleh dikosongkan bila kegiatan bersifat mandiri/administrasi internal.
                </p>
              </div>

              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                  Nama / Topik Kegiatan
                </label>
                <input
                  type="text"
                  value={dsNamaKegiatan}
                  onChange={(e) => setDsNamaKegiatan(e.target.value)}
                  placeholder={`Contoh: ${selectedService.label}...`}
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-bold text-[#0b1c30] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                  Uraian / Ringkasan Pelaksanaan
                </label>
                <textarea
                  rows={4}
                  value={dsUraian}
                  onChange={(e) => setDsUraian(e.target.value)}
                  placeholder="Tulis poin kegiatan, koordinasi, atau hal yang dikerjakan..."
                  className="w-full p-3.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                />
                <BkFieldAssistant
                  fieldKind="pelaksanaan"
                  value={dsUraian}
                  onApply={(nextText) => setDsUraian(nextText)}
                  context={sharedAssistantContext}
                  students={students}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                    Hasil / Dokumen <span className="font-semibold normal-case text-gray-500">(Opsional)</span>
                  </label>
                  <input
                    type="text"
                    value={dsHasilOutput}
                    onChange={(e) => setDsHasilOutput(e.target.value)}
                    placeholder="Contoh: Notulen rapat, MoU, RPL, rekap data"
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                  />
                  <BkFieldAssistant
                    fieldKind="hasil"
                    value={dsHasilOutput}
                    onApply={(nextText) => setDsHasilOutput(nextText)}
                    context={sharedAssistantContext}
                    students={students}
                  />
                </div>
                <div>
                  <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                    Rencana Tindak Lanjut <span className="font-semibold normal-case text-gray-500">(Opsional)</span>
                  </label>
                  <input
                    type="text"
                    value={dsTindakLanjut}
                    onChange={(e) => setDsTindakLanjut(e.target.value)}
                    placeholder="Contoh: Evaluasi bulan depan, koordinasi lanjutan"
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                  />
                  <BkFieldAssistant
                    fieldKind="tindak_lanjut"
                    value={dsTindakLanjut}
                    onApply={(nextText) => setDsTindakLanjut(nextText)}
                    context={sharedAssistantContext}
                    students={students}
                  />
                </div>
              </div>

              {/* Siswa Terkait (Opsional) */}
              <div className="pt-3 border-t border-gray-100 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                      Siswa Terkait <span className="font-semibold normal-case text-gray-500">(Opsional)</span>
                    </p>
                    <p className="text-[11px] text-gray-500">
                      Hanya isi jika kegiatan ini memang membahas siswa tertentu. Tidak wajib dan tidak menghalangi Simpan.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDsShowOptionalStudentPicker((prev) => !prev)}
                    className="shrink-0 min-h-[38px] px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-[#0b1c30] cursor-pointer"
                  >
                    {dsShowOptionalStudentPicker ? 'Tutup' : '+ Tambah'}
                  </button>
                </div>

                {selectedStudents.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedStudents.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          setSelectedStudents((prev) => prev.filter((x) => x.id !== st.id))
                        }
                        className="min-h-[36px] px-3 py-1 rounded-xl bg-[#e6f4f1] border border-[#00685f] text-[#005049] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{st.name} ({st.class})</span>
                        <X className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>
                )}

                {dsShowOptionalStudentPicker && (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={studentSearchTerm}
                        onChange={(e) => setStudentSearchTerm(e.target.value)}
                        placeholder="Cari nama siswa atau kelas..."
                        className="w-full min-h-[44px] pl-10 pr-4 py-2 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs font-bold focus:bg-white focus:outline-none"
                      />
                    </div>
                    {studentSearchTerm.trim() && (
                      <div className="max-h-44 overflow-y-auto divide-y divide-gray-100 border border-gray-200 rounded-xl bg-white">
                        {filteredStudents.length === 0 ? (
                          <p className="p-3 text-xs text-gray-500 text-center">
                            Siswa tidak ditemukan.
                          </p>
                        ) : (
                          filteredStudents.map((st) => {
                            const isPicked = selectedStudents.some((s) => s.id === st.id);
                            return (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() =>
                                  setSelectedStudents((prev) =>
                                    prev.some((x) => x.id === st.id)
                                      ? prev.filter((x) => x.id !== st.id)
                                      : [...prev, st]
                                  )
                                }
                                className={`w-full min-h-[44px] px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer ${
                                  isPicked ? 'bg-[#e6f4f1] text-[#005049]' : 'hover:bg-gray-50'
                                }`}
                              >
                                <span className="text-xs font-bold truncate">
                                  {st.name} ({st.class})
                                </span>
                                {isPicked ? (
                                  <Check className="w-4 h-4 text-[#00685f]" />
                                ) : (
                                  <Plus className="w-4 h-4 text-gray-400" />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* 6. FORM KONSULTASI / KOLABORASI                           */}
          {/* ========================================================= */}
          {isFormKonsultasi && (
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-4">
              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                  Diajak Siapa (Pihak Konsultasi):
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['Wali Kelas', 'Ortu', 'Dewan Guru', 'Psikolog'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setKonsultasiDiajakSiapa(p)}
                      className={`p-3 rounded-xl border-2 text-center text-xs font-black transition-all cursor-pointer ${
                        konsultasiDiajakSiapa === p ? 'bg-[#00685f] text-white border-[#00685f]' : 'bg-gray-50 border-gray-200 text-gray-700'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                  Masalah yang Dikonsultasikan:
                </label>
                <input
                  type="text"
                  value={konsultasiRawMasalah}
                  onChange={(e) => setKonsultasiRawMasalah(e.target.value)}
                  placeholder="Contoh: Siswa sering tidak mengumpulkan tugas, pasif di kelas..."
                  className="w-full px-3.5 py-2.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-bold focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                    Hasil Kesepakatan:
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const raw = konsultasiUseAi && konsultasiAiHasil ? konsultasiAiHasil : konsultasiRawHasil;
                      const polished = rapikanCatatanLokal(raw);
                      if (!polished) {
                        showToast('Tulis catatan singkat terlebih dahulu sebelum dirapikan.', 'warning');
                        return;
                      }
                      setKonsultasiAiHasil(polished);
                      setKonsultasiUseAi(true);
                      showToast('Catatan dirapikan tanpa menambah fakta baru.', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold shadow-[2px_2px_0px_#141418] transition-colors cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Rapikan Catatan</span>
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={konsultasiUseAi && konsultasiAiHasil ? konsultasiAiHasil : konsultasiRawHasil}
                  onChange={(e) => {
                    if (konsultasiUseAi) setKonsultasiAiHasil(e.target.value);
                    else setKonsultasiRawHasil(e.target.value);
                  }}
                  placeholder="Tulis kesepakatan langkah bersama untuk mendampingi siswa..."
                  className="w-full p-3.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* 7. FORM KONFERENSI KASUS / RAPAT KASUS                    */}
          {/* ========================================================= */}
          {isFormKonferensiKasus && (
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-4">
              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-1.5">
                  Kasus yang Dibahas (Otomatis dari Data Kasus Siswa):
                </label>
                <input
                  type="text"
                  value={konferensiKasus}
                  onChange={(e) => setKonferensiKasus(e.target.value)}
                  placeholder="Kasus yang dibahas..."
                  className="w-full px-3.5 py-2.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-bold focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                  Peserta Rapat (Centang yang Hadir):
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['Guru BK', 'Wali Kelas', 'Kepala Sekolah', 'Ortu'] as const).map((peserta) => {
                    const isChecked = konferensiPeserta.includes(peserta);
                    return (
                      <button
                        key={peserta}
                        type="button"
                        onClick={() => {
                          if (isChecked) setKonferensiPeserta((prev) => prev.filter((p) => p !== peserta));
                          else setKonferensiPeserta((prev) => [...prev, peserta]);
                        }}
                        className={`p-3 rounded-xl border-2 text-center text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          isChecked ? 'bg-[#00685f] text-white border-[#00685f]' : 'bg-gray-50 border-gray-200 text-gray-700'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        <span>{peserta}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                    Keputusan Rapat:
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const raw = konferensiUseAi && konferensiAiKeputusan ? konferensiAiKeputusan : konferensiRawKeputusan;
                      const polished = rapikanCatatanLokal(raw);
                      if (!polished) {
                        showToast('Tulis catatan singkat terlebih dahulu sebelum dirapikan.', 'warning');
                        return;
                      }
                      setKonferensiAiKeputusan(polished);
                      setKonferensiUseAi(true);
                      showToast('Catatan dirapikan tanpa menambah fakta baru.', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold shadow-[2px_2px_0px_#141418] transition-colors cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Rapikan Catatan</span>
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={konferensiUseAi && konferensiAiKeputusan ? konferensiAiKeputusan : konferensiRawKeputusan}
                  onChange={(e) => {
                    if (konferensiUseAi) setKonferensiAiKeputusan(e.target.value);
                    else setKonferensiRawKeputusan(e.target.value);
                  }}
                  placeholder="Tulis butir-butir keputusan hasil rapat konferensi kasus..."
                  className="w-full p-3.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* ========================================================= */}
          {/* 8. FORM OBSERVASI / WAWANCARA + REFERAL (BLOK A-D STANDAR)*/}
          {/* ========================================================= */}
          {isFormObservasiWawancaraReferal && (
            <div className="space-y-4">
              <StandardBlokAIdentitas
                sasaranLabel={studentDisplayText}
                sasaranSubLabel={`Layanan ${obsWawRefData.subJenis} • Asesmen & Rujukan Terstandar`}
                counselorName={activeCounselorInfo.name}
                counselorNip={activeCounselorInfo.nip}
                date={date}
                onDateChange={setDate}
                time={time}
                onTimeChange={setTime}
                tempat={stdTempat}
                onTempatChange={setStdTempat}
                pertemuanKe={stdPertemuanKe}
                onPertemuanKeChange={setStdPertemuanKe}
                sifatLayanan={stdSifatLayanan}
                onSifatLayananChange={setStdSifatLayanan}
                extraBadge={obsWawRefData.subJenis}
              />

              <StandardBlokBKonteks value={stdBlokB} onChange={setStdBlokB} />

              {/* BLOK C KHAS OBSERVASI / WAWANCARA / REFERAL */}
              <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 shadow-xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3 bg-[#f8faf9]/70">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-[#E8F0FF] text-[#141418] font-black flex items-center justify-center text-sm">
                      C
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-[#0b1c30]">
                        Blok C - Isi Khas Observasi / Wawancara / Referal
                      </h4>
                      <p className="text-[11px] text-gray-500 font-medium">
                        Pilih sub-jenis tindakan agar bidang pengumpulan data atau rujukan sesuai konteks.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  {/* Segmented Sub-Jenis Tabs */}
                  <div className="grid grid-cols-3 gap-2 p-1.5 bg-gray-100 rounded-2xl">
                    {(['Observasi', 'Wawancara', 'Referal'] as const).map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => {
                          setObsWawRefData({ ...obsWawRefData, subJenis: sub });
                          setStdBlokB((prev) => ({ ...prev, teknik: sub }));
                        }}
                        className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer ${
                          obsWawRefData.subJenis === sub
                            ? 'bg-[#00685f] text-white shadow-xs'
                            : 'text-[#3d4947] hover:bg-gray-200/70'
                        }`}
                      >
                        {sub}
                      </button>
                    ))}
                  </div>

                  {/* SUB-MODE 1: OBSERVASI */}
                  {obsWawRefData.subJenis === 'Observasi' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                          <label className="text-xs font-black text-[#0b1c30] block mb-1">Yang Diamati:</label>
                          <input
                            type="text"
                            value={obsWawRefData.yangDiamati || ''}
                            onChange={(e) => setObsWawRefData({ ...obsWawRefData, yangDiamati: e.target.value })}
                            placeholder="Contoh: Fokus belajar & interaksi dengan teman sebangku"
                            className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-[#0b1c30]"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-black text-[#0b1c30] block mb-1">Tempat Observasi:</label>
                          <input
                            type="text"
                            value={obsWawRefData.tempat || ''}
                            onChange={(e) => setObsWawRefData({ ...obsWawRefData, tempat: e.target.value })}
                            placeholder="Contoh: Ruang Kelas 8A / Lapangan"
                            className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-[#0b1c30]"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-black text-[#0b1c30] block mb-1">Durasi:</label>
                          <input
                            type="text"
                            value={obsWawRefData.durasi || ''}
                            onChange={(e) => setObsWawRefData({ ...obsWawRefData, durasi: e.target.value })}
                            placeholder="Contoh: 25 menit"
                            className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-[#0b1c30]"
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                            Hasil Pengamatan (1-2 kalimat):
                          </label>
                          <button
                            type="button"
                            disabled={isPolishingBlokC}
                            onClick={() =>
                              handlePolishBlokCText('observasi-wawancara-referal', obsWawRefData.hasilPengamatan || '', (txt) =>
                                setObsWawRefData({ ...obsWawRefData, hasilPengamatan: txt })
                              )
                            }
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold cursor-pointer shadow-[2px_2px_0px_#141418] transition-colors"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                            <span>Rapikan Catatan</span>
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={obsWawRefData.hasilPengamatan || ''}
                          onChange={(e) => setObsWawRefData({ ...obsWawRefData, hasilPengamatan: e.target.value })}
                          placeholder="Tuliskan fakta perilaku objektif yang teramati selama durasi pengamatan..."
                          className="w-full p-3 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30]"
                        />
                      </div>
                    </div>
                  )}

                  {/* SUB-MODE 2: WAWANCARA */}
                  {obsWawRefData.subJenis === 'Wawancara' && (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                          Siapa yang Diwawancarai:
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          {(['Siswa', 'Guru', 'Orang Tua'] as const).map((target) => (
                            <button
                              key={target}
                              type="button"
                              onClick={() => setObsWawRefData({ ...obsWawRefData, diwawancarai: target })}
                              className={`py-2 px-3 rounded-xl border text-xs font-black cursor-pointer ${
                                obsWawRefData.diwawancarai === target
                                  ? 'bg-[#00685f] text-white border-[#00685f]'
                                  : 'bg-gray-50 text-gray-700 border-gray-200'
                              }`}
                            >
                              {target}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-black text-[#0b1c30] block mb-1">Pertanyaan Kunci:</label>
                        <input
                          type="text"
                          value={obsWawRefData.pertanyaanKunci || ''}
                          onChange={(e) => setObsWawRefData({ ...obsWawRefData, pertanyaanKunci: e.target.value })}
                          placeholder="Contoh: Apa pemicu utama siswa sering absen di jam pelajaran pertama?"
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-[#0b1c30]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                            Ringkasan Jawaban:
                          </label>
                          <button
                            type="button"
                            disabled={isPolishingBlokC}
                            onClick={() =>
                              handlePolishBlokCText('observasi-wawancara-referal', obsWawRefData.ringkasanJawaban || '', (txt) =>
                                setObsWawRefData({ ...obsWawRefData, ringkasanJawaban: txt })
                              )
                            }
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold cursor-pointer shadow-[2px_2px_0px_#141418] transition-colors"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                            <span>Rapikan Catatan</span>
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={obsWawRefData.ringkasanJawaban || ''}
                          onChange={(e) => setObsWawRefData({ ...obsWawRefData, ringkasanJawaban: e.target.value })}
                          placeholder="Tuliskan inti jawaban narasumber secara objektif..."
                          className="w-full p-3 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30]"
                        />
                      </div>
                    </div>
                  )}

                  {/* SUB-MODE 3: REFERAL */}
                  {obsWawRefData.subJenis === 'Referal' && (
                    <div className="space-y-3">
                      <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl flex items-center gap-2 text-xs font-black text-teal-900">
                        <Info className="w-4 h-4 text-[#00685f] shrink-0" />
                        <span>Rujukan ini adalah tindakan profesional, bukan kegagalan.</span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                            Dirujuk ke:
                          </label>
                          <div className="grid grid-cols-3 gap-2">
                            {(['Psikolog', 'Puskesmas', 'Pihak Luar'] as const).map((tujuan) => (
                              <button
                                key={tujuan}
                                type="button"
                                onClick={() => setObsWawRefData({ ...obsWawRefData, dirujukKe: tujuan })}
                                className={`py-2 px-2 rounded-xl border text-xs font-black cursor-pointer ${
                                  obsWawRefData.dirujukKe === tujuan
                                    ? 'bg-[#00685f] text-white border-[#00685f]'
                                    : 'bg-gray-50 text-gray-700 border-gray-200'
                                }`}
                              >
                                {tujuan}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                            Status Rujukan:
                          </label>
                          <div className="grid grid-cols-3 gap-2">
                            {(['Menunggu', 'Sudah Ditemui', 'Selesai'] as const).map((stRef) => (
                              <button
                                key={stRef}
                                type="button"
                                onClick={() => setObsWawRefData({ ...obsWawRefData, statusRujukan: stRef })}
                                className={`py-2 px-2 rounded-xl border text-xs font-black cursor-pointer ${
                                  obsWawRefData.statusRujukan === stRef
                                    ? 'bg-[#00685f] text-white border-[#00685f]'
                                    : 'bg-gray-50 text-gray-700 border-gray-200'
                                }`}
                              >
                                {stRef}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                            Alasan Dirujuk (WAJIB):
                          </label>
                          <button
                            type="button"
                            disabled={isPolishingBlokC}
                            onClick={() =>
                              handlePolishBlokCText('observasi-wawancara-referal', obsWawRefData.alasanDirujuk || '', (txt) =>
                                setObsWawRefData({ ...obsWawRefData, alasanDirujuk: txt })
                              )
                            }
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold cursor-pointer shadow-[2px_2px_0px_#141418] transition-colors"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                            <span>Rapikan Catatan</span>
                          </button>
                        </div>
                        <textarea
                          rows={3}
                          value={obsWawRefData.alasanDirujuk || ''}
                          onChange={(e) => setObsWawRefData({ ...obsWawRefData, alasanDirujuk: e.target.value })}
                          placeholder="Tuliskan alasan klinis/objektif perlunya penanganan ahli eksternal..."
                          className="w-full p-3 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <StandardBlokDTindakLanjut
                value={stdBlokD}
                onChange={setStdBlokD}
                aiRecommendation={currentContextualAiText}
                isGeneratingAi={isGeneratingStdAi}
                onGenerateAiRecommendation={handleRefreshContextualAi}
                assistantContext={sharedAssistantContext}
                students={students}
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* 9. FORM CATAT KASUS                                       */}
          {/* ========================================================= */}
          {isFormCatatKasus && (
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-4">
              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                  Jenis Pelanggaran:
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PELANGGARAN_OPTIONS.map((pel) => {
                    const isSelected = catatKasusJenis === pel.name;
                    return (
                      <button
                        key={pel.name}
                        type="button"
                        onClick={() => {
                          setCatatKasusJenis(pel.name);
                          setCatatKasusPoin(pel.points);
                        }}
                        className={`p-2.5 rounded-xl border-2 text-left text-xs font-black transition-all cursor-pointer ${
                          isSelected ? 'bg-rose-600 text-white border-rose-600 shadow-xs' : 'bg-gray-50 border-gray-200 text-gray-800'
                        }`}
                      >
                        <p className="truncate">{pel.name}</p>
                        <p className={`text-[10px] ${isSelected ? 'text-rose-100' : 'text-rose-700'}`}>+{pel.points} Poin</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl flex items-center justify-between text-xs">
                <span className="font-bold text-amber-900">Poin Pelanggaran Otomatis:</span>
                <span className="font-black px-2.5 py-1 bg-amber-600 text-white rounded-lg">
                  +{catatKasusPoin} Poin
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider">
                    Kronologi Singkat:
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const raw = catatKasusUseAi && catatKasusAiKronologi ? catatKasusAiKronologi : catatKasusRawKronologi;
                      const polished = rapikanCatatanLokal(raw);
                      if (!polished) {
                        showToast('Tulis catatan singkat terlebih dahulu sebelum dirapikan.', 'warning');
                        return;
                      }
                      setCatatKasusAiKronologi(polished);
                      setCatatKasusUseAi(true);
                      showToast('Catatan dirapikan tanpa menambah fakta baru.', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 bg-[#FAF9F5] hover:bg-[#FFC224]/30 text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold shadow-[2px_2px_0px_#141418] transition-colors cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Rapikan Catatan</span>
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={catatKasusUseAi && catatKasusAiKronologi ? catatKasusAiKronologi : catatKasusRawKronologi}
                  onChange={(e) => {
                    if (catatKasusUseAi) setCatatKasusAiKronologi(e.target.value);
                    else setCatatKasusRawKronologi(e.target.value);
                  }}
                  placeholder="Tulis kronologi apa yang terjadi..."
                  className="w-full p-3.5 bg-gray-50 border-2 border-gray-200 focus:border-[#00685f] rounded-xl text-xs sm:text-sm font-semibold text-[#0b1c30] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-black text-[#0b1c30] uppercase tracking-wider block mb-2">
                  Sanksi / Pembinaan Restitusi:
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Kasih Nasehat', 'Surat Peringatan', 'Panggil Ortu'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setCatatKasusSanksi(s)}
                      className={`p-3 rounded-xl border-2 text-center text-xs font-black transition-all cursor-pointer ${
                        catatKasusSanksi === s ? 'bg-[#00685f] text-white border-[#00685f]' : 'bg-gray-50 border-gray-200 text-gray-700'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* 10. FORM ABSEN KELAS                                        */}
          {/* ========================================================= */}
          {isFormAbsen && (
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-[#bcc9c6]/40 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-[#0b1c30]">Daftar Kehadiran Siswa</h3>
                  <p className="text-xs text-gray-500">Klik status kehadiran untuk tiap siswa</p>
                </div>
                <span className="text-xs font-black text-[#00685f] bg-[#e6f4f1] px-2.5 py-1 rounded-lg">
                  {selectedStudents.length} Siswa Terdaftar
                </span>
              </div>

              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {selectedStudents.map((st) => {
                  const currentSt = absenAttendanceMap[st.id] || 'Hadir';
                  return (
                    <div key={st.id} className="p-3 bg-gray-50 rounded-xl border border-gray-200 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-black text-[#0b1c30]">{st.name}</p>
                        <p className="text-[10px] text-gray-500">Kelas {st.class}</p>
                      </div>

                      <div className="flex items-center gap-1">
                        {(['Hadir', 'Sakit', 'Izin', 'Alpa'] as const).map((statusChoice) => {
                          const isPicked = currentSt === statusChoice;
                          return (
                            <button
                              key={statusChoice}
                              type="button"
                              onClick={() => {
                                setAbsenAttendanceMap((prev) => ({
                                  ...prev,
                                  [st.id]: statusChoice,
                                }));
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                                isPicked
                                  ? statusChoice === 'Hadir'
                                    ? 'bg-emerald-600 text-white'
                                    : statusChoice === 'Alpa'
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-amber-600 text-white'
                                  : 'bg-white border text-gray-600 hover:bg-gray-100'
                              }`}
                            >
                              {statusChoice}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TOMBOL BAWAH: [KEMBALI] [SIMPAN CATATAN]                                  */}
          {/* ========================================================================= */}
          <div className="space-y-2.5 sticky bottom-20 z-20">
            <BkReminderStrip
              reminders={bkFormReminders}
              onApplyFix={handleApplyBkReminderFix}
              onDismiss={(id) =>
                setBkFormReminders((prev) => prev.filter((r) => r.id !== id))
              }
              onContinueAnyway={() => {
                setBkRemindersBypassed(true);
                setBkFormReminders([]);
                handleFinalSubmit(true);
              }}
              continueLabel="Tetap Simpan"
            />
            <div className="bg-white p-4 sm:p-5 rounded-2xl border-2 border-[#141418] shadow-[4px_4px_0px_#141418] flex flex-col sm:flex-row items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setCurrentStep(isTanpaSiswa ? 1 : 2)}
                className="w-full sm:w-auto min-h-[46px] px-5 py-3 bg-[#FAF9F5] hover:bg-gray-100 text-[#141418] border-2 border-[#141418] rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{isTanpaSiswa ? 'Kembali ke Langkah 1' : 'Kembali ke Tahap 2'}</span>
              </button>

              <button
                type="button"
                onClick={handleFinalSubmit}
                className="w-full sm:w-auto min-h-[48px] px-8 py-3.5 bg-[#00685f] hover:bg-[#005049] text-white border-2 border-[#141418] rounded-xl text-sm sm:text-base font-black flex items-center justify-center gap-2.5 shadow-[3px_3px_0px_#141418] transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-5 h-5 text-white" />
                <span>
                  {isTanpaSiswa
                    ? 'Simpan Kegiatan Dukungan Sistem'
                    : isHomeVisitOnly
                    ? 'Simpan Laporan Home Visit'
                    : isBimbinganKlasikalOnly
                    ? 'Simpan Laporan Klasikal'
                    : isFormKonselingIndividual
                    ? 'Simpan Laporan Resmi'
                    : 'SIMPAN CATATAN'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}

    </div>
  );
}
