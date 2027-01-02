import React, { useState, useMemo, useEffect } from 'react';
import { jsPDF } from 'jspdf';
import { Student, ViolationRecord, CounselingService, Counselor, StudentAchievement, ActiveRoleMode } from '../types';
import { addToGoogleCalendar } from '../utils/calendarSync';
import * as XLSX from 'xlsx';
import { isAdministrator, getAssignedRombelList, doesServiceMatchStudent, doesStudentMatchRecord } from '../utils/accessControl';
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
  Lightbulb,
  ThumbsUp,
  CheckCircle2,
  Printer,
  Brain,
  Calendar,
  BookOpen,
  SlidersHorizontal,
  History,
  Upload,
  FileSpreadsheet,
  ArrowLeft,
  RefreshCw,
  Plus,
  Settings,
} from 'lucide-react';
import { downloadViolationPDF, downloadServicePDF, downloadStudentRecapPDF, getSchoolConfig, finalizeAndSavePdf } from '../utils/pdfGenerator';
import {
  APPRECIATION_TEMPLATES,
  calculateNetViolationPoints,
  getCreditLevelBadgeClass,
  getCreditLevelLabel,
} from '../data/appreciationTemplates';
import {
  getNormalizedClassKey,
  compareClassNames,
  compareStudentNamesAZ,
  compareStudentsByClassAndName,
  formatShortClassLabel,
  normalizeCanonicalClassName,
  getStudentGenderCode,
} from '../utils/classNormalizer';
import {
  buildSchoolClassGroups,
  useSchoolCustomClasses,
  addSchoolCustomClasses,
} from '../utils/schoolClasses';
import BehavioralDiagnosisModal from './BehavioralDiagnosisModal';
import EmailNotificationModal from './EmailNotificationModal';
import { showToast } from '../utils/toast';
import { isValidDeleteId } from '../utils/safeDelete';
import { formatCardDateTime, formatCardDate, formatCardTime } from '../utils/dateFormatter';
import {
  getCloudCollectionData,
  subscribeCloudCollection,
  getCachedServerSchoolCounts,
} from '../utils/firestoreSync';
import { fetchAllSchoolStudentsSnapshot } from '../utils/attendanceSync';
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
  initialAction?: 'import' | 'add-student' | null;
  onConsumeInitialAction?: () => void;
  onOpenPengaturanKelas?: () => void;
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
  initialAction = null,
  onConsumeInitialAction,
  onOpenPengaturanKelas,
}: DataSiswaViewProps) {
  const isUserAdmin = isAdministrator(activeCounselor, activeRole);
  const resolvedSchoolId = activeCounselor?.schoolId || getActiveSchoolId();
  const { customClasses, isLoadingClasses } = useSchoolCustomClasses(resolvedSchoolId);

  // 2-Stage state: null = Stage 1 (Grid Daftar Kelas), '7a' = Stage 2 (Tabel Siswa Kelas 7A)
  const [selectedClassKey, setSelectedClassKey] = useState<string | null>(null);
  const [classSearchQuery, setClassSearchQuery] = useState<string>('');
  const [filterClass, setFilterClass] = useState('Semua Kelas');
  const [filterGender, setFilterGender] = useState<'Semua' | 'L' | 'P'>('Semua');
  const [filterDisciplineStatus, setFilterDisciplineStatus] = useState<'semua' | 'prima' | 'pendampingan' | 'kritis' | 'apresiasi'>('semua');
  const [sortBy, setSortBy] = useState<'class-name-asc' | 'name-asc' | 'points-desc'>('name-asc');
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [showEmptyClassesAccordion, setShowEmptyClassesAccordion] = useState(false);

  // Modals state
  const [showAddModal, setShowAddModal] = useState(false);
  const [showQuickAddClassModal, setShowQuickAddClassModal] = useState(false);
  const [quickClassInput, setQuickClassInput] = useState('');
  const [isSavingQuickClass, setIsSavingQuickClass] = useState(false);
  const [showImportCsvModal, setShowImportCsvModal] = useState(false);
  const [csvFileName, setCsvFileName] = useState('');
  const [csvParsed, setCsvParsed] = useState<CsvParseResult | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [isImportingCsv, setIsImportingCsv] = useState(false);
  const [csvProgress, setCsvProgress] = useState<{ processed: number; total: number }>({ processed: 0, total: 0 });
  const [csvImportResult, setCsvImportResult] = useState<CsvImportResult | null>(null);
  const [showFailedCsvModal, setShowFailedCsvModal] = useState(false);
  const [showSkippedCsvModal, setShowSkippedCsvModal] = useState(false);
  const [selectedDetailStudent, setSelectedDetailStudent] = useState<Student | null>(null);
  const [confirmDeleteStudentId, setConfirmDeleteStudentId] = useState<string | null>(null);

  // Full school roster from single getDocs (zero limit, zero onSnapshot, zero Rombel Ampu filter)
  const PAGE_SIZE = 50;
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [allRosterStudents, setAllRosterStudents] = useState<Student[]>([]);
  const [isLoadingPage, setIsLoadingPage] = useState<boolean>(true);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [serverTotalStudents, setServerTotalStudents] = useState<number>(
    () => totalSchoolStudentsCount ?? getCachedServerSchoolCounts(resolvedSchoolId)?.students ?? 0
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
    setShowSkippedCsvModal(false);
  };

  useEffect(() => {
    if (!showImportCsvModal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [showImportCsvModal]);

  const csvPreviewStats = useMemo(() => {
    if (!csvParsed || !csvParsed.ok) {
      return {
        totalCount: 0,
        newValidCount: 0,
        duplicateCount: 0,
        invalidCount: 0,
        previewRows: [] as Array<{
          rowNumber: number;
          nisn: string;
          nama: string;
          kelas: string;
          jenisKelamin: string;
          status: 'baru' | 'duplikat' | 'error';
          note?: string;
        }>,
      };
    }

    const existingNisnSet = new Set<string>();
    const collectNisn = (list: Student[]) => {
      list.forEach((st) => {
        if (!st || st.isDeleted) return;
        const clean = String((st as any).nisn || st.nis || '').trim().replace(/^'+/, '');
        if (clean && clean !== '-') existingNisnSet.add(clean);
      });
    };
    collectNisn(allRosterStudents);
    collectNisn(students || []);

    const seenInFile = new Set<string>();
    let newValidCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;

    const previewRows = csvParsed.rows.map((r) => {
      const cleanNisn = String(r.nisn || '').trim().replace(/^'+/, '');
      const cleanNama = String(r.nama || '').trim();
      const cleanKelas = String(r.kelas || '').trim().toUpperCase();
      if (r.parseError || !cleanNama || !cleanKelas) {
        invalidCount += 1;
        return {
          rowNumber: r.rowNumber,
          nisn: cleanNisn || '-',
          nama: cleanNama || '(kosong)',
          kelas: cleanKelas || '-',
          jenisKelamin: r.jenis_kelamin || '-',
          status: 'error' as const,
          note: r.parseError || (!cleanNama ? 'Nama kosong' : 'Kelas kosong'),
        };
      }
      if (cleanNisn && cleanNisn !== '-') {
        if (existingNisnSet.has(cleanNisn)) {
          duplicateCount += 1;
          return {
            rowNumber: r.rowNumber,
            nisn: cleanNisn,
            nama: cleanNama,
            kelas: cleanKelas,
            jenisKelamin: r.jenis_kelamin || '-',
            status: 'duplikat' as const,
            note: 'NISN sudah ada',
          };
        }
        if (seenInFile.has(cleanNisn)) {
          duplicateCount += 1;
          return {
            rowNumber: r.rowNumber,
            nisn: cleanNisn,
            nama: cleanNama,
            kelas: cleanKelas,
            jenisKelamin: r.jenis_kelamin || '-',
            status: 'duplikat' as const,
            note: 'Duplikat di file',
          };
        }
        seenInFile.add(cleanNisn);
      }
      newValidCount += 1;
      return {
        rowNumber: r.rowNumber,
        nisn: cleanNisn || '-',
        nama: cleanNama,
        kelas: cleanKelas,
        jenisKelamin: r.jenis_kelamin || '-',
        status: 'baru' as const,
      };
    });

    return {
      totalCount: csvParsed.rows.length,
      newValidCount,
      duplicateCount,
      invalidCount,
      previewRows,
    };
  }, [csvParsed, allRosterStudents, students]);

  useEffect(() => {
    if (!initialAction) return;
    if (initialAction === 'import') {
      resetCsvImportState();
      setShowImportCsvModal(true);
    } else if (initialAction === 'add-student') {
      setShowAddModal(true);
    }
    onConsumeInitialAction?.();
  }, [initialAction, onConsumeInitialAction]);

  const handleCsvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCsvFileName(file.name);
    setCsvError(null);
    setCsvImportResult(null);
    setShowFailedCsvModal(false);

    const isExcelFile = /\.(xlsx|xls)$/i.test(file.name);
    const reader = new FileReader();

    reader.onload = (ev) => {
      try {
        let content = '';
        if (isExcelFile) {
          const buffer = ev.target?.result;
          if (!buffer) throw new Error('File Excel kosong.');
          const workbook = XLSX.read(buffer, { type: 'array' });
          const firstSheetName = workbook.SheetNames[0];
          if (!firstSheetName) throw new Error('Sheet Excel tidak ditemukan.');
          content = XLSX.utils.sheet_to_csv(workbook.Sheets[firstSheetName]);
        } else {
          content = String(ev.target?.result || '');
        }

        const parsed = parseStudentCsvContent(content);
        if (!parsed.ok) {
          setCsvParsed(null);
          setCsvError(parsed.error || 'Header file tidak dikenali, pakai: nisn,nama,kelas,jenis_kelamin');
          showToast(parsed.error || 'Header file tidak dikenali, pakai: nisn,nama,kelas,jenis_kelamin', 'error');
          return;
        }
        if (parsed.rows.length === 0) {
          setCsvParsed(null);
          setCsvError('File tidak berisi baris data siswa.');
          showToast('File tidak berisi baris data siswa.', 'error');
          return;
        }
        setCsvParsed(parsed);
      } catch (err: any) {
        setCsvParsed(null);
        const msg = err?.message || 'Gagal membaca file Excel/CSV.';
        setCsvError(msg);
        showToast(msg, 'error');
      }
    };
    reader.onerror = () => {
      setCsvParsed(null);
      setCsvError('Gagal membaca file Excel/CSV.');
      showToast('Gagal membaca file Excel/CSV.', 'error');
    };

    if (isExcelFile) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file);
    }
  };

  const handleStartCsvImport = async () => {
    if (!hasActiveBkSession(activeCounselor)) {
      setCsvError(NOT_LOGGED_IN_BK_MESSAGE);
      showToast(NOT_LOGGED_IN_BK_MESSAGE, 'error');
      return;
    }
    if (!csvParsed || !csvParsed.ok || csvPreviewStats.newValidCount === 0) {
      setCsvError('Tidak ada data siswa baru yang valid untuk diimpor.');
      return;
    }

    setCsvError(null);
    setCsvImportResult(null);
    setShowFailedCsvModal(false);
    setShowSkippedCsvModal(false);
    setIsImportingCsv(true);
    setCsvProgress({ processed: 0, total: csvParsed.rows.length });

    try {
      const res = await importParsedStudentRowsToFirestore({
        rows: csvParsed.rows,
        schoolId: activeCounselor?.schoolId,
        schoolName: activeCounselor?.schoolName,
        activeCounselor,
        existingStudents: [...allRosterStudents, ...(students || [])],
        onProgress: (processed, total) => setCsvProgress({ processed, total }),
      });

      if (res.abortedReason) {
        setCsvError(res.abortedReason);
        showToast(res.abortedReason, 'error');
        return;
      }

      setCsvImportResult(res);
      if (res.importedStudents.length > 0) {
        // Perbarui tampilan daftar siswa langsung secara optimis lalu segarkan dari database
        setAllRosterStudents((prev) => {
          const existingIds = new Set(prev.map((s) => s.id));
          return [...res.importedStudents.filter((s) => !existingIds.has(s.id)), ...prev];
        });
        setServerTotalStudents((prev) => prev + res.importedStudents.length);
        onStudentsImported?.(res.importedStudents);
        setPageRefreshNonce((n) => n + 1);
      }

      const parts = [`${res.successCount} siswa masuk`];
      if (res.skippedDuplicateCount > 0) {
        parts.push(`${res.skippedDuplicateCount} dilewati karena NISN sudah ada`);
      }
      if (res.failCount > 0) {
        parts.push(`${res.failCount} gagal`);
      }
      showToast(
        `Import selesai: ${parts.join(', ')}.`,
        res.failCount > 0 ? 'warning' : 'success'
      );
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

  const currentStudentPoints = useMemo(() => {
    if (!currentStudent) {
      return { rawViolation: 0, rawAchievement: 0, deducted: 0, netPoints: 0, surplusCredit: 0 };
    }
    const sumViolations = allStudentViolations.reduce((sum, v) => sum + (Number(v.pointsAdded) || 0), 0);
    const sumAchievements = studentAchievements.reduce((sum, a) => sum + (Number(a.pointsReward) || 0), 0);
    const rawViolation = Math.max(Number(currentStudent.violationPoints) || 0, sumViolations);
    const rawAchievement = Math.max(Number(currentStudent.achievementPoints) || 0, sumAchievements);
    return calculateNetViolationPoints(rawViolation, rawAchievement);
  }, [currentStudent, allStudentViolations, studentAchievements]);

  // Add student form state
  const [newNis, setNewNis] = useState('');
  const [newName, setNewName] = useState('');
  const [newClass, setNewClass] = useState('');
  const [customAddClassInput, setCustomAddClassInput] = useState('');
  const [newGender, setNewGender] = useState<'L' | 'P'>('L');

  // Load wali kelas config from Firestore pengaturan cache (strictly per-school, no global default)
  const [waliKelasConfig, setWaliKelasConfig] = useState<{ class: string; name: string; email: string }[]>(() => {
    const cloudList = getCloudCollectionData<{ class: string; name: string; email: string }>('bk_walikelas_config', resolvedSchoolId);
    return Array.isArray(cloudList) ? cloudList : [];
  });

  useEffect(() => {
    const cloudList = getCloudCollectionData<{ class: string; name: string; email: string }>('bk_walikelas_config', resolvedSchoolId);
    setWaliKelasConfig(Array.isArray(cloudList) ? cloudList : []);
    const unsub = subscribeCloudCollection<{ class: string; name: string; email: string }>('bk_walikelas_config', (list) => {
      setWaliKelasConfig(Array.isArray(list) ? list : []);
    }, resolvedSchoolId);
    return () => unsub();
  }, [resolvedSchoolId]);

  const getWaliKelasEmail = (className: string) => {
    if (!className) return '';
    const studentClassKey = getNormalizedClassKey(className);
    const found = waliKelasConfig.find(item =>
      getNormalizedClassKey(item.class) === studentClassKey
    );
    return found ? found.email : '';
  };

  // Fetch ALL school students once via getDocs (no limit, no onSnapshot, no Rombel Ampu filter)
  useEffect(() => {
    setAllRosterStudents([]);
    setSelectedClassKey(null);
    setFilterClass('Semua Kelas');
    setClassSearchQuery('');
    setServerTotalStudents(totalSchoolStudentsCount ?? getCachedServerSchoolCounts(resolvedSchoolId)?.students ?? 0);

    if (!isValidSchoolId(resolvedSchoolId)) {
      setIsLoadingPage(false);
      setRosterError('schoolId aktif tidak valid.');
      return;
    }
    let active = true;
    setIsLoadingPage(true);
    setRosterError(null);

    const runFetch = async () => {
      try {
        const res = await fetchAllSchoolStudentsSnapshot();
        if (!active) return;
        setAllRosterStudents(res.students);
        setServerTotalStudents(res.totalStudents);
        setRosterError(null);
      } catch (err: any) {
        if (!active) return;
        console.warn('[DataSiswaView] Gagal memuat roster siswa via getDocs:', err);
        setRosterError(err?.message || 'Gagal memuat daftar siswa dari Firestore.');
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
  }, [resolvedSchoolId, pageRefreshNonce]);

  // Gabungkan roster getDocs dengan prop students (agar update poin/pelanggaran/tambah siswa langsung tercermin)
  const visibleStudentsSource = useMemo(() => {
    const byId = new Map<string, Student>();
    const byNisn = new Map<string, Student>();
    (students || []).forEach((s) => {
      if (!s || !s.id) return;
      const canonical = normalizeCanonicalClassName(s.class);
      const item = canonical ? { ...s, class: canonical } : s;
      byId.set(item.id, item);
      const nisn = String(item.nisn || item.nis || '').trim();
      if (nisn) byNisn.set(nisn, item);
    });

    if (allRosterStudents.length > 0) {
      return allRosterStudents.map((st) => {
        const liveById = byId.get(st.id);
        const nisn = String(st.nisn || st.nis || '').trim();
        const live = liveById || (nisn ? byNisn.get(nisn) : undefined);
        const canonical = normalizeCanonicalClassName(st.class);
        if (live) {
          return {
            ...st,
            violationPoints: live.violationPoints ?? st.violationPoints,
            achievementPoints: live.achievementPoints ?? st.achievementPoints,
            avatarUrl: live.avatarUrl || st.avatarUrl,
            class: canonical || st.class,
          };
        }
        return canonical ? { ...st, class: canonical } : st;
      });
    }

    return Array.from(byId.values());
  }, [allRosterStudents, students]);

  // Daftar kelas khusus sekolah ini: hanya kelas berisi siswa nyata + kelas buatan admin sekolah
  const classGroups = useMemo(() => {
    return buildSchoolClassGroups(visibleStudentsSource, customClasses, resolvedSchoolId);
  }, [visibleStudentsSource, customClasses, resolvedSchoolId]);

  const { populatedClasses, emptyCustomClasses, allClasses, allLabels } = classGroups;

  const initialAddClass = useMemo(() => {
    if (activeCounselor && activeCounselor.allowedClasses && Array.isArray(activeCounselor.allowedClasses) && activeCounselor.allowedClasses.length > 0) {
      const normalized = normalizeCanonicalClassName(activeCounselor.allowedClasses[0]);
      if (normalized) return normalized;
    }
    return allLabels[0] || '__custom__';
  }, [activeCounselor, allLabels]);

  useEffect(() => {
    setNewClass((prev) => {
      if (prev && prev !== '__custom__' && allLabels.includes(prev)) return prev;
      return initialAddClass;
    });
  }, [initialAddClass, allLabels]);

  const activeClassSummary = useMemo(() => {
    if (!selectedClassKey) return null;
    return allClasses.find((c) => c.key === selectedClassKey) || null;
  }, [allClasses, selectedClassKey]);

  const isGlobalSearchActive = !selectedClassKey && searchQuery.trim().length > 0;
  const isStage2 = Boolean(selectedClassKey) || isGlobalSearchActive;

  // Dynamic list of classes owned by this school
  const classesList = useMemo(() => {
    return ['Semua Kelas', ...allLabels];
  }, [allLabels]);

  // Reset pagination when class, search, or JK filter changes
  useEffect(() => {
    setPageNumber(1);
  }, [selectedClassKey, classSearchQuery, searchQuery, filterGender, filterDisciplineStatus, sortBy]);

  // Top Summary Statistics (from real getDocs count, NEVER limited or Rombel Ampu)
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
      const netPoints = Math.max(0, (s.violationPoints || 0) - rewardPoints);
      if (netPoints >= 50) kritisCount++;
      else if (netPoints > 0) pendampinganCount++;
      else primaCount++;
    });

    const totalAll = allRosterStudents.length > 0
      ? allRosterStudents.length
      : Math.max(visibleStudentsSource.length, serverTotalStudents);

    return {
      total: totalAll,
      pageCount: visibleStudentsSource.length,
      totalL,
      totalP,
      primaCount,
      pendampinganCount,
      kritisCount,
    };
  }, [visibleStudentsSource, allRosterStudents.length, serverTotalStudents]);

  // Filter & Search Logic (Stage 2: kelas terpilih + search kelas, ATAU Global Search lintas kelas)
  const filteredStudents = useMemo(() => {
    const q = (selectedClassKey ? classSearchQuery : searchQuery || '').toLowerCase().trim();

    return visibleStudentsSource
      .filter((student) => {
        if (!student) return false;
        const sClassKey = getNormalizedClassKey(student.class);

        if (selectedClassKey && sClassKey !== selectedClassKey) {
          return false;
        }

        const sName = String(student.name || '').toLowerCase();
        const sNis = String(student.nisn || student.nis || '').toLowerCase();
        const sClass = String(formatShortClassLabel(student.class) || student.class || '').toLowerCase();
        const matchSearch = !q || sName.includes(q) || sNis.includes(q) || sClass.includes(q);
        if (!matchSearch) return false;

        const matchGender = filterGender === 'Semua' || getStudentGenderCode(student) === filterGender;
        if (!matchGender) return false;

        const rewardPoints = student.achievementPoints || 0;
        const netPoints = Math.max(0, (student.violationPoints || 0) - rewardPoints);
        if (filterDisciplineStatus === 'prima') return netPoints === 0;
        if (filterDisciplineStatus === 'pendampingan') return netPoints >= 1 && netPoints < 50;
        if (filterDisciplineStatus === 'kritis') return netPoints >= 50;
        if (filterDisciplineStatus === 'apresiasi') return rewardPoints > 0;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'points-desc') {
          const aNet = Math.max(0, (a.violationPoints || 0) - (a.achievementPoints || 0));
          const bNet = Math.max(0, (b.violationPoints || 0) - (b.achievementPoints || 0));
          if (bNet !== aNet) return bNet - aNet;
          return compareStudentNamesAZ(a, b);
        }
        if (sortBy === 'class-name-asc' && !selectedClassKey) {
          return compareStudentsByClassAndName(a, b);
        }
        const nameCmp = compareStudentNamesAZ(a, b);
        if (nameCmp !== 0) return nameCmp;
        return compareClassNames(a.class, b.class);
      });
  }, [visibleStudentsSource, selectedClassKey, classSearchQuery, searchQuery, filterGender, filterDisciplineStatus, sortBy]);

  // Pagination strictly 50 per halaman
  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
  const safePageNumber = Math.min(pageNumber, totalPages);
  const paginatedStudents = useMemo(() => {
    const startIdx = (safePageNumber - 1) * PAGE_SIZE;
    return filteredStudents.slice(startIdx, startIdx + PAGE_SIZE);
  }, [filteredStudents, safePageNumber]);

  const pageStartDisplay = filteredStudents.length === 0 ? 0 : (safePageNumber - 1) * PAGE_SIZE + 1;
  const pageEndDisplay = Math.min(filteredStudents.length, safePageNumber * PAGE_SIZE);

  // Peta nomor absen per siswa berdasarkan urutan alfabet A-Z di kelasnya
  const absenNumberMap = useMemo(() => {
    const map = new Map<string, number>();
    const byClass = new Map<string, Student[]>();
    visibleStudentsSource.forEach((st) => {
      if (!st?.id) return;
      const key = getNormalizedClassKey(st.class);
      if (!byClass.has(key)) byClass.set(key, []);
      byClass.get(key)!.push(st);
    });
    byClass.forEach((list) => {
      list.sort(compareStudentNamesAZ);
      list.forEach((st, idx) => {
        map.set(st.id, idx + 1);
      });
    });
    return map;
  }, [visibleStudentsSource]);

  // Grouping helper kept empty so no stacked class headers ever render
  const groupedStudentSections: Array<{ classKey: string; label: string; students: Student[] }> = [];

  const handleOpenClass = (clsKey: string, clsLabel: string) => {
    setSelectedClassKey(clsKey);
    setFilterClass(clsLabel);
    setClassSearchQuery('');
    setFilterGender('Semua');
    setFilterDisciplineStatus('semua');
    setPageNumber(1);
  };

  const handleBackToClassGrid = () => {
    setSelectedClassKey(null);
    setFilterClass('Semua Kelas');
    setClassSearchQuery('');
    setSearchQuery('');
    setFilterGender('Semua');
    setFilterDisciplineStatus('semua');
    setPageNumber(1);
  };

  const openAddStudentModal = () => {
    const activeLabel = activeClassSummary?.label;
    if (activeLabel && allLabels.includes(activeLabel)) {
      setNewClass(activeLabel);
    } else {
      setNewClass(initialAddClass);
    }
    setShowAddModal(true);
  };

  const handleQuickAddClassSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUserAdmin) {
      showToast('Hanya Admin Sekolah yang dapat menambahkan kelas.', 'error');
      return;
    }
    if (!quickClassInput.trim()) {
      showToast('Masukkan nama kelas atau rentang kelas (contoh: 7A atau 7A-7D).', 'error');
      return;
    }
    setIsSavingQuickClass(true);
    try {
      const res = await addSchoolCustomClasses(
        resolvedSchoolId,
        quickClassInput,
        activeCounselor?.name || 'Admin Sekolah'
      );
      if (res.added.length > 0) {
        showToast(`Berhasil menambahkan ${res.added.length} kelas: ${res.added.join(', ')}`, 'success');
      } else {
        showToast('Kelas tersebut sudah terdaftar di sekolah ini.', 'info');
      }
      setQuickClassInput('');
      setShowQuickAddClassModal(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menambahkan kelas.', 'error');
    } finally {
      setIsSavingQuickClass(false);
    }
  };

  const hasActiveFilter = Boolean(
    filterGender !== 'Semua' ||
      filterDisciplineStatus !== 'semua' ||
      (selectedClassKey ? classSearchQuery.trim() !== '' : searchQuery.trim() !== '')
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
    const rawClass = newClass === '__custom__' || allLabels.length === 0 ? customAddClassInput : newClass;
    const normalizedClass = normalizeCanonicalClassName(rawClass);
    if (!newNis.trim() || !newName.trim() || !normalizedClass) {
      showToast('NISN, Nama Siswa, dan Kelas (misal: 7A) harus diisi!', 'error');
      return;
    }
    onAddStudent({
      nisn: newNis.trim(),
      nis: newNis.trim(),
      name: newName.trim(),
      class: normalizedClass,
      gender: newGender,
      violationPoints: 0,
      bkServicesCount: 0,
    });
    setNewNis('');
    setNewName('');
    setCustomAddClassInput('');
    setNewClass(allLabels.includes(normalizedClass) ? normalizedClass : initialAddClass);
    setNewGender('L');
    setShowAddModal(false);
    showToast('Siswa berhasil ditambahkan ke database.', 'success');
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300 pb-[100px]">
      {/* Dossier Student detail view modal overlay */}
      {showDossierModal && currentStudent && (
        <div className="fixed inset-0 bg-[#141418]/65 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#FAF9F5] rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-[6px_6px_0px_#141418] relative border-2 border-[#141418] animate-in zoom-in-95 duration-200">
            <button
              onClick={() => setShowDossierModal(null)}
              className="absolute top-4 right-4 p-1.5 hover:bg-[#141418]/10 rounded-full transition-colors cursor-pointer"
            >
              <X className="w-5 h-5 text-[#141418]" />
            </button>
            <div className="flex items-center gap-4 border-b-2 border-[#141418]/15 pb-4 mb-4">
              <div className="w-16 h-16 rounded-full bg-[#FFC224] border-2 border-[#141418] flex items-center justify-center font-extrabold text-2xl text-[#141418] overflow-hidden flex-shrink-0 shadow-[2px_2px_0px_#141418]">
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
                <h3 className="text-lg font-extrabold text-[#141418]">
                  {currentStudent.name}
                </h3>
                <p className="text-xs text-[#52525B] font-semibold">
                  NISN: {currentStudent.nisn || currentStudent.nis || '-'} | Kelas: {currentStudent.class}
                </p>
                <p className="text-[10px] bg-[#FFFDF6] border border-[#141418]/25 text-[#141418] font-bold px-2 py-0.5 rounded-full inline-block mt-1">
                  Gender: {getStudentGenderCode(currentStudent) === 'L' ? 'Laki-laki' : getStudentGenderCode(currentStudent) === 'P' ? 'Perempuan' : '-'}
                </p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <button
                    type="button"
                    onClick={() => setDiagnosisStudent(currentStudent)}
                    className="px-2.5 py-1 bg-[#141418] text-white text-[10px] font-bold rounded-lg hover:opacity-90 transition-all flex items-center gap-1 cursor-pointer border border-[#141418]"
                  >
                    <Brain className="w-3 h-3 text-[#FFC224]" />
                    <span>Diagnosa AI Gemini</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEmailDraftData({
                        studentName: currentStudent.name,
                        studentClass: currentStudent.class,
                        studentNis: currentStudent.nisn || currentStudent.nis,
                        netPoints: currentStudentPoints.netPoints,
                        riskLevel: currentStudentPoints.netPoints >= 50 ? 'Kritis' : currentStudentPoints.netPoints >= 25 ? 'Perhatian Khusus' : 'Sedang'
                      })
                    }
                    className="px-2.5 py-1 bg-[#FFC224] text-[#141418] text-[10px] font-extrabold rounded-lg hover:bg-[#f5b718] transition-all flex items-center gap-1 cursor-pointer border border-[#141418]"
                  >
                    <Mail className="w-3 h-3" />
                    <span>Email Wali Kelas</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Dossier Navigation Tabs */}
            <div className="flex bg-[#EFECE3] border border-[#141418]/20 rounded-xl p-1 mb-5">
              <button
                type="button"
                onClick={() => setActiveDossierTab('riwayat')}
                className={`flex-1 py-2 text-xs font-extrabold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeDossierTab === 'riwayat'
                    ? 'bg-[#141418] text-white shadow-xs'
                    : 'text-[#52525B] hover:text-[#141418]'
                }`}
              >
                <BookOpen className="w-4 h-4" />
                <span>Riwayat & Apresiasi</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveDossierTab('rekomendasi')}
                className={`flex-1 py-2 text-xs font-extrabold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeDossierTab === 'rekomendasi'
                    ? 'bg-[#141418] text-white shadow-xs'
                    : 'text-[#52525B] hover:text-[#141418]'
                }`}
              >
                <Lightbulb className={`w-4 h-4 ${activeDossierTab === 'rekomendasi' ? 'text-[#FFC224]' : 'text-amber-600'}`} />
                <span>Rekomendasi Tindak Lanjut</span>
              </button>
            </div>

            {/* Student Dossier Tabs Body */}
            {activeDossierTab === 'riwayat' && (
              <div className="space-y-4 animate-in fade-in duration-200">
                {/* Student Score Overview: Net Points after Positive Credit Deduction */}
                <div className="grid grid-cols-3 gap-2 mb-5">
                  <div className="bg-[#ffdad6]/25 border-[1.5px] border-[#141418] p-3 rounded-[14px]">
                    <p className="font-mono text-[9px] uppercase font-bold text-[#9B1C26] tracking-wide">
                      Poin Bersih
                    </p>
                    <p className="text-[20px] font-extrabold text-[#ba1a1a] mt-0.5 tabular-nums leading-tight">
                      {currentStudentPoints.netPoints}
                    </p>
                    <p className="text-[9.5px] text-[#52525B] mt-0.5 font-semibold leading-tight">
                      {currentStudentPoints.deducted > 0
                        ? `Asal ${currentStudentPoints.rawViolation} - ${currentStudentPoints.deducted}`
                        : 'Batas eskalasi: 100'}
                    </p>
                  </div>
                  <div className="bg-[#E7FBF0] border-[1.5px] border-[#141418] p-3 rounded-[14px]">
                    <p className="font-mono text-[9px] uppercase font-bold text-[#05603A] tracking-wide">
                      Kredit (+)
                    </p>
                    <p className="text-[20px] font-extrabold text-[#05603A] mt-0.5 tabular-nums leading-tight">
                      +{currentStudentPoints.rawAchievement}
                    </p>
                    <p className="text-[9.5px] text-[#3F3F46] mt-0.5 font-semibold leading-tight">
                      Potong {currentStudentPoints.deducted} poin
                    </p>
                  </div>
                  <div className="bg-[#EEF3FF] border-[1.5px] border-[#141418] p-3 rounded-[14px]">
                    <p className="font-mono text-[9px] uppercase font-bold text-[#143B9E] tracking-wide">
                      Layanan BK
                    </p>
                    <p className="text-[20px] font-extrabold text-[#143B9E] mt-0.5 tabular-nums leading-tight">
                      {currentStudent.bkServicesCount}
                    </p>
                    <p className="text-[9.5px] text-[#3F3F46] mt-0.5 font-semibold leading-tight">
                      Sesi tercatat
                    </p>
                  </div>
                </div>

            {/* Timeline Alur Eskalasi & Notifikasi Wali Kelas */}
            <div className="mb-6 p-4 bg-[#FFFDF6] rounded-2xl border-2 border-[#141418]/15 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#141418]/15 pb-2.5 flex-wrap">
                <h4 className="text-xs font-extrabold text-[#141418] uppercase tracking-wider flex items-center gap-1.5">
                  <Mail className="w-4 h-4 text-[#141418]" />
                  <span>Timeline &amp; Alur Eskalasi (Poin Bersih)</span>
                </h4>
                <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                  currentStudentPoints.netPoints <= 20
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
                    : currentStudentPoints.netPoints <= 50
                      ? 'bg-amber-50 text-amber-700 border-amber-100'
                      : currentStudentPoints.netPoints <= 75
                        ? 'bg-[#EEF3FF] text-[#143B9E] border-[#141418]/20'
                        : 'bg-red-50 text-red-700 border-red-100'
                }`}>
                  {currentStudentPoints.netPoints <= 20 ? 'Pembinaan Wali Kelas' :
                   currentStudentPoints.netPoints <= 50 ? 'Eskalasi Guru BK' :
                   currentStudentPoints.netPoints <= 75 ? 'Sidang Dewan Guru' :
                   'Diserahkan Kepala Sekolah'}
                </span>
              </div>

              {/* Vertical Stepper Timeline */}
              <div className="space-y-4 relative pl-1.5">
                {/* Step 1: Wali Kelas */}
                <div className="flex gap-3">
                  <div className="flex flex-col items-center flex-shrink-0">
                    <div className={`w-5.5 h-5.5 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                      currentStudentPoints.netPoints >= 0 ? 'bg-emerald-600 text-white shadow-sm' : 'bg-gray-200 text-gray-400'
                    }`}>
                      1
                    </div>
                    <div className="w-0.5 h-10 bg-gray-200"></div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-gray-800 flex justify-between items-center">
                      <span>Tahap I: Wali Kelas (Bobot 0 - 20)</span>
                      {currentStudentPoints.netPoints > 20 ? (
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
                      currentStudentPoints.netPoints > 20 ? 'bg-amber-500 text-white shadow-sm' : 'bg-gray-200 text-gray-400'
                    }`}>
                      2
                    </div>
                    <div className="w-0.5 h-10 bg-gray-200"></div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-gray-800 flex justify-between items-center">
                      <span>Tahap II: Kolaborasi Wali Kelas &amp; Guru BK (Bobot 21 - 50)</span>
                      {currentStudentPoints.netPoints > 50 ? (
                        <span className="text-[10px] font-bold text-emerald-600">Terlewati</span>
                      ) : currentStudentPoints.netPoints > 20 ? (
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
                      currentStudentPoints.netPoints > 50 ? 'bg-[#2D6BFF] text-white shadow-sm' : 'bg-gray-200 text-gray-400'
                    }`}>
                      3
                    </div>
                    <div className="w-0.5 h-10 bg-gray-200"></div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-gray-800 flex justify-between items-center">
                      <span>Tahap III: Dewan Guru &amp; Dialog Pemulihan (Bobot 51 - 75)</span>
                      {currentStudentPoints.netPoints > 75 ? (
                        <span className="text-[10px] font-bold text-emerald-600">Terlewati</span>
                      ) : currentStudentPoints.netPoints > 50 ? (
                        <span className="text-[10px] font-bold text-[#143B9E] bg-[#EEF3FF] px-1.5 py-0.2 rounded border border-[#141418]/20">Aktif</span>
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
                      currentStudentPoints.netPoints > 75 ? 'bg-red-600 text-white shadow-sm' : 'bg-gray-200 text-gray-400'
                    }`}>
                      4
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-gray-800 flex justify-between items-center">
                      <span>Tahap IV: Kepala Sekolah (Bobot &gt; 75)</span>
                      {currentStudentPoints.netPoints > 75 ? (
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
                  <span>Notifikasi Email Sistem Otomatis (Berdasarkan Poin Bersih)</span>
                </div>

                <div className="space-y-2 text-[10px] leading-relaxed text-gray-600">
                  {currentStudentPoints.netPoints >= 20 ? (
                    <div className="p-2 bg-yellow-50 rounded border border-yellow-100 space-y-0.5">
                      <div className="flex items-center justify-between text-yellow-800 font-bold">
                        <span>📧 EMAIL DISPATCHED</span>
                        <span>TAHAP I</span>
                      </div>
                      <p className="text-gray-700">Notifikasi Peringatan Terkirim Ke:</p>
                      <p className="font-mono text-gray-800 font-bold bg-white/70 px-1.5 py-0.5 rounded border border-yellow-200/40 inline-block">
                        {getWaliKelasEmail(currentStudent.class)}
                      </p>
                      <p className="text-gray-400 text-[9px] font-medium italic mt-1">Poin bersih siswa telah menyentuh &gt;= 20 poin. Wali Kelas berkewajiban memulai pembinaan tingkat kelas.</p>
                    </div>
                  ) : null}

                  {currentStudentPoints.netPoints >= 50 ? (
                    <div className="p-2 bg-orange-50 rounded border border-orange-100 space-y-0.5">
                      <div className="flex items-center justify-between text-orange-800 font-bold">
                        <span>📧 EMAIL DISPATCHED</span>
                        <span>TAHAP II (SIAGA)</span>
                      </div>
                      <p className="text-gray-700">Notifikasi Sidang Konseling Terkirim Ke:</p>
                      <p className="font-mono text-gray-800 font-bold bg-white/70 px-1.5 py-0.5 rounded border border-orange-200/40 inline-block">
                        {getWaliKelasEmail(currentStudent.class)}
                      </p>
                      <p className="text-gray-400 text-[9px] font-medium italic mt-1">Poin bersih siswa telah menyentuh &gt;= 50 bobot. Guru BK &amp; Wali kelas wajib menjadwalkan Panggilan Orang Tua I.</p>
                    </div>
                  ) : null}

                  {currentStudentPoints.netPoints >= 75 ? (
                    <div className="p-2 bg-red-50 rounded border border-red-100 space-y-0.5">
                      <div className="flex items-center justify-between text-red-800 font-bold">
                        <span>📧 EMAIL DISPATCHED</span>
                        <span>TAHAP III (KRITIS)</span>
                      </div>
                      <p className="text-gray-700">Notifikasi Sidang Dewan Guru Terkirim Ke:</p>
                      <p className="font-mono text-gray-800 font-bold bg-white/70 px-1.5 py-0.5 rounded border border-red-200/40 inline-block">
                        {getWaliKelasEmail(currentStudent.class)}
                      </p>
                      <p className="text-gray-400 text-[9px] font-medium italic mt-1">Poin bersih siswa telah menyentuh &gt;= 75 bobot. Penanganan resmi beralih ke Sidang Dewan Guru &amp; Kepala Sekolah.</p>
                    </div>
                  ) : null}

                  {currentStudentPoints.netPoints < 20 ? (
                    <div className="text-center py-4 bg-gray-100/50 rounded-xl text-gray-400 italic">
                      Akumulasi poin bersih ({currentStudentPoints.netPoints}) di bawah batas peringatan otomatis (20 Bobot). Belum ada email notifikasi terkirim.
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
                    <span className="text-[10px] font-extrabold text-[#141418] bg-[#FFC224] border border-[#141418] px-2 py-0.5 rounded-full self-start">
                      Filter Periode Aktif
                    </span>
                  )}
                </div>

                {/* Date-Range Filter Controls */}
                <div className="mb-3 p-2.5 bg-[#FFFDF6] rounded-xl border border-[#141418]/20 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-extrabold text-[#141418] text-[10px] uppercase flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Filter Tanggal:</span>
                      </span>
                      <div className="flex items-center gap-1 bg-white border border-[#141418]/25 rounded-lg px-2 py-0.5 shadow-2xs">
                        <span className="text-[9px] font-bold text-[#52525B] uppercase">Dari:</span>
                        <input
                          type="date"
                          value={dossierStartDate}
                          onChange={(e) => setDossierStartDate(e.target.value)}
                          className="bg-transparent text-[11px] font-bold text-[#141418] focus:outline-none cursor-pointer"
                        />
                      </div>
                      <span className="text-[#52525B] text-[10px] font-bold">-</span>
                      <div className="flex items-center gap-1 bg-white border border-[#141418]/25 rounded-lg px-2 py-0.5 shadow-2xs">
                        <span className="text-[9px] font-bold text-[#52525B] uppercase">s/d:</span>
                        <input
                          type="date"
                          value={dossierEndDate}
                          onChange={(e) => setDossierEndDate(e.target.value)}
                          className="bg-transparent text-[11px] font-bold text-[#141418] focus:outline-none cursor-pointer"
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
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-[#FFF4CC] border border-[#141418]/25 text-[#141418] transition-all cursor-pointer shadow-2xs active:scale-95"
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
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-[#FFF4CC] border border-[#141418]/25 text-[#141418] transition-all cursor-pointer shadow-2xs active:scale-95"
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
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-[#FFF4CC] border border-[#141418]/25 text-[#141418] transition-all cursor-pointer shadow-2xs active:scale-95"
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
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white hover:bg-[#FFF4CC] border border-[#141418]/25 text-[#141418] transition-all cursor-pointer shadow-2xs active:scale-95"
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
                            className="p-1.5 bg-[#FFFDF6] hover:bg-[#141418] text-[#141418] hover:text-white border border-[#141418]/25 rounded-lg transition-all cursor-pointer shadow-2xs"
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
              <div className="bg-[#E7FBF0] rounded-[16px] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-[#141418]/20 pb-2.5">
                  <h4 className="font-mono text-[10.5px] font-bold text-[#141418] uppercase tracking-wider flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-[#05603A] shrink-0" />
                    <span>Apresiasi &amp; Kredit Karakter</span>
                  </h4>
                  <span className="font-mono text-[10px] font-bold bg-white text-[#05603A] px-2.5 py-0.5 rounded-full border-[1.4px] border-[#141418] tabular-nums whitespace-nowrap">
                    Total: +{currentStudent.achievementPoints || 0} Kredit
                  </span>
                </div>

                {/* List of achievements */}
                {studentAchievements.length > 0 ? (
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-0.5">
                    {studentAchievements.map((a) => (
                      <div key={a.id} className="bg-white border-[1.5px] border-[#141418] rounded-[12px] p-2.5 text-xs flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="font-extrabold text-[#141418] leading-snug">{a.achievementName}</p>
                          <p className="font-mono text-[9.5px] text-[#52525B] mt-0.5">
                            {a.date} &bull; {a.recordedBy}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="font-mono text-[10px] font-bold text-[#05603A] bg-[#E7FBF0] px-1.5 py-0.5 rounded-[7px] border border-[#141418]">
                            +{a.pointsReward}
                          </span>
                          <button
                            type="button"
                            onClick={() => setEditingAchievement(a)}
                            className="p-1.5 bg-[#FAF9F5] border border-[#141418] text-[#141418] rounded-[8px] cursor-pointer"
                            title="Edit Catatan"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          {onDeleteAchievement && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingDossierDelete({
                                  type: 'achievement',
                                  id: a.id,
                                  label: `catatan apresiasi "${a.achievementName}"`,
                                })
                              }
                              className="p-1.5 bg-[#FFE5E0] border border-[#141418] text-[#B42318] rounded-[8px] cursor-pointer"
                              title="Hapus Catatan"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-[#3F3F46] font-medium italic bg-white/80 p-2.5 rounded-[10px] text-center border-[1.4px] border-dashed border-[#141418]/35">
                    Siswa ini belum memiliki catatan kredit apresiasi karakter.
                  </p>
                )}

                {/* Form to log new appreciation — full width single-column for 412px phone */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!achName.trim()) {
                      showToast('Silakan isi atau pilih nama pencapaian siswa!', 'warning');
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
                      showToast('Kredit Apresiasi Karakter berhasil ditambahkan!', 'success');
                    }
                  }}
                  className="space-y-3 bg-white p-3 rounded-[14px] border-[1.6px] border-[#141418]"
                >
                  <p className="font-mono text-[10px] font-bold text-[#05603A] uppercase tracking-wide">
                    + Berikan Apresiasi / Kredit Baru
                  </p>

                  {/* Category select — full width */}
                  <div className="space-y-1">
                    <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block">
                      Kategori
                    </label>
                    <select
                      value={achCategory}
                      onChange={(e) => {
                        const cat = e.target.value;
                        setAchCategory(cat);
                        setAchTemplateId('');
                        setAchName('');
                        setAchPoints(10);
                      }}
                      className="w-full px-3 py-2 text-[12.5px] font-semibold"
                    >
                      {APPRECIATION_TEMPLATES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Template select — full width */}
                  <div className="space-y-1">
                    <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block">
                      Pilih Template (Opsional)
                    </label>
                    <select
                      value={achTemplateId}
                      onChange={(e) => handleTemplateChange(e.target.value)}
                      className="w-full px-3 py-2 text-[12.5px] font-semibold"
                    >
                      <option value="">-- Kustom / Ketik Sendiri --</option>
                      {APPRECIATION_TEMPLATES.find((c) => c.id === achCategory)?.options.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label.length > 44 ? opt.label.slice(0, 44) + '...' : opt.label} (+{opt.points} K)
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Manual entry / Name */}
                  <div className="space-y-1">
                    <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block">
                      Nama Pencapaian / Aksi Positif
                    </label>
                    <input
                      type="text"
                      value={achName}
                      onChange={(e) => {
                        setAchName(e.target.value);
                        setAchTemplateId(''); // switch to custom
                      }}
                      placeholder="Pilih template atau ketik aksi positif..."
                      className="w-full px-3 py-2 text-[12.5px] font-semibold"
                    />
                  </div>

                  {/* Points slider + quick chips + live violation deduction */}
                  <div className="space-y-2 pt-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[9.5px] font-bold text-[#141418] uppercase">
                        Bobot Kredit Karakter
                      </span>
                      <div className="flex items-center gap-1">
                        <span className={`font-mono text-[8.5px] font-bold uppercase px-1.5 py-0.5 rounded-[6px] border border-[#141418] ${getCreditLevelBadgeClass(achPoints)}`}>
                          {getCreditLevelLabel(achPoints)}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-[#05603A] bg-[#E7FBF0] px-2 py-0.5 rounded-[7px] border-[1.3px] border-[#141418] tabular-nums">
                          +{achPoints}
                        </span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min="5"
                      max="50"
                      step="5"
                      value={achPoints}
                      onChange={(e) => setAchPoints(Number(e.target.value))}
                      className="w-full h-2 bg-[#ECEAE2] rounded-lg appearance-none cursor-pointer accent-[#00C875]"
                    />
                    <div className="grid grid-cols-4 gap-1">
                      {[5, 10, 15, 20, 25, 30, 40, 50].map((pt) => (
                        <button
                          key={pt}
                          type="button"
                          onClick={() => setAchPoints(pt)}
                          className={`py-1 rounded-[7px] font-mono text-[10px] font-bold border-[1.3px] border-[#141418] cursor-pointer tabular-nums ${
                            achPoints === pt
                              ? 'bg-[#141418] text-[#FFC224]'
                              : 'bg-[#FAF9F5] text-[#141418]'
                          }`}
                        >
                          +{pt}
                        </button>
                      ))}
                    </div>
                    {currentStudentPoints.netPoints > 0 && (
                      <div className="rounded-[9px] bg-[#FFF8E1] border border-[#141418] px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-[9px] font-bold text-[#7A5300]">
                          Memotong pelanggaran:
                        </span>
                        <span className="font-mono text-[10px] font-bold text-[#05603A] tabular-nums whitespace-nowrap">
                          {currentStudentPoints.netPoints} → {Math.max(0, currentStudentPoints.netPoints - achPoints)}{' '}
                          {currentStudentPoints.netPoints - achPoints <= 0 ? '(Lunas!)' : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Konteks / Catatan Ringkas */}
                  <div className="space-y-1">
                    <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block">
                      Konteks / Catatan Ringkas
                    </label>
                    <input
                      type="text"
                      value={achNotes}
                      onChange={(e) => setAchNotes(e.target.value)}
                      placeholder="Lokasi atau konteks singkat (opsional)"
                      className="w-full px-3 py-2 text-[12px]"
                    />
                  </div>

                  {/* Additional Notes Field */}
                  <div className="space-y-1">
                    <label className="font-mono text-[9.5px] font-bold text-[#141418] uppercase block">
                      Keterangan Tambahan Guru (Opsional)
                    </label>
                    <textarea
                      rows={2}
                      value={achExtraNotes}
                      onChange={(e) => setAchExtraNotes(e.target.value)}
                      placeholder="Detail saksi, juri, tempat, atau catatan pembinaan..."
                      className="w-full px-3 py-2 text-[12px] resize-none"
                    />
                  </div>

                  <button
                    type="submit"
                    className="neo-btn-sm w-full py-2.5 px-3 bg-[#00C875] text-[#141418] font-extrabold text-[12px] flex items-center justify-center gap-1.5"
                  >
                    <ThumbsUp className="w-4 h-4" />
                    <span>Simpan &amp; Berikan Kredit Positif</span>
                  </button>
                </form>
              </div>

              <div>
                <h4 className="text-xs font-extrabold text-[#141418] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <HeartHandshake className="w-4 h-4 text-[#141418]" />
                  Riwayat Layanan BK ({studentServices.length})
                </h4>
                {studentServices.length > 0 ? (
                  <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
                    {studentServices.map((s) => (
                      <div key={s.id} className="bg-[#FFFDF6] border border-[#141418]/20 rounded-xl p-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="flex-1 min-w-0">
                          <p className="font-extrabold text-[#141418] truncate">{s.serviceType}</p>
                          <p className="text-[10px] text-[#52525B] font-semibold">{formatCardDateTime(s.date, s.startTime)}</p>
                          <p className="text-[10px] text-[#141418] font-medium truncate mt-0.5">{s.problem}</p>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            onClick={() => addToGoogleCalendar(s)}
                            className="p-1.5 bg-[#FFF4CC] hover:bg-[#FFC224] text-[#141418] border border-[#141418]/40 rounded-lg transition-all cursor-pointer shadow-2xs text-[10px] font-extrabold flex items-center gap-1"
                            title="Tambah Sesi ini ke Google Calendar"
                          >
                            <span>+ Kalender</span>
                          </button>
                          <button
                            onClick={() => setEditingService(s)}
                            className="p-1.5 bg-white hover:bg-[#141418] text-[#141418] hover:text-white border border-[#141418]/25 rounded-lg transition-all cursor-pointer shadow-2xs"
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
                            className="p-1.5 bg-white hover:bg-[#141418] text-[#141418] hover:text-white border border-[#141418]/25 rounded-lg transition-all cursor-pointer shadow-2xs"
                            title="Unduh Bukti Layanan BK PDF"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-[#52525B] font-medium italic bg-[#FFFDF6] border border-dashed border-[#141418]/20 p-2.5 rounded-xl text-center">Siswa ini belum pernah terlibat dalam bimbingan konseling.</p>
                )}
              </div>
            </div>

            {/* Download Recap PDF & Print-friendly Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              <button
                type="button"
                onClick={() => downloadStudentRecapPDF(currentStudent, studentViolations, studentServices, studentAchievements)}
                className="flex items-center justify-center gap-2 py-3 px-4 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold transition-all shadow-[3px_3px_0px_#141418] active:translate-y-[1px] active:shadow-none cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Unduh PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintStudent(currentStudent)}
                className="flex items-center justify-center gap-2 py-3 px-4 bg-[#FFFDF6] hover:bg-[#FFF4CC] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold transition-all shadow-[3px_3px_0px_#141418] active:translate-y-[1px] active:shadow-none cursor-pointer"
              >
                <Printer className="w-4 h-4 text-[#141418]" />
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
            <div className="bg-[#FFF8E1] border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-[16px] p-4 space-y-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-[#141418] border-[1.6px] border-[#141418] rounded-xl text-[#FFC224] flex-shrink-0">
                  <Lightbulb className="w-5 h-5" />
                </div>
                <div>
                  <span className="font-mono text-[9.5px] font-bold uppercase bg-[#FFC224] text-[#141418] px-2 py-0.5 rounded-full border border-[#141418] tracking-wider">
                    Hasil Analitik Kasus
                  </span>
                  <h4 className="text-sm font-extrabold text-[#141418] mt-1">
                    {recommendation.title}
                  </h4>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs bg-white/70 p-3 rounded-xl border border-[#2D6BFF]">
                <div>
                  <span className="text-[9px] text-gray-400 uppercase font-bold block">Rekomendasi Layanan</span>
                  <span className="font-extrabold text-[#141418]">{recommendation.method}</span>
                </div>
                <div>
                  <span className="text-[9px] text-gray-400 uppercase font-bold block">Teknik Terapi Pendekatan</span>
                  <span className="font-extrabold text-[#141418]">{recommendation.technique}</span>
                </div>
              </div>

              <div className="text-xs space-y-1">
                <span className="text-[10px] text-gray-500 font-extrabold uppercase">Rasional Klinis Guru BK:</span>
                <p className="text-[#3d4947] font-semibold leading-relaxed bg-white/40 p-3 rounded-xl border border-gray-200/50 italic">
                  "{recommendation.description}"
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs font-extrabold text-[#141418] bg-[#E8F0FF]/60 p-2.5 rounded-xl border border-[#141418]/20">
                <span className="flex h-2 w-2 rounded-full bg-[#2D6BFF] animate-ping"></span>
                <span>Target Eksekusi Tindakan:</span>
                <span className="text-[#141418] underline decoration-amber-500 decoration-2">{recommendation.duration}</span>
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
                      className="w-4.5 h-4.5 mt-0.5 text-[#143B9E] border-gray-300 rounded focus:ring-[#2D6BFF]/35 accent-[#2D6BFF] cursor-pointer"
                    />
                    <label htmlFor={`step-${idx}`} className="text-xs font-semibold text-gray-700 leading-relaxed cursor-pointer select-none group-hover:text-[#141418] transition-colors">
                      <span className="font-bold text-[#143B9E] mr-1">Langkah {idx + 1}:</span>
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
        <div className="fixed inset-0 bg-[#141418]/65 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <form
            onSubmit={handleAddSubmit}
            className="bg-[#FAF9F5] rounded-2xl w-full max-w-md p-6 shadow-[6px_6px_0px_#141418] relative border-2 border-[#141418] animate-in zoom-in-95 duration-200 space-y-4"
          >
            <button
              type="button"
              onClick={() => setShowAddModal(false)}
              className="absolute top-4 right-4 p-1.5 hover:bg-[#141418]/10 rounded-full transition-colors cursor-pointer"
            >
              <X className="w-5 h-5 text-[#141418]" />
            </button>
            <div className="border-b-2 border-[#141418]/15 pb-3">
              <h3 className="text-lg font-extrabold text-[#141418]">
                Tambah Data Siswa Baru
              </h3>
              <p className="text-xs text-[#52525B] font-semibold">
                Silakan isi data diri siswa di bawah dengan benar.
              </p>
            </div>

            {/* Form Fields */}
            <div className="space-y-1">
              <label className="text-xs font-extrabold text-[#141418]">NISN</label>
              <input
                type="text"
                value={newNis}
                onChange={(e) => setNewNis(e.target.value.replace(/\D/g, ''))}
                placeholder="Misal: 0118019827 (10 digit)"
                maxLength={10}
                required
                className="w-full bg-[#FFFDF6] border-2 border-[#141418]/25 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-extrabold text-[#141418]">Nama Lengkap</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nama lengkap siswa"
                required
                className="w-full bg-[#FFFDF6] border-2 border-[#141418]/25 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-extrabold text-[#141418]">Kelas</label>
                {allLabels.length > 0 && (
                  <select
                    value={newClass}
                    onChange={(e) => setNewClass(e.target.value)}
                    className="w-full bg-[#FFFDF6] border-2 border-[#141418]/25 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#141418] focus:outline-none focus:border-[#141418] cursor-pointer"
                  >
                    {allLabels.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                    <option value="__custom__">+ Ketik Kelas Baru</option>
                  </select>
                )}
                {(allLabels.length === 0 || newClass === '__custom__') && (
                  <input
                    type="text"
                    required
                    value={customAddClassInput}
                    onChange={(e) => setCustomAddClassInput(e.target.value)}
                    placeholder="Contoh: 7A"
                    className="w-full bg-[#FFFDF6] border-2 border-[#141418]/25 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-extrabold text-[#141418]">Gender</label>
                <div className="flex bg-[#EFECE3] border border-[#141418]/20 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setNewGender('L')}
                    className={`flex-1 text-center py-2 text-xs font-extrabold rounded-lg transition-all cursor-pointer ${
                      newGender === 'L'
                        ? 'bg-[#141418] text-white shadow-xs'
                        : 'text-[#52525B] hover:text-[#141418]'
                    }`}
                  >
                    Laki-laki
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewGender('P')}
                    className={`flex-1 text-center py-2 text-xs font-extrabold rounded-lg transition-all cursor-pointer ${
                      newGender === 'P'
                        ? 'bg-[#141418] text-white shadow-xs'
                        : 'text-[#52525B] hover:text-[#141418]'
                    }`}
                  >
                    Perempuan
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-4 flex gap-3 border-t-2 border-[#141418]/15">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="flex-1 py-2.5 bg-white hover:bg-[#EFECE3] border-2 border-[#141418]/25 rounded-xl text-xs font-extrabold text-[#141418] transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold transition-all shadow-[3px_3px_0px_#141418] active:translate-y-[1px] active:shadow-none cursor-pointer"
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
            className="fixed inset-0 bg-[#141418]/65 backdrop-blur-xs flex items-center justify-center z-50 p-4"
            onClick={() => {
              setSelectedDetailStudent(null);
              setConfirmDeleteStudentId(null);
            }}
          >
            <div
              className="bg-[#FAF9F5] rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-5 shadow-[6px_6px_0px_#141418] border-2 border-[#141418] space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header Profil Ringkas */}
              <div className="flex items-start justify-between gap-3 pb-3 border-b-2 border-[#141418]/15">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-full bg-[#FFC224] text-[#141418] border-2 border-[#141418] flex items-center justify-center font-extrabold text-sm shrink-0 overflow-hidden shadow-[2px_2px_0px_#141418]">
                    {s.avatarUrl ? (
                      <img src={s.avatarUrl} alt={s.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <span>{s.initials}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-extrabold text-[#141418] leading-snug break-words">{s.name}</h3>
                    <p className="text-xs text-[#52525B] font-semibold mt-0.5">
                      Absen {absenNo} • Kelas {formatShortClassLabel(s.class)} • NISN: {s.nisn || s.nis || '-'}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusBadge.cls}`}>
                        {statusBadge.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#FFFDF6] border border-[#141418]/20 text-[#141418]">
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
                  className="p-1.5 hover:bg-[#141418]/10 rounded-full text-[#141418] cursor-pointer shrink-0"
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
                  className="flex items-center justify-center gap-2 py-2.5 px-3 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold transition-all cursor-pointer shadow-[2px_2px_0px_#141418] active:translate-y-[1px] active:shadow-none"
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
                  className="flex items-center justify-center gap-2 py-2.5 px-3 bg-[#FFFDF6] hover:bg-[#FFF4CC] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold transition-all cursor-pointer shadow-[2px_2px_0px_#141418] active:translate-y-[1px] active:shadow-none"
                >
                  <Mail className="w-4 h-4 text-[#141418]" />
                  <span>Panggil Orang Tua</span>
                </button>
              </div>

              {/* Daftar Aksi Lanjutan */}
              <div className="border-2 border-[#141418]/20 rounded-xl divide-y divide-[#141418]/10 overflow-hidden bg-[#FFFDF6]">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    if (onNavigateToProfile) onNavigateToProfile(s.id);
                    else setShowDossierModal(s);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#141418] hover:bg-[#FFF4CC]/60 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <User className="w-4 h-4 text-[#141418]" />
                    <span>Profil Lengkap</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#52525B]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    setEditingStudent(s);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#141418] hover:bg-[#FFF4CC]/60 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Edit3 className="w-4 h-4 text-[#141418]" />
                    <span>Edit</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#52525B]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const sViolations = violations.filter((v) => doesStudentMatchRecord(v, s));
                    const sServices = services.filter((sv) => doesServiceMatchStudent(sv, s));
                    downloadStudentRecapPDF(s, sViolations, sServices);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#141418] hover:bg-[#FFF4CC]/60 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Download className="w-4 h-4 text-[#141418]" />
                    <span>Unduh PDF</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#52525B]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    setShowDossierModal(s);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#141418] hover:bg-[#FFF4CC]/60 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <History className="w-4 h-4 text-[#141418]" />
                    <span>Riwayat BK</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#52525B]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailStudent(null);
                    setDiagnosisStudent(s);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#141418] hover:bg-[#FFF4CC]/60 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Brain className="w-4 h-4 text-[#141418]" />
                    <span>Diagnosa AI</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#52525B]" />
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
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#141418] hover:bg-[#FFF4CC]/60 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Mail className="w-4 h-4 text-[#141418]" />
                    <span>Kirim Email Notifikasi</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#52525B]" />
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

      {/* Header Ringkas Menu Siswa */}
      <div className="bg-[#FFFDF6] rounded-2xl border-2 border-[#141418] shadow-[4px_4px_0px_#141418] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#141418] tracking-tight">Data Siswa</h1>
          <p className="text-xs font-semibold text-[#52525B] mt-0.5">
            {isLoadingPage && studentStats.total === 0
              ? 'Memuat jumlah siswa dari Firestore...'
              : `${studentStats.total} Siswa`} &bull; L: {studentStats.totalL} | P: {studentStats.totalP} &bull; {populatedClasses.length} Kelas Terisi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPageRefreshNonce((n) => n + 1)}
            disabled={isLoadingPage}
            className="flex items-center gap-1.5 px-3 py-2 border-2 border-[#141418]/25 bg-[#FAF9F5] hover:bg-[#FFF4CC] text-[#141418] rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
            title="Muat ulang jumlah siswa terbaru dari Firestore"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingPage ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openAddStudentModal}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold transition-all shadow-[2px_2px_0px_#141418] active:translate-y-[1px] active:shadow-none cursor-pointer"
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
            className="flex items-center gap-1.5 px-3 py-2 border-2 border-[#141418] bg-[#141418] hover:opacity-90 text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
            title="Import banyak siswa sekaligus dari file Excel atau CSV"
          >
            <Upload className="w-3.5 h-3.5 text-[#FFC224]" />
            <span>Import Excel/CSV</span>
          </button>
          {isStage2 && (
            <>
              <button
                type="button"
                onClick={handlePrintClassRecap}
                className="flex items-center gap-1.5 px-3 py-2 border-2 border-[#141418]/25 bg-[#FAF9F5] hover:bg-[#FFF4CC] text-[#141418] rounded-xl text-xs font-bold transition-all cursor-pointer"
                title="Cetak rekapitulasi siswa kelas ini ke PDF"
              >
                <Printer className="w-3.5 h-3.5 text-[#141418]" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCSV}
                className="flex items-center gap-1.5 px-3 py-2 border-2 border-[#141418]/25 bg-[#FAF9F5] hover:bg-[#FFF4CC] text-[#141418] rounded-xl text-xs font-bold transition-all cursor-pointer"
                title="Unduh data siswa kelas ini ke CSV"
              >
                <Download className="w-3.5 h-3.5 text-[#141418]" />
                <span>CSV</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* TAHAP 1: GRID DAFTAR KELAS MILIK SEKOLAH */}
      {!isStage2 && (
        <div className="space-y-4">
          {(populatedClasses.length > 0 || emptyCustomClasses.length > 0) && (
            <div className="bg-[#FFFDF6] rounded-2xl border-2 border-[#141418] shadow-[3px_3px_0px_#141418] p-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#141418]" />
                <input
                  type="text"
                  placeholder="Cari nama atau NISN siswa (pencarian global semua kelas)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-8 py-2.5 bg-white border-2 border-[#141418]/25 rounded-xl text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418] placeholder:text-[#52525B]/70"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#141418] cursor-pointer"
                    aria-label="Hapus pencarian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={openAddStudentModal}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold transition-all shadow-[2px_2px_0px_#141418] active:translate-y-[1px] active:shadow-none cursor-pointer shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Tambah Siswa</span>
              </button>
            </div>
          )}

          {rosterError && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900">
              <span className="font-bold">{rosterError}</span>
              <button
                type="button"
                onClick={() => setPageRefreshNonce((n) => n + 1)}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {(isLoadingPage || isLoadingClasses) && populatedClasses.length === 0 && emptyCustomClasses.length === 0 ? (
            <div className="bg-[#FFFDF6] rounded-2xl border-2 border-[#141418]/20 p-12 text-center space-y-2">
              <div className="w-8 h-8 rounded-full border-4 border-[#141418]/20 border-t-[#141418] animate-spin mx-auto" />
              <p className="text-xs font-bold text-[#52525B]">Memuat daftar kelas &amp; jumlah siswa dari Firestore...</p>
            </div>
          ) : populatedClasses.length === 0 && emptyCustomClasses.length === 0 ? (
            <div className="rounded-[20px] border-[2px] border-dashed border-[#141418]/25 bg-[#FAF9F5] p-6 sm:p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#FFF5D6] border-[1.8px] border-[#141418] text-[#141418] flex items-center justify-center mx-auto shadow-[2px_2px_0px_#141418]">
                <Users className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-[#141418]">
                  Belum ada data siswa di sekolah ini.
                </h3>
                <p className="text-xs text-[#52525B] max-w-md mx-auto leading-relaxed">
                  Daftar kelas sekolah Anda akan terbentuk otomatis dari data siswa yang diimpor/ditambahkan, atau dari kelas yang dibuat admin di Pengaturan Kelas.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    resetCsvImportState();
                    setShowImportCsvModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] text-xs font-extrabold border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Siswa dari Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isUserAdmin) {
                      setShowQuickAddClassModal(true);
                    } else if (onOpenPengaturanKelas) {
                      onOpenPengaturanKelas();
                    } else {
                      showToast('Hanya Admin Sekolah yang dapat menambah kelas di Pengaturan Kelas.', 'info');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#141418] hover:opacity-90 text-white text-xs font-extrabold border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#FFC224]" />
                  <span>Tambah Kelas</span>
                </button>
                <button
                  type="button"
                  onClick={openAddStudentModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#FFF4CC] text-[#141418] text-xs font-extrabold border-[1.6px] border-[#141418] shadow-[2px_2px_0px_#141418] cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Tambah Siswa Manual</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {populatedClasses.length > 0 && (
                <div className="grid grid-cols-3 gap-2.5">
                  {populatedClasses.map((cls) => {
                    const gradePrefix = String(cls.label || '')[0];
                    const topStripe =
                      gradePrefix === '7'
                        ? 'bg-[#E0F7FC]'
                        : gradePrefix === '8'
                          ? 'bg-[#E7FBF0]'
                          : 'bg-[#FFE6F2]';
                    return (
                      <button
                        key={cls.key}
                        type="button"
                        onClick={() => handleOpenClass(cls.key, cls.label)}
                        className="rounded-[16px] border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] p-2.5 transition-all flex flex-col justify-between gap-2 bg-white text-left w-full cursor-pointer active:translate-y-[2px] active:shadow-none"
                      >
                        <div className="flex items-center justify-between gap-1 w-full">
                          <span
                            className="text-[20px] font-extrabold tracking-tight leading-none text-[#141418]"
                            style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                          >
                            {cls.label}
                          </span>
                          <span className={`w-5 h-5 rounded-md border-[1.4px] border-[#141418] flex items-center justify-center shrink-0 ${topStripe}`}>
                            <ChevronRight className="w-3 h-3 text-[#141418] stroke-[2.5]" />
                          </span>
                        </div>
                        <div>
                          <p className="font-mono text-[10.5px] font-bold mt-1 leading-tight tabular-nums text-[#141418]">
                            {cls.total} Siswa
                          </p>
                          <p className="font-mono text-[9.5px] font-bold text-[#52525B] mt-0.5 tabular-nums whitespace-nowrap">
                            L:{cls.male} P:{cls.female}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {emptyCustomClasses.length > 0 && (
                <div className="rounded-2xl border border-[#bcc9c6]/60 bg-[#FAF9F5] p-3 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setShowEmptyClassesAccordion((prev) => !prev)}
                    className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold text-[#141418]">
                        Kelas Belum Terisi ({emptyCustomClasses.length})
                      </span>
                      <span className="text-[10px] font-semibold text-[#52525B]">
                        Dibuat admin &bull; klik untuk buka/lipat
                      </span>
                    </div>
                    {showEmptyClassesAccordion ? (
                      <ChevronUp className="w-4 h-4 text-[#141418] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#141418] shrink-0" />
                    )}
                  </button>

                  {showEmptyClassesAccordion && (
                    <div className="grid grid-cols-3 gap-2.5 pt-1">
                      {emptyCustomClasses.map((cls) => (
                        <button
                          key={cls.key}
                          type="button"
                          onClick={() => handleOpenClass(cls.key, cls.label)}
                          className="rounded-[16px] border-[1.8px] border-[#141418] shadow-[2px_2px_0px_#141418] p-2.5 transition-all flex flex-col justify-between gap-2 bg-[#FFFBF0] text-left w-full cursor-pointer active:translate-y-[1.5px] active:shadow-none"
                        >
                          <div className="flex items-center justify-between gap-1 w-full">
                            <span
                              className="text-[18px] font-extrabold tracking-tight leading-none text-[#7A5300]"
                              style={{ fontFamily: '"Bricolage Grotesque", sans-serif' }}
                            >
                              {cls.label}
                            </span>
                            <span className="w-5 h-5 rounded-md border-[1.4px] border-[#141418] flex items-center justify-center shrink-0 bg-[#FFF3CC]">
                              <ChevronRight className="w-3 h-3 text-[#7A5300] stroke-[2.5]" />
                            </span>
                          </div>
                          <div>
                            <p className="font-mono text-[10px] font-bold mt-1 leading-tight tabular-nums text-[#7A5300]">
                              0 Siswa
                            </p>
                            <p className="font-mono text-[9.5px] font-bold text-[#52525B] mt-0.5 tabular-nums whitespace-nowrap">
                              L:0 P:0
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAHAP 2: TABEL SISWA KELAS TERPILIH ATAU HASIL PENCARIAN GLOBAL */}
      {isStage2 && (
        <div className="space-y-3">
          {/* Bar Atas Tabel: Kembali + Judul + Search Khusus Kelas + Filter JK */}
          <div className="bg-[#FFFDF6] rounded-2xl border-2 border-[#141418] shadow-[4px_4px_0px_#141418] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleBackToClassGrid}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border-2 border-[#141418] bg-[#FAF9F5] hover:bg-[#FFF4CC] text-[#141418] text-xs font-extrabold transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-[#141418]" />
                  <span>&lt; Kembali ke Daftar Kelas</span>
                </button>
                <h2 className="text-base sm:text-lg font-black text-[#141418] tracking-tight">
                  {selectedClassKey
                    ? `Kelas ${activeClassSummary?.label || filterClass} - ${filteredStudents.length} Siswa`
                    : `Hasil Pencarian - ${filteredStudents.length} Siswa`}
                </h2>
              </div>

              {/* Filter JK Semua / L / P */}
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-extrabold text-[#52525B] uppercase tracking-wider">JK:</span>
                <div className="inline-flex bg-[#EFECE3] border border-[#141418]/20 p-1 rounded-xl">
                  {(['Semua', 'L', 'P'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setFilterGender(g)}
                      className={`px-3 py-1 text-xs font-extrabold rounded-lg transition-all cursor-pointer ${
                        filterGender === g
                          ? 'bg-[#141418] text-white shadow-xs'
                          : 'text-[#52525B] hover:text-[#141418]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#141418]" />
                <input
                  type="text"
                  placeholder={
                    selectedClassKey
                      ? `Cari nama atau NISN di Kelas ${activeClassSummary?.label || filterClass}...`
                      : 'Cari nama atau NISN siswa (semua kelas)...'
                  }
                  value={selectedClassKey ? classSearchQuery : searchQuery}
                  onChange={(e) => {
                    if (selectedClassKey) setClassSearchQuery(e.target.value);
                    else setSearchQuery(e.target.value);
                  }}
                  className="w-full pl-10 pr-8 py-2 bg-white border-2 border-[#141418]/25 rounded-xl text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418] placeholder:text-[#52525B]/70"
                />
                {(selectedClassKey ? classSearchQuery : searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedClassKey) setClassSearchQuery('');
                      else setSearchQuery('');
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#141418] cursor-pointer"
                    aria-label="Hapus pencarian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedClassKey) setClassSearchQuery('');
                    else setSearchQuery('');
                    setFilterGender('Semua');
                    setFilterDisciplineStatus('semua');
                  }}
                  className="px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 rounded-xl cursor-pointer border-2 border-rose-200"
                >
                  Reset
                </button>
              )}
            </div>

            {/* Quick Discipline Status Filter Chips */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {(
                [
                  { id: 'semua', label: 'Semua' },
                  { id: 'prima', label: 'Prima' },
                  { id: 'pendampingan', label: 'Pendampingan' },
                  { id: 'kritis', label: 'Kritis' },
                  { id: 'apresiasi', label: 'Berprestasi' },
                ] as const
              ).map((chip) => {
                const isActive = filterDisciplineStatus === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      setFilterDisciplineStatus(chip.id);
                      setPageNumber(1);
                    }}
                    className={`px-3 py-1 rounded-full text-[11px] font-extrabold border transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                        : 'bg-[#FAF9F5] text-[#52525B] border-[#141418]/20 hover:bg-[#FFF4CC] hover:text-[#141418]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tabel Siswa Rapi: No | NISN | Nama Siswa | Kelas | JK | Poin | Aksi [Konseling | Lihat] */}
          <div className="bg-[#FFFDF6] rounded-2xl border-2 border-[#141418] shadow-[4px_4px_0px_#141418] overflow-hidden">
            {isLoadingPage && paginatedStudents.length === 0 ? (
              <div className="px-6 py-14 text-center space-y-2.5">
                <div className="w-8 h-8 rounded-full border-4 border-[#141418]/20 border-t-[#141418] animate-spin mx-auto" />
                <p className="text-xs font-bold text-[#52525B]">Memuat data siswa dari Firestore...</p>
              </div>
            ) : filteredStudents.length === 0 ? (
              <div className="px-6 py-14 text-center space-y-2.5">
                <div className="w-11 h-11 rounded-full bg-[#EFECE3] border border-[#141418]/20 text-[#52525B] flex items-center justify-center mx-auto">
                  <Search className="w-5 h-5" />
                </div>
                <h4 className="font-extrabold text-[#141418] text-sm">Tidak ada data siswa ditemukan</h4>
                <p className="text-xs text-[#52525B] max-w-xs mx-auto">
                  {selectedClassKey && (activeClassSummary?.total ?? 0) === 0
                    ? `Belum ada siswa tercatat di Kelas ${activeClassSummary?.label || filterClass}.`
                    : 'Ubah kata kunci pencarian, status kedisiplinan, atau filter JK untuk menampilkan siswa.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[calc(100vh-290px)]">
                <table className="w-full min-w-[720px] border-collapse text-[13px]">
                  <thead className="sticky top-0 z-10 bg-[#141418] text-white border-b-2 border-[#141418]">
                    <tr className="text-left text-[11px] font-extrabold uppercase tracking-wider text-white">
                      <th className="py-2.5 px-3 w-12 text-center">No</th>
                      <th className="py-2.5 px-3 w-32">NISN</th>
                      <th className="py-2.5 px-3">Nama Siswa</th>
                      <th className="py-2.5 px-3 w-20 text-center">Kelas</th>
                      <th className="py-2.5 px-3 w-16 text-center">JK</th>
                      <th className="py-2.5 px-3 w-24 text-right">Poin</th>
                      <th className="py-2.5 px-3 w-36 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedStudents.map((student, idx) => {
                      const rowNo = (safePageNumber - 1) * PAGE_SIZE + idx + 1;
                      const netPoints = Math.max(0, (student.violationPoints || 0) - (student.achievementPoints || 0));
                      const nisnDisplay = String(student.nisn || student.nis || '').trim() || '-';
                      const classDisplay = formatShortClassLabel(student.class) || student.class || '-';
                      const genderCode = getStudentGenderCode(student);
                      const genderClass =
                        genderCode === 'L'
                          ? 'bg-sky-50 text-sky-700 border-sky-200'
                          : genderCode === 'P'
                            ? 'bg-pink-50 text-pink-700 border-pink-200'
                            : 'bg-gray-50 text-gray-500 border-gray-200';
                      const pointClass =
                        netPoints >= 50
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : netPoints > 0
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200';

                      return (
                        <tr
                          key={student.id}
                          onClick={() => setSelectedDetailStudent(student)}
                          className={`border-b border-[#141418]/10 cursor-pointer transition-colors hover:bg-[#FFF4CC] ${
                            idx % 2 === 1 ? 'bg-[#F3F1EA]' : 'bg-white'
                          }`}
                        >
                          <td className="py-2 px-3 text-center font-bold text-[#52525B] tabular-nums">
                            {rowNo}
                          </td>
                          <td className="py-2 px-3 font-mono font-semibold text-[#52525B] whitespace-nowrap">
                            {nisnDisplay}
                          </td>
                          <td className="py-2 px-3 font-bold text-[#141418] whitespace-nowrap">
                            {student.name}
                          </td>
                          <td className="py-2 px-3 text-center font-extrabold text-[#141418] whitespace-nowrap">
                            {classDisplay}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <span className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-[11px] font-extrabold border ${genderClass}`}>
                              {genderCode || '-'}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-bold border tabular-nums ${pointClass}`}>
                              {netPoints}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onNavigateToForm('tambah-layanan', student.id)}
                                className="px-2 py-1 rounded-lg bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418] text-[11px] font-extrabold transition-colors cursor-pointer"
                                title="Mulai Konseling"
                              >
                                Konseling
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedDetailStudent(student)}
                                className="px-2 py-1 rounded-lg bg-[#141418] hover:opacity-90 text-white border border-[#141418] text-[11px] font-bold transition-colors cursor-pointer"
                              >
                                Lihat
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Footer Pagination: 50 per halaman */}
            <div className="px-4 py-3 bg-[#FAF9F5] border-t-2 border-[#141418]/15 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#52525B]">
                Menampilkan {filteredStudents.length === 0 ? '0' : `${pageStartDisplay}-${pageEndDisplay}`} dari {filteredStudents.length}
              </span>
              {totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePageNumber <= 1}
                    onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                    className="px-3.5 py-1.5 rounded-xl border-2 border-[#141418]/25 bg-white hover:bg-[#FFF4CC] disabled:opacity-40 text-xs font-extrabold text-[#141418] cursor-pointer disabled:cursor-not-allowed"
                  >
                    &larr; Sebelumnya
                  </button>
                  <span className="font-extrabold text-[#141418] tabular-nums">
                    {safePageNumber} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePageNumber >= totalPages}
                    onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}
                    className="px-3.5 py-1.5 rounded-xl bg-[#141418] hover:opacity-90 disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer disabled:cursor-not-allowed"
                  >
                    Berikutnya &rarr;
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDIT PROFIL SISWA */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141418]/65 p-4 animate-in fade-in duration-200">
          <div className="bg-[#FAF9F5] rounded-2xl max-w-md w-full overflow-hidden border-2 border-[#141418] shadow-[6px_6px_0px_#141418] animate-in zoom-in-95 duration-200 flex flex-col">
            <div className="p-5 border-b-2 border-[#141418]/15 bg-[#FFFDF6] flex justify-between items-center">
              <div>
                <h3 className="font-extrabold text-[#141418] text-base flex items-center gap-2">
                  <Edit3 className="w-5 h-5 text-[#141418]" />
                  <span>Edit Profil Siswa</span>
                </h3>
                <p className="text-xs text-[#52525B] font-semibold mt-0.5">
                  Perbarui NISN, nama, kelas, atau gender siswa
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="p-1.5 hover:bg-[#141418]/10 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 text-[#141418]" />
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
                <label className="text-[10px] font-extrabold text-[#52525B] uppercase tracking-wider">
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
                  className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#52525B] uppercase tracking-wider">
                  Nama Lengkap Siswa
                </label>
                <input
                  type="text"
                  required
                  value={editingStudent.name}
                  onChange={(e) => setEditingStudent({ ...editingStudent, name: e.target.value })}
                  className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase tracking-wider">
                    Kelas
                  </label>
                  <input
                    type="text"
                    required
                    value={editingStudent.class}
                    onChange={(e) => setEditingStudent({ ...editingStudent, class: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase tracking-wider">
                    Jenis Kelamin
                  </label>
                  <select
                    value={editingStudent.gender}
                    onChange={(e) => setEditingStudent({ ...editingStudent, gender: e.target.value as 'L' | 'P' })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418] cursor-pointer"
                  >
                    <option value="L">Laki-laki (L)</option>
                    <option value="P">Perempuan (P)</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 flex gap-3 border-t-2 border-[#141418]/15">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="flex-1 py-2.5 bg-white hover:bg-[#EFECE3] border-2 border-[#141418]/25 rounded-xl text-xs font-extrabold text-[#141418] transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold transition-all shadow-[3px_3px_0px_#141418] active:translate-y-[1px] active:shadow-none cursor-pointer"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141418]/65 p-4 animate-in fade-in duration-200">
          <div className="bg-[#FAF9F5] rounded-2xl max-w-lg w-full overflow-hidden border-2 border-[#141418] shadow-[6px_6px_0px_#141418] animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
            <div className="p-5 border-b-2 border-[#141418]/15 bg-[#FFFDF6] flex justify-between items-center">
              <div>
                <h3 className="font-extrabold text-[#141418] text-lg flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-[#ba1a1a]" />
                  <span>Edit Catatan Pelanggaran</span>
                </h3>
                <p className="text-xs text-[#52525B] font-semibold mt-0.5">
                  Siswa: {editingViolation.studentName} ({editingViolation.studentClass})
                </p>
              </div>
              <button
                onClick={() => setEditingViolation(null)}
                className="p-1.5 hover:bg-[#141418]/10 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 text-[#141418]" />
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
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Kategori Pelanggaran</label>
                  <input
                    type="text"
                    required
                    value={editingViolation.category}
                    onChange={(e) => setEditingViolation({ ...editingViolation, category: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Bobot Pelanggaran</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={editingViolation.pointsAdded}
                    onChange={(e) => setEditingViolation({ ...editingViolation, pointsAdded: Number(e.target.value) })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={editingViolation.date}
                    onChange={(e) => setEditingViolation({ ...editingViolation, date: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Waktu</label>
                  <input
                    type="time"
                    required
                    value={editingViolation.time}
                    onChange={(e) => setEditingViolation({ ...editingViolation, time: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Lokasi</label>
                  <input
                    type="text"
                    required
                    value={editingViolation.location}
                    onChange={(e) => setEditingViolation({ ...editingViolation, location: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Pelapor (Guru / Staff)</label>
                  <input
                    type="text"
                    required
                    value={editingViolation.reportedBy}
                    onChange={(e) => setEditingViolation({ ...editingViolation, reportedBy: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Keterangan Kejadian</label>
                <textarea
                  rows={2}
                  required
                  value={editingViolation.notes}
                  onChange={(e) => setEditingViolation({ ...editingViolation, notes: e.target.value })}
                  className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418] resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Pihak yang Menangani</label>
                  <select
                    value={editingViolation.handledBy || 'Belum Ditangani'}
                    onChange={(e) => setEditingViolation({ 
                      ...editingViolation, 
                      handledBy: e.target.value as any 
                    })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418] cursor-pointer"
                  >
                    <option value="Belum Ditangani">Belum Ditangani</option>
                    <option value="Wali Kelas">Wali Kelas</option>
                    <option value="Guru BK">Guru BK</option>
                    <option value="Wali Kelas & Guru BK">Wali Kelas & Guru BK</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Progress Penanganan</label>
                  <input
                    type="text"
                    placeholder="Siswa dipanggil, diberikan nasihat, dsb..."
                    value={editingViolation.handlingProgress || ''}
                    onChange={(e) => setEditingViolation({ ...editingViolation, handlingProgress: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t-2 border-[#141418]/15">
                <button
                  type="button"
                  onClick={() => setEditingViolation(null)}
                  className="flex-1 py-2.5 px-4 bg-white hover:bg-[#EFECE3] border-2 border-[#141418]/25 text-[#141418] font-extrabold rounded-xl transition-all cursor-pointer text-center"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 px-4 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] font-extrabold rounded-xl transition-all shadow-[3px_3px_0px_#141418] active:translate-y-[1px] active:shadow-none cursor-pointer text-center"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141418]/65 p-4 animate-in fade-in duration-200">
          <div className="bg-[#FAF9F5] rounded-2xl max-w-lg w-full overflow-hidden border-2 border-[#141418] shadow-[6px_6px_0px_#141418] animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
            <div className="p-5 border-b-2 border-[#141418]/15 bg-[#FFFDF6] flex justify-between items-center">
              <div>
                <h3 className="font-extrabold text-[#141418] text-lg flex items-center gap-2">
                  <HeartHandshake className="w-5 h-5 text-[#141418]" />
                  <span>Edit Rekam Layanan BK</span>
                </h3>
                <p className="text-xs text-[#52525B] font-semibold mt-0.5">
                  Arsip Sesi Bimbingan & Konseling
                </p>
              </div>
              <button
                onClick={() => setEditingService(null)}
                className="p-1.5 hover:bg-[#141418]/10 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 text-[#141418]" />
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
                <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Jenis Layanan BK</label>
                <select
                  value={editingService.serviceType}
                  onChange={(e) => setEditingService({ ...editingService, serviceType: e.target.value as any })}
                  className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418] cursor-pointer"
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
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={editingService.date}
                    onChange={(e) => setEditingService({ ...editingService, date: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-2 py-1.5 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Waktu Mulai</label>
                  <input
                    type="time"
                    required
                    value={editingService.startTime}
                    onChange={(e) => setEditingService({ ...editingService, startTime: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-2 py-1.5 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Waktu Selesai</label>
                  <input
                    type="time"
                    required
                    value={editingService.endTime}
                    onChange={(e) => setEditingService({ ...editingService, endTime: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-2 py-1.5 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Pokok Masalah / Pembahasan</label>
                <input
                  type="text"
                  required
                  value={editingService.problem}
                  onChange={(e) => setEditingService({ ...editingService, problem: e.target.value })}
                  className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Deskripsi Kasus & Analisis</label>
                <textarea
                  rows={2}
                  required
                  value={editingService.description}
                  onChange={(e) => setEditingService({ ...editingService, description: e.target.value })}
                  className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418] resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Status Kasus</label>
                  <select
                    value={editingService.status}
                    onChange={(e) => setEditingService({ ...editingService, status: e.target.value as any })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418] cursor-pointer"
                  >
                    <option value="Terjadwal">Terjadwal</option>
                    <option value="Selesai">Selesai</option>
                    <option value="Dibatalkan">Dibatalkan</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Rencana Tindak Lanjut</label>
                  <input
                    type="text"
                    required
                    value={editingService.followUp}
                    onChange={(e) => setEditingService({ ...editingService, followUp: e.target.value })}
                    className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-[#52525B] uppercase">Hasil Akhir / Kesepakatan (Output)</label>
                <textarea
                  rows={2}
                  required
                  value={editingService.output}
                  onChange={(e) => setEditingService({ ...editingService, output: e.target.value })}
                  className="w-full bg-white border-2 border-[#141418]/25 rounded-xl px-3 py-2 text-xs font-semibold text-[#141418] focus:outline-none focus:border-[#141418] resize-none"
                />
              </div>

              <div className="flex gap-3 pt-4 border-t-2 border-[#141418]/15">
                <button
                  type="button"
                  onClick={() => setEditingService(null)}
                  className="flex-1 py-2.5 px-4 bg-white hover:bg-[#EFECE3] border-2 border-[#141418]/25 text-[#141418] font-extrabold rounded-xl transition-all cursor-pointer text-center"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 px-4 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] font-extrabold rounded-xl transition-all shadow-[3px_3px_0px_#141418] active:translate-y-[1px] active:shadow-none cursor-pointer text-center"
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
            <div className="bg-[#FAF9F5] border-b-2 border-[#141418]/15 px-6 py-4 flex items-center justify-between gap-4 no-print flex-shrink-0">
              <div className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-[#141418]" />
                <div>
                  <h3 className="text-sm font-extrabold text-[#141418] uppercase tracking-wider">
                    Pratinjau Cetak Profil Siswa
                  </h3>
                  <p className="text-[10px] text-[#52525B] font-semibold leading-relaxed">
                    Dokumen siap cetak. Gunakan tombol di kanan atau tekan Ctrl+P untuk mencetak melalui peramban.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] rounded-xl text-xs font-extrabold shadow-[2px_2px_0px_#141418] transition-all cursor-pointer active:translate-y-[1px] active:shadow-none"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Sekarang (Print)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintStudent(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border-2 border-[#141418]/25 bg-white hover:bg-[#EFECE3] text-[#141418] rounded-xl text-xs font-bold transition-all cursor-pointer"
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
                    <svg className="w-12 h-12 text-[#141418]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
                          : 'bg-[#FAF9F5] text-[#141418] border-[#141418]/30'
                      }`}>
                        {Math.max(0, printStudent.violationPoints - (printStudent.achievementPoints || 0))} Bobot
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-gray-500">Eskalasi Status</span>
                      <span className="font-extrabold text-[#141418]">
                        {(() => {
                          const pNet = Math.max(0, printStudent.violationPoints - (printStudent.achievementPoints || 0));
                          return pNet <= 20 ? 'Level I (Pembinaan Wali Kelas)' :
                            pNet <= 50 ? 'Level II (Eskalasi Guru BK)' :
                            pNet <= 75 ? 'Level III (Sidang Dewan Guru)' :
                            'Level IV (Tindakan Tegas Kepala Sekolah)';
                        })()}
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
                            <td className="border border-gray-300 px-2 py-1.5 font-bold text-[#141418]">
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
                            <td className="border border-gray-300 px-2 py-1.5 font-bold text-[#141418]">{s.serviceType}</td>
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
                    {(() => {
                      const pNet = Math.max(0, printStudent.violationPoints - (printStudent.achievementPoints || 0));
                      if (pNet === 0) {
                        return <p>Siswa menunjukkan sikap, kedisiplinan, dan budi pekerti yang sangat baik serta patut diteladani. Disarankan untuk mempertahankan prestasi karakter ini dan terus berpartisipasi dalam program-program apresiasi positif di sekolah.</p>;
                      }
                      if (pNet <= 20) {
                        return <p>Rekomendasi Tahap I: Siswa berada dalam rentang pembinaan ringan (Poin Bersih: {pNet}). Wali kelas direkomendasikan melakukan bimbingan intensif persuasif secara mandiri di kelas, mengamati perubahan harian, dan memperbanyak ruang apresiasi bagi aksi positif siswa.</p>;
                      }
                      if (pNet <= 50) {
                        return <p>Rekomendasi Tahap II (Siaga): Kolaborasi wali kelas dan Guru BK wajib ditingkatkan (Poin Bersih: {pNet}). Perlu dipanggil Orang Tua/Wali (Panggilan I) untuk merancang komitmen tertulis bersama demi memulihkan motivasi kedisiplinan siswa di sekolah.</p>;
                      }
                      if (pNet <= 75) {
                        return <p>Rekomendasi Tahap III (Sidang Dewan Guru): Eskalasi ke Sidang Kasus BK yang melibatkan Dewan Guru dan Komite Sekolah (Poin Bersih: {pNet}). Pemanggilan Orang Tua II wajib segera diselenggarakan untuk menegaskan sanksi mengikat dan penugasan khusus pembinaan.</p>;
                      }
                      return <p>Rekomendasi Tahap IV (Tindakan Kritis): Penanganan diserahkan penuh kepada Kepala Sekolah (Poin Bersih: {pNet}). Diperlukan tindakan tegas terukur, pengembalian sementara siswa kepada Orang Tua/Wali, atau komitmen bermeterai keras di hadapan jajaran pimpinan sekolah.</p>;
                    })()}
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

      {/* Modal Import CSV / Excel Siswa */}
      {showImportCsvModal && (
        <div
          className="fixed inset-0 z-[115] bg-[#0b1c30]/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-2 sm:p-4 overflow-hidden"
          onClick={() => !isImportingCsv && setShowImportCsvModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FAF9F5] rounded-2xl w-full max-w-xl border-2 border-[#141418] shadow-[6px_6px_0px_#141418] flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden"
          >
            {/* Header tetap di atas */}
            <div className="shrink-0 p-4 sm:p-5 border-b-2 border-[#141418]/15 flex items-center justify-between gap-3 bg-[#FFFDF6]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#FFC224] border-2 border-[#141418] text-[#141418] flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-[#141418] truncate">
                    Import Siswa dari Excel / CSV
                  </h3>
                  <p className="text-[11px] font-semibold text-[#52525B]">
                    NISN yang sudah ada akan dilewati otomatis
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isImportingCsv}
                onClick={() => setShowImportCsvModal(false)}
                aria-label="Tutup panel import"
                className="p-1.5 text-[#141418] hover:bg-[#141418]/10 rounded-xl cursor-pointer disabled:opacity-40 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Isi panel dapat digeser bebas di HP maupun laptop */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-[#FFFDF6] border-2 border-[#141418]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-extrabold text-[#141418]">Format Excel / CSV yang Didukung:</p>
                  <p className="text-[11px] font-mono text-[#141418] font-bold mt-0.5 break-all">
                    0118019827,ALISA RAMADHANI,9A,P
                  </p>
                  <p className="text-[10px] text-[#52525B] mt-0.5">
                    Mendukung file Excel (.xlsx/.xls) dan CSV tanpa header atau dengan header: nisn,nama,kelas,jenis_kelamin
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadStudentCsvTemplate}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white border-2 border-[#141418]/25 hover:bg-[#FFF4CC] text-[#141418] font-bold text-[11px] cursor-pointer shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh Template</span>
                </button>
              </div>

              <label className="flex flex-col items-center justify-center gap-1.5 p-4 sm:p-5 border-2 border-dashed border-[#141418]/35 hover:border-[#141418] rounded-2xl bg-[#FFFDF6] hover:bg-[#FFF4CC]/40 cursor-pointer transition-colors text-center">
                <Upload className="w-6 h-6 text-[#141418]" />
                <span className="font-extrabold text-[#141418] break-all">
                  {csvFileName ? `File dipilih: ${csvFileName}` : 'Pilih File Excel (.xlsx/.xls) atau CSV (.csv)'}
                </span>
                <span className="text-[11px] text-[#52525B]">
                  Urutan tanpa header: nisn,nama,kelas,jenis_kelamin &bull; Awalan 0 pada NISN tetap terjaga
                </span>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  disabled={isImportingCsv}
                  onChange={(e) => {
                    handleCsvFileChange(e);
                    e.target.value = '';
                  }}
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
                <div className="space-y-3">
                  {/* Ringkasan hitung preview */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
                      <p className="text-lg font-extrabold text-emerald-700 leading-tight">
                        {csvPreviewStats.newValidCount}
                      </p>
                      <p className="text-[10px] font-bold text-emerald-900 mt-0.5">Siap Masuk</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-center">
                      <p className="text-lg font-extrabold text-amber-700 leading-tight">
                        {csvPreviewStats.duplicateCount}
                      </p>
                      <p className="text-[10px] font-bold text-amber-900 mt-0.5">NISN Sudah Ada</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-center">
                      <p className="text-lg font-extrabold text-red-700 leading-tight">
                        {csvPreviewStats.invalidCount}
                      </p>
                      <p className="text-[10px] font-bold text-red-900 mt-0.5">Format Salah</p>
                    </div>
                  </div>

                  {/* Daftar preview data siswa */}
                  <div className="rounded-xl border-2 border-[#141418]/20 overflow-hidden bg-white">
                    <div className="px-3 py-2 bg-[#FFFDF6] border-b border-[#141418]/15 flex items-center justify-between gap-2 text-[11px] font-bold text-[#52525B]">
                      <span>Preview Data ({csvPreviewStats.totalCount} baris terbaca)</span>
                      <span className="font-mono text-[10px] text-[#141418] font-bold">
                        {csvParsed.mode === 'headerless' ? 'Tanpa Header' : csvParsed.headers.join(', ')}
                      </span>
                    </div>
                    <div className="divide-y divide-[#141418]/10 max-h-64 overflow-y-auto">
                      {csvPreviewStats.previewRows.slice(0, 50).map((row) => (
                        <div
                          key={`${row.rowNumber}-${row.nisn}-${row.nama}`}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#141418] break-words">
                              {row.nama}
                            </p>
                            <p className="text-[10px] text-[#52525B] font-mono">
                              NISN: {row.nisn} &bull; {row.kelas} &bull; {row.jenisKelamin}
                            </p>
                          </div>
                          {row.status === 'baru' && (
                            <span className="shrink-0 px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-[10px]">
                              Baru
                            </span>
                          )}
                          {row.status === 'duplikat' && (
                            <span className="shrink-0 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-bold text-[10px]">
                              Dilewati
                            </span>
                          )}
                          {row.status === 'error' && (
                            <span className="shrink-0 px-2 py-0.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-bold text-[10px]">
                              Salah
                            </span>
                          )}
                        </div>
                      ))}
                      {csvPreviewStats.previewRows.length > 50 && (
                        <div className="px-3 py-2 text-center text-[10px] font-semibold text-[#52525B] bg-[#FAF9F5]">
                          Menampilkan 50 baris pertama dari {csvPreviewStats.previewRows.length} baris.
                        </div>
                      )}
                    </div>
                  </div>

                  {csvPreviewStats.newValidCount === 0 && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-semibold flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        Tidak ada siswa baru untuk diimpor karena semua baris valid sudah memiliki NISN yang terdaftar atau formatnya belum lengkap.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {isImportingCsv && (
                <div className="p-3.5 rounded-xl bg-[#FFF4CC] border-2 border-[#141418] space-y-2">
                  <div className="flex items-center justify-between font-extrabold text-[#141418]">
                    <span className="inline-flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Menyimpan data siswa...
                    </span>
                    <span>
                      {csvProgress.processed} / {csvProgress.total}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-white border border-[#141418]/30 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#141418] transition-all duration-150"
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
                  <div className="flex items-center gap-2 font-extrabold text-sm">
                    <CheckCircle2
                      className={`w-5 h-5 shrink-0 ${
                        csvImportResult.failCount > 0 ? 'text-amber-600' : 'text-emerald-600'
                      }`}
                    />
                    <span>Import selesai &amp; daftar siswa sudah diperbarui</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-2.5 rounded-xl bg-white border border-emerald-200 text-center">
                      <p className="text-lg font-extrabold text-emerald-700 leading-tight">
                        {csvImportResult.successCount}
                      </p>
                      <p className="text-[10px] font-bold text-emerald-900 mt-0.5">Siswa Masuk</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white border border-amber-200 text-center">
                      <p className="text-lg font-extrabold text-amber-700 leading-tight">
                        {csvImportResult.skippedDuplicateCount}
                      </p>
                      <p className="text-[10px] font-bold text-amber-900 mt-0.5">Dilewati (NISN Ada)</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white border border-red-200 text-center">
                      <p className="text-lg font-extrabold text-red-700 leading-tight">
                        {csvImportResult.failCount}
                      </p>
                      <p className="text-[10px] font-bold text-red-900 mt-0.5">Gagal</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {csvImportResult.skippedDuplicateCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowSkippedCsvModal((prev) => !prev)}
                        className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] cursor-pointer"
                      >
                        {showSkippedCsvModal ? 'Sembunyikan' : 'Lihat'} yang dilewati ({csvImportResult.skippedDuplicateCount})
                      </button>
                    )}
                    {csvImportResult.failCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowFailedCsvModal((prev) => !prev)}
                        className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-[11px] cursor-pointer"
                      >
                        {showFailedCsvModal ? 'Sembunyikan' : 'Lihat'} yang gagal ({csvImportResult.failCount})
                      </button>
                    )}
                  </div>

                  {showSkippedCsvModal && csvImportResult.skippedRows.length > 0 && (
                    <div className="bg-white rounded-xl border border-amber-200 max-h-48 overflow-y-auto divide-y divide-gray-100">
                      {csvImportResult.skippedRows.map((s, idx) => (
                        <div key={`${s.rowNumber}-${idx}`} className="p-2.5 text-[11px] space-y-0.5">
                          <div className="font-bold text-[#141418]">
                            Baris {s.rowNumber}: {s.nama} ({s.kelas}) &bull; NISN: {s.nisn}
                          </div>
                          <div className="text-amber-700 font-semibold">{s.reason}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {showFailedCsvModal && csvImportResult.failedRows.length > 0 && (
                    <div className="bg-white rounded-xl border border-red-200 max-h-48 overflow-y-auto divide-y divide-gray-100">
                      {csvImportResult.failedRows.map((f, idx) => (
                        <div key={`${f.rowNumber}-${idx}`} className="p-2.5 text-[11px] space-y-0.5">
                          <div className="font-bold text-[#141418]">
                            Baris {f.rowNumber}: {f.nama} ({f.kelas}) &bull; NISN: {f.nisn}
                          </div>
                          <div className="text-red-600 font-semibold">{f.error}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer menempel selalu terlihat di bawah panel */}
            <div className="shrink-0 p-3.5 sm:p-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t-2 border-[#141418]/15 bg-[#FFFDF6] flex items-center justify-end gap-2.5">
              {csvImportResult ? (
                <>
                  <button
                    type="button"
                    onClick={resetCsvImportState}
                    className="px-4 py-2.5 rounded-xl border-2 border-[#141418]/25 bg-white hover:bg-[#EFECE3] text-[#141418] font-bold text-xs cursor-pointer"
                  >
                    Import File Lain
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowImportCsvModal(false)}
                    className="px-5 py-2.5 rounded-xl bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] font-extrabold text-xs cursor-pointer shadow-[2px_2px_0px_#141418]"
                  >
                    Selesai
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isImportingCsv}
                    onClick={() => setShowImportCsvModal(false)}
                    className="px-4 py-2.5 rounded-xl border-2 border-[#141418]/25 bg-white hover:bg-[#EFECE3] text-[#141418] font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={
                      isImportingCsv ||
                      !csvParsed ||
                      !csvParsed.ok ||
                      csvPreviewStats.newValidCount === 0
                    }
                    onClick={handleStartCsvImport}
                    className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FFC224] hover:bg-[#f5b718] disabled:bg-gray-200 disabled:text-gray-400 disabled:border-gray-300 disabled:shadow-none disabled:cursor-not-allowed text-[#141418] border-2 border-[#141418] font-extrabold text-xs cursor-pointer shadow-[2px_2px_0px_#141418] transition-colors"
                  >
                    {isImportingCsv ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Mengimpor...</span>
                      </>
                    ) : (
                      <span>
                        {csvParsed && csvParsed.ok
                          ? `Import ${csvPreviewStats.newValidCount} Siswa`
                          : 'Import Siswa'}
                      </span>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah Kelas Cepat untuk Admin Sekolah */}
      {showQuickAddClassModal && (
        <div
          className="fixed inset-0 z-50 bg-[#0b1c30]/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !isSavingQuickClass && setShowQuickAddClassModal(false)}
        >
          <form
            onSubmit={handleQuickAddClassSubmit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-md p-5 border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418] space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[#141418]">Tambah Kelas Sekolah</h3>
                <p className="text-xs text-[#52525B] mt-0.5">
                  Format kelas konsisten: 7A, 8B, 9C. Bisa sekaligus rentang seperti 7A-7D.
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingQuickClass}
                onClick={() => setShowQuickAddClassModal(false)}
                className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-extrabold text-[#141418] block">
                Nama atau Rentang Kelas
              </label>
              <input
                type="text"
                required
                autoFocus
                value={quickClassInput}
                onChange={(e) => setQuickClassInput(e.target.value)}
                placeholder="Contoh: 7A atau 7A-7D, 8A-8D"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF9F5] border-2 border-[#141418]/25 text-sm font-bold text-[#141418] focus:outline-none focus:border-[#141418]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#141418]/15">
              {onOpenPengaturanKelas && (
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickAddClassModal(false);
                    onOpenPengaturanKelas();
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#141418] hover:underline cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Pengaturan Kelas</span>
                </button>
              )}
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  disabled={isSavingQuickClass}
                  onClick={() => setShowQuickAddClassModal(false)}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-[#EFECE3] border-2 border-[#141418]/25 text-xs font-bold text-[#141418] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingQuickClass}
                  className="px-4 py-2 rounded-xl bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border-2 border-[#141418] text-xs font-extrabold cursor-pointer shadow-[2px_2px_0px_#141418] disabled:opacity-50"
                >
                  {isSavingQuickClass ? 'Menyimpan...' : 'Simpan Kelas'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}
