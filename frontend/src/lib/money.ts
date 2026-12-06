// Money is always an integer in the smallest unit (paise, cents). Floats are used only to display.

export const CURRENCIES = [
  "INR", "USD", "EUR", "GBP", "AED", "SGD", "THB", "MYR", "IDR", "VND",
  "JPY", "AUD", "NZD", "CAD", "CHF", "LKR", "NPR", "BDT", "MVR", "QAR", "SAR", "HKD",
];

/** Every ISO currency the browser knows, common ones first (for the searchable picker). */
export function allCurrencies(): string[] {
  const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : [];
  return [...CURRENCIES, ...known.filter((code) => !CURRENCIES.includes(code))];
}

let currencyNames: Intl.DisplayNames | null = null;

/** "INR" → "Indian Rupee". */
export function currencyName(code: string): string {
  try {
    currencyNames ??= new Intl.DisplayNames(["en"], { type: "currency" });
    return currencyNames.of(code) ?? code;
  } catch {
    return code;
  }
}

// Same rule as backend/app/logic/money.py: these have no minor unit here; everything else has 2.
const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "IDR"]);

export function currencyDecimals(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

/** 12345600 paise, "INR" → "₹1,23,456". Shows decimals only when there are some. */
export function formatMoney(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const factor = 10 ** decimals;
  const hasFraction = minor % factor !== 0;
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en", {
      style: "currency",
      currency,
      minimumFractionDigits: hasFraction ? decimals : 0,
      maximumFractionDigits: decimals,
    }).format(minor / factor);
  } catch {
    return `${currency} ${(minor / factor).toFixed(hasFraction ? decimals : 0)}`;
  }
}

/** "1,234.5" + "INR" → 123450. Returns null if the text is not a valid amount. */
export function toMinor(text: string, currency: string): number | null {
  const cleaned = text.replace(/[,\s]/g, "");
  const match = /^(\d+)(?:\.(\d*))?$/.exec(cleaned);
  if (!match) return null;
  const decimals = currencyDecimals(currency);
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) return null;
  const minor = Number(match[1]) * 10 ** decimals + Number(fraction.padEnd(decimals, "0") || "0");
  return Number.isSafeInteger(minor) ? minor : null;
}

/** 123450 + "INR" → "1234.5", for putting an amount back into an input. */
export function fromMinor(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  if (decimals === 0) return String(minor);
  const factor = 10 ** decimals;
  const whole = Math.trunc(minor / factor);
  const fraction = String(Math.abs(minor % factor)).padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** Expense amount in another currency → trip base currency (preview only; the server does the real maths). */
export function convertPreview(minor: number, from: string, to: string, rate: number): number {
  return Math.round(minor * rate * 10 ** (currencyDecimals(to) - currencyDecimals(from)));
}

/** "1 USD = ₹83.42" */
export function formatRate(from: string, to: string, rate: number): string {
  let shown: string;
  try {
    shown = new Intl.NumberFormat(to === "INR" ? "en-IN" : "en", {
      style: "currency",
      currency: to,
      maximumFractionDigits: rate < 1 ? 6 : 4,
    }).format(rate);
  } catch {
    shown = `${to} ${rate}`;
  }
  return `1 ${from} = ${shown}`;
}
