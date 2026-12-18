/**
 * API Client — automatically injects Authorization: Bearer <token> from localStorage.
 * Use this for ALL API calls that require authentication.
 */
import { API_CONFIG } from '../types';

const BASE = API_CONFIG.BASE_URL;

function getToken(): string | null {
  return localStorage.getItem('access_token');
}

function authHeaders(extra?: HeadersInit): HeadersInit {
  const token = getToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra ?? {}),
  };
}

export async function apiGet<T = unknown>(path: string, requireAuth = false): Promise<T> {
  const res = await fetch(BASE + path, {
    method: 'GET',
    headers: requireAuth ? authHeaders() : { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw Object.assign(new Error(err.error ?? `HTTP ${res.status}`), { status: res.status });
  }
  return res.json() as Promise<T>;
}

export async function apiPost<T = unknown>(path: string, body: unknown, requireAuth = false): Promise<T> {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: requireAuth ? authHeaders() : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw Object.assign(new Error(err.error ?? `HTTP ${res.status}`), { status: res.status });
  }
  return res.json() as Promise<T>;
}

export async function apiPatch<T = unknown>(path: string, body: unknown, requireAuth = false): Promise<T> {
  const res = await fetch(BASE + path, {
    method: 'PATCH',
    headers: requireAuth ? authHeaders() : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw Object.assign(new Error(err.error ?? `HTTP ${res.status}`), { status: res.status });
  }
  return res.json() as Promise<T>;
}

export async function apiPut<T = unknown>(path: string, body: unknown, requireAuth = false): Promise<T> {
  const res = await fetch(BASE + path, {
    method: 'PUT',
    headers: requireAuth ? authHeaders() : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw Object.assign(new Error(err.error ?? `HTTP ${res.status}`), { status: res.status });
  }
  return res.json() as Promise<T>;
}

export async function apiUploadImage(path: string, file: File): Promise<{ url: string }> {
  const token = getToken();
  const body = new FormData();
  body.append('image', file);

  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw Object.assign(new Error(err.error ?? `HTTP ${res.status}`), { status: res.status });
  }

  return res.json() as Promise<{ url: string }>;
}
