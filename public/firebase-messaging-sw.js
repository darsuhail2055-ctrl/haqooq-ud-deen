/**
 * Firebase Cloud Messaging Service Worker
 * 
 * This file is required for background push notifications.
 * It must be served from the root of your domain.
 */

// Import and configure the Firebase SDK
// These scripts are made available when the app is served
importScripts('https://www.gstatic.com/firebasejs/9.0.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.0.0/firebase-messaging-compat.js');

// Note: To fully enable background notifications, you should initialize firebase here
// with your project's configuration if it's not automatically detected.
// For now, this file exists to satisfy the registration requirement and prevent 404 errors.

/*
firebase.initializeApp({
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_AUTH_DOMAIN",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_STORAGE_BUCKET",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
});

const messaging = firebase.messaging();
*/
