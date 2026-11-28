'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Plus, Waves, Loader2, Users } from 'lucide-react';
import toast from 'react-hot-toast';

type Alloc = { id: string; guest: { firstName: string; lastName: string } | null; booking: { confirmationCode: string } };
type Session = {
  id: string; title: string; date: string; startTime: string; endTime: string;
  level: string; maxCapacity: number; bookedCount: number; status: string;
  location: string | null; instructor: { name: string | null } | null; allocations: Alloc[];
};
type Demand = {
  bookingItemId: string; bookingId: string; confirmationCode: string;
  guest: { firstName: string; lastName: string; phone: string | null } | null;
  product: string | null; level: string | null; remaining: number; total: number;
  arrivalDate: string; departureDate: string;
};

const LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'ALL_LEVELS'];

export function SurfBoard({
  sessions,
  demand,
  canManage,
  canAllocate,
}: {
  sessions: Session[];
  demand: Demand[];
  canManage: boolean;
  canAllocate: boolean;
}) {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sessionChoice, setSessionChoice] = useState<Record<string, string>>({});

  const refresh = () => router.refresh();
  const openSessions = sessions.filter((s) => s.status === 'SCHEDULED' || s.status === 'FULL');

  async function createSession(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const form = new FormData(e.currentTarget);
    const res = await fetch('/api/surf/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: form.get('title'),
        date: form.get('date'),
        startTime: form.get('startTime'),
        endTime: form.get('endTime'),
        level: form.get('level'),
        maxCapacity: Number(form.get('maxCapacity')),
        location: form.get('location') || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(data.error || 'Failed to create session'); return; }
    toast.success('Session created');
    setShowCreate(false);
    refresh();
  }

  async function assign(d: Demand) {
    const sessionId = sessionChoice[d.bookingItemId];
    if (!sessionId) { toast.error('Pick a session first'); return; }
    setBusy(true);
    const res = await fetch('/api/surf/allocations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ surfSessionId: sessionId, bookingId: d.bookingId, bookingItemId: d.bookingItemId }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(data.error || 'Failed to assign'); return; }
    toast.success('Surf session assigned — customer notified on WhatsApp');
    refresh();
  }

  async function cancelAlloc(allocId: string) {
    setBusy(true);
    const res = await fetch(`/api/surf/allocations/${allocId}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(data.error || 'Failed to cancel'); return; }
    toast.success('Assignment removed');
    refresh();
  }

  return (
    <div className="space-y-6">
      {/* Demand (worklist) */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <Users className="h-5 w-5" /> Sessions to schedule
            {demand.length > 0 && <Badge variant="secondary">{demand.reduce((n, d) => n + d.remaining, 0)}</Badge>}
          </h2>
        </div>
        {demand.length === 0 ? (
          <Card><CardContent className="py-10 text-center text-sm text-slate-500">All booked surf sessions have been scheduled. 🎉</CardContent></Card>
        ) : (
          <div className="space-y-2">
            {demand.map((d) => (
              <Card key={d.bookingItemId}>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div>
                    <div className="font-medium text-slate-900">
                      {d.guest?.firstName} {d.guest?.lastName}
                      <span className="ml-2 text-xs text-slate-500">{d.confirmationCode}</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {d.product || 'Surf session'} {d.level ? `· ${d.level}` : ''} · needs {d.remaining} more of {d.total}
                    </div>
                  </div>
                  {canAllocate && (
                    <div className="flex items-center gap-2">
                      <select
                        value={sessionChoice[d.bookingItemId] || ''}
                        onChange={(e) => setSessionChoice((p) => ({ ...p, [d.bookingItemId]: e.target.value }))}
                        className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm"
                      >
                        <option value="">Pick session…</option>
                        {openSessions.map((s) => (
                          <option key={s.id} value={s.id} disabled={s.bookedCount >= s.maxCapacity}>
                            {s.date.slice(0, 10)} {s.startTime} · {s.title} ({s.bookedCount}/{s.maxCapacity})
                          </option>
                        ))}
                      </select>
                      <Button size="sm" onClick={() => assign(d)} disabled={busy || !sessionChoice[d.bookingItemId]}>
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Assign'}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Sessions */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <Waves className="h-5 w-5" /> Surf session slots
          </h2>
          {canManage && (
            <Button onClick={() => setShowCreate(true)}><Plus className="mr-1 h-4 w-4" /> New Session</Button>
          )}
        </div>
        {sessions.length === 0 ? (
          <Card><CardContent className="py-10 text-center text-sm text-slate-500">No sessions yet. Create one to start scheduling.</CardContent></Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {sessions.map((s) => (
              <Card key={s.id}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-semibold text-slate-900">{s.title}</h3>
                      <p className="text-xs text-slate-500">
                        {s.date.slice(0, 10)} · {s.startTime}–{s.endTime} · {s.level}
                      </p>
                      {s.instructor?.name && <p className="text-xs text-slate-500">Instructor: {s.instructor.name}</p>}
                      {s.location && <p className="text-xs text-slate-500">📍 {s.location}</p>}
                    </div>
                    <Badge variant={s.bookedCount >= s.maxCapacity ? 'secondary' : 'outline'}>
                      {s.bookedCount}/{s.maxCapacity}
                    </Badge>
                  </div>
                  <div className="mt-3 space-y-1">
                    {s.allocations.length === 0 && <p className="text-xs text-slate-400">No guests assigned yet.</p>}
                    {s.allocations.map((a) => (
                      <div key={a.id} className="flex items-center justify-between rounded bg-slate-50 px-2 py-1 text-xs">
                        <span className="text-slate-700">
                          {a.guest?.firstName} {a.guest?.lastName} <span className="text-slate-400">({a.booking.confirmationCode})</span>
                        </span>
                        {canAllocate && (
                          <button onClick={() => cancelAlloc(a.id)} className="text-red-600 hover:underline" disabled={busy}>
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Create session dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader><DialogTitle>New Surf Session</DialogTitle></DialogHeader>
          <form onSubmit={createSession} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="stitle" required>Title</Label>
              <Input id="stitle" name="title" required placeholder="Dawn Patrol" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sdate" required>Date</Label>
                <Input id="sdate" name="date" type="date" required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sstart" required>Start</Label>
                <Input id="sstart" name="startTime" type="time" required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="send" required>End</Label>
                <Input id="send" name="endTime" type="time" required />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="slevel">Level</Label>
                <select id="slevel" name="level" className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
                  {LEVELS.map((l) => <option key={l} value={l}>{l.replace('_', ' ')}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="scap" required>Capacity</Label>
                <Input id="scap" name="maxCapacity" type="number" min={1} max={20} required defaultValue={6} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sloc">Location</Label>
              <Input id="sloc" name="location" placeholder="Beginner beach break" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Create</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
