import { prisma } from '@/lib/prisma';
import { matchDuplicateGuest, digitsOnly, type DuplicateMatch, type GuestMatchInput } from '@/lib/guest-match';

const CANDIDATE_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  idType: true,
  idNumber: true,
};

/**
 * Loads the plausible matches for a guest (by email, phone, name and ID type) and
 * returns the one that is actually the same person — or null when it is a new guest.
 */
export async function findDuplicateGuest(
  organizationId: string,
  input: GuestMatchInput,
  excludeId?: string
): Promise<DuplicateMatch | null> {
  const scope: any = { organizationId, deletedAt: null };
  if (excludeId) scope.id = { not: excludeId };

  const OR: any[] = [];
  if (input.email) OR.push({ email: { equals: input.email, mode: 'insensitive' } });
  if (input.phone) {
    OR.push({ phone: input.phone });
    const digits = digitsOnly(input.phone);
    if (digits.length >= 6) OR.push({ phone: { contains: digits } });
  }
  if (input.firstName && input.lastName) {
    OR.push({
      firstName: { equals: input.firstName, mode: 'insensitive' },
      lastName: { equals: input.lastName, mode: 'insensitive' },
    });
  }

  const rows = OR.length
    ? await prisma.guest.findMany({ where: { ...scope, OR }, select: CANDIDATE_SELECT, take: 100 })
    : [];
  const candidates: any[] = Array.isArray(rows) ? rows : [];

  if (input.idType && input.idNumber) {
    const seen = new Set(candidates.map((c) => c.id));
    const byIdType = await prisma.guest.findMany({
      where: { ...scope, idType: input.idType },
      select: CANDIDATE_SELECT,
      take: 200,
    });
    if (Array.isArray(byIdType)) {
      for (const row of byIdType) if (!seen.has(row.id)) candidates.push(row);
    }
  }

  return matchDuplicateGuest(candidates, input);
}
