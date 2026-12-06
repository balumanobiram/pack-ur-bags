import { useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Search, X } from "lucide-react";
import { ApiError, api, jsonBody, type NewTripInput, type Trip, type UserOption } from "../api";
import { Avatar } from "../components/Avatar";
import { TripForm } from "../components/TripForm";
import { useAuth } from "../hooks/useAuth";

export function NewTripPage() {
  const user = useAuth().data!;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [guestNames, setGuestNames] = useState<string[]>([]);
  const create = useMutation({
    mutationFn: (input: NewTripInput) => api<Trip>("/api/trips", jsonBody("POST", input)),
    onSuccess: (trip) => {
      queryClient.setQueryData(["trip", trip.id], trip);
      void queryClient.invalidateQueries({ queryKey: ["trips"] });
      navigate(`/trips/${trip.id}`, { replace: true });
    },
  });

  return (
    <section className="mx-auto max-w-xl">
      <Link className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-ink dark:text-stone-400 dark:hover:text-white" to="/trips">
        <ArrowLeft size={16} /> All trips
      </Link>
      <div className="panel p-6 sm:p-8">
        <h1 className="mb-6 text-2xl font-extrabold tracking-tight">New trip</h1>
        <TripForm
          submitLabel="Create trip"
          busy={create.isPending}
          error={create.error ? (create.error instanceof ApiError ? create.error.message : "Could not create the trip.") : ""}
          defaultCurrency={user.default_currency}
          onSubmit={(input) => create.mutate({ ...input, member_user_ids: memberIds, guest_names: guestNames })}
        >
          <MemberPicker meId={user.id} meName={user.name} selected={memberIds} onSelected={setMemberIds} guests={guestNames} onGuests={setGuestNames} />
        </TripForm>
      </div>
    </section>
  );
}

interface MemberPickerProps {
  meId: string;
  meName: string;
  selected: string[];
  onSelected: (ids: string[]) => void;
  guests: string[];
  onGuests: (names: string[]) => void;
}

/** Searchable checklist of approved users, plus guest names typed in. */
function MemberPicker({ meId, meName, selected, onSelected, guests, onGuests }: MemberPickerProps) {
  const [query, setQuery] = useState("");
  const [guest, setGuest] = useState("");
  const [guestError, setGuestError] = useState("");
  const users = useQuery({
    queryKey: ["users", "approved"],
    queryFn: () => api<UserOption[]>("/api/users/approved"),
    staleTime: 60_000,
  });
  const others = (users.data ?? []).filter((u) => u.id !== meId);
  const needle = query.trim().toLowerCase();
  const shown = needle ? others.filter((u) => u.name.toLowerCase().includes(needle)) : others;

  function toggle(id: string) {
    onSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  }

  function addGuest() {
    const name = guest.trim();
    if (!name) return;
    const taken = [meName, ...guests, ...others.filter((u) => selected.includes(u.id)).map((u) => u.name)];
    if (taken.some((n) => n.toLowerCase() === name.toLowerCase())) {
      setGuestError("Someone with this name is already on the trip.");
      return;
    }
    onGuests([...guests, name]);
    setGuest("");
    setGuestError("");
  }

  function onGuestKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      addGuest();
    }
  }

  return (
    <fieldset className="space-y-3 rounded-3xl border border-stone-200 p-4 dark:border-stone-800">
      <legend className="px-1 text-sm font-semibold">Who's going?</legend>
      <div className="flex items-center gap-3 rounded-2xl bg-brand-50 px-3 py-2 dark:bg-brand-500/10">
        <Avatar name={meName} size="sm" />
        <span className="flex-1 text-sm font-medium">{meName} <span className="text-stone-500">(you)</span></span>
        <Check size={16} className="text-brand-500" />
      </div>

      {others.length > 4 && (
        <label className="relative block">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input className="field-input py-2 pl-9 text-sm" placeholder="Search people" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}
      {users.isLoading ? (
        <p className="text-sm text-stone-500">Loading people…</p>
      ) : users.isError ? (
        <p className="error-text">Could not load people.</p>
      ) : others.length === 0 ? (
        <p className="text-sm text-stone-500 dark:text-stone-400">No one else has an approved account yet. Add friends as guests below, or share the app link with them.</p>
      ) : (
        <ul className="max-h-56 space-y-1 overflow-y-auto">
          {shown.map((u) => {
            const checked = selected.includes(u.id);
            return (
              <li key={u.id}>
                <label className={`flex cursor-pointer items-center gap-3 rounded-2xl px-3 py-2 transition hover:bg-stone-50 dark:hover:bg-stone-800 ${checked ? "bg-stone-50 dark:bg-stone-800" : ""}`}>
                  <input type="checkbox" className="h-4 w-4 accent-brand-500" checked={checked} onChange={() => toggle(u.id)} />
                  <Avatar name={u.name} size="sm" />
                  <span className="text-sm font-medium">{u.name}</span>
                </label>
              </li>
            );
          })}
          {shown.length === 0 && <li className="px-3 py-2 text-sm text-stone-500">No one matches “{query}”.</li>}
        </ul>
      )}

      <div className="border-t border-stone-100 pt-3 dark:border-stone-800">
        <div className="flex gap-2">
          <input className="field-input py-2 text-sm" maxLength={120} placeholder="Add a guest (no account) by name" value={guest} onChange={(e) => setGuest(e.target.value)} onKeyDown={onGuestKey} />
          <button type="button" className="secondary-button shrink-0 px-4 py-2 text-sm" onClick={addGuest} disabled={!guest.trim()}>Add</button>
        </div>
        {guestError && <p className="error-text mt-2 text-xs">{guestError}</p>}
        {guests.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {guests.map((name) => (
              <li key={name} className="flex items-center gap-1 rounded-full bg-stone-100 py-1 pl-3 pr-1 text-sm dark:bg-stone-800">
                {name} <span className="text-xs text-stone-500">guest</span>
                <button type="button" className="grid h-6 w-6 place-items-center rounded-full hover:bg-stone-200 dark:hover:bg-stone-700" aria-label={`Remove ${name}`} onClick={() => onGuests(guests.filter((g) => g !== name))}>
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </fieldset>
  );
}
