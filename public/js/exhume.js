// "Exhume a project" modal: sends a Git URL or a local path to the daemon (POST /api/audit)
// and hands the audited project back to the dashboard.
import { onLanguageChange, t, translate } from "./i18n.js";
import { required } from "./view.js";

/** @typedef {import("./projects.js").AuditOutcome} AuditOutcome */
/** @typedef {Extract<AuditOutcome, { ok: true }>} AuditSuccess */
/** @typedef {import("./i18n.js").Message} Message */

/**
 * @typedef {object} ExhumeOptions
 * @property {boolean} enabled false when the daemon is offline (the audit runs on the daemon)
 * @property {(source: string) => Promise<AuditOutcome>} audit
 * @property {(result: AuditSuccess) => void} onExhumed
 */

/**
 * @param {Document} doc
 * @param {ExhumeOptions} options
 * @returns {{ open: () => void, close: () => void }}
 */
export function wireExhume(doc, options) {
  const openButton = /** @type {HTMLButtonElement} */ (required(doc, "#exhume-open"));
  const dialog = required(doc, "#exhume-dialog");
  const form = required(doc, "#exhume-form");
  const input = /** @type {HTMLInputElement} */ (required(doc, "#exhume-source"));
  const submit = /** @type {HTMLButtonElement} */ (required(doc, "#exhume-submit"));
  const cancel = /** @type {HTMLButtonElement} */ (required(doc, "#exhume-cancel"));
  const status = required(doc, "#exhume-status");
  /** @type {Message | null} */
  let message = null;
  let busy = false;

  /** @param {Message | null} next */
  const say = (next) => {
    message = next;
    status.textContent = next === null ? "" : translate(next);
  };
  const labelOpen = () => (openButton.title = options.enabled ? "" : t("exhume.offline"));
  openButton.disabled = !options.enabled;
  labelOpen();
  onLanguageChange(() => {
    labelOpen();
    say(message);
  });

  /** @param {boolean} value */
  const setBusy = (value) => {
    busy = value;
    input.disabled = value;
    submit.disabled = value;
    dialog.setAttribute("aria-busy", String(value));
  };
  const close = () => {
    if (busy) return;
    dialog.hidden = true;
    say(null);
    openButton.focus();
  };
  const open = () => {
    if (!options.enabled) return;
    dialog.hidden = false;
    input.focus();
  };

  openButton.addEventListener("click", open);
  cancel.addEventListener("click", close);
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const source = input.value.trim();
    if (busy || source === "") return;
    setBusy(true);
    say({ key: "exhume.progress" });
    void options.audit(source).then((outcome) => {
      setBusy(false);
      if (!outcome.ok) {
        say({ key: "exhume.failed", params: { message: outcome.message } });
        return;
      }
      input.value = "";
      close();
      options.onExhumed(outcome);
    });
  });
  return { open, close };
}
