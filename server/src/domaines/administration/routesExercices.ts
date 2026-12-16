import type { Express } from 'express';
import { prisma, transactionVerifiee } from '../../db';
import { type AuthRequest, requireAuth } from '../../http/auth';
import { requireAdmin, requireSuperAdmin } from '../../http/gardes';
import { journaliserAdministration, verrouillerReglage } from '../../commun/journal-administration';
import { aujourdHuiEntreprise, dateIsoStricte, FUSEAU_HORAIRE_PAR_DEFAUT } from '../../commun/dates';
import { getCompanySettings } from './metier';
import {
  ConfirmationDureeRequise, ConflitExercice, REFUS_EXERCICE, SaisieExerciceInvalide, cloturePassee, controlerSaisieExercice,
  exerciceDe, jourFrancais, libelleExercice, listeExercices, statutExercice, type Exercice, type Jour, type LigneExercice,
} from './exercices';
import { contenuEtat, lireDonneesEtat } from './etatPeriodesACheval';

// Routes des exercices comptables (lot « Date de clôture de l'exercice ») : en session seulement, sans route /api/v1 (la clé
// company:read ne couvre que l'identité de la société). Lecture des dates ouverte à tout compte connecté, comme l'identité de la
// société ; écriture réservée au super administrateur, comme la fiche de la société (permission cible societe.modifier,
// docs/MODELE-DROITS-CIBLE.md). L'état des périodes à cheval sur une clôture (./etatPeriodesACheval.ts) a les droits de l'export
// comptable : administration seule (requireAdmin ; permission cible comptabilite.exporter). Chaque écriture se fait sous le verrou de CompanySettings, qui sérialise deux saisies simultanées,
// et se journalise dans la même transaction (domaine REGLAGES, type SOCIETE, gardé dix ans : NC-2).

export const REFUS_CLOTURE_ETAT_INVALIDE = 'La date de clôture de l’état est absente ou invalide (JJ-MM-AAAA).';
export const REFUS_ETAT_SANS_EXERCICE = 'Renseignez d’abord la date de clôture de l’exercice.';
export const REFUS_CLOTURE_ETAT_INCONNUE = 'Cette date n’est pas la clôture d’un exercice clos ou en cours.';

const REFUS_CHEVAUCHEMENT = 'Les dates de l’exercice viennent d’être modifiées par ailleurs : rechargez la page et recommencez.';

function jour(date: Date): Jour {
  return date.toISOString().slice(0, 10);
}

function dateSeule(j: Jour): Date {
  return new Date(`${j}T00:00:00.000Z`);
}

function lireJour(valeur: unknown): Jour | null {
  return dateIsoStricte(valeur)?.slice(0, 10) ?? null;
}

async function lireLignes(client: any): Promise<LigneExercice[]> {
  const lignes = await client.exerciceComptable.findMany({ orderBy: { debut: 'asc' } });
  return lignes.map((l: { id: string; debut: Date; cloture: Date; finFevrier: boolean | null }) => ({ id: l.id, debut: jour(l.debut), cloture: jour(l.cloture), finFevrier: l.finFevrier }));
}

function exerciceLisible(exercice: Exercice, aujourdhui: Jour) {
  return { debut: dateSeule(exercice.debut), cloture: dateSeule(exercice.cloture), finFevrier: exercice.finFevrier, saisi: exercice.saisi, statut: statutExercice(exercice, aujourdhui) };
}

function etatExercices(lignes: LigneExercice[], aujourdhui: Jour) {
  const enCours = exerciceDe(lignes, aujourdhui);
  return {
    renseigne: lignes.length > 0,
    exerciceEnCours: enCours ? exerciceLisible(enCours, aujourdhui) : null,
    exercices: listeExercices(lignes, aujourdhui).map((exercice) => exerciceLisible(exercice, aujourdhui)),
  };
}

// Valeurs du journal : noms de champs sans ambiguïté avec l'identité de la société (même type SOCIETE).
function valeursJournal(exercice: { debut: Jour; cloture: Jour; finFevrier: boolean | null }) {
  return { exerciceDebut: dateSeule(exercice.debut), exerciceCloture: dateSeule(exercice.cloture), exerciceFinFevrier: exercice.finFevrier };
}

function differences(avant: Record<string, unknown>, apres: Record<string, unknown>) {
  const ancien: Record<string, unknown> = {};
  const nouveau: Record<string, unknown> = {};
  for (const champ of Object.keys(apres)) {
    if (JSON.stringify(avant[champ] ?? null) !== JSON.stringify(apres[champ] ?? null)) {
      ancien[champ] = avant[champ] ?? null;
      nouveau[champ] = apres[champ] ?? null;
    }
  }
  return { avant: ancien, apres: nouveau };
}

function violeExclusion(error: unknown): boolean {
  const e = error as { code?: string; meta?: { code?: string }; message?: string };
  return e?.code === '23P01' || e?.meta?.code === '23P01' || (typeof e?.message === 'string' && e.message.includes('ExerciceComptable_sans_chevauchement'));
}

async function fuseauSousVerrou(tx: any): Promise<string> {
  await verrouillerReglage(tx, 'CompanySettings');
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
  return societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT;
}

export function enregistrerRoutesExercices(app: Express): void {
  app.get('/api/company/exercices', requireAuth, async (_req, res) => {
    try {
      const societe = await getCompanySettings();
      const aujourdhui = aujourdHuiEntreprise(societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT);
      res.json(etatExercices(await lireLignes(prisma), aujourdhui));
    } catch {
      res.status(500).json({ error: 'Lecture des exercices impossible.' });
    }
  });

  // État des périodes à cheval sur la clôture (lot 6, E5 A ; RC-3 de l'avis sur #846) : lecture seule, sans journal, comme
  // l'export comptable. La date est la clôture d'un exercice, saisi ou déduit, clos ou en cours.
  app.get('/api/company/exercices/etat-periodes-a-cheval.csv', requireAuth, requireAdmin, async (req, res) => {
    try {
      const cloture = lireJour(req.query.cloture);
      if (!cloture) return res.status(400).json({ error: REFUS_CLOTURE_ETAT_INVALIDE });
      const societe = await getCompanySettings();
      const aujourdhui = aujourdHuiEntreprise(societe.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT);
      const lignes = await lireLignes(prisma);
      if (!lignes.length) return res.status(409).json({ error: REFUS_ETAT_SANS_EXERCICE });
      const connue = listeExercices(lignes, aujourdhui).some((exercice) => exercice.cloture === cloture && statutExercice(exercice, aujourdhui) !== 'A_VENIR');
      if (!connue) return res.status(400).json({ error: REFUS_CLOTURE_ETAT_INCONNUE });
      const { echeances, avoirs } = await lireDonneesEtat(prisma, cloture);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="etat-periodes-a-cheval-${jourFrancais(cloture)}.csv"`);
      res.send(contenuEtat(echeances, avoirs, cloture));
    } catch {
      res.status(500).json({ error: 'Lecture de l’état des périodes à cheval impossible.' });
    }
  });

  app.put('/api/company/exercice-en-cours', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      // Le singleton est créé hors de la transaction, pour que le verrou porte sur une ligne existante.
      await getCompanySettings();
      const etat = await transactionVerifiee(async (tx) => {
        const aujourdhui = aujourdHuiEntreprise(await fuseauSousVerrou(tx));
        const lignes = await lireLignes(tx);
        const decision = controlerSaisieExercice({ lignes, aujourdhui, corps: req.body ?? {}, lireDate: lireJour });
        if (decision.action === 'INCHANGE') return etatExercices(lignes, aujourdhui);
        const donnees = { debut: dateSeule(decision.exercice.debut), cloture: dateSeule(decision.exercice.cloture), finFevrier: decision.exercice.finFevrier };
        const libelle = libelleExercice(decision.exercice);
        if (decision.action === 'CREER') {
          const ligne = await tx.exerciceComptable.create({ data: donnees });
          await journaliserAdministration(tx, req as AuthRequest, { domaine: 'REGLAGES', type: 'SOCIETE', action: 'CREATION', cibleId: ligne.id, cibleLibelle: libelle, apres: valeursJournal(decision.exercice) });
        } else {
          // Correction du premier exercice, ou changement de la clôture de l'exercice en cours : sa ligne est modifiée, ou créée
          // s'il était déduit (son début, lendemain de la clôture précédente, ne change pas).
          const ligne = decision.avant.id
            ? await tx.exerciceComptable.update({ where: { id: decision.avant.id }, data: donnees })
            : await tx.exerciceComptable.create({ data: donnees });
          await journaliserAdministration(tx, req as AuthRequest, {
            domaine: 'REGLAGES', type: 'SOCIETE', action: 'MODIFICATION', cibleId: ligne.id, cibleLibelle: libelle,
            ...differences(valeursJournal(decision.avant), valeursJournal(decision.exercice)),
          });
        }
        return etatExercices(await lireLignes(tx), aujourdhui);
      });
      res.json(etat);
    } catch (error) {
      // Seuls les refus de la saisie rendent leur message ; toute autre erreur répond un message générique (#414). Un refus annule la
      // transaction : rien n'est écrit, ni l'exercice ni le journal.
      if (error instanceof SaisieExerciceInvalide) return res.status(400).json({ error: error.message });
      if (error instanceof ConfirmationDureeRequise) return res.status(409).json({ error: error.message, confirmationDuree: true, dureeMois: error.dureeMois });
      if (error instanceof ConflitExercice) return res.status(409).json({ error: error.message });
      if (violeExclusion(error)) return res.status(409).json({ error: REFUS_CHEVAUCHEMENT });
      res.status(500).json({ error: 'Enregistrement de l’exercice impossible.' });
    }
  });

  app.delete('/api/company/exercices', requireAuth, requireSuperAdmin, async (req, res) => {
    try {
      await getCompanySettings();
      const etat = await transactionVerifiee(async (tx) => {
        const aujourdhui = aujourdHuiEntreprise(await fuseauSousVerrou(tx));
        const lignes = await lireLignes(tx);
        if (!lignes.length) return etatExercices(lignes, aujourdhui);
        // Une clôture passée est figée (BOI-BIC-DECLA-30-10-20-40 § 140) : les dates ne s'effacent plus.
        if (cloturePassee(lignes, aujourdhui)) throw new ConflitExercice(REFUS_EXERCICE.effacementFige);
        await tx.exerciceComptable.deleteMany({});
        for (const ligne of lignes) {
          await journaliserAdministration(tx, req as AuthRequest, { domaine: 'REGLAGES', type: 'SOCIETE', action: 'SUPPRESSION', cibleId: ligne.id, cibleLibelle: libelleExercice(ligne), avant: valeursJournal(ligne) });
        }
        return etatExercices([], aujourdhui);
      });
      res.json(etat);
    } catch (error) {
      if (error instanceof ConflitExercice) return res.status(409).json({ error: error.message });
      res.status(500).json({ error: 'Effacement des dates de l’exercice impossible.' });
    }
  });
}
