/// <reference types="vite/client" />
// Phase 15 (design 1.2.3): tenant A calls the highest-risk tenant-owned id routes with tenant B's
// ids through the real route handlers, session, membership and CSRF checks. Pass = 403/404 (400
// only where the case says the route validates the body before loading the record) and B's rows
// unchanged. A coverage check lists dynamic routes that are neither mapped nor exempt; the list is
// pinned in KNOWN_UNMAPPED so the gap is visible and cannot grow silently.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { disconnectDatabases } from '@/lib/db/prisma';
import { FEATURE_PERMISSIONS } from '@/lib/auth/permissions';
import {
  cleanupTenants, closeFixture, createTenantPair, fixtureDatabaseUrls, fixtureOwnerPool, signedRequest,
  type FixtureRole, type TenantFixture, type TenantPair,
} from '@/test/tenancy/fixtures';
import { callRoute } from '@/test/tenancy/request-scope';

vi.mock('next/headers', async () => (await import('@/test/tenancy/request-scope')).nextHeadersMock);

const routeModules = import.meta.glob('/src/app/api/**/route.ts');
const databases = fixtureDatabaseUrls();

type Extra = Record<'list' | 'segment' | 'team' | 'paymentLink' | 'media' | 'note' | 'attribute' | 'schedule'
  | 'savedFilter' | 'form' | 'mediaKey' | 'igTemplate' | 'customField' | 'dealNote' | 'shopProduct' | 'aiAgent' | 'aiSource' | 'savedReport' | 'autoDiscount' | 'review' | 'collection'
  | 'platformImport' | 'metaSyncVariant'
  | 'variant' | 'customerGroup' | 'priceList' | 'discountRule' | 'giftRule' | 'emailCampaign' | 'purchaseOrder' | 'purchaseOrderLine'
  | 'redirect' | 'referral' | 'stockLocation' | 'reviewIntent', string>;
type Ids = TenantFixture & { extra: Extra };

type Case = {
  /** Route folder under src/app/api, e.g. "teams/[id]". */
  route: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  params: (b: Ids) => Record<string, string>;
  query?: (b: Ids) => string;
  body?: (a: Ids, b: Ids) => unknown;
  /** Caller role in tenant A (default owner). */
  as?: FixtureRole;
  /** The route validates the body before it loads the record, so 400 is an accepted refusal. */
  validatesBodyFirst?: true;
  /** Environment set only while this case runs (e.g. a feature that answers without a query while off). */
  env?: Record<string, string>;
};

const INSTAGRAM_ON = {
  INSTAGRAM_ENABLED: 'true', INSTAGRAM_APP_ID: '1000000001', INSTAGRAM_APP_SECRET: 'tenancy-test-secret',
  INSTAGRAM_WEBHOOK_VERIFY_TOKEN: 'tenancy-test-verify',
};

const id = (key: keyof TenantFixture) => (b: Ids) => ({ id: b[key] as string });
const extra = (key: keyof Extra) => (b: Ids) => ({ id: b.extra[key] });
const rid = (resource: string) => (b: Ids) => ({ id: b.ids[resource] });

export const CASES: Case[] = [
  // Contacts and conversations
  { route: 'contacts/[id]/tags', method: 'POST', params: id('contactId'), body: (a) => ({ tag_id: a.ids.tags }) },
  { route: 'contacts/[id]/tags', method: 'DELETE', params: id('contactId'), body: (_a, b) => ({ tag_id: b.ids.tags }) },
  // While Instagram is off the list answers { enabled:false } with no query for any id, so the case runs with it on.
  { route: 'contacts/[id]/identities', method: 'GET', params: id('contactId'), env: INSTAGRAM_ON },
  { route: 'contacts/[id]/erase', method: 'POST', params: id('contactId') },
  // WhatsApp consent: another workspace's contact is not found and keeps its consent.
  { route: 'contacts/[id]/consent', method: 'POST', params: id('contactId'), body: () => ({ state: 'opted_out' }) },
  { route: 'contacts/[id]/consent', method: 'POST', params: id('contactId'), body: () => ({ state: 'opted_in' }), as: 'agent' },
  { route: 'contacts/[id]/consent', method: 'POST', params: id('contactId'), body: () => ({ state: 'opted_out', channel: 'instagram' }), as: 'agent' },
  // Contact profile: another workspace's contact is not found, its fields, owner and values stay as they are.
  { route: 'contacts/[id]', method: 'GET', params: id('contactId') },
  { route: 'contacts/[id]', method: 'PATCH', params: id('contactId'), body: () => ({ field: 'city', value: 'p15 taken over' }), as: 'agent' },
  { route: 'contacts/[id]', method: 'PATCH', params: id('contactId'), body: () => ({ field: 'blocked', value: true }) },
  { route: 'contacts/[id]', method: 'PATCH', params: id('contactId'), body: (a) => ({ field: 'owner_id', value: a.users.owner.userId }) },
  { route: 'contacts/[id]', method: 'PATCH', params: id('contactId'), body: (_a, b) => ({ customFieldId: b.extra.customField, value: 'Growth' }) },
  // Custom fields: another workspace's field cannot be renamed, re-choiced or deleted.
  { route: 'custom-fields/[id]', method: 'PATCH', params: extra('customField'), body: () => ({ name: 'p15 taken over', choices: ['A', 'B'] }) },
  { route: 'custom-fields/[id]', method: 'DELETE', params: extra('customField') },
  // Saved Instagram templates: another workspace's template cannot be edited or deleted.
  { route: 'instagram/message-templates/[id]', method: 'PATCH', params: extra('igTemplate'), env: INSTAGRAM_ON,
    body: () => ({ name: 'p15 taken over', kind: 'button', payload: { text: 'x', buttons: [{ type: 'reply', title: 'Hi' }] } }) },
  { route: 'instagram/message-templates/[id]', method: 'DELETE', params: extra('igTemplate'), env: INSTAGRAM_ON },
  { route: 'conversations/[id]/notes', method: 'GET', params: id('conversationId') },
  { route: 'conversations/[id]/notes', method: 'POST', params: id('conversationId'), body: () => ({ body: 'p15 cross-tenant note' }) },
  { route: 'conversations/[id]/notes/[noteId]', method: 'PATCH', params: (b) => ({ id: b.conversationId, noteId: b.extra.note }), body: () => ({ body: 'p15 edit' }) },
  { route: 'conversations/[id]/notes/[noteId]', method: 'DELETE', params: (b) => ({ id: b.conversationId, noteId: b.extra.note }) },
  { route: 'conversations/[id]/ad-referral', method: 'GET', params: id('conversationId') },
  // Inbox More menu: another workspace's conversation cannot be marked unread or exported.
  { route: 'conversations/[id]/unread', method: 'POST', params: id('conversationId'), body: () => ({ unread: true }) },
  { route: 'conversations/[id]/unread', method: 'POST', params: id('conversationId'), body: () => ({ unread: false }), as: 'agent' },
  { route: 'conversations/[id]/export', method: 'GET', params: id('conversationId') },
  // Deal team notes (Sales pipeline): another workspace's deal is not found; its notes cannot be read, added to or deleted.
  { route: 'deals/[id]', method: 'GET', params: rid('deals') },
  { route: 'pipelines/[id]/board', method: 'GET', params: rid('pipelines') },
  { route: 'pipelines/[id]/deals', method: 'GET', params: rid('pipelines'), query: (b) => `stage=${b.ids.pipeline_stages}` },
  { route: 'contacts/[id]/summary', method: 'GET', params: id('contactId') },
  { route: 'contacts/[id]/payments', method: 'GET', params: id('contactId') },
  { route: 'contacts/[id]/timeline', method: 'GET', params: id('contactId') },
  // Needs review: another workspace's uncertain send can be neither marked sent nor sent again.
  { route: 'needs-review/[id]/resolve', method: 'POST', params: extra('reviewIntent'), body: () => ({ action: 'was_sent' }) },
  { route: 'needs-review/[id]/resolve', method: 'POST', params: extra('reviewIntent'), body: () => ({ action: 'send_again' }) },
  { route: 'deals/[id]/notes', method: 'GET', params: rid('deals') },
  { route: 'deals/[id]/notes', method: 'POST', params: rid('deals'), body: () => ({ body: 'p15 cross-tenant deal note' }) },
  { route: 'deals/[id]/notes', method: 'POST', params: rid('deals'), body: () => ({ body: 'p15 cross-tenant deal note' }), as: 'agent' },
  { route: 'deals/[id]/notes/[noteId]', method: 'DELETE', params: (b) => ({ id: b.ids.deals, noteId: b.extra.dealNote }) },
  // Orders and payments
  { route: 'commerce/orders/[id]', method: 'GET', params: id('orderId') },
  { route: 'commerce/orders/[id]', method: 'PATCH', params: id('orderId'), body: () => ({ status: 'cancelled' }) },
  { route: 'commerce/orders/[id]/events', method: 'GET', params: id('orderId') },
  { route: 'commerce/orders/[id]/dispatch', method: 'POST', params: id('orderId'), body: () => ({}) },
  { route: 'commerce/orders/[id]/deliver', method: 'POST', params: id('orderId'), body: () => ({}) },
  { route: 'commerce/orders/[id]/cancel-refund', method: 'POST', params: id('orderId'), body: () => ({ reason: 'p15' }) },
  { route: 'commerce/orders/[id]/offline-payment', method: 'POST', params: id('orderId'), body: () => ({ amount: '10.00', method: 'cash', client_request_id: randomUUID() }) },
  { route: 'commerce/orders/[id]/returns', method: 'GET', params: id('orderId') },
  // GST tax invoice: another workspace's order cannot be read, edited or invoiced.
  { route: 'commerce/orders/[id]/tax-invoice', method: 'GET', params: id('orderId') },
  { route: 'commerce/orders/[id]/tax-invoice', method: 'PUT', params: id('orderId'), body: () => ({ gstin: '29AABCU9603R1ZJ', legal_name: 'p15 tamper' }) },
  { route: 'commerce/orders/[id]/tax-invoice', method: 'POST', params: id('orderId'), body: () => ({}) },
  { route: 'commerce/orders/[id]/edit', method: 'GET', params: id('orderId') },
  { route: 'commerce/orders/[id]/edit', method: 'POST', params: id('orderId'),
    body: () => ({ expected_version: 0, lines: [{ variant_id: randomUUID(), qty: 1 }], reason: 'p15 tamper', client_request_id: randomUUID() }) },
  { route: 'commerce/orders/[id]/edit/[editId]/balance-link', method: 'POST', params: (b) => ({ id: b.orderId, editId: randomUUID() }) },
  { route: 'commerce/orders/[id]/shipment', method: 'GET', params: id('orderId') },
  { route: 'commerce/orders/[id]/shipment/pickup', method: 'POST', params: id('orderId') },
  { route: 'payments/links/[id]', method: 'GET', params: extra('paymentLink') },
  { route: 'payments/links/[id]', method: 'POST', params: extra('paymentLink'), body: () => ({ action: 'cancel' }) },
  // Catalogue: another workspace's product cannot be duplicated.
  { route: 'commerce/shop/products/[id]/duplicate', method: 'POST', params: extra('shopProduct'), body: () => ({}) },
  // Automatic discounts: another workspace's rule cannot be changed or removed.
  { route: 'commerce/auto-discounts/[id]', method: 'PATCH', params: extra('autoDiscount'),
    body: () => ({ expected_version: 1, name: 'p15 changed', kind: 'percent_off_over', percent_bps: 5000, min_subtotal_minor: 0, active: true }) },
  { route: 'commerce/auto-discounts/[id]', method: 'DELETE', params: extra('autoDiscount') },
  // Collections: another workspace's collection cannot be read, changed or deleted.
  { route: 'commerce/shop/collections/[id]', method: 'GET', params: extra('collection') },
  { route: 'commerce/shop/collections/[id]', method: 'PATCH', params: extra('collection'), body: () => ({ title: 'p15 changed' }) },
  { route: 'commerce/shop/collections/[id]', method: 'DELETE', params: extra('collection') },
  // Store imports: another workspace's queued Shopify / WooCommerce import cannot be cancelled.
  { route: 'commerce/shop/platform-import/[id]/cancel', method: 'POST', params: extra('platformImport') },
  // Full Meta catalogue sync: another workspace's uncertain item cannot be reconciled (the caller's own answers 409: no catalogue linked).
  { route: 'commerce/shop/meta-sync/[id]/reconcile', method: 'POST', params: extra('metaSyncVariant') },
  // Product reviews: another workspace's review cannot be published or hidden.
  { route: 'commerce/reviews/[id]', method: 'PATCH', params: extra('review'), body: () => ({ status: 'hidden' }) },
  // Store plan Phase 8: another workspace's group, price list, rule, campaign, referral code, redirect, location,
  // purchase order or bundle is not found and unchanged. Bodies name the caller's own rows, so a refusal is the id lookup.
  { route: 'commerce/customer-groups/[id]', method: 'DELETE', params: extra('customerGroup') },
  { route: 'commerce/customer-groups/[id]/members', method: 'POST', params: extra('customerGroup'), body: (a) => ({ contact_id: a.contactId }) },
  { route: 'commerce/customer-groups/[id]/members', method: 'DELETE', params: extra('customerGroup'), body: (a) => ({ contact_id: a.contactId }) },
  { route: 'commerce/price-lists/[id]', method: 'PATCH', params: extra('priceList'),
    body: (a) => ({ expected_version: 1, name: 'p15 changed', group_id: a.extra.customerGroup, active: true, prices: [] }) },
  { route: 'commerce/price-lists/[id]', method: 'DELETE', params: extra('priceList') },
  { route: 'commerce/discount-rules/[id]', method: 'PATCH', params: extra('discountRule'),
    body: (a) => ({ expected_version: 1, name: 'p15 changed', kind: 'percent', value: 500, product_id: a.extra.shopProduct, combinable: true, active: true }) },
  { route: 'commerce/discount-rules/[id]', method: 'DELETE', params: extra('discountRule') },
  { route: 'commerce/gift-rules/[id]', method: 'PATCH', params: extra('giftRule'),
    body: (a) => ({ expected_version: 1, name: 'p15 changed', min_subtotal_minor: 2000, gift_variant_id: a.extra.variant, active: true }) },
  { route: 'commerce/gift-rules/[id]', method: 'DELETE', params: extra('giftRule') },
  { route: 'commerce/email-campaigns/[id]', method: 'GET', params: extra('emailCampaign') },
  { route: 'commerce/email-campaigns/[id]', method: 'PATCH', params: extra('emailCampaign'), body: () => ({ name: 'p15 changed', subject: 'p15 subject', body: 'p15 body' }) },
  { route: 'commerce/email-campaigns/[id]/send', method: 'POST', params: extra('emailCampaign'), body: () => ({}) },
  { route: 'commerce/email-campaigns/[id]/cancel', method: 'POST', params: extra('emailCampaign'), body: () => ({}) },
  { route: 'commerce/referrals/[id]', method: 'PATCH', params: extra('referral'), body: () => ({ active: false }) },
  { route: 'commerce/redirects/[id]', method: 'DELETE', params: extra('redirect') },
  { route: 'commerce/stock-locations/[id]', method: 'PATCH', params: extra('stockLocation'), body: () => ({ name: 'p15 renamed' }) },
  { route: 'commerce/purchase-orders/[id]', method: 'GET', params: extra('purchaseOrder') },
  { route: 'commerce/purchase-orders/[id]', method: 'PUT', params: extra('purchaseOrder'),
    body: (a) => ({ supplier_name: 'p15 supplier', lines: [{ variant_id: a.extra.variant, qty_ordered: 5 }] }) },
  { route: 'commerce/purchase-orders/[id]/status', method: 'POST', params: extra('purchaseOrder'), body: () => ({ action: 'cancel' }) },
  { route: 'commerce/purchase-orders/[id]/receive', method: 'POST', params: extra('purchaseOrder'),
    body: (a) => ({ request_key: `p15-${randomUUID()}`, lines: [{ line_id: a.extra.purchaseOrderLine, quantity: 1 }] }) },
  { route: 'commerce/shop/products/[id]/bundle', method: 'PUT', params: extra('shopProduct'), body: () => ({ parts: [] }) },
  // Appointments
  { route: 'appointments/[id]', method: 'GET', params: id('appointmentId') },
  // Batch 3: another workspace's booking has no deal options; another workspace's contact has no bookings card.
  { route: 'appointments/[id]/deals', method: 'GET', params: id('appointmentId') },
  { route: 'appointments/contact/[contactId]', method: 'GET', params: (b) => ({ contactId: b.contactId }) },
  { route: 'appointments/[id]', method: 'PATCH', params: id('appointmentId'), body: () => ({ action: 'cancel', reason: 'staff', expected_version: 1 }) },
  { route: 'appointments/services/[id]', method: 'PATCH', params: rid('appointment_services'), body: () => ({ name: 'p15 tamper' }) },
  { route: 'appointments/locations/[id]', method: 'PATCH', params: rid('appointment_locations'), body: () => ({ name: 'p15 tamper' }) },
  // Broadcasts
  { route: 'broadcasts/[id]/schedule', method: 'PATCH', params: id('broadcastId'), body: () => ({ scheduledAt: new Date(Date.now() + 86400000).toISOString() }) },
  { route: 'broadcasts/[id]/schedule', method: 'DELETE', params: id('broadcastId') },
  { route: 'broadcasts/[id]/pause', method: 'POST', params: id('broadcastId'), body: () => ({}) },
  // Batch 7: another workspace's campaign cannot be cancelled or segmented, and its draft cannot be read, replaced or removed.
  { route: 'broadcasts/[id]/cancel-remaining', method: 'POST', params: id('broadcastId'), body: () => ({}) },
  { route: 'broadcasts/[id]/segment', method: 'POST', params: id('broadcastId'), body: () => ({ result: 'failed' }) },
  { route: 'broadcasts/drafts/[id]', method: 'GET', params: id('broadcastId') },
  { route: 'broadcasts/drafts/[id]', method: 'PUT', params: id('broadcastId'),
    body: () => ({ name: 'p15 taken over', channel: 'whatsapp', audience: { type: 'all' } }) },
  { route: 'broadcasts/drafts/[id]', method: 'DELETE', params: id('broadcastId') },
  { route: 'whatsapp/broadcast/[id]/resume', method: 'POST', params: id('broadcastId'), body: () => ({}) },
  { route: 'whatsapp/broadcast/[id]/reconcile', method: 'GET', params: id('broadcastId') },
  // Flows and automations
  { route: 'flows/[id]', method: 'GET', params: rid('flows') },
  { route: 'flows/[id]', method: 'PUT', params: rid('flows'), body: () => ({ name: 'p15 tamper' }) },
  { route: 'flows/[id]', method: 'DELETE', params: rid('flows') },
  { route: 'flows/[id]/duplicate', method: 'POST', params: rid('flows'), body: () => ({}) },
  { route: 'flows/[id]/activate', method: 'POST', params: rid('flows'), body: () => ({ status: 'active' }) },
  { route: 'flows/[id]/runs', method: 'GET', params: rid('flows') },
  { route: 'flows/[id]/versions', method: 'GET', params: rid('flows') },
  { route: 'automations/[id]', method: 'GET', params: rid('automations') },
  { route: 'automations/[id]', method: 'PATCH', params: rid('automations'), body: () => ({ name: 'p15 tamper' }) },
  { route: 'automations/[id]', method: 'DELETE', params: rid('automations') },
  { route: 'automations/[id]/duplicate', method: 'POST', params: rid('automations'), body: () => ({}) },
  // Lists and segments
  { route: 'lists/[id]', method: 'DELETE', params: extra('list') },
  { route: 'lists/[id]/members', method: 'POST', params: extra('list'), body: (a) => ({ add: [a.contactId] }) },
  { route: 'lists/[id]/contacts', method: 'GET', params: extra('list') },
  { route: 'segments/[id]', method: 'PATCH', params: extra('segment'), body: () => ({ name: 'p15 tamper' }) },
  { route: 'segments/[id]', method: 'DELETE', params: extra('segment') },
  { route: 'segments/[id]/contacts', method: 'GET', params: extra('segment') },
  // Media
  { route: 'media/library/[id]', method: 'DELETE', params: extra('media') },
  // Account settings
  { route: 'account/webhooks/[id]', method: 'PATCH', params: id('webhookEndpointId'), body: () => ({ is_active: false }) },
  { route: 'account/webhooks/[id]', method: 'DELETE', params: id('webhookEndpointId') },
  { route: 'account/webhooks/[id]/deliveries', method: 'GET', params: id('webhookEndpointId') },
  { route: 'account/api-keys/[id]', method: 'DELETE', params: id('apiKeyId') },
  { route: 'account/members/[id]', method: 'PATCH', params: (b) => ({ id: b.users.agent.userId }), body: () => ({ role: 'viewer' }) },
  { route: 'account/members/[id]', method: 'DELETE', params: (b) => ({ id: b.users.agent.userId }) },
  { route: 'account/members/[id]/channels', method: 'PUT', params: (b) => ({ id: b.users.agent.userId }),
    body: () => ({ mode: 'selected', whatsapp: [], instagram: [] }) },
  { route: 'workspace-attributes/[key]', method: 'DELETE', params: (b) => ({ key: b.extra.attribute }) },
  { route: 'teams/[id]', method: 'PUT', params: extra('team'), body: () => ({ name: 'p15 tamper' }) },
  { route: 'teams/[id]', method: 'DELETE', params: extra('team') },
  // Quick replies, templates, knowledge, forms, numbers
  { route: 'quick-replies/[id]', method: 'PATCH', params: rid('quick_replies'), body: () => ({ title: 'p15 tamper' }) },
  { route: 'quick-replies/[id]', method: 'DELETE', params: rid('quick_replies') },
  { route: 'whatsapp/templates/[id]', method: 'DELETE', params: rid('message_templates') },
  { route: 'whatsapp/templates/[id]/duplicate', method: 'POST', params: rid('message_templates'), body: () => ({}) },
  { route: 'whatsapp/templates/[id]/events', method: 'GET', params: rid('message_templates') },
  { route: 'ai/knowledge/[id]', method: 'GET', params: rid('ai_knowledge_documents') },
  { route: 'ai/knowledge/[id]', method: 'PATCH', params: rid('ai_knowledge_documents'), body: () => ({ title: 'p15 tamper' }) },
  { route: 'ai/knowledge/[id]', method: 'DELETE', params: rid('ai_knowledge_documents') },
  { route: 'ai/agents/[id]', method: 'GET', params: extra('aiAgent') },
  { route: 'ai/agents/[id]', method: 'PATCH', params: extra('aiAgent'), body: () => ({ name: 'p15 tamper' }) },
  { route: 'ai/agents/[id]', method: 'DELETE', params: extra('aiAgent') },
  { route: 'ai/agents/[id]/duplicate', method: 'POST', params: extra('aiAgent'), body: () => ({}) },
  { route: 'ai/knowledge/sources/[id]', method: 'GET', params: extra('aiSource') },
  { route: 'ai/knowledge/sources/[id]', method: 'POST', params: extra('aiSource'), body: () => ({}) },
  { route: 'ai/knowledge/sources/[id]', method: 'PATCH', params: extra('aiSource'), body: () => ({ min_role: 'admin' }) },
  { route: 'ai/knowledge/sources/[id]', method: 'PUT', params: extra('aiSource'), body: () => ({ title: 'p15 tamper', content: 'Tampered text' }) },
  { route: 'ai/knowledge/sources/[id]', method: 'DELETE', params: extra('aiSource') },
  { route: 'whatsapp/forms/[id]', method: 'GET', params: extra('form') },
  { route: 'whatsapp/forms/[id]', method: 'DELETE', params: extra('form') },
  { route: 'whatsapp/forms/[id]/responses', method: 'GET', params: extra('form') },
  { route: 'whatsapp/numbers/[id]', method: 'PATCH', params: id('whatsappConfigId'), body: () => ({ display_name: 'p15 tamper' }) },
  { route: 'whatsapp/numbers/[id]', method: 'DELETE', params: id('whatsappConfigId') },
  // Inbox and reports
  { route: 'inbox/saved-filters/[id]', method: 'PATCH', params: extra('savedFilter'), body: () => ({ name: 'p15 tamper' }) },
  { route: 'inbox/saved-filters/[id]', method: 'DELETE', params: extra('savedFilter') },
  { route: 'analytics/reports/schedules/[id]', method: 'PATCH', params: extra('schedule'), body: () => ({ paused: true }) },
  { route: 'analytics/reports/schedules/[id]', method: 'DELETE', params: extra('schedule') },
  // Saved analytics reports (admins and owners): another workspace's report is never read, exported, changed or scheduled.
  { route: 'analytics/saved-reports/[id]', method: 'PATCH', params: extra('savedReport'),
    body: () => ({ name: 'p15 taken over', metrics: ['new'], group: 'day', channel: 'all', preset: '7d', format: 'csv' }) },
  { route: 'analytics/saved-reports/[id]', method: 'DELETE', params: extra('savedReport') },
  { route: 'analytics/saved-reports/[id]/duplicate', method: 'POST', params: extra('savedReport') },
  { route: 'analytics/saved-reports/[id]/preview', method: 'GET', params: extra('savedReport') },
  { route: 'analytics/saved-reports/[id]/export', method: 'GET', params: extra('savedReport'), query: () => 'format=csv' },
  { route: 'analytics/saved-reports/[id]/schedule', method: 'PUT', params: extra('savedReport'),
    body: (a) => ({ cadence: 'weekly', hour_local: 9, minute_local: 30, recipients: [a.users.owner.userId] }) },
  { route: 'analytics/saved-reports/[id]/schedule', method: 'DELETE', params: extra('savedReport') },
];

/**
 * Mutation cases that refuse even on the caller's own fresh rows, for a state reason (not the tenant
 * lookup); the positive control expects exactly this status. Any other own-row 403/404 fails it.
 */
export const OWN_ROW_REFUSALS: Record<string, { status: number; reason: string }> = {
  'POST commerce/orders/[id]/edit/[editId]/balance-link': {
    status: 404,
    reason: 'the fixture order has no edit, so an unknown edit id is not found for its own workspace too; the owner path (and another workspace refused) is in order-edits.integration.test.ts',
  },
  'POST commerce/orders/[id]/shipment/pickup': {
    status: 404,
    reason: 'the fixture order has no shipment, so there is no pickup to request for its own workspace either; the pickup path is in shipments.integration.test.ts',
  },
};

/** Dynamic routes outside tenant-session id semantics, with the reason. */
export const EXEMPT: Record<string, string> = {
  'auth/[action]': 'pre-session auth endpoints',
  'invitations/[token]/peek': 'invitation token, not a tenant id',
  'invitations/[token]/redeem': 'invitation token, not a tenant id',
  'crm/[resource]': 'data gateway: covered resource by resource in cross-tenant.contracts.integration.test.ts',
  'crm/actions/[operation]': 'fixed RPCs: covered in cross-tenant.contracts.integration.test.ts',
  'payments/razorpay/webhook/[accountId]': 'signature-authenticated webhook: worker-db route test',
  'fulfilment/tracking/[accountId]': 'signature-authenticated webhook: worker-db route test',
  'integrations/woocommerce/webhook/[storeId]': 'signature-authenticated webhook: worker-db route test',
  'integrations/couriers/[provider]': 'fixed courier name (delhivery or shipway), not an id; the workspace comes from the session: couriers.integration.test.ts',
  'integrations/couriers/[provider]/test': 'fixed courier name (delhivery or shipway), not an id; the workspace comes from the session: couriers.integration.test.ts',
  'whatsapp/forms/endpoint/[accountId]': 'Meta-encrypted data exchange endpoint, key per account',
  'reports/shared/[shareId]': 'public share link (token-authorized)',
  'reports/shared/[shareId]/info': 'public share link (token-authorized)',
};
const EXEMPT_PREFIXES = ['public/', 'platform/', 'v1/'];

/**
 * Dynamic routes with no case yet (the visible gap, published in the release evidence). New routes
 * must be added to CASES or EXEMPT; this list may only shrink.
 */
export const KNOWN_UNMAPPED = [
  'account/export/[id]/download',
  'account/invitations/[id]',
  'account/support-grants/[id]',
  // Admin read of the AI activity log; getReplyEvent scopes by account_id and RLS (reply-events.integration.test.ts).
  'ai/activity/[id]',
  'ai/assess/conversation/[id]',
  'ai/assess/conversation/[id]/refresh',
  'ai/assist/suggestions/[id]/decision',
  'ai/autoreply/[conversationId]',
  'ai/insights/[id]',
  'ai/unanswered/[id]',
  'analytics/reports/[id]/download',
  'analytics/reports/[id]/shares',
  'analytics/reports/[id]/shares/[shareId]',
  'appointments/[id]/meeting',
  'appointments/booking-pages/[id]',
  'appointments/exceptions/[id]',
  'appointments/messages/[id]/resolve',
  'appointments/staff/[id]',
  'appointments/tasks/[id]',
  'billing/invoices/[id]',
  'commerce/catalogs/[id]',
  'commerce/catalogs/[id]/sync',
  'commerce/coupons/[id]',
  'commerce/documents/[id]',
  'commerce/events/[id]/resolve',
  'commerce/inventory/[variantId]/adjust',
  'commerce/inventory/[variantId]/threshold',
  'commerce/orders/[id]/feedback',
  'commerce/orders/[id]/shipment/awb',
  'commerce/orders/[id]/shipment/label',
  'commerce/payment-exceptions/[id]/resolve',
  'commerce/returns/[id]',
  'commerce/shipment-exceptions/[id]',
  'commerce/shipping-rates/[id]',
  'commerce/shop/categories/[id]',
  'commerce/shop/products/[id]',
  'commerce/shop/products/[id]/archive',
  'commerce/shop/products/[id]/publish',
  'commerce/shop/products/[id]/variants',
  'commerce/shop/products/[id]/variants/[variantId]',
  'commerce/storefront-links/[id]',
  'contacts/[id]/identities/link',
  'contacts/[id]/identities/unlink',
  'flows/[id]/dry-run',
  'flows/[id]/number',
  'flows/[id]/runs/[runId]',
  'flows/[id]/runs/[runId]/replay',
  'flows/[id]/runs/cancel',
  'flows/[id]/runs/migrate',
  'flows/[id]/versions/[versionId]',
  'inbox/reminders/[id]',
  'inbox/routing-rules/[id]',
  // Reminder and scheduled-reply ids: a row of another member or workspace is notFound; proved by src/lib/inbox/follow-ups.integration.test.ts.
  'inbox/scheduled-replies/[id]',
  'instagram/accounts/[id]',
  'instagram/accounts/[id]/comment-rules',
  'instagram/accounts/[id]/comment-rules/[ruleId]',
  // Another workspace's account or rule is not_found: src/lib/instagram/tools.integration.test.ts.
  'instagram/accounts/[id]/comment-rules/[ruleId]/convert',
  'instagram/accounts/[id]/health',
  // Another workspace's account is not_found: tools.integration.test.ts (starters), media-picker.integration.test.ts (media).
  'instagram/accounts/[id]/ice-breakers',
  'instagram/accounts/[id]/media',
  // Persistent menu: another workspace's account id answers not_found, proved by persistent-menu.integration.test.ts.
  'instagram/accounts/[id]/persistent-menu',
  // Calls Instagram for the caller's own account (no positive control here); tenancy.integration.test.ts covers B's id -> not_found.
  'instagram/accounts/[id]/posts',
  // Decides a draft of the caller's own workspace; ai-comments.integration.test.ts covers workspace B's session -> not_found and the agent -> forbidden.
  'instagram/ai-comments/[id]',
  'meta-ads/conversions/[id]/resolve',
  'meta-ads/leads/[id]',
  // Another workspace's change id is not_found for both (a read or a dismiss of the caller's own changes only): src/lib/meta-ads/manage.integration.test.ts.
  'meta-ads/manage/changes/[id]/dismiss',
  'meta-ads/manage/changes/[id]/recheck',
  'payments/customer-payments/[id]/refund',
  'payments/refunds/[id]',
  'whatsapp/forms/[id]/duplicate',
  // Calls Meta for the caller's own form (no positive control here); findForm answers 404 for another workspace's id.
  'whatsapp/forms/[id]/meta-check',
  'whatsapp/forms/[id]/publish',
  'whatsapp/forms/[id]/responses/export',
  'whatsapp/media/[mediaId]',
  'whatsapp/numbers/[id]/profile',
  // Stage 5 (ManyChat parity). Each has a dedicated cross-workspace test:
  // node stats: stage5-engine.integration.test.ts (another workspace's flow reads as null).
  'flows/[id]/node-stats',
  // Labels and member capacity: inbox-organisation.integration.test.ts.
  'inbox/labels/[id]',
  'inbox/labels/[id]/conversations/[conversationId]',
  'account/members/[id]/capacity',
  // Folders: folders.integration.test.ts; conversion event types: conversion-events.integration.test.ts.
  'flows/folders/[id]',
  'flows/[id]/folder',
  'account/conversion-events/[id]',
  // Sequences, their messages and subscribers: sequences.integration.test.ts.
  'sequences/[id]',
  'sequences/[id]/messages',
  'sequences/[id]/messages/[messageId]',
  'sequences/[id]/subscribers',
  // Who handled a chat: another workspace's or a hidden chat answers 404 (handling-history.integration.test.ts).
  'conversations/[id]/handling',
];

function dynamicRoutes(): string[] {
  return Object.keys(routeModules)
    .map((path) => path.replace(/^\/src\/app\/api\//, '').replace(/\/route\.ts$/, ''))
    .filter((route) => route.includes('['))
    .sort();
}

describe('[TEN-01][SEC-03] cross-tenant route coverage', () => {
  it('every dynamic route is mapped, exempt, or a pinned known gap', () => {
    const mapped = new Set(CASES.map((c) => c.route));
    const unmapped = dynamicRoutes().filter((route) => !mapped.has(route) && !Object.hasOwn(EXEMPT, route)
      && !EXEMPT_PREFIXES.some((prefix) => route.startsWith(prefix)));
    // New dynamic routes must be covered; a newly mapped route must leave KNOWN_UNMAPPED.
    expect(unmapped.filter((route) => !KNOWN_UNMAPPED.includes(route))).toEqual([]);
    expect(KNOWN_UNMAPPED.filter((route) => !unmapped.includes(route))).toEqual([]);
  });

  it('every case points at a real route file and method', async () => {
    const problems: string[] = [];
    for (const c of CASES) {
      const loader = routeModules[`/src/app/api/${c.route}/route.ts`];
      if (!loader) { problems.push(`missing ${c.route}`); continue; }
      const mod = (await loader()) as Record<string, unknown>;
      if (typeof mod[c.method] !== 'function') problems.push(`${c.method} ${c.route}`);
    }
    expect(problems).toEqual([]);
  }, 120000);
});

const TABLES = ['contacts', 'conversations', 'messages', 'tags', 'contact_tags', 'orders', 'appointments', 'appointment_services',
  'appointment_locations', 'broadcasts', 'broadcast_recipients', 'broadcast_drafts', 'flows', 'flow_nodes', 'flow_runs', 'automations', 'automation_steps',
  'contact_lists', 'contact_list_members', 'segments', 'teams', 'payment_links', 'media_objects', 'conversation_notes',
  'workspace_attributes', 'report_schedules', 'analytics_saved_reports', 'saved_filters', 'whatsapp_forms', 'webhook_endpoints', 'api_keys',
  'account_memberships', 'quick_replies', 'message_templates', 'ai_knowledge_documents', 'whatsapp_config', 'accounts',
  'instagram_message_templates', 'custom_fields', 'contact_custom_values', 'contact_activity',
  'deal_notes', 'shop_reviews', 'shop_products', 'shop_variants', 'shop_collections', 'shop_platform_imports', 'shop_meta_sync_items', 'ai_agents',
  'ai_knowledge_sources', 'shop_auto_discounts', 'shop_customer_groups', 'shop_customer_group_members', 'shop_price_lists',
  'shop_price_list_prices', 'shop_discount_rules', 'shop_gift_rules', 'shop_email_campaigns', 'shop_referral_codes', 'shop_redirects',
  'stock_locations', 'purchase_orders', 'purchase_order_lines', 'shop_bundle_parts'];

async function existingTables(): Promise<string[]> {
  const rows = await fixtureOwnerPool().query<{ t: string }>(
    "SELECT table_name AS t FROM information_schema.tables WHERE table_schema='public' AND table_name = ANY($1::text[])", [TABLES]);
  return rows.rows.map((r) => r.t).sort();
}

async function snapshot(accountId: string, tables: string[]): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const table of tables) {
    const column = table === 'accounts' ? 'id' : 'account_id';
    const rows = await fixtureOwnerPool().query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE t.${column}=$1::uuid ORDER BY to_jsonb(t)::text`, [accountId]);
    out[table] = rows.rows.map((r) => r.row);
  }
  return out;
}

/** Tenant-owned rows the base fixture does not make, created as owner for the route cases. */
async function addExtras(t: TenantFixture, tag: string): Promise<Extra> {
  const pool = fixtureOwnerPool();
  const one = async (sql: string, values: unknown[]) => String((await pool.query<{ id: string }>(`${sql} RETURNING id`, values)).rows[0].id);
  const u = t.users.owner.userId, a = t.accountId;
  const mediaKey = `account-${a}/library/${randomUUID()}.png`;
  const groupId = await one('INSERT INTO shop_customer_groups(account_id,name,created_by) VALUES($1,$2,$3)', [a, `p15 group ${tag}`, u]);
  const poId = await one("INSERT INTO purchase_orders(account_id,supplier_name,currency,created_by) VALUES($1,$2,'INR',$3)", [a, `p15 supplier ${tag}`, u]);
  return {
    list: await one('INSERT INTO contact_lists(account_id,user_id,name) VALUES($1,$2,$3)', [a, u, `p15 list ${tag}`]),
    segment: await one('INSERT INTO segments(account_id,user_id,name,filter) VALUES($1,$2,$3,$4::jsonb)', [a, u, `p15 segment ${tag}`,
      JSON.stringify({ conditions: [{ field: 'tags', op: 'has_any', tagIds: [t.ids.tags] }] })]),
    team: await one('INSERT INTO teams(account_id,name) VALUES($1,$2)', [a, `p15 team ${tag}`]),
    paymentLink: await one("INSERT INTO payment_links(account_id,provider,reference_id,amount_minor,currency,order_id,contact_id,status) VALUES($1,'razorpay',$2,1000,'INR',$3,$4,'created')",
      [a, `p15${randomUUID().replaceAll('-', '')}`.slice(0, 32), t.orderId, t.contactId]),
    media: await one("INSERT INTO media_objects(account_id,uploaded_by,object_key,bucket,content_type,byte_size,original_name,in_library) VALUES($1,$2,$3,'chat-media','image/png',10,'p15.png',true)",
      [a, u, mediaKey]),
    mediaKey,
    note: await one('INSERT INTO conversation_notes(account_id,conversation_id,author_id,body) VALUES($1,$2,$3,$4)', [a, t.conversationId, u, `p15 note ${tag}`]),
    attribute: (await pool.query('INSERT INTO workspace_attributes(account_id,key,value) VALUES($1,$2,$3) RETURNING key', [a, `p15_${tag}_only`, `value ${tag}`])).rows[0].key,
    schedule: await one("INSERT INTO report_schedules(account_id,kind,cadence,recipients,created_by,next_run_at) VALUES($1,'campaign_summary','weekly',ARRAY[$2::uuid],$2,NOW()+interval '1 day')",
      [a, u]),
    savedFilter: await one("INSERT INTO saved_filters(account_id,user_id,name) VALUES($1,$2,'p15 view')", [a, u]),
    form: await one("INSERT INTO whatsapp_forms(account_id,user_id,name,category,definition) VALUES($1,$2,$3,'OTHER',$4::jsonb)",
      [a, u, `p15 form ${tag}`, JSON.stringify({ screens: [] })]),
    dealNote: await one('INSERT INTO deal_notes(account_id,deal_id,body,created_by) VALUES($1,$2,$3,$4)', [a, t.ids.deals, `p15 deal note ${tag}`, u]),
    shopProduct: await one('INSERT INTO shop_products(account_id,name,created_by) VALUES($1,$2,$3)', [a, `p15 product ${tag}`, u]),
    igTemplate: await one("INSERT INTO instagram_message_templates(account_id,name,kind,payload,created_by) VALUES($1,$2,'button',$3::jsonb,$4)",
      [a, `p15 template ${tag}`, JSON.stringify({ text: 'Hello', buttons: [{ type: 'postback', title: 'Hi', payload: 'reply:Hi' }] }), u]),
    customField: await one("INSERT INTO custom_fields(account_id,user_id,field_name,field_type,field_options) VALUES($1,$2,$3,'choice',$4::jsonb)",
      [a, u, `p15 plan ${tag}`, JSON.stringify(['Starter', 'Growth'])]),
    // A non-default, switched-off agent (the default one cannot be deleted, which would be an own-row refusal).
    aiAgent: await one("INSERT INTO ai_agents(account_id,name,role,instructions,channels) VALUES($1,$2,'support','Synthetic agent',ARRAY['whatsapp'])",
      [a, `p15 agent ${tag}`]),
    // A ready text source (a queued one would make the re-index case a 409 busy).
    aiSource: await one("INSERT INTO ai_knowledge_sources(account_id,kind,title,status) VALUES($1,'text',$2,'ready')", [a, `p15 source ${tag}`]),
    savedReport: await savedReportWithSchedule(a, u, tag),
    // One review of the workspace's own order and its first product (the product row is made just above).
    review: await one('INSERT INTO shop_reviews(account_id,product_id,order_id,contact_id,rating) SELECT $1, id, $2, $3, 5 FROM shop_products WHERE account_id=$1 LIMIT 1',
      [a, t.orderId, t.contactId]),
    collection: await one("INSERT INTO shop_collections(account_id,title,slug,created_by) VALUES($1,$2,$3,$4)", [a, `p15 collection ${tag}`, `p15-${tag}`.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 60), u]),
    platformImport: await one("INSERT INTO shop_platform_imports(account_id,requested_by,platform,source_url) VALUES($1,$2,'shopify',$3)",
      [a, u, `p15-${tag}.myshopify.com`]),
    metaSyncVariant: await uncertainSyncVariant(a, tag),
    autoDiscount: await one("INSERT INTO shop_auto_discounts(account_id,name,kind,percent_bps,created_by) VALUES($1,$2,'percent_off_over',1000,$3)",
      [a, `p15 discount ${tag}`, u]),
    // Store plan Phase 8 rows (the product and its variant are the workspace's own).
    variant: await one("INSERT INTO shop_variants(account_id,product_id,sku) SELECT $1, id, 'P15-SKU' FROM shop_products WHERE account_id=$1 ORDER BY created_at LIMIT 1", [a]),
    customerGroup: groupId,
    priceList: await one('INSERT INTO shop_price_lists(account_id,name,group_id,created_by) VALUES($1,$2,$3,$4)', [a, `p15 list ${tag}`, groupId, u]),
    discountRule: await one("INSERT INTO shop_discount_rules(account_id,name,group_id,kind,value,created_by) VALUES($1,$2,$3,'percent',500,$4)", [a, `p15 rule ${tag}`, groupId, u]),
    giftRule: await one('INSERT INTO shop_gift_rules(account_id,name,min_subtotal_minor,gift_variant_id,created_by) SELECT $1,$2,1000,id,$3 FROM shop_variants WHERE account_id=$1 LIMIT 1', [a, `p15 gift ${tag}`, u]),
    emailCampaign: await one('INSERT INTO shop_email_campaigns(account_id,name,subject,body,created_by) VALUES($1,$2,$3,$4,$5)', [a, `p15 campaign ${tag}`, 'p15 subject', 'p15 body', u]),
    purchaseOrder: poId,
    purchaseOrderLine: await one('INSERT INTO purchase_order_lines(account_id,purchase_order_id,variant_id,qty_ordered) SELECT $1,$2,id,5 FROM shop_variants WHERE account_id=$1 LIMIT 1', [a, poId]),
    redirect: await one("INSERT INTO shop_redirects(account_id,from_path,to_path,created_by) VALUES($1,'/p15-old','/p15-new',$2)", [a, u]),
    referral: await one("INSERT INTO shop_referral_codes(account_id,code,kind,name,created_by) VALUES($1,'AAAAAA22','affiliate','p15 affiliate',$2)", [a, u]),
    stockLocation: await one('INSERT INTO stock_locations(account_id,name,created_by) VALUES($1,$2,$3)', [a, `p15 location ${tag}`, u]),
    // An uncertain send outside any job: "send again" only retires it, nothing is queued or sent.
    reviewIntent: await one("INSERT INTO outbound_intents(account_id,idempotency_key,status) VALUES($1,$2,'unknown')", [a, `${a}:p15-review:${randomUUID()}`]),
  };
}

/** A variant of the workspace's product whose Meta catalogue item is 'uncertain', so reconcile has a row to act on. Returns the variant id. */
async function uncertainSyncVariant(accountId: string, tag: string): Promise<string> {
  const pool = fixtureOwnerPool();
  const sku = `P15-SYNC-${tag}`.toUpperCase();
  const variant = String((await pool.query<{ id: string }>(
    'INSERT INTO shop_variants(account_id,product_id,sku,price_minor) SELECT $1, id, $2, 1000 FROM shop_products WHERE account_id=$1 LIMIT 1 RETURNING id',
    [accountId, sku])).rows[0].id);
  await pool.query("INSERT INTO shop_meta_sync_items(account_id,variant_id,catalog_id,retailer_id,status,method,error_code) VALUES($1,$2,'1234567890',$3,'uncertain','CREATE','outcome_unknown')",
    [accountId, variant, sku]);
  return variant;
}

/** A saved analytics report with an email schedule, so "Stop sending" has something to stop on the caller's own row. */
async function savedReportWithSchedule(accountId: string, userId: string, tag: string): Promise<string> {
  const pool = fixtureOwnerPool();
  const report = String((await pool.query<{ id: string }>(
    "INSERT INTO analytics_saved_reports(account_id,name,metrics,group_by,channel,range_preset,format,created_by) VALUES($1,$2,ARRAY['new','resolved'],'day','all','7d','csv',$3) RETURNING id",
    [accountId, `p15 report ${tag}`, userId])).rows[0].id);
  await pool.query("INSERT INTO report_schedules(account_id,kind,cadence,recipients,created_by,next_run_at,saved_report_id,minute_local) VALUES($1,'saved_report','weekly',ARRAY[$2::uuid],$2,NOW()+interval '1 day',$3,15)",
    [accountId, userId, report]);
  return report;
}

async function invoke(c: Case, caller: Ids, target: Ids): Promise<Response> {
  const mod = (await routeModules[`/src/app/api/${c.route}/route.ts`]()) as Record<string, (r: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>>;
  const params = c.params(target);
  const path = `/api/${c.route.replace(/\[([^\]]+)\]/g, (_m, key: string) => encodeURIComponent(params[key]))}${c.query ? `?${c.query(target)}` : ''}`;
  const request = await signedRequest(caller.users[c.as ?? 'owner'], c.method, path, c.method === 'GET' ? undefined : (c.body?.(caller, target) ?? {}));
  const saved = Object.fromEntries(Object.keys(c.env ?? {}).map((key) => [key, process.env[key]]));
  Object.assign(process.env, c.env ?? {});
  try {
    return await callRoute(mod[c.method], request, params);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe.skipIf(!databases)('[TEN-01][SEC-03] cross-tenant id routes', () => {
  let pair: TenantPair;
  let a: Ids, b: Ids;
  let tables: string[];

  beforeAll(async () => {
    pair = await createTenantPair({ label: 'routes' });
    a = { ...pair.a, extra: await addExtras(pair.a, 'a') };
    b = { ...pair.b, extra: await addExtras(pair.b, 'b') };
    tables = await existingTables();
  }, 120000);
  afterAll(async () => {
    if (pair) await cleanupTenants([pair.a.accountId, pair.b.accountId]);
    await closeFixture();
    await disconnectDatabases();
  }, 60000);

  it('tenant A with tenant B ids is refused and B is unchanged, for every case', async () => {
    const before = await snapshot(b.accountId, tables);
    const wrong: string[] = [];
    for (const c of CASES) {
      const response = await invoke(c, a, b);
      const text = await response.text();
      for (const value of [b.contactId, b.conversationId, b.orderId, b.extra.mediaKey])
        if (text.includes(value)) wrong.push(`${c.method} ${c.route} leaked a B id`);
      const allowed = c.validatesBodyFirst ? [400, 403, 404] : [403, 404];
      if (!allowed.includes(response.status)) wrong.push(`${c.method} ${c.route} -> ${response.status}`);
    }
    expect(wrong).toEqual([]);
    expect(await snapshot(b.accountId, tables)).toEqual(before);
  }, 300000);

  it('positive control: the GET cases answer 200 for the caller\'s own ids, so the refusals are not a harness fault', async () => {
    const wrong: string[] = [];
    for (const c of CASES.filter((x) => x.method === 'GET')) {
      const response = await invoke(c, a, a);
      if (response.status !== 200) wrong.push(`GET ${c.route} -> ${response.status}`);
    }
    expect(wrong).toEqual([]);
  }, 120000);

  it('positive control: each mutation case as A on its own fresh rows is not refused with 403/404, so the cross-tenant refusals come from the tenant lookup', async () => {
    const wrong: string[] = [];
    for (const c of CASES.filter((x) => x.method !== 'GET')) {
      // A fresh pair per case: mutations (deletes, cancels) would otherwise change the rows later cases need.
      const fresh = await createTenantPair({ label: 'routes-pc' });
      try {
        const own: Ids = { ...fresh.a, extra: await addExtras(fresh.a, 'pc') };
        const response = await invoke(c, own, own);
        const expected = OWN_ROW_REFUSALS[`${c.method} ${c.route}`];
        if (expected ? response.status !== expected.status : [403, 404].includes(response.status))
          wrong.push(`${c.method} ${c.route} -> ${response.status}`);
      } finally {
        await cleanupTenants([fresh.a.accountId, fresh.b.accountId]);
      }
    }
    expect(wrong).toEqual([]);
  }, 600000);

  it('a storage object key under tenant B is refused before any storage access', async () => {
    const mod = (await routeModules['/src/app/api/media/object/route.ts']()) as { GET: (r: Request) => Promise<Response> };
    const request = await signedRequest(a.users.owner, 'GET', `/api/media/object?bucket=chat-media&key=${encodeURIComponent(b.extra.mediaKey)}`);
    const response = await callRoute(mod.GET, request);
    expect([403, 404]).toContain(response.status);
  }, 30000);

  it('list routes return no tenant B ids to tenant A', async () => {
    const lists: [string, string, string?][] = [['lists', 'GET'], ['segments', 'GET'], ['teams', 'GET'], ['account/webhooks', 'GET'],
      ['workspace-attributes', 'GET'], ['notifications/preferences', 'GET'], ['inbox/saved-filters', 'GET'], ['whatsapp/forms', 'GET'],
      ['media/library', 'GET'], ['account/api-keys', 'GET'], ['account/members', 'GET'], ['commerce/orders', 'GET'],
      ['appointments', 'GET', `from=${new Date(Date.now() - 86400000).toISOString()}&to=${new Date(Date.now() + 30 * 86400000).toISOString()}`],
      ['payments/links', 'GET'], ['analytics/reports/schedules', 'GET'], ['flows', 'GET'], ['automations', 'GET']];
    const bIds = [...Object.values(b.ids), ...Object.values(b.extra),
      ...Object.values(b.users).map((u) => u.userId)];
    const leaks: string[] = [];
    const checked: string[] = [];
    const wrong: string[] = [];
    const bodies: string[] = [];
    for (const [route, method, query] of lists) {
      const loader = routeModules[`/src/app/api/${route}/route.ts`];
      if (!loader) continue;
      const mod = (await loader()) as Record<string, (r: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>>;
      if (typeof mod[method] !== 'function') continue;
      const response = await callRoute(mod[method], await signedRequest(a.users.owner, method, `/api/${route}${query ? `?${query}` : ''}`));
      const text = await response.text();
      checked.push(route);
      // A refusal body has no B ids either, so every list must actually answer.
      if (response.status !== 200) wrong.push(`${route} -> ${response.status}`);
      else bodies.push(text);
      for (const value of bIds) if (text.includes(value)) leaks.push(`${route} leaked ${value === b.accountId ? 'B account' : 'a B id'}`);
    }
    expect(checked).toHaveLength(lists.length);
    expect(wrong).toEqual([]);
    expect(leaks).toEqual([]);
    // Positive control: the lists really read A's rows.
    const all = bodies.join('\n');
    const ownIds = { list: a.extra.list, segment: a.extra.segment, team: a.extra.team, schedule: a.extra.schedule,
      savedFilter: a.extra.savedFilter, form: a.extra.form, flow: a.ids.flows, automation: a.ids.automations, appointment: a.appointmentId };
    expect(Object.entries(ownIds).filter(([, value]) => !all.includes(value)).map(([key]) => key)).toEqual([]);
  }, 120000);

  // Role matrix on A's own rows: a role below the route's requirement gets 403 and nothing changes.
  const ROLE_CASES: (Case & { permission?: keyof typeof FEATURE_PERMISSIONS; target: (a: Ids) => Record<string, string> })[] = [
    { route: 'account/webhooks/[id]', method: 'DELETE', as: 'agent', params: id('webhookEndpointId'), target: id('webhookEndpointId') },
    { route: 'account/api-keys/[id]', method: 'DELETE', as: 'agent', params: id('apiKeyId'), target: id('apiKeyId') },
    { route: 'teams/[id]', method: 'DELETE', as: 'agent', params: extra('team'), target: extra('team') },
    { route: 'workspace-attributes/[key]', method: 'DELETE', as: 'agent', params: (t) => ({ key: t.extra.attribute }), target: (t) => ({ key: t.extra.attribute }) },
    { route: 'account/members/[id]', method: 'PATCH', as: 'agent', params: (t) => ({ id: t.users.viewer.userId }), body: () => ({ role: 'agent' }), target: (t) => ({ id: t.users.viewer.userId }) },
    { route: 'quick-replies/[id]', method: 'DELETE', as: 'viewer', params: rid('quick_replies'), target: rid('quick_replies') },
    { route: 'flows/[id]', method: 'DELETE', as: 'viewer', params: rid('flows'), target: rid('flows') },
    { route: 'flows/[id]/activate', method: 'POST', as: 'viewer', permission: 'flows.publish', params: rid('flows'), body: () => ({ status: 'active' }), target: rid('flows') },
    { route: 'whatsapp/templates/[id]', method: 'DELETE', as: 'agent', permission: 'templates.submit', params: rid('message_templates'), target: rid('message_templates') },
    { route: 'ai/knowledge/[id]', method: 'DELETE', as: 'agent', permission: 'ai.knowledge', params: rid('ai_knowledge_documents'), target: rid('ai_knowledge_documents') },
    { route: 'whatsapp/broadcast/[id]/resume', method: 'POST', as: 'viewer', permission: 'campaigns.send', params: id('broadcastId'), body: () => ({}), target: id('broadcastId') },
    { route: 'broadcasts/[id]/schedule', method: 'DELETE', as: 'viewer', permission: 'campaigns.send', params: id('broadcastId'), target: id('broadcastId') },
    { route: 'broadcasts/[id]/pause', method: 'POST', as: 'viewer', permission: 'campaigns.send', params: id('broadcastId'), body: () => ({}), target: id('broadcastId') },
    { route: 'commerce/orders/[id]/offline-payment', method: 'POST', as: 'agent', permission: 'commerce.record_payments', params: id('orderId'), body: () => ({ amount: '10.00', method: 'cash', client_request_id: randomUUID() }), target: id('orderId') },
    { route: 'appointments/[id]', method: 'PATCH', as: 'viewer', permission: 'appointments.manage', params: id('appointmentId'), body: () => ({ action: 'cancel', reason: 'staff', expected_version: 1 }), target: id('appointmentId') },
    { route: 'appointments/services/[id]', method: 'PATCH', as: 'agent', permission: 'appointments.settings', params: rid('appointment_services'), body: () => ({ name: 'p15 tamper' }), target: rid('appointment_services') },
    { route: 'whatsapp/forms/[id]', method: 'DELETE', as: 'agent', params: extra('form'), target: extra('form') },
    { route: 'whatsapp/numbers/[id]', method: 'DELETE', as: 'agent', params: id('whatsappConfigId'), target: id('whatsappConfigId') },
    { route: 'payments/refunds/[id]', method: 'POST', as: 'agent', permission: 'commerce.refunds', params: () => ({ id: randomUUID() }), body: () => ({}), target: () => ({}) },
  ];

  it('a role below the route requirement gets 403 on its own workspace and nothing changes', async () => {
    const before = await snapshot(a.accountId, tables);
    const wrong: string[] = [];
    for (const c of ROLE_CASES) {
      const response = await invoke({ ...c, params: c.target }, a, a);
      if (response.status !== 403) wrong.push(`${c.as} ${c.method} ${c.route} -> ${response.status}`);
    }
    expect(wrong).toEqual([]);
    expect(await snapshot(a.accountId, tables)).toEqual(before);
  }, 120000);
});
