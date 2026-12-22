import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { purgerJournalAdministration } from './journal-administration';

// --- Durées de conservation : purge des entrées échues (lots B, C-a et C-b, docs/CONSERVATION-DONNEES.md) ---
// Un seul point de purge (purgerDonneesEchues) : le journal des paramètres et des droits (purge existante), puis les
// comptes rendus, les journaux en ajout seul et les passages de la génération des visites et de la facturation automatique.
// Le classement de chaque entrée est en base (migrations 20261218170000, 20261219140000, 20261219200000, 20261221090000,
// 20261222120000 et 20261222160000 : compte_rendu_echu,
// journal_saisie_echue, journal_facture_echue, envoi_document_echu, transmission_facture_echue, conservation_dix_ans_echue, conservation_sans_lien_echue_jour,
// trace_gel_echue pour les entrées d'un gel du journal des paramètres et des droits), le même que
// celui des déclencheurs qui refusent toute suppression non échue : la purge
// ne peut rien supprimer que ces déclencheurs refuseraient, ni rien d'un client gelé en cas de litige (lot C-b). Les préfiltres ne servent qu'à ne pas évaluer les entrées
// récentes : une entrée de moins d'un an n'est jamais échue (durée la plus courte, un an depuis le 31-12 de son année), et
// une entrée à dix ans ne l'est pas avant dix ans (un jour de marge pour le fuseau, comme purgerJournalAdministration).

// Bornes de la durée des données sans lien comptable, en années (CHECK de la migration ; cinq ans à l'installation, QN-C4 A ;
// plafond de cinq ans : réserve RB-955-1 de l'avis de l'expert-comptable du 18-12-2026 sur #955, aucune source lue ne justifiant plus de cinq ans pour ces entrées ; confirmé par Nelson le 19-12-2026, « Oui, cinq ans au plus »).
export const CONSERVATION_SANS_LIEN_COMPTABLE_ANS_MIN = 1;
export const CONSERVATION_SANS_LIEN_COMPTABLE_ANS_MAX = 5;

// Bornes de la durée supplémentaire de conservation des comptes rendus (signés ou non depuis le lot C-b), en années ajoutées aux dix ans (CHECK de la
// migration 20261219140000 ; QN-C3 A : 0 à l'installation, jamais négative ; borne haute de 10 ans, durée de la garantie
// décennale, point 5 de l'avis : choix par défaut, à confirmer).
export const CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MIN = 0;
export const CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MAX = 10;

// Purge quotidienne, au démarrage puis toutes les 24 heures.
export const INTERVALLE_PURGE_CONSERVATION_MS = 24 * 60 * 60 * 1000;

const PREFILTRE_UN_AN = Prisma.sql`(CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '1 year'`;
const PREFILTRE_DIX_ANS = Prisma.sql`(CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '10 years' + interval '1 day'`;

// Ordre (lot C-a, migration 20261219140000) : les comptes rendus échus d'abord, signés ou non (lot C-b), leur signature
// partant avec eux (clé en cascade) ; puis le journal des chantiers, dont les entrées d'un compte rendu ou d'une signature ne
// partent qu'après eux ; puis les envois, dont celui d'un compte rendu ne part qu'une fois les comptes rendus de l'intervention
// supprimés. Un compte rendu n'est pas échu avant dix ans (préfiltre de dix ans) ; une chaîne d'interventions sans pièce peut
// l'être un an après le 31-12 de sa dernière activité (préfiltre d'un an pour le journal et les envois).
const PURGES: ReadonlyArray<{ table: string; requete: Prisma.Sql }> = [
  { table: 'InterventionRapport', requete: Prisma.sql`DELETE FROM "InterventionRapport" r
    WHERE r."createdAt" < ${PREFILTRE_DIX_ANS} AND "compte_rendu_echu"(r."id")` },
  { table: 'JournalSaisieChantier', requete: Prisma.sql`DELETE FROM "JournalSaisieChantier"
    WHERE "createdAt" < ${PREFILTRE_UN_AN}
      AND "journal_saisie_echue"("cible", "action", "cibleId", "interventionId", "contratMaintenanceId", "contratRecurrentId",
        "chantierId", "clientId", "devisId", "createdAt")` },
  { table: 'JournalFacture', requete: Prisma.sql`DELETE FROM "JournalFacture"
    WHERE "createdAt" < ${PREFILTRE_DIX_ANS} AND "journal_facture_echue"("factureId", "action", "createdAt")` },
  { table: 'EnvoiDocument', requete: Prisma.sql`DELETE FROM "EnvoiDocument"
    WHERE "createdAt" < CURRENT_TIMESTAMP - interval '1 year'
      AND "envoi_document_echu"("factureId", "devisId", "contratMaintenanceId", "interventionId", "chantierId", "createdAt")` },
  // Transmissions d'une facture ou d'un avoir faites hors d'Iris (lot K-2d) : dix ans, règle (d), comme les envois, depuis la
  // saisie ou, pour une transmission annulée, depuis son annulation ; jamais pendant un gel du client de la pièce (migration
  // 20261222160000, transmission_facture_echue, la fonction de son déclencheur).
  { table: 'TransmissionFacture', requete: Prisma.sql`DELETE FROM "TransmissionFacture"
    WHERE "createdAt" < ${PREFILTRE_DIX_ANS} AND "transmission_facture_echue"("factureId", "createdAt", "annuleeLe")` },
  { table: 'JournalCompteComptable', requete: Prisma.sql`DELETE FROM "JournalCompteComptable"
    WHERE "createdAt" < ${PREFILTRE_DIX_ANS} AND "conservation_dix_ans_echue"("createdAt")` },
  { table: 'JournalRegleComptable', requete: Prisma.sql`DELETE FROM "JournalRegleComptable"
    WHERE "createdAt" < ${PREFILTRE_DIX_ANS} AND "conservation_dix_ans_echue"("createdAt")` },
  { table: 'ExecutionGenerationVisites', requete: Prisma.sql`DELETE FROM "ExecutionGenerationVisites"
    WHERE "jour" < CURRENT_DATE - interval '1 year' AND "conservation_sans_lien_echue_jour"("jour")` },
  // Passages de la facturation automatique des contrats récurrents (lot K-2a) : dix ans, comme le journal des factures
  // (réponse de Nelson du 22-12-2026 à Q-981-4, « Dix ans, comme les factures » ; lot K-2c, qui répond à R-981-3 de l'avis
  // de l'expert-comptable sur #981), comptés depuis le jour civil du début du passage au fuseau de la société (et non depuis
  // "jour", date déjà civile que la fonction lirait en UTC : B1 du contrôle avant le code de K-2c). Même fonction que le
  // déclencheur de la table, qui refuse toute autre suppression (migration 20261222120000). Un gel en cas de litige ne les
  // retient pas : ils ne sont rattachés à aucun client.
  { table: 'ExecutionFacturationAutomatique', requete: Prisma.sql`DELETE FROM "ExecutionFacturationAutomatique"
    WHERE "debut" < ${PREFILTRE_DIX_ANS} AND "conservation_dix_ans_echue"("debut")` },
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
