
'use client';

import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getFirestore, Firestore, initializeFirestore } from 'firebase/firestore';
import { getAuth, Auth } from 'firebase/auth';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import { firebaseConfig } from './config';

/**
 * Initializes Firebase with production services and explicit validation.
 * Optimized for hot-reloading stability and idempotent behavior.
 */
export function initializeFirebase(): { 
  firebaseApp: FirebaseApp | null; 
  firestore: Firestore | null; 
  auth: Auth | null;
  storage: FirebaseStorage | null;
} {
  // SSR Guard: Ensure Firebase client services only initialize in the browser.
  if (typeof window === 'undefined') {
    return { firebaseApp: null, firestore: null, auth: null, storage: null };
  }

  const isConfigValid = !!(firebaseConfig.apiKey && firebaseConfig.projectId);

  if (!isConfigValid) {
    console.error("Firebase Configuration is missing mandatory environment variables.");
    return { firebaseApp: null, firestore: null, auth: null, storage: null };
  }

  try {
    const apps = getApps();
    const firebaseApp = apps.length === 0 
      ? initializeApp(firebaseConfig) 
      : apps[0];
      
    let firestore: Firestore;
    try {
      // Use existing instance if already initialized to prevent double-initialization errors
      firestore = getFirestore(firebaseApp);
    } catch (e) {
      // If not yet initialized, use settings for optimized browser connectivity
      firestore = initializeFirestore(firebaseApp, {
        experimentalForceLongPolling: true,
      });
    }

    const auth = getAuth(firebaseApp);
    const storage = getStorage(firebaseApp);

    return { firebaseApp, firestore, auth, storage };
  } catch (error) {
    console.error("Critical Firebase Initialization Failure:", error);
    return { firebaseApp: null, firestore: null, auth: null, storage: null };
  }
}
