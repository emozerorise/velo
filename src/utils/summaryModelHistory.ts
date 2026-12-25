type Provider = { provider: string; base_url: string };

function key(provider: Provider) {
  return 'velo.summary.models.' + provider.provider + '.' + new URL(provider.base_url).host;
}

export function modelHistory(provider: Provider): string[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key(provider)) ?? '[]');
    return Array.isArray(data) ? data.filter(name => typeof name === 'string').slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function recordModel(provider: Provider, model: string) {
  try {
    localStorage.setItem(key(provider), JSON.stringify([model, ...modelHistory(provider)].slice(0, 50)));
  } catch {
    // History is optional when the webview blocks storage.
  }
}

export function modelGroups(models: string[], history: string[], query: string) {
  const term = query.trim().toLowerCase();
  const remaining = new Set(models.filter(name => name.toLowerCase().includes(term)));
  const counts = new Map<string, number>();
  for (const name of history) {
    if (remaining.has(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const frequent = [...counts].filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name);
  frequent.forEach(name => remaining.delete(name));
  const recent = [...counts.keys()].filter(name => remaining.has(name)).slice(0, 3);
  recent.forEach(name => remaining.delete(name));
  return { frequent, recent, other: [...remaining] };
}
