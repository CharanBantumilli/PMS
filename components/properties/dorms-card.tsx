'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Plus, BedDouble, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';

type Dorm = { id: string; name: string; nightlyPrice: number; totalBeds: number; bedCount: number; bedType: string | null };

/**
 * Dorm setup for the surf camp (admin/manager). Guests are assigned specific
 * beds from the booking page — this card only manages the inventory itself.
 */
export function DormsCard({ dorms, canManage }: { dorms: Dorm[]; canManage: boolean }) {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);

  async function createDorm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const form = new FormData(e.currentTarget);
    const res = await fetch('/api/dorms', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: form.get('name'),
        description: form.get('description') || undefined,
        nightlyPrice: Number(form.get('nightlyPrice')),
        totalBeds: Number(form.get('totalBeds')),
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(data.error || 'Failed to create dorm'); return; }
    toast.success('Dorm created');
    setShowCreate(false);
    router.refresh();
  }

  return (
    <Card>
      <CardContent className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <BedDouble className="h-4 w-4" /> Dorms &amp; beds
            <span className="font-normal text-slate-500">— inventory for surf-camp stays</span>
          </h3>
          {canManage && (
            <Button size="sm" onClick={() => setShowCreate(true)}>
              <Plus className="mr-1 h-4 w-4" /> Add dorm
            </Button>
          )}
        </div>

        {dorms.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">
            No dorms yet. Guests booking beds or packages online need at least one dorm to be allocated.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500">
                <tr><th className="py-2">Dorm</th><th>Type</th><th>Beds</th><th className="text-right">Price / night</th></tr>
              </thead>
              <tbody className="divide-y">
                {dorms.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="py-2 font-medium text-slate-900">{d.name}</td>
                    <td className="text-slate-600">{d.bedType || '—'}</td>
                    <td className="text-slate-600">{d.bedCount} numbered beds</td>
                    <td className="text-right font-medium">₹{Number(d.nightlyPrice).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>

      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader><DialogTitle>New dorm</DialogTitle></DialogHeader>
          <form onSubmit={createDorm} className="space-y-4">
            <div><Label htmlFor="d-name">Name</Label><Input id="d-name" name="name" required placeholder="Beach Dorm" /></div>
            <div><Label htmlFor="d-desc">Description</Label><Input id="d-desc" name="description" placeholder="Shared dorm steps from the break" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="d-price">Nightly price (₹)</Label><Input id="d-price" name="nightlyPrice" type="number" min={0} step="1" required defaultValue={600} /></div>
              <div><Label htmlFor="d-beds">Number of beds</Label><Input id="d-beds" name="totalBeds" type="number" min={1} max={100} required defaultValue={8} /></div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Create dorm'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
