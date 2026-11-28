'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Loader2, Plus } from 'lucide-react';
import toast from 'react-hot-toast';

type Term = { id: string; version: number; title: string; content: string; isActive: boolean; createdAt: string };

export default function TermsAdminPage() {
  const [terms, setTerms] = useState<Term[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    const res = await fetch('/api/terms', { cache: 'no-store' });
    const data = res.ok ? await res.json() : [];
    setTerms(Array.isArray(data) ? data : []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function publish(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const form = new FormData(e.currentTarget);
    const res = await fetch('/api/terms', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: form.get('title'),
        content: form.get('content'),
        publish: form.get('publish') === 'on',
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { toast.error(data.error || 'Failed'); return; }
    toast.success('Terms saved');
    setShowForm(false);
    load();
  }

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Terms &amp; Conditions</h1>
          <p className="text-sm text-slate-600">Customers must accept the published version during booking.</p>
        </div>
        <Button onClick={() => setShowForm((s) => !s)}><Plus className="mr-1 h-4 w-4" /> New version</Button>
      </div>

      {showForm && (
        <Card>
          <CardContent className="p-4">
            <form onSubmit={publish} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="ttitle" required>Title</Label>
                <Input id="ttitle" name="title" required placeholder="Surf Camp Booking Terms" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tcontent" required>Content</Label>
                <Textarea id="tcontent" name="content" required rows={8} placeholder="Full terms text shown to customers…" />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" name="publish" defaultChecked className="h-4 w-4" /> Publish (make active for new bookings)
              </label>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
                <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Save</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <Card><CardContent className="py-10 text-center text-sm text-slate-500">Loading…</CardContent></Card>
      ) : terms.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-slate-500">No terms yet. Publish a version so customers can book.</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {terms.map((t) => (
            <Card key={t.id}>
              <CardContent className="flex items-start justify-between gap-3 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">v{t.version}</span>
                    {t.isActive && <Badge variant="success">Active</Badge>}
                  </div>
                  <p className="text-sm text-slate-700">{t.title}</p>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-500">{t.content}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
