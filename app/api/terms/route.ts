import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { apiContext, hasRole, jsonError, jsonOk, logActivity } from '@/lib/api';

/** List T&C versions. */
export async function GET() {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  const terms = await prisma.termsVersion.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { version: 'desc' },
  });
  return jsonOk(terms);
}

const createSchema = z.object({
  title: z.string().min(1).max(160),
  content: z.string().min(1),
  publish: z.boolean().optional(),
});

/** Create a T&C version; optionally publish (activate) it. */
export async function POST(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx?.organizationId) return jsonError('Unauthorized', 401);
  if (!hasRole(ctx, ['OWNER', 'ADMIN'])) return jsonError('Forbidden', 403);

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || 'Invalid input', 400);
  const d = parsed.data;

  const highest = await prisma.termsVersion.aggregate({
    where: { organizationId: ctx.organizationId },
    _max: { version: true },
  });
  const version = (highest._max.version || 0) + 1;

  const term = await prisma.$transaction(async (tx) => {
    if (d.publish) {
      await tx.termsVersion.updateMany({
        where: { organizationId: ctx.organizationId, isActive: true },
        data: { isActive: false },
      });
    }
    return tx.termsVersion.create({
      data: {
        organizationId: ctx.organizationId,
        version,
        title: d.title,
        content: d.content,
        isActive: !!d.publish,
        effectiveAt: new Date(),
      },
    });
  });

  await logActivity({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    action: 'CREATE',
    entity: 'TermsVersion',
    entityId: term.id,
    description: `Created T&C v${version}${d.publish ? ' (published)' : ''}`,
  });

  return jsonOk(term, 201);
}
