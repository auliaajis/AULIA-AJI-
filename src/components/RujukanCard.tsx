import React from 'react';
import { ViolationRecord } from '../types';
import { Clock, MapPin, UserCheck, ArrowRight, FileText, CheckCircle2 } from 'lucide-react';
import { formatCardDateTime } from '../utils/dateFormatter';
import { isPiketReferralViolation } from './CatatPelanggaranForm';
import {
  getRujukanCategoryLabel,
  getRujukanItemStatus,
  getRujukanPiketNotes,
  getRujukanReporterName,
  getRujukanSpecificBehaviors,
} from '../utils/rujukanHelper';

interface RujukanCardProps {
  violation: ViolationRecord;
  onTindakLanjuti: (violation: ViolationRecord) => void;
  onQuickComplete?: (violation: ViolationRecord) => void;
  onOpenProfile?: (studentIdOrName: string) => void;
  compact?: boolean;
  footerSlot?: React.ReactNode;
}

const CATEGORY_BADGE_MAP: Record<string, string> = {
  Perundungan: 'bg-[#FFE5E0] text-[#B42318] border-[#141418]',
  'Kekerasan Fisik': 'bg-[#FFE5E0] text-[#9B1C26] border-[#141418]',
  'Kekerasan Seksual': 'bg-[#EEF3FF] text-[#141418] border-[#141418]',
  Diskriminasi: 'bg-[#FFF0E5] text-[#9A3412] border-[#141418]',
  Kedisiplinan: 'bg-[#FFF3CC] text-[#7A5300] border-[#141418]',
  'Integritas Akademik': 'bg-[#E6F4FF] text-[#0B4A6F] border-[#141418]',
};

export default function RujukanCard({
  violation,
  onTindakLanjuti,
  onQuickComplete,
  onOpenProfile,
  compact = false,
  footerSlot,
}: RujukanCardProps) {
  const status = getRujukanItemStatus(violation);
  const categoryLabel = getRujukanCategoryLabel(violation);
  const behaviors = getRujukanSpecificBehaviors(violation);
  const reporter = getRujukanReporterName(violation);
  const isPiket = isPiketReferralViolation(violation);
  const notes = getRujukanPiketNotes(violation);
  const lokasi = String(violation.location || '').trim() || 'Lingkungan Sekolah';
  const waktu = formatCardDateTime(violation.date, violation.time);

  const statusBadgeClass =
    status === 'Baru'
      ? 'bg-[#FFE5E0] text-[#B42318] border-[#141418]'
      : status === 'Sudah Ditindaklanjuti'
      ? 'bg-[#FFF3CC] text-[#7A5300] border-[#141418]'
      : 'bg-[#E7FBF0] text-[#05603A] border-[#141418]';

  const statusDotClass =
    status === 'Baru'
      ? 'bg-[#B42318]'
      : status === 'Sudah Ditindaklanjuti'
      ? 'bg-[#B57B00]'
      : 'bg-[#05603A]';

  const categoryClass =
    CATEGORY_BADGE_MAP[categoryLabel] || 'bg-[#ECEAE2] text-[#141418] border-[#141418]';

  return (
    <div className="bg-[#FFFDF6] border-2 border-[#141418] rounded-2xl p-4 sm:p-4.5 shadow-[2px_2px_0px_#141418] transition-all space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
      <div className="min-w-0 flex-1 space-y-2">
        {/* Baris 1: Nama Siswa + Kelas + Status */}
        <div className="flex flex-wrap items-center gap-2">
          {onOpenProfile ? (
            <button
              type="button"
              onClick={() => onOpenProfile(violation.studentId || violation.studentName)}
              className="text-sm sm:text-base font-extrabold text-[#141418] hover:underline cursor-pointer text-left"
              title="Lihat Profil Siswa"
            >
              {violation.studentName || 'Siswa'}
            </button>
          ) : (
            <h3 className="text-sm sm:text-base font-extrabold text-[#141418]">
              {violation.studentName || 'Siswa'}
            </h3>
          )}

          <span className="px-2 py-0.5 rounded-lg bg-[#FFF4CC] text-[#141418] border-[1.4px] border-[#141418] text-[11px] font-extrabold">
            Kelas {violation.studentClass || '-'}
          </span>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border-[1.4px] text-[11px] font-extrabold ${statusBadgeClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
            <span>{status}</span>
          </span>

          {!isPiket && (
            <span className="px-2 py-0.5 rounded-lg bg-[#ECEAE2] text-[#3F3F46] border-[1.2px] border-[#141418]/40 text-[10px] font-bold">
              Data Lama
            </span>
          )}
        </div>

        {/* Baris 2: Kategori + Perilaku Spesifik Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`px-2.5 py-1 rounded-xl border-[1.4px] text-[11px] font-extrabold ${categoryClass}`}
          >
            {categoryLabel}
          </span>
          {behaviors.map((chip, idx) => (
            <span
              key={`${chip}-${idx}`}
              className="px-2.5 py-1 rounded-xl bg-[#FAF9F5] text-[#141418] border-[1.2px] border-[#141418]/30 text-[11px] font-semibold"
            >
              {chip}
            </span>
          ))}
        </div>

        {/* Catatan Singkat jika ada dan tidak compact */}
        {!compact && notes !== '-' && (
          <p className="text-xs text-[#3F3F46] bg-[#FAF9F5] border-[1.4px] border-[#141418]/20 rounded-xl px-3 py-1.5 line-clamp-2 flex items-start gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[#52525B] shrink-0 mt-0.5" />
            <span>{notes}</span>
          </p>
        )}

        {/* Baris 3: Dilaporkan oleh + Waktu + Lokasi */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52525B]">
          <span className="inline-flex items-center gap-1 font-bold text-[#141418]">
            <UserCheck className="w-3.5 h-3.5 text-[#141418]" />
            <span>Dilaporkan oleh {reporter}</span>
          </span>
          <span className="text-[#141418]/30">•</span>
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-[#141418]" />
            <span>{waktu}</span>
          </span>
          <span className="text-[#141418]/30">•</span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-[#141418]" />
            <span>{lokasi}</span>
          </span>
        </div>
      </div>

      {/* Tombol Aksi: 1-tap Selesai + Tindak Lanjuti */}
      <div className="flex flex-wrap sm:flex-nowrap items-center sm:justify-end gap-2 shrink-0">
        {status !== 'Selesai' && onQuickComplete && (
          <button
            type="button"
            onClick={() => onQuickComplete(violation)}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#E7FBF0] hover:bg-[#CCF5DE] text-[#05603A] border-[1.6px] border-[#141418] shadow-[1.5px_1.5px_0px_#141418] text-xs sm:text-sm font-extrabold transition-all cursor-pointer active:scale-98"
            title="Tandai kasus ini selesai dalam 1 ketukan"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Selesai</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onTindakLanjuti(violation)}
          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border-[1.6px] border-[#141418] shadow-[1.5px_1.5px_0px_#141418] text-xs sm:text-sm font-extrabold transition-all cursor-pointer active:scale-98 ${
            status === 'Selesai'
              ? 'bg-[#FAF9F5] hover:bg-[#FFF4CC] text-[#141418]'
              : 'bg-[#FFC224] hover:bg-[#FFB700] text-[#141418]'
          }`}
        >
          <span>{status === 'Selesai' ? 'Lihat / Tindak' : 'Tindak Lanjuti'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
      </div>
      {footerSlot}
    </div>
  );
}
