import { createHmac, timingSafeEqual } from 'node:crypto';

export const REPORT_SESSION_COOKIE = 'team_pulse_report';

const SESSION_TTL_SECONDS = 60 * 60 * 12;

export const PRIVATE_REPORT_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
  Vary: 'Cookie',
} as const;

function configuredPasscode() {
  return process.env.REPORT_ACCESS_PASSCODE?.trim() ?? '';
}

function sessionSecret() {
  // Falling back to the passcode keeps single-variable deployments working;
  // set REPORT_SESSION_SECRET to keep sessions valid across a passcode change.
  return process.env.REPORT_SESSION_SECRET?.trim() || configuredPasscode();
}

export function isReportAccessConfigured() {
  return configuredPasscode().length > 0;
}

function constantTimeEquals(left: string, right: string) {
  const leftBytes = Buffer.from(left, 'utf8');
  const rightBytes = Buffer.from(right, 'utf8');

  if (leftBytes.length !== rightBytes.length) {
    // Still compare, so the timing does not leak the length.
    timingSafeEqual(leftBytes, leftBytes);
    return false;
  }

  return timingSafeEqual(leftBytes, rightBytes);
}

export function verifyPasscode(candidate: unknown) {
  const passcode = configuredPasscode();

  if (!passcode || typeof candidate !== 'string' || candidate.length === 0) {
    return false;
  }

  return constantTimeEquals(candidate, passcode);
}

function sign(payload: string) {
  return createHmac('sha256', sessionSecret())
    .update(payload)
    .digest('base64url');
}

export function createSessionToken(now = Date.now()) {
  const expiresAt = Math.floor(now / 1000) + SESSION_TTL_SECONDS;
  const payload = String(expiresAt);
  return `${payload}.${sign(payload)}`;
}

export function sessionMaxAge() {
  return SESSION_TTL_SECONDS;
}

function isValidSessionToken(token: string | undefined, now = Date.now()) {
  if (!token || !sessionSecret()) return false;

  const separator = token.lastIndexOf('.');
  if (separator <= 0) return false;

  const payload = token.slice(0, separator);
  const signature = token.slice(separator + 1);

  if (!constantTimeEquals(signature, sign(payload))) return false;

  const expiresAt = Number(payload);
  return Number.isFinite(expiresAt) && expiresAt * 1000 > now;
}

function readCookie(request: Request, name: string) {
  const header = request.headers.get('cookie');
  if (!header) return undefined;

  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }

  return undefined;
}

export function canViewPrivateReport(request: Request) {
  if (!isReportAccessConfigured()) return false;

  return isValidSessionToken(readCookie(request, REPORT_SESSION_COOKIE));
}
