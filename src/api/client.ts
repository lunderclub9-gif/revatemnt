import type { OutboxOperation } from '../types/domain';

let inMemoryToken: string | null = null;

export function setMemoryToken(token: string | null): void {
  inMemoryToken = token;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'REVETEMENT-WebClient');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.headers.get('Content-Type')?.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) {
      throw new ApiError(res.status, data?.error || `Erreur serveur (${res.status})`);
    }
    return data as T;
  }

  if (!res.ok) {
    throw new ApiError(res.status, `Erreur serveur (${res.status})`);
  }
  return (await res.text()) as unknown as T;
}

export async function flushOutboxOperation(op: OutboxOperation): Promise<unknown> {
  return apiRequest(op.endpoint, {
    method: op.method,
    body: JSON.stringify(op.payload),
    idempotencyKey: op.idempotencyKey,
  });
}

export function downloadCsv(fileName: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escapeCell = (cell: string | number) => {
    const s = String(cell ?? '');
    if (s.includes(';') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadAuthorizedFile(path: string, fileName: string): Promise<void> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'REVETEMENT-WebClient');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch(path, { headers, credentials: 'include' });
  if (!res.ok) {
    throw new ApiError(res.status, 'Téléchargement indisponible pour ce document.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function fetchAuthorizedBlobUrl(path: string): Promise<{ url: string; mimeType: string }> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'REVETEMENT-WebClient');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch(path, { headers, credentials: 'include' });
  if (!res.ok) {
    throw new ApiError(res.status, 'Aperçu indisponible pour ce document.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  return { url, mimeType: blob.type || res.headers.get('Content-Type') || 'application/octet-stream' };
}


