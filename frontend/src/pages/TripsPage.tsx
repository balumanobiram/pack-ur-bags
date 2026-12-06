import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import type { Trip } from "../api";
import { AvatarStack } from "../components/Avatar";
import { DateBadge, TripCover } from "../components/TripCover";
import { useAuth } from "../hooks/useAuth";
import { tripsQuery } from "../hooks/useTrips";
import { formatDateRange, greeting, todayIso } from "../lib/dates";
import { formatMoney } from "../lib/money";

/** Upcoming/ongoing trips soonest first (undated last); past and archived keep the API's newest-first order. */
function splitTrips(trips: Trip[]) {
  const today = todayIso();
  const active = trips.filter((trip) => !trip.archived);
  const isPast = (trip: Trip) => (trip.end_date ?? trip.start_date ?? "9999") < today;
  const upcoming = active
    .filter((trip) => !isPast(trip))
    .sort((a, b) => (a.start_date ?? "9999").localeCompare(b.start_date ?? "9999"));
  return { upcoming, past: active.filter(isPast), archived: trips.filter((trip) => trip.archived) };
}

function activeMembers(trip: Trip) {
  return trip.members.filter((m) => m.active);
}

export function TripsPage() {
  const user = useAuth().data!;
  const [allTrips, setAllTrips] = useState(false);
  const trips = useQuery(tripsQuery(user.is_admin && allTrips));
  const firstName = user.name.split(/\s+/)[0];
  const groups = trips.data ? splitTrips(trips.data) : null;

  return (
    <div className="space-y-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-4xl">
            {greeting()}, {firstName} <span className="inline-block origin-bottom-right">👋</span>
          </h1>
          <p className="mt-2 text-stone-500 sm:text-lg dark:text-stone-400">Plan your trips and split costs together</p>
        </div>
        <Link className="primary-button shrink-0 lg:hidden" to="/trips/new" aria-label="New trip">
          <Plus size={18} /> <span className="hidden sm:inline">New Trip</span>
        </Link>
      </header>

      {user.is_admin && (
        <div className="flex gap-2" role="tablist">
          <button role="tab" aria-selected={!allTrips} className={`chip ${!allTrips ? "chip-active" : ""}`} onClick={() => setAllTrips(false)}>My trips</button>
          <button role="tab" aria-selected={allTrips} className={`chip ${allTrips ? "chip-active" : ""}`} onClick={() => setAllTrips(true)}>All trips</button>
        </div>
      )}

      {trips.isLoading ? (
        <p className="text-stone-500">Loading trips…</p>
      ) : trips.isError || !groups ? (
        <p className="error-text">Could not load trips. Please try again.</p>
      ) : trips.data!.length === 0 ? (
        <EmptyState allTrips={allTrips} />
      ) : (
        <>
          {groups.upcoming.length > 0 && (
            <TripSection title="Upcoming Trips" subtitle="Remember your upcoming trips!" trips={groups.upcoming} highlightFirst />
          )}
          {groups.past.length > 0 && (
            <TripSection title="Past Trips" subtitle="Settle up and archive them when you're done." trips={groups.past} />
          )}
          {groups.archived.length > 0 && (
            <TripSection title="Archived" subtitle="Finished and put away — open one any time." trips={groups.archived} />
          )}
        </>
      )}
    </div>
  );
}

function TripSection({ title, subtitle, trips, highlightFirst = false }: { title: string; subtitle: string; trips: Trip[]; highlightFirst?: boolean }) {
  return (
    <section>
      <h2 className="section-title">{title}</h2>
      <p className="section-subtitle mb-5">{subtitle}</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {trips.map((trip, index) => (
          <TripCard key={trip.id} trip={trip} highlight={highlightFirst && index === 0} />
        ))}
      </div>
    </section>
  );
}

function TripCard({ trip, highlight }: { trip: Trip; highlight: boolean }) {
  const dates = formatDateRange(trip.start_date, trip.end_date);
  return (
    <Link
      to={`/trips/${trip.id}`}
      className={`panel group block p-5 transition hover:-translate-y-0.5 hover:shadow-lg ${highlight ? "shadow-lg" : ""}`}
    >
      <div className="flex items-start justify-between gap-3">
        <TripCover trip={trip} size="lg" />
        <DateBadge trip={trip} highlight={highlight} />
      </div>
      <h3 className="mt-5 truncate text-lg font-bold group-hover:text-brand-600 dark:group-hover:text-brand-400">{trip.name}</h3>
      <p className="truncate text-stone-500 dark:text-stone-400">{[trip.destination, dates].filter(Boolean).join(" · ") || "No destination or dates yet"}</p>
      <p className="mt-1 truncate text-sm text-stone-400 dark:text-stone-500">{activeMembers(trip).map((m) => m.name).join(", ")}</p>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-stone-100 pt-4 dark:border-stone-800">
        <p className="text-sm text-stone-500 dark:text-stone-400">
          {trip.budget != null ? (
            <>Budget: <span className="font-bold text-ink dark:text-white">{formatMoney(trip.budget, trip.base_currency)}</span></>
          ) : (
            <>{trip.base_currency} · no budget</>
          )}
        </p>
        <AvatarStack people={activeMembers(trip)} />
      </div>
    </Link>
  );
}

function EmptyState({ allTrips }: { allTrips: boolean }) {
  return (
    <div className="panel p-8 text-center sm:p-12">
      <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-3xl bg-brand-50 text-3xl dark:bg-brand-500/15">✈️</div>
      {allTrips ? (
        <p className="text-stone-500 dark:text-stone-400">Nobody has created a trip yet.</p>
      ) : (
        <>
          <h2 className="section-title">No trips yet</h2>
          <p className="section-subtitle">Create the first trip and add your friends to it.</p>
          <Link className="primary-button mt-6" to="/trips/new"><Plus size={18} /> New Trip</Link>
        </>
      )}
    </div>
  );
}
