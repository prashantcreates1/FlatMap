import { useState } from 'react';

type StudioTheme = 'dark' | 'light';
const preferenceKey = 'flatmap.studio.theme';

export function initializeStudioTheme() {
  try {
    document.documentElement.dataset.studioTheme = localStorage.getItem(preferenceKey) === 'light' ? 'light' : 'dark';
  } catch {
    document.documentElement.dataset.studioTheme = 'dark';
  }
}

export function ThemeSwitch() {
  const [theme, setTheme] = useState<StudioTheme>(() =>
    document.documentElement.dataset.studioTheme === 'light' ? 'light' : 'dark');
  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.studioTheme = next;
    setTheme(next);
    try { localStorage.setItem(preferenceKey, next); } catch { /* Apply the choice for this page. */ }
  }
  return <button type="button" className="studio-theme-switch" aria-label="Dark mode" aria-pressed={theme === 'dark'} onClick={toggleTheme}>
    <span aria-hidden="true">{theme === 'dark' ? '☾' : '☀'}</span> {theme === 'dark' ? 'Dark' : 'Light'}
  </button>;
}
