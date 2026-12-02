// Home-made orbit camera: pure maths only (the DOM adapter lives in input.js).

/**
 * @typedef {object} OrbitState
 * @property {number} azimuth radians around the vertical axis
 * @property {number} polar radians from the zenith (bounded above the ground)
 * @property {number} distance from the target
 * @property {number} targetX
 * @property {number} targetZ
 * @property {{ azimuth: number, polar: number, distance: number, x: number, z: number }} velocity
 */

/**
 * @typedef {{ kind: "rotate", dx: number, dy: number } | { kind: "zoom", delta: number } | { kind: "pan", dx: number, dz: number }} OrbitInput
 */

export const LIMITS = Object.freeze({
  polarMin: 0.25,
  polarMax: 1.35,
  distanceMin: 4,
  /** Kept within the night fog range: farther, the crypt would vanish in the dark. */
  distanceMax: 42,
  targetRadius: 40,
  rotateSpeed: 0.005,
  zoomSpeed: 0.0015,
  panStep: 0.6,
  /** Fraction of the velocity kept after 1/60 s. */
  damping: 0.86,
  /** Below this, motion is considered stopped. */
  epsilon: 1e-4,
});

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * @param {number} distance
 * @returns {OrbitState}
 */
export function initialOrbit(distance) {
  return {
    azimuth: Math.PI / 4,
    polar: 1.05,
    distance: clamp(distance, LIMITS.distanceMin, LIMITS.distanceMax),
    targetX: 0,
    targetZ: 0,
    velocity: { azimuth: 0, polar: 0, distance: 0, x: 0, z: 0 },
  };
}

/**
 * Keeps every coordinate inside its bounds.
 * @param {OrbitState} state
 * @param {number} targetRadius
 * @returns {OrbitState}
 */
function bounded(state, targetRadius) {
  const reach = Math.hypot(state.targetX, state.targetZ);
  const scale = reach > targetRadius ? targetRadius / reach : 1;
  return {
    ...state,
    polar: clamp(state.polar, LIMITS.polarMin, LIMITS.polarMax),
    distance: clamp(state.distance, LIMITS.distanceMin, LIMITS.distanceMax),
    targetX: state.targetX * scale,
    targetZ: state.targetZ * scale,
  };
}

/**
 * Turns a user gesture into velocity (inertia) or, with reduced motion, into an immediate move.
 * @param {OrbitState} state
 * @param {OrbitInput} input
 * @param {{ reducedMotion?: boolean, targetRadius?: number }} [options]
 * @returns {OrbitState}
 */
export function applyInput(state, input, options = {}) {
  const delta = { azimuth: 0, polar: 0, distance: 0, x: 0, z: 0 };
  if (input.kind === "rotate") {
    delta.azimuth = -input.dx * LIMITS.rotateSpeed;
    delta.polar = -input.dy * LIMITS.rotateSpeed;
  } else if (input.kind === "zoom") {
    delta.distance = input.delta * LIMITS.zoomSpeed * state.distance;
  } else {
    // Pan relative to the current view direction.
    const sin = Math.sin(state.azimuth);
    const cos = Math.cos(state.azimuth);
    delta.x = (input.dx * cos + input.dz * sin) * LIMITS.panStep;
    delta.z = (-input.dx * sin + input.dz * cos) * LIMITS.panStep;
  }
  const radius = options.targetRadius ?? LIMITS.targetRadius;
  if (options.reducedMotion === true) {
    return bounded(
      {
        ...state,
        azimuth: state.azimuth + delta.azimuth,
        polar: state.polar + delta.polar,
        distance: state.distance + delta.distance,
        targetX: state.targetX + delta.x,
        targetZ: state.targetZ + delta.z,
        velocity: { azimuth: 0, polar: 0, distance: 0, x: 0, z: 0 },
      },
      radius,
    );
  }
  const v = state.velocity;
  return {
    ...state,
    velocity: { azimuth: v.azimuth + delta.azimuth, polar: v.polar + delta.polar, distance: v.distance + delta.distance, x: v.x + delta.x, z: v.z + delta.z },
  };
}

/**
 * Integrates the velocity over `dt` seconds with exponential damping, then clamps.
 * @param {OrbitState} state
 * @param {number} dt
 * @param {{ targetRadius?: number }} [options]
 * @returns {OrbitState}
 */
export function stepCamera(state, dt, options = {}) {
  const v = state.velocity;
  const keep = LIMITS.damping ** (clamp(dt, 0, 0.25) * 60);
  // Moving fraction (1 - keep) of the velocity per step makes the total travel finite.
  const share = 1 - keep;
  /** @param {number} value */
  const decay = (value) => (Math.abs(value * keep) < LIMITS.epsilon ? 0 : value * keep);
  return bounded(
    {
      azimuth: state.azimuth + v.azimuth * share,
      polar: state.polar + v.polar * share,
      distance: state.distance + v.distance * share,
      targetX: state.targetX + v.x * share,
      targetZ: state.targetZ + v.z * share,
      velocity: { azimuth: decay(v.azimuth), polar: decay(v.polar), distance: decay(v.distance), x: decay(v.x), z: decay(v.z) },
    },
    options.targetRadius ?? LIMITS.targetRadius,
  );
}

/**
 * @param {OrbitState} state
 * @returns {{ x: number, y: number, z: number }} camera position looking at the target
 */
export function cameraPosition(state) {
  const horizontal = state.distance * Math.sin(state.polar);
  return {
    x: state.targetX + horizontal * Math.sin(state.azimuth),
    y: state.distance * Math.cos(state.polar),
    z: state.targetZ + horizontal * Math.cos(state.azimuth),
  };
}
