import { Student, ViolationRecord, CounselingService, ActivityLog, HomeVisitRecord, Counselor, ClassAttendanceRecord } from '../types';
import { CANONICAL_ATTENDANCE_HISTORY } from './canonicalAttendance';
import { CANONICAL_AULIA_VIOLATIONS, CANONICAL_AULIA_SERVICES, CANONICAL_AULIA_HOME_VISITS } from './canonicalAuliaData';
export const counselors: Counselor[] = [];

export const initialStudents: Student[] = [];

export const initialViolations: ViolationRecord[] = (CANONICAL_AULIA_VIOLATIONS as ViolationRecord[]) || [];

export const initialHomeVisits: HomeVisitRecord[] = (CANONICAL_AULIA_HOME_VISITS as HomeVisitRecord[]) || [];

export const initialServices: CounselingService[] = (CANONICAL_AULIA_SERVICES as CounselingService[]) || [];

export const initialLogs: ActivityLog[] = [
  {
    id: 'l1',
    timeLabel: 'HARI INI, 09:45',
    type: 'counseling',
    title: 'Konseling Individu',
    description: 'Sesi selesai dengan Rangga Wijaya (9B). Masalah: Penurunan motivasi belajar.',
    studentName: 'Rangga Wijaya',
    studentClass: 'Kelas 9B',
    timestamp: new Date(),
    schoolId: 'sch_20320123'
  },
  {
    id: 'l2',
    timeLabel: 'HARI INI, 08:30',
    type: 'violation',
    title: 'Pelanggaran Berat',
    description: 'Bagas Saputra (8A) dilaporkan membolos saat jam pelajaran ke-3.',
    studentName: 'Bagas Saputra',
    studentClass: 'Kelas 8A',
    timestamp: new Date(),
    schoolId: 'sch_20320123'
  },
  {
    id: 'l3',
    timeLabel: 'KEMARIN, 14:15',
    type: 'homevisit',
    title: 'Kunjungan Rumah (Home Visit)',
    description: 'Selesai mengunjungi rumah Lina Marlina (7A). Observasi lingkungan keluarga.',
    studentName: 'Lina Marlina',
    studentClass: 'Kelas 7A',
    timestamp: new Date(Date.now() - 24 * 60 * 60 * 1000),
    schoolId: 'sch_20320123'
  }
];

export const initialAttendanceHistory: ClassAttendanceRecord[] = CANONICAL_ATTENDANCE_HISTORY;

