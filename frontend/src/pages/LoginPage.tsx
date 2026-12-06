import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { ApiError, api, type AuthResponse, type User } from "../api";

type Mode = "login" | "signup";

export function LoginPage() {
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (payload: { path: string; body: Record<string, string> }) =>
      api<AuthResponse>(payload.path, { method: "POST", body: JSON.stringify(payload.body) }),
    onSuccess: async (result) => {
      setError("");
      setNotice(result.message ?? "");
      queryClient.setQueryData(["me"], result.user);
      if (result.user.status === "disabled") {
        navigate("/pending", { state: { status: "disabled" }, replace: true });
      } else if (result.user.status === "pending" || result.user.status === "denied") {
        navigate("/pending", { replace: true });
      } else {
        await queryClient.invalidateQueries({ queryKey: ["me"] });
        const from = (location.state as { from?: string } | null)?.from ?? "/trips";
        navigate(from, { replace: true });
      }
    },
    onError: (reason) => {
      setNotice("");
      setError(reason instanceof ApiError ? reason.message : "Something went wrong. Please try again.");
    },
  });

  // Already logged in? Skip the form. If this check fails (not logged in, or the server is
  // asleep), the form simply stays on screen.
  const session = useQuery({
    queryKey: ["me"],
    queryFn: () => api<User>("/api/auth/me"),
    retry: false,
    staleTime: 30_000,
  });
  if (session.data && !mutation.isPending) {
    if (session.data.status === "approved") {
      const from = (location.state as { from?: string } | null)?.from ?? "/trips";
      return <Navigate to={from} replace />;
    }
    return <Navigate to="/pending" state={{ status: session.data.status }} replace />;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const isSignup = mode === "signup";
    mutation.mutate({
      path: isSignup ? "/api/auth/signup" : "/api/auth/login",
      body: isSignup ? { name, email, password } : { email, password },
    });
  }

  return (
    <main className="page-wrap flex min-h-screen items-center justify-center py-10">
      <section className="panel w-full max-w-md p-6 sm:p-9">
        <div className="mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-brand-500 text-2xl shadow-glow">🎒</div>
        <Link className="mb-1 inline-block text-3xl font-extrabold tracking-tight text-brand-500" to="/">
          Pack ur Bags
        </Link>
        <p className="mb-6 text-sm text-stone-500 dark:text-stone-400">A private place for your group to plan trips.</p>
        <div className="mb-6 grid grid-cols-2 rounded-full bg-stone-100 p-1 dark:bg-stone-800">
          {(["login", "signup"] as const).map((tab) => (
            <button
              key={tab}
              className={`rounded-full px-3 py-2 text-sm font-semibold capitalize transition ${mode === tab ? "bg-white text-ink shadow-soft dark:bg-stone-700 dark:text-white" : "text-stone-500 dark:text-stone-400"}`}
              onClick={() => { setMode(tab); setError(""); setNotice(""); }}
              type="button"
            >
              {tab === "login" ? "Log in" : "Create account"}
            </button>
          ))}
        </div>
        <form className="space-y-4" onSubmit={submit}>
          {mode === "signup" && (
            <label className="field-label">
              Name
              <input className="field-input" autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} />
            </label>
          )}
          <label className="field-label">
            Email
            <input className="field-input" autoComplete="email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="field-label">
            Password
            <input className="field-input" autoComplete={mode === "signup" ? "new-password" : "current-password"} type="password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error && <p className="error-text" role="alert">{error}</p>}
          {notice && <p className="success-text" role="status">{notice}</p>}
          <button className="primary-button w-full" disabled={mutation.isPending}>
            {mutation.isPending ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}
          </button>
        </form>
        {mode === "signup" && (
          <p className="mt-4 text-xs leading-5 text-stone-500 dark:text-stone-400">New accounts need admin approval before they can use the app.</p>
        )}
      </section>
    </main>
  );
}
