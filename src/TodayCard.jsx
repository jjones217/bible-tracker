import { useMemo } from "react";
import { C } from "./theme";
import { getPlanState } from "./planEngine";
import { activePlanId } from "./planSync";
import {
  Button, ProgressBar, NewFinishDate, cardStyle, labelStyle, chapterLabel, formatDate, formatLongDate,
  isSideBySide, testamentGroups,
} from "./planUi";

const note = { fontSize: 13, color: C.textMid, margin: "10px 0" };
const row = { display: "flex", gap: 8, flexWrap: "wrap" };

function NoActivePlan({ plans, today, actions }) {
  const paused = Object.entries(plans).filter(([, p]) => p.status === "paused");
  const finishedToday = Object.values(plans).find(
    (p) => p.status === "finished" && Object.values(p.done).includes(today)
  );
  return (
    <div style={cardStyle}>
      <div style={labelStyle}>Reading plan</div>
      <div style={note}>
        {finishedToday ? "You finished " + finishedToday.name + "." : "No active plan."}
      </div>
      {paused.map(([id, p]) => (
        <div key={id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 8 }}>
          <span style={{ fontSize: 14, color: C.text, minWidth: 0, overflowWrap: "anywhere" }}>{p.name}</span>
          <Button onClick={() => actions.resume(id)}>Resume</Button>
        </div>
      ))}
      <div style={row}>
        <Button kind="primary" onClick={() => actions.show({ name: "create" })}>Create a plan</Button>
        {Object.keys(plans).length > 0 && <Button onClick={() => actions.show({ name: "list" })}>View plans</Button>}
      </div>
    </div>
  );
}

function ActivePlan({ id, plan, today, actions }) {
  const state = useMemo(() => getPlanState(plan, today), [plan, today]);
  const allChecked = state.progress.done === state.progress.total;

  const checkRow = ({ chapter, done }) => (
    <label key={chapter} style={{
      display: "flex", alignItems: "center", gap: 12, minHeight: 40, cursor: "pointer",
      borderBottom: "1px solid " + C.borderDim,
    }}>
      <input type="checkbox" checked={done} onChange={() => actions.check(id, chapter, !done)}
        style={{ width: 20, height: 20, flex: "none", accentColor: C.accentDim }} />
      <span style={{ fontSize: 15, color: done ? C.accent : C.text }}>{chapterLabel(chapter)}</span>
    </label>
  );

  let body;
  if (allChecked) {
    body = (
      <div>
        <div style={note}>Every chapter is checked.</div>
        <Button kind="primary" onClick={() => actions.finish(id)}>Finish</Button>
      </div>
    );
  } else if (state.needsNewFinishDate) {
    body = (
      <div style={{ margin: "12px 0" }}>
        <NewFinishDate plan={plan} today={today} action="Save date" onSubmit={(d) => actions.setFinishDate(id, d)} />
      </div>
    );
  } else if (state.today.length === 0) {
    body = (
      <div style={note}>
        {today < plan.startDate
          ? "Nothing due yet. This plan starts " + formatDate(plan.startDate) + "."
          : "Rest day. Nothing is due today."}
      </div>
    );
  } else {
    body = (
      <div style={{ maxHeight: 320, overflowY: "auto", margin: "10px 0 14px" }}>
        {isSideBySide(plan)
          ? testamentGroups(state.today).map((g) => (
            <div key={g.key} role="group" aria-label={g.label}>
              <div style={{ ...labelStyle, fontSize: 11, marginTop: 10 }}>{g.label}</div>
              {g.chapters.length ? g.chapters.map(checkRow) : <div style={{ ...note, color: C.textDim }}>Nothing today.</div>}
            </div>
          ))
          : state.today.map(checkRow)}
      </div>
    );
  }

  return (
    <div style={cardStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <div style={{ minWidth: 0 }}>
          <div style={labelStyle}>Today · {formatDate(today)}</div>
          <div style={{ fontSize: 17, color: C.accent, marginTop: 4, overflowWrap: "anywhere" }}>{plan.name}</div>
        </div>
        <Button onClick={() => actions.show({ name: "plan", id })} style={{ flex: "none" }}>View plan</Button>
      </div>
      {body}
      <ProgressBar progress={state.progress} />
      {state.projectedFinish && (
        <div style={{ fontSize: 12, color: C.textMid, marginTop: 4 }}>
          Projected finish {formatLongDate(state.projectedFinish)}
        </div>
      )}
    </div>
  );
}

export default function TodayCard({ plans, today, actions }) {
  const id = activePlanId(plans);
  return id
    ? <ActivePlan key={id} id={id} plan={plans[id]} today={today} actions={actions} />
    : <NoActivePlan plans={plans} today={today} actions={actions} />;
}
