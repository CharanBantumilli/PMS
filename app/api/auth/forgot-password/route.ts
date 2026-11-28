import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { jsonError, jsonOk, logActivity } from '@/lib/api';
import crypto from 'crypto';
import { z } from 'zod';

const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email format'),
});

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonError('Invalid JSON body', 400);
  }

  const parsed = forgotPasswordSchema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message || 'Invalid input', 400);

  const normalizedEmail = parsed.data.email.toLowerCase().trim();

  // Always return success to prevent user enumeration
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user) return jsonOk({ ok: true, message: 'If an account exists, a reset link has been sent.' });

  // Invalidate any existing PASSWORD_RESET tokens for this email
  await prisma.otpCode.updateMany({
    where: { email: normalizedEmail, purpose: 'PASSWORD_RESET', usedAt: null },
    data: { usedAt: new Date() },
  });

  // Generate a reset token (64 bytes hex = 128 char token)
  const token = crypto.randomBytes(64).toString('hex');
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  await prisma.otpCode.create({
    data: {
      email: normalizedEmail,
      code: token,
      purpose: 'PASSWORD_RESET',
      expiresAt,
    },
  });

  const resetUrl = `${(process.env.APP_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/$/, '')}/reset-password?token=${token}`;

  const sent = await sendResetEmail(normalizedEmail, resetUrl);

  if (user.organizationId) {
    await logActivity({
      organizationId: user.organizationId,
      userId: user.id,
      action: 'CREATE',
      entity: 'OtpCode',
      entityId: user.id,
      description: 'Password reset requested',
    });
  }

  return jsonOk({
    ok: true,
    message: 'If an account exists, a reset link has been sent.',
    // Dev-only fallback so the flow is usable without SMTP configured
    ...(process.env.NODE_ENV !== 'production' && !sent ? { debug_link: resetUrl } : {}),
  });
}

async function sendResetEmail(email: string, resetUrl: string): Promise<boolean> {
  let smtpConfig: any = null;
  try {
    smtpConfig = await (prisma as any).integrationConfig?.findFirst({ where: { type: 'SMTP', isEnabled: true } });
  } catch {
    smtpConfig = null;
  }
  if (!smtpConfig) return false;

  const config = smtpConfig.config as any;
  if (!config.host || !config.username || !config.password || !config.fromEmail) return false;

  try {
    const nodemailer = (await import('nodemailer')).default;
    const transport = nodemailer.createTransport({
      host: String(config.host),
      port: Number(config.port || 587),
      secure: String(config.secure ?? 'false') === 'true',
      auth: { user: String(config.username), pass: String(config.password) },
    });

    await transport.sendMail({
      from: `"PMS" <${config.fromEmail}>`,
      to: email,
      subject: 'Reset your PMS password',
      html: `
        <div style="font-family:sans-serif;padding:24px;max-width:480px;margin:0 auto">
          <h2 style="margin:0 0 8px;font-size:20px">Reset your password</h2>
          <p style="color:#64748b;margin:0 0 16px">We received a request to reset the password for this account. Click the button below to choose a new one:</p>
          <p style="text-align:center;margin:0 0 16px">
            <a href="${resetUrl}" style="background:#0f172a;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">Set a new password</a>
          </p>
          <p style="color:#94a3b8;font-size:12px;margin-top:16px;text-align:center">This link expires in 1 hour. If you didn't request this, you can safely ignore this email.</p>
        </div>
      `,
    });
    return true;
  } catch (e) {
    console.error('Failed to send password reset email:', e);
    return false;
  }
}
