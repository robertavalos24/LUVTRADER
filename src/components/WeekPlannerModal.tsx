import React, { useEffect, useMemo, useState } from "react";
import {
  X,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ArrowRightLeft,
  Copy,
  Check,
  CalendarSync,
  Lock,
  Filter,
  Minus,
  Plus,
  Layers,
} from "lucide-react";
import type { Employee, TradeMatch } from "../types";
import {
  extractRosterMonths,
  extractRosterWeeks,
  generateMultiMonthPlan,
  generateWeekPlans,
  type DayPinState,
  type MultiMonthPlanResult,
  type OffPatternPreference,
  type ProposedWeekPlan,
  type ReturnScopePreference,
} from "../utils/weekPlanner";

interface WeekPlannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  me: Employee | undefined;
  employees: Employee[];
  dates: string[];
  allowDoubles: boolean;
  filters: { AM: boolean; PM: boolean; MID: boolean };
  allowShortbacks: boolean;
  protectedDays: string[];
  allowSplitDaysOff: boolean;
  protectTwoDaysOff: boolean;
  protectSingleDaysOff: boolean;
  coworkerAllowSplitDaysOff: boolean;
  coworkerProtectTwoDaysOff: boolean;
  coworkerProtectSingleDaysOff: boolean;
  coworkerAllowShortbacks: boolean;
  onApplyPlanToCalendar: (plan: ProposedWeekPlan) => void;
  onLoadPlanDaysIntoFinder: (plan: ProposedWeekPlan) => void;
}

type PlannerScope = "single" | "multi";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const QUICK_PRESETS = [
  { label: "3 Work / 4 Off", work: 3, off: 4, hint: "4-day break" },
  { label: "4 Work / 3 Off", work: 4, off: 3, hint: "3-day weekend" },
  { label: "2 Work / 5 Off", work: 2, off: 5, hint: "Mini vacation" },
  { label: "5 Work / 2 Off", work: 5, off: 2, hint: "Reshape off days" },
];

export default function WeekPlannerModal({
  isOpen,
  onClose,
  me,
  employees,
  dates,
  allowDoubles,
  filters,
  allowShortbacks,
  protectedDays,
  allowSplitDaysOff,
  protectTwoDaysOff,
  protectSingleDaysOff,
  coworkerAllowSplitDaysOff,
  coworkerProtectTwoDaysOff,
  coworkerProtectSingleDaysOff,
  coworkerAllowShortbacks,
  onApplyPlanToCalendar,
  onLoadPlanDaysIntoFinder,
}: WeekPlannerModalProps) {
  const weeks = useMemo(() => extractRosterWeeks(me, dates), [me, dates]);
  const months = useMemo(() => extractRosterMonths(weeks), [weeks]);

  const [scope, setScope] = useState<PlannerScope>("single");
  const [selectedWeekIdx, setSelectedWeekIdx] = useState<number>(0);
  const [selectedMonthKeys, setSelectedMonthKeys] = useState<string[]>([]);
  const [targetOffDays, setTargetOffDays] = useState<number>(4);
  const [offPattern, setOffPattern] = useState<OffPatternPreference>("consecutive");
  const [returnScope, setReturnScope] = useState<ReturnScopePreference>("both");
  const [planAllowDoubles, setPlanAllowDoubles] = useState<boolean>(allowDoubles);
  const [dayPins, setDayPins] = useState<Record<string, DayPinState>>({});
  const [weekdayPins, setWeekdayPins] = useState<Record<number, DayPinState>>({});
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [singleResult, setSingleResult] = useState<{
    plans: ProposedWeekPlan[];
    warning?: string;
  }>({ plans: [] });
  const [multiResult, setMultiResult] = useState<MultiMonthPlanResult | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sync default week & selected months when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setPlanAllowDoubles(allowDoubles);
    if (weeks.length > 0) {
      const firstFutureIdx = weeks.findIndex((w) => w.hasFutureDates);
      const initialIdx = firstFutureIdx !== -1 ? firstFutureIdx : 0;
      setSelectedWeekIdx((prev) =>
        prev >= 0 && prev < weeks.length ? prev : initialIdx,
      );
    }
    if (months.length > 0) {
      const futureMonths = months.filter((m) => m.hasFutureWeeks).map((m) => m.key);
      const defaultKeys =
        futureMonths.length > 0 ? futureMonths : months.map((m) => m.key);
      setSelectedMonthKeys((prev) => {
        const validPrev = prev.filter((k) => months.some((m) => m.key === k));
        return validPrev.length > 0 ? validPrev : defaultKeys;
      });
    }
  }, [isOpen, weeks, months, allowDoubles]);

  const activeWeek = weeks[selectedWeekIdx] || weeks[0];
  const weekTotalDays =
    scope === "single" && activeWeek ? activeWeek.rosterDates.length : 7;
  const clampedTargetOff = Math.max(0, Math.min(weekTotalDays, targetOffDays));
  const clampedTargetWork = Math.max(0, weekTotalDays - clampedTargetOff);

  useEffect(() => {
    setDayPins({});
    setHasSearched(false);
    setSingleResult({ plans: [] });
  }, [selectedWeekIdx]);

  useEffect(() => {
    setHasSearched(false);
  }, [scope]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  // Group multiResult.weekResults by month for crisp display
  const groupedMultiResults = useMemo(() => {
    if (!multiResult) return [];
    const groups: {
      monthKey: string;
      monthLabel: string;
      items: MultiMonthPlanResult["weekResults"];
    }[] = [];
    for (const wr of multiResult.weekResults) {
      let g = groups.find((x) => x.monthKey === wr.week.monthKey);
      if (!g) {
        const mInfo = months.find((m) => m.key === wr.week.monthKey);
        g = {
          monthKey: wr.week.monthKey,
          monthLabel: mInfo ? mInfo.fullLabel : wr.week.monthLabel,
          items: [],
        };
        groups.push(g);
      }
      g.items.push(wr);
    }
    return groups;
  }, [multiResult, months]);

  if (!isOpen) return null;

  const toggleDayPin = (dateStr: string) => {
    setDayPins((prev) => {
      const cur = prev[dateStr] || "auto";
      const next: DayPinState =
        cur === "auto" ? "off" : cur === "off" ? "work" : "auto";
      return { ...prev, [dateStr]: next };
    });
    setHasSearched(false);
  };

  const toggleWeekdayPin = (dow: number) => {
    setWeekdayPins((prev) => {
      const cur = prev[dow] || "auto";
      const next: DayPinState =
        cur === "auto" ? "off" : cur === "off" ? "work" : "auto";
      return { ...prev, [dow]: next };
    });
    setHasSearched(false);
  };

  const toggleMonthKey = (key: string) => {
    setSelectedMonthKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
    setHasSearched(false);
  };

  const selectAllFutureMonths = () => {
    const futureKeys = months.filter((m) => m.hasFutureWeeks).map((m) => m.key);
    setSelectedMonthKeys(
      futureKeys.length > 0 ? futureKeys : months.map((m) => m.key),
    );
    setHasSearched(false);
  };

  const selectedMonthsFutureWeekCount = months
    .filter((m) => selectedMonthKeys.includes(m.key))
    .reduce((acc, m) => acc + m.futureWeekCount, 0);

  const handleRunOptimizer = () => {
    if (!me) return;

    if (scope === "single") {
      if (!activeWeek) return;
      const output = generateWeekPlans({
        me,
        employees,
        dates,
        week: activeWeek,
        targetOffDays: clampedTargetOff,
        targetWorkDays: clampedTargetWork,
        offPattern,
        returnScope,
        dayPins,
        allowDoubles: planAllowDoubles,
        filters,
        allowShortbacks,
        protectedDays,
        allowSplitDaysOff,
        protectTwoDaysOff,
        protectSingleDaysOff,
        coworkerAllowSplitDaysOff,
        coworkerProtectTwoDaysOff,
        coworkerProtectSingleDaysOff,
        coworkerAllowShortbacks,
      });
      setSingleResult(output);
      setHasSearched(true);
    } else {
      const output = generateMultiMonthPlan({
        me,
        employees,
        dates,
        weeks,
        selectedMonthKeys,
        targetOffDays: clampedTargetOff,
        targetWorkDays: clampedTargetWork,
        offPattern,
        returnScope,
        weekdayPins,
        allowDoubles: planAllowDoubles,
        filters,
        allowShortbacks,
        protectedDays,
        allowSplitDaysOff,
        protectTwoDaysOff,
        protectSingleDaysOff,
        coworkerAllowSplitDaysOff,
        coworkerProtectTwoDaysOff,
        coworkerProtectSingleDaysOff,
        coworkerAllowShortbacks,
      });
      setMultiResult(output);
      setHasSearched(true);
    }
  };

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {}
  };

  const handleCopySinglePlan = (plan: ProposedWeekPlan, weekLabel: string) => {
    const lines: string[] = [
      `Proposed Week Plan (${weekLabel})`,
      `Goal: ${plan.achievedWorkDays} Workdays / ${plan.achievedOffDays} Days Off (${plan.title})`,
      "",
    ];

    if (plan.trades.length === 0) {
      lines.push("No trades needed — your current schedule already matches!");
    } else {
      plan.trades.forEach((t, idx) => {
        lines.push(
          `${idx + 1}. Ask ${t.partnerName}: You cover my ${t.date} (${t.myShiftInfo}) and I'll cover your ${t.returnDate || t.date} (${t.theirShiftInfo})`,
        );
      });
    }

    copyText(plan.id, lines.join("\n"));
  };

  const handleCopyMultiPlan = (res: MultiMonthPlanResult) => {
    const lines: string[] = [
      `Multi-Month Schedule Proposal (${clampedTargetWork} Work / ${clampedTargetOff} Off per week)`,
      `Matched ${res.matchedWeeks} of ${res.totalWeeks} weeks (${res.totalTrades} total trades)`,
      "",
    ];

    let step = 1;
    for (const wr of res.weekResults) {
      lines.push(`--- ${wr.week.label} (${wr.week.monthLabel}) ---`);
      if (!wr.plan || wr.plan.trades.length === 0) {
        lines.push(
          wr.status === "already_matched"
            ? "  Already matches target (0 trades needed)"
            : "  No eligible trades found",
        );
      } else {
        for (const t of wr.plan.trades) {
          lines.push(
            `  ${step}. Ask ${t.partnerName}: Drop ${t.date} (${t.myShiftInfo}) ⇄ Pick up ${t.returnDate || t.date} (${t.theirShiftInfo})`,
          );
          step++;
        }
      }
      lines.push("");
    }

    copyText("multi_all", lines.join("\n"));
  };

  return (
    <div
      className="modal-overlay fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="week-planner-title"
    >
      <div
        className="modal-panel bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-[#1B2B65] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <CalendarRange className="w-5 h-5 text-swa-yellow" />
            </div>
            <div className="min-w-0">
              <h2
                id="week-planner-title"
                className="text-base font-bold text-white leading-tight"
              >
                Propose Your Ideal Week &amp; Multi-Month Schedule
              </h2>
              <p className="text-xs text-blue-200 mt-0.5">
                Set your ideal days off and workdays for one week or apply the same pattern across multiple months.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            aria-label="Close week planner"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-grow bg-slate-50/50">
          {!me || weeks.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-sm">
              Import a schedule and select your crew name first to propose a target week or multi-month plan.
            </div>
          ) : (
            <>
              {/* Scope Toggle: Single Week vs Multiple Months */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-swa-blue">
                      Step 1 — Choose Timeframe
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 mt-0.5">
                      {scope === "single"
                        ? activeWeek.label
                        : `${selectedMonthKeys.length} ${selectedMonthKeys.length === 1 ? "Month" : "Months"} Selected (${selectedMonthsFutureWeekCount} upcoming ${selectedMonthsFutureWeekCount === 1 ? "week" : "weeks"})`}
                    </h3>
                  </div>

                  {/* Mode Switcher */}
                  <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setScope("single")}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                        scope === "single"
                          ? "bg-white text-swa-blue shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <CalendarRange className="w-3.5 h-3.5" />
                      Single Week
                    </button>
                    <button
                      type="button"
                      onClick={() => setScope("multi")}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                        scope === "multi"
                          ? "bg-white text-swa-blue shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Multiple Months
                    </button>
                  </div>
                </div>

                {scope === "single" ? (
                  <>
                    {/* Single Week Picker */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={selectedWeekIdx <= 0}
                        onClick={() => setSelectedWeekIdx((i) => Math.max(0, i - 1))}
                        className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer transition-colors"
                        aria-label="Previous week"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      <select
                        value={selectedWeekIdx}
                        onChange={(e) => setSelectedWeekIdx(Number(e.target.value))}
                        className="flex-grow sm:flex-grow-0 px-3 py-2 text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-swa-blue/30"
                      >
                        {weeks.map((w, idx) => (
                          <option key={w.id} value={idx}>
                            {w.shortLabel} ({w.currentWorkDays}W / {w.currentOffDays} OFF)
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={selectedWeekIdx >= weeks.length - 1}
                        onClick={() =>
                          setSelectedWeekIdx((i) => Math.min(weeks.length - 1, i + 1))
                        }
                        className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer transition-colors"
                        aria-label="Next week"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Current Week 7-Day Interactive Strip */}
                    <div>
                      <div className="flex items-center justify-between mb-2 flex-wrap gap-1">
                        <span className="text-xs font-semibold text-slate-600">
                          Your current week ({activeWeek.currentWorkDays} workdays, {activeWeek.currentOffDays} days off)
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Optional: tap any future day to pin <strong className="text-red-600">Must OFF</strong> or <strong className="text-emerald-700">Must Work</strong>
                        </span>
                      </div>

                      <div className="grid grid-cols-7 gap-1.5">
                        {activeWeek.slots.map((slot) => {
                          const ds = slot.dateStr;
                          const pin = ds ? dayPins[ds] || "auto" : "auto";
                          const isWorking = slot.shifts.length > 0;
                          const disabled = !ds || slot.isPast;

                          return (
                            <button
                              key={`${activeWeek.id}-${slot.dayOfWeek}`}
                              type="button"
                              disabled={disabled}
                              onClick={() => ds && toggleDayPin(ds)}
                              className={`rounded-lg p-2 border text-left transition-all flex flex-col justify-between min-h-[76px] ${
                                disabled
                                  ? "bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed"
                                  : pin === "off"
                                    ? "bg-red-50 border-red-400 ring-2 ring-red-200 cursor-pointer"
                                    : pin === "work"
                                      ? "bg-emerald-50 border-emerald-400 ring-2 ring-emerald-200 cursor-pointer"
                                      : "bg-white border-slate-200 hover:border-swa-blue cursor-pointer"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[10px] font-extrabold uppercase text-slate-500">
                                  {slot.dayLabel}
                                </span>
                                {slot.isPast && ds && (
                                  <Lock className="w-3 h-3 text-slate-400" />
                                )}
                              </div>
                              <div className="text-[11px] font-bold text-slate-800">
                                {slot.monthDayLabel}
                              </div>
                              <div className="mt-1">
                                {!ds ? (
                                  <span className="text-[10px] text-slate-400">N/A</span>
                                ) : isWorking ? (
                                  <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                                    {slot.shifts.length > 1
                                      ? `${slot.shifts.length} Shifts`
                                      : slot.shifts[0].shiftClass}
                                  </span>
                                ) : (
                                  <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                                    OFF
                                  </span>
                                )}
                              </div>
                              {pin !== "auto" && (
                                <div
                                  className={`mt-1 text-[9px] font-black uppercase tracking-wide ${
                                    pin === "off" ? "text-red-700" : "text-emerald-700"
                                  }`}
                                >
                                  {pin === "off" ? "PIN: OFF" : "PIN: WORK"}
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                ) : (
                  /* Multi-Month Selection & Recurring Weekday Pins */
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-slate-700">
                          Select which uploaded months to apply this week proposal to:
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={selectAllFutureMonths}
                            className="text-[11px] font-bold text-swa-blue hover:text-swa-blue-dark underline cursor-pointer"
                          >
                            Select All
                          </button>
                          {selectedMonthKeys.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedMonthKeys([]);
                                setHasSearched(false);
                              }}
                              className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 underline cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                        {months.map((m) => {
                          const isSelected = selectedMonthKeys.includes(m.key);
                          return (
                            <button
                              key={m.key}
                              type="button"
                              disabled={!m.hasFutureWeeks}
                              onClick={() => toggleMonthKey(m.key)}
                              className={`p-2.5 rounded-xl border text-left transition-all ${
                                !m.hasFutureWeeks
                                  ? "bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-60"
                                  : isSelected
                                    ? "bg-swa-blue text-white border-swa-blue shadow-xs cursor-pointer"
                                    : "bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200 cursor-pointer"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-bold">{m.label}</span>
                                {isSelected && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-swa-yellow shrink-0" />
                                )}
                              </div>
                              <div
                                className={`text-[11px] mt-0.5 ${
                                  isSelected ? "text-blue-100" : "text-slate-500"
                                }`}
                              >
                                {m.hasFutureWeeks
                                  ? `${m.futureWeekCount} upcoming ${m.futureWeekCount === 1 ? "week" : "weeks"}`
                                  : "Past month"}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {months.length === 1 && (
                        <p className="text-[11px] text-slate-500">
                          Tip: You currently have 1 month uploaded. Upload additional monthly Excel files (via <strong>Import Data</strong>) anytime to optimize across 2, 3, or more months at once!
                        </p>
                      )}
                    </div>

                    {/* Recurring Weekday Pins across all selected months */}
                    <div className="pt-2 border-t border-slate-100">
                      <div className="flex items-center justify-between mb-2 flex-wrap gap-1">
                        <span className="text-xs font-semibold text-slate-700">
                          Optional: Pin recurring days of the week across all selected months
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Tap any weekday to cycle <strong className="text-red-600">Always OFF</strong> → <strong className="text-emerald-700">Always Work</strong> → Auto
                        </span>
                      </div>

                      <div className="grid grid-cols-7 gap-1.5">
                        {WEEKDAY_LABELS.map((label, dow) => {
                          const pin = weekdayPins[dow] || "auto";
                          return (
                            <button
                              key={label}
                              type="button"
                              onClick={() => toggleWeekdayPin(dow)}
                              className={`py-2.5 px-1.5 rounded-lg border text-center transition-all cursor-pointer ${
                                pin === "off"
                                  ? "bg-red-50 border-red-400 ring-2 ring-red-200 text-red-800"
                                  : pin === "work"
                                    ? "bg-emerald-50 border-emerald-400 ring-2 ring-emerald-200 text-emerald-800"
                                    : "bg-white border-slate-200 hover:border-swa-blue text-slate-700"
                              }`}
                            >
                              <div className="text-xs font-extrabold">{label}</div>
                              <div className="text-[9px] font-bold uppercase tracking-wide mt-0.5">
                                {pin === "off"
                                  ? "OFF"
                                  : pin === "work"
                                    ? "WORK"
                                    : "Auto"}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2: Target Week Mix & Strategy */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4 shadow-xs">
                <span className="text-[11px] font-bold uppercase tracking-wider text-swa-blue block">
                  Step 2 — Propose Your Target Week{scope === "multi" ? " (Applied to Every Selected Week)" : ""}
                </span>

                {/* Quick Presets */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {QUICK_PRESETS.filter((p) => p.off <= weekTotalDays).map((preset) => {
                    const active =
                      clampedTargetOff === preset.off &&
                      clampedTargetWork === weekTotalDays - preset.off;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setTargetOffDays(preset.off);
                          setHasSearched(false);
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? "bg-swa-blue text-white border-swa-blue shadow-sm"
                            : "bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200"
                        }`}
                      >
                        <div className="text-xs font-bold">{preset.label}</div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            active ? "text-blue-100" : "text-slate-500"
                          }`}
                        >
                          {preset.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Custom Days Off / Workdays Steppers */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Requested Days Off / Week
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Out of {weekTotalDays} days per week
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={clampedTargetOff <= 0}
                        onClick={() => {
                          setTargetOffDays((v) => Math.max(0, v - 1));
                          setHasSearched(false);
                        }}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                        aria-label="Decrease days off"
                      >
                        <Minus className="w-3.5 h-3.5 text-slate-700" />
                      </button>
                      <span className="w-7 text-center text-base font-extrabold text-swa-blue tabular-nums">
                        {clampedTargetOff}
                      </span>
                      <button
                        type="button"
                        disabled={clampedTargetOff >= weekTotalDays}
                        onClick={() => {
                          setTargetOffDays((v) => Math.min(weekTotalDays, v + 1));
                          setHasSearched(false);
                        }}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                        aria-label="Increase days off"
                      >
                        <Plus className="w-3.5 h-3.5 text-slate-700" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Requested Workdays / Week
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Automatically balanced to {weekTotalDays} total days
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={clampedTargetWork <= 0}
                        onClick={() => {
                          setTargetOffDays((v) => Math.min(weekTotalDays, v + 1));
                          setHasSearched(false);
                        }}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                        aria-label="Decrease workdays"
                      >
                        <Minus className="w-3.5 h-3.5 text-slate-700" />
                      </button>
                      <span className="w-7 text-center text-base font-extrabold text-emerald-700 tabular-nums">
                        {clampedTargetWork}
                      </span>
                      <button
                        type="button"
                        disabled={clampedTargetWork >= weekTotalDays}
                        onClick={() => {
                          setTargetOffDays((v) => Math.max(0, v - 1));
                          setHasSearched(false);
                        }}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                        aria-label="Increase workdays"
                      >
                        <Plus className="w-3.5 h-3.5 text-slate-700" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Pattern & Relocation Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1.5">
                      Days Off Priority
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "consecutive", label: "Best Stretch" },
                          { id: "weekend", label: "Weekend Off" },
                          { id: "easiest", label: "Fewest Trades" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setOffPattern(opt.id);
                            setHasSearched(false);
                          }}
                          className={`px-2 py-2 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            offPattern === opt.id
                              ? "bg-slate-900 text-white border-slate-900"
                              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1.5">
                      Where Moved Shifts Go
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "both", label: "Flexible" },
                          { id: "same_week_doubles", label: "Doubles Only" },
                          { id: "other_weeks", label: "Other Weeks" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setReturnScope(opt.id);
                            if (opt.id === "same_week_doubles") {
                              setPlanAllowDoubles(true);
                            }
                            setHasSearched(false);
                          }}
                          className={`px-2 py-2 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            returnScope === opt.id
                              ? "bg-slate-900 text-white border-slate-900"
                              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Doubles toggle + Generate CTA */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <label className="flex items-center gap-2 text-xs text-slate-700 font-semibold cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={planAllowDoubles || returnScope === "same_week_doubles"}
                      disabled={returnScope === "same_week_doubles"}
                      onChange={(e) => {
                        setPlanAllowDoubles(e.target.checked);
                        setHasSearched(false);
                      }}
                      className="w-4 h-4 rounded border-slate-300 text-swa-blue focus:ring-swa-blue cursor-pointer"
                    />
                    Allow Doubles (pick up a 2nd shift on a workday to earn extra days off)
                  </label>

                  <button
                    type="button"
                    disabled={scope === "multi" && selectedMonthKeys.length === 0}
                    onClick={handleRunOptimizer}
                    className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-swa-blue hover:bg-swa-blue-dark disabled:opacity-45 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer shrink-0"
                  >
                    <Sparkles className="w-4 h-4 text-swa-yellow" />
                    {scope === "single"
                      ? "Suggest Trades for This Week"
                      : `Suggest Trades Across ${selectedMonthKeys.length} ${selectedMonthKeys.length === 1 ? "Month" : "Months"}`}
                  </button>
                </div>
              </div>

              {/* Step 3: Optimizer Results — SINGLE WEEK MODE */}
              {hasSearched && scope === "single" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Suggested Trade Plans ({singleResult.plans.length})
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Respects same-year, seniority (SR), and your active protection rules
                    </span>
                  </div>

                  {singleResult.warning && (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>{singleResult.warning}</span>
                    </div>
                  )}

                  {!singleResult.warning && singleResult.plans.length === 0 && (
                    <div className="p-6 rounded-xl bg-white border border-slate-200 text-center space-y-2">
                      <AlertTriangle className="w-7 h-7 text-amber-500 mx-auto" />
                      <div className="text-sm font-bold text-slate-900">
                        No eligible trade combinations found for this exact week setup
                      </div>
                      <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                        Try switching <strong>Where Moved Shifts Go</strong> to{" "}
                        <strong>Flexible</strong>, enabling{" "}
                        <strong>Allow Doubles</strong>, unpinning specific days, or loosening coworker protections in the sidebar.
                      </p>
                    </div>
                  )}

                  {singleResult.plans.map((plan, idx) => (
                    <PlanCard
                      key={plan.id}
                      plan={plan}
                      badgeText={
                        idx === 0
                          ? plan.isComplete
                            ? "Best Plan"
                            : "Closest Plan"
                          : plan.isComplete
                            ? `Option ${idx + 1}`
                            : "Partial Match"
                      }
                      copied={copiedId === plan.id}
                      onCopy={() => handleCopySinglePlan(plan, activeWeek.label)}
                      onLoadFinder={() => {
                        onLoadPlanDaysIntoFinder(plan);
                        onClose();
                      }}
                      onApply={() => {
                        onApplyPlanToCalendar(plan);
                        onClose();
                      }}
                    />
                  ))}
                </div>
              )}

              {/* Step 3: Optimizer Results — MULTI-MONTH MODE */}
              {hasSearched && scope === "multi" && multiResult && (
                <div className="space-y-5">
                  {multiResult.warning && (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>{multiResult.warning}</span>
                    </div>
                  )}

                  {multiResult.totalWeeks > 0 && (
                    <>
                      {/* Multi-Month Summary Banner */}
                      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-swa-blue text-white">
                                Multi-Month Plan
                              </span>
                              <h3 className="text-sm font-bold text-slate-900">
                                {multiResult.matchedWeeks} of {multiResult.totalWeeks}{" "}
                                {multiResult.totalWeeks === 1 ? "week" : "weeks"} fully matched ({clampedTargetWork}W / {clampedTargetOff} OFF)
                              </h3>
                            </div>
                            <p className="text-xs text-slate-500 mt-1">
                              Every week is solved sequentially so trades never conflict across weeks or cross calendar years.
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopyMultiPlan(multiResult)}
                              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer transition-colors"
                            >
                              {copiedId === "multi_all" ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  Copied Full Plan
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  Copy Full Plan
                                </>
                              )}
                            </button>

                            {multiResult.combinedPlan && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onLoadPlanDaysIntoFinder(multiResult.combinedPlan!);
                                    onClose();
                                  }}
                                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-white border border-swa-blue/40 hover:bg-blue-50 text-swa-blue-dark cursor-pointer transition-colors"
                                >
                                  <Filter className="w-3.5 h-3.5" />
                                  Load All Days
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onApplyPlanToCalendar(multiResult.combinedPlan!);
                                    onClose();
                                  }}
                                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-swa-blue hover:bg-swa-blue-dark text-white cursor-pointer transition-colors shadow-xs"
                                >
                                  <CalendarSync className="w-3.5 h-3.5" />
                                  Apply All ({multiResult.totalTrades}) to Calendar
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Quick KPIs */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-center">
                          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                            <div className="text-base font-extrabold text-swa-blue tabular-nums">
                              {multiResult.totalTrades}
                            </div>
                            <div className="text-[11px] font-semibold text-slate-500">
                              Total Trades
                            </div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                            <div className="text-base font-extrabold text-emerald-700 tabular-nums">
                              {multiResult.totalOffDaysAchieved}
                            </div>
                            <div className="text-[11px] font-semibold text-slate-500">
                              Total Days Off
                            </div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                            <div className="text-base font-extrabold text-slate-800 tabular-nums">
                              {multiResult.partnerCount}
                            </div>
                            <div className="text-[11px] font-semibold text-slate-500">
                              Coworkers Involved
                            </div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                            <div className="text-base font-extrabold text-amber-700 tabular-nums">
                              {multiResult.doubleCount}
                            </div>
                            <div className="text-[11px] font-semibold text-slate-500">
                              Doubles Used
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Month-by-Month Week Breakdown */}
                      {groupedMultiResults.map((group) => (
                        <div key={group.monthKey} className="space-y-3">
                          <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                            <h4 className="text-sm font-extrabold text-slate-900">
                              {group.monthLabel}
                            </h4>
                            <span className="text-xs font-semibold text-slate-500">
                              {group.items.length}{" "}
                              {group.items.length === 1 ? "week" : "weeks"}
                            </span>
                          </div>

                          {group.items.map((wr) =>
                            wr.plan ? (
                              <PlanCard
                                key={wr.week.id}
                                plan={wr.plan}
                                headerOverride={wr.week.label}
                                badgeText={
                                  wr.status === "already_matched"
                                    ? "Already Set"
                                    : wr.status === "matched"
                                      ? "Matched"
                                      : "Partial"
                                }
                                copied={copiedId === wr.plan.id}
                                onCopy={() =>
                                  handleCopySinglePlan(wr.plan!, wr.week.label)
                                }
                                onLoadFinder={() => {
                                  onLoadPlanDaysIntoFinder(wr.plan!);
                                  onClose();
                                }}
                                onApply={() => {
                                  onApplyPlanToCalendar(wr.plan!);
                                  onClose();
                                }}
                              />
                            ) : (
                              <div
                                key={wr.week.id}
                                className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                              >
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                                      No Eligible Trades
                                    </span>
                                    <span className="text-sm font-bold text-slate-900">
                                      {wr.week.label}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-500 mt-1">
                                    {wr.warning ||
                                      `Currently ${wr.week.currentWorkDays} workdays / ${wr.week.currentOffDays} days off. No rule-compliant swaps found for this week under current protections.`}
                                  </p>
                                </div>
                              </div>
                            ),
                          )}
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  badgeText,
  headerOverride,
  copied,
  onCopy,
  onLoadFinder,
  onApply,
}: {
  key?: string;
  plan: ProposedWeekPlan;
  badgeText: string;
  headerOverride?: string;
  copied: boolean;
  onCopy: () => void;
  onLoadFinder: () => void;
  onApply: () => void;
}) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
      {/* Plan Header */}
      <div className="px-4 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded ${
                plan.isComplete
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {badgeText}
            </span>
            <h4 className="text-sm font-bold text-slate-900">
              {headerOverride ? `${headerOverride} — ${plan.title}` : plan.title}
            </h4>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">{plan.subtitle}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={onCopy}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy
              </>
            )}
          </button>
          {plan.trades.length > 0 && (
            <>
              <button
                type="button"
                onClick={onLoadFinder}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-swa-blue/40 hover:bg-blue-50 text-swa-blue-dark cursor-pointer transition-colors"
                title="Select these drop/work days on the calendar to inspect all coworker options"
              >
                <Filter className="w-3.5 h-3.5" />
                View in Finder
              </button>
              <button
                type="button"
                onClick={onApply}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-swa-blue hover:bg-swa-blue-dark text-white cursor-pointer transition-colors shadow-xs"
                title="Preview these trades on your calendar (can be undone with Undo)"
              >
                <CalendarSync className="w-3.5 h-3.5" />
                Apply to Calendar
              </button>
            </>
          )}
        </div>
      </div>

      {/* Resulting 7-Day Week Preview */}
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-7 gap-1.5">
          {plan.weekPreview.map((day) => {
            const isOff = day.dateStr && day.afterShifts.length === 0;
            return (
              <div
                key={`${plan.id}-${day.dayOfWeek}`}
                className={`rounded-lg p-2 border text-center ${
                  !day.dateStr
                    ? "bg-slate-50 border-slate-200 opacity-50"
                    : isOff
                      ? day.changed
                        ? "bg-emerald-50 border-emerald-300"
                        : "bg-slate-50 border-slate-200"
                      : day.isDouble
                        ? "bg-amber-50 border-amber-300"
                        : day.changed
                          ? "bg-blue-50 border-blue-300"
                          : "bg-white border-slate-200"
                }`}
              >
                <div className="text-[10px] font-extrabold uppercase text-slate-500">
                  {day.dayLabel}
                </div>
                <div className="text-[11px] font-bold text-slate-800">
                  {day.monthDayLabel}
                </div>
                <div className="mt-1.5">
                  {!day.dateStr ? (
                    <span className="text-[10px] text-slate-400">—</span>
                  ) : isOff ? (
                    <span
                      className={`inline-block text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                        day.changed
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      {day.changed ? "NEW OFF" : "OFF"}
                    </span>
                  ) : (
                    <div className="space-y-0.5">
                      {day.afterShifts.map((s) => (
                        <div
                          key={s.id}
                          className={`text-[9px] font-bold px-1 py-0.5 rounded truncate ${
                            day.isDouble
                              ? "bg-amber-200/80 text-amber-950"
                              : "bg-blue-100 text-blue-900"
                          }`}
                          title={`${s.startTime}-${s.endTime} (${s.shiftClass})`}
                        >
                          {s.startTime} {s.shiftClass}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Step-by-Step Trades */}
        {plan.trades.length > 0 ? (
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Trades Needed ({plan.trades.length})
            </div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {plan.trades.map((trade: TradeMatch, tIdx: number) => (
                <div
                  key={`${plan.id}-t-${tIdx}`}
                  className="px-3.5 py-2.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    <span className="w-5 h-5 rounded-full bg-swa-blue text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                      {tIdx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900">
                        Swap with {trade.partnerName}
                      </div>
                      <div className="text-slate-600 flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span>
                          Drop <strong className="text-red-700">{trade.date}</strong> ({trade.myShiftInfo})
                        </span>
                        <ArrowRightLeft className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>
                          Pick up{" "}
                          <strong className="text-emerald-700">
                            {trade.returnDate || trade.date}
                          </strong>{" "}
                          ({trade.theirShiftInfo})
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {trade.isShortback && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-red-100 text-red-700">
                        Shortback
                      </span>
                    )}
                    {(trade.droppedHoliday || trade.pickedUpHoliday) && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                        Holiday
                      </span>
                    )}
                    {!trade.isShortback && (
                      <span className="text-[10px] font-semibold text-emerald-700 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Clean
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            Your current schedule for this week already matches your target!
          </div>
        )}

        {plan.externalImpactDates.length > 0 && (
          <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            <strong className="text-slate-800">Other weeks affected:</strong>{" "}
            {plan.externalImpactDates
              .map((e) => `${e.action} on ${e.date} (${e.shiftInfo})`)
              .join(" · ")}
          </div>
        )}
      </div>
    </div>
  );
}
