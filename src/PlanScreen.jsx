import { useMemo, useState } from "react";
import { C } from "./theme";
import { getPlanState } from "./planEngine";
import CreatePlan from "./CreatePlan";
import {
  Button, ProgressBar, Modal, NewFinishDate, MISSED_DAYS, STATUS_LABELS, cardStyle, labelStyle, inputStyle,
  chapterRanges, formatDate, formatLongDate,
} from "./planUi";

function StatusBadge({ status }) {
  return (
    <span style={{
      flex: "none", fontSize: 11, padding: "2px 8px", borderRadius: 10,
      background: status === "active" ? "rgba(111,207,138,0.2)" : "rgba(110,180,130,0.1)",
      color: status === "active" ? C.accent : C.textMid,
    }}>{STATUS_LABELS[status]}</span>
  );
}

function PlanRow({ plan, today, onOpen }) {
  const { progress } = useMemo(() => getPlanState(plan, today), [plan, today]);
  return (
    <button type="button" onClick={onOpen} style={{
      ...cardStyle, display: "block", width: "100%", textAlign: "left", cursor: "pointer",
      marginBottom: 10, color: C.text, fontFamily: "inherit",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
        <span style={{ fontSize: 15, minWidth: 0, overflowWrap: "anywhere" }}>{plan.name}</span>
        <StatusBadge status={plan.status} />
      </div>
      <ProgressBar progress={progress} />
    </button>
  );
}

function Schedule({ days, today }) {
  const [showEarlier, setShowEarlier] = useState(false);
  const earlier = days.filter((d) => d.date < today);
  // With nothing from today on, such as a finished plan, show what there is.
  const collapse = earlier.length > 0 && earlier.length < days.length;
  const shown = collapse && !showEarlier ? days.slice(earlier.length) : days;
  return (
    <div style={cardStyle}>
      <div style={{ ...labelStyle, marginBottom: 10 }}>Schedule</div>
      {collapse && (
        <Button onClick={() => setShowEarlier(!showEarlier)} style={{ marginBottom: 8 }}>
          {showEarlier ? "Hide" : "Show"} {earlier.length} earlier {earlier.length === 1 ? "day" : "days"}
        </Button>
      )}
      {days.length === 0 && <div style={{ fontSize: 13, color: C.textDim }}>Nothing scheduled.</div>}
      {shown.map((day) => (
        <div key={day.date} style={{
          display: "flex", gap: 10, padding: "6px 0", borderBottom: "1px solid " + C.borderDim, fontSize: 13,
        }}>
          <span style={{ flex: "none", width: 92, color: day.date === today ? C.accent : C.textDim }}>
            {day.date === today ? "Today" : formatDate(day.date)}
          </span>
          <span style={{ minWidth: 0 }}>
            {day.chapters.length === 0 && <span style={{ color: C.textDim }}>Rest day</span>}
            {chapterRanges(day.chapters).map((r, i) => (
              <span key={r.label} style={{ color: r.done ? C.accentDim : C.text }}>
                {i > 0 && ", "}{r.done && "✓ "}{r.label}
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

function PlanDetail({ id, plan, today, actions }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const state = useMemo(() => getPlanState(plan, today), [plan, today]);
  const allChecked = state.progress.done === state.progress.total;
  const option = MISSED_DAYS.find((m) => m.value === plan.missedDays);

  return (
    <>
      <div style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
          <span style={{ fontSize: 18, color: C.accent, minWidth: 0, overflowWrap: "anywhere" }}>{plan.name}</span>
          <StatusBadge status={plan.status} />
        </div>
        <ProgressBar progress={state.progress} />
        <div style={{ fontSize: 12, color: C.textMid, marginTop: 4 }}>
          {plan.status === "finished" ? "Finished " : "Projected finish "}
          {state.projectedFinish ? formatLongDate(state.projectedFinish) : "needs a new date"}
        </div>

        {state.needsNewFinishDate && plan.status === "active" && (
          <div style={{ marginTop: 14 }}>
            <NewFinishDate plan={plan} today={today} action="Save date" onSubmit={(d) => actions.setFinishDate(id, d)} />
          </div>
        )}

        {plan.status !== "finished" && (
          <div style={{ marginTop: 16 }}>
            <label style={{ ...labelStyle, display: "block", marginBottom: 8 }} htmlFor="missed-days">If you miss days</label>
            <select id="missed-days" value={plan.missedDays} onChange={(e) => actions.setMissedDays(id, e.target.value)} style={inputStyle}>
              {MISSED_DAYS.filter((m) => plan.type !== "custom" || m.value !== "recalculate").map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
            <div style={{ fontSize: 12, color: C.textDim, marginTop: 6 }}>{option?.help}</div>
          </div>
        )}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16 }}>
          {plan.status === "active" && allChecked && <Button kind="primary" onClick={() => actions.finish(id)}>Finish</Button>}
          {plan.status === "active" && <Button onClick={() => actions.pause(id)}>Pause</Button>}
          {plan.status === "paused" && <Button kind="primary" onClick={() => actions.resume(id)}>Resume</Button>}
          {plan.status === "finished" && <Button kind="primary" onClick={() => actions.reopen(id)}>Reopen</Button>}
          <Button kind="danger" onClick={() => setConfirmDelete(true)} style={{ marginLeft: "auto" }}>Delete</Button>
        </div>
      </div>

      <Schedule days={state.schedule} today={today} />

      {confirmDelete && (
        <Modal title="Delete this plan?" onClose={() => setConfirmDelete(false)}>
          <div style={{ fontSize: 13, color: C.textMid, marginBottom: 18 }}>
            “{plan.name}” will be removed. Your reading history stays. This can&apos;t be undone.
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
            <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button kind="danger" onClick={() => actions.remove(id)}>Delete plan</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

// The create flow, the list of plans, or one plan. `screen` says which.
export default function PlanScreen({ screen, plans, today, actions }) {
  if (screen.name === "create") {
    return <CreatePlan today={today} onCreate={actions.create} onCancel={() => actions.show(null)} />;
  }

  const plan = screen.name === "plan" ? plans[screen.id] : null;
  const order = { active: 0, paused: 1, finished: 2 };

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 16 }}>
        <Button onClick={() => actions.show(plan ? { name: "list" } : null)}>
          ← {plan ? "All plans" : "Tracker"}
        </Button>
        <Button kind="primary" onClick={() => actions.show({ name: "create" })}>New plan</Button>
      </div>
      {plan ? (
        <PlanDetail key={screen.id} id={screen.id} plan={plan} today={today} actions={actions} />
      ) : Object.keys(plans).length === 0 ? (
        <div style={{ ...cardStyle, fontSize: 13, color: C.textMid }}>No plans yet.</div>
      ) : (
        Object.entries(plans)
          .sort(([, a], [, b]) => order[a.status] - order[b.status])
          .map(([id, p]) => <PlanRow key={id} plan={p} today={today} onOpen={() => actions.show({ name: "plan", id })} />)
      )}
    </>
  );
}
