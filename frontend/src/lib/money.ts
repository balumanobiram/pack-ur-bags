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

/** 12345 + "INR" → "123.45": exact decimal text from the integer (no float division). */
export function decimalString(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const digits = String(Math.abs(Math.trunc(minor))).padStart(decimals + 1, "0");
  const sign = minor < 0 ? "-" : "";
  return decimals ? `${sign}${digits.slice(0, -decimals)}.${digits.slice(-decimals)}` : `${sign}${digits}`;
}

/** 12345600 paise, "INR" → "₹1,23,456". Shows decimals only when there are some. */
export function formatMoney(minor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const exact = decimalString(minor, currency);
  const hasFraction = decimals > 0 && !/\.0+$/.test(exact);
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en", {
      style: "currency",
      currency,
      minimumFractionDigits: hasFraction ? decimals : 0,
      maximumFractionDigits: decimals,
      // Intl formats the exact decimal string (no float rounding).
    }).format(exact as unknown as number);
  } catch {
    return `${currency} ${hasFraction ? exact : exact.replace(/\.0+$/, "")}`;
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
  const exact = decimalString(minor, currency);
  return exact.includes(".") ? exact.replace(/\.?0+$/, "") : exact;
}

/** Valid exchange rate text ("83.42", "0.0033"), or null. */
export function parseRate(text: string | null | undefined): string | null {
  const t = (text ?? "").trim();
  return /^\d+(\.\d+)?$/.test(t) && /[1-9]/.test(t) ? t : null;
}

/** Expense amount in another currency → trip base currency, exactly like the server
 *  (BigInt maths with the rate as written, rounding half up). Preview only; the server recalculates. */
export function convertPreview(minor: number, from: string, to: string, rateText: string): number {
  const [whole, fraction = ""] = rateText.split(".");
  const rateScaled = BigInt(whole + fraction); // rate × 10^fraction.length
  const shift = currencyDecimals(to) - currencyDecimals(from) - fraction.length;
  let numerator = BigInt(minor) * rateScaled;
  let denominator = 1n;
  if (shift >= 0) numerator *= 10n ** BigInt(shift);
  else denominator = 10n ** BigInt(-shift);
  return Number((numerator * 2n + denominator) / (2n * denominator)); // round half up
}

/** "300" (1 base = 300 VND) → "0.0033333333" (1 VND = x base), rounded half up to 10 decimals,
 *  exactly like the server does it. */
export function invertRate(perBase: string): string | null {
  const t = parseRate(perBase);
  if (!t) return null;
  const [whole, fraction = ""] = t.split(".");
  const denominator = BigInt(whole + fraction);
  const numerator = 10n ** BigInt(10 + fraction.length);
  const scaled = (numerator * 2n + denominator) / (2n * denominator); // × 10^10, half up
  const digits = scaled.toString().padStart(11, "0");
  return `${digits.slice(0, -10)}.${digits.slice(-10)}`.replace(/\.?0+$/, "") || "0";
}

/** The trip's fixed rate for a currency as "1 currency = x base", or null. */
export function tripRate(fxRates: Record<string, string> | undefined, currency: string): string | null {
  const perBase = fxRates?.[currency];
  return perBase ? invertRate(perBase) : null;
}

/** "1 USD = ₹83.42" (the rate as exact text; display only). */
export function formatRate(from: string, to: string, rate: string | number): string {
  const text = String(rate);
  let shown: string;
  try {
    shown = new Intl.NumberFormat(to === "INR" ? "en-IN" : "en", {
      style: "currency",
      currency: to,
      maximumFractionDigits: /^0\./.test(text) ? 6 : 4,
    }).format(text as unknown as number);
  } catch {
    shown = `${to} ${text}`;
  }
  return `1 ${from} = ${shown}`;
}
