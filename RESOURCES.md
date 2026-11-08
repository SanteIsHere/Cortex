# Team Learning & Technical Resources

This document compiles foundational learning guides, conceptual models, and technical documentation for our core stack: **React Native (Expo)**, **NativeWind (Tailwind CSS)**, **Node.js (Express)**, and **TypeScript**.

---

## 1. Architecture Mental Model

Our project implements a **Decoupled Client-Server Architecture** using a unified TypeScript ecosystem across both tiers:

* **Frontend (React Native with Expo & NativeWind):** 
  * Declarative UI where state drives rendering (`useState`, `useEffect`).
  * Mobile-first cross-platform primitives replace browser DOM elements (`<View>`, `<Text>`, `<TouchableOpacity>`/`<Pressable>`).
  * NativeWind translates Tailwind utility classes directly into native device style objects, avoiding verbose `StyleSheet` objects while maintaining touch ergonomics.
* **Backend (Node.js with Express):** 
  * Asynchronous, event-driven runtime serving as our REST API layer.
  * Express defines route handlers that parse JSON request bodies, query MySQL, orchestrate Gemini API prompts, and return structured JSON responses.
* **TypeScript:** 
  * Provides compile-time type safety across client and server.
  * Shared `interface` and `type` contracts prevent runtime mismatches between database schemas, API payloads, and UI component props.

---

## 2. Recommended Documentation & Interactive Guides

### NativeWind & Tailwind CSS (Styling Layer)
* **[NativeWind Official Documentation & Getting Started](https://www.nativewind.dev/):** Step-by-step setup guides for Expo, Babel presets, and using utility classes like `className="flex-1 bg-slate-900 p-4"`.
* **[Tailwind CSS Utility Class Reference](https://tailwindcss.com/docs):** Comprehensive dictionary for spacing (`p-4`, `m-2`), flexbox alignments (`items-center`, `justify-between`), typography, and color palettes.
* **[Tailwind Cheat Sheet (Quick Class Lookup)](https://nerdcave.com/tailwind-cheat-sheet):** Searchable reference for mapping visual design concepts directly to short class names.

### React Native & Expo (UI Framework)
* **[Expo Official Tutorial ("Sticker Smash")](https://docs.expo.dev/tutorial/introduction/):** Official step-by-step introduction to layout design, touch handling, and multi-platform navigation.
* **[React Native Express](https://www.reactnativeexpress.com/):** Visual, interactive reference covering core components, layouts, state management, and props in bite-sized snippets.
* **[React.dev Learn Guide](https://react.dev/learn):** Foundational conceptual overview of component hierarchy, state updates, and unidirectional data flow ("Thinking in React").

### Node.js & Express (Backend Layer)
* **[Express.js Getting Started Guide](https://expressjs.com/en/starter/installing.html):** Core routing, request/response cycles, and middleware pipeline documentation.
* **[Node.js Asynchronous Flow (async/await)](https://developer.mozilla.org/en-US/docs/Learn/JavaScript/Asynchronous/Promises):** Practical guide to non-blocking I/O, Promises, and error handling for database queries and external HTTP requests.

### TypeScript (Type Safety)
* **[TypeScript Handbook (For OOP / Typed Programmers)](https://www.typescriptlang.org/docs/handbook/typescript-in-5-minutes-oop.html):** Maps traditional static language concepts (interfaces, generics, compile-time checks) directly into TypeScript syntax.
* **[Total TypeScript Beginners Tutorial](https://www.totaltypescript.com/tutorials/beginners-typescript):** Fast, exercise-driven introduction to typing functions, objects, and asynchronous data.

---

## 3. Video Walkthroughs

* **[NativeWind & Tailwind CSS in React Native](https://www.youtube.com/results?search_query=nativewind+react+native+expo+tutorial):** Search index for setting up Tailwind classes inside Expo projects.
* **[Full-Stack React Native & Node.js Application Tutorial](https://www.youtube.com/watch?v=N64GtqouQXk):** End-to-end video guide showing how an Expo React Native frontend connects to an Express.js backend API with payload validation.

---

## 4. Key Libraries & Services in Use

* **UI Styling:** NativeWind (Tailwind CSS for React Native)
* **Schema Validation:** Zod (HTTP request runtime validation on Express routes)
* **Authentication:** Firebase Authentication (Stateless JWT token verification)
* **Database Driver / Storage:** mysql2 driver; MySQL 8.0-compatible database hosted on TiDB Cloud (previously Google Cloud SQL and Microsoft Azure)
* **AI Orchestration:** Google Gemini API (`@google/genai`), powering the Vector assistant
* **Catalog APIs:** RAWG Video Games Database API (primary) / IGDB via Twitch OAuth (fallback)
* **Difficulty Data:** `backend/data/game_difficulty.csv`, derived from [Video Games: Gameplay, Reviews, Sentiment Scores](https://www.kaggle.com/datasets/aaronrmartin/video-games-gameplay-reviews-sentiment-scores) by aaronrmartin on Kaggle

---

## 5. Service Documentation

* **[Google Gemini API Docs](https://ai.google.dev/gemini-api/docs):** Structured output (JSON mode) and the `@google/genai` SDK.
* **[RAWG API Docs](https://rawg.io/apidocs):** Game search, details and filtering parameters.
* **[IGDB API Docs](https://api-docs.igdb.com/):** Apicalypse query syntax and Twitch client-credentials authentication.
* **[TiDB Cloud Docs](https://docs.pingcap.com/tidbcloud/):** Connecting from Node.js (`mysql2`), TLS requirements and MySQL compatibility.
* **[Video Games: Gameplay, Reviews, Sentiment Scores (Kaggle)](https://www.kaggle.com/datasets/aaronrmartin/video-games-gameplay-reviews-sentiment-scores):** Source dataset for game difficulty ratings (aaronrmartin).
* **[Firebase Authentication Docs](https://firebase.google.com/docs/auth):** Client sign-in and verifying ID tokens with the Admin SDK.
