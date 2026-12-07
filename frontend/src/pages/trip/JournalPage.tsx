import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { ApiError, api, jsonBody, type JournalEntry } from "../../api";
import { todayIso } from "../../lib/dates";
import { dayHeading, dayNumber } from "../../lib/plan";
import { useTrip } from "./TripLayout";

/** Trip diary: a few lines per day, text only. */
export function JournalPage() {
  const trip = useTrip();
  const key = ["trip", trip.id, "journal"];
  const queryClient = useQueryClient();
  const entries = useQuery({ queryKey: key, queryFn: () => api<JournalEntry[]>(`/api/trips/${trip.id}/journal`), refetchInterval: 10_000 });
  const today = todayIso();
  const inTrip = trip.start_date && trip.start_date <= today && (!trip.end_date || today <= trip.end_date);
  const [day, setDay] = useState(inTrip ? today : trip.start_date ?? today);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });

  const save = useMutation({
    mutationFn: () =>
      editing
        ? api<JournalEntry>(`/api/trips/${trip.id}/journal/${editing.id}`, jsonBody("PUT", { day, text: text.trim() }))
        : api<JournalEntry>(`/api/trips/${trip.id}/journal`, jsonBody("POST", { day, text: text.trim() })),
    onSuccess: async () => { setText(""); setEditing(null); await refresh(); },
  });
  const remove = useMutation({ mutationFn: (id: string) => api<void>(`/api/trips/${trip.id}/journal/${id}`, { method: "DELETE" }), onSuccess: refresh });

  const list = entries.data ?? [];
  const days = [...new Set(list.map((e) => e.day))].sort().reverse();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (text.trim()) save.mutate();
  }

  function edit(entry: JournalEntry) {
    setEditing(entry);
    setDay(entry.day);
    setText(entry.text);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link className="inline-flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-ink dark:text-stone-400 dark:hover:text-white" to=".." relative="path">
        <ArrowLeft size={16} /> More
      </Link>
      <div>
        <h2 className="section-title">Trip journal</h2>
        <p className="section-subtitle">A few lines a day — what you did, ate and laughed about.</p>
      </div>

      <form className="panel space-y-3 p-4" onSubmit={submit}>
        <label className="field-label">Day
          <input className="field-input" type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <textarea className="field-input min-h-28" maxLength={5000} placeholder="Pho at a street stall, then the cruise. Kiran fell asleep on the deck 😄" value={text} onChange={(e) => setText(e.target.value)} />
        {save.error && <p className="error-text">{save.error instanceof ApiError ? save.error.message : "Could not save."}</p>}
        <div className="flex justify-end gap-2">
          {editing && <button type="button" className="secondary-button px-4 py-2" onClick={() => { setEditing(null); setText(""); }}>Cancel</button>}
          <button className="primary-button px-4 py-2" disabled={!text.trim() || save.isPending}>{save.isPending ? "Saving…" : editing ? "Save changes" : "Add note"}</button>
        </div>
      </form>

      {entries.isLoading ? (
        <p className="text-stone-500">Loading the journal…</p>
      ) : entries.isError ? (
        <p className="error-text">Could not load the journal. Please try again.</p>
      ) : list.length === 0 ? (
        <p className="panel p-6 text-center text-stone-500 dark:text-stone-400">No notes yet. Write the first one tonight. ✍️</p>
      ) : (
        days.map((d) => {
          const n = dayNumber(trip.start_date, d);
          return (
            <section key={d}>
              <h3 className="mb-2 px-1 font-bold">{n && (!trip.end_date || d <= trip.end_date) ? `Day ${n} · ` : ""}{dayHeading(d)}</h3>
              <ul className="space-y-2">
                {list.filter((e) => e.day === d).map((entry) => (
                  <li key={entry.id} className="panel p-4">
                    <p className="whitespace-pre-wrap">{entry.text}</p>
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
                      <span>— {entry.added_by_name}</span>
                      {entry.can_edit && (
                        <span className="flex">
                          <button className="icon-button border-0" aria-label="Edit note" onClick={() => edit(entry)}><Pencil size={15} /></button>
                          <button className="icon-button border-0 text-red-600 dark:text-red-400" aria-label="Delete note" onClick={() => window.confirm("Delete this note?") && remove.mutate(entry.id)}><Trash2 size={15} /></button>
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
