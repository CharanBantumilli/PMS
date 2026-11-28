import { prisma } from './prisma';
import { generateCode } from './utils';

/**
 * Domain logic for the public (customer-facing) booking API consumed by the
 * separate surf-booking frontend. All pricing is computed server-side; client
 * totals are never trusted.
 */

export type CartSurfItem = { surfProductId: string; quantity: number };
export type CartInput = {
  dormRoomId?: string | null;
  bedCount?: number; // number of dorm beds wanted
  surfItems?: CartSurfItem[];
  packageId?: string | null;
};

export type QuoteLine = {
  type: 'BED_NIGHT' | 'SURF_SESSION' | 'PACKAGE';
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  refId?: string;
  meta?: Record<string, unknown>;
};

export type Quote = {
  nights: number;
  lines: QuoteLine[];
  subtotal: number;
  total: number;
  currency: string;
};

export async function resolveOrgBySlug(slug: string) {
  if (!slug) return null;
  return prisma.organization.findFirst({
    where: { slug, isActive: true },
    select: {
      id: true,
      name: true,
      slug: true,
      currency: true,
      timezone: true,
      logo: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      state: true,
      phone: true,
      email: true,
    },
  });
}

export function nightsBetween(arrival: string | Date, departure: string | Date): number {
  const a = new Date(arrival);
  const d = new Date(departure);
  a.setUTCHours(0, 0, 0, 0);
  d.setUTCHours(0, 0, 0, 0);
  const ms = d.getTime() - a.getTime();
  return Math.round(ms / 86400000);
}

function startOfUtcDay(input: string | Date): Date {
  const d = new Date(input);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** Beds in a dorm already committed by other active bookings for a date range. */
export async function getDormAvailability(opts: {
  organizationId: string;
  dormRoomId: string;
  arrivalDate: string | Date;
  departureDate: string | Date;
  excludeBookingId?: string;
}): Promise<{ totalBeds: number; usedBeds: number; availableBeds: number }> {
  const dorm = await prisma.dormRoom.findFirst({
    where: { id: opts.dormRoomId, organizationId: opts.organizationId },
    select: { totalBeds: true },
  });
  if (!dorm) throw new Error('DORM_NOT_FOUND');

  const arrival = startOfUtcDay(opts.arrivalDate);
  const departure = startOfUtcDay(opts.departureDate);

  // Bookings with a BED_NIGHT item for this dorm that overlap the range.
  const items = await prisma.bookingItem.findMany({
    where: {
      type: 'BED_NIGHT',
      refDormRoomId: opts.dormRoomId,
      booking: {
        organizationId: opts.organizationId,
        deletedAt: null,
        status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
        ...(opts.excludeBookingId ? { NOT: { id: opts.excludeBookingId } } : {}),
        arrivalDate: { lt: departure },
        departureDate: { gt: arrival },
      },
    },
    select: { quantity: true, booking: { select: { arrivalDate: true, departureDate: true } } },
  });

  // Max beds used on any single night within the requested range.
  let maxUsed = 0;
  for (let day = new Date(arrival); day < departure; day.setUTCDate(day.getUTCDate() + 1)) {
    const night = new Date(day);
    let used = 0;
    for (const it of items) {
      const bArr = startOfUtcDay(it.booking.arrivalDate);
      const bDep = startOfUtcDay(it.booking.departureDate);
      if (night >= bArr && night < bDep) used += it.quantity;
    }
    if (used > maxUsed) maxUsed = used;
  }

  return {
    totalBeds: dorm.totalBeds,
    usedBeds: maxUsed,
    availableBeds: Math.max(0, dorm.totalBeds - maxUsed),
  };
}

/** Compute a price quote for a cart. Throws on invalid/insufficient products. */
export async function quoteCart(opts: {
  organizationId: string;
  arrivalDate: string | Date;
  departureDate: string | Date;
  cart: CartInput;
}): Promise<Quote> {
  const { organizationId, arrivalDate, departureDate, cart } = opts;
  const nights = nightsBetween(arrivalDate, departureDate);
  if (nights < 1) throw new Error('INVALID_DATES');

  // Camp packages are an all-inclusive alternative: a cart may contain a
  // package OR individual beds/surf sessions, never both.
  const wantsIndividualBeds = (cart.bedCount || 0) > 0;
  const wantsIndividualSurf = (cart.surfItems || []).some((i) => i.quantity > 0);
  if (cart.packageId && (wantsIndividualBeds || wantsIndividualSurf)) {
    throw new Error('PACKAGE_EXCLUSIVE');
  }

  const lines: QuoteLine[] = [];
  let subtotal = 0;

  // Beds demanded per dorm across the WHOLE cart (package + individual lines).
  const bedsByDorm: Record<string, number> = {};

  // Package (flat price; includes bed-nights + surf sessions)
  if (cart.packageId) {
    const packageRec = await prisma.package.findFirst({
      where: { id: cart.packageId, organizationId, isActive: true },
    });
    if (!packageRec) throw new Error('PACKAGE_NOT_FOUND');
    const total = Number(packageRec.basePrice);
    subtotal += total;
    lines.push({
      type: 'PACKAGE',
      description: `${packageRec.name} (${packageRec.bedNightsIncluded} bed-nights + ${packageRec.surfSessionsIncluded} surf sessions)`,
      quantity: 1,
      unitPrice: Number(packageRec.basePrice),
      total,
      refId: packageRec.id,
    });

    // Package-derived bed demand: the stay component must reserve real beds so
    // availability stays accurate and reception can allocate them.
    if (packageRec.bedNightsIncluded > 0) {
      const beds = Math.min(
        Math.max(1, packageRec.maxGuests),
        Math.max(1, Math.ceil(packageRec.bedNightsIncluded / nights)),
      );
      const dormRoomId = packageRec.dormRoomId || cart.dormRoomId;
      const dorm = dormRoomId
        ? await prisma.dormRoom.findFirst({ where: { id: dormRoomId, organizationId, isActive: true } })
        : await prisma.dormRoom.findFirst({ where: { organizationId, isActive: true }, orderBy: { createdAt: 'asc' } });
      if (!dorm) throw new Error('PACKAGE_NO_DORM');
      bedsByDorm[dorm.id] = (bedsByDorm[dorm.id] || 0) + beds;
      lines.push({
        type: 'BED_NIGHT',
        description: `Included: ${beds} × ${dorm.name} bed (${packageRec.name})`,
        quantity: beds,
        unitPrice: 0,
        total: 0,
        refId: dorm.id,
        meta: { nights, includedInPackage: true, packageId: packageRec.id, packageName: packageRec.name },
      });
    }

    // Package-derived surf demand: creates the instructor's work item.
    if (packageRec.surfSessionsIncluded > 0) {
      lines.push({
        type: 'SURF_SESSION',
        description: `Included: ${packageRec.surfSessionsIncluded} surf session(s) (${packageRec.name})`,
        quantity: packageRec.surfSessionsIncluded,
        unitPrice: 0,
        total: 0,
        refId: null,
        meta: { includedInPackage: true, packageId: packageRec.id, packageName: packageRec.name, level: 'Flexible' },
      });
    }
  }

  // Individual dorm bed-nights
  const bedCount = cart.bedCount || 0;
  if (bedCount > 0) {
    if (!cart.dormRoomId) throw new Error('BEDS_NO_DORM');
    const dorm = await prisma.dormRoom.findFirst({
      where: { id: cart.dormRoomId, organizationId, isActive: true },
    });
    if (!dorm) throw new Error('DORM_NOT_FOUND');
    bedsByDorm[dorm.id] = (bedsByDorm[dorm.id] || 0) + bedCount;
    const unitPrice = Number(dorm.nightlyPrice);
    const total = unitPrice * nights * bedCount;
    subtotal += total;
    lines.push({
      type: 'BED_NIGHT',
      description: `${bedCount} × ${dorm.name} bed × ${nights} night(s)`,
      quantity: bedCount,
      unitPrice,
      total,
      refId: dorm.id,
      meta: { nights },
    });
  }

  // Enforce bed availability across every dorm the cart touches (package beds
  // and individual beds in the same dorm are summed, preventing overbooking).
  for (const dormId of Object.keys(bedsByDorm)) {
    const needed = bedsByDorm[dormId];
    const avail = await getDormAvailability({
      organizationId,
      dormRoomId: dormId,
      arrivalDate,
      departureDate,
    });
    if (avail.availableBeds < needed) throw new Error('INSUFFICIENT_BEDS');
  }

  // Individual surf sessions
  for (const item of cart.surfItems || []) {
    if (!item.quantity || item.quantity <= 0) continue;
    const prod = await prisma.surfProduct.findFirst({
      where: { id: item.surfProductId, organizationId, isActive: true },
    });
    if (!prod) throw new Error('SURF_PRODUCT_NOT_FOUND');
    const unitPrice = Number(prod.pricePerSession);
    const total = unitPrice * item.quantity;
    subtotal += total;
    lines.push({
      type: 'SURF_SESSION',
      description: `${item.quantity} × ${prod.name} (${prod.level})`,
      quantity: item.quantity,
      unitPrice,
      total,
      refId: prod.id,
      meta: { level: prod.level },
    });
  }

  if (lines.length === 0) throw new Error('EMPTY_CART');

  const currency = 'INR';
  return { nights, lines, subtotal, total: subtotal, currency };
}

/** Active terms & conditions version for the org (highest active). */
export async function getActiveTerms(organizationId: string) {
  return prisma.termsVersion.findFirst({
    where: { organizationId, isActive: true },
    orderBy: { version: 'desc' },
  });
}
