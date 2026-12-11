import { describe, it, expect } from "vitest";
import type { Employee, Shift, ShiftClass } from "../src/types";
import {
  findTrades,
  isShortback,
  getShiftClassFromTimeText,
  isSeniorShift,
  isOvertimeShift,
  isSameCalendarYear,
} from "../src/utils/tradeLogic";

/* ---------- helpers ---------------------------------------------------- */

const classOf = (start: string): ShiftClass => {
  const h = parseInt(start, 10);
  return h >= 5 && h < 12 ? "AM" : h >= 12 && h < 18 ? "PM" : "MID";
};

let idSeq = 0;
function shift(time: string, role = "Schedulers, Floor"): Shift {
  const [startTime, endTime] = time.split("-");
  return { id: `s${idSeq++}`, role, startTime, endTime, shiftClass: classOf(startTime), rawText: `${time} ${role}` };
}

/** Dates 12/14/2026 .. 12/20/2026 (Mon..Sun) unless given. */
function week(start = 14, count = 7, month = 12, year = 2026): string[] {
  return Array.from({ length: count }, (_, i) => `${month}/${start + i}/${year}`);
}

function employee(name: string, dates: string[], shifts: Record<string, Shift[]>): Employee {
  const schedule: Employee["schedule"] = {};
  for (const d of dates) schedule[d] = { date: d, isHoliday: false, shifts: shifts[d] || [] };
  return { name, schedule };
}

interface Opts {
  allowDoubles?: boolean;
  allowShortbacks?: boolean;
  coworkerAllowShortbacks?: boolean;
  mode?: "All" | "Direct Swap" | "Cross-Day Swap";
  protectedDays?: string[];
  targetDates?: string[];
}

/** Runs findTrades with days-off protections relaxed so tests isolate one rule at a time. */
function trades(me: Employee, all: Employee[], dates: string[], o: Opts = {}) {
  return findTrades(
    me,
    all,
    dates,
    o.allowDoubles ?? false,
    { AM: true, PM: true, MID: true },
    o.allowShortbacks ?? true,
    o.mode ?? "All",
    o.protectedDays ?? [],
    true, // allowSplitDaysOff
    false, // protectTwoDaysOff
    false, // protectSingleDaysOff
    undefined,
    o.targetDates,
    true, // coworkerAllowSplitDaysOff
    false,
    false,
    o.coworkerAllowShortbacks ?? true,
  );
}

/* ---------- shift classification -------------------------------------- */

describe("shift classification", () => {
  it.each([
    ["05:00 - 13:30", "AM"],
    ["11:59 - 20:00", "AM"],
    ["12:00 - 20:30", "PM"],
    ["17:59 - 02:00", "PM"],
    ["18:00 - 02:30", "MID"],
    ["22:00 - 06:30", "MID"],
    ["04:00 - 12:30", "MID"],
    ["OFF", "OFF"],
  ])("%s is %s", (text, cls) => {
    expect(getShiftClassFromTimeText(text)).toBe(cls);
  });

  it("recognizes senior roles in their common spellings", () => {
    for (const role of ["Senior Scheduler", "Seniors", "SR Floor", "Sr. Scheduler", "S/R", "S & R", "s.r."]) {
      expect(isSeniorShift(shift("05:00-13:30", role)), role).toBe(true);
    }
    for (const role of ["Schedulers, Floor", "Trainer", "Project", "Sorter"]) {
      expect(isSeniorShift(shift("05:00-13:30", role)), role).toBe(false);
    }
  });

  it("recognizes overtime markers", () => {
    expect(isOvertimeShift({ ...shift("05:00-13:30"), tradeHistory: "(OT)" })).toBe(true);
    expect(isOvertimeShift(shift("05:00-13:30", "Floor Overtime"))).toBe(true);
    expect(isOvertimeShift(shift("05:00-13:30"))).toBe(false);
  });
});

/* ---------- short-back rules ------------------------------------------ */

describe("short-back rules", () => {
  it.each([
    // prev, next, rest hours, expected
    ["14:00 - 22:30 (PM)", "05:00 - 13:30 (AM)", 6.5, true], // PM then AM
    ["22:00 - 06:30 (MID)", "14:00 - 22:30 (PM)", 7.5, true], // MID then PM
    ["05:00 - 13:30 (AM)", "14:00 - 22:30 (PM)", 0.5, false], // back-to-back double
    ["05:00 - 13:30 (AM)", "18:00 - 02:30 (MID)", 4.5, false], // AM then MID same day
    ["05:00 - 13:30 (AM)", "16:00 - 00:30 (PM)", 2.5, false], // AM then PM
    ["14:00 - 22:30 (PM)", "22:00 - 06:30 (MID)", 8, false], // PM then MID
    ["14:00 - 22:30 (PM)", "07:00 - 15:30 (AM)", 8.5, false], // more than 8h rest
    ["OFF", "05:00 - 13:30 (AM)", 6, false], // nothing before
  ])("%s -> %s with %sh rest: short back = %s", (prev, next, rest, expected) => {
    expect(isShortback(prev, next, rest as number)).toBe(expected);
  });

  it("is never a short back when rest is unknown", () => {
    expect(isShortback("14:00 - 22:30 (PM)", "05:00 - 13:30 (AM)", undefined)).toBe(false);
  });
});

/* ---------- calendar-year rule ---------------------------------------- */

describe("calendar year rule", () => {
  it("treats dates in different years as different", () => {
    expect(isSameCalendarYear("12/31/2026", "1/1/2027")).toBe(false);
    expect(isSameCalendarYear("12/14/2026", "12/20/2026")).toBe(true);
  });
});

/* ---------- direct swaps ---------------------------------------------- */

describe("direct swaps", () => {
  const dates = week();
  const d = dates[2]; // Wed 12/16

  it("finds a same-day swap between shifts of the same length", () => {
    const me = employee("Me", dates, { [d]: [shift("05:00-13:30")] });
    const co = employee("Co", dates, { [d]: [shift("14:00-22:30")] });
    const found = trades(me, [me, co], dates, { mode: "Direct Swap" });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ partnerName: "Co", date: d, type: "Direct Swap" });
    expect(found[0].myShiftInfo).toBe("05:00 - 13:30 (AM)");
    expect(found[0].theirShiftInfo).toBe("14:00 - 22:30 (PM)");
  });

  it("skips identical shifts and shifts of a different length", () => {
    const me = employee("Me", dates, { [d]: [shift("05:00-13:30")] });
    const same = employee("Same", dates, { [d]: [shift("05:00-13:30")] });
    const longer = employee("Longer", dates, { [d]: [shift("14:00-00:00")] });
    expect(trades(me, [me, same, longer], dates, { mode: "Direct Swap" })).toHaveLength(0);
  });

  it("allows up to 30 minutes difference in length", () => {
    const me = employee("Me", dates, { [d]: [shift("05:00-13:30")] });
    const co = employee("Co", dates, { [d]: [shift("14:00-22:00")] });
    expect(trades(me, [me, co], dates, { mode: "Direct Swap" })).toHaveLength(1);
  });

  it("does not offer a senior shift to someone with no senior shifts", () => {
    const me = employee("Me", dates, { [d]: [shift("05:00-13:30", "Senior Scheduler")] });
    const co = employee("Co", dates, { [d]: [shift("14:00-22:30")] });
    expect(trades(me, [me, co], dates, { mode: "Direct Swap" })).toHaveLength(0);
  });

  it("allows a senior swap when both work senior shifts", () => {
    const me = employee("Me", dates, { [d]: [shift("05:00-13:30", "Senior Scheduler")] });
    const co = employee("Co", dates, {
      [d]: [shift("14:00-22:30", "Senior Scheduler")],
    });
    expect(trades(me, [me, co], dates, { mode: "Direct Swap" })).toHaveLength(1);
  });

  it("never trades a protected day", () => {
    const me = employee("Me", dates, { [d]: [shift("05:00-13:30")] });
    const co = employee("Co", dates, { [d]: [shift("14:00-22:30")] });
    expect(trades(me, [me, co], dates, { mode: "Direct Swap", protectedDays: [d] })).toHaveLength(0);
  });

  it("filters out swaps that give me a short back unless I allow them", () => {
    // Taking Co's PM on Wed puts me 6.5h before my Thu AM.
    const me = employee("Me", dates, { [d]: [shift("05:00-13:30")], [dates[3]]: [shift("05:00-13:30")] });
    const co = employee("Co", dates, { [d]: [shift("14:00-22:30")] });
    expect(trades(me, [me, co], dates, { mode: "Direct Swap", allowShortbacks: false, targetDates: [d] })).toHaveLength(0);
    const allowed = trades(me, [me, co], dates, { mode: "Direct Swap", allowShortbacks: true, targetDates: [d] });
    expect(allowed).toHaveLength(1);
    expect(allowed[0].isShortback).toBe(true);
    expect(allowed[0].myNextRestHours).toBe(6.5);
  });
});

/* ---------- cross-day swaps ------------------------------------------- */

describe("cross-day swaps", () => {
  const dates = week();
  const wed = dates[2]; // 12/16
  const thu = dates[3]; // 12/17

  it("does not trade across calendar years", () => {
    const yearEnd = ["12/30/2026", "12/31/2026", "1/1/2027", "1/2/2027"];
    const me = employee("Me", yearEnd, { "12/31/2026": [shift("05:00-13:30")] });
    const co = employee("Co", yearEnd, { "1/1/2027": [shift("14:00-22:30")] });
    const found = trades(me, [me, co], yearEnd, { mode: "Cross-Day Swap" });
    expect(found.filter((t) => t.returnDate === "1/1/2027")).toHaveLength(0);
  });

  it("finds a cross-day swap and describes both schedules after the trade", () => {
    // I give Dana my Thu AM and take her Wed PM.
    const me = employee("Me", dates, { [thu]: [shift("05:00-13:30")] });
    const dana = employee("Dana", dates, { [wed]: [shift("14:00-22:30")] });
    const found = trades(me, [me, dana], dates, { mode: "Cross-Day Swap", targetDates: [thu] });
    const t = found.find((x) => x.returnDate === wed);
    expect(t).toBeDefined();

    // Dana: works my Thu AM; her Wed PM is gone, so nothing before it.
    expect(t!.partnerPrevDayInfo).toBe("OFF");
    expect(t!.partnerPrevRestHours).toBeUndefined();

    // Me: works Dana's Wed PM; my Thu AM is gone, so nothing after it.
    expect(t!.myNextDayInfo).toBe("OFF");
    expect(t!.myNextRestHours).toBeUndefined();

    // Not a short back for anyone.
    expect(t!.isShortback).toBe(false);
  });

  it("still reports a real short back from a day that is not part of the trade", () => {
    // Dana also works Wed MID-ish PM shift ending late; I take her Fri AM... instead:
    // I give my Thu AM to Dana, who works Wed PM that she keeps.
    const me = employee("Me", dates, { [thu]: [shift("05:00-13:30")] });
    const dana = employee("Dana", dates, {
      [wed]: [shift("14:00-22:30")],
      [dates[5]]: [shift("05:30-14:00")], // Sat, what she gives me
    });
    const found = trades(me, [me, dana], dates, { mode: "Cross-Day Swap", targetDates: [thu] });
    const t = found.find((x) => x.returnDate === dates[5]);
    expect(t).toBeDefined();
    expect(t!.partnerPrevDayInfo).toBe("14:00 - 22:30");
    expect(t!.partnerPrevRestHours).toBe(6.5);
    expect(t!.isShortback).toBe(true);
  });

  it("keeps the other shift of a double when only one is traded away", () => {
    // Dana works a double on Wed and gives me only the PM half.
    const me = employee("Me", dates, { [thu]: [shift("05:00-13:30")] });
    const dana = employee("Dana", dates, { [wed]: [shift("06:00-10:00"), shift("14:00-22:30")] });
    const found = trades(me, [me, dana], dates, { mode: "Cross-Day Swap", targetDates: [thu] });
    const t = found.find((x) => x.returnDate === wed && x.theirShiftInfo.startsWith("14:00"));
    expect(t).toBeDefined();
    expect(t!.partnerPrevDayInfo).toBe("06:00 - 10:00");
  });
});
