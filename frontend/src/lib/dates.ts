function parse(isoDate: string): Date {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function formatDate(isoDate: string, withYear = true): string {
  return parse(isoDate).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  });
}

/** "10 Jan – 14 Jan 2027", or "" when there are no dates. */
export function formatDateRange(start: string | null, end: string | null): string {
  if (start && end) {
    const sameYear = start.slice(0, 4) === end.slice(0, 4);
    return `${formatDate(start, !sameYear)} – ${formatDate(end)}`;
  }
  if (start) return `From ${formatDate(start)}`;
  if (end) return `Until ${formatDate(end)}`;
  return "";
}

export function todayIso(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

/** Inclusive number of days, or null without both dates. 10 Jan – 14 Jan → 5. */
export function tripDays(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  return Math.round((parse(end).getTime() - parse(start).getTime()) / 86_400_000) + 1;
}

export function dayAndMonth(isoDate: string): { day: string; month: string } {
  const date = parse(isoDate);
  return { day: String(date.getDate()), month: date.toLocaleDateString("en-IN", { month: "short" }) };
}

export function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** "12 days to go", "Tomorrow!", "Day 3 of 7", "Trip ended" — or null without a start date. */
export function countdown(start: string | null, end: string | null, today = todayIso()): string | null {
  if (!start) return null;
  const dayMs = 86_400_000;
  const daysUntil = Math.round((parse(start).getTime() - parse(today).getTime()) / dayMs);
  if (daysUntil > 1) return `${daysUntil} days to go`;
  if (daysUntil === 1) return "Tomorrow!";
  if (end && today > end) return "Trip ended";
  const dayNumber = 1 - daysUntil;
  const total = tripDays(start, end);
  return total ? `Day ${dayNumber} of ${total}` : `Day ${dayNumber}`;
}
