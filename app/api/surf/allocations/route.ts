import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';
import { sendWhatsAppTemplate } from '@/lib/whatsapp';
import { resolveTemplateName, buildSurfSessionAllocatedComponents } from '@/lib/whatsapp-templates';

function fmtDate(d: Date | string) {
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** List surf allocations. */
export async function GET(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  const sp = new URL(req.url).searchParams;
  const where: any = { organizationId: ctx.organizationId };
  if (sp.get('bookingId')) where.bookingId = sp.get('bookingId');
  const allocations = await prisma.surfSessionAllocation.findMany({
    where,
    include: {
      surfSession: { include: { instructor: { select: { name: true } } } },
      booking: { select: { id: true, confirmationCode: true } },
      guest: { select: { firstName: true, lastName: true, phone: true } },
    },
    orderBy: { allocatedAt: 'desc' },
    take: 300,
  });
  return jsonOk(allocations);
}

const createSchema = z.object({
  surfSessionId: z.string().min(1),
  bookingId: z.string().min(1),
  bookingItemId: z.string().optional(),
  guestId: z.string().optional(),
});

/** Allocate a booked surf session to a concrete session slot (instructor flow). */
export async function POST(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER', 'ADMIN', 'MANAGER', 'SURF_INSTRUCTOR'])) return jsonError('Forbidden', 403);

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || 'Invalid input', 400);
  const d = parsed.data;

  const session = await prisma.surfSession.findFirst({
    where: { id: d.surfSessionId, organizationId: ctx.organizationId },
  });
  if (!session) return jsonError('Session not found', 404);
  if (session.status === 'CANCELED') return jsonError('Session is canceled', 400);

  const booking = await prisma.booking.findFirst({
    where: { id: d.bookingId, organizationId: ctx.organizationId, deletedAt: null },
    include: { guest: true },
  });
  if (!booking) return jsonError('Booking not found', 404);
  const guestId = d.guestId || booking.guestId;
  if (!guestId) return jsonError('Booking has no guest', 400);

  // Resolve the surf demand item. With multiple SURF_SESSION lines (e.g. a
  // package's included sessions + extra paid lessons), prefer the line whose
  // level matches the session so demand stays accurate per level.
  let item = null as any;
  if (d.bookingItemId) {
    item = await prisma.bookingItem.findFirst({ where: { id: d.bookingItemId, bookingId: booking.id, type: 'SURF_SESSION' } });
    if (!item) return jsonError('Surf item not found for this booking', 404);
  } else {
    const open = await prisma.bookingItem.findMany({
      where: { bookingId: booking.id, type: 'SURF_SESSION', fulfilledQty: { lt: prisma.bookingItem.fields.quantity } },
      orderBy: { createdAt: 'asc' },
    });
    item = open.find((i) => (i.metadata as any)?.level === session.level) || open[0] || null;
  }
  if (!item) return jsonError('No remaining surf sessions to allocate for this booking', 400);
  if (item.fulfilledQty >= item.quantity) return jsonError('All surf sessions for this item are already allocated', 400);

  const allocation = await prisma.$transaction(async (tx) => {
    // Re-check capacity inside the transaction to avoid two instructors
    // double-booking the last slot concurrently.
    const allocatedCount = await tx.surfSessionAllocation.count({
      where: { surfSessionId: session.id, status: { in: ['ALLOCATED'] } },
    });
    if (allocatedCount >= session.maxCapacity) throw new Error('SESSION_FULL');

    const alloc = await tx.surfSessionAllocation.create({
      data: {
        organizationId: ctx.organizationId,
        surfSessionId: session.id,
        bookingId: booking.id,
        bookingItemId: item.id,
        guestId,
        status: 'ALLOCATED',
        allocatedById: ctx.userId,
      },
    });
    await tx.bookingItem.update({ where: { id: item.id }, data: { fulfilledQty: { increment: 1 } } });
    const newCount = allocatedCount + 1;
    await tx.surfSession.update({
      where: { id: session.id },
      data: { bookedCount: newCount, ...(newCount >= session.maxCapacity ? { status: 'FULL' } : {}) },
    });
    return alloc;
  }).catch((e: any) => {
    if (e?.message === 'SESSION_FULL') return null;
    throw e;
  });
  if (!allocation) return jsonError('This session is full', 409);

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'UPDATE',
    entity: 'SurfSessionAllocation',
    entityId: allocation.id,
    description: `Allocated ${booking.confirmationCode} to surf session ${session.title} (${fmtDate(session.date)} ${session.startTime})`,
  });

  // WhatsApp to customer (best-effort)
  const phone = booking.guest?.phone;
  if (phone) {
    try {
      const cfg = await prisma.integrationConfig.findUnique({
        where: { organizationId_type: { organizationId: ctx.organizationId, type: 'WHATSAPP' } },
        select: { isEnabled: true, config: true },
      });
      if (cfg?.isEnabled) {
        const config = cfg.config as any;
        const instructor = session.instructorId
          ? await prisma.user.findUnique({ where: { id: session.instructorId }, select: { name: true } })
          : null;
        await sendWhatsAppTemplate({
          organizationId: ctx.organizationId,
          to: phone,
          templateName: resolveTemplateName(config, 'templateSurfSessionAllocated'),
          components: buildSurfSessionAllocatedComponents({
            firstName: booking.guest?.firstName || 'there',
            confirmationCode: booking.confirmationCode,
            level: session.level,
            date: fmtDate(session.date),
            startTime: session.startTime,
            endTime: session.endTime,
            instructor: instructor?.name || 'our team',
            location: session.location || 'the beach',
          }),
        });
      }
    } catch {}
  }

  return jsonOk(allocation, 201);
}
