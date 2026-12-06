import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { ApiError, api, type User } from "../api";
import { Avatar } from "../components/Avatar";
import { useAuth } from "../hooks/useAuth";

const tabs = ["pending", "approved", "denied", "disabled"] as const;
type UserStatus = (typeof tabs)[number];
type Action = "approve" | "deny" | "disable" | "enable" | "make-admin";

const actionsByStatus: Record<UserStatus, Action[]> = {
  pending: ["approve", "deny"],
  approved: ["disable", "make-admin"],
  denied: ["approve", "disable"],
  disabled: ["enable"],
};

function label(action: Action) {
  return action.split("-").map((part) => part[0].toUpperCase() + part.slice(1)).join(" ");
}

export function AdminPage() {
  const auth = useAuth();
  const user = auth.data!;
  const [tab, setTab] = useState<UserStatus>("pending");
  const [error, setError] = useState("");
  const queryClient = useQueryClient();
  const users = useQuery({
    queryKey: ["admin", "users", tab],
    queryFn: () => api<User[]>(`/api/admin/users?status=${tab}`),
    enabled: user.is_admin,
  });
  const actionMutation = useMutation({
    mutationFn: ({ userId, action }: { userId: string; action: Action }) =>
      api<User>(`/api/admin/users/${userId}/${action}`, { method: "POST" }),
    onSuccess: async () => {
      setError("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "pending-count"] }),
      ]);
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : "Could not update user."),
  });

  if (!user.is_admin) return <Navigate to="/trips" replace />;

  return (
    <section>
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">User access</h1>
        <p className="mt-1 text-stone-500 dark:text-stone-400">Approve accounts before they can see the app.</p>
      </div>
      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {tabs.map((status) => (
          <button
            key={status}
            className={`chip whitespace-nowrap capitalize ${tab === status ? "chip-active" : ""}`}
            onClick={() => { setTab(status); setError(""); }}
          >
            {status}
          </button>
        ))}
      </div>
      {error && <p className="mb-4 error-text" role="alert">{error}</p>}
      {users.isLoading ? (
        <p>Loading users…</p>
      ) : users.isError ? (
        <p className="error-text">Could not load this user list.</p>
      ) : users.data === undefined ? (
        <p>Loading users…</p>
      ) : users.data.length === 0 ? (
        <div className="panel p-8 text-center text-stone-500 dark:text-stone-400">No {tab} users.</div>
      ) : (
        <div className="space-y-3">
          {users.data.map((listedUser) => (
            <article className="panel flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between" key={listedUser.id}>
              <div className="flex min-w-0 items-center gap-3">
              <Avatar name={listedUser.name} size="lg" />
              <div className="min-w-0">
                <p className="truncate font-semibold">{listedUser.name}</p>
                <p className="truncate text-sm text-stone-500 dark:text-stone-400">{listedUser.email}</p>
                <p className="mt-1 text-xs text-stone-500">Signed up {new Date(listedUser.created_at).toLocaleDateString()}</p>
                {listedUser.is_admin && <span className="mt-1 inline-block text-xs font-semibold text-brand-600 dark:text-brand-400">Admin</span>}
              </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {actionsByStatus[tab].map((action) => (
                  <button
                    className={`${action === "approve" || action === "enable" ? "primary-button" : "secondary-button"} px-4 py-1.5 text-sm`}
                    disabled={actionMutation.isPending || (listedUser.id === user.id && action === "disable")}
                    key={action}
                    onClick={() => actionMutation.mutate({ userId: listedUser.id, action })}
                  >
                    {label(action)}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
