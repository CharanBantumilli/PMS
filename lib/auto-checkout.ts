import { endOfDay, startOfDay, format } from 'date-fns';
import { prisma } from '@/lib/prisma';

/**
 * A stay is over once the departure day itself has fully passed — a guest with
 * departure 2026-10-10 is checked out automatically on the 11th.
 */
export function hasStayEnded(departureDate: Date, now: Date = new Date()): boolean {
  return startOfDay(departureDate).getTime() < startOfDay(now).getTime();
}

/**
 * Sweeps the organisation for in-house guests whose stay has ended and checks
 * them out: booking → CHECKED_OUT, the unit → VACANT_DIRTY (unless parked out
 * of service or still held by another in-house guest), a full-clean housekeeping
 * task is queued, and the guest's stay counter is bumped. Idempotent — safe to
 * call on every page load and under concurrent requests.
 *
 * Returns the ids of the bookings that were checked out.
 */
export async function autoCheckoutEndedStays(opts: {
  organizationId: string;
  userId?: string | null;
  now?: Date;
}): Promise<string[]> {
  const now = opts.now ?? new Date();
  const cutoff = startOfDay(now);

  const ended = await prisma.booking.findMany({
    where: {
      organizationId: opts.organizationId,
      deletedAt: null,
      status: 'CHECKED_IN',
      departureDate: { lt: cutoff },
    },
    select: {
      id: true,
      unitId: true,
      propertyId: true,
      guestId: true,
      departureDate: true,
      confirmationCode: true,
      guest: { select: { firstName: true, lastName: true } },
      unit: { select: { number: true } },
    },
    take: 100,
  });
  if (ended.length === 0) return [];

  const done: string[] = [];
  for (const stay of ended) {
    if (!hasStayEnded(stay.departureDate, now)) continue;
    try {
      const flipped = await prisma.$transaction(async (tx) => {
        // Re-check inside the transaction so concurrent sweeps don't double-flip
        const current = await tx.booking.findUnique({ where: { id: stay.id }, select: { status: true } });
        if (current?.status !== 'CHECKED_IN') return false;

        await tx.booking.update({
          where: { id: stay.id },
          data: { status: 'CHECKED_OUT', checkedOutAt: endOfDay(stay.departureDate) },
        });

        if (stay.unitId) {
          const unitRow = await tx.unit.findUnique({ where: { id: stay.unitId }, select: { status: true } });
          if (unitRow && (unitRow.status === 'OCCUPIED_CLEAN' || unitRow.status === 'OCCUPIED_DIRTY')) {
            const others = await tx.booking.count({
              where: { unitId: stay.unitId, id: { not: stay.id }, status: 'CHECKED_IN', deletedAt: null },
            });
            if (others === 0) await tx.unit.update({ where: { id: stay.unitId }, data: { status: 'VACANT_DIRTY' } });
          }
        }

        await tx.guest.update({
          where: { id: stay.guestId },
          data: { totalStays: { increment: 1 } } as any,
        });
        return true;
      });
      if (!flipped) continue;

      if (stay.unitId) {
        try {
          const existingTask = await prisma.housekeepingTask.findFirst({
            where: {
              organizationId: opts.organizationId,
              unitId: stay.unitId,
              type: 'FULL_CLEAN',
              status: { in: ['PENDING', 'IN_PROGRESS'] },
            },
          });
          if (!existingTask) {
            await prisma.housekeepingTask.create({
              data: {
                organizationId: opts.organizationId,
                propertyId: stay.propertyId,
                unitId: stay.unitId,
                type: 'FULL_CLEAN',
                priority: 7,
                notes: `Full clean after automatic check-out of ${stay.confirmationCode}`,
                createdById: opts.userId ?? null,
              },
            });
          }
        } catch (e) {
          console.error('auto-checkout: failed to queue housekeeping task', e);
        }
      }

      try {
        const { logActivity } = await import('@/lib/api');
        await logActivity({
          organizationId: opts.organizationId,
          userId: opts.userId ?? null,
          action: 'CHECK_OUT',
          entity: 'Booking',
          entityId: stay.id,
          description: `Automatically checked out ${stay.confirmationCode} — ${stay.guest.firstName} ${stay.guest.lastName} stayed until ${format(stay.departureDate, 'yyyy-MM-dd')}`,
        });
      } catch (e) {
        console.error('auto-checkout: failed to write activity log', e);
      }

      done.push(stay.id);
    } catch (e) {
      console.error('auto-checkout failed for booking', stay.id, e);
    }
  }
  return done;
}

/**
 * Reservations that never checked in are canceled once the stay period has
 * ended — a no-show frees the room instead of leaving a dangling CONFIRMED.
 * Idempotent, same cadence as the check-out sweep.
 *
 * Returns the ids of the bookings that were canceled.
 */
export async function autoCancelEndedNoShows(opts: {
  organizationId: string;
  userId?: string | null;
  now?: Date;
}): Promise<string[]> {
  const now = opts.now ?? new Date();
  const cutoff = startOfDay(now);

  const missed = await prisma.booking.findMany({
    where: {
      organizationId: opts.organizationId,
      deletedAt: null,
      status: { in: ['PENDING', 'CONFIRMED'] },
      departureDate: { lt: cutoff },
    },
    select: {
      id: true,
      confirmationCode: true,
      departureDate: true,
      guest: { select: { firstName: true, lastName: true } },
    },
    take: 100,
  });
  if (missed.length === 0) return [];

  const done: string[] = [];
  for (const stay of missed) {
    if (!hasStayEnded(stay.departureDate, now)) continue;
    try {
      const flipped = await prisma.$transaction(async (tx) => {
        const current = await tx.booking.findUnique({ where: { id: stay.id }, select: { status: true } });
        if (!current || !['PENDING', 'CONFIRMED'].includes(current.status)) return false;
        await tx.booking.update({ where: { id: stay.id }, data: { status: 'CANCELED' } });
        return true;
      });
      if (!flipped) continue;

      try {
        const { logActivity } = await import('@/lib/api');
        await logActivity({
          organizationId: opts.organizationId,
          userId: opts.userId ?? null,
          action: 'UPDATE',
          entity: 'Booking',
          entityId: stay.id,
          description: `Automatically canceled ${stay.confirmationCode} — ${stay.guest.firstName} ${stay.guest.lastName} never checked in for a stay ending ${format(stay.departureDate, 'yyyy-MM-dd')}`,
        });
      } catch (e) {
        console.error('auto-cancel: failed to write activity log', e);
      }

      done.push(stay.id);
    } catch (e) {
      console.error('auto-cancel failed for booking', stay.id, e);
    }
  }
  return done;
}

/**
 * Rooms marked occupied that no in-house booking holds are stale — hand them
 * back as dirty so housekeeping can turn them over.
 */
export async function healOrphanedOccupiedUnits(opts: {
  organizationId: string;
  now?: Date;
}): Promise<string[]> {
  const occupied = await prisma.unit.findMany({
    where: { organizationId: opts.organizationId, status: { in: ['OCCUPIED_CLEAN', 'OCCUPIED_DIRTY'] } },
    select: { id: true, number: true },
    take: 100,
  });
  if (occupied.length === 0) return [];

  const healed: string[] = [];
  for (const unit of occupied) {
    const inHouse = await prisma.booking.count({
      where: { unitId: unit.id, status: 'CHECKED_IN', deletedAt: null },
    });
    if (inHouse > 0) continue;
    try {
      await prisma.unit.update({ where: { id: unit.id }, data: { status: 'VACANT_DIRTY' } });
      healed.push(unit.id);
    } catch (e) {
      console.error('heal: failed to free unit', unit.id, e);
    }
  }
  return healed;
}

/**
 * One call for the whole ended-stay sweep: in-house guests are checked out,
 * reservations that never arrived are canceled, and rooms left occupied with
 * no guest behind them are handed back to housekeeping.
 */
export async function sweepEndedStays(opts: {
  organizationId: string;
  userId?: string | null;
  now?: Date;
}): Promise<{ checkedOut: string[]; canceled: string[]; freedUnits: string[] }> {
  const [checkedOut, canceled, freedUnits] = await Promise.all([
    autoCheckoutEndedStays(opts),
    autoCancelEndedNoShows(opts),
    healOrphanedOccupiedUnits(opts),
  ]);
  return { checkedOut, canceled, freedUnits };
}
