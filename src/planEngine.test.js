import {
  addDays, daysBetween, createPlan, getPlanState, checkChapter, uncheckChapter,
  pausePlan, resumePlan, finishPlan, reopenPlan, setMissedDays, setFinishDate,
} from "./planEngine";

const OPTIONS = ["recalculate", "shift", "overdue"];
const jan = (day) => "2027-01-" + String(day).padStart(2, "0");

// Ruth then Jonah, 4 chapters each.
const R = [1, 2, 3, 4].map((n) => "Ruth:" + n);
const J = [1, 2, 3, 4].map((n) => "Jonah:" + n);
const JOEL = ["Joel:1", "Joel:2", "Joel:3"];

// Two chapters a day from Jan 1 to Jan 4.
const pace = (missedDays, extra) =>
  createPlan({ type: "pace", missedDays, scope: ["Ruth", "Jonah"], startDate: jan(1), finishDate: jan(4), ...extra });
const joel = (missedDays) =>
  createPlan({ type: "pace", missedDays, scope: ["Joel"], startDate: jan(1), finishDate: jan(10) });

const read = (plan, chapters, date) => chapters.reduce((p, c) => checkChapter(p, c, date), plan);

// Today's list, with "*" on checked chapters.
const mark = (list) => list.map((c) => c.chapter + (c.done ? "*" : ""));
const todayOf = (plan, date) => mark(getPlanState(plan, date).today);
const scheduleOf = (plan, date) =>
  getPlanState(plan, date).schedule.map((d) => [d.date, mark(d.chapters)]);
const finishOf = (plan, date) => getPlanState(plan, date).projectedFinish;

function deepFreeze(value) {
  Object.values(value).forEach((v) => v && typeof v === "object" && deepFreeze(v));
  return Object.freeze(value);
}

describe("creating a plan", () => {
  test("splits chapters evenly up to the finish date", () => {
    expect(scheduleOf(pace("overdue"), jan(1))).toEqual([
      [jan(1), [R[0], R[1]]],
      [jan(2), [R[2], R[3]]],
      [jan(3), [J[0], J[1]]],
      [jan(4), [J[2], J[3]]],
    ]);
  });

  test("works out the finish date from chapters per day", () => {
    const plan = pace("overdue", { finishDate: undefined, chaptersPerDay: 3 });
    expect(plan.endDate).toBe(jan(3));
    expect(getPlanState(plan, jan(1)).schedule.map((d) => d.chapters.length)).toEqual([2, 3, 3]);
  });

  test("covers whole Bible, testament and chosen book scopes", () => {
    const total = (scope) => getPlanState(pace("shift", { scope }), jan(1)).progress.total;
    expect([total("all"), total("OT"), total("NT")]).toEqual([1189, 929, 260]);
    expect(pace("shift", { scope: ["Jonah", "Ruth"] }).tracks).toEqual([[...R, ...J]]);
  });

  test("rejects bad input", () => {
    expect(() => pace("shift", { chaptersPerDay: 2 })).toThrow();
    expect(() => pace("shift", { finishDate: undefined })).toThrow();
    expect(() => pace("shift", { finishDate: "2026-12-31" })).toThrow();
    expect(() => pace("shift", { finishDate: undefined, chaptersPerDay: 0 })).toThrow();
    expect(() => pace("shift", { scope: ["Hezekiah"] })).toThrow();
    expect(() => pace("shift", { tracks: [["Ruth"], ["Ruth"]] })).toThrow(/twice/);
    expect(() => pace("sometimes")).toThrow();
    const custom = (days, missedDays = "shift") =>
      createPlan({ type: "custom", missedDays, startDate: jan(1), days });
    expect(() => custom([["Joel:1"], ["Joel:1"]])).toThrow(/twice/);
    expect(() => custom([["Joel:4"]])).toThrow(/Unknown/);
    expect(() => custom([[], []])).toThrow();
    expect(() => custom([["Joel:1"]], "recalculate")).toThrow(/recalculate/);
    expect(() => setMissedDays(custom([["Joel:1"]]), "recalculate")).toThrow(/recalculate/);
  });
});

describe("a finished day does not refill", () => {
  test.each(OPTIONS)("%s", (option) => {
    const plan = read(pace(option), [R[0], R[1]], jan(1));
    expect(todayOf(plan, jan(1))).toEqual([R[0] + "*", R[1] + "*"]);
    expect(getPlanState(plan, jan(1)).progress).toEqual({ done: 2, total: 8, percent: 25 });
    expect(todayOf(plan, jan(2))).toEqual([R[2], R[3]]);
    expect(finishOf(plan, jan(2))).toBe(jan(4));
  });
});

describe("recalculate", () => {
  test("spreads what's left over the days left", () => {
    const plan = pace("recalculate");
    expect(scheduleOf(plan, jan(3))).toEqual([[jan(3), R], [jan(4), J]]);
    expect(finishOf(plan, jan(3))).toBe(jan(4));
  });

  test("simulates later days with the same rule", () => {
    expect(scheduleOf(pace("recalculate", { finishDate: jan(3) }), jan(1))).toEqual([
      [jan(1), [R[0], R[1]]],
      [jan(2), [R[2], R[3], J[0]]],
      [jan(3), [J[1], J[2], J[3]]],
    ]);
  });

  test("keeps today's list fixed while it is being read", () => {
    const plan = read(pace("recalculate"), [R[0]], jan(3));
    expect(todayOf(plan, jan(3))).toEqual([R[0] + "*", R[1], R[2], R[3]]);
  });

  test("lists earlier reading under the day it was done", () => {
    const plan = read(pace("recalculate"), [R[0], R[1]], jan(1));
    expect(scheduleOf(plan, jan(2))[0]).toEqual([jan(1), [R[0] + "*", R[1] + "*"]]);
  });

  test("asks for a new date once the finish date has passed", () => {
    const plan = pace("recalculate");
    expect(getPlanState(plan, jan(4)).needsNewFinishDate).toBe(false);
    const late = getPlanState(plan, jan(5));
    expect(late.needsNewFinishDate).toBe(true);
    expect(late.today).toEqual([]);
    expect(late.projectedFinish).toBeNull();

    const extended = setFinishDate(plan, jan(6), jan(5));
    expect(getPlanState(extended, jan(5)).needsNewFinishDate).toBe(false);
    expect(todayOf(extended, jan(5))).toEqual(R);
    expect(plan.endDate).toBe(jan(4));
    expect(() => setFinishDate(plan, jan(4), jan(5))).toThrow();
  });

  test("other options never ask for a new date", () => {
    expect(getPlanState(pace("shift"), jan(20)).needsNewFinishDate).toBe(false);
    expect(getPlanState(pace("overdue"), jan(20)).needsNewFinishDate).toBe(false);
    expect(setFinishDate(pace("shift"), jan(30), jan(5)).endDate).toBe(jan(4));
  });
});

describe("recalculate over a whole year", () => {
  const START = "2027-01-01";
  const END = "2027-12-31";
  const DAYS = 365;
  const yearPlan = (tracks) =>
    createPlan({ type: "preset", missedDays: "recalculate", tracks, startDate: START, finishDate: END });
  const PLANS = [
    ["Bible in a year", ["all"]],
    ["OT and NT side by side", ["OT", "NT"]],
    ["NT over a year", ["NT"]],
    ["Proverbs over a year", [["Proverbs"]]],
  ];

  // Reads exactly today's list on every day that isn't missed.
  function readThrough(tracks, missed = () => false, start = yearPlan(tracks)) {
    let plan = start;
    const counts = plan.tracks.map(() => []);
    const days = [];
    for (let d = 0; d < DAYS; d++) {
      const date = addDays(START, d);
      const list = missed(d) ? [] : getPlanState(plan, date).today.map((c) => c.chapter);
      plan.tracks.forEach((track, i) => counts[i].push(list.filter((c) => track.includes(c)).length));
      days.push(list);
      plan = read(plan, list, date);
    }
    return { plan, counts, days };
  }

  const expectFinishOnEndDate = ({ plan, counts }) => {
    expect(plan.status).toBe("finished");
    expect(finishOf(plan, END)).toBe(END);
    counts.forEach((track) => expect(track.slice(-7).some((n) => n > 0)).toBe(true));
  };

  test.each(PLANS)("%s, read on time", (_, tracks) => {
    const result = readThrough(tracks);
    expectFinishOnEndDate(result);
    result.counts.forEach((track, i) => {
      const length = result.plan.tracks[i].length;
      expect(Math.max(...track) - Math.min(...track)).toBeLessThanOrEqual(1);
      expect(Math.min(...track)).toBe(Math.floor(length / DAYS));
      expect(Math.max(...track)).toBe(Math.ceil(length / DAYS));
    });
    const preview = getPlanState(yearPlan(tracks), START).schedule.map((d) => d.chapters.map((c) => c.chapter));
    expect(preview).toEqual(result.days);
  });

  // The longest wait between readings of one track, counting from the start.
  const longestGap = (counts) => {
    const days = [-1, ...counts.flatMap((n, d) => (n ? [d] : []))];
    return Math.max(...days.slice(1).map((d, i) => d - days[i]));
  };
  const lastReadOn = ({ plan }) => Object.values(plan.done).sort().pop();
  const block = (from, to) => (d) => d >= from && d < to;

  test("NT and Proverbs are spread out when read on time", () => {
    expect(longestGap(readThrough(["NT"]).counts[0])).toBeLessThanOrEqual(2);
    expect(longestGap(readThrough(["OT", "NT"]).counts[1])).toBeLessThanOrEqual(2);
    expect(longestGap(readThrough([["Proverbs"]]).counts[0])).toBeLessThanOrEqual(12);
  });

  test("the schedule doesn't change from day to day when read on time", () => {
    const lists = (plan, date) =>
      getPlanState(plan, date).schedule.filter((d) => d.date >= date).map((d) => d.chapters.map((c) => c.chapter));
    let plan = yearPlan(["OT", "NT"]);
    const first = lists(plan, START);
    for (let d = 0; d < DAYS; d++) {
      const date = addDays(START, d);
      expect(lists(plan, date)).toEqual(first.slice(d));
      plan = read(plan, first[d], date);
    }
  });

  const expectFinishByEndDate = (result) => {
    expect(result.plan.status).toBe("finished");
    expect(lastReadOn(result) <= END).toBe(true);
  };

  test.each(PLANS)("%s, with days missed, finishes on or before the end date", (_, tracks) => {
    expectFinishByEndDate(readThrough(tracks, block(1, 2)));
    expectFinishByEndDate(readThrough(tracks, block(30, 60)));
    expectFinishByEndDate(readThrough(tracks, block(300, 340)));
  });

  test.each(PLANS)("%s, after reading ahead, finishes on or before the end date", (_, tracks) => {
    const plan = yearPlan(tracks);
    const ahead = plan.tracks.flatMap((t) => t.slice(0, 20));
    expectFinishByEndDate(readThrough(tracks, undefined, read(plan, ahead, START)));
  });

  // The last day is left out: missing it takes the plan past its finish date.
  test.each([["NT", ["NT"]], ["Proverbs", [["Proverbs"]]]])(
    "%s has the missed chapter due the next day",
    (_, tracks) => {
      let plan = yearPlan(tracks);
      for (let d = 0; d < DAYS - 1; d++) {
        const date = addDays(START, d);
        const due = getPlanState(plan, date).today.map((c) => c.chapter);
        if (due.length) expect(todayOf(plan, addDays(date, 1))[0]).toBe(due[0]);
        plan = read(plan, due, date);
      }
    }
  );

  test("a sparse track can have nothing today", () => {
    expect(getPlanState(yearPlan(["NT"]), START).today).toEqual([]);
    expect(getPlanState(yearPlan(["NT"]), "2027-01-02").today).toHaveLength(1);
  });
});

describe("recalculate after changes", () => {
  test("reading ahead starts a new split that rounds down", () => {
    const plan = read(pace("recalculate"), R, jan(1));
    expect(scheduleOf(plan, jan(2)).slice(1)).toEqual([
      [jan(2), [J[0]]], [jan(3), [J[1]]], [jan(4), [J[2], J[3]]],
    ]);
  });

  test("a changed finish date is spread to the new end", () => {
    const plan = setFinishDate(read(pace("recalculate"), [R[0], R[1]], jan(1)), jan(6), jan(2));
    expect(scheduleOf(plan, jan(2)).slice(1)).toEqual([
      [jan(2), [R[2]]], [jan(3), [R[3]]], [jan(4), [J[0]]], [jan(5), [J[1]]], [jan(6), [J[2], J[3]]],
    ]);
  });

  test("days paused count as behind on resume", () => {
    const held = pausePlan(read(pace("recalculate"), [R[0], R[1]], jan(1)), jan(2));
    expect(scheduleOf(resumePlan(held, jan(3)), jan(3)).slice(1)).toEqual([
      [jan(3), [R[2], R[3], J[0]]], [jan(4), [J[1], J[2], J[3]]],
    ]);
  });
});

describe("shift", () => {
  test("moves the day groups back and the finish date out", () => {
    const plan = pace("shift");
    expect(todayOf(plan, jan(3))).toEqual([R[0], R[1]]);
    expect(scheduleOf(plan, jan(3))).toEqual([
      [jan(3), [R[0], R[1]]],
      [jan(4), [R[2], R[3]]],
      [jan(5), [J[0], J[1]]],
      [jan(6), [J[2], J[3]]],
    ]);
    expect(finishOf(plan, jan(3))).toBe(jan(6));
  });

  test("pulls the next group forward after reading ahead", () => {
    const plan = read(pace("shift"), R, jan(1));
    expect(todayOf(plan, jan(1))).toEqual([R[0] + "*", R[1] + "*"]);
    expect(todayOf(plan, jan(2))).toEqual([J[0], J[1]]);
    expect(finishOf(plan, jan(2))).toBe(jan(3));
  });
});

describe("overdue", () => {
  test("piles up missed chapters and keeps the dates", () => {
    const plan = pace("overdue");
    expect(todayOf(plan, jan(3))).toEqual([...R, J[0], J[1]]);
    expect(finishOf(plan, jan(3))).toBe(jan(4));
    expect(todayOf(plan, jan(10))).toEqual([...R, ...J]);
    expect(finishOf(plan, jan(10))).toBe(jan(10));
  });

  test("keeps a chapter caught up today on the list", () => {
    const plan = read(read(pace("overdue"), [R[0]], jan(1)), [R[1]], jan(2));
    expect(todayOf(plan, jan(2))).toEqual([R[1] + "*", R[2], R[3]]);
    expect(todayOf(plan, jan(3))).toEqual([R[2], R[3], J[0], J[1]]);
  });
});

describe("side by side tracks", () => {
  const both = (missedDays, books, finishDate) =>
    createPlan({ type: "preset", missedDays, tracks: books, startDate: jan(1), finishDate });

  test("splits each track separately", () => {
    expect(scheduleOf(both("overdue", [["Ruth"], ["Haggai"]], jan(2)), jan(1))).toEqual([
      [jan(1), [R[0], R[1], "Haggai:1"]],
      [jan(2), [R[2], R[3], "Haggai:2"]],
    ]);
  });

  test("recalculates each track separately", () => {
    const plan = both("recalculate", [["Ruth"], ["Jonah"]], jan(4));
    expect(todayOf(plan, jan(1))).toEqual([R[0], J[0]]);
    expect(todayOf(plan, jan(3))).toEqual([R[0], R[1], J[0], J[1]]);
  });

  test("spreads a short track across the plan", () => {
    const plan = both("overdue", [["Ruth"], ["Jude"]], jan(4));
    expect(getPlanState(plan, jan(1)).schedule.map((d) => mark(d.chapters))).toEqual([
      [R[0]], [R[1]], [R[2]], [R[3], "Jude:1"],
    ]);
  });
});

describe("more days than chapters", () => {
  // Three chapters over ten days fall on Jan 4, 7 and 10.
  test("overdue waits for each date", () => {
    const plan = joel("overdue");
    expect(todayOf(plan, jan(1))).toEqual([]);
    expect(todayOf(plan, jan(4))).toEqual(["Joel:1"]);
    expect(finishOf(plan, jan(1))).toBe(jan(10));
  });

  // Read on time, floor(3d/10) puts the three chapters on Jan 4, 7 and 10.
  test("recalculate allows empty days and still ends on the end date", () => {
    let plan = joel("recalculate");
    expect(todayOf(plan, jan(1))).toEqual([]);
    expect(finishOf(plan, jan(1))).toBe(jan(10));
    plan = read(plan, ["Joel:1"], jan(4));
    expect(todayOf(plan, jan(4))).toEqual(["Joel:1*"]);
    expect(todayOf(plan, jan(5))).toEqual([]);
    plan = read(plan, ["Joel:2"], jan(7));
    expect(todayOf(plan, jan(10))).toEqual(["Joel:3"]);
  });

  test("shift keeps the rest days", () => {
    const plan = joel("shift");
    expect(todayOf(plan, jan(1))).toEqual([]);
    expect(finishOf(plan, jan(1))).toBe(jan(10));
    expect(todayOf(plan, jan(4))).toEqual(["Joel:1"]);

    const onTime = read(plan, ["Joel:1"], jan(4));
    expect(todayOf(onTime, jan(5))).toEqual([]);
    expect(todayOf(onTime, jan(7))).toEqual(["Joel:2"]);
    expect(finishOf(onTime, jan(5))).toBe(jan(10));
  });

  test("shift moves later readings after a missed one", () => {
    const plan = joel("shift");
    expect(todayOf(plan, jan(6))).toEqual(["Joel:1"]);
    expect(finishOf(plan, jan(6))).toBe(jan(12));

    const late = read(plan, ["Joel:1"], jan(6));
    expect(todayOf(late, jan(7))).toEqual([]);
    expect(todayOf(late, jan(9))).toEqual(["Joel:2"]);
  });
});

describe("pause and resume", () => {
  const paused = (option) => pausePlan(read(pace(option), [R[0], R[1]], jan(1)), jan(2));

  test.each(["shift", "overdue"])("%s moves the dates by the days paused", (option) => {
    const plan = resumePlan(paused(option), jan(5));
    expect([plan.status, plan.startDate, plan.endDate]).toEqual(["active", jan(4), jan(7)]);
    expect(plan).not.toHaveProperty("pausedOn");
    expect(todayOf(plan, jan(5))).toEqual([R[2], R[3]]);
    expect(finishOf(plan, jan(5))).toBe(jan(7));
  });

  test("recalculate keeps the finish date", () => {
    const plan = resumePlan(paused("recalculate"), jan(3));
    expect(plan.endDate).toBe(jan(4));
    expect(todayOf(plan, jan(3))).toEqual([R[2], R[3], J[0]]);
    expect(getPlanState(resumePlan(paused("recalculate"), jan(8)), jan(8)).needsNewFinishDate).toBe(true);
  });

  test("a paused plan has nothing due and can't be checked", () => {
    const plan = paused("shift");
    expect(todayOf(plan, jan(5))).toEqual([]);
    expect(finishOf(plan, jan(5))).toBe(jan(7));
    expect(checkChapter(plan, R[2], jan(5)).done).toEqual(plan.done);
    expect(uncheckChapter(plan, R[0]).done).toEqual(plan.done);
  });

  test("days paused before the start date don't count", () => {
    const future = pace("shift", { startDate: jan(10), finishDate: jan(13) });
    const held = pausePlan(future, jan(1));
    expect(resumePlan(held, jan(5)).startDate).toBe(jan(10));
    expect(resumePlan(held, jan(12)).startDate).toBe(jan(12));
  });
});

describe("checking, finishing and reopening", () => {
  const done = () => read(pace("shift"), [...R, ...J], jan(2));

  test("finishes on the last chapter", () => {
    const plan = done();
    expect(plan.status).toBe("finished");
    expect(todayOf(plan, jan(2))).toEqual([]);
    expect(finishOf(plan, jan(9))).toBe(jan(2));
    expect(getPlanState(plan, jan(9)).progress.percent).toBe(100);
  });

  test("a finished plan is locked until reopened", () => {
    const plan = done();
    expect(uncheckChapter(plan, J[3]).done).toEqual(plan.done);
    expect(pausePlan(plan, jan(3)).status).toBe("finished");

    const reopened = reopenPlan(plan);
    expect(reopened.status).toBe("active");
    expect(uncheckChapter(reopened, J[3]).done).not.toHaveProperty(J[3]);
  });

  test("won't finish with chapters left", () => {
    expect(finishPlan(pace("shift")).status).toBe("active");
  });

  test("checking twice keeps the first date and unknown chapters are ignored", () => {
    const plan = read(pace("shift"), [R[0]], jan(1));
    expect(checkChapter(plan, R[0], jan(2)).done).toEqual({ [R[0]]: jan(1) });
    expect(checkChapter(plan, "Genesis:1", jan(2)).done).toEqual({ [R[0]]: jan(1) });
  });

  test("changing the missed-day option changes what is due", () => {
    const plan = pace("shift");
    expect(todayOf(setMissedDays(plan, "overdue"), jan(2))).toEqual(R);
    expect(todayOf(setMissedDays(plan, "recalculate"), jan(2))).toEqual([R[0], R[1], R[2]]);
    expect(plan.missedDays).toBe("shift");
  });

  test("never modifies the plan passed in", () => {
    const active = deepFreeze(read(pace("recalculate"), [R[0]], jan(1)));
    const held = deepFreeze(pausePlan(active, jan(2)));
    const finished = deepFreeze(done());
    [
      checkChapter(active, R[1], jan(2)), uncheckChapter(active, R[0]), pausePlan(active, jan(2)),
      finishPlan(active), setMissedDays(active, "shift"), setFinishDate(active, jan(9), jan(2)),
    ].forEach((next) => expect(next).not.toBe(active));
    expect(resumePlan(held, jan(5))).not.toBe(held);
    expect(reopenPlan(finished)).not.toBe(finished);
    getPlanState(active, jan(3));
    getPlanState(held, jan(3));
  });
});

describe("schedule of completed reading", () => {
  test.each(OPTIONS)("%s: a finished plan lists nothing in the future", (option) => {
    const plan = read(pace(option), [...R, ...J], jan(1));
    expect(plan.status).toBe("finished");
    expect(scheduleOf(plan, jan(1))).toEqual([[jan(1), [...R, ...J].map((c) => c + "*")]]);
  });

  test("recalculate keeps chapters read after the finish date", () => {
    const plan = read(pace("recalculate"), [R[0]], jan(8));
    expect(scheduleOf(plan, jan(8))).toEqual([[jan(8), [R[0] + "*"]]]);
  });
});

describe("data as Firebase returns it", () => {
  test.each(OPTIONS)("%s handles a missing done object", (option) => {
    const { done, ...plan } = pace(option);
    expect(getPlanState(plan, jan(1)).progress.done).toBe(0);
    expect(todayOf(plan, jan(1))).toEqual([R[0], R[1]]);
    expect(checkChapter(plan, R[0], jan(1)).done).toEqual({ [R[0]]: jan(1) });
  });

  const custom = () =>
    createPlan({ type: "custom", missedDays: "overdue", startDate: jan(1), days: [["Joel:1"], [], ["Joel:2"], []] });
  const expected = [[jan(1), ["Joel:1"]], [jan(2), []], [jan(3), ["Joel:2"]], [jan(4), []]];

  test.each([
    ["as created", [["Joel:1"], [], ["Joel:2"], []]],
    ["with holes and a lost last day", [["Joel:1"], undefined, ["Joel:2"]]],
    ["as an object", { 0: ["Joel:1"], 2: ["Joel:2"] }],
  ])("empty custom days %s", (_, days) => {
    const plan = { ...custom(), days };
    expect(scheduleOf(plan, jan(1))).toEqual(expected);
    expect(finishOf(plan, jan(1))).toBe(jan(3));
    expect(checkChapter(plan, "Joel:2", jan(1)).done).toEqual({ "Joel:2": jan(1) });
  });

  test("custom rest days survive shifting", () => {
    const plan = read(setMissedDays(custom(), "shift"), ["Joel:1"], jan(1));
    expect(todayOf(plan, jan(2))).toEqual([]);
    expect(todayOf(plan, jan(3))).toEqual(["Joel:2"]);
  });
});

describe("start date in the future and reading ahead", () => {
  const future = (option) => pace(option, { startDate: jan(10), finishDate: jan(13) });

  test.each(OPTIONS)("%s has nothing due before the start", (option) => {
    const state = getPlanState(future(option), jan(1));
    expect(state.today).toEqual([]);
    expect(state.schedule[0].date).toBe(jan(10));
    expect(state.projectedFinish).toBe(jan(13));
    expect(state.needsNewFinishDate).toBe(false);
  });

  test("reading before the start counts", () => {
    const early = (option) => read(future(option), [R[0]], jan(1));
    expect(getPlanState(early("shift"), jan(1)).progress.done).toBe(1);
    expect(todayOf(early("recalculate"), jan(10))).toEqual([R[1]]);
    expect(todayOf(early("shift"), jan(10))).toEqual([R[0] + "*", R[1]]);
    expect(todayOf(early("overdue"), jan(10))).toEqual([R[1]]);
  });

  test("reading ahead today doesn't change today's list", () => {
    OPTIONS.forEach((option) => {
      const plan = read(pace(option), [J[3]], jan(1));
      expect(todayOf(plan, jan(1))).toEqual([R[0], R[1]]);
    });
    // R1 and R2 are still unread on Jan 2, so the plan is behind and rounds up.
    const plan = read(pace("recalculate"), [J[3]], jan(1));
    expect(todayOf(plan, jan(2))).toEqual([R[0], R[1], R[2]]);
  });
});

describe("date math", () => {
  const dates = (startDate, finishDate) =>
    getPlanState(pace("overdue", { startDate, finishDate }), startDate).schedule.map((d) => d.date);

  test("crosses a month end", () => {
    expect(dates("2027-01-30", "2027-02-02")).toEqual(["2027-01-30", "2027-01-31", "2027-02-01", "2027-02-02"]);
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
  });

  test("handles a leap day", () => {
    expect(dates("2028-02-28", "2028-03-01")).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
    expect(daysBetween("2027-02-28", "2027-03-01")).toBe(1);
    expect(() => addDays("2027-02-29", 1)).toThrow();
  });

  test.each([
    ["spring", "2027-03-13", "2027-03-14", "2027-03-15"],
    ["autumn", "2027-11-06", "2027-11-07", "2027-11-08"],
  ])("crosses the %s daylight saving change", (_, before, change, after) => {
    expect(dates(before, after)).toEqual([before, change, after]);
    expect(daysBetween(before, after)).toBe(2);
    const plan = pace("shift", { startDate: before, finishDate: addDays(before, 3) });
    expect(resumePlan(pausePlan(plan, before), after).startDate).toBe(after);
  });
});
