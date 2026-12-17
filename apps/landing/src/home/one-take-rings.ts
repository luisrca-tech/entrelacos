/**
 * The two gold rings of the one-take hero, drawn as bands around the phone.
 * Units are the phone clip's pixels (540x1168); the band is seen almost edge
 * on, so each ring is an ellipse with a little height. Its near half (lower on
 * screen) passes in front of the phone, its far half behind it.
 */

export const PHONE = { width: 540, height: 1168 } as const;

export const RING = {
  /** Outer radius, about 1.45 phone widths across. */
  radius: 420,
  /** Vertical squash of the ellipse: how edge-on the band is seen. */
  depth: 0.17,
  /** Height of the band (its outer face). */
  band: 26,
  /** Radial thickness of the metal. */
  rim: 26,
  /** Degrees; one ring takes +tilt, the other -tilt. */
  tilt: 4.5,
  /** Calm gap of the cover where the near halves cross the screen: below
      the photo, clear of the names, the button and the faces. */
  gap: [1036, 1106] as [number, number],
  /** On phones only the top of the device is in the first view, so the bands
      sit between the button and the photo's top edge. */
  narrowGap: [514, 584] as [number, number],
} as const;

export type Placement = { cy: number; tilt: number };

const axis = PHONE.width / 2;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** A point of the band's ellipse at angle φ (0 right, π/2 nearest), `drop` below it. */
function point({ cy, tilt }: Placement, phi: number, drop = 0, inset = 0) {
  const a = RING.radius - inset;
  const b = a * RING.depth;
  const x = a * Math.cos(phi);
  const y = b * Math.sin(phi) + drop;
  const angle = radians(tilt);
  return {
    x: axis + x * Math.cos(angle) - y * Math.sin(angle),
    y: cy + x * Math.sin(angle) + y * Math.cos(angle),
  };
}

/** Where the band turns from front to back: the two ends of its major axis. */
export const tips = (placement: Placement) => [
  point(placement, Math.PI),
  point(placement, 0),
];

/** Highest and lowest screen pixel the near half covers over the phone. */
export function frontArcSpan(placement: Placement): [number, number] {
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (let step = 0; step <= 360; step++) {
    const phi = (Math.PI * step) / 360;
    for (const drop of [0, RING.band]) {
      const { x, y } = point(placement, phi, drop);
      if (x < 0 || x > PHONE.width) continue;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return [top, bottom];
}

/** Ring centre that puts the top of both near halves at the top of `gap`. */
export function ringAt(gap: readonly [number, number]): { cy: number } {
  const probe = { cy: 0, tilt: RING.tilt };
  const offsets = [RING.tilt, -RING.tilt].map(
    (tilt) => frontArcSpan({ ...probe, tilt })[0],
  );
  return { cy: gap[0] - Math.min(...offsets) };
}

// SVG paths, drawn unrotated around (axis, cy) and rotated by the group.
const f = (value: number) => Number(value.toFixed(2));
const arc = (inset: number, sweep: 0 | 1, x: number, y: number) => {
  const a = RING.radius - inset;
  return `A${f(a)} ${f(a * RING.depth)} 0 0 ${sweep} ${f(x)} ${f(y)}`;
};

/**
 * Half of an annulus or band between two ellipses. `near` takes the half that
 * faces the reader. Outer edge: inset `from`, at `dropFrom`; inner: `to`, `dropTo`.
 */
function half(
  cy: number,
  near: boolean,
  [from, dropFrom]: [number, number],
  [to, dropTo]: [number, number],
) {
  const a0 = RING.radius - from;
  const a1 = RING.radius - to;
  const go = near ? 0 : 1;
  const back = near ? 1 : 0;
  return [
    `M${f(axis - a0)} ${f(cy + dropFrom)}`,
    arc(from, go, axis + a0, cy + dropFrom),
    `L${f(axis + a1)} ${f(cy + dropTo)}`,
    arc(to, back, axis - a1, cy + dropTo),
    "Z",
  ].join("");
}

/**
 * The bands on the page layout: they start high on the phone and uncover it on
 * their way down to its base. `share` is 0 at the start and 1 at the base.
 */
const BASE = 1100;
export function revealAt(share: number) {
  const start = ringAt(RING.narrowGap).cy;
  const cy = start + (BASE - start) * share;
  const percent = (units: number) =>
    Number(((units / PHONE.height) * 100).toFixed(3));
  return {
    /** Distance of the bands from where they are drawn, in % of the height. */
    shift: percent(cy - ringAt(RING.gap).cy),
    /** Lowest part of the phone that shows, hidden behind the near band. */
    edge: percent(cy + RING.radius * RING.depth + RING.band / 2),
    /** How far that edge curves, the same arc as the band. */
    depth: percent(RING.radius * RING.depth),
  };
}

export function ringPaths({ cy, tilt }: Placement) {
  const { band, rim } = RING;
  const face: [number, number] = [0, 0];
  const faceBottom: [number, number] = [0, band];
  const lip: [number, number] = [rim, 0];
  return {
    transform: `rotate(${tilt} ${axis} ${f(cy)})`,
    /** Outer face, both halves in one path so the ends never show a seam. */
    face: half(cy, true, face, faceBottom) + half(cy, false, face, faceBottom),
    nearFace: half(cy, true, face, faceBottom),
    /** Inner face of the far half, seen over the near lip. */
    innerFace: half(cy, false, lip, [rim, band]),
    /** Top edge of the metal, a thin light strip. */
    lip: half(cy, true, face, lip) + half(cy, false, face, lip),
    nearLip: half(cy, true, face, lip),
    tips: tips({ cy, tilt }),
  };
}
