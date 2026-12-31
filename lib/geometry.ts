export interface Point {
  x: number;
  y: number;
}

/** One continuous stroke of an SVG path, flattened to points. */
export interface Stroke {
  points: Point[];
  closed: boolean;
  /** Set when the whole stroke is a single circular arc. */
  arc?: { start: Point; mid: Point; end: Point };
}

/** EasyEDA's canvas unit is 10 mil. */
export const MM_PER_UNIT = 0.254;

const ARC_STEP = Math.PI / 18;
const CURVE_STEPS = 16;

/** Reads a number from EasyEDA's text fields, which can be empty or malformed. */
export function num(value: unknown, fallback = 0): number {
  const parsed = parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Splits "x1 y1 x2 y2 ..." (spaces or commas) into points. */
export function parsePoints(text: string): Point[] {
  const values = (text ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
  const points: Point[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) {
    if (Number.isFinite(values[i]) && Number.isFinite(values[i + 1])) {
      points.push({ x: values[i], y: values[i + 1] });
    }
  }
  return points;
}

export function bounds(points: Point[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { x, y } of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return points.length ? { minX, minY, maxX, maxY } : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
}

export function ellipsePoints(cx: number, cy: number, rx: number, ry: number): Point[] {
  return Array.from({ length: 36 }, (_, i) => ({
    x: cx + rx * Math.cos(i * ARC_STEP),
    y: cy + ry * Math.sin(i * ARC_STEP),
  }));
}

// SVG endpoint arc -> a function of t in [0, 1] (SVG 1.1, appendix F.6.5).
function arcCurve(
  from: Point,
  to: Point,
  radiusX: number,
  radiusY: number,
  rotation: number,
  largeArc: boolean,
  sweep: boolean,
) {
  let rx = Math.abs(radiusX);
  let ry = Math.abs(radiusY);
  if (!rx || !ry || (from.x === to.x && from.y === to.y)) return null;

  const cos = Math.cos((rotation * Math.PI) / 180);
  const sin = Math.sin((rotation * Math.PI) / 180);
  const dx = (from.x - to.x) / 2;
  const dy = (from.y - to.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;

  const stretch = Math.sqrt((x1 / rx) ** 2 + (y1 / ry) ** 2);
  if (stretch > 1) {
    rx *= stretch;
    ry *= stretch;
  }

  const under = (rx * y1) ** 2 + (ry * x1) ** 2;
  const root = Math.sqrt(Math.max(0, ((rx * ry) ** 2 - under) / under));
  const k = largeArc === sweep ? -root : root;
  const cx1 = (k * rx * y1) / ry;
  const cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (from.x + to.x) / 2;
  const cy = sin * cx1 + cos * cy1 + (from.y + to.y) / 2;

  const start = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx);
  let turn = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - start;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;

  return {
    turn,
    circular: Math.abs(rx - ry) < 1e-6 * rx,
    at(t: number): Point {
      const angle = start + turn * t;
      const px = rx * Math.cos(angle);
      const py = ry * Math.sin(angle);
      return { x: cx + cos * px - sin * py, y: cy + sin * px + cos * py };
    },
  };
}

/** Flattens an SVG path to strokes. Supports every SVG path command. */
export function parsePath(path: string): Stroke[] {
  const strokes: Stroke[] = [];
  const text = path ?? '';
  let pos = 0;
  let stroke: Stroke | null = null;
  let at: Point = { x: 0, y: 0 };
  let start: Point = at;
  let control: Point | null = null;
  let segments = 0;

  const skip = () => {
    while (pos < text.length && /[\s,]/.test(text[pos])) pos++;
  };
  const number = (): number => {
    skip();
    const match = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(text.slice(pos, pos + 40));
    if (!match) return NaN;
    pos += match[0].length;
    return parseFloat(match[0]);
  };
  // Arc flags are one digit and may be written with nothing after them.
  const flag = (): boolean => {
    skip();
    return text[pos++] === '1';
  };
  const add = (point: Point) => {
    if (!stroke) {
      stroke = { points: [at], closed: false };
      strokes.push(stroke);
      segments = 0;
    }
    stroke.points.push(point);
    at = point;
  };
  const curve = (points: Point[]) => {
    const from = [at, ...points];
    for (let step = 1; step <= CURVE_STEPS; step++) {
      const t = step / CURVE_STEPS;
      let level = from;
      while (level.length > 1) {
        level = level.slice(1).map((p, i) => ({
          x: level[i].x + (p.x - level[i].x) * t,
          y: level[i].y + (p.y - level[i].y) * t,
        }));
      }
      add(level[0]);
    }
  };

  let command = '';
  while (true) {
    skip();
    if (pos >= text.length) break;
    if (/[a-z]/i.test(text[pos])) command = text[pos++];
    else if (!command || /z/i.test(command)) break;

    const kind = command.toUpperCase();
    const relative = command !== kind;
    const base: Point = relative ? at : { x: 0, y: 0 };
    const point = (): Point => ({ x: base.x + number(), y: base.y + number() });
    const before = pos;
    let nextControl: Point | null = null;

    if (kind === 'Z') {
      const open = stroke as Stroke | null;
      if (open) open.closed = true;
      stroke = null;
      at = start;
      control = null;
      continue;
    }
    if (kind === 'M') {
      const to = point();
      if (!Number.isFinite(to.x + to.y)) break;
      at = start = to;
      stroke = null;
      command = relative ? 'l' : 'L';
      control = null;
      continue;
    }

    if (kind === 'A') {
      const rx = number();
      const ry = number();
      const rotation = number();
      const largeArc = flag();
      const sweep = flag();
      const to = point();
      if (!Number.isFinite(rx + ry + rotation + to.x + to.y)) break;
      const from = at;
      const arc = arcCurve(from, to, rx, ry, rotation, largeArc, sweep);
      if (!arc) {
        add(to);
      } else {
        const steps = Math.max(2, Math.ceil(Math.abs(arc.turn) / ARC_STEP));
        for (let step = 1; step < steps; step++) add(arc.at(step / steps));
        add(to);
        if (arc.circular && segments === 0) {
          strokes[strokes.length - 1].arc = { start: from, mid: arc.at(0.5), end: to };
        }
      }
    } else {
      let points: Point[];
      if (kind === 'L') points = [point()];
      else if (kind === 'H') points = [{ x: base.x + number(), y: at.y }];
      else if (kind === 'V') points = [{ x: at.x, y: base.y + number() }];
      else if (kind === 'C') points = [point(), point(), point()];
      else if (kind === 'Q') points = [point(), point()];
      else if (kind === 'S' || kind === 'T') {
        const mirrored: Point = control ? { x: 2 * at.x - control.x, y: 2 * at.y - control.y } : at;
        points = kind === 'S' ? [mirrored, point(), point()] : [mirrored, point()];
      } else break;
      if (points.some((p) => !Number.isFinite(p.x + p.y))) break;
      if (points.length === 1) add(points[0]);
      else {
        nextControl = points[points.length - 2];
        curve(points);
      }
    }
    control = nextControl;
    segments++;
    if (segments > 1) delete strokes[strokes.length - 1].arc;
    if (pos === before) break;
  }

  for (const item of strokes) if (item.closed) delete item.arc;
  return strokes;
}
