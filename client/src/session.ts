const KEY = (code: string) => `night-shift:${code}`;
export const loadToken = (code: string) => localStorage.getItem(KEY(code));
export const saveToken = (code: string, token: string) => localStorage.setItem(KEY(code), token);
export const forgetToken = (code: string) => localStorage.removeItem(KEY(code));

export async function api<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  } catch {
    throw new Error("Can't reach the server. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'The server had a problem. Try again.');
  return data as T;
}
