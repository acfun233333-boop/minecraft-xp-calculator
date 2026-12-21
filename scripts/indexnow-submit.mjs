import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const INDEXNOW_KEY = 'f4c8a9e2b7d14036958e2a1c6f3b0d94';

export function buildIndexNowPayload(sitemapXml, key = INDEXNOW_KEY) {
  const urlList = [...new Set([...sitemapXml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]))];
  if (!urlList.length) throw new Error('No <loc> URLs found in sitemap.xml');
  const first = new URL(urlList[0]);
  for (const u of urlList) {
    const parsed = new URL(u);
    if (parsed.protocol !== 'https:' || parsed.host !== first.host) throw new Error(`Invalid or cross-host URL: ${u}`);
  }
  const baseSeg = first.pathname.split('/').filter(Boolean)[0] || '';
  const keyLocation = `https://${first.host}${baseSeg ? '/' + baseSeg : ''}/${key}.txt`;
  return { host: first.host, baseSeg, key, keyLocation, urlList };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const payload = buildIndexNowPayload(fs.readFileSync(path.join(process.cwd(), 'sitemap.xml'), 'utf8'));
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: payload.host, key: payload.key, keyLocation: payload.keyLocation, urlList: payload.urlList }),
  });
  console.log('IndexNow', payload.host, payload.baseSeg, 'urls:', payload.urlList.length, 'HTTP', res.status);
  if (res.status >= 400) process.exit(1);
}
