import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Check,
  Copy,
  HeartHandshake,
  HelpCircle,
  Loader2,
  MessageSquare,
  RefreshCw,
  Scale,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { CaseAiAdvice, CaseAiUrgency, Student, ViolationRecord } from '../types';
import {
  buildCaseFingerprint,
  isAdviceStale,
  requestCaseAiAdvice,
} from '../utils/caseAiAdvisor';
import { showToast } from '../utils/toast';

interface CaseAiAdvisorCardProps {
  violation: ViolationRecord;
  allViolations: ViolationRecord[];
  student?: Student | null;
  schoolId?: string;
  onSaveAdvice: (violationId: string, advice: CaseAiAdvice) => void;
  compact?: boolean;
}

const URGENCY_STYLES: Record<CaseAiUrgency, string> = {
  Rendah: 'bg-[#E7FBF0] text-[#05603A] border-[#141418]',
  Sedang: 'bg-[#FFF3CC] text-[#7A5300] border-[#141418]',
  Tinggi: 'bg-[#FFE5E0] text-[#B42318] border-[#141418]',
  Darurat: 'bg-[#B42318] text-white border-[#141418]',
};

const DOMAIN_STYLES: Record<string, string> = {
  'Wali Kelas': 'bg-[#E8F0FF] text-[#143B9E] border-[#141418]',
  'Guru BK': 'bg-[#E6F4F1] text-[#005049] border-[#141418]',
  'Kolaborasi Wali Kelas dan Guru BK': 'bg-[#F3E8FF] text-[#6B21A8] border-[#141418]',
  'Rujuk Pihak Lain': 'bg-[#FFE5E0] text-[#9A1B12] border-[#141418]',
};

function formatAdviceTime(iso?: string): string {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function CaseAiAdvisorCard({
  violation,
  allViolations,
  student,
  schoolId,
  onSaveAdvice,
  compact = false,
}: CaseAiAdvisorCardProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedMsg, setCopiedMsg] = useState(false);

  const savedAdvice = violation.aiCaseAdvice || null;

  const currentFingerprint = useMemo(
    () => buildCaseFingerprint(violation, allViolations, student, schoolId),
    [violation, allViolations, student, schoolId]
  );

  const isStale = useMemo(
    () => isAdviceStale(savedAdvice, currentFingerprint),
    [savedAdvice, currentFingerprint]
  );

  const handleRequestAdvice = async () => {
    if (isLoading) return;
    setIsLoading(true);
    setErrorMsg('');
    try {
      const advice = await requestCaseAiAdvice(violation, allViolations, student, schoolId);
      onSaveAdvice(violation.id, advice);
      showToast('Saran Asisten AI berhasil dibuat dan disimpan pada kasus ini.', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Gagal menganalisis kasus saat ini. Silakan coba lagi.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyWaliMessage = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(true);
      showToast('Pesan untuk wali kelas berhasil disalin.', 'success');
      setTimeout(() => setCopiedMsg(false), 2200);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedMsg(true);
      showToast('Pesan untuk wali kelas berhasil disalin.', 'success');
      setTimeout(() => setCopiedMsg(false), 2200);
    }
  };

  // State 1: Belum ada saran tersimpan — TANPA lencana urgensi atau ranah penanganan
  if (!savedAdvice) {
    return (
      <div className="space-y-2 pt-2 border-t border-[#141418]/15">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <button
            type="button"
            disabled={isLoading}
            onClick={handleRequestAdvice}
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[10px] border-[1.6px] border-[#141418] text-[11.5px] font-extrabold transition-all cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed ${
              isLoading
                ? 'bg-[#ECEAE2] text-[#141418]'
                : 'bg-[#FFC224] hover:bg-[#f2b316] text-[#141418] shadow-[2px_2px_0px_#141418]'
            }`}
          >
            {isLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>Sedang menganalisis kasus</span>
              </>
            ) : (
              <>
                <BrainCircuit className="w-3.5 h-3.5 shrink-0" />
                <span>Minta Saran AI</span>
              </>
            )}
          </button>

          <span className="text-[10px] font-semibold text-[#52525B] inline-flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-[#00685f] shrink-0" />
            <span>Privasi terjaga: hanya inisial &amp; kelas dikirim</span>
          </span>
        </div>

        {errorMsg && (
          <div className="rounded-[10px] bg-[#FFE5E0] border-[1.4px] border-[#B42318] px-3 py-2 text-[11px] font-semibold text-[#7A1B14]">
            {errorMsg}
          </div>
        )}
      </div>
    );
  }

  const urgencyClass = URGENCY_STYLES[savedAdvice.urgensi] || URGENCY_STYLES.Sedang;
  const domainClass = DOMAIN_STYLES[savedAdvice.ranahPenanganan] || DOMAIN_STYLES['Guru BK'];
  const rp = savedAdvice.rekomendasiPenanganan;
  const isWaliKelas = savedAdvice.ranahPenanganan === 'Wali Kelas';
  const isRujukLain = savedAdvice.ranahPenanganan === 'Rujuk Pihak Lain';
  const isBkOrCollab =
    savedAdvice.ranahPenanganan === 'Guru BK' ||
    savedAdvice.ranahPenanganan === 'Kolaborasi Wali Kelas dan Guru BK';

  return (
    <div
      className={`rounded-[14px] bg-white border-[1.8px] border-[#141418] shadow-[3px_3px_0px_#141418] overflow-hidden ${
        compact ? 'mt-2' : 'mt-3'
      }`}
    >
      {/* Header Kartu — Flat Neo-Swiss White + Yellow + Black */}
      <div className="px-3.5 py-2.5 bg-[#FAF9F5] border-b-[1.6px] border-[#141418] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-[8px] bg-[#FFC224] border-[1.5px] border-[#141418] flex items-center justify-center shrink-0">
            <BrainCircuit className="w-4 h-4 text-[#141418]" />
          </div>
          <div className="min-w-0">
            <h4 className="font-display text-[12.5px] font-extrabold text-[#141418] leading-tight">
              Saran Asisten AI
            </h4>
            <p className="text-[10px] font-semibold text-[#52525B] leading-tight">
              {formatAdviceTime(savedAdvice.generatedAt)
                ? `Tersimpan ${formatAdviceTime(savedAdvice.generatedAt)} · `
                : ''}
              Keputusan akhir tetap oleh Guru BK
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] bg-white border border-[#141418]/40 text-[9.5px] font-mono font-bold text-[#3F3F46]">
          <ShieldCheck className="w-3 h-3 text-[#00685f]" />
          <span>Anonim</span>
        </span>
      </div>

      {/* Peringatan Data Berubah & Tombol Minta Saran Ulang */}
      {isStale && (
        <div className="px-3.5 py-2.5 bg-[#FFF3CC] border-b-[1.6px] border-[#141418] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#7A5300]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Data berubah sejak saran terakhir</span>
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={handleRequestAdvice}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[9px] bg-[#141418] text-white border-[1.4px] border-[#141418] text-[10.5px] font-extrabold cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Sedang menganalisis kasus</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-3 h-3" />
                <span>Minta Saran Ulang</span>
              </>
            )}
          </button>
        </div>
      )}

      {isLoading && !isStale && (
        <div className="px-3.5 py-2 bg-[#ECEAE2] border-b border-[#141418]/20 flex items-center gap-2 text-[11px] font-bold text-[#141418]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Sedang menganalisis kasus</span>
        </div>
      )}

      {errorMsg && (
        <div className="mx-3.5 mt-3 rounded-[10px] bg-[#FFE5E0] border-[1.4px] border-[#B42318] px-3 py-2 text-[11px] font-semibold text-[#7A1B14]">
          {errorMsg}
        </div>
      )}

      {/* Isi Kartu Saran */}
      <div className="p-3.5 space-y-3 text-[11.5px] text-[#141418]">
        {/* Tingkat Urgensi & Ranah Penanganan */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center gap-1">
            <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B]">
              Urgensi:
            </span>
            <span
              className={`px-2 py-0.5 rounded-full border-[1.4px] font-mono text-[10px] font-extrabold uppercase ${urgencyClass}`}
            >
              {savedAdvice.urgensi}
            </span>
          </div>
          <div className="inline-flex items-center gap-1">
            <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B]">
              Ranah:
            </span>
            <span
              className={`px-2 py-0.5 rounded-full border-[1.4px] font-mono text-[10px] font-extrabold ${domainClass}`}
            >
              {savedAdvice.ranahPenanganan}
            </span>
          </div>
        </div>

        {/* Alasan Singkat */}
        <div className="rounded-[10px] bg-[#FAF9F5] border border-[#141418]/20 p-2.5 space-y-0.5">
          <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B]">
            Alasan Singkat
          </p>
          <p className="text-[11.5px] font-medium text-[#141418] leading-relaxed">
            {savedAdvice.alasanSingkat}
          </p>
        </div>

        {/* Rekomendasi Penanganan */}
        <div className="rounded-[10px] bg-[#F8FAF9] border-[1.4px] border-[#00685f]/35 p-2.5 space-y-2">
          <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#005049] flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5" />
            <span>Rekomendasi Penanganan</span>
          </p>

          {isBkOrCollab && (
            <div className="space-y-1.5">
              {rp.jenisLayanan && (
                <div>
                  <span className="text-[10px] font-bold text-[#52525B] block">
                    Layanan BK yang Disarankan:
                  </span>
                  <span className="inline-block mt-0.5 px-2.5 py-0.5 rounded-[8px] bg-[#00685f] text-white text-[11px] font-extrabold capitalize">
                    {rp.jenisLayanan}
                  </span>
                </div>
              )}
              {rp.alasanLayanan && (
                <p className="text-[11.5px] leading-relaxed text-[#141418]">
                  <strong className="font-extrabold">Mengapa layanan ini: </strong>
                  {rp.alasanLayanan}
                </p>
              )}
            </div>
          )}

          {isWaliKelas && rp.pesanWaliKelas && (
            <div className="rounded-[10px] bg-white border-[1.4px] border-[#141418]/30 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-extrabold text-[#143B9E] inline-flex items-center gap-1">
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Pesan Siap Kirim untuk Wali Kelas</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyWaliMessage(rp.pesanWaliKelas || '')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-[7px] bg-[#E8F0FF] text-[#143B9E] border border-[#143B9E]/30 text-[10px] font-extrabold cursor-pointer"
                >
                  {copiedMsg ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedMsg ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
              <p className="text-[11px] text-[#141418] whitespace-pre-wrap leading-relaxed">
                {rp.pesanWaliKelas}
              </p>
              {rp.batasWaktuLapor && (
                <p className="text-[10.5px] font-bold text-[#7A5300]">
                  Batas waktu lapor kembali ke BK: {rp.batasWaktuLapor}
                </p>
              )}
            </div>
          )}

          {isRujukLain && (
            <div className="space-y-1">
              {rp.pihakRujukan && (
                <p className="text-[11.5px] leading-relaxed">
                  <strong className="font-extrabold text-[#9A1B12]">Pihak Rujukan: </strong>
                  {rp.pihakRujukan}
                </p>
              )}
              {rp.alasanRujukan && (
                <p className="text-[11.5px] leading-relaxed">
                  <strong className="font-extrabold">Alasan Rujukan: </strong>
                  {rp.alasanRujukan}
                </p>
              )}
            </div>
          )}

          <div className="space-y-1 pt-1 border-t border-[#00685f]/15">
            <p className="text-[11.5px] leading-relaxed">
              <strong className="font-extrabold">Langkah Pertama: </strong>
              {rp.langkahPertama}
            </p>
            <p className="text-[11.5px] leading-relaxed">
              <strong className="font-extrabold">Target Tindak Lanjut: </strong>
              {rp.targetTindakLanjut}
            </p>
          </div>
        </div>

        {/* Bagian Konsekuensi Edukatif (KHUSUS pelanggaran) ATAU Pendampingan (NON-pelanggaran) */}
        {savedAdvice.isPelanggaranTataTertib && savedAdvice.konsekuensiEdukatif ? (
          <div className="rounded-[10px] bg-[#FFFDF2] border-[1.4px] border-[#141418]/30 p-2.5 space-y-1.5">
            <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#7A5300] flex items-center gap-1">
              <Scale className="w-3.5 h-3.5" />
              <span>Rekomendasi Konsekuensi Edukatif</span>
            </p>
            <p className="text-[11.5px] font-extrabold text-[#141418]">
              Tingkat: {savedAdvice.konsekuensiEdukatif.tingkat}
            </p>
            <p className="text-[11.5px] leading-relaxed text-[#141418]">
              <strong className="font-extrabold">Alasan: </strong>
              {savedAdvice.konsekuensiEdukatif.alasan}
            </p>
            <p className="text-[11.5px] leading-relaxed text-[#141418]">
              <strong className="font-extrabold">Tindakan Relevan: </strong>
              {savedAdvice.konsekuensiEdukatif.tindakan}
            </p>
            {savedAdvice.konsekuensiEdukatif.acuanTataTertib && (
              <p className="text-[10.5px] font-semibold text-[#3F3F46] bg-white border border-[#141418]/15 rounded-[8px] px-2 py-1">
                Acuan Tata Tertib Sekolah: {savedAdvice.konsekuensiEdukatif.acuanTataTertib}
              </p>
            )}
            {savedAdvice.konsekuensiEdukatif.catatanKepalaSekolah && (
              <p className="text-[10.5px] font-semibold text-[#7A1B14] bg-[#FFE5E0] border border-[#B42318]/40 rounded-[8px] px-2 py-1">
                Bahan Pertimbangan Kepala Sekolah (bukan rekomendasi AI):{' '}
                {savedAdvice.konsekuensiEdukatif.catatanKepalaSekolah}
              </p>
            )}
          </div>
        ) : savedAdvice.pendampingan ? (
          <div className="rounded-[10px] bg-[#E8F0FF]/55 border-[1.4px] border-[#143B9E]/30 p-2.5 space-y-1.5">
            <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#143B9E] flex items-center gap-1">
              <HeartHandshake className="w-3.5 h-3.5" />
              <span>Rekomendasi Pendampingan</span>
            </p>
            <p className="text-[11.5px] font-extrabold text-[#141418]">
              Fokus: {savedAdvice.pendampingan.fokus}
            </p>
            {savedAdvice.pendampingan.langkah.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] leading-relaxed text-[#141418]">
                {savedAdvice.pendampingan.langkah.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ul>
            )}
            <p className="text-[11px] leading-relaxed text-[#3F3F46]">
              <strong className="font-extrabold text-[#141418]">Peran Pendukung: </strong>
              {savedAdvice.pendampingan.peranPendukung}
            </p>
          </div>
        ) : null}

        {/* Pertanyaan Pendalaman */}
        {savedAdvice.pertanyaanPendalaman.length > 0 && (
          <div className="rounded-[10px] bg-[#FAF9F5] border border-[#141418]/20 p-2.5 space-y-1.5">
            <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B] flex items-center gap-1">
              <HelpCircle className="w-3.5 h-3.5 text-[#00685f]" />
              <span>Pertanyaan Pendalaman untuk Siswa</span>
            </p>
            <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed text-[#141418]">
              {savedAdvice.pertanyaanPendalaman.map((q, idx) => (
                <li key={idx}>{q}</li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
