import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeft, BookUser, Copy, FileText, Pencil, Plane, Plus, ShieldCheck, Stamp, Trash2 } from "lucide-react";
import { ApiError, api, jsonBody, type DocumentKind, type TravelDocument, type Trip } from "../../api";
import { formatDate, todayIso } from "../../lib/dates";
import { useTrip } from "./TripLayout";

const KINDS: { kind: DocumentKind; label: string; icon: typeof FileText }[] = [
  { kind: "passport", label: "Passport", icon: BookUser },
  { kind: "visa", label: "Visa", icon: Stamp },
  { kind: "insurance", label: "Insurance", icon: ShieldCheck },
  { kind: "ticket", label: "Ticket", icon: Plane },
  { kind: "other", label: "Other", icon: FileText },
];

function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, d));
  return date.toISOString().slice(0, 10);
}

/** Passports usually must be valid 6 months after the trip; warn about anything expiring sooner. */
function expiryWarning(doc: TravelDocument, trip: Trip): { text: string; tone: string } | null {
  if (!doc.expires_on) return null;
  const tripEnd = trip.end_date ?? trip.start_date ?? todayIso();
  if (doc.expires_on < (trip.start_date ?? todayIso())) return { text: "Expires before the trip!", tone: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300" };
  if (doc.expires_on < tripEnd) return { text: "Expires during the trip", tone: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300" };
  if (doc.expires_on < addMonths(tripEnd, 6)) return { text: "Expires within 6 months of the trip", tone: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200" };
  return null;
}

export function DocumentsPage() {
  const trip = useTrip();
  const key = ["trip", trip.id, "documents"];
  const queryClient = useQueryClient();
  const docs = useQuery({ queryKey: key, queryFn: () => api<TravelDocument[]>(`/api/trips/${trip.id}/documents`) });
  const [editing, setEditing] = useState<TravelDocument | "new" | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`/api/trips/${trip.id}/documents/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const members = new Map(trip.members.map((m) => [m.id, m.name]));
  const list = docs.data ?? [];
  const warnings = list.filter((d) => expiryWarning(d, trip)).length;
  const groups = [null, ...trip.members.map((m) => m.id)]
    .map((memberId) => ({ memberId, items: list.filter((d) => d.member_id === memberId) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link className="inline-flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-ink dark:text-stone-400 dark:hover:text-white" to=".." relative="path">
        <ArrowLeft size={16} /> More
      </Link>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="section-title">Travel documents</h2>
          <p className="section-subtitle">Passports, visas, insurance — numbers and expiry dates, typed in. Everyone on the trip can see these.</p>
        </div>
        {editing === null && <button className="primary-button shrink-0" onClick={() => setEditing("new")}><Plus size={17} /> Add</button>}
      </div>

      {warnings > 0 && (
        <p className="flex items-center gap-2 rounded-2xl bg-amber-50 p-3 text-sm font-medium text-amber-900 dark:bg-amber-500/15 dark:text-amber-100">
          <AlertTriangle size={17} /> {warnings} {warnings === 1 ? "document needs" : "documents need"} attention — check the dates below.
        </p>
      )}

      {editing !== null && (
        <DocumentForm trip={trip} doc={editing === "new" ? undefined : editing} onDone={() => setEditing(null)} />
      )}

      {docs.isLoading ? (
        <p className="text-stone-500">Loading documents…</p>
      ) : docs.isError ? (
        <p className="error-text">Could not load documents. Please try again.</p>
      ) : list.length === 0 && editing === null ? (
        <p className="panel p-6 text-center text-stone-500 dark:text-stone-400">No documents yet. Add passports, the Vietnam e-visa and insurance so they're all in one place.</p>
      ) : (
        groups.map((group) => (
          <section key={group.memberId ?? "group"}>
            <h3 className="mb-2 px-1 text-sm font-semibold text-stone-500 dark:text-stone-400">{group.memberId ? members.get(group.memberId) : "Whole group"}</h3>
            <ul className="panel divide-y divide-stone-100 overflow-hidden dark:divide-stone-800">
              {group.items.map((doc) => {
                const kind = KINDS.find((k) => k.kind === doc.kind) ?? KINDS[4];
                const warning = expiryWarning(doc, trip);
                const Icon = kind.icon;
                return (
                  <li key={doc.id} className="flex items-start gap-3 p-4">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300"><Icon size={19} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{doc.title}</p>
                      {doc.number && (
                        <p className="mt-0.5 flex items-center gap-2 text-sm">
                          <span className="font-mono">{doc.number}</span>
                          <button className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-600 dark:bg-stone-800 dark:text-stone-300" onClick={() => navigator.clipboard?.writeText(doc.number!)}>
                            <Copy size={12} /> Copy
                          </button>
                        </p>
                      )}
                      <p className="text-xs text-stone-500 dark:text-stone-400">{kind.label}{doc.expires_on ? ` · expires ${formatDate(doc.expires_on)}` : ""}</p>
                      {warning && <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${warning.tone}`}>{warning.text}</span>}
                      {doc.notes && <p className="mt-1 whitespace-pre-wrap text-sm text-stone-600 dark:text-stone-300">{doc.notes}</p>}
                    </div>
                    {doc.can_edit && (
                      <span className="flex shrink-0">
                        <button className="icon-button border-0" aria-label={`Edit ${doc.title}`} onClick={() => setEditing(doc)}><Pencil size={16} /></button>
                        <button className="icon-button border-0 text-red-600 dark:text-red-400" aria-label={`Delete ${doc.title}`} onClick={() => window.confirm(`Delete "${doc.title}"?`) && remove.mutate(doc.id)}><Trash2 size={16} /></button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {remove.error && <p className="error-text">{remove.error instanceof ApiError ? remove.error.message : "Could not delete."}</p>}
    </div>
  );
}

function DocumentForm({ trip, doc, onDone }: { trip: Trip; doc?: TravelDocument; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<DocumentKind>(doc?.kind ?? "passport");
  const [title, setTitle] = useState(doc?.title ?? "");
  const [memberId, setMemberId] = useState(doc?.member_id ?? "");
  const [number, setNumber] = useState(doc?.number ?? "");
  const [expires, setExpires] = useState(doc?.expires_on ?? "");
  const [notes, setNotes] = useState(doc?.notes ?? "");
  const save = useMutation({
    mutationFn: (body: object) =>
      doc
        ? api<TravelDocument>(`/api/trips/${trip.id}/documents/${doc.id}`, jsonBody("PUT", body))
        : api<TravelDocument>(`/api/trips/${trip.id}/documents`, jsonBody("POST", body)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["trip", trip.id, "documents"] });
      onDone();
    },
  });
  const who = trip.members.find((m) => m.id === memberId)?.name;
  const label = KINDS.find((k) => k.kind === kind)!.label;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate({
      kind,
      title: title.trim() || (who ? `${who}'s ${label.toLowerCase()}` : label),
      member_id: memberId || null,
      number: number.trim() || null,
      expires_on: expires || null,
      notes: notes.trim() || null,
    });
  }

  return (
    <form className="panel space-y-3 p-4" onSubmit={submit}>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {KINDS.map(({ kind: k, label: l, icon: Icon }) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
            className={`flex flex-col items-center gap-1 rounded-2xl border px-1 py-2 text-xs font-semibold ${kind === k ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200" : "border-stone-200 text-stone-600 dark:border-stone-700 dark:text-stone-300"}`}>
            <Icon size={18} /> {l}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field-label">Whose
          <select className="field-input" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="">Whole group</option>
            {trip.members.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <label className="field-label">Title (optional)
          <input className="field-input" maxLength={120} placeholder={who ? `${who}'s ${label.toLowerCase()}` : label} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field-label">Number
          <input className="field-input font-mono" maxLength={100} value={number} onChange={(e) => setNumber(e.target.value)} />
        </label>
        <label className="field-label">Expiry date
          <input className="field-input" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
        </label>
      </div>
      <label className="field-label">Notes
        <textarea className="field-input min-h-16" maxLength={2000} placeholder="Policy helpline, visa entry port…" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      {save.error && <p className="error-text">{save.error instanceof ApiError ? save.error.message : "Could not save."}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="secondary-button px-4 py-2" onClick={onDone}>Cancel</button>
        <button className="primary-button px-4 py-2" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}
