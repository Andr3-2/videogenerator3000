"use client";

// Desktop notifications (the system's own pop-ups), for when the app's tab isn't the one you're looking at.
// Turned on in Settings or the setup wizard; the browser asks once for permission. localhost counts as secure.

const KEY = "vg-notify";
const EVENT = "vg-notify-change";

export const notificationsSupported = () => typeof window !== "undefined" && "Notification" in window;

/** "on": allowed and wanted; "off": not wanted; "blocked": the browser refused; "unsupported". */
export function notificationState(): "on" | "off" | "blocked" | "unsupported" {
  if (!notificationsSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  let wanted = false;
  try {
    wanted = localStorage.getItem(KEY) === "1";
  } catch {
    // ignore
  }
  return wanted && Notification.permission === "granted" ? "on" : "off";
}

export async function setNotifications(on: boolean) {
  if (!notificationsSupported()) return notificationState();
  if (on && Notification.permission !== "granted") await Notification.requestPermission();
  try {
    localStorage.setItem(KEY, on && Notification.permission === "granted" ? "1" : "0");
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(EVENT));
  return notificationState();
}

export function subscribeNotifications(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/** Show a desktop notification when they're on and the tab isn't in front. Clicking it brings the tab back and opens `onOpen`. */
export function desktopNotify(title: string, body: string, tag: string, onOpen?: () => void) {
  if (notificationState() !== "on" || !document.hidden) return;
  const n = new Notification(title, { body, tag, icon: "/favicon.ico" });
  n.onclick = () => {
    window.focus();
    onOpen?.();
    n.close();
  };
}
