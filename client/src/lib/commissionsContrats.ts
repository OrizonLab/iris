// Commissions sur contrats récurrents d'un relevé (lot (i), sous-lots I-4b-1 et I-4b-2a ; cadrage d'I-4, version 2, #1080,
// commentaire 8185095911) : forme des lignes rendues par le serveur (GET /api/commissions, /api/commissions/mes-commissions) et
// textes. Aucun montant ne se calcule ici : base, montant mensuel et commission sont lus tels que le serveur les rend, au centime.
// moisOrigine (I-4b-2a) : mois de commission d'un contrat tardif, signé dans un mois déjà arrêté. Contrat remplacé (I-4b-2b) :
// detail.remplacement et alerteRemplacement (lib/remplacementContrat.ts).
import { jourFrancais } from './dateFormatting';
import { fmtEuroCentime, fmtPourcentage } from './formats';
import { LIBELLES_TYPE } from './contratsRecurrents';
import type { AlerteRemplacement, DetailRemplacement } from './remplacementContrat';

export type ModeContrat = 'DEVELOPPE' | 'PRISE_COMMANDE';
export type MotifContratSansMontant = 'SIGNATURE_A_SAISIR' | 'LOYER_A_SAISIR' | 'SANS_PLAN' | 'APRES_FIN_CONTRAT' | 'SANS_ENGAGEMENT' | 'RETRACTATION';
type ContratDeLigne = {
  contratId: string; libelle: string; type: 'ABONNEMENT' | 'LOCATION'; client: { id: string; nom: string }; jourSignature: string | null; jourDebut: string;
  moisOrigine?: string | null;
};
export type DetailBaseContrat = {
  periodiciteMois: number; dureeEngagementMois: number | null; tauxRemise: number | null;
  lignes: Array<{ designation: string; quantite: number; prixPeriode: number }>;
  prixPeriode: number; periodes: number | null; base: number | null; montantMensuel: number | null;
  remplacement?: DetailRemplacement;
};
export type LigneContrat = ContratDeLigne & {
  version: { id: string; dateEffet: string; plan: { id: string; nom: string } }; mode: ModeContrat; valeur: number; detail: DetailBaseContrat; commission: number;
  alerteRemplacement?: AlerteRemplacement | null;
};
export type LigneContratSansMontant = ContratDeLigne & {
  version: { id: string; dateEffet: string; plan: { id: string; nom: string } } | null; motif: MotifContratSansMontant; levable: boolean;
};

// Nombre lisible à quatre décimales au plus (périodes, mois) : « 4,3333 », « 1,5 ».
const nombreLisible = (n: number): string => n.toLocaleString('fr-FR', { maximumFractionDigits: 4 });
const signature = (l: ContratDeLigne): string => (l.jourSignature ? jourFrancais(l.jourSignature) : '');
const moisLisible = (cle: string): string => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;

// Textes de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080, commentaire 8185077143, § 5), repris mot pour mot, les
// crochets remplis par l'écran (R-I4-6) : T19 (ligne en développé, et sa variante de la location financée), T20 (ligne à la prise
// de commande d'un abonnement), T22, T25. De l'avis sur #1134 : T21 corrigé (R-1134-2 ; sans « aucun commercial sur le contrat »,
// cadrage v2, § 4), T20 b (location financée à la prise de commande, recommandation 1), motif de la rétractation listée
// (recommandation 2) et détail des lignes retenues (R-1134-2).
export function texteLigneContrat(l: LigneContrat): string {
  const d = l.detail;
  if (l.mode === 'DEVELOPPE') {
    const taux = fmtPourcentage(l.valeur, 2);
    if (l.type === 'LOCATION') {
      return `Location financée ${l.libelle}, signée le ${signature(l)} : ${taux} de ${fmtEuroCentime(d.base ?? 0)} ; base : loyer HT de ${fmtEuroCentime(d.prixPeriode)} × ${nombreLisible(d.periodes ?? 0)} loyers (durée de ${d.dureeEngagementMois} mois), loyers payés au financeur.`;
    }
    return `Contrat ${l.libelle}, signé le ${signature(l)} : ${taux} de ${fmtEuroCentime(d.base ?? 0)} ; base : ${fmtEuroCentime(d.prixPeriode)} par période de ${d.periodiciteMois} mois × ${nombreLisible(d.periodes ?? 0)} périodes (engagement de ${d.dureeEngagementMois} mois).`;
  }
  if (l.type === 'LOCATION') {
    return `Location financée ${l.libelle}, signée le ${signature(l)} : ${nombreLisible(l.valeur / 100)} mois × ${fmtEuroCentime(d.montantMensuel ?? 0)} par mois (loyer HT de ${fmtEuroCentime(d.prixPeriode)} pour ${d.periodiciteMois} mois), loyers payés au financeur.`;
  }
  return `Contrat ${l.libelle}, signé le ${signature(l)} : ${nombreLisible(l.valeur / 100)} mois × ${fmtEuroCentime(d.montantMensuel ?? 0)} par mois (${fmtEuroCentime(d.prixPeriode)} pour ${d.periodiciteMois} mois).`;
}

const MOTIFS_T21: Partial<Record<MotifContratSansMontant, string>> = { SIGNATURE_A_SAISIR: 'date de signature à saisir', LOYER_A_SAISIR: 'loyer HT à saisir' };
const MOTIFS_T22: Partial<Record<MotifContratSansMontant, string>> = {
  SANS_PLAN: 'aucun plan en vigueur à la signature', APRES_FIN_CONTRAT: 'commercial parti avant la signature', SANS_ENGAGEMENT: 'contrat sans engagement, mode en développé',
  RETRACTATION: 'rétractation du client, selon le plan',
};
export function texteContratSansMontant(l: Pick<LigneContratSansMontant, 'motif'>): string {
  const levable = MOTIFS_T21[l.motif];
  if (levable) return `Commission non calculée : ${levable}. Elle sera comptée après la saisie, dans le mois de commission de la signature s’il est encore ouvert, sinon au premier mois ouvert.`;
  return `Aucune commission : ${MOTIFS_T22[l.motif] ?? ''}.`;
}
export const TEXTE_ARRONDI_CONTRATS = 'Une commission de contrat est arrondie au centime, contrat par contrat, puis ajoutée au montant dû du mois.';

// Textes de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080, commentaire 8185077143, § 5), mot pour mot (I-4b-2a) :
// T23 (contrat tardif, compté au mois du relevé) et T24 (ligne figée, sous les contrats comptés d'un relevé arrêté).
export const texteContratTardif = (l: LigneContrat, mois: string): string =>
  `Contrat tardif : signé le ${signature(l)}, dans le mois ${moisLisible(l.moisOrigine ?? '')} déjà arrêté ; compté au mois ${moisLisible(mois)}, selon la version du plan du jour de signature, hors barème.`;
export const TEXTE_CONTRAT_FIGE = 'Figée à l’arrêté : ni une résiliation ni une modification du contrat ne la changent ensuite. Une erreur se corrige par une régularisation motivée.';

// Libellés des types : ceux du registre des contrats (N6 du contrôle de cohérence de #1134).
export const LIBELLES_TYPE_CONTRAT: Record<ContratDeLigne['type'], string> = LIBELLES_TYPE;
// Détail de la base d'un abonnement (règle 15 du cadrage : prix de la période, remise) : lignes retenues et prix de la période de
// chacune, puis la remise du contrat s'il en porte une ; textes de R-1134-2, mot pour mot.
export function texteLignesRetenues(l: LigneContrat): string {
  const debut = jourFrancais(l.jourDebut);
  if (!l.detail.lignes.length) return `Lignes en vigueur au début du contrat (${debut}) : aucune ; la base est nulle. Vérifiez la date de début des lignes.`;
  const lignes = l.detail.lignes.map((g) => `${g.designation} (quantité ${nombreLisible(g.quantite)}) : ${fmtEuroCentime(g.prixPeriode)}`).join(' ; ');
  const remise = l.detail.tauxRemise ? ` Remise du contrat de ${fmtPourcentage(l.detail.tauxRemise, 2)} comprise dans ces prix, sauf dans un prix de période saisi à la main.` : '';
  return `Lignes en vigueur au début du contrat (${debut}), au prix de la période affiché sur le contrat : ${lignes}.${remise}`;
}
