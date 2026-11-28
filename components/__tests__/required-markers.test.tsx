import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * Guards the '*' audit: every label must point at a real control, and every control
 * the form marks required must carry a visible '*' on its label (and vice versa).
 */

const ROOTS = ['components', 'app'];
const SKIP = (f: string) => f.endsWith('.test.tsx') || f === 'label.tsx';

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.tsx') && !SKIP(name)) out.push(full);
  }
  return out;
}

const files = ROOTS.flatMap((r) => walk(join(process.cwd(), r)));
const labelRe = /<Label([^>]*)>([\s\S]*?)<\/Label>/g;
const controlRe = /<(Input|SelectHTML|Textarea|PhoneInput|DateInput|PostalCodeInput|button)([^>]*?)\/?>/g;

type Control = { tag: string; required: boolean };
type LabelInfo = { required: boolean; text: string };

/**
 * Fields the product wants a '*' on even though the API lets them be empty
 * (Unassigned room, custom rate, rate filled by a rate plan later).
 */
const STARRED_NOT_ENFORCED = new Set([
  'components/bookings/booking-form.tsx:unitId',
  'components/bookings/booking-form.tsx:ratePlanId',
  'components/bookings/booking-form.tsx:unitRate',
]);

function parse(src: string) {
  const labels = new Map<string, LabelInfo>();
  const controls = new Map<string, Control>();

  let m: RegExpExecArray | null;
  labelRe.lastIndex = 0;
  while ((m = labelRe.exec(src)) !== null) {
    const forMatch = /htmlFor="([^"]+)"/.exec(m[1]);
    if (forMatch) {
      labels.set(forMatch[1], {
        required: /\brequired\b/.test(m[1]),
        text: m[2].replace(/<[^>]+>/g, '').trim().slice(0, 40),
      });
    }
  }
  controlRe.lastIndex = 0;
  while ((m = controlRe.exec(src)) !== null) {
    const idMatch = /\bid="([^"]+)"/.exec(m[2]);
    if (idMatch) controls.set(idMatch[1], { tag: m[1], required: /\brequired\b/.test(m[2]) });
  }
  return { labels, controls };
}

describe("'*' audit — labels and controls agree", () => {
  it('every label htmlFor points at a control that exists', () => {
    const broken: string[] = [];
    for (const file of files) {
      const { labels, controls } = parse(readFileSync(file, 'utf8'));
      labels.forEach((label, id) => {
        if (!controls.has(id)) broken.push(`${file} → "${label.text}" (htmlFor=${id})`);
      });
    }
    expect(broken).toEqual([]);
  });

  it('a starred label always sits on a required control, and vice versa', () => {
    const mismatches: string[] = [];
    for (const file of files) {
      const { labels, controls } = parse(readFileSync(file, 'utf8'));
      const rel = file.replace(process.cwd() + '/', '').replace(/\\/g, '/');
      controls.forEach((control, id) => {
        const label = labels.get(id);
        if (!label) return; // covered by the test above / labelless controls
        if (control.tag === 'button') return; // buttons can't be required
        if (label.required && !control.required && !STARRED_NOT_ENFORCED.has(`${rel}:${id}`)) {
          mismatches.push(`${file} → "${label.text}" starred but not required`);
        }
        if (control.required && !label.required) mismatches.push(`${file} → "${label.text}" required but no star`);
      });
    }
    expect(mismatches).toEqual([]);
  });
});

describe("'*' audit — key forms keep their required markers", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

  it('guest form marks identity fields and the required sections', () => {
    const src = read('components/guests/guest-form.tsx');
    expect(src).toMatch(/htmlFor="firstName" required/);
    expect(src).toMatch(/htmlFor="lastName" required/);
    expect(src).toMatch(/htmlFor="phone" required/);
    expect(src).toMatch(/Personal Information <span className="text-red-500">\*<\/span>/);
    expect(src).toMatch(/Identity Verification <span className="text-red-500">\*<\/span>/);
    // optional blocks must NOT carry a star
    expect(src).toMatch(/>Address<\/h3>/);
    expect(src).toMatch(/>Additional<\/h3>/);
  });

  it('booking form marks property, dates, guest and the identity section', () => {
    const src = read('components/bookings/booking-form.tsx');
    for (const f of ['propertyId', 'arrivalDate', 'departureDate', 'guestId']) {
      expect(src).toMatch(new RegExp(`htmlFor="${f}" required`));
    }
    expect(src).toMatch(/Identity Verification \*/);
  });

  it('staff invite marks email and role as required', () => {
    const src = read('components/staff/invite-dialog.tsx');
    expect(src).toMatch(/htmlFor="email" required/);
    expect(src).toMatch(/htmlFor="role" required/);
  });

  it('OTP inputs are actually required, not just starred', () => {
    expect(read('app/login/page.tsx')).toMatch(/id="otp-code"[^>]*\brequired\b/);
    expect(read('app/register/page.tsx')).toMatch(/id="otp"[^>]*\brequired\b/);
  });
});
