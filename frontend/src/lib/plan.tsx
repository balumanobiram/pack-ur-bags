import { BedDouble, Bus, CarTaxiFront, MapPin, Plane, TrainFront, type LucideIcon } from "lucide-react";
import type { PlanItem, PlanType } from "../api";
import { itemZones, wallToDate } from "./timezones";

export const PLAN_TYPES: PlanType[] = ["activity", "flight", "train", "bus", "cab", "hotel"];
export const TRANSPORT: PlanType[] = ["flight", "train", "bus", "cab"];

export const PLAN_STYLE: Record<PlanType, { label: string; icon: LucideIcon; tile: string; number: string }> = {
  activity: { label: "Activity", icon: MapPin, tile: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300", number: "" },
  flight: { label: "Flight", icon: Plane, tile: "bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300", number: "Flight number" },
  train: { label: "Train", icon: TrainFront, tile: "bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300", number: "Train number" },
  bus: { label: "Bus", icon: Bus, tile: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300", number: "Bus / operator" },
  cab: { label: "Cab", icon: CarTaxiFront, tile: "bg-yellow-100 text-yellow-700 dark:bg-yellow-500/15 dark:text-yellow-300", number: "Car / driver" },
  hotel: { label: "Hotel", icon: BedDouble, tile: "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300", number: "" },
};

/** Expense category to pre-fill when turning a plan item into an expense. */
export const PLAN_CATEGORY: Record<PlanType, string> = {
  activity: "Activities", flight: "Travel", train: "Travel", bus: "Travel", cab: "Local transport", hotel: "Stay",
};

export function PlanIcon({ type, size = "md" }: { type: PlanType; size?: "sm" | "md" }) {
  const style = PLAN_STYLE[type] ?? PLAN_STYLE.activity;
  const Icon = style.icon;
  return (
    <span className={`grid shrink-0 place-items-center ${size === "sm" ? "h-9 w-9 rounded-xl" : "h-11 w-11 rounded-2xl"} ${style.tile}`} aria-hidden="true">
      <Icon size={size === "sm" ? 17 : 20} />
    </span>
  );
}

export function mapsLink(place: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
}

/** "06:15:00" → "06:15" */
export function hhmm(time: string | null): string {
  return time ? time.slice(0, 5) : "";
}

function localDate(day: string, time: string | null): Date {
  const [y, m, d] = day.split("-").map(Number);
  const [h, min] = (time ?? "00:00").split(":").map(Number);
  return new Date(y, m - 1, d, h, min);
}

/** The next flight/train/bus/cab still to leave, with when it leaves (in its own time zone). */
export function nextDeparture(items: PlanItem[], now = new Date()): { item: PlanItem; at: Date } | null {
  let best: { item: PlanItem; at: Date } | null = null;
  for (const item of items) {
    if (!TRANSPORT.includes(item.type) || !item.day || !item.start_time) continue;
    const at = wallToDate(item.day, item.start_time, itemZones(item).start);
    if (at > now && (!best || at < best.at)) best = { item, at };
  }
  return best;
}

/** "in 3 h 20 min", "in 2 days 4 h" */
export function timeLeft(at: Date, now = new Date()): string {
  const minutes = Math.max(0, Math.round((at.getTime() - now.getTime()) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `in ${days} ${days === 1 ? "day" : "days"}${hours ? ` ${hours} h` : ""}`;
  if (hours > 0) return `in ${hours} h${mins ? ` ${mins} min` : ""}`;
  return mins > 0 ? `in ${mins} min` : "now";
}

/** The hotel for tonight: checked in on or before today, checking out after today. */
export function hotelFor(items: PlanItem[], day: string): PlanItem | null {
  return (
    items.find(
      (i) => i.type === "hotel" && i.day !== null && i.day <= day && (i.details.check_out ? i.details.check_out > day : i.day === day),
    ) ?? null
  );
}

function addDays(day: string, count: number): string {
  const date = localDate(day, null);
  date.setDate(date.getDate() + count);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

/** Every trip day (start→end), plus any other day that has items, in order. */
export function planDays(start: string | null, end: string | null, items: PlanItem[]): string[] {
  const days = new Set<string>();
  if (start && end && end >= start) {
    for (let day = start, n = 0; day <= end && n < 120; day = addDays(day, 1), n += 1) days.add(day);
  } else if (start) {
    days.add(start);
  }
  for (const item of items) if (item.day) days.add(item.day);
  return [...days].sort();
}

export function dayNumber(start: string | null, day: string): number | null {
  if (!start || day < start) return null;
  return Math.round((localDate(day, null).getTime() - localDate(start, null).getTime()) / 86_400_000) + 1;
}

export function dayHeading(day: string): string {
  return localDate(day, null).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

/** One-line summary under the title. */
export function keyDetails(item: PlanItem): string {
  const d = item.details;
  if (TRANSPORT.includes(item.type)) {
    const route = item.from_place || item.to_place ? `${item.from_place ?? "?"} → ${item.to_place ?? "?"}` : "";
    return [route, d.number, d.pnr ? `PNR ${d.pnr}` : null].filter(Boolean).join(" · ");
  }
  if (item.type === "hotel") {
    const rooms = d.rooms?.length ? `${d.rooms.length} ${d.rooms.length === 1 ? "room" : "rooms"}` : null;
    return [d.check_out ? `Check-out ${dayHeading(d.check_out)}` : null, rooms, item.from_place].filter(Boolean).join(" · ");
  }
  return item.from_place ?? "";
}

/** WhatsApp text for one day of the plan. */
export function dayShareText(tripName: string, title: string, items: PlanItem[], staying: PlanItem | null): string {
  const lines = [`*${tripName} — ${title}*`];
  for (const item of items) {
    const time = hhmm(item.start_time);
    const extra = keyDetails(item);
    lines.push(`${time ? `${time} ` : "• "}${item.title}${extra ? ` (${extra})` : ""}`);
  }
  if (items.length === 0) lines.push("Nothing planned yet.");
  if (staying) lines.push(`🏨 Staying at ${staying.title}${staying.from_place ? `, ${staying.from_place}` : ""}`);
  return lines.join("\n");
}
