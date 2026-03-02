import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import axios from 'axios';
import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import { User } from '../models/User';
import { Org } from '../models/Org';
import type { GoogleUserInfo } from './_types';

const apiBase = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'mock';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || 'mock';
const redirectUri = `${apiBase}/auth/google/callback`;

async function getGoogleUser(code: string): Promise<GoogleUserInfo> {
  const tokenRes = await axios.post<{ access_token: string }>(
    'https://oauth2.googleapis.com/token',
    new URLSearchParams({
      code,
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, validateStatus: () => true }
  );
  if (tokenRes.status !== 200) {
    throw new Error(`Token exchange failed: ${tokenRes.status} ${JSON.stringify(tokenRes.data)}`);
  }
  const tokenData = tokenRes.data;
  const userRes = await axios.get<GoogleUserInfo>('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
    validateStatus: () => true,
  });
  if (userRes.status !== 200) {
    throw new Error('Userinfo failed');
  }
  return userRes.data;
}

export async function authPlugin(fastify: FastifyInstance): Promise<void> {
  // GET /auth/google — redirect to Google
  fastify.get('/google', async (_request, reply) => {
    const params = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
    });
    return reply.redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  // GET /auth/google/callback
  fastify.get('/google/callback', async (request, reply) => {
    const code = (request.query as { code?: string }).code;
    const appUrl = process.env.APP_URL || 'http://localhost:3000';
    const frontCallback = `${appUrl}/auth/callback`;
    if (!code) {
      return reply.redirect(302, `${frontCallback}?error=no_code`);
    }
    try {
      const profile = await getGoogleUser(code);
      let user = await User.findOne({ googleId: profile.id });
      if (!user) {
        user = await User.create({
          googleId: profile.id,
          email: profile.email || '',
          name: profile.name,
          picture: profile.picture,
        });
        const slug = (profile.email || '').split('@')[0]?.replace(/\W/g, '') || 'org';
        const org = await Org.create({ name: `${user.name}'s Org`, slug, ownerId: user._id });
        user.defaultOrgId = org._id;
        await user.save();
      }
      (request.session as { userId?: unknown }).userId = user._id;
      await new Promise<void>((resolve, reject) => {
        (request.session as { save: (cb: (err?: Error) => void) => void }).save((err) => (err ? reject(err) : resolve()));
      });
      return reply.redirect(302, frontCallback);
    } catch (err) {
      fastify.log.error(err);
      return reply.redirect(302, `${frontCallback}?error=auth_failed`);
    }
  });

  // GET /auth/me
  fastify.get('/me', async (request, reply) => {
    const userId = (request.session as { userId?: unknown }).userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    const user = await User.findById(userId);
    if (!user) return reply.code(401).send({ error: 'Not authenticated' });
    request.user = user as typeof request.user;
    return reply.send({
      id: user._id,
      email: user.email,
      name: user.name,
      picture: user.picture,
      mfaEnabled: user.mfaEnabled,
      defaultOrgId: user.defaultOrgId,
    });
  });

  // POST /auth/mfa/setup
  fastify.post('/mfa/setup', async (request, reply) => {
    const userId = (request.session as { userId?: unknown }).userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    const user = await User.findById(userId);
    if (!user) return reply.code(401).send({ error: 'Not authenticated' });
    const secret = speakeasy.generateSecret({ name: `Aploy (${user.email})` });
    (user as { mfaSecret?: string }).mfaSecret = secret.base32;
    await user.save();
    const qr = await QRCode.toDataURL(secret.otpauth_url!);
    return reply.send({ secret: secret.base32, qr });
  });

  // POST /auth/mfa/verify
  fastify.post('/mfa/verify', async (request, reply) => {
    const userId = (request.session as { userId?: unknown }).userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    const user = await User.findById(userId);
    if (!user) return reply.code(401).send({ error: 'Not authenticated' });
    const body = request.body as { token?: string };
    const u = user as { mfaSecret?: string };
    const valid = speakeasy.totp.verify({ secret: u.mfaSecret!, encoding: 'base32', token: body.token || '' });
    if (!valid) return reply.code(400).send({ error: 'Invalid code' });
    (user as { mfaEnabled?: boolean }).mfaEnabled = true;
    await user.save();
    return reply.send({ ok: true });
  });

  // POST /auth/mfa/check
  fastify.post('/mfa/check', async (request, reply) => {
    const userId = (request.session as { userId?: unknown }).userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    const user = await User.findById(userId);
    if (!user) return reply.code(401).send({ error: 'Not authenticated' });
    const body = request.body as { token?: string };
    const u = user as { mfaSecret?: string };
    const valid = speakeasy.totp.verify({ secret: u.mfaSecret!, encoding: 'base32', token: body.token || '' });
    if (!valid) return reply.code(400).send({ error: 'Invalid code' });
    (request.session as { mfaVerified?: boolean }).mfaVerified = true;
    await new Promise<void>((resolve, reject) => {
      (request.session as { save: (cb: (err?: Error) => void) => void }).save((err) => (err ? reject(err) : resolve()));
    });
    return reply.send({ ok: true });
  });

  // POST /auth/mock-login
  fastify.post('/mock-login', async (request, reply) => {
    if (process.env.ALLOW_MOCK_AUTH !== '1') {
      return reply.code(404).send({ error: 'Not available' });
    }
    try {
      let user = await User.findOne({ googleId: 'mock-dev' });
      if (!user) {
        user = await User.create({
          googleId: 'mock-dev',
          email: 'dev@aploy.local',
          name: 'Dev User',
        });
        const org = await Org.create({ name: 'Dev Org', slug: 'dev-org', ownerId: user._id });
        user.defaultOrgId = org._id;
        await user.save();
      }
      (request.session as { userId?: unknown; mfaVerified?: boolean }).userId = user._id;
      (request.session as { mfaVerified?: boolean }).mfaVerified = true;
      await new Promise<void>((resolve, reject) => {
        (request.session as { save: (cb: (err?: Error) => void) => void }).save((err) => (err ? reject(err) : resolve()));
      });
      return reply.send({ ok: true, user: { id: user._id, email: user.email } });
    } catch (err) {
      return reply.code(500).send({ error: (err as Error).message });
    }
  });

  // POST /auth/logout
  fastify.post('/logout', async (request, reply) => {
    await new Promise<void>((resolve, reject) => {
      (request.session as { destroy: (cb: (err?: Error) => void) => void }).destroy((err) => (err ? reject(err) : resolve()));
    });
    return reply.send({ ok: true });
  });
}

export async function ensureAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const hasSession = !!request.session;
  const userId = (request.session as { userId?: unknown })?.userId;
  const hasUserId = !!userId;
  if (!hasUserId) {
    request.log.debug(
      { hasSession, hasUserId },
      'ensureAuth: missing session or userId, sending 401'
    );
    reply.code(401).send({ error: 'Not authenticated', code: 'AUTH_REQUIRED' });
    return;
  }
  const user = await User.findById(userId);
  if (!user) {
    request.log.debug({ hasSession, hasUserId }, 'ensureAuth: user not found for userId, sending 401');
    reply.code(401).send({ error: 'Not authenticated', code: 'AUTH_REQUIRED' });
    return;
  }
  request.user = user as typeof request.user;
}

export async function ensureMFA(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const user = request.user as { mfaEnabled?: boolean } | undefined;
  if (!user?.mfaEnabled) return;
  const mfaVerified = (request.session as { mfaVerified?: boolean }).mfaVerified;
  if (mfaVerified) return;
  reply.code(403).send({ error: 'MFA required', code: 'MFA_REQUIRED' });
}
