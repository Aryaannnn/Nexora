import type { DueReminder } from '@assistant/contracts';
import { ICON_URL } from '../../components/icon-url';

/**
 * Notifications of this browser, made by this page itself. There is no push service, so
 * nothing about a reminder leaves this computer, and nothing comes when Nexora is closed.
 */

const CHOICE = 'nexora-notifications';
const SHOWN = 'nexora-notified'; // Only IDs, never the titles.
const KEEP = 50;
const OLD_MS = 5 * 60 * 1000;

export type NotificationState = 'impossible' | 'blocked' | 'off' | 'on';

export function notificationState(): NotificationState {
  // Chrome on Android knows the word, but a page cannot show one there.
  if (!('Notification' in window) || /Android/.test(navigator.userAgent)) {
    return 'impossible';
  }
  if (Notification.permission === 'denied') return 'blocked';
  const isOn = Notification.permission === 'granted' && read(CHOICE) === 'on';
  return isOn ? 'on' : 'off';
}

/** Asks the browser, which asks the person. */
export async function turnOn(): Promise<NotificationState> {
  const permission = await Notification.requestPermission();
  if (permission === 'granted') write(CHOICE, 'on');
  return notificationState();
}

export function turnOff(): NotificationState {
  write(CHOICE, 'off');
  return notificationState();
}

/** Shows each reminder once, also if Nexora is open in several tabs. */
export async function notify(due: DueReminder[]): Promise<void> {
  if (notificationState() !== 'on') return;
  await oneTabAtATime(() => {
    const shown = new Set((read(SHOWN) ?? '').split(' '));
    for (const { id, title, at } of due) {
      if (shown.has(id)) continue;
      shown.add(id);
      // Someone who has just opened Nexora sees the old ones on the page.
      if (Date.now() - Date.parse(at) > OLD_MS) continue;
      const options = { body: 'Reminder from Nexora', tag: id, icon: ICON_URL };
      const notification = new Notification(title, options);
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
    }
    write(SHOWN, [...shown].slice(-KEEP).join(' '));
  });
}

async function oneTabAtATime(work: () => void): Promise<void> {
  if (!('locks' in navigator)) return work(); // Only without HTTPS or localhost.
  await navigator.locks.request('nexora-notifications', work);
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Storage may be switched off. Then there are no notifications.
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // See above.
  }
}
