export interface DecodedJwtPayload {
  id?: number;
  email?: string;
  role?: string;
  staffId?: number;
  partnerId?: number;
  exp?: number;
  iat?: number;
  [key: string]: unknown;
}

/**
 * Safely decode a JWT payload without throwing on Base64URL '-' / '_' characters
 * or missing padding.
 */
export function decodeJwtPayload(token: string): DecodedJwtPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as DecodedJwtPayload;
  } catch {
    return null;
  }
}

export function isJwtExpired(payload: DecodedJwtPayload | null): boolean {
  if (!payload) return true;
  return typeof payload.exp === 'number' && payload.exp * 1000 < Date.now();
}
