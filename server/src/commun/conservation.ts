import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { purgerJournalAdministration } from './journal-administration';

// --- Durées de conservation : purge des entrées échues (lot B, docs/CONSERVATION-DONNEES.md) ---
// Un seul point de purge (purgerDonneesEchues) : le journal des paramètres et des droits (purge existante), puis les
// journaux en ajout seul et les passages de la génération des visites. Le classement de chaque entrée est en base
// (migration 20261218170000 : journal_saisie_echue, journal_facture_echue, envoi_document_echu, conservation_dix_ans_echue,
// conservation_sans_lien_echue_jour), le même que celui des déclencheurs qui refusent toute suppression non échue : la purge
// ne peut rien supprimer que ces déclencheurs refuseraient. Les préfiltres ne servent qu'à ne pas évaluer les entrées
// récentes : une entrée de moins d'un an n'est jamais échue (durée la plus courte, un an depuis le 31-12 de son année), et
// une entrée à dix ans ne l'est pas avant dix ans (un jour de marge pour le fuseau, comme purgerJournalAdministration).

// Bornes de la durée des données sans lien comptable, en années (CHECK de la migration ; cinq ans à l'installation, QN-C4 A ;
// plafond de cinq ans : réserve RB-955-1 de l'avis de l'expert-comptable du 18-12-2026 sur #955, aucune source lue ne justifiant plus de cinq ans pour ces entrées ; confirmé par Nelson le 19-12-2026, « Oui, cinq ans au plus »).
export const CONSERVATION_SANS_LIEN_COMPTABLE_ANS_MIN = 1;
export const CONSERVATION_SANS_LIEN_COMPTABLE_ANS_MAX = 5;

// Purge quotidienne, au démarrage puis toutes les 24 heures.
export const INTERVALLE_PURGE_CONSERVATION_MS = 24 * 60 * 60 * 1000;

const PREFILTRE_UN_AN = Prisma.sql`(CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '1 year'`;
const PREFILTRE_DIX_ANS = Prisma.sql`(CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '10 years' + interval '1 day'`;

const PURGES: ReadonlyArray<{ table: string; requete: Prisma.Sql }> = [
  { table: 'JournalSaisieChantier', requete: Prisma.sql`DELETE FROM "JournalSaisieChantier"
    WHERE "createdAt" < ${PREFILTRE_UN_AN} AND "journal_saisie_echue"("cible", "action", "createdAt")` },
  { table: 'JournalFacture', requete: Prisma.sql`DELETE FROM "JournalFacture"
    WHERE "createdAt" < ${PREFILTRE_DIX_ANS} AND "journal_facture_echue"("factureId", "action", "createdAt")` },
  { table: 'EnvoiDocument', requete: Prisma.sql`DELETE FROM "EnvoiDocument"
    WHERE "createdAt" < CURRENT_TIMESTAMP - interval '10 years' + interval '1 day'
      AND "envoi_document_echu"("factureId", "devisId", "contratMaintenanceId", "createdAt")` },
  { table: 'JournalCompteComptable', requete: Prisma.sql`DELETE FROM "JournalCompteComptable"
    WHERE "createdAt" < ${PREFILTRE_DIX_ANS} AND "conservation_dix_ans_echue"("createdAt")` },
  { table: 'JournalRegleComptable', requete: Prisma.sql`DELETE FROM "JournalRegleComptable"
    WHERE "createdAt" < ${PREFILTRE_DIX_ANS} AND "conservation_dix_ans_echue"("createdAt")` },
  { table: 'ExecutionGenerationVisites', requete: Prisma.sql`DELETE FROM "ExecutionGenerationVisites"
    WHERE "jour" < CURRENT_DATE - interval '1 year' AND "conservation_sans_lien_echue_jour"("jour")` },
];

// Supprime les entrées échues, table par table : l'échec d'une table n'empêche pas les autres ; il est levé à la fin
// (AggregateError), après que toutes ont été tentées. Rend le nombre d'entrées supprimées par table.
export async function purgerDonneesEchues(): Promise<Record<string, number>> {
  const supprimees: Record<string, number> = {};
  const erreurs: unknown[] = [];
  try {
    await purgerJournalAdministration();
  } catch (error) {
    erreurs.push(error);
  }
  for (const { table, requete } of PURGES) {
    try {
      supprimees[table] = await prisma.$executeRaw(requete);
    } catch (error) {
      erreurs.push(error);
    }
  }
  if (erreurs.length) throw new AggregateError(erreurs, `Purge des données échues : ${erreurs.length} échec(s).`);
  return supprimees;
}

// Purge de chaque jour, après celle du démarrage (initDb) ; un échec est signalé et rejoué au passage suivant. Le minuteur
// ne retient pas le processus (unref).
export function demarrerPurgeConservation(): NodeJS.Timeout {
  let enCours = false;
  const purger = async () => {
    if (enCours) return;
    enCours = true;
    try {
      const supprimees = await purgerDonneesEchues();
      const total = Object.values(supprimees).reduce((somme, n) => somme + n, 0);
      if (total) console.log(`[CONSERVATION] Entrées échues supprimées : ${Object.entries(supprimees).filter(([, n]) => n).map(([table, n]) => `${table} ${n}`).join(', ')}.`);
    } catch (error) {
      console.error('[CONSERVATION] Purge des données échues impossible, nouvel essai au prochain passage :', error);
    } finally {
      enCours = false;
    }
  };
  const minuteur = setInterval(() => void purger(), INTERVALLE_PURGE_CONSERVATION_MS);
  minuteur.unref();
  return minuteur;
}
