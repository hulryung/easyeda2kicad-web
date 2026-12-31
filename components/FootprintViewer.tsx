'use client';

import { useMemo } from 'react';
import PanZoomSvg from '@/components/PanZoomSvg';
import { bounds } from '@/lib/geometry.ts';
import type { Point, Stroke } from '@/lib/geometry.ts';
import type { EeFootprint, Pad } from '@/lib/easyeda.ts';

const COPPER: Record<number, string> = { 2: '#4d7fc4', 11: '#c2a13a' };
const SILK = '#d9d9b0';
const COURTYARD = '#c026d3';
const HOLE = '#111827';

const lineColor = (layer: number) =>
  layer === 3 || layer === 4 || layer === 101 ? SILK
  : layer === 1 ? '#c83434'
  : layer === 2 ? COPPER[2]
  : layer === 10 ? '#d0d2cd'
  : '#6b7280';

const pathOf = (stroke: Stroke) =>
  `M${stroke.points.map((p) => `${p.x} ${p.y}`).join('L')}${stroke.closed ? 'Z' : ''}`;

function PadView({ pad }: { pad: Pad }) {
  const fill = COPPER[pad.layer] ?? '#c83434';
  const slot = Math.max(pad.holeLength, pad.holeRadius * 2);
  const across = pad.width > pad.height;
  const label = Math.min(Math.max(pad.width, pad.height) / Math.max(pad.number.length, 2), Math.min(pad.width, pad.height) * 0.8);
  // Turn the number along a pad that is taller than wide, whichever way it lies.
  const tall = pad.height > pad.width * 1.3;
  return (
    <g>
      <g transform={pad.rotation ? `rotate(${-pad.rotation} ${pad.x} ${pad.y})` : undefined}>
        {pad.shape !== 'polygon' && (
          <rect
            x={pad.x - pad.width / 2}
            y={pad.y - pad.height / 2}
            width={pad.width}
            height={pad.height}
            rx={pad.shape === 'rect' ? 0 : Math.min(pad.width, pad.height) / 2}
            fill={fill}
          />
        )}
      </g>
      {pad.shape === 'polygon' && <polygon points={pad.points.map((p) => `${p.x},${p.y}`).join(' ')} fill={fill} />}
      <g transform={pad.rotation ? `rotate(${-pad.rotation} ${pad.x} ${pad.y})` : undefined}>
        {pad.holeRadius > 0 && (
          <rect
            x={pad.x - (across ? slot / 2 : pad.holeRadius)}
            y={pad.y - (across ? pad.holeRadius : slot / 2)}
            width={across ? slot : pad.holeRadius * 2}
            height={across ? pad.holeRadius * 2 : slot}
            rx={pad.holeRadius}
            fill={HOLE}
          />
        )}
        <text
          x={pad.x}
          y={pad.y}
          transform={tall ? `rotate(-90 ${pad.x} ${pad.y})` : undefined}
          fontSize={label}
          fill="#fff"
          textAnchor="middle"
          dominantBaseline="central"
          pointerEvents="none"
        >
          {pad.number}
        </text>
      </g>
    </g>
  );
}

export default function FootprintViewer({ footprint }: { footprint: EeFootprint }) {
  const { box, outlines } = useMemo(() => {
    const courtyard = footprint.regions.filter((region) => region.layer === 99 && region.type === 'solid');
    const points: Point[] = [];
    const around = (x: number, y: number, r: number) => points.push({ x: x - r, y: y - r }, { x: x + r, y: y + r });
    for (const pad of footprint.pads) {
      const turned = Math.abs(Math.sin((pad.rotation * Math.PI) / 180));
      const w = (pad.width * (1 - turned) + pad.height * turned) / 2;
      const h = (pad.height * (1 - turned) + pad.width * turned) / 2;
      if (pad.shape === 'polygon') points.push(...pad.points);
      else points.push({ x: pad.x - w, y: pad.y - h }, { x: pad.x + w, y: pad.y + h });
    }
    for (const { stroke } of footprint.strokes) points.push(...stroke.points);
    for (const region of courtyard) for (const stroke of region.strokes) points.push(...stroke.points);
    for (const rect of footprint.rects) points.push(rect, { x: rect.x + rect.w, y: rect.y + rect.h });
    for (const hole of footprint.holes) around(hole.x, hole.y, hole.r);
    for (const via of footprint.vias) around(via.x, via.y, via.diameter / 2);
    const { minX, minY, maxX, maxY } = bounds(points);
    const margin = Math.max(maxX - minX, maxY - minY, 4) * 0.06;
    return {
      outlines: courtyard,
      box: { x: minX - margin, y: minY - margin, width: maxX - minX + 2 * margin, height: maxY - minY + 2 * margin },
    };
  }, [footprint]);

  return (
    <PanZoomSvg box={box} label={`Footprint ${footprint.name}`} className="bg-gray-900">
      {footprint.regions
        .filter((region) => [1, 2, 3, 4].includes(region.layer) && region.type === 'solid')
        .map((region, i) => (
          <path key={i} d={region.strokes.map(pathOf).join('')} fill={lineColor(region.layer)} />
        ))}
      {footprint.pads.map((pad, i) => (
        <PadView key={i} pad={pad} />
      ))}
      {footprint.vias.map((via, i) => (
        <g key={i}>
          <circle cx={via.x} cy={via.y} r={via.diameter / 2} fill={COPPER[11]} />
          <circle cx={via.x} cy={via.y} r={via.holeRadius} fill={HOLE} />
        </g>
      ))}
      {footprint.holes.map((hole, i) => (
        <circle key={i} cx={hole.x} cy={hole.y} r={hole.r} fill={HOLE} stroke="#9ca3af" strokeWidth={hole.r * 0.1} />
      ))}
      {footprint.regions
        .filter((region) => region.type === 'npth')
        .map((region, i) => (
          <path key={i} d={region.strokes.map(pathOf).join('')} fill={HOLE} stroke="#d0d2cd" strokeWidth={0.2} />
        ))}
      {outlines.map((region, i) => (
        <path key={i} d={region.strokes.map(pathOf).join('')} fill="none" stroke={COURTYARD} strokeWidth={0.2} />
      ))}
      {footprint.strokes.map(({ stroke, layer, width }, i) => (
        <path
          key={i}
          d={pathOf(stroke)}
          fill="none"
          stroke={lineColor(layer)}
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {footprint.rects.map((rect, i) => (
        <rect
          key={i}
          x={rect.x}
          y={rect.y}
          width={rect.w}
          height={rect.h}
          fill="none"
          stroke={lineColor(rect.layer)}
          strokeWidth={rect.width}
        />
      ))}
      {footprint.circles
        .filter((circle) => circle.layer !== 100 && circle.layer !== 12)
        .map((circle, i) => (
          <circle
            key={i}
            cx={circle.x}
            cy={circle.y}
            r={circle.r}
            fill="none"
            stroke={lineColor(circle.layer)}
            strokeWidth={circle.width}
          />
        ))}
      {footprint.texts.map((text, i) => (
        <text
          key={i}
          x={text.x}
          y={text.y}
          transform={text.rotation ? `rotate(${-text.rotation} ${text.x} ${text.y})` : undefined}
          fontSize={text.size}
          fill={lineColor(text.layer)}
        >
          {text.text}
        </text>
      ))}
    </PanZoomSvg>
  );
}
