import { MOTIF_TVA_DEVIS } from './catalogueDevis';

// Règle de TVA du plan comptable (écran Plan comptable) : taux en nombre, compte TVA associé, version.
export type RegleTvaAffichee = { taux: number | string; compteId: string; updatedAt: string };

const FORME_TAUX = new RegExp(`^(?:${MOTIF_TVA_DEVIS})$`);

// Règle courante du taux saisi, cherchée par sa valeur (« 5,50 », « 5.5 » et « 5,5 » se valent ; N5 du contrôle de
// #739), lue comme le serveur (nombreDecimalNonNegatif : trois chiffres, deux décimales au plus, virgule ou point,
// même forme que les autres saisies de taux, MOTIF_TVA_DEVIS) ; une saisie illisible n'en a aucune. Le taux légal
// reste contrôlé par le serveur seul (#656, commun/tva.ts).
export function regleTvaDuTaux<R extends RegleTvaAffichee>(regles: readonly R[], saisi: string): R | undefined {
  const texte = saisi.trim();
  if (!FORME_TAUX.test(texte)) return undefined;
  const taux = Number(texte.replace(',', '.'));
  return regles.find(regle => Number(regle.taux) === taux);
}
