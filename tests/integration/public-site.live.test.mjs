import test from 'node:test';
import assert from 'node:assert/strict';

const configured = process.env.PUPUSA_PUBLIC_URL;

// Read-only and credential-free. Production evidence still requires recording
// the tested release SHA and manual phone/projector/audio checks.
test('public release exposes the game, Spanish metadata, icon, projector and local art', {
  skip: !configured && 'Set PUPUSA_PUBLIC_URL to verify a deployed release; public access not verified.',
  timeout: 45000,
}, async () => {
  const origin = new URL(configured);
  assert.ok(['https:', 'http:'].includes(origin.protocol));
  assert.equal(origin.username + origin.password + origin.search + origin.hash, '', 'Use a plain public URL without credentials or tokens.');
  assert.equal(origin.pathname, '/', 'Use the canonical app origin.');
  const get = async path => {
    const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(10000), redirect: 'follow' });
    assert.equal(response.status, 200, `${path}: public response must be 200.`);
    assert.equal(new URL(response.url).origin, origin.origin, `${path}: redirected away from the app.`);
    return response;
  };
  const html = await (await get('/')).text();
  const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  assert.match(title ?? '', /pupusa\s+royale/i);
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  const descriptionTag = metaTags.find(tag => /name=["']description["']/i.test(tag));
  const description = descriptionTag?.match(/content=["']([^"']+)["']/i)?.[1];
  assert.ok(description && description.length > 20, 'A meaningful public description is required.');
  assert.doesNotMatch(`${title} ${description}`, /create next app|game over|high score/i);
  const iconTag = (html.match(/<link\b[^>]*>/gi) ?? []).find(tag => /rel=["'](?:shortcut )?icon["']/i.test(tag));
  const iconHref = iconTag?.match(/href=["']([^"']+)["']/i)?.[1];
  assert.ok(iconHref, 'Production metadata needs a real icon.');
  const iconUrl = new URL(iconHref.replaceAll('&amp;', '&'), origin);
  assert.equal(iconUrl.origin, origin.origin, 'Use a local approved brand icon.');
  await get(iconUrl.pathname + iconUrl.search);
  const projector = await (await get('/projector')).text();
  assert.match(projector, /La sala en vivo|Pantalla de la sala/);
  const manifest = await (await get('/art/manifest.json')).json();
  assert.equal(manifest.schemaVersion, 1);
  assert.ok(manifest.assets?.['host.neutral']);
  for (const id of ['host.neutral', 'brand.wordmark', 'brand.emblem']) {
    const asset = manifest.assets[id];
    assert.ok(asset && asset.src.startsWith('/art/'), `Missing local asset ${id}.`);
    const data = Buffer.from(await (await get(asset.src)).arrayBuffer());
    assert.ok(data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), `${id}: invalid PNG.`);
    assert.equal(data.readUInt32BE(16), asset.width);
    assert.equal(data.readUInt32BE(20), asset.height);
  }
});
