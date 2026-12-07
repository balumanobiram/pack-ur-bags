// Time zones for plan items. Plan times are local wall-clock times ("09:30" in Hanoi). The zone
// comes from details.timezone when set, otherwise it is guessed from the place names.
import type { PlanItem } from "../api";

export const HOME_ZONE = "Asia/Kolkata";

export const ZONES: { id: string; short: string; label: string }[] = [
  { id: "Asia/Kolkata", short: "IST", label: "India (IST)" },
  { id: "Asia/Singapore", short: "SGT", label: "Singapore (SGT)" },
  { id: "Asia/Ho_Chi_Minh", short: "ICT", label: "Vietnam (ICT)" },
  { id: "Asia/Bangkok", short: "ICT", label: "Thailand (ICT)" },
  { id: "Asia/Kuala_Lumpur", short: "MYT", label: "Malaysia (MYT)" },
  { id: "Asia/Makassar", short: "WITA", label: "Bali (WITA)" },
  { id: "Asia/Jakarta", short: "WIB", label: "Jakarta (WIB)" },
  { id: "Asia/Colombo", short: "SLST", label: "Sri Lanka" },
  { id: "Asia/Kathmandu", short: "NPT", label: "Nepal (NPT)" },
  { id: "Asia/Dubai", short: "GST", label: "UAE (GST)" },
  { id: "Asia/Tokyo", short: "JST", label: "Japan (JST)" },
  { id: "Europe/London", short: "UK", label: "UK" },
];

const HINTS: [RegExp, string][] = [
  [/singapore|changi|\bSIN\b|sentosa|marina bay|merlion/i, "Asia/Singapore"],
  [/vietnam|ha ?noi|\bHAN\b|sa ?pa|fansipan|ha ?long|da ?nang|\bDAD\b|hoi an|ho chi minh|saigon|\bHCMC\b|\bSGN\b|ba ?na hills|cu chi|phu quoc|nha trang|\bhue\b|ninh binh|mekong/i, "Asia/Ho_Chi_Minh"],
  [/india|chennai|\bMAA\b|mumbai|\bBOM\b|delhi|\bDEL\b|bengaluru|bangalore|\bBLR\b|\bgoa\b|\bGOI\b|kolkata|\bCCU\b|hyderabad|\bHYD\b|kochi|\bCOK\b|jaipur|pune/i, "Asia/Kolkata"],
  [/thailand|bangkok|\bBKK\b|phuket|chiang mai|krabi|pattaya/i, "Asia/Bangkok"],
  [/malaysia|kuala lumpur|\bKUL\b|langkawi|penang/i, "Asia/Kuala_Lumpur"],
  [/bali|\bDPS\b|ubud|lombok/i, "Asia/Makassar"],
  [/jakarta|\bCGK\b/i, "Asia/Jakarta"],
  [/sri lanka|colombo|\bCMB\b/i, "Asia/Colombo"],
  [/nepal|kathmandu|\bKTM\b|pokhara/i, "Asia/Kathmandu"],
  [/dubai|\bDXB\b|abu dhabi/i, "Asia/Dubai"],
  [/japan|tokyo|osaka|kyoto/i, "Asia/Tokyo"],
  [/london|\bLHR\b|united kingdom|\bUK\b/i, "Europe/London"],
];

export function guessZone(...texts: (string | null | undefined)[]): string | null {
  for (const text of texts) {
    if (!text) continue;
    for (const [pattern, zone] of HINTS) if (pattern.test(text)) return zone;
  }
  return null;
}

const TRANSPORT = new Set(["flight", "train", "bus", "cab"]);

/** Zone of the start time (departure / check-in) and of the end time (arrival / check-out). */
export function itemZones(item: PlanItem): { start: string | null; end: string | null } {
  const set = item.details.timezone ?? null;
  if (TRANSPORT.has(item.type)) {
    const start = set ?? guessZone(item.from_place, item.title);
    return { start, end: guessZone(item.to_place) ?? start };
  }
  const zone = set ?? guessZone(item.from_place, item.title);
  return { start: zone, end: zone };
}

export function zoneShort(zone: string): string {
  return ZONES.find((z) => z.id === zone)?.short ?? zone.split("/").pop()!.replace(/_/g, " ");
}

/** Minutes the zone is ahead of UTC at that moment. */
function offsetMinutes(zone: string, utcMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((asUtc - Math.floor(utcMs / 60_000) * 60_000) / 60_000);
}

/** "2027-03-14" + "09:30" in Asia/Ho_Chi_Minh → the real moment (Date). */
export function wallToDate(day: string, time: string, zone: string | null): Date {
  const [y, m, d] = day.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  if (!zone) return new Date(y, m - 1, d, h, min); // unknown zone: use this device's
  const guess = Date.UTC(y, m - 1, d, h, min);
  const first = guess - offsetMinutes(zone, guess) * 60_000;
  return new Date(guess - offsetMinutes(zone, first) * 60_000);
}

/** "07:00" (and "−1d"/"+1d" when the date differs) for a moment shown in another zone. */
export function timeIn(moment: Date, zone: string, sameDayAs?: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(moment);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const time = `${get("hour")}:${get("minute")}`;
  if (!sameDayAs) return time;
  const day = `${get("year")}-${get("month")}-${get("day")}`;
  return day === sameDayAs ? time : `${time} ${day > sameDayAs ? "+1d" : "−1d"}`;
}

/** "07:00 IST" for a plan time, or null when the zone is unknown or already IST. */
export function inHomeZone(day: string | null, time: string | null, zone: string | null): string | null {
  if (!day || !time || !zone || zone === HOME_ZONE) return null;
  return `${timeIn(wallToDate(day, time, zone), HOME_ZONE, day)} IST`;
}
