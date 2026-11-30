export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

export function qs(params?: Query) {
  if (!params) return '';
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : '';
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new Event('gf:unauthorized'));
  }
  const ct = res.headers.get('content-type') ?? '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const msg = typeof data === 'object' && data && 'error' in data ? String((data as { error: string }).error) : 'Error de conexión';
    let detail = '';
    if (typeof data === 'object' && data && 'details' in data) {
      const fe = (data as { details?: { fieldErrors?: Record<string, string[]> } }).details?.fieldErrors;
      if (fe) detail = Object.values(fe).flat().join('. ');
    }
    throw new ApiError(res.status, detail ? `${msg}: ${detail}` : msg, data);
  }
  return data as T;
}

export const api = {
  get: <T,>(path: string, params?: Query) => request<T>('GET', path + qs(params)),
  post: <T,>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  patch: <T,>(path: string, body: unknown) => request<T>('PATCH', path, body),
};

export function downloadUrl(path: string, params?: Query) {
  return `/api${path}${qs(params)}`;
}
