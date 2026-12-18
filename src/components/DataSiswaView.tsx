import React, { useState, useMemo, useEffect } from 'react';
import { jsPDF } from 'jspdf';
import { Student, ViolationRecord, CounselingService, Counselor, StudentAchievement, ActiveRoleMode } from '../types';
import { addToGoogleCalendar } from '../utils/calendarSync';
import { getAssignedRombelList, shouldFilterByAssignedClasses, doesServiceMatchStudent, doesStudentMatchRecord } from '../utils/accessControl';
import RombelScopeToggle from './RombelScopeToggle';
import {
  UserPlus,
  Search,
  AlertTriangle,
  PlusCircle,
  Trash2,
  Edit3,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Check,
  X,
  User,
  Users,
  HeartHandshake,
  Download,
  Mail,
  Award,
  Sparkles,
  ThumbsUp,
  CheckCircle2,
  Printer,
  Brain,
  Calendar,
  BookOpen,
  SlidersHorizontal,
  History,
  Upload,
  FileSpreadsheet
} from 'lucide-react';
import { downloadViolationPDF, downloadServicePDF, downloadStudentRecapPDF, getSchoolConfig, finalizeAndSavePdf } from '../utils/pdfGenerator';
import { APPRECIATION_TEMPLATES, AppreciationCategory, AppreciationOption } from '../data/appreciationTemplates';
import {
  getNormalizedClassKey,
  defaultWaliKelasList,
  compareClassNames,
  compareStudentNamesAZ,
  compareStudentsByClassAndName,
  formatShortClassLabel,
} from '../utils/classNormalizer';
import BehavioralDiagnosisModal from './BehavioralDiagnosisModal';
import EmailNotificationModal from './EmailNotificationModal';
import { showToast } from '../utils/toast';
import { isValidDeleteId } from '../utils/safeDelete';
import { formatCardDateTime, formatCardDate, formatCardTime } from '../utils/dateFormatter';
import {
  getCloudCollectionData,
  subscribeCloudCollection,
  fetchStudentsPageFromServer,
  fetchServerStudentCountForSchool,
  getCachedServerSchoolCounts,
} from '../utils/firestoreSync';
import { getActiveSchoolId, isValidSchoolId } from '../utils/schoolConfig';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  parseStudentCsvContent,
  importParsedStudentRowsToFirestore,
  downloadStudentCsvTemplate,
  hasActiveBkSession,
  CsvParseResult,
  CsvImportResult,
  NOT_LOGGED_IN_BK_MESSAGE,
} from '../utils/studentCsvImport';

interface DataSiswaViewProps {
  students: Student[];
  violations: ViolationRecord[];
  services: CounselingService[];
  achievements?: StudentAchievement[];
  onSaveAchievement?: (achievement: Omit<StudentAchievement, 'id'>) => void;
  onDeleteViolation?: (id: string) => void;
  onUpdateViolation?: (updated: ViolationRecord) => void;
  onDeleteService?: (id: string) => void;
  onUpdateService?: (updated: CounselingService) => void;
  onDeleteAchievement?: (id: string) => void;
  onUpdateAchievement?: (updated: any) => void;
  activeCounselor: Counselor;
  onAddStudent: (student: Omit<Student, 'id' | 'initials'>) => void;
  onStudentsImported?: (importedStudents: Student[]) => void;
  onUpdateStudent?: (student: Student) => void;
  onDeleteStudent: (id: string) => void;
  onClearAllStudents?: () => void;
  onNavigateToForm: (form: string, selectStudentId: string) => void;
  onNavigateToProfile?: (studentId: string) => void;
  onNavigateToTab?: (tab: string, searchQuery?: string) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  activeRole?: ActiveRoleMode;
  showAllSchoolStudents?: boolean;
  onToggleShowAllSchoolStudents?: (showAll: boolean) => void;
  totalSchoolStudentsCount?: number;
  assignedOnlyStudentsCount?: number;
  isLoadingCounts?: boolean;
}

export default function DataSiswaView({
  students,
  violations,
  services,
  achievements = [],
  onSaveAchievement,
  onDeleteViolation,
  onUpdateViolation,
  onDeleteService,
  onUpdateService,
  onDeleteAchievement,
  onUpdateAchievement,
  activeCounselor,
  onAddStudent,
  onStudentsImported,
  onUpdateStudent,
  onDeleteStudent,
  onClearAllStudents,
  onNavigateToForm,
  onNavigateToProfile,
  onNavigateToTab,
  searchQuery,
  setSearchQuery,
  activeRole,
  showAllSchoolStudents = false,
  onToggleShowAllSchoolStudents,
  totalSchoolStudentsCount,
  assignedOnlyStudentsCount,
  isLoadingCounts = false,
}: DataSiswaViewProps) {
  // Filters & Sorting state
  const [filterClass, setFilterClass] = useState('Semua Kelas');
  const [filterGender, setFilterGender] = useState<'Semua' | 'L' | 'P'>('Semua');
  const [filterDisciplineStatus, setFilterDisciplineStatus] = useState<'semua' | 'prima' | 'pendampingan' | 'kritis' | 'apresiasi'>('semua');
  const [sortBy, setSortBy] = useState<'class-name-asc' | 'name-asc' | 'points-desc'>('class-name-asc');
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  // Modals state
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportCsvModal, setShowImportCsvModal] = useState(false);
  const [csvFileName, setCsvFileName] = useState('');
  const [csvParsed, setCsvParsed] = useState<CsvParseResult | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [isImportingCsv, setIsImportingCsv] = useState(false);
  const [csvProgress, setCsvProgress] = useState<{ processed: number; total: number }>({ processed: 0, total: 0 });
  const [csvImportResult, setCsvImportResult] = useState<CsvImportResult | null>(null);
  const [showFailedCsvModal, setShowFailedCsvModal] = useState(false);
  const [selectedDetailStudent, setSelectedDetailStudent] = useState<Student | null>(null);
  const [confirmDeleteStudentId, setConfirmDeleteStudentId] = useState<string | null>(null);

  // Server-side pagination state (STRICTLY 50 siswa/halaman — hemat reads)
  const PAGE_SIZE = 50;
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [cursorStack, setCursorStack] = useState<Array<QueryDocumentSnapshot<DocumentData> | null>>([null]);
  const [nextCursorDoc, setNextCursorDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasNextPage, setHasNextPage] = useState<boolean>(false);
  const [pageStudents, setPageStudents] = useState<Student[]>([]);
  const [isLoadingPage, setIsLoadingPage] = useState<boolean>(false);
  const [serverTotalStudents, setServerTotalStudents] = useState<number>(
    () => totalSchoolStudentsCount ?? getCachedServerSchoolCounts(activeCounselor?.schoolId)?.students ?? 0
  );
  const [pageRefreshNonce, setPageRefreshNonce] = useState<number>(0);

  const resetCsvImportState = () => {
    setCsvFileName('');
    setCsvParsed(null);
    setCsvError(null);
    setIsImportingCsv(false);
    setCsvProgress({ processed: 0, total: 0 });
    setCsvImportResult(null);
    setShowFailedCsvModal(false);
  };

  const handleCsvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCsvFileName(file.name);
    setCsvError(null);
    setCsvImportResult(null);
    setShowFailedCsvModal(false);

    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '');
      const parsed = parseStudentCsvContent(content);
      if (!parsed.ok) {
        setCsvParsed(null);
        setCsvError(parsed.error || 'Header CSV tidak dikenali, pakai: nisn,nama,kelas,jenis_kelamin');
        showToast(parsed.error || 'Header CSV tidak dikenali, pakai: nisn,nama,kelas,jenis_kelamin', 'error');
        return;
      }
      if (parsed.rows.length === 0) {
        setCsvParsed(null);
        setCsvError('File CSV tidak berisi baris data siswa.');
        showToast('File CSV tidak berisi baris data siswa.', 'error');
        return;
      }
      setCsvParsed(parsed);
    };
    reader.onerror = () => {
      setCsvParsed(null);
      setCsvError('Gagal membaca file CSV.');
      showToast('Gagal membaca file CSV.', 'error');
    };
    reader.readAsText(file);
  };

  const handleStartCsvImport = async () => {
    if (!hasActiveBkSession(activeCounselor)) {
      setCsvError(NOT_LOGGED_IN_BK_MESSAGE);
      showToast(NOT_LOGGED_IN_BK_MESSAGE, 'error');
      return;
    }
    if (!csvParsed || !csvParsed.ok || csvParsed.rows.length === 0) {
      setCsvError('Pilih file CSV siswa yang valid terlebih dahulu.');
      return;
    }

    setCsvError(null);
    setCsvImportResult(null);
    setShowFailedCsvModal(false);
    setIsImportingCsv(true);
    setCsvProgress({ processed: 0, total: csvParsed.rows.length });

    try {
      const res = await importParsedStudentRowsToFirestore({
        rows: csvParsed.rows,
        schoolId: activeCounselor?.schoolId,
        schoolName: activeCounselor?.schoolName,
        activeCounselor,
        onProgress: (processed, total) => setCsvProgress({ processed, total }),
      });

      if (res.abortedReason) {
        setCsvError(res.abortedReason);
        showToast(res.abortedReason, 'error');
        return;
      }

      setCsvImportResult(res);
      if (res.importedStudents.length > 0 && onStudentsImported) {
        onStudentsImported(res.importedStudents);
      }

      const targetSid = res.schoolId || activeCounselor?.schoolId || 'sch_20320123';
      const summary = res.failCount > 0
        ? `Berhasil import ${res.successCount} siswa ke ${targetSid} (Gagal: ${res.failCount})`
        : `Berhasil import ${res.successCount} siswa ke ${targetSid}`;
      showToast(summary, res.failCount > 0 ? 'warning' : 'success');
    } catch (err: any) {
      const msg = err?.message || 'Gagal mengimpor data CSV.';
      setCsvError(msg);
      showToast(msg, 'error');
    } finally {
      setIsImportingCsv(false);
    }
  };

  const handleDownloadCSV = () => {
    const csvRows: string[][] = [];

    // Header row
    csvRows.push([
      'No',
      'NISN',
      'Nama Siswa',
      'Kelas',
      'Gender',
      'Total Poin Pelanggaran',
      'Poin Apresiasi',
      'Total Sesi Layanan BK',
      'ID Tiket Pelanggaran',
      'Kategori Pelanggaran',
      'Poin Pelanggaran',
      'Tanggal Pelanggaran',
      'Waktu Pelanggaran',
      'Lokasi Pelanggaran',
      'Catatan Pelanggaran',
      'Status Penanganan'
    ]);

    let counter = 1;

    filteredStudents.forEach((student) => {
      const studentViolations = violations.filter((v) => v.studentId === student.id);
      const studentAchievements = achievements?.filter((a) => a.studentId === student.id) || [];
      const totalAchievementPoints = studentAchievements.reduce((sum, a) => sum + a.pointsReward, 0);

      if (studentViolations.length === 0) {
        const gCode = String((student as any).gender || (student as any).jenis_kelamin || '').trim().toUpperCase();
        const gLabel = gCode === 'L' ? 'Laki-laki' : gCode === 'P' ? 'Perempuan' : '-';
        csvRows.push([
          String(counter++),
          String(student.nisn || student.nis || '-'),
          student.name,
          student.class,
          gLabel,
          String(student.violationPoints),
          String(totalAchievementPoints),
          String(student.bkServicesCount),
          '-',
          '-',
          '0',
          '-',
          '-',
          '-',
          'Tidak ada catatan pelanggaran',
          '-'
        ]);
      } else {
        const gCode = String((student as any).gender || (student as any).jenis_kelamin || '').trim().toUpperCase();
        const gLabel = gCode === 'L' ? 'Laki-laki' : gCode === 'P' ? 'Perempuan' : '-';
        studentViolations.forEach((v) => {
          csvRows.push([
            String(counter++),
            String(student.nisn || student.nis || '-'),
            student.name,
            student.class,
            gLabel,
            String(student.violationPoints),
            String(totalAchievementPoints),
            String(student.bkServicesCount),
            v.ticketId || v.id,
            v.category,
            String(v.pointsAdded),
            v.date,
            v.time || '-',
            v.location || '-',
            v.notes || '-',
            v.handledBy || 'Belum Ditangani'
          ]);
        });
      }
    });

    const escapeCSV = (field: string) => {
      if (!field) return '""';
      const clean = field.replace(/"/g, '""');
      return `"${clean}"`;
    };

    const csvContent = '\uFEFF' + csvRows.map(row => row.map(escapeCSV).join(',')).join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    
    const classContext = filterClass === 'Semua Kelas' ? 'Semua_Kelas' : filterClass.replace(/\s+/g, '_');
    link.setAttribute('download', `Data_Siswa_dan_Pelanggaran_${classContext}_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const [showDossierModal, setShowDossierModal] = useState<Student | null>(null);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [printStudent, setPrintStudent] = useState<Student | null>(null);
  const [editingViolation, setEditingViolation] = useState<ViolationRecord | null>(null);
  const [editingService, setEditingService] = useState<CounselingService | null>(null);
  const [editingAchievement, setEditingAchievement] = useState<StudentAchievement | null>(null);
  const [activeDossierTab, setActiveDossierTab] = useState<'riwayat' | 'apresiasi' | 'rekomendasi'>('riwayat');

  // Date range filter states for student dossier modal
  const [dossierStartDate, setDossierStartDate] = useState('');
  const [dossierEndDate, setDossierEndDate] = useState('');

  // AI Gemini Behavioral Diagnosis & Email Notification Modals
  const [diagnosisStudent, setDiagnosisStudent] = useState<Student | null>(null);
  const [emailDraftData, setEmailDraftData] = useState<any | null>(null);
  const [pendingDossierDelete, setPendingDossierDelete] = useState<{
    type: 'violation' | 'achievement' | 'service';
    id: string;
    label: string;
  } | null>(null);

  // Compute print details for printStudent
  const printData = useMemo(() => {
    if (!printStudent) return null;
    const studentViolations = violations.filter((v) => doesStudentMatchRecord(v, printStudent));
    const studentServices = services.filter((s) => doesServiceMatchStudent(s, printStudent));
    const studentAchievements = achievements.filter((a) => doesStudentMatchRecord(a, printStudent));
    return {
      studentViolations,
      studentServices,
      studentAchievements,
    };
  }, [printStudent, violations, services, achievements]);

  // Achievement form state
  const [achName, setAchName] = useState('');
  const [achPoints, setAchPoints] = useState(10);
  const [achCategory, setAchCategory] = useState<string>('Sosial');
  const [achNotes, setAchNotes] = useState('');
  const [achExtraNotes, setAchExtraNotes] = useState('');
  const [achTemplateId, setAchTemplateId] = useState<string>('');

  const handleTemplateChange = (templateId: string) => {
    setAchTemplateId(templateId);
    if (!templateId) {
      setAchName('');
      setAchPoints(10);
      return;
    }
    
    // Find option across categories
    for (const cat of APPRECIATION_TEMPLATES) {
      const opt = cat.options.find(o => o.id === templateId);
      if (opt) {
        setAchName(opt.label);
        setAchPoints(opt.points);
        setAchCategory(cat.id);
        break;
      }
    }
  };

  // Reset tab on modal change
  useEffect(() => {
    if (showDossierModal) {
      setActiveDossierTab('riwayat');
      setDossierStartDate('');
      setDossierEndDate('');
      // Reset form too
      setAchName('');
      setAchPoints(10);
      setAchCategory('Sosial');
      setAchNotes('');
      setAchExtraNotes('');
      setAchTemplateId('');
    }
  }, [showDossierModal]);

  // Counseling Recommendation Engine
  const recommendation = useMemo(() => {
    if (!showDossierModal) return null;

    // Get specific student violations
    const sViolations = violations.filter((v) => v.studentId === showDossierModal.id);
    const netPoints = Math.max(0, showDossierModal.violationPoints - (showDossierModal.achievementPoints || 0));

    // Categorize violations
    const counts = {
      perilaku: 0,
      kedisiplinan: 0,
      kerapihan: 0,
      kehadiran: 0,
    };

    sViolations.forEach(v => {
      const cat = v.category.toLowerCase();
      if (cat.includes('perilaku') || cat.includes('sikap') || cat.includes('moral') || cat.includes('kelakuan') || cat.includes('perkelahian') || cat.includes('bullying')) {
        counts.perilaku++;
      } else if (cat.includes('terlambat') || cat.includes('disiplin') || cat.includes('kedisiplinan')) {
        counts.kedisiplinan++;
      } else if (cat.includes('rambut') || cat.includes('seragam') || cat.includes('kerapihan') || cat.includes('pakaian')) {
        counts.kerapihan++;
      } else if (cat.includes('alfa') || cat.includes('bolos') || cat.includes('absen') || cat.includes('kehadiran')) {
        counts.kehadiran++;
      }
    });

    const totalViolations = sViolations.length;

    if (totalViolations === 0) {
      return {
        title: "Pendekatan Preventif & Pengembangan Karakter",
        method: "Bimbingan Klasikal / Layanan Informasi",
        technique: "Positive Reinforcement (Penguatan Positif)",
        description: "Siswa memiliki rekam jejak perilaku yang bersih dan prima. Sangat direkomendasikan untuk dilibatkan dalam program peer-support (mediator sebaya) atau diberikan peran kepemimpinan guna menginspirasi murid-murid lainnya di kelas.",
        duration: "Berkala / Rutin Bulanan",
        steps: [
          "Berikan apresiasi verbal di depan kelas atau melalui Wali Kelas.",
          "Libatkan dalam pelatihan kepemimpinan siswa atau pengurus OSIS.",
          "Jadikan role-model dalam kampanye disiplin positif sekolah."
        ]
      };
    }

    if (counts.perilaku >= 2) {
      return {
        title: "Intervensi Perilaku Sosial / Hubungan Interpersonal",
        method: "Layanan Konseling Individu",
        technique: "Konseling Behavioristik (Kontrak Perilaku / Self-Management)",
        description: "Siswa terdeteksi melakukan pelanggaran aspek sosial/moral berulang kali. Direkomendasikan melakukan Kontrak Perilaku tertulis secara suportif demi melatih regulasi emosi dan menetapkan konsekuensi positif jika komitmen tercapai.",
        duration: "Tindak lanjut dalam waktu 3 hari kedepan",
        steps: [
          "Panggil siswa secara ramah dan buat rasa aman (unconditional positive regard).",
          "Ajak siswa mengidentifikasi pemicu utama perilaku tersebut (antecedent).",
          "Terapkan kontrak perilaku tertulis dengan target harian sederhana.",
          "Lakukan evaluasi singkat bersama Wali Kelas setiap akhir pekan."
        ]
      };
    }

    if (counts.kerapihan >= 2) {
      return {
        title: "Pembinaan Kerapihan & Disiplin Diri",
        method: "Edukasi Segitiga Restitusi Sekolah",
        technique: "Reality Therapy (Terapi Realitas - Evaluasi WDEP)",
        description: "Siswa berulang kali melanggar aturan kerapihan fisik. Gunakan pendekatan Segitiga Restitusi untuk menuntun siswa menyadari nilai-nilai keyakinan kelas yang ia percayai, serta menyusun rencana perbaikan kerapihan secara mandiri.",
        duration: "Tindak lanjut dalam waktu 5 hari kedepan",
        steps: [
          "Lakukan Stabilize the Identity (Menstabilkan Identitas) - 'Semua orang pernah salah'.",
          "Lakukan Validate the Misbehavior (Validasi Tindakan yang Salah) - 'Kamu pasti punya alasan'.",
          "Lakukan Seek the Belief (Menanyakan Keyakinan Kelas) - 'Apa keyakinan kelas kita?'.",
          "Bantu siswa menyusun solusi konkret tanpa unsur kekerasan atau paksaan fisik."
        ]
      };
    }

    if (counts.kehadiran >= 2 || counts.kedisiplinan >= 2) {
      return {
        title: "Intervensi Presensi & Kedisiplinan Waktu",
        method: "Konseling Individual & Kunjungan Rumah (Home Visit)",
        technique: "Rational Emotive Behavior Therapy (REBT) / Analisis Kognitif",
        description: "Siswa terhambat masalah kedisiplinan absensi/keterlambatan. Pendekatan REBT direkomendasikan untuk membongkar distorsi kognitif (misal: menganggap terlambat adalah hal sepele) dan menyelaraskan penanganan bersama keluarga di rumah.",
        duration: "Tindak lanjut dalam waktu 2 hari kedepan (Segera)",
        steps: [
          "Lakukan asesmen apakah ada faktor luar (ekonomi, jarak rumah, kendala transportasi).",
          "Gunakan konfrontasi lembut REBT untuk menyadarkan dampak jangka panjang ketidakdisiplinan.",
          "Koordinasikan jadwal Home Visit resmi jika absensi berlanjut tanpa keterangan.",
          "Buat kesepakatan tertulis yang diketahui Orang Tua/Wali."
        ]
      };
    }

    if (netPoints >= 75) {
      return {
        title: "Penanganan Kasus Tingkat Kritis",
        method: "Konferensi Kasus (Case Conference)",
        technique: "Solution-Focused Brief Counseling (SFBC) Terpadu",
        description: "Siswa menyentuh tingkat akumulasi poin kritis. Wajib dilakukan pertemuan formal khusus yang melibatkan Guru BK, Kepala Sekolah, Wali Kelas, dan Orang Tua untuk menegaskan konsekuensi pembinaan dan penandatanganan pakta integritas di atas materai.",
        duration: "Segera (Dalam waktu 24-48 jam)",
        steps: [
          "Sampaikan undangan resmi pemanggilan Orang Tua III.",
          "Paparkan rekam jejak digital pelanggaran secara obyektif tanpa menuduh.",
          "Fokus pada pencarian solusi bersahabat melalui metode SFBC.",
          "Sahkan surat perjanjian akhir berkekuatan hukum sekolah."
        ]
      };
    }

    if (netPoints >= 40) {
      return {
        title: "Pembinaan Kelompok & Resonansi Sosial",
        method: "Layanan Bimbingan / Konseling Kelompok",
        technique: "Gestalt (Teknik Kursi Kosong / Dialog Eksperensial)",
        description: "Siswa berada di area kerentanan sedang. Sesi Konseling Kelompok bersama 3-5 siswa dengan masalah sejenis sangat efektif untuk memicu refleksi diri melalui dinamika kelompok dan mengurangi rasa defensif terhadap bimbingan.",
        duration: "Tindak lanjut dalam waktu 7 hari kedepan",
        steps: [
          "Kumpulkan siswa dalam kelompok kecil homogen (kasus serupa).",
          "Gunakan skenario refleksi interaktif agar siswa saling berbagi cerita.",
          "Gunakan eksperimen Gestalt untuk melatih empati terhadap pihak yang dirugikan.",
          "Akhiri dengan komitmen bersama untuk saling memantau perubahan positif teman sekelompok."
        ]
      };
    }

    // Default Fallback
    return {
      title: "Pendekatan Konseling Humanistik Awal",
      method: "Layanan Konseling Perorangan Suportif",
      technique: "Client-Centered Therapy (Aceptance & Warmth)",
      description: "Lakukan wawancara konseling interpersonal ringan yang menekankan kehangatan dan rasa diterima. Bantu siswa memahami bahwa bimbingan konseling adalah ruang aman yang ramah untuk bertumbuh, bukan tempat penghakiman.",
      duration: "Tindak lanjut dalam waktu 5 hari kedepan",
      steps: [
        "Sambut siswa dengan senyuman dan jabat tangan hangat.",
        "Mulai percakapan dengan topik kesukaan/hobi siswa (ice-breaking).",
        "Dengarkan secara aktif kisah siswa tanpa melakukan interupsi menghakimi.",
        "Umpan balik pemahaman empati untuk menumbuhkan rasa dipercaya oleh siswa."
      ]
    };
  }, [showDossierModal, violations]);

  // Student specific history
  const currentStudent = useMemo(() => {
    if (!showDossierModal) return null;
    return students.find((s) => s.id === showDossierModal.id) || showDossierModal;
  }, [students, showDossierModal]);

  const allStudentViolations = useMemo(() => {
    if (!currentStudent) return [];
    return violations.filter((v) => v.studentId === currentStudent.id);
  }, [currentStudent, violations]);

  const studentViolations = useMemo(() => {
    if (!currentStudent) return [];
    return allStudentViolations.filter((v) => {
      if (!v) return false;
      const rawDate = String(v.date || '').trim();
      let isoDate = '';
      if (/^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
        isoDate = rawDate.slice(0, 10);
      } else {
        const parsed = Date.parse(rawDate);
        if (!isNaN(parsed)) {
          isoDate = new Date(parsed).toISOString().slice(0, 10);
        }
      }

      if (dossierStartDate && isoDate && isoDate < dossierStartDate) return false;
      if (dossierEndDate && isoDate && isoDate > dossierEndDate) return false;
      return true;
    });
  }, [currentStudent, allStudentViolations, dossierStartDate, dossierEndDate]);

  const studentServices = useMemo(() => {
    if (!currentStudent) return [];
    return services.filter((s) => doesServiceMatchStudent(s, currentStudent));
  }, [currentStudent, services]);

  const studentAchievements = useMemo(() => {
    if (!currentStudent) return [];
    return achievements.filter((a) => doesStudentMatchRecord(a, currentStudent));
  }, [currentStudent, achievements]);

  // Add student form state
  const [newNis, setNewNis] = useState('');
  const [newName, setNewName] = useState('');
  
  const initialAddClass = useMemo(() => {
    if (activeCounselor && activeCounselor.allowedClasses && activeCounselor.allowedClasses.length > 0) {
      const first = activeCounselor.allowedClasses[0];
      return first.startsWith('Kelas ') ? first : `Kelas ${first}`;
    }
    return 'Kelas 7A';
  }, [activeCounselor]);

  const [newClass, setNewClass] = useState(initialAddClass);
  const [newGender, setNewGender] = useState<'L' | 'P'>('L');

  // Load wali kelas config from Firestore pengaturan cache
  const [waliKelasConfig, setWaliKelasConfig] = useState<{ class: string; name: string; email: string }[]>(() => {
    const cloudList = getCloudCollectionData<{ class: string; name: string; email: string }>('bk_walikelas_config', activeCounselor?.schoolId);
    return Array.isArray(cloudList) && cloudList.length > 0 ? cloudList : defaultWaliKelasList;
  });

  useEffect(() => {
    const sid = activeCounselor?.schoolId;
    const cloudList = getCloudCollectionData<{ class: string; name: string; email: string }>('bk_walikelas_config', sid);
    if (Array.isArray(cloudList) && cloudList.length > 0) {
      setWaliKelasConfig(cloudList);
    }
    const unsub = subscribeCloudCollection<{ class: string; name: string; email: string }>('bk_walikelas_config', (list) => {
      if (Array.isArray(list) && list.length > 0) {
        setWaliKelasConfig(list);
      }
    }, sid);
    return () => unsub();
  }, [activeCounselor?.schoolId]);

  const getWaliKelasEmail = (className: string) => {
    if (!className) return '';
    const studentClassKey = getNormalizedClassKey(className);
    
    const found = waliKelasConfig.find(item => 
      getNormalizedClassKey(item.class) === studentClassKey
    );
    
    if (found) return found.email;

    // fallback
    const cleanClass = className.trim().replace(/kelas\s*/i, '').trim();
    const classCode = cleanClass.toLowerCase().replace(/\s+/g, '');
    return `wali.kelas.${classCode}@smpn2susukan.sch.id`;
  };

  useEffect(() => {
    setNewClass(initialAddClass);
  }, [initialAddClass]);

  const resolvedSchoolId = getActiveSchoolId();
  const assignedRombels = useMemo(() => getAssignedRombelList(activeCounselor), [activeCounselor]);
  const isAmpuFilterActive = shouldFilterByAssignedClasses(activeCounselor, activeRole, showAllSchoolStudents);

  // Fetch exact 50-row page directly from Firestore server
  useEffect(() => {
    if (!isValidSchoolId(resolvedSchoolId)) {
      setIsLoadingPage(true);
      return;
    }
    let active = true;
    const currentCursor = cursorStack[pageNumber - 1] ?? null;
    setIsLoadingPage(true);

    const runFetch = async () => {
      try {
        const res = await fetchStudentsPageFromServer({
          schoolId: resolvedSchoolId,
          pageSize: PAGE_SIZE,
          cursorDoc: currentCursor,
          classFilter: filterClass !== 'Semua Kelas' ? filterClass : undefined,
          assignedClasses: isAmpuFilterActive ? assignedRombels : undefined,
        });
        if (!active) return;
        setPageStudents(res.items);
        setNextCursorDoc(res.lastDoc);
        setHasNextPage(res.hasMore);
        if (typeof res.totalCount === 'number' && res.totalCount >= 0) {
          setServerTotalStudents(res.totalCount);
        }
      } catch (err) {
        if (!active) return;
        console.warn('[DataSiswaView] Gagal memuat halaman siswa dari server:', err);
      } finally {
        if (active) setIsLoadingPage(false);
      }
    };

    runFetch();

    const onSyncEvent = (e: any) => {
      const k = e?.detail?.key;
      if (!k || k === 'bk_students' || k === 'bk_force_full_sync') {
        setPageRefreshNonce((n) => n + 1);
      }
    };
    window.addEventListener('bk_realtime_sync', onSyncEvent);
    return () => {
      active = false;
      window.removeEventListener('bk_realtime_sync', onSyncEvent);
    };
  }, [
    resolvedSchoolId,
    pageNumber,
    filterClass,
    isAmpuFilterActive,
    assignedRombels,
    pageRefreshNonce,
  ]);

  // Reset to page 1 when class filter or school scope changes
  useEffect(() => {
    setPageNumber(1);
    setCursorStack([null]);
  }, [filterClass, resolvedSchoolId, isAmpuFilterActive]);

  // Keep server student count synced (without reading all docs)
  useEffect(() => {
    if (!isValidSchoolId(resolvedSchoolId)) return;
    if (isAmpuFilterActive && typeof assignedOnlyStudentsCount === 'number' && assignedOnlyStudentsCount > 0) {
      setServerTotalStudents(assignedOnlyStudentsCount);
      return;
    }
    if (!isAmpuFilterActive && typeof totalSchoolStudentsCount === 'number' && totalSchoolStudentsCount > 0) {
      setServerTotalStudents(totalSchoolStudentsCount);
      return;
    }
    let active = true;
    const cached = getCachedServerSchoolCounts(resolvedSchoolId);
    if (cached) {
      const cachedVal =
        isAmpuFilterActive && typeof cached.assignedStudents === 'number'
          ? cached.assignedStudents
          : cached.students;
      if (cachedVal > 0) setServerTotalStudents(cachedVal);
    }
    fetchServerStudentCountForSchool(
      resolvedSchoolId,
      isAmpuFilterActive ? assignedRombels : undefined
    ).then((res) => {
      if (!active) return;
      const resolvedCount =
        isAmpuFilterActive && typeof res.assignedStudents === 'number'
          ? res.assignedStudents
          : res.totalStudents;
      if (resolvedCount > 0) {
        setServerTotalStudents(resolvedCount);
      }
    }).catch(() => {});

    const onCountsUpdated = (e: any) => {
      const nextCount = isAmpuFilterActive
        ? e?.detail?.counts?.assignedStudents
        : e?.detail?.counts?.students;
      if (active && typeof nextCount === 'number') {
        setServerTotalStudents(nextCount);
      }
    };
    window.addEventListener('bk_student_counts_updated', onCountsUpdated);
    return () => {
      active = false;
      window.removeEventListener('bk_student_counts_updated', onCountsUpdated);
    };
  }, [resolvedSchoolId, totalSchoolStudentsCount, assignedOnlyStudentsCount, isAmpuFilterActive, assignedRombels]);

  // Active list on screen: strictly <= 50 rows per page from server (falls back to parent slice if offline/empty)
  const visibleStudentsSource = useMemo(() => {
    if (pageStudents.length > 0) return pageStudents;
    if (Array.isArray(students) && students.length > 0) {
      const startIdx = (pageNumber - 1) * PAGE_SIZE;
      return students.slice(startIdx, startIdx + PAGE_SIZE);
    }
    return [];
  }, [pageStudents, students, pageNumber]);

  // Dynamic lists of unique normalized classes sorted 7A..7H, 8A..8H, 9A..9H
  const classesList = useMemo(() => {
    const normalizedMap = new Map<string, string>();
    const defaultClasses = [
      '7A', '7B', '7C', '7D', '7E', '7F', '7G', '7H',
      '8A', '8B', '8C', '8D', '8E', '8F', '8G', '8H',
      '9A', '9B', '9C', '9D', '9E', '9F', '9G', '9H',
    ];
    defaultClasses.forEach((cls) => {
      const k = getNormalizedClassKey(cls);
      normalizedMap.set(k, `Kelas ${cls}`);
    });
    visibleStudentsSource.forEach((s) => {
      const key = getNormalizedClassKey(s.class);
      if (!key) return;
      const cleanLabel = formatShortClassLabel(s.class) || key.toUpperCase();
      if (!normalizedMap.has(key)) {
        normalizedMap.set(key, cleanLabel);
      }
    });
    const sortedRombels = Array.from(normalizedMap.values()).sort(compareClassNames);
    return [
      'Semua Kelas',
      'Tingkat 7 (7A - 7H)',
      'Tingkat 8 (8A - 8H)',
      'Tingkat 9 (9A - 9H)',
      ...sortedRombels
    ];
  }, [visibleStudentsSource]);

  useEffect(() => {
    if (filterClass !== 'Semua Kelas' && !classesList.includes(filterClass)) {
      setFilterClass('Semua Kelas');
    }
  }, [classesList, filterClass]);

  // Nomor urut absensi (1, 2, 3...) dihitung per kelas berdasarkan abjad A-Z
  const absenNumberMap = useMemo(() => {
    const byClass = new Map<string, Student[]>();
    visibleStudentsSource.forEach((s) => {
      const key = getNormalizedClassKey(s.class) || 'LAINNYA';
      if (!byClass.has(key)) byClass.set(key, []);
      byClass.get(key)!.push(s);
    });
    const map = new Map<string, number>();
    byClass.forEach((list) => {
      const sorted = [...list].sort(compareStudentNamesAZ);
      sorted.forEach((st, idx) => {
        map.set(st.id, idx + 1);
      });
    });
    return map;
  }, [visibleStudentsSource]);

  const getStudentGenderCode = (s: Student): 'L' | 'P' | '' => {
    const raw = String((s as any)?.gender || (s as any)?.jenis_kelamin || '').trim().toUpperCase();
    if (raw === 'P' || raw.startsWith('PEREMPUAN')) return 'P';
    if (raw === 'L' || raw.startsWith('LAKI')) return 'L';
    return '';
  };

  // Top Summary Statistics (page stats + server total)
  const studentStats = useMemo(() => {
    let totalL = 0;
    let totalP = 0;
    let primaCount = 0;
    let pendampinganCount = 0;
    let kritisCount = 0;

    visibleStudentsSource.forEach((s) => {
      const g = getStudentGenderCode(s);
      if (g === 'L') totalL++;
      if (g === 'P') totalP++;

      const rewardPoints = s.achievementPoints || 0;
      const netPoints = Math.max(0, s.violationPoints - rewardPoints);

      if (netPoints >= 50) {
        kritisCount++;
      } else if (netPoints > 0) {
        pendampinganCount++;
      } else {
        primaCount++;
      }
    });

    const totalAll = Math.max(
      visibleStudentsSource.length,
      isAmpuFilterActive
        ? (assignedOnlyStudentsCount ?? serverTotalStudents)
        : (totalSchoolStudentsCount ?? serverTotalStudents)
    );

    return {
      total: totalAll,
      pageCount: visibleStudentsSource.length,
      totalL,
      totalP,
      primaCount,
      pendampinganCount,
      kritisCount,
    };
  }, [visibleStudentsSource, isAmpuFilterActive, assignedOnlyStudentsCount, totalSchoolStudentsCount, serverTotalStudents]);

  // Filter & Search Logic (on current 50-row page)
  const filteredStudents = useMemo(() => {
    const q = (searchQuery || '').toLowerCase().trim();

    return visibleStudentsSource
      .filter((student) => {
        if (!student) return false;

        const sName = String(student.name || '').toLowerCase();
        const sNis = String(student.nisn || student.nis || '').toLowerCase();
        const sClass = String(student.class || '').toLowerCase();
        const sClassKey = getNormalizedClassKey(student.class);

        const matchSearch = !q || sName.includes(q) || sNis.includes(q) || sClass.includes(q);

        // Class Selection Filter Check
        let matchClass = true;
        if (filterClass !== 'Semua Kelas') {
          if (filterClass.startsWith('Tingkat 7')) {
            matchClass = sClassKey.startsWith('7');
          } else if (filterClass.startsWith('Tingkat 8')) {
            matchClass = sClassKey.startsWith('8');
          } else if (filterClass.startsWith('Tingkat 9')) {
            matchClass = sClassKey.startsWith('9');
          } else {
            matchClass = sClassKey === getNormalizedClassKey(filterClass);
          }
        }

        const matchGender = filterGender === 'Semua' || getStudentGenderCode(student) === filterGender;

        const rewardPoints = student.achievementPoints || 0;
        const netPoints = Math.max(0, student.violationPoints - rewardPoints);

        let matchDiscipline = true;
        if (filterDisciplineStatus === 'prima') {
          matchDiscipline = netPoints === 0;
        } else if (filterDisciplineStatus === 'pendampingan') {
          matchDiscipline = netPoints >= 1 && netPoints < 50;
        } else if (filterDisciplineStatus === 'kritis') {
          matchDiscipline = netPoints >= 50;
        } else if (filterDisciplineStatus === 'apresiasi') {
          matchDiscipline = rewardPoints > 0;
        }

        return matchSearch && matchClass && matchGender && matchDiscipline;
      })
      .sort((a, b) => {
        if (sortBy === 'class-name-asc') {
          return compareStudentsByClassAndName(a, b);
        }
        if (sortBy === 'name-asc') {
          const nameCmp = compareStudentNamesAZ(a, b);
          if (nameCmp !== 0) return nameCmp;
          return compareClassNames(a.class, b.class);
        }
        if (sortBy === 'points-desc') {
          const aNet = Math.max(0, a.violationPoints - (a.achievementPoints || 0));
          const bNet = Math.max(0, b.violationPoints - (b.achievementPoints || 0));
          if (bNet !== aNet) return bNet - aNet;
          return compareStudentsByClassAndName(a, b);
        }
        return compareStudentsByClassAndName(a, b);
      });
  }, [visibleStudentsSource, searchQuery, filterClass, filterGender, filterDisciplineStatus, sortBy]);

  // Grouping per kelas ketika urutan default (Per Kelas lalu Nama A-Z) aktif
  const groupedStudentSections = useMemo(() => {
    if (sortBy !== 'class-name-asc') return [];
    const groups = new Map<string, { classKey: string; label: string; students: Student[] }>();
    filteredStudents.forEach((st) => {
      const key = getNormalizedClassKey(st.class) || 'LAINNYA';
      const label = formatShortClassLabel(st.class) || key.toUpperCase();
      if (!groups.has(key)) {
        groups.set(key, { classKey: key, label, students: [] });
      }
      groups.get(key)!.students.push(st);
    });
    return Array.from(groups.values()).sort((a, b) => compareClassNames(a.label, b.label));
  }, [filteredStudents, sortBy]);

  const hasActiveFilter = Boolean(
    filterClass !== 'Semua Kelas' ||
      filterGender !== 'Semua' ||
      filterDisciplineStatus !== 'semua' ||
      searchQuery.trim() !== '' ||
      sortBy !== 'class-name-asc'
  );

  const filterSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (filterClass !== 'Semua Kelas') parts.push(filterClass);
    if (filterGender !== 'Semua') parts.push(filterGender === 'L' ? 'Laki-laki' : 'Perempuan');
    if (filterDisciplineStatus !== 'semua') {
      const mapLabel: Record<string, string> = {
        prima: 'Prima',
        pendampingan: 'Pendampingan',
        kritis: 'Kritis',
        apresiasi: 'Berprestasi',
      };
      parts.push(mapLabel[filterDisciplineStatus] || filterDisciplineStatus);
    }
    const sortLabel =
      sortBy === 'class-name-asc'
        ? 'Urut: Per Kelas A-Z'
        : sortBy === 'name-asc'
          ? 'Urut: Nama A-Z'
          : 'Urut: Poin Tertinggi';
    return `${parts.length > 0 ? `Filter: ${parts.join(' • ')}` : 'Filter: Semua Kelas'} • ${sortLabel}`;
  }, [filterClass, filterGender, filterDisciplineStatus, sortBy]);

  // Handle printing class recap PDF
  const handlePrintClassRecap = () => {
    if (filteredStudents.length === 0) {
      showToast('Tidak ada data siswa terfilter untuk dicetak.', 'error');
      return;
    }
    const schoolConfig = getSchoolConfig();
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    
    // Header
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(11, 28, 48);
    doc.text(schoolConfig.schoolName.toUpperCase(), 14, 15);
    
    doc.setFontSize(11);
    doc.setFont('Helvetica', 'normal');
    doc.text(`REKAPITULASI DATA DISIPLIN DAN BIMBINGAN SISWA (${filterClass})`, 14, 21);
    doc.setFontSize(8);
    doc.setTextColor(100, 110, 120);
    doc.text(`Dicetak pada: ${new Date().toLocaleDateString('id-ID')} | Total: ${filteredStudents.length} Siswa`, 14, 26);

    // Line divider
    doc.setDrawColor(0, 104, 95);
    doc.setLineWidth(0.5);
    doc.line(14, 28, 283, 28);

    function drawTableHeader(y: number) {
      doc.setFillColor(0, 104, 95);
      doc.rect(14, y - 5, 269, 7, 'F');
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      doc.text('No', 16, y);
      doc.text('NISN', 26, y);
      doc.text('Nama Siswa', 52, y);
      doc.text('Kelas', 115, y);
      doc.text('L/P', 135, y);
      doc.text('Poin Kotor', 150, y);
      doc.text('Apresiasi', 172, y);
      doc.text('Poin Aktif', 195, y);
      doc.text('Status Disiplin', 220, y);
      doc.text('Sesi BK', 260, y);
    }

    let startY = 35;
    drawTableHeader(startY);

    let currentY = startY + 6;
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);

    filteredStudents.forEach((student, index) => {
      if (currentY > 175) {
        doc.addPage('a4', 'landscape');
        drawTableHeader(20);
        currentY = 26;
      }
      const rawPoints = student.violationPoints;
      const rewardPoints = student.achievementPoints || 0;
      const netPoints = Math.max(0, rawPoints - rewardPoints);

      let statusStr = 'Kondisi Prima';
      if (netPoints >= 100) statusStr = 'Sidang Dewan Guru';
      else if (netPoints >= 50) statusStr = 'Eskalasi BK';
      else if (netPoints > 0) statusStr = 'Pendampingan';

      if (index % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(14, currentY - 4, 269, 6, 'F');
      }

      doc.text(String(index + 1), 16, currentY);
      doc.text(String(student.nisn || student.nis || '-'), 26, currentY);
      const splitName = doc.splitTextToSize(student.name, 58);
      doc.text(splitName[0], 52, currentY);
      doc.text(student.class, 115, currentY);
      doc.text(student.gender, 135, currentY);
      doc.text(String(rawPoints), 150, currentY);
      doc.text(String(rewardPoints), 172, currentY);
      doc.text(String(netPoints), 195, currentY);
      doc.text(statusStr, 220, currentY);
      doc.text(String(student.bkServicesCount), 260, currentY);

      currentY += 6;
    });

    currentY += 10;
    if (currentY > 170) {
      doc.addPage('a4', 'landscape');
      currentY = 30;
    }

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Mengetahui,', 220, currentY);
    doc.text('Guru Bimbingan & Konseling', 220, currentY + 4);
    doc.setFont('Helvetica', 'bold');
    doc.text(activeCounselor.name, 220, currentY + 22);
    doc.setFont('Helvetica', 'normal');
    doc.text(`NIP. ${activeCounselor.nip || '-'}`, 220, currentY + 26);

    const pdfFilename = `Rekapitulasi_BK_${filterClass.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`;
    finalizeAndSavePdf(doc, pdfFilename, {
      category: 'rekap',
      successToastMessage: 'Rekapitulasi BK berhasil diunduh & tersimpan otomatis di Google Drive!',
    });
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNis || !newName) {
      showToast('NISN dan Nama Siswa harus diisi!', 'error');
      return;
    }
    onAddStudent({
      nisn: newNis,
      nis: newNis,
      name: newName,
      class: newClass,
      gender: newGender,
      violationPoints: 0,
      bkServicesCount: 0,
    });
    setNewNis('');
    setNewName('');
    setNewClass(initialAddClass);
    setNewGender('L');
    setShowAddModal(false);
    showToast('Siswa berhasil ditambahkan ke database.', 'success');
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300 pb-[100px]">
      {/* Dossier Student detail view modal overlay */}
      {showDossierModal && currentStudent && (
        <div className="fixed inset-0 bg-[#0b1c30]/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-2xl relative border border-[#bcc9c6]/40 animate-in zoom-in-95 duration-200">
            <button
              onClick={() => setShowDossierModal(null)}
              className="absolute top-4 right-4 p-1.5 hover:bg-gray-100 rounded-full transition-colors cursor-pointer"
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>
            <div className="flex items-center gap-4 border-b border-[#bcc9c6]/20 pb-4 mb-4">
              <div className="w-16 h-16 rounded-full bg-[#eff4ff] border border-[#00685f]/20 flex items-center justify-center font-extrabold text-2xl text-[#00685f] overflow-hidden flex-shrink-0 shadow-sm">
                {currentStudent.avatarUrl ? (
                  <img
                    src={currentStudent.avatarUrl}
                    alt={currentStudent.name}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span>{currentStudent.initials}</span>
                )}
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#0b1c30]">
                  {currentStudent.name}
                </h3>
                <p className="text-xs text-[#3d4947] font-semibold opacity-75">
                  NISN: {currentStudent.nisn || currentStudent.nis || '-'} | Kelas: {currentStudent.class}
                </p>
                <p className="text-[10px] bg-[#eff4ff] text-[#00685f] font-bold px-2 py-0.5 rounded-full inline-block mt-1">
                  Gender: {getStudentGenderCode(currentStudent) === 'L' ? 'Laki-laki' : getStudentGenderCode(currentStudent) === 'P' ? 'Perempuan' : '-'}
                </p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <button
                    type="button"
                    onClick={() => setDiagnosisStudent(currentStudent)}
                    className="px-2.5 py-1 bg-gradient-to-r from-[#0b1c30] to-[#00685f] text-white text-[10px] font-bold rounded-lg hover:opacity-90 transition-all flex items-center gap-1 cursor-pointer shadow-xs"
                  >
                    <Brain className="w-3 h-3 text-teal-300" />
                    <span>Diagnosa AI Gemini</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEmailDraftData({
                        studentName: currentStudent.name,
                        studentClass: currentStudent.class,
                        studentNis: currentStudent.nisn || currentStudent.nis,
                        netPoints: Math.max(0, currentStudent.violationPoints - (currentStudent.achievementPoints || 0)),
                        riskLevel: currentStudent.violationPoints >= 50 ? 'Kritis' : currentStudent.violationPoints >= 25 ? 'Perhatian Khusus' : 'Sedang'
                      })
                    }
                    className="px-2.5 py-1 bg-amber-600 text-white text-[10px] font-bold rounded-lg hover:bg-amber-700 transition-all flex items-center gap-1 cursor-pointer shadow-xs"
                  >
                    <Mail className="w-3 h-3" />
                    <span>Email Wali Kelas</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Dossier Navigation Tabs */}
            <div className="flex bg-gray-100 rounded-xl p-1 mb-5">
              <button
                type="button"
                onClick={() => setActiveDossierTab('riwayat')}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeDossierTab === 'riwayat'
                    ? 'bg-white text-[#0b1c30] shadow-sm'
                    : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                <BookOpen className="w-4 h-4" />
                <span>Riwayat & Apresiasi</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveDossierTab('rekomendasi')}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeDossierTab === 'rekomendasi'
                    ? 'bg-white text-violet-700 shadow-sm'
                    : 'text-gray-500 hover:text-violet-600'
                }`}
              >
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span>Rekomendasi Tindak Lanjut</span>
              </button>
            </div>

            {/* Student Dossier Tabs Body */}
            {activeDossierTab === 'riwayat' && (
              <div className="space-y-4 animate-in fade-in duration-200">
                {/* Student Score Overview */}
                <div className="grid grid-cols-2 gap-4 mb-5">
                  <div className="bg-[#ffdad6]/20 border border-[#ba1a1a]/20 p-4 rounded-xl">
                    <p className="text-[10px] uppercase font-bold text-[#ba1a1a]/80 tracking-wider">
                      Bobot Pembinaan Aktif
                    </p>
                    <p className="text-2xl font-extrabold text-[#ba1a1a] mt-1">
                      {currentStudent.violationPoints} (Bobot)
                    </p>
                    <p className="text-[10px] text-gray-500 mt-1 font-medium">
                      Batas eskalasi khusus: 100
                    </p>
                  </div>
                  <div className="bg-[#f4fffc] border border-[#00685f]/20 p-4 rounded-xl">
                    <p className="text-[10px] uppercase font-bold text-[#00685f]/80 tracking-wider">
                      Keterlibatan Konseling
                    </p>
                    <p className="text-2xl font-extrabold text-[#00685f] mt-1">
                      {currentStudent.bkServicesCount} Sesi
                    </p>
                    <p className="text-[10px] text-gray-500 mt-1 font-medium">
                      Bimbingan & Konseling
                    </p>
                  </div>
                </div>

            {/* Timeline Alur Eskalasi & Notifikasi Wali Kelas */}
            <div className="mb-6 p-4 bg-gray-50 rounded-2xl border border-gray-200/80 space-y-4">
              <div className="flex items-center justify-between border-b border-gray-200/60 pb-2.5">
                <h4 className="text-xs font-extrabold text-[#0b1c30] uppercase tracking-wider flex items-center gap-1.5">
                  <Mail className="w-4 h-4 text-[#00685f]" />
                  <span>Timeline & Alur Eskalasi Penanganan</span>
                </h4>
                <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                  currentStudent.violationPoints <= 20 
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-100' 
                    : currentStudent.violationPoints <= 50 
                      ? 'bg-amber-50 text-amber-700 border-amber-100'
                      : currentStudent.violationPoints <= 75 
                        ? 'bg-purple-50 text-purple-700 border-purple-100'
                        : 'bg-red-50 text-red-700 border-red-100'
                }`}>
                  {currentStudent.violationPoints <= 20 ? 'Pembinaan Wali Kelas' :
                   currentStudent.violationPoints <= 50 ? 'Eskalasi Guru BK' :
                   currentStudent.violationPoints <= 75 ? 'Sidang Dewan Guru' :
                   'Diserahkan Kepala Sekolah'}
                </span>
              </div>

              {/* Vertical Stepper Timeline */}
              <div className="space-y-4 relative pl-1.5">
                {/* Step 1: Wali Kelas */}
                <div className="flex gap-3">
                  <div className="flex flex-col items-center flex-shrink-0">
                    <div className={`w-5.5 h-5.5 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                      currentStudent.violationPoints >= 0 ? 'bg-emerald-600 text-white shadow-sm' : 'bg-gray-200 text-gray-400'
                    }`}>
                      1
                    </div>
                    <div className="w-0.5 h-10 bg-gray-200"></div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-gray-800 flex justify-between items-center">
                      <span>Tahap I: Wali Kelas (Bobot 0 - 20)</span>
                      {currentStudent.violationPoints > 20 ? (
                        <span className="text-[10px] font-bold text-emerald-600">Terlewati</span>
                      ) : (
                        <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-100">Aktif</span>
                      )}
                    </p>
                    <p className="text-[10px] text-gray-500 font-semibold leading-relaxed mt-0.5">
                      Fokus pada pembinaan persuasif, dialog pemulihan awal, dan refleksi perilaku tingkat kelas oleh Wali Kelas.
                    </p>
                  </div>
                </div>

                {/* Step 2: Guru BK & Wali Kelas */}
                <div className="flex gap-3">
                  <div className="flex flex-col items-center flex-shrink-0">
                    <div className={`w-5.5 h-5.5 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                      currentStudent.violationPoints > 20 ? 'bg-amber-500 text-white shadow-sm' : 'bg-gray-200 text-gray-400'
                    }`}>
                      2
                    </div>
                    <div className="w-0.5 h-10 bg-gray-200"></div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-gray-800 flex justify-between items-center">
                      <span>Tahap II: Kolaborasi Wali Kelas & Guru BK (Bobot 21 - 50)</span>
                      {currentStudent.violationPoints > 50 ? (
                        <span className="text-[10px] font-bold text-emerald-600">Terlewati</span>
                      ) : currentStudent.violationPoints > 20 ? (
                        <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-100">Aktif</span>
                      ) : (
                        <span className="text-[10px] font-bold text-gray-400">Belum Aktif</span>
                      )}
                    </p>
                    <p className="text-[10px] text-gray-500 font-semibold leading-relaxed mt-0.5">
                      Guru BK mendampingi Wali Kelas melakukan bimbingan restoratif intensif. Koordinasi bersama orang tua/wali murid (Tahap I).
                    </p>
                  </div>
                </div>

                {/* Step 3: Dewan Guru */}
                <div className="flex gap-3">
                  <div className="flex flex-col items-center flex-shrink-0">
                    <div className={`w-5.5 h-5.5 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                      currentStudent.violationPoints > 50 ? 'bg-purple-600 text-white shadow-sm' : 'bg-gray-200 text-gray-400'
                    }`}>
                      3
                    </div>
                    <div className="w-0.5 h-10 bg-gray-200"></div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-gray-800 flex justify-between items-center">
                      <span>Tahap III: Dewan Guru & Dialog Pemulihan (Bobot 51 - 75)</span>
                      {currentStudent.violationPoints > 75 ? (
                        <span className="text-[10px] font-bold text-emerald-600">Terlewati</span>
                      ) : currentStudent.violationPoints > 50 ? (
                        <span className="text-[10px] font-bold text-purple-600 bg-purple-50 px-1.5 py-0.2 rounded border border-purple-100">Aktif</span>
                      ) : (
                        <span className="text-[10px] font-bold text-gray-400">Belum Aktif</span>
                      )}
                    </p>
                    <p className="text-[10px] text-gray-500 font-semibold leading-relaxed mt-0.5">
                      Pertemuan terpadu bersama Wali Kelas, Guru BK, Dewan Guru, dan Komite Sekolah untuk menyepakati rencana pemulihan karakter strategis.
                    </p>
                  </div>
                </div>

                {/* Step 4: Kepala Sekolah */}
                <div className="flex gap-3">
                  <div className="flex flex-col items-center flex-shrink-0">
                    <div className={`w-5.5 h-5.5 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                      currentStudent.violationPoints > 75 ? 'bg-red-600 text-white shadow-sm' : 'bg-gray-200 text-gray-400'
                    }`}>
                      4
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-gray-800 flex justify-between items-center">
                      <span>Tahap IV: Kepala Sekolah (Bobot &gt; 75)</span>
                      {currentStudent.violationPoints > 75 ? (
                        <span className="text-[10px] font-bold text-red-600 bg-red-50 px-1.5 py-0.2 rounded border border-red-100">Dukungan Khusus</span>
                      ) : (
                        <span className="text-[10px] font-bold text-gray-400">Belum Aktif</span>
                      )}
                    </p>
                    <p className="text-[10px] text-gray-500 font-semibold leading-relaxed mt-0.5">
                      Layanan intervensi khusus dan rujukan penanganan restoratif terpadu yang disahkan langsung oleh Kepala Sekolah.
                    </p>
                  </div>
                </div>
              </div>

              {/* Notifikasi Email Logs */}
              <div className="bg-white p-3 rounded-xl border border-gray-200 space-y-2 text-xs font-semibold">
                <div className="flex items-center gap-1.5 text-gray-800 font-bold border-b border-gray-100 pb-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
                  <span>Notifikasi Email Sistem Otomatis</span>
                </div>

                <div className="space-y-2 text-[10px] leading-relaxed text-gray-600">
                  {currentStudent.violationPoints >= 20 ? (
                    <div className="p-2 bg-yellow-50 rounded border border-yellow-100 space-y-0.5">
                      <div className="flex items-center justify-between text-yellow-800 font-bold">
                        <span>📧 EMAIL DISPATCHED</span>
                        <span>TAHAP I</span>
                      </div>
                      <p className="text-gray-700">Notifikasi Peringatan Terkirim Ke:</p>
                      <p className="font-mono text-gray-800 font-bold bg-white/70 px-1.5 py-0.5 rounded border border-yellow-200/40 inline-block">
                        {getWaliKelasEmail(currentStudent.class)}
                      </p>
                      <p className="text-gray-400 text-[9px] font-medium italic mt-1">Siswa telah menyentuh akumulasi &gt;= 20 poin. Wali Kelas berkewajiban memulai pembinaan tingkat kelas.</p>
                    </div>
                  ) : null}

                  {currentStudent.violationPoints >= 50 ? (
                    <div className="p-2 bg-orange-50 rounded border border-orange-100 space-y-0.5">
                      <div className="flex items-center justify-between text-orange-800 font-bold">
                        <span>📧 EMAIL DISPATCHED</span>
                        <span>TAHAP II (SIAGA)</span>
                      </div>
                      <p className="text-gray-700">Notifikasi Sidang Konseling Terkirim Ke:</p>
                      <p className="font-mono text-gray-800 font-bold bg-white/70 px-1.5 py-0.5 rounded border border-orange-200/40 inline-block">
                        {getWaliKelasEmail(currentStudent.class)}
                      </p>
                      <p className="text-gray-400 text-[9px] font-medium italic mt-1">Siswa telah menyentuh akumulasi &gt;= 50 bobot. Guru BK & Wali kelas wajib menjadwalkan Panggilan Orang Tua I.</p>
                    </div>
                  ) : null}

                  {currentStudent.violationPoints >= 75 ? (
                    <div className="p-2 bg-red-50 rounded border border-red-100 space-y-0.5">
                      <div className="flex items-center justify-between text-red-800 font-bold">
                        <span>📧 EMAIL DISPATCHED</span>
                        <span>TAHAP III (KRITIS)</span>
                      </div>
                      <p className="text-gray-700">Notifikasi Sidang Dewan Guru Terkirim Ke:</p>
                      <p className="font-mono text-gray-800 font-bold bg-white/70 px-1.5 py-0.5 rounded border border-red-200/40 inline-block">
                        {getWaliKelasEmail(currentStudent.class)}
                      </p>
                      <p className="text-gray-400 text-[9px] font-medium italic mt-1">Siswa telah menyentuh akumulasi &gt;= 75 bobot. Penanganan resmi beralih ke Sidang Dewan Guru & Kepala Sekolah.</p>
                    </div>
                  ) : null}

                  {currentStudent.violationPoints < 20 ? (
                    <div className="text-center py-4 bg-gray-100/50 rounded-xl text-gray-400 italic">
                      Akumulasi bobot bimbingan masih di bawah batas peringatan otomatis (20 Bobot). Belum ada email notifikasi terkirim.
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Riwayat Pelanggaran & Layanan List */}
            <div className="mb-6 pt-4 border-t border-[#bcc9c6]/20 space-y-4">
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                  <h4 className="text-xs font-bold text-[#0b1c30] uppercase tracking-wider flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-[#ba1a1a]" />
                    <span>
                      Riwayat Pembinaan Perilaku ({studentViolations.length}
                      {allStudentViolations.length !== studentViolations.length ? ` dari ${allStudentViolations.length}` : ''})
                    </span>
                  </h4>
                  {(dossierStartDate || dossierEndDate) && (
                    <span className="text-[10px] font-bold text-[#00685f] bg-[#00685f]/10 px-2 py-0.5 rounded-full self-start">
                      Filter Periode Aktif
                    </span>
                  )}
                </div>

                {/* Date-Range Filter Controls */}
                <div className="mb-3 p-2.5 bg-[#f8faf9] rounded-xl border border-[#bcc9c6]/30 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-extrabold text-[#00685f] text-[10px] uppercase flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Filter Tanggal:</span>
                      </span>
                      <div className="flex items-center gap-1 bg-white border border-[#bcc9c6]/50 rounded-lg px-2 py-0.5 shadow-2xs">
                        <span className="text-[9px] font-bold text-gray-400 uppercase">Dari:</span>
                        <input
                          type="date"
                          value={dossierStartDate}
                          onChange={(e) => setDossierStartDate(e.target.value)}
                          className="bg-transparent text-[11px] font-bold text-[#0b1c30] focus:outline-none cursor-pointer"
                        />
                      </div>
                      <span className="text-gray-400 text-[10px] font-bold">-</span>
                      <div className="flex items-center gap-1 bg-white border border-[#bcc9c6]/50 rounded-lg px-2 py-0.5 shadow-2xs">
                        <span className="text-[9px] font-bold text-gray-400 uppercase">s/d:</span>
                        <input
                          type="date"
                          value={dossierEndDate}
                          onChange={(e) => setDossierEndDate(e.target.value)}
                          className="bg-transparent text-[11px] font-bold text-[#0b1c30] focus:outline-none cursor-pointer"
                        />
                      </div>
                    </div>

                    {/* Quick Presets */}
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const today = new Date().toISOString().slice(0, 10);
                          setDossierStartDate(today);
                          setDossierEndDate(today);
                        }}
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-teal-50 border border-gray-200 text-gray-700 hover:text-[#00685f] transition-all cursor-pointer shadow-2xs active:scale-95"
                      >
                        Hari Ini
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const d = new Date();
                          d.setDate(d.getDate() - 7);
                          setDossierStartDate(d.toISOString().slice(0, 10));
                          setDossierEndDate(new Date().toISOString().slice(0, 10));
                        }}
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-teal-50 border border-gray-200 text-gray-700 hover:text-[#00685f] transition-all cursor-pointer shadow-2xs active:scale-95"
                      >
                        7 Hari
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const d = new Date();
                          d.setDate(d.getDate() - 30);
                          setDossierStartDate(d.toISOString().slice(0, 10));
                          setDossierEndDate(new Date().toISOString().slice(0, 10));
                        }}
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-teal-50 border border-gray-200 text-gray-700 hover:text-[#00685f] transition-all cursor-pointer shadow-2xs active:scale-95"
                      >
                        30 Hari
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
                          setDossierStartDate(firstDay);
                          setDossierEndDate(new Date().toISOString().slice(0, 10));
                        }}
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-teal-50 border border-gray-200 text-gray-700 hover:text-[#00685f] transition-all cursor-pointer shadow-2xs active:scale-95"
                      >
                        Bulan Ini
                      </button>
                      {(dossierStartDate || dossierEndDate) && (
                        <button
                          type="button"
                          onClick={() => {
                            setDossierStartDate('');
                            setDossierEndDate('');
                          }}
                          className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 transition-all cursor-pointer shadow-2xs"
                        >
                          Reset Tanggal ✕
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {studentViolations.length > 0 ? (
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {studentViolations.map((v) => (
                      <div key={v.id} className="bg-red-50/50 border border-[#ba1a1a]/15 rounded-xl p-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="flex-1 min-w-0">
                          <p className="font-extrabold text-[#ba1a1a] truncate">{v.category}</p>
                          <p className="text-[10px] text-gray-500 font-semibold">{formatCardDateTime(v.date, v.time)} &bull; Bobot: {v.pointsAdded} &bull; {v.location}</p>
                          <p className="text-[10px] text-gray-600 line-clamp-1 italic mt-0.5">"{v.notes}"</p>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            onClick={() => setEditingViolation(v)}
                            className="p-1.5 bg-[#00685f]/10 hover:bg-[#00685f] text-[#00685f] hover:text-white rounded-lg transition-all cursor-pointer shadow-sm"
                            title="Edit Catatan"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {onDeleteViolation && (
                            <button
                              onClick={() =>
                                setPendingDossierDelete({
                                  type: 'violation',
                                  id: v.id,
                                  label: `catatan pelanggaran "${v.category}"`,
                                })
                              }
                              className="p-1.5 bg-red-100 hover:bg-red-600 text-red-700 hover:text-white rounded-lg transition-all cursor-pointer shadow-sm"
                              title="Hapus Catatan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => downloadViolationPDF(v)}
                            className="p-1.5 bg-[#ba1a1a]/10 hover:bg-[#ba1a1a] text-[#ba1a1a] hover:text-white rounded-lg transition-all cursor-pointer shadow-sm"
                            title="Unduh Dokumen Pembinaan PDF"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-gray-400 font-medium italic bg-gray-50 p-2.5 rounded-xl text-center">
                    {allStudentViolations.length > 0 && (dossierStartDate || dossierEndDate)
                      ? 'Tidak ada catatan pelanggaran pada rentang tanggal yang dipilih.'
                      : 'Siswa ini tidak memiliki catatan pembinaan perilaku khusus.'}
                  </p>
                )}
              </div>

              {/* INTEGRATED POIN APRESIASI SECTION WITH TEMPLATE-BASED SELECTION */}
              <div className="bg-emerald-50/40 rounded-2xl border border-emerald-500/20 p-4.5 space-y-4">
                <div className="flex items-center justify-between border-b border-emerald-500/15 pb-2.5">
                  <h4 className="text-xs font-extrabold text-emerald-950 uppercase tracking-wider flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-emerald-600 animate-pulse" />
                    <span>Apresiasi & Kredit Karakter Positif</span>
                  </h4>
                  <span className="text-[10px] font-extrabold bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full border border-emerald-200">
                    Akumulasi: +{currentStudent.achievementPoints || 0} Kredit
                  </span>
                </div>

                {/* List of achievements */}
                {studentAchievements.length > 0 ? (
                  <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
                    {studentAchievements.map((a) => (
                      <div key={a.id} className="bg-white/80 border border-emerald-500/10 rounded-xl p-2 text-xs flex items-center justify-between gap-3 shadow-xs">
                        <div className="flex-1 min-w-0">
                          <p className="font-extrabold text-emerald-800 truncate">{a.achievementName}</p>
                          <p className="text-[9px] text-gray-500 font-semibold">{a.date} &bull; Dicatat oleh {a.recordedBy}</p>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <span className="text-[11px] font-extrabold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-500/10">
                            +{a.pointsReward} Kredit
                          </span>
                          <button
                            onClick={() => setEditingAchievement(a)}
                            className="p-1.5 bg-[#00685f]/10 hover:bg-[#00685f] text-[#00685f] hover:text-white rounded-lg transition-all cursor-pointer shadow-sm"
                            title="Edit Catatan"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {onDeleteAchievement && (
                            <button
                              onClick={() =>
                                setPendingDossierDelete({
                                  type: 'achievement',
                                  id: a.id,
                                  label: `catatan apresiasi "${a.achievementName}"`,
                                })
                              }
                              className="p-1.5 bg-red-100 hover:bg-red-600 text-red-700 hover:text-white rounded-lg transition-all cursor-pointer shadow-sm"
                              title="Hapus Catatan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-emerald-700/70 font-medium italic bg-emerald-500/5 p-2 rounded-xl text-center border border-dashed border-emerald-500/15">
                    Siswa ini belum memiliki catatan kredit apresiasi karakter.
                  </p>
                )}

                {/* Form to log new appreciation */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!achName.trim()) {
                      alert('Silakan isi atau pilih nama pencapaian siswa!');
                      return;
                    }
                    if (onSaveAchievement) {
                      onSaveAchievement({
                        studentId: currentStudent.id,
                        studentName: currentStudent.name,
                        studentClass: currentStudent.class,
                        achievementName: achName.trim(),
                        category: achCategory,
                        pointsReward: achPoints,
                        date: new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
                        time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
                        recordedBy: activeCounselor ? activeCounselor.name : 'Guru BK',
                        notes: achNotes.trim(),
                        extraNotes: achExtraNotes.trim(),
                      });
                      // Reset form
                      setAchName('');
                      setAchPoints(10);
                      setAchCategory('Sosial');
                      setAchNotes('');
                      setAchExtraNotes('');
                      setAchTemplateId('');
                      alert('Kredit Apresiasi Karakter berhasil ditambahkan dan mendukung pemulihan perilaku!');
                    }
                  }}
                  className="space-y-3 bg-white p-3 rounded-xl border border-emerald-500/10"
                >
                  <p className="text-[10px] font-bold text-emerald-800 uppercase tracking-wide">
                    ➕ Berikan Apresiasi / Kredit Karakter Positif Baru:
                  </p>
                  
                  {/* Category select */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[9px] font-bold text-gray-400 uppercase">Kategori</label>
                      <select
                        value={achCategory}
                        onChange={(e) => {
                          const cat = e.target.value;
                          setAchCategory(cat);
                          setAchTemplateId('');
                          setAchName('');
                          setAchPoints(10);
                        }}
                        className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                      >
                        <option value="Akademik">Akademik</option>
                        <option value="Olahraga & Seni">Olahraga & Seni</option>
                        <option value="Kedisiplinan">Kedisiplinan</option>
                        <option value="Sosial">Sosial / Kepedulian</option>
                        <option value="Keagamaan">Keagamaan</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[9px] font-bold text-gray-400 uppercase">Pilih Template</label>
                      <select
                        value={achTemplateId}
                        onChange={(e) => handleTemplateChange(e.target.value)}
                        className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                      >
                        <option value="">-- Kustom / Ketik Sendiri --</option>
                        {APPRECIATION_TEMPLATES.find(c => c.id === achCategory)?.options.map(opt => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label.length > 32 ? opt.label.slice(0, 32) + '...' : opt.label} (+{opt.points} K)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Manual entry / Name */}
                  <div className="space-y-1">
                    <label className="text-[9px] font-bold text-gray-400 uppercase">Nama Pencapaian / Aksi Positif</label>
                    <input
                      type="text"
                      value={achName}
                      onChange={(e) => {
                        setAchName(e.target.value);
                        setAchTemplateId(''); // switch to custom
                      }}
                      placeholder="Pilih template di atas atau ketik pencapaian kustom..."
                      className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-gray-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>

                  {/* Points slider & Notes */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[9px] text-gray-400 font-bold uppercase">
                        <span>Kredit Karakter</span>
                        <span className="text-emerald-600 font-extrabold">+{achPoints} Kredit</span>
                      </div>
                      <input
                        type="range"
                        min="5"
                        max="50"
                        step="5"
                        value={achPoints}
                        onChange={(e) => setAchPoints(Number(e.target.value))}
                        className="w-full h-1 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-emerald-500 mt-1.5"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[9px] font-bold text-gray-400 uppercase">Konteks / Catatan Ringkas</label>
                      <input
                        type="text"
                        value={achNotes}
                        onChange={(e) => setAchNotes(e.target.value)}
                        placeholder="Konteks tambahan (opsional)..."
                        className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Additional Notes Field */}
                  <div className="space-y-1">
                    <label className="text-[9px] font-bold text-gray-400 uppercase block">Keterangan Tambahan / Catatan Khusus Guru</label>
                    <textarea
                      rows={2}
                      value={achExtraNotes}
                      onChange={(e) => setAchExtraNotes(e.target.value)}
                      placeholder="Masukkan detail tambahan, saksi, dewan juri, tempat pencapaian, atau catatan khusus pembinaan lainnya..."
                      className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-gray-800 focus:outline-none focus:ring-1 focus:ring-emerald-500 resize-none"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-97"
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span>Simpan & Kurangi Poin Pelanggaran</span>
                  </button>
                </form>
              </div>

              <div>
                <h4 className="text-xs font-bold text-[#0b1c30] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <HeartHandshake className="w-4 h-4 text-[#00685f]" />
                  Riwayat Layanan BK ({studentServices.length})
                </h4>
                {studentServices.length > 0 ? (
                  <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
                    {studentServices.map((s) => (
                      <div key={s.id} className="bg-teal-50/30 border border-[#00685f]/15 rounded-xl p-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="flex-1 min-w-0">
                          <p className="font-extrabold text-[#00685f] truncate">{s.serviceType}</p>
                          <p className="text-[10px] text-gray-500 font-semibold">{formatCardDateTime(s.date, s.startTime)}</p>
                          <p className="text-[10px] text-[#0b1c30] font-medium truncate mt-0.5">{s.problem}</p>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            onClick={() => addToGoogleCalendar(s)}
                            className="p-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-300 rounded-lg transition-all cursor-pointer shadow-2xs text-[10px] font-extrabold flex items-center gap-1"
                            title="Tambah Sesi ini ke Google Calendar"
                          >
                            <span>+ Kalender</span>
                          </button>
                          <button
                            onClick={() => setEditingService(s)}
                            className="p-1.5 bg-[#00685f]/10 hover:bg-[#00685f] text-[#00685f] hover:text-white rounded-lg transition-all cursor-pointer shadow-sm"
                            title="Edit Catatan"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {onDeleteService && (
                            <button
                              onClick={() =>
                                setPendingDossierDelete({
                                  type: 'service',
                                  id: s.id,
                                  label: `layanan "${s.serviceType}"`,
                                })
                              }
                              className="p-1.5 bg-red-100 hover:bg-red-600 text-red-700 hover:text-white rounded-lg transition-all cursor-pointer shadow-sm"
                              title="Hapus Catatan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => downloadServicePDF(s)}
                            className="p-1.5 bg-[#00685f]/10 hover:bg-[#00685f] text-[#00685f] hover:text-white rounded-lg transition-all cursor-pointer shadow-sm"
                            title="Unduh Bukti Layanan BK PDF"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-gray-400 font-medium italic bg-gray-50 p-2.5 rounded-xl text-center">Siswa ini belum pernah terlibat dalam bimbingan konseling.</p>
                )}
              </div>
            </div>

            {/* Download Recap PDF & Print-friendly Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              <button
                type="button"
                onClick={() => downloadStudentRecapPDF(currentStudent, studentViolations, studentServices, studentAchievements)}
                className="flex items-center justify-center gap-2 py-3 px-4 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-extrabold transition-all shadow-md hover:shadow-lg active:scale-97 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Unduh PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintStudent(currentStudent)}
                className="flex items-center justify-center gap-2 py-3 px-4 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-xl text-xs font-extrabold transition-all shadow-md hover:shadow-lg active:scale-97 cursor-pointer"
              >
                <Printer className="w-4 h-4 text-teal-700" />
                <span>Cetak Profil (Print)</span>
              </button>
            </div>

            {/* Inner actions (Catat Pelanggaran disembunyikan) */}
            <div className="flex gap-3 pt-3 border-t border-[#bcc9c6]/20">
              <button
                onClick={() => {
                  onNavigateToForm('tambah-layanan', currentStudent.id);
                  setShowDossierModal(null);
                }}
                className="flex-grow flex items-center justify-center gap-2 py-2.5 px-4 bg-[#6b38d4] hover:bg-[#6b38d4]/90 text-white rounded-xl text-xs font-bold transition-all shadow-md active:scale-97 cursor-pointer"
              >
                <HeartHandshake className="w-4 h-4" />
                Bimbingan Layanan
              </button>
            </div>
          </div>
        )}



        {/* Rekomendasi Tab View */}
        {activeDossierTab === 'rekomendasi' && recommendation && (
          <div className="space-y-5 animate-in fade-in duration-200">
            {/* Recommendation Main Dashboard */}
            <div className="bg-gradient-to-br from-violet-600/10 to-indigo-600/5 border border-violet-500/20 rounded-2xl p-4.5 space-y-3.5">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-violet-600 rounded-xl text-white shadow-md flex-shrink-0">
                  <Sparkles className="w-5 h-5 text-amber-300" />
                </div>
                <div>
                  <span className="text-[9px] font-extrabold uppercase bg-violet-100 text-violet-800 px-2 py-0.5 rounded border border-violet-200 tracking-wider">
                    Hasil Analitik Kasus & Diagnosis
                  </span>
                  <h4 className="text-sm font-extrabold text-violet-900 mt-0.5">
                    {recommendation.title}
                  </h4>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs bg-white/70 p-3 rounded-xl border border-violet-500/10">
                <div>
                  <span className="text-[9px] text-gray-400 uppercase font-bold block">Rekomendasi Layanan</span>
                  <span className="font-extrabold text-violet-900">{recommendation.method}</span>
                </div>
                <div>
                  <span className="text-[9px] text-gray-400 uppercase font-bold block">Teknik Terapi Pendekatan</span>
                  <span className="font-extrabold text-indigo-900">{recommendation.technique}</span>
                </div>
              </div>

              <div className="text-xs space-y-1">
                <span className="text-[10px] text-gray-500 font-extrabold uppercase">Rasional Klinis Guru BK:</span>
                <p className="text-[#3d4947] font-semibold leading-relaxed bg-white/40 p-3 rounded-xl border border-gray-200/50 italic">
                  "{recommendation.description}"
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs font-extrabold text-violet-800 bg-violet-100/60 p-2.5 rounded-xl border border-violet-200">
                <span className="flex h-2 w-2 rounded-full bg-violet-600 animate-ping"></span>
                <span>Target Eksekusi Tindakan:</span>
                <span className="text-violet-950 underline decoration-amber-500 decoration-2">{recommendation.duration}</span>
              </div>
            </div>

            {/* Recommended Practical Steps List */}
            <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3 shadow-sm">
              <h5 className="text-xs font-extrabold text-[#0b1c30] uppercase tracking-wider border-b border-gray-100 pb-2">
                Langkah Kerja Bimbingan (Panduan Praktis Konselor)
              </h5>
              <div className="space-y-3">
                {recommendation.steps.map((step, idx) => (
                  <div key={idx} className="flex gap-3 items-start group">
                    <input
                      type="checkbox"
                      id={`step-${idx}`}
                      className="w-4.5 h-4.5 mt-0.5 text-violet-600 border-gray-300 rounded focus:ring-violet-500 accent-violet-600 cursor-pointer"
                    />
                    <label htmlFor={`step-${idx}`} className="text-xs font-semibold text-gray-700 leading-relaxed cursor-pointer select-none group-hover:text-violet-800 transition-colors">
                      <span className="font-bold text-violet-600 mr-1">Langkah {idx + 1}:</span>
                      {step}
                    </label>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-gray-400 italic mt-2.5 text-center bg-gray-50 p-2 rounded-xl">
                Centang langkah di atas untuk mempermudah Anda melacak tahapan konseling yang telah sukses dikerjakan.
              </p>
            </div>
          </div>
        )}
          </div>
        </div>
      )}

      {/* Add student Modal overlay */}
      {showAddModal && (
        <div className="fixed inset-0 bg-[#0b1c30]/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <form
            onSubmit={handleAddSubmit}
            className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl relative border border-[#bcc9c6]/40 animate-in zoom-in-95 duration-200 space-y-4"
          >
            <button
              type="button"
              onClick={() => setShowAddModal(false)}
              className="absolute top-4 right-4 p-1.5 hover:bg-gray-100 rounded-full transition-colors"
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>
            <div className="border-b border-[#bcc9c6]/20 pb-3">
              <h3 className="text-lg font-bold text-[#0b1c30]">
                Tambah Data Siswa Baru
              </h3>
              <p className="text-xs text-[#3d4947] opacity-75">
                Silakan isi data diri siswa di bawah dengan benar.
              </p>
            </div>

            {/* Form Fields */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#0b1c30]">NISN</label>
              <input
                type="text"
                value={newNis}
                onChange={(e) => setNewNis(e.target.value.replace(/\D/g, ''))}
                placeholder="Misal: 0118019827 (10 digit)"
                maxLength={10}
                required
                className="w-full bg-[#f8f9ff] border border-[#bcc9c6]/40 rounded-xl px-3.5 py-2.5 text-sm text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-[#00685f]/50"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-[#0b1c30]">Nama Lengkap</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nama lengkap siswa"
                required
                className="w-full bg-[#f8f9ff] border border-[#bcc9c6]/40 rounded-xl px-3.5 py-2.5 text-sm text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-[#00685f]/50"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#0b1c30]">Kelas</label>
                <select
                  value={newClass}
                  onChange={(e) => setNewClass(e.target.value)}
                  className="w-full bg-[#f8f9ff] border border-[#bcc9c6]/40 rounded-xl px-3.5 py-2.5 text-sm text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-[#00685f]/50 cursor-pointer"
                >
                  {activeCounselor && activeCounselor.allowedClasses && activeCounselor.allowedClasses.length > 0 ? (
                    activeCounselor.allowedClasses.map((cls) => {
                      const optVal = cls.startsWith('Kelas ') ? cls : `Kelas ${cls}`;
                      return (
                        <option key={optVal} value={optVal}>
                          {optVal}
                        </option>
                      );
                    })
                  ) : (
                    [
                      'Kelas 7A', 'Kelas 7B', 'Kelas 7C', 'Kelas 7D', 'Kelas 7F',
                      'Kelas 8A', 'Kelas 8B', 'Kelas 8C', 'Kelas 8D', 'Kelas 8E', 'Kelas 8F', 'Kelas 8G',
                      'Kelas 9A', 'Kelas 9B', 'Kelas 9C', 'Kelas 9D', 'Kelas 9E', 'Kelas 9F', 'Kelas 9G'
                    ].map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#0b1c30]">Gender</label>
                <div className="flex bg-[#eff4ff] p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setNewGender('L')}
                    className={`flex-1 text-center py-2 text-xs font-bold rounded-lg transition-all ${
                      newGender === 'L'
                        ? 'bg-white text-[#00685f] shadow-sm'
                        : 'text-[#3d4947] hover:text-[#00685f]'
                    }`}
                  >
                    Laki-laki
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewGender('P')}
                    className={`flex-1 text-center py-2 text-xs font-bold rounded-lg transition-all ${
                      newGender === 'P'
                        ? 'bg-white text-[#00685f] shadow-sm'
                        : 'text-[#3d4947] hover:text-[#00685f]'
                    }`}
                  >
                    Perempuan
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-4 flex gap-3 border-t border-[#bcc9c6]/20">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 rounded-xl text-xs font-bold text-gray-700 transition-colors"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold transition-all shadow-sm active:scale-97 cursor-pointer"
              >
                Simpan Siswa
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Detail Siswa Modal (Dibuka saat klik baris siswa) */}
      {selectedDetailStudent && (() => {
        const s = students.find((item) => item.id === selectedDetailStudent.id) || selectedDetailStudent;
        const netPoints = Math.max(0, s.violationPoints - (s.achievementPoints || 0));
        const absenNo = absenNumberMap.get(s.id) || '-';
        const statusBadge =
          netPoints >= 50
            ? { label: `${netPoints} Poin (Kritis)`, cls: 'bg-rose-50 text-rose-700 border-rose-200' }
            : netPoints > 0
              ? { label: `${netPoints} Poin (Pendampingan)`, cls: 'bg-amber-50 text-amber-800 border-amber-200' }
              : { label: `0 Poin (Prima)`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };

        return (
          <div
            className="fixed inset-0 bg-[#0b1c30]/60 backdrop-blur-xs flex items-center justify-center z-50 p-4"
            onClick={() => {
              setSelectedDetailStudent(null);
              setConfirmDeleteStudentId(null);
            }}
          >
            <div
              className="bg-white rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-5 shadow-2xl border border-[#bcc9c6]/40 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header Profil Ringkas */}
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-100">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-full bg-[#D6EFE9] text-[#1A5C4A] flex items-center justify-center font-extrabold text-sm shrink-0 overflow-hidden">
                    {s.avatarUrl ? (
                      <img src={s.avatarUrl} alt={s.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <span>{s.initials}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-extrabold text-[#0b1c30] leading-snug break-words">{s.name}</h3>
                    <p className="text-xs text-[#3d4947] font-semibold mt-0.5">
                      Absen {absenNo} • Kelas {formatShortClassLabel(s.class)} • NISN: {s.nisn || s.nis || '-'}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusBadge.cls}`}>
                        {statusBadge.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-[#3d4947]">
                        {s.bkServicesCount} Sesi BK
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    setConfirmDeleteStudentId(null);
                  }}
                  className="p-1.5 hover:bg-gray-100 rounded-full text-gray-500 cursor-pointer shrink-0"
                  aria-label="Tutup detail siswa"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Aksi Utama: Konseling & Panggil Orang Tua */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    onNavigateToForm('tambah-layanan', s.id);
                  }}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 bg-[#1A5C4A] hover:bg-[#144739] text-white rounded-xl text-xs font-extrabold transition-all cursor-pointer shadow-xs"
                >
                  <HeartHandshake className="w-4 h-4" />
                  <span>Konseling</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    onNavigateToForm('panggilan-ortu', s.name);
                  }}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-xl text-xs font-extrabold transition-all cursor-pointer"
                >
                  <Mail className="w-4 h-4 text-amber-700" />
                  <span>Panggil Orang Tua</span>
                </button>
              </div>

              {/* Daftar Aksi Lanjutan */}
              <div className="border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden bg-white">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    if (onNavigateToProfile) onNavigateToProfile(s.id);
                    else setShowDossierModal(s);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#0b1c30] hover:bg-[#f8faf9] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <User className="w-4 h-4 text-[#1A5C4A]" />
                    <span>Profil Lengkap</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-400" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    setEditingStudent(s);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#0b1c30] hover:bg-[#f8faf9] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Edit3 className="w-4 h-4 text-[#1A5C4A]" />
                    <span>Edit</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-400" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const sViolations = violations.filter((v) => doesStudentMatchRecord(v, s));
                    const sServices = services.filter((sv) => doesServiceMatchStudent(sv, s));
                    downloadStudentRecapPDF(s, sViolations, sServices);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#0b1c30] hover:bg-[#f8faf9] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Download className="w-4 h-4 text-[#1A5C4A]" />
                    <span>Unduh PDF</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-400" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    setShowDossierModal(s);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#0b1c30] hover:bg-[#f8faf9] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <History className="w-4 h-4 text-[#1A5C4A]" />
                    <span>Riwayat BK</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-400" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    setDiagnosisStudent(s);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#0b1c30] hover:bg-[#f8faf9] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Brain className="w-4 h-4 text-[#1A5C4A]" />
                    <span>Diagnosa AI</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-400" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    setEmailDraftData({
                      studentName: s.name,
                      studentClass: s.class,
                      studentNis: s.nisn || s.nis,
                      netPoints,
                      riskLevel: s.violationPoints >= 50 ? 'Kritis' : s.violationPoints >= 25 ? 'Perhatian Khusus' : 'Sedang'
                    });
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#0b1c30] hover:bg-[#f8faf9] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Mail className="w-4 h-4 text-[#1A5C4A]" />
                    <span>Kirim Email Notifikasi</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-400" />
                </button>
              </div>

              {/* Aksi Hapus Siswa (konfirmasi aman 2 langkah di dalam modal) */}
              <div className="pt-1">
                {confirmDeleteStudentId === s.id ? (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2.5">
                    <p className="text-xs font-bold text-rose-900 leading-relaxed">
                      Hapus {s.name} ({s.class}) saja? Siswa lain tidak akan terhapus.
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteStudentId(null)}
                        className="px-3 py-1.5 rounded-xl bg-white border border-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!isValidDeleteId(s.id)) {
                            showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
                            return;
                          }
                          onDeleteStudent(s.id);
                          setConfirmDeleteStudentId(null);
                          setSelectedDetailStudent(null);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Ya, Hapus 1 Ini Saja
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteStudentId(s.id)}
                    className="w-full py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Siswa</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {activeRole === 'guru_bk' && assignedRombels.length > 0 && onToggleShowAllSchoolStudents && (
        <RombelScopeToggle
          showAllSchoolStudents={Boolean(showAllSchoolStudents)}
          onToggle={onToggleShowAllSchoolStudents}
          assignedRombels={assignedRombels}
          assignedCount={assignedOnlyStudentsCount ?? students.length}
          totalSchoolCount={totalSchoolStudentsCount ?? students.length}
        />
      )}

      {/* Header Ringkas Menu Siswa (Hanya 3 tombol aman + 1 baris statistik) */}
      <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 shadow-2xs p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#0b1c30] tracking-tight">Data Siswa</h1>
          <p className="text-xs font-semibold text-[#3d4947] mt-0.5">
            {(isLoadingPage || isLoadingCounts) && studentStats.total === 0
              ? 'Memuat data siswa dari Cloud...'
              : `${studentStats.total} Siswa`} &bull; L:{studentStats.totalL} / P:{studentStats.totalP} &bull; Kritis:{' '}
            <span className={studentStats.kritisCount > 0 ? 'text-rose-600 font-extrabold' : 'text-[#1A5C4A] font-bold'}>
              {studentStats.kritisCount}
            </span>
            {isAmpuFilterActive && typeof totalSchoolStudentsCount === 'number' && totalSchoolStudentsCount > studentStats.total && (
              <span className="text-[#00685f] font-bold">
                {' '}&bull; dari total {totalSchoolStudentsCount} siswa sekolah ({assignedRombels.length} rombel ampu)
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#1A5C4A] hover:bg-[#144739] text-white rounded-xl text-xs font-extrabold transition-all shadow-2xs cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Tambah Siswa</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetCsvImportState();
              setShowImportCsvModal(true);
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-extrabold transition-all shadow-2xs cursor-pointer"
            title="Import banyak siswa sekaligus dari file CSV"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV</span>
          </button>
          {onNavigateToTab && (
            <button
              type="button"
              onClick={() => onNavigateToTab('kelola-guru-piket')}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#00685f]/30 bg-[#e6f4f1] hover:bg-[#00685f] text-[#00685f] hover:text-white rounded-xl text-xs font-extrabold transition-all cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Kelola Guru Pencatat</span>
            </button>
          )}
          <button
            type="button"
            onClick={handlePrintClassRecap}
            className="flex items-center gap-1.5 px-3 py-2 border border-[#bcc9c6]/60 bg-white hover:bg-gray-50 text-[#0b1c30] rounded-xl text-xs font-bold transition-all cursor-pointer"
            title="Cetak rekapitulasi data disiplin seluruh siswa terfilter ke PDF"
          >
            <Printer className="w-3.5 h-3.5 text-[#1A5C4A]" />
            <span>Cetak Rekap (PDF)</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadCSV}
            className="flex items-center gap-1.5 px-3 py-2 border border-[#bcc9c6]/60 bg-white hover:bg-gray-50 text-[#0b1c30] rounded-xl text-xs font-bold transition-all cursor-pointer"
            title="Unduh data siswa terfilter ke CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#1A5C4A]" />
            <span>Unduh CSV</span>
          </button>
        </div>
      </div>

      {/* Collapsible Filter Bar (Sticky) */}
      <div className="sticky top-0 z-20 bg-white rounded-2xl border border-[#bcc9c6]/40 shadow-xs p-3 space-y-2.5">
        {/* Baris 1: Search + Tombol Filter */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              placeholder="Cari nama atau NISN..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-8 py-2 bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl text-xs font-semibold text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-[#1A5C4A] placeholder:text-gray-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs font-bold cursor-pointer"
                aria-label="Hapus pencarian"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsFilterOpen((prev) => !prev)}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-all cursor-pointer shrink-0 ${
              isFilterOpen || hasActiveFilter
                ? 'bg-[#D6EFE9] text-[#1A5C4A] border-[#1A5C4A]/30'
                : 'bg-[#f8faf9] text-[#0b1c30] border-[#bcc9c6]/50 hover:bg-gray-100'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filter</span>
            {isFilterOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Baris Filter Cepat Jenis Kelamin [Semua] [L] [P] + Ringkasan */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px] font-semibold text-[#3d4947]">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-extrabold text-[#3d4947] uppercase tracking-wider">
              JK:
            </span>
            <div className="inline-flex bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl p-0.5">
              {(['Semua', 'L', 'P'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setFilterGender(g)}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                    filterGender === g
                      ? 'bg-[#00685f] text-white shadow-2xs'
                      : 'text-[#3d4947] hover:text-[#00685f]'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
            <span className="hidden sm:inline truncate text-[#3d4947]/80">{filterSummaryText}</span>
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setFilterClass('Semua Kelas');
                setFilterGender('Semua');
                setFilterDisciplineStatus('semua');
                setSortBy('class-name-asc');
                setSearchQuery('');
              }}
              className="text-rose-600 hover:underline font-bold shrink-0 cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>

        {/* Baris 2: Panel Filter Lanjutan (Dilipat by default) */}
        {isFilterOpen && (
          <div className="pt-2.5 border-t border-gray-100 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* KELAS */}
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#3d4947] uppercase tracking-wider block">
                  Kelas
                </label>
                <select
                  value={filterClass}
                  onChange={(e) => setFilterClass(e.target.value)}
                  className="w-full bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl text-xs font-semibold py-2 px-3 text-[#0b1c30] cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#1A5C4A]"
                >
                  {classesList.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>

              {/* GENDER */}
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#3d4947] uppercase tracking-wider block">
                  Gender
                </label>
                <div className="flex bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl p-0.5">
                  {(['Semua', 'L', 'P'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setFilterGender(g)}
                      className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                        filterGender === g
                          ? 'bg-[#1A5C4A] text-white shadow-2xs'
                          : 'text-[#3d4947] hover:text-[#1A5C4A]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              {/* URUTKAN (Tepat 3 pilihan sesuai spesifikasi) */}
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#3d4947] uppercase tracking-wider block">
                  Urutkan
                </label>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'class-name-asc' | 'name-asc' | 'points-desc')}
                  className="w-full bg-[#f8faf9] border border-[#bcc9c6]/50 rounded-xl text-xs font-semibold py-2 px-3 text-[#0b1c30] cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#1A5C4A]"
                >
                  <option value="class-name-asc">Per Kelas lalu Nama A-Z</option>
                  <option value="name-asc">Nama A-Z (Semua Kelas Campur)</option>
                  <option value="points-desc">Poin Tertinggi / Poin Terendah</option>
                </select>
              </div>
            </div>

            {/* STATUS DISIPLIN */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-extrabold text-[#3d4947] uppercase tracking-wider mr-1">
                Status Disiplin:
              </span>
              {[
                { id: 'semua', label: 'Semua' },
                { id: 'prima', label: 'Prima (0)' },
                { id: 'pendampingan', label: 'Pendampingan (1-49)' },
                { id: 'kritis', label: 'Kritis (≥50)' },
                { id: 'apresiasi', label: 'Berprestasi' },
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilterDisciplineStatus(chip.id as any)}
                  className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    filterDisciplineStatus === chip.id
                      ? 'bg-[#1A5C4A] text-white shadow-2xs'
                      : 'bg-[#f8faf9] text-[#3d4947] border border-[#bcc9c6]/40 hover:border-[#1A5C4A]/40'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Daftar Siswa Ringkas (Paginasi 50 siswa/halaman agar hemat reads Firebase) */}
      <div className="bg-white rounded-2xl border border-[#bcc9c6]/40 shadow-2xs overflow-hidden">
        {/* Pagination Info Header */}
        <div className="px-4 py-2.5 bg-[#f8faf9] border-b border-[#bcc9c6]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-bold text-[#3d4947]">
            <span>
              Halaman <strong className="text-[#00685f]">{pageNumber}</strong> &bull; Menampilkan{' '}
              <strong className="text-[#0b1c30]">{filteredStudents.length}</strong> siswa (maks. 50/halaman)
              {studentStats.total > 0 ? ` dari ${studentStats.total} total siswa` : ''}
            </span>
            {isLoadingPage && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#00685f]">
                <span className="w-2.5 h-2.5 rounded-full border-2 border-[#00685f] border-t-transparent animate-spin" />
                Memuat...
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pageNumber <= 1 || isLoadingPage}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-xl border border-[#bcc9c6]/60 bg-white hover:bg-gray-50 disabled:opacity-40 text-xs font-extrabold text-[#0b1c30] cursor-pointer disabled:cursor-not-allowed"
            >
              &larr; Sebelumnya
            </button>
            <button
              type="button"
              disabled={!hasNextPage || !nextCursorDoc || isLoadingPage}
              onClick={() => {
                if (!nextCursorDoc) return;
                setCursorStack((prev) => {
                  const next = [...prev];
                  next[pageNumber] = nextCursorDoc;
                  return next;
                });
                setPageNumber((p) => p + 1);
              }}
              className="px-3 py-1.5 rounded-xl bg-[#00685f] hover:bg-[#005049] disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer disabled:cursor-not-allowed"
            >
              Berikutnya &rarr;
            </button>
          </div>
        </div>

        {isLoadingPage && filteredStudents.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-2.5">
            <div className="w-8 h-8 rounded-full border-4 border-[#00685f]/20 border-t-[#00685f] animate-spin mx-auto" />
            <p className="text-xs font-bold text-[#3d4947]">Mengambil 50 siswa halaman {pageNumber} dari server...</p>
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-full bg-gray-100 text-gray-400 flex items-center justify-center mx-auto">
              <Search className="w-5 h-5" />
            </div>
            <h4 className="font-extrabold text-[#0b1c30] text-sm">Tidak ada data siswa ditemukan</h4>
            <p className="text-xs text-[#3d4947] max-w-xs mx-auto">
              Ubah kata kunci pencarian atau reset filter untuk melihat daftar siswa.
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setFilterClass('Semua Kelas');
                  setFilterGender('Semua');
                  setFilterDisciplineStatus('semua');
                  setSortBy('class-name-asc');
                  setSearchQuery('');
                }}
                className="mt-1 px-4 py-2 bg-[#1A5C4A] text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : (
          <div className="max-h-[calc(100vh-250px)] min-h-[420px] overflow-y-auto divide-y divide-gray-100">
            {/* Header Kolom Tabel Siswa: NISN - Nama - Kelas - Jenis Kelamin */}
            <div className="hidden sm:grid sm:grid-cols-[44px_120px_minmax(0,1.6fr)_84px_64px_96px_20px] items-center gap-2 px-4 py-2 bg-[#f8faf9] border-b border-gray-200 text-[10px] font-extrabold uppercase tracking-wider text-[#3d4947]">
              <span className="text-center">No</span>
              <span>NISN</span>
              <span>Nama Siswa</span>
              <span>Kelas</span>
              <span className="text-center">JK</span>
              <span className="text-right">Poin</span>
              <span />
            </div>
            {sortBy === 'class-name-asc'
              ? groupedStudentSections.map((section) => (
                  <div key={section.classKey}>
                    {/* Sticky Header Kelas */}
                    <div className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-xs border-y border-slate-200 px-4 py-2 flex items-center justify-between">
                      <span className="text-xs font-extrabold tracking-wide text-[#0b1c30]">
                        KELAS {section.label} - {section.students.length} Siswa
                      </span>
                    </div>

                    <div className="divide-y divide-gray-100">
                      {section.students.map((student) => {
                        const netPoints = Math.max(0, student.violationPoints - (student.achievementPoints || 0));
                        const absenNo = absenNumberMap.get(student.id) || '-';
                        const nisnDisplay = String(student.nisn || student.nis || '').trim() || '-';
                        const classDisplay = formatShortClassLabel(student.class) || student.class || '-';
                        const genderCode = getStudentGenderCode(student);
                        const genderBadgeClass =
                          genderCode === 'L'
                            ? 'bg-sky-50 text-sky-700 border-sky-200'
                            : genderCode === 'P'
                              ? 'bg-pink-50 text-pink-700 border-pink-200'
                              : 'bg-gray-50 text-gray-500 border-gray-200';
                        const badgeClass =
                          netPoints >= 50
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : netPoints > 0
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200';

                        return (
                          <button
                            key={student.id}
                            type="button"
                            onClick={() => setSelectedDetailStudent(student)}
                            className="w-full min-h-[64px] px-3.5 sm:px-4 py-2.5 flex sm:grid sm:grid-cols-[44px_120px_minmax(0,1.6fr)_84px_64px_96px_20px] items-center justify-between gap-2 sm:gap-2 bg-white hover:bg-[#f8faf9] transition-colors text-left cursor-pointer"
                          >
                            {/* Mobile layout */}
                            <div className="flex sm:hidden items-center gap-3 min-w-0 flex-1">
                              <span className="w-6 text-center text-xs font-extrabold text-[#3d4947] shrink-0">
                                {absenNo}
                              </span>
                              <div className="w-9 h-9 rounded-full bg-[#D6EFE9] text-[#1A5C4A] flex items-center justify-center font-extrabold text-xs shrink-0 overflow-hidden">
                                {student.avatarUrl ? (
                                  <img
                                    src={student.avatarUrl}
                                    alt={student.name}
                                    className="w-full h-full object-cover"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <span>{student.initials}</span>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-extrabold text-[#0b1c30] truncate leading-snug">
                                  {student.name}
                                </p>
                                <p className="text-[11px] text-[#3d4947] font-semibold truncate mt-0.5 font-mono">
                                  {nisnDisplay} &bull; {classDisplay} &bull; JK: {genderCode || '-'}
                                </p>
                              </div>
                            </div>

                            {/* Desktop/Tablet 4-column layout: NISN - Nama - Kelas - Jenis Kelamin */}
                            <span className="hidden sm:inline text-center text-xs font-extrabold text-[#3d4947]">
                              {absenNo}
                            </span>
                            <span className="hidden sm:inline text-xs font-mono font-bold text-[#3d4947] truncate">
                              {nisnDisplay}
                            </span>
                            <div className="hidden sm:flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-full bg-[#D6EFE9] text-[#1A5C4A] flex items-center justify-center font-extrabold text-[11px] shrink-0 overflow-hidden">
                                {student.avatarUrl ? (
                                  <img
                                    src={student.avatarUrl}
                                    alt={student.name}
                                    className="w-full h-full object-cover"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <span>{student.initials}</span>
                                )}
                              </div>
                              <span className="text-sm font-extrabold text-[#0b1c30] truncate">
                                {student.name}
                              </span>
                            </div>
                            <span className="hidden sm:inline text-xs font-extrabold text-[#0b1c30] truncate">
                              {classDisplay}
                            </span>

                            <div className="hidden sm:flex justify-center">
                              <span
                                className={`w-7 h-7 inline-flex items-center justify-center rounded-lg text-[11px] font-extrabold border ${genderBadgeClass}`}
                                title={genderCode === 'L' ? 'Laki-laki' : genderCode === 'P' ? 'Perempuan' : 'Belum diisi'}
                              >
                                {genderCode || '-'}
                              </span>
                            </div>
                            <div className="hidden sm:flex justify-end">
                              <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${badgeClass}`}>
                                {netPoints} Poin
                              </span>
                            </div>
                            <ChevronRight className="hidden sm:block w-4 h-4 text-gray-400 justify-self-end" />

                            {/* Mobile right badges */}
                            <div className="flex sm:hidden items-center gap-1.5 shrink-0">
                              <span
                                className={`w-7 h-7 inline-flex items-center justify-center rounded-lg text-[11px] font-extrabold border ${genderBadgeClass}`}
                                title={genderCode === 'L' ? 'Laki-laki' : genderCode === 'P' ? 'Perempuan' : 'Belum diisi'}
                              >
                                {genderCode || '-'}
                              </span>
                              <span className={`px-2 py-1 rounded-full text-[11px] font-bold border ${badgeClass}`}>
                                {netPoints} Poin
                              </span>
                              <ChevronRight className="w-4 h-4 text-gray-400" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              : filteredStudents.map((student, index) => {
                  const netPoints = Math.max(0, student.violationPoints - (student.achievementPoints || 0));
                  const nisnDisplay = String(student.nisn || student.nis || '').trim() || '-';
                  const classDisplay = formatShortClassLabel(student.class) || student.class || '-';
                  const genderCode = getStudentGenderCode(student);
                  const genderBadgeClass =
                    genderCode === 'L'
                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                      : genderCode === 'P'
                        ? 'bg-pink-50 text-pink-700 border-pink-200'
                        : 'bg-gray-50 text-gray-500 border-gray-200';
                  const badgeClass =
                    netPoints >= 50
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : netPoints > 0
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200';

                  return (
                    <button
                      key={student.id}
                      type="button"
                      onClick={() => setSelectedDetailStudent(student)}
                      className="w-full min-h-[64px] px-3.5 sm:px-4 py-2.5 flex sm:grid sm:grid-cols-[44px_120px_minmax(0,1.6fr)_84px_64px_96px_20px] items-center justify-between gap-2 sm:gap-2 bg-white hover:bg-[#f8faf9] transition-colors text-left cursor-pointer"
                    >
                      <div className="flex sm:hidden items-center gap-3 min-w-0 flex-1">
                        <span className="w-6 text-center text-xs font-extrabold text-[#3d4947] shrink-0">
                          {index + 1}
                        </span>
                        <div className="w-9 h-9 rounded-full bg-[#D6EFE9] text-[#1A5C4A] flex items-center justify-center font-extrabold text-xs shrink-0 overflow-hidden">
                          {student.avatarUrl ? (
                            <img
                              src={student.avatarUrl}
                              alt={student.name}
                              className="w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <span>{student.initials}</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-extrabold text-[#0b1c30] truncate leading-snug">
                            {student.name}
                          </p>
                          <p className="text-[11px] text-[#3d4947] font-semibold truncate mt-0.5 font-mono">
                            {nisnDisplay} &bull; {classDisplay} &bull; JK: {genderCode || '-'}
                          </p>
                        </div>
                      </div>

                      <span className="hidden sm:inline text-center text-xs font-extrabold text-[#3d4947]">
                        {index + 1}
                      </span>
                      <span className="hidden sm:inline text-xs font-mono font-bold text-[#3d4947] truncate">
                        {nisnDisplay}
                      </span>
                      <div className="hidden sm:flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[#D6EFE9] text-[#1A5C4A] flex items-center justify-center font-extrabold text-[11px] shrink-0 overflow-hidden">
                          {student.avatarUrl ? (
                            <img
                              src={student.avatarUrl}
                              alt={student.name}
                              className="w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <span>{student.initials}</span>
                          )}
                        </div>
                        <span className="text-sm font-extrabold text-[#0b1c30] truncate">
                          {student.name}
                        </span>
                      </div>
                      <span className="hidden sm:inline text-xs font-extrabold text-[#0b1c30] truncate">
                        {classDisplay}
                      </span>

                      <div className="hidden sm:flex justify-center">
                        <span
                          className={`w-7 h-7 inline-flex items-center justify-center rounded-lg text-[11px] font-extrabold border ${genderBadgeClass}`}
                          title={genderCode === 'L' ? 'Laki-laki' : genderCode === 'P' ? 'Perempuan' : 'Belum diisi'}
                        >
                          {genderCode || '-'}
                        </span>
                      </div>
                      <div className="hidden sm:flex justify-end">
                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${badgeClass}`}>
                          {netPoints} Poin
                        </span>
                      </div>
                      <ChevronRight className="hidden sm:block w-4 h-4 text-gray-400 justify-self-end" />

                      <div className="flex sm:hidden items-center gap-1.5 shrink-0">
                        <span
                          className={`w-7 h-7 inline-flex items-center justify-center rounded-lg text-[11px] font-extrabold border ${genderBadgeClass}`}
                          title={genderCode === 'L' ? 'Laki-laki' : genderCode === 'P' ? 'Perempuan' : 'Belum diisi'}
                        >
                          {genderCode || '-'}
                        </span>
                        <span className={`px-2 py-1 rounded-full text-[11px] font-bold border ${badgeClass}`}>
                          {netPoints} Poin
                        </span>
                        <ChevronRight className="w-4 h-4 text-gray-400" />
                      </div>
                    </button>
                  );
                })}
          </div>
        )}
        {/* Footer Pagination Controls */}
        <div className="px-4 py-3 bg-[#f8faf9] border-t border-[#bcc9c6]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#3d4947]">
            Halaman {pageNumber} &bull; {filteredStudents.length} siswa ditampilkan
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pageNumber <= 1 || isLoadingPage}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              className="px-3.5 py-1.5 rounded-xl border border-[#bcc9c6]/60 bg-white hover:bg-gray-50 disabled:opacity-40 text-xs font-extrabold text-[#0b1c30] cursor-pointer disabled:cursor-not-allowed"
            >
              &larr; Sebelumnya
            </button>
            <button
              type="button"
              disabled={!hasNextPage || !nextCursorDoc || isLoadingPage}
              onClick={() => {
                if (!nextCursorDoc) return;
                setCursorStack((prev) => {
                  const next = [...prev];
                  next[pageNumber] = nextCursorDoc;
                  return next;
                });
                setPageNumber((p) => p + 1);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-[#00685f] hover:bg-[#005049] disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer disabled:cursor-not-allowed"
            >
              Berikutnya &rarr;
            </button>
          </div>
        </div>
      </div>

      {/* MODAL EDIT PROFIL SISWA */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-md w-full overflow-hidden border border-[#bcc9c6]/30 shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col">
            <div className="p-5 border-b border-[#bcc9c6]/20 bg-[#f8f9ff] flex justify-between items-center">
              <div>
                <h3 className="font-extrabold text-[#0b1c30] text-base flex items-center gap-2">
                  <Edit3 className="w-5 h-5 text-[#00685f]" />
                  <span>Edit Profil Siswa</span>
                </h3>
                <p className="text-xs text-[#3d4947]/70 font-semibold mt-0.5">
                  Perbarui NISN, nama, kelas, atau gender siswa
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="p-1.5 hover:bg-gray-200 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (onUpdateStudent && editingStudent) {
                  onUpdateStudent(editingStudent);
                  showToast(`Data siswa ${editingStudent.name} berhasil diperbarui!`, 'success');
                }
                setEditingStudent(null);
              }}
              className="p-6 space-y-4 text-xs"
            >
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                  NISN
                </label>
                <input
                  type="text"
                  required
                  value={editingStudent.nisn || editingStudent.nis || ''}
                  onChange={(e) =>
                    setEditingStudent({
                      ...editingStudent,
                      nisn: e.target.value,
                      nis: e.target.value,
                    })
                  }
                  className="w-full bg-[#f8f9ff] border border-[#bcc9c6]/40 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                  Nama Lengkap Siswa
                </label>
                <input
                  type="text"
                  required
                  value={editingStudent.name}
                  onChange={(e) => setEditingStudent({ ...editingStudent, name: e.target.value })}
                  className="w-full bg-[#f8f9ff] border border-[#bcc9c6]/40 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                    Kelas
                  </label>
                  <input
                    type="text"
                    required
                    value={editingStudent.class}
                    onChange={(e) => setEditingStudent({ ...editingStudent, class: e.target.value })}
                    className="w-full bg-[#f8f9ff] border border-[#bcc9c6]/40 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                    Jenis Kelamin
                  </label>
                  <select
                    value={editingStudent.gender}
                    onChange={(e) => setEditingStudent({ ...editingStudent, gender: e.target.value as 'L' | 'P' })}
                    className="w-full bg-[#f8f9ff] border border-[#bcc9c6]/40 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#0b1c30] focus:outline-none focus:ring-1 focus:ring-[#00685f] cursor-pointer"
                  >
                    <option value="L">Laki-laki (L)</option>
                    <option value="P">Perempuan (P)</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 flex gap-3 border-t border-[#bcc9c6]/20">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 rounded-xl text-xs font-bold text-gray-700 transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-[#00685f] hover:bg-[#005049] text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIT PELANGGARAN */}
      {editingViolation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full overflow-hidden border border-[#bcc9c6]/30 shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-[#bcc9c6]/20 bg-gray-50 flex justify-between items-center">
              <div>
                <h3 className="font-extrabold text-[#0b1c30] text-lg flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-[#ba1a1a]" />
                  <span>Edit Catatan Pelanggaran</span>
                </h3>
                <p className="text-xs text-gray-500 font-semibold mt-0.5">
                  Siswa: {editingViolation.studentName} ({editingViolation.studentClass})
                </p>
              </div>
              <button
                onClick={() => setEditingViolation(null)}
                className="p-1.5 hover:bg-gray-200 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (onUpdateViolation) {
                  onUpdateViolation(editingViolation);
                }
                setEditingViolation(null);
                showToast('Catatan pelanggaran berhasil diperbarui.', 'success');
              }}
              className="p-6 space-y-4 overflow-y-auto flex-1 text-xs"
            >
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Kategori Pelanggaran</label>
                  <input
                    type="text"
                    required
                    value={editingViolation.category}
                    onChange={(e) => setEditingViolation({ ...editingViolation, category: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Bobot Pelanggaran</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={editingViolation.pointsAdded}
                    onChange={(e) => setEditingViolation({ ...editingViolation, pointsAdded: Number(e.target.value) })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={editingViolation.date}
                    onChange={(e) => setEditingViolation({ ...editingViolation, date: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Waktu</label>
                  <input
                    type="time"
                    required
                    value={editingViolation.time}
                    onChange={(e) => setEditingViolation({ ...editingViolation, time: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Lokasi</label>
                  <input
                    type="text"
                    required
                    value={editingViolation.location}
                    onChange={(e) => setEditingViolation({ ...editingViolation, location: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Pelapor (Guru / Staff)</label>
                  <input
                    type="text"
                    required
                    value={editingViolation.reportedBy}
                    onChange={(e) => setEditingViolation({ ...editingViolation, reportedBy: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase">Keterangan Kejadian</label>
                <textarea
                  rows={2}
                  required
                  value={editingViolation.notes}
                  onChange={(e) => setEditingViolation({ ...editingViolation, notes: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f] resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Pihak yang Menangani</label>
                  <select
                    value={editingViolation.handledBy || 'Belum Ditangani'}
                    onChange={(e) => setEditingViolation({ 
                      ...editingViolation, 
                      handledBy: e.target.value as any 
                    })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f] cursor-pointer"
                  >
                    <option value="Belum Ditangani">Belum Ditangani</option>
                    <option value="Wali Kelas">Wali Kelas</option>
                    <option value="Guru BK">Guru BK</option>
                    <option value="Wali Kelas & Guru BK">Wali Kelas & Guru BK</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Progress Penanganan</label>
                  <input
                    type="text"
                    placeholder="Siswa dipanggil, diberikan nasihat, dsb..."
                    value={editingViolation.handlingProgress || ''}
                    onChange={(e) => setEditingViolation({ ...editingViolation, handlingProgress: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-[#bcc9c6]/20">
                <button
                  type="button"
                  onClick={() => setEditingViolation(null)}
                  className="flex-1 py-2.5 px-4 border border-gray-300 hover:bg-gray-50 text-gray-700 font-extrabold rounded-xl transition-all active:scale-97 cursor-pointer text-center"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 px-4 bg-[#00685f] hover:bg-[#005049] text-white font-extrabold rounded-xl transition-all shadow-md active:scale-97 cursor-pointer text-center"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIT LAYANAN BK */}
      {editingService && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full overflow-hidden border border-[#bcc9c6]/30 shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-[#bcc9c6]/20 bg-gray-50 flex justify-between items-center">
              <div>
                <h3 className="font-extrabold text-[#0b1c30] text-lg flex items-center gap-2">
                  <HeartHandshake className="w-5 h-5 text-[#00685f]" />
                  <span>Edit Rekam Layanan BK</span>
                </h3>
                <p className="text-xs text-gray-500 font-semibold mt-0.5">
                  Arsip Sesi Bimbingan & Konseling
                </p>
              </div>
              <button
                onClick={() => setEditingService(null)}
                className="p-1.5 hover:bg-gray-200 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (onUpdateService) {
                  onUpdateService(editingService);
                }
                setEditingService(null);
                showToast('Data layanan BK berhasil diperbarui.', 'success');
              }}
              className="p-6 space-y-4 overflow-y-auto flex-1 text-xs"
            >
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase">Jenis Layanan BK</label>
                <select
                  value={editingService.serviceType}
                  onChange={(e) => setEditingService({ ...editingService, serviceType: e.target.value as any })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f] cursor-pointer"
                >
                  <option value="Layanan Orientasi">Layanan Orientasi</option>
                  <option value="Layanan Informasi">Layanan Informasi</option>
                  <option value="Layanan Penempatan dan Penyaluran">Layanan Penempatan dan Penyaluran</option>
                  <option value="Layanan Penguasaan Konten">Layanan Penguasaan Konten</option>
                  <option value="Layanan Konseling Perorangan (Individual)">Layanan Konseling Perorangan (Individual)</option>
                  <option value="Layanan Bimbingan Kelompok">Layanan Bimbingan Kelompok</option>
                  <option value="Layanan Konseling Kelompok">Layanan Konseling Kelompok</option>
                  <option value="Layanan Konsultasi">Layanan Konsultasi</option>
                  <option value="Layanan Mediasi">Layanan Mediasi</option>
                </select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1 col-span-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={editingService.date}
                    onChange={(e) => setEditingService({ ...editingService, date: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2 py-1.5 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Waktu Mulai</label>
                  <input
                    type="time"
                    required
                    value={editingService.startTime}
                    onChange={(e) => setEditingService({ ...editingService, startTime: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2 py-1.5 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Waktu Selesai</label>
                  <input
                    type="time"
                    required
                    value={editingService.endTime}
                    onChange={(e) => setEditingService({ ...editingService, endTime: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-2 py-1.5 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase">Pokok Masalah / Pembahasan</label>
                <input
                  type="text"
                  required
                  value={editingService.problem}
                  onChange={(e) => setEditingService({ ...editingService, problem: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase">Deskripsi Kasus & Analisis</label>
                <textarea
                  rows={2}
                  required
                  value={editingService.description}
                  onChange={(e) => setEditingService({ ...editingService, description: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f] resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Status Kasus</label>
                  <select
                    value={editingService.status}
                    onChange={(e) => setEditingService({ ...editingService, status: e.target.value as any })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f] cursor-pointer"
                  >
                    <option value="Terjadwal">Terjadwal</option>
                    <option value="Selesai">Selesai</option>
                    <option value="Dibatalkan">Dibatalkan</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Rencana Tindak Lanjut</label>
                  <input
                    type="text"
                    required
                    value={editingService.followUp}
                    onChange={(e) => setEditingService({ ...editingService, followUp: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase">Hasil Akhir / Kesepakatan (Output)</label>
                <textarea
                  rows={2}
                  required
                  value={editingService.output}
                  onChange={(e) => setEditingService({ ...editingService, output: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#00685f] resize-none"
                />
              </div>

              <div className="flex gap-3 pt-4 border-t border-[#bcc9c6]/20">
                <button
                  type="button"
                  onClick={() => setEditingService(null)}
                  className="flex-1 py-2.5 px-4 border border-gray-300 hover:bg-gray-50 text-gray-700 font-extrabold rounded-xl transition-all active:scale-97 cursor-pointer text-center"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 px-4 bg-[#00685f] hover:bg-[#005049] text-white font-extrabold rounded-xl transition-all shadow-md active:scale-97 cursor-pointer text-center"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIT POIN APRESIASI */}
      {editingAchievement && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full overflow-hidden border border-[#bcc9c6]/30 shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-[#bcc9c6]/20 bg-gray-50 flex justify-between items-center">
              <div>
                <h3 className="font-extrabold text-[#0b1c30] text-lg flex items-center gap-2">
                  <Award className="w-5 h-5 text-emerald-600" />
                  <span>Edit Bobot Apresiasi Siswa</span>
                </h3>
                <p className="text-xs text-gray-500 font-semibold mt-0.5">
                  Siswa: {editingAchievement.studentName} ({editingAchievement.studentClass})
                </p>
              </div>
              <button
                onClick={() => setEditingAchievement(null)}
                className="p-1.5 hover:bg-gray-200 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (onUpdateAchievement) {
                  onUpdateAchievement(editingAchievement);
                }
                setEditingAchievement(null);
                showToast('Bobot apresiasi berhasil diperbarui.', 'success');
              }}
              className="p-6 space-y-4 overflow-y-auto flex-1 text-xs"
            >
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Kategori</label>
                  <select
                    value={editingAchievement.category}
                    onChange={(e) => setEditingAchievement({ ...editingAchievement, category: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                  >
                    <option value="Akademik">Akademik</option>
                    <option value="Olahraga & Seni">Olahraga & Seni</option>
                    <option value="Kedisiplinan">Kedisiplinan</option>
                    <option value="Sosial">Sosial / Kepedulian</option>
                    <option value="Keagamaan">Keagamaan</option>
                    <option value="Kebersihan">Kebersihan & Lingkungan</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Bobot Apresiasi</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={editingAchievement.pointsReward}
                    onChange={(e) => setEditingAchievement({ ...editingAchievement, pointsReward: Number(e.target.value) })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase">Nama Pencapaian / Aksi Positif</label>
                <input
                  type="text"
                  required
                  value={editingAchievement.achievementName}
                  onChange={(e) => setEditingAchievement({ ...editingAchievement, achievementName: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Tanggal</label>
                  <input
                    type="text"
                    required
                    value={editingAchievement.date}
                    onChange={(e) => setEditingAchievement({ ...editingAchievement, date: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-500 uppercase">Dicatat Oleh</label>
                  <input
                    type="text"
                    required
                    value={editingAchievement.recordedBy}
                    onChange={(e) => setEditingAchievement({ ...editingAchievement, recordedBy: e.target.value })}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase">Konteks / Catatan Ringkas</label>
                <input
                  type="text"
                  value={editingAchievement.notes || ''}
                  onChange={(e) => setEditingAchievement({ ...editingAchievement, notes: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-500 uppercase">Keterangan Tambahan / Catatan Khusus Guru</label>
                <textarea
                  rows={2}
                  value={editingAchievement.extraNotes || ''}
                  onChange={(e) => setEditingAchievement({ ...editingAchievement, extraNotes: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500 resize-none"
                />
              </div>

              <div className="flex gap-3 pt-4 border-t border-[#bcc9c6]/20">
                <button
                  type="button"
                  onClick={() => setEditingAchievement(null)}
                  className="flex-1 py-2.5 px-4 border border-gray-300 hover:bg-gray-50 text-gray-700 font-extrabold rounded-xl transition-all active:scale-97 cursor-pointer text-center"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl transition-all shadow-md active:scale-97 cursor-pointer text-center"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Print-friendly Student Profile Preview Overlay */}
      {printStudent && printData && (
        <div className="fixed inset-0 bg-gray-900/70 backdrop-blur-sm flex items-center justify-center z-50 p-0 sm:p-6 overflow-y-auto print:absolute print:inset-0 print:bg-white print:p-0 print:overflow-visible print:z-0">
          <div className="bg-white rounded-none sm:rounded-2xl w-full max-w-4xl shadow-2xl relative border border-gray-200 flex flex-col max-h-screen sm:max-h-[95vh] overflow-hidden print:max-h-none print:h-auto print:overflow-visible print:border-none print:shadow-none print:p-0">
            
            {/* Top Toolbar (no-print) */}
            <div className="bg-gray-100 border-b border-gray-200 px-6 py-4 flex items-center justify-between gap-4 no-print flex-shrink-0">
              <div className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-teal-700" />
                <div>
                  <h3 className="text-sm font-extrabold text-gray-800 uppercase tracking-wider">
                    Pratinjau Cetak Profil Siswa
                  </h3>
                  <p className="text-[10px] text-gray-500 font-semibold leading-relaxed">
                    Dokumen siap cetak. Gunakan tombol di kanan atau tekan Ctrl+P untuk mencetak melalui peramban.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-extrabold shadow-sm transition-all cursor-pointer hover:shadow active:scale-97"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Sekarang (Print)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintStudent(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-xl text-xs font-bold transition-all cursor-pointer active:scale-97"
                >
                  <X className="w-4 h-4" />
                  <span>Tutup</span>
                </button>
              </div>
            </div>

            {/* Scrollable Printable Sheet Area */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-gray-50 print:bg-white print:p-0 print:overflow-visible">
              
              {/* Paper Sheet Simulation */}
              <div 
                id="print-profile-area" 
                className="bg-white p-8 max-w-[210mm] min-h-[297mm] mx-auto shadow-md border border-gray-200 font-sans text-gray-900 leading-normal print:shadow-none print:border-none print:p-0"
              >
                {/* Print Stylesheet Injector */}
                <style dangerouslySetInnerHTML={{ __html: `
                  @media print {
                    @page {
                      size: A4 portrait;
                      margin: 12mm 12mm 12mm 12mm;
                    }
                    body {
                      background: #ffffff !important;
                      color: #000000 !important;
                      -webkit-print-color-adjust: exact !important;
                      print-color-adjust: exact !important;
                    }
                    /* Hide everything except root wrapper */
                    body > *:not(#root) {
                      display: none !important;
                    }
                    /* Reset wrappers to let contents flow full-height without truncation */
                    #root, #root > div, main, .max-w-7xl, .lg\\:pl-64, .mt-16 {
                      display: block !important;
                      padding: 0 !important;
                      margin: 0 !important;
                      width: 100% !important;
                      max-width: 100% !important;
                      position: static !important;
                      transform: none !important;
                      box-shadow: none !important;
                      border: none !important;
                    }
                    /* Hide sidebar, header, and other controls */
                    header, aside, sidebar, nav, button, .no-print, .no-print-wrapper {
                      display: none !important;
                      height: 0 !important;
                      padding: 0 !important;
                      margin: 0 !important;
                    }
                    #print-profile-area {
                      display: block !important;
                      width: 100% !important;
                      max-width: 100% !important;
                      padding: 0px !important;
                      margin: 0px auto !important;
                      border: none !important;
                      box-shadow: none !important;
                      position: static !important;
                    }
                    /* Ensure tables render correct black-ink borders in print */
                    table {
                      border-collapse: collapse !important;
                      width: 100% !important;
                      page-break-inside: auto !important;
                      break-inside: auto !important;
                    }
                    tr {
                      page-break-inside: avoid !important;
                      break-inside: avoid !important;
                    }
                    th, td {
                      border: 1px solid #000000 !important;
                      padding: 5px 7px !important;
                      text-align: left !important;
                      color: #000000 !important;
                      font-size: 8.5pt !important;
                      word-break: break-word !important;
                    }
                    th {
                      background-color: #f1f5f9 !important;
                      font-weight: bold !important;
                    }
                    /* Standard print utilities */
                    .flex { display: flex !important; }
                    .grid { display: grid !important; }
                    .justify-between { justify-content: space-between !important; }
                    .items-center { align-items: center !important; }
                    .gap-4 { gap: 0.75rem !important; }
                    .grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
                  }
                `}} />

                {/* FORMAL KOP SURAT (Letterhead) */}
                <div className="border-b-4 border-double border-black pb-4 mb-6 text-center relative flex flex-row items-center justify-between gap-4">
                  {/* Left Logo (Government Shield / Placeholder) */}
                  <div className="w-16 h-16 flex-shrink-0 flex items-center justify-center border border-black/10 rounded-sm">
                    <svg className="w-12 h-12 text-gray-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                    </svg>
                  </div>

                  {/* Letterhead Text */}
                  <div className="flex-1 text-center">
                    <h4 className="text-xs font-bold uppercase tracking-wider leading-tight">
                      PEMERINTAH KABUPATEN SEMARANG
                    </h4>
                    <h4 className="text-[11px] font-bold uppercase tracking-wider leading-tight">
                      DINAS PENDIDIKAN, KEBUDAYAAN, KEPEMUDAAN DAN OLAHRAGA
                    </h4>
                    <h2 className="text-base font-extrabold uppercase tracking-wide leading-tight mt-0.5">
                      {getSchoolConfig().schoolName}
                    </h2>
                    <p className="text-[9px] font-semibold text-gray-600 mt-1">
                      {getSchoolConfig().schoolAddress}
                    </p>
                  </div>

                  {/* Right Logo (School Badge Placeholder) */}
                  <div className="w-16 h-16 flex-shrink-0 flex items-center justify-center border border-black/10 rounded-sm">
                    <svg className="w-12 h-12 text-teal-800" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                    </svg>
                  </div>
                </div>

                {/* DOCUMENT TITLE */}
                <div className="text-center mb-6">
                  <h3 className="text-sm font-extrabold uppercase tracking-widest text-black underline">
                    DOKUMEN REKAPITULASI & PROFIL PERKEMBANGAN SISWA
                  </h3>
                  <p className="text-[9px] text-gray-500 font-extrabold uppercase tracking-widest mt-0.5">
                    Sifat: Rahasia Internal Bimbingan Konseling (BK)
                  </p>
                </div>

                {/* STUDENT BIODATA GRID */}
                <div className="grid grid-cols-2 gap-4 border border-black p-4 rounded-lg mb-6 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex">
                      <span className="w-24 font-bold text-gray-500">Nama Siswa</span>
                      <span className="mr-2">:</span>
                      <span className="font-extrabold text-gray-900 uppercase">{printStudent.name}</span>
                    </div>
                    <div className="flex">
                      <span className="w-24 font-bold text-gray-500">NISN</span>
                      <span className="mr-2">:</span>
                      <span className="font-semibold text-gray-900">{printStudent.nisn || printStudent.nis || '-'}</span>
                    </div>
                    <div className="flex">
                      <span className="w-24 font-bold text-gray-500">Kelas / Rombel</span>
                      <span className="mr-2">:</span>
                      <span className="font-bold text-gray-900">{printStudent.class}</span>
                    </div>
                    <div className="flex">
                      <span className="w-24 font-bold text-gray-500">Jenis Kelamin</span>
                      <span className="mr-2">:</span>
                      <span className="font-semibold text-gray-900">
                        {printStudent.gender === 'L' ? 'Laki-laki (L)' : 'Perempuan (P)'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-l border-gray-200 pl-4">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-gray-500">Bobot Pelanggaran</span>
                      <span className="font-extrabold text-red-600 bg-red-50 border border-red-200 px-2.5 py-0.5 rounded">
                        {printStudent.violationPoints} Bobot
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-gray-500">Bobot Apresiasi</span>
                      <span className="font-extrabold text-emerald-600 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded">
                        +{printStudent.achievementPoints || 0} Bobot
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-gray-500">Net Akumulasi Bobot</span>
                      <span className={`font-extrabold px-2.5 py-0.5 rounded border ${
                        Math.max(0, printStudent.violationPoints - (printStudent.achievementPoints || 0)) > 50
                          ? 'bg-red-100 text-red-800 border-red-300'
                          : 'bg-teal-50 text-teal-800 border-teal-200'
                      }`}>
                        {Math.max(0, printStudent.violationPoints - (printStudent.achievementPoints || 0))} Bobot
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-gray-500">Eskalasi Status</span>
                      <span className="font-extrabold text-[#00685f]">
                        {printStudent.violationPoints <= 20 ? 'Level I (Pembinaan Wali Kelas)' :
                         printStudent.violationPoints <= 50 ? 'Level II (Eskalasi Guru BK)' :
                         printStudent.violationPoints <= 75 ? 'Level III (Sidang Dewan Guru)' :
                         'Level IV (Tindakan Tegas Kepala Sekolah)'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* SECTION I: STUDENT ACHIEVEMENT RECORDS */}
                <div className="mb-6">
                  <h4 className="text-[11px] font-extrabold text-black uppercase tracking-wider mb-2 border-b border-black pb-1">
                    I. RIWAYAT PRESTASI & BOBOT APRESIASI POSITIF ({printData.studentAchievements.length})
                  </h4>
                  {printData.studentAchievements.length > 0 ? (
                    <table className="w-full text-[10px] border border-gray-300">
                      <thead>
                        <tr className="bg-gray-100 text-gray-800 font-bold border-b border-gray-300">
                          <th className="border border-gray-300 px-2 py-1.5 text-center w-8">No</th>
                          <th className="border border-gray-300 px-2 py-1.5 w-24">Tanggal</th>
                          <th className="border border-gray-300 px-2 py-1.5">Nama Prestasi / Aksi Positif</th>
                          <th className="border border-gray-300 px-2 py-1.5 w-24 text-center">Bobot</th>
                          <th className="border border-gray-300 px-2 py-1.5">Pencatat</th>
                        </tr>
                      </thead>
                      <tbody>
                        {printData.studentAchievements.map((a, index) => (
                          <tr key={a.id} className="border-b border-gray-200">
                            <td className="border border-gray-300 px-2 py-1.5 text-center">{index + 1}</td>
                            <td className="border border-gray-300 px-2 py-1.5 font-medium">{a.date}</td>
                            <td className="border border-gray-300 px-2 py-1.5 font-bold text-teal-800">
                              {a.achievementName}
                              {a.notes && <p className="text-[9px] text-gray-500 font-normal italic mt-0.5">"{a.notes}"</p>}
                            </td>
                            <td className="border border-gray-300 px-2 py-1.5 text-center font-extrabold text-emerald-600">+{a.pointsReward}</td>
                            <td className="border border-gray-300 px-2 py-1.5 text-gray-600">{a.recordedBy}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-[10px] text-gray-500 italic bg-gray-50 p-3 rounded text-center border border-dashed border-gray-300">
                      Nihil - Belum ada riwayat prestasi atau pencatatan bobot apresiasi positif.
                    </p>
                  )}
                </div>

                {/* SECTION II: VIOLATION HISTORY */}
                <div className="mb-6">
                  <h4 className="text-[11px] font-extrabold text-black uppercase tracking-wider mb-2 border-b border-black pb-1">
                    II. RIWAYAT PELANGGARAN & INDISIPLIN ({printData.studentViolations.length})
                  </h4>
                  {printData.studentViolations.length > 0 ? (
                    <table className="w-full text-[10px] border border-gray-300">
                      <thead>
                        <tr className="bg-gray-100 text-gray-800 font-bold border-b border-gray-300">
                          <th className="border border-gray-300 px-2 py-1.5 text-center w-8">No</th>
                          <th className="border border-gray-300 px-2 py-1.5 w-24">Tanggal</th>
                          <th className="border border-gray-300 px-2 py-1.5">Pelanggaran</th>
                          <th className="border border-gray-300 px-2 py-1.5 w-20 text-center">Bobot</th>
                          <th className="border border-gray-300 px-2 py-1.5">Catatan Kasus / Tempat</th>
                        </tr>
                      </thead>
                      <tbody>
                        {printData.studentViolations.map((v, index) => (
                          <tr key={v.id} className="border-b border-gray-200">
                            <td className="border border-gray-300 px-2 py-1.5 text-center">{index + 1}</td>
                            <td className="border border-gray-300 px-2 py-1.5 font-medium">{v.date}</td>
                            <td className="border border-gray-300 px-2 py-1.5 font-bold text-red-800">{v.category}</td>
                            <td className="border border-gray-300 px-2 py-1.5 text-center font-extrabold text-red-600">{v.pointsAdded}</td>
                            <td className="border border-gray-300 px-2 py-1.5 text-gray-700">
                              <span className="font-semibold">{v.notes || '-'}</span>
                              <p className="text-[9px] text-gray-500 italic mt-0.5">Lokasi: {v.location || 'Lingkungan Sekolah'}</p>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-[10px] text-gray-500 italic bg-gray-50 p-3 rounded text-center border border-dashed border-gray-300">
                      Nihil - Siswa ini memiliki rekam jejak kedisiplinan yang bersih (tidak ada catatan pelanggaran).
                    </p>
                  )}
                </div>

                {/* SECTION III: COUNSELING SERVICES */}
                <div className="mb-6">
                  <h4 className="text-[11px] font-extrabold text-black uppercase tracking-wider mb-2 border-b border-black pb-1">
                    III. RIWAYAT KETERLIBATAN BIMBINGAN & KONSELING ({printData.studentServices.length})
                  </h4>
                  {printData.studentServices.length > 0 ? (
                    <table className="w-full text-[10px] border border-gray-300">
                      <thead>
                        <tr className="bg-gray-100 text-gray-800 font-bold border-b border-gray-300">
                          <th className="border border-gray-300 px-2 py-1.5 text-center w-8">No</th>
                          <th className="border border-gray-300 px-2 py-1.5 w-24">Tanggal</th>
                          <th className="border border-gray-300 px-2 py-1.5 w-48">Jenis Layanan</th>
                          <th className="border border-gray-300 px-2 py-1.5">Fokus Permasalahan / Solusi BK</th>
                        </tr>
                      </thead>
                      <tbody>
                        {printData.studentServices.map((s, index) => (
                          <tr key={s.id} className="border-b border-gray-200">
                            <td className="border border-gray-300 px-2 py-1.5 text-center">{index + 1}</td>
                            <td className="border border-gray-300 px-2 py-1.5 font-medium">{s.date}</td>
                            <td className="border border-gray-300 px-2 py-1.5 font-bold text-teal-800">{s.serviceType}</td>
                            <td className="border border-gray-300 px-2 py-1.5 text-gray-700">
                              <span className="font-semibold block text-gray-900">{s.problem}</span>
                              <p className="text-[9px] text-gray-500 mt-0.5">Hasil/Tindak Lanjut: {s.followUp}</p>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-[10px] text-gray-500 italic bg-gray-50 p-3 rounded text-center border border-dashed border-gray-300">
                      Nihil - Siswa belum memiliki riwayat bimbingan konseling personal di sekolah.
                    </p>
                  )}
                </div>

                {/* SECTION IV: COUNSELOR RECOMMENDATIONS */}
                <div className="border border-black p-4 rounded-lg mb-8 text-xs">
                  <h4 className="font-bold text-black uppercase mb-1.5">
                    IV. REKOMENDASI DAN TINDAK LANJUT GURU BK:
                  </h4>
                  <div className="space-y-1 text-gray-700 leading-relaxed font-medium">
                    {printStudent.violationPoints === 0 ? (
                      <p>Siswa menunjukkan sikap, kedisiplinan, dan budi pekerti yang sangat baik serta patut diteladani. Disarankan untuk mempertahankan prestasi karakter ini dan terus berpartisipasi dalam program-program apresiasi positif di sekolah.</p>
                    ) : printStudent.violationPoints <= 20 ? (
                      <p>Rekomendasi Tahap I: Siswa berada dalam rentang pembinaan ringan. Wali kelas direkomendasikan melakukan bimbingan intensif persuasif secara mandiri di kelas, mengamati perubahan harian, dan memperbanyak ruang apresiasi bagi aksi positif siswa.</p>
                    ) : printStudent.violationPoints <= 50 ? (
                      <p>Rekomendasi Tahap II (Siaga): Kolaborasi wali kelas dan Guru BK wajib ditingkatkan. Perlu dipanggil Orang Tua/Wali (Panggilan I) untuk merancang komitmen tertulis bersama demi memulihkan motivasi kedisiplinan siswa di sekolah.</p>
                    ) : printStudent.violationPoints <= 75 ? (
                      <p>Rekomendasi Tahap III (Sidang Dewan Guru): Eskalasi ke Sidang Kasus BK yang melibatkan Dewan Guru dan Komite Sekolah. Pemanggilan Orang Tua II wajib segera diselenggarakan untuk menegaskan sanksi mengikat dan penugasan khusus pembinaan.</p>
                    ) : (
                      <p>Rekomendasi Tahap IV (Tindakan Kritis): Penanganan diserahkan penuh kepada Kepala Sekolah. Diperlukan tindakan tegas terukur, pengembalian sementara siswa kepada Orang Tua/Wali, atau komitmen bermeterai keras di hadapan jajaran pimpinan sekolah.</p>
                    )}
                    <div className="mt-3 border-t border-gray-200 pt-2 flex flex-col gap-1 text-[10px] text-gray-500 italic">
                      <span>* Catatan: Catatan profil ini dicetak langsung dari sistem digital Portal BK {getSchoolConfig().schoolName}.</span>
                      <span>* Sifat dokumen: Rahasia, hanya digunakan untuk pembinaan internal dewan guru dan kepentingan orang tua wali siswa.</span>
                    </div>
                  </div>
                </div>

                {/* SIGNATURE AREA */}
                <div className="grid grid-cols-2 gap-4 text-xs mt-12 pt-4">
                  <div className="text-center">
                    <p className="font-semibold text-gray-600 mb-14">Orang Tua / Wali Siswa,</p>
                    <div className="w-40 border-b border-black mx-auto"></div>
                    <p className="text-[10px] text-gray-400 mt-1">Nama Jelas & Tanda Tangan</p>
                  </div>
                  <div className="text-center">
                    <p className="font-semibold text-gray-600 mb-14">
                      Guru Bimbingan Konseling (BK),
                    </p>
                    <p className="font-bold uppercase text-gray-900 underline">
                      {activeCounselor ? activeCounselor.name : 'Guru BK'}
                    </p>
                    <p className="text-[10px] text-gray-500">
                      NIP: {activeCounselor && activeCounselor.nip ? activeCounselor.nip : '...........................'}
                    </p>
                  </div>
                </div>

              </div>
            </div>

          </div>
        </div>
      )}

      {/* Behavioral Diagnosis Modal (Gemini AI) */}
      {diagnosisStudent && (
        <BehavioralDiagnosisModal
          studentName={diagnosisStudent.name}
          studentClass={diagnosisStudent.class}
          studentNis={diagnosisStudent.nisn || diagnosisStudent.nis}
          netPoints={Math.max(0, diagnosisStudent.violationPoints - (diagnosisStudent.achievementPoints || 0))}
          alpaCount={0}
          violations={violations.filter((v) => doesStudentMatchRecord(v, diagnosisStudent))}
          services={services.filter((s) => doesServiceMatchStudent(s, diagnosisStudent))}
          achievements={achievements.filter((a) => doesStudentMatchRecord(a, diagnosisStudent))}
          onClose={() => setDiagnosisStudent(null)}
          onOpenEmailModal={(draftData) => setEmailDraftData(draftData)}
        />
      )}

      {/* Email Notification Modal */}
      {emailDraftData && (
        <EmailNotificationModal
          studentName={emailDraftData.studentName}
          studentClass={emailDraftData.studentClass}
          studentNis={emailDraftData.studentNis}
          netPoints={emailDraftData.netPoints}
          alpaCount={emailDraftData.alpaCount || 0}
          followUpPlan={emailDraftData.followUpPlan}
          riskLevel={emailDraftData.riskLevel}
          onClose={() => setEmailDraftData(null)}
        />
      )}

      {/* Dossier Record Delete Confirmation Modal */}
      {pendingDossierDelete && (
        <div className="fixed inset-0 z-[120] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl border border-[#bcc9c6]/50 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-[#0b1c30]">Konfirmasi Hapus 1 Data</h3>
                <p className="text-xs text-[#3d4947] mt-1 leading-relaxed">
                  Hapus {pendingDossierDelete.label} saja? Data lain tidak akan terhapus.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingDossierDelete(null)}
                className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingDossierDelete;
                  setPendingDossierDelete(null);
                  if (!isValidDeleteId(target.id)) {
                    showToast('Gagal: ID data tidak valid, hapus dibatalkan', 'error');
                    return;
                  }
                  if (target.type === 'violation' && onDeleteViolation) {
                    onDeleteViolation(target.id);
                  } else if (target.type === 'achievement' && onDeleteAchievement) {
                    onDeleteAchievement(target.id);
                  } else if (target.type === 'service' && onDeleteService) {
                    onDeleteService(target.id);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Hapus 1 Ini Saja
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Import CSV Siswa */}
      {showImportCsvModal && (
        <div className="fixed inset-0 z-[115] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg border border-[#bcc9c6]/50 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-5 border-b border-gray-100 flex items-center justify-between bg-[#f8faf9]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#e6f4f1] text-[#00685f] flex items-center justify-center">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0b1c30]">Import Siswa dari CSV</h3>
                  <p className="text-[11px] font-semibold text-[#3d4947]">
                    Simpan langsung ke database Firebase sekolah aktif
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isImportingCsv}
                onClick={() => setShowImportCsvModal(false)}
                className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl cursor-pointer disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              <div className="p-3.5 rounded-xl bg-[#f8faf9] border border-[#bcc9c6]/50 flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-[#0b1c30]">Format CSV yang Didukung:</p>
                  <p className="text-[11px] font-mono text-[#00685f] font-bold mt-0.5">
                    0118019827,ALISA RAMADHANI,9A,P
                  </p>
                  <p className="text-[10px] text-[#3d4947] mt-0.5">
                    Mendukung tanpa header (langsung data / 1 kolom Excel) atau dengan header: nisn,nama,kelas,jenis_kelamin
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadStudentCsvTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#bcc9c6]/70 hover:bg-gray-50 text-[#00685f] font-bold text-[11px] cursor-pointer shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh Template</span>
                </button>
              </div>

              <label className="flex flex-col items-center justify-center gap-2 p-5 border-2 border-dashed border-[#bcc9c6] hover:border-[#00685f] rounded-2xl bg-[#f8faf9] cursor-pointer transition-colors">
                <Upload className="w-6 h-6 text-[#00685f]" />
                <span className="font-bold text-[#0b1c30]">
                  {csvFileName ? `File dipilih: ${csvFileName}` : 'Pilih File CSV Siswa (.csv)'}
                </span>
                <span className="text-[11px] text-[#3d4947] text-center">
                  Urutan tanpa header: nisn,nama,kelas,jenis_kelamin &bull; Awalan 0 pada NISN tetap terjaga
                </span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  disabled={isImportingCsv}
                  onChange={handleCsvFileChange}
                  className="hidden"
                />
              </label>

              {csvError && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{csvError}</span>
                </div>
              )}

              {csvParsed && csvParsed.ok && !csvImportResult && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-1.5">
                  <div className="flex items-center justify-between font-bold">
                    <span>Siap diimpor: {csvParsed.rows.length} baris siswa</span>
                    <span className="text-[11px] font-mono text-emerald-700">
                      {csvParsed.mode === 'headerless' ? 'Mode: Tanpa Header (1 kolom / koma)' : `Header: ${csvParsed.headers.join(', ')}`}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-800">
                    Preview 3 baris pertama:{' '}
                    {csvParsed.rows
                      .slice(0, 3)
                      .map((r) => `${r.nisn || '-'} - ${r.nama || '(kosong)'} (${r.kelas || '-'}, ${r.jenis_kelamin || '-'})`)
                      .join(', ')}
                  </p>
                </div>
              )}

              {isImportingCsv && (
                <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 space-y-2">
                  <div className="flex items-center justify-between font-bold text-[#00685f]">
                    <span>Menyimpan ke Firestore...</span>
                    <span>
                      {csvProgress.processed} / {csvProgress.total}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-teal-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#00685f] transition-all duration-150"
                      style={{
                        width: `${csvProgress.total > 0 ? Math.round((csvProgress.processed / csvProgress.total) * 100) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {csvImportResult && (
                <div
                  className={`p-4 rounded-xl border space-y-3 ${
                    csvImportResult.failCount > 0
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-extrabold text-sm">
                      <CheckCircle2
                        className={`w-4 h-4 ${csvImportResult.failCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}
                      />
                      <span>
                        Berhasil: {csvImportResult.successCount}, Gagal: {csvImportResult.failCount}
                      </span>
                    </div>
                    {csvImportResult.failCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowFailedCsvModal((prev) => !prev)}
                        className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] cursor-pointer"
                      >
                        Lihat yang gagal
                      </button>
                    )}
                  </div>

                  {showFailedCsvModal && csvImportResult.failedRows.length > 0 && (
                    <div className="bg-white rounded-xl border border-amber-200 max-h-48 overflow-y-auto divide-y divide-gray-100">
                      {csvImportResult.failedRows.map((f, idx) => (
                        <div key={`${f.rowNumber}-${idx}`} className="p-2.5 text-[11px] space-y-0.5">
                          <div className="font-bold text-[#0b1c30]">
                            Baris {f.rowNumber}: {f.nama} ({f.kelas}) • NISN: {f.nisn}
                          </div>
                          <div className="text-red-600 font-semibold">{f.error}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-gray-100 bg-[#f8faf9] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isImportingCsv}
                onClick={() => setShowImportCsvModal(false)}
                className="px-4 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-[#0b1c30] font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={isImportingCsv || !csvParsed || !csvParsed.ok}
                onClick={handleStartCsvImport}
                className="px-4 py-2 rounded-xl bg-[#00685f] hover:bg-[#005049] disabled:opacity-40 text-white font-bold text-xs cursor-pointer"
              >
                {isImportingCsv ? 'Mengimpor...' : 'Mulai Import'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
