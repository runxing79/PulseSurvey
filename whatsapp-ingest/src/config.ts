import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

export type SiteConfig = {
  siteUrl: string;
  ingestSecret: string;
  bypassToken: string | null;
};

export type WorkerConfig = SiteConfig & {
  phone: string;
  group: string;
  authorSalt: string;
  dataDir: string;
};

function required(name: string, hint: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set: ${hint}`);
  return value;
}

/** Names this archive on the Site. Give each group its own to run several. */
export const chatId = process.env.CHAT_ID?.trim() || 'main';

export function siteConfig(): SiteConfig {
  const siteUrl = required('SITE_URL', "the Site's address").replace(
    /\/+$/,
    '',
  );
  const { protocol, hostname } = new URL(siteUrl);
  if (protocol !== 'https:' && hostname !== 'localhost') {
    throw new Error('SITE_URL must use https');
  }
  const ingestSecret = required('INGEST_SECRET', 'see .env.example');
  if (ingestSecret.length < 32) {
    throw new Error('INGEST_SECRET must be at least 32 characters');
  }
  return {
    siteUrl,
    ingestSecret,
    bypassToken: process.env.SITES_BYPASS_TOKEN?.trim() || null,
  };
}

export function workerConfig(): WorkerConfig {
  const phone = required(
    'WA_PHONE',
    'the number to link, with country code',
  ).replace(/[\s+()-]/g, '');
  if (!/^\d{8,15}$/.test(phone)) {
    throw new Error('WA_PHONE must be digits with the country code');
  }
  return {
    ...siteConfig(),
    phone,
    group: required('WA_GROUP', 'the exact group name, or its id'),
    authorSalt: required('AUTHOR_SALT', 'any long random string'),
    dataDir: process.env.DATA_DIR?.trim() || './data',
  };
}
