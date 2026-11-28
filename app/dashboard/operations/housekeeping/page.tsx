import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { Card, CardContent } from '@/components/ui/card';
import { Sparkles, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HousekeepingBoard } from '@/components/housekeeping/housekeeping-board';
import { startOfDay, endOfDay, addDays } from 'date-fns';

export default async function HousekeepingPage({ searchParams }: { searchParams: { unitId?: string; propertyId?: string; status?: string } }) {
  const session = await auth();
  const orgId = session!.user.organizationId!;
  const base: any = { organizationId: orgId };
  if (searchParams.unitId) base.unitId = searchParams.unitId;
  if (searchParams.propertyId) base.propertyId = searchParams.propertyId;
  const statusFilter = searchParams.status;

  const include = { unit: { include: { property: true } }, assignee: true, booking: { include: { guest: true } } } as const;
  const orderBy: any = [{ status: 'asc' }, { priority: 'desc' }, { scheduledFor: 'asc' }];

  // The board is the live work queue: open tasks plus the few most recent
  // completions (the full history is never loaded, so finished work clears away).
  const [openTasks, recentCompleted, completedTotal, properties, units, staff] = await Promise.all([
    prisma.housekeepingTask.findMany({
      where: statusFilter ? { ...base, status: statusFilter } : { ...base, status: { in: ['PENDING', 'IN_PROGRESS', 'FAILED'] } },
      include, orderBy, take: 200,
    }),
    statusFilter
      ? Promise.resolve([])
      : prisma.housekeepingTask.findMany({ where: { ...base, status: 'COMPLETED' }, include, orderBy: [{ completedAt: 'desc' }], take: 10 }),
    statusFilter
      ? Promise.resolve(0)
      : prisma.housekeepingTask.count({ where: { ...base, status: 'COMPLETED' } }),
    prisma.property.findMany({ where: { organizationId: orgId, isActive: true }, orderBy: { name: 'asc' } }),
    prisma.unit.findMany({ where: { organizationId: orgId, isActive: true }, orderBy: { number: 'asc' }, take: 500 }),
    prisma.user.findMany({ where: { organizationId: orgId, role: { in: ['HOUSEKEEPER','RECEPTIONIST','MANAGER','ADMIN','OWNER'] } }, orderBy: { name: 'asc' } }),
  ]);
  const tasks = [...openTasks, ...recentCompleted];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Housekeeping</h1>
          <p className="text-sm text-slate-600">Live task board for cleaning, turndown and inspection.</p>
        </div>
      </div>
      {tasks.length === 0 ? (
        <Card><CardContent className="py-16 text-center">
          <Sparkles className="mx-auto h-12 w-12 text-slate-300" />
          <h2 className="mt-4 text-lg font-semibold text-slate-900">No housekeeping tasks</h2>
          <p className="mt-1 text-sm text-slate-600">Tasks are auto-generated from bookings. Create one manually if needed.</p>
        </CardContent></Card>
      ) : (
        <HousekeepingBoard
          tasks={tasks.map((t) => ({
            id: t.id, type: t.type, status: t.status, priority: t.priority,
            notes: t.notes, scheduledFor: t.scheduledFor?.toISOString() || null,
            startedAt: t.startedAt?.toISOString() || null, completedAt: t.completedAt?.toISOString() || null,
            duration: t.duration,
            unit: { id: t.unit.id, number: t.unit.number, name: t.unit.name },
            property: { id: t.unit.propertyId, name: t.unit.property.name },
            assignee: t.assignee ? { id: t.assignee.id, name: t.assignee.name || t.assignee.email } : null,
            booking: t.booking ? { id: t.booking.id, confirmationCode: t.booking.confirmationCode, guest: { firstName: t.booking.guest.firstName, lastName: t.booking.guest.lastName } } : null,
          }))}
          properties={properties.map((p) => ({ id: p.id, name: p.name }))}
          units={units.map((u) => ({ id: u.id, number: u.number, name: u.name, propertyId: u.propertyId }))}
          staff={staff.map((s) => ({ id: s.id, name: s.name || s.email }))}
          activePropertyId={searchParams.propertyId}
          completedTotal={completedTotal}
          initialShowCompleted={statusFilter === 'COMPLETED'}
        />
      )}
    </div>
  );
}
