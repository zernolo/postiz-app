import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { isMetaProvider, LEGACY_META_APP, resolveMetaApp } from './meta-app.config';

type MetaOAuth = { provider: string; organizationId: string; key: string };

export async function bindMetaOAuth(
  state: string, provider: string, organizationId: string, key?: string | null
) {
  if (!isMetaProvider(provider)) {
    if (key != null) throw new Error('Invalid Meta provider');
    return;
  }
  resolveMetaApp(key, organizationId);
  const binding: MetaOAuth = {
    provider, organizationId, key: key ?? LEGACY_META_APP,
  };
  await ioRedis.set(`metaOAuth:${state}`, JSON.stringify(binding), 'EX', 3600);
}

export async function readMetaOAuth(
  state: string, provider: string, organizationId: string
): Promise<string | undefined> {
  const value = await ioRedis.get(`metaOAuth:${state}`);
  if (!value) {
    if (isMetaProvider(provider)) throw new Error('Meta OAuth state expired; reconnect the channel');
    return undefined;
  }
  const binding = JSON.parse(value) as MetaOAuth;
  if (binding.provider !== provider || binding.organizationId !== organizationId ||
      !isMetaProvider(provider)) {
    throw new Error('Invalid Meta OAuth state');
  }
  resolveMetaApp(binding.key, organizationId);
  return binding.key;
}
