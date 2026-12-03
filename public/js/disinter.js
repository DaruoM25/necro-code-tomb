// "Disinter" button next to the project selector: removes an audited project from the Crypt.
// The internal project is the sanctum: the button is hidden while it is shown.
import { onLanguageChange, t } from "./i18n.js";
import { INTERNAL_ID } from "./projects.js";
import { required } from "./view.js";

/** @typedef {import("./projects.js").ProjectEntry} ProjectEntry */
/** @typedef {import("./i18n.js").Message} Message */

/**
 * @typedef {object} DisinterOptions
 * @property {() => boolean} enabled false when the daemon is offline (it owns the registry)
 * @property {(message: string) => boolean} confirm asks the user (window.confirm on the page)
 * @property {(id: string) => Promise<{ ok: true, projects: ProjectEntry[] } | { ok: false, code: string, message: string }>} remove
 * @property {(projects: ProjectEntry[], removedId: string) => void} onRemoved
 * @property {(message: Message) => void} onFailed
 */

/**
 * @param {Document} doc
 * @param {DisinterOptions} options
 * @returns {{ show: (project: ProjectEntry | null) => void }} `show(null)` = the internal project is displayed
 */
export function wireDisinter(doc, options) {
  const button = /** @type {HTMLButtonElement} */ (required(doc, "#disinter-project"));
  /** @type {ProjectEntry | null} */
  let current = null;
  let busy = false;

  const render = () => {
    button.hidden = current === null || current.id === INTERNAL_ID;
    button.disabled = busy || !options.enabled();
    button.title = options.enabled() ? "" : t("exhume.offline");
  };
  onLanguageChange(render);

  button.addEventListener("click", () => {
    const project = current;
    if (project === null || project.id === INTERNAL_ID || busy || !options.enabled()) return;
    if (!options.confirm(t("disinter.confirm", { name: project.name }))) return;
    busy = true;
    render();
    void options.remove(project.id).then((outcome) => {
      busy = false;
      render();
      if (outcome.ok) options.onRemoved(outcome.projects, project.id);
      else options.onFailed({ key: "disinter.failed", params: { name: project.name, message: outcome.message } });
    });
  });

  render();
  return {
    show(project) {
      current = project;
      render();
    },
  };
}
