import React, { useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  RefreshCw,
  Lightbulb,
} from 'lucide-react';
import {
  ProtaKetercapaianNarrative,
  ProtaUnexecutedReasonEntry,
  ProtaUnexecutedReasonOption,
} from '../types';
import {
  PROTA_UNEXECUTED_REASONS,
  ProtaKetercapaianReport,
  formatRencanaBulan,
  formatShortRealisasiDate,
  getNextTahunAjaran,
} from '../utils/protaHelpers';

interface EvaluasiProtaSectionProps {
  report: ProtaKetercapaianReport;
  narrative: ProtaKetercapaianNarrative;
  onChangeNarrative: (next: ProtaKetercapaianNarrative) => void;
  onRegenerateNarrative: () => void;
  onSendToNextYearProta: () => void;
  sentToNextYear?: boolean;
  onSaveReasonsOnly?: () => void;
}

export default function EvaluasiProtaSection({
  report,
  narrative,
  onChangeNarrative,
  onRegenerateNarrative,
  onSendToNextYearProta,
  sentToNextYear = false,
}: EvaluasiProtaSectionProps) {
  const [showAllRows, setShowAllRows] = useState(false);
  const nextTa = getNextTahunAjaran(report.tahunAjaran);

  if (!report.hasProtaData) {
    return (
      <div className="bg-[#FFFDF7] border-2 border-dashed border-[#141418] rounded-2xl p-4 text-center space-y-1.5">
        <p className="text-xs font-extrabold text-[#141418]">
          Belum ada daftar layanan Prota TA {report.tahunAjaran}
        </p>
        <p className="text-[11px] font-medium text-[#5C5C66]">
          Susun daftar layanan dari hasil Need Asesmen di menu Program Tahunan (Prota) agar ketercapaian otomatis ditarik ke Evaluasi Program.
        </p>
      </div>
    );
  }

  const updateReason = (
    itemId: string,
    patch: Partial<ProtaUnexecutedReasonEntry>
  ) => {
    const prevEntry = narrative.reasonsByProtaItemId?.[itemId] || {};
    const nextReasons = {
      ...(narrative.reasonsByProtaItemId || {}),
      [itemId]: {
        ...prevEntry,
        ...patch,
        updatedAt: new Date().toISOString(),
      },
    };
    onChangeNarrative({
      ...narrative,
      reasonsByProtaItemId: nextReasons,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-4">
      {/* 1. Ringkasan Ketercapaian Prota */}
      <div className="bg-[#FFFFFF] border-2 border-[#141418] rounded-2xl p-4 shadow-[3px_3px_0_#141418] space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-lg bg-[#EEF3FF] text-[#1843A8] border border-[#2D6BFF]">
              Otomatis dari Prota • TA {report.tahunAjaran}
            </span>
            <h3 className="text-sm font-extrabold text-[#141418] mt-1">
              Ketercapaian Program Berdasarkan Need Asesmen
            </h3>
            <p className="text-[11px] font-medium text-[#5C5C66]">
              Ditarik otomatis dari daftar layanan Prota &amp; catatan Layanan BK riil. Tidak perlu input ulang.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 tabular-nums">
          <div className="bg-[#F4F4F8] border-2 border-[#141418] rounded-xl p-2.5 text-center">
            <div className="text-lg font-black text-[#141418] leading-none">
              {report.total}
            </div>
            <div className="text-[10px] font-bold text-[#5C5C66] mt-1 leading-tight">
              Direncanakan
            </div>
          </div>

          <div className="bg-[#E7FBF0] border-2 border-[#141418] rounded-xl p-2.5 text-center">
            <div className="text-lg font-black text-[#005B36] leading-none">
              {report.terlaksanaCount}
            </div>
            <div className="text-[10px] font-bold text-[#005B36] mt-1 leading-tight">
              Terlaksana ({report.terlaksanaPercent}%)
            </div>
          </div>

          <div className="bg-[#FFF5D6] border-2 border-[#141418] rounded-xl p-2.5 text-center">
            <div className="text-lg font-black text-[#6E5200] leading-none">
              {report.tidakTerlaksanaCount}
            </div>
            <div className="text-[10px] font-bold text-[#6E5200] mt-1 leading-tight">
              Belum ({report.tidakTerlaksanaPercent}%)
            </div>
          </div>
        </div>

        {report.shiftedCount > 0 && (
          <div className="text-[11px] font-semibold text-[#1843A8] bg-[#EEF3FF] border border-[#C7D8FF] rounded-xl px-3 py-2">
            {report.shiftedCount} layanan bergeser dari rencana bulan administratif karena menyesuaikan kondisi lapangan — tetap sah dan dihitung <strong>Terlaksana</strong>.
          </div>
        )}

        {/* Expandable Full Table */}
        <button
          type="button"
          onClick={() => setShowAllRows((v) => !v)}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#FFFDF7] border border-[#D8D4C8] text-[11px] font-extrabold text-[#141418]"
        >
          <span>
            {showAllRows
              ? 'Sembunyikan semua layanan Prota'
              : `Lihat semua ${report.total} layanan dari Prota (rencana vs realisasi)`}
          </span>
          {showAllRows ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
        </button>

        {showAllRows && (
          <div className="space-y-2 pt-1">
            {report.rows.map((r) => (
              <div
                key={r.item.id}
                className="p-2.5 rounded-xl bg-[#FFFDF7] border border-[#D8D4C8] space-y-1 text-[11px]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-[#141418] leading-snug">
                      {r.item.judul}
                    </div>
                    <div className="text-[10px] font-semibold text-[#5C5C66]">
                      {r.item.bidang} • {r.item.kelasSasaran} • {r.item.dasarNeedAsesmen}
                    </div>
                  </div>
                  {r.isExecuted ? (
                    <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-lg bg-[#E7FBF0] text-[#005B36] border border-[#00C875]">
                      <CheckCircle2 className="w-3 h-3" />
                      {r.executionCount}x
                    </span>
                  ) : (
                    <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-lg bg-[#FFF5D6] text-[#6E5200] border border-[#E6B800]">
                      <Clock className="w-3 h-3" />
                      Belum
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] text-[#3F3F48]">
                  <span>
                    <Calendar className="w-3 h-3 inline mr-1 -mt-0.5" />
                    Rencana: <strong>{formatRencanaBulan(r.item.rencanaBulan)}</strong>
                  </span>
                  {r.isExecuted && r.lastDate && (
                    <span className="font-semibold text-[#005B36]">
                      Realisasi: {formatShortRealisasiDate(r.lastDate)}
                      {r.shiftedFromPlan ? ' (geser bulan — sah)' : ''}
                    </span>
                  )}
                </div>
                {r.isExecuted && r.evalCount > 0 && (
                  <div
                    className={`text-[10px] font-extrabold ${
                      r.effectivenessCategory === 'efektif'
                        ? 'text-[#005B36]'
                        : r.effectivenessCategory === 'kurang'
                          ? 'text-[#9B1554]'
                          : 'text-[#8C5C00]'
                    }`}
                  >
                    Evaluasi layanan: {r.evalLabel}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Daftar Layanan Tidak Terlaksana (Urut Kebutuhan Tertinggi + Alasan Opsional) */}
      {report.unexecutedSorted.length > 0 && (
        <div className="bg-[#FFFFFF] border-2 border-[#141418] rounded-2xl p-4 shadow-[3px_3px_0_#141418] space-y-3">
          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#141418]">
              Layanan Belum Terlaksana ({report.unexecutedSorted.length})
            </h4>
            <p className="text-[11px] font-medium text-[#5C5C66] mt-0.5">
              Diurutkan dari persentase need asesmen tertinggi. Alasan bersifat <strong>opsional</strong> — laporan tetap dapat disimpan tanpa mengisi alasan.
            </p>
          </div>

          <div className="space-y-3">
            {report.unexecutedSorted.map((r) => {
              const entry = narrative.reasonsByProtaItemId?.[r.item.id] || {};
              return (
                <div
                  key={r.item.id}
                  className="p-3 rounded-xl bg-[#FFFDF7] border-2 border-[#141418] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-[#141418] leading-snug">
                        {r.item.judul}
                      </div>
                      <div className="text-[10px] font-semibold text-[#5C5C66] mt-0.5">
                        {r.item.bidang} • {r.item.kelasSasaran} • Rencana:{' '}
                        {formatRencanaBulan(r.item.rencanaBulan)}
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] font-extrabold px-2 py-0.5 rounded-lg bg-[#FFF5D6] text-[#6E5200] border border-[#E6B800]">
                      {r.item.dasarNeedAsesmen}
                    </span>
                  </div>

                  {/* Optional 1-choice reason */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-extrabold uppercase text-[#3F3F48]">
                      Alasan singkat (opsional)
                    </label>
                    <select
                      value={entry.reason || ''}
                      onChange={(e) =>
                        updateReason(r.item.id, {
                          reason: e.target.value as ProtaUnexecutedReasonOption | '',
                        })
                      }
                      className="w-full px-2.5 py-2 text-[11px] font-semibold bg-[#FFFFFF] border border-[#141418] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
                    >
                      <option value="">-- Belum dipilih (opsional) --</option>
                      {PROTA_UNEXECUTED_REASONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={entry.note || ''}
                      onChange={(e) =>
                        updateReason(r.item.id, { note: e.target.value })
                      }
                      placeholder="Catatan tambahan singkat (opsional)..."
                      className="w-full px-2.5 py-1.5 text-[11px] font-medium bg-[#FFFFFF] border border-[#C8C4B8] rounded-xl focus:outline-none focus:border-[#141418]"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Sub-bab Otomatis & Editable untuk Laporan Evaluasi Program */}
      <div className="bg-[#FFFFFF] border-2 border-[#141418] rounded-2xl p-4 shadow-[3px_3px_0_#141418] space-y-3">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#141418]">
              Naskah Sub-Bab Laporan
            </h4>
            <p className="text-[11px] font-medium text-[#5C5C66]">
              Disusun otomatis dengan bahasa profesional &amp; adil terhadap dinamika lapangan. Dapat diedit sebelum disimpan/dicetak.
            </p>
          </div>
          <button
            type="button"
            onClick={onRegenerateNarrative}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#EEF3FF] text-[#1843A8] border border-[#2D6BFF] text-[11px] font-extrabold"
          >
            <RefreshCw className="w-3 h-3" />
            Susun Ulang
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-extrabold text-[#141418] mb-1">
              1. Pembahasan
            </label>
            <textarea
              rows={3}
              value={narrative.pembahasan}
              onChange={(e) =>
                onChangeNarrative({
                  ...narrative,
                  pembahasan: e.target.value,
                  updatedAt: new Date().toISOString(),
                })
              }
              className="w-full p-2.5 rounded-xl border border-[#141418] bg-[#FFFDF7] text-[11px] text-[#141418] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-extrabold text-[#141418] mb-1">
              2. Pertimbangan (Perhatian Khusus, Efektivitas &amp; Kekuatan)
            </label>
            <textarea
              rows={4}
              value={narrative.pertimbangan}
              onChange={(e) =>
                onChangeNarrative({
                  ...narrative,
                  pertimbangan: e.target.value,
                  updatedAt: new Date().toISOString(),
                })
              }
              className="w-full p-2.5 rounded-xl border border-[#141418] bg-[#FFFDF7] text-[11px] text-[#141418] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-extrabold text-[#141418] mb-1">
              3. Masukan / Rekomendasi Tahun Berikutnya
            </label>
            <textarea
              rows={4}
              value={narrative.masukanTahunDepan}
              onChange={(e) =>
                onChangeNarrative({
                  ...narrative,
                  masukanTahunDepan: e.target.value,
                  updatedAt: new Date().toISOString(),
                })
              }
              className="w-full p-2.5 rounded-xl border border-[#141418] bg-[#FFFDF7] text-[11px] text-[#141418] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#2D6BFF]"
            />
          </div>
        </div>

        {/* 4. Tombol Jadikan Masukan Prota Tahun Depan */}
        <div className="pt-1">
          <button
            type="button"
            onClick={onSendToNextYearProta}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#FFC224] text-[#141418] text-xs font-extrabold border-2 border-[#141418] shadow-[2px_2px_0_#141418] active:translate-y-0.5 active:shadow-none transition-all"
          >
            <Lightbulb className="w-4 h-4" strokeWidth={2.4} />
            <span>
              {sentToNextYear
                ? `Perbarui Masukan Prota TA ${nextTa}`
                : `Jadikan Masukan Prota Tahun Depan (TA ${nextTa})`}
            </span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.6} />
          </button>
          <p className="text-[10px] font-medium text-[#5C5C66] text-center mt-1.5">
            Menyimpan layanan belum terlaksana &amp; rekomendasi evaluasi sebagai draf pertimbangan di Prota TA {nextTa}. Guru bebas memakai atau mengabaikannya.
          </p>
        </div>
      </div>
    </div>
  );
}
