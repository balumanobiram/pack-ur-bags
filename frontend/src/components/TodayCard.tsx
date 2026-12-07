import { Link } from "react-router-dom";
import { BedDouble, Sun } from "lucide-react";
import type { Trip } from "../api";
import { useExpenses } from "../hooks/useExpenses";
import { usePlan } from "../hooks/usePlan";
import { countdown, todayIso } from "../lib/dates";
import { formatMoney } from "../lib/money";
import { PlanIcon, hhmm, hotelFor, mapsLink, nextDeparture, timeLeft } from "../lib/plan";
import { itemZones, zoneShort } from "../lib/timezones";

/** Shown at the top of the Overview while the trip is on: today's plan, next departure, tonight's hotel, today's spend. */
export function TodayCard({ trip }: { trip: Trip }) {
  const today = todayIso();
  const ongoing = !!trip.start_date && trip.start_date <= today && (trip.end_date ? today <= trip.end_date : today === trip.start_date);
  const plan = usePlan(trip.id);
  const expenses = useExpenses(trip.id);
  if (!ongoing) return null;

  const items = plan.data ?? [];
  const todays = items.filter((i) => i.day === today);
  const next = nextDeparture(items);
  const hotel = hotelFor(items, today);
  const spentToday = (expenses.data ?? []).filter((e) => e.spent_on === today);
  const groupToday = spentToday.reduce((sum, e) => sum + e.base_amount, 0);
  const mineToday = spentToday.reduce((sum, e) => sum + e.my_share_base, 0);
  const label = countdown(trip.start_date, trip.end_date) ?? "Today";

  return (
    <section className="panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-brand-500 to-brand-400 px-5 py-3 text-white">
        <p className="flex items-center gap-2 font-bold"><Sun size={18} /> Today · {label}</p>
        <Link className="text-sm font-semibold text-white/90 underline-offset-2 hover:underline" to="plan">Full plan →</Link>
      </div>
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">On the plan</p>
          {plan.isLoading ? (
            <p className="text-sm text-stone-500">Loading…</p>
          ) : todays.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">Nothing planned today. <Link className="font-semibold text-brand-600 dark:text-brand-400" to={`plan/new?day=${today}`}>Add something</Link></p>
          ) : (
            <ul className="space-y-1.5">
              {todays.slice(0, 6).map((item) => {
                const zone = itemZones(item).start;
                return (
                  <li key={item.id} className="flex items-center gap-2 text-sm">
                    <PlanIcon type={item.type} size="sm" />
                    <span className="w-16 shrink-0 font-semibold text-stone-500">{hhmm(item.start_time) || "—"}{item.start_time && zone ? <span className="ml-1 text-[10px]">{zoneShort(zone)}</span> : null}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">{item.title}</span>
                  </li>
                );
              })}
              {todays.length > 6 && <li className="text-xs text-stone-500">+{todays.length - 6} more</li>}
            </ul>
          )}
        </div>
        <div className="space-y-3">
          {next && (
            <div className="flex items-center gap-3 rounded-2xl bg-stone-50 p-3 dark:bg-stone-800/60">
              <PlanIcon type={next.item.type} size="sm" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-brand-600 dark:text-brand-400">Next departure · {timeLeft(next.at)}</p>
                <p className="truncate text-sm font-semibold">{next.item.title}</p>
              </div>
            </div>
          )}
          {hotel && (
            <div className="flex items-center gap-3 rounded-2xl bg-stone-50 p-3 dark:bg-stone-800/60">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"><BedDouble size={17} /></span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-violet-600 dark:text-violet-300">Tonight's hotel</p>
                <p className="truncate text-sm font-semibold">{hotel.title}</p>
                {hotel.from_place && <a className="block truncate text-xs text-stone-500 underline-offset-2 hover:underline" href={mapsLink(hotel.from_place)} target="_blank" rel="noreferrer">{hotel.from_place}</a>}
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div className="stat-tile bg-brand-50 dark:bg-brand-500/10">
              <p className="stat-label">Spent today</p>
              <p className="stat-value truncate text-base">{formatMoney(groupToday, trip.base_currency)}</p>
            </div>
            <div className="stat-tile bg-sky-50 dark:bg-sky-500/10">
              <p className="stat-label">Your part</p>
              <p className="stat-value truncate text-base">{formatMoney(mineToday, trip.base_currency)}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
