import dotenv from 'dotenv';
dotenv.config(); // <-- Load variables before reading process.env

import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

if (!projectId || !clientEmail || !privateKey) {
    throw new Error('Missing Firebase Admin environment variables.');
}

const firebaseApp = getApps().length === 0
    ? initializeApp({
        credential: cert({
            projectId,
            clientEmail,
            privateKey,
        }),
    })
    : getApps()[0];

export const auth = getAuth(firebaseApp);
