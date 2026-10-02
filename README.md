# Video Game Recommendation System

An AI-driven video game recommendation mobile and web application built with React Native (Expo), Node.js (Express), Google Gemini API, and MySQL.

---

## Prerequisites

* Node.js: >= 20.x
* npm: >= 10.x
* MySQL: 8.0 (Local instance or Cloud SQL proxy)

---

## Local Setup & Quickstart

### 1. Clone the Repository
git clone [https://github.com/](https://github.com/)<your-org>/VideoGameRecApp-CSC400.git
cd VideoGameRecApp-CSC400

### 2. Backend Setup
1. Navigate to the backend directory and install dependencies:
   cd backend
   npm install

2. Initialize your local environment file:
   cp .env.example .env

3. Open .env and fill in your MySQL credentials, GEMINI_API_KEY, and Firebase service account details.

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
