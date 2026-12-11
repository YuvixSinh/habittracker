export type TimerEndSound = "gentle" | "bell" | "none";
export type FocusTimerPreferences = {
  focusMinutes: number;
  breakMinutes: number;
  endSound: TimerEndSound;
};

export const FOCUS_TIMER_PREFERENCES_KEY = "daymark.focus.preferences.v1";
export const DEFAULT_FOCUS_TIMER_PREFERENCES: FocusTimerPreferences = {
  focusMinutes: 25,
  breakMinutes: 5,
  endSound: "gentle",
};

function clampMinutes(value: unknown, fallback: number, min: number, max: number) {
  const number = typeof value === "number" ? Math.round(value) : Number.NaN;
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

export function normalizeFocusTimerPreferences(value: unknown): FocusTimerPreferences {
  if (!value || typeof value !== "object") return DEFAULT_FOCUS_TIMER_PREFERENCES;
  const raw = value as Partial<FocusTimerPreferences>;
  return {
    focusMinutes: clampMinutes(
      raw.focusMinutes,
      DEFAULT_FOCUS_TIMER_PREFERENCES.focusMinutes,
      5,
      180,
    ),
    breakMinutes: clampMinutes(
      raw.breakMinutes,
      DEFAULT_FOCUS_TIMER_PREFERENCES.breakMinutes,
      1,
      60,
    ),
    endSound: raw.endSound === "bell" || raw.endSound === "none" ? raw.endSound : "gentle",
  };
}

export function loadFocusTimerPreferences(): FocusTimerPreferences {
  try {
    const stored = globalThis.localStorage?.getItem(FOCUS_TIMER_PREFERENCES_KEY);
    return stored
      ? normalizeFocusTimerPreferences(JSON.parse(stored))
      : DEFAULT_FOCUS_TIMER_PREFERENCES;
  } catch {
    return DEFAULT_FOCUS_TIMER_PREFERENCES;
  }
}

export function saveFocusTimerPreferences(value: FocusTimerPreferences) {
  const normalized = normalizeFocusTimerPreferences(value);
  try {
    globalThis.localStorage?.setItem(FOCUS_TIMER_PREFERENCES_KEY, JSON.stringify(normalized));
  } catch {
    /* Preferences remain usable for this app session when storage is unavailable. */
  }
  return normalized;
}

let sharedAudioContext: AudioContext | null = null;

function getAudioContext() {
  if (typeof window === "undefined" || !window.AudioContext) return null;
  try {
    sharedAudioContext ??= new window.AudioContext();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

export function unlockTimerAudio() {
  const context = getAudioContext();
  if (context?.state === "suspended") void context.resume().catch(() => {});
}

export function playTimerEndSound(sound: TimerEndSound) {
  if (sound === "none" || typeof window === "undefined") return;
  const context = getAudioContext();
  if (!context) return;
  void context
    .resume()
    .then(() => {
      const notes = sound === "bell" ? [660, 880, 660] : [523.25, 659.25];
      const now = context.currentTime;
      notes.forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const startAt = now + index * (sound === "bell" ? 0.22 : 0.18);
        oscillator.type = "sine";
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0, startAt);
        gain.gain.linearRampToValueAtTime(0.11, startAt + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.24);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(startAt);
        oscillator.stop(startAt + 0.26);
      });
    })
    .catch(() => {
      /* Audio may be blocked by the host; session saving continues normally. */
    });
}
