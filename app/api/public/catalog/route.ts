import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOrgBySlug, getDormAvailability, nightsBetween } from '@/lib/public-booking';
import { publicError, publicOk, handleOptions } from '@/lib/public-api';

export async function OPTIONS() {
  return handleOptions();
}

/** Bookable catalog (dorms, surf lesson products, packages) for a date range. */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const org = await resolveOrgBySlug(sp.get('org') || '');
  if (!org) return publicError('Unknown booking site', 404);

  const from = sp.get('from');
  const to = sp.get('to');
  const hasRange = !!(from && to && nightsBetween(from, to) >= 1);
  const nights = hasRange ? nightsBetween(from!, to!) : 1;

  const [dorms, surfProducts, packages] = await Promise.all([
    prisma.dormRoom.findMany({
      where: { organizationId: org.id, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, description: true, bedType: true, nightlyPrice: true, currency: true, totalBeds: true },
    }),
    prisma.surfProduct.findMany({
      where: { organizationId: org.id, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, description: true, level: true, pricePerSession: true, currency: true },
    }),
    prisma.package.findMany({
      where: { organizationId: org.id, isActive: true },
      orderBy: { basePrice: 'asc' },
      select: {
        id: true, name: true, description: true, basePrice: true, currency: true,
        bedNightsIncluded: true, surfSessionsIncluded: true, maxGuests: true,
      },
    }),
  ]);

  // Live bed availability for the requested range (or the next night if no range)
  const dormsWithAvailability = await Promise.all(
    dorms.map(async (d) => {
      let availableBeds = d.totalBeds;
      if (hasRange) {
        try {
          const avail = await getDormAvailability({
            organizationId: org.id,
            dormRoomId: d.id,
            arrivalDate: from!,
            departureDate: to!,
          });
          availableBeds = avail.availableBeds;
        } catch {
          availableBeds = 0;
        }
      }
      return {
        id: d.id,
        name: d.name,
        description: d.description,
        bedType: d.bedType,
        nightlyPrice: Number(d.nightlyPrice),
        totalBeds: d.totalBeds,
        availableBeds,
        currency: d.currency,
      };
    })
  );

  return publicOk({
    currency: org.currency,
    nights,
    dorms: dormsWithAvailability,
    surfProducts: surfProducts.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      level: s.level,
      pricePerSession: Number(s.pricePerSession),
      currency: s.currency,
    })),
    packages: packages.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      basePrice: Number(p.basePrice),
      bedNightsIncluded: p.bedNightsIncluded,
      surfSessionsIncluded: p.surfSessionsIncluded,
      maxGuests: p.maxGuests,
      currency: p.currency,
    })),
  });
}
