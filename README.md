# The Cortex

**An AI-assisted game discovery platform.** The Cortex recommends video games that fit a player's available time, platforms, favorite genres and preferred difficulty. Its recommendation assistant, **Vector**, turns a plain-language request ("something cozy I can finish in an evening on Switch") into up to three ranked games, each with an explanation.

Built with React Native (Expo), Node.js (Express), the Google Gemini API and MySQL (hosted on TiDB Cloud).

> CSC 400 Computer Science Project Seminar · Southern Connecticut State University · Fall 2026

---

## Features

- **Vector recommendations:** up to three ranked games with a match rationale, difficulty, session length and platforms. It can use your saved preferences, with a toggle to turn that off.
- **Game catalog:** search, plus filters for genre, playtime, rating, platform and difficulty. IGDB is the primary data source, with RAWG as an automatic fallback (set `GAME_METADATA_PRIMARY=rawg` to swap them).
- **Difficulty data:** community difficulty ratings for about 3,000 games.
- **Library:** a Kanban-style board (Backlog, Playing, Completed, Dropped) with 1–5 star ratings and reviews that can be public or private.
- **Accounts:** email/password or Google sign-in (Firebase), persistent sessions, a profile and preferences screen, and account deletion.
- **Admin diagnostics:** API, database and authentication health, visible only to admin accounts.

---

## Team

| Name | Role |
|---|---|
| Asante Frye | Full-stack development (frontend and backend) |
| Joseph Ofei | Database and backend development |
| Matteo Franchi | Lead backend and systems development |

Project documentation (SRS, progress reports) is maintained separately in the team's shared course folder.

---

## Prerequisites

- **Node.js** >= 20.x and **npm** >= 10.x
- **MySQL 8.0-compatible database**, either:
  - a local MySQL 8.0 instance, or
  - a [TiDB Cloud](https://tidbcloud.com/) cluster (the team's shared database)
- API credentials (see `backend/.env.example`):
  - Google Gemini API key ([Google AI Studio](https://aistudio.google.com/))
  - Twitch developer client ID and secret, used for IGDB, the primary game data source ([dev.twitch.tv](https://dev.twitch.tv/))
  - RAWG API key, used as the fallback and for games saved with RAWG IDs ([rawg.io/apidocs](https://rawg.io/apidocs))
  - A Firebase project (service account for the backend, web config for the frontend)

---

## Local Setup & Quickstart

### 1. Clone the repository

```shell
git clone https://github.com/SanteIsHere/Cortex.git
cd Cortex
```

### 2. Create the database

Create an empty database (for example, `cortex_db`). The tables are created in the next step with `npm run migrate`.

> **TiDB Cloud:** use the host and user shown in your cluster's *Connect* dialog. The port is **4000**, and TLS is required.

### 3. Backend setup

```shell
cd backend
npm install
cp .env.example .env     # then fill in the values described in the file
npm run migrate          # creates or updates the tables in DATABASE_NAME
npm run dev
```

The server starts on **http://localhost:5000** with hot reloading.

#### Database TLS (required)

When filling in `.env`, provide your MySQL credentials, GEMINI_API_KEY, and Firebase service account details. Set `DATABASE_CA_PATH` to an absolute path to the trusted **public CA certificate/bundle** for that database server, for example `/absolute/path/to/trusted-ca-bundle.pem` (replace the placeholder).

Obtain the CA from your database provider's authenticated connection instructions or your database administrator through a trusted channel. For a publicly trusted server, use the provider-recommended system CA bundle; for a local/private-CA server, use your administrator's CA and configure the server for TLS. `DATABASE_HOST` must match the server certificate's DNS name or IP SAN. Do not use a private key, an unverified certificate copied from a failing connection, or disable certificate/hostname verification.

`DATABASE_CA_PATH` is now mandatory for **every backend environment**, including existing teammate and deployment configurations. Missing, unreadable or empty CA files stop startup; untrusted certificates and hostname mismatches reject connections. Provision the CA file on each machine/deployment before starting this version; a developer's local path is not portable. Keep `.env`, passwords, service-account keys and local certificate files out of Git. This setup does not change or initialize any database; select only your approved target and restricted account. Backend test runs use mocks and do not require a live database.

Run chat regressions from `backend` with `npm run test:chat`. Frontend test scripts also use the existing backend `tsx` development dependency, so install both projects' dependencies before running frontend tests.

#### Database migrations

Schema changes live in `backend/database/migrations/` as numbered files. Each database records which ones it has in a `schema_migrations` table, so you never need to track this by hand:

| Command | What it does |
| --- | --- |
| `npm run migrate` | Applies any migrations this database doesn't have yet, in order. Safe to run any time. |
| `npm run migrate:status` | Lists applied and pending migrations, and any columns or indexes the database is missing. |
| `npm run migrate:baseline` | **Once per existing database** created before the runner existed (including the team's TiDB databases): detects which migrations it already has and records them, so they aren't re-run. Use `npm run migrate:baseline -- --through 003` to set the cut-off yourself. |

`npm run migrate` refuses to touch a database that has tables but no migration history (run the baseline first), and refuses to run if an already-applied migration file was edited. TiDB can't roll back schema changes, so a failing migration stops at the failing statement and reports what was already applied.

`schema.sql` is a readable snapshot of the full current schema; a test (`npm run test:migrations`) checks it matches the migrations.

### 4. Frontend setup

In a second terminal:

```shell
cd frontend
npm install
cp .env.example .env     # set EXPO_PUBLIC_API_URL and the Firebase web config
npx expo start
```

Press **w** to open the web client in your browser, or scan the QR code with Expo Go to run it on a phone.

---

## Verifying Your Setup

1. **Backend:** open http://localhost:5000/api/health. You should see:
   `{"status":"ok","message":"Backend server is running and reachable"}`
2. **Database:** sign in through the app; the backend console should show no connection errors. Admin accounts can also check database health on the **Admin Status** screen.
3. **End to end:** in the web app, register or sign in, open **Vector** from the chat button, and ask for a recommendation. You should get up to three ranked game cards.

### Making an admin account

New accounts get the `user` role. To give an account access to the Admin Status screen, update it in the database:

```sql
UPDATE users SET role = 'admin' WHERE email = 'you@example.com';
```

---

## API Overview

Auth, preferences, library and review routes require a Firebase ID token (`Authorization: Bearer <token>`). The health and catalog routes are public. Recommendations work for guests and are personalized when a token is sent. `GET /` returns the endpoint list.

| Area | Endpoints |
|---|---|
| System | `GET /api/health` |
| Auth | `POST /api/auth/sync`, `GET /api/auth/role`, `DELETE /api/auth/me` |
| Preferences | `GET /api/preferences`, `PUT /api/preferences` |
| Catalog | `GET /api/games`, `GET /api/games/search`, `GET /api/games/:id` |
| Library | `GET /api/library`, `POST /api/library`, `DELETE /api/library/:gameId` |
| Reviews | `PUT /api/reviews/:gameId`, `GET /api/reviews/:gameId`, `DELETE /api/reviews/:gameId` |
| Recommendations | `POST /api/recommendations/chat` |

See [ARCHITECTURE.md](ARCHITECTURE.md) for how these fit together.

---

## Project Status

Phase 4 (Polish & Refinement) runs through December 8, 2026. Remaining work:

- **Vector uses the user's library and ratings:** US002.
- **Time budget on the Profile screen:** US008.
- **Recent recommendations on the Home screen:** US015.
- **Performance:** Vector response-time improvements and prompt caching.
- **Testing and deployment:** automated test suite and public deployment.

---

## Data Sources & Credits

- **[IGDB API](https://api-docs.igdb.com/):** primary game catalog and metadata (via Twitch).
- **[RAWG Video Games Database API](https://rawg.io/apidocs):** fallback catalog source.
- **Game difficulty dataset:** `backend/data/game_difficulty.csv`, community difficulty votes for about 3,000 games.
  *Source: [Video Games: Gameplay, Reviews, Sentiment Scores](https://www.kaggle.com/datasets/aaronrmartin/video-games-gameplay-reviews-sentiment-scores) by aaronrmartin on Kaggle. Difficulty columns are taken from this dataset; see the Kaggle page for its license terms.*
- **[Google Gemini API](https://ai.google.dev/):** powers the Vector assistant.

---

## AI Assistance


Team members used AI tools during this project, as encouraged by the course, including IDE-integrated coding assistants and AI chat assistants (such as Claude and Gemini), for code suggestions, debugging, and documentation drafting. All AI-assisted code and content was reviewed and tested by the team.

---

## Contributing & Git Workflow

All work happens on a dedicated branch (`feature/`, `fix/`, `chore/` or `docs/`) and reaches `main` only through a reviewed pull request. **Direct pushes to `main` are not permitted.** See [WORKFLOW.md](WORKFLOW.md) for branch naming, commit conventions and pull request rules.
