import { Link } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import type { PlanItem } from "../../api";
import { usePlan } from "../../hooks/usePlan";
import { formatDateRange } from "../../lib/dates";
import { PLAN_STYLE, TRANSPORT, dayHeading, dayNumber, hhmm, hotelFor, planDays } from "../../lib/plan";
import { itemZones, zoneShort } from "../../lib/timezones";
import { useTrip } from "./TripLayout";

/** A clean, printable itinerary: use the browser's Print → "Save as PDF" to keep it offline. */
export function PrintPage() {
  const trip = useTrip();
  const plan = usePlan(trip.id);
  const items = plan.data ?? [];
  const days = planDays(trip.start_date, trip.end_date, items);
  const undated = items.filter((i) => !i.day);
  const names = new Map(trip.members.map((m) => [m.id, m.name]));

  return (
    <article className="mx-auto max-w-3xl print:max-w-none">
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Link className="inline-flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-ink dark:text-stone-400" to={`/trips/${trip.id}/plan`}>
          <ArrowLeft size={16} /> Plan
        </Link>
        <button className="primary-button" onClick={() => window.print()}><Printer size={17} /> Print / Save as PDF</button>
      </div>
      <p className="mb-4 text-sm text-stone-500 print:hidden">Tip: in the print dialog choose <b>Save as PDF</b> to keep the itinerary on your phone for times with no internet.</p>

      <header className="mb-6 border-b border-stone-300 pb-4">
        <h1 className="text-3xl font-extrabold">{trip.name}</h1>
        <p className="text-stone-600">{[trip.destination, formatDateRange(trip.start_date, trip.end_date)].filter(Boolean).join(" · ")}</p>
        <p className="mt-1 text-sm text-stone-600">Travellers: {trip.members.filter((m) => m.active).map((m) => m.name).join(", ")}</p>
      </header>

      {plan.isLoading ? (
        <p>Loading the plan…</p>
      ) : plan.isError ? (
        <p className="error-text">Could not load the plan. Please try again.</p>
      ) : items.length === 0 ? (
        <p>Nothing in the plan yet.</p>
      ) : (
        <>
          {days.map((day) => {
            const dayItems = items.filter((i) => i.day === day);
            const staying = hotelFor(items, day);
            const n = dayNumber(trip.start_date, day);
            return (
              <section key={day} className="mb-5 break-inside-avoid">
                <h2 className="mb-1 border-b border-stone-200 pb-1 text-lg font-bold">
                  {n && (!trip.end_date || day <= trip.end_date) ? `Day ${n} · ` : ""}{dayHeading(day)}
                </h2>
                {dayItems.length === 0 && !staying ? <p className="text-sm text-stone-500">Free day.</p> : null}
                <ul className="space-y-2">{dayItems.map((item) => <PrintItem key={item.id} item={item} names={names} />)}</ul>
                {staying && staying.day !== day && <p className="mt-1 text-sm text-stone-600">🏨 Staying at {staying.title}{staying.from_place ? `, ${staying.from_place}` : ""}</p>}
              </section>
            );
          })}
          {undated.length > 0 && (
            <section className="mb-5 break-inside-avoid">
              <h2 className="mb-1 border-b border-stone-200 pb-1 text-lg font-bold">No date yet</h2>
              <ul className="space-y-2">{undated.map((item) => <PrintItem key={item.id} item={item} names={names} />)}</ul>
            </section>
          )}
        </>
      )}
      <p className="mt-8 text-xs text-stone-400">Printed from Pack ur Bags · {new Date().toLocaleString("en-IN")}</p>
    </article>
  );
}

function PrintItem({ item, names }: { item: PlanItem; names: Map<string, string> }) {
  const d = item.details;
  const zones = itemZones(item);
  const time = hhmm(item.start_time);
  const lines: string[] = [];
  if (TRANSPORT.includes(item.type)) {
    if (item.from_place || item.to_place) lines.push(`${item.from_place ?? "?"} → ${item.to_place ?? "?"}`);
    if (item.end_time || d.arrival_date) lines.push(`Arrives ${d.arrival_date ? dayHeading(d.arrival_date) + " " : ""}${hhmm(item.end_time)}${zones.end ? ` ${zoneShort(zones.end)}` : ""}`);
    const ids = [d.number, d.pnr ? `PNR ${d.pnr}` : null, d.seat ? `Seat ${d.seat}` : null].filter(Boolean);
    if (ids.length) lines.push(ids.join(" · "));
    if (d.travellers?.length) lines.push(`Travelling: ${d.travellers.map((id) => names.get(id) ?? "?").join(", ")}`);
  } else if (item.type === "hotel") {
    if (item.from_place) lines.push(item.from_place);
    if (d.check_out) lines.push(`Check-out ${dayHeading(d.check_out)}${item.end_time ? ` ${hhmm(item.end_time)}` : ""}`);
    const ids = [d.phone ? `Phone ${d.phone}` : null, d.confirmation ? `Confirmation ${d.confirmation}` : null].filter(Boolean);
    if (ids.length) lines.push(ids.join(" · "));
    for (const room of d.rooms ?? []) lines.push(`${room.name}: ${room.member_ids.map((id) => names.get(id) ?? "?").join(", ")}`);
  } else if (item.from_place) {
    lines.push(item.from_place);
  }
  return (
    <li className="flex gap-3 text-sm">
      <span className="w-20 shrink-0 font-semibold">{time || "—"}{time && zones.start ? ` ${zoneShort(zones.start)}` : ""}</span>
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{PLAN_STYLE[item.type].label}: {item.title}</span>
        {lines.map((line, i) => <span key={i} className="block text-stone-600">{line}</span>)}
        {item.notes && <span className="block whitespace-pre-wrap text-stone-500">{item.notes}</span>}
      </span>
    </li>
  );
}
