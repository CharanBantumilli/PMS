'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Plus, Pencil, Trash2, Loader2, Eye, EyeOff, Waves, Package as PackageIcon } from 'lucide-react';
import toast from 'react-hot-toast';

type SurfProduct = {
  id: string; name: string; description: string | null; level: string;
  pricePerSession: number; maxGroupSize: number | null; isActive: boolean;
  _count: { bookingItems: number };
};
type Pkg = {
  id: string; name: string; description: string | null; basePrice: number;
  bedNightsIncluded: number; surfSessionsIncluded: number; maxGuests: number;
  dormRoomId: string | null; isActive: boolean;
  dormRoom: { id: string; name: string } | null;
  _count: { bookingItems: number };
};
type Dorm = { id: string; name: string; totalBeds: number };

const LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'ALL_LEVELS'];

/**
 * Manage what customers see and can book on the public booking website:
 * surf lesson products and camp packages. Changes apply to future quotes;
 * existing bookings keep the prices captured at booking time.
 */
export function CatalogManager({
  products, packages, dorms, canEdit,
}: { products: SurfProduct[]; packages: Pkg[]; dorms: Dorm[]; canEdit: boolean }) {
  const [busy, setBusy] = useState(false);

  // Dialog state: which editor is open, null = closed
  const [productEditor, setProductEditor] = useState<SurfProduct | 'new' | null>(null);
  const [packageEditor, setPackageEditor] = useState<Pkg | 'new' | null>(null);

  async function call(url: string, method: string, body?: any) {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Request failed');
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function toggleProduct(p: SurfProduct) {
    try {
      await call(`/api/catalog/surf-products/${p.id}`, 'PATCH', { isActive: !p.isActive });
      toast.success(p.isActive ? `“${p.name}” hidden from website` : `“${p.name}” is now live on the website`);
      window.location.reload();
    } catch (e: any) { toast.error(e.message); }
  }

  async function togglePackage(p: Pkg) {
    try {
      await call(`/api/catalog/packages/${p.id}`, 'PATCH', { isActive: !p.isActive });
      toast.success(p.isActive ? `“${p.name}” hidden from website` : `“${p.name}” is now live on the website`);
      window.location.reload();
    } catch (e: any) { toast.error(e.message); }
  }

  async function removeProduct(p: SurfProduct) {
    if (!confirm(p._count.bookingItems > 0
      ? `“${p.name}” has ${p._count.bookingItems} booking line(s). It will be hidden from the website instead of deleted, so booking history stays intact. Continue?`
      : `Delete “${p.name}”? This cannot be undone.`)) return;
    try {
      const r = await call(`/api/catalog/surf-products/${p.id}`, 'DELETE');
      toast.success(r.hidden ? `“${p.name}” hidden from website` : `“${p.name}” deleted`);
      window.location.reload();
    } catch (e: any) { toast.error(e.message); }
  }

  async function removePackage(p: Pkg) {
    if (!confirm(p._count.bookingItems > 0
      ? `“${p.name}” has ${p._count.bookingItems} booking line(s). It will be hidden from the website instead of deleted, so booking history stays intact. Continue?`
      : `Delete “${p.name}”? This cannot be undone.`)) return;
    try {
      const r = await call(`/api/catalog/packages/${p.id}`, 'DELETE');
      toast.success(r.hidden ? `“${p.name}” hidden from website` : `“${p.name}” deleted`);
      window.location.reload();
    } catch (e: any) { toast.error(e.message); }
  }

  return (
    <Tabs defaultValue="surf">
      {!canEdit && (
        <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          View-only — only the owner can modify surf sessions and camp packages.
        </div>
      )}
      <TabsList>
        <TabsTrigger value="surf"><Waves className="mr-1.5 h-4 w-4" /> Surf sessions</TabsTrigger>
        <TabsTrigger value="packages"><PackageIcon className="mr-1.5 h-4 w-4" /> Camp packages</TabsTrigger>
      </TabsList>

      {/* ---------- Surf sessions ---------- */}
      <TabsContent value="surf">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm text-slate-600">Lessons customers can buy on the booking website. Quantity is chosen at booking; the instructor assigns exact dates &amp; times later.</p>
          {canEdit && (
            <Button size="sm" onClick={() => setProductEditor('new')} disabled={busy}>
              <Plus className="mr-1 h-4 w-4" /> New surf session
            </Button>
          )}
        </div>

        {products.length === 0 ? (
          <Card><CardContent className="py-12 text-center text-sm text-slate-500">
            No surf sessions yet — create the lessons you sell (e.g. Group Surf Lesson, Private Coaching).
          </CardContent></Card>
        ) : (
          <div className="rounded-lg border">
            <table className="w-full text-sm">
              <thead className="border-b bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Lesson</th><th>Level</th><th className="text-right">Price / session</th>
                  <th className="text-center">Bookings</th><th className="text-center">Website</th><th className="px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{p.name}</div>
                      {p.description && <div className="text-xs text-slate-500">{p.description}</div>}
                    </td>
                    <td className="text-slate-600">{p.level.replace('_', ' ')}</td>
                    <td className="text-right font-medium">₹{p.pricePerSession.toLocaleString('en-IN')}</td>
                    <td className="text-center text-slate-600">{p._count.bookingItems}</td>
                    <td className="text-center">
                      <Badge className={p.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}>
                        {p.isActive ? 'Live' : 'Hidden'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canEdit && (
                        <div className="inline-flex gap-1">
                          <Button variant="outline" size="sm" onClick={() => toggleProduct(p)} disabled={busy} title={p.isActive ? 'Hide from website' : 'Show on website'}>
                            {p.isActive ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => setProductEditor(p)} disabled={busy}><Pencil className="h-3.5 w-3.5" /></Button>
                          <Button variant="outline" size="sm" onClick={() => removeProduct(p)} disabled={busy}><Trash2 className="h-3.5 w-3.5 text-red-500" /></Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </TabsContent>

      {/* ---------- Camp packages ---------- */}
      <TabsContent value="packages">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm text-slate-600">Bundles of bed-nights and surf sessions at one price — the best-value option on your website.</p>
          {canEdit && (
            <Button size="sm" onClick={() => setPackageEditor('new')} disabled={busy}>
              <Plus className="mr-1 h-4 w-4" /> New package
            </Button>
          )}
        </div>

        {packages.length === 0 ? (
          <Card><CardContent className="py-12 text-center text-sm text-slate-500">
            No packages yet — bundle accommodation and coaching to increase bookings.
          </CardContent></Card>
        ) : (
          <div className="rounded-lg border">
            <table className="w-full text-sm">
              <thead className="border-b bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Package</th><th>Inclusions</th><th className="text-right">Price</th>
                  <th className="text-center">Bookings</th><th className="text-center">Website</th><th className="px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {packages.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{p.name}</div>
                      {p.description && <div className="text-xs text-slate-500">{p.description}</div>}
                    </td>
                    <td className="text-slate-600">
                      {p.bedNightsIncluded} bed-nights{p.dormRoom ? ` (${p.dormRoom.name})` : ''} + {p.surfSessionsIncluded} surf sessions
                      {p.maxGuests > 1 && ` · up to ${p.maxGuests} guests`}
                    </td>
                    <td className="text-right font-medium">₹{p.basePrice.toLocaleString('en-IN')}</td>
                    <td className="text-center text-slate-600">{p._count.bookingItems}</td>
                    <td className="text-center">
                      <Badge className={p.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}>
                        {p.isActive ? 'Live' : 'Hidden'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canEdit && (
                        <div className="inline-flex gap-1">
                          <Button variant="outline" size="sm" onClick={() => togglePackage(p)} disabled={busy} title={p.isActive ? 'Hide from website' : 'Show on website'}>
                            {p.isActive ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => setPackageEditor(p)} disabled={busy}><Pencil className="h-3.5 w-3.5" /></Button>
                          <Button variant="outline" size="sm" onClick={() => removePackage(p)} disabled={busy}><Trash2 className="h-3.5 w-3.5 text-red-500" /></Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </TabsContent>

      {productEditor && (
        <ProductEditor
          product={productEditor === 'new' ? null : productEditor}
          busy={busy}
          onClose={() => setProductEditor(null)}
          onSave={async (body, id) => {
            try {
              await call(id ? `/api/catalog/surf-products/${id}` : '/api/catalog/surf-products', id ? 'PATCH' : 'POST', body);
              toast.success(id ? 'Surf session updated' : 'Surf session created');
              window.location.reload();
            } catch (e: any) { toast.error(e.message); }
          }}
        />
      )}

      {packageEditor && (
        <PackageEditor
          pkg={packageEditor === 'new' ? null : packageEditor}
          dorms={dorms}
          busy={busy}
          onClose={() => setPackageEditor(null)}
          onSave={async (body, id) => {
            try {
              await call(id ? `/api/catalog/packages/${id}` : '/api/catalog/packages', id ? 'PATCH' : 'POST', body);
              toast.success(id ? 'Package updated' : 'Package created');
              window.location.reload();
            } catch (e: any) { toast.error(e.message); }
          }}
        />
      )}
    </Tabs>
  );
}

/* ---------------- Surf session editor ---------------- */

function ProductEditor({ product, busy, onClose, onSave }: {
  product: SurfProduct | null; busy: boolean; onClose: () => void;
  onSave: (body: any, id?: string) => void;
}) {
  const [form, setForm] = useState({
    name: product?.name || '',
    description: product?.description || '',
    level: product?.level || 'ALL_LEVELS',
    pricePerSession: product?.pricePerSession ?? 1500,
    maxGroupSize: product?.maxGroupSize ?? '',
    isActive: product?.isActive ?? true,
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    onSave({
      name: form.name.trim(),
      description: form.description.trim() || null,
      level: form.level,
      pricePerSession: Number(form.pricePerSession),
      maxGroupSize: form.maxGroupSize === '' ? null : Number(form.maxGroupSize),
      isActive: form.isActive,
    }, product?.id);
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{product ? 'Edit surf session' : 'New surf session'}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div><Label htmlFor="sp-name">Name <span className="text-red-500">*</span></Label>
            <Input id="sp-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Group Surf Lesson" /></div>
          <div><Label htmlFor="sp-desc">Description</Label>
            <Textarea id="sp-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="2-hour group lesson with equipment included" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="sp-level">Level</Label>
              <select id="sp-level" value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
                {LEVELS.map((l) => <option key={l} value={l}>{l.replace('_', ' ')}</option>)}
              </select></div>
            <div><Label htmlFor="sp-price">Price per session (₹) <span className="text-red-500">*</span></Label>
              <Input id="sp-price" type="number" min={0} step="1" required value={form.pricePerSession}
                onChange={(e) => setForm({ ...form, pricePerSession: Number(e.target.value) })} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="sp-group">Max group size <span className="text-slate-400 font-normal">(optional)</span></Label>
              <Input id="sp-group" type="number" min={1} max={50} value={form.maxGroupSize}
                onChange={(e) => setForm({ ...form, maxGroupSize: e.target.value === '' ? '' : Number(e.target.value) })} placeholder="—" /></div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="h-4 w-4" />
                Visible on booking website
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : product ? 'Save changes' : 'Create surf session'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Package editor ---------------- */

function PackageEditor({ pkg, dorms, busy, onClose, onSave }: {
  pkg: Pkg | null; dorms: Dorm[]; busy: boolean; onClose: () => void;
  onSave: (body: any, id?: string) => void;
}) {
  const [form, setForm] = useState({
    name: pkg?.name || '',
    description: pkg?.description || '',
    basePrice: pkg?.basePrice ?? 8999,
    bedNightsIncluded: pkg?.bedNightsIncluded ?? 5,
    surfSessionsIncluded: pkg?.surfSessionsIncluded ?? 4,
    dormRoomId: pkg?.dormRoomId ?? '',
    maxGuests: pkg?.maxGuests ?? 1,
    isActive: pkg?.isActive ?? true,
  });
  const [error, setError] = useState('');

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (form.bedNightsIncluded > 0 && !form.dormRoomId) {
      setError('Packages that include bed-nights need a dorm selected.');
      return;
    }
    onSave({
      name: form.name.trim(),
      description: form.description.trim() || null,
      basePrice: Number(form.basePrice),
      bedNightsIncluded: Number(form.bedNightsIncluded),
      surfSessionsIncluded: Number(form.surfSessionsIncluded),
      dormRoomId: form.dormRoomId || null,
      maxGuests: Number(form.maxGuests),
      isActive: form.isActive,
    }, pkg?.id);
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{pkg ? 'Edit package' : 'New camp package'}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div><Label htmlFor="pk-name">Name <span className="text-red-500">*</span></Label>
            <Input id="pk-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="5-Night Surf Camp" /></div>
          <div><Label htmlFor="pk-desc">Description</Label>
            <Textarea id="pk-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="5 bed-nights + 4 surf sessions" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="pk-price">Package price (₹) <span className="text-red-500">*</span></Label>
              <Input id="pk-price" type="number" min={0} step="1" required value={form.basePrice}
                onChange={(e) => setForm({ ...form, basePrice: Number(e.target.value) })} /></div>
            <div><Label htmlFor="pk-guests">Max guests</Label>
              <Input id="pk-guests" type="number" min={1} max={20} required value={form.maxGuests}
                onChange={(e) => setForm({ ...form, maxGuests: Number(e.target.value) })} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="pk-beds">Bed-nights included</Label>
              <Input id="pk-beds" type="number" min={0} max={365} value={form.bedNightsIncluded}
                onChange={(e) => setForm({ ...form, bedNightsIncluded: Number(e.target.value) })} /></div>
            <div><Label htmlFor="pk-surf">Surf sessions included</Label>
              <Input id="pk-surf" type="number" min={0} max={365} value={form.surfSessionsIncluded}
                onChange={(e) => setForm({ ...form, surfSessionsIncluded: Number(e.target.value) })} /></div>
          </div>
          <div><Label htmlFor="pk-dorm">Dorm for included bed-nights {form.bedNightsIncluded > 0 && <span className="text-red-500">*</span>}</Label>
            <select id="pk-dorm" value={form.dormRoomId} onChange={(e) => setForm({ ...form, dormRoomId: e.target.value })}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="">{form.bedNightsIncluded > 0 ? '— Select dorm —' : 'None (no bed-nights)'}</option>
              {dorms.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.totalBeds} beds)</option>)}
            </select>
            <p className="mt-1 text-xs text-slate-500">Bed availability for this package is checked against this dorm.</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="h-4 w-4" />
            Visible on booking website
          </label>
          {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : pkg ? 'Save changes' : 'Create package'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
