import { useRef } from 'react';
import type { GuideCornerScreenPoints } from '../engine/roadScene';
import type { RoadDisplayConfig } from '../types/config';

interface GuideFrameOverlayProps {
  corners: GuideCornerScreenPoints | null;
  config: RoadDisplayConfig;
  hudVisible: boolean;
  onCornerDrag: (clientX: number, clientY: number) => void;
  onInteract: () => void;
}

export function GuideFrameOverlay({
  corners,
  config,
  hudVisible,
  onCornerDrag,
  onInteract,
}: GuideFrameOverlayProps) {
  const draggingRef = useRef(false);

  if (!config.guideVisible || !corners) return null;

  const { frontLeft, frontRight, rearRight, rearLeft, center } = corners;
  const pts = `${frontLeft.x},${frontLeft.y} ${frontRight.x},${frontRight.y} ${rearRight.x},${rearRight.y} ${rearLeft.x},${rearLeft.y}`;

  // Front midpoint arrow pointing forward (travel direction)
  const frontMid = {
    x: (frontLeft.x + frontRight.x) * 0.5,
    y: (frontLeft.y + frontRight.y) * 0.5,
  };
  const rearMid = {
    x: (rearLeft.x + rearRight.x) * 0.5,
    y: (rearLeft.y + rearRight.y) * 0.5,
  };
  const dirDx = frontMid.x - rearMid.x;
  const dirDy = frontMid.y - rearMid.y;
  const dirLen = Math.max(1, Math.hypot(dirDx, dirDy));
  const ux = dirDx / dirLen;
  const uy = dirDy / dirLen;
  const tipX = frontMid.x + ux * 16;
  const tipY = frontMid.y + uy * 16;

  const handlePointerDown = (e: React.PointerEvent<SVGCircleElement>) => {
    e.stopPropagation();
    draggingRef.current = true;
    (e.currentTarget as SVGCircleElement).setPointerCapture(e.pointerId);
    onInteract();
  };

  const handlePointerMove = (e: React.PointerEvent<SVGCircleElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    onCornerDrag(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGCircleElement>) => {
    draggingRef.current = false;
    e.stopPropagation();
  };

  const cornerList = [
    { key: 'fl', pt: frontLeft },
    { key: 'fr', pt: frontRight },
    { key: 'rr', pt: rearRight },
    { key: 'rl', pt: rearLeft },
  ];

  const effL = (config.guideLength * config.guideScaleMult).toFixed(2);
  const effW = (config.guideWidth * config.guideScaleMult).toFixed(2);

  return (
    <svg
      className="fixed inset-0 w-full h-full pointer-events-none z-10"
      style={{ opacity: Math.max(0.25, config.guideOpacity) }}
    >
      {/* Outer dark contrast backing so frame stays visible on bright snow and dark wet asphalt */}
      <polygon
        points={pts}
        fill={config.guideColor}
        fillOpacity="0.06"
        stroke="rgba(6,10,16,0.88)"
        strokeWidth="5"
        strokeLinejoin="round"
      />
      {/* Main bright dashed vehicle placement guide frame */}
      <polygon
        points={pts}
        fill="none"
        stroke={config.guideColor}
        strokeWidth="2.4"
        strokeDasharray="9 5"
        strokeLinejoin="round"
      />

      {/* Crisp center crosshair */}
      <line
        x1={center.x - 8}
        y1={center.y}
        x2={center.x + 8}
        y2={center.y}
        stroke="rgba(6,10,16,0.85)"
        strokeWidth="3.5"
      />
      <line
        x1={center.x}
        y1={center.y - 8}
        x2={center.x}
        y2={center.y + 8}
        stroke="rgba(6,10,16,0.85)"
        strokeWidth="3.5"
      />
      <line
        x1={center.x - 7}
        y1={center.y}
        x2={center.x + 7}
        y2={center.y}
        stroke="#f8fafc"
        strokeWidth="1.5"
      />
      <line
        x1={center.x}
        y1={center.y - 7}
        x2={center.x}
        y2={center.y + 7}
        stroke="#f8fafc"
        strokeWidth="1.5"
      />

      {/* Forward direction arrow with dark contrast backing */}
      <line
        x1={center.x}
        y1={center.y}
        x2={tipX}
        y2={tipY}
        stroke="rgba(6,10,16,0.85)"
        strokeWidth="4.6"
        strokeLinecap="round"
      />
      <polygon
        points={`${tipX + ux * 2},${tipY + uy * 2} ${tipX - ux * 10 - uy * 7},${tipY - uy * 10 + ux * 7} ${tipX - ux * 10 + uy * 7},${tipY - uy * 10 - ux * 7}`}
        fill="rgba(6,10,16,0.88)"
      />
      <line
        x1={center.x}
        y1={center.y}
        x2={tipX}
        y2={tipY}
        stroke={config.guideColor}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <polygon
        points={`${tipX},${tipY} ${tipX - ux * 9 - uy * 5.5},${tipY - uy * 9 + ux * 5.5} ${tipX - ux * 9 + uy * 5.5},${tipY - uy * 9 - ux * 5.5}`}
        fill={config.guideColor}
      />

      {/* High-contrast dimension readout */}
      {hudVisible && (
        <g>
          <text
            x={center.x}
            y={center.y + 22}
            textAnchor="middle"
            fill="rgba(6,10,16,0.92)"
            stroke="rgba(6,10,16,0.92)"
            strokeWidth="3.5"
            strokeLinejoin="round"
            fontSize="11.5"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            {effL}m × {effW}m
          </text>
          <text
            x={center.x}
            y={center.y + 22}
            textAnchor="middle"
            fill="#f8fafc"
            fontSize="11.5"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            {effL}m × {effW}m
          </text>
        </g>
      )}

      {/* Draggable corner resize handles (bold dual-ring + generous iPad touch target) */}
      {hudVisible &&
        cornerList.map(({ key, pt }) => (
          <g key={key}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r="19"
              fill="transparent"
              className="pointer-events-auto cursor-nwse-resize"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            />
            <circle
              cx={pt.x}
              cy={pt.y}
              r="8.5"
              fill="rgba(8,12,18,0.88)"
              stroke={config.guideColor}
              strokeWidth="2.4"
            />
            <circle cx={pt.x} cy={pt.y} r="3.4" fill="#f8fafc" />
          </g>
        ))}
    </svg>
  );
}
