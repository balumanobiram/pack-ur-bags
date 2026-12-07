import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { ArrowLeft, BookUser, ChevronRight, Download, Link2, ListChecks, MessageCircle, NotebookPen, Pencil, Plus, Printer, Settings, UserPlus, Users, Vote, Wallet, X } from "lucide-react";
import { ApiError, api, jsonBody, type Member, type Trip, type TripInput, type UserOption } from "../../api";
import { Avatar } from "../../components/Avatar";
import { CurrencySelect } from "../../components/CurrencySelect";
import { TripForm } from "../../components/TripForm";
import { parseRate } from "../../lib/money";
import { useAuth } from "../../hooks/useAuth";
import { whatsappInviteLink } from "../../hooks/useTrips";
import { useTrip } from "./TripLayout";

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

/** After any change, re-fetch this trip and the trip list right away. */
function useRefreshTrip(tripId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["trip", tripId] }),
      queryClient.invalidateQueries({ queryKey: ["trips"] }),
    ]);
}

function BackToMore() {
  return (
    <Link className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-ink dark:text-stone-400 dark:hover:text-white" to=".." relative="path">
      <ArrowLeft size={16} /> More
    </Link>
  );
}

// ---------------- More: menu ----------------

export function MoreTab() {
  const trip = useTrip();
  const activeCount = trip.members.filter((m) => m.active).length;
  const rows = [
    { to: "../spending", icon: Wallet, title: "Who spent what", detail: "What the trip has cost each person" },
    { to: "checklist", icon: ListChecks, title: "Packing checklist", detail: "Who brings what — tick off as you pack" },
    { to: "polls", icon: Vote, title: "Polls", detail: "Vote on plans together" },
    { to: "documents", icon: BookUser, title: "Travel documents", detail: "Passports, visas, insurance — with expiry warnings" },
    { to: "journal", icon: NotebookPen, title: "Trip journal", detail: "A few lines about each day" },
    { to: "../print", icon: Printer, title: "Printable itinerary", detail: "Save the whole plan as a PDF for offline" },
    ...(trip.can_manage
      ? [
          { to: "members", icon: Users, title: "Members", detail: `${activeCount} on this trip · add, rename, UPI IDs` },
          { to: "settings", icon: Settings, title: "Trip settings", detail: "Name, dates, currency, budget, archive, delete" },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      {rows.length > 0 && (
        <nav className="panel divide-y divide-stone-100 overflow-hidden dark:divide-stone-800">
          {rows.map(({ to, icon: Icon, title, detail }) => (
            <Link key={to} to={to} className="flex items-center gap-4 p-4 transition hover:bg-stone-50 dark:hover:bg-stone-800/60">
              <span className="grid h-10 w-10 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300"><Icon size={20} /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{title}</span>
                <span className="block truncate text-sm text-stone-500 dark:text-stone-400">{detail}</span>
              </span>
              <ChevronRight size={18} className="text-stone-400" />
            </Link>
          ))}
        </nav>
      )}
      {!trip.can_manage && (
        <p className="notice">Only the person who created this trip, or an admin, can change its members and settings.</p>
      )}
      <a className="panel flex items-center gap-4 p-4 transition hover:bg-stone-50 dark:hover:bg-stone-800/60" href={`/api/trips/${trip.id}/export.csv`} download>
        <span className="grid h-10 w-10 place-items-center rounded-2xl bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300"><Download size={20} /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Export expenses (CSV)</span>
          <span className="block truncate text-sm text-stone-500 dark:text-stone-400">Every expense and each person's share — opens in Excel or Sheets</span>
        </span>
        <ChevronRight size={18} className="text-stone-400" />
      </a>
      <a className="panel flex items-center gap-4 p-4 transition hover:bg-stone-50 dark:hover:bg-stone-800/60" href={whatsappInviteLink()} target="_blank" rel="noreferrer">
        <span className="grid h-10 w-10 place-items-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300"><MessageCircle size={20} /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Share app link on WhatsApp</span>
          <span className="block truncate text-sm text-stone-500 dark:text-stone-400">Friends sign up, then wait for admin approval</span>
        </span>
        <ChevronRight size={18} className="text-stone-400" />
      </a>
    </div>
  );
}

// ---------------- More > Members ----------------

export function MembersPage() {
  const trip = useTrip();
  const me = useAuth().data!;
  const refresh = useRefreshTrip(trip.id);
  const [userId, setUserId] = useState("");
  const [guestName, setGuestName] = useState("");
  const users = useQuery({
    queryKey: ["users", "approved"],
    queryFn: () => api<UserOption[]>("/api/users/approved"),
    staleTime: 60_000,
    enabled: trip.can_manage,
  });
  const addMember = useMutation({
    mutationFn: (body: { user_id: string } | { guest_name: string }) =>
      api<Member>(`/api/trips/${trip.id}/members`, jsonBody("POST", body)),
    onSuccess: refresh,
  });
  const setActive = useMutation({
    mutationFn: ({ member, active }: { member: Member; active: boolean }) =>
      api<Member>(`/api/trips/${trip.id}/members/${member.id}`, jsonBody("PATCH", { active })),
    onSuccess: refresh,
  });

  if (!trip.can_manage) return <Navigate to=".." relative="path" replace />;

  const active = trip.members.filter((m) => m.active);
  const inactive = trip.members.filter((m) => !m.active);
  const activeUserIds = new Set(active.map((m) => m.user_id));
  const pickable = (users.data ?? []).filter((u) => !activeUserIds.has(u.id));
  const error = addMember.error ?? setActive.error;

  function addUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (userId) addMember.mutate({ user_id: userId }, { onSuccess: () => setUserId("") });
  }

  function addGuest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (guestName.trim()) addMember.mutate({ guest_name: guestName.trim() }, { onSuccess: () => setGuestName("") });
  }

  function deactivate(member: Member) {
    if (window.confirm(`Deactivate ${member.name}? Their expenses stay, but they will no longer see this trip.`)) {
      setActive.mutate({ member, active: false });
    }
  }

  return (
    <div className="space-y-4">
      <BackToMore />
      <section className="panel p-5">
        <h2 className="mb-1 text-lg font-bold">Members</h2>
        <p className="mb-3 text-sm text-stone-500 dark:text-stone-400">Members are never deleted, so expense history stays correct. Deactivate someone instead.</p>
        <ul className="divide-y divide-stone-100 dark:divide-stone-800">
          {active.map((member) => (
            <MemberRow
              key={member.id}
              trip={trip}
              member={member}
              isMe={member.user_id === me.id}
              users={users.data ?? []}
              onDeactivate={member.user_id === trip.created_by ? undefined : () => deactivate(member)}
            />
          ))}
        </ul>

        <div className="mt-4 space-y-3 border-t border-stone-100 pt-4 dark:border-stone-800">
          <form className="flex gap-2" onSubmit={addUser}>
            <select className="field-input" value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Pick a person to add">
              <option value="">{users.isLoading ? "Loading people…" : pickable.length ? "Add someone with an account…" : "Everyone is already on this trip"}</option>
              {pickable.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <button className="primary-button shrink-0" disabled={!userId || addMember.isPending}>
              <UserPlus size={18} /> Add
            </button>
          </form>
          <form className="flex gap-2" onSubmit={addGuest}>
            <input className="field-input" maxLength={120} placeholder="Or add a guest by name" value={guestName} onChange={(e) => setGuestName(e.target.value)} />
            <button className="secondary-button shrink-0" disabled={!guestName.trim() || addMember.isPending}>Add guest</button>
          </form>
          {users.isError && <p className="error-text">Could not load the list of people. Please try again.</p>}
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Guests are friends without an account. Once they sign up, link the guest to their account with ✎ — their expenses carry over.
          </p>
        </div>
        {error && <p className="error-text mt-3" role="alert">{errorText(error, "Could not update members.")}</p>}
      </section>

      {inactive.length > 0 && (
        <section className="panel p-5">
          <h2 className="mb-3 text-lg font-bold">Inactive</h2>
          <ul className="divide-y divide-stone-100 dark:divide-stone-800">
            {inactive.map((member) => (
              <li key={member.id} className="flex items-center gap-3 py-2.5 opacity-70">
                <Avatar name={member.name} color={member.color} />
                <span className="min-w-0 flex-1 truncate font-medium">{member.name}</span>
                <button className="soft-button" disabled={setActive.isPending} onClick={() => setActive.mutate({ member, active: true })}>
                  Reactivate
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

interface MemberRowProps {
  trip: Trip;
  member: Member;
  isMe: boolean;
  users: UserOption[];
  onDeactivate?: () => void;
}

function MemberRow({ trip, member, isMe, users, onDeactivate }: MemberRowProps) {
  const refresh = useRefreshTrip(trip.id);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(member.name);
  const [upiId, setUpiId] = useState(member.upi_id ?? "");
  const [linkUserId, setLinkUserId] = useState("");
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<Member>(`/api/trips/${trip.id}/members/${member.id}`, jsonBody("PATCH", body)),
    onSuccess: async () => {
      setEditing(false);
      setLinkUserId("");
      await refresh();
    },
  });
  const memberUserIds = new Set(trip.members.map((m) => m.user_id));
  const linkable = users.filter((u) => !memberUserIds.has(u.id));

  function startEditing() {
    setName(member.name);
    setUpiId(member.upi_id ?? "");
    save.reset();
    setEditing(true);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: Record<string, unknown> = {};
    if (name.trim() !== member.name) body.name = name.trim();
    if ((upiId.trim() || null) !== member.upi_id) body.upi_id = upiId.trim() || null;
    if (linkUserId) body.user_id = linkUserId;
    if (Object.keys(body).length === 0) setEditing(false);
    else save.mutate(body);
  }

  const subtitle = member.is_guest
    ? "Guest — no account"
    : [member.user_id === trip.created_by ? "Created the trip" : null, member.upi_id].filter(Boolean).join(" · ");

  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <Avatar name={member.name} color={member.color} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {member.name}
            {isMe && <span className="ml-1 text-xs text-stone-500">(you)</span>}
          </p>
          {subtitle && <p className="truncate text-xs text-stone-500 dark:text-stone-400">{subtitle}</p>}
        </div>
        {!editing && (
          <button className="icon-button" aria-label={`Edit ${member.name}`} onClick={startEditing}>
            <Pencil size={16} />
          </button>
        )}
      </div>
      {editing && (
        <form className="mt-3 space-y-3 rounded-2xl bg-stone-50 p-3 dark:bg-stone-800/50" onSubmit={submit}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field-label">Name<input className="field-input" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="field-label">UPI ID<input className="field-input" placeholder="name@bank" maxLength={120} value={upiId} onChange={(e) => setUpiId(e.target.value)} /></label>
          </div>
          {member.is_guest && (
            <label className="field-label">
              <span className="flex items-center gap-1"><Link2 size={14} /> Link to an account</span>
              <select className="field-input" value={linkUserId} onChange={(e) => setLinkUserId(e.target.value)}>
                <option value="">{linkable.length ? "Keep as guest" : "No unlinked accounts"}</option>
                {linkable.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>
          )}
          {save.error && <p className="error-text">{errorText(save.error, "Could not save.")}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button className="primary-button px-4 py-2 text-sm" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</button>
            <button type="button" className="secondary-button px-4 py-2 text-sm" onClick={() => setEditing(false)}>Cancel</button>
            {onDeactivate && (
              <button type="button" className="ml-auto text-sm font-semibold text-red-600 hover:underline dark:text-red-400" onClick={onDeactivate}>
                Deactivate
              </button>
            )}
          </div>
        </form>
      )}
    </li>
  );
}

// ---------------- More > Trip settings ----------------

export function TripSettingsPage() {
  const trip = useTrip();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const refresh = useRefreshTrip(trip.id);
  const [saved, setSaved] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const update = useMutation({
    mutationFn: (input: TripInput) => api<Trip>(`/api/trips/${trip.id}`, jsonBody("PATCH", input)),
    onSuccess: async () => {
      setSaved(true);
      await refresh();
    },
  });
  const archive = useMutation({
    mutationFn: (archived: boolean) => api<Trip>(`/api/trips/${trip.id}/archive`, jsonBody("POST", { archived })),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api<void>(`/api/trips/${trip.id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["trip", trip.id] });
      void queryClient.invalidateQueries({ queryKey: ["trips"] });
      navigate("/trips", { replace: true });
    },
  });

  if (!trip.can_manage) return <Navigate to=".." relative="path" replace />;

  return (
    <div className="space-y-4">
      <BackToMore />
      <section className="panel p-5">
        <h2 className="mb-4 text-lg font-bold">Trip settings</h2>
        <TripForm
          initial={trip}
          submitLabel="Save changes"
          busy={update.isPending}
          error={update.error ? errorText(update.error, "Could not save the trip.") : ""}
          onSubmit={(input) => {
            setSaved(false);
            update.mutate(input);
          }}
        />
        {saved && !update.isPending && <p className="success-text mt-3">Saved.</p>}
      </section>

      <FixedRatesSection trip={trip} />

      <section className="panel p-5">
        <h2 className="text-lg font-bold">{trip.archived ? "Archived" : "Archive"}</h2>
        <p className="mb-3 text-sm text-stone-500 dark:text-stone-400">
          {trip.archived ? "This trip is archived. Bring it back to the main list any time." : "Moves the trip to the Archived section. Nothing is lost."}
        </p>
        <button className="secondary-button" disabled={archive.isPending} onClick={() => archive.mutate(!trip.archived)}>
          {trip.archived ? "Unarchive trip" : "Archive trip"}
        </button>
        {archive.error && <p className="error-text mt-3">{errorText(archive.error, "Could not archive.")}</p>}
      </section>

      <section className="panel border-red-200 p-5 dark:border-red-900">
        <h2 className="text-lg font-bold text-red-600 dark:text-red-400">Delete trip</h2>
        <p className="mb-3 text-sm text-stone-500 dark:text-stone-400">
          Deletes the trip with all its expenses, settlements and plans, for everyone. This cannot be undone.
        </p>
        <label className="field-label">
          Type <span className="font-bold">{trip.name}</span> to confirm
          <input className="field-input" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoComplete="off" />
        </label>
        <button className="danger-button mt-3" disabled={confirmName.trim() !== trip.name || remove.isPending} onClick={() => remove.mutate()}>
          {remove.isPending ? "Deleting…" : "Delete trip forever"}
        </button>
        {remove.error && <p className="error-text mt-3">{errorText(remove.error, "Could not delete.")}</p>}
      </section>
    </div>
  );
}

// ---------------- Trip settings: fixed exchange rates ----------------

function FixedRatesSection({ trip }: { trip: Trip }) {
  const refresh = useRefreshTrip(trip.id);
  const base = trip.base_currency;
  const [rows, setRows] = useState<{ code: string; perBase: string }[]>(() =>
    Object.entries(trip.fx_rates ?? {}).map(([code, perBase]) => ({ code, perBase })),
  );
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (fx_rates: Record<string, string>) => api<Trip>(`/api/trips/${trip.id}`, jsonBody("PATCH", { fx_rates })),
    onSuccess: async () => {
      setSaved(true);
      await refresh();
    },
  });
  const valid = rows.every((r) => r.code !== base && parseRate(r.perBase)) && new Set(rows.map((r) => r.code)).size === rows.length;

  return (
    <section className="panel p-5">
      <h2 className="text-lg font-bold">Fixed exchange rates</h2>
      <p className="mb-3 text-sm text-stone-500 dark:text-stone-400">
        For currencies with no online rate (like Vietnamese dong), or to use the rate you actually got at the exchange counter.
        New expenses in these currencies use it automatically.
      </p>
      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li key={index} className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">1 {base} =</span>
            <input
              className="field-input w-32"
              inputMode="decimal"
              placeholder="300"
              value={row.perBase}
              onChange={(e) => { setSaved(false); setRows(rows.map((r, i) => (i === index ? { ...r, perBase: e.target.value } : r))); }}
              aria-label={`How many ${row.code} for 1 ${base}`}
            />
            <div className="w-36">
              <CurrencySelect value={row.code} onChange={(code) => { setSaved(false); setRows(rows.map((r, i) => (i === index ? { ...r, code } : r))); }} />
            </div>
            <button className="icon-button" aria-label="Remove rate" onClick={() => { setSaved(false); setRows(rows.filter((_, i) => i !== index)); }}>
              <X size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="soft-button" onClick={() => setRows([...rows, { code: base === "VND" ? "USD" : "VND", perBase: "" }])}>
          <Plus size={15} /> Add rate
        </button>
        <button
          className="primary-button px-4 py-2"
          disabled={!valid || save.isPending}
          onClick={() => save.mutate(Object.fromEntries(rows.map((r) => [r.code, parseRate(r.perBase)!])))}
        >
          {save.isPending ? "Saving…" : "Save rates"}
        </button>
      </div>
      {!valid && rows.length > 0 && <p className="mt-2 text-xs text-stone-500">Enter a number above zero for each, and each currency once (not {base}).</p>}
      {saved && !save.isPending && !save.error && <p className="success-text mt-2">Saved.</p>}
      {save.error && <p className="error-text mt-2">{errorText(save.error, "Could not save the rates.")}</p>}
    </section>
  );
}
