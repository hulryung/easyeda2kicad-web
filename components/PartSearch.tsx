'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { normalizeLcscId } from '@/lib/easyeda.ts';

export const openPart = (lcscId: string) => window.location.assign(`/view/${lcscId}`);

/** A box that takes an LCSC part number or product link and opens that part. */
export default function PartSearch({ compact = false }: { compact?: boolean }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const lcscId = normalizeLcscId(text);
    if (lcscId) openPart(lcscId);
    else setError('Enter an LCSC part number such as C2040, or paste an LCSC product link.');
  };

  return (
    <form onSubmit={onSubmit} className={compact ? 'w-full sm:w-72' : ''}>
      {!compact && (
        <label htmlFor="lcscId" className="block text-sm font-medium text-gray-300 mb-1.5">
          LCSC part number or link
        </label>
      )}
      <div className="flex gap-2">
        <input
          type="text"
          id="lcscId"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setError('');
          }}
          placeholder="e.g. C2040"
          aria-label="LCSC part number or link"
          aria-invalid={!!error}
          autoFocus={!compact}
          autoComplete="off"
          spellCheck={false}
          className={`min-w-0 flex-1 px-3 bg-gray-700 border border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-white placeholder-gray-400 ${compact ? 'py-1.5 text-sm' : 'py-2'}`}
        />
        <button
          type="submit"
          className={`bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 rounded-lg transition-colors text-sm ${compact ? 'py-1.5' : 'py-2'}`}
        >
          Open
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-400 mt-2">
          {error}
        </p>
      )}
    </form>
  );
}
