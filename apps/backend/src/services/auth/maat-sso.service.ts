import { Injectable } from '@nestjs/common';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import {
  MAAT_ATTEMPT_SECONDS,
  MAAT_SESSION_SECONDS,
  MaatSsoError,
  activeMaatBinding,
  beginMaatLogin,
  checkMaatStartOrigin,
  completeMaatLogin,
  readMaatSsoConfig,
} from './maat-sso';

const key = (state: string) => 'maat-sso:postiz:' + state;

@Injectable()
export class MaatSsoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly organizations: OrganizationService
  ) {}

  async begin(origin: string | undefined) {
    // Use the server's existing Redis. An in-memory mock cannot safely share
    // pending attempts across requests/workers.
    if (!process.env.REDIS_URL) throw new MaatSsoError('redis', 503);
    const cfg = readMaatSsoConfig();
    checkMaatStartOrigin(cfg, origin);
    return beginMaatLogin(cfg, async (state, verifier) =>
      (await ioRedis.set(key(state), verifier, 'EX', MAAT_ATTEMPT_SECONDS, 'NX')) === 'OK'
    );
  }

  async finish(input: { state: unknown; code: unknown; cookie: unknown }) {
    const cfg = readMaatSsoConfig();
    if (!process.env.REDIS_URL) throw new MaatSsoError('redis', 503);
    const binding = await completeMaatLogin(
      cfg,
      input,
      async (state) => {
        // Atomic take, compatible with the existing Redis deployment.
        const token = await ioRedis.eval(
          "local value = redis.call('GET', KEYS[1]); if value then redis.call('DEL', KEYS[1]) end; return value",
          1,
          key(state)
        );
        return typeof token === 'string' ? token : null;
      },
      (issuer, subject) => this.prisma.maatSsoBinding.findUnique({
        where: { issuer_subject: { issuer, subject } },
      })
    );

    const user = await this.users.getUserById(binding.userId);
    if (!user?.activated) throw new MaatSsoError('native_profile_unavailable');
    const organizations = await this.organizations.getOrgsByUserId(user.id);
    if (!organizations.some((org) => org.users[0] && !org.users[0].disabled)) {
      throw new MaatSsoError('native_profile_unavailable');
    }

    // Keep Postiz's native authentication and role resolution. Never use an
    // email, Keycloak role, invite cookie, or provider token to grant access.
    const { password, ...nativeUser } = user;
    const jwt = AuthChecker.signJWT({
      ...nativeUser,
      maatSso: { issuer: binding.issuer, subject: binding.subject },
      exp: Math.floor(Date.now() / 1000) + MAAT_SESSION_SECONDS,
    });
    return { jwt, frontendUrl: cfg.frontendUrl };
  }

  async validSession(userId: string, marker: unknown) {
    if (
      process.env.MAAT_SSO_ENABLED !== 'true' ||
      process.env.NOT_SECURED ||
      typeof marker !== 'object' ||
      !marker
    ) return false;
    const { issuer, subject } = marker as { issuer?: unknown; subject?: unknown };
    if (
      typeof issuer !== 'string' ||
      issuer !== process.env.MAAT_SSO_ISSUER ||
      typeof subject !== 'string' ||
      !subject
    ) return false;
    const current = await this.prisma.maatSsoBinding.findUnique({
      where: { issuer_subject: { issuer, subject } },
    });
    return activeMaatBinding(current, issuer, userId);
  }
}
