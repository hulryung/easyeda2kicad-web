'use client';

import { useEffect, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PanZoomSvgProps {
  /** What to show at 100%. */
  box: Box;
  label: string;
  className?: string;
  children: ReactNode;
}

const START = { zoom: 1, x: 0, y: 0 };
const clamp = (zoom: number) => Math.max(0.5, Math.min(40, zoom));

/** A drawing that zooms with the wheel or buttons and moves by dragging. */
export default function PanZoomSvg({ box, label, className = '', children }: PanZoomSvgProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef<{ x: number; y: number } | null>(null);
  // x and y move the centre of the view, in drawing units.
  const [view, setView] = useState(START);

  // React's own wheel handler can't stop the page from scrolling.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const pointer = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      setView((view) => {
        const zoom = clamp(view.zoom * Math.exp(-event.deltaY * 0.002));
        // Keep the point under the pointer where it is.
        const keep = view.zoom / zoom;
        const centreX = box.x + box.width / 2;
        const centreY = box.y + box.height / 2;
        return {
          zoom,
          x: pointer.x - (pointer.x - centreX - view.x) * keep - centreX,
          y: pointer.y - (pointer.y - centreY - view.y) * keep - centreY,
        };
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [box]);

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const from = dragging.current;
    const scale = event.currentTarget.getScreenCTM()?.a;
    if (!from || !scale) return;
    const dx = (event.clientX - from.x) / scale;
    const dy = (event.clientY - from.y) / scale;
    dragging.current = { x: event.clientX, y: event.clientY };
    setView((view) => ({ ...view, x: view.x - dx, y: view.y - dy }));
  };
  const onPointerUp = () => {
    dragging.current = null;
  };

  const width = box.width / view.zoom;
  const height = box.height / view.zoom;
  const x = box.x + box.width / 2 + view.x - width / 2;
  const y = box.y + box.height / 2 + view.y - height / 2;
  const zoomBy = (factor: number) => setView((view) => ({ ...view, zoom: clamp(view.zoom * factor) }));
  const button = 'w-8 h-8 rounded bg-gray-700/90 hover:bg-gray-600 text-white text-sm';

  return (
    <div className={`relative w-full h-full overflow-hidden rounded-lg ${className}`}>
      <svg
        ref={svgRef}
        role="img"
        aria-label={label}
        viewBox={`${x} ${y} ${width} ${height}`}
        className="w-full h-full cursor-move touch-pan-y select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {children}
      </svg>
      <div className="absolute bottom-3 right-3 flex gap-1">
        <button type="button" onClick={() => zoomBy(1 / 1.3)} className={button} aria-label="Zoom out">
          −
        </button>
        <button type="button" onClick={() => setView(START)} className={`${button} w-12`}>
          Reset
        </button>
        <button type="button" onClick={() => zoomBy(1.3)} className={button} aria-label="Zoom in">
          +
        </button>
      </div>
    </div>
  );
}
