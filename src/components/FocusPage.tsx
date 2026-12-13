import { useEffect, useMemo, useRef, useState } from "react";
import { parseIsoTimestamp } from "../domain/dates";
import {
  loadFocusTimerPreferences,
  playTimerEndSound,
  saveFocusTimerPreferences,
  unlockTimerAudio,
} from "../domain/focusTimerPreferences";
import {
  formatDuration,
  normalizeStudySegments,
  normalizeStudySessions,
  normalizeStudySubjects,
  publishStudySessions,
  STUDY_RECOVERY_STORAGE_KEY,
  STUDY_STORAGE_KEY,
  type StudySession,
  type StudySessionSegment,
  type StudySubject,
} from "../domain/studySessions";
import type { TodoItem } from "../types/models";
import "../styles/focusTimerControls.css";

type TimerStyle = "stopwatch" | "pomodoro";
type PendingSession = Omit<StudySession, "notes">;
type SavedState = {
  style: TimerStyle;
  mode: "focus" | "break";
  remainingMs: number;
  endsAt: number | null;
  startedAt: string | null;
  closedSegments: StudySessionSegment[];
  activeSegmentStartedAt: string | null;
  segmentTrackingAvailable: boolean;
  taskId: string;
  activeTaskSnapshot: { id: string; title: string } | null;
  subjectId: string;
  subjects: StudySubject[];
  sessions: StudySession[];
  pendingSession: PendingSession | null;
  sessionNotes: string;
};
const DEFAULT_STATE: SavedState = {
  style: "stopwatch",
  mode: "focus",
  remainingMs: 0,
  endsAt: null,
  startedAt: null,
  closedSegments: [],
  activeSegmentStartedAt: null,
  segmentTrackingAvailable: true,
  taskId: "",
  activeTaskSnapshot: null,
  subjectId: "",
  subjects: [],
  sessions: [],
  pendingSession: null,
  sessionNotes: "",
};
const timerPreferencesValueFor = (
  mode: "focus" | "break",
  preferences: ReturnType<typeof loadFocusTimerPreferences>,
) => (mode === "focus" ? preferences.focusMinutes : preferences.breakMinutes);

function minuteText(minutes: number): string {
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

type StudyStateLoad = {
  state: SavedState;
  recoveryRaw: string | null;
  recoveryReason: string | null;
  canRestore: boolean;
};

function hasMalformedSessionMetadata(value: unknown): boolean {
  if (!Array.isArray(value)) return true;
  const sessionIds = new Set<string>();
  return value.some((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return true;
    const session = raw as Record<string, unknown>;
    if (Object.hasOwn(session, "id")) {
      if (
        typeof session.id !== "string" ||
        session.id.trim().length === 0 ||
        session.id !== session.id.trim() ||
        sessionIds.has(session.id)
      ) {
        return true;
      }
      sessionIds.add(session.id);
    }
    if (
      Object.hasOwn(session, "startedAt") &&
      (typeof session.startedAt !== "string" || parseIsoTimestamp(session.startedAt) === null)
    ) {
      return true;
    }
    for (const key of ["taskId", "taskTitle", "subjectId", "subjectName"] as const) {
      const field = session[key];
      if (
        Object.hasOwn(session, key) &&
        field !== null &&
        (typeof field !== "string" || !field.trim() || field !== field.trim())
      ) {
        return true;
      }
    }
    if (
      (typeof session.taskTitle === "string" && session.taskTitle.length > 160) ||
      (typeof session.subjectName === "string" && session.subjectName.length > 36)
    ) {
      return true;
    }
    if (
      Object.hasOwn(session, "notes") &&
      session.notes !== null &&
      (typeof session.notes !== "string" || session.notes.length > 1000)
    ) {
      return true;
    }
    if (
      Object.hasOwn(session, "subjectColor") &&
      session.subjectColor !== null &&
      (typeof session.subjectColor !== "string" || !/^#[\da-f]{6}$/i.test(session.subjectColor))
    ) {
      return true;
    }
    return false;
  });
}

function hasMalformedStudySubjects(value: unknown): boolean {
  if (!Array.isArray(value)) return true;
  const subjectIds = new Set<string>();
  return value.some((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return true;
    const subject = raw as Record<string, unknown>;
    if (
      typeof subject.id !== "string" ||
      subject.id.trim().length === 0 ||
      subject.id !== subject.id.trim() ||
      subjectIds.has(subject.id)
    ) {
      return true;
    }
    subjectIds.add(subject.id);
    return (
      typeof subject.name !== "string" ||
      subject.name.trim().length === 0 ||
      subject.name !== subject.name.trim() ||
      subject.name.length > 36 ||
      typeof subject.color !== "string" ||
      !/^#[\da-f]{6}$/i.test(subject.color)
    );
  });
}

function hasMalformedActiveTaskSnapshot(value: unknown): boolean {
  if (value === null) return false;
  if (!value || typeof value !== "object" || Array.isArray(value)) return true;
  const snapshot = value as Record<string, unknown>;
  return (
    typeof snapshot.id !== "string" ||
    snapshot.id.trim().length === 0 ||
    typeof snapshot.title !== "string" ||
    snapshot.title.trim().length === 0 ||
    snapshot.title.length > 160
  );
}

function loadState(): StudyStateLoad {
  let raw: string | null = null;
  try {
    raw = globalThis.localStorage.getItem(STUDY_STORAGE_KEY);
    if (raw === null)
      return { state: DEFAULT_STATE, recoveryRaw: null, recoveryReason: null, canRestore: false };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {
        state: DEFAULT_STATE,
        recoveryRaw: raw,
        recoveryReason: "The saved study history is not valid JSON.",
        canRestore: false,
      };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        state: DEFAULT_STATE,
        recoveryRaw: raw,
        recoveryReason: "The saved study history has an invalid format.",
        canRestore: false,
      };
    }
    const stored = parsed as Record<string, unknown>;
    const normalizedSessionsForRecovery = normalizeStudySessions(stored.sessions);
    const normalizedPendingForRecovery = normalizePendingSession(stored.pendingSession);
    const pendingSessionCollidesWithSavedSession =
      normalizedPendingForRecovery !== null &&
      normalizedSessionsForRecovery.some(
        (session) => session.id === normalizedPendingForRecovery.id,
      );
    const hasMalformedSavedData =
      (Object.hasOwn(stored, "sessions") &&
        (!Array.isArray(stored.sessions) ||
          hasMalformedSessionMetadata(stored.sessions) ||
          normalizeStudySessions(stored.sessions).length !== stored.sessions.length)) ||
      (Object.hasOwn(stored, "subjects") &&
        (!Array.isArray(stored.subjects) ||
          hasMalformedStudySubjects(stored.subjects) ||
          normalizeStudySubjects(stored.subjects).length !== stored.subjects.length)) ||
      (Object.hasOwn(stored, "pendingSession") &&
        stored.pendingSession !== null &&
        (normalizedPendingForRecovery === null ||
          hasMalformedSessionMetadata([stored.pendingSession]) ||
          pendingSessionCollidesWithSavedSession)) ||
      (Object.hasOwn(stored, "closedSegments") &&
        normalizeStudySegments(stored.closedSegments) === null) ||
      (Object.hasOwn(stored, "startedAt") &&
        stored.startedAt !== null &&
        (typeof stored.startedAt !== "string" || parseIsoTimestamp(stored.startedAt) === null)) ||
      (Object.hasOwn(stored, "activeSegmentStartedAt") &&
        stored.activeSegmentStartedAt !== null &&
        (typeof stored.activeSegmentStartedAt !== "string" ||
          parseIsoTimestamp(stored.activeSegmentStartedAt) === null)) ||
      (Object.hasOwn(stored, "endsAt") &&
        stored.endsAt !== null &&
        (typeof stored.endsAt !== "number" ||
          !Number.isFinite(stored.endsAt) ||
          Math.abs(stored.endsAt) > 8.64e15)) ||
      (Object.hasOwn(stored, "remainingMs") &&
        stored.remainingMs !== null &&
        (typeof stored.remainingMs !== "number" ||
          !Number.isFinite(stored.remainingMs) ||
          stored.remainingMs < 0)) ||
      (Object.hasOwn(stored, "sessionNotes") &&
        stored.sessionNotes !== null &&
        (typeof stored.sessionNotes !== "string" || stored.sessionNotes.length > 1000)) ||
      (Object.hasOwn(stored, "activeTaskSnapshot") &&
        hasMalformedActiveTaskSnapshot(stored.activeTaskSnapshot)) ||
      (Object.hasOwn(stored, "taskId") &&
        stored.taskId !== null &&
        typeof stored.taskId !== "string") ||
      (Object.hasOwn(stored, "subjectId") &&
        stored.subjectId !== null &&
        stored.subjectId !== "" &&
        (typeof stored.subjectId !== "string" ||
          !normalizeStudySubjects(stored.subjects).some(
            (subject) => subject.id === stored.subjectId,
          )));
    const legacyTimer = stored.mode !== undefined || stored.remainingMs !== undefined;
    const style: TimerStyle =
      stored.style === "pomodoro" || stored.style === "stopwatch"
        ? stored.style
        : legacyTimer
          ? "pomodoro"
          : "stopwatch";
    const mode = stored.mode === "focus" || stored.mode === "break" ? stored.mode : "focus";
    const endsAt =
      typeof stored.endsAt === "number" &&
      Number.isFinite(stored.endsAt) &&
      Math.abs(stored.endsAt) <= 8.64e15
        ? stored.endsAt
        : null;
    const remainingMs =
      typeof stored.remainingMs === "number" && Number.isFinite(stored.remainingMs)
        ? Math.max(0, stored.remainingMs)
        : DEFAULT_STATE.remainingMs;
    const subjects = normalizeStudySubjects(stored.subjects);
    const sessions = normalizedSessionsForRecovery;
    const pendingSession = normalizedPendingForRecovery;
    const activeTaskSnapshot =
      stored.activeTaskSnapshot && !hasMalformedActiveTaskSnapshot(stored.activeTaskSnapshot)
        ? {
            id: (stored.activeTaskSnapshot as { id: string }).id,
            title: (stored.activeTaskSnapshot as { title: string }).title.slice(0, 160),
          }
        : null;
    const startedAt =
      typeof stored.startedAt === "string" && parseIsoTimestamp(stored.startedAt) !== null
        ? stored.startedAt
        : null;
    const parsedSessionStart = parseIsoTimestamp(startedAt);
    const explicitSegmentStart =
      typeof stored.activeSegmentStartedAt === "string" &&
      parseIsoTimestamp(stored.activeSegmentStartedAt) !== null
        ? stored.activeSegmentStartedAt
        : null;
    const derivedSegmentStartMs =
      endsAt === null || mode !== "focus"
        ? null
        : style === "stopwatch"
          ? endsAt + remainingMs
          : endsAt - remainingMs;
    const derivedSegmentStart =
      derivedSegmentStartMs !== null &&
      Number.isFinite(derivedSegmentStartMs) &&
      Math.abs(derivedSegmentStartMs) <= 8.64e15 &&
      (parsedSessionStart === null || derivedSegmentStartMs >= parsedSessionStart)
        ? new Date(derivedSegmentStartMs).toISOString()
        : null;
    const activeSegmentStartedAt = explicitSegmentStart ?? derivedSegmentStart;
    const hasClosedSegments = Object.hasOwn(stored, "closedSegments");
    const normalizedClosedSegments = hasClosedSegments
      ? normalizeStudySegments(
          stored.closedSegments,
          parsedSessionStart ?? undefined,
          activeSegmentStartedAt
            ? (parseIsoTimestamp(activeSegmentStartedAt) ?? undefined)
            : undefined,
        )
      : [];
    const closedSegments = normalizedClosedSegments ?? [];
    const closedSegmentsAreValid = normalizedClosedSegments !== null;
    const hasSegmentMetadata = hasClosedSegments || Object.hasOwn(stored, "activeSegmentStartedAt");
    const noPriorPauseCanBeProven =
      parsedSessionStart !== null &&
      activeSegmentStartedAt !== null &&
      parseIsoTimestamp(activeSegmentStartedAt) === parsedSessionStart &&
      closedSegments.length === 0;
    const segmentTrackingAvailable =
      stored.segmentTrackingAvailable === false
        ? false
        : closedSegmentsAreValid &&
          (typeof stored.segmentTrackingAvailable === "boolean"
            ? stored.segmentTrackingAvailable
            : hasClosedSegments
              ? activeSegmentStartedAt !== null || endsAt === null
              : hasSegmentMetadata
                ? noPriorPauseCanBeProven
                : endsAt === null
                  ? startedAt === null
                  : mode === "focus" && noPriorPauseCanBeProven);
    const hasSavedPendingSession =
      pendingSession !== null && sessions.some((session) => session.id === pendingSession.id);
    return {
      state: {
        ...DEFAULT_STATE,
        ...stored,
        style,
        mode,
        endsAt,
        remainingMs,
        startedAt,
        closedSegments,
        activeSegmentStartedAt,
        segmentTrackingAvailable,
        taskId: typeof stored.taskId === "string" ? stored.taskId : "",
        subjectId: subjects.some((subject) => subject.id === stored.subjectId)
          ? (stored.subjectId as string)
          : "",
        activeTaskSnapshot,
        subjects,
        sessions,
        pendingSession: hasSavedPendingSession ? null : pendingSession,
        sessionNotes: hasSavedPendingSession
          ? ""
          : typeof stored.sessionNotes === "string"
            ? stored.sessionNotes.slice(0, 1000)
            : "",
      },
      recoveryRaw: hasMalformedSavedData ? raw : null,
      recoveryReason: hasMalformedSavedData
        ? "Some saved study data needed repair. Daymark recovered the parts it could."
        : null,
      canRestore: true,
    };
  } catch {
    return {
      state: DEFAULT_STATE,
      recoveryRaw: raw,
      recoveryReason: "Daymark could not access the saved study history.",
      canRestore: false,
    };
  }
}

function saveStudyRecoveryCopy(raw: string): string {
  const storage = globalThis.localStorage;
  const nonce =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let key = `${STUDY_RECOVERY_STORAGE_KEY}.${nonce}`;
  let suffix = 1;
  while (storage.getItem(key) !== null) {
    key = `${STUDY_RECOVERY_STORAGE_KEY}.${nonce}.${suffix}`;
    suffix += 1;
  }
  storage.setItem(key, raw);
  return key;
}

function normalizePendingSession(value: unknown): PendingSession | null {
  const normalized = normalizeStudySessions(
    value && typeof value === "object" ? [{ ...(value as object), notes: "" }] : [],
  )[0];
  if (!normalized || normalized.durationSeconds < 1) return null;
  const { notes: _notes, ...pendingSession } = normalized;
  return pendingSession;
}

function closeActiveSegment(
  segments: StudySessionSegment[],
  startedAt: string | null,
  endedAt: string,
): StudySessionSegment[] {
  if (!startedAt) return segments;
  const start = parseIsoTimestamp(startedAt);
  const end = parseIsoTimestamp(endedAt);
  if (start === null || end === null || end <= start) return segments;
  return [...segments, { startedAt, endedAt }];
}

function pendingSessionFromSegments(
  segments: StudySessionSegment[],
  task: Pick<TodoItem, "id" | "title"> | null,
  subject: StudySubject | null,
): PendingSession | null {
  const validSegments = normalizeStudySegments(segments);
  if (!validSegments?.length) return null;
  const durationSeconds = Math.floor(
    validSegments.reduce(
      (total, segment) =>
        total + (parseIsoTimestamp(segment.endedAt)! - parseIsoTimestamp(segment.startedAt)!),
      0,
    ) / 1000,
  );
  if (durationSeconds < 1) return null;
  return {
    id: crypto.randomUUID(),
    startedAt: validSegments[0].startedAt,
    endedAt: validSegments[validSegments.length - 1].endedAt,
    durationSeconds,
    taskId: task?.id ?? null,
    taskTitle: task?.title ?? null,
    subjectId: subject?.id ?? null,
    subjectName: subject?.name ?? null,
    subjectColor: subject?.color ?? null,
    activeSegments: validSegments,
  };
}

function pendingLegacySession(
  durationSeconds: number,
  startedAt: string | null,
  endedAt: string,
  task: Pick<TodoItem, "id" | "title"> | null,
  subject: StudySubject | null,
): PendingSession | null {
  if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 1) return null;
  const end = parseIsoTimestamp(endedAt);
  if (end === null) return null;
  const parsedStart = parseIsoTimestamp(startedAt);
  const normalizedStart =
    parsedStart !== null && parsedStart <= end
      ? (startedAt as string)
      : new Date(end - durationSeconds * 1000).toISOString();
  return {
    id: crypto.randomUUID(),
    startedAt: normalizedStart,
    endedAt,
    durationSeconds,
    taskId: task?.id ?? null,
    taskTitle: task?.title ?? null,
    subjectId: subject?.id ?? null,
    subjectName: subject?.name ?? null,
    subjectColor: subject?.color ?? null,
  };
}

export function FocusPage({
  tasks,
  onSessionsChange,
  tasksLoading = false,
  tasksLoadFailed = false,
}: {
  tasks: TodoItem[];
  onSessionsChange: (sessions: StudySession[]) => void;
  tasksLoading?: boolean;
  tasksLoadFailed?: boolean;
}) {
  const [timerPreferences, setTimerPreferences] = useState(loadFocusTimerPreferences);
  const [studyLoad] = useState(loadState);
  const [saved, setSaved] = useState<SavedState>(() => {
    const state = studyLoad.state;
    const defaultMs = (state.mode === "focus" ? 25 : 5) * 60_000;
    return state.style === "pomodoro" &&
      state.endsAt === null &&
      state.startedAt === null &&
      state.remainingMs === defaultMs
      ? {
          ...state,
          remainingMs: timerPreferencesValueFor(state.mode, loadFocusTimerPreferences()) * 60_000,
        }
      : state;
  });
  const [storageRecovery, setStorageRecovery] = useState(studyLoad.recoveryReason !== null);
  const [recoveredHistoryNotice, setRecoveredHistoryNotice] = useState(false);
  const [recoveryCopyStatus, setRecoveryCopyStatus] = useState<"pending" | "saved" | "failed">(
    studyLoad.recoveryReason === null
      ? "saved"
      : studyLoad.recoveryRaw === null
        ? "failed"
        : "pending",
  );
  const [recoveryClipboardStatus, setRecoveryClipboardStatus] = useState<
    "idle" | "copied" | "failed"
  >("idle");
  const [manualRecoveryAcknowledged, setManualRecoveryAcknowledged] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [now, setNow] = useState(Date.now());
  const pendingSession = saved.pendingSession;
  const sessionNotes = saved.sessionNotes;
  const recoverySafeguardAvailable =
    recoveryCopyStatus === "saved" ||
    recoveryClipboardStatus === "copied" ||
    manualRecoveryAcknowledged;
  const [subjectFormOpen, setSubjectFormOpen] = useState(false);
  const [subjectNameDraft, setSubjectNameDraft] = useState("");
  const [subjectColorDraft, setSubjectColorDraft] = useState("#a69b82");
  const [timerAnnouncement, setTimerAnnouncement] = useState("");
  const lastAnnouncedTimerRunRef = useRef<number | null>(null);
  const lastAnnouncedMinuteRef = useRef<number | null>(null);
  const pendingStartAnnouncementRef = useRef<"started" | "resumed" | null>(null);
  const subjectNameInputRef = useRef<HTMLInputElement>(null);
  const sessionNotesRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (studyLoad.recoveryReason === null) return;
    if (studyLoad.recoveryRaw === null) {
      setRecoveryCopyStatus("failed");
      return;
    }
    try {
      saveStudyRecoveryCopy(studyLoad.recoveryRaw);
      setRecoveryCopyStatus("saved");
      if (studyLoad.canRestore) {
        setRecoveredHistoryNotice(true);
        setStorageRecovery(false);
      }
    } catch {
      setRecoveryCopyStatus("failed");
    }
  }, [studyLoad]);
  useEffect(() => {
    if (storageRecovery) return;
    try {
      globalThis.localStorage?.setItem(STUDY_STORAGE_KEY, JSON.stringify(saved));
      setStorageWarning(false);
    } catch {
      setStorageWarning(true);
    }
  }, [saved, storageRecovery]);
  useEffect(() => {
    if (storageRecovery) return;
    onSessionsChange(saved.sessions);
    publishStudySessions(saved.sessions);
  }, [saved.sessions, onSessionsChange, storageRecovery]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (subjectFormOpen) subjectNameInputRef.current?.focus();
  }, [subjectFormOpen]);
  useEffect(() => {
    if (pendingSession) sessionNotesRef.current?.focus();
  }, [pendingSession]);

  const listedTask = tasks.find((item) => item.id === saved.taskId) ?? null;
  const task =
    listedTask ?? (saved.activeTaskSnapshot?.id === saved.taskId ? saved.activeTaskSnapshot : null);
  const subject = saved.subjects.find((item) => item.id === saved.subjectId) ?? null;
  const running = saved.endsAt !== null;
  const timerHasProgress =
    saved.startedAt !== null ||
    saved.closedSegments.length > 0 ||
    saved.activeSegmentStartedAt !== null;
  const canChangeTimerStyle = !running && !timerHasProgress && pendingSession === null;
  const canConfigureIntervals = !running && saved.startedAt === null && pendingSession === null;
  const elapsed =
    saved.style === "stopwatch"
      ? Math.max(0, running ? now - (saved.endsAt ?? now) : saved.remainingMs)
      : Math.max(0, running ? (saved.endsAt ?? now) - now : saved.remainingMs);
  const total = timerPreferencesValueFor(saved.mode, timerPreferences) * 60_000;
  const progress =
    saved.style === "stopwatch" ? (elapsed % 3_600_000) / 3_600_000 : 1 - elapsed / total;
  const timeLabel = useMemo(() => formatDuration(Math.floor(elapsed / 1000)), [elapsed]);

  useEffect(() => {
    if (!running || saved.endsAt === null) {
      lastAnnouncedTimerRunRef.current = null;
      lastAnnouncedMinuteRef.current = null;
      return;
    }

    const currentMinute =
      saved.style === "stopwatch" ? Math.floor(elapsed / 60_000) : Math.ceil(elapsed / 60_000);
    if (lastAnnouncedTimerRunRef.current !== saved.endsAt) {
      lastAnnouncedTimerRunRef.current = saved.endsAt;
      lastAnnouncedMinuteRef.current = currentMinute;
      const action = pendingStartAnnouncementRef.current;
      pendingStartAnnouncementRef.current = null;
      const mode =
        saved.style === "pomodoro"
          ? `${saved.mode === "focus" ? "Focus" : "Break"} timer`
          : "Study timer";
      setTimerAnnouncement(
        action
          ? `${mode} ${action}.`
          : `${mode} is running. ${timeLabel} ${saved.style === "stopwatch" ? "elapsed" : "remaining"}.`,
      );
      return;
    }

    if (elapsed <= 0 || lastAnnouncedMinuteRef.current === currentMinute) return;
    lastAnnouncedMinuteRef.current = currentMinute;
    setTimerAnnouncement(
      saved.style === "stopwatch"
        ? `Study timer: ${minuteText(currentMinute)} elapsed.`
        : `${saved.mode === "focus" ? "Focus" : "Break"} timer: ${minuteText(currentMinute)} remaining.`,
    );
  }, [elapsed, running, saved.endsAt, saved.mode, saved.style, timeLabel]);

  useEffect(() => {
    if (saved.style !== "pomodoro" || !running || elapsed > 0) return;
    const configuredEndAt = saved.endsAt;
    if (configuredEndAt === null) return;
    const endedAt = new Date(configuredEndAt).toISOString();
    playTimerEndSound(timerPreferences.endSound);
    const completedFocusSession =
      saved.mode === "focus"
        ? saved.segmentTrackingAvailable
          ? pendingSessionFromSegments(
              closeActiveSegment(saved.closedSegments, saved.activeSegmentStartedAt, endedAt),
              task,
              subject,
            )
          : pendingLegacySession(Math.round(total / 1000), saved.startedAt, endedAt, task, subject)
        : null;
    setTimerAnnouncement(
      saved.mode === "focus"
        ? "Focus interval complete. Your study session is ready to save."
        : "Break complete.",
    );
    setSaved((current) => {
      return {
        ...current,
        endsAt: null,
        startedAt: null,
        closedSegments: [],
        activeSegmentStartedAt: null,
        segmentTrackingAvailable: true,
        remainingMs: timerPreferencesValueFor(current.mode, timerPreferences) * 60_000,
        pendingSession: completedFocusSession ?? current.pendingSession,
        sessionNotes: completedFocusSession ? "" : current.sessionNotes,
        taskId: tasks.some((item) => item.id === current.taskId) ? current.taskId : "",
        activeTaskSnapshot: null,
      };
    });
  }, [
    elapsed,
    running,
    saved.style,
    saved.mode,
    saved.startedAt,
    saved.closedSegments,
    saved.activeSegmentStartedAt,
    saved.segmentTrackingAvailable,
    task,
    subject,
    tasks,
    timerPreferences,
    total,
    saved.endsAt,
  ]);

  function start() {
    if (saved.style === "pomodoro") unlockTimerAudio();
    const hasTimerProgress =
      saved.style === "stopwatch"
        ? elapsed > 0
        : elapsed < total || saved.startedAt !== null || saved.closedSegments.length > 0;
    pendingStartAnnouncementRef.current = hasTimerProgress ? "resumed" : "started";
    const startTime = new Date().toISOString();
    const startTimeMs = parseIsoTimestamp(startTime) ?? Date.now();
    setSaved((state) => ({
      ...state,
      endsAt:
        state.style === "stopwatch"
          ? startTimeMs - state.remainingMs
          : startTimeMs + state.remainingMs,
      startedAt: state.mode === "focus" ? (state.startedAt ?? startTime) : null,
      activeSegmentStartedAt: state.mode === "focus" ? startTime : null,
      activeTaskSnapshot:
        state.mode === "focus"
          ? (state.activeTaskSnapshot ??
            (task && task.id === state.taskId ? { id: task.id, title: task.title } : null))
          : null,
    }));
  }
  function addSubject(event: React.FormEvent) {
    event.preventDefault();
    const name = subjectNameDraft.trim();
    if (
      !name ||
      saved.subjects.some((item) => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())
    )
      return;
    const created = { id: crypto.randomUUID(), name: name.slice(0, 36), color: subjectColorDraft };
    setSaved((state) => ({
      ...state,
      subjects: [...state.subjects, created],
      subjectId: running || timerHasProgress ? state.subjectId : created.id,
    }));
    setSubjectNameDraft("");
    setSubjectFormOpen(false);
  }
  function pause() {
    const pausedAt = new Date().toISOString();
    const pausedDuration =
      saved.style === "stopwatch"
        ? Math.max(0, Date.now() - (saved.endsAt ?? Date.now()))
        : Math.max(0, (saved.endsAt ?? Date.now()) - Date.now());
    const timerName =
      saved.style === "pomodoro"
        ? `${saved.mode === "focus" ? "Focus" : "Break"} timer`
        : "Study timer";
    setTimerAnnouncement(
      `${timerName} paused at ${formatDuration(Math.floor(pausedDuration / 1000))} ${saved.style === "stopwatch" ? "elapsed" : "remaining"}.`,
    );
    setSaved((state) => ({
      ...state,
      endsAt: null,
      closedSegments:
        state.mode === "focus"
          ? closeActiveSegment(state.closedSegments, state.activeSegmentStartedAt, pausedAt)
          : state.closedSegments,
      activeSegmentStartedAt: null,
      remainingMs:
        state.style === "stopwatch"
          ? Math.max(0, Date.now() - (state.endsAt ?? Date.now()))
          : Math.max(0, (state.endsAt ?? Date.now()) - Date.now()),
    }));
  }
  function reset() {
    setTimerAnnouncement("Timer reset.");
    setSaved((state) => ({
      ...state,
      endsAt: null,
      startedAt: null,
      closedSegments: [],
      activeSegmentStartedAt: null,
      segmentTrackingAvailable: true,
      activeTaskSnapshot: null,
      remainingMs:
        state.style === "stopwatch"
          ? 0
          : timerPreferencesValueFor(state.mode, timerPreferences) * 60_000,
    }));
  }
  function changeStyle(style: TimerStyle) {
    setSaved((state) => ({
      ...state,
      style,
      mode: "focus",
      endsAt: null,
      startedAt: null,
      closedSegments: [],
      activeSegmentStartedAt: null,
      segmentTrackingAvailable: true,
      activeTaskSnapshot: null,
      remainingMs: style === "stopwatch" ? 0 : timerPreferences.focusMinutes * 60_000,
    }));
  }
  function adjustPomodoroMinutes(mode: "focus" | "break", change: number) {
    const lowerBound = mode === "focus" ? 5 : 1;
    const upperBound = mode === "focus" ? 180 : 60;
    const value = timerPreferencesValueFor(mode, timerPreferences);
    const nextValue = Math.min(upperBound, Math.max(lowerBound, value + change));
    if (nextValue === value) return;
    const next = saveFocusTimerPreferences({
      ...timerPreferences,
      [mode === "focus" ? "focusMinutes" : "breakMinutes"]: nextValue,
    });
    setTimerPreferences(next);
    if (saved.style === "pomodoro" && saved.mode === mode && canConfigureIntervals) {
      setSaved((state) => ({ ...state, remainingMs: nextValue * 60_000 }));
    }
  }
  function finish() {
    if (saved.style === "pomodoro" && saved.mode === "break") {
      reset();
      return;
    }
    const endedAt = new Date().toISOString();
    const durationSeconds = Math.floor(
      (saved.style === "stopwatch" ? elapsed : total - elapsed) / 1000,
    );
    const completedSession = saved.segmentTrackingAvailable
      ? pendingSessionFromSegments(
          closeActiveSegment(saved.closedSegments, saved.activeSegmentStartedAt, endedAt),
          task,
          subject,
        )
      : pendingLegacySession(durationSeconds, saved.startedAt, endedAt, task, subject);
    if (!completedSession) {
      reset();
      return;
    }
    setTimerAnnouncement("Study session finished. Add notes, then save the session.");
    const finishAt = Date.now();
    setSaved((state) => ({
      ...state,
      endsAt: null,
      startedAt: null,
      closedSegments: [],
      activeSegmentStartedAt: null,
      segmentTrackingAvailable: true,
      remainingMs:
        state.style === "stopwatch"
          ? Math.max(0, finishAt - (state.endsAt ?? finishAt))
          : Math.max(0, (state.endsAt ?? finishAt) - finishAt),
      pendingSession: completedSession,
      sessionNotes: "",
      activeTaskSnapshot: null,
      taskId: tasks.some((item) => item.id === state.taskId) ? state.taskId : "",
    }));
  }
  function saveFinishedSession(event: React.FormEvent) {
    event.preventDefault();
    if (!pendingSession) return;
    setTimerAnnouncement("Study session saved.");
    setSaved((state) => ({
      ...state,
      endsAt: null,
      startedAt: null,
      closedSegments: [],
      activeSegmentStartedAt: null,
      segmentTrackingAvailable: true,
      activeTaskSnapshot: null,
      remainingMs:
        state.style === "stopwatch"
          ? 0
          : timerPreferencesValueFor(state.mode, timerPreferences) * 60_000,
      sessions: state.sessions.some((session) => session.id === pendingSession.id)
        ? state.sessions
        : [{ ...pendingSession, notes: sessionNotes.trim() }, ...state.sessions],
      pendingSession: state.pendingSession?.id === pendingSession.id ? null : state.pendingSession,
      sessionNotes: state.pendingSession?.id === pendingSession.id ? "" : state.sessionNotes,
    }));
  }

  function retryRecoveryCopy() {
    if (studyLoad.recoveryRaw === null) {
      setRecoveryCopyStatus("failed");
      return;
    }
    try {
      saveStudyRecoveryCopy(studyLoad.recoveryRaw);
      setRecoveryCopyStatus("saved");
      if (studyLoad.canRestore) {
        setRecoveredHistoryNotice(true);
        setStorageRecovery(false);
      }
    } catch {
      setRecoveryCopyStatus("failed");
    }
  }

  function repairStudyHistoryAfterExternalCopy() {
    if (!studyLoad.canRestore || studyLoad.recoveryRaw === null || !recoverySafeguardAvailable)
      return;
    setRecoveredHistoryNotice(true);
    setStorageRecovery(false);
  }

  async function copyRecoveryData() {
    if (studyLoad.recoveryRaw === null) return;
    try {
      if (typeof navigator.clipboard?.writeText !== "function") {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(studyLoad.recoveryRaw);
      setRecoveryClipboardStatus("copied");
      setManualRecoveryAcknowledged(false);
    } catch {
      setRecoveryClipboardStatus("failed");
    }
  }

  function continueWithNewStudyHistory() {
    if (studyLoad.recoveryRaw === null || !recoverySafeguardAvailable) return;
    setSaved(DEFAULT_STATE);
    setStorageWarning(false);
    setStorageRecovery(false);
  }

  function recoveryDataControls(buttonLabel: string) {
    if (studyLoad.recoveryRaw === null) return null;
    const showManualCopy =
      (recoveryCopyStatus !== "saved" && recoveryClipboardStatus !== "copied") ||
      recoveryClipboardStatus === "failed";
    return (
      <>
        <p className="focus-recovery-privacy">
          The original data may include private study notes and task details. Only copy it to a
          place you trust.
        </p>
        <button type="button" className="secondary-button" onClick={() => void copyRecoveryData()}>
          {buttonLabel}
        </button>
        {recoveryClipboardStatus === "copied" && (
          <p className="focus-recovery-status" role="status">
            {recoveryCopyStatus === "saved"
              ? "Original study data copied to your clipboard. The local recovery copy is still saved."
              : "Original study data copied to your clipboard. You can now repair or reset the saved study history."}
          </p>
        )}
        {showManualCopy && (
          <div className="focus-recovery-manual-copy">
            <p className="focus-recovery-status">
              {recoveryClipboardStatus === "failed"
                ? recoveryCopyStatus === "saved"
                  ? "Couldn’t copy the original data. The local recovery copy is still saved."
                  : "Couldn’t copy the original data. The original is still on this device until you choose to replace it."
                : "Copy the original study data below before replacing it."}
            </p>
            <label htmlFor="focus-recovery-json">Copy it manually</label>
            <p>Click the box, press Ctrl+A, then Ctrl+C to copy the original data.</p>
            <textarea
              id="focus-recovery-json"
              aria-label="Recovery JSON"
              rows={5}
              readOnly
              value={studyLoad.recoveryRaw}
            />
            {recoveryCopyStatus !== "saved" && (
              <label className="focus-recovery-acknowledgement">
                <input
                  type="checkbox"
                  checked={manualRecoveryAcknowledged}
                  onChange={(event) => setManualRecoveryAcknowledged(event.target.checked)}
                />
                I saved a copy of the original study data somewhere safe.
              </label>
            )}
          </div>
        )}
      </>
    );
  }

  if (storageRecovery) {
    const recoveryMessage =
      recoveryCopyStatus === "saved"
        ? "A recovery copy of the original data is saved on this device."
        : recoveryCopyStatus === "pending"
          ? "Saving a recovery copy of the original data…"
          : studyLoad.recoveryRaw === null
            ? "Daymark could not read the original storage value, so it could not create a recovery copy."
            : "Daymark could not verify or store a recovery copy. Device storage may be unavailable or full.";

    return (
      <div className="focus-page">
        <section className="panel focus-recovery-panel" aria-labelledby="focus-recovery-title">
          <p className="eyebrow">STUDY HISTORY NEEDS ATTENTION</p>
          <h2 id="focus-recovery-title">Saved study history couldn’t be read</h2>
          <p role="alert" className="focus-recovery-alert">
            {studyLoad.recoveryReason} Timer saving is paused until the original data is safely
            copied. Daymark keeps the original until you repair or reset it.
          </p>
          <p className="focus-recovery-status" role="status">
            {recoveryMessage}
          </p>
          {recoveryDataControls("Copy recovery data")}
          <div className="focus-recovery-actions">
            {studyLoad.canRestore ? (
              <button
                type="button"
                className="primary-button"
                onClick={
                  recoverySafeguardAvailable && recoveryCopyStatus !== "saved"
                    ? repairStudyHistoryAfterExternalCopy
                    : retryRecoveryCopy
                }
              >
                {recoverySafeguardAvailable && recoveryCopyStatus !== "saved"
                  ? "Repair using exported copy"
                  : "Retry and repair study history"}
              </button>
            ) : (
              <>
                {studyLoad.recoveryRaw !== null && recoveryCopyStatus === "failed" && (
                  <button type="button" className="secondary-button" onClick={retryRecoveryCopy}>
                    Retry recovery copy
                  </button>
                )}
                <button
                  type="button"
                  className="primary-button"
                  onClick={continueWithNewStudyHistory}
                  disabled={studyLoad.recoveryRaw === null || !recoverySafeguardAvailable}
                >
                  Start new study history
                </button>
              </>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="focus-page">
      {recoveredHistoryNotice && studyLoad.recoveryReason !== null && (
        <section className="panel focus-recovery-notice" aria-labelledby="focus-recovered-title">
          <div>
            <p className="eyebrow">STUDY HISTORY RECOVERED</p>
            <h2 id="focus-recovered-title">Focus is ready</h2>
            <p className="focus-recovery-status" role="status">
              Daymark restored the study data it could read. The untouched original is saved on this
              device.
            </p>
          </div>
          <div className="focus-recovery-notice-actions">
            {recoveryDataControls("Copy original study data")}
            <button
              type="button"
              className="secondary-button"
              onClick={() => setRecoveredHistoryNotice(false)}
            >
              Dismiss
            </button>
          </div>
        </section>
      )}
      <section className="panel focus-panel" aria-label="Study timer">
        <p className="eyebrow">YOUR STUDY TIME</p>
        <h2>
          {saved.style === "stopwatch" ? "Study timer" : saved.mode === "focus" ? "Focus" : "Break"}
        </h2>
        <div className="focus-modes" role="group" aria-label="Timer style">
          <button
            className={saved.style === "stopwatch" ? "selected" : ""}
            aria-pressed={saved.style === "stopwatch"}
            disabled={!canChangeTimerStyle}
            onClick={() => changeStyle("stopwatch")}
          >
            Stopwatch
          </button>
          <button
            className={saved.style === "pomodoro" ? "selected" : ""}
            aria-pressed={saved.style === "pomodoro"}
            disabled={!canChangeTimerStyle}
            onClick={() => changeStyle("pomodoro")}
          >
            Pomodoro
          </button>
        </div>
        {saved.style === "pomodoro" && (
          <div
            className="focus-modes focus-break-modes"
            role="group"
            aria-label="Pomodoro interval"
          >
            <button
              className={saved.mode === "focus" ? "selected" : ""}
              aria-pressed={saved.mode === "focus"}
              disabled={!canConfigureIntervals}
              onClick={() =>
                setSaved((state) => ({
                  ...state,
                  mode: "focus",
                  startedAt: null,
                  closedSegments: [],
                  activeSegmentStartedAt: null,
                  segmentTrackingAvailable: true,
                  remainingMs: timerPreferences.focusMinutes * 60_000,
                }))
              }
            >
              Focus · {timerPreferences.focusMinutes} min
            </button>
            <button
              className={saved.mode === "break" ? "selected" : ""}
              aria-pressed={saved.mode === "break"}
              disabled={!canConfigureIntervals}
              onClick={() =>
                setSaved((state) => ({
                  ...state,
                  mode: "break",
                  startedAt: null,
                  closedSegments: [],
                  activeSegmentStartedAt: null,
                  segmentTrackingAvailable: true,
                  remainingMs: timerPreferences.breakMinutes * 60_000,
                }))
              }
            >
              Break · {timerPreferences.breakMinutes} min
            </button>
          </div>
        )}
        {saved.style === "pomodoro" && (
          <div className="pomodoro-duration-controls" aria-label="Adjust Pomodoro durations">
            {(["focus", "break"] as const).map((mode) => {
              const value = timerPreferencesValueFor(mode, timerPreferences);
              const minimum = mode === "focus" ? 5 : 1;
              const maximum = mode === "focus" ? 180 : 60;
              return (
                <div className="pomodoro-duration-control" key={mode}>
                  <span>{mode === "focus" ? "Focus length" : "Break length"}</span>
                  <div>
                    <button
                      type="button"
                      aria-label={`Decrease ${mode} time`}
                      disabled={!canConfigureIntervals || value <= minimum}
                      onClick={() => adjustPomodoroMinutes(mode, -1)}
                    >
                      −
                    </button>
                    <strong>{value} min</strong>
                    <button
                      type="button"
                      aria-label={`Increase ${mode} time`}
                      disabled={!canConfigureIntervals || value >= maximum}
                      onClick={() => adjustPomodoroMinutes(mode, 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <button
          type="button"
          className={`focus-clock ${running ? "is-running" : ""}`}
          onClick={start}
          disabled={running || pendingSession !== null}
          aria-label={`${running ? "Timer running" : timerHasProgress ? "Resume" : "Start"} ${saved.style === "pomodoro" ? saved.mode : "stopwatch"}; ${timeLabel} ${saved.style === "stopwatch" ? "elapsed" : "remaining"}`}
        >
          <svg viewBox="0 0 220 220" aria-hidden="true">
            <circle className="focus-clock-track" cx="110" cy="110" r="96" />
            <circle
              className="focus-clock-progress"
              cx="110"
              cy="110"
              r="96"
              pathLength="1"
              style={{ strokeDashoffset: saved.style === "stopwatch" ? 1 - progress : progress }}
            />
          </svg>
          <div className="focus-clock-reading" aria-hidden="true">
            <strong>{timeLabel}</strong>
            <span>{saved.style === "stopwatch" ? "elapsed" : "time left"}</span>
          </div>
        </button>
        <span
          className="sr-only"
          role="timer"
          aria-label={`${saved.style === "pomodoro" ? (saved.mode === "focus" ? "Focus" : "Break") : "Study"} timer`}
        >
          {timeLabel} {saved.style === "stopwatch" ? "elapsed" : "remaining"}
        </span>
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {timerAnnouncement}
        </p>
        <div className="study-subject-picker">
          <label className="focus-task-label">
            Study subject
            <select
              disabled={pendingSession !== null || running || timerHasProgress}
              value={saved.subjectId}
              onChange={(event) =>
                setSaved((state) => ({ ...state, subjectId: event.target.value }))
              }
            >
              <option value="">General study</option>
              {saved.subjects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="study-add-subject"
            onClick={() => setSubjectFormOpen((open) => !open)}
            aria-expanded={subjectFormOpen}
            aria-controls="focus-subject-form"
          >
            {subjectFormOpen ? "Close" : "+ Add subject"}
          </button>
        </div>
        {subjectFormOpen && (
          <form id="focus-subject-form" className="study-subject-form" onSubmit={addSubject}>
            <label>
              Subject name
              <input
                ref={subjectNameInputRef}
                maxLength={36}
                value={subjectNameDraft}
                onChange={(event) => setSubjectNameDraft(event.target.value)}
                placeholder="e.g. Biology"
              />
            </label>
            <label>
              Colour
              <input
                aria-label="Choose subject colour"
                type="color"
                value={subjectColorDraft}
                onChange={(event) => setSubjectColorDraft(event.target.value)}
              />
            </label>
            <button className="secondary-button" disabled={!subjectNameDraft.trim()}>
              Add subject
            </button>
          </form>
        )}
        <label className="focus-task-label">
          Task <span className="optional-label">optional</span>
          <select
            disabled={tasksLoading || pendingSession !== null || running || timerHasProgress}
            aria-busy={tasksLoading}
            value={saved.taskId}
            onChange={(event) => setSaved((state) => ({ ...state, taskId: event.target.value }))}
          >
            <option value="">
              {tasksLoading
                ? "Loading tasks…"
                : tasksLoadFailed
                  ? "Tasks unavailable"
                  : "No task linked"}
            </option>
            {saved.activeTaskSnapshot &&
              !tasks.some((item) => item.id === saved.activeTaskSnapshot?.id) && (
                <option value={saved.activeTaskSnapshot.id}>
                  {saved.activeTaskSnapshot.title}
                </option>
              )}
            {tasks.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        <div className="focus-actions">
          {running ? (
            <button className="secondary-button" onClick={pause}>
              Pause
            </button>
          ) : (
            <button className="primary-button" onClick={start} disabled={pendingSession !== null}>
              {timerHasProgress ? "Resume" : "Start studying"}
            </button>
          )}
          <button
            className="secondary-button"
            onClick={reset}
            disabled={elapsed === 0 || pendingSession !== null}
          >
            Reset
          </button>
          <button
            className="secondary-button"
            onClick={finish}
            disabled={elapsed === 0 || pendingSession !== null}
          >
            Finish session
          </button>
        </div>
        {(task || subject) && (
          <p className="focus-selected-task">
            Tracking <strong>{subject?.name ?? "General study"}</strong>
            {task && <> · {task.title}</>}
          </p>
        )}
        {pendingSession && (
          <form className="study-notes-form" onSubmit={saveFinishedSession}>
            <div>
              <strong>What did you work on?</strong>
              <span>
                {formatDuration(pendingSession.durationSeconds)} ·{" "}
                {pendingSession.subjectName ?? pendingSession.taskTitle ?? "General study"}
              </span>
            </div>
            <textarea
              ref={sessionNotesRef}
              maxLength={1000}
              value={sessionNotes}
              onChange={(event) =>
                setSaved((state) => ({ ...state, sessionNotes: event.target.value }))
              }
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="Add a quick note about this session…"
              aria-label="Study session notes"
            />
            <div className="study-notes-actions">
              <small>Ctrl + Enter to save</small>
              <span>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() =>
                    setSaved((state) => ({
                      ...state,
                      pendingSession: null,
                      sessionNotes: "",
                    }))
                  }
                >
                  Cancel
                </button>
                <button className="primary-button">Save session</button>
              </span>
            </div>
          </form>
        )}
        {storageWarning && (
          <div className="error-message focus-storage-warning">
            <p role="alert">
              Timer changes couldn’t be saved on this device. Free up storage and retry; your latest
              changes may be lost if you close Daymark.
            </p>
            <button
              type="button"
              className="secondary-button"
              onClick={() => setSaved((state) => ({ ...state }))}
            >
              Retry save
            </button>
          </div>
        )}
        <p className="focus-session-count">
          {formatDuration(
            saved.sessions.reduce((sum, session) => sum + session.durationSeconds, 0),
          )}{" "}
          logged · {saved.sessions.length} sessions
        </p>
      </section>
    </div>
  );
}
