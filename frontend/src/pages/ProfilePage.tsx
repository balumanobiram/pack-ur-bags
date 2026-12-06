import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, type User } from "../api";
import { useAuth } from "../hooks/useAuth";
import { CURRENCIES } from "../lib/money";

export function ProfilePage() {
  const auth = useAuth();
  const user = auth.data!;
  const [name, setName] = useState(user.name);
  const [upiId, setUpiId] = useState(user.upi_id ?? "");
  const [currency, setCurrency] = useState(user.default_currency);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => api<User>("/api/auth/me", {
      method: "PATCH",
      body: JSON.stringify({ name, upi_id: upiId || null, default_currency: currency }),
    }),
    onSuccess: (updated) => {
      queryClient.setQueryData(["me"], updated);
      setMessage("Profile saved.");
      setError("");
    },
    onError: (reason) => {
      setError(reason instanceof ApiError ? reason.message : "Could not save your profile.");
      setMessage("");
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate();
  }

  return (
    <section className="panel mx-auto max-w-xl p-6 sm:p-8">
      <h1 className="mb-6 text-2xl font-extrabold tracking-tight">Profile</h1>
      <form className="space-y-4" onSubmit={submit}>
        <label className="field-label">Name<input className="field-input" value={name} onChange={(event) => setName(event.target.value)} required /></label>
        <label className="field-label">Email<input className="field-input opacity-70" value={user.email} disabled /></label>
        <label className="field-label">UPI ID<input className="field-input" placeholder="name@bank" value={upiId} onChange={(event) => setUpiId(event.target.value)} /></label>
        <label className="field-label">Default currency
          <select className="field-input" value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {!CURRENCIES.includes(currency) && <option value={currency}>{currency}</option>}
            {CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </label>
        {error && <p className="error-text">{error}</p>}
        {message && <p className="success-text">{message}</p>}
        <button className="primary-button" disabled={mutation.isPending}>{mutation.isPending ? "Saving…" : "Save profile"}</button>
      </form>
    </section>
  );
}
