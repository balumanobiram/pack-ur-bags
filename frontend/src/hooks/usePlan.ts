import { useQuery } from "@tanstack/react-query";
import { api, type PlanItem } from "../api";

export function planKey(tripId: string) {
  return ["trip", tripId, "plan"];
}

/** The trip plan, sorted by day and order; re-fetched every 10 s while visible. */
export function usePlan(tripId: string) {
  return useQuery({ queryKey: planKey(tripId), queryFn: () => api<PlanItem[]>(`/api/trips/${tripId}/plan`), refetchInterval: 10_000 });
}
