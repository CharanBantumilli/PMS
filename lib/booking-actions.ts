import { prisma } from './prisma';
import { createNotification } from './notifications';
import { sendWhatsAppTemplate } from './whatsapp';
import {
  resolveTemplateName,
  buildBookingConfirmationComponents,
  buildAadharUploadComponents,
} from './whatsapp-templates';

function siteBaseUrl(): string {
  return (process.env.BOOKING_SITE_URL || process.env.APP_URL || '').replace(/\/$/, '');
}

function fmtDate(d: Date | string): string {
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Mark a website booking as paid/confirmed and fire the confirmation WhatsApp
 * (booking confirmation + Aadhar upload link) plus in-app staff notifications.
 * Idempotent: safe to call multiple times (webhook + verify route).
 */
export async function confirmWebsiteBookingPaid(opts: {
  organizationId: string;
  bookingId: string;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
}): Promise<{ alreadyConfirmed: boolean }> {
  const { organizationId, bookingId } = opts;

  const booking = await prisma.booking.findFirst({
    where: { id: bookingId, organizationId, deletedAt: null },
    include: { guest: true },
  });
  if (!booking) return { alreadyConfirmed: false };

  const alreadyConfirmed = booking.status === 'CONFIRMED';

  if (!alreadyConfirmed) {
    await prisma.$transaction(async (tx) => {
      // Payment row created at order time (reference = order id)
      if (opts.razorpayOrderId) {
        await tx.payment.updateMany({
          where: { organizationId, bookingId, reference: opts.razorpayOrderId, status: 'PENDING' },
          data: {
            status: 'PAID',
            paidAt: new Date(),
            reference: opts.razorpayPaymentId || opts.razorpayOrderId,
            notes: opts.razorpayPaymentId ? `Razorpay payment ${opts.razorpayPaymentId}` : 'Paid',
          },
        });
      }
      await tx.booking.update({
        where: { id: bookingId },
        data: { status: 'CONFIRMED', paidAmount: booking.totalAmount, balance: 0 },
      });
      await tx.guest.update({
        where: { id: booking.guestId! },
        data: { totalStays: { increment: 1 }, totalSpent: { increment: booking.totalAmount } },
      }).catch(() => {});
    });
  }

  // Staff notification (once)
  if (!alreadyConfirmed) {
    const staff = await prisma.user.findMany({
      where: { organizationId, status: 'ACTIVE', role: { in: ['OWNER', 'ADMIN', 'MANAGER', 'RECEPTIONIST'] } },
      select: { id: true },
    });
    if (staff.length) {
      await createNotification({
        organizationId,
        userIds: staff.map((s) => s.id),
        type: 'BOOKING_NEW',
        title: 'New online booking paid',
        message: `${booking.confirmationCode} — ${booking.guest?.firstName || ''} ${booking.guest?.lastName || ''} · ₹${Number(booking.totalAmount)}`,
        priority: 'HIGH',
        entity: 'booking',
        entityId: booking.id,
        actionUrl: `/dashboard/reservations/bookings/${booking.id}`,
      });
    }
  }

  // WhatsApp (best-effort; never blocks the response)
  const phone = booking.guest?.phone;
  if (phone) {
    const firstName = booking.guest?.firstName || 'there';
    const config = await prisma.integrationConfig.findUnique({
      where: { organizationId_type: { organizationId, type: 'WHATSAPP' } },
      select: { isEnabled: true, config: true },
    }).catch(() => null);

    if (config?.isEnabled) {
      const cfg = config.config as any;
      try {
        const confTemplate = resolveTemplateName(cfg, 'templateBookingConfirmation');
        await sendWhatsAppTemplate({
          organizationId,
          to: phone,
          templateName: confTemplate,
          components: buildBookingConfirmationComponents({
            firstName,
            confirmationCode: booking.confirmationCode,
            guestCount: booking.adults,
            arrivalDate: fmtDate(booking.arrivalDate),
            total: Number(booking.totalAmount).toLocaleString('en-IN'),
          }),
        });
      } catch {}

      // Aadhar upload link
      const doc = await prisma.guestDocument.findFirst({
        where: { bookingId, docType: 'AADHAR' },
        select: { uploadToken: true, tokenExpiresAt: true },
      });
      if (doc?.uploadToken) {
        try {
          const uploadUrl = `${siteBaseUrl()}/upload/${doc.uploadToken}`;
          const uploadTemplate = resolveTemplateName(cfg, 'templateAadharUpload');
          await sendWhatsAppTemplate({
            organizationId,
            to: phone,
            templateName: uploadTemplate,
            components: buildAadharUploadComponents({
              firstName,
              confirmationCode: booking.confirmationCode,
              expiryDate: doc.tokenExpiresAt ? fmtDate(doc.tokenExpiresAt) : 'soon',
              uploadUrl,
            }),
          });
        } catch {}
      }
    }
  }

  return { alreadyConfirmed };
}
