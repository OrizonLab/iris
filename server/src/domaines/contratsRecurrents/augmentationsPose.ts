import type { Express } from 'express';
import { Prisma } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents } from '../../http/gardes';
import { FUSEAU_HORAIRE_PAR_DEFAUT, aujourdHuiEntreprise, dateSeuleEnJourCivil, jourCivilEntreprise } from '../../commun/dates';
import { decimalToNumber } from '../../commun/montants';
import { COMPTE_SYSTEME_ID } from '../../droits/roles';
import { journaliserContratRecurrent, verrouillerContratRecurrent } from './metier';
import { finEngagement } from './echeancier';
import { premierJourDernierePeriodeFacturee } from './facturationCalcul';
import {
  type Augmentation, type ContratPourAugmentation, type LignePourAugmentation, type RaisonSansAugmentation, MESSAGES_SANS_AUGMENTATION,
  evaluerAugmentation, lignesAvecAugmentations, premiereAnneeAugmentable, premierJanvier, texteCentimes, veille,
} from './augmentation';

// Pose des augmentations annuelles des abonnements (lot (k), K-4b ; réponses de Nelson du 21-12-2026, dont « Oui, les huit
// choix prudents » à 13:21:39 UTC ; règles dans augmentation.ts). Une augmentation due à la date d'effet de l'année en cours
// (le 1er janvier du jour civil de la société) est posée, sous le verrou du contrat :
// - par la tâche des augmentations, au démarrage puis toutes les heures (compte système « Iris (automatique) ») ;
// - à la création d'une facture d'échéance du contrat, avant le calcul de la facture (le compte qui la crée) ;
// et calculée sans rien écrire par l'aperçu de cette facture et par l'échéancier (lignesAvecAugmentations), qui montrent
// ainsi ce que la création posera. Poser une augmentation : clore la ligne la veille de la date d'effet, ouvrir une ligne
// nouvelle qui la reprend au nouveau prix à partir de cette date (désignation, nature, quantité, TVA, unité, référence et
// fiche du catalogue recopiées telles quelles, sans relire le catalogue), et écrire l'entrée AUGMENTATION_LIGNE au journal du
// contrat, avec un motif écrit par Iris. Aucune pièce émise n'est touchée ; la pose est sans effet une seconde fois (la ligne
// augmentée a une date de fin ; la nouvelle attend douze mois).

const jour = (valeur: Date | string) => dateSeuleEnJourCivil(valeur);
const enDate = (j: string) => new Date(`${j}T00:00:00.000Z`);
const jourFr = (j: string) => j.split('-').reverse().join('-');
const pourcentFr = (centiemes: bigint) => `${(Number(centiemes) / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`;

type ContratLu = Prisma.ContratRecurrentGetPayload<{ include: { lignes: true } }>;

export async function fuseauSociete(db: Pick<Prisma.TransactionClient, 'companySettings'>): Promise<string> {
  const societe = await db.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
  return societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
}

// Données de l'évaluation, lues en base : jour de création de chaque ligne et du dernier changement de taux (création du
// contrat ou dernière entrée MODIFICATION_TAUX_AUGMENTATION de son journal), au fuseau de la société ; dernier jour facturé de chaque ligne et premier jour de la dernière période facturée du contrat (échéances non
// annulées, brouillons compris) ; fin de la facturation d'un engagement sans reconduction.
async function lireContexte(tx: Prisma.TransactionClient, contrat: ContratLu, fuseau: string) {
  const echeances = await tx.echeanceFacturee.findMany({
    where: { contratRecurrentId: contrat.id, annulee: false }, select: { contratRecurrentLigneId: true, periodeDebut: true, fin: true },
  });
  const dernierParLigne = new Map<string, string>();
  for (const e of echeances) {
    const fin = jour(e.fin);
    const actuel = dernierParLigne.get(e.contratRecurrentLigneId);
    if (!actuel || fin > actuel) dernierParLigne.set(e.contratRecurrentLigneId, fin);
  }
  // Dernier changement de taux : la dernière modification motivée (journal du contrat, ajout seul), sinon la création du contrat.
  const changement = await tx.journalSaisieChantier.findFirst({
    where: { contratRecurrentId: contrat.id, cible: 'CONTRAT_RECURRENT', action: 'MODIFICATION_TAUX_AUGMENTATION' },
    orderBy: { createdAt: 'desc' }, select: { createdAt: true },
  });
  const contexte: ContratPourAugmentation = {
    type: contrat.type, statut: contrat.statut, tauxAugmentation: contrat.tauxAugmentation, periodiciteFacturationMois: contrat.periodiciteFacturationMois,
    jourTauxDepuis: jourCivilEntreprise(changement && changement.createdAt > contrat.createdAt ? changement.createdAt : contrat.createdAt, fuseau),
    finFacturation: contrat.reconductionTacite === false ? finEngagement(contrat.dateDebut, contrat.dureeEngagementMois) : null,
    premierJourDernierePeriodeFacturee: premierJourDernierePeriodeFacturee([...new Set(echeances.map((e) => jour(e.periodeDebut)))]),
  };
  const lignes: LignePourAugmentation[] = contrat.lignes.map((l) => ({
    id: l.id, dateDebut: jour(l.dateDebut), dateFin: l.dateFin ? jour(l.dateFin) : null, prixUnitaireHt: l.prixUnitaireHt, prixPeriodeHt: l.prixPeriodeHt,
    jourCreation: jourCivilEntreprise(l.createdAt, fuseau), dernierJourFacture: dernierParLigne.get(l.id) ?? null,
  }));
  return { contexte, lignes };
}

// Augmentations dues à la date d'effet de l'année du jour `aujourdhui`, et lignes exclues par un choix (alertes).
export async function augmentationsDues(tx: Prisma.TransactionClient, contrat: ContratLu, aujourdhui: string, fuseau: string) {
  const dateEffet = premierJanvier(Number(aujourdhui.slice(0, 4)));
  const { contexte, lignes } = await lireContexte(tx, contrat, fuseau);
  const dues: Augmentation[] = [];
  const sans: { ligneId: string; raison: RaisonSansAugmentation }[] = [];
  for (const ligne of lignes) {
    const evaluation = evaluerAugmentation(ligne, contexte, dateEffet);
    if (evaluation.statut === 'DUE') dues.push(evaluation.augmentation);
    else if (evaluation.statut === 'SANS_AUGMENTATION') sans.push({ ligneId: ligne.id, raison: evaluation.raison });
  }
  return { dateEffet, dues, sans };
}

// Contrat tel qu'il sera une fois posées les augmentations dues de l'année (lignesAvecAugmentations), pour l'aperçu d'une
// facture d'échéance et l'échéancier, avec ce que l'écran en dit : taux, prochaine date d'effet (le 1er janvier qui vient) et
// alertes des lignes exclues cette année par un choix (3, 4 ou 6). Rien n'est écrit. Hors d'un abonnement actif à taux non
// nul : le contrat tel quel, sans information.
export type InfoAugmentation = {
  tauxAugmentation: number; prochaineDateEffet: string; dues: { ligneId: string; dateEffet: string }[];
  alertes: { ligneId: string; designation: string; dateEffet: string; message: string }[];
};
export async function avecAugmentationsDues<C extends ContratLu>(tx: Prisma.TransactionClient, contrat: C, aujourdhui: string): Promise<{ contrat: C; augmentation: InfoAugmentation | null }> {
  if (contrat.type !== 'ABONNEMENT' || contrat.statut !== 'ACTIF' || contrat.tauxAugmentation === null || Number(contrat.tauxAugmentation) <= 0) {
    return { contrat, augmentation: null };
  }
  const { dateEffet, dues, sans } = await augmentationsDues(tx, contrat, aujourdhui, await fuseauSociete(tx));
  const designation = (id: string) => contrat.lignes.find((l) => l.id === id)?.designation ?? '';
  return {
    contrat: { ...contrat, lignes: lignesAvecAugmentations(contrat.lignes, dues) },
    augmentation: {
      tauxAugmentation: Number(contrat.tauxAugmentation), prochaineDateEffet: premierJanvier(Number(aujourdhui.slice(0, 4)) + 1),
      dues: dues.map((a) => ({ ligneId: a.ligneId, dateEffet: a.dateEffet })),
      alertes: sans.map(({ ligneId, raison }) => ({ ligneId, designation: designation(ligneId), dateEffet, message: MESSAGES_SANS_AUGMENTATION[raison] })),
    },
  };
}

// Pose les augmentations dues d'un contrat, dans la transaction de l'appelant, qui a pris le verrou du contrat. `req` null :
// le compte système, pour la tâche des augmentations ou, `origine` FACTURATION_AUTOMATIQUE, à la création d'une facture par
// la facturation automatique (lot K-2a ; N11 du contrôle avant le code de K-2). Rend le nombre de lignes augmentées.
export async function poserAugmentations(
  tx: Prisma.TransactionClient, contratId: string, aujourdhui: string, req: AuthRequest | null, origine?: 'FACTURATION_AUTOMATIQUE',
): Promise<number> {
  const contrat = await tx.contratRecurrent.findUnique({ where: { id: contratId }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
  if (!contrat || contrat.type !== 'ABONNEMENT' || contrat.statut !== 'ACTIF') return 0;
  const { dues } = await augmentationsDues(tx, contrat, aujourdhui, await fuseauSociete(tx));
  if (!dues.length) return 0;
  const parId = new Map(contrat.lignes.map((l) => [l.id, l]));
  let ordre = contrat.lignes.reduce((m, l) => Math.max(m, l.ordre), -1);
  // Auteur de la ligne nouvelle (createdById est obligatoire) : le compte qui crée la facture, ou le compte système.
  const auteurId = req ? req.user!.id : COMPTE_SYSTEME_ID;
  for (const a of dues) {
    const ancienne = parId.get(a.ligneId)!;
    const close = await tx.contratRecurrentLigne.update({ where: { id: ancienne.id }, data: { dateFin: enDate(veille(a.dateEffet)) } });
    ordre += 1;
    const nouvelle = await tx.contratRecurrentLigne.create({ data: {
      contratRecurrentId: contrat.id, ordre, designation: ancienne.designation, nature: ancienne.nature, quantite: ancienne.quantite,
      prixUnitaireHt: texteCentimes(a.nouveauPrixUnitaireCentimes), periodePrix: ancienne.periodePrix,
      prixPeriodeHt: a.nouveauPrixPeriodeCentimes === null ? null : texteCentimes(a.nouveauPrixPeriodeCentimes),
      tauxTva: ancienne.tauxTva, unite: ancienne.unite, reference: ancienne.reference, catalogueFamille: ancienne.catalogueFamille,
      catalogueId: ancienne.catalogueId, dateDebut: enDate(a.dateEffet), createdById: auteurId,
    } });
    const motif = `Augmentation annuelle de ${pourcentFr(a.tauxCentiemes)} au ${jourFr(a.dateEffet)} (taux du contrat), posée ${req ? 'à la création d’une facture d’échéance' : origine === 'FACTURATION_AUTOMATIQUE' ? 'par la facturation automatique' : 'par la tâche des augmentations'}.`;
    await journaliserContratRecurrent(tx, req, 'AUGMENTATION_LIGNE', contrat.id, ancienne, {
      tauxAugmentation: Number(a.tauxCentiemes) / 100, dateEffet: a.dateEffet, ligneCloturee: close, nouvelleLigne: nouvelle,
    }, motif);
  }
  return dues.length;
}

// --- Tâche des augmentations ---

// Un passage : chaque abonnement actif à taux non nul, dans sa propre transaction, sous son verrou ; un contrat en échec est
// signalé sans empêcher les autres. `aujourdhui` : pour les tests (sinon, le jour civil de la société).
export async function poserAugmentationsDues(options: { aujourdhui?: string } = {}): Promise<{ lignes: number; contrats: number; erreurs: number }> {
  const aujourdhui = options.aujourdhui ?? aujourdHuiEntreprise(await fuseauSociete(prisma));
  const contrats = await prisma.contratRecurrent.findMany({
    where: { type: 'ABONNEMENT', statut: 'ACTIF', tauxAugmentation: { gt: 0 } }, select: { id: true }, orderBy: { createdAt: 'asc' },
  });
  let lignes = 0;
  let touches = 0;
  let erreurs = 0;
  for (const { id } of contrats) {
    try {
      const posees = await transactionVerifiee(async (tx) => {
        await verrouillerContratRecurrent(tx, id);
        return poserAugmentations(tx, id, aujourdhui, null);
      });
      lignes += posees;
      if (posees) touches += 1;
    } catch (error) {
      erreurs += 1;
      console.error(`[AUGMENTATIONS] Contrat ${id} : pose impossible, nouvel essai au prochain passage :`, error);
    }
  }
  return { lignes, contrats: touches, erreurs };
}

// Intervalle des passages : une heure (le 1er janvier, la pose suit minuit d'une heure au plus ; une facture créée entre-temps
// pose elle-même ses augmentations). Choix par défaut, à confirmer.
export const INTERVALLE_AUGMENTATIONS_MS = 60 * 60_000;

// Premier passage au démarrage, puis toutes les heures ; le minuteur ne retient pas le processus (unref).
export function demarrerAugmentationsAbonnements(): NodeJS.Timeout {
  let enCours = false;
  const passer = async () => {
    if (enCours) return;
    enCours = true;
    try {
      const bilan = await poserAugmentationsDues();
      if (bilan.lignes) console.log(`[AUGMENTATIONS] ${bilan.lignes} ligne(s) augmentée(s) sur ${bilan.contrats} abonnement(s).`);
    } catch (error) {
      console.error('[AUGMENTATIONS] Passage impossible, nouvel essai au prochain passage :', error);
    } finally {
      enCours = false;
    }
  };
  void passer();
  const minuteur = setInterval(() => void passer(), INTERVALLE_AUGMENTATIONS_MS);
  minuteur.unref();
  return minuteur;
}

// --- Liste des augmentations à venir (cadrage de K-4, point 7) ---

// Pour chaque ligne en cours d'un abonnement actif à taux non nul : l'augmentation de l'année en cours qui n'est pas posée
// (exclue par un choix, ou en attente du prochain passage de la tâche), puis la prochaine augmentation prévue, calculée au taux
// et au prix en cours (rien n'est enregistré ; le prix réel sera calculé à la pose, au taux alors en vigueur). Pour que la
// société informe ses clients (aucun envoi automatique). Mêmes droits que le registre.
export function enregistrerRouteAugmentations(app: Express): void {
  app.get('/api/contrats-recurrents/augmentations', requireAuth, requireGestionContratsRecurrents, async (_req, res) => {
    try {
      const resultat = await transactionVerifiee(async (tx) => {
        const fuseau = await fuseauSociete(tx);
        const aujourdhui = aujourdHuiEntreprise(fuseau);
        const annee = Number(aujourdhui.slice(0, 4));
        const contrats = await tx.contratRecurrent.findMany({
          where: { type: 'ABONNEMENT', statut: 'ACTIF', tauxAugmentation: { gt: 0 } },
          include: { lignes: { orderBy: { ordre: 'asc' } }, client: { select: { id: true, raisonSociale: true, typeClient: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        const lignes = [];
        for (const contrat of contrats) {
          const { contexte, lignes: aEvaluer } = await lireContexte(tx, contrat, fuseau);
          for (const ligne of aEvaluer) {
            if (ligne.dateFin !== null && ligne.dateFin < premierJanvier(annee)) continue;
            const source = contrat.lignes.find((l) => l.id === ligne.id)!;
            const base = {
              contrat: { id: contrat.id, libelle: contrat.libelle, tauxAugmentation: contrat.tauxAugmentation },
              client: contrat.client, ligne: { id: ligne.id, designation: source.designation, quantite: source.quantite, prixUnitaireHt: source.prixUnitaireHt, prixPeriodeHt: source.prixPeriodeHt },
            };
            // Année en cours : augmentation due non posée (tâche à venir) ou exclue par un choix.
            const courante = evaluerAugmentation(ligne, contexte, premierJanvier(annee));
            if (courante.statut === 'DUE') lignes.push({ ...base, ...prevue(courante.augmentation), etat: 'A_POSER', message: 'Augmentation due, posée au prochain passage de la tâche ou à la prochaine facture.' });
            else if (courante.statut === 'SANS_AUGMENTATION') lignes.push({ ...base, dateEffet: premierJanvier(annee), etat: 'NON_POSEE', raison: courante.raison, message: MESSAGES_SANS_AUGMENTATION[courante.raison] });
            // Prochaine augmentation : le premier 1er janvier à venir où la ligne a douze mois. Si l'augmentation de l'année
            // n'est pas encore posée, la suivante part de la ligne telle que la pose l'ouvrira (nouveau prix, dès la date
            // d'effet, créée aujourd'hui, sans échéance facturée).
            const ouverte: LignePourAugmentation = courante.statut !== 'DUE' ? ligne : {
              ...ligne, dateDebut: courante.augmentation.dateEffet, dateFin: null, jourCreation: aujourdhui, dernierJourFacture: null,
              prixUnitaireHt: texteCentimes(courante.augmentation.nouveauPrixUnitaireCentimes),
              prixPeriodeHt: courante.augmentation.nouveauPrixPeriodeCentimes === null ? null : texteCentimes(courante.augmentation.nouveauPrixPeriodeCentimes),
            };
            const prochaine = premierJanvier(Math.max(annee + 1, premiereAnneeAugmentable(ouverte.dateDebut)));
            const suivante = evaluerAugmentation(ouverte, contexte, prochaine);
            if (suivante.statut === 'DUE') lignes.push({ ...base, ...prevue(suivante.augmentation), etat: 'PREVUE', message: null });
            else if (suivante.statut === 'SANS_AUGMENTATION' && courante.statut !== 'SANS_AUGMENTATION') {
              lignes.push({ ...base, dateEffet: prochaine, etat: 'SANS_AUGMENTATION', raison: suivante.raison, message: MESSAGES_SANS_AUGMENTATION[suivante.raison] });
            }
          }
        }
        return { aujourdhui, lignes };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      res.json(decimalToNumber(resultat));
    } catch (error) {
      res.status(500).json({ error: 'Lecture des augmentations à venir impossible.' });
    }
  });
}

const prevue = (a: Augmentation) => ({
  dateEffet: a.dateEffet, tauxAugmentation: Number(a.tauxCentiemes) / 100,
  prixUnitaireHt: Number(a.prixUnitaireCentimes) / 100, nouveauPrixUnitaireHt: Number(a.nouveauPrixUnitaireCentimes) / 100,
  prixPeriodeHt: a.prixPeriodeCentimes === null ? null : Number(a.prixPeriodeCentimes) / 100,
  nouveauPrixPeriodeHt: a.nouveauPrixPeriodeCentimes === null ? null : Number(a.nouveauPrixPeriodeCentimes) / 100,
});
