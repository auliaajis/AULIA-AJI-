import React, { useState } from 'react';
import {
  Sparkles,
  RefreshCw,
  Check,
  Bot,
  AlertCircle,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import {
  ClassAttendanceRecord,
  CounselingService,
  ServiceDelegationTarget,
  Student,
  ViolationRecord,
} from '../types';
import { apiFetch } from '../utils/apiFetch';
import { maskStudentNamesAndNisn } from '../utils/bkAssistantRules';
import {
  computeStudentAiStats,
  evaluateRuleBasedSuggestion,
  getDelegationTargetLabel,
  LayananAiSuggestion,
  LayananFollowUpChoice,
} from '../utils/delegationHelper';

interface ServiceSaranAiPanelProps {
  student: Student | null;
  allStudents: Student[];
  existingServices: CounselingService[];
  violations: ViolationRecord[];
  attendanceHistory: ClassAttendanceRecord[];
  serviceType: string;
  problemText: string;
  descriptionText: string;
  onApplySuggestion: (suggestion: {
    followUpOption: LayananFollowUpChoice;
    delegateTarget?: ServiceDelegationTarget;
    noteForRecipient?: string;
  }) => void;
}

export const ServiceSaranAiPanel: React.FC<ServiceSaranAiPanelProps> = ({
  student,
  allStudents,
  existingServices,
  violations,
  attendanceHistory,
  serviceType,
  problemText,
  descriptionText,
  onApplySuggestion,
}) => {
  const [loading, setLoading] = useState(false);
  const [suggestion, setSuggestion] = useState<LayananAiSuggestion | null>(null);
  const [applied, setApplied] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<string>('');

  const requestSuggestion = async () => {
    setLoading(true);
    setApplied(false);
    setFallbackReason('');

    const stats = computeStudentAiStats(student, existingServices, violations, attendanceHistory);
    const maskedProblem = maskStudentNamesAndNisn(problemText || '', allStudents).maskedText;
    const maskedDesc = maskStudentNamesAndNisn(descriptionText || '', allStudents).maskedText;

    try {
      const res = await apiFetch('/api/gemini/suggest-layanan-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          problemText: maskedProblem,
          descriptionText: maskedDesc,
          serviceType,
          points: stats.points,
          alpaCount: stats.alpaCount,
          consecutiveAlpa: stats.consecutiveAlpa,
          previousServicesCount: stats.previousServicesCount,
          previousViolationsCount: stats.previousViolationsCount,
          recentTopics: stats.recentTopics,
          studentClass: stats.studentClass,
        }),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data?.followUpOption) {
        throw new Error(json?.error || 'AI tidak merespons');
      }

      const d = json.data;
      setSuggestion({
        followUpOption: d.followUpOption as LayananFollowUpChoice,
        delegateTarget: (d.delegateTarget || '') as ServiceDelegationTarget | '',
        reason: String(d.reason || '').trim(),
        noteForRecipient: String(d.noteForRecipient || '').trim(),
        source: 'gemini-ai',
      });
    } catch (err: any) {
      // Layer 2: Never show a dead error screen — gracefully show "Saran Eling"
      const ruleResult = evaluateRuleBasedSuggestion(stats, problemText, descriptionText);
      setFallbackReason(err?.message || 'Koneksi AI sedang sibuk');
      setSuggestion(ruleResult);
    } finally {
      setLoading(false);
    }
  };

  const handleApply = () => {
    if (!suggestion) return;
    onApplySuggestion({
      followUpOption: suggestion.followUpOption,
      delegateTarget: suggestion.delegateTarget || undefined,
      noteForRecipient: suggestion.noteForRecipient || undefined,
    });
    setApplied(true);
  };

  const choiceLabel = suggestion
    ? suggestion.followUpOption === 'Limpahkan' && suggestion.delegateTarget
      ? `Limpahkan ke ${getDelegationTargetLabel(suggestion.delegateTarget)}`
      : suggestion.followUpOption
    : '';

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] font-bold text-[#52525B]">
          Butuh bantuan memilih tindak lanjut?
        </span>
        <button
          type="button"
          onClick={requestSuggestion}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#141418] to-[#272732] hover:from-[#23232c] hover:to-[#323240] text-[#FFC224] text-[11.5px] font-extrabold shadow-xs transition-all cursor-pointer active:scale-95 disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Menganalisis...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>{suggestion ? 'Minta Ulang Saran AI' : 'Saran AI'}</span>
            </>
          )}
        </button>
      </div>

      {suggestion && !loading && (
        <div
          className={`rounded-2xl border p-3.5 space-y-2.5 transition-all ${
            suggestion.source === 'gemini-ai'
              ? 'bg-[#F3F8FF] border-[#2D6BFF]/30'
              : 'bg-[#FFF8E6] border-[#FFC224]/60'
          }`}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-extrabold ${
                suggestion.source === 'gemini-ai'
                  ? 'bg-[#2D6BFF] text-white'
                  : 'bg-[#FFC224] text-[#141418]'
              }`}
            >
              {suggestion.source === 'gemini-ai' ? (
                <>
                  <Sparkles className="w-3 h-3" />
                  <span>Saran AI</span>
                </>
              ) : (
                <>
                  <Bot className="w-3 h-3" />
                  <span>Saran Eling</span>
                </>
              )}
            </span>

            {suggestion.source === 'saran-eling' && (
              <button
                type="button"
                onClick={requestSuggestion}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-[#141418]/15 text-[10.5px] font-bold text-[#141418] hover:bg-[#FAF9F5] cursor-pointer active:scale-95"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Coba Lagi</span>
              </button>
            )}
          </div>

          {suggestion.source === 'saran-eling' && (
            <p className="text-[10.5px] font-medium text-[#7A5300] flex items-center gap-1">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span>
                {fallbackReason
                  ? `AI belum menjawab (${fallbackReason}) — menggunakan aturan pintar Eling.`
                  : 'Menggunakan aturan pintar Eling berdasarkan data siswa.'}
              </span>
            </p>
          )}

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-[#141418]">
              <ArrowRight className="w-3.5 h-3.5 text-[#00685f] shrink-0" />
              <span>Rekomendasi: {choiceLabel}</span>
            </div>
            <p className="text-[11.5px] font-medium text-[#3d4947] leading-relaxed">
              {suggestion.reason}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap pt-0.5">
            <button
              type="button"
              onClick={handleApply}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-extrabold transition-all cursor-pointer active:scale-95 ${
                applied
                  ? 'bg-[#00C875] text-white'
                  : 'bg-[#FFC224] hover:bg-[#f5b718] text-[#141418] border border-[#141418]/15'
              }`}
            >
              <Check className="w-3.5 h-3.5 stroke-[2.6]" />
              <span>{applied ? 'Saran Dipakai' : 'Pakai Saran'}</span>
            </button>
            <span className="text-[10.5px] font-medium text-[#52525B]">
              Tetap bisa diubah manual kapan saja.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export default ServiceSaranAiPanel;
