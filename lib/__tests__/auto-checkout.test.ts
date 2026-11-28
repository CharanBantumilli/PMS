import { describe, it, expect, vi, beforeEach } from 'vitest';
import { endOfDay, startOfDay, subDays, addDays } from 'date-fns';

const h = vi.hoisted(() => {
  const bookingFindMany = vi.fn();
  const bookingFindUnique = vi.fn();
  const bookingUpdate = vi.fn();
  const bookingCount = vi.fn();
  const unitFindUnique = vi.fn();
  const unitFindMany = vi.fn();
  const unitUpdate = vi.fn();
  const guestUpdate = vi.fn();
  const hkFindFirst = vi.fn();
  const hkCreate = vi.fn();
  const txImpl = {
    booking: { findUnique: bookingFindUnique, update: bookingUpdate, count: bookingCount },
    unit: { findUnique: unitFindUnique, update: unitUpdate },
    guest: { update: guestUpdate },
  };
  const tx = vi.fn(async (fn: (t: typeof txImpl) => Promise<unknown>) => fn(txImpl));
  return {
    bookingFindMany, bookingFindUnique, bookingUpdate, bookingCount,
    unitFindUnique, unitFindMany, unitUpdate, guestUpdate, hkFindFirst, hkCreate, tx, txImpl,
  };
});

vi.mock('@/lib/prisma', () => ({
  prisma: {
    booking: { findMany: h.bookingFindMany, count: h.bookingCount },
    unit: { findMany: h.unitFindMany, update: h.unitUpdate },
    housekeepingTask: { findFirst: h.hkFindFirst, create: h.hkCreate },
    $transaction: h.tx,
  },
}));
vi.mock('@/lib/api', () => ({ logActivity: vi.fn(async () => ({})) }));

import { hasStayEnded, autoCheckoutEndedStays, autoCancelEndedNoShows, healOrphanedOccupiedUnits, sweepEndedStays } from '@/lib/auto-checkout';

const today = startOfDay(new Date());
const stay = (over: number) => ({
  id: 'bk-1',
  unitId: 'u-1',
  propertyId: 'p-1',
  guestId: 'g-1',
  departureDate: over > 0 ? subDays(today, over) : addDays(today, -over),
  confirmationCode: 'BK-1001',
  guest: { firstName: 'Jane', lastName: 'Doe' },
  unit: { number: '101' },
});

beforeEach(() => {
  vi.clearAllMocks();
  h.bookingFindMany.mockResolvedValue([]);
  h.bookingFindUnique.mockResolvedValue({ status: 'CHECKED_IN' });
  h.unitFindUnique.mockResolvedValue({ status: 'OCCUPIED_CLEAN' });
  h.unitFindMany.mockResolvedValue([]);
  h.bookingCount.mockResolvedValue(0);
  h.hkFindFirst.mockResolvedValue(null);
  h.hkCreate.mockResolvedValue({});
});

describe('hasStayEnded', () => {
  it('is false while the departure day is still running', () => {
    expect(hasStayEnded(today, new Date())).toBe(false);
    expect(hasStayEnded(addDays(today, 5), new Date())).toBe(false);
  });

  it('becomes true once the departure day has passed', () => {
    expect(hasStayEnded(subDays(today, 1), new Date())).toBe(true);
    expect(hasStayEnded(subDays(today, 10), new Date())).toBe(true);
  });
});

describe('autoCheckoutEndedStays', () => {
  it('does nothing when nobody has overstayed', async () => {
    await expect(autoCheckoutEndedStays({ organizationId: 'org-1' })).resolves.toEqual([]);
    expect(h.bookingUpdate).not.toHaveBeenCalled();
    expect(h.tx).not.toHaveBeenCalled();
  });

  it('only queries in-house stays whose departure date has passed', async () => {
    await autoCheckoutEndedStays({ organizationId: 'org-1' });
    expect(h.bookingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org-1',
          status: 'CHECKED_IN',
          deletedAt: null,
          departureDate: { lt: startOfDay(new Date()) },
        }),
      })
    );
  });

  it('checks the booking out, frees the unit, bumps stays and queues a clean', async () => {
    h.bookingFindMany.mockResolvedValue([stay(2)]);

    const done = await autoCheckoutEndedStays({ organizationId: 'org-1', userId: 'user-1' });

    expect(done).toEqual(['bk-1']);
    expect(h.bookingUpdate).toHaveBeenCalledWith({
      where: { id: 'bk-1' },
      data: { status: 'CHECKED_OUT', checkedOutAt: endOfDay(subDays(today, 2)) },
    });
    expect(h.unitUpdate).toHaveBeenCalledWith({ where: { id: 'u-1' }, data: { status: 'VACANT_DIRTY' } });
    expect(h.guestUpdate).toHaveBeenCalledWith({
      where: { id: 'g-1' },
      data: { totalStays: { increment: 1 } },
    });
    expect(h.hkCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ unitId: 'u-1', type: 'FULL_CLEAN', createdById: 'user-1' }),
      })
    );
  });

  it('re-checks the status inside the transaction so a sweep can run twice', async () => {
    h.bookingFindMany.mockResolvedValue([stay(1)]);
    h.bookingFindUnique.mockResolvedValueOnce({ status: 'CHECKED_OUT' }); // already done
    h.bookingFindUnique.mockResolvedValueOnce({ status: 'CHECKED_IN' });

    const first = await autoCheckoutEndedStays({ organizationId: 'org-1' });
    expect(first).toEqual([]);
    expect(h.bookingUpdate).not.toHaveBeenCalled();

    const second = await autoCheckoutEndedStays({ organizationId: 'org-1' });
    expect(second).toEqual(['bk-1']);
    expect(h.bookingUpdate).toHaveBeenCalledTimes(1);
  });

  it('leaves the unit occupied while another in-house guest is still there', async () => {
    h.bookingFindMany.mockResolvedValue([stay(1)]);
    h.bookingCount.mockResolvedValue(1);

    await autoCheckoutEndedStays({ organizationId: 'org-1' });

    expect(h.bookingUpdate).toHaveBeenCalled();
    expect(h.unitUpdate).not.toHaveBeenCalled();
  });

  it('never flips a parked room back to vacant', async () => {
    h.bookingFindMany.mockResolvedValue([stay(1)]);
    h.unitFindUnique.mockResolvedValue({ status: 'OUT_OF_ORDER' });

    await autoCheckoutEndedStays({ organizationId: 'org-1' });

    expect(h.bookingUpdate).toHaveBeenCalled();
    expect(h.unitUpdate).not.toHaveBeenCalled();
  });

  it('reuses an open cleaning task instead of queueing a second one', async () => {
    h.bookingFindMany.mockResolvedValue([stay(1)]);
    h.hkFindFirst.mockResolvedValue({ id: 'task-1' });

    await autoCheckoutEndedStays({ organizationId: 'org-1' });

    expect(h.hkCreate).not.toHaveBeenCalled();
  });

  it('continues with the next stay when one booking fails', async () => {
    const failed = { ...stay(1), id: 'bk-bad' };
    const ok = { ...stay(3), id: 'bk-ok' };
    h.bookingFindMany.mockResolvedValue([failed, ok]);
    h.bookingUpdate
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({});

    const done = await autoCheckoutEndedStays({ organizationId: 'org-1' });

    expect(done).toEqual(['bk-ok']);
  });
});

describe('autoCancelEndedNoShows', () => {
  const noShow = (over: Record<string, unknown> = {}) => ({
    id: 'bk-ns',
    confirmationCode: 'BK-NS',
    departureDate: subDays(today, 1),
    guest: { firstName: 'No', lastName: 'Show' },
    ...over,
  });

  it('only queries pending/confirmed stays whose departure has passed', async () => {
    await autoCancelEndedNoShows({ organizationId: 'org-1' });
    expect(h.bookingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ['PENDING', 'CONFIRMED'] },
          departureDate: { lt: startOfDay(new Date()) },
        }),
      })
    );
  });

  it('cancels a reservation that never checked in', async () => {
    h.bookingFindMany.mockResolvedValue([noShow()]);
    h.bookingFindUnique.mockResolvedValue({ status: 'CONFIRMED' });

    const done = await autoCancelEndedNoShows({ organizationId: 'org-1', userId: 'user-1' });

    expect(done).toEqual(['bk-ns']);
    expect(h.bookingUpdate).toHaveBeenCalledWith({ where: { id: 'bk-ns' }, data: { status: 'CANCELED' } });
    // no room or guest bookkeeping for a stay that never happened
    expect(h.unitUpdate).not.toHaveBeenCalled();
    expect(h.guestUpdate).not.toHaveBeenCalled();
    expect(h.hkCreate).not.toHaveBeenCalled();
  });

  it('leaves a booking alone if its status changed under the sweep', async () => {
    h.bookingFindMany.mockResolvedValue([noShow()]);
    h.bookingFindUnique.mockResolvedValue({ status: 'CHECKED_IN' });

    const done = await autoCancelEndedNoShows({ organizationId: 'org-1' });

    expect(done).toEqual([]);
    expect(h.bookingUpdate).not.toHaveBeenCalled();
  });
});

describe('healOrphanedOccupiedUnits', () => {
  it('hands back rooms marked occupied that no in-house booking holds', async () => {
    h.unitFindMany.mockResolvedValue([{ id: 'u-1', number: '101' }]);
    h.bookingCount.mockResolvedValue(0);

    const healed = await healOrphanedOccupiedUnits({ organizationId: 'org-1' });

    expect(healed).toEqual(['u-1']);
    expect(h.unitUpdate).toHaveBeenCalledWith({ where: { id: 'u-1' }, data: { status: 'VACANT_DIRTY' } });
  });

  it('leaves occupied rooms that still have an in-house guest', async () => {
    h.unitFindMany.mockResolvedValue([{ id: 'u-1', number: '101' }]);
    h.bookingCount.mockResolvedValue(1);

    const healed = await healOrphanedOccupiedUnits({ organizationId: 'org-1' });

    expect(healed).toEqual([]);
    expect(h.unitUpdate).not.toHaveBeenCalled();
  });
});

describe('sweepEndedStays', () => {
  it('checks out in-house guests and cancels no-shows in one pass', async () => {
    const inHouse = stay(2);
    const noShow = {
      id: 'bk-ns',
      confirmationCode: 'BK-NS',
      departureDate: subDays(today, 1),
      guest: { firstName: 'No', lastName: 'Show' },
    };
    h.bookingFindMany.mockImplementation(async (args: any) =>
      args.where.status === 'CHECKED_IN' ? [inHouse] : [noShow]
    );
    // the transaction re-check runs for both halves in parallel
    h.bookingFindUnique.mockImplementation(async (args: any) => ({
      status: args.where.id === 'bk-1' ? 'CHECKED_IN' : 'CONFIRMED',
    }));

    const result = await sweepEndedStays({ organizationId: 'org-1' });

    expect(result.checkedOut).toEqual(['bk-1']);
    expect(result.canceled).toEqual(['bk-ns']);
    const updates = h.bookingUpdate.mock.calls.map((c: any[]) => c[0].data);
    expect(updates).toContainEqual(expect.objectContaining({ status: 'CHECKED_OUT' }));
    expect(updates).toContainEqual({ status: 'CANCELED' });
  });
});
