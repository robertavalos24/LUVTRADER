import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  RefreshCw,
  ShieldAlert,
  CheckCircle2,
  X,
} from "lucide-react";
import appEmblemIcon from "../assets/images/app_emblem_icon_1796807078603.jpg";

export const DISCLAIMER_VERSION = "v1";

interface DisclaimerModalProps {
  isOpen: boolean;
  isAcknowledged: boolean;
  acknowledgedAtMs: number | null;
  isSignedIn: boolean;
  isSaving?: boolean;
  onAcknowledge: () => Promise<void> | void;
  onClose?: () => void;
}

function formatAckTime(ms: number | null): string {
  if (!ms) return "";
  return new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function DisclaimerModal({
  isOpen,
  isAcknowledged,
  acknowledgedAtMs,
  isSignedIn,
  isSaving = false,
  onAcknowledge,
  onClose,
}: DisclaimerModalProps) {
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!isAcknowledged && isOpen) {
      setChecked(false);
    }
  }, [isAcknowledged, isOpen]);

  if (!isOpen) return null;

  const canClose = isAcknowledged && Boolean(onClose);

  return (
    <div
      className="modal-overlay fixed inset-0 bg-slate-900/70 backdrop-blur-xs z-[60] flex items-center justify-center p-4"
      onClick={canClose ? onClose : undefined}
      role="dialog"
      aria-modal="true"
      aria-labelledby="disclaimer-modal-title"
    >
      <div
        className="modal-panel bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 bg-[#1B2B65] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0 overflow-hidden">
              <img
                src={appEmblemIcon}
                alt="Shift Trading Optimizer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <h2
                id="disclaimer-modal-title"
                className="text-base font-bold text-white leading-tight"
              >
                Important Disclaimer &amp; Schedule Notice
              </h2>
              <p className="text-xs text-blue-200 mt-0.5">
                Please read and acknowledge before continuing
              </p>
            </div>
          </div>

          {canClose && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              aria-label="Close disclaimer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-amber-950">
                Use at Your Own Risk
              </h3>
              <p className="text-xs text-amber-900 leading-relaxed">
                Shift Trading Optimizer is an unofficial helper tool provided
                &ldquo;as is&rdquo; with no guarantee of accuracy or eligibility.
                You are solely responsible for double-checking shift times,
                seniority requirements, rest/shortback rules, overtime/pay
                impacts, and officially submitting and confirming every trade
                inside <strong>RosterApps</strong>.
              </p>
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex items-start gap-3">
            <RefreshCw className="w-5 h-5 text-swa-blue shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900">
                Always Re-Upload a Fresh, Clean Schedule Every Time
              </h3>
              <p className="text-xs text-slate-700 leading-relaxed">
                Crew schedules change throughout the day as coworkers pick up,
                drop, and swap shifts. Before searching for or proposing new
                trades, always export and upload a{" "}
                <strong>brand-new, clean calendar schedule from RosterApps</strong>{" "}
                so you never rely on outdated shifts.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            <AlertTriangle className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              The creator and operators of this tool are not responsible for
              missed shifts, denied trades, rule violations, attendance points,
              or pay discrepancies resulting from using this tool.
            </p>
          </div>

          {isAcknowledged ? (
            <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                <strong>Acknowledged</strong>
                {acknowledgedAtMs ? ` on ${formatAckTime(acknowledgedAtMs)}` : ""}
                {isSignedIn ? " (saved to your account)" : " (saved on this browser)"}.
              </span>
            </div>
          ) : (
            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 transition-colors cursor-pointer select-none">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-400 text-swa-blue focus:ring-swa-blue cursor-pointer shrink-0"
              />
              <span className="text-xs font-semibold text-slate-800 leading-relaxed">
                I understand that I use this tool at my own risk and I agree to
                upload a fresh, clean RosterApps schedule every time before
                making trades.
              </span>
            </label>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3 shrink-0">
          {isAcknowledged && onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-lg bg-swa-blue hover:bg-swa-blue-dark text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Close
            </button>
          ) : (
            <button
              type="button"
              disabled={!checked || isSaving}
              onClick={() => onAcknowledge()}
              className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-swa-blue hover:bg-swa-blue-dark disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors cursor-pointer shadow-sm"
            >
              {isSaving ? "Saving..." : "I Understand & Agree"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
