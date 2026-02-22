import Stripe from 'stripe';
import type { Types } from 'mongoose';
import { Org } from '../models/Org';

let stripe: Stripe | null = null;

function getStripe(): Stripe | null {
  if (stripe) return stripe;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith('sk_') === false) return null;
  stripe = new Stripe(key);
  return stripe;
}

export async function getOrCreateStripeCustomer(orgId: Types.ObjectId, email: string, name?: string): Promise<string | null> {
  const client = getStripe();
  if (!client) return null;
  const org = await Org.findById(orgId);
  if (!org) return null;
  const o = org as { stripeCustomerId?: string };
  if (o.stripeCustomerId) return o.stripeCustomerId;
  const customer = await client.customers.create({
    email,
    name: name ?? undefined,
    metadata: { orgId: orgId.toString() },
  });
  org.stripeCustomerId = customer.id;
  await org.save();
  return customer.id;
}

export async function getUsageForCustomer(customerId: string): Promise<{
  period_start: string;
  period_end: string;
  total_usd: number;
  forecast_usd?: number;
} | null> {
  const client = getStripe();
  if (!client) return null;
  try {
    const upcoming = await client.invoices.createPreview({ customer: customerId });
    const period_start = upcoming.period_start
      ? new Date(upcoming.period_start * 1000).toISOString().slice(0, 10)
      : new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
    const period_end = upcoming.period_end
      ? new Date(upcoming.period_end * 1000).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    const total_usd = (upcoming.amount_due ?? 0) / 100;
    return { period_start, period_end, total_usd, forecast_usd: total_usd };
  } catch {
    return null;
  }
}

export async function listInvoicesForCustomer(customerId: string): Promise<Array<{ id: string; amount_usd: number; status: string; period?: string; created_at: string }>> {
  const client = getStripe();
  if (!client) return [];
  try {
    const list = await client.invoices.list({ customer: customerId, limit: 12 });
    return list.data.map((inv) => ({
      id: inv.id,
      amount_usd: (inv.amount_paid ?? inv.amount_due ?? 0) / 100,
      status: inv.status ?? 'draft',
      period: inv.period_start ? new Date(inv.period_start * 1000).toISOString().slice(0, 7) : undefined,
      created_at: inv.created ? new Date(inv.created * 1000).toISOString() : new Date().toISOString(),
    }));
  } catch {
    return [];
  }
}

export function constructWebhookEvent(payload: string | Buffer, signature: string): Stripe.Event | null {
  const client = getStripe();
  if (!client) return null;
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return null;
  try {
    return client.webhooks.constructEvent(payload, signature, secret);
  } catch {
    return null;
  }
}
