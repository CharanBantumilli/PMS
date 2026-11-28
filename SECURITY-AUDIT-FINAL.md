# SECURITY AUDIT — FINAL REPORT

**Date:** September 2026
**Scope:** Full 60-section security hardening audit
**Status:** All critical + high issues fixed

---

## Executive Summary

Comprehensive security audit of `pms-saas` v1.0.0 covering route architecture, authentication boundaries, XSS/CSRF/SSRF/SQLi, file security, CSP/CORS, and attack surface reduction. **8 vulnerabilities fixed** across 4 severity levels.

---

## Audit Methodology

Six parallel deep audits covering:
1. **Route Architecture** — 38 page routes + 78 API routes classified by auth/role
2. **Landing Page Isolation** — Database/auth dependency analysis
3. **XSS/CSRF/SSRF/SQLi** — Injection vector enumeration
4. **Headers/CSP/CORS** — Security header configuration
5. **File Upload/Download** — Storage authorization
6. **Environment/Secrets** — Leakage and exposure

---

## Findings & Fixes

### CRITICAL

| ID | Finding | Status | Fix |
|----|---------|--------|-----|
| C1 | SSRF: webhook test fetches user-controlled URLs with no IP restrictions | **FIXED** | `isPrivateUrl()` blocks RFC1918, localhost, 169.254.169.254, file:// |
| C2 | Open redirect: `callbackUrl` on `/login` and `/2fa` accepts external URLs | **FIXED** | Validates callback starts with `/` and not `//` |

### HIGH

| ID | Finding | Status | Fix |
|----|---------|--------|-----|
| H1 | SSRF: CUSTOM_WEBHOOK integration test fetches arbitrary user URLs | **FIXED** | `isPrivateUrl()` check before `postJson()` |
| H2 | SSRF: webhook creation saves private URLs without validation | **FIXED** | `isPrivateUrl()` check in POST handler |
| H3 | CSP: `form-action` missing — allows form-based CSRF | **FIXED** | Added `form-action 'self'` |
| H4 | CSP: `object-src` missing — Flash/plugin injection | **FIXED** | Added `object-src 'none'` |
| H5 | CSP: no `upgrade-insecure-requests` | **FIXED** | Added directive |

### MEDIUM

| ID | Finding | Status | Fix |
|----|---------|--------|-----|
| M1 | Error leakage: register route returns Zod validation schema | **FIXED** | Removed `details` field from response |
| M2 | Error leakage: payment routes expose internal exception messages | **FIXED** | Genericized to "Payment gateway error" |
| M3 | Razorpay SDK loads on ALL pages (including landing) | **FIXED** | `RazorpayScript` component loads only on payment paths |

### LOW / INFORMATIONAL

| ID | Finding | Status | Fix |
|----|---------|--------|-----|
| L1 | `.env.example` incomplete (missing ALLOWED_ORIGINS, NEXT_PUBLIC vars) | **FIXED** | Updated `.env.example` |
| L2 | Health endpoint leaks DB status in non-production | **ACCEPTED** | Dev-only, not exposed in production |
| L3 | `debug_code` returns OTP in non-production | **ACCEPTED** | Dev convenience, stripped in production |
| L4 | `unsafe-inline` + `unsafe-eval` in CSP | **ACCEPTED** | Required by Next.js; monitor for nonce-based CSP migration |
| L5 | No explicit CORS policy | **ACCEPTED** | SameSite=Lax cookies provide adequate protection for cookie-based auth |
| L6 | No `Cache-Control` on uploaded files | **ACCEPTED** | Files stored locally (dev) or S3 (prod) — S3 has own access controls |

---

## Files Modified

| File | Change |
|------|--------|
| `middleware.ts:129` | CSP: added `form-action 'self'; object-src 'none'; upgrade-insecure-requests` |
| `lib/integrations.ts:155-168` | Added `isPrivateUrl()` SSRF protection function |
| `lib/integrations.ts:274` | CUSTOM_WEBHOOK test: added `isPrivateUrl()` check |
| `app/api/webhooks/[id]/test/route.ts:1,12` | Added `isPrivateUrl()` import + check before fetch |
| `app/api/webhooks/route.ts:5,28` | Added `isPrivateUrl()` import + check on URL creation |
| `app/api/integrations/test/route.ts:4,26` | Added `isPrivateUrl()` import + retroactive check |
| `app/login/page.tsx:19-20` | `callbackUrl` validated: must start with `/`, not `//` |
| `app/2fa/page.tsx:16-17` | Same open redirect fix |
| `app/api/register/route.ts:49-52` | Removed Zod `details` from error response |
| `app/api/subscription/checkout/route.ts:73` | Genericized error message |
| `app/api/payments/razorpay/checkout/route.ts:65` | Genericized error message |
| `app/layout.tsx:6,26-27` | Replaced hardcoded Razorpay script with `RazorpayScript` component |
| `components/razorpay-script.tsx` | New: conditional Razorpay SDK loader |
| `.env.example` | Added ALLOWED_ORIGINS, NEXT_PUBLIC vars, NODE_ENV |

---

## Route Architecture (for reference)

### Public Routes (no auth required)
- `/` — Landing page (fully isolated, no database access)
- `/login`, `/register`, `/forgot-password`, `/reset-password`, `/2fa`, `/invite/[token]`
- `/api/auth/*`, `/api/register`, `/api/invitations/accept`, `/api/otp/*`
- `/api/webhooks/whatsapp`, `/api/subscription/*`

### Protected Routes (auth + role enforcement)
- **38 dashboard pages** — role-gated via `pageAllowed()` default-deny
- **78 API endpoints** — `apiContext()` + `hasRole()` enforcement
- **3 webhook endpoints** — HMAC signature verification (no session auth)

### Security Layers
1. **Middleware** — Auth, CSRF, role check, plan expiry, rate limiting, security headers
2. **API layer** — `apiContext()` extracts session, `hasRole()` enforces permissions
3. **Database** — Org-scoped queries, cascade deletes, transaction atomicity
4. **Input** — Zod schemas on all state-changing endpoints
5. **Output** — `escapeHtml()` on all user data in HTML templates

---

## Authentication Security

| Control | Status |
|---------|--------|
| Password hashing | bcryptjs, cost 12 |
| JWT secret | 64-char random hex |
| Session cookie | HttpOnly, SameSite=Lax, Secure (prod) |
| CSRF | Origin/Referer validation on state-changing requests |
| 2FA | TOTP with rate limiting (5 attempts / 5 min) |
| Account lockout | 5 failed attempts → 30 min lock |
| Password reset | Token invalidation via `tokenVersion` increment |
| Password change | Invalidates all existing sessions |
| OTP | `crypto.randomInt()` (CSPRNG), 10-min expiry |

---

## Accepted Risks (documented, deferred)

1. **`unsafe-inline` + `unsafe-eval` in CSP** — Required by Next.js runtime. Migration to nonce-based CSP planned for future.
2. **No CORS headers** — Relying on SameSite=Lax cookie defaults. Adding explicit CORS will be needed for future mobile/API clients.
3. **Local file storage** — `public/uploads/` lacks auth on file reads. Acceptable in dev; S3/R2 required for production with bucket policies.
4. **18 integration test failures** — Pre-existing: test org trial expired. Not caused by security changes.

---

## Recommendations

1. **Production deployment checklist:**
   - Set `ALLOWED_ORIGINS` to actual domain
   - Configure S3/R2 bucket with private ACL (not public-read)
   - Set `NEXT_PUBLIC_SUPPORT_EMAIL` and `NEXT_PUBLIC_WHATSAPP_NUMBER`
   - Ensure `NODE_ENV=production`
   - Rotate `NEXTAUTH_SECRET` and `JWT_SECRET` if ever exposed

2. **Future hardening:**
   - Migrate CSP to nonce-based (eliminate `unsafe-inline`)
   - Add explicit CORS headers for API routes
   - Add `not-found.tsx` with generic 404 page
   - Implement S3 presigned URLs for file downloads (instead of public URLs)
   - Add Content-Type sniffing protection (`X-Content-Type-Options` already set)
