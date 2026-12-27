import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Browser handoff for MAAT Identity's existing broker. No identity-provider
// credentials or role claims are copied into Postiz.
export const MAAT_SSO_APP = 'postiz';
export const MAAT_STATE_COOKIE = 'postiz_maat_sso_state';
export const MAAT_ATTEMPT_SECONDS = 600;
export const MAAT_SESSION_SECONDS = 8 * 60 * 60;
const opaque = /^[A-Za-z0-9_-]{43}$/;

export class MaatSsoError extends Error {
  readonly reason: string;
  readonly status: number;
  constructor(reason: string, status = 403) {
    super('Accesso MAAT Identity non consentito');
    this.reason = reason;
    this.status = status;
  }
}

export interface MaatSsoConfig {
  loginUrl: string;
  exchangeUrl: string;
  issuer: string;
  frontendUrl: string;
  credential: string;
}

export interface MaatSsoBinding {
  issuer: string;
  subject: string;
  userId: string;
  validUntil: Date | null;
}

function httpsUrl(value: string | undefined): string {
  let parsed: URL;
  try {
    parsed = new URL(value || '');
  } catch {
    throw new MaatSsoError('configuration', 503);
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new MaatSsoError('configuration', 503);
  }
  return value!;
}

export function readMaatSsoConfig(env = process.env): MaatSsoConfig {
  if (env.MAAT_SSO_ENABLED !== 'true' || env.NOT_SECURED) {
    throw new MaatSsoError('disabled', 404);
  }
  const loginUrl = httpsUrl(env.MAAT_SSO_LOGIN_URL);
  const exchangeUrl = httpsUrl(env.MAAT_SSO_EXCHANGE_URL);
  const issuer = httpsUrl(env.MAAT_SSO_ISSUER);
  const frontendUrl = httpsUrl(env.FRONTEND_URL).replace(/\/+$/, '');
  let credential: string;
  try {
    credential = readFileSync(env.MAAT_SSO_CREDENTIAL_FILE!, 'utf8').trim();
  } catch {
    throw new MaatSsoError('credential', 503);
  }
  if (!opaque.test(credential)) throw new MaatSsoError('credential', 503);
  return { loginUrl, exchangeUrl, issuer, frontendUrl, credential };
}

export function checkMaatStartOrigin(cfg: MaatSsoConfig, origin: string | undefined) {
  // Native backend CORS may allow other configured origins. A browser login
  // attempt belongs specifically to the configured Postiz frontend.
  if (origin !== new URL(cfg.frontendUrl).origin) {
    throw new MaatSsoError('start_origin');
  }
}

const generateOpaque = () => randomBytes(32).toString('base64url');

export async function beginMaatLogin(
  cfg: MaatSsoConfig,
  store: (state: string, verifier: string) => Promise<boolean>
) {
  const state = generateOpaque();
  const verifier = generateOpaque();
  if (!(await store(state, verifier))) {
    throw new MaatSsoError('attempt_store', 503);
  }
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const url = new URL(cfg.loginUrl);
  url.search = new URLSearchParams({
    app: MAAT_SSO_APP,
    state,
    challenge,
  }).toString();
  return { state, url: url.toString() };
}

function checkOpaque(value: unknown): value is string {
  return typeof value === 'string' && opaque.test(value);
}

async function parseIdentity(response: Response, cfg: MaatSsoConfig) {
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new MaatSsoError('exchange_rejected', 401);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.length;
      if (length > 65536) {
        await reader.cancel();
        throw new MaatSsoError('exchange_identity', 401);
      }
      chunks.push(part.value);
    }
    const identity = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (
      identity?.issuer !== cfg.issuer ||
      typeof identity.subject !== 'string' ||
      !identity.subject
    ) {
      throw new MaatSsoError('exchange_identity', 401);
    }
    return { issuer: identity.issuer as string, subject: identity.subject as string };
  } catch {
    throw new MaatSsoError('exchange_identity', 401);
  } finally {
    reader.releaseLock();
  }
}

export function activeMaatBinding(
  binding: MaatSsoBinding | null,
  issuer: string,
  userId?: string
) {
  return !!binding &&
    binding.issuer === issuer &&
    (userId === undefined || binding.userId === userId) &&
    (!binding.validUntil || binding.validUntil.getTime() > Date.now());
}

export async function completeMaatLogin(
  cfg: MaatSsoConfig,
  input: { state: unknown; code: unknown; cookie: unknown },
  consume: (state: string) => Promise<string | null>,
  binding: (issuer: string, subject: string) => Promise<MaatSsoBinding | null>,
  transport: typeof fetch = fetch
) {
  const { state, code, cookie } = input;
  if (
    !checkOpaque(state) ||
    !checkOpaque(code) ||
    !checkOpaque(cookie) ||
    !timingSafeEqual(Buffer.from(state), Buffer.from(cookie))
  ) {
    throw new MaatSsoError('callback_state', 401);
  }
  const verifier = await consume(state); // One-use atomic operation.
  if (!checkOpaque(verifier)) {
    throw new MaatSsoError('expired_or_replayed_state', 401);
  }

  let response: Response;
  try {
    response = await transport(cfg.exchangeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: 'Bearer ' + cfg.credential,
      },
      body: new URLSearchParams({ app: MAAT_SSO_APP, code, verifier }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new MaatSsoError('exchange_transport', 502);
  }
  const actor = await parseIdentity(response, cfg);
  const grant = await binding(actor.issuer, actor.subject);
  if (!grant || grant.subject !== actor.subject || !activeMaatBinding(grant, cfg.issuer)) {
    throw new MaatSsoError('unmapped_or_expired_identity');
  }
  return grant;
}
