// Catalogue image URLs (spec Part A FR-9). Committed fixture SVGs are served from /catalogue-placeholders;
// everything else lives in the public Storage bucket product-images. Pure.
const FIXTURE_PREFIX = 'fixtures/';
const BUCKET_PATH = '/storage/v1/object/public/product-images/';

export function catalogueImageUrl(path: string, supabaseUrl: string): string {
  if (path.startsWith(FIXTURE_PREFIX)) return `/catalogue-placeholders/${path.slice(FIXTURE_PREFIX.length)}`;
  return `${supabaseUrl.replace(/\/+$/, '')}${BUCKET_PATH}${path.replace(/^\/+/, '')}`;
}
