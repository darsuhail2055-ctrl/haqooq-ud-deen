'use client';

/**
 * Centralized Firebase Exports
 * 
 * Provides a unified entry point for all Firebase services and custom hooks.
 * All exports are explicitly marked for client-side use to ensure Turbopack
 * properly tree-shakes and optimizes the bundle.
 */

export { initializeFirebase } from './init';
export { 
  FirebaseProvider, 
  useFirebase, 
  useFirebaseApp, 
  useFirestore, 
  useAuth,
  useStorage,
  useMessaging
} from './provider';
export { FirebaseClientProvider } from './client-provider';
export { useCollection } from './firestore/use-collection';
export { useDoc } from './firestore/use-doc';
export { useUser } from './auth/use-user';
export { useMemoFirebase } from './use-memo-firebase';
