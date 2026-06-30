
'use client';

import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getFirestore, Firestore, initializeFirestore } from 'firebase/firestore';
import { getAuth, Auth } from 'firebase/auth';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import { getMessaging, Messaging, isSupported } from 'firebase/messaging';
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
      firestore = initializeFirestore(firebaseApp, {
        experimentalForceLongPolling: true,
      });
    } catch (e) {
      firestore = getFirestore(firebaseApp);
    }

    const auth = getAuth(firebaseApp);
    const storage = getStorage(firebaseApp);
    
    let messaging: Messaging | null = null;
    // Messaging is only supported in certain browser environments
    isSupported().then(supported => {
      if (supported) {
        messaging = getMessaging(firebaseApp);
      }
    }).catch(() => {});

    return { firebaseApp, firestore, auth, storage, messaging };
  } catch (error) {
    console.error("Critical Firebase Initialization Failure:", error);
    return { firebaseApp: null, firestore: null, auth: null, storage: null, messaging: null };
  }
}
