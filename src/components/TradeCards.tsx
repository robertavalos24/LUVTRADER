import React, { forwardRef } from "react";
import { ArrowLeftRight, BadgeDollarSign, CheckCircle2, Crown, AlertTriangle, Clock } from "lucide-react";
import type { TradeMatch, Shift } from "../types";
import { resolveDateInRoster } from "../utils/parser";
import { getShiftClassFromTimeText, isOvertimeShift, isSeniorShift, isShortback } from "../utils/tradeLogic";

/**
 * Shareable trade images.
 *
 * These cards are rendered off-screen and turned into PNGs (html-to-image)
 * when the user clicks "Process Trade" or "Copy all options as image".
 * They are designed to be read on a phone in a text thread: one column,
 * large dates with weekdays, plain-language labels, and clear warnings.
 */

const CARD_WIDTH = 560;

type ShiftClassName = "AM" | "PM" | "MID" | "OFF";

const CLASS_STYLES: Record<ShiftClassName, { chip: string; panel: string; ink: string }> = {
  AM: { chip: "bg-[#DCE7FF] text-[#192D74]", panel: "from-[#EEF3FF] to-white", ink: "text-[#192D74]" },
  PM: { chip: "bg-[#D1FADF] text-[#065F46]", panel: "from-[#ECFDF3] to-white", ink: "text-[#065F46]" },
  MID: { chip: "bg-[#EDE4FF] text-[#5B21B6]", panel: "from-[#F5F0FF] to-white", ink: "text-[#5B21B6]" },
  OFF: { chip: "bg-slate-100 text-slate-500", panel: "from-slate-50 to-white", ink: "text-slate-500" },
};

/** "Moore, Blake" -> "Blake Moore"; "Blake Moore" stays as is. */
export function displayName(name: string): string {
  if (!name) return "";
  if (name.includes(",")) {
    const [last, first] = name.split(",");
    return `${(first || "").trim()} ${(last || "").trim()}`.trim();
  }
  return name.trim();
}

export function firstName(name: string): string {
  return displayName(name).split(/\s+/)[0] || name;
}

function initials(name: string): string {
  const parts = displayName(name).split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDay(dateStr: string, allDates: string[]): { weekday: string; date: string; raw: string } {
  const raw = (dateStr || "").split(" ")[0];
  const parsed = resolveDateInRoster(dateStr, allDates);
  if (!parsed) return { weekday: "", date: raw, raw };
  const d = new Date(parsed.year, parsed.month - 1, parsed.date);
  return {
    weekday: WEEKDAYS[d.getDay()],
    date: `${MONTHS[parsed.month - 1]} ${parsed.date}, ${parsed.year}`,
    raw,
  };
}

/** Short label for the day before/after a date, e.g. "Wed 16". */
function neighborLabel(dateStr: string, allDates: string[], offset: number): string | null {
  const parsed = resolveDateInRoster(dateStr, allDates);
  if (!parsed) return null;
  const d = new Date(parsed.year, parsed.month - 1, parsed.date + offset);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}`;
}

/** "05:00 - 13:30 (AM)" -> { time: "05:00 – 13:30", cls: "AM", hours: 8.5 } */
function parseShiftInfo(info: string | undefined): { time: string; cls: ShiftClassName; hours: number | null } {
  const text = info || "OFF";
  if (text.trim().toUpperCase() === "OFF") return { time: "Off", cls: "OFF", hours: null };
  const m = text.match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  let hours: number | null = null;
  let time = text.replace(/\s*\((AM|PM|MID)\)/, "").trim();
  if (m) {
    const start = +m[1] * 60 + +m[2];
    let end = +m[3] * 60 + +m[4];
    if (end <= start) end += 24 * 60;
    hours = Math.round(((end - start) / 60) * 10) / 10;
    time = `${m[1].padStart(2, "0")}:${m[2]} – ${m[3].padStart(2, "0")}:${m[4]}`;
  }
  return { time, cls: getShiftClassFromTimeText(text), hours };
}

function isMidThenAm(first: string | undefined, second: string | undefined): boolean {
  if (!first || !second) return false;
  return getShiftClassFromTimeText(first) === "MID" && getShiftClassFromTimeText(second) === "AM";
}

/* --------------------------------------------------------------------------
   Building blocks
   -------------------------------------------------------------------------- */

function Avatar({ name, tone }: { name: string; tone: "blue" | "yellow" }) {
  return (
    <span
      className={
        "inline-flex items-center justify-center w-9 h-9 rounded-full text-[13px] font-black shadow-sm ring-2 ring-white " +
        (tone === "blue" ? "bg-gradient-to-b from-[#5B7BEA] to-[#304CB2] text-white" : "bg-gradient-to-b from-[#FFD25C] to-[#F5A70A] text-[#192D74]")
      }
    >
      {initials(name)}
    </span>
  );
}

function CardHeader({
  title,
  fromName,
  toName,
  badge,
  emblemSrc,
}: {
  title: string;
  fromName: string;
  toName: string;
  badge?: string;
  emblemSrc: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-t-[22px] bg-gradient-to-br from-[#192D74] via-[#304CB2] to-[#3B5BD6] px-7 pt-6 pb-6 text-white">
      {/* decorative rings */}
      <div className="absolute -right-10 -top-12 w-44 h-44 rounded-full border-[18px] border-white/[0.06]" />
      <div className="absolute right-16 -bottom-16 w-36 h-36 rounded-full border-[14px] border-[#FFBF27]/[0.12]" />
      <div className="relative flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img src={emblemSrc} alt="" className="w-11 h-11 rounded-xl bg-white p-0.5 object-cover shadow-md" />
          <div className="leading-tight">
            <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#FFBF27]">Shift trade</div>
            <div className="text-[22px] font-extrabold tracking-tight">{title}</div>
          </div>
        </div>
        {badge && (
          <span className="shrink-0 rounded-full bg-white/15 border border-white/25 px-3 py-1 text-[11px] font-bold uppercase tracking-wider">
            {badge}
          </span>
        )}
      </div>
      <div className="relative mt-5 flex items-center gap-3">
        <div className="flex items-center gap-2 rounded-full bg-white/10 border border-white/15 pl-1 pr-3.5 py-1">
          <Avatar name={fromName} tone="blue" />
          <span className="text-[14px] font-bold">{displayName(fromName)}</span>
        </div>
        <span className="flex items-center justify-center w-8 h-8 rounded-full bg-[#FFBF27] text-[#192D74] shadow-md">
          <ArrowLeftRight className="w-4 h-4" strokeWidth={3} />
        </span>
        <div className="flex items-center gap-2 rounded-full bg-white/10 border border-white/15 pl-1 pr-3.5 py-1">
          <Avatar name={toName} tone="yellow" />
          <span className="text-[14px] font-bold">{displayName(toName)}</span>
        </div>
      </div>
      <div className="absolute left-0 right-0 bottom-0 h-[5px] bg-gradient-to-r from-[#F91124] via-[#FF6A3D] to-[#FFBF27]" />
    </div>
  );
}

function Chip({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={"inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold leading-none " + className}>
      {children}
    </span>
  );
}

function ShiftChips({ shift, info, holiday }: { shift?: Shift; info: string; holiday?: boolean }) {
  const p = parseShiftInfo(info);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Chip className={CLASS_STYLES[p.cls].chip}>{p.cls}</Chip>
      {p.hours !== null && (
        <Chip className="bg-white text-slate-600 border border-slate-200">
          <Clock className="w-3 h-3" /> {p.hours}h
        </Chip>
      )}
      {isSeniorShift(shift) ? (
        <Chip className="bg-amber-100 text-amber-800 border border-amber-300">
          <Crown className="w-3 h-3" /> Senior
        </Chip>
      ) : shift?.role ? (
        <Chip className="bg-white text-slate-600 border border-slate-200">Floor</Chip>
      ) : null}
      {isOvertimeShift(shift) && <Chip className="bg-orange-600 text-white">Overtime</Chip>}
      {holiday && (
        <Chip className="bg-emerald-600 text-white">
          <BadgeDollarSign className="w-3 h-3" /> Holiday pay
        </Chip>
      )}
    </div>
  );
}

/** One side of the swap: who works which day. */
function ShiftTicket({
  label,
  accent,
  dateStr,
  allDates,
  info,
  shift,
  holiday,
  compact = false,
}: {
  label: string;
  accent: "red" | "green";
  dateStr: string;
  allDates: string[];
  info: string;
  shift?: Shift;
  holiday?: boolean;
  compact?: boolean;
}) {
  const day = formatDay(dateStr, allDates);
  const p = parseShiftInfo(info);
  return (
    <div
      className={
        "relative overflow-hidden rounded-2xl border bg-gradient-to-br shadow-[0_1px_2px_rgba(25,45,116,0.06),0_8px_20px_-10px_rgba(25,45,116,0.25)] " +
        CLASS_STYLES[p.cls].panel +
        (accent === "red" ? " border-red-100" : " border-emerald-100")
      }
    >
      <div className={"absolute left-0 top-0 bottom-0 w-[6px] " + (accent === "red" ? "bg-[#F91124]" : "bg-emerald-500")} />
      <div className={compact ? "pl-5 pr-4 py-3.5" : "pl-6 pr-5 py-4"}>
        <div
          className={
            "text-[11px] font-extrabold uppercase tracking-[0.14em] " +
            (accent === "red" ? "text-[#C8101F]" : "text-emerald-700")
          }
        >
          {label}
        </div>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {day.weekday && (
              <div
                className={
                  "flex flex-col items-center justify-center rounded-xl bg-white border border-slate-200 shadow-sm shrink-0 " +
                  (compact ? "w-12 h-12" : "w-14 h-14")
                }
              >
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#F91124] leading-none">{day.weekday}</span>
                <span className={"font-black text-slate-900 leading-none mt-1 " + (compact ? "text-[18px]" : "text-[22px]")}>
                  {day.date.split(" ")[1]?.replace(",", "")}
                </span>
              </div>
            )}
            <div className="min-w-0">
              <div className={"font-black tracking-tight text-slate-900 leading-tight " + (compact ? "text-[20px]" : "text-[26px]")}>
                {p.time}
              </div>
              <div className="text-[13px] font-semibold text-slate-500 mt-0.5">{day.date}</div>
            </div>
          </div>
        </div>
        <div className="mt-3">
          <ShiftChips shift={shift} info={info} holiday={holiday} />
        </div>
      </div>
    </div>
  );
}

type Warning = { text: string };

function collectWarnings(
  prevInfo: string | undefined,
  pickupInfo: string,
  nextInfo: string | undefined,
  prevRest: number | undefined,
  nextRest: number | undefined,
): Warning[] {
  const w: Warning[] = [];
  if (prevRest !== undefined && isShortback(prevInfo || "OFF", pickupInfo, prevRest))
    w.push({ text: `Short back before: only ${prevRest}h rest` });
  if (nextRest !== undefined && isShortback(pickupInfo, nextInfo || "OFF", nextRest))
    w.push({ text: `Short back after: only ${nextRest}h rest` });
  if (isMidThenAm(prevInfo, pickupInfo)) w.push({ text: "MID shift the night before an AM" });
  if (isMidThenAm(pickupInfo, nextInfo)) w.push({ text: "AM shift right after this MID" });
  return w;
}

function DayCell({ label, sub, info, strong = false }: { label: string; sub?: string | null; info?: string; strong?: boolean }) {
  const p = parseShiftInfo(info);
  const off = p.cls === "OFF";
  return (
    <div
      className={
        "flex-1 rounded-xl px-2.5 py-2 text-center border " +
        (strong ? "bg-white border-[#304CB2]/30 shadow-sm" : "bg-white/60 border-slate-200")
      }
    >
      <div className={"text-[9px] font-extrabold uppercase tracking-[0.12em] " + (strong ? "text-[#304CB2]" : "text-slate-400")}>
        {label}
      </div>
      {sub && <div className="text-[10px] font-semibold text-slate-400 leading-none mt-0.5">{sub}</div>}
      <div
        className={
          "mt-1 text-[12px] font-bold leading-tight whitespace-nowrap " +
          (off ? "text-slate-400" : strong ? CLASS_STYLES[p.cls].ink : "text-slate-700")
        }
      >
        {off ? "Off" : p.time}
      </div>
    </div>
  );
}

/** Rest between two days: hours, red when it is a short back. */
function RestLink({ hours, short }: { hours?: number; short: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center shrink-0 w-[46px]">
      <div className={"h-px w-full " + (short ? "bg-red-400" : "bg-slate-300")} />
      <div
        className={
          "-mt-2 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none whitespace-nowrap border " +
          (hours === undefined
            ? "bg-white text-slate-400 border-slate-200"
            : short
              ? "bg-[#F91124] text-white border-[#C8101F]"
              : "bg-white text-emerald-700 border-emerald-200")
        }
      >
        {hours === undefined ? "—" : `${hours}h`}
      </div>
      <div className={"mt-1 text-[8px] font-bold uppercase tracking-wider " + (short ? "text-[#C8101F]" : "text-slate-400")}>
        {hours === undefined ? "off" : short ? "short" : "rest"}
      </div>
    </div>
  );
}

/** "How it fits" strip: day before, the traded day, day after, plus warnings. */
function FitCheck({
  title,
  prevInfo,
  pickupInfo,
  replacedInfo,
  nextInfo,
  prevRest,
  nextRest,
  tradeDate,
  allDates,
}: {
  title: string;
  tradeDate: string;
  allDates: string[];
  prevInfo?: string;
  pickupInfo: string;
  replacedInfo?: string;
  nextInfo?: string;
  prevRest?: number;
  nextRest?: number;
}) {
  const warnings = collectWarnings(prevInfo, pickupInfo, nextInfo, prevRest, nextRest);
  const replaced = replacedInfo && replacedInfo !== "OFF" ? parseShiftInfo(replacedInfo).time : null;
  return (
    <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-500">{title}</div>
        {warnings.length === 0 ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5" /> Rest looks good
          </span>
        ) : null}
      </div>
      <div className="mt-2.5 flex items-stretch">
        <DayCell label="Day before" sub={neighborLabel(tradeDate, allDates, -1)} info={prevInfo} />
        <RestLink hours={prevRest} short={prevRest !== undefined && isShortback(prevInfo || "OFF", pickupInfo, prevRest)} />
        <DayCell label="Trade day" sub={neighborLabel(tradeDate, allDates, 0)} info={pickupInfo} strong />
        <RestLink hours={nextRest} short={nextRest !== undefined && isShortback(pickupInfo, nextInfo || "OFF", nextRest)} />
        <DayCell label="Day after" sub={neighborLabel(tradeDate, allDates, 1)} info={nextInfo} />
      </div>
      {replaced && (
        <div className="mt-2 text-[11px] font-semibold text-slate-500">
          Replaces their current <span className="line-through">{replaced}</span> shift that day
        </div>
      )}
      {warnings.map((w) => (
        <div
          key={w.text}
          className="mt-2 flex items-center gap-1.5 rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 text-[12px] font-bold text-[#C8101F]"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {w.text}
        </div>
      ))}
    </div>
  );
}

/** Compact "my day before / day after" line for an option row. */
function MiniFit({
  prevLabel,
  nextLabel,
  prevInfo,
  pickupInfo,
  nextInfo,
  prevRest,
  nextRest,
}: {
  prevLabel: string | null;
  nextLabel: string | null;
  prevInfo?: string;
  pickupInfo: string;
  nextInfo?: string;
  prevRest?: number;
  nextRest?: number;
}) {
  const side = (label: string, dayLabel: string | null, info: string | undefined, rest: number | undefined, short: boolean) => {
    const p = parseShiftInfo(info);
    return (
      <div className="flex items-center gap-2 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5">
        <span className="w-[150px] shrink-0 text-[9px] font-extrabold uppercase tracking-wider text-slate-400 whitespace-nowrap">
          {label}
          {dayLabel ? ` · ${dayLabel}` : ""}
        </span>
        <span className={"text-[12px] font-bold whitespace-nowrap " + (p.cls === "OFF" ? "text-slate-400" : "text-slate-700")}>
          {p.cls === "OFF" ? "Off" : p.time}
        </span>
        {rest !== undefined && (
          <span
            className={
              "ml-auto text-[10px] font-extrabold rounded-full px-1.5 py-0.5 leading-none whitespace-nowrap " +
              (short ? "bg-[#F91124] text-white" : "bg-emerald-50 text-emerald-700 border border-emerald-200")
            }
          >
            {rest}h rest{short ? " · short" : ""}
          </span>
        )}
      </div>
    );
  };
  return (
    <div className="mt-2 flex flex-col gap-1">
      {side("My day before", prevLabel, prevInfo, prevRest, prevRest !== undefined && isShortback(prevInfo || "OFF", pickupInfo, prevRest))}
      {side("My day after", nextLabel, nextInfo, nextRest, nextRest !== undefined && isShortback(pickupInfo, nextInfo || "OFF", nextRest))}
    </div>
  );
}

function SwapDivider({ below = false }: { below?: boolean }) {
  if (below) {
    // Sits under the content above it and overlaps only the box below.
    return (
      <div className="relative z-10 flex justify-center mt-2 -mb-5">
        <span className="flex items-center justify-center w-10 h-10 rounded-full bg-white border border-slate-200 text-[#304CB2] shadow-[0_6px_14px_-6px_rgba(25,45,116,0.45)]">
          <ArrowLeftRight className="w-4.5 h-4.5" strokeWidth={2.5} />
        </span>
      </div>
    );
  }
  return (
    <div className="relative h-0 flex justify-center z-10">
      <span className="absolute -translate-y-1/2 flex items-center justify-center w-10 h-10 rounded-full bg-white border border-slate-200 text-[#304CB2] shadow-[0_6px_14px_-6px_rgba(25,45,116,0.45)]">
        <ArrowLeftRight className="w-4.5 h-4.5" strokeWidth={2.5} />
      </span>
    </div>
  );
}

function CardFooter({ partnerFirst }: { partnerFirst: string }) {
  const today = new Date();
  return (
    <div className="px-7 pb-6 pt-1">
      <div className="rounded-2xl bg-gradient-to-r from-[#FFF7E0] to-[#FFFBF0] border border-[#FFBF27]/40 px-4 py-3 text-[13px] text-slate-700 leading-snug">
        <span className="font-bold text-slate-900">{partnerFirst}, does this work for you?</span> If yes, reply and we&apos;ll both
        confirm it in RosterApps.
      </div>
      <div className="mt-3 flex items-center justify-between text-[10px] font-semibold text-slate-400">
        <span>Made with Shift Trading Optimizer</span>
        <span>
          {MONTHS[today.getMonth()]} {today.getDate()}, {today.getFullYear()}
        </span>
      </div>
    </div>
  );
}

/** Outer frame: soft backdrop so the PNG looks finished when pasted into a chat. */
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="p-5 font-sans"
      style={{
        width: CARD_WIDTH + 40,
        background: "linear-gradient(160deg, #E9ECF7 0%, #F4F6FB 55%, #FFF4D6 100%)",
      }}
    >
      <div className="rounded-[22px] bg-white shadow-[0_2px_4px_rgba(25,45,116,0.06),0_24px_48px_-20px_rgba(25,45,116,0.35)] border border-white">
        {children}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Single trade proposal
   -------------------------------------------------------------------------- */

export const TradeProposalCard = forwardRef<
  HTMLDivElement,
  { trade: TradeMatch; myName: string; allDates: string[]; emblemSrc: string }
>(function TradeProposalCard({ trade, myName, allDates, emblemSrc }, ref) {
  const partner = trade.partnerName;
  const theirDate = trade.returnDate || trade.date;
  return (
    <div ref={ref}>
      <Frame>
        <CardHeader
          title="Trade proposal"
          fromName={myName}
          toName={partner}
          badge={trade.type === "Direct Swap" ? "Same-day swap" : "Cross-day swap"}
          emblemSrc={emblemSrc}
        />
        <div className="px-7 pt-6 pb-4 flex flex-col">
          <p className="text-[15px] text-slate-700 mb-4">
            Hi <span className="font-bold text-slate-900">{firstName(partner)}</span>, want to trade shifts?
          </p>
          <ShiftTicket
            label={`You'd work my shift`}
            accent="red"
            dateStr={trade.date}
            allDates={allDates}
            info={trade.myShiftInfo}
            shift={trade.myShift}
            holiday={trade.droppedHoliday}
          />
          <SwapDivider />
          <div className="mt-0">
            <ShiftTicket
              label={`I'd work your shift`}
              accent="green"
              dateStr={theirDate}
              allDates={allDates}
              info={trade.theirShiftInfo}
              shift={trade.theirShift}
              holiday={trade.pickedUpHoliday}
            />
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3">
            <FitCheck
              title={`${firstName(partner)}'s schedule with this trade`}
              tradeDate={trade.date}
              allDates={allDates}
              prevInfo={trade.partnerPrevDayInfo}
              pickupInfo={trade.myShiftInfo}
              replacedInfo={trade.partnerDropDayInfo}
              nextInfo={trade.partnerNextDayInfo}
              prevRest={trade.partnerPrevRestHours}
              nextRest={trade.partnerNextRestHours}
            />
            <FitCheck
              title="My schedule with this trade"
              tradeDate={theirDate}
              allDates={allDates}
              prevInfo={trade.myPrevDayInfo}
              pickupInfo={trade.theirShiftInfo}
              replacedInfo={trade.myDropDayInfo}
              nextInfo={trade.myNextDayInfo || "OFF"}
              prevRest={trade.myPrevRestHours}
              nextRest={trade.myNextRestHours}
            />
          </div>
        </div>
        <CardFooter partnerFirst={firstName(partner)} />
      </Frame>
    </div>
  );
});

/* --------------------------------------------------------------------------
   All options with one coworker
   -------------------------------------------------------------------------- */

export const TradeOptionsCard = forwardRef<
  HTMLDivElement,
  { partnerName: string; trades: TradeMatch[]; myName: string; allDates: string[]; emblemSrc: string }
>(function TradeOptionsCard({ partnerName, trades, myName, allDates, emblemSrc }, ref) {
  const myDrops = Array.from(new Set<string>(trades.map((t) => t.date)));
  const total = trades.length;
  return (
    <div ref={ref}>
      <Frame>
        <CardHeader
          title="Trade options"
          fromName={myName}
          toName={partnerName}
          badge={`${total} option${total === 1 ? "" : "s"}`}
          emblemSrc={emblemSrc}
        />
        <div className="px-7 pt-6 pb-4 flex flex-col gap-5">
          <p className="text-[15px] text-slate-700">
            Hi <span className="font-bold text-slate-900">{firstName(partnerName)}</span>, I found{" "}
            {total === 1 ? "a trade that could work for both of us:" : `${total} trades that could work for both of us. Pick whichever suits you best:`}
          </p>
          {myDrops.map((dropDate, groupIdx) => {
            const group = trades.filter((t) => t.date === dropDate);
            const first = group[0];
            const partnerWarnings = collectWarnings(
              first.partnerPrevDayInfo,
              first.myShiftInfo,
              first.partnerNextDayInfo,
              first.partnerPrevRestHours,
              first.partnerNextRestHours,
            );
            return (
              <div key={dropDate} className="rounded-[20px] border border-slate-200 bg-white p-3.5 shadow-[0_1px_2px_rgba(25,45,116,0.05)]">
                <div className="flex items-center gap-2 mb-3 px-1">
                  <span className="flex items-center justify-center w-6 h-6 rounded-full bg-[#304CB2] text-white text-[12px] font-black">
                    {groupIdx + 1}
                  </span>
                  <span className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-slate-500">
                    {myDrops.length > 1 ? `Option group ${groupIdx + 1}` : "The trade"}
                  </span>
                </div>
                <ShiftTicket
                  label="You'd work my shift"
                  accent="red"
                  dateStr={dropDate}
                  allDates={allDates}
                  info={first.myShiftInfo}
                  shift={first.myShift}
                  holiday={first.droppedHoliday}
                  compact
                />
                {partnerWarnings.map((w) => (
                  <div
                    key={w.text}
                    className="mt-2 flex items-center gap-1.5 rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 text-[12px] font-bold text-[#C8101F]"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> For you: {w.text}
                  </div>
                ))}
                <SwapDivider below={partnerWarnings.length > 0} />
                <div className="mt-1 rounded-2xl bg-emerald-50/60 border border-emerald-100 p-3 pt-6">
                  <div className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-emerald-700 mb-2.5 px-1">
                    In return, I&apos;d work {group.length === 1 ? "your shift" : `any one of these ${group.length} shifts`}
                  </div>
                  <div className="flex flex-col gap-2">
                    {group.map((t, i) => {
                      const theirDate = t.returnDate || t.date;
                      const day = formatDay(theirDate, allDates);
                      const p = parseShiftInfo(t.theirShiftInfo);
                      const myWarnings = collectWarnings(
                        t.myPrevDayInfo,
                        t.theirShiftInfo,
                        t.myNextDayInfo || "OFF",
                        t.myPrevRestHours,
                        t.myNextRestHours,
                      );
                      return (
                        <div key={i} className="flex items-center gap-3 rounded-xl bg-white border border-emerald-100 px-3 py-2.5 shadow-sm">
                          <div className="flex flex-col items-center justify-center w-11 h-11 rounded-lg bg-slate-50 border border-slate-200 shrink-0">
                            <span className="text-[9px] font-extrabold uppercase tracking-wider text-[#F91124] leading-none">{day.weekday}</span>
                            <span className="text-[16px] font-black text-slate-900 leading-none mt-0.5">
                              {day.date.split(" ")[1]?.replace(",", "") || day.raw}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-[16px] font-black text-slate-900 whitespace-nowrap">{p.time}</span>
                              <span className="text-[12px] font-semibold text-slate-500 whitespace-nowrap">
                                {day.date}
                              </span>
                            </div>
                            <div className="mt-1.5">
                              <ShiftChips shift={t.theirShift} info={t.theirShiftInfo} holiday={t.pickedUpHoliday} />
                            </div>
                            <MiniFit
                              prevLabel={neighborLabel(theirDate, allDates, -1)}
                              nextLabel={neighborLabel(theirDate, allDates, 1)}
                              prevInfo={t.myPrevDayInfo}
                              pickupInfo={t.theirShiftInfo}
                              nextInfo={t.myNextDayInfo || "OFF"}
                              prevRest={t.myPrevRestHours}
                              nextRest={t.myNextRestHours}
                            />
                            {myWarnings.length > 0 && (
                              <div className="mt-1.5 text-[11px] font-bold text-[#C8101F] flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" /> For me: {myWarnings.map((w) => w.text).join(" · ")}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <CardFooter partnerFirst={firstName(partnerName)} />
      </Frame>
    </div>
  );
});
