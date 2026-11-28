import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { resolveOrgBySlug, quoteCart, getActiveTerms, nightsBetween, type CartInput } from '@/lib/public-booking';
import { publicError, publicOk, handleOptions, clientIp, userAgent } from '@/lib/public-api';
import { generateCode } from '@/lib/utils';
import { generateUploadToken } from '@/lib/crypto';

export async function OPTIONS() {
  return handleOptions();
}

const schema = z.object({
  org: z.string().min(1),
  guest: z.object({
    firstName: z.string().min(1).max(60),
    lastName: z.string().min(1).max(60),
    email: z.string().email().optional().or(z.literal('')),
    phone: z.string().min(6).max(20),
  }),
  arrivalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(1).max(20).optional(),
  cart: z.object({
    dormRoomId: z.string().optional().nullable(),
    bedCount: z.number().int().min(0).max(20).optional(),
    surfItems: z.array(z.object({ surfProductId: z.string(), quantity: z.number().int().min(1).max(50) })).optional(),
    packageId: z.string().optional().nullable(),
  }),
  terms: z.object({
    accepted: z.literal(true),
    version: z.number().int(),
  }),
});

const AADHAR_LINK_TTL_DAYS = 7;

/** Create a public (website) booking in PENDING state, awaiting payment. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return publicError(parsed.error.issues[0]?.message || 'Invalid input', 400);
  const d = parsed.data;

  const org = await resolveOrgBySlug(d.org);
  if (!org) return publicError('Unknown booking site', 404);

  if (nightsBetween(d.arrivalDate, d.departureDate) < 1) {
    return publicError('Departure must be after arrival', 400);
  }

  // Terms must be accepted at the currently-active version
  const activeTerms = await getActiveTerms(org.id);
  if (!activeTerms) return publicError('Terms & conditions are not published yet', 400);
  if (d.terms.version !== activeTerms.version) {
    return publicError('Terms & conditions have changed — please review and accept again', 409);
  }

  // Authoritative server-side pricing
  let quote;
  try {
    quote = await quoteCart({
      organizationId: org.id,
      arrivalDate: d.arrivalDate,
      departureDate: d.departureDate,
      cart: d.cart as CartInput,
    });
  } catch (e: any) {
    const map: Record<string, string> = {
      INVALID_DATES: 'Departure must be after arrival',
      EMPTY_CART: 'Please select at least one item',
      DORM_NOT_FOUND: 'Selected dorm is not available',
      BEDS_NO_DORM: 'Please select a dorm for your beds',
      PACKAGE_NOT_FOUND: 'Selected package is not available',
      PACKAGE_NO_DORM: 'This package needs a stay but no dorm is configured — please contact us',
      SURF_PRODUCT_NOT_FOUND: 'Selected surf lesson is not available',
      INSUFFICIENT_BEDS: 'Not enough beds available for those dates',
      PACKAGE_EXCLUSIVE: 'A camp package already includes beds and surf sessions — remove the individual beds/lessons, or remove the package',
    };
    return publicError(map[e?.message] || 'Could not price your selection', 400);
  }

  const property = await prisma.property.findFirst({
    where: { organizationId: org.id, isActive: true, deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (!property) return publicError('This booking site is not fully configured', 400);

  const email = d.guest.email?.trim() || null;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Re-check bed availability inside the transaction (defensive). Driven by
      // the quote's BED_NIGHT lines so package-derived beds are included too.
      const bedDemand: Record<string, number> = {};
      for (const line of quote.lines) {
        if (line.type === 'BED_NIGHT' && line.refId) {
          bedDemand[line.refId] = (bedDemand[line.refId] || 0) + line.quantity;
        }
      }
      const arrival = new Date(d.arrivalDate); arrival.setUTCHours(0, 0, 0, 0);
      const departure = new Date(d.departureDate); departure.setUTCHours(0, 0, 0, 0);
      for (const dormId of Object.keys(bedDemand)) {
        const needed = bedDemand[dormId];
        const dorm = await tx.dormRoom.findFirst({ where: { id: dormId, organizationId: org.id } });
        if (!dorm) throw new Error('DORM_NOT_FOUND');
        const overlapping = await tx.bookingItem.findMany({
          where: {
            type: 'BED_NIGHT',
            refDormRoomId: dormId,
            booking: {
              organizationId: org.id,
              deletedAt: null,
              status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
              arrivalDate: { lt: departure },
              departureDate: { gt: arrival },
            },
          },
          select: { quantity: true, booking: { select: { arrivalDate: true, departureDate: true } } },
        });
        let maxUsed = 0;
        for (let day = new Date(arrival); day < departure; day.setUTCDate(day.getUTCDate() + 1)) {
          let used = 0;
          for (const it of overlapping) {
            const bA = new Date(it.booking.arrivalDate); bA.setUTCHours(0, 0, 0, 0);
            const bD = new Date(it.booking.departureDate); bD.setUTCHours(0, 0, 0, 0);
            if (day >= bA && day < bD) used += it.quantity;
          }
          if (used > maxUsed) maxUsed = used;
        }
        if (dorm.totalBeds - maxUsed < needed) throw new Error('INSUFFICIENT_BEDS');
      }

      // Guest: match existing by email/phone else create
      let guest = null as any;
      if (email) {
        guest = await tx.guest.findFirst({ where: { organizationId: org.id, email } });
      }
      if (!guest && d.guest.phone) {
        guest = await tx.guest.findFirst({ where: { organizationId: org.id, phone: d.guest.phone } });
      }
      if (!guest) {
        guest = await tx.guest.create({
          data: {
            organizationId: org.id,
            firstName: d.guest.firstName,
            lastName: d.guest.lastName,
            email,
            phone: d.guest.phone,
          },
        });
      } else {
        // Keep contact details fresh
        guest = await tx.guest.update({
          where: { id: guest.id },
          data: {
            firstName: d.guest.firstName || guest.firstName,
            lastName: d.guest.lastName || guest.lastName,
            phone: d.guest.phone || guest.phone,
            email: email || guest.email,
          },
        });
      }

      const nights = nightsBetween(d.arrivalDate, d.departureDate);
      const booking = await tx.booking.create({
        data: {
          organizationId: org.id,
          propertyId: property.id,
          guestId: guest.id,
          createdById: null,
          confirmationCode: generateCode('S', 8),
          status: 'PENDING',
          source: 'WEBSITE',
          arrivalDate: new Date(d.arrivalDate),
          departureDate: new Date(d.departureDate),
          nights,
          adults: d.adults || 1,
          unitRate: quote.total,
          totalAmount: quote.total,
          paidAmount: 0,
          balance: quote.total,
          currency: quote.currency,
          specialRequests: null,
        },
      });

      // Line items
      for (const line of quote.lines) {
        await tx.bookingItem.create({
          data: {
            bookingId: booking.id,
            type: line.type,
            description: line.description,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            totalPrice: line.total,
            fulfilledQty: 0,
            refDormRoomId: line.type === 'BED_NIGHT' ? line.refId : null,
            refPackageId: line.type === 'PACKAGE' ? line.refId : null,
            refSurfProductId: line.type === 'SURF_SESSION' ? line.refId : null,
            metadata: line.meta ? (line.meta as any) : undefined,
          },
        });
      }

      // Consent record (audit)
      await tx.consentRecord.create({
        data: {
          organizationId: org.id,
          bookingId: booking.id,
          termsVersionId: activeTerms.id,
          guestEmail: email,
          guestPhone: d.guest.phone,
          snapshot: activeTerms.content,
          ipAddress: clientIp(req),
          userAgent: userAgent(req),
        },
      });

      // Aadhar document placeholder + single-use upload token
      const uploadToken = generateUploadToken();
      const tokenExpiresAt = new Date(Date.now() + AADHAR_LINK_TTL_DAYS * 86400000);
      await tx.guestDocument.create({
        data: {
          organizationId: org.id,
          bookingId: booking.id,
          guestId: guest.id,
          docType: 'AADHAR',
          status: 'PENDING',
          uploadToken,
          tokenExpiresAt,
        },
      });

      return { booking, guest };
    });

    return publicOk({
      id: result.booking.id,
      confirmationCode: result.booking.confirmationCode,
      status: result.booking.status,
      total: Number(result.booking.totalAmount),
      currency: result.booking.currency,
      nights: result.booking.nights,
      // Normally delivered via WhatsApp; returned so the demo flow can continue
      aadharUploadToken: (await prisma.guestDocument.findFirst({
        where: { bookingId: result.booking.id },
        select: { uploadToken: true },
      }))?.uploadToken ?? null,
    }, 201);
  } catch (e: any) {
    const map: Record<string, string> = {
      INSUFFICIENT_BEDS: 'Not enough beds available for those dates',
      DORM_NOT_FOUND: 'Selected dorm is not available',
    };
    if (map[e?.message]) return publicError(map[e.message], 409);
    console.error('public booking create error', e);
    return publicError('Could not create your booking', 500);
  }
}
