import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Lot « Couleurs paramétrables de l'interface » (cadrage v2 du 18-12-2026 ; réponse de Nelson du 13-12-2026, mot pour mot :
// « Charte graphique : possibilité de parametrer les couleurs de maniere basique. », lecture retenue : « un réglage simple des
// couleurs principales de l'interface, par la société, journalisé ; la charte par défaut reste celle d'Iris »). Côté client
// (client/src/lib/couleursInterface.ts, cadrage, périmètre 4 et « Interfaces du code ») :
//  - trois réglages appliqués sur trois jetons CSS de <html> (`setProperty`, ou `removeProperty` quand le réglage est vide :
//    la couleur d'Iris de :root reprend) ;
//  - survol du bouton principal (#299) : jeton `--color-accent-survol`, #1d4ed8 par défaut (index.css), et
//    `color-mix(in srgb, ACCENT 85%, black)` quand une couleur d'accent est réglée (choix par défaut, à confirmer) ;
//  - cache local des trois couleurs, comme le nom de la société (lib/cacheSociete.ts), appliqué au démarrage seulement si une
//    session est ouverte, effacé à chaque fin de session (effacerCacheSociete), couleurs d'Iris rétablies ;
//  - la même fonction pure de contraste que le serveur, pour avertir avant l'envoi (mêmes bornes, mêmes messages : comparés
//    ici au module du serveur, importé tel quel, comme la liste des pays dans identiteClient.test.ts).
//
// Le module touche `localStorage` et `document.documentElement.style`, absents sous tsx --test : ils sont simulés ici, avant son
// import. Un objet de style simulé note chaque propriété posée ; la valeur « effective » d'un jeton est la sienne, ou celle de
// :root (couleurs d'Iris) quand elle est retirée.

class StyleSimule {
  valeurs = new Map<string, string>();
  setProperty(nom: string, valeur: string | null) {
    if (valeur === null || valeur === '') this.valeurs.delete(nom);
    else this.valeurs.set(nom, String(valeur));
  }
  removeProperty(nom: string) {
    const avant = this.valeurs.get(nom) ?? '';
    this.valeurs.delete(nom);
    return avant;
  }
  getPropertyValue(nom: string) { return this.valeurs.get(nom) ?? ''; }
}

class StockageSimule {
  valeurs = new Map<string, string>();
  get length() { return this.valeurs.size; }
  key(rang: number) { return [...this.valeurs.keys()][rang] ?? null; }
  getItem(cle: string) { return this.valeurs.has(cle) ? this.valeurs.get(cle)! : null; }
  setItem(cle: string, valeur: string) { this.valeurs.set(cle, String(valeur)); }
  removeItem(cle: string) { this.valeurs.delete(cle); }
  clear() { this.valeurs.clear(); }
}

const stockage = new StockageSimule();
const styleDuDocument = new StyleSimule();
Object.defineProperty(globalThis, 'localStorage', { value: stockage, configurable: true, writable: true });
Object.defineProperty(globalThis, 'document', { value: { documentElement: { style: styleDuDocument } }, configurable: true, writable: true });

// Valeurs de :root (client/src/index.css) : couleurs d'Iris et survol par défaut (#299 : blue-700, palette d'Iris).
const JETONS = { couleurInterfaceFoncee: '--color-primary-dark', couleurInterfacePrincipale: '--color-primary', couleurInterfaceAccent: '--color-accent' } as const;
const SURVOL = '--color-accent-survol';
const DEFAUTS: Record<string, string> = { '--color-primary-dark': '#172554', '--color-primary': '#1e3a8a', '--color-accent': '#2563eb', [SURVOL]: '#1d4ed8' };
const effectif = (style: StyleSimule, jeton: string) => style.valeurs.get(jeton) ?? DEFAUTS[jeton];
const effectifs = (style: StyleSimule) => Object.fromEntries(Object.keys(DEFAUTS).map((jeton) => [jeton, effectif(style, jeton)]));

const CHAMPS = ['couleurInterfaceFoncee', 'couleurInterfacePrincipale', 'couleurInterfaceAccent'] as const;
type Champ = typeof CHAMPS[number];
type Couleurs = Record<Champ, string | null>;
const LIBELLES: Record<Champ, string> = {
  couleurInterfaceFoncee: 'Couleur foncée de l’interface',
  couleurInterfacePrincipale: 'Couleur principale de l’interface',
  couleurInterfaceAccent: 'Couleur d’accent de l’interface',
};
const BLANC = 'le blanc';
const GRIS = 'le fond gris des boutons secondaires';
const refusContraste = (champ: Champ, rapport: string, fond: string) => `${LIBELLES[champ]} trop claire : contraste de ${rapport}:1 avec ${fond}, il faut au moins 4,5:1.`;
const refusFormat = (champ: Champ) => `${LIBELLES[champ]} invalide : choisissez une couleur au format #rrggbb.`;
const VIDES: Couleurs = { couleurInterfaceFoncee: null, couleurInterfacePrincipale: null, couleurInterfaceAccent: null };
const REGLEES: Couleurs = { couleurInterfaceFoncee: '#14532d', couleurInterfacePrincipale: '#7c2d12', couleurInterfaceAccent: '#0077d7' };

// Témoin WCAG 2.x indépendant du code (luminance relative sRGB) et arrondi du message (cadrage : `Math.floor(r × 100 + 1e-9) /
// 100`, deux décimales, virgule).
const canal = (octet: number) => { const c = octet / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
};
const temoin = (a: string, b: string) => { const [claire, foncee] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (claire + 0.05) / (foncee + 0.05); };
const enMessage = (rapport: number) => (Math.floor(rapport * 100 + 1e-9) / 100).toFixed(2).replace('.', ',');

// Même jeu que server/tests/couleurs-interface.test.mjs, où chaque lecture écartée est commentée : bornes du cadrage (#767676 à
// 4,542225, #777777 à 4,478089 : « 4,47 », et non « 4,48 », l'arrondi au plus proche), seuil au plus près (#7c7290 à 4,500000643
// admise, #9a6c5a à 4,499999850 refusée : « 4,49 » ; écarte un rapport arrondi avant d'être comparé), pondérations des canaux
// (#0077d7 admise, #678704 refusée), deux décimales même rondes (#ffffff : « 1,00 »), arrondi vers le bas (#f59e0b : « 2,14 »,
// et non 2,15) ; couleur foncée contre #dde1e4 seul (point tranché par Claude Code le 18-12-2026 ; #767676 : « 3,45 », #646464 :
// « 4,49 » refusées ; #636363 et #1b52f3 admises ; les couleurs refusées avec le blanc le sont comme foncées au message du fond
// gris et à leur rapport avec lui, ce qui écarte un contrôle du blanc fait d'abord).
const ADMISES_BLANC = ['#767676', '#7c7290', '#0077d7'];
const REFUSEES_BLANC: [string, string][] = [['#777777', '4,47'], ['#9a6c5a', '4,49'], ['#678704', '4,16'], ['#f59e0b', '2,14'], ['#ffff00', '1,07'], ['#ffffff', '1,00']];
const REFUSEES_GRIS: [string, string][] = [['#767676', '3,45'], ['#646464', '4,49']];
const REFUSEES_BLANC_EN_FONCEE: [string, string][] = [['#777777', '3,40'], ['#9a6c5a', '3,42'], ['#678704', '3,16'], ['#f59e0b', '1,63'], ['#ffff00', '1,22'], ['#ffffff', '1,31']];
const ADMISES_FONCEE = ['#636363', '#1b52f3', '#172554'];
const FORMES_REFUSEES: unknown[] = ['1d4ed8', '#1d4', '#1d4ed', '#1d4ed80', '#1d4eg8', '##1d4ed8', 'bleu', 'blue', 'rgb(29, 78, 216)', 0, 1234567, true, false, {}, [], ['#1d4ed8']];

type Module = typeof import('../src/lib/couleursInterface.ts');
let m: Module;
let effacerCacheSociete: () => void;
let CACHE_NOM_SOCIETE: string;

before(async () => {
  m = await import('../src/lib/couleursInterface.ts');
  ({ effacerCacheSociete, CACHE_NOM_SOCIETE } = await import('../src/lib/cacheSociete.ts'));
});

beforeEach(() => {
  stockage.clear();
  styleDuDocument.valeurs.clear();
});

test('constantes du cadrage : trois champs, couleurs d’Iris, jetons CSS, jeton du survol, clé du cache et libellés', () => {
  assert.deepEqual([...m.CHAMPS_COULEURS_INTERFACE], [...CHAMPS]);
  assert.deepEqual({ ...m.COULEURS_IRIS }, { couleurInterfaceFoncee: '#172554', couleurInterfacePrincipale: '#1e3a8a', couleurInterfaceAccent: '#2563eb' });
  assert.deepEqual({ ...m.JETONS_COULEURS_INTERFACE }, JETONS);
  assert.equal(m.JETON_SURVOL_ACCENT, SURVOL);
  assert.equal(m.CACHE_COULEURS_INTERFACE, 'couleursInterface');
  assert.notEqual(m.CACHE_COULEURS_INTERFACE, CACHE_NOM_SOCIETE, 'deux clés distinctes');
  assert.deepEqual({ ...m.LIBELLES_COULEURS_INTERFACE }, LIBELLES);
});

// Écarte une formule sans le +0,05, des arguments pris dans l'ordre (rapport inférieur à 1) et toute autre pondération.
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
  // Couleurs d'Iris (cadrage : « 14,70 ; 10,36 ; 5,17 avec le blanc ; #172554 à 11,17 avec #dde1e4 », valeurs approchées).
  for (const [a, b, attendu] of [['#172554', '#ffffff', 14.694795], ['#1e3a8a', '#ffffff', 10.357982], ['#2563eb', '#ffffff', 5.168556], ['#172554', '#dde1e4', 11.171405]] as const) {
    assert.ok(Math.abs(m.rapportContraste(a, b) - attendu) < 5e-7, `${a} / ${b} : ${m.rapportContraste(a, b)}`);
  }
});

test('refusCouleurInterface : message exact du serveur, rapport arrondi vers le bas à deux décimales et à la virgule ; null pour une couleur admise', () => {
  for (const [couleur, rapport] of REFUSEES_BLANC) {
    assert.equal(enMessage(temoin(couleur, '#ffffff')), rapport, `témoin ${couleur}`);
    for (const champ of ['couleurInterfacePrincipale', 'couleurInterfaceAccent'] as const) {
      assert.equal(m.refusCouleurInterface(champ, couleur), refusContraste(champ, rapport, BLANC), `${champ} ${couleur}`);
    }
  }
  for (const [couleur, rapport] of REFUSEES_BLANC_EN_FONCEE) {
    assert.equal(enMessage(temoin(couleur, '#dde1e4')), rapport, `témoin ${couleur} sur #dde1e4`);
    assert.equal(m.refusCouleurInterface('couleurInterfaceFoncee', couleur), refusContraste('couleurInterfaceFoncee', rapport, GRIS), `foncée ${couleur}`);
  }
  for (const [couleur, rapport] of REFUSEES_GRIS) {
    assert.equal(enMessage(temoin(couleur, '#dde1e4')), rapport, `témoin ${couleur}`);
    assert.equal(m.refusCouleurInterface('couleurInterfaceFoncee', couleur), refusContraste('couleurInterfaceFoncee', rapport, GRIS), couleur);
  }
  for (const couleur of ADMISES_BLANC) {
    assert.equal(m.refusCouleurInterface('couleurInterfacePrincipale', couleur), null, `principale ${couleur}`);
    assert.equal(m.refusCouleurInterface('couleurInterfaceAccent', couleur), null, `accent ${couleur}`);
  }
  for (const couleur of ADMISES_FONCEE) assert.equal(m.refusCouleurInterface('couleurInterfaceFoncee', couleur), null, `foncée ${couleur}`);
  for (const champ of CHAMPS) assert.equal(m.refusCouleurInterface(champ, m.COULEURS_IRIS[champ]), null, `${champ} : couleur d’Iris`);
});

// « undefined = invalide ; '' et null → null ; minuscules ». Écarte une lecture CSS large (#rgb, noms, rgb()), une conversion
// d'un nombre ou d'un tableau, et une valeur gardée en majuscules (refusée par la contrainte de la base).
test('normaliserCouleurInterface : #rrggbb rangée en minuscules, vide à null, toute autre forme invalide (undefined)', () => {
  assert.equal(m.normaliserCouleurInterface('#0077D7'), '#0077d7');
  assert.equal(m.normaliserCouleurInterface('#ABCDEF'), '#abcdef');
  assert.equal(m.normaliserCouleurInterface('#0077d7'), '#0077d7');
  assert.equal(m.normaliserCouleurInterface(''), null);
  assert.equal(m.normaliserCouleurInterface(null), null);
  for (const forme of FORMES_REFUSEES) assert.equal(m.normaliserCouleurInterface(forme as string), undefined, JSON.stringify(forme));
});

// « NULL → removeProperty ; accent réglé → survol color-mix(in srgb, ACCENT 85%, black), sinon survol retiré ». Écarte : une
// couleur vide posée telle quelle (« null » ou chaîne vide : le jeton perdrait sa valeur au lieu de revenir à celle d'Iris) ; une
// couleur d'Iris écrite en ligne (elle masquerait une correction de :root) ; un survol resté sur l'accent précédent après le
// retour à la couleur d'Iris ; un survol plus clair que l'accent (mélange au blanc) ou dans une autre proportion.
test('appliquerCouleursInterface pose chaque couleur réglée sur son jeton et retire celles qui sont vides ; le survol suit l’accent', () => {
  const style = new StyleSimule();
  m.appliquerCouleursInterface(style, REGLEES);
  assert.deepEqual(Object.fromEntries(style.valeurs), {
    '--color-primary-dark': '#14532d', '--color-primary': '#7c2d12', '--color-accent': '#0077d7',
    [SURVOL]: 'color-mix(in srgb, #0077d7 85%, black)',
  });
  // Accent seul retiré : son jeton et le survol reviennent aux valeurs d'Iris, les deux autres restent.
  m.appliquerCouleursInterface(style, { ...REGLEES, couleurInterfaceAccent: null });
  assert.deepEqual(Object.fromEntries(style.valeurs), { '--color-primary-dark': '#14532d', '--color-primary': '#7c2d12' });
  assert.deepEqual([effectif(style, '--color-accent'), effectif(style, SURVOL)], ['#2563eb', '#1d4ed8']);
  // Accent seul réglé.
  m.appliquerCouleursInterface(style, { ...VIDES, couleurInterfaceAccent: '#047857' });
  assert.deepEqual(Object.fromEntries(style.valeurs), { '--color-accent': '#047857', [SURVOL]: 'color-mix(in srgb, #047857 85%, black)' });
  // Tout vide : aucune propriété en ligne, les couleurs d'Iris et le survol par défaut.
  m.appliquerCouleursInterface(style, VIDES);
  assert.equal(style.valeurs.size, 0, JSON.stringify(Object.fromEntries(style.valeurs)));
  assert.deepEqual(effectifs(style), DEFAUTS);
});

test('retablirCouleursIris rend les couleurs d’Iris et le survol par défaut, sur le style donné ou, sans argument, sur celui du document', () => {
  const style = new StyleSimule();
  m.appliquerCouleursInterface(style, REGLEES);
  m.retablirCouleursIris(style);
  assert.deepEqual(effectifs(style), DEFAUTS);
  m.appliquerCouleursInterface(styleDuDocument, REGLEES);
  assert.equal(effectif(styleDuDocument, '--color-accent'), '#0077d7');
  m.retablirCouleursIris();
  assert.deepEqual(effectifs(styleDuDocument), DEFAUTS);
});

// « cache local des trois couleurs, comme le nom (lib/cacheSociete.ts), appliqué au démarrage (main.tsx) seulement si une
// session est ouverte ». Écarte : des couleurs d'une session close appliquées à un visiteur sans session (page de connexion d'un
// autre compte ou d'une autre société sur le même poste) ; un cache relu sous une autre clé ; un cache illisible qui ferait
// échouer le démarrage (le cache est facultatif, comme celui du nom).
test('cache des couleurs : relu tel que mémorisé, appliqué au démarrage seulement si une session est ouverte', () => {
  m.memoriserCouleursInterface(REGLEES);
  assert.ok(stockage.getItem('couleursInterface'), 'mémorisé sous la clé « couleursInterface »');
  assert.deepEqual({ ...m.lireCouleursEnCache() }, REGLEES);
  // Sans session : rien n'est appliqué.
  const sansSession = new StyleSimule();
  m.appliquerCouleursEnCache(sansSession);
  assert.equal(sansSession.valeurs.size, 0, JSON.stringify(Object.fromEntries(sansSession.valeurs)));
  assert.deepEqual(effectifs(sansSession), DEFAUTS);
  // Session ouverte : les couleurs du cache, survol compris.
  stockage.setItem('token', 'jeton-de-session');
  const avecSession = new StyleSimule();
  m.appliquerCouleursEnCache(avecSession);
  assert.deepEqual(effectifs(avecSession), {
    '--color-primary-dark': '#14532d', '--color-primary': '#7c2d12', '--color-accent': '#0077d7', [SURVOL]: 'color-mix(in srgb, #0077d7 85%, black)',
  });
  // Sans argument, sur le style du document.
  m.appliquerCouleursEnCache();
  assert.equal(effectif(styleDuDocument, '--color-accent'), '#0077d7');
  // Cache des réglages vides : rien en ligne.
  m.memoriserCouleursInterface(VIDES);
  const vide = new StyleSimule();
  m.appliquerCouleursEnCache(vide);
  assert.deepEqual(effectifs(vide), DEFAUTS);
});

test('cache des couleurs illisible ou stockage indisponible : le démarrage ne s’interrompt pas et garde les couleurs d’Iris', () => {
  stockage.setItem('token', 'jeton-de-session');
  stockage.setItem('couleursInterface', '{ pas du JSON');
  const style = new StyleSimule();
  assert.doesNotThrow(() => m.lireCouleursEnCache());
  assert.doesNotThrow(() => m.appliquerCouleursEnCache(style));
  assert.deepEqual(effectifs(style), DEFAUTS);
  // Stockage qui refuse toute lecture (navigation privée de certains navigateurs).
  const original = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem() { throw new Error('stockage indisponible'); }, setItem() { throw new Error('stockage indisponible'); }, removeItem() { throw new Error('stockage indisponible'); } },
    configurable: true, writable: true,
  });
  try {
    assert.doesNotThrow(() => m.appliquerCouleursEnCache(new StyleSimule()));
    assert.doesNotThrow(() => m.memoriserCouleursInterface(REGLEES));
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true, writable: true });
  }
});

// « effacé, couleurs d'Iris rétablies, à chaque fin de session (effacerCacheSociete) ». Écarte : un cache des couleurs survivant
// à la déconnexion (la session suivante démarrerait aux couleurs de la précédente) ; des couleurs restées en ligne sur <html>
// après la fin de session ; le nom de la société oublié par l'effacement.
test('fin de session : effacerCacheSociete efface le cache des couleurs et celui du nom, et rétablit les couleurs d’Iris', () => {
  stockage.setItem('token', 'jeton-de-session');
  m.memoriserCouleursInterface(REGLEES);
  stockage.setItem(CACHE_NOM_SOCIETE, 'TEST Société');
  m.appliquerCouleursEnCache();
  assert.equal(effectif(styleDuDocument, '--color-accent'), '#0077d7');
  effacerCacheSociete();
  assert.equal(stockage.getItem('couleursInterface'), null, 'cache des couleurs effacé');
  assert.equal(stockage.getItem(CACHE_NOM_SOCIETE), null, 'cache du nom effacé');
  assert.deepEqual(effectifs(styleDuDocument), DEFAUTS);
  // Une nouvelle session sur le même poste démarre aux couleurs d'Iris.
  const suivante = new StyleSimule();
  m.appliquerCouleursEnCache(suivante);
  assert.deepEqual(effectifs(suivante), DEFAUTS);
});

// Point tranché par Claude Code le 18-12-2026 : « l'écran n'envoie pas la fiche tant qu'une couleur est refusée (bouton actif, rien
// n'est envoyé, message en erreur de page aussi) ». refusCouleursInterface rend le premier refus des trois, dans l'ordre des champs
// (foncée, principale, accent), ou null. Écarte : un réglage vide ou une forme invalide pris pour un refus de contraste (un
// réglage vide est la couleur d'Iris, admise) ; une majuscule contrôlée sans être normalisée ; un ordre autre que celui des champs ;
// un contrôle qui ne verrait que l'accent.
test('refusCouleursInterface : premier refus des trois, dans l’ordre foncée, principale, accent ; null si toutes sont admises ou vides', () => {
  assert.equal(m.refusCouleursInterface(VIDES), null);
  assert.equal(m.refusCouleursInterface({}), null);
  assert.equal(m.refusCouleursInterface(REGLEES), null);
  assert.equal(m.refusCouleursInterface({ ...m.COULEURS_IRIS }), null);
  assert.equal(m.refusCouleursInterface({ ...VIDES, couleurInterfaceAccent: '#777777' }), refusContraste('couleurInterfaceAccent', '4,47', BLANC));
  assert.equal(m.refusCouleursInterface({ ...REGLEES, couleurInterfaceAccent: '#F59E0B' }), refusContraste('couleurInterfaceAccent', '2,14', BLANC));
  assert.equal(m.refusCouleursInterface({ ...REGLEES, couleurInterfacePrincipale: '#777777' }), refusContraste('couleurInterfacePrincipale', '4,47', BLANC));
  assert.equal(m.refusCouleursInterface({ ...REGLEES, couleurInterfaceFoncee: '#767676' }), refusContraste('couleurInterfaceFoncee', '3,45', GRIS));
  // Plusieurs refus : le premier dans l'ordre des champs.
  assert.equal(m.refusCouleursInterface({ couleurInterfaceFoncee: '#767676', couleurInterfacePrincipale: '#777777', couleurInterfaceAccent: '#ffff00' }),
    refusContraste('couleurInterfaceFoncee', '3,45', GRIS));
  assert.equal(m.refusCouleursInterface({ couleurInterfaceFoncee: '#14532d', couleurInterfacePrincipale: '#777777', couleurInterfaceAccent: '#ffff00' }),
    refusContraste('couleurInterfacePrincipale', '4,47', BLANC));
  // #767676 admise comme principale et accent.
  assert.equal(m.refusCouleursInterface({ couleurInterfaceFoncee: null, couleurInterfacePrincipale: '#767676', couleurInterfaceAccent: '#767676' }), null);
});

// Cadrage, « Tests » : « Un test vérifie que client et serveur donnent les mêmes bornes et les mêmes messages (précédent : la
// liste des pays) ». Le module du serveur (server/src/domaines/administration/couleursInterface.ts) est importé tel quel. Écarte
// une copie de l'écran qui divergerait du serveur : autre seuil, autre fond, autre arrondi, autre libellé, autre lecture du
// format. Jeu : les 256 gris, les couleurs du jeu ci-dessus et 4 000 couleurs tirées par un générateur à graine fixe (même jeu à
// chaque passage).
test('client et serveur : mêmes champs, mêmes libellés, même rapport, mêmes bornes et mêmes messages, même lecture du format', async () => {
  const serveur = await import('../../server/src/domaines/administration/couleursInterface.ts');
  assert.deepEqual([...serveur.CHAMPS_COULEURS_INTERFACE], [...m.CHAMPS_COULEURS_INTERFACE]);
  assert.deepEqual({ ...serveur.LIBELLES_COULEURS_INTERFACE }, { ...m.LIBELLES_COULEURS_INTERFACE });
  let graine = 20261218;
  const tirage = () => { graine = (Math.imul(graine, 1103515245) + 12345) >>> 0; return graine; };
  const hex = (n: number) => `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
  const couleurs = [
    ...Array.from({ length: 256 }, (_, i) => hex(i * 0x010101)),
    ...ADMISES_BLANC, ...REFUSEES_BLANC.map(([c]) => c), ...REFUSEES_GRIS.map(([c]) => c), ...ADMISES_FONCEE, '#2563eb', '#1e3a8a', '#dde1e4',
    ...Array.from({ length: 4000 }, () => hex(tirage() >>> 4)),
  ];
  let refusees = 0;
  for (const couleur of couleurs) {
    assert.ok(Math.abs(serveur.rapportContraste(couleur, '#ffffff') - m.rapportContraste(couleur, '#ffffff')) < 1e-12, couleur);
    assert.ok(Math.abs(serveur.rapportContraste(couleur, '#dde1e4') - m.rapportContraste(couleur, '#dde1e4')) < 1e-12, couleur);
    for (const champ of CHAMPS) {
      const client = m.refusCouleurInterface(champ, couleur);
      assert.equal(serveur.refusCouleurInterface(champ, couleur), client, `${champ} ${couleur}`);
      if (client) refusees += 1;
    }
  }
  assert.ok(refusees > 1000 && refusees < couleurs.length * 3 - 1000, `jeu équilibré (${refusees} refus)`);
  // Lecture du format : une forme que l'écran juge invalide est refusée par le serveur au message de format ; une forme admise
  // est rangée par le serveur comme par l'écran, ou refusée au même message de contraste.
  for (const champ of CHAMPS) {
    for (const forme of [...FORMES_REFUSEES, '#0077D7', '#0077d7', '#FFFFFF', '#767676', '', null]) {
      const normalisee = m.normaliserCouleurInterface(forme as string);
      let rendu: unknown; let erreur: Error | undefined;
      try { rendu = serveur.couleursInterfacePayload({ [champ]: forme }); } catch (e) { erreur = e as Error; }
      if (normalisee === undefined) assert.equal(erreur?.message, refusFormat(champ), `${champ} ${JSON.stringify(forme)}`);
      else if (normalisee === null) assert.deepEqual({ ...(rendu as object) }, { [champ]: null }, `${champ} ${JSON.stringify(forme)}`);
      else {
        const refus = m.refusCouleurInterface(champ, normalisee);
        if (refus) assert.equal(erreur?.message, refus, `${champ} ${JSON.stringify(forme)}`);
        else assert.deepEqual({ ...(rendu as object) }, { [champ]: normalisee }, `${champ} ${JSON.stringify(forme)}`);
      }
    }
  }
});

// Audit des droits et de la sécurité de #950 (T1) : une valeur mal formée, venue d'un cache local altéré ou d'une réponse
// inattendue, n'est jamais posée sur <html> ; le jeton garde la couleur d'Iris. Écarte une application ou une relecture du cache
// sans le contrôle du format (#rrggbb, cadrage : « toute autre forme invalide »), qui laisserait poser une valeur CSS quelconque
// (url(), var(), déclaration ajoutée, ligne ajoutée : '#0077d7\nred' écarte aussi un contrôle ligne à ligne, drapeau m).
// Une réponse reçue est appliquée puis mémorisée (companyTimezone.tsx) : la valeur mal formée n'entre pas non plus dans le cache,
// ce qui écarte une mémorisation sans contrôle, que la relecture seule rattraperait.
test('une valeur mal formée, relue du cache ou reçue, n’est jamais posée sur <html> ni mémorisée : le jeton garde la couleur d’Iris', () => {
  const malformees: unknown[] = ['red', '#1d4', 'url(https://exemple.invalid/x)', '#0077d7; background: red', '#0077d7\nred', 'var(--x)', '  #0077d7', 42, {}, ['#0077d7']];
  for (const valeur of malformees) {
    const style = new StyleSimule();
    m.appliquerCouleursInterface(style, { couleurInterfaceFoncee: valeur, couleurInterfacePrincipale: valeur, couleurInterfaceAccent: valeur } as never);
    assert.equal(style.valeurs.size, 0, `${JSON.stringify(valeur)} : ${JSON.stringify(Object.fromEntries(style.valeurs))}`);
    assert.deepEqual(effectifs(style), DEFAUTS, JSON.stringify(valeur));
  }
  stockage.setItem('token', 'jeton-de-session');
  for (const valeur of malformees) {
    stockage.setItem('couleursInterface', JSON.stringify({ couleurInterfaceFoncee: valeur, couleurInterfacePrincipale: '#7c2d12', couleurInterfaceAccent: valeur }));
    assert.deepEqual({ ...m.lireCouleursEnCache() }, { couleurInterfaceFoncee: null, couleurInterfacePrincipale: '#7c2d12', couleurInterfaceAccent: null }, JSON.stringify(valeur));
    const style = new StyleSimule();
    m.appliquerCouleursEnCache(style);
    assert.deepEqual(Object.fromEntries(style.valeurs), { '--color-primary': '#7c2d12' }, JSON.stringify(valeur));
  }
  for (const valeur of malformees) {
    m.memoriserCouleursInterface({ couleurInterfaceFoncee: valeur, couleurInterfacePrincipale: '#7c2d12', couleurInterfaceAccent: valeur } as never);
    assert.deepEqual(JSON.parse(stockage.getItem('couleursInterface') ?? 'null'),
      { couleurInterfaceFoncee: null, couleurInterfacePrincipale: '#7c2d12', couleurInterfaceAccent: null }, `mémorisé : ${JSON.stringify(valeur)}`);
  }
});
