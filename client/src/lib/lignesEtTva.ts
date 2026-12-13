// Unité et cas de TVA à 0 % des lignes d'une pièce (lot FE-2b-2 ; cadrage, § 2.2 à 2.4). Logique d'affichage du panneau
// « Lignes et TVA », du nouveau brouillon et de l'avoir partiel, sans import de api.ts, testable sous tsx --test.
// Sur un brouillon, l'unité et le cas se modifient (PATCH /api/factures/:id/lignes/:ligneId) ; sur toute autre pièce, le
// panneau lit les copies figées à l'émission (server/src/domaines/factures/lignesTva.ts), jamais les réglages du jour.
import { nombreFr } from './apercuAvoir';
import { libelleCategorie } from './categoriesTva';

export type LigneTva = {
  id: string; ordre?: number; designation: string; quantite: number | string; tauxTva: number | string;
  // Nature de la ligne (PRESTATION ou ARTICLE), d'où la proposition de catégorie d'opération (lot FE-2c-2).
  nature?: string | null;
  unite: string | null; uniteCode?: string | null; casTvaZeroId?: string | null;
  tvaCategorie?: string | null; tvaMotifCode?: string | null; tvaMotifTexte?: string | null; tvaMention?: string | null;
};

// Absences (même règle que identiteEmission.ts) : « Non renseignée » pour l'unité, la catégorie et la mention ; « Non
// renseigné » pour le code d'unité, le code VATEX, le cas et le motif ; « Sans objet » pour le code VATEX et le motif d'un
// cas de catégorie Z, qui n'en a pas (BR-Z-10).
export const ABSENTE = 'Non renseignée';
export const ABSENT = 'Non renseigné';
export const SANS_OBJET = 'Sans objet';
const CATEGORIE_SANS_MOTIF = 'Z';

export const AIDE_UN_CAS_PAR_FACTURE = 'Une facture porte au plus un cas de TVA à 0 % : pour changer de cas, retirez d’abord le cas des autres lignes.';
export const PHRASE_BROUILLON = 'Unité et cas de TVA à 0 % modifiables tant que la pièce est un brouillon ; ils sont copiés à l’émission.';
export const PHRASE_COPIES = 'Données copiées à l’émission : une modification ultérieure des réglages ne les change pas.';
export const CAS_LISTE_INDISPONIBLE = 'Liste des cas de TVA à 0 % indisponible : actualisez avant de choisir un cas.';

const renseigne = (valeur: string | null | undefined): valeur is string => typeof valeur === 'string' && valeur.trim() !== '';

export const estBrouillon = (piece: { statut: string }) => piece.statut === 'BROUILLON';

// Taux lu comme l'écran l'envoie (virgule admise) : une saisie illisible ne vaut pas 0.
export function aZero(taux: number | string | null | undefined): boolean {
  if (typeof taux === 'number') return taux === 0;
  if (typeof taux !== 'string') return false;
  return nombreFr(taux) === 0;
}

// Correctif FE-2b Q2 A (réponse de Nelson du 13-12-2026, « Q2:A ») : le serveur refuse l'émission d'une facture dont les
// lignes à 0 % mêlent lignes avec et sans cas (REFUS_MELANGE_CAS), mais pas le PATCH d'une ligne, pour corriger ligne à ligne.
// Copie de lignesAZeroMelees (server/src/domaines/factures/lignesTva.ts), sur les lignes enregistrées ; le panneau d'un
// brouillon mêlé affiche SIGNAL_MELANGE_CAS en permanence (MQ-2, choix d'affichage par défaut, à confirmer).
export const SIGNAL_MELANGE_CAS = 'L’émission sera refusée : choisissez le même cas sur chacune des lignes à 0 %.';
export function lignesAZeroMelees(lignes: readonly Pick<LigneTva, 'tauxTva' | 'casTvaZeroId'>[]): boolean {
  const zero = lignes.filter((l) => aZero(l.tauxTva));
  return zero.some((l) => (l.casTvaZeroId ?? null) !== null) && zero.some((l) => (l.casTvaZeroId ?? null) === null);
}

// Motif d'une ligne copiée : son texte, sinon « Code VATEX » suivi du code ; « Sans objet » pour un cas Z.
export function motifLisible(ligne: Pick<LigneTva, 'tvaCategorie' | 'tvaMotifCode' | 'tvaMotifTexte'>): string {
  if (ligne.tvaCategorie === CATEGORIE_SANS_MOTIF) return SANS_OBJET;
  if (renseigne(ligne.tvaMotifTexte)) return ligne.tvaMotifTexte;
  if (renseigne(ligne.tvaMotifCode)) return `Code VATEX ${ligne.tvaMotifCode}`;
  return ABSENT;
}

// Copies d'une ligne d'une pièce qui n'est pas un brouillon : unité et code d'unité pour toutes les lignes ; catégorie,
// code VATEX, motif et mention pour les seules lignes à 0 % (MB-9 : une ligne à 5,5, 10 ou 20 % n'a pas de catégorie
// enregistrée, l'afficher « Non renseignée » ferait croire à un manque).
export function copiesLigne(ligne: LigneTva): { libelle: string; valeur: string }[] {
  const copies = [
    { libelle: 'Unité', valeur: renseigne(ligne.unite) ? ligne.unite : ABSENTE },
    { libelle: 'Code d’unité', valeur: renseigne(ligne.uniteCode) ? ligne.uniteCode : ABSENT },
  ];
  if (!aZero(ligne.tauxTva)) return copies;
  const categorie = renseigne(ligne.tvaCategorie) ? ligne.tvaCategorie : null;
  const codeVatex = categorie === CATEGORIE_SANS_MOTIF ? SANS_OBJET : renseigne(ligne.tvaMotifCode) ? ligne.tvaMotifCode : ABSENT;
  return [
    ...copies,
    { libelle: 'Catégorie de TVA', valeur: categorie ? libelleCategorie(categorie) : ABSENTE },
    { libelle: 'Code VATEX', valeur: codeVatex },
    { libelle: 'Motif', valeur: motifLisible(ligne) },
    { libelle: 'Mention', valeur: renseigne(ligne.tvaMention) ? ligne.tvaMention : ABSENTE },
  ];
}

// Corps du PATCH d'une ligne de brouillon : les seuls champs changés ; un texte vide après nettoyage vaut null. null si rien
// ne change (le serveur refuserait une ligne inchangée).
export function changementsLigne(
  avant: { unite: string | null; casTvaZeroId: string | null },
  saisie: { unite: string; casTvaZeroId: string },
): { unite?: string | null; casTvaZeroId?: string | null } | null {
  const unite = saisie.unite.trim() || null;
  const casTvaZeroId = saisie.casTvaZeroId.trim() || null;
  const changements: { unite?: string | null; casTvaZeroId?: string | null } = {};
  if (unite !== (avant.unite ?? null)) changements.unite = unite;
  if (casTvaZeroId !== (avant.casTvaZeroId ?? null)) changements.casTvaZeroId = casTvaZeroId;
  return Object.keys(changements).length ? changements : null;
}

// Unité et cas d'une ligne du nouveau brouillon (POST /api/factures) : vides → null ; le cas n'est envoyé que sur une ligne
// à 0 % (le serveur refuserait sinon, REFUS_CAS_TAUX).
export function uniteEtCasEnvoyes(ligne: { unite?: string; casTvaZeroId?: string; tauxTva: string }): { unite: string | null; casTvaZeroId: string | null } {
  const unite = (ligne.unite ?? '').trim() || null;
  const cas = (ligne.casTvaZeroId ?? '').trim() || null;
  return { unite, casTvaZeroId: aZero(ligne.tauxTva) ? cas : null };
}

// Nouveau taux d'une ligne saisie : le cas choisi est vidé quand la TVA ne vaut plus 0.
export function ligneAvecTaux<L extends { tauxTva: string; casTvaZeroId?: string }>(ligne: L, taux: string): L {
  return aZero(taux) ? { ...ligne, tauxTva: taux } : { ...ligne, tauxTva: taux, casTvaZeroId: '' };
}

// Phrase de l'avoir partiel sur le cas repris de la facture, calculée comme le serveur (lignesTva.ts, lignesAvoir : toutes
// les lignes à 0 % portent le même cas non nul) : null si la facture n'a aucune ligne à 0 %.
export function phraseCasRepris(lignes: LigneTva[]): string | null {
  const zero = lignes.filter((ligne) => aZero(ligne.tauxTva));
  if (!zero.length) return null;
  const premier = zero[0];
  const repris = renseigne(premier.casTvaZeroId) && zero.every((ligne) => ligne.casTvaZeroId === premier.casTvaZeroId);
  if (!repris) return `Cas de TVA à 0 % : ${ABSENT}.`;
  const categorie = renseigne(premier.tvaCategorie) ? libelleCategorie(premier.tvaCategorie) : ABSENTE;
  const mention = renseigne(premier.tvaMention) ? premier.tvaMention : ABSENTE;
  return `Une ligne à 0 % reprend le cas de TVA à 0 % de la facture : ${categorie} — ${mention}.`;
}
