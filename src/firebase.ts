import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getFirestore,
  getDocsFromServer,
  collection,
  query,
  limit,
  Firestore,
  setLogLevel,
} from 'firebase/firestore';
import { getAuth, Auth } from 'firebase/auth';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import rawFirebaseConfig from '../firebase-applet-config.json';

const env = (import.meta as any).env || {};

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || rawFirebaseConfig.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || rawFirebaseConfig.authDomain,
  projectId: env.VITE_FIREBASE_PROJECT_ID || rawFirebaseConfig.projectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || rawFirebaseConfig.storageBucket,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || rawFirebaseConfig.messagingSenderId,
  appId: env.VITE_FIREBASE_APP_ID || rawFirebaseConfig.appId,
  measurementId: rawFirebaseConfig.measurementId || '',
  oAuthClientId: rawFirebaseConfig.oAuthClientId || '',
  recaptchaSiteKey: rawFirebaseConfig.recaptchaSiteKey || '',
};

export const firebaseConfigObj = firebaseConfig;
export const FIRESTORE_DATABASE_ID = env.VITE_FIREBASE_DATABASE_ID || '(default)';

console.log('Firebase Project:', firebaseConfig.projectId, 'Database:', FIRESTORE_DATABASE_ID);

// Canonical singleton Firebase App
export const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db: Firestore = env.VITE_FIREBASE_DATABASE_ID
  ? getFirestore(app, env.VITE_FIREBASE_DATABASE_ID)
  : getFirestore(app);
export const auth: Auth = getAuth(app);
export const storage: FirebaseStorage = getStorage(app);

// Only log real Firestore errors (never swallow permission/write errors silently)
try {
  setLogLevel('error');
} catch {
  // Ignore if unsupported in current environment
}

export async function testConnection(): Promise<{ ok: boolean; error?: string }> {
  try {
    await getDocsFromServer(query(collection(db, 'students'), limit(1)));
    return { ok: true };
  } catch (error: any) {
    const code = error?.code ? String(error.code) : '';
    const msg = error?.message || String(error);
    return {
      ok: false,
      error: code && !msg.includes(code) ? `${code}: ${msg}` : msg,
    };
  }
}
