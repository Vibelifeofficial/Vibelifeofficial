import { getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import appletFirebaseConfig from '../../firebase-applet-config.json';

interface ResolvedFirebaseSettings {
  options: FirebaseOptions;
  projectId: string;
  authDomain: string;
  firestoreDatabaseId: string;
  source: 'env' | 'applet-config';
}

export function resolveFirebaseSettings(
  envOverride?: Record<string, string | undefined>
): ResolvedFirebaseSettings {
  const nodeEnv =
    typeof process !== 'undefined' && process.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  const metaEnv =
    envOverride ??
    (import.meta as { env?: Record<string, string | undefined> }).env ??
    nodeEnv;
  const envApiKey = (metaEnv.VITE_FIREBASE_API_KEY || '').trim();
  const envProjectRaw = (metaEnv.VITE_FIREBASE_PROJECT_ID || '').trim();
  const envProjectId = envProjectRaw.toLowerCase();

  if (envApiKey && envProjectId && envProjectId !== 'remixed-project-id') {
    const authDomain =
      (metaEnv.VITE_FIREBASE_AUTH_DOMAIN || '').trim() ||
      `${envProjectId}.firebaseapp.com`;
    const storageBucket =
      (metaEnv.VITE_FIREBASE_STORAGE_BUCKET || '').trim() ||
      `${envProjectId}.firebasestorage.app`;
    const firestoreDatabaseId =
      (metaEnv.VITE_FIREBASE_DATABASE_ID || '').trim() || '(default)';
    const options: FirebaseOptions = {
      apiKey: envApiKey,
      authDomain,
      projectId: envProjectId,
      storageBucket,
      ...(metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID
        ? { messagingSenderId: metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID.trim() }
        : {}),
      ...(metaEnv.VITE_FIREBASE_APP_ID
        ? { appId: metaEnv.VITE_FIREBASE_APP_ID.trim() }
        : {}),
    };
    return {
      options,
      projectId: envProjectId,
      authDomain,
      firestoreDatabaseId,
      source: 'env',
    };
  }

  const hasAnyEnvOverride = Boolean(
    envApiKey ||
      envProjectRaw ||
      (metaEnv.VITE_FIREBASE_AUTH_DOMAIN || '').trim() ||
      (metaEnv.VITE_FIREBASE_STORAGE_BUCKET || '').trim() ||
      (metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim() ||
      (metaEnv.VITE_FIREBASE_APP_ID || '').trim()
  );
  if (hasAnyEnvOverride) {
    console.warn(
      'Partial VITE_FIREBASE_* environment configuration detected; falling back to bundled firebase-applet-config.json.'
    );
  }

  const projectId = String(appletFirebaseConfig?.projectId || '').trim();
  const authDomain = String(appletFirebaseConfig?.authDomain || '').trim();
  const firestoreDatabaseId =
    String(appletFirebaseConfig?.firestoreDatabaseId || '').trim() || '(default)';

  return {
    options: appletFirebaseConfig,
    projectId,
    authDomain,
    firestoreDatabaseId,
    source: 'applet-config',
  };
}

const resolvedFirebase = resolveFirebaseSettings();

export const firebaseProjectId = resolvedFirebase.projectId;
export const firebaseAuthDomain = resolvedFirebase.authDomain;
export const firebaseDatabaseId = resolvedFirebase.firestoreDatabaseId;
export const firebaseConfigSource = resolvedFirebase.source;

export const hasValidFirebaseConfig = Boolean(
  resolvedFirebase.options?.projectId &&
    resolvedFirebase.options?.apiKey &&
    resolvedFirebase.options.projectId !== 'remixed-project-id'
);

// Reuse the existing default app during hot reloads.
export const app = getApps().length
  ? getApp()
  : initializeApp(resolvedFirebase.options);

function createFirestoreClient(): Firestore {
  const isBrowser = typeof window !== 'undefined';
  const transportSettings = isBrowser
    ? {
        experimentalAutoDetectLongPolling: true,
      }
    : {};
  const useNamedDatabase =
    Boolean(firebaseDatabaseId) && firebaseDatabaseId !== '(default)';

  try {
    const settings = {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
      ...transportSettings,
    };
    return useNamedDatabase
      ? initializeFirestore(app, settings, firebaseDatabaseId)
      : initializeFirestore(app, settings);
  } catch (persistentCacheError) {
    console.warn(
      'Firebase persistent cache unavailable. Using memory cache.',
      persistentCacheError
    );
    try {
      const settings = {
        localCache: memoryLocalCache(),
        ...transportSettings,
      };
      return useNamedDatabase
        ? initializeFirestore(app, settings, firebaseDatabaseId)
        : initializeFirestore(app, settings);
    } catch (memoryCacheError) {
      console.warn('Firestore cache initialization fallback.', memoryCacheError);
      return useNamedDatabase
        ? getFirestore(app, firebaseDatabaseId)
        : getFirestore(app);
    }
  }
}

export const db = createFirestoreClient();
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Application-level identifier only; enforce admin privileges through
// Firebase Custom Claims and Firestore/Storage Security Rules.
export const ADMIN_EMAIL = 'sibusisozungou@gmail.com';

export function isVerifiedFirebaseUser(user: User | null | undefined): user is User {
  return Boolean(user && user.emailVerified);
}

export async function registerWithEmailPassword(
  email: string,
  password: string,
  displayName?: string
): Promise<User> {
  const normalizedEmail = email.trim().toLowerCase();
  const credential = await createUserWithEmailAndPassword(
    auth,
    normalizedEmail,
    password
  );
  const cleanName = (displayName || '').trim().slice(0, 60);
  if (cleanName) {
    try {
      await updateProfile(credential.user, { displayName: cleanName });
    } catch (error) {
      console.warn('User created, but display name could not be updated.', error);
    }
  }
  try {
    await sendEmailVerification(credential.user);
  } catch (error) {
    console.error('Account created, but verification email could not be sent.', error);
    const verificationError = new Error(
      'Your account was created, but the verification email could not be sent. Please sign in and request another verification email.'
    ) as Error & { code?: string };
    verificationError.code = 'auth/verification-email-failed';
    throw verificationError;
  }
  return credential.user;
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<User> {
  const normalizedEmail = email.trim().toLowerCase();
  const credential = await signInWithEmailAndPassword(
    auth,
    normalizedEmail,
    password
  );
  return credential.user;
}

export async function resetPasswordWithEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

export async function resendVerificationEmail(targetUser?: User | null): Promise<boolean> {
  const current = targetUser ?? auth.currentUser;
  if (!current) return false;
  await sendEmailVerification(current);
  return true;
}

export async function refreshCurrentUser(): Promise<User | null> {
  const current = auth.currentUser;
  if (!current) return null;
  await current.reload();
  await current.getIdToken(true);
  return auth.currentUser;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    enableNetwork(db).catch((error) => {
      console.warn('Firestore network recovery failed.', error);
    });
  });
}

export function isFirestoreOfflineOrUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    const str = String(error || '').toLowerCase();
    return (
      str.includes('client is offline') ||
      str.includes('unavailable') ||
      str.includes('could not reach cloud firestore backend')
    );
  }
  const code = 'code' in error ? String((error as { code?: unknown }).code || '').toLowerCase() : '';
  const msg = 'message' in error ? String((error as { message?: unknown }).message || '').toLowerCase() : '';
  return (
    code === 'unavailable' ||
    code.endsWith('/unavailable') ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes("backend didn't respond") ||
    msg.includes('network-request-failed')
  );
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    authenticated: boolean;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    providerIds: string[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      authenticated: Boolean(auth.currentUser),
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      providerIds:
        auth.currentUser?.providerData?.map((provider) => provider.providerId) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
let connectionTestPromise: Promise<void> | null = null;
export async function testConnection(): Promise<void> {
  if (connectionTested) return;
  if (!hasValidFirebaseConfig) {
    console.error('Please check your Firebase configuration.');
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  if (connectionTestPromise) {
    return connectionTestPromise;
  }
  connectionTestPromise = (async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      connectionTested = true;
    } catch (error) {
      if (isFirestoreOfflineOrUnavailableError(error)) {
        connectionTested = false;
        enableNetwork(db).catch(() => {});
        console.warn('Firestore is offline or unavailable. Connection can be retried.');
      } else {
        // Reaching a permission-denied response still confirms backend connectivity.
        connectionTested = true;
        const code =
          error && typeof error === 'object' && 'code' in error
            ? String((error as { code?: unknown }).code || '').toLowerCase()
            : '';
        if (
          error instanceof Error &&
          (error.message.includes('invalid-api-key') ||
            error.message.includes('project-not-found'))
        ) {
          console.error('Please check your Firebase configuration.');
        } else if (code !== 'permission-denied') {
          console.warn(
            'Firestore responded, but the connection test was not fully successful.',
            error
          );
        }
      }
    } finally {
      connectionTestPromise = null;
    }
  })();
  return connectionTestPromise;
}

const isDevRuntime = Boolean(
  (import.meta as { env?: { DEV?: boolean } }).env?.DEV
);

if (typeof window !== 'undefined' && isDevRuntime) {
  window.setTimeout(() => {
    void testConnection();
  }, 800);
}
