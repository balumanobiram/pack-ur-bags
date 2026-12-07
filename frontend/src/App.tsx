import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { ApiWaitNotice } from "./components/ApiWaitNotice";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { AdminPage } from "./pages/AdminPage";
import { LoginPage } from "./pages/LoginPage";
import { NewTripPage } from "./pages/NewTripPage";
import { PendingPage } from "./pages/PendingPage";
import { ProfilePage } from "./pages/ProfilePage";
import { TripsPage } from "./pages/TripsPage";
import { BalancesTab } from "./pages/trip/BalancesTab";
import { ChecklistPage } from "./pages/trip/ChecklistPage";
import { DocumentsPage } from "./pages/trip/DocumentsPage";
import { JournalPage } from "./pages/trip/JournalPage";
import { PrintPage } from "./pages/trip/PrintPage";
import { PollsPage } from "./pages/trip/PollsPage";
import { SpendingPage } from "./pages/trip/SpendingPage";
import { PlanItemFormPage } from "./pages/trip/plan/PlanItemFormPage";
import { PlanTab } from "./pages/trip/plan/PlanTab";
import { ExpenseDetailPage } from "./pages/trip/expenses/ExpenseDetailPage";
import { ExpenseFormPage } from "./pages/trip/expenses/ExpenseFormPage";
import { ExpensesTab } from "./pages/trip/expenses/ExpensesTab";
import { MembersPage, MoreTab, TripSettingsPage } from "./pages/trip/MoreTab";
import { OverviewTab } from "./pages/trip/OverviewTab";
import { TripLayout } from "./pages/trip/TripLayout";

export default function App() {
  useEffect(() => {
    document.documentElement.classList.toggle("dark", localStorage.getItem("theme") === "dark");
  }, []);

  return (
    <>
      <ApiWaitNotice />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/pending" element={<PendingPage />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/trips" element={<TripsPage />} />
          <Route path="/trips/new" element={<NewTripPage />} />
          <Route path="/trips/:tripId" element={<TripLayout />}>
            <Route index element={<OverviewTab />} />
            <Route path="expenses" element={<ExpensesTab />} />
            <Route path="expenses/new" element={<ExpenseFormPage />} />
            <Route path="expenses/:expenseId" element={<ExpenseDetailPage />} />
            <Route path="expenses/:expenseId/edit" element={<ExpenseFormPage />} />
            <Route path="balances" element={<BalancesTab />} />
            <Route path="spending" element={<SpendingPage />} />
            <Route path="plan" element={<PlanTab />} />
            <Route path="plan/new" element={<PlanItemFormPage />} />
            <Route path="plan/:itemId/edit" element={<PlanItemFormPage />} />
            <Route path="more" element={<MoreTab />} />
            <Route path="more/members" element={<MembersPage />} />
            <Route path="more/settings" element={<TripSettingsPage />} />
            <Route path="more/checklist" element={<ChecklistPage />} />
            <Route path="more/polls" element={<PollsPage />} />
            <Route path="more/documents" element={<DocumentsPage />} />
            <Route path="more/journal" element={<JournalPage />} />
            <Route path="print" element={<PrintPage />} />
          </Route>
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/admin" element={<AdminPage />} />
        </Route>
        {/* The landing page is the login page; it forwards people who are already logged in. */}
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </>
  );
}
