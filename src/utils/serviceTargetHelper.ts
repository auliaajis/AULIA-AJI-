import { CounselingService } from '../types';

export type ServiceTargetScope = 'siswa' | 'kelas' | 'tanpa_siswa';

export const DUKUNGAN_SISTEM_SERVICE_TYPES = new Set<string>([
  'Kolaborasi Guru & Wali Kelas',
  'Kemitraan (Puskesmas/Psikolog/Mitra)',
  'Manajemen & Administrasi BK',
  'Pengembangan Keprofesian (MGBK/PKB)',
  'Evaluasi & Supervisi Program',
  'Dukungan Sistem',
]);

export function getTargetScopeForServiceType(
  serviceType: string,
  defaultMode?: 'Individu' | 'Kelompok' | 'Klasikal',
  bkComponent?: string
): ServiceTargetScope {
  if (
    DUKUNGAN_SISTEM_SERVICE_TYPES.has(serviceType) ||
    bkComponent === 'Layanan Dukungan Sistem'
  ) {
    return 'tanpa_siswa';
  }
  if (defaultMode === 'Klasikal') {
    return 'kelas';
  }
  return 'siswa';
}

export function isTanpaSiswaService(
  srv?: Partial<CounselingService> | null
): boolean {
  if (!srv) return false;
  if (srv.targetType === 'Dukungan Sistem') return true;
  if (srv.specificDetails?.targetScope === 'tanpa_siswa') return true;
  if (srv.bkComponent === 'Layanan Dukungan Sistem') return true;
  if (srv.serviceType && DUKUNGAN_SISTEM_SERVICE_TYPES.has(srv.serviceType)) return true;
  return false;
}

export function getServiceTargetScope(
  srv?: Partial<CounselingService> | null
): ServiceTargetScope {
  if (!srv) return 'siswa';
  if (isTanpaSiswaService(srv)) return 'tanpa_siswa';
  const stored = srv.specificDetails?.targetScope;
  if (stored === 'kelas' || stored === 'tanpa_siswa' || stored === 'siswa') {
    return stored;
  }
  const typeLower = String(srv.serviceType || '').toLowerCase();
  if (
    srv.targetType === 'Klasikal' ||
    typeLower.includes('klasikal') ||
    Boolean(srv.specificDetails?.klasikal?.kelas) ||
    Boolean(srv.specificDetails?.blokC?.klasikal?.kelas)
  ) {
    return 'kelas';
  }
  return 'siswa';
}

export function getServicePihakTerkait(
  srv?: Partial<CounselingService> | null
): string {
  if (!srv?.specificDetails) return '';
  const raw =
    srv.specificDetails.pihakTerkait ||
    srv.specificDetails.mitraTerlibat ||
    srv.specificDetails.pihakKonsulti ||
    '';
  return String(raw).trim();
}

/**
 * Label sasaran seragam untuk tabel riwayat, rekap, detail, dan ekspor laporan.
 * Untuk layanan Tanpa Siswa (Dukungan Sistem), tampilkan nama Pihak Terkait atau tanda "-",
 * bukan nama siswa karangan atau teks "Umum".
 */
export function getServiceSasaranDisplay(
  srv: Partial<CounselingService>,
  options?: { includeClassCount?: boolean; compactPreview?: boolean }
): string {
  const anySrv = srv as Record<string, any>;
  const studentsList = srv.students || [];

  if (isTanpaSiswaService(srv)) {
    const pihak = getServicePihakTerkait(srv);
    if (pihak) return pihak;
    if (studentsList.length > 0) {
      if (options?.compactPreview && studentsList.length > 2) {
        const preview = studentsList
          .slice(0, 2)
          .map((s) => `${s.name}${s.class ? ` (${s.class})` : ''}`)
          .join(', ');
        return `${preview} +${studentsList.length - 2} lainnya`;
      }
      return studentsList
        .map((s) => `${s.name}${s.class ? ` (${s.class})` : ''}`)
        .join(', ');
    }
    return '-';
  }

  const klasikalClass =
    srv.specificDetails?.klasikal?.kelas ||
    srv.specificDetails?.blokC?.klasikal?.kelas;
  if (klasikalClass) {
    return options?.includeClassCount !== false && studentsList.length > 0
      ? `Kelas ${klasikalClass} (${studentsList.length} siswa)`
      : `Kelas ${klasikalClass}`;
  }

  if (studentsList.length === 0) {
    const topName = String(
      anySrv.studentName || anySrv.namaSiswa || anySrv.nama || ''
    ).trim();
    const topClass = String(
      anySrv.studentClass ||
        anySrv.kelas ||
        anySrv.className ||
        anySrv.class ||
        anySrv.rombel ||
        ''
    ).trim();
    if (topName) {
      return `${topName}${topClass ? ` (Kelas ${topClass})` : ''}`;
    }
    if (topClass) {
      return `Kelas ${topClass}`;
    }
    return '-';
  }

  if (studentsList.length === 1) {
    const st = studentsList[0];
    return `${st.name}${st.class ? ` (${st.class})` : ''}`;
  }

  const uniqueClasses = Array.from(
    new Set(studentsList.map((s) => s.class).filter(Boolean))
  );
  if (options?.includeClassCount !== false && studentsList.length > 3 && uniqueClasses.length === 1) {
    return `Kelas ${uniqueClasses[0]} (${studentsList.length} siswa)`;
  }

  if (options?.compactPreview && studentsList.length > 2) {
    const previewNames = studentsList
      .slice(0, 2)
      .map((s) => `${s.name}${s.class ? ` (${s.class})` : ''}`)
      .join(', ');
    return `${previewNames} +${studentsList.length - 2} lainnya`;
  }

  return studentsList
    .map((s) => `${s.name}${s.class ? ` (${s.class})` : ''}`)
    .join(', ');
}
