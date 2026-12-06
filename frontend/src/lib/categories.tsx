import { BedDouble, Car, Plane, Receipt, ShoppingBag, Ticket, Utensils, type LucideIcon } from "lucide-react";

// Fixed list, same as CATEGORIES in backend/app/models.py.
export const CATEGORIES = ["Food", "Stay", "Travel", "Local transport", "Activities", "Shopping", "Other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_STYLE: Record<string, { icon: LucideIcon; tile: string }> = {
  Food: { icon: Utensils, tile: "bg-orange-100 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300" },
  Stay: { icon: BedDouble, tile: "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300" },
  Travel: { icon: Plane, tile: "bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300" },
  "Local transport": { icon: Car, tile: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  Activities: { icon: Ticket, tile: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300" },
  Shopping: { icon: ShoppingBag, tile: "bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" },
  Other: { icon: Receipt, tile: "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300" },
};

export function CategoryIcon({ category, size = "md" }: { category: string; size?: "sm" | "md" }) {
  const style = CATEGORY_STYLE[category] ?? CATEGORY_STYLE.Other;
  const Icon = style.icon;
  const box = size === "sm" ? "h-9 w-9 rounded-xl" : "h-11 w-11 rounded-2xl";
  return (
    <span className={`grid shrink-0 place-items-center ${box} ${style.tile}`} aria-hidden="true">
      <Icon size={size === "sm" ? 17 : 20} />
    </span>
  );
}
