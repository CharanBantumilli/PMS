import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';
import { sendWhatsAppTemplate } from '@/lib/whatsapp';
import { resolveTemplateName, buildBedAllocatedComponents } from '@/lib/whatsapp-templates';

function fmtDate(d: Date | string) {
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** List bed allocations (optionally filtered by date range). */
export async function GET(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  const sp = new URL(req.url).searchParams;
  const where: any = { organizationId: ctx.organizationId };
  if (sp.get('status')) where.status = sp.get('status');
  const allocations = await prisma.bedAllocation.findMany({
    where,
    include: {
      bed: { include: { dormRoom: { select: { name: true } } } },
      booking: { select: { id: true, confirmationCode: true } },
      guest: { select: { firstName: true, lastName: true, phone: true } },
    },
    orderBy: { allocatedAt: 'desc' },
    take: 200,
  });
  return jsonOk(allocations);
}

const createSchema = z.object({
  bedId: z.string().min(1),
  bookingId: z.string().min(1),
  checkInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOutDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/** Allocate a specific numbered bed to a booking/guest (receptionist flow). */
export async function POST(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER', 'ADMIN', 'MANAGER', 'RECEPTIONIST'])) return jsonError('Forbidden', 403);

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || 'Invalid input', 400);
  const d = parsed.data;

  const checkIn = new Date(d.checkInDate);
  const checkOut = new Date(d.checkOutDate);
  checkIn.setUTCHours(0, 0, 0, 0);
  checkOut.setUTCHours(0, 0, 0, 0);
  if (checkOut <= checkIn) return jsonError('Check-out must be after check-in', 400);

  const bed = await prisma.bed.findFirst({
    where: { id: d.bedId, organizationId: ctx.organizationId },
    include: { dormRoom: { select: { name: true } } },
  });
  if (!bed) return jsonError('Bed not found', 404);

  const booking = await prisma.booking.findFirst({
    where: { id: d.bookingId, organizationId: ctx.organizationId, deletedAt: null },
    include: { guest: true },
  });
  if (!booking) return jsonError('Booking not found', 404);
  if (!booking.guestId) return jsonError('Booking has no guest to allocate', 400);

  // Overlap conflict on this bed
  const conflict = await prisma.bedAllocation.findFirst({
    where: {
      bedId: bed.id,
      status: { in: ['RESERVED', 'CHECKED_IN'] },
      checkInDate: { lt: checkOut },
      checkOutDate: { gt: checkIn },
    },
  });
  if (conflict) return jsonError('This bed is already booked for those dates', 409);

  const allocation = await prisma.$transaction(async (tx) => {
    const alloc = await tx.bedAllocation.create({
      data: {
        organizationId: ctx.organizationId,
        bedId: bed.id,
        bookingId: booking.id,
        guestId: booking.guestId!,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        status: 'RESERVED',
        allocatedById: ctx.userId,
      },
    });
    // Track fulfilled bed demand on the booking's BED_NIGHT line for this dorm.
    // A booking can have multiple BED_NIGHT lines (e.g. package-included beds +
    // extra paid beds), so update exactly one line — never updateMany.
    const bedItems = await tx.bookingItem.findMany({
      where: { bookingId: booking.id, type: 'BED_NIGHT' },
      orderBy: { createdAt: 'asc' },
    });
    const target =
      bedItems.find((i) => i.refDormRoomId === bed.dormRoomId && i.fulfilledQty < i.quantity) ||
      bedItems.find((i) => i.fulfilledQty < i.quantity) ||
      bedItems[0];
    if (target) {
      await tx.bookingItem.update({
        where: { id: target.id },
        data: { fulfilledQty: { increment: 1 } },
      });
    }
    return alloc;
  });

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'UPDATE',
    entity: 'BedAllocation',
    entityId: allocation.id,
    description: `Allocated bed ${bed.bedLabel} (${bed.dormRoom.name}) to ${booking.confirmationCode}`,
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
        await sendWhatsAppTemplate({
          organizationId: ctx.organizationId,
          to: phone,
          templateName: resolveTemplateName(config, 'templateBedAllocated'),
          components: buildBedAllocatedComponents({
            firstName: booking.guest?.firstName || 'there',
            confirmationCode: booking.confirmationCode,
            bedLabel: bed.bedLabel,
            dormName: bed.dormRoom.name,
            checkInDate: fmtDate(checkIn),
            checkOutDate: fmtDate(checkOut),
          }),
        });
      }
    } catch {}
  }

  return jsonOk(allocation, 201);
}
