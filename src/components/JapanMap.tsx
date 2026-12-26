import { useEffect, useRef, useState } from 'react';
import japan from '@svg-maps/japan';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { PREFECTURES } from '../data/prefectures';
import { paintWatercolor, pencilPath, type PaintEnv, type PaintItem } from '../lib/watercolor';
import type { Prefecture } from '../types';

type SvgMapLocation = {
  id: string;
  name: string;
  path: string;
};

type Props = {
  selectedId: number | null;
  visitCounts: Map<number, number>;
  onSelect: (prefecture: Prefecture) => void;
  onPreview?: (prefecture: Prefecture) => void;
  highlightedIds?: Set<number>;
  wishlistIds?: Set<number>;
  onZoomChange?: (isZoomed: boolean) => void;
};

const SVG_ID_TO_PREFECTURE_ID: Record<string, number> = {
  hokkaido: 1,
  aomori: 2,
  iwate: 3,
  miyagi: 4,
  akita: 5,
  yamagata: 6,
  fukushima: 7,
  ibaraki: 8,
  tochigi: 9,
  gunma: 10,
  saitama: 11,
  chiba: 12,
  tokyo: 13,
  kanagawa: 14,
  niigata: 15,
  toyama: 16,
  ishikawa: 17,
  fukui: 18,
  yamanashi: 19,
  nagano: 20,
  gifu: 21,
  shizuoka: 22,
  aichi: 23,
  mie: 24,
  shiga: 25,
  kyoto: 26,
  osaka: 27,
  hyogo: 28,
  nara: 29,
  wakayama: 30,
  tottori: 31,
  shimane: 32,
  okayama: 33,
  hiroshima: 34,
  yamaguchi: 35,
  tokushima: 36,
  kagawa: 37,
  ehime: 38,
  kochi: 39,
  fukuoka: 40,
  saga: 41,
  nagasaki: 42,
  kumamoto: 43,
  oita: 44,
  miyazaki: 45,
  kagoshima: 46,
  okinawa: 47,
};

const PREFECTURE_BY_ID = new Map(PREFECTURES.map((prefecture) => [prefecture.id, prefecture]));

// 水彩の重ね塗り: 行った回数ぶん、その地方の色を1枚ずつ重ねる（最大5枚）
const WARM = ['#f7b267', '#f28a5b', '#e0564f', '#b8466a', '#6f3e6b'];
const REGION_COLORS: Record<string, string[]> = {
  北海道: ['#9cc9e8', '#6fa8d6', '#4a86c0', '#355f9e', '#283f73'],
  東北: ['#9fd8cf', '#6cbdb2', '#3f9a92', '#2d7470', '#22504f'],
  関東: ['#c9b8e8', '#a48ed6', '#8066be', '#634aa0', '#47347a'],
  中部: ['#f7d06b', '#eeb040', '#d48c2c', '#a86a22', '#7a4c1c'],
  近畿: WARM,
  中国: ['#f4a9b8', '#e9798f', '#cf5370', '#a63c58', '#742a40'],
  四国: ['#a5dcef', '#6cc3e3', '#3aa0c9', '#2a7aa0', '#1f5874'],
  九州: ['#f8a88a', '#f07a5a', '#d9533a', '#ab3c2c', '#7a2b22'],
  沖縄: ['#8fe0dd', '#55c9c4', '#2ea7a3', '#217d7b', '#185a59'],
};
const MAP_ITEMS = (japan.locations as SvgMapLocation[]).flatMap((location) => {
  const prefecture = PREFECTURE_BY_ID.get(SVG_ID_TO_PREFECTURE_ID[location.id]);
  return prefecture ? [{ location, prefecture }] : [];
});
const [VIEWBOX_X, VIEWBOX_Y, VIEWBOX_W, VIEWBOX_H] = japan.viewBox.split(' ').map(Number);

// 鉛筆風の線は、形を一度だけ細かくゆらしておく（フィルターは使わない）
const PENCIL_LINES = MAP_ITEMS.map(({ location }, index) => ({
  main: pencilPath(location.path, index * 3 + 1),
  faint: pencilPath(location.path, index * 3 + 2),
}));

const BROWSER_PAINT_ENV: PaintEnv = {
  createCanvas: (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
  createPath: (d) => new Path2D(d),
};

// 画面の幅に合わせて、塗りの画像の大きさ（px）を決める。細かく変わらないよう段階をつける
// 水彩はやわらかい絵なので、画面の細かさは2倍までで十分（画像を小さく保つ）
function paintWidthFor(cssWidth: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  return Math.min(1600, Math.max(400, Math.ceil((cssWidth * dpr) / 200) * 200));
}

// 写真の読み込みなど、先にやりたい処理のじゃまをしないよう、手が空いたときに描く
function whenIdle(callback: () => void) {
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
    .requestIdleCallback;
  if (idle) {
    const id = idle(callback, { timeout: 600 });
    return () => (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(callback, 120);
  return () => window.clearTimeout(id);
}

export function JapanMap({ selectedId, visitCounts, onSelect, onPreview, highlightedIds, wishlistIds, onZoomChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [paintWidth, setPaintWidth] = useState(0);
  const [paintUrl, setPaintUrl] = useState<string | null>(null);
  const paintUrlRef = useRef<string | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [isZoomed, setIsZoomed] = useState(false);

  // 拡大したら、県が小さく集まっている関東〜関西あたりが見えるところまで動かす
  useEffect(() => {
    onZoomChange?.(isZoomed);
    const frame = frameRef.current;
    if (!frame) return;
    if (!isZoomed) {
      frame.scrollTo({ left: 0, top: 0 });
      return;
    }
    frame.scrollTo({
      left: (frame.scrollWidth - frame.clientWidth) * 0.62,
      top: (frame.scrollHeight - frame.clientHeight) * 0.55,
    });
  }, [isZoomed]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const update = () => {
      const width = svg.getBoundingClientRect().width;
      if (width > 0) setPaintWidth((current) => Math.max(current, paintWidthFor(width)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  // 塗りは、行った回数・絞り込み・画面の幅が変わったときだけ描き直す
  useEffect(() => {
    if (!paintWidth) return;
    let cancelled = false;
    const cancelIdle = whenIdle(() => {
      if (cancelled) return;
      const canvas = BROWSER_PAINT_ENV.createCanvas(paintWidth, Math.round((paintWidth * VIEWBOX_H) / VIEWBOX_W));
      const items: PaintItem[] = MAP_ITEMS.map(({ location, prefecture }) => ({
        key: location.id,
        d: location.path,
        count: visitCounts.get(prefecture.id) ?? 0,
        colors: REGION_COLORS[prefecture.region] ?? WARM,
        muted: highlightedIds ? !highlightedIds.has(prefecture.id) : false,
        alphaScale: prefecture.id % 2 ? 1 : 0.9,
      }));
      paintWatercolor(BROWSER_PAINT_ENV, canvas, [VIEWBOX_X, VIEWBOX_Y, VIEWBOX_W, VIEWBOX_H], items);

      (canvas as HTMLCanvasElement).toBlob((blob) => {
        if (cancelled || !blob) return;
        const url = URL.createObjectURL(blob);
        const previous = paintUrlRef.current;
        paintUrlRef.current = url;
        setPaintUrl(url);
        if (previous) window.setTimeout(() => URL.revokeObjectURL(previous), 1000);
      });
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [visitCounts, highlightedIds, paintWidth]);

  useEffect(
    () => () => {
      if (paintUrlRef.current) URL.revokeObjectURL(paintUrlRef.current);
    },
    [],
  );

  const isMuted = (id: number) => (highlightedIds ? !highlightedIds.has(id) : false);

  return (
    <div className="map-card" aria-label="日本地図">
      <div className="map-toolbar">
        <div>
          <p className="eyebrow">Japan map</p>
          <h2>47都道府県マップ</h2>
        </div>
        <div className="map-legend" aria-label="訪問回数の凡例">
          <span className="legend-swatch visit-0" />0
          <span className="legend-swatch visit-2" />2
          <span className="legend-swatch visit-4" />4+
        </div>
        <button
          type="button"
          className="map-zoom-button"
          aria-pressed={isZoomed}
          onClick={() => setIsZoomed((value) => !value)}
        >
          {isZoomed ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
          {isZoomed ? '元の大きさ' : '拡大'}
        </button>
      </div>

      <div ref={frameRef} className={`map-zoom-frame ${isZoomed ? 'is-zoomed' : ''}`}>
      <svg ref={svgRef} viewBox={japan.viewBox} role="img" className="japan-map prefecture-map">
        <title>都道府県別の訪問状況</title>

        {/* 紙の土台: まだ行っていない県もすべて同じ紙の色 */}
        <g aria-hidden="true">
          {MAP_ITEMS.map(({ location, prefecture }) => {
            const count = visitCounts.get(prefecture.id) ?? 0;
            const isWishlist = count === 0 && (wishlistIds?.has(prefecture.id) ?? false);
            return (
              <path
                key={location.id}
                d={location.path}
                className={`prefecture-base ${isWishlist ? 'is-wishlist' : ''} ${isMuted(prefecture.id) ? 'is-muted' : ''}`}
              />
            );
          })}
        </g>

        {/* 水彩の重ね塗りと紙の目（Canvasで一度だけ描いた画像） */}
        {paintUrl && (
          <image
            href={paintUrl}
            x={VIEWBOX_X}
            y={VIEWBOX_Y}
            width={VIEWBOX_W}
            height={VIEWBOX_H}
            preserveAspectRatio="none"
            className="map-paint-image"
            pointerEvents="none"
            aria-hidden="true"
          />
        )}

        {/* 鉛筆風の県境線 */}
        <g aria-hidden="true" pointerEvents="none">
          {MAP_ITEMS.map(({ location, prefecture }, index) => {
            const muted = isMuted(prefecture.id) ? ' is-muted' : '';
            return (
              <g key={location.id}>
                <path d={PENCIL_LINES[index].faint} className={`pencil-line is-faint${muted}`} />
                <path d={PENCIL_LINES[index].main} className={`pencil-line${muted}`} />
              </g>
            );
          })}
        </g>

        {/* タップ・ホバー・選択はこの層で受ける */}
        <g>
          {MAP_ITEMS.map(({ location, prefecture }) => {
            const count = visitCounts.get(prefecture.id) ?? 0;
            const isSelected = selectedId === prefecture.id;
            const isWishlist = wishlistIds?.has(prefecture.id) ?? false;

            return (
              <path
                key={location.id}
                d={location.path}
                role="button"
                tabIndex={0}
                className={`prefecture-path visit-${Math.min(count, 4)} ${isSelected ? 'is-selected' : ''} ${isMuted(prefecture.id) ? 'is-muted' : ''} ${isWishlist ? 'is-wishlist' : ''}`}
                aria-label={`${prefecture.name} ${count}回訪問`}
                onMouseEnter={() => onPreview?.(prefecture)}
                onFocus={() => onPreview?.(prefecture)}
                onClick={() => onSelect(prefecture)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') onSelect(prefecture);
                }}
              >
                <title>{`${prefecture.name} ${count}回訪問`}</title>
              </path>
            );
          })}
        </g>
      </svg>
      </div>
      {isZoomed && <p className="map-zoom-hint">指で動かして、小さい県もタップできます。</p>}
    </div>
  );
}
