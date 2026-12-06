import { useState, type FormEvent, type ReactNode } from "react";
import type { TripInput } from "../api";
import { fromMinor, toMinor } from "../lib/money";
import { CurrencySelect } from "./CurrencySelect";

interface TripFormProps {
  initial?: TripInput;
  submitLabel: string;
  busy: boolean;
  error?: string;
  onSubmit: (input: TripInput) => void;
  defaultCurrency?: string;
  /** Extra fields shown above the submit button (the new-trip member picker). */
  children?: ReactNode;
}

export function TripForm({ initial, submitLabel, busy, error, onSubmit, defaultCurrency = "INR", children }: TripFormProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [destination, setDestination] = useState(initial?.destination ?? "");
  const [startDate, setStartDate] = useState(initial?.start_date ?? "");
  const [endDate, setEndDate] = useState(initial?.end_date ?? "");
  const [currency, setCurrency] = useState(initial?.base_currency ?? defaultCurrency);
  const [budget, setBudget] = useState(
    initial?.budget != null ? fromMinor(initial.budget, initial.base_currency) : "",
  );
  const [formError, setFormError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let budgetMinor: number | null = null;
    if (budget.trim()) {
      budgetMinor = toMinor(budget, currency);
      if (budgetMinor === null) {
        setFormError("Enter the budget as a plain number, such as 50000.");
        return;
      }
    }
    if (startDate && endDate && endDate < startDate) {
      setFormError("End date cannot be before start date.");
      return;
    }
    setFormError("");
    onSubmit({
      name: name.trim(),
      destination: destination.trim() || null,
      start_date: startDate || null,
      end_date: endDate || null,
      base_currency: currency,
      budget: budgetMinor,
    });
  }

  const shownError = formError || error;
  return (
    <form className="space-y-4" onSubmit={submit}>
      <label className="field-label">
        Trip name
        <input className="field-input" required maxLength={120} placeholder="Goa with college gang" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field-label">
        Destination
        <input className="field-input" maxLength={120} placeholder="Goa" value={destination} onChange={(e) => setDestination(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="field-label">
          Start date
          <input className="field-input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label className="field-label">
          End date
          <input className="field-input" type="date" min={startDate || undefined} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="field-label">
          <label htmlFor="trip-currency">Base currency</label>
          <CurrencySelect id="trip-currency" value={currency} onChange={setCurrency} />
        </div>
        <label className="field-label">
          Budget (optional)
          <input className="field-input" inputMode="decimal" placeholder="50000" value={budget} onChange={(e) => setBudget(e.target.value)} />
        </label>
      </div>
      <p className="text-xs text-stone-500 dark:text-stone-400">
        All balances are shown in the base currency. Expenses in other currencies are converted to it.
      </p>
      {children}
      {shownError && <p className="error-text" role="alert">{shownError}</p>}
      <button className="primary-button w-full sm:w-auto" disabled={busy}>
        {busy ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
