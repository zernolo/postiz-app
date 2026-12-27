# MAAT Identity sign-in for Postiz
This optional adapter uses the existing MAAT SSO broker, not a second
Keycloak client and not the native generic OAuth registration flow.
Social integration OAuth callbacks remain untouched. Local sign-in remains
available. No accounts, roles, organizations, invitations or newsletter
subscriptions are created by MAAT sign-in.

## Configuration (disabled unless explicitly enabled)
Use the same runtime configuration for backend and frontend. Example only;
the deployment operator verifies current public backend and frontend URLs and
uses a vault/protected native file for the app-specific broker credential:
```dotenv
MAAT_SSO_ENABLED=true
MAAT_SSO_ISSUER=https://identity.maat.pub/realms/maat
MAAT_SSO_LOGIN_URL=https://sso.maat.pub/maat-sso/login
MAAT_SSO_EXCHANGE_URL=https://sso.maat.pub/maat-sso/exchange
MAAT_SSO_CREDENTIAL_FILE=/etc/postiz/maat-sso.credential
```
`FRONTEND_URL`, `NEXT_PUBLIC_BACKEND_URL`, `REDIS_URL` and the existing secure
native cookie settings remain in force. The adapter will not start a sign-in
when disabled, when `NOT_SECURED` is set, or without real Redis. Preserve the
native JWT secret and other settings. Never commit credentials or tokens.

Broker application ID: `postiz`. Register the exact public backend callback
`{NEXT_PUBLIC_BACKEND_URL}/auth/maat-sso/callback`. For the System 1 vhost
currently observed this is expected to be
`https://api.social.maat.pub/auth/maat-sso/callback`; verify the installed
configuration before provisioning the broker. The broker supplies a one-use
PKCE S256 handoff for its default identity scope. MAAT SSO verifies the
issuer and uses the returned subject only for an explicit local mapping.

## Database
Deploy the additive `sql/maat-sso.sql` as the native Postiz owner, only after
a verified backup and confirmation of the correct database. Prisma schema
matches this table. Regenerate Prisma client before building, as usual;
do not run a broad schema reset or force destructive changes.

Associate each known, verified MAAT identity to an existing native Postiz
user ID by an explicit administrative SQL operation on the Postiz database.
For example (all values are placeholders):
```sql
INSERT INTO "MaatSsoBinding" ("issuer", "subject", "userId")
VALUES ('https://identity.maat.pub/realms/maat', 'VERIFIED-SUB', 'EXISTING-USER-ID');
```
The primary key is issuer + subject; different subjects may be explicitly
associated with the same native user. Do not bind based on email or grant
roles from identity claims. `validUntil` can optionally limit a binding.
Deletion or expiry makes future sign-in and the ordinary authenticated API
middleware reject it. Postiz's existing authorization remains authoritative;
native users must be activated, not deleted, with an enabled organization
membership. The SSO-issued native session expires after eight hours. No
offline provider tokens or refresh tokens are stored. No global logout or
provider-session revocation is promised; the native local logout remains
unchanged. Browser initiation requires the configured frontend origin and a
JSON POST; callback requires the host-only API state cookie. The native auth
cookie retains Postiz's existing parent-domain scope so its frontend routing
and logout continue to work; narrowing that scope is a separate native auth
change, not part of this adapter. Other native signed-token consumers must still be validated in
a real integration test; do not conclude universal immediate revocation from
the adapter tests.

## Collaudo
`node --experimental-strip-types --test tests/maat-sso.test.mjs` runs the
standalone broker-protocol fixture with Node 22.23.4 or compatible newer
Node. It uses no IdP, real database, real Redis, network or production data.
Then generate Prisma and build the actual native backend/frontend with the
existing pinned pnpm/Node lifecycle in a private fixture. Verify login page
contains the new button only when enabled; real broker HTTPS SSO (API host callback and frontend host cookie), both
explicit bindings (if desired), ordinary native permissions, invalid code,
replayed state, login with unknown or expired identity, deleted/inactive
profile, native password login and local logout. No auto-registration.
After real login, check same native organization, profiles and scheduled
posts read-only. Check both frontend and backend route identities and
version before enabling production; preserve external social OAuth
callbacks. Compare the deployed checkout with this branch before building.

### MAAT Develop candidate verification
The optional `.maat/setup` and `.maat/test` lifecycle runs in its isolated job
checkout with the native Node 22 toolchain. It requires the already-declared
pnpm 10.6.1 (private job installation of that tool if necessary), the frozen
workspace lockfile, and local pinned Prisma 6.5.0 validate/generate. Install
lifecycle scripts are deliberately disabled. No database or Redis is started;
the schema environment is a synthetic unreachable endpoint, with no deploy
or real project settings. The test runs the standalone SSO fixture, then
backend TypeScript no-emit verification, Next type generation and frontend
TypeScript no-emit verification. These are type checks, not production bundle
builds, native service tests, or an end-to-end broker collaudo.

The optional `.maat/build` runs the existing `build:backend` and
`build:frontend` package scripts under the same isolated setup with synthetic
`.invalid` URLs and no live configuration. A build passing does not start a
service or demonstrate a real login; generated bundles remain in the job
workspace and are not release artifacts. If upstream scripts need resources
or settings not supplied by this fixture, report the error rather than use
production credentials or service URLs.

### Corresponding Source offer and release identity
Postiz is AGPL-3.0. The ordinary web UI includes a visible source link (and
frontend HTTP Link header), independent of the SSO feature flag. The MAAT
build supplies `MAAT_RELEASE_COMMIT` as the exact Git SHA at build time;
Next embeds the marker and an exact public MAAT fork source URL in the bundle.
For a native release, set this to the checked-out commit for the frontend
build, verify the `maat-release` HTML meta marker and source link match it,
and ensure that public GitHub commit includes the corresponding build inputs
and adjustments. Unmarked development builds link to the public MAAT branch;
that fallback is not sufficient for verifying a production release.
