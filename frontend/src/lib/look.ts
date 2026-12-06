// Stable, decorative colours picked from a name, so each person and trip keeps its colour.

function hash(text: string): number {
  let value = 0;
  for (let i = 0; i < text.length; i += 1) value = (value * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(value);
}

const AVATAR_COLOURS = [
  "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-200",
  "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200",
  "bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200",
  "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200",
  "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200",
  "bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-200",
];

const COVER_GRADIENTS = [
  "from-orange-300 via-orange-400 to-rose-400",
  "from-sky-300 via-sky-400 to-indigo-400",
  "from-emerald-300 via-teal-400 to-cyan-500",
  "from-amber-200 via-amber-300 to-orange-400",
  "from-violet-300 via-fuchsia-300 to-pink-400",
  "from-lime-300 via-emerald-400 to-teal-500",
];

export function avatarColour(name: string): string {
  return AVATAR_COLOURS[hash(name) % AVATAR_COLOURS.length];
}

export function coverGradient(name: string): string {
  return COVER_GRADIENTS[hash(name) % COVER_GRADIENTS.length];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
