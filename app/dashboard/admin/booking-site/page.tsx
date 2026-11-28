import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { CatalogManager } from '@/components/booking-site/catalog-manager';

export const dynamic = 'force-dynamic';

/**
 * What customers see on the public booking website: surf lesson products and
 * camp packages. Edits go live immediately for new quotes; existing bookings
 * keep the prices and inclusions captured at booking time.
 */
export default async function BookingSitePage() {
  const session = await auth();
  const orgId = session!.user.organizationId!;
  const isOwner = (session!.user.role as string) === 'OWNER';

  const [products, packages, dorms] = await Promise.all([
    prisma.surfProduct.findMany({
      where: { organizationId: orgId },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { bookingItems: true } } },
    }),
    prisma.package.findMany({
      where: { organizationId: orgId },
      orderBy: [{ isActive: 'desc' }, { basePrice: 'asc' }],
      include: {
        _count: { select: { bookingItems: true } },
        dormRoom: { select: { id: true, name: true } },
      },
    }),
    prisma.dormRoom.findMany({
      where: { organizationId: orgId, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, totalBeds: true },
    }),
  ]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Booking Site</h1>
        <p className="text-sm text-slate-600">
          Manage what customers can book on your website — surf sessions and camp packages. Changes apply to new bookings; existing reservations keep their original prices. Only the owner can modify the catalog.
        </p>
      </div>

      <CatalogManager
        canEdit={isOwner}
        products={products.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          level: p.level,
          pricePerSession: Number(p.pricePerSession),
          maxGroupSize: p.maxGroupSize,
          isActive: p.isActive,
          _count: p._count,
        }))}
        packages={packages.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          basePrice: Number(p.basePrice),
          bedNightsIncluded: p.bedNightsIncluded,
          surfSessionsIncluded: p.surfSessionsIncluded,
          maxGuests: p.maxGuests,
          dormRoomId: p.dormRoomId,
          isActive: p.isActive,
          dormRoom: p.dormRoom,
          _count: p._count,
        }))}
        dorms={dorms}
      />
    </div>
  );
}
