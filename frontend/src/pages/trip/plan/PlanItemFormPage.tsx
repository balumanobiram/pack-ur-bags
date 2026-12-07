import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ExternalLink, Plus, Receipt, Trash2, X } from "lucide-react";
import { ApiError, api, jsonBody, type PlanDetails, type PlanItem, type PlanItemInput, type PlanRoom, type PlanType, type Trip } from "../../../api";
import { Avatar } from "../../../components/Avatar";
import { planKey, usePlan } from "../../../hooks/usePlan";
import { PLAN_STYLE, PLAN_TYPES, TRANSPORT, hhmm, mapsLink } from "../../../lib/plan";
import { ZONES, guessZone } from "../../../lib/timezones";
import { useTrip } from "../TripLayout";
import { expenseFromPlan } from "./PlanTab";

/** /plan/new (optionally ?day=YYYY-MM-DD&type=flight) and /plan/:itemId/edit */
export function PlanItemFormPage() {
  const trip = useTrip();
  const { itemId } = useParams();
  const [params] = useSearchParams();
  const plan = usePlan(trip.id);
  if (!itemId) {
    const type = params.get("type");
    return (
      <PlanItemForm
        trip={trip}
        defaultDay={params.get("day") ?? trip.start_date ?? ""}
        defaultType={PLAN_TYPES.includes(type as PlanType) ? (type as PlanType) : "activity"}
      />
    );
  }
  if (plan.isLoading) return <p className="text-stone-500">Loading…</p>;
  const item = plan.data?.find((i) => i.id === itemId);
  if (!item) return <p className="error-text">This plan item was not found. It may have been deleted.</p>;
  if (!item.can_edit) return <p className="error-text">Only the person who added this, the trip's creator or an admin can edit it.</p>;
  return <PlanItemForm key={item.id} trip={trip} item={item} defaultDay="" defaultType={item.type} />;
}

const TITLE_LABEL: Record<PlanType, string> = {
  activity: "What",
  flight: "Title (optional)",
  train: "Title (optional)",
  bus: "Title (optional)",
  cab: "Title (optional)",
  hotel: "Hotel name",
};

function PlanItemForm({ trip, item, defaultDay, defaultType }: { trip: Trip; item?: PlanItem; defaultDay: string; defaultType: PlanType }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const d = item?.details ?? {};
  const people = trip.members.filter((m) => m.active || d.travellers?.includes(m.id) || d.rooms?.some((r) => r.member_ids.includes(m.id)));

  const [type, setType] = useState<PlanType>(defaultType);
  const [title, setTitle] = useState(item?.title ?? "");
  const [day, setDay] = useState(item?.day ?? defaultDay);
  const [startTime, setStartTime] = useState(hhmm(item?.start_time ?? null));
  const [endTime, setEndTime] = useState(hhmm(item?.end_time ?? null));
  const [fromPlace, setFromPlace] = useState(item?.from_place ?? "");
  const [toPlace, setToPlace] = useState(item?.to_place ?? "");
  const [notes, setNotes] = useState(item?.notes ?? "");
  // journeys
  const [arrivalDate, setArrivalDate] = useState(d.arrival_date ?? "");
  const [number, setNumber] = useState(d.number ?? "");
  const [pnr, setPnr] = useState(d.pnr ?? "");
  const [seat, setSeat] = useState(d.seat ?? "");
  const [travellers, setTravellers] = useState<string[]>(d.travellers ?? []);
  // hotels
  const [checkOut, setCheckOut] = useState(d.check_out ?? "");
  const [phone, setPhone] = useState(d.phone ?? "");
  const [confirmation, setConfirmation] = useState(d.confirmation ?? "");
  const [rooms, setRooms] = useState<PlanRoom[]>(d.rooms ?? []);
  // "" = work it out from the place names
  const [timezone, setTimezone] = useState(d.timezone ?? "");

  const transport = TRANSPORT.includes(type);
  const hotel = type === "hotel";
  const back = `/trips/${trip.id}/plan`;

  const save = useMutation({
    mutationFn: (body: PlanItemInput) =>
      item
        ? api<PlanItem>(`/api/trips/${trip.id}/plan/${item.id}`, jsonBody("PUT", body))
        : api<PlanItem>(`/api/trips/${trip.id}/plan`, jsonBody("POST", body)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: planKey(trip.id) });
      navigate(back, { replace: true });
    },
  });
  const remove = useMutation({
    mutationFn: () => api<void>(`/api/trips/${trip.id}/plan/${item!.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: planKey(trip.id) });
      navigate(back, { replace: true });
    },
  });

  function autoTitle(): string {
    if (title.trim()) return title.trim();
    if (transport) {
      const route = fromPlace.trim() || toPlace.trim() ? `${fromPlace.trim() || "?"} → ${toPlace.trim() || "?"}` : "";
      return [PLAN_STYLE[type].label, route || number.trim()].filter(Boolean).join(" ");
    }
    return "";
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const details: PlanDetails = timezone ? { timezone } : {};
    const text = (value: string) => value.trim() || undefined;
    if (transport) {
      Object.assign(details, {
        number: text(number), pnr: text(pnr), seat: text(seat),
        arrival_date: arrivalDate || undefined,
        travellers: travellers.length ? travellers : undefined,
      });
    }
    if (hotel) {
      const cleanRooms = rooms.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), member_ids: r.member_ids }));
      Object.assign(details, {
        check_out: checkOut || undefined, phone: text(phone), confirmation: text(confirmation),
        rooms: cleanRooms.length ? cleanRooms : undefined,
      });
    }
    save.mutate({
      type,
      title: autoTitle(),
      day: day || null,
      start_time: startTime || null,
      end_time: endTime || null,
      from_place: fromPlace.trim() || null,
      to_place: transport ? toPlace.trim() || null : null,
      details,
      notes: notes.trim() || null,
    });
  }

  function toggle(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  const canSave = !!autoTitle() && !save.isPending;
  const guessed = guessZone(fromPlace, title);

  return (
    <form className="panel mx-auto max-w-2xl" onSubmit={submit}>
      <header className="flex items-center justify-between border-b border-stone-100 px-5 py-4 dark:border-stone-800">
        <h2 className="text-lg font-bold">{item ? "Edit plan item" : "Add to plan"}</h2>
        <Link to={back} className="icon-button" aria-label="Close"><X size={18} /></Link>
      </header>

      <div className="space-y-5 p-5">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {PLAN_TYPES.map((t) => {
            const Icon = PLAN_STYLE[t].icon;
            const active = type === t;
            return (
              <button
                key={t}
                type="button"
                aria-pressed={active}
                onClick={() => setType(t)}
                className={`flex flex-col items-center gap-1 rounded-2xl border px-1 py-2.5 text-xs font-semibold transition ${active ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200" : "border-stone-200 text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"}`}
              >
                <Icon size={20} /> {PLAN_STYLE[t].label}
              </button>
            );
          })}
        </div>

        {transport && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field-label">From<input className="field-input" maxLength={200} placeholder="Bengaluru (BLR)" value={fromPlace} onChange={(e) => setFromPlace(e.target.value)} /></label>
            <label className="field-label">To<input className="field-input" maxLength={200} placeholder="Goa (GOI)" value={toPlace} onChange={(e) => setToPlace(e.target.value)} /></label>
          </div>
        )}

        <label className="field-label">
          {TITLE_LABEL[type]}
          <input
            className="field-input"
            required={!transport}
            maxLength={200}
            placeholder={transport ? autoTitle() || `${PLAN_STYLE[type].label} to Goa` : hotel ? "Sea Breeze Resort" : "Sunset at Fort Aguada"}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        {type === "activity" && (
          <div className="grid grid-cols-2 gap-3">
            <label className="field-label">Day<input className="field-input" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
            <label className="field-label">Time<input className="field-input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
          </div>
        )}

        {transport && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">Departure date<input className="field-input" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
              <label className="field-label">Departure time<input className="field-input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
              <label className="field-label">Arrival date<input className="field-input" type="date" min={day || undefined} value={arrivalDate} onChange={(e) => setArrivalDate(e.target.value)} /></label>
              <label className="field-label">Arrival time<input className="field-input" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="field-label">{PLAN_STYLE[type].number}<input className="field-input" maxLength={50} placeholder={type === "flight" ? "6E 123" : type === "train" ? "12133" : ""} value={number} onChange={(e) => setNumber(e.target.value)} /></label>
              <label className="field-label">PNR / booking ref<input className="field-input font-mono" maxLength={100} value={pnr} onChange={(e) => setPnr(e.target.value)} /></label>
              <label className="field-label">Seat<input className="field-input" maxLength={100} placeholder="12A, 12B" value={seat} onChange={(e) => setSeat(e.target.value)} /></label>
            </div>
            <div>
              <p className="field-label mb-2">Who is travelling</p>
              <div className="flex flex-wrap gap-2">
                {people.map((m) => (
                  <button key={m.id} type="button" className={`chip flex items-center gap-2 py-1 pl-1 ${travellers.includes(m.id) ? "chip-active" : ""}`} onClick={() => setTravellers(toggle(travellers, m.id))}>
                    <Avatar name={m.name} color={m.color} size="sm" className="ring-0" /> {m.name}
                  </button>
                ))}
                <button type="button" className="chip" onClick={() => setTravellers(travellers.length === people.length ? [] : people.map((m) => m.id))}>
                  {travellers.length === people.length ? "None" : "Everyone"}
                </button>
              </div>
            </div>
          </>
        )}

        {hotel && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="field-label">Check-in<input className="field-input" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
              <label className="field-label">Check-out<input className="field-input" type="date" min={day || undefined} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} /></label>
              <label className="field-label">Check-in time<input className="field-input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
              <label className="field-label">Check-out time<input className="field-input" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field-label">Phone<input className="field-input" type="tel" maxLength={40} placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
              <label className="field-label">Confirmation number<input className="field-input font-mono" maxLength={100} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></label>
            </div>
            <div>
              <p className="field-label mb-2">Rooms</p>
              <div className="space-y-2">
                {rooms.map((room, index) => (
                  <div key={index} className="rounded-2xl bg-stone-50 p-3 dark:bg-stone-800/50">
                    <div className="flex gap-2">
                      <input
                        className="field-input py-2 text-sm"
                        maxLength={100}
                        placeholder="Room name, e.g. Deluxe 204"
                        value={room.name}
                        onChange={(e) => setRooms(rooms.map((r, i) => (i === index ? { ...r, name: e.target.value } : r)))}
                      />
                      <button type="button" className="icon-button h-10 w-10" aria-label="Remove room" onClick={() => setRooms(rooms.filter((_, i) => i !== index))}><X size={16} /></button>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {people.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className={`chip px-3 py-1 text-xs ${room.member_ids.includes(m.id) ? "chip-active" : ""}`}
                          onClick={() => setRooms(rooms.map((r, i) => (i === index ? { ...r, member_ids: toggle(r.member_ids, m.id) } : r)))}
                        >
                          {m.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <button type="button" className="soft-button" onClick={() => setRooms([...rooms, { name: "", member_ids: [] }])}><Plus size={15} /> Add room</button>
              </div>
            </div>
          </>
        )}

        {(type === "activity" || hotel) && (
          <label className="field-label">
            {hotel ? "Address" : "Place"}
            <input className="field-input" maxLength={200} placeholder={hotel ? "Calangute Beach Road, Goa" : "Fort Aguada, Goa"} value={fromPlace} onChange={(e) => setFromPlace(e.target.value)} />
            {fromPlace.trim() && (
              <a className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-brand-600 dark:text-brand-400" href={mapsLink(fromPlace.trim())} target="_blank" rel="noreferrer">
                <ExternalLink size={12} /> Open in Google Maps
              </a>
            )}
          </label>
        )}

        <label className="field-label">
          Time zone of these times
          <select className="field-input" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
            <option value="">
              Automatic{guessed ? ` — ${ZONES.find((z) => z.id === guessed)?.label ?? guessed}` : " (from the place)"}
            </option>
            {ZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}
          </select>
        </label>

        <label className="field-label">
          Notes and other booking details
          <textarea
            className="field-input min-h-28"
            maxLength={5000}
            placeholder="Paste anything from the booking email or SMS: baggage, terminal, meal, cancellation policy…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        {save.error && <p className="error-text" role="alert">{save.error instanceof ApiError ? save.error.message : "Could not save."}</p>}
        {remove.error && <p className="error-text" role="alert">{remove.error instanceof ApiError ? remove.error.message : "Could not delete."}</p>}

        <button className="primary-button w-full py-3.5 text-lg" disabled={!canSave}>
          {save.isPending ? "Saving…" : item ? "Save changes" : "Add to plan"}
        </button>
        {item && (
          <div className="flex flex-wrap gap-2">
            <Link className="soft-button" to={expenseFromPlan(trip.id, item)}><Receipt size={15} /> Add cost as expense</Link>
            <button
              type="button"
              className="danger-button ml-auto px-4 py-2 text-sm"
              disabled={remove.isPending}
              onClick={() => window.confirm(`Delete "${item.title}" from the plan?`) && remove.mutate()}
            >
              <Trash2 size={15} /> Delete
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
