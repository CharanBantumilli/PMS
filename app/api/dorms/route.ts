import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';

/** List dorms with their beds and availability for an optional date range. */
export async function GET(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);

  const sp = new URL(req.url).searchParams;
  const from = sp.get('from');
  const to = sp.get('to');

  const dorms = await prisma.dormRoom.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { name: 'asc' },
    include: {
      beds: {
        orderBy: { bedLabel: 'asc' },
        include: {
          allocations: {
            where: from && to
              ? {
                  status: { in: ['RESERVED', 'CHECKED_IN'] },
                  checkInDate: { lt: new Date(to) },
                  checkOutDate: { gt: new Date(from) },
                }
              : { status: { in: ['RESERVED', 'CHECKED_IN'] } },
            include: { booking: { select: { confirmationCode: true } }, guest: { select: { firstName: true, lastName: true } } },
          },
        },
      },
    },
  });

  return jsonOk(dorms);
}

const createSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(300).optional(),
  bedType: z.enum(['SINGLE', 'DOUBLE', 'QUEEN', 'KING', 'TWIN', 'BUNK', 'SOFA_BED', 'NONE']).optional(),
  nightlyPrice: z.number().min(0),
  totalBeds: z.number().int().min(1).max(100),
  propertyId: z.string().optional(),
});

/** Create a dorm room and auto-generate its numbered beds. */
export async function POST(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER', 'ADMIN', 'MANAGER'])) return jsonError('Forbidden', 403);

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || 'Invalid input', 400);
  const d = parsed.data;

  let propertyId = d.propertyId || null;
  if (!propertyId) {
    const p = await prisma.property.findFirst({
      where: { organizationId: ctx.organizationId, isActive: true, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    propertyId = p?.id || null;
  }

  const dorm = await prisma.dormRoom.create({
    data: {
      organizationId: ctx.organizationId,
      propertyId,
      name: d.name,
      description: d.description,
      bedType: (d.bedType as any) || 'SINGLE',
      nightlyPrice: d.nightlyPrice,
      totalBeds: d.totalBeds,
      beds: {
        create: Array.from({ length: d.totalBeds }, (_, i) => ({
          organizationId: ctx.organizationId,
          bedLabel: String(i + 1),
        })),
      },
    },
    include: { beds: true },
  });

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'CREATE',
    entity: 'DormRoom',
    entityId: dorm.id,
    description: `Created dorm ${dorm.name} with ${d.totalBeds} bed(s)`,
  });

  return jsonOk(dorm, 201);
}
