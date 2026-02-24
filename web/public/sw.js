// Minimal Service Worker to prevent 404 errors
// This file exists only to stop the browser from requesting a missing service worker

self.addEventListener('install', () => {
  // Skip waiting and activate immediately
  self.skipWaiting();
});

self.addEventListener('activate', () => {
  // Take control of all pages immediately
  self.clients.claim();
});

// No-op fetch handler (no caching or special behavior)
self.addEventListener('fetch', () => {
  // Do nothing - let all requests pass through normally
});