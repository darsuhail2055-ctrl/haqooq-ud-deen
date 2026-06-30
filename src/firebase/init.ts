'use client';

import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getFirestore, Firestore, initializeFirestore } from 'firebase/firestore';
import { getAuth, Auth, setPersistence, browserLocalPersistence } from 'firebase/auth';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import { getMessaging, Messaging, isSupported } from 'firebase/messaging';
import { firebaseConfig } from './config';

/**
 * Initializes Firebase with production services and explicit validation.
 * Optimized for hot-reloading stability and absolute session persistence.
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
    console.error("Firebase Configuration is missing mandatory environment variables.");
    return { firebaseApp: null, firestore: null, auth: null, storage: null, messaging: null };
  }

  try {
    const apps = getApps();
    const firebaseApp = apps.length === 0 
      ? initializeApp(firebaseConfig) 
      : apps[0];
      
    let firestore: Firestore;
    try {
      // Force long-polling to ensure connectivity in restricted/proxied environments
      firestore = initializeFirestore(firebaseApp, {
        experimentalForceLongPolling: true,
      });
    } catch (e) {
      firestore = getFirestore(firebaseApp);
    }

    const auth = getAuth(firebaseApp);
    // Explicitly enforce local persistence for session stability
    setPersistence(auth, browserLocalPersistence).catch(console.error);

    const storage = getStorage(firebaseApp);
    
    let messaging: Messaging | null = null;
    try {
      if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
        messaging = getMessaging(firebaseApp);
      }
    } catch (e) {
      console.warn("Firebase Messaging initialization skipped or unsupported.");
    }

    return { firebaseApp, firestore, auth, storage, messaging };
  } catch (error) {
    console.error("Critical Firebase Initialization Failure:", error);
    return { firebaseApp: null, firestore: null, auth: null, storage: null, messaging: null };
  }
}