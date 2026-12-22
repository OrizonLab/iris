import type { Express } from 'express';
import { Prisma, type ExecutionFacturationAutomatique } from '@prisma/client';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireGestionContratsRecurrents, requireGestionFactures } from '../../http/gardes';
import { COMPTE_SYSTEME_ID, NOM_COMPTE_SYSTEME, ROLE_SYSTEME } from '../../droits/roles';
import { dateFrancaise, dateSeuleEnJourCivil, jourCivilEntreprise } from '../../commun/dates';
import { FactureInvalideError, decimalToNumber } from '../../commun/montants';
import { verrouillerParametrageComptable } from '../comptabilite/metier';
import { FactureRattachementRefuse } from '../factures/metier';
import { facturesVisibles } from '../factures/droits';
import { emettreBrouillon, reponseErreurEmission, reponseRefusEmission } from '../factures/emission';
import { verrouillerContratRecurrent } from './metier';
import { avecAugmentationsDues, fuseauSociete } from './augmentationsPose';
import { EcheancierHorsLimites, calculerEcheancier } from './echeancier';
import { creerFactureEcheance, echeancierAvecFacturation } from './facturation';

// --- Facturation automatique des contrats récurrents (lot (k), K-2a) ---
// Réponses de Nelson du 22-12-2026 aux cartes du cadrage (issue #980) : « Préparer et émettre » (07:06:41 UTC), « Le jour de
// la date prévue » (07:06:48), « La date du jour de l'émission » (07:07:01), « Tous les contrats récurrents » (07:07:06),
// « Les lister, à facturer à la main » (07:07:11). Sur le modèle de la génération des visites (contrats/generation.ts) :
// une fois par jour civil de la société, côté serveur et sans IA, au nom du compte système « Iris (automatique) ».
// - Périodes facturées : celles de chaque contrat récurrent non annulé (abonnement ou maintenance au forfait) dont la date
//   de facturation prévue est arrivée et tombe au plus tôt le jour d'activation (Parametres.facturationAutomatiqueDepuis), et
//   qui n'ont jamais porté de facture : ni brouillon, ni facture émise, réglée ou annulée, ni brouillon abandonné. Une période
//   abandonnée ou annulée, ou en partie facturée (facture complémentaire), reste à facturer à la main (choix C1 et C3 de K-2,
//   à confirmer ; B3 du contrôle avant le code).
// - Chaque période dans sa propre transaction (R-K2-3 de l'avis de l'expert-comptable) : création de la facture par la
//   fonction de la création à la demande (augmentations dues posées d'abord, mêmes contrôles et même calcul ; datée du jour
//   civil de la société, échéance de paiement à ce jour plus le délai des paramètres), puis émission par la fonction de
//   POST /api/factures/:id/emettre. Un refus annule la transaction : aucune facture, aucun numéro consommé ; la période est
//   consignée avec son motif (choix C5, à confirmer) ; elle reste due : le passage du lendemain la reprend, et elle peut se
//   facturer à la main. Une erreur technique est consignée sans détail et met le passage en échec (alerte).
// - Iris n'envoie rien : l'état liste les factures émises par Iris à envoyer au client le jour même (R-K2-3 de l'avis), avec
//   une alerte pour celles qui ne l'ont pas été, et toutes les périodes dues sans facture (R-K2-6).

export type PeriodeRefusee = { contratId: string; libelle: string; client: string; periodeDebut: string | null; motif: string };
export type ErreurPeriode = { contratId: string | null; libelle: string | null; periodeDebut: string | null; message: string };
export class FacturationAutomatiqueDesactivee extends Error {}
export const REFUS_FACTURATION_AUTOMATIQUE_DESACTIVEE = 'La facturation automatique des contrats récurrents est désactivée : un administrateur doit d’abord l’activer.';

const MS_PAR_JOUR = 86_400_000;
// Un passage resté « en cours » plus longtemps a été interrompu (serveur arrêté, base perdue).
export const DUREE_MAX_PASSAGE_MS = 60 * 60_000;
// Intervalle des vérifications du minuteur, comme la génération des visites : le passage du jour a lieu à la première
// vérification du jour civil de la société.
export const INTERVALLE_VERIFICATION_MS = 15 * 60_000;
const ERREUR_TECHNIQUE = 'Période non facturée : erreur technique, détaillée dans le journal du serveur.';
// Statuts de facturation d'une période due sans facture vivante pour toutes ses lignes (facturation.ts, facturationDePeriode).
const STATUTS_SANS_FACTURE = new Set(['A_FACTURER', 'ANNULEE_A_REFACTURER', 'COMPLEMENT_A_FACTURER']);

const jour = (valeur: Date | string) => dateSeuleEnJourCivil(valeur);
const enDate = (j: string) => new Date(`${j}T00:00:00.000Z`);

class RefusPeriode extends Error {}

async function lireDepuis(): Promise<string | null> {
  const parametres = await prisma.parametres.findUnique({ where: { id: 'singleton' }, select: { facturationAutomatiqueDepuis: true } });
  return parametres?.facturationAutomatiqueDepuis ? jour(parametres.facturationAutomatiqueDepuis) : null;
}

type Candidat = { contratId: string; libelle: string; client: string; periodeDebut: string; dateFacturationPrevue: string; rang: number };

// Périodes à facturer au jour `aujourdhui` : date prévue arrivée, au plus tôt le jour d'activation, jamais facturée. Un
// contrat dont l'échéancier ne se calcule pas (trop long ou hors limites) est consigné comme refusé, sans période.
async function periodesAFacturer(aujourdhui: string, depuis: string, refusees: PeriodeRefusee[]): Promise<Candidat[]> {
  const contrats = await prisma.contratRecurrent.findMany({
    where: { statut: { not: 'ANNULE' } },
    include: { lignes: { orderBy: { ordre: 'asc' } }, client: { select: { raisonSociale: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const candidats: Candidat[] = [];
  for (const [rang, contrat] of contrats.entries()) {
    let periodes;
    try {
      periodes = calculerEcheancier(contrat, contrat.lignes, aujourdhui).periodes;
    } catch (error) {
      if (!(error instanceof EcheancierHorsLimites)) throw error;
      refusees.push({ contratId: contrat.id, libelle: contrat.libelle, client: contrat.client.raisonSociale, periodeDebut: null, motif: error.message });
      continue;
    }
    const dues = periodes.filter((p) => p.dateFacturationPrevue <= aujourdhui && p.dateFacturationPrevue >= depuis);
    if (!dues.length) continue;
    const facturees = await prisma.facture.findMany({
      where: { contratRecurrentId: contrat.id, type: 'FACTURE', echeanceDebut: { in: dues.map((p) => enDate(p.debut)) } }, select: { echeanceDebut: true },
    });
    const dejaFacturees = new Set(facturees.map((f) => jour(f.echeanceDebut!)));
    for (const periode of dues) {
      if (dejaFacturees.has(periode.debut)) continue;
      candidats.push({ contratId: contrat.id, libelle: contrat.libelle, client: contrat.client.raisonSociale, periodeDebut: periode.debut, dateFacturationPrevue: periode.dateFacturationPrevue, rang });
    }
  }
  // Ordre des factures, donc des numéros : date prévue, puis ancienneté du contrat, puis période.
  return candidats.sort((a, b) => a.dateFacturationPrevue.localeCompare(b.dateFacturationPrevue) || a.rang - b.rang || a.periodeDebut.localeCompare(b.periodeDebut));
}

// Crée et émet la facture d'une période, dans sa propre transaction. Rend true si la facture est émise, false si la période
// a reçu une facture entre la lecture des candidats et le verrou (rien à faire). Lève RefusPeriode pour un refus métier.
async function facturerPeriode(candidat: Candidat): Promise<boolean> {
  try {
    return await transactionVerifiee(async (tx) => {
      // Ordre des verrous : le paramétrage comptable (pris par l'émission), puis le contrat (pris par la création), pour ne
      // jamais croiser une émission à la demande, qui prend le premier avant de relire le contrat.
      await verrouillerParametrageComptable(tx);
      await verrouillerContratRecurrent(tx, candidat.contratId);
      const deja = await tx.facture.count({ where: { contratRecurrentId: candidat.contratId, type: 'FACTURE', echeanceDebut: enDate(candidat.periodeDebut) } });
      if (deja) return false;
      const creee = await creerFactureEcheance(tx, candidat.contratId, candidat.periodeDebut, { automatique: true }, { systeme: true });
      const emise = await emettreBrouillon(tx, creee.id, { id: creee.id }, COMPTE_SYSTEME_ID);
      if ('erreur' in emise) throw new RefusPeriode(reponseRefusEmission(emise).message);
      return true;
    });
  } catch (error) {
    if (error instanceof RefusPeriode) throw error;
    if (error instanceof FactureRattachementRefuse || error instanceof FactureInvalideError) throw new RefusPeriode(error.message);
    const refus = reponseErreurEmission(error);
    if (refus) throw new RefusPeriode(refus.message);
    throw error;
  }
}

// Passage de la facturation automatique. Automatique : au plus un par jour civil de la société (la clé du jour est unique) ;
// rend null si le réglage est vide ou si le passage du jour a déjà eu lieu. Manuel : lancé par l'administration ou
// l'assistante technique, à tout moment ; refusé si le réglage est vide. Les factures sont au nom du compte système dans les
// deux cas ; le passage, au nom de son auteur.
export async function executerFacturationAutomatique(
  declenchement: { type: 'AUTOMATIQUE' } | { type: 'MANUEL'; req: AuthRequest },
  instant = new Date(),
): Promise<ExecutionFacturationAutomatique | null> {
  const depuis = await lireDepuis();
  if (depuis === null) {
    if (declenchement.type === 'AUTOMATIQUE') return null;
    throw new FacturationAutomatiqueDesactivee(REFUS_FACTURATION_AUTOMATIQUE_DESACTIVEE);
  }
  const aujourdhui = jourCivilEntreprise(instant, await fuseauSociete(prisma));
  const req = declenchement.type === 'MANUEL' ? declenchement.req : null;
  let execution: ExecutionFacturationAutomatique;
  try {
    execution = await prisma.executionFacturationAutomatique.create({ data: {
      jour: enDate(aujourdhui), declenchement: declenchement.type, cleJourAutomatique: req ? null : aujourdhui,
      auteurId: req ? req.user!.id : COMPTE_SYSTEME_ID, auteurNom: req ? req.user!.name : NOM_COMPTE_SYSTEME,
    } });
  } catch (error) {
    if (!req && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
    throw error;
  }

  const periodesRefusees: PeriodeRefusee[] = [];
  const erreurs: ErreurPeriode[] = [];
  let facturesEmises = 0;
  try {
    for (const candidat of await periodesAFacturer(aujourdhui, depuis, periodesRefusees)) {
      try {
        if (await facturerPeriode(candidat)) facturesEmises += 1;
      } catch (error) {
        if (error instanceof RefusPeriode) {
          periodesRefusees.push({ contratId: candidat.contratId, libelle: candidat.libelle, client: candidat.client, periodeDebut: candidat.periodeDebut, motif: error.message });
        } else {
          console.error(`[FACTURATION AUTOMATIQUE] Contrat ${candidat.contratId}, période du ${candidat.periodeDebut} non facturée :`, error);
          erreurs.push({ contratId: candidat.contratId, libelle: candidat.libelle, periodeDebut: candidat.periodeDebut, message: ERREUR_TECHNIQUE });
        }
      }
    }
  } catch (error) {
    console.error('[FACTURATION AUTOMATIQUE] Lecture des contrats impossible :', error);
    erreurs.push({ contratId: null, libelle: null, periodeDebut: null, message: 'Lecture des contrats impossible : erreur technique, détaillée dans le journal du serveur.' });
  }
  return prisma.executionFacturationAutomatique.update({
    where: { id: execution.id },
    data: {
      fin: new Date(), statut: erreurs.length ? 'ECHEC' : 'REUSSIE', facturesEmises,
      periodesRefusees: periodesRefusees as Prisma.InputJsonValue, erreurs: erreurs as Prisma.InputJsonValue,
    },
  });
}

// Le minuteur tourne sauf si FACTURATION_AUTOMATIQUE vaut 0 : les tests de bout en bout et l'outil de comparaison du rendu
// l'arrêtent, pour qu'aucune facture ne s'émette pendant qu'ils tournent. Les passages manuels restent possibles.
export function minuteurFacturationActif(): boolean {
  return process.env.FACTURATION_AUTOMATIQUE?.trim() !== '0';
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

// Alerte de l'état, ou null, par ordre : dernier passage en échec ; dernier passage interrompu ; minuteur actif sans passage
// automatique ni aujourd'hui ni hier alors qu'il y en a déjà eu un (ces trois-là, seulement quand la facturation automatique
// est active) ; factures émises par Iris qui n'ont pas été envoyées le jour de leur émission (R-K2-3).
export function alerteFacturationAutomatique(etat: {
  depuis: string | null; minuteurActif: boolean; aujourdhui: string; instant: Date; nonEnvoyeesEnRetard: number;
  derniere: Pick<ExecutionFacturationAutomatique, 'jour' | 'statut' | 'debut' | 'erreurs'> | null;
  derniereAutomatique: Pick<ExecutionFacturationAutomatique, 'jour'> | null;
}): string | null {
  const { depuis, minuteurActif, aujourdhui, instant, derniere, derniereAutomatique, nonEnvoyeesEnRetard } = etat;
  if (depuis !== null) {
    if (derniere?.statut === 'ECHEC') {
      const nombre = Array.isArray(derniere.erreurs) ? derniere.erreurs.length : 0;
      return `La facturation automatique du ${dateFrancaise(derniere.jour)} est en échec (${pluriel(nombre, 'erreur')}) : des factures peuvent manquer. Relancez-la une fois la cause corrigée.`;
    }
    if (derniere?.statut === 'EN_COURS' && instant.getTime() - derniere.debut.getTime() > DUREE_MAX_PASSAGE_MS) {
      return `La facturation automatique du ${dateFrancaise(derniere.jour)} s’est interrompue avant la fin : relancez-la.`;
    }
    if (minuteurActif && derniereAutomatique && derniereAutomatique.jour.getTime() < enDate(aujourdhui).getTime() - MS_PAR_JOUR) {
      return `La facturation automatique n’a pas tourné depuis le ${dateFrancaise(derniereAutomatique.jour)} : vérifiez que le serveur fonctionne.`;
    }
  }
  if (nonEnvoyeesEnRetard > 0) {
    return nonEnvoyeesEnRetard > 1
      ? `${nonEnvoyeesEnRetard} factures émises par Iris n’ont pas été transmises au client le jour de leur émission : transmettez-les sans attendre, par le canal exigé pour chaque client.`
      : 'Une facture émise par Iris n’a pas été transmise au client le jour de son émission : transmettez-la sans attendre, par le canal exigé pour ce client.';
  }
  return null;
}

// État lu par l'administration et l'assistante technique (factures dans le périmètre du lecteur, factures/droits.ts).
export async function etatFacturationAutomatique(role: string | undefined, instant = new Date()) {
  const [depuis, fuseau, derniere, derniereAutomatique] = await Promise.all([
    lireDepuis(),
    fuseauSociete(prisma),
    prisma.executionFacturationAutomatique.findFirst({ orderBy: [{ debut: 'desc' }, { id: 'desc' }] }),
    prisma.executionFacturationAutomatique.findFirst({ where: { declenchement: 'AUTOMATIQUE' }, orderBy: [{ jour: 'desc' }] }),
  ]);
  const aujourdhui = jourCivilEntreprise(instant, fuseau);
  const minuteurActif = minuteurFacturationActif();
  // Factures émises par Iris sans envoi enregistré (messagerie ou Microsoft 365), à envoyer au client le jour même.
  const nonEnvoyees = await prisma.facture.findMany({
    where: { AND: [facturesVisibles(role), { creeParType: ROLE_SYSTEME, type: 'FACTURE', statut: { in: ['EMISE', 'REGLEE'] }, envois: { none: {} } }] },
    select: { id: true, numero: true, dateEmission: true, totalTtc: true, client: { select: { id: true, raisonSociale: true } }, contratRecurrent: { select: { id: true, libelle: true } } },
    orderBy: [{ dateEmission: 'asc' }, { numero: 'asc' }],
  });
  const facturesAEnvoyer = nonEnvoyees.map((f) => ({
    id: f.id, numero: f.numero, dateEmission: jour(f.dateEmission), client: f.client, contrat: f.contratRecurrent, totalTtc: f.totalTtc,
    enRetard: jour(f.dateEmission) < aujourdhui,
  }));
  const periodesSansFacture = await transactionVerifiee(async (tx) => {
    const contrats = await tx.contratRecurrent.findMany({
      where: { statut: { not: 'ANNULE' } },
      include: { lignes: { orderBy: { ordre: 'asc' } }, client: { select: { id: true, raisonSociale: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const liste = [];
    for (const contrat of contrats) {
      let periodes;
      try {
        const { contrat: avecAugmentations } = await avecAugmentationsDues(tx, contrat, aujourdhui);
        periodes = (await echeancierAvecFacturation(tx, avecAugmentations, aujourdhui, role)).periodes;
      } catch (error) {
        // Échéancier trop long ou hors limites : la fiche du contrat le dit ; il n'est pas listé ici.
        if (error instanceof EcheancierHorsLimites) continue;
        throw error;
      }
      const sansFacture = periodes.filter((periode) => STATUTS_SANS_FACTURE.has(periode.statutFacturation));
      if (!sansFacture.length) continue;
      // Périodes qui ont déjà porté une facture, quel qu'en soit le statut (brouillon abandonné compris) : le passage ne les
      // reprend jamais (choix C1 et C3 de K-2), même lecture que periodesAFacturer.
      const facturees = await tx.facture.findMany({
        where: { contratRecurrentId: contrat.id, type: 'FACTURE', echeanceDebut: { in: sansFacture.map((p) => enDate(p.debut)) } }, select: { echeanceDebut: true },
      });
      const dejaFacturees = new Set(facturees.map((f) => jour(f.echeanceDebut!)));
      for (const periode of sansFacture) {
        const avantActivation = depuis === null || periode.dateFacturationPrevue < depuis;
        liste.push({
          contrat: { id: contrat.id, libelle: contrat.libelle, type: contrat.type }, client: contrat.client,
          periodeDebut: periode.debut, periodeFin: periode.fin, dateFacturationPrevue: periode.dateFacturationPrevue,
          statutFacturation: periode.statutFacturation, totalHt: periode.totalHt, avantActivation,
          // Le passage la facturera (au plus tard au suivant) : réglage actif, prévue au plus tôt le jour d'activation, jamais
          // facturée. Sinon, elle se facture à la main (lot K-2b ; N4 du contrôle avant fusion de #981).
          repriseAutomatique: !avantActivation && periode.statutFacturation === 'A_FACTURER' && !dejaFacturees.has(periode.debut),
        });
      }
    }
    return liste.sort((a, b) => a.dateFacturationPrevue.localeCompare(b.dateFacturationPrevue));
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10_000, timeout: 30_000 });
  return {
    aujourdhui, facturationAutomatiqueDepuis: depuis, minuteurActif, derniereExecution: derniere, derniereExecutionAutomatique: derniereAutomatique,
    alerte: alerteFacturationAutomatique({ depuis, minuteurActif, aujourdhui, instant, derniere, derniereAutomatique, nonEnvoyeesEnRetard: facturesAEnvoyer.filter((f) => f.enRetard).length }),
    facturesAEnvoyer, periodesSansFacture,
  };
}

// Démarre le minuteur (appelé une fois, au lancement du serveur, après l'initialisation de la base) : une vérification
// aussitôt, puis toutes les INTERVALLE_VERIFICATION_MS. Une vérification ne commence pas tant que la précédente tourne, et un
// échec n'arrête jamais le serveur.
export function demarrerFacturationAutomatique(): NodeJS.Timeout | null {
  if (!minuteurFacturationActif()) {
    console.warn('[FACTURATION AUTOMATIQUE] Facturation automatique arrêtée sur ce serveur (FACTURATION_AUTOMATIQUE=0).');
    return null;
  }
  let enCours = false;
  const verifier = async () => {
    if (enCours) return;
    enCours = true;
    try {
      const execution = await executerFacturationAutomatique({ type: 'AUTOMATIQUE' });
      if (execution) {
        const bilan = `${execution.facturesEmises} facture(s) émise(s), ${(execution.periodesRefusees as unknown[]).length} période(s) refusée(s)`;
        if (execution.statut === 'ECHEC') console.error(`[FACTURATION AUTOMATIQUE] Passage du ${dateFrancaise(execution.jour)} en échec : ${bilan}, ${(execution.erreurs as unknown[]).length} erreur(s).`);
        else console.log(`[FACTURATION AUTOMATIQUE] Passage du ${dateFrancaise(execution.jour)} : ${bilan}.`);
      }
    } catch (error) {
      console.error('[FACTURATION AUTOMATIQUE] Passage automatique impossible, nouvel essai à la prochaine vérification :', error);
    } finally {
      enCours = false;
    }
  };
  void verifier();
  const minuteur = setInterval(() => void verifier(), INTERVALLE_VERIFICATION_MS);
  minuteur.unref();
  return minuteur;
}

// Routes : état et passage lancé à la main, par l'administration et l'assistante technique (gardes du registre et des
// factures ; choix C6 de K-2, à confirmer). Déclarées avant GET /api/contrats-recurrents/:id.
export function enregistrerRoutesFacturationAutomatique(app: Express): void {
  app.get('/api/contrats-recurrents/facturation-automatique', requireAuth, requireGestionContratsRecurrents, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      res.json(decimalToNumber(await etatFacturationAutomatique(req.user?.role)));
    } catch (error) {
      console.error('[FACTURATION AUTOMATIQUE] Lecture de l’état impossible :', error);
      res.status(500).json({ error: 'Lecture de l’état de la facturation automatique impossible.' });
    }
  });

  app.post('/api/contrats-recurrents/facturation-automatique/passages', requireAuth, requireGestionContratsRecurrents, requireGestionFactures, async (req: AuthRequest, res) => {
    try {
      const execution = await executerFacturationAutomatique({ type: 'MANUEL', req });
      res.status(201).json(decimalToNumber({ execution, etat: await etatFacturationAutomatique(req.user?.role) }));
    } catch (error) {
      if (error instanceof FacturationAutomatiqueDesactivee) return res.status(409).json({ error: error.message });
      console.error('[FACTURATION AUTOMATIQUE] Passage manuel impossible :', error);
      res.status(500).json({ error: 'Facturation automatique impossible.' });
    }
  });
}
