'use client';

import { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { useRealtimeEvents } from '@/lib/use-realtime';
import { Radio } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectHTML } from '@/components/ui/select-native';
import { Plus, Loader2, Check, RotateCcw, AlertTriangle, CalendarDays, BedDouble, ClipboardList } from 'lucide-react';
import { STATUS_COLORS, statusLabel, formatDateTime, hkStatusStyle } from '@/lib/utils';
import toast from 'react-hot-toast';

type Task = {
  id: string; type: string; status: string; priority: number;
  notes: string | null; scheduledFor: string | null;
  startedAt: string | null; completedAt: string | null; duration?: number | null;
  unit: { id: string; number: string; name: string };
  property: { id: string; name: string };
  assignee: { id: string; name: string } | null;
  booking: { id: string; confirmationCode: string; guest: { firstName: string; lastName: string } } | null;
};

const STATUSES = [
  { key: 'PENDING', title: 'Pending', color: 'border-amber-300' },
  { key: 'IN_PROGRESS', title: 'In progress', color: 'border-blue-300' },
  { key: 'COMPLETED', title: 'Completed', color: 'border-emerald-300' },
  { key: 'FAILED', title: 'Failed', color: 'border-red-300' },
];

const TYPE_LABEL: Record<string, string> = { FULL_CLEAN: 'Full clean', TOUCH_UP: 'Touch up', TURNDOWN: 'Turndown', INSPECTION: 'Inspection', LINEN_CHANGE: 'Linen change', RESTOCK: 'Restock' };

export function HousekeepingBoard({ tasks, properties, units, staff, activePropertyId, completedTotal, initialShowCompleted }: { tasks: Task[]; properties: { id: string; name: string }[]; units: { id: string; number: string; name: string; propertyId: string }[]; staff: { id: string; name: string }[]; activePropertyId?: string; completedTotal?: number; initialShowCompleted?: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState(activePropertyId || 'all');
  const [showCompleted, setShowCompleted] = useState(!!initialShowCompleted);
  const [newOpen, setNewOpen] = useState(false);
  const [liveCount, setLiveCount] = useState(0);
  // Local status overrides so a finished task leaves the board immediately,
  // before the refreshed server props arrive
  const [statusOverride, setStatusOverride] = useState<Record<string, string>>({});
  const { connected } = useRealtimeEvents({
    onUnitStatusChanged: () => { setLiveCount((n) => n + 1); router.refresh(); },
    onBookingCreated: () => router.refresh(),
  });

  useEffect(() => { setFilter(activePropertyId || 'all'); }, [activePropertyId]);

  function changePropertyFilter(next: string) {
    setFilter(next);
    const params = new URLSearchParams();
    if (next !== 'all') params.set('propertyId', next);
    router.push(`/dashboard/operations/housekeeping${params.toString() ? `?${params}` : ''}`);
  }

  const filtered = useMemo(() => filter === 'all' ? tasks : tasks.filter((t) => {
    const u = units.find((x) => x.id === t.unit.id);
    return u?.propertyId === filter;
  }), [tasks, filter, units]);

  async function changeStatus(id: string, status: string) {
    const res = await fetch(`/api/housekeeping/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status }) });
    if (!res.ok) { const d = await res.json(); toast.error(d.error || 'Failed'); return; }
    setStatusOverride((m) => ({ ...m, [id]: status }));
    toast.success(status === 'COMPLETED' ? 'Completed — cleared from the board' : 'Updated');
    router.refresh();
  }

  const effectiveStatus = (t: Task) => statusOverride[t.id] || t.status;

  function renderLegend(list: Task[]) {
    const counts: Record<string, number> = {};
    list.forEach((t) => { const s = effectiveStatus(t); counts[s] = (counts[s] || 0) + 1; });
    // Tasks completed in this session count toward the total right away
    const localDelta = list.filter((t) => statusOverride[t.id] === 'COMPLETED' && t.status !== 'COMPLETED').length;
    return (
      <div className="flex flex-wrap items-center gap-2">
        {STATUSES.map((s) => {
          const style = hkStatusStyle(s.key);
          const count = s.key === 'COMPLETED'
            ? (completedTotal ?? counts[s.key] ?? 0) + (completedTotal ? localDelta : 0)
            : (counts[s.key] || 0);
          const chip = (
            <>
              <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
              {s.title}
              <span className="rounded-full bg-slate-100 px-1.5 text-[10px] text-slate-600">{count}</span>
            </>
          );
          // Finished work clears off the board — the chip toggles it back on
          if (s.key === 'COMPLETED') {
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setShowCompleted((v) => !v)}
                title={showCompleted ? 'Hide completed tasks' : 'Show completed tasks'}
                className={`inline-flex items-center gap-1.5 rounded-full border bg-white px-2.5 py-1 text-[11px] font-medium transition hover:opacity-80 ${style.border} ${style.text} ${showCompleted ? 'ring-2 ring-slate-300' : ''}`}
              >
                {chip}
                <span className="text-[10px] font-normal text-slate-400">{showCompleted ? 'shown' : 'hidden'}</span>
              </button>
            );
          }
          return (
            <span key={s.key} className={`inline-flex items-center gap-1.5 rounded-full border bg-white px-2.5 py-1 text-[11px] font-medium ${style.border} ${style.text}`}>
              {chip}
            </span>
          );
        })}
      </div>
    );
  }

  function renderGrid(list: Task[]) {
    // Completed cards only appear when the legend chip is toggled on
    const visible = showCompleted ? list : list.filter((t) => effectiveStatus(t) !== 'COMPLETED');
    if (visible.length === 0) {
      return (
        <div className="rounded-lg border border-dashed bg-white py-10 text-center text-sm text-slate-400">
          {list.length === 0 ? 'No tasks' : 'Nothing left to do — completed work is hidden'}
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visible.map((t) => {
          const st = effectiveStatus(t);
          const style = hkStatusStyle(st);
          return (
            <Card key={t.id} className={`border-l-4 p-3 ${style.border}`}>
              <div className="flex items-center justify-between gap-2">
                <Link href={`/dashboard/properties/units?unitId=${t.unit.id}`} className="text-sm font-semibold text-slate-900 hover:underline">
                  #{t.unit.number}
                </Link>
                <Badge className={STATUS_COLORS[st]}>{statusLabel(st)}</Badge>
              </div>
              <div className="mt-0.5 text-xs text-slate-600">
                {TYPE_LABEL[t.type] || t.type}{t.unit.name ? ` · ${t.unit.name}` : ''}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                <Link href={`/dashboard/properties/units?propertyId=${t.property.id}`} className="hover:underline">{t.property.name}</Link>
              </div>
              {t.assignee && <div className="text-xs text-slate-500">{t.assignee.name}</div>}
              {t.scheduledFor && <div className="text-xs text-slate-500">{formatDateTime(t.scheduledFor)}</div>}
              {t.completedAt && (
                <div className="text-xs text-slate-500">
                  {formatDateTime(t.completedAt)}{typeof t.duration === 'number' ? ` · ${t.duration}m` : ''}
                </div>
              )}
              {t.booking && (
                <div className="text-xs text-slate-500">
                  → <Link href={`/dashboard/reservations/bookings/${t.booking.id}`} className="hover:underline">{t.booking.confirmationCode}</Link>
                </div>
              )}
              {t.notes && <div className="mt-1 line-clamp-2 text-xs text-slate-400">{t.notes}</div>}
              <div className="mt-2 flex gap-1">
                {st === 'PENDING' && <Button size="sm" variant="outline" onClick={() => changeStatus(t.id, 'IN_PROGRESS')}>Start</Button>}
                {st === 'IN_PROGRESS' && (
                  <>
                    <Button size="sm" variant="success" onClick={() => changeStatus(t.id, 'COMPLETED')}><Check className="h-3 w-3" /> Done</Button>
                    <Button size="sm" variant="outline" className="text-red-600 hover:text-red-700" onClick={() => changeStatus(t.id, 'FAILED')}><AlertTriangle className="h-3 w-3" /> Failed</Button>
                  </>
                )}
                {(st === 'FAILED' || st === 'COMPLETED') && (
                  <Button size="sm" variant="outline" onClick={() => changeStatus(t.id, 'PENDING')}><RotateCcw className="h-3 w-3" /> Reopen</Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SelectHTML value={filter} onChange={(e) => changePropertyFilter(e.target.value)} className="h-9 w-auto">
          <option value="all">All properties</option>
          {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </SelectHTML>
        <Button size="sm" onClick={() => setNewOpen(true)}><Plus className="h-4 w-4" /> New task</Button>
        <Button asChild size="sm" variant="outline">
          <Link href={`/dashboard/properties/units${filter !== 'all' ? `?propertyId=${filter}` : ''}`}>
            <BedDouble className="h-4 w-4" /> Units &amp; rooms
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/dashboard/reservations/bookings">
            <ClipboardList className="h-4 w-4" /> Bookings
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href={`/dashboard/reservations/calendar${filter !== 'all' ? `?propertyId=${filter}` : ''}`}>
            <CalendarDays className="h-4 w-4" /> Calendar
          </Link>
        </Button>
        <div className="ml-auto flex items-center gap-1.5 rounded-md border bg-white px-2.5 py-1 text-xs text-slate-500">
          <Radio className={`h-3 w-3 ${connected ? 'text-emerald-500 animate-pulse' : 'text-slate-400'}`} />
          {connected ? 'Live' : 'Offline'} {liveCount > 0 && `· ${liveCount} update${liveCount > 1 ? 's' : ''}`}
        </div>
      </div>
      <div className="space-y-3">
        {renderLegend(filtered)}
        {renderGrid(filtered)}
      </div>
      {newOpen && <NewTaskDialog properties={properties} units={units} staff={staff} defaultPropertyId={filter === 'all' ? properties[0]?.id : filter} onClose={() => setNewOpen(false)} />}
    </div>
  );
}

function NewTaskDialog({ properties, units, staff, defaultPropertyId, onClose }: { properties: { id: string; name: string }[]; units: { id: string; number: string; name: string; propertyId: string }[]; staff: { id: string; name: string }[]; defaultPropertyId?: string; onClose: () => void }) {
  const router = useRouter();
  const [propertyId, setPropertyId] = useState(defaultPropertyId || properties[0]?.id || '');
  const [loading, setLoading] = useState(false);
  const propertyUnits = units.filter((u) => u.propertyId === propertyId);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    const form = new FormData(e.currentTarget);
    const body = {
      propertyId, unitId: form.get('unitId'),
      type: form.get('type'),
      priority: Number(form.get('priority') || 5),
      assigneeId: form.get('assigneeId') || null,
      scheduledFor: form.get('scheduledFor') || null,
      notes: form.get('notes') || null,
    };
    const res = await fetch('/api/housekeeping', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    setLoading(false);
    const data = await res.json();
    if (!res.ok) { toast.error(data.error || 'Failed'); return; }
    toast.success('Task created');
    onClose(); router.refresh();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>New housekeeping task</DialogTitle></DialogHeader>
        <form onSubmit={onSubmit} className="grid grid-cols-2 gap-3">
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="hkPropertyId" required>Property</Label>
            <SelectHTML id="hkPropertyId" required value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
              {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </SelectHTML>
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="unitId" required>Unit</Label>
            <SelectHTML id="unitId" name="unitId" required>
              {propertyUnits.map((u) => <option key={u.id} value={u.id}>#{u.number} {u.name}</option>)}
            </SelectHTML>
          </div>
          <div className="space-y-1.5"><Label htmlFor="type" required>Type</Label>
            <SelectHTML id="type" name="type" required defaultValue="FULL_CLEAN">
              {['FULL_CLEAN','TOUCH_UP','TURNDOWN','INSPECTION','LINEN_CHANGE','RESTOCK'].map((t) => <option key={t} value={t}>{statusLabel(t)}</option>)}
            </SelectHTML>
          </div>
          <div className="space-y-1.5"><Label htmlFor="priority">Priority (1-10)</Label><Input id="priority" name="priority" type="number" min={1} max={10} defaultValue={5} /></div>
          <div className="space-y-1.5"><Label htmlFor="assigneeId">Assignee</Label>
            <SelectHTML id="assigneeId" name="assigneeId">
              <option value="">Unassigned</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </SelectHTML>
          </div>
          <div className="space-y-1.5"><Label htmlFor="scheduledFor">Scheduled</Label><Input id="scheduledFor" name="scheduledFor" type="datetime-local" /></div>
          <div className="col-span-2 space-y-1.5"><Label htmlFor="notes">Notes</Label><Input id="notes" name="notes" /></div>
          <DialogFooter className="col-span-2 mt-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={loading}>{loading && <Loader2 className="h-4 w-4 animate-spin" />} Create</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
