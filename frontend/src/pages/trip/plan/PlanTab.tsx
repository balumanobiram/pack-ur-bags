import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { BedDouble, ChevronDown, ChevronUp, Copy, CalendarCheck, Clock, MapPin, Pencil, Phone, Plus, Printer, Receipt, Share2 } from "lucide-react";
import { api, jsonBody, type Member, type PlanItem, type Trip } from "../../../api";
import { planKey, usePlan } from "../../../hooks/usePlan";
import { todayIso } from "../../../lib/dates";
import {
  PLAN_CATEGORY,
  PLAN_STYLE,
  PlanIcon,
  TRANSPORT,
  dayHeading,
  dayShareText,
  dayNumber,
  hhmm,
  hotelFor,
  keyDetails,
  mapsLink,
  nextDeparture,
  planDays,
  timeLeft,
} from "../../../lib/plan";
import { inHomeZone, itemZones, zoneShort } from "../../../lib/timezones";
import { useTrip } from "../TripLayout";

/** Link to the Add expense sheet, pre-filled from a plan item. */
export function expenseFromPlan(tripId: string, item: PlanItem): string {
  const params = new URLSearchParams({ description: item.title, category: PLAN_CATEGORY[item.type] });
  if (item.day) params.set("date", item.day);
  return `/trips/${tripId}/expenses/new?${params.toString()}`;
}

export function PlanTab() {
  const trip = useTrip();
  const plan = usePlan(trip.id);
  const [open, setOpen] = useState<string | null>(null);
  // Show India time next to local times (remembered on this device).
  const [showIst, setShowIst] = useState(() => localStorage.getItem("tripsplit:showIst") === "1");
  const queryClient = useQueryClient();
  const reorder = useMutation({
    mutationFn: (itemIds: string[]) => api<PlanItem[]>(`/api/trips/${trip.id}/plan/order`, jsonBody("PATCH", { item_ids: itemIds })),
    onSuccess: (items) => queryClient.setQueryData(planKey(trip.id), items),
  });

  if (plan.isLoading) return <p className="text-stone-500">Loading the plan…</p>;
  if (plan.isError || !plan.data) return <p className="error-text">Could not load the plan. Please try again.</p>;

  const items = plan.data;
  const today = todayIso();
  const days = planDays(trip.start_date, trip.end_date, items);
  const undated = items.filter((i) => !i.day);
  const members = new Map(trip.members.map((m) => [m.id, m]));

  function move(dayItems: PlanItem[], index: number, by: -1 | 1) {
    const ids = dayItems.map((i) => i.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    reorder.mutate(ids);
  }

  function section(key: string, title: string, subtitle: string | null, dayItems: PlanItem[], day: string | null) {
    const staying = day ? hotelFor(items, day) : null;
    const checkingOut = day ? items.filter((i) => i.type === "hotel" && i.details.check_out === day) : [];
    return (
      <section key={key} id={`day-${key}`} className="scroll-mt-24">
        <div className="mb-2 flex items-baseline justify-between px-1">
          <h3 className={`font-bold ${day === today ? "text-brand-600 dark:text-brand-400" : ""}`}>
            {title}
            {subtitle && <span className="ml-2 text-sm font-medium text-stone-500 dark:text-stone-400">{subtitle}</span>}
            {day === today && <span className="ml-2 rounded-full bg-brand-500 px-2 py-0.5 text-xs font-bold text-white">Today</span>}
          </h3>
          <span className="flex items-center gap-1">
            <a
              className="grid h-10 w-10 place-items-center rounded-xl text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10"
              href={`https://wa.me/?text=${encodeURIComponent(dayShareText(trip.name, subtitle ? `${title} · ${subtitle}` : title, dayItems, staying))}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`Share ${title} on WhatsApp`}
              title="Share this day on WhatsApp"
            >
              <Share2 size={17} />
            </a>
            <Link className="grid h-10 place-items-center px-2 text-sm font-semibold text-brand-600 dark:text-brand-400" to={day ? `new?day=${day}` : "new"}>+ Add</Link>
          </span>
        </div>
        <div className="panel overflow-hidden">
          {dayItems.length === 0 && checkingOut.length === 0 && !(staying && staying.day !== day) && (
            <p className="px-4 py-3 text-sm text-stone-400">Nothing planned yet.</p>
          )}
          {checkingOut.map((h) => (
            <p key={`out-${h.id}`} className="flex items-center gap-2 border-b border-stone-100 px-4 py-2 text-sm text-stone-500 dark:border-stone-800 dark:text-stone-400">
              <BedDouble size={15} /> Check out of {h.title}{h.end_time ? ` by ${hhmm(h.end_time)}` : ""}
            </p>
          ))}
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {dayItems.map((item, index) => (
              <PlanRow
                key={item.id}
                trip={trip}
                item={item}
                members={members}
                open={open === item.id}
                onToggle={() => setOpen(open === item.id ? null : item.id)}
                onUp={index > 0 ? () => move(dayItems, index, -1) : undefined}
                onDown={index < dayItems.length - 1 ? () => move(dayItems, index, 1) : undefined}
                busy={reorder.isPending}
                showIst={showIst}
              />
            ))}
          </ul>
          {staying && staying.day !== day && (
            <p className="flex items-center gap-2 border-t border-stone-100 px-4 py-2 text-sm text-stone-500 dark:border-stone-800 dark:text-stone-400">
              <BedDouble size={15} /> Staying at {staying.title}
            </p>
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5 pb-16">
      <NextUp items={items} />

      <div className="flex flex-wrap items-center gap-2">
        {days.includes(today) && (
          <button
            className="soft-button"
            onClick={() => document.getElementById(`day-${today}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            <CalendarCheck size={16} /> Today
          </button>
        )}
        <button
          className={`chip flex items-center gap-1.5 ${showIst ? "chip-active" : ""}`}
          aria-pressed={showIst}
          onClick={() => {
            localStorage.setItem("tripsplit:showIst", showIst ? "0" : "1");
            setShowIst(!showIst);
          }}
        >
          <Clock size={15} /> Show IST
        </button>
        {items.length > 0 && (
          <Link className="chip ml-auto flex items-center gap-1.5" to={`/trips/${trip.id}/print`}>
            <Printer size={15} /> Print / PDF
          </Link>
        )}
      </div>

      {items.length === 0 && days.length === 0 ? (
        <div className="panel p-10 text-center">
          <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-3xl bg-brand-50 text-2xl dark:bg-brand-500/15">🗺️</div>
          <h2 className="section-title">Nothing planned yet</h2>
          <p className="section-subtitle">Add flights, hotels and things to do. Set trip dates to get a day-by-day plan.</p>
          <Link className="primary-button mt-5" to="new"><Plus size={18} /> Add to plan</Link>
        </div>
      ) : (
        <>
          {days.map((day) => {
            const n = dayNumber(trip.start_date, day);
            const inTrip = n !== null && (!trip.end_date || day <= trip.end_date);
            return section(day, inTrip ? `Day ${n}` : dayHeading(day), inTrip ? dayHeading(day) : null, items.filter((i) => i.day === day), day);
          })}
          {undated.length > 0 && section("undated", "No date yet", null, undated, null)}
        </>
      )}

      {reorder.error && <p className="error-text">Could not save the new order.</p>}

      <Link to="new" className="primary-button fixed bottom-24 right-4 z-20 py-3.5 pl-4 pr-5 lg:bottom-8 lg:right-8" aria-label="Add to plan">
        <Plus size={20} /> Add to plan
      </Link>
    </div>
  );
}

function NextUp({ items }: { items: PlanItem[] }) {
  const next = nextDeparture(items);
  const hotel = hotelFor(items, todayIso());
  if (!next && !hotel) return null;
  return (
    <section className="panel grid gap-3 p-4 sm:grid-cols-2">
      {next && (
        <div className="flex items-center gap-3">
          <PlanIcon type={next.item.type} />
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-600 dark:text-brand-400">Next up · {timeLeft(next.at)}</p>
            <p className="truncate font-semibold">{next.item.title}</p>
            <p className="truncate text-sm text-stone-500 dark:text-stone-400">
              {dayHeading(next.item.day!)}, {hhmm(next.item.start_time)}
              {next.item.details.pnr ? ` · PNR ${next.item.details.pnr}` : ""}
            </p>
          </div>
        </div>
      )}
      {hotel && (
        <div className="flex items-center gap-3">
          <PlanIcon type="hotel" />
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-violet-600 dark:text-violet-300">Tonight's hotel</p>
            <p className="truncate font-semibold">{hotel.title}</p>
            {hotel.from_place && (
              <a className="block truncate text-sm text-stone-500 underline-offset-2 hover:underline dark:text-stone-400" href={mapsLink(hotel.from_place)} target="_blank" rel="noreferrer">
                {hotel.from_place}
              </a>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-600 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          window.prompt("Copy this:", text);
        }
      }}
    >
      <Copy size={12} /> {copied ? "Copied" : "Copy"}
    </button>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 text-sm">
      <dt className="w-24 shrink-0 text-stone-500 dark:text-stone-400">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{children}</dd>
    </div>
  );
}

interface PlanRowProps {
  trip: Trip;
  item: PlanItem;
  members: Map<string, Member>;
  open: boolean;
  onToggle: () => void;
  onUp?: () => void;
  onDown?: () => void;
  busy: boolean;
  showIst: boolean;
}

function PlanRow({ trip, item, members, open, onToggle, onUp, onDown, busy, showIst }: PlanRowProps) {
  const zones = itemZones(item);
  /** " · 07:00 IST" when the IST switch is on. */
  const ist = (day: string | null | undefined, time: string | null, zone: string | null) => {
    const shown = showIst ? inHomeZone(day ?? null, time, zone) : null;
    return shown ? ` · ${shown}` : "";
  };
  const d = item.details;
  const names = (ids?: string[] | null) => (ids ?? []).map((id) => members.get(id)?.name ?? "?").join(", ");
  const transport = TRANSPORT.includes(item.type);
  const summary = keyDetails(item);
  const time = hhmm(item.start_time);

  return (
    <li>
      <div className="flex items-center gap-3 p-3.5">
        <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={onToggle} aria-expanded={open}>
          <PlanIcon type={item.type} />
          <span className="w-12 shrink-0 text-sm font-bold leading-tight text-stone-500 dark:text-stone-400">
            {time || "—"}
            {time && zones.start && (
              <span className="block text-[10px] font-semibold text-stone-400">
                {showIst ? (inHomeZone(item.day, item.start_time, zones.start) ?? zoneShort(zones.start)) : zoneShort(zones.start)}
              </span>
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{item.title}</span>
            {summary && <span className="block truncate text-sm text-stone-500 dark:text-stone-400">{summary}</span>}
          </span>
        </button>
        <span className="flex shrink-0">
          <button className="grid h-10 w-9 place-items-center rounded-xl text-stone-400 hover:bg-stone-100 hover:text-ink disabled:opacity-25 dark:hover:bg-stone-800" onClick={onUp} disabled={!onUp || busy} aria-label={`Move ${item.title} up`}>
            <ChevronUp size={18} />
          </button>
          <button className="grid h-10 w-9 place-items-center rounded-xl text-stone-400 hover:bg-stone-100 hover:text-ink disabled:opacity-25 dark:hover:bg-stone-800" onClick={onDown} disabled={!onDown || busy} aria-label={`Move ${item.title} down`}>
            <ChevronDown size={18} />
          </button>
        </span>
      </div>

      {open && (
        <div className="space-y-3 border-t border-stone-100 bg-stone-50/60 px-4 py-3 dark:border-stone-800 dark:bg-stone-800/30">
          <dl className="space-y-1.5">
            {transport && (
              <>
                {(item.from_place || item.to_place) && <Row label="Route">{item.from_place ?? "?"} → {item.to_place ?? "?"}</Row>}
                {item.day && <Row label="Departs">{dayHeading(item.day)}{item.start_time ? `, ${hhmm(item.start_time)}${zones.start ? ` ${zoneShort(zones.start)}` : ""}${ist(item.day, item.start_time, zones.start)}` : ""}</Row>}
                {(d.arrival_date || item.end_time) && (
                  <Row label="Arrives">{d.arrival_date ? dayHeading(d.arrival_date) : item.day ? dayHeading(item.day) : ""}{item.end_time ? `, ${hhmm(item.end_time)}${zones.end ? ` ${zoneShort(zones.end)}` : ""}${ist(d.arrival_date ?? item.day, item.end_time, zones.end)}` : ""}</Row>
                )}
                {d.number && <Row label={PLAN_STYLE[item.type].number}>{d.number}</Row>}
                {d.pnr && <Row label="PNR / ref"><span className="mr-2 font-mono font-semibold">{d.pnr}</span><CopyButton text={d.pnr} /></Row>}
                {d.seat && <Row label="Seat">{d.seat}</Row>}
                {d.travellers && d.travellers.length > 0 && <Row label="Travelling">{names(d.travellers)}</Row>}
              </>
            )}
            {item.type === "hotel" && (
              <>
                {item.from_place && (
                  <Row label="Address"><a className="text-brand-600 underline-offset-2 hover:underline dark:text-brand-400" href={mapsLink(item.from_place)} target="_blank" rel="noreferrer">{item.from_place}</a></Row>
                )}
                {item.day && <Row label="Check-in">{dayHeading(item.day)}{item.start_time ? `, ${hhmm(item.start_time)}` : ""}</Row>}
                {d.check_out && <Row label="Check-out">{dayHeading(d.check_out)}{item.end_time ? `, ${hhmm(item.end_time)}` : ""}</Row>}
                {d.phone && <Row label="Phone"><a className="inline-flex items-center gap-1 font-semibold text-brand-600 dark:text-brand-400" href={`tel:${d.phone.replace(/[^\d+]/g, "")}`}><Phone size={13} /> {d.phone}</a></Row>}
                {d.confirmation && <Row label="Confirmation"><span className="mr-2 font-mono font-semibold">{d.confirmation}</span><CopyButton text={d.confirmation} /></Row>}
                {d.rooms && d.rooms.length > 0 && (
                  <Row label="Rooms">
                    <ul className="space-y-0.5">{d.rooms.map((r, i) => <li key={i}><span className="font-semibold">{r.name}</span>{r.member_ids.length > 0 && ` — ${names(r.member_ids)}`}</li>)}</ul>
                  </Row>
                )}
              </>
            )}
            {item.type === "activity" && (
              <>
                {(item.start_time || item.end_time) && <Row label="Time">{hhmm(item.start_time)}{item.end_time ? ` – ${hhmm(item.end_time)}` : ""}{zones.start ? ` ${zoneShort(zones.start)}` : ""}{ist(item.day, item.start_time, zones.start)}</Row>}
                {item.from_place && (
                  <Row label="Place"><a className="inline-flex items-center gap-1 text-brand-600 underline-offset-2 hover:underline dark:text-brand-400" href={mapsLink(item.from_place)} target="_blank" rel="noreferrer"><MapPin size={13} /> {item.from_place}</a></Row>
                )}
              </>
            )}
          </dl>
          {item.notes && <p className="whitespace-pre-wrap rounded-2xl bg-white p-3 text-sm dark:bg-stone-900">{item.notes}</p>}
          <div className="flex flex-wrap gap-2">
            {item.can_edit && <Link className="secondary-button px-4 py-2 text-sm" to={`${item.id}/edit`}><Pencil size={15} /> Edit</Link>}
            <Link className="soft-button" to={expenseFromPlan(trip.id, item)}><Receipt size={15} /> Add cost as expense</Link>
          </div>
        </div>
      )}
    </li>
  );
}
