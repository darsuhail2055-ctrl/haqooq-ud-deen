
'use client';

import { useEffect, useState } from 'react';
import { useMessaging, useFirestore, useUser } from '@/firebase';
import { getToken, onMessage } from 'firebase/messaging';
import { doc, updateDoc } from 'firebase/firestore';
import { useToast } from './use-toast';

export function useFCM() {
  const messaging = useMessaging();
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const [fcmToken, setFcmToken] = useState<string | null>(null);

  useEffect(() => {
    if (!messaging || !db || !user) return;

    const requestPermission = async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
          // Use a public VAPID key placeholder - user should replace with their own from Firebase Console
          const token = await getToken(messaging, {
            vapidKey: 'BIsH5u7NlO8PZf-9-9-9-9-9-9-9-9-9-9-9-9-9-9-9-9-9-9-9-9-9' 
          });
          
          if (token) {
            setFcmToken(token);
            const userRef = doc(db, 'users', user.uid);
            await updateDoc(userRef, { fcmToken: token });
          }
        }
      } catch (error) {
        console.error('FCM Registration Error:', error);
      }
    };

    requestPermission();

    const unsubscribe = onMessage(messaging, (payload) => {
      toast({
        title: payload.notification?.title || 'Notification',
        description: payload.notification?.body || '',
      });
    });

    return () => unsubscribe();
  }, [messaging, db, user, toast]);

  return { fcmToken };
}
