import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => <a href={typeof href === 'string' ? href : '#'} {...rest}>{children}</a>,
}));
vi.mock('@/lib/use-realtime', () => ({ useRealtimeEvents: () => ({ connected: true }) }));

import { HousekeepingBoard } from '@/components/housekeeping/housekeeping-board';

const task = (over: Record<string, any> = {}) => ({
  id: 't-1',
  type: 'FULL_CLEAN',
  status: 'PENDING',
  priority: 5,
  notes: null,
  scheduledFor: null,
  startedAt: null,
  completedAt: null,
  unit: { id: 'u-1', number: '101', name: 'Deluxe' },
  property: { id: 'p-1', name: 'Test Hotel' },
  assignee: null,
  booking: null,
  ...over,
});

const props = {
  properties: [{ id: 'p-1', name: 'Test Hotel' }],
  units: [{ id: 'u-1', number: '101', name: 'Deluxe', propertyId: 'p-1' }],
  staff: [{ id: 's-1', name: 'Sakura' }],
};

describe('HousekeepingBoard — grid board shows every status', () => {
  it('renders the legend for pending, in progress, completed and failed', () => {
    const { container } = render(<HousekeepingBoard tasks={[task()]} {...props} />);
    for (const label of ['Pending', 'In progress', 'Completed', 'Failed']) {
      expect(container.textContent).toContain(label);
    }
  });

  it('keeps failed tasks on the board instead of dropping them', () => {
    const { container } = render(
      <HousekeepingBoard
        tasks={[
          task(),
          task({ id: 't-2', status: 'FAILED', type: 'INSPECTION', priority: 9 }),
          task({ id: 't-3', status: 'IN_PROGRESS' }),
          task({ id: 't-4', status: 'COMPLETED', completedAt: '2026-10-05T06:00:00.000Z', duration: 25 }),
        ]}
        {...props}
      />
    );
    expect(container.textContent).toContain('Inspection');
    expect(container.textContent).not.toContain('25m'); // completed work is cleared away
    expect(screen.getAllByText('Failed').length).toBeGreaterThan(0);
  });

  it('offers the right next action for each status', () => {
    render(
      <HousekeepingBoard
        tasks={[
          task({ id: 'p-1' }),
          task({ id: 'p-2', status: 'IN_PROGRESS' }),
          task({ id: 'p-3', status: 'FAILED' }),
          task({ id: 'p-4', status: 'COMPLETED', completedAt: '2026-10-05T06:00:00.000Z' }),
        ]}
        {...props}
        initialShowCompleted
      />
    );
    expect(screen.getAllByRole('button', { name: /Start/ }).length).toBe(1);
    expect(screen.getAllByRole('button', { name: /Done/ }).length).toBe(1);
    expect(screen.getAllByRole('button', { name: /Reopen/ }).length).toBe(2);
  });
});

describe('HousekeepingBoard — completed work clears off the board', () => {
  it('hides completed cards by default and counts them in the legend', () => {
    const { container } = render(
      <HousekeepingBoard
        tasks={[
          task({ id: 't-1' }),
          task({ id: 't-2', status: 'COMPLETED', completedAt: '2026-10-05T06:00:00.000Z', duration: 15 }),
        ]}
        {...props}
        completedTotal={7}
      />
    );
    expect(container.textContent).toContain('#101'); // open work stays
    expect(container.textContent).not.toContain('15m'); // finished work is gone
    const legend = screen.getByRole('button', { name: /Completed/ });
    expect(legend.textContent).toContain('7');
    expect(legend.textContent).toContain('hidden');
  });

  it('reveals completed cards when the Completed chip is toggled', () => {
    const { container } = render(
      <HousekeepingBoard
        tasks={[
          task({ id: 't-1' }),
          task({ id: 't-2', status: 'COMPLETED', completedAt: '2026-10-05T06:00:00.000Z', duration: 15 }),
        ]}
        {...props}
        completedTotal={1}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Completed/ }));
    expect(container.textContent).toContain('15m');
    expect(screen.getByRole('button', { name: /Completed/ }).textContent).toContain('shown');
  });

  it('clears a task from the board the moment it is completed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) }) as any));
    const { container } = render(
      <HousekeepingBoard
        tasks={[task({ id: 't-1', status: 'IN_PROGRESS', unit: { id: 'u-1', number: '101', name: 'Deluxe' } })]}
        {...props}
      />
    );
    expect(container.textContent).toContain('#101');
    fireEvent.click(screen.getByRole('button', { name: /Done/ }));
    await waitFor(() => expect(container.textContent).not.toContain('#101'));
    vi.unstubAllGlobals();
  });
});

describe('HousekeepingBoard — links out to rooms, bookings and the calendar', () => {
  it('links the room number to the units board and the property to its filtered board', () => {
    render(
      <HousekeepingBoard
        tasks={[task({ booking: { id: 'b-1', confirmationCode: 'B-123', guest: { firstName: 'A', lastName: 'B' } } })]}
        {...props}
      />
    );
    expect(screen.getByRole('link', { name: '#101' })).toHaveAttribute('href', '/dashboard/properties/units?unitId=u-1');
    expect(screen.getByRole('link', { name: 'Test Hotel' })).toHaveAttribute('href', '/dashboard/properties/units?propertyId=p-1');
    expect(screen.getByRole('link', { name: 'B-123' })).toHaveAttribute('href', '/dashboard/reservations/bookings/b-1');
    expect(screen.getByRole('link', { name: /Calendar/ })).toHaveAttribute('href', '/dashboard/reservations/calendar');
  });

  it('drops the noisy icons and priority chips from the cards', () => {
    const { container } = render(<HousekeepingBoard tasks={[task({ priority: 9 })]} {...props} />);
    expect(container.textContent).not.toContain('P9');
    expect(container.querySelector('svg.lucide-map-pin')).toBeNull();
    expect(container.querySelector('svg.lucide-user')).toBeNull();
    expect(container.querySelector('svg.lucide-sparkles')).toBeNull();
  });

  it('offers header links to units & rooms, bookings and the calendar', () => {
    render(<HousekeepingBoard tasks={[task()]} {...props} activePropertyId="p-1" />);
    expect(screen.getByRole('link', { name: /Units & rooms/ })).toHaveAttribute(
      'href',
      '/dashboard/properties/units?propertyId=p-1'
    );
    expect(screen.getByRole('link', { name: /Bookings/ })).toHaveAttribute('href', '/dashboard/reservations/bookings');
    expect(screen.getByRole('link', { name: /Calendar/ })).toHaveAttribute(
      'href',
      '/dashboard/reservations/calendar?propertyId=p-1'
    );
  });
});
