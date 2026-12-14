let memoryAuthToken: string | null = null;

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export interface TrialExpiredPayload {
  clockRollback?: boolean;
  tampered?: boolean;
}
type TrialExpiredListener = (info: TrialExpiredPayload) => void;
const trialExpiredListeners = new Set<TrialExpiredListener>();

const AUTH_NON_EXPIRY_PATHS = [
  '/api/auth/login',
  '/api/auth/setup',
  '/api/auth/recover-manager',
  '/api/auth/change-password',
];

export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export function onTrialExpired(listener: TrialExpiredListener): () => void {
  trialExpiredListeners.add(listener);
  return () => {
    trialExpiredListeners.delete(listener);
  };
}

function handleUnauthorizedIfSession(url: string, status: number): void {
  if (
    status === 401 &&
    memoryAuthToken &&
    !AUTH_NON_EXPIRY_PATHS.some((path) => url.startsWith(path))
  ) {
    memoryAuthToken = null;
    unauthorizedListeners.forEach((listener) => listener());
  }
}

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    handleUnauthorizedIfSession(url, response.status);
    let message = 'خطا در برقراری ارتباط با سرور';
    try {
      const payload = (await response.json()) as {
        error?: string;
        code?: string;
        clockRollback?: boolean;
        tampered?: boolean;
      };
      if (payload?.error) message = payload.error;
      if (response.status === 403 && payload?.code === 'TRIAL_EXPIRED') {
        trialExpiredListeners.forEach((listener) =>
          listener({ clockRollback: payload.clockRollback, tampered: payload.tampered })
        );
      }
    } catch {
      // Ignore parse error
    }
    throw new ApiError(message, response.status);
  }

  return (await response.json()) as T;
}

export async function uploadBinaryAuthorized<T>(
  url: string,
  body: ArrayBuffer,
  extraHeaders: Record<string, string> = {},
  fallbackError = 'خطا در ارسال فایل به سرور'
): Promise<T> {
  const headers = new Headers(extraHeaders);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/octet-stream');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body,
  });

  if (!response.ok) {
    handleUnauthorizedIfSession(url, response.status);
    let message = fallbackError;
    try {
      const payload = (await response.json()) as {
        error?: string;
        code?: string;
        clockRollback?: boolean;
        tampered?: boolean;
      };
      if (payload?.error) message = payload.error;
      if (response.status === 403 && payload?.code === 'TRIAL_EXPIRED') {
        trialExpiredListeners.forEach((listener) =>
          listener({ clockRollback: payload.clockRollback, tampered: payload.tampered })
        );
      }
    } catch {
      // Ignore parse error
    }
    throw new ApiError(message, response.status);
  }

  return (await response.json()) as T;
}

export async function downloadAuthorizedFile(url: string, filename: string): Promise<void> {
  const headers = new Headers();
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  const response = await fetch(url, { headers });
  if (!response.ok) {
    handleUnauthorizedIfSession(url, response.status);
    throw new ApiError('خطا در دانلود فایل پشتیبان', response.status);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

