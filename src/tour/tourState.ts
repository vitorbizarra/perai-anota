// Whether the tour was already shown on this computer, so it opens by itself
// only on the first launch. Settings › About can start it again.

const STORAGE_KEY = "perai-anota.tour.seen";

export function tourSeen(): boolean {
  return localStorage.getItem(STORAGE_KEY) === "true";
}

export function markTourSeen(): void {
  localStorage.setItem(STORAGE_KEY, "true");
}
