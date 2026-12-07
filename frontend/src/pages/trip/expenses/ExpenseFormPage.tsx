import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Pencil, Users, X } from "lucide-react";
import { ApiError, api, jsonBody, type Expense, type ExpenseInput, type FxRate, type Member, type Trip } from "../../../api";
import { Avatar } from "../../../components/Avatar";
import { CurrencySelect } from "../../../components/CurrencySelect";
import { useAuth } from "../../../hooks/useAuth";
import { lastCurrencyKey, useExpenses, useRefreshExpenses } from "../../../hooks/useExpenses";
import { CATEGORIES, CATEGORY_STYLE } from "../../../lib/categories";
import { todayIso } from "../../../lib/dates";
import { convertPreview, currencyDecimals, formatMoney, formatRate, fromMinor, parseRate, toMinor, tripRate } from "../../../lib/money";
import { allocate, split, SplitError, type SplitType } from "../../../lib/splits";
import { useTrip } from "../TripLayout";

/** /expenses/new and /expenses/:expenseId/edit */
export function ExpenseFormPage() {
  const trip = useTrip();
  const { expenseId } = useParams();
  const [params] = useSearchParams();
  const expenses = useExpenses(trip.id);
  if (!expenseId) {
    // ?description=&category=&date= pre-fill the form (e.g. "Add cost as expense" from the Plan tab).
    const category = params.get("category");
    const date = params.get("date");
    return (
      <ExpenseForm
        trip={trip}
        prefill={{
          description: params.get("description") ?? undefined,
          category: category && (CATEGORIES as readonly string[]).includes(category) ? category : undefined,
          date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
          amount: /^\d{1,15}$/.test(params.get("amount") ?? "") ? Number(params.get("amount")) : undefined,
          currency: /^[A-Z]{3}$/.test(params.get("currency") ?? "") ? params.get("currency")! : undefined,
        }}
      />
    );
  }
  if (expenses.isLoading) return <p className="text-stone-500">Loading expense…</p>;
  const expense = expenses.data?.find((e) => e.id === expenseId);
  if (!expense) return <p className="error-text">This expense was not found. It may have been deleted.</p>;
  if (!expense.can_edit) return <p className="error-text">Only the person who added this expense or an admin can edit it.</p>;
  return <ExpenseForm key={expense.id} trip={trip} expense={expense} />;
}

const SPLIT_TABS: { type: SplitType; label: string }[] = [
  { type: "equal", label: "Equally" },
  { type: "exact", label: "Exact" },
  { type: "percent", label: "Percent" },
  { type: "shares", label: "Shares" },
];

/** "50.0000" → "50" */
function trimDecimal(value: string): string {
  return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}

/** Even percentages that add up to exactly 100: 3 people → 33.34 / 33.33 / 33.33. */
function evenPercents(ids: string[]): Record<string, string> {
  if (ids.length === 0) return {};
  const hundredths = allocate(10_000, Object.fromEntries(ids.map((id) => [id, 1])));
  const text = (h: number) => trimDecimal(`${Math.floor(h / 100)}.${String(h % 100).padStart(2, "0")}`);
  return Object.fromEntries(ids.map((id) => [id, text(hundredths[id])]));
}

function initialValues(expense: Expense | undefined, ids: string[]): Record<SplitType, Record<string, string>> {
  const values: Record<SplitType, Record<string, string>> = {
    equal: {},
    exact: {},
    percent: evenPercents(ids),
    shares: Object.fromEntries(ids.map((id) => [id, "1"])),
  };
  if (expense && !expense.is_personal && expense.split_type !== "equal") {
    values[expense.split_type] = Object.fromEntries(
      expense.shares.map((s) => [
        s.member_id,
        expense.split_type === "exact" ? fromMinor(Number(s.value ?? 0), expense.currency) : trimDecimal(s.value ?? ""),
      ]),
    );
  }
  return values;
}

/** Who is ticked at first: the expense's split when editing, else every active member. */
function included0(expense: Expense | undefined, activeIds: string[]): string[] {
  return expense && !expense.is_personal ? expense.shares.map((s) => s.member_id) : activeIds;
}

interface Prefill {
  description?: string;
  category?: string;
  date?: string;
  /** Smallest unit of `currency`. */
  amount?: number;
  currency?: string;
}

function ExpenseForm({ trip, expense, prefill = {} }: { trip: Trip; expense?: Expense; prefill?: Prefill }) {
  const me = useAuth().data!;
  const navigate = useNavigate();
  const refresh = useRefreshExpenses(trip.id);
  const base = trip.base_currency;

  // Active members, plus anyone already on this expense (even if deactivated since).
  const people = useMemo(
    () =>
      trip.members.filter(
        (m) =>
          m.active ||
          expense?.payers.some((p) => p.member_id === m.id) ||
          expense?.shares.some((s) => s.member_id === m.id),
      ),
    [trip.members, expense],
  );
  const myMember = trip.members.find((m) => m.user_id === me.id && m.active);
  const activeIds = people.filter((m) => m.active).map((m) => m.id);

  const [currency, setCurrency] = useState(
    expense?.currency ?? prefill.currency ?? localStorage.getItem(lastCurrencyKey(trip.id)) ?? base,
  );
  const [amountText, setAmountText] = useState(
    expense
      ? fromMinor(expense.amount, expense.currency)
      : prefill.amount !== undefined && prefill.currency
        ? fromMinor(prefill.amount, prefill.currency)
        : "",
  );
  const [description, setDescription] = useState(expense?.description ?? prefill.description ?? "");
  const [category, setCategory] = useState(expense?.category ?? prefill.category ?? "Food");
  const [spentOn, setSpentOn] = useState(expense?.spent_on ?? prefill.date ?? todayIso());
  const [note, setNote] = useState(expense?.note ?? "");
  const [isPersonal, setIsPersonal] = useState(expense?.is_personal ?? false);

  const [several, setSeveral] = useState((expense?.payers.length ?? 0) > 1);
  const [payerId, setPayerId] = useState(expense?.payers[0]?.member_id ?? myMember?.id ?? people[0]?.id ?? "");
  const [payerAmounts, setPayerAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries((expense?.payers ?? []).map((p) => [p.member_id, fromMinor(p.amount, expense!.currency)])),
  );

  const [splitType, setSplitType] = useState<SplitType>(expense && !expense.is_personal ? expense.split_type : "equal");
  const [included, setIncluded] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(included0(expense, activeIds).map((id) => [id, true])),
  );
  const [values, setValues] = useState(() =>
    initialValues(expense, people.filter((m) => included0(expense, activeIds).includes(m.id)).map((m) => m.id)),
  );
  const [percentsUntouched, setPercentsUntouched] = useState(!(expense && expense.split_type === "percent"));

  // Exchange rate: the stored one when editing, today's from the API, or one the user types.
  const [customRate, setCustomRate] = useState<string | null>(
    expense && expense.currency !== base ? trimDecimal(expense.fx_rate) : null,
  );
  const [editingRate, setEditingRate] = useState(false);
  const foreign = currency !== base;
  // The trip's fixed rate (e.g. 1 ₹ = 300 ₫) comes before the online rate.
  const fixedRate = foreign ? tripRate(trip.fx_rates, currency) : null;
  const rateQuery = useQuery({
    queryKey: ["fx", currency, base, spentOn],
    queryFn: () => api<FxRate>(`/api/fx?from=${currency}&to=${base}&date=${spentOn}`),
    enabled: foreign && customRate === null && fixedRate === null,
    staleTime: 60 * 60 * 1000,
  });
  const rateText = foreign ? customRate ?? fixedRate ?? rateQuery.data?.rate ?? null : "1";
  const rate = parseRate(rateText); // exact decimal text, never a float

  function changeCurrency(code: string) {
    setCurrency(code);
    setCustomRate(null);
    setEditingRate(false);
  }

  const splitIds = people.filter((m) => included[m.id]).map((m) => m.id);

  // ---------- live preview (the server recalculates on save) ----------
  const preview = useMemo(() => {
    const errors: string[] = [];
    const total = amountText.trim() ? toMinor(amountText, currency) : null;
    if (amountText.trim() && total === null) errors.push(`Enter the amount as a number, such as 2400${currencyDecimals(currency) ? ".50" : ""}.`);
    if (total === 0) errors.push("The amount must be more than zero.");

    let paid: Record<string, number> = {};
    let payersLeft = 0;
    if (total) {
      if (several) {
        for (const m of people) {
          const text = payerAmounts[m.id]?.trim();
          if (!text) continue;
          const value = toMinor(text, currency);
          if (value === null) errors.push(`Check the amount ${m.name} paid.`);
          else if (value > 0) paid[m.id] = value;
        }
        payersLeft = total - Object.values(paid).reduce((a, b) => a + b, 0);
        if (Object.keys(paid).length === 0) errors.push("Enter how much each person paid.");
        else if (payersLeft !== 0) errors.push(payersLeft > 0 ? `${formatMoney(payersLeft, currency)} still to assign to payers.` : `Payers are ${formatMoney(-payersLeft, currency)} over the total.`);
      } else if (payerId) {
        paid = { [payerId]: total };
      } else {
        errors.push("Pick who paid.");
      }
    }

    let owed: Record<string, number> | null = null;
    let splitLeft: string | null = null;
    if (total) {
      if (isPersonal) {
        owed = paid;
      } else {
        const typed = values[splitType];
        let input: Record<string, string | number> = {};
        if (splitType === "exact") {
          let sum = 0;
          for (const id of splitIds) {
            const value = typed[id]?.trim() ? toMinor(typed[id], currency) : 0;
            if (value === null) errors.push(`Check the amount for ${people.find((m) => m.id === id)?.name}.`);
            input[id] = value ?? 0;
            sum += value ?? 0;
          }
          if (sum !== total) splitLeft = sum < total ? `${formatMoney(total - sum, currency)} left to assign` : `${formatMoney(sum - total, currency)} too much`;
        } else if (splitType === "percent") {
          // split() checks the total exactly and says "Percentages add up to 90%, not 100%".
          input = Object.fromEntries(splitIds.map((id) => [id, typed[id] ?? ""]));
        } else if (splitType === "shares") {
          input = Object.fromEntries(splitIds.map((id) => [id, typed[id] ?? ""]));
        }
        try {
          owed = split(total, splitType, splitIds, input);
        } catch (error) {
          if (!(error instanceof SplitError)) throw error;
          if (!splitLeft) errors.push(error.message);
        }
        if (splitLeft) errors.push(`Exact amounts: ${splitLeft}.`);
      }
    }

    if (foreign && total && rate === null && !rateQuery.isLoading) errors.push(`Enter the ${currency} → ${base} exchange rate.`);
    const baseTotal = total && rate ? (foreign ? convertPreview(total, currency, base, rate) : total) : null;
    const owedBase = owed && baseTotal ? allocate(baseTotal, owed) : null;
    return { total, paid, payersLeft, owed, owedBase, baseTotal, errors };
  }, [amountText, currency, several, people, payerAmounts, payerId, isPersonal, values, splitType, splitIds, foreign, rate, rateQuery.isLoading, base]);

  const save = useMutation({
    mutationFn: (body: ExpenseInput) =>
      expense
        ? api<Expense>(`/api/trips/${trip.id}/expenses/${expense.id}`, jsonBody("PUT", body))
        : api<Expense>(`/api/trips/${trip.id}/expenses`, jsonBody("POST", body)),
    onSuccess: async (saved) => {
      localStorage.setItem(lastCurrencyKey(trip.id), saved.currency);
      await refresh();
      navigate(`/trips/${trip.id}/expenses`, { replace: true });
    },
  });

  const canSave = !!preview.total && !!description.trim() && preview.errors.length === 0 && !save.isPending;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || !preview.total) return;
    const typed = values[splitType];
    save.mutate({
      description: description.trim(),
      category,
      amount: preview.total,
      currency,
      fx_rate: foreign && customRate ? customRate : undefined,
      spent_on: spentOn,
      note: note.trim() || null,
      split_type: isPersonal ? "equal" : splitType,
      is_personal: isPersonal,
      payers: Object.entries(preview.paid).map(([member_id, amount]) => ({ member_id, amount })),
      split: isPersonal
        ? []
        : splitIds.map((member_id) => ({
            member_id,
            value:
              splitType === "equal" ? undefined
              : splitType === "exact" ? (typed[member_id]?.trim() ? toMinor(typed[member_id], currency) ?? 0 : 0)
              : typed[member_id],
          })),
    });
  }

  function setTyped(id: string, text: string) {
    setValues({ ...values, [splitType]: { ...values[splitType], [id]: text } });
  }

  function toggleIncluded(id: string) {
    const next = { ...included, [id]: !included[id] };
    setIncluded(next);
    if (percentsUntouched) {
      // Default percentages follow the people ticked until the user types one.
      const nextIds = people.filter((m) => next[m.id]).map((m) => m.id);
      setValues((current) => ({ ...current, percent: evenPercents(nextIds) }));
    }
  }

  return (
    <form className="panel mx-auto max-w-2xl" onSubmit={submit}>
      <header className="flex items-center justify-between border-b border-stone-100 px-5 py-4 dark:border-stone-800">
        <h2 className="text-lg font-bold">{expense ? "Edit expense" : "Add expense"}</h2>
        <Link to={expense ? `/trips/${trip.id}/expenses/${expense.id}` : `/trips/${trip.id}/expenses`} className="icon-button" aria-label="Close">
          <X size={18} />
        </Link>
      </header>

      <div className="space-y-6 p-5">
        {/* Amount */}
        <section className="rounded-3xl bg-brand-50 p-4 dark:bg-brand-500/10">
          <div className="grid grid-cols-[8.5rem_1fr] items-center gap-3">
            <CurrencySelect value={currency} onChange={changeCurrency} />
            <input
              className="w-full min-w-0 bg-transparent text-right text-4xl font-extrabold tracking-tight text-ink outline-none placeholder:text-stone-300 dark:text-white dark:placeholder:text-stone-600"
              inputMode="decimal"
              placeholder="0"
              autoFocus={!expense}
              aria-label="Amount"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
            />
          </div>
          {foreign && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              {editingRate || (rate === null && !rateQuery.isLoading) ? (
                <label className="flex items-center gap-2">
                  <span className="whitespace-nowrap text-stone-600 dark:text-stone-300">1 {currency} =</span>
                  <input
                    className="field-input w-32 py-1.5 text-sm"
                    inputMode="decimal"
                    placeholder="rate"
                    value={customRate ?? rateText ?? ""}
                    onChange={(e) => setCustomRate(e.target.value.trim())}
                    aria-label={`Exchange rate ${currency} to ${base}`}
                  />
                  <span className="text-stone-600 dark:text-stone-300">{base}</span>
                  {rate === null && rateQuery.data && <span className="text-xs text-brand-700 dark:text-brand-300">No rate online — please type it</span>}
                </label>
              ) : (
                <span className="flex items-center gap-2 text-stone-600 dark:text-stone-300">
                  {rateQuery.isLoading ? "Getting today's rate…" : rate !== null ? formatRate(currency, base, rate) : ""}
                  {fixedRate !== null && customRate === null && <span className="text-xs text-stone-500">(trip rate)</span>}
                  {rate !== null && (
                    <button type="button" className="inline-flex items-center gap-1 font-semibold text-brand-600 dark:text-brand-300" onClick={() => { setCustomRate(rateText); setEditingRate(true); }}>
                      <Pencil size={13} /> Edit
                    </button>
                  )}
                </span>
              )}
              {preview.baseTotal !== null && <span className="font-semibold">= {formatMoney(preview.baseTotal, base)}</span>}
            </div>
          )}
        </section>

        <label className="field-label">
          Description
          <input className="field-input" required maxLength={200} placeholder="Dinner at the beach shack" value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>

        <div>
          <p className="field-label mb-2">Category</p>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
            {CATEGORIES.map((c) => {
              const Icon = CATEGORY_STYLE[c].icon;
              const active = category === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  aria-pressed={active}
                  className={`flex flex-col items-center gap-1 rounded-2xl border px-1 py-2.5 text-[11px] font-semibold leading-tight transition ${active ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200" : "border-stone-200 text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"}`}
                >
                  <Icon size={20} />
                  {c}
                </button>
              );
            })}
          </div>
        </div>

        <label className="field-label">
          Date
          <input className="field-input" type="date" required value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
        </label>

        {/* Paid by */}
        <section>
          <p className="field-label mb-2">Paid by</p>
          <div className="flex flex-wrap gap-2">
            {people.filter((m) => m.active || m.id === payerId).map((m) => (
              <button
                key={m.id}
                type="button"
                className={`chip flex items-center gap-2 py-1 pl-1 ${!several && payerId === m.id ? "chip-active" : ""}`}
                onClick={() => { setSeveral(false); setPayerId(m.id); }}
              >
                <Avatar name={m.name} color={m.color} size="sm" className="ring-0" />
                {m.id === myMember?.id ? "Me" : m.name}
              </button>
            ))}
            <button type="button" className={`chip flex items-center gap-2 ${several ? "chip-active" : ""}`} onClick={() => setSeveral(true)}>
              <Users size={16} /> Several people
            </button>
          </div>
          {several && (
            <div className="mt-3 space-y-2 rounded-2xl bg-stone-50 p-3 dark:bg-stone-800/50">
              {people.map((m) => (
                <MoneyRow key={m.id} member={m} currency={currency} value={payerAmounts[m.id] ?? ""} onChange={(text) => setPayerAmounts({ ...payerAmounts, [m.id]: text })} />
              ))}
              {preview.total !== null && preview.total > 0 && (
                <p className={`text-right text-sm font-semibold ${preview.payersLeft === 0 ? "text-emerald-600 dark:text-emerald-400" : "text-brand-600 dark:text-brand-300"}`}>
                  {preview.payersLeft === 0 ? "Adds up ✓" : preview.payersLeft > 0 ? `${formatMoney(preview.payersLeft, currency)} left` : `${formatMoney(-preview.payersLeft, currency)} too much`}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Personal switch */}
        <button
          type="button"
          role="switch"
          aria-checked={isPersonal}
          onClick={() => setIsPersonal(!isPersonal)}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-stone-200 px-4 py-3 text-left dark:border-stone-700"
        >
          <span>
            <span className="block font-semibold">Personal expense (not split)</span>
            <span className="block text-sm text-stone-500 dark:text-stone-400">Only for the payer's own records — nobody owes anything.</span>
          </span>
          <span className={`relative h-7 w-12 shrink-0 rounded-full transition ${isPersonal ? "bg-brand-500" : "bg-stone-300 dark:bg-stone-600"}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${isPersonal ? "left-6" : "left-1"}`} />
          </span>
        </button>

        {/* Split */}
        {!isPersonal && (
          <section>
            <p className="field-label mb-2">Split</p>
            <div className="mb-3 grid grid-cols-4 gap-1 rounded-full bg-stone-100 p-1 dark:bg-stone-800">
              {SPLIT_TABS.map(({ type, label }) => (
                <button
                  key={type}
                  type="button"
                  className={`rounded-full px-2 py-1.5 text-sm font-semibold transition ${splitType === type ? "bg-white text-ink shadow-soft dark:bg-stone-700 dark:text-white" : "text-stone-500 dark:text-stone-400"}`}
                  onClick={() => setSplitType(type)}
                >
                  {label}
                </button>
              ))}
            </div>
            <ul className="space-y-1">
              {people.map((m) => {
                const on = !!included[m.id];
                const owedHere = preview.owed?.[m.id];
                const owedBase = preview.owedBase?.[m.id];
                return (
                  <li key={m.id} className={`flex items-center gap-3 rounded-2xl px-2 py-2 ${on ? "" : "opacity-50"}`}>
                    <label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input type="checkbox" className="h-5 w-5 shrink-0 accent-brand-500" checked={on} onChange={() => toggleIncluded(m.id)} aria-label={`Include ${m.name}`} />
                      <Avatar name={m.name} color={m.color} size="sm" />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{m.id === myMember?.id ? `${m.name} (me)` : m.name}</span>
                    </label>
                    {on && splitType !== "equal" && (
                      <span className="flex items-center gap-1">
                        <input
                          className="field-input w-24 px-3 py-1.5 text-right text-sm"
                          inputMode="decimal"
                          aria-label={`${splitType} for ${m.name}`}
                          value={values[splitType][m.id] ?? ""}
                          onChange={(e) => {
                            if (splitType === "percent") setPercentsUntouched(false);
                            setTyped(m.id, e.target.value);
                          }}
                        />
                        <span className="w-10 text-xs text-stone-500">{splitType === "percent" ? "%" : splitType === "shares" ? "shares" : currency}</span>
                      </span>
                    )}
                    <span className="w-24 shrink-0 text-right text-sm">
                      {on && owedHere !== undefined ? (
                        <>
                          <span className="font-semibold">{formatMoney(owedHere, currency)}</span>
                          {foreign && owedBase !== undefined && <span className="block text-xs text-stone-500">{formatMoney(owedBase, base)}</span>}
                        </>
                      ) : (
                        <span className="text-stone-400">{on ? "—" : "left out"}</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <label className="field-label">
          Note (optional)
          <textarea className="field-input min-h-20" maxLength={2000} placeholder="Anything to remember" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {preview.errors.length > 0 && preview.total !== null && (
          <ul className="space-y-1">
            {preview.errors.map((message) => <li key={message} className="error-text">{message}</li>)}
          </ul>
        )}
        {save.error && <p className="error-text" role="alert">{save.error instanceof ApiError ? save.error.message : "Could not save the expense."}</p>}

        <button className="primary-button w-full py-3.5 text-lg" disabled={!canSave}>
          {save.isPending ? "Saving…" : expense ? "Save changes" : "Add expense"}
        </button>
      </div>
    </form>
  );
}

function MoneyRow({ member, currency, value, onChange }: { member: Member; currency: string; value: string; onChange: (text: string) => void }) {
  return (
    <label className="flex items-center gap-3">
      <Avatar name={member.name} color={member.color} size="sm" />
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{member.name}</span>
      <input className="field-input w-32 py-1.5 text-right text-sm" inputMode="decimal" placeholder="0" value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="w-10 text-xs text-stone-500">{currency}</span>
    </label>
  );
}
