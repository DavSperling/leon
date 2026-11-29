import { API_PATHS } from '../../src/capture/api-contract';
import type { IngestPayload } from '../../src/capture/turn';
import { serverUrlFromEnv } from './permissions';

export const SERVER_URL = serverUrlFromEnv(import.meta.env.WXT_PUBLIC_LEON_URL);

const TIMEOUT_MS = 15_000;

// Seule adresse appelée par l'extension : SERVER_URL (host_permissions).
function request(path: string, token: string, init: RequestInit = {}): Promise<Response> {
  return fetch(new URL(path, SERVER_URL), {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

export function postIngest(token: string, payload: IngestPayload): Promise<Response> {
  return request(API_PATHS.ingest, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function getMe(token: string): Promise<Response> {
  return request(API_PATHS.me, token);
}

// X5 : le code signé de la page d'autorisation contre l'enregistrement du jeton tiré par « Se connecter ». Le serveur
// ignore `nom` pour un code d'extension, mais son corps l'exige.
export function postOrdinateurs(token: string, code: string): Promise<Response> {
  return request(API_PATHS.ordinateurs, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, nom: 'extension' }),
  });
}

// Le jeton qui fait la requête se révoque lui-même.
export function deleteJeton(token: string): Promise<Response> {
  return request(API_PATHS.jeton, token, { method: 'DELETE' });
}
