import { useQuery } from "@tanstack/react-query";
import { api, type Balances, type Settlement, type Spending, type Stats } from "../api";

// All keys start with ["trip", id] so one invalidation after any save refreshes them all.
const LIVE = { refetchInterval: 10_000 } as const;

export function useBalances(tripId: string) {
  return useQuery({ queryKey: ["trip", tripId, "balances"], queryFn: () => api<Balances>(`/api/trips/${tripId}/balances`), ...LIVE });
}

export function useSettlements(tripId: string) {
  return useQuery({ queryKey: ["trip", tripId, "settlements"], queryFn: () => api<Settlement[]>(`/api/trips/${tripId}/settlements`), ...LIVE });
}

export function useStats(tripId: string) {
  return useQuery({ queryKey: ["trip", tripId, "stats"], queryFn: () => api<Stats>(`/api/trips/${tripId}/stats`), ...LIVE });
}

/** WhatsApp message asking someone to pay back. */
export function whatsappReminder(opts: { from: string; to: string; amount: string; trip: string; upiId: string | null }): string {
  const text =
    `Hi ${opts.from}! Quick reminder from our trip "${opts.trip}": you owe ${opts.to} ${opts.amount}.` +
    (opts.upiId ? `\nUPI ID: ${opts.upiId}` : "") +
    "\nThanks! 🙏";
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function useSpending(tripId: string) {
  return useQuery({ queryKey: ["trip", tripId, "spending"], queryFn: () => api<Spending>(`/api/trips/${tripId}/spending`), ...LIVE });
}
