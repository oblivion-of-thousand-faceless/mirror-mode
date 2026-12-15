// The anatomical figure: the illustration, tinted per muscle through an overlay blend so the fibres stay visible.
import { useMemo } from "react";
import { MASKS, VIEWBOX } from "./shapes.ts";

export type Side = "front" | "back";
export type Mode = "progress" | "recovery";
export type MuscleState = {
  id: string; load: number; recovery: number; weeklySets: number; hoursSince: number | null; state: string; focus: boolean;
  trend: "up" | "flat" | "down" | "none"; trendPct: number | null; trendNote: string;
};

export const COLORS = { stronger: "#2fd3b5", weaker: "#ff5a5f", untrained: "#9b8cff", holding: "#8b979d", load: "#ff7a12" };

/** Four steps like Strava's strength map: none, light, medium, full. Recovering muscles sit one step lower. */
function recoveryIntensity(m?: MuscleState) {
  if (!m || m.load <= 0.06) return 0;
  const step = m.load > 0.55 ? 1 : m.load > 0.3 ? 0.66 : 0.33;
  return m.state === "fresh" ? step : step * 0.42;
}

/** One rule for "still recovering", shared by the map, its label and the text above it. */
export const isRecovering = (m?: MuscleState) => recoveryIntensity(m) > 0;

/** Colour and strength (0…1) of one muscle's tint in the current mode, or null for no tint. */
export function tint(m: MuscleState | undefined, mode: Mode): [string, number] | null {
  if (mode === "recovery") {
    const i = recoveryIntensity(m);
    return i > 0 ? [COLORS.load, i] : null;
  }
  if (!m) return null;
  const mag = Math.min(1, Math.abs(m.trendPct ?? 6) / 8);
  if (m.trend === "up") return [COLORS.stronger, 0.45 + 0.55 * mag];
  if (m.trend === "down") return [COLORS.weaker, 0.45 + 0.55 * mag];
  if (m.trend === "none") return [COLORS.untrained, 0];
  if (m.trend === "flat" && m.trendPct == null) return null; // one session so far: nothing to compare yet
  return ["#ffffff", 0];
}

export function BodyFigure({ side, muscles, selected, mode, onTap }: {
  side: Side; muscles: Map<string, MuscleState>; selected: string | null; mode: Mode; onTap: (group: string) => void;
}) {
  const masks = useMemo(() => MASKS.filter((m) => m.side === side), [side]);
  const loaded = [...muscles.values()].filter(isRecovering).map((m) => m.id);
  return (
    <svg className="figure" viewBox={`0 0 ${VIEWBOX.width} ${VIEWBOX.height}`} role="img"
      aria-label={mode === "recovery" ? (loaded.length ? `Still loaded: ${loaded.join(", ")}` : "All muscles recovered") : "Muscle strength map"}>
      <defs>
        {/* Darkens the illustration to the app's slate grey (the iOS app's colorMultiply 0x9AA6AE). */}
        <filter id="slate" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="0.604 0 0 0 0  0 0.651 0 0 0  0 0 0.682 0 0  0 0 0 1 0" />
        </filter>
        <radialGradient id="floor"><stop offset="0" stopColor="#ff7a12" stopOpacity="0.10" /><stop offset="1" stopColor="#ff7a12" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx={VIEWBOX.width / 2} cy={VIEWBOX.height * 0.975} rx={VIEWBOX.width * 0.42} ry={VIEWBOX.height * 0.04} fill="url(#floor)" />
      <g style={{ isolation: "isolate" }}>
        <image href={`/body/body-male-${side}.webp`} width={VIEWBOX.width} height={VIEWBOX.height} filter="url(#slate)" />
        <g style={{ mixBlendMode: "overlay" }}>
          {masks.map((m, i) => {
            const t = tint(muscles.get(m.group), mode);
            return t ? <path key={i} d={m.d} transform={`translate(${m.tx} ${m.ty})`} fill={t[0]} fillOpacity={0.35 + 0.65 * t[1]} /> : null;
          })}
        </g>
        <g style={{ mixBlendMode: "screen" }}>
          {masks.map((m, i) => {
            const t = tint(muscles.get(m.group), mode);
            return t && t[1] > 0.6 ? <path key={i} d={m.d} transform={`translate(${m.tx} ${m.ty})`} fill={t[0]} fillOpacity={0.22 * t[1]} /> : null;
          })}
        </g>
      </g>
      {masks.filter((m) => m.group === selected).map((m, i) => (
        <path key={`s${i}`} d={m.d} transform={`translate(${m.tx} ${m.ty})`} fill="none" stroke="#eef2f3" strokeOpacity="0.9" strokeWidth="1.2" />
      ))}
      {/* Invisible hit targets, one per muscle, on top of everything. */}
      {masks.map((m, i) => (
        <path key={`h${i}`} d={m.d} transform={`translate(${m.tx} ${m.ty})`} fill="transparent" style={{ cursor: "pointer" }} onClick={() => onTap(m.group)} />
      ))}
    </svg>
  );
}
