'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { BedDouble, Loader2, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';

type Demand = {
  id: string;
  description: string;
  quantity: number;
  fulfilledQty: number;
  dormRoomId: string | null;
  dormName: string | null;
};

type Alloc = {
  id: string;
  bedId: string;
  bedLabel: string;
  dormName: string;
  status: string;
};

type Bed = {
  id: string;
  bedLabel: string;
  // Overlapping reservation on this bed during the booking's stay (if any)
  conflict: { allocationId: string; bookingId: string; guestName: string | null } | null;
  // This bed is already allocated to THIS booking
  ownAllocationId: string | null;
};

type Dorm = { id: string; name: string; beds: Bed[] };

/**
 * Bed allocation for ONE booking (receptionist flow).
 * Shows the booking's bed demand and lets staff assign specific numbered beds
 * for the booking's stay dates. Allocations notify the guest on WhatsApp.
 */
export function BookingBeds({
  bookingId,
  arrivalDate,
  departureDate,
  demand,
  allocations,
  dorms,
  canAllocate,
}: {
  bookingId: string;
  arrivalDate: string;
  departureDate: string;
  demand: Demand[];
  allocations: Alloc[];
  dorms: Dorm[];
  canAllocate: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  const totalNeeded = demand.reduce((n, d) => n + d.quantity, 0);
  const totalAllocated = demand.reduce((n, d) => n + Math.min(d.fulfilledQty, d.quantity), 0);
  const fullyAllocated = totalNeeded > 0 && totalAllocated >= totalNeeded;

  async function allocate(bedId: string) {
    setBusy(bedId);
    const res = await fetch('/api/bed-allocations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bedId, bookingId, checkInDate: arrivalDate, checkOutDate: departureDate }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { toast.error(data.error || 'Failed to allocate bed'); return; }
    toast.success('Bed allocated — guest notified on WhatsApp');
    router.refresh();
  }

  async function release(allocId: string) {
    setBusy(allocId);
    const res = await fetch(`/api/bed-allocations/${allocId}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { toast.error(data.error || 'Failed to release'); return; }
    toast.success('Bed released');
    router.refresh();
  }

  if (totalNeeded === 0 && allocations.length === 0) return null;

  return (
    <Card>
      <CardContent className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <BedDouble className="h-4 w-4" /> Beds
            {totalNeeded > 0 && (
              <Badge className={fullyAllocated ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}>
                {totalAllocated} of {totalNeeded} allocated
              </Badge>
            )}
          </h3>
          {totalNeeded > 0 && !fullyAllocated && canAllocate && (
            <p className="text-xs text-slate-500">Click a free bed to assign it to this guest for {arrivalDate} → {departureDate}</p>
          )}
        </div>

        {/* Demand lines (from the booking's BED_NIGHT items) */}
        {demand.length > 0 && (
          <div className="mb-3 space-y-1">
            {demand.map((d) => {
              const done = Math.min(d.fulfilledQty, d.quantity);
              return (
                <div key={d.id} className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-1.5 text-xs">
                  <span className="text-slate-700">{d.description}</span>
                  <span className={done >= d.quantity ? 'font-medium text-emerald-600' : 'font-medium text-amber-600'}>
                    {done}/{d.quantity} beds
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {dorms.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">No dorms configured — add one under Properties.</p>
        ) : (
          <div className="space-y-4">
            {dorms.map((dorm) => (
              <div key={dorm.id}>
                <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">{dorm.name}</div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-8">
                  {dorm.beds.map((bed) => {
                    const isOwn = !!bed.ownAllocationId;
                    const taken = !!bed.conflict && !isOwn;
                    return (
                      <button
                        key={bed.id}
                        disabled={!canAllocate || taken || busy !== null}
                        onClick={() => allocate(bed.id)}
                        className={`rounded-lg border p-2 text-left transition-colors ${
                          isOwn
                            ? 'border-emerald-400 bg-emerald-50'
                            : taken
                              ? 'border-slate-200 bg-slate-100'
                              : 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100'
                        } ${!canAllocate || taken ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                        title={
                          isOwn
                            ? 'Allocated to this booking'
                            : taken
                              ? `Booked by ${bed.conflict?.guestName || 'another guest'}`
                              : 'Free — click to allocate'
                        }
                      >
                        <div className="text-sm font-semibold text-slate-900">
                          {busy === bed.id ? <Loader2 className="h-4 w-4 animate-spin" /> : `Bed ${bed.bedLabel}`}
                        </div>
                        {isOwn ? (
                          <button
                            onClick={(e) => { e.stopPropagation(); if (bed.ownAllocationId) release(bed.ownAllocationId); }}
                            disabled={busy !== null}
                            className="mt-1 flex items-center gap-1 text-[10px] font-medium text-red-600 hover:underline"
                          >
                            <Undo2 className="h-3 w-3" /> Release
                          </button>
                        ) : taken ? (
                          <div className="truncate text-[11px] text-slate-500">{bed.conflict?.guestName || 'Reserved'}</div>
                        ) : (
                          <div className="text-[11px] text-emerald-600">Free</div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* This booking's allocations */}
        {allocations.length > 0 && (
          <div className="mt-4 border-t pt-3">
            <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Assigned to this guest</div>
            <div className="flex flex-wrap gap-2">
              {allocations.map((a) => (
                <span key={a.id} className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800">
                  {a.dormName} · Bed {a.bedLabel}
                  {canAllocate && (
                    <button
                      onClick={() => release(a.id)}
                      disabled={busy !== null}
                      className="text-red-500 hover:text-red-700"
                      title="Release"
                    >
                      {busy === a.id ? <Loader2 className="h-3 w-3 animate-spin" /> : '×'}
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
