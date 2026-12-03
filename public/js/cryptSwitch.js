// 2D/3D toggle: lazy loading of the Three.js crypt, without page reload.
import { onLanguageChange, t, translate } from "./i18n.js";
import { required } from "./view.js";

/** @typedef {typeof import("./3d/crypt.js")} CryptModule */
/** @typedef {import("./3d/crypt.js").CryptOptions} CryptOptions */
/** @typedef {import("./3d/crypt.js").CryptHandle} CryptHandle */
/** @typedef {() => Promise<CryptModule>} CryptLoader */
/** @typedef {import("./i18n.js").Message} Message */

/** Default loader: Three.js is only downloaded on the first switch to 3D. */
export const loadCryptModule = /** @type {CryptLoader} */ (() => import("./3d/crypt.js"));

/**
 * @typedef {object} CryptSwitch
 * @property {(path: string) => void} illuminate lights a tombstone if the crypt is mounted
 * @property {() => Promise<void>} settled resolves once a pending 3D mount is finished
 * @property {() => void} retry mounts the crypt now if the 3D view is already shown (data just arrived)
 * @property {() => void} reset disposes the crypt and rebuilds it from the current options (project switch)
 */

/**
 * @param {unknown} error
 * @returns {string}
 */
const reason = (error) => (error instanceof Error ? error.message : String(error));

/**
 * Wires the header toggle. `mountOptions` returns null while no state is loaded.
 * @param {ParentNode} root
 * @param {{ load: CryptLoader, mountOptions: () => CryptOptions | null }} options
 * @returns {CryptSwitch}
 */
export function wireViewToggle(root, options) {
  const toggle = required(root, "#view-toggle");
  const view2d = required(root, "#view-2d");
  const view3d = required(root, "#view-3d");
  const mount = required(root, "#crypt-3d-mount");
  /** @type {CryptHandle | null} */
  let crypt = null;
  /** @type {Promise<void>} */
  let pending = Promise.resolve();
  let failed = false;

  const in3d = () => toggle.getAttribute("aria-pressed") === "true";
  /** @type {Message | null} message currently shown in place of the crypt */
  let shown = null;

  /** @param {Message} message */
  const say = (message) => {
    shown = message;
    mount.replaceChildren(Object.assign(mount.ownerDocument.createElement("p"), { textContent: translate(message) }));
  };
  const labelToggle = () => (toggle.textContent = t(in3d() ? "view.to2d" : "view.to3d"));
  labelToggle();
  onLanguageChange(() => {
    labelToggle();
    if (crypt === null && shown !== null) say(shown);
  });

  const ensureCrypt = async () => {
    if (crypt !== null || failed) return;
    const mountOptions = options.mountOptions();
    if (mountOptions === null) {
      say({ key: "crypt.noData" });
      return;
    }
    say({ key: "crypt.loading" });
    try {
      const module = await options.load();
      crypt = module.mountCrypt(mount, mountOptions);
      shown = null;
    } catch (error) {
      failed = true;
      say({ key: "crypt.failed", params: { reason: reason(error) } });
    }
  };

  toggle.addEventListener("click", () => {
    const show3d = !in3d();
    toggle.setAttribute("aria-pressed", String(show3d));
    labelToggle();
    view2d.hidden = show3d;
    view3d.hidden = !show3d;
    if (!show3d) {
      crypt?.hide();
      return;
    }
    pending = pending.then(ensureCrypt).then(() => {
      if (in3d()) crypt?.show();
    });
  });

  return {
    reset() {
      pending = pending
        .then(() => {
          crypt?.dispose();
          crypt = null;
          return in3d() ? ensureCrypt() : undefined;
        })
        .then(() => {
          if (in3d()) crypt?.show();
        });
    },
    retry() {
      if (!in3d() || crypt !== null || failed) return;
      pending = pending.then(ensureCrypt).then(() => {
        if (in3d()) crypt?.show();
      });
    },
    illuminate: (path) => void crypt?.illuminate(path),
    settled: () => pending,
  };
}
