import { useState } from "react";
import { C, FONT } from "./theme";
import { addDays } from "./planEngine";
import { splitChapterId } from "./planSync";

export const MISSED_DAYS = [
  { value: "recalculate", label: "Recalculate", help: "Keep the finish date and spread what's left over the remaining days." },
  { value: "shift", label: "Shift", help: "Keep each day's reading and move the finish date later." },
  { value: "overdue", label: "Overdue", help: "Keep the dates. Missed chapters pile up until read." },
];

export const STATUS_LABELS = { active: "Active", paused: "Paused", finished: "Finished" };

// Longest plan allowed, so a mistyped year can't build millions of days.
export const MAX_DAYS = 3660;

export function dateProblem(date) {
  return /^20\d\d-\d\d-\d\d$/.test(date) ? null : "Enter a full date.";
}

export function formatDate(date, options = { weekday: "short", month: "short", day: "numeric" }) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, options);
}

export const formatLongDate = (date) => formatDate(date, { month: "short", day: "numeric", year: "numeric" });

export function chapterLabel(id) {
  const [book, chapter] = splitChapterId(id);
  return book + " " + chapter;
}

// "Genesis 1–4" rather than four entries. A run breaks where the checked state does.
export function chapterRanges(chapters) {
  const runs = [];
  chapters.forEach(({ chapter: id, done }) => {
    const [book, n] = splitChapterId(id);
    const run = runs[runs.length - 1];
    if (run && run.book === book && run.last === n - 1 && run.done === done) run.last = n;
    else runs.push({ book, first: n, last: n, done });
  });
  return runs.map((r) => ({
    label: r.book + " " + r.first + (r.last > r.first ? "–" + r.last : ""),
    done: r.done,
  }));
}

export const cardStyle = {
  background: "linear-gradient(135deg, " + C.cardBg + " 0%, " + C.cardBgAlt + " 100%)",
  borderRadius: 14, padding: "18px 20px", marginBottom: 20,
  border: "1px solid " + C.borderAccent,
};

export const labelStyle = {
  fontSize: 12, color: C.textMid, letterSpacing: 1.5, textTransform: "uppercase",
};

export const inputStyle = {
  width: "100%", minWidth: 0, boxSizing: "border-box", minHeight: 40,
  background: C.bg, color: C.text, colorScheme: "dark",
  border: "1px solid " + C.borderAccent, borderRadius: 8, padding: "8px 12px",
  fontSize: 16, fontFamily: FONT, // 16px stops phones zooming in on focus
};

export function Button({ kind = "plain", style, ...props }) {
  const kinds = {
    plain: { background: "transparent", border: "1px solid " + C.borderAccent, color: C.textMid },
    primary: { background: "rgba(111,207,138,0.15)", border: "1px solid rgba(111,207,138,0.5)", color: C.accent },
    danger: { background: C.resetBg, border: "1px solid " + C.resetBorder, color: C.resetText },
  };
  return (
    <button
      type="button"
      {...props}
      style={{
        ...kinds[kind], borderRadius: 8, padding: "8px 16px", minHeight: 38, fontSize: 13,
        fontFamily: FONT, cursor: props.disabled ? "not-allowed" : "pointer",
        opacity: props.disabled ? 0.5 : 1, ...style,
      }}
    />
  );
}

export function ProgressBar({ progress }) {
  return (
    <>
      <div style={{ background: C.bg, borderRadius: 6, height: 6, overflow: "hidden" }}>
        <div style={{
          height: "100%", width: progress.percent + "%",
          background: "linear-gradient(90deg, " + C.accentDark + ", " + C.accent + ")",
        }} />
      </div>
      <div style={{ fontSize: 11, color: C.textDim, marginTop: 6 }}>
        {progress.done} of {progress.total} chapters ({progress.percent.toFixed(1)}%)
      </div>
    </>
  );
}

export function Modal({ title, onClose, children }) {
  return (
    <div onClick={onClose} style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 100,
      display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
    }}>
      <div role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} style={{
        background: C.cardBg, border: "1px solid " + C.borderAccent, borderRadius: 14,
        padding: 24, maxWidth: 340, width: "100%", textAlign: "center",
      }}>
        <div style={{ fontSize: 16, color: C.accent, marginBottom: 12 }}>{title}</div>
        {children}
      </div>
    </div>
  );
}

// Used wherever a Recalculate plan has run past its finish date.
export function NewFinishDate({ plan, today, action, onSubmit, onCancel }) {
  const [date, setDate] = useState("");
  const min = today > plan.startDate ? today : plan.startDate;
  const max = addDays(min, MAX_DAYS);
  const valid = !dateProblem(date) && date >= min && date <= max;
  return (
    <div>
      <div style={{ fontSize: 13, color: C.textMid, marginBottom: 10 }}>
        The finish date ({formatLongDate(plan.endDate)}) has passed. Choose a new one.
      </div>
      <input type="date" aria-label="New finish date" value={date} min={min} max={max}
        onChange={(e) => setDate(e.target.value)} style={{ ...inputStyle, marginBottom: 10 }} />
      <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button kind="primary" disabled={!valid} onClick={() => onSubmit(date)}>{action}</Button>
      </div>
    </div>
  );
}
