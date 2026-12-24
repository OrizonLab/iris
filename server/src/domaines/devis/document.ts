import { baseHtDuTaux, tauxUtilises, tvaDuTaux } from '../../commun/montants';
import { jourCivilEntreprise } from '../../commun/dates';
import { formatMontantFacture } from '../factures/metier';
import { ligneColonnes, ouvrirDocumentPdf, replierTexte, type IdentiteImprimee } from '../documents/gabarit';
import { mentionTempsPasse } from './tempsPasse';
import { LIBELLES_PERIODICITE_ABONNEMENT, LIBELLES_TERME_ABONNEMENT, prixAbonnementDevis } from './abonnementCalcul';

// PDF du devis (lot 6a-2), sur le modèle commun du lot 6a-1. L'appelant fournit l'identité et le
// client à imprimer : les copies prises à la signature pour un devis signé, les données
// actuelles pour un devis qui ne l'est pas encore. Le prix d'achat prévu n'est jamais imprimé.
export type DevisImprime = {
  numero: string; version: number; objet: string; statut: string; createdAt: Date;
  totalHt: unknown; totalTva: unknown; totalTtc: unknown; acompteExige: boolean; tauxAcompte: unknown;
  auTempsPasse: boolean; pasTempsPasseMinutes: number | null; tempsMinimumMinutes: number | null;
  lignes: { designation: string; reference: string | null; unite: string | null; quantite: unknown; prixUnitaireHt: unknown; tauxTva: unknown; totalHt: unknown; tempsPasse: boolean; tarifTempsPasse: string | null }[];
  signature: { signataire: string; signeLe: Date; empreinte: string } | null;
  // Abonnement porté par le devis (lot K-5a-1), absent ou null sans abonnement.
  abonnement?: AbonnementImprime | null;
};
export type AbonnementImprime = {
  periodiciteFacturationMois: number; terme: string; dureeEngagementMois: number | null; reconductionTacite: boolean | null; dureeReconductionMois: number | null;
  preavisMois: number; tauxRemise: unknown; tauxAugmentation: unknown; dateDebutPrevue: Date | null;
  lignes: { designation: string; reference: string | null; unite: string | null; quantite: unknown; prixUnitaireHt: unknown; prixPeriodeHt: unknown; tauxTva: unknown }[];
};

const nombre = (valeur: unknown, decimales: number) => Number(valeur).toLocaleString('fr-FR', { maximumFractionDigits: decimales });
const mois = (n: number) => `${n} mois`;

// Conditions de l'abonnement, une phrase chacune (lot K-5a-1 ; réponse de Nelson du 24-12-2026, « Tout sur le devis, signé ») :
// ce que la conversion recopiera sur le contrat. Elles décrivent les règles d'Iris pour un abonnement (périodes
// incomplètes au prorata des jours, message de Nelson du 05-12-2026 ; augmentation au 1er janvier, après douze mois au
// moins, sur le prix en cours, au centime le plus proche, réponses du 21-12-2026) ; aucune n'est une mention légale.
export function conditionsAbonnementImprimees(abonnement: AbonnementImprime): string[] {
  const conditions = [`Facturation ${LIBELLES_PERIODICITE_ABONNEMENT[abonnement.periodiciteFacturationMois] ?? mois(abonnement.periodiciteFacturationMois)}, ${LIBELLES_TERME_ABONNEMENT[abonnement.terme] ?? abonnement.terme}.`];
  if (abonnement.dateDebutPrevue) conditions.push(`Date de début prévue : ${abonnement.dateDebutPrevue.toISOString().slice(0, 10).split('-').reverse().join('-')}.`);
  if (abonnement.dureeEngagementMois === null) conditions.push('Sans engagement de durée.');
  else {
    conditions.push(`Engagement : ${mois(abonnement.dureeEngagementMois)} à compter de la date de début de l’abonnement.`);
    conditions.push(abonnement.reconductionTacite && abonnement.dureeReconductionMois !== null
      ? `Reconduction tacite : par périodes de ${mois(abonnement.dureeReconductionMois)}.`
      : 'Pas de reconduction tacite.');
  }
  conditions.push(abonnement.preavisMois === 0 ? 'Préavis de résiliation : aucun.' : `Préavis de résiliation : ${mois(abonnement.preavisMois)}.`);
  if (abonnement.tauxRemise !== null && abonnement.tauxRemise !== undefined && Number(abonnement.tauxRemise) > 0) {
    conditions.push(`Remise pour paiement d’avance : ${nombre(abonnement.tauxRemise, 2)} %, comprise dans le prix d’une période.`);
  }
  conditions.push(Number(abonnement.tauxAugmentation) > 0
    ? `Augmentation annuelle : ${nombre(abonnement.tauxAugmentation, 2)} % du prix en cours, au 1er janvier, après douze mois d’abonnement au moins, au centime le plus proche.`
    : 'Augmentation annuelle : aucune.');
  conditions.push('Une période incomplète, la première ou la dernière, est facturée au prorata de ses jours.');
  return conditions;
}

export async function rendreDocumentDevisPdf({ devis, identite, client, fuseau }: {
  devis: DevisImprime;
  identite: IdentiteImprimee;
  client: { raisonSociale: string; adresse: string | null };
  fuseau: string;
}): Promise<Buffer> {
  const document = ouvrirDocumentPdf({ titre: `Devis ${devis.numero} version ${devis.version}`, identite });
  const { pdf, ligne, couleur } = document;
  const jour = (instant: Date) => jourCivilEntreprise(instant, fuseau).split('-').reverse().join('-');
  const colonnes = (...cellules: string[]) => ligneColonnes(cellules, [33, 12, 16, 8, 16]);

  pdf.fillColor(couleur);
  ligne(`DEVIS ${devis.numero}`, { taille: 18 });
  pdf.fillColor('#000000');
  ligne(`Version ${devis.version} · établi le ${jour(devis.createdAt)}`, { taille: 10 });
  // Comme pour une facture annulée : un devis annulé imprimé sans le dire passerait pour une offre valable.
  if (devis.statut === 'ANNULE') { pdf.fillColor('#b91c1c'); ligne('DEVIS ANNULÉ — cette offre n’est plus valable.', { taille: 12 }); pdf.fillColor('#000000'); }
  else if (devis.statut === 'REFUSE') ligne('Devis refusé.', { taille: 10 });
  pdf.moveDown();
  ligne('Client', { taille: 11 });
  ligne(client.raisonSociale, { taille: 12 });
  if (client.adresse) ligne(client.adresse, { taille: 9 });
  pdf.moveDown();
  ligne(`Objet : ${devis.objet}`, { taille: 11 });
  pdf.moveDown();
  // Devis qui porte un abonnement (lot K-5a-1 ; réponse « Non, total et acompte à part ») : ses prix uniques ont leur titre et
  // leurs totaux nommés comme tels, pour que leur total ne se lise pas comme le prix complet (avis de l'expert-comptable avant
  // le code, R-K5-3) ; un devis d'abonnement seul n'imprime pas de tableau de prix uniques. Sans abonnement, rien ne change.
  const abonnement = devis.abonnement ?? null;
  const prixUniques = abonnement ? ' des prix uniques' : '';
  if (!abonnement || devis.lignes.length) {
    if (abonnement) ligne('Prix uniques', { taille: 12 });
    pdf.font('Courier');
    ligne(colonnes('Désignation', 'Qté', 'PU HT', 'TVA', 'Total HT'), { taille: 9 });
    for (const item of devis.lignes) {
      const [premiere, ...suite] = replierTexte(item.designation, 31);
      const quantite = `${nombre(item.quantite, 3)}${item.unite ? ` ${item.unite}` : ''}`;
      ligne(colonnes(premiere, quantite, formatMontantFacture(item.prixUnitaireHt), `${nombre(item.tauxTva, 3)} %`, formatMontantFacture(item.totalHt)), { taille: 9 });
      for (const reste of suite) ligne(reste, { taille: 9 });
      // Seule sur sa ligne, la référence peut occuper toute la largeur du tableau.
      if (item.reference) for (const reste of replierTexte(`Réf. ${item.reference}`, 85)) ligne(reste, { taille: 9 });
    }
    pdf.font('Helvetica');
    pdf.moveDown();
    // Ventilation recalculée depuis les lignes, avec l'arrondi qui a donné la TVA du devis :
    // sur la base HT cumulée de chaque taux.
    const lignesTaxables = devis.lignes.map((item) => ({ tauxTva: Number(item.tauxTva), totalHt: Number(item.totalHt) }));
    ligne(`Total HT${prixUniques} : ${formatMontantFacture(devis.totalHt)}`, { taille: 10, align: 'right' });
    for (const taux of tauxUtilises(lignesTaxables).sort((a, b) => a - b)) {
      ligne(`TVA ${nombre(taux, 3)} % sur ${formatMontantFacture(baseHtDuTaux(lignesTaxables, taux))} : ${formatMontantFacture(tvaDuTaux(lignesTaxables, taux))}`, { taille: 10, align: 'right' });
    }
    ligne(`TVA totale${prixUniques} : ${formatMontantFacture(devis.totalTva)}`, { taille: 10, align: 'right' });
    ligne(`Total TTC${prixUniques} : ${formatMontantFacture(devis.totalTtc)}`, { taille: 13, align: 'right' });
  }
  // Devis au temps passé (décision de Nelson du 25-10-2026, « Ligne minimum comptée », et lot « facture
  // au temps passé ») : la mention tirée des données figées du devis (sa ligne au temps passé, son pas et
  // son minimum), la même qu'à l'écran (./tempsPasse.ts).
  const mention = mentionTempsPasse(devis);
  if (mention) {
    pdf.moveDown();
    ligne(mention, { taille: 10 });
  }
  if (devis.acompteExige && devis.tauxAcompte !== null && devis.tauxAcompte !== undefined) {
    pdf.moveDown();
    ligne(`Acompte demandé : ${nombre(devis.tauxAcompte, 2)} %${abonnement ? ' du total TTC des prix uniques, hors abonnement' : ''}`, { taille: 10 });
  }
  if (abonnement) imprimerAbonnement(document, abonnement, colonnes);
  pdf.moveDown();
  if (devis.signature) {
    ligne('Bon pour accord', { taille: 11 });
    ligne(`Accepté par ${devis.signature.signataire} le ${jour(devis.signature.signeLe)}.`, { taille: 10 });
    ligne(`Empreinte du contenu signé (SHA-256) : ${devis.signature.empreinte}`, { taille: 7 });
  } else if (devis.statut !== 'ANNULE' && devis.statut !== 'REFUSE') {
    // Cadre laissé au client : il tient sur la page, sinon il passe à la suivante avec son titre.
    const hauteurCadre = 70;
    if (pdf.y + 40 + hauteurCadre > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
    ligne('Bon pour accord', { taille: 11 });
    ligne('Date, nom et signature du client :', { taille: 9 });
    const haut = pdf.y + 4;
    pdf.rect(pdf.page.margins.left, haut, 240, hauteurCadre).lineWidth(0.75).strokeColor('#6b7280').stroke();
    pdf.x = pdf.page.margins.left;
    pdf.y = haut + hauteurCadre + 6;
  }
  return document.terminer();
}

// Bloc de l'abonnement (lot K-5a-1) : ses lignes au prix mensuel, le total d'un mois au prix de base, celui d'une période
// entière (remise ou prix de période saisi compris), chacun avec sa TVA par taux, puis ses conditions. Totaux de la règle
// d'une facture d'échéance (./abonnementCalcul.ts ; avis de l'expert-comptable avant le code, R-K5-2).
function imprimerAbonnement(document: ReturnType<typeof ouvrirDocumentPdf>, abonnement: AbonnementImprime, colonnes: (...cellules: string[]) => string) {
  const { pdf, ligne } = document;
  const prix = prixAbonnementDevis(abonnement);
  const periodicite = abonnement.periodiciteFacturationMois;
  pdf.moveDown();
  ligne('Abonnement', { taille: 12 });
  pdf.font('Courier');
  ligne(colonnes('Désignation', 'Qté', 'Prix/mois HT', 'TVA', 'Mois HT'), { taille: 9 });
  for (const item of prix.lignes) {
    const [premiere, ...suite] = replierTexte(item.designation, 31);
    const quantite = `${nombre(item.quantite, 3)}${item.unite ? ` ${item.unite}` : ''}`;
    ligne(colonnes(premiere, quantite, formatMontantFacture(item.prixUnitaireHt), `${nombre(item.tauxTva, 3)} %`, formatMontantFacture(item.prixMensuelBase)), { taille: 9 });
    for (const reste of suite) ligne(reste, { taille: 9 });
    if (item.reference) for (const reste of replierTexte(`Réf. ${item.reference}`, 85)) ligne(reste, { taille: 9 });
    if (periodicite > 1) ligne(`  Période de ${mois(periodicite)} : ${formatMontantFacture(item.prixPeriode)} HT`, { taille: 9 });
  }
  pdf.font('Helvetica');
  pdf.moveDown();
  const totaux = (titre: string, montants: { totalHt: number; totalTva: number; totalTtc: number }, lignesTaxables: { tauxTva: number; totalHt: number }[]) => {
    ligne(`${titre} HT : ${formatMontantFacture(montants.totalHt)}`, { taille: 10, align: 'right' });
    for (const taux of tauxUtilises(lignesTaxables).sort((a, b) => a - b)) {
      ligne(`TVA ${nombre(taux, 3)} % sur ${formatMontantFacture(baseHtDuTaux(lignesTaxables, taux))} : ${formatMontantFacture(tvaDuTaux(lignesTaxables, taux))}`, { taille: 10, align: 'right' });
    }
    ligne(`${titre} TTC : ${formatMontantFacture(montants.totalTtc)}`, { taille: 11, align: 'right' });
  };
  totaux('Total d’un mois au prix de base', prix.mensuel, prix.lignes.map((item) => ({ tauxTva: Number(item.tauxTva), totalHt: item.prixMensuelBase })));
  if (periodicite > 1) {
    pdf.moveDown(0.5);
    totaux(`Total d’une période de ${mois(periodicite)}`, prix.periode, prix.lignes.map((item) => ({ tauxTva: Number(item.tauxTva), totalHt: item.prixPeriode })));
  }
  pdf.moveDown();
  for (const condition of conditionsAbonnementImprimees(abonnement)) ligne(condition, { taille: 10 });
}
