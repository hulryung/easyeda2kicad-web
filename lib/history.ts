const KEY = 'searchHistory';

export function recentParts(): string[] {
  try {
    const parts = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parts) ? parts.filter((part) => /^C\d+$/.test(part)) : [];
  } catch {
    return [];
  }
}

export function rememberPart(lcscId: string) {
  try {
    const parts = [lcscId, ...recentParts().filter((part) => part !== lcscId)];
    localStorage.setItem(KEY, JSON.stringify(parts.slice(0, 8)));
  } catch {
    // Private windows can refuse storage; the list is only a convenience.
  }
}
