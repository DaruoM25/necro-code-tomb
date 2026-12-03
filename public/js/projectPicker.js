// Header project selector: the live project first, then every audited project of the registry.
import { onLanguageChange, t } from "./i18n.js";
import { INTERNAL_ID } from "./projects.js";
import { required } from "./view.js";

/** @typedef {import("./projects.js").ProjectEntry} ProjectEntry */

/**
 * @typedef {object} ProjectPicker
 * @property {(projects: readonly ProjectEntry[], selectedId: string) => void} set rebuilds the options
 * @property {(id: string) => void} select changes the selection without notifying
 * @property {() => string} selected
 */

/**
 * @param {ParentNode} root
 * @param {(id: string) => void} onSelect called with INTERNAL_ID or an audited project id
 * @returns {ProjectPicker}
 */
export function wireProjectPicker(root, onSelect) {
  const node = required(root, "#project-select");
  if (!(node instanceof HTMLSelectElement)) throw new Error("#project-select must be a <select>");
  const select = node;
  /** @type {readonly ProjectEntry[]} */
  let projects = [];

  const render = (current = select.value || INTERNAL_ID) => {
    const doc = select.ownerDocument;
    const internal = Object.assign(doc.createElement("option"), { value: INTERNAL_ID, textContent: t("project.internal") });
    const audited = projects
      .filter((project) => project.id !== INTERNAL_ID)
      .map((project) => Object.assign(doc.createElement("option"), { value: project.id, textContent: t("project.option", { name: project.name, score: project.score }) }));
    select.replaceChildren(internal, ...audited);
    select.value = [INTERNAL_ID, ...projects.map((p) => p.id)].includes(current) ? current : INTERNAL_ID;
    select.hidden = audited.length === 0;
  };

  select.addEventListener("change", () => onSelect(select.value));
  onLanguageChange(() => render());
  render();
  return {
    set(list, selectedId) {
      projects = list;
      render(selectedId);
    },
    select(id) {
      select.value = id;
    },
    selected: () => select.value,
  };
}
