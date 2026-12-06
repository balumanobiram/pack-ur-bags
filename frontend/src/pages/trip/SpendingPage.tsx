import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ChevronDown } from "lucide-react";
import type { MemberSpending } from "../../api";
import { Avatar } from "../../components/Avatar";
import { useSpending } from "../../hooks/useBalances";
import { CategoryIcon } from "../../lib/categories";
import { formatMoney } from "../../lib/money";
import { useTrip } from "./TripLayout";

/** How much each person has spent on the trip: their part of every expense, whoever paid the bill.
 *  e.g. A pays flights ₹30,000 split equally, B pays dinner ₹5,000 (A 3,000 / B 2,000) → A ₹18,000, B ₹17,000. */
export function SpendingPage() {
  const trip = useTrip();
  const spending = useSpending(trip.id);
  const [open, setOpen] = useState<string | null>(null);
  const currency = trip.base_currency;

  const back = (
    <Link className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-ink dark:text-stone-400 dark:hover:text-white" to={`/trips/${trip.id}`}>
      <ArrowLeft size={16} /> Overview
    </Link>
  );
  if (spending.isLoading) return <div>{back}<p className="text-stone-500">Adding it all up…</p></div>;
  if (spending.isError || !spending.data) return <div>{back}<p className="error-text">Could not load spending. Please try again.</p></div>;

  const data = spending.data;
  const rows = [...data.members].sort((a, b) => b.spent - a.spent);
  const top = Math.max(1, ...rows.map((r) => r.spent));

  return (
    <div className="mx-auto max-w-3xl">
      {back}
      <h2 className="section-title">Who spent what</h2>
      <p className="section-subtitle mb-5">What the trip has cost each person so far — their part of every expense, whoever paid the bill. Tap a person to see what it went on.</p>

      <section className="panel mb-5 p-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-stone-500 dark:text-stone-400">Spent so far</p>
            <p className="text-3xl font-extrabold tracking-tight">{formatMoney(data.total, currency)}</p>
          </div>
          <p className="text-right text-sm text-stone-500 dark:text-stone-400">{rows.length} {rows.length === 1 ? "person" : "people"}</p>
        </div>
      </section>

      {data.total === 0 ? (
        <section className="panel p-8 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-3xl bg-brand-50 text-2xl dark:bg-brand-500/15">💸</div>
          <p className="font-semibold">Nothing spent yet</p>
          <Link className="primary-button mt-4" to={`/trips/${trip.id}/expenses/new`}>Add the first expense</Link>
        </section>
      ) : (
        <ol className="space-y-3">
          {rows.map((row, index) => (
            <PersonRow
              key={row.member_id}
              row={row}
              rank={index + 1}
              currency={currency}
              total={data.total}
              top={top}
              isMe={row.member_id === data.my_member_id}
              open={open === row.member_id}
              onToggle={() => setOpen(open === row.member_id ? null : row.member_id)}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

interface PersonRowProps {
  row: MemberSpending;
  rank: number;
  currency: string;
  total: number;
  top: number;
  isMe: boolean;
  open: boolean;
  onToggle: () => void;
}

function PersonRow({ row, rank, currency, total, top, isMe, open, onToggle }: PersonRowProps) {
  const amount = row.spent;
  const categories = row.by_category;
  const percent = total ? Math.round((amount / total) * 100) : 0;
  const detail = row.expense_count === 0 ? "Not part of any expense yet" : `Part of ${row.expense_count} ${row.expense_count === 1 ? "expense" : "expenses"}`;

  return (
    <li className={`panel overflow-hidden ${isMe ? "ring-2 ring-brand-200 dark:ring-brand-500/30" : ""}`}>
      <button className="flex w-full items-center gap-3 p-4 text-left" onClick={onToggle} aria-expanded={open} disabled={categories.length === 0}>
        <span className="w-5 shrink-0 text-center text-sm font-bold text-stone-400">{rank}</span>
        <Avatar name={row.name} color={row.color} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate font-semibold">
              {row.name}
              {isMe && <span className="ml-1 text-xs font-normal text-stone-500">(you)</span>}
              {!row.active && <span className="ml-1 text-xs font-normal text-stone-400">(inactive)</span>}
            </span>
            <span className="shrink-0 text-lg font-extrabold">{formatMoney(amount, currency)}</span>
          </span>
          <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
            <span className="block h-full rounded-full bg-brand-500" style={{ width: `${(amount / top) * 100}%` }} />
          </span>
          <span className="mt-1 flex justify-between text-xs text-stone-500 dark:text-stone-400">
            <span>{detail}</span>
            <span>{percent}%</span>
          </span>
        </span>
        {categories.length > 0 && <ChevronDown size={18} className={`shrink-0 text-stone-400 transition ${open ? "rotate-180" : ""}`} />}
      </button>
      {open && (
        <ul className="space-y-2 border-t border-stone-100 bg-stone-50/60 px-4 py-3 dark:border-stone-800 dark:bg-stone-800/30">
          {categories.map((c) => (
            <li key={c.category} className="flex items-center gap-3 text-sm">
              <CategoryIcon category={c.category} size="sm" />
              <span className="min-w-0 flex-1 truncate">{c.category}</span>
              <span className="text-xs text-stone-500">{amount ? Math.round((c.amount / amount) * 100) : 0}%</span>
              <span className="w-24 text-right font-semibold">{formatMoney(c.amount, currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
