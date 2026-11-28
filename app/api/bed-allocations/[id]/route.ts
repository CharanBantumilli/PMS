import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';

/** Release/cancel a bed allocation. */
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER', 'ADMIN', 'MANAGER', 'RECEPTIONIST'])) return jsonError('Forbidden', 403);

  const alloc = await prisma.bedAllocation.findFirst({
    where: { id: params.id, organizationId: ctx.organizationId },
    include: { bed: { select: { dormRoomId: true } } },
  });
  if (!alloc) return jsonError('Allocation not found', 404);

  await prisma.$transaction(async (tx) => {
    await tx.bedAllocation.update({ where: { id: alloc.id }, data: { status: 'RELEASED', releasedAt: new Date() } });
    // Decrement the single BED_NIGHT line this allocation fulfilled (bookings can
    // have multiple BED_NIGHT lines — package beds + extra paid beds).
    const bedItems = await tx.bookingItem.findMany({
      where: { bookingId: alloc.bookingId, type: 'BED_NIGHT', fulfilledQty: { gt: 0 } },
      orderBy: { createdAt: 'asc' },
    });
    const target = bedItems.find((i) => i.refDormRoomId === alloc.bed.dormRoomId) || bedItems[0];
    if (target) {
      await tx.bookingItem.update({
        where: { id: target.id },
        data: { fulfilledQty: { decrement: 1 } },
      });
    }
  });

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'UPDATE',
    entity: 'BedAllocation',
    entityId: alloc.id,
    description: 'Released bed allocation',
  });

  return jsonOk({ ok: true });
}
