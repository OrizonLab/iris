// Lot FE-3c-1 : le vrai service de validation de la facture électronique (`ValiderFactures.java --service`), joué avec le
// Java de la machine (17 ou plus) et les référentiels officiels du cache `server/.cache-efacture` (vérifiés ici par leur
// empreinte), lancé comme dans son image : `java @service.args`, un argument par ligne (ENTRYPOINT de
// scripts/efacture/Dockerfile.validateur).
//
// Cadrage : précisions de FE-3c, version 1 (c. 8257231683 de #1146), points 1 et 2 (cœur de validation commun à la ligne de
// commande et au service ; GET /sante ; POST /valider rend { valide, erreurs, avertissements, referentiels } ; rien gardé ni
// journalisé, « ni corps dans les journaux » ; entrée lue sans DOCTYPE ni entité externe, #1148 droits N3), et version 2
// (c. 8257512119), point 9 (C4 : le fichier et sa variante à note BAR « B2B » validés dans la même requête, une règle en échec
// sur l'un ou l'autre refuse), N3 (une erreur du schéma porte le code « XSD ») et N8 (corps limité à 10 Mo, 413 au-delà) ;
// #1148, T2 (second témoin, invalide au seul schéma, et échec exigé de la ligne de commande quand un témoin passe).
//
// Un seul démarrage du service pour le fichier ; l'auto-test de la ligne de commande tourne en parallèle. Sans Java 17 ou sans
// le cache, le fichier s'annonce ignoré (SKIP), ce qui n'est pas une réussite : en CI, « Backend — tests » n'a pas le cache,
// et c'est le travail « Facturation électronique — validation » qui joue le service (valider-factures.mjs --service).
//
// Fichiers éprouvés, tous tirés du témoin réel ./temoin-invalide.xml (fichier d'ecrireCii au seul BT-112 près) :
//  - VALIDE : BT-112 remis à 1332.60 ;
//  - VARIANTE_REFUSEE : VALIDE sans SIREN (BT-47) ni SIRET de l'acheteur : conforme tel quel, refusé avec la note BAR « B2B »
//    par BR-FR-11 (« SIREN obligatoire et valide si traitement BAR/B2B ») ;
//  - DOUBLE : VARIANTE_REFUSEE avec BT-112 à 1332.61 : refusé tel quel (BR-CO-15) ; sa variante, jugée elle aussi depuis le lot
//    FE-3c-2 (P-1152-1 de l'avis sur FE-3c-1, c. 8259818927 : « toujours juger la variante de la facture d'origine »), porte en
//    plus BR-FR-11.
// Depuis le lot FE-3c-2 (P-1152-1), la variante à note BAR est jugée même quand le fichier est en échec : un défaut du fichier qui
// ne dépend pas de la note y est relevé une seconde fois, marqué « note-bar-b2b » (liste complète des règles d'une facture
// d'origine, que la règle des avoirs compare).
// Règles en échec relevées le 31-12-2026 sur les référentiels figés de referentiels.mjs ; un changement de référentiel qui les
// change fait échouer ces tests, à mettre à jour avec lui.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test, { after, before, describe } from 'node:test';

const ICI = dirname(fileURLToPath(import.meta.url));
const SERVEUR = join(ICI, '..');
const OUTIL = join(SERVEUR, 'scripts', 'efacture');
const CACHE = join(SERVEUR, '.cache-efacture');
const TITRE = 'Lot FE-3c-1 : vrai service de validation (Java et référentiels du cache) : /sante, /valider, variante à note BAR, DOCTYPE, 10 Mo, 405, 500, journal, auto-test des témoins';
// Écrits en dur : le schéma XSD (depuis le lot FE-3c-2, P-1152-3 : « ce champ nomme aussi le schéma XSD ») puis les schematrons
// bloquants annoncés par le service.
const REFERENTIELS_ATTENDUS = 'XSD-Factur-X-1.09.2,EN16931-1.3.17,EN16931-1.3.16,Factur-X-1.09.2,BR-FR-1.4.0.04';
const DIX_MO = 10 * 1024 * 1024;

function versionJava() {
  const r = spawnSync('java', ['-version'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) return null;
  const m = /version "(\d+)(?:\.(\d+))?/.exec(`${r.stderr}${r.stdout}`);
  if (!m) return null;
  return Number(m[1]) === 1 ? Number(m[2]) : Number(m[1]);
}
const JAVA = versionJava();
const MANQUE = JAVA === null ? 'java introuvable' : JAVA < 17 ? `Java ${JAVA} (17 ou plus requis)` : !existsSync(CACHE) ? 'cache server/.cache-efacture absent' : null;
const SAUT = MANQUE && `${MANQUE} : service de validation non joué (depuis server/, \`node scripts/efacture/valider-factures.mjs --referentiels-seulement\` remplit le cache ; voir tests/README.md)`;

const sha = (octets) => createHash('sha256').update(octets).digest('hex');
// Remplacement d'un passage présent exactement une fois.
function remplacer(texte, avant, apres) {
  assert.equal(texte.split(avant).length, 2, `passage attendu une fois : ${avant}`);
  return texte.replace(avant, apres);
}
const TEMOIN = readFileSync(join(OUTIL, 'temoin-invalide.xml'), 'utf8');
const TEMOIN_XSD = readFileSync(join(OUTIL, 'temoin-invalide-xsd.xml'), 'utf8');
const BT112_FAUX = '<ram:GrandTotalAmount>1332.61</ram:GrandTotalAmount>';
const BT112_JUSTE = '<ram:GrandTotalAmount>1332.60</ram:GrandTotalAmount>';
const VALIDE = remplacer(TEMOIN, BT112_FAUX, BT112_JUSTE);
const VARIANTE_REFUSEE = remplacer(VALIDE,
  '<ram:BuyerTradeParty><ram:GlobalID schemeID="0009">20000000800014</ram:GlobalID><ram:Name>Client SARL</ram:Name><ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">200000008</ram:ID></ram:SpecifiedLegalOrganization>',
  '<ram:BuyerTradeParty><ram:Name>Client SARL</ram:Name>');
const DOUBLE = remplacer(VARIANTE_REFUSEE, BT112_JUSTE, BT112_FAUX);
// Six erreurs du témoin : BR-CO-15 (BT-112 ≠ BT-109 + BT-110) et BR-CO-16 (BT-115 ≠ BT-112), relevées par les trois
// schematrons qui portent ces règles.
const ERREURS_TEMOIN = [
  ['BR-CO-15', 'EN16931-1.3.17', 'fichier'], ['BR-CO-16', 'EN16931-1.3.17', 'fichier'],
  ['BR-CO-15', 'EN16931-1.3.16', 'fichier'], ['BR-CO-16', 'EN16931-1.3.16', 'fichier'],
  ['BR-CO-15', 'Factur-X-1.09.2', 'fichier'], ['BR-CO-16', 'Factur-X-1.09.2', 'fichier'],
];
// Les mêmes, relevées sur la variante à note BAR (P-1152-1), après celles du fichier.
const enVariante = (liste) => liste.map(([regle, source]) => [regle, source, 'note-bar-b2b']);
const triplets = (constats) => constats.map((c) => [c.regle, c.source, c.variante]);
// Forme de chaque constat : quatre champs textuels, message non vide.
function formeDesConstats(corps) {
  for (const c of [...corps.erreurs, ...corps.avertissements]) {
    assert.deepEqual(Object.keys(c).sort(), ['message', 'regle', 'source', 'variante'], JSON.stringify(c));
    for (const valeur of Object.values(c)) assert.equal(typeof valeur, 'string');
    assert.ok(c.message.length > 0 && ['fichier', 'note-bar-b2b'].includes(c.variante), JSON.stringify(c));
  }
}

const portLibre = () => new Promise((resolve, reject) => {
  const serveur = createServer();
  serveur.once('error', reject);
  serveur.listen(0, '127.0.0.1', () => {
    const { port } = serveur.address();
    serveur.close(() => resolve(port));
  });
});

// Lot FE-3c-2 (P-1152-3 : « le backend vérifie le champ referentiels de la réponse et refuse en 503 s'il ne correspond pas ») :
// le serveur exige exactement la liste que le service annonce, schéma XSD en tête. Sans Java ni base : toujours joué. La
// constante est lue dans la source TypeScript, et non dans server/dist : le travail « Facturation électronique — validation »,
// qui joue ce fichier, ne compile pas le serveur (la même égalité sur le serveur compilé est éprouvée par
// validateur-officiel-fe3c2.test.mjs, dans « Backend — tests »). Lectures écartées : liste du serveur restée celle de FE-3c-1
// (sans XSD), ou écrite dans un autre ordre (chaque pièce du circuit serait refusée en 503 par un service à jour).
describe('Lot FE-3c-2 : référentiels exigés par le serveur d’Iris, ceux annoncés par le service (sans Java)', () => {
  test('REFERENTIELS_VALIDATEUR du serveur (source) = REFERENTIELS_SERVICE de l’outil = référentiels attendus, XSD-Factur-X-1.09.2 en tête', async () => {
    const { REFERENTIELS_SERVICE } = await import('../scripts/efacture/valider-factures.mjs');
    const source = readFileSync(join(SERVEUR, 'src', 'domaines', 'factures', 'validateurOfficiel.ts'), 'utf8');
    const declarations = [...source.matchAll(/^export const REFERENTIELS_VALIDATEUR = '([^']*)';$/gm)];
    assert.equal(declarations.length, 1, 'une seule déclaration littérale de REFERENTIELS_VALIDATEUR');
    const REFERENTIELS_VALIDATEUR = declarations[0][1];
    assert.equal(REFERENTIELS_VALIDATEUR, REFERENTIELS_SERVICE);
    assert.equal(REFERENTIELS_SERVICE, REFERENTIELS_ATTENDUS);
    assert.equal(REFERENTIELS_SERVICE.split(',')[0], 'XSD-Factur-X-1.09.2');
  });
});

describe(TITRE, SAUT ? { skip: SAUT } : {}, () => {
  let outil; let travail; let service; let base; let cli;
  let journal = '';
  const marqueurXxe = `MARQUEUR-XXE-${randomUUID()}`;

  before(async () => {
    const ref = await import('../scripts/efacture/referentiels.mjs');
    outil = await import('../scripts/efacture/valider-factures.mjs');
    for (const { fichier, sha256 } of ref.FICHIERS) {
      const chemin = join(CACHE, fichier);
      assert.ok(existsSync(chemin) && sha(readFileSync(chemin)) === sha256,
        `${fichier} : absent du cache ou altéré ; depuis server/, \`node scripts/efacture/valider-factures.mjs --referentiels-seulement\` le retélécharge et le vérifie`);
    }
    travail = mkdtempSync(join(tmpdir(), 'iris-fe3c1-service-'));
    writeFileSync(join(travail, 'secret.txt'), marqueurXxe);
    const port = await portLibre();
    base = `http://127.0.0.1:${port}`;
    // Comme l'ENTRYPOINT de l'image : arguments lus d'un fichier, un par ligne (repli sur la ligne de commande si un chemin de
    // la machine porte une espace, qu'un fichier d'arguments Java couperait).
    const args = outil.argumentsService(CACHE, port);
    let lancement = args;
    if (!args.some((a) => /\s/.test(a))) {
      writeFileSync(join(travail, 'service.args'), `${args.join('\n')}\n`);
      lancement = [`@${join(travail, 'service.args')}`];
    }
    service = spawn('java', lancement, { stdio: ['ignore', 'pipe', 'pipe'] });
    service.stdout.on('data', (morceau) => { journal += morceau; });
    service.stderr.on('data', (morceau) => { journal += morceau; });
    const arret = new Promise((resolve) => service.once('exit', (code) => resolve(code)));

    // #1148, T2 : auto-test de la ligne de commande, joué pendant le démarrage du service. Un fichier valide, le témoin, le
    // témoin XSD, puis le fichier valide donné lui aussi pour témoin : la ligne de commande doit échouer à cause de lui seul.
    const fichiers = join(travail, 'fichiers');
    mkdirSync(fichiers);
    writeFileSync(join(fichiers, 'valide.xml'), VALIDE);
    writeFileSync(join(travail, 'valide-en-temoin.xml'), VALIDE);
    const classpath = ref.CLASSPATH.map((jar) => join(CACHE, jar)).join(':');
    const temoins = [join(OUTIL, 'temoin-invalide.xml'), join(OUTIL, 'temoin-invalide-xsd.xml'), join(travail, 'valide-en-temoin.xml')];
    const ligneDeCommande = new Promise((resolve) => {
      const enfant = spawn('java', ['-Dstdout.encoding=UTF-8', '-cp', classpath, join(OUTIL, 'ValiderFactures.java'), ...outil.optionsValidateur(CACHE, fichiers, temoins)], { stdio: ['ignore', 'pipe', 'pipe'] });
      let sortie = '';
      enfant.stdout.on('data', (m) => { sortie += m; });
      enfant.stderr.on('data', (m) => { sortie += m; });
      enfant.on('exit', (code) => resolve({ code, sortie, temoins }));
    });

    const fin = Date.now() + 180000;
    let pret = false;
    let arrete = null;
    arret.then((code) => { arrete = code; });
    while (!pret && arrete === null && Date.now() < fin) {
      try { pret = (await fetch(`${base}/sante`)).status === 200; } catch { /* pas encore prêt */ }
      if (!pret) await new Promise((r) => setTimeout(r, 250));
    }
    assert.ok(pret, `service de validation non prêt (${arrete === null ? 'délai de 180 s dépassé' : `arrêté, code ${arrete}`}) :\n${journal}`);
    cli = await ligneDeCommande;
  });

  after(() => {
    if (service && service.exitCode === null && service.signalCode === null) service.kill('SIGKILL');
    if (travail) rmSync(travail, { recursive: true, force: true });
  });

  async function appeler(corps, { methode = 'POST', chemin = '/valider' } = {}) {
    const reponse = await fetch(`${base}${chemin}`, { method: methode, headers: corps === undefined ? {} : { 'Content-Type': 'application/xml' }, body: corps });
    const texte = await reponse.text();
    return { statut: reponse.status, type: reponse.headers.get('content-type'), texte, corps: JSON.parse(texte) };
  }
  async function valider(xml) {
    const r = await appeler(xml);
    assert.equal(r.statut, 200, r.texte);
    assert.equal(r.type, 'application/json; charset=utf-8');
    assert.equal(r.corps.referentiels, REFERENTIELS_ATTENDUS, 'référentiels annoncés à chaque réponse');
    assert.deepEqual(Object.keys(r.corps).sort(), ['avertissements', 'erreurs', 'referentiels', 'valide']);
    formeDesConstats(r.corps);
    assert.equal(r.corps.valide, r.corps.erreurs.length === 0, 'valide si et seulement si aucune erreur');
    return r.corps;
  }

  test('GET /sante : 200, prêt, référentiels annoncés (schematrons bloquants)', async () => {
    const r = await appeler(undefined, { methode: 'GET', chemin: '/sante' });
    assert.equal(r.statut, 200);
    assert.equal(r.type, 'application/json; charset=utf-8');
    assert.deepEqual(r.corps, { etat: 'pret', referentiels: REFERENTIELS_ATTENDUS });
  });

  // Le fichier et sa variante à note BAR sont jugés (C4) : la réponse sans aucun constat prouve que les deux passent.
  test('POST /valider d’un fichier conforme (le témoin avec BT-112 à 1332.60) : valide, aucune erreur ni avertissement, fichier et variante à note BAR compris', async () => {
    assert.deepEqual(await valider(VALIDE), { valide: true, erreurs: [], avertissements: [], referentiels: REFERENTIELS_ATTENDUS });
  });

  // Lectures écartées : un témoin admis, ou refusé par une autre règle que celle de son seul défaut (BT-112) ; variante non jugée
  // parce que le fichier est en échec (comportement de FE-3c-1, que P-1152-1 retire : ses six erreurs manqueraient).
  test('POST /valider du témoin : refusé par BR-CO-15 (et BR-CO-16 qui en découle) de chaque schematron qui la porte, sur le fichier puis sur sa variante à note BAR, jugée elle aussi (P-1152-1)', async () => {
    const corps = await valider(TEMOIN);
    assert.equal(corps.valide, false);
    assert.deepEqual(triplets(corps.erreurs), [...ERREURS_TEMOIN, ...enVariante(ERREURS_TEMOIN)]);
    for (const e of corps.erreurs) assert.ok(e.message.startsWith(`[${e.regle}]`), e.message);
    assert.deepEqual(corps.avertissements, []);
  });

  // #1148, T2 et N3 : une erreur du schéma est bloquante et porte le code « XSD » ; les schematrons ne sont pas joués sur un
  // document hors schéma. Le fichier et sa variante, jugée elle aussi (P-1152-1), portent chacun la même erreur. Lectures
  // écartées : erreur XSD rendue en avertissement (mutant J3 de #1148) ; schematrons joués sur un document hors schéma ;
  // variante non jugée.
  test('POST /valider du témoin XSD : refusé par une erreur « XSD » (élément inconnu du schéma) sur le fichier et une sur sa variante, sans source ni avertissement', async () => {
    const corps = await valider(TEMOIN_XSD);
    assert.equal(corps.valide, false);
    assert.equal(corps.erreurs.length, 2, JSON.stringify(corps.erreurs));
    assert.deepEqual(triplets(corps.erreurs), [['XSD', '', 'fichier'], ['XSD', '', 'note-bar-b2b']]);
    for (const erreur of corps.erreurs) {
      assert.match(erreur.message, /^ligne 3 : cvc-complex-type\.2\.4\.a/);
      assert.ok(erreur.message.includes('ElementInconnuDuSchema'), erreur.message);
    }
    assert.deepEqual(corps.avertissements, []);
  });

  // C4 : « une règle en échec sur l'un ou l'autre refuse ». Lecture écartée : le fichier jugé seul (la pièce passerait).
  test('POST /valider d’un fichier conforme dont seule la variante à note BAR enfreint BR-FR-11 (SIREN de l’acheteur absent) : refusé, chaque constat marqué « note-bar-b2b »', async () => {
    const corps = await valider(VARIANTE_REFUSEE);
    assert.equal(corps.valide, false);
    assert.deepEqual(triplets(corps.erreurs), [['BR-FR-11_BT-47', 'BR-FR-1.4.0.04', 'note-bar-b2b']]);
    assert.deepEqual(triplets(corps.avertissements), [['BR-FR-11_BT-47', 'BR-FR-1.4.0.04-avertissements', 'note-bar-b2b']]);
  });

  // P-1152-1 (lot FE-3c-2) : « toujours juger la variante de la facture d'origine » ; ce test, qui prouvait le contraire dans
  // FE-3c-1, s'inverse. DOUBLE porte les erreurs de son fichier, puis celles de sa variante : les mêmes, et BR-FR-11 (SIREN
  // de l'acheteur absent sous la note BAR). Lecture écartée : variante non jugée quand le fichier est en échec (la liste des
  // règles d'une facture d'origine serait incomplète, et son avoir refusé pour BR-FR-11, qu'elle porte aussi).
  test('POST /valider d’un fichier refusé (BR-CO-15) dont la variante enfreint aussi BR-FR-11 : erreurs du fichier, puis de la variante, jugée elle aussi (BR-FR-11 compris)', async () => {
    const corps = await valider(DOUBLE);
    assert.deepEqual(triplets(corps.erreurs), [...ERREURS_TEMOIN, ...enVariante(ERREURS_TEMOIN), ['BR-FR-11_BT-47', 'BR-FR-1.4.0.04', 'note-bar-b2b']]);
    assert.deepEqual(triplets(corps.avertissements), [['BR-FR-11_BT-47', 'BR-FR-1.4.0.04-avertissements', 'note-bar-b2b']]);
  });

  // Version 2, C5 : « le service applique exactement le classement de FE-3a » : une règle au drapeau « warning » d'un
  // schematron bloquant est un avertissement. Fichier : VALIDE avec une ligne d'adresse vide (PEPPOL-EN16931-R008 du
  // schematron Factur-X), relevée sur le fichier et sur sa variante. Lecture écartée : drapeau ignoré (le fichier serait
  // refusé).
  test('règle au drapeau « warning » d’un schematron bloquant (élément vide, PEPPOL-EN16931-R008 de Factur-X) : avertissement sur le fichier et sur sa variante, fichier valide', async () => {
    const corps = await valider(remplacer(VALIDE, '<ram:LineTwo>Bât. B</ram:LineTwo>', '<ram:LineTwo></ram:LineTwo>'));
    assert.equal(corps.valide, true);
    assert.deepEqual(corps.erreurs, []);
    assert.deepEqual(triplets(corps.avertissements), [['PEPPOL-EN16931-R008', 'Factur-X-1.09.2', 'fichier'], ['PEPPOL-EN16931-R008', 'Factur-X-1.09.2', 'note-bar-b2b']]);
  });

  // Même classement : le schematron BR-FR « _WARNING » est déclaré en avertissements, si bien que ses 26 règles au drapeau
  // « fatal » restent des avertissements ; les mêmes règles du fichier BR-FR standard sont des erreurs. Fichier : VALIDE au
  // cadre de facturation S8 (BT-23) et au type 389 (BT-3), qui enfreint BR-FR-MV-02, -06, -07 et -13. Lecture écartée :
  // drapeau « fatal » d'un schematron d'avertissements rendu bloquant.
  test('règles du fichier BR-FR « _WARNING » au drapeau « fatal » (cadre S8, type 389) : avertissements ; les mêmes règles du fichier BR-FR standard : erreurs', async () => {
    const xml = remplacer(remplacer(VALIDE, '<ram:ID>S1</ram:ID>', '<ram:ID>S8</ram:ID>'), '<ram:TypeCode>380</ram:TypeCode>', '<ram:TypeCode>389</ram:TypeCode>');
    const corps = await valider(xml);
    const regles = ['BR-FR-MV-02_EXT-FR-FE-163', 'BR-FR-MV-06_EXT-FR-FE-167', 'BR-FR-MV-06_EXT-FR-FE-167', 'BR-FR-MV-07_BT-128', 'BR-FR-MV-07_BT-128', 'BR-FR-MV-13_BT-3'];
    assert.equal(corps.valide, false);
    // Sur le fichier, puis sur sa variante, jugée elle aussi (P-1152-1).
    const surLesDeux = (source) => ['fichier', 'note-bar-b2b'].flatMap((variante) => regles.map((r) => [r, source, variante]));
    assert.deepEqual(triplets(corps.erreurs), surLesDeux('BR-FR-1.4.0.04'));
    assert.deepEqual(triplets(corps.avertissements), surLesDeux('BR-FR-1.4.0.04-avertissements'));
  });

  // Sans « </rsm:ExchangedDocument> » écrit tel quel, la variante n'existe pas, pour le service comme pour la ligne de
  // commande (avecNoteBar rend null) : les deux jugent le même ensemble (C4).
  test('POST /valider d’un fichier sans « </rsm:ExchangedDocument> » (en-tête sous un autre préfixe) : jugé seul, comme par la ligne de commande, qui n’en fait pas de variante', async () => {
    const sansFin = remplacer(remplacer(VARIANTE_REFUSEE, '<rsm:ExchangedDocument>', '<doc:ExchangedDocument xmlns:doc="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100">'),
      '</rsm:ExchangedDocument>', '</doc:ExchangedDocument>');
    assert.equal(outil.avecNoteBar(sansFin), null);
    assert.deepEqual(await valider(sansFin), { valide: true, erreurs: [], avertissements: [], referentiels: REFERENTIELS_ATTENDUS });
  });

  // #1148, droits N3 : aucun DOCTYPE, aucune entité externe. En UTF-8, le texte est refusé avant toute lecture ; en UTF-16, où
  // la recherche du texte « <!DOCTYPE » ne le voit pas, c'est l'analyseur qui le refuse. Le fichier visé par l'entité
  // externe n'est jamais lu. Lectures écartées : DOCTYPE en minuscules admis ; entité externe résolue ; protection de
  // l'analyseur retirée (le document UTF-16 serait lu).
  test('DOCTYPE refusé par une erreur « XSD » (UTF-8, minuscules, UTF-16), entité externe jamais lue', async () => {
    const xxe = `<!DOCTYPE rsm:CrossIndustryInvoice [<!ENTITY xxe SYSTEM "${pathToFileURL(join(travail, 'secret.txt')).href}">]>`;
    const avecDoctype = (doctype) => remplacer(VALIDE, '<?xml version="1.0" encoding="UTF-8"?>\n', `<?xml version="1.0" encoding="UTF-8"?>\n${doctype}\n`)
      .replace('<ram:Name>Maintenance annuelle</ram:Name>', '<ram:Name>&xxe;</ram:Name>');
    const refus = { regle: 'XSD', source: '', message: 'Document refusé : un DOCTYPE est déclaré.', variante: 'fichier' };
    for (const doctype of [xxe, '<!doctype rsm:CrossIndustryInvoice>']) {
      const r = await appeler(avecDoctype(doctype));
      assert.equal(r.statut, 200, r.texte);
      // Le fichier et sa variante, jugée elle aussi (P-1152-1), refusés chacun avant toute lecture.
      assert.deepEqual(r.corps.erreurs, [refus, { ...refus, variante: 'note-bar-b2b' }], doctype);
      assert.equal(r.corps.valide, false);
      assert.ok(!r.texte.includes(marqueurXxe), 'entité externe non lue');
    }
    // En UTF-16, la fin d'en-tête « </rsm:ExchangedDocument> » n'est pas vue dans les octets lus en UTF-8 : pas de variante, une
    // seule erreur.
    const utf16 = avecDoctype(xxe).replace('encoding="UTF-8"', 'encoding="UTF-16"');
    const r = await appeler(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(utf16, 'utf16le')]));
    assert.equal(r.statut, 200, r.texte);
    assert.equal(r.corps.valide, false);
    assert.equal(r.corps.erreurs.length, 1, r.texte);
    assert.deepEqual([r.corps.erreurs[0].regle, r.corps.erreurs[0].source, r.corps.erreurs[0].variante], ['XSD', '', 'fichier']);
    assert.match(r.corps.erreurs[0].message, /DOCTYPE/i);
    assert.ok(!r.texte.includes(marqueurXxe), 'entité externe non lue');
  });

  // Un corps qui n'est pas un document XML est un fichier refusé (erreur « XSD »), et non une validation impossible (500).
  test('POST /valider d’un corps non XML, ou vide : 200, refusé par une seule erreur « XSD » à la ligne 1', async () => {
    for (const corps of ['ceci n’est pas un fichier de facture', '']) {
      const r = await valider(corps);
      assert.equal(r.valide, false);
      assert.equal(r.erreurs.length, 1, JSON.stringify(r.erreurs));
      assert.deepEqual([r.erreurs[0].regle, r.erreurs[0].source, r.erreurs[0].variante], ['XSD', '', 'fichier']);
      assert.match(r.erreurs[0].message, /^ligne 1 : ./);
    }
  });

  // N8 : « corps limité à 10 Mo ». Limite lue comme le code : 10 × 1 024 × 1 024 octets (lecture écartée par le premier
  // cas : 10 000 000 octets, qui refuserait le corps de 10 485 760 octets). Le fichier conforme complété d'espaces reste
  // conforme.
  test('corps de 10 Mo (10 485 760 octets) jugé ; un octet de plus : 413, « document de plus de 10 Mo »', async () => {
    const octets = Buffer.from(VALIDE, 'utf8');
    const complete = (taille) => Buffer.concat([octets, Buffer.alloc(taille - octets.length, 0x20)]);
    assert.equal((await valider(complete(DIX_MO))).valide, true);
    const r = await appeler(complete(DIX_MO + 1));
    assert.equal(r.statut, 413, r.texte);
    assert.equal(r.type, 'application/json; charset=utf-8');
    assert.deepEqual(r.corps, { erreur: 'document de plus de 10 Mo' });
  });

  test('mauvaise méthode : GET ou PUT sur /valider, POST sur /sante : 405, « méthode non admise »', async () => {
    for (const [methode, chemin, corps] of [['GET', '/valider', undefined], ['PUT', '/valider', VALIDE], ['POST', '/sante', VALIDE]]) {
      const r = await appeler(corps, { methode, chemin });
      assert.equal(r.statut, 405, `${methode} ${chemin} : ${r.texte}`);
      assert.equal(r.type, 'application/json; charset=utf-8');
      assert.deepEqual(r.corps, { erreur: 'méthode non admise' }, `${methode} ${chemin}`);
    }
  });

  // Audit droits et sécurité de #1152, T1 : un contexte du serveur HTTP du JDK répond à tout chemin qui commence par le
  // sien ; seuls /valider et /sante sont servis, tout autre chemin de ces contextes rend 404, sans jugement. Lectures
  // écartées : contrôle du chemin exact retiré (un document serait jugé sous /valider/…, /sante/… dirait « prêt »).
  test('autre chemin sous les contextes du service (/valider/…, /validerX, /sante/…, /santeX) : 404, « introuvable », aucun jugement', async () => {
    for (const [methode, chemin, corps] of [['POST', '/valider/autre', VALIDE], ['POST', '/validerX', VALIDE], ['GET', '/sante/autre', undefined], ['GET', '/santeX', undefined]]) {
      const r = await appeler(corps, { methode, chemin });
      assert.equal(r.statut, 404, `${methode} ${chemin} : ${r.texte}`);
      assert.equal(r.type, 'application/json; charset=utf-8');
      assert.deepEqual(r.corps, { erreur: 'introuvable' }, `${methode} ${chemin}`);
    }
  });

  // Une exception de la validation rend 500 au corps fixe, et le service continue de répondre. Déclencheur relevé le
  // 31-12-2026 : une date d'émission (BT-2) de huit lettres passe le schéma, mais le schematron BR-FR v1.4.0.04 lève une
  // erreur XSLT (FORG0001, conversion en xs:decimal dans custom:is-valid-date-format).
  const DATE_ILLISIBLE = 'ZQXJWKVY';
  test('validation impossible (erreur XSLT d’un schematron) : 500, { erreur: « validation impossible » } ; le service répond encore ensuite', async () => {
    const xml = remplacer(VALIDE, '<ram:IssueDateTime><udt:DateTimeString format="102">20261231</udt:DateTimeString>', `<ram:IssueDateTime><udt:DateTimeString format="102">${DATE_ILLISIBLE}</udt:DateTimeString>`);
    const r = await appeler(xml);
    assert.equal(r.statut, 500, r.texte);
    assert.equal(r.type, 'application/json; charset=utf-8');
    assert.deepEqual(r.corps, { erreur: 'validation impossible' });
    assert.equal((await valider(VALIDE)).valide, true, 'le service répond encore');
  });

  // Précisions, version 1, point 2 : « ni corps dans les journaux ». Après toutes les requêtes ci-dessus (dont la validation
  // impossible), le journal du service (sortie et erreurs) ne porte aucun passage d'une facture soumise : ni nom, ni IBAN, ni
  // la date illisible, ni le contenu visé par l'entité externe ; la validation impossible n'y laisse que la classe de
  // l'erreur. Lecture écartée : le texte d'une erreur de Saxon, qui cite la valeur en cause, écrit au journal.
  test('journal du service : aucun contenu de facture, même après une validation impossible (seule la classe de l’erreur)', () => {
    assert.match(journal, /^validation impossible : [A-Za-z]+$/m, 'la validation impossible est notée par sa seule classe');
    for (const contenu of ['Client SARL', 'Vendeur SAS', 'FR7630006000011234567890189', 'Maintenance annuelle', DATE_ILLISIBLE.slice(0, 4), marqueurXxe]) {
      assert.ok(!journal.includes(contenu), `« ${contenu} » au journal du service :\n${journal}`);
    }
  });

  // Requêtes simultanées (le service répond sur quatre fils) : chacune reçoit le verdict qu'elle reçoit seule. Lecture
  // écartée : constats d'une requête mêlés à ceux d'une autre.
  test('requêtes simultanées : chaque fichier reçoit son propre verdict', async () => {
    const fichiers = [VALIDE, TEMOIN, TEMOIN_XSD, VARIANTE_REFUSEE, DOUBLE, VALIDE, TEMOIN, VARIANTE_REFUSEE];
    const seuls = [];
    for (const xml of [VALIDE, TEMOIN, TEMOIN_XSD, VARIANTE_REFUSEE, DOUBLE]) seuls.push(await valider(xml));
    const attendus = [0, 1, 2, 3, 4, 0, 1, 3].map((i) => seuls[i]);
    const ensemble = await Promise.all(fichiers.map((xml) => valider(xml)));
    assert.deepEqual(ensemble, attendus);
  });

  // #1148, T2 : « un auto-test qui exige un échec quand le témoin passe ». Le fichier valide, donné pour témoin, doit faire
  // échouer la ligne de commande, alors que le fichier du dossier est valide et que les deux vrais témoins sont refusés (le
  // second par sa seule erreur XSD). Lectures écartées : témoins non joués (mutant J2 de #1148) ; un seul témoin joué ;
  // erreur XSD non bloquante (le témoin XSD passerait, mutant J3).
  test('ligne de commande : un témoin qui passe la fait échouer (code 1), les deux vrais témoins refusés, le second par l’erreur XSD', () => {
    const { code, sortie, temoins } = cli;
    assert.equal(code, 1, sortie);
    const lignes = sortie.split('\n').filter((l) => /^(VALIDE|INVALIDE|Témoin|ÉCHEC|\d+ fichier)/.test(l));
    assert.equal(lignes.length, 5, sortie);
    assert.equal(lignes[0], 'VALIDE   valide.xml');
    assert.equal(lignes[1], '1 fichier(s) validé(s), 0 en erreur.');
    assert.ok(lignes[2].startsWith('Témoin invalide refusé comme attendu (6 erreur(s), dont EN16931-1.3.17 BR-CO-15 : [BR-CO-15]'), lignes[2]);
    assert.match(lignes[3], /^Témoin invalide refusé comme attendu \(1 erreur\(s\), dont XSD : ligne 3 : cvc-complex-type\.2\.4\.a/);
    assert.equal(lignes[4], `ÉCHEC : le témoin invalide ${temoins[2]} passe la validation.`);
  });
});
