import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';

const patchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(300).optional().nullable(),
  level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'ALL_LEVELS']).optional(),
  pricePerSession: z.number().min(0).max(1000000).optional(),
  maxGroupSize: z.number().int().min(1).max(50).optional().nullable(),
  isActive: z.boolean().optional(),
});

async function findItem(orgId: string, id: string) {
  return prisma.surfProduct.findFirst({
    where: { id, organizationId: orgId },
    include: { _count: { select: { bookingItems: true } } },
  });
}

/** Update a surf lesson product. Price changes affect future quotes only —
 * existing bookings keep the price captured on their line items. */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER'])) return jsonError('Only the owner can modify the website catalog', 403);

  const item = await findItem(ctx.organizationId, params.id);
  if (!item) return jsonError('Not found', 404);

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || 'Invalid input', 400);
  const d = parsed.data;

  const data: Record<string, unknown> = {};
  if (d.name !== undefined) data.name = d.name;
  if (d.description !== undefined) data.description = d.description || null;
  if (d.level !== undefined) data.level = d.level;
  if (d.pricePerSession !== undefined) data.pricePerSession = d.pricePerSession;
  if (d.maxGroupSize !== undefined) data.maxGroupSize = d.maxGroupSize;
  if (d.isActive !== undefined) data.isActive = d.isActive;
  if (Object.keys(data).length === 0) return jsonError('Nothing to update', 400);

  const updated = await prisma.surfProduct.update({ where: { id: item.id }, data });

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'UPDATE',
    entity: 'SurfProduct',
    entityId: item.id,
    description: `Updated surf lesson ${updated.name}${d.pricePerSession !== undefined ? ` — price ${Number(updated.pricePerSession)}` : ''}${d.isActive !== undefined ? (d.isActive ? ' (shown on website)' : ' (hidden from website)') : ''}`,
  });

  return jsonOk(updated);
}

/** Remove a surf lesson. Products already referenced by bookings are hidden
 * from the website instead of deleted, so booking history stays intact. */
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER'])) return jsonError('Only the owner can modify the website catalog', 403);

  const item = await findItem(ctx.organizationId, params.id);
  if (!item) return jsonError('Not found', 404);

  if (item._count.bookingItems > 0) {
    if (!item.isActive) return jsonError('Already hidden', 400);
    await prisma.surfProduct.update({ where: { id: item.id }, data: { isActive: false } });
    await logActivity({
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'SurfProduct',
      entityId: item.id,
      description: `Hid surf lesson ${item.name} from website (${item._count.bookingItems} existing booking(s))`,
    });
    return jsonOk({ hidden: true, id: item.id, bookingCount: item._count.bookingItems });
  }

  await prisma.surfProduct.delete({ where: { id: item.id } });
  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'DELETE',
    entity: 'SurfProduct',
    entityId: item.id,
    description: `Deleted surf lesson ${item.name}`,
  });
  return jsonOk({ deleted: true, id: item.id });
}
