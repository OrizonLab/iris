import { ajouterJoursCivils, dateSeuleEnJourCivil } from '../../commun/dates';
import { formatMontantFacture } from '../factures/metier';
import { type ContratPourEcheancier, type LignePourEcheancier, calculerEcheancier, finEngagement } from './echeancier';
import { DESIGNATION_MAX, type EcheanceFigee, centimesDe, ecartConcordance, eurosDe, jourFr, lendemain, messageEcartConcordance, texteQuantiteLigne } from './facturationCalcul';
import { dateReconduction } from './reconduction';
import { detailJournalLocationMateriel } from './locationMateriel';

// Engagement restant d'une résiliation notée avec la facturation jusqu'au terme (lot K-3a-3a ; issue #995). Fonctions pures,
// sans base, que engagementRestant.ts et resiliation.ts appliquent aux données lues sous verrou. Montants en centimes entiers.
//
// Réponses de Nelson du 23-12-2026 : « Une facture unique à la date d'effet » (06:48:04 UTC ; conséquence affichée : « Iris émet
// une seule facture « engagement restant à courir du ... au ... », au prix gelé et aux taux des lignes, comme le recommande l'avis
// comptable ») et « Aussi pendant une reconduction » (06:48:12 UTC ; « Le terme est la fin de la période, d'engagement ou
// reconduite, qui contient la date d'effet »). Avis de l'expert-comptable sur le cadrage (23-12-2026), réserves RC-1 à RC-4 :
// - terme : fin de l'engagement si la date d'effet E y tombe ; sinon veille de la reconduction qui suit la période reconduite
//   contenant E (reconduction tacite et durée de reconduction renseignées) ; E égale au terme : rien à facturer, refus ;
// - montant (RC-2) : échéancier recalculé avec la borne B (le terme) au lieu de E, prix gelé (aucune augmentation posée par
//   l'aperçu ni par la création), remise du contrat au même taux (réponse de Nelson du 23-12-2026, « Oui, au même taux » ; B7
//   du contrôle du cadrage). Pour chaque ligne et chaque période qui coupe ]E ; B] :
//   a) échéance figée dont la fin dépasse E (période facturée en entier avant la résiliation) : rien ici ; la part au-delà de B
//      se crédite par l'avoir de résiliation (dû recalculé jusqu'à B) ;
//   b) échéance figée dont la fin est E (période de l'effet raccourcie) : dû jusqu'à B moins le montant figé, après le contrôle
//      de concordance ;
//   c) aucune échéance : la période de l'effet doit être facturée d'abord (option c1, recommandée par l'avis) ; une période
//      postérieure compte pour son dû jusqu'à B ;
//   d) somme par ligne des montants arrondis période par période ; somme négative ou nulle : rien à facturer pour cette ligne
//      (montant brut gardé au registre) ; toutes nulles : aucune facture, la clôture passe ;
//   e) registre par ligne : premier jour non facturé après E, fin (min(fin de la ligne ; B)), net, base, remise, brut.
// - Un brouillon d'échéance qui couvre un jour après E se refuse à l'émission (lot K-3a-2a, inchangé) : il s'abandonne avant la
//   facture de l'engagement restant (choix par défaut, à confirmer), qui le compterait sinon deux fois.

export class EngagementRestantRefuse extends Error {
  constructor(public statut: number, message: string) { super(message); }
}
const refuser = (statut: number, message: string): never => { throw new EngagementRestantRefuse(statut, message); };
const jour = (valeur: Date | string) => dateSeuleEnJourCivil(valeur);

// Textes des refus du terme (choix par défaut, à confirmer).
export const REFUS_TERME_SANS_ENGAGEMENT = 'Le contrat n’a pas de durée d’engagement : rien ne reste dû jusqu’à un terme. Notez la résiliation sans la facturation jusqu’au terme.';
export const REFUS_TERME_SANS_RECONDUCTION = 'La date d’effet suit la fin de l’engagement d’un contrat sans reconduction tacite : il n’y a pas de terme à facturer.';
export const REFUS_TERME_DUREE_RECONDUCTION = 'La durée de reconduction du contrat n’est pas renseignée : le terme de la période reconduite ne se calcule pas. Renseignez-la avant de noter la résiliation.';
export const REFUS_TERME_HORS_LIMITES = 'Le terme de la période reconduite qui contient la date d’effet tombe au-delà de l’année 9999.';
export const refusTermeEgalEffet = (terme: string) => `La date d’effet est le terme de l’engagement (${jourFr(terme)}) : il ne reste rien à facturer jusqu’au terme. Notez la résiliation sans la facturation jusqu’au terme.`;
// Correction de la date d'effet (lot K-3a-4, N4 du contrôle du cadrage) : les options du contrat et le choix jusqu'au terme ne
// changent plus tant qu'une résiliation est notée ; les consignes de la saisie seraient impossibles.
export const REFUS_TERME_DUREE_RECONDUCTION_CORRECTION = 'La date d’effet corrigée tombe dans une période reconduite dont la durée n’est pas renseignée : le terme ne se calcule pas, et les options du contrat ne changent plus tant qu’une résiliation est notée. La correction n’est pas enregistrée.';
export const refusTermeEgalEffetCorrection = (terme: string) => `La date d’effet corrigée est le terme de l’engagement (${jourFr(terme)}) : il ne resterait rien à facturer jusqu’au terme, alors que la facturation jusqu’au terme est notée. La correction n’est pas enregistrée.`;

// Terme de l'engagement restant pour une date d'effet : `reconduite` vrai si c'est la fin d'une période reconduite.
export function termeEngagementRestant(
  contrat: { dateDebut: Date | string; dureeEngagementMois: number | null; reconductionTacite: boolean | null; dureeReconductionMois: number | null },
  effet: string,
  moment: 'saisie' | 'correction' = 'saisie',
): { terme: string; reconduite: boolean } {
  const egal = moment === 'correction' ? refusTermeEgalEffetCorrection : refusTermeEgalEffet;
  const debut = jour(contrat.dateDebut);
  const finEng = finEngagement(debut, contrat.dureeEngagementMois);
  if (!finEng || !contrat.dureeEngagementMois) return refuser(409, REFUS_TERME_SANS_ENGAGEMENT);
  if (effet <= finEng) {
    if (effet === finEng) return refuser(400, egal(finEng));
    return { terme: finEng, reconduite: false };
  }
  if (contrat.reconductionTacite !== true) return refuser(409, REFUS_TERME_SANS_RECONDUCTION);
  if (!contrat.dureeReconductionMois) return refuser(409, moment === 'correction' ? REFUS_TERME_DUREE_RECONDUCTION_CORRECTION : REFUS_TERME_DUREE_RECONDUCTION);
  // Période reconduite k : du jour de la k-ième reconduction à la veille de la suivante.
  for (let k = 1; k <= 12_000; k += 1) {
    const suivante = dateReconduction(debut, contrat.dureeEngagementMois, contrat.dureeReconductionMois, k + 1);
    if (!suivante) return refuser(409, REFUS_TERME_HORS_LIMITES);
    const fin = ajouterJoursCivils(suivante, -1);
    if (fin >= effet) {
      if (fin === effet) return refuser(400, egal(fin));
      return { terme: fin, reconduite: true };
    }
  }
  return refuser(409, REFUS_TERME_HORS_LIMITES);
}

// Avertissement de la saisie (RC-1 c de l'avis, texte proposé, repris tel quel) ; la partie de la reconduction seulement si le
// terme est celui d'une période reconduite. Iris ne lit pas le contrat : la personne qui saisit atteste la clause.
export function avertissementJusquAuTerme(terme: string, reconduite: boolean): string {
  return `Engagement restant facturé jusqu’au ${jourFr(terme)} par une facture unique, à partir de la date d’effet. À n’utiliser que si le contrat signé prévoit, en cas de résiliation anticipée par le client, le paiement des sommes restant dues jusqu’au terme${reconduite ? ' et, pendant une reconduction, des périodes de reconduction d’une durée déterminée' : ''}.`;
}
// V-K3a3-2 de l'avis (lignes d'article, livraison de biens) : avertissement à la saisie, la facture suit la ligne.
export const AVERTISSEMENT_JUSQU_AU_TERME_ARTICLE = 'Le contrat porte une ligne d’article (livraison de biens) : la facturation jusqu’au terme d’un bien jamais livré reste à confirmer par le cabinet comptable de la société. La facture de l’engagement restant suit le taux de TVA, la nature et la catégorie de chaque ligne.';

export type FigeeEngagement = EcheanceFigee & { statutFacture: string };
export type PartEngagement = { periodeDebut: string; debut: string; fin: string; netHt: number; baseHt: number; remiseHt: number; deduitHt: number };
export type LigneEngagementRestant = {
  ligneId: string; ordre: number; designation: string; tauxTva: number;
  debut: string; fin: string;
  montantBaseHt: number; remiseHt: number; montantBrutHt: number; montantHt: number;
  aFacturer: boolean;
  parts: PartEngagement[];
};
export type EngagementRestant = {
  effet: string; terme: string;
  lignes: LigneEngagementRestant[];
  // Période couverte de la facture : du plus petit début au plus grand fin des lignes à facturer ; null s'il n'y en a aucune.
  periodeDebut: string | null; periodeFin: string | null;
  totalHt: number;
};
export type EntreeEngagementRestant = {
  contrat: ContratPourEcheancier;
  lignes: LignePourEcheancier[];
  effet: string;
  terme: string;
  aujourdhui: string;
  figees: FigeeEngagement[];
  moment: 'creation' | 'emission' | 'lecture';
};

export const refusBrouillonAuDelaEffet = (periodeDebut: string, effet: string) => `Le brouillon de la période commençant le ${jourFr(periodeDebut)} couvre des jours après la date d’effet de la résiliation (${jourFr(effet)}) : abandonnez-le avant de facturer l’engagement restant, qui couvre ces jours.`;
export const refusPeriodeEffetNonFacturee = (designation: string, periodeDebut: string) => `La période commençant le ${jourFr(periodeDebut)} n’est pas encore facturée (ligne « ${designation} ») : créez d’abord la facture de cette échéance, raccourcie à la date d’effet, puis celle de l’engagement restant.`;

// Échéancier, à la borne donnée en guise de date d'effet (la fin de facturation du contrat).
const echeancierA = (entree: EntreeEngagementRestant, borne: string) =>
  calculerEcheancier({ ...entree.contrat, resiliationEffetLe: borne }, entree.lignes, entree.aujourdhui);

export function calculerEngagementRestant(entree: EntreeEngagementRestant): EngagementRestant {
  const { effet, terme, figees } = entree;
  const avecEffet = echeancierA(entree, effet);
  const avecTerme = echeancierA(entree, terme);
  // Concordance des échéances figées jusqu'à E, comme à la création d'une facture d'échéance (refus avec son texte, RC-2 b).
  const ecart = ecartConcordance(avecEffet.periodes, figees, effet);
  if (ecart) return refuser(409, messageEcartConcordance(ecart, entree.moment));
  const brouillon = figees.filter((f) => f.statutFacture === 'BROUILLON' && f.fin > effet).sort((a, b) => (a.periodeDebut < b.periodeDebut ? -1 : 1))[0];
  if (brouillon) return refuser(409, refusBrouillonAuDelaEffet(brouillon.periodeDebut, effet));
  const cleDe = (ligneId: string, periodeDebut: string) => `${ligneId}|${periodeDebut}`;
  const figeeDe = new Map(figees.map((f) => [cleDe(f.contratRecurrentLigneId, f.periodeDebut), f]));
  const avecEffetDe = new Map(avecEffet.periodes.flatMap((p) => p.lignes.map((l) => [cleDe(l.ligneId, p.debut), l] as const)));
  type Cumul = { ligneId: string; ordre: number; designation: string; tauxTva: number; debut: string; fin: string; net: bigint; base: bigint; remise: bigint; parts: PartEngagement[] };
  const cumuls = new Map<string, Cumul>();
  for (const periode of avecTerme.periodes) {
    for (const l of periode.lignes) {
      if (l.fin <= effet) continue;
      const figee = figeeDe.get(cleDe(l.ligneId, periode.debut));
      let net = centimesDe(l.montantHt);
      let base = centimesDe(l.montantBaseHt);
      let remise = centimesDe(l.remiseHt);
      let debut = l.debut;
      let deduit = 0n;
      if (figee) {
        // a) Période facturée en entier avant la résiliation : gardée telle quelle.
        if (figee.fin > effet) continue;
        // b) Période de l'effet facturée raccourcie à E : dû jusqu'à B moins le montant figé.
        net -= centimesDe(figee.montantHt);
        base -= centimesDe(figee.montantBaseHt);
        remise -= centimesDe(figee.remiseHt);
        deduit = centimesDe(figee.montantHt);
        debut = lendemain(effet);
      } else if (avecEffetDe.has(cleDe(l.ligneId, periode.debut))) {
        // c) Période de l'effet non facturée : sa facture d'échéance vient d'abord (option c1).
        return refuser(409, refusPeriodeEffetNonFacturee(l.designation, periode.debut));
      }
      const cumul = cumuls.get(l.ligneId) ?? { ligneId: l.ligneId, ordre: l.ordre, designation: l.designation, tauxTva: l.tauxTva, debut, fin: l.fin, net: 0n, base: 0n, remise: 0n, parts: [] };
      cumul.net += net; cumul.base += base; cumul.remise += remise;
      if (debut < cumul.debut) cumul.debut = debut;
      if (l.fin > cumul.fin) cumul.fin = l.fin;
      cumul.parts.push({ periodeDebut: periode.debut, debut, fin: l.fin, netHt: eurosDe(net), baseHt: eurosDe(base), remiseHt: eurosDe(remise), deduitHt: eurosDe(deduit) });
      cumuls.set(l.ligneId, cumul);
    }
  }
  const lignes: LigneEngagementRestant[] = [...cumuls.values()].sort((a, b) => a.ordre - b.ordre).map((c) => ({
    ligneId: c.ligneId, ordre: c.ordre, designation: c.designation, tauxTva: c.tauxTva, debut: c.debut, fin: c.fin,
    montantBaseHt: eurosDe(c.base), remiseHt: eurosDe(c.remise), montantBrutHt: eurosDe(c.net), montantHt: eurosDe(c.net > 0n ? c.net : 0n),
    aFacturer: c.net > 0n, parts: c.parts,
  }));
  const aFacturer = lignes.filter((l) => l.aFacturer);
  return {
    effet, terme, lignes,
    periodeDebut: aFacturer.length ? aFacturer.map((l) => l.debut).reduce((a, b) => (b < a ? b : a)) : null,
    periodeFin: aFacturer.length ? aFacturer.map((l) => l.fin).reduce((a, b) => (b > a ? b : a)) : null,
    totalHt: eurosDe(aFacturer.reduce((s, l) => s + centimesDe(l.montantHt), 0n)),
  };
}

// Désignation de la ligne de facture (§ 7 de l'avis, texte décidé complété) : « <désignation>[ (<quantité> <unité>)] : sommes
// dues au titre de la période d'engagement restant à courir du JJ-MM-AAAA au JJ-MM-AAAA (résiliation anticipée au JJ-MM-AAAA) ».
// Au-delà de 500 caractères, la parenthèse finale part d'abord, puis la désignation recopiée se tronque (« … »).
export function designationLigneEngagementRestant(ligne: { designation: string; quantite: unknown; unite: string | null }, debut: string, fin: string, effet: string): string {
  const quantite = texteQuantiteLigne(ligne);
  const corps = ` : sommes dues au titre de la période d’engagement restant à courir du ${jourFr(debut)} au ${jourFr(fin)}`;
  const cause = ` (résiliation anticipée au ${jourFr(effet)})`;
  const complete = `${ligne.designation}${quantite}${corps}${cause}`;
  if ([...complete].length <= DESIGNATION_MAX) return complete;
  const sansCause = `${ligne.designation}${quantite}${corps}`;
  if ([...sansCause].length <= DESIGNATION_MAX) return sansCause;
  const place = DESIGNATION_MAX - [...`${quantite}${corps}`].length - 1;
  return `${[...ligne.designation].slice(0, Math.max(place, 0)).join('')}…${quantite}${corps}`;
}

// Mention de la facture (§ 7 de l'avis, recommandée ; sans la phrase de la période gardée, facultative, N-2 : choix par défaut,
// à confirmer). Copiée à la création du brouillon, figée.
export function mentionEngagementRestant(contrat: { libelle: string }, demande: string, effet: string, terme: string): string {
  return `Résiliation anticipée du contrat ${contrat.libelle} par le client, reçue le ${jourFr(demande)}, avec effet au ${jourFr(effet)} (dernier jour du service). Sommes restant dues jusqu’au terme de l’engagement, le ${jourFr(terme)}, en application du contrat.`;
}

// Trace au journal de la facture (RC-2 d : montant brut d'une ligne sans rien à facturer gardé) ; location de matériel en
// propre signalée (lot K-6c).
export function traceEngagementRestant(contrat: { libelle: string; locationMateriel?: boolean }, calcul: EngagementRestant): string {
  const parLigne = calcul.lignes.map((l) => (l.aFacturer
    ? `« ${l.designation} » du ${jourFr(l.debut)} au ${jourFr(l.fin)} : ${formatMontantFacture(l.montantHt)} HT`
    : `« ${l.designation} » : montant brut ${formatMontantFacture(l.montantBrutHt)} HT, rien à facturer pour cette ligne`));
  return [`Origine CONTRAT_RECURRENT, contrat ${contrat.libelle}, engagement restant jusqu’au terme (${jourFr(calcul.terme)}), résiliation au ${jourFr(calcul.effet)}${detailJournalLocationMateriel(contrat.locationMateriel === true)}`, ...parLigne].join(' ; ');
}
