import { Prisma, PrismaClient } from '@prisma/client';
import {
  PLAFOND_MONTANT, FactureInvalideError, type LigneTaxable, tauxUtilises, baseHtDuTaux, tvaDuTaux, arrondiCommercialLigneHt, centimesTtcLigne,
  sommeMontants,
} from '../../commun/montants';
import { nombreDecimalNonNegatif } from '../../commun/validation';
import { libellePays } from '../clients/pays';

// --- Facturation française native ---
export const factureInclude = { client: { select: { id: true, raisonSociale: true } }, factureOrigine: { select: { id: true, numero: true } }, avoirs: { select: { id: true, numero: true, type: true, statut: true, estAvoirAnnulation: true, ventilationTva: { select: { tauxTva: true, totalHt: true } }, lignes: { select: { tauxTva: true, totalHt: true } } }, orderBy: { createdAt: 'asc' as const } }, mentionsLegalesVersion: { select: { id: true, version: true, mentions: true, cgv: true, penalites: true, escompte: true, indemniteForfaitaire: true, publieeLe: true } }, lignes: { orderBy: { ordre: 'asc' as const } }, ventilationTva: { orderBy: { tauxTva: 'asc' as const } } };

// L'adresse du client est sélectionnée depuis son site de facturation, puis figée à l'émission.
export const SITE_FACTURATION_ORDRE = [{ estSiteFacturation: 'desc' as const }, { principal: 'desc' as const }, { estSiegeSocial: 'desc' as const }, { nom: 'asc' as const }, { id: 'asc' as const }];
// Adresse imprimée d'un site (lot FE-2a-1) : la dernière ligne est le libellé français de son code pays, sauf pour la France,
// toujours omise (point tranché confirmé par Nelson le 06-12-2026), et pour un code hors liste, que la contrainte et l'API
// écartent. Le texte est celui d'avant le lot, qui lisait le libellé enregistré, dérivé du même code depuis FE-1c : les copies
// figées (Facture.clientAdresse, DevisSignature.clientAdresse) ne changent pas pour les mêmes données.
const CODE_PAYS_FRANCE = 'FR';
export function formaterAdresseFacturation(site: { adresse: string; complementAdresse: string | null; codePostal: string; ville: string; codePays: string }) {
  const pays = site.codePays === CODE_PAYS_FRANCE ? null : libellePays(site.codePays);
  return [site.adresse, site.complementAdresse, `${site.codePostal} ${site.ville}`.trim(), pays].filter(Boolean).join('\n');
}

export function formatMontantFacture(valeur: unknown) {
  return `${Number(valeur).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

export function formatDateFacture(valeur: Date | string) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC' }).format(new Date(valeur)).replace(/\//g, '-');
}

// Refus du document d'une pièce, communs à son PDF et à son envoi (lot 6a-3) : seule une pièce émise
// a un document, imprimé depuis ses mentions légales et son adresse de facturation figées.
export const STATUTS_DOCUMENT_FACTURE = ['EMISE', 'REGLEE', 'ANNULEE'];
export function refusDocumentFacture(facture: { statut: string; mentionsLegalesVersion: object | null; clientAdresse: string | null }): string | null {
  if (!STATUTS_DOCUMENT_FACTURE.includes(facture.statut)) return 'Le document est disponible uniquement pour une facture émise.';
  if (!facture.mentionsLegalesVersion) return 'Les mentions légales figées sont introuvables.';
  if (!facture.clientAdresse) return 'L’adresse de facturation figée est absente de cette facture : le document ne peut pas être imprimé sans cette mention obligatoire.';
  return null;
}

export class FactureRattachementRefuse extends Error {
  statut: number;
  constructor(statut: number, message: string) { super(message); this.statut = statut; }
}

// Origine annulée : pas de facture (décision de Nelson de la nuit du 26 au 27-10-2026, point 14 : « Devis
// annulé : il faut refuser zn cas d’annulation car pas d’intervention ou contrat donc pas de facture »).
// Lectures et choix par défaut confirmés par Nelson le 29-10-2026 : le refus vaut pour toute intervention
// annulée, depuis sa fiche comme avec son devis, et pour une intervention d'un contrat annulé, visite réalisée
// avant l'annulation comprise (« Oui pour les deux lectures ») ; pour une intervention rattachée à une affaire
// annulée (« oui je valide ton choix par defaut ») ; et à l'émission d'un brouillon dont l'origine a été
// annulée depuis sa création (« Oui je valide aussi le refus d’emetre un brouillon »). Chaque statut est relu
// sous verrou partagé, dans l'ordre des annulations (intervention, contrat, affaire : devis/annulation.ts) :
// une annulation en cours est attendue, puis refusée. L'intervention verrouillée garde son contrat et son affaire.
// `suite` : texte ajouté aux refus d'une origine annulée (à l'émission, renvoi à l'abandon du brouillon, lot V1 de #352) ;
// le refus d'une location financée annulée, qui se lève en retirant le lien, n'en reçoit pas. Depuis
// K-1b-1, une facture d'échéance d'un contrat récurrent annulé est refusée de même (cadrage K-1b v4.1, § 3.2.4, émission,
// point 1) ; la création la refuse déjà sous le verrou exclusif du contrat (contratsRecurrents/facturation.ts).
export async function refuserOrigineAnnulee(tx: Prisma.TransactionClient, piece: { origine: string; chantierId: string | null; interventionId: string | null; contratMaintenanceId: string | null; contratRecurrentId?: string | null; locationFinanceeId?: string | null }, suite = '') {
  const refus = (message: string) => new FactureRattachementRefuse(409, suite ? `${message} ${suite}` : message);
  const statutContrat = async (id: string) => (await tx.$queryRaw<Array<{ statut: string }>>(Prisma.sql`SELECT "statut" FROM "ContratMaintenance" WHERE "id" = ${id} FOR SHARE`))[0]?.statut;
  const statutAffaire = async (id: string) => (await tx.$queryRaw<Array<{ statut: string }>>(Prisma.sql`SELECT "statut" FROM "Chantier" WHERE "id" = ${id} FOR SHARE`))[0]?.statut;
  if (piece.origine === 'INTERVENTION' && piece.interventionId) {
    const [intervention] = await tx.$queryRaw<Array<{ statut: string; contratMaintenanceId: string | null; chantierId: string | null }>>(
      Prisma.sql`SELECT "statut", "contratMaintenanceId", "chantierId" FROM "Intervention" WHERE "id" = ${piece.interventionId} FOR SHARE`);
    if (!intervention) throw new FactureRattachementRefuse(404, 'Intervention facturable introuvable.');
    if (intervention.statut === 'ANNULEE') throw refus('Une intervention annulée ne peut pas être facturée.');
    if (intervention.contratMaintenanceId && await statutContrat(intervention.contratMaintenanceId) === 'ANNULE') {
      throw refus('Le contrat de cette intervention est annulé : elle ne peut pas être facturée.');
    }
    if (intervention.chantierId && await statutAffaire(intervention.chantierId) === 'ANNULE') {
      throw refus('L’affaire de cette intervention est annulée : elle ne peut pas être facturée.');
    }
  }
  if (piece.origine === 'CONTRAT' && piece.contratMaintenanceId && await statutContrat(piece.contratMaintenanceId) === 'ANNULE') {
    throw refus('Un contrat annulé ne peut pas être facturé.');
  }
  if (piece.origine === 'CHANTIER' && piece.chantierId && await statutAffaire(piece.chantierId) === 'ANNULE') {
    throw refus('Une affaire annulée ne peut pas être facturée.');
  }
  if (piece.origine === 'CONTRAT_RECURRENT' && piece.contratRecurrentId) {
    const [contrat] = await tx.$queryRaw<Array<{ statut: string }>>(Prisma.sql`SELECT "statut" FROM "ContratRecurrent" WHERE "id" = ${piece.contratRecurrentId} FOR SHARE`);
    if (contrat?.statut === 'ANNULE') throw refus('Un contrat récurrent annulé ne se facture pas.');
  }
  // Facture hors affaire au financeur d'une location financée (lot K-6d-1 ; ./locationFinancee.ts) : location lue en partage,
  // qui sérialise l'émission avec son annulation et la correction de son site (verrou exclusif du contrat). Son annulation est
  // déjà refusée tant qu'une facture liée vit (API et base) : ce refus ne joue que contre une écriture directe en base.
  if (piece.origine === 'HORS_AFFAIRE' && piece.locationFinanceeId) {
    const [location] = await tx.$queryRaw<Array<{ statut: string }>>(Prisma.sql`SELECT "statut" FROM "ContratRecurrent" WHERE "id" = ${piece.locationFinanceeId} FOR SHARE`);
    if (location?.statut === 'ANNULE') throw new FactureRattachementRefuse(409, 'La location financée liée à ce brouillon est annulée : retirez le lien avant d’émettre.');
  }
}

type VentilationTva = { tauxTva: number; totalHt: number; totalTva: number; totalTtc: number };
export const ventilationTvaDerivee = (lignes: LigneTaxable[]): VentilationTva[] => tauxUtilises(lignes).sort((a, b) => a - b).map(tauxTva => {
  const totalHt = baseHtDuTaux(lignes, tauxTva);
  const totalTva = tvaDuTaux(lignes, tauxTva);
  return { tauxTva, totalHt, totalTva, totalTtc: sommeMontants([totalHt, totalTva]) };
});
// Le fallback ne sert qu'aux documents historiques, qui n'ont volontairement pas été réécrits.
// Ventilation figée rendue par taux croissant (#768), comme la ventilation dérivée et `factureInclude` : l'émission et
// l'annulation la lisent sans tri, et PostgreSQL ne garantit aucun ordre sans `ORDER BY`. L'ordre des écritures de TVA
// et celui des règles manquantes nommées dans un refus en dépendaient. Aucun montant ne change.
export const ventilationFacture = (facture: { lignes: LigneTaxable[]; ventilationTva?: { tauxTva: unknown; totalHt: unknown; totalTva: unknown; totalTtc: unknown }[] }): VentilationTva[] =>
  facture.ventilationTva?.length
    ? facture.ventilationTva.map(v => ({ tauxTva: Number(v.tauxTva), totalHt: Number(v.totalHt), totalTva: Number(v.totalTva), totalTtc: Number(v.totalTtc) })).sort((a, b) => a.tauxTva - b.tauxTva)
    : ventilationTvaDerivee(facture.lignes);

export function lignesAvoirPartiel(brutes: unknown): { ordre: number; designation: string; nature: string; quantite: number; prixUnitaireHt: number; tauxTva: number; totalHt: number; totalTtc: number }[] {
  const lignesBrutes = Array.isArray(brutes) ? brutes : [];
  if (!lignesBrutes.length) throw new FactureInvalideError('Un avoir partiel doit contenir au moins une ligne.');
  return lignesBrutes.map((ligne: any, ordre: number) => {
    const designation = String(ligne?.designation || '').trim();
    const quantite = nombreDecimalNonNegatif(ligne?.quantite, 9, false, 3);
    const prixUnitaireHt = nombreDecimalNonNegatif(ligne?.prixUnitaireHt, 10, true);
    const tauxTva = nombreDecimalNonNegatif(ligne?.tauxTva, 3, true);
    const nature = String(ligne?.nature || 'PRESTATION');
    if (!designation || designation.length > 500 || !['PRESTATION', 'ARTICLE'].includes(nature) || quantite === null || quantite <= 0 || prixUnitaireHt === null || prixUnitaireHt <= 0 || tauxTva === null || tauxTva > 100) throw new FactureInvalideError('Ligne d’avoir partiel invalide.');
    const totalHt = arrondiCommercialLigneHt(ligne?.quantite, ligne?.prixUnitaireHt);
    // Pas d'avoir à 0,00 € (réponse de Nelson du 10-11-2026 : « si 0€ pas d'avoir, on ne fais pas d'avoir a 0€ » ;
    // lecture retenue, à corriger par Nelson si besoin : la question portait sur la ligne). Règle d'intégrité (C-04) :
    // un numéro d'avoir n'est consommé que par un avoir qui crédite quelque chose. Toutes les lignes étant positives
    // après l'arrondi au centime, le HT de l'avoir l'est aussi, et sa TVA différentielle ne l'annule jamais.
    if (totalHt <= 0) throw new FactureInvalideError('Une ligne d’avoir à 0,00 € n’est pas admise : Iris n’émet pas d’avoir à 0,00 €.');
    const totalTtc = centimesTtcLigne(totalHt, ligne?.tauxTva);
    if (totalTtc > PLAFOND_MONTANT) throw new FactureInvalideError('Montant de ligne hors des limites acceptées.');
    return { ordre, designation, nature, quantite, prixUnitaireHt, tauxTva, totalHt, totalTtc };
  });
}
export class AvoirPlafondError extends Error {}

// Même sélection pour la lecture informative et le garde transactionnel à l'émission.
export const derniereDateFactureNumerotee = (db: PrismaClient | Prisma.TransactionClient) =>
  db.facture.findFirst({ where: { type: 'FACTURE', numero: { not: null } }, orderBy: { dateEmission: 'desc' }, select: { dateEmission: true } });
