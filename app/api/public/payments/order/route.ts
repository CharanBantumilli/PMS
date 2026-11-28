import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { publicError, publicOk, handleOptions } from '@/lib/public-api';

export async function OPTIONS() {
  return handleOptions();
}

const schema = z.object({
  org: z.string().min(1),
  bookingId: z.string().min(1),
});

/** Create a Razorpay order for a PENDING public booking and record it. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return publicError('Invalid input', 400);
  const { org: orgSlug, bookingId } = parsed.data;

  const org = await prisma.organization.findFirst({ where: { slug: orgSlug, isActive: true }, select: { id: true } });
  if (!org) return publicError('Unknown booking site', 404);

  const booking = await prisma.booking.findFirst({
    where: { id: bookingId, organizationId: org.id, deletedAt: null },
    select: { id: true, confirmationCode: true, status: true, totalAmount: true, currency: true },
  });
  if (!booking) return publicError('Booking not found', 404);
  if (booking.status !== 'PENDING') return publicError('Booking is not awaiting payment', 400);

  const rp = await prisma.integrationConfig.findUnique({
    where: { organizationId_type: { organizationId: org.id, type: 'RAZORPAY' } },
  });
  if (!rp || !rp.isEnabled) return publicError('Online payments are not configured', 400);
  const config = rp.config as Record<string, string>;
  if (!config.keyId || !config.keySecret) return publicError('Online payments are not configured', 400);

  try {
    const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');
    const amountInPaise = Math.round(Number(booking.totalAmount) * 100);
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: amountInPaise,
        currency: booking.currency || 'INR',
        receipt: booking.confirmationCode,
        notes: { bookingId: booking.id, organizationId: org.id },
      }),
      signal: AbortSignal.timeout(15000),
    });
    const order = await res.json();
    if (!res.ok) {
      return publicError(order?.error?.description || 'Could not start payment', 400);
    }

    // Record a PENDING payment tied to this order
    await prisma.payment.create({
      data: {
        organizationId: org.id,
        bookingId: booking.id,
        amount: booking.totalAmount,
        currency: booking.currency || 'INR',
        method: 'RAZORPAY',
        status: 'PENDING',
        reference: order.id,
        notes: 'Awaiting Razorpay payment',
      },
    });

    return publicOk({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: config.keyId,
      bookingId: booking.id,
      confirmationCode: booking.confirmationCode,
    });
  } catch (e: any) {
    console.error('razorpay order error', e);
    return publicError('Could not start payment', 500);
  }
}
