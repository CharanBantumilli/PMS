import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const org = await prisma.organization.findUnique({ where: { slug: 'azure-bay' } });
  if (!org) throw new Error('Run the base seed first (azure-bay org missing)');
  const property = await prisma.property.findFirst({
    where: { organizationId: org.id, isActive: true, deletedAt: null },
    orderBy: { createdAt: 'asc' },
  });
  if (!property) throw new Error('No property found for azure-bay');

  console.log('Seeding surf data…');

  // Dorm room + numbered beds
  let dorm = await prisma.dormRoom.findFirst({ where: { organizationId: org.id, name: 'Beach Dorm' } });
  if (!dorm) {
    dorm = await prisma.dormRoom.create({
      data: {
        organizationId: org.id,
        propertyId: property.id,
        name: 'Beach Dorm',
        description: 'Shared dorm steps from the break',
        bedType: 'BUNK',
        nightlyPrice: 600,
        totalBeds: 8,
        beds: { create: Array.from({ length: 8 }, (_, i) => ({ organizationId: org.id, bedLabel: String(i + 1) })) },
      },
    });
  }

  // Surf lesson products
  const beginner = await prisma.surfProduct.upsert({
    where: { id: 'seed-surf-beginner' },
    update: {},
    create: { id: 'seed-surf-beginner', organizationId: org.id, propertyId: property.id, name: 'Group Surf Lesson', level: 'BEGINNER', pricePerSession: 1500 },
  });
  const advanced = await prisma.surfProduct.upsert({
    where: { id: 'seed-surf-advanced' },
    update: {},
    create: { id: 'seed-surf-advanced', organizationId: org.id, propertyId: property.id, name: 'Advanced Coaching', level: 'ADVANCED', pricePerSession: 2500 },
  });
  void beginner; void advanced;

  // Package
  await prisma.package.upsert({
    where: { id: 'seed-surf-package' },
    update: {},
    create: {
      id: 'seed-surf-package', organizationId: org.id, propertyId: property.id,
      name: '5-Night Surf Camp', description: '5 bed-nights + 4 surf sessions',
      basePrice: 8999, bedNightsIncluded: 5, surfSessionsIncluded: 4, dormRoomId: dorm.id, maxGuests: 1,
    },
  });

  // Published terms
  const existingTerms = await prisma.termsVersion.findFirst({ where: { organizationId: org.id, isActive: true } });
  if (!existingTerms) {
    await prisma.termsVersion.create({
      data: {
        organizationId: org.id,
        version: 1,
        title: 'Surf Camp Booking Terms',
        isActive: true,
        effectiveAt: new Date(),
        content:
          '1. All surf sessions are subject to ocean conditions; the instructor may reschedule for safety.\n' +
          '2. Surf sessions are scheduled by our instructor after booking and confirmed on WhatsApp.\n' +
          '3. A valid government ID (Aadhar) is required at check-in.\n' +
          '4. Bookings are non-transferable. Cancellations follow the policy shared at confirmation.\n' +
          '5. By accepting, you consent to the collection of your ID for check-in verification (DPDPA).',
      },
    });
  }

  // Surf instructor user
  const pw = await bcrypt.hash('demo1234', 12);
  await prisma.user.upsert({
    where: { email: 'instructor@azurebay.com' },
    update: { role: 'SURF_INSTRUCTOR', status: 'ACTIVE', organizationId: org.id },
    create: { email: 'instructor@azurebay.com', name: 'Sara instructor', hashedPassword: pw, organizationId: org.id, role: 'SURF_INSTRUCTOR', status: 'ACTIVE' },
  });

  console.log('Surf seed complete.');
  console.log('Admin login:  demo@azurebay.com / demo1234  (org slug: azure-bay)');
  console.log('Instructor:   instructor@azurebay.com / demo1234');
  console.log('Booking site: set NEXT_PUBLIC_ORG_SLUG=azure-bay');
}

main().finally(() => prisma.$disconnect());
