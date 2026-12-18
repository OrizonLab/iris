// Lot « Couleurs paramétrables de l'interface » (cadrage v2 du 18-12-2026, après le contrôle de mode 1 ; réponse de Nelson du
// 13-12-2026, mot pour mot : « Charte graphique : possibilité de parametrer les couleurs de maniere basique. », lecture retenue :
// « un réglage simple des couleurs principales de l'interface, par la société, journalisé ; la charte par défaut reste celle
// d'Iris » ; choix du lot par Nelson le 18-12-2026, « Couleurs paramétrables »). Côté serveur :
//  - trois réglages de CompanySettings, facultatifs, sans valeur par défaut (NULL = couleur d'Iris ; règle permanente 1) :
//    `couleurInterfaceFoncee`, `couleurInterfacePrincipale`, `couleurInterfaceAccent` ; migration
//    20261218090000_couleurs_interface, trois colonnes TEXT NULL, contrainte `~ '^#[0-9a-f]{6}$'` sur chacune ;
//  - saisie par PUT /api/company (super administrateur seul, aucun droit nouveau), contrôlée par companySettingsPayload :
//    `#rrggbb` (majuscules admises, rangée en minuscules), `null` ou chaîne vide = NULL ; message de format « LIBELLÉ invalide :
//    choisissez une couleur au format #rrggbb. » ; contraste WCAG 2.x (critère 1.4.3, niveau AA, texte normal) d'au moins 4,5:1
//    avec le blanc pour chacune, et aussi avec #dde1e4 (fond du bouton secondaire) pour la couleur foncée ; message « LIBELLÉ trop
//    claire : contraste de X:1 avec FOND, il faut au moins 4,5:1. », X arrondi vers le bas à deux décimales
//    (`Math.floor(r × 100 + 1e-9) / 100`), à la virgule ; seuil gardé dans le code (norme d'accessibilité ; son application est
//    un micro-arbitrage d'affichage, règle 5, l'option la plus restrictive, choix par défaut, à confirmer) ;
//  - un refus n'écrit rien (ni réglage ni journal) ; journal d'administration existant (REGLAGES / SOCIETE / MODIFICATION) ;
//  - lecture par GET /api/company (tout compte connecté) et GET /api/v1/company (clé company:read) ;
//  - PDF et identités figées inchangés : `couleurPrimaire` reste la couleur des documents, `couleurSecondaire` n'est ni retirée
//    ni branchée.
//
// Chaque attendu de contraste est écrit en clair (valeurs relevées hors du code, par un témoin WCAG indépendant, `temoin` plus
// bas, qui les recalcule aussi) ; le commentaire de chaque jeu dit la lecture qu'il écarte. Chaque refus est prouvé sans aucune
// écriture (empreinte de toute la base). Fichier propre au lot, avec sa base jetable copiée du modèle migré
// (aides/base-modele.mjs) ; sans TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Couleurs paramétrables de l’interface : saisie contrôlée (format, contraste WCAG AA), journal, lecture, droits et contrainte de la base';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Cadrage, « Interfaces du code » : migration, colonnes et contraintes, sous ces noms.
const MIGRATION = '20261218090000_couleurs_interface';
const CHAMPS = ['couleurInterfaceFoncee', 'couleurInterfacePrincipale', 'couleurInterfaceAccent'];
const CONTRAINTES = Object.fromEntries(CHAMPS.map((champ) => [champ, `CompanySettings_${champ}_check`]));
// Libellés des messages (cadrage, périmètre 2 : « apostrophe typographique, comme les libellés récents du journal »).
const LIBELLES = {
  couleurInterfaceFoncee: 'Couleur foncée de l’interface',
  couleurInterfacePrincipale: 'Couleur principale de l’interface',
  couleurInterfaceAccent: 'Couleur d’accent de l’interface',
};
const BLANC = 'le blanc';
const GRIS = 'le fond gris des boutons secondaires';
const refusFormat = (champ) => `${LIBELLES[champ]} invalide : choisissez une couleur au format #rrggbb.`;
const refusContraste = (champ, rapport, fond) => `${LIBELLES[champ]} trop claire : contraste de ${rapport}:1 avec ${fond}, il faut au moins 4,5:1.`;
// Couleurs d'Iris (client/src/index.css, :root), comportement actuel quand le réglage est vide.
const COULEURS_IRIS = { couleurInterfaceFoncee: '#172554', couleurInterfacePrincipale: '#1e3a8a', couleurInterfaceAccent: '#2563eb' };
const VIDES = Object.fromEntries(CHAMPS.map((champ) => [champ, null]));
const REFUS_ECRITURE = 'Accès réservé au super administrateur';

// --- Témoin WCAG 2.x, indépendant du code (luminance relative sRGB, https://www.w3.org/TR/WCAG21/#dfn-relative-luminance) ---
const canal = (octet) => { const c = octet / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
};
const temoin = (a, b) => { const [claire, foncee] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (claire + 0.05) / (foncee + 0.05); };
const enMessage = (rapport) => (Math.floor(rapport * 100 + 1e-9) / 100).toFixed(2).replace('.', ',');

// Jeu de contraste avec le blanc, relevé hors du code (témoin ci-dessus ; valeurs à six décimales) :
//  - #767676 : 4,542225 (admise) et #777777 : 4,478089 (refusée, « 4,47 ») sont les bornes du cadrage. #777777 écarte un seuil de
//    3:1 (grand texte, AA) ; #767676 écarte un seuil de 7:1 (AAA) et une luminance sans linéarisation ou au gamma 2,2. Le message
//    de #777777 écarte l'arrondi au plus proche (4,48 ; le cadrage cite « #777777, 4,48:1 » comme rapport approché, mais fixe la
//    formule du message : arrondi vers le bas) ;
//  - #7c7290 : 4,500000643 (admise) écarte un seuil comparé après troncature à deux décimales avec « > » et toute autre pondération
//    des canaux (sans linéarisation, BT.601 0,299/0,587/0,114, gamma 2,2, rouge et bleu permutés, moyenne des canaux) ;
//  - #9a6c5a : 4,499999850 (refusée, « 4,49 ») écarte un rapport arrondi au centième avant d'être comparé (4,50 passerait), et
//    l'arrondi au plus proche dans le message (4,50) ;
//  - #0077d7 : 4,545465 (admise) et #678704 : 4,163317 (refusée, « 4,16 ») écartent des pondérations BT.601, permutée ou moyenne ;
//  - #f59e0b (couleur secondaire par défaut, 2,147663 : « 2,14 », exemple du cadrage ; l'arrondi au plus proche donnerait 2,15),
//    #ffff00 (1,073839 : « 1,07 ») et #ffffff (1 : « 1,00 », deux décimales même rondes, et non « 1 ») sont refusées.
const ADMISES_BLANC = ['#767676', '#7c7290', '#0077d7'];
const REFUSEES_BLANC = [['#777777', '4,47'], ['#9a6c5a', '4,49'], ['#678704', '4,16'], ['#f59e0b', '2,14'], ['#ffff00', '1,07'], ['#ffffff', '1,00']];
// Contraste de la couleur foncée avec #dde1e4 (fond de .btn-secondary, dont elle est le texte). Point tranché par Claude Code le
// 18-12-2026 : la couleur foncée est contrôlée contre #dde1e4 seul, et son message nomme « le fond gris des boutons secondaires »
// (une couleur qui atteint 4,5:1 avec #dde1e4 l'atteint forcément avec le blanc, plus clair : le contrôle du blanc serait redondant) :
//  - #767676 : 3,453130 (« 3,45 »), admise avec le blanc, refusée comme foncée : écarte la seule comparaison avec le blanc ;
//  - #646464 : 4,498707 (« 4,49 ») refusée, #636363 : 4,567328 et #1b52f3 : 4,500002 admises : écartent un seuil plus bas, un
//    rapport arrondi avant comparaison, et un fond gris autre que #dde1e4 ;
//  - #172554 (couleur foncée d'Iris) : 11,171405 avec #dde1e4 ;
//  - les couleurs refusées avec le blanc le sont comme foncées au message du fond gris, à son propre rapport : #777777 3,404372
//    (« 3,40 »), #9a6c5a 3,421029 (« 3,42 »), #678704 3,165073 (« 3,16 »), #f59e0b 1,632715 (« 1,63 »), et deux couleurs plus
//    claires que le gris, #ffff00 1,224945 (« 1,22 ») et #ffffff 1,315394 (« 1,31 ») : écartent un contrôle du blanc fait d'abord
//    (message « avec le blanc », rapport du blanc), un message qui garderait le rapport du blanc sous le nom du gris, et un rapport
//    pris dans l'ordre des arguments (sans tri des luminances : un rapport inférieur à 1 pour #ffffff et #ffff00 à l'envers).
const REFUSEES_GRIS = [['#767676', '3,45'], ['#646464', '4,49']];
const REFUSEES_BLANC_EN_FONCEE = [['#777777', '3,40'], ['#9a6c5a', '3,42'], ['#678704', '3,16'], ['#f59e0b', '1,63'], ['#ffff00', '1,22'], ['#ffffff', '1,31']];
const ADMISES_FONCEE = ['#636363', '#1b52f3', '#172554'];
// Valeurs de saisie valides, distinctes des couleurs d'Iris et entre elles, envoyées en majuscules (cadrage : « majuscules
// admises, rangée en minuscules ») : #14532d (9,11 et 6,93 avec #dde1e4), #7c2d12 (9,37), #0077d7 (4,55).
const SAISIE = { couleurInterfaceFoncee: '#14532D', couleurInterfacePrincipale: '#7C2D12', couleurInterfaceAccent: '#0077D7' };
const RANGEE = Object.fromEntries(Object.entries(SAISIE).map(([champ, valeur]) => [champ, valeur.toLowerCase()]));
// Formes refusées par le format (#rrggbb seulement) : sans dièse, abrégée (#rgb), trop courte ou trop longue, caractère hors de
// l'hexadécimal, nom de couleur, notation rgb(), valeurs qui ne sont pas du texte. Écarte une lecture CSS large (#rgb, noms,
// rgb()) et une conversion silencieuse d'un nombre ou d'un tableau.
const FORMES_REFUSEES = ['1d4ed8', '#1d4', '#1d4ed', '#1d4ed80', '#1d4eg8', '##1d4ed8', 'bleu', 'blue', 'rgb(29, 78, 216)', 0, 1234567, true, false, {}, [], ['#1d4ed8'], { valeur: '#1d4ed8' }];

// Comptes : l'administration sans le super administrateur (ADMIN, ADMIN aussi commercial, DIRECTEUR) et chacun des autres types.
const ADMINISTRATION = ['AD', 'AD-COM', 'DIR'];
const AUTRES_TYPES = [
  ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'],
  ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'], ['CPT-FINANCE', 'COMPTABLE', { accesFinance: true }], ['AT', 'ASSISTANTE_TECHNIQUE'],
];

// --- Fonctions pures du serveur, importées du compilé (cadrage, « Interfaces du code ») ---
// Elles n'ont pas besoin de base : ce bloc tourne aussi sans TEST_DATABASE_URL (npm test compile d'abord).
describe('Couleurs de l’interface : fonctions pures du serveur (contraste WCAG, messages, lecture du corps)', () => {
  let m;
  let SaisieSocieteInvalide;
  before(async () => {
    m = await import('../dist/src/domaines/administration/couleursInterface.js');
    ({ SaisieSocieteInvalide } = await import('../dist/src/domaines/administration/identiteFiscale.js'));
  });

  test('les trois champs et leurs libellés sont ceux du cadrage, dans l’ordre foncée, principale, accent', () => {
    assert.deepEqual([...m.CHAMPS_COULEURS_INTERFACE], CHAMPS);
    assert.deepEqual({ ...m.LIBELLES_COULEURS_INTERFACE }, LIBELLES);
    for (const libelle of Object.values(m.LIBELLES_COULEURS_INTERFACE)) assert.ok(!libelle.includes('\''), `apostrophe typographique : ${libelle}`);
  });

  // Le rapport est celui du témoin WCAG, symétrique, de 1 (même couleur) à 21 (noir et blanc). Écarte une formule sans le +0,05
  // (le noir donnerait l'infini), des arguments pris dans l'ordre (un rapport inférieur à 1) et toute autre pondération.
  test('rapportContraste est le rapport WCAG 2.x, symétrique, de 1 à 21', () => {
    const couleurs = ['#000000', '#ffffff', '#dde1e4', '#172554', '#1e3a8a', '#2563eb', '#1d4ed8', '#767676', '#777777', '#7c7290', '#9a6c5a',
      '#0077d7', '#678704', '#646464', '#636363', '#1b52f3', '#f59e0b', '#ffff00', '#14532d', '#7c2d12', '#ff0000', '#00ff00', '#0000ff'];
    for (const a of couleurs) {
      for (const b of ['#ffffff', '#dde1e4', '#000000']) {
        assert.ok(Math.abs(m.rapportContraste(a, b) - temoin(a, b)) < 1e-9, `${a} / ${b} : ${m.rapportContraste(a, b)} au lieu de ${temoin(a, b)}`);
        assert.equal(m.rapportContraste(a, b), m.rapportContraste(b, a), `${a} / ${b} : symétrique`);
      }
    }
    assert.ok(Math.abs(m.rapportContraste('#000000', '#ffffff') - 21) < 1e-9);
    assert.equal(m.rapportContraste('#2563eb', '#2563eb'), 1);
    // Valeurs relevées (six décimales) : les couleurs d'Iris et les bornes du cadrage.
    for (const [a, b, attendu] of [['#172554', '#ffffff', 14.694795], ['#1e3a8a', '#ffffff', 10.357982], ['#2563eb', '#ffffff', 5.168556],
      ['#172554', '#dde1e4', 11.171405], ['#767676', '#ffffff', 4.542225], ['#777777', '#ffffff', 4.478089], ['#767676', '#dde1e4', 3.45313]]) {
      assert.ok(Math.abs(m.rapportContraste(a, b) - attendu) < 5e-7, `${a} / ${b} : ${m.rapportContraste(a, b)}`);
    }
  });

  // Messages exacts (cadrage, périmètre 2). Le témoin recalcule chaque attendu écrit en clair : une erreur de relevé ferait échouer
  // ce test, pas seulement le code.
  test('refusCouleurInterface : message exact, rapport arrondi vers le bas à deux décimales et à la virgule ; null pour une couleur admise', () => {
    for (const [couleur, rapport] of REFUSEES_BLANC) {
      assert.equal(enMessage(temoin(couleur, '#ffffff')), rapport, `témoin ${couleur}`);
      for (const champ of ['couleurInterfacePrincipale', 'couleurInterfaceAccent']) {
        assert.equal(m.refusCouleurInterface(champ, couleur), refusContraste(champ, rapport, BLANC), `${champ} ${couleur}`);
      }
    }
    // Couleur foncée trop claire pour le blanc : refusée au message du fond gris, à son rapport avec #dde1e4 (point tranché le
    // 18-12-2026 : contrôle contre #dde1e4 seul).
    for (const [couleur, rapport] of REFUSEES_BLANC_EN_FONCEE) {
      assert.equal(enMessage(temoin(couleur, '#dde1e4')), rapport, `témoin ${couleur} sur #dde1e4`);
      assert.equal(m.refusCouleurInterface('couleurInterfaceFoncee', couleur), refusContraste('couleurInterfaceFoncee', rapport, GRIS), `foncée ${couleur}`);
    }
    for (const [couleur, rapport] of REFUSEES_GRIS) {
      assert.equal(enMessage(temoin(couleur, '#dde1e4')), rapport, `témoin ${couleur}`);
      assert.ok(temoin(couleur, '#ffffff') >= 4.5, `${couleur} passe avec le blanc`);
      assert.equal(m.refusCouleurInterface('couleurInterfaceFoncee', couleur), refusContraste('couleurInterfaceFoncee', rapport, GRIS), couleur);
    }
    for (const couleur of ADMISES_BLANC) {
      assert.equal(m.refusCouleurInterface('couleurInterfacePrincipale', couleur), null, `principale ${couleur}`);
      assert.equal(m.refusCouleurInterface('couleurInterfaceAccent', couleur), null, `accent ${couleur}`);
    }
    for (const couleur of ADMISES_FONCEE) assert.equal(m.refusCouleurInterface('couleurInterfaceFoncee', couleur), null, `foncée ${couleur}`);
    // #767676 : admise comme principale et accent, refusée comme foncée (critère observable du cadrage).
    assert.equal(m.refusCouleurInterface('couleurInterfaceAccent', '#767676'), null);
    assert.notEqual(m.refusCouleurInterface('couleurInterfaceFoncee', '#767676'), null);
    // Les couleurs d'Iris passent chacune dans son champ.
    for (const champ of CHAMPS) assert.equal(m.refusCouleurInterface(champ, COULEURS_IRIS[champ]), null, champ);
  });

  // Lecture du corps : un champ absent n'est pas rendu (il n'est pas modifié) ; majuscules rangées en minuscules ; null et chaîne
  // vide valent NULL ; une forme invalide ou une couleur trop claire lève SaisieSocieteInvalide au message exact.
  test('couleursInterfacePayload : absent ignoré, minuscules, null et vide à NULL, refus levés en SaisieSocieteInvalide', () => {
    assert.deepEqual({ ...m.couleursInterfacePayload({}) }, {});
    assert.deepEqual({ ...m.couleursInterfacePayload({ raisonSociale: 'TEST' }) }, {});
    assert.deepEqual({ ...m.couleursInterfacePayload({ ...SAISIE }) }, RANGEE);
    assert.deepEqual({ ...m.couleursInterfacePayload({ couleurInterfaceAccent: null, couleurInterfaceFoncee: '' }) }, { couleurInterfaceAccent: null, couleurInterfaceFoncee: null });
    for (const champ of CHAMPS) {
      for (const forme of FORMES_REFUSEES) {
        assert.throws(() => m.couleursInterfacePayload({ [champ]: forme }), (erreur) => {
          assert.ok(erreur instanceof SaisieSocieteInvalide, `${champ} ${JSON.stringify(forme)} : ${erreur?.constructor?.name}`);
          assert.equal(erreur.message, refusFormat(champ), `${champ} ${JSON.stringify(forme)}`);
          return true;
        });
      }
    }
    assert.throws(() => m.couleursInterfacePayload({ couleurInterfaceAccent: '#777777' }), (erreur) => erreur instanceof SaisieSocieteInvalide
      && erreur.message === refusContraste('couleurInterfaceAccent', '4,47', BLANC));
    // Majuscules d'une couleur trop claire : refusée comme la minuscule (le contraste porte sur la valeur normalisée).
    assert.throws(() => m.couleursInterfacePayload({ couleurInterfacePrincipale: '#F59E0B' }), (erreur) => erreur instanceof SaisieSocieteInvalide
      && erreur.message === refusContraste('couleurInterfacePrincipale', '2,14', BLANC));
  });
});

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_couleurs_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;
    const environnementAvant = {};
    const NOMS_ENVIRONNEMENT = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID'];

    let request; let app; let prisma; let appPrisma; let jwt;
    let session = '';
    let secours = null;
    const comptes = {};
    const cles = {};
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

    // --- État de la base ---
    // Empreinte de toute la base (modèle : identite-fiscale-societe.test.mjs) : chaque table du schéma public, hors historique des
    // migrations, nombre de lignes et empreinte du contenu.
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(['CompanySettings', 'JournalAdministration'].every((t) => tables.includes(t)), `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]);
    // Ligne de la société lue en SQL (indépendante du client Prisma).
    const ligneSociete = async () => {
      const [ligne] = await prisma.$queryRawUnsafe(`SELECT "raisonSociale", "couleurPrimaire", "couleurSecondaire", "couleurInterfaceFoncee",
        "couleurInterfacePrincipale", "couleurInterfaceAccent" FROM "CompanySettings" WHERE "id" = 'singleton'`);
      return ligne;
    };
    const couleursEnBase = async () => {
      const ligne = await ligneSociete();
      return Object.fromEntries(CHAMPS.map((champ) => [champ, ligne[champ]]));
    };
    // Société remise en tête de chaque test, en SQL (sans journal) : couleurs de l'interface vides, ou celles de `extra`.
    const remettre = async (extra = {}) => {
      const valeurs = { raisonSociale: 'TEST Société couleurs', ...VIDES, ...extra };
      const colonnes = Object.keys(valeurs);
      const affectations = colonnes.map((colonne, i) => `"${colonne}" = $${i + 1}`).join(', ');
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
    // Un refus : statut, message exact (ou l'un des messages admis), empreinte de toute la base inchangée.
    const refuse = async (appel, statut, motif, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (Array.isArray(motif)) assert.ok(motif.includes(res.body?.error), `${quoi} : message ${JSON.stringify(res.body)} hors de ${JSON.stringify(motif)}`);
      else if (motif !== undefined) assert.equal(res.body?.error, motif, quoi);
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
    const couleursDe = (corps) => Object.fromEntries(CHAMPS.map((champ) => [champ, corps[champ]]));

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
      // La ligne « singleton » de la société n'est créée qu'à sa première lecture (getCompanySettings, upsert) : une lecture par
      // l'API la crée, comme à l'ouverture de l'écran sur une installation neuve ; les remises à zéro SQL des tests la supposent.
      assert.deepEqual(couleursDe(await ok(lire())), VIDES, 'première lecture, sur une base neuve : couleurs vides');
      assert.ok(await ligneSociete(), 'la ligne de la société existe après la première lecture');
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      for (const cle of ADMINISTRATION) {
        const s = suffixe();
        comptes[cle] = await prisma.user.create({ data: { email: `couleurs.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST Couleurs ${cle} ${s}`, role: cle === 'DIR' ? 'DIRECTEUR' : 'ADMIN', estCommercial: cle === 'AD-COM' } });
      }
      for (const [cle, role, extra = {}] of AUTRES_TYPES) {
        const s = suffixe();
        comptes[cle] = await prisma.user.create({ data: { email: `couleurs.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST Couleurs ${cle} ${s}`, role, ...extra } });
      }
      // Clés : lecture de la société ; toutes les autres permissions sans company:read ; toutes les permissions.
      const scopes = await ok(appeler('get', '/admin/api-scopes'));
      const tous = (Array.isArray(scopes) ? scopes : scopes.scopes ?? []).map((s) => (typeof s === 'string' ? s : s.scope ?? s.id ?? s.valeur));
      assert.ok(tous.includes('company:read') && tous.length > 5, `scopes relus : ${JSON.stringify(scopes)}`);
      for (const [nom, liste] of [['lecture', ['company:read']], ['sansSociete', tous.filter((s) => s !== 'company:read')], ['toutes', tous]]) {
        const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Couleurs clé ${nom} ${suffixe()}`, scopes: liste }), 201);
        cles[nom] = entete(cle.apiKey);
      }
    });

    after(async () => {
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      for (const nom of NOMS_ENVIRONNEMENT) { if (environnementAvant[nom] === undefined) delete process.env[nom]; else process.env[nom] = environnementAvant[nom]; }
      if (baseCreee) await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`);
      await administrationPg.end().catch(() => {});
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Modèle de données (cadrage, périmètre 1)
    // ------------------------------------------------------------------------------------------------------------------

    // Premier test du fichier, sur une base migrée neuve : « facultatifs, sans valeur par défaut (NULL = couleur d'Iris pour ce
    // jeton, comportement actuel ; règle permanente 1) ». Écarte une valeur par défaut posée par la migration (les couleurs d'Iris
    // écrites en base) ou par initDb, une colonne d'un autre type, une colonne NOT NULL, une contrainte absente ou admettant les
    // majuscules (le format en base est en minuscules seulement : la saisie les range ainsi).
    test('la migration du lot ajoute à la société trois colonnes de texte facultatives, sans valeur par défaut, vides à l’installation, chacune sous sa contrainte de format', async () => {
      const [migration] = await prisma.$queryRaw`SELECT "migration_name", "finished_at", "rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name" = ${MIGRATION}`;
      assert.ok(migration, `migration ${MIGRATION} appliquée`);
      assert.ok(migration.finished_at && !migration.rolled_back_at, `migration ${MIGRATION} terminée`);
      const colonnes = await prisma.$queryRaw`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'CompanySettings'`;
      const parNom = Object.fromEntries(colonnes.map((c) => [c.column_name, c]));
      for (const champ of CHAMPS) {
        assert.ok(parNom[champ], `colonne ${champ}`);
        assert.deepEqual([parNom[champ].data_type, parNom[champ].is_nullable, parNom[champ].column_default], ['text', 'YES', null], `colonne ${champ}`);
        const [contrainte] = await prisma.$queryRaw`SELECT pg_get_constraintdef(oid) AS def, convalidated FROM pg_constraint WHERE conname = ${CONTRAINTES[champ]} AND conrelid = '"CompanySettings"'::regclass AND contype = 'c'`;
        assert.ok(contrainte, `contrainte ${CONTRAINTES[champ]}`);
        assert.equal(contrainte.convalidated, true, `${CONTRAINTES[champ]} validée`);
        assert.ok(contrainte.def.includes(`"${champ}"`) && contrainte.def.includes('^#[0-9a-f]{6}$'), `${CONTRAINTES[champ]} : ${contrainte.def}`);
      }
      // À l'installation : vides en base, et rendues vides (null) par la lecture.
      assert.deepEqual(await couleursEnBase(), VIDES, 'vides en base');
      assert.deepEqual(couleursDe(await ok(lire())), VIDES, 'vides à la lecture');
      // Copie figée (hors périmètre : « PDF et identités figées : inchangés ») : l'identité de l'émetteur, copiée à l'émission
      // d'une facture, ne reçoit aucune couleur de l'interface.
      const figees = (await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'IdentiteEmetteur'`).map((c) => c.column_name);
      assert.ok(figees.includes('couleurPrimaire'), 'la couleur des documents reste copiée');
      assert.deepEqual(figees.filter((colonne) => /interface/i.test(colonne)), [], 'aucune couleur de l’interface dans l’identité figée');
    });

    // Cadrage : « contrainte ~ '^#[0-9a-f]{6}$' sur chacune ». Écarte une contrainte qui admettrait les majuscules, une chaîne
    // vide (la saisie la range en NULL), une forme abrégée, une valeur sans dièse ou une valeur entourée d'espaces.
    test('la base refuse sous le nom de sa contrainte une couleur mal formée écrite directement, majuscules et chaîne vide comprises ; elle admet NULL et #rrggbb en minuscules', async () => {
      await remettre();
      for (const champ of CHAMPS) {
        const sql = `UPDATE "CompanySettings" SET "${champ}" = $1 WHERE "id" = 'singleton'`;
        for (const valeur of ['#ABCDEF', '#1D4ED8', 'abcdef', '#abc', '#abcde', '#abcdeff', '#abcdeg', '', ' #abcdef', '#abcdef ', 'red']) {
          await refuseeParLaBase(sql, valeur, CONTRAINTES[champ], `${champ} = ${JSON.stringify(valeur)}`);
        }
        assert.equal(await prisma.$executeRawUnsafe(sql, '#0a1b2c'), 1, `${champ} : #rrggbb en minuscules admis`);
        assert.equal((await ligneSociete())[champ], '#0a1b2c');
        assert.equal(await prisma.$executeRawUnsafe(sql, null), 1, `${champ} : NULL admis`);
        assert.equal((await ligneSociete())[champ], null);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Saisie (cadrage, périmètre 2) et journal
    // ------------------------------------------------------------------------------------------------------------------

    // « chaîne #rrggbb (majuscules admises, rangée en minuscules) » ; « journal d'administration existant (REGLAGES / SOCIETE /
    // MODIFICATION, avant et après) ». Écarte une valeur rangée telle que saisie (majuscules : la contrainte la refuserait, ou
    // deux graphies d'une même couleur), une réponse ou une lecture qui omettrait un champ, un journal sans les couleurs, sous un
    // autre type, ou réservé au super administrateur (l'administration lit les entrées de la société).
    test('le super administrateur règle les trois couleurs, saisies en majuscules : rangées en minuscules, rendues par la réponse et la lecture, et journalisées avec l’avant et l’après', async () => {
      await remettre();
      const { res, entrees } = await entreesDe(() => enregistrer({ ...SAISIE }));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(couleursDe(res.body), RANGEE, 'réponse');
      assert.deepEqual(await couleursEnBase(), RANGEE, 'en base');
      assert.deepEqual(couleursDe(await ok(lire())), RANGEE, 'lecture');
      assert.equal(entrees.length, 1, 'une seule entrée');
      const [entree] = entrees;
      assert.deepEqual([entree.domaine, entree.type, entree.action, entree.auteurId, entree.auteurSuperAdmin, entree.reserveSuperAdmin],
        ['REGLAGES', 'SOCIETE', 'MODIFICATION', secours.id, true, false]);
      assert.deepEqual([entree.avant, entree.apres], [VIDES, RANGEE]);
      // Changement d'une seule couleur : l'entrée ne porte qu'elle.
      const accent = await entreesDe(() => enregistrer({ couleurInterfaceAccent: '#047857' }));
      assert.equal(accent.res.status, 200, JSON.stringify(accent.res.body));
      assert.deepEqual(accent.entrees.map((e) => [e.avant, e.apres]), [[{ couleurInterfaceAccent: '#0077d7' }, { couleurInterfaceAccent: '#047857' }]]);
      // Lue par l'administration au journal.
      for (const cle of ADMINISTRATION) {
        const journal = await ok(appeler('get', '/journal-administration?type=SOCIETE', null, par(cle)));
        const lue = journal.entrees.find((e) => e.id === entree.id);
        assert.ok(lue, `${cle} lit l’entrée des couleurs`);
        assert.deepEqual([lue.avant, lue.apres], [VIDES, RANGEE], cle);
      }
      await remettre();
    });

    // « null ou chaîne vide = retour à la couleur d'Iris (NULL) ». Écarte une chaîne vide rangée telle quelle (la contrainte la
    // refuserait : 500), une couleur d'Iris écrite à la place de NULL (le réglage ne serait plus « vide »), un retour non
    // journalisé, et un corps sans le champ qui le viderait.
    test('null ou chaîne vide remet chaque couleur à vide (couleur d’Iris) et le journalise ; un corps sans le champ la laisse telle quelle', async () => {
      for (const champ of CHAMPS) {
        for (const vide of [null, '']) {
          await remettre(RANGEE);
          const { res, entrees } = await entreesDe(() => enregistrer({ [champ]: vide }));
          assert.equal(res.status, 200, `${champ} ${JSON.stringify(vide)} : ${JSON.stringify(res.body)}`);
          assert.equal(res.body[champ], null, `réponse, ${champ} ${JSON.stringify(vide)}`);
          assert.deepEqual(await couleursEnBase(), { ...RANGEE, [champ]: null }, `base, ${champ} ${JSON.stringify(vide)}`);
          assert.deepEqual(entrees.map((e) => [e.type, e.action, e.avant, e.apres]), [['SOCIETE', 'MODIFICATION', { [champ]: RANGEE[champ] }, { [champ]: null }]], `${champ} ${JSON.stringify(vide)}`);
        }
      }
      // Les trois à la fois (le bouton « Revenir aux couleurs d'Iris » puis « Enregistrer ») : une entrée, trois champs.
      await remettre(RANGEE);
      const retour = await entreesDe(() => enregistrer({ couleurInterfaceFoncee: '', couleurInterfacePrincipale: '', couleurInterfaceAccent: '' }));
      assert.equal(retour.res.status, 200, JSON.stringify(retour.res.body));
      assert.deepEqual(await couleursEnBase(), VIDES);
      assert.deepEqual(retour.entrees.map((e) => [e.avant, e.apres]), [[RANGEE, VIDES]]);
      // Déjà vide : un nouvel envoi vide n'écrit rien.
      const encoreVide = await entreesDe(() => enregistrer({ couleurInterfaceAccent: null, couleurInterfaceFoncee: '' }));
      assert.deepEqual([encoreVide.res.status, encoreVide.entrees.length], [200, 0]);
      // Un corps sans les champs ne les touche pas.
      await remettre(RANGEE);
      await ok(enregistrer({ raisonSociale: 'TEST Société couleurs, autre raison sociale' }));
      assert.deepEqual(await couleursEnBase(), RANGEE);
      await remettre();
    });

    // Journal : la comparaison porte sur la valeur rangée. Écarte une entrée écrite pour un envoi qui ne diffère que par la casse.
    test('un envoi identique, ou qui ne diffère que par la casse, n’écrit aucune entrée', async () => {
      await remettre();
      await ok(enregistrer({ ...SAISIE }));
      for (const envoi of [RANGEE, SAISIE]) {
        const identique = await entreesDe(() => enregistrer({ ...envoi }));
        assert.deepEqual([identique.res.status, identique.entrees.length], [200, 0], JSON.stringify(envoi));
      }
      assert.deepEqual(await couleursEnBase(), RANGEE);
      await remettre();
    });

    // Message de format, mot pour mot. Chaque refus porte aussi un changement valide (raison sociale) et part sur une société qui
    // a déjà ses couleurs : rien n'est écrit, et un refus ne les remet pas à NULL. Lectures écartées : voir FORMES_REFUSEES.
    test('format : une valeur qui n’est pas #rrggbb est refusée en 400 au message exact, qui nomme le champ, sans rien écrire', async () => {
      await remettre(RANGEE);
      for (const champ of CHAMPS) {
        for (const forme of FORMES_REFUSEES) await saisieRefusee({ [champ]: forme }, refusFormat(champ), `${champ} = ${JSON.stringify(forme)}`);
      }
      assert.deepEqual(await couleursEnBase(), RANGEE, 'les couleurs enregistrées restent');
      await remettre();
    });

    // Contraste avec le blanc, bornes et messages : voir le jeu ADMISES_BLANC et REFUSEES_BLANC (lectures écartées en tête). Chaque
    // refus part avec une raison sociale changée, sur une société qui a déjà ses couleurs : rien n'est écrit.
    test('contraste avec le blanc : #767676 (4,54:1) admise comme principale et comme accent ; #777777 refusée en 400 au message exact (4,47:1, arrondi vers le bas), sans rien écrire ; comme couleur foncée, refusée au message du fond gris', async () => {
      for (const champ of ['couleurInterfacePrincipale', 'couleurInterfaceAccent']) {
        await remettre(RANGEE);
        for (const [couleur, rapport] of REFUSEES_BLANC) {
          await saisieRefusee({ [champ]: couleur }, refusContraste(champ, rapport, BLANC), `${champ} = ${couleur}`);
          // Majuscules : même refus, même message.
          await saisieRefusee({ [champ]: couleur.toUpperCase() }, refusContraste(champ, rapport, BLANC), `${champ} = ${couleur.toUpperCase()}`);
        }
        assert.deepEqual(await couleursEnBase(), RANGEE, `${champ} : les couleurs enregistrées restent`);
        for (const couleur of ADMISES_BLANC) {
          const { res, entrees } = await entreesDe(() => enregistrer({ [champ]: couleur }));
          assert.equal(res.status, 200, `${champ} = ${couleur} : ${JSON.stringify(res.body)}`);
          assert.equal((await couleursEnBase())[champ], couleur, `${champ} = ${couleur} en base`);
          assert.equal(entrees.length, 1, `${champ} = ${couleur} journalisée`);
        }
      }
      // Couleur foncée trop claire pour le blanc : refusée au message du fond gris, à son rapport avec #dde1e4 (point tranché le
      // 18-12-2026 : contrôle contre #dde1e4 seul ; jeu REFUSEES_BLANC_EN_FONCEE, lectures écartées en tête).
      await remettre(RANGEE);
      for (const [couleur, rapport] of REFUSEES_BLANC_EN_FONCEE) {
        await saisieRefusee({ couleurInterfaceFoncee: couleur }, refusContraste('couleurInterfaceFoncee', rapport, GRIS), `foncée = ${couleur}`);
      }
      assert.deepEqual(await couleursEnBase(), RANGEE);
      await remettre();
    });

    // « la couleur foncée doit aussi atteindre 4,5:1 avec #dde1e4 (fond du bouton secondaire, dont elle est le texte) » ; critère :
    // « #767676 (4,54:1) est acceptée comme accent ou principale ; comme couleur foncée, elle est refusée ». Jeu REFUSEES_GRIS et
    // ADMISES_FONCEE (lectures écartées en tête).
    test('contraste de la couleur foncée avec le fond gris des boutons secondaires (#dde1e4) : #767676 refusée (3,45:1), #646464 refusée (4,49:1), #636363 et #1b52f3 admises', async () => {
      await remettre(RANGEE);
      for (const [couleur, rapport] of REFUSEES_GRIS) {
        await saisieRefusee({ couleurInterfaceFoncee: couleur }, refusContraste('couleurInterfaceFoncee', rapport, GRIS), `foncée = ${couleur}`);
      }
      assert.deepEqual(await couleursEnBase(), RANGEE);
      for (const couleur of ADMISES_FONCEE) {
        const { res } = await entreesDe(() => enregistrer({ couleurInterfaceFoncee: couleur }));
        assert.equal(res.status, 200, `foncée = ${couleur} : ${JSON.stringify(res.body)}`);
        assert.equal((await couleursEnBase()).couleurInterfaceFoncee, couleur);
      }
      await remettre();
    });

    // « Les trois couleurs d'Iris passent » : la société peut les écrire telles quelles (choisies au sélecteur).
    test('les trois couleurs d’Iris sont admises chacune dans son champ', async () => {
      await remettre();
      const res = await ok(enregistrer({ ...COULEURS_IRIS }));
      assert.deepEqual(couleursDe(res), COULEURS_IRIS);
      assert.deepEqual(await couleursEnBase(), COULEURS_IRIS);
      await remettre();
    });

    // « un refus n'écrit rien (ni réglage ni journal) ». Une couleur refusée parmi trois, avec d'autres champs de la société
    // valides dans la même requête : ni les deux couleurs valides, ni la raison sociale, ni le journal ne sont écrits. Écarte une
    // écriture champ par champ, ou un contrôle fait après l'écriture des autres champs.
    test('une couleur refusée parmi trois n’écrit rien : ni les deux autres couleurs, ni les autres champs de la société, ni le journal', async () => {
      await remettre();
      await saisieRefusee({ couleurInterfaceFoncee: '#14532d', couleurInterfacePrincipale: '#7c2d12', couleurInterfaceAccent: '#777777', telephone: '02 31 00 00 01' },
        refusContraste('couleurInterfaceAccent', '4,47', BLANC), 'accent refusé parmi trois');
      await saisieRefusee({ couleurInterfaceFoncee: '#767676', couleurInterfacePrincipale: '#7c2d12', couleurInterfaceAccent: '#0077d7' },
        refusContraste('couleurInterfaceFoncee', '3,45', GRIS), 'foncée refusée parmi trois');
      await saisieRefusee({ couleurInterfaceFoncee: '#14532d', couleurInterfacePrincipale: 'bleu', couleurInterfaceAccent: '#0077d7' },
        refusFormat('couleurInterfacePrincipale'), 'principale mal formée parmi trois');
      assert.deepEqual(await couleursEnBase(), VIDES);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits (cadrage, périmètre 2 et 3 ; critère « Un administrateur non super administrateur, un compte métier et une clé
    // d'intégration ne peuvent pas modifier (refus existants) ; un compte métier et la clé company:read lisent les trois champs »)
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte une écriture des couleurs ouverte à l'administration (requireAdmin au lieu de requireSuperAdmin), un 403 qui écrirait
    // quand même, et une écriture par clé d'intégration, par la route de session ou par une route /api/v1.
    test('seul le super administrateur écrit les couleurs : l’administrateur, le directeur et chacun des autres comptes reçoivent 403, sans session 401, une clé d’intégration n’écrit rien', async () => {
      await remettre(RANGEE);
      const corps = { couleurInterfaceAccent: '#047857', couleurInterfaceFoncee: null };
      for (const cle of [...ADMINISTRATION, ...AUTRES_TYPES.map(([c]) => c)]) {
        await refuse(() => enregistrer(corps, par(cle)), 403, REFUS_ECRITURE, `PUT /api/company des couleurs par ${cle}`);
      }
      await refuse(() => enregistrer(corps, null), 401, 'Authentification requise', 'PUT /api/company des couleurs sans session');
      for (const nom of Object.keys(cles)) {
        await refuse(() => enregistrer(corps, cles[nom]), 401, 'Session expirée ou invalide', `PUT /api/company des couleurs par la clé ${nom}`);
        await refuse(() => request(app).put('/api/v1/company').set(cles[nom]).send(corps), 404, undefined, `PUT /api/v1/company des couleurs par la clé ${nom}`);
      }
      assert.deepEqual(await couleursEnBase(), RANGEE);
      await remettre();
    });

    // « Lecture par GET /api/company (tout compte connecté) et GET /api/v1/company (clé company:read), comme le reste de
    // l'identité : trois champs de plus, non sensibles. » Écarte des couleurs réservées à l'administration (l'interface de chaque
    // compte les applique), absentes de la route de la clé, ou lues par une clé sans company:read.
    test('chaque compte connecté et la clé company:read lisent les trois couleurs ; une clé sans company:read ne les lit pas', async () => {
      await remettre(RANGEE);
      for (const cle of ['SA', ...ADMINISTRATION, ...AUTRES_TYPES.map(([c]) => c)]) {
        assert.deepEqual(couleursDe(await ok(lire(par(cle)))), RANGEE, `GET /api/company par ${cle}`);
      }
      for (const nom of ['lecture', 'toutes']) {
        assert.deepEqual(couleursDe(await ok(request(app).get('/api/v1/company').set(cles[nom]))), RANGEE, `GET /api/v1/company par la clé ${nom}`);
      }
      const sansSociete = await request(app).get('/api/v1/company').set(cles.sansSociete);
      assert.equal(sansSociete.status, 403, JSON.stringify(sansSociete.body));
      assert.equal(sansSociete.body?.error, 'Scope requis : company:read');
      assert.ok(!sansSociete.text.includes(RANGEE.couleurInterfaceAccent), 'aucune couleur rendue');
      // Vides : lues vides (null), et non remplacées par les couleurs d'Iris (l'écran affiche la couleur d'Iris d'un réglage vide).
      await remettre();
      assert.deepEqual(couleursDe(await ok(lire(par('TECH')))), VIDES);
      assert.deepEqual(couleursDe(await ok(request(app).get('/api/v1/company').set(cles.lecture))), VIDES);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Hors périmètre : PDF et identités figées inchangés (`couleurPrimaire`), `couleurSecondaire` ni retirée ni branchée
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte des couleurs de l'interface qui changeraient la couleur des documents ou la couleur secondaire, et un contrôle de
    // contraste étendu aux deux couleurs de marque (elles gardent leur seul contrôle de format, inchangé).
    test('les couleurs de l’interface ne changent ni la couleur des documents PDF ni la couleur secondaire, qui gardent leur seul contrôle de format', async () => {
      await remettre();
      await prisma.$executeRawUnsafe(`UPDATE "CompanySettings" SET "couleurPrimaire" = '#1e3a8a', "couleurSecondaire" = '#f59e0b' WHERE "id" = 'singleton'`);
      await ok(enregistrer({ ...SAISIE }));
      const apres = await ligneSociete();
      assert.deepEqual([apres.couleurPrimaire, apres.couleurSecondaire], ['#1e3a8a', '#f59e0b'], 'couleurs de marque intactes');
      // Une couleur des documents claire reste admise (aucun contraste exigé), comme avant le lot.
      const res = await ok(enregistrer({ couleurPrimaire: '#FFFF00', couleurSecondaire: '#ffffff' }));
      assert.deepEqual([res.couleurPrimaire, res.couleurSecondaire], ['#ffff00', '#ffffff']);
      assert.deepEqual(await couleursEnBase(), RANGEE, 'les couleurs de l’interface ne suivent pas celles des documents');
      await prisma.$executeRawUnsafe(`UPDATE "CompanySettings" SET "couleurPrimaire" = '#1e3a8a', "couleurSecondaire" = '#f59e0b' WHERE "id" = 'singleton'`);
      await remettre();
    });
  });
}
