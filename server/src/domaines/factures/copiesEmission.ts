import type { ClientSite, Prisma } from '@prisma/client';
import type { IdentiteFiscaleClientLue } from '../documents/identiteClient';
import { CHAMPS_LIEU_EXECUTION, categorieALEmission, copiesLieuExecution } from './enTete';

// Copies figées à l'émission d'une pièce (lot FE-2a-2 ; cadrage v3 du 12-12-2026, § 3.2 à 3.5 ; réponses Q1 A, Q2 A et Q4 A
// de Nelson du 06-12-2026, lecture retenue, à confirmer ; avis de l'expert-comptable du 12-12-2026). Appelées par
// l'émission d'une facture (POST /api/factures/:id/emettre, toute origine, facture d'échéance comprise), l'avoir total
// (POST /api/factures/:id/annuler) et l'avoir partiel (POST /api/factures/:id/avoirs), dans leur transaction. Aucune
// copie ne refuse l'émission (Q1 A : les manques sont signalés par « Prêt à facturer » ; un refus éventuel revient à
// FE-2d) ; aucune ne s'imprime (Q12 A), sauf : le lieu des travaux d'un particulier (FE-2c-1, QC2 A) ; depuis le lot « PDF des
// factures et des avoirs », le SIREN et le numéro de TVA du client et la catégorie d'opération (exception à Q12 A décidée par
// Nelson le 15-12-2026, « Oui aux deux ») ; depuis le lot RI-3, le lieu comme adresse de livraison des biens d'une pièce B ou M
// (exception à Q12 A, réponse de Nelson du 15-12-2026, « Oui, dans un petit lot suivant ») ; factures/enTete.ts. La base les fige hors brouillon (interdire_modification_origine_facture_emise) et
// n'en admet aucune sur un brouillon (Facture_copies_emission_check) ; la présence des copies sur toute pièce émise après
// le lot est garantie ici, et non par une contrainte, qui refuserait les pièces d'avant le lot (choix par défaut 8 du
// cadrage, à confirmer). Les noms reprennent ceux de la source (choix par défaut 1, à confirmer) : schema.prisma, Facture.

// Option pour les débits copiée : le réglage de la société (CompanySettings.optionDebits) sur trois valeurs, comme K-1b-2
// (Facture_option_debits_check). « Non renseigné » est copié tel quel, sans refus, hors facture d'échéance (Q1 A ; la
// facture d'échéance garde le refus de controlerEtFigerEcheance, contratsRecurrents/facturation.ts, qui copie « Oui »
// depuis K-1b Q5 C).
export type OptionDebitsEmission = 'OUI' | 'NON' | 'NON_RENSEIGNE';
export function optionDebitsEmission(optionDebits: boolean | null | undefined): OptionDebitsEmission {
  if (optionDebits === true) return 'OUI';
  if (optionDebits === false) return 'NON';
  return 'NON_RENSEIGNE';
}

// Bloc paiement d'une facture (Q4 A ; avis du 12-12-2026, Q-C, conforme sur la norme lue) : moyen non renseigné, rien de
// copié ; moyen autre que le virement, le moyen seul (BR-50 et BR-61 ne visent que le virement) ; virement, le moyen, l'IBAN
// et le BIC de la société, tels qu'ils sont enregistrés. Un virement sans IBAN est copié sans IBAN : « Prêt à facturer » le
// signale déjà (FE-1), un refus éventuel revient à FE-2d. La valeur d'Iris est copiée, sans code UNTDID 4461.
export const MOYEN_PAIEMENT_VIREMENT = 'VIREMENT';
export type SocietePaiement = { moyenPaiementAttendu: string | null; iban: string | null; bic: string | null };
export function copiesPaiement(societe: SocietePaiement) {
  const moyen = societe.moyenPaiementAttendu || null;
  const virement = moyen === MOYEN_PAIEMENT_VIREMENT;
  return {
    paiementMoyenAttendu: moyen,
    paiementIban: virement ? societe.iban || null : null,
    paiementBic: virement ? societe.bic || null : null,
  };
}

// Copies du client : la fiche (type, SIREN, SIRET, TVA, adresse électronique de facturation BT-49) et le site de
// facturation retenu (SITE_FACTURATION_ORDRE), celui de l'adresse imprimée (clientAdresse), avec son code pays tel qu'il est
// saisi (avis du 12-12-2026, P2 et P3 : BT-55 est le pays de l'adresse portée en BG-8 ; aucune conversion des DOM ni de
// Monaco). Lues sous verrou partagé par exigerIdentiteClient (documents/identiteClient.ts).
export const CHAMPS_COPIES_CLIENT = [
  'clientTypeClient', 'clientSiren', 'clientSiret', 'clientTvaIntra', 'clientAdresseFacturationElectronique',
  'clientSiteAdresse', 'clientSiteComplementAdresse', 'clientSiteCodePostal', 'clientSiteVille', 'clientSiteCodePays',
] as const;
export type CopiesClient = Record<typeof CHAMPS_COPIES_CLIENT[number], string | null>;
type SiteCopie = Pick<ClientSite, 'adresse' | 'complementAdresse' | 'codePostal' | 'ville' | 'codePays'>;

export function copiesClient(identiteFiscale: IdentiteFiscaleClientLue, site: SiteCopie): CopiesClient {
  return {
    clientTypeClient: identiteFiscale.typeClient,
    clientSiren: identiteFiscale.siren,
    clientSiret: identiteFiscale.siret,
    clientTvaIntra: identiteFiscale.tvaIntra,
    clientAdresseFacturationElectronique: identiteFiscale.adresseFacturationElectronique,
    clientSiteAdresse: site.adresse,
    clientSiteComplementAdresse: site.complementAdresse,
    clientSiteCodePostal: site.codePostal,
    clientSiteVille: site.ville,
    clientSiteCodePays: site.codePays,
  };
}

// Copies d'une facture à son émission : celles du client, l'en-tête (lot FE-2c-1, ./enTete.ts : catégorie d'opération
// déduite des lignes ou choisie, lieu d'exécution), puis, pour une pièce de type FACTURE (la seule que crée
// POST /api/factures ; un avoir naît émis), l'option pour les débits du jour (toute origine) et le bloc paiement. La société
// est lue sous le verrou partagé que l'émission prend en tête de sa transaction (verrouillerSocietePartage,
// documents/identite.ts), avant controlerEtFigerEcheance : identité, option et paiement viennent d'un même état.
type FactureAEmettre = {
  type: string; origine: string; interventionId: string | null; contratMaintenanceId: string | null; chantierId: string | null;
  contratRecurrentId: string | null; locationFinanceeId: string | null;
  categorieOperation: string | null; lignes: { nature: string }[];
};
export async function copiesEmissionFacture(
  tx: Prisma.TransactionClient,
  facture: FactureAEmettre,
  identiteClient: { identiteFiscale: IdentiteFiscaleClientLue; siteFacturation: SiteCopie & { id: string } },
) {
  const client = {
    ...copiesClient(identiteClient.identiteFiscale, identiteClient.siteFacturation),
    categorieOperation: categorieALEmission(facture.lignes.map((ligne) => ligne.nature), facture.categorieOperation),
    ...await copiesLieuExecution(tx, facture, identiteClient),
  };
  if (facture.type !== 'FACTURE') return client;
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { optionDebits: true, moyenPaiementAttendu: true, iban: true, bic: true } });
  return {
    ...client,
    optionDebitsEmission: optionDebitsEmission(societe?.optionDebits),
    ...copiesPaiement({ moyenPaiementAttendu: societe?.moyenPaiementAttendu ?? null, iban: societe?.iban ?? null, bic: societe?.bic ?? null }),
  };
}

// Copies d'un avoir, total ou partiel : celles du client et l'option pour les débits de sa facture d'origine, telles
// quelles, même si la fiche du client ou le réglage de la société ont changé depuis (questions FE-2a-2 Q2 et Q3, option A
// recommandée par l'avis du 12-12-2026, appliquée sans réponse, changeable tant qu'aucune facture réelle n'existe ;
// « à vérifier » sur les textes de loi, réserve R1). Une origine émise avant le lot les porte nulles : l'avoir aussi (note
// N-4 de l'avis ; règle 4, aucun traitement propre à ces pièces). Aucun bloc paiement (FE-2a-2 Q4, A). L'identité de
// l'émetteur reste celle du jour (figerIdentiteEmetteur) : la note N-3 de l'avis (SIREN de l'émetteur resté celui de
// l'origine) suppose une autre personne morale ou une correction de saisie, cas théorique sans donnée réelle (règle 4),
// sans refus dans ce lot.
// En-tête de la facture (lot FE-2c-1, cadrage FE-2c, § 2.6) : l'avoir recopie aussi, tel quel, la période et la date de la
// prestation (AVO-2), la catégorie d'opération, la référence du bon de commande et le lieu d'exécution (NC-3, précision de
// l'avis du 12-12-2026) de sa facture d'origine ; l'avis du 13-12-2026 sur le cadrage (EC-1, EC-2) juge cette recopie
// conforme, sources lues (exemple UC5b de l'annexe B de la norme XP Z12-012), sauf la catégorie de l'avoir partiel d'une
// facture M, « à vérifier » (RF-5). Une origine émise avant le lot les porte nulles : l'avoir aussi (règle 4).
export const CHAMPS_EN_TETE_AVOIR = ['periodeDebut', 'periodeFin', 'datePrestation', 'categorieOperation', 'referenceAchat', ...CHAMPS_LIEU_EXECUTION] as const;
type EnTeteAvoir = { periodeDebut: Date | null; periodeFin: Date | null; datePrestation: Date | null; categorieOperation: string | null; referenceAchat: string | null }
  & Record<typeof CHAMPS_LIEU_EXECUTION[number], string | null>;

// L'avoir d'une facture de l'engagement restant (lot K-3a-3a) en porte la marque, sans sa mention : sa date de la prestation,
// recopiée, précède sa période (Facture_date_prestation_periode_check).
export function copiesAvoir(origine: CopiesClient & EnTeteAvoir & { optionDebitsEmission: string | null; engagementRestant?: boolean }) {
  const copies = Object.fromEntries(CHAMPS_COPIES_CLIENT.map((champ) => [champ, origine[champ] ?? null])) as CopiesClient;
  const enTete = Object.fromEntries(CHAMPS_EN_TETE_AVOIR.map((champ) => [champ, origine[champ] ?? null])) as EnTeteAvoir;
  return { ...copies, ...enTete, optionDebitsEmission: origine.optionDebitsEmission ?? null, engagementRestant: origine.engagementRestant === true };
}
