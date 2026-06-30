'use client';

import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getFirestore, Firestore, initializeFirestore } from 'firebase/firestore';
import { getAuth, Auth, setPersistence, browserLocalPersistence } from 'firebase/auth';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import { getMessaging, Messaging } from 'firebase/messaging';
import { firebaseConfig } from './config';

/**
 * Initializes Firebase with production services and explicit validation.
 * Optimized for hot-reloading stability and absolute session persistence.
 * Uses an idempotent singleton pattern to prevent "Unexpected state" assertion errors.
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
    const apps = getApps();
    const firebaseApp = apps.length === 0 
      ? initializeApp(firebaseConfig) 
      : apps[0];
      
    // Idempotent Firestore retrieval to prevent assertion collisions in Firebase 11.x
    let firestore: Firestore;
    try {
      // We first try to get the existing instance to avoid re-initialization errors
      firestore = getFirestore(firebaseApp);
    } catch (e) {
      // If getFirestore fails, we initialize it once with our required connectivity settings
      firestore = initializeFirestore(firebaseApp, {
        experimentalForceLongPolling: true,
      });
    }

    const auth = getAuth(firebaseApp);
    // Explicitly enforce local persistence for institutional session stability
    setPersistence(auth, browserLocalPersistence).catch(err => {
      console.warn('🛡️ PERSISTENCE_SYNC_FAILURE:', err.message);
    });

    const storage = getStorage(firebaseApp);
    
    let messaging: Messaging | null = null;
    try {
      if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
        messaging = getMessaging(firebaseApp);
      }
    } catch (e) {
      // Optional service skipped
    }

    return { firebaseApp, firestore, auth, storage, messaging };
  } catch (error) {
    console.error("🛡️ CRITICAL_FIREBASE_HANDSHAKE_FAILURE:", error);
    return { firebaseApp: null, firestore: null, auth: null, storage: null, messaging: null };
  }
}
