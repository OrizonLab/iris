// Téléchargement d'un fichier reçu du serveur (#307) : lien temporaire sur une URL de l'objet, puis révocation
// différée. Révoquer l'URL aussitôt après le clic peut annuler le téléchargement selon le navigateur ; avant le clic, Chromium
// l'annule (#301, mutant X02 ; #307).
// Délai : constante technique, et non règle de société (règle permanente 1 sans objet) ; 60 s laissent au navigateur
// le temps de lire l'objet (FileSaver.js en prend 40). Choix par défaut, à confirmer.
export const DELAI_REVOCATION_URL_MS = 60_000;

export function telechargerFichier(blob: Blob, nomFichier: string, attendre: (rappel: () => void, ms: number) => unknown = setTimeout): void {
  const url = URL.createObjectURL(blob);
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nomFichier;
  lien.click();
  attendre(() => URL.revokeObjectURL(url), DELAI_REVOCATION_URL_MS);
}
