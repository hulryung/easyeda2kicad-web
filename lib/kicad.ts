import { MM_PER_UNIT, bounds } from './geometry.ts';
import type { Point, Stroke } from './geometry.ts';
import { unitBounds } from './easyeda.ts';
import type { EeFootprint, EeSymbol, Pad, SymbolUnit } from './easyeda.ts';
import type { Placement } from './model3d.ts';

/** File format of KiCad 6, which every later version also opens. */
const FORMAT = '(version 20211014) (generator easyeda2kicad_web)';

/** Rounds to KiCad's precision without writing "-0". */
const n = (value: number) => String(+value.toFixed(4) + 0);
const mm = (units: number) => units * MM_PER_UNIT;
const xy = (point: Point) => `${n(point.x)} ${n(point.y)}`;

function quote(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\s+/g, ' ').trim()}"`;
}

/** Makes a name safe both as a KiCad library entry and as a file name. */
export function kicadName(name: string, fallback: string): string {
  return name.trim().replace(/[\s/\\:*?"<>|{}$%]+/g, '_').replace(/^\.+/, '') || fallback;
}

const angle = (degrees: number) => {
  const turned = ((degrees % 360) + 360) % 360;
  return turned > 180 ? turned - 360 : turned;
};

// ---------------------------------------------------------------- symbol

export interface SymbolProperties {
  /** "library:footprint" */
  footprint?: string;
  lcscId?: string;
  datasheet?: string;
  description?: string;
  keywords?: string;
}

// Centres a unit while keeping its pins on KiCad's 2.54 mm grid.
function unitOrigin(unit: SymbolUnit): Point {
  const box = unitBounds(unit);
  const snap = (centre: number, on: number) => on + Math.round((centre - on) / 10) * 10;
  const grid = unit.pins[0] ?? { x: box.minX, y: box.minY };
  return {
    x: snap((box.minX + box.maxX) / 2, grid.x),
    y: snap((box.minY + box.maxY) / 2, grid.y),
  };
}

export function toKicadSymbol(symbol: EeSymbol, name: string, properties: SymbolProperties): string {
  const pins = symbol.units.flatMap((unit) => unit.pins);
  const font = (size = 1.27) => `(font (size ${n(size)} ${n(size)}))`;
  const out: string[] = [];
  let top = 0;
  let bottom = 0;

  const units = symbol.units.map((unit, index) => {
    const origin = unitOrigin(unit);
    // Symbols count Y upwards, EasyEDA counts it downwards.
    const place = (p: Point): Point => ({ x: mm(p.x - origin.x), y: -mm(p.y - origin.y) });
    const box = unitBounds(unit);
    top = Math.max(top, -mm(box.minY - origin.y));
    bottom = Math.min(bottom, -mm(box.maxY - origin.y));

    const lines = [`    (symbol ${quote(`${name}_${index + 1}_1`)}`];
    for (const shape of unit.shapes) {
      const style = (fill: string) =>
        `(stroke (width ${n(mm(shape.width))}) (type default) (color 0 0 0 0)) (fill (type ${fill}))`;
      if (shape.kind === 'rect') {
        const start = place(shape);
        const end = place({ x: shape.x + shape.w, y: shape.y + shape.h });
        // KiCad's own symbols fill the body, so an unfilled box gets that too.
        const fill = shape.fill === 'none' ? 'background' : shape.fill;
        lines.push(`      (rectangle (start ${xy(start)}) (end ${xy(end)}) ${style(fill)})`);
      } else if (shape.kind === 'circle') {
        lines.push(`      (circle (center ${xy(place(shape))}) (radius ${n(mm(shape.r))}) ${style(shape.fill)})`);
      } else if (shape.stroke.arc) {
        const { start, mid, end } = shape.stroke.arc;
        lines.push(
          `      (arc (start ${xy(place(start))}) (mid ${xy(place(mid))}) (end ${xy(place(end))}) ${style(shape.fill)})`,
        );
      } else {
        const points = [...shape.stroke.points];
        if (shape.stroke.closed) points.push(points[0]);
        lines.push(`      (polyline (pts ${points.map((p) => `(xy ${xy(place(p))})`).join(' ')}) ${style(shape.fill)})`);
      }
    }

    for (const text of unit.texts) {
      const justify = text.anchor === 'middle' ? '' : ` ${text.anchor === 'end' ? 'right' : 'left'}`;
      lines.push(
        `      (text ${quote(text.text)} (at ${xy(place(text))} ${n(angle(text.rotation) * 10)}) ` +
          `(effects ${font(mm(text.size) * 0.7)} (justify${justify} bottom)))`,
      );
    }

    for (const pin of unit.pins) {
      const dx = pin.bodyX - pin.x;
      const dy = pin.bodyY - pin.y;
      const direction = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 180) : dy < 0 ? 90 : 270;
      const style =
        pin.inverted && pin.clock ? 'inverted_clock' : pin.inverted ? 'inverted' : pin.clock ? 'clock' : 'line';
      lines.push(
        `      (pin ${pin.type} ${style} (at ${xy(place(pin))} ${direction}) (length ${n(mm(Math.hypot(dx, dy)))})`,
        `        (name ${quote(pin.name || '~')} (effects ${font()}))`,
        `        (number ${quote(pin.number)} (effects ${font()})))`,
      );
    }
    lines.push('    )');
    return lines.join('\n');
  });

  const hideNumbers = pins.length > 0 && pins.every((pin) => !pin.showNumber) ? ' (pin_numbers hide)' : '';
  const hideNames = pins.length > 0 && pins.every((pin) => !pin.showName) ? ' hide' : '';
  out.push(
    `(kicad_symbol_lib ${FORMAT}`,
    `  (symbol ${quote(name)}${hideNumbers} (pin_names (offset 1.016)${hideNames}) (in_bom yes) (on_board yes)`,
  );

  const fields: Array<[string, string | undefined, number | null]> = [
    ['Reference', symbol.prefix, top + 2.54],
    ['Value', symbol.name, bottom - 2.54],
    ['Footprint', properties.footprint ?? '', null],
    ['Datasheet', properties.datasheet ?? '', null],
    ['LCSC Part', properties.lcscId, null],
    ['Manufacturer', symbol.manufacturer, null],
    ['MPN', symbol.mpn, null],
    ['ki_keywords', properties.keywords, null],
    ['ki_description', properties.description, null],
  ];
  fields
    .filter(([key, value]) => value || key === 'Footprint' || key === 'Datasheet')
    .forEach(([key, value, y], id) => {
      out.push(
        `    (property ${quote(key)} ${quote(value ?? '')} (id ${id}) (at 0 ${n(y ?? 0)} 0) ` +
          `(effects ${font()}${y === null ? ' hide' : ''}))`,
      );
    });

  out.push(...units, '  )', ')', '');
  return out.join('\n');
}

// ------------------------------------------------------------- footprint

const LAYERS: Record<number, string> = {
  1: 'F.Cu',
  2: 'B.Cu',
  3: 'F.SilkS',
  4: 'B.SilkS',
  5: 'F.Paste',
  6: 'B.Paste',
  7: 'F.Mask',
  8: 'B.Mask',
  10: 'Edge.Cuts',
  12: 'Cmts.User',
  13: 'F.Fab',
  14: 'B.Fab',
  15: 'Dwgs.User',
  99: 'F.CrtYd',
  100: 'F.Fab',
  101: 'F.SilkS',
};

// Lead outlines (100) and EasyEDA's own notes (12) would only clutter the
// footprint, and KiCad makes paste and mask openings (5-8) from the pads.
const REGION_LAYERS = new Set([1, 2, 3, 4, 13, 14]);

const layerName = (layer: number) => LAYERS[layer] ?? 'F.Fab';

function padLayers(pad: Pad): string | null {
  if (pad.holeRadius > 0 && !pad.plated) return '"*.Cu" "*.Mask"';
  const hole = pad.holeRadius > 0;
  switch (pad.layer) {
    case 1:
      return hole ? '"*.Cu" "*.Mask"' : '"F.Cu" "F.Paste" "F.Mask"';
    case 2:
      return hole ? '"*.Cu" "*.Mask"' : '"B.Cu" "B.Paste" "B.Mask"';
    case 11:
      return hole ? '"*.Cu" "*.Mask"' : '"F.Cu" "F.Mask"';
    default:
      return null;
  }
}

function drill(pad: Pad): string {
  if (pad.holeRadius <= 0) return '';
  const across = mm(pad.holeRadius * 2);
  const along = mm(pad.holeLength);
  if (along <= across) return ` (drill ${n(across)})`;
  // The slot runs along the pad's longer side.
  return pad.width > pad.height
    ? ` (drill oval ${n(along)} ${n(across)})`
    : ` (drill oval ${n(across)} ${n(along)})`;
}

export function toKicadFootprint(
  footprint: EeFootprint,
  name: string,
  lcscId?: string,
  model?: { path: string; placement: Placement },
): string {
  const place = (p: Point): Point => ({ x: mm(p.x - footprint.originX), y: mm(p.y - footprint.originY) });
  const surface = footprint.pads.filter((pad) => pad.holeRadius <= 0).length;
  const kind = surface * 2 >= footprint.pads.length ? 'smd' : 'through_hole';
  const box = bounds(footprint.pads.map(place));
  const font = '(effects (font (size 1 1) (thickness 0.15)))';

  const out = [
    `(footprint ${quote(name)} ${FORMAT}`,
    '  (layer "F.Cu")',
    ...(lcscId ? [`  (property "LCSC Part" ${quote(lcscId)})`] : []),
    `  (attr ${kind})`,
    `  (fp_text reference "REF**" (at 0 ${n(box.minY - 4)}) (layer "F.SilkS") ${font})`,
    `  (fp_text value ${quote(name)} (at 0 ${n(box.maxY + 4)}) (layer "F.Fab") ${font})`,
    `  (fp_text user "\${REFERENCE}" (at 0 0) (layer "F.Fab") ${font})`,
  ];

  const line = (from: Point, to: Point, layer: string, width: number) =>
    out.push(`  (fp_line (start ${xy(from)}) (end ${xy(to)}) (layer "${layer}") (width ${n(width)}))`);
  const outline = (stroke: Stroke, layer: string, width: number) => {
    if (stroke.arc) {
      const { start, mid, end } = stroke.arc;
      out.push(
        `  (fp_arc (start ${xy(place(start))}) (mid ${xy(place(mid))}) (end ${xy(place(end))}) ` +
          `(layer "${layer}") (width ${n(width)}))`,
      );
      return;
    }
    const points = stroke.points.map(place);
    if (stroke.closed) points.push(points[0]);
    for (let i = 1; i < points.length; i++) {
      if (xy(points[i - 1]) !== xy(points[i])) line(points[i - 1], points[i], layer, width);
    }
  };

  for (const { stroke, layer, width } of footprint.strokes) outline(stroke, layerName(layer), mm(width));

  for (const circle of footprint.circles) {
    if (circle.layer === 100 || circle.layer === 12) continue;
    const centre = place(circle);
    out.push(
      `  (fp_circle (center ${xy(centre)}) (end ${n(centre.x + mm(circle.r))} ${n(centre.y)}) ` +
        `(layer "${layerName(circle.layer)}") (width ${n(mm(circle.width))}) (fill none))`,
    );
  }

  for (const rect of footprint.rects) {
    const end = place({ x: rect.x + rect.w, y: rect.y + rect.h });
    out.push(
      `  (fp_rect (start ${xy(place(rect))}) (end ${xy(end)}) ` +
        `(layer "${layerName(rect.layer)}") (width ${n(mm(rect.width))}) (fill none))`,
    );
  }

  for (const region of footprint.regions) {
    for (const stroke of region.strokes) {
      if (stroke.points.length < 3) continue;
      if (region.type === 'npth') outline({ ...stroke, closed: true }, 'Edge.Cuts', 0.05);
      else if (region.type !== 'solid') continue;
      else if (region.layer === 99) outline({ ...stroke, closed: true }, 'F.CrtYd', 0.05);
      else if (REGION_LAYERS.has(region.layer)) {
        const points = stroke.points.map((p) => `(xy ${xy(place(p))})`).join(' ');
        out.push(`  (fp_poly (pts ${points}) (layer "${layerName(region.layer)}") (width 0) (fill solid))`);
      }
    }
  }

  for (const text of footprint.texts) {
    const size = n(mm(text.size) * 0.7);
    out.push(
      `  (fp_text user ${quote(text.text)} (at ${xy(place(text))} ${n(angle(text.rotation))}) ` +
        `(layer "${layerName(text.layer)}") (effects (font (size ${size} ${size}) ` +
        `(thickness ${n(mm(text.width) || 0.15)})) (justify left bottom${text.mirrored ? ' mirror' : ''})))`,
    );
  }

  for (const pad of footprint.pads) {
    const layers = padLayers(pad);
    if (!layers) continue;
    const at = place(pad);
    const type = pad.holeRadius <= 0 ? 'smd' : pad.plated ? 'thru_hole' : 'np_thru_hole';

    if (pad.shape === 'polygon' && pad.points.length > 2) {
      // The points already include the pad's rotation.
      const points = pad.points.map((p) => {
        const point = place(p);
        return `(xy ${n(point.x - at.x)} ${n(point.y - at.y)})`;
      });
      const anchor = n(pad.holeRadius > 0 ? mm(pad.holeRadius * 2) : 0.005);
      out.push(
        `  (pad ${quote(pad.number)} ${type} custom (at ${xy(at)}) (size ${anchor} ${anchor})${drill(pad)} ` +
          `(layers ${layers}) (options (clearance outline) (anchor circle)) ` +
          `(primitives (gr_poly (pts ${points.join(' ')}) (width 0) (fill yes))))`,
      );
      continue;
    }
    const shape = pad.shape === 'polygon' ? 'rect' : pad.shape;
    out.push(
      `  (pad ${quote(pad.number)} ${type} ${shape} (at ${xy(at)} ${n(angle(pad.rotation))}) ` +
        `(size ${n(mm(pad.width))} ${n(mm(pad.height))})${drill(pad)} (layers ${layers}))`,
    );
  }

  for (const hole of footprint.holes) {
    const size = n(mm(hole.r * 2));
    out.push(
      `  (pad "" np_thru_hole circle (at ${xy(place(hole))}) (size ${size} ${size}) (drill ${size}) ` +
        '(layers "*.Cu" "*.Mask"))',
    );
  }

  for (const via of footprint.vias) {
    const size = n(mm(via.diameter));
    const hole = n(mm(via.holeRadius * 2));
    const type = via.holeRadius * 2 < via.diameter ? 'thru_hole' : 'np_thru_hole';
    out.push(
      `  (pad "" ${type} circle (at ${xy(place(via))}) (size ${size} ${size}) (drill ${hole}) (layers "*.Cu" "*.Mask"))`,
    );
  }

  if (model) {
    const vector = (v: readonly number[]) => `(xyz ${v.map(n).join(' ')})`;
    out.push(
      `  (model ${quote(model.path)}`,
      `    (offset ${vector(model.placement.offset)})`,
      '    (scale (xyz 1 1 1))',
      `    (rotate ${vector(model.placement.rotate)})`,
      '  )',
    );
  }

  out.push(')', '');
  return out.join('\n');
}
