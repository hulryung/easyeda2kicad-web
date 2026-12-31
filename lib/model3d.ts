import { MM_PER_UNIT } from './geometry.ts';
import type { EeFootprint } from './easyeda.ts';

type Vector = [number, number, number];

export interface Material {
  color: Vector;
  /** 0 is solid, 1 is invisible. */
  transparency: number;
}

/** EasyEDA's OBJ file, with its faces cut into triangles and grouped by material. */
export interface Mesh {
  vertices: Vector[];
  parts: Array<{ material: Material; triangles: Vector[] }>;
}

/** Where KiCad should put the model, as written in a footprint. */
export interface Placement {
  offset: Vector;
  rotate: Vector;
}

const PLAIN: Material = { color: [0.55, 0.55, 0.55], transparency: 0 };

/** EasyEDA writes the materials into the OBJ file itself. */
export function parseObj(text: string): Mesh {
  const vertices: Vector[] = [];
  const materials = new Map<string, Material>();
  const parts = new Map<string, Mesh['parts'][number]>();
  let defining: Material | null = null;
  let current = '';

  for (const line of text.split('\n')) {
    const words = line.trim().split(/\s+/);
    switch (words[0]) {
      case 'v':
        vertices.push([Number(words[1]), Number(words[2]), Number(words[3])]);
        break;
      case 'newmtl':
        defining = { ...PLAIN };
        materials.set(words[1] ?? '', defining);
        break;
      case 'Kd':
        if (defining) defining.color = [Number(words[1]), Number(words[2]), Number(words[3])];
        break;
      case 'd': // Unlike the OBJ standard, EasyEDA's 0 means solid.
        if (defining) defining.transparency = Number(words[1]) || 0;
        break;
      case 'endmtl':
        defining = null;
        break;
      case 'usemtl':
        current = words[1] ?? '';
        break;
      case 'f': {
        const corners = words.slice(1).map((word) => {
          const index = parseInt(word, 10);
          return index < 0 ? vertices.length + index : index - 1;
        });
        let part = parts.get(current);
        if (!part) {
          part = { material: materials.get(current) ?? PLAIN, triangles: [] };
          parts.set(current, part);
        }
        for (let i = 2; i < corners.length; i++) {
          part.triangles.push([corners[0], corners[i - 1], corners[i]]);
        }
        break;
      }
    }
  }
  return { vertices, parts: [...parts.values()] };
}

/** Puts the model's centre where EasyEDA has it, with its underside at the given height. */
export function placeModel(footprint: EeFootprint, mesh: Mesh): Placement | null {
  const { model } = footprint;
  if (!model || !mesh.vertices.length) return null;

  const [cx, cy, cz] = model.rotation.map((degrees) => Math.cos((degrees * Math.PI) / 180));
  const [sx, sy, sz] = model.rotation.map((degrees) => Math.sin((degrees * Math.PI) / 180));
  const min: Vector = [Infinity, Infinity, Infinity];
  const max: Vector = [-Infinity, -Infinity, -Infinity];
  for (const [x, y, z] of mesh.vertices) {
    // KiCad turns a model about X, then Y, then Z, and moves it afterwards.
    const y1 = cx * y - sx * z;
    const z1 = sx * y + cx * z;
    const x2 = cy * x + sy * z1;
    const turned = [cz * x2 - sz * y1, sz * x2 + cz * y1, -sy * x + cy * z1];
    turned.forEach((value, axis) => {
      if (value < min[axis]) min[axis] = value;
      if (value > max[axis]) max[axis] = value;
    });
  }

  return {
    offset: [
      (model.x - footprint.originX) * MM_PER_UNIT - (min[0] + max[0]) / 2,
      // Models count Y upwards, footprints count it downwards.
      -(model.y - footprint.originY) * MM_PER_UNIT - (min[1] + max[1]) / 2,
      model.z * MM_PER_UNIT - min[2],
    ],
    // KiCad's angles run the other way round.
    rotate: model.rotation.map((degrees) => (((-degrees % 360) + 360) % 360) + 0) as Vector,
  };
}

/** Writes the model as VRML, the coloured format KiCad shows. KiCad's VRML unit is 0.1 inch. */
export function toWrl(mesh: Mesh): string {
  const out = ['#VRML V2.0 utf8'];
  for (const { material, triangles } of mesh.parts) {
    const used = new Map<number, number>();
    const points: string[] = [];
    const faces = triangles.map((triangle) => {
      const corners = triangle.map((index) => {
        let at = used.get(index);
        if (at === undefined) {
          at = points.length;
          used.set(index, at);
          points.push((mesh.vertices[index] ?? [0, 0, 0]).map((v) => +(v / 2.54).toFixed(5)).join(' '));
        }
        return at;
      });
      return `${corners.join(',')},-1`;
    });
    out.push(
      'Shape {',
      `  appearance Appearance { material Material { diffuseColor ${material.color.join(' ')} ` +
        `specularColor 0.2 0.2 0.2 ambientIntensity 0.2 transparency ${material.transparency} shininess 0.5 } }`,
      '  geometry IndexedFaceSet { ccw TRUE solid FALSE',
      `    coord Coordinate { point [ ${points.join(', ')} ] }`,
      `    coordIndex [ ${faces.join(', ')} ]`,
      '  }',
      '}',
    );
  }
  return out.join('\n') + '\n';
}
