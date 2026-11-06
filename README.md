# Cortex

An AI-driven video game recommendation mobile and web application built with React Native (Expo), Node.js (Express), Google Gemini API, and MySQL.

---

## Prerequisites

- Node.js: >= 20.x
- npm: >= 10.x
- MySQL: 8.0 (Local instance or Cloud SQL proxy)

---

## Local Setup & Quickstart

### 1. Clone the Repository

```shell
git clone https://github.com/SanteIsHere/Cortex.git
cd Cortex
```

### 2. Backend Setup

1. Navigate to the backend directory and install dependencies:
   cd backend
   npm install

2. Initialize your local environment file:
   cp .env.example .env

3. Open .env and fill in your MySQL credentials, GEMINI_API_KEY, and Firebase service account details. Set `DATABASE_CA_PATH` to an absolute path to the trusted **public CA certificate/bundle** for that database server, for example `/absolute/path/to/trusted-ca-bundle.pem` (replace the placeholder).

   Obtain the CA from your database provider's authenticated connection instructions or your database administrator through a trusted channel. For a publicly trusted server, use the provider-recommended system CA bundle; for a local/private-CA server, use your administrator's CA and configure the server for TLS. `DATABASE_HOST` must match the server certificate's DNS name or IP SAN. Do not use a private key, an unverified certificate copied from a failing connection, or disable certificate/hostname verification.

   `DATABASE_CA_PATH` is now mandatory for **every backend environment**, including existing teammate and deployment configurations. Missing, unreadable or empty CA files stop startup; untrusted certificates and hostname mismatches reject connections. Provision the CA file on each machine/deployment before starting this version; a developer's local path is not portable. Keep `.env`, passwords, service-account keys and local certificate files out of Git. This setup does not change or initialize any database; select only your approved target and restricted account. Backend test runs use mocks and do not require a live database.

   Run chat regressions from `backend` with `npm run test:chat`. Frontend test scripts also use the existing backend `tsx` development dependency, so install both projects' dependencies before running frontend tests.

4. Launch the development server:
   npm run dev
   (The server boots on http://localhost:5000 with hot-reloading active.)

### 3. Frontend Setup

1. In a new terminal window, navigate to the frontend directory and install dependencies:
   cd frontend
   npm install

2. Initialize your local environment file:
   cp .env.example .env

3. Open .env and verify EXPO_PUBLIC_API_URL points to http://localhost:5000/api.

4. Launch Expo:
   npx expo start

5. Press w in the terminal to launch the web client in your default browser.

---

## Verifying Connectivity

1. Verify Backend: Open http://localhost:5000/api/health in your browser. You should receive:
   {"status":"ok","message":"Backend server is running and reachable"}

2. Verify Frontend-to-Backend: In the Expo web application, click the Ping Backend Server button to confirm end-to-end communication and view the sample catalog payload.

---

## Contributing & Git Workflow

All active development must originate from a dedicated feature branch. Direct pushes to main are strictly prohibited. Refer to WORKFLOW.md for branch naming standards, commit conventions, and pull request procedures.
