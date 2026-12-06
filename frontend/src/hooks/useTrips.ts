import { api, type Trip } from "../api";

/** Trips list query; shared by the dashboard and the sidebar so both stay in sync. */
export function tripsQuery(all: boolean) {
  return {
    queryKey: ["trips", { all }],
    queryFn: () => api<Trip[]>(`/api/trips${all ? "?all=true" : ""}`),
  };
}

/** WhatsApp link that invites a friend to sign up (they then wait for admin approval). */
export function whatsappInviteLink(): string {
  const text =
    `Join our trips on Pack ur Bags to plan together and split expenses: ${window.location.origin}/login\n` +
    "Sign up, and I'll approve your account.";
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
