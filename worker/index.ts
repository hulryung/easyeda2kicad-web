import { normalizeLcscId } from '../lib/easyeda.ts';
import { footprintFile, readPart } from '../lib/library.ts';

interface Env {
  ASSETS: { fetch(request: Request | URL): Promise<Response> };
}

const BROWSER = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Referer: 'https://easyeda.com/',
};

// A model's address changes when the model does.
const MODEL_CACHE = 'public, max-age=86400';

const fail = (error: string, status: number) => Response.json({ error }, { status });

/* eslint-disable @typescript-eslint/no-explicit-any -- EasyEDA's JSON has no published types */
async function easyedaComponent(lcscId: string): Promise<any | null> {
  const response = await fetch(
    `https://easyeda.com/api/products/${encodeURIComponent(lcscId)}/components?version=6.4.19.5`,
    {
      headers: {
        ...BROWSER,
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'Accept-Language': 'en-US,en;q=0.9',
        'X-Requested-With': 'XMLHttpRequest',
      },
    },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`EasyEDA answered ${response.status}`);
  const data: any = await response.json();
  const part = data.success && data.result;
  if (!part) return null;
  return {
    title: part.title,
    description: part.description,
    tags: part.tags,
    schematicStr: part.dataStr,
    subparts: part.subparts?.map((unit: any) => unit.dataStr),
    footprintStr: part.packageDetail?.dataStr,
  };
}

const notAPart = async () => fail('Not an LCSC part number', 400);
const notFound = (lcscId: string) => fail(`No part ${lcscId} on EasyEDA`, 404);

async function component(lcscId: string): Promise<Response> {
  const data = await easyedaComponent(lcscId);
  if (!data) return notFound(lcscId);
  return Response.json({ success: true, lcscId, data }, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}

async function footprintPreview(lcscId: string): Promise<Response> {
  const data = await easyedaComponent(lcscId);
  const footprint = data && footprintFile(readPart(lcscId, data), null);
  if (!footprint) return notFound(lcscId);
  return new Response(footprint, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

async function model3d(uuid: string, format: string | null): Promise<Response> {
  const step = format === 'step';
  const id = encodeURIComponent(uuid);
  const response = await fetch(
    step
      ? `https://modules.easyeda.com/qAxj6KHrDKw4blvCG8QJPs7Y/${id}`
      : `https://modules.easyeda.com/3dmodel/${id}`,
    { headers: BROWSER },
  );
  if (!response.ok) throw new Error(`EasyEDA answered ${response.status}`);
  // Passed through as a stream, so large models cost no CPU time or memory.
  return new Response(response.body, {
    headers: step
      ? {
          'Cache-Control': MODEL_CACHE,
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${id}.step"`,
        }
      : { 'Cache-Control': MODEL_CACHE, 'Content-Type': 'text/plain' },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean).map(decode);

    if (parts[0] === 'view' && parts.length === 2) {
      return env.ASSETS.fetch(new URL('/view', url));
    }

    // The last part of a component or preview address is the LCSC part number.
    const lcscId = normalizeLcscId(parts[parts.length - 1] ?? '');
    const [what, message, run] =
      parts[1] === 'component' && parts.length === 3
        ? ['component', 'Failed to fetch component data', () => (lcscId ? component(lcscId) : notAPart())]
        : parts[1] === '3dmodel' && parts.length === 3
          ? ['3D model', 'Failed to fetch 3D model', () => model3d(parts[2], url.searchParams.get('format'))]
          : parts[1] === 'preview' && parts[2] === 'footprint' && parts.length === 4
            ? ['footprint', 'Failed to generate footprint preview', () => (lcscId ? footprintPreview(lcscId) : notAPart())]
            : [null, '', null];
    if (parts[0] !== 'api' || !run) return env.ASSETS.fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') return fail('Method not allowed', 405);

    try {
      return await (run as () => Promise<Response>)();
    } catch (error) {
      console.error(`Error handling ${what}:`, error);
      return fail(message as string, 500);
    }
  },
};

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
