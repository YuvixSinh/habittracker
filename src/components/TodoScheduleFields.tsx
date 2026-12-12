export function TodoScheduleFields({
  startTime,
  endTime,
  onStartTimeChange,
  onEndTimeChange,
}: {
  startTime: string;
  endTime: string;
  onStartTimeChange: (value: string) => void;
  onEndTimeChange: (value: string) => void;
}) {
  return (
    <div className="todo-schedule-fields">
      <label>
        Starts
        <input
          type="time"
          value={startTime}
          onChange={(event) => onStartTimeChange(event.target.value)}
        />
      </label>
      <label>
        Ends
        <input
          type="time"
          min={startTime || undefined}
          value={endTime}
          onChange={(event) => onEndTimeChange(event.target.value)}
        />
      </label>
      <small>Optional · enter both times to place this task on the calendar.</small>
    </div>
  );
}
