'use client';

import { useState, useEffect, useRef } from 'react';
import {
  DocumentReference,
  onSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { errorEmitter } from '../error-emitter';
import { FirestorePermissionError } from '../errors';

/**
 * Hardened hook to subscribe to a single Firestore document.
 * Prevents "Unexpected state (ca9)" by strictly guarding listener lifecycle.
 */
export function useDoc<T = DocumentData>(docRef: DocumentReference<T> | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;

    if (!docRef) {
      setLoading(false);
      setData(null);
      return;
    }

    if (process.env.NODE_ENV === 'development') {
      console.debug(`🛡️ [useDoc] Syncing identity profile: ${docRef.path}`);
    }

    setLoading(true);
    
    const unsubscribe = onSnapshot(
      docRef,
      (snapshot) => {
        if (!isMounted.current) return;
        setData(snapshot.exists() ? ({ ...snapshot.data(), id: snapshot.id } as T) : null);
        setLoading(false);
        setError(null);
      },
      async (err: any) => {
        if (!isMounted.current) return;

        if (err.code === 'permission-denied') {
          errorEmitter.emit('permission-error', new FirestorePermissionError({
            path: docRef.path,
            operation: 'get',
          }));
        }

        console.error(`🛡️ [useDoc] Identity Sync Error at ${docRef.path}:`, err);
        setError(err);
        setLoading(false);
      }
    );

    return () => {
      isMounted.current = false;
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [docRef]);

  return { data, loading, error };
}
