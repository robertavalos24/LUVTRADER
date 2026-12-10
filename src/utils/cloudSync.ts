import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType, type User } from "../firebase";
import type { Shift } from "../types";

export interface UserPreferences {
  allowDoubles: boolean;
  allowShortbacks: boolean;
  allowSplitDaysOff: boolean;
  protectTwoDaysOff: boolean;
  protectSingleDaysOff: boolean;
  protectTradedDaysOff: boolean;
  coworkerAllowSplitDaysOff: boolean;
  coworkerProtectTwoDaysOff: boolean;
  coworkerProtectSingleDaysOff: boolean;
  coworkerAllowShortbacks: boolean;
  outcomeFilter: "All" | "Direct Swap" | "Cross-Day Swap";
  filterAM: boolean;
  filterPM: boolean;
  filterMID: boolean;
  isHolidayMode: boolean;
  calendarColoring: "default" | "shiftType";
  viewGrouping: "employee" | "date";
  onShiftOnly: boolean;
}

export interface UserProfileData {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  activeUserName: string;
  preferences: UserPreferences;
  disclaimerAcknowledged: boolean;
  disclaimerVersion: string;
  disclaimerAcknowledgedAtMs: number | null;
  updatedAtMs: number | null;
}

export interface SavedSessionSummary {
  id: string;
  label: string;
  activeUserName: string;
  employeeCount: number;
  dateCount: number;
  pageCount: number;
  updatedAtMs: number | null;
}

export interface WorkspaceSnapshot {
  label: string;
  activeUserName: string;
  employeeCount: number;
  dateCount: number;
  rawGrids: string[][][];
  desiredDaysOffMap: Record<string, string[]>;
  desiredWorkDaysMap: Record<string, string[]>;
  protectedDaysMap: Record<string, string[]>;
  doubleShiftGiveAwayMap: Record<string, Record<string, string>>;
  overtimeOverrides: Record<string, boolean>;
  shiftOverrides: Record<string, Record<string, Shift[]>>;
}

const ROWS_PER_PAGE = 40;
const MAX_PAGES = 200;
const MAX_CELLS_PER_ROW = 400;
const MAX_CELL_CHARS = 1000;

function clampStr(val: string | null | undefined, maxLen: number): string {
  if (!val) return "";
  return String(val).slice(0, maxLen);
}

export function sanitizeSessionId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 80);
  return cleaned.length > 0 ? cleaned : `session_${Date.now()}`;
}

function sanitizePreferences(prefs: UserPreferences): UserPreferences {
  const validOutcome =
    prefs.outcomeFilter === "Direct Swap" ||
    prefs.outcomeFilter === "Cross-Day Swap"
      ? prefs.outcomeFilter
      : "All";
  const validColoring =
    prefs.calendarColoring === "shiftType" ? "shiftType" : "default";
  const validGrouping =
    prefs.viewGrouping === "date" ? "date" : "employee";

  return {
    allowDoubles: Boolean(prefs.allowDoubles),
    allowShortbacks: Boolean(prefs.allowShortbacks),
    allowSplitDaysOff: Boolean(prefs.allowSplitDaysOff),
    protectTwoDaysOff: Boolean(prefs.protectTwoDaysOff),
    protectSingleDaysOff: Boolean(prefs.protectSingleDaysOff),
    protectTradedDaysOff: Boolean(prefs.protectTradedDaysOff),
    coworkerAllowSplitDaysOff: Boolean(prefs.coworkerAllowSplitDaysOff),
    coworkerProtectTwoDaysOff: Boolean(prefs.coworkerProtectTwoDaysOff),
    coworkerProtectSingleDaysOff: Boolean(prefs.coworkerProtectSingleDaysOff),
    coworkerAllowShortbacks: Boolean(prefs.coworkerAllowShortbacks),
    outcomeFilter: validOutcome,
    filterAM: Boolean(prefs.filterAM),
    filterPM: Boolean(prefs.filterPM),
    filterMID: Boolean(prefs.filterMID),
    isHolidayMode: Boolean(prefs.isHolidayMode),
    calendarColoring: validColoring,
    viewGrouping: validGrouping,
    onShiftOnly: Boolean(prefs.onShiftOnly),
  };
}

function clampRecordEntries<T>(
  record: Record<string, T>,
  maxKeys: number,
): Record<string, T> {
  const entries = Object.entries(record || {}).slice(0, maxKeys);
  return Object.fromEntries(entries);
}

function sanitizeShiftOverrides(
  overrides: Record<string, Record<string, Shift[]>>,
): Record<string, Record<string, Shift[]>> {
  const result: Record<string, Record<string, Shift[]>> = {};
  const empEntries = Object.entries(overrides || {}).slice(0, 500);
  for (const [empName, dateMap] of empEntries) {
    const cleanDates: Record<string, Shift[]> = {};
    for (const [dateStr, shifts] of Object.entries(dateMap || {}).slice(0, 400)) {
      cleanDates[dateStr] = (shifts || []).map((s) => ({
        id: clampStr(s.id, 64),
        role: clampStr(s.role, 120),
        startTime: clampStr(s.startTime, 16),
        endTime: clampStr(s.endTime, 16),
        shiftClass: s.shiftClass,
        tradeHistory: clampStr(s.tradeHistory, 200),
        rawText: clampStr(s.rawText, 300),
        ...(typeof s.isOvertime === "boolean" ? { isOvertime: s.isOvertime } : {}),
      }));
    }
    result[empName] = cleanDates;
  }
  return result;
}

function timestampToMs(val: unknown): number | null {
  if (!val) return null;
  if (typeof (val as Timestamp).toMillis === "function") {
    return (val as Timestamp).toMillis();
  }
  return null;
}

export async function ensureUserProfile(
  user: User,
  defaultActiveUserName: string,
  defaultPreferences: UserPreferences,
  initialDisclaimer?: { acknowledged: boolean; version: string },
): Promise<UserProfileData> {
  const path = `users/${user.uid}`;
  const userRef = doc(db, "users", user.uid);
  const cleanPrefs = sanitizePreferences(defaultPreferences);

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data();
      const loadedPrefs = sanitizePreferences({
        ...cleanPrefs,
        ...(data.preferences || {}),
      });
      const loadedActiveName = clampStr(
        data.activeUserName ?? defaultActiveUserName,
        120,
      );

      // Sync updated Google profile metadata if changed
      const email = clampStr(user.email, 256);
      const displayName = clampStr(user.displayName, 120);
      const photoURL = clampStr(user.photoURL, 512);
      if (
        data.email !== email ||
        data.displayName !== displayName ||
        data.photoURL !== photoURL
      ) {
        try {
          await updateDoc(userRef, {
            email,
            displayName,
            photoURL,
            activeUserName: loadedActiveName,
            preferences: loadedPrefs,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }

      return {
        uid: user.uid,
        email,
        displayName,
        photoURL,
        activeUserName: loadedActiveName,
        preferences: loadedPrefs,
        disclaimerAcknowledged: Boolean(data.disclaimerAcknowledged),
        disclaimerVersion: clampStr(data.disclaimerVersion, 32),
        disclaimerAcknowledgedAtMs: timestampToMs(data.disclaimerAcknowledgedAt),
        updatedAtMs: timestampToMs(data.updatedAt),
      };
    }

    const acked = Boolean(initialDisclaimer?.acknowledged);
    const ackVersion = acked ? clampStr(initialDisclaimer?.version, 32) : "";
    const newProfile = {
      uid: user.uid,
      email: clampStr(user.email, 256),
      displayName: clampStr(user.displayName, 120),
      photoURL: clampStr(user.photoURL, 512),
      activeUserName: clampStr(defaultActiveUserName, 120),
      preferences: cleanPrefs,
      disclaimerAcknowledged: acked,
      disclaimerVersion: ackVersion,
      disclaimerAcknowledgedAt: acked ? serverTimestamp() : null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(userRef, newProfile);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }

    return {
      uid: user.uid,
      email: newProfile.email,
      displayName: newProfile.displayName,
      photoURL: newProfile.photoURL,
      activeUserName: newProfile.activeUserName,
      preferences: cleanPrefs,
      disclaimerAcknowledged: acked,
      disclaimerVersion: ackVersion,
      disclaimerAcknowledgedAtMs: acked ? Date.now() : null,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveDisclaimerAcknowledgement(
  uid: string,
  version: string,
): Promise<void> {
  const path = `users/${uid}`;
  const userRef = doc(db, "users", uid);
  const cleanVersion = clampStr(version.trim() || "v1", 32);
  try {
    await updateDoc(userRef, {
      disclaimerAcknowledged: true,
      disclaimerVersion: cleanVersion,
      disclaimerAcknowledgedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserPreferences(
  uid: string,
  activeUserName: string,
  preferences: UserPreferences,
): Promise<void> {
  const path = `users/${uid}`;
  const userRef = doc(db, "users", uid);
  try {
    await updateDoc(userRef, {
      activeUserName: clampStr(activeUserName, 120),
      preferences: sanitizePreferences(preferences),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listSavedSessions(
  uid: string,
): Promise<SavedSessionSummary[]> {
  const path = `users/${uid}/savedSessions`;
  try {
    const q = query(
      collection(db, "users", uid, "savedSessions"),
      where("ownerId", "==", uid),
      limit(20),
    );
    const snap = await getDocs(q);
    const items: SavedSessionSummary[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        label: clampStr(data.label || "Saved Schedule", 100),
        activeUserName: clampStr(data.activeUserName || "", 120),
        employeeCount:
          typeof data.employeeCount === "number" ? data.employeeCount : 0,
        dateCount: typeof data.dateCount === "number" ? data.dateCount : 0,
        pageCount: typeof data.pageCount === "number" ? data.pageCount : 0,
        updatedAtMs: timestampToMs(data.updatedAt),
      };
    });
    items.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveWorkspaceSession(
  uid: string,
  rawSessionId: string,
  snapshot: WorkspaceSnapshot,
): Promise<SavedSessionSummary> {
  const sessionId = sanitizeSessionId(rawSessionId);
  const sessionPath = `users/${uid}/savedSessions/${sessionId}`;
  const sessionRef = doc(db, "users", uid, "savedSessions", sessionId);

  // Build bounded grid page payloads (native Maps & Lists — no nested arrays, no JSON strings)
  const pages: {
    pageId: string;
    gridIndex: number;
    pageIndex: number;
    rows: { cells: string[] }[];
  }[] = [];

  const boundedGrids = (snapshot.rawGrids || []).slice(0, 50);
  for (let gIdx = 0; gIdx < boundedGrids.length; gIdx++) {
    const grid = boundedGrids[gIdx] || [];
    for (let start = 0; start < grid.length; start += ROWS_PER_PAGE) {
      if (pages.length >= MAX_PAGES) break;
      const slice = grid.slice(start, start + ROWS_PER_PAGE);
      const pageIndex = Math.floor(start / ROWS_PER_PAGE);
      const rows = slice.map((row) => ({
        cells: (row || [])
          .slice(0, MAX_CELLS_PER_ROW)
          .map((cell) => clampStr(cell, MAX_CELL_CHARS)),
      }));
      pages.push({
        pageId: `g${gIdx}_p${pageIndex}`,
        gridIndex: gIdx,
        pageIndex,
        rows,
      });
    }
  }

  let sessionExists = false;
  let existingPageIds = new Set<string>();

  try {
    const existingSnap = await getDoc(sessionRef);
    sessionExists = existingSnap.exists();
    if (sessionExists) {
      const existingPagesSnap = await getDocs(
        query(
          collection(db, "users", uid, "savedSessions", sessionId, "gridPages"),
          where("ownerId", "==", uid),
          limit(MAX_PAGES),
        ),
      );
      existingPageIds = new Set(existingPagesSnap.docs.map((d) => d.id));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, sessionPath);
  }

  const label = clampStr(snapshot.label.trim() || "Saved Schedule", 100);
  const activeUserName = clampStr(snapshot.activeUserName, 120);
  const employeeCount = Math.max(0, Math.min(5000, Math.floor(snapshot.employeeCount)));
  const dateCount = Math.max(0, Math.min(400, Math.floor(snapshot.dateCount)));

  const sessionFields = {
    label,
    activeUserName,
    employeeCount,
    dateCount,
    pageCount: pages.length,
    desiredDaysOffMap: clampRecordEntries(snapshot.desiredDaysOffMap, 500),
    desiredWorkDaysMap: clampRecordEntries(snapshot.desiredWorkDaysMap, 500),
    protectedDaysMap: clampRecordEntries(snapshot.protectedDaysMap, 500),
    doubleShiftGiveAwayMap: clampRecordEntries(snapshot.doubleShiftGiveAwayMap, 500),
    overtimeOverrides: clampRecordEntries(snapshot.overtimeOverrides, 2000),
    shiftOverrides: sanitizeShiftOverrides(snapshot.shiftOverrides),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);

    if (sessionExists) {
      batch.update(sessionRef, sessionFields);
    } else {
      batch.set(sessionRef, {
        ownerId: uid,
        ...sessionFields,
        createdAt: serverTimestamp(),
      });
    }

    const newPageIds = new Set<string>();
    for (const page of pages) {
      newPageIds.add(page.pageId);
      const pageRef = doc(
        db,
        "users",
        uid,
        "savedSessions",
        sessionId,
        "gridPages",
        page.pageId,
      );
      if (existingPageIds.has(page.pageId)) {
        batch.update(pageRef, {
          gridIndex: page.gridIndex,
          pageIndex: page.pageIndex,
          rows: page.rows,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(pageRef, {
          ownerId: uid,
          sessionId,
          gridIndex: page.gridIndex,
          pageIndex: page.pageIndex,
          rows: page.rows,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Delete any leftover gridPages from an earlier larger save
    for (const oldPageId of existingPageIds) {
      if (!newPageIds.has(oldPageId)) {
        const oldRef = doc(
          db,
          "users",
          uid,
          "savedSessions",
          sessionId,
          "gridPages",
          oldPageId,
        );
        batch.delete(oldRef);
      }
    }

    await batch.commit();

    return {
      id: sessionId,
      label,
      activeUserName,
      employeeCount,
      dateCount,
      pageCount: pages.length,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, sessionPath);
  }
}

export async function loadWorkspaceSession(
  uid: string,
  sessionId: string,
): Promise<WorkspaceSnapshot | null> {
  const sessionPath = `users/${uid}/savedSessions/${sessionId}`;
  const sessionRef = doc(db, "users", uid, "savedSessions", sessionId);

  try {
    const sessionSnap = await getDoc(sessionRef);
    if (!sessionSnap.exists()) return null;
    const data = sessionSnap.data();

    const pagesPath = `${sessionPath}/gridPages`;
    let rawGrids: string[][][] = [];
    try {
      const pagesSnap = await getDocs(
        query(
          collection(db, "users", uid, "savedSessions", sessionId, "gridPages"),
          where("ownerId", "==", uid),
          limit(MAX_PAGES),
        ),
      );

      const pageDocs = pagesSnap.docs
        .map((d) => d.data())
        .sort((a, b) => {
          if (a.gridIndex !== b.gridIndex) return a.gridIndex - b.gridIndex;
          return a.pageIndex - b.pageIndex;
        });

      const gridsMap = new Map<number, string[][]>();
      for (const p of pageDocs) {
        const gIdx = typeof p.gridIndex === "number" ? p.gridIndex : 0;
        if (!gridsMap.has(gIdx)) gridsMap.set(gIdx, []);
        const gridRows = gridsMap.get(gIdx)!;
        const rows = Array.isArray(p.rows) ? p.rows : [];
        for (const r of rows) {
          if (r && Array.isArray(r.cells)) {
            gridRows.push(r.cells.map((c: unknown) => String(c ?? "")));
          }
        }
      }

      const sortedIndices = Array.from(gridsMap.keys()).sort((a, b) => a - b);
      rawGrids = sortedIndices.map((idx) => gridsMap.get(idx)!);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, pagesPath);
    }

    return {
      label: clampStr(data.label || "Saved Schedule", 100),
      activeUserName: clampStr(data.activeUserName || "", 120),
      employeeCount:
        typeof data.employeeCount === "number" ? data.employeeCount : 0,
      dateCount: typeof data.dateCount === "number" ? data.dateCount : 0,
      rawGrids,
      desiredDaysOffMap:
        (data.desiredDaysOffMap as Record<string, string[]>) || {},
      desiredWorkDaysMap:
        (data.desiredWorkDaysMap as Record<string, string[]>) || {},
      protectedDaysMap:
        (data.protectedDaysMap as Record<string, string[]>) || {},
      doubleShiftGiveAwayMap:
        (data.doubleShiftGiveAwayMap as Record<
          string,
          Record<string, string>
        >) || {},
      overtimeOverrides:
        (data.overtimeOverrides as Record<string, boolean>) || {},
      shiftOverrides:
        (data.shiftOverrides as Record<string, Record<string, Shift[]>>) || {},
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, sessionPath);
  }
}

export async function deleteWorkspaceSession(
  uid: string,
  sessionId: string,
): Promise<void> {
  const sessionPath = `users/${uid}/savedSessions/${sessionId}`;
  const pagesPath = `${sessionPath}/gridPages`;

  let pageIds: string[] = [];
  try {
    const pagesSnap = await getDocs(
      query(
        collection(db, "users", uid, "savedSessions", sessionId, "gridPages"),
        where("ownerId", "==", uid),
        limit(MAX_PAGES),
      ),
    );
    pageIds = pagesSnap.docs.map((d) => d.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, pagesPath);
  }

  try {
    const batch = writeBatch(db);
    for (const pageId of pageIds) {
      batch.delete(
        doc(db, "users", uid, "savedSessions", sessionId, "gridPages", pageId),
      );
    }
    batch.delete(doc(db, "users", uid, "savedSessions", sessionId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, sessionPath);
  }
}
