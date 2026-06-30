'use client';

import { useEffect, useState } from 'react';
import { useMessaging, useFirestore, useUser } from '@/firebase';
import { getToken, onMessage, isSupported } from 'firebase/messaging';
import { doc, updateDoc } from 'firebase/firestore';
import { useToast } from './use-toast';

/**
 * Hook to manage Firebase Cloud Messaging (FCM) registration and notifications.
 * Includes graceful handling for environments without service worker support.
 */
export function useFCM() {
  const messaging = useMessaging();
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const [fcmToken, setFcmToken] = useState<string | null>(null);

  useEffect(() => {
    // Messaging is only supported on the client side in specific browsers
    if (typeof window === 'undefined' || !messaging || !db || !user) return;

    const requestPermission = async () => {
      try {
        const supported = await isSupported();
        if (!supported) {
          if (process.env.NODE_ENV === 'development') {
            console.warn('🛡️ FCM: Push notifications are not supported in this browser environment.');
          }
          return;
        }

        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
          try {
            /**
             * VAPID Key Handshake Logic
             * 
             * We retrieve the key from NEXT_PUBLIC_FIREBASE_VAPID_KEY.
             * If the key is missing or remains a dummy placeholder, we abort the getToken call
             * to prevent the "Invalid applicationServerKey" browser exception.
             */
            const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
            
            const isPlaceholder = !vapidKey || 
                                 vapidKey === '' || 
                                 vapidKey.startsWith('placeholder') || 
                                 vapidKey.includes('-9-9-9');

            if (isPlaceholder) {
              if (process.env.NODE_ENV === 'development') {
                console.info('🛡️ FCM: Valid VAPID key not detected. Set NEXT_PUBLIC_FIREBASE_VAPID_KEY in your console to enable real-time device alerts.');
              }
              return;
            }

            const token = await getToken(messaging, {
              vapidKey: vapidKey 
            });
            
            if (token) {
              setFcmToken(token);
              const userRef = doc(db, 'users', user.uid);
              // Synchronize the device token with the institutional registry
              updateDoc(userRef, { fcmToken: token }).catch(err => {
                console.error('🛡️ FCM: Registry synchronization failure:', err);
              });
            }
          } catch (tokenErr: any) {
            // Specifically intercept InvalidAccessError for the VAPID key
            if (tokenErr.name === 'InvalidAccessError') {
              console.error('🛡️ FCM: Handshake failed due to an invalid VAPID key format.');
            } else if (tokenErr.code === 'messaging/failed-service-worker-registration') {
              console.error('🛡️ FCM: Service Worker handshake failed. Verify public/firebase-messaging-sw.js deployment.');
            } else {
              console.error('🛡️ FCM: Token retrieval error:', tokenErr);
            }
          }
        }
      } catch (error) {
        console.error('🛡️ FCM: Institutional permission handshake error:', error);
      }
    };

    requestPermission();

    // Foreground message listener
    const unsubscribe = onMessage(messaging, (payload) => {
      toast({
        title: payload.notification?.title || 'Institutional Alert',
        description: payload.notification?.body || 'New registry event detected.',
      });
    });

    return () => unsubscribe();
  }, [messaging, db, user, toast]);

  return { fcmToken };
}
