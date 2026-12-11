import { useState } from "react";
import {
  loadFocusTimerPreferences,
  playTimerEndSound,
  saveFocusTimerPreferences,
  type TimerEndSound,
} from "../domain/focusTimerPreferences";
import "../styles/focusTimerSettings.css";

export function FocusTimerSettings() {
  const [sound, setSound] = useState<TimerEndSound>(() => loadFocusTimerPreferences().endSound);

  function changeSound(value: TimerEndSound) {
    setSound(value);
    saveFocusTimerPreferences({ ...loadFocusTimerPreferences(), endSound: value });
  }

  return (
    <section
      className="panel settings-panel timer-settings-panel"
      aria-labelledby="timer-settings-title"
    >
      <p className="eyebrow">MAKE IT YOURS</p>
      <h2 id="timer-settings-title">Study timer</h2>
      <p>Choose the sound you hear when a focus or break timer ends.</p>
      <div className="timer-sound-control">
        <label htmlFor="timer-end-sound">Timer-end sound</label>
        <div className="timer-sound-row">
          <select
            id="timer-end-sound"
            value={sound}
            onChange={(event) => changeSound(event.target.value as TimerEndSound)}
          >
            <option value="gentle">Gentle chime</option>
            <option value="bell">Three-note bell</option>
            <option value="none">No sound</option>
          </select>
          <button
            type="button"
            className="secondary-button"
            onClick={() => playTimerEndSound(sound)}
            disabled={sound === "none"}
          >
            Preview
          </button>
        </div>
      </div>
      <small className="timer-settings-note">
        The selected sound plays only when a Pomodoro interval finishes.
      </small>
    </section>
  );
}
