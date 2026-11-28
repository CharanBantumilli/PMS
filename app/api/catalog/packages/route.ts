import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';
import { packageSchema } from '@/lib/validators';

/** List camp packages sold on the booking website (includes hidden ones). */
export async function GET() {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  const items = await prisma.package.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ isActive: 'desc' }, { basePrice: 'asc' }],
    include: {
      _count: { select: { bookingItems: true } },
      dormRoom: { select: { id: true, name: true } },
    },
  });
  return jsonOk(items);
}

/** Create a camp package for the website catalog. */
export async function POST(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER'])) return jsonError('Only the owner can modify the website catalog', 403);

  const body = await req.json().catch(() => null);
  const parsed = packageSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || 'Invalid input', 400);
  const d = parsed.data;

  // The dorm must belong to this org (it reserves beds for package stays)
  if (d.dormRoomId) {
    const dorm = await prisma.dormRoom.findFirst({
      where: { id: d.dormRoomId, organizationId: ctx.organizationId, isActive: true },
      select: { id: true },
    });
    if (!dorm) return jsonError('Selected dorm not found', 404);
  }
  if (d.bedNightsIncluded > 0 && !d.dormRoomId) {
    return jsonError('Select a dorm for packages that include bed-nights', 400);
  }

  const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { currency: true } });

  const item = await prisma.package.create({
    data: {
      organizationId: ctx.organizationId,
      name: d.name,
      description: d.description || null,
      basePrice: d.basePrice,
      currency: org?.currency || 'INR',
      bedNightsIncluded: d.bedNightsIncluded,
      surfSessionsIncluded: d.surfSessionsIncluded,
      dormRoomId: d.dormRoomId || null,
      maxGuests: d.maxGuests,
      isActive: d.isActive ?? true,
    },
    include: { dormRoom: { select: { id: true, name: true } } },
  });

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'CREATE',
    entity: 'Package',
    entityId: item.id,
    description: `Created package ${item.name} (${Number(item.basePrice)})`,
  });

  return jsonOk(item, 201);
}
