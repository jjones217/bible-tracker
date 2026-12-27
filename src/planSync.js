// Keeps the tracker and reading plans in step. Pure: each function returns the new
// state plus the paths to write under users/{uid}, for a single update() call.
import { checkChapter, uncheckChapter, pausePlan } from "./planEngine";

export const chapterId = (book, chapter) => book + ":" + chapter;

export function splitChapterId(id) {
  const at = id.lastIndexOf(":");
  return [id.slice(0, at), Number(id.slice(at + 1))];
}

export function activePlanId(plans) {
  return Object.keys(plans).sort().find((id) => plans[id].status === "active") || null;
}

// A device with stale data can write into a plan that was deleted elsewhere,
// leaving a fragment behind. Only whole plans are used.
export function usablePlans(stored) {
  return Object.fromEntries(
    Object.entries(stored || {})
      .filter(([, p]) => p && p.status && p.missedDays && p.startDate && p.endDate && (p.tracks || p.days))
      .map(([id, p]) => [id, { ...p, done: p.done || {} }])
  );
}

export function planContains(plan, id) {
  return Object.values(plan.tracks || plan.days || {}).some((group) => Object.values(group || []).includes(id));
}

// The database paths that turn one version of a plan into another.
// The chapter lists never change after a plan is created.
function planUpdates(planId, before, after) {
  const root = "plans/" + planId;
  if (!after) return { [root]: null };
  if (!before) return { [root]: after };
  const updates = {};
  const fields = new Set([...Object.keys(before), ...Object.keys(after)]);
  ["done", "tracks", "days"].forEach((f) => fields.delete(f));
  fields.forEach((f) => {
    if (before[f] !== after[f]) updates[root + "/" + f] = after[f] ?? null;
  });
  const chapters = new Set([...Object.keys(before.done || {}), ...Object.keys(after.done || {})]);
  chapters.forEach((c) => {
    if (before.done?.[c] !== after.done?.[c]) updates[root + "/done/" + c] = after.done?.[c] ?? null;
  });
  return updates;
}

// Adds, changes or (with `next` null) deletes a plan. A plan that becomes active
// pauses whichever one was active before.
export function changePlan(plans, planId, next, today) {
  const before = plans[planId];
  const result = { ...plans };
  let updates = {};

  if (next?.status === "active" && before?.status !== "active") {
    Object.keys(plans)
      .filter((id) => id !== planId && plans[id].status === "active")
      .forEach((id) => {
        result[id] = pausePlan(plans[id], today);
        Object.assign(updates, planUpdates(id, plans[id], result[id]));
      });
  }

  if (next) result[planId] = next;
  else delete result[planId];
  updates = { ...updates, ...planUpdates(planId, before, next) };
  return { plans: result, updates };
}

// Adds or removes one read of a chapter. `now` is the ISO time of the tap.
function changeCount(data, book, chapter, delta, now) {
  const current = data[book]?.[chapter] || 0;
  const count = Math.max(0, current + delta);
  if (count === current) return { data, updates: {} };

  const updates = { ["reading/" + book + "/" + chapter]: count };
  let timestamp;
  if (delta > 0) {
    timestamp = now;
    updates["chapterTimestamps/" + book + "/" + chapter] = now;
  }
  return { data: { ...data, [book]: { ...data[book], [chapter]: count } }, updates, timestamp };
}

function withPlanChapter({ data, plans }, planId, id, checked, today, count) {
  const before = plans[planId];
  const after = before && (checked ? checkChapter(before, id, today) : uncheckChapter(before, id));
  const changed = after ? planUpdates(planId, before, after) : {};
  return {
    data: count.data,
    plans: Object.keys(changed).length ? { ...plans, [planId]: after } : plans,
    timestamp: count.timestamp,
    updates: { ...count.updates, ...changed },
  };
}

// A tap in the main chapter list. The active plan follows it.
export function markChapter(state, book, chapter, delta, today, now) {
  const count = changeCount(state.data, book, chapter, delta, now);
  if (!Object.keys(count.updates).length) return null;
  return withPlanChapter(state, activePlanId(state.plans), chapterId(book, chapter), delta > 0, today, count);
}

// A checkbox in the plan. Only the active plan can be changed this way.
export function checkPlanChapter(state, planId, id, checked, today, now) {
  const plan = state.plans[planId];
  if (!plan || plan.status !== "active" || !planContains(plan, id)) return null;
  if (Boolean(plan.done?.[id]) === checked) return null;
  const [book, chapter] = splitChapterId(id);
  const count = changeCount(state.data, book, chapter, checked ? 1 : -1, now);
  return withPlanChapter(state, planId, id, checked, today, count);
}
