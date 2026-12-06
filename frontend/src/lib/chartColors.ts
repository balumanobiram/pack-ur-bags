import { CATEGORIES } from "./categories";

// Chart palette: the dataviz skill's validated categorical slots (run through its validator for
// light on #ffffff and dark on stone-900 #1c1917 — all checks pass). Light mode has some slots
// under 3:1 contrast, so every multi-colour chart shows a legend with names and values.
// Colours follow the entity (a category), never its rank.

const LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2"];
const DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef"];

// Category i takes slot i (CATEGORIES order) and the donut draws slices in that same order,
// so neighbouring slices are exactly the neighbouring slots the validator checked.

export function chartTheme(dark: boolean) {
  const slots = dark ? DARK : LIGHT;
  return {
    day: slots[1], // orange — the app's accent
    category: (category: string) => slots[(CATEGORIES as readonly string[]).indexOf(category)] ?? slots[6],
    text: dark ? "#a8a29e" : "#78716c", // axis labels (stone-400 / stone-500)
    grid: dark ? "#292524" : "#f0eeec",
    surface: dark ? "#1c1917" : "#ffffff",
  };
}
