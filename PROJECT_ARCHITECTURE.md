# System Architecture & Technical Specifications

This document outlines the project directory structure, node package dependencies, environment configurations, and setup gotchas for both the **Frontend** and **Backend** tiers as specified in Section 5 of the SRS document.

---

## 1. Directory Structure Blueprint

The repository is organized into two distinct application directories:

```text
VideoGameRecApp-CSC400/
├── frontend/
│   ├── assets/               # Splash screens, icons, and static branding assets
│   ├── src/
│   │   ├── components/       # Reusable UI elements (cards, badges, modals, inputs)
│   │   ├── screens/          # Primary views (Login, AI Chat, Library, Details, Profile)
│   │   ├── types/            # TypeScript interfaces matching database models & API contracts
│   │   └── services/         # Client API fetch wrappers and React Query hooks
│   ├── App.tsx               # Root view container and screen layout
│   ├── index.ts              # Expo root application register entry point
│   ├── app.json              # Expo configuration manifest
│   ├── babel.config.js       # Babel preset configuration
│   ├── tailwind.config.js    # Tailwind theme & content paths
│   ├── package.json          # Frontend packages and Metro scripts
│   ├── tsconfig.json         # TypeScript configuration for React Native
│   └── .env.example          # Frontend public environment variables
│
└── backend/
    ├── src/
    │   ├── config/           # Database connection pool & Firebase Admin SDK initialization
    │   ├── middleware/       # JWT token authentication and Zod request body validation
    │   ├── routes/           # Express REST endpoints (/auth, /users, /games, /recommendations)
    │   ├── services/         # Gemini API prompt orchestration & MySQL query repositories
    │   ├── types/            # Server-side TypeScript interfaces & Zod validation schemas
    │   └── server.ts         # Express initialization, middleware pipeline, and port listener
    ├── package.json          # Backend packages and dev scripts
    ├── tsconfig.json         # TypeScript compiler configuration for Node.js
    └── .env.example          # Backend credentials template (Database, API keys, secrets)
```

---

## 2. Dependencies & Package Installation

### Backend Packages (`backend/`)

Run the following installation commands inside `VideoGameRecApp-CSC400/backend`:

#### Production Dependencies

```bash
npm install express cors dotenv zod mysql2 firebase-admin @google/genai@latest
```

- **express** (^4.19.2): Minimalist web framework for routing REST API requests.
- **cors** (^2.8.5): Express middleware to enable Cross-Origin Resource Sharing with the Expo client.
- **dotenv** (^16.4.5): Module that loads environment variables from `.env`.
- **zod** (^3.23.8): TypeScript-first schema declaration and runtime validation library for HTTP request bodies.
- **mysql2** (^3.9.8): High-performance MySQL client supporting prepared statements and connection pooling.
- **firebase-admin** (^12.1.0): Server-side SDK to verify client-issued JWT tokens and manage user permissions.
- **@google/genai** (`latest`): Official Google Gen AI SDK used to orchestrate prompts and communicate with the Gemini API.

#### Development Dependencies

```bash
npm install -D typescript tsx @types/node @types/express @types/cors
```

- **typescript** (^5.4.5): TypeScript language compiler and type checker.
- **tsx** (^4.19.0): TypeScript execution daemon for watching and re-running files on change without a build step (`tsx watch src/server.ts`).
- **@types/node, @types/express, @types/cors**: Static type definitions providing autocomplete and compile-time validation.

---

### Frontend Packages (`frontend/`)

Run the following installation commands inside `VideoGameRecApp-CSC400/frontend`:

#### Core Expo & Web Runtime

First make sure to install Expo:

```bash
npm install expo
```

Then install the dependencies for Expo.

```bash
npx expo install react-dom react-native-web @expo/metro-runtime expo-asset
```

- **react-dom & react-native-web**: Renders React Native primitives inside desktop browser environments.
- **@expo/metro-runtime**: Fast refresh and bundling runtime for Expo web development.
- **expo-asset**: Asset loading and resolution plugin required by Metro bundler during web builds.

#### State Management & Client Services

```bash
npm install @tanstack/react-query firebase
```

- **@tanstack/react-query**: Asynchronous data-fetching, caching, and server-state synchronization.
- **firebase**: Client authentication SDK for Google OAuth 2.0 and login session persistence.

#### UI Styling Layer (NativeWind & Tailwind)

```bash
npm install nativewind
npm install -D tailwindcss@^3.3.2
```

- **nativewind**: Compiles Tailwind CSS utility classes into universal React Native styling objects.
- **tailwindcss**: Utility-first CSS engine (pinned to v3 for NativeWind compatibility).

---

## 3. Environment Variable Blueprints

### `backend/.env.example`

```env
PORT=5000
NODE_ENV=development

# MySQL Database Configuration
DATABASE_HOST="127.0.0.1"
DATABASE_USER="root"
DATABASE_PASSWORD=""
DATABASE_NAME="videogame_rec_db"
DATABASE_PORT=3306

# Google Gemini API
GEMINI_API_KEY="your-gemini-api-key-here"

# Firebase Admin SDK Credentials
FIREBASE_PROJECT_ID=""
FIREBASE_CLIENT_EMAIL=""
FIREBASE_PRIVATE_KEY=""
```

### Firebase Credentials

Firebase Admin credentials can be acquired by navigating to the Firebase Console:

1. Go to **Project Settings > Service accounts**.
2. Select **Generate new private key** to download the service account JSON.
3. Map `project_id`, `client_email`, and `private_key` from the JSON to the corresponding variables in `backend/.env`.

> **Security Note:** Never commit the downloaded JSON key file or your local `.env` to version control.

### `frontend/.env.example`

```env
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

## 4. Known Setup Gotchas & Troubleshooting Guide

### 1. `@google/genai` Package Resolution (`ETARGET` Error)

- **Symptom:** `npm error code ETARGET: No matching version found for @google/genai@^0.1.1` when installing backend packages.
- **Fix:** Do not hardcode early pre-release semver tags. Always specify `npm install @google/genai@latest` in `backend/package.json`.

### 2. Missing Expo Entry Point (`index.ts`)

- **Symptom:** Metro fails on launch with `Cannot find entry file: index.ts`.
- **Fix:** Expo SDK 52 requires a root `index.ts` in `frontend/` registering the root component:
    ```typescript
    import { registerRootComponent } from "expo";
    import App from "./App";

    registerRootComponent(App);
    ```

### 3. Missing `expo-asset` Dependency

- **Symptom:** `Error: The required package 'expo-asset' cannot be found` during `npx expo start`.
- **Fix:** Run `npx expo install expo-asset` inside `frontend/`. Using `npx expo install` guarantees package alignment with the installed Expo SDK.

### 4. React Native Version Alignment Warnings

- **Symptom:** Terminal warnings noting version mismatches (e.g., `react-native@0.76.6 - expected version: 0.76.9`).
- **Fix:** Run `npx expo install --fix` inside `frontend/` to automatically update packages to versions tested and locked by Expo.

### 5. NativeWind PostCSS / Metro Bundler Crash (`Use process(css).then(cb)`)

- **Symptom:** Metro throws `Web Bundling failed: Use process(css).then(cb) to work with async plugins` when opening web (`w`).
- **Cause:** NativeWind v2 and Tailwind v3.3 run asynchronous PostCSS transformations that collide with Metro's synchronous web CSS pipeline if unconfigured.
- **Fix:** If not currently using Tailwind utility classes in your views, keep `frontend/babel.config.js` minimalist:
    ```javascript
    module.exports = function (api) {
        api.cache(true);
        return {
            presets: ["babel-preset-expo"],
        };
    };
    ```
    Clear the cache whenever modifying Babel or bundler configurations:
    ```bash
    npx expo start -c
    ```
