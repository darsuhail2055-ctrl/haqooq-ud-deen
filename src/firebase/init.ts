
'use client';

import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getFirestore, Firestore, initializeFirestore } from 'firebase/firestore';
import { getAuth, Auth } from 'firebase/auth';
import { firebaseConfig } from './config';

/**
 * Initializes Firebase with production services and explicit validation.
 * Optimized to prevent initialization during Server-Side Rendering (SSR).
 * 
 * In Next.js 15, client-side hooks like useMemo still run on the server during SSR.
 * Initializing complex Firestore connections on the server can lead to request
 * timeouts or dev server hangs. This guard ensures services only start in the browser.
 */
export function initializeFirebase(): { 
  firebaseApp: FirebaseApp | null; 
  firestore: Firestore | null; 
  auth: Auth | null 
} {
  // SSR Guard: Prevent Firebase client initialization on the Node.js server.
  if (typeof window === 'undefined') {
    return { firebaseApp: null, firestore: null, auth: null };
  }

  const isConfigValid = !!(firebaseConfig.apiKey && firebaseConfig.projectId);

  if (!isConfigValid) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('Firebase Configuration Invalid: Check .env variables.');
    }
    return { firebaseApp: null, firestore: null, auth: null };
  }

  try {
    const firebaseApp = getApps().length === 0 
      ? initializeApp(firebaseConfig) 
      : getApp();
      
    let firestore: Firestore;
    try {
      // Experimental: long polling helps avoid infinite hangs on restricted networks.
      // We wrap this to ensure it doesn't throw if already initialized by HMR/Turbopack.
      firestore = initializeFirestore(firebaseApp, {
        experimentalForceLongPolling: true,
      });
    } catch (e) {
      firestore = getFirestore(firebaseApp);
    }

    const auth = getAuth(firebaseApp);

    return { firebaseApp, firestore, auth };
  } catch (error) {
    if (process.env.NODE_ENV === 'development') {
      console.error('Firebase initialization error:', error);
    }
    return { firebaseApp: null, firestore: null, auth: null };
  }
}
