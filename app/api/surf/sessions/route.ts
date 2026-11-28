import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';

/** List surf session slots (with allocation counts). Optional date filter. */
export async function GET(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  const sp = new URL(req.url).searchParams;
  const where: any = { organizationId: ctx.organizationId };
  if (sp.get('from')) where.date = { gte: new Date(sp.get('from')!) };
  if (sp.get('to')) where.date = { ...(where.date || {}), lte: new Date(sp.get('to')!) };

  const sessions = await prisma.surfSession.findMany({
    where,
    include: {
      instructor: { select: { id: true, name: true } },
      allocations: {
        include: { guest: { select: { firstName: true, lastName: true } }, booking: { select: { confirmationCode: true } } },
      },
    },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    take: 300,
  });
  return jsonOk(sessions);
}

const createSchema = z.object({
  title: z.string().min(1).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().min(1).max(8),
  endTime: z.string().min(1).max(8),
  level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'ALL_LEVELS']).optional(),
  instructorId: z.string().optional(),
  maxCapacity: z.number().int().min(1).max(20).optional(),
  location: z.string().max(120).optional(),
});

/** Create a surf session slot (instructor/admin). */
export async function POST(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER', 'ADMIN', 'MANAGER', 'SURF_INSTRUCTOR'])) return jsonError('Forbidden', 403);

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || 'Invalid input', 400);
  const d = parsed.data;

  // Default instructor to the acting user if they are a surf instructor and none given
  let instructorId = d.instructorId || null;
  if (!instructorId && ctx.role === 'SURF_INSTRUCTOR') instructorId = ctx.userId;

  if (instructorId) {
    const instructor = await prisma.user.findFirst({
      where: { id: instructorId, organizationId: ctx.organizationId },
      select: { id: true },
    });
    if (!instructor) return jsonError('Instructor not found', 404);
  }

  const session = await prisma.surfSession.create({
    data: {
      organizationId: ctx.organizationId,
      title: d.title,
      date: new Date(d.date),
      startTime: d.startTime,
      endTime: d.endTime,
      level: (d.level as any) || 'ALL_LEVELS',
      instructorId,
      maxCapacity: d.maxCapacity ?? 6,
      location: d.location,
    },
  });

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'CREATE',
    entity: 'SurfSession',
    entityId: session.id,
    description: `Created surf session ${session.title} on ${d.date} ${d.startTime}`,
  });

  return jsonOk(session, 201);
}
