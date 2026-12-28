import { jsPDF } from 'jspdf';
import {
  CounselingService,
  Counselor,
  Student,
  ViolationRecord,
} from '../types';
import {
  drawKabSemarangLogo,
  drawSchoolLogo,
  finalizeAndSavePdf,
  formatIndonesianDate,
} from './pdfGenerator';
import {
  DokumenSchoolSettings,
  getPdfFormatDimensions,
} from './dokumenSettings';
import { getKopSuratSchoolName, getSchoolConfig } from './schoolConfig';
import { getRujukanCategoryLabel, getRujukanItemStatus } from './rujukanHelper';

export interface UnifiedTableColumn {
  header: string;
  widthPct: number;
  align?: 'left' | 'center' | 'right';
}

export interface UnifiedPdfSpec {
  title: string;
  subtitle?: string;
  periodLabel?: string;
  filterInfo?: string;
  summaryStats?: { label: string; value: string }[];
  columns: UnifiedTableColumn[];
  rows: string[][];
  footerNotes?: string[];
  fileName: string;
  category?: 'rekap' | 'layanan' | 'pelanggaran' | 'panggilan' | 'jurnal' | 'homevisit' | 'umum';
  studentName?: string;
  nisn?: string;
}

function getMarginMm(margin: DokumenSchoolSettings['margin']): number {
  if (margin === 'compact') return 10;
  if (margin === 'spacious') return 20;
  return 14;
}

function drawUnifiedLetterhead(
  doc: jsPDF,
  settings: DokumenSchoolSettings,
  schoolId: string | undefined,
  pageWidth: number,
  margin: number
): number {
  if (!settings.showLetterhead) return margin + 4;

  const sc = getSchoolConfig(schoolId);
  const schoolName = getKopSuratSchoolName(sc).toUpperCase();
  const topY = Math.max(8, margin - 4);
  const logoCenterY = topY + 11;

  if (settings.showLogo) {
    try {
      drawKabSemarangLogo(doc, margin + 10, logoCenterY, 9.5);
    } catch {}
    try {
      drawSchoolLogo(doc, pageWidth - margin - 10, logoCenterY, 9.5);
    } catch {}
  }

  const centerX = pageWidth / 2;
  doc.setTextColor(20, 20, 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('PEMERINTAH KABUPATEN SEMARANG', centerX, topY + 4, { align: 'center' });
  doc.setFontSize(10.5);
  doc.text('DINAS PENDIDIKAN, KEBUDAYAAN, KEPEMUDAAN DAN OLAHRAGA', centerX, topY + 8.8, { align: 'center' });
  doc.setFontSize(13.5);
  doc.text(schoolName, centerX, topY + 14.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  const addrParts = [sc.schoolAddress || '', sc.npsn ? `NPSN: ${sc.npsn}` : '']
    .filter(Boolean)
    .join(' • ');
  doc.text(addrParts || 'Layanan Bimbingan dan Konseling', centerX, topY + 19, { align: 'center' });

  const lineY = topY + 22.5;
  doc.setDrawColor(20, 20, 24);
  doc.setLineWidth(0.75);
  doc.line(margin, lineY, pageWidth - margin, lineY);
  if (settings.showDoubleLine) {
    doc.setLineWidth(0.25);
    doc.line(margin, lineY + 1.1, pageWidth - margin, lineY + 1.1);
  }
  return lineY + 6;
}

function drawSignaturesBlock(
  doc: jsPDF,
  settings: DokumenSchoolSettings,
  pageWidth: number,
  pageHeight: number,
  margin: number,
  startY: number
): void {
  if (!settings.showSignatures) return;
  let y = startY;
  if (y > pageHeight - 48) {
    doc.addPage();
    y = margin + 8;
  }

  const leftX = margin + 8;
  const rightX = pageWidth - margin - 68;

  doc.setTextColor(20, 20, 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.text(`${settings.titimangsaCity}, ${settings.titimangsaDate}`, rightX, y);
  y += 5;

  const headLines = (settings.headmasterTitle || 'Mengetahui,\nKepala Sekolah').split('\n');
  headLines.forEach((ln, idx) => {
    doc.text(ln.trim(), leftX, y + idx * 4.2);
  });

  const counLines = (settings.counselorTitle || 'Guru Pembimbing BK').split('\n');
  counLines.forEach((ln, idx) => {
    doc.text(ln.trim(), rightX, y + idx * 4.2);
  });

  y += Math.max(headLines.length, counLines.length) * 4.2 + 16;

  doc.setFont('helvetica', 'bold');
  doc.text(settings.headmasterName || '-', leftX, y);
  doc.text(settings.counselorName || '-', rightX, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const headNip = settings.headmasterNip && settings.headmasterNip !== '-' ? settings.headmasterNip : 'NIP. -';
  const counNip = settings.counselorNip && settings.counselorNip !== '-' ? settings.counselorNip : 'NIP. -';
  doc.text(headNip.startsWith('NIP') ? headNip : `NIP. ${headNip}`, leftX, y + 4.2);
  doc.text(counNip.startsWith('NIP') ? counNip : `NIP. ${counNip}`, rightX, y + 4.2);
}

/**
 * Generates an official Standar Dinas PDF using the shared per-school settings.
 */
export function buildUnifiedStandarDinasPdf(
  spec: UnifiedPdfSpec,
  settings: DokumenSchoolSettings,
  schoolId?: string
): jsPDF {
  const dims = getPdfFormatDimensions(settings.paperSize, settings.orientation);
  const doc = new jsPDF({
    orientation: settings.orientation,
    unit: 'mm',
    format: dims.format,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = getMarginMm(settings.margin);
  const contentWidth = pageWidth - margin * 2;

  let y = drawUnifiedLetterhead(doc, settings, schoolId, pageWidth, margin);

  // Title Block
  doc.setTextColor(20, 20, 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(spec.title.toUpperCase(), pageWidth / 2, y, { align: 'center' });
  y += 5;

  if (spec.subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.text(spec.subtitle, pageWidth / 2, y, { align: 'center' });
    y += 4.5;
  }

  if (settings.showDocumentNumber && settings.customDocNumber) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.text(`Nomor: ${settings.customDocNumber}`, pageWidth / 2, y, { align: 'center' });
    y += 4.5;
  }

  if (spec.periodLabel || spec.filterInfo) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(82, 82, 91);
    const meta = [spec.periodLabel, spec.filterInfo].filter(Boolean).join('  •  ');
    doc.text(meta, pageWidth / 2, y, { align: 'center' });
    y += 5;
  }

  y += 1.5;

  // Executive Summary Boxes
  if (settings.showExecutiveSummary && spec.summaryStats && spec.summaryStats.length > 0) {
    const count = spec.summaryStats.length;
    const gap = 3;
    const boxW = (contentWidth - gap * (count - 1)) / count;
    const boxH = 12.5;
    spec.summaryStats.forEach((stat, idx) => {
      const bx = margin + idx * (boxW + gap);
      doc.setFillColor(250, 249, 245);
      doc.setDrawColor(20, 20, 24);
      doc.setLineWidth(0.35);
      doc.rect(bx, y, boxW, boxH, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(82, 82, 91);
      doc.text(stat.label.toUpperCase(), bx + boxW / 2, y + 4.2, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(20, 20, 24);
      doc.text(stat.value, bx + boxW / 2, y + 9.8, { align: 'center' });
    });
    y += boxH + 5;
  }

  // Table Setup
  const colWidths = spec.columns.map((c) => (contentWidth * c.widthPct) / 100);
  const drawTableHeader = (headerY: number): number => {
    doc.setFillColor(20, 20, 24);
    doc.rect(margin, headerY, contentWidth, 7.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    let cx = margin;
    spec.columns.forEach((col, i) => {
      const align = col.align || 'left';
      const tx = align === 'center' ? cx + colWidths[i] / 2 : align === 'right' ? cx + colWidths[i] - 1.5 : cx + 1.5;
      doc.text(col.header, tx, headerY + 5, { align });
      cx += colWidths[i];
    });
    return headerY + 7.5;
  };

  y = drawTableHeader(y);

  const lineHeight = 3.7;
  const rows = spec.rows.length > 0 ? spec.rows : [spec.columns.map((_, i) => (i === 1 ? 'Tidak ada data pada filter yang dipilih.' : '-'))];

  rows.forEach((row, rIdx) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    const wrappedCells = spec.columns.map((col, i) => {
      const text = String(row[i] ?? '-');
      return doc.splitTextToSize(text, Math.max(8, colWidths[i] - 3));
    });
    const maxLines = Math.max(1, ...wrappedCells.map((arr) => arr.length));
    const rowH = Math.max(6.2, maxLines * lineHeight + 2.8);

    if (y + rowH > pageHeight - (margin + 12)) {
      doc.addPage();
      y = margin + 4;
      y = drawTableHeader(y);
    }

    if (rIdx % 2 === 1) {
      doc.setFillColor(244, 242, 236);
      doc.rect(margin, y, contentWidth, rowH, 'F');
    }
    doc.setDrawColor(190, 190, 190);
    doc.setLineWidth(0.2);
    doc.rect(margin, y, contentWidth, rowH, 'S');

    let cx = margin;
    doc.setTextColor(20, 20, 24);
    spec.columns.forEach((col, i) => {
      const align = col.align || 'left';
      const tx = align === 'center' ? cx + colWidths[i] / 2 : align === 'right' ? cx + colWidths[i] - 1.5 : cx + 1.5;
      wrappedCells[i].forEach((ln: string, li: number) => {
        doc.text(ln, tx, y + 4 + li * lineHeight, { align });
      });
      cx += colWidths[i];
    });
    y += rowH;
  });

  // Footer Notes
  if (settings.showAnalysisEvaluation && spec.footerNotes && spec.footerNotes.length > 0) {
    y += 5;
    if (y > pageHeight - 40) {
      doc.addPage();
      y = margin + 6;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(20, 20, 24);
    doc.text('Catatan:', margin, y);
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    spec.footerNotes.forEach((note) => {
      const lines = doc.splitTextToSize(note, contentWidth);
      lines.forEach((ln: string) => {
        doc.text(ln, margin, y);
        y += 3.6;
      });
    });
  }

  // Signatures
  drawSignaturesBlock(doc, settings, pageWidth, pageHeight, margin, y + 9);

  // Page Numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(120, 120, 128);
    doc.text(
      `ELING BK • Standar Dinas Pendidikan • Hal. ${p}/${totalPages}`,
      pageWidth / 2,
      pageHeight - 5,
      { align: 'center' }
    );
  }

  return doc;
}

export function saveUnifiedPdf(
  spec: UnifiedPdfSpec,
  settings: DokumenSchoolSettings,
  schoolId?: string,
  download = true
): jsPDF {
  const doc = buildUnifiedStandarDinasPdf(spec, settings, schoolId);
  if (download) {
    finalizeAndSavePdf(doc, spec.fileName, {
      category: spec.category || 'rekap',
      studentName: spec.studentName,
      nisn: spec.nisn,
      successToastMessage: `PDF berhasil diunduh: ${spec.fileName}`,
    });
  }
  return doc;
}

export function buildAbsensiPerSiswaSpec(
  student: Student,
  attendanceHistory: any[],
  startDate: string,
  endDate: string
): UnifiedPdfSpec {
  const rows: string[][] = [];
  let h = 0;
  let i = 0;
  let s = 0;
  let a = 0;

  const sorted = [...(attendanceHistory || [])]
    .filter((rec) => {
      const d = String(rec?.date || '').slice(0, 10);
      if (startDate && d && d < startDate) return false;
      if (endDate && d && d > endDate) return false;
      return true;
    })
    .sort((x, y) => String(x?.date || '').localeCompare(String(y?.date || '')));

  sorted.forEach((rec) => {
    const list = Array.isArray(rec?.records) ? rec.records : [];
    const found = list.find(
      (r: any) =>
        (r?.studentId && r.studentId === student.id) ||
        String(r?.studentName || r?.name || '').trim().toLowerCase() === student.name.trim().toLowerCase()
    );
    if (!found) return;
    const rawStatus = String(found.status || 'H').toUpperCase();
    let label = 'Hadir';
    if (rawStatus === 'I' || rawStatus === 'IZIN') {
      label = 'Izin';
      i += 1;
    } else if (rawStatus === 'S' || rawStatus === 'SAKIT') {
      label = 'Sakit';
      s += 1;
    } else if (rawStatus === 'A' || rawStatus === 'ALPA' || rawStatus === 'ALPHA') {
      label = 'Alpa';
      a += 1;
    } else {
      h += 1;
    }
    rows.push([
      String(rows.length + 1),
      formatIndonesianDate(String(rec.date || '')),
      String(rec.class || student.class || '-'),
      label,
      String(found.notes || found.keterangan || '-'),
    ]);
  });

  return {
    title: 'Rekapitulasi Absensi per Siswa',
    subtitle: `${student.name} • Kelas ${student.class || '-'}${student.nisn ? ` • NISN ${student.nisn}` : ''}`,
    periodLabel: `Periode: ${formatIndonesianDate(startDate)} s.d. ${formatIndonesianDate(endDate)}`,
    summaryStats: [
      { label: 'Hadir (H)', value: String(h) },
      { label: 'Izin (I)', value: String(i) },
      { label: 'Sakit (S)', value: String(s) },
      { label: 'Alpa (A)', value: String(a) },
      { label: 'Total Hari', value: String(h + i + s + a) },
    ],
    columns: [
      { header: 'No', widthPct: 7, align: 'center' },
      { header: 'Tanggal', widthPct: 24 },
      { header: 'Kelas', widthPct: 12, align: 'center' },
      { header: 'Status', widthPct: 16, align: 'center' },
      { header: 'Keterangan', widthPct: 41 },
    ],
    rows,
    fileName: `Rekap_Absensi_${student.name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`,
    category: 'rekap',
    studentName: student.name,
    nisn: student.nisn,
  };
}

export function buildRekapTindakLanjutSpec(
  violations: ViolationRecord[],
  startDate: string,
  endDate: string,
  classFilter: string
): UnifiedPdfSpec {
  const filtered = (violations || []).filter((v) => {
    if (!v || v.isDeleted) return false;
    const d = String(v.date || '').slice(0, 10);
    if (startDate && d && d < startDate) return false;
    if (endDate && d && d > endDate) return false;
    if (classFilter && classFilter !== 'semua') {
      if (String(v.studentClass || '').trim().toUpperCase() !== classFilter.trim().toUpperCase()) return false;
    }
    return true;
  });

  let baru = 0;
  let proses = 0;
  let selesai = 0;

  const rows = filtered.map((v, idx) => {
    const st = getRujukanItemStatus(v);
    if (st === 'Baru') baru += 1;
    else if (st === 'Sudah Ditindaklanjuti') proses += 1;
    else selesai += 1;
    return [
      String(idx + 1),
      formatIndonesianDate(String(v.date || '')),
      `${v.studentName || '-'} (${v.studentClass || '-'})`,
      getRujukanCategoryLabel(v),
      st,
      String(v.handlingProgress || v.notes || v.handledBy || '-'),
    ];
  });

  return {
    title: 'Rekapitulasi Tindak Lanjut Siswa',
    subtitle: 'Daftar Kasus, Status Penanganan, dan Progres Pembinaan BK',
    periodLabel: `Periode: ${formatIndonesianDate(startDate)} s.d. ${formatIndonesianDate(endDate)}`,
    filterInfo: classFilter && classFilter !== 'semua' ? `Kelas ${classFilter}` : 'Semua Kelas',
    summaryStats: [
      { label: 'Total Catatan', value: String(filtered.length) },
      { label: 'Baru', value: String(baru) },
      { label: 'Proses', value: String(proses) },
      { label: 'Selesai', value: String(selesai) },
    ],
    columns: [
      { header: 'No', widthPct: 6, align: 'center' },
      { header: 'Tanggal', widthPct: 16 },
      { header: 'Siswa / Kelas', widthPct: 22 },
      { header: 'Kategori', widthPct: 17 },
      { header: 'Status', widthPct: 13, align: 'center' },
      { header: 'Tindak Lanjut / Catatan', widthPct: 26 },
    ],
    rows,
    fileName: `Rekap_Tindak_Lanjut_BK_${startDate}_${endDate}.pdf`,
    category: 'pelanggaran',
  };
}

export function buildLayananByTypeSpec(
  label: string,
  services: CounselingService[],
  startDate: string,
  endDate: string,
  classFilter: string,
  studentName?: string
): UnifiedPdfSpec {
  const rows = services.map((srv, idx) => {
    const sasaran =
      (srv.students || []).length > 0
        ? srv.students.map((st) => `${st.name} (${st.class})`).join(', ')
        : String((srv as any).targetClass || (srv.specificDetails as any)?.targetClass || 'Klasikal / Umum');
    return [
      String(idx + 1),
      formatIndonesianDate(String(srv.date || '')),
      sasaran,
      String((srv as any).topic || srv.problem || srv.serviceType || '-'),
      String(srv.bidangBimbingan || srv.specificDetails?.bidangBimbingan || '-'),
      String(srv.followUp || srv.status || '-'),
    ];
  });

  return {
    title: `Rekap ${label}`,
    subtitle: studentName ? `Khusus Peserta Didik: ${studentName}` : `Laporan Resmi Pelaksanaan ${label}`,
    periodLabel: `Periode: ${formatIndonesianDate(startDate)} s.d. ${formatIndonesianDate(endDate)}`,
    filterInfo: classFilter && classFilter !== 'semua' ? `Kelas ${classFilter}` : 'Semua Kelas',
    summaryStats: [
      { label: 'Total Sesi', value: String(services.length) },
      { label: 'Selesai', value: String(services.filter((s) => s.status === 'Selesai').length) },
      { label: 'Terjadwal', value: String(services.filter((s) => s.status !== 'Selesai').length) },
    ],
    columns: [
      { header: 'No', widthPct: 6, align: 'center' },
      { header: 'Tanggal', widthPct: 16 },
      { header: 'Sasaran / Siswa', widthPct: 22 },
      { header: 'Topik / Masalah', widthPct: 25 },
      { header: 'Bidang', widthPct: 11, align: 'center' },
      { header: 'Tindak Lanjut / Status', widthPct: 20 },
    ],
    rows,
    fileName: `Rekap_${label.replace(/[^a-zA-Z0-9]/g, '_')}_${startDate}_${endDate}.pdf`,
    category: 'layanan',
    studentName,
  };
}

export function buildEvaluasiLayananSpec(
  evaluations: any[],
  services: CounselingService[],
  startDate: string,
  endDate: string,
  classFilter: string
): UnifiedPdfSpec {
  const srvMap = new Map<string, CounselingService>();
  services.forEach((s) => {
    if (s?.id) srvMap.set(String(s.id), s);
  });

  const rows = evaluations.map((ev, idx) => {
    const srv = ev.serviceId ? srvMap.get(String(ev.serviceId)) : undefined;
    const tanggal = ev.tanggalEvaluasi || ev.date || srv?.date || '';
    const sasaran =
      srv && (srv.students || []).length > 0
        ? srv.students.map((st) => `${st.name} (${st.class})`).join(', ')
        : ev.sasaran || '-';
    const hasil = ev.statusKetercapaian || ev.kategoriHasil || '-';
    const catatan = ev.catatanEvaluasi || ev.rekomendasi || ev.saranTindakLanjut || ev.kesimpulan || '-';
    return [
      String(idx + 1),
      tanggal ? formatIndonesianDate(String(tanggal).slice(0, 10)) : '-',
      String(ev.judulLayanan || ev.serviceType || srv?.serviceType || 'Evaluasi Layanan'),
      String(sasaran),
      String(hasil),
      String(catatan),
    ];
  });

  const tercapai = evaluations.filter((e) => String(e.statusKetercapaian || '').toLowerCase().includes('tercapai')).length;
  const sebagian = evaluations.filter((e) => String(e.statusKetercapaian || '').toLowerCase().includes('sebagian')).length;
  const belum = Math.max(0, evaluations.length - tercapai - sebagian);

  return {
    title: 'Rekapitulasi Hasil Evaluasi Layanan BK',
    subtitle: 'Rekam Hasil Evaluasi Layanan yang Telah Diisi Guru BK',
    periodLabel: `Periode: ${formatIndonesianDate(startDate)} s.d. ${formatIndonesianDate(endDate)}`,
    filterInfo: classFilter && classFilter !== 'semua' ? `Kelas ${classFilter}` : 'Semua Kelas',
    summaryStats: [
      { label: 'Total Evaluasi', value: String(evaluations.length) },
      { label: 'Tercapai', value: String(tercapai) },
      { label: 'Sebagian', value: String(sebagian) },
      { label: 'Perlu Lanjut', value: String(belum) },
    ],
    columns: [
      { header: 'No', widthPct: 6, align: 'center' },
      { header: 'Tanggal', widthPct: 14 },
      { header: 'Layanan', widthPct: 20 },
      { header: 'Sasaran', widthPct: 20 },
      { header: 'Hasil', widthPct: 13, align: 'center' },
      { header: 'Catatan / Tindak Lanjut', widthPct: 27 },
    ],
    rows,
    fileName: `Evaluasi_Layanan_BK_${startDate}_${endDate}.pdf`,
    category: 'rekap',
  };
}
