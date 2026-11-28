import { NextResponse } from 'next/server';

/**
 * Helpers for the public booking API (consumed by the separate customer
 * frontend). Handles permissive-but-configurable CORS and preflight.
 */

function allowedOrigin(): string {
  return process.env.BOOKING_SITE_ORIGIN || '*';
}

export function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': allowedOrigin(),
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

export function handleOptions(): NextResponse {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}

/** Attach CORS headers to a JSON response. */
export function withCors(res: NextResponse): NextResponse {
  const headers = corsHeaders();
  for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
  return res;
}

export function publicOk<T>(data: T, status = 200): NextResponse {
  return withCors(NextResponse.json(data, { status }));
}

export function publicError(message: string, status = 400, extra?: Record<string, unknown>): NextResponse {
  return withCors(NextResponse.json({ error: message, ...extra }, { status }));
}

/** Client IP for consent/audit records (best-effort). */
export function clientIp(req: Request): string | null {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip');
}

export function userAgent(req: Request): string | null {
  return req.headers.get('user-agent');
}
