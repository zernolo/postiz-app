// Server-only registry. Persist the key, never the secret, on a channel.
export const LEGACY_META_APP = 'legacy';
export type MetaAppConfig = {
  key: string;
  name: string;
  appId: string;
  appSecret: string;
  instagramConfigId?: string;
  organizations: string[];
};
export const isMetaProvider = (provider: string) =>
  provider === 'facebook' || provider === 'instagram';

function registry(raw = process.env.MAAT_META_APPS || '[]'): MetaAppConfig[] {
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) throw new Error();
    const seen = new Set<string>([LEGACY_META_APP]);
    return data.map((item) => {
      if (
        !item || typeof item !== 'object' ||
        typeof item.key !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(item.key) ||
        seen.has(item.key) ||
        typeof item.name !== 'string' || !item.name.trim() ||
        typeof item.appId !== 'string' || !/^[0-9]+$/.test(item.appId) ||
        typeof item.appSecret !== 'string' || !item.appSecret ||
        (item.instagramConfigId !== undefined &&
          (typeof item.instagramConfigId !== 'string' ||
            !/^[0-9]+$/.test(item.instagramConfigId))) ||
        !Array.isArray(item.organizations) || !item.organizations.length ||
        !item.organizations.every((org: unknown) =>
          typeof org === 'string' && org.length > 0)
      ) throw new Error();
      seen.add(item.key);
      return {
        key: item.key, name: item.name, appId: item.appId,
        appSecret: item.appSecret, instagramConfigId: item.instagramConfigId,
        organizations: [...item.organizations],
      };
    });
  } catch {
    // Never include the raw configuration: it contains credentials.
    throw new Error('Invalid MAAT_META_APPS configuration');
  }
}

export function listMetaApps(organizationId: string) {
  return [
    { key: LEGACY_META_APP, name: 'Existing Meta application' },
    ...registry()
      .filter((app) => app.organizations.includes(organizationId))
      .map(({ key, name }) => ({ key, name })),
  ];
}

// Non-legacy keys never fall back to another application's credentials.
export function resolveMetaApp(
  key: string | null | undefined,
  organizationId?: string
): MetaAppConfig | undefined {
  if (key == null || key === LEGACY_META_APP) return undefined;
  const app = registry().find((entry) => entry.key === key &&
    !!organizationId && entry.organizations.includes(organizationId));
  if (!app) throw new Error('Meta application is not available');
  return app;
}


// A reconnect may not silently change the target social account.
export function sameMetaAccount(expected?: string | null, actual?: string | null) {
  return typeof expected === 'string' && expected.length > 0 &&
    typeof actual === 'string' && actual.length > 0 && expected === actual;
}
