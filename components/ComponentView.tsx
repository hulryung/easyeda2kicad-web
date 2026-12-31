'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import FootprintViewer from '@/components/FootprintViewer';
import PartSearch from '@/components/PartSearch';
import SymbolViewer from '@/components/SymbolViewer';
import { normalizeLcscId } from '@/lib/easyeda.ts';
import type { ComponentData } from '@/lib/easyeda.ts';
import { rememberPart } from '@/lib/history.ts';
import { LIBRARY, footprintFile, libraryFiles, readPart, symbolFile } from '@/lib/library.ts';
import type { Part } from '@/lib/library.ts';
import { parseObj } from '@/lib/model3d.ts';
import type { Mesh } from '@/lib/model3d.ts';

// three.js is large, so it loads after the rest of the page.
const Model3DViewer = dynamic(() => import('@/components/Model3DViewer'), { ssr: false });

const modelUrl = (uuid: string, format: 'obj' | 'step') =>
  `/api/3dmodel/${encodeURIComponent(uuid)}?format=${format}`;

async function fetchPart(lcscId: string): Promise<Part> {
  const response = await fetch(`/api/component/${lcscId}`);
  if (response.status === 404) throw new Error(`EasyEDA has no part ${lcscId}. Check the number on LCSC.`);
  if (!response.ok) throw new Error('EasyEDA did not answer. Try again in a moment.');
  const { data }: { data: ComponentData } = await response.json();
  return readPart(lcscId, data);
}

async function fetchModel(uuid: string, format: 'obj' | 'step'): Promise<Blob> {
  const response = await fetch(modelUrl(uuid, format));
  if (!response.ok) throw new Error(`The ${format.toUpperCase()} model could not be loaded.`);
  return response.blob();
}

function save(content: string | Blob, name: string) {
  const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type: 'text/plain' }) : content);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="bg-gray-800 rounded-lg shadow-xl overflow-hidden">
      <div className="border-b border-gray-700 px-4 py-2 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold shrink-0">{title}</h2>
        {note && <span className="text-xs text-gray-400 truncate">{note}</span>}
      </div>
      <div className="p-3">
        <div className="h-[380px] lg:h-[560px]">{children}</div>
      </div>
    </section>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="h-full flex items-center justify-center text-center text-sm text-gray-400">{children}</div>;
}

type Model = { state: 'loading' } | { state: 'ready'; mesh: Mesh } | { state: 'failed' };

export default function ComponentView() {
  const [lcscId, setLcscId] = useState('');
  const [part, setPart] = useState<Part | null>(null);
  const [error, setError] = useState('');
  const [model, setModel] = useState<Model>({ state: 'loading' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let current = true;
    const load = async () => {
      const id = normalizeLcscId(decodeURIComponent(window.location.pathname.split('/')[2] ?? ''));
      if (!id) throw new Error('This address has no LCSC part number in it.');
      setLcscId(id);
      const loaded = await fetchPart(id);
      if (!current) return;
      setPart(loaded);
      document.title = `${loaded.title} (${id}) - EasyEDA to KiCad`;
      rememberPart(id);

      const uuid = loaded.footprint?.model?.uuid;
      if (!uuid) return;
      try {
        const mesh = parseObj(await (await fetchModel(uuid, 'obj')).text());
        if (current) setModel(mesh.parts.length ? { state: 'ready', mesh } : { state: 'failed' });
      } catch {
        if (current) setModel({ state: 'failed' });
      }
    };
    load().catch((reason) => {
      if (current) setError(reason instanceof Error ? reason.message : 'The part could not be loaded.');
    });
    return () => {
      current = false;
    };
  }, []);

  const mesh = model.state === 'ready' ? model.mesh : null;
  const uuid = part?.footprint?.model?.uuid;
  // The files point at the 3D model, so they wait until it has loaded.
  const waiting = !!uuid && model.state === 'loading';

  const downloads = useMemo(() => {
    if (!part) return [];
    const items: Array<{ label: string; run: () => Promise<void> }> = [];
    if (part.symbol) {
      items.push({
        label: 'Symbol',
        run: async () => save(symbolFile(part) ?? '', `${part.symbolName}.kicad_sym`),
      });
    }
    if (part.footprint) {
      items.push({
        label: 'Footprint',
        run: async () => save(footprintFile(part, mesh) ?? '', `${part.footprintName}.kicad_mod`),
      });
    }
    if (uuid) {
      items.push(
        { label: 'STEP', run: async () => save(await fetchModel(uuid, 'step'), `${part.footprintName}.step`) },
        { label: 'OBJ', run: async () => save(await fetchModel(uuid, 'obj'), `${part.footprintName}.obj`) },
      );
    }
    return items;
  }, [part, mesh, uuid]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await action();
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : 'The download failed.');
    } finally {
      setBusy(false);
    }
  };

  const downloadAll = async () => {
    if (!part) return;
    const { default: JSZip } = await import('jszip');
    const step = uuid ? await fetchModel(uuid, 'step').catch(() => null) : null;
    const zip = new JSZip();
    for (const [path, content] of Object.entries(libraryFiles(part, mesh, step))) zip.file(path, content);
    save(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), `${part.symbolName}_${lcscId}.zip`);
    if (uuid && (!step || !mesh)) setProblem('EasyEDA did not send every 3D model file, so the ZIP file is missing some.');
  };

  if (error) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center px-4">
        <div className="w-full max-w-md text-white">
          <h1 className="text-lg font-bold mb-2">Part not loaded</h1>
          <p role="alert" className="text-sm text-gray-300 mb-6">
            {error}
          </p>
          <PartSearch />
          <Link href="/" className="inline-block mt-4 text-sm text-blue-400 hover:text-blue-300">
            Back to start
          </Link>
        </div>
      </div>
    );
  }

  if (!part) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center">
        <div className="text-center" role="status">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-3"></div>
          <p className="text-sm text-gray-300">Loading {lcscId || 'part'}...</p>
        </div>
      </div>
    );
  }

  const pins = part.symbol?.units.reduce((sum, unit) => sum + unit.pins.length, 0) ?? 0;

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 text-white">
      <div className="container mx-auto px-4 py-6">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
          <Link href="/" className="text-sm text-blue-400 hover:text-blue-300 py-1.5">
            ← EasyEDA to KiCad
          </Link>
          <PartSearch compact />
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div className="min-w-0">
            <h1 className="text-xl font-bold mb-1 break-words">{part.title}</h1>
            {part.description && <p className="text-sm text-gray-400">{part.description}</p>}
            <p className="text-xs text-gray-400 mt-1">
              {lcscId} ·{' '}
              <a
                href={`https://www.lcsc.com/product-detail/${lcscId}.html`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300 underline"
              >
                View on LCSC
              </a>
            </p>
          </div>

          <div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => run(downloadAll)}
                disabled={busy || waiting || !downloads.length}
                className="px-4 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors font-semibold disabled:opacity-50 disabled:cursor-wait"
              >
                {busy || waiting ? 'Preparing...' : 'Download for KiCad (ZIP)'}
              </button>
              {downloads.map(({ label, run: action }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => run(action)}
                  disabled={busy || waiting}
                  className="px-3 py-1.5 text-sm bg-gray-700 hover:bg-gray-600 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-wait"
                >
                  {label}
                </button>
              ))}
            </div>
            {problem && (
              <p role="alert" className="text-sm text-red-400 mt-2">
                {problem}
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Panel title="Symbol" note={part.symbol ? `${pins} pins` : undefined}>
            {part.symbol ? <SymbolViewer symbol={part.symbol} /> : <Notice>EasyEDA has no symbol for this part</Notice>}
          </Panel>
          <Panel title="Footprint" note={part.footprint?.name}>
            {part.footprint ? (
              <FootprintViewer footprint={part.footprint} />
            ) : (
              <Notice>EasyEDA has no footprint for this part</Notice>
            )}
          </Panel>
          <Panel title="3D model">
            {!uuid ? (
              <Notice>EasyEDA has no 3D model for this part</Notice>
            ) : model.state === 'ready' ? (
              <Model3DViewer mesh={model.mesh} />
            ) : (
              <Notice>{model.state === 'loading' ? 'Loading the 3D model...' : 'The 3D model could not be loaded'}</Notice>
            )}
          </Panel>
        </div>

        <details className="mt-4 bg-gray-800/50 border border-gray-700 rounded-lg px-4 py-3 text-sm text-gray-300">
          <summary className="cursor-pointer font-medium">Use the ZIP file in KiCad</summary>
          <ol className="list-decimal ml-5 mt-2 space-y-1 text-gray-400">
            <li>
              Unzip it in your project&apos;s folder. For your next parts, add their files to the same{' '}
              <code>{LIBRARY}</code> folder.
            </li>
            <li>
              In Preferences → Manage Symbol Libraries, add <code>{part.symbolName}.kicad_sym</code>.
            </li>
            <li>
              Once per project, in Preferences → Manage Footprint Libraries, add the <code>{LIBRARY}.pretty</code>{' '}
              folder and keep <code>{LIBRARY}</code> as its nickname.
            </li>
          </ol>
          <p className="mt-2 text-gray-400">
            The symbol then finds its footprint and 3D model by itself. Check the pads and pins against the data sheet
            before you order boards.
          </p>
        </details>
      </div>
    </div>
  );
}
