// Fields shared by the create forms.
import { useState } from "react";
import { C } from "./theme";
import { MISSED_DAYS, labelStyle, inputStyle, dateProblem } from "./planUi";

export function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ ...labelStyle, marginBottom: 8 }}>{label}</div>
      {children}
    </div>
  );
}

// Until a date is picked, the start follows today, even past midnight.
export function useStartDate(today, initial = null) {
  const [picked, setStartDate] = useState(initial);
  return [picked ?? today, setStartDate, picked];
}

export function startProblem(startDate, today) {
  if (dateProblem(startDate)) return "Enter a start date.";
  return startDate < today ? "The start date has already passed." : null;
}

export function NameField({ value, onChange }) {
  return (
    <Field label="Name">
      <input aria-label="Plan name" value={value} maxLength={60} onChange={(e) => onChange(e.target.value)} style={inputStyle} />
    </Field>
  );
}

export function StartField({ value, today, onChange }) {
  return (
    <Field label="Start date">
      <input type="date" aria-label="Start date" value={value} min={today}
        onChange={(e) => onChange(e.target.value)} style={inputStyle} />
    </Field>
  );
}

export function MissedDaysField({ value, onChange, options = MISSED_DAYS }) {
  return (
    <Field label="If you miss days">
      {options.map((m) => (
        <label key={m.value} style={{ display: "flex", gap: 10, marginBottom: 10, cursor: "pointer" }}>
          <input type="radio" name="missedDays" checked={value === m.value} onChange={() => onChange(m.value)}
            style={{ width: 18, height: 18, flex: "none", accentColor: C.accentDim }} />
          <span>
            <span style={{ display: "block", fontSize: 14, color: C.text }}>{m.label}</span>
            <span style={{ display: "block", fontSize: 12, color: C.textDim }}>{m.help}</span>
          </span>
        </label>
      ))}
    </Field>
  );
}
