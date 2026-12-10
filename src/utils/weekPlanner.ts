import { Employee, Shift, TradeMatch } from "../types";
import { resolveDateInRoster } from "./parser";
import { findTrades, isFuture, isSameCalendarYear } from "./tradeLogic";

export type OffPatternPreference = "consecutive" | "weekend" | "easiest";
export type ReturnScopePreference = "both" | "same_week_doubles" | "other_weeks";
export type DayPinState = "auto" | "off" | "work";

export interface WeekSlot {
  dayOfWeek: number; // 0 = Sun .. 6 = Sat
  dayLabel: string;
  dateStr: string | null; // roster date string, or null if not in uploaded roster
  monthDayLabel: string;
  isPast: boolean;
  shifts: Shift[];
}

export interface RosterWeek {
  id: string;
  label: string;
  shortLabel: string;
  monthKey: string; // YYYY-MM (majority month of dates in this week)
  monthLabel: string; // e.g. "Dec 2026"
  startDate: Date;
  slots: WeekSlot[];
  rosterDates: string[];
  currentWorkDays: number;
  currentOffDays: number;
  hasFutureDates: boolean;
}

export interface RosterMonth {
  key: string; // YYYY-MM
  label: string; // e.g. "Dec 2026"
  fullLabel: string; // e.g. "December 2026"
  year: number;
  monthIndex: number; // 0..11
  weeks: RosterWeek[];
  futureWeekCount: number;
  hasFutureWeeks: boolean;
}

export interface WeekPlanDayPreview {
  dayOfWeek: number;
  dayLabel: string;
  dateStr: string | null;
  monthDayLabel: string;
  beforeShifts: Shift[];
  afterShifts: Shift[];
  changed: boolean;
  isDouble: boolean;
}

export interface ProposedWeekPlan {
  id: string;
  title: string;
  subtitle: string;
  isComplete: boolean;
  achievedWorkDays: number;
  achievedOffDays: number;
  targetWorkDays: number;
  targetOffDays: number;
  longestOffStreak: number;
  trades: TradeMatch[];
  externalImpactDates: { date: string; action: "Added Shift" | "Dropped Shift"; shiftInfo: string }[];
  weekPreview: WeekPlanDayPreview[];
  dropDates: string[];
  returnDates: string[];
  partnerCount: number;
  shortbackCount: number;
  doubleCount: number;
  score: number;
}

export interface WeekPlanRequest {
  me: Employee;
  employees: Employee[];
  dates: string[];
  week: RosterWeek;
  targetOffDays: number;
  targetWorkDays: number;
  offPattern: OffPatternPreference;
  returnScope: ReturnScopePreference;
  dayPins: Record<string, DayPinState>;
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
  maxLayouts?: number;
}

export interface MultiMonthPlanRequest
  extends Omit<WeekPlanRequest, "week" | "dayPins" | "maxLayouts"> {
  weeks: RosterWeek[];
  selectedMonthKeys: string[];
  weekdayPins: Record<number, DayPinState>;
}

export interface MultiMonthWeekResult {
  week: RosterWeek;
  status: "matched" | "already_matched" | "partial" | "no_trades";
  plan: ProposedWeekPlan | null;
  warning?: string;
}

export interface MultiMonthPlanResult {
  weekResults: MultiMonthWeekResult[];
  allTrades: TradeMatch[];
  combinedPlan: ProposedWeekPlan | null;
  totalWeeks: number;
  matchedWeeks: number;
  partialWeeks: number;
  totalTrades: number;
  partnerCount: number;
  shortbackCount: number;
  doubleCount: number;
  totalOffDaysAchieved: number;
  totalWorkDaysAchieved: number;
  warning?: string;
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const MONTH_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function formatMonthDay(d: Date): string {
  return `${MONTH_SHORT[d.getMonth()]} ${d.getDate()}`;
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function extractRosterWeeks(me: Employee | undefined, dates: string[]): RosterWeek[] {
  if (!me || dates.length === 0) return [];
  const defaultYear = new Date().getFullYear();

  const weekMap = new Map<
    string,
    {
      sunday: Date;
      datesByDow: Map<number, { dateStr: string; dateObj: Date }>;
    }
  >();

  for (const ds of dates) {
    const parsed = resolveDateInRoster(ds, dates, defaultYear);
    if (!parsed) continue;
    const dateObj = new Date(parsed.year, parsed.month - 1, parsed.date);
    const dow = dateObj.getDay();
    const sunday = new Date(dateObj);
    sunday.setDate(dateObj.getDate() - dow);
    sunday.setHours(0, 0, 0, 0);

    const wKey = dateKey(sunday);
    if (!weekMap.has(wKey)) {
      weekMap.set(wKey, { sunday, datesByDow: new Map() });
    }
    weekMap.get(wKey)!.datesByDow.set(dow, { dateStr: ds, dateObj });
  }

  const weeks: RosterWeek[] = [];
  const sortedEntries = Array.from(weekMap.entries()).sort(
    (a, b) => a[1].sunday.getTime() - b[1].sunday.getTime(),
  );

  for (const [wKey, info] of sortedEntries) {
    const slots: WeekSlot[] = [];
    const rosterDates: string[] = [];
    let currentWorkDays = 0;
    let currentOffDays = 0;
    let hasFutureDates = false;

    for (let dow = 0; dow < 7; dow++) {
      const slotDate = new Date(info.sunday);
      slotDate.setDate(info.sunday.getDate() + dow);
      const match = info.datesByDow.get(dow);

      if (match) {
        const shifts = me.schedule[match.dateStr]?.shifts || [];
        const future = isFuture(match.dateStr, dates);
        if (future) hasFutureDates = true;
        if (shifts.length > 0) currentWorkDays++;
        else currentOffDays++;
        rosterDates.push(match.dateStr);
        slots.push({
          dayOfWeek: dow,
          dayLabel: DAY_LABELS[dow],
          dateStr: match.dateStr,
          monthDayLabel: formatMonthDay(match.dateObj),
          isPast: !future,
          shifts,
        });
      } else {
        slots.push({
          dayOfWeek: dow,
          dayLabel: DAY_LABELS[dow],
          dateStr: null,
          monthDayLabel: formatMonthDay(slotDate),
          isPast: true,
          shifts: [],
        });
      }
    }

    // Only include weeks that have at least 4 roster days (skip tiny 1-2 day edge stubs unless roster itself is tiny)
    if (rosterDates.length < 4 && dates.length >= 7) continue;

    const saturday = new Date(info.sunday);
    saturday.setDate(info.sunday.getDate() + 6);
    const label = `${formatMonthDay(info.sunday)} – ${formatMonthDay(saturday)}, ${saturday.getFullYear()}`;
    const shortLabel = `${formatMonthDay(info.sunday)} – ${formatMonthDay(saturday)}`;

    // Determine majority month across roster dates in this week
    const monthCounts = new Map<string, { count: number; year: number; monthIndex: number }>();
    for (const entry of info.datesByDow.values()) {
      const y = entry.dateObj.getFullYear();
      const m = entry.dateObj.getMonth();
      const mk = `${y}-${String(m + 1).padStart(2, "0")}`;
      const existing = monthCounts.get(mk);
      if (existing) existing.count++;
      else monthCounts.set(mk, { count: 1, year: y, monthIndex: m });
    }
    let bestMonth = {
      key: `${info.sunday.getFullYear()}-${String(info.sunday.getMonth() + 1).padStart(2, "0")}`,
      year: info.sunday.getFullYear(),
      monthIndex: info.sunday.getMonth(),
      count: -1,
    };
    for (const [mk, infoM] of monthCounts.entries()) {
      if (infoM.count > bestMonth.count) {
        bestMonth = {
          key: mk,
          year: infoM.year,
          monthIndex: infoM.monthIndex,
          count: infoM.count,
        };
      }
    }

    weeks.push({
      id: wKey,
      label,
      shortLabel,
      monthKey: bestMonth.key,
      monthLabel: `${MONTH_SHORT[bestMonth.monthIndex]} ${bestMonth.year}`,
      startDate: info.sunday,
      slots,
      rosterDates,
      currentWorkDays,
      currentOffDays,
      hasFutureDates,
    });
  }

  return weeks;
}

export function extractRosterMonths(weeks: RosterWeek[]): RosterMonth[] {
  const map = new Map<string, RosterMonth>();
  for (const w of weeks) {
    const [yearStr, monthStr] = w.monthKey.split("-");
    const year = parseInt(yearStr, 10);
    const monthIndex = parseInt(monthStr, 10) - 1;
    let bucket = map.get(w.monthKey);
    if (!bucket) {
      bucket = {
        key: w.monthKey,
        label: `${MONTH_SHORT[monthIndex]} ${year}`,
        fullLabel: `${MONTH_FULL[monthIndex]} ${year}`,
        year,
        monthIndex,
        weeks: [],
        futureWeekCount: 0,
        hasFutureWeeks: false,
      };
      map.set(w.monthKey, bucket);
    }
    bucket.weeks.push(w);
    if (w.hasFutureDates) {
      bucket.futureWeekCount++;
      bucket.hasFutureWeeks = true;
    }
  }
  return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
}

function cloneEmployees(employees: Employee[]): Employee[] {
  return employees.map((emp) => {
    const clonedSchedule: Employee["schedule"] = {};
    for (const [d, day] of Object.entries(emp.schedule)) {
      clonedSchedule[d] = {
        date: day.date,
        isHoliday: day.isHoliday,
        shifts: [...day.shifts],
      };
    }
    return { name: emp.name, schedule: clonedSchedule };
  });
}

function applyTradeToSimRoster(
  simEmployees: Employee[],
  meName: string,
  trade: TradeMatch,
): Employee[] {
  const next = cloneEmployees(simEmployees);
  const meEmp = next.find((e) => e.name === meName);
  const partnerEmp = next.find((e) => e.name === trade.partnerName);
  if (!meEmp || !partnerEmp) return next;

  const myDropDate = trade.date;
  const theirDropDate = trade.returnDate || trade.date;

  if (trade.myShift) {
    const myDay = meEmp.schedule[myDropDate];
    if (myDay) {
      myDay.shifts = myDay.shifts.filter((s) => s.id !== trade.myShift!.id);
    }
    const partnerDay = partnerEmp.schedule[myDropDate];
    if (partnerDay) {
      partnerDay.shifts = [...partnerDay.shifts, trade.myShift];
    }
  }

  if (trade.theirShift) {
    const partnerReturnDay = partnerEmp.schedule[theirDropDate];
    if (partnerReturnDay) {
      partnerReturnDay.shifts = partnerReturnDay.shifts.filter(
        (s) => s.id !== trade.theirShift!.id,
      );
    }
    const myReturnDay = meEmp.schedule[theirDropDate];
    if (myReturnDay) {
      myReturnDay.shifts = [...myReturnDay.shifts, trade.theirShift];
    }
  }

  return next;
}

function computeLongestOffStreak(
  weekSlots: WeekSlot[],
  offDatesSet: Set<string>,
): number {
  let best = 0;
  let cur = 0;
  for (const slot of weekSlots) {
    if (slot.dateStr && offDatesSet.has(slot.dateStr)) {
      cur++;
      if (cur > best) best = cur;
    } else {
      cur = 0;
    }
  }
  return best;
}

function describeOffStreak(weekSlots: WeekSlot[], offDatesSet: Set<string>): string {
  const ranges: string[] = [];
  let startIdx = -1;

  for (let i = 0; i < weekSlots.length; i++) {
    const s = weekSlots[i];
    const isOff = Boolean(s.dateStr && offDatesSet.has(s.dateStr));
    if (isOff && startIdx === -1) {
      startIdx = i;
    } else if (!isOff && startIdx !== -1) {
      const endIdx = i - 1;
      ranges.push(
        startIdx === endIdx
          ? weekSlots[startIdx].dayLabel
          : `${weekSlots[startIdx].dayLabel}–${weekSlots[endIdx].dayLabel}`,
      );
      startIdx = -1;
    }
  }
  if (startIdx !== -1) {
    const endIdx = weekSlots.length - 1;
    ranges.push(
      startIdx === endIdx
        ? weekSlots[startIdx].dayLabel
        : `${weekSlots[startIdx].dayLabel}–${weekSlots[endIdx].dayLabel}`,
    );
  }
  return ranges.length > 0 ? `${ranges.join(", ")} Off` : "Working All Week";
}

function combinations<T>(items: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (k < 0 || k > items.length) return [];
  const result: T[][] = [];
  function backtrack(start: number, current: T[]) {
    if (current.length === k) {
      result.push([...current]);
      return;
    }
    for (let i = start; i <= items.length - (k - current.length); i++) {
      current.push(items[i]);
      backtrack(i + 1, current);
      current.pop();
    }
  }
  backtrack(0, []);
  return result;
}

export function generateWeekPlans(req: WeekPlanRequest): {
  plans: ProposedWeekPlan[];
  warning?: string;
} {
  const {
    me,
    employees,
    dates,
    week,
    targetOffDays,
    targetWorkDays,
    offPattern,
    returnScope,
    dayPins,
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
  } = req;

  const rosterSlots = week.slots.filter((s) => s.dateStr !== null);
  const weekDateSet = new Set(week.rosterDates);

  // Determine forced OFF and forced WORK days (past days cannot change, plus user pins)
  const forcedOff: string[] = [];
  const forcedWork: string[] = [];
  const flexibleDates: string[] = [];

  for (const slot of rosterSlots) {
    const ds = slot.dateStr!;
    const currentlyWorking = slot.shifts.length > 0;

    if (slot.isPast) {
      if (currentlyWorking) forcedWork.push(ds);
      else forcedOff.push(ds);
      continue;
    }

    const pin = dayPins[ds] || "auto";
    if (pin === "off") forcedOff.push(ds);
    else if (pin === "work") forcedWork.push(ds);
    else flexibleDates.push(ds);
  }

  const clampedTargetOff = Math.max(0, Math.min(rosterSlots.length, targetOffDays));
  const neededExtraOff = clampedTargetOff - forcedOff.length;

  if (neededExtraOff < 0) {
    return {
      plans: [],
      warning: `You already have ${forcedOff.length} fixed/pinned off days this week, which is more than your requested ${clampedTargetOff} days off. Unpin a day or increase Days Off.`,
    };
  }
  if (neededExtraOff > flexibleDates.length) {
    return {
      plans: [],
      warning: `With ${forcedWork.length} fixed/pinned workdays this week, the maximum achievable days off is ${rosterSlots.length - forcedWork.length}. Unpin a workday or adjust your target.`,
    };
  }

  const effectiveAllowDoubles =
    allowDoubles || returnScope === "same_week_doubles";

  if (returnScope === "same_week_doubles" && targetWorkDays === 0 && targetOffDays > week.currentOffDays) {
    return {
      plans: [],
      warning:
        "You can't stack doubles inside a week with 0 workdays. Switch 'Where Moved Shifts Go' to 'Another Week' or 'Flexible (Both)'.",
    };
  }

  // Generate all valid candidate OFF-day combinations for this 7-day week (max C(7,3) = 35!)
  const extraOffCombos = combinations(flexibleDates, neededExtraOff);

  interface CandidateLayout {
    offSet: Set<string>;
    workSet: Set<string>;
    shiftsToDropCount: number;
    daysToFillCount: number;
    longestStreak: number;
    weekendOffCount: number;
    layoutScore: number;
  }

  const layouts: CandidateLayout[] = extraOffCombos.map((extraOff) => {
    const offSet = new Set([...forcedOff, ...extraOff]);
    const workSet = new Set(
      week.rosterDates.filter((d) => !offSet.has(d)),
    );

    let shiftsToDropCount = 0;
    let daysToFillCount = 0;
    let weekendOffCount = 0;

    for (const slot of rosterSlots) {
      const ds = slot.dateStr!;
      const wantOff = offSet.has(ds);
      const curShifts = slot.shifts.length;

      if (wantOff && curShifts > 0) shiftsToDropCount += curShifts;
      if (!wantOff && curShifts === 0) daysToFillCount += 1;
      if (wantOff && (slot.dayOfWeek === 0 || slot.dayOfWeek === 5 || slot.dayOfWeek === 6)) {
        weekendOffCount += slot.dayOfWeek === 6 || slot.dayOfWeek === 0 ? 1.5 : 1;
      }
    }

    const longestStreak = computeLongestOffStreak(week.slots, offSet);
    const totalMoves = shiftsToDropCount + daysToFillCount;

    let layoutScore = 0;
    if (offPattern === "consecutive") {
      layoutScore = longestStreak * 30 - totalMoves * 8 + weekendOffCount * 4;
    } else if (offPattern === "weekend") {
      layoutScore = weekendOffCount * 28 + longestStreak * 12 - totalMoves * 8;
    } else {
      // easiest
      layoutScore = -totalMoves * 25 + longestStreak * 8 + weekendOffCount * 3;
    }

    return {
      offSet,
      workSet,
      shiftsToDropCount,
      daysToFillCount,
      longestStreak,
      weekendOffCount,
      layoutScore,
    };
  });

  // Sort and evaluate top candidate layouts
  layouts.sort((a, b) => b.layoutScore - a.layoutScore);
  const topLayouts = layouts.slice(0, req.maxLayouts ?? 16);

  const rawPlans: ProposedWeekPlan[] = [];
  const usedPlanSignatures = new Set<string>();

  for (const layout of topLayouts) {
    // Identify shifts in offSet that must be dropped, and off days in workSet that must be filled
    const dropTasks: { date: string; shiftId: string }[] = [];
    const fillDays: string[] = [];

    for (const slot of rosterSlots) {
      const ds = slot.dateStr!;
      if (slot.isPast) continue;
      if (layout.offSet.has(ds) && slot.shifts.length > 0) {
        for (const sh of slot.shifts) {
          dropTasks.push({ date: ds, shiftId: sh.id });
        }
      } else if (layout.workSet.has(ds) && slot.shifts.length === 0) {
        fillDays.push(ds);
      }
    }

    // If current schedule already matches this layout with 0 trades needed
    if (dropTasks.length === 0 && fillDays.length === 0) {
      const preview = buildWeekPreview(week, me, me);
      const streak = computeLongestOffStreak(week.slots, layout.offSet);
      const desc = describeOffStreak(week.slots, layout.offSet);
      const sig = `NO_TRADE:${Array.from(layout.offSet).sort().join(",")}`;
      if (!usedPlanSignatures.has(sig)) {
        usedPlanSignatures.add(sig);
        rawPlans.push({
          id: sig,
          title: `Already Matched (${desc})`,
          subtitle: "Your current schedule already hits this target with 0 trades needed.",
          isComplete: true,
          achievedWorkDays: layout.workSet.size,
          achievedOffDays: layout.offSet.size,
          targetWorkDays,
          targetOffDays: clampedTargetOff,
          longestOffStreak: streak,
          trades: [],
          externalImpactDates: [],
          weekPreview: preview,
          dropDates: [],
          returnDates: [],
          partnerCount: 0,
          shortbackCount: 0,
          doubleCount: 0,
          score: 1000 + layout.layoutScore,
        });
      }
      continue;
    }

    // Sequentially solve dropTasks & fillDays on a simulated roster
    let simEmployees = cloneEmployees(employees);
    const chosenTrades: TradeMatch[] = [];
    const remainingFillDays = new Set<string>(fillDays);
    let missedSteps = 0;

    // Step 1: Drop shifts that fall on desired OFF days
    for (const task of dropTasks) {
      const simMe = simEmployees.find((e) => e.name === me.name);
      if (!simMe) break;

      const currentShiftsOnDay = simMe.schedule[task.date]?.shifts || [];
      const targetShift = currentShiftsOnDay.find((s) => s.id === task.shiftId);
      if (!targetShift) continue;

      // Protect desired OFF days inside this week so return shifts never land on them
      const dynamicProtected = Array.from(
        new Set([
          ...protectedDays,
          ...Array.from(layout.offSet),
        ]),
      );

      const doubleGiveAwayOverride: Record<string, string> | undefined =
        currentShiftsOnDay.length > 1
          ? { [task.date]: `${targetShift.startTime}-${targetShift.endTime}` }
          : undefined;

      const candidates = findTrades(
        simMe,
        simEmployees,
        dates,
        effectiveAllowDoubles,
        filters,
        allowShortbacks,
        "Cross-Day Swap",
        dynamicProtected,
        allowSplitDaysOff,
        protectTwoDaysOff,
        protectSingleDaysOff,
        doubleGiveAwayOverride,
        [task.date],
        coworkerAllowSplitDaysOff,
        coworkerProtectTwoDaysOff,
        coworkerProtectSingleDaysOff,
        coworkerAllowShortbacks,
      ).filter((t) => {
        if (!t.returnDate || !t.myShift || !t.theirShift) return false;
        if (t.myShift.id !== targetShift.id) return false;
        if (!isFuture(t.returnDate, dates)) return false;
        if (!isSameCalendarYear(t.date, t.returnDate, dates)) return false;
        if (layout.offSet.has(t.returnDate)) return false;

        // Enforce returnScope unless the returnDate directly fills a requested workday in this week
        const fillsNeededDay = remainingFillDays.has(t.returnDate);
        if (fillsNeededDay) return true;

        const inSameWeek = weekDateSet.has(t.returnDate);
        if (returnScope === "same_week_doubles") {
          return inSameWeek && layout.workSet.has(t.returnDate);
        }
        if (returnScope === "other_weeks") {
          return !inSameWeek;
        }
        // "both": either a workday inside this week (double) or a date in another week
        return !inSameWeek || layout.workSet.has(t.returnDate);
      });

      if (candidates.length === 0) {
        missedSteps++;
        continue;
      }

      const existingPartners = new Set(chosenTrades.map((ct) => ct.partnerName));

      // Score candidate trades to pick the cleanest, easiest swap
      candidates.sort((a, b) => {
        const scoreTrade = (t: TradeMatch) => {
          let s = 0;
          const rDate = t.returnDate!;
          const myExistingReturnShifts = simMe.schedule[rDate]?.shifts || [];
          const createsDouble = myExistingReturnShifts.length > 0;
          const fillsNeeded = remainingFillDays.has(rDate);
          const inSameWeek = weekDateSet.has(rDate);

          if (fillsNeeded) s += 80;
          if (!t.isShortback) s += 25;
          else s -= 30;

          if (t.myShift && t.theirShift && t.myShift.shiftClass === t.theirShift.shiftClass) {
            s += 14;
          }

          if (returnScope === "same_week_doubles" && inSameWeek) {
            s += 20;
          } else if (!createsDouble) {
            s += 18;
          } else {
            s -= 6; // Slight preference for non-doubles when "both" is selected
          }

          if (existingPartners.has(t.partnerName)) {
            s += 8; // Easier to coordinate fewer coworkers
          }

          if (t.pickedUpHoliday && !t.droppedHoliday) s += 12;
          if (t.droppedHoliday && !t.pickedUpHoliday) s -= 12;

          return s;
        };
        return scoreTrade(b) - scoreTrade(a);
      });

      const bestTrade = candidates[0];
      chosenTrades.push(bestTrade);
      simEmployees = applyTradeToSimRoster(simEmployees, me.name, bestTrade);
      if (bestTrade.returnDate && remainingFillDays.has(bestTrade.returnDate)) {
        remainingFillDays.delete(bestTrade.returnDate);
      }
    }

    // Step 2: If there are still target workdays inside the week that need shifts picked up,
    // trade away a future shift from OUTSIDE this week in exchange for a shift on that fillDay.
    if (remainingFillDays.size > 0) {
      const simMeForOutside = simEmployees.find((e) => e.name === me.name);
      const outsideWorkDates = simMeForOutside
        ? dates.filter(
            (d) =>
              !weekDateSet.has(d) &&
              isFuture(d, dates) &&
              (simMeForOutside.schedule[d]?.shifts.length || 0) > 0 &&
              !protectedDays.includes(d),
          )
        : [];

      for (const fillDate of Array.from(remainingFillDays)) {
        const simMe = simEmployees.find((e) => e.name === me.name);
        if (!simMe) break;
        if ((simMe.schedule[fillDate]?.shifts.length || 0) > 0) {
          remainingFillDays.delete(fillDate);
          continue;
        }

        const eligibleOutsideDrops = outsideWorkDates.filter(
          (d) =>
            (simMe.schedule[d]?.shifts.length || 0) > 0 &&
            isSameCalendarYear(d, fillDate, dates),
        );

        if (eligibleOutsideDrops.length === 0) {
          missedSteps++;
          continue;
        }

        const fillCandidates = findTrades(
          simMe,
          simEmployees,
          dates,
          effectiveAllowDoubles,
          filters,
          allowShortbacks,
          "Cross-Day Swap",
          protectedDays,
          allowSplitDaysOff,
          protectTwoDaysOff,
          protectSingleDaysOff,
          undefined,
          eligibleOutsideDrops,
          coworkerAllowSplitDaysOff,
          coworkerProtectTwoDaysOff,
          coworkerProtectSingleDaysOff,
          coworkerAllowShortbacks,
        ).filter(
          (t) =>
            t.returnDate === fillDate &&
            Boolean(t.myShift) &&
            Boolean(t.theirShift),
        );

        if (fillCandidates.length === 0) {
          missedSteps++;
          continue;
        }

        fillCandidates.sort((a, b) => {
          const scoreFill = (t: TradeMatch) => {
            let s = 0;
            if (!t.isShortback) s += 25;
            else s -= 30;
            if (t.myShift && t.theirShift && t.myShift.shiftClass === t.theirShift.shiftClass) {
              s += 15;
            }
            return s;
          };
          return scoreFill(b) - scoreFill(a);
        });

        const bestFill = fillCandidates[0];
        chosenTrades.push(bestFill);
        simEmployees = applyTradeToSimRoster(simEmployees, me.name, bestFill);
        remainingFillDays.delete(fillDate);
      }
    }

    if (chosenTrades.length === 0) continue;

    const finalMe = simEmployees.find((e) => e.name === me.name)!;
    const achievedOffSet = new Set<string>();
    let achievedWork = 0;
    let achievedOff = 0;
    let doubleCount = 0;

    for (const slot of rosterSlots) {
      const ds = slot.dateStr!;
      const finalShifts = finalMe.schedule[ds]?.shifts || [];
      if (finalShifts.length > 0) {
        achievedWork++;
        if (finalShifts.length > 1) doubleCount++;
      } else {
        achievedOff++;
        achievedOffSet.add(ds);
      }
    }

    const tradeSig = chosenTrades
      .map((t) => `${t.partnerName}:${t.date}->${t.returnDate}`)
      .sort()
      .join("|");
    if (usedPlanSignatures.has(tradeSig)) continue;
    usedPlanSignatures.add(tradeSig);

    const isComplete =
      missedSteps === 0 &&
      achievedOff === clampedTargetOff &&
      achievedWork === rosterSlots.length - clampedTargetOff;

    const longestOffStreak = computeLongestOffStreak(week.slots, achievedOffSet);
    const offDesc = describeOffStreak(week.slots, achievedOffSet);
    const shortbackCount = chosenTrades.filter((t) => t.isShortback).length;
    const partnerCount = new Set(chosenTrades.map((t) => t.partnerName)).size;

    const externalImpactDates: ProposedWeekPlan["externalImpactDates"] = [];
    for (const t of chosenTrades) {
      if (t.returnDate && !weekDateSet.has(t.returnDate)) {
        externalImpactDates.push({
          date: t.returnDate,
          action: "Added Shift",
          shiftInfo: t.theirShiftInfo,
        });
      }
      if (!weekDateSet.has(t.date)) {
        externalImpactDates.push({
          date: t.date,
          action: "Dropped Shift",
          shiftInfo: t.myShiftInfo,
        });
      }
    }

    const totalPlanScore =
      (isComplete ? 500 : 0) +
      layout.layoutScore +
      longestOffStreak * 15 -
      shortbackCount * 35 -
      chosenTrades.length * 10 -
      partnerCount * 5;

    const title = isComplete
      ? `${longestOffStreak >= 3 ? `${longestOffStreak}-Day Off Stretch` : `${achievedOff} Days Off / ${achievedWork} Work`} — ${offDesc}`
      : `Closest Match (${achievedOff} Off / ${achievedWork} Work) — ${offDesc}`;

    const subtitle = `${chosenTrades.length} ${chosenTrades.length === 1 ? "trade" : "trades"} with ${partnerCount} ${partnerCount === 1 ? "coworker" : "coworkers"}${doubleCount > 0 ? ` • ${doubleCount} double${doubleCount > 1 ? "s" : ""}` : ""}${shortbackCount > 0 ? ` • ${shortbackCount} shortback` : ""}`;

    rawPlans.push({
      id: tradeSig,
      title,
      subtitle,
      isComplete,
      achievedWorkDays: achievedWork,
      achievedOffDays: achievedOff,
      targetWorkDays: rosterSlots.length - clampedTargetOff,
      targetOffDays: clampedTargetOff,
      longestOffStreak,
      trades: chosenTrades,
      externalImpactDates,
      weekPreview: buildWeekPreview(week, me, finalMe),
      dropDates: Array.from(new Set(chosenTrades.map((t) => t.date))),
      returnDates: Array.from(
        new Set(chosenTrades.map((t) => t.returnDate).filter((d): d is string => Boolean(d))),
      ),
      partnerCount,
      shortbackCount,
      doubleCount,
      score: totalPlanScore,
    });
  }

  rawPlans.sort((a, b) => b.score - a.score);

  // Pick up to 5 diverse plans (prefer distinct off-day schedules first)
  const finalPlans: ProposedWeekPlan[] = [];
  const seenOffPatterns = new Set<string>();

  for (const plan of rawPlans) {
    const offKey = plan.weekPreview
      .filter((d) => d.dateStr && d.afterShifts.length === 0)
      .map((d) => d.dateStr)
      .join(",");
    if (!seenOffPatterns.has(offKey) || finalPlans.length < 3) {
      seenOffPatterns.add(offKey);
      finalPlans.push(plan);
    }
    if (finalPlans.length >= 5) break;
  }

  return { plans: finalPlans };
}

function buildWeekPreview(
  week: RosterWeek,
  beforeMe: Employee,
  afterMe: Employee,
): WeekPlanDayPreview[] {
  return week.slots.map((slot) => {
    const ds = slot.dateStr;
    const beforeShifts = ds ? beforeMe.schedule[ds]?.shifts || [] : [];
    const afterShifts = ds ? afterMe.schedule[ds]?.shifts || [] : [];

    const beforeSig = beforeShifts.map((s) => s.id).sort().join(",");
    const afterSig = afterShifts.map((s) => s.id).sort().join(",");

    return {
      dayOfWeek: slot.dayOfWeek,
      dayLabel: slot.dayLabel,
      dateStr: ds,
      monthDayLabel: slot.monthDayLabel,
      beforeShifts,
      afterShifts,
      changed: beforeSig !== afterSig,
      isDouble: afterShifts.length > 1,
    };
  });
}

function refreshWeekWithSimMe(week: RosterWeek, simMe: Employee): RosterWeek {
  let currentWorkDays = 0;
  let currentOffDays = 0;
  const slots: WeekSlot[] = week.slots.map((slot) => {
    if (!slot.dateStr) return slot;
    const shifts = simMe.schedule[slot.dateStr]?.shifts || [];
    if (shifts.length > 0) currentWorkDays++;
    else currentOffDays++;
    return { ...slot, shifts };
  });
  return {
    ...week,
    slots,
    currentWorkDays,
    currentOffDays,
  };
}

export function generateMultiMonthPlan(
  req: MultiMonthPlanRequest,
): MultiMonthPlanResult {
  const {
    me,
    employees,
    dates,
    weeks,
    selectedMonthKeys,
    targetOffDays,
    targetWorkDays,
    offPattern,
    returnScope,
    weekdayPins,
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
  } = req;

  const selectedSet = new Set(selectedMonthKeys);
  const targetWeeks = weeks.filter(
    (w) => selectedSet.has(w.monthKey) && w.hasFutureDates,
  );

  if (targetWeeks.length === 0) {
    return {
      weekResults: [],
      allTrades: [],
      combinedPlan: null,
      totalWeeks: 0,
      matchedWeeks: 0,
      partialWeeks: 0,
      totalTrades: 0,
      partnerCount: 0,
      shortbackCount: 0,
      doubleCount: 0,
      totalOffDaysAchieved: 0,
      totalWorkDaysAchieved: 0,
      warning:
        "No upcoming weeks found in the selected months. Select at least one month with future schedule dates.",
    };
  }

  let simEmployees = cloneEmployees(employees);
  const lockedOffDates = new Set<string>();
  const weekResults: MultiMonthWeekResult[] = [];
  const allTrades: TradeMatch[] = [];
  let matchedWeeks = 0;
  let partialWeeks = 0;
  let totalOffDaysAchieved = 0;
  let totalWorkDaysAchieved = 0;
  let totalDoubles = 0;

  for (const baseWeek of targetWeeks) {
    const simMe = simEmployees.find((e) => e.name === me.name);
    if (!simMe) break;

    const liveWeek = refreshWeekWithSimMe(baseWeek, simMe);
    const weekTotalDays = liveWeek.rosterDates.length;
    const weekTargetOff = Math.max(0, Math.min(weekTotalDays, targetOffDays));
    const weekTargetWork = Math.max(0, weekTotalDays - weekTargetOff);

    // Map recurring weekday pins (Sun–Sat) onto this week's future dates
    const dayPins: Record<string, DayPinState> = {};
    for (const slot of liveWeek.slots) {
      if (slot.dateStr && !slot.isPast) {
        const pin = weekdayPins[slot.dayOfWeek];
        if (pin && pin !== "auto") {
          dayPins[slot.dateStr] = pin;
        }
      }
    }

    const dynamicProtected = Array.from(
      new Set([...protectedDays, ...Array.from(lockedOffDates)]),
    );

    const weekOutput = generateWeekPlans({
      me: simMe,
      employees: simEmployees,
      dates,
      week: liveWeek,
      targetOffDays: weekTargetOff,
      targetWorkDays: weekTargetWork,
      offPattern,
      returnScope,
      dayPins,
      allowDoubles,
      filters,
      allowShortbacks,
      protectedDays: dynamicProtected,
      allowSplitDaysOff,
      protectTwoDaysOff,
      protectSingleDaysOff,
      coworkerAllowSplitDaysOff,
      coworkerProtectTwoDaysOff,
      coworkerProtectSingleDaysOff,
      coworkerAllowShortbacks,
      maxLayouts: 8,
    });

    const bestPlan = weekOutput.plans[0] || null;

    if (!bestPlan) {
      totalOffDaysAchieved += liveWeek.currentOffDays;
      totalWorkDaysAchieved += liveWeek.currentWorkDays;
      // Protect current off days of this week if they already exist
      weekResults.push({
        week: liveWeek,
        status: "no_trades",
        plan: null,
        warning: weekOutput.warning,
      });
      continue;
    }

    // Apply this week's trades onto our running simulated roster so subsequent weeks stay 100% conflict-free
    for (const trade of bestPlan.trades) {
      simEmployees = applyTradeToSimRoster(simEmployees, me.name, trade);
      allTrades.push(trade);
    }

    // Lock achieved OFF days in this week so later weeks never place return shifts onto them
    for (const dayPreview of bestPlan.weekPreview) {
      if (dayPreview.dateStr && dayPreview.afterShifts.length === 0) {
        lockedOffDates.add(dayPreview.dateStr);
      }
    }

    totalOffDaysAchieved += bestPlan.achievedOffDays;
    totalWorkDaysAchieved += bestPlan.achievedWorkDays;
    totalDoubles += bestPlan.doubleCount;

    if (bestPlan.isComplete) {
      matchedWeeks++;
      weekResults.push({
        week: liveWeek,
        status: bestPlan.trades.length === 0 ? "already_matched" : "matched",
        plan: bestPlan,
      });
    } else {
      partialWeeks++;
      weekResults.push({
        week: liveWeek,
        status: "partial",
        plan: bestPlan,
      });
    }
  }

  const partnerCount = new Set(allTrades.map((t) => t.partnerName)).size;
  const shortbackCount = allTrades.filter((t) => t.isShortback).length;

  const combinedPlan: ProposedWeekPlan | null =
    allTrades.length > 0
      ? {
          id: `multi_${selectedMonthKeys.join("_")}_${allTrades.length}`,
          title: `Multi-Month Proposal (${matchedWeeks}/${targetWeeks.length} Weeks Matched)`,
          subtitle: `${allTrades.length} total trades with ${partnerCount} coworkers`,
          isComplete: matchedWeeks === targetWeeks.length,
          achievedWorkDays: totalWorkDaysAchieved,
          achievedOffDays: totalOffDaysAchieved,
          targetWorkDays: targetWorkDays * targetWeeks.length,
          targetOffDays: targetOffDays * targetWeeks.length,
          longestOffStreak: Math.max(
            0,
            ...weekResults.map((r) => r.plan?.longestOffStreak || 0),
          ),
          trades: allTrades,
          externalImpactDates: [],
          weekPreview: [],
          dropDates: Array.from(new Set(allTrades.map((t) => t.date))),
          returnDates: Array.from(
            new Set(
              allTrades
                .map((t) => t.returnDate)
                .filter((d): d is string => Boolean(d)),
            ),
          ),
          partnerCount,
          shortbackCount,
          doubleCount: totalDoubles,
          score: 0,
        }
      : null;

  return {
    weekResults,
    allTrades,
    combinedPlan,
    totalWeeks: targetWeeks.length,
    matchedWeeks,
    partialWeeks,
    totalTrades: allTrades.length,
    partnerCount,
    shortbackCount,
    doubleCount: totalDoubles,
    totalOffDaysAchieved,
    totalWorkDaysAchieved,
  };
}

