// frontend/src/services/firebase.ts
import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, Auth } from 'firebase/auth';

const localTest = process.env.EXPO_PUBLIC_FIREBASE_LOCAL_TEST === 'true';
if (localTest && (process.env.NODE_ENV !== 'development' || process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID !== 'demo-gamefinder-local' ||
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL !== 'http://127.0.0.1:9100' ||
    process.env.EXPO_PUBLIC_API_URL !== 'http://127.0.0.1:5052/api')) {
  throw new Error('Unsafe local Firebase frontend configuration.');
}
if (!localTest && process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL) throw new Error('Emulator requires explicit local opt-in.');
const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || '',
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID || '',
};

if (localTest && (getApps().length || !firebaseConfig.apiKey)) throw new Error('Local Firebase requires a fresh app and explicit local API key.');

let app: FirebaseApp | null = null;
let authInstance: Auth | null = null;

// Only initialize if a valid API key exists
if (firebaseConfig.apiKey && firebaseConfig.apiKey.length > 0) {
  try {
    app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
    authInstance = getAuth(app);
    if (localTest) connectAuthEmulator(authInstance, 'http://127.0.0.1:9100');
  } catch (err) {
    if (localTest) throw err;
    console.warn('[Firebase Init Warning] Failed to initialize Firebase client SDK:', err);
  }
} else {
  console.warn('[Firebase Config Warning] EXPO_PUBLIC_FIREBASE_API_KEY is missing in frontend/.env.');
}

export const auth = authInstance;
