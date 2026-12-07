import { Link } from "react-router-dom";
import { Zap } from "lucide-react";
import type { Expense } from "../api";
import { formatMoney } from "../lib/money";

const DEFAULTS: { description: string; category: string }[] = [
  { description: "Grab ride", category: "Local transport" },
  { description: "Water", category: "Food" },
  { description: "Coffee", category: "Food" },
  { description: "Snacks", category: "Food" },
  { description: "Tip", category: "Other" },
];

/** One-tap expense templates: opens Add expense pre-filled with the last amount used for that item. */
export function QuickExpenses({ expenses }: { expenses: Expense[] }) {
  const latest = new Map<string, Expense>();
  const counts = new Map<string, number>();
  for (const e of expenses) {
    const key = e.description.trim().toLowerCase();
    if (!latest.has(key)) latest.set(key, e); // expenses come newest first
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // The group's own most-used descriptions (2+ times) join the defaults.
  const frequent = [...counts.entries()]
    .filter(([key, n]) => n >= 2 && !DEFAULTS.some((d) => d.description.toLowerCase() === key))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([key]) => ({ description: latest.get(key)!.description, category: latest.get(key)!.category }));
  const templates = [...DEFAULTS, ...frequent];

  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" aria-label="Quick add">
      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-stone-500 dark:text-stone-400"><Zap size={14} /> Quick add</span>
      {templates.map((t) => {
        const last = latest.get(t.description.toLowerCase());
        const params = new URLSearchParams({ description: t.description, category: last?.category ?? t.category });
        if (last) {
          params.set("amount", String(last.amount));
          params.set("currency", last.currency);
        }
        return (
          <Link key={t.description} to={`new?${params.toString()}`} className="chip shrink-0 whitespace-nowrap">
            {t.description}
            {last && <span className="ml-1 text-xs text-stone-500 dark:text-stone-400">{formatMoney(last.amount, last.currency)}</span>}
          </Link>
        );
      })}
    </div>
  );
}
