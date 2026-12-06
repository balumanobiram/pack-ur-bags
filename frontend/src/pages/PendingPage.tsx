import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ApiError, api, retryWhileWaking, type User } from "../api";

export function PendingPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const stateStatus = (location.state as { status?: string } | null)?.status;
  const [checked, setChecked] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [checkError, setCheckError] = useState("");
  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api<User>("/api/auth/me"),
    retry: retryWhileWaking,
    retryDelay: 4000,
  });

  async function checkAgain() {
    setChecked(true);
    setCheckError("");
    const result = await me.refetch();
    if (result.data?.status === "approved") {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      navigate("/trips", { replace: true });
    } else if (result.isError) {
      setCheckError("Could not check your status. Try again in a moment.");
    }
  }

  async function logout() {
    try {
      await api("/api/auth/logout", { method: "POST" });
      queryClient.clear();
      navigate("/login", { replace: true });
    } catch (reason) {
      setLogoutError(reason instanceof ApiError ? reason.message : "Could not log out. Please try again.");
    }
  }

  const statusValue = stateStatus ?? me.data?.status;
  if (statusValue === "approved") return <Navigate to="/trips" replace />;
  if (me.isError && !stateStatus) {
    return <Navigate to="/login" replace />;
  }
  const denied = statusValue === "denied";
  const disabled = statusValue === "disabled";

  return (
    <main className="page-wrap flex min-h-screen items-center justify-center py-10">
      <section className="panel w-full max-w-lg p-6 text-center sm:p-9">
        <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-3xl bg-brand-50 text-3xl dark:bg-brand-500/15">{disabled ? "🔒" : denied ? "🙅" : "⏳"}</div>
        <h1 className="text-2xl font-bold">{disabled ? "Account disabled" : denied ? "Request not approved" : "Almost there"}</h1>
        <p className="my-4 text-stone-500 dark:text-stone-400">
          {disabled
            ? "Your account is disabled. Please contact the admin."
            : denied
              ? "Your request was not approved."
              : "Your account is waiting for approval by the admin"}
        </p>
        {!denied && !disabled && (
          <button className="secondary-button mr-2" onClick={checkAgain} disabled={me.isFetching}>
            {me.isFetching ? "Checking…" : "Check again"}
          </button>
        )}
        {checked && statusValue === "pending" && <p className="mt-3 text-sm text-stone-500">Still waiting for approval.</p>}
        {checkError && <p className="mt-3 error-text">{checkError}</p>}
        <button className="secondary-button mt-2" onClick={logout}>Log out</button>
        {logoutError && <p className="mt-3 error-text">{logoutError}</p>}
      </section>
    </main>
  );
}
