'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Query,
  onSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { errorEmitter } from '../error-emitter';
import { FirestorePermissionError } from '../errors';

/**
 * Hardened hook to subscribe to a Firestore collection or query.
 * Prevents "Unexpected state (ca9)" by guarding listener lifecycle and query stability.
 */
export function useCollection<T = DocumentData>(query: Query<T> | null) {
  const [data, setData] = useState<T[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    
    if (!query) {
      if (process.env.NODE_ENV === 'development') {
        console.debug('🛡️ [useCollection] Idle: No Query provided.');
      }
      setData(null);
      setLoading(false);
      return;
    }

    if (process.env.NODE_ENV === 'development') {
      console.debug('🛡️ [useCollection] Subscribing to Query snapshot.');
    }

    setLoading(true);
    
    const unsubscribe = onSnapshot(
      query,
      (snapshot) => {
        if (!isMounted.current) return;
        
        const items = snapshot.docs.map((doc) => ({
          ...doc.data(),
          id: doc.id,
        })) as T[];
        
        setData(items);
        setLoading(false);
        setError(null);
      },
      async (err: any) => {
        if (!isMounted.current) return;

        if (err.code === 'permission-denied') {
          errorEmitter.emit('permission-error', new FirestorePermissionError({
            path: 'institutional_registry_query',
            operation: 'list',
          }));
        }
        
        console.error('🛡️ [useCollection] Error:', err);
        setError(err);
        setLoading(false);
      }
    );

    return () => {
      if (process.env.NODE_ENV === 'development') {
        console.debug('🛡️ [useCollection] Cleanup: Unsubscribing from Query.');
      }
      isMounted.current = false;
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [query]);

  return { data, loading, error };
}
