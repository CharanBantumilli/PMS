import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { SurfBoard } from '@/components/surf/surf-board';

export default async function SurfSessionsPage() {
  const session = await auth();
  const orgId = session!.user.organizationId!;
  const role = (session!.user as any).role as string;

  const sessions = await prisma.surfSession.findMany({
    where: { organizationId: orgId },
    include: {
      instructor: { select: { name: true } },
      allocations: {
        include: {
          guest: { select: { firstName: true, lastName: true } },
          booking: { select: { confirmationCode: true } },
        },
      },
    },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    take: 300,
  });

  const demandItems = await prisma.bookingItem.findMany({
    where: {
      type: 'SURF_SESSION',
      fulfilledQty: { lt: prisma.bookingItem.fields.quantity },
      booking: { organizationId: orgId, deletedAt: null, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } },
    },
    include: {
      booking: {
        select: {
          id: true,
          confirmationCode: true,
          arrivalDate: true,
          departureDate: true,
          guest: { select: { firstName: true, lastName: true, phone: true } },
        },
      },
      surfProduct: { select: { name: true, level: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: 300,
  });

  const canManage = ['OWNER', 'ADMIN', 'MANAGER', 'SURF_INSTRUCTOR'].includes(role);
  const canAllocate = ['OWNER', 'ADMIN', 'MANAGER', 'SURF_INSTRUCTOR'].includes(role);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Surf Sessions</h1>
        <p className="text-sm text-slate-600">Schedule booked surf lessons into concrete session slots and notify guests.</p>
      </div>
      <SurfBoard
        canManage={canManage}
        canAllocate={canAllocate}
        sessions={sessions.map((s) => ({
          id: s.id,
          title: s.title,
          date: s.date.toISOString(),
          startTime: s.startTime,
          endTime: s.endTime,
          level: s.level,
          maxCapacity: s.maxCapacity,
          bookedCount: s.bookedCount,
          status: s.status,
          location: s.location,
          instructor: s.instructor,
          allocations: s.allocations.map((a) => ({
            id: a.id,
            guest: a.guest,
            booking: a.booking,
          })),
        }))}
        demand={demandItems.map((i) => ({
          bookingItemId: i.id,
          bookingId: i.booking.id,
          confirmationCode: i.booking.confirmationCode,
          guest: i.booking.guest,
          product: i.surfProduct?.name ?? null,
          level: (i.metadata as any)?.level ?? i.surfProduct?.level ?? null,
          remaining: i.quantity - i.fulfilledQty,
          total: i.quantity,
          arrivalDate: i.booking.arrivalDate.toISOString(),
          departureDate: i.booking.departureDate.toISOString(),
        }))}
      />
    </div>
  );
}
