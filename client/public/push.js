// The part of the service worker that receives notifications. Loaded by sw.js, see
// vite.config.ts. Runs as it is, without a build.

self.addEventListener('push', (event) => {
  let message;
  try {
    message = event.data.json();
  } catch {
    // Something has to be shown all the same: Safari takes the permission away from whoever
    // receives a message and shows nothing.
    // https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
  }
  const { title = 'Mundwerk', body = 'Öffne Mundwerk, es gibt etwas Neues.', path = '/', tag = '' } = message ?? {};
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      // The same timer once more makes a sound again.
      renotify: tag !== '',
      icon: '/icon-192.png',
      lang: 'de',
      data: { path },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { path } = event.notification.data;
  event.waitUntil(open(path));
});

async function open(path) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const window = windows.find(({ focused }) => focused) ?? windows[0];
  try {
    if (window) {
      // An open app goes there on its own. Loading it anew could cost what somebody is typing.
      const front = await window.focus();
      front.postMessage({ type: 'open', path });
      return;
    }
  } catch {
    // Some browsers do not let it come to the front.
  }
  await self.clients.openWindow(path);
}
