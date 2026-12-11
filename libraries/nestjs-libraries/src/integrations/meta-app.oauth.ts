import { HttpException, HttpStatus } from '@nestjs/common';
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
    if (isMetaProvider(provider)) throw new HttpException('Meta OAuth state expired; reconnect the channel', HttpStatus.BAD_REQUEST);
    return undefined;
  }
  const binding = JSON.parse(value) as MetaOAuth;
  if (binding.provider !== provider || binding.organizationId !== organizationId ||
      !isMetaProvider(provider)) {
    throw new HttpException('Invalid Meta OAuth state', HttpStatus.BAD_REQUEST);
  }
  try { resolveMetaApp(binding.key, organizationId); } catch {
    throw new HttpException('Meta application is not available', HttpStatus.BAD_REQUEST);
  }
  return binding.key;
}
