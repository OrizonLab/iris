// Commercial du devis (lot (i), sous-lot I-1c ; réponses de Nelson du 27-12-2026 à I-1c, « Oui, obligatoire pour signer »,
// et à Q-I-13, « Le commercial, lui-même seulement » ; issue #1080). Le serveur applique les mêmes règles
// (server/src/domaines/devis/commercial.ts) : cet écran ne fait que proposer les choix permis.

export type CompteCommercial = { id: string; name: string };

// Seul le type de compte « commercial » est limité à lui-même ; un administrateur « aussi commercial » choisit comme
// l'administration.
export function limiteALuiMeme(role: string | undefined | null): boolean {
  return role === 'COMMERCIAL';
}

// Commercial proposé d'office sur un nouveau devis : le commercial qui le crée, sinon aucun.
export function commercialParDefaut(role: string | undefined | null, utilisateurId: string | undefined | null): string {
  return limiteALuiMeme(role) && utilisateurId ? utilisateurId : '';
}

// Un commercial ne change pas le commercial qu'un autre compte a choisi : le champ est alors en lecture seule.
export function commercialVerrouille(role: string | undefined | null, utilisateurId: string | undefined | null, actuelId: string): boolean {
  return limiteALuiMeme(role) && actuelId !== '' && actuelId !== utilisateurId;
}

// Options du sélecteur : un commercial ne se voit proposer que lui-même ; les autres comptes, tous les commerciaux actifs.
// Le commercial déjà choisi reste affiché même s'il n'est plus dans la liste (désactivé depuis), pour ne pas l'effacer
// sans le dire.
export function optionsCommercialDevis(
  role: string | undefined | null, utilisateur: CompteCommercial | null | undefined, commerciaux: CompteCommercial[], actuel: CompteCommercial | null,
): CompteCommercial[] {
  const base = limiteALuiMeme(role) ? commerciaux.filter((c) => c.id === utilisateur?.id) : commerciaux;
  const options = limiteALuiMeme(role) && utilisateur && !base.some((c) => c.id === utilisateur.id) ? [...base, utilisateur] : [...base];
  if (actuel && !options.some((c) => c.id === actuel.id)) options.push(actuel);
  return options;
}

export const AIDE_COMMERCIAL_DEVIS = 'Le commercial de l’affaire est repris au chantier à la conversion. Un commercial ne choisit que lui-même.';
export const MENTION_COMMERCIAL_VERROUILLE = 'Choisi par un autre compte : seuls l’administration, la direction, le comptable et les assistantes le changent.';
export const LIBELLE_SANS_COMMERCIAL = 'Aucun commercial';
// Périmètre des devis d'un commercial (réponse de Nelson du 28-12-2026, « Non, ses devis et ceux sans commercial » ; #1080) :
// sur le devis d'un autre commercial (commercialVerrouille), l'écran ne propose au compte commercial que PDF, Dupliquer et
// Historique des statuts, avec cette mention (choix par défaut, à confirmer). Le serveur refuse les autres actions (403).
export const MENTION_DEVIS_AUTRE_COMMERCIAL = 'Devis d’un autre commercial : lecture seule.';
