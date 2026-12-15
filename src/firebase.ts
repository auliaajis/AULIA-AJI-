import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  enableNetwork,
  getDocsFromServer,
  collection,
  query,
  limit,
  Firestore,
  setLogLevel,
} from 'firebase/firestore';
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  Auth,
  User,
} from 'firebase/auth';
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

let firestoreDb: Firestore;
try {
  firestoreDb = env.VITE_FIREBASE_DATABASE_ID
    ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, env.VITE_FIREBASE_DATABASE_ID)
    : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
} catch {
  firestoreDb = env.VITE_FIREBASE_DATABASE_ID
    ? getFirestore(app, env.VITE_FIREBASE_DATABASE_ID)
    : getFirestore(app);
}
export const db: Firestore = firestoreDb;
export const auth: Auth = getAuth(app);
export const storage: FirebaseStorage = getStorage(app);

// Jalankan Anonymous Auth otomatis saat aplikasi dibuka (tanpa mengganggu login BK lokal)
if (typeof window !== 'undefined') {
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      signInAnonymously(auth).catch(() => {});
    }
  });
}

let pendingAnonymousSignIn: Promise<{ user: User | null; errorCode?: string; errorMessage?: string }> | null = null;

/**
 * Menunggu Anonymous Auth selesai / siap (hingga timeoutMs ms) sebelum operasi Firestore.
 */
export async function waitForAnonymousAuth(
  timeoutMs = 2000
): Promise<{ user: User | null; errorCode?: string; errorMessage?: string }> {
  if (auth.currentUser) {
    return { user: auth.currentUser };
  }

  if (!pendingAnonymousSignIn) {
    pendingAnonymousSignIn = (async () => {
      let lastErrCode: string | undefined;
      let lastErrMsg: string | undefined;

      try {
        const cred = await signInAnonymously(auth);
        if (cred?.user) {
          return { user: cred.user };
        }
      } catch (err: any) {
        lastErrCode = err?.code ? String(err.code) : undefined;
        lastErrMsg = err?.message ? String(err.message) : String(err);
      }

      if (auth.currentUser) {
        return { user: auth.currentUser };
      }

      // Jika signInAnonymously sedang diproses di listener lain, tunggu onAuthStateChanged hingga timeoutMs
      const resolvedUser = await new Promise<User | null>((resolve) => {
        let settled = false;
        let timerId: ReturnType<typeof setTimeout> | null = null;
        const unsubscribe = onAuthStateChanged(auth, (u) => {
          if (u && !settled) {
            settled = true;
            if (timerId) clearTimeout(timerId);
            unsubscribe();
            resolve(u);
          }
        });
        timerId = setTimeout(() => {
          if (!settled) {
            settled = true;
            unsubscribe();
            resolve(auth.currentUser || null);
          }
        }, Math.max(500, timeoutMs));
      });

      return {
        user: resolvedUser,
        errorCode: lastErrCode,
        errorMessage: lastErrMsg,
      };
    })().finally(() => {
      pendingAnonymousSignIn = null;
    });
  }

  return pendingAnonymousSignIn;
}

// Only log real Firestore errors (never swallow permission/write errors silently)
try {
  setLogLevel('error');
} catch {
  // Ignore if unsupported in current environment
}

export async function testConnection(): Promise<{ ok: boolean; error?: string }> {
  try {
    await waitForAnonymousAuth(2000);
    await enableNetwork(db).catch(() => {});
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
