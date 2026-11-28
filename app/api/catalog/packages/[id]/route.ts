import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';
import { packageSchema } from '@/lib/validators';

async function findItem(orgId: string, id: string) {
  return prisma.package.findFirst({
    where: { id, organizationId: orgId },
    include: { _count: { select: { bookingItems: true } } },
  });
}

/** Update a camp package. Price/inclusion changes affect future quotes only —
 * existing bookings keep the lines captured at booking time. */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER'])) return jsonError('Only the owner can modify the website catalog', 403);

  const item = await findItem(ctx.organizationId, params.id);
  if (!item) return jsonError('Not found', 404);

  const body = await req.json().catch(() => null);
  const parsed = packageSchema.partial().safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || 'Invalid input', 400);
  const d = parsed.data;

  // Re-validate the merged result: bed-nights still need a dorm
  const merged = {
    bedNightsIncluded: d.bedNightsIncluded ?? item.bedNightsIncluded,
    dormRoomId: d.dormRoomId !== undefined ? d.dormRoomId : item.dormRoomId,
  };
  if (d.dormRoomId) {
    const dorm = await prisma.dormRoom.findFirst({
      where: { id: d.dormRoomId, organizationId: ctx.organizationId, isActive: true },
      select: { id: true },
    });
    if (!dorm) return jsonError('Selected dorm not found', 404);
  }
  if (merged.bedNightsIncluded > 0 && !merged.dormRoomId) {
    return jsonError('Packages that include bed-nights need a dorm', 400);
  }

  const data: Record<string, unknown> = {};
  if (d.name !== undefined) data.name = d.name;
  if (d.description !== undefined) data.description = d.description || null;
  if (d.basePrice !== undefined) data.basePrice = d.basePrice;
  if (d.bedNightsIncluded !== undefined) data.bedNightsIncluded = d.bedNightsIncluded;
  if (d.surfSessionsIncluded !== undefined) data.surfSessionsIncluded = d.surfSessionsIncluded;
  if (d.dormRoomId !== undefined) data.dormRoomId = d.dormRoomId || null;
  if (d.maxGuests !== undefined) data.maxGuests = d.maxGuests;
  if (d.isActive !== undefined) data.isActive = d.isActive;
  if (Object.keys(data).length === 0) return jsonError('Nothing to update', 400);

  const updated = await prisma.package.update({
    where: { id: item.id },
    data,
    include: { dormRoom: { select: { id: true, name: true } } },
  });

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'UPDATE',
    entity: 'Package',
    entityId: item.id,
    description: `Updated package ${updated.name}${d.basePrice !== undefined ? ` — price ${Number(updated.basePrice)}` : ''}${d.isActive !== undefined ? (d.isActive ? ' (shown on website)' : ' (hidden from website)') : ''}`,
  });

  return jsonOk(updated);
}

/** Remove a package. Packages already referenced by bookings are hidden from
 * the website instead of deleted, so booking history stays intact. */
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER'])) return jsonError('Only the owner can modify the website catalog', 403);

  const item = await findItem(ctx.organizationId, params.id);
  if (!item) return jsonError('Not found', 404);

  if (item._count.bookingItems > 0) {
    if (!item.isActive) return jsonError('Already hidden', 400);
    await prisma.package.update({ where: { id: item.id }, data: { isActive: false } });
    await logActivity({
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Package',
      entityId: item.id,
      description: `Hid package ${item.name} from website (${item._count.bookingItems} existing booking(s))`,
    });
    return jsonOk({ hidden: true, id: item.id, bookingCount: item._count.bookingItems });
  }

  await prisma.package.delete({ where: { id: item.id } });
  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'DELETE',
    entity: 'Package',
    entityId: item.id,
    description: `Deleted package ${item.name}`,
  });
  return jsonOk({ deleted: true, id: item.id });
}
