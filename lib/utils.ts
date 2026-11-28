import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Locales whose number grouping should follow local conventions (e.g. lakh/crore for INR)
const CURRENCY_LOCALES: Record<string, string> = {
  INR: 'en-IN',
  PKR: 'en-PK',
  BDT: 'en-IN',
  NPR: 'en-IN',
  LKR: 'en-IN',
};

export function currencyLocale(currency = 'USD') {
  return CURRENCY_LOCALES[String(currency || '').toUpperCase()] || 'en-US';
}

export function formatCurrency(amount: number | string, currency = 'USD') {
  const n = typeof amount === 'string' ? parseFloat(amount) : amount;
  const safe = Number.isFinite(n) ? n : 0;
  const cur = String(currency || 'USD').toUpperCase();
  try {
    return new Intl.NumberFormat(currencyLocale(cur), { style: 'currency', currency: cur }).format(safe);
  } catch {
    return `${cur} ${safe.toFixed(2)}`;
  }
}

function pad(n: number) { return String(n).padStart(2, '0'); }

export function formatDate(date: Date | string, opts?: Intl.DateTimeFormatOptions) {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    ...opts,
  }).format(d);
}

export function formatDateTime(date: Date | string) {
  const d = typeof date === 'string' ? new Date(date) : date;
  const day = String(d.getDate()).padStart(2, '0');
  const month = d.toLocaleString('en-IN', { month: 'short' });
  const year = d.getFullYear();
  let hours = d.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${day} ${month} ${year}, ${pad(hours)}:${pad(d.getMinutes())} ${ampm}`;
}

export function nightsBetween(arrival: Date | string, departure: Date | string) {
  const a = new Date(arrival);
  const d = new Date(departure);
  // Strip time components for date-only comparison (avoids DST issues)
  const aDate = new Date(a.getFullYear(), a.getMonth(), a.getDate());
  const dDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.max(0, Math.round((dDate.getTime() - aDate.getTime()) / 86400000));
}

export function daysFromNow(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

/** YYYY-MM-DD in local time — dates are stored at local midnight, so this matches what users see. */
export function localDateISO(date: Date | string = new Date()) {
  const d = typeof date === 'string' ? new Date(date) : date;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function generateCode(prefix = '', length = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < length; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return prefix ? `${prefix}-${s}` : s;
}

export function getInitials(name?: string | null) {
  if (!name) return '?';
  return name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export const STATUS_COLORS: Record<string, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-700',
  INVITED: 'bg-blue-100 text-blue-700',
  SUSPENDED: 'bg-red-100 text-red-700',
  PENDING_VERIFICATION: 'bg-amber-100 text-amber-700',
  VACANT_CLEAN: 'bg-emerald-100 text-emerald-700',
  VACANT_DIRTY: 'bg-amber-100 text-amber-700',
  OCCUPIED_CLEAN: 'bg-blue-100 text-blue-700',
  OCCUPIED_DIRTY: 'bg-orange-100 text-orange-700',
  INSPECTION: 'bg-purple-100 text-purple-700',
  OUT_OF_ORDER: 'bg-red-100 text-red-700',
  OUT_OF_SERVICE: 'bg-slate-200 text-slate-700',
  PENDING: 'bg-amber-100 text-amber-700',
  CONFIRMED: 'bg-blue-100 text-blue-700',
  CHECKED_IN: 'bg-emerald-100 text-emerald-700',
  CHECKED_OUT: 'bg-slate-100 text-slate-700',
  CANCELED: 'bg-red-100 text-red-700',
  NO_SHOW: 'bg-red-100 text-red-700',
  PAID: 'bg-emerald-100 text-emerald-700',
  PARTIAL: 'bg-amber-100 text-amber-700',
  REFUNDED: 'bg-slate-100 text-slate-700',
  FAILED: 'bg-red-100 text-red-700',
  SENT: 'bg-blue-100 text-blue-700',
  DRAFT: 'bg-slate-100 text-slate-700',
  OVERDUE: 'bg-red-100 text-red-700',
  VOID: 'bg-slate-200 text-slate-700',
  OPEN: 'bg-amber-100 text-amber-700',
  ASSIGNED: 'bg-blue-100 text-blue-700',
  IN_PROGRESS: 'bg-purple-100 text-purple-700',
  AWAITING_PARTS: 'bg-orange-100 text-orange-700',
  COMPLETED: 'bg-emerald-100 text-emerald-700',
};

export function statusLabel(s: string) {
  return s.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Text / border / dot tone for each unit status — used on the room cards. */
export const UNIT_STATUS_STYLE: Record<string, { text: string; border: string; dot: string }> = {
  VACANT_CLEAN: { text: 'text-emerald-700', border: 'border-emerald-300', dot: 'bg-emerald-500' },
  VACANT_DIRTY: { text: 'text-amber-700', border: 'border-amber-300', dot: 'bg-amber-500' },
  OCCUPIED_CLEAN: { text: 'text-blue-700', border: 'border-blue-300', dot: 'bg-blue-500' },
  OCCUPIED_DIRTY: { text: 'text-orange-700', border: 'border-orange-300', dot: 'bg-orange-500' },
  INSPECTION: { text: 'text-purple-700', border: 'border-purple-300', dot: 'bg-purple-500' },
  OUT_OF_ORDER: { text: 'text-red-700', border: 'border-red-300', dot: 'bg-red-500' },
  OUT_OF_SERVICE: { text: 'text-slate-600', border: 'border-slate-300', dot: 'bg-slate-400' },
};

export function unitStatusStyle(status: string) {
  return UNIT_STATUS_STYLE[status] || { text: 'text-slate-700', border: 'border-slate-300', dot: 'bg-slate-400' };
}

/** The only booking sources the app accepts, in menu order. */
export const BOOKING_SOURCES = ['PHONE', 'DIRECT', 'ONLINE', 'OTHER'] as const;

/**
 * Human readable labels for booking sources (enums read as CODE otherwise).
 * Legacy OTA / channel values are folded into the four sources we now offer
 * so anything already stored still renders sensibly.
 */
export const SOURCE_LABELS: Record<string, string> = {
  PHONE: 'Phone',
  DIRECT: 'Direct',
  ONLINE: 'Online',
  OTHER: 'Other',
  WALK_IN: 'Direct',
  EMAIL: 'Direct',
  BOOKING_COM: 'Online',
  AIRBNB: 'Online',
  EXPEDIA: 'Online',
  AGODA: 'Online',
  VRBO: 'Online',
};

export function sourceLabel(s: string) {
  return SOURCE_LABELS[s] || statusLabel(s);
}

/** Text / border / dot tone for each housekeeping task status — used on the task cards. */
export const HK_STATUS_STYLE: Record<string, { text: string; border: string; dot: string }> = {
  PENDING: { text: 'text-amber-700', border: 'border-amber-300', dot: 'bg-amber-500' },
  IN_PROGRESS: { text: 'text-blue-700', border: 'border-blue-300', dot: 'bg-blue-500' },
  COMPLETED: { text: 'text-emerald-700', border: 'border-emerald-300', dot: 'bg-emerald-500' },
  FAILED: { text: 'text-red-700', border: 'border-red-300', dot: 'bg-red-500' },
};

export function hkStatusStyle(status: string) {
  return HK_STATUS_STYLE[status] || { text: 'text-slate-700', border: 'border-slate-300', dot: 'bg-slate-400' };
}
