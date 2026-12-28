import { draftKey, parseDraft, loadDraft, saveDraft, clearDraft, clearCreatedDraft, serializeDraft, emptyDraft } from "./customDraft";

function memory() {
  const items = {};
  return {
    items,
    getItem: (k) => (k in items ? items[k] : null),
    setItem: (k, v) => (items[k] = String(v)),
    removeItem: (k) => delete items[k],
  };
}

const draft = { name: "Mine", startDate: "2027-01-05", missedDays: "overdue", days: [[], ["Ruth:1", "Jude:1"], []] };

test("a draft survives a round trip, one per user", () => {
  const storage = memory();
  expect(saveDraft(storage, "a", draft)).toBe(true);
  expect(loadDraft(storage, "a")).toEqual(draft);
  expect(loadDraft(storage, "b")).toBeNull();
  clearDraft(storage, "a");
  expect(loadDraft(storage, "a")).toBeNull();
});

test.each([
  null, "", "not json", "{}", "[]", "null",
  JSON.stringify({ ...draft, days: "x" }),
  JSON.stringify({ ...draft, days: [null] }),
  JSON.stringify({ ...draft, days: [["Ruth:9"]] }),
  JSON.stringify({ ...draft, days: [["Ruth:1"], ["Ruth:1"]] }),
  JSON.stringify({ ...draft, missedDays: "recalculate" }),
  JSON.stringify({ ...draft, name: 3 }),
])("ignores a draft that can't be read: %s", (text) => {
  expect(parseDraft(text)).toBeNull();
});

test("an empty draft isn't offered", () => {
  const storage = memory();
  saveDraft(storage, "a", emptyDraft());
  expect(loadDraft(storage, "a")).toBeNull();
});

test("missing or broken storage doesn't throw", () => {
  const broken = { getItem() { throw new Error(); }, setItem() { throw new Error(); }, removeItem() { throw new Error(); } };
  [broken, null].forEach((storage) => {
    expect(loadDraft(storage, "a")).toBeNull();
    expect(saveDraft(storage, "a", draft)).toBe(false);
    expect(() => clearDraft(storage, "a")).not.toThrow();
    expect(() => clearCreatedDraft(storage, "a", draft)).not.toThrow();
  });
});

test("creating a plan clears its draft, but not one changed since", () => {
  const storage = memory();
  saveDraft(storage, "a", { ...draft, name: "Next one" });
  clearCreatedDraft(storage, "a", draft);
  expect(storage.items[draftKey("a")]).toBeDefined();
  saveDraft(storage, "a", draft);
  expect(storage.items[draftKey("a")]).toBe(serializeDraft(draft));
  clearCreatedDraft(storage, "a", draft);
  expect(storage.items).toEqual({});
});
