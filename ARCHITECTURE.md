# System Architecture & Technical Specifications

This document outlines the system architecture, directory boundaries, framework responsibilities, and technical configurations for both the Frontend and Backend tiers as specified in Section 5 of the SRS document.

---

## 1. Architectural Pattern & Data Flow

The platform implements a Decoupled Client-Server (REST API) architecture:

* Presentation Tier (React Native with Expo): Cross-platform mobile/web client communicating strictly with the backend via HTTPS exchanging structured JSON payloads.
* Application Logic Tier (Node.js with Express): Central API gateway handling request parsing, payload validation, external service orchestration (Google Gemini API, RAWG API), and database persistence.
* Persistence & Identity Tier: Relational storage hosted on MySQL 8.0 alongside Firebase Authentication for client identity management and server-side JWT verification.

---

## 2. Directory Structure Blueprint

```text
VideoGameRecApp-CSC400/
├── frontend/
│   ├── assets/               # Splash screens, icons, and static image assets
│   ├── src/
│   │   ├── components/       # Reusable UI elements (cards, badges, modals, inputs)
│   │   ├── screens/          # Primary views (Login, AI Chat, Catalog, Details)
│   │   ├── services/         # Client API fetch wrappers and React Query hooks
│   │   └── types/            # TypeScript interfaces matching database models & API contracts
│   ├── App.tsx               # Root application router and screen layout container
│   ├── index.ts              # Expo root application register entry point
│   ├── app.json              # Expo configuration manifest
│   ├── babel.config.js       # Babel preset configuration
│   ├── tailwind.config.js    # Tailwind theme & content paths (NativeWind)
│   ├── package.json          # Frontend packages and Metro scripts
│   ├── tsconfig.json         # TypeScript configuration for React Native
│   └── .env.example          # Public frontend environment variables template
│
└── backend/
    ├── src/
    │   ├── config/           # Database connection pool & Firebase Admin SDK initialization
    │   ├── middleware/       # JWT token authentication and Zod request body validation
    │   ├── routes/           # Express REST endpoints (/auth, /users, /games, /recommendations)
    │   ├── services/         # Gemini API prompt orchestration & RAWG service
    │   ├── types/            # Server-side TypeScript interfaces & Zod validation schemas
    │   └── server.ts         # Express server initialization, middleware pipeline, and port listener
    ├── package.json          # Backend packages and dev scripts
    ├── tsconfig.json         # TypeScript compiler configuration for Node.js
    └── .env.example          # Backend credentials template (Database, API keys, secrets)
```

> Note on Environment Files: Actual .env files contain local secrets and are strictly ignored by version control (.gitignore). Developers must instantiate their local environment configurations from the provided .env.example templates.

---

## 3. Core Architectural Frameworks & Rationale

Exact dependency manifests and version locks are managed directly in backend/package.json and frontend/package.json. Below is the architectural role of each primary library:

### Backend Services
* Express & CORS: Provides RESTful HTTP routing, request pipelines, and handles Cross-Origin Resource Sharing with the client.
* Zod: Enforces runtime schema validation and sanitization on incoming HTTP request payloads before reaching controllers.
* dotenv: Ingests local .env variables into process.env during server initialization.
* mysql2: Manages high-performance connection pooling and parameterized SQL queries to prevent SQL injection.
* firebase-admin: Decodes and validates client-provided Firebase JWT Bearer tokens to enforce role-based access control (user vs. admin).
* @google/genai: Official Google Gen AI SDK used to orchestrate prompts and generate structured recommendation payloads from Gemini.
* tsx: TypeScript execution engine providing fast development iteration and file watching without requiring manual build compilation steps.

### Frontend Client
* Expo & React Native: Framework for declarative, cross-platform mobile and web rendering from a unified TypeScript codebase.
* react-dom, react-native-web, @expo/metro-runtime: Metro web runtime adapters enabling execution and testing inside desktop web browsers.
* NativeWind & Tailwind CSS: Compiles utility-first CSS classes directly into React Native style primitives for consistent design tokens.
* @tanstack/react-query: Manages client-side asynchronous data fetching, cache invalidation, and server-state synchronization.
* Firebase: Client authentication SDK handling Google OAuth 2.0 flows and managing client-side session tokens.

---

## 4. Environment Blueprints
Environment template files to store API keys and other secrets are stored at the root of /backend and /frontend.

### backend/.env.example

```
PORT=5000
NODE_ENV=development

# MySQL Database Configuration
DATABASE_HOST="127.0.0.1"
DATABASE_PORT=3306
DATABASE_USER="root"
DATABASE_PASSWORD=""
DATABASE_NAME="videogame_rec_db"

# Google Gemini API
GEMINI_API_KEY=""

# Firebase Admin SDK Credentials
FIREBASE_PROJECT_ID=""
FIREBASE_CLIENT_EMAIL=""
FIREBASE_PRIVATE_KEY=""
```

### frontend/.env.example
```
# Backend REST Endpoint
EXPO_PUBLIC_API_URL="http://localhost:5000/api"

# Firebase Client Web Config
EXPO_PUBLIC_FIREBASE_API_KEY=""
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=""
EXPO_PUBLIC_FIREBASE_PROJECT_ID=""
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=""
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=""
EXPO_PUBLIC_FIREBASE_APP_ID=""
```
---

## 5. Architectural Gotchas & Troubleshooting

### 1. SDK 52 Root Entry Point (index.ts)
Expo SDK 52 requires a root frontend/index.ts registering the root component to support web and native runtimes. Register the root component via registerRootComponent(App) from 'expo'.

### 2. NativeWind PostCSS / Metro Bundling Conflicts
NativeWind runs PostCSS transformations that can collide with Metro's synchronous web bundling. If you encounter errors regarding async plugins, ensure frontend/babel.config.js uses standard presets and start Metro with a clean cache (npx expo start -c).

### 3. Server-Side Execution of Gemini SDK
The @google/genai library must remain strictly on the backend. Calling Gemini directly from the Expo client exposes your GEMINI_API_KEY in client-side bundles and bypasses user library filtering.
