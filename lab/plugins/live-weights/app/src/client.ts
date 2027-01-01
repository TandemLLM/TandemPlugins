// The studio's HTTP client, reduced to what the panel needs: same-origin JSON requests that throw
// an ApiError carrying the server's message. Vendored from TandemApp's
// dashboard/src/api/client.ts (MIT).

export class ApiError extends Error {
  constructor(
    public endpoint: string,
    public status: number,
    message: string,
    public type = 'error',
    public body: unknown = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let base = '';
/** The origin every request uses (empty: the app that serves the panel). For tests and for a
 *  panel opened from somewhere else. */
export function setApiBase(b: string): void {
  base = b.replace(/\/$/, '');
}

export async function request<T>(endpoint: string, init: RequestInit = {}, parse: 'json' | 'text' | 'none' | 'response' = 'json'): Promise<T> {
  let res: Response;
  // a write declares its body as JSON unless the caller said otherwise: the app refuses a session
  // write that does not (415 json_only)
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  try {
    res = await fetch(base + endpoint, { credentials: 'same-origin', cache: 'no-store', ...init, headers });
  } catch (e) {
    throw new ApiError(endpoint, 0, `engine unreachable (${(e as Error).message})`, 'offline');
  }
  if (!res.ok) {
    let body: { error?: { message?: string; type?: string } } | null = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    throw new ApiError(endpoint, res.status, body?.error?.message ?? `HTTP ${res.status}`, body?.error?.type ?? 'error', body);
  }
  if (parse === 'none') return undefined as T;
  if (parse === 'text') return (await res.text()) as T;
  if (parse === 'response') return res as T;
  return (await res.json()) as T;
}

export function describeError(e: unknown): { endpoint: string; message: string; status: number } {
  if (e instanceof ApiError) return { endpoint: e.endpoint, message: e.message, status: e.status };
  return { endpoint: '', message: (e as Error)?.message ?? String(e), status: 0 };
}
