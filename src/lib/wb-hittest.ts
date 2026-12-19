/**
 * Whiteboard eraser hit-testing — pure geometry, no React, so it is
 * unit-testable and shared by every client.
 *
 * The old eraser only checked *sampled points* of *strokes*: a fast stroke
 * with points 40px apart could never be erased between samples, and shapes,
 * text and images were untouchable. This module measures real distance to
 * the geometry of every element kind.
 *
 * Coordinates are the board's normalised (0..1) space; pixel conversion is
 * done here via the canvas size, so the radius feels identical at any zoom.
 */

export type ErasableOp = {
  id: string;
  type: string;
  // strokes
  points?: number[];
  width?: number;
  // shapes
  shape?: string;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  // text / images
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  fontSize?: number;
  text?: string;
};

/** Squared distance from point P to segment AB, in pixels. */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** Rough line count for a text op (mirrors the canvas wrap heuristic). */
function textLineCount(op: ErasableOp): number {
  const text = op.text ?? "";
  const hardLines = text.split("\n").length;
  const fontPx = op.fontSize ?? 16;
  // ≈0.55em average advance for ui-sans-serif
  const charsPerLine = Math.max(8, Math.floor(((op.w ?? 0.4) * 1000) / (fontPx * 0.55)));
  const longest = Math.max(...text.split("\n").map((l) => l.length), 1);
  return Math.max(hardLines, Math.ceil(longest / charsPerLine));
}

/**
 * Ids of ops the eraser circle (centre x,y in normalised coords, radius in
 * px on a w×h canvas) currently touches.
 */
export function erasureTargets(
  ops: ErasableOp[],
  x: number,
  y: number,
  w: number,
  h: number,
  radiusPx = 18,
): string[] {
  const px = x * w;
  const py = y * h;
  const hits: string[] = [];

  for (const op of ops) {
    switch (op.type) {
      case "stroke": {
        const p = op.points ?? [];
        const r = radiusPx + (op.width ?? 2) / 2;
        for (let i = 0; i + 3 < p.length; i += 2) {
          if (distToSegment(px, py, p[i] * w, p[i + 1] * h, p[i + 2] * w, p[i + 3] * h) <= r) {
            hits.push(op.id);
            break;
          }
        }
        // single-dot strokes
        if (p.length === 2 && Math.hypot(px - p[0] * w, py - p[1] * h) <= r) hits.push(op.id);
        break;
      }
      case "shape": {
        const r = radiusPx + (op.width ?? 2) / 2;
        const x1 = (op.x1 ?? 0) * w;
        const y1 = (op.y1 ?? 0) * h;
        const x2 = (op.x2 ?? 0) * w;
        const y2 = (op.y2 ?? 0) * h;
        if (op.shape === "line" || op.shape === "arrow") {
          if (distToSegment(px, py, x1, y1, x2, y2) <= r) hits.push(op.id);
        } else if (op.shape === "rect") {
          const left = Math.min(x1, x2);
          const right = Math.max(x1, x2);
          const top = Math.min(y1, y2);
          const bottom = Math.max(y1, y2);
          const near =
            (px >= left - r && px <= right + r && (Math.abs(py - top) <= r || Math.abs(py - bottom) <= r)) ||
            (py >= top - r && py <= bottom + r && (Math.abs(px - left) <= r || Math.abs(px - right) <= r));
          if (near) hits.push(op.id);
        } else if (op.shape === "ellipse") {
          const cx = (x1 + x2) / 2;
          const cy = (y1 + y2) / 2;
          const rx = Math.abs(x2 - x1) / 2;
          const ry = Math.abs(y2 - y1) / 2;
          if (rx > 0 && ry > 0) {
            const d = Math.sqrt(((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2);
            // distance from the outline ≈ |d-1| · min(rx,ry)
            if (Math.abs(d - 1) * Math.min(rx, ry) <= r) hits.push(op.id);
          }
        }
        break;
      }
      case "text": {
        const fontPx = op.fontSize ?? 16;
        const lineH = fontPx + 4;
        const left = (op.x ?? 0) * w;
        const top = (op.y ?? 0) * h;
        const right = left + (op.w ?? 0.4) * w;
        const bottom = top + textLineCount(op) * lineH;
        if (px >= left - radiusPx && px <= right + radiusPx && py >= top - radiusPx && py <= bottom + radiusPx) {
          hits.push(op.id);
        }
        break;
      }
      case "image": {
        const left = (op.x ?? 0) * w;
        const top = (op.y ?? 0) * h;
        const right = left + (op.w ?? 0.32) * w;
        const bottom = top + (op.h ?? 0.32) * h;
        if (px >= left - radiusPx && px <= right + radiusPx && py >= top - radiusPx && py <= bottom + radiusPx) {
          hits.push(op.id);
        }
        break;
      }
      default:
        break;
    }
  }
  return hits;
}
