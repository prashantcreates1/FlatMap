export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body instanceof File) headers.set('X-Upload-Filename', encodeURIComponent(init.body.name));
  const response = await fetch('/api' + path, { ...init, headers });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(detail?.message ?? 'Request failed (' + response.status + ').');
  }
  return response.status === 204 ? undefined as T : response.json();
}

export function json(method: string, data: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) };
}
export const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
