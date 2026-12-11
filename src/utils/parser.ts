import { Employee, Shift, ShiftClass, DaySchedule } from '../types';
import * as xlsx from 'xlsx';

// Turn spreadsheet bytes (.xlsx, .xls, .csv, ...) into a 2D array of strings.
// Every sheet is included, with two empty spacer rows after each one.
export function workbookToRows(data: ArrayBuffer): string[][] {
  const workbook = xlsx.read(data, { type: 'array' });
  const allRows: string[][] = [];

  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    // raw: false ensures formatted text (e.g. dates formatting) is preserved
    const rawRows = xlsx.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '', raw: false });
    const rows = rawRows.map(row =>
      row.map(cell => cell != null ? String(cell) : '')
    );
    if (rows.length > 0) {
      allRows.push(...rows);
      // Add a spacer row between sheets just in case to reset logic
      allRows.push([], []);
    }
  }
  return allRows;
}

// Parse an Excel file into a 2D array of strings
export async function parseExcelFile(file: File): Promise<string[][]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        resolve(workbookToRows(e.target?.result as ArrayBuffer));
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
}

const parseDateStringCache = new Map<string, { month: number; date: number; year: number } | null>();

export const hasExplicitYear = (ds: string): boolean => {
  if (!ds || typeof ds !== 'string') return false;
  if (/\b20\d{2}\b/.test(ds)) return true;
  if (/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}/.test(ds)) return true;
  if (/\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}/.test(ds)) return true;
  return false;
};

export const parseDateString = (ds: string, defaultYear: number) => {
  const cacheKey = `${ds}-${defaultYear}`;
  if (parseDateStringCache.has(cacheKey)) {
    return parseDateStringCache.get(cacheKey)!;
  }

  const result = (() => {
    const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

    // Try ISO YYYY-MM-DD or YYYY/MM/DD first so it isn't misread as MM-DD-YY
    const isoMatch = ds.match(/\b(20\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})\b/);
    if (isoMatch) {
       const y = parseInt(isoMatch[1], 10);
       const m = parseInt(isoMatch[2], 10);
       const d = parseInt(isoMatch[3], 10);
       if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
         return { month: m, date: d, year: y };
       }
    }
    
    // Try to find MM/DD/YYYY or MM/DD or MM-DD-YYYY or MM-DD
    const numericMatch = ds.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
    if (numericMatch) {
       const m = parseInt(numericMatch[1], 10);
       const d = parseInt(numericMatch[2], 10);
       let y = numericMatch[3] ? parseInt(numericMatch[3], 10) : defaultYear;
       if (y < 100) y += 2000;
       return { month: m, date: d, year: y };
    }
    
    // Try to find text dates e.g. Oct 21st, 21st Oct
    const textMatch = ds.toLowerCase();
    let m = -1;
    for(let i=0; i<monthNames.length; i++) {
       if (textMatch.includes(monthNames[i])) {
          m = i + 1;
          break;
       }
    }
    
    const dayMatch = ds.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/i);
    const d = dayMatch ? parseInt(dayMatch[1], 10) : NaN;
    
    const yearMatch = ds.match(/\b(20\d{2})\b/);
    const y = yearMatch ? parseInt(yearMatch[1], 10) : defaultYear;
    
    if (m !== -1 && !isNaN(d)) {
       return { month: m, date: d, year: y };
    }
    
    return null;
  })();

  parseDateStringCache.set(cacheKey, result);
  return result;
};

/**
 * Resolves a date string's month, day, and calendar year.
 * When date headers omit the year on a Dec->Jan boundary roster (no mid-year months),
 * assigns Nov/Dec and Jan/Feb to consecutive years so year-boundary sorting and rules stay accurate.
 */
export const resolveDateInRoster = (
  ds: string,
  allDates: string[] = [],
  defaultYear: number = new Date().getFullYear(),
): { month: number; date: number; year: number } | null => {
  const parsed = parseDateString(ds, defaultYear);
  if (!parsed) return null;
  if (hasExplicitYear(ds) || allDates.length === 0) {
    return parsed;
  }

  let hasLateYear = false;
  let hasEarlyYear = false;
  let hasMidYear = false;
  let explicitLateYear: number | null = null;
  let explicitEarlyYear: number | null = null;

  for (const d of allDates) {
    const p = parseDateString(d, defaultYear);
    if (!p) continue;
    if (p.month >= 11) {
      hasLateYear = true;
      if (hasExplicitYear(d)) explicitLateYear = p.year;
    } else if (p.month <= 2) {
      hasEarlyYear = true;
      if (hasExplicitYear(d)) explicitEarlyYear = p.year;
    } else if (p.month >= 5 && p.month <= 8) {
      hasMidYear = true;
    }
  }

  if (hasLateYear && hasEarlyYear && !hasMidYear) {
    const todayMonth = new Date().getMonth() + 1;
    let lateYear = defaultYear;
    let earlyYear = defaultYear + 1;

    if (explicitLateYear !== null) {
      lateYear = explicitLateYear;
      earlyYear = explicitLateYear + 1;
    } else if (explicitEarlyYear !== null) {
      earlyYear = explicitEarlyYear;
      lateYear = explicitEarlyYear - 1;
    } else if (todayMonth <= 2) {
      lateYear = defaultYear - 1;
      earlyYear = defaultYear;
    }

    if (parsed.month >= 11) {
      return { ...parsed, year: lateYear };
    }
    if (parsed.month <= 2) {
      return { ...parsed, year: earlyYear };
    }
  }

  return parsed;
};

// Naive CSV/TSV parser that handles quotes
export function parseCSV(text: string, delimiter = '\t'): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (char === '"' && inQuotes && nextChar === '"') {
      currentCell += '"';
      i++; // skip escaped quote
    } else if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === delimiter && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++; // skip \n
      }
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += char;
    }
  }
  
  if (currentCell || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }

  return rows;
}

function getShiftClass(startHour: number): ShiftClass {
  if (startHour >= 5 && startHour < 12) return 'AM';
  if (startHour >= 12 && startHour < 18) return 'PM';
  return 'MID';
}

export function parseShiftCell(cell: string): Shift[] {
  if (!cell || typeof cell !== 'string' || cell.trim() === '') return [];
  
  // Replace actual newlines, or literal \n that might have slipped through
  const normalizedCell = cell.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\\n/g, '\n');
  const lines = normalizedCell.split(/\r?\n|;/).map(l => l.trim()).filter(Boolean); // split by newline or ;
  
  const shifts: Shift[] = [];
  let currentRole = 'Schedulers, Floor'; // default
  let pendingTime = '';
  let pendingTrade = '';

  const normalizeTime = (t: string) => {
     t = t.trim().toLowerCase();
     let pm = t.includes('pm') || t.includes('p.m.');
     let am = t.includes('am') || t.includes('a.m.');
     t = t.replace(/(am|pm|a\.m\.|p\.m\.)/g, '').trim();
     if (t.length === 4 && !t.includes(':')) {
         t = t.slice(0, 2) + ':' + t.slice(2);
     } else if (t.length <= 2 && !t.includes(':')) {
         t = t + ':00';
     }
     let [h, m] = t.split(':').map(Number);
     if (isNaN(h)) h = 0;
     if (isNaN(m)) m = 0;
     if (pm && h < 12) h += 12;
     if (am && h === 12) h = 0;
     return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  };

    const isOvertimeMarker = (text: string) =>
      /\b(overtime|ot|vot|mot|mando|mandatory\s*ot)\b|\(ot\b|\(overtime\b/i.test(text);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      
      // Broad time match
      const timeMatchRegex = /(\d{1,2}(?::\d{2})?(?:\s*(?:am|pm|a\.m\.|p\.m\.))?\s*(?:-|to)\s*\d{1,2}(?::\d{2})?(?:\s*(?:am|pm|a\.m\.|p\.m\.))?)|(\d{4}\s*-\s*\d{4})/i;
      const timeMatch = line.match(timeMatchRegex);
      
      if (timeMatch) {
        pendingTime = timeMatch[0];
        let shiftIsOvertime = isOvertimeMarker(line) || isOvertimeMarker(currentRole);
        const wordsExceptTime = line.replace(timeMatch[0], '').trim();
        if (wordsExceptTime && !/^\(?(ot|overtime|vot|mot)\)?$/i.test(wordsExceptTime)) {
          currentRole = wordsExceptTime;
        }
        
        // Check next line for trade or overtime info
        if (
          i + 1 < lines.length &&
          (lines[i + 1].startsWith('(From') ||
            lines[i + 1].startsWith('(To') ||
            lines[i + 1].startsWith('(OT') ||
            lines[i + 1].startsWith('(Overtime') ||
            lines[i + 1].startsWith('(VOT') ||
            lines[i + 1].startsWith('(MOT') ||
            /^\(?(ot|overtime|vot|mot|mando)\)?$/i.test(lines[i + 1]))
        ) {
          pendingTrade = lines[i + 1];
          if (isOvertimeMarker(lines[i + 1])) {
            shiftIsOvertime = true;
          }
          i++; // skip it
        }
        
        // Add shift: parse and store under the designated role
        let parts = pendingTime.split(/(?:-|to)/i).map(x => x.trim());
        if (parts.length >= 2) {
            const start = normalizeTime(parts[0]);
            const end = normalizeTime(parts[1]);
            const startHour = parseInt(start.split(':')[0], 10);
            
            const parseHoursNum = (timeStr: string) => {
                const [h, m] = timeStr.split(':').map(Number);
                return h + (m || 0) / 60;
            };

            const isDup = shifts.some(s => parseHoursNum(s.startTime) === parseHoursNum(start) && parseHoursNum(s.endTime) === parseHoursNum(end));
            
            const targetStr = currentRole.toLowerCase().replace(/\s+/g, '');
            const isTarget = 
              shiftIsOvertime ||
              targetStr.includes('scheduler') || 
              targetStr.includes('floor') || 
              targetStr.includes('trainer') || 
              targetStr.includes('project') || 
              targetStr.includes('senior') || 
              targetStr.includes('sr') || 
              targetStr.includes('s/r') || 
              targetStr.includes('s&r') || 
              targetStr.includes('s-r') || 
              targetStr.includes('sr.') || 
              targetStr.includes('s.r.') || 
              targetStr.includes('s.r') || 
              targetStr.includes('reserve') || 
              targetStr.includes('standby') || 
              targetStr.includes('split') || 
              targetStr.includes('staffing') || 
              targetStr.includes('desk') || 
              targetStr.includes('coordinator') || 
              targetStr.includes('lead') || 
              targetStr.includes('sup') || 
              targetStr.includes('coord') || 
              targetStr.includes('specialist') || 
              targetStr.includes('manager') || 
              targetStr.includes('admin') || 
              targetStr.includes('agent') || 
              targetStr.includes('rep') || 
              targetStr.includes('support') ||
              targetStr.includes('overtime') ||
              /\b(ot|vot|mot|mando)\b/i.test(currentRole) ||
              currentRole === '';
            
            if (!isDup && isTarget) {
              shifts.push({
                id: Math.random().toString(36).substring(7),
                role: currentRole || "Schedulers, Floor", // normalize or use role
                startTime: start,
                endTime: end,
                shiftClass: getShiftClass(isNaN(startHour) ? 0 : startHour),
                tradeHistory: pendingTrade,
                rawText: cell.trim(),
                isOvertime: shiftIsOvertime,
              });
            }
        }
        
        pendingTime = '';
        pendingTrade = '';
      } else {
         if (!line.startsWith('(')) {
            currentRole = line; // Update role if it's not a trade text
         }
      }
    }

    // Optional extra filter just to be certain.
    return shifts.filter(s => {
     if (s.isOvertime) return true;
     const r = s.role.toLowerCase().replace(/\s+/g, '');
     return r.includes('scheduler') || 
            r.includes('floor') || 
            r.includes('trainer') || 
            r.includes('project') || 
            r.includes('senior') || 
            r.includes('sr') || 
            r.includes('s/r') || 
            r.includes('s&r') || 
            r.includes('s-r') || 
            r.includes('sr.') || 
            r.includes('s.r.') || 
            r.includes('s.r') || 
            r.includes('reserve') || 
            r.includes('standby') || 
            r.includes('split') || 
            r.includes('staffing') || 
            r.includes('desk') || 
            r.includes('coordinator') || 
            r.includes('lead') || 
            r.includes('sup') || 
            r.includes('coord') || 
            r.includes('specialist') || 
            r.includes('manager') || 
            r.includes('admin') || 
            r.includes('agent') || 
            r.includes('rep') || 
            r.includes('support') ||
            r.includes('overtime');
   });
 }

const isCrewHolidayCache = new Map<string, boolean>();

export function isCrewHoliday(dateStr: string): boolean {
  if (isCrewHolidayCache.has(dateStr)) {
    return isCrewHolidayCache.get(dateStr)!;
  }
  const result = (() => {
    let m: number, d: number, y: number;

    // Extract something like m/d or m/d/y
    const match = dateStr.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
    if (match) {
      m = Number(match[1]);
      d = Number(match[2]);
      y = match[3] ? Number(match[3]) : new Date().getFullYear();
      if (y < 100) y = 2000 + y;
    } else {
      // Fallback: try parsing the natural language date
      const cleanDateStr = dateStr.replace(/(st|nd|rd|th)\b/gi, '');
      const ts = Date.parse(cleanDateStr);
      if (!isNaN(ts)) {
        const dt = new Date(ts);
        m = dt.getMonth() + 1;
        d = dt.getDate();
        y = new Date().getFullYear(); // We just need month/day for most holidays, assume current year if unknown
        
        // We don't care about the year if the user imports relative dates without a year, 
        // but if the date string has a 4-digit code it might be parsed and will provide the right year.
        const fullyEarMatch = dateStr.match(/\b(20\d{2})\b/);
        if (fullyEarMatch) {
           y = Number(fullyEarMatch[1]);
        }
      } else {
        return false;
      }
    }
    
    const dateObj = new Date(y, m - 1, d);
    const month = dateObj.getMonth(); // 0-indexed
    const dayOfMonth = dateObj.getDate();
    
    let dayOfWeek = dateObj.getDay(); // 0 = Sunday, 1 = Monday, ..., 4 = Thursday, 5 = Friday
    
    // Attempt to parse day of week from string if year was missing to avoid year-mismatch bugs for dynamic holidays
    const dayMatch = dateStr.match(/(sun|mon|tue|wed|thu|fri|sat)/i);
    if (dayMatch) {
      const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
      dayOfWeek = days.indexOf(dayMatch[1].toLowerCase());
    }
    
    // New Year's Day (Jan 1)
    if (month === 0 && dayOfMonth === 1) return true;

    
    // Independence Day (Jul 4)
    if (month === 6 && dayOfMonth === 4) return true;
    
    // Christmas Eve (Dec 24)
    if (month === 11 && dayOfMonth === 24) return true;
    
    // Christmas Day (Dec 25)
    if (month === 11 && dayOfMonth === 25) return true;
    
    // New Year's Eve (Effective 2026) -> (Dec 31)
    if (month === 11 && dayOfMonth === 31 && y >= 2026) return true;
    
    // Memorial Day: Last Monday of May (May has 31 days)
    // Day of week 1 (Monday), day of month >= 25
    if (month === 4 && dayOfWeek === 1 && dayOfMonth >= 25) return true;
    
    // Labor Day: First Monday of September
    // Day of week 1 (Monday), day of month <= 7
    if (month === 8 && dayOfWeek === 1 && dayOfMonth <= 7) return true;
    
    // Thanksgiving Day: Fourth Thursday of November
    // Day of week 4 (Thursday), day of month between 22 and 28
    if (month === 10 && dayOfWeek === 4 && dayOfMonth >= 22 && dayOfMonth <= 28) return true;
    
    // Friday after Thanksgiving (Black Friday)
    // Day of week 5 (Friday), day of month between 23 and 29
    if (month === 10 && dayOfWeek === 5 && dayOfMonth >= 23 && dayOfMonth <= 29) return true;
    
    return false;
  })();
  isCrewHolidayCache.set(dateStr, result);
  return result;
}

export function isValidEmployeeName(name: string): boolean {
    if (!name || typeof name !== 'string') return false;
    const clean = name.toLowerCase().replace(/[\s,&\-\/\.\(\)#\d]+/g, ' ').trim();
    const words = clean.split(' ').filter(w => w.length > 0);
    if (words.length === 0) return false;
    
    // Keywords representing roles, headers, or metadata rather than actual names
    const nonNameKeywords = new Set([
        'scheduler', 'schedulers', 'senior', 'seniors', 'floor', 'sr', 's', 'r',
        'employee', 'name', 'staff', 'member', 'associate', 'report', 'parameters', 
        'work', 'groups', 'group', 'coverage', 'total', 'totals', 'legend', 'date', 'dates',
        'scheduled', 'unassigned', 'vacant', 'open', 'needed', 'shifts', 'shift', 'required',
        'demand', 'demands', 'role', 'roles', 'position', 'positions', 'minimum', 'standard',
        'daily', 'weekly', 'totals:', 'total:', 'count', 'counts', 'placeholder', 'holiday'
    ]);
    
    if (clean.length <= 1 || clean.length > 40) return false;
    
    // If ANY word is a non-name keyword, this is not a real employee name
    return !words.some(w => nonNameKeywords.has(w));
}

export function buildRoster(inputGrids: string[][][] | string[][]): { dates: string[], employees: Employee[] } {
  const isMultiGrid = inputGrids.length > 0 && Array.isArray(inputGrids[0]) && Array.isArray((inputGrids[0] as any)[0]);
  const grids = isMultiGrid ? inputGrids as string[][][] : [inputGrids as string[][]];

  const allDates: string[] = [];
  const employeesMap = new Map<string, Employee>();

  for (const rows of grids) {
    if (rows.length < 2) continue;

    let employeeColIndex = 0;
    let currentDates: string[] = [];
    let currentDateIndices: number[] = [];
    const dateCounts: Record<string, number> = {};

    let inDataSection = false;
    let lastName = '';
    const gridAccumulator = new Map<string, Map<string, string[]>>();

    // Scan through all rows, because one sheet might contain multiple stacked tables
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        
        // If row is empty, skip. Don't end data section as some spreadsheets have blank rows between employees.
        if (!row || row.length === 0 || !row.some(cell => cell && String(cell).trim() !== '')) {
             lastName = '';
             continue;
        }

        // Does this row look like a header?
        const headerWords = ['employee', 'name', 'staff', 'member', 'associate'];
        const empCol = row.findIndex(c => {
           if (!c || typeof c !== 'string') return false;
           const low = c.toLowerCase();
           return headerWords.some(w => low.includes(w)) && !low.includes('total') && !low.includes('coverage');
        });
        
        // Count dates
        const dateLikeCount = row.filter(c => {
           if (!c || typeof c !== 'string') return false;
           const low = c.toLowerCase();
           return /\d{1,2}/.test(low) && (/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/.test(low) || /[\/\-]/.test(low) || /(mon|tue|wed|thu|fri|sat|sun)/.test(low));
        }).length;
        
        // If we explicitly found a name header word, OR it has dates
        if (empCol !== -1 || (!inDataSection && dateLikeCount >= 2)) {
            inDataSection = true;
            employeeColIndex = empCol !== -1 ? empCol : 0;
            currentDates = [];
            currentDateIndices = [];
            lastName = '';
            
            for (let j = employeeColIndex + 1; j < row.length; j++) {
                let d = row[j]?.replace(/\\n/g, ' ')?.replace(/\n/g, ' ')?.trim();
                if (!d || d.toLowerCase().includes('total') || d.toLowerCase().includes('coverage')) continue;
                
                // Normalize date format if it contains day names to make them look uniform
                if (dateCounts[d]) {
                    dateCounts[d]++;
                    d = `${d} W${dateCounts[d]}`;
                } else {
                    dateCounts[d] = 1;
                }

                currentDates.push(d);
                if (!allDates.includes(d)) {
                    allDates.push(d);
                }
                currentDateIndices.push(j);
            }
            continue;
        }
        
        if (!inDataSection || currentDates.length === 0) continue;

        // Skip rows that don't have enough columns, unless they at least have the employee name and data matches
        if (row.length <= employeeColIndex && row.length < 2) continue;

        let rawName = row[employeeColIndex] || '';
        if (rawName && typeof rawName === 'string' && rawName.trim() !== '') {
            if (/\bfrom\b/i.test(rawName)) {
                continue;
            }
            rawName = rawName.replace(/#[^\s]+/g, '').replace(/\([^)]+\)/g, '').trim().replace(/\s{2,}/g, ' ');
            
            if (isValidEmployeeName(rawName)) {
                lastName = rawName;
            } else {
                if (lastName) {
                    rawName = lastName;
                } else {
                    continue;
                }
            }
        } else if (lastName) {
            rawName = lastName;
        } else {
            continue;
        }

        if (rawName.toLowerCase().includes('total') || rawName.toLowerCase().includes('coverage')) continue;

        const name = rawName;
        let employee = employeesMap.get(name);
        if (!employee) {
            employee = { name, schedule: {} };
            employeesMap.set(name, employee);
        }

        // Initialize empty shift arrays for all current dates to ensure they exist on their schedule
        currentDates.forEach(date => {
            if (!employee!.schedule[date]) {
                employee!.schedule[date] = {
                   date,
                   isHoliday: isCrewHoliday(date),
                   shifts: []
                };
            }
        });

        currentDates.forEach((date, idx) => {
            const sourceCol = currentDateIndices[idx];
            const cellText = (row[sourceCol] || '').trim();
            if (cellText) {
                let empMap = gridAccumulator.get(name);
                if (!empMap) {
                    empMap = new Map();
                    gridAccumulator.set(name, empMap);
                }
                let dateLines = empMap.get(date);
                if (!dateLines) {
                    dateLines = [];
                    empMap.set(date, dateLines);
                }
                dateLines.push(cellText);
            }
        });
    }

    // After processing all rows in this grid, parse the accumulated shift cell lines
    gridAccumulator.forEach((dateMap, empName) => {
        const employee = employeesMap.get(empName);
        if (!employee) return;

        dateMap.forEach((lines, date) => {
            if (lines.length > 0) {
                // Combine vertical rows of cell text with newlines
                const combinedCellText = lines.join('\n');
                const parsedShifts = parseShiftCell(combinedCellText);
                
                // Reset shifts for this date in this grid because we are parsing the full combined cell
                employee.schedule[date].shifts = [];

                for (const newS of parsedShifts) {
                    const existingShifts = employee.schedule[date].shifts;
                    const parseHoursNum = (timeStr: string) => {
                        const [h, m] = timeStr.split(':').map(Number);
                        return h + (m || 0) / 60;
                    };
                    const isDup = existingShifts.some(es => 
                        parseHoursNum(es.startTime) === parseHoursNum(newS.startTime) && 
                        parseHoursNum(es.endTime) === parseHoursNum(newS.endTime)
                    );
                    if (!isDup) {
                        existingShifts.push(newS);
                    }
                }
            }
        });
    });
  }

  // Sort dates chronologically (respecting year boundaries)
  const defaultYear = new Date().getFullYear();
  const dateTimestamps = new Map<string, number>();
  for (const d of allDates) {
    const resolved = resolveDateInRoster(d, allDates, defaultYear);
    if (resolved) {
      dateTimestamps.set(
        d,
        new Date(resolved.year, resolved.month - 1, resolved.date).getTime(),
      );
    } else {
      const cleanDateStr = d.replace(/(st|nd|rd|th)\b/gi, '');
      const ts = Date.parse(cleanDateStr);
      dateTimestamps.set(d, !isNaN(ts) ? ts : 0);
    }
  }

  allDates.sort((a, b) => {
    const aTime = dateTimestamps.get(a) || 0;
    const bTime = dateTimestamps.get(b) || 0;
    if (aTime === 0 || bTime === 0) return a.localeCompare(b);
    return aTime - bTime;
  });

  return { dates: allDates, employees: Array.from(employeesMap.values()) };
}

export const MOCK_ROSTER_TSV = `Employee	Mon Jul 1st	Tue Jul 2nd	Wed Jul 3rd	Thu Jul 4th	Fri Jul 5th	Sat Jul 6th	Sun Jul 7th
Avalos, Robert	"Schedulers, Floor\n6:00 - 14:00"	"SR Schedulers\n6:00 - 14:00"	"Schedulers, Floor\n6:00 - 14:00"	"SR\n6:00 - 14:00"	"Schedulers, Floor\n6:00 - 14:00"		
Smith, John			"Schedulers, Project\n14:00 - 22:00"	"Schedulers, Project\n14:00 - 22:00"	"Schedulers, Project\n14:00 - 22:00"	"Schedulers, Project\n14:00 - 22:00"	"Schedulers, Project\n14:00 - 22:00"
Cooley, T.	"Schedulers, Floor\n22:00 - 6:00"	"Schedulers, Floor\n22:00 - 6:00"			"Schedulers, Floor\n22:00 - 6:00"	"Schedulers, Floor\n22:00 - 6:00"	"Schedulers, Floor\n22:00 - 6:00\n(From Diaz)"
Diaz, M.	"Schedulers, Trainer\n10:00 - 18:00"	"Schedulers, Trainer\n10:00 - 18:00"	"Schedulers, Trainer\n10:00 - 18:00"	"Schedulers, Trainer\n10:00 - 18:00"			
`;
