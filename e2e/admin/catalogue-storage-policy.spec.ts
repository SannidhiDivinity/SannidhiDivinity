// 03a step 19 — Storage policies and bucket limits through the real local storage-api (AC-25, NFR-S4; D3, D4;
// spec Part C §4). The 02 migration's SA-only insert policy and the `product-images` bucket limits (5 MB;
// jpeg/png/webp/avif) are proven here with real JWTs. @writes: each probe opens an auth session and attempts an
// upload on the ephemeral stack (e2e/helpers/admin-images.ts refuses any non-local URL). Refused probes create
// no object; the SA control only signs a URL (no object until a PUT).
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { type AdminScenario } from '../../tests/fixtures/admin-catalogue';
import { seedScenario } from '../helpers/admin-catalogue';
import { BUCKET, fixtureImage, runtimeImages, storageClientAs, storageNames } from '../helpers/admin-images';

const W = { tag: ['@writes'] };

let s: AdminScenario;
test.beforeEach(async () => {
  s = await seedScenario();
});

test('AC-25 inventory_operator cannot create a signed upload URL for a product image', W, async () => {
  const io = await storageClientAs('inventory_operator');
  const path = `products/${s.products.upload.id}/${randomUUID()}.png`;
  const { data, error } = await io.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: false });
  expect(error, 'IO must be refused').not.toBeNull();
  expect(data).toBeNull();
  expect(await storageNames(`products/${s.products.upload.id}`)).toEqual([]);
});

test('AC-25 inventory_operator cannot upload directly to the bucket', W, async () => {
  const io = await storageClientAs('inventory_operator');
  const path = `products/${s.products.upload.id}/${randomUUID()}.png`;
  const { error } = await io.storage.from(BUCKET).upload(path, readFileSync(fixtureImage('ok-1200x900.png')), { contentType: 'image/png', upsert: false });
  expect(error).not.toBeNull();
  expect(await storageNames(`products/${s.products.upload.id}`)).toEqual([]);
});

test('AC-25 fulfilment_operator and customer are refused as well', W, async () => {
  for (const principal of ['fulfilment_operator', 'customer'] as const) {
    const client = await storageClientAs(principal);
    const { error } = await client.storage.from(BUCKET).createSignedUploadUrl(`products/${s.products.upload.id}/${randomUUID()}.png`);
    expect(error, principal).not.toBeNull();
  }
});

test('AC-15 control: store_admin can create a signed upload URL (no object until a PUT)', W, async () => {
  const sa = await storageClientAs('store_admin');
  const path = `products/${s.products.upload.id}/${randomUUID()}.png`;
  const { data, error } = await sa.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: false });
  expect(error).toBeNull();
  expect(data?.token).toBeTruthy();
  expect(await storageNames(`products/${s.products.upload.id}`)).toEqual([]);
});

test('NFR-S4 bucket limits: storage-api refuses a 6 MB PNG, a gif and an svg even for store_admin', W, async () => {
  const sa = await storageClientAs('store_admin');
  const imgs = await runtimeImages();
  const folder = `products/${s.products.upload.id}`;
  const cases: [string, Buffer, string][] = [
    ['6 MB png', readFileSync(imgs.oversize), 'image/png'],
    ['gif', readFileSync(fixtureImage('anim.gif')), 'image/gif'],
    ['svg', readFileSync(fixtureImage('vector.svg')), 'image/svg+xml'],
  ];
  for (const [label, bytes, contentType] of cases) {
    const ext = contentType.split('/')[1].replace('svg+xml', 'svg');
    const { error } = await sa.storage.from(BUCKET).upload(`${folder}/${randomUUID()}.${ext}`, bytes, { contentType, upsert: false });
    expect(error, label).not.toBeNull();
  }
  expect(await storageNames(folder)).toEqual([]);
});
