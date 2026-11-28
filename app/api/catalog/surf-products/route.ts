import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';

/** List surf lesson products sold on the booking website (includes hidden ones). */
export async function GET() {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  const items = await prisma.surfProduct.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    include: { _count: { select: { bookingItems: true } } },
  });
  return jsonOk(items);
}

const createSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(300).optional().nullable(),
  level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'ALL_LEVELS']).optional(),
  pricePerSession: z.number().min(0).max(1000000),
  maxGroupSize: z.number().int().min(1).max(50).optional().nullable(),
  isActive: z.boolean().optional(),
});

/** Create a surf lesson product for the website catalog. */
export async function POST(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER'])) return jsonError('Only the owner can modify the website catalog', 403);

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || 'Invalid input', 400);
  const d = parsed.data;

  const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { currency: true } });

  const item = await prisma.surfProduct.create({
    data: {
      organizationId: ctx.organizationId,
      name: d.name,
      description: d.description || null,
      level: d.level || 'ALL_LEVELS',
      pricePerSession: d.pricePerSession,
      currency: org?.currency || 'INR',
      maxGroupSize: d.maxGroupSize || null,
      isActive: d.isActive ?? true,
    },
  });

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'CREATE',
    entity: 'SurfProduct',
    entityId: item.id,
    description: `Created surf lesson ${item.name} (${Number(item.pricePerSession)})`,
  });

  return jsonOk(item, 201);
}
