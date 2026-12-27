import { PRESETS, presetPlan, presetSummary } from "./presets";
import { addDays, getPlanState, checkChapter } from "./planEngine";
import { markChapter, checkPlanChapter } from "./planSync";

const byId = (id) => PRESETS.find((p) => p.id === id);
const START = "2027-01-01";

// Reads exactly each day's list and returns the dates that had reading, per testament.
function readThrough(plan) {
  const days = [];
  for (let date = plan.startDate; date <= plan.endDate; date = addDays(date, 1)) {
    const due = getPlanState(plan, date).today.map((c) => c.chapter);
    days.push(due);
    plan = due.reduce((p, c) => checkChapter(p, c, date), plan);
  }
  return { plan, days };
}

const EXPECTED = [
  ["bible-year", [1189], 365, "2027-12-31"],
  ["nt-90", [260], 90, "2027-03-31"],
  ["ot-nt-year", [929, 260], 365, "2027-12-31"],
];

test("every preset is covered here", () => {
  expect(PRESETS.map((p) => p.id)).toEqual(EXPECTED.map(([id]) => id));
});

describe.each(EXPECTED)("%s", (id, counts, length, end) => {
  const preset = byId(id);

  test("has the right chapters and finish date", () => {
    const plan = presetPlan(preset, { startDate: START });
    expect(plan).toMatchObject({ type: "preset", name: preset.name, missedDays: "recalculate", endDate: end });
    expect(plan.tracks.map((t) => t.length)).toEqual(counts);
    expect(new Set(plan.tracks.flat()).size).toBe(plan.tracks.flat().length);
    const total = counts.reduce((a, b) => a + b);
    expect(presetSummary(preset)).toEqual({ days: length, chapters: total, perDay: total / length });
  });

  test.each(["recalculate", "shift", "overdue"])("read on time with %s ends on the last day", (missedDays) => {
    const { plan, days } = readThrough(presetPlan(preset, { startDate: START, missedDays }));
    expect(days).toHaveLength(length);
    expect(days[length - 1].length).toBeGreaterThan(0);
    expect(plan.status).toBe("finished");
    expect(Object.values(plan.done).sort().pop()).toBe(end);
  });
});

test("side by side has both testaments in the last week", () => {
  const { days } = readThrough(presetPlan(byId("ot-nt-year"), { startDate: START }));
  const lastWeek = days.slice(-7).flat();
  expect(lastWeek).toContain("Malachi:4");
  expect(lastWeek).toContain("Revelation:22");
});

test.each([
  ["bible-year", "2028-12-30"],
  ["nt-90", "2028-03-30"],
])("%s started before a leap day counts it", (id, end) => {
  const { plan, days } = readThrough(presetPlan(byId(id), { startDate: "2028-01-01" }));
  expect(plan.endDate).toBe(end);
  expect(days).toHaveLength(byId(id).days);
  expect(plan.status).toBe("finished");
  expect(Object.values(plan.done)).toContain("2028-02-29");
});

test("editing a preset leaves saved plans alone", () => {
  const preset = { ...byId("nt-90"), tracks: ["NT"] };
  const saved = presetPlan(preset, { startDate: START });
  const copy = JSON.parse(JSON.stringify(saved));
  preset.days = 30;
  preset.tracks.push("OT");
  expect(saved).toEqual(copy);
  expect(getPlanState(saved, START)).toEqual(getPlanState(copy, START));
});

test("the tracker syncs with both tracks of a side by side plan", () => {
  const plan = presetPlan(byId("ot-nt-year"), { startDate: START });
  const now = START + "T12:00:00.000Z";
  let state = { data: {}, plans: { p1: plan } };
  const apply = (result) => {
    state = { data: result.data, plans: result.plans };
    return result.updates;
  };

  expect(apply(markChapter(state, "Genesis", 1, 1, START, now))).toMatchObject({
    "plans/p1/done/Genesis:1": START, "plans/p1/reads/Genesis:1": 1,
  });
  expect(apply(checkPlanChapter(state, "p1", "Matthew:1", true, START, now))).toMatchObject({
    "reading/Matthew/1": 1, "plans/p1/done/Matthew:1": START,
  });
  expect(state.plans.p1.done).toEqual({ "Genesis:1": START, "Matthew:1": START });
  expect(apply(markChapter(state, "Matthew", 1, -1, START, now))).toEqual({
    "reading/Matthew/1": 0, "plans/p1/done/Matthew:1": null, "plans/p1/reads/Matthew:1": null,
  });
  expect(state.plans.p1.done).toEqual({ "Genesis:1": START });
});
