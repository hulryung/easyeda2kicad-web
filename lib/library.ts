import { parseFootprint, parseSymbol } from './easyeda.ts';
import type { ComponentData, EeFootprint, EeSymbol } from './easyeda.ts';
import { kicadName, toKicadFootprint, toKicadSymbol } from './kicad.ts';
import { placeModel, toWrl } from './model3d.ts';
import type { Mesh } from './model3d.ts';

/** The folder in the ZIP file, and the footprint library's name in KiCad. */
export const LIBRARY = 'easyeda2kicad';

export interface Part {
  lcscId: string;
  title: string;
  description: string;
  datasheet: string;
  keywords: string;
  symbol: EeSymbol | null;
  footprint: EeFootprint | null;
  symbolName: string;
  footprintName: string;
}

export function readPart(lcscId: string, data: ComponentData): Part {
  const symbol = parseSymbol(data);
  const footprint = parseFootprint(data.footprintStr);
  return {
    lcscId,
    title: data.title || lcscId,
    description: data.description || (data.tags ?? []).join(', '),
    datasheet: footprint?.datasheet || `https://www.lcsc.com/product-detail/${lcscId}.html`,
    keywords: (data.tags ?? []).join(' '),
    symbol,
    footprint,
    symbolName: kicadName(symbol?.name ?? '', lcscId),
    footprintName: kicadName(footprint?.name ?? '', lcscId),
  };
}

export function symbolFile(part: Part): string | null {
  return (
    part.symbol &&
    toKicadSymbol(part.symbol, part.symbolName, {
      footprint: part.footprint ? `${LIBRARY}:${part.footprintName}` : '',
      lcscId: part.lcscId,
      datasheet: part.datasheet,
      description: part.description,
      keywords: part.keywords,
    })
  );
}

export function footprintFile(part: Part, mesh: Mesh | null): string | null {
  if (!part.footprint) return null;
  const placement = mesh && placeModel(part.footprint, mesh);
  return toKicadFootprint(
    part.footprint,
    part.footprintName,
    part.lcscId,
    placement
      ? { path: `\${KIPRJMOD}/${LIBRARY}/${LIBRARY}.3dshapes/${part.footprintName}.wrl`, placement }
      : undefined,
  );
}

/** Everything KiCad needs, laid out so the folder works once it is in the project's folder. */
export function libraryFiles(part: Part, mesh: Mesh | null, step: Blob | null): Record<string, string | Blob> {
  const files: Record<string, string | Blob> = {};
  const symbol = symbolFile(part);
  const footprint = footprintFile(part, mesh);
  if (symbol) files[`${LIBRARY}/${part.symbolName}.kicad_sym`] = symbol;
  if (footprint) files[`${LIBRARY}/${LIBRARY}.pretty/${part.footprintName}.kicad_mod`] = footprint;
  if (mesh) files[`${LIBRARY}/${LIBRARY}.3dshapes/${part.footprintName}.wrl`] = toWrl(mesh);
  if (step) files[`${LIBRARY}/${LIBRARY}.3dshapes/${part.footprintName}.step`] = step;
  return files;
}
