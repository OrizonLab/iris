import { test } from 'node:test';
import assert from 'node:assert/strict';
// Module pur (sans import.meta.env ni MSAL) : il se charge sous tsx --test, contrairement à api.ts (amendement C4 du lot 6).
import {
  ErreurReponseIllisible, ErreurReseau, MESSAGE_REPONSE_ILLISIBLE, MESSAGE_SERVEUR_INJOIGNABLE,
  appelerServeur, corpsRefus, envelopperReponse, messageRefus,
} from '../src/lib/appelServeur.ts';

// Lot 6 du tri des issues du 30-11-2026, « écrans, échec réseau, réponses non JSON, téléchargements » (#399, #258, #239,
// #696 N3 ; cause commune relevée par #721 N6) : `apiFetch` traduit un échec réseau et une réponse illisible en messages
// français, au lieu de « Failed to fetch » et de « Unexpected token… » du navigateur. Cadrage, périmètre 1, et amendements
// C4 (module pur, `fetch` injectable), N1 (message et erreur typée de la réponse illisible), N4 (`cause`), N5 (`text()` et
// `blob()` enveloppés aussi), N6 (abandon volontaire relevé tel quel) et N15 (`messageRefus`).
//
// Les messages attendus sont écrits ici en toutes lettres, tels que le cadrage les fixe (choix par défaut, à confirmer,
// règle 5), et non relus dans les constantes du module : une constante mal recopiée fait échouer le test.
const INJOIGNABLE = 'Impossible de joindre le serveur.';
const ILLISIBLE = 'Réponse du serveur illisible : réessayez.';

// Raison du rejet d'une promesse ; échoue si elle se résout.
async function rejetDe(promesse: Promise<unknown>): Promise<unknown> {
  try {
    await promesse;
  } catch (erreur) {
    return erreur;
  }
  return assert.fail('la promesse devait être rejetée');
}

// Réponse dont le corps commence à arriver, puis s'interrompt sur `erreur` (connexion coupée en cours de transfert : le
// navigateur lève alors une TypeError, Node « terminated »).
function reponseCoupee(erreur: unknown, statut = 200) {
  return new Response(new ReadableStream({
    start(controleur) {
      controleur.enqueue(new TextEncoder().encode('{"factures":[{"id":'));
      controleur.error(erreur);
    },
  }), { status: statut, headers: { 'Content-Type': 'application/json' } });
}

// Réponse dont le corps reste en attente jusqu'à l'abandon du signal, puis s'interrompt sur sa raison : c'est ce que fait
// fetch quand l'appelant abandonne pendant la lecture du corps (« abort fetch » avec la raison du signal).
function reponseInterrompueParSignal(signal: AbortSignal) {
  return new Response(new ReadableStream({
    start(controleur) {
      controleur.enqueue(new TextEncoder().encode('%PDF-1.3\n'));
      signal.addEventListener('abort', () => controleur.error(signal.reason));
    },
  }), { status: 200, headers: { 'Content-Type': 'application/pdf' } });
}

const LECTURES = ['json', 'text', 'blob'] as const;
const lire = (res: Response, lecture: (typeof LECTURES)[number]) => res[lecture]() as Promise<unknown>;

test('les deux messages sont ceux du cadrage, au caractère près, et jamais le texte anglais du navigateur', () => {
  assert.equal(MESSAGE_SERVEUR_INJOIGNABLE, INJOIGNABLE);
  // N1 : ordre des mots de Comptabilite.tsx, et non « Réponse illisible du serveur : réessayez. » de la première version du
  // cadrage.
  assert.equal(MESSAGE_REPONSE_ILLISIBLE, ILLISIBLE);
  assert.equal(new ErreurReseau().message, INJOIGNABLE);
  assert.equal(new ErreurReponseIllisible().message, ILLISIBLE);
});

test('un échec de l’appel (serveur injoignable, connexion refusée) est rejeté en ErreurReseau au message français, l’erreur d’origine gardée en cause', async () => {
  // Textes des trois navigateurs pour un même échec réseau : Chromium, Firefox, Safari. Aucun ne doit atteindre l'écran.
  for (const texte of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed']) {
    const origine = new TypeError(texte);
    let appels = 0;
    const erreur = await rejetDe(appelerServeur(() => { appels += 1; return Promise.reject(origine); }));
    assert.ok(erreur instanceof ErreurReseau, `${texte} : ErreurReseau attendue`);
    assert.ok(erreur instanceof Error);
    assert.equal(erreur.message, INJOIGNABLE);
    assert.equal(erreur.name, 'ErreurReseau');
    // N4 : `super(message, { cause })` ; l'erreur d'origine est la même, et non une copie de son texte.
    assert.equal(erreur.cause, origine);
    assert.ok(!erreur.message.includes(texte));
    // Un seul appel : l'échec est relevé, jamais retenté en douce (l'avoir partiel et l'envoi par Microsoft 365 traitent le
    // rejet comme une issue inconnue).
    assert.equal(appels, 1);
  }
  // Un signal fourni mais non abandonné ne change rien : l'échec reste une ErreurReseau.
  const origine = new TypeError('Failed to fetch');
  const erreur = await rejetDe(appelerServeur(() => Promise.reject(origine), new AbortController().signal));
  assert.ok(erreur instanceof ErreurReseau);
  assert.equal((erreur as ErreurReseau).cause, origine);
  // Une erreur levée avant même la promesse (appel qui lève aussitôt) est traitée de même.
  const immediate = new TypeError('Failed to fetch');
  const erreurImmediate = await rejetDe(appelerServeur(() => { throw immediate; }));
  assert.ok(erreurImmediate instanceof ErreurReseau);
  assert.equal((erreurImmediate as ErreurReseau).cause, immediate);
});

test('un abandon volontaire de l’appel est relevé tel quel : AbortError, TimeoutError, raison propre d’un signal abandonné', async () => {
  // N6 : l'appelant qui abandonne doit reconnaître son abandon ; une ErreurReseau le ferait passer pour un serveur injoignable.
  const abandon = new DOMException('This operation was aborted', 'AbortError');
  assert.equal(await rejetDe(appelerServeur(() => Promise.reject(abandon))), abandon);
  const delai = new DOMException('The operation timed out.', 'TimeoutError');
  assert.equal(await rejetDe(appelerServeur(() => Promise.reject(delai))), delai);
  // Une erreur nommée AbortError sans être une DOMException (prothèse d'AbortController) est reconnue à son nom.
  const nommee = Object.assign(new Error('abandon'), { name: 'AbortError' });
  assert.equal(await rejetDe(appelerServeur(() => Promise.reject(nommee))), nommee);

  // Raison propre au signal (abort(raison)) : ni AbortError ni TimeoutError, reconnue parce que le signal est abandonné.
  const controleur = new AbortController();
  const raison = new Error('Dialogue fermé par l’utilisateur');
  controleur.abort(raison);
  const relevee = await rejetDe(appelerServeur(() => Promise.reject(raison), controleur.signal));
  assert.equal(relevee, raison);
  assert.ok(!(relevee instanceof ErreurReseau));
  // Signal abandonné : même une TypeError est relevée telle quelle.
  const typeErreur = new TypeError('Failed to fetch');
  assert.equal(await rejetDe(appelerServeur(() => Promise.reject(typeErreur), controleur.signal)), typeErreur);

  // Contre-épreuve : la même raison, sans signal abandonné, est un échec de l'appel. C'est donc bien l'état du signal qui la
  // fait relever telle quelle (lecture écartée : « toute erreur qui n'est pas une TypeError est relevée telle quelle »).
  const sansSignal = await rejetDe(appelerServeur(() => Promise.reject(raison)));
  assert.ok(sansSignal instanceof ErreurReseau);
  assert.equal((sansSignal as ErreurReseau).cause, raison);
});

test('une réponse reçue est rendue telle quelle, refus HTTP compris : seul l’échec de l’appel devient une erreur', async () => {
  // Un refus (4xx, 5xx, 401 compris, dont api.ts garde la déconnexion) reste une réponse que l'écran lit : il n'est ni levé,
  // ni remplacé par une réponse fabriquée.
  for (const [statut, corps] of [[200, { id: 'f1' }], [401, { error: 'Session expirée' }], [409, { error: 'Facture déjà émise.' }], [500, { error: 'Erreur serveur.' }]] as const) {
    const recue = new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    const rendue = await appelerServeur(() => Promise.resolve(recue));
    assert.equal(rendue, recue, `${statut} : même objet Response`);
    assert.equal(rendue.status, statut);
    assert.equal(rendue.ok, statut === 200);
    assert.deepEqual(await rendue.json(), corps);
  }
  // Réponse sans corps (204) : rendue, sans erreur.
  const vide = await appelerServeur(() => Promise.resolve(new Response(null, { status: 204 })));
  assert.equal(vide.status, 204);
});

test('json() d’un corps illisible lève une ErreurReponseIllisible au message français, l’erreur d’origine en cause ; un corps JSON se lit', async () => {
  const illisibles: Array<[string, Response]> = [
    ['page HTML d’un proxy (502)', new Response('<html><body>502 Bad Gateway</body></html>', { status: 502, headers: { 'Content-Type': 'text/html' } })],
    ['texte brut (502)', new Response('Bad Gateway', { status: 502, headers: { 'Content-Type': 'text/plain' } })],
    ['corps vide (200)', new Response('', { status: 200 })],
  ];
  for (const [cas, recue] of illisibles) {
    const res = await appelerServeur(() => Promise.resolve(recue));
    const erreur = await rejetDe(res.json());
    assert.ok(erreur instanceof ErreurReponseIllisible, `${cas} : ErreurReponseIllisible attendue`);
    assert.ok(!(erreur instanceof ErreurReseau), `${cas} : la réponse est arrivée, le serveur n’est pas « injoignable »`);
    assert.equal(erreur.message, ILLISIBLE);
    assert.equal(erreur.name, 'ErreurReponseIllisible');
    assert.ok(erreur.cause instanceof SyntaxError, `${cas} : SyntaxError d’origine gardée`);
  }
  // Un corps JSON se lit tel quel, quel qu'il soit (objet, tableau, null) : l'enveloppe ne change pas une lecture réussie.
  for (const valeur of [{ factures: [], total: 0 }, [1, 2], null]) {
    const res = await appelerServeur(() => Promise.resolve(new Response(JSON.stringify(valeur))));
    assert.deepEqual(await res.json(), valeur);
  }
});

test('une lecture déjà gardée (`.catch(() => ({}))`) est inchangée : elle rend son objet de repli, sans message', async () => {
  // Conduite de l'avoir partiel (Factures.tsx, envoyerDemandeAvoir ; #251, #663, lot X) : un refus au corps illisible y donne
  // `{}`, puis l'issue inconnue. L'enveloppe ne doit ni lever à travers le `.catch` ni changer la valeur de repli.
  const passerelle = await appelerServeur(() => Promise.resolve(new Response('<html><body>502 Bad Gateway</body></html>', { status: 502 })));
  assert.deepEqual(await passerelle.json().catch(() => ({})), {});
  const vide = await appelerServeur(() => Promise.resolve(new Response('', { status: 502 })));
  assert.equal(await vide.json().catch(() => null), null);
  const lisible = await appelerServeur(() => Promise.resolve(new Response(JSON.stringify({ error: 'Plafond dépassé.' }), { status: 409 })));
  assert.deepEqual(await lisible.json().catch(() => ({})), { error: 'Plafond dépassé.' });
});

test('json(), text() et blob() d’un corps coupé en cours de transfert lèvent l’ErreurReponseIllisible ; un corps entier se lit', async () => {
  // N5 : la connexion peut tomber après les en-têtes, pendant le transfert d'un PDF ou d'un export (#307) : `blob()` et
  // `text()` sont enveloppés comme `json()`.
  for (const lecture of LECTURES) {
    const coupure = new TypeError('terminated');
    const res = await appelerServeur(() => Promise.resolve(reponseCoupee(coupure)));
    const erreur = await rejetDe(lire(res, lecture));
    assert.ok(erreur instanceof ErreurReponseIllisible, `${lecture}() : ErreurReponseIllisible attendue`);
    assert.equal(erreur.message, ILLISIBLE);
    assert.equal(erreur.cause, coupure, `${lecture}() : coupure d’origine gardée`);
  }
  // Corps entier : le texte et le fichier arrivent tels quels (octets, type), sans passer par l'erreur. Le fichier garde
  // ses octets, BOM d'un export CSV compris (text(), lui, le retire, comme le navigateur).
  const csv = 'JournalCode;EcritureDate;PieceRef\nVE;20261130;F-2026-0001\n';
  const texte = await appelerServeur(() => Promise.resolve(new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8' } })));
  assert.equal(await texte.text(), csv);
  const octets = new Uint8Array([0xef, 0xbb, 0xbf, 0x25, 0x50, 0x44, 0x46, 0x2d, 0xff, 0xfe, 0x00]);
  const fichier = await appelerServeur(() => Promise.resolve(new Response(octets, { headers: { 'Content-Type': 'application/pdf' } })));
  const blob = await fichier.blob();
  assert.equal(blob.type, 'application/pdf');
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), octets);
});

test('un abandon pendant la lecture du corps est relevé tel quel, comme un abandon de l’appel', async () => {
  for (const lecture of LECTURES) {
    // AbortError ou TimeoutError levée par le flux (signal non transmis à l'enveloppe) : reconnue à son nom.
    for (const nom of ['AbortError', 'TimeoutError']) {
      const abandon = new DOMException(`abandon pendant ${lecture}()`, nom);
      const res = await appelerServeur(() => Promise.resolve(reponseCoupee(abandon)));
      assert.equal(await rejetDe(lire(res, lecture)), abandon, `${lecture}() : ${nom} relevée telle quelle`);
    }
    // Raison propre au signal, abandonné pendant la lecture : reconnue parce que le signal transmis est abandonné.
    const controleur = new AbortController();
    const raison = new Error('Écran quitté pendant le téléchargement');
    const res = await appelerServeur(() => Promise.resolve(reponseInterrompueParSignal(controleur.signal)), controleur.signal);
    const rejetEnAttente = rejetDe(lire(res, lecture));
    controleur.abort(raison);
    assert.equal(await rejetEnAttente, raison, `${lecture}() : raison du signal relevée telle quelle`);
    // Contre-épreuve : la même raison, signal non abandonné, est une réponse illisible.
    const sansAbandon = await appelerServeur(() => Promise.resolve(reponseCoupee(raison)), new AbortController().signal);
    const erreur = await rejetDe(lire(sansAbandon, lecture));
    assert.ok(erreur instanceof ErreurReponseIllisible, `${lecture}() : sans abandon, ErreurReponseIllisible`);
    assert.equal((erreur as ErreurReponseIllisible).cause, raison);
  }
});

test('l’enveloppe ne touche que la réponse rendue : le prototype de Response reste intact', async () => {
  const avant = LECTURES.map((lecture) => Response.prototype[lecture]);
  const recue = new Response('<html></html>');
  const enveloppee = envelopperReponse(recue);
  assert.equal(enveloppee, recue, 'même objet Response, enveloppé en place');
  for (const lecture of LECTURES) assert.ok(Object.hasOwn(enveloppee, lecture), `${lecture}() redéfinie sur la réponse elle-même`);
  assert.deepEqual(LECTURES.map((lecture) => Response.prototype[lecture]), avant);
  // Une autre réponse, non enveloppée, garde l'erreur native : le correctif ne déborde pas sur un fetch direct
  // (PlanningPublic.tsx, N14).
  const autre = await rejetDe(new Response('<html></html>').json());
  assert.ok(autre instanceof SyntaxError);
  assert.ok(!(autre instanceof ErreurReponseIllisible));
});

// Corps de refus possibles : celui d'un refus métier (objet au champ `error`), et ceux qu'un proxy, une passerelle ou une
// coupure renvoient à la place (amendement C2 : « toute lecture d'un corps dans une branche `!res.ok` ou `else` est gardée »).
const corpsNonObjets: Array<[string, () => Response]> = [
  ['corps vide', () => new Response('', { status: 502 })],
  ['page HTML d’un proxy', () => new Response('<html><body>502 Bad Gateway</body></html>', { status: 502, headers: { 'Content-Type': 'text/html' } })],
  ['texte brut', () => new Response('Bad Gateway', { status: 502, headers: { 'Content-Type': 'text/plain' } })],
  ['tableau JSON', () => new Response('[{"error":"Refus dans un tableau"}]', { status: 400 })],
  ['null JSON', () => new Response('null', { status: 400 })],
  ['texte JSON', () => new Response('"Refus en texte"', { status: 400 })],
  ['nombre JSON', () => new Response('42', { status: 400 })],
  ['corps coupé en cours de transfert', () => reponseCoupee(new TypeError('terminated'), 409)],
];

test('corpsRefus rend l’objet JSON du refus, ou un objet vide pour un corps vide, illisible, coupé ou qui n’est pas un objet, sans jamais lever', async () => {
  for (const [cas, fabriquer] of corpsNonObjets) {
    // Réponse brute, et réponse rendue par appelerServeur (dont json() lève l'ErreurReponseIllisible) : même résultat.
    assert.deepEqual(await corpsRefus(fabriquer()), {}, `${cas}, réponse brute`);
    const res = await appelerServeur(() => Promise.resolve(fabriquer()));
    assert.deepEqual(await corpsRefus(res), {}, `${cas}, réponse enveloppée`);
  }
  // Objet : rendu avec tous ses champs, pour une branche qui lit autre chose que `error`.
  const refus = { error: 'Ce chantier est déjà clôturé.', code: 'DEJA_CLOTURE', details: { statut: 'TERMINE' } };
  const res = await appelerServeur(() => Promise.resolve(new Response(JSON.stringify(refus), { status: 403 })));
  assert.deepEqual(await corpsRefus(res), refus);
  assert.deepEqual(await corpsRefus(new Response('{}', { status: 400 })), {});
});

test('messageRefus rend le champ `error` s’il est un texte non vide, sinon le message par défaut de l’écran, jamais un message réseau', async () => {
  const defaut = 'Erreur lors de la clôture du chantier.';
  const verifier = async (cas: string, fabriquer: () => Response, attendu: string) => {
    assert.equal(await messageRefus(fabriquer(), defaut), attendu, `${cas}, réponse brute`);
    const res = await appelerServeur(() => Promise.resolve(fabriquer()));
    const message = await messageRefus(res, defaut);
    assert.equal(message, attendu, `${cas}, réponse enveloppée`);
    // Avant le lot, un refus non JSON lu sans garde tombait dans le `catch` de l'écran : « Impossible de joindre le serveur. »,
    // trompeur (constat du cadrage). Ni ce message, ni celui de la réponse illisible : le message par défaut de l'écran.
    if (attendu === defaut) assert.ok(message !== INJOIGNABLE && message !== ILLISIBLE);
  };
  for (const [cas, fabriquer] of corpsNonObjets) await verifier(cas, fabriquer, defaut);
  const json = (corps: unknown, statut = 400) => () => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
  await verifier('`error` vide', json({ error: '' }), defaut);
  await verifier('`error` fait d’espaces', json({ error: '   ' }), defaut);
  await verifier('`error` absent', json({}), defaut);
  await verifier('`message` au lieu d’`error`', json({ message: 'Refus sous un autre nom' }), defaut);
  await verifier('`error` null', json({ error: null }), defaut);
  await verifier('`error` nombre', json({ error: 42 }), defaut);
  await verifier('`error` objet', json({ error: { code: 'DEJA_CLOTURE' } }), defaut);
  // `error` présent : le message du serveur, tel quel.
  await verifier('`error` présent (403)', json({ error: 'Ce chantier est déjà clôturé.' }, 403), 'Ce chantier est déjà clôturé.');
  await verifier('`error` présent (502 JSON)', json({ error: 'Service de génération indisponible.' }, 502), 'Service de génération indisponible.');
  // Chaque écran garde son propre message par défaut.
  assert.equal(await messageRefus(new Response('', { status: 502 }), 'Suppression impossible.'), 'Suppression impossible.');
});
