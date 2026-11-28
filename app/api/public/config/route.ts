import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOrgBySlug, getActiveTerms } from '@/lib/public-booking';
import { publicError, publicOk, handleOptions } from '@/lib/public-api';

export async function OPTIONS() {
  return handleOptions();
}

/** Public site configuration for the booking frontend. */
export async function GET(req: NextRequest) {
  const orgSlug = req.nextUrl.searchParams.get('org') || '';
  const org = await resolveOrgBySlug(orgSlug);
  if (!org) return publicError('Unknown booking site', 404);

  const [property, terms, razorpay] = await Promise.all([
    prisma.property.findFirst({
      where: { organizationId: org.id, isActive: true, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, city: true, addressLine1: true, addressLine2: true },
    }),
    getActiveTerms(org.id),
    prisma.integrationConfig.findUnique({
      where: { organizationId_type: { organizationId: org.id, type: 'RAZORPAY' } },
      select: { isEnabled: true, config: true },
    }),
  ]);

  const rpConfig = (razorpay?.config || {}) as Record<string, unknown>;

  return publicOk({
    org: {
      name: org.name,
      slug: org.slug,
      currency: org.currency,
      logo: org.logo,
      city: org.city,
      state: org.state,
      phone: org.phone,
      email: org.email,
      addressLine1: org.addressLine1,
      addressLine2: org.addressLine2,
    },
    property: property
      ? { id: property.id, name: property.name, city: property.city, addressLine1: property.addressLine1, addressLine2: property.addressLine2 }
      : null,
    terms: terms
      ? { id: terms.id, version: terms.version, title: terms.title, content: terms.content }
      : null,
    razorpay: razorpay?.isEnabled && rpConfig.keyId ? { keyId: String(rpConfig.keyId) } : null,
  });
}
