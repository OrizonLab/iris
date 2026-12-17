import type { Express } from 'express';
import { prisma } from '../../db';
import { requireAuth } from '../../http/auth';
import { requireAdmin } from '../../http/gardes';
import { csvComptable } from '../../commun/csv';
import { dateIsoStricte, dateSeuleEnJourCivil, fuseauHoraireEntrepriseValide, FUSEAU_HORAIRE_PAR_DEFAUT } from '../../commun/dates';
import { getCompanySettings } from '../administration/metier';
import { jourFrancais } from '../administration/exercices';
import { montantCsv, tauxCsv } from '../administration/etatPeriodesACheval';

// Archive datée du catalogue (QC5 A, réponse de Nelson du 06-12-2026 ; E6 (1), réponse « E6: ok » du 13-12-2026 ; réserves R2
// et R3 du premier avis de l'expert-comptable sur #811). La prise est faite par la base : fonction archiver_catalogue_echu() de
// la migration 20261217160000_archive_catalogue, appelée avant toute écriture du catalogue, et ici à la consultation des archives
// (liste et fichier) et au démarrage. Chaque clôture d'exercice connue et passée reçoit l'état du catalogue à la fin de son jour.
//
// Choix par défaut, à confirmer : lecture et téléchargement réservés à l'administration, en session (requireAdmin, comme l'état
// des périodes à cheval et l'export comptable ; permission cible comptabilite.exporter) ; aucune route /api/v1 ; aucune écriture
// par l'API, hors la prise des archives échues ; pas de journal (la date de prise atteste l'archive).

export const REFUS_CLOTURE_ARCHIVE_INVALIDE = 'La date de clôture de l’archive est absente ou invalide (JJ-MM-AAAA).';
export const REFUS_ARCHIVE_INCONNUE = 'Aucune archive du catalogue pour cette clôture.';
const MESSAGE_LECTURE_IMPOSSIBLE = 'Lecture des archives du catalogue impossible.';
const MESSAGE_FICHIER_IMPOSSIBLE = 'Lecture de l’archive du catalogue impossible.';

export const LIBELLES_FAMILLE_ARCHIVE: Record<string, string> = {
  PRESTATION: 'Prestation',
  MAIN_OEUVRE: 'Main d’œuvre',
  ARTICLE: 'Article',
  EQUIPEMENT: 'Équipement',
};

// Libellés des prix d'une main d'œuvre : ceux de l'écran du catalogue (client/src/lib/mainOeuvre.ts).
export const ENTETE_ARCHIVE = [
  'Clôture de l’exercice (état du catalogue à la fin de ce jour)', 'Archive prise le', 'Famille', 'Référence', 'Désignation', 'Unité',
  'Taux de TVA (%)', 'Prix de vente HT (main d’œuvre : à l’heure, hors contrat)', 'Prix de vente HT à l’heure, sous contrat',
  'Prix de vente HT au forfait jour, hors contrat', 'Prix de vente HT au forfait jour, sous contrat',
  'Prix de vente HT à la demi-journée, hors contrat', 'Prix de vente HT à la demi-journée, sous contrat',
  'Heures par jour (forfait jour)', 'Active',
] as const;

// Ligne d'une archive au format 1 (décimales en texte exact, null pour un champ sans objet).
export type LigneArchive = {
  famille: string; reference: string; designation: string; unite: string | null; tauxTva: string; prixVenteHt: string;
  prixHeureSousContratHt: string | null; prixJourHorsContratHt: string | null; prixJourSousContratHt: string | null;
  prixDemiJourneeHorsContratHt: string | null; prixDemiJourneeSousContratHt: string | null; heuresParJour: string | null;
  actif: boolean;
};

const facultatif = (valeur: string | null, format: (v: string) => string) => (valeur === null || valeur === undefined ? '' : format(valeur));

// Instant au format JJ-MM-AAAA HH:MM, au fuseau de la société.
export function instantFrancais(instant: Date, fuseauHoraire: string): string {
  const parties = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: fuseauHoraire, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant).map((partie) => [partie.type, partie.value]));
  return `${parties.day}-${parties.month}-${parties.year} ${parties.hour}:${parties.minute}`;
}

// Fichier CSV d'une archive : conventions de l'état des périodes à cheval (BOM, point-virgule, virgule décimale, garde contre
// les formules) ; les lignes gardent l'ordre de l'archive.
export function contenuArchive(archive: { cloture: string; priseLe: Date; lignes: LigneArchive[] }, fuseauHoraire: string): string {
  const cloture = jourFrancais(archive.cloture);
  const prise = instantFrancais(archive.priseLe, fuseauHoraire);
  const lignes = archive.lignes.map((ligne) => [
    cloture, prise, LIBELLES_FAMILLE_ARCHIVE[ligne.famille] ?? ligne.famille, ligne.reference, ligne.designation, ligne.unite ?? '',
    tauxCsv(ligne.tauxTva), montantCsv(ligne.prixVenteHt),
    facultatif(ligne.prixHeureSousContratHt, montantCsv), facultatif(ligne.prixJourHorsContratHt, montantCsv),
    facultatif(ligne.prixJourSousContratHt, montantCsv), facultatif(ligne.prixDemiJourneeHorsContratHt, montantCsv),
    facultatif(ligne.prixDemiJourneeSousContratHt, montantCsv), facultatif(ligne.heuresParJour, tauxCsv),
    ligne.actif ? 'Oui' : 'Non',
  ].map(csvComptable).join(';'));
  return `\uFEFF${[ENTETE_ARCHIVE.join(';'), ...lignes].join('\n')}\n`;
}

// Prend les archives échues (fonction SQL) ; rend le nombre d'archives créées.
export async function archiverCatalogueEchu(): Promise<number> {
  const [resultat] = await prisma.$queryRaw<Array<{ creees: number }>>`SELECT "archiver_catalogue_echu"() AS "creees"`;
  return Number(resultat?.creees ?? 0);
}

const fuseauSociete = async () => {
  const fuseau = (await getCompanySettings()).fuseauHoraire;
  return fuseauHoraireEntrepriseValide(fuseau) ? fuseau : FUSEAU_HORAIRE_PAR_DEFAUT;
};

export function enregistrerRoutesArchiveCatalogue(app: Express): void {
  app.get('/api/company/exercices/archives-catalogue', requireAuth, requireAdmin, async (_req, res) => {
    try {
      await archiverCatalogueEchu();
      const archives = await prisma.$queryRaw<Array<{ cloture: Date; priseLe: Date; nombreLignes: number }>>`
        SELECT "cloture", "priseLe", jsonb_array_length("lignes") AS "nombreLignes" FROM "ArchiveCatalogue" ORDER BY "cloture" DESC`;
      res.json({
        archives: archives.map((archive) => ({
          cloture: dateSeuleEnJourCivil(archive.cloture), priseLe: archive.priseLe.toISOString(), nombreLignes: Number(archive.nombreLignes),
        })),
      });
    } catch {
      res.status(500).json({ error: MESSAGE_LECTURE_IMPOSSIBLE });
    }
  });

  app.get('/api/company/exercices/archive-catalogue.csv', requireAuth, requireAdmin, async (req, res) => {
    try {
      const cloture = dateIsoStricte(req.query.cloture)?.slice(0, 10);
      if (!cloture) return res.status(400).json({ error: REFUS_CLOTURE_ARCHIVE_INVALIDE });
      // La prise d'abord : une clôture passée mais pas encore archivée reçoit son archive avant la lecture.
      await archiverCatalogueEchu();
      const archive = await prisma.archiveCatalogue.findUnique({ where: { cloture: new Date(`${cloture}T00:00:00.000Z`) } });
      if (!archive) return res.status(404).json({ error: REFUS_ARCHIVE_INCONNUE });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="archive-catalogue-${jourFrancais(cloture)}.csv"`);
      res.send(contenuArchive({ cloture, priseLe: archive.priseLe, lignes: archive.lignes as unknown as LigneArchive[] }, await fuseauSociete()));
    } catch {
      res.status(500).json({ error: MESSAGE_FICHIER_IMPOSSIBLE });
    }
  });
}
