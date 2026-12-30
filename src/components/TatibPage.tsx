import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, waitForAnonymousAuth } from '../firebase';
import { PRESET_KURIKULUM_MERDEKA_PPKSP, PRESET_SMP_MTS } from '../utils/violationRulesConfig';
import { deriveSchoolCode, normalizeSchoolCode, sanitizeSchoolId } from '../utils/schoolConfig';
import { AlertCircle, CheckCircle2, ClipboardList, Send } from 'lucide-react';
import { showToast } from '../utils/toast';

interface TatibPageProps {
  schoolCode: string | null;
}

interface ResolvedSchoolInfo {
  schoolId: string;
  schoolCode: string;
  schoolName: string;
}

interface TatibStudentOption {
  id: string;
  name: string;
  className: string;
  schoolId: string;
}

interface TatibCategoryOption {
  value: string;
  label: string;
  group: string;
  points: number;
}

const TATIB_CATEGORY_OPTIONS: TatibCategoryOption[] = (() => {
  const options: TatibCategoryOption[] = [];
  const seen = new Set<string>();

  const appendFromCategories = (cats: typeof PRESET_KURIKULUM_MERDEKA_PPKSP) => {
    cats.forEach((cat) => {
      const groupName = cat.name.replace(/\s*\[PPKSP\]/gi, '').trim();
      (cat.options || []).forEach((opt) => {
        const value = `${groupName}: ${opt.label}`;
        const key = opt.label.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        options.push({
          value,
          label: opt.label,
          group: groupName,
          points: opt.points,
        });
      });
    });
  };

  appendFromCategories(PRESET_KURIKULUM_MERDEKA_PPKSP);
  const kerapianCat = PRESET_SMP_MTS.find((c) => c.id === 'kerapian');
  if (kerapianCat) {
    appendFromCategories([kerapianCat]);
  }
  return options;
})();

function normalizeClassLabel(raw: string): string {
  return String(raw || '')
    .replace(/^kelas\s+/i, '')
    .trim()
    .toUpperCase();
}

function compareClassNames(a: string, b: string): number {
  const ma = a.match(/^(\d+)(.*)$/);
  const mb = b.match(/^(\d+)(.*)$/);
  if (ma && mb) {
    const na = Number(ma[1]);
    const nb = Number(mb[1]);
    if (na !== nb) return na - nb;
    return ma[2].localeCompare(mb[2], 'id');
  }
  return a.localeCompare(b, 'id');
}

function getTodayISODate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentTimeHHMM(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function studentMatchesTargetSchool(
  data: Record<string, any>,
  allowedSchoolIds: Set<string>,
  targetCode: string
): boolean {
  const rawId = String(data.schoolId || data.sekolahId || '').trim();
  const rawCode = normalizeSchoolCode(data.schoolCode || '');
  const rawCanonical = String(data.canonicalSchoolId || '').trim();

  if (!rawId && !rawCode && !rawCanonical) return false;
  if (rawId && (allowedSchoolIds.has(rawId) || allowedSchoolIds.has(sanitizeSchoolId(rawId)) || normalizeSchoolCode(rawId) === targetCode)) {
    return true;
  }
  if (rawCanonical && (allowedSchoolIds.has(rawCanonical) || allowedSchoolIds.has(sanitizeSchoolId(rawCanonical)))) {
    return true;
  }
  if (rawCode && rawCode === targetCode) {
    return true;
  }
  return false;
}

export default function TatibPage({ schoolCode }: TatibPageProps) {
  const normalizedCode = useMemo(
    () => (schoolCode ? normalizeSchoolCode(schoolCode) : ''),
    [schoolCode]
  );

  const [schoolInfo, setSchoolInfo] = useState<ResolvedSchoolInfo | null>(null);
  const [schoolLoading, setSchoolLoading] = useState<boolean>(true);
  const [schoolError, setSchoolError] = useState<string | null>(null);

  const [students, setStudents] = useState<TatibStudentOption[]>([]);
  const [studentsLoading, setStudentsLoading] = useState<boolean>(false);
  const [studentsError, setStudentsError] = useState<string | null>(null);

  const [selectedClass, setSelectedClass] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitSuccess, setSubmitSuccess] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // 1. Resolve school from `schools` collection strictly matching `normalizedCode`
  useEffect(() => {
    let active = true;

    const resolveSchool = async () => {
      if (!normalizedCode) {
        if (!active) return;
        setSchoolInfo(null);
        setSchoolError('Kode sekolah wajib dicantumkan pada tautan, contoh: /tatib/SMPN2SUSUKAN');
        setSchoolLoading(false);
        return;
      }

      setSchoolLoading(true);
      setSchoolError(null);
      setSchoolInfo(null);
      setStudents([]);

      try {
        await waitForAnonymousAuth(2000).catch(() => null);
        let matched: ResolvedSchoolInfo | null = null;

        const matchDocToSchool = (d: any): ResolvedSchoolInfo | null => {
          const data = d.data() || {};
          const docId = String(data.schoolId || d.id || '').trim();
          const docName = String(data.schoolName || data.namaSekolah || '').trim();
          if (!docId && !docName) return null;

          const derived = deriveSchoolCode(
            {
              schoolId: docId,
              schoolCode: data.schoolCode,
              schoolName: docName,
              npsn: data.npsn,
            },
            docId
          );

          const directCodeMatch = normalizeSchoolCode(data.schoolCode || '') === normalizedCode;
          const directIdMatch = normalizeSchoolCode(docId) === normalizedCode;
          const derivedMatch = derived === normalizedCode;

          if (directCodeMatch || directIdMatch || derivedMatch) {
            return {
              schoolId: sanitizeSchoolId(docId || normalizedCode),
              schoolCode: normalizeSchoolCode(data.schoolCode || '') || normalizedCode,
              schoolName: docName || normalizedCode,
            };
          }
          return null;
        };

        // Primary lookup by `schoolCode == normalizedCode`
        const qByCode = query(collection(db, 'schools'), where('schoolCode', '==', normalizedCode));
        const snapByCode = await getDocs(qByCode);
        snapByCode.forEach((d) => {
          if (!matched) matched = matchDocToSchool(d);
        });

        // Secondary lookup scanning `schools` for matching derived schoolCode / schoolId
        if (!matched) {
          const allSchoolsSnap = await getDocs(collection(db, 'schools'));
          allSchoolsSnap.forEach((d) => {
            if (!matched) matched = matchDocToSchool(d);
          });
        }

        // Tertiary lookup in `schools_registry`
        if (!matched) {
          try {
            const regSnap = await getDocs(collection(db, 'schools_registry'));
            regSnap.forEach((d) => {
              if (!matched) matched = matchDocToSchool(d);
            });
          } catch {}
        }

        // Safe canonical fallback ONLY for SMPN2SUSUKAN if `schools` doc has not yet been created
        if (!matched && normalizedCode === 'SMPN2SUSUKAN') {
          matched = {
            schoolId: 'sch_20320262',
            schoolCode: 'SMPN2SUSUKAN',
            schoolName: 'SMP N 2 Susukan',
          };
        }

        if (!active) return;

        if (!matched) {
          setSchoolError(`Sekolah dengan kode "${normalizedCode}" tidak ditemukan.`);
          setSchoolInfo(null);
        } else {
          setSchoolInfo(matched);
          setSchoolError(null);
        }
      } catch (err: any) {
        if (!active) return;
        setSchoolError(err?.message || 'Gagal memuat data sekolah.');
        setSchoolInfo(null);
      } finally {
        if (active) setSchoolLoading(false);
      }
    };

    void resolveSchool();
    return () => {
      active = false;
    };
  }, [normalizedCode]);

  // 2. Load students STRICTLY for this school only (and strip to name + class only)
  useEffect(() => {
    let active = true;

    const loadSchoolStudents = async () => {
      if (!schoolInfo) return;

      setStudentsLoading(true);
      setStudentsError(null);

      try {
        const candidateKeys = Array.from(
          new Set(
            [schoolInfo.schoolCode, schoolInfo.schoolId]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          )
        );
        const allowedIds = new Set<string>([
          schoolInfo.schoolId,
          sanitizeSchoolId(schoolInfo.schoolId),
          schoolInfo.schoolCode,
        ]);

        const collected = new Map<string, TatibStudentOption>();

        const ingestSnap = (snap: any) => {
          snap.forEach((d: any) => {
            const data = d.data() || {};
            if (data.isDeleted === true) return;
            if (!studentMatchesTargetSchool(data, allowedIds, schoolInfo.schoolCode)) return;

            const name = String(data.name || data.nama || '').trim();
            const className = normalizeClassLabel(data.class || data.kelas || '');
            if (!name || !className) return;

            // Keep ONLY id, name, className, schoolId (NO NISN, NO points, NO history)
            collected.set(d.id, {
              id: d.id,
              name,
              className,
              schoolId: String(data.schoolId || schoolInfo.schoolId).trim(),
            });
          });
        };

        await waitForAnonymousAuth(2000);
        // Query root `students` strictly filtered by `schoolId`
        if (candidateKeys.length > 0) {
          try {
            const rootStudentsQ = query(
              collection(db, 'students'),
              where('schoolId', 'in', candidateKeys.slice(0, 10))
            );
            const rootSnap = await getDocs(rootStudentsQ);
            ingestSnap(rootSnap);
          } catch {}

          try {
            const rootSiswaQ = query(
              collection(db, 'siswa'),
              where('schoolId', 'in', candidateKeys.slice(0, 10))
            );
            const siswaSnap = await getDocs(rootSiswaQ);
            ingestSnap(siswaSnap);
          } catch {}
        }

        // Also check `schools/{schoolId}/students` partition
        try {
          const subSnap = await getDocs(collection(db, 'schools', schoolInfo.schoolId, 'students'));
          subSnap.forEach((d) => {
            const data = d.data() || {};
            if (data.isDeleted === true) return;
            // If subcollection record has an explicit mismatched schoolId, reject it
            const explicitRaw = String(data.schoolId || data.sekolahId || '').trim();
            if (
              explicitRaw &&
              !studentMatchesTargetSchool(data, allowedIds, schoolInfo.schoolCode)
            ) {
              return;
            }
            const name = String(data.name || data.nama || '').trim();
            const className = normalizeClassLabel(data.class || data.kelas || '');
            if (!name || !className) return;
            if (!collected.has(d.id)) {
              collected.set(d.id, {
                id: d.id,
                name,
                className,
                schoolId: explicitRaw || schoolInfo.schoolId,
              });
            }
          });
        } catch {}

        if (!active) return;
        const list = Array.from(collected.values()).sort((a, b) => {
          const clsCmp = compareClassNames(a.className, b.className);
          if (clsCmp !== 0) return clsCmp;
          return a.name.localeCompare(b.name, 'id');
        });
        setStudents(list);
      } catch (err: any) {
        if (!active) return;
        setStudentsError(err?.message || 'Gagal memuat daftar siswa.');
      } finally {
        if (active) setStudentsLoading(false);
      }
    };

    void loadSchoolStudents();
    return () => {
      active = false;
    };
  }, [schoolInfo]);

  const classOptions = useMemo(() => {
    const unique = Array.from(new Set(students.map((s) => s.className).filter(Boolean)));
    return unique.sort(compareClassNames);
  }, [students]);

  const filteredStudents = useMemo(() => {
    if (!selectedClass) return [];
    return students.filter((s) => s.className === selectedClass);
  }, [students, selectedClass]);

  const groupedCategories = useMemo(() => {
    const map = new Map<string, TatibCategoryOption[]>();
    TATIB_CATEGORY_OPTIONS.forEach((opt) => {
      if (!map.has(opt.group)) map.set(opt.group, []);
      map.get(opt.group)!.push(opt);
    });
    return Array.from(map.entries());
  }, []);

  const handleClassChange = (newClass: string) => {
    setSelectedClass(newClass);
    setSelectedStudentId('');
    setSubmitSuccess(false);
    setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolInfo || isSubmitting) return;

    setSubmitError(null);
    setSubmitSuccess(false);

    if (!selectedClass) {
      setSubmitError('Pilih kelas terlebih dahulu.');
      return;
    }

    const targetStudent = students.find(
      (s) => s.id === selectedStudentId && s.className === selectedClass
    );
    if (!targetStudent) {
      setSubmitError('Pilih siswa yang sesuai dengan kelas terpilih.');
      return;
    }

    // Double-check strict per-school isolation before submission
    const allowedIds = new Set<string>([
      schoolInfo.schoolId,
      sanitizeSchoolId(schoolInfo.schoolId),
      schoolInfo.schoolCode,
    ]);
    if (
      !studentMatchesTargetSchool(
        { schoolId: targetStudent.schoolId },
        allowedIds,
        schoolInfo.schoolCode
      )
    ) {
      setSubmitError('Siswa tidak terdaftar pada sekolah ini.');
      return;
    }

    if (!selectedCategory) {
      setSubmitError('Pilih kategori pelanggaran terlebih dahulu.');
      return;
    }

    const catOption = TATIB_CATEGORY_OPTIONS.find((c) => c.value === selectedCategory);
    const trimmedNotes = notes.trim();
    const todayISO = getTodayISODate();
    const currentHHMM = getCurrentTimeHHMM();

    setIsSubmitting(true);
    try {
      const violationRef = doc(collection(db, 'violations'));
      const ticketId = `TTB-${Date.now().toString(36).toUpperCase().slice(-6)}`;

      const payload = {
        id: violationRef.id,
        ticketId,
        schoolId: schoolInfo.schoolCode,
        schoolCode: schoolInfo.schoolCode,
        canonicalSchoolId: schoolInfo.schoolId,
        schoolName: schoolInfo.schoolName,
        studentId: targetStudent.id,
        studentName: targetStudent.name,
        studentClass: targetStudent.className,
        category: selectedCategory,
        pointsAdded: catOption?.points ?? 5,
        date: todayISO,
        time: currentHHMM,
        location: 'Lingkungan Sekolah',
        reportedBy: 'Guru Tata Tertib',
        reporterRole: 'Guru Tata Tertib',
        reportedVia: 'Form Tata Tertib (/tatib)',
        source: 'tatib',
        notes: trimmedNotes || '-',
        piketNotes: trimmedNotes || '-',
        handledBy: 'Belum Ditangani',
        restitutionStatus: 'Baru Dicatat',
        isDeleted: false,
        migratedAt: null,
        createdAt: new Date().toISOString(),
        createdAtServer: serverTimestamp(),
      };

      await setDoc(violationRef, payload);

      // Reset form completely and display confirmation banner
      setSelectedClass('');
      setSelectedStudentId('');
      setSelectedCategory('');
      setNotes('');
      setSubmitSuccess(true);
      showToast('Laporan berhasil dikirim', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Gagal mengirim laporan. Periksa koneksi internet Anda.';
      setSubmitError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen liquid-canvas-bg text-[#0b1c30] py-6 px-4 sm:py-10 md:px-8">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header Card */}
        <header className="bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-3xl p-5 sm:p-6">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#e6f4f1]/85 backdrop-blur-sm border border-white/80 text-[#00685f] flex items-center justify-center shrink-0">
              <ClipboardList className="w-6 h-6" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-lg sm:text-xl font-extrabold text-[#0b1c30] leading-snug">
                {schoolLoading
                  ? 'Form Laporan Tata Tertib'
                  : schoolInfo
                    ? `Form Laporan Tata Tertib - ${schoolInfo.schoolName}`
                    : 'Form Laporan Tata Tertib'}
              </h1>
              <p className="text-sm text-[#3d4947] mt-1 leading-relaxed">
                Untuk Guru Tata Tertib mencatat pelanggaran, tanpa perlu login
              </p>
            </div>
          </div>
        </header>

        {/* Loading / Invalid School States */}
        {schoolLoading ? (
          <div className="bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-3xl p-8 text-center">
            <div className="w-8 h-8 border-2 border-[#00685f] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-sm font-semibold text-[#3d4947]">Memuat data sekolah...</p>
          </div>
        ) : schoolError || !schoolInfo ? (
          <div
            role="alert"
            className="bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-3xl bg-red-50/80 border-red-200/80 p-5 flex items-start gap-3 text-red-900"
          >
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="text-sm leading-relaxed">
              <p className="font-bold">Tautan Sekolah Tidak Valid</p>
              <p className="mt-0.5 text-red-800">{schoolError || 'Sekolah tidak ditemukan.'}</p>
            </div>
          </div>
        ) : (
          <main className="bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] rounded-3xl p-5 sm:p-6">
            {submitSuccess && (
              <div
                role="status"
                className="mb-5 rounded-2xl bg-emerald-50/80 backdrop-blur-sm border border-emerald-200/80 px-4 py-3.5 flex items-center gap-3 text-emerald-900"
              >
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <p className="text-sm font-bold">Laporan berhasil dikirim</p>
              </div>
            )}

            {submitError && (
              <div
                role="alert"
                className="mb-5 rounded-2xl bg-red-50/80 backdrop-blur-sm border border-red-200/80 px-4 py-3.5 flex items-start gap-3 text-red-900"
              >
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <p className="text-sm font-semibold">{submitError}</p>
              </div>
            )}

            {studentsError && (
              <div
                role="alert"
                className="mb-5 rounded-2xl bg-amber-50/80 backdrop-blur-sm border border-amber-200/80 px-4 py-3.5 flex items-start gap-3 text-amber-900"
              >
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-sm font-semibold">{studentsError}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* 1. Pilih Kelas */}
              <div className="space-y-1.5">
                <label
                  htmlFor="tatib-class-select"
                  className="block text-sm font-bold text-[#0b1c30]"
                >
                  Pilih Kelas
                </label>
                <select
                  id="tatib-class-select"
                  value={selectedClass}
                  onChange={(e) => handleClassChange(e.target.value)}
                  disabled={studentsLoading || classOptions.length === 0}
                  required
                  className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-[#bcc9c6]/70 bg-white/65 backdrop-blur-sm text-sm font-semibold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-[#00685f] disabled:opacity-60"
                >
                  <option value="">
                    {studentsLoading
                      ? 'Memuat daftar kelas...'
                      : classOptions.length === 0
                        ? 'Belum ada data kelas di sekolah ini'
                        : '-- Pilih Kelas --'}
                  </option>
                  {classOptions.map((cls) => (
                    <option key={cls} value={cls}>
                      Kelas {cls}
                    </option>
                  ))}
                </select>
              </div>

              {/* 2. Pilih Siswa (hanya Nama + Kelas) */}
              <div className="space-y-1.5">
                <label
                  htmlFor="tatib-student-select"
                  className="block text-sm font-bold text-[#0b1c30]"
                >
                  Pilih Siswa
                </label>
                <select
                  id="tatib-student-select"
                  value={selectedStudentId}
                  onChange={(e) => {
                    setSelectedStudentId(e.target.value);
                    setSubmitSuccess(false);
                    setSubmitError(null);
                  }}
                  disabled={!selectedClass || filteredStudents.length === 0}
                  required
                  className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-[#bcc9c6]/70 bg-white/65 backdrop-blur-sm text-sm font-semibold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-[#00685f] disabled:opacity-60"
                >
                  <option value="">
                    {!selectedClass
                      ? '-- Pilih kelas terlebih dahulu --'
                      : filteredStudents.length === 0
                        ? 'Tidak ada siswa di kelas ini'
                        : '-- Pilih Siswa --'}
                  </option>
                  {filteredStudents.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} - {st.className}
                    </option>
                  ))}
                </select>
              </div>

              {/* 3. Pilih Kategori Pelanggaran */}
              <div className="space-y-1.5">
                <label
                  htmlFor="tatib-category-select"
                  className="block text-sm font-bold text-[#0b1c30]"
                >
                  Kategori Pelanggaran
                </label>
                <select
                  id="tatib-category-select"
                  value={selectedCategory}
                  onChange={(e) => {
                    setSelectedCategory(e.target.value);
                    setSubmitSuccess(false);
                    setSubmitError(null);
                  }}
                  required
                  className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-[#bcc9c6]/70 bg-white/65 backdrop-blur-sm text-sm font-semibold text-[#0b1c30] focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-[#00685f]"
                >
                  <option value="">-- Pilih Kategori Pelanggaran --</option>
                  {groupedCategories.map(([groupName, items]) => (
                    <optgroup key={groupName} label={groupName}>
                      {items.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              {/* 4. Catatan */}
              <div className="space-y-1.5">
                <label
                  htmlFor="tatib-notes-input"
                  className="block text-sm font-bold text-[#0b1c30]"
                >
                  Catatan
                </label>
                <textarea
                  id="tatib-notes-input"
                  rows={3}
                  maxLength={800}
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value);
                    setSubmitSuccess(false);
                  }}
                  placeholder="Tuliskan kronologi singkat atau keterangan pelanggaran (opsional)..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#bcc9c6]/70 bg-white/65 backdrop-blur-sm text-sm text-[#0b1c30] placeholder:text-[#3d4947]/55 focus:outline-none focus:ring-2 focus:ring-[#00685f] focus:border-[#00685f]"
                />
              </div>

              {/* 5. Tombol Kirim */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting || studentsLoading || classOptions.length === 0}
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#141418] hover:bg-[#27272A] text-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#FFC224] disabled:opacity-50 text-white text-sm font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span className="whitespace-nowrap">
                    {isSubmitting ? 'Mengirim Laporan...' : 'Kirim'}
                  </span>
                </button>
              </div>
            </form>
          </main>
        )}
      </div>
    </div>
  );
}
