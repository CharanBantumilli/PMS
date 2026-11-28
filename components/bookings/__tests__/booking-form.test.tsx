import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }));
vi.mock('@/lib/use-realtime', () => ({ useRealtimeEvents: () => ({ connected: false }) }));

import { BookingForm } from '@/components/bookings/booking-form';

const guests = [
  { id: 'g-1', firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com', phone: '+919000000001' },
];

function setup() {
  return render(
    <BookingForm
      properties={[{ id: 'p-1', name: 'Test Hotel' }]}
      guests={guests}
      ratePlans={[]}
      currency="INR"
    />
  );
}

function makeFetch() {
  return vi.fn(async (input: any) => {
    const url = String(input);
    if (url.startsWith('/api/guests?')) {
      const raw = url.split('q=')[1] || '';
      const q = decodeURIComponent(raw.split('&')[0]).toLowerCase();
      const hits = guests.filter((g) =>
        `${g.firstName} ${g.lastName} ${g.email || ''} ${g.phone || ''}`.toLowerCase().includes(q)
      );
      return { ok: true, json: async () => ({ data: hits }) } as any;
    }
    if (url.startsWith('/api/guests/')) return { ok: true, json: async () => guests[0] } as any;
    return { ok: true, json: async () => [] } as any;
  });
}

beforeEach(() => {
  vi.stubGlobal('fetch', makeFetch());
});

describe('BookingForm — booking source labels', () => {
  it('offers exactly Phone, Direct, Online and Other', () => {
    setup();
    const source = screen.getByLabelText('Source');
    const options = Array.from(source.querySelectorAll('option')).map((o) => o.textContent);
    expect(options).toEqual(['Phone', 'Direct', 'Online', 'Other']);
    expect(options).not.toContain('Walk-in');
    expect(options).not.toContain('Booking.com');
    expect(options).not.toContain('DIRECT');
  });

  it('falls back to the four sources when an older value is stored', async () => {
    const { sourceLabel } = await import('@/lib/utils');
    expect(sourceLabel('BOOKING_COM')).toBe('Online');
    expect(sourceLabel('WALK_IN')).toBe('Direct');
    expect(sourceLabel('PHONE')).toBe('Phone');
    expect(sourceLabel('DIRECT')).toBe('Direct');
  });
});

describe('BookingForm — duplicate guest prevention', () => {
  it('suggests an existing guest while a new one is being typed', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /Quick add guest/ }));
    fireEvent.change(screen.getByPlaceholderText('First name *'), { target: { value: 'Jane' } });
    fireEvent.change(screen.getByPlaceholderText('Last name *'), { target: { value: 'Doe' } });

    expect(await screen.findByText(/Already in your guests/)).toBeInTheDocument();
    expect(screen.getByText(/Jane Doe/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Use this guest' }));
    await waitFor(() => expect(screen.queryByText(/Already in your guests/)).toBeNull());
    expect(screen.getByLabelText(/^Guest/)).toHaveValue('g-1');
  });

  it('keeps a different person with the same name but other contact details', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /Quick add guest/ }));
    fireEvent.change(screen.getByPlaceholderText('First name *'), { target: { value: 'Jane' } });
    fireEvent.change(screen.getByPlaceholderText('Last name *'), { target: { value: 'Doe' } });
    fireEvent.change(screen.getByPlaceholderText('Email'), { target: { value: 'other@example.com' } });
    expect(screen.queryByText(/Already in your guests/)).toBeNull();
  });
});

describe('BookingForm — search auto-selects and blocks duplicates', () => {
  it('selects the only guest matching the search', async () => {
    setup();
    fireEvent.change(screen.getByPlaceholderText(/Search by name, email or phone/), { target: { value: 'jane@example.com' } });
    await waitFor(() => expect(screen.getByLabelText(/^Guest/)).toHaveValue('g-1'), { timeout: 3000 });
  });

  it('disables “Create new guest” and Quick add while a match is shown', async () => {
    setup();
    fireEvent.change(screen.getByPlaceholderText(/Search by name, email or phone/), { target: { value: 'jane' } });
    await waitFor(() => expect(screen.getByRole('option', { name: '+ Create new guest' })).toBeDisabled(), { timeout: 3000 });
    expect(screen.getByRole('button', { name: /Quick add guest/ })).toBeDisabled();
  });

  it('refuses to create a guest that already exists', async () => {
    const { container } = setup();
    fireEvent.click(screen.getByRole('button', { name: /Quick add guest/ }));
    fireEvent.change(screen.getByPlaceholderText('Email'), { target: { value: 'jane@example.com' } });
    expect(await screen.findByText(/Already in your guests/)).toBeInTheDocument();

    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(screen.getByLabelText(/^Guest/)).toHaveValue('g-1'));

    const postCalls = (fetch as any).mock.calls.filter((c: any[]) => String(c[0]) === '/api/guests' && c[1]?.method === 'POST');
    expect(postCalls).toHaveLength(0);
  });
});

describe('BookingForm — status options at creation', () => {
  it('offers only Pending and Confirmed', () => {
    setup();
    const status = screen.getByLabelText(/^Status/);
    const options = Array.from(status.querySelectorAll('option')).map((o) => o.value);
    expect(options).toEqual(['PENDING', 'CONFIRMED']);
    expect(options).not.toContain('CHECKED_IN');
    expect(options).not.toContain('CANCELED');
    expect(options).not.toContain('NO_SHOW');
  });
});

describe('BookingForm — important fields carry a *', () => {
  it('stars available rooms, adults, rate plan, rate / night and status', () => {
    setup();
    const labels = Array.from(document.querySelectorAll('[role="label"]'));
    ['Available rooms', 'Adults', 'Rate plan', 'Rate / night', 'Status'].forEach((name) => {
      const label = labels.find((l) => l.textContent?.trim().startsWith(name));
      expect(label, `label "${name}"`).toBeTruthy();
      expect(label!.textContent, `label "${name}"`).toContain('*');
    });
  });
});

describe('BookingForm — ID number formatting', () => {
  it('groups an Aadhar number while typing and rejects a bad one', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /Quick add guest/ }));
    const idTypeSelect = screen.getAllByRole('combobox').find((s) =>
      Array.from(s.querySelectorAll('option')).some((o) => o.value === 'AADHAR')
    )!;
    fireEvent.change(idTypeSelect, { target: { value: 'AADHAR' } });
    const idInput = screen.getByPlaceholderText('1234 5678 9012');
    fireEvent.change(idInput, { target: { value: '123456789012' } });
    expect(idInput).toHaveValue('1234 5678 9012');

    fireEvent.change(idInput, { target: { value: '12345' } });
    await waitFor(() => expect(screen.getByText(/Invalid aadhar format/i)).toBeInTheDocument());
  });
});
