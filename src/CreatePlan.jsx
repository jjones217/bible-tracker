import { useMemo, useState } from "react";
import { C } from "./theme";
import { BIBLE_BOOKS } from "./bibleBooks";
import { createPlan, getPlanState, addDays, daysBetween } from "./planEngine";
import {
  Button, MISSED_DAYS, MAX_DAYS, cardStyle, labelStyle, inputStyle,
  DayReading, isSideBySide, dateProblem, formatDate, formatLongDate,
} from "./planUi";
import { PRESETS, presetPlan, presetSummary } from "./presets";

const SCOPES = [["all", "Whole Bible"], ["OT", "Old Testament"], ["NT", "New Testament"], ["books", "Choose books"]];

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ ...labelStyle, marginBottom: 8 }}>{label}</div>
      {children}
    </div>
  );
}

function Choices({ options, value, onChange }) {
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {options.map(([v, text]) => (
        <Button key={v} kind={value === v ? "primary" : "plain"} aria-pressed={value === v} onClick={() => onChange(v)}>
          {text}
        </Button>
      ))}
    </div>
  );
}

// Until a date is picked, the start follows today, even past midnight.
function useStartDate(today) {
  const [picked, setStartDate] = useState(null);
  return [picked ?? today, setStartDate];
}

function startProblem(startDate, today) {
  if (dateProblem(startDate)) return "Enter a start date.";
  return startDate < today ? "The start date has already passed." : null;
}

function NameField({ value, onChange }) {
  return (
    <Field label="Name">
      <input aria-label="Plan name" value={value} maxLength={60} onChange={(e) => onChange(e.target.value)} style={inputStyle} />
    </Field>
  );
}

function StartField({ value, today, onChange }) {
  return (
    <Field label="Start date">
      <input type="date" aria-label="Start date" value={value} min={today}
        onChange={(e) => onChange(e.target.value)} style={inputStyle} />
    </Field>
  );
}

function MissedDaysField({ value, onChange }) {
  return (
    <Field label="If you miss days">
      {MISSED_DAYS.map((m) => (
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

function Preview({ plan, problem }) {
  const preview = useMemo(() => (plan ? getPlanState(plan, plan.startDate) : null), [plan]);
  return (
    <Field label="First week">
      {preview ? (
        <div data-testid="preview">
          <div style={{ fontSize: 12, color: C.textMid, marginBottom: 8 }}>
            {preview.progress.total} chapters, finishing {formatLongDate(preview.projectedFinish)}
          </div>
          {preview.schedule.slice(0, 7).map((day) => (
            <div key={day.date} style={{ display: "flex", gap: 10, padding: "5px 0", borderBottom: "1px solid " + C.borderDim, fontSize: 13 }}>
              <span style={{ flex: "none", width: 92, color: C.textDim }}>{formatDate(day.date)}</span>
              <span style={{ minWidth: 0 }}>
                <DayReading chapters={day.chapters} sideBySide={isSideBySide(plan)} />
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ fontSize: 13, color: C.textDim }}>{problem}</div>
      )}
    </Field>
  );
}

function FormShell({ title, plan, name, onCreate, onBack, onCancel, children }) {
  const submit = (e) => {
    e.preventDefault();
    if (plan && name.trim()) onCreate({ ...plan, name: name.trim() });
  };
  return (
    <form onSubmit={submit} style={cardStyle}>
      <div style={{ fontSize: 18, color: C.accent, marginBottom: 18 }}>{title}</div>
      {children}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap" }}>
        {plan && !name.trim() && <span style={{ fontSize: 12, color: C.textDim }}>Name the plan to start it.</span>}
        <Button onClick={onBack} style={{ marginRight: "auto" }}>← Back</Button>
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" kind="primary" disabled={!plan || !name.trim()}>Start plan</Button>
      </div>
    </form>
  );
}

function PaceForm({ today, onCreate, onBack, onCancel }) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState("all");
  const [books, setBooks] = useState([]);
  const [startDate, setStartDate] = useStartDate(today);
  const [pace, setPace] = useState("date");
  const [finishDate, setFinishDate] = useState("");
  const [perDay, setPerDay] = useState("");
  const [missedDays, setMissedDays] = useState("recalculate");

  // The plan as it would be saved, or the reason it can't be yet.
  const { plan, problem } = useMemo(() => {
    if (scope === "books" && !books.length) return { problem: "Choose at least one book." };
    const startError = startProblem(startDate, today);
    if (startError) return { problem: startError };
    const options = { type: "pace", missedDays, startDate, scope: scope === "books" ? books : scope };
    if (pace === "date") {
      if (dateProblem(finishDate)) return { problem: "Enter a finish date." };
      if (finishDate < startDate) return { problem: "The finish date is before the start date." };
      if (finishDate < today) return { problem: "The finish date has already passed." };
      if (daysBetween(startDate, finishDate) >= MAX_DAYS) return { problem: "Plans can be up to 10 years long." };
      options.finishDate = finishDate;
    } else {
      const n = Number(perDay);
      if (!Number.isInteger(n) || n < 1) return { problem: "Enter a whole number of chapters per day." };
      options.chaptersPerDay = n;
    }
    return { plan: createPlan(options) };
  }, [scope, books, startDate, pace, finishDate, perDay, missedDays, today]);

  const toggleBook = (book) =>
    setBooks((prev) => (prev.includes(book) ? prev.filter((b) => b !== book) : [...prev, book]));

  return (
    <FormShell title="Your own pace" plan={plan} name={name} onCreate={onCreate} onBack={onBack} onCancel={onCancel}>
      <NameField value={name} onChange={setName} />

      <Field label="What to read">
        <Choices options={SCOPES} value={scope} onChange={setScope} />
        {scope === "books" && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10, maxHeight: 220, overflowY: "auto" }}>
            {BIBLE_BOOKS.map((b) => (
              <Button key={b.name} kind={books.includes(b.name) ? "primary" : "plain"}
                aria-pressed={books.includes(b.name)} onClick={() => toggleBook(b.name)}
                style={{ padding: "4px 10px", minHeight: 34, fontSize: 12 }}>
                {b.name}
              </Button>
            ))}
          </div>
        )}
      </Field>

      <StartField value={startDate} today={today} onChange={setStartDate} />

      <Field label="Pace">
        <Choices options={[["date", "Finish date"], ["perDay", "Chapters per day"]]} value={pace} onChange={setPace} />
        <div style={{ marginTop: 10 }}>
          {pace === "date" ? (
            <input type="date" aria-label="Finish date" value={finishDate} min={startDate > today ? startDate : today}
              max={dateProblem(startDate) ? undefined : addDays(startDate, MAX_DAYS - 1)}
              onChange={(e) => setFinishDate(e.target.value)} style={inputStyle} />
          ) : (
            <input type="number" aria-label="Chapters per day" inputMode="numeric" min="1" step="1" value={perDay}
              onChange={(e) => setPerDay(e.target.value)} style={inputStyle} />
          )}
        </div>
      </Field>

      <MissedDaysField value={missedDays} onChange={setMissedDays} />
      <Preview plan={plan} problem={problem} />
    </FormShell>
  );
}

function PresetForm({ preset, today, onCreate, onBack, onCancel }) {
  const [name, setName] = useState(preset.name);
  const [startDate, setStartDate] = useStartDate(today);
  const [missedDays, setMissedDays] = useState("recalculate");
  const problem = startProblem(startDate, today);
  const plan = useMemo(
    () => (problem ? undefined : presetPlan(preset, { startDate, missedDays })),
    [preset, problem, startDate, missedDays]
  );

  return (
    <FormShell title={preset.name} plan={plan} name={name} onCreate={onCreate} onBack={onBack} onCancel={onCancel}>
      <div style={{ fontSize: 13, color: C.textMid, marginBottom: 18 }}>{describe(preset)}</div>
      <NameField value={name} onChange={setName} />
      <StartField value={startDate} today={today} onChange={setStartDate} />
      <MissedDaysField value={missedDays} onChange={setMissedDays} />
      <Preview plan={plan} problem={problem} />
    </FormShell>
  );
}

function describe(preset) {
  const { days, chapters, perDay } = presetSummary(preset);
  return days + " days · " + chapters + " chapters · about " + perDay.toFixed(1) + " a day";
}

function Option({ title, detail, onClick }) {
  return (
    <Button onClick={onClick} style={{ display: "block", width: "100%", textAlign: "left", padding: "12px 16px", marginBottom: 10 }}>
      <span style={{ display: "block", fontSize: 15, color: C.accent }}>{title}</span>
      <span style={{ display: "block", fontSize: 12, color: C.textDim, marginTop: 4 }}>{detail}</span>
    </Button>
  );
}

export default function CreatePlan({ today, onCreate, onCancel }) {
  // null until the user chooses, then "pace" or a preset.
  const [choice, setChoice] = useState(null);
  const form = { today, onCreate, onCancel, onBack: () => setChoice(null) };

  if (choice === "pace") return <PaceForm {...form} />;
  if (choice) return <PresetForm preset={choice} {...form} />;

  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 18, color: C.accent, marginBottom: 18 }}>New reading plan</div>
      <div style={{ ...labelStyle, marginBottom: 8 }}>Presets</div>
      {PRESETS.map((p) => <Option key={p.id} title={p.name} detail={describe(p)} onClick={() => setChoice(p)} />)}
      <div style={{ ...labelStyle, margin: "16px 0 8px" }}>Or set it yourself</div>
      <Option title="Your own pace" detail="Choose what to read and how fast." onClick={() => setChoice("pace")} />
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
