// Commissions sur contrats récurrents d'un relevé (lot (i), sous-lot I-4b-1 ; cadrage d'I-4, version 2, #1080, commentaire
// 8185095911) : forme des lignes rendues par le serveur (GET /api/commissions, /api/commissions/mes-commissions) et textes. Aucun
// montant ne se calcule ici : base, montant mensuel et commission sont lus tels que le serveur les rend, au centime.
import { jourFrancais } from './dateFormatting';
import { fmtEuroCentime, fmtPourcentage } from './formats';

export type ModeContrat = 'DEVELOPPE' | 'PRISE_COMMANDE';
export type MotifContratSansMontant = 'SIGNATURE_A_SAISIR' | 'LOYER_A_SAISIR' | 'SANS_PLAN' | 'APRES_FIN_CONTRAT' | 'SANS_ENGAGEMENT';
type ContratDeLigne = {
  contratId: string; libelle: string; type: 'ABONNEMENT' | 'LOCATION'; client: { id: string; nom: string }; jourSignature: string | null; jourDebut: string;
};
export type DetailBaseContrat = {
  periodiciteMois: number; dureeEngagementMois: number | null; tauxRemise: number | null;
  lignes: Array<{ designation: string; quantite: number; prixPeriode: number }>;
  prixPeriode: number; periodes: number | null; base: number | null; montantMensuel: number | null;
};
export type LigneContrat = ContratDeLigne & {
  version: { id: string; dateEffet: string; plan: { id: string; nom: string } }; mode: ModeContrat; valeur: number; detail: DetailBaseContrat; commission: number;
};
export type LigneContratSansMontant = ContratDeLigne & {
  version: { id: string; dateEffet: string; plan: { id: string; nom: string } } | null; motif: MotifContratSansMontant; levable: boolean;
};

// Nombre lisible à quatre décimales au plus (périodes, mois) : « 4,3333 », « 1,5 ».
const nombreLisible = (n: number): string => n.toLocaleString('fr-FR', { maximumFractionDigits: 4 });
const signature = (l: ContratDeLigne): string => (l.jourSignature ? jourFrancais(l.jourSignature) : '');

// Textes de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080, commentaire 8185077143, § 5), repris mot pour mot, les
// crochets remplis par l'écran (R-I4-6) : T19 (ligne en développé, et sa variante de la location financée), T20 (ligne à la prise
// de commande, pour les deux types, faute de variante), T21 sans « aucun commercial sur le contrat » (cadrage v2, § 4 : la règle 8
// refuse d'ajouter un commercial après l'arrêté), T22, T25.
export function texteLigneContrat(l: LigneContrat): string {
  const d = l.detail;
  if (l.mode === 'DEVELOPPE') {
    const taux = fmtPourcentage(l.valeur, 2);
    if (l.type === 'LOCATION') {
      return `Location financée ${l.libelle}, signée le ${signature(l)} : ${taux} de ${fmtEuroCentime(d.base ?? 0)} ; base : loyer HT de ${fmtEuroCentime(d.prixPeriode)} × ${nombreLisible(d.periodes ?? 0)} loyers (durée de ${d.dureeEngagementMois} mois), loyers payés au financeur.`;
    }
    return `Contrat ${l.libelle}, signé le ${signature(l)} : ${taux} de ${fmtEuroCentime(d.base ?? 0)} ; base : ${fmtEuroCentime(d.prixPeriode)} par période de ${d.periodiciteMois} mois × ${nombreLisible(d.periodes ?? 0)} périodes (engagement de ${d.dureeEngagementMois} mois).`;
  }
  return `Contrat ${l.libelle}, signé le ${signature(l)} : ${nombreLisible(l.valeur / 100)} mois × ${fmtEuroCentime(d.montantMensuel ?? 0)} par mois (${fmtEuroCentime(d.prixPeriode)} pour ${d.periodiciteMois} mois).`;
}

const MOTIFS_T21: Partial<Record<MotifContratSansMontant, string>> = { SIGNATURE_A_SAISIR: 'date de signature à saisir', LOYER_A_SAISIR: 'loyer HT à saisir' };
const MOTIFS_T22: Partial<Record<MotifContratSansMontant, string>> = {
  SANS_PLAN: 'aucun plan en vigueur à la signature', APRES_FIN_CONTRAT: 'commercial parti avant la signature', SANS_ENGAGEMENT: 'contrat sans engagement, mode en développé',
};
export function texteContratSansMontant(l: Pick<LigneContratSansMontant, 'motif'>): string {
  const levable = MOTIFS_T21[l.motif];
  if (levable) return `Commission non calculée : ${levable}. Elle sera comptée au premier mois ouvert après la saisie.`;
  return `Aucune commission : ${MOTIFS_T22[l.motif] ?? ''}.`;
}
export const TEXTE_ARRONDI_CONTRATS = 'Une commission de contrat est arrondie au centime, contrat par contrat, puis ajoutée au montant dû du mois.';

// Libellés de l'écran (choix d'affichage par défaut, à confirmer).
export const LIBELLES_TYPE_CONTRAT: Record<ContratDeLigne['type'], string> = { ABONNEMENT: 'Abonnement', LOCATION: 'Location financée' };
// Détail de la base d'un abonnement (règle 15 du cadrage : prix de la période, remise) : lignes retenues, prix de la période de chacune.
export const texteLignesRetenues = (l: LigneContrat): string =>
  `Lignes en vigueur au début du contrat (${jourFrancais(l.jourDebut)}) : ${l.detail.lignes.length
    ? l.detail.lignes.map((g) => `${g.designation} (quantité ${nombreLisible(g.quantite)}) : ${fmtEuroCentime(g.prixPeriode)}`).join(' ; ')
    : 'aucune'}${l.detail.tauxRemise ? ` ; taux de remise du contrat : ${fmtPourcentage(l.detail.tauxRemise, 2)}` : ''}.`;
