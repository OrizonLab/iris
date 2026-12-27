// Libellés des statuts d'un devis, partagés par l'écran Devis et le journal de son cycle de vie (lot « Journal du cycle de
// vie d'un devis », choix par défaut, à confirmer) : un écran n'affiche jamais le code brut (« ENVOYE », « EN_ATTENTE_ACOMPTE »),
// comme pour les statuts d'un chantier (./statutsChantier.ts). Un code inconnu est rendu tel quel, plutôt que masqué.
export const LIBELLES_STATUT_DEVIS: Record<string, string> = {
  BROUILLON: 'Brouillon',
  ENVOYE: 'Envoyé',
  ACCEPTE: 'Accepté',
  EN_ATTENTE_ACOMPTE: 'En attente d’acompte',
  REFUSE: 'Refusé',
  ANNULE: 'Annulé',
};

// `Object.hasOwn` : une clé héritée (« toString », « constructor ») n'est pas un libellé, et le code est rendu tel quel.
export const libelleStatutDevis = (statut: string) => (Object.hasOwn(LIBELLES_STATUT_DEVIS, statut) ? LIBELLES_STATUT_DEVIS[statut] : statut);

// Entrée du journal du cycle de vie (GET /api/devis/:id/journal-saisies) : statut avant et après, motif d'une annulation.
export type EntreeJournalDevis = { id: string; action: string; auteurNom: string; createdAt: string; avant?: unknown; apres?: unknown; motif?: string | null };

const statutDe = (valeur: unknown) => {
  const statut = (valeur as { statut?: unknown } | null | undefined)?.statut;
  return typeof statut === 'string' ? statut : '';
};

// « Brouillon → Envoyé » ; un statut absent ou illisible est rendu « — ».
export function changementStatutDevis(e: Pick<EntreeJournalDevis, 'avant' | 'apres'>): string {
  const lire = (valeur: unknown) => { const statut = statutDe(valeur); return statut ? libelleStatutDevis(statut) : '—'; };
  return `${lire(e.avant)} → ${lire(e.apres)}`;
}

// Changement du commercial du devis (sous-lot I-1c, action CHANGEMENT_COMMERCIAL) : « Commercial : Aucun commercial → Jeanne
// Martin », les noms étant ceux de l'acte.
const nomCommercialDe = (valeur: unknown) => {
  const nom = (valeur as { commercialNom?: unknown } | null | undefined)?.commercialNom;
  return typeof nom === 'string' && nom ? nom : 'Aucun commercial';
};
export function changementJournalDevis(e: Pick<EntreeJournalDevis, 'action' | 'avant' | 'apres'>): string {
  if (e.action === 'CHANGEMENT_COMMERCIAL') return `Commercial : ${nomCommercialDe(e.avant)} → ${nomCommercialDe(e.apres)}`;
  return changementStatutDevis(e);
}
