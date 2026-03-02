import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import session from '@fastify/session';
import { connectDb } from './core/db';
import { createMongoSessionStore } from './core/sessionStore';
import { authPlugin } from './auth';
import { apiPlugin } from './routes/api';
import { v1Plugin } from './routes/v1';
import { register as registerTriggersWebhook } from './routes/v1/triggersWebhook';
import { register as registerInternalCallback } from './routes/internal/callback';

const PORT = Number(process.env.PORT) || 4000;

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

async function build() {
  const fastify = Fastify({ logger: true });

  await fastify.register(cors, {
    origin: process.env.APP_URL || 'http://localhost:3000',
    credentials: true,
  });
  
  await fastify.register(cookie);
  await fastify.register(session, {
    secret: process.env.SESSION_SECRET || 'aploy-dev-secret-change-in-production-min-32-chars',
    store: createMongoSessionStore(SESSION_MAX_AGE_MS) as unknown as import('@fastify/session').SessionStore,
    cookie: {
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: SESSION_MAX_AGE_MS,
    },
  });

  fastify.get('/health', async (_request, reply) => {
    return reply.send({ status: 'ok', service: 'aploy-api' });
  });

  await fastify.register(authPlugin, { prefix: '/auth' });
  await fastify.register(apiPlugin, { prefix: '/api' });
  await fastify.register(v1Plugin, { prefix: '/v1' });
  await fastify.register(registerTriggersWebhook, { prefix: '/v1/triggers' });
  await fastify.register(registerInternalCallback, { prefix: '/internal' });

  return fastify;
}

async function start(): Promise<void> {
  await connectDb();
  const fastify = await build();
  try {
    await fastify.listen({ port: PORT, host: '0.0.0.0' });
    const apiBase = (process.env.API_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
    console.log(`aploy-api listening on http://localhost:${PORT}`);
    if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_ID !== 'mock') {
      console.log(`Google OAuth callback URL (add in Google Cloud Console → Credentials → Authorized redirect URIs):`);
      console.log(`  ${apiBase}/auth/google/callback`);
    }
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
