import { useMutation } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { ApiError, api, type Expense } from "../../../api";
import { Avatar } from "../../../components/Avatar";
import { memberMap, myNet, useExpenses, useRefreshExpenses } from "../../../hooks/useExpenses";
import { CategoryIcon } from "../../../lib/categories";
import { formatDate } from "../../../lib/dates";
import { formatMoney, formatRate } from "../../../lib/money";
import { useTrip } from "../TripLayout";

function splitLabel(expense: Expense, value: string | null): string | null {
  if (value === null) return null;
  if (expense.split_type === "exact") return null;
  const shown = value.includes(".") ? value.replace(/\.?0+$/, "") : value;
  return expense.split_type === "percent" ? `${shown}%` : `${shown} ${shown === "1" ? "share" : "shares"}`;
}

export function ExpenseDetailPage() {
  const trip = useTrip();
  const { expenseId } = useParams();
  const navigate = useNavigate();
  const expenses = useExpenses(trip.id);
  const refresh = useRefreshExpenses(trip.id);
  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/api/trips/${trip.id}/expenses/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await refresh();
      navigate(`/trips/${trip.id}/expenses`, { replace: true });
    },
  });

  const back = (
    <Link className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-ink dark:text-stone-400 dark:hover:text-white" to={`/trips/${trip.id}/expenses`}>
      <ArrowLeft size={16} /> Expenses
    </Link>
  );
  if (expenses.isLoading) return <p className="text-stone-500">Loading expense…</p>;
  const expense = expenses.data?.find((e) => e.id === expenseId);
  if (!expense) return <div>{back}<p className="error-text">This expense was not found. It may have been deleted.</p></div>;

  const members = memberMap(trip);
  const base = trip.base_currency;
  const foreign = expense.currency !== base;
  const net = myNet(expense);
  const rate = expense.fx_rate.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

  function confirmDelete() {
    if (window.confirm(`Delete "${expense!.description}"? Balances will update for everyone.`)) remove.mutate(expense!.id);
  }

  return (
    <div className="mx-auto max-w-2xl">
      {back}
      <section className="panel p-5">
        <div className="flex items-start gap-4">
          <CategoryIcon category={expense.category} />
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold leading-tight">{expense.description}</h2>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              {expense.category} · {formatDate(expense.spent_on)}
            </p>
          </div>
        </div>
        <p className="mt-5 text-4xl font-extrabold tracking-tight">{formatMoney(expense.base_amount, base)}</p>
        {foreign && (
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            {formatMoney(expense.amount, expense.currency)} · {formatRate(expense.currency, base, rate)}
          </p>
        )}
        {expense.is_personal ? (
          <p className="notice mt-4">Personal expense — not split with anyone.</p>
        ) : net !== 0 ? (
          <p className={`mt-3 font-semibold ${net > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-brand-600 dark:text-brand-400"}`}>
            {net > 0 ? `You lent ${formatMoney(net, base)}` : `You owe ${formatMoney(-net, base)}`}
          </p>
        ) : null}
        {expense.note && <p className="mt-4 whitespace-pre-wrap rounded-2xl bg-stone-50 p-3 text-sm dark:bg-stone-800/60">{expense.note}</p>}
      </section>

      <section className="panel mt-4 p-5">
        <h3 className="mb-3 font-bold">Paid by</h3>
        <ul className="space-y-2">
          {expense.payers.map((p) => {
            const m = members.get(p.member_id);
            return (
              <li key={p.member_id} className="flex items-center gap-3">
                <Avatar name={m?.name ?? "?"} color={m?.color} size="sm" />
                <span className="flex-1 font-medium">{m?.name ?? "Unknown"}</span>
                <span className="font-semibold">{formatMoney(p.amount, expense.currency)}</span>
              </li>
            );
          })}
        </ul>
      </section>

      {!expense.is_personal && (
        <section className="panel mt-4 p-5">
          <h3 className="mb-3 font-bold">
            Split {expense.split_type === "equal" ? "equally" : `by ${expense.split_type === "exact" ? "exact amounts" : expense.split_type}`}
          </h3>
          <ul className="space-y-2">
            {expense.shares.map((s) => {
              const m = members.get(s.member_id);
              const label = splitLabel(expense, s.value);
              return (
                <li key={s.member_id} className="flex items-center gap-3">
                  <Avatar name={m?.name ?? "?"} color={m?.color} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{m?.name ?? "Unknown"}</span>
                    {label && <span className="block text-xs text-stone-500">{label}</span>}
                  </span>
                  <span className="text-right">
                    <span className="block font-semibold">{formatMoney(s.owed, expense.currency)}</span>
                    {foreign && <span className="block text-xs text-stone-500">{formatMoney(s.owed_base, base)}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <p className="mt-4 text-center text-xs text-stone-500 dark:text-stone-400">
        Added by {expense.added_by_name} on {new Date(expense.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
      </p>

      {expense.can_edit && (
        <div className="mt-4 flex gap-3">
          <Link className="primary-button flex-1" to="edit"><Pencil size={17} /> Edit</Link>
          <button className="danger-button flex-1" disabled={remove.isPending} onClick={confirmDelete}><Trash2 size={17} /> Delete</button>
        </div>
      )}
      {remove.error && <p className="error-text mt-3">{remove.error instanceof ApiError ? remove.error.message : "Could not delete."}</p>}
    </div>
  );
}

