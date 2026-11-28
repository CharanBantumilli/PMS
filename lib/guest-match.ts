/**
 * Duplicate guest detection, shared by the API routes (server) and the booking form (browser).
 * Pure functions only — no database access, so this file is safe to import from client components.
 */

export type GuestMatchInput = {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  idType?: string | null;
  idNumber?: string | null;
};

export type GuestMatchCandidate = GuestMatchInput & { id: string };

export type DuplicateMatch = {
  guest: GuestMatchCandidate;
  matchedOn: 'email' | 'phone' | 'id' | 'name';
};

export const DUPLICATE_LABELS: Record<DuplicateMatch['matchedOn'], string> = {
  email: 'email address',
  phone: 'phone number',
  id: 'ID number',
  name: 'name',
};

export function digitsOnly(v?: string | null) {
  return (v || '').replace(/\D/g, '');
}

export function normalizeIdNumber(v?: string | null) {
  return (v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function lower(v?: string | null) {
  return (v || '').trim().toLowerCase();
}

/**
 * Finds the first candidate that is the same person as `input`.
 *
 * Strong signals (email / phone / ID number) are checked first — a name collision with
 * different contact details is treated as a different person. When no contact details
 * are available on either side, a matching first + last name is considered a duplicate.
 */
export function matchDuplicateGuest(
  candidates: GuestMatchCandidate[],
  input: GuestMatchInput
): DuplicateMatch | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const email = lower(input.email);
  const phone = digitsOnly(input.phone);
  const idType = input.idType || '';
  const idNumber = normalizeIdNumber(input.idNumber);
  const firstName = lower(input.firstName);
  const lastName = lower(input.lastName);

  for (const g of candidates) {
    if (email && lower(g.email) === email) return { guest: g, matchedOn: 'email' };
    if (phone && digitsOnly(g.phone) === phone) return { guest: g, matchedOn: 'phone' };
    if (idType && idNumber && g.idType === idType && normalizeIdNumber(g.idNumber) === idNumber) {
      return { guest: g, matchedOn: 'id' };
    }
  }

  if (!firstName || !lastName) return null;
  for (const g of candidates) {
    if (lower(g.firstName) !== firstName || lower(g.lastName) !== lastName) continue;
    // Different contact details on both sides → two people who share a name.
    if (email && g.email && lower(g.email) !== email) continue;
    if (phone && g.phone && digitsOnly(g.phone) !== phone) continue;
    return { guest: g, matchedOn: 'name' };
  }

  return null;
}
