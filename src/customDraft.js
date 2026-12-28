// Keeps an unfinished custom plan in localStorage, one per user. Storage can be
// missing, full or holding something else, so nothing here throws.
import { BIBLE_BOOKS } from "./bibleBooks";
import { MAX_DAYS } from "./planEngine";

const KNOWN = new Set(
  BIBLE_BOOKS.flatMap((b) => Array.from({ length: b.chapters }, (_, i) => b.name + ":" + (i + 1)))
);

export const draftKey = (uid) => "customPlanDraft:" + uid;

// startDate is null until picked, so that it follows today.
export const emptyDraft = () => ({ name: "", startDate: null, missedDays: "shift", days: [] });

export const hasContent = (draft) => Boolean(draft.name || draft.days.length);

export const serializeDraft = ({ name, startDate, missedDays, days }) =>
  JSON.stringify({ name, startDate, missedDays, days });

// The draft, or null if it can't be read.
export function parseDraft(text) {
  try {
    const { name, startDate, missedDays, days } = JSON.parse(text);
    const chapters = days.flat();
    const ok =
      typeof name === "string" &&
      (startDate === null || typeof startDate === "string") &&
      (missedDays === "shift" || missedDays === "overdue") &&
      days.length <= MAX_DAYS && days.every(Array.isArray) &&
      chapters.every((c) => KNOWN.has(c)) && new Set(chapters).size === chapters.length;
    return ok ? { name, startDate, missedDays, days } : null;
  } catch {
    return null;
  }
}

export function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadDraft(storage, uid) {
  try {
    const draft = parseDraft(storage.getItem(draftKey(uid)));
    return draft && hasContent(draft) ? draft : null;
  } catch {
    return null;
  }
}

// False if the draft couldn't be kept.
export function saveDraft(storage, uid, draft) {
  try {
    storage.setItem(draftKey(uid), serializeDraft(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(storage, uid) {
  try {
    storage.removeItem(draftKey(uid));
  } catch {
    // Nothing to do: there is no storage to clear.
  }
}

// After a plan is created. Leaves a draft that has been changed since.
export function clearCreatedDraft(storage, uid, draft) {
  try {
    if (storage.getItem(draftKey(uid)) === serializeDraft(draft)) clearDraft(storage, uid);
  } catch {
    // As above.
  }
}
