import { NextRequest } from 'next/server';
import { z } from 'zod';
import { resolveOrgBySlug, quoteCart, getActiveTerms, type CartInput } from '@/lib/public-booking';
import { publicError, publicOk, handleOptions } from '@/lib/public-api';

export async function OPTIONS() {
  return handleOptions();
}

const schema = z.object({
  org: z.string().min(1),
  arrivalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cart: z.object({
    dormRoomId: z.string().optional().nullable(),
    bedCount: z.number().int().min(0).max(20).optional(),
    surfItems: z.array(z.object({ surfProductId: z.string(), quantity: z.number().int().min(1).max(50) })).optional(),
    packageId: z.string().optional().nullable(),
  }),
});

/** Server-authoritative price quote for a cart. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return publicError(parsed.error.issues[0]?.message || 'Invalid input', 400);

  const org = await resolveOrgBySlug(parsed.data.org);
  if (!org) return publicError('Unknown booking site', 404);

  try {
    const quote = await quoteCart({
      organizationId: org.id,
      arrivalDate: parsed.data.arrivalDate,
      departureDate: parsed.data.departureDate,
      cart: parsed.data.cart as CartInput,
    });
    const terms = await getActiveTerms(org.id);
    return publicOk({
      quote,
      termsVersion: terms?.version ?? null,
    });
  } catch (e: any) {
    const map: Record<string, string> = {
      INVALID_DATES: 'Departure must be after arrival',
      EMPTY_CART: 'Please select at least one item',
      DORM_NOT_FOUND: 'Selected dorm is not available',
      PACKAGE_NOT_FOUND: 'Selected package is not available',
      SURF_PRODUCT_NOT_FOUND: 'Selected surf lesson is not available',
      INSUFFICIENT_BEDS: 'Not enough beds available for those dates',
      PACKAGE_EXCLUSIVE: 'A camp package already includes beds and surf sessions — remove the individual beds/lessons, or remove the package',
    };
    return publicError(map[e?.message] || 'Could not price your selection', 400);
  }
}
