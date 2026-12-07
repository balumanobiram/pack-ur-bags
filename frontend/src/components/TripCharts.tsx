import { Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Stats } from "../api";
import { useIsDark } from "../hooks/useIsDark";
import { CATEGORIES } from "../lib/categories";
import { chartTheme } from "../lib/chartColors";
import { decimalString, formatMoney } from "../lib/money";

/** "₹1.2L", "$3.4K" — short labels that fit a phone. */
function compactMoney(minor: number, currency: string): string {
  const major = decimalString(minor, currency);
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en", {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(major as unknown as number);
  } catch {
    return formatMoney(minor, currency);
  }
}

function dayShort(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

interface TooltipRow {
  label: string;
  value: string;
  color?: string;
}

function TooltipBox({ title, rows }: { title?: string; rows: TooltipRow[] }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs shadow-soft dark:border-stone-700 dark:bg-stone-900">
      {title && <p className="mb-1 font-semibold text-ink dark:text-white">{title}</p>}
      {rows.map((row) => (
        <p key={row.label} className="flex items-center gap-2 text-stone-600 dark:text-stone-300">
          {row.color && <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: row.color }} />}
          <span>{row.label}</span>
          <span className="ml-auto pl-3 font-semibold text-ink dark:text-white">{row.value}</span>
        </p>
      ))}
    </div>
  );
}

/** Donut of spend by category. Slices and legend rows open the Expenses tab filtered by that category. */
export function CategoryDonut({ byCategory, currency, onPick }: { byCategory: Stats["by_category"]; currency: string; onPick: (category: string) => void }) {
  const theme = chartTheme(useIsDark());
  const amounts = new Map(byCategory.map((c) => [c.category, c]));
  // Fixed category order (never by size), so colours and neighbours never change.
  const data = [...CATEGORIES, ...byCategory.map((c) => c.category).filter((c) => !(CATEGORIES as readonly string[]).includes(c))]
    .map((category) => ({ category, amount: amounts.get(category)?.amount ?? 0, count: amounts.get(category)?.count ?? 0 }))
    .filter((d) => d.amount > 0);
  const total = data.reduce((sum, d) => sum + d.amount, 0);

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <div className="relative h-44 w-44 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="amount"
              nameKey="category"
              innerRadius="62%"
              outerRadius="100%"
              paddingAngle={data.length > 1 ? 2 : 0}
              stroke={theme.surface}
              strokeWidth={2}
              startAngle={90}
              endAngle={-270}
              isAnimationActive={false}
              onClick={(slice: { category: string }) => onPick(slice.category)}
              className="cursor-pointer"
            >
              {data.map((d) => <Cell key={d.category} fill={theme.category(d.category)} />)}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as (typeof data)[number];
                return <TooltipBox rows={[{ label: d.category, value: formatMoney(d.amount, currency), color: theme.category(d.category) }]} />;
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">Total</p>
            <p className="text-sm font-bold">{compactMoney(total, currency)}</p>
          </div>
        </div>
      </div>
      <ul className="w-full space-y-1">
        {data.map((d) => (
          <li key={d.category}>
            <button
              className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-800"
              onClick={() => onPick(d.category)}
            >
              <span className="h-3 w-3 shrink-0 rounded" style={{ backgroundColor: theme.category(d.category) }} />
              <span className="min-w-0 flex-1 truncate">{d.category}</span>
              <span className="text-xs text-stone-500 dark:text-stone-400">{Math.round((d.amount / total) * 100)}%</span>
              <span className="w-24 text-right font-semibold">{formatMoney(d.amount, currency)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Spend per day (single series: no legend, the title names it). */
export function DailySpendChart({ byDay, currency }: { byDay: Stats["by_day"]; currency: string }) {
  const theme = chartTheme(useIsDark());
  const data = byDay.map((d) => ({ day: d.day, label: dayShort(d.day), amount: d.amount }));
  return (
    <div className="h-52">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 16, right: 4, bottom: 0, left: 4 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke={theme.grid} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: theme.text, fontSize: 11 }} interval="preserveStartEnd" minTickGap={8} />
          <YAxis hide />
          <Tooltip
            cursor={{ fill: theme.grid, opacity: 0.6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload as (typeof data)[number];
              return <TooltipBox title={dayShort(d.day)} rows={[{ label: "Spent", value: formatMoney(d.amount, currency), color: theme.day }]} />;
            }}
          />
          <Bar dataKey="amount" fill={theme.day} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false}>
            {data.length <= 10 && (
              <LabelList dataKey="amount" position="top" fill={theme.text} fontSize={10} formatter={(v: number) => compactMoney(v, currency)} />
            )}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
