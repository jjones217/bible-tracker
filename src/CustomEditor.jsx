import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { C } from "./theme";
import { BIBLE_BOOKS } from "./bibleBooks";
import { createPlan, addDays, MAX_DAYS } from "./planEngine";
import { Button, MISSED_DAYS, DayReading, cardStyle, labelStyle, inputStyle, chapterLabel, formatDate, formatLongDate } from "./planUi";
import { NameField, StartField, MissedDaysField, useStartDate, startProblem } from "./planForm";
import {
  addRange, quickFill, addDay, removeWithUndo, canUndo, undoRemoval, moveDay, removeChapter, planDays, chapterCount,
} from "./customDays";
import { browserStorage, emptyDraft, loadDraft, saveDraft, clearDraft, clearCreatedDraft } from "./customDraft";

const UNDO_MS = 10000;
const OPTIONS = MISSED_DAYS.filter((m) => m.value !== "recalculate");
const smallButton = { padding: "4px 10px", minWidth: 38 };
const errorStyle = { fontSize: 13, color: C.resetText, marginTop: 8 };

// A book and a chapter range. Picking a book fills in all of its chapters.
function useRange() {
  const [book, setBook] = useState("Genesis");
  const [first, setFirst] = useState("1");
  const [last, setLast] = useState("50");
  const pick = (name) => {
    setBook(name);
    setFirst("1");
    setLast(String(BIBLE_BOOKS.find((b) => b.name === name).chapters));
  };
  return { book, first, last, pick, setFirst, setLast };
}

function NumberInput({ label, value, onChange }) {
  return (
    <label style={{ flex: "1 1 70px", minWidth: 0, fontSize: 11, color: C.textMid }}>
      {label}
      <input type="number" inputMode="numeric" min="1" value={value} onChange={(e) => onChange(e.target.value)}
        style={{ ...inputStyle, display: "block", marginTop: 4 }} />
    </label>
  );
}

function RangeFields({ range, children }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
      <label style={{ flex: "2 1 150px", minWidth: 0, fontSize: 11, color: C.textMid }}>
        Book
        <select value={range.book} onChange={(e) => range.pick(e.target.value)} style={{ ...inputStyle, display: "block", marginTop: 4 }}>
          {BIBLE_BOOKS.map((b) => <option key={b.name}>{b.name}</option>)}
        </select>
      </label>
      <NumberInput label="First chapter" value={range.first} onChange={range.setFirst} />
      <NumberInput label="Last chapter" value={range.last} onChange={range.setLast} />
      {children}
    </div>
  );
}

function QuickFill({ onFill }) {
  const range = useRange();
  const [perDay, setPerDay] = useState("1");
  const [message, setMessage] = useState(null);

  const fill = () => {
    const result = onFill(range.book, Number(range.first), Number(range.last), Number(perDay));
    setMessage(result.error
      ? { error: true, text: result.error }
      : { text: "Added " + result.added + (result.added === 1 ? " day" : " days") + " to the end of the list." });
  };

  return (
    <div role="group" aria-label="Quick fill" style={{
      border: "1px solid rgba(111,207,138,0.5)", borderRadius: 10, padding: 14, marginBottom: 18,
    }}>
      <div style={{ fontSize: 15, color: C.accent }}>Quick fill</div>
      <div style={{ fontSize: 12, color: C.textDim, margin: "4px 0 10px" }}>
        Add a run of days at once, a few chapters on each.
      </div>
      <RangeFields range={range}>
        <NumberInput label="Chapters per day" value={perDay} onChange={setPerDay} />
      </RangeFields>
      <Button kind="primary" onClick={fill} style={{ marginTop: 10, width: "100%" }}>Add days</Button>
      {message && (
        <div role="status" style={message.error ? errorStyle : { ...errorStyle, color: C.textMid }}>{message.text}</div>
      )}
    </div>
  );
}

function DayEditor({ index, chapters, onAdd, onRemoveChapter }) {
  const range = useRange();
  const [error, setError] = useState(null);
  return (
    <div style={{ margin: "10px 0 4px" }}>
      {chapters.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          {chapters.map((id) => (
            <Button key={id} aria-label={"Remove " + chapterLabel(id)} onClick={() => onRemoveChapter(index, id)}
              style={{ padding: "4px 10px", fontSize: 12, color: C.text }}>
              {chapterLabel(id)} ✕
            </Button>
          ))}
        </div>
      )}
      <RangeFields range={range}>
        <Button kind="primary" onClick={() => setError(onAdd(index, range.book, Number(range.first), Number(range.last)))}>
          Add to day {index + 1}
        </Button>
      </RangeFields>
      {error && <div role="alert" style={errorStyle}>{error}</div>}
    </div>
  );
}

// Memoized so that a change to one day doesn't redraw a year of them.
const DayRow = memo(function DayRow({ index, chapters, date, open, isLast, onToggle, onMove, onRemove, onAdd, onRemoveChapter }) {
  const n = index + 1;
  const reading = useMemo(() => chapters.map((chapter) => ({ chapter, done: false })), [chapters]);
  return (
    <li data-testid="day" style={{ padding: "8px 0", borderBottom: "1px solid " + C.borderDim }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 12, color: C.textMid }}>
          Day {n}{date && " · " + formatDate(date)}
        </span>
        <span style={{ display: "flex", gap: 4, flex: "none" }}>
          <Button aria-label={(open ? "Close day " : "Edit day ") + n} aria-expanded={open} onClick={() => onToggle(index)}
            kind={open ? "primary" : "plain"} style={smallButton}>{open ? "Done" : "Edit"}</Button>
          <Button aria-label={"Move day " + n + " up"} disabled={index === 0} onClick={() => onMove(index, -1)} style={smallButton}>↑</Button>
          <Button aria-label={"Move day " + n + " down"} disabled={isLast} onClick={() => onMove(index, 1)} style={smallButton}>↓</Button>
          <Button aria-label={"Remove day " + n} kind="danger" onClick={() => onRemove(index)} style={smallButton}>✕</Button>
        </span>
      </div>
      <div style={{ fontSize: 14, marginTop: 2 }}><DayReading chapters={reading} /></div>
      {open && <DayEditor index={index} chapters={chapters} onAdd={onAdd} onRemoveChapter={onRemoveChapter} />}
    </li>
  );
});

function Editor({ initial, userId, today, onCreate, onBack, onCancel }) {
  const [name, setName] = useState(initial.name);
  const [startDate, setStartDate, pickedStart] = useStartDate(today, initial.startDate);
  const [missedDays, setMissedDays] = useState(initial.missedDays);
  const [days, setDays] = useState(initial.days);
  const [open, setOpen] = useState(null);
  const [kept, setKept] = useState(true);
  const [removed, setRemoved] = useState(null);

  useEffect(() => {
    if (!removed) return undefined;
    const timer = setTimeout(() => setRemoved(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [removed]);

  const draft = useMemo(() => ({ name, startDate: pickedStart, missedDays, days }), [name, pickedStart, missedDays, days]);
  // Nothing is written until something changes, so opening the editor makes no draft.
  useEffect(() => {
    if (draft.days !== initial.days || draft.name !== initial.name ||
        draft.startDate !== initial.startDate || draft.missedDays !== initial.missedDays) {
      setKept(saveDraft(browserStorage(), userId, draft));
    }
  }, [draft, initial, userId]);

  // The handlers passed to rows must stay the same between renders, so the ones
  // that need the current list read it from a ref.
  const latest = useRef(days);
  latest.current = days;

  const fill = (book, first, last, perDay) => {
    const result = quickFill(latest.current, book, first, last, perDay);
    if (result.error) return result;
    latest.current = result.days;
    setDays(result.days);
    return { added: result.days.length - days.length };
  };
  const add = useCallback((index, book, first, last) => {
    const result = addRange(latest.current, index, book, first, last);
    if (result.error) return result.error;
    latest.current = result.days;
    setDays(result.days);
    return null;
  }, []);
  const toggle = useCallback((i) => setOpen((o) => (o === i ? null : i)), []);
  const move = useCallback((i, by) => {
    setDays((d) => moveDay(d, i, by));
    setOpen((o) => (o === i ? i + by : o === i + by ? i : o));
  }, []);
  const remove = useCallback((i) => {
    const result = removeWithUndo(latest.current, i);
    latest.current = result.days;
    setDays(result.days);
    setRemoved(result.undo);
    setOpen((o) => (o === null || o === i ? null : o > i ? o - 1 : o));
  }, []);
  const removeOne = useCallback((i, id) => setDays((d) => removeChapter(d, i, id)), []);
  const undo = () => {
    setDays(undoRemoval(days, removed));
    setOpen((o) => (o !== null && o >= removed.index ? o + 1 : o));
    setRemoved(null);
  };
  const append = () => {
    setOpen(days.length);
    setDays(addDay(days));
  };

  const startError = startProblem(startDate, today);
  const final = useMemo(() => planDays(days), [days]);
  const total = chapterCount(days);
  const problem = startError || (!total ? "Add at least one chapter." : !name.trim() ? "Name the plan to start it." : null);

  const create = () => {
    const plan = createPlan({ name: name.trim(), type: "custom", missedDays, startDate, days: final });
    // The draft stays until the server has the plan.
    onCreate(plan).then((saved) => saved && clearCreatedDraft(browserStorage(), userId, draft));
  };

  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 18, color: C.accent, marginBottom: 18 }}>Day by day</div>
      {/* At the top of the screen, clear of the save notices at the bottom. */}
      {canUndo(days, removed) && (
        <div role="status" style={{
          position: "fixed", top: 12, left: 16, right: 16, maxWidth: 440, margin: "0 auto", zIndex: 95,
          display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12,
          background: C.cardBg, border: "1px solid rgba(111,207,138,0.5)", borderRadius: 10,
          padding: "10px 16px", boxShadow: "0 4px 24px rgba(0,0,0,0.5)",
        }}>
          <span style={{ fontSize: 14, color: C.text }}>Day {removed.index + 1} removed</span>
          <Button kind="primary" onClick={undo}>Undo</Button>
        </div>
      )}
      <NameField value={name} onChange={setName} />
      <StartField value={startDate} today={today} onChange={setStartDate} />
      <MissedDaysField value={missedDays} onChange={setMissedDays} options={OPTIONS} />

      <QuickFill onFill={fill} />

      <div style={{ ...labelStyle, marginBottom: 6 }}>Days</div>
      <div data-testid="summary" style={{ fontSize: 12, color: C.textMid }}>
        {days.length} {days.length === 1 ? "day" : "days"} · {total} {total === 1 ? "chapter" : "chapters"}
        {!startError && final.length > 0 && " · finishing " + formatLongDate(addDays(startDate, final.length - 1))}
      </div>
      {days.length > final.length && (
        <div style={{ fontSize: 12, color: C.textDim }}>Rest days at the end are left out of the plan.</div>
      )}
      <ul style={{ listStyle: "none", margin: "8px 0", padding: 0 }}>
        {days.map((chapters, i) => (
          <DayRow key={i} index={i} chapters={chapters} date={startError ? null : addDays(startDate, i)}
            open={open === i} isLast={i === days.length - 1}
            onToggle={toggle} onMove={move} onRemove={remove} onAdd={add} onRemoveChapter={removeOne} />
        ))}
      </ul>
      <Button onClick={append} disabled={days.length >= MAX_DAYS} style={{ width: "100%", marginBottom: 18 }}>+ Add day</Button>

      {!kept && <div style={{ ...errorStyle, marginBottom: 12 }}>This draft can&apos;t be kept on this device. A reload will lose it.</div>}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap" }}>
        {problem && <span style={{ fontSize: 12, color: C.textDim, width: "100%", textAlign: "right" }}>{problem}</span>}
        <Button onClick={onBack} style={{ marginRight: "auto" }}>← Back</Button>
        <Button onClick={onCancel}>Cancel</Button>
        <Button kind="primary" disabled={Boolean(problem)} onClick={create}>Start plan</Button>
      </div>
    </div>
  );
}

export default function CustomEditor(props) {
  const { userId, onBack } = props;
  const [saved] = useState(() => loadDraft(browserStorage(), userId));
  const [initial, setInitial] = useState(() => (saved ? null : emptyDraft()));

  if (initial) return <Editor {...props} initial={initial} />;

  const count = chapterCount(saved.days);
  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 18, color: C.accent, marginBottom: 12 }}>Unfinished plan</div>
      <div style={{ fontSize: 14, color: C.text, marginBottom: 16, overflowWrap: "anywhere" }}>
        {saved.name || "Unnamed plan"}, {saved.days.length} {saved.days.length === 1 ? "day" : "days"} and {count} {count === 1 ? "chapter" : "chapters"} so far.
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Button onClick={onBack} style={{ marginRight: "auto" }}>← Back</Button>
        <Button kind="danger" onClick={() => { clearDraft(browserStorage(), userId); setInitial(emptyDraft()); }}>Discard</Button>
        <Button kind="primary" onClick={() => setInitial(saved)}>Continue</Button>
      </div>
    </div>
  );
}
