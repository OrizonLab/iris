import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { isSuperAdminRole } from '../droits/roles';
import type { AuthRequest } from '../http/auth';
import { decimalToNumber } from './montants';

export function valeurJournal(value: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(decimalToNumber(value))) as Record<string, unknown>;
}

// --- Journal des paramètres et des droits (lot (a), décision de Nelson du 13-10-2026) ---
// Chaque changement de réglage ou de droits d'un compte s'écrit dans la même transaction que le
// changement lui-même : si l'entrée ne peut pas être écrite, le changement est annulé. Seuls les
// champs qui changent sont gardés (avant / après) ; un enregistrement sans changement n'écrit
// rien. Aucun secret n'y entre (clé d'intégration, jeton du partage public).

// Types d'entrées, liste unique : lue par le filtre « Type » de la consultation et de l'export
// (domaines/administration/journal.ts). MAIN_OEUVRE : mains d'œuvre du catalogue, en prix de
// vente ; INTERVENANT : rattachement d'une fiche intervenant à une main d'œuvre (lot « main
// d'œuvre au catalogue »). GEL_CONSERVATION : pose et levée d'un gel en cas de litige (lot C-b des durées de conservation),
// entrées réservées au super administrateur (reserveSuperAdmin), gardées comme les données sans lien comptable et tant que
// le client est gelé (TYPE_JOURNAL_TRACE_GEL, plus bas). FINANCEUR : ajout, désactivation et réactivation d'un financeur d'une location
// financée (lot K-6a, contratsRecurrents/financeurs.ts), gardées comme les autres entrées (aucun prix facturé n'en dépend).
// ASTREINTE : liste du roulement, proposition, changement de technicien, remplacement en cours de période (lot J-2b), échange,
// publication et suppression d'une astreinte (lot J-2, domaines/astreintes/), gardées comme les autres entrées.
export const TYPES_JOURNAL_ADMINISTRATION = ['COMPTE', 'PARAMETRES', 'MODULES', 'REMUNERATION', 'PRIME_COMMERCIAL', 'SOCIETE', 'CLE_INTEGRATION', 'PARTAGE_PLANNING', 'CONSERVATION_JOURNAL', 'MAIN_OEUVRE', 'INTERVENANT', 'GEL_CONSERVATION', 'FINANCEUR', 'ASTREINTE'] as const;
export type TypeJournalAdministration = (typeof TYPES_JOURNAL_ADMINISTRATION)[number];

// Types qui tracent un référentiel de facturation, gardés dix ans quelle que soit la durée réglée
// (NC-2, issue #809 : avis de l'expert-comptable du 06-12-2026 ; réponse de Nelson « QC3 : A » du
// 06-12-2026, option « gardées au moins six ans »), comptés depuis la plus tardive de deux dates, le 31-12
// de l'année de l'entrée et la clôture de l'exercice qui la contient, et jamais supprimés tant que cet
// exercice n'est pas connu (E6 (2) : réponse de Nelson « E6: ok » du 13-12-2026, R4 de #815 ; option (d)
// de l'erratum E-1 de l'avis du 17-12-2026 sur #942, réponse de Nelson du 17-12-2026 « Oui, la date la
// plus tardive » ; fonction conservation_dix_ans_echue() de la base, migration
// 20261217200000_journal_conservation_date_plus_tardive). Périmètre : BOI-BIC-DECLA-30-10-20-40 § 230,
// 490, 590, 620. Durée : LPF art. L102 B, I, al. 1, rédaction issue de l'art. 36 de la loi
// n° 2026-534 du 25-06-2026 (dix ans au lieu de six, pour les documents dont le délai expire après
// le 01-01-2027 ; avis de l'expert-comptable du 06-12-2026 sur la PR #811). Règle légale, gardée
// dans le code (règle permanente 1 : règles légales). Même liste recopiée dans la fonction
// proteger_journal_administration() de la base (migration
// 20261206100000_journal_conservation_referentiels) ; un test compare les deux. INTERVENANT n'est
// pas protégé : il ne fixe aucun prix facturé (marge seulement).
export const TYPES_JOURNAL_REFERENTIELS_FACTURATION = ['SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL'] as const satisfies readonly TypeJournalAdministration[];
export const CONSERVATION_REFERENTIELS_ANS = 10;

// Types de la rémunération des commerciaux (règles, plans, attributions, arrêtés des commissions ; prime de suivi), gardés dix
// ans selon la même règle (d) que les référentiels de facturation : cadrage d'I-2b, version 3, § 4 (#1080, commentaire
// 8145394636), qui reclasse ces actions comme le prévoyait R-C6 (QN-C6 A du 18-12-2026, « reclassement au plus tard au
// cadrage du lot (i) »). Plancher gardé dans le code ; même liste recopiée dans proteger_journal_administration() (migration
// 20261228120000_arretes_commissions).
export const TYPES_JOURNAL_REMUNERATION = ['REMUNERATION', 'PRIME_COMMERCIAL'] as const satisfies readonly TypeJournalAdministration[];
export const TYPES_JOURNAL_DIX_ANS = [...TYPES_JOURNAL_REFERENTIELS_FACTURATION, ...TYPES_JOURNAL_REMUNERATION] as const;

// Type des entrées d'un gel en cas de litige (pose et levée), gardées comme les données sans lien comptable
// (Parametres.conservationSansLienComptableAns, 1 à 5 ans, cinq à l'installation, comptés depuis le 31-12 de l'année de
// l'entrée) et jamais supprimées tant que le client est gelé : réponse de Nelson du 21-12-2026 à la question QN-964-1,
// « Cinq ans, gardée pendant le gel » (option B de l'avis de l'expert-comptable du 19-12-2026 sur #964 ; RGPD art. 5, 2).
// Pour ce seul type, cette décision remplace la borne de « 90 jours au plus » de la décision du 14-10-2026. Fonction
// trace_gel_echue() de la base (migration 20261221090000_conservation_trace_gel), lue par le déclencheur de la table et
// par la purge ; durée à faire valider par le juriste (docs/CONSERVATION-DONNEES.md).
export const TYPE_JOURNAL_TRACE_GEL = 'GEL_CONSERVATION' as const satisfies TypeJournalAdministration;

type EntreeJournalAdministration = {
  domaine: 'DROITS' | 'REGLAGES';
  type: TypeJournalAdministration;
  action: string;
  cibleId?: string | null;
  cibleLibelle?: string | null;
  avant?: Record<string, unknown> | null;
  apres?: Record<string, unknown> | null;
  detail?: string | null;
  // Entrée fermée au simple administrateur : elle concerne un compte super administrateur
  // (décision du 14-10-2026), ou relève d'un réglage réservé au super administrateur dont
  // l'historique lui est réservé aussi (clés d'intégration).
  concerneSuperAdmin?: boolean;
  reserveSuperAdmin?: boolean;
};

const AUTEUR_JOURNAL_DEMARRAGE = 'Iris (démarrage, SUPERADMIN_EMAILS)';

export async function journaliserAdministration(tx: any, req: AuthRequest | null, entree: EntreeJournalAdministration) {
  const auteur = req?.user;
  await tx.journalAdministration.create({
    data: {
      domaine: entree.domaine,
      type: entree.type,
      action: entree.action,
      cibleId: entree.cibleId ?? null,
      cibleLibelle: entree.cibleLibelle ?? null,
      avant: entree.avant ? valeurJournal(entree.avant) : undefined,
      apres: entree.apres ? valeurJournal(entree.apres) : undefined,
      detail: entree.detail ?? null,
      concerneSuperAdmin: !!entree.concerneSuperAdmin,
      reserveSuperAdmin: !!entree.reserveSuperAdmin,
      auteurId: auteur?.id ?? null,
      auteurNom: auteur?.name?.trim() || AUTEUR_JOURNAL_DEMARRAGE,
      auteurSuperAdmin: isSuperAdminRole(auteur?.role),
    },
  });
}

// Champs qui changent entre deux états, valeurs normalisées comme dans le journal (décimaux en
// nombres, dates en ISO). Null si rien ne change.
export function changementsJournal(avant: Record<string, unknown> | null | undefined, apres: Record<string, unknown> | null | undefined, champs: readonly string[]) {
  const ancien: Record<string, unknown> = {};
  const nouveau: Record<string, unknown> = {};
  for (const champ of champs) {
    const a = valeurJournal({ v: avant?.[champ] ?? null }).v ?? null;
    const b = valeurJournal({ v: apres?.[champ] ?? null }).v ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      ancien[champ] = a;
      nouveau[champ] = b;
    }
  }
  return Object.keys(nouveau).length ? { avant: ancien, apres: nouveau } : null;
}

// Supprime les entrées plus anciennes que la durée de conservation (Parametres.
// journalConservationJours) et, pour un type qui trace un référentiel de facturation
// (TYPES_JOURNAL_REFERENTIELS_FACTURATION), seulement si sa conservation de dix ans est échue au sens
// de conservation_dix_ans_echue() (lendemain de la plus tardive du 31-12 de son année et de la clôture de
// l'exercice qui la contient, plus dix ans, en jours civils au fuseau de la société ; jamais si l'exercice
// n'est pas connu) ; pour une entrée d'un gel en cas de litige (TYPE_JOURNAL_TRACE_GEL), seulement si
// trace_gel_echue() (durée des données sans lien comptable échue, client non gelé). Les mêmes
// fonctions servent au trigger de la table, qui refuse toute autre suppression : une seule ligne refusée
// annulerait toute la purge. Préfiltres nécessaires, sans effet sur le résultat : une entrée échue à dix ans
// a plus de dix ans (la date retenue suit sa date civile), à moins d'un jour près (écart entre jour civil et UTC,
// changement d'heure compris) ; seules ces entrées font calculer leur exercice. Une entrée de gel échue a plus
// d'un an (durée la plus courte, un an depuis le 31-12 de son année, comme le préfiltre de purgerDonneesEchues).
// Appelée au démarrage et à chaque consultation du journal : sans tâche planifiée, une entrée
// échue disparaît au plus tard à la consultation suivante. Prisma envoie un nombre en bigint, que
// make_interval refuse : d'où la conversion en integer.
export async function purgerJournalAdministration() {
  await prisma.$executeRaw(Prisma.sql`DELETE FROM "JournalAdministration"
    WHERE "createdAt" < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - make_interval(days => COALESCE((SELECT "journalConservationJours" FROM "Parametres" WHERE "id" = 'singleton'), 90))
      AND ("type" NOT IN (${Prisma.join(TYPES_JOURNAL_DIX_ANS)})
        OR ("createdAt" < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - make_interval(years => ${CONSERVATION_REFERENTIELS_ANS}::integer) + interval '1 day'
          AND "conservation_dix_ans_echue"("createdAt")))
      AND ("type" <> ${TYPE_JOURNAL_TRACE_GEL}
        OR ("createdAt" < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '1 year'
          AND "trace_gel_echue"("cibleId", "createdAt")))`);
}

// Verrouille la ligne d'un réglage unique le temps de la transaction : deux enregistrements
// simultanés ne peuvent pas journaliser le même « avant ». Sans ligne (première écriture), rien
// n'est verrouillé, et l'avant est vide.
export async function verrouillerReglage(tx: any, table: 'Parametres' | 'ParametresRemuneration' | 'CompanySettings' | 'PlanningPublicShare') {
  await tx.$queryRawUnsafe(`SELECT 1 FROM "${table}" WHERE "id" = 'singleton' FOR UPDATE`);
}
