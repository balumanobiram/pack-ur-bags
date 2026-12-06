# Pack ur Bags — project brief

## What it is
A simple, mobile-first website where a group of friends plans a trip and shares its expenses. It is a private app for one friends group: one admin approves who can use it, and each trip is visible only to the people added to it. Each trip has its own members, expenses and plan. Users are mainly in India (default currency INR, UPI for paying back), but trips can be abroad.

## Keep it simple and free
- Everything must run on free tiers: Vercel (frontend), Render free web service (API), Neon free Postgres (text data only).
- No other paid or extra services. No Redis, no websockets, no email sending, no S3.
- Prefer the simplest working solution; avoid extra libraries unless they save a lot of code.

## Stack
/frontend: React + TypeScript (Vite), React Router, TanStack Query, Tailwind CSS, Recharts, lucide-react icons. Plain fetch wrapper in src/api.ts.
/backend: Python 3.12, FastAPI, SQLAlchemy 2 (sync) + psycopg 3, Alembic, Pydantic v2, PyJWT, passlib[argon2] or argon2-cffi, httpx. Packages in requirements.txt. Tests with pytest.
Database: Neon Postgres via DATABASE_URL (use the pooled connection string, sslmode=require, pool_pre_ping=True).
In production the frontend's vercel.json forwards /api/* to the Render API, so the browser sees one website. In development Vite proxies /api to http://localhost:8000.

## Rules
1. Money is stored as whole numbers in the smallest unit (paise, cents) — never floats. Each amount has its currency code.
2. Each trip has a base currency. Each expense saves its original amount and currency, the exchange rate used, and the amount in base currency. Rates come from https://api.frankfurter.app (free, no key) and can be edited by hand.
3. Splits: equal, exact amounts, percent, or shares; people can be left out. Leftover paise from rounding go to members one by one so the split always adds up exactly. The backend always recalculates splits; the frontend only shows a preview.
4. Balance per member = paid − their share + settlements paid − settlements received. All balances add up to zero.
5. Settle-up shows the fewest payments needed (biggest debtor pays biggest creditor, repeat).
6. Accounts: anyone can sign up with email + password, but a new account is "pending" and can see nothing until the admin approves it. The admin can approve, deny, disable or re-enable any account, and make another user admin. The first admin is whoever signs up with the email in the ADMIN_EMAIL setting (auto-approved).
7. Visibility: a trip is visible only to its members (approved users added to it) and to admins. Everyone else gets 404, as if the trip does not exist. Any member can add expenses and plan items. Only the trip's creator or an admin can edit trip settings, change members, or delete the trip. Only the person who added an expense or an admin can edit/delete it.
8. Trip members (for splitting money) are picked from approved users, or added as a guest name for someone without an account; the admin can later link a guest to a user. Login sets a JWT in an httpOnly cookie (30 days); every API except signup, login and health requires an approved user (pending/denied/disabled get 403).
9. Live updates: the frontend re-fetches trip data every 10 seconds while the tab is open, and right after the user saves something.
10. No file uploads anywhere. Tickets, bookings and vouchers are typed in as text (PNR, confirmation numbers, notes).
11. Every change to expenses and settlements is written to an activity table (who, what, when).
12. /api/health must NOT touch the database (it is pinged to keep Render awake, and Neon free compute hours must not be wasted).

## Features
- Trips: name, destination, dates, base currency, optional budget; edit, archive, delete
- Access: sign up, wait for approval; Admin page to approve/deny/disable users
- Members: pick from approved users or add a guest by name
- Expenses: amount, currency, category, date, note, who paid, how split, personal (not split) expenses
- Balances and settle-up with UPI pay link (upi://pay?pa=&pn=&am=&cu=INR) and WhatsApp reminder
- Dashboard: total, per person, by category, by day, by member, budget used
- Plan: day-by-day itinerary, flights/trains/buses with PNR, hotels with check-in/out and rooms (all as text)
- Extras: packing checklist, polls, CSV export, installable on phone home screen

## Look and feel
- Mobile-first; inside a trip, a bottom tab bar: Overview, Expenses, Balances, Plan, More
- Adding an expense should take under 10 seconds (paid by me, split equally, today, last currency by default)
- Light and dark mode; INR shown like ₹1,23,456

## Code layout
backend/app: main.py, db.py, models.py, schemas.py, auth.py, routers/ (auth, admin, trips, expenses, balances, plan, extras), logic/ (money.py, splits.py, balances.py, fx.py). Pure logic in logic/ has unit tests.
frontend/src: api.ts, pages/, components/, lib/ (money.ts, splits.ts).
Every database change is an Alembic migration.
