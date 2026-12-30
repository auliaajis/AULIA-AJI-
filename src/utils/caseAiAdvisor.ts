import { CaseAiAdvice, Student, ViolationRecord } from '../types';
import { apiFetch } from './apiFetch';
import { getCloudCollectionData } from './firestoreSync';
import {
  getRujukanCategoryLabel,
  getRujukanItemStatus,
  getRujukanPiketNotes,
  getRujukanSpecificBehaviors,
  getViolationSortMs,
} from './rujukanHelper';
import { getActiveSchoolId } from './schoolConfig';
import { getSchoolViolationCategories } from './violationRulesConfig';

export interface AttendanceBriefSummary {
  totalRecorded: number;
  hadir: number;
  izin: number;
  sakit: number;
  alpa: number;
  recentAlpaCount30Days: number;
}

export interface SanitizedSchoolRuleItem {
  category: string;
  label: string;
  points: number;
}

export interface SanitizedCaseAdvisorRequest {
  studentInitials: string;
  studentClass: string;
  caseData: {
    category: string;
    behaviors: string[];
    pointsAdded: number;
    date: string;
    time: string;
    location: string;
    reporterRole: string;
    notes: string;
    piketNotes: string;
    currentStatus: string;
    handledBy: string;
    handlingProgress: string;
    restitutionStatus: string;
    restitutionAgreement: string;
    pembinaanDate: string;
    pembinaanKronologi: string;
    pembinaanResult: string;
    pembinaanFollowUpPlan: string;
    pembinaanStatus: string;
  };
  historySummary: {
    totalCases: number;
    previousCasesCount: number;
    sameCategoryCount: number;
    totalPoints: number;
    previousDelegationsCount: number;
    returnedByWaliCount: number;
    hasPriorWaliDelegation: boolean;
    recentCases: Array<{
      date: string;
      category: string;
      behaviors: string[];
      pointsAdded: number;
      status: string;
      wasDelegatedToWali?: boolean;
      wasReturnedByWali?: boolean;
    }>;
  };
  attendanceSummary: AttendanceBriefSummary;
  schoolRules: SanitizedSchoolRuleItem[];
  hasCustomSchoolRules: boolean;
}

const COMMON_NON_NAME_WORDS = new Set([
  'dan', 'yang', 'dari', 'untuk', 'ini', 'itu', 'ada', 'tidak', 'bisa', 'saat',
  'pada', 'dengan', 'atau', 'juga', 'karena', 'oleh', 'agar', 'sudah', 'belum',
  'akan', 'siswa', 'anak', 'kelas', 'guru', 'wali', 'ibu', 'bapak', 'pak', 'bu',
  'orang', 'tua', 'sekolah', 'rumah', 'teman', 'lain', 'sangat', 'lebih', 'masih',
]);

export function getStudentInitials(rawName?: string): string {
  const cleaned = String(rawName || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return 'S';
  const parts = cleaned
    .split(' ')
    .map((p) => p.replace(/[^a-zA-ZÀ-ÿ]/g, ''))
    .filter(Boolean);
  if (parts.length === 0) return 'S';
  return parts
    .slice(0, 4)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join('');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectStudentPii(
  violation: ViolationRecord,
  student: Student | null | undefined,
  schoolId: string
): { studentNames: string[]; ids: string[]; parentNames: string[]; initials: string } {
  const studentNames = new Set<string>();
  const ids = new Set<string>();
  const parentNames = new Set<string>();

  const primaryName = String(student?.name || violation.studentName || '').trim();
  if (primaryName) {
    studentNames.add(primaryName);
    primaryName.split(/\s+/).forEach((tok) => {
      const clean = tok.replace(/[^a-zA-ZÀ-ÿ'-]/g, '');
      if (clean.length >= 3 && !COMMON_NON_NAME_WORDS.has(clean.toLowerCase())) {
        studentNames.add(clean);
      }
    });
  }
  if (student?.nama && student.nama.trim()) {
    studentNames.add(student.nama.trim());
    student.nama.trim().split(/\s+/).forEach((tok) => {
      const clean = tok.replace(/[^a-zA-ZÀ-ÿ'-]/g, '');
      if (clean.length >= 3 && !COMMON_NON_NAME_WORDS.has(clean.toLowerCase())) {
        studentNames.add(clean);
      }
    });
  }

  [
    student?.nisn,
    student?.nis,
    violation.nisn,
    violation.nis,
    violation.studentNisn,
  ].forEach((val) => {
    const clean = String(val || '').trim();
    if (clean && clean !== '-' && clean.length >= 4) ids.add(clean);
  });

  const targetId = String(student?.id || violation.studentId || '').trim();
  const targetNameLower = primaryName.toLowerCase();

  try {
    const summons = getCloudCollectionData<any>('bk_parent_summons', schoolId);
    (summons || []).forEach((s: any) => {
      if (!s || s.isDeleted) return;
      const sameStudent =
        (targetId && s.studentId && String(s.studentId) === targetId) ||
        (targetNameLower && String(s.studentName || '').trim().toLowerCase() === targetNameLower);
      if (!sameStudent) return;
      [s.parentName, s.guardianName, s.namaOrtu].forEach((p) => {
        const clean = String(p || '').trim();
        if (clean && clean !== '-' && clean.length >= 3) {
          parentNames.add(clean);
          clean.split(/\s+/).forEach((tok) => {
            const word = tok.replace(/[^a-zA-ZÀ-ÿ'-]/g, '');
            if (word.length >= 3 && !COMMON_NON_NAME_WORDS.has(word.toLowerCase())) {
              parentNames.add(word);
            }
          });
        }
      });
    });
  } catch {
    // ignore storage errors
  }

  try {
    const homeVisits = getCloudCollectionData<any>('bk_home_visits', schoolId);
    (homeVisits || []).forEach((hv: any) => {
      if (!hv || hv.isDeleted) return;
      const sameStudent =
        (targetId && hv.studentId && String(hv.studentId) === targetId) ||
        (targetNameLower && String(hv.studentName || '').trim().toLowerCase() === targetNameLower);
      if (!sameStudent) return;
      [hv.parentName, hv.parentNameMet, hv.guardianName, hv.fatherName, hv.motherName].forEach((p) => {
        const clean = String(p || '').trim();
        if (clean && clean !== '-' && clean.length >= 3) {
          parentNames.add(clean);
          clean.split(/\s+/).forEach((tok) => {
            const word = tok.replace(/[^a-zA-ZÀ-ÿ'-]/g, '');
            if (word.length >= 3 && !COMMON_NON_NAME_WORDS.has(word.toLowerCase())) {
              parentNames.add(word);
            }
          });
        }
      });
    });
  } catch {
    // ignore storage errors
  }

  return {
    studentNames: Array.from(studentNames).sort((a, b) => b.length - a.length),
    ids: Array.from(ids).sort((a, b) => b.length - a.length),
    parentNames: Array.from(parentNames).sort((a, b) => b.length - a.length),
    initials: getStudentInitials(primaryName),
  };
}

export function redactPiiText(
  rawText: string | undefined | null,
  pii: { studentNames: string[]; ids: string[]; parentNames: string[]; initials: string }
): string {
  let out = String(rawText || '').trim();
  if (!out || out === '-') return '';

  pii.ids.forEach((idVal) => {
    const rx = new RegExp(`\\b${escapeRegex(idVal)}\\b`, 'gi');
    out = out.replace(rx, '[NISN]');
  });

  // Mask long numeric sequences (NISN / phone numbers)
  out = out.replace(/\b(?:\+?62|0)?\d{8,15}\b/g, '[Nomor]');

  pii.parentNames.forEach((pName) => {
    const rx = new RegExp(`\\b${escapeRegex(pName)}\\b`, 'gi');
    out = out.replace(rx, '[Orang Tua]');
  });

  pii.studentNames.forEach((sName) => {
    const rx = new RegExp(`\\b${escapeRegex(sName)}\\b`, 'gi');
    out = out.replace(rx, pii.initials);
  });

  return out;
}

export function getStudentAttendanceSummary(
  violation: ViolationRecord,
  student: Student | null | undefined,
  schoolId: string
): AttendanceBriefSummary {
  const summary: AttendanceBriefSummary = {
    totalRecorded: 0,
    hadir: 0,
    izin: 0,
    sakit: 0,
    alpa: 0,
    recentAlpaCount30Days: 0,
  };

  try {
    const history = getCloudCollectionData<any>('bk_attendance_history', schoolId);
    if (!Array.isArray(history) || history.length === 0) return summary;

    const targetId = String(student?.id || violation.studentId || '').trim();
    const targetNameLower = String(student?.name || violation.studentName || '').trim().toLowerCase();
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const cutoffStr = thirtyDaysAgo.toISOString().slice(0, 10);

    history.forEach((rec: any) => {
      const list = Array.isArray(rec?.records) ? rec.records : [];
      const found = list.find(
        (r: any) =>
          (targetId && r?.studentId && String(r.studentId) === targetId) ||
          (targetNameLower &&
            String(r?.studentName || r?.name || '').trim().toLowerCase() === targetNameLower)
      );
      if (!found) return;
      summary.totalRecorded += 1;
      const st = String(found.status || 'H').toUpperCase();
      const recDate = String(rec?.date || '').slice(0, 10);
      if (st === 'I' || st === 'IZIN') summary.izin += 1;
      else if (st === 'S' || st === 'SAKIT') summary.sakit += 1;
      else if (st === 'A' || st === 'ALPA' || st === 'ALPHA') {
        summary.alpa += 1;
        if (recDate && recDate >= cutoffStr) summary.recentAlpaCount30Days += 1;
      } else {
        summary.hadir += 1;
      }
    });
  } catch {
    // ignore storage errors
  }

  return summary;
}

export function getRelatedStudentViolations(
  violation: ViolationRecord,
  allViolations: ViolationRecord[],
  student?: Student | null
): ViolationRecord[] {
  const targetNisn = String(student?.nisn || violation.nisn || violation.studentNisn || '').trim();
  const cleanNisn = targetNisn && targetNisn !== '-' ? targetNisn : '';
  const targetId = String(student?.id || violation.studentId || '').trim();
  const targetNameLower = String(student?.name || violation.studentName || '').trim().toLowerCase();
  const targetClassLower = String(student?.class || violation.studentClass || '').trim().toLowerCase();

  return (allViolations || [])
    .filter((v) => {
      if (!v || v.isDeleted) return false;
      const vNisn = String(v.nisn || v.studentNisn || '').trim();
      if (cleanNisn && vNisn && vNisn === cleanNisn) return true;
      if (targetId && targetId !== 'manual' && v.studentId && v.studentId === targetId) return true;
      if (
        targetNameLower &&
        String(v.studentName || '').trim().toLowerCase() === targetNameLower &&
        (!targetClassLower || String(v.studentClass || '').trim().toLowerCase() === targetClassLower)
      ) {
        return true;
      }
      return false;
    })
    .sort((a, b) => getViolationSortMs(b) - getViolationSortMs(a));
}

function getRelevantSchoolRules(
  schoolId: string,
  categoryLabel: string,
  behaviors: string[],
  notes: string
): { rules: SanitizedSchoolRuleItem[]; hasCustomSchoolRules: boolean } {
  try {
    const categories = getSchoolViolationCategories(schoolId);
    if (!Array.isArray(categories) || categories.length === 0) {
      return { rules: [], hasCustomSchoolRules: false };
    }

    const queryTokens = `${categoryLabel} ${behaviors.join(' ')} ${notes}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4 && !COMMON_NON_NAME_WORDS.has(t));

    const scored: Array<{ rule: SanitizedSchoolRuleItem; score: number }> = [];
    categories.forEach((cat) => {
      const catName = String(cat?.name || '').trim();
      const catMatch = catName.toLowerCase().includes(categoryLabel.toLowerCase()) ? 2 : 0;
      (cat?.options || []).forEach((opt) => {
        const label = String(opt?.label || '').trim();
        if (!label) return;
        const lower = `${catName} ${label}`.toLowerCase();
        let score = catMatch;
        queryTokens.forEach((tok) => {
          if (lower.includes(tok)) score += 3;
        });
        behaviors.forEach((b) => {
          if (b && lower.includes(b.toLowerCase().slice(0, 12))) score += 5;
        });
        scored.push({
          rule: {
            category: catName,
            label,
            points: Number(opt?.points || 0),
          },
          score,
        });
      });
    });

    const sorted = scored.sort((a, b) => b.score - a.score || a.rule.points - b.rule.points);
    const matched = sorted.filter((x) => x.score > 0).slice(0, 15);
    const selected = matched.length >= 5 ? matched : sorted.slice(0, 15);
    return {
      rules: selected.map((x) => x.rule),
      hasCustomSchoolRules: categories.length > 0,
    };
  } catch {
    return { rules: [], hasCustomSchoolRules: false };
  }
}

function fnv1aHash(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildCaseFingerprint(
  violation: ViolationRecord,
  allViolations: ViolationRecord[],
  student?: Student | null,
  schoolId?: string
): string {
  const sid = schoolId || violation.schoolId || getActiveSchoolId();
  const related = getRelatedStudentViolations(violation, allViolations, student);
  const att = getStudentAttendanceSummary(violation, student, sid);
  const behaviors = getRujukanSpecificBehaviors(violation);
  const category = getRujukanCategoryLabel(violation);
  const piketNotes = getRujukanPiketNotes(violation);

  const canonical = JSON.stringify({
    cat: category,
    pts: Number(violation.pointsAdded || 0),
    date: String(violation.date || ''),
    loc: String(violation.location || ''),
    beh: behaviors,
    notes: String(violation.notes || '').trim(),
    piket: piketNotes === '-' ? '' : piketNotes,
    handledBy: String(violation.handledBy || ''),
    progress: String(violation.handlingProgress || '').trim(),
    rStatus: String(violation.restitutionStatus || ''),
    rAgree: String(violation.restitutionAgreement || '').trim(),
    pDate: String(violation.pembinaanDate || ''),
    pKron: String(violation.pembinaanKronologi || '').trim(),
    pRes: String(violation.pembinaanResult || '').trim(),
    pPlan: String(violation.pembinaanFollowUpPlan || '').trim(),
    pStat: String(violation.pembinaanStatus || ''),
    delStatus: String(violation.delegation?.status || ''),
    delHistLen: Array.isArray(violation.delegationHistory) ? violation.delegationHistory.length : 0,
    delRetReason: String(violation.delegation?.returnReason || '').trim(),
    relCount: related.length,
    relKeys: related
      .slice(0, 15)
      .map((r) => `${r.id}:${r.date}:${r.category}:${getRujukanItemStatus(r)}:${r.delegation?.status || ''}`),
    att: `${att.alpa}:${att.izin}:${att.sakit}:${att.hadir}`,
  });

  return fnv1aHash(canonical);
}

export function isAdviceStale(
  advice: CaseAiAdvice | null | undefined,
  currentFingerprint: string
): boolean {
  if (!advice) return false;
  return String(advice.fingerprint || '') !== String(currentFingerprint || '');
}

export function buildSanitizedCasePayload(
  violation: ViolationRecord,
  allViolations: ViolationRecord[],
  student?: Student | null,
  schoolId?: string
): { payload: SanitizedCaseAdvisorRequest; fingerprint: string } {
  const sid = schoolId || violation.schoolId || getActiveSchoolId();
  const pii = collectStudentPii(violation, student, sid);
  const category = getRujukanCategoryLabel(violation);
  const behaviors = getRujukanSpecificBehaviors(violation).map((b) => redactPiiText(b, pii)).filter(Boolean);
  const rawPiketNotes = getRujukanPiketNotes(violation);
  const piketNotes = rawPiketNotes === '-' ? '' : redactPiiText(rawPiketNotes, pii);
  const related = getRelatedStudentViolations(violation, allViolations, student);
  const otherCases = related.filter((v) => v.id !== violation.id);
  const sameCategoryCount = related.filter(
    (v) => getRujukanCategoryLabel(v).toLowerCase() === category.toLowerCase()
  ).length;
  const totalPoints = related.reduce((sum, v) => sum + Number(v.pointsAdded || 0), 0);

  const attendanceSummary = getStudentAttendanceSummary(violation, student, sid);
  const { rules: schoolRules, hasCustomSchoolRules } = getRelevantSchoolRules(
    sid,
    category,
    behaviors,
    String(violation.notes || '')
  );

  const fingerprint = buildCaseFingerprint(violation, allViolations, student, sid);

  const previousDelegationsCount = related.reduce((sum, r) => {
    const histCount = Array.isArray(r.delegationHistory)
      ? r.delegationHistory.filter((h) => h.action === 'dilimpahkan').length
      : 0;
    return sum + Math.max(histCount, r.delegation ? 1 : 0);
  }, 0);

  const returnedByWaliCount = related.reduce((sum, r) => {
    const retCount = Array.isArray(r.delegationHistory)
      ? r.delegationHistory.filter((h) => h.action === 'dikembalikan_bk').length
      : 0;
    return sum + Math.max(retCount, r.delegation?.status === 'dikembalikan_bk' ? 1 : 0);
  }, 0);

  const hasPriorWaliDelegation = previousDelegationsCount > 0 || returnedByWaliCount > 0;

  const payload: SanitizedCaseAdvisorRequest = {
    studentInitials: pii.initials,
    studentClass: String(student?.class || violation.studentClass || '-').trim() || '-',
    caseData: {
      category,
      behaviors,
      pointsAdded: Number(violation.pointsAdded || 0),
      date: String(violation.date || '').slice(0, 10),
      time: String(violation.time || ''),
      location: redactPiiText(violation.location, pii),
      reporterRole: redactPiiText(violation.reporterRole || violation.source || 'Guru', pii),
      notes: redactPiiText(violation.notes, pii),
      piketNotes,
      currentStatus: getRujukanItemStatus(violation),
      handledBy: String(violation.handledBy || 'Belum Ditangani'),
      handlingProgress: redactPiiText(violation.handlingProgress, pii),
      restitutionStatus: String(violation.restitutionStatus || 'Baru Dicatat'),
      restitutionAgreement: redactPiiText(violation.restitutionAgreement, pii),
      pembinaanDate: String(violation.pembinaanDate || '').slice(0, 10),
      pembinaanKronologi: redactPiiText(violation.pembinaanKronologi, pii),
      pembinaanResult: redactPiiText(violation.pembinaanResult, pii),
      pembinaanFollowUpPlan: redactPiiText(violation.pembinaanFollowUpPlan, pii),
      pembinaanStatus: String(violation.pembinaanStatus || ''),
    },
    historySummary: {
      totalCases: related.length,
      previousCasesCount: otherCases.length,
      sameCategoryCount,
      totalPoints,
      previousDelegationsCount,
      returnedByWaliCount,
      hasPriorWaliDelegation,
      recentCases: otherCases.slice(0, 10).map((r) => ({
        date: String(r.date || '').slice(0, 10),
        category: getRujukanCategoryLabel(r),
        behaviors: getRujukanSpecificBehaviors(r).map((b) => redactPiiText(b, pii)).filter(Boolean).slice(0, 3),
        pointsAdded: Number(r.pointsAdded || 0),
        status: getRujukanItemStatus(r),
        wasDelegatedToWali: Boolean(r.delegation),
        wasReturnedByWali: r.delegation?.status === 'dikembalikan_bk',
      })),
    },
    attendanceSummary,
    schoolRules: schoolRules.map((r) => ({
      category: r.category,
      label: redactPiiText(r.label, pii) || r.label,
      points: r.points,
    })),
    hasCustomSchoolRules,
  };

  return { payload, fingerprint };
}

export async function requestCaseAiAdvice(
  violation: ViolationRecord,
  allViolations: ViolationRecord[],
  student?: Student | null,
  schoolId?: string
): Promise<CaseAiAdvice> {
  const { payload, fingerprint } = buildSanitizedCasePayload(violation, allViolations, student, schoolId);

  let response: Response;
  try {
    response = await apiFetch('/api/gemini/case-advisor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error('Saran AI belum bisa dibuat, coba lagi nanti.');
  }

  let data: any = null;
  try {
    const rawText = await response.text();
    if (rawText && rawText.trim().startsWith('{')) {
      data = JSON.parse(rawText);
    }
  } catch {
    data = null;
  }

  if (!response.ok || !data?.success || !data?.advice) {
    throw new Error(data?.error || 'Saran AI belum bisa dibuat, coba lagi nanti.');
  }

  return {
    ...(data.advice as Omit<CaseAiAdvice, 'fingerprint' | 'generatedAt'>),
    fingerprint,
    generatedAt: new Date().toISOString(),
    usedRulesCount: payload.schoolRules.length,
    attendanceIncluded: payload.attendanceSummary.totalRecorded > 0,
  };
}
