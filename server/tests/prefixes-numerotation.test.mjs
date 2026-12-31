// Lot FE-1b : préfixes et numérotation des factures et des avoirs (cadrage FE-1, version 2 du 05-12-2026, section 2, « FE-1b » :
// périmètre, modèle de données, règles 1 à 5, routes et droits, journalisation, valeurs par défaut, critères observables 1 à 6
// et « Tests » ; section 4, choix par défaut 10 et question Q3).
//
// Périmètre, fiche FE-1 de docs/FACTURATION-ELECTRONIQUE-CIBLE.md, ligne 445 : longueur bornée pour un numéro de 35 caractères au
// plus ; préfixes de facture et d'avoir différents ; garde-fou de la décision 1 du paramétrage cible (PARAMETRAGE-CIBLE.md:203) :
// « Un préfixe de facture ou d'avoir ne se change que tant qu'aucun document de ce type n'a été numéroté dans l'année en cours.
// Sinon, le changement est refusé avec un message clair, pour qu'aucune séquence de l'année ne change de préfixe en cours de
// route. » Règles du cadrage (choix par défaut 10, à confirmer) :
//  1. saisie : majuscules, espaces de bord retirés ; un caractère hors A-Z 0-9 - est refusé, et non retiré en silence ; vide → null,
//     soit F ou A, comme aujourd'hui ;
//  2. longueur ≤ 20 : préfixe (20) + année (4) + tiret (1) + séquence Int (10 chiffres au plus) = 35 caractères (BR-FR-01) ;
//  3. préfixes différents, comparés sur leurs valeurs effectives (null → F ou A) ;
//  4. garde-fou : dans la transaction de PUT /api/company, sous le FOR UPDATE existant, un changement de la valeur effective d'un
//     préfixe est refusé en 409 dès qu'une pièce de ce type porte un numéro dans l'année civile en cours, au fuseau de la société ;
//     un renvoi de la même valeur effective est accepté ; l'émission lit le préfixe après le FOR SHARE de figerIdentiteEmetteur ;
//  5. Q3 : réponse B (le garde-fou à la lettre) livrée par FE-1b, remplacée par la réponse A de Nelson du 13-12-2026 (lot FE-2d-2,
//     cadrage v2, § 2.2 et critère 2) : « Garde-fou à la lettre, plus un refus à l'émission quand le préfixe diffère de celui des
//     pièces déjà numérotées dans l'année de la facture », factures et avoirs (« 2. A ») ; le refus est prouvé par
//     identite-fe2d2.test.mjs, et le test « Q3 » de ce fichier, qui figeait la réponse B, est adapté.
// Critères observables : 1. 21 caractères refusés avec un message clair ; 2. préfixe d'avoir égal au préfixe effectif de facture
// refusé, y compris prefixeFacture: 'A' avec un préfixe d'avoir vide ; 3. après une facture numérotée dans l'année, le préfixe de
// facture ne change plus, celui d'avoir change encore tant qu'aucun avoir n'est numéroté ; 4. renvoi sans changement accepté ;
// 5. changement accepté journalisé ; 6. une émission et un changement de préfixe concurrents ne donnent jamais deux préfixes dans
// une même année. Ce sont des tests de numérotation : un test manquant y est classé C par l'auditeur des montants.
//
// Lectures retenues par le code du lot, au-delà du cadrage (choix par défaut, à confirmer, server/src/domaines/administration/
// prefixesNumerotation.ts), chacune isolée dans un test qui le dit : une séquence de l'année déjà entamée verrouille comme une
// pièce numérotée ; une pièce ou une séquence d'une année postérieure à l'année en cours verrouille aussi ; un fuseau changé dans
// la même requête fait retenir la plus ancienne des deux années ; une pièce compte pour l'année de son numéro, et non pour le jour
// de son émission (corps de la PR : « Ambiguïté liée à Q3, non tranchée : une facture datée de décembre et émise en janvier compte
// pour l'année de son numéro (lecture du code) » ; sous-question de Q3, réponse A appliquée sans réponse, choix par défaut, à
// confirmer : cadrage FE-2d-2 v2, § 1).
//
// Horloge : les scénarios du garde-fou figent l'horloge du processus (`mock.timers`, `Date` seulement : ni les minuteries, ni la
// base) à des instants passés, chacun dans une année encore vierge de pièce de la base du fichier, pour que le test ne dépende pas
// du jour où la suite tourne. L'horloge ne part jamais dans le futur : la session de secours, valable une heure, y serait expirée.
// Les années sont relatives à l'année réelle R (au fuseau Europe/Paris), parcourues dans l'ordre croissant (les dates d'émission
// des factures sont chronologiques) : R-8 (séquences), R-7 et R-6 (garde-fou par type et par année), R-6 et R-5 (fuseau), R-5 à
// R-3 (lectures du code), R-3 et R-2 (Q3), R-2 et R-1 (concurrence, avec l'émission puis avec les avoirs), puis R, à l'heure
// réelle, en dernier.
//
// Chaque refus est prouvé sans aucune écriture : statut, message exact, empreinte de toute la base (chaque table du schéma public,
// contenu compris : ni la société, ni le journal, ni `updatedAt` ne changent).
//
// Fichier propre au lot, avec sa base jetable (cadrage, « Tests » : « API sur PostgreSQL, avec une base jetable propre : le
// garde-fou dépend des pièces numérotées de l'année » ; la société est une ligne unique partagée par les fichiers qui tournent en
// parallèle, server/tests/run.mjs:27) : TEST_DATABASE_URL ne sert ici que de connexion administrative ; une base neuve est créée
// par copie du modèle migré (aides/base-modele.mjs), servie à l'application montée en mémoire, puis supprimée. Sans
// TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomInt } from 'node:crypto';
import test, { after, before, describe, mock } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { brancherValidateurFactice } from './aides/validateur-factice.mjs';

const TITRE = 'FE-1b : préfixes et numérotation des factures et des avoirs (saisie, 20 caractères, préfixes effectifs différents, garde-fou de l’année civile au fuseau de la société, Q3, concurrence avec l’émission et les avoirs)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Migration du lot (cadrage, « Modèle de données » : « Une migration, sans colonne nouvelle ») et ses trois contraintes.
const MIGRATION = '20261205210000_prefixes_numerotation';
const CONTRAINTES = {
  prefixeFacture: 'CompanySettings_prefixeFacture_check',
  prefixeAvoir: 'CompanySettings_prefixeAvoir_check',
  differents: 'CompanySettings_prefixes_differents_check',
};
// Contraintes CHECK de la société posées par FE-1a (migration 20261205170000_identite_fiscale_societe).
const CONTRAINTES_FE1A = ['CompanySettings_categorieEntreprise_check', 'CompanySettings_siren_check'];
// Contrainte posée par le lot FE-2a-1 (migration 20261206090000_pays_codes, appliquée à la base de ce fichier, migrée jusqu'au
// bout), éprouvée par pays-codes.test.mjs.
const CONTRAINTES_FE2A1 = ['CompanySettings_codePays_check'];
// Contrainte posée par le lot « Régime de TVA de la société » (migration 20261216030000_regime_tva_societe ; réponse de Nelson du
// 13-12-2026 à FE-1 Q2, « A »), éprouvée par identite-fiscale-societe.test.mjs.
const CONTRAINTES_REGIME_TVA = ['CompanySettings_regimeTva_check'];
// Contraintes posées par le lot « Couleurs paramétrables de l'interface » (migration 20261218090000_couleurs_interface : format
// `#rrggbb` en minuscules de chaque réglage), éprouvées par couleurs-interface.test.mjs.
const CONTRAINTES_COULEURS_INTERFACE = ['CompanySettings_couleurInterfaceAccent_check', 'CompanySettings_couleurInterfaceFoncee_check', 'CompanySettings_couleurInterfacePrincipale_check'];
// Colonnes de CompanySettings après FE-1a : FE-1b n'en ajoute ni n'en retire aucune. Le lot FE-2a-1 (réponse Q13 A de Nelson du
// 06-12-2026) y remplace `pays` par `codePays`. Le lot FE-2d-3b (migration 20261214160000_controle_facture_electronique, appliquée
// à la base de ce fichier, migrée jusqu'au bout) y ajoute le réglage `controleFactureElectronique`, éprouvé par
// controle-fe2d3b.test.mjs. Le lot « Régime de TVA de la société » (migration 20261216030000_regime_tva_societe) y ajoute
// `regimeTva`, éprouvé par identite-fiscale-societe.test.mjs. Le lot « Couleurs paramétrables de l'interface » (migration
// 20261218090000_couleurs_interface) y ajoute les trois couleurs de l'interface, éprouvées par couleurs-interface.test.mjs.
const COLONNES_SOCIETE = [
  'id', 'raisonSociale', 'nomCommercial', 'siret', 'tvaIntra', 'adresse', 'codePostal', 'ville', 'codePays', 'telephone', 'email',
  'siteWeb', 'logoUrl', 'logoDocumentId', 'couleurPrimaire', 'couleurSecondaire', 'prefixeFacture', 'prefixeAvoir', 'piedFacture',
  'fuseauHoraire', 'createdAt', 'updatedAt', 'siren', 'categorieEntreprise', 'dateObligation', 'optionDebits',
  'adresseReceptionStatuts', 'adresseReceptionFactures', 'iban', 'bic', 'moyenPaiementAttendu', 'controleFactureElectronique', 'regimeTva',
  'couleurInterfaceFoncee', 'couleurInterfacePrincipale', 'couleurInterfaceAccent',
];

// Messages exacts. Les trois premiers sont ceux du cadrage (règle 4, « Exemples de messages ») ; le refus d'un caractère est celui
// du code du lot (prefixesNumerotation.ts) : il nomme le champ et dit ce qui est admis.
const REFUS = {
  identiques: 'Les préfixes des factures et des avoirs doivent être différents.',
  tropLong: {
    prefixeFacture: 'Préfixe de facture trop long : 20 caractères au plus.',
    prefixeAvoir: 'Préfixe d’avoir trop long : 20 caractères au plus.',
  },
  invalide: {
    prefixeFacture: 'Préfixe de facture invalide : lettres sans accent, chiffres et tirets seulement, sans espace.',
    prefixeAvoir: 'Préfixe d’avoir invalide : lettres sans accent, chiffres et tirets seulement, sans espace.',
  },
  inchangeable: {
    prefixeFacture: (annee) => `Préfixe de facture inchangeable : des factures ont déjà été numérotées en ${annee}. Il pourra changer pour l’année suivante, avant la première facture.`,
    prefixeAvoir: (annee) => `Préfixe d’avoir inchangeable : des avoirs ont déjà été numérotés en ${annee}. Il pourra changer pour l’année suivante, avant le premier avoir.`,
  },
  ecriture: 'Accès réservé au super administrateur',
  // Refus de numérotation de FE-2d-2 (Q3 A ; cadrage FE-2d-2 v2, § 2.2, « Messages », choix par défaut 2, à confirmer).
  numerotation: (annee, ancien, nouveau) => `Numérotation refusée : les factures de ${annee} portent le préfixe « ${ancien} », différent du préfixe de facture en vigueur, « ${nouveau} » (un seul préfixe par année). Datez la facture dans l’année en cours : la date d’un brouillon ne se modifie que sur une facture d’échéance ; pour une autre facture, créez un nouveau brouillon daté de l’année en cours. Une facture au temps passé, unique, n’admet pas de second brouillon : tant qu’aucune facture de l’année en cours n’est numérotée, le super administrateur peut rétablir le préfixe « ${ancien} » le temps d’émettre ce brouillon, puis remettre « ${nouveau} ».`,
  // Refus de FE-1a (identiteFiscale.ts), contrôlé sous le verrou avant les préfixes.
  siretSiren: 'Le SIRET de la société doit commencer par son SIREN (ses 9 premiers chiffres) : corrigez le SIRET ou le SIREN.',
};

// Préfixes aux bornes (règle 2). P20 : vingt caractères admis, le plus long numéro d'une séquence de quatre chiffres en compte 29
// (20 + 4 + 1 + 4) ; P21 : un de trop. Ils mêlent lettres et chiffres, et le préfixe d'avoir un tiret, pour qu'un jeu de
// caractères plus étroit que A-Z 0-9 - se voie aussi.
const P20 = 'ABCDEFGHIJ0123456789';
const P21 = `${P20}K`;
const A20 = 'AV-0123456789ABCDEFG';
const A21 = `${A20}H`;

// Identité exigée pour émettre (CHAMPS_IDENTITE_OBLIGATOIRES).
const IDENTITE = { raisonSociale: 'TEST Émetteur FE-1b', siret: '84584584500017', adresse: '20 rue de la Numérotation', codePostal: '14000', ville: 'Caen' };

// Comptes : l'administration (ADMIN, ADMIN commercial, DIRECTEUR) et chacun des autres types de compte.
const AUTRES_COMPTES = [
  ['AD', 'ADMIN'], ['AD-COM', 'ADMIN', { estCommercial: true }], ['DIR', 'DIRECTEUR'],
  ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'],
  ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'], ['CPT-FINANCE', 'COMPTABLE', { accesFinance: true }], ['AT', 'ASSISTANTE_TECHNIQUE'],
];

// Année réelle au fuseau de la société (Europe/Paris), lue avant toute horloge figée.
const anneeReelleParis = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric' }).format(new Date()));
const jourReelParis = () => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
  const v = (type) => parts.find((p) => p.type === type).value;
  return `${v('day')}-${v('month')}-${v('year')}`;
};

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_fe1b_${randomBytes(6).toString('hex')}`;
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
    const R = anneeReelleParis();

    let request; let app; let prisma; let appPrisma; let jwt;
    let session = '';
    let secours = null;
    const comptes = {};
    let cleLecture = null;
    let client = null;
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;

    // --- Appels ---
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const sa = () => entete(session);
    // Jetons signés sans expiration (le rôle est relu en base) : valables sous l'horloge figée.
    const par = (cle) => entete(jwt.sign({ id: comptes[cle].id }, process.env.JWT_SECRET));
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

    // --- Horloge ---
    const sousHorloge = async (instantIso, corps) => {
      mock.timers.enable({ apis: ['Date'], now: Date.parse(instantIso) });
      try { return await corps(); } finally { mock.timers.reset(); }
    };

    // --- État de la base ---
    // Empreinte de toute la base (modèle : identite-fiscale-societe.test.mjs) : chaque table du schéma public, hors historique des
    // migrations, nombre de lignes et empreinte du contenu.
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(['CompanySettings', 'JournalAdministration', 'Facture', 'SequenceFacture', 'SequenceAvoir'].every((t) => tables.includes(t)), `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    // Préfixes et fuseau lus en SQL, indépendamment du client Prisma.
    const societeEnBase = async () => {
      const [ligne] = await prisma.$queryRawUnsafe(`SELECT "prefixeFacture", "prefixeAvoir", "fuseauHoraire", "telephone", "raisonSociale" FROM "CompanySettings" WHERE "id" = 'singleton'`);
      return ligne;
    };
    const prefixesEnBase = async () => {
      const { prefixeFacture, prefixeAvoir } = await societeEnBase();
      return { prefixeFacture, prefixeAvoir };
    };
    // Préfixes posés directement en SQL, sans journal ni garde-fou : préparation d'un scénario, comme les tests qui écrivent le
    // singleton (cadrage FE-1a, « SIRET de la société »). Les contraintes du lot s'appliquent à cette écriture aussi.
    const remettre = async ({ prefixeFacture = null, prefixeAvoir = null, fuseauHoraire = 'Europe/Paris' } = {}) => {
      const n = await prisma.$executeRaw`UPDATE "CompanySettings" SET "prefixeFacture" = ${prefixeFacture}, "prefixeAvoir" = ${prefixeAvoir}, "fuseauHoraire" = ${fuseauHoraire}, "telephone" = NULL WHERE "id" = 'singleton'`;
      assert.equal(n, 1, 'la ligne de la société existe');
    };
    const journalSociete = () => prisma.journalAdministration.findMany({ where: { type: 'SOCIETE' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // Entrées SOCIETE écrites par l'appel.
    const entreesDe = async (appel) => {
      const avant = new Set((await journalSociete()).map((e) => e.id));
      const res = await appel();
      return { res, entrees: (await journalSociete()).filter((e) => !avant.has(e.id)) };
    };
    // Un refus : statut, message exact, empreinte de toute la base inchangée.
    const refuse = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message instanceof RegExp) assert.match(String(res.body?.error ?? ''), message, `${quoi} : message ${JSON.stringify(res.body)}`);
      else if (message !== undefined) assert.equal(res.body?.error, message, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    // Saisie refusée en 400 par PUT /api/company, avec un autre changement valide dans la même requête (raison sociale) : rien
    // n'est écrit, pas même lui.
    const saisieRefusee = (corps, message, quoi) => refuse(() => enregistrer({ raisonSociale: `TEST Raison sociale refusée ${suffixe()}`, ...corps }), 400, message, quoi);
    // Garde-fou : refus en 409 au message exact qui nomme le type et l'année, sans rien écrire.
    const verrouille = (corps, champ, annee, quoi) => refuse(() => enregistrer(corps), 409, REFUS.inchangeable[champ](annee), quoi);
    // Changement admis : 200, et seules la société et le journal d'administration peuvent changer.
    const accepte = async (corps, quoi) => {
      const avant = await empreinte();
      const res = await enregistrer(corps);
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const changees = tablesChangees(avant, await empreinte());
      assert.ok(changees.every((t) => ['CompanySettings', 'JournalAdministration'].includes(t)), `${quoi} : tables écrites ${changees.join(', ')}`);
      return res.body;
    };
    // Écriture directe refusée par une contrainte de la base (23514), sous son nom ; rien n'est écrit.
    const refuseeParLaBase = async (sql, valeurs, contrainte, quoi) => {
      const avant = await empreinte();
      await assert.rejects(prisma.$executeRawUnsafe(sql, ...valeurs), (erreur) => {
        assert.match(String(erreur.message), /23514/, `${quoi} : ${erreur.message}`);
        assert.ok(String(erreur.message).includes(contrainte), `${quoi} : contrainte ${contrainte} attendue, obtenu ${erreur.message}`);
        return true;
      }, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
    };
    // Corps envoyé par l'écran Société (Societe.tsx : tous les champs, chaînes vides pour les textes non renseignés), relu de la
    // société enregistrée : un renvoi sans changement. Depuis le lot FE-2a-1, l'écran envoie le code pays seul (codePays), et
    // plus de `pays`, que le serveur refuse.
    const corpsEcran = async () => {
      const s = await ok(lire());
      const corps = {};
      for (const champ of ['raisonSociale', 'nomCommercial', 'siret', 'tvaIntra', 'adresse', 'codePostal', 'ville', 'telephone', 'email', 'siteWeb', 'prefixeFacture', 'prefixeAvoir', 'piedFacture']) corps[champ] = s[champ] ?? '';
      corps.codePays = s.codePays || 'FR';
      corps.couleurPrimaire = s.couleurPrimaire || '#1e3a8a';
      corps.couleurSecondaire = s.couleurSecondaire || '#f59e0b';
      Object.assign(corps, {
        siren: s.siren ?? '', categorieEntreprise: s.categorieEntreprise ?? null, dateObligation: null, optionDebits: s.optionDebits ?? null,
        adresseReceptionStatuts: s.adresseReceptionStatuts ?? '', adresseReceptionFactures: s.adresseReceptionFactures ?? '',
        moyenPaiementAttendu: s.moyenPaiementAttendu ?? null, iban: s.iban ?? '', bic: s.bic ?? '',
      });
      return corps;
    };

    // --- Pièces ---
    // Brouillon hors affaire daté du jour donné (JJ-MM-AAAA), émission, annulation (avoir total).
    const brouillon = (dateFr) => ok(appeler('post', '/factures', {
      clientId: client.id, dateEmission: dateFr, dateEcheance: dateFr, origine: 'HORS_AFFAIRE', motifHorsAffaire: `TEST FE-1b numérotation ${suffixe()}`,
      lignes: [{ designation: 'TEST FE-1b maintenance', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
    }), 201);
    const emettre = async (dateFr) => {
      const facture = await ok(appeler('post', `/factures/${(await brouillon(dateFr)).id}/emettre`, {}));
      assert.equal(facture.statut, 'EMISE', JSON.stringify(facture));
      return facture;
    };
    const annuler = async (factureId) => {
      const corps = await ok(appeler('post', `/factures/${factureId}/annuler`, {}));
      assert.ok(corps.avoir?.numero, JSON.stringify(corps));
      return corps.avoir;
    };
    const numero = (prefixe, annee, rangSequence) => `${prefixe}${annee}-${String(rangSequence).padStart(4, '0')}`;
    // Numéros de l'année, relus en base, par type de pièce.
    const numerosDeLAnnee = async (type, annee) => (await prisma.facture.findMany({ where: { type, annee, numero: { not: null } }, select: { numero: true }, orderBy: { numero: 'asc' } })).map((f) => f.numero);

    // --- Verrous (critère 6) ---
    // Processus serveur bloqués par le processus donné (pg_blocking_pids), attendus jusqu'à six secondes.
    const bloquesPar = async (pid) => {
      for (let tour = 0; tour < 300; tour += 1) {
        const lignes = await prisma.$queryRaw`SELECT pid FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
        if (lignes.length) return lignes.map((l) => l.pid);
        await new Promise((r) => setTimeout(r, 20));
      }
      return [];
    };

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
      // Identité exigée pour émettre (crée la ligne de la société), fuseau Europe/Paris, plan comptable, règles, TVA à 20 %,
      // mentions légales publiées : l'émission est possible.
      await ok(enregistrer({ ...IDENTITE, fuseauHoraire: 'Europe/Paris' }));
      const compte = (code, libelle, nature) => ok(appeler('post', '/comptabilite/comptes', { code, libelle, nature }), 201);
      const clients = await compte('411000', 'TEST Clients FE-1b', 'ACTIF');
      const prestations = await compte('706000', 'TEST Prestations FE-1b', 'PRODUIT');
      const articles = await compte('707000', 'TEST Articles FE-1b', 'PRODUIT');
      const tva20 = await compte('445710', 'TEST TVA 20 FE-1b', 'TVA');
      const motif = 'TEST paramétrage comptable du lot FE-1b';
      for (const [cle, donnees] of [['CLIENT', { compteId: clients.id }], ['VENTE_PRESTATION', { compteId: prestations.id }], ['VENTE_ARTICLE', { compteId: articles.id }], ['JOURNAL_VENTES', { journal: 'VE' }]]) {
        await ok(appeler('put', `/comptabilite/regles/${cle}`, { ...donnees, motif }));
      }
      await ok(appeler('put', '/comptabilite/tva/20', { compteId: tva20.id, motif }));
      const version = await ok(appeler('post', '/mentions-legales', { mentions: 'TEST mentions FE-1b', cgv: 'TEST CGV FE-1b', penalites: 'TEST pénalités FE-1b', escompte: 'TEST escompte FE-2c-1', indemniteForfaitaire: 'TEST indemnité FE-2c-1' }), 201);
      await ok(appeler('post', `/mentions-legales/${version.version}/publier`));
      for (const [cle, role, extra = {}] of AUTRES_COMPTES) {
        const s = suffixe();
        comptes[cle] = await prisma.user.create({ data: { email: `fe1b.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST FE-1b ${cle} ${s}`, role, ...extra } });
      }
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST FE-1b clé ${suffixe()}`, scopes: ['company:read'] }), 201);
      cleLecture = entete(cle.apiKey);
      for (let essai = 1; ; essai += 1) {
        const res = await appeler('post', '/clients', { raisonSociale: `TEST Client FE-1b ${suffixe()}`, siren: String(randomInt(100_000_000, 1_000_000_000)) });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await ok(appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST Facturation FE-1b', adresse: '20 rue de la Numérotation', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      // Aucune pièce numérotée au départ : la base est neuve.
      assert.equal(await prisma.facture.count({ where: { numero: { not: null } } }), 0);
    });

    after(async () => {
      mock.timers.reset();
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      for (const nom of NOMS_ENVIRONNEMENT) { if (environnementAvant[nom] === undefined) delete process.env[nom]; else process.env[nom] = environnementAvant[nom]; }
      if (baseCreee) await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`);
      await administrationPg.end().catch(() => {});
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Modèle de données (cadrage, « Modèle de données »)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage : « Une migration, sans colonne nouvelle : CHECK ("prefixeFacture" IS NULL OR "prefixeFacture" ~ '^[A-Z0-9-]{1,20}$'),
    // et de même pour prefixeAvoir ; CHECK (COALESCE("prefixeFacture",'F') <> COALESCE("prefixeAvoir",'A')) ». Écarte une colonne
    // ajoutée (séries, préfixe figé par année : Q3 réponse C, Q-20), une contrainte oubliée, une valeur par défaut posée sur les
    // préfixes (« Valeurs par défaut. F et A, comme aujourd'hui » : NULL vaut F ou A).
    test('la migration du lot n’ajoute aucune colonne et pose trois contraintes sous leur nom : le format de chaque préfixe et leurs valeurs effectives différentes', async () => {
      const [migration] = await prisma.$queryRaw`SELECT "migration_name", "finished_at", "rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name" = ${MIGRATION}`;
      assert.ok(migration, `migration ${MIGRATION} appliquée`);
      assert.ok(migration.finished_at && !migration.rolled_back_at, `migration ${MIGRATION} terminée`);
      const colonnes = await prisma.$queryRaw`SELECT column_name, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'CompanySettings'`;
      assert.deepEqual(colonnes.map((c) => c.column_name).sort(), [...COLONNES_SOCIETE].sort(), 'colonnes de CompanySettings inchangées');
      for (const nom of ['prefixeFacture', 'prefixeAvoir']) {
        const colonne = colonnes.find((c) => c.column_name === nom);
        assert.deepEqual([colonne.is_nullable, colonne.column_default], ['YES', null], `colonne ${nom} facultative, sans valeur par défaut`);
      }
      const contraintes = (await prisma.$queryRaw`SELECT conname FROM pg_constraint WHERE conrelid = '"CompanySettings"'::regclass AND contype = 'c' ORDER BY conname`).map((c) => c.conname);
      assert.deepEqual(contraintes, [...CONTRAINTES_FE1A, ...CONTRAINTES_FE2A1, ...CONTRAINTES_REGIME_TVA, ...CONTRAINTES_COULEURS_INTERFACE, ...Object.values(CONTRAINTES)].sort());
      // Aucune contrainte nouvelle ailleurs : ni sur les factures, ni sur les séquences (l'unicité « numéro, année, SIREN », CO-02,
      // relève de FE-2 ; l'index global Facture_numero_key reste).
      for (const table of ['Facture', 'SequenceFacture', 'SequenceAvoir']) {
        const noms = (await prisma.$queryRawUnsafe(`SELECT conname FROM pg_constraint WHERE conrelid = '"${table}"'::regclass AND conname ILIKE '%prefixe%'`)).map((c) => c.conname);
        assert.deepEqual(noms, [], `aucune contrainte de préfixe sur ${table}`);
      }
      const [index] = await prisma.$queryRaw`SELECT indexname FROM pg_indexes WHERE tablename = 'Facture' AND indexname = 'Facture_numero_key'`;
      assert.ok(index, 'index unique global des numéros conservé');
    });

    // Cadrage : CHECK (... "prefixeFacture" ~ '^[A-Z0-9-]{1,20}$'). Chaque refus écarte une lecture : vide admis ({0,20}),
    // minuscules admises (~* au lieu de ~), espace de bord admis (la normalisation est celle de l'API, pas de la base), espace
    // intérieur, souligné, point ou lettre accentuée admis (jeu de caractères plus large que A-Z 0-9 -), 21 caractères admis
    // ({1,21} ou longueur non bornée). Les témoins écartent une borne trop étroite ({1,19}) et un tiret refusé.
    test('la base refuse un préfixe vide, en minuscules, avec un espace, un caractère hors A-Z 0-9 - ou de 21 caractères, sous le nom de sa contrainte, et admet NULL et 20 caractères', async () => {
      await remettre();
      const refuses = ['', 'fa', ' FA', 'FA ', 'F A', 'F_A', 'F.A', 'FÉ'];
      for (const [champ, long] of [['prefixeFacture', P21], ['prefixeAvoir', A21]]) {
        const sql = `UPDATE "CompanySettings" SET "${champ}" = $1 WHERE "id" = 'singleton'`;
        for (const valeur of [...refuses, long]) await refuseeParLaBase(sql, [valeur], CONTRAINTES[champ], `${champ} ${JSON.stringify(valeur)} écrit en base`);
      }
      // Témoins admis : vingt caractères (lettres, chiffres, tiret), puis NULL.
      assert.equal(await prisma.$executeRawUnsafe(`UPDATE "CompanySettings" SET "prefixeFacture" = $1 WHERE "id" = 'singleton'`, P20), 1);
      assert.equal(await prisma.$executeRawUnsafe(`UPDATE "CompanySettings" SET "prefixeAvoir" = $1 WHERE "id" = 'singleton'`, A20), 1);
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: P20, prefixeAvoir: A20 });
      await remettre();
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: null, prefixeAvoir: null });
    });

    // Cadrage : CHECK (COALESCE("prefixeFacture",'F') <> COALESCE("prefixeAvoir",'A')). Écarte une comparaison des valeurs brutes
    // ("prefixeFacture" <> "prefixeAvoir" : NULL <> 'A' vaut NULL, et la contrainte laisserait passer 'A' face à un avoir vide),
    // et une valeur par défaut croisée. Les préfixes croisés A et F sont admis : leurs valeurs effectives diffèrent.
    test('la base refuse deux préfixes effectifs égaux, NULL valant F pour la facture et A pour l’avoir, et admet des préfixes croisés', async () => {
      await remettre();
      const sql = `UPDATE "CompanySettings" SET "prefixeFacture" = $1, "prefixeAvoir" = $2 WHERE "id" = 'singleton'`;
      for (const [facture, avoir] of [['A', null], [null, 'F'], ['XY', 'XY'], ['A', 'A'], ['F', 'F']]) {
        await refuseeParLaBase(sql, [facture, avoir], CONTRAINTES.differents, `facture ${facture}, avoir ${avoir}`);
      }
      for (const [facture, avoir] of [['A', 'F'], ['F', null], [null, 'A'], ['FA', 'AV'], [null, null]]) {
        assert.equal(await prisma.$executeRawUnsafe(sql, facture, avoir), 1, `facture ${facture}, avoir ${avoir} admis`);
      }
      await remettre();
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Saisie : règles 1 et 2, critère 1
    // ------------------------------------------------------------------------------------------------------------------

    // Règle 1 : « majuscules, espaces de bord retirés [...]. Vide → null, soit F ou A, comme aujourd'hui. » Écarte une saisie
    // enregistrée telle quelle (minuscules, espaces), une chaîne vide gardée au lieu de null.
    test('la saisie d’un préfixe est normalisée : espaces de bord retirés, majuscules ; une saisie vide ou blanche est enregistrée vide', async () => {
      await remettre();
      const corps = await accepte({ prefixeFacture: '  fa-2026 ', prefixeAvoir: ' Av ' }, 'saisie mise en forme');
      assert.deepEqual([corps.prefixeFacture, corps.prefixeAvoir], ['FA-2026', 'AV']);
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: 'FA-2026', prefixeAvoir: 'AV' });
      assert.deepEqual([(await ok(lire())).prefixeFacture, (await ok(lire(par('CT')))).prefixeAvoir], ['FA-2026', 'AV'], 'relecture');
      await accepte({ prefixeFacture: '', prefixeAvoir: '   ' }, 'saisie vide');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: null, prefixeAvoir: null });
      // Choix de mise en œuvre du lot (à confirmer) : null est admis pour un préfixe et vaut vide, alors que les autres champs
      // texte de la société le refusent (l'écran envoie des chaînes vides).
      await accepte({ prefixeFacture: 'FN', prefixeAvoir: 'AN' }, 'préfixes posés');
      await accepte({ prefixeFacture: null, prefixeAvoir: null }, 'préfixes à null');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: null, prefixeAvoir: null });
    });

    // Règle 2 et critère 1 : « Longueur ≤ 20 » ; « Un préfixe de 21 caractères est refusé avec un message clair » ; message du
    // cadrage : « Préfixe de facture trop long : 20 caractères au plus. » Écarte une borne à 19 ou à 21, une longueur mesurée sur la
    // saisie brute (vingt caractères entourés d'espaces, admis), un refus muet ou tronqué en silence.
    test('un préfixe de 20 caractères est admis, même entouré d’espaces ; un préfixe de 21 caractères est refusé en 400 avec un message clair, sans rien écrire', async () => {
      await remettre();
      await accepte({ prefixeFacture: P20, prefixeAvoir: A20 }, 'vingt caractères');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: P20, prefixeAvoir: A20 });
      await remettre();
      await accepte({ prefixeFacture: `   ${P20.toLowerCase()}  `, prefixeAvoir: `\t${A20} ` }, 'vingt caractères entourés d’espaces');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: P20, prefixeAvoir: A20 });
      await remettre();
      await saisieRefusee({ prefixeFacture: P21 }, REFUS.tropLong.prefixeFacture, 'facture de 21 caractères');
      await saisieRefusee({ prefixeFacture: ` ${P21.toLowerCase()} ` }, REFUS.tropLong.prefixeFacture, 'facture de 21 caractères en minuscules, entourés d’espaces');
      await saisieRefusee({ prefixeAvoir: A21 }, REFUS.tropLong.prefixeAvoir, 'avoir de 21 caractères');
      await saisieRefusee({ prefixeFacture: 'F'.repeat(2001) }, REFUS.tropLong.prefixeFacture, 'facture de 2 001 caractères');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: null, prefixeAvoir: null });
    });

    // Règle 1 : « Un caractère hors A-Z 0-9 - est refusé, et non retiré en silence. » Écarte le nettoyage de l'émission appliqué à
    // la saisie (F_A deviendrait FA), une lettre accentuée admise, un espace intérieur retiré, une mise en majuscules avant le
    // contrôle qui changerait « ß » en « SS » ou « ı » en « I », un chiffre ou une lettre pleine chasse admis. Un préfixe qui n'est
    // pas un texte est refusé aussi, en nommant le champ.
    test('un caractère hors A-Z 0-9 - est refusé en 400 avec un message qui nomme le préfixe, plutôt que retiré en silence, sans rien écrire', async () => {
      await remettre();
      const refuses = ['F A', 'F_A', 'F/A', 'F.A', 'FÉ', 'fé', 'F#', 'F+1', 'F€', 'F\tA', 'ß', 'ı', 'Ｆ', '٣'];
      for (const champ of ['prefixeFacture', 'prefixeAvoir']) {
        for (const valeur of refuses) await saisieRefusee({ [champ]: valeur }, REFUS.invalide[champ], `${champ} ${JSON.stringify(valeur)}`);
        for (const valeur of [42, true, { valeur: 'FA' }, ['FA']]) {
          await saisieRefusee({ [champ]: valeur }, champ === 'prefixeFacture' ? /Préfixe de facture/ : /Préfixe d’avoir/, `${champ} ${JSON.stringify(valeur)}`);
        }
      }
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: null, prefixeAvoir: null });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Préfixes différents : règle 3, critère 2
    // ------------------------------------------------------------------------------------------------------------------

    // Règle 3 : « Préfixes différents, comparés sur leurs valeurs effectives (null → F ou A) » ; critère 2 : « refusé, y compris
    // prefixeFacture: 'A' avec un préfixe d'avoir vide » ; message du cadrage. Chaque refus écarte une lecture : comparaison des
    // valeurs brutes ('A' face à null) ; comparaison limitée aux préfixes envoyés ensemble (un préfixe seul face à la ligne
    // enregistrée buterait sur la contrainte en base : 500 au lieu de 400) ; comparaison avant la mise en majuscules ('a' face à
    // A). Les témoins écartent une comparaison de chaque préfixe envoyé à l'ancienne valeur de l'autre (préfixes croisés envoyés
    // ensemble) et un refus des valeurs par défaut croisées (A pour les factures et F pour les avoirs, effectifs différents).
    test('deux préfixes effectifs égaux sont refusés en 400, y compris un préfixe de facture « A » avec un préfixe d’avoir vide, sans rien écrire ; la comparaison porte sur l’état final', async () => {
      await remettre();
      for (const [corps, quoi] of [
        [{ prefixeFacture: 'A', prefixeAvoir: '' }, 'facture A, avoir vide (critère 2)'],
        [{ prefixeFacture: 'A' }, 'facture A seule, avoir vide en base'],
        [{ prefixeFacture: ' a ' }, 'facture « a » seule, mise en majuscules avant la comparaison'],
        [{ prefixeAvoir: 'F' }, 'avoir F seul, facture vide en base'],
        [{ prefixeAvoir: 'f', prefixeFacture: '   ' }, 'avoir « f », facture blanche'],
        [{ prefixeFacture: 'XY', prefixeAvoir: 'xy' }, 'XY et xy'],
      ]) await saisieRefusee(corps, REFUS.identiques, quoi);
      await remettre({ prefixeFacture: 'FA', prefixeAvoir: 'AV' });
      await saisieRefusee({ prefixeFacture: 'AV' }, REFUS.identiques, 'facture AV seule, avoir AV en base');
      await saisieRefusee({ prefixeAvoir: 'fa' }, REFUS.identiques, 'avoir « fa » seul, facture FA en base');
      await saisieRefusee({ prefixeFacture: 'A', prefixeAvoir: '' }, REFUS.identiques, 'facture A, avoir vidé');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: 'FA', prefixeAvoir: 'AV' });
      // Témoins : préfixes croisés envoyés ensemble, puis valeurs par défaut croisées, puis retour aux valeurs par défaut.
      await accepte({ prefixeFacture: 'AV', prefixeAvoir: 'FA' }, 'préfixes croisés');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: 'AV', prefixeAvoir: 'FA' });
      await accepte({ prefixeFacture: 'A', prefixeAvoir: 'F' }, 'A pour les factures, F pour les avoirs');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: 'A', prefixeAvoir: 'F' });
      await accepte({ prefixeFacture: '', prefixeAvoir: '' }, 'retour aux valeurs par défaut');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: null, prefixeAvoir: null });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Journal et renvoi identique : critères 4 et 5
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 5 : « Un changement accepté est journalisé » (journalisation : « Celle de PUT /api/company. Un refus n'écrit rien. ») ;
    // critère 4 : « Un renvoi sans changement est accepté » ; règle 4 : « Un renvoi de la même valeur effective par l'écran est
    // accepté (Societe.tsx:99) ». Écarte une entrée qui garderait la saisie brute au lieu de la valeur normalisée, une entrée écrite
    // pour un renvoi identique ou seulement mis en forme, un champ inchangé inscrit au journal.
    test('un changement de préfixe accepté crée une entrée SOCIETE/MODIFICATION avec l’avant et l’après normalisés ; un renvoi identique ou seulement mis en forme n’en crée aucune', async () => {
      await remettre();
      const premier = await entreesDe(() => enregistrer({ prefixeFacture: ' fa ', prefixeAvoir: 'av' }));
      assert.equal(premier.res.status, 200, JSON.stringify(premier.res.body));
      assert.equal(premier.entrees.length, 1, 'une seule entrée');
      const [entree] = premier.entrees;
      assert.deepEqual([entree.domaine, entree.type, entree.action, entree.auteurId, entree.auteurSuperAdmin], ['REGLAGES', 'SOCIETE', 'MODIFICATION', secours.id, true]);
      assert.deepEqual([entree.avant, entree.apres], [{ prefixeFacture: null, prefixeAvoir: null }, { prefixeFacture: 'FA', prefixeAvoir: 'AV' }]);
      for (const [corps, quoi] of [
        [{ prefixeFacture: 'FA', prefixeAvoir: 'AV' }, 'renvoi identique'],
        [{ prefixeFacture: ' fa ', prefixeAvoir: 'Av ' }, 'renvoi mis en forme'],
        [await corpsEcran(), 'renvoi de tout l’écran Société'],
      ]) {
        const renvoi = await entreesDe(() => enregistrer(corps));
        assert.deepEqual([renvoi.res.status, renvoi.entrees.length], [200, 0], quoi);
      }
      const seul = await entreesDe(() => enregistrer({ prefixeFacture: 'FB', prefixeAvoir: 'AV' }));
      assert.deepEqual([seul.res.status, seul.entrees.length, seul.entrees[0]?.avant, seul.entrees[0]?.apres], [200, 1, { prefixeFacture: 'FA' }, { prefixeFacture: 'FB' }]);
      const vide = await entreesDe(() => enregistrer({ prefixeAvoir: '' }));
      assert.deepEqual([vide.res.status, vide.entrees.length, vide.entrees[0]?.avant, vide.entrees[0]?.apres], [200, 1, { prefixeAvoir: 'AV' }, { prefixeAvoir: null }]);
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: 'FB', prefixeAvoir: null });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits : PUT /api/company, super administrateur seul (cadrage, « Routes et droits » : inchangé)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage : « PUT /api/company, SUPERADMIN seul, inchangé » (fiche, ligne 456). Écarte un préfixe modifiable par
    // l'administration ou la direction, une écriture par clé d'intégration (route de session ; aucune route /api/v1 d'écriture).
    test('seul le super administrateur change un préfixe : 403 pour l’administrateur, le directeur et chacun des autres comptes, 401 sans session ou par une clé, sans rien écrire', async () => {
      await remettre();
      for (const [cle] of AUTRES_COMPTES) {
        await refuse(() => enregistrer({ prefixeFacture: 'FX', prefixeAvoir: 'AX' }, par(cle)), 403, REFUS.ecriture, `préfixes changés par ${cle}`);
      }
      await refuse(() => enregistrer({ prefixeFacture: 'FX' }, null), 401, 'Authentification requise', 'préfixe changé sans session');
      await refuse(() => enregistrer({ prefixeFacture: 'FX' }, cleLecture), 401, 'Session expirée ou invalide', 'préfixe changé par une clé company:read');
      await refuse(() => request(app).put('/api/v1/company').set(cleLecture).send({ prefixeFacture: 'FX' }), 404, undefined, 'PUT /api/v1/company');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: null, prefixeAvoir: null });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Garde-fou : règle 4, critères 3 et 4 (horloge figée, années passées et vierges)
    // ------------------------------------------------------------------------------------------------------------------

    // Lecture retenue par le code (prefixesNumerotation.ts, anneeNumeroteeDepuis : « la séquence de cette année déjà entamée
    // (SequenceFacture ou SequenceAvoir, dernierNumero > 0) », choix par défaut, à confirmer) : la séquence est ce que le
    // garde-fou protège, même si sa pièce avait disparu. Écarte un garde-fou qui ne lirait que les pièces, et une séquence à zéro
    // prise pour entamée. Année R-8, avant toute pièce ; les séquences posées sont retirées à la fin.
    test('choix par défaut du code, à confirmer : une séquence de l’année déjà entamée verrouille le préfixe de son type, même sans pièce ; une séquence à zéro ne verrouille rien', async () => {
      const annee = R - 8;
      await remettre();
      await sousHorloge(`${annee}-06-01T10:00:00.000Z`, async () => {
        try {
          await prisma.$executeRaw`INSERT INTO "SequenceFacture" ("annee", "dernierNumero") VALUES (${annee}, 3)`;
          await verrouille({ prefixeFacture: 'SQ' }, 'prefixeFacture', annee, 'séquence de factures entamée');
          await accepte({ prefixeAvoir: 'SV' }, 'aucune séquence d’avoirs');
          await prisma.$executeRaw`INSERT INTO "SequenceAvoir" ("annee", "dernierNumero") VALUES (${annee}, 1)`;
          await verrouille({ prefixeAvoir: 'SW' }, 'prefixeAvoir', annee, 'séquence d’avoirs entamée');
          await prisma.$executeRaw`UPDATE "SequenceFacture" SET "dernierNumero" = 0 WHERE "annee" = ${annee}`;
          await accepte({ prefixeFacture: 'SQ' }, 'séquence de factures à zéro');
          assert.deepEqual(await prefixesEnBase(), { prefixeFacture: 'SQ', prefixeAvoir: 'SV' });
          // Une séquence entamée d'une année postérieure verrouille aussi, et le refus nomme son année.
          await prisma.$executeRaw`INSERT INTO "SequenceFacture" ("annee", "dernierNumero") VALUES (${annee + 1}, 1)`;
          await verrouille({ prefixeFacture: 'SR' }, 'prefixeFacture', annee + 1, 'séquence de factures entamée l’année suivante');
        } finally {
          await prisma.$executeRaw`DELETE FROM "SequenceFacture" WHERE "annee" IN (${annee}, ${annee + 1})`;
          await prisma.$executeRaw`DELETE FROM "SequenceAvoir" WHERE "annee" = ${annee}`;
        }
      });
      await remettre();
    });

    // Critère 3 : « Après une facture numérotée dans l'année, le préfixe de facture ne change plus. Le préfixe d'avoir change encore
    // tant qu'aucun avoir n'est numéroté. » Règle 4 : refus en 409 « dès qu'une pièce de ce type porte un numéro dans l'année civile
    // en cours » ; « Un renvoi de la même valeur effective par l'écran est accepté » ; critère 4. Message du cadrage. Chaque étape
    // écarte une lecture :
    //  - brouillon de l'année (non numéroté) : il ne verrouille rien (garde-fou qui compterait toute facture de l'année) ;
    //  - facture émise : le préfixe de facture est refusé en 409, même accompagné d'un autre changement, qui n'est pas écrit ;
    //  - préfixe vide en base renvoyé « F », « f » ou vide : admis (comparaison des valeurs brutes, null contre « F ») ;
    //  - ordre des contrôles : une saisie invalide reste un refus de saisie (400), même sur un préfixe verrouillé ;
    //  - préfixe d'avoir changé après la facture : admis (garde-fou sans filtre de type) ;
    //  - administrateur : 403, et non 409 (les droits passent avant le garde-fou) ;
    //  - avoir numéroté : le préfixe d'avoir est refusé à son tour, vidé aussi (vider le préfixe change sa valeur effective, de
    //    AW à A) ; renvoyé en minuscules, admis.
    // Année R-7, horloge au 10-03 à 11 h à Paris.
    test('par type : une facture numérotée dans l’année verrouille le préfixe de facture, pas celui d’avoir tant qu’aucun avoir n’est numéroté ; un brouillon ne verrouille rien ; un renvoi de la même valeur effective est admis', async () => {
      const annee = R - 7;
      await remettre();
      await sousHorloge(`${annee}-03-10T10:00:00.000Z`, async () => {
        const jour = `10-03-${annee}`;
        const projet = await brouillon(jour);
        await accepte({ prefixeFacture: 'FA' }, 'brouillon de l’année, non numéroté');
        await accepte({ prefixeFacture: '' }, 'retour au préfixe par défaut, brouillon de l’année');
        const facture = await ok(appeler('post', `/factures/${projet.id}/emettre`, {}));
        assert.deepEqual([facture.statut, facture.numero, facture.annee], ['EMISE', numero('F', annee, 1), annee]);

        await verrouille({ prefixeFacture: 'FA' }, 'prefixeFacture', annee, 'préfixe de facture changé après une facture');
        await verrouille({ prefixeFacture: 'FA', telephone: '02 31 20 20 20' }, 'prefixeFacture', annee, 'préfixe de facture changé avec le téléphone');
        await verrouille({ prefixeFacture: 'G', prefixeAvoir: 'AW' }, 'prefixeFacture', annee, 'préfixe de facture changé avec celui d’avoir');
        assert.equal((await societeEnBase()).telephone, null, 'le téléphone envoyé avec le préfixe refusé n’est pas écrit');
        // Choix de mise en œuvre du lot (à confirmer) : le renvoi de la même valeur effective est admis sans lecture des pièces ;
        // il peut changer la valeur enregistrée (null → « F », puis « F » → null), et ce changement est journalisé.
        for (const [valeur, enBase, journal] of [
          ['F', 'F', { avant: { prefixeFacture: null }, apres: { prefixeFacture: 'F' } }],
          [' f ', 'F', null],
          ['', null, { avant: { prefixeFacture: 'F' }, apres: { prefixeFacture: null } }],
        ]) {
          const renvoi = await entreesDe(() => accepte({ prefixeFacture: valeur }, `préfixe de valeur effective F renvoyé ${JSON.stringify(valeur)}`));
          assert.equal((await prefixesEnBase()).prefixeFacture, enBase, `valeur enregistrée après ${JSON.stringify(valeur)}`);
          assert.deepEqual(renvoi.entrees.map((e) => ({ avant: e.avant, apres: e.apres })), journal ? [journal] : [], `journal après ${JSON.stringify(valeur)}`);
        }
        // Ordre des contrôles (choix de mise en œuvre du lot) : forme (400), puis SIRET et SIREN (400), puis différence des
        // préfixes (400), puis garde-fou (409). Chaque requête change aussi le préfixe verrouillé : le garde-fou ne passe qu'en
        // dernier. Écarte un garde-fou lu avant la saisie, qui répondrait 409 à une saisie invalide.
        for (const [corps, message, quoi] of [
          [{ prefixeFacture: 'F_A' }, REFUS.invalide.prefixeFacture, 'caractère refusé, préfixe verrouillé'],
          [{ prefixeFacture: P21 }, REFUS.tropLong.prefixeFacture, '21 caractères, préfixe verrouillé'],
          [{ prefixeFacture: 'F_A', siren: '912912912' }, REFUS.invalide.prefixeFacture, 'caractère refusé et SIREN contraire au SIRET'],
          [{ prefixeFacture: 'FA', siren: '912912912' }, REFUS.siretSiren, 'SIREN contraire au SIRET, préfixe verrouillé'],
          [{ prefixeFacture: 'A', siren: '912912912' }, REFUS.siretSiren, 'SIREN contraire au SIRET, préfixes identiques'],
          [{ prefixeFacture: 'A' }, REFUS.identiques, 'préfixes identiques, préfixe verrouillé'],
        ]) await refuse(() => enregistrer(corps), 400, message, quoi);

        const avoirLibre = await entreesDe(() => enregistrer({ prefixeAvoir: 'aw' }));
        assert.equal(avoirLibre.res.status, 200, JSON.stringify(avoirLibre.res.body));
        assert.deepEqual([avoirLibre.entrees.length, avoirLibre.entrees[0]?.avant, avoirLibre.entrees[0]?.apres], [1, { prefixeAvoir: null }, { prefixeAvoir: 'AW' }]);
        await refuse(() => enregistrer({ prefixeFacture: 'FA' }, par('AD')), 403, REFUS.ecriture, 'préfixe de facture changé par l’administrateur');
        const ecran = await entreesDe(async () => enregistrer(await corpsEcran()));
        assert.deepEqual([ecran.res.status, ecran.entrees.length], [200, 0], 'renvoi de tout l’écran Société');

        const avoir = await annuler(facture.id);
        assert.deepEqual([avoir.numero, avoir.annee], [numero('AW', annee, 1), annee]);
        await verrouille({ prefixeAvoir: 'AX' }, 'prefixeAvoir', annee, 'préfixe d’avoir changé après un avoir');
        await verrouille({ prefixeAvoir: '' }, 'prefixeAvoir', annee, 'préfixe d’avoir vidé après un avoir');
        const renvoi = await entreesDe(() => enregistrer({ prefixeAvoir: ' aw ' }));
        assert.deepEqual([renvoi.res.status, renvoi.entrees.length], [200, 0], 'préfixe d’avoir renvoyé en minuscules');
        await verrouille({ prefixeFacture: 'FA' }, 'prefixeFacture', annee, 'préfixe de facture toujours verrouillé');
        assert.deepEqual(await numerosDeLAnnee('FACTURE', annee), [numero('F', annee, 1)]);
        assert.deepEqual(await numerosDeLAnnee('AVOIR', annee), [numero('AW', annee, 1)]);
      });
    });

    // Règle 4 : « dans l'année civile en cours » ; consigne : « une pièce de l'année précédente ne bloque pas ». La facture du 31-12
    // (numérotée le 31-12, son numéro porte l'année R-7 : les deux lectures de « numérotée dans l'année » concordent) ne verrouille
    // pas le préfixe de facture de R-6 ; l'avoir du 05-01-(R-6) verrouille le seul préfixe d'avoir. Écarte un garde-fou sans filtre
    // d'année (toute facture numérotée verrouille à jamais) et sans filtre de type (l'avoir verrouillerait le préfixe de facture).
    // Le préfixe de facture de vingt caractères est celui des numéros de R-6 (test suivant).
    test('par année civile : une facture de l’année précédente ne verrouille pas le préfixe de facture ; un avoir de l’année verrouille le seul préfixe d’avoir', async () => {
      const annee = R - 7;
      await remettre({ prefixeAvoir: 'AW' });
      const facture = await sousHorloge(`${annee}-12-31T10:00:00.000Z`, () => emettre(`31-12-${annee}`));
      assert.equal(facture.numero.slice(0, 5), `F${annee}`);
      await sousHorloge(`${annee + 1}-01-05T10:00:00.000Z`, async () => {
        const avoir = await annuler(facture.id);
        assert.deepEqual([avoir.numero, avoir.annee], [numero('AW', annee + 1, 1), annee + 1]);
        await verrouille({ prefixeAvoir: 'AZ' }, 'prefixeAvoir', annee + 1, 'préfixe d’avoir changé après un avoir de l’année');
        await accepte({ prefixeFacture: P20 }, 'préfixe de facture changé : facture de l’année précédente, avoir de l’année');
        assert.deepEqual(await prefixesEnBase(), { prefixeFacture: P20, prefixeAvoir: 'AW' });
      });
    });

    // Règle 4 : « au fuseau de la société ». Le 31-12 à 23 h 30 UTC, il est 0 h 30 le 1er janvier à Paris : l'année en cours y est
    // R-5, sans facture, et le préfixe change ; une année lue en UTC (R-6, où une facture est numérotée) le refuserait. Le 1er
    // janvier à 5 h UTC, il est 19 h le 31 décembre à Tahiti (UTC−10) : l'année en cours y est R-6, et le préfixe est refusé ;
    // une année lue en UTC (R-5) l'admettrait. Le témoin de 11 h UTC (1 h le 1er janvier à Tahiti) l'admet. Les deux sens écartent
    // aussi le fuseau de la machine qui exécute le serveur. Règle 2 : le numéro d'un préfixe de vingt caractères en compte 29
    // (20 + 4 + 1 + 4), sans troncature par l'émission (calcul inchangé).
    test('au fuseau de la société : à 0 h 30 le 1er janvier à Paris (23 h 30 UTC la veille), le préfixe de facture change ; à 19 h le 31 décembre à Tahiti (5 h UTC le 1er janvier), il reste verrouillé', async () => {
      const annee = R - 6;
      await remettre({ prefixeFacture: P20, prefixeAvoir: 'AW', fuseauHoraire: 'Europe/Paris' });
      const facture = await sousHorloge(`${annee}-12-31T12:00:00.000Z`, () => emettre(`31-12-${annee}`));
      assert.deepEqual([facture.numero, facture.numero.length], [numero(P20, annee, 1), 29]);
      await sousHorloge(`${annee}-12-31T23:30:00.000Z`, async () => {
        await accepte({ prefixeFacture: 'FD' }, 'Paris, 0 h 30 le 1er janvier');
        await accepte({ prefixeAvoir: 'AY' }, 'Paris, 0 h 30 le 1er janvier, avoir de l’année précédente');
        await accepte({ fuseauHoraire: 'Pacific/Tahiti' }, 'fuseau de Tahiti');
      });
      await sousHorloge(`${annee + 1}-01-01T05:00:00.000Z`, async () => {
        await verrouille({ prefixeFacture: 'FE' }, 'prefixeFacture', annee, 'Tahiti, 19 h le 31 décembre');
      });
      await sousHorloge(`${annee + 1}-01-01T11:00:00.000Z`, async () => {
        await accepte({ prefixeFacture: 'FE' }, 'Tahiti, 1 h le 1er janvier');
        await accepte({ fuseauHoraire: 'Europe/Paris' }, 'fuseau de Paris');
      });
      assert.deepEqual({ ...(await prefixesEnBase()), fuseauHoraire: (await societeEnBase()).fuseauHoraire }, { prefixeFacture: 'FE', prefixeAvoir: 'AY', fuseauHoraire: 'Europe/Paris' });
    });

    // Lectures retenues par le code, au-delà du cadrage (prefixesNumerotation.ts ; choix par défaut, à confirmer) :
    //  - « Une année postérieure compte aussi : une séquence déjà ouverte ne doit pas changer de préfixe, quel que soit le fuseau qui
    //    l'a datée » : une facture du 1er janvier R-4, numérotée à Paris, verrouille encore le préfixe quand la société passe à
    //    Tahiti, où l'on est le 31 décembre R-5 ; le refus nomme l'année de cette facture (R-4). Écarte un garde-fou limité à
    //    l'année en cours (R-5, sans facture : admis) ;
    //  - « Année civile en cours au fuseau de la société : celui qu'elle a enregistré et, si la même requête le change, le nouveau ;
    //    la plus ancienne des deux années est retenue » : à 23 h 30 UTC le 31 décembre R-4, Paris est en R-3 (sans facture) et
    //    Tahiti en R-4 (une facture). Écarte le seul fuseau enregistré (Paris enregistré, Tahiti envoyé : admis) et le seul fuseau
    //    envoyé (Tahiti enregistré, Paris envoyé : admis). Le témoin, sans fuseau envoyé, à Paris, l'admet.
    test('choix par défaut du code, à confirmer : une facture d’une année postérieure verrouille aussi ; un fuseau changé dans la même requête fait retenir la plus ancienne des deux années', async () => {
      await remettre({ prefixeFacture: 'FE', fuseauHoraire: 'Europe/Paris' });
      const posterieure = R - 4;
      await sousHorloge(`${posterieure - 1}-12-31T23:30:00.000Z`, async () => {
        const facture = await emettre(`01-01-${posterieure}`);
        assert.equal(facture.numero, numero('FE', posterieure, 1));
        await accepte({ fuseauHoraire: 'Pacific/Tahiti' }, 'fuseau de Tahiti');
        // Le message nomme l'année de la pièce qui verrouille (R-4), et non l'année en cours à Tahiti (R-5).
        await verrouille({ prefixeFacture: 'FF' }, 'prefixeFacture', posterieure, 'Tahiti au 31 décembre, facture du 1er janvier');
        // La pièce verrouille à elle seule, même si sa séquence avait été remise à zéro (écriture directe, rétablie aussitôt).
        try {
          await prisma.$executeRaw`UPDATE "SequenceFacture" SET "dernierNumero" = 0 WHERE "annee" = ${posterieure}`;
          await verrouille({ prefixeFacture: 'FF' }, 'prefixeFacture', posterieure, 'facture du 1er janvier, séquence remise à zéro');
        } finally {
          await prisma.$executeRaw`UPDATE "SequenceFacture" SET "dernierNumero" = 1 WHERE "annee" = ${posterieure}`;
        }
        await accepte({ fuseauHoraire: 'Europe/Paris' }, 'fuseau de Paris');
      });
      await sousHorloge(`${posterieure}-12-31T23:30:00.000Z`, async () => {
        await verrouille({ fuseauHoraire: 'Pacific/Tahiti', prefixeFacture: 'FG' }, 'prefixeFacture', posterieure, 'Paris enregistré, Tahiti envoyé');
        assert.equal((await societeEnBase()).fuseauHoraire, 'Europe/Paris', 'le fuseau envoyé avec le préfixe refusé n’est pas écrit');
        await accepte({ fuseauHoraire: 'Pacific/Tahiti' }, 'fuseau de Tahiti');
        await verrouille({ fuseauHoraire: 'Europe/Paris', prefixeFacture: 'FG' }, 'prefixeFacture', posterieure, 'Tahiti enregistré, Paris envoyé');
        await accepte({ fuseauHoraire: 'Europe/Paris' }, 'fuseau de Paris');
        await accepte({ prefixeFacture: 'FG' }, 'Paris au 1er janvier, sans fuseau envoyé');
      });
      assert.deepEqual({ ...(await prefixesEnBase()), fuseauHoraire: (await societeEnBase()).fuseauHoraire }, { prefixeFacture: 'FG', prefixeAvoir: null, fuseauHoraire: 'Europe/Paris' });
    });

    // Question Q3 de FE-1 : réponse A de Nelson du 13-12-2026 (« Garde-fou à la lettre, plus un refus à l'émission quand le préfixe
    // diffère de celui des pièces déjà numérotées dans l'année de la facture » ; cadrage FE-2d-2 v2, § 2.2 et critère 2), qui
    // remplace la réponse B livrée par FE-1b (« Une facture datée de décembre prend ensuite la séquence de l'année précédente, avec
    // le nouveau préfixe ») ; sous-question, une pièce compte pour l'année de son numéro (A, appliquée sans réponse, choix par
    // défaut, à confirmer). En janvier R-2, aucune facture n'est numérotée dans l'année : le préfixe de facture change (garde-fou à
    // la lettre, inchangé). Un brouillon daté du 31-12-(R-3) est ensuite émis le 05-01-(R-2). Chaque étape écarte une lecture :
    //  - réponse B (émission sous le nouveau préfixe, deux préfixes dans l'année de la date) : refus en 409 au message exact, sans
    //    rien écrire (ni numéro, ni séquence, ni journal) ;
    //  - préfixe de l'année de la facture rétabli (admis : R-2 reste sans facture) : la facture est émise et continue la séquence
    //    de R-3, année de sa date, et non celle de l'année du jour ;
    //  - « numérotée dans l'année en cours » lu au jour de l'émission (emisLe) au lieu de l'année du numéro : la facture émise le
    //    05-01-(R-2) ne verrouille pas le préfixe de R-2, qui change encore.
    // Le même brouillon redaté de l'année en cours, émis sous le nouveau préfixe, est prouvé par identite-fe2d2.test.mjs : ici,
    // R-2 doit rester sans facture pour les tests de concurrence qui suivent. Années R-3 et R-2 : aucune facture n'y est numérotée
    // avant ce test, et la facture du 31-12-(R-3) précède celles du 15-06-(R-2) (chronologie).
    test('Q3 A : une facture datée de décembre et émise en janvier, après un changement de préfixe, est refusée en 409 sans rien écrire ; le préfixe de son année rétabli, elle prend la séquence de l’année de sa date et ne verrouille pas le préfixe de l’année en cours', async () => {
      const decembre = R - 3;
      const janvier = R - 2;
      await remettre({ prefixeFacture: 'QA', fuseauHoraire: 'Europe/Paris' });
      const premiere = await sousHorloge(`${decembre}-12-15T10:00:00.000Z`, () => emettre(`15-12-${decembre}`));
      assert.deepEqual([premiere.numero, premiere.annee], [numero('QA', decembre, 1), decembre]);
      const projet = await sousHorloge(`${decembre}-12-31T10:00:00.000Z`, () => brouillon(`31-12-${decembre}`));
      await sousHorloge(`${janvier}-01-05T10:00:00.000Z`, async () => {
        await accepte({ prefixeFacture: 'QB' }, 'janvier, aucune facture numérotée dans l’année');
        await refuse(() => appeler('post', `/factures/${projet.id}/emettre`, {}), 409, REFUS.numerotation(decembre, 'QA', 'QB'), 'Q3 A : brouillon de décembre sous le nouveau préfixe');
        assert.deepEqual(await numerosDeLAnnee('FACTURE', decembre), [numero('QA', decembre, 1)], 'aucun numéro consommé');
        await accepte({ prefixeFacture: 'QA' }, 'janvier, préfixe de l’année de la facture rétabli');
        const emise = await ok(appeler('post', `/factures/${projet.id}/emettre`, {}));
        assert.deepEqual([emise.statut, emise.numero, emise.annee], ['EMISE', numero('QA', decembre, 2), decembre]);
        const { emisLe } = await prisma.facture.findUniqueOrThrow({ where: { id: projet.id }, select: { emisLe: true } });
        assert.equal(emisLe?.toISOString(), `${janvier}-01-05T10:00:00.000Z`, 'la facture de décembre est numérotée en janvier');
        assert.deepEqual(await numerosDeLAnnee('FACTURE', decembre), [numero('QA', decembre, 1), numero('QA', decembre, 2)], 'Q3 A : l’année de la date garde un seul préfixe');
        assert.deepEqual(await numerosDeLAnnee('FACTURE', janvier), [], 'aucune facture numérotée dans la séquence de l’année en cours');
        await accepte({ prefixeFacture: 'QC' }, 'facture de décembre émise en janvier : le préfixe de l’année en cours change encore');
        assert.equal((await prefixesEnBase()).prefixeFacture, 'QC');
      });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Concurrence : critère 6
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 6 : « Une émission et un changement de préfixe concurrents ne donnent jamais deux préfixes dans une même année. »
    // Règle 4 : « dans la transaction de PUT /api/company, sous le FOR UPDATE existant » ; « L'émission lit le préfixe après le FOR
    // SHARE de figerIdentiteEmetteur : les deux opérations sont sérialisées ». Ordre forcé : une transaction de test insère, sans
    // valider, la séquence de l'année ; l'émission prend son FOR SHARE sur la société puis attend cette séquence ; le changement de
    // préfixe attend le FOR SHARE de l'émission (chaque attente constatée par pg_blocking_pids) ; la transaction de test est
    // annulée. L'émission numérote sous l'ancien préfixe, puis le changement, qui relit les pièces sous son verrou, est refusé.
    // Écarte un garde-fou lu avant le verrou (il ne verrait aucune facture, changerait le préfixe, et la facture suivante de
    // l'année en porterait un autre). Année R-2, horloge au 15-06.
    test('émission puis changement de préfixe concurrents : l’émission tient la société, le changement l’attend puis est refusé, et l’année garde un seul préfixe', async () => {
      const annee = R - 2;
      await remettre({ prefixeFacture: 'CA' });
      await sousHorloge(`${annee}-06-15T10:00:00.000Z`, async () => {
        const projet = await brouillon(`15-06-${annee}`);
        let emission; let changement;
        const annulee = new Error('transaction de test annulée');
        await assert.rejects(prisma.$transaction(async (tx) => {
          const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
          await tx.$executeRaw`INSERT INTO "SequenceFacture" ("annee", "dernierNumero") VALUES (${annee}, 0)`;
          emission = appeler('post', `/factures/${projet.id}/emettre`, {}).then((r) => r);
          const [pidEmission] = await bloquesPar(pid);
          assert.ok(pidEmission, 'l’émission attend la séquence de l’année');
          // SELECT … FOR SHARE prend le verrou RowShareLock sur la table (une simple lecture ne prend que AccessShareLock).
          const [{ partage }] = await prisma.$queryRaw`SELECT count(*)::int AS partage FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE l.pid = ${pidEmission}::int AND c.relname = 'CompanySettings' AND l.mode = 'RowShareLock' AND l.granted`;
          assert.ok(partage > 0, 'l’émission tient déjà la société (FOR SHARE)');
          changement = enregistrer({ prefixeFacture: 'CB' }).then((r) => r);
          assert.ok((await bloquesPar(pidEmission)).length > 0, 'le changement de préfixe attend l’émission');
          throw annulee;
        }, { timeout: 30_000, maxWait: 10_000 }), (erreur) => erreur === annulee);
        const [resEmission, resChangement] = await Promise.all([emission, changement]);
        assert.equal(resEmission.status, 200, JSON.stringify(resEmission.body));
        assert.equal(resEmission.body.numero, numero('CA', annee, 1));
        assert.equal(resChangement.status, 409, JSON.stringify(resChangement.body));
        assert.equal(resChangement.body.error, REFUS.inchangeable.prefixeFacture(annee));
        assert.equal((await prefixesEnBase()).prefixeFacture, 'CA');
        const suivante = await emettre(`15-06-${annee}`);
        assert.equal(suivante.numero, numero('CA', annee, 2));
        assert.deepEqual(await numerosDeLAnnee('FACTURE', annee), [numero('CA', annee, 1), numero('CA', annee, 2)], 'un seul préfixe dans l’année');
      });
    });

    // Critère 6, ordre inverse : le changement de préfixe prend le FOR UPDATE de la société, écrit le préfixe, puis attend le
    // journal d'administration, qu'une transaction de test tient en mode SHARE ; l'émission attend la société (pg_blocking_pids) ;
    // la transaction de test se termine. Le changement est validé, l'émission relit le préfixe après son FOR SHARE et numérote
    // sous le nouveau. Écarte une émission qui lirait le préfixe avant son verrou (elle numéroterait sous l'ancien préfixe une
    // année qui, ensuite, porte le nouveau). Année R-1, horloge au 15-06.
    test('changement de préfixe puis émission concurrents : le changement tient la société, l’émission l’attend puis numérote sous le nouveau préfixe, et l’année garde un seul préfixe', async () => {
      const annee = R - 1;
      await remettre({ prefixeFacture: 'CC' });
      await sousHorloge(`${annee}-06-15T10:00:00.000Z`, async () => {
        const projet = await brouillon(`15-06-${annee}`);
        let emission; let changement;
        await prisma.$transaction(async (tx) => {
          const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
          await tx.$executeRawUnsafe('LOCK TABLE "JournalAdministration" IN SHARE MODE');
          changement = enregistrer({ prefixeFacture: 'CD' }).then((r) => r);
          const [pidChangement] = await bloquesPar(pid);
          assert.ok(pidChangement, 'le changement de préfixe attend le journal');
          emission = appeler('post', `/factures/${projet.id}/emettre`, {}).then((r) => r);
          assert.ok((await bloquesPar(pidChangement)).length > 0, 'l’émission attend le changement de préfixe');
        }, { timeout: 30_000, maxWait: 10_000 });
        const [resChangement, resEmission] = await Promise.all([changement, emission]);
        assert.equal(resChangement.status, 200, JSON.stringify(resChangement.body));
        assert.equal(resEmission.status, 200, JSON.stringify(resEmission.body));
        assert.equal(resEmission.body.numero, numero('CD', annee, 1));
        const suivante = await emettre(`15-06-${annee}`);
        assert.equal(suivante.numero, numero('CD', annee, 2));
        assert.deepEqual(await numerosDeLAnnee('FACTURE', annee), [numero('CD', annee, 1), numero('CD', annee, 2)], 'un seul préfixe dans l’année');
        await verrouille({ prefixeFacture: 'CE' }, 'prefixeFacture', annee, 'préfixe changé après les deux factures');
      });
    });

    // Critère 6, pour les avoirs. Cadrage, règle 4 : « L'émission lit le préfixe après le FOR SHARE de figerIdentiteEmetteur
    // (factures/routes.ts:412/420, 482/485, 616/619) : les deux opérations sont sérialisées » ; corps de la PR : « l'émission et les
    // deux routes d'avoir prennent le FOR SHARE de figerIdentiteEmetteur avant la séquence et la lecture du préfixe ». Même ordre
    // forcé que le test précédent : le changement du préfixe d'avoir tient la société puis attend le journal, que la transaction de
    // test tient en mode SHARE ; l'avoir attend la société (pg_blocking_pids) ; la transaction de test se termine. Le changement est
    // validé, puis l'avoir est numéroté sous le nouveau préfixe. Écarte une route d'avoir qui lirait la société (préfixe et fuseau)
    // avant son verrou : l'avoir porterait l'ancien préfixe, dans une année dont les avoirs suivants porteraient le nouveau.
    const changementPuisAvoir = async (prefixeAvoir, creerAvoir) => {
      let avoir; let changement;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.$executeRawUnsafe('LOCK TABLE "JournalAdministration" IN SHARE MODE');
        changement = enregistrer({ prefixeAvoir }).then((r) => r);
        const [pidChangement] = await bloquesPar(pid);
        assert.ok(pidChangement, 'le changement de préfixe attend le journal');
        avoir = creerAvoir().then((r) => r);
        assert.ok((await bloquesPar(pidChangement)).length > 0, 'l’avoir attend le changement de préfixe');
      }, { timeout: 30_000, maxWait: 10_000 });
      const [resChangement, resAvoir] = await Promise.all([changement, avoir]);
      assert.equal(resChangement.status, 200, JSON.stringify(resChangement.body));
      return resAvoir;
    };

    // Avoir partiel (POST /api/factures/:id/avoirs : figerIdentiteEmetteur, puis lecture de la société et séquence) : année R-2,
    // horloge au 15-09, sur la dernière facture émise de l'année, celle du test « émission puis changement » (la chronologie des
    // factures, derniereDateFactureNumerotee, interdit d'en émettre une nouvelle datée de R-2 après celles de R-1) ; aucun avoir
    // n'est encore numéroté en R-2. Une fois l'avoir numéroté, le préfixe d'avoir de l'année ne change plus.
    test('changement du préfixe d’avoir puis avoir partiel concurrents : l’avoir partiel attend la société, puis il est numéroté sous le nouveau préfixe', async () => {
      const annee = R - 2;
      await remettre({ prefixeFacture: 'CA', prefixeAvoir: 'VA' });
      await sousHorloge(`${annee}-09-15T10:00:00.000Z`, async () => {
        const source = await prisma.facture.findFirst({ where: { type: 'FACTURE', annee, statut: 'EMISE' }, orderBy: { numero: 'desc' }, select: { id: true } });
        assert.ok(source, 'une facture émise de l’année');
        const res = await changementPuisAvoir('VB', () => appeler('post', `/factures/${source.id}/avoirs`, {
          lignes: [{ designation: 'TEST FE-1b avoir partiel', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }],
        }));
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal(res.body.numero, numero('VB', annee, 1));
        assert.deepEqual(await numerosDeLAnnee('AVOIR', annee), [numero('VB', annee, 1)], 'un seul préfixe d’avoir dans l’année');
        await verrouille({ prefixeAvoir: 'VE' }, 'prefixeAvoir', annee, 'préfixe d’avoir changé après l’avoir partiel');
      });
    });

    // Annulation (POST /api/factures/:id/annuler, avoir total : figerIdentiteEmetteur, puis lecture de la société et séquence) :
    // année R-1, horloge au 15-09, sur une facture émise le jour même ; aucun avoir n'est encore numéroté en R-1.
    test('changement du préfixe d’avoir puis annulation concurrents : l’annulation attend la société, puis l’avoir total est numéroté sous le nouveau préfixe', async () => {
      const annee = R - 1;
      await remettre({ prefixeFacture: 'CD', prefixeAvoir: 'VC' });
      await sousHorloge(`${annee}-09-15T10:00:00.000Z`, async () => {
        const facture = await emettre(`15-09-${annee}`);
        const res = await changementPuisAvoir('VD', () => appeler('post', `/factures/${facture.id}/annuler`, {}));
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(res.body.avoir?.numero, numero('VD', annee, 1));
        assert.deepEqual(await numerosDeLAnnee('AVOIR', annee), [numero('VD', annee, 1)], 'un seul préfixe d’avoir dans l’année');
        await verrouille({ prefixeAvoir: 'VE' }, 'prefixeAvoir', annee, 'préfixe d’avoir changé après l’avoir total');
      });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // À l'heure réelle (en dernier : il numérote une pièce de l'année en cours)
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 3, sans horloge figée : l'année en cours est celle du jour, au fuseau de la société. Écarte un garde-fou qui ne
    // reposerait que sur une horloge simulée.
    test('à l’heure réelle : la première facture de l’année verrouille le préfixe de facture, le préfixe d’avoir reste libre', async () => {
      await remettre({ prefixeFacture: 'FR' });
      const facture = await emettre(jourReelParis());
      assert.deepEqual([facture.numero, facture.annee], [numero('FR', R, 1), R]);
      await verrouille({ prefixeFacture: 'FS' }, 'prefixeFacture', R, 'préfixe de facture changé dans l’année réelle');
      await accepte({ prefixeAvoir: 'AR' }, 'préfixe d’avoir sans avoir de l’année');
      assert.deepEqual(await prefixesEnBase(), { prefixeFacture: 'FR', prefixeAvoir: 'AR' });
    });
  });
}
