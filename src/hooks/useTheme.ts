import { useEffect, useState } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';

function apply(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0E1411' : '#0F3B30');
}

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(() => (localStorage.getItem('dk:theme') as ThemePref) || 'system');
  useEffect(() => {
    apply(pref);
    localStorage.setItem('dk:theme', pref);
    if (pref !== 'system') return;
    const m = window.matchMedia('(prefers-color-scheme: dark)');
    const fn = () => apply('system');
    m.addEventListener('change', fn);
    return () => m.removeEventListener('change', fn);
  }, [pref]);
  return [pref, setPref] as const;
}
