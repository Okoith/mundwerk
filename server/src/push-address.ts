import { HttpError } from './errors.ts';

/*
 * The address for sending comes from the phone. Without this list an account could make the
 * server call whatever it likes, also inside of its own network.
 *
 * Apple: "allow access for https://*.push.apple.com"
 *   https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
 * Google: https://developer.chrome.com/blog/web-push-interop-wins
 * Mozilla: https://mozilla-services.github.io/autopush-rs/
 * Microsoft: the domain has to be notify.windows.com, its subdomain may change
 *   https://learn.microsoft.com/windows/apps/develop/notifications/push-notifications/wns-overview
 */
const HOSTS = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com']);
const DOMAINS = ['.push.apple.com', '.notify.windows.com'];
const MAX_LENGTH = 2000;

/** Checked when a phone registers, and again right before every request. */
export function readPushAddress(value: unknown): URL | undefined {
  if (typeof value !== 'string' || value.length > MAX_LENGTH || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  // The parser has brought the name into its one form: lower case, without tricks in the spelling.
  const isKnown = HOSTS.has(url.hostname) || DOMAINS.some((domain) => url.hostname.endsWith(domain));
  // An empty port is the usual one for https.
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && isKnown ? url : undefined;
}

export function requirePushAddress(value: unknown): string {
  const url = readPushAddress(value);
  if (!url) throw new HttpError(400, 'Mitteilungen gehen mit diesem Browser leider nicht. Nimm Safari, Chrome, Firefox oder Edge.');
  return url.href;
}
