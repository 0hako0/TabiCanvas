import { useId, useMemo } from 'react';
import japan from '@svg-maps/japan';
import { PREFECTURES } from '../data/prefectures';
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
const MAX_LAYERS = 5;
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
const LAYER_ALPHA = [0.6, 0.48, 0.42, 0.38, 0.36];
// 重ねるたびに筆の位置を少しずらす
const LAYER_SHIFT = ['0 0', '0.9 -0.6', '-0.7 0.8', '0.6 0.9', '-0.9 -0.5'];

const MAP_ITEMS = (japan.locations as SvgMapLocation[]).flatMap((location) => {
  const prefecture = PREFECTURE_BY_ID.get(SVG_ID_TO_PREFECTURE_ID[location.id]);
  return prefecture ? [{ location, prefecture }] : [];
});
const [VIEWBOX_X, VIEWBOX_Y, VIEWBOX_W, VIEWBOX_H] = japan.viewBox.split(' ').map(Number);

function WatercolorFilters({ prefix }: { prefix: string }) {
  return (
    <>
      {Array.from({ length: MAX_LAYERS }, (_, k) => (
        <filter
          key={k}
          id={`${prefix}-wc${k}`}
          x="-8%"
          y="-8%"
          width="116%"
          height="116%"
          colorInterpolationFilters="sRGB"
        >
          {/* 筆のゆれ: ふちを少しゆがませる */}
          <feTurbulence type="fractalNoise" baseFrequency={0.07 + k * 0.012} numOctaves={3} seed={k * 7 + 3} result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale={4 + k * 0.6} xChannelSelector="R" yChannelSelector="G" result="wobble" />
          {/* ふちに色がたまる */}
          <feGaussianBlur in="wobble" stdDeviation={1.6} result="blur" />
          <feComposite in="wobble" in2="blur" operator="arithmetic" k2={2.1} k3={-1.1} result="edge" />
          {/* 絵の具の粒のムラ */}
          <feTurbulence type="fractalNoise" baseFrequency={0.85} numOctaves={2} seed={k + 11} result="grain" />
          <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -1 0 0 0 1.3" result="grainAlpha" />
          <feComposite in="edge" in2="grainAlpha" operator="in" />
        </filter>
      ))}
      <filter id={`${prefix}-paper`} x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency={0.55} numOctaves={3} seed={5} result="texture" />
        <feDiffuseLighting in="texture" surfaceScale={1.4} lightingColor="#fff" result="light">
          <feDistantLight azimuth={45} elevation={58} />
        </feDiffuseLighting>
        <feColorMatrix type="matrix" values="0 0 0 0 .46  0 0 0 0 .38  0 0 0 0 .3  -.9 0 0 0 .9" />
      </filter>
      <filter id={`${prefix}-pencil`} x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency={0.35} numOctaves={2} seed={2} result="noise" />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale={1.4} xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </>
  );
}

export function JapanMap({ selectedId, visitCounts, onSelect, onPreview, highlightedIds, wishlistIds }: Props) {
  const prefix = `map${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  const paintLayers = useMemo(
    () =>
      Array.from({ length: MAX_LAYERS }, (_, k) =>
        MAP_ITEMS.filter(({ prefecture }) => (visitCounts.get(prefecture.id) ?? 0) > k).map(({ location, prefecture }) => ({
          location,
          prefecture,
          color: (REGION_COLORS[prefecture.region] ?? WARM)[k],
          alpha: LAYER_ALPHA[k] * (prefecture.id % 2 ? 1 : 0.9),
        })),
      ),
    [visitCounts],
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
      </div>

      <svg viewBox={japan.viewBox} role="img" className="japan-map prefecture-map">
        <title>都道府県別の訪問状況</title>
        <defs>
          <WatercolorFilters prefix={prefix} />
        </defs>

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

        {/* 水彩の重ね塗り: 1枚ごとに筆のゆれ方と位置を変える */}
        <g aria-hidden="true" pointerEvents="none">
          {paintLayers.map((layer, k) =>
            layer.length ? (
              <g key={k} transform={`translate(${LAYER_SHIFT[k]})`}>
                <g filter={`url(#${prefix}-wc${k})`} className="prefecture-paint-layer">
                  {layer.map(({ location, prefecture, color, alpha }) => (
                    <path
                      key={location.id}
                      d={location.path}
                      fill={color}
                      fillOpacity={alpha}
                      className={isMuted(prefecture.id) ? 'is-muted' : undefined}
                    />
                  ))}
                </g>
              </g>
            ) : null,
          )}
        </g>

        {/* 紙の目 */}
        <rect
          x={VIEWBOX_X}
          y={VIEWBOX_Y}
          width={VIEWBOX_W}
          height={VIEWBOX_H}
          filter={`url(#${prefix}-paper)`}
          className="map-paper-grain"
          pointerEvents="none"
          aria-hidden="true"
        />

        {/* 鉛筆風の県境線（タップ・ホバーはこの線の層で受ける） */}
        <g filter={`url(#${prefix}-pencil)`}>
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
  );
}
