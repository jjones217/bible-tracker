// The day list behind a custom plan: `days` is one array of chapter ids per day,
// and an empty array is a rest day. Pure functions; none changes what it's given.
import { BIBLE_BOOKS } from "./bibleBooks";
import { MAX_DAYS } from "./planEngine";
import { chapterId, splitChapterId } from "./planSync";

const BOOKS = Object.fromEntries(BIBLE_BOOKS.map((b) => [b.name, b.chapters]));
const TOO_LONG = "Plans can be up to " + MAX_DAYS + " days long.";

export const chapterCount = (days) => days.reduce((n, day) => n + day.length, 0);

// { chapter id: index of the day that has it }
function dayOf(days) {
  const map = new Map();
  days.forEach((day, i) => day.forEach((id) => map.set(id, i)));
  return map;
}

// The chapters first..last of a book, or why they can't be used.
function range(book, first, last) {
  if (!BOOKS[book]) return { error: "Choose a book." };
  const valid = (n) => Number.isInteger(n) && n >= 1 && n <= BOOKS[book];
  if (!valid(first) || !valid(last)) return { error: book + " has chapters 1 to " + BOOKS[book] + "." };
  if (first > last) return { error: "The first chapter comes after the last one." };
  return { chapters: Array.from({ length: last - first + 1 }, (_, i) => chapterId(book, first + i)) };
}

// A chapter can only be in a plan once, so one duplicate blocks the whole range.
function duplicateError(days, chapters) {
  const used = dayOf(days);
  const taken = chapters.filter((id) => used.has(id));
  if (!taken.length) return null;
  const [book, n] = splitChapterId(taken[0]);
  const rest = taken.length - 1;
  return "Nothing added. " + book + " " + n + " is already on day " + (used.get(taken[0]) + 1) +
    (rest ? ", and " + rest + " more " + (rest === 1 ? "chapter is" : "chapters are") + " already in the plan." : ".");
}

// addRange and quickFill return { days } or { error }.
export function addRange(days, index, book, first, last) {
  const { chapters, error } = range(book, first, last);
  if (error) return { error };
  const duplicate = duplicateError(days, chapters);
  if (duplicate) return { error: duplicate };
  return { days: days.map((day, i) => (i === index ? [...day, ...chapters] : day)) };
}

// Appends as many days as the range needs. The last one takes the remainder.
export function quickFill(days, book, first, last, perDay) {
  const { chapters, error } = range(book, first, last);
  if (error) return { error };
  if (!Number.isInteger(perDay) || perDay < 1) return { error: "Enter a whole number of chapters per day." };
  const duplicate = duplicateError(days, chapters);
  if (duplicate) return { error: duplicate };
  const added = [];
  for (let i = 0; i < chapters.length; i += perDay) added.push(chapters.slice(i, i + perDay));
  if (days.length + added.length > MAX_DAYS) return { error: "Nothing added. " + TOO_LONG };
  return { days: [...days, ...added] };
}

export function addDay(days) {
  return days.length < MAX_DAYS ? [...days, []] : days;
}

export function removeDay(days, index) {
  return days.filter((_, i) => i !== index);
}

// Removes a day and says how to put it back. `undo` is null for a rest day.
export function removeWithUndo(days, index) {
  const next = removeDay(days, index);
  return { days: next, undo: days[index].length ? { index, day: days[index], after: next } : null };
}

// An undo lasts only while the list is as the removal left it. After any other
// change, putting the day back could repeat a chapter.
export const canUndo = (days, undo) => Boolean(undo) && undo.after === days;

export function undoRemoval(days, undo) {
  return canUndo(days, undo) ? [...days.slice(0, undo.index), undo.day, ...days.slice(undo.index)] : days;
}

// `by` is -1 to move up, 1 to move down.
export function moveDay(days, index, by) {
  const to = index + by;
  if (to < 0 || to >= days.length) return days;
  const next = [...days];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export function removeChapter(days, index, id) {
  return days.map((day, i) => (i === index ? day.filter((c) => c !== id) : day));
}

// The days as the plan is created: rest days at the end are dropped.
export function planDays(days) {
  let end = days.length;
  while (end && !days[end - 1].length) end--;
  return days.slice(0, end);
}
