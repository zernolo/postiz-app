# MAAT Social: Meta applications per channel

This extension applies to Facebook Pages and Instagram through Facebook Business. It does not change Instagram standalone, Threads or other providers.

## Configuration

Keep the existing server environment variables FACEBOOK_APP_ID, FACEBOOK_APP_SECRET and INSTAGRAM_CONFIG_ID unchanged. Channels with a null or legacy metaAppKey continue to use them. Do not remove the old credentials while any channel still uses them.

Add further applications in MAAT_META_APPS, a JSON array in the backend environment (and the same configuration in workers that perform channel refresh). Example only:

```dotenv
MAAT_META_APPS='[{"key":"maat","name":"MAAT LLC","appId":"123456789","appSecret":"REPLACE_LOCALLY","instagramConfigId":"987654321","organizations":["POSTIZ_ORGANIZATION_ID"]}]'
```

- Use a unique immutable key per application. Never repoint a key to another app ID; register a new key and reconnect the affected channels. Rotate a secret for the same app only as required by Meta.
- The organization IDs are Postiz workspace IDs, not Meta business IDs. Each new application has an explicit allowlist. The legacy configuration remains available for compatibility.
- Omit instagramConfigId for a standard scope-based Instagram login. Specify it only for the corresponding Unified Login configuration.
- Keep secrets out of Git, logs, URLs supplied to MCP and browser configuration. Restrict access to the environment file; no app secret is stored on the Integration row. The registry is server-managed in this release, not editable through the UI.
- In every Meta app configure the callback URL for the provider on the Postiz frontend: /integrations/social/facebook or /integrations/social/instagram, as appropriate. Meta permissions, app activation and business authorization remain prerequisites.

## Schema and deployment

The only schema addition is a nullable Integration.metaAppKey. Existing rows need no token migration. On a dedicated development database, run the project's normal pnpm prisma-generate and pnpm prisma-db-push scripts. Back up the production database before applying the additive schema. Do not use prisma-reset or force-reset. Do not merge or deploy before build, tests and end-to-end authorization are successful.

## Connecting and migrating

In Add Channel, select Facebook or Instagram (Facebook Business), then choose the desired app. Complete OAuth and select the account. The selected app key is bound to the OAuth state in Redis and stored alongside the resulting channel token.

For a current channel use its menu: Change Meta application. Choose an app and authorize the **same account**. The account ID must match; a failed or cancelled authorization must not replace the old credentials. The normal reconnect uses the current app key. When Meta returns different account IDs across apps, this version refuses migration rather than guessing from a username or creating a duplicate through the reconnect action.

## API and MCP

- Dashboard GET /integrations/meta-apps returns only allowed keys and display names.
- GET /integrations/social/:integration supports metaAppKey, including when reconnecting with refresh.
- The public API's connect-link endpoint supports optional metaAppKey and integrationId for an existing Meta channel.
- MCP integrationList returns metaApps and a metaAppKey on Meta channels.
- MCP integrationConnectTool accepts platform, optional metaAppKey, and optional integrationId for an existing Meta channel. The resulting link requires browser consent; it does not switch credentials on its own.

Examples after deployment:
```json
{"platform":"instagram","metaAppKey":"maat"}
```
```json
{"platform":"instagram","metaAppKey":"maat","integrationId":"EXISTING_POSTIZ_CHANNEL_ID"}
```

## Validation

Run the dependency-free registry/account identity tests on Node 22:
```sh
node --experimental-strip-types --test tests/maat-meta-app.test.mjs
```

Then use the normal project toolchain (Node 22, pnpm 10) to install, generate Prisma, and build. Full testing requires a separate database/Redis and working Meta test applications.

Acceptance checks:
1. Existing Facebook and Instagram profiles still publish and reconnect with the legacy application.
2. Connect one new profile with the new application and verify its metaAppKey and publishing permissions.
3. Reconnect one existing profile using the new application. Confirm Postiz ID, scheduled posts, settings and customer grouping remain unchanged.
4. Cancel the OAuth process or select a different account. Confirm the old channel, app key and tokens remain unchanged.
5. Attempt to select an app outside the workspace allowlist. Confirm denial. Confirm neither API nor MCP returns app secrets.
6. Start simultaneous OAuth flows with different app keys and confirm they cannot exchange one another's authorization codes.
7. Test a new OAuth flow, dashboard reconnect, public connect link, and MCP reconnect link separately.
8. Check the unfinished channel selection and cleanup behavior.

Known limitations: the Meta app registry is configured by the administrator in the environment. Cross-app identity changes are rejected pending a verified stable mapping. OAuth authorizations already in flight before this upgrade must be restarted. The Facebook/Instagram provider refresh stubs retain upstream behavior: a token requiring renewal may need a new OAuth authorization.
