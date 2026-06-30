'use client';

import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getFirestore, Firestore, initializeFirestore } from 'firebase/firestore';
import { getAuth, Auth, setPersistence, browserLocalPersistence } from 'firebase/auth';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import { getMessaging, Messaging } from 'firebase/messaging';
import { firebaseConfig } from './config';

// Module-level singletons to prevent assertion failures during hot-reloads
let cachedApp: FirebaseApp | null = null;
let cachedFirestore: Firestore | null = null;
let cachedAuth: Auth | null = null;
let cachedStorage: FirebaseStorage | null = null;

/**
 * Initializes Firebase with production services using an idempotent pattern.
 * Specifically hardened against the "Unexpected state (ID: ca9)" assertion failure.
 */
export function initializeFirebase(): { 
  firebaseApp: FirebaseApp | null; 
  firestore: Firestore | null; 
  auth: Auth | null;
  storage: FirebaseStorage | null;
  messaging: Messaging | null;
} {
  if (typeof window === 'undefined') {
    return { firebaseApp: null, firestore: null, auth: null, storage: null, messaging: null };
  }

  const isConfigValid = !!(firebaseConfig.apiKey && firebaseConfig.projectId);
  if (!isConfigValid) {
    console.error("🛡️ INSTITUTIONAL_CONFIG_ERROR: Missing mandatory Firebase credentials.");
    return { firebaseApp: null, firestore: null, auth: null, storage: null, messaging: null };
  }

  try {
    if (!cachedApp) {
      const apps = getApps();
      cachedApp = apps.length === 0 ? initializeApp(firebaseConfig) : apps[0];
    }

    if (!cachedFirestore) {
      try {
        // Attempt retrieval of already initialized instance
        cachedFirestore = getFirestore(cachedApp);
      } catch (e) {
        // Forced connectivity settings for stability in restricted environments
        cachedFirestore = initializeFirestore(cachedApp, {
          experimentalForceLongPolling: true,
        });
      }
    }

    if (!cachedAuth) {
      cachedAuth = getAuth(cachedApp);
      setPersistence(cachedAuth, browserLocalPersistence).catch(err => {
        console.warn('🛡️ PERSISTENCE_SYNC_FAILURE:', err.message);
      });
    }

    if (!cachedStorage) {
      cachedStorage = getStorage(cachedApp);
    }
    
    let messaging: Messaging | null = null;
    try {
      if ('serviceWorker' in navigator) {
        messaging = getMessaging(cachedApp);
      }
    } catch (e) {}

    return { 
      firebaseApp: cachedApp, 
      firestore: cachedFirestore, 
      auth: cachedAuth, 
      storage: cachedStorage, 
      messaging 
    };
  } catch (error) {
    console.error("🛡️ CRITICAL_FIREBASE_HANDSHAKE_FAILURE:", error);
    return { firebaseApp: null, firestore: null, auth: null, storage: null, messaging: null };
  }
}
