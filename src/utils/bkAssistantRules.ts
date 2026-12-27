import type { Student } from '../types';

export interface BkReminderItem {
  id: string;
  field: string;
  severity: 'high' | 'medium';
  issue: string;
  why: string;
  actionLabel?: string;
  fixType?: 'mask_privacy' | 'change_bidang' | 'focus_field';
  fixValue?: string;
}

export interface MaskPrivacyResult {
  maskedText: string;
  replacedCount: number;
  replacements: Array<{ original: string; alias: string }>;
}

const LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Mengganti nama siswa asli yang cocok dengan data Siswa menjadi Siswa A/B/...
 * dan menyamarkan NISN 10 digit sebelum teks dikirim keluar atau disimpan ke narasi umum.
 */
export function maskStudentNamesAndNisn(
  rawText: string,
  students: Student[] = []
): MaskPrivacyResult {
  let masked = String(rawText || '');
  const replacements: Array<{ original: string; alias: string }> = [];
  let aliasIdx = 0;

  // Mask 10-digit NISN sequences
  const nisnMatches = masked.match(/\b\d{10}\b/g);
  if (nisnMatches) {
    nisnMatches.forEach((m) => {
      if (!replacements.some((r) => r.original === m)) {
        replacements.push({ original: m, alias: '[NISN]' });
      }
    });
    masked = masked.replace(/\b\d{10}\b/g, '[NISN]');
  }

  // Sort student names longest-first to avoid partial overlapping replacements
  const candidateNames = Array.from(
    new Set(
      (students || [])
        .map((s) => String(s?.name || '').trim())
        .filter((name) => name.length >= 3)
    )
  ).sort((a, b) => b.length - a.length);

  for (const name of candidateNames) {
    if (aliasIdx >= LABELS.length) break;
    const regex = new RegExp(`\\b${escapeRegex(name)}\\b`, 'gi');
    if (regex.test(masked)) {
      const alias = `Siswa ${LABELS[aliasIdx++]}`;
      masked = masked.replace(regex, alias);
      replacements.push({ original: name, alias });
    }
  }

  return {
    maskedText: masked,
    replacedCount: replacements.length,
    replacements,
  };
}

const JUDGMENT_TERMS = [
  'malas',
  'nakal',
  'bandel',
  'pembangkang',
  'hiperaktif',
  'depresi',
  'trauma',
  'adhd',
  'autis',
  'bipolar',
  'bodoh',
  'psikopat',
  'bejat',
];

function detectBidangSuggestion(
  currentBidang: string,
  combinedText: string
): { suggested: 'Pribadi' | 'Sosial' | 'Belajar' | 'Karir'; reason: string } | null {
  const lower = combinedText.toLowerCase();
  const cur = currentBidang.trim().toLowerCase();

  const socialKeywords = ['bully', 'perundung', 'ejek', 'bertengkar', 'berkelahi', 'konflik teman', 'bermusuhan', 'dikucilkan', 'pertemanan', 'media sosial', 'mengejek'];
  const belajarKeywords = ['nilai turun', 'tidak kumpul tugas', 'tugas menumpuk', 'fokus belajar', 'bolos mapel', 'remedial', 'kesulitan belajar', 'pr tidak', 'ulangan', 'prestasi belajar'];
  const karirKeywords = ['cita-cita', 'jurusan', 'lanjut sma', 'lanjut smk', 'kuliah', 'karir', 'karier', 'pekerjaan', 'bakat minat', 'pilihan sekolah'];

  const hasSocial = socialKeywords.some((k) => lower.includes(k));
  const hasBelajar = belajarKeywords.some((k) => lower.includes(k));
  const hasKarir = karirKeywords.some((k) => lower.includes(k));

  if (hasSocial && cur !== 'sosial') {
    return {
      suggested: 'Sosial',
      reason: 'Narasi menyebut interaksi atau konflik antarteman yang lebih dekat ke bidang Sosial.',
    };
  }
  if (hasBelajar && !hasSocial && cur !== 'belajar') {
    return {
      suggested: 'Belajar',
      reason: 'Isi catatan menyoroti tugas, nilai, atau hambatan akademik yang termasuk bidang Belajar.',
    };
  }
  if (hasKarir && !hasSocial && !hasBelajar && cur !== 'karir') {
    return {
      suggested: 'Karir',
      reason: 'Topik membahas arah pendidikan atau pilihan masa depan yang sesuai bidang Karir.',
    };
  }
  return null;
}

export interface EvaluateBkRemindersInput {
  stage: 'step' | 'save';
  bidang?: string;
  komponen?: string;
  sasaranScope?: 'siswa' | 'kelas' | 'tanpa_siswa';
  status?: string;
  pelaksanaan?: string;
  hasil?: string;
  kesepakatan?: string;
  tindakLanjut?: string;
  kesimpulanEvaluasi?: string;
  pihakTerkait?: string;
  kelasLabel?: string;
  students?: Student[];
}

/**
 * Memeriksa isian guru secara deterministik saat pindah langkah atau menekan Simpan.
 * Mengembalikan maksimal 2 pengingat paling penting dengan format tetap dan bahasa sejawat.
 */
export function evaluateBkFormReminders(input: EvaluateBkRemindersInput): BkReminderItem[] {
  const reminders: BkReminderItem[] = [];
  const students = input.students || [];

  const textFields: Array<{ key: string; label: string; value: string }> = [
    { key: 'pelaksanaan', label: 'Pelaksanaan', value: String(input.pelaksanaan || '') },
    { key: 'hasil', label: 'Hasil', value: String(input.hasil || '') },
    { key: 'kesepakatan', label: 'Kesepakatan', value: String(input.kesepakatan || '') },
    { key: 'tindak_lanjut', label: 'Rencana Tindak Lanjut', value: String(input.tindakLanjut || '') },
    { key: 'kesimpulan_evaluasi', label: 'Kesimpulan Evaluasi', value: String(input.kesimpulanEvaluasi || '') },
  ];

  // 1. Cek privasi: nama siswa asli / NISN dalam narasi
  for (const tf of textFields) {
    if (!tf.value.trim()) continue;
    const masked = maskStudentNamesAndNisn(tf.value, students);
    if (masked.replacedCount > 0) {
      reminders.push({
        id: `privacy-${tf.key}`,
        field: tf.key,
        severity: 'high',
        issue: `Kolom ${tf.label} masih memuat nama siswa asli atau NISN.`,
        why: 'Penyamaran menjadi Siswa A menjaga kerahasiaan data peserta didik di laporan umum.',
        actionLabel: 'Ganti Jadi Siswa A',
        fixType: 'mask_privacy',
        fixValue: tf.key,
      });
      break;
    }
  }

  // 2. Cek pelabelan karakter / diagnosis tanpa dasar
  const combinedNarrative = textFields.map((t) => t.value).join(' ');
  const combinedLower = combinedNarrative.toLowerCase();
  const matchedJudgment = JUDGMENT_TERMS.find((term) =>
    new RegExp(`\\b${escapeRegex(term)}\\b`, 'i').test(combinedLower)
  );
  if (matchedJudgment) {
    reminders.push({
      id: `label-${matchedJudgment}`,
      field: 'pelaksanaan',
      severity: 'high',
      issue: `Draf memuat kata "${matchedJudgment}" yang bersifat label atau dugaan.`,
      why: 'Catatan BK sebaiknya mendeskripsikan perilaku yang tampak dan frekuensinya agar tetap objektif.',
    });
  }

  // 3. Cek kesesuaian bidang bimbingan
  if (input.bidang && combinedNarrative.trim().length > 10) {
    const mismatch = detectBidangSuggestion(input.bidang, combinedNarrative);
    if (mismatch) {
      reminders.push({
        id: `bidang-${mismatch.suggested}`,
        field: 'bidang',
        severity: 'medium',
        issue: `Bidang terpilih "${input.bidang}", sementara ${mismatch.reason.toLowerCase()}`,
        why: 'Bidang yang tepat memudahkan rekapitulasi program 4 bidang dan evaluasi semester.',
        actionLabel: `Ubah ke ${mismatch.suggested}`,
        fixType: 'change_bidang',
        fixValue: mismatch.suggested,
      });
    }
  }

  // 4. Cek Tindak Lanjut terlalu umum (hanya saat Simpan atau jika sudah diisi)
  const tl = String(input.tindakLanjut || '').trim().toLowerCase();
  const vagueTl = ['pantau terus', 'dipantau terus', 'awasi terus', 'awasi saja', 'nasihati siswa', 'dinasihati'];
  if (tl && vagueTl.some((v) => tl === v || tl.length < 18 && tl.includes(v))) {
    reminders.push({
      id: 'vague-tl',
      field: 'tindak_lanjut',
      severity: 'medium',
      issue: 'Rencana tindak lanjut masih terlalu umum untuk dievaluasi.',
      why: 'Menyebut langkah konkret dan pihak yang terlibat memudahkan pemantauan laijapen/laijapang.',
      actionLabel: 'Fokus Kolom',
      fixType: 'focus_field',
      fixValue: 'tindak_lanjut',
    });
  }

  // 5. Cek Layanan Klasikal tanpa kelas
  if (input.sasaranScope === 'kelas' && !String(input.kelasLabel || '').trim()) {
    reminders.push({
      id: 'missing-kelas',
      field: 'sasaran',
      severity: 'high',
      issue: 'Layanan klasikal belum mencantumkan kelas sasaran.',
      why: 'Daftar kelas dibutuhkan agar rekap kehadiran dan layanan klasikal akurat.',
    });
  }

  // 6. Cek status Selesai namun Hasil / Kesepakatan kosong (hanya saat Simpan)
  if (
    input.stage === 'save' &&
    input.status === 'Selesai' &&
    input.sasaranScope !== 'tanpa_siswa' &&
    !String(input.hasil || '').trim() &&
    !String(input.kesepakatan || '').trim()
  ) {
    reminders.push({
      id: 'empty-outcome',
      field: 'hasil',
      severity: 'medium',
      issue: 'Status layanan sudah Selesai, tetapi Hasil dan Kesepakatan masih kosong.',
      why: 'Catatan hasil singkat membantu penilaian ketercapaian (laiseg) saat evaluasi layanan.',
    });
  }

  // Sort high severity first and strictly cap at 2 reminders at once
  return reminders
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1))
    .slice(0, 2);
}
