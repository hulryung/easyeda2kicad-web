'use client';

import { useEffect, useState } from 'react';
import PartSearch from '@/components/PartSearch';
import { recentParts } from '@/lib/history.ts';

const EXAMPLES = [
  { id: 'C2040', name: 'RP2040' },
  { id: 'C14877', name: 'ATmega328P' },
  { id: 'C2765186', name: 'USB-C' },
  { id: 'C7519', name: 'USBLC6' },
];

export default function Home() {
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    // The list is only in this browser, so the page is built without it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRecent(recentParts());
  }, []);

  const shown = recent.length ? recent.map((id) => ({ id, name: '' })) : EXAMPLES;

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 text-white">
      <div className="container mx-auto px-4 py-16">
        <div className="max-w-3xl mx-auto">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold mb-3 bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-purple-600">
              EasyEDA to KiCad Web
            </h1>
            <p className="text-base text-gray-300 mb-1">
              Convert EasyEDA/LCSC components to KiCad format
            </p>
            <p className="text-sm text-gray-400">
              Free, in your browser, with nothing to install
            </p>
          </div>

          <div className="bg-gray-800 rounded-xl shadow-2xl p-6 mb-6">
            <PartSearch />

            <div className="mt-4">
              <p className="text-xs text-gray-400 mb-2">{recent.length ? 'Recent parts:' : 'Try one of these:'}</p>
              <div className="flex flex-wrap gap-2">
                {shown.map(({ id, name }) => (
                  <a
                    key={id}
                    href={`/view/${id}`}
                    className="px-2.5 py-1 bg-gray-700 hover:bg-gray-600 rounded-full text-xs transition-colors"
                  >
                    {id}
                    {name && <span className="text-gray-400"> {name}</span>}
                  </a>
                ))}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-4 mb-8">
            <div className="bg-gray-800 rounded-lg p-4 border border-gray-700">
              <div className="text-2xl mb-2">📦</div>
              <h3 className="text-base font-semibold mb-1">KiCad library</h3>
              <p className="text-gray-400 text-xs">
                Get the symbol, footprint and 3D model of a part, already linked to each other
              </p>
            </div>

            <div className="bg-gray-800 rounded-lg p-4 border border-gray-700">
              <div className="text-2xl mb-2">🎨</div>
              <h3 className="text-base font-semibold mb-1">Symbol and footprint</h3>
              <p className="text-gray-400 text-xs">
                Check pin names and pads in the browser before you download
              </p>
            </div>

            <div className="bg-gray-800 rounded-lg p-4 border border-gray-700">
              <div className="text-2xl mb-2">🎯</div>
              <h3 className="text-base font-semibold mb-1">3D model</h3>
              <p className="text-gray-400 text-xs">
                Turn the model round in its real colors, and download it as STEP
              </p>
            </div>
          </div>

          <div className="bg-gray-800/50 rounded-lg p-4 border border-gray-700">
            <h3 className="text-base font-semibold mb-2">About</h3>
            <p className="text-gray-300 text-xs mb-2">
              This tool converts electronic components from EasyEDA and LCSC to KiCad library format.
              The files open in KiCad 6 and later.
            </p>
            <p className="text-gray-400 text-xs">
              Based on{' '}
              <a
                href="https://github.com/uPesy/easyeda2kicad.py"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300 underline"
              >
                easyeda2kicad.py
              </a>
              {' '}by uPesy
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
