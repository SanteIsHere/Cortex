import dotenv from 'dotenv';
dotenv.config(); // <-- Load variables before reading process.env

import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const emulator = process.env.FIREBASE_LOCAL_TEST === 'true';
if (emulator && (process.env.NODE_ENV !== 'development' ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9100' ||
    process.env.FIREBASE_PROJECT_ID !== 'demo-gamefinder-local' ||
    process.env.DATABASE_MODE !== 'local-test' || process.env.DATABASE_DISPOSABLE_TEST !== 'true' ||
    process.env.DATABASE_LOCAL_TEST !== 'true' || process.env.DATABASE_HOST !== '127.0.0.1' ||
    process.env.DATABASE_PORT !== '3308' || process.env.DATABASE_NAME !== 'cortex_disposable' ||
    process.env.DATABASE_USER !== 'cortex_disposable' || process.env.DATABASE_SSL !== 'false' ||
    process.env.FIREBASE_PRIVATE_KEY || process.env.FIREBASE_CLIENT_EMAIL || process.env.GOOGLE_APPLICATION_CREDENTIALS)) {
    throw new Error('Unsafe local Firebase configuration.');
}
if (!emulator && process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Firebase emulator requires explicit local opt-in.');
const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = emulator ? undefined : process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = emulator ? undefined : process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
if (!projectId || (!emulator && (!clientEmail || !privateKey))) throw new Error('Missing Firebase Admin environment variables.');
if (emulator && getApps().length) throw new Error('Local Firebase must initialize a fresh app.');
const firebaseApp = getApps().length === 0
    ? initializeApp(emulator ? { projectId } : { credential: cert({ projectId, clientEmail: clientEmail!, privateKey: privateKey! }) })
    : getApps()[0];
export const auth = getAuth(firebaseApp);
