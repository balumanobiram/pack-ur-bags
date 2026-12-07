import { lazy, Suspense } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CalendarDays, Crown, Flame, Hourglass, Plus, Trophy, UserPlus } from "lucide-react";
import { Avatar } from "../../components/Avatar";
import { TodayCard } from "../../components/TodayCard";
import type { Stats } from "../../api";
import { useStats } from "../../hooks/useBalances";
import { countdown, formatDate, formatDateRange } from "../../lib/dates";
import { formatMoney } from "../../lib/money";
import { useTrip } from "./TripLayout";

// Recharts is big: load it only when charts are shown, so the rest of the app stays fast.
const charts = () => import("../../components/TripCharts");
const CategoryDonut = lazy(() => charts().then((m) => ({ default: m.CategoryDonut })));
const DailySpendChart = lazy(() => charts().then((m) => ({ default: m.DailySpendChart })));

function ChartLoading() {
  return <div className="h-44 animate-pulse rounded-2xl bg-stone-100 dark:bg-stone-800" />;
}

/** Ranked bars: what the trip has cost each person. One measure, so one colour; every bar is labelled. */
function Contributions({ members, total, currency }: { members: Stats["by_member"]; total: number; currency: string }) {
  const top = Math.max(1, ...members.map((m) => m.spent));
  return (
    <ol className="space-y-3">
      {members.map((m) => (
        <li key={m.member_id} className="flex items-center gap-3">
          <Avatar name={m.name} color={m.color} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-medium">{m.name}</span>
              <span className="shrink-0 font-bold">{formatMoney(m.spent, currency)}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${(m.spent / top) * 100}%` }} />
            </div>
          </div>
          <span className="w-9 shrink-0 text-right text-xs text-stone-500 dark:text-stone-400">
            {total ? Math.round((m.spent / total) * 100) : 0}%
          </span>
        </li>
      ))}
    </ol>
  );
}

function timeAgo(iso: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)} d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function OverviewTab() {
  const trip = useTrip();
  const navigate = useNavigate();
  const stats = useStats(trip.id);
  const members = trip.members.filter((m) => m.active);
  const dates = formatDateRange(trip.start_date, trip.end_date);
  const countdownText = countdown(trip.start_date, trip.end_date);
  const currency = trip.base_currency;
  const data = stats.data;
  const pct = data?.budget_used_pct ?? null;

  return (
    <div className="space-y-5">
      <TodayCard trip={trip} />
      <div className="flex flex-wrap items-center gap-2">
        {countdownText && (
          <span className="inline-flex items-center gap-2 rounded-full bg-brand-500 px-4 py-2 text-sm font-bold text-white shadow-glow">
            <Hourglass size={16} /> {countdownText}
          </span>
        )}
        <span className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300">
          <CalendarDays size={16} /> {dates || "Dates not set yet"}
        </span>
      </div>

      {/* Headline: total, per person, my position */}
      <section className="panel p-5">
        <p className="text-sm font-medium text-stone-500 dark:text-stone-400">Spent on this trip so far</p>
        <p className="mt-1 text-4xl font-extrabold tracking-tight">{data ? formatMoney(data.total_spent, currency) : "…"}</p>
        {data && (
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            avg {formatMoney(data.per_person, currency)} per person · {data.expense_count} {data.expense_count === 1 ? "expense" : "expenses"}
          </p>
        )}
        {data && data.budget != null && data.budget > 0 && pct !== null && (
          <div className="mt-4">
            <div className="mb-1.5 flex justify-between text-xs font-semibold">
              <span className={pct > 90 ? "text-red-600 dark:text-red-400" : "text-stone-500 dark:text-stone-400"}>
                {pct > 100 ? `${formatMoney(data.total_spent - data.budget, currency)} over budget` : `${pct}% of budget used`}
              </span>
              <span className="text-stone-500 dark:text-stone-400">Budget {formatMoney(data.budget, currency)}</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
              <div className={`h-full rounded-full ${pct > 90 ? "bg-red-500" : "bg-brand-500"}`} style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
          </div>
        )}
      </section>

      {stats.isError && <p className="error-text">Could not load the dashboard. It will retry in a moment.</p>}

      {data && data.expense_count === 0 ? (
        <section className="panel p-8 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-3xl bg-brand-50 text-2xl dark:bg-brand-500/15">📊</div>
          <p className="font-semibold">Add your first expense to see charts</p>
          <Link className="primary-button mt-4" to="expenses/new"><Plus size={18} /> Add expense</Link>
        </section>
      ) : data ? (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="panel p-5">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold">How much each person spent</h2>
                  <p className="text-sm text-stone-500 dark:text-stone-400">Their part of every expense, whoever paid the bill</p>
                </div>
                <Link className="soft-button shrink-0" to="spending">Details</Link>
              </div>
              <Contributions members={data.by_member} total={data.total_spent} currency={currency} />
            </section>
            <section className="panel p-5">
              <h2 className="text-lg font-bold">Spend by category</h2>
              <p className="mb-3 text-sm text-stone-500 dark:text-stone-400">Tap a category to see its expenses</p>
              <Suspense fallback={<ChartLoading />}><CategoryDonut byCategory={data.by_category} currency={currency} onPick={(c) => navigate(`expenses?category=${encodeURIComponent(c)}`)} /></Suspense>
            </section>
          </div>

          <section className="panel p-5">
            <h2 className="text-lg font-bold">Spend per day</h2>
            <Suspense fallback={<ChartLoading />}><DailySpendChart byDay={data.by_day} currency={currency} /></Suspense>
          </section>

          <section className="grid gap-3 sm:grid-cols-3">
            {data.biggest_expense && (
              <Link to={`expenses/${data.biggest_expense.id}`} className="panel flex items-center gap-3 p-4 hover:shadow-lg">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300"><Trophy size={20} /></span>
                <span className="min-w-0">
                  <span className="block text-xs text-stone-500 dark:text-stone-400">Biggest expense</span>
                  <span className="block truncate font-semibold">{data.biggest_expense.description}</span>
                  <span className="block text-sm font-bold">{formatMoney(data.biggest_expense.amount, currency)}</span>
                </span>
              </Link>
            )}
            {data.most_expensive_day && (
              <div className="panel flex items-center gap-3 p-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300"><Flame size={20} /></span>
                <span className="min-w-0">
                  <span className="block text-xs text-stone-500 dark:text-stone-400">Most expensive day</span>
                  <span className="block truncate font-semibold">{formatDate(data.most_expensive_day.day)}</span>
                  <span className="block text-sm font-bold">{formatMoney(data.most_expensive_day.amount, currency)}</span>
                </span>
              </div>
            )}
            {data.top_spender && (
              <div className="panel flex items-center gap-3 p-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"><Crown size={20} /></span>
                <span className="min-w-0">
                  <span className="block text-xs text-stone-500 dark:text-stone-400">Spent the most</span>
                  <span className="block truncate font-semibold">{data.top_spender.name}</span>
                  <span className="block text-sm font-bold">{formatMoney(data.top_spender.amount, currency)}</span>
                </span>
              </div>
            )}
          </section>
        </>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="panel p-5">
          <h2 className="mb-3 text-lg font-bold">Recent activity</h2>
          {data && data.recent_activity.length > 0 ? (
            <ul className="space-y-3">
              {data.recent_activity.map((a, i) => (
                <li key={`${a.created_at}-${i}`} className="flex gap-3 text-sm">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-400" />
                  <span className="min-w-0 flex-1">{a.text}</span>
                  <span className="shrink-0 text-xs text-stone-400">{timeAgo(a.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-stone-500 dark:text-stone-400">Nothing yet. Expenses and payments will show up here.</p>
          )}
        </section>

        <section className="panel p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold">Who's going <span className="text-sm font-medium text-stone-500">({members.length})</span></h2>
            {trip.can_manage && <Link className="soft-button" to="more/members"><UserPlus size={16} /> Add</Link>}
          </div>
          <ul className="flex flex-wrap gap-2">
            {members.map((m) => (
              <li key={m.id} className="flex items-center gap-2 rounded-full bg-stone-100 py-1 pl-1 pr-3 text-sm dark:bg-stone-800">
                <Avatar name={m.name} color={m.color} size="sm" className="ring-0" />
                {m.name}
                {m.is_guest && <span className="text-xs text-stone-500">guest</span>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
