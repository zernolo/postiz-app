import { Controller, Get, Logger, Post, Query, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';
import {
  MAAT_ATTEMPT_SECONDS,
  MAAT_SESSION_SECONDS,
  MAAT_STATE_COOKIE,
  MaatSsoError,
} from '@gitroom/backend/services/auth/maat-sso';
import { MaatSsoService } from '@gitroom/backend/services/auth/maat-sso.service';

const stateOptions = {
  path: '/',
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
};

@Controller('/auth/maat-sso')
export class MaatSsoController {
  private readonly logger = new Logger(MaatSsoController.name);
  constructor(private readonly sso: MaatSsoService) {}

  private protect(res: Response) {
    res.header('Cache-Control', 'no-store');
    res.header('Referrer-Policy', 'no-referrer');
  }

  private reject(res: Response, error: unknown) {
    const denial = error instanceof MaatSsoError
      ? error
      : new MaatSsoError('local_failure', 503);
    // Never log provider responses, tokens, cookies, state, email, or secrets.
    this.logger.warn('MAAT_SSO rejected status=' + denial.status + ' reason=' + denial.reason);
    return res.status(denial.status).type('text/plain').send(denial.message);
  }

  @Post('/start')
  async start(@Req() req: Request, @Res() res: Response) {
    this.protect(res);
    try {
      if (!req.is('application/json')) throw new MaatSsoError('invalid_request', 400);
      const { state, url } = await this.sso.begin(req.get('origin'));
      res.cookie(MAAT_STATE_COOKIE, state, {
        ...stateOptions,
        maxAge: MAAT_ATTEMPT_SECONDS * 1000,
      });
      return res.status(200).json({ url });
    } catch (error) {
      return this.reject(res, error);
    }
  }

  @Get('/callback')
  async callback(
    @Query('state') state: unknown,
    @Query('code') code: unknown,
    @Req() req: Request,
    @Res() res: Response
  ) {
    this.protect(res);
    const cookie = req.cookies?.[MAAT_STATE_COOKIE];
    res.clearCookie(MAAT_STATE_COOKIE, stateOptions);
    try {
      const session = await this.sso.finish({ state, code, cookie });
      const cookieOptions = {
        domain: getCookieUrlFromDomain(session.frontendUrl),
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'none' as const,
      };
      // Match the native cookie scope so existing logout and auth middleware
      // continue to work. A previous organization's or impersonation cookie
      // must not carry over to another authenticated session.
      for (const name of ['showorg', 'impersonate', 'org']) {
        res.clearCookie(name, cookieOptions);
      }
      res.cookie('auth', session.jwt, {
        ...cookieOptions,
        maxAge: MAAT_SESSION_SECONDS * 1000,
      });
      return res.redirect(303, session.frontendUrl + '/');
    } catch (error) {
      return this.reject(res, error);
    }
  }
}
