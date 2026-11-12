import { API_VERSION, ApiErrorSchema, RefreshResponse, type ErrorCode } from '@trplanner/shared';

import {
  clearAll,
  getAccessToken,
  getRefreshToken,
  setAccessToken,
  setRefreshToken,
} from './token-store';

const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
const REQUEST_TIMEOUT_MS = 15_000;

export type ClientErrorCode = ErrorCode | 'NETWORK_ERROR' | 'UNKNOWN';

export type ApiError = {
  code: ClientErrorCode;
  message: string;
  // 0 means the request never reached the server (offline, DNS, timeout).
  status: number;
  details?: unknown;
};

export type ApiResult<T> = { data: T } | { error: ApiError };

// A factory lets a retried request re-read state that a token refresh may have rotated.
type Body = object | (() => Promise<object>);

type Method = 'GET' | 'POST';

type RefreshOutcome = 'refreshed' | 'rejected' | 'network';

type SessionExpiredHandler = () => void;

let sessionExpiredHandler: SessionExpiredHandler | null = null;
let refreshInFlight: Promise<RefreshOutcome> | null = null;

export function setSessionExpiredHandler(handler: SessionExpiredHandler | null): void {
  sessionExpiredHandler = handler;
}

function networkError(): ApiError {
  return { code: 'NETWORK_ERROR', message: 'Could not reach the server.', status: 0 };
}

async function toApiError(response: Response): Promise<ApiError> {
  try {
    const parsed = ApiErrorSchema.safeParse(await response.json());
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      return { code, message, status: response.status, details };
    }
  } catch {
    // Non-JSON body (proxy error page, empty 5xx); fall through to the generic error.
  }
  return { code: 'UNKNOWN', message: 'Something went wrong.', status: response.status };
}

async function send(
  method: Method,
  path: string,
  body: Body | undefined,
  accessToken: string | null,
): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (accessToken !== null) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  let payload: string | undefined;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(typeof body === 'function' ? await body() : body);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(`${BASE_URL}/${API_VERSION}${path}`, {
      method,
      headers,
      body: payload,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function runRefresh(): Promise<RefreshOutcome> {
  const refreshToken = await getRefreshToken();
  if (refreshToken === null) {
    return 'rejected';
  }
  let response: Response;
  try {
    response = await send('POST', '/auth/refresh', { refreshToken }, null);
  } catch {
    return 'network';
  }
  if (response.ok) {
    const parsed = RefreshResponse.safeParse(await response.json().catch(() => null));
    if (parsed.success) {
      await setAccessToken(parsed.data.accessToken);
      await setRefreshToken(parsed.data.refreshToken);
      return 'refreshed';
    }
    return 'network';
  }
  // 5xx during refresh is transient; only a 4xx means the server refused this session.
  if (response.status >= 500) {
    return 'network';
  }
  // Only tokens are cleared; the SQLite outbox survives and syncs after the same user signs in
  // again (a different user triggers a wipe in ensureDatabaseOwner).
  await clearAll();
  sessionExpiredHandler?.();
  return 'rejected';
}

// Rotating refresh tokens are single-use, so concurrent 401s must share one refresh call.
function refreshSingleFlight(): Promise<RefreshOutcome> {
  if (refreshInFlight === null) {
    refreshInFlight = runRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function request<T>(
  method: Method,
  path: string,
  body: Body | undefined,
  authenticated: boolean,
): Promise<ApiResult<T>> {
  try {
    let response = await send(method, path, body, authenticated ? await getAccessToken() : null);

    if (authenticated && response.status === 401) {
      const outcome = await refreshSingleFlight();
      if (outcome === 'network') {
        return { error: networkError() };
      }
      if (outcome === 'refreshed') {
        response = await send(method, path, body, await getAccessToken());
      }
    }

    if (!response.ok) {
      return { error: await toApiError(response) };
    }
    // 202/204 carry no body; callers expecting that pass T = undefined.
    const text = await response.text();
    if (text.length === 0) {
      return { data: undefined as T };
    }
    // The server contract is shared with this app; callers pass the matching response type.
    return { data: JSON.parse(text) as T };
  } catch {
    return { error: networkError() };
  }
}

export const apiClient = {
  get: <T>(path: string): Promise<ApiResult<T>> => request<T>('GET', path, undefined, false),
  post: <T>(path: string, body: Body): Promise<ApiResult<T>> =>
    request<T>('POST', path, body, false),
  getAuth: <T>(path: string): Promise<ApiResult<T>> => request<T>('GET', path, undefined, true),
  postAuth: <T>(path: string, body: Body): Promise<ApiResult<T>> =>
    request<T>('POST', path, body, true),
};
