import type { TradeMatch } from "../types";

export type TradeMode = "All" | "Direct Swap" | "Cross-Day Swap";

/** Keeps only the trades the chosen Trade Mode shows. Same result as calling findTrades in that mode. */
export function filterByTradeMode(trades: TradeMatch[], mode: TradeMode): TradeMatch[] {
  return mode === "All" ? trades : trades.filter((t) => t.type === mode);
}

export interface HiddenTradesHint {
  mode: Exclude<TradeMode, "All">;
  direct: number;
  crossDay: number;
}

/**
 * When the Trade Mode filter leaves the list empty, says how many trades the other mode
 * would show. `visibleInAllModes` is the list after every other filter, searched in "All" mode.
 */
export function hiddenByTradeMode(visibleInAllModes: TradeMatch[], mode: TradeMode): HiddenTradesHint | null {
  if (mode === "All") return null;
  if (filterByTradeMode(visibleInAllModes, mode).length > 0) return null;
  const direct = visibleInAllModes.filter((t) => t.type === "Direct Swap").length;
  const crossDay = visibleInAllModes.filter((t) => t.type === "Cross-Day Swap").length;
  if (direct + crossDay === 0) return null;
  return { mode, direct, crossDay };
}

export function hiddenTradesMessage(hint: HiddenTradesHint): string {
  const [shownLabel, otherCount, otherLabel] =
    hint.mode === "Direct Swap"
      ? ["direct swaps", hint.crossDay, "cross-day swap"]
      : ["cross-day swaps", hint.direct, "direct swap"];
  const plural = otherCount === 1 ? "" : "s";
  const verb = otherCount === 1 ? "does" : "do";
  return `No ${shownLabel} match, but ${otherCount} ${otherLabel}${plural} ${verb}.`;
}
