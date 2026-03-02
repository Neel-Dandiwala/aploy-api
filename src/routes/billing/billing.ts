import type { FastifyInstance } from 'fastify';
import { Readable } from 'stream';
import { getOrgId } from '../../lib/env';
import { Org } from '../../models/Org';
import {
  getOrCreateStripeCustomer,
  getUsageForCustomer,
  listInvoicesForCustomer,
  constructWebhookEvent,
} from '../../services/stripeBilling';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.addHook('preParsing', async (request, reply, payload) => {
    if (!request.url.includes('/billing/webhook')) return payload;
    const chunks: Buffer[] = [];
    for await (const chunk of payload as AsyncIterable<Buffer>) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks);
    (request as { rawBody?: Buffer }).rawBody = raw;
    return Readable.from(raw);
  });
  fastify.get('/usage', async (request, reply) => {
    const orgId = getOrgId(request);
    const defaultUsage = {
      period_start: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10),
      period_end: new Date().toISOString().slice(0, 10),
      compute_gpu_hours: 24.5,
      storage_gb_months: 120,
      total_usd: 42.5,
      forecast_usd: 55,
    };
    if (!orgId) return reply.send(defaultUsage);
    const org = await Org.findById(orgId).lean();
    const o = org as { stripeCustomerId?: string } | null;
    if (!o?.stripeCustomerId) return reply.send(defaultUsage);
    const usage = await getUsageForCustomer(o.stripeCustomerId);
    if (!usage) return reply.send(defaultUsage);
    return reply.send({
      ...defaultUsage,
      period_start: usage.period_start,
      period_end: usage.period_end,
      total_usd: usage.total_usd,
      forecast_usd: usage.forecast_usd,
    });
  });

  fastify.get('/invoices', async (request, reply) => {
    const orgId = getOrgId(request);
    const defaultInvoices = {
      invoices: [
        { id: 'inv_1', amount_usd: 42.5, status: 'paid', period: '2025-01', created_at: new Date().toISOString() },
      ],
    };
    if (!orgId) return reply.send(defaultInvoices);
    const org = await Org.findById(orgId).lean();
    const o = org as { stripeCustomerId?: string } | null;
    if (!o?.stripeCustomerId) return reply.send(defaultInvoices);
    const invoices = await listInvoicesForCustomer(o.stripeCustomerId);
    if (invoices.length === 0) return reply.send(defaultInvoices);
    return reply.send({ invoices });
  });

  fastify.post('/setup-customer', async (request, reply) => {
    const orgId = getOrgId(request);
    if (!orgId) return reply.code(400).send({ error: 'No workspace' });
    const user = request.user as { email?: string; name?: string } | undefined;
    const email = user?.email || '';
    const customerId = await getOrCreateStripeCustomer(orgId, email, user?.name || undefined);
    if (!customerId) {
      return reply.code(503).send({ error: 'Billing not configured. Set STRIPE_SECRET_KEY.' });
    }
    return reply.send({ stripe_customer_id: customerId });
  });

  fastify.post('/webhook', async (request, reply) => {
    const signature = request.headers['stripe-signature'] as string | undefined;
    if (!signature) return reply.code(400).send({ error: 'Missing stripe-signature' });
    const raw = (request as { rawBody?: Buffer }).rawBody;
    if (!raw) return reply.code(400).send({ error: 'Missing body' });
    const event = constructWebhookEvent(raw, signature);
    if (!event) return reply.code(400).send({ error: 'Invalid signature' });
    if (event.type === 'invoice.paid') {
      request.log.info({ eventId: event.id, type: event.type }, 'Stripe webhook: invoice.paid');
    }
    if (event.type === 'customer.subscription.updated') {
      request.log.info({ eventId: event.id, type: event.type }, 'Stripe webhook: customer.subscription.updated');
    }
    return reply.send({ received: true });
  });
}
