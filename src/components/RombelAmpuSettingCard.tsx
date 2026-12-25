import React, { useState, useEffect, useMemo } from 'react';
import { Check, Save, AlertTriangle, CheckSquare, Square, Users, Layers } from 'lucide-react';
import { Counselor, Student } from '../types';
import { buildSchoolRombelOptions, getAssignedRombelList } from '../utils/accessControl';
import { useSchoolCustomClasses } from '../utils/schoolClasses';

interface RombelAmpuSettingCardProps {
  activeCounselor: Counselor;
  students: Student[];
  onSaveAssignedClasses: (nextClasses: string[]) => Promise<void> | void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export default function RombelAmpuSettingCard({
  activeCounselor,
  students,
  onSaveAssignedClasses,
  title = 'Setting Rombel Ampu Guru BK',
  subtitle = 'Centang rombel yang Anda ampu. Semua data siswa tetap tersimpan utuh di database sekolah — filter ini hanya mengatur tampilan kerja Guru BK.',
  compact = false,
}: RombelAmpuSettingCardProps) {
  const { customClasses: schoolCustomClasses } = useSchoolCustomClasses(activeCounselor?.schoolId);
  const rombelOptions = useMemo(
    () => buildSchoolRombelOptions(students, schoolCustomClasses.map((c) => c.label)),
    [students, schoolCustomClasses]
  );

  const [selectedRombels, setSelectedRombels] = useState<string[]>(() =>
    getAssignedRombelList(activeCounselor)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [showEmptyWarning, setShowEmptyWarning] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  useEffect(() => {
    setSelectedRombels(getAssignedRombelList(activeCounselor));
    setShowEmptyWarning(false);
  }, [
    activeCounselor.id,
    activeCounselor.uid,
    JSON.stringify(activeCounselor.assignedClassIds || []),
    JSON.stringify(activeCounselor.assignedRombel || []),
    JSON.stringify(activeCounselor.allowedClasses || []),
  ]);

  const totalSelectedStudents = useMemo(() => {
    const selectedSet = new Set(selectedRombels.map(r => r.toUpperCase()));
    return rombelOptions.reduce((sum, opt) => (selectedSet.has(opt.id) ? sum + opt.count : sum), 0);
  }, [rombelOptions, selectedRombels]);

  const totalAllStudents = useMemo(
    () => rombelOptions.reduce((sum, opt) => sum + opt.count, 0),
    [rombelOptions]
  );

  const toggleRombel = (id: string) => {
    setShowEmptyWarning(false);
    setSavedFeedback(null);
    setSelectedRombels(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const selectGrade = (gradePrefix: string) => {
    setShowEmptyWarning(false);
    setSavedFeedback(null);
    const matches = rombelOptions.filter(opt => opt.id.startsWith(gradePrefix)).map(opt => opt.id);
    const allSelected = matches.length > 0 && matches.every(id => selectedRombels.includes(id));
    if (allSelected) {
      setSelectedRombels(prev => prev.filter(id => !matches.includes(id)));
    } else {
      setSelectedRombels(prev => Array.from(new Set([...prev, ...matches])));
    }
  };

  const handleSelectAll = () => {
    setShowEmptyWarning(false);
    setSavedFeedback(null);
    setSelectedRombels(rombelOptions.map(opt => opt.id));
  };

  const handleClearAll = () => {
    setSavedFeedback(null);
    setSelectedRombels([]);
  };

  const executeSave = async (listToSave: string[]) => {
    setIsSaving(true);
    setSavedFeedback(null);
    try {
      await onSaveAssignedClasses(listToSave);
      setShowEmptyWarning(false);
      setSavedFeedback(
        listToSave.length > 0
          ? `Tersimpan: ${listToSave.length} rombel ampu (${listToSave.join(', ')}).`
          : 'Tersimpan: belum ada rombel ampu dipilih, tampilan Guru BK menampilkan semua siswa sekolah sementara.'
      );
      setTimeout(() => setSavedFeedback(null), 5000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleClickSave = async () => {
    if (selectedRombels.length === 0) {
      setShowEmptyWarning(true);
      return;
    }
    await executeSave(selectedRombels);
  };

  const gradeGroups = useMemo(() => {
    const g7 = rombelOptions.filter(o => o.id.startsWith('7'));
    const g8 = rombelOptions.filter(o => o.id.startsWith('8'));
    const g9 = rombelOptions.filter(o => o.id.startsWith('9'));
    const other = rombelOptions.filter(
      o => !o.id.startsWith('7') && !o.id.startsWith('8') && !o.id.startsWith('9')
    );
    return [
      { label: 'Kelas VII', prefix: '7', items: g7 },
      { label: 'Kelas VIII', prefix: '8', items: g8 },
      { label: 'Kelas IX', prefix: '9', items: g9 },
      ...(other.length > 0 ? [{ label: 'Lainnya', prefix: 'other', items: other }] : []),
    ];
  }, [rombelOptions]);

  return (
    <div className={`liquid-glass rounded-3xl ${compact ? 'p-4' : 'p-5'}`}>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-500/12 text-[#00685f] border border-white/75 flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-[#0b1c30]">{title}</h3>
            <p className="text-xs text-[#3d4947] mt-0.5 leading-relaxed">{subtitle}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/65 text-[#0b1c30] border border-white/80">
                <Users className="w-3.5 h-3.5 text-[#00685f]" />
                {selectedRombels.length > 0
                  ? `${selectedRombels.length} rombel dipilih • ${totalSelectedStudents} dari ${totalAllStudents} siswa`
                  : `0 rombel dipilih (tampilkan semua ${totalAllStudents} siswa)`}
              </span>
              <span className="text-[#3d4947]">
                Akun: <strong className="text-[#0b1c30]">{activeCounselor.name}</strong>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick actions */}
      <div className="flex flex-wrap items-center gap-1.5 mb-4 pb-3 border-b border-white/60">
        {gradeGroups.filter(g => g.prefix !== 'other' && g.items.length > 0).map(g => {
          const allChecked = g.items.every(i => selectedRombels.includes(i.id));
          return (
            <button
              key={g.prefix}
              type="button"
              onClick={() => selectGrade(g.prefix)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                allChecked
                  ? 'liquid-glass-primary text-white'
                  : 'liquid-glass-btn text-[#0b1c30]'
              }`}
            >
              {allChecked ? `✓ Semua ${g.label}` : `+ Semua ${g.label}`}
            </button>
          );
        })}
        <button
          type="button"
          onClick={handleSelectAll}
          className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold liquid-glass-btn text-[#0b1c30] transition-all cursor-pointer"
        >
          Centang Semua ({rombelOptions.length})
        </button>
        <button
          type="button"
          onClick={handleClearAll}
          className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold liquid-glass-btn text-[#3d4947] hover:text-red-700 transition-all cursor-pointer"
        >
          Kosongkan
        </button>
      </div>

      {/* Checklist 20 Rombel grouped by grade */}
      <div className="space-y-4">
        {gradeGroups.map(group => (
          <div key={group.prefix}>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#3d4947] mb-2">
              {group.label} ({group.items.length} Rombel)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
              {group.items.map(opt => {
                const isChecked = selectedRombels.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleRombel(opt.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      isChecked
                        ? 'bg-teal-500/12 border-[#00685f]/60 text-[#0b1c30] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
                        : 'bg-white/55 border-white/80 text-[#3d4947] hover:border-[#00685f]/50 hover:bg-white/80'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-[#00685f] shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-gray-400 shrink-0" />
                      )}
                      <span className="text-xs font-extrabold truncate">{opt.label}</span>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                        isChecked ? 'bg-[#00685f] text-white' : 'bg-white/80 text-[#3d4947] border border-white/80'
                      }`}
                    >
                      {opt.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Inline warning when saving empty selection */}
      {showEmptyWarning && (
        <div className="mt-4 p-3.5 rounded-2xl bg-amber-50/85 backdrop-blur-md border border-amber-300/75 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-extrabold text-amber-900">
                Belum setting rombel ampu, tampilkan semua dulu?
              </p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Jika belum memilih rombel ampu, Dashboard Guru BK akan menampilkan seluruh {totalAllStudents} siswa sekolah sementara sampai rombel dipilih.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowEmptyWarning(false)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white/85 border border-amber-300 text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              Pilih Rombel Dulu
            </button>
            <button
              type="button"
              onClick={() => executeSave([])}
              disabled={isSaving}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-600 text-white hover:bg-amber-700 cursor-pointer disabled:opacity-50"
            >
              {isSaving ? 'Menyimpan...' : 'Ya, Tampilkan Semua Dulu'}
            </button>
          </div>
        </div>
      )}

      {savedFeedback && (
        <div className="mt-4 p-3 rounded-2xl bg-emerald-50/85 backdrop-blur-md border border-emerald-200/80 flex items-center gap-2 text-xs font-bold text-emerald-800">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{savedFeedback}</span>
        </div>
      )}

      {/* Save footer */}
      <div className="mt-4 pt-3 border-t border-white/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <p className="text-[11px] text-[#3d4947]">
          Disimpan ke <span className="font-semibold text-[#0b1c30]">assignedClassIds</span> &amp;{' '}
          <span className="font-semibold text-[#0b1c30]">assignedRombel</span> pada profil Guru BK.
        </p>
        <button
          type="button"
          onClick={handleClickSave}
          disabled={isSaving}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl liquid-glass-primary text-white text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>{isSaving ? 'Menyimpan...' : 'Simpan Rombel Ampu'}</span>
        </button>
      </div>
    </div>
  );
}
