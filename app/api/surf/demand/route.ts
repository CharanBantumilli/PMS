import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk } from '@/lib/api';

/**
 * Surf session demand: confirmed/paid bookings with SURF_SESSION line items
 * that still have unallocated sessions (fulfilledQty < quantity). This is the
 * instructor's worklist.
 */
export async function GET(_req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER', 'ADMIN', 'MANAGER', 'SURF_INSTRUCTOR'])) return jsonError('Forbidden', 403);

  const items = await prisma.bookingItem.findMany({
    where: {
      type: 'SURF_SESSION',
      fulfilledQty: { lt: prisma.bookingItem.fields.quantity },
      booking: {
        organizationId: ctx.organizationId,
        deletedAt: null,
        status: { in: ['CONFIRMED', 'CHECKED_IN', 'PENDING'] },
      },
    },
    include: {
      booking: {
        select: {
          id: true,
          confirmationCode: true,
          status: true,
          arrivalDate: true,
          departureDate: true,
          guest: { select: { id: true, firstName: true, lastName: true, phone: true } },
        },
      },
      surfProduct: { select: { name: true, level: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: 300,
  });

  return jsonOk(
    items.map((i) => ({
      bookingItemId: i.id,
      bookingId: i.booking.id,
      confirmationCode: i.booking.confirmationCode,
      status: i.booking.status,
      arrivalDate: i.booking.arrivalDate,
      departureDate: i.booking.departureDate,
      guest: i.booking.guest,
      description: i.description,
      level: (i.metadata as any)?.level ?? i.surfProduct?.level ?? null,
      product: i.surfProduct?.name ?? null,
      remaining: i.quantity - i.fulfilledQty,
      total: i.quantity,
    }))
  );
}
