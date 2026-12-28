// Reading plan scheduling. Pure functions only: no React, no Firebase, no clock.
// Every date is a local calendar date string (YYYY-MM-DD) supplied by the caller.
// The rules are in READING_PLAN_FEATURE.md.
import { BIBLE_BOOKS } from "./bibleBooks";

const MISSED_DAY_OPTIONS = ["recalculate", "shift", "overdue"];
const DAY_MS = 86400000;
// Longest plan the create forms allow, so a mistyped year can't build millions of days.
export const MAX_DAYS = 3660;

// Dates are counted as whole days in UTC, so daylight saving can't skew them.
function dayNumber(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  if (match) {
    const n = Date.UTC(+match[1], match[2] - 1, +match[3]) / DAY_MS;
    if (dateString(n) === date) return n;
  }
  throw new Error("Invalid date: " + date);
}

function dateString(n) {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(date, days) {
  return dateString(dayNumber(date) + days);
}

export function daysBetween(from, to) {
  return dayNumber(to) - dayNumber(from);
}

const later = (a, b) => (a > b ? a : b);

const ALL_CHAPTERS = new Set(
  BIBLE_BOOKS.flatMap((b) => Array.from({ length: b.chapters }, (_, i) => b.name + ":" + (i + 1)))
);

// A scope is "all", "OT", "NT" or a list of book names. Chapters come out in Bible order.
function scopeChapters(scope) {
  let books;
  if (Array.isArray(scope)) {
    const unknown = scope.filter((name) => !BIBLE_BOOKS.some((b) => b.name === name));
    if (unknown.length) throw new Error("Unknown book: " + unknown.join(", "));
    books = BIBLE_BOOKS.filter((b) => scope.includes(b.name));
  } else if (scope === "all" || scope === "OT" || scope === "NT") {
    books = BIBLE_BOOKS.filter((b) => scope === "all" || b.testament === scope);
  } else {
    throw new Error("Unknown scope: " + scope);
  }
  return books.flatMap((b) => Array.from({ length: b.chapters }, (_, i) => b.name + ":" + (i + 1)));
}

function checkChapters(chapters) {
  if (!chapters.length) throw new Error("A plan needs at least one chapter");
  const seen = new Set();
  chapters.forEach((c) => {
    if (!ALL_CHAPTERS.has(c)) throw new Error("Unknown chapter: " + c);
    if (seen.has(c)) throw new Error("Chapter appears twice: " + c);
    seen.add(c);
  });
}

function checkMissedDays(type, missedDays) {
  if (!MISSED_DAY_OPTIONS.includes(missedDays)) throw new Error("Unknown missed-day option: " + missedDays);
  if (type === "custom" && missedDays === "recalculate") {
    throw new Error("Custom plans can't use recalculate");
  }
}

// Pace and preset plans take `scope` (one track) or `tracks` (a list of scopes),
// plus `finishDate` or `chaptersPerDay`. Custom plans take `days`.
export function createPlan({ name, type, missedDays, startDate, finishDate, chaptersPerDay, scope, tracks, days }) {
  if (!["pace", "preset", "custom"].includes(type)) throw new Error("Unknown plan type: " + type);
  checkMissedDays(type, missedDays);
  dayNumber(startDate);
  const plan = { name, type, status: "active", missedDays, startDate, done: {} };

  if (type === "custom") {
    if (!Array.isArray(days)) throw new Error("A custom plan needs days");
    checkChapters(days.flat());
    plan.days = days.map((day) => [...day]);
    plan.endDate = addDays(startDate, days.length - 1);
    return plan;
  }

  plan.tracks = (tracks || [scope]).map(scopeChapters).filter((t) => t.length);
  const chapters = plan.tracks.flat();
  checkChapters(chapters);

  if ((finishDate === undefined) === (chaptersPerDay === undefined)) {
    throw new Error("Give either a finish date or chapters per day");
  }
  if (finishDate !== undefined) {
    if (daysBetween(startDate, finishDate) < 0) throw new Error("Finish date is before the start date");
    plan.endDate = finishDate;
  } else {
    if (!Number.isInteger(chaptersPerDay) || chaptersPerDay < 1) {
      throw new Error("Chapters per day must be a positive whole number");
    }
    plan.endDate = addDays(startDate, Math.ceil(chapters.length / chaptersPerDay) - 1);
  }
  return plan;
}

// Firebase drops empty arrays, so custom days can have holes, come back as an
// object, or be missing at the end. The plan's dates give the real number of days.
function dayGroups(plan) {
  const count = daysBetween(plan.startDate, plan.endDate) + 1;
  if (plan.type === "custom") {
    return Array.from({ length: count }, (_, d) => Object.values(plan.days?.[d] || []));
  }
  const tracks = Object.values(plan.tracks);
  return Array.from({ length: count }, (_, d) =>
    tracks.flatMap((t) => t.slice(Math.floor((d * t.length) / count), Math.floor(((d + 1) * t.length) / count)))
  );
}

function allChapters(plan) {
  const source = plan.type === "custom" ? plan.days : plan.tracks;
  return Object.values(source || {}).flatMap((group) => Object.values(group || []));
}

// Groups { date: chapters } into a sorted schedule.
function toSchedule(byDate, done) {
  return Object.keys(byDate).sort().map((date) => ({ date, chapters: withState(byDate[date], done) }));
}

function withState(chapters, done) {
  return chapters.map((chapter) => ({ chapter, done: Boolean(done[chapter]) }));
}

function addTo(byDate, date, chapters) {
  byDate[date] = (byDate[date] || []).concat(chapters);
}

// Each builder returns { today, schedule, lastDate } for a plan with unchecked chapters.
// `unread` means unread at the start of today.

// How many of a track's chapters a Recalculate plan expects to have been read
// before each day. The plan's history is replayed from its done dates: a split
// lasts while reading matches it, and a new one starts on any day it doesn't.
function recalculateSplit(plan, pending, days, todayIndex) {
  const done = plan.done || {};
  const readOn = pending.filter((c) => done[c]).map((c) => daysBetween(plan.startDate, done[c])).sort((a, b) => a - b);
  let split = { s: 0, n: pending.length, round: Math.floor };
  const expected = (d) => split.round(((d - split.s) * split.n) / (days - split.s));
  let read = 0;
  for (let d = 1; d <= todayIndex; d++) {
    while (read < readOn.length && readOn[read] < d) read++;
    const left = pending.length - read;
    const expectedLeft = split.n - expected(d);
    // Behind rounds up, ahead rounds down.
    if (left !== expectedLeft) split = { s: d, n: left, round: left > expectedLeft ? Math.ceil : Math.floor };
  }
  return expected;
}

function recalculateView(plan, today, unread) {
  const done = plan.done || {};
  const days = daysBetween(plan.startDate, plan.endDate) + 1;
  const from = later(today, plan.startDate);
  const first = daysBetween(plan.startDate, from);
  const past = today > plan.endDate;

  // Chapters read before the start date are never part of the split.
  const tracks = Object.values(plan.tracks).map((t) => t.filter((c) => !(done[c] < plan.startDate)));
  const remaining = tracks.map((t) => t.filter(unread));
  // With no days left to spread over, chapters read today are history too.
  const scheduled = new Set(past ? [] : remaining.flat());

  const byDate = {};
  allChapters(plan).filter((c) => done[c] && !scheduled.has(c)).forEach((c) => addTo(byDate, done[c], [c]));

  let todayList = [];
  let lastDate = null;
  if (!past) {
    const expected = tracks.map((t) => recalculateSplit(plan, t, days, first));
    for (let d = first; d < days; d++) {
      const chapters = remaining.flatMap((t, i) => t.splice(0, expected[i](d + 1) - expected[i](d)));
      const date = addDays(plan.startDate, d);
      addTo(byDate, date, chapters);
      if (chapters.length) lastDate = date;
      if (date === today) todayList = chapters;
    }
  }
  return { today: todayList, schedule: toSchedule(byDate, done), lastDate };
}

function shiftView(plan, today, unread) {
  const done = plan.done || {};
  const groups = dayGroups(plan);
  const byDate = {};
  let todayList = [];
  let lastDate = null;
  let emptyRun = 0; // rest days directly before the current group
  let previous = null; // the last non-empty group before it

  groups.forEach((group, d) => {
    if (!group.length) {
      emptyRun++;
      return;
    }
    if (!group.some(unread)) {
      // Already finished: listed on the day it was completed, and takes no future date.
      addTo(byDate, group.map((c) => done[c]).reduce(later), group);
    } else {
      let date;
      if (lastDate) {
        date = addDays(lastDate, emptyRun + 1);
      } else {
        date = later(today, plan.startDate);
        // Rest days still have to pass before the next reading is due.
        if (emptyRun) {
          date = later(date, addDays(plan.startDate, d));
          if (previous) {
            const completed = previous.map((c) => done[c]).reduce(later);
            date = later(date, addDays(completed, emptyRun + 1));
          }
        }
      }
      for (let rest = emptyRun; rest > 0; rest--) {
        const restDate = addDays(date, -rest);
        if (restDate >= later(today, plan.startDate)) addTo(byDate, restDate, []);
      }
      addTo(byDate, date, group);
      if (date === today) todayList = group;
      lastDate = date;
    }
    emptyRun = 0;
    previous = group;
  });
  return { today: todayList, schedule: toSchedule(byDate, done), lastDate };
}

function overdueView(plan, today, unread) {
  const done = plan.done || {};
  const byDate = {};
  let todayList = [];
  let lastDate = null;
  dayGroups(plan).forEach((group, d) => {
    const date = addDays(plan.startDate, d);
    addTo(byDate, date, group);
    if (group.length) lastDate = date;
    if (date <= today) todayList = todayList.concat(group.filter(unread));
  });
  // Past the last date, the earliest possible finish is today.
  return { today: todayList, schedule: toSchedule(byDate, done), lastDate: later(lastDate, today) };
}

function historySchedule(chapters, done) {
  const byDate = {};
  chapters.forEach((c) => addTo(byDate, done[c], [c]));
  return toSchedule(byDate, done);
}

const VIEWS = { recalculate: recalculateView, shift: shiftView, overdue: overdueView };

export function getPlanState(plan, today) {
  dayNumber(today);
  // A paused plan has nothing due. Its dates are shown as if it were resumed today.
  const paused = plan.status === "paused";
  const current = paused ? resumePlan(plan, today) : plan;
  const done = current.done || {};
  const chapters = allChapters(current);
  const read = chapters.filter((c) => done[c]).length;
  const complete = read === chapters.length;
  const unread = (c) => !done[c] || done[c] >= today;
  const view = VIEWS[current.missedDays](current, today, unread);
  const needsNewFinishDate =
    !paused && !complete && current.missedDays === "recalculate" && today > current.endDate;

  let projectedFinish = view.lastDate;
  // A finished plan's schedule is its history. Nothing belongs on a future date.
  const schedule = plan.status === "finished" ? historySchedule(chapters, done) : view.schedule;
  if (complete) projectedFinish = chapters.map((c) => done[c]).reduce(later);
  else if (current.missedDays === "recalculate" && today > current.endDate) projectedFinish = null;

  return {
    today: paused || plan.status === "finished" ? [] : withState(view.today, done),
    schedule,
    progress: { done: read, total: chapters.length, percent: (read / chapters.length) * 100 },
    projectedFinish,
    needsNewFinishDate,
  };
}

// The functions below return a new plan and leave the one passed in alone.
// An action the plan's status doesn't allow returns an unchanged copy.
function copyPlan(plan) {
  return JSON.parse(JSON.stringify({ ...plan, done: plan.done || {} }));
}

export function finishPlan(plan) {
  const next = copyPlan(plan);
  if (next.status === "active" && allChapters(next).every((c) => next.done[c])) next.status = "finished";
  return next;
}

export function checkChapter(plan, chapter, today) {
  dayNumber(today);
  const next = copyPlan(plan);
  if (next.status !== "active" || next.done[chapter] || !allChapters(next).includes(chapter)) return next;
  next.done[chapter] = today;
  return finishPlan(next);
}

export function uncheckChapter(plan, chapter) {
  const next = copyPlan(plan);
  if (next.status === "active") delete next.done[chapter];
  return next;
}

export function pausePlan(plan, today) {
  dayNumber(today);
  const next = copyPlan(plan);
  if (next.status === "active") {
    next.status = "paused";
    next.pausedOn = today;
  }
  return next;
}

export function resumePlan(plan, today) {
  dayNumber(today);
  const next = copyPlan(plan);
  if (next.status !== "paused") return next;
  if (next.missedDays !== "recalculate") {
    // Days paused before the start date don't move anything.
    const paused = Math.max(0, daysBetween(later(next.pausedOn, next.startDate), today));
    next.startDate = addDays(next.startDate, paused);
    next.endDate = addDays(next.endDate, paused);
  }
  next.status = "active";
  delete next.pausedOn;
  return next;
}

// Done dates are kept, so the accidental chapter can then be unchecked.
export function reopenPlan(plan) {
  const next = copyPlan(plan);
  if (next.status === "finished") next.status = "active";
  return next;
}

export function setMissedDays(plan, missedDays) {
  checkMissedDays(plan.type, missedDays);
  return { ...copyPlan(plan), missedDays };
}

// The answer to needsNewFinishDate. Only recalculate plans can move their finish date.
export function setFinishDate(plan, finishDate, today) {
  dayNumber(finishDate);
  dayNumber(today);
  const next = copyPlan(plan);
  if (next.missedDays !== "recalculate" || next.status === "finished") return next;
  if (finishDate < later(today, next.startDate)) throw new Error("Finish date is in the past");
  next.endDate = finishDate;
  return next;
}
