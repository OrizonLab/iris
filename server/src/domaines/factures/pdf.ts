import { formatMontantFacture, formatDateFacture, ventilationFacture } from './metier';
import { ligneColonnes, ouvrirDocumentPdf, replierTexte, type IdentiteImprimee } from '../documents/gabarit';
import { LIBELLES_MOYEN_REGLEMENT } from '../reglements/metier';
import { comparerReperes } from '../reglements/lectureFacture';
import { jourFr, mentionRegularisationImprimee, sousLigneEcheance } from '../contratsRecurrents/facturationCalcul';
import { mentionRepliee, mentionSousLigne, placementMentionTvaZero, quantiteImprimee, tauxImprime } from './lignesTva';
import type { TotauxApresReduction } from './apresReduction';
import { adresseLivraisonImprimee, categorieImprimee, identiteClientImprimee, indemniteImprimee, lieuDesTravauxImprime, referenceAchatImprimee } from './enTete';
import { joindreFacturX } from './joindreFacturX';

// Règlements et avoirs d'une facture émise ou réglée, lus à l'impression (../reglements/lectureFacture.ts),
// montants déjà convertis en nombres ; null pour une autre pièce.
export type ReglementsImprimes = {
  parts: { id: string; montant: number; reglement: { dateReglement: Date; createdAt: Date; moyen: string; statut: string } }[];
  avoirs: { id: string; numero: string | null; dateEmission: Date; emisLe: Date | null; totalTtc: number }[];
  solde: { montantRegle: number; montantAvoirs: number; resteDu: number } | null;
} | null;

// Mention de statut d'une facture réglée (réponse de Nelson du 10-11-2026, « Facture réglée par avoir(s) ») :
// soldée par ses seuls avoirs (aucun paiement non contre-passé, comme « Soldée par avoir » à l'écran),
// « Facture réglée par avoir. » ou « par avoirs. » selon leur nombre (lecture retenue : accord au nombre) ;
// avec au moins un paiement, « Facture réglée. », comme avant.
function mentionReglee(reglements: ReglementsImprimes) {
  if (!reglements?.solde || reglements.solde.montantRegle !== 0 || !reglements.avoirs.length) return 'Facture réglée.';
  return reglements.avoirs.length === 1 ? 'Facture réglée par avoir.' : 'Facture réglée par avoirs.';
}

// Bloc « Règlements et avoirs » (réponses de Nelson du 10-11-2026 : « Dès qu'un avoir existe » et « Oui,
// paiements et avoirs » ; sans avoir, une facture payée en tout ou en partie le porte aussi, lecture retenue, à
// corriger par Nelson si besoin) : ses paiements non contre-passés, part affectée à cette facture seulement, sans
// le total du règlement ni sa référence (choix par défaut, le plus restrictif, à confirmer), et ses avoirs
// partiels émis, en TTC, dans l'ordre du panneau de l'écran ; puis le reste à payer ou le trop-perçu, rien
// s'il est nul (choix d'affichage par défaut, à confirmer). Aucune ligne : aucun bloc.
export function lignesReglementsImprimes(reglements: ReglementsImprimes): string[] {
  if (!reglements) return [];
  const paiements = reglements.parts.filter(part => part.reglement.statut === 'ENREGISTRE').map(part => ({
    repere: { date: new Date(part.reglement.dateReglement), instant: new Date(part.reglement.createdAt), id: part.id },
    texte: `Paiement du ${formatDateFacture(part.reglement.dateReglement)} (${LIBELLES_MOYEN_REGLEMENT[part.reglement.moyen] ?? part.reglement.moyen}) : ${formatMontantFacture(part.montant)}`,
  }));
  const avoirs = reglements.avoirs.map(avoir => ({
    repere: { date: new Date(avoir.dateEmission), instant: avoir.emisLe ? new Date(avoir.emisLe) : null, id: avoir.id },
    texte: `Avoir ${avoir.numero} du ${formatDateFacture(avoir.dateEmission)} : ${formatMontantFacture(avoir.totalTtc)}`,
  }));
  const lignes = [...paiements, ...avoirs].sort((a, b) => comparerReperes(a.repere, b.repere)).map(ligne => ligne.texte);
  if (!lignes.length) return [];
  const reste = reglements.solde?.resteDu ?? 0;
  if (reste > 0) lignes.push(`Reste à payer : ${formatMontantFacture(reste)}`);
  else if (reste < 0) lignes.push(`Trop-perçu : ${formatMontantFacture(-reste)}`);
  return lignes;
}

// Une facture émise s'imprime depuis ses copies figées : lignes, totaux, client, mentions légales et,
// depuis le lot 6a-1, identité de l'émetteur avec son logo, sa couleur et son pied de page. Aucun
// paramètre vivant n'est lu. Une pièce émise avant ce lot n'a pas d'identité figée : son émetteur
// reste celui du texte des mentions légales figées, comme à l'origine. Seules la mention de statut
// (« Facture réglée… », « FACTURE ANNULÉE — … ») et, depuis le lot « Détail des avoirs comme règlements »,
// le bloc « Règlements et avoirs » décrivent la situation lue à l'impression : un règlement, une
// contre-passation ou un avoir partiel les change, le reste du document non. Depuis K-1b-1 (cadrage v4.1, § 3.2.5), pour
// toute pièce qui porte ces copies : sous chaque ligne d'échéance, sa sous-ligne (quantité et prix, base, remise et net) et,
// si elle est régularisée, le texte de régularisation figé à l'émission avec le prix annuel figé de la ligne ; avant les
// mentions légales, la période couverte et la date de la prestation. Depuis FE-2b-1 (NC-1, QC2 A ; ./lignesTva.ts) : la
// mention copiée du cas de TVA à 0 %, une fois sous « TVA 0 % sur … » ou sous chaque ligne qui la porte.
// Lot « PDF des factures et des avoirs » : quantité suivie de son unité (FE-2b Q3 A), colonnes alignées sur le PDF du devis,
// en-tête « PU HT net » sur une pièce qui porte une ligne remisée (QN-2 option 1), avoir sans « Échéance » (RC-10 a) et,
// sur un avoir, les totaux dus après la réduction (AVO-1, RC-11 ; ./apresReduction.ts). Lot RI-3 : adresse de livraison des
// biens dans le bloc des mentions (./enTete.ts, adresseLivraisonImprimee). Le PDF est rendu à chaque demande :
// le nouveau rendu vaut pour toute réimpression, sans changer aucun montant ni aucune copie figée (réponse de Nelson du
// 15-12-2026, « Oui aux deux », à la question « Changer le PDF des factures : mentions du client et virgule, pièces émises
// comprises ? »).
// Lot FE-3b : facturX rend le PDF/A-3b du Factur-X (./facturX.ts) avec la même mise en page, à l'état d'émission seulement
// (R-FE3-3 de l'avis de l'expert-comptable) : ni mention de statut ni bloc « Règlements et avoirs » ; le bloc « Facture
// électronique » porte les données du fichier CII que le reste du document n'imprime pas, et le fichier est joint.
export type FacturXImprime = { xml: string; date: Date; donnees: string[] };
export async function rendreDocumentFacturePdf(facture: any, reglements: ReglementsImprimes = null, apresReduction: TotauxApresReduction | null = null, facturX: FacturXImprime | null = null): Promise<Buffer> {
  const identite: IdentiteImprimee | null = facture.identiteEmetteur ?? null;
  const estAvoir = facture.type === 'AVOIR';
  // Titre du document : « Avoir <numéro> » pour un avoir (#540 N4, #661 N5 ; choix d'affichage par défaut, à confirmer).
  const document = ouvrirDocumentPdf({ titre: `${estAvoir ? 'Avoir' : 'Facture'} ${facture.numero}`, identite, pdfA: facturX ? { date: facturX.date } : null });
  const { pdf, ligne, couleur, texte: normaliser } = document;
  const legal = facture.mentionsLegalesVersion;
  // Le texte du document : celui du PDF/A garde chaque caractère que ses polices incorporées dessinent (gabarit.ts).
  const colonnes = (...cellules: string[]) => ligneColonnes(cellules, [33, 12, 16, 8, 16], normaliser);

  pdf.fillColor(couleur);
  ligne(`${estAvoir ? 'AVOIR' : 'FACTURE'} ${facture.numero}`, { taille: 18 });
  pdf.fillColor('#000000');
  // « Émis le » pour un avoir, comme son statut « Émis » à l'écran (#540 N4 ; choix d'affichage par défaut, à confirmer). L'en-tête
  // d'un avoir n'imprime pas d'échéance (RC-10, réponse « a » de Nelson du 13-12-2026) : sa date reste en base ; son Factur-X
  // l'imprime dans le bloc « Facture électronique » (R-1149-2, réponse de Nelson du 31-12-2026 ; facturX.ts).
  ligne(estAvoir
    ? `Émis le ${formatDateFacture(facture.dateEmission)}`
    : `Émise le ${formatDateFacture(facture.dateEmission)} · Échéance : ${formatDateFacture(facture.dateEcheance)}`, { taille: 10 });
  // Un avoir cite le numéro et la date de la facture qu'il rectifie (règle légale gardée dans le code :
  // BOI-TVA-DECLA-30-20-20-20 § 220 ; correctif NC-A de l'avis de l'expert-comptable du 12-12-2026, #809). La date
  // est la date d'émission figée de la facture d'origine (lue par lireFacturePdf).
  // Une date absente n'est pas tue : le document le dit (« date indisponible »), au lieu d'imprimer le numéro seul.
  if (estAvoir) {
    const origine = facture.factureOrigine;
    const dateOrigine = origine?.dateEmission ? `du ${formatDateFacture(origine.dateEmission)}` : '(date indisponible)';
    ligne(origine?.numero
      ? `Facture d’origine : ${origine.numero} ${dateOrigine}`
      : 'Facture d’origine : référence indisponible', { taille: 10 });
  }
  // Les documents de statuts post-émission doivent expliciter leur situation : un PDF
  // annulé muet serait indistinguable d'une créance toujours due.
  // Le Factur-X n'en porte aucune : il ne décrit que la pièce émise (R-FE3-3).
  if (!facturX && facture.statut === 'ANNULEE') { pdf.fillColor('#b91c1c'); ligne('FACTURE ANNULÉE — ce document ne vaut pas justificatif de créance.', { taille: 12 }); pdf.fillColor('#000000'); }
  else if (!facturX && facture.statut === 'REGLEE') ligne(mentionReglee(reglements), { taille: 10 });
  pdf.moveDown();
  if (!identite) {
    ligne('Émetteur', { taille: 11 });
    ligne(legal.mentions, { taille: 9 });
    pdf.moveDown();
  }
  ligne('Client', { taille: 11 });
  ligne(facture.clientRaisonSociale, { taille: 12 });
  ligne(facture.clientAdresse, { taille: 9 });
  // SIREN et numéro de TVA du client copiés à l'émission (RI-1, RI-2 ; ./enTete.ts).
  for (const texte of identiteClientImprimee(facture)) ligne(texte, { taille: 9 });
  pdf.moveDown();
  pdf.font('Courier');
  ligne(colonnes('Désignation', 'Qté', enTetePrixUnitaire(facture.lignes), 'TVA', 'Total HT'), { taille: 9 });
  const mentionTvaZero = placementMentionTvaZero(facture.lignes);
  facture.lignes.forEach((item: any, rang: number) => {
    const [premiere, ...suite] = replierTexte(String(item.designation), 31, normaliser);
    ligne(colonnes(premiere, quantiteImprimee(item), formatMontantFacture(item.prixUnitaireHt), tauxImprime(item.tauxTva), formatMontantFacture(item.totalHt)), { taille: 9 });
    for (const reste of suite) ligne(reste, { taille: 9 });
    for (const texte of textesSousLigne(item.echeanceFacturee ?? copieEngagementRestant(item.engagementRestant), facture.mentionRegularisation)) {
      for (const morceau of replierTexte(texte, 80, normaliser)) ligne(morceau, { taille: 8 });
    }
    const mention = mentionTvaZero.parLigne[rang];
    if (mention) for (const morceau of mentionSousLigne(mention, normaliser)) ligne(morceau, { taille: 8 });
  });
  pdf.font('Helvetica');
  pdf.moveDown();
  const tvaParTaux = ventilationFacture(facture).map(ventilation => ({ taux: ventilation.tauxTva, ht: ventilation.totalHt, tva: ventilation.totalTva }));
  ligne(`Total HT : ${formatMontantFacture(facture.totalHt)}`, { taille: 10, align: 'right' });
  for (const cumul of tvaParTaux) {
    ligne(`TVA ${tauxImprime(cumul.taux)} sur ${formatMontantFacture(cumul.ht)} : ${formatMontantFacture(cumul.tva)}`, { taille: 10, align: 'right' });
    if (cumul.taux === 0 && mentionTvaZero.sousTotal) for (const morceau of mentionRepliee(mentionTvaZero.sousTotal, normaliser)) ligne(morceau, { taille: 8, align: 'right' });
  }
  ligne(`TVA totale : ${formatMontantFacture(facture.totalTva)}`, { taille: 10, align: 'right' });
  ligne(`Total TTC : ${formatMontantFacture(facture.totalTtc)}`, { taille: 13, align: 'right' });
  pdf.moveDown();
  const reduction = estAvoir ? lignesApresReduction(apresReduction) : [];
  if (reduction.length) {
    ligne(TITRE_APRES_REDUCTION, { taille: 11 });
    for (const texte of reduction) ligne(texte, { taille: 10 });
    pdf.moveDown();
  }
  const situation = !facturX && facture.type === 'FACTURE' && (facture.statut === 'EMISE' || facture.statut === 'REGLEE') ? lignesReglementsImprimes(reglements) : [];
  if (situation.length) {
    ligne('Règlements et avoirs', { taille: 11 });
    for (const texte of situation) ligne(texte, { taille: 10 });
    pdf.moveDown();
  }
  // Catégorie d'opération (RI-2), référence du bon de commande (FE-2c-1b, « QF-1: A », MC-15), période, date de la prestation
  // (Q12 A, toute pièce depuis FE-2c-1), pour des travaux chez un particulier, lieu des travaux (QC2 A, NC-3) et, sur une pièce
  // de biens (catégorie B ou M) dont le lieu copié diffère de l'adresse de facturation, adresse de livraison (lot RI-3, choix
  // d'affichage C2 : juste après le lieu des travaux ; ./enTete.ts).
  // Facture de l'engagement restant (lot K-3a-3a) : sa mention de la résiliation (§ 7 de l'avis), après la période.
  const mentionsEcheance = [...categorieImprimee(facture), ...referenceAchatImprimee(facture), ...mentionsPeriode(facture), ...(facture.mentionEngagementRestant ? [facture.mentionEngagementRestant] : []), ...lieuDesTravauxImprime(facture), ...adresseLivraisonImprimee(facture)];
  if (mentionsEcheance.length) {
    for (const texte of mentionsEcheance) ligne(texte, { taille: 10 });
    pdf.moveDown();
  }
  if (facturX?.donnees.length) {
    ligne('Facture électronique', { taille: 11 });
    for (const texte of facturX.donnees) ligne(texte, { taille: 9 });
    pdf.moveDown();
  }
  ligne(`Mentions légales et CGV — version ${legal.version}`, { taille: 10 });
  // Avec l'identité figée en en-tête, le texte des mentions garde les autres mentions (décision 6).
  if (identite) ligne(legal.mentions, { taille: 8 });
  ligne(legal.cgv, { taille: 8 });
  ligne(`Pénalités : ${legal.penalites}`, { taille: 8 });
  if (legal.escompte) ligne(`Escompte : ${legal.escompte}`, { taille: 8 });
  // Indemnité forfaitaire pour frais de recouvrement figée avec la version (FE-2c-1b, « QF-1: A » : sauf pour un particulier ;
  // MC-14, MC-17, MC-20 ; ./enTete.ts).
  const indemnite = indemniteImprimee(facture, legal.indemniteForfaitaire);
  if (indemnite) ligne(indemnite, { taille: 8 });
  if (facturX) joindreFacturX(pdf, facturX.xml, facturX.date);
  return document.terminer();
}

// En-tête de la colonne du prix unitaire (QN-2, réponse « option 1 » de Nelson du 13-12-2026 ; avis de l'expert-comptable sur
// #829, commentaire 7650232533) : « PU HT net » quand une ligne de la pièce porte une copie d'échéance remisée, dont la colonne
// porte le prix après remise ; sinon « PU HT ». Seule une ligne d'échéance porte une remise. En-tête conditionnel : choix
// d'affichage par défaut, à confirmer.
// Une ligne de la facture de l'engagement restant (lot K-3a-3a) remisée compte de même.
export function enTetePrixUnitaire(lignes: { echeanceFacturee?: { remiseHt: unknown } | null; engagementRestant?: { remiseHt: unknown } | null }[]): string {
  const remisee = (copie: { remiseHt: unknown } | null | undefined) => !!copie && Number(copie.remiseHt) > 0;
  return lignes.some((ligne) => remisee(ligne.echeanceFacturee) || remisee(ligne.engagementRestant)) ? 'PU HT net' : 'PU HT';
}

// Bloc des totaux dus après la réduction d'un avoir (AVO-1, RC-11 ; ./apresReduction.ts). Titre : mots du § 260 du
// BOI-TVA-DECLA-30-20-20-20, comme le recommande l'avis sur #824. Libellés distincts des totaux de l'avoir, pour ne pas les
// confondre ; la mention d'un cas de TVA à 0 % n'y est pas répétée. Choix d'affichage par défaut, à confirmer.
export const TITRE_APRES_REDUCTION = 'Total hors taxes et TVA dus après application de la réduction';
export function lignesApresReduction(totaux: TotauxApresReduction | null): string[] {
  if (!totaux || !totaux.parTaux.length) return [];
  const euros = (centimes: bigint) => formatMontantFacture(Number(centimes) / 100);
  return [
    ...totaux.parTaux.map((reste) => `Taux ${tauxImprime(reste.tauxTva)} : ${euros(reste.totalHtCentimes)} HT, TVA ${euros(reste.totalTvaCentimes)}`),
    `Total après réduction : ${euros(totaux.totalHtCentimes)} HT, TVA ${euros(totaux.totalTvaCentimes)}`,
  ];
}

// Copies d'une ligne d'échéance (EcheanceFacturee), imprimées sous la ligne : sous-ligne, puis texte de régularisation.
// Le texte de régularisation est celui que l'émission a figé sur la facture ; sans lui (brouillon), rien.
type EcheanceImprimee = {
  quantite: unknown; prixUnitaireHt: unknown; periodePrix: string; montantBaseHt: unknown; remiseHt: unknown; montantHt: unknown;
  regularisation: boolean; prixAnnuelHt: unknown;
} | null | undefined;
// Ligne du registre de l'engagement restant (lot K-3a-3a), imprimée comme une copie d'échéance, sans régularisation (RC-3).
export function copieEngagementRestant(copie: { quantite: unknown; prixUnitaireHt: unknown; periodePrix: string; montantBaseHt: unknown; remiseHt: unknown; montantHt: unknown } | null | undefined): EcheanceImprimee {
  return copie ? { ...copie, regularisation: false, prixAnnuelHt: null } : null;
}
export function textesSousLigne(echeance: EcheanceImprimee, mentionRegularisation: string | null | undefined): string[] {
  if (!echeance) return [];
  const textes: string[] = [];
  const sousLigne = sousLigneEcheance(echeance);
  if (sousLigne) textes.push(sousLigne);
  if (echeance.regularisation && mentionRegularisation && echeance.prixAnnuelHt !== null && echeance.prixAnnuelHt !== undefined) {
    textes.push(mentionRegularisationImprimee(mentionRegularisation, echeance.prixAnnuelHt));
  }
  return textes;
}

// Mentions de la période (QK-R1, K-1b Q4 A) : celles que la pièce porte, en JJ-MM-AAAA.
export function mentionsPeriode(facture: { periodeDebut?: Date | string | null; periodeFin?: Date | string | null; datePrestation?: Date | string | null }): string[] {
  const jour = (valeur: Date | string) => jourFr(typeof valeur === 'string' ? valeur : valeur.toISOString());
  const textes: string[] = [];
  if (facture.periodeDebut && facture.periodeFin) textes.push(`Période couverte : du ${jour(facture.periodeDebut)} au ${jour(facture.periodeFin)}`);
  if (facture.datePrestation) textes.push(`Date de la prestation : ${jour(facture.datePrestation)}`);
  return textes;
}
