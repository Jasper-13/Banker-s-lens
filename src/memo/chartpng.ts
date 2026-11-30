import { CHART_H, CHART_W, layoutChart, type ChartSpec, type Prim } from './chart';

/** Paint drawing primitives on a canvas. The same primitives are drawn as SVG on screen. */
export function drawPrims(ctx: CanvasRenderingContext2D, prims: Prim[]): void {
  for (const p of prims) {
    switch (p.t) {
      case 'rect':
        ctx.fillStyle = p.fill;
        ctx.fillRect(p.x, p.y, p.w, p.h);
        break;
      case 'line':
        ctx.strokeStyle = p.stroke;
        ctx.lineWidth = p.width;
        ctx.beginPath();
        ctx.moveTo(p.x1, p.y1);
        ctx.lineTo(p.x2, p.y2);
        ctx.stroke();
        break;
      case 'poly':
        ctx.strokeStyle = p.stroke;
        ctx.lineWidth = p.width;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        p.pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.stroke();
        break;
      case 'dot':
        ctx.fillStyle = p.fill;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'text':
        ctx.fillStyle = p.fill;
        ctx.font = `${p.bold ? 'bold ' : ''}${p.size}px Calibri, Arial, Helvetica, sans-serif`;
        ctx.textAlign = p.anchor === 'middle' ? 'center' : p.anchor === 'end' ? 'right' : 'left';
        ctx.fillText(p.text, p.x, p.y);
        break;
    }
  }
}

/** A chart as PNG bytes, painted in the browser. Returns null where no canvas is available. */
export async function chartPng(spec: ChartSpec, scale = 2): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;
  const prims = layoutChart(spec);
  if (prims.length === 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = CHART_W * scale;
  canvas.height = CHART_H * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);
  drawPrims(ctx, prims);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
