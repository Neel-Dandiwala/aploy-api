import type { FastifyInstance } from 'fastify';
import axios from 'axios';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { decryptCredentials } from '../../lib/encrypt';
import { Org } from '../../models/Org';
import { User } from '../../models/User';
import { OrgCredential, encryptCredentialPayload, type OrgCredentialPayload } from '../../models/OrgCredential';
import { ApiKey, createApiKeyRecord } from '../../models/ApiKey';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.get('/', async (request, reply) => {
    const env = getRequestEnvironment(request);

    if (env === 'sandbox') {
      return reply.send({
        id: 'org_1',
        name: 'Demo Org',
        slug: 'demo-org',
        members: [{ id: 'u_1', email: 'you@example.com', role: 'admin' }],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) {
      return reply.code(404).send({ error: 'No workspace' });
    }
    const org = await Org.findById(orgId).lean();
    if (!org) return reply.code(404).send({ error: 'Org not found' });
    const o = org as { _id: unknown; name: string; slug: string; ownerId: unknown };
    const owner = await User.findById(o.ownerId).select('email').lean();
    const ownerEmail = owner && typeof owner === 'object' && 'email' in owner ? String(owner.email) : '';
    return reply.send({
      id: String(o._id),
      name: o.name,
      slug: o.slug,
      members: [{ id: String(o.ownerId), email: ownerEmail, role: 'admin' }],
    });
  });

  fastify.get('/credentials', async (request, reply) => {
    const env = getRequestEnvironment(request);

    if (env === 'sandbox') {
      return reply.send({
        credentials: [
          { id: 'cred_1', name: 'AWS prod', type: 's3', status: 'ok' },
          { id: 'cred_2', name: 'Hugging Face', type: 'hf', status: 'ok' },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ credentials: [] });
    const list = await OrgCredential.find({ orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({
      credentials: list.map((c) => {
        const doc = c as { _id: unknown; name: string; type: string; status: string; lastTestedAt?: Date };
        return {
          id: String(doc._id),
          name: doc.name,
          type: doc.type,
          status: doc.status,
          last_tested_at: doc.lastTestedAt?.toISOString?.() || null,
        };
      }),
    });
  });

  fastify.post<{
    Body?: { name: string; type: 's3' | 'gcs' | 'hf'; payload: OrgCredentialPayload };
  }>('/credentials', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { name, type, payload } = request.body || {};

    if (env === 'sandbox') {
      return reply.code(201).send({
        id: 'cred_sandbox',
        name: name || 'New credential',
        type: type || 's3',
        status: 'pending',
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) return reply.code(400).send({ error: 'No workspace' });
    if (!name || !type || !payload) {
      return reply.code(400).send({ error: 'name, type, and payload are required' });
    }
    if (!['s3', 'gcs', 'hf'].includes(type)) {
      return reply.code(400).send({ error: 'type must be s3, gcs, or hf' });
    }

    let encrypted: string;
    try {
      encrypted = encryptCredentialPayload(type, payload);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message || 'Invalid payload' });
    }

    const cred = await OrgCredential.create({
      orgId,
      name,
      type,
      encryptedPayload: encrypted,
      status: 'pending',
    });
    return reply.code(201).send({
      id: String(cred._id),
      name: cred.name,
      type: cred.type,
      status: cred.status,
      created_at: (cred as unknown as { createdAt: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.post<{ Params: { id: string } }>('/credentials/:id/test', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') {
      return reply.send({ ok: true, status: 'ok' });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const cred = await OrgCredential.findOne({ _id: id, orgId });
    if (!cred) return reply.code(404).send({ error: 'Not found' });

    let status: 'ok' | 'error' = 'ok';
    try {
      const payload = decryptCredentials(cred.encryptedPayload) as Record<string, unknown>;
      if (cred.type === 'hf') {
        const token = (payload as { token?: string }).token;
        if (!token) throw new Error('Missing token');
        const res = await axios.get('https://huggingface.co/api/whoami-v2', {
          headers: { Authorization: `Bearer ${token}` },
          validateStatus: () => true,
        });
        if (res.status !== 200) throw new Error(`HF API returned ${res.status}`);
      }
      // S3/GCS: could add @aws-sdk/client-s3 and @google-cloud/storage for real tests; for now mark ok
    } catch (e) {
      fastify.log.warn(e);
      status = 'error';
    }

    cred.status = status;
    cred.lastTestedAt = new Date();
    await cred.save();

    return reply.send({ ok: status === 'ok', status });
  });

  fastify.delete<{ Params: { id: string } }>('/credentials/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') return reply.code(204).send();

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await OrgCredential.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });

  fastify.get('/api-keys', async (request, reply) => {
    const env = getRequestEnvironment(request);
    if (env === 'sandbox') {
      return reply.send({
        api_keys: [
          { id: 'key_1', name: 'Production', key_prefix: 'aploy_abcd1234', last_used_at: null, created_at: new Date().toISOString() },
        ],
      });
    }
    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ api_keys: [] });
    const list = await ApiKey.find({ orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({
      api_keys: list.map((k) => {
        const doc = k as { _id: unknown; name: string; keyPrefix: string; lastUsedAt?: Date; createdAt?: Date };
        return {
          id: String(doc._id),
          name: doc.name,
          key_prefix: doc.keyPrefix,
          last_used_at: doc.lastUsedAt?.toISOString?.() || null,
          created_at: doc.createdAt?.toISOString?.() || new Date().toISOString(),
        };
      }),
    });
  });

  fastify.post<{ Body?: { name: string } }>('/api-keys', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { name } = request.body || {};
    if (env === 'sandbox') {
      return reply.code(201).send({
        id: 'key_sandbox',
        name: name || 'New key',
        key_prefix: 'aploy_********',
        raw_key: 'aploy_sandbox_only_show_once',
        created_at: new Date().toISOString(),
      });
    }
    const orgId = getOrgId(request);
    if (!orgId) return reply.code(400).send({ error: 'No workspace' });
    if (!name || typeof name !== 'string') return reply.code(400).send({ error: 'name is required' });
    const { rawKey, keyHash, keyPrefix } = createApiKeyRecord(orgId, name);
    const key = await ApiKey.create({ orgId, name, keyHash, keyPrefix });
    return reply.code(201).send({
      id: String(key._id),
      name: key.name,
      key_prefix: keyPrefix,
      raw_key: rawKey,
      created_at: (key as unknown as { createdAt: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.delete<{ Params: { id: string } }>('/api-keys/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    if (env === 'sandbox') return reply.code(204).send();
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await ApiKey.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });
}
