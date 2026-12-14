import React from 'react';
import { Check, Users, Layers } from 'lucide-react';

interface RombelScopeToggleProps {
  showAllSchoolStudents: boolean;
  onToggle: (showAll: boolean) => void;
  assignedRombels: string[];
  assignedCount?: number;
  totalSchoolCount?: number;
  compact?: boolean;
  className?: string;
}

export default function RombelScopeToggle({
  showAllSchoolStudents,
  onToggle,
  assignedRombels,
  assignedCount,
  totalSchoolCount,
  compact = false,
  className = '',
}: RombelScopeToggleProps) {
  if (!assignedRombels || assignedRombels.length === 0) return null;

  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 liquid-glass rounded-2xl px-3.5 py-2.5 ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <div className="w-7 h-7 rounded-xl bg-teal-500/12 text-[#00685f] border border-white/70 flex items-center justify-center shrink-0">
          <Layers className="w-3.5 h-3.5" />
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-[#0b1c30] truncate">
            {showAllSchoolStudents
              ? 'Mode Sementara: Semua Siswa Sekolah'
              : `Filter Ampuan Guru BK (${assignedRombels.length} Rombel)`}
          </p>
          <p className="text-[10px] text-[#3d4947] truncate">
            {showAllSchoolStudents
              ? totalSchoolCount !== undefined
                ? `Menampilkan seluruh ${totalSchoolCount} siswa sekolah (reset otomatis saat pindah halaman)`
                : 'Menampilkan semua kelas sementara (reset otomatis saat pindah halaman)'
              : assignedCount !== undefined && totalSchoolCount !== undefined
                ? `${assignedCount} dari total ${totalSchoolCount} siswa sekolah • ${assignedRombels.join(', ')}`
                : `Rombel: ${assignedRombels.join(', ')}`}
          </p>
        </div>
      </div>

      <div className="inline-flex items-center bg-slate-900/5 backdrop-blur-sm border border-white/60 p-1 rounded-xl shrink-0 self-start sm:self-auto">
        <button
          type="button"
          onClick={() => onToggle(false)}
          className={`inline-flex items-center gap-1.5 rounded-lg font-bold transition-all cursor-pointer ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
          } ${
            !showAllSchoolStudents
              ? 'liquid-glass-primary text-white'
              : 'text-[#3d4947] hover:text-[#0b1c30]'
          }`}
        >
          {!showAllSchoolStudents && <Check className="w-3.5 h-3.5 shrink-0" />}
          <span>Hanya Siswa Ampu Saya</span>
        </button>
        <button
          type="button"
          onClick={() => onToggle(true)}
          className={`inline-flex items-center gap-1.5 rounded-lg font-bold transition-all cursor-pointer ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
          } ${
            showAllSchoolStudents
              ? 'bg-[#0b1c30] text-white shadow-xs'
              : 'text-[#3d4947] hover:text-[#0b1c30]'
          }`}
        >
          {showAllSchoolStudents ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Users className="w-3.5 h-3.5 shrink-0" />}
          <span>Semua Siswa Sekolah</span>
        </button>
      </div>
    </div>
  );
}
