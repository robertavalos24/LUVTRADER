import React, { useEffect, useState } from "react";
import {
  X,
  Cloud,
  CloudUpload,
  FolderOpen,
  Trash2,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Plus,
} from "lucide-react";
import type { User } from "../firebase";
import type { SavedSessionSummary } from "../utils/cloudSync";

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  hasRosterLoaded: boolean;
  currentSessionId: string | null;
  currentSessionLabel: string;
  savedSessions: SavedSessionSummary[];
  isLoadingSessions: boolean;
  isSavingCloud: boolean;
  cloudError: string | null;
  cloudSuccess: string | null;
  onSaveSession: (label: string, overwriteCurrent: boolean) => Promise<void>;
  onLoadSession: (sessionId: string) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

function formatSavedTime(ms: number | null): string {
  if (!ms) return "Just now";
  const d = new Date(ms);
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function AccountModal({
  isOpen,
  onClose,
  user,
  hasRosterLoaded,
  currentSessionId,
  currentSessionLabel,
  savedSessions,
  isLoadingSessions,
  isSavingCloud,
  cloudError,
  cloudSuccess,
  onSaveSession,
  onLoadSession,
  onDeleteSession,
  onSignOut,
}: AccountModalProps) {
  const defaultNewLabel = () => {
    const today = new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return `Schedule — ${today}`;
  };

  const [saveLabel, setSaveLabel] = useState<string>(defaultNewLabel);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSaveLabel(currentSessionLabel || defaultNewLabel());
    }
  }, [isOpen, currentSessionLabel]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const initials = (user.displayName || user.email || "U")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");

  return (
    <div
      className="modal-overlay fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div
        className="modal-panel bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || "Account avatar"}
                className="w-10 h-10 rounded-full border border-slate-300 object-cover shrink-0"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-swa-blue text-white font-bold text-sm flex items-center justify-center shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <h2
                id="account-modal-title"
                className="text-base font-bold text-slate-900 truncate"
              >
                {user.displayName || "Signed In Account"}
              </h2>
              <p className="text-xs text-slate-500 truncate">{user.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onSignOut}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-red-50 hover:text-swa-red hover:border-red-200 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
              aria-label="Close account modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-grow space-y-6">
          {/* Status alerts */}
          {cloudError && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 text-swa-red shrink-0 mt-0.5" />
              <span>{cloudError}</span>
            </div>
          )}
          {cloudSuccess && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{cloudSuccess}</span>
            </div>
          )}

          {/* Auto-saved cloud sync note */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-start gap-3">
            <Cloud className="w-4 h-4 text-swa-blue shrink-0 mt-0.5" />
            <div className="text-xs text-slate-600 leading-relaxed">
              <strong className="text-slate-900">
                Your schedules &amp; trade rules sync automatically.
              </strong>{" "}
              Your imported roster, calendar selections, crew name, and protection toggles save to your private account and reload automatically whenever you sign in. Signing out clears all data from this browser.
            </div>
          </div>

          {/* Save Current Schedule Box */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <CloudUpload className="w-4 h-4 text-swa-blue" />
                Save Current Schedule to Account
              </h3>
              {currentSessionId && (
                <span className="text-[11px] font-semibold text-swa-blue-dark">
                  Loaded: {currentSessionLabel}
                </span>
              )}
            </div>

            {hasRosterLoaded ? (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="cloud-save-label"
                    className="block text-xs font-semibold text-slate-600 mb-1"
                  >
                    Schedule Name
                  </label>
                  <input
                    id="cloud-save-label"
                    type="text"
                    maxLength={100}
                    value={saveLabel}
                    onChange={(e) => setSaveLabel(e.target.value)}
                    placeholder="e.g., Dec 2026 Crew Schedule"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-swa-blue/30 focus:border-swa-blue"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {currentSessionId && (
                    <button
                      type="button"
                      disabled={isSavingCloud || !saveLabel.trim()}
                      onClick={() => onSaveSession(saveLabel.trim(), true)}
                      className="flex items-center gap-1.5 px-4 py-2 bg-swa-blue hover:bg-swa-blue-dark disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
                    >
                      {isSavingCloud ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CloudUpload className="w-3.5 h-3.5" />
                      )}
                      Update Loaded Save
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSavingCloud || !saveLabel.trim()}
                    onClick={() => onSaveSession(saveLabel.trim(), false)}
                    className={`flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                      currentSessionId
                        ? "bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300"
                        : "bg-swa-blue hover:bg-swa-blue-dark text-white"
                    }`}
                  >
                    {isSavingCloud ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    {currentSessionId ? "Save as New Copy" : "Save to Cloud"}
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Import a RosterApps schedule first to save it to your account, or load one of your saved schedules below.
              </p>
            )}
          </div>

          {/* Saved Schedules List */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              Your Saved Schedules ({savedSessions.length})
            </h3>

            {isLoadingSessions ? (
              <div className="flex items-center justify-center py-8 text-slate-500 text-xs gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading saved schedules...
              </div>
            ) : savedSessions.length === 0 ? (
              <div className="border border-dashed border-slate-300 rounded-xl p-6 text-center text-xs text-slate-500">
                No saved schedules yet. Import a roster and click{" "}
                <strong className="text-slate-700">Save to Cloud</strong> to store it privately in your account.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                {savedSessions.map((session) => {
                  const isCurrent = session.id === currentSessionId;
                  const isBusy = busySessionId === session.id;
                  return (
                    <div
                      key={session.id}
                      className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isCurrent ? "bg-blue-50/50" : "bg-white"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900 truncate">
                            {session.label}
                          </span>
                          {isCurrent && (
                            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-swa-blue text-white shrink-0">
                              Active
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {session.employeeCount} crew &bull; {session.dateCount}{" "}
                          days &bull; Saved {formatSavedTime(session.updatedAtMs)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy || isSavingCloud}
                          onClick={async () => {
                            setBusySessionId(session.id);
                            try {
                              await onLoadSession(session.id);
                            } finally {
                              setBusySessionId(null);
                            }
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-swa-blue hover:bg-swa-blue-dark disabled:opacity-50 text-white transition-colors cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <FolderOpen className="w-3.5 h-3.5" />
                          )}
                          Load
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || isSavingCloud}
                          onClick={async () => {
                            setBusySessionId(session.id);
                            try {
                              await onDeleteSession(session.id);
                            } finally {
                              setBusySessionId(null);
                            }
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-swa-red hover:bg-red-50 disabled:opacity-50 transition-colors cursor-pointer"
                          title="Delete saved schedule"
                          aria-label={`Delete ${session.label}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
