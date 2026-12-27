import React, { useState } from 'react';
import {
  X,
  Printer,
  FileText,
  Calendar,
  Clock,
  User,
  Users,
  CheckCircle2,
  Clock3,
  XCircle,
  ExternalLink,
  Edit,
  Trash2,
  ArrowRight,
  ShieldCheck,
  HeartHandshake,
  Sparkles,
  BookOpen,
  Share2,
  FileCheck,
  FileSpreadsheet,
  AlertCircle,
  Download,
  ClipboardCheck
} from 'lucide-react';
import { CounselingService, ProgramEvaluation } from '../types';
import { getPilarBadge, getComponentColorConfig } from '../utils/bkKomprehensif';
import { getServicePihakTerkait, isTanpaSiswaService } from '../utils/serviceTargetHelper';
import { exportSingleServiceToIcs } from '../utils/calendarSync';
import {
  downloadServicePDF,
  downloadCommitmentLetterPDF,
  downloadBeritaAcaraLayananPDF,
  generateAndUploadLayananPdf
} from '../utils/pdfGenerator';

import { formatCardDate, formatCardTime, formatCardDateTime } from '../utils/dateFormatter';

interface LayananDetailModalProps {
  service: CounselingService | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (service: CounselingService) => void;
  onDelete: (serviceId: string) => void;
  onUpdateStatus?: (serviceId: string, status: 'Terjadwal' | 'Selesai' | 'Dibatalkan') => void;
  onScheduleFollowUp?: (service: CounselingService) => void;
  evaluation?: ProgramEvaluation | null;
  onEvaluateService?: (service: CounselingService) => void;
}

export default function LayananDetailModal({
  service,
  isOpen,
  onClose,
  onEdit,
  onDelete,
  onUpdateStatus,
  onScheduleFollowUp,
  evaluation,
  onEvaluateService,
}: LayananDetailModalProps) {
  const [activeTab, setActiveTab] = useState<'detail' | 'spesifikasi' | 'dokumentasi'>('detail');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [servicePdfUrl, setServicePdfUrl] = useState<string | undefined>(service?.pdfUrl);
  const [driveUploadFailed, setDriveUploadFailed] = useState(false);

  React.useEffect(() => {
    if (service) {
      setServicePdfUrl(service.pdfUrl);
      setDriveUploadFailed(false);
    }
  }, [service]);

  if (!isOpen || !service) return null;

  const pilar = getPilarBadge(service.bkComponent || service.serviceType);
  const colorCfg = getComponentColorConfig(service.bkComponent || service.serviceType);

  const handleGenerateLayanan = async () => {
    setIsExporting(true);
    setDriveUploadFailed(false);
    try {
      const res = await generateAndUploadLayananPdf(service);
      if (res.success && res.pdfUrl) {
        setServicePdfUrl(res.pdfUrl);
        setDriveUploadFailed(false);
      } else if (res.isDriveFailed) {
        setDriveUploadFailed(true);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintService = () => {
    handleGenerateLayanan();
  };

  const handlePrintCommitment = () => {
    setIsExporting(true);
    try {
      downloadCommitmentLetterPDF(service);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintBeritaAcara = () => {
    setIsExporting(true);
    try {
      downloadBeritaAcaraLayananPDF(service);
    } finally {
      setIsExporting(false);
    }
  };

  const specificDetails = service.specificDetails;
  const hasSpecificDetails =
    specificDetails &&
    Object.values(specificDetails).some((val) => typeof val === 'string' && val.trim().length > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141418]/65 backdrop-blur-[2px] p-2.5"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-[20px] w-full max-w-[392px] max-h-[88dvh] flex flex-col overflow-hidden border-[2px] border-[#141418] shadow-[4px_4px_0px_#141418]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Ribbon */}
        <div className="bg-[#FAF9F5] border-b-[1.8px] border-[#141418] px-4 py-3 flex items-start justify-between gap-2.5 shrink-0">
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
              <span className="inline-flex items-center px-2 py-0.5 rounded-[7px] font-mono text-[9.5px] font-bold uppercase bg-[#141418] text-white border border-[#141418]">
                {pilar.pilar} • {pilar.name}
              </span>
              {service.bidangBimbingan && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-[7px] font-mono text-[9.5px] font-bold uppercase border border-[#141418] bg-[#E7FBF0] text-[#05603A]">
                  {service.bidangBimbingan.includes('Non-Bidang')
                    ? 'Non-Bidang'
                    : service.bidangBimbingan}
                </span>
              )}
              {service.targetType && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-[7px] font-mono text-[9.5px] font-bold bg-[#ECEAE2] text-[#141418] border border-[#141418]">
                  {service.targetType}
                </span>
              )}
            </div>
            <h2 className="font-display text-[16px] font-extrabold text-[#141418] leading-snug">
              {service.serviceType}
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-[#52525B] mt-1.5">
              <span className="flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-[#141418]" />
                {formatCardDate(service.date)}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#141418]" />
                {formatCardTime(service.startTime)}
              </span>
              {service.counselorName && (
                <span className="flex items-center gap-1 truncate max-w-[180px]">
                  <User className="w-3.5 h-3.5 text-[#141418] shrink-0" />
                  <span className="truncate">{service.counselorName}</span>
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-[10px] bg-white border-[1.6px] border-[#141418] text-[#141418] flex items-center justify-center shrink-0 cursor-pointer"
            title="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Quick Bar */}
        <div className="px-4 py-2.5 bg-[#ECEAE2] border-b-[1.8px] border-[#141418] space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-bold uppercase text-[#3F3F46]">
              Status Sesi
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-mono text-[10px] font-bold uppercase border-[1.5px] border-[#141418] ${
                service.status === 'Selesai'
                  ? 'bg-[#E7FBF0] text-[#05603A]'
                  : service.status === 'Dibatalkan'
                  ? 'bg-[#FFE5E0] text-[#B42318]'
                  : 'bg-[#FFF3CC] text-[#7A5300]'
              }`}
            >
              {service.status === 'Selesai' && <CheckCircle2 className="w-3 h-3" />}
              {service.status === 'Terjadwal' && <Clock3 className="w-3 h-3" />}
              {service.status === 'Dibatalkan' && <XCircle className="w-3 h-3" />}
              {service.status}
            </span>
          </div>

          {onUpdateStatus && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {service.status !== 'Selesai' && (
                <button
                  type="button"
                  onClick={() => onUpdateStatus(service.id, 'Selesai')}
                  className="px-2.5 py-1 text-[10.5px] font-extrabold bg-[#00C875] text-[#141418] rounded-[9px] border-[1.5px] border-[#141418] cursor-pointer"
                >
                  ✓ Selesai
                </button>
              )}
              {service.status !== 'Terjadwal' && (
                <button
                  type="button"
                  onClick={() => onUpdateStatus(service.id, 'Terjadwal')}
                  className="px-2.5 py-1 text-[10.5px] font-extrabold bg-[#FFC224] text-[#141418] rounded-[9px] border-[1.5px] border-[#141418] cursor-pointer"
                >
                  ⏱ Jadwalkan Ulang
                </button>
              )}
              {service.status !== 'Dibatalkan' && (
                <button
                  type="button"
                  onClick={() => onUpdateStatus(service.id, 'Dibatalkan')}
                  className="px-2.5 py-1 text-[10.5px] font-extrabold bg-white text-[#B42318] rounded-[9px] border-[1.5px] border-[#141418] cursor-pointer"
                >
                  Batalkan
                </button>
              )}
            </div>
          )}
        </div>

        {/* Navigation Sub-Tabs */}
        <div className="px-3 py-2 bg-white border-b-[1.8px] border-[#141418] flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('detail')}
            className={`flex-1 py-1.5 px-2 rounded-[10px] border-[1.5px] text-[11px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'detail'
                ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                : 'bg-[#FAF9F5] text-[#52525B] border-transparent hover:border-[#141418]/30'
            }`}
          >
            Ringkasan
          </button>
          {hasSpecificDetails && (
            <button
              type="button"
              onClick={() => setActiveTab('spesifikasi')}
              className={`flex-1 py-1.5 px-2 rounded-[10px] border-[1.5px] text-[11px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'spesifikasi'
                  ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                  : 'bg-[#FAF9F5] text-[#52525B] border-transparent hover:border-[#141418]/30'
              }`}
            >
              Parameter
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('dokumentasi')}
            className={`flex-1 py-1.5 px-2 rounded-[10px] border-[1.5px] text-[11px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'dokumentasi'
                ? 'bg-[#FFC224] text-[#141418] border-[#141418] shadow-[2px_2px_0px_#141418]'
                : 'bg-[#FAF9F5] text-[#52525B] border-transparent hover:border-[#141418]/30'
            }`}
          >
            Dokumen &amp; PDF
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-3.5 overflow-y-auto flex-1 space-y-3 bg-[#FAF9F5]">
          {activeTab === 'detail' && (
            <>
              {/* Evaluation Score Badge (if already evaluated) */}
              {evaluation && (
                <div className="p-3 rounded-[14px] bg-[#FFF8E6] border-[1.6px] border-[#141418] flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#7A5300] block">
                      Evaluasi Layanan Tersimpan
                    </span>
                    <p className="text-[12px] font-extrabold text-[#141418]">
                      Skor {(evaluation.scores6?.rataRata ?? evaluation.nilai ?? 0).toFixed(1)} / 5
                      {evaluation.scores6?.kategori ? ` • ${evaluation.scores6.kategori}` : ''}
                    </p>
                  </div>
                  {onEvaluateService && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onEvaluateService(service);
                      }}
                      className="px-2.5 py-1 rounded-[8px] bg-[#FFC224] border-[1.4px] border-[#141418] text-[10.5px] font-extrabold text-[#141418] cursor-pointer shrink-0"
                    >
                      Ubah Nilai
                    </button>
                  )}
                </div>
              )}

              {/* Sasaran: Peserta Didik / Pihak Terkait (Tanpa Siswa) */}
              {isTanpaSiswaService(service) ? (
                <div className="bg-white rounded-[14px] p-3 border-[1.6px] border-[#141418] space-y-2.5">
                  <div>
                    <div className="flex items-center gap-1.5 mb-1">
                      <Users className="w-3.5 h-3.5 text-[#141418]" />
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#141418]">
                        Pihak Terkait
                      </span>
                    </div>
                    <p className="text-[12.5px] font-bold text-[#141418]">
                      {getServicePihakTerkait(service) || '-'}
                    </p>
                  </div>
                  {(service.students || []).length > 0 && (
                    <div className="pt-2 border-t border-[#141418]/12 space-y-1.5">
                      <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B] block">
                        Siswa Terkait (Opsional • {service.students.length})
                      </span>
                      {service.students.map((st) => (
                        <div
                          key={st.id || st.nisn || st.nis}
                          className="flex items-center gap-2 bg-[#FAF9F5] px-2.5 py-1.5 rounded-[10px] border border-[#141418]/20 text-[12px]"
                        >
                          <div className="w-6 h-6 rounded-[7px] bg-[#FFC224] border border-[#141418] text-[#141418] flex items-center justify-center font-extrabold text-[10px] shrink-0">
                            {st.name?.charAt(0) || 'S'}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-[#141418] truncate">{st.name}</div>
                            <div className="font-mono text-[9.5px] text-[#52525B]">
                              Kelas {st.class} • NISN: {st.nisn || st.nis || '-'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-white rounded-[14px] p-3 border-[1.6px] border-[#141418]">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Users className="w-3.5 h-3.5 text-[#141418]" />
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#141418]">
                      Peserta Didik ({service.students?.length || 0})
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {(service.students || []).map((st) => (
                      <div
                        key={st.id || st.nisn || st.nis}
                        className="flex items-center gap-2 bg-[#FAF9F5] px-2.5 py-1.5 rounded-[10px] border border-[#141418]/20 text-[12px]"
                      >
                        <div className="w-6 h-6 rounded-[7px] bg-[#FFC224] border border-[#141418] text-[#141418] flex items-center justify-center font-extrabold text-[10px] shrink-0">
                          {st.name?.charAt(0) || 'S'}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-[#141418] truncate">{st.name}</div>
                          <div className="font-mono text-[9.5px] text-[#52525B]">
                            Kelas {st.class} • NISN: {st.nisn || st.nis || '-'}
                          </div>
                        </div>
                      </div>
                    ))}
                    {(!service.students || service.students.length === 0) && (
                      <span className="text-[11.5px] text-[#52525B] italic">
                        -
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Tujuan & Materi/Topik Layanan */}
              <div className="grid grid-cols-1 gap-2.5">
                <div className="bg-white border-[1.6px] border-[#141418] rounded-[14px] p-3">
                  <label className="block font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B] mb-1">
                    Tujuan Layanan
                  </label>
                  <p className="text-[12.5px] font-bold text-[#141418] leading-relaxed">
                    {service.specificDetails?.blokB?.tujuanLayanan ||
                      service.focusIssue ||
                      'Pemahaman, pengentasan masalah & pengembangan diri peserta didik'}
                  </p>
                </div>

                <div className="bg-white border-[1.6px] border-[#141418] rounded-[14px] p-3">
                  <label className="block font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B] mb-1">
                    Materi / Topik / Pokok Bahasan
                  </label>
                  <p className="text-[12.5px] font-bold text-[#141418] leading-relaxed">
                    {service.specificDetails?.klasikal?.topikKlasikal || service.problem || '-'}
                  </p>
                </div>
              </div>

              {/* Uraian Proses & Dinamika */}
              <div className="bg-white border-[1.6px] border-[#141418] rounded-[14px] p-3">
                <label className="block font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#52525B] mb-1">
                  Uraian Proses &amp; Dinamika
                </label>
                <div className="text-[12.5px] text-[#141418] whitespace-pre-wrap leading-relaxed">
                  {service.description || '-'}
                </div>
              </div>

              {/* Hasil & Tindak Lanjut */}
              <div className="grid grid-cols-1 gap-2.5">
                <div className="bg-[#E7FBF0] border-[1.6px] border-[#141418] rounded-[14px] p-3">
                  <label className="block font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#05603A] mb-1">
                    Hasil / Output &amp; Komitmen
                  </label>
                  <p className="text-[12.5px] text-[#141418] whitespace-pre-wrap leading-relaxed">
                    {service.output || '-'}
                  </p>
                </div>

                <div className="bg-[#FFF8E6] border-[1.6px] border-[#141418] rounded-[14px] p-3">
                  <label className="block font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#7A5300] mb-1">
                    Rencana Tindak Lanjut (RTL)
                  </label>
                  <p className="text-[12.5px] text-[#141418] whitespace-pre-wrap leading-relaxed">
                    {service.followUp || '-'}
                  </p>
                </div>
              </div>
            </>
          )}

          {activeTab === 'spesifikasi' && hasSpecificDetails && (
            <div className="bg-white border-[1.6px] border-[#141418] rounded-[14px] p-3 space-y-2.5">
              <h4 className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#141418]">
                Parameter Layanan Berdasarkan Pilar BK
              </h4>
              <div className="grid grid-cols-1 gap-2 text-[12px]">
                {specificDetails?.aspekSkkpd && (
                  <div className="p-2.5 bg-[#E7FBF0] rounded-[10px] border border-[#141418]/25">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#05603A] block mb-0.5">
                      Aspek Perkembangan SKKPD
                    </span>
                    <span className="font-bold text-[#141418]">{specificDetails.aspekSkkpd}</span>
                  </div>
                )}
                {specificDetails?.tahapCapaian && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Tahap Capaian Kemandirian
                    </span>
                    <span className="font-bold text-[#141418]">{specificDetails.tahapCapaian}</span>
                  </div>
                )}
                {specificDetails?.subAktivitasSistem && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Sub-Aktivitas Dukungan Sistem
                    </span>
                    <span className="font-bold text-[#141418]">
                      {specificDetails.subAktivitasSistem}
                    </span>
                  </div>
                )}
                {specificDetails?.metodeLayanan && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Metode / Teknik
                    </span>
                    <span className="font-bold text-[#141418]">{specificDetails.metodeLayanan}</span>
                  </div>
                )}
                {specificDetails?.mediaLayanan && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Media / Instrumen
                    </span>
                    <span className="font-bold text-[#141418]">{specificDetails.mediaLayanan}</span>
                  </div>
                )}
                {specificDetails?.pendekatanKonseling && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Pendekatan Konseling
                    </span>
                    <span className="font-bold text-[#141418]">
                      {specificDetails.pendekatanKonseling}
                    </span>
                  </div>
                )}
                {specificDetails?.akarMasalah && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Akar Masalah / Faktor Pemicu
                    </span>
                    <span className="text-[#141418]">{specificDetails.akarMasalah}</span>
                  </div>
                )}
                {specificDetails?.komitmenKonseli && (
                  <div className="p-2.5 bg-[#E7FBF0] rounded-[10px] border border-[#141418]/25">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#05603A] block mb-0.5">
                      Komitmen Diri Konseli
                    </span>
                    <span className="font-semibold text-[#141418]">
                      {specificDetails.komitmenKonseli}
                    </span>
                  </div>
                )}
                {specificDetails?.kesepakatanDamai && (
                  <div className="p-2.5 bg-[#E7FBF0] rounded-[10px] border border-[#141418]/25">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#05603A] block mb-0.5">
                      Kesepakatan Mediasi Damai
                    </span>
                    <span className="font-semibold text-[#141418]">
                      {specificDetails.kesepakatanDamai}
                    </span>
                  </div>
                )}
                {specificDetails?.pesertaKonferensi && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Peserta Konferensi Kasus
                    </span>
                    <span className="text-[#141418]">{specificDetails.pesertaKonferensi}</span>
                  </div>
                )}
                {specificDetails?.alamatKunjungan && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Alamat Kunjungan Rumah
                    </span>
                    <span className="text-[#141418]">{specificDetails.alamatKunjungan}</span>
                  </div>
                )}
                {specificDetails?.pihakDitemui && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Pihak Ditemui
                    </span>
                    <span className="text-[#141418]">{specificDetails.pihakDitemui}</span>
                  </div>
                )}
                {specificDetails?.lembagaRujukan && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Lembaga Rujukan (Referral)
                    </span>
                    <span className="font-bold text-[#141418]">
                      {specificDetails.lembagaRujukan}
                    </span>
                  </div>
                )}
                {specificDetails?.bidangPeminatan && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Pilihan Peminatan / Karir
                    </span>
                    <span className="font-bold text-[#141418]">
                      {specificDetails.bidangPeminatan}
                    </span>
                  </div>
                )}
                {specificDetails?.rencanaAksiSiswa && (
                  <div className="p-2.5 bg-[#FAF9F5] rounded-[10px] border border-[#141418]/20">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-[#52525B] block mb-0.5">
                      Action Plan Siswa
                    </span>
                    <span className="text-[#141418]">{specificDetails.rencanaAksiSiswa}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'dokumentasi' && (
            <div className="space-y-3">
              {/* Foto Bukti / Lampiran */}
              <div className="bg-white border-[1.6px] border-[#141418] rounded-[14px] p-3">
                <h4 className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#141418] mb-2">
                  Bukti Foto &amp; Lampiran
                </h4>
                {service.proofPhotoUrl ? (
                  <div className="space-y-2">
                    <img
                      src={service.proofPhotoUrl}
                      alt="Bukti Layanan"
                      className="max-h-56 w-full rounded-[10px] border-[1.5px] border-[#141418] object-cover"
                    />
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#52525B]">
                      <span className="truncate">
                        {service.proofPhotoName || 'Foto Bukti Pelaksanaan'}
                      </span>
                      {service.driveViewUrl && (
                        <a
                          href={service.driveViewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#2D6BFF] font-bold hover:underline shrink-0"
                        >
                          Drive <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-5 text-[11.5px] text-[#52525B] bg-[#FAF9F5] rounded-[10px] border-[1.5px] border-dashed border-[#141418]/35">
                    Tidak ada foto bukti yang dilampirkan.
                  </div>
                )}
              </div>

              {/* Lembar Ekspor Dokumen Resmi */}
              <div className="bg-white border-[1.6px] border-[#141418] rounded-[14px] p-3 space-y-2.5">
                <div>
                  <h4 className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#141418]">
                    Ekspor Dokumen Resmi (POP BK)
                  </h4>
                  <p className="text-[11px] text-[#52525B] mt-0.5">
                    Unduh lembar dokumen resmi bertanda tangan digital konselor.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={handlePrintService}
                    disabled={isExporting}
                    className="neo-btn-sm w-full py-2.5 px-3 bg-[#141418] text-white text-[12px] font-extrabold inline-flex items-center justify-center gap-2"
                  >
                    <Printer className="w-4 h-4" /> Cetak Rekam Layanan
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintCommitment}
                    disabled={isExporting}
                    className="neo-btn-sm w-full py-2.5 px-3 bg-[#00C875] text-[#141418] text-[12px] font-extrabold inline-flex items-center justify-center gap-2"
                  >
                    <FileCheck className="w-4 h-4" /> Lembar Komitmen
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintBeritaAcara}
                    disabled={isExporting}
                    className="neo-btn-sm w-full py-2.5 px-3 bg-[#2D6BFF] text-white text-[12px] font-extrabold inline-flex items-center justify-center gap-2"
                  >
                    <FileText className="w-4 h-4" /> Berita Acara
                  </button>
                  <button
                    type="button"
                    onClick={() => exportSingleServiceToIcs(service)}
                    className="neo-btn-sm w-full py-2.5 px-3 bg-[#FAF9F5] text-[#141418] text-[12px] font-extrabold inline-flex items-center justify-center gap-2"
                    title="Ekspor jadwal sesi ini ke format .ics"
                  >
                    <Calendar className="w-4 h-4" /> Ekspor .ics (Kalender)
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div className="p-3 bg-white border-t-[1.8px] border-[#141418] space-y-2 shrink-0">
          {showDeleteConfirm ? (
            <div className="p-2.5 bg-[#FFE5E0] border-[1.6px] border-[#141418] rounded-[12px] space-y-2">
              <p className="text-[11px] font-bold text-[#B42318] leading-snug">
                Hapus layanan "{service.serviceType}" saja? Layanan lain tetap aman.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="neo-btn-sm py-1.5 bg-white text-[#141418] text-[11px] font-bold"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!service.id || !String(service.id).trim()) return;
                    onDelete(service.id);
                    onClose();
                  }}
                  className="neo-btn-sm py-1.5 bg-[#FF5C35] text-white text-[11px] font-extrabold"
                >
                  Ya, Hapus
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                {onEvaluateService ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEvaluateService(service);
                    }}
                    className="neo-btn-sm py-2 px-2.5 bg-[#FFC224] text-[#141418] text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>{evaluation ? 'Edit Evaluasi' : 'Evaluasi Layanan'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => exportSingleServiceToIcs(service)}
                    className="neo-btn-sm py-2 px-2.5 bg-[#FAF9F5] text-[#141418] text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Kalender .ics</span>
                  </button>
                )}

                {servicePdfUrl ? (
                  <a
                    href={servicePdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="neo-btn-sm py-2 px-2.5 bg-[#E7FBF0] text-[#05603A] text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5"
                    title="Buka dokumen PDF resmi di Google Drive"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>PDF Drive</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={handleGenerateLayanan}
                    disabled={isExporting}
                    className="neo-btn-sm py-2 px-2.5 bg-[#141418] text-white text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{isExporting ? 'Memproses...' : 'Cetak PDF'}</span>
                  </button>
                )}
              </div>

              {(driveUploadFailed || servicePdfUrl) && (
                <div className="flex items-center gap-2">
                  {driveUploadFailed && (
                    <button
                      type="button"
                      onClick={handleGenerateLayanan}
                      disabled={isExporting}
                      className="neo-btn-sm flex-1 py-1.5 px-2.5 bg-[#FFC224] text-[#141418] text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                    >
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Coba Lagi ke Drive</span>
                    </button>
                  )}
                  {servicePdfUrl && (
                    <button
                      type="button"
                      onClick={handleGenerateLayanan}
                      disabled={isExporting}
                      className="neo-btn-sm flex-1 py-1.5 px-2.5 bg-[#FAF9F5] text-[#141418] text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Ulang</span>
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(service);
                  }}
                  className="neo-btn-sm flex-1 py-1.5 px-2.5 bg-[#FAF9F5] text-[#141418] text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <Edit className="w-3.5 h-3.5" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => exportSingleServiceToIcs(service)}
                  className="neo-btn-sm py-1.5 px-3 bg-[#FAF9F5] text-[#141418] text-[11.5px] font-bold inline-flex items-center justify-center gap-1"
                  title="Unduh file kalender .ics"
                >
                  <Calendar className="w-3.5 h-3.5" /> .ics
                </button>
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="neo-btn-sm py-1.5 px-3 bg-[#FFE5E0] text-[#B42318] text-[11.5px] font-bold inline-flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Hapus
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
