import type { Trip } from "../api";
import { dayAndMonth, tripDays } from "../lib/dates";
import { coverGradient } from "../lib/look";

const SIZES = {
  sm: "h-10 w-10 rounded-xl text-base",
  md: "h-14 w-14 rounded-2xl text-xl",
  lg: "h-16 w-16 rounded-2xl text-2xl",
};

/** Colourful tile standing in for a trip photo (the app stores no images). */
export function TripCover({ trip, size = "md" }: { trip: Pick<Trip, "name" | "destination">; size?: keyof typeof SIZES }) {
  const label = trip.destination || trip.name;
  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden bg-gradient-to-br font-extrabold text-white shadow-soft ${SIZES[size]} ${coverGradient(label)}`}
      aria-hidden="true"
    >
      <span className="absolute -bottom-3 -right-2 h-8 w-12 rounded-full bg-white/25" />
      <span className="absolute -left-3 top-1 h-5 w-8 rounded-full bg-white/20" />
      <span className="relative drop-shadow-sm">{label.trim()[0]?.toUpperCase() ?? "✈"}</span>
    </span>
  );
}

/** "12 Dec · 4 Days" badge; orange for the trip coming up next. */
export function DateBadge({ trip, highlight = false }: { trip: Pick<Trip, "start_date" | "end_date">; highlight?: boolean }) {
  if (!trip.start_date) return null;
  const { day, month } = dayAndMonth(trip.start_date);
  const days = tripDays(trip.start_date, trip.end_date);
  const tone = highlight
    ? "bg-brand-500 text-white shadow-glow"
    : "border border-stone-200 bg-white text-ink dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100";
  const sub = highlight ? "text-white/80" : "text-stone-500 dark:text-stone-400";
  return (
    <span className={`flex items-center gap-3 rounded-xl px-3 py-1.5 text-center text-xs font-semibold leading-tight ${tone}`}>
      <span>{day}<span className={`block text-[10px] font-medium ${sub}`}>{month}</span></span>
      {days !== null && (
        <>
          <span className={`h-1 w-1 rounded-full ${highlight ? "bg-white/60" : "bg-stone-300"}`} />
          <span>{days}<span className={`block text-[10px] font-medium ${sub}`}>{days === 1 ? "Day" : "Days"}</span></span>
        </>
      )}
    </span>
  );
}
