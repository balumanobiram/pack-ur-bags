import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { LayoutGrid, LogOut, Menu, MessageCircle, Moon, Plus, ShieldCheck, Sun, UserRound, X } from "lucide-react";
import { ApiError, api, type User } from "../api";
import { tripsQuery, whatsappInviteLink } from "../hooks/useTrips";
import { formatDate, tripDays } from "../lib/dates";
import { Avatar } from "./Avatar";
import { TripCover } from "./TripCover";

interface AppShellProps {
  user: User;
  children: ReactNode;
}

function useTheme() {
  const [dark, setDark] = useState(() => localStorage.getItem("theme") === "dark");
  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
  }
  return { dark, toggle };
}

function useLogout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  async function logout() {
    try {
      await api<{ message: string }>("/api/auth/logout", { method: "POST" });
      queryClient.clear();
      navigate("/login", { replace: true });
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Could not log out. Check your connection and try again.");
    }
  }
  return { logout, error };
}

function navClass({ isActive }: { isActive: boolean }) {
  return `nav-link ${isActive ? "nav-link-active" : ""}`;
}

export function AppShell({ user, children }: AppShellProps) {
  const theme = useTheme();
  const { logout, error: logoutError } = useLogout();
  const [menuOpen, setMenuOpen] = useState(false);
  const pendingCount = useQuery({
    queryKey: ["admin", "pending-count"],
    queryFn: () => api<{ count: number }>("/api/admin/pending-count"),
    enabled: user.is_admin,
    refetchInterval: user.is_admin ? 30_000 : false,
  });
  const trips = useQuery(tripsQuery(false));
  const sidebarTrips = (trips.data ?? []).filter((trip) => !trip.archived);
  const pending = pendingCount.data?.count ?? 0;
  const role = user.is_admin ? "Admin" : "Traveller";

  const generalLinks = (onClick?: () => void) => (
    <>
      <NavLink className={navClass} to="/trips" end onClick={onClick}>
        <LayoutGrid size={19} /> Dashboard
      </NavLink>
      <NavLink className={navClass} to="/profile" onClick={onClick}>
        <UserRound size={19} /> Profile
      </NavLink>
      {user.is_admin && (
        <NavLink className={navClass} to="/admin" onClick={onClick}>
          <ShieldCheck size={19} /> <span className="flex-1">Admin</span>
          {pending > 0 && <span className="badge-new">{pending} new</span>}
        </NavLink>
      )}
      <a className="nav-link" href={whatsappInviteLink()} target="_blank" rel="noreferrer" onClick={onClick}>
        <MessageCircle size={19} className="text-emerald-600" /> Share app link on WhatsApp
      </a>
    </>
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden print:!hidden h-screen w-72 shrink-0 flex-col overflow-y-auto border-r border-stone-200/80 bg-stone-50/80 px-5 py-6 lg:flex dark:border-stone-800 dark:bg-stone-950">
        <Link className="mb-6 flex items-center gap-2 text-xl font-extrabold tracking-tight text-brand-500" to="/trips">
          <span aria-hidden="true">🎒</span> Pack ur Bags
        </Link>
        <div className="flex items-center gap-3">
          <Avatar name={user.name} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold">{user.name}</p>
            <p className="text-sm text-stone-500 dark:text-stone-400">{role}</p>
          </div>
          <button className="icon-button rounded-xl" onClick={theme.toggle} aria-label="Toggle light and dark mode">
            {theme.dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>

        <Link className="primary-button mt-7 w-full py-3" to="/trips/new">
          <Plus size={18} /> New Trip
        </Link>

        <p className="eyebrow mb-3 mt-8">Trips</p>
        {sidebarTrips.length > 0 ? (
          <div className="panel space-y-1 p-2">
            {sidebarTrips.slice(0, 5).map((trip) => {
              const days = tripDays(trip.start_date, trip.end_date);
              const meta = [days ? `${days} Days` : null, trip.start_date ? formatDate(trip.start_date) : null]
                .filter(Boolean)
                .join(", ");
              return (
                <NavLink
                  key={trip.id}
                  to={`/trips/${trip.id}`}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-2xl p-2 transition hover:bg-stone-50 dark:hover:bg-stone-800 ${isActive ? "bg-brand-50 dark:bg-brand-500/10" : ""}`
                  }
                >
                  <TripCover trip={trip} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{trip.name}</span>
                    <span className="block truncate text-xs text-stone-500 dark:text-stone-400">{meta || trip.destination || "No dates yet"}</span>
                  </span>
                </NavLink>
              );
            })}
          </div>
        ) : (
          <p className="px-1 text-sm text-stone-500 dark:text-stone-400">{trips.isLoading ? "Loading…" : "No trips yet."}</p>
        )}

        <p className="eyebrow mb-3 mt-8">General</p>
        <nav className="space-y-1">{generalLinks()}</nav>

        <div className="mt-auto pt-8">
          <button className="nav-link w-full text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950" onClick={logout}>
            <LogOut size={19} /> Logout
          </button>
          {logoutError && <p className="error-text px-3 pt-1 text-xs">{logoutError}</p>}
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Mobile header */}
        <header className="sticky top-0 z-30 border-b border-stone-200/70 bg-canvas/90 backdrop-blur print:hidden lg:hidden dark:border-stone-800 dark:bg-stone-950/90">
          <div className="page-wrap flex h-16 items-center justify-between gap-3">
            <Link className="flex items-center gap-1.5 text-xl font-extrabold tracking-tight text-brand-500" to="/trips">
              <span aria-hidden="true">🎒</span> Pack ur Bags
            </Link>
            <div className="flex items-center gap-2">
              <button className="icon-button" onClick={theme.toggle} aria-label="Toggle light and dark mode">
                {theme.dark ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <div className="relative">
                <button className="icon-button relative" onClick={() => setMenuOpen(!menuOpen)} aria-label="Open menu" aria-expanded={menuOpen}>
                  {menuOpen ? <X size={18} /> : <Menu size={18} />}
                  {pending > 0 && !menuOpen && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-red-500" />}
                </button>
                {menuOpen && (
                  <div className="panel absolute right-0 top-12 z-40 w-64 space-y-1 p-3">
                    <div className="mb-2 flex items-center gap-3 px-2 py-1">
                      <Avatar name={user.name} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{user.name}</p>
                        <p className="text-xs text-stone-500">{role}</p>
                      </div>
                    </div>
                    {generalLinks(() => setMenuOpen(false))}
                    <button className="nav-link w-full text-red-600 dark:text-red-400" onClick={logout}>
                      <LogOut size={19} /> Logout
                    </button>
                    {logoutError && <p className="error-text px-2 text-xs">{logoutError}</p>}
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>
        <main className="page-wrap py-6 lg:py-9">{children}</main>
      </div>
    </div>
  );
}
