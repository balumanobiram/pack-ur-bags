import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, ChevronDown } from "lucide-react";
import { api, type FxRate, type Trip } from "../api";
import { todayIso } from "../lib/dates";
import { convertPreview, formatMoney, invertRate, toMinor, tripRate } from "../lib/money";
import { CurrencySelect } from "./CurrencySelect";

/** Quick "450,000 ₫ ≈ ₹1,500" calculator for shopping, using the trip's fixed rate (or today's rate). */
export function CurrencyConverter({ trip }: { trip: Trip }) {
  const base = trip.base_currency;
  const fixed = Object.keys(trip.fx_rates ?? {});
  const [open, setOpen] = useState(fixed.length > 0);
  const [currency, setCurrency] = useState(fixed[0] ?? (base === "INR" ? "USD" : "INR"));
  const [foreignText, setForeignText] = useState("");
  const [baseText, setBaseText] = useState("");
  const [edited, setEdited] = useState<"foreign" | "base">("foreign");

  const fixedRate = tripRate(trip.fx_rates, currency);
  const online = useQuery({
    queryKey: ["fx", currency, base, todayIso()],
    queryFn: () => api<FxRate>(`/api/fx?from=${currency}&to=${base}&date=${todayIso()}`),
    enabled: open && currency !== base && fixedRate === null,
    staleTime: 60 * 60 * 1000,
  });
  const rate = currency === base ? "1" : fixedRate ?? online.data?.rate ?? null; // 1 currency = rate base

  // Exact integer maths (no floats): convert whichever side was typed last.
  let foreignShown = foreignText;
  let baseShown = baseText;
  if (rate) {
    if (edited === "foreign") {
      const minor = toMinor(foreignText, currency);
      baseShown = minor === null ? "" : formatMoney(convertPreview(minor, currency, base, rate), base);
    } else {
      const minor = toMinor(baseText, base);
      const back = invertRate(rate);
      foreignShown = minor === null || !back ? "" : formatMoney(convertPreview(minor, base, currency, back), currency);
    }
  }
  const perBase = trip.fx_rates?.[currency];

  return (
    <section className="panel overflow-hidden">
      <button className="flex w-full items-center gap-3 px-4 py-3 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300"><ArrowLeftRight size={17} /></span>
        <span className="flex-1 font-semibold">Currency converter</span>
        <ChevronDown size={18} className={`text-stone-400 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-stone-100 p-4 dark:border-stone-800">
          <div className="grid grid-cols-[8.5rem_1fr] gap-2">
            <CurrencySelect value={currency} onChange={(c) => { setCurrency(c); setForeignText(""); setBaseText(""); }} />
            <input
              className="field-input text-right text-lg font-bold"
              inputMode="decimal"
              placeholder="450000"
              aria-label={`Amount in ${currency}`}
              value={edited === "foreign" ? foreignText : foreignShown}
              onChange={(e) => { setEdited("foreign"); setForeignText(e.target.value); }}
            />
            <span className="flex items-center justify-center rounded-2xl bg-stone-100 text-sm font-semibold dark:bg-stone-800">{base}</span>
            <input
              className="field-input text-right text-lg font-bold"
              inputMode="decimal"
              placeholder="1500"
              aria-label={`Amount in ${base}`}
              value={edited === "base" ? baseText : baseShown}
              onChange={(e) => { setEdited("base"); setBaseText(e.target.value); }}
            />
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {currency === base
              ? "Pick another currency to convert."
              : perBase
                ? `Trip rate: 1 ${base} = ${perBase} ${currency}`
                : online.isLoading
                  ? "Getting today's rate…"
                  : rate
                    ? `Today's rate: 1 ${currency} = ${rate} ${base}`
                    : `No online rate for ${currency}. ${trip.can_manage ? "Set a trip rate in More → Trip settings." : "Ask the trip's creator to set a trip rate."}`}
          </p>
        </div>
      )}
    </section>
  );
}
