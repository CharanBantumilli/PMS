import { NextRequest } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { publicError, publicOk } from '@/lib/public-api';
import { confirmWebsiteBookingPaid } from '@/lib/booking-actions';
import { timingSafeEqualStr } from '@/lib/crypto';

/**
 * Razorpay webhook for booking payments. Public (Razorpay calls it server to
 * server). Verifies the webhook signature when a webhook secret is configured,
 * then confirms the booking idempotently.
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();

  // Resolve org from the payment's notes (bookingId → booking → org)
  let event: any;
  try {
    event = JSON.parse(raw);
  } catch {
    return publicError('Invalid payload', 400);
  }

  if (event?.event !== 'payment.captured') {
    return publicOk({ ignored: true });
  }

  const entity = event?.payload?.payment?.entity || {};
  const orderId: string | undefined = entity.order_id;
  const paymentId: string | undefined = entity.id;
  const notes = entity.notes || {};
  const bookingId: string | undefined = notes.bookingId;
  if (!bookingId) return publicOk({ ignored: true, reason: 'no bookingId' });

  const booking = await prisma.booking.findFirst({
    where: { id: bookingId, deletedAt: null },
    select: { id: true, organizationId: true },
  });
  if (!booking) return publicOk({ ignored: true, reason: 'booking not found' });

  // Verify webhook signature if a secret is configured
  const rp = await prisma.integrationConfig.findUnique({
    where: { organizationId_type: { organizationId: booking.organizationId, type: 'RAZORPAY' } },
    select: { isEnabled: true, config: true },
  });
  const config = (rp?.config || {}) as Record<string, string>;
  const webhookSecret = config.webhookSecret;
  if (webhookSecret) {
    const signature = req.headers.get('x-razorpay-signature') || '';
    const expected = crypto.createHmac('sha256', webhookSecret).update(raw).digest('hex');
    if (!timingSafeEqualStr(expected, signature)) {
      return publicError('Invalid webhook signature', 401);
    }
  }

  await confirmWebsiteBookingPaid({
    organizationId: booking.organizationId,
    bookingId: booking.id,
    razorpayOrderId: orderId,
    razorpayPaymentId: paymentId,
  });

  return publicOk({ ok: true });
}
