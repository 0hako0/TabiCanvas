// 地図の水彩の重ね塗りを、SVGフィルターを使わずに描くための道具。
// 形のゆれは座標を一度だけずらして作り、塗りはCanvasに1枚の画像として描く。
// 行った回数などが変わったときだけ描き直すので、ホバーや選択では描き直さない。

export type Point = [number, number];
export type Ring = Point[];

export const MAX_LAYERS = 5;
export const LAYER_ALPHA = [0.6, 0.48, 0.42, 0.38, 0.36];
// 重ねるたびに筆の位置を少しずらす
export const LAYER_SHIFT: Point[] = [
  [0, 0],
  [0.9, -0.6],
  [-0.7, 0.8],
  [0.6, 0.9],
  [-0.9, -0.5],
];

// @svg-maps/japan の path は m（相対移動）と z だけでできている
export function parsePath(d: string): Ring[] {
  const rings: Ring[] = [];
  const tokens = d.match(/[mz]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let ring: Ring | null = null;
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === 'm' || t === 'M') {
      const absolute = t === 'M';
      i += 1;
      let first = true;
      while (i + 1 < tokens.length && !/[mz]/i.test(tokens[i])) {
        const dx = Number(tokens[i]);
        const dy = Number(tokens[i + 1]);
        if (absolute && first) {
          x = dx;
          y = dy;
        } else {
          x += dx;
          y += dy;
        }
        if (first) {
          ring = [];
          rings.push(ring);
          startX = x;
          startY = y;
          first = false;
        }
        ring?.push([x, y]);
        i += 2;
      }
    } else if (t === 'z' || t === 'Z') {
      x = startX;
      y = startY;
      ring = null;
      i += 1;
    } else {
      i += 1;
    }
  }
  return rings.filter((r) => r.length > 2);
}

// なめらかなゆれ（位置と seed で決まるので、毎回同じ形になる）
function wave(x: number, y: number, seed: number, freq: number): number {
  return (
    Math.sin(x * freq * 1.7 + seed * 1.3) * Math.cos(y * freq * 1.3 + seed * 0.7) * 0.55 +
    Math.sin(x * freq * 3.1 - y * freq * 2.3 + seed * 2.1) * 0.3 +
    Math.sin(x * freq * 6.7 + y * freq * 5.9 + seed * 3.7) * 0.15
  );
}

export function wobbleRings(rings: Ring[], seed: number, amount: number, freq: number): Ring[] {
  return rings.map((ring) =>
    ring.map(([x, y]): Point => [x + wave(x, y, seed, freq) * amount, y + wave(y, x, seed + 9.1, freq) * amount]),
  );
}

export function ringsToPath(rings: Ring[]): string {
  return rings
    .map((ring) => `M${ring.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`)
    .join('');
}

// 鉛筆風の線: 細かくゆらした形
export function pencilPath(d: string, seed: number): string {
  return ringsToPath(wobbleRings(parsePath(d), seed, 0.35, 0.9));
}

export type PaintItem = {
  key: string;
  d: string;
  count: number;
  colors: string[];
  muted: boolean;
  alphaScale: number;
};

type Canvas2D = CanvasRenderingContext2D;
export type PaintEnv = {
  createCanvas: (width: number, height: number) => { getContext(type: '2d'): unknown; width: number; height: number };
  createPath: (d: string) => Path2D;
};

// 形のゆれは重いので、県と層ごとに一度だけ作って取っておく
const wobbleCache = new Map<string, string>();
function layerShape(item: PaintItem, k: number): string {
  const cacheKey = `${item.key}:${k}`;
  let d = wobbleCache.get(cacheKey);
  if (!d) {
    d = ringsToPath(wobbleRings(parsePath(item.d), k * 7 + 3, 1.6 + k * 0.25, 0.09 + k * 0.012));
    wobbleCache.set(cacheKey, d);
  }
  return d;
}

function seededNoise(env: PaintEnv, size: number, seed: number, draw: (v: number) => [number, number, number, number]) {
  const canvas = env.createCanvas(size, size);
  const ctx = canvas.getContext('2d') as Canvas2D;
  const image = ctx.createImageData(size, size);
  let s = seed >>> 0;
  for (let p = 0; p < size * size; p += 1) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const [r, g, b, a] = draw(s / 4294967296);
    image.data[p * 4] = r;
    image.data[p * 4 + 1] = g;
    image.data[p * 4 + 2] = b;
    image.data[p * 4 + 3] = a;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// 塗りの部分だけを、透明な背景のCanvasに描く
export function paintWatercolor(
  env: PaintEnv,
  target: { getContext(type: '2d'): unknown; width: number; height: number },
  viewBox: [number, number, number, number],
  items: PaintItem[],
) {
  const ctx = target.getContext('2d') as Canvas2D;
  const scale = target.width / viewBox[2];
  ctx.clearRect(0, 0, target.width, target.height);

  const pathCache = new Map<string, Path2D>();
  const pathFor = (d: string) => {
    let p = pathCache.get(d);
    if (!p) {
      p = env.createPath(d);
      pathCache.set(d, p);
    }
    return p;
  };

  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, -viewBox[0] * scale, -viewBox[1] * scale);
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'multiply';
  for (let k = 0; k < MAX_LAYERS; k += 1) {
    for (const item of items) {
      if (item.count <= k) continue;
      const shape = pathFor(layerShape(item, k));
      const alpha = LAYER_ALPHA[k] * item.alphaScale * (item.muted ? 0.22 : 1);
      ctx.save();
      ctx.translate(LAYER_SHIFT[k][0], LAYER_SHIFT[k][1]);
      ctx.fillStyle = item.colors[k];
      ctx.strokeStyle = item.colors[k];
      // 本体
      ctx.globalAlpha = alpha * 0.8;
      ctx.fill(shape);
      // ふちに色がたまる
      ctx.globalAlpha = alpha * 0.45;
      ctx.lineWidth = 1.2;
      ctx.stroke(shape);
      ctx.restore();
    }
  }
  ctx.restore();

  // 絵の具の粒のムラ: 塗った所だけ、ところどころ少し色を抜く
  const grain = seededNoise(env, 96, 11, (v) => [0, 0, 0, Math.round(Math.max(0, v - 0.45) * 150)]);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const grainPattern = ctx.createPattern(grain as unknown as CanvasImageSource, 'repeat');
  if (grainPattern) {
    ctx.fillStyle = grainPattern;
    ctx.fillRect(0, 0, target.width, target.height);
  }
  ctx.restore();

  // 紙の目: 陸の部分だけにうっすら（海まで塗ると地図のまわりに四角い枠が出てしまう）
  const paper = seededNoise(env, 128, 5, (v) => [118, 98, 78, Math.round(v * v * 34)]);
  const paperPattern = ctx.createPattern(paper as unknown as CanvasImageSource, 'repeat');
  if (paperPattern) {
    ctx.fillStyle = paperPattern;
    ctx.globalCompositeOperation = 'source-over';
    for (const item of items) {
      if (item.muted) continue;
      ctx.save();
      ctx.setTransform(scale, 0, 0, scale, -viewBox[0] * scale, -viewBox[1] * scale);
      ctx.clip(pathFor(item.d));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillRect(0, 0, target.width, target.height);
      ctx.restore();
    }
  }
}
