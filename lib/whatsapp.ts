import { prisma } from './prisma';

/**
 * Meta WhatsApp Cloud API client.
 *
 * Requires a WHATSAPP IntegrationConfig row with:
 *   phoneNumberId, accessToken (permanent token), optionally businessAccountId,
 *   apiVersion, and the four template names used by the booking flows.
 *
 * All customer-facing messages must use pre-approved Meta templates.
 */

export type WhatsAppConfig = {
  phoneNumberId: string;
  accessToken: string;
  businessAccountId?: string;
  apiVersion?: string;
  templateBookingConfirmation?: string;
  templateAadharUpload?: string;
  templateBedAllocated?: string;
  templateSurfSessionAllocated?: string;
  defaultCountryCode?: string; // e.g. "91"
};

export type WhatsAppResult = { ok: boolean; messageId?: string; error?: string };

/**
 * Normalize a phone number to digits (E.164 without the '+').
 *
 * Customers often type local numbers ("98765 43210"), so if the digits do not
 * already start with the organization's configured country code, we prepend it.
 * That guarantees WhatsApp messages actually reach the number.
 */
export function normalizePhone(raw: string, defaultCountryCode?: string): string {
  const digits = (raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  const cc = (defaultCountryCode || '').replace(/[^0-9]/g, '');
  if (cc && !digits.startsWith(cc)) return cc + digits;
  return digits;
}

export async function getWhatsAppConfig(organizationId: string): Promise<WhatsAppConfig | null> {
  const cfg = await prisma.integrationConfig.findUnique({
    where: { organizationId_type: { organizationId, type: 'WHATSAPP' } },
  });
  if (!cfg || !cfg.isEnabled) return null;
  const config = cfg.config as unknown as WhatsAppConfig;
  if (!config?.phoneNumberId || !config?.accessToken) return null;
  return config;
}

async function graphPost(
  config: WhatsAppConfig,
  path: string,
  body: Record<string, unknown>
): Promise<WhatsAppResult> {
  const version = config.apiVersion || 'v20.0';
  const url = `https://graph.facebook.com/${version}/${config.phoneNumberId}/${path}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const json = await res.json().catch(() => ({}) as any);
    if (res.ok && json?.messages?.[0]?.id) {
      return { ok: true, messageId: json.messages[0].id };
    }
    const errMsg =
      json?.error?.message ||
      json?.error?.error_data?.message ||
      `WhatsApp API HTTP ${res.status}`;
    return { ok: false, error: errMsg };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'network error' };
  }
}

/** Send a pre-approved template message with the given components/params. */
export async function sendWhatsAppTemplate(opts: {
  organizationId: string;
  to: string;
  templateName: string;
  languageCode?: string;
  components?: Record<string, unknown>[];
}): Promise<WhatsAppResult> {
  const config = await getWhatsAppConfig(opts.organizationId);
  if (!config) return { ok: false, error: 'WhatsApp is not configured for this organization' };
  const to = normalizePhone(opts.to, config.defaultCountryCode);
  if (!to || to.length < 8) return { ok: false, error: 'Invalid recipient phone number' };

  return graphPost(config, 'messages', {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: opts.templateName,
      language: { code: opts.languageCode || 'en' },
      ...(opts.components && opts.components.length ? { components: opts.components } : {}),
    },
  });
}

/**
 * Send free-form text. Only deliverable within the 24-hour customer-service
 * window after the user's last message; prefer templates for outbound alerts.
 */
export async function sendWhatsAppText(opts: {
  organizationId: string;
  to: string;
  text: string;
}): Promise<WhatsAppResult> {
  const config = await getWhatsAppConfig(opts.organizationId);
  if (!config) return { ok: false, error: 'WhatsApp is not configured for this organization' };
  const to = normalizePhone(opts.to, config.defaultCountryCode);
  if (!to || to.length < 8) return { ok: false, error: 'Invalid recipient phone number' };

  return graphPost(config, 'messages', {
    messaging_product: 'whatsapp',
    to,
    type: 'text',
    text: { body: opts.text },
  });
}
