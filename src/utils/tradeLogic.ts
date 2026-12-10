import { Employee, Shift, TradeMatch, DaySchedule } from '../types';
import { isCrewHoliday, parseDateString, resolveDateInRoster } from './parser';

export function isSeniorShift(shift: Shift | undefined | null): boolean {
  if (!shift) return false;
  const r = shift.role.toLowerCase();
  // Match: "senior", "seniors", "sr" (as a word or with trailing dot),
  // "s/r", "s&r", "s-r" (with optional spaces around separators),
  // "s.r", "s.r." (with optional spaces around dots)
  const seniorRegex = /\bseniors?\b|\bsr\b|\bsr\.|\bs\s*[\/\&\-]\s*r\b|\bs\s*\.\s*r(?:\s*\.|\b)/i;
  return seniorRegex.test(r);
}

export function isFloorShift(shift: Shift | undefined | null): boolean {
  if (!shift) return false;
  return !isSeniorShift(shift);
}

export function isOvertimeShift(shift: Shift | undefined | null): boolean {
  if (!shift) return false;
  if (typeof shift.isOvertime === 'boolean') return shift.isOvertime;
  const combined = `${shift.role || ''} ${shift.tradeHistory || ''}`;
  return /\b(overtime|ot|vot|mot|mando|mandatory\s*ot)\b|\(ot\b|\(overtime\b/i.test(combined);
}

export function hasSeniorShifts(employee: Employee): boolean {
  return Object.values(employee.schedule).some(day => 
    day.shifts.some(shift => isSeniorShift(shift))
  );
}

let cachedTodayInfo: { date: Date, year: number } | null = null;

function getTodayInfo() {
  const now = new Date();
  // Update cache if it's a new day or not initialized
  if (!cachedTodayInfo || cachedTodayInfo.date.getDate() !== now.getDate() || cachedTodayInfo.date.getMonth() !== now.getMonth()) {
    now.setHours(0, 0, 0, 0);
    cachedTodayInfo = { date: now, year: now.getFullYear() };
  }
  return cachedTodayInfo;
}

export function isFuture(dateStr: string, allDates?: string[]): boolean {
  const todayInfo = getTodayInfo();
  const parsed = allDates
    ? resolveDateInRoster(dateStr, allDates, todayInfo.year)
    : parseDateString(dateStr, todayInfo.year);
  if (parsed) {
    const parsedDate = new Date(parsed.year, parsed.month - 1, parsed.date);
    return parsedDate >= todayInfo.date;
  }
  return true;
}

export function isSameCalendarYear(dateA: string, dateB: string, allDates?: string[]): boolean {
  if (dateA === dateB) return true;
  const todayInfo = getTodayInfo();
  const parsedA = allDates
    ? resolveDateInRoster(dateA, allDates, todayInfo.year)
    : parseDateString(dateA, todayInfo.year);
  const parsedB = allDates
    ? resolveDateInRoster(dateB, allDates, todayInfo.year)
    : parseDateString(dateB, todayInfo.year);
  if (parsedA && parsedB) {
    return parsedA.year === parsedB.year;
  }
  return true;
}

const parseHoursCache: Record<string, number> = {};
function parseHours(timeStr: string) {
  if (parseHoursCache[timeStr] !== undefined) return parseHoursCache[timeStr];
  const [h, m] = timeStr.split(':').map(Number);
  const val = h + (m || 0) / 60;
  parseHoursCache[timeStr] = val;
  return val;
}

export function isShiftHolidayPay(dateStr: string, shift: Shift, allDates: string[], datesIdxMap?: Map<string, number>): boolean {
  if (isCrewHoliday(dateStr)) return true;
  
  // Check if the next calendar day is a holiday
  let nextDayIsHoliday = false;
  const idx = datesIdxMap ? datesIdxMap.get(dateStr) : allDates.indexOf(dateStr);
  if (idx !== undefined && idx !== -1 && idx < allDates.length - 1) {
    if (isCrewHoliday(allDates[idx + 1])) nextDayIsHoliday = true;
  } else {
    // If next date is not in allDates, manually add 1 day and check
    const todayInfo = getTodayInfo();
    const parsed = parseDateString(dateStr, todayInfo.year);
    if (parsed) {
      const nextDateObj = new Date(parsed.year, parsed.month - 1, parsed.date + 1);
      const nextDateStr = `${nextDateObj.getMonth() + 1}/${nextDateObj.getDate()}/${nextDateObj.getFullYear()}`;
      if (isCrewHoliday(nextDateStr)) nextDayIsHoliday = true;
    }
  }

  if (nextDayIsHoliday) {
    // If the next day is a holiday, and the current shift is a MID (midnight) shift or crosses midnight,
    // it counts as holiday pay.
    if (shift.shiftClass === 'MID') {
      return true;
    }
    const start = parseHours(shift.startTime);
    const end = parseHours(shift.endTime);
    if (end <= start) {
      return true;
    }
  }

  return false;
}

function shiftsOverlap(s1: Shift, s2: Shift) {
    let start1 = parseHours(s1.startTime);
    let end1 = parseHours(s1.endTime);
    if (end1 <= start1) end1 += 24;

    let start2 = parseHours(s2.startTime);
    let end2 = parseHours(s2.endTime);
    if (end2 <= start2) end2 += 24;

    return Math.max(start1, start2) < Math.min(end1, end2);
}

function getShiftDuration(s: Shift): number {
    let start = parseHours(s.startTime);
    let end = parseHours(s.endTime);
    if (end <= start) end += 24;
    return end - start;
}

function isSameDuration(s1: Shift, s2: Shift): boolean {
    const diff = Math.abs(getShiftDuration(s1) - getShiftDuration(s2));
    return diff <= 0.6; // Allow up to 30 mins difference (e.g. unpaid lunch)
}

function overlapsAny(shift: Shift, existingShifts: Shift[]) {
    return existingShifts.some(s => shiftsOverlap(shift, s));
}

export function getShiftClassFromTimeText(text: string): 'AM' | 'PM' | 'MID' | 'OFF' {
  if (!text || typeof text !== 'string') return 'OFF';
  if (text === 'OFF' || text.toLowerCase() === 'off') return 'OFF';
  const match = text.match(/([0-1]?\d|2[0-3]):[0-5]\d/);
  if (match) {
    const hr = parseInt(match[1], 10);
    if (hr >= 5 && hr < 12) return 'AM';
    if (hr >= 12 && hr < 18) return 'PM';
    return 'MID';
  }
  if (text.includes('AM')) return 'AM';
  if (text.includes('PM')) return 'PM';
  if (text.includes('MID')) return 'MID';
  return 'OFF';
}

export function isShortback(
  prevShiftText: string,
  nextShiftText: string,
  restHours?: number
): boolean {
  if (restHours === undefined) return false;
  
  // Rule 1: Back-to-back/consecutive shifts are NOT shortbacks (rest hours <= 0.5)
  if (restHours <= 0.5) {
    return false;
  }

  // Rule 2: Shortbacks are only when rest is 8 hours or less
  if (restHours > 8) {
    return false;
  }

  const c1 = getShiftClassFromTimeText(prevShiftText);
  const c2 = getShiftClassFromTimeText(nextShiftText);

  if (c1 === 'OFF' || c2 === 'OFF') {
    return false;
  }

  // Rule 3: AM then MID on the same workday is not a shortback
  if (c1 === 'AM' && c2 === 'MID') {
    return false;
  }

  // Rule 4: AM then PM is not a shortback
  if (c1 === 'AM' && c2 === 'PM') {
    return false;
  }

  // Rule 5: PM then MID is not a shortback
  if (c1 === 'PM' && c2 === 'MID') {
    return false;
  }

  // Rule 6: MID then PM is a shortback
  if (c1 === 'MID' && c2 === 'PM') {
    return true;
  }

  // Rule 7: PM then AM is a shortback
  if (c1 === 'PM' && c2 === 'AM') {
    return true;
  }

  return true;
}

function getRestHours(prevShiftStartStr: string, prevShiftEndStr: string, nextShiftStartStr: string): number {
  const prevStart = parseHours(prevShiftStartStr);
  const prevEnd = parseHours(prevShiftEndStr);
  const nextStart = parseHours(nextShiftStartStr);

  const prevCrossesMidnight = prevStart > prevEnd;
  const prevEndTimeRelativeToDay1 = prevCrossesMidnight ? 24 + prevEnd : prevEnd;

  const nextStartTimeRelativeToDay1 = 24 + nextStart;

  return nextStartTimeRelativeToDay1 - prevEndTimeRelativeToDay1;
}

function causesShortback(
  employee: Employee,
  selectedDate: string,
  newShift: Shift,
  dates: string[],
  datesIdxMap: Map<string, number>,
  latestShiftMap: Map<string, Map<string, Shift | null>>,
  earliestShiftMap: Map<string, Map<string, Shift | null>>,
  dropDate?: string
): boolean {
  const dateIdx = datesIdxMap.get(selectedDate);
  if (dateIdx === undefined) return false;
  const prevDate = dateIdx > 0 ? dates[dateIdx - 1] : null;
  const nextDate = dateIdx < dates.length - 1 ? dates[dateIdx + 1] : null;

  if (prevDate && prevDate !== dropDate) {
     const latestShift = latestShiftMap.get(employee.name)?.get(prevDate);
     if (latestShift) {
        const rest = getRestHours(latestShift.startTime, latestShift.endTime, newShift.startTime);
        if (isShortback(
          `${latestShift.startTime} - ${latestShift.endTime} (${latestShift.shiftClass})`,
          `${newShift.startTime} - ${newShift.endTime} (${newShift.shiftClass})`,
          rest
        )) return true;
     }
  }

  if (nextDate && nextDate !== dropDate) {
     const earliestShift = earliestShiftMap.get(employee.name)?.get(nextDate);
     if (earliestShift) {
        const rest = getRestHours(newShift.startTime, newShift.endTime, earliestShift.startTime);
        if (isShortback(
          `${newShift.startTime} - ${newShift.endTime} (${newShift.shiftClass})`,
          `${earliestShift.startTime} - ${earliestShift.endTime} (${earliestShift.shiftClass})`,
          rest
        )) return true;
     }
  }

  return false;
}

function checkNextDayShortback(shiftStart: string, shiftEnd: string, nextDayShifts: Shift[]): boolean {
  if (!nextDayShifts || nextDayShifts.length === 0) return false;
  const earliestShift = nextDayShifts.reduce((earliest, current) => {
       return parseHours(current.startTime) < parseHours(earliest.startTime) ? current : earliest;
  }, nextDayShifts[0]);
  const rest = getRestHours(shiftStart, shiftEnd, earliestShift.startTime);
  return isShortback(
    `${shiftStart} - ${shiftEnd}`,
    `${earliestShift.startTime} - ${earliestShift.endTime} (${earliestShift.shiftClass})`,
    rest
  );
}

export function findTrades(
  me: Employee, 
  allEmployees: Employee[], 
  dates: string[], 
  allowDoubles: boolean,
  filters: { AM: boolean, PM: boolean, MID: boolean },
  allowShortbacks: boolean,
  outcomeAction: 'All' | 'Direct Swap' | 'Cross-Day Swap',
  protectedDays: string[] = [],
  allowSplitDaysOff: boolean = false,
  protectTwoDaysOff: boolean = false,
  protectSingleDaysOff: boolean = false,
  doubleShiftGiveAway?: Record<string, string>,
  targetDates?: string[],
  coworkerAllowSplitDaysOff: boolean = false,
  coworkerProtectTwoDaysOff: boolean = false,
  coworkerProtectSingleDaysOff: boolean = false,
  coworkerAllowShortbacks: boolean = true
): TradeMatch[] {
  const matches: TradeMatch[] = [];

  const datesIdxMap = new Map<string, number>();
  for (let i = 0; i < dates.length; i++) {
    datesIdxMap.set(dates[i], i);
  }

  const protectedDaysSet = new Set(protectedDays);
  const isValidShift = (s: Shift) => filters[s.shiftClass];

  // Precompute latest and earliest shifts for all employees on all dates
  const latestShiftMap = new Map<string, Map<string, Shift | null>>();
  const earliestShiftMap = new Map<string, Map<string, Shift | null>>();

  for (const emp of allEmployees) {
    const lMap = new Map<string, Shift | null>();
    const eMap = new Map<string, Shift | null>();
    latestShiftMap.set(emp.name, lMap);
    earliestShiftMap.set(emp.name, eMap);

    for (const d of dates) {
      const shifts = emp.schedule[d]?.shifts || [];
      if (shifts.length > 0) {
        const latest = shifts.reduce((latest, current) => {
          const getEndRel = (s: Shift) => {
            const st = parseHours(s.startTime);
            const en = parseHours(s.endTime);
            return st > en ? 24 + en : en;
          };
          return getEndRel(current) > getEndRel(latest) ? current : latest;
        }, shifts[0]);
        lMap.set(d, latest);

        const earliest = shifts.reduce((earliest, current) => {
          return parseHours(current.startTime) < parseHours(earliest.startTime) ? current : earliest;
        }, shifts[0]);
        eMap.set(d, earliest);
      } else {
        lMap.set(d, null);
        eMap.set(d, null);
      }
    }
  }

  const datesToSearch = targetDates && targetDates.length > 0 ? targetDates : dates;

  for (const date of datesToSearch) {
    const myDay = me.schedule[date];
    const myShifts = myDay?.shifts || [];
    const dateIdx = datesIdxMap.get(date) ?? 0;
    const nextDate = dateIdx < dates.length - 1 ? dates[dateIdx + 1] : null;

    if (myShifts.length === 0) continue;

    let shiftsToGiveAway = myShifts;
    if (doubleShiftGiveAway && doubleShiftGiveAway[date] && myShifts.length > 1) {
      const selection = doubleShiftGiveAway[date];
      if (selection !== "both") {
        const parts = selection.split(",");
        shiftsToGiveAway = myShifts.filter((ms) =>
          parts.includes(`${ms.startTime}-${ms.endTime}`),
        );
      }
    }

    // Precompute contiguous days-off blocks for 'me' assuming 'date' is dropped
    const blockStarts = new Array<number>(dates.length);
    const blockEnds = new Array<number>(dates.length);

    let inOffBlock = false;
    let currentStart = 0;
    for (let i = 0; i < dates.length; i++) {
      const d = dates[i];
      const isWorked = d !== date && (me.schedule[d]?.shifts || []).length > 0;
      if (!isWorked) {
        if (!inOffBlock) {
          inOffBlock = true;
          currentStart = i;
        }
      } else {
        if (inOffBlock) {
          inOffBlock = false;
          const end = i - 1;
          for (let j = currentStart; j <= end; j++) {
            blockStarts[j] = currentStart;
            blockEnds[j] = end;
          }
        }
        blockStarts[i] = -1;
        blockEnds[i] = -1;
      }
    }
    if (inOffBlock) {
      const end = dates.length - 1;
      for (let j = currentStart; j <= end; j++) {
        blockStarts[j] = currentStart;
        blockEnds[j] = end;
      }
    }

    const breaksDaysOffRules = (emp: Employee, dropDate: string, pickUpDate: string) => {
      const isCoworker = emp.name !== me.name;
      const activeAllowSplit = isCoworker ? coworkerAllowSplitDaysOff : allowSplitDaysOff;
      const activeProtectTwo = isCoworker ? coworkerProtectTwoDaysOff : protectTwoDaysOff;
      const activeProtectSingle = isCoworker ? coworkerProtectSingleDaysOff : protectSingleDaysOff;

      // If split is allowed and neither 2-day nor single-day protections are enabled, we can skip computation.
      if (activeAllowSplit && !activeProtectTwo && !activeProtectSingle) {
        return false;
      }
      
      const targetIdx = datesIdxMap.get(pickUpDate);
      if (targetIdx === undefined) return false;

      const worksAnyhow = (emp.schedule[pickUpDate]?.shifts || []).length > 0;
      if (worksAnyhow) return false;

      // Compute contiguous days-off blocks dynamically for this employee
      const empBlockStarts = new Array<number>(dates.length);
      const empBlockEnds = new Array<number>(dates.length);

      let inOff = false;
      let curStart = 0;
      for (let i = 0; i < dates.length; i++) {
        const d = dates[i];
        // employee is off if the date is the one they drop (dropDate) or if their existing schedule has no shifts
        const isWorked = d !== dropDate && (emp.schedule[d]?.shifts || []).length > 0;
        if (!isWorked) {
          if (!inOff) {
            inOff = true;
            curStart = i;
          }
        } else {
          if (inOff) {
            inOff = false;
            const end = i - 1;
            for (let j = curStart; j <= end; j++) {
              empBlockStarts[j] = curStart;
              empBlockEnds[j] = end;
            }
          }
          empBlockStarts[i] = -1;
          empBlockEnds[i] = -1;
        }
      }
      if (inOff) {
        const end = dates.length - 1;
        for (let j = curStart; j <= end; j++) {
          empBlockStarts[j] = curStart;
          empBlockEnds[j] = end;
        }
      }

      const offStart = empBlockStarts[targetIdx];
      const offEnd = empBlockEnds[targetIdx];
      if (offStart === undefined || offStart === -1) return false;
      
      const offLength = offEnd - offStart + 1;

      if (!activeAllowSplit) {
          const isMiddle = targetIdx > offStart && targetIdx < offEnd;
          if (offLength >= 3 && isMiddle) return true;
      }
      
      if (activeProtectTwo && offLength === 2) {
          return true;
      }

      if (activeProtectSingle && offLength === 1) {
          let leftWorkLength = 0;
          let leftIdx = targetIdx - 1;
          while (leftIdx >= 0 && empBlockStarts[leftIdx] === -1) {
              leftWorkLength++;
              leftIdx--;
          }

          let rightWorkLength = 0;
          let rightIdx = targetIdx + 1;
          while (rightIdx < dates.length && empBlockStarts[rightIdx] === -1) {
              rightWorkLength++;
              rightIdx++;
          }

          if ((leftWorkLength >= 2 && rightWorkLength >= 2) || (leftWorkLength + 1 + rightWorkLength > 8)) {
              return true;
          }
      }
      
      return false;
    };

    for (const other of allEmployees) {
      if (other.name === me.name) continue;

      const otherDay = other.schedule[date];
      if (!otherDay) continue;

      const otherShifts = otherDay.shifts || [];

      // DIRECT SWAP
      if (otherShifts.length > 0 && (outcomeAction === 'All' || outcomeAction === 'Direct Swap')) {
        if (!protectedDaysSet.has(date)) {
          for (const ms of shiftsToGiveAway) {
            for (const os of otherShifts) {
              if (isValidShift(os) && (ms.startTime !== os.startTime || ms.endTime !== os.endTime) && isSameDuration(ms, os)) {
                 
                 // Senior / Floor restriction: SR shifts can only be worked by employees with Senior shifts.
                 if (isSeniorShift(ms) && !hasSeniorShifts(other)) continue;
                 if (isSeniorShift(os) && !hasSeniorShifts(me)) continue;
                 
                 // Overlap checks for the new shifts against their remaining shifts for the day
                 const myRemaining = myShifts.filter(s => s !== ms);
                 if (overlapsAny(os, myRemaining)) continue;
                 
                 const otherRemaining = otherShifts.filter(s => s !== os);
                 if (overlapsAny(ms, otherRemaining)) continue;

                 const pShortback = causesShortback(other, date, ms, dates, datesIdxMap, latestShiftMap, earliestShiftMap);
                 const mShortback = causesShortback(me, date, os, dates, datesIdxMap, latestShiftMap, earliestShiftMap);
                 const isShortback = pShortback || mShortback;

                 if (!allowShortbacks && mShortback) continue;
                 if (!coworkerAllowShortbacks && pShortback) continue;

                 let prevDayString = 'OFF';
                 const prevDate = dateIdx > 0 ? dates[dateIdx - 1] : null;
                 if (prevDate && other.schedule[prevDate] && other.schedule[prevDate].shifts.length > 0) {
                     prevDayString = other.schedule[prevDate].shifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ');
                 }

                 let nextDayString = 'OFF';
                 if (nextDate && other.schedule[nextDate] && other.schedule[nextDate].shifts.length > 0) {
                     const causesNextDaySb = checkNextDayShortback(ms.startTime, ms.endTime, other.schedule[nextDate].shifts);
                     nextDayString = other.schedule[nextDate].shifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ');
                     if (causesNextDaySb) nextDayString += ' (Shortback!)';
                 }
                 
                 let dropDayString = 'OFF';
                 if (otherShifts.length > 0) {
                     dropDayString = otherShifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ');
                 }

                 matches.push({
                   partnerName: other.name,
                   date,
                   type: 'Direct Swap',
                   partnerPrevRestHours: (() => {
                     if (prevDate) {
                       const latestShift = latestShiftMap.get(other.name)?.get(prevDate);
                       if (latestShift) {
                         return getRestHours(latestShift.startTime, latestShift.endTime, ms.startTime);
                       }
                     }
                     return undefined;
                   })(),
                   partnerNextRestHours: (() => {
                     if (nextDate) {
                       const earliestShift = earliestShiftMap.get(other.name)?.get(nextDate);
                       if (earliestShift) {
                         return getRestHours(ms.startTime, ms.endTime, earliestShift.startTime);
                       }
                     }
                     return undefined;
                   })(),
                   myPrevRestHours: (() => {
                     if (prevDate) {
                       const latestShift = latestShiftMap.get(me.name)?.get(prevDate);
                       if (latestShift) {
                         return getRestHours(latestShift.startTime, latestShift.endTime, os.startTime);
                       }
                     }
                     return undefined;
                   })(),
                   myNextRestHours: (() => {
                     if (nextDate) {
                       const earliestShift = earliestShiftMap.get(me.name)?.get(nextDate);
                       if (earliestShift) {
                         return getRestHours(os.startTime, os.endTime, earliestShift.startTime);
                       }
                     }
                     return undefined;
                   })(),
                   myPrevDayInfo: (() => {
                     const idx = dateIdx;
                     const prevD = idx > 0 ? dates[idx - 1] : null;
                     return prevD && me.schedule[prevD] && me.schedule[prevD].shifts.length > 0
                       ? me.schedule[prevD].shifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ')
                       : 'OFF';
                   })(),
                   myDropDayInfo: myShifts.length > 0
                     ? myShifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ')
                     : 'OFF',
                   myNextDayInfo: (() => {
                     const idx = dateIdx;
                     const nextD = idx < dates.length - 1 ? dates[idx + 1] : null;
                     if (nextD && me.schedule[nextD] && me.schedule[nextD].shifts.length > 0) {
                       const hasSb = checkNextDayShortback(os.startTime, os.endTime, me.schedule[nextD].shifts);
                       return me.schedule[nextD].shifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ') + (hasSb ? ' (Shortback!)' : '');
                     }
                     return 'OFF';
                   })(),
                   myShiftInfo: `${ms.startTime} - ${ms.endTime} (${ms.shiftClass})`,
                   theirShiftInfo: `${os.startTime} - ${os.endTime} (${os.shiftClass})`,
                   partnerPrevDayInfo: prevDayString,
                   partnerDropDayInfo: dropDayString,
                   partnerNextDayInfo: nextDayString,
                   isShortback,
                   droppedHoliday: isShiftHolidayPay(date, ms, dates, datesIdxMap),
                   pickedUpHoliday: isShiftHolidayPay(date, os, dates, datesIdxMap),
                   myShift: ms,
                   theirShift: os
                 });
              }
            }
          }
        }
      }

      // CROSS-DAY SWAP
      if ((otherShifts.length === 0 || allowDoubles) && (outcomeAction === 'All' || outcomeAction === 'Cross-Day Swap')) {
        for (const ms of shiftsToGiveAway) {
           if (overlapsAny(ms, otherShifts)) continue;

           let dropDayString = 'OFF';
           if (otherShifts.length > 0) {
               dropDayString = otherShifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ');
           }

           let prevDayString = 'OFF';
           const prevDate = dateIdx > 0 ? dates[dateIdx - 1] : null;
           if (prevDate && other.schedule[prevDate] && other.schedule[prevDate].shifts.length > 0) {
               prevDayString = other.schedule[prevDate].shifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ');
           }

           // Find a returnDate
           for (const returnDate of dates) {
              if (returnDate === date) continue;
              // Rule: Schedules cannot be traded between different calendar years
              if (!isSameCalendarYear(date, returnDate, dates)) continue;
              if (protectedDaysSet.has(returnDate)) continue;

              const myReturnDateShifts = me.schedule[returnDate]?.shifts || [];
              if (myReturnDateShifts.length > 0 && !allowDoubles) continue;

              if (breaksDaysOffRules(other, returnDate, date)) continue;
              if (breaksDaysOffRules(me, date, returnDate)) continue;

              const otherReturnDateShifts = other.schedule[returnDate]?.shifts || [];
              if (otherReturnDateShifts.length === 0) continue;

              for (const os2 of otherReturnDateShifts) {
                  if (isValidShift(os2) && isSameDuration(ms, os2)) {
                      if (overlapsAny(os2, myReturnDateShifts)) continue;

                      // Senior / Floor restriction: SR shifts can only be worked by employees with Senior shifts.
                      if (isSeniorShift(ms) && !hasSeniorShifts(other)) continue;
                      if (isSeniorShift(os2) && !hasSeniorShifts(me)) continue;

                      const pShortback = causesShortback(other, date, ms, dates, datesIdxMap, latestShiftMap, earliestShiftMap, returnDate);
                      const mShortback = causesShortback(me, returnDate, os2, dates, datesIdxMap, latestShiftMap, earliestShiftMap, date);
                      const isShortback = pShortback || mShortback;

                      if (!allowShortbacks && mShortback) continue;
                      if (!coworkerAllowShortbacks && pShortback) continue;

                      let nextDayString = 'OFF';
                      if (nextDate && other.schedule[nextDate] && other.schedule[nextDate].shifts.length > 0) {
                         const causesNextDaySb = checkNextDayShortback(ms.startTime, ms.endTime, other.schedule[nextDate].shifts);
                         nextDayString = other.schedule[nextDate].shifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ');
                         if (causesNextDaySb) nextDayString += ' (Shortback!)';
                      }

                      matches.push({
                         partnerName: other.name,
                         date, 
                         returnDate: returnDate,
                         type: 'Cross-Day Swap',
                         partnerPrevRestHours: (() => {
                           if (prevDate) {
                             const latestShift = latestShiftMap.get(other.name)?.get(prevDate);
                             if (latestShift) {
                               return getRestHours(latestShift.startTime, latestShift.endTime, ms.startTime);
                             }
                           }
                           return undefined;
                         })(),
                         partnerNextRestHours: (() => {
                           if (nextDate) {
                             const earliestShift = earliestShiftMap.get(other.name)?.get(nextDate);
                             if (earliestShift) {
                               return getRestHours(ms.startTime, ms.endTime, earliestShift.startTime);
                             }
                           }
                           return undefined;
                         })(),
                         myPrevRestHours: (() => {
                           const rIdx = datesIdxMap.get(returnDate) ?? 0;
                           const rPrevDate = rIdx > 0 ? dates[rIdx - 1] : null;
                           if (rPrevDate) {
                             const latestShift = latestShiftMap.get(me.name)?.get(rPrevDate);
                             if (latestShift) {
                               return getRestHours(latestShift.startTime, latestShift.endTime, os2.startTime);
                             }
                           }
                           return undefined;
                         })(),
                         myNextRestHours: (() => {
                           const rIdx = datesIdxMap.get(returnDate) ?? 0;
                           const rNextDate = rIdx < dates.length - 1 ? dates[rIdx + 1] : null;
                           if (rNextDate) {
                             const earliestShift = earliestShiftMap.get(me.name)?.get(rNextDate);
                             if (earliestShift) {
                               return getRestHours(os2.startTime, os2.endTime, earliestShift.startTime);
                             }
                           }
                           return undefined;
                         })(),
                         myPrevDayInfo: (() => {
                           const idx = datesIdxMap.get(returnDate) ?? 0;
                           const prevD = idx > 0 ? dates[idx - 1] : null;
                           return prevD && me.schedule[prevD] && me.schedule[prevD].shifts.length > 0
                             ? me.schedule[prevD].shifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ')
                             : 'OFF';
                         })(),
                         myDropDayInfo: (() => {
                           const returnShifts = me.schedule[returnDate]?.shifts || [];
                           return returnShifts.length > 0
                             ? returnShifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ')
                             : 'OFF';
                         })(),
                         myNextDayInfo: (() => {
                           const idx = datesIdxMap.get(returnDate) ?? 0;
                           const nextD = idx < dates.length - 1 ? dates[idx + 1] : null;
                           if (nextD && me.schedule[nextD] && me.schedule[nextD].shifts.length > 0) {
                             const hasSb = checkNextDayShortback(os2.startTime, os2.endTime, me.schedule[nextD].shifts);
                             return me.schedule[nextD].shifts.map(s => `${s.startTime} - ${s.endTime}`).join(', ') + (hasSb ? ' (Shortback!)' : '');
                           }
                           return 'OFF';
                         })(),
                         myShiftInfo: `${ms.startTime} - ${ms.endTime} (${ms.shiftClass})`,
                         theirShiftInfo: `${os2.startTime} - ${os2.endTime} (${os2.shiftClass})`,
                         partnerPrevDayInfo: prevDayString,
                         partnerDropDayInfo: dropDayString,
                         partnerNextDayInfo: nextDayString,
                         isShortback,
                         droppedHoliday: isShiftHolidayPay(date, ms, dates, datesIdxMap),
                         pickedUpHoliday: isShiftHolidayPay(returnDate, os2, dates, datesIdxMap),
                         myShift: ms,
                         theirShift: os2
                      });
                  }
              }
           }
        }
      } // End Cross-Day Swap

    }
  }

  return matches;
}
