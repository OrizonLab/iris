import { fmtMontantDocument } from './formats';
import { jourDe, type LigneCreditee } from './contratsRecurrents';

// ---------------------------------------------------------------------------
// Avoir de la part d'une période facturée au-delà de la date d'effet d'une résiliation (lot K-3a-2b ; « La lister jusqu'à son
// avoir », réponse de Nelson du 22-12-2026). Le serveur calcule tout (server/src/domaines/contratsRecurrents/
// avoirResiliationCalcul.ts : facturé moins dû recalculé, TVA par différence du reste de la facture) ; l'écran n'additionne
// rien. Textes : choix par défaut, à confirmer ; avertissement des avoirs déjà émis repris de l'avis de l'expert-comptable sur
// le cadrage (QA, options (c) et (d) : aucun avoir déduit sans être désigné).
// ---------------------------------------------------------------------------
export type AvoirAnterieurApercu = { id: string; numero: string | null; dateEmission: string; totalHt: number; totalTva: number; totalTtc: number };
export type ApercuAvoirResiliation = {
  factureId: string; numeroFacture: string | null; statutFacture: string; effetLe: string;
  echeances: { echeanceId: string; designation: string; periodeDebut: string; debut: string; fin: string; montantHt: number; duHt: number; creditBrutHt: number; crediteHt: number }[];
  avoirsAnterieurs: AvoirAnterieurApercu[]; avoirsDesignes: string[];
  lignes: { ordre: number; designation: string; nature: string; quantite: number; prixUnitaireHt: number; tauxTva: number; totalHt: number }[];
  ventilationTva: { tauxTva: number; totalHt: number; totalTva: number; totalTtc: number }[];
  totalHt: number; totalTva: number; totalTtc: number; sansAvoir: boolean; resteDuAvant: number; resteDuApres: number;
};

export const LIBELLE_BOUTON_AVOIR_RESILIATION = 'Créditer la part après la date d’effet';
export const aPartirDuLisible = (jour: string) => `Avoir de la part après la date d’effet possible à partir du ${jourDe(jour)}.`;

// Reste dû de la facture après l'avoir : négatif, un trop-perçu à rembourser au client.
export function resteApresLisible(reste: number): string {
  if (reste < 0) return `Trop-perçu à rembourser au client après l’avoir : ${fmtMontantDocument(-reste)}.`;
  if (reste === 0) return 'La facture est soldée après l’avoir.';
  return `Reste dû sur la facture après l’avoir : ${fmtMontantDocument(reste)}.`;
}

// Avertissement des avoirs déjà émis sur la facture (QA de l'avis de l'expert-comptable sur le cadrage).
export function avertissementAvoirsAnterieurs(avoirs: AvoirAnterieurApercu[]): string {
  if (!avoirs.length) return '';
  const noms = avoirs.map((a) => `n° ${a.numero ?? '—'}`).join(', ');
  return avoirs.length === 1
    ? `Cette facture porte déjà l’avoir ${noms} : s’il crédite déjà la part après la date d’effet, désignez-le ; sinon, il reste acquis au client.`
    : `Cette facture porte déjà les avoirs ${noms} : désignez ceux qui créditent déjà la part après la date d’effet ; les autres restent acquis au client.`;
}

// Mention d'une ligne figée de l'échéancier dont la part après la date d'effet est créditée.
export function mentionCreditee(c: LigneCreditee): string {
  if (!c.avecAvoir) return `part après le ${jourDe(c.effetLe)} notée créditée sans avoir`;
  return `part après le ${jourDe(c.effetLe)} créditée par ${c.avoirNumero ? `l’avoir n° ${c.avoirNumero}` : 'un avoir'} (${fmtMontantDocument(c.montantCrediteHt)} HT)`;
}

// Message après l'émission : numéro et TTC de l'avoir, ou crédit noté sans avoir.
export function messageApresAvoir(r: { avoir: { numero: string | null; totalTtc: number } | null; sansAvoir: boolean }): string {
  if (r.sansAvoir || !r.avoir) return 'Rien n’était à créditer : la part après la date d’effet est notée créditée, sans avoir.';
  return `Avoir n° ${r.avoir.numero ?? '—'} émis : ${fmtMontantDocument(r.avoir.totalTtc)} TTC. Il se retrouve dans Factures.`;
}
