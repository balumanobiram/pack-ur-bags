import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { allCurrencies, currencyName } from "../lib/money";

/** Currency dropdown: common currencies first, with a search box for the rest. */
export function CurrencySelect({ value, onChange, id }: { value: string; onChange: (code: string) => void; id?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const options = useMemo(() => allCurrencies().map((code) => ({ code, name: currencyName(code) })), []);
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? options.filter((o) => o.code.toLowerCase().includes(needle) || o.name.toLowerCase().includes(needle))
    : options;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function pick(code: string) {
    onChange(code);
    setOpen(false);
    setQuery("");
  }

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        id={id}
        className="field-input flex items-center justify-between text-left"
        onClick={() => setOpen(!open)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="truncate"><span className="font-semibold">{value}</span> <span className="text-stone-500">{currencyName(value)}</span></span>
        <ChevronDown size={18} className="shrink-0 text-stone-400" />
      </button>
      {open && (
        <div className="panel absolute left-0 top-full z-40 mt-2 w-72 max-w-[calc(100vw-3rem)] p-2">
          <label className="relative block">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              autoFocus
              className="field-input py-2 pl-9 text-sm"
              placeholder="Search currency"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (shown[0]) pick(shown[0].code);
                }
                if (e.key === "Escape") setOpen(false);
              }}
            />
          </label>
          <ul className="mt-2 max-h-60 overflow-y-auto" role="listbox">
            {shown.map((o) => (
              <li key={o.code}>
                <button
                  type="button"
                  role="option"
                  aria-selected={o.code === value}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800 ${o.code === value ? "bg-brand-50 font-semibold dark:bg-brand-500/15" : ""}`}
                  onClick={() => pick(o.code)}
                >
                  <span className="w-10 font-semibold">{o.code}</span>
                  <span className="truncate text-stone-500 dark:text-stone-400">{o.name}</span>
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-3 py-2 text-sm text-stone-500">No currency matches “{query}”.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
