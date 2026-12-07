export function getConfiguredApiBaseUrl(): string {
  return '';
}

export function apiUrl(path: string): string {
  return path.startsWith('/') ? path : `/${path}`;
}
