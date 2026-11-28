import { NextRequest } from 'next/server';
import { z } from 'zod';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { publicError, publicOk, handleOptions } from '@/lib/public-api';
import { confirmWebsiteBookingPaid } from '@/lib/booking-actions';
import { timingSafeEqualStr } from '@/lib/crypto';

export async function OPTIONS() {
  return handleOptions();
}

const schema = z.object({
  org: z.string().min(1),
  bookingId: z.string().min(1),
  razorpay_order_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
});

/** Verify the Razorpay checkout signature and confirm the booking. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return publicError('Invalid input', 400);
  const d = parsed.data;

  const org = await prisma.organization.findFirst({ where: { slug: d.org, isActive: true }, select: { id: true } });
  if (!org) return publicError('Unknown booking site', 404);

  const booking = await prisma.booking.findFirst({
    where: { id: d.bookingId, organizationId: org.id, deletedAt: null },
    select: { id: true, confirmationCode: true, status: true, totalAmount: true, currency: true, arrivalDate: true, departureDate: true },
  });
  if (!booking) return publicError('Booking not found', 404);

  const rp = await prisma.integrationConfig.findUnique({
    where: { organizationId_type: { organizationId: org.id, type: 'RAZORPAY' } },
    select: { isEnabled: true, config: true },
  });
  const keySecret = (rp?.config as Record<string, string>)?.keySecret;
  if (!rp?.isEnabled || !keySecret) return publicError('Online payments are not configured', 400);

  // expected = HMAC_SHA256(order_id + '|' + payment_id, key_secret)
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${d.razorpay_order_id}|${d.razorpay_payment_id}`)
    .digest('hex');

  if (!timingSafeEqualStr(expected, d.razorpay_signature)) {
    return publicError('Payment signature verification failed', 400);
  }

  await confirmWebsiteBookingPaid({
    organizationId: org.id,
    bookingId: booking.id,
    razorpayOrderId: d.razorpay_order_id,
    razorpayPaymentId: d.razorpay_payment_id,
  });

  return publicOk({
    ok: true,
    confirmationCode: booking.confirmationCode,
    status: 'CONFIRMED',
    total: Number(booking.totalAmount),
    currency: booking.currency,
  });
}
