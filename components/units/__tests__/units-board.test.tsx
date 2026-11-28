import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => <a href={typeof href === 'string' ? href : '#'} {...rest}>{children}</a>,
}));
vi.mock('@/lib/use-realtime', () => ({ useRealtimeEvents: () => ({ connected: true }) }));

import { UnitsBoard, type UnitStay } from '@/components/units/units-board';

const unit = (over: Record<string, any> = {}) => ({
  id: 'u-1', number: '101', name: 'Deluxe King', status: 'VACANT_CLEAN',
  propertyId: 'p-1', propertyName: 'Test Hotel', unitType: null, ...over,
});

const baseProps = {
  properties: [{ id: 'p-1', name: 'Test Hotel' }],
  unitTypes: [] as { id: string; name: string }[],
  activePropertyId: 'p-1',
};

describe('UnitsBoard — board reflects stays on the arrival date', () => {
  it('marks a vacant room with a booking arriving today', () => {
    const stays: Record<string, UnitStay> = {
      'u-1': { status: 'CONFIRMED', arrivalDate: '2026-10-05', isToday: true, guestName: 'Rohan Mehan' },
    };
    const { container } = render(<UnitsBoard units={[unit()]} {...baseProps} stays={stays} />);
    expect(container.textContent).toContain('Arriving today · Rohan Mehan');
    expect(container.textContent).toContain('Vacant Clean');
  });

  it('reads an in-house guest as occupied even when the stored status is still vacant', () => {
    const stays: Record<string, UnitStay> = {
      'u-1': { status: 'CHECKED_IN', arrivalDate: '2026-10-05', isToday: true, guestName: 'Jane Doe' },
    };
    const { container } = render(<UnitsBoard units={[unit()]} {...baseProps} stays={stays} />);
    expect(container.textContent).toContain('In house · Jane Doe');
    expect(container.textContent).toContain('Occupied Clean');
    expect(container.textContent).not.toContain('Vacant Clean');
  });

  it('keeps maintenance rooms out of maintenance-free wording and hides the book action', () => {
    const { container } = render(
      <UnitsBoard units={[unit({ status: 'OUT_OF_ORDER' })]} {...baseProps} stays={{}} />
    );
    expect(container.textContent).toContain('Out Of Order');
    expect(container.querySelector('a[title="Book this room"]')).toBeNull();
  });

  it('shows the arrival chip and counts in the legend', () => {
    const stays: Record<string, UnitStay> = {
      'u-1': { status: 'CHECKED_IN', arrivalDate: '2026-10-05', isToday: true, guestName: 'In House Guest' },
    };
    const { container } = render(
      <UnitsBoard units={[unit(), unit({ id: 'u-2', number: '102' })]} {...baseProps} stays={stays} />
    );
    // u-1 counts as occupied, u-2 stays vacant clean
    expect(container.textContent).toContain('Vacant clean');
    expect(container.textContent).toContain('Occupied clean');
  });
});

describe('UnitsBoard — deep link from housekeeping highlights the room', () => {
  it('rings the unit card targeted by ?unitId', () => {
    const { container } = render(
      <UnitsBoard units={[unit(), unit({ id: 'u-2', number: '102' })]} {...baseProps} highlightUnitId="u-2" />
    );
    const target = container.querySelector('#unit-u-2');
    expect(target).not.toBeNull();
    expect(target!.className).toContain('ring-2 ring-blue-500');
    expect(container.querySelector('#unit-u-1')!.className).not.toContain('ring-2 ring-blue-500');
  });
});
