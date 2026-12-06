// Copy of backend/app/logic/splits.py, for the live preview in the expense form.
// The server always recalculates; keep the two in step. Integer maths only (BigInt), no floats.

export type SplitType = "equal" | "exact" | "percent" | "shares";
export const SPLIT_TYPES: SplitType[] = ["equal", "exact", "percent", "shares"];

export class SplitError extends Error {}

const SCALE_DIGITS = 4; // percents and shares may have up to 4 decimals
const SCALE = 10n ** BigInt(SCALE_DIGITS);

/** "33.33" → 333300n (×10⁴). Throws SplitError for anything else. */
function scaled(value: string | number): bigint {
  const text = String(value).trim();
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text) ?? /^()\.(\d+)$/.exec(text);
  if (!match) {
    if (/^-/.test(text)) throw new SplitError("Values cannot be negative");
    throw new SplitError(`Not a number: ${text || "(empty)"}`);
  }
  const fraction = (match[2] ?? "").replace(/0+$/, "");
  if (fraction.length > SCALE_DIGITS) throw new SplitError(`Use at most ${SCALE_DIGITS} decimals`);
  return BigInt(match[1] || "0") * SCALE + BigInt(fraction.padEnd(SCALE_DIGITS, "0") || "0");
}

/** Split total in proportion to weights (order matters for leftovers); weight-0 members get 0. */
export function allocate(total: number, weights: Record<string, string | number>): Record<string, number> {
  const keys = Object.keys(weights);
  const numbers = keys.map((key) => scaled(weights[key]));
  const sum = numbers.reduce((a, b) => a + b, 0n);
  if (sum <= 0n) {
    if (total === 0) return Object.fromEntries(keys.map((key) => [key, 0]));
    throw new SplitError("At least one person needs a share");
  }
  const big = BigInt(total);
  const parts = numbers.map((weight) => (big * weight) / sum);
  const receivers = numbers.flatMap((weight, index) => (weight > 0n ? [index] : []));
  let leftover = big - parts.reduce((a, b) => a + b, 0n);
  for (let i = 0; leftover > 0n; i += 1, leftover -= 1n) parts[receivers[i % receivers.length]] += 1n;
  return Object.fromEntries(keys.map((key, index) => [key, Number(parts[index])]));
}

/**
 * Who owes what. memberIds are the people included (others are left out), in order.
 * values: exact → amount in smallest units; percent → percent; shares → share count.
 */
export function split(
  total: number,
  type: SplitType,
  memberIds: string[],
  values: Record<string, string | number> = {},
): Record<string, number> {
  if (total < 0) throw new SplitError("The amount cannot be negative");
  if (memberIds.length === 0) throw new SplitError("Pick at least one person to split with");
  if (new Set(memberIds).size !== memberIds.length) throw new SplitError("Each person can appear only once");

  if (type === "equal") return allocate(total, Object.fromEntries(memberIds.map((id) => [id, 1])));

  const missing = memberIds.some((id) => values[id] === undefined || String(values[id]).trim() === "");
  if (missing) throw new SplitError("Enter a value for everyone in the split");
  const picked = Object.fromEntries(memberIds.map((id) => [id, values[id]]));

  if (type === "exact") {
    const amounts = memberIds.map((id) => scaled(picked[id]));
    if (amounts.some((amount) => amount % SCALE !== 0n)) throw new SplitError("Exact amounts must be whole smallest units");
    const entered = Number(amounts.reduce((a, b) => a + b, 0n) / SCALE);
    if (entered !== total) throw new SplitError(`Exact amounts add up to ${entered}, but the total is ${total}`);
    return Object.fromEntries(memberIds.map((id, index) => [id, Number(amounts[index] / SCALE)]));
  }

  if (type === "percent") {
    const sum = memberIds.map((id) => scaled(picked[id])).reduce((a, b) => a + b, 0n);
    if (sum !== 100n * SCALE) {
      const shown = (Number(sum) / Number(SCALE)).toString();
      throw new SplitError(`Percentages add up to ${shown}%, not 100%`);
    }
    return allocate(total, picked);
  }

  const sum = memberIds.map((id) => scaled(picked[id])).reduce((a, b) => a + b, 0n);
  if (sum <= 0n) throw new SplitError("Give at least one person a share");
  return allocate(total, picked);
}
