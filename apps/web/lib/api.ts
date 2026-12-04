const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/**
 * Thrown by apiFetch/apiUpload on a non-2xx response. It is still an Error with
 * the server's message, so `catch (e) { e.message }` keeps working; `status` and
 * `body` are there for callers that need them (e.g. 422 "needs password").
 */
export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

/**
 * Authenticated fetch wrapper for all backend API calls.
 * Attaches the Clerk JWT, expects JSON back, and throws on non-2xx responses.
 */
export async function apiFetch<T = unknown>(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(body?.message ?? `Request failed: ${res.status}`, res.status, body);
  }

  // 204 No Content — nothing to parse
  if (res.status === 204) return undefined as T;

  return res.json() as Promise<T>;
}

/**
 * Authenticated multipart upload (e.g. a resume file). Sends the FormData as-is
 * with no Content-Type header, so the browser adds the multipart boundary.
 * Same error handling as apiFetch.
 */
export async function apiUpload<T = unknown>(path: string, token: string, body: FormData): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(err?.message ?? `Request failed: ${res.status}`, res.status, err);
  }

  if (res.status === 204) return undefined as T;

  return res.json() as Promise<T>;
}
