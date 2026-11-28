/**
 * Remembers which passport the visitor picked, in the browser's localStorage.
 * Wrapped in try/catch because storage can be blocked (private mode, strict settings).
 * Nothing leaves the visitor's device.
 */
const KEY = 'entryready:passport';

export function getSavedPassport(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function savePassport(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* storage unavailable: the choice just isn't remembered */
  }
}
