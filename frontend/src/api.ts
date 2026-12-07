export interface User {
  id: string;
  email: string;
  name: string;
  upi_id: string | null;
  default_currency: string;
  status: "pending" | "approved" | "denied" | "disabled";
  is_admin: boolean;
  created_at: string;
}

export interface AuthResponse {
  user: User;
  message: string | null;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly detail?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const SERVER_WAKING = "The server is starting up (it sleeps when idle). Please wait a moment…";

/** True for errors that go away once the free Render server has woken up: worth retrying. */
export function isServerWaking(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status === 502 || error.status === 503 || error.status === 504);
}

/** TanStack Query retry rule: keep trying for about a minute while the server wakes up. */
export function retryWhileWaking(failureCount: number, error: unknown): boolean {
  return isServerWaking(error) && failureCount < 8;
}

/** A sentence a person can act on, from FastAPI's error body. */
function errorMessage(detail: unknown, status: number): string {
  if (typeof detail === "string") return detail;
  if (typeof detail === "object" && detail !== null && "message" in detail) {
    return String((detail as { message: unknown }).message);
  }
  if (Array.isArray(detail) && detail.length > 0) {
    // Validation errors: [{loc: [...], msg: "Value error, End date cannot be before start date"}]
    const first = detail[0] as { msg?: unknown; loc?: unknown[] };
    const field = Array.isArray(first.loc) ? String(first.loc[first.loc.length - 1] ?? "") : "";
    const msg = String(first.msg ?? "").replace(/^Value error, /, "");
    if (msg) return field && !/^\d+$/.test(field) && field !== "body" ? `${field.replace(/_/g, " ")}: ${msg}` : msg;
  }
  if (status === 404) return "Not found. It may have been deleted.";
  if (status >= 500) return "Something went wrong on the server. Please try again.";
  return "Something went wrong. Please try again.";
}

let slowRequestCount = 0;

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let markedSlow = false;
  const timer = window.setTimeout(() => {
    markedSlow = true;
    slowRequestCount += 1;
    window.dispatchEvent(new Event("api:slow"));
  }, 3000);

  try {
    const headers = new Headers(init.headers);
    if (init.body && !(init.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }

    let response: Response;
    try {
      response = await fetch(path, {
        ...init,
        headers,
        credentials: "include",
      });
    } catch {
      throw new ApiError("Can't reach the server. Check your internet connection and try again.", 0);
    }

    let body: unknown;
    if (response.status !== 204) {
      try {
        body = await response.json();
      } catch (reason) {
        if (reason instanceof SyntaxError) {
          // Not JSON: usually Vercel's error page while the sleeping Render API wakes up.
          throw new ApiError(
            response.status >= 500 ? SERVER_WAKING : "The server returned an invalid response.",
            response.status,
          );
        }
        throw reason;
      }
    }
    if (!response.ok) {
      const payload = body as { detail?: unknown } | undefined;
      const detail = payload?.detail;
      throw new ApiError(errorMessage(detail, response.status), response.status, detail);
    }
    return body as T;
  } finally {
    window.clearTimeout(timer);
    if (markedSlow) {
      slowRequestCount = Math.max(0, slowRequestCount - 1);
      if (slowRequestCount === 0) window.dispatchEvent(new Event("api:done"));
    }
  }
}

export interface Member {
  id: string;
  user_id: string | null;
  name: string;
  color: string;
  upi_id: string | null;
  /** Inactive members keep their history but can no longer see the trip. */
  active: boolean;
  is_guest: boolean;
}

export interface Trip {
  id: string;
  name: string;
  destination: string | null;
  start_date: string | null;
  end_date: string | null;
  base_currency: string;
  /** Smallest unit of base_currency. */
  budget: number | null;
  archived: boolean;
  /** Fixed rates set by hand: {"VND": "300"} = 1 unit of base_currency is 300 VND. */
  fx_rates: Record<string, string>;
  created_by: string;
  created_at: string;
  members: Member[];
  can_manage: boolean;
}

export interface TripInput {
  name: string;
  destination: string | null;
  start_date: string | null;
  end_date: string | null;
  base_currency: string;
  budget: number | null;
}

export interface NewTripInput extends TripInput {
  member_user_ids: string[];
  guest_names: string[];
}

export interface UserOption {
  id: string;
  name: string;
}

export function jsonBody(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body) };
}

export interface ExpensePayer {
  member_id: string;
  amount: number;
}

export interface ExpenseShare {
  member_id: string;
  /** What was typed: exact amount (smallest units), percent or shares; null for equal splits. */
  value: string | null;
  owed: number;
  owed_base: number;
}

export interface Expense {
  id: string;
  trip_id: string;
  description: string;
  category: string;
  /** Smallest unit of `currency`. */
  amount: number;
  currency: string;
  /** 1 currency = fx_rate base currency (decimal string). */
  fx_rate: string;
  /** Smallest unit of the trip's base currency. */
  base_amount: number;
  spent_on: string;
  note: string | null;
  split_type: "equal" | "exact" | "percent" | "shares";
  is_personal: boolean;
  added_by: string;
  added_by_name: string;
  created_at: string;
  payers: ExpensePayer[];
  shares: ExpenseShare[];
  my_paid_base: number;
  my_share_base: number;
  can_edit: boolean;
}

export interface ExpenseInput {
  description: string;
  category: string;
  amount: number;
  currency: string;
  fx_rate?: string;
  spent_on: string;
  note: string | null;
  split_type: Expense["split_type"];
  is_personal: boolean;
  payers: ExpensePayer[];
  split: { member_id: string; value?: string | number }[];
}

export interface FxRate {
  from_currency: string;
  to_currency: string;
  date: string;
  rate: string | null;
}

export interface MemberBalance {
  member_id: string;
  name: string;
  color: string;
  active: boolean;
  paid: number;
  share: number;
  sent: number;
  received: number;
  /** > 0 gets back, < 0 owes (smallest unit of the base currency). */
  balance: number;
}

export interface SuggestedPayment {
  from_member: string;
  to_member: string;
  amount: number;
  upi_link: string | null;
}

export interface Balances {
  currency: string;
  my_member_id: string | null;
  members: MemberBalance[];
  payments: SuggestedPayment[];
}

export interface Settlement {
  id: string;
  from_member: string;
  to_member: string;
  amount: number;
  method: string | null;
  note: string | null;
  paid_on: string;
  added_by: string;
  added_by_name: string;
  created_at: string;
  can_delete: boolean;
}

export interface Stats {
  currency: string;
  total_spent: number;
  expense_count: number;
  member_count: number;
  per_person: number;
  budget: number | null;
  budget_used_pct: number | null;
  by_category: { category: string; amount: number; count: number }[];
  by_day: { day: string; amount: number }[];
  /** What the trip has cost each person (their part of every expense), biggest first. */
  by_member: { member_id: string; name: string; color: string; spent: number; expense_count: number }[];
  biggest_expense: { id: string; description: string; amount: number; spent_on: string } | null;
  most_expensive_day: { day: string; amount: number } | null;
  top_spender: { member_id: string; name: string; amount: number } | null;
  recent_activity: { text: string; user_name: string | null; created_at: string }[];
}

export interface MemberSpending {
  member_id: string;
  name: string;
  color: string;
  active: boolean;
  /** Their part of every expense, whoever paid the bill (personal expenses included). */
  spent: number;
  expense_count: number;
  by_category: { category: string; amount: number }[];
}

export interface Spending {
  currency: string;
  total: number;
  my_member_id: string | null;
  members: MemberSpending[];
}

export type PlanType = "activity" | "flight" | "train" | "bus" | "cab" | "hotel";

export interface PlanRoom {
  name: string;
  member_ids: string[];
}

export interface PlanDetails {
  number?: string | null;
  pnr?: string | null;
  seat?: string | null;
  arrival_date?: string | null;
  travellers?: string[] | null;
  phone?: string | null;
  confirmation?: string | null;
  check_out?: string | null;
  rooms?: PlanRoom[] | null;
  /** IANA zone the times are in, e.g. "Asia/Ho_Chi_Minh"; when missing the app guesses from the place. */
  timezone?: string | null;
}

export interface PlanItem {
  id: string;
  type: PlanType;
  title: string;
  /** Activity day, departure day, or hotel check-in day. */
  day: string | null;
  /** "HH:MM:SS"; departure / check-in / start time. */
  start_time: string | null;
  /** Arrival / check-out / end time. */
  end_time: string | null;
  /** Activity place, journey origin, or hotel address. */
  from_place: string | null;
  to_place: string | null;
  details: PlanDetails;
  notes: string | null;
  sort_order: number;
  added_by: string;
  can_edit: boolean;
}

export interface PlanItemInput {
  type: PlanType;
  title: string;
  day: string | null;
  start_time: string | null;
  end_time: string | null;
  from_place: string | null;
  to_place: string | null;
  details: PlanDetails;
  notes: string | null;
}

export interface ChecklistItem {
  id: string;
  text: string;
  assigned_to: string | null;
  done: boolean;
  created_at: string;
}

export interface Poll {
  id: string;
  question: string;
  options: { text: string; votes: number; voters: string[] }[];
  total_votes: number;
  my_vote: number | null;
  can_delete: boolean;
  created_at: string;
}

export type DocumentKind = "passport" | "visa" | "insurance" | "ticket" | "other";

export interface TravelDocument {
  id: string;
  kind: DocumentKind;
  title: string;
  member_id: string | null;
  number: string | null;
  expires_on: string | null;
  notes: string | null;
  added_by: string;
  created_at: string;
  can_edit: boolean;
}

export interface JournalEntry {
  id: string;
  day: string;
  text: string;
  added_by: string;
  added_by_name: string;
  created_at: string;
  can_edit: boolean;
}
