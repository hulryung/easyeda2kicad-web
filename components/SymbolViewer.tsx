'use client';

import { useMemo, useState } from 'react';
import PanZoomSvg from '@/components/PanZoomSvg';
import { unitBounds } from '@/lib/easyeda.ts';
import type { EeSymbol, Fill, Pin } from '@/lib/easyeda.ts';

const LINE = '#7f1d1d';
const TEXT = '#0f766e';
const FILLS: Record<Fill, string> = { none: 'none', background: '#fef9c3', outline: LINE };

function PinView({ pin, showName, showNumber }: { pin: Pin; showName: boolean; showNumber: boolean }) {
  const dx = pin.bodyX - pin.x;
  const dy = pin.bodyY - pin.y;
  const vertical = Math.abs(dy) > Math.abs(dx);
  // Text on vertical pins reads upwards, as it does in KiCad.
  const forward = vertical ? dy < 0 : dx >= 0;
  const gap = forward ? 4 : -4;
  const turn = vertical ? `rotate(-90 ${pin.bodyX} ${pin.bodyY})` : undefined;
  return (
    <g>
      <line x1={pin.x} y1={pin.y} x2={pin.bodyX} y2={pin.bodyY} stroke={LINE} strokeWidth={1} />
      <circle cx={pin.x} cy={pin.y} r={1.2} fill="none" stroke={LINE} strokeWidth={0.5} />
      {showName && (
        <text
          x={pin.bodyX + gap}
          y={pin.bodyY}
          transform={turn}
          fontSize={7}
          fill={TEXT}
          textAnchor={forward ? 'start' : 'end'}
          dominantBaseline="central"
        >
          {pin.name}
        </text>
      )}
      {showNumber && (
        <text
          x={pin.bodyX - gap / 2}
          y={pin.bodyY - 2}
          transform={turn}
          fontSize={6}
          fill={LINE}
          textAnchor={forward ? 'end' : 'start'}
        >
          {pin.number}
        </text>
      )}
    </g>
  );
}

export default function SymbolViewer({ symbol }: { symbol: EeSymbol }) {
  const [index, setIndex] = useState(0);
  const unit = symbol.units[index] ?? symbol.units[0];
  const box = useMemo(() => {
    const { minX, minY, maxX, maxY } = unitBounds(unit);
    const margin = 15;
    return { x: minX - margin, y: minY - margin, width: maxX - minX + 2 * margin, height: maxY - minY + 2 * margin };
  }, [unit]);

  // As in the exported file, names and numbers are hidden only for the whole symbol.
  const pins = symbol.units.flatMap((each) => each.pins);
  const showName = pins.some((pin) => pin.showName);
  const showNumber = pins.some((pin) => pin.showNumber);

  return (
    <div className="relative w-full h-full">
      <PanZoomSvg key={index} box={box} label={`Schematic symbol of ${symbol.name}`} className="bg-white">
        {unit.shapes.map((shape, i) => {
          const style = { stroke: LINE, strokeWidth: shape.width, fill: FILLS[shape.fill] };
          if (shape.kind === 'rect') {
            const fill = shape.fill === 'none' ? FILLS.background : style.fill;
            return <rect key={i} x={shape.x} y={shape.y} width={shape.w} height={shape.h} {...style} fill={fill} />;
          }
          if (shape.kind === 'circle') return <circle key={i} cx={shape.x} cy={shape.y} r={shape.r} {...style} />;
          const points = shape.stroke.points.map((p) => `${p.x},${p.y}`).join(' ');
          return shape.stroke.closed ? (
            <polygon key={i} points={points} {...style} />
          ) : (
            <polyline key={i} points={points} {...style} />
          );
        })}
        {unit.texts.map((text, i) => (
          <text
            key={i}
            x={text.x}
            y={text.y}
            transform={text.rotation ? `rotate(${-text.rotation} ${text.x} ${text.y})` : undefined}
            fontSize={text.size}
            fill={LINE}
            textAnchor={text.anchor}
          >
            {text.text}
          </text>
        ))}
        {unit.pins.map((pin, i) => (
          <PinView key={i} pin={pin} showName={showName} showNumber={showNumber} />
        ))}
      </PanZoomSvg>
      {symbol.units.length > 1 && (
        <select
          value={index}
          onChange={(event) => setIndex(Number(event.target.value))}
          aria-label="Symbol unit"
          className="absolute top-3 left-3 rounded bg-gray-700/90 text-white text-xs px-2 py-1"
        >
          {symbol.units.map((_, i) => (
            <option key={i} value={i}>
              Unit {i + 1} of {symbol.units.length}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
