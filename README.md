# FamCart

> Shop together, never double-buy.
> https://famcartjombinahackathon.vercel.app/ 

A shared grocery management platform that helps families coordinate shopping, prevent duplicate purchases and make smarter grocery-buying decisions through price comparison.

## Project Overview

FamCart gives every family member a live, shared view of one grocery list. When someone adds an item, claims it, or marks it purchased, everyone else sees the change instantly — no refresh needed. Alongside the list, family members can record the prices they encounter at different stores and compare them per product size, so the family always knows where the cheapest option is.

The app is built as a responsive web application and works on desktop, tablet and mobile.

## Problem Statement and Solution

**The problem:** In a busy household, grocery shopping is often done by several people at different times. Without a shared system, two family members can easily buy the same item on the same day — wasted money and wasted food. Families also have no easy way to pool their knowledge of which store sells an item cheapest.

**The solution:** FamCart is a single shared list owned by the family:

- Everyone adds items to the same list, so nothing is bought twice.
- A member **claims** an item before buying it; the claim is visible to the whole family in real time, and the database guarantees only one person can claim an item at a time.
- Once bought, the item is marked **purchased** with the buyer's name recorded.
- Prices recorded for the same product size at different stores are compared side by side, with the cheapest option highlighted.

## Key Features

1. **User registration and login** — each family member has their own account (email and password).
2. **Family groups** — create a family and get an invite code, or join an existing family with that code.
3. **Shared grocery list** — add, edit and delete items with name, quantity and optional notes.
4. **Claiming** — members claim items they intend to buy, and can unclaim their own items. Two members can never claim the same item simultaneously.
5. **Purchasing** — the claimer marks an item as purchased; the app records who bought it and when.
6. **Realtime updates** — claims, purchases, list changes and price changes appear on every family member's screen without a page refresh.
7. **Stores** — the family manages a shared list of stores (e.g. Tesco, AEON, Giant).
8. **Price comparison** — members record an item's price at a store for a specific size or unit (e.g. 500ml, 1kg).
9. **Cheapest highlight** — prices for the same item and unit are compared, and the cheapest option is clearly highlighted.

## Screenshots

*(Screenshots to be added — replace these placeholders with actual screenshots of the app.)*

| Screenshot | Description |
|------------|-------------|
| `![Login screen](docs/screenshots/login.png)` | Login and registration |
| `![Onboarding](docs/screenshots/onboarding.png)` | Creating or joining a family |
| `![Dashboard](docs/screenshots/dashboard.png)` | Family dashboard with the shared grocery list |
| `![Grocery list](docs/screenshots/grocery-list.png)` | Claiming and purchasing items |
| `![Price comparison](docs/screenshots/price-comparison.png)` | Comparing prices across stores |

## Technology Stack

| Layer | Technology |
|-------|------------|
| Frontend | React, TypeScript, Vite |
| Styling | Tailwind CSS v4 |
| Authentication | Supabase Auth (email & password) |
| Database | Supabase PostgreSQL |
| Live updates | Supabase Realtime |
| Security | Row Level Security (RLS) on every table |

## System Architecture

FamCart uses a serverless three-tier architecture with no custom backend:

```
┌─────────────────────────────┐         ┌──────────────────────────────┐
│  Browser (React + TS)       │  HTTPS  │  Supabase (cloud)           │
│                             │ ──────▶ │                              │
│  Vite + Tailwind CSS        │         │  Auth    REST API (auto)     │
│  State via React context    │ ◀────── │  PostgreSQL + RLS           │
│                             │ Realtime│  Realtime broadcast         │
└─────────────────────────────┘         └──────────────────────────────┘
```

- The React single-page app talks to Supabase directly through its JavaScript client, using only the publishable (anon) key.
- Every request is checked against **Row Level Security** policies in PostgreSQL, so the database itself enforces that a user can only ever see and modify their own family's data.
- Mutations with rules (creating a family, joining, claiming, purchasing) run as **PostgreSQL functions (RPCs)** that validate membership and enforce attribution atomically.
- Supabase Realtime streams row changes to all connected family members.

## Database Overview

| Table | Purpose |
|-------|---------|
| `families` | A family group with a unique 8-character invite code. |
| `members` | Links users to families with a role (`owner` or `member`). One family per user. |
| `profiles` | Public display data (email label) auto-created on signup. |
| `lists` | The family's default grocery list (provisioned automatically). |
| `items` | Grocery items: name, quantity, note, claim and purchase state, creator. |
| `stores` | Stores shared within a family (e.g. Tesco). |
| `item_prices` | A price for one item at one store for one unit label (e.g. "500ml"), with the recording member. |
| `family_creator` | Internal table recording who created each family (for list attribution). |

All tables have Row Level Security enabled. Family members can only access their own family's rows; membership changes go through RPCs that never allow a joiner to become an owner.

## Prerequisites

- [Node.js](https://nodejs.org) 18 or later (developed on Node 24)
- npm (comes with Node.js)
- A free [Supabase](https://supabase.com) account

## Local Installation and Setup

1. **Clone the repository:**

   ```bash
   git clone https://github.com/ncptunex/FamCart.git
   cd FamCart
   ```

2. **Install dependencies:**

   ```bash
   npm install
   ```

## Supabase Configuration

1. **Create a project.** Go to [supabase.com](https://supabase.com), sign in, and create a new project. Note the database password somewhere safe — you will not need it in the app.

2. **Run the database migrations.** In the Supabase dashboard, open **SQL Editor → New query**, paste the full contents of each migration file below (one at a time, in this exact order), and click **Run**:

   | Order | File |
   |-------|------|
   | 1 | `supabase/migrations/0001_families_members.sql` |
   | 2 | `supabase/migrations/0002_grants.sql` |
   | 3 | `supabase/migrations/0003_grocery_list.sql` |
   | 4 | `supabase/migrations/0004_shopping_coordination.sql` |
   | 5 | `supabase/migrations/0005_price_comparison.sql` |

   The migrations are idempotent — running them again does no harm.

3. **Get your API credentials.** In the Supabase dashboard, open **Project Settings → API** and copy:
   - **Project URL**
   - **Publishable / anon key** (never the `service_role` key — that must stay server-side)

4. **Create your environment file.** Copy the example file and fill in your values:

   ```bash
   cp .env.example .env.local
   ```

## Running the Project Locally

Start the development server (it reads `.env.local` at startup):

```bash
npm run dev
```

Open http://localhost:5173 in your browser.

Other useful commands:

| Command | Purpose |
|---------|---------|
| `npm run build` | Type-check and build for production into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Run the linter |

## Environment Variables

| Variable | Where to find it | Example (placeholder) |
|----------|------------------|-----------------------|
| `VITE_SUPABASE_URL` | Supabase dashboard → Project Settings → API | `https://YOUR_PROJECT_REF.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase dashboard → Project Settings → API (anon/publishable key) | `your-anon-or-publishable-key-here` |

`.env.local` is git-ignored and must never be committed. See `.env.example` for the template.

## Database Migration Instructions

If you are setting up a fresh project, run the five migrations in order as described in [Supabase Configuration](#supabase-configuration). Each migration is self-contained and idempotent:

1. **0001 — families, members, profiles**: core family tables, RLS policies, `create_family` / `join_family` RPCs with invite codes.
2. **0002 — grants**: table privileges for the `authenticated` API role (required when tables are created via the SQL Editor).
3. **0003 — grocery list**: `lists` and `items` tables, automatic default-list provisioning, item CRUD RLS.
4. **0004 — shopping coordination**: claim/purchase columns, atomic `claim_item` / `unclaim_item` / `purchase_item` RPCs, realtime publication for items.
5. **0005 — price comparison**: `stores` and `item_prices` tables, RLS, realtime publication, price validation.

## Project Status

FamCart is feature-complete for its hackathon scope (milestones M1–M6) and works end-to-end locally:

- ✅ Authentication, family creation and joining
- ✅ Shared grocery list with full CRUD
- ✅ Claiming, purchasing and realtime coordination
- ✅ Stores and price comparison with cheapest highlighting
- ✅ Responsive UI and accessibility polish
- 🔄 Not yet deployed to a public URL
- 🔄 Screenshots pending

Planned future work: hosted deployment, price history over time, multiple lists per family, and notifications.

---

*Built for the Jom Bina Hackathon.*
