'use client';

import { useEffect } from 'react';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { useToast } from '@/hooks/use-toast';
import { getAuth } from 'firebase/auth';

/**
 * Centrally listens for Firestore permission errors and logs detailed diagnostic information.
 * Monitors institutional security and surfaces actionable recovery feedback.
 */
export function FirebaseErrorListener() {
  const { toast } = useToast();

  useEffect(() => {
    const handlePermissionError = (error: FirestorePermissionError) => {
      const auth = typeof window !== 'undefined' ? getAuth() : null;
      const currentUser = auth?.currentUser;
      const uid = currentUser?.uid || 'UNAUTHENTICATED';
      
      // Detailed logging for production monitoring
      console.warn(`🛡️ INSTITUTIONAL_SECURITY_FAILURE: [${error.context.operation}] at [${error.context.path}] for Identity [${uid}]`);

      toast({
        variant: 'destructive',
        title: 'Access Restricted',
        description: `Your identity lacks clearance for ${error.context.operation} at ${error.context.path}. Contact primary admin.`,
      });
    };

    errorEmitter.on('permission-error', handlePermissionError);
    return () => {
      errorEmitter.off('permission-error', handlePermissionError);
    };
  }, [toast]);

  return null;
}