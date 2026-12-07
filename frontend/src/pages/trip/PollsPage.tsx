import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, Plus, Trash2, X } from "lucide-react";
import { ApiError, api, jsonBody, type Poll } from "../../api";
import { useTrip } from "./TripLayout";

/** Quick group decisions: one vote per member, changeable. */
export function PollsPage() {
  const trip = useTrip();
  const key = ["trip", trip.id, "polls"];
  const queryClient = useQueryClient();
  const polls = useQuery({ queryKey: key, queryFn: () => api<Poll[]>(`/api/trips/${trip.id}/polls`), refetchInterval: 10_000 });
  const [creating, setCreating] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  const base = `/api/trips/${trip.id}/polls`;

  const create = useMutation({
    mutationFn: () => api<Poll>(base, jsonBody("POST", { question: question.trim(), options: options.map((o) => o.trim()) })),
    onSuccess: async () => { setCreating(false); setQuestion(""); setOptions(["", ""]); await refresh(); },
  });
  const vote = useMutation({
    mutationFn: ({ id, option }: { id: string; option: number }) => api<Poll>(`${base}/${id}/vote`, jsonBody("POST", { option })),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => api<void>(`${base}/${id}`, { method: "DELETE" }), onSuccess: refresh });

  const canCreate = question.trim() && options.every((o) => o.trim()) && !create.isPending;
  const error = create.error ?? vote.error ?? remove.error;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canCreate) create.mutate();
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link className="inline-flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-ink dark:text-stone-400 dark:hover:text-white" to=".." relative="path">
        <ArrowLeft size={16} /> More
      </Link>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="section-title">Polls</h2>
          <p className="section-subtitle">Decide together. Tap an option to vote; tap another to change.</p>
        </div>
        {!creating && <button className="primary-button shrink-0" onClick={() => setCreating(true)}><Plus size={17} /> New poll</button>}
      </div>

      {creating && (
        <form className="panel space-y-3 p-4" onSubmit={submit}>
          <input className="field-input" autoFocus maxLength={300} placeholder="Question, e.g. Where for dinner?" value={question} onChange={(e) => setQuestion(e.target.value)} />
          {options.map((option, index) => (
            <div key={index} className="flex gap-2">
              <input
                className="field-input"
                maxLength={100}
                placeholder={`Option ${index + 1}`}
                value={option}
                onChange={(e) => setOptions(options.map((o, i) => (i === index ? e.target.value : o)))}
              />
              {options.length > 2 && (
                <button type="button" className="icon-button h-11 w-11" aria-label={`Remove option ${index + 1}`} onClick={() => setOptions(options.filter((_, i) => i !== index))}>
                  <X size={16} />
                </button>
              )}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {options.length < 6 && <button type="button" className="soft-button" onClick={() => setOptions([...options, ""])}><Plus size={15} /> Add option</button>}
            <button type="button" className="secondary-button ml-auto px-4 py-2" onClick={() => setCreating(false)}>Cancel</button>
            <button className="primary-button px-4 py-2" disabled={!canCreate}>{create.isPending ? "Creating…" : "Create poll"}</button>
          </div>
        </form>
      )}

      {error && <p className="error-text" role="alert">{error instanceof ApiError ? error.message : "Something went wrong. Please try again."}</p>}

      {polls.isLoading ? (
        <p className="text-stone-500">Loading polls…</p>
      ) : polls.isError ? (
        <p className="error-text">Could not load polls. Please try again.</p>
      ) : polls.data!.length === 0 ? (
        !creating && <p className="panel p-6 text-center text-stone-500 dark:text-stone-400">No polls yet. Start one to settle a debate. 🗳️</p>
      ) : (
        <ul className="space-y-3">
          {polls.data!.map((poll) => (
            <li key={poll.id} className="panel p-4">
              <div className="mb-3 flex items-start justify-between gap-3">
                <h3 className="font-bold">{poll.question}</h3>
                {poll.can_delete && (
                  <button className="icon-button h-10 w-10 shrink-0 text-red-600 dark:text-red-400" aria-label="Delete poll" onClick={() => window.confirm("Delete this poll?") && remove.mutate(poll.id)}>
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
              <ul className="space-y-2">
                {poll.options.map((option, index) => {
                  const percent = poll.total_votes ? Math.round((option.votes / poll.total_votes) * 100) : 0;
                  const mine = poll.my_vote === index;
                  return (
                    <li key={index}>
                      <button
                        className={`relative w-full overflow-hidden rounded-2xl border px-4 py-3 text-left transition ${mine ? "border-brand-500" : "border-stone-200 hover:border-stone-300 dark:border-stone-700"}`}
                        onClick={() => vote.mutate({ id: poll.id, option: index })}
                        disabled={vote.isPending}
                        aria-pressed={mine}
                      >
                        <span className={`absolute inset-y-0 left-0 ${mine ? "bg-brand-100 dark:bg-brand-500/20" : "bg-stone-100 dark:bg-stone-800"}`} style={{ width: `${percent}%` }} aria-hidden="true" />
                        <span className="relative flex items-center justify-between gap-3">
                          <span className="flex items-center gap-2 font-semibold">{mine && <Check size={16} className="text-brand-600" />}{option.text}</span>
                          <span className="text-sm text-stone-600 dark:text-stone-300">{option.votes} · {percent}%</span>
                        </span>
                        {option.voters.length > 0 && <span className="relative mt-1 block text-xs text-stone-500 dark:text-stone-400">{option.voters.join(", ")}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">{poll.total_votes} {poll.total_votes === 1 ? "vote" : "votes"}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
