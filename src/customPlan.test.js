import { createPlan, getPlanState, pausePlan, resumePlan } from "./planEngine";
import { markChapter, checkPlanChapter, usablePlans } from "./planSync";

const jan = (d) => "2027-01-0" + d;
const NOW = jan(1) + "T12:00:00.000Z";
// Rest, rest, Ruth 1 and Jude, rest, Ruth 2
const DAYS = [[], [], ["Ruth:1", "Jude:1"], [], ["Ruth:2"]];
const create = (missedDays) => createPlan({ name: "Mine", type: "custom", missedDays, startDate: jan(1), days: DAYS });

// What the database hands back: empty arrays are gone, and an array with too many
// gaps comes back as an object. `asObject` forces that second shape.
function stored(value, asObject) {
  if (value === null || typeof value !== "object") return value;
  const entries = Object.entries(value)
    .map(([k, v]) => [k, stored(v, asObject)])
    .filter(([, v]) => v !== undefined);
  if (!entries.length) return undefined;
  if (!Array.isArray(value) || asObject) return Object.fromEntries(entries);
  // Gaps in an array are read back as null, as seen from the emulator.
  const array = Array(Number(entries[entries.length - 1][0]) + 1).fill(null);
  entries.forEach(([k, v]) => (array[k] = v));
  return array;
}
const roundTrip = (plan, asObject) => usablePlans({ p1: stored(plan, asObject) }).p1;

const due = (plan, date) => getPlanState(plan, date).today.map((c) => c.chapter);
const finish = (plan, date) => getPlanState(plan, date).projectedFinish;

test("recalculate is refused", () => {
  expect(() => create("recalculate")).toThrow();
});

describe.each([["as arrays", false], ["as objects", true]])("stored %s", (_, asObject) => {
  test.each(["shift", "overdue"])("%s keeps rest days at the start and in the middle", (missedDays) => {
    const plan = roundTrip(create(missedDays), asObject);
    expect(getPlanState(plan, jan(1)).schedule.map((d) => [d.date, d.chapters.length])).toEqual([
      [jan(1), 0], [jan(2), 0], [jan(3), 2], [jan(4), 0], [jan(5), 1],
    ]);
    expect(due(plan, jan(1))).toEqual([]);
    expect(due(plan, jan(3))).toEqual(["Ruth:1", "Jude:1"]);
  });

  test("shift moves later days back after a miss", () => {
    const plan = roundTrip(create("shift"), asObject);
    expect(due(plan, jan(6))).toEqual(["Ruth:1", "Jude:1"]);
    expect(finish(plan, jan(6))).toBe(jan(8));
  });

  test("overdue piles up missed chapters", () => {
    const plan = roundTrip(create("overdue"), asObject);
    expect(due(plan, jan(6))).toEqual(["Ruth:1", "Jude:1", "Ruth:2"]);
    expect(finish(plan, jan(6))).toBe(jan(6));
  });

  test.each(["shift", "overdue"])("%s pauses and resumes", (missedDays) => {
    const paused = roundTrip(pausePlan(roundTrip(create(missedDays), asObject), jan(2)), asObject);
    expect(due(paused, jan(4))).toEqual([]);
    const resumed = roundTrip(resumePlan(paused, jan(4)), asObject);
    expect([resumed.startDate, resumed.endDate]).toEqual([jan(3), jan(7)]);
    expect(due(resumed, jan(4))).toEqual([]);
    expect(due(resumed, jan(5))).toEqual(["Ruth:1", "Jude:1"]);
  });

  test("syncs with the tracker both ways", () => {
    let state = { data: {}, plans: { p1: roundTrip(create("shift"), asObject) } };
    const apply = (result) => {
      state = { data: result.data, plans: result.plans };
      return result.updates;
    };
    expect(apply(markChapter(state, "Jude", 1, 1, jan(3), NOW))).toMatchObject({ "plans/p1/done/Jude:1": jan(3) });
    expect(apply(checkPlanChapter(state, "p1", "Ruth:1", true, jan(3), NOW))).toMatchObject({
      "reading/Ruth/1": 1, "plans/p1/done/Ruth:1": jan(3),
    });
    expect(apply(markChapter(state, "Jude", 1, -1, jan(3), NOW))).toMatchObject({ "plans/p1/done/Jude:1": null });
    expect(apply(checkPlanChapter(state, "p1", "Ruth:1", false, jan(3), NOW))).toMatchObject({
      "reading/Ruth/1": 0, "plans/p1/done/Ruth:1": null,
    });
    ["Ruth:1", "Jude:1", "Ruth:2"].forEach((id) => apply(checkPlanChapter(state, "p1", id, true, jan(3), NOW)));
    expect(state.plans.p1.status).toBe("finished");
  });
});
