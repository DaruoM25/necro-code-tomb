// DOM adapter of the orbit camera: pointer drag, wheel and keyboard -> OrbitInput.

/** @typedef {import("./controls.js").OrbitInput} OrbitInput */

/** @type {Readonly<Record<string, [number, number]>>} */
const PAN_KEYS = {
  ArrowUp: [0, -1], KeyW: [0, -1], KeyZ: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0], KeyQ: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

/**
 * Translates pointer, wheel and keyboard events on `element` into orbit inputs.
 * @param {HTMLElement} element
 * @param {(input: OrbitInput) => void} onInput
 * @returns {() => void} detach
 */
export function attachControls(element, onInput) {
  /** @type {{ x: number, y: number } | null} */
  let last = null;
  /** @param {PointerEvent} e */
  const down = (e) => {
    last = { x: e.clientX, y: e.clientY };
    if (typeof element.setPointerCapture === "function") element.setPointerCapture(e.pointerId);
  };
  /** @param {PointerEvent} e */
  const move = (e) => {
    if (last === null) return;
    onInput({ kind: "rotate", dx: e.clientX - last.x, dy: e.clientY - last.y });
    last = { x: e.clientX, y: e.clientY };
  };
  const up = () => (last = null);
  /** @param {WheelEvent} e */
  const wheel = (e) => {
    e.preventDefault();
    onInput({ kind: "zoom", delta: e.deltaY });
  };
  /** @param {KeyboardEvent} e */
  const key = (e) => {
    const pan = PAN_KEYS[e.code];
    if (pan !== undefined) onInput({ kind: "pan", dx: pan[0], dz: pan[1] });
    else if (e.key === "+" || e.key === "=") onInput({ kind: "zoom", delta: -120 });
    else if (e.key === "-") onInput({ kind: "zoom", delta: 120 });
    else return;
    e.preventDefault();
  };
  element.addEventListener("pointerdown", down);
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", up);
  element.addEventListener("pointercancel", up);
  element.addEventListener("wheel", wheel, { passive: false });
  element.addEventListener("keydown", key);
  return () => {
    element.removeEventListener("pointerdown", down);
    element.removeEventListener("pointermove", move);
    element.removeEventListener("pointerup", up);
    element.removeEventListener("pointercancel", up);
    element.removeEventListener("wheel", wheel);
    element.removeEventListener("keydown", key);
  };
}
