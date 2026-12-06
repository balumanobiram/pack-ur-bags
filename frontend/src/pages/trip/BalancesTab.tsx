import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowRight, Check, IndianRupee, MessageCircle, Trash2 } from "lucide-react";
import { ApiError, api, jsonBody, type Member, type MemberBalance, type Settlement, type SuggestedPayment, type Trip } from "../../api";
import { Avatar } from "../../components/Avatar";
import { useBalances, useSettlements, whatsappReminder } from "../../hooks/useBalances";
import { memberMap, useRefreshExpenses } from "../../hooks/useExpenses";
import { formatDate } from "../../lib/dates";
import { currencyDecimals, formatMoney, fromMinor, toMinor } from "../../lib/money";
import { useTrip } from "./TripLayout";

const METHODS = ["UPI", "Cash", "Bank transfer", "Other"];

export function BalancesTab() {
  const trip = useTrip();
  const balances = useBalances(trip.id);
  const settlements = useSettlements(trip.id);
  const members = memberMap(trip);

  if (balances.isLoading) return <p className="text-stone-500">Working out who owes whom…</p>;
  if (balances.isError || !balances.data) return <p className="error-text">Could not load balances. Please try again.</p>;

  const { my_member_id: me, payments } = balances.data;
  const mine = (p: SuggestedPayment) => p.from_member === me || p.to_member === me;
  const sorted = [...payments.filter(mine), ...payments.filter((p) => !mine(p))];

  return (
    <div className="space-y-6">
      <section>
        <h2 className="section-title">Balances</h2>
        <p className="section-subtitle mb-4">Paid minus share, after payments back. Personal expenses are not counted.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {balances.data.members.map((b) => (
            <BalanceCard key={b.member_id} balance={b} isMe={b.member_id === me} currency={trip.base_currency} />
          ))}
        </div>
      </section>

      <section>
        <h2 className="section-title">Settle up</h2>
        <p className="section-subtitle mb-4">The fewest payments to make everyone even.</p>
        {sorted.length === 0 ? (
          <div className="panel p-8 text-center">
            <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-3xl bg-emerald-50 text-2xl dark:bg-emerald-500/15">🎉</div>
            <p className="font-semibold">Everyone is settled up</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {sorted.map((p) => (
              <PaymentCard key={`${p.from_member}-${p.to_member}`} trip={trip} payment={p} me={me} members={members} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="section-title">Payments made</h2>
        <p className="section-subtitle mb-4">Money already paid back.</p>
        {settlements.data && settlements.data.length > 0 ? (
          <ul className="panel divide-y divide-stone-100 overflow-hidden dark:divide-stone-800">
            {settlements.data.map((s) => <HistoryRow key={s.id} trip={trip} settlement={s} members={members} />)}
          </ul>
        ) : (
          <p className="text-sm text-stone-500 dark:text-stone-400">{settlements.isLoading ? "Loading…" : "No payments recorded yet."}</p>
        )}
      </section>
    </div>
  );
}

function BalanceCard({ balance: b, isMe, currency }: { balance: MemberBalance; isMe: boolean; currency: string }) {
  const oneUnit = 10 ** currencyDecimals(currency);
  const [text, tone] =
    b.balance >= oneUnit ? [`gets back ${formatMoney(b.balance, currency)}`, "text-emerald-600 dark:text-emerald-400"]
    : b.balance <= -oneUnit ? [`owes ${formatMoney(-b.balance, currency)}`, "text-red-600 dark:text-red-400"]
    : ["settled", "text-stone-400"];
  return (
    <article className={`panel flex items-center gap-3 p-4 ${isMe ? "ring-2 ring-brand-200 dark:ring-brand-500/30" : ""}`}>
      <Avatar name={b.name} color={b.color} size="lg" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">
          {b.name}
          {isMe && <span className="ml-1 text-xs text-stone-500">(you)</span>}
          {!b.active && <span className="ml-1 text-xs text-stone-400">(inactive)</span>}
        </p>
        <p className="truncate text-xs text-stone-500 dark:text-stone-400">
          Paid {formatMoney(b.paid, currency)} · Share {formatMoney(b.share, currency)}
        </p>
        <p className={`font-bold ${tone}`}>{text}</p>
      </div>
    </article>
  );
}

function PaymentCard({ trip, payment: p, me, members }: { trip: Trip; payment: SuggestedPayment; me: string | null; members: Map<string, Member> }) {
  const refresh = useRefreshExpenses(trip.id);
  const [marking, setMarking] = useState(false);
  const [amountText, setAmountText] = useState(fromMinor(p.amount, trip.base_currency));
  const [method, setMethod] = useState("UPI");
  const record = useMutation({
    mutationFn: (amount: number) =>
      api<Settlement>(`/api/trips/${trip.id}/settlements`, jsonBody("POST", { from_member: p.from_member, to_member: p.to_member, amount, method })),
    onSuccess: async () => {
      setMarking(false);
      await refresh();
    },
  });
  const from = members.get(p.from_member);
  const to = members.get(p.to_member);
  const amount = formatMoney(p.amount, trip.base_currency);
  const iPay = p.from_member === me;
  const iReceive = p.to_member === me;
  const typed = toMinor(amountText, trip.base_currency);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (typed && typed > 0) record.mutate(typed);
  }

  return (
    <li className={`panel p-4 ${iPay || iReceive ? "border-brand-200 dark:border-brand-500/40" : ""}`}>
      <div className="flex items-center gap-3">
        <span className="flex items-center -space-x-1">
          <Avatar name={from?.name ?? "?"} color={from?.color} />
          <span className="z-10 grid h-6 w-6 place-items-center rounded-full bg-white text-stone-400 shadow-soft dark:bg-stone-800"><ArrowRight size={14} /></span>
          <Avatar name={to?.name ?? "?"} color={to?.color} />
        </span>
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">{iPay ? "You" : from?.name}</span> {iPay ? "pay" : "pays"}{" "}
          <span className="font-semibold">{iReceive ? "you" : to?.name}</span>
        </p>
        <p className="text-lg font-extrabold">{amount}</p>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {iPay && p.upi_link && (
          <a className="primary-button px-4 py-2 text-sm" href={p.upi_link}>
            <IndianRupee size={16} /> Pay via UPI
          </a>
        )}
        <button className="secondary-button px-4 py-2 text-sm" onClick={() => setMarking(!marking)}>
          <Check size={16} /> Mark as paid
        </button>
        {!iPay && (
          <a
            className="secondary-button px-4 py-2 text-sm"
            target="_blank"
            rel="noreferrer"
            href={whatsappReminder({ from: from?.name ?? "", to: iReceive ? "me" : to?.name ?? "", amount, trip: trip.name, upiId: to?.upi_id ?? null })}
          >
            <MessageCircle size={16} className="text-emerald-600" /> Remind on WhatsApp
          </a>
        )}
      </div>
      {iPay && !p.upi_link && trip.base_currency === "INR" && (
        <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">{to?.name} has no UPI ID yet — ask them to add it, or pay another way.</p>
      )}

      {marking && (
        <form className="mt-3 flex flex-wrap items-end gap-2 rounded-2xl bg-stone-50 p-3 dark:bg-stone-800/50" onSubmit={submit}>
          <label className="field-label min-w-0 flex-1">
            Amount paid ({trip.base_currency})
            <input className="field-input py-2" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </label>
          <label className="field-label">
            How
            <select className="field-input py-2" value={method} onChange={(e) => setMethod(e.target.value)}>
              {METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
          </label>
          <button className="primary-button px-4 py-2" disabled={!typed || typed <= 0 || record.isPending}>
            {record.isPending ? "Saving…" : "Save"}
          </button>
          {typed !== null && typed > 0 && typed < p.amount && (
            <p className="w-full text-xs text-stone-500">Partial payment: {formatMoney(p.amount - typed, trip.base_currency)} will still be owed.</p>
          )}
          {record.error && <p className="error-text w-full">{record.error instanceof ApiError ? record.error.message : "Could not save."}</p>}
        </form>
      )}
    </li>
  );
}

function HistoryRow({ trip, settlement: s, members }: { trip: Trip; settlement: Settlement; members: Map<string, Member> }) {
  const refresh = useRefreshExpenses(trip.id);
  const remove = useMutation({
    mutationFn: () => api<void>(`/api/trips/${trip.id}/settlements/${s.id}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
  const from = members.get(s.from_member)?.name ?? "Someone";
  const to = members.get(s.to_member)?.name ?? "someone";
  return (
    <li className="flex items-center gap-3 p-3.5">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300"><Check size={18} /></span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm"><span className="font-semibold">{from}</span> paid <span className="font-semibold">{to}</span></p>
        <p className="truncate text-xs text-stone-500 dark:text-stone-400">
          {formatDate(s.paid_on)}{s.method ? ` · ${s.method}` : ""} · recorded by {s.added_by_name}
        </p>
        {remove.error && <p className="error-text text-xs">{remove.error instanceof ApiError ? remove.error.message : "Could not delete."}</p>}
      </div>
      <p className="font-bold">{formatMoney(s.amount, trip.base_currency)}</p>
      {s.can_delete && (
        <button
          className="icon-button h-9 w-9 text-red-600 dark:text-red-400"
          aria-label="Delete payment"
          disabled={remove.isPending}
          onClick={() => window.confirm(`Delete the payment ${from} → ${to}? Balances will change back.`) && remove.mutate()}
        >
          <Trash2 size={16} />
        </button>
      )}
    </li>
  );
}
