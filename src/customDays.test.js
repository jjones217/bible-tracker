import { addRange, quickFill, addDay, removeDay, moveDay, removeChapter, planDays, chapterCount } from "./customDays";
import { MAX_DAYS } from "./planEngine";

const R = ["Ruth:1", "Ruth:2", "Ruth:3", "Ruth:4"];

test("a day holds ranges from any books, in the order added", () => {
  const first = addRange([[]], 0, "Ruth", 3, 4).days;
  expect(addRange(first, 0, "Jude", 1, 1).days).toEqual([["Ruth:3", "Ruth:4", "Jude:1"]]);
});

test.each([
  ["Ruth", 0, 2], ["Ruth", 1, 5], ["Ruth", 3, 2], ["Ruth", 1.5, 2], ["Ruth", NaN, 2], ["Nope", 1, 1],
])("a range of %s %s to %s is refused", (book, first, last) => {
  expect(addRange([[]], 0, book, first, last)).toEqual({ error: expect.any(String) });
});

describe("duplicates", () => {
  const days = [["Jude:1"], ["Ruth:2", "Ruth:3"]];

  test("say which day has the chapter", () => {
    expect(addRange(days, 0, "Ruth", 2, 2)).toEqual({ error: "Nothing added. Ruth 2 is already on day 2." });
    expect(addRange(days, 0, "Jude", 1, 1).error).toContain("on day 1");
  });

  test("block the whole range and the whole quick fill", () => {
    const error = "Nothing added. Ruth 2 is already on day 2, and 1 more chapter is already in the plan.";
    expect(addRange(days, 0, "Ruth", 1, 4)).toEqual({ error });
    expect(quickFill(days, "Ruth", 1, 4, 1)).toEqual({ error });
  });
});

describe("quick fill", () => {
  test("adds days to the end, the last taking the remainder", () => {
    expect(quickFill([["Jude:1"], []], "Ruth", 1, 4, 3).days).toEqual([["Jude:1"], [], R.slice(0, 3), ["Ruth:4"]]);
  });

  test("needs a whole number per day", () => {
    [0, -1, 1.5, NaN].forEach((n) => expect(quickFill([], "Ruth", 1, 4, n).error).toBeTruthy());
  });

  test("can't go past the day limit", () => {
    const full = Array(MAX_DAYS - 1).fill([]);
    expect(quickFill(full, "Ruth", 1, 2, 1).error).toContain(String(MAX_DAYS));
    expect(quickFill(full, "Ruth", 1, 2, 2).days).toHaveLength(MAX_DAYS);
    expect(addDay(Array(MAX_DAYS).fill([]))).toHaveLength(MAX_DAYS);
  });
});

test("days can be added, removed and moved without changing the original", () => {
  const days = [["Ruth:1"], [], ["Ruth:2"]];
  const copy = JSON.stringify(days);
  expect(addDay(days)).toEqual([...days, []]);
  expect(removeDay(days, 1)).toEqual([["Ruth:1"], ["Ruth:2"]]);
  expect(moveDay(days, 2, -1)).toEqual([["Ruth:1"], ["Ruth:2"], []]);
  expect(moveDay(days, 0, 1)).toEqual([[], ["Ruth:1"], ["Ruth:2"]]);
  expect(moveDay(days, 0, -1)).toEqual(days);
  expect(moveDay(days, 2, 1)).toEqual(days);
  expect(removeChapter(days, 0, "Ruth:1")).toEqual([[], [], ["Ruth:2"]]);
  expect(chapterCount(days)).toBe(2);
  expect(JSON.stringify(days)).toBe(copy);
});

test("rest days are dropped from the end only", () => {
  expect(planDays([[], ["Ruth:1"], [], ["Ruth:2"], [], []])).toEqual([[], ["Ruth:1"], [], ["Ruth:2"]]);
  expect(planDays([[], []])).toEqual([]);
});
