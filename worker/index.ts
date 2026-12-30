import { parseEasyEDAFootprint, convertToKiCadFootprint } from '../lib/kicad-parser';

interface Env {
  ASSETS: { fetch(request: Request | URL): Promise<Response> };
}

const BROWSER = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Referer: 'https://easyeda.com/',
};

const fail = (error: string, status: number) => Response.json({ error }, { status });

/* eslint-disable @typescript-eslint/no-explicit-any -- EasyEDA's JSON has no published types */
async function easyedaComponent(lcscId: string): Promise<any> {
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
  if (!response.ok) throw new Error(`EasyEDA answered ${response.status}`);
  return response.json();
}

// The 3D model UUID sits in an SVGNODE entry of the footprint's shapes.
function model3dUuid(dataStr: any): string | null {
  for (const shape of Array.isArray(dataStr?.shape) ? dataStr.shape : []) {
    const text = typeof shape === 'string' ? shape : shape?.gge;
    if (typeof text !== 'string' || !text.startsWith('SVGNODE')) continue;
    try {
      const uuid = JSON.parse(text.split('~')[1]).attrs?.uuid;
      if (uuid) return uuid;
    } catch {
      // Not valid JSON: try the next shape.
    }
  }
  return null;
}

async function component(lcscId: string): Promise<Response> {
  const data = await easyedaComponent(lcscId);
  if (!data.success || !data.result) return fail('Component not found', 404);
  const footprint = data.result.packageDetail?.dataStr;
  return Response.json({
    success: true,
    lcscId,
    data: {
      title: data.result.title,
      description: data.result.description,
      schematicStr: data.result.dataStr,
      footprintStr: footprint,
      '3d_model': model3dUuid(footprint),
    },
  });
}

async function footprintPreview(lcscId: string): Promise<Response> {
  const footprint = (await easyedaComponent(lcscId)).result?.packageDetail?.dataStr;
  if (!footprint) return fail('No footprint data available', 404);
  const parsed = parseEasyEDAFootprint(
    typeof footprint === 'string' ? footprint : JSON.stringify(footprint),
  );
  return new Response(convertToKiCadFootprint(parsed, parsed.originX, parsed.originY, lcscId), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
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
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${id}.step"`,
        }
      : { 'Content-Type': 'text/plain' },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean).map(decode);

    if (parts[0] === 'view' && parts.length === 2) {
      return env.ASSETS.fetch(new URL('/view', url));
    }

    const [what, message, run] =
      parts[1] === 'component' && parts.length === 3
        ? ['component', 'Failed to fetch component data', () => component(parts[2])]
        : parts[1] === '3dmodel' && parts.length === 3
          ? ['3D model', 'Failed to fetch 3D model', () => model3d(parts[2], url.searchParams.get('format'))]
          : parts[1] === 'preview' && parts[2] === 'footprint' && parts.length === 4
            ? ['footprint', 'Failed to generate footprint preview', () => footprintPreview(parts[3])]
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
