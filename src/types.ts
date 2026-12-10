export type ShiftClass = 'AM' | 'PM' | 'MID' | 'OFF';

export interface Shift {
  id: string;
  role: string;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  shiftClass: ShiftClass;
  tradeHistory?: string;
  rawText: string;
  isOvertime?: boolean;
}

export interface DaySchedule {
  date: string;
  isHoliday: boolean;
  shifts: Shift[];
}

export interface Employee {
  name: string;
  schedule: Record<string, DaySchedule>;
}

export interface TradeMatch {
  partnerName: string;
  date: string;
  type: 'Direct Swap' | 'Cross-Day Swap';
  myShiftInfo: string;
  theirShiftInfo: string;
  returnDate?: string;
  partnerPrevDayInfo: string;
  partnerDropDayInfo: string;
  partnerNextDayInfo: string;
  myPrevDayInfo: string;
  myDropDayInfo: string;
  myNextDayInfo: string;
  isShortback: boolean;
  partnerPrevRestHours?: number;
  partnerNextRestHours?: number;
  myPrevRestHours?: number;
  myNextRestHours?: number;
  droppedHoliday: boolean;
  pickedUpHoliday: boolean;
  myShift?: Shift;
  theirShift?: Shift;
}
