import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { normalizeLcscId } from '../lib/easyeda.ts';
import { parsePath } from '../lib/geometry.ts';
import { footprintFile, libraryFiles, readPart, symbolFile } from '../lib/library.ts';
import { parseObj, placeModel, toWrl } from '../lib/model3d.ts';
import worker from '../worker/index.ts';

const fixture = (id: string) => JSON.parse(readFileSync(new URL(`./fixtures/${id}.json`, import.meta.url), 'utf8'));
const dataOf = (id: string) => {
  const raw = fixture(id);
  return {
    title: raw.title,
    description: raw.description,
    tags: raw.tags,
    schematicStr: raw.dataStr,
    footprintStr: raw.packageDetail.dataStr,
  };
};
const part = (id: string) => readPart(id, dataOf(id));

/** Reads an s-expression, so that a stray bracket or quote fails the test. */
type Node = Array<string | Node>;
function read(text: string): Node {
  const root: Node = [];
  const stack = [root];
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[()]|[^\s()"]+/g)) {
    if (token === '(') {
      const node: Node = [];
      stack[stack.length - 1].push(node);
      stack.push(node);
    } else if (token === ')') {
      stack.pop();
      assert.ok(stack.length, 'too many closing brackets');
    } else {
      stack[stack.length - 1].push(token.startsWith('"') ? JSON.parse(token) : token);
    }
  }
  assert.equal(stack.length, 1, 'a bracket is not closed');
  assert.equal(root.length, 1);
  return root[0] as Node;
}
const find = (node: Node, name: string): Node[] => [
  ...(node[0] === name ? [node] : []),
  ...node.flatMap((child) => (Array.isArray(child) ? find(child, name) : [])),
];
const get = (node: Node, name: string) => (find(node, name)[0] ?? []).slice(1);

const FIXTURES = ['C1046', 'C57759', 'C7203002', 'C2765186', 'C5815189', 'C2979182', 'C14877'];

test('every fixture converts to well-formed files whose pins and pads match', () => {
  for (const id of FIXTURES) {
    const each = part(id);
    const symbol = read(symbolFile(each)!);
    const footprint = read(footprintFile(each, null)!);
    const pins = new Set(find(symbol, 'number').map((node) => node[1]));
    const pads = new Set(find(footprint, 'pad').map((node) => node[1]).filter(Boolean));
    assert.deepEqual([...pins].sort(), [...pads].sort(), id);
    assert.doesNotMatch(symbolFile(each)! + footprintFile(each, null)!, /NaN|undefined|Infinity/, id);
  }
});

test('symbol pins keep their names, sides and grid', () => {
  const symbol = read(symbolFile(part('C14877'))!);
  const pins = find(symbol, 'pin');
  assert.equal(pins.length, 32);

  const byName = (name: string) => pins.find((pin) => get(pin, 'name')[0] === name)!;
  assert.ok(byName('GND') && byName('VCC'));
  assert.deepEqual(new Set(pins.map((pin) => get(pin, 'at')[2])), new Set(['0', '180']));
  for (const pin of pins) {
    const [x, , angle] = get(pin, 'at').map(Number);
    assert.equal(angle, x < 0 ? 0 : 180, 'a pin points into the body');
    assert.ok(Math.abs((x / 1.27) % 1) < 1e-3 || Math.abs((x / 1.27) % 1) > 0.999, 'on the 1.27 mm grid');
  }
});

test('pin numbers are the ones printed on the symbol, not the SPICE order', () => {
  const raw = fixture('C7203002');
  const printed = raw.dataStr.shape
    .filter((shape: string) => shape.startsWith('P~'))
    .map((shape: string) => shape.split('^^')[4].split('~')[4]);
  const spice = raw.dataStr.shape
    .filter((shape: string) => shape.startsWith('P~'))
    .map((shape: string) => shape.split('~')[3]);
  assert.notDeepEqual(printed, spice);
  assert.deepEqual(find(read(symbolFile(part('C7203002'))!), 'number').map((node) => node[1]), printed);
});

test('symbols link to their footprint and carry the ordering details', () => {
  const symbol = read(symbolFile(part('C14877'))!);
  const fields = Object.fromEntries(find(symbol, 'property').map((node) => [node[1], node[2]]));
  assert.equal(fields.Reference, 'U');
  assert.equal(fields.Value, 'ATMEGA328P-AU');
  assert.equal(fields.Footprint, 'easyeda2kicad:TQFP-32_L7.0-W7.0-P0.80-LS9.0-BL');
  assert.equal(fields['LCSC Part'], 'C14877');
  assert.match(String(fields.Datasheet), /^https:/);
});

test('arcs and filled paths are drawn', () => {
  const inductor = read(symbolFile(part('C1046'))!);
  assert.equal(find(inductor, 'arc').length + find(inductor, 'polyline').length, 4);
  const diode = read(symbolFile(part('C57759'))!);
  assert.ok(find(diode, 'polyline').some((line) => get(line, 'type').length && JSON.stringify(line).includes('outline')));
});

test('multi-part symbols become KiCad units', () => {
  const data = dataOf('C57759');
  const symbol = read(
    symbolFile(readPart('C1', { ...data, schematicStr: { head: data.schematicStr.head, shape: [] }, subparts: [data.schematicStr, data.schematicStr] }))!,
  );
  const names = find(symbol, 'symbol').map((node) => node[1]);
  assert.deepEqual(names, ['1N4148WS-C57759', '1N4148WS-C57759_1_1', '1N4148WS-C57759_2_1']);
});

test('names with quotes and slashes stay readable', () => {
  const data = dataOf('C57759');
  const each = readPart('C1', { ...data, title: '7" LCD 1/2 \\ (A)' });
  assert.equal(each.symbolName, '7_LCD_1_2_(A)');
  const symbol = read(symbolFile(each)!);
  assert.equal(find(symbol, 'property').find((node) => node[1] === 'Value')![2], '7" LCD 1/2 \\ (A)');
});

test('USB-C footprint has its slots and locating holes', () => {
  const footprint = read(footprintFile(part('C2765186'), null)!);
  const pads = find(footprint, 'pad');
  assert.equal(pads.filter((pad) => pad[2] === 'np_thru_hole').length, 2);
  const slots = pads.filter((pad) => get(pad, 'drill')[0] === 'oval');
  assert.equal(slots.length, 4);
  for (const slot of slots) {
    const [width, height] = get(slot, 'size').map(Number);
    const [, across, along] = get(slot, 'drill').map(Number);
    assert.equal(along > across, height > width, 'the slot runs along the pad');
    assert.ok(across < width && along < height, 'copper is left round the slot');
  }
});

test('unplated slots are cut out of the board', () => {
  const lines = find(read(footprintFile(part('C5815189'), null)!), 'fp_line');
  assert.ok(lines.some((line) => get(line, 'layer')[0] === 'Edge.Cuts'));
});

test('SVG arcs find the right middle', () => {
  const [half] = parsePath('M 0 0 A 5 5 0 0 1 10 0');
  assert.ok(Math.abs(half.arc!.mid.x - 5) < 1e-9 && Math.abs(half.arc!.mid.y + 5) < 1e-9);
  const [packed] = parsePath('M0,0A5,5 0 0110,0');
  assert.deepEqual(packed.arc!.end, { x: 10, y: 0 });
  assert.equal(parsePath('M0 0 A5 5 0 0 1 10 0 L 0 0')[0].arc, undefined);
  assert.equal(parsePath('M0 0h2v2h-2z')[0].closed, true);
});

// A 2 x 1 x 1 mm box with one corner at the origin.
const OBJ = `newmtl 1
Ka 0 0 0
Kd 0.2 0.4 0.6
Ks 0 0 0
d 0
endmtl
v 0 0 0
v 2 0 0
v 2 1 0
v 0 1 0
v 0 0 1
v 2 0 1
v 2 1 1
v 0 1 1
usemtl 1
f 1//1 2//1 3//1 4//1
f 5//1 6//1 7//1 8//1
`;

test('the 3D model is centred where EasyEDA draws it', () => {
  const mesh = parseObj(OBJ);
  assert.equal(mesh.parts[0].triangles.length, 4);
  assert.deepEqual(mesh.parts[0].material, { color: [0.2, 0.4, 0.6], transparency: 0 });
  assert.match(toWrl(mesh), /diffuseColor 0.2 0.4 0.6/);

  const { footprint } = part('C2765186');
  const at = { uuid: 'x', x: footprint!.originX + 10, y: footprint!.originY + 10, z: 0 };
  const flat = placeModel({ ...footprint!, model: { ...at, rotation: [0, 0, 0] } }, mesh)!;
  assert.deepEqual(flat.offset.map((v) => +v.toFixed(4)), [1.54, -3.04, 0]);
  const turned = placeModel({ ...footprint!, model: { ...at, rotation: [0, 0, 90] } }, mesh)!;
  assert.deepEqual(turned.offset.map((v) => +v.toFixed(4)), [3.04, -3.54, 0]);
  assert.deepEqual(turned.rotate, [0, 0, 270]);
});

test('the ZIP layout matches the paths written in the files', () => {
  const each = part('C2765186');
  const files = libraryFiles(each, parseObj(OBJ), new Blob(['step']));
  const names = Object.keys(files);
  assert.equal(names.length, 4);
  const footprint = read(files[names.find((name) => name.endsWith('.kicad_mod'))!] as string);
  const model = String(find(footprint, 'model')[0][1]);
  assert.ok(names.includes(model.replace('${KIPRJMOD}/', '')), model);
  const symbol = read(files[names.find((name) => name.endsWith('.kicad_sym'))!] as string);
  const link = String(find(symbol, 'property').find((node) => node[1] === 'Footprint')![2]);
  assert.ok(names.includes(`easyeda2kicad/${link.replace(':', '.pretty/')}.kicad_mod`), link);
});

test('part numbers are read from whatever people paste', () => {
  assert.equal(normalizeLcscId(' c2040 '), 'C2040');
  assert.equal(normalizeLcscId('2040'), 'C2040');
  assert.equal(normalizeLcscId('https://www.lcsc.com/product-detail/C2040.html'), 'C2040');
  assert.equal(normalizeLcscId('https://lcsc.com/product-detail/Diode_C1_1N4148WS_C57759.html?s_z=n_C9'), 'C57759');
  assert.equal(normalizeLcscId('https://jlcpcb.com/partdetail/RaspberryPi-RP2040/C2040'), 'C2040');
  assert.equal(normalizeLcscId('RP2040'), null);
  assert.equal(normalizeLcscId(''), null);
});

test('the API answers for found, unknown and invalid parts', async (t) => {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(url);
    return url.includes('/C57759/')
      ? Response.json({ success: true, result: fixture('C57759') })
      : url.includes('/C500/')
        ? new Response('', { status: 503 })
        : Response.json({ success: false });
  });
  t.mock.method(console, 'error', () => {});
  const env = { ASSETS: { fetch: async () => new Response('page') } };
  const get = (path: string) => worker.fetch(new Request(`https://site.test${path}`), env);

  const found = await get('/api/component/c57759');
  assert.equal(found.status, 200);
  assert.ok(symbolFile(readPart('C57759', (await found.json()).data)));
  assert.equal((await get('/api/component/C1')).status, 404);
  assert.equal((await get('/api/component/C500')).status, 500);
  const before = asked.length;
  assert.equal((await get('/api/component/hello')).status, 400);
  assert.equal(asked.length, before, 'EasyEDA is not asked about invalid numbers');
  assert.match(await (await get('/api/preview/footprint/C57759')).text(), /^\(footprint/);
  assert.equal(await (await get('/view/C57759')).text(), 'page');
});
