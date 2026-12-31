// Lot FE-2a-2 : copies figées des identités de l'émetteur et du client à l'émission d'une facture et d'un avoir (cadrage FE-2a-2
// v3 du 12-12-2026 : périmètre § 3.1 à 3.8, critères observables 1 à 11 de la section 5, tests de la section 6).
//
// Réponses de Nelson du 06-12-2026 (lecture retenue, à confirmer) : Q1 A (« données copiées dès FE-2, manques signalés ; aucun
// refus avant le numéro tant que le réglage de contrôle n'existe pas ») ; Q2 A (SIREN, adresse électronique et code pays de la
// société, adresse électronique du client) ; Q4 A (moyen de paiement, et pour un virement l'IBAN et le BIC, copiés sur chaque
// facture émise ; « Sur la facture, il deviendrait lisible par quiconque la lit, clients compris. ») ; Q12 A (FE-2a-2 ne change
// pas le PDF) ; Q13 A (le code pays est la seule source). Avis de l'expert-comptable du 12-12-2026 (P2 : pays et adresse du
// site de facturation ; P3 : code des DOM et de Monaco copié tel qu'il est saisi). Questions FE-2a-2 Q1 à Q4, posées à Nelson,
// sans réponse : option A appliquée (§ 10 du cadrage) — Q2 : un avoir recopie l'option pour les débits de son origine ; Q3 : un
// avoir recopie les copies du client de son origine ; Q4 : aucun bloc paiement sur un avoir. Choix par défaut du cadrage, à
// confirmer : 1 (noms des colonnes), 2 (empreinte), 4 (copies lues avec les droits de la facture, IBAN compris), 5 (avoir d'une
// pièce d'avant le lot : copies nulles), 6 (DOM sans conversion), 8 (copie garantie par l'API, et non par une contrainte).
//
// Chaque refus est prouvé sans aucune écriture : statut, message exact, empreinte de toute la base (chaque table du schéma public,
// contenu compris, hors la dernière utilisation d'une clé, ApiAccessKey.dernierUsageLe, que la porte /api/v1 écrit à chaque
// appel admis par le scope ; même règle que pays-codes.test.mjs).
//
// Fichier propre au lot, avec sa base jetable (modèle : pays-codes.test.mjs) : le lot écrit le singleton de la société (SIREN,
// option pour les débits, moyen de paiement, IBAN), que les autres fichiers partagent quand ils tournent en parallèle.
// TEST_DATABASE_URL ne sert ici que de connexion administrative. La base est migrée en deux temps (critère 11) : jusqu'à la
// migration qui précède le lot, puis, une fois posées en SQL une société, une identité figée, un client et des pièces telles
// qu'une base d'avant le lot les portait (factures émises sans copie, un brouillon), la migration du lot ; l'application montée
// en mémoire la sert ensuite. Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { PDFParse } from 'pdf-parse';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { desactiverCommercialObligatoireDevis } from './aides/commercial-devis.mjs';
import { brancherValidateurFactice } from './aides/validateur-factice.mjs';

const TITRE = 'FE-2a-2 : copies figées des identités de l’émetteur et du client à l’émission d’une facture et d’un avoir';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const dossierServeur = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dossierPrisma = join(dossierServeur, 'prisma');

// Migration du lot (consigne de Claude Code) et la précédente sur main à 9b236ef.
const MIGRATION = '20261212130000_copies_identite_emission';
const MIGRATION_PRECEDENTE = '20261211120000_facture_echeance_contrat_recurrent';

// Colonnes nouvelles (cadrage § 3.1, 3.2 et 3.4 ; choix par défaut 1, à confirmer : noms repris de leur source).
const COPIES_CLIENT = [
  'clientTypeClient', 'clientSiren', 'clientSiret', 'clientTvaIntra', 'clientAdresseFacturationElectronique',
  'clientSiteAdresse', 'clientSiteComplementAdresse', 'clientSiteCodePostal', 'clientSiteVille', 'clientSiteCodePays',
];
const COPIES_PAIEMENT = ['paiementMoyenAttendu', 'paiementIban', 'paiementBic'];
const COLONNES_FACTURE = [...COPIES_CLIENT, ...COPIES_PAIEMENT];
// Toutes les copies posées à l'émission, l'option pour les débits de K-1b comprise.
const COPIES = [...COLONNES_FACTURE, 'optionDebitsEmission'];
const COLONNES_IDENTITE = ['siren', 'codePays', 'adresseReceptionStatuts'];
// Colonnes qu'une migration postérieure au lot ajoute à une table existante, nullables et sans valeur par défaut : les sept
// colonnes de ligne de FE-2b-1 (20261213120000_lignes_unite_cas_tva_zero, cadrage FE-2b v3, § 4.1 et § 4.5 : « sans
// remplissage » ; consigne de Claude Code du 13-12-2026). Écartées de l'empreinte d'après la migration comme celles du lot, et
// comptées si elles sont remplies : une reprise de ces colonnes sur une ligne d'avant reste un changement. De même, les huit
// colonnes d'en-tête de FE-2c-1 (20261213150000_en_tete_facture, cadrage FE-2c v2, § 2.6 : « Une origine émise avant le lot les
// porte nulles », règle 4 ; ajoutées sans valeur par défaut ni reprise).
// Colonne de société de FE-2d-3b (20261214160000_controle_facture_electronique, cadrage FE-2d-3b du 14-12-2026, section 3,
// point 1 : réglage « désactivé par défaut » ; règle 4, aucune reprise) : ajoutée NOT NULL avec la valeur par défaut false,
// elle est écartée de l'empreinte d'après la migration et vérifiée à false sur la société d'avant (aucune reprise à true).
// Colonne de société du lot « Régime de TVA de la société » (20261216030000_regime_tva_societe ; réponse de Nelson du 13-12-2026
// à FE-1 Q2, « A » : « sans valeur par défaut » ; règle 4, aucune reprise) : ajoutée nullable sans valeur par défaut, écartée de
// l'empreinte d'après la migration et vérifiée NULL sur la société d'avant.
// Colonnes de société du lot « Couleurs paramétrables de l'interface » (20261218090000_couleurs_interface ; cadrage v2 du
// 18-12-2026, périmètre 1 : « facultatifs, sans valeur par défaut » ; règle 4, aucune reprise) : ajoutées nullables sans valeur
// par défaut, écartées de l'empreinte d'après la migration et vérifiées NULL sur la société d'avant.
const COLONNES_COULEURS_INTERFACE = ['couleurInterfaceFoncee', 'couleurInterfacePrincipale', 'couleurInterfaceAccent'];
// Colonne de facture du lot K-6d-1 (20261226000000_location_facture_financeur : lien d'une facture hors affaire à la location
// financée ; règle 4, aucune reprise) : ajoutée nullable sans valeur par défaut, écartée de l'empreinte d'après la migration et
// vérifiée NULL sur les pièces d'avant.
// Colonnes des réglages de rémunération du lot I-1a (20261227100000_plans_commerciaux : fait générateur et jour de coupure des
// commissions ; cadrage #1080, règle permanente 1, vides à l'installation ; règle 4, aucune reprise) : ajoutées nullables sans
// valeur par défaut à la ligne des réglages de rémunération posée par la migration 20260904210000, écartées de l'empreinte
// d'après la migration et vérifiées NULL sur cette ligne.
const COLONNES_REGLAGES_COMMISSIONS = ['commissionFaitGenerateur', 'commissionJourCoupure'];
// Colonnes du sous-lot I-2a-1 (20261228090000_dates_calcul_commissions : date de première clôture d'un chantier et date de fin du
// contrat d'un commercial ; cadrage d'I-2a sur #1080, commentaires 8133709552 et 8133946390 ; règle 4, aucune reprise) : ajoutées
// nullables sans valeur par défaut, écartées de l'empreinte d'après la migration (la ligne du compte système, posée par une
// migration, en change de texte) et vérifiées NULL sur les lignes d'avant.
const COLONNES_DATES_COMMISSIONS = { Chantier: ['premiereClotureLe'], User: ['dateFinContrat'] };
const COLONNES_POSTERIEURES = {
  ...COLONNES_DATES_COMMISSIONS,
  CompanySettings: ['controleFactureElectronique', 'regimeTva', ...COLONNES_COULEURS_INTERFACE],
  ParametresRemuneration: COLONNES_REGLAGES_COMMISSIONS,
  FactureLigne: ['unite', 'casTvaZeroId', 'uniteCode', 'tvaCategorie', 'tvaMotifCode', 'tvaMotifTexte', 'tvaMention'],
  Facture: ['categorieOperation', 'referenceAchat', 'lieuExecutionAdresse', 'lieuExecutionComplementAdresse', 'lieuExecutionCodePostal',
    'lieuExecutionVille', 'lieuExecutionCodePays', 'lieuExecutionTexte', 'mentionEngagementRestant', 'locationFinanceeId'],
};
// Colonne de facture de K-3a-3a (20261223160000_facture_engagement_restant) : ajoutée NOT NULL avec la valeur par défaut false,
// écartée de l'empreinte d'après la migration et vérifiée à false sur les pièces d'avant (aucune reprise à true).
// Colonne des réglages de rémunération du sous-lot I-1c (20261227200000_commercial_devis : commercial obligatoire pour signer un
// devis ; réponse de Nelson du 27-12-2026 à I-1c, « Oui, obligatoire pour signer », réglage de la société activé par défaut,
// règle permanente 1 ; #1080) : ajoutée NOT NULL avec la valeur par défaut true, écartée de l'empreinte d'après la migration et
// vérifiée à true sur la ligne des réglages d'avant (la valeur par défaut choisie par Nelson vaut aussi pour une installation
// existante ; aucune autre colonne réécrite).
const COLONNES_POSTERIEURES_DEFAUT = { Facture: ['engagementRestant'], ParametresRemuneration: ['commercialObligatoireDevis'] };
// Colonnes retirées par une migration postérieure (20261229080000_retrait_regles_generales_remuneration : anciennes règles
// générales de rémunération, lot (i), M8 du cadrage d'I-2 ; règle 4, valeurs non reprises) : présentes avant, absentes après,
// écartées des deux empreintes ; le reste de la ligne des réglages (libellé du barème réduit) doit rester inchangé.
const COLONNES_RETIREES = {
  ParametresRemuneration: ['baremeStandard', 'baremeReduit', 'objectifCaMensuel', 'primeObjectifCa', 'objectifMargeMensuel', 'primeObjectifMarge', 'primeSuiviAdministratif'],
};
const COPIES_NULLES = Object.fromEntries(COPIES.map((c) => [c, null]));
const PAIEMENT_NUL = { paiementMoyenAttendu: null, paiementIban: null, paiementBic: null };

// Messages exacts (gardes de la base et refus de l'API existants, que le lot ne change pas). Le libellé du SIREN manquant suit
// le lot FE-2d-2 (Q1 A, cadrage v2, § 2.1 : LIBELLE_SIREN_CLIENT_MANQUANT) ; les clients sans SIREN de ce fichier sont « B2B
// France », dont le SIREN reste exigé.
const MESSAGES = {
  figee: 'Les mentions et liens figés d’une facture émise sont immuables.',
  identiteFigee: 'L’identité figée d’un émetteur est immuable.',
  introuvable: 'Facture introuvable.',
  gestion: 'Accès réservé à l’administration et à l’assistante technique.',
  identiteClient: 'Identité du client incomplète : renseignez SIREN (exigé pour un client « B2B France » ou « Entité publique ») sur la fiche client avant d’émettre une facture.',
  identiteSociete: 'Identité de la société incomplète : SIRET à renseigner par le super administrateur (écran Société) avant d’émettre.',
};

// Comptes : l'administration (SA, AD, AD-COM, DIR), l'assistante technique (deux comptes : le périmètre est celui du poste), et
// les autres types, qui ne gèrent pas les factures (requireGestionFactures).
const ADMINISTRATION = [['AD', 'ADMIN'], ['AD-COM', 'ADMIN', { estCommercial: true }], ['DIR', 'DIRECTEUR']];
const ASSISTANTES = [['AT', 'ASSISTANTE_TECHNIQUE'], ['AT2', 'ASSISTANTE_TECHNIQUE']];
const SANS_GESTION = [
  ['CT', 'CONDUCTEUR_TRAVAUX'], ['RESP', 'RESPONSABLE'], ['COM', 'COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'],
  ['DC', 'DIRECTEUR_COMMERCIAL'], ['CPT', 'COMPTABLE'], ['CPT-FINANCE', 'COMPTABLE', { accesFinance: true }], ['TECH', 'TECHNICIEN'],
];

// Société d'avant le lot (identité exigée pour émettre complète, champs de FE-1a renseignés), et sa copie figée telle que le
// code d'avant le lot la calculait (copieIdentite de main à 9b236ef : quatorze clés, pays en libellé), avec l'empreinte de la
// formule du lot 6a-1. SIREN et SIRET cohérents (BR-FR-09).
const SIREN_SOCIETE = '732829320';
const SOCIETE = {
  raisonSociale: 'TEST Émetteur FE-2a-2', nomCommercial: 'TEST Enseigne FE-2a-2', siret: '73282932000074', tvaIntra: 'FR44732829320',
  adresse: '22 rue des Copies', codePostal: '14000', ville: 'Caen', telephone: '02 31 00 02 22', email: 'contact@fe2a2.test',
  siteWeb: 'https://fe2a2.test', piedFacture: 'TEST Pied FE-2a-2', couleurPrimaire: '#0f766e',
};
const STATUTS = `${SIREN_SOCIETE}_STATUTS`;
// IBAN fictifs à clé mod 97 valide (repris de identite-fiscale-societe.test.mjs) et BIC.
const IBAN_1 = 'FR7630006000011234567890189'; const BIC_1 = 'AGRIFRPP882';
const IBAN_2 = 'FR1420041010050500013M02606'; const BIC_2 = 'BNPAFRPPXXX';
// Réglages de la société posés en tête de chaque test (SQL, sans journal) : identité, code pays FR, champs de FE-1a.
const REGLAGES_DEFAUT = {
  ...SOCIETE, codePays: 'FR', siren: SIREN_SOCIETE, adresseReceptionStatuts: STATUTS, optionDebits: false,
  moyenPaiementAttendu: null, iban: null, bic: null,
};
const copieAvantLot = () => ({
  raisonSociale: SOCIETE.raisonSociale, nomCommercial: SOCIETE.nomCommercial, siret: SOCIETE.siret, tvaIntra: SOCIETE.tvaIntra,
  adresse: SOCIETE.adresse, codePostal: SOCIETE.codePostal, ville: SOCIETE.ville, pays: 'France', telephone: SOCIETE.telephone,
  email: SOCIETE.email, siteWeb: SOCIETE.siteWeb, piedDocument: SOCIETE.piedFacture, couleurPrimaire: SOCIETE.couleurPrimaire, logoId: null,
});
const empreinteDe = (copie) => createHash('sha256').update(JSON.stringify(Object.entries(copie))).digest('hex');

// Client d'avant le lot (fiche B2B France complète, site de facturation français), et ses pièces écrites en SQL.
const CLIENT_AVANT = {
  raisonSociale: 'TEST Client d’avant FE-2a-2', typeClient: 'B2B_FRANCE', siren: '404833048', siret: '40483304800010',
  tvaIntra: 'FR83404833048', adresseFacturationElectronique: '404833048_AVANT',
};
const SITE_AVANT = { nom: 'TEST Facturation d’avant', adresse: '3 rue d’Avant', complementAdresse: 'Bâtiment A', codePostal: '14000', ville: 'Caen', codePays: 'FR' };

// Empreinte d'une table : nombre de lignes et contenu, sans la dernière utilisation d'une clé ni les colonnes écartées.
const sqlEmpreinte = (table, sans = []) => {
  const ligne = `(to_jsonb(x) - 'dernierUsageLe'${sans.map((c) => ` - '${c}'`).join('')})`;
  return `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(${ligne}::text, '|' ORDER BY ${ligne}::text), '')) AS h FROM "${table}" x`;
};

// Migrations du dépôt jusqu'à `borne` exclue, copiées dans un dossier temporaire avec le schéma ; `deployer` les applique.
function migrationsJusqua(borne) {
  const dossier = mkdtempSync(join(tmpdir(), 'iris-fe2a2-'));
  const schema = join(dossier, 'schema.prisma');
  const migrations = join(dossier, 'migrations');
  copyFileSync(join(dossierPrisma, 'schema.prisma'), schema);
  mkdirSync(migrations);
  copyFileSync(join(dossierPrisma, 'migrations/migration_lock.toml'), join(migrations, 'migration_lock.toml'));
  const toutes = readdirSync(join(dossierPrisma, 'migrations')).filter((nom) => nom !== 'migration_lock.toml').sort();
  assert.ok(toutes.includes(MIGRATION), `${MIGRATION} : migration absente`);
  assert.ok(toutes.includes(MIGRATION_PRECEDENTE) && toutes.indexOf(MIGRATION_PRECEDENTE) === toutes.indexOf(MIGRATION) - 1, 'la migration du lot suit immédiatement celle de K-1b-1');
  for (const nom of toutes.filter((n) => n < borne)) cpSync(join(dossierPrisma, 'migrations', nom), join(migrations, nom), { recursive: true });
  return { dossier, schema };
}
function deployer(schema, url) {
  execFileSync(resolve(dossierServeur, 'node_modules/.bin/prisma'), ['migrate', 'deploy', '--schema', schema], {
    env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8', stdio: 'pipe', timeout: 180_000,
  });
}

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_fe2a2_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;
    let dossierMigrations = null;
    const environnementAvant = {};
    const NOMS_ENVIRONNEMENT = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID'];
    // Lot FE-3c-2 (précisions v2 de FE-3c, N4) : faux validateur officiel « valide » pour ce bloc, EFACTURE_VALIDATEUR_URL posée
    // sur lui (aides/validateur-factice.mjs) : le contrôle de la facture électronique activé émet comme avant le lot.
    brancherValidateurFactice();

    // Pièces et lignes d'avant le lot (identifiants posés en SQL), et l'état relevé juste après la migration du lot.
    const AVANT = { identite: randomUUID(), client: randomUUID(), site: randomUUID(), annuler: randomUUID(), regler: randomUUID(), partiel: randomUUID(), brouillon: randomUUID() };
    let etatAvantMigration = null;
    let etatAvantColonnes = null;
    let etatApresMigration = null;

    let request; let app; let prisma; let appPrisma; let jwt;
    let secours = { id: '', name: '', auth: null };
    const comptes = {};
    let cleToutes = null;
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });

    // --- Appels ---
    const sa = () => secours.auth;
    const par = (cle) => (cle === 'SA' ? sa() : comptes[cle].auth);
    const appeler = (methode, chemin, corps, auth = sa()) => {
      const requete = request(app)[methode](chemin);
      if (auth) requete.set(auth);
      return methode === 'get' ? requete : requete.send(corps ?? {});
    };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${res.status} ${JSON.stringify(res.body)}`);
      return res.body;
    };

    // --- Dates ---
    const partiesDuJour = () => {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
      const v = (type) => parts.find((p) => p.type === type).value;
      return { j: v('day'), m: v('month'), a: v('year') };
    };
    const jour = () => { const { j, m, a } = partiesDuJour(); return `${j}-${m}-${a}`; };
    const jourIso = () => { const { j, m, a } = partiesDuJour(); return `${a}-${m}-${j}`; };

    // --- État de la base ---
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(['Client', 'ClientSite', 'CompanySettings', 'Facture', 'FactureLigne', 'EcritureFacture', 'IdentiteEmetteur', 'SequenceFacture', 'JournalFacture', 'ApiAccessKey'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map((t) => sqlEmpreinte(t)).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    // Un refus : statut, message exact, empreinte de toute la base inchangée.
    const sansEcriture = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body?.error, message, `${quoi} : message exact`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    // Écriture SQL refusée par une garde de la base (message exact, ou code et nom de contrainte), sans rien écrire.
    const refuseeParLaBase = async (ecrire, attendu, quoi) => {
      const avant = await empreinte();
      await assert.rejects(ecrire, (erreur) => {
        const texte = String(erreur?.meta?.message ?? erreur?.message ?? erreur);
        if (attendu.message) assert.ok(texte.includes(attendu.message), `${quoi} : message « ${attendu.message} » attendu, obtenu ${texte}`);
        if (attendu.contrainte) {
          assert.ok(texte.includes('23514') || erreur?.code === '23514' || erreur?.meta?.code === '23514', `${quoi} : violation de contrainte (23514) attendue, obtenu ${texte}`);
          assert.ok(texte.includes(attendu.contrainte), `${quoi} : contrainte ${attendu.contrainte} attendue, obtenu ${texte}`);
        }
        return true;
      }, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
    };

    // Copies d'une pièce relues en SQL (indépendantes du client Prisma et de l'API).
    const COLONNES_LUES = ['id', 'type', 'statut', 'numero', 'factureOrigineId', 'clientRaisonSociale', 'clientAdresse', 'mentionRegularisation', 'identiteEmetteurId', ...COPIES];
    const piece = async (id) => {
      const [ligne] = await prisma.$queryRawUnsafe(`SELECT ${COLONNES_LUES.map((c) => `"${c}"`).join(', ')} FROM "Facture" WHERE "id" = $1`, id);
      assert.ok(ligne, `pièce ${id} absente`);
      return ligne;
    };
    const copiesDe = (ligne) => Object.fromEntries(COPIES.map((c) => [c, ligne[c]]));
    const copiesClientDe = (ligne) => Object.fromEntries(COPIES_CLIENT.map((c) => [c, ligne[c]]));
    const identite = async (id) => {
      const [ligne] = await prisma.$queryRaw`SELECT * FROM "IdentiteEmetteur" WHERE "id" = ${id}`;
      assert.ok(ligne, `identité ${id} absente`);
      return ligne;
    };
    // Montants d'une pièce en texte (numeric::text) : aucun flottant.
    const montants = async (id) => {
      const [totaux] = await prisma.$queryRaw`SELECT "totalHt"::text AS ht, "totalTva"::text AS tva, "totalTtc"::text AS ttc FROM "Facture" WHERE "id" = ${id}`;
      const ventilation = (await prisma.$queryRaw`SELECT "tauxTva"::text AS taux, "totalHt"::text AS ht, "totalTva"::text AS tva, "totalTtc"::text AS ttc FROM "FactureVentilationTva" WHERE "factureId" = ${id} ORDER BY "tauxTva"`)
        .map((v) => [v.taux, v.ht, v.tva, v.ttc]);
      const ecritures = (await prisma.$queryRaw`SELECT "ordre", "cle", "tauxTva"::text AS taux, "journalCode", "compteNum", "debit"::text AS debit, "credit"::text AS credit FROM "EcritureFacture" WHERE "factureId" = ${id} ORDER BY "ordre"`)
        .map((e) => [e.cle, e.taux, e.journalCode, e.compteNum, e.debit, e.credit]);
      const lignes = (await prisma.$queryRaw`SELECT "nature", "quantite"::text AS q, "prixUnitaireHt"::text AS pu, "tauxTva"::text AS taux, "totalHt"::text AS ht, "totalTtc"::text AS ttc FROM "FactureLigne" WHERE "factureId" = ${id} ORDER BY "ordre"`)
        .map((l) => [l.nature, l.q, l.pu, l.taux, l.ht, l.ttc]);
      return { totaux: [totaux.ht, totaux.tva, totaux.ttc], ventilation, ecritures, lignes };
    };

    // --- Société ---
    // Réglages posés directement en SQL (sans journal), comme identite-fiscale-societe.test.mjs : REGLAGES_DEFAUT, puis `extra`.
    const regler = async (extra = {}) => {
      const valeurs = { ...REGLAGES_DEFAUT, ...extra };
      const colonnes = Object.keys(valeurs);
      const n = await prisma.$executeRawUnsafe(`UPDATE "CompanySettings" SET ${colonnes.map((c, i) => `"${c}" = $${i + 1}`).join(', ')} WHERE "id" = 'singleton'`, ...colonnes.map((c) => valeurs[c]));
      assert.equal(n, 1, 'la ligne de la société existe');
    };

    // --- Clients ---
    const sirenLibre = async () => {
      for (;;) {
        const siren = String(randomInt(100_000_000, 1_000_000_000));
        const [{ n }] = await prisma.$queryRaw`SELECT count(*)::int AS n FROM "Client" WHERE "siren" = ${siren}`;
        if (n === 0) return siren;
      }
    };
    const SITE_FACTURATION = { nom: 'TEST Facturation Paris', adresse: '8 rue du Client', complementAdresse: 'Bâtiment C', codePostal: '75008', ville: 'Paris', codePays: 'FR', estSiteFacturation: true };
    // Siège, créé d'abord, qui n'est pas le site de facturation : un site retenu par sa date de création, son drapeau de siège
    // ou son rang lirait son adresse.
    const SITE_SIEGE = { nom: 'TEST Siège Lyon', adresse: '1 place du Siège', codePostal: '69002', ville: 'Lyon', codePays: 'FR', estSiegeSocial: true, principal: true };
    // Client créé par l'API en session, fiche fiscale complète, avec ses sites (le site de facturation en dernier).
    const clientComplet = async ({ typeClient = 'B2B_FRANCE', sites = [SITE_SIEGE, SITE_FACTURATION], auth = sa(), fiche = {} } = {}) => {
      const siren = typeClient === 'PARTICULIER' ? null : await sirenLibre();
      const corps = typeClient === 'PARTICULIER'
        ? { raisonSociale: `TEST Particulier FE-2a-2 ${suffixe()}`, typeClient }
        : { raisonSociale: `TEST Client FE-2a-2 ${typeClient} ${suffixe()}`, typeClient, siren, siret: `${siren}00017`, tvaIntra: `FR12${siren}`, adresseFacturationElectronique: `${siren}_FACTURES`, ...fiche };
      const client = await ok(appeler('post', '/api/clients', corps, auth), 201);
      const crees = [];
      for (const site of sites) crees.push(await ok(appeler('post', `/api/clients/${client.id}/sites`, site, auth), 201));
      return { client, sites: crees };
    };
    // Copies attendues : la fiche (relue en SQL) et le site donné.
    const ficheEnBase = async (clientId) => {
      const [fiche] = await prisma.$queryRaw`SELECT "typeClient", "siren", "siret", "tvaIntra", "adresseFacturationElectronique" FROM "Client" WHERE "id" = ${clientId}`;
      return fiche;
    };
    const copiesAttendues = (fiche, site) => ({
      clientTypeClient: fiche.typeClient, clientSiren: fiche.siren, clientSiret: fiche.siret, clientTvaIntra: fiche.tvaIntra,
      clientAdresseFacturationElectronique: fiche.adresseFacturationElectronique, clientSiteAdresse: site.adresse,
      clientSiteComplementAdresse: site.complementAdresse ?? null, clientSiteCodePostal: site.codePostal, clientSiteVille: site.ville,
      clientSiteCodePays: site.codePays,
    });

    // --- Facturation ---
    const LIGNE = [{ designation: 'TEST FE-2a-2 maintenance', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }];
    const brouillon = (clientId, { auth = sa(), lignes = LIGNE, origine = { origine: 'HORS_AFFAIRE', motifHorsAffaire: `TEST FE-2a-2 émission ${suffixe()}` } } = {}) => ok(appeler('post', '/api/factures', {
      clientId, dateEmission: jour(), dateEcheance: jour(), ...origine, lignes,
    }, auth), 201);
    const emettre = (id, auth = sa()) => appeler('post', `/api/factures/${id}/emettre`, {}, auth);
    // `options.categorie` : catégorie d'opération choisie sur le brouillon (PATCH …/brouillon) avant l'émission (lot RI-2/C,
    // décision de Nelson du 15-12-2026, « Refus toujours actif » : des natures mêlées ne s'émettent qu'avec elle).
    const emise = async (clientId, options = {}) => {
      const b = await brouillon(clientId, options);
      if (options.categorie) await ok(appeler('patch', `/api/factures/${b.id}/brouillon`, { categorieOperation: options.categorie }, options.auth ?? sa()));
      const res = await ok(emettre(b.id, options.auth ?? sa()));
      assert.equal(res.statut, 'EMISE', JSON.stringify(res));
      return res;
    };
    const annuler = (id, auth = sa()) => appeler('post', `/api/factures/${id}/annuler`, {}, auth);
    const avoirPartiel = (id, lignes, auth = sa()) => appeler('post', `/api/factures/${id}/avoirs`, { lignes }, auth);
    const LIGNE_AVOIR = [{ designation: 'TEST FE-2a-2 avoir', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }];
    const devisEnvoye = async (clientId) => {
      const devis = await ok(appeler('post', '/api/devis', { clientId, objet: `TEST FE-2a-2 devis ${suffixe()}`, lignes: [{ designation: 'TEST FE-2a-2 pose', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
      await ok(appeler('put', `/api/devis/${devis.id}/statut`, { statut: 'ENVOYE' }));
      return devis;
    };
    const signer = (devisId) => appeler('post', `/api/devis/${devisId}/signature`, { signataire: 'TEST Signataire FE-2a-2', confirme: true });
    // Texte d'un PDF (pdf-parse).
    const textePdf = async (chemin) => {
      const res = await request(app).get(chemin).set(sa()).buffer(true).parse((reponse, fin) => { const morceaux = []; reponse.on('data', (m) => morceaux.push(m)); reponse.on('end', () => fin(null, Buffer.concat(morceaux))); });
      assert.equal(res.status, 200, `${chemin} : ${res.status}`);
      const lecteur = new PDFParse({ data: res.body });
      const { text } = await lecteur.getText();
      await lecteur.destroy();
      return text;
    };
    // Pièce lue par la liste (GET /api/factures) d'un compte, ou undefined si elle n'y est pas.
    const dansLaListe = async (id, auth) => (await ok(appeler('get', '/api/factures', null, auth))).find((f) => f.id === id);

    // --- Pièces d'avant le lot, écrites en SQL (règle 4 : aucune reprise ; critère 11) ---
    // Facture émise : une ligne de 100,00 € HT à 20 %, sa ventilation, ses écritures équilibrées, scellées, dans une
    // transaction (les gardes différées vérifiées au COMMIT), identité d'avant le lot, sans aucune copie.
    async function factureAvantLot(db, id, numero) {
      await db.query('BEGIN');
      try {
        await db.query(`INSERT INTO "Facture" ("id", "numero", "annee", "clientId", "clientRaisonSociale", "clientAdresse", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "motifHorsAffaire", "identiteEmetteurId", "emisLe", "creeParType", "updatedAt")
          VALUES ($1, $2, $3, $4, $5, $6, 'EMISE', 'FACTURE', $7::date, $7::date, 100, 20, 120, 'HORS_AFFAIRE', 'TEST pièce d’avant FE-2a-2', $8, now(), 'ADMIN', now())`,
        [id, numero, Number(jourIso().slice(0, 4)), AVANT.client, CLIENT_AVANT.raisonSociale, '3 rue d’Avant\nBâtiment A\n14000 Caen', jourIso(), AVANT.identite]);
        await db.query(`INSERT INTO "FactureLigne" ("id", "factureId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "totalHt", "totalTtc") VALUES ($1, $2, 0, $3, 'PRESTATION', 1, 100, 20, 100, 120)`, [randomUUID(), id, `TEST ${numero}`]);
        await db.query(`INSERT INTO "FactureVentilationTva" ("id", "factureId", "tauxTva", "totalHt", "totalTva", "totalTtc") VALUES ($1, $2, 20, 100, 20, 120)`, [randomUUID(), id]);
        for (const [ordre, [cle, taux, compte, debit, credit]] of [['CLIENT', null, '411000', '120', '0'], ['VENTE_PRESTATION', null, '706000', '0', '100'], ['TVA:20', 20, '445710', '0', '20']].entries()) {
          await db.query(`INSERT INTO "EcritureFacture" ("id", "factureId", "ordre", "cle", "tauxTva", "journalCode", "compteNum", "compteLib", "debit", "credit") VALUES ($1, $2, $3, $4, $5, 'VE', $6, $7, $8, $9)`,
            [randomUUID(), id, ordre, cle, taux, compte, `TEST ${cle}`, debit, credit]);
        }
        await db.query('UPDATE "Facture" SET "ecrituresScellees" = true WHERE "id" = $1', [id]);
        await db.query('COMMIT');
      } catch (erreur) { await db.query('ROLLBACK').catch(() => {}); throw erreur; }
    }
    async function brouillonAvantLot(db, id) {
      await db.query('BEGIN');
      try {
        await db.query(`INSERT INTO "Facture" ("id", "clientId", "clientRaisonSociale", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "motifHorsAffaire", "creeParType", "updatedAt")
          VALUES ($1, $2, $3, $4::date, $4::date, 100, 20, 120, 'HORS_AFFAIRE', 'TEST brouillon d’avant FE-2a-2', 'ADMIN', now())`, [id, AVANT.client, CLIENT_AVANT.raisonSociale, jourIso()]);
        await db.query(`INSERT INTO "FactureLigne" ("id", "factureId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "totalHt", "totalTtc") VALUES ($1, $2, 0, 'TEST brouillon d’avant', 'PRESTATION', 1, 100, 20, 100, 120)`, [randomUUID(), id]);
        await db.query(`INSERT INTO "FactureVentilationTva" ("id", "factureId", "tauxTva", "totalHt", "totalTva", "totalTtc") VALUES ($1, $2, 20, 100, 20, 120)`, [randomUUID(), id]);
        await db.query('COMMIT');
      } catch (erreur) { await db.query('ROLLBACK').catch(() => {}); throw erreur; }
    }
    // Empreinte de toute la base par un client pg, les colonnes nouvelles écartées de Facture et de IdentiteEmetteur.
    const empreintePg = async (db, sansColonnesDuLot) => {
      const tables = (await db.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((r) => r.tablename);
      const sql = tables.map((t) => sqlEmpreinte(t, [...(COLONNES_RETIREES[t] ?? []), ...(sansColonnesDuLot ? [...({ Facture: COLONNES_FACTURE, IdentiteEmetteur: COLONNES_IDENTITE }[t] ?? []), ...(COLONNES_POSTERIEURES[t] ?? []), ...(COLONNES_POSTERIEURES_DEFAUT[t] ?? [])] : [])])).join(' UNION ALL ');
      return Object.fromEntries((await db.query(sql)).rows.map(({ t, n, h }) => [t, `${n}:${h}`]));
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      await administrationPg.query(`CREATE DATABASE "${nomBase}"`);
      baseCreee = true;
      // 1. Base d'avant le lot.
      const avantLot = migrationsJusqua(MIGRATION);
      dossierMigrations = avantLot.dossier;
      deployer(avantLot.schema, cible.toString());
      // 2. Société, identité figée, client et pièces d'avant le lot.
      const db = new pg.Client({ connectionString: cible.toString() });
      await db.connect();
      try {
        await db.query(`INSERT INTO "CompanySettings" ("id", "raisonSociale", "nomCommercial", "siret", "tvaIntra", "adresse", "codePostal", "ville", "codePays", "telephone", "email", "siteWeb", "piedFacture", "couleurPrimaire", "fuseauHoraire",
            "siren", "adresseReceptionStatuts", "optionDebits", "moyenPaiementAttendu", "iban", "bic", "updatedAt")
          VALUES ('singleton', $1, $2, $3, $4, $5, $6, $7, 'FR', $8, $9, $10, $11, $12, 'Europe/Paris', $13, $14, true, 'VIREMENT', $15, $16, now())`,
        [SOCIETE.raisonSociale, SOCIETE.nomCommercial, SOCIETE.siret, SOCIETE.tvaIntra, SOCIETE.adresse, SOCIETE.codePostal, SOCIETE.ville, SOCIETE.telephone, SOCIETE.email, SOCIETE.siteWeb, SOCIETE.piedFacture, SOCIETE.couleurPrimaire, SIREN_SOCIETE, STATUTS, IBAN_1, BIC_1]);
        const copie = copieAvantLot();
        await db.query(`INSERT INTO "IdentiteEmetteur" ("id", "empreinte", "raisonSociale", "nomCommercial", "siret", "tvaIntra", "adresse", "codePostal", "ville", "pays", "telephone", "email", "siteWeb", "piedDocument", "couleurPrimaire", "logoId")
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NULL)`,
        [AVANT.identite, empreinteDe(copie), copie.raisonSociale, copie.nomCommercial, copie.siret, copie.tvaIntra, copie.adresse, copie.codePostal, copie.ville, copie.pays, copie.telephone, copie.email, copie.siteWeb, copie.piedDocument, copie.couleurPrimaire]);
        await db.query(`INSERT INTO "Client" ("id", "raisonSociale", "typeClient", "siren", "siret", "tvaIntra", "adresseFacturationElectronique", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7, now())`,
          [AVANT.client, CLIENT_AVANT.raisonSociale, CLIENT_AVANT.typeClient, CLIENT_AVANT.siren, CLIENT_AVANT.siret, CLIENT_AVANT.tvaIntra, CLIENT_AVANT.adresseFacturationElectronique]);
        await db.query(`INSERT INTO "ClientSite" ("id", "clientId", "nom", "adresse", "complementAdresse", "codePostal", "ville", "codePays", "estSiteFacturation", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, now())`,
          [AVANT.site, AVANT.client, SITE_AVANT.nom, SITE_AVANT.adresse, SITE_AVANT.complementAdresse, SITE_AVANT.codePostal, SITE_AVANT.ville, SITE_AVANT.codePays]);
        await factureAvantLot(db, AVANT.annuler, 'TESTAVANT-0001');
        await factureAvantLot(db, AVANT.regler, 'TESTAVANT-0002');
        await factureAvantLot(db, AVANT.partiel, 'TESTAVANT-0003');
        await brouillonAvantLot(db, AVANT.brouillon);
        etatAvantMigration = await empreintePg(db, false);
        etatAvantColonnes = Object.fromEntries((await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ParametresRemuneration'`)).rows.map((r) => [r.column_name, true]));
        // 3. La migration du lot (et toute migration qui la suivrait), par le dossier du dépôt. L'état relevé juste après sert au
        // test de la migration (critère 11), avant que l'application n'écrive quoi que ce soit.
        deployer(join(dossierPrisma, 'schema.prisma'), cible.toString());
        etatApresMigration = {
          empreinte: await empreintePg(db, true),
          nouvellesNonNulles: (await db.query(`SELECT count(*)::int AS n FROM "Facture" WHERE ${[...COLONNES_FACTURE, ...COLONNES_POSTERIEURES.Facture].map((c) => `"${c}" IS NOT NULL`).join(' OR ')}`)).rows[0].n
            + (await db.query(`SELECT count(*)::int AS n FROM "IdentiteEmetteur" WHERE ${COLONNES_IDENTITE.map((c) => `"${c}" IS NOT NULL`).join(' OR ')}`)).rows[0].n
            + (await db.query(`SELECT count(*)::int AS n FROM "FactureLigne" WHERE ${COLONNES_POSTERIEURES.FactureLigne.map((c) => `"${c}" IS NOT NULL`).join(' OR ')}`)).rows[0].n,
          controleSociete: (await db.query(`SELECT "controleFactureElectronique" AS v FROM "CompanySettings"`)).rows.map((r) => r.v),
          engagementRestantFactures: (await db.query(`SELECT DISTINCT "engagementRestant" AS v FROM "Facture"`)).rows.map((r) => r.v),
          regimeSociete: (await db.query(`SELECT "regimeTva" AS v FROM "CompanySettings"`)).rows.map((r) => r.v),
          couleursSociete: (await db.query(`SELECT ${COLONNES_COULEURS_INTERFACE.map((c) => `"${c}"`).join(', ')} FROM "CompanySettings"`)).rows,
          reglagesCommissions: (await db.query(`SELECT ${COLONNES_REGLAGES_COMMISSIONS.map((c) => `"${c}"`).join(', ')} FROM "ParametresRemuneration"`)).rows,
          commercialObligatoireDevis: (await db.query(`SELECT "commercialObligatoireDevis" AS v FROM "ParametresRemuneration"`)).rows.map((r) => r.v),
          datesCommissionsNonNulles: (await db.query(`SELECT count(*)::int AS n FROM "User" WHERE "dateFinContrat" IS NOT NULL`)).rows[0].n
            + (await db.query(`SELECT count(*)::int AS n FROM "Chantier" WHERE "premiereClotureLe" IS NOT NULL`)).rows[0].n,
        };
      } finally {
        await db.end().catch(() => {});
      }
      for (const nom of NOMS_ENVIRONNEMENT) environnementAvant[nom] = process.env[nom];
      delete process.env.AZURE_TENANT_ID;
      delete process.env.AZURE_CLIENT_ID;
      process.env.DATABASE_URL = cible.toString();
      process.env.NODE_ENV = 'test';
      process.env.JWT_SECRET = 'secret-de-test-uniquement';
      process.env.BREAK_GLASS_EMAIL = 'secours@iris.test';
      process.env.BREAK_GLASS_TOKEN = 'jeton-de-secours-de-test-au-moins-32-caracteres';
      process.env.SUPERADMIN_EMAILS = 'secours@iris.test';
      request = (await import('supertest')).default;
      const serveur = await import('../dist/index.js');
      app = serveur.app;
      appPrisma = serveur.prisma;
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      jwt = (await import('jsonwebtoken')).default;
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      // Sous-lot I-1c (#1080) : ce fichier signe des devis sans commercial alors que ses comptes comptent un commercial ; le
      // réglage « commercial obligatoire pour signer un devis », activé par défaut, est désactivé sur sa base (comportement
      // d'avant le lot ; aides/commercial-devis.mjs). Les règles du lot sont prouvées par commercial-devis.test.mjs.
      await desactiverCommercialObligatoireDevis(prisma);
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      const compteSecours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
      assert.equal(compteSecours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      secours = { ...compteSecours, auth: entete(connexion.body.token) };
      for (const [cle, role, extra = {}] of [...ADMINISTRATION, ...ASSISTANTES, ...SANS_GESTION]) {
        const s = suffixe();
        const compte = await prisma.user.create({ data: { email: `fe2a2.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST FE-2a-2 ${cle} ${s}`, role, ...extra } });
        comptes[cle] = { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
      }
      const scopes = (await ok(appeler('get', '/api/admin/api-scopes'))).scopes;
      cleToutes = entete((await ok(appeler('post', '/api/admin/api-keys', { nom: `TEST FE-2a-2 clé tous scopes ${suffixe()}`, scopes }), 201)).apiKey);
      // Plan comptable (TVA à 20 % et à 10 %), règles, mentions légales publiées. Les comptes 411000, 706000 et 445710 sont ceux des
      // écritures des pièces d'avant le lot.
      const compte = (code, libelle, nature) => ok(appeler('post', '/api/comptabilite/comptes', { code, libelle, nature }), 201);
      const clients = await compte('411000', 'TEST Clients FE-2a-2', 'ACTIF');
      const prestations = await compte('706000', 'TEST Prestations FE-2a-2', 'PRODUIT');
      const articles = await compte('707000', 'TEST Articles FE-2a-2', 'PRODUIT');
      const tva20 = await compte('445710', 'TEST TVA 20 FE-2a-2', 'TVA');
      const tva10 = await compte('445711', 'TEST TVA 10 FE-2a-2', 'TVA');
      const motif = 'TEST paramétrage comptable du lot FE-2a-2';
      for (const [cle, donnees] of [['CLIENT', { compteId: clients.id }], ['VENTE_PRESTATION', { compteId: prestations.id }], ['VENTE_ARTICLE', { compteId: articles.id }], ['JOURNAL_VENTES', { journal: 'VE' }]]) {
        await ok(appeler('put', `/api/comptabilite/regles/${cle}`, { ...donnees, motif }));
      }
      await ok(appeler('put', '/api/comptabilite/tva/20', { compteId: tva20.id, motif }));
      await ok(appeler('put', '/api/comptabilite/tva/10', { compteId: tva10.id, motif }));
      const version = await ok(appeler('post', '/api/mentions-legales', { mentions: 'TEST mentions FE-2a-2', cgv: 'TEST CGV FE-2a-2', penalites: 'TEST pénalités FE-2a-2', escompte: 'TEST escompte FE-2c-1', indemniteForfaitaire: 'TEST indemnité FE-2c-1' }), 201);
      await ok(appeler('post', `/api/mentions-legales/${version.version}/publier`));
    });

    after(async () => {
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      for (const nom of NOMS_ENVIRONNEMENT) { if (environnementAvant[nom] === undefined) delete process.env[nom]; else process.env[nom] = environnementAvant[nom]; }
      if (dossierMigrations) rmSync(dossierMigrations, { recursive: true, force: true });
      try {
        if (baseCreee) {
          for (let essai = 1; ; essai += 1) {
            try { await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`); break; } catch (erreur) {
              if (essai >= 5) throw erreur;
              await new Promise((r) => setTimeout(r, 500 * essai));
            }
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 11 et règle 4 : migration sur une base qui contient des pièces émises avant le lot
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 11 : « Sur une base qui contient des pièces émises avant le lot (copies nulles), la migration passe ». Cadrage § 3.1
    // et 3.2 : « Colonnes nouvelles, NULL pour les lignes existantes » ; § 4 : « Règle 4 : aucune reprise des pièces existantes ;
    // leurs copies restent NULL. » Écarte : une reprise qui remplirait les copies des pièces émises (depuis la fiche du jour) ou
    // de l'identité figée (SIREN, code pays) ; une colonne NOT NULL ou avec une valeur par défaut ; une autre ligne réécrite ; la
    // contrainte Facture_copies_emission_check élargie à « non nulle sur toute pièce émise » (la migration échouerait).
    test('critère 11 : la migration passe sur une base qui contient des pièces émises avant le lot, sans reprise : colonnes nouvelles nulles, facultatives, sans défaut, rien d’autre réécrit', async () => {
      const [migration] = await prisma.$queryRaw`SELECT "finished_at", "rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name" = ${MIGRATION}`;
      assert.ok(migration?.finished_at && !migration.rolled_back_at, `migration ${MIGRATION} appliquée`);
      const colonnes = async (table) => Object.fromEntries((await prisma.$queryRaw`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${table}`).map((c) => [c.column_name, [c.data_type, c.is_nullable, c.column_default]]));
      const facture = await colonnes('Facture');
      for (const c of COLONNES_FACTURE) assert.deepEqual(facture[c], ['text', 'YES', null], `Facture.${c}`);
      assert.deepEqual(facture.optionDebitsEmission, ['text', 'YES', null], 'Facture.optionDebitsEmission inchangée');
      const identiteColonnes = await colonnes('IdentiteEmetteur');
      for (const c of COLONNES_IDENTITE) assert.deepEqual(identiteColonnes[c], ['text', 'YES', null], `IdentiteEmetteur.${c}`);
      // Rien d'autre réécrit : l'empreinte de toute la base, colonnes du lot écartées, est celle d'avant la migration ; aucune
      // colonne nouvelle n'est remplie.
      assert.ok(etatAvantMigration && etatApresMigration, 'états relevés autour de la migration');
      // Une table qu'une migration postérieure crée vide (ExerciceComptable, 20261212180000_exercice_comptable : consigne de Claude
      // Code du 12-12-2026) n'est ni reprise ni réécrite : absente avant, elle compte zéro ligne après (empreinte « 0:… »). Une
      // table nouvelle qui porte une ligne, une table existante changée ou supprimée restent des changements.
      const nouvelleEtVide = (table) => !Object.hasOwn(etatAvantMigration, table) && etatApresMigration.empreinte[table]?.startsWith('0:');
      const changees = tablesChangees(etatAvantMigration, etatApresMigration.empreinte).filter((table) => !nouvelleEtVide(table));
      assert.deepEqual(changees, [], 'aucune ligne reprise ni réécrite par la migration');
      assert.equal(etatApresMigration.nouvellesNonNulles, 0, 'aucune copie posée sur une pièce ou une identité d’avant le lot');
      assert.deepEqual(etatApresMigration.engagementRestantFactures, [false], 'K-3a-3a : pièces d’avant marquées hors engagement restant (valeur par défaut, aucune reprise)');
      // FE-2d-3b : la société d'avant porte le réglage désactivé, valeur par défaut de la colonne (aucune reprise à true).
      assert.deepEqual(etatApresMigration.controleSociete, [false], 'réglage du contrôle désactivé sur la société d’avant (FE-2d-3b)');
      assert.deepEqual((await colonnes('CompanySettings')).controleFactureElectronique, ['boolean', 'NO', 'false'], 'CompanySettings.controleFactureElectronique');
      // Régime de TVA (FE-1 Q2 A) : la société d'avant n'en reçoit aucun (aucune valeur par défaut, aucune reprise).
      assert.deepEqual(etatApresMigration.regimeSociete, [null], 'aucun régime de TVA posé sur la société d’avant');
      assert.deepEqual((await colonnes('CompanySettings')).regimeTva, ['text', 'YES', null], 'CompanySettings.regimeTva');
      // Couleurs de l'interface (lot « couleurs paramétrables ») : la société d'avant n'en reçoit aucune (couleurs d'Iris).
      assert.deepEqual(etatApresMigration.couleursSociete, [Object.fromEntries(COLONNES_COULEURS_INTERFACE.map((c) => [c, null]))], 'aucune couleur de l’interface posée sur la société d’avant');
      for (const c of COLONNES_COULEURS_INTERFACE) assert.deepEqual((await colonnes('CompanySettings'))[c], ['text', 'YES', null], `CompanySettings.${c}`);
      // Fait générateur et jour de coupure des commissions (lot I-1a) : la ligne des réglages de rémunération d'avant n'en reçoit
      // aucun (vides à l'installation, aucune reprise).
      assert.deepEqual(etatApresMigration.reglagesCommissions, [Object.fromEntries(COLONNES_REGLAGES_COMMISSIONS.map((c) => [c, null]))], 'aucun fait générateur ni jour de coupure posé sur les réglages d’avant');
      assert.deepEqual((await colonnes('ParametresRemuneration')).commissionFaitGenerateur, ['text', 'YES', null], 'ParametresRemuneration.commissionFaitGenerateur');
      assert.deepEqual((await colonnes('ParametresRemuneration')).commissionJourCoupure, ['integer', 'YES', null], 'ParametresRemuneration.commissionJourCoupure');
      // Commercial obligatoire pour signer un devis (sous-lot I-1c) : la ligne des réglages d'avant le porte activé, valeur par
      // défaut de la colonne choisie par Nelson (et non false, ni nul) ; relevé juste après la migration, avant que la préparation
      // de ce fichier ne le désactive pour ses signatures.
      assert.deepEqual(etatApresMigration.commercialObligatoireDevis, [true], 'réglage « commercial obligatoire pour signer un devis » activé sur la ligne d’avant (I-1c)');
      assert.deepEqual((await colonnes('ParametresRemuneration')).commercialObligatoireDevis, ['boolean', 'NO', 'true'], 'ParametresRemuneration.commercialObligatoireDevis');
      // Anciennes règles générales de rémunération (migration 20261229080000, lot (i)) : retirées de la ligne des réglages, dont
      // l'empreinte, ces colonnes écartées, reste celle d'avant (libellé du barème réduit compris).
      assert.deepEqual(COLONNES_RETIREES.ParametresRemuneration.filter((c) => c in (etatAvantColonnes ?? {})), COLONNES_RETIREES.ParametresRemuneration, 'colonnes présentes avant la migration');
      assert.deepEqual(Object.keys(await colonnes('ParametresRemuneration')).filter((c) => COLONNES_RETIREES.ParametresRemuneration.includes(c)), [], 'anciennes règles générales retirées après la migration');
      // Dates du calcul des commissions (sous-lot I-2a-1) : aucune date de fin du contrat ni de première clôture posée sur les
      // lignes d'avant (aucune reprise, règle 4) ; colonnes en date seule, facultatives, sans valeur par défaut.
      assert.equal(etatApresMigration.datesCommissionsNonNulles, 0, 'aucune date de fin du contrat ni de première clôture posée sur les lignes d’avant (I-2a-1)');
      assert.deepEqual((await colonnes('User')).dateFinContrat, ['date', 'YES', null], 'User.dateFinContrat');
      assert.deepEqual((await colonnes('Chantier')).premiereClotureLe, ['date', 'YES', null], 'Chantier.premiereClotureLe');
      // Contraintes du lot, sous leur nom.
      const contraintes = (await prisma.$queryRaw`SELECT conname FROM pg_constraint WHERE conname IN ('IdentiteEmetteur_codePays_check', 'Facture_clientSiteCodePays_check', 'Facture_copies_emission_check', 'Facture_option_debits_check', 'IdentiteEmetteur_obligatoires_check') ORDER BY conname`).map((c) => c.conname);
      assert.deepEqual(contraintes, ['Facture_clientSiteCodePays_check', 'Facture_copies_emission_check', 'Facture_option_debits_check', 'IdentiteEmetteur_codePays_check', 'IdentiteEmetteur_obligatoires_check']);
    });

    // Critère 11 : « une telle facture reste annulable par son avoir total et réglable ». Critère 7 et choix par défaut 5 : « un
    // avoir [...] porte [...] l'optionDebitsEmission de son origine (nulle si l'origine n'en porte pas) » ; « Avoir d'une pièce
    // d'avant le lot : copies du client et option pour les débits recopiées nulles (avis, note N-4 ; règle 4) » ; aucun bloc
    // paiement sur un avoir. L'identité de l'émetteur de l'avoir est celle du jour (§ 3.5). Écarte : une contrainte qui exige la
    // copie sur toute pièce émise (annulation et règlement refusés en base, 500) ; un avoir qui lirait la fiche du jour ou le
    // réglage du jour à défaut de copie sur l'origine (option B, écartée par C2 du contrôle de cohérence) ; un bloc paiement
    // copié sur l'avoir ; une reprise des copies sur la pièce d'avant le lot à l'occasion de l'annulation ou du règlement.
    test('critère 11 : une facture d’avant le lot reste annulable par son avoir total, qui recopie ses copies nulles ; une autre reste réglable ; une troisième reçoit un avoir partiel sans copie ; leurs copies restent nulles', async () => {
      await regler({ optionDebits: true, moyenPaiementAttendu: 'VIREMENT', iban: IBAN_1, bic: BIC_1 });
      // Annulation par l'avoir total.
      const annulation = await ok(annuler(AVANT.annuler));
      assert.equal(annulation.statut, 'ANNULEE');
      const avoir = await piece(annulation.avoir.id);
      assert.deepEqual([avoir.type, avoir.statut, avoir.factureOrigineId], ['AVOIR', 'EMISE', AVANT.annuler]);
      assert.deepEqual(copiesDe(avoir), COPIES_NULLES, 'avoir total d’une pièce d’avant le lot : aucune copie (ni client, ni option, ni paiement)');
      assert.equal(avoir.clientAdresse, '3 rue d’Avant\nBâtiment A\n14000 Caen', 'adresse imprimée recopiée de l’origine');
      assert.notEqual(avoir.identiteEmetteurId, AVANT.identite, 'identité de l’émetteur du jour, et non celle de l’origine');
      const identiteAvoir = await identite(avoir.identiteEmetteurId);
      assert.deepEqual([identiteAvoir.siren, identiteAvoir.codePays, identiteAvoir.adresseReceptionStatuts], [SIREN_SOCIETE, 'FR', STATUTS], 'identité du jour, copies de la société comprises');
      assert.deepEqual(copiesDe(await piece(AVANT.annuler)), COPIES_NULLES, 'facture annulée d’avant le lot : copies toujours nulles');
      const m = await montants(avoir.id);
      assert.deepEqual(m.totaux, ['100.00', '20.00', '120.00'], 'avoir total aux montants de son origine');
      assert.deepEqual(m.ecritures, [['CLIENT', null, 'VE', '411000', '0.00', '120.00'], ['VENTE_PRESTATION', null, 'VE', '706000', '100.00', '0.00'], ['TVA:20', '20.00', 'VE', '445710', '20.00', '0.00']], 'écritures de l’origine contre-passées');
      // Règlement.
      const reglement = await ok(appeler('post', '/api/reglements', { clientId: AVANT.client, dateReglement: jour(), montant: 120, moyen: 'VIREMENT', affectations: [{ factureId: AVANT.regler, montant: 120 }] }), 201);
      assert.ok(reglement.id);
      const reglee = await piece(AVANT.regler);
      assert.equal(reglee.statut, 'REGLEE', 'facture d’avant le lot réglée');
      assert.deepEqual(copiesDe(reglee), COPIES_NULLES, 'facture réglée d’avant le lot : copies toujours nulles');
      // Avoir partiel.
      const partiel = await ok(avoirPartiel(AVANT.partiel, LIGNE_AVOIR), 201);
      assert.deepEqual(copiesDe(await piece(partiel.id)), COPIES_NULLES, 'avoir partiel d’une pièce d’avant le lot : aucune copie');
      assert.deepEqual(copiesDe(await piece(AVANT.partiel)), COPIES_NULLES);
      // L'identité figée d'avant le lot reste telle qu'elle était, colonnes nouvelles nulles.
      const ligneAvant = await identite(AVANT.identite);
      assert.deepEqual([ligneAvant.empreinte, ligneAvant.siren, ligneAvant.codePays, ligneAvant.adresseReceptionStatuts], [empreinteDe(copieAvantLot()), null, null, null]);
    });

    // Règle 4 et § 3.6 : une pièce d'avant le lot, copies nulles, ne reçoit pas de copie après coup (le figement porte aussi sur
    // le passage de NULL à une valeur). Écarte un déclencheur qui ne comparerait que des valeurs non nulles (`<>` au lieu de
    // IS DISTINCT FROM). Un brouillon d'avant le lot, émis après la migration, reçoit ses copies à l'émission.
    test('règle 4 : une copie ne se pose pas après coup sur une pièce émise d’avant le lot ; un brouillon d’avant le lot reçoit ses copies à son émission', async () => {
      await regler({ optionDebits: null, moyenPaiementAttendu: 'CHEQUE', iban: IBAN_1, bic: BIC_1 });
      for (const colonne of COPIES) {
        await refuseeParLaBase(() => prisma.$executeRawUnsafe(`UPDATE "Facture" SET "${colonne}" = $1 WHERE "id" = $2`, colonne === 'optionDebitsEmission' ? 'NON' : 'FR', AVANT.regler), { message: MESSAGES.figee }, `${colonne} posée après coup sur une pièce d’avant le lot`);
      }
      const emis = await ok(emettre(AVANT.brouillon));
      assert.equal(emis.statut, 'EMISE');
      assert.deepEqual(copiesDe(await piece(AVANT.brouillon)), {
        clientTypeClient: 'B2B_FRANCE', clientSiren: CLIENT_AVANT.siren, clientSiret: CLIENT_AVANT.siret, clientTvaIntra: CLIENT_AVANT.tvaIntra,
        clientAdresseFacturationElectronique: CLIENT_AVANT.adresseFacturationElectronique, clientSiteAdresse: SITE_AVANT.adresse,
        clientSiteComplementAdresse: SITE_AVANT.complementAdresse, clientSiteCodePostal: SITE_AVANT.codePostal, clientSiteVille: SITE_AVANT.ville,
        clientSiteCodePays: 'FR', paiementMoyenAttendu: 'CHEQUE', paiementIban: null, paiementBic: null, optionDebitsEmission: 'NON_RENSEIGNE',
      }, 'brouillon d’avant le lot, émis après : copies de la fiche, option non renseignée, chèque sans IBAN');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 3 : identité figée de l'émetteur
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 3 : « L'identité figée porte le SIREN, le code pays et l'adresse de réception des statuts de la société au jour de
    // l'émission ; deux émissions sans changement partagent la même ligne. » § 3.1 : « l'empreinte les inclut. Conséquence :
    // codePays étant toujours renseigné, la première émission après le lot crée une ligne nouvelle, même sans autre changement ;
    // les lignes d'avant le lot restent, immuables, et gardent leurs pièces ». Choix 2 : « les colonnes nouvelles y entrent
    // toujours ». La signature d'un devis (même table, § 3.1) partage la ligne d'une facture émise avec la même société. Écarte :
    // une copie qui omet l'un des trois champs ; une empreinte qui ne les porte pas (un changement du seul SIREN ou de la seule
    // adresse BT-34 reprendrait la ligne précédente) ; la ligne d'avant le lot reprise ; une ligne nouvelle à chaque émission.
    test('critère 3 : l’identité figée porte SIREN, code pays et adresse de réception des statuts ; deux émissions et une signature sans changement partagent une ligne, nouvelle après le lot ; un changement de l’un des trois en crée une autre', async () => {
      await regler();
      const { client } = await clientComplet();
      const premiere = await emise(client.id);
      const ligne = await identite(premiere.identiteEmetteurId);
      assert.notEqual(premiere.identiteEmetteurId, AVANT.identite, 'la ligne d’avant le lot n’est pas reprise');
      const { id: _id, empreinte: _e, createdAt: _c, siren, codePays, adresseReceptionStatuts, ...communes } = ligne;
      const { empreinte: _ea, createdAt: _ca, id: _ia, siren: _sa, codePays: _cpa, adresseReceptionStatuts: _ara, ...communesAvant } = await identite(AVANT.identite);
      assert.deepEqual(communes, communesAvant, 'mêmes données d’identité imprimées que la ligne d’avant le lot');
      assert.deepEqual({ siren, codePays, adresseReceptionStatuts }, { siren: SIREN_SOCIETE, codePays: 'FR', adresseReceptionStatuts: STATUTS });
      const seconde = await emise(client.id);
      assert.equal(seconde.identiteEmetteurId, premiere.identiteEmetteurId, 'deux émissions sans changement : même ligne');
      const devis = await devisEnvoye(client.id);
      assert.equal((await signer(devis.id)).status, 201);
      const signature = await prisma.devisSignature.findUniqueOrThrow({ where: { devisId: devis.id } });
      assert.equal(signature.identiteEmetteurId, premiere.identiteEmetteurId, 'signature d’un devis : même ligne');
      // Chacun des trois champs, changé seul, donne une ligne nouvelle qui le porte ; la ligne précédente et sa pièce restent.
      const lignes = new Set([premiere.identiteEmetteurId]);
      for (const [quoi, extra, attendu] of [
        ['SIREN', { siren: '845845845' }, { siren: '845845845', codePays: 'FR', adresseReceptionStatuts: STATUTS }],
        ['adresse BT-34', { adresseReceptionStatuts: '732829320_AUTRE' }, { siren: SIREN_SOCIETE, codePays: 'FR', adresseReceptionStatuts: '732829320_AUTRE' }],
        ['code pays BE', { codePays: 'BE' }, { siren: SIREN_SOCIETE, codePays: 'BE', adresseReceptionStatuts: STATUTS }],
        ['SIREN et adresse vides', { siren: null, adresseReceptionStatuts: null }, { siren: null, codePays: 'FR', adresseReceptionStatuts: null }],
      ]) {
        await regler(extra);
        const f = await emise(client.id);
        assert.ok(!lignes.has(f.identiteEmetteurId), `${quoi} : ligne nouvelle`);
        lignes.add(f.identiteEmetteurId);
        const l = await identite(f.identiteEmetteurId);
        assert.deepEqual({ siren: l.siren, codePays: l.codePays, adresseReceptionStatuts: l.adresseReceptionStatuts }, attendu, quoi);
        if (quoi === 'code pays BE') assert.equal(l.pays, 'Belgique', 'pays imprimé : libellé du code (FE-2a-1)');
      }
      assert.deepEqual(await identite(premiere.identiteEmetteurId), ligne, 'ligne de la première émission inchangée');
      assert.equal((await piece(premiere.id)).identiteEmetteurId, premiere.identiteEmetteurId, 'la première facture garde sa ligne');
      await regler();
    });

    // Avis du 12-12-2026, P3 (choix 6) : « la copie porte le code tel qu'il est saisi (GP, MQ, GF, RE, YT, MC compris), sans
    // conversion ». Écarte une conversion des DOM en FR (sur la société comme sur le site du client), ou de Monaco en FR.
    test('avis P3 : codes des DOM et de Monaco copiés tels qu’ils sont saisis, pour la société et pour le site du client', async () => {
      try {
        for (const code of ['GP', 'RE', 'MC']) {
          await regler({ codePays: code });
          const { client } = await clientComplet({ sites: [{ ...SITE_FACTURATION, codePays: code }] });
          const f = await emise(client.id);
          assert.equal((await identite(f.identiteEmetteurId)).codePays, code, `société ${code}`);
          assert.equal((await piece(f.id)).clientSiteCodePays, code, `site ${code}`);
        }
      } finally {
        await regler();
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critères 1 et 4 : copies du client
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 1 : « Une facture émise pour un client « B2B France » porte, relus en base, son type, son SIREN, son SIRET, sa TVA,
    // son adresse électronique de facturation et l'adresse structurée de son site de facturation avec FR. Une modification
    // ultérieure de la fiche ne les change pas. » § 3.2 : site de facturation retenu (SITE_FACTURATION_ORDRE), déjà celui de
    // l'adresse imprimée ; brouillon sans copie. Écarte : une copie lue sur le siège ou le premier site ; une copie qui manque un
    // champ ou en intervertit deux ; une copie posée dès le brouillon ; une copie relue à la lecture (lien vivant vers la fiche) ;
    // une adresse imprimée changée par le lot.
    test('critère 1 : une facture émise pour un client B2B France porte, relus en base, ses copies de la fiche et du site de facturation retenu avec FR ; le brouillon n’en porte aucune ; une modification ultérieure de la fiche et du site ne les change pas', async () => {
      await regler();
      const { client, sites } = await clientComplet();
      const siteFacturation = sites[1];
      const b = await brouillon(client.id);
      assert.deepEqual(copiesDe(await piece(b.id)), COPIES_NULLES, 'brouillon : aucune copie');
      for (const c of COPIES) assert.equal(b[c], null, `réponse de création du brouillon : ${c} nul`);
      const reponse = await ok(emettre(b.id));
      const fiche = await ficheEnBase(client.id);
      const attendues = copiesAttendues(fiche, SITE_FACTURATION);
      assert.deepEqual(attendues, {
        clientTypeClient: 'B2B_FRANCE', clientSiren: client.siren, clientSiret: `${client.siren}00017`, clientTvaIntra: `FR12${client.siren}`,
        clientAdresseFacturationElectronique: `${client.siren}_FACTURES`, clientSiteAdresse: '8 rue du Client', clientSiteComplementAdresse: 'Bâtiment C',
        clientSiteCodePostal: '75008', clientSiteVille: 'Paris', clientSiteCodePays: 'FR',
      }, 'témoin : la fiche en base est celle créée');
      const enBase = await piece(b.id);
      assert.deepEqual(copiesClientDe(enBase), attendues, 'copies du client relues en base');
      assert.equal(enBase.clientAdresse, '8 rue du Client\nBâtiment C\n75008 Paris', 'adresse imprimée inchangée (site de facturation, « France » omise)');
      for (const c of COPIES_CLIENT) assert.equal(reponse[c], attendues[c], `réponse de l’émission : ${c}`);
      // Modification ultérieure de la fiche (type, SIRET, TVA, adresse électronique) et du site (adresse, complément, ville).
      await ok(appeler('put', `/api/clients/${client.id}`, { typeClient: 'B2B_UE', siret: `${client.siren}00025`, tvaIntra: `FR99${client.siren}`, adresseFacturationElectronique: `${client.siren}_COMPTA` }));
      await ok(appeler('put', `/api/clients/${client.id}/sites/${siteFacturation.id}`, { adresse: '9 avenue Nouvelle', complementAdresse: 'Étage 2', codePostal: '75009', ville: 'Paris 9e' }));
      assert.notDeepEqual(copiesAttendues(await ficheEnBase(client.id), { ...SITE_FACTURATION, adresse: '9 avenue Nouvelle' }), attendues, 'témoin : la fiche a changé');
      const apres = await piece(b.id);
      assert.deepEqual(copiesClientDe(apres), attendues, 'copies inchangées après la modification de la fiche');
      assert.equal(apres.clientAdresse, enBase.clientAdresse);
      const lue = await dansLaListe(b.id, sa());
      for (const c of COPIES_CLIENT) assert.equal(lue[c], attendues[c], `GET /api/factures : ${c}`);
    });

    // Q1 A : « FE-2a-2 ne refuse aucune émission pour une donnée manquante, hors les refus actuels ». Un client sans SIRET, TVA ni
    // adresse électronique (SIREN seul) et un particulier s'émettent ; leurs copies portent les valeurs nulles de la fiche.
    // Écarte un refus nouveau, une valeur par défaut inventée (FR pour la TVA, SIREN du site...), un type copié par défaut. Depuis
    // FE-2c-1b (« Qf-4: A », « QB-1: B » de Nelson du 13-12-2026), la facture d'un particulier porte sa date de la prestation,
    // posée par PATCH …/brouillon avant l'émission ; aucune donnée de la fiche n'est exigée de plus.
    test('Q1 A : une fiche sans SIRET, TVA ni adresse électronique, et un particulier, s’émettent sans refus ; les copies portent les valeurs nulles de la fiche', async () => {
      await regler();
      const siren = await sirenLibre();
      const ue = await ok(appeler('post', '/api/clients', { raisonSociale: `TEST Client UE FE-2a-2 ${suffixe()}`, typeClient: 'B2B_UE', siren }), 201);
      const siteUe = { nom: 'TEST Facturation Liège', adresse: '4 rue de Liège', codePostal: '4000', ville: 'Liège', codePays: 'BE', estSiteFacturation: true };
      await ok(appeler('post', `/api/clients/${ue.id}/sites`, siteUe), 201);
      const f = await emise(ue.id);
      assert.deepEqual(copiesClientDe(await piece(f.id)), {
        clientTypeClient: 'B2B_UE', clientSiren: siren, clientSiret: null, clientTvaIntra: null, clientAdresseFacturationElectronique: null,
        clientSiteAdresse: '4 rue de Liège', clientSiteComplementAdresse: null, clientSiteCodePostal: '4000', clientSiteVille: 'Liège', clientSiteCodePays: 'BE',
      });
      const { client: particulier } = await clientComplet({ typeClient: 'PARTICULIER', sites: [SITE_FACTURATION] });
      const brouillonParticulier = await brouillon(particulier.id);
      await ok(appeler('patch', `/api/factures/${brouillonParticulier.id}/brouillon`, { datePrestation: '15-03-2025' }));
      const g = await ok(emettre(brouillonParticulier.id));
      assert.equal(g.statut, 'EMISE', JSON.stringify(g));
      assert.deepEqual(copiesClientDe(await piece(g.id)), { ...copiesAttendues(await ficheEnBase(particulier.id), SITE_FACTURATION), clientTypeClient: 'PARTICULIER', clientSiren: null, clientSiret: null, clientTvaIntra: null, clientAdresseFacturationElectronique: null });
    });

    // Critère 4 : « Une facture adressée à un site belge copie BE ; son texte imprimé reste celui d'aujourd'hui. » Texte d'avant
    // le lot pour un site belge : « 12 rue Principale\n1000 Bruxelles\nBelgique » (critère 5 de FE-1c, pays-codes.test.mjs).
    // Q12 A : le PDF n'imprime ni l'IBAN, ni le BIC, ni l'adresse électronique du client, ni l'adresse BT-34 de la société.
    // Exception décidée par Nelson le 15-12-2026, « Oui aux deux » (RI-1 / RI-2, lot « PDF des factures et des avoirs » ; réserves de l'avis de l'expert-comptable sur
    // #888) : le SIREN et le numéro de TVA intracommunautaire du client copiés à l'émission s'impriment sous son adresse, et rien
    // d'autre de ses copies. Écarte : le libellé copié au lieu du code ; FR copié par défaut ; « Belgique » perdue ou « BE »
    // imprimé ; un bloc paiement ou une adresse électronique imprimés.
    test('critère 4 : une facture adressée à un site belge copie BE, son adresse imprimée reste celle d’avant le lot, et le PDF n’imprime ni IBAN, ni BIC, ni adresse électronique (Q12 A), mais le SIREN et la TVA copiés (RI-1 / RI-2)', async () => {
      await regler({ moyenPaiementAttendu: 'VIREMENT', iban: IBAN_1, bic: BIC_1 });
      const siteBe = { nom: 'TEST Facturation Bruxelles', adresse: '12 rue Principale', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE', estSiteFacturation: true };
      const { client } = await clientComplet({ typeClient: 'B2B_UE', sites: [siteBe] });
      const f = await emise(client.id);
      const enBase = await piece(f.id);
      assert.equal(enBase.clientSiteCodePays, 'BE');
      assert.deepEqual([enBase.clientSiteAdresse, enBase.clientSiteComplementAdresse, enBase.clientSiteCodePostal, enBase.clientSiteVille], ['12 rue Principale', null, '1000', 'Bruxelles']);
      assert.equal(enBase.clientAdresse, '12 rue Principale\n1000 Bruxelles\nBelgique');
      assert.equal(enBase.paiementIban, IBAN_1, 'témoin : l’IBAN est copié');
      const texte = await textePdf(`/api/factures/${f.id}/document.pdf`);
      for (const absent of [IBAN_1, BIC_1, `${client.siren}_FACTURES`, STATUTS]) assert.ok(!texte.includes(absent), `PDF : « ${absent} » ne s’imprime pas (Q12 A)`);
      assert.ok(texte.includes('Belgique'), 'PDF : pays du site belge imprimé');
      // RI-1 / RI-2 : les copies du SIREN et de la TVA du client, relues en base, chacune sur sa ligne, une fois ; rien d'autre.
      assert.deepEqual([enBase.clientSiren, enBase.clientTvaIntra], [client.siren, `FR12${client.siren}`], 'témoins : SIREN et TVA copiés de la fiche');
      const lignesClient = texte.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => /du client :/u.test(l));
      assert.deepEqual(lignesClient, [`SIREN du client : ${client.siren}`, `Numéro de TVA intracommunautaire du client : FR12${client.siren}`], `PDF : identité copiée du client (RI-1 / RI-2)\n${texte}`);
      await regler();
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 2 et § 3.6 : figement et brouillon sans copie, garantis par la base
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 2 : « Un UPDATE SQL d'une de ces copies sur une facture émise est refusé par la base ; un brouillon ne peut en porter
    // aucune (contrainte de la base). » § 3.6 : « colonne par colonne ». Témoins : la même valeur réécrite est admise (la garde
    // compare par IS DISTINCT FROM) ; une autre colonne d'un brouillon s'écrit. Écarte : une colonne oubliée dans
    // interdire_modification_origine_facture_emise ou dans la branche « brouillon » de Facture_copies_emission_check ; un
    // figement qui ne vaudrait que pour la facture et pas pour l'avoir ; une valeur vidée (passage à NULL) admise.
    test('critère 2 : chaque copie d’une facture émise et d’un avoir est refusée par la base, changée ou vidée, rien d’écrit ; un brouillon n’en admet aucune (Facture_copies_emission_check)', async () => {
      await regler({ optionDebits: true, moyenPaiementAttendu: 'VIREMENT', iban: IBAN_1, bic: BIC_1 });
      const { client } = await clientComplet();
      const f = await emise(client.id);
      const avoir = await ok(avoirPartiel(f.id, LIGNE_AVOIR), 201);
      const valeurs = { optionDebitsEmission: 'NON', clientTypeClient: 'PARTICULIER', clientSiteCodePays: 'BE', paiementMoyenAttendu: 'CHEQUE' };
      for (const [quoi, id] of [['facture', f.id], ['avoir', avoir.id]]) {
        const avant = await piece(id);
        for (const colonne of COPIES) {
          if (quoi === 'avoir' && COPIES_PAIEMENT.includes(colonne)) continue;
          assert.notEqual(avant[colonne], null, `${quoi} : témoin, ${colonne} porte une valeur`);
          await refuseeParLaBase(() => prisma.$executeRawUnsafe(`UPDATE "Facture" SET "${colonne}" = $1 WHERE "id" = $2`, valeurs[colonne] ?? `${avant[colonne]}X`, id), { message: MESSAGES.figee }, `${quoi} : ${colonne} changée`);
          await refuseeParLaBase(() => prisma.$executeRawUnsafe(`UPDATE "Facture" SET "${colonne}" = NULL WHERE "id" = $1`, id), { message: MESSAGES.figee }, `${quoi} : ${colonne} vidée`);
          assert.equal(await prisma.$executeRawUnsafe(`UPDATE "Facture" SET "${colonne}" = "${colonne}" WHERE "id" = $1`, id), 1, `${quoi} : ${colonne} réécrite à l’identique, admise`);
        }
        assert.deepEqual(await piece(id), avant, `${quoi} : copies inchangées`);
      }
      // Avoir : aucun bloc paiement, et la base refuse d'en poser un après coup.
      for (const colonne of COPIES_PAIEMENT) {
        await refuseeParLaBase(() => prisma.$executeRawUnsafe(`UPDATE "Facture" SET "${colonne}" = 'VIREMENT' WHERE "id" = $1`, avoir.id), { message: MESSAGES.figee }, `avoir : ${colonne} posée`);
      }
      // Brouillon : chaque copie refusée par la contrainte, sous son nom.
      const b = await brouillon(client.id);
      for (const colonne of COPIES) {
        const valeur = { optionDebitsEmission: 'NON', clientSiteCodePays: 'FR', clientTypeClient: 'B2B_FRANCE', paiementMoyenAttendu: 'VIREMENT' }[colonne] ?? 'TEST';
        await refuseeParLaBase(() => prisma.$executeRawUnsafe(`UPDATE "Facture" SET "${colonne}" = $1 WHERE "id" = $2`, valeur, b.id), { contrainte: 'Facture_copies_emission_check' }, `brouillon : ${colonne}`);
      }
      assert.equal(await prisma.$executeRawUnsafe('UPDATE "Facture" SET "motifHorsAffaire" = $1 WHERE "id" = $2', 'TEST motif changé FE-2a-2', b.id), 1, 'témoin : un brouillon s’écrit');
      // Identité figée : les trois colonnes nouvelles sont immuables (garde existante).
      for (const colonne of COLONNES_IDENTITE) {
        await refuseeParLaBase(() => prisma.$executeRawUnsafe(`UPDATE "IdentiteEmetteur" SET "${colonne}" = 'XX' WHERE "id" = $1`, f.identiteEmetteurId), { message: MESSAGES.identiteFigee }, `IdentiteEmetteur.${colonne}`);
      }
      await regler();
    });

    // § 3.1 et 3.2 : contraintes de forme du code pays copié (`^[A-Z]{2}$` ou NULL, comme ClientSite_codePays_check), sous leur
    // nom. Témoins : un code des DOM et NULL admis. Écarte une contrainte absente ou trop large (minuscules, trois lettres, vide).
    test('§ 3.1 et 3.2 : le code pays copié a la forme de deux majuscules ou NULL (IdentiteEmetteur_codePays_check, Facture_clientSiteCodePays_check)', async () => {
      const ligneIdentite = (db, codePays) => db.$executeRawUnsafe(`INSERT INTO "IdentiteEmetteur" ("id", "empreinte", "raisonSociale", "siret", "adresse", "codePostal", "ville", "couleurPrimaire", "codePays")
        VALUES ($1, $2, 'TEST forme', '73282932000074', '1 rue', '14000', 'Caen', '#1e3a8a', $3)`, randomUUID(), `TEST-FORME-${randomUUID()}`, codePays);
      for (const code of ['fr', 'FRA', '', 'F1']) await refuseeParLaBase(() => ligneIdentite(prisma, code), { contrainte: 'IdentiteEmetteur_codePays_check' }, `IdentiteEmetteur.codePays ${JSON.stringify(code)}`);
      // Facture émise écrite en SQL dans une transaction annulée (les gardes différées ne s'y exécutent pas) : la contrainte de
      // forme est immédiate.
      const insererEmise = (tx, codePays) => tx.$executeRawUnsafe(`INSERT INTO "Facture" ("id", "numero", "annee", "clientId", "clientRaisonSociale", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "motifHorsAffaire", "identiteEmetteurId", "emisLe", "updatedAt", "clientSiteCodePays")
        VALUES ($1, $2, 2026, $3, 'TEST forme', 'EMISE', 'FACTURE', now(), now(), 0, 0, 0, 'HORS_AFFAIRE', 'TEST forme', $4, now(), now(), $5)`, randomUUID(), `TEST-FORME-${randomUUID()}`, AVANT.client, AVANT.identite, codePays);
      const ANNULEE = new Error('transaction de test annulée');
      for (const code of ['be', 'BEL', '']) {
        await refuseeParLaBase(() => prisma.$transaction(async (tx) => { await insererEmise(tx, code); throw ANNULEE; }), { contrainte: 'Facture_clientSiteCodePays_check' }, `Facture.clientSiteCodePays ${JSON.stringify(code)}`);
      }
      // Témoins, dans une transaction annulée : un code des DOM et NULL admis par les deux contraintes.
      for (const code of ['GP', null]) {
        const avant = await empreinte();
        await assert.rejects(prisma.$transaction(async (tx) => { await ligneIdentite(tx, code); await insererEmise(tx, code); throw ANNULEE; }), (e) => e === ANNULEE, `témoin ${code} admis`);
        assert.deepEqual(tablesChangees(avant, await empreinte()), [], `témoin ${code} : transaction annulée`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 5 : option pour les débits
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 5 : « optionDebitsEmission vaut le réglage du jour de l'émission (OUI, NON ou NON_RENSEIGNE), pour toute origine ».
    // § 3.3 : « true → OUI, false → NON, null → NON_RENSEIGNE. Hors facture d'échéance, aucune valeur n'est refusée (Q1 A). » La
    // facture d'échéance garde ses refus (contrats-recurrents-facture-echeance-brouillon.test.mjs). Écarte : une copie limitée
    // aux factures d'échéance (K-1b) ; « non renseigné » copié NULL ou NON (Q1 C de K-1b) ; un refus étendu aux autres origines ;
    // une copie relue au réglage du jour après l'émission.
    test('critère 5 : l’option pour les débits du jour est copiée OUI, NON ou NON_RENSEIGNE sur une facture hors affaire, d’intervention et de chantier, sans refus, puis figée', async () => {
      const { client } = await clientComplet();
      const intervention = await ok(appeler('post', '/api/interventions', { clientId: client.id, titre: `TEST intervention FE-2a-2 ${suffixe()}` }), 201);
      const devis = await devisEnvoye(client.id);
      assert.equal((await signer(devis.id)).status, 201);
      const chantier = await ok(appeler('post', `/api/devis/${devis.id}/convertir`, { cible: 'CHANTIER' }), 201);
      const origines = [
        ['hors affaire', undefined],
        ['intervention', { origine: 'INTERVENTION', interventionId: intervention.id }],
        ['chantier', { origine: 'CHANTIER', chantierId: chantier.id }],
      ];
      const emises = [];
      for (const [reglage, attendu] of [[true, 'OUI'], [false, 'NON'], [null, 'NON_RENSEIGNE']]) {
        await regler({ optionDebits: reglage });
        for (const [quoi, origine] of origines) {
          if (quoi !== 'hors affaire' && attendu !== 'OUI') continue;
          const f = await emise(client.id, origine ? { origine } : {});
          assert.equal(f.optionDebitsEmission, attendu, `${quoi}, réglage ${reglage} : réponse`);
          assert.equal((await piece(f.id)).optionDebitsEmission, attendu, `${quoi}, réglage ${reglage} : en base`);
          emises.push([f.id, attendu]);
        }
      }
      await regler({ optionDebits: true });
      for (const [id, attendu] of emises) assert.equal((await piece(id)).optionDebitsEmission, attendu, 'copie figée après un changement du réglage');
      await regler();
    });

    // § 3.3 : « les données de la société copiées (option pour les débits, moyen de paiement, IBAN, BIC) sont lues sous le verrou
    // partagé de CompanySettings, pris une fois au début de l'émission [...], pour que l'identité, le paiement et l'option portent
    // sur le même état ». Une transaction de test tient la société (FOR UPDATE) et la change (raison sociale, option, moyen, IBAN,
    // BIC) ; l'émission attend ce verrou, puis copie le nouvel état entier. Écarte : une option ou un bloc paiement lus avant le
    // verrou (ancien état copié à côté de la nouvelle identité) ; une émission qui n'attend pas.
    test('§ 3.3 : l’émission attend le verrou de la société, puis copie identité, option et paiement d’un même état', async () => {
      await regler({ optionDebits: false, moyenPaiementAttendu: 'CHEQUE', iban: IBAN_1, bic: BIC_1 });
      const { client } = await clientComplet();
      const b = await brouillon(client.id);
      const nouvelleRaison = `TEST Émetteur renommé ${suffixe()}`;
      const tenue = await tenirVerrou(prisma, async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "CompanySettings" WHERE "id" = 'singleton' FOR UPDATE`;
        await tx.$executeRaw`UPDATE "CompanySettings" SET "raisonSociale" = ${nouvelleRaison}, "optionDebits" = true, "moyenPaiementAttendu" = 'VIREMENT', "iban" = ${IBAN_2}, "bic" = ${BIC_2} WHERE "id" = 'singleton'`;
      }, { contexte: 'verrou de la société' });
      let fini = false;
      const reponse = emettre(b.id).then((r) => { fini = true; return r; });
      try {
        assert.equal(await attendreArbre(prisma, tenue.pid, { fini: () => fini }), true, 'l’émission attend le verrou de la société');
      } finally {
        tenue.liberer();
        await tenue.fin;
      }
      const res = await reponse;
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const f = await piece(b.id);
      assert.equal((await identite(f.identiteEmetteurId)).raisonSociale, nouvelleRaison, 'identité du nouvel état');
      assert.deepEqual([f.optionDebitsEmission, f.paiementMoyenAttendu, f.paiementIban, f.paiementBic], ['OUI', 'VIREMENT', IBAN_2, BIC_2], 'option et paiement du même état');
      await regler();
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 6 : bloc paiement
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 6 : « Un moyen « virement » copie l'IBAN et le BIC ; un autre moyen ne copie que le moyen ; un moyen vide ne copie
    // rien et n'empêche pas l'émission. » § 3.4 : valeur d'Iris, sans code UNTDID ; « Un virement sans IBAN [...] le contrôle de
    // FE-1 le signale déjà ; un refus éventuel revient à FE-2d. » Écarte : IBAN et BIC copiés pour un autre moyen (prélèvement
    // compris) ; le moyen omis ; un refus pour un moyen vide ou un virement sans IBAN ; un code UNTDID (30, 58...) au lieu de la
    // valeur d'Iris ; une copie relue au réglage du jour.
    test('critère 6 : virement → moyen, IBAN et BIC ; autre moyen → le moyen seul ; moyen vide → rien, sans refus ; virement sans IBAN ni BIC → le moyen seul, sans refus ; figé ensuite', async () => {
      const { client } = await clientComplet();
      const cas = [
        ['virement', { moyenPaiementAttendu: 'VIREMENT', iban: IBAN_1, bic: BIC_1 }, { paiementMoyenAttendu: 'VIREMENT', paiementIban: IBAN_1, paiementBic: BIC_1 }],
        ...['CHEQUE', 'CARTE', 'PRELEVEMENT', 'ESPECES'].map((moyen) => [moyen, { moyenPaiementAttendu: moyen, iban: IBAN_1, bic: BIC_1 }, { paiementMoyenAttendu: moyen, paiementIban: null, paiementBic: null }]),
        ['moyen vide', { moyenPaiementAttendu: null, iban: IBAN_1, bic: BIC_1 }, PAIEMENT_NUL],
        ['virement sans IBAN ni BIC', { moyenPaiementAttendu: 'VIREMENT', iban: null, bic: null }, { paiementMoyenAttendu: 'VIREMENT', paiementIban: null, paiementBic: null }],
        ['virement sans BIC', { moyenPaiementAttendu: 'VIREMENT', iban: IBAN_2, bic: null }, { paiementMoyenAttendu: 'VIREMENT', paiementIban: IBAN_2, paiementBic: null }],
      ];
      const emises = [];
      for (const [quoi, reglage, attendu] of cas) {
        await regler(reglage);
        const f = await emise(client.id);
        const enBase = await piece(f.id);
        assert.deepEqual(Object.fromEntries(COPIES_PAIEMENT.map((c) => [c, enBase[c]])), attendu, `${quoi} : en base`);
        assert.deepEqual(Object.fromEntries(COPIES_PAIEMENT.map((c) => [c, f[c]])), attendu, `${quoi} : réponse de l’émission`);
        emises.push([f.id, attendu]);
      }
      await regler({ moyenPaiementAttendu: 'VIREMENT', iban: IBAN_2, bic: BIC_2 });
      for (const [id, attendu] of emises) {
        const enBase = await piece(id);
        assert.deepEqual(Object.fromEntries(COPIES_PAIEMENT.map((c) => [c, enBase[c]])), attendu, 'bloc paiement figé après un changement de la société');
      }
      await regler();
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 7 : avoirs
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 7 : « Un avoir total ou partiel porte les copies du client de sa facture d'origine, même si la fiche du client a changé
    // depuis, l'optionDebitsEmission de son origine (nulle si l'origine n'en porte pas) et aucun bloc paiement ; son identité
    // d'émetteur est celle du jour. » Questions FE-2a-2 Q2, Q3 et Q4, option A sans réponse. Écarte : les copies du jour (Q3 B) ;
    // l'adresse électronique du jour (Q3 C) ; l'option du jour (Q2 B) ou aucune (Q2 C) ; le bloc paiement de l'origine (Q4 B), du
    // jour, ou le moyen seul (Q4 C) ; l'identité de l'émetteur de l'origine.
    test('critère 7 : avoir total et avoirs partiels recopient les copies du client et l’option de leur origine, même après un changement de la fiche, du site et de la société ; aucun bloc paiement ; identité de l’émetteur du jour', async () => {
      await regler({ optionDebits: true, moyenPaiementAttendu: 'VIREMENT', iban: IBAN_1, bic: BIC_1 });
      const { client, sites } = await clientComplet();
      const totale = await emise(client.id);
      const partielle = await emise(client.id);
      await regler({ optionDebits: null, moyenPaiementAttendu: 'VIREMENT', iban: IBAN_1, bic: BIC_1 });
      const nonRenseignee = await emise(client.id);
      const origines = Object.fromEntries(await Promise.all([['totale', totale.id], ['partielle', partielle.id], ['nonRenseignee', nonRenseignee.id]].map(async ([k, id]) => [k, await piece(id)])));
      assert.deepEqual([origines.totale.optionDebitsEmission, origines.partielle.optionDebitsEmission, origines.nonRenseignee.optionDebitsEmission], ['OUI', 'OUI', 'NON_RENSEIGNE'], 'témoin : options des origines');
      // La fiche, le site de facturation (code pays compris) et la société changent.
      await ok(appeler('put', `/api/clients/${client.id}`, { typeClient: 'B2B_UE', siret: `${client.siren}00033`, tvaIntra: `FR77${client.siren}`, adresseFacturationElectronique: `${client.siren}_NOUVELLE` }));
      await ok(appeler('put', `/api/clients/${client.id}/sites/${sites[1].id}`, { adresse: '12 rue Principale', complementAdresse: null, codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' }));
      const raisonDuJour = `TEST Émetteur du jour ${suffixe()}`;
      await regler({ raisonSociale: raisonDuJour, optionDebits: false, moyenPaiementAttendu: 'CHEQUE', iban: IBAN_2, bic: BIC_2 });
      const verifierAvoir = async (avoirId, origine, quoi) => {
        const avoir = await piece(avoirId);
        assert.equal(avoir.type, 'AVOIR');
        assert.deepEqual(copiesClientDe(avoir), copiesClientDe(origine), `${quoi} : copies du client de l’origine`);
        assert.equal(avoir.optionDebitsEmission, origine.optionDebitsEmission, `${quoi} : option de l’origine`);
        assert.deepEqual(Object.fromEntries(COPIES_PAIEMENT.map((c) => [c, avoir[c]])), PAIEMENT_NUL, `${quoi} : aucun bloc paiement`);
        assert.equal(avoir.clientAdresse, origine.clientAdresse, `${quoi} : adresse imprimée de l’origine`);
        assert.notEqual(avoir.identiteEmetteurId, origine.identiteEmetteurId, `${quoi} : identité du jour, distincte de celle de l’origine`);
        assert.equal((await identite(avoir.identiteEmetteurId)).raisonSociale, raisonDuJour, `${quoi} : identité du jour`);
        return avoir;
      };
      const annulation = await ok(annuler(totale.id));
      for (const c of COPIES_CLIENT) assert.equal(annulation.avoir[c], origines.totale[c], `réponse de l’annulation : avoir.${c}`);
      await verifierAvoir(annulation.avoir.id, origines.totale, 'avoir total');
      const p1 = await ok(avoirPartiel(partielle.id, LIGNE_AVOIR), 201);
      for (const c of [...COPIES_CLIENT, 'optionDebitsEmission']) assert.equal(p1[c], origines.partielle[c], `réponse de l’avoir partiel : ${c}`);
      await verifierAvoir(p1.id, origines.partielle, 'premier avoir partiel');
      const p2 = await ok(avoirPartiel(partielle.id, LIGNE_AVOIR), 201);
      await verifierAvoir(p2.id, origines.partielle, 'second avoir partiel');
      const p3 = await ok(avoirPartiel(nonRenseignee.id, LIGNE_AVOIR), 201);
      await verifierAvoir(p3.id, origines.nonRenseignee, 'avoir partiel d’une origine NON_RENSEIGNE');
      // Les origines n'ont pas changé.
      for (const [k, id] of [['totale', totale.id], ['partielle', partielle.id], ['nonRenseignee', nonRenseignee.id]]) {
        assert.deepEqual(copiesDe(await piece(id)), copiesDe(origines[k]), `${k} : copies de l’origine inchangées`);
      }
      await regler();
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 8 : montants identiques à ceux d'avant le lot
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 8 : « Totaux, ventilation et écritures identiques à ceux d'avant le lot, sur un jeu de factures et d'avoirs rejoué. »
    // Attendus : ceux que calcule le code d'avant le lot (main à 9b236ef : commun/montants.ts, factures/metier.ts,
    // comptabilite/metier.ts), rejoués sur ce même jeu par le compte rendu des tests. Jeu choisi pour que chaque autre lecture
    // donne un autre résultat :
    //  - ligne 2,5 × 41,33 € = 103,325 € : arrondi commercial à 103,33 € (un arrondi au pair ou une troncature donnerait 103,32 €) ;
    //  - TVA à 20 % sur la base cumulée 103,36 € = 20,672 → 20,67 € (TVA ligne par ligne : 20,666 → 20,67 et 0,006 → 0,01, soit
    //    20,68 €) ;
    //  - TVA à 10 % sur 1,05 € = 0,105 → 0,11 € (au pair ou tronquée : 0,10 €) ;
    //  - totaux 104,41 / 20,78 / 125,19 € (somme des TTC des lignes : 124,00 + 0,04 + 1,16 = 125,20 €) ;
    //  - premier avoir partiel de 0,03 € HT à 20 % : TVA 0,01 € ; second avoir de 0,03 € HT : TVA = arrondi(0,06 × 20 %) −
    //    arrondi(0,03 × 20 %) = 0,01 − 0,01 = 0,00 € (TVA propre à l'avoir : 0,01 €), sans écriture de TVA ;
    //  - avoir total d'une facture identique : mêmes totaux et ventilation, écritures contre-passées.
    // Écarte : un montant, une ventilation ou une écriture que le lot changerait en passant par le module des copies (lignes
    // d'avoir, ventilation recopiée, écritures de l'origine).
    test('critère 8 : totaux, ventilation et écritures d’une facture, de ses avoirs partiels et d’un avoir total identiques à ceux d’avant le lot', async () => {
      await regler({ optionDebits: true, moyenPaiementAttendu: 'VIREMENT', iban: IBAN_1, bic: BIC_1 });
      const { client } = await clientComplet();
      const LIGNES = [
        { designation: 'TEST FE-2a-2 pose', nature: 'PRESTATION', quantite: 2.5, prixUnitaireHt: 41.33, tauxTva: 20 },
        { designation: 'TEST FE-2a-2 réglage', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 0.03, tauxTva: 20 },
        { designation: 'TEST FE-2a-2 fourniture', nature: 'ARTICLE', quantite: 3, prixUnitaireHt: 0.35, tauxTva: 10 },
      ];
      const LIGNES_ATTENDUES = [['PRESTATION', '2.500', '41.33', '20.00', '103.33', '124.00'], ['PRESTATION', '1.000', '0.03', '20.00', '0.03', '0.04'], ['ARTICLE', '3.000', '0.35', '10.00', '1.05', '1.16']];
      const FACTURE = {
        totaux: ['104.41', '20.78', '125.19'],
        ventilation: [['10.00', '1.05', '0.11', '1.16'], ['20.00', '103.36', '20.67', '124.03']],
        ecritures: [['CLIENT', null, 'VE', '411000', '125.19', '0.00'], ['VENTE_PRESTATION', null, 'VE', '706000', '0.00', '103.36'], ['VENTE_ARTICLE', null, 'VE', '707000', '0.00', '1.05'],
          ['TVA:10', '10.00', 'VE', '445711', '0.00', '0.11'], ['TVA:20', '20.00', 'VE', '445710', '0.00', '20.67']],
        lignes: LIGNES_ATTENDUES,
      };
      const a = await emise(client.id, { lignes: LIGNES, categorie: 'M' });
      assert.deepEqual(await montants(a.id), FACTURE, 'facture A');
      const AVOIR_003 = [{ designation: 'TEST FE-2a-2 avoir réglage', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 0.03, tauxTva: 20 }];
      const p1 = await ok(avoirPartiel(a.id, AVOIR_003), 201);
      assert.deepEqual(await montants(p1.id), {
        totaux: ['0.03', '0.01', '0.04'], ventilation: [['20.00', '0.03', '0.01', '0.04']],
        ecritures: [['CLIENT', null, 'VE', '411000', '0.00', '0.04'], ['VENTE_PRESTATION', null, 'VE', '706000', '0.03', '0.00'], ['TVA:20', '20.00', 'VE', '445710', '0.01', '0.00']],
        lignes: [['PRESTATION', '1.000', '0.03', '20.00', '0.03', '0.04']],
      }, 'premier avoir partiel');
      const p2 = await ok(avoirPartiel(a.id, AVOIR_003), 201);
      assert.deepEqual(await montants(p2.id), {
        totaux: ['0.03', '0.00', '0.03'], ventilation: [['20.00', '0.03', '0.00', '0.03']],
        ecritures: [['CLIENT', null, 'VE', '411000', '0.00', '0.03'], ['VENTE_PRESTATION', null, 'VE', '706000', '0.03', '0.00']],
        lignes: [['PRESTATION', '1.000', '0.03', '20.00', '0.03', '0.04']],
      }, 'second avoir partiel : TVA par différence des bases cumulées');
      assert.deepEqual(await montants(a.id), FACTURE, 'facture A inchangée par ses avoirs');
      const b = await emise(client.id, { lignes: LIGNES, categorie: 'M' });
      assert.deepEqual(await montants(b.id), FACTURE, 'facture B');
      const { avoir } = await ok(annuler(b.id));
      assert.deepEqual(await montants(avoir.id), {
        ...FACTURE,
        ecritures: [['CLIENT', null, 'VE', '411000', '0.00', '125.19'], ['VENTE_PRESTATION', null, 'VE', '706000', '103.36', '0.00'], ['VENTE_ARTICLE', null, 'VE', '707000', '1.05', '0.00'],
          ['TVA:10', '10.00', 'VE', '445711', '0.11', '0.00'], ['TVA:20', '20.00', 'VE', '445710', '20.67', '0.00']],
      }, 'avoir total de B');
      await regler();
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 9 : lecture du client sous verrou
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 9 : « Une modification du client pendant l'émission attend la fin de la transaction (verrou). » § 3.2 :
    // exigerIdentiteClient « lit le client et le site de facturation sous FOR SHARE, pour que le contrôle et la copie portent sur
    // le même état ». Une transaction de test tient la séquence des factures (FOR UPDATE) : l'émission, qui a déjà lu le client,
    // l'attend au moment de prendre son numéro ; une modification de la fiche (PUT /api/clients/:id) puis d'un site, lancées
    // alors, attendent l'émission (arbre de blocage) ; à la libération, l'émission copie l'état d'avant, puis les modifications
    // s'écrivent. Écarte une lecture du client sans verrou (la modification passerait pendant l'émission).
    test('critère 9 : une modification de la fiche et du site de facturation pendant l’émission attend la fin de sa transaction ; la facture copie l’état contrôlé', async () => {
      await regler();
      const { client, sites } = await clientComplet();
      await emise(client.id); // la ligne de séquence de l'année existe
      const b = await brouillon(client.id);
      const avant = await ficheEnBase(client.id);
      const annee = Number(jourIso().slice(0, 4));
      const tenue = await tenirVerrou(prisma, async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "SequenceFacture" WHERE "annee" = ${annee} FOR UPDATE`;
      }, { contexte: 'verrou de la séquence' });
      let emissionFinie = false; let ficheFinie = false; let siteFini = false;
      const emission = emettre(b.id).then((r) => { emissionFinie = true; return r; });
      let modification; let modificationSite;
      try {
        assert.equal(await attendreArbre(prisma, tenue.pid, { fini: () => emissionFinie }), true, 'l’émission attend la séquence');
        modification = appeler('put', `/api/clients/${client.id}`, { siret: `${client.siren}00041` }).then((r) => { ficheFinie = true; return r; });
        assert.equal(await attendreArbre(prisma, tenue.pid, { auMoins: 2, fini: () => ficheFinie }), true, 'la modification de la fiche attend la fin de l’émission');
        modificationSite = appeler('put', `/api/clients/${client.id}/sites/${sites[1].id}`, { ville: 'Paris Nouvelle' }).then((r) => { siteFini = true; return r; });
        assert.equal(await attendreArbre(prisma, tenue.pid, { auMoins: 3, fini: () => siteFini }), true, 'la modification du site attend la fin de l’émission');
        assert.equal(ficheFinie || siteFini || emissionFinie, false, 'rien n’a abouti pendant le verrou');
      } finally {
        tenue.liberer();
        await tenue.fin;
      }
      const res = await emission;
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal((await modification).status, 200);
      assert.equal((await modificationSite).status, 200);
      const f = await piece(b.id);
      assert.equal(f.clientSiret, avant.siret, 'SIRET copié : celui d’avant la modification');
      assert.equal(f.clientSiteVille, 'Paris', 'ville copiée : celle d’avant la modification');
      assert.equal((await ficheEnBase(client.id)).siret, `${client.siren}00041`, 'la modification s’est écrite après');
    });

    // § 3.2 : « le contrôle et la copie portent sur le même état ». Une transaction de test tient la fiche (FOR UPDATE) et la
    // change ; l'émission attend ce verrou puis contrôle et copie le nouvel état : SIREN retiré → refus 409, sans rien écrire ni
    // consommer de numéro ; type et SIRET changés → copiés. La signature d'un devis attend de même (« le verrou vaut pour les deux
    // parcours »). Écarte une lecture sans verrou (contrôle et copie de l'ancien état, l'émission n'attendant pas).
    test('§ 3.2 : l’émission et la signature d’un devis attendent la fiche verrouillée, puis contrôlent et copient le nouvel état', async () => {
      await regler();
      const { client } = await clientComplet();
      const pendantVerrou = async (changer, lancer) => {
        const tenue = await tenirVerrou(prisma, async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM "Client" WHERE "id" = ${client.id} FOR UPDATE`;
          await changer(tx);
        }, { contexte: 'verrou de la fiche' });
        let fini = false;
        const reponse = lancer().then((r) => { fini = true; return r; });
        try {
          assert.equal(await attendreArbre(prisma, tenue.pid, { fini: () => fini }), true, 'la requête attend la fiche verrouillée');
        } finally {
          tenue.liberer();
          await tenue.fin;
        }
        return reponse;
      };
      // SIREN retiré pendant l'attente : refus, rien d'écrit.
      const b1 = await brouillon(client.id);
      const sequence = async () => (await prisma.sequenceFacture.findUnique({ where: { annee: Number(jourIso().slice(0, 4)) } }))?.dernierNumero ?? 0;
      const numeroAvant = await sequence();
      const identites = await prisma.identiteEmetteur.count();
      const refus = await pendantVerrou((tx) => tx.$executeRaw`UPDATE "Client" SET "siret" = NULL, "siren" = NULL, "adresseFacturationElectronique" = NULL WHERE "id" = ${client.id}`, () => emettre(b1.id));
      assert.equal(refus.status, 409, JSON.stringify(refus.body));
      assert.equal(refus.body.error, MESSAGES.identiteClient);
      assert.deepEqual([(await piece(b1.id)).statut, copiesDe(await piece(b1.id)), await sequence(), await prisma.identiteEmetteur.count()], ['BROUILLON', COPIES_NULLES, numeroAvant, identites], 'refus : brouillon intact, aucun numéro, aucune identité');
      // Type et SIRET changés pendant l'attente : copiés.
      const siren = await sirenLibre();
      const admis = await pendantVerrou((tx) => tx.$executeRaw`UPDATE "Client" SET "typeClient" = 'ENTITE_PUBLIQUE', "siren" = ${siren}, "siret" = ${`${siren}00058`} WHERE "id" = ${client.id}`, () => emettre(b1.id));
      assert.equal(admis.status, 200, JSON.stringify(admis.body));
      const f = await piece(b1.id);
      assert.deepEqual([f.clientTypeClient, f.clientSiren, f.clientSiret], ['ENTITE_PUBLIQUE', siren, `${siren}00058`], 'copies du nouvel état');
      // Signature d'un devis.
      const devis = await devisEnvoye(client.id);
      const signature = await pendantVerrou((tx) => tx.$executeRaw`UPDATE "Client" SET "tvaIntra" = ${`FR55${siren}`} WHERE "id" = ${client.id}`, () => signer(devis.id));
      assert.equal(signature.status, 201, JSON.stringify(signature.body));
    });

    // § 3.2 : exigerIdentiteClient « lit le client et le site de facturation sous FOR SHARE ». Les routes des sites prennent
    // d'abord la fiche (FOR UPDATE) : le verrou de la fiche suffit pour elles (tests précédents). Ici, une transaction de test
    // écrit le site de facturation sans prendre la fiche : l'émission attend tout de même cette écriture, puis copie le site
    // validé, adresse imprimée comprise. Écarte un site lu sans son propre verrou (mutant joué : la ligne FOR SHARE des sites
    // retirée ; l'émission copierait l'ancien site sans attendre).
    test('§ 3.2 : le site de facturation est lu sous verrou partagé : une écriture du site en cours, même sans le verrou de la fiche, fait attendre l’émission, qui copie le site validé', async () => {
      await regler();
      const { client, sites } = await clientComplet();
      const b1 = await brouillon(client.id);
      const tenue = await tenirVerrou(prisma, async (tx) => {
        await tx.$executeRaw`UPDATE "ClientSite" SET "codePostal" = '69002', "ville" = 'Lyon' WHERE "id" = ${sites[1].id}`;
      }, { contexte: 'écriture du site de facturation' });
      let fini = false;
      const reponse = emettre(b1.id).then((r) => { fini = true; return r; });
      try {
        assert.equal(await attendreArbre(prisma, tenue.pid, { fini: () => fini }), true, 'l’émission attend l’écriture du site de facturation');
      } finally {
        tenue.liberer();
        await tenue.fin;
      }
      const res = await reponse;
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const f = await piece(b1.id);
      assert.deepEqual([f.clientSiteCodePostal, f.clientSiteVille], ['69002', 'Lyon'], 'copies du site validé');
      assert.match(f.clientAdresse, /\n69002 Lyon$/, 'adresse imprimée du même état');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 10 : lecture des copies, IBAN compris, avec les droits de la facture
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 10 : « Les copies se lisent avec les droits actuels de la facture : l'assistante technique lit l'IBAN copié d'une
    // facture de son périmètre, et reçoit 404 pour une autre ; un compte qui ne voit pas la facture ne lit ni ses copies ni son
    // IBAN. » § 3.4, Droits : « l'administration, et l'assistante technique pour les pièces de son périmètre (facturesVisibles),
    // alors que GET /api/company les lui cache ; jamais par une clé (aucune route /api/v1 des factures) ». Choix 4. Écarte : un
    // IBAN copié masqué à l'assistante technique sur sa pièce ; une pièce de l'administration lisible par elle (liste,
    // traçabilité, annulation, avoir) ; une route ouverte aux autres comptes ou à une clé ; la restriction de GET /api/company
    // levée.
    test('critère 10 : l’assistante technique lit l’IBAN copié d’une facture de son poste (liste, traçabilité, émission) et reçoit 404 pour une facture de l’administration ; l’administration lit les deux ; les autres comptes et les clés n’en lisent rien', async () => {
      await regler({ moyenPaiementAttendu: 'VIREMENT', iban: IBAN_1, bic: BIC_1, optionDebits: true });
      const { client } = await clientComplet();
      // Facture du poste de l'assistante technique, créée et émise par elle.
      const bAt = await brouillon(client.id, { auth: par('AT') });
      const emiseAt = await ok(emettre(bAt.id, par('AT')));
      assert.deepEqual([emiseAt.paiementIban, emiseAt.paiementBic, emiseAt.clientSiren], [IBAN_1, BIC_1, client.siren], 'réponse de l’émission par l’assistante technique');
      // Facture de l'administration.
      const fAdmin = await emise(client.id);
      const bAdmin = await brouillon(client.id);
      for (const cle of ['AT', 'AT2']) {
        const lue = await dansLaListe(bAt.id, par(cle));
        assert.ok(lue, `${cle} : facture de son poste dans la liste`);
        assert.deepEqual([lue.paiementMoyenAttendu, lue.paiementIban, lue.paiementBic, lue.optionDebitsEmission], ['VIREMENT', IBAN_1, BIC_1, 'OUI'], `${cle} : IBAN copié lu dans la liste`);
        for (const c of COPIES_CLIENT) assert.ok(Object.hasOwn(lue, c), `${cle} : ${c} lu`);
        const trace = await ok(appeler('get', `/api/factures/${bAt.id}/tracabilite`, null, par(cle)));
        assert.equal(trace.facture.paiementIban, IBAN_1, `${cle} : IBAN copié lu par la traçabilité`);
        // Pièce de l'administration : absente de la liste, 404 partout, rien d'écrit.
        assert.equal(await dansLaListe(fAdmin.id, par(cle)), undefined, `${cle} : facture de l’administration absente de la liste`);
        const liste = await ok(appeler('get', '/api/factures', null, par(cle)));
        assert.ok(liste.every((f) => f.creeParType === 'ASSISTANTE_TECHNIQUE' || f.type === 'AVOIR'), `${cle} : seules les pièces du poste`);
        await sansEcriture(() => appeler('get', `/api/factures/${fAdmin.id}/tracabilite`, null, par(cle)), 404, MESSAGES.introuvable, `${cle} : traçabilité hors périmètre`);
        await sansEcriture(() => annuler(fAdmin.id, par(cle)), 404, MESSAGES.introuvable, `${cle} : annulation hors périmètre`);
        await sansEcriture(() => avoirPartiel(fAdmin.id, LIGNE_AVOIR, par(cle)), 404, MESSAGES.introuvable, `${cle} : avoir partiel hors périmètre`);
        await sansEcriture(() => emettre(bAdmin.id, par(cle)), 404, MESSAGES.introuvable, `${cle} : émission d’un brouillon de l’administration`);
        // L'écran Société garde sa restriction.
        const societe = await ok(appeler('get', '/api/company', null, par(cle)));
        assert.deepEqual([Object.hasOwn(societe, 'iban'), Object.hasOwn(societe, 'bic')], [false, false], `${cle} : GET /api/company sans IBAN ni BIC`);
      }
      // L'administration lit les deux.
      for (const cle of ['SA', 'AD', 'AD-COM', 'DIR']) {
        for (const id of [bAt.id, fAdmin.id]) {
          assert.equal((await dansLaListe(id, par(cle))).paiementIban, IBAN_1, `${cle} : IBAN copié lu (${id === bAt.id ? 'pièce du poste' : 'pièce de l’administration'})`);
          assert.equal((await ok(appeler('get', `/api/factures/${id}/tracabilite`, null, par(cle)))).facture.paiementIban, IBAN_1, `${cle} : traçabilité`);
        }
      }
      // Les autres comptes : 403, sans rien de la facture.
      for (const [cle] of SANS_GESTION) {
        for (const chemin of ['/api/factures', `/api/factures/${fAdmin.id}/tracabilite`, `/api/factures/${bAt.id}/tracabilite`]) {
          const res = await sansEcriture(() => appeler('get', chemin, null, par(cle)), 403, MESSAGES.gestion, `${cle} : ${chemin}`);
          assert.deepEqual(res.body, { error: MESSAGES.gestion }, `${cle} : rien d’autre dans le refus`);
        }
      }
      // Sans session, et par une clé d'intégration à tous les scopes : rien.
      await sansEcriture(() => appeler('get', '/api/factures', null, null), 401, undefined, 'sans session');
      await sansEcriture(() => appeler('get', '/api/factures', null, cleToutes), 401, undefined, 'clé d’intégration sur /api');
      for (const chemin of ['/api/v1/factures', `/api/v1/factures/${fAdmin.id}`, `/api/v1/factures/${fAdmin.id}/tracabilite`]) {
        const res = await appeler('get', chemin, null, cleToutes);
        assert.ok([401, 404].includes(res.status), `${chemin} : ${res.status}`);
        assert.ok(!JSON.stringify(res.body ?? '').includes(IBAN_1) && !String(res.text ?? '').includes(IBAN_1), `${chemin} : aucun IBAN rendu`);
      }
      await regler();
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Refus d'émission sans écriture (refus actuels, que le lot ne change pas)
    // ------------------------------------------------------------------------------------------------------------------

    // Q1 A : « hors les refus actuels (identité de la société et du client, K-1b) ». Un refus laisse le brouillon sans copie et
    // n'écrit rien (empreinte de toute la base) : ni copie, ni identité figée, ni numéro. Écarte des copies écrites avant le
    // contrôle, dans une écriture qui survivrait au refus.
    test('refus actuels : identité du client ou de la société incomplète, 409 sans rien écrire, brouillon sans copie', async () => {
      await regler({ moyenPaiementAttendu: 'VIREMENT', iban: IBAN_1, bic: BIC_1 });
      const sansSiren = await ok(appeler('post', '/api/clients', { raisonSociale: `TEST Client sans SIREN FE-2a-2 ${suffixe()}`, typeClient: 'B2B_FRANCE' }), 201);
      await ok(appeler('post', `/api/clients/${sansSiren.id}/sites`, SITE_FACTURATION), 201);
      const b = await brouillon(sansSiren.id);
      await sansEcriture(() => emettre(b.id), 409, MESSAGES.identiteClient, 'client sans SIREN');
      const { client } = await clientComplet();
      const b2 = await brouillon(client.id);
      await regler({ siret: null });
      try {
        await sansEcriture(() => emettre(b2.id), 409, MESSAGES.identiteSociete, 'société sans SIRET');
      } finally {
        await regler();
      }
      for (const id of [b.id, b2.id]) assert.deepEqual(copiesDe(await piece(id)), COPIES_NULLES, 'brouillon refusé : aucune copie');
    });
  });
}
