import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { localDateISO } from '@/lib/utils';
import { sweepEndedStays } from '@/lib/auto-checkout';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Plus, BedDouble, Tag } from 'lucide-react';
import Link from 'next/link';
import { UnitsBoard } from '@/components/units/units-board';

export default async function UnitsPage({ searchParams }: { searchParams: { propertyId?: string; unitId?: string } }) {
  const session = await auth();
  const orgId = session!.user.organizationId!;
  // Rooms held by ended stays are released, and no-shows are canceled, before the board is drawn
  await sweepEndedStays({ organizationId: orgId, userId: session!.user.id }).catch(() => {});
  const highlightUnitId = searchParams.unitId;
  let propertyId = searchParams.propertyId;

  // A deep link can point straight at one room (?unitId=…) — filter to its property so it is visible.
  if (!propertyId && highlightUnitId) {
    const target = await prisma.unit.findUnique({ where: { id: highlightUnitId }, select: { propertyId: true } }).catch(() => null);
    if (target) propertyId = target.propertyId;
  }

  const where: any = { organizationId: orgId, isActive: true };
  if (propertyId) where.propertyId = propertyId;

  const [units, properties, unitTypes, org, stays] = await Promise.all([
    prisma.unit.findMany({
      where,
      include: { property: true, unitType: true },
      orderBy: [{ property: { name: 'asc' } }, { number: 'asc' }],
    }),
    prisma.property.findMany({ where: { organizationId: orgId, isActive: true }, orderBy: { name: 'asc' } }),
    prisma.unitTypeDefinition.findMany({ where: { organizationId: orgId }, orderBy: { name: 'asc' } }),
    prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true } }),
    // Bookings that cover today (arriving, in house or still pending) — drive the live card status
    prisma.booking.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        unitId: { not: null },
        status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
        arrivalDate: { lte: new Date() },
        departureDate: { gt: new Date() },
      },
      select: {
        unitId: true,
        status: true,
        arrivalDate: true,
        confirmationCode: true,
        guest: { select: { firstName: true, lastName: true } },
      },
      orderBy: { arrivalDate: 'asc' },
    }),
  ]);

  const today = localDateISO();
  const stayByUnit: Record<string, { status: string; arrivalDate: string; isToday: boolean; guestName: string }> = {};
  for (const b of stays) {
    const key = b.unitId as string;
    if (!key) continue;
    if (stayByUnit[key]?.status === 'CHECKED_IN') continue;
    const arrivalDate = localDateISO(b.arrivalDate);
    stayByUnit[key] = {
      status: b.status,
      arrivalDate,
      isToday: arrivalDate <= today,
      guestName: `${b.guest.firstName} ${b.guest.lastName}`,
    };
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Units &amp; Rooms</h1>
          <p className="text-sm text-slate-600">Visual room board with live housekeeping and maintenance status.</p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline"><Link href="/dashboard/properties/units/types"><Tag className="h-4 w-4" /> Unit types</Link></Button>
          <Button asChild><Link href="/dashboard/properties/units/new"><Plus className="h-4 w-4" /> New unit</Link></Button>
        </div>
      </div>

      {properties.length === 0 ? (
        <Card><CardContent className="py-16 text-center">
          <BedDouble className="mx-auto h-12 w-12 text-slate-300" />
          <h2 className="mt-4 text-lg font-semibold text-slate-900">No properties yet</h2>
          <p className="mt-1 text-sm text-slate-600">Create a property before adding units.</p>
          <Button asChild className="mt-4"><Link href="/dashboard/properties/new">Create property</Link></Button>
        </CardContent></Card>
      ) : (
        <UnitsBoard
          units={units.map((u) => ({
            id: u.id,
            number: u.number,
            name: u.name,
            status: u.status,
            floor: u.floor,
            notes: u.notes,
            propertyId: u.propertyId,
            propertyName: u.property.name,
            unitType: u.unitType ? { id: u.unitType.id, name: u.unitType.name } : null,
          }))}
          properties={properties.map((p) => ({ id: p.id, name: p.name }))}
          unitTypes={unitTypes.map((t) => ({ id: t.id, name: t.name }))}
          activePropertyId={propertyId}
          highlightUnitId={highlightUnitId}
          stays={stayByUnit}
          currency={org?.currency || 'INR'}
        />
      )}
    </div>
  );
}
