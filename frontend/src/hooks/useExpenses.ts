import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Expense, type Member, type Trip } from "../api";

export function expensesKey(tripId: string) {
  return ["trip", tripId, "expenses"];
}

/** Trip expenses, re-fetched every 10 s while the page is visible. */
export function useExpenses(tripId: string) {
  return useQuery({
    queryKey: expensesKey(tripId),
    queryFn: () => api<Expense[]>(`/api/trips/${tripId}/expenses`),
    refetchInterval: 10_000,
  });
}

/** After saving: refresh everything about this trip right away (expenses, balances, stats…). */
export function useRefreshExpenses(tripId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["trip", tripId] });
}

export function memberMap(trip: Trip): Map<string, Member> {
  return new Map(trip.members.map((m) => [m.id, m]));
}

/** "Asha", "Asha & Ravi", "Asha + 2 others" */
export function payerLabel(expense: Expense, members: Map<string, Member>): string {
  const names = expense.payers.map((p) => members.get(p.member_id)?.name ?? "Someone");
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names[0]} + ${names.length - 1} others`;
}

/** The viewer's position on one expense, in base currency: >0 lent, <0 owes. */
export function myNet(expense: Expense): number {
  return expense.my_paid_base - expense.my_share_base;
}

export function lastCurrencyKey(tripId: string) {
  return `tripsplit:lastCurrency:${tripId}`;
}
