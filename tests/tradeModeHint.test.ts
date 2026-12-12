import { describe, it, expect } from "vitest";
import type { Employee, Shift, ShiftClass } from "../src/types";
import { findTrades } from "../src/utils/tradeLogic";
import { filterByTradeMode, hiddenByTradeMode, hiddenTradesMessage } from "../src/utils/tradeModeHint";

/*
 * Reported Dec 11 2026: "the app isn't allowing to see trades for today's shift".
 * Robert worked 22:00-06:00 the night before, Trade Mode was "Direct Swap" and his own
 * shortbacks were off. The only same-length shift he could swap into starts 8h after he
 * got off, so direct swaps are correctly 0, but the list said "No eligible trades" with
 * no reason, even though cross-day swaps existed.
 */

const classOf = (start: string): ShiftClass => {
  const h = parseInt(start, 10);
  return h >= 5 && h < 12 ? "AM" : h >= 12 && h < 18 ? "PM" : "MID";
};
let idSeq = 0;
function shift(time: string, role = "Seniors, Senior"): Shift {
  const [startTime, endTime] = time.split("-");
  return { id: `s${idSeq++}`, role, startTime, endTime, shiftClass: classOf(startTime), rawText: `${role}\n${time}` };
}
function employee(name: string, dates: string[], shifts: Record<string, Shift[]>): Employee {
  const schedule: Employee["schedule"] = {};
  for (const d of dates) schedule[d] = { date: d, isHoliday: false, shifts: shifts[d] || [] };
  return { name, schedule };
}

const dates = ["12/10/26", "12/11/26", "12/12/26", "12/13/26", "12/14/26", "12/15/26", "12/16/26"];
const night = () => shift("22:00-06:00");
const robert = employee("Avalos, Robert", dates, {
  "12/10/26": [night()],
  "12/11/26": [night()],
});
// Works a 14:00-22:00 tonight (direct swap would be a short-back for Robert) and is off
// on 12/16 nights, so a cross-day swap works.
const kegan = employee("Johnson, Kegan", dates, {
  "12/11/26": [shift("14:00-22:00")],
  "12/16/26": [shift("14:00-22:00")],
});
// Off tonight, works 12/16 afternoons: classic cross-day partner.
const brennan = employee("Skelly, Brennan", dates, {
  "12/10/26": [night()],
  "12/16/26": [shift("14:00-22:00")],
});
const crew = [robert, kegan, brennan];

function run(mode: "All" | "Direct Swap" | "Cross-Day Swap") {
  return findTrades(
    robert, crew, dates, false, { AM: false, PM: true, MID: true },
    false, // Robert's own shortbacks off
    mode, [], true, false, false, undefined, ["12/11/26"], true, false, true, true,
  );
}

describe("trades for today's shift after a night shift", () => {
  it("finds no direct swaps but does find cross-day swaps", () => {
    expect(run("Direct Swap")).toHaveLength(0);
    expect(run("Cross-Day Swap").length).toBeGreaterThan(0);
  });

  it("filtering all-mode results by trade mode matches searching in that mode", () => {
    const all = run("All");
    for (const mode of ["All", "Direct Swap", "Cross-Day Swap"] as const) {
      expect(filterByTradeMode(all, mode)).toEqual(run(mode));
    }
  });
});

describe("hint when the trade mode hides every trade", () => {
  it("counts the trades another mode would show", () => {
    const hint = hiddenByTradeMode(run("All"), "Direct Swap");
    expect(hint).not.toBeNull();
    expect(hint!.mode).toBe("Direct Swap");
    expect(hint!.crossDay).toBe(run("Cross-Day Swap").length);
    expect(hint!.direct).toBe(0);
    expect(hiddenTradesMessage(hint!)).toMatch(
      new RegExp(`No direct swaps match, but ${hint!.crossDay} cross-day swaps? (do|does)`),
    );
  });

  it("gives no hint when nothing is hidden", () => {
    expect(hiddenByTradeMode(run("All"), "All")).toBeNull();
    expect(hiddenByTradeMode([], "Direct Swap")).toBeNull();
    expect(hiddenByTradeMode(run("Direct Swap"), "Direct Swap")).toBeNull();
  });

  it("uses singular wording for one trade", () => {
    const one = run("All").filter((t) => t.type === "Cross-Day Swap").slice(0, 1);
    expect(hiddenTradesMessage(hiddenByTradeMode(one, "Direct Swap")!)).toBe(
      "No direct swaps match, but 1 cross-day swap does.",
    );
  });
});
