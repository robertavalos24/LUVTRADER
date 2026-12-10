import React, {
  useState,
  useMemo,
  useEffect,
  useRef,
  useCallback,
} from "react";
import { toBlob } from "html-to-image";
import {
  Settings,
  CalendarSync,
  FileSpreadsheet,
  Users,
  Filter,
  ArrowRightLeft,
  ArrowRight,
  ArrowLeft,
  Trash2,
  Upload,
  AlertCircle,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Shield,
  BadgeDollarSign,
  CheckCircle,
  Undo2,
  Copy,
  Download,
  Clock,
  CalendarRange,
  X,
  BookOpen,
  Cloud,
  CloudUpload,
  LogIn,
  FolderOpen,
  Loader2,
} from "lucide-react";
import {
  buildRoster,
  parseCSV,
  parseExcelFile,
  parseDateString,
  resolveDateInRoster,
} from "./utils/parser";
import { findTrades, isFuture, isSameCalendarYear, isShortback, getShiftClassFromTimeText, isSeniorShift, isOvertimeShift, hasSeniorShifts } from "./utils/tradeLogic";
import { Employee, ShiftClass, TradeMatch, Shift } from "./types";
import DirectionsModal from "./components/DirectionsModal";
import AccountModal from "./components/AccountModal";
import DisclaimerModal, { DISCLAIMER_VERSION } from "./components/DisclaimerModal";
import WeekPlannerModal from "./components/WeekPlannerModal";
import Hero3D from "./components/Hero3D";
import TiltCard from "./components/TiltCard";
import type { ProposedWeekPlan } from "./utils/weekPlanner";
import appEmblemIcon from "./assets/images/app_emblem_icon_1796807078603.jpg";
import shiftTradingBanner from "./assets/images/shift_trading_banner_1796807063496.jpg";
import {
  auth,
  onAuthStateChanged,
  signInWithGoogle,
  signOutUser,
  type User,
} from "./firebase";
import {
  ensureUserProfile,
  saveDisclaimerAcknowledgement,
  saveUserPreferences,
  listSavedSessions,
  saveWorkspaceSession,
  loadWorkspaceSession,
  deleteWorkspaceSession,
  sanitizeSessionId,
  type SavedSessionSummary,
  type UserPreferences,
} from "./utils/cloudSync";

function classNames(...classes: (string | undefined | null | false)[]) {
  return classes.filter(Boolean).join(" ");
}

function isAmFollowingMidText(firstShiftText: string, secondShiftText: string): boolean {
  if (!firstShiftText || !secondShiftText) return false;
  if (typeof firstShiftText !== "string" || typeof secondShiftText !== "string") return false;
  const c1 = getShiftClassFromTimeText(firstShiftText);
  const c2 = getShiftClassFromTimeText(secondShiftText);
  return c1 === 'MID' && c2 === 'AM';
}

function fallbackCopyText(text: string): boolean {
  try {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    // Set styles to make it completely invisible
    textArea.style.position = "fixed";
    textArea.style.top = "0";
    textArea.style.left = "0";
    textArea.style.width = "2em";
    textArea.style.height = "2em";
    textArea.style.padding = "0";
    textArea.style.border = "none";
    textArea.style.outline = "none";
    textArea.style.boxShadow = "none";
    textArea.style.background = "transparent";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    const successful = document.execCommand("copy");
    document.body.removeChild(textArea);
    return successful;
  } catch (err) {
    console.error("Fallback text copy failed: ", err);
    return false;
  }
}

function isAmFollowingMid(
  emp: Employee | undefined,
  dateStr: string | null,
  dates: string[] | undefined,
): boolean {
  if (!emp || !dateStr || !emp.schedule || !Array.isArray(dates)) return false;
  const dateIdx = dates.indexOf(dateStr);
  if (dateIdx <= 0) return false;

  const prevDate = dates[dateIdx - 1];
  const currentDay = emp.schedule[dateStr];
  const prevDay = emp.schedule[prevDate];

  if (!currentDay || !prevDay || !currentDay.shifts || !prevDay.shifts) return false;

  const hasAmShift = currentDay.shifts.some((s) => s && s.shiftClass === "AM");
  const hasMiddleShift = prevDay.shifts.some((s) => s && s.shiftClass === "MID");

  return hasAmShift && hasMiddleShift;
}

const getActiveShiftInfo = (
  emp: Employee,
  dates: string[],
): { date: string; shift: Shift } | null => {
  const now = new Date();
  let activeOrNext: { date: string; shift: Shift } | null = null;
  let minDiff = Infinity;

  for (const d of dates) {
    const day = emp.schedule[d];
    if (!day || day.shifts.length === 0) continue;

    const parsed = resolveDateInRoster(d, dates, now.getFullYear());
    if (!parsed) continue;

    let m = parsed.month;
    let dayNum = parsed.date;
    let y = parsed.year;

    for (const s of day.shifts) {
      const [sH, sM] = s.startTime.split(":").map(Number);
      const [eH, eM] = s.endTime.split(":").map(Number);

      const startT = new Date(y, m - 1, dayNum, sH, sM).getTime();
      const endT = new Date(y, m - 1, dayNum, eH, eM).getTime();

      let actualEndT = endT;
      if (eH < sH) {
        actualEndT = actualEndT + 24 * 3600 * 1000;
      }

      if (now.getTime() >= startT && now.getTime() <= actualEndT) {
        return { date: d, shift: s };
      }

      if (startT > now.getTime()) {
        const diff = startT - now.getTime();
        if (diff < minDiff) {
          minDiff = diff;
          activeOrNext = { date: d, shift: s };
        }
      }
    }
  }

  if (!activeOrNext) {
    let maxPast = -Infinity;
    for (const d of dates) {
      const day = emp.schedule[d];
      if (!day || day.shifts.length === 0) continue;

      const parsed = resolveDateInRoster(d, dates, now.getFullYear());
      if (!parsed) continue;
      let m = parsed.month;
      let dayNum = parsed.date;
      let y = parsed.year;

      for (const s of day.shifts) {
        const [eH, eM] = s.endTime.split(":").map(Number);
        let actualEndT = new Date(y, m - 1, dayNum, eH, eM).getTime();
        const [sH] = s.startTime.split(":").map(Number);
        if (eH < sH) actualEndT += 24 * 3600 * 1000;

        if (actualEndT < now.getTime() && actualEndT > maxPast) {
          maxPast = actualEndT;
          activeOrNext = { date: d, shift: s };
        }
      }
    }
  }

  return activeOrNext;
};

const isSameShiftCrew = (
  emp: Employee,
  myActiveShift: { date: string; shift: Shift },
) => {
  const day = emp.schedule[myActiveShift.date];
  if (!day) return false;
  return day.shifts.some(
    (s) =>
      s.startTime === myActiveShift.shift.startTime &&
      s.endTime === myActiveShift.shift.endTime,
  );
};

// Always clear any previously stored schedule/session keys on page load or browser refresh
if (typeof window !== "undefined") {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith("shift_trader_")) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {}
}

const DISCLAIMER_LOCAL_KEY = "luvtrader_disclaimer_ack_v1";

function readLocalDisclaimerAck(): {
  acknowledged: boolean;
  acknowledgedAtMs: number | null;
} {
  if (typeof window === "undefined") {
    return { acknowledged: false, acknowledgedAtMs: null };
  }
  try {
    const raw = window.localStorage.getItem(DISCLAIMER_LOCAL_KEY);
    if (!raw) return { acknowledged: false, acknowledgedAtMs: null };
    const parsed = JSON.parse(raw);
    if (parsed && parsed.version === DISCLAIMER_VERSION && parsed.acknowledged === true) {
      return {
        acknowledged: true,
        acknowledgedAtMs:
          typeof parsed.acknowledgedAtMs === "number"
            ? parsed.acknowledgedAtMs
            : null,
      };
    }
  } catch {}
  return { acknowledged: false, acknowledgedAtMs: null };
}

function writeLocalDisclaimerAck(acknowledgedAtMs: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      DISCLAIMER_LOCAL_KEY,
      JSON.stringify({
        acknowledged: true,
        version: DISCLAIMER_VERSION,
        acknowledgedAtMs,
      }),
    );
  } catch {}
}

function clearLocalDisclaimerAck(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DISCLAIMER_LOCAL_KEY);
  } catch {}
}

export default function App() {
  const [rawGrids, setRawGrids] = useState<string[][][]>([]);
  const [shiftOverrides, setShiftOverrides] = useState<
    Record<string, Record<string, Shift[]>>
  >({});
  const [overtimeOverrides, setOvertimeOverrides] = useState<
    Record<string, boolean>
  >({});
  const [showImport, setShowImport] = useState(false);
  const [showDirections, setShowDirections] = useState(false);
  const [showWeekPlanner, setShowWeekPlanner] = useState(false);
  const [directionsSection, setDirectionsSection] = useState<
    "quickstart" | "calendar" | "protections" | "optimize"
  >("quickstart");
  const [showQuickGuide, setShowQuickGuide] = useState<boolean>(true);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [showAccountModal, setShowAccountModal] = useState<boolean>(false);
  const [savedSessions, setSavedSessions] = useState<SavedSessionSummary[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState<boolean>(false);
  const [isSavingCloud, setIsSavingCloud] = useState<boolean>(false);
  const [currentCloudSessionId, setCurrentCloudSessionId] = useState<string | null>(null);
  const [currentCloudSessionLabel, setCurrentCloudSessionLabel] = useState<string>("");
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudSuccess, setCloudSuccess] = useState<string | null>(null);
  const [cloudHydratedUid, setCloudHydratedUid] = useState<string | null>(null);
  const [disclaimerAck, setDisclaimerAck] = useState<{
    acknowledged: boolean;
    acknowledgedAtMs: number | null;
  }>(() => readLocalDisclaimerAck());
  const [showDisclaimerManual, setShowDisclaimerManual] = useState<boolean>(false);
  const [isSavingDisclaimer, setIsSavingDisclaimer] = useState<boolean>(false);
  const prefsLoadedForUidRef = useRef<string | null>(null);
  const lastSavedPrefsSnapshotRef = useRef<string>("");
  const workspaceLoadedForUidRef = useRef<string | null>(null);
  const lastSavedWorkspaceSnapshotRef = useRef<string>("");
  const wasSignedInRef = useRef<boolean>(false);
  const [appendMode, setAppendMode] = useState(false);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [processedTradeIds, setProcessedTradeIds] = useState<Set<string>>(
    new Set(),
  );
  const [updatedCalendarTradeIds, setUpdatedCalendarTradeIds] = useState<
    Set<string>
  >(new Set());
  const [actionHistory, setActionHistory] = useState<
    { tradeId: string; trade: TradeMatch; type: "processed" | "updated" }[]
  >([]);
  const [currentUploadFile, setCurrentUploadFile] = useState<string | null>(
    null,
  );
  const [activeTradeForCopy, setActiveTradeForCopy] =
    useState<TradeMatch | null>(null);
  const [activePartnerForCopy, setActivePartnerForCopy] = useState<{
    name: string;
    trades: TradeMatch[];
  } | null>(null);
  const [doubleShiftPopupDate, setDoubleShiftPopupDate] = useState<string | null>(null);
  const [selectedCrewModalDate, setSelectedCrewModalDate] = useState<string | null>(null);
  const [isUnableListExpanded, setIsUnableListExpanded] = useState<boolean>(false);
  const copyCardRef = useRef<HTMLDivElement>(null);
  const copyOptionsCardRef = useRef<HTMLDivElement>(null);

  const handleOpenImport = () => {
    setUploadError(null);
    setUploadProgress(null);
    setIsProcessingImage(false);
    setShowImport(true);
  };

  const openDirections = (
    section: "quickstart" | "calendar" | "protections" | "optimize" = "quickstart",
  ) => {
    setDirectionsSection(section);
    setShowDirections(true);
  };

  const handleDismissQuickGuide = () => {
    setShowQuickGuide(false);
  };

  const getOvertimeKey = (empName: string, dateStr: string, shift: Shift) =>
    `${empName}::${dateStr}::${shift.startTime}-${shift.endTime}`;

  const toggleShiftOvertime = (
    empName: string,
    dateStr: string,
    shift: Shift,
  ) => {
    const key = getOvertimeKey(empName, dateStr, shift);
    const currentlyOT = isOvertimeShift(shift);
    setOvertimeOverrides((prev) => ({
      ...prev,
      [key]: !currentlyOT,
    }));
  };

  const [activeUserName, setActiveUserName] = useState<string>("");

  const [desiredDaysOffMap, setDesiredDaysOffMap] = useState<
    Record<string, string[]>
  >({});
  const [desiredWorkDaysMap, setDesiredWorkDaysMap] = useState<
    Record<string, string[]>
  >({});
  const [protectedDaysMap, setProtectedDaysMap] = useState<
    Record<string, string[]>
  >({});

  const desiredDaysOff = desiredDaysOffMap[activeUserName] || [];
  const desiredWorkDays = desiredWorkDaysMap[activeUserName] || [];
  const protectedDays = protectedDaysMap[activeUserName] || [];

  const setDesiredDaysOff = (
    updater: string[] | ((prev: string[]) => string[]),
  ) => {
    setDesiredDaysOffMap((prev) => {
      const current = prev[activeUserName] || [];
      const next = typeof updater === "function" ? updater(current) : updater;
      return { ...prev, [activeUserName]: next };
    });
  };

  const setDesiredWorkDays = (
    updater: string[] | ((prev: string[]) => string[]),
  ) => {
    setDesiredWorkDaysMap((prev) => {
      const current = prev[activeUserName] || [];
      const next = typeof updater === "function" ? updater(current) : updater;
      return { ...prev, [activeUserName]: next };
    });
  };

  const setProtectedDays = (
    updater: string[] | ((prev: string[]) => string[]),
  ) => {
    setProtectedDaysMap((prev) => {
      const current = prev[activeUserName] || [];
      const next = typeof updater === "function" ? updater(current) : updater;
      return { ...prev, [activeUserName]: next };
    });
  };

  const [doubleShiftGiveAwayMap, setDoubleShiftGiveAwayMap] = useState<
    Record<string, Record<string, string>>
  >({});

  const doubleShiftGiveAway = doubleShiftGiveAwayMap[activeUserName] || {};

  const setDoubleShiftGiveAway = (
    updater: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>),
  ) => {
    setDoubleShiftGiveAwayMap((prev) => {
      const current = prev[activeUserName] || {};
      const next = typeof updater === "function" ? updater(current) : updater;
      return { ...prev, [activeUserName]: next };
    });
  };

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    {},
  );
  const [expandedEmployeeDates, setExpandedEmployeeDates] = useState<
    Record<string, Record<string, boolean>>
  >({});
  const [viewGrouping, setViewGrouping] = useState<"employee" | "date">("employee");
  const [onShiftOnly, setOnShiftOnly] = useState<boolean>(false);
  const [recommendEmployeeFilter, setRecommendEmployeeFilter] = useState<string | null>(null);
  const [selectedDayToTrade, setSelectedDayToTrade] = useState<string | null>(null);

  useEffect(() => {
    setRecommendEmployeeFilter(null);
  }, [activeUserName]);

  // Keep selectedDayToTrade in sync with desiredDaysOff
  useEffect(() => {
    if (desiredDaysOff.length > 0) {
      if (!selectedDayToTrade || !desiredDaysOff.includes(selectedDayToTrade)) {
        // Set to the last-added day off
        setSelectedDayToTrade(desiredDaysOff[desiredDaysOff.length - 1]);
      }
    } else {
      setSelectedDayToTrade(null);
    }
  }, [desiredDaysOff]);
  const [expandedDateGroups, setExpandedDateGroups] = useState<
    Record<string, boolean>
  >({});
  const [expandedDateEmployees, setExpandedDateEmployees] = useState<
    Record<string, Record<string, boolean>>
  >({});

  const toggleDateEmployee = useCallback(
    (dateStr: string, partnerName: string) => {
      setExpandedDateEmployees((prev) => ({
        ...prev,
        [dateStr]: {
          ...(prev[dateStr] || {}),
          [partnerName]: !prev[dateStr]?.[partnerName],
        },
      }));
    },
    [],
  );

  const toggleEmployeeDate = useCallback(
    (partnerName: string, dateStr: string) => {
      setExpandedEmployeeDates((prev) => ({
        ...prev,
        [partnerName]: {
          ...(prev[partnerName] || {}),
          [dateStr]: !prev[partnerName]?.[dateStr],
        },
      }));
    },
    [],
  );
  const [clickAction, setClickAction] = useState<"off" | "work" | "protect" | "overtime">("off");
  const [currentMonth, setCurrentMonth] = useState<Date>(() => new Date());

  const [allowDoubles, setAllowDoubles] = useState(true);
  const [allowShortbacks, setAllowShortbacks] = useState(false);
  const [allowSplitDaysOff, setAllowSplitDaysOff] = useState(true);
  const [protectTwoDaysOff, setProtectTwoDaysOff] = useState(false);
  const [protectSingleDaysOff, setProtectSingleDaysOff] = useState(false);
  const [protectTradedDaysOff, setProtectTradedDaysOff] = useState(true);
  const [coworkerAllowSplitDaysOff, setCoworkerAllowSplitDaysOff] = useState(true);
  const [coworkerProtectTwoDaysOff, setCoworkerProtectTwoDaysOff] = useState(false);
  const [coworkerProtectSingleDaysOff, setCoworkerProtectSingleDaysOff] = useState(false);
  const [coworkerAllowShortbacks, setCoworkerAllowShortbacks] = useState(true);
  const [outcomeFilter, setOutcomeFilter] = useState<
    "All" | "Direct Swap" | "Cross-Day Swap"
  >("All");
  const [filters, setFilters] = useState<{
    AM: boolean;
    PM: boolean;
    MID: boolean;
  }>({ AM: true, PM: true, MID: true });

  const [isHolidayMode, setIsHolidayMode] = useState<boolean>(false);

  const [calendarColoring, setCalendarColoring] = useState<"default" | "shiftType">("default");

  const [showOptimizeResults, setShowOptimizeResults] = useState(false);
  const [isOptimizeFiltered, setIsOptimizeFiltered] = useState(false);
  const [optimizedPartners, setOptimizedPartners] = useState<any[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const currentPreferences: UserPreferences = useMemo(
    () => ({
      allowDoubles,
      allowShortbacks,
      allowSplitDaysOff,
      protectTwoDaysOff,
      protectSingleDaysOff,
      protectTradedDaysOff,
      coworkerAllowSplitDaysOff,
      coworkerProtectTwoDaysOff,
      coworkerProtectSingleDaysOff,
      coworkerAllowShortbacks,
      outcomeFilter,
      filterAM: filters.AM,
      filterPM: filters.PM,
      filterMID: filters.MID,
      isHolidayMode,
      calendarColoring,
      viewGrouping,
      onShiftOnly,
    }),
    [
      allowDoubles,
      allowShortbacks,
      allowSplitDaysOff,
      protectTwoDaysOff,
      protectSingleDaysOff,
      protectTradedDaysOff,
      coworkerAllowSplitDaysOff,
      coworkerProtectTwoDaysOff,
      coworkerProtectSingleDaysOff,
      coworkerAllowShortbacks,
      outcomeFilter,
      filters.AM,
      filters.PM,
      filters.MID,
      isHolidayMode,
      calendarColoring,
      viewGrouping,
      onShiftOnly,
    ],
  );

  const serializeWorkspaceSnapshot = useCallback(
    (data: {
      rawGrids: string[][][];
      shiftOverrides: Record<string, Record<string, Shift[]>>;
      overtimeOverrides: Record<string, boolean>;
      desiredDaysOffMap: Record<string, string[]>;
      desiredWorkDaysMap: Record<string, string[]>;
      protectedDaysMap: Record<string, string[]>;
      doubleShiftGiveAwayMap: Record<string, Record<string, string>>;
      activeUserName: string;
    }) => JSON.stringify(data),
    [],
  );

  const resetAllAppData = useCallback(() => {
    prefsLoadedForUidRef.current = null;
    lastSavedPrefsSnapshotRef.current = "";
    workspaceLoadedForUidRef.current = null;
    lastSavedWorkspaceSnapshotRef.current = "";
    setCloudHydratedUid(null);

    setRawGrids([]);
    setShiftOverrides({});
    setOvertimeOverrides({});
    setDesiredDaysOffMap({});
    setDesiredWorkDaysMap({});
    setProtectedDaysMap({});
    setDoubleShiftGiveAwayMap({});
    setActiveUserName("");
    setProcessedTradeIds(new Set());
    setUpdatedCalendarTradeIds(new Set());
    setActionHistory([]);
    setIsOptimizeFiltered(false);
    setOptimizedPartners([]);
    setShowOptimizeResults(false);
    setRecommendEmployeeFilter(null);
    setSelectedDayToTrade(null);
    setDoubleShiftPopupDate(null);
    setSelectedCrewModalDate(null);
    setExpandedGroups({});
    setExpandedEmployeeDates({});
    setExpandedDateGroups({});
    setExpandedDateEmployees({});
    setIsUnableListExpanded(false);
    setActiveTradeForCopy(null);
    setActivePartnerForCopy(null);
    setShowImport(false);
    setAppendMode(false);
    setShowAccountModal(false);
    setShowWeekPlanner(false);

    setCurrentCloudSessionId(null);
    setCurrentCloudSessionLabel("");
    setSavedSessions([]);
    setCloudError(null);
    setCloudSuccess(null);

    // Reset all preferences and view toggles to clean defaults
    setAllowDoubles(true);
    setAllowShortbacks(false);
    setAllowSplitDaysOff(true);
    setProtectTwoDaysOff(false);
    setProtectSingleDaysOff(false);
    setProtectTradedDaysOff(true);
    setCoworkerAllowSplitDaysOff(true);
    setCoworkerProtectTwoDaysOff(false);
    setCoworkerProtectSingleDaysOff(false);
    setCoworkerAllowShortbacks(true);
    setOutcomeFilter("All");
    setFilters({ AM: true, PM: true, MID: true });
    setIsHolidayMode(false);
    setCalendarColoring("default");
    setViewGrouping("employee");
    setOnShiftOnly(false);
    setClickAction("off");
    setShowDisclaimerManual(false);
    setDisclaimerAck({ acknowledged: false, acknowledgedAtMs: null });
    clearLocalDisclaimerAck();

    if (typeof window !== "undefined") {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith("shift_trader_")) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => window.localStorage.removeItem(k));
      } catch {}
    }
  }, []);

  // Subscribe to Firebase Auth state, auto-load user preferences & latest saved schedule on login,
  // and wipe all local state on logout
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthReady(true);
      setCloudError(null);

      if (!user) {
        if (wasSignedInRef.current) {
          wasSignedInRef.current = false;
          resetAllAppData();
        } else {
          prefsLoadedForUidRef.current = null;
          lastSavedPrefsSnapshotRef.current = "";
          workspaceLoadedForUidRef.current = null;
          lastSavedWorkspaceSnapshotRef.current = "";
          setCloudHydratedUid(null);
          setSavedSessions([]);
          setCurrentCloudSessionId(null);
          setCurrentCloudSessionLabel("");
        }
        return;
      }

      wasSignedInRef.current = true;
      setIsLoadingSessions(true);
      try {
        const localAck = readLocalDisclaimerAck();
        const profile = await ensureUserProfile(
          user,
          activeUserName,
          currentPreferences,
          {
            acknowledged: localAck.acknowledged,
            version: DISCLAIMER_VERSION,
          },
        );
        if (auth.currentUser?.uid !== user.uid) return;

        // Sync disclaimer acknowledgement between Firestore account and local cache
        if (
          profile.disclaimerAcknowledged &&
          profile.disclaimerVersion === DISCLAIMER_VERSION
        ) {
          const ackMs = profile.disclaimerAcknowledgedAtMs || Date.now();
          setDisclaimerAck({ acknowledged: true, acknowledgedAtMs: ackMs });
          writeLocalDisclaimerAck(ackMs);
        } else if (localAck.acknowledged) {
          try {
            await saveDisclaimerAcknowledgement(user.uid, DISCLAIMER_VERSION);
            if (auth.currentUser?.uid !== user.uid) return;
          } catch (ackErr) {
            console.error("Failed syncing disclaimer acknowledgement:", ackErr);
          }
        } else {
          setDisclaimerAck({ acknowledged: false, acknowledgedAtMs: null });
        }

        const p = profile.preferences;
        setAllowDoubles(p.allowDoubles);
        setAllowShortbacks(p.allowShortbacks);
        setAllowSplitDaysOff(p.allowSplitDaysOff);
        setProtectTwoDaysOff(p.protectTwoDaysOff);
        setProtectSingleDaysOff(p.protectSingleDaysOff);
        setProtectTradedDaysOff(p.protectTradedDaysOff);
        setCoworkerAllowSplitDaysOff(p.coworkerAllowSplitDaysOff);
        setCoworkerProtectTwoDaysOff(p.coworkerProtectTwoDaysOff);
        setCoworkerProtectSingleDaysOff(p.coworkerProtectSingleDaysOff);
        setCoworkerAllowShortbacks(p.coworkerAllowShortbacks);
        setOutcomeFilter(p.outcomeFilter);
        setFilters({ AM: p.filterAM, PM: p.filterPM, MID: p.filterMID });
        setIsHolidayMode(p.isHolidayMode);
        setCalendarColoring(p.calendarColoring);
        setViewGrouping(p.viewGrouping);
        setOnShiftOnly(p.onShiftOnly);
        if (profile.activeUserName) {
          setActiveUserName(profile.activeUserName);
        }

        lastSavedPrefsSnapshotRef.current = JSON.stringify({
          activeUserName: profile.activeUserName,
          preferences: p,
        });
        prefsLoadedForUidRef.current = user.uid;

        const sessions = await listSavedSessions(user.uid);
        if (auth.currentUser?.uid !== user.uid) return;
        setSavedSessions(sessions);

        // Automatically reload the user's most recently saved schedule on login
        if (sessions.length > 0) {
          const latestSession = sessions[0];
          const loaded = await loadWorkspaceSession(user.uid, latestSession.id);
          if (auth.currentUser?.uid !== user.uid) return;
          if (loaded) {
            const resolvedActiveUser =
              loaded.activeUserName || profile.activeUserName || "";
            setRawGrids(loaded.rawGrids);
            setShiftOverrides(loaded.shiftOverrides);
            setOvertimeOverrides(loaded.overtimeOverrides);
            setDesiredDaysOffMap(loaded.desiredDaysOffMap);
            setDesiredWorkDaysMap(loaded.desiredWorkDaysMap);
            setProtectedDaysMap(loaded.protectedDaysMap);
            setDoubleShiftGiveAwayMap(loaded.doubleShiftGiveAwayMap);
            if (resolvedActiveUser) {
              setActiveUserName(resolvedActiveUser);
            }
            setProcessedTradeIds(new Set());
            setUpdatedCalendarTradeIds(new Set());
            setActionHistory([]);
            setIsOptimizeFiltered(false);
            setOptimizedPartners([]);
            setRecommendEmployeeFilter(null);
            setSelectedDayToTrade(null);
            setCurrentCloudSessionId(latestSession.id);
            setCurrentCloudSessionLabel(loaded.label);

            lastSavedWorkspaceSnapshotRef.current = serializeWorkspaceSnapshot({
              rawGrids: loaded.rawGrids,
              shiftOverrides: loaded.shiftOverrides,
              overtimeOverrides: loaded.overtimeOverrides,
              desiredDaysOffMap: loaded.desiredDaysOffMap,
              desiredWorkDaysMap: loaded.desiredWorkDaysMap,
              protectedDaysMap: loaded.protectedDaysMap,
              doubleShiftGiveAwayMap: loaded.doubleShiftGiveAwayMap,
              activeUserName: resolvedActiveUser,
            });
          }
        }

        workspaceLoadedForUidRef.current = user.uid;
        setCloudHydratedUid(user.uid);
      } catch (err) {
        console.error("Failed loading account data:", err);
        setCloudError(
          "Could not load your saved account data. Please try signing in again.",
        );
      } finally {
        setIsLoadingSessions(false);
      }
    });

    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced auto-save for signed-in user preferences (skips no-op writes)
  useEffect(() => {
    if (!authReady || !authUser) return;
    if (
      cloudHydratedUid !== authUser.uid ||
      prefsLoadedForUidRef.current !== authUser.uid
    ) {
      return;
    }

    const snapshot = JSON.stringify({
      activeUserName,
      preferences: currentPreferences,
    });
    if (snapshot === lastSavedPrefsSnapshotRef.current) return;

    const timer = window.setTimeout(async () => {
      if (
        prefsLoadedForUidRef.current !== authUser.uid ||
        auth.currentUser?.uid !== authUser.uid
      ) {
        return;
      }
      try {
        await saveUserPreferences(
          authUser.uid,
          activeUserName,
          currentPreferences,
        );
        lastSavedPrefsSnapshotRef.current = snapshot;
      } catch (err) {
        console.error("Failed syncing preferences:", err);
      }
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [authReady, authUser, cloudHydratedUid, activeUserName, currentPreferences]);

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setCloudError(null);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      const code = err?.code || "";
      if (
        code !== "auth/popup-closed-by-user" &&
        code !== "auth/cancelled-popup-request"
      ) {
        setCloudError(
          "Sign-in could not be completed. Please allow popups for this site and try again.",
        );
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      wasSignedInRef.current = false;
      resetAllAppData();
      await signOutUser();
    } catch (err) {
      console.error("Sign out error:", err);
      setCloudError("Could not sign out cleanly. Please refresh the page.");
    }
  };

  const handleAcknowledgeDisclaimer = async () => {
    setIsSavingDisclaimer(true);
    const nowMs = Date.now();
    try {
      writeLocalDisclaimerAck(nowMs);
      if (authUser) {
        await saveDisclaimerAcknowledgement(authUser.uid, DISCLAIMER_VERSION);
      }
      setDisclaimerAck({ acknowledged: true, acknowledgedAtMs: nowMs });
      setShowDisclaimerManual(false);
    } catch (err) {
      console.error("Failed saving disclaimer acknowledgement:", err);
      // Still allow proceeding locally if cloud save transiently fails
      setDisclaimerAck({ acknowledged: true, acknowledgedAtMs: nowMs });
      setShowDisclaimerManual(false);
    } finally {
      setIsSavingDisclaimer(false);
    }
  };

  const handleSaveCloudSession = async (
    label: string,
    overwriteCurrent: boolean,
  ) => {
    if (!authUser) return;
    setIsSavingCloud(true);
    setCloudError(null);
    setCloudSuccess(null);

    try {
      const sessionId =
        overwriteCurrent && currentCloudSessionId
          ? currentCloudSessionId
          : sanitizeSessionId(`sched_${Date.now()}`);

      const summary = await saveWorkspaceSession(authUser.uid, sessionId, {
        label,
        activeUserName,
        employeeCount: employees.length,
        dateCount: dates.length,
        rawGrids,
        desiredDaysOffMap,
        desiredWorkDaysMap,
        protectedDaysMap,
        doubleShiftGiveAwayMap,
        overtimeOverrides,
        shiftOverrides,
      });

      lastSavedWorkspaceSnapshotRef.current = serializeWorkspaceSnapshot({
        rawGrids,
        shiftOverrides,
        overtimeOverrides,
        desiredDaysOffMap,
        desiredWorkDaysMap,
        protectedDaysMap,
        doubleShiftGiveAwayMap,
        activeUserName,
      });

      setCurrentCloudSessionId(summary.id);
      setCurrentCloudSessionLabel(summary.label);
      setSavedSessions((prev) => {
        const filtered = prev.filter((s) => s.id !== summary.id);
        return [summary, ...filtered];
      });
      setCloudSuccess(`Saved "${summary.label}" to your account.`);
    } catch (err) {
      console.error("Cloud save failed:", err);
      setCloudError(
        "Could not save your schedule to your account. Please try again.",
      );
    } finally {
      setIsSavingCloud(false);
    }
  };

  const handleLoadCloudSession = async (sessionId: string) => {
    if (!authUser) return;
    setCloudError(null);
    setCloudSuccess(null);

    try {
      const loaded = await loadWorkspaceSession(authUser.uid, sessionId);
      if (!loaded) {
        setCloudError("That saved schedule could not be found.");
        return;
      }

      const resolvedActiveUser = loaded.activeUserName || activeUserName || "";
      setRawGrids(loaded.rawGrids);
      setShiftOverrides(loaded.shiftOverrides);
      setOvertimeOverrides(loaded.overtimeOverrides);
      setDesiredDaysOffMap(loaded.desiredDaysOffMap);
      setDesiredWorkDaysMap(loaded.desiredWorkDaysMap);
      setProtectedDaysMap(loaded.protectedDaysMap);
      setDoubleShiftGiveAwayMap(loaded.doubleShiftGiveAwayMap);
      if (resolvedActiveUser) {
        setActiveUserName(resolvedActiveUser);
      }
      setProcessedTradeIds(new Set());
      setUpdatedCalendarTradeIds(new Set());
      setActionHistory([]);
      setIsOptimizeFiltered(false);
      setOptimizedPartners([]);
      setRecommendEmployeeFilter(null);
      setSelectedDayToTrade(null);
      setCurrentCloudSessionId(sessionId);
      setCurrentCloudSessionLabel(loaded.label);
      lastSavedWorkspaceSnapshotRef.current = serializeWorkspaceSnapshot({
        rawGrids: loaded.rawGrids,
        shiftOverrides: loaded.shiftOverrides,
        overtimeOverrides: loaded.overtimeOverrides,
        desiredDaysOffMap: loaded.desiredDaysOffMap,
        desiredWorkDaysMap: loaded.desiredWorkDaysMap,
        protectedDaysMap: loaded.protectedDaysMap,
        doubleShiftGiveAwayMap: loaded.doubleShiftGiveAwayMap,
        activeUserName: resolvedActiveUser,
      });
      setCloudSuccess(`Loaded "${loaded.label}".`);
      setShowAccountModal(false);
    } catch (err) {
      console.error("Cloud load failed:", err);
      setCloudError("Could not load that saved schedule. Please try again.");
    }
  };

  const handleDeleteCloudSession = async (sessionId: string) => {
    if (!authUser) return;
    setCloudError(null);
    setCloudSuccess(null);
    try {
      await deleteWorkspaceSession(authUser.uid, sessionId);
      setSavedSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (currentCloudSessionId === sessionId) {
        setCurrentCloudSessionId(null);
        setCurrentCloudSessionLabel("");
        lastSavedWorkspaceSnapshotRef.current = serializeWorkspaceSnapshot({
          rawGrids,
          shiftOverrides,
          overtimeOverrides,
          desiredDaysOffMap,
          desiredWorkDaysMap,
          protectedDaysMap,
          doubleShiftGiveAwayMap,
          activeUserName,
        });
      }
      setCloudSuccess("Deleted saved schedule from your account.");
    } catch (err) {
      console.error("Cloud delete failed:", err);
      setCloudError("Could not delete that saved schedule. Please try again.");
    }
  };

  // Derived state
  const { dates, employees } = useMemo(() => {
    const { dates, employees: baseEmployees } = buildRoster(rawGrids);
    const updatedEmployees = baseEmployees.map((emp) => {
      const overrides = shiftOverrides[emp.name];
      const newSchedule: typeof emp.schedule = {};
      const allEmpDates = new Set([
        ...Object.keys(emp.schedule),
        ...(overrides ? Object.keys(overrides) : []),
      ]);
      for (const date of allEmpDates) {
        const baseDay = emp.schedule[date] || {
          date,
          shifts: [],
          isHoliday: false,
        };
        const baseShifts = (overrides?.[date] as Shift[] | undefined) || baseDay.shifts;
        const shiftsWithOT = baseShifts.map((s) => {
          const otKey = `${emp.name}::${date}::${s.startTime}-${s.endTime}`;
          if (otKey in overtimeOverrides) {
            return { ...s, isOvertime: overtimeOverrides[otKey] };
          }
          return s;
        });
        newSchedule[date] = {
          ...baseDay,
          shifts: shiftsWithOT,
        };
      }
      return { ...emp, schedule: newSchedule };
    });
    return { dates, employees: updatedEmployees };
  }, [rawGrids, shiftOverrides, overtimeOverrides]);

  // Debounced auto-save of the active schedule & selections to the cloud for signed-in users
  useEffect(() => {
    if (!authReady || !authUser) return;
    if (
      cloudHydratedUid !== authUser.uid ||
      workspaceLoadedForUidRef.current !== authUser.uid
    ) {
      return;
    }
    if (rawGrids.length === 0) return;

    const snapshot = serializeWorkspaceSnapshot({
      rawGrids,
      shiftOverrides,
      overtimeOverrides,
      desiredDaysOffMap,
      desiredWorkDaysMap,
      protectedDaysMap,
      doubleShiftGiveAwayMap,
      activeUserName,
    });
    if (snapshot === lastSavedWorkspaceSnapshotRef.current) return;

    const timer = window.setTimeout(async () => {
      if (
        workspaceLoadedForUidRef.current !== authUser.uid ||
        auth.currentUser?.uid !== authUser.uid
      ) {
        return;
      }
      try {
        const sessionId = currentCloudSessionId || "current_workspace";
        const defaultLabel = `Schedule — ${new Date().toLocaleDateString(
          "en-US",
          {
            month: "short",
            day: "numeric",
            year: "numeric",
          },
        )}`;
        const label = currentCloudSessionLabel || defaultLabel;

        const summary = await saveWorkspaceSession(authUser.uid, sessionId, {
          label,
          activeUserName,
          employeeCount: employees.length,
          dateCount: dates.length,
          rawGrids,
          desiredDaysOffMap,
          desiredWorkDaysMap,
          protectedDaysMap,
          doubleShiftGiveAwayMap,
          overtimeOverrides,
          shiftOverrides,
        });

        if (auth.currentUser?.uid !== authUser.uid) return;
        lastSavedWorkspaceSnapshotRef.current = snapshot;
        setCurrentCloudSessionId(summary.id);
        setCurrentCloudSessionLabel(summary.label);
        setSavedSessions((prev) => {
          const filtered = prev.filter((s) => s.id !== summary.id);
          return [summary, ...filtered];
        });
      } catch (err) {
        console.error("Failed auto-saving schedule to cloud:", err);
      }
    }, 2000);

    return () => window.clearTimeout(timer);
  }, [
    authReady,
    authUser,
    cloudHydratedUid,
    rawGrids,
    shiftOverrides,
    overtimeOverrides,
    desiredDaysOffMap,
    desiredWorkDaysMap,
    protectedDaysMap,
    doubleShiftGiveAwayMap,
    activeUserName,
    employees.length,
    dates.length,
    currentCloudSessionId,
    currentCloudSessionLabel,
    serializeWorkspaceSnapshot,
  ]);

  const parsedDatesMap = useMemo(() => {
    const map = new Map<string, string>();
    const defaultYear = new Date().getFullYear();
    dates.forEach((ds) => {
      const parsed = resolveDateInRoster(ds, dates, defaultYear);
      if (parsed) {
        map.set(`${parsed.year}-${parsed.month}-${parsed.date}`, ds);
      }
    });
    return map;
  }, [dates]);

  const dateToIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    dates.forEach((d, idx) => map.set(d, idx));
    return map;
  }, [dates]);

  useEffect(() => {
    if (employees.length > 0) {
      // If current active user is not in the list
      if (!employees.find((e) => e.name === activeUserName)) {
        // Try to find Robert Avalos specifically
        const avalos = employees.find(
          (e) =>
            e.name.toLowerCase().includes("avalos") ||
            e.name.toLowerCase().includes("robert"),
        );
        if (avalos) {
          setActiveUserName(avalos.name);
        } else {
          // Fallback to first employee
          setActiveUserName(employees[0].name);
        }
      }
    }
  }, [employees, activeUserName]);

  useEffect(() => {
    if (dates.length > 0) {
      const parsedMatch = resolveDateInRoster(
        dates[0],
        dates,
        new Date().getFullYear(),
      );
      if (parsedMatch) {
        setCurrentMonth(new Date(parsedMatch.year, parsedMatch.month - 1, 1));
      }
    }
  }, [dates]);

  const calendarDays = useMemo(() => {
    if (dates.length === 0) return [];
    const days = [];
    const startD = new Date(
      currentMonth.getFullYear(),
      currentMonth.getMonth(),
      1,
    );
    const endD = new Date(
      currentMonth.getFullYear(),
      currentMonth.getMonth() + 1,
      0,
    );

    // Pad beginning
    const startDayOfWeek = startD.getDay();
    for (let i = 0; i < startDayOfWeek; i++) {
      const d = new Date(startD);
      d.setDate(d.getDate() - (startDayOfWeek - i));
      days.push(d);
    }

    // Days of month
    for (let i = 1; i <= endD.getDate(); i++) {
      days.push(
        new Date(currentMonth.getFullYear(), currentMonth.getMonth(), i),
      );
    }

    // Pad end
    const endDayOfWeek = endD.getDay();
    for (let i = 1; i < (7 - endDayOfWeek === 7 ? 0 : 7 - endDayOfWeek); i++) {
      const d = new Date(endD);
      d.setDate(d.getDate() + i);
      days.push(d);
    }

    return days;
  }, [currentMonth, dates]);

  const me = useMemo(
    () => employees.find((e) => e.name === activeUserName),
    [employees, activeUserName],
  );

  const myActiveShift = useMemo(() => {
    if (!me || dates.length === 0) return null;
    return getActiveShiftInfo(me, dates);
  }, [me, dates]);

  const othersStatusMap = useMemo(() => {
    const map = new Map<string, {
      sameShift: { name: string; shiftInfo: string }[];
      diffShift: { name: string; shiftInfo: string }[];
      off: string[];
    }>();

    if (!me || !employees || dates.length === 0) return map;

    for (const d of dates) {
      const myDay = me.schedule[d];
      const myShifts = myDay?.shifts || [];

      const result = {
        sameShift: [] as { name: string; shiftInfo: string }[],
        diffShift: [] as { name: string; shiftInfo: string }[],
        off: [] as string[],
      };

      for (const emp of employees) {
        if (emp.name === me.name) continue;

        const empDay = emp.schedule[d];
        const empShifts = empDay?.shifts || [];

        if (empShifts.length > 0) {
          let isSame = false;
          const empShiftDetails = empShifts
            .map((s) => `${s.startTime}-${s.endTime} (${s.shiftClass})`)
            .join(", ");

          if (myShifts.length > 0) {
            isSame = empShifts.some((es) =>
              myShifts.some(
                (ms) =>
                  es.startTime === ms.startTime && es.endTime === ms.endTime,
              ),
            );
          } else {
            isSame = false;
          }

          if (isSame) {
            result.sameShift.push({
              name: emp.name,
              shiftInfo: empShiftDetails,
            });
          } else {
            result.diffShift.push({
              name: emp.name,
              shiftInfo: empShiftDetails,
            });
          }
        } else {
          result.off.push(emp.name);
        }
      }
      map.set(d, result);
    }
    return map;
  }, [me, employees, dates]);

  const computedProtectedDays = useMemo(() => {
    let list = [...protectedDays];
    if (protectTradedDaysOff) {
      const tradedDaysOff = actionHistory
        .filter(
          (act) =>
            (processedTradeIds.has(act.tradeId) ||
              updatedCalendarTradeIds.has(act.tradeId)) &&
            act.trade.type === "Cross-Day Swap",
        )
        .map((act) => act.trade.date);
      list = Array.from(new Set([...list, ...tradedDaysOff]));
    }
    return list;
  }, [
    protectedDays,
    protectTradedDaysOff,
    actionHistory,
    processedTradeIds,
    updatedCalendarTradeIds,
  ]);

  const targetTradeDates = useMemo(() => {
    const set = new Set<string>();
    desiredDaysOff.forEach((d) => set.add(d));
    if (selectedDayToTrade) {
      set.add(selectedDayToTrade);
    }
    if (selectedCrewModalDate) {
      set.add(selectedCrewModalDate);
    }
    return Array.from(set);
  }, [desiredDaysOff, selectedDayToTrade, selectedCrewModalDate]);

  const trades = useMemo(() => {
    if (!me || targetTradeDates.length === 0) return [];
    return findTrades(
      me,
      employees,
      dates,
      allowDoubles,
      filters,
      allowShortbacks,
      outcomeFilter,
      computedProtectedDays,
      allowSplitDaysOff,
      protectTwoDaysOff,
      protectSingleDaysOff,
      doubleShiftGiveAway,
      targetTradeDates,
      coworkerAllowSplitDaysOff,
      coworkerProtectTwoDaysOff,
      coworkerProtectSingleDaysOff,
      coworkerAllowShortbacks,
    );
  }, [
    me,
    employees,
    dates,
    allowDoubles,
    filters,
    allowShortbacks,
    outcomeFilter,
    computedProtectedDays,
    allowSplitDaysOff,
    protectTwoDaysOff,
    protectSingleDaysOff,
    doubleShiftGiveAway,
    targetTradeDates,
    coworkerAllowSplitDaysOff,
    coworkerProtectTwoDaysOff,
    coworkerProtectSingleDaysOff,
    coworkerAllowShortbacks,
  ]);

  const displayTrades = useMemo(() => {
    if (desiredDaysOff.length === 0 && !isOptimizeFiltered) {
      return [];
    }
    let filtered = trades;
    if (desiredDaysOff.length > 0) {
      filtered = filtered.filter((t) => desiredDaysOff.includes(t.date));
    }

    if (desiredWorkDays.length > 0) {
      filtered = filtered.filter((t) => desiredWorkDays.includes(t.returnDate || t.date));
    }

    if (recommendEmployeeFilter) {
      filtered = filtered.filter((t) => t.partnerName === recommendEmployeeFilter);
    }

    if (isOptimizeFiltered && optimizedPartners.length > 0) {
      const top3Names = optimizedPartners.map((p) => p.name);
      filtered = filtered.filter((t) => top3Names.includes(t.partnerName));
    }

    // Filter out past trade recommendations and enforce same-calendar-year rule
    filtered = filtered.filter(
      (t) =>
        isFuture(t.date, dates) &&
        (!t.returnDate ||
          (isFuture(t.returnDate, dates) &&
            isSameCalendarYear(t.date, t.returnDate, dates))),
    );

    if (onShiftOnly && me) {
      const today = new Date();
      const todayKey = `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`;
      let todayDateStr = parsedDatesMap.get(todayKey);

      // Fallback: if today is outside of roster range, find date with matching day-of-month or else use first date
      if (!todayDateStr && dates.length > 0) {
        const targetDay = today.getDate();
        const matchedDate = dates.find((d) => {
          const parsed = parseDateString(d, today.getFullYear());
          return parsed?.date === targetDay;
        });
        todayDateStr = matchedDate || dates[0];
      }

      if (todayDateStr) {
        const myDay = me.schedule[todayDateStr];
        const myShifts = myDay?.shifts || [];

        filtered = filtered.filter((t) => {
          const emp = employees.find((e) => e.name === t.partnerName);
          if (!emp) return false;
          const empDay = emp.schedule[todayDateStr];
          const empShifts = empDay?.shifts || [];
          return empShifts.some((es) =>
            myShifts.some(
              (ms) => es.startTime === ms.startTime && es.endTime === ms.endTime,
            ),
          );
        });
      }
    }

    return filtered;
  }, [trades, desiredDaysOff, desiredWorkDays, recommendEmployeeFilter, onShiftOnly, me, employees, parsedDatesMap, dates, isOptimizeFiltered, optimizedPartners]);

  const groupedTradesList = useMemo(() => {
    const list = Object.entries(
      displayTrades.reduce(
        (acc, t) => {
          if (!acc[t.partnerName]) acc[t.partnerName] = [];
          acc[t.partnerName].push(t);
          return acc;
        },
        {} as Record<string, TradeMatch[]>,
      ),
    ).map(([name, tradesList]: [string, TradeMatch[]]) => {
      const emp = employees.find((e) => e.name === name);
      const isSameCrew =
        emp && myActiveShift ? isSameShiftCrew(emp, myActiveShift) : false;
      const optPartner = optimizedPartners.find((p) => p.name === name);
      const optScore = optPartner ? optPartner.score : null;
      const isHighestPotential = optPartner ? optPartner.isHighestPotential : false;
      const potentialDetails = optPartner ? optPartner.potentialDetails : [];
      return { name, trades: tradesList, isSameCrew, optScore, isHighestPotential, potentialDetails };
    });

    list.sort((a, b) => {
      if (a.isHighestPotential && !b.isHighestPotential) return -1;
      if (!a.isHighestPotential && b.isHighestPotential) return 1;
      if (a.optScore !== null && b.optScore !== null) {
        return b.optScore - a.optScore;
      }
      if (a.isSameCrew && !b.isSameCrew) return -1;
      if (!a.isSameCrew && b.isSameCrew) return 1;
      return a.name.localeCompare(b.name);
    });

    return list;
  }, [displayTrades, employees, myActiveShift, optimizedPartners]);

  const groupedByDateList = useMemo(() => {
    const tradesByDate = displayTrades.reduce(
      (acc, t) => {
        if (!acc[t.date]) acc[t.date] = [];
        acc[t.date].push(t);
        return acc;
      },
      {} as Record<string, TradeMatch[]>,
    );

    const sortedDates = Object.keys(tradesByDate).sort(
      (a, b) => (dateToIndexMap.get(a) ?? 0) - (dateToIndexMap.get(b) ?? 0),
    );

    return sortedDates.map((dateStr) => {
      const dateTrades = tradesByDate[dateStr];
      return {
        dateStr,
        trades: dateTrades,
      };
    });
  }, [displayTrades, dateToIndexMap]);

  const coworkersOnSelectedDate = useMemo(() => {
    if (!selectedDayToTrade || !employees || !me) return null;

    // Retrieve active user's shifts on the selected day
    const myDay = me.schedule[selectedDayToTrade];
    const myShifts = myDay?.shifts || [];

    const sameShiftCrewList: { employee: Employee; shift: Shift; tradeCountOnDate: number }[] = [];
    const otherShiftsCrewList: { employee: Employee; shift: Shift; tradeCountOnDate: number }[] = [];
    const offCrewList: { employee: Employee; tradeCountOnDate: number }[] = [];

    // Optimize trade counting by avoiding O(N) array filtering per employee
    const tradeCountByPartner = new Map<string, number>();
    trades.forEach(t => {
      if (t.date === selectedDayToTrade) {
        tradeCountByPartner.set(t.partnerName, (tradeCountByPartner.get(t.partnerName) || 0) + 1);
      }
    });

    employees.forEach((emp) => {
      if (emp.name === me.name) return;

      const empDay = emp.schedule[selectedDayToTrade];
      const empShifts = empDay?.shifts || [];
      
      const tradesOnDateWithCoworker = tradeCountByPartner.get(emp.name) || 0;

      if (empShifts.length > 0) {
        empShifts.forEach((s) => {
          // Compare shift start & end times strictly for accuracy
          const isMyShift = myShifts.some(
            (myS) => myS.startTime === s.startTime && myS.endTime === s.endTime
          );

          if (isMyShift) {
            sameShiftCrewList.push({
              employee: emp,
              shift: s,
              tradeCountOnDate: tradesOnDateWithCoworker,
            });
          } else {
            otherShiftsCrewList.push({
              employee: emp,
              shift: s,
              tradeCountOnDate: tradesOnDateWithCoworker,
            });
          }
        });
      } else {
        offCrewList.push({
          employee: emp,
          tradeCountOnDate: tradesOnDateWithCoworker,
        });
      }
    });

    const sortByName = <T extends { employee: Employee }>(arr: T[]): T[] => {
      return [...arr].sort((a, b) => a.employee.name.localeCompare(b.employee.name));
    };

    return {
      date: selectedDayToTrade,
      myShifts,
      sameShiftCrew: sortByName(sameShiftCrewList),
      otherShiftsCrew: sortByName(otherShiftsCrewList),
      offCrew: sortByName(offCrewList),
    };
  }, [employees, me, selectedDayToTrade, trades]);

  const coworkersOnModalDate = useMemo(() => {
    if (!selectedCrewModalDate || !employees || !me) return null;

    // Retrieve active user's shifts on the selected day
    const myDay = me.schedule[selectedCrewModalDate];
    const myShifts = myDay?.shifts || [];

    const sameShiftCrewList: { employee: Employee; shift: Shift; tradeCountOnDate: number }[] = [];
    const otherShiftsCrewList: { employee: Employee; shift: Shift; tradeCountOnDate: number }[] = [];
    const offCrewList: { employee: Employee; tradeCountOnDate: number }[] = [];
    const unableCrewList: { employee: Employee; reasons: string[]; tradeCountOnDate: number }[] = [];

    // Optimize trade counting
    const tradeCountByPartner = new Map<string, number>();
    trades.forEach(t => {
      if (t.date === selectedCrewModalDate) {
        tradeCountByPartner.set(t.partnerName, (tradeCountByPartner.get(t.partnerName) || 0) + 1);
      }
    });

    employees.forEach((emp) => {
      if (emp.name === me.name) return;

      const empDay = emp.schedule[selectedCrewModalDate];
      const empShifts = empDay?.shifts || [];
      
      const tradesOnDateWithCoworker = tradeCountByPartner.get(emp.name) || 0;

      if (empShifts.length > 0) {
        empShifts.forEach((s) => {
          // Compare shift start & end times strictly for accuracy
          const isMyShift = myShifts.some(
            (myS) => myS.startTime === s.startTime && myS.endTime === s.endTime
          );

          if (isMyShift) {
            sameShiftCrewList.push({
              employee: emp,
              shift: s,
              tradeCountOnDate: tradesOnDateWithCoworker,
            });
          } else {
            otherShiftsCrewList.push({
              employee: emp,
              shift: s,
              tradeCountOnDate: tradesOnDateWithCoworker,
            });
          }
        });
      } else {
        offCrewList.push({
          employee: emp,
          tradeCountOnDate: tradesOnDateWithCoworker,
        });
      }

      // Calculate if coworker is unable to work the shifts of "me" on this day
      if (myShifts.length > 0) {
        const shiftInabilities: { myShift: Shift; reasons: string[] }[] = [];

        myShifts.forEach((myShift) => {
          const reasons: string[] = [];
          
          // 1. Exact same shift
          const hasExactSame = empShifts.some(
            (s) => s.startTime === myShift.startTime && s.endTime === myShift.endTime
          );
          if (hasExactSame) {
            reasons.push("Already working identical shift hours.");
          }

          // 2. Overlapping shift hours
          const parseHours = (timeStr: string) => {
            const [h, m] = timeStr.split(':').map(Number);
            return h + (m || 0) / 60;
          };

          const overlaps = empShifts.some((s) => {
            if (s.startTime === myShift.startTime && s.endTime === myShift.endTime) return false;
            let s1 = parseHours(s.startTime);
            let e1 = parseHours(s.endTime);
            if (e1 <= s1) e1 += 24;

            let s2 = parseHours(myShift.startTime);
            let e2 = parseHours(myShift.endTime);
            if (e2 <= s2) e2 += 24;

            return Math.max(s1, s2) < Math.min(e1, e2);
          });
          if (overlaps) {
            reasons.push("Overlaps with their scheduled shift hours.");
          }

          // 3. Double shift disabled
          if (!allowDoubles && empShifts.length > 0 && !hasExactSame && !overlaps) {
            reasons.push("Coworker is working and Double Shifts are disabled.");
          }

          // 4. Shortback violation
          if (!allowShortbacks) {
            const dateIdx = dates.indexOf(selectedCrewModalDate);
            if (dateIdx !== -1) {
              const prevDate = dateIdx > 0 ? dates[dateIdx - 1] : null;
              const nextDate = dateIdx < dates.length - 1 ? dates[dateIdx + 1] : null;

              const getRestHours = (pStart: string, pEnd: string, nStart: string) => {
                const ps = parseHours(pStart);
                const pe = parseHours(pEnd);
                const ns = parseHours(nStart);
                const relativeEnd = (ps > pe) ? (24 + pe) : pe;
                return (24 + ns) - relativeEnd;
              };

              // Check yesterday's rest to myShift.startTime
              if (prevDate && emp.schedule[prevDate]) {
                const prevShifts = emp.schedule[prevDate].shifts || [];
                if (prevShifts.length > 0) {
                  const latestShift = prevShifts.reduce((latest, current) => {
                    const getEndRel = (s: Shift) => {
                      const st = parseHours(s.startTime);
                      const en = parseHours(s.endTime);
                      return st > en ? 24 + en : en;
                    };
                    return getEndRel(current) > getEndRel(latest) ? current : latest;
                  }, prevShifts[0]);

                  const rest = getRestHours(latestShift.startTime, latestShift.endTime, myShift.startTime);
                  if (isShortback(
                    `${latestShift.startTime} - ${latestShift.endTime} (${latestShift.shiftClass})`,
                    `${myShift.startTime} - ${myShift.endTime} (${myShift.shiftClass})`,
                    rest
                  )) {
                    reasons.push(`Violates 8hr rest limit from yesterday's shift (${latestShift.startTime}-${latestShift.endTime}).`);
                  }
                }
              }

              // Check rest from myShift.endTime to tomorrow's shift
              if (nextDate && emp.schedule[nextDate]) {
                const nextShifts = emp.schedule[nextDate].shifts || [];
                if (nextShifts.length > 0) {
                  const earliestShift = nextShifts.reduce((earliest, current) => {
                    return parseHours(current.startTime) < parseHours(earliest.startTime) ? current : earliest;
                  }, nextShifts[0]);

                  const rest = getRestHours(myShift.startTime, myShift.endTime, earliestShift.startTime);
                  if (isShortback(
                    `${myShift.startTime} - ${myShift.endTime} (${myShift.shiftClass})`,
                    `${earliestShift.startTime} - ${earliestShift.endTime} (${earliestShift.shiftClass})`,
                    rest
                  )) {
                    reasons.push(`Violates 8hr rest limit before tomorrow's shift (${earliestShift.startTime}-${earliestShift.endTime}).`);
                  }
                }
              }
            }
          }

          // 5. Senior / Floor restriction
          if (isSeniorShift(myShift) && !hasSeniorShifts(emp)) {
            reasons.push("SR shifts can only be worked by employees with Senior shifts.");
          }

          if (reasons.length > 0) {
            shiftInabilities.push({ myShift, reasons });
          }
        });

        // If they can't work ANY of our shifts, they are unable
        if (shiftInabilities.length === myShifts.length) {
          const uniqueReasons = Array.from(new Set(shiftInabilities.flatMap((si) => si.reasons)));
          unableCrewList.push({
            employee: emp,
            reasons: uniqueReasons,
            tradeCountOnDate: tradesOnDateWithCoworker,
          });
        }
      } else {
        // Active user has no shift on this day (OFF) -> technically everyone is unable because there's no shift
        unableCrewList.push({
          employee: emp,
          reasons: ["Active user is scheduled OFF on this day (no shift to trade)."],
          tradeCountOnDate: tradesOnDateWithCoworker,
        });
      }
    });

    const sortByName = <T extends { employee: Employee }>(arr: T[]): T[] => {
      return [...arr].sort((a, b) => a.employee.name.localeCompare(b.employee.name));
    };

    return {
      date: selectedCrewModalDate,
      myShifts,
      sameShiftCrew: sortByName(sameShiftCrewList),
      otherShiftsCrew: sortByName(otherShiftsCrewList),
      offCrew: sortByName(offCrewList),
      unableCrew: sortByName(unableCrewList),
    };
  }, [employees, me, selectedCrewModalDate, trades, allowDoubles, allowShortbacks, dates]);

  // Set default user
  useEffect(() => {
    if (!me && employees.length > 0) {
      setActiveUserName(employees[0].name);
    }
  }, [employees, me]);

  const handleProcessTrade = (trade: TradeMatch, e: React.MouseEvent) => {
    e.stopPropagation();
    const tradeId = `${trade.partnerName}-${trade.date}-${trade.returnDate || ""}-${trade.myShiftInfo}-${trade.theirShiftInfo}`;

    // Set for visual copy
    setActiveTradeForCopy(trade);

    setTimeout(async () => {
      if (copyCardRef.current) {
        try {
          const blob = await toBlob(copyCardRef.current, {
            backgroundColor: "#ffffff",
            pixelRatio: 2,
          });
          if (blob) {
            // Try writing actual image to clipboard
            const partnerFirstName = trade.partnerName.includes(",")
              ? trade.partnerName.split(",")[1].trim()
              : trade.partnerName;
            const cleanMyShift = trade.myShiftInfo.replace(/\s*\(.*?\)/, "");
            const cleanTheirShift = trade.theirShiftInfo.replace(
              /\s*\(.*?\)/,
              "",
            );
            const copyText =
              `Hey ${partnerFirstName}, would you be interested in a shift trade?\n\n` +
              `I can pick up your shift on ${trade.returnDate ? trade.returnDate : trade.date} (${cleanTheirShift})${isOvertimeShift(trade.theirShift) ? " [OT]" : ""}${trade.pickedUpHoliday ? " [Holiday Pay]" : ""}\n` +
              `if you can pick up mine on ${trade.date} (${cleanMyShift})${isOvertimeShift(trade.myShift) ? " [OT]" : ""}${trade.droppedHoliday ? " [Holiday Pay]" : ""}.\n\n` +
              `Let me know if this works for you!`;

            try {
              window.focus();
              await navigator.clipboard.write([
                new ClipboardItem({ "image/png": blob }),
              ]);
            } catch (err) {
              // Fallback for Safari/unsupported or focus issues
              try {
                window.focus();
                await navigator.clipboard.writeText(copyText);
              } catch (textErr) {
                const ok = fallbackCopyText(copyText);
                if (!ok) {
                  prompt(
                    "Failed to auto-copy to clipboard due to browser restrictions. You can copy the trade pitch below manually:",
                    copyText,
                  );
                }
              }
            }
          }
        } catch (e) {
          console.error("Failed to copy image", e);
        }
      }
      setActiveTradeForCopy(null);
    }, 150);

    setProcessedTradeIds((prev) => {
      const next = new Set(prev);
      next.add(tradeId);
      return next;
    });
    setActionHistory((prev) => [
      ...prev,
      { tradeId, trade, type: "processed" },
    ]);
  };

  const handleAutoOptimize = () => {
    if (!me) return;

    const results: any[] = [];
    const coworkers = employees.filter((emp) => emp.name !== me.name);

    for (const coworker of coworkers) {
      let rawScore = 0;
      const potentialDetails: string[] = [];
      const matchingOffDays: string[] = [];
      const matchingWorkDays: string[] = [];

      // 1. Desired days off matching: if coworker works on our desired day off, they can potentially cover us.
      for (const dayOff of desiredDaysOff) {
        const myDay = me.schedule[dayOff];
        const partnerDay = coworker.schedule[dayOff];
        const partnerShifts = partnerDay?.shifts || [];

        if (partnerShifts.length > 0) {
          rawScore += 15; // Base score for shift coverage on desired day off
          const shiftsDesc = partnerShifts.map(s => `${s.startTime}-${s.endTime}`).join(", ");
          potentialDetails.push(`Works ${shiftsDesc} on ${dayOff} (can cover you)`);
          matchingOffDays.push(dayOff);
        }
      }

      // 2. Desired work days matching: if coworker has a shift on our desired work day and we want to work
      for (const dayWork of desiredWorkDays) {
        if (
          desiredDaysOff.length > 0 &&
          !desiredDaysOff.some((dayOff) =>
            isSameCalendarYear(dayOff, dayWork, dates),
          )
        ) {
          continue;
        }
        const partnerDay = coworker.schedule[dayWork];
        const partnerShifts = partnerDay?.shifts || [];
        if (partnerShifts.length > 0) {
          rawScore += 8;
          matchingWorkDays.push(dayWork);
        }
      }

      // 3. Fully compliant trades generated by our rule engine!
      const coworkerTrades = findTrades(
        me,
        [coworker],
        dates,
        allowDoubles,
        filters,
        allowShortbacks,
        "All",
        computedProtectedDays,
        allowSplitDaysOff,
        protectTwoDaysOff,
        protectSingleDaysOff,
        doubleShiftGiveAway,
        desiredDaysOff.length > 0 ? desiredDaysOff : dates,
        coworkerAllowSplitDaysOff,
        coworkerProtectTwoDaysOff,
        coworkerProtectSingleDaysOff,
        coworkerAllowShortbacks,
      ).filter(
        (t) =>
          t.partnerName === coworker.name &&
          isFuture(t.date, dates) &&
          (!t.returnDate ||
            (isFuture(t.returnDate, dates) &&
              isSameCalendarYear(t.date, t.returnDate, dates))),
      );

      for (const t of coworkerTrades) {
        rawScore += 35; // Major bonus for a fully eligible trade match
        
        if (t.type === "Direct Swap") {
          rawScore += 25;
          potentialDetails.unshift(`Perfect Direct Swap on ${t.date} (${t.myShiftInfo} ⇄ ${t.theirShiftInfo})`);
        } else {
          rawScore += 15;
          potentialDetails.push(`Cross-Day Swap: Cover on ${t.date}, pick up on ${t.returnDate}`);
        }

        if (t.droppedHoliday || t.pickedUpHoliday) {
          rawScore += 30; // Holiday pay incentive is highly valuable
          potentialDetails.unshift(`🔥 Double-Pay Holiday trade opportunity on ${t.date}`);
        }

        if (t.isShortback) {
          rawScore -= 15; // Penalty for shortback trades
        }
      }

      // 4. Stable randomized factor for variety and completeness, based on name hash
      let nameHash = 0;
      for (let i = 0; i < coworker.name.length; i++) {
        nameHash += coworker.name.charCodeAt(i);
      }
      rawScore += (nameHash % 15);

      if (rawScore > 0 || desiredDaysOff.length === 0) {
        // Calculate a nice normalized percentage
        const finalPercent = Math.min(99, Math.max(12, Math.round(rawScore)));
        results.push({
          name: coworker.name,
          score: finalPercent,
          potentialDetails: Array.from(new Set(potentialDetails)).slice(0, 3),
          matchingOffDays,
          matchingWorkDays,
          tradeCount: coworkerTrades.length,
          directSwapCount: coworkerTrades.filter(t => t.type === "Direct Swap").length,
          isHighestPotential: false
        });
      }
    }

    // Sort by score descending
    results.sort((a, b) => b.score - a.score);

    // Limit to top 3 and set isHighestPotential for the top 1
    const top3 = results.slice(0, 3);
    if (top3.length > 0) {
      top3[0].isHighestPotential = true;
    }

    setOptimizedPartners(top3);
    setIsOptimizeFiltered(true);
    setShowOptimizeResults(false);
    setRecommendEmployeeFilter(null);

    // Scroll trade container into view
    setTimeout(() => {
      const el = document.getElementById("trade-proposals-section");
      if (el) el.scrollIntoView({ behavior: "smooth" });
    }, 100);
  };

  const handleUpdateCalendar = (trade: TradeMatch, e: React.MouseEvent) => {
    e.stopPropagation();
    const tradeId = `${trade.partnerName}-${trade.date}-${trade.returnDate || ""}-${trade.myShiftInfo}-${trade.theirShiftInfo}`;

    setShiftOverrides((prev) => {
      const next = { ...prev };
      const meName = activeUserName;
      const partnerName = trade.partnerName;

      next[meName] = { ...(next[meName] || {}) };
      next[partnerName] = { ...(next[partnerName] || {}) };

      const myDropDate = trade.date;
      const theirDropDate = trade.returnDate || trade.date;

      const myOrigForMyDrop = me?.schedule[myDropDate]?.shifts || [];
      const partnerOrigForMyDrop =
        employees.find((emp) => emp.name === partnerName)?.schedule[myDropDate]
          ?.shifts || [];

      const partnerOrigForTheirDrop =
        employees.find((emp) => emp.name === partnerName)?.schedule[
          theirDropDate
        ]?.shifts || [];
      const myOrigForTheirDrop = me?.schedule[theirDropDate]?.shifts || [];

      // Me dropping my shift, Partner picks it up
      if (trade.myShift) {
        next[meName][myDropDate] = (
          next[meName][myDropDate] || myOrigForMyDrop
        ).filter((s) => s.id !== trade.myShift?.id);
        next[partnerName][myDropDate] = [
          ...(next[partnerName][myDropDate] || partnerOrigForMyDrop),
          trade.myShift,
        ];
      }

      // Partner dropping their shift, Me picking it up
      if (trade.theirShift) {
        next[partnerName][theirDropDate] = (
          next[partnerName][theirDropDate] || partnerOrigForTheirDrop
        ).filter((s) => s.id !== trade.theirShift?.id);
        next[meName][theirDropDate] = [
          ...(next[meName][theirDropDate] || myOrigForTheirDrop),
          trade.theirShift,
        ];
      }

      return next;
    });

    setDesiredDaysOff((prev) =>
      prev.filter((d) => d !== trade.date && d !== trade.returnDate),
    );

    setUpdatedCalendarTradeIds((prev) => {
      const next = new Set(prev);
      next.add(tradeId);
      return next;
    });
    setActionHistory((prev) => [...prev, { tradeId, trade, type: "updated" }]);
  };

  const handleApplyWeekPlanToCalendar = (plan: ProposedWeekPlan) => {
    if (!me || plan.trades.length === 0) return;

    const newTradeEntries: { tradeId: string; trade: TradeMatch }[] =
      plan.trades.map((trade) => ({
        tradeId: `${trade.partnerName}-${trade.date}-${trade.returnDate || ""}-${trade.myShiftInfo}-${trade.theirShiftInfo}`,
        trade,
      }));

    setShiftOverrides((prev) => {
      const next: Record<string, Record<string, Shift[]>> = { ...prev };
      const meName = activeUserName;

      const ensureEmpMap = (empName: string) => {
        if (!next[empName]) {
          next[empName] = {};
        } else if (next[empName] === prev[empName]) {
          next[empName] = { ...prev[empName] };
        }
      };

      const getShifts = (empName: string, dateStr: string): Shift[] => {
        if (next[empName] && next[empName][dateStr] !== undefined) {
          return next[empName][dateStr];
        }
        return (
          employees.find((emp) => emp.name === empName)?.schedule[dateStr]
            ?.shifts || []
        );
      };

      ensureEmpMap(meName);

      for (const trade of plan.trades) {
        const partnerName = trade.partnerName;
        ensureEmpMap(partnerName);

        const myDropDate = trade.date;
        const theirDropDate = trade.returnDate || trade.date;

        if (trade.myShift) {
          next[meName][myDropDate] = getShifts(meName, myDropDate).filter(
            (s) => s.id !== trade.myShift?.id,
          );
          next[partnerName][myDropDate] = [
            ...getShifts(partnerName, myDropDate),
            trade.myShift,
          ];
        }

        if (trade.theirShift) {
          next[partnerName][theirDropDate] = getShifts(
            partnerName,
            theirDropDate,
          ).filter((s) => s.id !== trade.theirShift?.id);
          next[meName][theirDropDate] = [
            ...getShifts(meName, theirDropDate),
            trade.theirShift,
          ];
        }
      }

      return next;
    });

    const affectedDates = new Set<string>();
    for (const t of plan.trades) {
      affectedDates.add(t.date);
      if (t.returnDate) affectedDates.add(t.returnDate);
    }
    setDesiredDaysOff((prev) => prev.filter((d) => !affectedDates.has(d)));

    setUpdatedCalendarTradeIds((prev) => {
      const next = new Set(prev);
      for (const entry of newTradeEntries) next.add(entry.tradeId);
      return next;
    });
    setActionHistory((prev) => [
      ...prev,
      ...newTradeEntries.map((entry) => ({
        tradeId: entry.tradeId,
        trade: entry.trade,
        type: "updated" as const,
      })),
    ]);
  };

  const handleLoadWeekPlanIntoFinder = (plan: ProposedWeekPlan) => {
    setDesiredDaysOff(plan.dropDates);
    setDesiredWorkDays(plan.returnDates);
    setIsOptimizeFiltered(false);
    setOptimizedPartners([]);
    setRecommendEmployeeFilter(null);
    setTimeout(() => {
      const el = document.getElementById("trade-proposals-section");
      if (el) el.scrollIntoView({ behavior: "smooth" });
    }, 100);
  };

  const handleUndoProcessTrade = (
    trade: TradeMatch,
    e: React.MouseEvent | null,
  ) => {
    e?.stopPropagation();
    const tradeId = `${trade.partnerName}-${trade.date}-${trade.returnDate || ""}-${trade.myShiftInfo}-${trade.theirShiftInfo}`;
    setProcessedTradeIds((prev) => {
      const next = new Set(prev);
      next.delete(tradeId);
      return next;
    });
    setActionHistory((prev) =>
      prev.filter(
        (item) => !(item.tradeId === tradeId && item.type === "processed"),
      ),
    );
  };

  const handleUndoUpdateCalendar = (
    trade: TradeMatch,
    e: React.MouseEvent | null,
  ) => {
    e?.stopPropagation();
    const tradeId = `${trade.partnerName}-${trade.date}-${trade.returnDate || ""}-${trade.myShiftInfo}-${trade.theirShiftInfo}`;

    setShiftOverrides((prev) => {
      const next = { ...prev };
      const meName = activeUserName;
      const partnerName = trade.partnerName;

      next[meName] = { ...(next[meName] || {}) };
      next[partnerName] = { ...(next[partnerName] || {}) };

      const myDropDate = trade.date;
      const theirDropDate = trade.returnDate || trade.date;

      if (trade.myShift) {
        next[meName][myDropDate] = [
          ...(next[meName][myDropDate] || []),
          trade.myShift,
        ];
        next[partnerName][myDropDate] = (
          next[partnerName][myDropDate] || []
        ).filter((s) => s.id !== trade.myShift?.id);
      }

      if (trade.theirShift) {
        next[partnerName][theirDropDate] = [
          ...(next[partnerName][theirDropDate] || []),
          trade.theirShift,
        ];
        next[meName][theirDropDate] = (
          next[meName][theirDropDate] || []
        ).filter((s) => s.id !== trade.theirShift?.id);
      }

      return next;
    });

    setDesiredDaysOff((prev) => {
      const next = [...prev];
      if (!next.includes(trade.date)) next.push(trade.date);
      if (trade.returnDate && !next.includes(trade.returnDate))
        next.push(trade.returnDate);
      return next;
    });

    setUpdatedCalendarTradeIds((prev) => {
      const next = new Set(prev);
      next.delete(tradeId);
      return next;
    });
    setActionHistory((prev) =>
      prev.filter(
        (item) => !(item.tradeId === tradeId && item.type === "updated"),
      ),
    );
  };

  const handleGlobalUndo = () => {
    if (actionHistory.length === 0) return;
    const lastAction = actionHistory[actionHistory.length - 1];
    if (lastAction.type === "processed") {
      handleUndoProcessTrade(lastAction.trade, null);
    } else {
      handleUndoUpdateCalendar(lastAction.trade, null);
    }
  };

  const handleCopyAllOptionsImage = (
    partnerName: string,
    partnerTrades: TradeMatch[],
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    setActivePartnerForCopy({ name: partnerName, trades: partnerTrades });
    setTimeout(async () => {
      if (copyOptionsCardRef.current) {
        try {
          // For better screenshot quality of dynamic heights, force synchronous rendering wait implicitly
          const blob = await toBlob(copyOptionsCardRef.current, {
            backgroundColor: "#ffffff",
            pixelRatio: 2,
          });
          if (blob) {
            const partnerFirstName = partnerName.includes(",")
              ? partnerName.split(",")[1].trim()
              : partnerName;
            let copyText = `Hey ${partnerFirstName}, would you be interested in a shift trade? I found a few options that might work for both of us:\n\n`;

            partnerTrades.forEach((trade, idx) => {
              const cleanMyShift = trade.myShiftInfo.replace(/\s*\(.*?\)/, "");
              const cleanTheirShift = trade.theirShiftInfo.replace(
                /\s*\(.*?\)/,
                "",
              );
              const theirDate = trade.returnDate
                ? trade.returnDate
                : trade.date;

              copyText += `Option ${idx + 1}:\n`;
              copyText += `- I take your ${theirDate} (${cleanTheirShift})${isOvertimeShift(trade.theirShift) ? " [OT]" : ""}${trade.pickedUpHoliday ? " [Holiday Pay]" : ""}\n`;
              copyText += `- You take my ${trade.date} (${cleanMyShift})${isOvertimeShift(trade.myShift) ? " [OT]" : ""}${trade.droppedHoliday ? " [Holiday Pay]" : ""}\n\n`;
            });

            copyText += `Let me know if any of these days work for you!`;

            try {
              window.focus();
              await navigator.clipboard.write([
                new ClipboardItem({ "image/png": blob }),
              ]);
              alert("Options copied as image!");
            } catch (err) {
              console.error("Failed to write image to clipboard.", err);
              // Try to fall back to text automatically
              try {
                window.focus();
                await navigator.clipboard.writeText(copyText);
                alert(
                  "Failed to copy image, but trade options text copy was successful instead!",
                );
              } catch (textErr) {
                const ok = fallbackCopyText(copyText);
                if (ok) {
                  alert(
                    "Failed to copy image, but trade options text copy was successful instead!",
                  );
                } else {
                  prompt(
                    "Failed to copy image or text automatically. You can copy the options manually below:",
                    copyText,
                  );
                }
              }
            }
          }
        } catch (e) {
          console.error("Failed to copy image", e);
        }
      }
      setActivePartnerForCopy(null);
    }, 150);
  };

  const handleCopyAllOptions = async (
    partnerName: string,
    partnerTrades: TradeMatch[],
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    const partnerFirstName = partnerName.includes(",")
      ? partnerName.split(",")[1].trim()
      : partnerName;
    let copyText = `Hey ${partnerFirstName}, would you be interested in a shift trade? I found a few options that might work for both of us:\n\n`;

    partnerTrades.forEach((trade, idx) => {
      const cleanMyShift = trade.myShiftInfo.replace(/\s*\(.*?\)/, "");
      const cleanTheirShift = trade.theirShiftInfo.replace(/\s*\(.*?\)/, "");
      const theirDate = trade.returnDate ? trade.returnDate : trade.date;

      copyText += `Option ${idx + 1}:\n`;
      copyText += `- I take your ${theirDate} (${cleanTheirShift})${isOvertimeShift(trade.theirShift) ? " [OT]" : ""}${trade.pickedUpHoliday ? " [Holiday Pay]" : ""}\n`;
      copyText += `- You take my ${trade.date} (${cleanMyShift})${isOvertimeShift(trade.myShift) ? " [OT]" : ""}${trade.droppedHoliday ? " [Holiday Pay]" : ""}\n\n`;
    });

    copyText += `Let me know if any of these days work for you!`;

    try {
      window.focus();
      await navigator.clipboard.writeText(copyText);
      alert("All options copied to clipboard successfully!");
    } catch (err) {
      console.error("Failed to copy text", err);
      const ok = fallbackCopyText(copyText);
      if (ok) {
        alert("All options copied to clipboard successfully!");
      } else {
        prompt(
          "Failed to copy text automatically. You can copy the options manually below:",
          copyText,
        );
      }
    }
  };

  const handleImportText = (text: string) => {
    const parsed = parseCSV(text);
    setRawGrids((prev) => (appendMode ? [...prev, parsed] : [parsed]));
    if (!appendMode) {
      setShiftOverrides({});
      setOvertimeOverrides({});
      setProcessedTradeIds(new Set());
      setUpdatedCalendarTradeIds(new Set());
      setActionHistory([]);
    }
    setShowImport(false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadError(null);
    setUploadProgress(0);
    const newGrids: string[][][] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setCurrentUploadFile(`File ${i + 1} of ${files.length}: ${file.name}`);
        setUploadProgress(0);

        let parsedRows: string[][] = [];

        if (file.type.startsWith("image/")) {
          setIsProcessingImage(true);
          const formData = new FormData();
          formData.append("file", file);

          const result = await new Promise<any>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", "/api/parse-schedule", true);

            xhr.upload.onprogress = (event) => {
              if (event.lengthComputable) {
                const percentComplete = Math.round(
                  (event.loaded / event.total) * 100,
                );
                setUploadProgress(percentComplete);
              }
            };

            xhr.onload = () => {
              if (xhr.status >= 200 && xhr.status < 300) {
                try {
                  resolve(JSON.parse(xhr.responseText));
                } catch (err) {
                  reject(new Error("Invalid response from server"));
                }
              } else {
                try {
                  const errorRes = JSON.parse(xhr.responseText);
                  reject(new Error(errorRes.error || "Upload failed"));
                } catch (err) {
                  reject(new Error("Upload failed with status " + xhr.status));
                }
              }
            };

            xhr.onerror = () =>
              reject(new Error("Network error occurred during upload."));
            xhr.send(formData);
          });

          setUploadProgress(100);
          setIsProcessingImage(false);
          // Important: replace escaping only AFTER splitting into cells so that newlines don't break row alignment!
          parsedRows = parseCSV(result.text).map((row: string[]) =>
            row.map((cell: string) => cell.replace(/\\n/g, "\n")),
          );
        } else if (
          file.name.endsWith(".csv") ||
          file.name.endsWith(".txt") ||
          file.name.endsWith(".tsv")
        ) {
          parsedRows = await new Promise<string[][]>((resolve, reject) => {
            const reader = new FileReader();
            reader.onprogress = (event) => {
              if (event.lengthComputable) {
                setUploadProgress(
                  Math.round((event.loaded / event.total) * 100),
                );
              }
            };
            reader.onload = (e) => {
              try {
                const text = e.target?.result as string;
                const delimiter = file.name.endsWith(".csv") ? "," : "\t";
                resolve(parseCSV(text, delimiter));
              } catch (err) {
                reject(new Error("Failed to parse CSV."));
              }
            };
            reader.onerror = () =>
              reject(new Error("Failed to read file on your device."));
            reader.readAsText(file);
          });
          setUploadProgress(100);
        } else {
          setUploadProgress(30);
          parsedRows = await parseExcelFile(file);
          setUploadProgress(100);
        }

        if (parsedRows && parsedRows.length > 0) {
          newGrids.push(parsedRows);
        }
      }

      if (newGrids.length > 0) {
        setRawGrids((prev) => (appendMode ? [...prev, ...newGrids] : newGrids));
        if (!appendMode) {
          setShiftOverrides({});
          setOvertimeOverrides({});
          setProcessedTradeIds(new Set());
          setUpdatedCalendarTradeIds(new Set());
        }
      }
      setShowImport(false);
    } catch (err: any) {
      console.error(err);
      setUploadError(err.message || "Failed to process file.");
      setUploadProgress(null); // Show error instead of stuck progress
    } finally {
      setIsProcessingImage(false);
      setCurrentUploadFile(null);
    }

    // Reset file input
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const getShiftColor = (sc: ShiftClass | undefined | null, isAmFollowingMid = false) => {
    if (!sc) return "bg-slate-100 text-slate-500";
    if (sc === "AM" && isAmFollowingMid) {
      return "bg-red-500 text-white font-black border-red-650";
    }
    switch (sc) {
      case "AM":
        return "bg-blue-100 text-blue-800";
      case "PM":
        return "bg-green-100 text-green-800";
      case "MID":
        return "bg-purple-100 text-purple-800";
      default:
        return "bg-slate-100 text-slate-500";
    }
  };

  const currentTodayInfo = useMemo(() => {
    const today = new Date();
    return {
      date: today.getDate(),
      month: today.getMonth(),
      year: today.getFullYear(),
      key: `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`
    };
  }, []);

  return (
    <div className="app-shell min-h-screen text-slate-900 font-sans flex flex-col">
      {/* Hidden Copy Element */}
      <div
        style={{
          position: "fixed",
          top: -9999,
          left: -9999,
          zIndex: -9999,
          pointerEvents: "none",
        }}
      >
        {activePartnerForCopy && (
          <div
            ref={copyOptionsCardRef}
            className="bg-white p-8 w-[640px] font-sans border border-slate-200 rounded-2xl shadow-sm"
          >
            <div className="flex items-center justify-between border-b-2 border-slate-100 pb-5 mb-6">
              <div className="flex items-center gap-3.5">
                <img
                  src={appEmblemIcon}
                  alt="Shift Trading Optimizer"
                  className="w-11 h-11 rounded-xl border border-slate-200 shadow-xs object-cover shrink-0"
                />
                <div className="flex flex-col gap-1">
                  <h2 className="text-xl font-black text-slate-800 tracking-tight">
                    Shift Trade Options
                  </h2>
                  <p className="text-sm font-semibold text-slate-500 flex items-center gap-2">
                    <span className="text-slate-800 font-bold">
                      {activeUserName.split(",")[1]?.trim() || activeUserName}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-300" />
                    <span className="text-slate-800 font-bold">
                      {activePartnerForCopy.name.split(",")[1]?.trim() ||
                        activePartnerForCopy.name}
                    </span>
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-4">
              {(() => {
                const myDrops = Array.from<string>(
                  new Set(activePartnerForCopy.trades.map((t) => t.date)),
                );
                return myDrops.map((dropDate, optionIdx) => {
                  const optionsForDrop = activePartnerForCopy.trades.filter(
                    (t) => t.date === dropDate,
                  );
                  return (
                    <div
                      key={dropDate}
                      className="flex flex-col break-inside-avoid shadow-sm border border-slate-100 rounded-3xl p-1 bg-white"
                    >
                      <span className="text-[11px] font-black text-slate-400 uppercase tracking-widest mb-2 mt-3 text-center">
                        TRADE OPTION #{optionIdx + 1}
                      </span>
                      <div className="flex flex-col gap-4 border border-slate-200/50 p-4 rounded-[20px] bg-slate-50/50">
                        <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 relative overflow-hidden shadow-sm">
                          <div className="absolute top-0 right-0 bottom-0 w-[4px] bg-swa-red"></div>
                          <div className="text-[12px] font-extrabold text-slate-500 uppercase tracking-widest mb-4 flex items-center gap-2">
                            <ArrowRight className="w-4 h-4 text-swa-red" /> I am
                            giving away
                          </div>
                          <div className="flex items-center justify-between">
                            <div className="flex flex-col">
                              <span className="text-[24px] font-black text-slate-800 mb-1">
                                {dropDate.split(" ")[0]}
                              </span>
                              <span className="text-[14px] font-black text-slate-400 uppercase tracking-wider">
                                {activeUserName}
                              </span>
                            </div>
                            <div className="flex flex-col items-end gap-2 pr-6">
                              <ShiftPill
                                info={optionsForDrop[0].myShiftInfo}
                                getShiftColor={getShiftColor}
                                size="lg"
                                followsMid={isAmFollowingMid(me, dropDate, dates)}
                                role={optionsForDrop[0].myShift?.role}
                                isOvertime={isOvertimeShift(optionsForDrop[0].myShift)}
                              />
                              {optionsForDrop[0].droppedHoliday && (
                                <span className="inline-flex items-center gap-1 text-[12px] font-bold text-swa-red bg-red-50 rounded px-2 py-0.5 border border-red-200 uppercase tracking-wider">
                                  <BadgeDollarSign className="w-3.5 h-3.5 text-swa-red" />{" "}
                                  Holiday Pay
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col gap-2">
                            <span className="text-[11px] font-black text-slate-400 uppercase tracking-wider">
                              {activePartnerForCopy.name.split(",")[1]?.trim() || activePartnerForCopy.name}
                              's Connection Context (If they take my shift):
                            </span>
                            <div className="flex flex-col gap-1.5 text-[11px] font-mono whitespace-nowrap bg-slate-100/70 border border-slate-200 p-3 rounded-lg shadow-sm">
                              <div className="flex gap-2 items-center">
                                <span className="text-slate-400 w-12 text-right uppercase tracking-[0.05em] text-[9px] font-sans font-extrabold text-slate-500">Prev</span> 
                                <span className={optionsForDrop[0].partnerPrevDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700 font-bold"}>
                                  {optionsForDrop[0].partnerPrevDayInfo}
                                </span>
                              </div>

                              {isAmFollowingMidText(optionsForDrop?.[0]?.partnerPrevDayInfo, optionsForDrop?.[0]?.myShiftInfo) && (
                                <div className="flex items-center gap-1 my-0.5">
                                  <div className="h-px bg-red-400 w-2" />
                                  <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1 animate-pulse">
                                    🚨 MID→AM Short sleep
                                  </span>
                                  <div className="h-px bg-red-400 flex-grow" />
                                </div>
                              )}

                              {optionsForDrop[0].partnerPrevRestHours !== undefined && isShortback(optionsForDrop[0].partnerPrevDayInfo, optionsForDrop[0].myShiftInfo, optionsForDrop[0].partnerPrevRestHours) && (
                                <div className="flex items-center gap-1 my-0.5" id="screenshot-partner-prev-sb">
                                  <div className="h-px bg-red-400 w-2" />
                                  <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1">
                                    🚨 Short Back ({optionsForDrop[0].partnerPrevRestHours}h rest)
                                  </span>
                                  <div className="h-px bg-red-400 flex-grow" />
                                </div>
                              )}

                              <div className="flex gap-2 items-center">
                                <span className="text-swa-blue w-12 text-right uppercase tracking-[0.05em] text-[8px] font-sans font-bold">Pickup</span> 
                                <div className="flex gap-1.5 items-center">
                                  <span className="text-swa-blue-dark font-extrabold font-sans text-[12px] bg-swa-blue-light/50 px-2 rounded-md py-0.5">{optionsForDrop[0].myShiftInfo}</span>
                                  {optionsForDrop[0].partnerDropDayInfo !== 'OFF' && <span className="text-slate-400 line-through text-[10px]">({optionsForDrop[0].partnerDropDayInfo})</span>}
                                </div>
                              </div>

                              {isAmFollowingMidText(optionsForDrop?.[0]?.myShiftInfo, optionsForDrop?.[0]?.partnerNextDayInfo) && (
                                <div className="flex items-center gap-1 my-0.5">
                                  <div className="h-px bg-red-400 w-2" />
                                  <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1 animate-pulse">
                                    🚨 MID→AM Short sleep
                                  </span>
                                  <div className="h-px bg-red-400 flex-grow" />
                                </div>
                              )}

                              {optionsForDrop[0].partnerNextRestHours !== undefined && isShortback(optionsForDrop[0].myShiftInfo, optionsForDrop[0].partnerNextDayInfo, optionsForDrop[0].partnerNextRestHours) && (
                                <div className="flex items-center gap-1 my-0.5" id="screenshot-partner-next-sb">
                                  <div className="h-px bg-red-400 w-2" />
                                  <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1">
                                    🚨 Short Back ({optionsForDrop[0].partnerNextRestHours}h rest)
                                  </span>
                                  <div className="h-px bg-red-400 flex-grow" />
                                </div>
                              )}

                              <div className="flex gap-2 items-center">
                                <span className="text-slate-400 w-12 text-right uppercase tracking-[0.05em] text-[9px] font-sans font-extrabold text-slate-500">Next</span> 
                                <span className={optionsForDrop[0].partnerNextDayInfo.includes('Short') ? "text-swa-red bg-red-50 text-[11px] px-1.5 rounded font-bold" : optionsForDrop[0].partnerNextDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700 font-bold"}>
                                  {optionsForDrop[0].partnerNextDayInfo}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="flex justify-center -my-3.5 relative z-10 w-full px-4">
                          <div className="bg-white border text-slate-400 border-slate-200 rounded-full p-2 shadow-sm">
                            <ArrowRightLeft className="w-5 h-5 opacity-50" />
                          </div>
                        </div>

                        <div className="bg-yellow-50/50 rounded-xl p-5 border border-green-100 relative overflow-hidden shadow-sm">
                          <div className="absolute top-0 right-0 bottom-0 w-[4px] bg-swa-yellow"></div>
                          <div className="text-[12px] font-extrabold text-green-700 uppercase tracking-widest mb-4 flex items-center gap-2 border-b border-green-100/60 pb-3">
                            <ArrowLeft className="w-4 h-4 text-yellow-600" /> I
                            can pick up from you{" "}
                            <span className="font-semibold text-green-700 bg-green-100/80 border border-green-200 px-1.5 py-0.5 rounded ml-2">
                              ({optionsForDrop.length} Option
                              {optionsForDrop.length > 1 ? "s" : ""})
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-3 mt-4">
                            {optionsForDrop.map((t, idx) => (
                              <div
                                key={idx}
                                className="bg-white border border-green-200/60 rounded-xl p-4 flex flex-col items-start gap-3 shadow-[0_1px_2px_rgba(0,0,0,0.02)] w-full"
                              >
                                <div className="flex justify-between items-center w-full">
                                  <span className="text-[18px] font-black text-yellow-900 leading-none">
                                    {(t.returnDate || t.date).split(" ")[0]}
                                  </span>
                                  {t.pickedUpHoliday && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-green-700 bg-green-100 rounded px-1.5 py-0.5 border border-green-200 uppercase tracking-wider">
                                      <BadgeDollarSign className="w-3 h-3 text-swa-yellow" /> Holiday
                                    </span>
                                  )}
                                </div>

                                <div className="w-full flex items-center justify-between">
                                  <ShiftPill
                                    info={t.theirShiftInfo}
                                    getShiftColor={getShiftColor}
                                    size="lg"
                                    role={t.theirShift?.role}
                                    isOvertime={isOvertimeShift(t.theirShift)}
                                  />
                                </div>

                                <div className="flex flex-col gap-1 text-[9px] font-mono whitespace-nowrap bg-slate-50 border border-slate-200/60 p-2 rounded-lg w-full">
                                  <div className="flex gap-2 items-center">
                                    <span className="text-slate-400 w-10 text-right uppercase tracking-[0.05em] text-[7px] font-sans font-extrabold pb-0.5">Prev</span> 
                                    <span className={t.myPrevDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700 font-bold"}>{t.myPrevDayInfo}</span>
                                  </div>

                                  {isAmFollowingMidText(t.myPrevDayInfo, t.theirShiftInfo) && (
                                    <div className="flex items-center gap-1 my-0.5">
                                      <div className="h-px bg-red-400 w-1" />
                                      <span className="text-[7.5px] font-black text-white bg-swa-red border border-red-600 px-1 py-0.25 rounded font-sans uppercase tracking-[0.05em] shrink-0 animate-pulse">
                                        🚨 MID→AM Short sleep
                                      </span>
                                      <div className="h-px bg-red-400 flex-grow" />
                                    </div>
                                  )}

                                  {t.myPrevRestHours !== undefined && isShortback(t.myPrevDayInfo, t.theirShiftInfo, t.myPrevRestHours) && (
                                    <div className="flex items-center gap-1 my-0.5" id={`screen-opt-my-prev-sb-${idx}`}>
                                      <div className="h-px bg-red-400 w-1" />
                                      <span className="text-[7.5px] font-black text-white bg-swa-red border border-red-600 px-1 py-0.25 rounded font-sans uppercase tracking-[0.05em] shrink-0">
                                        🚨 Short Back ({t.myPrevRestHours}h)
                                      </span>
                                      <div className="h-px bg-red-400 flex-grow" />
                                    </div>
                                  )}

                                  <div className="flex gap-2 items-center">
                                    <span className="text-swa-blue w-10 text-right uppercase tracking-[0.05em] text-[7px] font-sans font-bold">Pickup</span> 
                                    <div className="flex gap-1 items-center">
                                      <span className="text-swa-blue-dark font-extrabold font-sans text-[10.5px] bg-swa-blue-light/50 px-1 rounded">{t.theirShiftInfo}</span>
                                      {t.myDropDayInfo !== 'OFF' && <span className="text-slate-400 line-through text-[8px]">({t.myDropDayInfo})</span>}
                                    </div>
                                  </div>

                                  {isAmFollowingMidText(t.theirShiftInfo, t.myNextDayInfo || 'OFF') && (
                                    <div className="flex items-center gap-1 my-0.5">
                                      <div className="h-px bg-red-400 w-1" />
                                      <span className="text-[7.5px] font-black text-white bg-swa-red border border-red-600 px-1 py-0.25 rounded font-sans uppercase tracking-[0.05em] shrink-0 animate-pulse">
                                        🚨 MID→AM Short sleep
                                      </span>
                                      <div className="h-px bg-red-400 flex-grow" />
                                    </div>
                                  )}

                                  {t.myNextRestHours !== undefined && isShortback(t.theirShiftInfo, t.myNextDayInfo || 'OFF', t.myNextRestHours) && (
                                    <div className="flex items-center gap-1 my-0.5" id={`screen-opt-my-next-sb-${idx}`}>
                                      <div className="h-px bg-red-400 w-1" />
                                      <span className="text-[7.5px] font-black text-white bg-swa-red border border-red-600 px-1 py-0.25 rounded font-sans uppercase tracking-[0.05em] shrink-0">
                                        🚨 Short Back ({t.myNextRestHours}h)
                                      </span>
                                      <div className="h-px bg-red-400 flex-grow" />
                                    </div>
                                  )}

                                  <div className="flex gap-2 items-center">
                                    <span className="text-slate-400 w-10 text-right uppercase tracking-[0.05em] text-[7px] font-sans font-extrabold">Next</span> 
                                    <span className={t.myNextDayInfo && t.myNextDayInfo.includes('Short') ? "text-swa-red bg-red-50 text-[9px] px-1 rounded font-bold" : t.myNextDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700 font-bold"}>
                                      {t.myNextDayInfo || 'OFF'}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}
        {activeTradeForCopy && (
          <div
            ref={copyCardRef}
            className="bg-white p-8 w-[600px] font-sans border border-slate-200 rounded-2xl shadow-sm"
          >
            <div className="flex items-center justify-between border-b-2 border-slate-100 pb-5 mb-6">
              <div className="flex items-center gap-3.5">
                <img
                  src={appEmblemIcon}
                  alt="Shift Trading Optimizer"
                  className="w-11 h-11 rounded-xl border border-slate-200 shadow-xs object-cover shrink-0"
                />
                <div className="flex flex-col gap-1">
                  <h2 className="text-xl font-black text-slate-800 tracking-tight">
                    Shift Trade Proposal
                  </h2>
                  <p className="text-sm font-semibold text-slate-500">
                    from {activeUserName.split(",")[1]?.trim() || activeUserName}
                  </p>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <span className="px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-widest text-swa-blue-dark bg-swa-blue-light border border-swa-blue-light rounded-lg">
                  {activeTradeForCopy.type.toUpperCase()}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-4">
              <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 bottom-0 w-[4px] bg-swa-red"></div>
                <div className="text-[12px] font-extrabold text-slate-500 uppercase tracking-widest mb-4 flex items-center gap-2">
                  <ArrowRight className="w-4 h-4 text-swa-red" /> I am giving
                  away
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="text-[24px] font-black text-slate-800 mb-1">
                      {activeTradeForCopy.date.split(" ")[0]}
                    </span>
                    <span className="text-[14px] font-black text-slate-400 uppercase tracking-wider">
                      {activeUserName}
                    </span>
                  </div>
                  <div className="flex flex-col items-end gap-2 pr-6">
                    <ShiftPill
                      info={activeTradeForCopy.myShiftInfo}
                      getShiftColor={getShiftColor}
                      size="xl"
                      followsMid={isAmFollowingMid(me, activeTradeForCopy.date, dates)}
                      role={activeTradeForCopy.myShift?.role}
                      isOvertime={isOvertimeShift(activeTradeForCopy.myShift)}
                    />
                    {activeTradeForCopy.droppedHoliday && (
                      <span className="inline-flex items-center gap-1 text-[12px] font-bold text-swa-red bg-red-50 rounded px-2 py-0.5 border border-red-200 uppercase tracking-wider">
                        <BadgeDollarSign className="w-3.5 h-3.5 text-swa-red" />{" "}
                        Holiday Pay
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-4 pt-4 border-t border-slate-200/80 flex flex-col gap-2">
                  <span className="text-[11px] font-black text-slate-400 uppercase tracking-wider">
                    {activeTradeForCopy.partnerName.split(",")[1]?.trim() || activeTradeForCopy.partnerName}
                    's Connection Context (If they take my shift):
                  </span>
                  <div className="flex flex-col gap-1.5 text-[11px] font-mono whitespace-nowrap bg-white border border-slate-200 p-3 rounded-lg shadow-sm">
                    <div className="flex gap-2 items-center">
                      <span className="text-slate-400 w-12 text-right uppercase tracking-[0.05em] text-[9px] font-sans font-extrabold pb-0.5">Prev</span> 
                      <span className={activeTradeForCopy.partnerPrevDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700 font-bold"}>
                        {activeTradeForCopy.partnerPrevDayInfo}
                      </span>
                    </div>

                    {isAmFollowingMidText(activeTradeForCopy.partnerPrevDayInfo, activeTradeForCopy.myShiftInfo) && (
                      <div className="flex items-center gap-1 my-0.5">
                        <div className="h-px bg-red-400 w-2" />
                        <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1 animate-pulse">
                          🚨 MID→AM Short sleep
                        </span>
                        <div className="h-px bg-red-400 flex-grow" />
                      </div>
                    )}

                    {activeTradeForCopy.partnerPrevRestHours !== undefined && isShortback(activeTradeForCopy.partnerPrevDayInfo, activeTradeForCopy.myShiftInfo, activeTradeForCopy.partnerPrevRestHours) && (
                      <div className="flex items-center gap-1 my-0.5" id="proposal-partner-prev-sb">
                        <div className="h-px bg-red-400 w-2" />
                        <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1">
                          🚨 Short Back ({activeTradeForCopy.partnerPrevRestHours}h rest)
                        </span>
                        <div className="h-px bg-red-400 flex-grow" />
                      </div>
                    )}

                    <div className="flex gap-2 items-center">
                      <span className="text-swa-blue w-12 text-right uppercase tracking-[0.05em] text-[8px] font-sans font-bold">Pickup</span> 
                      <div className="flex gap-1.5 items-center">
                        <span className="text-swa-blue-dark font-extrabold font-sans text-[12px] bg-swa-blue-light/50 px-2 rounded-md py-0.5">{activeTradeForCopy.myShiftInfo}</span>
                        {activeTradeForCopy.partnerDropDayInfo !== 'OFF' && <span className="text-slate-400 line-through text-[10px]">({activeTradeForCopy.partnerDropDayInfo})</span>}
                      </div>
                    </div>

                    {isAmFollowingMidText(activeTradeForCopy.myShiftInfo, activeTradeForCopy.partnerNextDayInfo) && (
                      <div className="flex items-center gap-1 my-0.5">
                        <div className="h-px bg-red-400 w-2" />
                        <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1 animate-pulse">
                          🚨 MID→AM Short sleep
                        </span>
                        <div className="h-px bg-red-400 flex-grow" />
                      </div>
                    )}

                    {activeTradeForCopy.partnerNextRestHours !== undefined && isShortback(activeTradeForCopy.myShiftInfo, activeTradeForCopy.partnerNextDayInfo, activeTradeForCopy.partnerNextRestHours) && (
                      <div className="flex items-center gap-1 my-0.5" id="proposal-partner-next-sb">
                        <div className="h-px bg-red-400 w-2" />
                        <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1">
                          🚨 Short Back ({activeTradeForCopy.partnerNextRestHours}h rest)
                        </span>
                        <div className="h-px bg-red-400 flex-grow" />
                      </div>
                    )}

                    <div className="flex gap-2 items-center">
                      <span className="text-slate-400 w-12 text-right uppercase tracking-[0.05em] text-[9px] font-sans font-extrabold">Next</span> 
                      <span className={activeTradeForCopy.partnerNextDayInfo.includes('Short') ? "text-swa-red bg-red-50 text-[11px] px-1.5 rounded font-bold" : activeTradeForCopy.partnerNextDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700 font-bold"}>
                        {activeTradeForCopy.partnerNextDayInfo}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-center -my-3.5 relative z-10 w-full px-4">
                <div className="bg-white border text-slate-400 border-slate-200 rounded-full p-2.5 shadow-sm">
                  <ArrowRightLeft className="w-5 h-5 opacity-50" />
                </div>
              </div>

              <div className="bg-yellow-50/50 rounded-xl p-6 border border-green-100 relative overflow-hidden shadow-sm">
                <div className="absolute top-0 right-0 bottom-0 w-[4px] bg-swa-yellow"></div>
                <div className="text-[12px] font-extrabold text-green-700 uppercase tracking-widest mb-4 flex items-center gap-2">
                  <ArrowLeft className="w-4 h-4 text-yellow-600" /> I can pick
                  up from you
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="text-[24px] font-black text-yellow-900 mb-1">
                      {
                        (
                          activeTradeForCopy.returnDate ||
                          activeTradeForCopy.date
                        ).split(" ")[0]
                      }
                    </span>
                    <span className="text-[14px] font-black text-green-700/60 uppercase tracking-wider">
                      {activeTradeForCopy.partnerName}
                    </span>
                  </div>
                  <div className="flex flex-col items-end gap-2 pr-6">
                    <ShiftPill
                      info={activeTradeForCopy.theirShiftInfo}
                      getShiftColor={getShiftColor}
                      size="xl"
                      role={activeTradeForCopy.theirShift?.role}
                      isOvertime={isOvertimeShift(activeTradeForCopy.theirShift)}
                    />
                    {activeTradeForCopy.pickedUpHoliday && (
                      <span className="inline-flex items-center gap-1 text-[12px] font-bold text-green-700 bg-green-100 rounded px-2 py-0.5 border border-green-200 uppercase tracking-wider">
                        <BadgeDollarSign className="w-3.5 h-3.5 text-swa-yellow" />{" "}
                        Holiday Pay
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-3 mt-4 pt-3 border-t border-slate-200/50">
                  <span className="text-[11px] font-black text-slate-400 uppercase tracking-wider">
                    My Connection Context (If I take your shift):
                  </span>
                  <div className="flex flex-col gap-1.5 text-[11px] font-mono whitespace-nowrap bg-white border border-slate-200 p-3 rounded-lg shadow-sm">
                    <div className="flex gap-2 items-center">
                      <span className="text-slate-400 w-12 text-right uppercase tracking-[0.05em] text-[9px] font-sans font-extrabold">Prev</span> 
                      <span className={activeTradeForCopy.myPrevDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700 font-bold"}>
                        {activeTradeForCopy.myPrevDayInfo}
                      </span>
                    </div>

                    {isAmFollowingMidText(activeTradeForCopy.myPrevDayInfo, activeTradeForCopy.theirShiftInfo) && (
                      <div className="flex items-center gap-1 my-0.5">
                        <div className="h-px bg-red-400 w-2" />
                        <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1 animate-pulse">
                          🚨 MID→AM Short sleep
                        </span>
                        <div className="h-px bg-red-400 flex-grow" />
                      </div>
                    )}

                    {activeTradeForCopy.myPrevRestHours !== undefined && isShortback(activeTradeForCopy.myPrevDayInfo, activeTradeForCopy.theirShiftInfo, activeTradeForCopy.myPrevRestHours) && (
                      <div className="flex items-center gap-1 my-0.5" id="proposal-my-prev-sb">
                        <div className="h-px bg-red-400 w-2" />
                        <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1">
                          🚨 Short Back ({activeTradeForCopy.myPrevRestHours}h rest)
                        </span>
                        <div className="h-px bg-red-400 flex-grow" />
                      </div>
                    )}

                    <div className="flex gap-2 items-center">
                      <span className="text-swa-blue w-12 text-right uppercase tracking-[0.05em] text-[8px] font-sans font-bold">Pickup</span> 
                      <div className="flex gap-1.5 items-center">
                        <span className="text-swa-blue-dark font-extrabold font-sans text-[12px] bg-swa-blue-light/50 px-2 rounded-md py-0.5">{activeTradeForCopy.theirShiftInfo}</span>
                        {activeTradeForCopy.myDropDayInfo !== 'OFF' && <span className="text-slate-400 line-through text-[10px]">({activeTradeForCopy.myDropDayInfo})</span>}
                      </div>
                    </div>

                    {isAmFollowingMidText(activeTradeForCopy.theirShiftInfo, activeTradeForCopy.myNextDayInfo || 'OFF') && (
                      <div className="flex items-center gap-1 my-0.5">
                        <div className="h-px bg-red-400 w-2" />
                        <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1 animate-pulse">
                          🚨 MID→AM Short sleep
                        </span>
                        <div className="h-px bg-red-400 flex-grow" />
                      </div>
                    )}

                    {activeTradeForCopy.myNextRestHours !== undefined && isShortback(activeTradeForCopy.theirShiftInfo, activeTradeForCopy.myNextDayInfo || 'OFF', activeTradeForCopy.myNextRestHours) && (
                      <div className="flex items-center gap-1 my-0.5" id="proposal-my-next-sb">
                        <div className="h-px bg-red-400 w-2" />
                        <span className="text-[9px] font-extrabold text-white bg-swa-red border border-red-600 px-2 py-0.5 rounded shadow-sm font-sans uppercase tracking-[0.05em] flex items-center gap-1">
                          🚨 Short Back ({activeTradeForCopy.myNextRestHours}h rest)
                        </span>
                        <div className="h-px bg-red-400 flex-grow" />
                      </div>
                    )}

                    <div className="flex gap-2 items-center">
                      <span className="text-slate-400 w-12 text-right uppercase tracking-[0.05em] text-[9px] font-sans font-extrabold">Next</span> 
                      <span className={activeTradeForCopy.myNextDayInfo && activeTradeForCopy.myNextDayInfo.includes('Short') ? "text-swa-red bg-red-50 text-[11px] px-1.5 rounded font-bold" : activeTradeForCopy.myNextDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700 font-bold"}>
                        {activeTradeForCopy.myNextDayInfo || 'OFF'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Header / Nav */}
      <header className="glass-header relative md:sticky text-white px-3 sm:px-6 min-h-[64px] py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 top-0 z-30 shrink-0">
        <div className="flex items-center gap-3 shrink-0">
          <div className="w-10 h-10 rounded-xl bg-white p-0.5 shadow-sm ring-1 ring-white/40 overflow-hidden shrink-0">
            <img
              src={appEmblemIcon}
              alt="Shift Trading Optimizer icon"
              className="w-full h-full object-cover rounded-[10px]"
            />
          </div>
          <div className="flex flex-col leading-tight">
            <h1 className="text-base sm:text-lg font-extrabold tracking-tight whitespace-nowrap">
              Shift Trading{" "}
              <span className="text-swa-yellow tracking-wide uppercase">
                Optimizer
              </span>
            </h1>
            <span className="hidden lg:block text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-100/90 whitespace-nowrap">
              Crew Scheduling Trade &amp; Shift Optimizer
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-sm">
          {employees.length > 0 && (
            <div className="flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-white/10 border border-white/20">
              <div className="w-7 h-7 rounded-full bg-gradient-to-b from-swa-yellow to-amber-500 text-swa-blue-dark flex items-center justify-center font-black text-[11px] uppercase tracking-wider shadow-sm">
                {activeUserName.slice(0, 2)}
              </div>
              <select
                value={activeUserName}
                onChange={(e) => setActiveUserName(e.target.value)}
                className="bg-transparent border-none text-white focus:outline-none font-medium text-[13px] cursor-pointer"
              >
                {employees.map((e) => (
                  <option
                    key={e.name}
                    value={e.name}
                    className="text-slate-900"
                  >
                    {e.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {employees.length > 0 && (
            <>
              {actionHistory.length > 0 && (
                <button
                  onClick={handleGlobalUndo}
                  className="flex items-center gap-2 bg-slate-200 hover:bg-slate-300 px-4 py-2 rounded-lg text-slate-700 font-semibold text-[13px] transition-colors"
                  title="Undo Last Trade Action"
                >
                  <Undo2 className="w-4 h-4" />
                  <span className="hidden md:inline">Undo</span>
                </button>
              )}
              <button
                onClick={() => {
                  setRawGrids([]);
                  setShiftOverrides({});
                  setOvertimeOverrides({});
                  setDesiredDaysOffMap({});
                  setDesiredWorkDaysMap({});
                  setProtectedDaysMap({});
                  setDoubleShiftGiveAwayMap({});
                  setActiveUserName("");
                  setProcessedTradeIds(new Set());
                  setUpdatedCalendarTradeIds(new Set());
                  setActionHistory([]);
                  setIsOptimizeFiltered(false);
                  setOptimizedPartners([]);
                  setRecommendEmployeeFilter(null);
                  setSelectedDayToTrade(null);
                  setCurrentCloudSessionId(null);
                  setCurrentCloudSessionLabel("");
                  lastSavedWorkspaceSnapshotRef.current = "";
                }}
                className="flex items-center gap-2 bg-slate-700 hover:bg-swa-red px-4 py-2 rounded-lg text-white font-semibold text-[13px] transition-colors"
                title="Clear All Data"
              >
                <Trash2 className="w-4 h-4" />
                <span className="hidden md:inline">Clear All</span>
              </button>
            </>
          )}

          <a
            href="/api/download-html"
            download
            className="btn-3d flex items-center gap-2 bg-gradient-to-b from-[#FFD25C] to-swa-yellow text-black px-4 py-2 rounded-lg font-bold text-[13px]"
            title="Download Standalone HTML"
          >
            <Download className="w-4 h-4" />
            <span className="hidden xl:inline">Export HTML</span>
          </a>

          <button
            type="button"
            onClick={() => openDirections("quickstart")}
            className="flex items-center gap-2 bg-white/15 hover:bg-white/25 text-white px-3.5 py-2 rounded-lg font-semibold text-[13px] transition-colors border border-white/25 whitespace-nowrap shrink-0 cursor-pointer"
            title="Open Step-by-Step Directions"
          >
            <BookOpen className="w-4 h-4 text-swa-yellow" />
            <span className="hidden sm:inline">Directions</span>
          </button>

          {authReady &&
            (authUser ? (
              <>
                {employees.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCloudError(null);
                      setCloudSuccess(null);
                      setShowAccountModal(true);
                    }}
                    className="btn-3d flex items-center gap-2 bg-gradient-to-b from-emerald-500 to-emerald-600 text-white px-3.5 py-2 rounded-lg font-semibold text-[13px] whitespace-nowrap shrink-0 cursor-pointer"
                    title="Save current schedule to your account"
                  >
                    <CloudUpload className="w-4 h-4" />
                    <span className="hidden lg:inline">Save to Cloud</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setCloudError(null);
                    setCloudSuccess(null);
                    setShowAccountModal(true);
                  }}
                  className="flex items-center gap-2 bg-white text-slate-800 hover:bg-slate-100 px-3 py-1.5 rounded-lg font-semibold text-[13px] transition-colors border border-white/40 whitespace-nowrap shrink-0 cursor-pointer"
                  title={`Signed in as ${authUser.email || authUser.displayName}`}
                >
                  {authUser.photoURL ? (
                    <img
                      src={authUser.photoURL}
                      alt={authUser.displayName || "Account"}
                      className="w-5 h-5 rounded-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <Cloud className="w-4 h-4 text-swa-blue" />
                  )}
                  <span className="hidden sm:inline max-w-[110px] truncate">
                    {authUser.displayName?.split(" ")[0] || "Account"}
                  </span>
                  {savedSessions.length > 0 && (
                    <span className="text-[11px] font-bold bg-swa-blue-light text-swa-blue-dark px-1.5 py-0.5 rounded tabular-nums">
                      {savedSessions.length}
                    </span>
                  )}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={isSigningIn}
                onClick={handleGoogleSignIn}
                className="flex items-center gap-2 bg-white/10 hover:bg-white/20 disabled:opacity-60 text-white border border-white/30 px-3.5 py-2 rounded-lg font-semibold text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Sign in with Google to save your preferences and schedules"
              >
                {isSigningIn ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">Sign In</span>
              </button>
            ))}

          <button
            onClick={handleOpenImport}
            aria-label="Import Data"
            title="Import Data"
            className="btn-3d flex items-center gap-2 bg-white text-swa-blue-dark px-4 py-2 rounded-lg font-bold text-[13px] whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span className="hidden sm:inline">Import Data</span>
          </button>
        </div>
      </header>

      <main className="w-full flex-grow flex flex-col p-4 sm:p-6 gap-5 sm:gap-6 mx-auto max-w-[1240px]">
        {employees.length === 0 ? (
          <div className="flex-grow flex flex-col items-center gap-8 h-full pb-4">
            {/* Hero: copy + live 3D scene */}
            <section className="w-full grid grid-cols-1 lg:grid-cols-[1fr_1.1fr] gap-6 lg:gap-10 items-center">
              <div className="order-2 lg:order-1 text-center lg:text-left rise-in">
                <span className="inline-flex items-center gap-2 rounded-full bg-white/80 border border-swa-blue/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-swa-blue shadow-xs">
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Crew scheduling trade optimizer
                </span>
                <h2 className="mt-4 text-3xl sm:text-4xl lg:text-[2.75rem] font-extrabold tracking-tight leading-[1.08] text-slate-900">
                  Find safe shift trades{" "}
                  <span className="hero-title">in seconds.</span>
                </h2>
                <p className="mt-4 text-slate-600 text-[15px] leading-relaxed max-w-xl mx-auto lg:mx-0">
                  Import today&apos;s <strong className="text-slate-800">RosterApps Clean Calendar</strong> Excel export to parse shifts, analyze eligibility, and find safe trade opportunities.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center lg:justify-start gap-3">
                  <button
                    onClick={handleOpenImport}
                    className="btn-3d px-6 py-3 bg-gradient-to-b from-[#3b5bd6] to-swa-blue text-white font-bold text-sm rounded-xl flex items-center gap-2 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-5 h-5" />
                    Import Schedule
                  </button>
                  {authReady && !authUser && (
                    <button
                      type="button"
                      disabled={isSigningIn}
                      onClick={handleGoogleSignIn}
                      className="px-5 py-3 bg-white hover:bg-slate-50 text-swa-blue-dark border border-swa-blue/25 font-semibold text-sm rounded-xl shadow-sm transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isSigningIn ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <LogIn className="w-4 h-4" />
                      )}
                      Sign In to Save Data
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openDirections("quickstart")}
                    className="px-5 py-3 bg-white/70 hover:bg-white text-slate-700 border border-slate-300 font-semibold text-sm rounded-xl shadow-sm transition-colors flex items-center gap-2 cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4 text-swa-blue" />
                    Full Directions
                  </button>
                </div>
                <ul className="mt-6 flex flex-wrap justify-center lg:justify-start gap-x-5 gap-y-2 text-[12px] font-semibold text-slate-600">
                  <li className="flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4 text-emerald-600" />
                    Rest &amp; shortback checks
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Shield className="w-4 h-4 text-swa-blue" />
                    Protected days respected
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Download className="w-4 h-4 text-amber-600" />
                    Works offline via Export HTML
                  </li>
                </ul>
              </div>

              <div className="order-1 lg:order-2 hero-stage h-[280px] sm:h-[360px] lg:h-[440px] rise-in rise-in-2">
                <Hero3D
                  className="absolute inset-0 cursor-grab"
                  fallback={
                    <img
                      src={shiftTradingBanner}
                      alt="Shift Trading Optimizer — Crew Scheduling Trade & Shift Optimizer"
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  }
                />
                <div className="pointer-events-none absolute left-4 bottom-4 flex items-center gap-2 rounded-full bg-white/75 backdrop-blur-sm border border-white px-3 py-1.5 text-[11px] font-bold text-swa-blue-dark shadow-sm">
                  <span className="relative flex w-2 h-2">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                    <span className="relative inline-flex w-2 h-2 rounded-full bg-emerald-500" />
                  </span>
                  Shifts trading places, live
                </div>
              </div>
            </section>

            {/* 4-Step Visual Quick Start Strip */}
            <section className="w-full" aria-labelledby="how-it-works-heading">
              <h3 id="how-it-works-heading" className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-500 mb-3 text-center lg:text-left">
                How it works
              </h3>
              <ol className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-left">
                {[
                  {
                    icon: FileSpreadsheet,
                    tint: "from-[#3b5bd6] to-swa-blue",
                    title: "Export RosterApps",
                    body: (
                      <>Run <strong>Clean Calendar</strong> and choose <strong>Export with Excel</strong>.</>
                    ),
                  },
                  {
                    icon: Upload,
                    tint: "from-emerald-500 to-emerald-600",
                    title: "Upload & Pick Name",
                    body: (
                      <>Click <strong>Import Schedule</strong> above, then select your name in the top bar.</>
                    ),
                  },
                  {
                    icon: CalendarRange,
                    tint: "from-violet-500 to-violet-600",
                    title: "Click Days Off",
                    body: <>Click any work day on your calendar to see every eligible coworker trade.</>,
                  },
                  {
                    icon: Copy,
                    tint: "from-amber-400 to-amber-500",
                    title: "Copy & Send",
                    body: (
                      <>Hit <strong>Process Trade</strong> to copy a trade card, then <strong>Move Days</strong> when confirmed.</>
                    ),
                  },
                ].map((step, i) => (
                  <TiltCard
                    as="li"
                    key={step.title}
                    className={`surface-3d rounded-2xl p-4 rise-in rise-in-${Math.min(i + 1, 4)}`}
                  >
                    <div className="flex items-center gap-3 mb-2">
                      <span
                        className={`pop-z relative w-10 h-10 rounded-xl bg-gradient-to-b ${step.tint} text-white flex items-center justify-center shrink-0 shadow-md ring-1 ring-white/40`}
                      >
                        <step.icon className="w-5 h-5" />
                        <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-white text-swa-blue-dark text-[10px] font-black flex items-center justify-center shadow ring-1 ring-slate-200">
                          {i + 1}
                        </span>
                      </span>
                      <span className="text-sm font-bold text-slate-900">{step.title}</span>
                    </div>
                    <p className="text-[12px] text-slate-600 leading-relaxed">{step.body}</p>
                  </TiltCard>
                ))}
              </ol>
            </section>

            {cloudError && (
              <p className="mt-4 text-xs text-swa-red font-medium max-w-md">
                {cloudError}
              </p>
            )}

            {authUser && (
              <div className="mt-8 w-full max-w-lg text-left bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <Cloud className="w-4 h-4 text-swa-blue" />
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      Your Saved Schedules
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCloudError(null);
                      setCloudSuccess(null);
                      setShowAccountModal(true);
                    }}
                    className="text-xs font-semibold text-swa-blue hover:text-swa-blue-dark cursor-pointer"
                  >
                    Manage Account
                  </button>
                </div>

                {isLoadingSessions ? (
                  <div className="flex items-center justify-center py-4 text-xs text-slate-500 gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading your saved schedules...
                  </div>
                ) : savedSessions.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Signed in as{" "}
                    <strong className="text-slate-700">
                      {authUser.displayName || authUser.email}
                    </strong>
                    . Your protection settings sync automatically—import a schedule and click{" "}
                    <strong className="text-slate-700">Save to Cloud</strong> to keep it here.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {savedSessions.slice(0, 4).map((s) => (
                      <div
                        key={s.id}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-800 truncate">
                            {s.label}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {s.employeeCount} crew &bull; {s.dateCount} days
                            {s.updatedAtMs
                              ? ` · Saved ${new Date(s.updatedAtMs).toLocaleString("en-US", {
                                  month: "short",
                                  day: "numeric",
                                  hour: "numeric",
                                  minute: "2-digit",
                                })}`
                              : ""}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleLoadCloudSession(s.id)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-swa-blue hover:bg-swa-blue-dark text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          Load
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Quick Start Directions Bar */}
            {showQuickGuide && (
              <section className="surface-3d rise-in rounded-2xl px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 text-xs text-slate-600">
                  <span className="font-bold text-swa-blue-dark whitespace-nowrap shrink-0 flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-swa-blue" />
                    Quick Start:
                  </span>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-relaxed">
                    <span>
                      <strong className="text-slate-900">1.</strong> Pick your name above
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span>
                      <strong className="text-slate-900">2.</strong> Click shift days you want off
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span>
                      <strong className="text-slate-900">3.</strong> Browse matches or click <strong className="text-slate-900">Auto-Optimize</strong>
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span>
                      <strong className="text-slate-900">4.</strong> Click <strong className="text-slate-900">Process Trade</strong> &amp; <strong className="text-slate-900">Move Days</strong>
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openDirections("quickstart")}
                    className="px-3 py-1.5 text-xs font-semibold text-swa-blue-dark bg-swa-blue-light/70 hover:bg-swa-blue-light rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Full Directions
                  </button>
                  <button
                    type="button"
                    onClick={handleDismissQuickGuide}
                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                    title="Hide Quick Start bar (always available via Directions in the top bar)"
                    aria-label="Hide Quick Start bar"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </section>
            )}

            {/* Controls Bar */}
            <section id="trade-proposals-section" className="surface-3d rounded-2xl h-auto grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 p-4 sm:p-5 gap-3 shrink-0 rise-in">
              <div className="control-group flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 tracking-wider uppercase">
                  Trade Mode
                </span>
                <select
                  value={outcomeFilter}
                  onChange={(e) => setOutcomeFilter(e.target.value as any)}
                  className="bg-slate-100 border border-slate-200 rounded text-[12px] font-semibold text-slate-900 px-2 py-1 outline-none cursor-pointer focus:ring-2 focus:ring-swa-blue focus:border-swa-blue transition-colors"
                >
                  <option value="All">All Eligible Swaps</option>
                  <option value="Direct Swap">Direct Swaps Only</option>
                  <option value="Cross-Day Swap">Cross-Day Swaps</option>
                </select>
              </div>
              <div className="control-group flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 tracking-wider uppercase">
                  Optimization Mode
                </span>
                <label className="text-[12px] font-semibold text-slate-900 flex items-center gap-2 cursor-pointer bg-slate-100 p-1 px-3 rounded-md">
                  <input
                    type="checkbox"
                    checked={allowDoubles}
                    onChange={(e) => setAllowDoubles(e.target.checked)}
                    className="rounded text-swa-blue focus:ring-swa-blue w-3.5 h-3.5"
                  />
                  Allow Doubles
                </label>
              </div>
              <div className="control-group flex flex-col gap-1.5 md:col-span-2">
                <span className="text-[11px] font-semibold text-slate-500 tracking-wider uppercase">
                  My Protections
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <label className={classNames(
                    "text-[11px] font-bold flex items-center gap-1.5 cursor-pointer p-1 px-2.5 rounded-md border transition-all shadow-sm select-none",
                    allowShortbacks 
                      ? "bg-red-50 border-red-300 text-red-900" 
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  )}>
                    <input
                      type="checkbox"
                      checked={allowShortbacks}
                      onChange={(e) => setAllowShortbacks(e.target.checked)}
                      className="rounded text-red-600 focus:ring-red-500 w-3.5 h-3.5"
                    />
                    <span>Allow Shortbacks</span>
                  </label>

                  <label className={classNames(
                    "text-[11px] font-bold flex items-center gap-1.5 cursor-pointer p-1 px-2.5 rounded-md border transition-all shadow-sm select-none",
                    allowSplitDaysOff 
                      ? "bg-amber-50 border-amber-300 text-amber-900" 
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  )}>
                    <input
                      type="checkbox"
                      checked={allowSplitDaysOff}
                      onChange={(e) => setAllowSplitDaysOff(e.target.checked)}
                      className="rounded text-amber-600 focus:ring-amber-500 w-3.5 h-3.5"
                    />
                    <span>Split Days Off</span>
                  </label>

                  <label className={classNames(
                    "text-[11px] font-bold flex items-center gap-1.5 cursor-pointer p-1 px-2.5 rounded-md border transition-all shadow-sm select-none",
                    protectTwoDaysOff 
                      ? "bg-yellow-50 border-yellow-300 text-yellow-950" 
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  )}>
                    <input
                      type="checkbox"
                      checked={protectTwoDaysOff}
                      onChange={(e) => setProtectTwoDaysOff(e.target.checked)}
                      className="rounded text-yellow-600 focus:ring-yellow-500 w-3.5 h-3.5"
                    />
                    <span>Protect 2 Days Off</span>
                  </label>

                  <label id="protect-single-days-off-opt" className={classNames(
                    "text-[11px] font-bold flex items-center gap-1.5 cursor-pointer p-1 px-2.5 rounded-md border transition-all shadow-sm select-none",
                    protectSingleDaysOff 
                      ? "bg-emerald-50 border-emerald-300 text-emerald-900" 
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  )}>
                    <input
                      type="checkbox"
                      checked={protectSingleDaysOff}
                      onChange={(e) => setProtectSingleDaysOff(e.target.checked)}
                      className="rounded text-emerald-600 focus:ring-emerald-500 w-3.5 h-3.5"
                    />
                    <span>Protect Single Days Off</span>
                  </label>

                  <label className={classNames(
                    "text-[11px] font-bold flex items-center gap-1.5 cursor-pointer p-1 px-2.5 rounded-md border transition-all shadow-sm select-none",
                    protectTradedDaysOff 
                      ? "bg-indigo-50 border-indigo-300 text-indigo-900" 
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  )}>
                    <input
                      type="checkbox"
                      checked={protectTradedDaysOff}
                      onChange={(e) => setProtectTradedDaysOff(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5"
                    />
                    <span>Protect Traded Days Off</span>
                  </label>
                </div>
              </div>

              <div className="control-group flex flex-col gap-1.5 md:col-span-2">
                <span className="text-[11px] font-semibold text-slate-500 tracking-wider uppercase flex items-center gap-1">
                  Coworker Protections
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <label className={classNames(
                    "text-[11px] font-bold flex items-center gap-1.5 cursor-pointer p-1 px-2.5 rounded-md border transition-all shadow-sm select-none",
                    coworkerAllowShortbacks 
                      ? "bg-red-50 border-red-300 text-red-900" 
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  )}>
                    <input
                      type="checkbox"
                      checked={coworkerAllowShortbacks}
                      onChange={(e) => setCoworkerAllowShortbacks(e.target.checked)}
                      className="rounded text-red-600 focus:ring-red-500 w-3.5 h-3.5"
                    />
                    <span>Allow Shortbacks</span>
                  </label>

                  <label className={classNames(
                    "text-[11px] font-bold flex items-center gap-1.5 cursor-pointer p-1 px-2.5 rounded-md border transition-all shadow-sm select-none",
                    coworkerAllowSplitDaysOff 
                      ? "bg-amber-50 border-amber-300 text-amber-900" 
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  )}>
                    <input
                      type="checkbox"
                      checked={coworkerAllowSplitDaysOff}
                      onChange={(e) => setCoworkerAllowSplitDaysOff(e.target.checked)}
                      className="rounded text-amber-600 focus:ring-amber-500 w-3.5 h-3.5"
                    />
                    <span>Split Days Off</span>
                  </label>

                  <label className={classNames(
                    "text-[11px] font-bold flex items-center gap-1.5 cursor-pointer p-1 px-2.5 rounded-md border transition-all shadow-sm select-none",
                    coworkerProtectTwoDaysOff 
                      ? "bg-yellow-50 border-yellow-300 text-yellow-950" 
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  )}>
                    <input
                      type="checkbox"
                      checked={coworkerProtectTwoDaysOff}
                      onChange={(e) => setCoworkerProtectTwoDaysOff(e.target.checked)}
                      className="rounded text-yellow-600 focus:ring-yellow-500 w-3.5 h-3.5"
                    />
                    <span>Protect 2 Days Off</span>
                  </label>

                  <label className={classNames(
                    "text-[11px] font-bold flex items-center gap-1.5 cursor-pointer p-1 px-2.5 rounded-md border transition-all shadow-sm select-none",
                    coworkerProtectSingleDaysOff 
                      ? "bg-emerald-50 border-emerald-300 text-emerald-900" 
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  )}>
                    <input
                      type="checkbox"
                      checked={coworkerProtectSingleDaysOff}
                      onChange={(e) => setCoworkerProtectSingleDaysOff(e.target.checked)}
                      className="rounded text-emerald-600 focus:ring-emerald-500 w-3.5 h-3.5"
                    />
                    <span>Protect Single Days Off</span>
                  </label>
                </div>
              </div>
              <div className="hidden"></div>
              <div className="control-group flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 tracking-wider uppercase">
                  Your Return Day Filters
                </span>
                <div className="flex items-center gap-2">
                  {(["AM", "PM", "MID"] as ShiftClass[]).map((type) => (
                    <label
                      key={type}
                      className={classNames(
                        "flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer transition-opacity",
                        !filters[type as keyof typeof filters] &&
                          "opacity-50 grayscale",
                        getShiftColor(type),
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={filters[type as keyof typeof filters]}
                        onChange={(e) =>
                          setFilters((prev) => ({
                            ...prev,
                            [type]: e.target.checked,
                          }))
                        }
                        className="rounded text-swa-blue focus:ring-swa-blue w-3 h-3 mix-blend-multiply"
                      />
                      {type}
                    </label>
                  ))}
                </div>
              </div>
              <div className="self-center justify-self-stretch md:justify-self-end flex items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-emerald-50 to-white border border-emerald-200 px-4 py-2.5 text-sm text-slate-600 font-medium whitespace-nowrap shadow-sm">
                Found{" "}
                <span className="text-xl font-extrabold text-emerald-700 tabular-nums">
                  {displayTrades.length}
                </span>{" "}
                eligible trade options
              </div>
            </section>



            {/* My Schedule Banner */}
            {me && (
              <section className="surface-3d rise-in rise-in-2 rounded-2xl p-5 flex-shrink-0 flex flex-col gap-4">
                <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-b border-slate-200/80 pb-4">
                  <div className="flex flex-col gap-3 min-w-0 w-full lg:w-auto">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-bold text-[14px] text-slate-900">
                        My Weekly Roster Overview
                      </h2>
                      <span className="text-[14px] text-slate-500 font-normal">
                        &bull; 40 Hours Scheduled
                      </span>
                      {(() => {
                        const otCount = Object.keys(me.schedule).reduce(
                          (count, dateKey) =>
                            count +
                            (me.schedule[dateKey]?.shifts.filter((s) =>
                              isOvertimeShift(s),
                            ).length ?? 0),
                          0,
                        );
                        if (otCount === 0) return null;
                        return (
                          <span className="text-[13px] font-bold text-orange-700 tabular-nums">
                            &bull; {otCount} OT Shift{otCount !== 1 ? "s" : ""}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 bg-white px-3 py-1.5 rounded-lg border border-slate-200 w-full sm:w-max max-w-full shadow-sm min-h-8">
                      <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                        Click Action:
                      </span>
                      <label className="flex items-center gap-1.5 cursor-pointer text-[12px] font-semibold text-slate-700 whitespace-nowrap">
                        <input
                          type="radio"
                          name="clickMode"
                          checked={clickAction === "off"}
                          onChange={() => setClickAction("off")}
                          className="text-swa-blue focus:ring-swa-blue"
                        />
                        Request Time Off
                      </label>
                      <div className="w-px h-4 bg-slate-200"></div>
                      <label className="flex items-center gap-1.5 cursor-pointer text-[12px] font-semibold text-slate-700 whitespace-nowrap">
                        <input
                          type="radio"
                          name="clickMode"
                          checked={clickAction === "work"}
                          onChange={() => setClickAction("work")}
                          className="text-emerald-600 focus:ring-emerald-500"
                        />
                        <CalendarRange className="w-3.5 h-3.5 text-emerald-600" />{" "}
                        Select Days to Work
                      </label>
                      <div className="w-px h-4 bg-slate-200"></div>
                      <label className="flex items-center gap-1.5 cursor-pointer text-[12px] font-semibold text-slate-700 whitespace-nowrap">
                        <input
                          type="radio"
                          name="clickMode"
                          checked={clickAction === "protect"}
                          onChange={() => setClickAction("protect")}
                          className="text-slate-500 focus:ring-slate-500"
                        />
                        <Shield className="w-3.5 h-3.5 text-slate-500" />{" "}
                        Protect Days
                      </label>
                      <div className="w-px h-4 bg-slate-200"></div>
                      <label className="flex items-center gap-1.5 cursor-pointer text-[12px] font-semibold text-orange-700 whitespace-nowrap">
                        <input
                          type="radio"
                          name="clickMode"
                          checked={clickAction === "overtime"}
                          onChange={() => setClickAction("overtime")}
                          className="text-orange-600 focus:ring-orange-500"
                        />
                        <Clock className="w-3.5 h-3.5 text-orange-600" />{" "}
                        Mark Overtime
                      </label>
                    </div>
                  </div>

                  {/* Visual controls and Optimizer button */}
                  <div className="flex flex-wrap items-center gap-2.5 bg-slate-100/80 p-2 rounded-xl border border-slate-200 w-full lg:w-auto justify-end">
                    {/* Holiday Mode Toggle */}
                    <button
                      onClick={() => setIsHolidayMode(!isHolidayMode)}
                      className={classNames(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all border shadow-xs select-none",
                        isHolidayMode
                          ? "bg-amber-500 border-amber-600 text-white shadow-sm shadow-amber-500/10 hover:bg-amber-600"
                          : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                      )}
                      title="Toggle Holiday Mode to highlight double-pay days"
                    >
                      <BadgeDollarSign className={classNames("w-3.5 h-3.5", isHolidayMode ? "text-white animate-bounce" : "text-amber-500")} />
                      <span>Holiday Mode</span>
                      <span className={classNames(
                        "text-[9px] px-1 py-0.2 rounded font-black",
                        isHolidayMode ? "bg-white/25 text-white" : "bg-slate-100 text-slate-500"
                      )}>
                        {isHolidayMode ? "ON" : "OFF"}
                      </span>
                    </button>

                    {/* Color Code Toggle */}
                    <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200">
                      <button
                        onClick={() => setCalendarColoring("default")}
                        className={classNames(
                          "px-2.5 py-1 rounded-md text-xs font-bold transition-all select-none",
                          calendarColoring === "default"
                            ? "bg-slate-900 text-white shadow-sm"
                            : "text-slate-500 hover:text-slate-800"
                        )}
                      >
                        Default
                      </button>
                      <button
                        onClick={() => setCalendarColoring("shiftType")}
                        className={classNames(
                          "px-2.5 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 select-none",
                          calendarColoring === "shiftType"
                            ? "bg-slate-900 text-white shadow-sm"
                            : "text-slate-500 hover:text-slate-800"
                        )}
                        title="Color code calendar by shift times (AM, PM, MID)"
                      >
                        <Filter className="w-3 h-3" />
                        Color Shift Types
                      </button>
                    </div>

                    {/* Propose Target Week / Multi-Month Button */}
                    <button
                      type="button"
                      onClick={() => setShowWeekPlanner(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-swa-yellow hover:bg-[#E5A817] text-slate-900 rounded-lg text-xs font-bold shadow-sm transition-all border border-amber-400 select-none cursor-pointer"
                      title="Propose your ideal days off & workdays for a single week or across multiple months"
                    >
                      <CalendarRange className="w-3.5 h-3.5" />
                      <span>Propose Schedule</span>
                    </button>

                    {/* Auto-Optimize Button */}
                    <button
                      onClick={handleAutoOptimize}
                      className="flex items-center gap-2 px-3 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-lg text-xs font-bold shadow-md shadow-blue-500/10 transition-all border border-blue-600 select-none transform active:scale-95"
                    >
                      <span className="animate-pulse">✨</span>
                      <span>Auto-Optimize</span>
                    </button>
                  </div>
                </div>
                <div className="flex flex-col gap-2 relative mt-2 px-6">
                  <div className="flex items-center justify-between mb-2 px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg">
                    <button
                        onClick={() =>
                          setCurrentMonth(
                            new Date(
                              currentMonth.getFullYear(),
                              currentMonth.getMonth() - 1,
                              1,
                            ),
                          )
                        }
                        className="p-1 hover:bg-slate-200 rounded transition-colors text-slate-600"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <span className="font-bold text-slate-900 text-sm">
                        {currentMonth.toLocaleString("default", {
                          month: "long",
                          year: "numeric",
                        })}
                      </span>
                      <button
                        onClick={() =>
                          setCurrentMonth(
                            new Date(
                              currentMonth.getFullYear(),
                              currentMonth.getMonth() + 1,
                              1,
                            ),
                          )
                        }
                        className="p-1 hover:bg-slate-200 rounded transition-colors text-slate-600"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-7 gap-3 mb-2">
                      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                        (d) => (
                          <div
                            key={d}
                            className="text-center text-[10px] font-extrabold text-slate-400 uppercase tracking-widest"
                          >
                            {d}
                          </div>
                        ),
                      )}
                    </div>
                    <div className="cal-grid grid grid-cols-7 gap-2 sm:gap-3 pb-2">
                      {calendarDays.map((dateObj, idx) => {
                        const key = `${dateObj.getFullYear()}-${dateObj.getMonth() + 1}-${dateObj.getDate()}`;
                        const dateStr = parsedDatesMap.get(key);

                        const isSchedulable = !!dateStr;
                        const day = dateStr ? me.schedule[dateStr] : null;
                        const shifts = day?.shifts || [];
                        const isSelected = dateStr
                          ? desiredDaysOff.includes(dateStr)
                          : false;
                        const isWorkSelected = dateStr
                          ? desiredWorkDays.includes(dateStr)
                          : false;
                        const isPast = dateStr ? !isFuture(dateStr) : true;
                        const isCurrentMonth =
                          dateObj.getMonth() === currentMonth.getMonth();
                        const isProtected = dateStr
                          ? computedProtectedDays.includes(dateStr)
                          : false;
                        const othersStatus = dateStr
                          ? othersStatusMap.get(dateStr)
                          : null;

                        const isToday =
                          dateObj.getDate() === currentTodayInfo.date &&
                          dateObj.getMonth() === currentTodayInfo.month &&
                          dateObj.getFullYear() === currentTodayInfo.year;

                        let cellBgBorderClasses = "bg-white border-slate-200 hover:bg-slate-50 hover:border-slate-350";
                        if (!isSchedulable) {
                          cellBgBorderClasses = "bg-slate-50/50 border-slate-100";
                        } else if (day?.isHoliday) {
                          if (isHolidayMode) {
                            cellBgBorderClasses = "bg-amber-50/70 border-amber-300 hover:bg-amber-100/50 hover:border-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.12)] ring-1 ring-amber-300/30";
                          } else {
                            cellBgBorderClasses = "bg-red-50/50 border-red-300 hover:bg-red-100/30 hover:border-red-400";
                          }
                        } else if (calendarColoring === "shiftType" && shifts.length > 0) {
                          const primaryShiftClass = shifts[0]?.shiftClass;
                          if (primaryShiftClass === "AM") {
                            cellBgBorderClasses = "bg-blue-50/50 border-blue-200 hover:bg-blue-50/80 hover:border-blue-300";
                          } else if (primaryShiftClass === "PM") {
                            cellBgBorderClasses = "bg-green-50/50 border-green-200 hover:bg-green-50/80 hover:border-green-300";
                          } else if (primaryShiftClass === "MID") {
                            cellBgBorderClasses = "bg-purple-50/50 border-purple-200 hover:bg-purple-50/80 hover:border-purple-300";
                          }
                        }

                        return (
                          <div
                            key={idx}
                            onClick={() => {
                              if (!isSchedulable || !dateStr) return;
                              setSelectedDayToTrade(dateStr);
                              if (clickAction === "protect") {
                                if (isProtected) {
                                  setProtectedDays((prev) =>
                                    prev.filter((d) => d !== dateStr),
                                  );
                                } else {
                                  setProtectedDays((prev) => [
                                    ...prev,
                                    dateStr,
                                  ]);
                                  setDesiredDaysOff((prev) =>
                                    prev.filter((d) => d !== dateStr),
                                  );
                                  setDesiredWorkDays((prev) =>
                                    prev.filter((d) => d !== dateStr),
                                  );
                                }
                              } else if (clickAction === "work") {
                                if (isWorkSelected) {
                                  setDesiredWorkDays((prev) =>
                                    prev.filter((d) => d !== dateStr),
                                  );
                                } else {
                                  setDesiredWorkDays((prev) => [
                                    ...prev,
                                    dateStr,
                                  ]);
                                  setDesiredDaysOff((prev) =>
                                    prev.filter((d) => d !== dateStr),
                                  );
                                  setProtectedDays((prev) =>
                                    prev.filter((d) => d !== dateStr),
                                  );
                                }
                              } else if (clickAction === "overtime") {
                                if (shifts.length === 1) {
                                  toggleShiftOvertime(activeUserName, dateStr, shifts[0]);
                                }
                              } else {
                                if (shifts.length > 1) {
                                  setDoubleShiftPopupDate(dateStr);
                                } else {
                                  if (isSelected) {
                                    setDesiredDaysOff((prev) =>
                                      prev.filter((d) => d !== dateStr),
                                    );
                                  } else {
                                    setDesiredDaysOff((prev) => [
                                      ...prev,
                                      dateStr,
                                    ]);
                                    setDesiredWorkDays((prev) =>
                                      prev.filter((d) => d !== dateStr),
                                    );
                                    setProtectedDays((prev) =>
                                      prev.filter((d) => d !== dateStr),
                                    );
                                  }
                                }
                              }
                            }}
                            className={classNames(
                              "cal-cell text-slate-900 border rounded-xl p-2 flex flex-col items-center relative min-h-[105px] shadow-sm group select-none cursor-pointer",
                              cellBgBorderClasses,
                              !isCurrentMonth ? "opacity-30 bg-slate-50" : "",
                              isSelected
                                ? "cal-cell-selected ring-2 ring-swa-blue border-swa-blue bg-swa-blue-light/50"
                                : isWorkSelected
                                  ? "ring-2 ring-emerald-500 border-emerald-500 bg-emerald-50/50"
                                  : "",
                              isProtected
                                ? "ring-2 ring-slate-400 border-slate-400 bg-slate-50"
                                : "",
                              isToday
                                ? "border-swa-yellow shadow-green-100 shadow-md ring-2 ring-swa-yellow bg-yellow-50/10"
                                : "",
                            )}
                          >
                            <div className="w-full flex justify-between items-start mb-1 px-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {day?.isHoliday && (
                                  <span className={classNames(
                                    "w-max px-1.5 py-0.5 text-[8px] rounded font-black uppercase tracking-wider shadow-sm border flex items-center gap-0.5",
                                    isHolidayMode
                                      ? "bg-gradient-to-r from-amber-500 to-amber-600 text-white border-amber-500 animate-pulse"
                                      : "bg-red-100/80 border-red-200 text-red-700"
                                  )}>
                                    Holiday {isHolidayMode && "💵"}
                                  </span>
                                )}
                                <span
                                  className={classNames(
                                    "text-[11px] font-bold tracking-wide flex items-center gap-1",
                                    isSelected
                                      ? "text-swa-blue-dark"
                                      : isToday
                                        ? "text-green-700 font-extrabold"
                                        : isCurrentMonth
                                          ? "text-slate-700"
                                          : "text-slate-400",
                                  )}
                                >
                                  {dateObj.getDate()}
                                  {isToday && (
                                    <span className="px-1 text-[8px] bg-green-100 text-yellow-800 rounded font-black uppercase tracking-wider">
                                      Today
                                    </span>
                                  )}
                                  {isWorkSelected && (
                                    <span className="px-1 text-[8px] bg-emerald-100 text-emerald-800 border border-emerald-200 rounded font-black uppercase tracking-wider">
                                      Work
                                    </span>
                                  )}
                                </span>
                              </div>
                              {isSchedulable && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!dateStr) return;
                                    setProtectedDays((prev) =>
                                      isProtected
                                        ? prev.filter((d) => d !== dateStr)
                                        : [...prev, dateStr],
                                    );
                                  }}
                                  className={classNames(
                                    "p-1 rounded transition-all flex items-center justify-center",
                                    isProtected
                                      ? "text-slate-700 bg-slate-200 opacity-100 shadow-sm border border-slate-300"
                                      : "text-slate-400 bg-slate-100 border border-slate-200 hover:bg-slate-200 hover:text-slate-700 opacity-0 group-hover:opacity-100",
                                  )}
                                  title="Protect Day"
                                >
                                  <Shield className="w-4 h-4" />
                                </button>
                              )}
                            </div>

                            {isSchedulable && shifts.length > 0 ? (
                              <>
                                {shifts.map((s) => {
                                  const followsMid = s.shiftClass === "AM" && isAmFollowingMid(me, dateStr, dates);
                                  const sc = getShiftColor(s.shiftClass, followsMid);
                                  const isOT = isOvertimeShift(s);
                                  const isGivingAwayThisOne = doubleShiftGiveAway[dateStr!] && doubleShiftGiveAway[dateStr!] !== "both" && doubleShiftGiveAway[dateStr!] === `${s.startTime}-${s.endTime}`;
                                  const isTradingBoth = doubleShiftGiveAway[dateStr!] === "both";
                                  const isThisShiftTraded = isSelected && (isGivingAwayThisOne || isTradingBoth || !doubleShiftGiveAway[dateStr!]);

                                  return (
                                    <div
                                      key={s.id}
                                      onClick={(e) => {
                                        if (clickAction === "overtime" && dateStr) {
                                          e.stopPropagation();
                                          toggleShiftOvertime(activeUserName, dateStr, s);
                                        }
                                      }}
                                      className={classNames(
                                        "text-[10px] font-bold p-1.5 rounded-lg w-full border mt-1.5 transition-all shadow-sm flex flex-col gap-1 text-left",
                                        sc,
                                        isOT
                                          ? "border-orange-500 ring-1 ring-orange-400/70"
                                          : isSeniorShift(s)
                                            ? "border-amber-300 shadow-[0_1px_4px_rgba(245,158,11,0.1)] bg-amber-50/10"
                                            : "border-slate-200",
                                        isThisShiftTraded
                                          ? "ring-1 ring-red-500 border-red-500 line-through opacity-80"
                                          : isSelected
                                            ? "border-swa-blue ring-1 ring-swa-blue hover:brightness-95"
                                            : isProtected
                                              ? "border-slate-300 opacity-60"
                                              : "",
                                        followsMid && !isThisShiftTraded ? "animate-pulse" : "",
                                      )}
                                      title={
                                        followsMid
                                          ? "Warning: AM shift follows a MID shift on previous day!"
                                          : isThisShiftTraded
                                            ? "Trading away this shift"
                                            : isOT
                                              ? "Overtime Shift — click OT badge or use Mark Overtime mode to toggle"
                                              : isSeniorShift(s)
                                                ? "Senior Shift (Requires Senior Schedulers)"
                                                : "Floor Shift (Can be worked by anyone)"
                                      }
                                    >
                                      <div className="flex items-center justify-between gap-1 w-full">
                                        <span className="font-bold text-slate-800 tracking-tight">{s.startTime} - {s.endTime}</span>
                                        <div className="flex items-center gap-1 shrink-0">
                                          {followsMid && <span className="text-[9px] shrink-0">⚠️</span>}
                                          {dateStr && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                toggleShiftOvertime(activeUserName, dateStr, s);
                                              }}
                                              className={classNames(
                                                "px-1.5 py-[1px] text-[8px] leading-none font-black rounded uppercase tracking-wider transition-all cursor-pointer shrink-0",
                                                isOT
                                                  ? "bg-orange-600 text-white border border-orange-700 shadow-xs hover:bg-orange-700"
                                                  : clickAction === "overtime"
                                                    ? "bg-orange-50 text-orange-700 border border-orange-300 hover:bg-orange-100"
                                                    : "bg-white/80 text-slate-500 border border-slate-300 hover:bg-orange-50 hover:text-orange-700 hover:border-orange-300 opacity-0 group-hover:opacity-100",
                                              )}
                                              title={isOT ? "Remove Overtime designation" : "Mark this shift as Overtime (OT)"}
                                            >
                                              {isOT ? "OT" : "+OT"}
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                      
                                      <div className="flex items-center justify-between gap-1 w-full">
                                        {isSeniorShift(s) ? (
                                          <span className="px-1.5 py-[1px] text-[8px] leading-none bg-amber-500 text-white font-extrabold rounded-md uppercase tracking-wider shrink-0 shadow-[0_1px_2px_rgba(217,119,6,0.2)]">
                                            SR 👑
                                          </span>
                                        ) : (
                                          <span className="px-1.5 py-[1px] text-[8px] leading-none bg-slate-200 text-slate-700 font-bold rounded-md uppercase tracking-wider shrink-0 border border-slate-300">
                                            FL 👤
                                          </span>
                                        )}
                                        <span className="text-[7.5px] text-slate-500 font-medium tracking-tight uppercase max-w-[50%] truncate" title={s.role}>
                                          {s.role.split(',').pop()?.trim() || s.role}
                                        </span>
                                      </div>
                                    </div>
                                  );
                                })}
                                {isSelected && shifts.length > 1 && (
                                  <div className="text-[7.5px] font-extrabold text-red-650 bg-red-100/70 border border-red-200 uppercase tracking-widest rounded px-1 mt-1 font-sans text-center w-full truncate">
                                    {doubleShiftGiveAway[dateStr!] === 'both' ? "Trading BOTH" : `Trading: ${doubleShiftGiveAway[dateStr!] || "Both"}`}
                                  </div>
                                )}
                              </>
                            ) : isSchedulable ? (
                              <div
                                className={classNames(
                                  "text-[9px] font-bold mt-1 uppercase tracking-widest text-center",
                                  isProtected
                                    ? "text-slate-500"
                                    : "text-slate-400",
                                )}
                              >
                                {isProtected ? "PROTECTED" : "OFF"}
                              </div>
                            ) : null}

                            {othersStatus && isSchedulable && (
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedCrewModalDate(dateStr);
                                }}
                                className="mt-auto w-full border-t border-slate-100 pt-1 text-[8.5px] text-slate-500 font-bold flex flex-col gap-0.5 hover:bg-swa-blue-light/50 hover:text-swa-blue duration-150 rounded px-1 cursor-pointer"
                                title="Click to view scheduled coworker crew details for this day"
                              >
                                <div className="flex justify-between items-center px-0.5">
                                  <span className="text-slate-400 font-bold flex items-center gap-0.5">
                                    Crew 👥
                                  </span>
                                  <span className="font-bold flex gap-1 text-[8.5px]">
                                    {othersStatus.sameShift.length > 0 && (
                                      <span
                                        className="text-swa-red"
                                        title="Same Shift"
                                      >
                                        ={othersStatus.sameShift.length}
                                      </span>
                                    )}
                                    {othersStatus.diffShift.length > 0 && (
                                      <span
                                        className="text-swa-blue-dark"
                                        title="Different Shift"
                                      >
                                        ≠{othersStatus.diffShift.length}
                                      </span>
                                    )}
                                    {othersStatus.off.length > 0 && (
                                      <span
                                        className="text-green-600"
                                        title="OFF"
                                      >
                                        O{othersStatus.off.length}
                                      </span>
                                    )}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
              </section>
            )}


            {/* Trade Finder Matrix */}
            <section className="surface-3d rise-in rise-in-3 rounded-2xl overflow-hidden flex flex-col flex-grow">
              <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-gradient-to-b from-white to-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-sm tracking-tight text-slate-900 mb-1">
                    {desiredDaysOff.length > 0
                      ? `Trade Opportunities`
                      : "All Eligible Optimization Matches"}
                  </h2>
                  {desiredDaysOff.length > 0 || desiredWorkDays.length > 0 ? (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {desiredDaysOff.map((d) => (
                        <span
                          key={d}
                          className="text-[10px] bg-swa-blue-light text-swa-blue-dark border border-swa-silver pl-2 pr-1 py-0.5 rounded flex items-center gap-1.5 font-bold uppercase tracking-wider shadow-sm"
                        >
                          <span>Off: {d.split(" ")[0]}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setDesiredDaysOff((prev) =>
                                prev.filter((day) => day !== d),
                              )
                            }
                            className="p-0.5 hover:bg-swa-blue/15 text-swa-blue-dark hover:text-red-600 rounded transition-colors cursor-pointer"
                            title="Remove this day off filter"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                      {desiredWorkDays.map((d) => (
                        <span
                          key={d}
                          className="text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200 pl-2 pr-1 py-0.5 rounded flex items-center gap-1.5 font-bold uppercase tracking-wider shadow-sm"
                        >
                          <span>Work: {d.split(" ")[0]}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setDesiredWorkDays((prev) =>
                                prev.filter((day) => day !== d),
                              )
                            }
                            className="p-0.5 hover:bg-emerald-100 text-emerald-800 hover:text-red-600 rounded transition-colors cursor-pointer"
                            title="Remove this work day filter"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[12px] text-slate-500 font-medium">
                      Calculated based on your preferences and optimization
                      rules.
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
                  <div className="bg-slate-100 p-0.5 rounded-lg border border-slate-200 flex items-center shadow-xs transition-colors select-none">
                    <button
                      type="button"
                      onClick={() => setViewGrouping("employee")}
                      className={classNames(
                        "px-3 py-1.5 text-[11px] font-bold rounded-md transition-all flex items-center gap-1.5 uppercase tracking-wider",
                        viewGrouping === "employee"
                          ? "bg-white text-swa-blue shadow-xs"
                          : "text-slate-500 hover:text-slate-700",
                      )}
                      title="Show Employees first, with Dates inside subsections"
                    >
                      <Users className="w-3.5 h-3.5" />
                      Employees First
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewGrouping("date")}
                      className={classNames(
                        "px-3 py-1.5 text-[11px] font-bold rounded-md transition-all flex items-center gap-1.5 uppercase tracking-wider",
                        viewGrouping === "date"
                          ? "bg-white text-swa-blue shadow-xs"
                          : "text-slate-500 hover:text-slate-700",
                      )}
                      title="Show Dates first, with Employees inside subsections"
                    >
                      <CalendarSync className="w-3.5 h-3.5" />
                      Dates First
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setOnShiftOnly(!onShiftOnly)}
                    className={classNames(
                      "px-3 py-1.5 text-[11px] font-bold rounded-lg transition-all flex items-center gap-1.5 uppercase tracking-wider shadow-xs border select-none cursor-pointer h-[38px]",
                      onShiftOnly
                        ? "bg-swa-blue text-white border-swa-blue shadow-md"
                        : "bg-white text-slate-500 hover:text-slate-700 border-slate-200 hover:border-slate-300",
                    )}
                    title="Filter only employees working the same shift hours today"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    On Shift Today
                  </button>

                  {(desiredDaysOff.length > 0 || desiredWorkDays.length > 0) && (
                    <button
                      onClick={() => {
                        setDesiredDaysOff([]);
                        setDesiredWorkDays([]);
                      }}
                      className="text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors bg-white border border-slate-200 px-3 py-1.5 rounded-md shadow-sm cursor-pointer"
                    >
                      Clear Selection
                    </button>
                  )}
                </div>
              </div>
              {isOptimizeFiltered && (
                <div className="bg-gradient-to-r from-indigo-50/90 to-purple-50/90 border-b border-indigo-100 p-4 sm:p-5 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 animate-in fade-in duration-200 shrink-0">
                  <div className="flex items-start gap-3">
                    <span className="text-xl mt-0.5 select-none">✨</span>
                    <div>
                      <h3 className="font-extrabold text-indigo-950 text-xs uppercase tracking-wider mb-1">
                        AI Trade Optimizer Active
                      </h3>
                      <p className="text-[11px] text-indigo-800 leading-normal font-semibold">
                        Overriding list to show the <strong>top 3 most compatible partners</strong> based on schedule synergy.
                        {desiredDaysOff.length === 0 && " Select desired days off on your calendar first for precise matching."}
                      </p>
                      
                      {/* Top Partners chips */}
                      <div className="flex flex-wrap gap-2 mt-2.5">
                        {optimizedPartners.map((partner) => (
                          <button
                            key={partner.name}
                            type="button"
                            onClick={() => {
                              setRecommendEmployeeFilter(
                                recommendEmployeeFilter === partner.name ? null : partner.name
                              );
                            }}
                            className={classNames(
                              "px-2.5 py-1 rounded-lg border text-[11px] font-extrabold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer select-none",
                              recommendEmployeeFilter === partner.name
                                ? "bg-indigo-600 border-indigo-600 text-white shadow-sm"
                                : partner.isHighestPotential
                                  ? "bg-amber-100/80 border-amber-300 text-amber-800 hover:bg-amber-100"
                                  : "bg-white border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                            )}
                            title={`Filter strictly to ${partner.name}`}
                          >
                            <span>{partner.name}</span>
                            <span className={classNames(
                              "text-[9px] px-1.5 py-0.5 rounded font-black",
                              recommendEmployeeFilter === partner.name
                                ? "bg-indigo-500 text-white"
                                : partner.isHighestPotential
                                  ? "bg-amber-200 text-amber-900"
                                  : "bg-indigo-100 text-indigo-800"
                            )}>
                              {partner.score}% Match
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-2.5 shrink-0 w-full md:w-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setIsOptimizeFiltered(false);
                        setRecommendEmployeeFilter(null);
                      }}
                      className="w-full md:w-auto text-center px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-md shadow-indigo-500/10 transition-all border border-indigo-600 select-none cursor-pointer"
                    >
                      Show All Coworkers (Go Back)
                    </button>
                  </div>
                </div>
              )}
              {(() => {
                if (desiredDaysOff.length === 0) {
                  return (
                    <div className="p-16 text-center text-slate-500 flex flex-col items-center gap-4 bg-slate-50/50 flex-grow">
                      <CalendarSync className="w-12 h-12 text-slate-300" />
                      <p className="font-semibold text-slate-700">
                        Please select a date on your calendar to view trade options.
                      </p>
                      <p className="text-xs text-slate-500 max-w-md">
                        Click on any shift date in your roster schedule above to highlight a date you want off. Potential trade options will load immediately.
                      </p>
                      <button
                        type="button"
                        onClick={() => openDirections("quickstart")}
                        className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-swa-blue-dark bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-swa-blue" />
                        Read Step-by-Step Directions
                      </button>
                    </div>
                  );
                }

                if (displayTrades.length === 0) {
                  return (
                    <div className="p-16 text-center text-slate-500 flex flex-col items-center gap-4 bg-slate-50/50 flex-grow">
                      <CalendarSync className="w-12 h-12 text-slate-300" />
                      <p className="font-medium text-sm text-slate-600">
                        No eligible trades found based on your current filters.
                      </p>
                    </div>
                  );
                }

                const toggleGroup = (name: string) =>
                  setExpandedGroups((prev) => ({
                    ...prev,
                    [name]: prev[name] === true ? false : true,
                  }));

                const renderTradeRow = (
                  trade: TradeMatch,
                  idx: number,
                  partnerName: string,
                  dateStr: string,
                ) => {
                  const tradeId = `${trade.partnerName}-${trade.date}-${trade.returnDate || ""}-${trade.myShiftInfo}-${trade.theirShiftInfo}`;
                  const isProcessed = processedTradeIds.has(tradeId);
                  const isUpdated = updatedCalendarTradeIds.has(tradeId);
                  return (
                    <tr
                      key={`${partnerName}-${dateStr}-${idx}`}
                      className={classNames(
                        "hover:bg-swa-blue-light/30 transition-colors group",
                        trade.isShortback ? "bg-red-50/10" : "",
                      )}
                    >
                      <td className="px-6 py-5 pl-14 border-l-[3px] border-l-transparent group-hover:border-l-swa-blue">
                        <div className="flex flex-col gap-1.5 align-start">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 uppercase text-[11px] tracking-wide font-mono">
                              {trade.date}
                            </span>
                            {trade.droppedHoliday && (
                              <span className="inline-flex items-center gap-1 text-[9px] font-bold text-swa-red bg-red-50 rounded px-1.5 py-0.5 border border-red-200 shadow-[0_1px_2px_rgba(0,0,0,0.05)] w-max">
                                <BadgeDollarSign className="w-3 h-3 text-swa-red" />{" "}
                                Holiday Pay
                              </span>
                            )}
                          </div>
                          <ShiftPill
                            info={trade.myShiftInfo}
                            getShiftColor={getShiftColor}
                            name={activeUserName}
                            followsMid={isAmFollowingMid(me, trade.date, dates)}
                            role={trade.myShift?.role}
                            isOvertime={isOvertimeShift(trade.myShift)}
                          />
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex flex-col gap-1.5 text-[10px] font-mono whitespace-nowrap bg-slate-50 border border-slate-200 p-2 rounded shadow-sm w-max">
                           <div className="flex gap-2 items-center">
                             <span className="text-slate-400 w-10 text-right uppercase tracking-[0.05em] text-[8px] font-sans font-bold">Prev</span> 
                             <span className={trade.partnerPrevDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700"}>{trade.partnerPrevDayInfo}</span>
                           </div>

                           {isAmFollowingMidText(trade.partnerPrevDayInfo, trade.myShiftInfo) && (
                             <div className="flex items-center gap-1 my-0.5">
                               <div className="h-px bg-red-400 w-2" />
                               <span className="text-[8px] font-extrabold text-white bg-swa-red border border-red-600 px-1.5 py-0.5 rounded shadow-[0_1px_3px_rgba(0,0,0,0.1)] font-sans uppercase tracking-[0.05em] animate-pulse">
                                 🚨 MID→AM Short sleep
                               </span>
                               <div className="h-px bg-red-400 flex-grow" />
                             </div>
                           )}

                           {trade.partnerPrevRestHours !== undefined && isShortback(trade.partnerPrevDayInfo, trade.myShiftInfo, trade.partnerPrevRestHours) && (
                             <div className="flex items-center gap-1 my-0.5" id="partner-prev-sb">
                               <div className="h-px bg-red-400 w-2" />
                               <span className="text-[8px] font-extrabold text-white bg-swa-red border border-red-600 px-1.5 py-0.5 rounded shadow-[0_1px_3px_rgba(0,0,0,0.1)] font-sans uppercase tracking-[0.05em] animate-pulse">
                                 🚨 Short Back ({trade.partnerPrevRestHours}h rest)
                               </span>
                               <div className="h-px bg-red-400 flex-grow" />
                             </div>
                           )}

                           <div className="flex gap-2 items-center">
                             <span className="text-swa-blue w-10 text-right uppercase tracking-[0.05em] text-[8px] font-sans font-bold">Pickup</span> 
                             <div className="flex gap-1.5 items-center">
                               <span className="text-swa-blue-dark font-bold font-sans text-[11px] bg-swa-blue-light/50 px-1.5 rounded">{trade.myShiftInfo}</span>
                               {isSeniorShift(trade.myShift) ? (
                                 <span className="text-[8px] font-black px-2 py-0.5 rounded bg-amber-500 text-white border border-amber-600 shadow-[0_1px_2px_rgba(217,119,6,0.2)] shrink-0">👑 SR</span>
                               ) : (
                                 <span className="text-[8px] font-extrabold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300 shrink-0">👤 Floor</span>
                               )}
                               {isOvertimeShift(trade.myShift) && (
                                 <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-orange-600 text-white border border-orange-700 shrink-0 font-sans uppercase tracking-wider">OT</span>
                               )}
                               {trade.partnerDropDayInfo !== 'OFF' && <span className="text-slate-400 line-through text-[9px]">({trade.partnerDropDayInfo})</span>}
                             </div>
                           </div>

                           {isAmFollowingMidText(trade.myShiftInfo, trade.partnerNextDayInfo) && (
                             <div className="flex items-center gap-1 my-0.5">
                               <div className="h-px bg-red-400 w-2" />
                               <span className="text-[8px] font-extrabold text-white bg-swa-red border border-red-600 px-1.5 py-0.5 rounded shadow-[0_1px_3px_rgba(0,0,0,0.1)] font-sans uppercase tracking-[0.05em] animate-pulse">
                                 🚨 MID→AM Short sleep
                               </span>
                               <div className="h-px bg-red-400 flex-grow" />
                             </div>
                           )}

                           {trade.partnerNextRestHours !== undefined && isShortback(trade.myShiftInfo, trade.partnerNextDayInfo, trade.partnerNextRestHours) && (
                             <div className="flex items-center gap-1 my-0.5" id="partner-next-sb">
                               <div className="h-px bg-red-400 w-2" />
                               <span className="text-[8px] font-extrabold text-white bg-swa-red border border-red-600 px-1.5 py-0.5 rounded shadow-[0_1px_3px_rgba(0,0,0,0.1)] font-sans uppercase tracking-[0.05em] animate-pulse">
                                 🚨 Short Back ({trade.partnerNextRestHours}h rest)
                               </span>
                               <div className="h-px bg-red-400 flex-grow" />
                             </div>
                           )}

                           <div className="flex gap-2 items-center">
                             <span className="text-slate-400 w-10 text-right uppercase tracking-[0.05em] text-[8px] font-sans font-bold">Next</span> 
                             <span className={trade.partnerNextDayInfo.includes('Short') ? "text-swa-red bg-red-50 text-[10px] px-1 rounded font-bold" : trade.partnerNextDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700"}>
                               {trade.partnerNextDayInfo}
                             </span>
                           </div>
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex flex-col gap-1.5 align-start">
                          <div className="flex items-center gap-2 mb-1">
                            {trade.type === "Cross-Day Swap" ? (
                              <span className="font-bold text-green-700 uppercase text-[11px] tracking-wide border-b border-yellow-300 w-max pb-0.5 font-mono">
                                {trade.returnDate}
                              </span>
                            ) : (
                              <span className="font-bold text-swa-blue-dark uppercase text-[11px] tracking-wide border-b border-swa-blue-light w-max pb-0.5 font-sans">
                                {trade.date} (Same Day)
                              </span>
                            )}
                            {trade.pickedUpHoliday && (
                              <span className="inline-flex items-center gap-1.5 text-[9px] font-bold text-green-700 bg-yellow-50 rounded px-1.5 py-0.5 border border-green-200 shadow-[0_1px_2px_rgba(0,0,0,0.05)] w-max">
                                <BadgeDollarSign className="w-3 h-3 text-yellow-600" /> Holiday Pay
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col gap-1.5 text-[10px] font-mono whitespace-nowrap bg-slate-50 border border-slate-200 p-2 rounded shadow-sm w-max">
                             <div className="flex gap-2 items-center">
                               <span className="text-slate-400 w-10 text-right uppercase tracking-[0.05em] text-[8px] font-sans font-bold">Prev</span> 
                               <span className={trade.myPrevDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700"}>{trade.myPrevDayInfo}</span>
                             </div>

                             {isAmFollowingMidText(trade.myPrevDayInfo, trade.theirShiftInfo) && (
                               <div className="flex items-center gap-1 my-0.5">
                                 <div className="h-px bg-red-400 w-2" />
                                 <span className="text-[8px] font-extrabold text-white bg-swa-red border border-red-600 px-1.5 py-0.5 rounded shadow-[0_1px_3px_rgba(0,0,0,0.1)] font-sans uppercase tracking-[0.05em] animate-pulse">
                                   🚨 MID→AM Short sleep
                                 </span>
                                 <div className="h-px bg-red-400 flex-grow" />
                               </div>
                             )}

                             {trade.myPrevRestHours !== undefined && isShortback(trade.myPrevDayInfo, trade.theirShiftInfo, trade.myPrevRestHours) && (
                               <div className="flex items-center gap-1 my-0.5" id="my-prev-sb">
                                 <div className="h-px bg-red-400 w-2" />
                                 <span className="text-[8px] font-extrabold text-white bg-swa-red border border-red-600 px-1.5 py-0.5 rounded shadow-[0_1px_3px_rgba(0,0,0,0.1)] font-sans uppercase tracking-[0.05em] animate-pulse">
                                   🚨 Short Back ({trade.myPrevRestHours}h rest)
                                 </span>
                                 <div className="h-px bg-red-400 flex-grow" />
                                </div>
                             )}

                             <div className="flex gap-2 items-center">
                               <span className="text-swa-blue w-10 text-right uppercase tracking-[0.05em] text-[8px] font-sans font-bold">Pickup</span> 
                               <div className="flex gap-1.5 items-center">
                                 <span className="text-swa-blue-dark font-bold font-sans text-[11px] bg-swa-blue-light/50 px-1.5 rounded">{trade.theirShiftInfo}</span>
                             {isSeniorShift(trade.theirShift) ? (
                               <span className="text-[8px] font-black px-2 py-0.5 rounded bg-amber-500 text-white border border-amber-600 shadow-[0_1px_2px_rgba(217,119,6,0.2)] shrink-0">👑 SR</span>
                             ) : (
                               <span className="text-[8px] font-extrabold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300 shrink-0">👤 Floor</span>
                             )}
                                 {isOvertimeShift(trade.theirShift) && (
                                   <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-orange-600 text-white border border-orange-700 shrink-0 font-sans uppercase tracking-wider">OT</span>
                                 )}
                                 {trade.myDropDayInfo !== 'OFF' && <span className="text-slate-400 line-through text-[9px]">({trade.myDropDayInfo})</span>}
                               </div>
                             </div>

                             {isAmFollowingMidText(trade.theirShiftInfo, trade.myNextDayInfo || 'OFF') && (
                               <div className="flex items-center gap-1 my-0.5">
                                 <div className="h-px bg-red-400 w-2" />
                                 <span className="text-[8px] font-extrabold text-white bg-swa-red border border-red-600 px-1.5 py-0.5 rounded shadow-[0_1px_3px_rgba(0,0,0,0.1)] font-sans uppercase tracking-[0.05em] animate-pulse">
                                   🚨 MID→AM Short sleep
                                 </span>
                                 <div className="h-px bg-red-400 flex-grow" />
                               </div>
                             )}

                             {trade.myNextRestHours !== undefined && isShortback(trade.theirShiftInfo, trade.myNextDayInfo || 'OFF', trade.myNextRestHours) && (
                               <div className="flex items-center gap-1 my-0.5" id="my-next-sb">
                                 <div className="h-px bg-red-400 w-2" />
                                 <span className="text-[8px] font-extrabold text-white bg-swa-red border border-red-600 px-1.5 py-0.5 rounded shadow-[0_1px_3px_rgba(0,0,0,0.1)] font-sans uppercase tracking-[0.05em] animate-pulse">
                                   🚨 Short Back ({trade.myNextRestHours}h rest)
                                 </span>
                                 <div className="h-px bg-red-400 flex-grow" />
                               </div>
                             )}

                             <div className="flex gap-2 items-center">
                               <span className="text-slate-400 w-10 text-right uppercase tracking-[0.05em] text-[8px] font-sans font-bold">Next</span> 
                               <span className={trade.myNextDayInfo && trade.myNextDayInfo.includes('Short') ? "text-swa-red bg-red-50 text-[10px] px-1 rounded font-bold" : trade.myNextDayInfo === 'OFF' ? "text-slate-400" : "text-slate-700"}>
                                 {trade.myNextDayInfo || 'OFF'}
                               </span>
                             </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex flex-col gap-2">
                          {trade.type === "Direct Swap" ? (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold bg-swa-blue-light text-swa-blue-dark border border-swa-silver w-max shadow-sm font-sans">
                              <ArrowRightLeft className="w-3.5 h-3.5" /> Direct
                              Swap
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold bg-green-100 text-yellow-800 border border-green-200 w-max shadow-sm font-sans">
                              <CalendarSync className="w-3.5 h-3.5" /> Later Day
                              Swap
                            </span>
                          )}
                          {trade.isShortback && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-red-100 text-swa-red border border-red-200 uppercase tracking-widest w-max shadow-sm font-sans">
                              <AlertCircle className="w-3 h-3" /> Shortback
                            </span>
                          )}

                          <div className="flex flex-col gap-1.5 mt-1 font-sans">
                            {isProcessed ? (
                              <div className="flex w-full gap-1">
                                <div className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wide bg-slate-100 text-slate-500 border border-slate-300">
                                  <CheckCircle className="w-3.5 h-3.5" /> Sent &
                                  Copied
                                </div>
                                <button
                                  onClick={(e) =>
                                    handleUndoProcessTrade(trade, e)
                                  }
                                  className="px-2 py-1 bg-slate-200 text-slate-600 rounded border border-slate-300 hover:bg-slate-300 hover:text-swa-red transition-colors"
                                  title="Undo Copied"
                                >
                                  <Undo2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={(e) => handleProcessTrade(trade, e)}
                                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wide transition-all shadow-sm w-full border bg-swa-blue-dark text-white border-swa-blue-dark hover:bg-swa-blue hover:border-swa-blue hover:text-white"
                              >
                                Process Trade
                              </button>
                            )}

                            {isProcessed &&
                              (isUpdated ? (
                                <div className="flex w-full gap-1">
                                  <div className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wide bg-yellow-50 text-yellow-600 border border-green-200">
                                    <CheckCircle className="w-3.5 h-3.5" />{" "}
                                    System Updated
                                  </div>
                                  <button
                                    onClick={(e) =>
                                      handleUndoUpdateCalendar(trade, e)
                                    }
                                    className="px-2 py-1 bg-green-100 text-green-700 rounded border border-green-200 hover:bg-green-200 hover:text-swa-red transition-colors"
                                    title="Undo Move"
                                  >
                                    <Undo2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={(e) => handleUpdateCalendar(trade, e)}
                                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wide transition-all shadow-sm w-full border bg-swa-yellow text-slate-900 border-green-700 hover:bg-swa-yellow hover:border-yellow-600"
                                >
                                  <CalendarSync className="w-3.5 h-3.5" /> Move
                                  Days
                                </button>
                              ))}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                };

                const renderTableContent = () => {
                  if (viewGrouping === "employee") {
                    return groupedTradesList.map(
                      ({
                        name: partnerName,
                        trades: partnerTrades,
                        isSameCrew,
                        optScore,
                        isHighestPotential,
                      }: {
                        name: string;
                        trades: TradeMatch[];
                        isSameCrew: boolean;
                        optScore?: number | null;
                        isHighestPotential?: boolean;
                      }) => {
                        const isExpanded = expandedGroups[partnerName] === true;
                        return (
                          <React.Fragment key={partnerName}>
                            <tr
                              className="bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer group border-y border-slate-200"
                              onClick={() => toggleGroup(partnerName)}
                            >
                              <td colSpan={5} className="px-6 py-3">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-3">
                                    <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center font-bold text-[10px] uppercase tracking-wider shadow-sm border border-slate-300">
                                      {partnerName.slice(0, 2)}
                                    </div>
                                    <span className="font-bold text-slate-900 text-sm tracking-wide">
                                      {partnerName}
                                    </span>
                                    {isSameCrew && (
                                      <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-sm uppercase tracking-wider text-swa-blue-dark bg-swa-blue-light border border-swa-silver shadow-sm">
                                        Same Shift
                                      </span>
                                    )}
                                    {optScore !== undefined && optScore !== null && (
                                      <span className={classNames(
                                        "text-[9px] font-black px-1.5 py-0.5 rounded uppercase tracking-wider flex items-center gap-0.5 shadow-xs border",
                                        isHighestPotential
                                          ? "bg-gradient-to-r from-amber-500 to-amber-600 text-white border-amber-500"
                                          : "bg-indigo-50 border-indigo-200 text-indigo-700"
                                      )}>
                                        {isHighestPotential && "👑"} {optScore}% Match
                                      </span>
                                    )}
                                    <span className="bg-white border border-slate-200 text-slate-600 font-semibold px-2 py-0.5 rounded text-[11px] shadow-sm">
                                      {partnerTrades.length} Option
                                      {partnerTrades.length !== 1 ? "s" : ""}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 text-slate-400 mr-4">
                                    <div className="hidden group-hover:flex items-center gap-1">
                                      <button
                                        type="button"
                                        className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 bg-white border border-slate-200 rounded shadow-sm hover:bg-slate-50 hover:text-swa-blue-dark transition-colors font-sans"
                                        onClick={(e) =>
                                          handleCopyAllOptions(
                                            partnerName,
                                            partnerTrades,
                                            e,
                                          )
                                        }
                                        title="Copy all trade options as text"
                                      >
                                        <Copy className="w-3.5 h-3.5" /> Text
                                      </button>
                                      <button
                                        type="button"
                                        className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 bg-white border border-slate-200 rounded shadow-sm hover:bg-slate-50 hover:text-swa-blue-dark transition-colors font-sans"
                                        onClick={(e) =>
                                          handleCopyAllOptionsImage(
                                            partnerName,
                                            partnerTrades,
                                            e,
                                          )
                                        }
                                        title="Copy all trade options as image"
                                      >
                                        <Copy className="w-3.5 h-3.5" /> Image
                                      </button>
                                    </div>
                                    <div className="group-hover:text-swa-blue transition-colors ml-2">
                                      {isExpanded ? (
                                        <ChevronUp className="w-5 h-5" />
                                      ) : (
                                        <ChevronDown className="w-5 h-5" />
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                            {isExpanded &&
                              (() => {
                                const tradesByDate = partnerTrades.reduce(
                                  (acc, t) => {
                                    if (!acc[t.date]) acc[t.date] = [];
                                    acc[t.date].push(t);
                                    return acc;
                                  },
                                  {} as Record<string, TradeMatch[]>,
                                );

                                const sortedDatesWithTrades = Object.keys(
                                  tradesByDate,
                                ).sort(
                                  (a, b) => (dateToIndexMap.get(a) ?? 0) - (dateToIndexMap.get(b) ?? 0),
                                );

                                return sortedDatesWithTrades.map((dateStr) => {
                                  const dateTrades = tradesByDate[dateStr];
                                  const isDateExpanded =
                                    expandedEmployeeDates[partnerName]?.[
                                      dateStr
                                    ] === true;

                                  return (
                                    <React.Fragment key={dateStr}>
                                      {/* Collapsible Day Row Header */}
                                      <tr
                                        className="bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer border-b border-slate-200"
                                        onClick={() =>
                                          toggleEmployeeDate(
                                            partnerName,
                                            dateStr,
                                          )
                                        }
                                      >
                                        <td
                                          colSpan={5}
                                          className="py-2.5 px-6 pl-10 select-none"
                                        >
                                          <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-3">
                                              <span className="text-slate-400 font-bold text-sm">
                                                ↳
                                              </span>
                                              <span className="font-bold text-slate-850 text-[11px] uppercase tracking-wider flex items-center gap-1.5 font-sans">
                                                📅 Required Day Off:{" "}
                                                <span className="text-swa-blue font-black">
                                                  {dateStr}
                                                </span>
                                              </span>
                                              <span className="bg-swa-blue-light/60 text-swa-blue-dark border border-swa-silver/30 text-[9px] font-extrabold px-2.5 py-0.5 rounded shadow-sm font-mono">
                                                {dateTrades.length} Option
                                                {dateTrades.length !== 1
                                                  ? "s"
                                                  : ""}
                                              </span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                              <button
                                                type="button"
                                                className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-white border border-slate-200 rounded shadow-xs hover:bg-slate-50 hover:text-swa-blue hover:border-swa-blue-light transition-colors font-sans"
                                                onClick={(e) =>
                                                  handleCopyAllOptions(
                                                    partnerName,
                                                    partnerTrades,
                                                    e,
                                                  )
                                                }
                                                title="Copy all trade proposals for this employee as text"
                                              >
                                                <Copy className="w-3.5 h-3.5 text-slate-400" />{" "}
                                                Text
                                              </button>
                                              <button
                                                type="button"
                                                className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-white border border-slate-200 rounded shadow-xs hover:bg-slate-50 hover:text-swa-blue hover:border-swa-blue-light transition-colors font-sans"
                                                onClick={(e) =>
                                                  handleCopyAllOptionsImage(
                                                    partnerName,
                                                    partnerTrades,
                                                    e,
                                                  )
                                                }
                                                title="Copy all trade proposals for this employee as image"
                                              >
                                                <Copy className="w-3.5 h-3.5 text-slate-400" />{" "}
                                                Image
                                              </button>
                                              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-white border border-slate-200 px-2.5 py-1 rounded shadow-xs hover:text-swa-blue hover:border-swa-blue-light transition-colors font-sans">
                                                <span>
                                                  {isDateExpanded
                                                    ? "Hide Details"
                                                    : "Show Options"}
                                                </span>
                                                {isDateExpanded ? (
                                                  <ChevronUp className="w-3.5 h-3.5" />
                                                ) : (
                                                  <ChevronDown className="w-3.5 h-3.5" />
                                                )}
                                              </div>
                                            </div>
                                          </div>
                                        </td>
                                      </tr>

                                      {/* Individual Trade Options for this Day */}
                                      {isDateExpanded &&
                                        dateTrades.map((trade, idx) =>
                                          renderTradeRow(
                                            trade,
                                            idx,
                                            partnerName,
                                            dateStr,
                                          ),
                                        )}
                                    </React.Fragment>
                                  );
                                });
                              })()}
                          </React.Fragment>
                        );
                      }
                    );
                  }

                  // Default to dates agrupación
                  return groupedByDateList.map(({ dateStr, trades: dateTrades }) => {
                    const isExpanded = expandedDateGroups[dateStr] === true;
                    const toggleDateGroup = (d: string) =>
                      setExpandedDateGroups((prev) => ({
                        ...prev,
                        [d]: prev[d] === true ? false : true,
                      }));

                    return (
                      <React.Fragment key={dateStr}>
                        <tr
                          className="bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer group border-y border-slate-200"
                          onClick={() => toggleDateGroup(dateStr)}
                        >
                          <td colSpan={5} className="px-6 py-3">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-3">
                                <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center font-bold text-[10px] uppercase tracking-wider shadow-sm border border-slate-300">
                                  📅
                                </div>
                                <span className="font-bold text-slate-900 text-sm tracking-wide">
                                  📅 Required Day Off:{" "}
                                  <span className="text-swa-blue font-black">
                                    {dateStr}
                                  </span>
                                </span>
                                <span className="bg-white border border-slate-200 text-slate-600 font-semibold px-2 py-0.5 rounded text-[11px] shadow-sm">
                                  {dateTrades.length} Option
                                  {dateTrades.length !== 1 ? "s" : ""}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-slate-400 mr-4">
                                <div className="group-hover:text-swa-blue transition-colors ml-2">
                                  {isExpanded ? (
                                    <ChevronUp className="w-5 h-5" />
                                  ) : (
                                    <ChevronDown className="w-5 h-5" />
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                        {isExpanded &&
                          (() => {
                            const tradesByEmployee = dateTrades.reduce(
                              (acc, t) => {
                                if (!acc[t.partnerName])
                                  acc[t.partnerName] = [];
                                acc[t.partnerName].push(t);
                                return acc;
                              },
                              {} as Record<string, TradeMatch[]>,
                            );

                            const sortedEmployeesWithTrades = Object.keys(
                              tradesByEmployee,
                            ).sort((a, b) => {
                              const empA = employees.find((e) => e.name === a);
                              const empB = employees.find((e) => e.name === b);
                              const isCrewA =
                                empA && myActiveShift
                                  ? isSameShiftCrew(empA, myActiveShift)
                                  : false;
                              const isCrewB =
                                empB && myActiveShift
                                  ? isSameShiftCrew(empB, myActiveShift)
                                  : false;
                              if (isCrewA && !isCrewB) return -1;
                              if (!isCrewA && isCrewB) return 1;
                              return a.localeCompare(b);
                            });

                            return sortedEmployeesWithTrades.map(
                              (partnerName) => {
                                const partnerDateTrades =
                                  tradesByEmployee[partnerName];
                                const partnerAllTrades = displayTrades.filter(
                                  (t) => t.partnerName === partnerName,
                                );
                                const isEmployeeExpanded =
                                  expandedDateEmployees[dateStr]?.[
                                    partnerName
                                  ] === true;

                                const emp = employees.find(
                                  (e) => e.name === partnerName,
                                );

                                const isSameCrew =
                                  emp && myActiveShift
                                    ? isSameShiftCrew(emp, myActiveShift)
                                    : false;

                                return (
                                  <React.Fragment key={partnerName}>
                                    {/* Collapsible Employee Row Header */}
                                    <tr
                                      className="bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer border-b border-slate-200"
                                      onClick={() =>
                                        toggleDateEmployee(dateStr, partnerName)
                                      }
                                    >
                                      <td
                                        colSpan={5}
                                        className="py-2.5 px-6 pl-10 select-none"
                                      >
                                        <div className="flex items-center justify-between">
                                          <div className="flex items-center gap-3">
                                            <span className="text-slate-400 font-bold text-sm">
                                              ↳
                                            </span>
                                            <div className="w-5 h-5 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center font-bold text-[8px] uppercase tracking-wider border border-slate-300">
                                              {partnerName.slice(0, 2)}
                                            </div>
                                            <span className="font-bold text-slate-850 text-xs flex items-center gap-1.5 font-sans">
                                              Employee:{" "}
                                              <span className="text-slate-900 font-extrabold">
                                                {partnerName}
                                              </span>
                                            </span>
                                            {isSameCrew && (
                                              <span className="text-[8.5px] font-extrabold px-1.5 py-0.5 rounded-sm uppercase tracking-wider text-swa-blue-dark bg-swa-blue-light border border-swa-silver shadow-sm">
                                                Same Shift
                                              </span>
                                            )}
                                            <span className="bg-swa-blue-light/60 text-swa-blue-dark border border-swa-silver/30 text-[9px] font-extrabold px-2.5 py-0.5 rounded shadow-sm font-mono">
                                              {partnerDateTrades.length} Option
                                              {partnerDateTrades.length !== 1
                                                ? "s"
                                                : ""}
                                            </span>
                                          </div>
                                          <div className="flex items-center gap-2">
                                            <button
                                              type="button"
                                              className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-white border border-slate-200 rounded shadow-xs hover:bg-slate-50 hover:text-swa-blue hover:border-swa-blue-light transition-colors font-sans"
                                              onClick={(e) =>
                                                handleCopyAllOptions(
                                                  partnerName,
                                                  partnerAllTrades,
                                                  e,
                                                )
                                              }
                                              title="Copy all trade proposals for this employee as text"
                                            >
                                              <Copy className="w-3.5 h-3.5 text-slate-400" />{" "}
                                              Text
                                            </button>
                                            <button
                                              type="button"
                                              className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-white border border-slate-200 rounded shadow-xs hover:bg-slate-50 hover:text-swa-blue hover:border-swa-blue-light transition-colors font-sans"
                                              onClick={(e) =>
                                                handleCopyAllOptionsImage(
                                                  partnerName,
                                                  partnerAllTrades,
                                                  e,
                                                )
                                              }
                                              title="Copy all trade proposals for this employee as image"
                                            >
                                              <Copy className="w-3.5 h-3.5 text-slate-400" />{" "}
                                              Image
                                            </button>
                                            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-white border border-slate-200 px-2.5 py-1 rounded shadow-xs hover:text-swa-blue hover:border-swa-blue-light transition-colors font-sans">
                                              <span>
                                                {isEmployeeExpanded
                                                  ? "Hide Details"
                                                  : "Show Options"}
                                              </span>
                                              {isEmployeeExpanded ? (
                                                <ChevronUp className="w-3.5 h-3.5" />
                                              ) : (
                                                <ChevronDown className="w-3.5 h-3.5" />
                                              )}
                                            </div>
                                          </div>
                                        </div>
                                      </td>
                                    </tr>

                                    {/* Individual Trade Options for this Employee */}
                                    {isEmployeeExpanded &&
                                      partnerDateTrades.map((trade, idx) =>
                                        renderTradeRow(
                                          trade,
                                          idx,
                                          partnerName,
                                          dateStr,
                                        ),
                                      )}
                                  </React.Fragment>
                                );
                              },
                            );
                          })()}
                      </React.Fragment>
                    );
                  });
                };

                return (
                  <div className="overflow-auto flex-grow rounded-b-xl border-b border-slate-200">
                    <table className="w-full text-left text-sm whitespace-nowrap bg-white">
                      <thead className="bg-swa-blue text-white border-b border-swa-blue-dark text-[11px] font-bold uppercase tracking-wider sticky top-0 z-10 shadow-sm">
                        <tr>
                          <th className="px-6 py-4 w-[20%]">
                            Required Day Off
                            <br />
                            <span className="lowercase font-medium text-[9px]">
                              (I drop)
                            </span>
                          </th>
                          <th className="px-6 py-4 w-[35%]">
                            Partner's Context
                            <br />
                            <span className="lowercase font-medium text-[9px]">
                              (Pickup Preview)
                            </span>
                          </th>
                          <th className="px-6 py-4 w-[25%]">
                            My Context
                            <br />
                            <span className="lowercase font-medium text-[9px]">
                              (I pick up / take)
                            </span>
                          </th>
                          <th className="px-6 py-4 w-[20%]">Action Type</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {renderTableContent()}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </section>
          </>
        )}
      </main>

      {/* Auto-Optimize Results Modal */}
      {showOptimizeResults && (
        <div className="modal-overlay fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="modal-panel bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-200">
            <div className="px-6 py-4 border-b border-slate-200 flex justify-between items-center bg-slate-50">
              <div className="flex items-center gap-2">
                <span className="text-xl">✨</span>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm tracking-tight leading-tight">
                    AI Trade Optimizer
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Automatically recommending the 3 best trade partners
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowOptimizeResults(false)}
                className="text-slate-400 hover:text-slate-600 text-xl font-bold p-1 leading-none"
              >
                &times;
              </button>
            </div>

            <div className="p-6 flex-grow overflow-y-auto flex flex-col gap-4">
              {desiredDaysOff.length === 0 ? (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2.5">
                  <span className="text-base text-amber-600 leading-none mt-0.5">💡</span>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[12px] font-bold text-amber-800">
                      Optimize for Specific Days Off
                    </span>
                    <span className="text-[11px] text-amber-700 leading-normal font-medium">
                      You haven't selected any desired days off. We are showing general roster compatibility. Click dates on your calendar first to get precise trade recommendations!
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-blue-50 border border-blue-150 rounded-lg flex items-center gap-2.5">
                  <span className="text-base text-blue-600 leading-none">🎯</span>
                  <span className="text-[11px] text-blue-800 leading-tight font-semibold">
                    Optimizing matches for your <strong>{desiredDaysOff.length}</strong> desired day{desiredDaysOff.length !== 1 ? "s" : ""} off ({desiredDaysOff.join(", ")}).
                  </span>
                </div>
              )}

              {optimizedPartners.length === 0 ? (
                <div className="py-12 flex flex-col items-center justify-center text-center gap-2">
                  <span className="text-3xl text-slate-300">👥</span>
                  <span className="text-sm font-bold text-slate-700">No Partners Available</span>
                  <span className="text-xs text-slate-400 max-w-sm">
                    Ensure you have imported employee roster data to generate compatibility scores.
                  </span>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Top 3 Compatibility Matches
                  </span>

                  {optimizedPartners.map((partner, index) => (
                    <div
                      key={partner.name}
                      className={classNames(
                        "p-4 rounded-xl transition-all border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-sm",
                        partner.isHighestPotential
                          ? "border-indigo-400 bg-indigo-50/25 ring-2 ring-indigo-500/10"
                          : "border-slate-200 bg-white"
                      )}
                    >
                      <div className="flex items-start gap-3.5 flex-grow">
                        {/* Avatar */}
                        <div className={classNames(
                          "w-11 h-11 rounded-xl flex items-center justify-center font-black text-sm shadow-sm flex-shrink-0",
                          partner.isHighestPotential
                            ? "bg-gradient-to-br from-indigo-500 to-purple-600 text-white"
                            : "bg-slate-100 text-slate-700 border border-slate-200"
                        )}>
                          {partner.name.slice(0, 2).toUpperCase()}
                        </div>

                        <div className="flex flex-col gap-1 flex-grow">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-slate-900 text-[13px] leading-tight">
                              {partner.name}
                            </span>
                            {partner.isHighestPotential && (
                              <span className="bg-gradient-to-r from-amber-500 to-amber-600 text-white text-[8px] font-black px-1.5 py-0.5 rounded shadow-sm tracking-wider uppercase flex items-center gap-0.5">
                                👑 Highest Potential
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col gap-1 mt-1">
                            {partner.potentialDetails.length === 0 ? (
                              <span className="text-slate-400 text-[11px] font-medium italic">
                                General roster compatibility overlap
                              </span>
                            ) : (
                              partner.potentialDetails.map((detail: string, dIdx: number) => (
                                <span key={dIdx} className="text-slate-600 text-[11px] font-medium leading-relaxed flex items-start gap-1">
                                  <span className="text-slate-400 mt-0.5 select-none">•</span>
                                  <span>{detail}</span>
                                </span>
                              ))
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right Section: Score and Focus Button */}
                      <div className="flex flex-col items-end gap-2.5 w-full sm:w-auto flex-shrink-0">
                        <div className="flex flex-col items-end">
                          <div className="flex items-baseline gap-1">
                            <span className={classNames(
                              "font-black text-2xl tracking-tight leading-none",
                              partner.isHighestPotential ? "text-indigo-600" : "text-slate-800"
                            )}>
                              {partner.score}%
                            </span>
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                              Match
                            </span>
                          </div>
                          {partner.tradeCount > 0 && (
                            <span className="text-[10px] text-slate-500 font-bold mt-0.5 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200/50">
                              {partner.tradeCount} trade option{partner.tradeCount !== 1 ? "s" : ""}
                            </span>
                          )}
                        </div>

                        <button
                          onClick={() => {
                            setRecommendEmployeeFilter(partner.name);
                            setShowOptimizeResults(false);
                            // Scroll trade container into view
                            setTimeout(() => {
                              const el = document.getElementById("trade-proposals-section");
                              if (el) el.scrollIntoView({ behavior: "smooth" });
                            }, 100);
                          }}
                          className={classNames(
                            "w-full sm:w-auto px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all select-none text-center shadow-xs border",
                            partner.isHighestPotential
                              ? "bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-600 shadow-sm"
                              : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200"
                          )}
                        >
                          Focus & Filter Trades
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex justify-between items-center">
              <span className="text-[10px] text-slate-400 font-medium">
                Tip: Click Focus & Filter to view specific proposals below.
              </span>
              <button
                onClick={() => setShowOptimizeResults(false)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg shadow-sm transition-all select-none"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Modal */}
      {showImport && (
        <div className="modal-overlay fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="modal-panel bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-slate-200 flex justify-between items-center bg-slate-50">
              <h3 className="font-bold text-slate-900 text-sm tracking-tight">
                Import Data
              </h3>
              <button
                onClick={() => setShowImport(false)}
                className="text-slate-400 hover:text-slate-600 text-xl font-bold p-1"
              >
                &times;
              </button>
            </div>
            <div className="p-6 flex-grow overflow-y-auto flex flex-col gap-6">
              {/* Import Mode Selection */}
              <div className="flex flex-col gap-3 pb-6 border-b border-slate-100">
                <h4 className="font-semibold text-slate-800 text-sm">
                  Integration Mode
                </h4>
                <div className="grid grid-cols-2 gap-4">
                  <label
                    className={`relative flex items-center p-4 border rounded-xl cursor-pointer transition-all ${!appendMode ? "border-swa-blue bg-swa-blue-light/50 shadow-sm ring-1 ring-swa-blue/50" : "border-slate-200 hover:border-slate-300 bg-white"}`}
                  >
                    <input
                      type="radio"
                      name="importMode"
                      checked={!appendMode}
                      onChange={() => setAppendMode(false)}
                      className="hidden"
                    />
                    <div className="flex flex-col">
                      <span className="text-[13px] font-bold text-slate-900 mb-0.5">
                        Replace Roster
                      </span>
                      <span className="text-[11px] text-slate-500 font-medium leading-tight">
                        Clear out everything and start fresh with this new data.
                      </span>
                    </div>
                  </label>
                  <label
                    className={`relative flex items-center p-4 border rounded-xl cursor-pointer transition-all ${appendMode ? "border-swa-blue bg-swa-blue-light/50 shadow-sm ring-1 ring-swa-blue/50" : "border-slate-200 hover:border-slate-300 bg-white"}`}
                  >
                    <input
                      type="radio"
                      name="importMode"
                      checked={appendMode}
                      onChange={() => setAppendMode(true)}
                      className="hidden"
                    />
                    <div className="flex flex-col">
                      <span className="text-[13px] font-bold text-slate-900 mb-0.5">
                        Append Roster
                      </span>
                      <span className="text-[11px] text-slate-500 font-medium leading-tight">
                        Keep current days and add these new dates to the end.
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              {/* File Upload Area */}
              <div>
                <h4 className="font-semibold text-slate-800 text-sm mb-2">
                  Upload File
                </h4>
                <div className="mb-3 p-3 bg-swa-blue-light/50 border border-swa-blue/20 text-slate-700 text-xs rounded-lg leading-relaxed">
                  <strong className="text-swa-blue-dark">RosterApps Tip:</strong> To get everyone&apos;s schedules, run the <strong className="text-slate-900">Clean Calendar</strong> report in RosterApps and <strong className="text-slate-900">export with Excel</strong>, then upload that file below.
                </div>
                {uploadError && (
                  <div className="mb-3 p-3 bg-red-50 border border-red-200 text-red-700 text-[12px] font-bold rounded-lg flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{uploadError}</span>
                  </div>
                )}
                {isProcessingImage || uploadProgress !== null ? (
                  <div className="flex flex-col items-center justify-center p-6 bg-slate-50 border-2 border-dashed border-swa-blue-light rounded-lg min-h-[140px]">
                    {currentUploadFile && (
                      <span className="text-[12px] font-bold text-swa-blue-dark mb-3 block text-center bg-swa-blue-light border border-swa-silver px-3 py-1 rounded-full text-ellipsis overflow-hidden max-w-full">
                        {currentUploadFile}
                      </span>
                    )}
                    {uploadProgress !== null && uploadProgress < 100 ? (
                      <div className="w-full max-w-xs flex flex-col gap-2">
                        <div className="flex justify-between text-[11px] font-bold text-swa-blue-dark uppercase tracking-wider">
                          <span>
                            {currentUploadFile
                              ? "Processing Batch..."
                              : "Uploading..."}
                          </span>
                          <span>{uploadProgress}%</span>
                        </div>
                        <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                          <div
                            className="bg-swa-blue h-2 transition-all duration-300"
                            style={{ width: `${uploadProgress}%` }}
                          ></div>
                        </div>
                      </div>
                    ) : isProcessingImage ? (
                      <div className="flex flex-col items-center">
                        <CalendarSync className="w-8 h-8 text-swa-blue animate-spin mb-3" />
                        <span className="text-[13px] font-bold text-swa-blue-dark">
                          Analyzing schedule image with Gemini AI...
                        </span>
                        <span className="text-[11px] text-swa-blue-dark font-medium text-center mt-2 max-w-sm">
                          This typically takes 5–15 seconds to correctly
                          transcribe the rows, dates, and times.
                        </span>
                      </div>
                    ) : (
                      <div className="w-full max-w-xs flex flex-col gap-2">
                        <div className="flex justify-between text-[11px] font-bold text-green-700 uppercase tracking-wider">
                          <span>Processing Complete</span>
                          <span>100%</span>
                        </div>
                        <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                          <div className="bg-swa-yellow h-2 w-full transition-all duration-300"></div>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <label className="border-2 border-dashed border-slate-300 rounded-lg p-6 flex flex-col items-center justify-center bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer group min-h-[140px]">
                    <Upload className="w-8 h-8 text-slate-400 group-hover:text-swa-blue mb-3 transition-colors" />
                    <span className="text-[11px] bg-swa-blue-light text-swa-blue-dark px-2 py-0.5 rounded-full font-bold uppercase tracking-wider mb-2">
                      Annual Upload Supported
                    </span>
                    <span className="text-[13px] font-medium text-slate-600 text-center">
                      Click to select calendar files (Excel, CSV, or Images)
                    </span>
                    <span className="text-[11px] text-slate-400 font-medium text-center mt-1">
                      You can select and upload multiple files at once
                    </span>
                    <input
                      type="file"
                      accept=".xlsx, .xls, .xlsm, .xlsb, .xltx, .xltm, .csv, .txt, .tsv, image/png, image/jpeg, image/jpg, image/webp"
                      className="hidden"
                      ref={fileInputRef}
                      onChange={handleFileUpload}
                      multiple
                    />
                  </label>
                )}
              </div>

              <div className="flex items-center gap-4">
                <div className="h-px bg-slate-200 flex-grow"></div>
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  OR PASTE GRID DIRECTLY
                </span>
                <div className="h-px bg-slate-200 flex-grow"></div>
              </div>

              <div>
                <p className="text-[13px] font-medium text-slate-600 mb-2">
                  Paste your schedule grid below.
                </p>
                <textarea
                  className="w-full h-48 border border-slate-300 rounded-lg p-4 font-mono text-[13px] text-slate-700 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-swa-blue focus:outline-none focus:border-swa-blue transition-colors shadow-inner"
                  defaultValue=""
                  id="import-textarea"
                />
              </div>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-between items-center gap-3">
              <span className="text-[11px] text-slate-500 font-medium max-w-[200px]">
                {appendMode
                  ? "Will add these dates to your roster."
                  : "Will replace your current roster entirely."}
              </span>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowImport(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 bg-white hover:bg-slate-50 font-bold text-[13px] transition-colors shadow-sm"
                >
                  Cancel
                </button>
                <button
                  onClick={() =>
                    handleImportText(
                      (
                        document.getElementById(
                          "import-textarea",
                        ) as HTMLTextAreaElement
                      ).value,
                    )
                  }
                  className="px-4 py-2 bg-swa-blue-dark rounded-lg text-white hover:bg-swa-blue font-bold text-[13px] transition-colors flex items-center gap-2 shadow-sm"
                >
                  <CalendarSync className="w-4 h-4" />
                  {appendMode ? "Append Roster" : "Replace Roster"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Double Shift Option Selection Modal Popup */}
      {doubleShiftPopupDate && (
        (() => {
          const clickedDate = doubleShiftPopupDate;
          const day = me?.schedule[clickedDate];
          const shifts = day?.shifts || [];
          const isCurrentlySelected = desiredDaysOff.includes(clickedDate);
          
          return (
            <div className="modal-overlay fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div 
                className="modal-panel bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden flex flex-col border border-slate-100 transform scale-100 transition-all"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header */}
                <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                  <h3 className="font-extrabold text-slate-900 text-[13px] uppercase tracking-wider flex items-center gap-2">
                    <CalendarRange className="w-4 h-4 text-swa-blue" />
                    Double Shift Trade Options
                  </h3>
                  <button
                    onClick={() => setDoubleShiftPopupDate(null)}
                    className="text-slate-400 hover:text-slate-600 text-xl font-bold p-1 leading-none transition-colors"
                  >
                    &times;
                  </button>
                </div>

                {/* Body */}
                <div className="p-5 flex flex-col gap-4">
                  <div className="text-center bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 self-center">
                    <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-0.5">
                      Date Selected
                    </p>
                    <p className="text-[13px] font-black text-swa-blue-dark">
                      {clickedDate}
                    </p>
                  </div>

                  <p className="text-[11.5px] text-slate-600 font-medium leading-relaxed text-center">
                    You have multiple shifts scheduled on this date. Choose which shift(s) you would like to trade away.
                  </p>

                  <div className="flex flex-col gap-2.5 mt-1">
                    {shifts.map((s, idx) => {
                      const shiftStr = `${s.startTime}-${s.endTime}`;
                      const isOnlyThisSelected = isCurrentlySelected && doubleShiftGiveAway[clickedDate] === shiftStr;

                      return (
                        <button
                          key={idx}
                          id={`double-shift-opt-s${idx}`}
                          onClick={() => {
                            setDesiredDaysOff(prev => {
                              if (!prev.includes(clickedDate)) {
                                return [...prev, clickedDate];
                              }
                              return prev;
                            });
                            setDoubleShiftGiveAway(prev => ({
                              ...prev,
                              [clickedDate]: shiftStr
                            }));
                            setDoubleShiftPopupDate(null);
                          }}
                          className={classNames(
                            "flex items-center justify-between p-3.5 border rounded-xl cursor-pointer text-left transition-all hover:bg-slate-50/50 group w-full",
                            isOnlyThisSelected
                              ? "border-swa-blue bg-swa-blue-light/30 shadow-sm ring-2 ring-swa-blue"
                              : "border-slate-200"
                          )}
                        >
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">
                              Shift Preference {idx + 1}
                            </span>
                            <span className="text-[12.5px] font-black text-slate-800 flex items-center gap-1.5">
                              {s.startTime} - {s.endTime}
                              {isOvertimeShift(s) && (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-orange-600 text-white uppercase tracking-wider">
                                  OT
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleShiftOvertime(activeUserName, clickedDate, s);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  toggleShiftOvertime(activeUserName, clickedDate, s);
                                }
                              }}
                              className={classNames(
                                "text-[9px] font-black px-2 py-0.5 rounded uppercase tracking-wider border transition-colors cursor-pointer",
                                isOvertimeShift(s)
                                  ? "bg-orange-600 text-white border-orange-700 hover:bg-orange-700"
                                  : "bg-slate-50 text-slate-500 border-slate-300 hover:bg-orange-50 hover:text-orange-700 hover:border-orange-300",
                              )}
                              title={isOvertimeShift(s) ? "Remove Overtime designation" : "Mark shift as Overtime"}
                            >
                              {isOvertimeShift(s) ? "OT ✓" : "+ OT"}
                            </span>
                            <span className={classNames(
                              "text-[9px] font-black px-2 py-0.5 rounded uppercase tracking-wider",
                              s.shiftClass === "AM"
                                ? "bg-amber-100 text-amber-700 border border-amber-200"
                                : s.shiftClass === "PM"
                                  ? "bg-indigo-100 text-indigo-700 border border-indigo-200"
                                  : "bg-purple-100 text-purple-700 border border-purple-200"
                            )}>
                              {s.shiftClass}
                            </span>
                          </div>
                        </button>
                      );
                    })}

                    <button
                      id="double-shift-opt-both"
                      onClick={() => {
                        setDesiredDaysOff(prev => {
                          if (!prev.includes(clickedDate)) {
                            return [...prev, clickedDate];
                          }
                          return prev;
                        });
                        setDoubleShiftGiveAway(prev => ({
                          ...prev,
                          [clickedDate]: 'both'
                        }));
                        setDoubleShiftPopupDate(null);
                      }}
                      className={classNames(
                        "flex flex-col gap-0.5 p-3.5 border rounded-xl cursor-pointer text-left transition-all hover:bg-slate-50/50 w-full",
                        isCurrentlySelected && doubleShiftGiveAway[clickedDate] === 'both'
                          ? "border-swa-blue bg-swa-blue-light/30 shadow-sm ring-2 ring-swa-blue"
                          : "border-slate-200"
                      )}
                    >
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">
                        Full Option
                      </span>
                      <span className="text-[12.5px] font-black text-slate-800">
                        Trade Both Shifts (Full Day Off)
                      </span>
                    </button>
                  </div>
                </div>

                {/* Footer */}
                <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex gap-2 justify-end">
                  {isCurrentlySelected && (
                    <button
                      onClick={() => {
                        setDesiredDaysOff(prev => prev.filter(d => d !== clickedDate));
                        setDoubleShiftGiveAway(prev => {
                          const copy = { ...prev };
                          delete copy[clickedDate];
                          return copy;
                        });
                        setDoubleShiftPopupDate(null);
                      }}
                      className="mr-auto px-3.5 py-1.5 border border-red-250 rounded-lg text-red-600 bg-white hover:bg-red-50 text-[11.5px] font-bold transition-all shadow-sm"
                    >
                      Deselect Day
                    </button>
                  )}
                  <button
                    onClick={() => setDoubleShiftPopupDate(null)}
                    className="px-3.5 py-1.5 border border-slate-300 rounded-lg text-slate-700 bg-white hover:bg-slate-50 text-[11.5px] font-bold transition-all shadow-sm"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          );
        })()
      )}

      {/* Coworker Crew Details Modal Popup */}
      {selectedCrewModalDate && coworkersOnModalDate && (
        <div className="modal-overlay fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div 
            className="modal-panel bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col border border-slate-100 transform scale-100 transition-all max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex justify-between items-center bg-slate-50 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-swa-blue-light text-swa-blue-dark rounded-lg">
                  <span className="text-xl">👥</span>
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-950 text-sm tracking-tight flex items-center gap-2">
                    Scheduled Crew Details: <span className="text-swa-blue font-black font-mono">{selectedCrewModalDate}</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium font-sans">
                    Compare schedule times with coworkers on this trade date.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedCrewModalDate(null)}
                className="text-slate-400 hover:text-slate-600 text-2xl font-bold p-1 leading-none transition-colors"
              >
                &times;
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-6 overflow-y-auto flex flex-col gap-6">
              {/* Active User's Own Shift on this selected day */}
              <div className="bg-slate-50 border border-slate-150 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs shrink-0">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-white rounded border border-slate-200/80">
                    <span className="text-sm">⏰</span>
                  </div>
                  <div>
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-0.5">
                      Your Shift Schedule
                    </span>
                    {coworkersOnModalDate.myShifts.length > 0 ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        {coworkersOnModalDate.myShifts.map((myShift, i) => {
                          const followsMid = myShift.shiftClass === "AM" && isAmFollowingMid(me, selectedCrewModalDate, dates);
                          return (
                            <div key={i} className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-800 text-sm font-sans">
                                {myShift.startTime} - {myShift.endTime}
                              </span>
                              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider ${getShiftColor(myShift.shiftClass, followsMid)}`}>
                                {myShift.shiftClass} Shift {followsMid && "⚠️"}
                              </span>
                              {isSeniorShift(myShift) ? (
                                <span className="text-[9px] font-black px-2 py-0.5 rounded uppercase tracking-wider bg-amber-500 text-white border border-amber-600 shadow-[0_1px_2px_rgba(217,119,6,0.2)] flex items-center gap-1 shrink-0">
                                  👑 SR Senior
                                </span>
                              ) : (
                                <span className="text-[9px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-300 flex items-center gap-1 shrink-0">
                                  👤 Floor
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  toggleShiftOvertime(activeUserName, selectedCrewModalDate, myShift)
                                }
                                className={classNames(
                                  "text-[9px] font-black px-2 py-0.5 rounded uppercase tracking-wider border transition-colors cursor-pointer shrink-0",
                                  isOvertimeShift(myShift)
                                    ? "bg-orange-600 text-white border-orange-700 hover:bg-orange-700"
                                    : "bg-white text-slate-500 border-slate-300 hover:bg-orange-50 hover:text-orange-700 hover:border-orange-300",
                                )}
                                title={isOvertimeShift(myShift) ? "Remove Overtime designation" : "Mark this shift as Overtime"}
                              >
                                {isOvertimeShift(myShift) ? "OT Overtime" : "+ Mark OT"}
                              </button>
                              {followsMid && (
                                <span className="text-[10px] font-bold text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded">
                                  🚨 MID→AM Short sleep
                                </span>
                              )}
                              <span className="text-slate-500 text-xs italic">
                                ({myShift.role})
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="font-bold text-slate-400 text-sm uppercase tracking-wide">
                        Scheduled OFF
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Grid or Columns list of Employees */}
              <div className="flex flex-col gap-6">
                {/* 1. On My Shift Crew */}
                <div>
                  <h4 className="font-extrabold text-xs uppercase tracking-wider text-green-700 mb-3 flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse"></span>
                    On My Current Shift Time ({coworkersOnModalDate.sameShiftCrew.length})
                    <span className="text-[10px] font-normal text-slate-400 normal-case ml-1 font-sans">
                      (Exact match times: {coworkersOnModalDate.myShifts.map(s => `${s.startTime}-${s.endTime}`).join(", ") || "None"})
                    </span>
                  </h4>
                  
                  {coworkersOnModalDate.sameShiftCrew.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {coworkersOnModalDate.sameShiftCrew.map(({ employee, shift, tradeCountOnDate }) => {
                        const followsMid = shift.shiftClass === "AM" && isAmFollowingMid(employee, selectedCrewModalDate, dates);
                        return (
                          <div
                            key={employee.name}
                            className={classNames(
                              "border p-3.5 rounded-xl flex flex-col justify-between shadow-xs transition-colors",
                              followsMid
                                ? "border-red-350 bg-red-50/20 hover:border-red-400"
                                : "border-slate-200 bg-white hover:border-green-300"
                            )}
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2 mb-2">
                                <div className="flex items-center gap-2 truncate">
                                  <div className={classNames(
                                    "w-6.5 h-6.5 rounded-full flex items-center justify-center font-bold text-[10px] uppercase tracking-wider border shrink-0",
                                    followsMid
                                      ? "bg-red-50 text-red-700 border-red-200"
                                      : "bg-green-50 text-green-700 border-green-200"
                                  )}>
                                    {employee.name.slice(0, 2)}
                                  </div>
                                  <span className="font-bold text-slate-900 text-xs tracking-tight truncate" title={employee.name}>
                                    {employee.name}
                                  </span>
                                </div>
                                {followsMid ? (
                                  <span className="text-[8px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider text-red-700 bg-red-50 border border-red-200 animate-pulse">
                                    🚨 MID→AM
                                  </span>
                                ) : (
                                  <span className="text-[8px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider text-green-700 bg-green-50 border border-green-200">
                                    Exact Match
                                  </span>
                                )}
                              </div>

                              <div className="border-t border-slate-100 pt-2 flex flex-col gap-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-slate-700">
                                    {shift.startTime} - {shift.endTime}
                                  </span>
                                  <span className={`text-[8.5px] font-extrabold px-1.5 py-0.2 rounded uppercase tracking-wider ${getShiftColor(shift.shiftClass, followsMid)}`}>
                                    {shift.shiftClass}
                                  </span>
                                  {isSeniorShift(shift) ? (
                                    <span className="text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-wider bg-amber-500 text-white border border-amber-600 shadow-[0_1px_2px_rgba(217,119,6,0.2)] shrink-0 font-sans">
                                      👑 SR
                                    </span>
                                  ) : (
                                    <span className="text-[8px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-300 shrink-0 font-sans">
                                      👤 Floor
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      toggleShiftOvertime(employee.name, selectedCrewModalDate, shift)
                                    }
                                    className={classNames(
                                      "text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-wider border transition-colors cursor-pointer shrink-0 font-sans",
                                      isOvertimeShift(shift)
                                        ? "bg-orange-600 text-white border-orange-700 hover:bg-orange-700"
                                        : "bg-slate-50 text-slate-500 border-slate-300 hover:bg-orange-50 hover:text-orange-700 hover:border-orange-300",
                                    )}
                                    title={isOvertimeShift(shift) ? "Remove Overtime designation" : "Mark coworker shift as Overtime"}
                                  >
                                    {isOvertimeShift(shift) ? "OT" : "+OT"}
                                  </button>
                                </div>
                                <span className="text-[10px] text-slate-500 italic truncate" title={shift.role}>
                                  {shift.role}
                                </span>
                              </div>
                            </div>

                            <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
                              <span className="text-[9.5px] text-slate-400 font-medium">
                                {tradeCountOnDate} potential match swaps
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center text-slate-400 text-xs font-medium">
                      No coworkers found on your identical shift time for this day.
                    </div>
                  )}
                </div>

                {/* 2. On Other Shifts Crew */}
                <div>
                  <h4 className="font-extrabold text-xs uppercase tracking-wider text-slate-700 mb-3 flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-indigo-500"></span>
                    On Other Shifts ({coworkersOnModalDate.otherShiftsCrew.length})
                  </h4>

                  {coworkersOnModalDate.otherShiftsCrew.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {coworkersOnModalDate.otherShiftsCrew.map(({ employee, shift, tradeCountOnDate }) => {
                        const followsMid = shift.shiftClass === "AM" && isAmFollowingMid(employee, selectedCrewModalDate, dates);
                        return (
                          <div
                            key={employee.name}
                            className={classNames(
                              "border p-3.5 rounded-xl flex flex-col justify-between shadow-xs transition-colors",
                              followsMid
                                ? "border-red-300 bg-red-50/20 hover:border-red-400"
                                : "border-slate-200 bg-white hover:border-indigo-300"
                            )}
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2 mb-2">
                                <div className="flex items-center gap-2 truncate">
                                  <div className={classNames(
                                    "w-6.5 h-6.5 rounded-full flex items-center justify-center font-bold text-[10px] uppercase tracking-wider border shrink-0",
                                    followsMid
                                      ? "bg-red-50 text-red-700 border-red-200"
                                      : "bg-slate-100 text-slate-600 border-slate-250"
                                  )}>
                                    {employee.name.slice(0, 2)}
                                  </div>
                                  <span className="font-bold text-slate-900 text-xs tracking-tight truncate" title={employee.name}>
                                    {employee.name}
                                  </span>
                                </div>
                                {followsMid && (
                                  <span className="text-[8px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider text-red-700 bg-red-50 border border-red-200 animate-pulse">
                                    🚨 MID→AM
                                  </span>
                                )}
                              </div>

                              <div className="border-t border-slate-100 pt-2 flex flex-col gap-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-slate-700 font-sans">
                                    {shift.startTime} - {shift.endTime}
                                  </span>
                                  <span className={`text-[8.5px] font-extrabold px-1.5 py-0.2 rounded uppercase tracking-wider ${getShiftColor(shift.shiftClass, followsMid)}`}>
                                    {shift.shiftClass}
                                  </span>
                                  {isSeniorShift(shift) ? (
                                    <span className="text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-wider bg-amber-500 text-white border border-amber-600 shadow-[0_1px_2px_rgba(217,119,6,0.2)] shrink-0 font-sans">
                                      👑 SR
                                    </span>
                                  ) : (
                                    <span className="text-[8px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-300 shrink-0 font-sans">
                                      👤 Floor
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      toggleShiftOvertime(employee.name, selectedCrewModalDate, shift)
                                    }
                                    className={classNames(
                                      "text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-wider border transition-colors cursor-pointer shrink-0 font-sans",
                                      isOvertimeShift(shift)
                                        ? "bg-orange-600 text-white border-orange-700 hover:bg-orange-700"
                                        : "bg-slate-50 text-slate-500 border-slate-300 hover:bg-orange-50 hover:text-orange-700 hover:border-orange-300",
                                    )}
                                    title={isOvertimeShift(shift) ? "Remove Overtime designation" : "Mark coworker shift as Overtime"}
                                  >
                                    {isOvertimeShift(shift) ? "OT" : "+OT"}
                                  </button>
                                </div>
                                <span className="text-[10px] text-slate-500 italic truncate" title={shift.role}>
                                  {shift.role}
                                </span>
                              </div>
                            </div>

                            <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
                              <span className="text-[9.5px] text-slate-400 font-medium">
                                {tradeCountOnDate} potential match swaps
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center text-slate-400 text-xs font-medium">
                      No coworkers scheduled on other shifts for this day.
                    </div>
                  )}
                </div>

                {/* 3. OFF Duty Crew */}
                <div>
                  <h4 className="font-extrabold text-xs uppercase tracking-wider text-slate-605 mb-3 flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                    OFF Duty ({coworkersOnModalDate.offCrew.length})
                  </h4>

                  {coworkersOnModalDate.offCrew.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {coworkersOnModalDate.offCrew.map(({ employee, tradeCountOnDate }) => (
                        <div
                          key={employee.name}
                          className="border border-slate-200 bg-white p-3.5 rounded-xl flex flex-col justify-between shadow-xs transition-colors hover:border-amber-300"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2 mb-2">
                              <div className="flex items-center gap-2 truncate">
                                <div className="w-6.5 h-6.5 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center font-bold text-[10px] uppercase tracking-wider border border-amber-200 shrink-0">
                                  {employee.name.slice(0, 2)}
                                </div>
                                <div className="flex flex-col truncate">
                                  <span className="font-bold text-slate-900 text-xs tracking-tight truncate" title={employee.name}>
                                    {employee.name}
                                  </span>
                                  {hasSeniorShifts(employee) ? (
                                    <span className="text-[8px] font-extrabold text-purple-700 uppercase tracking-widest mt-0.5 flex items-center gap-0.5">
                                      👑 Senior
                                    </span>
                                  ) : (
                                    <span className="text-[8px] font-extrabold text-slate-400 uppercase tracking-widest mt-0.5 flex items-center gap-0.5">
                                      👤 Floor
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className="text-[8px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider text-slate-400 bg-slate-100 border border-slate-200">
                                OFF Duty
                              </span>
                            </div>
                          </div>

                          <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
                            <span className="text-[9.5px] text-slate-400 font-medium">
                              {tradeCountOnDate} potential match swaps
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center text-slate-400 text-xs font-medium">
                      No coworkers off-duty on this day.
                    </div>
                  )}
                </div>

                {/* 4. Not Able to Work the Shift (Collapsible) */}
                <div className="border border-slate-200 bg-slate-50/40 rounded-xl overflow-hidden mt-1">
                  <button
                    type="button"
                    onClick={() => setIsUnableListExpanded(!isUnableListExpanded)}
                    className="w-full px-5 py-4 bg-slate-100/70 hover:bg-slate-100 duration-150 flex items-center justify-between text-left font-extrabold text-xs uppercase tracking-wider text-slate-700 border-b border-slate-200 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-swa-red"></span>
                      Not Able to Work the Shift ({coworkersOnModalDate.unableCrew.length})
                    </div>
                    <span className="text-slate-500 font-bold font-sans text-xs flex items-center gap-1 bg-white border border-slate-200/50 rounded-md px-2 py-0.5 shadow-xs shrink-0">
                      {isUnableListExpanded ? "COLLAPSE ▲" : "EXPAND ▼"}
                    </span>
                  </button>

                  {isUnableListExpanded && (
                    <div className="p-5 bg-white flex flex-col gap-3">
                      {coworkersOnModalDate.unableCrew.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                          {coworkersOnModalDate.unableCrew.map(({ employee, reasons, tradeCountOnDate }) => (
                            <div
                              key={employee.name}
                              className="border border-slate-200 bg-white p-3.5 rounded-xl flex flex-col justify-between shadow-xs hover:border-red-200 transition-colors"
                            >
                              <div>
                                <div className="flex items-start justify-between gap-2 mb-2">
                                  <div className="flex items-center gap-2 truncate">
                                    <div className="w-6.5 h-6.5 rounded-full bg-red-50 text-red-700 flex items-center justify-center font-bold text-[10px] uppercase tracking-wider border border-red-200 shrink-0">
                                      {employee.name.slice(0, 2)}
                                    </div>
                                    <div className="flex flex-col truncate">
                                      <span className="font-bold text-slate-900 text-xs tracking-tight truncate" title={employee.name}>
                                        {employee.name}
                                      </span>
                                      {hasSeniorShifts(employee) ? (
                                        <span className="text-[8px] font-extrabold text-purple-700 uppercase tracking-widest mt-0.5 flex items-center gap-0.5">
                                          👑 Senior
                                        </span>
                                      ) : (
                                        <span className="text-[8px] font-extrabold text-slate-400 uppercase tracking-widest mt-0.5 flex items-center gap-0.5">
                                          👤 Floor
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <span className="text-[8px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider text-red-700 bg-red-50 border border-red-200 shrink-0">
                                    Ineligible
                                  </span>
                                </div>

                                <div className="border-t border-slate-100 pt-2 flex flex-col gap-1.5">
                                  <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                                    Inability Reasons:
                                  </div>
                                  <ul className="list-disc list-inside text-[10px] text-slate-500 font-medium font-sans flex flex-col gap-1 pl-1">
                                    {reasons.map((reason, rIdx) => (
                                      <li key={rIdx} className="leading-normal list-none flex items-start gap-1 pb-1 border-b border-dashed border-slate-100 last:border-0 last:pb-0">
                                        <span className="text-swa-red select-none">❌</span>
                                        <span className="text-slate-600 font-sans leading-tight mt-0.5">{reason}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              </div>

                              <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-slate-400 text-[10px] font-semibold font-sans">
                                <span>{tradeCountOnDate} trade request{tradeCountOnDate !== 1 ? 's' : ''} on this day</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center text-slate-400 text-xs font-medium">
                          All listed coworkers are potential candidates to work the shift!
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex gap-2 justify-end shrink-0">
              <button
                onClick={() => setSelectedCrewModalDate(null)}
                className="px-4 py-2 bg-swa-blue-dark hover:bg-swa-blue text-white rounded-lg font-bold text-[12.5px] transition-colors shadow-sm"
              >
                Close Crew View
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step-by-Step Directions Modal */}
      <DirectionsModal
        isOpen={showDirections}
        onClose={() => setShowDirections(false)}
        initialSection={directionsSection}
      />

      {/* Propose Target Week Planner Modal */}
      <WeekPlannerModal
        isOpen={showWeekPlanner}
        onClose={() => setShowWeekPlanner(false)}
        me={me}
        employees={employees}
        dates={dates}
        allowDoubles={allowDoubles}
        filters={filters}
        allowShortbacks={allowShortbacks}
        protectedDays={computedProtectedDays}
        allowSplitDaysOff={allowSplitDaysOff}
        protectTwoDaysOff={protectTwoDaysOff}
        protectSingleDaysOff={protectSingleDaysOff}
        coworkerAllowSplitDaysOff={coworkerAllowSplitDaysOff}
        coworkerProtectTwoDaysOff={coworkerProtectTwoDaysOff}
        coworkerProtectSingleDaysOff={coworkerProtectSingleDaysOff}
        coworkerAllowShortbacks={coworkerAllowShortbacks}
        onApplyPlanToCalendar={handleApplyWeekPlanToCalendar}
        onLoadPlanDaysIntoFinder={handleLoadWeekPlanIntoFinder}
      />

      {/* Account & Cloud Saves Modal */}
      {authUser && (
        <AccountModal
          isOpen={showAccountModal}
          onClose={() => setShowAccountModal(false)}
          user={authUser}
          hasRosterLoaded={employees.length > 0}
          currentSessionId={currentCloudSessionId}
          currentSessionLabel={currentCloudSessionLabel}
          savedSessions={savedSessions}
          isLoadingSessions={isLoadingSessions}
          isSavingCloud={isSavingCloud}
          cloudError={cloudError}
          cloudSuccess={cloudSuccess}
          onSaveSession={handleSaveCloudSession}
          onLoadSession={handleLoadCloudSession}
          onDeleteSession={handleDeleteCloudSession}
          onSignOut={handleGoogleSignOut}
        />
      )}

      {/* Subtle Persistent Footer Disclaimer */}
      <footer className="mt-auto border-t border-slate-200 bg-white/90 px-4 sm:px-6 py-3">
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-2 text-center sm:text-left">
            <Shield className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>
              <strong className="text-slate-700">Use at your own risk.</strong>{" "}
              Always export &amp; upload a fresh, clean RosterApps calendar schedule before proposing trades, and verify all swaps directly in RosterApps.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowDisclaimerManual(true)}
            className="text-swa-blue hover:text-swa-blue-dark font-semibold underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            View Disclaimer
          </button>
        </div>
      </footer>

      {/* Acknowledgeable Use-At-Your-Own-Risk & Fresh Schedule Disclaimer Popup */}
      <DisclaimerModal
        isOpen={
          showDisclaimerManual ||
          (authReady && !isLoadingSessions && !disclaimerAck.acknowledged)
        }
        isAcknowledged={disclaimerAck.acknowledged}
        acknowledgedAtMs={disclaimerAck.acknowledgedAtMs}
        isSignedIn={Boolean(authUser)}
        isSaving={isSavingDisclaimer}
        onAcknowledge={handleAcknowledgeDisclaimer}
        onClose={
          disclaimerAck.acknowledged
            ? () => setShowDisclaimerManual(false)
            : undefined
        }
      />
    </div>
  );
}

function ShiftPill({
  info,
  getShiftColor,
  name,
  size = "sm",
  followsMid = false,
  role,
  isOvertime = false,
}: {
  info: string;
  getShiftColor: (sc: ShiftClass, isAmFollowingMid?: boolean) => string;
  name?: string;
  size?: "sm" | "lg" | "xl";
  followsMid?: boolean;
  role?: string;
  isOvertime?: boolean;
}) {
  if (!info || typeof info !== "string") return null;
  const match = info.match(/\((AM|PM|MID)\)/);
  const shiftClass = match ? (match[1] as ShiftClass) : undefined;
  const isRed = shiftClass === "AM" && followsMid;
  const color = shiftClass
    ? getShiftColor(shiftClass, isRed)
    : "bg-slate-100 text-slate-500";
  const displayInfo = info.replace(/\s*\((AM|PM|MID)\)/, "");

  return (
    <div className="flex flex-col gap-1 w-max">
      {name && (
        <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest bg-slate-100/80 rounded px-1 min-w-max border border-slate-200">
          {name} {isRed && "⚠️"}
        </span>
      )}
      <div
        className={classNames(
          "flex items-center gap-1.5 rounded border border-slate-200 shadow-sm w-max",
          color,
          isRed && "border-red-650 animate-pulse",
          size === "xl"
            ? "px-4 py-2"
            : size === "lg"
              ? "px-3 py-1.5"
              : "px-2 py-0.5",
        )}
      >
        <span
          className={classNames(
            "font-bold uppercase tracking-wide",
            size === "xl"
              ? "text-[16px]"
              : size === "lg"
                ? "text-[14px]"
                : "text-[10px]",
          )}
        >
          {displayInfo} {isRed && "🚨"}
        </span>
        {shiftClass && (
          <span
            className={classNames(
              "font-extrabold rounded-sm tracking-wide bg-white/60",
              size === "xl"
                ? "text-[14px] px-2 py-0.5"
                : size === "lg"
                  ? "text-[12px] px-1.5 py-0.5"
                  : "text-[9px] px-1",
            )}
          >
            {shiftClass}
          </span>
        )}
        {role && (
          <span
            className={classNames(
              "font-extrabold rounded-sm tracking-wide shrink-0",
              isSeniorShift({ role } as any)
                ? "bg-amber-500 text-white border border-amber-600 shadow-[0_1px_2px_rgba(217,119,6,0.2)] font-black"
                : "bg-slate-100 text-slate-700 border border-slate-300 font-extrabold",
              size === "xl"
                ? "text-[12px] px-2.5 py-1"
                : size === "lg"
                  ? "text-[10px] px-2 py-0.5"
                  : "text-[8px] px-1.5 py-0.5",
            )}
            title={role}
          >
            {isSeniorShift({ role } as any) ? "👑 SR" : "👤 Floor"}
          </span>
        )}
        {isOvertime && (
          <span
            className={classNames(
              "font-black rounded-sm tracking-wider uppercase shrink-0 bg-orange-600 text-white border border-orange-700 shadow-xs",
              size === "xl"
                ? "text-[12px] px-2.5 py-1"
                : size === "lg"
                  ? "text-[10px] px-2 py-0.5"
                  : "text-[8px] px-1.5 py-0.5",
            )}
            title="Overtime Shift"
          >
            OT
          </span>
        )}
      </div>
    </div>
  );
}
