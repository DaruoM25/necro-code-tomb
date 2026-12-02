// The exorcism ritual of a tombstone card: request, lock, spectral feedback.
import { t } from "./i18n.js";

/** @typedef {import("./api.js").ExorciseOutcome} ExorciseOutcome */
/** @typedef {(filePath: string) => Promise<ExorciseOutcome>} Exorcist */

/**
 * Final "exorcised" look of a card: spectral class, locked button, branch name.
 * @param {HTMLElement} card
 * @param {HTMLButtonElement | null} button
 * @param {{ branch: string, specDir: string }} result
 */
export function markExorcised(card, button, result) {
  card.classList.remove("stele--failed");
  card.classList.add("stele--exorcised");
  if (button !== null) {
    button.disabled = true;
    button.textContent = t("ritual.done");
  }
  const status = card.querySelector(".stele__status");
  if (status !== null) status.textContent = t("ritual.branch", { branch: result.branch, spec: result.specDir });
}

/**
 * Runs the ritual for one card. The button stays locked while the request runs,
 * and for good after a success (the branch now exists).
 * @param {HTMLElement} card
 * @param {HTMLButtonElement} button
 * @param {Exorcist} exorcise
 * @returns {Promise<ExorciseOutcome>}
 */
export async function runRitual(card, button, exorcise) {
  const filePath = card.dataset["path"] ?? "";
  const status = card.querySelector(".stele__status");
  card.classList.remove("stele--failed");
  card.setAttribute("aria-busy", "true");
  button.disabled = true;
  button.textContent = t("ritual.running");

  const outcome = await exorcise(filePath);
  card.removeAttribute("aria-busy");
  if (outcome.ok) {
    markExorcised(card, button, outcome);
  } else {
    card.classList.add("stele--failed");
    button.disabled = false;
    button.textContent = t("ritual.retry");
    if (status !== null) status.textContent = t("ritual.failed", { code: outcome.code, message: outcome.message });
  }
  return outcome;
}

/**
 * Delegates clicks on `[data-action="exorcise"]` buttons inside `grid`.
 * @param {HTMLElement} grid
 * @param {Exorcist} exorcise
 * @param {(outcome: ExorciseOutcome) => void} [onDone]
 */
export function attachExorcism(grid, exorcise, onDone) {
  grid.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest('button[data-action="exorcise"]');
    const card = button?.closest("article.stele");
    if (!(button instanceof HTMLButtonElement) || !(card instanceof HTMLElement) || button.disabled) return;
    void runRitual(card, button, exorcise).then((outcome) => onDone?.(outcome));
  });
}
