import { Student, BKJournalEntry, BKServiceType } from '../types';

export type SiBecikTarget = 'jurnal' | 'layanan' | 'kasus';

export interface RelativeDateConversion {
  phrase: string;
  formattedDate: string;
  ymd: string;
}

export interface PrivacyReplacement {
  kind: 'student' | 'nisn' | 'parent' | 'address' | 'phone';
  replacement: string;
  count: number;
}

export interface PrivacySanitizeResult {
  sanitizedText: string;
  replacements: PrivacyReplacement[];
  studentAliasCount: number;
  summaryMessage: string | null;
}

export interface JurnalFormattedFields {
  kegiatan: string;
  pelaksanaan: string;
  hasil: string;
  rencanaTindakLanjut: string;
  detectedClass?: string;
}

export interface LayananFormattedFields {
  jenisLayanan: string;
  pelaksanaan: string;
  hasil: string;
  kesepakatan: string;
  rencanaTindakLanjut: string;
  tanggalTindakLanjut: string;
  tanggalTindakLanjutYmd?: string;
  detectedClass?: string;
}

export interface KasusFormattedFields {
  kejadian: string;
  keterangan: string;
  kesepakatan: string;
  rencanaTindakLanjut: string;
  tanggalTindakLanjut: string;
  tanggalTindakLanjutYmd?: string;
  detectedClass?: string;
}

export interface SiBecikFormResult {
  target: SiBecikTarget;
  jurnal?: JurnalFormattedFields;
  layanan?: LayananFormattedFields;
  kasus?: KasusFormattedFields;
  dateConversions: RelativeDateConversion[];
  referenceDateFormatted: string;
  source: 'ai' | 'local';
}

const DAY_NAMES_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const DAY_NAME_TO_INDEX: Record<string, number> = {
  minggu: 0,
  ahad: 0,
  senin: 1,
  selasa: 2,
  rabu: 3,
  kamis: 4,
  jumat: 5,
  "jum'at": 5,
  sabtu: 6,
};

export function toLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateLongId(date: Date): string {
  return `${DAY_NAMES_ID[date.getDay()]}, ${date.getDate()} ${MONTH_NAMES_ID[date.getMonth()]} ${date.getFullYear()}`;
}

function addDays(base: Date, days: number): Date {
  const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getNextWeekday(base: Date, targetDayIndex: number, includeNextWeekOffset: boolean): Date {
  const currentDay = base.getDay();
  let diff = targetDayIndex - currentDay;
  if (diff <= 0) {
    diff += 7;
  } else if (includeNextWeekOffset && diff <= 2 && targetDayIndex === 1) {
    // Tetap gunakan hari target terdekat berikutnya (mis. Sabtu -> Senin depan = +2 hari)
  }
  return addDays(base, diff);
}

/**
 * Mengubah ekspresi tanggal relatif (hari ini, besok, lusa, kemarin, Senin depan, minggu depan, N hari lagi)
 * menjadi tanggal nyata berdasarkan tanggal referensi (hari ini secara lokal).
 */
export function resolveRelativeDates(
  text: string,
  referenceDate: Date = new Date()
): { text: string; conversions: RelativeDateConversion[] } {
  const conversions: RelativeDateConversion[] = [];
  const seen = new Set<string>();

  const pushConversion = (phrase: string, dt: Date) => {
    const formattedDate = formatDateLongId(dt);
    const ymd = toLocalYmd(dt);
    const key = `${phrase.toLowerCase()}::${ymd}`;
    if (!seen.has(key)) {
      seen.add(key);
      conversions.push({ phrase, formattedDate, ymd });
    }
    return formattedDate;
  };

  let out = text;

  // Pattern 1: "Senin depan", "hari Selasa depan", "Jumat mendatang", "Rabu besok"
  out = out.replace(
    /\b(?:hari\s+)?(senin|selasa|rabu|kamis|jum['’]?at|sabtu|minggu|ahad)\s+(depan|mendatang|berikutnya|besok)\b/gi,
    (match, dayWord: string) => {
      const normalized = dayWord.toLowerCase().replace('’', "'");
      const targetIdx = DAY_NAME_TO_INDEX[normalized];
      if (targetIdx === undefined) return match;
      const dt = getNextWeekday(referenceDate, targetIdx, true);
      const formatted = pushConversion(match.trim(), dt);
      return `${formatted}`;
    }
  );

  // Pattern 2: "N hari lagi" / "N minggu lagi"
  out = out.replace(/\b(\d{1,2})\s+hari\s+(?:lagi|ke\s+depan)\b/gi, (match, numStr: string) => {
    const n = parseInt(numStr, 10);
    if (!Number.isFinite(n) || n <= 0 || n > 90) return match;
    const dt = addDays(referenceDate, n);
    return pushConversion(match.trim(), dt);
  });

  out = out.replace(/\b(\d{1,2})\s+(?:minggu|pekan)\s+(?:lagi|ke\s+depan)\b/gi, (match, numStr: string) => {
    const n = parseInt(numStr, 10);
    if (!Number.isFinite(n) || n <= 0 || n > 24) return match;
    const dt = addDays(referenceDate, n * 7);
    return pushConversion(match.trim(), dt);
  });

  // Pattern 3: "minggu depan" / "pekan depan"
  out = out.replace(/\b(?:minggu|pekan)\s+depan\b/gi, (match) => {
    const dt = addDays(referenceDate, 7);
    return pushConversion(match.trim(), dt);
  });

  // Pattern 4: "lusa", "besok", "hari ini", "kemarin"
  out = out.replace(/\blusa\b/gi, (match) => pushConversion(match, addDays(referenceDate, 2)));
  out = out.replace(/\bbesok(?:\s+pagi|\s+siang|\s+sore)?\b/gi, (match) => {
    const suffixMatch = match.match(/\b(pagi|siang|sore)\b/i);
    const formatted = pushConversion('besok', addDays(referenceDate, 1));
    return suffixMatch ? `${formatted} (${suffixMatch[1].toLowerCase()})` : formatted;
  });
  out = out.replace(/\bhari\s+ini\b/gi, (match) => pushConversion(match, referenceDate));
  out = out.replace(/\bkemarin\b/gi, (match) => pushConversion(match, addDays(referenceDate, -1)));

  return { text: out, conversions };
}

/**
 * Mengganti nama siswa asli yang cocok dengan data Siswa sekolah menjadi "Siswa A", "Siswa B", dst.
 * serta menyamarkan NISN, nama orang tua, alamat, dan nomor telepon sebelum teks diproses.
 */
export function sanitizePrivacyNotes(rawText: string, students: Student[] = []): PrivacySanitizeResult {
  let sanitized = rawText;
  const studentAliasMap = new Map<string, string>();
  const replacementsMap = new Map<string, number>();

  const bump = (kind: PrivacyReplacement['kind'], replacement: string) => {
    const key = `${kind}::${replacement}`;
    replacementsMap.set(key, (replacementsMap.get(key) || 0) + 1);
  };

  const getAlias = (studentId: string): string => {
    if (studentAliasMap.has(studentId)) return studentAliasMap.get(studentId)!;
    const idx = studentAliasMap.size;
    const letter = idx < 26 ? String.fromCharCode(65 + idx) : String(idx + 1);
    const alias = `Siswa ${letter}`;
    studentAliasMap.set(studentId, alias);
    return alias;
  };

  // Urutkan nama siswa terpanjang lebih dulu agar nama lengkap terganti sebelum potongan kata
  const validStudents = (students || [])
    .filter((s) => s && typeof s.name === 'string' && s.name.trim().length >= 3)
    .sort((a, b) => b.name.trim().length - a.name.trim().length);

  // Tahap 1: Cocokkan nama lengkap siswa (case-insensitive, word boundary)
  for (const st of validStudents) {
    const fullName = st.name.trim();
    if (fullName.split(/\s+/).length < 2 && fullName.length < 4) continue;
    const re = new RegExp(`\\b${escapeRegex(fullName)}\\b`, 'gi');
    if (re.test(sanitized)) {
      const alias = getAlias(st.id || fullName.toLowerCase());
      sanitized = sanitized.replace(re, () => {
        bump('student', alias);
        return alias;
      });
    }
  }

  // Tahap 2: Cocokkan nama depan/panggilan unik (>= 4 huruf) yang tidak bentrok dengan kata umum Indonesia
  const commonIndonesianWords = new Set([
    'siswa', 'murid', 'kelas', 'guru', 'wali', 'bapak', 'ibu', 'orang', 'anak',
    'sekolah', 'belajar', 'tugas', 'masuk', 'pulang', 'sudah', 'belum', 'tidak',
    'sering', 'kurang', 'mulai', 'besok', 'lusa', 'kemarin', 'senin', 'selasa',
    'rabu', 'kamis', 'jumat', 'sabtu', 'minggu', 'pagi', 'siang', 'sore', 'malam',
    'bulan', 'tahun', 'hari', 'tadi', 'sama', 'dengan', 'untuk', 'karena', 'supaya',
    'janji', 'sepakat', 'bimbingan', 'konseling', 'layanan', 'jurnal', 'kasus',
    'catatan', 'ruang', 'rumah', 'alamat', 'nomor', 'teman', 'waktu', 'alpa', 'izin',
    'sakit', 'hadir', 'nilai', 'ujian', 'rapat', 'surat', 'panggil', 'tindak', 'lanjut',
    'hasil', 'awal', 'akhir', 'bagus', 'baik', 'cinta', 'putri', 'putra', 'budi',
  ]);

  // Kumpulkan frekuensi nama depan agar hanya nama depan yang tidak ambigu yang diganti
  const firstTokenMap = new Map<string, Student[]>();
  for (const st of validStudents) {
    const first = st.name.trim().split(/\s+/)[0];
    if (!first || first.length < 4) continue;
    const low = first.toLowerCase();
    if (commonIndonesianWords.has(low)) continue;
    const arr = firstTokenMap.get(low) || [];
    arr.push(st);
    firstTokenMap.set(low, arr);
  }

  for (const [tokenLower, matches] of firstTokenMap.entries()) {
    // Jika satu nama depan cocok dengan 1 siswa (atau kontekstual setelah kata siswa/ananda/si)
    const contextualRe = new RegExp(`\\b(siswa|ananda|si|anak|murid)\\s+${escapeRegex(tokenLower)}\\b`, 'gi');
    if (contextualRe.test(sanitized)) {
      const alias = getAlias(matches[0].id || tokenLower);
      sanitized = sanitized.replace(contextualRe, (_m, prefix: string) => {
        bump('student', alias);
        return prefix.toLowerCase() === 'siswa' ? alias : `${prefix} ${alias}`;
      });
    } else if (matches.length === 1 && tokenLower.length >= 5) {
      const standaloneRe = new RegExp(`\\b${escapeRegex(tokenLower)}\\b`, 'gi');
      if (standaloneRe.test(sanitized)) {
        const alias = getAlias(matches[0].id || tokenLower);
        sanitized = sanitized.replace(standaloneRe, () => {
          bump('student', alias);
          return alias;
        });
      }
    }
  }

  // Tahap 3: Ganti NISN (10 digit) atau kata kunci "NISN 12345..."
  sanitized = sanitized.replace(/\b(?:nisn|nis)\s*[:=#-]?\s*\d{4,12}\b/gi, () => {
    bump('nisn', '[NISN dihapus]');
    return '[NISN dihapus]';
  });
  sanitized = sanitized.replace(/\b\d{10}\b/g, () => {
    bump('nisn', '[NISN dihapus]');
    return '[NISN dihapus]';
  });

  // Tahap 4: Samarkan nomor HP Indonesia
  sanitized = sanitized.replace(/\b(?:\+?62|0)8\d{7,12}\b/g, () => {
    bump('phone', '[No. HP disamarkan]');
    return '[No. HP disamarkan]';
  });

  // Tahap 5: Samarkan "nama ortu/orang tua/ayah/ibu: ..." eksplisit
  sanitized = sanitized.replace(
    /\b(nama\s+(?:ortu|orang\s+tua|ayah|ibu|wali))\s*[:=]\s*([^.,;\n]+)/gi,
    (_m, label: string) => {
      bump('parent', '[Nama orang tua disamarkan]');
      return `${label}: [disamarkan]`;
    }
  );

  // Tahap 6: Samarkan "alamat: ..." eksplisit
  sanitized = sanitized.replace(
    /\b(alamat(?:\s+rumah)?)\s*[:=]\s*([^;\n]+)/gi,
    (_m, label: string) => {
      bump('address', '[Alamat disamarkan]');
      return `${label}: [disamarkan]`;
    }
  );

  const replacements: PrivacyReplacement[] = Array.from(replacementsMap.entries()).map(([k, count]) => {
    const [kind, replacement] = k.split('::') as [PrivacyReplacement['kind'], string];
    return { kind, replacement, count };
  });

  const studentAliasCount = studentAliasMap.size;
  const hasOther = replacements.some((r) => r.kind !== 'student');
  let summaryMessage: string | null = null;
  if (studentAliasCount > 0 || hasOther) {
    const parts: string[] = [];
    if (studentAliasCount > 0) {
      const aliases = Array.from(studentAliasMap.values());
      parts.push(
        studentAliasCount === 1
          ? `1 nama siswa diganti menjadi ${aliases[0]}`
          : `${studentAliasCount} nama siswa diganti menjadi ${aliases.join(', ')}`
      );
    }
    if (replacements.some((r) => r.kind === 'nisn')) parts.push('NISN/NIS dihapus');
    if (replacements.some((r) => r.kind === 'phone')) parts.push('nomor HP disamarkan');
    if (replacements.some((r) => r.kind === 'parent')) parts.push('nama orang tua disamarkan');
    if (replacements.some((r) => r.kind === 'address')) parts.push('alamat disamarkan');
    summaryMessage = `Privasi dijaga: ${parts.join(', ')} sebelum catatan diproses.`;
  }

  return {
    sanitizedText: sanitized,
    replacements,
    studentAliasCount,
    summaryMessage,
  };
}

/**
 * Mengubah kata ganti lisan menjadi bahasa laporan formal BK ringkas tanpa mengubah makna atau menambah fakta.
 */
export function formalizeIndonesianClause(text: string): string {
  let s = text.trim();
  if (!s) return '';

  const wordReplacements: Array<[RegExp, string]> = [
    [/\b(saya|aku|sy|gw|gue)\b/gi, 'guru BK'],
    [/\b(tadi pagi|td pagi)\b/gi, 'pada pagi hari'],
    [/\b(tadi siang|td siang)\b/gi, 'pada siang hari'],
    [/\b(tadi|td)\b/gi, ''],
    [/\b(ngasih|kasih)\b/gi, 'memberikan'],
    [/\b(ngobrol|ngomong|ngomongin|bahas|ngobrolin)\b/gi, 'membahas'],
    [/\b(ketemu)\b/gi, 'bertemu'],
    [/\b(ngeluh|ngaku)\b/gi, 'menyampaikan'],
    [/\b(ngebantu|bantuin)\b/gi, 'membantu'],
    [/\b(bikin|bikinin)\b/gi, 'menyusun'],
    [/\b(nyuruh|suruh)\b/gi, 'mengarahkan'],
    [/\b(telat)\b/gi, 'terlambat'],
    [/\b(kumpul)\b/gi, 'mengumpulkan'],
    [/\b(gak|ga|nggak|ngga|enggak)\b/gi, 'tidak'],
    [/\b(udah|udh)\b/gi, 'telah'],
    [/\b(dpt)\b/gi, 'mendapat'],
    [/\b(dgn)\b/gi, 'dengan'],
    [/\b(yg)\b/gi, 'yang'],
    [/\b(utk|u\/)\b/gi, 'untuk'],
    [/\b(ortu)\b/gi, 'orang tua'],
    [/\b(wk|walkel)\b/gi, 'wali kelas'],
    [/\b(kls)\b/gi, 'kelas'],
    [/\b(soal)\b/gi, 'mengenai'],
    [/\b(janji|berjanji)\b/gi, 'berkomitmen'],
    [/\bdicek\b/gi, 'dipantau'],
    [/\b(cek|ngecek)\b/gi, 'memantau'],
    [/\bbareng\b/gi, 'bersama'],
    [/\b(gimana)\b/gi, 'bagaimana'],
    [/\b(banget|bgt)\b/gi, 'sangat'],
    [/\b(cuma|cuman)\b/gi, 'hanya'],
    [/\b(biar)\b/gi, 'agar'],
    [/\b(tp|tapi)\b/gi, 'namun'],
    [/\b(jd|jadi)\b/gi, 'sehingga'],
    [/\b(krn|karna)\b/gi, 'karena'],
    [/\b(sm|sma)\b/gi, 'dengan'],
    [/\b(blm)\b/gi, 'belum'],
    [/\b(dr)\b/gi, 'dari'],
    [/\b(hr)\b/gi, 'hari'],
  ];

  for (const [pattern, replacement] of wordReplacements) {
    s = s.replace(pattern, replacement);
  }

  s = s.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
  if (!s) return '';
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) s += '.';
  return s;
}

function splitNoteClauses(text: string): string[] {
  return text
    .split(/(?:\r?\n|[.;]+|,\s+(?=(?:sepakat|berjanji|janji|besok|lusa|mulai|tindak lanjut|rencana|hasil|kesepakatan|guru bk|senin|selasa|rabu|kamis|jumat|sabtu|minggu|dicek|dipantau|akan|mau|lanjut|keterangan|kejadian)\b))/i)
    .map((part) => part.trim())
    .filter((part) => part.length > 1);
}

function detectClassLabel(text: string): string | undefined {
  const m = text.match(/\b(?:kelas|kls)?\s*([789])\s*([a-k])\b/i);
  if (m) return `${m[1]}${m[2].toUpperCase()}`;
  const gradeOnly = text.match(/\b(?:kelas|kls)\s*([789])\b/i);
  if (gradeOnly) return `Kelas ${gradeOnly[1]}`;
  return undefined;
}

function detectServiceTypeFromNote(text: string): string {
  const low = text.toLowerCase();
  if (/home\s*visit|kunjungan\s+rumah/.test(low)) return 'Kunjungan Rumah (Home Visit)';
  if (/klasikal|satu kelas|masuk kelas/.test(low)) return 'Bimbingan Klasikal';
  if (/bimbingan\s+kelompok/.test(low)) return 'Bimbingan Kelompok';
  if (/konseling\s+kelompok/.test(low)) return 'Layanan Konseling Kelompok';
  if (/mediasi|konflik|damai/.test(low)) return 'Layanan Mediasi';
  if (/konferensi\s+kasus|rapat\s+kasus/.test(low)) return 'Konferensi Kasus (Case Conference)';
  if (/rujuk|referral|alih\s+tangan|psikolog|puskesmas/.test(low)) return 'Alih Tangan Kasus (Referral)';
  if (/observasi|wawancara/.test(low)) return 'Observasi & Wawancara';
  if (/konsultasi|ketemu wali|koordinasi|orang tua|ortu/.test(low)) return 'Layanan Konsultasi';
  if (/konseling|curhat|tatap muka.*siswa|individu/.test(low)) return 'Layanan Konseling Perorangan (Individual)';
  return '';
}

export function mapServiceLabelToType(label: string): BKServiceType {
  const low = (label || '').toLowerCase();
  if (low.includes('home visit') || low.includes('kunjungan rumah')) return 'Kunjungan Rumah (Home Visit)';
  if (low.includes('klasikal')) return 'Bimbingan Klasikal';
  if (low.includes('konseling kelompok')) return 'Layanan Konseling Kelompok';
  if (low.includes('bimbingan kelompok')) return 'Bimbingan Kelompok';
  if (low.includes('mediasi')) return 'Layanan Mediasi';
  if (low.includes('konferensi') || low.includes('rapat kasus')) return 'Konferensi Kasus (Case Conference)';
  if (low.includes('rujuk') || low.includes('referral') || low.includes('alih tangan')) return 'Alih Tangan Kasus (Referral)';
  if (low.includes('observasi') || low.includes('wawancara')) return 'Observasi & Wawancara';
  if (low.includes('konsultasi')) return 'Layanan Konsultasi';
  return 'Layanan Konseling Perorangan (Individual)';
}

export function inferJournalActivityType(kegiatan: string): BKJournalEntry['activityType'] {
  const low = (kegiatan || '').toLowerCase();
  if (low.includes('klasikal') || low.includes('bimbingan belajar') || low.includes('kelas')) return 'Bimbingan Klasikal';
  if (low.includes('orang tua') || low.includes('wali murid')) return 'Konsultasi Orang Tua';
  if (low.includes('rapat') || low.includes('koordinasi') || low.includes('wali kelas')) return 'Rapat Koordinasi';
  if (low.includes('kasus') || low.includes('konseling')) return 'Kasus Mendesak';
  return 'Lain-lain';
}

/**
 * Fallback parser deterministik lokal (tanpa mengarang fakta, diagnosis, atau kalimat template).
 * Hanya mengelompokkan klausa yang benar-benar ada di catatan guru.
 */
export function parseNoteLocallyToForm(
  target: SiBecikTarget,
  sanitizedNote: string,
  referenceDate: Date = new Date()
): SiBecikFormResult {
  const { text: dateResolvedNote, conversions } = resolveRelativeDates(sanitizedNote, referenceDate);
  const clauses = splitNoteClauses(dateResolvedNote);
  const detectedClass = detectClassLabel(sanitizedNote);

  const followUpRe = /\b(tindak lanjut|rtl|rencana|akan|mau\s+di|dicek|dipantau|evaluasi|minggu depan|pekan depan|mulai|jadwal|panggil|lanjut|kunjungan ulang|koordinasi ulang|berikutnya|lagi\s+pada|lagi\s+bareng|senin|selasa|rabu|kamis|jumat|sabtu|minggu|\d{1,2}\s+(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+\d{4})\b/i;
  const agreementRe = /\b(sepakat|kesepakatan|janji|berjanji|komitmen|berkomitmen|bersedia|setuju|meminta maaf|minta maaf)\b/i;
  const resultRe = /\b(hasil|sering|tidak masuk|alpa|bolos|telat|terlambat|ngaku|mengaku|menyampaikan|mengatakan|ngeluh|mengeluh|menyadari|paham|terbuka|masalah|terlihat|ditemukan|tercatat|bertengkar|mengejek|belum|kurang|malas|kesulitan)\b/i;
  const execRe = /\b(masuk|bertemu|ketemu|mengadakan|melaksanakan|memberikan|ngasih|melakukan|mendampingi|berdiskusi|membahas|kunjungan|konseling|bimbingan|wawancara|observasi|mediasi|koordinasi|pertemuan|ruang|di kelas|di rumah|bareng|bersama|dengan wali)\b/i;

  const firstFollowUpConv = conversions.find((c) => !/^(kemarin|hari ini)$/i.test(c.phrase));

  if (target === 'jurnal') {
    const kegiatanParts: string[] = [];
    const pelaksanaanParts: string[] = [];
    const hasilParts: string[] = [];
    const rtlParts: string[] = [];

    for (const rawClause of clauses) {
      const hasRtl = followUpRe.test(rawClause) || agreementRe.test(rawClause);
      const hasResult = resultRe.test(rawClause);
      const hasExec = execRe.test(rawClause);

      if (hasRtl && !(/^\s*(tadi|kemarin)\b/i.test(rawClause) && !agreementRe.test(rawClause) && !/\b(dicek|dipantau|rencana|tindak lanjut|mulai)\b/i.test(rawClause))) {
        rtlParts.push(formalizeIndonesianClause(rawClause));
      } else if (hasExec && hasResult) {
        const splitMatch = rawClause.match(/^(.*?)(?:,\s*|\s+)(?=(?:bahas|membahas|terkait|mengenai|soal)\b)(.*)$/i);
        if (splitMatch && splitMatch[1].trim() && splitMatch[2].trim()) {
          const execOnly = formalizeIndonesianClause(splitMatch[1].trim());
          const resultOnly = formalizeIndonesianClause(splitMatch[2].trim());
          if (kegiatanParts.length === 0) kegiatanParts.push(execOnly);
          pelaksanaanParts.push(formalizeIndonesianClause(rawClause));
          hasilParts.push(resultOnly);
        } else {
          const formalized = formalizeIndonesianClause(rawClause);
          if (kegiatanParts.length === 0) kegiatanParts.push(formalized);
          pelaksanaanParts.push(formalized);
          hasilParts.push(formalized);
        }
      } else if (hasResult) {
        hasilParts.push(formalizeIndonesianClause(rawClause));
      } else if (hasExec) {
        const formalized = formalizeIndonesianClause(rawClause);
        pelaksanaanParts.push(formalized);
        if (kegiatanParts.length === 0) kegiatanParts.push(formalized);
      } else if (kegiatanParts.length === 0) {
        kegiatanParts.push(formalizeIndonesianClause(rawClause));
      } else {
        hasilParts.push(formalizeIndonesianClause(rawClause));
      }
    }

    const kegiatanText =
      kegiatanParts.length > 0
        ? kegiatanParts.join(' ')
        : pelaksanaanParts.length > 0
        ? pelaksanaanParts[0]
        : '';

    return {
      target,
      jurnal: {
        kegiatan: kegiatanText,
        pelaksanaan: pelaksanaanParts.join(' '),
        hasil: hasilParts.join(' '),
        rencanaTindakLanjut: rtlParts.join(' '),
        detectedClass,
      },
      dateConversions: conversions,
      referenceDateFormatted: formatDateLongId(referenceDate),
      source: 'local',
    };
  }

  if (target === 'layanan') {
    const detectedType = detectServiceTypeFromNote(sanitizedNote);
    const pelaksanaanParts: string[] = [];
    const hasilParts: string[] = [];
    const kesepakatanParts: string[] = [];
    const rtlParts: string[] = [];

    for (const rawClause of clauses) {
      if (agreementRe.test(rawClause)) {
        kesepakatanParts.push(formalizeIndonesianClause(rawClause));
      } else if (followUpRe.test(rawClause) && !/^(tadi|kemarin)\b/i.test(rawClause)) {
        rtlParts.push(formalizeIndonesianClause(rawClause));
      } else if (resultRe.test(rawClause)) {
        hasilParts.push(formalizeIndonesianClause(rawClause));
      } else if (execRe.test(rawClause)) {
        pelaksanaanParts.push(formalizeIndonesianClause(rawClause));
      } else {
        hasilParts.push(formalizeIndonesianClause(rawClause));
      }
    }

    return {
      target,
      layanan: {
        jenisLayanan: detectedType,
        pelaksanaan: pelaksanaanParts.join(' '),
        hasil: hasilParts.join(' '),
        kesepakatan: kesepakatanParts.join(' '),
        rencanaTindakLanjut: rtlParts.join(' '),
        tanggalTindakLanjut: firstFollowUpConv ? firstFollowUpConv.formattedDate : '',
        tanggalTindakLanjutYmd: firstFollowUpConv ? firstFollowUpConv.ymd : undefined,
        detectedClass,
      },
      dateConversions: conversions,
      referenceDateFormatted: formatDateLongId(referenceDate),
      source: 'local',
    };
  }

  // target === 'kasus'
  const kejadianParts: string[] = [];
  const keteranganParts: string[] = [];
  const kesepakatanParts: string[] = [];
  const rtlParts: string[] = [];

  for (const rawClause of clauses) {
    if (agreementRe.test(rawClause)) {
      kesepakatanParts.push(formalizeIndonesianClause(rawClause));
    } else if (followUpRe.test(rawClause) && !/^(tadi|kemarin)\b/i.test(rawClause)) {
      rtlParts.push(formalizeIndonesianClause(rawClause));
    } else if (/\b(ngaku|mengaku|menyampaikan|mengatakan|alasan|keterangan|menjelaskan|cerita|wali kelas|saksi|terungkap|karena)\b/i.test(rawClause)) {
      keteranganParts.push(formalizeIndonesianClause(rawClause));
    } else if (kejadianParts.length === 0 || /\b(kejadian|insiden|alpa|bolos|telat|terlambat|berkelahi|mengejek|ejek|merokok|hp|seragam|tidak masuk|pelanggaran)\b/i.test(rawClause)) {
      kejadianParts.push(formalizeIndonesianClause(rawClause));
    } else {
      keteranganParts.push(formalizeIndonesianClause(rawClause));
    }
  }

  return {
    target,
    kasus: {
      kejadian: kejadianParts.join(' '),
      keterangan: keteranganParts.join(' '),
      kesepakatan: kesepakatanParts.join(' '),
      rencanaTindakLanjut: rtlParts.join(' '),
      tanggalTindakLanjut: firstFollowUpConv ? firstFollowUpConv.formattedDate : '',
      tanggalTindakLanjutYmd: firstFollowUpConv ? firstFollowUpConv.ymd : undefined,
      detectedClass,
    },
    dateConversions: conversions,
    referenceDateFormatted: formatDateLongId(referenceDate),
    source: 'local',
  };
}

export function formatResultToPlainText(result: SiBecikFormResult): string {
  const lines: string[] = [];
  const pushField = (label: string, value: string) => {
    lines.push(`${label}: ${value.trim() ? value.trim() : '(Belum ada di catatan)'}`);
  };

  if (result.target === 'jurnal' && result.jurnal) {
    lines.push('Jurnal Kegiatan BK');
    pushField('Kegiatan', result.jurnal.kegiatan);
    pushField('Pelaksanaan', result.jurnal.pelaksanaan);
    pushField('Hasil', result.jurnal.hasil);
    pushField('Rencana Tindak Lanjut', result.jurnal.rencanaTindakLanjut);
  } else if (result.target === 'layanan' && result.layanan) {
    lines.push('Laporan Layanan BK');
    pushField('Jenis Layanan', result.layanan.jenisLayanan);
    pushField('Pelaksanaan', result.layanan.pelaksanaan);
    pushField('Hasil Pembicaraan', result.layanan.hasil);
    pushField('Kesepakatan', result.layanan.kesepakatan);
    pushField('Rencana Tindak Lanjut', result.layanan.rencanaTindakLanjut);
    if (result.layanan.tanggalTindakLanjut) {
      pushField('Tanggal Tindak Lanjut', result.layanan.tanggalTindakLanjut);
    }
  } else if (result.target === 'kasus' && result.kasus) {
    lines.push('Catatan Kasus / Kedisiplinan');
    pushField('Kejadian', result.kasus.kejadian);
    pushField('Keterangan yang Digali', result.kasus.keterangan);
    pushField('Kesepakatan', result.kasus.kesepakatan);
    pushField('Rencana Tindak Lanjut', result.kasus.rencanaTindakLanjut);
    if (result.kasus.tanggalTindakLanjut) {
      pushField('Tanggal Tindak Lanjut', result.kasus.tanggalTindakLanjut);
    }
  }

  return lines.join('\n');
}

export function detectTargetFromView(viewName: string): SiBecikTarget {
  const v = (viewName || '').toLowerCase();
  if (v.includes('jurnal')) return 'jurnal';
  if (
    v.includes('layanan') ||
    v.includes('konseling') ||
    v.includes('home-visit') ||
    v.includes('homevisit') ||
    v.includes('panggilan')
  ) {
    return 'layanan';
  }
  if (
    v.includes('rujukan') ||
    v.includes('kasus') ||
    v.includes('pelanggaran') ||
    v.includes('catat') ||
    v.includes('pembinaan') ||
    v.includes('pendisiplinan')
  ) {
    return 'kasus';
  }
  return 'jurnal';
}
