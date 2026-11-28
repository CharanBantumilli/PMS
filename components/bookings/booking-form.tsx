'use client';

import { useEffect, useState, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { SelectHTML } from '@/components/ui/select-native';
import { Loader2, Plus, Upload, FileCheck, X, Eye, ShieldCheck, ShieldAlert, CalendarDays } from 'lucide-react';
import { validateIdNumber, formatIdNumber, ID_EXAMPLES } from '@/lib/validators';
import { PhoneInput } from '@/components/ui/phone-input';
import { SingleMonthCalendar } from '@/components/ui/single-month-calendar';
import toast from 'react-hot-toast';
import { formatCurrency, nightsBetween, sourceLabel, statusLabel, BOOKING_SOURCES, localDateISO } from '@/lib/utils';
import { matchDuplicateGuest, digitsOnly } from '@/lib/guest-match';

type Property = { id: string; name: string };
type Guest = { id: string; firstName: string; lastName: string; email: string | null; phone?: string | null };
type GuestDetail = Guest & { phone: string | null; idType: string | null; idNumber: string | null; idDocumentUrl: string | null };
type RatePlan = { id: string; name: string; basePrice: number };
type Unit = { id: string; name: string; number: string; status: string; unitType?: { name: string } | null };

const ID_TYPES = [
  { value: '', label: 'Select ID type…' },
  { value: 'AADHAR', label: 'Aadhar Card' },
  { value: 'PASSPORT', label: 'Passport' },
  { value: 'DRIVER_LICENSE', label: "Driver's License" },
  { value: 'VOTER_ID', label: 'Voter ID' },
  { value: 'PAN_CARD', label: 'PAN Card' },
  { value: 'NATIONAL_ID', label: 'National ID' },
  { value: 'SOCIAL_SECURITY', label: 'Social Security Card' },
  { value: 'MILITARY_ID', label: 'Military ID' },
  { value: 'OTHER', label: 'Other' },
];

export function BookingForm({
  properties, guests, ratePlans, defaultPropertyId, defaultUnitId, defaultArrivalDate, currency = 'USD',
}: {
  properties: Property[]; guests: Guest[]; ratePlans: RatePlan[];
  defaultPropertyId?: string; defaultUnitId?: string; defaultArrivalDate?: string; currency?: string;
}) {
  const router = useRouter();
  const [propertyId, setPropertyId] = useState(defaultPropertyId || properties[0]?.id || '');
  const [unitId, setUnitId] = useState(defaultUnitId || '');
  const [arrivalDate, setArrivalDate] = useState(defaultArrivalDate || new Date().toISOString().slice(0, 10));
  const [departureDate, setDepartureDate] = useState(() => {
    if (defaultArrivalDate) {
      const d = new Date(defaultArrivalDate);
      d.setDate(d.getDate() + 1);
      return d.toISOString().slice(0, 10);
    }
    return new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  });
  const [activeCalendar, setActiveCalendar] = useState<'arrival' | 'departure' | null>(null);
  const arrivalRef = useRef<HTMLDivElement>(null);
  const departureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeCalendar) return undefined;
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (activeCalendar === 'arrival' && arrivalRef.current && !arrivalRef.current.contains(target)) {
        setActiveCalendar(null);
      } else if (activeCalendar === 'departure' && departureRef.current && !departureRef.current.contains(target)) {
        setActiveCalendar(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [activeCalendar]);
  const [unitRate, setUnitRate] = useState('');
  const [adults, setAdults] = useState('1');
  const [children, setChildren] = useState('0');
  const [status, setStatus] = useState('CONFIRMED');
  const [source, setSource] = useState('DIRECT');
  const [specialRequests, setSpecialRequests] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [discount, setDiscount] = useState('');
  const [taxAmount, setTaxAmount] = useState('');
  const [ratePlanId, setRatePlanId] = useState('');
  const [units, setUnits] = useState<Unit[]>([]);
  const [loadingUnits, setLoadingUnits] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [showNewGuest, setShowNewGuest] = useState(false);
  const [newGuest, setNewGuest] = useState({ firstName: '', lastName: '', email: '', phone: '', idType: '', idNumber: '' });
  const [newGuestDocFile, setNewGuestDocFile] = useState<File | null>(null);
  const [newGuestDocUrl, setNewGuestDocUrl] = useState('');
  const [newGuestIdError, setNewGuestIdError] = useState('');
  const newGuestFileRef = useRef<HTMLInputElement>(null);

  function setOverrideIdTypeValue(nextType: string) {
    const formatted = formatIdNumber(nextType, overrideIdNumber);
    setOverrideIdType(nextType);
    setOverrideIdNumber(formatted);
    setOverrideIdError(nextType && formatted ? (validateIdNumber(nextType, formatted) || '') : '');
  }

  function setOverrideIdNumberValue(nextValue: string) {
    const formatted = formatIdNumber(overrideIdType, nextValue);
    setOverrideIdNumber(formatted);
    setOverrideIdError(overrideIdType && formatted ? (validateIdNumber(overrideIdType, formatted) || '') : '');
  }

  function setNewGuestIdTypeValue(nextType: string) {
    const formatted = formatIdNumber(nextType, newGuest.idNumber);
    setNewGuest({ ...newGuest, idType: nextType, idNumber: formatted });
    setNewGuestIdError(nextType && formatted ? (validateIdNumber(nextType, formatted) || '') : '');
  }

  function setNewGuestIdNumberValue(nextValue: string) {
    const formatted = formatIdNumber(newGuest.idType, nextValue);
    setNewGuest({ ...newGuest, idNumber: formatted });
    setNewGuestIdError(newGuest.idType && formatted ? (validateIdNumber(newGuest.idType, formatted) || '') : '');
  }

  const [selectedGuestId, setSelectedGuestId] = useState('');
  const [selectedGuestDetail, setSelectedGuestDetail] = useState<GuestDetail | null>(null);
  const [loadingGuest, setLoadingGuest] = useState(false);
  const [overrideIdType, setOverrideIdType] = useState('');
  const [overrideIdNumber, setOverrideIdNumber] = useState('');
  const [overrideIdError, setOverrideIdError] = useState('');
  const [overrideDocFile, setOverrideDocFile] = useState<File | null>(null);
  const [overrideDocUrl, setOverrideDocUrl] = useState('');
  const overrideFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!propertyId) { setUnits([]); return; }
    setLoadingUnits(true);
    const params = new URLSearchParams({ propertyId });
    if (arrivalDate) params.set('arrivalDate', arrivalDate);
    if (departureDate) params.set('departureDate', departureDate);
    fetch(`/api/units?${params}`).then((r) => r.json()).then((data) => {
      setUnits(data);
      setLoadingUnits(false);
    });
  }, [propertyId, arrivalDate, departureDate]);

  useEffect(() => {
    if (ratePlanId) {
      const r = ratePlans.find((x) => x.id === ratePlanId);
      if (r) setUnitRate(String(r.basePrice));
    }
  }, [ratePlanId, ratePlans]);

  useEffect(() => {
    if (!selectedGuestId || selectedGuestId === '__new__') {
      setSelectedGuestDetail(null);
      return;
    }
    setLoadingGuest(true);
    fetch(`/api/guests/${selectedGuestId}`).then((r) => r.json()).then((data) => {
      setSelectedGuestDetail(data);
      setOverrideIdType('');
      setOverrideIdNumber('');
      setOverrideDocFile(null);
      setOverrideDocUrl('');
      setLoadingGuest(false);
    }).catch(() => setLoadingGuest(false));
  }, [selectedGuestId]);

  // Guest picker search — falls back to the guests passed in by the page when the box is empty.
  const [guestList, setGuestList] = useState<Guest[]>(guests);
  const [guestQuery, setGuestQuery] = useState('');
  const [searchingGuests, setSearchingGuests] = useState(false);

  useEffect(() => {
    const q = guestQuery.trim();
    if (!q) { setGuestList(guests); return undefined; }
    let cancelled = false;
    setSearchingGuests(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/guests?q=${encodeURIComponent(q)}&pageSize=50`);
        const data = await res.json();
        if (cancelled) return;
        const list = Array.isArray(data?.data) ? data.data as Guest[] : null;
        if (list) {
          setGuestList(list);
          // One person found → pick them automatically, so nobody re-types a guest that already exists.
          if (list.length === 1) {
            setSelectedGuestId(list[0].id);
            setShowNewGuest(false);
          }
        }
      } catch { /* keep the list we already have */ }
      if (!cancelled) setSearchingGuests(false);
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [guestQuery, guests]);

  // While the inline "new guest" block is filled in, ask the API who already exists
  // (the in-memory list can be empty after a search that found nothing).
  const [dupCandidates, setDupCandidates] = useState<Guest[]>([]);
  useEffect(() => {
    if (!showNewGuest) { setDupCandidates([]); return undefined; }
    const { email, phone, firstName, lastName } = newGuest;
    const q = email.trim() || phone.trim()
      || (firstName.trim() && lastName.trim() ? `${firstName.trim()} ${lastName.trim()}` : '');
    if (!q) { setDupCandidates([]); return undefined; }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/guests?q=${encodeURIComponent(q)}&pageSize=20`);
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.data)) setDupCandidates(data.data);
      } catch { /* fall back to the in-memory candidates */ }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [showNewGuest, newGuest.email, newGuest.phone, newGuest.firstName, newGuest.lastName]);

  const guestOptions = useMemo(() => {
    if (!selectedGuestId || selectedGuestId === '__new__') return guestList;
    if (guestList.some((g) => g.id === selectedGuestId)) return guestList;
    const known = guests.find((g) => g.id === selectedGuestId)
      || (selectedGuestDetail
        ? { id: selectedGuestDetail.id, firstName: selectedGuestDetail.firstName, lastName: selectedGuestDetail.lastName, email: selectedGuestDetail.email, phone: selectedGuestDetail.phone }
        : null);
    return known ? [known, ...guestList] : guestList;
  }, [guestList, guests, selectedGuestId, selectedGuestDetail]);

  // The search found someone → creating a second record of the same person is not allowed.
  const createBlocked = !!guestQuery.trim() && guestList.length > 0;

  // Same check the API runs — surfaced while the "new guest" fields are being filled in.
  const possibleMatch = useMemo(() => {
    if (!showNewGuest) return null;
    const { firstName, lastName, email, phone } = newGuest;
    if (!firstName.trim() && !lastName.trim() && !email.trim() && !phone.trim()) return null;
    const pool = [...dupCandidates, ...guestList, ...guests];
    return matchDuplicateGuest(pool, newGuest)?.guest || null;
  }, [showNewGuest, newGuest, dupCandidates, guestList, guests]);

  function reuseGuest(g: { id: string; firstName?: string | null; lastName?: string | null }, opts?: { silent?: boolean }) {
    setSelectedGuestId(g.id);
    setShowNewGuest(false);
    setNewGuest({ firstName: '', lastName: '', email: '', phone: '', idType: '', idNumber: '' });
    setNewGuestIdError('');
    setNewGuestDocFile(null);
    setNewGuestDocUrl('');
    if (!opts?.silent) toast.success(`Using existing guest: ${g.firstName} ${g.lastName}`);
  }

  const nights = nightsBetween(arrivalDate, departureDate);
  const numUnitRate = Number(unitRate) || 0;
  const numAdults = Number(adults) || 1;
  const numChildren = Number(children) || 0;
  const numDiscount = Number(discount) || 0;
  const numTax = Number(taxAmount) || 0;
  const subtotal = nights * numUnitRate;
  const discountAmount = subtotal * numDiscount / 100;
  const taxAmountCalc = (subtotal - discountAmount) * numTax / 100;
  const total = Math.max(0, subtotal - discountAmount + taxAmountCalc);

  const guestHasId = selectedGuestDetail?.idType && selectedGuestDetail?.idNumber;
  const effectiveIdType = overrideIdType || selectedGuestDetail?.idType || '';
  const effectiveIdNumber = overrideIdNumber || selectedGuestDetail?.idNumber || '';
  const effectiveDocUrl = overrideDocUrl || selectedGuestDetail?.idDocumentUrl || '';
  const idVerified = !!effectiveIdType && !!effectiveIdNumber;
  const needsId = selectedGuestId && selectedGuestId !== '__new__' && !guestHasId && !showNewGuest;

  async function uploadFile(file: File): Promise<string> {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('folder', 'id-documents');
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data.url;
  }

  async function createGuestAndContinue(): Promise<string> {
    let docUrl = newGuestDocUrl;
    if (newGuestDocFile) {
      docUrl = await uploadFile(newGuestDocFile);
    }
    const payload: any = { firstName: newGuest.firstName, lastName: newGuest.lastName };
    if (newGuest.email) payload.email = newGuest.email;
    if (newGuest.phone) payload.phone = newGuest.phone;
    if (newGuest.idType) payload.idType = newGuest.idType;
    if (newGuest.idNumber) payload.idNumber = newGuest.idNumber;
    if (docUrl) payload.idDocumentUrl = docUrl;
    const res = await fetch('/api/guests', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok) {
      if (res.status === 409 && data.existingId) {
        setSelectedGuestId(data.existingId);
        setShowNewGuest(false);
        throw new Error(`${data.error} Selected ${data.existingName} instead — review the guest and create the booking again.`);
      }
      throw new Error(data.error || 'Could not create guest');
    }
    return data.id;
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (overrideIdType && overrideIdNumber) {
      const err = validateIdNumber(overrideIdType, overrideIdNumber);
      if (err) { setOverrideIdError(err); setSubmitting(false); return; }
    }
    if (showNewGuest && newGuest.idType && newGuest.idNumber) {
      const err = validateIdNumber(newGuest.idType, newGuest.idNumber);
      if (err) { setNewGuestIdError(err); setSubmitting(false); return; }
    }
    setSubmitting(true);
    try {
      const form = new FormData(e.currentTarget);
      let guestId = String(form.get('guestId') || '');
      if (guestId === '__new__') {
        // Hard stop: a matching guest already exists, so use them instead of creating a twin.
        if (possibleMatch) {
          reuseGuest(possibleMatch, { silent: true });
          throw new Error(`${possibleMatch.firstName} ${possibleMatch.lastName} already exists in your guests — selected them instead.`);
        }
        guestId = await createGuestAndContinue();
      }
      if (!guestId) throw new Error('Please select a guest');

      if (!showNewGuest && guestId !== '__new__' && !idVerified) {
        throw new Error('Guest ID verification is required. Please provide ID type and number before creating a booking.');
      }

      let finalDocUrl = effectiveDocUrl;
      if (overrideDocFile) {
        finalDocUrl = await uploadFile(overrideDocFile);
      }

      const body: any = {
        propertyId, unitId: unitId || null, guestId, ratePlanId: ratePlanId || null,
        arrivalDate, departureDate, adults: numAdults, children: numChildren, source, status,
        unitRate: numUnitRate, discount: numDiscount, taxAmount: numTax, specialRequests: specialRequests || null, internalNotes: internalNotes || null,
      };
      if (idVerified) {
        body.guestIdType = effectiveIdType;
        body.guestIdNumber = effectiveIdNumber;
        body.idDocumentUrl = finalDocUrl || null;
      }

      const res = await fetch('/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create booking');
      toast.success('Booking created');
      router.push(`/dashboard/reservations/bookings/${data.id}`);
      router.refresh();
    } catch (err: any) {
      toast.error(err.message);
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {/* Property + Dates + Room */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="col-span-2 space-y-1.5">
          <Label htmlFor="propertyId" required>Property</Label>
          <SelectHTML id="propertyId" required value={propertyId} onChange={(e) => { setPropertyId(e.target.value); setUnitId(''); }}>
            {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </SelectHTML>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="arrivalDate" required>Arrival</Label>
          <div className="relative" ref={arrivalRef}>
            <button type="button" id="arrivalDate" onClick={() => setActiveCalendar(activeCalendar === 'arrival' ? null : 'arrival')} className="flex w-full items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-left text-sm ring-offset-background hover:bg-accent hover:text-accent-foreground">
              <CalendarDays className="h-4 w-4 text-slate-500" />
              <span>{arrivalDate}</span>
            </button>
            {activeCalendar === 'arrival' && (
              <div className="absolute left-0 top-full z-50 mt-1">
                <SingleMonthCalendar
                  selected={arrivalDate}
                  onSelect={(d) => { setArrivalDate(d); if (d > departureDate) setDepartureDate(d); setActiveCalendar(null); }}
                  minDate={localDateISO()}
                />
              </div>
            )}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="departureDate" required>Departure</Label>
          <div className="relative" ref={departureRef}>
            <button type="button" id="departureDate" onClick={() => setActiveCalendar(activeCalendar === 'departure' ? null : 'departure')} className="flex w-full items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-left text-sm ring-offset-background hover:bg-accent hover:text-accent-foreground">
              <CalendarDays className="h-4 w-4 text-slate-500" />
              <span>{departureDate}</span>
              <span className="ml-auto text-xs text-slate-500">{nightsBetween(arrivalDate, departureDate)}n</span>
            </button>
            {activeCalendar === 'departure' && (
              <div className="absolute right-0 top-full z-50 mt-1">
                <SingleMonthCalendar
                  selected={departureDate}
                  onSelect={(d) => { setDepartureDate(d); setActiveCalendar(null); }}
                  minDate={arrivalDate}
                />
              </div>
            )}
          </div>
        </div>
        <div className="col-span-2 space-y-1.5">
          <Label htmlFor="unitId" required>Available rooms {units.length > 0 && <span className="text-xs font-normal text-slate-500">({units.length} available)</span>}</Label>
          <SelectHTML id="unitId" value={unitId} onChange={(e) => setUnitId(e.target.value)} disabled={loadingUnits}>
            <option value="">{loadingUnits ? 'Checking availability…' : 'Unassigned'}</option>
            {units.map((u) => <option key={u.id} value={u.id}>#{u.number} {u.name}{u.unitType ? ` — ${u.unitType.name}` : ''}</option>)}
          </SelectHTML>
          {arrivalDate && departureDate && units.length === 0 && !loadingUnits && (
            <p className="text-xs text-amber-600">No available rooms for these dates. Try different dates or mark as Unassigned.</p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="adults" required>Adults</Label>
          <Input id="adults" type="number" min={1} required value={adults} onChange={(e) => setAdults(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="children">Children</Label>
          <Input id="children" type="number" min={0} value={children} onChange={(e) => setChildren(e.target.value)} />
        </div>
      </div>

      {/* Guest Selection */}
      <div className="space-y-1.5">
        <Label htmlFor="guestId" required>Guest</Label>
        <div className="relative">
          <Input
            id="guestSearch"
            value={guestQuery}
            onChange={(e) => setGuestQuery(e.target.value)}
            placeholder="Search by name, email or phone…"
            className="pr-8"
          />
          {searchingGuests && <Loader2 className="absolute right-2.5 top-2.5 h-4 w-4 animate-spin text-slate-400" />}
        </div>
        <SelectHTML id="guestId" name="guestId" required defaultValue="" value={selectedGuestId} onChange={(e) => {
          setSelectedGuestId(e.target.value);
          setShowNewGuest(e.target.value === '__new__');
        }}>
          <option value="" disabled>Select a guest…</option>
          {guestOptions.map((g) => <option key={g.id} value={g.id}>{g.lastName}, {g.firstName}{g.email ? ` · ${g.email}` : ''}{g.phone ? ` · ${g.phone}` : ''}</option>)}
          <option value="__new__" disabled={createBlocked}>+ Create new guest</option>
        </SelectHTML>
        {guestQuery.trim() && guestOptions.length === 0 && !searchingGuests && (
          <p className="text-xs text-slate-500">No guests match “{guestQuery.trim()}”. Choose “+ Create new guest” below.</p>
        )}
        {createBlocked && (
          <p className="text-xs text-slate-500">Found an existing guest — pick them, or clear the search to add someone new.</p>
        )}
      </div>

      {/* Existing Guest — ID Verification */}
      {selectedGuestId && selectedGuestId !== '__new__' && !showNewGuest && (
        <div className="rounded-lg border bg-slate-50 p-3 space-y-3">
          {loadingGuest ? (
            <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading guest details…</div>
          ) : selectedGuestDetail ? (
            <>
              {guestHasId ? (
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 text-emerald-600 shrink-0" />
                  <div className="text-sm">
                    <span className="font-medium text-emerald-700">ID verified</span>
                    <span className="ml-2 text-slate-600">{selectedGuestDetail.idType?.replace('_', ' ')}</span>
                    <span className="ml-1 font-mono text-xs text-slate-500">{selectedGuestDetail.idNumber}</span>
                    {selectedGuestDetail.idDocumentUrl && (
                      <a href={selectedGuestDetail.idDocumentUrl} target="_blank" rel="noopener noreferrer" className="ml-2 text-slate-400 hover:text-slate-600"><Eye className="inline h-3 w-3" /></a>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="mt-0.5 h-4 w-4 text-amber-500 shrink-0" />
                    <div className="text-sm text-amber-700 font-medium">No ID on file — required for booking</div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <SelectHTML value={overrideIdType} onChange={(e) => setOverrideIdTypeValue(e.target.value)}>
                      {ID_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </SelectHTML>
                    <div>
                      <Input placeholder={overrideIdType ? (ID_EXAMPLES[overrideIdType] || 'ID number') : 'ID number'} value={overrideIdNumber} onChange={(e) => setOverrideIdNumberValue(e.target.value)} maxLength={50} className={overrideIdError ? 'border-red-500 focus-visible:ring-red-500' : ''} />
                      {overrideIdError && <p className="text-xs text-red-600 mt-1">{overrideIdError}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <input ref={overrideFileRef} type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) { setOverrideDocFile(file); setOverrideDocUrl(''); }
                    }} />
                    {overrideDocFile ? (
                      <div className="flex items-center gap-2 rounded-md border bg-white px-3 py-1.5 text-xs">
                        <FileCheck className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="flex-1 truncate max-w-[140px]">{overrideDocFile.name}</span>
                        <button type="button" onClick={() => setOverrideDocFile(null)} className="text-slate-400 hover:text-slate-600"><X className="h-3.5 w-3.5" /></button>
                      </div>
                    ) : overrideDocUrl ? (
                      <div className="flex items-center gap-2 rounded-md border bg-white px-3 py-1.5 text-xs">
                        <FileCheck className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="flex-1">Document uploaded</span>
                        <button type="button" onClick={() => { setOverrideDocUrl(''); setOverrideDocFile(null); }} className="text-slate-400 hover:text-slate-600"><X className="h-3.5 w-3.5" /></button>
                      </div>
                    ) : (
                      <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => overrideFileRef.current?.click()}>
                        <Upload className="mr-1.5 h-3 w-3" /> Upload ID copy
                      </Button>
                    )}
                    <span className="text-xs text-slate-500">JPEG, PNG or PDF — max 10 MB</span>
                  </div>
                </>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* New Guest (inline) */}
      {showNewGuest && (
        <div className="rounded-md border bg-slate-50 p-3 space-y-3">
          {possibleMatch && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2">
              <div className="text-sm text-amber-800">
                <span className="font-semibold">Already in your guests</span> — {possibleMatch.firstName} {possibleMatch.lastName}
                {possibleMatch.email ? <span> · {possibleMatch.email}</span> : null}
                {possibleMatch.phone ? <span> · {possibleMatch.phone}</span> : null}
                <span className="block text-xs text-amber-700">Select them below to continue; a duplicate cannot be created.</span>
              </div>
              <Button type="button" size="sm" variant="outline" className="h-7 border-amber-300 bg-white text-xs" onClick={() => reuseGuest(possibleMatch)}>
                Use this guest
              </Button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input placeholder="First name *" value={newGuest.firstName} onChange={(e) => setNewGuest({ ...newGuest, firstName: e.target.value })} />
            <Input placeholder="Last name *" value={newGuest.lastName} onChange={(e) => setNewGuest({ ...newGuest, lastName: e.target.value })} />
            <PhoneInput placeholder="Phone *" value={newGuest.phone} onChange={(phone) => setNewGuest({ ...newGuest, phone })} />
            <Input placeholder="Email" type="email" value={newGuest.email} onChange={(e) => setNewGuest({ ...newGuest, email: e.target.value })} />
          </div>
          <div className="border-t border-dashed border-slate-200 pt-3">
            <div className="mb-2 text-xs font-semibold text-slate-600 uppercase tracking-wide">Identity Verification *</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SelectHTML value={newGuest.idType} onChange={(e) => setNewGuestIdTypeValue(e.target.value)}>
                {ID_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </SelectHTML>
              <div>
                <Input placeholder={newGuest.idType ? (ID_EXAMPLES[newGuest.idType] || 'ID number') : 'ID number'} value={newGuest.idNumber} onChange={(e) => setNewGuestIdNumberValue(e.target.value)} maxLength={50} className={newGuestIdError ? 'border-red-500 focus-visible:ring-red-500' : ''} />
                {newGuestIdError && <p className="text-xs text-red-600 mt-1">{newGuestIdError}</p>}
              </div>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <input ref={newGuestFileRef} type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) { setNewGuestDocFile(file); setNewGuestDocUrl(''); }
              }} />
              {newGuestDocFile ? (
                <div className="flex items-center gap-2 rounded-md border bg-white px-3 py-1.5 text-xs">
                  <FileCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="flex-1 truncate max-w-[140px]">{newGuestDocFile.name}</span>
                  <button type="button" onClick={() => setNewGuestDocFile(null)} className="text-slate-400 hover:text-slate-600"><X className="h-3.5 w-3.5" /></button>
                </div>
              ) : newGuestDocUrl ? (
                <div className="flex items-center gap-2 rounded-md border bg-white px-3 py-1.5 text-xs">
                  <FileCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="flex-1">Document uploaded</span>
                  <a href={newGuestDocUrl} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-slate-600"><Eye className="h-3.5 w-3.5" /></a>
                  <button type="button" onClick={() => { setNewGuestDocUrl(''); setNewGuestDocFile(null); }} className="text-slate-400 hover:text-slate-600"><X className="h-3.5 w-3.5" /></button>
                </div>
              ) : (
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => newGuestFileRef.current?.click()}>
                  <Upload className="mr-1.5 h-3 w-3" /> Upload ID copy
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {!showNewGuest && (
        <div>
          <button
            type="button"
            disabled={createBlocked}
            title={createBlocked ? 'Clear the search to add a new guest' : undefined}
            className="text-xs font-medium text-slate-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:no-underline"
            onClick={() => { setShowNewGuest(true); setSelectedGuestId('__new__'); }}
          >
            <Plus className="inline h-3 w-3" /> Quick add guest
          </button>
        </div>
      )}

      {/* Rate + Pricing */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="ratePlanId" required>Rate plan</Label>
          <SelectHTML id="ratePlanId" value={ratePlanId} onChange={(e) => setRatePlanId(e.target.value)}>
            <option value="">Custom rate</option>
            {ratePlans.map((r) => <option key={r.id} value={r.id}>{r.name} · {formatCurrency(r.basePrice, currency)}</option>)}
          </SelectHTML>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="unitRate" required>Rate / night</Label>
          <Input id="unitRate" type="number" step="0.01" min={0} value={unitRate} onChange={(e) => setUnitRate(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="discount">Discount %</Label>
          <Input id="discount" type="number" step="0.01" min={0} max={100} value={discount} onChange={(e) => setDiscount(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="taxAmount">Tax %</Label>
          <Input id="taxAmount" type="number" step="0.01" min={0} max={100} value={taxAmount} onChange={(e) => setTaxAmount(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="status" required>Status</Label>
          <SelectHTML id="status" required value={status} onChange={(e) => setStatus(e.target.value)}>
            {['PENDING', 'CONFIRMED'].map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </SelectHTML>
          <p className="text-xs text-slate-500">Check-in, check-out, cancellation and no-show happen from the booking page.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="source">Source</Label>
          <SelectHTML id="source" value={source} onChange={(e) => setSource(e.target.value)}>
            {BOOKING_SOURCES.map((s) => <option key={s} value={s}>{sourceLabel(s)}</option>)}
          </SelectHTML>
        </div>
      </div>

      {/* Notes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="col-span-2 space-y-1.5">
          <Label htmlFor="specialRequests">Special requests</Label>
          <Textarea id="specialRequests" rows={2} value={specialRequests} onChange={(e) => setSpecialRequests(e.target.value)} />
        </div>
        <div className="col-span-2 space-y-1.5">
          <Label htmlFor="internalNotes">Internal notes</Label>
          <Textarea id="internalNotes" rows={2} value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} />
        </div>
      </div>

      {/* Price Summary */}
      <div className="rounded-md border bg-slate-50 p-3 text-sm">
        <div className="flex justify-between"><span>{nights} night{nights !== 1 ? 's' : ''} × {formatCurrency(numUnitRate, currency)}</span><span>{formatCurrency(subtotal, currency)}</span></div>
        {numDiscount > 0 && <div className="flex justify-between text-slate-600"><span>Discount ({numDiscount}%)</span><span>−{formatCurrency(discountAmount, currency)}</span></div>}
        {numTax > 0 && <div className="flex justify-between text-slate-600"><span>Tax ({numTax}%)</span><span>+{formatCurrency(taxAmountCalc, currency)}</span></div>}
        <div className="mt-1 flex justify-between border-t pt-1 text-base font-bold"><span>Total</span><span>{formatCurrency(total, currency)}</span></div>
      </div>

      {/* Submit */}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" disabled={submitting || (needsId && !idVerified)}>
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />} Create booking
        </Button>
      </div>
      {needsId && !idVerified && (
        <p className="text-xs text-amber-600 text-right">Please provide guest ID to continue</p>
      )}
    </form>
  );
}
