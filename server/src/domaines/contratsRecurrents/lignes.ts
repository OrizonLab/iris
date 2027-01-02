import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { paramId } from '../../http/requete';
import { decimalToNumber, PLAFOND_MONTANT } from '../../commun/montants';
import { nombreDecimalNonNegatif } from '../../commun/validation';
import { estTauxTvaFrancais, REFUS_TAUX_TVA } from '../../commun/tva';
import { dateIsoStricte } from '../../commun/dates';
import { catalogueFamily } from '../catalogue/metier';
import { motifContratValide } from '../contrats/metier';
import { SaisieContratRecurrentInvalide, journaliserContratRecurrent, texteSansControle, verrouillerContratRecurrent } from './metier';
import { contratRemisable, messageRegularisationNegative, prixPeriodeMaximumCentimes, regularisationAnnuelleNegative } from './remise';
import { refusAjoutLigneFacturee, refusClotureLigneFacturee } from './facturation';
import { factureEngagementRestantExistante } from './engagementRestant';
import { REFUS_LIGNES_LOCATION, estLocation } from './location';

// Lignes de prix d'un contrat récurrent (lot (k), sous-lot K-1a-2). On ajoute ou on clôt une ligne, on ne la
// réécrit pas (réponse de Nelson du 28-11-2026, « Lignes d'un contrat actif : oui ») : un changement de prix est
// une nouvelle ligne, par conséquence. Exception, pour la seule désignation et la seule unité (réserve R-1168-1 ; réponse de
// Nelson du 02-01-2027, « Corriger le seul texte de la ligne ») : elles se corrigent, journalisées, sur une ligne d'un contrat
// actif ou terminé, close comprise ; prix, quantité, TVA, nature et dates restent figés. Aucun montant n'est calculé ni stocké ici : le découpage d'un prix annuel,
// la remise, le prorata et l'arrondi sont ceux de l'échéancier (echeancier.ts, remise.ts). Mêmes droits que le
// registre (administration et assistante technique, réponse 10 « A »), en session seulement.
//
// Correctif des montants (message de Nelson du 05-12-2026) : une ligne d'abonnement n'a qu'un prix par mois (« Le choix
// « par an » disparaît pour les abonnements. ») ; une ligne d'un contrat remisable (abonnement à échoir, facturé par
// trimestre, semestre ou année) peut porter un prix de période saisi à la main pour une unité (« Sur le contrat, le prix
// de la période reste modifiable à la main pour tomber sur un prix rond. »), borné entre 0 et le prix mensuel × le
// nombre de mois de la période (Q3 et Q9, option A, retenues le 06-12-2026) ; une ligne de maintenance à prix annuel qui
// rendrait négative la régularisation de fin d'année est refusée (Q6, option B, retenue le 06-12-2026). La base vérifie
// aussi les deux premières règles à l'insertion (déclencheur ligne_contrat_recurrent_figee).

// Base du prix : par mois ou par an (réponse 5 bis, « A »), stockée telle que saisie, sans conversion ; par mois
// seulement pour un abonnement depuis le 05-12-2026. Constante vérifiée en base, plutôt qu'un paramètre : confirmé par
// Nelson le 29-11-2026 (« Base du prix : oui » ; écart à la règle permanente 1). Natures : celles des lignes de facture
// (ventilation comptable).
export const PERIODES_PRIX = ['MOIS', 'AN'] as const;
export const NATURES_LIGNE = ['PRESTATION', 'ARTICLE'] as const;

// Fiche du catalogue reprise par une ligne : une prestation donne une prestation, un article ou un équipement un
// article.
const NATURE_DE_FAMILLE = { prestations: 'PRESTATION', articles: 'ARTICLE', equipements: 'ARTICLE' } as const;

export type LigneSaisie = {
  designation: string; nature: string; quantite: number; prixUnitaireHt: number; periodePrix: string; prixPeriodeHt: number | null;
  tauxTva: number; unite: string | null; dateDebut: string; catalogue: { famille: keyof typeof NATURE_DE_FAMILLE; id: string } | null;
};

export const REFUS_PRIX_ABONNEMENT_MENSUEL = 'Le prix d’une ligne d’abonnement est mensuel.';
// RC-6 A (réponse de Nelson du 13-12-2026, « Rc-6: A » ; lot « contrats récurrents, suites », CR-S1) : quantité entière
// seulement sur une ligne de maintenance à prix mensuel. Raison, gardée dans le code (règle permanente 1, intégrité) :
// seule une ligne à prix annuel est régularisée en fin d'année (règle B du 05-12-2026, « le total fait pile le prix
// annuel ») ; une quantité décimale à prix mensuel laisserait un écart d'arrondi sur l'année (2,5 × 33,33 € : 999,96 € en
// mensuel, 999,92 € en trimestriel, pour 999,90 €). Un abonnement n'est pas visé : toutes ses périodes entières valent le
// même prix (règle A du 05-12-2026), sans écart à corriger ; la question posée ne portait que sur la maintenance. Contrôle
// de l'API seul (le déclencheur ligne_contrat_recurrent_figee n'est pas étendu ; choix par défaut, à confirmer). Les lignes
// existantes ne sont pas reprises (règle 4).
export const REFUS_QUANTITE_ENTIERE_MENSUEL = 'La quantité d’une ligne de maintenance à prix mensuel doit être un nombre entier.';
export const REFUS_PRIX_PERIODE_NON_REMISABLE = 'Le prix de la période ne se saisit que sur une ligne d’un abonnement à échoir facturé par trimestre, semestre ou année.';
export const REFUS_DESIGNATION_LIGNE = 'La désignation d’une ligne doit contenir entre 1 et 500 caractères, sans caractère de contrôle.';
export const REFUS_UNITE_LIGNE = 'L’unité d’une ligne contient au plus 40 caractères, sans caractère de contrôle.';

const refuser = (message: string): never => { throw new SaisieContratRecurrentInvalide(message); };

// Saisie d'une ligne. Aucune valeur par défaut (lecture retenue de « pas de valeurs par defaut ») : désignation,
// nature, quantité, prix, base du prix, taux de TVA et date de début sont exigés ; l'unité et le prix de la période
// sont facultatifs. Saisies décimales : règle commune (#394), aux échelles des colonnes (quantité au millième, prix au
// centime). Les règles qui dépendent du contrat (type, remise, périodicité) sont vérifiées par `creerLignes`.
export function lireLigne(valeur: unknown): LigneSaisie {
  const { item, ligne } = lireLigneSansDate(valeur);
  const dateDebut = dateIsoStricte(item.dateDebut) ?? refuser('La date de début d’une ligne doit être valide au format JJ-MM-AAAA.');
  return { ...ligne, dateDebut };
}

// La même saisie, sans la date de début : celle d'une ligne de l'abonnement porté par un devis (lot K-5a-1,
// devis/abonnement.ts), qui commence avec l'abonnement. La date d'une ligne de contrat se lit après ses autres champs.
export type LigneSaisieSansDate = Omit<LigneSaisie, 'dateDebut'>;
export function lireLigneSansDate(valeur: unknown): { item: Record<string, unknown>; ligne: LigneSaisieSansDate } {
  const item = (valeur && typeof valeur === 'object' && !Array.isArray(valeur) ? valeur : null) as Record<string, unknown> | null;
  if (!item) return refuser('Ligne de contrat invalide.');
  const designation = texteSansControle(item.designation, 1, 500)
    ?? refuser(REFUS_DESIGNATION_LIGNE);
  const nature = String(item.nature ?? '');
  if (!(NATURES_LIGNE as readonly string[]).includes(nature)) refuser('Choisissez la nature de la ligne : prestation ou article.');
  const quantite = nombreDecimalNonNegatif(item.quantite, 9, false, 3)
    ?? refuser('La quantité d’une ligne doit être un nombre positif, trois décimales au plus.');
  const prixUnitaireHt = nombreDecimalNonNegatif(item.prixUnitaireHt, 10, true);
  if (prixUnitaireHt === null || prixUnitaireHt > PLAFOND_MONTANT) refuser('Le prix unitaire HT d’une ligne doit être un montant positif ou nul, deux décimales au plus.');
  const periodePrix = String(item.periodePrix ?? '');
  if (!(PERIODES_PRIX as readonly string[]).includes(periodePrix)) refuser('Indiquez si le prix de la ligne est par mois ou par an.');
  const vide = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
  // Prix d'une période entière pour une unité, saisi à la main ; vide (ou absent), la ligne suit la remise du contrat.
  let prixPeriodeHt: number | null = null;
  if (!vide(item.prixPeriodeHt)) {
    prixPeriodeHt = nombreDecimalNonNegatif(item.prixPeriodeHt, 10, true);
    if (prixPeriodeHt === null || prixPeriodeHt > PLAFOND_MONTANT) refuser('Le prix de la période d’une ligne doit être un montant positif ou nul, deux décimales au plus, ou vide.');
  }
  if (vide(item.tauxTva)) refuser('Indiquez le taux de TVA de la ligne.');
  const tauxTva = nombreDecimalNonNegatif(item.tauxTva, 3, true);
  if (tauxTva === null || !estTauxTvaFrancais(tauxTva)) refuser(REFUS_TAUX_TVA);
  let unite: string | null = null;
  if (!vide(item.unite)) {
    unite = texteSansControle(item.unite, 1, 40) ?? refuser(REFUS_UNITE_LIGNE);
  }
  let catalogue: LigneSaisie['catalogue'] = null;
  const familleEnvoyee = item.catalogueFamille !== undefined && item.catalogueFamille !== null;
  const idEnvoye = item.catalogueId !== undefined && item.catalogueId !== null;
  if (familleEnvoyee || idEnvoye) {
    const famille = catalogueFamily(String(item.catalogueFamille ?? ''));
    const id = typeof item.catalogueId === 'string' ? item.catalogueId.trim() : '';
    if (!famille || !id) refuser('Référence au catalogue invalide : famille et fiche sont attendues ensemble.');
    if (NATURE_DE_FAMILLE[famille!] !== nature) refuser('La nature de la ligne ne correspond pas à la fiche du catalogue.');
    catalogue = { famille: famille!, id };
  }
  return { item, ligne: { designation, nature, quantite, prixUnitaireHt: prixUnitaireHt!, periodePrix, prixPeriodeHt, tauxTva: tauxTva!, unite, catalogue } };
}

// Lignes envoyées à la création d'un contrat : facultatives (un contrat sans ligne reste valide).
export function lireLignesCreation(valeur: unknown): LigneSaisie[] {
  if (valeur === undefined || valeur === null) return [];
  if (!Array.isArray(valeur)) return refuser('Les lignes du contrat doivent être une liste.');
  return valeur.map(lireLigne);
}

// Règles d'une ligne qui dépendent de son contrat (correctif des montants du 05-12-2026) : prix mensuel seulement sur un
// abonnement ; prix de période saisi seulement sur un contrat remisable, entre 0 et le prix mensuel × le nombre de mois
// de la période ; prix annuel refusé s'il rendait négative la régularisation d'une année entièrement couverte ; quantité
// entière sur une ligne de maintenance à prix mensuel (RC-6 A).
type ContratDeLigne = { id: string; dateDebut: Date; type: string; terme: string; periodiciteFacturationMois: number };
// Aussi vérifiées pour une ligne de l'abonnement porté par un devis (lot K-5a-1), d'après les conditions du devis.
export type ConditionsDeLigne = Pick<ContratDeLigne, 'type' | 'terme' | 'periodiciteFacturationMois'>;
const montantLisible = (centimes: bigint) => `${(Number(centimes) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
export function verifierLigneDuContrat(ligne: LigneSaisieSansDate, contrat: ConditionsDeLigne): void {
  if (contrat.type === 'ABONNEMENT' && ligne.periodePrix !== 'MOIS') refuser(REFUS_PRIX_ABONNEMENT_MENSUEL);
  if (contrat.type === 'MAINTENANCE' && ligne.periodePrix === 'MOIS' && !Number.isInteger(ligne.quantite)) refuser(REFUS_QUANTITE_ENTIERE_MENSUEL);
  if (ligne.prixPeriodeHt !== null) {
    if (!contratRemisable(contrat)) refuser(REFUS_PRIX_PERIODE_NON_REMISABLE);
    const maximum = prixPeriodeMaximumCentimes(ligne.prixUnitaireHt, contrat.periodiciteFacturationMois);
    if (BigInt(Math.round(ligne.prixPeriodeHt * 100)) > maximum) {
      refuser(`Le prix de la période d’une unité doit être compris entre 0,00 € et ${montantLisible(maximum)} HT, soit le prix mensuel × ${contrat.periodiciteFacturationMois} mois.`);
    }
  }
  if (ligne.periodePrix === 'AN' && regularisationAnnuelleNegative(ligne.quantite, ligne.prixUnitaireHt, contrat.periodiciteFacturationMois)) {
    refuser(messageRegularisationNegative(ligne.quantite, ligne.prixUnitaireHt, contrat.periodiciteFacturationMois));
  }
}

// Écrit les lignes d'un contrat, dans la transaction de l'appelant, qui a pris le verrou du contrat (ou vient de
// le créer). La copie du catalogue garde sa trace (référence, famille, identifiant) ; la fiche ne suit plus. Une
// fiche désactivée est refusée ; une main d'œuvre aussi (plusieurs prix de vente, à l'heure ou au jour, hors ou
// sous contrat : le choix de l'un d'eux serait une règle de montant non décidée ; confirmé par Nelson le 29-11-2026,
// « Main d'oeuvre du catalogue : refusé sur une ligne de contrat »).
// L'ordre suit le dernier de ce contrat.
// Référence recopiée d'une fiche du catalogue reprise par une ligne, ou null pour une ligne saisie : la fiche doit exister,
// être active et ne pas être une main d'œuvre. Aussi pour une ligne de l'abonnement porté par un devis (lot K-5a-1).
export async function referenceCatalogueLigne(tx: Prisma.TransactionClient, catalogue: LigneSaisie['catalogue']): Promise<string | null> {
  if (!catalogue) return null;
  const prestation = catalogue.famille === 'prestations';
  const delegues = { prestations: tx.cataloguePrestation, articles: tx.catalogueArticle, equipements: tx.catalogueEquipement };
  const fiche = await (delegues[catalogue.famille] as unknown as { findUnique: (args: unknown) => Promise<{ reference: string; actif: boolean; estMainOeuvre?: boolean } | null> })
    .findUnique({ where: { id: catalogue.id }, select: { reference: true, actif: true, ...(prestation ? { estMainOeuvre: true } : {}) } });
  if (!fiche || !fiche.actif) refuser('Fiche catalogue introuvable ou désactivée.');
  if (fiche!.estMainOeuvre) refuser('Une main d’œuvre du catalogue ne se reprend pas sur une ligne de contrat récurrent.');
  return fiche!.reference;
}
export async function creerLignes(tx: Prisma.TransactionClient, contrat: ContratDeLigne, lignes: LigneSaisie[], auteurId: string) {
  const derniere = await tx.contratRecurrentLigne.findFirst({ where: { contratRecurrentId: contrat.id }, orderBy: { ordre: 'desc' }, select: { ordre: true } });
  let ordre = derniere ? derniere.ordre + 1 : 0;
  const creees = [];
  for (const ligne of lignes) {
    if (new Date(ligne.dateDebut).getTime() < contrat.dateDebut.getTime()) refuser('Une ligne ne commence pas avant le contrat.');
    verifierLigneDuContrat(ligne, contrat);
    const reference = await referenceCatalogueLigne(tx, ligne.catalogue);
    creees.push(await tx.contratRecurrentLigne.create({ data: {
      contratRecurrentId: contrat.id, ordre, designation: ligne.designation, nature: ligne.nature, quantite: ligne.quantite,
      prixUnitaireHt: ligne.prixUnitaireHt, periodePrix: ligne.periodePrix, prixPeriodeHt: ligne.prixPeriodeHt, tauxTva: ligne.tauxTva, unite: ligne.unite,
      reference, catalogueFamille: ligne.catalogue?.famille ?? null, catalogueId: ligne.catalogue?.id ?? null,
      dateDebut: ligne.dateDebut, createdById: auteurId,
    } }));
    ordre += 1;
  }
  return creees;
}

const MOTIF_OBLIGATOIRE = 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.';
export const REFUS_TEXTE_CONTRAT_ANNULE = 'Un contrat récurrent annulé ne se modifie plus : le texte de ses lignes ne se corrige pas.';
export const REFUS_LIGNE_INCHANGEE = 'La ligne est inchangée.';

// Texte corrigé d'une ligne (réserve R-1168-1) : désignation exigée ; unité absente, inchangée ; null ou vide, retirée. Mêmes
// règles et messages que la saisie d'une ligne. Renvoie le message du refus, ou le texte lu.
export function lireTexteLigne(body: Record<string, unknown>): { refus: string } | { designation: string; unite?: string | null } {
  const designation = texteSansControle(body.designation, 1, 500);
  if (!designation) return { refus: REFUS_DESIGNATION_LIGNE };
  if (body.unite === undefined) return { designation };
  if (body.unite === null || (typeof body.unite === 'string' && body.unite.trim() === '')) return { designation, unite: null };
  const unite = texteSansControle(body.unite, 1, 40);
  return unite ? { designation, unite } : { refus: REFUS_UNITE_LIGNE };
}
// Réponse d'une écriture refusée sous verrou : statut HTTP et message (comme routes.ts).
type Refus = { statut: number; message: string };
const refus = (statut: number, message: string): { refus: Refus } => ({ refus: { statut, message } });
const UN_JOUR_MS = 24 * 60 * 60 * 1000;

export function enregistrerRoutesLignesContratsRecurrents(app: Express): void {
  // Ajout d'une ligne à un contrat actif, motivé (le journal exige un motif hors de la création). Depuis le lot CR-S3 (K-1b
  // Q3, réponse A de Nelson du 13-12-2026), refus (409) d'une ligne qui commencerait avant le premier jour de la dernière
  // période facturée du contrat ; une ligne qui commence dans cette période y est facturée par une facture complémentaire
  // (lecture restrictive, choix C4, à confirmer ; même garde en base). Avant CR-S3 : option C, borne au bloc civil.
  app.post('/api/contrats-recurrents/:id/lignes', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const ligne = lireLigne(body);
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({
          where: { id: paramId(req) }, select: {
            id: true, statut: true, dateDebut: true, type: true, terme: true, periodiciteFacturationMois: true, resiliationEffetLe: true,
          },
        });
        if (!contrat) return refus(404, 'Contrat récurrent introuvable.');
        if (contrat.statut !== 'ACTIF') return refus(409, 'Un contrat récurrent terminé ou annulé ne se modifie plus.');
        // Location financée (lot K-6a) : aucune ligne de prix (même garde en base).
        if (estLocation(contrat)) return refus(409, REFUS_LIGNES_LOCATION);
        // « Oui, la date d'effet arrête tout » (lot K-3a-2a) : aucune ligne ne commence après la date d'effet d'une résiliation
        // notée (même garde en base).
        if (contrat.resiliationEffetLe && new Date(ligne.dateDebut).getTime() > contrat.resiliationEffetLe.getTime()) {
          const effet = contrat.resiliationEffetLe.toISOString().slice(0, 10).split('-').reverse().join('-');
          return refus(409, `Une résiliation prend effet le ${effet} : aucune ligne ne commence après cette date.`);
        }
        const facturee = await refusAjoutLigneFacturee(tx, contrat, ligne.dateDebut);
        if (facturee) return refus(409, facturee);
        // Engagement restant facturé (lot K-3a-3a ; brouillon et facture annulée compris ; même garde en base) : une ligne
        // ajoutée changerait les sommes dues jusqu'au terme.
        if (await factureEngagementRestantExistante(tx, contrat.id)) return refus(409, 'L’engagement restant de ce contrat est facturé : aucune ligne ne s’ajoute.');
        const [creee] = await creerLignes(tx, contrat, [ligne], req.user!.id);
        await journaliserContratRecurrent(tx, req, 'AJOUT_LIGNE', contrat.id, null, creee, motif);
        return { ligne: creee };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.status(201).json(decimalToNumber(resultat.ligne));
    } catch (error) {
      if (error instanceof SaisieContratRecurrentInvalide) return res.status(400).json({ error: error.message });
      res.status(500).json({ error: 'Ajout de la ligne du contrat récurrent impossible.' });
    }
  });

  // Clôture d'une ligne : sa date de fin (dernier jour couvert, inclus), posée une seule fois, motivée. La veille
  // de sa date de début la retire sans aucun jour couvert (ligne saisie par erreur ; confirmé par Nelson le
  // 29-11-2026, « Date de fin : ok »). Depuis K-1b-1, la date de fin ne tombe pas avant la fin de la dernière échéance
  // facturée non annulée de la ligne (409 ; même garde en base) : la régularisation suivante serait négative.
  app.post('/api/contrats-recurrents/:id/lignes/:ligneId/cloture', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const dateFin = dateIsoStricte(body.dateFin);
      if (!dateFin) return res.status(400).json({ error: 'La date de fin de la ligne doit être valide au format JJ-MM-AAAA.' });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, select: { id: true, statut: true, resiliationJusquAuTerme: true, resiliationTermeLe: true } });
        if (!contrat) return refus(404, 'Contrat récurrent introuvable.');
        const ligne = await tx.contratRecurrentLigne.findFirst({ where: { id: String(req.params.ligneId), contratRecurrentId: contrat.id } });
        if (!ligne) return refus(404, 'Ligne du contrat récurrent introuvable.');
        if (contrat.statut !== 'ACTIF') return refus(409, 'Un contrat récurrent terminé ou annulé ne se modifie plus.');
        if (ligne.dateFin) return refus(409, 'Cette ligne est déjà clôturée.');
        if (new Date(dateFin).getTime() < ligne.dateDebut.getTime() - UN_JOUR_MS) {
          return refus(400, 'La date de fin d’une ligne est au plus tôt la veille de sa date de début (ligne retirée sans aucun jour couvert).');
        }
        // Facturation jusqu'au terme (lot K-3a-3a ; B4 du contrôle du cadrage ; même garde en base) : une ligne close avant le
        // terme changerait l'engagement restant ; la clôture du contrat clôt les lignes ouvertes au terme.
        if (contrat.resiliationJusquAuTerme && contrat.resiliationTermeLe && new Date(dateFin).getTime() < contrat.resiliationTermeLe.getTime()) {
          const terme = contrat.resiliationTermeLe.toISOString().slice(0, 10).split('-').reverse().join('-');
          return refus(409, `La résiliation est notée avec la facturation jusqu’au terme, le ${terme} : une ligne ne se clôt pas avant ce jour.`);
        }
        const facturee = await refusClotureLigneFacturee(tx, ligne.id, dateFin);
        if (facturee) return refus(409, facturee);
        const maj = await tx.contratRecurrentLigne.update({ where: { id: ligne.id }, data: { dateFin } });
        await journaliserContratRecurrent(tx, req, 'CLOTURE_LIGNE', contrat.id, ligne, maj, motif);
        return { ligne: maj };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(decimalToNumber(resultat.ligne));
    } catch (error) {
      res.status(500).json({ error: 'Clôture de la ligne du contrat récurrent impossible.' });
    }
  });

  // Correction du seul texte d'une ligne (réserve R-1168-1 ; réponse de Nelson du 02-01-2027, « Corriger le seul texte de la
  // ligne ») : désignation et unité, motivée, journalisée, sans toucher ni prix ni dates. Toute ligne d'un contrat actif ou
  // terminé (un contrat terminé se facture encore), ouverte ou close, facturée ou non (choix par défaut, à confirmer) ; refus
  // pour un contrat annulé, où plus rien ne se facture (même garde en base). Les factures émises et les brouillons déjà créés
  // gardent leur copie : le texte corrigé vaut pour les factures à venir (échéances, engagement restant, augmentations).
  // Ordre des refus : garde, motif (400), saisie (400), contrat puis ligne introuvables (404), contrat annulé (409), texte
  // inchangé (409).
  app.patch('/api/contrats-recurrents/:id/lignes/:ligneId/texte', requireAuth, requireGestionContratsRecurrents, async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const motif = motifContratValide(body.motif);
      if (!motif) return res.status(400).json({ error: MOTIF_OBLIGATOIRE });
      const texte = lireTexteLigne(body);
      if ('refus' in texte) return res.status(400).json({ error: texte.refus });
      const resultat = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, paramId(req));
        const contrat = await tx.contratRecurrent.findUnique({ where: { id: paramId(req) }, select: { id: true, statut: true } });
        if (!contrat) return refus(404, 'Contrat récurrent introuvable.');
        const ligne = await tx.contratRecurrentLigne.findFirst({ where: { id: String(req.params.ligneId), contratRecurrentId: contrat.id } });
        if (!ligne) return refus(404, 'Ligne du contrat récurrent introuvable.');
        if (contrat.statut !== 'ACTIF' && contrat.statut !== 'TERMINE') return refus(409, REFUS_TEXTE_CONTRAT_ANNULE);
        const unite = texte.unite === undefined ? ligne.unite : texte.unite;
        if (texte.designation === ligne.designation && unite === ligne.unite) return refus(409, REFUS_LIGNE_INCHANGEE);
        const maj = await tx.contratRecurrentLigne.update({ where: { id: ligne.id }, data: { designation: texte.designation, unite } });
        await journaliserContratRecurrent(tx, req, 'CORRECTION_TEXTE_LIGNE', contrat.id, ligne, maj, motif);
        return { ligne: maj };
      });
      if ('refus' in resultat) return res.status(resultat.refus.statut).json({ error: resultat.refus.message });
      res.json(decimalToNumber(resultat.ligne));
    } catch {
      res.status(500).json({ error: 'Correction du texte de la ligne du contrat récurrent impossible.' });
    }
  });
}
