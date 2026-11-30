// The exorcism ritual of a tombstone card: request, lock, spectral feedback.

/** @typedef {import("./api.js").ExorciseOutcome} ExorciseOutcome */
/** @typedef {(filePath: string) => Promise<ExorciseOutcome>} Exorcist */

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
  button.textContent = "Rituel en cours…";

  const outcome = await exorcise(filePath);
  card.removeAttribute("aria-busy");
  if (outcome.ok) {
    card.classList.add("stele--exorcised");
    button.textContent = "Exorcisé";
    if (status !== null) status.textContent = `Branche créée : ${outcome.branch} (spec : ${outcome.specDir})`;
  } else {
    card.classList.add("stele--failed");
    button.disabled = false;
    button.textContent = "Réessayer";
    if (status !== null) status.textContent = `Échec ${outcome.code} : ${outcome.message}`;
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
