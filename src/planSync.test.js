import { markChapter, checkPlanChapter, changePlan, usablePlans, resetReading } from "./planSync";
import { createPlan, pausePlan, resumePlan, reopenPlan } from "./planEngine";

const TODAY = "2027-01-05";
const NOW = "2027-01-05T12:00:00.000Z";

const jonah = (extra) => ({
  ...createPlan({ name: "Jonah", type: "pace", missedDays: "shift", scope: ["Jonah"], startDate: "2027-01-01", finishDate: "2027-01-04" }),
  ...extra,
});

const state = (plan, data = {}) => ({ data, plans: { p1: plan } });
const mark = (s, delta, chapter = 1, book = "Jonah") => markChapter(s, book, chapter, delta, TODAY, NOW);
const tick = (s, checked, id = "Jonah:1") => checkPlanChapter(s, "p1", id, checked, TODAY, NOW);

const countAndTime = { "reading/Jonah/1": 1, "chapterTimestamps/Jonah/1": NOW };

describe("active plan", () => {
  test("marking in the main list checks the chapter off, in one set of paths", () => {
    const result = mark(state(jonah()), 1);
    expect(result.updates).toEqual({ ...countAndTime, "plans/p1/done/Jonah:1": TODAY, "plans/p1/reads/Jonah:1": 1 });
    expect(result.plans.p1.done).toEqual({ "Jonah:1": TODAY });
    expect(result.data.Jonah[1]).toBe(1);
  });

  test("checking in the plan adds a read and a timestamp", () => {
    const result = tick(state(jonah(), { Jonah: { 1: 2 } }), true);
    expect(result.updates).toEqual({
      "reading/Jonah/1": 3, "chapterTimestamps/Jonah/1": NOW, "plans/p1/done/Jonah:1": TODAY, "plans/p1/reads/Jonah:1": 3,
    });
  });

  test("the last chapter finishes the plan in the same write", () => {
    const plan = jonah({ done: { "Jonah:2": TODAY, "Jonah:3": TODAY, "Jonah:4": TODAY } });
    const expected = {
      ...countAndTime, "plans/p1/done/Jonah:1": TODAY, "plans/p1/reads/Jonah:1": 1, "plans/p1/status": "finished",
    };
    expect(mark(state(plan), 1).updates).toEqual(expected);
    expect(tick(state(plan), true).updates).toEqual(expected);
  });
});

describe("plans that tracker activity must not change", () => {
  const paused = () => pausePlan(jonah({ done: { "Jonah:2": TODAY } }), TODAY);
  const finished = () => jonah({ status: "finished", done: { "Jonah:1": TODAY, "Jonah:2": TODAY } });

  test.each([["paused", paused], ["finished", finished]])("%s", (_, make) => {
    const plan = make();
    const marked = mark(state(plan), 1);
    expect(marked.updates).toEqual(countAndTime);
    expect(marked.plans.p1).toBe(plan);

    const unmarked = mark(state(plan, { Jonah: { 2: 1 } }), -1, 2);
    expect(unmarked.updates).toEqual({ "reading/Jonah/2": 0 });
    expect(unmarked.plans.p1).toBe(plan);

    expect(tick(state(plan), true, "Jonah:3")).toBeNull();
    expect(tick(state(plan), false, "Jonah:2")).toBeNull();
  });

  test("deleted", () => {
    const result = mark({ data: {}, plans: {} }, 1);
    expect(result.updates).toEqual(countAndTime);
  });
});

describe("other sync cases", () => {
  test("a chapter not in the plan only counts in the tracker", () => {
    const result = mark(state(jonah()), 1, 1, "Ruth");
    expect(result.updates).toEqual({ "reading/Ruth/1": 1, "chapterTimestamps/Ruth/1": NOW });
    expect(tick(state(jonah()), true, "Ruth:1")).toBeNull();
  });

  test("marking a checked chapter only adds to the read count", () => {
    const plan = jonah({ done: { "Jonah:1": "2027-01-02" } });
    const result = mark(state(plan, { Jonah: { 1: 1 } }), 1);
    expect(result.updates).toEqual({ "reading/Jonah/1": 2, "chapterTimestamps/Jonah/1": NOW });
    expect(result.plans.p1.done["Jonah:1"]).toBe("2027-01-02");
    expect(tick(state(plan), true)).toBeNull();
  });

  const checked = { done: { "Jonah:1": TODAY }, reads: { "Jonah:1": 1 } };
  const uncheckedPaths = { "plans/p1/done/Jonah:1": null, "plans/p1/reads/Jonah:1": null };
  // Feeds one change into the next, as the database listeners do.
  const after = (result) => ({ data: result.data, plans: result.plans });

  test("unmarking the read that checked a chapter unchecks it", () => {
    const result = mark(state(jonah(checked), { Jonah: { 1: 1 } }), -1);
    expect(result.updates).toEqual({ "reading/Jonah/1": 0, ...uncheckedPaths });
  });

  test("an accidental double tap can be undone without unchecking", () => {
    const twice = mark(after(mark(state(jonah()), 1)), 1);
    const undone = mark(after(twice), -1);
    expect(undone.updates).toEqual({ "reading/Jonah/1": 1 });
    expect(undone.plans.p1.done["Jonah:1"]).toBe(TODAY);
    expect(mark(after(undone), -1).updates).toEqual({ "reading/Jonah/1": 0, ...uncheckedPaths });
  });

  test("a chapter read before the plan started", () => {
    const marked = mark(state(jonah(), { Jonah: { 1: 2 } }), 1);
    expect(marked.plans.p1.reads["Jonah:1"]).toBe(3);
    expect(mark(after(marked), -1).updates).toEqual({ "reading/Jonah/1": 2, ...uncheckedPaths });
  });

  test("unmarking after a reset leaves the plan checked", () => {
    const plans = { p1: jonah(checked), p2: jonah({ ...checked, status: "paused" }) };
    expect(resetReading({}, plans)).toEqual({
      reading: {}, chapterTimestamps: null, "plans/p1/reads": null, "plans/p2/reads": null,
    });
    const { reads, ...wiped } = plans.p1;
    const marked = mark(state(wiped), 1);
    expect(marked.updates).toEqual(countAndTime);
    const unmarked = mark(after(marked), -1);
    expect(unmarked.updates).toEqual({ "reading/Jonah/1": 0 });
    expect(unmarked.plans.p1.done["Jonah:1"]).toBe(TODAY);
  });

  test("unchecking in the plan takes the read and the stored count off", () => {
    const result = tick(state(jonah(checked), { Jonah: { 1: 2 } }), false);
    expect(result.updates).toEqual({ "reading/Jonah/1": 1, ...uncheckedPaths });
  });

  test("unchecking after a reset doesn't go below zero", () => {
    const result = tick(state(jonah({ done: { "Jonah:1": TODAY } })), false);
    expect(result.updates).toEqual({ "plans/p1/done/Jonah:1": null });
  });

  test("unmarking an unread chapter does nothing", () => {
    expect(mark(state(jonah()), -1)).toBeNull();
  });
});

describe("changing plans", () => {
  test("starting a plan pauses the current one in the same write", () => {
    const next = jonah({ name: "Second" });
    const result = changePlan({ p1: jonah() }, "p2", next, TODAY);
    expect(result.updates).toEqual({ "plans/p1/status": "paused", "plans/p1/pausedOn": TODAY, "plans/p2": next });
    expect(result.plans.p1.status).toBe("paused");
  });

  test("resuming writes only what changed and pauses the current one", () => {
    const plans = { p1: jonah(), p2: pausePlan(jonah(), "2027-01-02") };
    const result = changePlan(plans, "p2", resumePlan(plans.p2, TODAY), TODAY);
    expect(result.updates).toEqual({
      "plans/p1/status": "paused", "plans/p1/pausedOn": TODAY,
      "plans/p2/status": "active", "plans/p2/pausedOn": null,
      "plans/p2/startDate": "2027-01-04", "plans/p2/endDate": "2027-01-07",
    });
  });

  test("reopening pauses the current one", () => {
    const plans = { p1: jonah(), p2: jonah({ status: "finished" }) };
    const result = changePlan(plans, "p2", reopenPlan(plans.p2), TODAY);
    expect(result.updates).toEqual({
      "plans/p1/status": "paused", "plans/p1/pausedOn": TODAY, "plans/p2/status": "active",
    });
  });

  test("deleting removes only that plan", () => {
    const result = changePlan({ p1: jonah(), p2: jonah() }, "p1", null, TODAY);
    expect(result.updates).toEqual({ "plans/p1": null });
    expect(Object.keys(result.plans)).toEqual(["p2"]);
  });

  test("fragments left by a stale device are ignored", () => {
    const { done, ...whole } = jonah();
    const loaded = usablePlans({ ok: whole, stub: { done: { "Jonah:1": TODAY } } });
    expect(Object.keys(loaded)).toEqual(["ok"]);
    expect(loaded.ok.done).toEqual({});
    expect(usablePlans(null)).toEqual({});
  });
});
