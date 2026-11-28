/**
 * WhatsApp template catalogue + builders.
 *
 * These four templates must be created in Meta Business Suite → WhatsApp →
 * Message Templates and APPROVED before messages will deliver. The template
 * NAME configured in PMS integrations must match `name` below, and the
 * placeholder order must match the builders (params are positional).
 *
 * Each definition lists its placeholders in order so an admin can paste the
 * body into Meta and register a template with the same param count/order.
 */

import type { WhatsAppConfig } from './whatsapp';

type Param = { type: 'text'; text: string };

export type TemplateDef = {
  key: keyof Pick<
    WhatsAppConfig,
    | 'templateBookingConfirmation'
    | 'templateAadharUpload'
    | 'templateBedAllocated'
    | 'templateSurfSessionAllocated'
  >;
  name: string; // default name; admin can override in integration config
  category: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
  headerType: 'TEXT' | 'NONE' | 'IMAGE' | 'DOCUMENT';
  headerText?: string;
  body: string; // {{1}}, {{2}} ... are positional params
  buttons?: { type: 'URL'; example: string }[];
  /** Human-readable list of params in order, for the Meta submission form. */
  paramHints: string[];
};

export const WHATSAPP_TEMPLATES: TemplateDef[] = [
  {
    key: 'templateBookingConfirmation',
    name: 'booking_confirmation',
    category: 'UTILITY',
    headerType: 'TEXT',
    headerText: 'Booking confirmed 🌊',
    body:
      'Hi {{1}}, your booking {{2}} is confirmed! Guests: {{3}}. Arrival: {{4}}. Total: ₹{{5}}. ' +
      'Next step — upload your ID (Aadhar) via the secure link we just sent. See you on the waves!',
    paramHints: ['Customer first name', 'Confirmation code', 'Guest count', 'Arrival date', 'Total amount'],
  },
  {
    key: 'templateAadharUpload',
    name: 'aadhar_upload_link',
    category: 'UTILITY',
    headerType: 'NONE',
    body:
      'Hi {{1}}, please upload a clear photo of your Aadhar for booking {{2}}. ' +
      'This secure link expires on {{3}}. Tap the button below to upload:',
    buttons: [{ type: 'URL', example: 'https://yourdomain.com/upload/<token>' }],
    paramHints: ['Customer first name', 'Confirmation code', 'Link expiry date', '(URL button = upload link)'],
  },
  {
    key: 'templateBedAllocated',
    name: 'bed_allocated',
    category: 'UTILITY',
    headerType: 'NONE',
    body:
      'Hi {{1}}, your bed is allocated for booking {{2}}: bed {{3}} in {{4}}, ' +
      'from {{5}} to {{6}}. Check in at reception. 🛏️',
    paramHints: ['Customer first name', 'Confirmation code', 'Bed label', 'Dorm name', 'Check-in date', 'Check-out date'],
  },
  {
    key: 'templateSurfSessionAllocated',
    name: 'surf_session_allocated',
    category: 'UTILITY',
    headerType: 'NONE',
    body:
      'Hi {{1}}, your surf session for booking {{2}} is scheduled: {{3}} level on {{4}} ' +
      'from {{5}} to {{6}} with instructor {{7}} at {{8}}. 🏄',
    paramHints: [
      'Customer first name',
      'Confirmation code',
      'Level',
      'Date',
      'Start time',
      'End time',
      'Instructor name',
      'Location',
    ],
  },
];

export function resolveTemplateName(config: WhatsAppConfig, key: TemplateDef['key']): string {
  const override = config[key];
  const def = WHATSAPP_TEMPLATES.find((t) => t.key === key)!;
  return (override && String(override).trim()) || def.name;
}

function bodyComponents(params: Param[]) {
  return [{ type: 'body', parameters: params }];
}

/** Build components for the booking-confirmation template. */
export function buildBookingConfirmationComponents(p: {
  firstName: string;
  confirmationCode: string;
  guestCount: number | string;
  arrivalDate: string;
  total: string;
}) {
  return bodyComponents([
    { type: 'text', text: String(p.firstName || 'there') },
    { type: 'text', text: String(p.confirmationCode) },
    { type: 'text', text: String(p.guestCount) },
    { type: 'text', text: String(p.arrivalDate) },
    { type: 'text', text: String(p.total) },
  ]);
}

/** Build components for the Aadhar-upload template (URL button carries the link). */
export function buildAadharUploadComponents(p: {
  firstName: string;
  confirmationCode: string;
  expiryDate: string;
  uploadUrl: string;
}) {
  return [
    ...bodyComponents([
      { type: 'text', text: String(p.firstName || 'there') },
      { type: 'text', text: String(p.confirmationCode) },
      { type: 'text', text: String(p.expiryDate) },
    ]),
    {
      type: 'button',
      sub_type: 'url',
      index: 0,
      parameters: [{ type: 'text', text: String(p.uploadUrl) }],
    },
  ];
}

/** Build components for the bed-allocated template. */
export function buildBedAllocatedComponents(p: {
  firstName: string;
  confirmationCode: string;
  bedLabel: string;
  dormName: string;
  checkInDate: string;
  checkOutDate: string;
}) {
  return bodyComponents([
    { type: 'text', text: String(p.firstName || 'there') },
    { type: 'text', text: String(p.confirmationCode) },
    { type: 'text', text: String(p.bedLabel) },
    { type: 'text', text: String(p.dormName) },
    { type: 'text', text: String(p.checkInDate) },
    { type: 'text', text: String(p.checkOutDate) },
  ]);
}

/** Build components for the surf-session-allocated template. */
export function buildSurfSessionAllocatedComponents(p: {
  firstName: string;
  confirmationCode: string;
  level: string;
  date: string;
  startTime: string;
  endTime: string;
  instructor: string;
  location: string;
}) {
  return bodyComponents([
    { type: 'text', text: String(p.firstName || 'there') },
    { type: 'text', text: String(p.confirmationCode) },
    { type: 'text', text: String(p.level) },
    { type: 'text', text: String(p.date) },
    { type: 'text', text: String(p.startTime) },
    { type: 'text', text: String(p.endTime) },
    { type: 'text', text: String(p.instructor || 'our team') },
    { type: 'text', text: String(p.location || 'the beach') },
  ]);
}
