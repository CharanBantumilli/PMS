import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';

/** Cancel a surf session allocation and free the slot + demand. */
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER', 'ADMIN', 'MANAGER', 'SURF_INSTRUCTOR'])) return jsonError('Forbidden', 403);

  const alloc = await prisma.surfSessionAllocation.findFirst({
    where: { id: params.id, organizationId: ctx.organizationId },
    include: { surfSession: true },
  });
  if (!alloc) return jsonError('Allocation not found', 404);

  await prisma.$transaction(async (tx) => {
    await tx.surfSessionAllocation.update({
      where: { id: alloc.id },
      data: { status: 'CANCELED', canceledAt: new Date() },
    });
    if (alloc.bookingItemId) {
      await tx.bookingItem.updateMany({
        where: { id: alloc.bookingItemId, fulfilledQty: { gt: 0 } },
        data: { fulfilledQty: { decrement: 1 } },
      });
    }
    const newCount = Math.max(0, alloc.surfSession.bookedCount - 1);
    await tx.surfSession.update({
      where: { id: alloc.surfSessionId },
      data: { bookedCount: newCount, ...(newCount < alloc.surfSession.maxCapacity ? { status: 'SCHEDULED' } : {}) },
    });
  });

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'UPDATE',
    entity: 'SurfSessionAllocation',
    entityId: alloc.id,
    description: 'Canceled surf session allocation',
  });

  return jsonOk({ ok: true });
}
