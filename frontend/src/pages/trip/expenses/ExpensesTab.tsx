import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import type { Expense } from "../../../api";
import { CurrencyConverter } from "../../../components/CurrencyConverter";
import { QuickExpenses } from "../../../components/QuickExpenses";
import { useExpenses, memberMap, myNet, payerLabel } from "../../../hooks/useExpenses";
import { CATEGORIES, CategoryIcon } from "../../../lib/categories";
import { formatMoney } from "../../../lib/money";
import { useTrip } from "../TripLayout";

function dayLabel(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export function ExpensesTab() {
  const trip = useTrip();
  const expenses = useExpenses(trip.id);
  const [query, setQuery] = useState("");
  // ?category=Food (from the dashboard donut) pre-selects a filter.
  const [searchParams, setSearchParams] = useSearchParams();
  const category = searchParams.get("category");
  function setCategory(next: string | null) {
    setSearchParams(next ? { category: next } : {}, { replace: true });
  }
  const members = useMemo(() => memberMap(trip), [trip]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (expenses.data ?? []).filter((e) => {
      if (category && e.category !== category) return false;
      if (!needle) return true;
      return (
        e.description.toLowerCase().includes(needle) ||
        (e.note ?? "").toLowerCase().includes(needle) ||
        payerLabel(e, members).toLowerCase().includes(needle)
      );
    });
  }, [expenses.data, query, category, members]);

  const days = useMemo(() => {
    const groups = new Map<string, Expense[]>();
    for (const expense of filtered) groups.set(expense.spent_on, [...(groups.get(expense.spent_on) ?? []), expense]);
    return [...groups.entries()];
  }, [filtered]);

  const total = (expenses.data ?? []).reduce((sum, e) => sum + e.base_amount, 0);
  const myShare = (expenses.data ?? []).reduce((sum, e) => sum + e.my_share_base, 0);

  return (
    <div className="space-y-5 pb-16">
      <section className="grid grid-cols-2 gap-3">
        <div className="stat-tile bg-brand-50 text-left dark:bg-brand-500/10">
          <p className="stat-label">Total spent</p>
          <p className="stat-value truncate">{formatMoney(total, trip.base_currency)}</p>
        </div>
        <div className="stat-tile bg-sky-50 text-left dark:bg-sky-500/10">
          <p className="stat-label">Your share</p>
          <p className="stat-value truncate">{formatMoney(myShare, trip.base_currency)}</p>
        </div>
      </section>

      <QuickExpenses expenses={expenses.data ?? []} />
      <CurrencyConverter trip={trip} />

      <section className="space-y-3">
        <label className="relative block">
          <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400" />
          <input className="field-input pl-11" placeholder="Search expenses" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          <button className={`chip shrink-0 ${category === null ? "chip-active" : ""}`} onClick={() => setCategory(null)}>All</button>
          {CATEGORIES.map((c) => (
            <button key={c} className={`chip shrink-0 ${category === c ? "chip-active" : ""}`} onClick={() => setCategory(category === c ? null : c)}>
              {c}
            </button>
          ))}
        </div>
      </section>

      {expenses.isLoading ? (
        <p className="text-stone-500">Loading expenses…</p>
      ) : expenses.isError ? (
        <p className="error-text">Could not load expenses. Please try again.</p>
      ) : expenses.data!.length === 0 ? (
        <div className="panel p-10 text-center">
          <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-3xl bg-brand-50 text-2xl dark:bg-brand-500/15">🧾</div>
          <h2 className="section-title">No expenses yet</h2>
          <p className="section-subtitle">Add the first one — it takes a few seconds.</p>
          <Link className="primary-button mt-5" to="new"><Plus size={18} /> Add expense</Link>
        </div>
      ) : days.length === 0 ? (
        <p className="py-6 text-center text-stone-500">No expenses match.</p>
      ) : (
        <div className="space-y-5">
          {days.map(([day, items]) => (
            <section key={day}>
              <div className="mb-2 flex items-baseline justify-between px-1">
                <h3 className="text-sm font-semibold text-stone-500 dark:text-stone-400">{dayLabel(day)}</h3>
                <span className="text-sm font-semibold text-stone-500 dark:text-stone-400">
                  {formatMoney(items.reduce((sum, e) => sum + e.base_amount, 0), trip.base_currency)}
                </span>
              </div>
              <ul className="panel divide-y divide-stone-100 overflow-hidden dark:divide-stone-800">
                {items.map((expense) => (
                  <ExpenseRow key={expense.id} expense={expense} payer={payerLabel(expense, members)} baseCurrency={trip.base_currency} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Link
        to="new"
        className="primary-button fixed bottom-24 right-4 z-20 py-3.5 pl-4 pr-5 lg:bottom-8 lg:right-8"
        aria-label="Add expense"
      >
        <Plus size={20} /> Add expense
      </Link>
    </div>
  );
}

function ExpenseRow({ expense, payer, baseCurrency }: { expense: Expense; payer: string; baseCurrency: string }) {
  const net = myNet(expense);
  const foreign = expense.currency !== baseCurrency;
  let status: { text: string; tone: string };
  if (expense.is_personal) status = { text: "Personal", tone: "text-stone-400" };
  else if (net > 0) status = { text: `you lent ${formatMoney(net, baseCurrency)}`, tone: "text-emerald-600 dark:text-emerald-400" };
  else if (net < 0) status = { text: `you owe ${formatMoney(-net, baseCurrency)}`, tone: "text-brand-600 dark:text-brand-400" };
  else if (expense.my_share_base > 0) status = { text: "settled for you", tone: "text-stone-400" };
  else status = { text: "not involved", tone: "text-stone-400" };

  return (
    <li>
      <Link to={expense.id} className="flex items-center gap-3 p-3.5 transition hover:bg-stone-50 dark:hover:bg-stone-800/60">
        <CategoryIcon category={expense.category} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{expense.description}</p>
          <p className="truncate text-sm text-stone-500 dark:text-stone-400">{payer} paid</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-bold">{formatMoney(expense.base_amount, baseCurrency)}</p>
          {foreign && <p className="text-xs text-stone-500 dark:text-stone-400">{formatMoney(expense.amount, expense.currency)}</p>}
          <p className={`text-xs font-semibold ${status.tone}`}>{status.text}</p>
        </div>
      </Link>
    </li>
  );
}

