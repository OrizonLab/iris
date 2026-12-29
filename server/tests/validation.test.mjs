// Tests unitaires des règles de saisie et des calculs : ils APPELLENT les fonctions
// exportées par le serveur compilé (dist/index.js) et vérifient ce qu'elles renvoient.
// Aucune base de données n'est nécessaire.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test, { describe } from 'node:test';
import { Readable } from 'node:stream';
import util from 'node:util';
import express from 'express';
import request from 'supertest';

const {
  app,
  clientPayload, contactPayload, sitePayload, companySettingsPayload,
  fuseauHoraireEntrepriseValide, jourCivilEntreprise, aujourdHuiEntreprise,
  anneeEntreprise, dateEmissionEstFuture, dateDemandeCurative, dateHeuresIntervention,
  periodBounds, weekBoundsFrom,
  cataloguePayload, catalogueExtraPayload, catalogueFamily,
  computeChantierMetrics, voitRentabilite, peutVoirFinance,
  parseBareme, serialiseBareme, validerBareme,
  arrondiCommercialLigneHt, centimesTtcLigne, devisPayload,
  libelleComptableValide, alerteGenerationVisites,
} = await import('../dist/index.js');
// Garde des journaux du gestionnaire final d'Express (lot des failles des dépendances) : module compilé, que
// dist/index.js n'exporte pas.
const { erreurReduite, transmettreErreurReduite } = await import('../dist/src/http/erreurReduite.js');
// Barème progressif des commissions, en décimal exact (lot (i), sous-lot I-2a-2 ; commissions/bareme.ts), que dist/index.js n'exporte
// pas : il remplace commissionBaremeProgressif (ancien calcul en flottants, commissions/metier.ts), retiré par le sous-lot I-3c-2.
const { commissionExacte, tranchesExactes } = await import('../dist/src/domaines/commissions/bareme.js');
const { Prisma } = await import('@prisma/client');
const commissionDe = (base, bareme) => commissionExacte(new Prisma.Decimal(String(base)), tranchesExactes(bareme)).toString();

test('date demandée : défaut selon le jour civil entreprise à minuit et format français strict', () => {
  // Wallis voit déjà le 1er mars tandis que le serveur UTC voit encore février.
  const now = new Date('2026-02-28T23:30:00.000Z');
  assert.equal(dateDemandeCurative(undefined, 'Pacific/Wallis', now), '2026-03-01T00:00:00.000Z');
  assert.equal(dateDemandeCurative('28-02-2026', 'Pacific/Wallis', now), '2026-02-28T00:00:00.000Z');
  // À 13 h UTC Wallis est déjà au 1er mars, Paris et UTC sont encore au 28 février :
  // un repli silencieux sur Paris/UTC doit refuser à tort la date de Wallis.
  const instantDiscriminant = new Date('2026-02-28T13:00:00.000Z');
  assert.equal(dateDemandeCurative('01-03-2026', 'Pacific/Wallis', instantDiscriminant), '2026-03-01T00:00:00.000Z');
  assert.equal(dateDemandeCurative('01-03-2026', 'Europe/Paris', instantDiscriminant), null);
  for (const value of ['2026-02-28', '2026-02-28T00:00:00Z', '29-02-2026', ' 28-02-2026', '', null]) {
    assert.equal(dateDemandeCurative(value, 'Pacific/Wallis', now), null);
  }
});

test('date des heures SAV : jour civil de la société admis, lendemain refusé, quel que soit le fuseau du serveur', () => {
  // À 13 h UTC, Wallis est déjà au 1er mars ; Paris et UTC sont encore au 28 février.
  const instant = new Date('2026-02-28T13:00:00.000Z');
  assert.equal(dateHeuresIntervention('01-03-2026', 'Pacific/Wallis', instant), '2026-03-01T00:00:00.000Z');
  assert.equal(dateHeuresIntervention('01-03-2026', 'Europe/Paris', instant), null);
  // À 5 h UTC, Tahiti est encore au 27 février : le 28, déjà commencé en UTC, y reste futur.
  const matin = new Date('2026-02-28T05:00:00.000Z');
  assert.equal(dateHeuresIntervention('28-02-2026', 'Pacific/Tahiti', matin), null);
  assert.equal(dateHeuresIntervention('27-02-2026', 'Pacific/Tahiti', matin), '2026-02-27T00:00:00.000Z');
  for (const value of ['31-02-2026', '', null, 12]) assert.equal(dateHeuresIntervention(value, 'Europe/Paris', instant), null);
});

test('le libellé comptable refuse les contrôles CR, LF, TAB, NUL et DEL sans rejeter les accents', () => {
  assert.equal(libelleComptableValide('Ventes, pose; et entretien'), true);
  assert.equal(libelleComptableValide('Libellé d’entretien'), true);
  for (const controle of ['\r', '\n', '\t', '\u0000', '\u001f', '\u007f']) {
    assert.equal(libelleComptableValide(`Avant${controle}Après`), false);
    assert.equal(libelleComptableValide(`Avant${controle}`), false);
  }
});

test('limite les corps JSON à 5 Mo avec erreur 413 JSON même sans connexion à la base', async () => {
  const reponse = await request(app).post('/api/comptabilite/importer').set('Content-Type', 'application/json')
    .send(JSON.stringify({ lignes: [{ code: '899990', libelle: 'X'.repeat(5 * 1024 * 1024), nature: 'ACTIF' }] }));
  assert.equal(reponse.status, 413);
  assert.match(reponse.headers['content-type'], /application\/json/);
  assert.match(reponse.body.error, /volumineux|taille/i);
});

// Garde des journaux du gestionnaire final d'Express (cadrage du lot des failles des dépendances, 14-11-2026, point 3 du
// périmètre ; N7, puis C2 et N2 du contrôle du cadrage). Express 5.3 journalise l'erreur entière (`console.error(err)`),
// là où Express 5.2 n'en journalisait que la pile. Le dernier gestionnaire d'erreurs d'Iris lui transmet une copie
// réduite : la même pile, et seulement ce que `finalhandler` lit pour fixer la réponse (`status`, `statusCode`,
// `headers`), en propriétés non énumérables. La réponse ne change pas ; le journal redevient la pile seule, sans le corps
// brut d'un JSON mal formé (`body`), les détails Prisma (`meta`), une `cause` ni aucune autre propriété. Pour un JSON mal
// formé, la tête de pile et le message, où JSON.parse cite le corps ou un extrait, sont remplacés par un texte fixe (audit
// interne de #544, N1).
const tourDeBoucle = () => new Promise((resolve) => setImmediate(resolve));

test('un JSON mal formé reçoit toujours 400, et le gestionnaire final d’Express n’en journalise que la pile, sans le corps brut', async () => {
  const temoin = `TEMOIN-${randomUUID()}`;
  // Le témoin est placé loin de la position fautive (le « x ») : le message de JSON.parse ne cite qu'un extrait autour
  // d'elle (ou le corps entier s'il est court), et le témoin ne peut donc atteindre le journal que par le corps brut.
  const corps = `{"a": x, "remplissage":"${'r'.repeat(200)}", "jeton":"${temoin}"}`;
  const messageNatif = (() => { try { JSON.parse(corps); return null; } catch (erreur) { return erreur.message; } })();
  assert.ok(messageNatif && !messageNatif.includes(temoin), `précondition : l’extrait cité par JSON.parse ne contient pas le témoin (${messageNatif})`);

  const journal = [];
  const consoleError = console.error;
  const environnement = app.get('env');
  let reponse;
  // Express ne journalise pas quand l'environnement de l'application vaut `test` : production le temps du test.
  app.set('env', 'production');
  console.error = (...args) => { journal.push(args); };
  try {
    reponse = await request(app).post('/api/clients').set('Content-Type', 'application/json').send(corps);
    // `finalhandler` journalise par `setImmediate`, souvent après l'arrivée de la réponse : on attend l'entrée (dix tours
    // au plus), puis un tour de plus, pour qu'une entrée tardive n'échappe pas au test ni ne tombe dans le suivant.
    for (let tour = 0; tour < 10 && journal.length === 0; tour += 1) await tourDeBoucle();
    await tourDeBoucle();
  } finally {
    console.error = consoleError;
    app.set('env', environnement);
  }

  // Réponse inchangée : 400, page d'erreur de `finalhandler` en production, ni pile ni corps.
  assert.equal(reponse.status, 400);
  assert.match(reponse.headers['content-type'], /^text\/html/);
  assert.equal(reponse.headers['content-security-policy'], "default-src 'none'");
  assert.equal(reponse.headers['x-content-type-options'], 'nosniff');
  assert.match(reponse.text, /<pre>Bad Request<\/pre>/);
  assert.ok(!reponse.text.includes(temoin), 'le témoin ne doit pas revenir dans la réponse');

  // Journal : une entrée (un journal vide ferait passer le test à tort), l'erreur réduite, imprimée comme sa seule pile.
  assert.equal(journal.length, 1, `une entrée attendue au journal du gestionnaire final, reçu : ${journal.length}`);
  assert.equal(journal[0].length, 1, 'une seule valeur journalisée');
  const [journalisee] = journal[0];
  assert.match(journalisee.stack, /^SyntaxError: JSON mal formé \(extrait du corps non journalisé\)\n\s+at /);
  const texte = util.format(...journal[0]);
  assert.equal(texte, journalisee.stack, 'le journal est la pile seule, sans propriété imprimée à sa suite');
  assert.ok(!texte.includes(temoin), 'le corps brut de la requête ne doit pas être journalisé');
  assert.ok(!texte.includes('body:'), 'aucune propriété `body` journalisée');
  // Ce que reçoit console.error, et non seulement ce qu'il imprime : ni propriété `body`, même cachée, ni témoin dans les
  // propriétés non énumérables (qu'un autre journal que la console pourrait sérialiser).
  assert.equal('body' in journalisee, false, 'la valeur journalisée ne porte pas de propriété `body`');
  assert.ok(!util.inspect(journalisee, { showHidden: true, depth: Infinity }).includes(temoin), 'témoin absent des propriétés cachées de la valeur journalisée');
});

// Audit interne de la PR #544 (auditeur-droits-securite, T1) : l'erreur d'un JSON mal formé naît dans body-parser, avant
// toutes les routes ; elle ne prouve donc pas la place de la garde après les routes (N2 du contrôle du cadrage). Une erreur
// née en essayant les routes, ici le décodage du paramètre de GET /api/clients/:id (avant requireAuth, sans base), ne passe
// par la garde que si celle-ci est montée après elles : sinon Express 5.3 imprime `status: 400` à la suite de la pile.
test('une erreur née en essayant les routes (paramètre mal encodé) passe aussi par la garde : 400, journal réduit à la pile', async () => {
  const journal = [];
  const consoleError = console.error;
  const environnement = app.get('env');
  let reponse;
  app.set('env', 'production');
  console.error = (...args) => { journal.push(args); };
  try {
    reponse = await request(app).get('/api/clients/%E0%A4%A');
    for (let tour = 0; tour < 10 && journal.length === 0; tour += 1) await tourDeBoucle();
    await tourDeBoucle();
  } finally {
    console.error = consoleError;
    app.set('env', environnement);
  }

  assert.equal(reponse.status, 400);
  assert.match(reponse.text, /<pre>Bad Request<\/pre>/);
  assert.equal(journal.length, 1, `une entrée attendue au journal du gestionnaire final, reçu : ${journal.length}`);
  assert.equal(journal[0].length, 1, 'une seule valeur journalisée');
  const [journalisee] = journal[0];
  assert.match(journalisee.stack, /^URIError: Failed to decode param/);
  assert.equal(util.format(...journal[0]), journalisee.stack, 'le journal est la pile seule, sans `status` imprimé à sa suite');
});

// Message que body-parser (express.json(), sans Iris) donne au corps : précondition des cas ci-dessous, pour qu'un test
// ne passe pas à vide si le message natif cessait de citer le corps.
const messageDuParseurJson = (corps) => new Promise((resolve) => {
  const requete = Readable.from([Buffer.from(corps)]);
  requete.method = 'POST';
  requete.headers = { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(corps)) };
  express.json()(requete, {}, (erreur) => resolve(erreur ? { type: erreur.type, message: erreur.message } : null));
});

// Audit interne de la PR #544 (auditeur-droits-securite, N1, traité dans le code) : JSON.parse cite en entier un corps de
// moins de 21 caractères, et un extrait d'une dizaine de caractères autour de la faute dans un corps plus long ; le mode
// strict de body-parser (corps qui ne commence ni par « { » ni par « [ ») cite de même un extrait. La garde remplace ce
// message par un texte fixe : ni le jeton ni son extrait n'atteignent le journal.
test('un JSON mal formé ne laisse au journal ni le corps court entier ni l’extrait cité autour de la faute, mode strict compris', async () => {
  const cas = [
    { corps: '{"token":TEMOIN-1}', citeLeCorpsEntier: true },
    { corps: '{"email":"secours@iris.test","token":TEMOIN-LONG-jeton-de-secours-au-moins-32-caracteres}', citeLeCorpsEntier: false },
    { corps: '"TEMOIN-STRICT-jeton-de-secours"', citeLeCorpsEntier: false },
  ];
  const consoleError = console.error;
  const environnement = app.get('env');
  for (const { corps, citeLeCorpsEntier } of cas) {
    const natif = await messageDuParseurJson(corps);
    assert.equal(natif?.type, 'entity.parse.failed', `précondition : ${corps} refusé par body-parser`);
    assert.ok(natif.message.includes('TEMOIN'), `précondition : le message de body-parser cite le jeton (${natif.message})`);
    assert.equal(natif.message.includes(corps), citeLeCorpsEntier, `précondition : corps ${citeLeCorpsEntier ? 'cité en entier' : 'cité par extrait'} (${natif.message})`);
    const journal = [];
    let reponse;
    app.set('env', 'production');
    console.error = (...args) => { journal.push(args); };
    try {
      reponse = await request(app).post('/api/auth/break-glass').set('Content-Type', 'application/json').send(corps);
      for (let tour = 0; tour < 10 && journal.length === 0; tour += 1) await tourDeBoucle();
      await tourDeBoucle();
    } finally {
      console.error = consoleError;
      app.set('env', environnement);
    }
    assert.equal(reponse.status, 400, corps);
    assert.equal(journal.length, 1, corps);
    const texte = util.format(...journal[0]);
    assert.match(texte, /^SyntaxError: JSON mal formé \(extrait du corps non journalisé\)\n\s+at /);
    assert.equal(texte, journal[0][0].stack, 'le journal est la pile seule');
    assert.ok(!texte.includes('TEMOIN'), `ni corps ni extrait au journal : ${texte.split('\n')[0]}`);
  }
});

describe('Garde des journaux : copie réduite de l’erreur transmise au gestionnaire final d’Express', () => {
  // Une propriété ajoutée à la copie (même non énumérable : `[cause]` est imprimé par Node) ou imprimée à la suite de la
  // pile ferait apparaître le témoin ou différer l'impression de la pile.
  const sansTemoin = (copie, temoin) => {
    for (const options of [{}, { showHidden: true, depth: Infinity }]) {
      assert.ok(!util.inspect(copie, options).includes(temoin), `témoin absent de util.inspect(copie, ${JSON.stringify(options)})`);
    }
  };

  test('une erreur ne garde ni corps, ni détails Prisma, ni cause, ni autre propriété : même pile, même message, aucune trace du témoin', () => {
    const temoin = `TEMOIN-${randomUUID()}`;
    const erreur = new Error('Requête refusée', { cause: new Error(`${temoin}-cause`) });
    Object.assign(erreur, { body: `{"jeton":"${temoin}-body"}`, meta: { cible: `${temoin}-meta` }, autre: `${temoin}-autre` });
    const pile = erreur.stack;
    const copie = erreurReduite(erreur);
    assert.notEqual(copie, erreur, 'une copie, et non l’erreur elle-même');
    for (const cle of ['body', 'meta', 'cause', 'autre']) assert.equal(cle in copie, false, `${cle} absent de la copie`);
    assert.equal(copie.stack, pile);
    assert.equal(copie.message, 'Requête refusée');
    assert.equal(Object.prototype.propertyIsEnumerable.call(copie, 'message'), false, 'message non énumérable');
    assert.deepEqual(Object.keys(copie), []);
    sansTemoin(copie, temoin);
    assert.equal(util.inspect(copie), pile, 'imprimée, la copie n’est que sa pile');
    // Copie, et non réduction en place : l'erreur d'origine reste entière pour qui la tient encore.
    assert.equal(erreur.body, `{"jeton":"${temoin}-body"}`);
    assert.equal(erreur.cause.message, `${temoin}-cause`);
  });

  test('statut, code et en-têtes de la réponse conservés et lisibles, mais non énumérables', () => {
    const temoin = `TEMOIN-${randomUUID()}`;
    // `status` et `statusCode` distincts : une copie qui prendrait l'un pour l'autre échoue ici.
    const erreur = Object.assign(new Error('Trop de requêtes'), { status: 429, statusCode: 503, headers: { 'Retry-After': '120' }, body: temoin });
    const copie = erreurReduite(erreur);
    assert.equal(copie.status, 429);
    assert.equal(copie.statusCode, 503);
    assert.deepEqual(copie.headers, { 'Retry-After': '120' });
    assert.deepEqual(Object.keys(copie), [], 'aucune propriété énumérable, que console.error imprimerait');
    for (const cle of ['status', 'statusCode', 'headers']) {
      assert.equal(Object.getOwnPropertyDescriptor(copie, cle)?.enumerable, false, `${cle} non énumérable`);
    }
    assert.equal('body' in copie, false);
    sansTemoin(copie, temoin);
    assert.equal(util.inspect(copie), erreur.stack, 'ni statut ni en-têtes imprimés à la suite de la pile');
  });

  test('une SyntaxError de body-parser garde les cadres de sa pile et son statut 400, sans le corps, ni le type, ni l’extrait de son message', () => {
    const temoin = `TEMOIN-${randomUUID()}`;
    const corps = `{"a": x, "remplissage":"${'r'.repeat(200)}", "jeton":"${temoin}"}`;
    let erreur;
    try { JSON.parse(corps); } catch (e) { erreur = e; }
    // Propriétés que body-parser (`lib/read.js`) et http-errors posent sur l'erreur d'un JSON mal formé.
    Object.assign(erreur, { expose: true, statusCode: 400, status: 400, body: corps, type: 'entity.parse.failed' });
    const copie = erreurReduite(erreur);
    assert.match(erreur.stack.split('\n')[0], /^SyntaxError: Unexpected token 'x'/);
    assert.equal(copie.stack.split('\n')[0], 'SyntaxError: JSON mal formé (extrait du corps non journalisé)');
    assert.equal(copie.message, 'JSON mal formé (extrait du corps non journalisé)');
    assert.deepEqual(copie.stack.split('\n').slice(1), erreur.stack.split('\n').slice(1), 'mêmes cadres de pile');
    assert.equal(copie.status, 400);
    assert.equal(copie.statusCode, 400);
    for (const cle of ['body', 'type', 'expose']) assert.equal(cle in copie, false, `${cle} absent de la copie`);
    assert.deepEqual(Object.keys(copie), []);
    sansTemoin(copie, temoin);
  });

  test('un objet sans pile reçoit String(objet) pour pile, et garde son statut', () => {
    const temoin = `TEMOIN-${randomUUID()}`;
    const objet = { status: 404, body: temoin };
    const copie = erreurReduite(objet);
    assert.equal(copie.stack, '[object Object]');
    assert.equal(copie.status, 404);
    assert.equal('body' in copie, false);
    assert.deepEqual(Object.keys(copie), []);
    sansTemoin(copie, temoin);
    // Un `toString` propre à l'objet : la pile vient bien de String(objet), et non d'un texte fixe.
    const nomme = { statusCode: 410, detail: temoin, toString() { return 'Ressource retirée (TEST)'; } };
    const copieNommee = erreurReduite(nomme);
    assert.equal(copieNommee.stack, 'Ressource retirée (TEST)');
    assert.equal(copieNommee.statusCode, 410);
    assert.equal('detail' in copieNommee, false);
    assert.deepEqual(Object.keys(copieNommee), []);
    sansTemoin(copieNommee, temoin);
  });

  test('null, undefined, une chaîne et un nombre passent tels quels', () => {
    assert.equal(erreurReduite(null), null);
    assert.equal(erreurReduite(undefined), undefined);
    assert.equal(erreurReduite('Refus en texte (TEST)'), 'Refus en texte (TEST)');
    assert.equal(erreurReduite(42), 42);
  });

  // N1 du rapport du redacteur-tests, traité dans le code : `String(objet)` lève une exception pour un objet sans prototype
  // (ou dont le `toString` échoue). Levée dans la garde, elle remplacerait l'erreur transmise et changerait le statut de
  // la réponse (500 au lieu du statut d'origine) : la garde ne doit jamais lever.
  test('un objet sans prototype, ou dont le toString échoue, est réduit sans exception : pile « [object Object] », statut conservé', () => {
    const temoin = `TEMOIN-${randomUUID()}`;
    const sansPrototype = Object.assign(Object.create(null), { status: 404, body: temoin });
    let copie;
    assert.doesNotThrow(() => { copie = erreurReduite(sansPrototype); });
    assert.equal(copie.stack, '[object Object]');
    assert.equal(copie.status, 404);
    assert.equal('body' in copie, false);
    assert.deepEqual(Object.keys(copie), []);
    sansTemoin(copie, temoin);
    const toStringEnEchec = { statusCode: 409, body: temoin, toString() { throw new Error('toString en échec (TEST)'); } };
    let copieEnEchec;
    assert.doesNotThrow(() => { copieEnEchec = erreurReduite(toStringEnEchec); });
    assert.equal(copieEnEchec.stack, '[object Object]');
    assert.equal(copieEnEchec.statusCode, 409);
    assert.equal('body' in copieEnEchec, false);
    sansTemoin(copieEnEchec, temoin);
  });

  // N2 du rapport du redacteur-tests, traité dans le code : une fonction porte des propriétés comme un objet ; passée telle
  // quelle, `console.error` les imprimerait (`[Function] { body: … }`). Elle est réduite comme un objet.
  test('une fonction transmise comme erreur est réduite comme un objet : copie Error, statut conservé, sans ses propriétés', () => {
    const temoin = `TEMOIN-${randomUUID()}`;
    const fonction = Object.assign(function refusDeTest() {}, { status: 418, body: temoin });
    const copie = erreurReduite(fonction);
    assert.notEqual(copie, fonction);
    assert.ok(copie instanceof Error, 'la copie est une Error');
    assert.equal(copie.status, 418);
    assert.equal('body' in copie, false);
    assert.deepEqual(Object.keys(copie), []);
    sansTemoin(copie, temoin);
  });

  test('le dernier gestionnaire a quatre paramètres, comme tout gestionnaire d’erreurs d’Express, et transmet la copie réduite', () => {
    // Express ne passe une erreur qu'aux gestionnaires déclarés avec quatre paramètres ; à trois, il serait sauté.
    assert.equal(transmettreErreurReduite.length, 4);
    const temoin = `TEMOIN-${randomUUID()}`;
    const erreur = Object.assign(new Error('Refus (TEST)'), { status: 400, statusCode: 400, body: temoin });
    const transmis = [];
    transmettreErreurReduite(erreur, {}, {}, (...args) => { transmis.push(args); });
    assert.equal(transmis.length, 1, 'next appelé une fois');
    assert.equal(transmis[0].length, 1, 'next appelé avec la seule erreur réduite');
    const [copie] = transmis[0];
    assert.notEqual(copie, erreur);
    assert.equal(copie.stack, erreur.stack);
    assert.equal(copie.status, 400);
    assert.equal('body' in copie, false);
    sansTemoin(copie, temoin);
  });
});

describe('Fiche client', () => {
  test('la raison sociale est obligatoire à la création', () => {
    assert.throws(() => clientPayload({}, true), /raison sociale est obligatoire/);
    assert.deepEqual(clientPayload({ raisonSociale: '  Société Test  ' }, true).raisonSociale, 'Société Test');
  });

  test('le SIREN doit faire exactement neuf chiffres', () => {
    assert.equal(clientPayload({ raisonSociale: 'X', siren: '123456789' }, true).siren, '123456789');
    assert.throws(() => clientPayload({ raisonSociale: 'X', siren: '1234' }, true), /SIREN/);
    assert.throws(() => clientPayload({ raisonSociale: 'X', siren: 'ABCDEFGHI' }, true), /SIREN/);
  });

  test('un SIREN saisi avec des espaces reste accepté', () => {
    // Format usuel sur un extrait Kbis : « 123 456 789 ».
    assert.equal(clientPayload({ raisonSociale: 'X', siren: '123 456 789' }, true).siren, '123456789');
  });

  test("l'e-mail est normalisé et validé", () => {
    assert.equal(clientPayload({ raisonSociale: 'X', email: '  Contact@Exemple.FR ' }, true).email, 'contact@exemple.fr');
    assert.throws(() => clientPayload({ raisonSociale: 'X', email: 'pas-un-email' }, true), /email/);
  });

  test('une modification ne touche que les champs envoyés', () => {
    const data = clientPayload({ telephone: '0102030405' });
    assert.deepEqual(Object.keys(data), ['telephone']);
  });

  // Lot FE-1c (cadrage FE-1 v2, « FE-1c » ; contrat commun du lot) : le type de client remplace la case « pas de SIRET » du
  // lot 6a-2 bis, retirée ; un `sansSiret` envoyé est refusé quelle que soit sa valeur (choix par défaut 11, à confirmer).
  test('la case « pas de SIRET », retirée, est refusée quelle que soit sa valeur ; le type de client est l’un des six, et un particulier n’a pas de SIREN à la création', () => {
    for (const valeur of [true, false, 'oui', 1, 0, null, {}]) {
      assert.throws(() => clientPayload({ raisonSociale: 'X', sansSiret: valeur }, true), /^Error: Le champ sansSiret n’existe plus : choisissez le type de client \(typeClient\)\.$/);
      assert.throws(() => clientPayload({ sansSiret: valeur }), /^Error: Le champ sansSiret n’existe plus : choisissez le type de client \(typeClient\)\.$/);
    }
    for (const typeClient of ['B2B_FRANCE', 'B2B_UE', 'B2B_HORS_UE', 'PARTICULIER', 'ENTITE_PUBLIQUE', 'ASSOCIATION']) {
      assert.equal(clientPayload({ raisonSociale: 'X', typeClient }, true).typeClient, typeClient);
    }
    // Sans type, la requête ne porte pas le type : la base pose B2B_FRANCE à la création, la fiche garde le sien à la modification.
    assert.equal('typeClient' in clientPayload({ raisonSociale: 'X' }, true), false);
    for (const typeClient of ['AUTRE', 'b2b_france', 'Particulier', 1, true]) {
      assert.throws(() => clientPayload({ raisonSociale: 'X', typeClient }, true), /^Error: Type de client inconnu : choisissez B2B France, B2B UE, B2B hors UE, Particulier, Entité publique ou Association\.$/, JSON.stringify(typeClient));
    }
    assert.throws(() => clientPayload({ raisonSociale: 'X', typeClient: 'PARTICULIER', siren: '123 456 789' }, true), /^Error: Un client particulier n’a pas de SIREN : videz le SIREN ou choisissez un autre type de client\.$/);
    assert.equal(clientPayload({ raisonSociale: 'X', typeClient: 'PARTICULIER', siren: '' }, true).siren, null);
    assert.throws(() => clientPayload({ typeClient: 'PARTICULIER' }, true), /nom complet est obligatoire/);
    // À la modification, la contradiction se juge sur la fiche entière, sous verrou, par la route.
    assert.deepEqual(clientPayload({ typeClient: 'PARTICULIER' }), { typeClient: 'PARTICULIER' });
  });

  // Lot FE-1c, contrat, « Normalisation » : SIRET et SIREN sans espaces, points ni tirets ; TVA en majuscules sans espaces ;
  // adresse électronique de facturation sans espaces de bord, casse gardée ; une saisie vide vaut null.
  test('SIRET, TVA et adresse électronique de facturation sont normalisés, une saisie vide vaut null', () => {
    const data = clientPayload({ raisonSociale: 'X', siren: '845 845 845', siret: '845.845.845-00017', tvaIntra: ' fr27 845845845 ', adresseFacturationElectronique: '  845845845_Achats ' }, true);
    assert.deepEqual([data.siren, data.siret, data.tvaIntra, data.adresseFacturationElectronique], ['845845845', '84584584500017', 'FR27845845845', '845845845_Achats']);
    assert.deepEqual(clientPayload({ siret: '', tvaIntra: '  ', adresseFacturationElectronique: '' }), { siret: null, tvaIntra: null, adresseFacturationElectronique: null });
    assert.throws(() => clientPayload({ siret: '8458458450001' }), /^Error: Le SIRET du client doit contenir 14 chiffres\.$/);
    assert.throws(() => clientPayload({ tvaIntra: 'GB123456789' }), /^Error: Le numéro de TVA intracommunautaire du client est mal formé/);
    assert.throws(() => clientPayload({ adresseFacturationElectronique: '845845845@exemple' }), /^Error: L’adresse électronique de facturation du client est mal formée/);
    assert.throws(() => clientPayload({ raisonSociale: 'X', siret: '84584584500017' }, true), /^Error: Un SIRET suppose le SIREN du client/);
  });

  // Lot FE-1c, contrat, « Messages de refus » et « Contrôle sur l'état final ». Les contraintes de la base doublent une partie de
  // ces règles, et le filet de l'API (messageContrainteClient) rend alors le même message : par l'API, un contrôle retiré du
  // serveur resterait invisible pour le SIRET d'un autre SIREN, le SIREN d'un particulier et la longueur ou les caractères de
  // l'adresse. Ils sont donc prouvés ici, sur les fonctions elles-mêmes (modules compilés). Écarte : SIRET jugé sur 13 ou 15
  // chiffres, ou sur ses 8 ou 10 premiers chiffres ; adresse de 126 caractères admise, accent admis ; `SIREN_` admis ; filet qui
  // confondrait deux contraintes.
  test('état final de l’identité : chaque règle refuse au message exact, sans compter sur les contraintes de la base ; le filet des contraintes rend le message de chacune', async () => {
    const metier = await import('../dist/src/domaines/clients/metier.js');
    const { verifierIdentiteFiscaleClient: verifier, messageContrainteClient, changementIdentiteFiscale } = metier;
    const siren = '845845845';
    const base = { typeClient: 'B2B_FRANCE', siren, siret: null, adresseFacturationElectronique: null };
    const refus = (etat, message) => assert.throws(() => verifier({ ...base, ...etat }), (e) => e instanceof Error && e.message === message, JSON.stringify(etat));
    refus({ typeClient: 'PARTICULIER' }, metier.REFUS_PARTICULIER_SIREN);
    refus({ siren: null, siret: `${siren}00017` }, metier.REFUS_SIRET_SANS_SIREN);
    for (const siret of ['84584584600017', '94584584500017', '84584584000017']) refus({ siret }, metier.REFUS_SIRET_AUTRE_SIREN);
    refus({ siren: null, adresseFacturationElectronique: `${siren}_X` }, metier.REFUS_ADRESSE_FACTURATION_SANS_SIREN);
    for (const adresse of [`${siren}_`, `${siren}ACHATS`, `${siren}-ACHATS`, '845845846', `${siren.slice(0, 8)}_X`, `ACHATS_${siren}`]) {
      refus({ adresseFacturationElectronique: adresse }, metier.REFUS_ADRESSE_FACTURATION_SIREN);
    }
    // Témoins admis : particulier sans SIREN, SIRET et adresse qui portent le SIREN.
    for (const etat of [{ typeClient: 'PARTICULIER', siren: null }, { siret: `${siren}00017` }, { adresseFacturationElectronique: siren }, { adresseFacturationElectronique: `${siren}_A` }, { siren: null }]) {
      assert.doesNotThrow(() => verifier({ ...base, ...etat }), JSON.stringify(etat));
    }
    // À la création, les mêmes règles, avant toute écriture.
    assert.throws(() => clientPayload({ raisonSociale: 'X', siren, siret: '84584584600017' }, true), (e) => e.message === metier.REFUS_SIRET_AUTRE_SIREN);
    assert.throws(() => clientPayload({ raisonSociale: 'X', typeClient: 'PARTICULIER', siren }, true), (e) => e.message === metier.REFUS_PARTICULIER_SIREN);
    // Adresse : 125 caractères admis, 126 refusés ; caractère accentué, barre ou espace refusés, même précédés du SIREN.
    const adresse125 = `${siren}_${'A'.repeat(115)}`;
    assert.equal(adresse125.length, 125);
    assert.equal(clientPayload({ adresseFacturationElectronique: adresse125 }).adresseFacturationElectronique, adresse125);
    for (const adresse of [`${adresse125}A`, `${siren}_é`, `${siren}_A/B`, `${siren}_A B`]) {
      assert.throws(() => clientPayload({ adresseFacturationElectronique: adresse }), (e) => e.message === metier.REFUS_ADRESSE_FACTURATION, `${adresse.length} caractères`);
    }
    // SIRET de 13 ou 15 chiffres : le message du format, et non celui du SIREN.
    for (const siret of [`${siren}0001`, `${siren}000170`]) assert.throws(() => clientPayload({ siret }), (e) => e.message === metier.REFUS_SIRET_CLIENT, siret);
    // Filet : chaque contrainte nommée rend son message ; une autre erreur, aucun.
    assert.equal(messageContrainteClient('violates check constraint "Client_typeClient_siren_check"'), metier.REFUS_PARTICULIER_SIREN);
    assert.equal(messageContrainteClient('violates check constraint "Client_typeClient_check"'), metier.REFUS_TYPE_CLIENT);
    assert.equal(messageContrainteClient('violates check constraint "Client_siret_check"'), metier.REFUS_SIRET_AUTRE_SIREN);
    assert.equal(messageContrainteClient('violates check constraint "Client_adresseFacturationElectronique_check"'), metier.REFUS_ADRESSE_FACTURATION);
    assert.equal(messageContrainteClient('violates check constraint "ClientSite_codePays_check"'), metier.REFUS_CODE_PAYS);
    assert.equal(messageContrainteClient('violates check constraint "Client_siren_check"'), null);
    // Changement d'identité : les seules clés envoyées qui changent, avant et après ; rien quand tout est identique.
    const fiche = { typeClient: 'B2B_FRANCE', siren, siret: null, tvaIntra: 'FR27845845845', adresseFacturationElectronique: siren };
    assert.equal(changementIdentiteFiscale({ typeClient: 'B2B_FRANCE', siren, tvaIntra: 'FR27845845845', nomCommercial: 'Y' }, fiche), null);
    assert.deepEqual(changementIdentiteFiscale({ siren, siret: `${siren}00017`, adresseFacturationElectronique: null, raisonSociale: 'Z' }, fiche), {
      avant: { siret: null, adresseFacturationElectronique: siren },
      apres: { siret: `${siren}00017`, adresseFacturationElectronique: null },
    });
  });

  // Lot FE-2d-2 (cadrage v2, § 2.3, Q4 A (3) et (4)) : « tvaIntra entre dans CHAMPS_ETAT_FINAL ; dans verifierIdentiteFiscaleClient,
  // une TVA FR suppose le SIREN (REFUS_TVA_SANS_SIREN, comme le SIRET) et finit par lui (REFUS_TVA_AUTRE_SIREN) » ; « refuse un
  // particulier avec une TVA (REFUS_PARTICULIER_TVA) ». Prouvé sur la fonction elle-même : aucune contrainte de la base ne double
  // ces règles. Écarte : TVA non rapprochée (règle de FE-1c) ; comparaison de 8 des 9 chiffres ; TVA étrangère rapprochée ou
  // exigeant le SIREN ; clé de la TVA française recalculée ; particulier avec TVA admis ; tvaIntra hors de l'état final.
  test('Q4 A : une TVA française du client suppose son SIREN et finit par lui ; un particulier n’a pas de TVA', async () => {
    const metier = await import('../dist/src/domaines/clients/metier.js');
    const { verifierIdentiteFiscaleClient: verifier } = metier;
    const siren = '845845845';
    const base = { typeClient: 'B2B_FRANCE', siren, siret: null, tvaIntra: null, adresseFacturationElectronique: null };
    const refus = (etat, message) => assert.throws(() => verifier({ ...base, ...etat }), (e) => e instanceof Error && e.message === message, JSON.stringify(etat));
    for (const message of ['REFUS_TVA_SANS_SIREN', 'REFUS_TVA_AUTRE_SIREN', 'REFUS_PARTICULIER_TVA']) {
      assert.equal(typeof metier[message], 'string', message);
      assert.match(metier[message], /TVA/, message);
    }
    assert.equal(metier.toucheEtatFinalIdentite({ tvaIntra: 'BE0123456789' }), true, 'tvaIntra dans l’état final (CHAMPS_ETAT_FINAL)');
    assert.equal(metier.toucheEtatFinalIdentite({ telephone: '02' }), false, 'témoin : un champ hors identité');
    refus({ siren: null, tvaIntra: `FR27${siren}` }, metier.REFUS_TVA_SANS_SIREN);
    refus({ siren: null, typeClient: 'ASSOCIATION', tvaIntra: 'FR27912912912' }, metier.REFUS_TVA_SANS_SIREN);
    for (const tvaIntra of ['FR27912912912', 'FR27845845846', 'FR27945845845']) refus({ tvaIntra }, metier.REFUS_TVA_AUTRE_SIREN);
    for (const tvaIntra of ['BE0123456789', `FR27${siren}`, 'DE123456789']) refus({ typeClient: 'PARTICULIER', siren: null, tvaIntra }, metier.REFUS_PARTICULIER_TVA);
    for (const etat of [
      { tvaIntra: `FR27${siren}` }, { tvaIntra: `FRAB${siren}` }, { tvaIntra: `FR00${siren}` }, { tvaIntra: 'DE123456789' },
      { typeClient: 'B2B_UE', siren: null, tvaIntra: 'BE0123456789' }, { typeClient: 'B2B_HORS_UE', siren: null, tvaIntra: 'DE123456789' },
      { typeClient: 'PARTICULIER', siren: null, tvaIntra: null },
    ]) assert.doesNotThrow(() => verifier({ ...base, ...etat }), JSON.stringify(etat));
  });
});

describe('Contacts et sites', () => {
  test('le nom du contact est obligatoire à la création', () => {
    assert.throws(() => contactPayload({}, true), /nom du contact est obligatoire/);
  });

  test('les rôles du contact doivent être des booléens', () => {
    assert.equal(contactPayload({ nom: 'Durand', estSignataire: true }, true).estSignataire, true);
    assert.throws(() => contactPayload({ nom: 'Durand', estSignataire: 'oui' }, true), /estSignataire/);
  });

  test("l'adresse d'un site est obligatoire à la création", () => {
    assert.throws(() => sitePayload({ nom: 'Siège' }, true), /adresse est obligatoire/);
    const site = sitePayload({ nom: 'Siège', adresse: '1 rue A', codePostal: '14000', ville: 'Caen' }, true);
    assert.equal(site.ville, 'Caen');
  });

  // Lot FE-1c (choix par défaut 12, à confirmer) : le pays d'un site se choisit par son code ISO 3166-1 alpha-2 ; un site créé
  // sans code est en France ; ZZ, EU, QO, XK et XI ne sont pas dans la liste. Depuis le lot FE-2a-1 (réponse Q13 A de Nelson du
  // 06-12-2026 ; option posée : « Le code pays devient la seule source » ; contrat du lot, « API des sites ») : `sitePayload`
  // ne produit que `codePays`, jamais de libellé, et un corps qui porte `pays` (seul, null ou concordant avec le code) est
  // refusé au message REFUS_PAYS_SITE, avant le contrôle du code ; REFUS_PAYS_SEUL et REFUS_PAYS_INCOHERENT sont supprimés.
  // Écarte : un libellé encore écrit par le serveur (colonne retirée) ; un `pays` concordant admis (lecture de FE-1c) ; un
  // `pays` null ignoré ; le contrôle du code passé avant celui de `pays` (un code hors liste rendrait REFUS_CODE_PAYS).
  test('le code pays d’un site est la seule source : sans code, FR, sans libellé ; un corps qui porte pays est refusé avant le code ; un code hors liste est refusé', () => {
    const REFUS_PAYS_SITE = 'Le champ pays n’existe plus : le pays d’un site se choisit par son code (codePays).';
    const REFUS_CODE_PAYS = 'Code pays inconnu : choisissez un pays de la liste (code ISO 3166-1 à deux lettres).';
    const refus = (message) => (e) => e instanceof Error && e.message === message;
    const base = { nom: 'Siège', adresse: '1 rue A', codePostal: '1000', ville: 'Bruxelles' };
    const parDefaut = sitePayload(base, true);
    assert.equal(parDefaut.codePays, 'FR');
    assert.equal(Object.hasOwn(parDefaut, 'pays'), false, 'aucun libellé produit pour un site créé sans code');
    const belge = sitePayload({ ...base, codePays: 'BE' }, true);
    assert.equal(belge.codePays, 'BE');
    assert.equal(Object.hasOwn(belge, 'pays'), false, 'aucun libellé produit pour un site belge');
    // À la modification, un corps sans code pays ne touche pas le code ; un code seul ne produit que lui.
    assert.deepEqual(Object.keys(sitePayload({ ville: 'Liège' })), ['ville']);
    assert.deepEqual(sitePayload({ codePays: 'LU' }), { codePays: 'LU' });
    // Clé `pays` : seule, null, vide, concordante avec le code (espaces de bord compris), discordante ; à la création et à la
    // modification ; avec un code hors liste ou en minuscules, le refus de `pays` passe d'abord.
    for (const corps of [
      { pays: 'Belgique' }, { pays: 'France' }, { pays: null }, { pays: '' },
      { codePays: 'BE', pays: 'Belgique' }, { codePays: 'BE', pays: ' Belgique ' }, { codePays: 'FR', pays: 'France' }, { codePays: 'BE', pays: 'France' },
      { codePays: 'ZZ', pays: 'Pays imaginaire' }, { codePays: 'fr', pays: 'France' }, { codePays: 33, pays: null },
    ]) {
      assert.throws(() => sitePayload({ ...base, ...corps }, true), refus(REFUS_PAYS_SITE), `création, ${JSON.stringify(corps)}`);
      assert.throws(() => sitePayload(corps), refus(REFUS_PAYS_SITE), `modification, ${JSON.stringify(corps)}`);
    }
    for (const codePays of ['ZZ', 'EU', 'QO', 'XK', 'XI', '1A', 'FRA', 'fr', '', 33]) {
      assert.throws(() => sitePayload({ ...base, codePays }, true), refus(REFUS_CODE_PAYS), JSON.stringify(codePays));
    }
  });
});

describe('Identité de la société', () => {
  test('les couleurs doivent être des hexadécimaux à six chiffres', () => {
    assert.equal(companySettingsPayload({ couleurPrimaire: '#1E3A8A' }).couleurPrimaire, '#1e3a8a');
    assert.throws(() => companySettingsPayload({ couleurPrimaire: 'bleu' }), /Couleur invalide/);
    assert.throws(() => companySettingsPayload({ couleurPrimaire: '#fff' }), /Couleur invalide/);
  });

  test('un champ texte vide est enregistré comme absent, pas comme chaîne vide', () => {
    assert.equal(companySettingsPayload({ siret: '   ' }).siret, null);
  });

  test('n’accepte que les fuseaux des territoires français', () => {
    assert.equal(fuseauHoraireEntrepriseValide('Pacific/Noumea'), true);
    assert.equal(fuseauHoraireEntrepriseValide('America/Martinique'), true);
    assert.equal(fuseauHoraireEntrepriseValide('Europe/London'), false);
    assert.throws(() => companySettingsPayload({ fuseauHoraire: 'Europe/London' }), /Fuseau horaire invalide/);
  });
});

describe('Jours civils de l’entreprise', () => {
  test('calcule le jour dans le fuseau configuré, pas en UTC', () => {
    const instant = new Date('2026-09-11T14:32:32.863Z');
    assert.equal(jourCivilEntreprise(instant, 'Pacific/Noumea'), '2026-09-12');
    assert.equal(jourCivilEntreprise(instant, 'America/Martinique'), '2026-09-11');
  });

  test('permet de fixer l’instant de référence pour aujourd’hui', () => {
    const instant = new Date('2027-01-01T00:30:00.000Z');
    assert.equal(aujourdHuiEntreprise('America/Martinique', instant), '2026-12-31');
  });

  test('dérive l’année des références intervention et devis dans le fuseau de l’entreprise au nouvel an', () => {
    // Le même instant appartient déjà à 2027 à Nouméa, mais encore à 2026 en Martinique.
    // Les deux séquences annuelles (IYY et AYY) doivent donc choisir ces exercices, pas UTC.
    const instant = new Date('2026-12-31T13:30:00.000Z');
    assert.equal(anneeEntreprise(instant, 'Pacific/Noumea'), 2027, 'références I27 / A27 à Nouméa');
    assert.equal(anneeEntreprise(instant, 'America/Martinique'), 2026, 'références I26 / A26 en Martinique');
  });

  test('le refus de date future se règle sur le jour civil de l’entreprise, pas sur UTC', () => {
    // 11 septembre 21h37 UTC : il est déjà le 12 à Nouméa (UTC+11) et encore le 11 à Paris.
    // L'instant est injecté pour que ce test soit vrai à toute heure — sinon il ne serait
    // rouge que pendant la fenêtre de décalage, donc inutilisable.
    const instant = new Date('2026-09-11T21:37:00.000Z');
    const douze = '2026-09-12T00:00:00.000Z';
    assert.equal(dateEmissionEstFuture(douze, 'Pacific/Noumea', instant), false, 'le 12 est le jour même à Nouméa');
    assert.equal(dateEmissionEstFuture(douze, 'Europe/Paris', instant), true, 'le 12 est encore demain à Paris');
    // Et à l'ouest : le 11 est toujours le jour même en Martinique (UTC−4), jamais du futur.
    const onze = '2026-09-11T00:00:00.000Z';
    assert.equal(dateEmissionEstFuture(onze, 'America/Martinique', instant), false);
    assert.equal(dateEmissionEstFuture(douze, 'America/Martinique', instant), true);
  });
});

describe('Périodes et assiduité dans le fuseau de l’entreprise', () => {
  test('borne le mois du jour civil Wallis d’un instant injectable, pas du mois UTC', () => {
    // 28 février UTC au soir est déjà le 1er mars à Wallis (UTC+12).
    const instant = new Date('2026-02-28T23:30:00.000Z');
    const { start, endExclusive } = periodBounds('month', undefined, 'Pacific/Wallis', instant);
    assert.equal(start.toISOString(), '2026-03-01T00:00:00.000Z');
    assert.equal(endExclusive.toISOString(), '2026-04-01T00:00:00.000Z');
  });

  test('conserve une référence date-seule, même à l’ouest de UTC', () => {
    // Une date-seule est un jour métier, jamais un instant à relire dans le fuseau.
    // Gambier est à l'ouest : minuit UTC y est encore la veille, donc sans le
    // garde-fou d'une date-seule le mois basculerait sur février.
    const { start, endExclusive } = periodBounds('month', '2026-03-01', 'Pacific/Gambier', new Date('2026-02-28T23:30:00.000Z'));
    assert.equal(start.toISOString(), '2026-03-01T00:00:00.000Z');
    assert.equal(endExclusive.toISOString(), '2026-04-01T00:00:00.000Z');
  });

  test('calcule la semaine d’assiduité depuis le lundi Wallis d’un instant injectable', () => {
    // Dimanche UTC est déjà lundi 2 mars à Wallis : UTC choisirait la semaine précédente.
    const { monday, friday } = weekBoundsFrom(undefined, 'Pacific/Wallis', new Date('2026-03-01T12:30:00.000Z'));
    assert.equal(jourCivilEntreprise(monday, 'Pacific/Wallis'), '2026-03-02');
    assert.equal(jourCivilEntreprise(friday, 'Pacific/Wallis'), '2026-03-06');
  });
});

describe('Catalogue', () => {
  test('seules les trois familles connues sont acceptées', () => {
    assert.equal(catalogueFamily('articles'), 'articles');
    assert.equal(catalogueFamily('categories'), null);
    assert.equal(catalogueFamily('../users'), null);
  });

  test('référence et désignation sont obligatoires', () => {
    assert.throws(() => cataloguePayload({ nom: 'Sans référence' }), /obligatoires/);
  });

  test('un prix négatif ou non numérique est refusé', () => {
    assert.throws(() => cataloguePayload({ reference: 'A', nom: 'B', prixVenteHt: -1 }), /Prix de vente/);
    assert.throws(() => cataloguePayload({ reference: 'A', nom: 'B', prixVenteHt: 'gratuit' }), /Prix de vente/);
    assert.equal(cataloguePayload({ reference: 'A', nom: 'B', prixVenteHt: '149.90' }).prixVenteHt, 149.9);
  });

  test('la TVA vaut 20 % par défaut', () => {
    assert.equal(cataloguePayload({ reference: 'A', nom: 'B' }).tauxTva, 20);
  });

  test('chaque famille ajoute ses propres champs', () => {
    assert.ok('dureeIndicativeMin' in catalogueExtraPayload('prestations', {}));
    assert.ok('stockSuivi' in catalogueExtraPayload('articles', {}));
    assert.deepEqual(catalogueExtraPayload('equipements', { fabricant: ' Hikvision ' }), { fabricant: 'Hikvision', prixAchatHt: null });
  });

  // Un prix d'achat laissé vide reste absent : `Number('')` vaudrait un achat gratuit, que la
  // ligne de devis reprendrait comme prix d'achat prévu (lot pilote 2).
  test('le prix d’achat est facultatif dans les trois familles, et un champ vide reste absent', () => {
    for (const famille of ['prestations', 'articles', 'equipements']) {
      assert.equal(catalogueExtraPayload(famille, {}).prixAchatHt, null, famille);
      assert.equal(catalogueExtraPayload(famille, { prixAchatHt: '' }).prixAchatHt, null, famille);
      assert.equal(catalogueExtraPayload(famille, { prixAchatHt: '  ' }).prixAchatHt, null, famille);
      assert.equal(catalogueExtraPayload(famille, { prixAchatHt: '12.5' }).prixAchatHt, 12.5, famille);
      assert.equal(catalogueExtraPayload(famille, { prixAchatHt: 0 }).prixAchatHt, 0, famille);
      assert.throws(() => catalogueExtraPayload(famille, { prixAchatHt: '-1' }), /Prix d'achat invalide/, famille);
    }
  });
});

// Sous-lot I-3c-2 (lot (i), cadrage d'I-3c-2 sur #1080, versions 1 et 2) : l'ancien calcul (commissionBaremeProgressif, en flottants)
// est retiré ; ses trois règles sont prouvées ici sur le barème du calcul des plans (commissionExacte, décimal exact, barème
// enregistré avec un plafond null pour la dernière tranche), avec les mêmes valeurs. La dernière tranche plafonnée à 20 000 € de
// l'ancien test devient sans plafond (tranches d'une version de plan, I-1a).
describe('Rémunération commerciale', () => {
  const bareme = [{ plafond: 10000, taux: 10 }, { plafond: null, taux: 15 }];

  test('une base nulle ou négative ne donne aucune commission (barème des plans, décimal exact)', () => {
    assert.equal(commissionDe(0, bareme), '0');
    assert.equal(commissionDe(-5000, bareme), '0');
  });

  test('le barème des plans est progressif, tranche par tranche (décimal exact)', () => {
    // 10 000 à 10 % = 1 000 ; les 5 000 suivants à 15 % = 750. Lecture écartée : toute la base au taux de sa tranche
    // (15 000 × 15 % = 2 250).
    assert.equal(commissionDe(10000, bareme), '1000');
    assert.equal(commissionDe(15000, bareme), '1750');
  });

  test('franchir une tranche ne requalifie pas toute la base : 10 001 € donnent 1 000,15 € exactement', () => {
    // Le piège d'un barème mal écrit : 10 001 € ne doit pas passer d'un coup à 15 % (1 500,15 €). En décimal exact, le résultat
    // est 1 000,15 € au caractère près (l'ancien test acceptait un écart, en flottants).
    assert.equal(commissionDe(10001, bareme), '1000.15');
  });
});

describe('Métriques de chantier', () => {
  const chantier = {
    budgetGlobalVendu: 10000, budgetMaterielVendu: 4000, budgetMainOeuvreVendu: 6000, heuresVendues: 100,
    achats: [{ montantHT: 3000 }],
    pointages: [{ nbrHeures: 50, tauxHoraireApplique: 40 }],
  };

  test('la marge est masquée à qui n’a pas le droit de la voir', () => {
    const vue = computeChantierMetrics(chantier, { margeCommercialeActive: true, planningActif: true }, false);
    assert.equal(vue.margeCommerciale, null);
    assert.equal(vue.margeBrute, null);
    // Les dépenses, elles, restent visibles : ce n'est pas une donnée réservée.
    assert.equal(vue.totalDepenses, 5000);
  });

  test('la marge est calculée pour un profil autorisé', () => {
    const vue = computeChantierMetrics(chantier, { margeCommercialeActive: true, planningActif: true }, true);
    assert.equal(vue.margeCommerciale, 5000); // 10 000 vendus − (3 000 achats + 2 000 main d'œuvre)
    assert.equal(vue.margePct, 50);
  });

  test('la marge désactivée dans les paramètres masque le calcul même pour un admin', () => {
    const vue = computeChantierMetrics(chantier, { margeCommercialeActive: false, planningActif: true }, true);
    assert.equal(vue.margeCommerciale, null);
  });

  // #198 : en nombres à virgule, 0,1 + 0,2 + 0,3 vaut 0,6000000000000001, mais 0,3 + 0,2 + 0,1
  // vaut 0,6. Un budget exactement consommé déclenchait ou non une alerte de dépassement
  // selon l'ordre des lignes.
  test('totaux au centime près, quel que soit l’ordre des lignes (#198)', () => {
    const params = { margeCommercialeActive: true, planningActif: true };
    for (const valeurs of [[0.1, 0.2, 0.3], [0.3, 0.2, 0.1], [0.2, 0.1, 0.3]]) {
      const vue = computeChantierMetrics({
        budgetGlobalVendu: 10, budgetMaterielVendu: 0.6, budgetMainOeuvreVendu: 0.6, heuresVendues: 0.6,
        achats: valeurs.map((montantHT) => ({ montantHT })),
        pointages: valeurs.map((nbrHeures) => ({ nbrHeures, tauxHoraireApplique: 1 })),
      }, params, true);
      assert.deepEqual(
        [vue.materielReel, vue.heuresRealisees, vue.moReel, vue.totalDepenses, vue.diffHeures, vue.margeCommerciale],
        [0.6, 0.6, 0.6, 1.2, 0, 8.8],
        `ordre ${valeurs.join(', ')}`,
      );
      for (const alerte of ['MATERIEL_DEPASSE', 'HEURES_DEPASSEES', 'MAIN_OEUVRE_DEPASSEE']) {
        assert.ok(!vue.alertes.includes(alerte), `${alerte} à budget exactement consommé (ordre ${valeurs.join(', ')})`);
      }
    }
    // Heures × taux : 1,1 h × 1,10 € = 1,21 € exactement (1,2100000000000002 en flottant).
    const produit = computeChantierMetrics({
      budgetGlobalVendu: 0, budgetMaterielVendu: 0, budgetMainOeuvreVendu: 1.21, heuresVendues: 1.1,
      achats: [], pointages: [{ nbrHeures: 1.1, tauxHoraireApplique: 1.1 }],
    }, params, true);
    assert.equal(produit.moReel, 1.21);
    assert.ok(!produit.alertes.includes('MAIN_OEUVRE_DEPASSEE'));
  });
});

describe('Destinataires de la rentabilité d’un chantier', () => {
  // Organisation : Régional → Secteur → Conducteur ; le chantier est confié au conducteur.
  const chantier = { responsableId: 'conducteur' };
  const tous = { rentabiliteConducteur: true, rentabiliteHierarchie: true, rentabiliteDirecteurs: true };
  const session = (id, role, equipeIds = []) => ({ user: { id, role, equipeIds } });
  const comptes = {
    administrateur: session('admin', 'ADMIN'),
    superadministrateur: session('super', 'SUPERADMIN'),
    directeur: session('dir', 'DIRECTEUR'),
    conducteur: session('conducteur', 'CONDUCTEUR_TRAVAUX'),
    secteur: session('secteur', 'RESPONSABLE', ['conducteur']),
    regional: session('regional', 'RESPONSABLE', ['secteur', 'conducteur']),
    'responsable d’une autre branche': session('autre', 'RESPONSABLE', ['autre.conducteur']),
    'autre conducteur': session('autre.conducteur', 'CONDUCTEUR_TRAVAUX'),
    commercial: session('commercial', 'COMMERCIAL'),
    // Un rattachement ne donne rien à un rôle sans périmètre hiérarchique, et un technicien
    // ne voit jamais de montant, même désigné par erreur sur le chantier.
    'directeur commercial supérieur': session('dc', 'DIRECTEUR_COMMERCIAL', ['conducteur']),
    'technicien désigné': session('conducteur', 'TECHNICIEN'),
  };
  const voient = (params, cible = chantier) => Object.entries(comptes).filter(([, req]) => voitRentabilite(req, cible, params)).map(([nom]) => nom);

  test('par défaut : administrateurs, directeur, conducteur du chantier et toute sa chaîne', () => {
    assert.deepEqual(voient(tous), ['administrateur', 'superadministrateur', 'directeur', 'conducteur', 'secteur', 'regional']);
  });

  test('chaque catégorie se retire seule ; les administrateurs restent toujours destinataires', () => {
    assert.deepEqual(voient({ ...tous, rentabiliteConducteur: false }), ['administrateur', 'superadministrateur', 'directeur', 'secteur', 'regional']);
    assert.deepEqual(voient({ ...tous, rentabiliteHierarchie: false }), ['administrateur', 'superadministrateur', 'directeur', 'conducteur']);
    assert.deepEqual(voient({ ...tous, rentabiliteDirecteurs: false }), ['administrateur', 'superadministrateur', 'conducteur', 'secteur', 'regional']);
    assert.deepEqual(voient({ rentabiliteConducteur: false, rentabiliteHierarchie: false, rentabiliteDirecteurs: false }), ['administrateur', 'superadministrateur']);
  });

  test('un responsable chargé lui-même du chantier relève de la catégorie conducteur', () => {
    const sien = { responsableId: 'secteur' };
    assert.equal(voitRentabilite(comptes.secteur, sien, tous), true);
    assert.equal(voitRentabilite(comptes.secteur, sien, { ...tous, rentabiliteConducteur: false }), false);
    assert.equal(voitRentabilite(comptes.regional, sien, { ...tous, rentabiliteConducteur: false }), true, 'son propre responsable le voit toujours au titre de la chaîne');
  });

  test('un chantier sans conducteur n’a de destinataires que l’administration et la direction', () => {
    assert.deepEqual(voient(tous, { responsableId: null }), ['administrateur', 'superadministrateur', 'directeur']);
  });

  test('une clé d’intégration suit son scope finances:read, quels que soient les réglages', () => {
    const aucun = { rentabiliteConducteur: false, rentabiliteHierarchie: false, rentabiliteDirecteurs: false };
    assert.equal(voitRentabilite({ apiKey: { scopes: ['chantiers:read', 'finances:read'] } }, chantier, aucun), true);
    assert.equal(voitRentabilite({ apiKey: { scopes: ['chantiers:read'] } }, chantier, tous), false);
    assert.equal(voitRentabilite({}, chantier, tous), false, 'sans porteur identifié');
  });
});

describe('Marge estimée en fin de chantier et alertes de suivi', () => {
  const params = { margeCommercialeActive: true, planningActif: true, tauxAcompteDefaut: 30, seuilMargeFaible: 15, joursSansSaisie: 14 };
  const contexte = (surcharge = {}) => ({ aujourdhui: '2026-10-13', fuseauHoraire: 'Europe/Paris', coutHoraireSociete: 45, ratioMaterielHistorique: 0.7, ...surcharge });
  // Vendu 10 000 € : 4 000 € de matériel, 6 000 € de main-d'œuvre pour 100 h.
  const chantier = (surcharge = {}) => ({
    statut: 'EN_COURS', dateDebut: '2026-10-01T08:00:00.000Z',
    budgetGlobalVendu: 10000, budgetMaterielVendu: 4000, budgetMainOeuvreVendu: 6000, heuresVendues: 100,
    achats: [{ montantHT: 1000, date: '2026-10-10T00:00:00.000Z' }],
    pointages: [{ nbrHeures: 20, tauxHoraireApplique: 40, date: '2026-10-12T00:00:00.000Z' }],
    ...surcharge,
  });

  test('main-d’œuvre au coût horaire du chantier, matériel au ratio des chantiers terminés', () => {
    const vue = computeChantierMetrics(chantier(), params, true, contexte());
    // 100 h × 40 € = 4 000 € ; 4 000 € × 0,7 = 2 800 € ; 10 000 − 6 800 = 3 200 €.
    assert.equal(vue.estimation.coutMainOeuvreAttendu, 4000);
    assert.equal(vue.estimation.coutMaterielAttendu, 2800);
    assert.equal(vue.estimation.sourceCoutHoraire, 'CHANTIER');
    assert.equal(vue.estimation.sourceMateriel, 'HISTORIQUE');
    assert.equal(vue.margeEstimee, 3200);
    assert.equal(vue.margeEstimeePct, 32);
    assert.ok(!vue.alertes.includes('MARGE_FAIBLE'));
  });

  test('sans heure saisie : coût horaire moyen de la société, puis budget main-d’œuvre vendu', () => {
    const societe = computeChantierMetrics(chantier({ pointages: [] }), params, true, contexte());
    assert.equal(societe.estimation.sourceCoutHoraire, 'SOCIETE');
    assert.equal(societe.estimation.coutMainOeuvreAttendu, 4500);
    assert.equal(societe.margeEstimee, 10000 - 4500 - 2800);
    const vendu = computeChantierMetrics(chantier({ pointages: [] }), params, true, contexte({ coutHoraireSociete: null }));
    assert.equal(vendu.estimation.sourceCoutHoraire, 'VENDU');
    assert.equal(vendu.estimation.coutMainOeuvreAttendu, 6000);
    // 10 000 − 6 000 − 2 800 = 1 200 €, soit 12 % : sous le seuil de 15 %.
    assert.equal(vendu.margeEstimeePct, 12);
    assert.ok(vendu.alertes.includes('MARGE_FAIBLE'));
  });

  test('sans chantier terminé, le matériel restant est compté à son prix de vente', () => {
    const vue = computeChantierMetrics(chantier(), params, true, contexte({ ratioMaterielHistorique: null }));
    assert.equal(vue.estimation.sourceMateriel, 'VENDU');
    assert.equal(vue.estimation.ratioMateriel, 1);
    assert.equal(vue.estimation.coutMaterielAttendu, 4000);
    assert.equal(vue.margeEstimee, 2000);
  });

  test('le coût attendu d’un poste ne descend jamais sous le réel déjà engagé', () => {
    const vue = computeChantierMetrics(chantier({
      achats: [{ montantHT: 5000, date: '2026-10-10T00:00:00.000Z' }],
      pointages: [{ nbrHeures: 120, tauxHoraireApplique: 40, date: '2026-10-12T00:00:00.000Z' }],
    }), params, true, contexte());
    assert.equal(vue.estimation.coutMaterielAttendu, 5000);
    assert.equal(vue.estimation.coutMainOeuvreAttendu, 4800);
    assert.equal(vue.margeEstimee, 200);
  });

  test('seuil de marge faible : réglable, retirable (la marge estimée négative reste signalée), et sans doublon avec la perte avérée', () => {
    const tendu = chantier({ pointages: [] });
    const sansSeuil = { ...params, seuilMargeFaible: null };
    assert.ok(!computeChantierMetrics(tendu, sansSeuil, true, contexte({ coutHoraireSociete: null })).alertes.includes('MARGE_FAIBLE'));
    assert.ok(!computeChantierMetrics(tendu, { ...params, seuilMargeFaible: 10 }, true, contexte({ coutHoraireSociete: null })).alertes.includes('MARGE_FAIBLE'));
    // Même sans seuil, une marge estimée négative reste signalée.
    const negatif = computeChantierMetrics(tendu, sansSeuil, true, contexte({ coutHoraireSociete: 80 }));
    assert.ok(negatif.margeEstimee < 0);
    assert.ok(negatif.alertes.includes('MARGE_FAIBLE'));
    // Déjà en perte : seule l'alerte la plus forte est portée.
    const perte = computeChantierMetrics(chantier({ achats: [{ montantHT: 9500, date: '2026-10-10T00:00:00.000Z' }] }), params, true, contexte());
    assert.ok(perte.alertes.includes('EN_PERTE'));
    assert.ok(!perte.alertes.includes('MARGE_FAIBLE'));
  });

  // #198 : 21 × (362,57 / 21) vaut 362,57000000000005 en flottant ; la marge estimée d'un chantier
  // vendu exactement à son coût attendu tombait à -5e-14, avec une alerte de marge faible.
  test('heures vendues faites au coût réel : marge estimée exactement nulle, sans alerte', () => {
    const vue = computeChantierMetrics(chantier({
      budgetGlobalVendu: 362.57, budgetMaterielVendu: 0, budgetMainOeuvreVendu: 362.57, heuresVendues: 21, achats: [],
      pointages: [{ nbrHeures: 20, tauxHoraireApplique: 17.26, date: '2026-10-12T00:00:00.000Z' }, { nbrHeures: 1, tauxHoraireApplique: 17.37, date: '2026-10-12T00:00:00.000Z' }],
    }), { ...params, seuilMargeFaible: null }, true, contexte());
    assert.equal(vue.estimation.coutMainOeuvreAttendu, 362.57);
    assert.ok(Object.is(vue.margeEstimee, 0), `marge estimée ${vue.margeEstimee}`);
    assert.ok(!vue.alertes.includes('MARGE_FAIBLE'));
  });

  test('un chantier terminé n’a plus de reste à faire ni de délai sans saisie', () => {
    const vue = computeChantierMetrics(chantier({ statut: 'TERMINE', achats: [{ montantHT: 1000, date: '2026-01-05T00:00:00.000Z' }] }), params, true, contexte());
    assert.equal(vue.margeEstimee, vue.margeCommerciale);
    assert.equal(vue.estimation.sourceMateriel, 'REEL');
    assert.equal(vue.joursSansSaisie, null);
    assert.ok(!vue.alertes.includes('SANS_SAISIE'));
  });

  test('délai sans saisie : dernière date métier active, à défaut le jour civil du début', () => {
    const a15jours = computeChantierMetrics(chantier({ achats: [{ montantHT: 10, date: '2026-09-28T00:00:00.000Z' }], pointages: [] }), params, false, contexte());
    assert.equal(a15jours.derniereSaisie, '2026-09-28');
    assert.equal(a15jours.joursSansSaisie, 15);
    assert.ok(a15jours.alertes.includes('SANS_SAISIE'));
    const a13jours = computeChantierMetrics(chantier({ achats: [{ montantHT: 10, date: '2026-09-30T00:00:00.000Z' }], pointages: [] }), params, false, contexte());
    assert.ok(!a13jours.alertes.includes('SANS_SAISIE'));
    // Une saisie archivée ne remet pas le compteur à zéro.
    const archive = computeChantierMetrics(chantier({ achats: [{ montantHT: 10, date: '2026-09-28T00:00:00.000Z' }, { montantHT: 10, date: '2026-10-12T00:00:00.000Z', archivedAt: '2026-10-12T10:00:00.000Z' }], pointages: [] }), params, false, contexte());
    assert.equal(archive.joursSansSaisie, 15);
    // Sans aucune saisie : un début converti le 28/09 à 23 h 30 UTC est le 29/09 à Paris.
    const instant = computeChantierMetrics(chantier({ achats: [], pointages: [], dateDebut: '2026-09-28T23:30:00.000Z' }), params, false, contexte());
    assert.equal(instant.derniereSaisie, null);
    assert.equal(instant.joursSansSaisie, 14);
    assert.ok(instant.alertes.includes('SANS_SAISIE'));
    // Une date-seule corrigée à la main n'est pas relue dans un fuseau.
    const dateSeule = computeChantierMetrics(chantier({ achats: [], pointages: [], dateDebut: '2026-09-30T00:00:00.000Z' }), params, false, contexte({ fuseauHoraire: 'America/Guadeloupe' }));
    assert.equal(dateSeule.joursSansSaisie, 13);
    // Alerte désactivée : le délai reste lisible, sans alerte.
    const desactive = computeChantierMetrics(chantier({ achats: [{ montantHT: 10, date: '2026-09-01T00:00:00.000Z' }], pointages: [] }), { ...params, joursSansSaisie: null }, false, contexte());
    assert.equal(desactive.joursSansSaisie, 42);
    assert.ok(!desactive.alertes.includes('SANS_SAISIE'));
  });

  test('l’estimation et la marge faible restent masquées à qui ne voit pas la marge', () => {
    const vue = computeChantierMetrics(chantier({ pointages: [] }), params, false, contexte({ coutHoraireSociete: null }));
    assert.equal(vue.margeEstimee, null);
    assert.equal(vue.margeEstimeePct, null);
    assert.equal(vue.estimation, null);
    assert.ok(!vue.alertes.includes('MARGE_FAIBLE'));
  });
});

describe('Barèmes de rémunération configurables', () => {
  test('un plafond null devient la tranche non plafonnée', () => {
    // JSON ne représente pas Infinity : la dernière tranche est stockée avec plafond null.
    const bareme = parseBareme([{ plafond: 20000, taux: 16 }, { plafond: null, taux: 25 }]);
    assert.equal(bareme[1].plafond, Infinity);
    assert.deepEqual(serialiseBareme(bareme), [{ plafond: 20000, taux: 16 }, { plafond: null, taux: 25 }]);
  });

  test('les tranches sont remises dans l’ordre des plafonds', () => {
    // Le calcul progressif suppose des plafonds croissants : un barème saisi dans le
    // désordre donnerait des commissions fausses sans lever d’erreur.
    const bareme = parseBareme([{ plafond: 30000, taux: 20 }, { plafond: 10000, taux: 10 }]);
    assert.deepEqual(bareme.map((t) => t.plafond), [10000, 30000]);
  });

  test('une tranche illisible est ignorée plutôt que de fausser le calcul', () => {
    assert.deepEqual(parseBareme([{ plafond: 100, taux: 'beaucoup' }, { plafond: 200, taux: 10 }]).length, 1);
    assert.deepEqual(parseBareme('pas un tableau'), []);
  });

  test('un barème vide ne produit aucune commission', () => {
    // Barème du calcul des plans (commissionExacte), qui remplace commissionBaremeProgressif retiré par I-3c-2.
    assert.equal(commissionDe(50000, []), '0');
  });

  test('la validation refuse ce qui donnerait des montants faux', () => {
    assert.throws(() => validerBareme([{ plafond: 100, taux: 150 }], 'Barème'), /taux/);
    assert.throws(() => validerBareme([{ plafond: 100, taux: -1 }], 'Barème'), /taux/);
    assert.throws(() => validerBareme([{ plafond: 30000, taux: 10 }, { plafond: 20000, taux: 20 }], 'Barème'), /croissants/);
    assert.throws(() => validerBareme([{ plafond: null, taux: 10 }, { plafond: null, taux: 20 }], 'Barème'), /une seule tranche/);
    assert.throws(() => validerBareme('rien', 'Barème'), /tableau/);
  });

  test('la validation accepte un barème vide et un barème valide', () => {
    assert.deepEqual(validerBareme([], 'Barème'), []);
    const ok = validerBareme([{ plafond: 20000, taux: 16 }, { plafond: '', taux: 25 }], 'Barème');
    assert.equal(ok.length, 2);
    assert.equal(ok[1].plafond, Infinity);
  });
});

describe('Arrondi commercial des lignes de facture', () => {
  test('arrondit exactement une demi-unité de centime vers le haut sans flottant', () => {
    assert.equal(arrondiCommercialLigneHt('0.5', '4.27'), 2.14);
    assert.equal(arrondiCommercialLigneHt('0.125', '4.12'), 0.52);
    assert.equal(centimesTtcLigne(9, '5.5'), 9.5);
    assert.equal(centimesTtcLigne(17.15, '10'), 18.87);
  });
});

describe('Arrondi commercial des devis', () => {
  test('arrondit 0,5 × 4,27 au centime et conserve HT + TVA = TTC au taux réduit', () => {
    const devis = devisPayload({
      clientId: 'client-test', objet: 'TEST Arrondi commercial',
      lignes: [{ designation: 'Demi-centime', nature: 'MAIN_OEUVRE', quantite: '0.5', prixUnitaireHt: '4.27', tauxTva: '5.5' }],
    });
    assert.equal(devis.lignesCalculees[0].totalHt, 2.14);
    assert.equal(devis.totalHt, 2.14);
    assert.equal(devis.totalTva, 0.12);
    assert.equal(devis.totalTtc, 2.26);
    assert.equal(Math.round((devis.totalHt + devis.totalTva) * 100) / 100, devis.totalTtc);
    assert.throws(() => devisPayload({ clientId: 'client-test', objet: 'TEST Invalide', lignes: [{ designation: 'Invalide', quantite: 0, prixUnitaireHt: 4.27, tauxTva: 5.5 }] }), /Ligne de devis invalide/);
  });

  test('refuse clairement les précisions incompatibles avec le calcul exact', () => {
    for (const ligne of [
      { designation: 'Quantité trop précise', quantite: '0.3333', prixUnitaireHt: '4.27', tauxTva: '5.5' },
      { designation: 'Prix trop précis', quantite: '1', prixUnitaireHt: '4.275', tauxTva: '5.5' },
      { designation: 'Taux trop précis', quantite: '1', prixUnitaireHt: '4.27', tauxTva: '5.5255' },
    ]) assert.throws(() => devisPayload({ clientId: 'client-test', objet: 'TEST Précision invalide', lignes: [ligne] }), /Ligne de devis invalide/);
  });

  test('arrondit le TTC de ligne du devis sur une demi-tranche', () => {
    const devis = devisPayload({ clientId: 'client-test', objet: 'TEST TTC de ligne', lignes: [{ designation: 'Demi-tranche TTC', nature: 'MAIN_OEUVRE', quantite: '1', prixUnitaireHt: '9.00', tauxTva: '5.5' }] });
    assert.equal(devis.lignesCalculees[0].totalTtc, 9.5);
  });

  test('calcule la TVA du devis sur la base cumulée du taux, pas en sommant les lignes', () => {
    const devis = devisPayload({ clientId: 'client-test', objet: 'TEST TVA agrégée', lignes: [
      { designation: 'Ligne A', nature: 'MAIN_OEUVRE', quantite: '1', prixUnitaireHt: '0.05', tauxTva: '10' },
      { designation: 'Ligne B', nature: 'MAIN_OEUVRE', quantite: '1', prixUnitaireHt: '0.05', tauxTva: '10' },
    ] });
    assert.equal(devis.totalHt, 0.1);
    assert.equal(devis.totalTva, 0.01);
    assert.equal(devis.totalTtc, 0.11);
  });

  // Lot pilote 2 : une ligne reprise du catalogue porte sa fiche, son unité et, en option, un
  // prix d'achat prévu. La validation reste pure ; la fiche est résolue en base par l'API.
  test('lignes reprises du catalogue : fiche, unité et prix d’achat prévu validés', () => {
    const base = { designation: 'Caméra dôme', nature: 'FOURNITURE', quantite: '2', prixUnitaireHt: '120', tauxTva: '20' };
    const devis = devisPayload({ clientId: 'client-test', objet: 'TEST Catalogue', lignes: [
      { ...base, unite: ' pièce ', catalogueFamille: 'equipements', catalogueId: 'fiche-1', prixAchatUnitaireHt: '80,50' },
      { ...base, ligneId: 'ligne-1' },
      { ...base, prixAchatUnitaireHt: null },
    ] });
    assert.equal(devis.lignesCalculees[0].unite, 'pièce');
    assert.deepEqual(devis.references, [
      { ligneId: null, catalogue: { famille: 'equipements', id: 'fiche-1' }, prixAchatUnitaireHt: 80.5 },
      { ligneId: 'ligne-1', catalogue: null, prixAchatUnitaireHt: undefined },
      { ligneId: null, catalogue: null, prixAchatUnitaireHt: null },
    ]);
    for (const [ligne, message] of [
      [{ ...base, catalogueFamille: 'inconnue', catalogueId: 'x' }, /Fiche catalogue de la ligne invalide/],
      [{ ...base, catalogueFamille: 'articles' }, /Fiche catalogue de la ligne invalide/],
      [{ ...base, prixAchatUnitaireHt: '-3' }, /Prix d’achat prévu invalide/],
      [{ ...base, prixAchatUnitaireHt: '1.234' }, /Prix d’achat prévu invalide/],
      [{ ...base, unite: 'u'.repeat(41) }, /Ligne de devis invalide/],
      [{ ...base, designation: 'd'.repeat(501) }, /Ligne de devis invalide/],
      [{ ...base, quantite: '999999999', prixUnitaireHt: '9999999999' }, /hors des limites/],
    ]) assert.throws(() => devisPayload({ clientId: 'client-test', objet: 'TEST Catalogue invalide', lignes: [ligne] }), message);
  });
});

// Lot « devis au temps passé » : la ligne au temps passé est validée sans prix ; son prix, sa TVA et ses
// totaux sont fixés par le serveur depuis la main d'œuvre, à la résolution en base (tests HTTP).
describe('Devis au temps passé : saisie de la ligne', () => {
  const ligne = { tempsPasse: true, designation: 'Main d’œuvre au temps passé', quantite: '1', tarifTempsPasse: 'HORS_CONTRAT', catalogueFamille: 'prestations', catalogueId: 'mo-1' };
  test('la ligne au temps passé attend son prix du serveur ; ses totaux et ceux du devis aussi', () => {
    const devis = devisPayload({ clientId: 'client-test', objet: 'TEST Temps passé', auTempsPasse: true, lignes: [ligne, { designation: 'Câble', nature: 'FOURNITURE', quantite: '2', prixUnitaireHt: '3', tauxTva: '20' }] });
    assert.equal(devis.auTempsPasse, true);
    assert.deepEqual(devis.lignesCalculees[0], { ordre: 0, designation: 'Main d’œuvre au temps passé', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: null, tauxTva: null, totalHt: null, totalTtc: null, unite: null });
    assert.deepEqual(devis.references[0], { ligneId: null, catalogue: { famille: 'prestations', id: 'mo-1' }, prixAchatUnitaireHt: undefined, tempsPasse: { tarif: 'HORS_CONTRAT', prixUnitaireHt: null, tauxTva: null } });
    assert.deepEqual([devis.totalHt, devis.totalTva, devis.totalTtc], [null, null, null]);
    // Le prix et la TVA envoyés sont gardés pour être comparés à ceux de la main d'œuvre.
    const avecPrix = devisPayload({ clientId: 'client-test', objet: 'TEST Temps passé', auTempsPasse: true, lignes: [{ ...ligne, prixUnitaireHt: '45,50', tauxTva: '20' }] });
    assert.deepEqual(avecPrix.references[0].tempsPasse, { tarif: 'HORS_CONTRAT', prixUnitaireHt: 45.5, tauxTva: 20 });
    // Une ligne existante peut omettre son tarif et sa fiche : elle garde les siens.
    const existante = devisPayload({ clientId: 'client-test', objet: 'TEST Temps passé', lignes: [{ tempsPasse: true, ligneId: 'l-1', designation: 'Ligne gardée', quantite: '2.5' }] });
    assert.deepEqual([existante.auTempsPasse, existante.references[0].tempsPasse, existante.lignesCalculees[0].quantite], [undefined, { tarif: null, prixUnitaireHt: null, tauxTva: null }, 2.5]);
    // Prix, TVA, unité ou nature laissés blancs, prix d'achat nul ou vide : comme absents.
    for (const extra of [{ prixUnitaireHt: '  ', tauxTva: ' ', unite: ' ', nature: ' ' }, { prixAchatUnitaireHt: null }, { prixAchatUnitaireHt: '' }]) {
      const vide = devisPayload({ clientId: 'client-test', objet: 'TEST Temps passé', auTempsPasse: true, lignes: [{ ...ligne, ...extra }] });
      assert.deepEqual(vide.references[0].tempsPasse, { tarif: 'HORS_CONTRAT', prixUnitaireHt: null, tauxTva: null }, JSON.stringify(extra));
    }
    // Une ligne dont le drapeau vaut false ou null est une ligne ordinaire, chiffrée comme les autres.
    for (const drapeau of [false, null]) {
      const ordinaire = devisPayload({ clientId: 'client-test', objet: 'TEST Ordinaire', lignes: [{ tempsPasse: drapeau, designation: 'Câble', nature: 'FOURNITURE', quantite: '2', prixUnitaireHt: '3', tauxTva: '20' }] });
      assert.deepEqual([ordinaire.lignesCalculees[0].totalHt, ordinaire.references[0].tempsPasse, ordinaire.totalTtc], [6, undefined, 7.2], String(drapeau));
    }
  });

  test('une quantité positive au millième, l’heure, à l’heure hors contrat ou sous contrat, d’une prestation du catalogue', () => {
    // Le minimum et le pas du devis bornent ensuite la quantité (exigerQuantiteTempsPasse, plus bas).
    assert.equal(devisPayload({ clientId: 'client-test', objet: 'TEST', auTempsPasse: true, lignes: [{ ...ligne, quantite: '0.25' }] }).lignesCalculees[0].quantite, 0.25);
    for (const [extra, message] of [
      [{ quantite: '0' }, /Ligne de devis invalide/],
      [{ quantite: '1.0001' }, /Ligne de devis invalide/],
      [{ tarifTempsPasse: 'JOUR_HORS_CONTRAT' }, /forfait jour n’est pas proposé/],
      [{ tarifTempsPasse: undefined }, /forfait jour n’est pas proposé/],
      [{ unite: 'h' }, /comptée à l’heure/],
      [{ nature: 'FOURNITURE' }, /comptée à l’heure/],
      [{ catalogueFamille: 'articles' }, /reprend une main d’œuvre du catalogue/],
      [{ catalogueFamille: undefined, catalogueId: undefined }, /reprend une main d’œuvre du catalogue/],
      [{ prixUnitaireHt: '-1' }, /Ligne de devis invalide/],
      [{ tauxTva: '100.01' }, /Ligne de devis invalide/],
      [{ prixAchatUnitaireHt: '5' }, /pas de prix d’achat prévu/],
      // Prix d'achat envoyé : lu sur dix chiffres entiers, comme sur une ligne saisie, puis refusé ; au-delà, illisible.
      [{ prixAchatUnitaireHt: '9999999999.99' }, /pas de prix d’achat prévu/],
      [{ prixAchatUnitaireHt: '10000000000' }, /Prix d’achat prévu invalide/],
      // Blancs autour retirés : le prix d'achat est lu, puis refusé ; fait de blancs seuls, il n'est pas vide : illisible.
      [{ prixAchatUnitaireHt: ' 5 ' }, /pas de prix d’achat prévu/],
      [{ prixAchatUnitaireHt: '   ' }, /Prix d’achat prévu invalide/],
      [{ tempsPasse: 1 }, /« tempsPasse » doit valoir true ou false/],
    ]) assert.throws(() => devisPayload({ clientId: 'client-test', objet: 'TEST Temps passé invalide', auTempsPasse: true, lignes: [{ ...ligne, ...extra }] }), message, JSON.stringify(extra));
    assert.throws(() => devisPayload({ clientId: 'client-test', objet: 'TEST', auTempsPasse: 'oui', lignes: [ligne] }), /« auTempsPasse » doit valoir true ou false/);
    assert.equal(devisPayload({ clientId: 'client-test', objet: 'TEST', auTempsPasse: true, lignes: [{ ...ligne, quantite: '1', prixUnitaireHt: '', tauxTva: null, unite: ' heure ', nature: 'MAIN_OEUVRE' }] }).lignesCalculees[0].quantite, 1);
  });
});

describe('Temps passé : temps minimum facturé, pas, quantité de la ligne et mention (lot « facture au temps passé »)', async () => {
  const tp = await import('../dist/src/domaines/devis/tempsPasse.js');

  test('réglages : pas de 15, 30, 45 ou 60 minutes ou vide ; minimum multiple de 15 de 15 minutes à 8 heures, vide revenant à une heure', () => {
    for (const [brut, attendu] of [[null, null], ['', null], [15, 15], ['30', 30], [' 45 ', 45], ['060', 60]]) assert.equal(tp.lireReglagePasTempsPasse(brut), attendu, String(brut));
    for (const brut of [0, 1, 10, 14, 16, 59, 61, 90, '1e1', 'abc', '   ', 1.5, true]) assert.throws(() => tp.lireReglagePasTempsPasse(brut), /15, 30, 45 ou 60 minutes/, String(brut));
    for (const [brut, attendu] of [[null, 60], ['', 60], [15, 15], [480, 480], ['0090', 90], [' 120 ', 120]]) assert.equal(tp.lireReglageTempsMinimum(brut), attendu, String(brut));
    for (const brut of [0, 10, 14, 16, 50, 481, 495, -15, 1.5, 'abc', '   ', true]) assert.throws(() => tp.lireReglageTempsMinimum(brut), /multiple de 15, de 15 minutes à 8 heures/, String(brut));
  });

  test('réglages du jour figés par un devis : pas vide ou non admis refusé, minimum repris', () => {
    assert.throws(() => tp.reglagesTempsPasseDeLaSociete(null), /Réglez d’abord le pas du temps passé/);
    assert.throws(() => tp.reglagesTempsPasseDeLaSociete({ pasTempsPasseMinutes: null, tempsMinimumMinutes: 60 }), /Réglez d’abord le pas du temps passé/);
    assert.throws(() => tp.reglagesTempsPasseDeLaSociete({ pasTempsPasseMinutes: 10, tempsMinimumMinutes: 60 }), /Le pas du temps passé réglé \(10 minutes\) n’est plus admis/);
    assert.throws(() => tp.reglagesTempsPasseDeLaSociete({ pasTempsPasseMinutes: 1, tempsMinimumMinutes: 60 }), /\(1 minute\) n’est plus admis/);
    assert.deepEqual(tp.reglagesTempsPasseDeLaSociete({ pasTempsPasseMinutes: 45, tempsMinimumMinutes: 30 }), { pasTempsPasseMinutes: 45, tempsMinimumMinutes: 30 });
  });

  test('quantité de la ligne : le minimum figé puis des multiples du pas ; une heure au moins sans minimum (devis antérieur)', () => {
    const r = { tempsMinimumMinutes: 60, pasTempsPasseMinutes: 15 };
    for (const q of [1, 1.25, 1.5, 1.75, 2, 10]) assert.doesNotThrow(() => tp.exigerQuantiteTempsPasse(q, r), String(q));
    for (const q of [0.25, 0.75, 0.999, 1.001, 1.1, 1.3, 1.333]) assert.throws(() => tp.exigerQuantiteTempsPasse(q, r), /\(1 h\), puis des tranches de 15 minutes : en heures, 1 ; 1,25 ; 1,5…/, String(q));
    const r2 = { tempsMinimumMinutes: 30, pasTempsPasseMinutes: 45 };
    for (const q of [0.5, 1.25, 2, 2.75]) assert.doesNotThrow(() => tp.exigerQuantiteTempsPasse(q, r2), String(q));
    for (const q of [1, 0.75, 1.5]) assert.throws(() => tp.exigerQuantiteTempsPasse(q, r2), /\(30 min\), puis des tranches de 45 minutes : en heures, 0,5 ; 1,25 ; 2…/, String(q));
    const ancien = { tempsMinimumMinutes: null, pasTempsPasseMinutes: 10 };
    for (const q of [1, 1.001, 1.333, 10.125]) assert.doesNotThrow(() => tp.exigerQuantiteTempsPasse(q, ancien), String(q));
    assert.throws(() => tp.exigerQuantiteTempsPasse(0.999, ancien), /au moins une heure/);
  });

  test('durée et mention : minimum et pas, total minimum ou estimé ; texte d’alors sans minimum', () => {
    for (const [minutes, texte] of [[15, '15 min'], [30, '30 min'], [60, '1 h'], [75, '1 h 15 min'], [90, '1 h 30 min'], [480, '8 h']]) assert.equal(tp.dureeTempsPasse(minutes), texte);
    const devis = (quantite, extra = {}) => ({ auTempsPasse: true, pasTempsPasseMinutes: 15, tempsMinimumMinutes: 60, lignes: [{ tempsPasse: false, tarifTempsPasse: null, prixUnitaireHt: 3, quantite: 2 }, { tempsPasse: true, tarifTempsPasse: 'HORS_CONTRAT', prixUnitaireHt: 45.5, quantite }], ...extra });
    const regle = (pas = 15, minimum = '1 h', tarif = 'hors contrat', prix = '45,50 €') => `Devis au temps passé : au prix de ${prix} HT de l’heure (tarif à l’heure ${tarif}), hors matériel, le temps passé se facture avec un minimum de ${minimum}, puis par tranches de ${pas} minutes au-delà, toute tranche commencée étant due.`;
    assert.equal(tp.mentionTempsPasse(devis(1)), `${regle()} Le total de ce devis est un minimum.`);
    assert.equal(tp.mentionTempsPasse(devis(1.5)), `${regle()} Ce devis prévoit 1 h 30 min : son total est une estimation, la facture reprenant le temps réellement passé, avec au moins le minimum.`);
    assert.equal(tp.mentionTempsPasse(devis(0.5, { tempsMinimumMinutes: 30, pasTempsPasseMinutes: 45 })), `${regle(45, '30 min')} Le total de ce devis est un minimum.`);
    assert.equal(tp.mentionTempsPasse(devis(8, { tempsMinimumMinutes: 480, pasTempsPasseMinutes: 60 })), `${regle(60, '8 h')} Le total de ce devis est un minimum.`);
    assert.equal(tp.mentionTempsPasse(devis(1, { tempsMinimumMinutes: null, pasTempsPasseMinutes: 10 })), 'Devis au temps passé : une heure minimum facturée au prix de 45,50 € HT de l’heure (tarif à l’heure hors contrat), hors matériel ; au-delà de la première heure, le temps passé se facture par tranches de 10 minutes, toute tranche commencée étant due. Le total de ce devis est un minimum.');
    assert.equal(tp.mentionTempsPasse(devis(1, { tempsMinimumMinutes: undefined, pasTempsPasseMinutes: 1 })).includes('par tranches de 1 minute,'), true);
    assert.equal(tp.mentionTempsPasse(devis(1, { auTempsPasse: false })), null);
    assert.equal(tp.mentionTempsPasse(devis(1, { pasTempsPasseMinutes: null })), null);
  });
});

test('peutVoirFinance : jamais pour un technicien, même avec un accès financier enregistré', () => {
  assert.equal(peutVoirFinance({ role: 'TECHNICIEN', accesFinance: true }), false);
  assert.equal(peutVoirFinance({ role: 'CONDUCTEUR_TRAVAUX', accesFinance: true }), true);
  assert.equal(peutVoirFinance({ role: 'CONDUCTEUR_TRAVAUX', accesFinance: false }), false);
  assert.equal(peutVoirFinance({ role: 'SUPERADMIN', accesFinance: false }), true);
});

// Ajout du second audit interne de #293 : l'auteur du journal SAV.
describe('Facture au temps passé : heures facturées (lot « facture au temps passé », seconde PR)', async () => {
  const { grilleTempsPasse, minutesFacturees, heuresDesMinutes } = await import('../dist/src/domaines/factures/tempsPasse.js');
  const facturees = (minutesSaisies, devis, quantiteLigne = 1) => {
    const minutes = minutesFacturees(minutesSaisies, grilleTempsPasse(devis, quantiteLigne));
    return [minutes.toString(), heuresDesMinutes(minutes).toString()];
  };

  test('devis fait depuis le temps minimum : au moins le minimum, puis toute tranche du pas commencée au-delà', () => {
    const devis = { tempsMinimumMinutes: 60, pasTempsPasseMinutes: 15 };
    // Décision « Une fois au total » : 40 min puis 30 min font 1 h 10, soit 1 h 15 facturée.
    assert.deepEqual(facturees(70, devis), ['75', '1.25']);
    for (const [saisies, attendu] of [[0, ['60', '1']], [10, ['60', '1']], [60, ['60', '1']], [60.6, ['75', '1.25']], [75, ['75', '1.25']], [75.6, ['90', '1.5']], [480, ['480', '8']]]) {
      assert.deepEqual(facturees(saisies, devis), attendu, `${saisies} min`);
    }
    // Minimum de 30 min et pas de 45 min : l'ancre est le minimum, et non la première heure.
    const court = { tempsMinimumMinutes: 30, pasTempsPasseMinutes: 45 };
    for (const [saisies, attendu] of [[20, ['30', '0.5']], [31.2, ['75', '1.25']], [75, ['75', '1.25']], [76.2, ['120', '2']]]) {
      assert.deepEqual(facturees(saisies, court), attendu, `${saisies} min`);
    }
    // Les heures de la ligne du devis ne sont qu'une prévision : elles ne changent rien au plancher.
    assert.deepEqual(facturees(10, devis, 2), ['60', '1']);
  });

  test('devis antérieur au temps minimum : les heures de sa ligne pour plancher, puis le pas au-delà', () => {
    // Décision « Les heures de la ligne » : la mention annonçait 2 heures minimum facturées.
    const ancien = { tempsMinimumMinutes: null, pasTempsPasseMinutes: 45 };
    for (const [saisies, attendu] of [[30, ['120', '2']], [120, ['120', '2']], [120.6, ['165', '2.75']], [165, ['165', '2.75']], [166.2, ['210', '3.5']]]) {
      assert.deepEqual(facturees(saisies, ancien, 2), attendu, `${saisies} min`);
    }
    // Une ligne d'une heure : la règle d'alors (une heure au moins, puis le pas).
    assert.deepEqual(facturees(61.2, { tempsMinimumMinutes: null, pasTempsPasseMinutes: 7 }, 1), ['67', '1.117']);
    // Ligne au millième (1,333 h, soit 79,98 min) et pas de 20 minutes, qui divise l'heure mais ne vaut pas un
    // nombre entier de millièmes d'heure : la quantité s'arrondit au millième le plus proche.
    const vingt = { tempsMinimumMinutes: null, pasTempsPasseMinutes: 20 };
    assert.deepEqual(facturees(60, vingt, '1.333'), ['79.98', '1.333']);
    assert.deepEqual(facturees(81, vingt, '1.333'), ['99.98', '1.666']);
    assert.deepEqual(facturees(100.2, vingt, '1.333'), ['119.98', '2']);
    // L'arrondi vient du pas, et non de la ligne : sur une ligne d'une heure, une tranche de 20 minutes
    // s'arrondit (1 h 20, soit 1,333 h), une tranche de 9 minutes, qui ne divise pas l'heure, est exacte
    // (1 h 09, soit 1,15 h). La quantité n'est exacte que pour un pas multiple de 3 minutes.
    assert.deepEqual(facturees(66, vingt, 1), ['80', '1.333']);
    assert.deepEqual(facturees(61, { tempsMinimumMinutes: null, pasTempsPasseMinutes: 9 }, 1), ['69', '1.15']);
  });
});

describe('Lot pilote 5 : auteur du journal SAV', () => {
  // Décision de Nelson du 22-10-2026 : la génération automatique écrit au nom du compte système.
  test('la génération automatique écrit au nom du compte système ; une requête sans compte est refusée', async () => {
    const { auteurJournalSav } = await import('../dist/src/domaines/interventions/metier.js');
    const { COMPTE_SYSTEME_ID, NOM_COMPTE_SYSTEME } = await import('../dist/src/droits/roles.js');
    assert.deepEqual(auteurJournalSav(null), { auteurId: '00000000-0000-4000-8000-000000000001', auteurNom: 'Iris (automatique)' });
    assert.deepEqual([COMPTE_SYSTEME_ID, NOM_COMPTE_SYSTEME], ['00000000-0000-4000-8000-000000000001', 'Iris (automatique)']);
    assert.deepEqual(auteurJournalSav({ user: { id: 'compte', name: 'Nom' } }), { auteurId: 'compte', auteurNom: 'Nom' });
    assert.throws(() => auteurJournalSav({}), /sans compte auteur/);
  });
});

// Lot pilote 5 : alerte de la génération automatique des visites, montrée aux administrateurs.
describe('Alerte de la génération automatique des visites', () => {
  const instant = new Date('2026-06-15T10:00:00.000Z');
  const jour = (iso) => new Date(`${iso}T00:00:00.000Z`);
  const etat = (modifs) => ({ anticipation: 30, minuteurActif: true, jour: '2026-06-15', instant, derniere: null, derniereAutomatique: null, ...modifs });
  const passage = (modifs) => ({ jour: jour('2026-06-15'), statut: 'REUSSIE', debut: new Date('2026-06-15T00:05:00.000Z'), erreurs: [], ...modifs });

  test('un passage réussi d’hier ou d’aujourd’hui, ou aucun passage encore, ne déclenche rien', () => {
    assert.equal(alerteGenerationVisites(etat({})), null);
    assert.equal(alerteGenerationVisites(etat({ derniere: passage({}), derniereAutomatique: passage({}) })), null);
    const hier = passage({ jour: jour('2026-06-14') });
    assert.equal(alerteGenerationVisites(etat({ derniere: hier, derniereAutomatique: hier })), null);
  });

  test('un dernier passage en échec est signalé, avec son jour et son nombre d’erreurs', () => {
    const echec = passage({ statut: 'ECHEC', erreurs: [{ contratId: 'a' }, { contratId: 'b' }] });
    assert.match(alerteGenerationVisites(etat({ derniere: echec, derniereAutomatique: echec })), /du 15-06-2026 est en échec \(2 erreurs\)/);
    const uneErreur = passage({ statut: 'ECHEC', erreurs: [{ contratId: 'a' }] });
    assert.match(alerteGenerationVisites(etat({ derniere: uneErreur })), /\(1 erreur\)/);
  });

  test('un passage resté en cours plus d’une heure est signalé interrompu ; en cours depuis moins, rien', () => {
    const recent = passage({ statut: 'EN_COURS', debut: new Date('2026-06-15T09:01:00.000Z') });
    assert.equal(alerteGenerationVisites(etat({ derniere: recent, derniereAutomatique: recent })), null);
    const ancien = passage({ statut: 'EN_COURS', debut: new Date('2026-06-15T08:59:00.000Z') });
    assert.match(alerteGenerationVisites(etat({ derniere: ancien, derniereAutomatique: ancien })), /du 15-06-2026 s’est interrompue/);
  });

  test('sans passage automatique depuis avant-hier, alerte si le minuteur tourne, et seulement alors', () => {
    const avantHier = passage({ jour: jour('2026-06-13') });
    assert.match(alerteGenerationVisites(etat({ derniere: avantHier, derniereAutomatique: avantHier })), /n’a pas tourné depuis le 13-06-2026/);
    assert.equal(alerteGenerationVisites(etat({ derniere: avantHier, derniereAutomatique: avantHier, minuteurActif: false })), null);
    // Un passage manuel réussi ne remplace pas le passage automatique manquant.
    assert.match(alerteGenerationVisites(etat({ derniere: passage({}), derniereAutomatique: avantHier })), /n’a pas tourné depuis le 13-06-2026/);
  });

  test('une génération désactivée (anticipation vide) ne signale rien, même après un échec', () => {
    const echec = passage({ statut: 'ECHEC', erreurs: [{ contratId: 'a' }] });
    assert.equal(alerteGenerationVisites(etat({ anticipation: null, derniere: echec, derniereAutomatique: passage({ jour: jour('2026-01-01') }) })), null);
  });
});

// Lot 6a-2, troisième audit (N3) : les tableaux à chasse fixe des documents (devis, factures) se
// calent sur le texte tel qu'il s'imprime ; un accent à recomposer ou un caractère invisible ne
// décale pas les colonnes.
describe('Lot 6a-2 : colonnes à chasse fixe des documents', () => {
  test('chaque cellule est mesurée telle qu’elle s’imprime ; une valeur trop large garde un séparateur', async () => {
    const { ligneColonnes } = await import('../dist/src/domaines/documents/gabarit.js');
    const largeurs = [10, 8, 6];
    assert.equal(ligneColonnes(['Café', '2 pièce', '1 234'], largeurs), 'Café       2 pièce 1 234');
    assert.equal(ligneColonnes(['Café', '2 pièce', '1 234'], largeurs), 'Café       2 pièce 1 234');
    // Une valeur aussi large que sa colonne garde elle aussi son séparateur.
    assert.equal(ligneColonnes(['A', '12345678', 'x'], largeurs), 'A          12345678     x');
    // Audit n° 4 : une cellule reste sur sa ligne, même avec un saut de ligne saisi (\n, \r, U+2028).
    for (const unite of ['m\nl', 'm\rl', 'm\r\nl', 'm\u2028l']) assert.equal(ligneColonnes(['A', unite, 'x'], largeurs), 'A              m l     x');
  });

  test('le repli d’une désignation se mesure sur le texte imprimé', async () => {
    const { replierTexte } = await import('../dist/src/domaines/documents/gabarit.js');
    // L'espace sans chasse et la marque d'ordre des octets, invisibles, ne coupent pas un mot.
    assert.deepEqual(replierTexte('Café x﻿y co­op', 6), ['Café', 'xy', 'coop']);
    assert.deepEqual(replierTexte('Café noir', 9), ['Café noir']);
    // Audit n° 4 : un retour chariot seul sépare deux mots, comme une fin de ligne Windows.
    assert.deepEqual(replierTexte('10\r20 m', 9), ['10 20 m']);
    assert.deepEqual(replierTexte('10\r\n20 m', 9), ['10 20 m']);
  });

  // Audit n° 18 : toutes les fins de ligne d'un texte sont converties, et non la première seule ;
  // une cellule reste sur sa ligne, quel que soit le nombre de sauts de ligne saisis.
  test('chaque fin de ligne d’un texte est convertie, et non la première seule', async () => {
    const { ligneColonnes, replierTexte, texteWinAnsi } = await import('../dist/src/domaines/documents/gabarit.js');
    assert.equal(texteWinAnsi('10\r20\r30'), '10\n20\n30');
    assert.equal(texteWinAnsi('10\r\n20\r\n30'), '10\n20\n30');
    assert.deepEqual(replierTexte('10\r20\r30 m', 12), ['10 20 30 m']);
    for (const unite of ['m\nl\nk', 'm\r\nl\rk']) assert.equal(ligneColonnes(['A', unite, 'x'], [10, 8, 6]), 'A            m l k     x');
  });

  // Audit n° 5 : chaque équivalent et chaque invisible de la table, un par un, entre deux lettres.
  test('chaque équivalent de même sens et chaque invisible documentés', async () => {
    const { texteWinAnsi } = await import('../dist/src/domaines/documents/gabarit.js');
    const entre = (code) => texteWinAnsi(`a${String.fromCodePoint(code)}b`);
    const espaces = [0x09, ...Array.from({ length: 11 }, (_, rang) => 0x2000 + rang), 0x202f, 0x205f, 0x3000];
    for (const code of espaces) assert.equal(entre(code), 'a b', `U+${code.toString(16)}`);
    for (const code of [0x2010, 0x2011, 0x2012, 0x2212]) assert.equal(entre(code), 'a-b', `U+${code.toString(16)}`);
    assert.equal(entre(0x2264), 'a<=b');
    assert.equal(entre(0x2265), 'a>=b');
    // Même glyphe, même sens (audit n° 5, N2) : 10 μF s'imprime 10 µF, l'apostrophe modificative ’.
    assert.equal(entre(0x03bc), 'a\u00b5b');
    assert.equal(entre(0x02bc), 'a\u2019b');
    // Séparateurs de ligne et de paragraphe, fins de ligne Windows et anciennes : un saut de ligne.
    for (const code of [0x0a, 0x0d, 0x2028, 0x2029]) assert.equal(entre(code), 'a\nb', `U+${code.toString(16)}`);
    assert.equal(texteWinAnsi('a\r\nb'), 'a\nb');
    // Audit n° 6 : le gluon de graphèmes (U+034F), invisible, est le septième caractère retiré.
    for (const code of [0xad, 0x034f, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff]) assert.equal(entre(code), 'ab', `U+${code.toString(16)}`);
    // Les autres caractères de mise en forme invisibles deviennent « ? », comme le dit la passation.
    for (const code of [0x200e, 0x200f, 0x202a, 0x202e, 0x2066, 0x2062, 0xfe0f]) assert.equal(entre(code), 'a?b', `U+${code.toString(16)}`);
    assert.equal(texteWinAnsi('©\ufe0f'), '©?');
  });

  // Audit n° 7 : le jeu des polices standard (WinAnsi : ASCII imprimable, Latin-1 et les 27 caractères
  // de la page de code 1252 de 0x80 à 0x9F) s'imprime tel quel, et lui seul. Un caractère retiré du
  // jeu par erreur (–, •, Ÿ, ~, ÿ…) changerait le PDF des factures déjà émises ; un caractère ajouté
  // à tort brouillerait la ligne. Le trait d'union conditionnel (U+00AD) est retiré, comme documenté.
  test('les caractères du jeu WinAnsi s’impriment tels quels, et eux seuls', async () => {
    const { texteWinAnsi } = await import('../dist/src/domaines/documents/gabarit.js');
    const page1252 = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
    const attendus = [0x0a, ...Array.from({ length: 0x5f }, (_, rang) => 0x20 + rang),
      ...Array.from({ length: 0x60 }, (_, rang) => 0xa0 + rang).filter((code) => code !== 0xad),
      ...[...page1252].map((caractere) => caractere.codePointAt(0))].sort((a, b) => a - b);
    assert.equal(new Set(attendus).size, 1 + 95 + 95 + 27);
    const inchanges = [];
    for (let code = 0; code <= 0xffff; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const caractere = String.fromCodePoint(code);
      if (texteWinAnsi(`a${caractere}b`) === `a${caractere}b`) inchanges.push(code);
    }
    assert.deepEqual(inchanges, attendus);
  });
});

// Audit n° 8 : bornes de la table des remplacements. Une ligature ou une forme pleine chasse aux
// extrémités de leur plage garde ses lettres ; un accent aux extrémités des plages retirées
// s'efface (lettre de base) ; les surimpressions et les barres au-dessus, gardées, deviennent « ? ».
describe('Lot 6a-2 : bornes des remplacements hors WinAnsi', () => {
  test('ligatures, pleine chasse et accents aux bornes de leurs plages', async () => {
    const { texteWinAnsi } = await import('../dist/src/domaines/documents/gabarit.js');
    for (const [saisi, imprime] of [['ﬀ', 'ff'], ['ﬆ', 'st'], ['！', '!'], ['～', '~'], ['｟', '?']]) {
      assert.equal(texteWinAnsi(saisi), imprime, `U+${saisi.codePointAt(0).toString(16)}`);
    }
    // Accent retiré, en forme composée (ā, ă) comme isolée après une lettre sans forme composée.
    assert.equal(texteWinAnsi('āă'), 'aa');
    for (const code of [0x0300, 0x0304, 0x0306, 0x0333, 0x0339, 0x033e, 0x0340, 0x036f]) {
      assert.equal(texteWinAnsi(`x${String.fromCodePoint(code)}`), 'x', `U+${code.toString(16)}`);
    }
    for (const code of [0x0305, 0x0334, 0x0338, 0x033f, 0x0370]) {
      assert.equal(texteWinAnsi(`x${String.fromCodePoint(code)}`), 'x?', `U+${code.toString(16)}`);
    }
  });
});

// Lot #587, volet droits et sécurité (cadrage v2, périmètre 1 et « Tests » : « Tests unitaires de booleenStrict : corps
// undefined, null, tableau ; valeurs chaînes, nombres, objets, null ; clé absente, champ obligatoire puis facultatif »).
// Le lecteur est appelé directement : seuls true et false sont admis ; toute autre valeur présente, null compris
// (lecture de #570), est refusée au message « « <clé> » doit valoir true ou false. » ; la présence est testée par
// Object.hasOwn ; un corps qui n'est pas un objet (Express 5 laisse req.body à undefined sans corps JSON) est lu comme
// vide, sans TypeError ; la clé absente est admise (undefined) pour un champ facultatif et refusée pour un champ
// obligatoire.
const { booleenStrict } = await import('../dist/src/commun/validation.js');
describe('Lot #587 : drapeau d’un corps d’API lu en booléen strict (booleenStrict)', () => {
  const refus = (cle) => ({ ok: false, erreur: `« ${cle} » doit valoir true ou false.` });
  const OPTIONS = [{ obligatoire: true }, { obligatoire: false }];

  test('true et false sont admis tels quels, que le champ soit obligatoire ou facultatif', () => {
    for (const options of OPTIONS) {
      assert.deepEqual(booleenStrict({ actif: true }, 'actif', options), { ok: true, valeur: true });
      assert.deepEqual(booleenStrict({ actif: false }, 'actif', options), { ok: true, valeur: false });
      // Les autres clés du corps n'y changent rien.
      assert.deepEqual(booleenStrict({ actif: false, active: 'x', estCommercial: null }, 'actif', options), { ok: true, valeur: false });
    }
  });

  test('toute autre valeur présente est refusée, null compris, au message qui nomme la clé : chaînes, nombres, objets, tableaux, booléen emballé', () => {
    const valeurs = ['false', 'true', '0', '1', '', 'oui', 0, 1, -1, Number.NaN, null, {}, { valeur: true }, [], [true], [false], new Boolean(false), new Boolean(true), undefined];
    for (const options of OPTIONS) {
      for (const valeur of valeurs) {
        for (const cle of ['actif', 'accesFinance', 'estCommercial', 'active']) {
          assert.deepEqual(booleenStrict({ [cle]: valeur }, cle, options), refus(cle), `${cle} = ${String(valeur)} (${typeof valeur}), ${JSON.stringify(options)}`);
        }
      }
    }
  });

  test('clé absente : refusée pour un champ obligatoire, admise sans valeur (undefined) pour un champ facultatif ; une clé voisine ou héritée ne compte pas', () => {
    const absents = [{}, { active: true }, { Actif: true }, Object.create({ actif: true }), JSON.parse('{"__proto__": {"actif": true}}')];
    for (const corps of absents) {
      assert.deepEqual(booleenStrict(corps, 'actif', { obligatoire: true }), refus('actif'), `obligatoire, ${JSON.stringify(corps)}`);
      assert.deepEqual(booleenStrict(corps, 'actif', { obligatoire: false }), { ok: true, valeur: undefined }, `facultatif, ${JSON.stringify(corps)}`);
    }
  });

  test('corps absent, null, tableau ou scalaire : lu comme un corps vide, sans erreur levée', () => {
    const corpsNonObjets = [undefined, null, [], [true], [{ actif: true }], 'actif', 'true', true, false, 0, 1];
    for (const corps of corpsNonObjets) {
      assert.doesNotThrow(() => booleenStrict(corps, 'actif', { obligatoire: true }), `corps ${JSON.stringify(corps)}`);
      assert.deepEqual(booleenStrict(corps, 'actif', { obligatoire: true }), refus('actif'), `obligatoire, corps ${JSON.stringify(corps)}`);
      assert.deepEqual(booleenStrict(corps, 'actif', { obligatoire: false }), { ok: true, valeur: undefined }, `facultatif, corps ${JSON.stringify(corps)}`);
    }
  });
});

// Lot Z : heures d'une intervention au quart d'heure, zéro compris (réponse de Nelson du 23-11-2026, mot pour mot : « les
// heures sur une intervention Passe au quart d'heure »). Cadrage v2 du lot Z, point 2 et « Tests » (« Unitaire serveur :
// heuresAuQuartDHeure avec et sans zéro (validation.test.mjs, par dist/src/commun/validation.js) ») : la règle du lot W passe dans
// commun/validation.ts avec un second paramètre `zeroAutorise = false`, comme nombreDecimalNonNegatif. Sans lui (heures d'un
// chantier, lot W), zéro reste refusé ; avec lui (heures d'une intervention), zéro est admis ; dans les deux cas, une saisie
// hors du quart d'heure est refusée, jamais arrondie, et la valeur admise est rendue telle que lue. La fonction compilée est
// comparée à la même règle écrite en centièmes entiers (BigInt), sans flottant, sur les saisies à 0, 1 ou 2 décimales, à la
// virgule, au point et en nombre, de 0 à 300 h, autour de 16 384 h (2^14) et de 99 999 900 à 99 999 999 h. Mutants tués
// (cadrage, « Tests ») : contrôle retiré (« 1,1 » admis), zéro refusé avec `zeroAutorise` ou admis sans lui, pas de 0,50 (« 1,25 »
// refusé), arrondi au lieu du refus (« 1,1 » rendu 1), trois décimales admises (« 3,250 »).
describe('Heures au quart d’heure, avec et sans zéro (lots W et Z) : heuresAuQuartDHeure de commun/validation', () => {
  test('témoins : zéro refusé par défaut et admis avec zeroAutorise ; « 1,25 », « 0,75 », « 2,5 » admis tels quels ; « 1,1 », « 0,2 », « 0,05 », « 3,250 », « 123456789 », « -0,25 » refusés, jamais arrondis', async () => {
    const module = await import('../dist/src/commun/validation.js');
    const heuresAuQuartDHeure = module.heuresAuQuartDHeure ?? module.default?.heuresAuQuartDHeure;
    assert.equal(typeof heuresAuQuartDHeure, 'function', 'heuresAuQuartDHeure exportée par commun/validation');
    const zeros = ['0', '0,00', '0.0', '00', 0];
    // Sans zéro (défaut et false explicite) : lecture écartée, zéro admis sur un chantier.
    assert.deepEqual(zeros.map((v) => heuresAuQuartDHeure(v)), zeros.map(() => null), 'zéro refusé par défaut');
    assert.deepEqual(zeros.map((v) => heuresAuQuartDHeure(v, false)), zeros.map(() => null), 'zéro refusé sans zeroAutorise');
    // Avec zéro : lecture écartée, zéro refusé sur une intervention (règle du lot W reprise telle quelle).
    assert.deepEqual(zeros.map((v) => heuresAuQuartDHeure(v, true)), zeros.map(() => 0), 'zéro admis avec zeroAutorise');
    // Quarts admis, rendus tels que lus (lecture écartée : un arrondi qui rendrait une autre valeur), avec ou sans zéro.
    const admises = [['1,25', 1.25], ['0,75', 0.75], ['0,25', 0.25], ['2', 2], ['2,5', 2.5], ['2,50', 2.5], ['3,00', 3], ['1.25', 1.25], [1.25, 1.25], ['99999999,75', 99999999.75], [' 1,25 ', 1.25]];
    for (const zeroAutorise of [false, true]) {
      assert.deepEqual(admises.map(([v]) => heuresAuQuartDHeure(v, zeroAutorise)), admises.map(([, attendu]) => attendu), `quarts admis (zeroAutorise ${zeroAutorise})`);
    }
    // Refusés, avec ou sans zéro : centième et dixième (lecture écartée : arrondi au quart, « 1,1 » rendu 1 ou 1,25 ; « 0,05 »
    // rendu 0 avec zeroAutorise), trois décimales (« 3,250 », « 0,000 »), neuf chiffres, signe, vide, notation scientifique.
    const refusees = ['1,1', '0,2', '1,10', '0,05', '0,01', '0,1', '1,26', '1,24', '2,01', '2,24', '3,250', '0,000', '1,125', '123456789', '-0,25', '', '   ', null, undefined, '1e2', 'abc', 1.1, 0.05, -0.25, Number.NaN];
    for (const zeroAutorise of [false, true]) {
      assert.deepEqual(refusees.map((v) => heuresAuQuartDHeure(v, zeroAutorise)), refusees.map(() => null), `hors du quart d’heure (zeroAutorise ${zeroAutorise})`);
    }
  });

  test('règle exacte sur tout le domaine, avec et sans zéro : heuresAuQuartDHeure comparée à la règle en centièmes entiers, à la virgule, au point et en nombre ; la valeur admise est celle lue', async () => {
    const module = await import('../dist/src/commun/validation.js');
    const heuresAuQuartDHeure = module.heuresAuQuartDHeure ?? module.default?.heuresAuQuartDHeure;
    assert.equal(typeof heuresAuQuartDHeure, 'function');
    const exacte = (texte, zeroAutorise) => {
      const lu = /^(\d{1,8})(?:[,.](\d{1,2}))?$/.exec(texte);
      if (!lu) return false;
      const centiemes = BigInt(lu[1]) * 100n + BigInt((lu[2] ?? '').padEnd(2, '0'));
      return (centiemes > 0n || zeroAutorise) && centiemes % 25n === 0n;
    };
    const ecarts = [];
    let saisies = 0;
    const comparer = (valeur, texte) => {
      for (const zeroAutorise of [false, true]) {
        saisies += 1;
        const rendu = heuresAuQuartDHeure(valeur, zeroAutorise);
        const attendu = exacte(texte, zeroAutorise) ? Number(texte.replace(',', '.')) : null;
        if (rendu !== attendu && ecarts.length < 10) ecarts.push(`${typeof valeur === 'number' ? `${texte} en nombre` : `« ${texte} »`} (zeroAutorise ${zeroAutorise}) : ${rendu} au lieu de ${attendu}`);
      }
    };
    const fractions = [...Array.from({ length: 10 }, (_, i) => String(i)), ...Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0'))];
    const entiers = [
      ...Array.from({ length: 301 }, (_, i) => i),
      ...Array.from({ length: 21 }, (_, i) => 16_374 + i),
      ...Array.from({ length: 100 }, (_, i) => 99_999_900 + i),
    ];
    for (const entier of entiers) {
      comparer(String(entier), String(entier));
      for (const fraction of fractions) {
        for (const separateur of [',', '.']) comparer(`${entier}${separateur}${fraction}`, `${entier}${separateur}${fraction}`);
        const nombre = Number(`${entier}.${fraction}`);
        comparer(nombre, String(nombre));
      }
    }
    assert.deepEqual(ecarts, [], `écarts entre le serveur et la règle exacte (${saisies} saisies)`);
  });
});

// Lot AB : coût de la main-d'œuvre arrondi au centime ligne par ligne, partout (réponse de Nelson du 24-11-2026, point 2, mot
// pour mot : « Arrindir chaque ligne » ; cadrage v2 du lot AB, points 1 et 2, lectures L1 et L2 ; « Tests » : « Aucun test
// unitaire ne sépare aujourd'hui les deux conventions : en ajouter un »). La fonction commune de commun/montants.ts, compilée,
// est appelée directement, puis computeChantierMetrics sur ses trois boucles et totalHeuresInterventionAuCentime, qui la reprend
// sans changer ses résultats. Montants, classés C : chaque attendu écrit la lecture qu'il écarte. Les requêtes HTTP du lot sont
// jouées dans arrondi-main-oeuvre.test.mjs.
const { coutLigneHeuresAuCentime, coutLigneHeures } = await import('../dist/src/commun/montants.js');
const { totalHeuresInterventionAuCentime } = await import('../dist/src/domaines/interventions/metier.js');
const { Prisma: PrismaLotAB } = await import('@prisma/client');

describe('Lot AB : coût d’une ligne de main-d’œuvre arrondi au centime, moitié vers le haut, avant toute somme', () => {
  // Jeu du cadrage v2 : 3,25 h et 0,25 h à 37,85 €/h, puis trois fois 0,25 h à 10,02 €/h. Attendu 140,00 € (123,01 + 9,46 +
  // 3 × 2,51). Lectures écartées : somme exacte, arrondie ou tronquée, 139,99 € ; arrondi au pair, troncature ou moitié vers le
  // bas par ligne, 139,97 € ; arrondi par excès par ligne, 140,02 €.
  const JEU = [[3.25, 37.85], [0.25, 37.85], [0.25, 10.02], [0.25, 10.02], [0.25, 10.02]];
  const lignes = (ordre) => ordre.map(([nbrHeures, tauxHoraireApplique]) => ({ nbrHeures, tauxHoraireApplique }));

  test('coût d’une ligne : heures × taux en décimal exact, arrondi au centime moitié vers le haut (lecture L1), en nombre comme en décimal', () => {
    const CAS = [
      // [heures, taux, attendu] ; lecture écartée en commentaire.
      [3.25, 37.85, 123.01], // produit exact 123,0125 (avant le lot) ; arrondi par excès 123,02
      [0.25, 37.85, 9.46], // produit exact 9,4625 ; arrondi par excès 9,47
      [0.25, 10.02, 2.51], // produit exact 2,505 ; au pair, troncature ou moitié vers le bas 2,50 ; toFixed(2) 2,50
      [0.5, 0.01, 0.01], // lecture L1, « 0,005 € donne 0,01 € » ; au pair ou troncature 0,00
      [2.5, 0.41, 1.03], // produit exact 1,025 ; Math.round(h × t × 100) / 100 en flottant 1,02 (1,025 vaut 1,02499… en binaire) ; au pair 1,02
      [0.75, 30.9, 23.18], // produit exact 23,175 ; en flottant 23,174999…, que donnent 23,17 aussi bien Math.round(h × t × 100) / 100 que centimes(h × t) (Number.EPSILON n'y suffit pas) ou un décimal construit sur le produit flottant ; au pair 23,18
      [99999999.25, 0.02, 1999999.99], // borne des heures (Decimal(10, 2)) : produit exact 1 999 999,985 ; au pair ou troncature 1 999 999,98
      [1.1, 1.1, 1.21], // produit flottant 1,2100000000000002
      [0.75, 40, 30], // sans reste : aucun arrondi
      [0, 37.85, 0], // zéro heure, admis avec son motif sur une intervention (lot Z)
    ];
    for (const [heures, taux, attendu] of CAS) {
      assert.equal(coutLigneHeures(heures, taux), attendu, `${heures} h × ${taux} € en nombres`);
      const enDecimal = coutLigneHeuresAuCentime(new PrismaLotAB.Decimal(String(heures)), new PrismaLotAB.Decimal(String(taux)));
      assert.ok(PrismaLotAB.Decimal.isDecimal(enDecimal), 'rend un décimal');
      assert.equal(enDecimal.toString(), String(attendu), `${heures} h × ${taux} € en décimaux`);
      assert.equal(coutLigneHeuresAuCentime(String(heures), String(taux)).toString(), String(attendu), `${heures} h × ${taux} € en chaînes`);
    }
    // Les durées ne sont jamais arrondies (#253, point 2) : seul le produit l'est. Lecture écartée : 0,25 h arrondie à l'heure
    // (0 €) ou à la demi-heure (5,01 €).
    assert.deepEqual(JEU.map(([heures, taux]) => coutLigneHeures(heures, taux)), [123.01, 9.46, 2.51, 2.51, 2.51]);
  });

  test('computeChantierMetrics : le jeu du cadrage coûte 140,00 € dans chacune des trois boucles, pointages, intervention issue du devis et suites, quel que soit l’ordre des lignes (#198)', () => {
    const params = { margeCommercialeActive: true, planningActif: true };
    const base = { budgetGlobalVendu: 1000, budgetMaterielVendu: 0, budgetMainOeuvreVendu: 140, heuresVendues: 10, achats: [] };
    for (const ordre of [JEU, [...JEU].reverse(), [JEU[2], JEU[0], JEU[3], JEU[1], JEU[4]]]) {
      const quoi = ordre.map(([h, t]) => `${h} h à ${t} €`).join(', ');
      // Pointages : main-d'œuvre, dépenses et coût horaire du chantier sur 140,00 € ; budget de main-d'œuvre de 140 € consommé à
      // 100 %, non dépassé (lecture écartée : l'arrondi par excès, 140,02 €, le dépasserait) ; marge 860,00 € (lectures écartées :
      // 860,01 €, 860,03 €, 859,98 €).
      const pointages = computeChantierMetrics({ ...base, pointages: lignes(ordre) }, params, true);
      assert.deepEqual([pointages.heuresRealisees, pointages.moReel, pointages.totalDepenses, pointages.margeCommerciale, pointages.pctMainOeuvre], [4.25, 140, 140, 860, 100], `pointages : ${quoi}`);
      assert.equal(pointages.alertes.includes('MAIN_OEUVRE_DEPASSEE'), false, `pointages : ${quoi}`);
      // Intervention issue du devis : compte comme le travail du chantier (heures réalisées comprises).
      const devis = computeChantierMetrics({ ...base, pointages: [], coutsInterventionDevis: { heures: lignes(ordre), achats: [] } }, params, true);
      assert.deepEqual([devis.heuresRealisees, devis.moReel, devis.margeCommerciale, devis.coutsInterventionDevis], [4.25, 140, 860, { heures: 4.25, coutMainOeuvre: 140, materiel: 0 }], `intervention du devis : ${quoi}`);
      // Suites : leurs heures restent hors des heures réalisées (décision du 27-10-2026).
      const suites = computeChantierMetrics({ ...base, pointages: [], coutsSuites: { heures: lignes(ordre), achats: [] } }, params, true);
      assert.deepEqual([suites.heuresRealisees, suites.moReel, suites.margeCommerciale, suites.coutsSuites], [0, 140, 860, { heures: 4.25, coutMainOeuvre: 140, materiel: 0 }], `suites : ${quoi}`);
    }
    // Les trois boucles ensemble : 420,00 €, marge 580,00 €. Lectures écartées : 419,97 € (somme exacte, avant le lot) ; 419,98 €
    // ou 419,99 € (une ou deux boucles seulement arrondies par ligne) ; 419,91 € (au pair, troncature) ; 420,06 € (excès).
    const ensemble = computeChantierMetrics({ ...base, pointages: lignes(JEU), coutsInterventionDevis: { heures: lignes(JEU), achats: [] }, coutsSuites: { heures: lignes(JEU), achats: [] } }, params, true);
    assert.deepEqual([ensemble.heuresRealisees, ensemble.moReel, ensemble.margeCommerciale, ensemble.coutsInterventionDevis.coutMainOeuvre, ensemble.coutsSuites.coutMainOeuvre], [8.5, 420, 580, 140, 140]);
    // Budget de main-d'œuvre de 139,99 € : dépassé par 140,00 €. Lecture écartée : la somme exacte, 139,99 €, ne le dépasse pas.
    const depasse = computeChantierMetrics({ ...base, budgetMainOeuvreVendu: 139.99, pointages: lignes(JEU) }, params, true);
    assert.equal(depasse.alertes.includes('MAIN_OEUVRE_DEPASSEE'), true);
    // Exemple de Nelson, 3,25 h et 0,25 h à 37,85 € : 132,47 € (lecture écartée : 132,475 €, puis 132,48 € à l'affichage), et
    // pour un vendu de 132,47 €, marge 0 sans EN_PERTE (lecture écartée : -0,005 € et EN_PERTE).
    const nelson = computeChantierMetrics({ ...base, budgetGlobalVendu: 132.47, pointages: lignes(JEU.slice(0, 2)) }, params, true);
    assert.deepEqual([nelson.moReel, nelson.margeCommerciale, nelson.alertes.includes('EN_PERTE')], [132.47, 0, false]);
  });

  test('totalHeuresInterventionAuCentime reprend la fonction commune sans changer ses résultats : main-d’œuvre cumulée égale à la somme des lignes arrondies', () => {
    const D = PrismaLotAB.Decimal;
    const enDecimaux = (jeu) => jeu.map(([h, t]) => ({ nbrHeures: new D(String(h)), tauxHoraireApplique: new D(String(t)) }));
    // Jeu du cadrage : 140,00 € (lectures écartées : 139,99 €, 139,97 €, 140,02 €), égal à la somme des coûts de ligne.
    assert.equal(totalHeuresInterventionAuCentime(enDecimaux(JEU)).toString(), '140');
    assert.equal(JEU.reduce((total, [h, t]) => total.plus(coutLigneHeuresAuCentime(h, t)), new D(0)).toString(), '140');
    // Valeurs du lot Z, inchangées : 1,25 h, 2,25 h et 0 h à 37,85 € font 132,47 € ; 1,1 h à 37,85 € fait 41,64 € (41,635 €).
    assert.equal(totalHeuresInterventionAuCentime(enDecimaux([[1.25, 37.85], [2.25, 37.85], [0, 37.85]])).toString(), '132.47');
    assert.equal(totalHeuresInterventionAuCentime(enDecimaux([[1.1, 37.85]])).toString(), '41.64');
    assert.equal(totalHeuresInterventionAuCentime([]).toString(), '0');
  });
});

// Lot « Devis et catalogue : saisies entières et calculs prévisionnels » (suivis #693 N3, #378 et #372 N1 ; cadrage du
// 30-11-2026 et ses amendements N4, N5 et N6 du contrôle de cohérence de mode 1 ; règle 2 de la méthode, montants, classés C).
// Fonctions pures du serveur compilé, appelées directement, sans base :
//  - budgetsConversionDevis (devis/metier) : une ligne lue sans sa colonne de prix d'achat (`undefined`) est une erreur de
//    programmation, refusée par une Error simple (500 « Opération devis impossible. », trace serveur ; N5), et non comptée pour
//    zéro (#693 N3) ; `null` reste « sans prix d'achat », compté pour zéro (réponse « Zéro » de Nelson du 30-10-2026, puis
//    « Zéro aussi ») ; le coût d'achat prévu au-delà de PLAFOND_MONTANT (colonne Chantier.coutMaterielPrevu, Decimal(12, 2))
//    est refusé par une DevisSaisieError (400) au message du cadrage (N6), au lieu d'un 500 de la base (#372 N1) ;
//  - heuresPrevuesLignes (devis/metier) : une ligne de main-d'œuvre lue sans la colonne minutesPrevuesUnite (`undefined`) est
//    refusée par une Error simple (N4, N5 ; #378), au lieu de revenir en silence à l'ancienne règle d'une heure par unité ;
//    `null` reste la ligne d'avant les minutes prévues, comptée une heure par unité.
// Lignes écrites comme Prisma les relit (Decimal), la forme que reçoit la conversion (devis/routes.ts, devis lu avec ses lignes).
describe('Budgets et heures prévues de la conversion d’un devis : colonne non lue refusée, « sans prix d’achat » compté pour zéro, coût d’achat prévu borné au plafond du chantier (#693 N3, #378, #372 N1)', async () => {
  const { budgetsConversionDevis, heuresPrevuesLignes, DevisSaisieError } = await import('../dist/src/domaines/devis/metier.js');
  const { PLAFOND_MONTANT } = await import('../dist/src/commun/montants.js');
  const { Prisma } = await import('@prisma/client');
  const D = (texte) => new Prisma.Decimal(texte);
  const REFUS_PLAFOND = 'Coût d’achat prévu du devis hors des limites acceptées : le chantier ne peut pas le porter.';
  // Erreur de programmation : une Error simple (ni DevisSaisieError, ni une autre classe du domaine), que devisErreur traduit en
  // 500 avec une trace serveur. Lecture écartée : un refus métier (DevisSaisieError, 400), qui ferait croire à une saisie fautive.
  const erreurSimple = (motif) => (erreur) => {
    assert.equal(Object.getPrototypeOf(erreur), Error.prototype, `Error simple attendue, reçu ${erreur?.constructor?.name}`);
    assert.equal(erreur instanceof DevisSaisieError, false);
    assert.match(erreur.message, motif);
    return true;
  };
  const refusPlafond = (erreur) => {
    assert.ok(erreur instanceof DevisSaisieError, `DevisSaisieError attendue, reçu ${erreur?.constructor?.name} : ${erreur?.message}`);
    assert.equal(erreur.message, REFUS_PLAFOND);
    return true;
  };
  // Budgets relus en centimes entiers, depuis l'écriture décimale du nombre rendu (plus de deux décimales refusé).
  const centimes = (valeur) => {
    const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(valeur));
    assert.ok(m, `« ${valeur} » : montant au centime`);
    return BigInt(m[1]) * 100n + BigInt((m[2] ?? '').padEnd(2, '0') || '0');
  };
  const lus = (b) => [centimes(b.budgetMaterielVendu), centimes(b.budgetMainOeuvreVendu), centimes(b.coutMaterielPrevu)];
  const fourniture = (quantite, totalHt, prixAchat) => ({ nature: 'FOURNITURE', quantite: D(quantite), totalHt: D(totalHt), prixAchatUnitaireHt: prixAchat === null ? null : D(prixAchat) });
  const mainOeuvre = (quantite, totalHt, prixAchat) => ({ nature: 'MAIN_OEUVRE', quantite: D(quantite), totalHt: D(totalHt), prixAchatUnitaireHt: prixAchat === null ? null : D(prixAchat) });
  const devis = (totalHt, lignes) => ({ totalHt: D(totalHt), lignes });
  // Ligne lue sans la colonne : propriété absente, ou présente et `undefined` (un `select` qui ne la nomme pas, ou une copie).
  const sansColonne = (ligne, cle) => { const { [cle]: _retiree, ...reste } = ligne; return reste; };

  test('budgetsConversionDevis : une ligne sans prix d’achat (null) compte pour zéro, une ligne lue sans sa colonne (undefined) est refusée par une erreur simple, en tête, au milieu ou en dernier, fourniture ou main-d’œuvre', () => {
    // Nominal (« Zéro ») : 3 × 30,40 € = 91,20 € ; la visserie (null) et la pose (null) comptent pour zéro. Lectures écartées :
    // null refusé comme undefined (erreur) ; null lu comme un nombre (String(null) illisible : erreur) ; coût nul ou absent.
    const nominal = devis('460', [fourniture('3', '150', '30.40'), fourniture('2', '10', null), mainOeuvre('2', '300', null)]);
    assert.deepEqual(lus(budgetsConversionDevis(nominal)), [16000n, 30000n, 9120n]);
    // Aucune ligne à prix d'achat (« Zéro aussi ») : coût prévu 0, et non null.
    assert.deepEqual(lus(budgetsConversionDevis(devis('460', [fourniture('2', '160', null), mainOeuvre('2', '300', null)]))), [16000n, 30000n, 0n]);
    // Lu sans la colonne : refusé, où que soit la ligne, quelle que soit sa nature. Chaque cas garde des lignes valides autour :
    // une vérification de la seule première ligne, des seules fournitures, ou de « toutes les lignes sans colonne » (`every`)
    // laisserait passer l'un d'eux et compterait la ligne pour zéro (lecture écartée, code d'avant le lot : 91,20 €).
    const valides = [fourniture('3', '150', '30.40'), fourniture('2', '10', null), mainOeuvre('2', '300', null)];
    const cas = [
      ['fourniture en tête, propriété absente', [sansColonne(fourniture('1', '0', '5'), 'prixAchatUnitaireHt'), ...valides]],
      ['fourniture au milieu, propriété undefined', [valides[0], { ...fourniture('1', '0', '5'), prixAchatUnitaireHt: undefined }, ...valides.slice(1)]],
      ['main-d’œuvre en dernier, propriété absente', [...valides, sansColonne(mainOeuvre('1', '0', '5'), 'prixAchatUnitaireHt')]],
      ['main-d’œuvre seule, propriété undefined', [{ ...mainOeuvre('1', '0', '5'), prixAchatUnitaireHt: undefined }]],
    ];
    for (const [quoi, lignes] of cas) {
      assert.throws(() => budgetsConversionDevis(devis('460', lignes)), erreurSimple(/sans son prix d’achat prévu/), quoi);
    }
  });

  test('budgetsConversionDevis : coût d’achat prévu de 9 999 999 999,99 € admis au centime près, 10 000 000 000,00 € refusé par un refus métier (400), lignes arrondies au centime avant la somme', () => {
    assert.equal(PLAFOND_MONTANT, 9_999_999_999.99, 'plafond de la colonne Chantier.coutMaterielPrevu, Decimal(12, 2)');
    // Borne admise : 9 999 999 999,97 € + 2 × (0,5 × 0,01 €). Chaque demi-ligne vaut 0,005 €, arrondi au centime supérieur :
    // 0,01 € ; coût 9 999 999 999,99 €, matériel vendu 110,00 €, main-d'œuvre vendue 90,00 €. Lectures écartées : plafond
    // atteint refusé (« ≥ » au lieu de « > ») ; arrondi unique de la somme exacte (9 999 999 999,98 €) ; troncature de chaque
    // ligne (9 999 999 999,97 €) ; plafond de la colonne des heures (99 999 999,99) appliqué au coût (refus).
    const admis = devis('200', [fourniture('1', '100', '9999999999.97'), fourniture('0.5', '5', '0.01'), fourniture('0.5', '5', '0.01'), mainOeuvre('2', '90', null)]);
    assert.deepEqual(lus(budgetsConversionDevis(admis)), [11000n, 9000n, 999999999999n]);
    // Une ligne seule au plafond : admise (lecture écartée : « ≥ »).
    assert.deepEqual(lus(budgetsConversionDevis(devis('100', [fourniture('1', '100', '9999999999.99')]))), [10000n, 0n, 999999999999n]);
    // 0,01 € de plus, de deux façons, chaque ligne restant sous le plafond (lecture écartée : un plafond par ligne, qui laisserait
    // la base refuser le chantier par un 500) :
    //  - 9 999 999 999,99 € + 0,01 € ;
    //  - 9 999 999 999,98 € + 2 × (0,5 × 0,01 €), lignes arrondies à 0,01 € chacune : 10 000 000 000,00 €. Lectures écartées :
    //    l'arrondi unique de la somme exacte (9 999 999 999,985 €, arrondi à 9 999 999 999,99 €, admis) ; le plafond comparé à la
    //    somme exacte avant l'arrondi des lignes (admis, puis refusé par la base, 500).
    const refuses = [
      ['9 999 999 999,99 € + 0,01 €', devis('101', [fourniture('1', '100', '9999999999.99'), fourniture('1', '1', '0.01')])],
      ['9 999 999 999,98 € + 2 × 0,005 € arrondis à 0,01 €', devis('110', [fourniture('1', '100', '9999999999.98'), fourniture('0.5', '5', '0.01'), fourniture('0.5', '5', '0.01')])],
      ['main-d’œuvre sous-traitée au-delà (prix d’achat de la main-d’œuvre compté, « Ajouté au coût prévu »)', devis('200', [mainOeuvre('2', '100', '5000000000'), fourniture('1', '100', '0.01')])],
      ['très au-delà (999 999 999 × 9 999 999 999,99 €)', devis('100', [fourniture('999999999', '100', '9999999999.99')])],
    ];
    for (const [quoi, refuse] of refuses) assert.throws(() => budgetsConversionDevis(refuse), refusPlafond, quoi);
    // La main-d'œuvre sous-traitée seule au plafond : admise (même borne pour les deux natures ; lecture écartée : un plafond
    // propre aux fournitures, ou la main-d'œuvre ignorée, coût 0).
    assert.deepEqual(lus(budgetsConversionDevis(devis('200', [mainOeuvre('1', '200', '9999999999.99')]))), [0n, 20000n, 999999999999n]);
  });

  test('heuresPrevuesLignes : une ligne de main-d’œuvre sans minutes prévues (null) compte une heure par unité ; lue sans la colonne (undefined), elle est refusée par une erreur simple', () => {
    const mo = (quantite, minutes) => ({ nature: 'MAIN_OEUVRE', quantite: D(quantite), minutesPrevuesUnite: minutes === null ? null : D(minutes) });
    // null : 2,5 unités à 60 minutes = 2,5 h. Lectures écartées : null lu 0 (0 h) ; null refusé comme undefined (erreur).
    assert.equal(heuresPrevuesLignes([mo('2.5', null)]).toString(), '2.5');
    // 15 minutes par unité, 3 unités : 0,75 h, et une ligne null de 1 unité : 1,75 h au total.
    assert.equal(heuresPrevuesLignes([mo('3', '15'), mo('1', null)]).toString(), '1.75');
    // Lue sans la colonne : refusée, en dernière position derrière une ligne valide (lecture écartée : la seule première ligne
    // vérifiée), propriété absente ou présente et undefined. Lecture écartée, code d'avant le lot : 60 minutes par unité, soit
    // 0,75 h + 2 h = 2,75 h, sans erreur.
    for (const [quoi, derniere] of [['propriété absente', sansColonne(mo('2', '30'), 'minutesPrevuesUnite')], ['propriété undefined', { ...mo('2', '30'), minutesPrevuesUnite: undefined }]]) {
      assert.throws(() => heuresPrevuesLignes([mo('3', '15'), derniere]), erreurSimple(/sans ses minutes prévues/), quoi);
    }
  });
});

// Lot FE-1a, identité fiscale de la société (cadrage FE-1, version 2 du 05-12-2026, section 2, « FE-1a », et section 3,
// « Contrôles de format » ; Q2 sans réponse au cadrage : pas de régime de TVA, livré depuis par son lot, réponse « A » de Nelson du
// 13-12-2026). Q4 A (réponse de Nelson du 13-12-2026), livrée par le lot
// FE-2d-2 (cadrage v2, § 2.3) : IBAN (ISO 13616 et clé MOD 97-10), BIC (ISO 9362) et TVA française rapprochée du SIREN de la
// société, qui remplacent « la fiche à la lettre ». Validateurs et contrôle
// « Prêt à facturer » appelés directement, depuis leurs modules compilés (dist/index.js ne les exporte pas). Le comportement
// HTTP, droits, journal et base compris, est prouvé par identite-fiscale-societe.test.mjs.
describe('Identité fiscale de la société (FE-1a)', async () => {
  const fiscal = await import('../dist/src/domaines/administration/identiteFiscale.js');
  const controles = await import('../dist/src/domaines/factures/controlesIdentiteFiscale.js');
  const { SaisieSocieteInvalide } = fiscal;
  // Refus de saisie : la classe que PUT /api/company rend en 400, et le message exact.
  const refus = (message) => (erreur) => erreur instanceof SaisieSocieteInvalide && erreur.message === message;

  // Section 3 : « Saisie normalisée avant contrôle : espaces, points et tirets retirés pour les identifiants ; majuscules pour
  // la TVA, l'IBAN et le BIC. Vide → null. » SIRET « stocké en chiffres seuls » (choix par défaut 5).
  test('companySettingsPayload normalise SIREN, SIRET, TVA, IBAN et BIC, et ramène une saisie vide à null', () => {
    const lu = companySettingsPayload({
      siren: '845 845 845', siret: '845.845.845-00017', tvaIntra: ' fr27 845 845 845 ', iban: ' fr76 3000 6000 0112 3456 7890 189 ',
      bic: 'agri frpp 882', adresseReceptionStatuts: '  845845845_STATUTS ', adresseReceptionFactures: '845845845_FACTURES',
      categorieEntreprise: 'ETI', moyenPaiementAttendu: 'PRELEVEMENT', optionDebits: false, dateObligation: '05-09-2027',
    });
    assert.deepEqual(lu, {
      siren: '845845845', siret: '84584584500017', tvaIntra: 'FR27845845845', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP882',
      adresseReceptionStatuts: '845845845_STATUTS', adresseReceptionFactures: '845845845_FACTURES', categorieEntreprise: 'ETI',
      moyenPaiementAttendu: 'PRELEVEMENT', optionDebits: false, dateObligation: '2027-09-05T00:00:00.000Z',
    });
    const vide = companySettingsPayload({
      siren: '', siret: '', tvaIntra: '  ', iban: ' ', bic: '', adresseReceptionStatuts: '', adresseReceptionFactures: '   ',
      categorieEntreprise: '', moyenPaiementAttendu: '', optionDebits: null, dateObligation: null,
    });
    for (const [champ, valeur] of Object.entries(vide)) assert.equal(valeur, null, champ);
    assert.equal(Object.keys(vide).length, 11);
    // Un champ absent n'est pas lu : il n'est pas modifié.
    assert.deepEqual(companySettingsPayload({ telephone: '02 31 00 00 00' }), { telephone: '02 31 00 00 00' });
  });

  // Critère 2 : refus qui nomment le champ. Chaque refus écarte une lecture : SIREN de 8 ou 10 chiffres, SIRET de 13 ou 15, SIREN
  // saisi comme SIRET (lecture du 23-10-2026, qui cesse), TVA FR à 8 chiffres (règle générale appliquée à FR), préfixe hors Union
  // (GB) ou code ISO de la Grèce (GR, préfixe EL), libellé de catégorie pris pour le code, moyen hors MOYENS_REGLEMENT.
  test('les refus de saisie de la société lèvent SaisieSocieteInvalide avec un message qui nomme le champ', () => {
    for (const siren of ['84584584', '8458458450', '84584584A']) assert.throws(() => companySettingsPayload({ siren }), refus(fiscal.REFUS_SIREN_SOCIETE), siren);
    for (const siret of ['8458458450001', '845845845000170', '845845845', 'TEST-SIRET-VIVANT']) assert.throws(() => companySettingsPayload({ siret }), refus(fiscal.REFUS_SIRET_SOCIETE), siret);
    for (const tvaIntra of ['FR2784584584', 'FR27A45845845', 'GB123456789', 'GR123456789', 'DE1', 'DE1234567890123', 'DE12345678#', '845845845']) {
      assert.throws(() => companySettingsPayload({ tvaIntra }), refus(fiscal.REFUS_TVA_SOCIETE), tvaIntra);
    }
    for (const categorieEntreprise of ['TPE', 'Micro-entreprise', 'pme', 3]) assert.throws(() => companySettingsPayload({ categorieEntreprise }), refus(fiscal.REFUS_CATEGORIE_ENTREPRISE), String(categorieEntreprise));
    for (const moyenPaiementAttendu of ['BITCOIN', 'Virement', true]) assert.throws(() => companySettingsPayload({ moyenPaiementAttendu }), refus(fiscal.REFUS_MOYEN_PAIEMENT_ATTENDU), String(moyenPaiementAttendu));
    for (const dateObligation of ['31-02-2027', '5-9-2027', '05/09/2027', 'demain', 20270905]) assert.throws(() => companySettingsPayload({ dateObligation }), refus(fiscal.REFUS_DATE_OBLIGATION), String(dateObligation));
    for (const optionDebits of ['oui', 'true', 1, 0, '']) assert.throws(() => companySettingsPayload({ optionDebits }), refus(fiscal.REFUS_OPTION_DEBITS), JSON.stringify(optionDebits));
    // Le message nomme le champ.
    assert.match(fiscal.REFUS_SIREN_SOCIETE, /SIREN/);
    assert.match(fiscal.REFUS_SIRET_SOCIETE, /SIRET/);
    assert.match(fiscal.REFUS_SIRET_SIREN_SOCIETE, /SIRET[\s\S]*SIREN/);
    assert.match(fiscal.REFUS_TVA_SOCIETE, /TVA/);
    assert.match(fiscal.REFUS_CATEGORIE_ENTREPRISE, /Catégorie/);
    assert.match(fiscal.REFUS_MOYEN_PAIEMENT_ATTENDU, /Moyen de paiement/);
    assert.match(fiscal.REFUS_DATE_OBLIGATION, /date d’obligation/);
    assert.match(fiscal.REFUS_OPTION_DEBITS, /débits/);
    // Q4 A (1) et (2), lot FE-2d-2 (cadrage v2, § 2.3) : IBAN à clé fausse, trop court (14 caractères à clé juste), trop long (35
    // à clé juste) ou à caractère interdit ; BIC de 7, 9 ou 10 caractères ou au pays en chiffres. Message de l'IBAN cité par le
    // cadrage. Écarte un IBAN ou un BIC encore lus sans contrôle (fiche à la lettre de FE-1a).
    for (const iban of ['FR7630006000011234567890188', 'FR7630006000', 'FR221234567890', 'FR741234567890123456789012345678901', 'FR763000600001123456789018#']) {
      assert.throws(() => companySettingsPayload({ iban }), refus(fiscal.REFUS_IBAN_SOCIETE), iban);
    }
    for (const bic of ['AGRIFRP', 'AGRIFRPP8', 'AGRIFRPP88', 'AGRI12PP']) assert.throws(() => companySettingsPayload({ bic }), refus(fiscal.REFUS_BIC_SOCIETE), bic);
    assert.equal(fiscal.REFUS_IBAN_SOCIETE, 'L’IBAN de la société est mal formé ou sa clé est fausse : 2 lettres de pays, 2 chiffres de clé, puis le numéro de compte (15 à 34 caractères en tout).');
    assert.match(fiscal.REFUS_BIC_SOCIETE, /BIC/);
    assert.match(fiscal.REFUS_TVA_SIREN_SOCIETE, /TVA[\s\S]*SIREN/);
    for (const [champs, attendu] of [[{ iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' }, { iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' }], [{ iban: 'fr14 2004 1010 0505 0001 3m02 606', bic: '1234 frpp' }, { iban: 'FR1420041010050500013M02606', bic: '1234FRPP' }]]) {
      assert.deepEqual(companySettingsPayload(champs), attendu, JSON.stringify(champs));
    }
    // Message du moyen de paiement tiré de MOYENS_REGLEMENT, libellés français, sans code brut.
    assert.match(fiscal.REFUS_MOYEN_PAIEMENT_ATTENDU, /virement, chèque, carte, prélèvement, espèces/i);
    assert.doesNotMatch(fiscal.REFUS_MOYEN_PAIEMENT_ATTENDU, /VIREMENT|CHEQUE|PRELEVEMENT|ESPECES/);
  });

  // Section 3 : TVA « Format seul : préfixe d'un État membre (liste dans le code, EL et XI compris), puis 2 à 12 caractères
  // [0-9A-Z+*] ; pour FR : ^FR[0-9A-Z]{2}\d{9}$ ». Q4 (3) sans réponse : pas de rapprochement du SIREN. Choix par défaut 6 : ni
  // clé de Luhn ni clé de TVA française (FR00845845845 admis).
  test('la TVA intracommunautaire est contrôlée en format seul : préfixes des 27 États membres, EL et XI, bornes de 2 et 12 caractères', () => {
    assert.equal(fiscal.PREFIXES_TVA_INTRACOMMUNAUTAIRE.length, 28);
    for (const prefixe of ['EL', 'XI', 'FR', 'DE', 'AT', 'SK']) assert.ok(fiscal.PREFIXES_TVA_INTRACOMMUNAUTAIRE.includes(prefixe), prefixe);
    for (const prefixe of ['GR', 'GB', 'CH', 'NO', 'EU']) assert.ok(!fiscal.PREFIXES_TVA_INTRACOMMUNAUTAIRE.includes(prefixe), prefixe);
    for (const tva of ['FR27845845845', 'FRAB845845845', 'FR00845845845', 'FR27912912912', 'DE12', 'DE123456789012', 'EL123456789', 'XI123456789', 'NL123456789B01', 'IE1234567*+']) {
      assert.equal(fiscal.normaliserTvaIntraSociete(tva), tva, tva);
    }
    assert.equal(fiscal.normaliserTvaIntraSociete(null), null);
  });

  // Cadrage FE-1a : « Ce contrôle porte sur l'état final, requête et ligne verrouillée réunies, dès que la requête envoie le SIRET
  // ou le SIREN [...] Une requête qui n'envoie ni l'un ni l'autre ne revalide pas la ligne, et une valeur vide en base ('' ou
  // null) vaut absence. » Lot FE-2d-2 (cadrage v2, § 2.3, Q4 A (3)) : « verifierSiretSirenSociete devient verifierIdentiteSociete
  // ; sur l'état final, sous le verrou, quand la requête envoie la TVA, le SIRET ou le SIREN : si la TVA et le SIREN sont
  // renseignés et que la TVA commence par FR, ses 9 derniers chiffres sont le SIREN, sinon 400 REFUS_TVA_SIREN_SOCIETE. Sans
  // SIREN, la TVA n'est pas rapprochée ». Écarte une comparaison des 8 premiers chiffres du SIRET ou de 8 des 9 chiffres de la
  // TVA, un contrôle limité aux requêtes qui envoient les deux champs, un contrôle contre la seule ligne enregistrée, une TVA
  // étrangère rapprochée, une TVA française exigée du SIREN, la clé de la TVA recalculée, et l'ancien nom gardé.
  test('verifierIdentiteSociete porte sur l’état final, requête et ligne réunies : SIRET et SIREN, puis TVA française et SIREN', () => {
    const v = fiscal.verifierIdentiteSociete;
    assert.equal(typeof v, 'function');
    assert.equal(fiscal.verifierSiretSirenSociete, undefined, 'ancien nom retiré');
    const refuse = refus(fiscal.REFUS_SIRET_SIREN_SOCIETE);
    assert.throws(() => v({ siren: '845845845', siret: '91291291200028' }, null), refuse, 'même requête');
    assert.throws(() => v({ siren: '845845845', siret: '84584584600017' }, null), refuse, '9e chiffre seul différent');
    assert.throws(() => v({ siren: '912912912' }, { siret: '84584584500017', siren: null }), refuse, 'SIREN après coup');
    assert.throws(() => v({ siret: '91291291200028' }, { siret: '84584584500017', siren: '845845845' }), refuse, 'SIRET après coup');
    assert.throws(() => v({ siren: '845845845' }, { siret: 'TEST-SIRET-VIVANT', siren: null }), refuse, 'SIRET antérieur non conforme');
    // Admis : état final cohérent, champ vidé, valeur vide en base, requête sans l'un ni l'autre.
    assert.doesNotThrow(() => v({ siren: '912912912', siret: '91291291200028' }, { siret: '84584584500017', siren: '845845845' }));
    assert.doesNotThrow(() => v({ siren: null }, { siret: '84584584500017', siren: '845845845' }));
    assert.doesNotThrow(() => v({ siret: null }, { siret: '84584584500017', siren: '845845845' }));
    for (const siret of ['', null, undefined]) assert.doesNotThrow(() => v({ siren: '912912912' }, { siret, siren: null }), String(siret));
    assert.doesNotThrow(() => v({ telephone: '02' }, { siret: 'TEST-SIRET-VIVANT', siren: '845845845' }));
    assert.doesNotThrow(() => v({ siren: '845845845' }, null));
    // TVA française et SIREN (Q4 A (3)).
    const refuseTva = refus(fiscal.REFUS_TVA_SIREN_SOCIETE);
    assert.throws(() => v({ tvaIntra: 'FR27912912912' }, { siren: '845845845', siret: null, tvaIntra: null }), refuseTva, 'TVA d’un autre SIREN');
    assert.throws(() => v({ tvaIntra: 'FR27845845846' }, { siren: '845845845', siret: null, tvaIntra: null }), refuseTva, 'dernier chiffre différent');
    assert.throws(() => v({ tvaIntra: 'FR27945845845' }, { siren: '845845845', siret: null, tvaIntra: null }), refuseTva, 'premier des neuf chiffres différent');
    assert.throws(() => v({ siren: '845845845', tvaIntra: 'FR27912912912' }, null), refuseTva, 'même requête');
    assert.throws(() => v({ siren: '912912912' }, { siren: '845845845', siret: null, tvaIntra: 'FR27845845845' }), refuseTva, 'SIREN après coup');
    assert.throws(() => v({ siret: '84584584500017' }, { siren: '845845845', siret: null, tvaIntra: 'FR27912912912' }), refuseTva, 'SIRET envoyé, TVA enregistrée incohérente');
    for (const [requete, ligne, quoi] of [
      [{ tvaIntra: 'FR27845845845' }, { siren: '845845845', siret: null, tvaIntra: null }, 'TVA du SIREN'],
      [{ tvaIntra: 'FRAB845845845' }, { siren: '845845845', siret: null, tvaIntra: null }, 'clé non recalculée'],
      [{ tvaIntra: 'DE123456789' }, { siren: '845845845', siret: null, tvaIntra: null }, 'TVA étrangère'],
      [{ tvaIntra: 'FR27912912912' }, { siren: null, siret: null, tvaIntra: null }, 'sans SIREN'],
      [{ tvaIntra: 'FR27912912912' }, null, 'sans ligne'],
      [{ siren: '912912912', tvaIntra: 'FR27912912912' }, { siren: '845845845', siret: null, tvaIntra: 'FR27845845845' }, 'changement conjoint'],
      [{ siren: null }, { siren: '845845845', siret: null, tvaIntra: 'FR27912912912' }, 'SIREN vidé'],
      [{ tvaIntra: null }, { siren: '845845845', siret: null, tvaIntra: 'FR27912912912' }, 'TVA vidée'],
      [{ telephone: '02' }, { siren: '845845845', siret: null, tvaIntra: 'FR27912912912' }, 'ni TVA, ni SIRET, ni SIREN envoyés'],
    ]) assert.doesNotThrow(() => v(requete, ligne), quoi);
  });

  // Choix par défaut 2 : « GET /api/company ne les renvoie qu'aux TYPES_ADMINISTRATION [...] et GET /api/v1/company jamais ». La clé
  // est absente, et la ligne lue n'est pas modifiée.
  test('societeLisible retire l’IBAN et le BIC hors de l’administration, sans toucher aux autres champs ni à la ligne lue', () => {
    const ligne = { siren: '845845845', siret: '84584584500017', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP882', optionDebits: false };
    assert.deepEqual(fiscal.societeLisible(ligne, false), { siren: '845845845', siret: '84584584500017', optionDebits: false });
    assert.equal(fiscal.societeLisible(ligne, true), ligne);
    assert.deepEqual(Object.keys(ligne), ['siren', 'siret', 'iban', 'bic', 'optionDebits']);
    assert.deepEqual(fiscal.CHAMPS_COORDONNEES_BANCAIRES, ['iban', 'bic']);
  });

  // Critère 6 et choix 9 : « Il liste les champs manquants parmi les dix de la fiche (ligne 451) » ; une option à « non » (false)
  // est renseignée, seul null vaut « non renseignée ». Écarte un contrôle par valeur vraie. Lot « Régime de TVA de la société »
  // (réponse de Nelson du 13-12-2026 à FE-1 Q2, « A » ; cadrage, « Prêt à facturer » : le contrôle « nomme le régime de TVA parmi
  // les données manquantes pour le connecteur (FE-4), comme la catégorie d'entreprise », choix par défaut, à confirmer) : dix
  // champs, le régime après la date d'obligation, dans l'ordre de la fiche FE-1 (« catégorie d'entreprise et date d'obligation,
  // régime de TVA, adresse électronique de réception des statuts »). Écarte un régime oublié (société prête sans lui), rangé
  // ailleurs, ou renseigné par un texte blanc ; la phrase « n'est pas encore demandé » restée dans le détail.
  test('le contrôle IDENTITE_FISCALE liste les dix champs manquants dans l’ordre de la fiche, régime de TVA compris ; une option à non est renseignée', () => {
    const complet = {
      siren: '845845845', optionDebits: false, categorieEntreprise: 'GE', dateObligation: new Date('2027-09-05T00:00:00.000Z'), regimeTva: 'REEL_NORMAL_MENSUEL',
      adresseReceptionStatuts: '845845845_STATUTS', adresseReceptionFactures: '845845845_FACTURES', iban: 'FR76', bic: 'AGRI', moyenPaiementAttendu: 'CHEQUE',
    };
    assert.deepEqual(controles.champsIdentiteFiscaleManquants(complet), []);
    assert.deepEqual(controles.societePretePourConnecteur(complet), { pret: true, manquants: [] });
    assert.deepEqual(controles.champsIdentiteFiscaleManquants({}), [
      'SIREN', 'option pour les débits', 'catégorie d’entreprise', 'date d’obligation d’émission électronique', 'régime de TVA', 'adresse de réception des statuts (BT-34)',
      'adresse de réception des factures', 'IBAN', 'BIC', 'moyen de paiement attendu',
    ]);
    assert.deepEqual(controles.CHAMPS_IDENTITE_FISCALE.map(([cle]) => cle), [
      'siren', 'optionDebits', 'categorieEntreprise', 'dateObligation', 'regimeTva', 'adresseReceptionStatuts', 'adresseReceptionFactures', 'iban', 'bic', 'moyenPaiementAttendu',
    ]);
    assert.deepEqual(controles.champsIdentiteFiscaleManquants({ ...complet, optionDebits: null, siren: '  ', iban: '' }), ['SIREN', 'option pour les débits', 'IBAN']);
    for (const regimeTva of [null, undefined, '', '   ']) {
      assert.deepEqual(controles.champsIdentiteFiscaleManquants({ ...complet, regimeTva }), ['régime de TVA'], `régime ${JSON.stringify(regimeTva)}`);
      assert.deepEqual(controles.societePretePourConnecteur({ ...complet, regimeTva }), { pret: false, manquants: ['régime de TVA'] });
    }
    for (const regimeTva of fiscal.REGIMES_TVA) assert.deepEqual(controles.champsIdentiteFiscaleManquants({ ...complet, regimeTva }), [], regimeTva);
    const controle = controles.controleIdentiteFiscale({ ...complet, bic: null });
    assert.deepEqual([controle.cle, controle.bloquant, controle.pret, controle.libelle], ['IDENTITE_FISCALE', false, false, 'Identité fiscale (facturation électronique)']);
    assert.equal(controle.detail, 'À renseigner avant l’activation de la facturation électronique, sans bloquer l’émission : BIC.');
    assert.deepEqual([controles.controleIdentiteFiscale(complet).pret, controles.controleIdentiteFiscale(null).pret], [true, false]);
    // Textes du détail : le régime de TVA nommé, sans la phrase d'avant le lot.
    const sansRegime = controles.controleIdentiteFiscale({ ...complet, regimeTva: null });
    assert.deepEqual([sansRegime.bloquant, sansRegime.pret], [false, false]);
    assert.equal(sansRegime.detail, 'À renseigner avant l’activation de la facturation électronique, sans bloquer l’émission : régime de TVA.');
    assert.equal(controles.controleIdentiteFiscale(complet).detail, 'SIREN, option pour les débits, catégorie, date d’obligation, régime de TVA, adresses de réception, IBAN, BIC et moyen de paiement sont renseignés.');
    for (const societe of [complet, {}, null]) assert.ok(!controles.controleIdentiteFiscale(societe).detail.includes('n’est pas encore demandé'), JSON.stringify(societe));
  });

  // Lot « Régime de TVA de la société » (question FE-1 Q2 du 05-12-2026 : « A (recommandée) : ces quatre valeurs en liste fermée,
  // sans valeur par défaut » ; réponse de Nelson du 13-12-2026, « A » ; cadrage, « Serveur » : liste REGIMES_TVA, refus
  // REFUS_REGIME_TVA au texte cité, lecture par valeurDeListe comme categorieEntreprise ; SIMPLIFIE retiré avant la fusion, réserve
  // R-932-1 de l'avis de l'expert-comptable sur #932 : régime supprimé au 01-01-2027). Lectures écartées : une liste à deux ou
  // quatre codes (SIMPLIFIE gardé), ou dans un autre ordre ; un code entouré d'espaces refusé (valeurDeListe le rogne) ; un texte blanc gardé ou
  // refusé ; une minuscule, un libellé ou un code d'une autre liste (catégorie MICRO) admis ; une valeur non textuelle convertie ;
  // un champ absent lu (il n'est pas modifié) ; le message d'un autre champ.
  test('companySettingsPayload lit le régime de TVA dans la liste fermée des trois codes, ramène un texte blanc à null et refuse le reste au message exact', () => {
    assert.deepEqual([...fiscal.REGIMES_TVA], ['REEL_NORMAL_MENSUEL', 'REEL_NORMAL_TRIMESTRIEL', 'FRANCHISE_EN_BASE']);
    assert.equal(fiscal.REFUS_REGIME_TVA, 'Régime de TVA inconnu : choisissez réel normal mensuel, réel normal trimestriel ou franchise en base, ou laissez-le non renseigné.');
    for (const regimeTva of fiscal.REGIMES_TVA) {
      assert.deepEqual(companySettingsPayload({ regimeTva }), { regimeTva }, regimeTva);
      assert.deepEqual(companySettingsPayload({ regimeTva: `  ${regimeTva} ` }), { regimeTva }, `${regimeTva} entouré d’espaces`);
    }
    for (const vide of [null, '', '   ']) assert.deepEqual(companySettingsPayload({ regimeTva: vide }), { regimeTva: null }, JSON.stringify(vide));
    assert.equal(Object.hasOwn(companySettingsPayload({ telephone: '02' }), 'regimeTva'), false, 'champ absent, non lu');
    for (const regimeTva of ['SIMPLIFIE', 'FRANCHISE', 'franchise_en_base', 'Franchise en base', 'Simplifié', 'REEL_SIMPLIFIE', 'MICRO', 1, 0, true, false, [], ['SIMPLIFIE'], {}]) {
      assert.throws(() => companySettingsPayload({ regimeTva }), refus(fiscal.REFUS_REGIME_TVA), JSON.stringify(regimeTva));
    }
  });
});

// Lot FE-1b, préfixes et numérotation des factures et des avoirs (cadrage FE-1, version 2 du 05-12-2026, section 2, « FE-1b »,
// règles 1 à 4 ; choix par défaut 10, à confirmer). Lecture des préfixes et contrôle sur l'état final appelés directement, depuis
// leur module compilé. Le comportement HTTP, droits, journal, base, horloge et concurrence compris, est prouvé par
// prefixes-numerotation.test.mjs.
describe('Préfixes de numérotation (FE-1b)', async () => {
  const prefixes = await import('../dist/src/domaines/administration/prefixesNumerotation.js');
  const { SaisieSocieteInvalide } = await import('../dist/src/domaines/administration/identiteFiscale.js');
  const refus = (message) => (erreur) => erreur instanceof SaisieSocieteInvalide && erreur.message === message;
  const P20 = 'ABCDEFGHIJ0123456789';

  // Règle 1 : « majuscules, espaces de bord retirés ; [...] Vide → null, soit F ou A, comme aujourd'hui » ; règle 2 : « Longueur
  // ≤ 20 ». Choix de mise en œuvre du lot (à confirmer) : null est admis et vaut vide. Écarte une saisie gardée telle quelle, une
  // longueur mesurée avant le retrait des espaces, une chaîne vide gardée au lieu de null, un champ absent écrit.
  test('companySettingsPayload met les préfixes en majuscules sans espaces de bord, admet 20 caractères et ramène une saisie vide ou null à null', () => {
    assert.deepEqual(companySettingsPayload({ prefixeFacture: '  fa-2026 ', prefixeAvoir: '\tAv ' }), { prefixeFacture: 'FA-2026', prefixeAvoir: 'AV' });
    assert.deepEqual(companySettingsPayload({ prefixeFacture: `  ${P20.toLowerCase()} ` }), { prefixeFacture: P20 });
    assert.deepEqual(companySettingsPayload({ prefixeFacture: '', prefixeAvoir: '   ' }), { prefixeFacture: null, prefixeAvoir: null });
    assert.deepEqual(companySettingsPayload({ prefixeFacture: null, prefixeAvoir: null }), { prefixeFacture: null, prefixeAvoir: null });
    assert.deepEqual(companySettingsPayload({ telephone: '02 31 00 00 00' }), { telephone: '02 31 00 00 00' }, 'préfixes absents, non lus');
    assert.deepEqual([prefixes.LONGUEUR_MAX_PREFIXE, prefixes.PREFIXES_PAR_DEFAUT], [20, { prefixeFacture: 'F', prefixeAvoir: 'A' }]);
  });

  // Règle 1 : « Un caractère hors A-Z 0-9 - est refusé, et non retiré en silence » ; critère 1 : « Un préfixe de 21 caractères est
  // refusé avec un message clair » ; messages du cadrage et du lot. Écarte une mise en majuscules avant le contrôle (« ß » → « SS »,
  // « ı » → « I »), le nettoyage de l'émission appliqué à la saisie, une borne à 21.
  test('un préfixe de 21 caractères ou portant un caractère hors A-Z 0-9 - lève SaisieSocieteInvalide avec un message qui nomme le préfixe', () => {
    assert.equal(prefixes.refusPrefixeTropLong('prefixeFacture'), 'Préfixe de facture trop long : 20 caractères au plus.');
    assert.equal(prefixes.refusPrefixeTropLong('prefixeAvoir'), 'Préfixe d’avoir trop long : 20 caractères au plus.');
    assert.equal(prefixes.refusPrefixeInvalide('prefixeFacture'), 'Préfixe de facture invalide : lettres sans accent, chiffres et tirets seulement, sans espace.');
    assert.equal(prefixes.refusPrefixeInvalide('prefixeAvoir'), 'Préfixe d’avoir invalide : lettres sans accent, chiffres et tirets seulement, sans espace.');
    for (const champ of ['prefixeFacture', 'prefixeAvoir']) {
      assert.throws(() => companySettingsPayload({ [champ]: `${P20}K` }), refus(prefixes.refusPrefixeTropLong(champ)), `${champ} de 21 caractères`);
      for (const valeur of ['F A', 'F_A', 'F/A', 'F.A', 'FÉ', 'ß', 'ı', 'Ｆ', 'F\tA', 42, true, ['FA']]) {
        assert.throws(() => companySettingsPayload({ [champ]: valeur }), refus(prefixes.refusPrefixeInvalide(champ)), `${champ} ${JSON.stringify(valeur)}`);
      }
    }
  });

  // Règles 3 et 4 sur l'état final, requête et ligne réunies. La différence se contrôle avant toute lecture des pièces, et un
  // renvoi de la même valeur effective est admis sans lecture des pièces (choix de mise en œuvre du lot) : la transaction factice
  // échoue si elle est lue. Le garde-fou rend PrefixeInchangeable, avec l'année trouvée. Écarte une comparaison des valeurs brutes
  // (« A » face à null, « F » face à null) et une différence contrôlée seulement quand les deux préfixes sont envoyés.
  test('verifierPrefixes refuse deux préfixes effectifs égaux sur l’état final, admet sans lecture la même valeur effective, et rend PrefixeInchangeable avec l’année trouvée', async () => {
    const interdite = new Proxy({}, { get: () => { throw new Error('transaction lue'); } });
    const identiques = refus(prefixes.REFUS_PREFIXES_IDENTIQUES);
    assert.equal(prefixes.REFUS_PREFIXES_IDENTIQUES, 'Les préfixes des factures et des avoirs doivent être différents.');
    await assert.rejects(prefixes.verifierPrefixes(interdite, { prefixeFacture: 'A', prefixeAvoir: null }, null), identiques);
    await assert.rejects(prefixes.verifierPrefixes(interdite, { prefixeFacture: 'A' }, { prefixeFacture: null, prefixeAvoir: null }), identiques);
    await assert.rejects(prefixes.verifierPrefixes(interdite, { prefixeAvoir: 'F' }, { prefixeFacture: null, prefixeAvoir: null }), identiques);
    await assert.rejects(prefixes.verifierPrefixes(interdite, { prefixeFacture: 'AV' }, { prefixeFacture: 'FA', prefixeAvoir: 'AV' }), identiques);
    for (const [data, avant] of [
      [{ prefixeFacture: 'F' }, { prefixeFacture: null, prefixeAvoir: null }],
      [{ prefixeFacture: null }, { prefixeFacture: 'F', prefixeAvoir: null }],
      [{ prefixeFacture: 'FA', prefixeAvoir: 'AV' }, { prefixeFacture: 'FA', prefixeAvoir: 'AV' }],
      [{ telephone: '02' }, { prefixeFacture: 'FA', prefixeAvoir: 'AV' }],
    ]) await assert.doesNotReject(prefixes.verifierPrefixes(interdite, data, avant), JSON.stringify(data));
    const pieceDe = (annee) => ({ facture: { findFirst: async () => ({ annee }) }, sequenceFacture: { findFirst: async () => null }, sequenceAvoir: { findFirst: async () => null } });
    await assert.rejects(prefixes.verifierPrefixes(pieceDe(2031), { prefixeFacture: 'FB' }, { prefixeFacture: 'FA', prefixeAvoir: null, fuseauHoraire: 'Europe/Paris' }),
      (erreur) => erreur instanceof prefixes.PrefixeInchangeable && erreur.message === prefixes.refusPrefixeInchangeable('prefixeFacture', 2031)
        && erreur.message === 'Préfixe de facture inchangeable : des factures ont déjà été numérotées en 2031. Il pourra changer pour l’année suivante, avant la première facture.');
    await assert.rejects(prefixes.verifierPrefixes(pieceDe(2031), { prefixeAvoir: '' }, { prefixeFacture: null, prefixeAvoir: 'AV', fuseauHoraire: 'Europe/Paris' }),
      (erreur) => erreur instanceof prefixes.PrefixeInchangeable && erreur.message === 'Préfixe d’avoir inchangeable : des avoirs ont déjà été numérotés en 2031. Il pourra changer pour l’année suivante, avant le premier avoir.');
    const rien = { facture: { findFirst: async () => null }, sequenceFacture: { findFirst: async () => null }, sequenceAvoir: { findFirst: async () => null } };
    await assert.doesNotReject(prefixes.verifierPrefixes(rien, { prefixeFacture: 'FB', prefixeAvoir: 'AB' }, { prefixeFacture: 'FA', prefixeAvoir: null, fuseauHoraire: 'Europe/Paris' }));
  });
});

// Lot FE-2a-1 : pays codés de la société et des sites (cadrage FE-2a v3, section « FE-2a-1 », « Tests » : « Unitaires :
// formaterAdresseFacturation depuis le code (FR, BE, code hors liste) ; copieIdentite et empreinte inchangée pour FR ; refus de
// pays par sitePayload et par companySettingsPayload » ; contrat commun du lot, « API de la société » et « Impression »).
// Réponses de Nelson du 06-12-2026 : Q13 A (option posée : « les retirer. Le code pays devient la seule source, et les documents
// impriment le nom du pays tiré de la liste. »), Q12 A (option posée : « FE-2 ne change pas le PDF, sauf la période et la date
// de prestation de K-1b, étendues à toute facture. ») ; point tranché confirmé : « l'adresse imprimée omet toujours
// « France » ». Fonctions appelées depuis leurs modules compilés (dist/index.js ne les exporte pas, sauf
// companySettingsPayload). Le comportement HTTP, base et journal compris, est prouvé par pays-codes.test.mjs.
describe('Pays codés de la société et des sites (FE-2a-1)', async () => {
  const fiscal = await import('../dist/src/domaines/administration/identiteFiscale.js');
  const { formaterAdresseFacturation } = await import('../dist/src/domaines/factures/metier.js');
  const { figerIdentiteEmetteur, identiteActuelleImprimee } = await import('../dist/src/domaines/documents/identite.js');
  const REFUS_PAYS_SOCIETE = 'Le champ pays n’existe plus : le pays de la société se choisit par son code (codePays).';
  const REFUS_CODE_PAYS = 'Code pays inconnu : choisissez un pays de la liste (code ISO 3166-1 à deux lettres).';
  // Refus de saisie de la société : la classe que PUT /api/company rend en 400 (FE-1a), et le message exact du contrat.
  const refus = (message) => (erreur) => erreur instanceof fiscal.SaisieSocieteInvalide && erreur.message === message;

  // Contrat : « un corps qui porte la clé pays, quelle que soit sa valeur (null, "", "France" compris ; test par
  // hasOwnProperty, comme sansSiret) → 400 avant toute écriture ». Écarte : la clé ignorée en silence (sans ce refus,
  // companySettingsPayload ne lirait plus le champ : cadrage) ; un refus limité à une valeur non vide, ou à une valeur
  // différente de « France » ; un test `!== undefined` (la clé présente et undefined passerait) ; le refus de `pays` après le
  // contrôle du code (un codePays hors liste rendrait REFUS_CODE_PAYS).
  test('companySettingsPayload refuse tout corps qui porte la clé pays, quelle que soit sa valeur, avant le contrôle du code', () => {
    for (const corps of [
      { pays: 'France' }, { pays: 'Belgique' }, { pays: null }, { pays: '' }, { pays: undefined }, { pays: 'FR' },
      { codePays: 'FR', pays: 'France' }, { codePays: 'BE', pays: 'Belgique' }, { codePays: 'ZZ', pays: 'France' },
      { raisonSociale: 'TEST Société', pays: 'France' },
    ]) assert.throws(() => companySettingsPayload(corps), refus(REFUS_PAYS_SOCIETE), JSON.stringify(corps) ?? 'pays undefined');
  });

  // Contrat : « accepte codePays ; la valeur doit appartenir à la liste de server/src/domaines/clients/pays.ts, sans
  // normalisation (pas de passage en majuscules, pas de trim) ; un codePays hors liste, en minuscules, vide, null ou d'un autre
  // type → 400 REFUS_CODE_PAYS ». Écarte : une mise en majuscules ou un retrait des espaces (fr, ' FR' admis) ; null ou vide
  // admis (le code est obligatoire, NOT NULL) ; une liste prise d'Intl.DisplayNames (ZZ, EU, QO, XK) ou d'EN 16931 non filtrée
  // (XI, 1A) ; un code alpha-3 ; un nombre ou un booléen admis ; codePays lu quand il est absent du corps.
  test('companySettingsPayload accepte un code pays de la liste tel quel et refuse tout autre valeur au message du code pays', () => {
    for (const codePays of ['FR', 'BE', 'DE', 'CH', 'RE', 'CI']) assert.deepEqual(companySettingsPayload({ codePays }), { codePays }, codePays);
    for (const codePays of ['ZZ', 'EU', 'QO', 'XK', 'XI', '1A', 'fr', 'Fr', 'be', ' FR', 'FR ', 'FRA', 'France', '', null, 33, true, ['FR'], {}]) {
      assert.throws(() => companySettingsPayload({ codePays }), refus(REFUS_CODE_PAYS), JSON.stringify(codePays));
    }
    assert.equal(Object.hasOwn(companySettingsPayload({ telephone: '02 31 00 00 00' }), 'codePays'), false, 'codePays absent du corps : non lu');
  });

  // Contrat, « Impression » : formaterAdresseFacturation « prend un site { adresse, complementAdresse, codePostal, ville,
  // codePays } et imprime en dernière ligne libellePays(codePays), sauf pour FR (ligne omise). Pour un code hors liste [...] la
  // ligne pays est omise. Le reste du texte est identique à aujourd'hui (même ordre, mêmes sauts de ligne). » Attendus : le texte
  // que le code d'avant le lot imprimait pour les mêmes données (ClientSite.pays valait libellePays(codePays) depuis FE-1c, et
  // « France » était omis), relevé sur main à 01325bc (critère 5 de FE-1c, identite-fiscale-clients.test.mjs). Écarte : « France »
  // imprimé (point tranché confirmé : omis toujours) ; le code (BE) imprimé au lieu du libellé ; le pays lu d'un ancien champ
  // `pays` (le site belge perdrait « Belgique ») ; l'outre-mer omis comme la France (RE n'est pas FR) ; « Pays inconnu » ou le
  // code brut imprimé pour un code hors liste ; une ligne vide pour un complément absent ; l'apostrophe typographique perdue.
  test('formaterAdresseFacturation imprime le libellé du code pays en dernière ligne, l’omet pour FR et pour un code hors liste, le reste inchangé', () => {
    const site = (codePays, complementAdresse = null) => ({ adresse: '12 rue Principale', complementAdresse, codePostal: '1000', ville: 'Bruxelles', codePays });
    assert.equal(formaterAdresseFacturation({ adresse: '8 rue du Client', complementAdresse: 'Bâtiment C', codePostal: '75008', ville: 'Paris', codePays: 'FR' }), '8 rue du Client\nBâtiment C\n75008 Paris');
    assert.equal(formaterAdresseFacturation(site('BE')), '12 rue Principale\n1000 Bruxelles\nBelgique');
    assert.equal(formaterAdresseFacturation(site('BE', 'Bâtiment B')), '12 rue Principale\nBâtiment B\n1000 Bruxelles\nBelgique');
    assert.equal(formaterAdresseFacturation(site('CI')), '12 rue Principale\n1000 Bruxelles\nCôte d’Ivoire');
    assert.equal(formaterAdresseFacturation(site('RE')), '12 rue Principale\n1000 Bruxelles\nLa Réunion');
    assert.equal(formaterAdresseFacturation(site('FR')), '12 rue Principale\n1000 Bruxelles');
    // Code hors liste (impossible en base et par l'API) : la ligne pays est omise, ni code brut ni « Pays inconnu ».
    for (const codePays of ['ZZ', 'fr', '']) assert.equal(formaterAdresseFacturation(site(codePays)), '12 rue Principale\n1000 Bruxelles', JSON.stringify(codePays));
    // Le code est la seule source : un ancien libellé resté sur l'objet n'est pas lu.
    assert.equal(formaterAdresseFacturation({ ...site('BE'), pays: 'France' }), '12 rue Principale\n1000 Bruxelles\nBelgique');
    assert.equal(formaterAdresseFacturation({ ...site('FR'), pays: 'Belgique' }), '12 rue Principale\n1000 Bruxelles');
  });

  // Contrat FE-2a-1, « Impression » : « copieIdentite copie libellePays(codePays) dans IdentiteEmetteur.pays : « France » pour
  // FR ». Lot FE-2a-2 (cadrage v3 du 12-12-2026, § 3.1, critère 3 et choix par défaut 2, à confirmer ; instruction nominative au
  // `redacteur-tests`, ce test verrouillait l'absence de codePays dans la copie) : la copie porte aussi, après les quatorze clés
  // d'avant, le SIREN, le code pays tel qu'il est saisi et l'adresse de réception des statuts, qui entrent dans l'empreinte ; la
  // première copie après le lot crée donc une ligne nouvelle, même pour une société inchangée. La copie est lue par ses deux
  // appelants, figerIdentiteEmetteur (copie figée, dont l'empreinte et les valeurs insérées sont relevées sur une transaction
  // factice) et identiteActuelleImprimee (document non figé). Empreintes d'avant : celles que le code de main à 01325bc calcule
  // pour la même société, pays « France » en texte (figerIdentiteEmetteur de 01325bc, transpilé hors du dépôt et exécuté sur la
  // même transaction factice) ; la formule du lot 6a-1 sur les quatorze clés d'avant les redonne toujours, ce qui prouve que
  // l'ordre et les valeurs de ces clés n'ont pas changé. Écarte : le code (FR) copié au lieu du libellé dans `pays` ; un pays
  // omis pour FR (l'en-tête n'imprimerait plus « France ») ; codePays, SIREN ou adresse des statuts absents de la copie ou de
  // l'empreinte (FE-2a-2) ; les clés nouvelles placées avant les anciennes ou dans un autre ordre ; un code pays converti
  // (RE resté RE, et non FR : avis du 12-12-2026, P3) ; un ancien libellé lu au lieu du code.
  test('la copie de l’identité porte « France » pour FR et, depuis FE-2a-2, le SIREN, le code pays et l’adresse des statuts après les clés d’avant, d’où une empreinte nouvelle ; le libellé du code pour un autre pays', async () => {
    const SOCIETE = {
      raisonSociale: 'TEST Émetteur FE-2a-1', nomCommercial: 'TEST Enseigne FE-2a-1', siret: '73282932000074', tvaIntra: 'FR44732829320',
      adresse: '22 rue des Pays', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 02 21', email: 'contact@fe2a1.test',
      siteWeb: 'https://fe2a1.test', piedFacture: 'TEST Pied FE-2a-1', couleurPrimaire: '#0F766E', logoDocumentId: null,
    };
    const MINIMALE = {
      raisonSociale: 'TEST Émetteur minimal', nomCommercial: null, siret: '73282932000074', tvaIntra: null, adresse: '1 rue A', codePostal: '14000',
      ville: 'Caen', codePays: 'FR', telephone: null, email: null, siteWeb: null, piedFacture: null, couleurPrimaire: null, logoDocumentId: null,
    };
    // Empreintes calculées par le code de main à 01325bc pour ces deux sociétés, `pays: 'France'` à la place de `codePays: 'FR'`.
    const EMPREINTES_AVANT = {
      complete: 'f4dc9dd4ff09af3ec859a83e24dcaf2b69cdbc756e6ecdad5ec63d7484633aab',
      minimale: 'd6ca00b6e72151868d3bd3affe104cb9ddf8ce1732214fbfc77471a97a8ea4e9',
    };
    // Transaction factice : la société lue, la ligne insérée relevée (colonnes et valeurs, dans l'ordre de l'INSERT).
    const figer = async (societe) => {
      const insertions = [];
      const tx = {
        $queryRaw: async () => [],
        companySettings: { findUnique: async () => societe, findUniqueOrThrow: async () => societe },
        $executeRaw: async (chaines, ...valeurs) => { insertions.push({ sql: chaines.join('?'), valeurs }); return 1; },
        identiteEmetteur: { findUniqueOrThrow: async ({ where }) => ({ id: `identite-${where.empreinte}` }) },
      };
      const id = await figerIdentiteEmetteur(tx);
      assert.equal(insertions.length, 1, 'une seule insertion');
      const { sql, valeurs } = insertions[0];
      const colonnes = sql.match(/\(([^)]*)\)\s*VALUES/)[1].split(',').map((c) => c.trim().replace(/"/g, ''));
      return { id, ligne: Object.fromEntries(colonnes.map((c, i) => [c, valeurs[i]])) };
    };
    const formule = (copie) => createHash('sha256').update(JSON.stringify(Object.entries(copie))).digest('hex');
    // Les quatorze clés d'avant FE-2a-2, dans leur ordre.
    const copieAvantLot = (s, pays) => ({
      raisonSociale: s.raisonSociale, nomCommercial: s.nomCommercial, siret: s.siret, tvaIntra: s.tvaIntra, adresse: s.adresse, codePostal: s.codePostal,
      ville: s.ville, pays, telephone: s.telephone, email: s.email, siteWeb: s.siteWeb, piedDocument: s.piedFacture,
      couleurPrimaire: (s.couleurPrimaire || '#1e3a8a').toLowerCase(), logoId: s.logoDocumentId,
    });
    // La copie de FE-2a-2 : les mêmes, puis le SIREN, le code pays et l'adresse de réception des statuts, nuls s'ils sont vides.
    const copieDe = (s, pays) => ({
      ...copieAvantLot(s, pays), siren: s.siren ?? null, codePays: s.codePays, adresseReceptionStatuts: s.adresseReceptionStatuts ?? null,
    });
    for (const [nom, societe] of [['complete', SOCIETE], ['minimale', MINIMALE]]) {
      const { id, ligne } = await figer(societe);
      assert.equal(ligne.pays, 'France', `${nom} : pays copié`);
      assert.equal(formule(copieAvantLot(societe, 'France')), EMPREINTES_AVANT[nom], `${nom} : les quatorze clés d’avant redonnent l’empreinte d’avant le lot`);
      assert.equal(ligne.empreinte, formule(copieDe(societe, 'France')), `${nom} : formule du lot 6a-1 sur la copie de FE-2a-2`);
      assert.notEqual(ligne.empreinte, EMPREINTES_AVANT[nom], `${nom} : empreinte nouvelle (FE-2a-2, choix par défaut 2)`);
      assert.equal(id, `identite-${ligne.empreinte}`, `${nom} : la ligne de cette empreinte est celle rendue`);
      assert.deepEqual([ligne.siren, ligne.codePays, ligne.adresseReceptionStatuts], [null, 'FR', null], `${nom} : SIREN et adresse des statuts vides copiés nuls, code pays FR copié (FE-2a-2)`);
    }
    // SIREN et adresse de réception des statuts renseignés : copiés tels quels, et l'empreinte change avec chacun.
    const AVEC_SIREN = { ...SOCIETE, siren: '732829320', adresseReceptionStatuts: '732829320_STATUTS' };
    const avecSiren = (await figer(AVEC_SIREN)).ligne;
    assert.deepEqual([avecSiren.siren, avecSiren.codePays, avecSiren.adresseReceptionStatuts], ['732829320', 'FR', '732829320_STATUTS'], 'SIREN et adresse des statuts copiés');
    assert.equal(avecSiren.empreinte, formule(copieDe(AVEC_SIREN, 'France')), 'empreinte avec SIREN et adresse des statuts');
    const empreintes = new Set([
      (await figer(SOCIETE)).ligne.empreinte, avecSiren.empreinte,
      (await figer({ ...AVEC_SIREN, siren: null })).ligne.empreinte, (await figer({ ...AVEC_SIREN, adresseReceptionStatuts: null })).ligne.empreinte,
    ]);
    assert.equal(empreintes.size, 4, 'le SIREN et l’adresse des statuts entrent chacun dans l’empreinte');
    // Autre pays : le libellé du code dans `pays`, le code tel quel dans `codePays`, et une autre empreinte. Le code est la seule
    // source : un ancien libellé n'est pas lu.
    for (const [codePays, libelle] of [['BE', 'Belgique'], ['CI', 'Côte d’Ivoire'], ['RE', 'La Réunion']]) {
      const { ligne } = await figer({ ...SOCIETE, codePays });
      assert.equal(ligne.pays, libelle, `${codePays} : pays copié`);
      assert.equal(ligne.codePays, codePays, `${codePays} : code pays copié tel quel, sans conversion`);
      assert.equal(ligne.empreinte, formule(copieDe({ ...SOCIETE, codePays }, libelle)), `${codePays} : empreinte`);
      assert.notEqual(ligne.empreinte, formule(copieDe(SOCIETE, 'France')), `${codePays} : empreinte distincte de FR`);
    }
    assert.equal((await figer({ ...SOCIETE, pays: 'Belgique' })).ligne.pays, 'France', 'ancien libellé ignoré');
    // Document non figé (devis non signé, PDF d'un contrat ou d'une intervention) : même copie, « France » pour FR.
    const lue = (societe) => ({ companySettings: { findUnique: async () => ({ ...societe, logoDocument: null }), findUniqueOrThrow: async () => ({ ...societe, logoDocument: null }) } });
    const actuelle = await identiteActuelleImprimee(lue(SOCIETE), 'd’imprimer un devis');
    const { logoId: _logoId, ...sansLogo } = copieDe(SOCIETE, 'France');
    assert.deepEqual(actuelle, { ...sansLogo, logo: null });
    assert.equal((await identiteActuelleImprimee(lue({ ...SOCIETE, codePays: 'BE' }), 'd’imprimer un devis')).pays, 'Belgique');
  });
});

// Lot FE-2a-2, copies figées à l'émission (cadrage v3 du 12-12-2026, section 6, « Unitaires : copieIdentite et son
// empreinte ; correspondance de l'option pour les débits » ; § 3.1, 3.3, 3.4 et 3.5 ; critères 5, 6 et 7 ; réponses Q1 A, Q2 A,
// Q3 A et Q4 A, lecture retenue, à confirmer). Fonctions pures de factures/copiesEmission.ts et documents/identite.ts, modules
// compilés que dist/index.js n'exporte pas. Les parcours HTTP sur PostgreSQL sont dans copies-identite-emission.test.mjs.
describe('Copies figées à l’émission (FE-2a-2) : fonctions pures', async () => {
  const { optionDebitsEmission, copiesPaiement, copiesClient, copiesAvoir, CHAMPS_COPIES_CLIENT } = await import('../dist/src/domaines/factures/copiesEmission.js');
  const { copieIdentite, empreinteIdentite } = await import('../dist/src/domaines/documents/identite.js');

  // Critère 5 : le réglage de la société sur trois valeurs. Écarte : un réglage vide lu « Non » (Q1 C) ; « Non » lu vide.
  test('option pour les débits copiée : Oui → OUI, Non → NON, vide → NON_RENSEIGNE', () => {
    assert.deepEqual([true, false, null, undefined].map((valeur) => optionDebitsEmission(valeur)), ['OUI', 'NON', 'NON_RENSEIGNE', 'NON_RENSEIGNE']);
  });

  // Critère 6 et § 3.4 : virement → moyen, IBAN et BIC ; autre moyen → le moyen seul ; moyen vide → rien. Un virement sans IBAN ou
  // sans BIC est copié sans la donnée absente, sans refus. Écarte : l'IBAN copié pour un autre moyen que le virement (BR-50 et
  // BR-61 ne visent que le virement) ; une chaîne vide copiée au lieu de nul ; un IBAN copié sans moyen.
  test('bloc paiement copié : virement avec IBAN et BIC, autre moyen seul, rien pour un moyen vide', () => {
    const IBAN = 'FR7630006000011234567890189';
    const BIC = 'AGRIFRPP882';
    assert.deepEqual(copiesPaiement({ moyenPaiementAttendu: 'VIREMENT', iban: IBAN, bic: BIC }), { paiementMoyenAttendu: 'VIREMENT', paiementIban: IBAN, paiementBic: BIC });
    for (const moyen of ['CHEQUE', 'CARTE', 'PRELEVEMENT', 'ESPECES']) {
      assert.deepEqual(copiesPaiement({ moyenPaiementAttendu: moyen, iban: IBAN, bic: BIC }), { paiementMoyenAttendu: moyen, paiementIban: null, paiementBic: null }, moyen);
    }
    for (const moyen of [null, '']) {
      assert.deepEqual(copiesPaiement({ moyenPaiementAttendu: moyen, iban: IBAN, bic: BIC }), { paiementMoyenAttendu: null, paiementIban: null, paiementBic: null }, JSON.stringify(moyen));
    }
    assert.deepEqual(copiesPaiement({ moyenPaiementAttendu: 'VIREMENT', iban: null, bic: '' }), { paiementMoyenAttendu: 'VIREMENT', paiementIban: null, paiementBic: null }, 'virement sans IBAN ni BIC');
    assert.deepEqual(copiesPaiement({ moyenPaiementAttendu: 'VIREMENT', iban: IBAN, bic: null }), { paiementMoyenAttendu: 'VIREMENT', paiementIban: IBAN, paiementBic: null }, 'virement sans BIC');
  });

  // Critère 1 et § 3.2 : chaque donnée de la fiche et du site retenu dans sa colonne, le code pays tel quel (avis, P3). Valeurs
  // toutes distinctes : écarte deux colonnes interverties (SIREN et SIRET, adresse et complément, code postal et ville).
  test('copies du client : chaque donnée de la fiche et du site de facturation dans sa colonne, code pays tel quel', () => {
    const copies = copiesClient(
      { typeClient: 'B2B_UE', siren: '404833048', siret: '40483304800022', tvaIntra: 'FR83404833048', adresseFacturationElectronique: '404833048_FACT' },
      { adresse: '12 rue Principale', complementAdresse: 'Bâtiment B', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' },
    );
    assert.deepEqual(copies, {
      clientTypeClient: 'B2B_UE', clientSiren: '404833048', clientSiret: '40483304800022', clientTvaIntra: 'FR83404833048',
      clientAdresseFacturationElectronique: '404833048_FACT', clientSiteAdresse: '12 rue Principale', clientSiteComplementAdresse: 'Bâtiment B',
      clientSiteCodePostal: '1000', clientSiteVille: 'Bruxelles', clientSiteCodePays: 'BE',
    });
    assert.deepEqual([...CHAMPS_COPIES_CLIENT], Object.keys(copies), 'les dix colonnes des copies du client');
    assert.equal(copiesClient({ typeClient: 'B2B_FRANCE', siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null }, { adresse: 'a', complementAdresse: null, codePostal: '1', ville: 'v', codePays: 'RE' }).clientSiteCodePays, 'RE', 'RE copié tel quel, sans conversion en FR');
  });

  // Critère 7 et § 3.5 : un avoir recopie les copies du client et l'option de son origine (Q2 A, Q3 A), aucun bloc paiement (Q4
  // A) ; une origine sans copie (émise avant le lot) donne un avoir sans copie (note N-4 ; règle 4). Écarte : l'IBAN ou le moyen
  // de l'origine recopiés sur l'avoir ; une option recopiée nulle alors que l'origine en porte une ; une copie absente rendue
  // `undefined` au lieu de nulle.
  // Depuis FE-2c-1 (cadrage FE-2c v2, § 2.6 : AVO-2, et NC-3 avec la précision de l'avis du 12-12-2026) : l'avoir recopie aussi,
  // telles quelles, la période et la date de la prestation, la catégorie d'opération, la référence du bon de commande et les six
  // colonnes du lieu d'exécution ; nulles pour une origine d'avant le lot. Valeurs toutes distinctes : écarte deux colonnes
  // interverties (début et fin de période, date de la prestation et fin de période, adresse et complément), un lieu structuré
  // ramené au texte libre, et une catégorie recalculée sur l'avoir.
  test('copies d’un avoir : celles du client et l’option de l’origine, aucun bloc paiement ; en-tête de FE-2c-1 recopié tel quel (AVO-2, NC-3) ; nulles pour une origine sans copie', () => {
    const origine = {
      clientTypeClient: 'B2B_FRANCE', clientSiren: '732829320', clientSiret: '73282932000074', clientTvaIntra: 'FR44732829320',
      clientAdresseFacturationElectronique: '732829320_FACT', clientSiteAdresse: '8 rue du Client', clientSiteComplementAdresse: 'Bâtiment C',
      clientSiteCodePostal: '75008', clientSiteVille: 'Paris', clientSiteCodePays: 'FR',
      optionDebitsEmission: 'NON_RENSEIGNE', paiementMoyenAttendu: 'VIREMENT', paiementIban: 'FR7630006000011234567890189', paiementBic: 'AGRIFRPP882',
      periodeDebut: new Date('2025-04-01T00:00:00.000Z'), periodeFin: new Date('2025-04-30T00:00:00.000Z'), datePrestation: new Date('2025-04-29T00:00:00.000Z'),
      categorieOperation: 'M', referenceAchat: 'BC-2025-0042',
      lieuExecutionAdresse: '3 rue du Chantier', lieuExecutionComplementAdresse: 'Lot 4', lieuExecutionCodePostal: '1000', lieuExecutionVille: 'Bruxelles',
      lieuExecutionCodePays: 'BE', lieuExecutionTexte: null,
    };
    // Lot K-3a-3a : l'avoir porte aussi la marque de l'engagement restant de son origine (`engagementRestant`, faux ici et pour une
    // origine sans la marque ; le cas vrai est éprouvé par contrats-recurrents-engagement-restant.test.mjs).
    const { paiementMoyenAttendu: _m, paiementIban: _i, paiementBic: _b, ...copiees } = origine;
    const attendu = { ...copiees, engagementRestant: false };
    const avoir = copiesAvoir(origine);
    assert.deepEqual(avoir, attendu);
    for (const champ of ['paiementMoyenAttendu', 'paiementIban', 'paiementBic']) assert.equal(Object.hasOwn(avoir, champ), false, `${champ} : aucun bloc paiement sur un avoir`);
    // Lieu d'un chantier d'un particulier (texte libre seul) : recopié tel quel, colonnes structurées nulles.
    const lieuTexte = { lieuExecutionAdresse: null, lieuExecutionComplementAdresse: null, lieuExecutionCodePostal: null, lieuExecutionVille: null, lieuExecutionCodePays: null, lieuExecutionTexte: '12 chemin des Vignes, 33000 Bordeaux' };
    assert.deepEqual(copiesAvoir({ ...origine, ...lieuTexte }), { ...attendu, ...lieuTexte }, 'lieu en texte libre recopié tel quel');
    const EN_TETE = ['periodeDebut', 'periodeFin', 'datePrestation', 'categorieOperation', 'referenceAchat', 'lieuExecutionAdresse', 'lieuExecutionComplementAdresse',
      'lieuExecutionCodePostal', 'lieuExecutionVille', 'lieuExecutionCodePays', 'lieuExecutionTexte'];
    const avantLot = Object.fromEntries([...CHAMPS_COPIES_CLIENT, 'optionDebitsEmission', ...EN_TETE].map((champ) => [champ, null]));
    assert.deepEqual(copiesAvoir(avantLot), { ...avantLot, engagementRestant: false }, 'origine émise avant le lot : tout nul, sans la marque de l’engagement restant');
    assert.deepEqual(copiesAvoir({}), { ...avantLot, engagementRestant: false }, 'copies absentes : nulles, et non indéfinies');
  });

  // § 3.1 et choix par défaut 2 : la copie de l'identité garde ses quatorze clés d'avant, dans leur ordre, puis le SIREN, le code
  // pays et l'adresse de réception des statuts ; son empreinte est la formule du lot 6a-1 sur ces dix-sept paires. Écarte : les
  // clés nouvelles insérées avant les anciennes (toutes les empreintes d'avant changeraient de sens) ; une empreinte qui
  // ignorerait une clé nouvelle (deux sociétés de SIREN différents partageraient la même ligne).
  test('copie de l’identité : quatorze clés d’avant puis SIREN, code pays et adresse des statuts ; empreinte de la formule du lot 6a-1', () => {
    const societe = {
      raisonSociale: 'TEST Émetteur FE-2a-2', nomCommercial: null, siret: '73282932000074', tvaIntra: 'FR44732829320', adresse: '1 rue A', codePostal: '14000',
      ville: 'Caen', codePays: 'GP', telephone: null, email: null, siteWeb: null, piedFacture: null, couleurPrimaire: null, logoDocumentId: null,
      siren: '732829320', adresseReceptionStatuts: '732829320_STATUTS',
    };
    const copie = copieIdentite(societe);
    assert.deepEqual(Object.keys(copie), [
      'raisonSociale', 'nomCommercial', 'siret', 'tvaIntra', 'adresse', 'codePostal', 'ville', 'pays', 'telephone', 'email', 'siteWeb',
      'piedDocument', 'couleurPrimaire', 'logoId', 'siren', 'codePays', 'adresseReceptionStatuts',
    ]);
    assert.deepEqual([copie.pays, copie.siren, copie.codePays, copie.adresseReceptionStatuts], ['Guadeloupe', '732829320', 'GP', '732829320_STATUTS'], 'GP copié tel quel (avis, P3)');
    assert.equal(empreinteIdentite(copie), createHash('sha256').update(JSON.stringify(Object.entries(copie))).digest('hex'));
    const autres = [{ siren: '404833048' }, { adresseReceptionStatuts: null }, { codePays: 'FR' }].map((change) => empreinteIdentite(copieIdentite({ ...societe, ...change })));
    assert.equal(new Set([empreinteIdentite(copie), ...autres]).size, 4, 'chaque clé nouvelle entre dans l’empreinte');
  });
});
