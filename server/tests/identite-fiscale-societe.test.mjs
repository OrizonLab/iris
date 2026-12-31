// Lot FE-1a : identité fiscale de la société (cadrage FE-1, version 2 du 05-12-2026, section 2, « FE-1a » : périmètre, modèle
// de données, routes et droits, journalisation, « Prêt à facturer », critères observables 1 à 7 et « Tests » ; section 3,
// « Contrôles de format » ; section 4, questions et choix par défaut).
//
// Périmètre, ordre de Nelson du 05-12-2026 (13:51:13 UTC), mot pour mot : « Périmètre : la fiche FE-1 de
// docs/FACTURATION-ELECTRONIQUE-CIBLE.md, sans ajout. » Fiche FE-1, ligne 444 : « SIREN distinct, SIRET contrôlé (14 chiffres,
// SIREN en tête, BR-FR-09), TVA intracommunautaire contrôlée, option pour les débits, catégorie d'entreprise et date
// d'obligation, régime de TVA, adresse électronique de réception des statuts (BT-34) et de réception des factures, IBAN et BIC,
// moyen de paiement attendu. » Lecture de N-01, confirmée par Nelson le 05-12-2026 : catégorie, régime de TVA et option pour
// les débits sont des réglages de chaque installation, sans valeur par défaut.
//
// Questions sans réponse au cadrage, et ce que le code livre depuis (cadrage, section 4) :
//  - Q2 (liste des régimes de TVA) : « FE-1 se livre sans ce seul champ ». Réponse de Nelson du 13-12-2026, « A » (historique,
//    « Champ « régime de TVA » de la société, liste fermée de quatre valeurs, sans valeur par défaut. Les valeurs sont à confirmer
//    par le cabinet (Q-10). »), livrée par le lot « Régime de TVA de la société » (migration 20261216030000_regime_tva_societe) :
//    `regimeTva`, codes REEL_NORMAL_MENSUEL, REEL_NORMAL_TRIMESTRIEL et FRANCHISE_EN_BASE (SIMPLIFIE retiré avant la fusion :
//    régime supprimé au 01-01-2027, réserve R-932-1 de l'avis de l'expert-comptable sur #932), éprouvé dans la section
//    « Régime de TVA (FE-1 Q2 A) » de ce fichier ;
//  - Q4 (contrôles que la fiche ne demande pas) : réponse A de Nelson du 13-12-2026, « ajouter 1 à 4 », livrée par le lot
//    FE-2d-2 (cadrage v2, § 2.3 et critère 4) : IBAN au format ISO 13616 avec sa clé MOD 97-10, BIC au format ISO 9362, TVA
//    française dont les 9 derniers chiffres sont le SIREN de la société (sans SIREN, la TVA n'est pas rapprochée, comme le
//    SIRET) ; le point (4) concerne les clients (identite-fiscale-clients.test.mjs). Les points 5 et 6 ne sont pas retenus : les
//    adresses de réception (BT-34 et factures) restent en texte normalisé sans contrôle. Avant FE-2d-2, la fiche à la lettre :
//    IBAN et BIC normalisés sans contrôle de format, TVA contrôlée en format seul ;
//  - Q5 (code pays de la société) : hors FE-1a.
// Choix par défaut, à confirmer (cadrage, section 4) : 2 (seuls l'IBAN et le BIC sont réservés à l'administration et exclus de
// la clé company:read) ; 3 (catégorie en liste fermée GE, ETI, PME, MICRO) ; 4 (IBAN et BIC en clair au journal
// d'administration) ; 5 (SIRET stocké en chiffres seuls, contrôlé par l'API sans CHECK en base, valeur antérieure non conforme
// renvoyée refusée) ; 6 (ni clé de Luhn, ni clé de TVA française) ; 9 (option pour les débits à trois états) ; 14 (contrôle
// « Prêt à facturer » non bloquant) ; 18 (moyen de paiement contrôlé contre MOYENS_REGLEMENT, sans CHECK en base).
//
// Chaque refus est prouvé sans aucune écriture : statut, message qui nomme le champ (critère 2), empreinte de toute la base
// (chaque table du schéma public, contenu compris : ni la société, ni le journal, ni `updatedAt` ne changent).
//
// Fichier propre au lot, avec sa base jetable (cadrage, « Tests » : « Les fichiers tournent en parallèle (server/tests/run.mjs:27 ;
// motif de chantier-annule-termine.test.mjs:32). Un SIREN laissé dans le singleton ferait refuser le SIRET que posent une
// cinquantaine d'autres fichiers. ») : TEST_DATABASE_URL ne sert ici que de connexion administrative ; une base neuve est
// créée par copie du modèle migré (aides/base-modele.mjs), servie à l'application montée en mémoire, puis supprimée. Sans
// TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { brancherValidateurFactice } from './aides/validateur-factice.mjs';

const TITRE = 'FE-1a : identité fiscale de la société (SIREN, SIRET et TVA contrôlés, catégorie, date d’obligation, option pour les débits, adresses de réception, IBAN, BIC, moyen de paiement)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Migration du lot (cadrage, « Modèle de données » : une migration, postérieure à celle de #790) et ses colonnes : « colonnes
// nouvelles de CompanySettings, facultatives, sans valeur par défaut », sans `regimeTva` (Q2 sans réponse).
const MIGRATION = '20261205170000_identite_fiscale_societe';
const COLONNES_NOUVELLES = {
  siren: 'text', categorieEntreprise: 'text', dateObligation: 'date', optionDebits: 'boolean',
  adresseReceptionStatuts: 'text', adresseReceptionFactures: 'text', iban: 'text', bic: 'text', moyenPaiementAttendu: 'text',
};
// Colonnes de CompanySettings avant le lot (server/prisma/schema.prisma:492-521 à 94b049f) : le lot n'en retire aucune.
const COLONNES_AVANT = [
  'id', 'raisonSociale', 'nomCommercial', 'siret', 'tvaIntra', 'adresse', 'codePostal', 'ville', 'pays', 'telephone', 'email',
  'siteWeb', 'logoUrl', 'logoDocumentId', 'couleurPrimaire', 'couleurSecondaire', 'prefixeFacture', 'prefixeAvoir', 'piedFacture',
  'fuseauHoraire', 'createdAt', 'updatedAt',
];
// Lot FE-2a-1 (migration 20261206090000_pays_codes ; réponses Q2 A et Q13 A de Nelson du 06-12-2026) : la société reçoit
// `codePays` et perd `pays`. La base de ce fichier est migrée jusqu'au bout : ses colonnes sont celles d'avant FE-1a, ainsi
// changées, plus les neuf de FE-1a. pays-codes.test.mjs éprouve ce changement.
const COLONNES_AVANT_FE2A1 = [...COLONNES_AVANT.filter((colonne) => colonne !== 'pays'), 'codePays'];
// Lot FE-2d-3b (migration 20261214160000_controle_facture_electronique ; FE-2 Q1 A de Nelson du 06-12-2026) : la société reçoit
// le réglage `controleFactureElectronique`, booléen NOT NULL faux par défaut, postérieur à FE-1a ; controle-fe2d3b.test.mjs en
// éprouve le type, la valeur par défaut, les droits et le journal.
// Lot « Régime de TVA de la société » (migration 20261216030000_regime_tva_societe ; réponse de Nelson du 13-12-2026 à FE-1 Q2,
// « A ») : la société reçoit `regimeTva`, texte facultatif sans valeur par défaut, postérieur à FE-1a ; éprouvé plus bas.
// Lot « Couleurs paramétrables de l'interface » (migration 20261218090000_couleurs_interface ; réponse de Nelson du 13-12-2026,
// « Charte graphique : possibilité de parametrer les couleurs de maniere basique. ») : la société reçoit trois réglages, textes
// facultatifs sans valeur par défaut, postérieurs à FE-1a ; couleurs-interface.test.mjs les éprouve.
const COLONNES_APRES_FE1A = ['controleFactureElectronique', 'regimeTva', 'couleurInterfaceFoncee', 'couleurInterfacePrincipale', 'couleurInterfaceAccent'];
const MIGRATION_REGIME = '20261216030000_regime_tva_societe';
// Cadrage du lot, « Migration » : « contrainte CompanySettings_regimeTva_check : NULL ou l'un des codes REEL_NORMAL_MENSUEL,
// REEL_NORMAL_TRIMESTRIEL, SIMPLIFIE, FRANCHISE_EN_BASE » ; « Serveur » : refus REFUS_REGIME_TVA, au texte cité par le cadrage.
// SIMPLIFIE est retiré avant la fusion (réserve R-932-1 de l'avis de l'expert-comptable sur #932 : régime simplifié supprimé au
// 01-01-2027 ; option A de Nelson, « Une valeur ajoutée ou retirée passe par une petite PR ») : il est désormais refusé.
const REGIMES = ['REEL_NORMAL_MENSUEL', 'REEL_NORMAL_TRIMESTRIEL', 'FRANCHISE_EN_BASE'];
const REFUS_REGIME_TVA = 'Régime de TVA inconnu : choisissez réel normal mensuel, réel normal trimestriel ou franchise en base, ou laissez-le non renseigné.';
// Colonnes de IdentiteEmetteur à 94b049f : la copie des champs nouveaux sur la pièce relevait de FE-2 (cadrage, « Hors périmètre » :
// « Copie sur IdentiteEmetteur et sur la facture : FE-2 »). Lot FE-2a-2 (cadrage v3 du 12-12-2026, § 3.1 ; migration
// 20261212130000_copies_identite_emission) : l'identité figée reçoit le SIREN, le code pays et l'adresse de réception des statuts ;
// copies-identite-emission.test.mjs éprouve ces copies.
const COLONNES_IDENTITE_EMETTEUR = [
  'id', 'empreinte', 'raisonSociale', 'nomCommercial', 'siret', 'tvaIntra', 'adresse', 'codePostal', 'ville', 'pays', 'telephone',
  'email', 'siteWeb', 'piedDocument', 'couleurPrimaire', 'logoId', 'createdAt', 'siren', 'codePays', 'adresseReceptionStatuts',
];
// Champs nouveaux lus par tout compte connecté et par la clé company:read (cadrage, « Lecture » : « Les champs nouveaux suivent
// ces lignes : SIREN, catégorie, date d'obligation, régime, option pour les débits, adresses, moyen de paiement »), et les deux
// seuls réservés à l'administration (« Seuls l'IBAN et le BIC sont réservés à l'administration »). Le régime de TVA y entre avec
// son lot (cadrage du lot, « Serveur » : « lecture comme l'identité de la société (tout compte connecté et clé company:read,
// comme categorieEntreprise ; seuls l'IBAN et le BIC sont réservés) ») : chaque test de ce fichier qui parcourt les champs
// nouveaux (lecture par chaque compte et par la clé, journal, saisie vide, refus sans écriture) le couvre donc aussi.
const CHAMPS_PUBLICS = ['siren', 'categorieEntreprise', 'dateObligation', 'optionDebits', 'adresseReceptionStatuts', 'adresseReceptionFactures', 'moyenPaiementAttendu', 'regimeTva'];
const CHAMPS_ADMINISTRATION = ['iban', 'bic'];
const CHAMPS_NOUVEAUX = [...CHAMPS_PUBLICS, ...CHAMPS_ADMINISTRATION];
const CATEGORIES = ['GE', 'ETI', 'PME', 'MICRO'];
// MOYENS_REGLEMENT (server/src/domaines/reglements/metier.ts:7), liste verrouillée jusqu'au lot P3.
const MOYENS_REGLEMENT = ['VIREMENT', 'CHEQUE', 'CARTE', 'PRELEVEMENT', 'ESPECES'];

// SIREN fictifs, et SIRET de chacun : les 9 premiers chiffres sont le SIREN (BR-FR-09). SIRET_A_9 diffère de SIRET_A au seul
// 9e chiffre : une comparaison des 8 premiers chiffres seulement l'admettrait.
const SIREN_A = '845845845'; const SIRET_A = '84584584500017'; const SIRET_A_9 = '84584584600017';
const SIREN_B = '912912912'; const SIRET_B = '91291291200028';
// IBAN fictifs à clé mod 97 valide (ISO 13616), et un IBAN dont la clé est fausse (dernier chiffre changé) : refusé depuis le lot
// FE-2d-2 (Q4 A (1)).
const IBAN_1 = 'FR7630006000011234567890189'; const IBAN_2 = 'FR1420041010050500013M02606'; const IBAN_CLE_FAUSSE = 'FR7630006000011234567890188';
const BIC_1 = 'AGRIFRPP882'; const BIC_2 = 'BNPAFRPPXXX';
// Refus du lot FE-2d-2 (Q4 A, cadrage v2, § 2.3) : texte de l'IBAN cité par le cadrage ; BIC et TVA rapprochée du SIREN, textes
// du code (constantes REFUS_BIC_SOCIETE et REFUS_TVA_SIREN_SOCIETE de administration/identiteFiscale.ts).
const REFUS_IBAN = 'L’IBAN de la société est mal formé ou sa clé est fausse : 2 lettres de pays, 2 chiffres de clé, puis le numéro de compte (15 à 34 caractères en tout).';
const REFUS_BIC = 'Le BIC de la société est mal formé : 8 ou 11 caractères, soit 4 lettres ou chiffres de l’établissement, 2 lettres du pays, 2 lettres ou chiffres de la localisation, puis, s’il y a lieu, 3 lettres ou chiffres de l’agence.';
const REFUS_TVA_SIREN = 'La TVA française de la société doit finir par son SIREN (FR, une clé de 2 caractères, puis les 9 chiffres du SIREN) : corrigez la TVA ou le SIREN.';
// Date d'obligation : jour et mois différents (05-09-2027), pour qu'une lecture MM-JJ-AAAA (09-05) se voie, et qu'un décalage
// d'un jour par un fuseau (04-09) se voie aussi.
const DATE_SAISIE = '05-09-2027'; const DATE_STOCKEE = '2027-09-05'; const DATE_JOURNAL = '2027-09-05T00:00:00.000Z';

// Identité exigée pour émettre (CHAMPS_IDENTITE_OBLIGATOIRES), posée en tête de chaque test, champs nouveaux vides.
const IDENTITE = { raisonSociale: 'TEST Émetteur FE-1a', siret: SIRET_A, adresse: '18 rue de l’Identité fiscale', codePostal: '14000', ville: 'Caen' };
// Saisie complète des champs nouveaux, chacun à une valeur distincte de la valeur vide et des autres.
const SAISIE = {
  siren: SIREN_A, categorieEntreprise: 'PME', dateObligation: DATE_SAISIE, optionDebits: true,
  adresseReceptionStatuts: '845845845_STATUTS', adresseReceptionFactures: '845845845_FACTURES',
  iban: IBAN_1, bic: BIC_1, moyenPaiementAttendu: 'VIREMENT', regimeTva: 'REEL_NORMAL_TRIMESTRIEL',
};
// Ce que la base garde de SAISIE (date en AAAA-MM-JJ, lue par to_char).
const EN_BASE = { ...SAISIE, dateObligation: DATE_STOCKEE };
// Ce que le journal garde de SAISIE : dates en ISO (changementsJournal, server/src/commun/journal-administration.ts).
const AU_JOURNAL = { ...SAISIE, dateObligation: DATE_JOURNAL };
const VIDES = Object.fromEntries(CHAMPS_NOUVEAUX.map((champ) => [champ, null]));

// Message qui nomme le champ refusé (critère 2 : « Refus en 400 avec un message qui nomme le champ »), par son libellé
// français ou par sa clé.
const NOMME = {
  siren: /SIREN/i,
  siret: /SIRET/i,
  tvaIntra: /TVA/i,
  categorieEntreprise: /cat[ée]gorie/i,
  moyenPaiementAttendu: /moyen\s*(de\s*)?paiement/i,
  dateObligation: /date\s*(d.)?\s*obligation/i,
  optionDebits: /d[ée]bits/i,
};
const REFUS_ECRITURE = 'Accès réservé au super administrateur';
// Libellé du contrôle de « Prêt à facturer » (cadrage, « Prêt à facturer » : « Contrôle IDENTITE_FISCALE, non bloquant, libellé
// « Identité fiscale (facturation électronique) ». Il liste les champs manquants parmi les dix de la fiche (ligne 451) »), et
// le nom de chaque champ dans son détail. Dix champs à la fiche ; le régime de TVA, qui attendait Q2, y entre avec son lot (cadrage
// du lot, « Prêt à facturer » : « le contrôle non bloquant IDENTITE_FISCALE [...] nomme le régime de TVA parmi les données
// manquantes pour le connecteur (FE-4), comme la catégorie d'entreprise », choix par défaut, à confirmer).
const LIBELLE_IDENTITE_FISCALE = 'Identité fiscale (facturation électronique)';
const NOMS_PRET_A_FACTURER = {
  siren: /SIREN/,
  categorieEntreprise: /cat[ée]gorie/i,
  dateObligation: /date\s*d.obligation/i,
  regimeTva: /r[ée]gime\s*de\s*TVA/i,
  optionDebits: /d[ée]bits/i,
  adresseReceptionStatuts: /statuts/i,
  adresseReceptionFactures: /r[ée]ception\s*des\s*factures/i,
  iban: /IBAN/,
  bic: /BIC/,
  moyenPaiementAttendu: /moyen\s*de\s*paiement/i,
};

// Comptes : l'administration (TYPES_ADMINISTRATION : SUPERADMIN, ADMIN, DIRECTEUR ; et l'administrateur commercial) et chacun
// des autres types de compte, dont la comptable avec et sans accès financier.
const ADMINISTRATION = ['AD', 'AD-COM', 'DIR'];
const AUTRES_TYPES = [
  ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'],
  ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'], ['CPT-FINANCE', 'COMPTABLE', { accesFinance: true }], ['AT', 'ASSISTANTE_TECHNIQUE'],
];

// Clé mod 97 d'un IBAN (ISO 13616) : témoin de IBAN_1, IBAN_2 et IBAN_CLE_FAUSSE.
const cleIban = (iban) => {
  const chiffres = `${iban.slice(4)}${iban.slice(0, 4)}`.replace(/[A-Z]/g, (lettre) => String(lettre.charCodeAt(0) - 55));
  let reste = 0;
  for (const chiffre of chiffres) reste = (reste * 10 + Number(chiffre)) % 97;
  return reste;
};
// IBAN fictif de pays et de numéro de compte donnés, à clé juste (ISO 13616 : clé = 98 − reste de « compte, pays, 00 » par 97),
// pour éprouver les bornes de longueur sans que la clé décide : un refus de ces IBAN ne vient que de leur forme.
const avecCle = (pays, compte) => {
  const cle = String(98 - cleIban(`${pays}00${compte}`)).padStart(2, '0');
  const iban = `${pays}${cle}${compte}`;
  assert.equal(cleIban(iban), 1, `clé de ${iban}`);
  return iban;
};

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_fe1a_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;
    const environnementAvant = {};
    const NOMS_ENVIRONNEMENT = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID'];
    // Lot FE-3c-2 (précisions v2 de FE-3c, N4) : faux validateur officiel « valide » pour ce bloc, EFACTURE_VALIDATEUR_URL posée
    // sur lui (aides/validateur-factice.mjs) : le contrôle de la facture électronique activé émet comme avant le lot.
    brancherValidateurFactice();

    let request; let app; let prisma; let appPrisma; let jwt;
    let session = '';
    let secours = null;
    const comptes = {};
    const cles = {};
    let client = null;
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;

    // --- Appels ---
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const sa = () => entete(session);
    const par = (cle) => (cle === 'SA' ? sa() : entete(jwt.sign({ id: comptes[cle].id }, process.env.JWT_SECRET)));
    const appeler = (methode, chemin, corps, auth = sa()) => {
      const requete = request(app)[methode](`/api${chemin}`);
      if (auth) requete.set(auth);
      return methode === 'get' ? requete : requete.send(corps ?? {});
    };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${res.status} ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const enregistrer = (corps, auth = sa()) => appeler('put', '/company', corps, auth);
    const lire = (auth = sa()) => appeler('get', '/company', null, auth);
    const jour = () => {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
      const v = (type) => parts.find((p) => p.type === type).value;
      return { fr: `${v('day')}-${v('month')}-${v('year')}`, annee: Number(v('year')) };
    };

    // --- État de la base ---
    // Empreinte de toute la base (modèle : chantier-annule-termine.test.mjs) : chaque table du schéma public, hors historique des
    // migrations, nombre de lignes et empreinte du contenu.
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async (db = prisma) => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(['CompanySettings', 'JournalAdministration', 'Facture', 'IdentiteEmetteur'].every((t) => tables.includes(t)), `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await db.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]);
    // Ligne de la société lue en SQL (indépendante du client Prisma) : la date d'obligation en AAAA-MM-JJ.
    const ligneSociete = async () => {
      const [ligne] = await prisma.$queryRawUnsafe(`SELECT "raisonSociale", "siret", "tvaIntra", "telephone", "siren", "categorieEntreprise",
        to_char("dateObligation", 'YYYY-MM-DD') AS "dateObligation", "optionDebits", "adresseReceptionStatuts", "adresseReceptionFactures",
        "iban", "bic", "moyenPaiementAttendu", "regimeTva" FROM "CompanySettings" WHERE "id" = 'singleton'`);
      return ligne;
    };
    const champsNouveauxEnBase = async () => {
      const ligne = await ligneSociete();
      return Object.fromEntries(CHAMPS_NOUVEAUX.map((champ) => [champ, ligne[champ]]));
    };
    // Société remise en tête de chaque test, en SQL (sans journal) : identité exigée, TVA vide, champs nouveaux vides. `extra`
    // pose directement une valeur, comme le font les tests qui écrivent le singleton (cadrage, « SIRET de la société »).
    const remettre = async (extra = {}) => {
      const valeurs = { ...IDENTITE, tvaIntra: null, telephone: null, ...VIDES, dateObligation: null, ...extra };
      const colonnes = Object.keys(valeurs);
      const affectations = colonnes.map((colonne, i) => `"${colonne}" = $${i + 1}${colonne === 'dateObligation' ? '::date' : ''}`).join(', ');
      const n = await prisma.$executeRawUnsafe(`UPDATE "CompanySettings" SET ${affectations} WHERE "id" = 'singleton'`, ...colonnes.map((c) => valeurs[c]));
      assert.equal(n, 1, 'la ligne de la société existe');
    };
    const journalSociete = () => prisma.journalAdministration.findMany({ where: { type: 'SOCIETE' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // Entrées SOCIETE écrites par l'appel.
    const entreesDe = async (appel) => {
      const avant = new Set((await journalSociete()).map((e) => e.id));
      const res = await appel();
      return { res, entrees: (await journalSociete()).filter((e) => !avant.has(e.id)) };
    };
    // Un refus : statut, message qui nomme le champ (expression ou texte exact), empreinte de toute la base inchangée.
    const refuse = async (appel, statut, motif, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const motifs = Array.isArray(motif) ? motif : [motif];
      for (const m of motifs) {
        if (m instanceof RegExp) assert.match(String(res.body?.error ?? ''), m, `${quoi} : message ${JSON.stringify(res.body)}`);
        else assert.equal(res.body?.error, m, quoi);
      }
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    // Saisie refusée en 400 par PUT /api/company, avec un autre changement valide dans la même requête (raison sociale) : rien
    // n'est écrit, pas même lui.
    const saisieRefusee = (corps, motif, quoi) => refuse(() => enregistrer({ raisonSociale: `TEST Raison sociale refusée ${suffixe()}`, ...corps }), 400, motif, quoi);
    // Écriture directe refusée par une contrainte de la base (23514), sous son nom ; rien n'est écrit.
    const refuseeParLaBase = async (sql, valeur, contrainte, quoi) => {
      const avant = await empreinte();
      await assert.rejects(prisma.$executeRawUnsafe(sql, valeur), (erreur) => {
        assert.match(String(erreur.message), /23514/, `${quoi} : ${erreur.message}`);
        assert.ok(String(erreur.message).includes(contrainte), `${quoi} : contrainte ${contrainte} attendue, obtenu ${erreur.message}`);
        return true;
      }, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
    };

    // Une transaction de test tient la ligne de la société (FOR UPDATE) : la requête part, attend ce verrou (constaté par
    // pg_blocking_pids), puis la transaction change la ligne directement et valide. Modèle : `sousVerrou` de
    // chantier-annule-termine.test.mjs.
    const sousVerrou = async (lancer, changer) => {
      let reponse;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRaw`SELECT "id" FROM "CompanySettings" WHERE "id" = 'singleton' FOR UPDATE`;
        reponse = lancer().then((r) => r);
        let attente = false;
        for (let tour = 0; tour < 300 && !attente; tour += 1) {
          attente = (await prisma.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`)[0].n > 0;
          if (!attente) await new Promise((r) => setTimeout(r, 20));
        }
        assert.equal(attente, true, 'la requête attend la ligne de la société');
        await changer(tx);
      }, { timeout: 30_000, maxWait: 10_000 });
      return reponse;
    };

    // --- Facturation (critère 7) ---
    const brouillon = () => ok(appeler('post', '/factures', {
      clientId: client.id, dateEmission: jour().fr, dateEcheance: jour().fr, origine: 'HORS_AFFAIRE', motifHorsAffaire: `TEST FE-1a émission ${suffixe()}`,
      lignes: [{ designation: 'TEST FE-1a maintenance', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
    }), 201);
    const emettre = async () => ok(appeler('post', `/factures/${(await brouillon()).id}/emettre`, {}));
    const pretAFacturer = async (auth = sa()) => ok(appeler('get', '/facturation/prete-a-facturer', null, auth));

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      // Copie de la base modèle migrée une fois, sous verrou (mesure 3 du 12-12-2026, aides/base-modele.mjs).
      await creerBaseMigree(administrationPg, nomBase);
      baseCreee = true;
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
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      session = connexion.body.token;
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      // Identité exigée pour émettre (crée la ligne de la société), plan comptable, règles, TVA à 20 %, mentions légales publiées :
      // tous les contrôles bloquants de « Prêt à facturer » sont prêts (critère 6 : `pret` ne change pas).
      await ok(enregistrer({ ...IDENTITE, fuseauHoraire: 'Europe/Paris' }));
      const compte = (code, libelle, nature) => ok(appeler('post', '/comptabilite/comptes', { code, libelle, nature }), 201);
      const clients = await compte('411000', 'TEST Clients FE-1a', 'ACTIF');
      const prestations = await compte('706000', 'TEST Prestations FE-1a', 'PRODUIT');
      const articles = await compte('707000', 'TEST Articles FE-1a', 'PRODUIT');
      const tva20 = await compte('445710', 'TEST TVA 20 FE-1a', 'TVA');
      const motif = 'TEST paramétrage comptable du lot FE-1a';
      for (const [cle, donnees] of [['CLIENT', { compteId: clients.id }], ['VENTE_PRESTATION', { compteId: prestations.id }], ['VENTE_ARTICLE', { compteId: articles.id }], ['JOURNAL_VENTES', { journal: 'VE' }]]) {
        await ok(appeler('put', `/comptabilite/regles/${cle}`, { ...donnees, motif }));
      }
      await ok(appeler('put', '/comptabilite/tva/20', { compteId: tva20.id, motif }));
      const version = await ok(appeler('post', '/mentions-legales', { mentions: 'TEST mentions FE-1a', cgv: 'TEST CGV FE-1a', penalites: 'TEST pénalités FE-1a', escompte: 'TEST escompte FE-2c-1', indemniteForfaitaire: 'TEST indemnité FE-2c-1' }), 201);
      await ok(appeler('post', `/mentions-legales/${version.version}/publier`));
      for (const cle of ADMINISTRATION) {
        const s = suffixe();
        comptes[cle] = await prisma.user.create({ data: { email: `fe1a.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST FE-1a ${cle} ${s}`, role: cle === 'DIR' ? 'DIRECTEUR' : 'ADMIN', estCommercial: cle === 'AD-COM' } });
      }
      for (const [cle, role, extra = {}] of AUTRES_TYPES) {
        const s = suffixe();
        comptes[cle] = await prisma.user.create({ data: { email: `fe1a.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST FE-1a ${cle} ${s}`, role, ...extra } });
      }
      for (const [nom, scopes] of [['lecture', ['company:read']], ['lectureFinances', ['company:read', 'finances:read']]]) {
        const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST FE-1a clé ${nom} ${suffixe()}`, scopes }), 201);
        cles[nom] = entete(cle.apiKey);
      }
      for (let essai = 1; ; essai += 1) {
        const res = await appeler('post', '/clients', { raisonSociale: `TEST Client FE-1a ${suffixe()}`, siren: String(randomInt(100_000_000, 1_000_000_000)) });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await ok(appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST Facturation FE-1a', adresse: '18 rue de l’Identité fiscale', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
    });

    after(async () => {
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      for (const nom of NOMS_ENVIRONNEMENT) { if (environnementAvant[nom] === undefined) delete process.env[nom]; else process.env[nom] = environnementAvant[nom]; }
      if (baseCreee) await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`);
      await administrationPg.end().catch(() => {});
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Modèle de données (cadrage, « Modèle de données »)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage : « une migration ; colonnes nouvelles de CompanySettings, facultatives, sans valeur par défaut », et Q2 sans
    // réponse : « FE-1 se livre sans ce seul champ ». Écarte une colonne de code pays parmi celles du lot (Q5, hors FE-1a : elle
    // vient du lot FE-2a-1, qui retire `pays`), une valeur par défaut inventée (fiche, ligne 451 : « aucune valeur par défaut »)
    // et une colonne retirée. Le régime de TVA vient de son lot (FE-1 Q2 A, réponse de Nelson du 13-12-2026), postérieur : la
    // liste des colonnes gagne `regimeTva`, et elle seule ; les neuf colonnes de FE-1a restent celles de la fiche sans le régime.
    test('la migration du lot ajoute à la société les neuf colonnes de la fiche, facultatives et sans valeur par défaut, sans régime de TVA, venu de son lot (FE-1 Q2 A) ; le code pays vient du lot FE-2a-1', async () => {
      const [migration] = await prisma.$queryRaw`SELECT "migration_name", "finished_at", "rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name" = ${MIGRATION}`;
      assert.ok(migration, `migration ${MIGRATION} appliquée`);
      assert.ok(migration.finished_at && !migration.rolled_back_at, `migration ${MIGRATION} terminée`);
      const colonnes = await prisma.$queryRaw`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'CompanySettings' ORDER BY column_name`;
      const parNom = Object.fromEntries(colonnes.map((c) => [c.column_name, c]));
      assert.deepEqual(Object.keys(parNom).sort(), [...COLONNES_AVANT_FE2A1, ...Object.keys(COLONNES_NOUVELLES), ...COLONNES_APRES_FE1A].sort(), 'colonnes de CompanySettings : celles d’avant (pays remplacé par codePays au lot FE-2a-1), les neuf du lot, le réglage de FE-2d-3b, le régime de TVA (FE-1 Q2 A) et les trois couleurs de l’interface, rien d’autre');
      assert.ok(!Object.hasOwn(COLONNES_NOUVELLES, 'regimeTva'), 'le régime de TVA n’est pas une colonne de la migration de FE-1a');
      for (const [nom, type] of Object.entries(COLONNES_NOUVELLES)) {
        assert.deepEqual([parNom[nom].data_type, parNom[nom].is_nullable, parNom[nom].column_default], [type, 'YES', null], `colonne ${nom}`);
      }
      // Ligne existante : les colonnes nouvelles y sont vides (règle 4, aucune reprise ; fiche, ligne 451).
      await remettre();
      assert.deepEqual(await champsNouveauxEnBase(), VIDES);
    });

    // Cadrage, tableau du modèle : « siren | CHECK (siren ~ '^[0-9]{9}$') » ; « categorieEntreprise | CHECK IN
    // ('GE','ETI','PME','MICRO') » ; SIRET « contrôle de l'API, sans CHECK en base, parce que des tests écrivent directement ''
    // et 'TEST-SIRET-VIVANT' » ; « iban | Aucun CHECK » ; « moyenPaiementAttendu | ... sans CHECK qui en recopierait la liste ».
    test('la base refuse un SIREN qui n’a pas neuf chiffres et une catégorie hors liste, sous le nom de leur contrainte, et laisse SIRET, IBAN et moyen de paiement au contrôle de l’API', async () => {
      await remettre();
      // Les deux seules contraintes CHECK de la société posées par le lot (aucune avant lui) : ni le SIRET, ni l'IBAN, ni le BIC,
      // ni le moyen de paiement, ni les adresses de réception n'en ont. Le lot FE-1b (migration 20261205210000_prefixes_numerotation)
      // en ajoute trois sur les préfixes de facture et d'avoir, éprouvées par prefixes-numerotation.test.mjs ; le lot FE-2a-1
      // (migration 20261206090000_pays_codes) une sur le code pays, éprouvée par pays-codes.test.mjs ; le lot du régime de TVA
      // (migration 20261216030000_regime_tva_societe) une sur le régime, éprouvée dans la section « Régime de TVA » ci-dessous ; le
      // lot « Couleurs paramétrables de l'interface » (migration 20261218090000_couleurs_interface) trois sur le format `#rrggbb`
      // des couleurs de l'interface, éprouvées par couleurs-interface.test.mjs.
      const contraintes = (await prisma.$queryRaw`SELECT conname FROM pg_constraint WHERE conrelid = '"CompanySettings"'::regclass AND contype = 'c' ORDER BY conname`).map((c) => c.conname);
      assert.deepEqual(contraintes, [
        'CompanySettings_categorieEntreprise_check', 'CompanySettings_codePays_check', 'CompanySettings_couleurInterfaceAccent_check',
        'CompanySettings_couleurInterfaceFoncee_check', 'CompanySettings_couleurInterfacePrincipale_check', 'CompanySettings_prefixeAvoir_check',
        'CompanySettings_prefixeFacture_check', 'CompanySettings_prefixes_differents_check', 'CompanySettings_regimeTva_check',
        'CompanySettings_siren_check',
      ]);
      const contrainteSiren = { conname: 'CompanySettings_siren_check' };
      const contrainteCategorie = { conname: 'CompanySettings_categorieEntreprise_check' };
      const majSiren = `UPDATE "CompanySettings" SET "siren" = $1 WHERE "id" = 'singleton'`;
      const majCategorie = `UPDATE "CompanySettings" SET "categorieEntreprise" = $1 WHERE "id" = 'singleton'`;
      // Huit chiffres, dix chiffres, une lettre, un SIREN espacé (la normalisation est celle de l'API, pas de la base), vide.
      for (const valeur of ['84584584', '8458458450', '84584584A', '845 845 845', '']) {
        await refuseeParLaBase(majSiren, valeur, contrainteSiren.conname, `SIREN ${JSON.stringify(valeur)} écrit en base`);
      }
      // Hors liste, en minuscules (CHECK IN sensible à la casse), libellé au lieu du code, vide.
      for (const valeur of ['TPE', 'pme', 'Micro-entreprise', '']) {
        await refuseeParLaBase(majCategorie, valeur, contrainteCategorie.conname, `catégorie ${JSON.stringify(valeur)} écrite en base`);
      }
      // Témoins : les valeurs de la liste et neuf chiffres sont admis par la base.
      assert.equal(await prisma.$executeRawUnsafe(majSiren, SIREN_A), 1);
      for (const valeur of CATEGORIES) assert.equal(await prisma.$executeRawUnsafe(majCategorie, valeur), 1, valeur);
      // Sans CHECK : SIRET écrit directement par d'autres fichiers ('' et 'TEST-SIRET-VIVANT'), IBAN et moyen de paiement quelconques.
      await remettre();
      for (const [colonne, valeur] of [['siret', 'TEST-SIRET-VIVANT'], ['siret', ''], ['iban', 'pas un IBAN'], ['bic', '?'], ['moyenPaiementAttendu', 'BITCOIN']]) {
        assert.equal(await prisma.$executeRawUnsafe(`UPDATE "CompanySettings" SET "${colonne}" = $1 WHERE "id" = 'singleton'`, valeur), 1, `${colonne} ${valeur}`);
      }
      await remettre();
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 1 : enregistrement et relecture
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 1 : « Le SUPERADMIN enregistre chaque champ, qui est relu à l'identique après rechargement (date en JJ-MM-AAAA). »
    // Écarte une date lue MM-JJ-AAAA (2027-05-09) ou décalée d'un jour par un fuseau (2027-09-04).
    test('le super administrateur enregistre chaque champ nouveau, relu à l’identique par la réponse, la relecture et la base', async () => {
      await remettre();
      const corps = await ok(enregistrer({ ...IDENTITE, ...SAISIE }));
      const relu = await ok(lire());
      for (const champ of CHAMPS_NOUVEAUX.filter((c) => c !== 'dateObligation')) {
        assert.deepEqual([champ, corps[champ], relu[champ]], [champ, SAISIE[champ], SAISIE[champ]], `${champ} relu`);
      }
      for (const valeur of [corps.dateObligation, relu.dateObligation]) {
        assert.ok([DATE_JOURNAL, DATE_STOCKEE, DATE_SAISIE].includes(valeur), `date d’obligation relue : ${valeur}`);
      }
      assert.deepEqual(await champsNouveauxEnBase(), EN_BASE);
      // Les champs d'avant le lot restent tels qu'enregistrés.
      const ligne = await ligneSociete();
      assert.deepEqual([ligne.raisonSociale, ligne.siret], [IDENTITE.raisonSociale, SIRET_A]);
    });

    // Cadrage : catégorie « CHECK IN ('GE','ETI','PME','MICRO') » (choix par défaut 3) ; moyen de paiement « contre
    // MOYENS_REGLEMENT » (choix 18) ; « optionDebits | BOOLEAN NULL | Trois états : non renseigné, oui, non » (choix 9) ;
    // « null vaut « non renseigné » ». Écarte une option à « non » enregistrée comme non renseignée (false lu comme vide).
    test('chaque valeur de chaque liste est admise : quatre catégories, cinq moyens de paiement, option pour les débits à oui, non ou non renseignée', async () => {
      await remettre();
      for (const categorieEntreprise of CATEGORIES) {
        await ok(enregistrer({ categorieEntreprise }));
        assert.equal((await ligneSociete()).categorieEntreprise, categorieEntreprise);
      }
      for (const moyenPaiementAttendu of MOYENS_REGLEMENT) {
        await ok(enregistrer({ moyenPaiementAttendu }));
        assert.equal((await ligneSociete()).moyenPaiementAttendu, moyenPaiementAttendu);
      }
      for (const optionDebits of [true, false, null]) {
        const corps = await ok(enregistrer({ optionDebits }));
        assert.equal(corps.optionDebits, optionDebits, `réponse, option ${optionDebits}`);
        assert.equal((await ligneSociete()).optionDebits, optionDebits, `base, option ${optionDebits}`);
        assert.equal((await ok(lire(par('CT')))).optionDebits, optionDebits, `relecture, option ${optionDebits}`);
      }
      await ok(enregistrer({ dateObligation: DATE_SAISIE }));
      assert.equal((await ligneSociete()).dateObligation, DATE_STOCKEE);
      await ok(enregistrer({ dateObligation: null }));
      assert.equal((await ligneSociete()).dateObligation, null);
    });

    // Cadrage, section 3 : « Saisie normalisée avant contrôle : espaces, points et tirets retirés pour les identifiants ;
    // majuscules pour la TVA, l'IBAN et le BIC » ; SIRET « 14 chiffres après normalisation (espaces, points et tirets retirés) ;
    // stocké en chiffres seuls » (choix 5) ; IBAN et BIC « normalisé (espaces retirés, majuscules) ». Adresses de réception :
    // « texte normalisé, sans contrôle » (Q4 sans réponse) : seuls les espaces de bord sont retirés ici, la valeur ne portant ni
    // espace intérieur, ni point, ni tiret, ni minuscule (leur sort n'est pas fixé par le cadrage).
    test('la saisie est normalisée : SIREN et SIRET sans espaces, points ni tirets, TVA, IBAN et BIC en majuscules sans espaces', async () => {
      await remettre({ siret: null });
      for (const siren of ['845 845 845', '845.845.845', '845-845-845', ' 845845845 ']) {
        await ok(enregistrer({ siren }));
        assert.equal((await ligneSociete()).siren, SIREN_A, `SIREN ${JSON.stringify(siren)}`);
      }
      for (const siret of ['845 845 845 00017', '845.845.845.00017', '845-845-845-00017', ' 84584584500017 ']) {
        await ok(enregistrer({ siret }));
        assert.equal((await ligneSociete()).siret, SIRET_A, `SIRET ${JSON.stringify(siret)}`);
      }
      await ok(enregistrer({ tvaIntra: ' fr27 845 845 845 ' }));
      assert.equal((await ligneSociete()).tvaIntra, 'FR27845845845');
      await ok(enregistrer({ iban: ' fr76 3000 6000 0112 3456 7890 189 ', bic: ' agri frpp 882 ' }));
      assert.deepEqual([(await ligneSociete()).iban, (await ligneSociete()).bic], [IBAN_1, BIC_1]);
      await ok(enregistrer({ iban: 'fr14 2004 1010 0505 0001 3m02 606' }));
      assert.equal((await ligneSociete()).iban, IBAN_2);
      await ok(enregistrer({ adresseReceptionStatuts: '  845845845_STATUTS  ', adresseReceptionFactures: '  845845845_FACTURES  ' }));
      const ligne = await ligneSociete();
      assert.deepEqual([ligne.adresseReceptionStatuts, ligne.adresseReceptionFactures], ['845845845_STATUTS', '845845845_FACTURES']);
    });

    // Cadrage, section 3 : « Vide → null » ; SIRET : « Saisie vide → null, comme aujourd'hui : une douzaine de tests E2E envoient
    // siret: '', et validation.test.mjs:420 attend '   ' → null ». « null vaut « non renseigné » » pour l'option et la date.
    test('une saisie vide est enregistrée comme non renseignée, et un SIRET vide reste admis', async () => {
      await remettre();
      await ok(enregistrer({ ...SAISIE, tvaIntra: 'FR27845845845' }));
      assert.deepEqual(await champsNouveauxEnBase(), EN_BASE);
      const corps = await ok(enregistrer({
        siren: '', categorieEntreprise: '', dateObligation: null, optionDebits: null, adresseReceptionStatuts: '   ', adresseReceptionFactures: '',
        iban: '', bic: '  ', moyenPaiementAttendu: '', siret: '', tvaIntra: '', regimeTva: '   ',
      }));
      assert.deepEqual(await champsNouveauxEnBase(), VIDES);
      const ligne = await ligneSociete();
      assert.deepEqual([ligne.siret, ligne.tvaIntra], [null, null]);
      for (const champ of CHAMPS_NOUVEAUX) assert.equal(corps[champ], null, `${champ} rendu vide`);
      await ok(enregistrer({ siret: SIRET_A }));
      await ok(enregistrer({ siret: '   ' }));
      assert.equal((await ligneSociete()).siret, null, 'SIRET blanc → null');
    });

    // Q4 A (1), lot FE-2d-2 (cadrage v2, § 2.3 et critère 4) : « après la normalisation actuelle (espaces retirés, majuscules),
    // format ^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$ (15 à 34 en tout) et clé ISO 7064 MOD 97-10 égale à 1 » ; « IBAN à clé fausse,
    // trop court, à caractère interdit : 400 ; IBAN valide avec espaces et minuscules : enregistré normalisé ». Les IBAN aux bornes
    // portent une clé juste (avecCle) : seul leur nombre de caractères décide. Lectures écartées : aucun contrôle (clé fausse
    // admise : livré par FE-1a) ; clé non contrôlée, format seul (IBAN_CLE_FAUSSE est bien formé) ; clé calculée sans déplacer les
    // quatre premiers caractères ou attendue à 0 (les IBAN justes seraient refusés) ; bornes 16 à 34, 15 à 33 ou 14 à 35 (14 et 35
    // refusés, 15 et 34 admis) ; contrôle avant la normalisation (minuscules et espaces refusés) ; tirets ou caractères spéciaux
    // retirés en silence ; pays ou clé hors de leur forme (chiffres pour le pays, lettres pour la clé) ; lettres du numéro de
    // compte refusées (IBAN_2 porte un M) ; longueur propre à chaque pays contrôlée (un IBAN français de 15 ou 34 caractères est
    // admis : la longueur par pays est hors périmètre). Chaque refus : 400, message exact, rien d'écrit, autre champ valide de la
    // même requête (raison sociale) compris.
    test('Q4 A (1) : l’IBAN de la société est contrôlé au format ISO 13616 et sur sa clé MOD 97-10, de 15 à 34 caractères, après normalisation ; un IBAN refusé n’écrit rien', async () => {
      // Témoin de l'oracle : la clé mod 97 de l'IBAN de test est fausse, celles des deux autres justes.
      assert.deepEqual([cleIban(IBAN_1), cleIban(IBAN_2), cleIban(IBAN_CLE_FAUSSE)], [1, 1, 71]);
      await remettre();
      const iban14 = avecCle('FR', '1234567890');
      const iban15 = avecCle('FR', '12345678901');
      const iban34 = avecCle('FR', '123456789012345678901234567890');
      const iban35 = avecCle('FR', '1234567890123456789012345678901');
      assert.deepEqual([iban14, iban15, iban34, iban35].map((i) => i.length), [14, 15, 34, 35]);
      const refuses = [
        [IBAN_CLE_FAUSSE, 'clé fausse (dernier chiffre changé)'],
        ['FR7630006000', 'trop court, 12 caractères'],
        [iban14, '14 caractères à clé juste'],
        [iban35, '35 caractères à clé juste'],
        ['FR76 3000 6000 0112 3456 7890 18#', 'caractère interdit (#)'],
        ['FR76-3000-6000-0112-3456-7890-189', 'tirets, que la normalisation ne retire pas'],
        ['FRAB30006000011234567890189', 'lettres à la place de la clé'],
        ['7630006000011234567890189FR', 'pays absent en tête'],
        ['TEST IBAN LIBRE', 'texte libre (admis avant le lot)'],
      ];
      for (const [iban, quoi] of refuses) await saisieRefusee({ iban }, REFUS_IBAN, `IBAN refusé : ${quoi}`);
      assert.equal((await ligneSociete()).iban, null, 'aucun IBAN refusé n’est enregistré');
      for (const [saisi, attendu, quoi] of [
        [iban15, iban15, '15 caractères'],
        [iban34, iban34, '34 caractères'],
        [IBAN_2, IBAN_2, 'lettre dans le numéro de compte'],
        [' fr76 3000 6000 0112 3456 7890 189 ', IBAN_1, 'minuscules et espaces, normalisé avant le contrôle'],
      ]) {
        await ok(enregistrer({ iban: saisi }));
        assert.equal((await ligneSociete()).iban, attendu, `IBAN admis : ${quoi}`);
      }
      // Renvoi de la même valeur (l'écran envoie tous ses champs) : admis, sans entrée au journal.
      const renvoi = await entreesDe(() => enregistrer({ iban: IBAN_1 }));
      assert.deepEqual([renvoi.res.status, renvoi.entrees.length], [200, 0], JSON.stringify(renvoi.res.body));
    });

    // Q4 A (2), lot FE-2d-2 (cadrage v2, § 2.3 et critère 4) : « format ^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$ (ISO 9362 :
    // 4 caractères de l'établissement, 2 lettres du pays, 2 caractères de la localisation, 3 facultatifs de l'agence ; 8 ou 11
    // caractères) » ; « BIC de 8 et 11 caractères acceptés, 7, 9 ou 10 caractères ou pays en chiffres refusés ». Lectures
    // écartées : aucun contrôle (livré par FE-1a) ; longueur de 8 à 11 admise (9 et 10 refusés) ; 11 caractères seuls (8 admis) ;
    // établissement en lettres seules (1234FRPP admis, ISO 9362 depuis 2009) ; pays non contrôlé (AGRI12PP refusé) ; contrôle
    // avant la normalisation (minuscules et espaces refusés) ; caractère spécial retiré en silence.
    test('Q4 A (2) : le BIC de la société est contrôlé au format ISO 9362, de 8 ou 11 caractères avec le pays en lettres ; un BIC refusé n’écrit rien', async () => {
      await remettre();
      const refuses = [
        ['AGRIFRP', '7 caractères'],
        ['AGRIFRPP8', '9 caractères'],
        ['AGRIFRPP88', '10 caractères'],
        ['AGRIFRPP8820', '12 caractères'],
        ['AGRI12PP', 'pays en chiffres'],
        ['AGRI-FRPP', 'tiret'],
        ['AGRIFRPP88#', 'caractère interdit (#)'],
        ['X', 'un caractère (admis avant le lot)'],
      ];
      for (const [bic, quoi] of refuses) await saisieRefusee({ bic }, REFUS_BIC, `BIC refusé : ${quoi}`);
      assert.equal((await ligneSociete()).bic, null, 'aucun BIC refusé n’est enregistré');
      for (const [saisi, attendu, quoi] of [
        ['AGRIFRPP', 'AGRIFRPP', '8 caractères'],
        [BIC_1, BIC_1, '11 caractères'],
        ['1234FRPP', '1234FRPP', 'établissement en chiffres'],
        [' agri frpp 882 ', BIC_1, 'minuscules et espaces, normalisé avant le contrôle'],
        [BIC_2, BIC_2, 'agence XXX'],
      ]) {
        await ok(enregistrer({ bic: saisi }));
        assert.equal((await ligneSociete()).bic, attendu, `BIC admis : ${quoi}`);
      }
    });

    // Q4 A (3), lot FE-2d-2 (cadrage v2, § 2.3 et critères 4 et 5) : « sur l'état final, sous le verrou, quand la requête envoie la
    // TVA, le SIRET ou le SIREN : si la TVA et le SIREN sont renseignés et que la TVA commence par FR, ses 9 derniers chiffres
    // sont le SIREN, sinon 400 REFUS_TVA_SIREN_SOCIETE. Sans SIREN, la TVA n'est pas rapprochée » ; « La clé de 2 caractères
    // d'une TVA française n'est pas recalculée » ; « TVA étrangère sans rapprochement ». Lectures écartées : aucun rapprochement
    // (livré par FE-1a) ; comparaison des 8 derniers chiffres (FR27845845846 ne diffère qu'au dernier) ou des 8 premiers des neuf
    // (FR27945845845 ne diffère qu'au premier) ; TVA française exigée de SIREN (admise sans SIREN pour la société) ; TVA étrangère
    // rapprochée ; clé recalculée (FR00 et FRAB admis) ; contrôle limité aux requêtes qui envoient la TVA (SIREN ou SIRET envoyé
    // seul : la TVA en base est rapprochée) ; contrôle contre la seule ligne enregistrée (changement conjoint refusé) ; ligne
    // revalidée sans envoi des trois champs.
    test('Q4 A (3) : une TVA française de la société doit finir par son SIREN, à la saisie comme après coup ; sans SIREN ou étrangère, elle n’est pas rapprochée', async () => {
      await remettre({ siret: null, siren: SIREN_A });
      for (const [tvaIntra, quoi] of [
        ['FR27912912912', 'TVA d’un autre SIREN'],
        ['FR27845845846', 'dernier chiffre différent'],
        ['FR27945845845', 'premier des neuf chiffres différent'],
      ]) await saisieRefusee({ tvaIntra }, REFUS_TVA_SIREN, `TVA refusée : ${quoi}`);
      // Dans la même requête que le SIREN : l'état final compte.
      await remettre({ siret: null });
      await saisieRefusee({ siren: SIREN_A, tvaIntra: 'FR27912912912' }, REFUS_TVA_SIREN, 'SIREN et TVA d’un autre SIREN envoyés ensemble');
      await ok(enregistrer({ siren: SIREN_A, tvaIntra: 'FR27845845845' }));
      assert.deepEqual([(await ligneSociete()).siren, (await ligneSociete()).tvaIntra], [SIREN_A, 'FR27845845845']);
      // Clé non recalculée ; TVA étrangère sans rapprochement, avec SIREN.
      for (const tvaIntra of ['FRAB845845845', 'FR00845845845', 'DE123456789', 'BE0912912912']) {
        await ok(enregistrer({ tvaIntra }));
        assert.equal((await ligneSociete()).tvaIntra, tvaIntra, `TVA ${tvaIntra} admise avec le SIREN ${SIREN_A}`);
      }
      // Sans SIREN : une TVA française de tout SIREN est admise (comme le SIRET de la société).
      await remettre({ siret: null });
      await ok(enregistrer({ tvaIntra: 'FR27912912912' }));
      assert.equal((await ligneSociete()).tvaIntra, 'FR27912912912');
      // Après coup : le SIREN changé contredit la TVA enregistrée ; le SIRET envoyé seul fait rapprocher la TVA enregistrée.
      await remettre({ siret: null, siren: SIREN_A, tvaIntra: 'FR27845845845' });
      await saisieRefusee({ siren: SIREN_B }, REFUS_TVA_SIREN, 'SIREN B sur une société à la TVA du SIREN A');
      await remettre({ siret: null, siren: SIREN_A, tvaIntra: 'FR27912912912' });
      await saisieRefusee({ siret: SIRET_A }, REFUS_TVA_SIREN, 'SIRET envoyé seul, TVA enregistrée d’un autre SIREN');
      // Une TVA d'avant le lot, incohérente, n'est pas revalidée par une requête qui n'envoie ni TVA, ni SIRET, ni SIREN ; renvoyée
      // telle quelle (l'écran envoie tous ses champs), elle est refusée.
      const { res } = await entreesDe(() => enregistrer({ telephone: '02 31 46 46 46' }));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual([(await ligneSociete()).telephone, (await ligneSociete()).tvaIntra], ['02 31 46 46 46', 'FR27912912912']);
      await saisieRefusee({ tvaIntra: 'FR27912912912' }, REFUS_TVA_SIREN, 'TVA d’avant le lot renvoyée telle quelle');
      // Changement conjoint cohérent : admis.
      await remettre({ siret: null, siren: SIREN_A, tvaIntra: 'FR27845845845' });
      await ok(enregistrer({ siren: SIREN_B, tvaIntra: 'FR27912912912' }));
      assert.deepEqual([(await ligneSociete()).siren, (await ligneSociete()).tvaIntra], [SIREN_B, 'FR27912912912']);
      // SIREN vidé : la TVA n'est plus rapprochée.
      await ok(enregistrer({ siren: '' }));
      await ok(enregistrer({ tvaIntra: 'FR27845845845' }));
      assert.deepEqual([(await ligneSociete()).siren, (await ligneSociete()).tvaIntra], [null, 'FR27845845845']);
    });

    // Règle 4 et cadrage FE-2d-2 v2, § 3 : « un IBAN ou un BIC mal formés [...] enregistrés avant le lot ne sont ni corrigés ni
    // refusés à l'émission [...]. Ils sont revalidés à la prochaine modification qui les envoie, comme le SIRET (choix 5 de
    // FE-1a) : l'écran Société envoie tous ses champs ». Lectures écartées : une ligne revalidée sans envoi (téléphone ou BIC seul
    // refusés pour un IBAN d'avant le lot) ; une valeur inchangée dispensée de contrôle (renvoi de l'écran admis) ; une reprise
    // des données (valeur corrigée ou effacée en silence).
    test('un IBAN et un BIC d’avant le lot mal formés restent tant qu’on ne les envoie pas, et sont refusés quand l’écran les renvoie', async () => {
      await remettre({ iban: IBAN_CLE_FAUSSE, bic: 'X' });
      await ok(enregistrer({ telephone: '02 31 47 47 47' }));
      await ok(enregistrer({ bic: BIC_1 }));
      assert.deepEqual([(await ligneSociete()).iban, (await ligneSociete()).bic], [IBAN_CLE_FAUSSE, BIC_1], 'IBAN non envoyé : gardé');
      await remettre({ iban: IBAN_1, bic: 'X' });
      await ok(enregistrer({ iban: IBAN_2 }));
      assert.deepEqual([(await ligneSociete()).iban, (await ligneSociete()).bic], [IBAN_2, 'X'], 'BIC non envoyé : gardé');
      await remettre({ iban: IBAN_CLE_FAUSSE, bic: BIC_1 });
      await saisieRefusee({ ...IDENTITE, nomCommercial: '', tvaIntra: '', telephone: '', ...SAISIE, iban: IBAN_CLE_FAUSSE, siren: '' }, REFUS_IBAN, 'IBAN d’avant le lot renvoyé par l’écran');
      await remettre({ iban: IBAN_1, bic: 'X' });
      await saisieRefusee({ ...IDENTITE, nomCommercial: '', tvaIntra: '', telephone: '', ...SAISIE, bic: 'X', siren: '' }, REFUS_BIC, 'BIC d’avant le lot renvoyé par l’écran');
      assert.deepEqual([(await ligneSociete()).iban, (await ligneSociete()).bic], [IBAN_1, 'X']);
    });

    // Q4 points 5 et 6 non retenus (cadrage FE-2d-2 v2, § 1 : « Le 5 et le 6 ne sont pas retenus ») : les adresses de réception
    // de la société ne suivent pas les règles de BT-49. Écarte le point 6 livré sans décision.
    test('les adresses de réception de la société restent sans contrôle (Q4 point 6 non retenu)', async () => {
      await remettre();
      await ok(enregistrer({ adresseReceptionStatuts: 'STATUTS@EXEMPLE', adresseReceptionFactures: 'FACTURES#1' }));
      const ligne = await ligneSociete();
      assert.deepEqual([ligne.adresseReceptionStatuts, ligne.adresseReceptionFactures], ['STATUTS@EXEMPLE', 'FACTURES#1']);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 2 : refus en 400, avec un message qui nomme le champ, sans rien écrire
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 2 : « SIREN de 8 chiffres » ; section 3 : « SIREN | ^\d{9}$ ». Écarte un SIREN de 8 ou 10 chiffres admis (longueur
    // non contrôlée, ou contrôle « au moins 9 »), une lettre admise.
    test('refuse en 400 un SIREN qui n’a pas neuf chiffres, en nommant le SIREN, sans rien écrire', async () => {
      await remettre({ siret: null });
      for (const siren of ['84584584', '8458458450', '84584584A', '845 845 84', 'SIREN']) {
        await saisieRefusee({ siren }, NOMME.siren, `SIREN ${siren}`);
      }
    });

    // Critère 2 : « SIRET de 13 chiffres » ; fiche : « SIRET contrôlé (14 chiffres) ». Écarte un SIRET de 13 ou 15 chiffres admis,
    // une lettre admise, un SIREN (9 chiffres) admis comme SIRET (lecture du 23-10-2026, « un SIREN y est accepté », qui cesse
    // avec le contrôle du SIRET : cadrage, « Passation »).
    test('refuse en 400 un SIRET qui n’a pas quatorze chiffres, en nommant le SIRET, sans rien écrire', async () => {
      await remettre({ siret: null });
      for (const siret of ['8458458450001', '845845845000170', '8458458450001A', SIREN_A, 'TEST-SIRET']) {
        await saisieRefusee({ siret }, NOMME.siret, `SIRET ${siret}`);
      }
    });

    // Critère 2 : « SIRET dont les 9 premiers chiffres diffèrent du SIREN, dans la même requête » ; BR-FR-09. Écarte une
    // comparaison sur 8 chiffres (SIRET_A_9 ne diffère qu'au 9e) et un contrôle limité à la ligne enregistrée.
    test('refuse un SIRET dont les neuf premiers chiffres diffèrent du SIREN envoyé dans la même requête', async () => {
      await remettre({ siret: null });
      await saisieRefusee({ siren: SIREN_A, siret: SIRET_B }, [NOMME.siret, NOMME.siren], 'SIREN A et SIRET B');
      await saisieRefusee({ siren: SIREN_A, siret: SIRET_A_9 }, [NOMME.siret, NOMME.siren], 'SIRET qui ne diffère qu’au 9e chiffre');
      // Témoin : le même SIREN avec son SIRET est admis.
      await ok(enregistrer({ siren: SIREN_A, siret: SIRET_A }));
      assert.deepEqual([(await ligneSociete()).siren, (await ligneSociete()).siret], [SIREN_A, SIRET_A]);
    });

    // T1 et critère 2, « ou après coup » ; cadrage : « Ce contrôle porte sur l'état final, requête et ligne verrouillée réunies,
    // dès que la requête envoie le SIRET ou le SIREN : changer le SIREN d'une société qui porte un SIRET d'un autre SIREN est donc
    // refusé. [...] une valeur vide en base ('' ou null) vaut absence. » Écarte un contrôle limité aux requêtes qui envoient les
    // deux champs, et un contrôle contre la seule ligne enregistrée (qui refuserait le changement cohérent des deux).
    test('T1 : refuse après coup un SIREN qui contredit le SIRET enregistré, et un SIRET qui contredit le SIREN enregistré', async () => {
      await remettre();
      await saisieRefusee({ siren: SIREN_B }, [NOMME.siret, NOMME.siren], 'SIREN B sur une société au SIRET A');
      await remettre({ siren: SIREN_A });
      await saisieRefusee({ siret: SIRET_B }, [NOMME.siret, NOMME.siren], 'SIRET B sur une société au SIREN A');
      await saisieRefusee({ siren: SIREN_B }, [NOMME.siret, NOMME.siren], 'SIREN changé, SIRET A gardé');
      // Un SIRET antérieur non conforme, laissé en base, contredit tout SIREN envoyé.
      await remettre({ siret: 'TEST-SIRET-VIVANT' });
      await saisieRefusee({ siren: SIREN_A }, [NOMME.siret], 'SIREN sur une société au SIRET non conforme');
      // État final cohérent : SIREN et SIRET changés ensemble, admis.
      await remettre({ siren: SIREN_A });
      await ok(enregistrer({ siren: SIREN_B, siret: SIRET_B }));
      assert.deepEqual([(await ligneSociete()).siren, (await ligneSociete()).siret], [SIREN_B, SIRET_B]);
      // SIRET vide en base, '' ou null : il vaut absence, le SIREN est admis.
      for (const siret of ['', null]) {
        await remettre({ siret });
        await ok(enregistrer({ siren: SIREN_B }));
        assert.equal((await ligneSociete()).siren, SIREN_B, `SIREN admis sur un SIRET ${JSON.stringify(siret)}`);
      }
      // SIREN vidé : aucun SIREN connu, tout SIRET conforme est admis ensuite.
      await remettre({ siren: SIREN_A });
      await ok(enregistrer({ siren: '' }));
      await ok(enregistrer({ siret: SIRET_B }));
      assert.deepEqual([(await ligneSociete()).siren, (await ligneSociete()).siret], [null, SIRET_B]);
    });

    // Cadrage : « Une requête qui n'envoie ni l'un ni l'autre ne revalide pas la ligne » (le singleton est écrit directement par
    // des tests). Écarte une revalidation de toute la ligne à chaque enregistrement.
    test('une requête qui n’envoie ni SIRET ni SIREN ne revalide pas la ligne, même incohérente', async () => {
      await remettre({ siren: SIREN_A, siret: 'TEST-SIRET-VIVANT' });
      const { res, entrees } = await entreesDe(() => enregistrer({ telephone: '02 31 45 45 45', tvaIntra: 'FR27845845845', iban: IBAN_1, categorieEntreprise: 'ETI' }));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const ligne = await ligneSociete();
      assert.deepEqual([ligne.siren, ligne.siret, ligne.telephone, ligne.tvaIntra, ligne.iban, ligne.categorieEntreprise], [SIREN_A, 'TEST-SIRET-VIVANT', '02 31 45 45 45', 'FR27845845845', IBAN_1, 'ETI']);
      assert.equal(entrees.length, 1);
      assert.deepEqual(Object.keys(entrees[0].apres).sort(), ['categorieEntreprise', 'iban', 'telephone', 'tvaIntra']);
    });

    // T2 et critère 2, « SIRET antérieur non conforme renvoyé » ; cadrage : « Une valeur antérieure non conforme renvoyée telle
    // quelle par l'écran est refusée avec un message clair » (choix 5). L'écran envoie tous les champs (Societe.tsx:99). Écarte
    // un SIRET inchangé dispensé de contrôle. Cas d'avant le lot : un texte libre, et un SIREN saisi comme SIRET (lecture du
    // 23-10-2026).
    test('T2 : un SIRET antérieur non conforme, renvoyé tel quel avec les autres champs, est refusé en nommant le SIRET', async () => {
      for (const ancien of ['TEST-SIRET-VIVANT', SIREN_A, '8458458450001']) {
        await remettre({ siret: ancien });
        await saisieRefusee({ ...IDENTITE, siret: ancien, nomCommercial: '', tvaIntra: '', telephone: '', ...SAISIE, siren: '' }, NOMME.siret, `SIRET antérieur ${ancien} renvoyé`);
        assert.equal((await ligneSociete()).siret, ancien, 'le SIRET antérieur reste en base');
      }
    });

    // Critère 2 : « TVA mal formée » ; section 3 : « Format seul : préfixe d'un État membre (liste dans le code, EL et XI compris,
    // sources citées), puis 2 à 12 caractères [0-9A-Z+*] ; pour FR : ^FR[0-9A-Z]{2}\d{9}$ ». Chaque refus écarte une lecture :
    // FR à 8 ou 10 chiffres après la clé (règle générale de 2 à 12 caractères appliquée à FR), lettre dans le SIREN de FR,
    // préfixe d'un État non membre (GB, US) ou code ISO de la Grèce au lieu de son préfixe de TVA (GR, et non EL), un seul
    // caractère ou treize après le préfixe (bornes 2 et 12), caractère hors [0-9A-Z+*], numéro sans préfixe.
    test('refuse en 400 une TVA intracommunautaire mal formée, en nommant la TVA ; les formats de la liste sont admis', async () => {
      await remettre();
      const refusees = ['FR2784584584', 'FR278458458450', 'FR27A45845845', 'GB123456789', 'US123456789', 'GR123456789', 'DE1', 'DE1234567890123', 'DE12345678#', SIREN_A, 'F'];
      for (const tvaIntra of refusees) await saisieRefusee({ tvaIntra }, NOMME.tvaIntra, `TVA ${tvaIntra}`);
      // Témoins admis : FR à clé numérique ou alphabétique, bornes 2 et 12, EL (Grèce), XI (Irlande du Nord), autres formats.
      const admises = ['FR27845845845', 'FRAB845845845', 'DE12', 'DE123456789012', 'EL123456789', 'XI123456789', 'ATU12345678', 'NL123456789B01', 'IE1234567*+'];
      for (const tvaIntra of admises) {
        await ok(enregistrer({ tvaIntra }));
        assert.equal((await ligneSociete()).tvaIntra, tvaIntra, `TVA ${tvaIntra}`);
      }
      // Minuscules mises en majuscules avant le contrôle.
      await ok(enregistrer({ tvaIntra: 'de123456789' }));
      assert.equal((await ligneSociete()).tvaIntra, 'DE123456789');
    });

    // Critère 2 : « catégorie ou moyen de paiement inconnus ». Écarte une liste ouverte, un libellé pris pour le code, une liste
    // des moyens de paiement autre que MOYENS_REGLEMENT.
    test('refuse en 400 une catégorie et un moyen de paiement inconnus, en nommant le champ', async () => {
      await remettre();
      for (const categorieEntreprise of ['TPE', 'Micro-entreprise', 'Grande entreprise', 'AUTRE']) {
        await saisieRefusee({ categorieEntreprise }, NOMME.categorieEntreprise, `catégorie ${categorieEntreprise}`);
      }
      for (const moyenPaiementAttendu of ['BITCOIN', 'LCR', 'TRAITE', 'VIREMENT_SEPA']) {
        await saisieRefusee({ moyenPaiementAttendu }, NOMME.moyenPaiementAttendu, `moyen de paiement ${moyenPaiementAttendu}`);
      }
    });

    // Cadrage, « Lecture du corps » : « optionDebits et dateObligation ont leur propre lecture. null vaut « non renseigné » ; la
    // date arrive en JJ-MM-AAAA et se stocke en date seule ». Écarte une date impossible admise (31-02 reportée au 03-03), un jour
    // ou un mois sans zéro, un texte ; une option lue en chaîne (« oui », « true ») ou en nombre (lecture stricte des booléens
    // d'un corps d'API, lot #587).
    test('refuse en 400 une date d’obligation qui n’est pas une date JJ-MM-AAAA et une option pour les débits qui n’est pas un booléen', async () => {
      await remettre();
      for (const dateObligation of ['31-02-2027', '5-9-2027', '05/09/2027', 'demain', '00-09-2027']) {
        await saisieRefusee({ dateObligation }, NOMME.dateObligation, `date ${dateObligation}`);
      }
      for (const optionDebits of ['oui', 'true', 'false', 1, 0]) {
        await saisieRefusee({ optionDebits }, NOMME.optionDebits, `option ${JSON.stringify(optionDebits)}`);
      }
    });

    // Cadrage : le contrôle porte sur « l'état final, requête et ligne verrouillée réunies » (verrou FOR UPDATE de
    // verrouillerReglage). Une transaction tient la ligne, la requête envoie un SIREN cohérent avec le SIRET lu avant le verrou,
    // puis la transaction change le SIRET et valide : la requête, relue sous le verrou, est refusée. Écarte une lecture de la
    // ligne avant le verrou, qui écrirait une société au SIREN et au SIRET contradictoires.
    test('le contrôle du SIRET porte sur la ligne verrouillée : un SIRET changé pendant l’attente fait refuser le SIREN envoyé', async () => {
      await remettre();
      const res = await sousVerrou(() => enregistrer({ siren: SIREN_A }), (tx) => tx.$executeRaw`UPDATE "CompanySettings" SET "siret" = ${SIRET_B} WHERE "id" = 'singleton'`);
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.match(String(res.body.error), NOMME.siret);
      const ligne = await ligneSociete();
      assert.deepEqual([ligne.siren, ligne.siret], [null, SIRET_B]);
      // Témoin : sans changement concurrent, le même envoi est admis.
      await remettre();
      await ok(enregistrer({ siren: SIREN_A }));
      assert.equal((await ligneSociete()).siren, SIREN_A);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 3 : écriture réservée au super administrateur
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 3 : « ADMIN, DIRECTEUR et les autres comptes reçoivent 403 sur PUT /api/company, sans changement en base » ; fiche,
    // ligne 456, et cadrage, « Écriture inchangée : PUT /api/company, SUPERADMIN seul. Pas de route nouvelle, pas d'écriture par
    // clé. »
    test('l’administrateur, le directeur et chacun des autres comptes reçoivent 403 sur PUT /api/company, sans rien écrire', async () => {
      await remettre();
      const corps = { ...IDENTITE, ...SAISIE, raisonSociale: 'TEST Écriture refusée FE-1a' };
      for (const cle of [...ADMINISTRATION, ...AUTRES_TYPES.map(([c]) => c)]) {
        await refuse(() => enregistrer(corps, par(cle)), 403, REFUS_ECRITURE, `PUT /api/company par ${cle}`);
      }
      await refuse(() => enregistrer(corps, null), 401, 'Authentification requise', 'PUT /api/company sans session');
      // Une clé d'intégration, même autorisée à lire la société, n'écrit rien : la route de session ne la reconnaît pas (401), et
      // /api/v1 n'a pas de route d'écriture de la société (404 d'Express, aucune route montée : « pas de route nouvelle »).
      for (const nom of ['lecture', 'lectureFinances']) {
        await refuse(() => enregistrer(corps, cles[nom]), 401, 'Session expirée ou invalide', `PUT /api/company par la clé ${nom}`);
        const v1 = await refuse(() => request(app).put('/api/v1/company').set(cles[nom]).send(corps), 404, [], `PUT /api/v1/company par la clé ${nom}`);
        assert.ok(!v1.text.includes(SIREN_A));
      }
      assert.deepEqual(await champsNouveauxEnBase(), VIDES);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 4 : lecture
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 4 : « Tout compte connecté et la clé company:read lisent le SIREN et les autres champs nouveaux. L'IBAN et le BIC ne
    // sont lus que par l'administration, jamais par la clé. » Cadrage : « GET /api/company ne les renvoie qu'aux
    // TYPES_ADMINISTRATION (SUPERADMIN, ADMIN, DIRECTEUR), et GET /api/v1/company jamais » (choix par défaut 2). « Ne les renvoie
    // pas » : la clé est absente de la réponse, et ni l'IBAN ni le BIC n'y figurent sous un autre nom. Écarte un filtrage par
    // isSuperAdminRole (AD et DIR privés), un filtrage oublié pour un type de compte, un IBAN masqué rendu sous la même clé.
    test('tout compte connecté lit le SIREN et les autres champs nouveaux ; seuls le super administrateur, l’administrateur et le directeur lisent l’IBAN et le BIC', async () => {
      await remettre();
      await ok(enregistrer({ ...SAISIE }));
      for (const cle of ['SA', ...ADMINISTRATION, ...AUTRES_TYPES.map(([c]) => c)]) {
        const res = await lire(par(cle));
        assert.equal(res.status, 200, `${cle} : ${JSON.stringify(res.body)}`);
        for (const champ of CHAMPS_PUBLICS.filter((c) => c !== 'dateObligation')) assert.equal(res.body[champ], SAISIE[champ], `${cle} lit ${champ}`);
        assert.ok([DATE_JOURNAL, DATE_STOCKEE, DATE_SAISIE].includes(res.body.dateObligation), `${cle} lit la date d’obligation : ${res.body.dateObligation}`);
        assert.equal(res.body.siret, SIRET_A, `${cle} lit le SIRET`);
        const administration = cle === 'SA' || ADMINISTRATION.includes(cle);
        if (administration) {
          assert.deepEqual([res.body.iban, res.body.bic], [IBAN_1, BIC_1], `${cle} lit l’IBAN et le BIC`);
        } else {
          for (const champ of CHAMPS_ADMINISTRATION) assert.equal(Object.hasOwn(res.body, champ), false, `${cle} ne reçoit pas ${champ}`);
          assert.ok(!res.text.includes(IBAN_1) && !res.text.includes(BIC_1) && !res.text.includes('30006000011234567890'), `${cle} : ni l’IBAN ni le BIC dans la réponse`);
        }
      }
      assert.equal((await lire(null)).status, 401, 'lecture sans session');
    });

    test('la clé company:read lit le SIREN et les autres champs nouveaux, jamais l’IBAN ni le BIC, même avec finances:read', async () => {
      await remettre();
      await ok(enregistrer({ ...SAISIE }));
      for (const nom of ['lecture', 'lectureFinances']) {
        const res = await request(app).get('/api/v1/company').set(cles[nom]);
        assert.equal(res.status, 200, `${nom} : ${JSON.stringify(res.body)}`);
        for (const champ of CHAMPS_PUBLICS.filter((c) => c !== 'dateObligation')) assert.equal(res.body[champ], SAISIE[champ], `clé ${nom} lit ${champ}`);
        assert.ok([DATE_JOURNAL, DATE_STOCKEE, DATE_SAISIE].includes(res.body.dateObligation), `clé ${nom} lit la date : ${res.body.dateObligation}`);
        for (const champ of CHAMPS_ADMINISTRATION) assert.equal(Object.hasOwn(res.body, champ), false, `clé ${nom} ne reçoit pas ${champ}`);
        assert.ok(!res.text.includes(IBAN_1) && !res.text.includes(BIC_1) && !res.text.includes('30006000011234567890'), `clé ${nom} : ni l’IBAN ni le BIC`);
        // La clé ne lit pas non plus la société par la route de session.
        assert.equal((await lire(cles[nom])).status, 401, `GET /api/company par la clé ${nom}`);
      }
    });

    // Fiche, ligne 451 : « aucune valeur par défaut ». Les clés des champs nouveaux sont présentes, à null, pour tout lecteur
    // (l'écran distingue « non renseigné » d'un champ absent) ; l'IBAN et le BIC à null pour l'administration seule.
    test('les champs nouveaux non renseignés se lisent null, l’IBAN et le BIC à null pour l’administration seule', async () => {
      await remettre();
      for (const auth of [par('SA'), par('DIR'), par('CT'), cles.lecture]) {
        const res = await request(app).get(auth === cles.lecture ? '/api/v1/company' : '/api/company').set(auth);
        assert.equal(res.status, 200);
        for (const champ of CHAMPS_PUBLICS) assert.deepEqual([champ, Object.hasOwn(res.body, champ), res.body[champ]], [champ, true, null]);
      }
      const administration = await ok(lire(par('AD')));
      assert.deepEqual([Object.hasOwn(administration, 'iban'), administration.iban, Object.hasOwn(administration, 'bic'), administration.bic], [true, null, true, null]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 5 : journal
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 5 : « Chaque changement crée une entrée SOCIETE/MODIFICATION. Un envoi identique n'écrit rien. » Cadrage : « Celle de
    // PUT /api/company couvre les champs nouveaux » ; « IBAN et BIC en clair dans le journal (choix par défaut 4) [...] Le garder
    // entier conserve la preuve de l'IBAN précédent après un changement frauduleux. » Écarte un IBAN masqué au journal, un champ
    // nouveau oublié par le journal, une option passée de oui à non non journalisée (false confondu avec null).
    test('chaque changement crée une entrée SOCIETE/MODIFICATION, avec l’avant et l’après exacts, IBAN et BIC en clair', async () => {
      await remettre();
      const { res, entrees } = await entreesDe(() => enregistrer({ ...SAISIE }));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(entrees.length, 1, 'une seule entrée');
      const [entree] = entrees;
      assert.deepEqual([entree.domaine, entree.type, entree.action, entree.auteurId, entree.auteurSuperAdmin], ['REGLAGES', 'SOCIETE', 'MODIFICATION', secours.id, true]);
      assert.deepEqual(entree.avant, VIDES);
      assert.deepEqual(entree.apres, AU_JOURNAL);
      // Changement de l'IBAN : l'ancien et le nouveau, entiers.
      const changementIban = await entreesDe(() => enregistrer({ iban: IBAN_2, bic: BIC_2 }));
      assert.equal(changementIban.res.status, 200);
      assert.equal(changementIban.entrees.length, 1);
      assert.deepEqual([changementIban.entrees[0].avant, changementIban.entrees[0].apres], [{ iban: IBAN_1, bic: BIC_1 }, { iban: IBAN_2, bic: BIC_2 }]);
      // Option de oui à non, puis à non renseignée ; SIREN, date et catégorie vidés.
      const versNon = await entreesDe(() => enregistrer({ optionDebits: false }));
      assert.deepEqual([versNon.entrees.length, versNon.entrees[0]?.avant, versNon.entrees[0]?.apres], [1, { optionDebits: true }, { optionDebits: false }]);
      const versNull = await entreesDe(() => enregistrer({ optionDebits: null, siren: '', dateObligation: null, categorieEntreprise: '' }));
      assert.deepEqual([versNull.entrees.length, versNull.entrees[0]?.avant, versNull.entrees[0]?.apres], [1,
        { optionDebits: false, siren: SIREN_A, dateObligation: DATE_JOURNAL, categorieEntreprise: 'PME' },
        { optionDebits: null, siren: null, dateObligation: null, categorieEntreprise: null }]);
    });

    // Critère 5 : « Un envoi identique n'écrit rien. » La comparaison porte sur les valeurs normalisées : un envoi qui ne diffère
    // que par la mise en forme (espaces, minuscules) enregistre les mêmes valeurs. Écarte une comparaison sur la saisie brute.
    test('un envoi identique, ou qui ne diffère que par la mise en forme normalisée, n’écrit aucune entrée', async () => {
      await remettre();
      await ok(enregistrer({ ...IDENTITE, ...SAISIE, tvaIntra: 'FR27845845845' }));
      const identique = await entreesDe(() => enregistrer({ ...IDENTITE, ...SAISIE, tvaIntra: 'FR27845845845' }));
      assert.deepEqual([identique.res.status, identique.entrees.length], [200, 0], 'envoi identique');
      const misEnForme = await entreesDe(() => enregistrer({
        siren: '845 845 845', siret: '845 845 845 00017', tvaIntra: 'fr27 845845845', iban: 'fr76 3000 6000 0112 3456 7890 189', bic: 'agri frpp 882',
        dateObligation: DATE_SAISIE, optionDebits: true, categorieEntreprise: 'PME', moyenPaiementAttendu: 'VIREMENT',
        adresseReceptionStatuts: ' 845845845_STATUTS ', adresseReceptionFactures: ' 845845845_FACTURES ', regimeTva: ' REEL_NORMAL_TRIMESTRIEL ',
      }));
      assert.deepEqual([misEnForme.res.status, misEnForme.entrees.length], [200, 0], 'envoi mis en forme');
      assert.deepEqual(await champsNouveauxEnBase(), EN_BASE);
    });

    // Cadrage : « Le journal n'est lu que par l'administration, qui lit déjà l'IBAN » (administration/journal.ts:80, requireAdmin).
    // L'entrée de la société n'est pas réservée au super administrateur : l'administrateur et le directeur la lisent, IBAN en
    // clair ; les autres comptes et les clés n'atteignent pas le journal.
    test('le journal de la société se lit par l’administration, IBAN en clair, et reste fermé aux autres comptes et aux clés', async () => {
      await remettre();
      const { entrees } = await entreesDe(() => enregistrer({ iban: IBAN_1, bic: BIC_1 }));
      assert.equal(entrees.length, 1);
      for (const cle of ADMINISTRATION) {
        const journal = await ok(appeler('get', '/journal-administration?type=SOCIETE', null, par(cle)));
        const entree = journal.entrees.find((e) => e.id === entrees[0].id);
        assert.ok(entree, `${cle} lit l’entrée de la société`);
        assert.deepEqual(entree.apres, { iban: IBAN_1, bic: BIC_1 });
      }
      for (const cle of AUTRES_TYPES.map(([c]) => c)) {
        assert.equal((await appeler('get', '/journal-administration?type=SOCIETE', null, par(cle))).status, 403, `${cle} n’atteint pas le journal`);
      }
      for (const nom of ['lecture', 'lectureFinances']) {
        const res = await appeler('get', '/journal-administration?type=SOCIETE', null, cles[nom]);
        assert.equal(res.status, 401, `clé ${nom}`);
        assert.ok(!res.text.includes(IBAN_1));
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 6 : « Prêt à facturer »
    // ------------------------------------------------------------------------------------------------------------------

    const controleIdentiteFiscale = (reponse) => {
      const controles = reponse.controles.filter((c) => c.cle === 'IDENTITE_FISCALE');
      assert.equal(controles.length, 1, `un seul contrôle IDENTITE_FISCALE : ${JSON.stringify(reponse.controles.map((c) => c.cle))}`);
      return controles[0];
    };
    // Liste des manquants : la phrase du détail (« À renseigner [...] : SIREN, option pour les débits, [...]. »). Avant le lot du
    // régime de TVA, une seconde phrase rappelait qu'il n'était pas encore demandé (Q2) ; le lot la retire.
    const listeDesManquants = (controle) => controle.detail.split('. ')[0];
    const manquantsCites = (controle) => Object.keys(NOMS_PRET_A_FACTURER).filter((champ) => NOMS_PRET_A_FACTURER[champ].test(listeDesManquants(controle)));
    // Textes du détail (controlesIdentiteFiscale.ts), libellés de CHAMPS_IDENTITE_FISCALE dans l'ordre de la fiche FE-1 (« option
    // pour les débits, catégorie d'entreprise et date d'obligation, régime de TVA, adresse électronique de réception des statuts
    // (BT-34) et de réception des factures, IBAN et BIC, moyen de paiement attendu »), et la phrase que le lot du régime retire.
    const DEBUT_DETAIL = 'À renseigner avant l’activation de la facturation électronique, sans bloquer l’émission : ';
    const LIBELLES_FICHE = [
      'SIREN', 'option pour les débits', 'catégorie d’entreprise', 'date d’obligation d’émission électronique', 'régime de TVA',
      'adresse de réception des statuts (BT-34)', 'adresse de réception des factures', 'IBAN', 'BIC', 'moyen de paiement attendu',
    ];
    const DETAIL_PRET = 'SIREN, option pour les débits, catégorie, date d’obligation, régime de TVA, adresses de réception, IBAN, BIC et moyen de paiement sont renseignés.';
    const PHRASE_RETIREE = 'Le régime de TVA, dont la liste de valeurs reste à décider, n’est pas encore demandé.';

    // Critère 6 : « « Prêt à facturer » liste les champs manquants dans un contrôle non bloquant. pret ne change pas. » Cadrage :
    // « Contrôle IDENTITE_FISCALE, non bloquant, libellé « Identité fiscale (facturation électronique) ». Il liste les champs
    // manquants parmi les dix de la fiche (ligne 451) » ; garde-fou général (section 13, choix 3) : « Données nouvelles exigées
    // seulement à l'activation du connecteur ». Cadrage du lot du régime de TVA, « Prêt à facturer » : le contrôle « nomme le
    // régime de TVA parmi les données manquantes pour le connecteur (FE-4), comme la catégorie d'entreprise » (choix par défaut, à
    // confirmer). Écarte un contrôle bloquant (pret à false), `pret` calculé sur tous les contrôles, un régime de TVA oublié par la
    // liste ou rangé hors de l'ordre de la fiche (après le moyen de paiement), et la phrase « n'est pas encore demandé » restée.
    test('« Prêt à facturer » liste les dix champs manquants, régime de TVA compris dans l’ordre de la fiche, dans un contrôle IDENTITE_FISCALE non bloquant, sans changer pret', async () => {
      await remettre();
      const reponse = await pretAFacturer();
      const controle = controleIdentiteFiscale(reponse);
      assert.deepEqual([controle.bloquant, controle.pret, controle.libelle], [false, false, LIBELLE_IDENTITE_FISCALE]);
      assert.deepEqual(manquantsCites(controle), Object.keys(NOMS_PRET_A_FACTURER), `détail : ${controle.detail}`);
      assert.equal(controle.detail, `${DEBUT_DETAIL}${LIBELLES_FICHE.join(', ')}.`);
      assert.ok(!controle.detail.includes(PHRASE_RETIREE), 'la phrase « n’est pas encore demandé » est retirée');
      // pret : les seuls contrôles bloquants, tous prêts ici.
      assert.ok(reponse.controles.filter((c) => c.bloquant).every((c) => c.pret), JSON.stringify(reponse.controles));
      assert.equal(reponse.pret, true, 'pret ne dépend pas du contrôle non bloquant');
      // Les autres comptes de l'administration lisent le même contrôle ; les autres comptes n'atteignent pas la route.
      for (const cle of ADMINISTRATION) assert.deepEqual(controleIdentiteFiscale(await pretAFacturer(par(cle))), controle, cle);
      assert.equal((await appeler('get', '/facturation/prete-a-facturer', null, par('CT'))).status, 403);
    });

    // Critère 6 et choix 9 : une option pour les débits à « non » (false) est renseignée. Écarte un contrôle par valeur vraie
    // (`!valeur`), qui réclamerait une option à non ; et un détail qui citerait aussi les champs renseignés. Le régime de TVA non
    // renseigné est cité (lot du régime de TVA).
    test('« Prêt à facturer » ne cite que les champs encore manquants ; une option pour les débits à non est renseignée', async () => {
      await remettre();
      await ok(enregistrer({ siren: SIREN_A, categorieEntreprise: 'MICRO', optionDebits: false, iban: IBAN_1 }));
      const controle = controleIdentiteFiscale(await pretAFacturer());
      assert.deepEqual([controle.bloquant, controle.pret], [false, false]);
      assert.deepEqual(manquantsCites(controle), ['dateObligation', 'regimeTva', 'adresseReceptionStatuts', 'adresseReceptionFactures', 'bic', 'moyenPaiementAttendu'], `détail : ${controle.detail}`);
    });

    // Critère 6 : les dix champs renseignés, le contrôle est prêt. Les dix champs de la fiche (ligne 451) ne comptent ni la TVA ni
    // le SIRET : une TVA vide ne le rend pas manquant. Cadrage du lot du régime de TVA, critère « « Prêt à facturer » nomme le
    // régime de TVA tant qu'il n'est pas renseigné, sans bloquer ». Écarte une TVA réclamée par ce contrôle ; un régime de TVA
    // que le contrôle ne demanderait pas (prêt avec les neuf autres champs seuls, comme avant le lot) ; un régime compté
    // renseigné pour un seul code ; un régime manquant qui rendrait `pret` faux ; un régime remis à « non renseigné » encore
    // compté ; le texte « prêt » d'avant le lot, sans le régime et avec la phrase « n'est pas encore demandé ».
    test('« Prêt à facturer » : les neuf autres champs renseignés, le contrôle nomme le seul régime de TVA sans bloquer ; les dix renseignés, il est prêt, sans la TVA', async () => {
      await remettre();
      await ok(enregistrer({ ...SAISIE, optionDebits: false, regimeTva: null }));
      assert.deepEqual([(await ligneSociete()).tvaIntra, (await ligneSociete()).regimeTva], [null, null]);
      const sansRegime = await pretAFacturer();
      const manquant = controleIdentiteFiscale(sansRegime);
      assert.deepEqual([manquant.bloquant, manquant.pret, manquant.libelle], [false, false, LIBELLE_IDENTITE_FISCALE]);
      assert.equal(manquant.detail, `${DEBUT_DETAIL}régime de TVA.`);
      assert.equal(sansRegime.pret, true, 'le régime de TVA manquant ne bloque pas');
      for (const regimeTva of REGIMES) {
        await ok(enregistrer({ regimeTva }));
        const reponse = await pretAFacturer();
        const controle = controleIdentiteFiscale(reponse);
        assert.deepEqual([controle.bloquant, controle.pret, controle.libelle], [false, true, LIBELLE_IDENTITE_FISCALE], regimeTva);
        assert.equal(controle.detail, DETAIL_PRET, regimeTva);
        assert.equal(reponse.pret, true, regimeTva);
      }
      // Remis à « Non renseigné », il est de nouveau nommé.
      await ok(enregistrer({ regimeTva: '' }));
      assert.equal(controleIdentiteFiscale(await pretAFacturer()).detail, `${DEBUT_DETAIL}régime de TVA.`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 7 : émission inchangée
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 7 : « L'émission est inchangée quand les champs nouveaux sont vides. » Garde-fou général : « Aucun champ nouveau ne
    // bloque une émission. » Hors périmètre de FE-1a : « Copie sur IdentiteEmetteur et sur la facture : FE-2 ». Écarte un champ
    // nouveau exigé à l'émission. Lot FE-2a-2 (cadrage v3 du 12-12-2026, critères 3, 5 et 6 ; Q1 A, Q2 A et Q4 A) : la facture
    // suivante, champs renseignés, les copie : une identité figée nouvelle, dont l'empreinte porte le SIREN et l'adresse de
    // réception des statuts, l'option pour les débits et, pour un virement, le moyen, l'IBAN et le BIC ; champs vides, l'option
    // est copiée « non renseignée » et le bloc paiement reste vide, sans refus.
    test('une facture s’émet comme avant quand les champs nouveaux sont vides, et les champs renseignés sont copiés sur la pièce suivante (FE-2a-2)', async () => {
      await remettre();
      const colonnes = (await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'IdentiteEmetteur'`).map((c) => c.column_name).sort();
      assert.deepEqual(colonnes, [...COLONNES_IDENTITE_EMETTEUR].sort(), 'identité figée : colonnes de FE-2a-2 comprises');
      // Lot du régime de TVA, « Hors périmètre » : « Tout usage du régime » (e-reporting, mention de la franchise en base, refus
      // d'une facture avec TVA) attend une décision : ni l'identité figée (liste exacte ci-dessus) ni la facture n'en portent copie.
      const colonnesFacture = (await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Facture'`).map((c) => c.column_name);
      assert.ok(colonnesFacture.length > 20 && !colonnesFacture.some((c) => /r[eé]gime/i.test(c)), `aucune copie du régime sur la facture : ${colonnesFacture.join(', ')}`);
      const sequenceAvant = (await prisma.sequenceFacture.findUnique({ where: { annee: jour().annee } }))?.dernierNumero ?? 0;
      const premiere = await emettre();
      assert.equal(premiere.statut, 'EMISE', JSON.stringify(premiere));
      assert.equal(premiere.numero, `F${jour().annee}-${String(sequenceAvant + 1).padStart(4, '0')}`);
      const enBase = await prisma.facture.findUniqueOrThrow({ where: { id: premiere.id }, include: { identiteEmetteur: true } });
      const identite = enBase.identiteEmetteur;
      assert.deepEqual(
        [identite.raisonSociale, identite.siret, identite.tvaIntra, identite.adresse, identite.codePostal, identite.ville],
        [IDENTITE.raisonSociale, SIRET_A, null, IDENTITE.adresse, IDENTITE.codePostal, IDENTITE.ville],
      );
      // FE-2a-2 : champs vides, copiés vides ; l'option non renseignée est copiée telle quelle.
      assert.deepEqual([identite.siren, identite.codePays, identite.adresseReceptionStatuts], [null, 'FR', null], 'identité figée, champs vides');
      assert.deepEqual([enBase.optionDebitsEmission, enBase.paiementMoyenAttendu, enBase.paiementIban, enBase.paiementBic], ['NON_RENSEIGNE', null, null, null], 'facture, champs vides');
      await ok(enregistrer({ ...SAISIE }));
      const seconde = await emettre();
      assert.equal(seconde.statut, 'EMISE');
      assert.equal(seconde.numero, `F${jour().annee}-${String(sequenceAvant + 2).padStart(4, '0')}`);
      const secondeEnBase = await prisma.facture.findUniqueOrThrow({ where: { id: seconde.id }, include: { identiteEmetteur: true } });
      assert.notEqual(secondeEnBase.identiteEmetteurId, enBase.identiteEmetteurId, 'identité figée nouvelle : le SIREN et l’adresse de réception des statuts entrent dans l’empreinte (FE-2a-2)');
      const identiteSeconde = secondeEnBase.identiteEmetteur;
      assert.deepEqual([identiteSeconde.siren, identiteSeconde.codePays, identiteSeconde.adresseReceptionStatuts], [SIREN_A, 'FR', SAISIE.adresseReceptionStatuts], 'identité figée, champs renseignés');
      assert.deepEqual([secondeEnBase.optionDebitsEmission, secondeEnBase.paiementMoyenAttendu, secondeEnBase.paiementIban, secondeEnBase.paiementBic], ['OUI', 'VIREMENT', IBAN_1, BIC_1], 'facture, champs renseignés');
      await remettre();
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Régime de TVA (FE-1 Q2 A) : cadrage du lot « Régime de TVA de la société »
    // ------------------------------------------------------------------------------------------------------------------
    // Question FE-1 Q2 du 05-12-2026 : « A (recommandée) : ces quatre valeurs en liste fermée, sans valeur par défaut, à confirmer
    // par le cabinet (Q-10). » Réponse de Nelson du 13-12-2026 : « A ». Cadrage : colonne `regimeTva` nullable sans défaut,
    // contrainte CompanySettings_regimeTva_check ; lecture par valeurDeListe, comme categorieEntreprise ; mêmes droits que le reste
    // de la fiche (écriture par le super administrateur, lecture par tout compte connecté et la clé company:read) ; journal
    // SOCIETE gardé dix ans ; « Prêt à facturer » nomme le régime manquant (section « Critère 6 », plus haut). Critères
    // observables : « Un super administrateur choisit « Franchise en base » : enregistré, relu, journalisé (avant : vide, après :
    // Franchise en base) ; « Non renseigné » remet NULL » ; « Un code hors liste est refusé en 400 au message exact, sans rien
    // écrire ; la base refuse un code hors liste en SQL direct (23514) » ; « Un administrateur et un directeur voient la valeur
    // sans pouvoir la changer (403 côté API [...]) ».

    // Cadrage, « Migration » : « colonne CompanySettings."regimeTva" TEXT nullable, sans valeur par défaut ; contrainte
    // CompanySettings_regimeTva_check : NULL ou l'un des codes [...] ». Aucune donnée historique (règle 4) : la société existante
    // garde NULL. Lectures écartées : une valeur par défaut inventée (« sans valeur par défaut ») ; une colonne NOT NULL ; une
    // contrainte absente (seule l'API garderait la liste) ; une contrainte qui admettrait un quatrième code (SIMPLIFIE), le libellé, la
    // minuscule, la chaîne vide ou un code entouré d'espaces (la normalisation est celle de l'API, pas de la base).
    test('régime de TVA : la migration ajoute une colonne texte facultative sans valeur par défaut, et la base n’admet que NULL et les trois codes, sous le nom de sa contrainte', async () => {
      const [migration] = await prisma.$queryRaw`SELECT "finished_at", "rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name" = ${MIGRATION_REGIME}`;
      assert.ok(migration?.finished_at && !migration.rolled_back_at, `migration ${MIGRATION_REGIME} appliquée`);
      const [colonne] = await prisma.$queryRaw`SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'CompanySettings' AND column_name = 'regimeTva'`;
      assert.deepEqual([colonne?.data_type, colonne?.is_nullable, colonne?.column_default], ['text', 'YES', null], 'colonne regimeTva');
      // Codes admis par la contrainte, relus dans sa définition : exactement les trois de la liste, ni plus ni moins (SIMPLIFIE retiré).
      const [{ definition }] = await prisma.$queryRaw`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid = '"CompanySettings"'::regclass AND conname = 'CompanySettings_regimeTva_check'`;
      assert.match(definition, /"regimeTva" IS NULL/, definition);
      assert.deepEqual([...definition.matchAll(/'([^']*)'/g)].map((m) => m[1]).sort(), [...REGIMES].sort(), definition);
      await remettre();
      assert.equal((await ligneSociete()).regimeTva, null, 'la société existante n’a pas de régime (aucune valeur par défaut)');
      const maj = `UPDATE "CompanySettings" SET "regimeTva" = $1 WHERE "id" = 'singleton'`;
      for (const valeur of ['SIMPLIFIE', 'FRANCHISE', 'franchise_en_base', 'Franchise en base', 'REEL_SIMPLIFIE', 'MINI_REEL', 'MICRO', '', ' SIMPLIFIE', 'SIMPLIFIE ']) {
        await refuseeParLaBase(maj, valeur, 'CompanySettings_regimeTva_check', `régime ${JSON.stringify(valeur)} écrit en base`);
      }
      // Témoins : les trois codes et NULL sont admis par la base.
      for (const valeur of [...REGIMES, null]) {
        assert.equal(await prisma.$executeRawUnsafe(maj, valeur), 1, `régime ${valeur}`);
        assert.equal((await ligneSociete()).regimeTva, valeur);
      }
      await remettre();
    });

    // Critère « Un super administrateur choisit « Franchise en base » : enregistré, relu » ; cadrage, « Serveur » : « lecture comme
    // l'identité de la société (tout compte connecté et clé company:read, comme categorieEntreprise ; seuls l'IBAN et le BIC sont
    // réservés) ». Lectures écartées : un code de la liste refusé ou enregistré sous un autre code (liste mal recopiée, ou celle des
    // catégories) ; un régime réservé à l'administration comme l'IBAN (absent pour les autres comptes ou la clé) ; un régime oublié
    // par la lecture de la clé (`/api/v1/company`).
    test('régime de TVA : le super administrateur enregistre chacun des trois codes, relu par la réponse, la base, chaque compte connecté et la clé company:read', async () => {
      await remettre();
      for (const regimeTva of REGIMES) {
        const corps = await ok(enregistrer({ regimeTva }));
        assert.equal(corps.regimeTva, regimeTva, `réponse, ${regimeTva}`);
        assert.equal((await ligneSociete()).regimeTva, regimeTva, `base, ${regimeTva}`);
        for (const cle of ['SA', ...ADMINISTRATION, ...AUTRES_TYPES.map(([c]) => c)]) {
          const lu = await ok(lire(par(cle)));
          assert.deepEqual([cle, lu.regimeTva], [cle, regimeTva], `GET /api/company par ${cle}`);
        }
        for (const nom of ['lecture', 'lectureFinances']) {
          const res = await request(app).get('/api/v1/company').set(cles[nom]);
          assert.equal(res.status, 200, `clé ${nom} : ${JSON.stringify(res.body)}`);
          assert.equal(res.body.regimeTva, regimeTva, `GET /api/v1/company par la clé ${nom}, ${regimeTva}`);
        }
      }
      await remettre();
    });

    // Critère « « Non renseigné » remet NULL » ; cadrage, « Serveur » : lecture par valeurDeListe, comme categorieEntreprise (null
    // ou texte blanc valent « non renseigné ») ; un champ absent du corps n'est pas lu. Lectures écartées : une chaîne vide gardée
    // telle quelle (refusée par la contrainte : 500) ou refusée en 400 ; des espaces refusés ; un champ absent qui remettrait le
    // régime à NULL ; un retour à NULL non journalisé, ou journalisé quand rien ne change.
    test('régime de TVA : « Non renseigné » (null, chaîne vide ou espaces) remet NULL et le journalise ; un corps sans le champ le laisse tel quel', async () => {
      for (const vide of [null, '', '   ', ' \t ']) {
        await remettre({ regimeTva: 'FRANCHISE_EN_BASE' });
        const { res, entrees } = await entreesDe(() => enregistrer({ regimeTva: vide }));
        assert.equal(res.status, 200, `${JSON.stringify(vide)} : ${JSON.stringify(res.body)}`);
        assert.equal(res.body.regimeTva, null, `réponse, ${JSON.stringify(vide)}`);
        assert.equal((await ligneSociete()).regimeTva, null, `base, ${JSON.stringify(vide)}`);
        assert.deepEqual(entrees.map((e) => [e.type, e.action, e.avant, e.apres]), [['SOCIETE', 'MODIFICATION', { regimeTva: 'FRANCHISE_EN_BASE' }, { regimeTva: null }]], JSON.stringify(vide));
      }
      // Déjà non renseigné : un nouvel envoi vide n'écrit rien au journal.
      const encoreVide = await entreesDe(() => enregistrer({ regimeTva: '' }));
      assert.deepEqual([encoreVide.res.status, encoreVide.entrees.length], [200, 0]);
      // Un corps sans le champ ne le touche pas.
      await remettre({ regimeTva: 'REEL_NORMAL_TRIMESTRIEL' });
      await ok(enregistrer({ telephone: '02 31 48 48 48' }));
      assert.deepEqual([(await ligneSociete()).telephone, (await ligneSociete()).regimeTva], ['02 31 48 48 48', 'REEL_NORMAL_TRIMESTRIEL']);
      await remettre();
    });

    // Critère « Un code hors liste est refusé en 400 au message exact, sans rien écrire » ; cadrage, « Serveur » : refus
    // REFUS_REGIME_TVA, au texte cité. Chaque refus porte aussi un changement valide (raison sociale) qui n'est pas écrit (empreinte
    // de toute la base), sur une société qui a déjà un régime (un refus ne le remet pas à NULL). Lectures écartées : liste ouverte ;
    // libellé pris pour le code (« Franchise en base », « Simplifié ») ; comparaison insensible à la casse (minuscules) ; code
    // voisin (« REEL_SIMPLIFIE », « REEL_NORMAL », « FRANCHISE ») ; liste des catégories prise pour celle des régimes (« MICRO »,
    // « PME ») ; valeur non textuelle convertie (nombre, booléen, tableau qui porte un code, objet) ; message d'un autre champ.
    test('régime de TVA : un code hors liste, en minuscules, un libellé ou une valeur qui n’est pas un texte sont refusés en 400 au message exact, sans rien écrire', async () => {
      await remettre({ regimeTva: 'REEL_NORMAL_TRIMESTRIEL' });
      const refuses = [
        'SIMPLIFIE', 'FRANCHISE', 'franchise_en_base', 'Simplifié', 'Franchise en base', 'Réel normal mensuel', 'REEL_SIMPLIFIE', 'REEL_NORMAL', 'MINI_REEL',
        'AUTRE', 'MICRO', 'PME', 1, 0, true, false, {}, [], ['SIMPLIFIE'], { valeur: 'SIMPLIFIE' },
      ];
      for (const regimeTva of refuses) await saisieRefusee({ regimeTva }, REFUS_REGIME_TVA, `régime ${JSON.stringify(regimeTva)}`);
      // Avec toute la fiche valide dans la même requête : rien n'est écrit, pas même les autres champs.
      await saisieRefusee({ ...SAISIE, regimeTva: 'franchise en base' }, REFUS_REGIME_TVA, 'fiche complète, régime refusé');
      assert.equal((await ligneSociete()).regimeTva, 'REEL_NORMAL_TRIMESTRIEL', 'le régime enregistré reste');
      await remettre();
    });

    // Critère « Un administrateur et un directeur voient la valeur sans pouvoir la changer (403 côté API [...]) » ; cadrage,
    // « Serveur » : « Mêmes droits que le reste de la fiche : écriture par PUT /api/company (super administrateur) ». Lectures
    // écartées : une écriture du seul régime ouverte à l'administration (requireAdmin au lieu de requireSuperAdmin) ; un 403 qui
    // écrirait quand même ; une écriture par clé d'intégration, par la route de session ou par une route /api/v1.
    test('régime de TVA : l’administrateur, le directeur et chacun des autres comptes reçoivent 403, une clé d’intégration n’écrit rien, et le régime reste tel quel', async () => {
      await remettre({ regimeTva: 'REEL_NORMAL_TRIMESTRIEL' });
      const corps = { regimeTva: 'FRANCHISE_EN_BASE' };
      for (const cle of [...ADMINISTRATION, ...AUTRES_TYPES.map(([c]) => c)]) {
        await refuse(() => enregistrer(corps, par(cle)), 403, REFUS_ECRITURE, `PUT /api/company du régime par ${cle}`);
      }
      await refuse(() => enregistrer(corps, null), 401, 'Authentification requise', 'PUT /api/company du régime sans session');
      for (const nom of ['lecture', 'lectureFinances']) {
        await refuse(() => enregistrer(corps, cles[nom]), 401, 'Session expirée ou invalide', `PUT /api/company du régime par la clé ${nom}`);
        await refuse(() => request(app).put('/api/v1/company').set(cles[nom]).send(corps), 404, [], `PUT /api/v1/company du régime par la clé ${nom}`);
      }
      // L'administrateur et le directeur lisent la valeur qu'ils ne peuvent pas changer.
      for (const cle of ['AD', 'DIR']) assert.equal((await ok(lire(par(cle)))).regimeTva, 'REEL_NORMAL_TRIMESTRIEL', cle);
      assert.equal((await ligneSociete()).regimeTva, 'REEL_NORMAL_TRIMESTRIEL');
      await remettre();
    });

    // Critère « journalisé (avant : vide, après : Franchise en base) » ; cadrage, « Serveur » : « Journal d'administration existant
    // (type SOCIETE, gardé dix ans) : le champ y entre comme les autres de la fiche » ; critère 5 de FE-1a : « Un envoi identique
    // n'écrit rien ». Conservation : modèle du test de l'exercice comptable (exercice-comptable.test.mjs), une copie de l'entrée à
    // 91 jours survit à la purge de la lecture du journal et à une suppression directe, un témoin d'un type non protégé (MODULES)
    // est purgé. Lectures écartées : un régime oublié par le journal ; un avant ou un après inexact (code en libellé, NULL omis) ;
    // une entrée pour un envoi identique, ou qui ne diffère que par des espaces ; une entrée sous un autre type que SOCIETE (non
    // gardée dix ans) ; une entrée réservée au super administrateur, que l'administrateur et le directeur ne liraient pas.
    test('régime de TVA : chaque changement s’inscrit au journal SOCIETE/MODIFICATION avec l’avant et l’après exacts, un envoi identique n’écrit rien, et l’entrée, lue par l’administration, est gardée dix ans', async () => {
      await remettre();
      const premier = await entreesDe(() => enregistrer({ regimeTva: 'FRANCHISE_EN_BASE' }));
      assert.equal(premier.res.status, 200, JSON.stringify(premier.res.body));
      assert.equal(premier.entrees.length, 1, 'une seule entrée');
      const [entree] = premier.entrees;
      assert.deepEqual([entree.domaine, entree.type, entree.action, entree.auteurId, entree.auteurSuperAdmin, entree.reserveSuperAdmin, entree.concerneSuperAdmin],
        ['REGLAGES', 'SOCIETE', 'MODIFICATION', secours.id, true, false, false]);
      assert.deepEqual([entree.avant, entree.apres], [{ regimeTva: null }, { regimeTva: 'FRANCHISE_EN_BASE' }]);
      for (const envoi of ['FRANCHISE_EN_BASE', '  FRANCHISE_EN_BASE ']) {
        const identique = await entreesDe(() => enregistrer({ regimeTva: envoi }));
        assert.deepEqual([identique.res.status, identique.entrees.length], [200, 0], `envoi identique ${JSON.stringify(envoi)}`);
      }
      const changement = await entreesDe(() => enregistrer({ regimeTva: 'REEL_NORMAL_MENSUEL' }));
      assert.deepEqual(changement.entrees.map((e) => [e.avant, e.apres]), [[{ regimeTva: 'FRANCHISE_EN_BASE' }, { regimeTva: 'REEL_NORMAL_MENSUEL' }]]);
      // Lu par l'administration ; fermé aux autres comptes.
      for (const cle of ADMINISTRATION) {
        const journal = await ok(appeler('get', '/journal-administration?type=SOCIETE', null, par(cle)));
        const lue = journal.entrees.find((e) => e.id === entree.id);
        assert.ok(lue, `${cle} lit l’entrée du régime`);
        assert.deepEqual([lue.avant, lue.apres], [{ regimeTva: null }, { regimeTva: 'FRANCHISE_EN_BASE' }], cle);
      }
      assert.equal((await appeler('get', '/journal-administration?type=SOCIETE', null, par('CT'))).status, 403);
      // Gardée dix ans : type protégé, copie à 91 jours (au-delà de la durée réglée, 90 jours au plus) gardée, témoin purgé.
      const constantesJournal = await import('../dist/src/commun/journal-administration.js');
      assert.ok(constantesJournal.TYPES_JOURNAL_REFERENTIELS_FACTURATION.includes(entree.type), 'type protégé dix ans');
      assert.equal(constantesJournal.CONSERVATION_REFERENTIELS_ANS, 10);
      const ancienne = new Date(Date.now() - 91 * 24 * 3600 * 1000);
      const copie = (type) => ({
        id: randomUUID(), domaine: 'REGLAGES', type, action: entree.action, avant: entree.avant, apres: entree.apres,
        auteurNom: `TEST Régime conservation ${type} ${suffixe()}`, createdAt: ancienne,
      });
      const gardee = copie(entree.type);
      const purgee = copie('MODULES');
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('ALTER TABLE "JournalAdministration" DISABLE TRIGGER "journal_administration_horodatage"');
        await tx.journalAdministration.createMany({ data: [gardee, purgee] });
        await tx.$executeRawUnsafe('ALTER TABLE "JournalAdministration" ENABLE TRIGGER "journal_administration_horodatage"');
      });
      const vieillies = await prisma.journalAdministration.findMany({ where: { id: { in: [gardee.id, purgee.id] } }, select: { createdAt: true } });
      assert.deepEqual(vieillies.map((e) => e.createdAt.getTime()), [ancienne.getTime(), ancienne.getTime()], 'entrées insérées à 91 jours');
      const conservation = (await prisma.$queryRaw`SELECT COALESCE((SELECT "journalConservationJours" FROM "Parametres" WHERE "id" = 'singleton'), 90) AS jours`)[0].jours;
      assert.ok(conservation <= 90, `durée réglée : ${conservation} jours`);
      await ok(appeler('get', '/journal-administration'));
      const restent = new Set((await prisma.journalAdministration.findMany({ where: { id: { in: [gardee.id, purgee.id] } }, select: { id: true } })).map((e) => e.id));
      assert.deepEqual([restent.has(gardee.id), restent.has(purgee.id)], [true, false], 'l’entrée du régime reste, le témoin d’un autre type est purgé');
      await assert.rejects(prisma.$executeRaw`DELETE FROM "JournalAdministration" WHERE "id" = ${gardee.id}`, /dix ans/, 'la base refuse de supprimer l’entrée du régime avant dix ans');
      await remettre();
    });
  });
}
