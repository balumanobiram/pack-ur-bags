import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, Sparkles, Trash2 } from "lucide-react";
import { ApiError, api, jsonBody, type ChecklistItem } from "../../api";
import { Avatar } from "../../components/Avatar";
import { useTrip } from "./TripLayout";

/** Packing checklist shared by everyone on the trip. */
export function ChecklistPage() {
  const trip = useTrip();
  const key = ["trip", trip.id, "checklist"];
  const queryClient = useQueryClient();
  const items = useQuery({ queryKey: key, queryFn: () => api<ChecklistItem[]>(`/api/trips/${trip.id}/checklist`), refetchInterval: 10_000 });
  const [text, setText] = useState("");
  const [assignee, setAssignee] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  const base = `/api/trips/${trip.id}/checklist`;

  const add = useMutation({
    mutationFn: () => api<ChecklistItem>(base, jsonBody("POST", { text: text.trim(), assigned_to: assignee || null })),
    onSuccess: async () => { setText(""); await refresh(); },
  });
  const starter = useMutation({ mutationFn: () => api<ChecklistItem[]>(`${base}/starter`, { method: "POST" }), onSuccess: refresh });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<Pick<ChecklistItem, "done" | "assigned_to">> }) =>
      api<ChecklistItem>(`${base}/${id}`, jsonBody("PATCH", body)),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => api<void>(`${base}/${id}`, { method: "DELETE" }), onSuccess: refresh });

  const members = trip.members.filter((m) => m.active);
  const byId = new Map(trip.members.map((m) => [m.id, m]));
  const list = items.data ?? [];
  const done = list.filter((i) => i.done).length;
  const error = add.error ?? starter.error ?? update.error ?? remove.error;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (text.trim()) add.mutate();
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link className="inline-flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-ink dark:text-stone-400 dark:hover:text-white" to=".." relative="path">
        <ArrowLeft size={16} /> More
      </Link>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="section-title">Packing checklist</h2>
          <p className="section-subtitle">{list.length ? `${done} of ${list.length} packed` : "Who brings what — tick things off as you pack."}</p>
        </div>
        <button className="soft-button shrink-0" disabled={starter.isPending} onClick={() => starter.mutate()}>
          <Sparkles size={15} /> Starter list
        </button>
      </div>

      <form className="panel space-y-2 p-4" onSubmit={submit}>
        <input className="field-input" maxLength={200} placeholder="Add an item, e.g. Speaker" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex gap-2">
          <select className="field-input" value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Who brings it">
            <option value="">Anyone</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <button className="primary-button shrink-0" disabled={!text.trim() || add.isPending}>{add.isPending ? "Adding…" : "Add"}</button>
        </div>
      </form>

      {error && <p className="error-text" role="alert">{error instanceof ApiError ? error.message : "Something went wrong. Please try again."}</p>}

      {items.isLoading ? (
        <p className="text-stone-500">Loading the checklist…</p>
      ) : items.isError ? (
        <p className="error-text">Could not load the checklist. Please try again.</p>
      ) : list.length === 0 ? (
        <p className="panel p-6 text-center text-stone-500 dark:text-stone-400">Nothing on the list yet. Tap <b>Starter list</b> for the basics.</p>
      ) : (
        <ul className="panel divide-y divide-stone-100 overflow-hidden dark:divide-stone-800">
          {[...list].sort((a, b) => Number(a.done) - Number(b.done)).map((item) => {
            const who = item.assigned_to ? byId.get(item.assigned_to) : undefined;
            return (
              <li key={item.id} className="flex items-center gap-3 px-3 py-2">
                <button
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 transition ${item.done ? "border-emerald-500 bg-emerald-500 text-white" : "border-stone-300 text-transparent hover:border-brand-400 dark:border-stone-600"}`}
                  aria-label={item.done ? `Mark ${item.text} as not packed` : `Mark ${item.text} as packed`}
                  aria-pressed={item.done}
                  onClick={() => update.mutate({ id: item.id, body: { done: !item.done } })}
                >
                  <Check size={18} />
                </button>
                <span className={`min-w-0 flex-1 truncate ${item.done ? "text-stone-400 line-through" : "font-medium"}`}>{item.text}</span>
                {who && <Avatar name={who.name} color={who.color} size="sm" />}
                <select
                  className="w-28 rounded-xl border border-stone-200 bg-transparent px-2 py-2 text-base dark:border-stone-700"
                  value={item.assigned_to ?? ""}
                  onChange={(e) => update.mutate({ id: item.id, body: { assigned_to: e.target.value || null } })}
                  aria-label={`Who brings ${item.text}`}
                >
                  <option value="">Anyone</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <button className="icon-button text-red-600 dark:text-red-400" aria-label={`Delete ${item.text}`} onClick={() => remove.mutate(item.id)}>
                  <Trash2 size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
