import { Navigate, Outlet } from "react-router-dom";
import { ApiError } from "../api";
import { isUnauthenticated, useAuth } from "../hooks/useAuth";
import { AppShell } from "./AppShell";

export function ProtectedRoute() {
  const auth = useAuth();

  if (auth.isLoading) return <main className="page-wrap">Loading your account…</main>;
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
    return <main className="page-wrap error-text">Could not load your account. Please try again.</main>;
  }
  if (!auth.data) return <main className="page-wrap">Could not load your account.</main>;
  if (auth.data.status !== "approved") return <Navigate to="/pending" replace />;
  return (
    <AppShell user={auth.data}>
      <Outlet />
    </AppShell>
  );
}
