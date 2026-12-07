import { useQuery } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, Home, MoreHorizontal, Receipt, Scale } from "lucide-react";
import { ApiError, api, type Trip } from "../../api";
import { TripCover } from "../../components/TripCover";
import { formatDateRange } from "../../lib/dates";

const TABS = [
  { to: "", label: "Overview", icon: Home, end: true },
  { to: "expenses", label: "Expenses", icon: Receipt },
  { to: "balances", label: "Balances", icon: Scale },
  { to: "plan", label: "Plan", icon: CalendarDays },
  { to: "more", label: "More", icon: MoreHorizontal },
];

/** Trip data for every tab. Re-fetched every 10 s while the page is open (live updates). */
export function useTripQuery(tripId: string) {
  return useQuery({
    queryKey: ["trip", tripId],
    queryFn: () => api<Trip>(`/api/trips/${tripId}`),
    refetchInterval: 10_000,
  });
}

export function useTrip(): Trip {
  return useOutletContext<Trip>();
}

export function TripLayout() {
  const { tripId = "" } = useParams();
  const trip = useTripQuery(tripId);

  if (trip.isLoading) return <p>Loading trip…</p>;
  if (trip.isError || !trip.data) {
    const notFound = trip.error instanceof ApiError && trip.error.status === 404;
    return (
      <div className="panel p-8 text-center">
        <h1 className="text-xl font-bold">{notFound ? "Trip not found" : "Could not load this trip"}</h1>
        <p className="mt-2 text-stone-500 dark:text-stone-400">
          {notFound ? "It may have been deleted, or you are not on this trip." : "Please try again in a moment."}
        </p>
        <Link className="secondary-button mt-5" to="/trips">Back to trips</Link>
      </div>
    );
  }

  const data = trip.data;
  const dates = formatDateRange(data.start_date, data.end_date);
  return (
    <div className="pb-24 print:pb-0 lg:pb-0">
      <Link className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-stone-500 print:hidden hover:text-ink dark:text-stone-400 dark:hover:text-white" to="/trips">
        <ArrowLeft size={16} /> All trips
      </Link>
      <header className="mb-6 flex items-center gap-4 print:hidden">
        <TripCover trip={data} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-extrabold tracking-tight sm:text-3xl">{data.name}</h1>
          <p className="mt-0.5 truncate text-stone-500 dark:text-stone-400">
            {[data.destination, dates].filter(Boolean).join(" · ") || "No destination or dates yet"}
            {data.archived && <span className="ml-2 rounded-full bg-stone-200 px-2 py-0.5 text-xs font-semibold text-stone-600 dark:bg-stone-800 dark:text-stone-300">Archived</span>}
          </p>
        </div>
      </header>

      {/* Desktop: pill tabs under the header */}
      <nav className="mb-6 hidden gap-2 print:!hidden lg:flex">
        {TABS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={label} to={to} end={end} className={({ isActive }) => `chip flex items-center gap-2 ${isActive ? "chip-active" : ""}`}>
            <Icon size={16} /> {label}
          </NavLink>
        ))}
      </nav>

      <Outlet context={data} />

      {/* Mobile: bottom tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 print:hidden border-t border-stone-200/80 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden dark:border-stone-800 dark:bg-stone-950/95">
        <div className="mx-auto grid max-w-xl grid-cols-5 px-2">
          {TABS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={label}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold ${isActive ? "text-brand-500" : "text-stone-400 dark:text-stone-500"}`
              }
            >
              {({ isActive }) => (
                <>
                  <span className={`grid h-8 w-12 place-items-center rounded-full transition ${isActive ? "bg-brand-50 dark:bg-brand-500/15" : ""}`}>
                    <Icon size={20} />
                  </span>
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
