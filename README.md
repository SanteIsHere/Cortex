# The Cortex

**An AI-assisted game discovery platform.** The Cortex recommends video games that fit a player's available time, platforms, favorite genres and preferred difficulty. Its recommendation assistant, **Vector**, turns a plain-language request ("something cozy I can finish in an evening on Switch") into up to three ranked games, each with an explanation.

Built with React Native (Expo), Node.js (Express), the Google Gemini API and MySQL (hosted on TiDB Cloud).

**Live app:** https://cortex-frontend-expo.onrender.com/

> The backend runs on Render's free tier and sleeps after 15 minutes without traffic, so the first load may take about a minute.

> CSC 400 Computer Science Project Seminar · Southern Connecticut State University · Fall 2026

---

## Features

- **Vector recommendations:** up to three ranked games with a match rationale, difficulty, session length and platforms. It can use your saved preferences, with a toggle to turn that off.
- **Game catalog:** search, plus filters for genre, playtime, rating, platform and difficulty. IGDB is the primary data source, with RAWG as an automatic fallback (set `GAME_METADATA_PRIMARY=rawg` to swap them).
- **Difficulty data:** community difficulty ratings for about 3,000 games.
- **Library:** a Kanban-style board (Backlog, Playing, Completed, Dropped) with 1–5 star ratings and personal written reviews, which Vector uses to refine its recommendations.
- **Accounts:** email/password or Google sign-in (Firebase), persistent sessions, a profile and preferences screen, and account deletion.
- **Saved conversations:** signed-in users can reopen, continue and delete past Vector chats.
- **Recent recommendations:** shown on the Home screen for signed-in users.
- **Admin diagnostics:** API, database and authentication health, visible only to admin accounts.

---

## Screenshots

**Vector chat:** ranked recommendations with an explanation for each game.

![Vector chat showing recommended games](docs/screenshots/vector-chat.png)

**Home screen:** saved games, recent recommendations and popular games by genre.

![Home screen](docs/screenshots/home.png)

**Game catalog:** search and filter games.

![Game catalog with filters](docs/screenshots/catalog.png)

---

## Technologies Used

| Area | Technology |
|---|---|
| Frontend | TypeScript, React Native 0.76, Expo SDK 52, React 18, react-native-web |
| Backend | TypeScript, Node.js 20+, Express 4, Zod |
| Database | MySQL 8.0-compatible (TiDB Cloud), mysql2 |
| Authentication | Firebase Authentication (email/password and Google) |
| AI | Google Gemini API (`@google/genai`) |
| Game data | IGDB API (primary), RAWG API (fallback) |
| Testing | Node.js test runner with tsx, Postman |
| Hosting | Render (static site and web service) |

---

## Team

| Name | Contributions |
|---|---|
| Asante Frye | Frontend screens (Home, Library, Catalog, Vector Chat, Preferences, Admin Status), wireframes and mockups, initial Gemini integration, Vector optimization, deployment and hosting (Render, TiDB Cloud), Firebase setup, repository management, documentation. Assisted with Express routes and database development. |
| Joseph Ofei | Database design, RAWG catalog integration in the frontend, persistent Vector chat history, Vector performance, reliability and error handling. |
| Matteo Franchi | Backend API development: Firebase authentication middleware, RAWG search and game details endpoints, difficulty dataset integration, ratings and reviews API. Assisted with the reviews UI, frontend TypeScript fixes and Gemini timeout handling. |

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

`DATABASE_CA_PATH` is mandatory for **every backend environment**, local and deployed. Missing, unreadable or empty CA files stop startup; untrusted certificates and hostname mismatches reject connections. Provision the CA file on each machine/deployment before starting the backend; a developer's local path is not portable. Keep `.env`, passwords, service-account keys and local certificate files out of Git. This setup does not change or initialize any database; select only your approved target and restricted account. Backend test runs use mocks and do not require a live database.

See [Running the Tests](#running-the-tests) for the test commands.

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

Keep `EXPO_PUBLIC_API_URL` set to `http://localhost:5000/api` for local development. Press **w** to open the web client in your browser.

---

## Verifying Your Setup

1. **Backend:** open http://localhost:5000/api/health. You should see:
   `{"status":"ok","message":"Backend server is running and reachable"}`
2. **Database:** sign in through the app; the backend console should show no connection errors. Admin accounts can also check database health on the **Admin Status** screen.
3. **End to end:** in the web app, register or sign in, open **Vector** from the chat button, and ask for a recommendation. You should get up to three ranked game cards.

### Using the app

- **Guests** can browse the catalog and chat with Vector.
- **Signed-in users** can also save games, rate and review them, set preferences on the Profile screen, and reopen past Vector chats.
- To get a recommendation, open Vector from the chat button and describe what you want, such as "a cozy game for 30 minutes on Switch".

### Making an admin account

New accounts get the `user` role. To give an account access to the Admin Status screen, update it in the database:

```sql
UPDATE users SET role = 'admin' WHERE email = 'you@example.com';
```

---

## Running the Tests

The tests use mocks, so they don't need a live database. Install both projects' dependencies first, because the frontend tests use the backend's `tsx`.

```shell
# From backend/
npm test                  # game metadata, reviews, library and filters
npm run test:chat         # Vector and saved chats
npm run test:migrations   # database migrations

# From frontend/
npm run test:chat         # chat and Vector reliability
```

---

## Deployment

The app runs on [Render](https://render.com/) as two services built from this repository. Both redeploy automatically when changes are merged into `main`.

| Service | URL |
|---|---|
| Frontend | https://cortex-frontend-expo.onrender.com/ |
| Backend API | https://cortex-ag81.onrender.com/ |

To deploy your own copy:

### 1. Database

Run the migrations from your own machine against the production database before the first deploy:

```shell
cd backend
npm run migrate
```

### 2. Backend (Render Web Service)

| Setting | Value |
|---|---|
| Root directory | `backend` |
| Build command | `npm install && npm run build` |
| Start command | `npm start` |
| Environment | Every variable in `backend/.env.example` except `PORT`, which Render sets |

Upload the database CA certificate as a Render **Secret File** and set `DATABASE_CA_PATH` to `/etc/secrets/<filename>`.

### 3. Frontend (Render Static Site)

| Setting | Value |
|---|---|
| Root directory | `frontend` |
| Build command | `npm install && npx expo export --platform web` |
| Publish directory | `dist` |
| Environment | `EXPO_PUBLIC_API_URL` and the `EXPO_PUBLIC_FIREBASE_*` variables |

Set `EXPO_PUBLIC_API_URL` to the backend URL **including `/api`**, for example `https://cortex-ag81.onrender.com/api`. These variables are read at build time, so redeploy after changing one.

### 4. Firebase

Add the frontend's domain under **Authentication → Settings → Authorized domains**, or Google sign-in will fail.

### 5. Check it

Open `<backend URL>/api/health`, then sign in on the frontend and ask Vector for a recommendation.

---

## API Overview

Auth, preferences, library, saved chat and review-editing routes require a Firebase ID token (`Authorization: Bearer <token>`). The health and catalog routes are public. Recommendations work for guests and are personalized when a token is sent. `GET /` returns a list of the main endpoints.

| Area | Endpoints |
|---|---|
| System | `GET /api/health` |
| Auth | `POST /api/auth/sync`, `GET /api/auth/role`, `DELETE /api/auth/me` |
| Preferences | `GET /api/preferences`, `PUT /api/preferences` |
| Catalog | `GET /api/games`, `GET /api/games/browse`, `GET /api/games/search`, `GET /api/games/:id` |
| Library | `GET /api/library`, `POST /api/library`, `DELETE /api/library/:gameId` |
| Reviews | `PUT /api/reviews/:gameId`, `GET /api/reviews/:gameId`, `DELETE /api/reviews/:gameId` |
| Recommendations | `POST /api/recommendations/chat`, `GET /api/recommendations/recent` (sign-in required) |
| Saved chats | `/api/chat/conversations` (create, list, open, message and delete) |
| Metadata | `GET /api/metadata/platforms`, `GET /api/metadata/genres` |

See [ARCHITECTURE.md](ARCHITECTURE.md) for how these fit together.

---

## Project Status

Version 1 is complete: all Must Have user stories are finished, and the app has been live since November 22, 2026.

Planned future work:

- Public ratings and reviews
- Integrations with Steam, PlayStation, Xbox and Nintendo accounts
- Direct messaging and groups
- Native iOS and Android apps
- Further Vector speed and stability improvements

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
