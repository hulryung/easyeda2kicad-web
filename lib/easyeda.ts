import { num, parsePath, parsePoints, bounds, ellipsePoints } from './geometry.ts';
import type { Point, Stroke } from './geometry.ts';

/* eslint-disable @typescript-eslint/no-explicit-any -- EasyEDA's JSON has no published types */

/** What the site's own /api/component/<id> returns in `data`. */
export interface ComponentData {
  title?: string;
  description?: string;
  tags?: string[];
  schematicStr?: any;
  /** The units of a multi-part symbol, when it has more than one. */
  subparts?: any[];
  footprintStr?: any;
}

export type PinType = 'passive' | 'input' | 'output' | 'bidirectional' | 'power_in';

export interface Pin {
  number: string;
  name: string;
  showNumber: boolean;
  showName: boolean;
  type: PinType;
  /** Where a wire connects. */
  x: number;
  y: number;
  /** Where the pin meets the symbol's body. */
  bodyX: number;
  bodyY: number;
  inverted: boolean;
  clock: boolean;
}

export type Fill = 'none' | 'background' | 'outline';

export type SymbolShape = { width: number; fill: Fill } & (
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  | { kind: 'circle'; x: number; y: number; r: number }
  | { kind: 'stroke'; stroke: Stroke }
);

export interface SymbolText {
  text: string;
  x: number;
  y: number;
  rotation: number;
  /** In canvas units. */
  size: number;
  anchor: 'start' | 'middle' | 'end';
}

export interface SymbolUnit {
  pins: Pin[];
  shapes: SymbolShape[];
  texts: SymbolText[];
}

export interface EeSymbol {
  name: string;
  prefix: string;
  manufacturer: string;
  mpn: string;
  units: SymbolUnit[];
}

export interface Pad {
  number: string;
  shape: 'rect' | 'circle' | 'oval' | 'polygon';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  layer: number;
  holeRadius: number;
  /** Longer side of a slotted hole; 0 for a round one. */
  holeLength: number;
  plated: boolean;
  points: Point[];
}

export interface FootprintText {
  text: string;
  x: number;
  y: number;
  rotation: number;
  size: number;
  width: number;
  layer: number;
  mirrored: boolean;
}

export interface Model3D {
  uuid: string;
  /** Centre of the model on the footprint, in canvas units. */
  x: number;
  y: number;
  z: number;
  rotation: [number, number, number];
}

export interface EeFootprint {
  name: string;
  /** The part's data sheet, when EasyEDA links one. */
  datasheet: string;
  originX: number;
  originY: number;
  pads: Pad[];
  strokes: Array<{ stroke: Stroke; width: number; layer: number }>;
  circles: Array<{ x: number; y: number; r: number; width: number; layer: number }>;
  rects: Array<{ x: number; y: number; w: number; h: number; width: number; layer: number }>;
  holes: Array<{ x: number; y: number; r: number }>;
  vias: Array<{ x: number; y: number; diameter: number; holeRadius: number }>;
  regions: Array<{ strokes: Stroke[]; layer: number; type: string }>;
  texts: FootprintText[];
  model: Model3D | null;
}

/** Turns what people type or paste (c2040, 2040, an LCSC link) into an LCSC part number. */
export function normalizeLcscId(input: string): string | null {
  const text = input.trim();
  if (/^\d+$/.test(text)) return `C${text}`;
  // A product link ends in the part number; names earlier in it can look like one.
  for (const place of [text.split(/[?#]/)[0], text]) {
    const matches = [...place.matchAll(/(?:^|[^a-z0-9])c(\d+)(?![a-z0-9])/gi)];
    if (matches.length) return `C${matches[matches.length - 1][1]}`;
  }
  return null;
}

function asObject(data: any): any {
  if (typeof data !== 'string') return data ?? {};
  try {
    return JSON.parse(data) ?? {};
  } catch {
    return {};
  }
}

function shapesOf(data: any): string[] {
  return (Array.isArray(data.shape) ? data.shape : [])
    .map((shape: any) => (typeof shape === 'string' ? shape : shape?.gge))
    .filter((shape: any) => typeof shape === 'string');
}

const PIN_TYPES: Record<string, PinType> = {
  1: 'input',
  2: 'output',
  3: 'bidirectional',
  4: 'power_in',
};

// P~show~type~spice number~x~y~rotation~id^^dot^^path^^name^^number^^inversion dot^^clock
function parsePin(shape: string): Pin {
  const [settings, , path = [], name = [], number = [], dot = [], clock = []] = shape
    .split('^^')
    .map((part) => part.split('~'));
  const x = num(settings[4]);
  const y = num(settings[5]);

  // The line usually starts at the connection point, but can be drawn from either end.
  const line = parsePath(path[0] ?? '')[0]?.points ?? [];
  const ends = line.length ? [line[0], line[line.length - 1]] : [];
  const distance = (p: Point) => Math.hypot(p.x - x, p.y - y);
  ends.sort((a, b) => distance(b) - distance(a));
  let body = ends[0];
  if (!body || distance(body) === 0) {
    const angle = (num(settings[6]) * Math.PI) / 180;
    body = { x: x - 10 * Math.round(Math.cos(angle)), y: y + 10 * Math.round(Math.sin(angle)) };
  }

  const pinNumber = number[4] || settings[3] || '';
  return {
    number: pinNumber,
    name: name[4] || pinNumber,
    showNumber: number[0] !== '0',
    showName: name[0] !== '0',
    type: PIN_TYPES[settings[2]] ?? 'passive',
    x,
    y,
    bodyX: body.x,
    bodyY: body.y,
    inverted: dot[0] === '1',
    clock: clock[0] === '1',
  };
}

function fillOf(fill: string | undefined, stroke: string | undefined): Fill {
  if (!fill || /^(none|transparent)$/i.test(fill)) return 'none';
  return fill.toLowerCase() === (stroke ?? '').toLowerCase() ? 'outline' : 'background';
}

function parseUnit(data: any): SymbolUnit {
  const unit: SymbolUnit = { pins: [], shapes: [], texts: [] };

  for (const shape of shapesOf(data)) {
    const p = shape.split('~');
    switch (p[0]) {
      case 'P':
        unit.pins.push(parsePin(shape));
        break;
      case 'R': // R~x~y~rx~ry~width~height~stroke~stroke width~style~fill
        unit.shapes.push({
          kind: 'rect',
          x: num(p[1]),
          y: num(p[2]),
          w: num(p[5]),
          h: num(p[6]),
          width: num(p[8], 1),
          fill: fillOf(p[10], p[7]),
        });
        break;
      case 'C': // C~x~y~radius~stroke~stroke width~style~fill
        unit.shapes.push({
          kind: 'circle',
          x: num(p[1]),
          y: num(p[2]),
          r: num(p[3]),
          width: num(p[5], 1),
          fill: fillOf(p[7], p[4]),
        });
        break;
      case 'E': { // E~x~y~rx~ry~stroke~stroke width~style~fill
        const [x, y, rx, ry] = p.slice(1, 5).map((value) => num(value));
        const style = { width: num(p[6], 1), fill: fillOf(p[8], p[5]) };
        unit.shapes.push(
          rx === ry
            ? { kind: 'circle', x, y, r: rx, ...style }
            : { kind: 'stroke', stroke: { points: ellipsePoints(x, y, rx, ry), closed: true }, ...style },
        );
        break;
      }
      case 'PL': // PL|PG~points~stroke~stroke width~style~fill
      case 'PG': {
        const points = parsePoints(p[1]);
        if (points.length < 2) break;
        unit.shapes.push({
          kind: 'stroke',
          stroke: { points, closed: p[0] === 'PG' },
          width: num(p[3], 1),
          fill: fillOf(p[5], p[2]),
        });
        break;
      }
      case 'PT': // PT~path~stroke~stroke width~style~fill
      case 'A': { // A~path~helper dots~stroke~stroke width~style~fill
        const at = p[0] === 'A' ? 3 : 2;
        for (const stroke of parsePath(p[1])) {
          unit.shapes.push({
            kind: 'stroke',
            stroke,
            width: num(p[at + 1], 1),
            fill: fillOf(p[at + 3], p[at]),
          });
        }
        break;
      }
      case 'T': // T~mark~x~y~rotation~color~font~size~~~~role~text~shown~anchor
        // Marks N and P are the name and reference, which KiCad writes itself.
        if (p[1] !== 'L' || !p[12] || p[13] === '0') break;
        unit.texts.push({
          text: p[12],
          x: num(p[2]),
          y: num(p[3]),
          rotation: num(p[4]),
          size: num(p[7], 7),
          anchor: p[14] === 'middle' || p[14] === 'end' ? p[14] : 'start',
        });
        break;
    }
  }
  return unit;
}

export function parseSymbol(component: ComponentData): EeSymbol | null {
  const main = asObject(component.schematicStr);
  const subparts = (component.subparts ?? []).map(asObject);
  const units = (subparts.length ? subparts : [main])
    .map(parseUnit)
    .filter((unit) => unit.pins.length || unit.shapes.length);
  if (!units.length) return null;

  const info = main.head?.c_para ?? subparts[0]?.head?.c_para ?? {};
  return {
    name: String(component.title || info.name || 'Symbol'),
    prefix: String(info.pre || 'U').replace(/\?.*$/, '') || 'U',
    manufacturer: String(info.Manufacturer || info.BOM_Manufacturer || ''),
    mpn: String(info['Manufacturer Part'] || info['BOM_Manufacturer Part'] || ''),
    units,
  };
}

/** The box round everything a unit draws, in canvas units. */
export function unitBounds(unit: SymbolUnit) {
  const points: Point[] = [];
  for (const pin of unit.pins) points.push({ x: pin.x, y: pin.y }, { x: pin.bodyX, y: pin.bodyY });
  for (const shape of unit.shapes) {
    if (shape.kind === 'rect') {
      points.push({ x: shape.x, y: shape.y }, { x: shape.x + shape.w, y: shape.y + shape.h });
    } else if (shape.kind === 'circle') {
      points.push({ x: shape.x - shape.r, y: shape.y - shape.r }, { x: shape.x + shape.r, y: shape.y + shape.r });
    } else {
      points.push(...shape.stroke.points);
    }
  }
  return bounds(points);
}

// PAD~shape~x~y~width~height~layer~net~number~hole radius~points~rotation~id~hole length~slot~plated
function parsePad(p: string[]): Pad {
  const width = num(p[4]);
  const height = num(p[5]);
  const shape =
    p[1] === 'RECT' ? 'rect'
    : p[1] === 'POLYGON' ? 'polygon'
    : p[1] === 'ELLIPSE' && width === height ? 'circle'
    : 'oval';
  return {
    // EasyEDA sometimes writes "name(number)".
    number: /\(([^)]*)\)/.exec(p[8] ?? '')?.[1] ?? p[8] ?? '',
    shape,
    x: num(p[2]),
    y: num(p[3]),
    width,
    height,
    rotation: num(p[11]),
    layer: num(p[6], 1),
    holeRadius: num(p[9]),
    holeLength: num(p[13]),
    plated: p[15] !== 'N',
    points: parsePoints(p[10] ?? ''),
  };
}

function parseModel(shape: string): Model3D | null {
  let node: any;
  try {
    node = JSON.parse(shape.slice(shape.indexOf('~') + 1));
  } catch {
    try {
      node = JSON.parse(shape.split('~')[1]);
    } catch {
      return null;
    }
  }
  const attrs = node?.attrs;
  if (!attrs?.uuid) return null;

  // The drawn outline shows where EasyEDA really puts the model; c_origin can be off.
  const outline: Point[] = (node.childNodes ?? []).flatMap((child: any) => parsePoints(child?.attrs?.points ?? ''));
  const box = bounds(outline);
  const origin = String(attrs.c_origin ?? '').split(',');
  const rotation = String(attrs.c_rotation ?? '').split(',');
  return {
    uuid: String(attrs.uuid),
    x: outline.length ? (box.minX + box.maxX) / 2 : num(origin[0]),
    y: outline.length ? (box.minY + box.maxY) / 2 : num(origin[1]),
    z: num(attrs.z),
    rotation: [num(rotation[0]), num(rotation[1]), num(rotation[2])],
  };
}

export function parseFootprint(footprintStr: any): EeFootprint | null {
  const data = asObject(footprintStr);
  const shapes = shapesOf(data);
  if (!shapes.length) return null;

  const footprint: EeFootprint = {
    name: String(data.head?.c_para?.package || 'Footprint'),
    datasheet: /^https?:\/\//.test(data.head?.c_para?.link ?? '') ? data.head.c_para.link : '',
    originX: num(data.head?.x),
    originY: num(data.head?.y),
    pads: [],
    strokes: [],
    circles: [],
    rects: [],
    holes: [],
    vias: [],
    regions: [],
    texts: [],
    model: null,
  };

  for (const shape of shapes) {
    const p = shape.split('~');
    switch (p[0]) {
      case 'PAD':
        footprint.pads.push(parsePad(p));
        break;
      case 'TRACK': { // TRACK~width~layer~net~points
        const points = parsePoints(p[4]);
        if (points.length > 1) {
          footprint.strokes.push({ stroke: { points, closed: false }, width: num(p[1]), layer: num(p[2], 1) });
        }
        break;
      }
      case 'ARC': // ARC~width~layer~net~path
        for (const stroke of parsePath(p[4])) {
          footprint.strokes.push({ stroke, width: num(p[1]), layer: num(p[2], 1) });
        }
        break;
      case 'CIRCLE': // CIRCLE~x~y~radius~width~layer
        footprint.circles.push({ x: num(p[1]), y: num(p[2]), r: num(p[3]), width: num(p[4]), layer: num(p[5], 1) });
        break;
      case 'RECT': // RECT~x~y~width~height~layer~id~locked~stroke width
        footprint.rects.push({
          x: num(p[1]),
          y: num(p[2]),
          w: num(p[3]),
          h: num(p[4]),
          layer: num(p[5], 1),
          width: num(p[8], 1),
        });
        break;
      case 'HOLE': // HOLE~x~y~radius
        footprint.holes.push({ x: num(p[1]), y: num(p[2]), r: num(p[3]) });
        break;
      case 'VIA': // VIA~x~y~diameter~net~hole radius
        footprint.vias.push({ x: num(p[1]), y: num(p[2]), diameter: num(p[3]), holeRadius: num(p[5]) });
        break;
      case 'SOLIDREGION': // SOLIDREGION~layer~net~path~type
        footprint.regions.push({ strokes: parsePath(p[3]), layer: num(p[1], 1), type: p[4] || 'solid' });
        break;
      case 'TEXT': // TEXT~mark~x~y~stroke width~rotation~mirror~layer~net~size~text~path~display
        if (p[1] !== 'L' || !p[10] || p[12] === 'none') break;
        footprint.texts.push({
          text: p[10],
          x: num(p[2]),
          y: num(p[3]),
          width: num(p[4]),
          rotation: num(p[5]),
          mirrored: p[6] === '1',
          layer: num(p[7], 3),
          size: num(p[9], 5),
        });
        break;
      case 'SVGNODE':
        footprint.model ??= parseModel(shape);
        break;
    }
  }
  return footprint;
}
