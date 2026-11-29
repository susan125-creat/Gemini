import type { FormFactor, Platform } from './types';

export interface DeviceInfo {
  platform: Platform;
  formFactor: FormFactor;
  userAgent: string;
  label: string; // "Android", "iPhone", "Windows PC" ...
}

export function detectDevice(): DeviceInfo {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const touch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1;
  let platform: Platform = 'other';
  let formFactor: FormFactor = 'desktop';
  let label = 'Perangkat';

  if (/android/i.test(ua)) {
    platform = 'android';
    formFactor = /mobile/i.test(ua) ? 'phone' : 'tablet';
    label = formFactor === 'phone' ? 'Android' : 'Tablet Android';
  } else if (/iphone|ipod/i.test(ua)) {
    platform = 'ios';
    formFactor = 'phone';
    label = 'iPhone';
  } else if (/ipad/i.test(ua) || (/macintosh/i.test(ua) && touch)) {
    platform = 'ios';
    formFactor = 'tablet';
    label = 'iPad';
  } else if (/windows/i.test(ua)) {
    platform = 'windows';
    label = 'Windows PC';
  } else if (/macintosh|mac os x/i.test(ua)) {
    platform = 'macos';
    label = 'Mac';
  } else if (/linux|cros/i.test(ua)) {
    platform = 'linux';
    label = /cros/i.test(ua) ? 'Chromebook' : 'Linux PC';
  }
  return { platform, formFactor, userAgent: ua.slice(0, 400), label };
}

/** Saran nama perangkat: "HP Ikhsan", "Laptop Alya" */
export function suggestDeviceName(personName: string, info = detectDevice()): string {
  const name = personName.trim().split(/\s+/)[0] ?? '';
  if (!name) return info.label;
  if (info.formFactor === 'phone') return `HP ${name}`;
  if (info.formFactor === 'tablet') return `Tablet ${name}`;
  return `Laptop ${name}`;
}

export const PLATFORM_LABEL: Record<Platform, string> = {
  android: 'Android',
  ios: 'iOS',
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  other: 'Lainnya',
};
