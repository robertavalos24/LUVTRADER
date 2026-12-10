import React, { useEffect, useState } from "react";
import {
  X,
  CalendarRange,
  Shield,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  Cloud,
  RefreshCw,
} from "lucide-react";
import appEmblemIcon from "../assets/images/app_emblem_icon_1796807078603.jpg";

type SectionId = "quickstart" | "calendar" | "protections" | "optimize";

interface DirectionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSection?: SectionId;
}

const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "quickstart", label: "4-Step Quick Start" },
  { id: "calendar", label: "Calendar & Badges" },
  { id: "protections", label: "Trade Rules" },
  { id: "optimize", label: "Best Matches & Saving" },
];

export default function DirectionsModal({
  isOpen,
  onClose,
  initialSection = "quickstart",
}: DirectionsModalProps) {
  const [activeSection, setActiveSection] = useState<SectionId>(initialSection);

  useEffect(() => {
    if (isOpen) {
      setActiveSection(initialSection);
    }
  }, [isOpen, initialSection]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentIdx = SECTIONS.findIndex((s) => s.id === activeSection);
  const prevSection = currentIdx > 0 ? SECTIONS[currentIdx - 1] : null;
  const nextSection =
    currentIdx < SECTIONS.length - 1 ? SECTIONS[currentIdx + 1] : null;

  return (
    <div
      className="modal-overlay fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="directions-modal-title"
    >
      <div
        className="modal-panel bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 p-0.5 shadow-xs overflow-hidden shrink-0">
              <img
                src={appEmblemIcon}
                alt="Shift Trading Optimizer"
                className="w-full h-full object-cover rounded-[10px]"
              />
            </div>
            <div>
              <h2
                id="directions-modal-title"
                className="text-base font-bold text-slate-900 tracking-tight"
              >
                Easy Guide to Shift Trading Optimizer
              </h2>
              <p className="text-xs text-slate-500">
                Simple, step-by-step directions — no guessing required.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
            aria-label="Close directions"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 py-3 border-b border-slate-200 bg-white shrink-0 overflow-x-auto">
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg w-max min-w-full sm:min-w-0">
            {SECTIONS.map((sec, idx) => {
              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? "bg-white text-swa-blue-dark shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {idx + 1}. {sec.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-grow space-y-6 text-slate-700">
          {activeSection === "quickstart" && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Find a shift trade in 4 quick steps
                </h3>
                <p className="text-sm text-slate-600 mt-0.5">
                  You don&apos;t have to touch any settings to get started — just follow 1 through 4.
                </p>
              </div>

              <ol className="space-y-3">
                <li className="border border-slate-200 rounded-xl p-4 flex gap-3.5 items-start bg-white">
                  <span className="w-8 h-8 rounded-lg bg-swa-blue text-white text-sm font-black flex items-center justify-center shrink-0 tabular-nums">
                    1
                  </span>
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-900">
                      Download everyone&apos;s schedule from RosterApps
                    </h4>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      In <strong className="text-slate-900">RosterApps</strong>, run the{" "}
                      <strong className="text-slate-900">Clean Calendar</strong> report and click{" "}
                      <strong className="text-slate-900">Export with Excel</strong>.
                    </p>
                    <p className="text-xs text-slate-500">
                      Then click <strong className="text-slate-700">Import Schedule</strong> (or <strong className="text-slate-700">Import Data</strong>) here and select that Excel file. Want two months? Upload both files at once!
                    </p>
                  </div>
                </li>

                <li className="border border-slate-200 rounded-xl p-4 flex gap-3.5 items-start bg-white">
                  <span className="w-8 h-8 rounded-lg bg-swa-blue text-white text-sm font-black flex items-center justify-center shrink-0 tabular-nums">
                    2
                  </span>
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-900">
                      Pick your name at the top
                    </h4>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Use the name dropdown in the blue top bar so the calendar shows{" "}
                      <strong className="text-slate-900">your schedule</strong>.
                    </p>
                  </div>
                </li>

                <li className="border border-slate-200 rounded-xl p-4 flex gap-3.5 items-start bg-white">
                  <span className="w-8 h-8 rounded-lg bg-swa-blue text-white text-sm font-black flex items-center justify-center shrink-0 tabular-nums">
                    3
                  </span>
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-900">
                      Click the day you want off
                    </h4>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Click any work day on your calendar. It turns blue, and every coworker who can legally trade with you shows up right below.
                    </p>
                    <p className="text-xs text-slate-500">
                      Working a double that day? A quick popup lets you choose one shift or both.
                    </p>
                  </div>
                </li>

                <li className="border border-slate-200 rounded-xl p-4 flex gap-3.5 items-start bg-white">
                  <span className="w-8 h-8 rounded-lg bg-swa-blue text-white text-sm font-black flex items-center justify-center shrink-0 tabular-nums">
                    4
                  </span>
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-900">
                      Send the trade &amp; update your calendar
                    </h4>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Click a coworker&apos;s name to see their trade options. Hit{" "}
                      <strong className="text-slate-900">Process Trade</strong> to copy a neat trade card you can paste straight into a text or email. Once they say yes, click{" "}
                      <strong className="text-slate-900">Move Days</strong> to swap the shifts on your calendar.
                    </p>
                  </div>
                </li>
              </ol>

              <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 flex items-start gap-3">
                <RefreshCw className="w-4 h-4 text-swa-blue shrink-0 mt-0.5" />
                <div className="text-xs text-slate-700 leading-relaxed">
                  <strong className="text-slate-900">Heads up — refreshing clears old data:</strong>{" "}
                  Because schedules change every day, refreshing your browser clears the screen so you always start fresh. Want to save your settings or keep a schedule? Click{" "}
                  <strong className="text-slate-900">Sign In</strong> with Google in the top bar.
                </div>
              </div>
            </div>
          )}

          {activeSection === "calendar" && (
            <div className="space-y-6">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  What each button &amp; badge on your calendar means
                </h3>
                <p className="text-sm text-slate-600 mt-0.5">
                  Pick one of the four click modes above your calendar to tell the app what a click should do.
                </p>
              </div>

              {/* 4 Click Actions */}
              <div className="space-y-2.5">
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <CalendarRange className="w-4 h-4 text-swa-blue" />
                  Clicking a Day (4 Modes)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="border border-blue-200 bg-blue-50/40 rounded-xl p-3.5 space-y-1">
                    <div className="text-sm font-bold text-swa-blue-dark">
                      Request Time Off
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Default mode. Click a day you work to see who can cover it. Click again to clear it.
                    </p>
                  </div>
                  <div className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-3.5 space-y-1">
                    <div className="text-sm font-bold text-emerald-700">
                      Select Days to Work
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Only want to pick up shifts on certain days? Click those days to filter your results.
                    </p>
                  </div>
                  <div className="border border-slate-200 bg-slate-50 rounded-xl p-3.5 space-y-1">
                    <div className="text-sm font-bold text-slate-800">
                      Protect Days
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Lock any day (or click its shield icon) so trades will never ask you to work that day.
                    </p>
                  </div>
                  <div className="border border-orange-200 bg-orange-50/50 rounded-xl p-3.5 space-y-1">
                    <div className="text-sm font-bold text-orange-700">
                      Mark Overtime
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Click any shift (or tap <strong>+OT</strong> on a shift card) to mark or unmark it as overtime.
                    </p>
                  </div>
                </div>
              </div>

              {/* Visual Badge Legend */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <h4 className="text-sm font-bold text-slate-900">
                  Quick Badge &amp; Color Key
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white">
                    <div className="flex gap-1 shrink-0">
                      <span className="px-1.5 py-0.5 rounded font-bold bg-blue-100 text-blue-800">AM</span>
                      <span className="px-1.5 py-0.5 rounded font-bold bg-green-100 text-green-800">PM</span>
                      <span className="px-1.5 py-0.5 rounded font-bold bg-purple-100 text-purple-800">MID</span>
                    </div>
                    <span className="text-slate-600">
                      Morning, afternoon, and overnight shifts (turn on <strong>Color Shift Types</strong> to color the whole calendar).
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white">
                    <span className="px-2 py-0.5 rounded font-black bg-orange-600 text-white shrink-0">
                      OT
                    </span>
                    <span className="text-slate-600">
                      <strong>Overtime shift</strong> — auto-detected from RosterApps or marked by you.
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white">
                    <span className="px-2 py-0.5 rounded font-black bg-amber-500 text-white shrink-0">
                      SR
                    </span>
                    <span className="text-slate-600">
                      <strong>Senior shift</strong> — only trades with other Senior-qualified crew.
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white">
                    <span className="px-2 py-0.5 rounded font-bold bg-slate-100 text-slate-700 border border-slate-300 shrink-0">
                      FL
                    </span>
                    <span className="text-slate-600">
                      <strong>Floor shift</strong> — anyone on the roster can pick this up.
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 p-2.5 rounded-lg border border-amber-300 bg-amber-50">
                    <span className="px-2 py-0.5 rounded font-bold bg-amber-400 text-amber-950 shrink-0">
                      Holiday
                    </span>
                    <span className="text-slate-700">
                      Turn on <strong>Holiday Mode</strong> to highlight double-pay holidays (including MID shifts the night before).
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 p-2.5 rounded-lg border border-red-200 bg-red-50">
                    <span className="px-2 py-0.5 rounded font-bold bg-swa-red text-white shrink-0">
                      Red Shift
                    </span>
                    <span className="text-slate-700">
                      <strong>Short sleep warning</strong> — an AM shift right after an overnight MID shift.
                    </span>
                  </div>
                </div>
              </div>

              {/* Crew Bar */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-bold text-slate-900">
                  Who&apos;s working that day? Click the Crew bar at the bottom of any date.
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  <strong className="text-swa-red">=</strong> Same shift as you &nbsp;·&nbsp;{" "}
                  <strong className="text-swa-blue-dark">≠</strong> Working a different shift &nbsp;·&nbsp;{" "}
                  <strong className="text-green-700">O</strong> Off duty. Inside that popup you can also mark a coworker&apos;s shift as <strong>OT</strong> or see why someone isn&apos;t eligible to cover you.
                </p>
              </div>
            </div>
          )}

          {activeSection === "protections" && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Trade rules &amp; protections made simple
                </h3>
                <p className="text-sm text-slate-600 mt-0.5">
                  <strong className="text-slate-900">My Protections</strong> guard your own days off.{" "}
                  <strong className="text-slate-900">Coworker Protections</strong> guard theirs so you only suggest trades they&apos;ll want to accept.
                </p>
              </div>

              {/* Simple rule list */}
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden text-xs">
                <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:gap-4 gap-1">
                  <div className="sm:w-44 shrink-0 font-bold text-slate-900">
                    Direct vs. Cross-Day
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    <strong>Direct Swap</strong> = trade shifts on the same day.{" "}
                    <strong>Cross-Day Swap</strong> = they work your day off, and you work one of their shifts on a different day.
                  </p>
                </div>

                <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:gap-4 gap-1">
                  <div className="sm:w-44 shrink-0 font-bold text-slate-900">
                    Allow Doubles
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Lets you or a coworker pick up a second shift on a day already scheduled to work (as long as the times don&apos;t overlap).
                  </p>
                </div>

                <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:gap-4 gap-1">
                  <div className="sm:w-44 shrink-0 font-bold text-slate-900">
                    Return Day Filters
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Only check <strong className="text-blue-700">AM</strong>,{" "}
                    <strong className="text-green-700">PM</strong>, or{" "}
                    <strong className="text-purple-700">MID</strong> shifts you are willing to work in return.
                  </p>
                </div>

                <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:gap-4 gap-1">
                  <div className="sm:w-44 shrink-0">
                    <span className="font-bold text-slate-900 block">Allow Shortbacks</span>
                    <span className="text-[11px] text-slate-500">You &amp; Coworkers</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    A <strong>shortback</strong> means 8 hours or less of rest between shifts (like working PM then AM the next morning). Leave unchecked to block them.
                  </p>
                </div>

                <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:gap-4 gap-1">
                  <div className="sm:w-44 shrink-0">
                    <span className="font-bold text-slate-900 block">Split Days Off</span>
                    <span className="text-[11px] text-slate-500">You &amp; Coworkers</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Uncheck to keep a trade from landing in the middle of a 3+ day stretch off.
                  </p>
                </div>

                <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:gap-4 gap-1">
                  <div className="sm:w-44 shrink-0">
                    <span className="font-bold text-slate-900 block">Protect 2 Days Off</span>
                    <span className="text-[11px] text-slate-500">You &amp; Coworkers</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Check this so trades never touch a 2-day-in-a-row weekend or off block.
                  </p>
                </div>

                <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:gap-4 gap-1">
                  <div className="sm:w-44 shrink-0">
                    <span className="font-bold text-slate-900 block">Protect Single Days Off</span>
                    <span className="text-[11px] text-slate-500">You &amp; Coworkers</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Check this to keep a lone day off from being filled in, avoiding long work streaks.
                  </p>
                </div>

                <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:gap-4 gap-1">
                  <div className="sm:w-44 shrink-0">
                    <span className="font-bold text-slate-900 block">Protect Traded Days Off</span>
                    <span className="text-[11px] text-slate-500">My Protections</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Automatically locks any day off you already got from a trade so you don&apos;t accidentally give it back away.
                  </p>
                </div>

                <div className="p-3.5 bg-slate-50 flex flex-col sm:flex-row sm:gap-4 gap-1">
                  <div className="sm:w-44 shrink-0">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-swa-blue" />
                      Automatic Rules
                    </span>
                    <span className="text-[11px] text-slate-500">Always on</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    <strong>Same Year Only:</strong> Shifts cannot be traded across different years (e.g., Dec to Jan).{" "}
                    <strong>Senior Shifts:</strong> SR shifts only match with Senior crew.
                  </p>
                </div>
              </div>

              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 space-y-1">
                  <div className="font-bold">Not seeing any trades? Try these 3 quick fixes:</div>
                  <p className="leading-relaxed">
                    1) Check <strong>Allow Doubles</strong> &nbsp;·&nbsp; 2) Uncheck <strong>Protect 2 Days Off</strong> &nbsp;·&nbsp; 3) Make sure <strong>AM, PM, and MID</strong> are checked under Return Day Filters.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeSection === "optimize" && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Shortcuts, sending trades &amp; saving your data
                </h3>
                <p className="text-sm text-slate-600 mt-0.5">
                  Handy tools to save time once you&apos;ve picked the days you want off.
                </p>
              </div>

              {/* Handy Tools */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="border border-slate-200 rounded-xl p-4 space-y-1.5 bg-white">
                  <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <CalendarRange className="w-4 h-4 text-amber-600" />
                    Propose Week / Months
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Pick a single week or <strong>multiple uploaded months</strong> and request your ideal <strong>days off and workdays</strong> per week. The optimizer builds conflict-free trade plans across every selected week.
                  </p>
                </div>

                <div className="border border-slate-200 rounded-xl p-4 space-y-1.5 bg-white">
                  <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-swa-blue" />
                    Auto-Optimize
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Narrows the list down to your <strong>top 3 best coworkers</strong> to ask first (prioritizing easy swaps, holiday pay, and fewer shortbacks). Click <strong>Show All Coworkers</strong> anytime to go back.
                  </p>
                </div>

                <div className="border border-slate-200 rounded-xl p-4 space-y-1.5 bg-white">
                  <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    On Shift Today &amp; Copy
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Turn on <strong>On Shift Today</strong> to only see coworkers working with you right now so you can ask in person. Use <strong>Copy Text</strong> or <strong>Copy Image</strong> on any coworker to send all options at once.
                  </p>
                </div>
              </div>

              {/* Saving */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/70">
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-swa-blue" />
                  Saving Your Preferences &amp; Schedules
                </h4>
                <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
                  <li>
                    <strong className="text-slate-900">Sign In with Google (Recommended):</strong>{" "}
                    Your schedule, calendar selections, crew name, and protection toggles save automatically to your private cloud account and reload right back onto the calendar whenever you sign in.
                  </li>
                  <li>
                    <strong className="text-slate-900">Sign out or refresh as a guest = clean slate:</strong>{" "}
                    Logging out removes all loaded data from the browser immediately. If you use the app without signing in, refreshing the page wipes the screen clean so you never accidentally use yesterday&apos;s outdated schedule.
                  </li>
                  <li>
                    <strong className="text-slate-900">Export HTML (Optional):</strong>{" "}
                    Use <strong>Export HTML</strong> to download a standalone offline copy (save the file first, then double-click to open it in Chrome, Edge, or Safari).
                  </li>
                </ul>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {prevSection && (
              <button
                type="button"
                onClick={() => setActiveSection(prevSection.id)}
                className="flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Back
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {nextSection ? (
              <button
                type="button"
                onClick={() => setActiveSection(nextSection.id)}
                className="flex items-center gap-1 px-4 py-2 text-xs font-bold text-white bg-swa-blue hover:bg-swa-blue-dark rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Next: {nextSection.label}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-bold text-white bg-swa-blue hover:bg-swa-blue-dark rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Got It, Let&apos;s Trade
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
