import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { publicError, publicOk, handleOptions } from '@/lib/public-api';

export async function OPTIONS() {
  return handleOptions();
}

/**
 * Lightweight, non-authenticated booking status for the customer confirmation
 * page. Requires the booking id + the guest's email as a soft gate.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const sp = req.nextUrl.searchParams;
  const org = await prisma.organization.findFirst({
    where: { slug: sp.get('org') || '', isActive: true },
    select: { id: true },
  });
  if (!org) return publicError('Unknown booking site', 404);
  const email = sp.get('email')?.trim().toLowerCase();
  if (!email) return publicError('Email required', 400);

  const booking = await prisma.booking.findFirst({
    where: { id: params.id, organizationId: org.id, deletedAt: null },
    include: {
      guest: { select: { firstName: true, lastName: true, email: true } },
      items: true,
      bedAllocations: { include: { bed: { include: { dormRoom: true } } } },
      surfAllocations: { include: { surfSession: { include: { instructor: { select: { name: true } } } } } },
    },
  });
  if (!booking) return publicError('Booking not found', 404);
  if ((booking.guest?.email || '').toLowerCase() !== email) return publicError('Booking not found', 404);

  return publicOk({
    confirmationCode: booking.confirmationCode,
    status: booking.status,
    arrivalDate: booking.arrivalDate,
    departureDate: booking.departureDate,
    nights: booking.nights,
    adults: booking.adults,
    total: Number(booking.totalAmount),
    paid: Number(booking.paidAmount),
    currency: booking.currency,
    guest: booking.guest ? { firstName: booking.guest.firstName, lastName: booking.guest.lastName } : null,
    items: booking.items.map((i) => ({ type: i.type, description: i.description, quantity: i.quantity, fulfilled: i.fulfilledQty })),
    beds: booking.bedAllocations.map((a) => ({
      bed: a.bed.bedLabel,
      dorm: a.bed.dormRoom.name,
      checkIn: a.checkInDate,
      checkOut: a.checkOutDate,
      status: a.status,
    })),
    surfSessions: booking.surfAllocations.map((a) => ({
      title: a.surfSession.title,
      date: a.surfSession.date,
      startTime: a.surfSession.startTime,
      endTime: a.surfSession.endTime,
      level: a.surfSession.level,
      instructor: a.surfSession.instructor?.name ?? null,
      location: a.surfSession.location,
      status: a.status,
    })),
  });
}
