# System Architecture & Technical Specifications

This document outlines the system architecture, directory boundaries, framework responsibilities, and technical configurations for both the Frontend and Backend tiers, as specified in Section 5 of the SRS (v3.0).

---

## 1. Architectural Pattern & Data Flow

The platform implements a Decoupled Client-Server (REST API) architecture:

* **Presentation Tier (React Native with Expo):** Cross-platform mobile/web client communicating strictly with the backend via HTTPS, exchanging structured JSON payloads.
* **Application Logic Tier (Node.js with Express):** Central API gateway handling request parsing, Zod validation, external service orchestration (Google Gemini, RAWG, IGDB), difficulty lookups, and database persistence.
* **Persistence & Identity Tier:** Relational storage on a MySQL 8.0-compatible database hosted on **TiDB Cloud**, alongside Firebase Authentication for client identity and server-side JWT verification.

### External services

| Service | Role | Notes |
|---|---|---|
| Google Gemini API | Powers Vector, which returns up to 3 ranked recommendations as structured JSON | Called only from the backend |
| IGDB API (via Twitch OAuth) | Primary game catalog and metadata | Token cached in memory; requests time out after 6 s |
| RAWG API | Fallback catalog when IGDB fails | Requests time out after 6 s |
| Game difficulty dataset | Community difficulty votes for about 3,000 games | `backend/data/game_difficulty.csv`, loaded at server start. Source: [Video Games: Gameplay, Reviews, Sentiment Scores](https://www.kaggle.com/datasets/aaronrmartin/video-games-gameplay-reviews-sentiment-scores) (aaronrmartin, Kaggle) |
| Firebase Authentication | Email/password and Google sign-in | Backend verifies ID tokens with `firebase-admin` |
| TiDB Cloud | MySQL 8.0-compatible database | Port 4000, TLS required |

### Recommendation request flow

1. The client sends `POST /api/recommendations/chat` with the user's message (plus a Firebase token when signed in).
2. The auth middleware verifies the token, if one is present.
3. If personalization is on, the backend loads the user's saved preferences: platforms, genres, difficulty and time budget.
4. Genre detection selects difficulty reference data from the dataset.
5. Gemini returns up to three ranked recommendations in JSON.
6. Each recommendation is enriched with IGDB metadata (RAWG on failure), cached, and logged to `recommendations` for signed-in users.
7. If Gemini is unreachable, the API returns HTTP 500 with the error code `VECTOR_UNREACHABLE`, and the client shows a friendly message.

---

## 2. Directory Structure

```text
Cortex/
├── frontend/
│   ├── src/
│   │   ├── components/       # Reusable UI (AuthModal, ChatModal, GameCard, Badge)
│   │   ├── screens/          # Home, Catalog, Library, Profile, AdminStatus
│   │   ├── services/         # Firebase client initialization
│   │   ├── themes/           # Color tokens
│   │   ├── types/            # TypeScript interfaces matching API contracts
│   │   ├── utils/            # Data adapters (RAWG/IGDB payload → game card)
│   │   └── mocks/            # Mock data for UI development
│   ├── App.tsx               # Root component, navigation and auth state
│   ├── index.ts              # Expo entry point (registerRootComponent)
│   ├── app.json              # Expo configuration manifest
│   ├── babel.config.js       # Babel preset configuration
│   ├── package.json          # Frontend packages and Expo scripts
│   ├── tsconfig.json         # TypeScript configuration for React Native
│   └── .env.example          # Public frontend environment variables template
│
└── backend/
    ├── data/
    │   └── game_difficulty.csv   # Difficulty dataset (about 3,000 games)
    ├── database/
    │   ├── schema.sql            # Current full schema (use for new databases)
    │   └── migrations/           # Numbered upgrade scripts for existing databases
    ├── src/
    │   ├── config/           # MySQL connection pool and Firebase Admin SDK setup
    │   ├── database/         # Transactions, Zod validation, typed DB errors
    │   ├── middleware/       # Firebase JWT authentication
    │   ├── routes/           # Express routers: auth, preferences, library, reviews, recommendations, metadata
    │   ├── services/         # Gemini, RAWG, IGDB, difficulty, genre, caching, library, reviews, users
    │   ├── types/            # Server-side TypeScript types
    │   └── server.ts         # Express app, middleware pipeline, catalog routes, listener
    ├── package.json          # Backend packages and scripts
    ├── tsconfig.json         # TypeScript compiler configuration
    └── .env.example          # Backend credentials template
```

> **Environment files:** Real `.env` files contain secrets and are ignored by Git. Create your local configuration from the `.env.example` templates.

---

## 3. Core Frameworks & Rationale

Exact versions are locked in `backend/package.json` and `frontend/package.json`.

### Backend
* **Express & CORS:** REST routing, request pipeline and cross-origin access for the client.
* **Zod:** Runtime validation and sanitization of request payloads and data written to the database.
* **dotenv:** Loads `.env` variables into `process.env` at startup.
* **mysql2:** Connection pooling and parameterized SQL queries (prevents SQL injection).
* **firebase-admin:** Verifies Firebase ID tokens and supports role-based access (`user` / `admin`).
* **@google/genai:** Official Gemini SDK used for structured recommendation output.
* **csv-parse:** Loads the difficulty dataset at startup.
* **tsx:** Runs TypeScript directly with file watching during development.

### Frontend
* **Expo & React Native:** Cross-platform mobile and web rendering from one TypeScript codebase.
* **react-dom, react-native-web, @expo/metro-runtime:** Run the app in desktop browsers.
* **NativeWind & Tailwind CSS:** Utility-class styling compiled to React Native styles.
* **Firebase (client SDK):** Email/password and Google sign-in, and session persistence.
* *@tanstack/react-query is installed but not currently used; data fetching uses `fetch` with React state.*

---

## 4. Environment Configuration

Templates live at `backend/.env.example` and `frontend/.env.example`. The backend needs database, Gemini, Firebase Admin, RAWG and Twitch (IGDB) credentials; the frontend needs the API URL and the Firebase web config.

---

## 5. Architectural Gotchas & Troubleshooting

### 1. SDK 52 Root Entry Point (index.ts)
Expo SDK 52 requires a root `frontend/index.ts` that registers the root component for web and native runtimes, via `registerRootComponent(App)` from `expo`.

### 2. NativeWind PostCSS / Metro Bundling Conflicts
NativeWind's PostCSS transformations can collide with Metro's web bundling. If you see errors about async plugins, check that `frontend/babel.config.js` uses the standard presets and start Metro with a clean cache: `npx expo start -c`.

### 3. Server-Side Execution of Gemini SDK
`@google/genai` must stay on the backend. Calling Gemini from the Expo client would expose `GEMINI_API_KEY` in the client bundle.

### 4. Schema vs. Migrations
The numbered files in `backend/database/migrations/` are the source of truth. `npm run migrate` (in `backend/`) applies the ones a database is missing and records each in `schema_migrations`; new databases are built the same way, starting from `001_initial.sql`. Existing databases created before the runner need `npm run migrate:baseline` once.

To change the schema: add a new migration with the next number (`NNN_short_description.sql`), and update `schema.sql` to match. `schema.sql` is the readable snapshot of the current schema, and `npm run test:migrations` fails if it and the migrations disagree. Never edit a migration that has already been applied anywhere; the runner detects edits (by checksum) and refuses to continue. TiDB/MySQL schema changes can't be rolled back, so keep each migration small and statement-by-statement safe.

### Game Metadata Sources
`services/gameMetadata.ts` routes catalog lookups: IGDB first, RAWG as the fallback (`GAME_METADATA_PRIMARY=rawg` swaps them). A provider that fails is skipped for 2 minutes, so an outage costs one timeout rather than one per request. IGDB and RAWG number their games differently, so every game carries `api_source` alongside `external_api_id`; detail lookups (`GET /api/games/:id?source=igdb|rawg`), the `games` cache and library saves all use the pair, and an ID is never sent to the other provider. Games cached before IGDB became primary are `rawg`, which is also the default when a client omits the source. The `games.rawg_rating` column holds the community rating from whichever provider the game came from.

### 5. TiDB Cloud Connections
TiDB Cloud listens on port **4000** and requires TLS. Connection errors such as `ER_SECURE_TRANSPORT_REQUIRED` mean TLS is missing; check `backend/src/config/dbConn.ts` and your `.env` values.
