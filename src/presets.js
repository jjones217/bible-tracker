// Ready-made plans. To add one, add an entry: `tracks` lists a scope per track
// ("all", "OT", "NT" or a list of book names), and `days` counts the start date.
// Changing an entry doesn't touch saved plans, which keep their own chapters and dates.
import { createPlan, addDays } from "./planEngine";

export const PRESETS = [
  { id: "bible-year", name: "Bible in a year", tracks: ["all"], days: 365 },
  { id: "nt-90", name: "New Testament in 90 days", tracks: ["NT"], days: 90 },
  { id: "ot-nt-year", name: "Old and New Testament side by side", tracks: ["OT", "NT"], days: 365 },
];

export function presetPlan(preset, { name = preset.name, startDate, missedDays = "recalculate" }) {
  return createPlan({
    name, type: "preset", missedDays, startDate, tracks: preset.tracks,
    finishDate: addDays(startDate, preset.days - 1),
  });
}

export function presetSummary(preset) {
  const chapters = presetPlan(preset, { startDate: "2001-01-01" }).tracks.flat().length;
  return { days: preset.days, chapters, perDay: chapters / preset.days };
}
