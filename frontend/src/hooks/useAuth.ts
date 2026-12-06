import { useQuery } from "@tanstack/react-query";
import { ApiError, api, retryWhileWaking, type User } from "../api";

export function useAuth() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api<User>("/api/auth/me"),
    retry: retryWhileWaking,
    retryDelay: 4000,
    staleTime: 30_000,
  });
}

export function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}
