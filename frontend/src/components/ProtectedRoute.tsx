import { Navigate, Outlet } from "react-router-dom";
import { ApiError } from "../api";
import { isUnauthenticated, useAuth } from "../hooks/useAuth";
import { AppShell } from "./AppShell";

export function ProtectedRoute() {
  const auth = useAuth();

  if (auth.isLoading) {
    return (
      <main className="page-wrap flex min-h-screen flex-col items-center justify-center gap-2 text-center">
        <p className="text-4xl" aria-hidden="true">🎒</p>
        <p className="font-semibold">Loading your account…</p>
        {auth.failureCount > 0 && (
          <p className="text-sm text-stone-500 dark:text-stone-400">The server was asleep and is starting up. This can take up to a minute.</p>
        )}
      </main>
    );
  }
  if (auth.isError) {
    if (
      auth.error instanceof ApiError &&
      auth.error.status === 403 &&
      typeof auth.error.detail === "object" &&
      auth.error.detail !== null &&
      "status" in auth.error.detail &&
      auth.error.detail.status === "disabled"
    ) {
      return <Navigate to="/pending" state={{ status: "disabled" }} replace />;
    }
    if (isUnauthenticated(auth.error)) return <Navigate to="/login" replace />;
    return (
      <main className="page-wrap flex min-h-screen flex-col items-center justify-center gap-3 text-center">
        <p className="font-semibold">Could not load your account.</p>
        <p className="max-w-sm text-sm text-stone-500 dark:text-stone-400">
          {auth.error instanceof ApiError ? auth.error.message : "Something went wrong."}
          {auth.error instanceof ApiError && auth.error.status ? ` (error ${auth.error.status})` : ""}
        </p>
        <button className="primary-button" onClick={() => auth.refetch()} disabled={auth.isFetching}>
          {auth.isFetching ? "Trying…" : "Try again"}
        </button>
      </main>
    );
  }
  if (!auth.data) return <main className="page-wrap">Could not load your account.</main>;
  if (auth.data.status !== "approved") return <Navigate to="/pending" replace />;
  return (
    <AppShell user={auth.data}>
      <Outlet />
    </AppShell>
  );
}
