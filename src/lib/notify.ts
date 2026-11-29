/** Notifikasi browser (jika diizinkan) — selalu disertai notifikasi di dalam aplikasi. */
export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

export async function showBrowserNotification(title: string, body: string, tag?: string): Promise<boolean> {
  if (!notificationsSupported() || Notification.permission !== 'granted') return false;
  // Jangan ganggu jika aplikasi sedang dilihat — cukup toast di dalam aplikasi.
  if (document.visibilityState === 'visible' && document.hasFocus()) return false;
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    const opts: NotificationOptions = { body, tag, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png' };
    if (reg) await reg.showNotification(title, opts);
    else new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}
