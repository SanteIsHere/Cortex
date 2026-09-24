# System Architecture & Technical Specifications

This document outlines the project structure, node package dependencies, and environment configurations for both the Frontend and Backend tiers as specified in Section 5 of the SRS document.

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
│   ├── App.tsx               # Application root entry point
│   ├── app.json              # Expo configuration manifest
│   ├── babel.config.js       # Babel plugin configuration (NativeWind)
│   ├── tailwind.config.js    # Tailwind theme & content configuration
│   ├── package.json          # Frontend packages and build scripts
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

### Backend Packages (backend/)
Run the following installation commands inside VideoGameRecApp-CSC400/backend:

#### Production Dependencies
npm install express cors dotenv zod mysql2 firebase-admin @google/genai

* express (^4.19.2): Minimalist web framework for routing REST API requests.
* cors (^2.8.5): Express middleware to enable Cross-Origin Resource Sharing with the Expo client.
* dotenv (^16.4.5): Zero-dependency module that loads environment variables from .env.
* zod (^3.23.8): TypeScript-first schema declaration and runtime validation library for HTTP request bodies.
* mysql2 (^3.9.8): High-performance MySQL client supporting prepared statements and connection pooling.
* firebase-admin (^12.1.0): Server-side SDK to verify client-issued JWT tokens and manage user permissions.
* @google/genai (^0.1.1): Official Google Gen AI SDK used to orchestrate prompts and communicate with the Gemini API.

#### Development Dependencies
npm install -D typescript tsx @types/node @types/express @types/cors

* typescript (^5.4.5): TypeScript language compiler and type checker.
* tsx (^4.19.0): TypeScript execute daemon for watching and re-running files on change without a build step.
* @types/node, @types/express, @types/cors: Type definitions providing autocompletion and static validation.

---

### Frontend Packages (frontend/)
Run the following installation commands inside VideoGameRecApp-CSC400/frontend:

#### Core Expo & Web Runtime
NOTE: `npx` is an alias for `npm exec`

npx expo install react-dom react-native-web @expo/metro-runtime

* react-dom & react-native-web: Renders React Native components and primitives inside desktop browser environments.
* @expo/metro-runtime: Fast refresh and bundling runtime for Expo web development.

#### UI Styling Layer (NativeWind)
npm install nativewind
npm install -D tailwindcss@^3.3.2

* nativewind: Compiles Tailwind CSS utility classes into universal React Native styling objects.
* tailwindcss: Utility-first CSS engine (pinned to v3 for NativeWind compatibility).

#### State Management & Client Services
npm install @tanstack/react-query firebase

* @tanstack/react-query: Asynchronous data-fetching, caching, and server-state synchronization.
* firebase: Client authentication SDK for Google OAuth 2.0 and login session persistence.

---

## 3. Environment Variable Blueprints

### `backend/.env.example`
Environment variables to set for the **backend**.
```
PORT=5000
NODE_ENV=development

\# MySQL Database Configuration
DATABASE_HOST="127.0.0.1"
DATABASE_USER="root"
DATABASE_PASSWORD=""
DATABASE_NAME="videogame_rec_db"
DATABASE_PORT=3306

\# Google Gemini API
GEMINI_API_KEY="your-gemini-api-key-here"

\# Firebase Admin SDK Credentials
FIREBASE_PROJECT_ID=""
FIREBASE_CLIENT_EMAIL=""
FIREBASE_PRIVATE_KEY=""
```

### `frontend/.env.example`
Environment variables to set for the **frontend**.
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

