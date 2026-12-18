// Richieste di rete in uscita: solo HTTPS, solo host in allowlist (anche sui redirect),
// timeout e limite sulla dimensione della risposta. Il renderer non può fare richieste di rete.
import type { Session } from 'electron';
import { app } from 'electron';
import { isAllowedServiceUrl } from '../shared/validate';

let netSession: Session | null = null;
/** Sessione dedicata alle richieste di rete (separata da quella dell'interfaccia). */
export function setNetSession(s: Session): void {
  netSession = s;
}

export function getNetSession(): Session | null {
  return netSession;
}

export const USER_AGENT = `NastroPlayer/${app.getVersion()} (desktop music player)`;

export interface SafeFetchOptions {
  maxBytes: number;
  timeoutMs: number;
  accept: string;
}

export async function safeFetch(url: string, opts: SafeFetchOptions): Promise<{ body: Buffer; contentType: string } | null> {
  if (!netSession) return null;
  const ses = netSession;
  if (!isAllowedServiceUrl(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    // I redirect vengono seguiti da Chromium, ma OGNI salto passa dal filtro webRequest della
    // sessione dedicata (vedi hardenNetSession in main.ts), che annulla tutto ciò che non è
    // HTTPS verso un host in allowlist. Ricontrolliamo comunque l'URL finale.
    const res = await ses.fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, Accept: opts.accept },
      credentials: 'omit',
      cache: 'no-store',
    } as RequestInit);
    if (!isAllowedServiceUrl(res.url || url)) return null;
    if (!res.ok || !res.body) return null;
    const declared = Number(res.headers.get('content-length') ?? '0');
    if (declared > opts.maxBytes) return null;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > opts.maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return { body: Buffer.concat(chunks), contentType: res.headers.get('content-type') ?? '' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
