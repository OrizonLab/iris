import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DELAI_REVOCATION_URL_MS, telechargerFichier } from '../src/lib/telechargement.ts';

// Lot 6 du tri des issues du 30-11-2026, #307 (cadrage, périmètre 6, et amendement N2) : l'URL de l'objet d'un fichier
// téléchargé (PDF, export comptable, export du journal) n'est plus révoquée aussitôt après le clic, ce qui peut annuler le
// téléchargement selon le navigateur, mais après un délai de 60 s (choix par défaut, à confirmer), sans révocation « à la
// prochaine demande ». `document` et `URL` sont remplacés par des bouchons qui notent chaque geste dans l'ordre ; la
// minuterie est injectée, ou simulée par l'horloge de node:test pour la minuterie par défaut.

type Lien = { href: string; download: string; click: () => void };
const globalDocument = globalThis as unknown as { document?: unknown };

function poserBouchons() {
  const gestes: string[] = [];
  const objets: unknown[] = [];
  let rang = 0;
  const documentAvant = globalDocument.document;
  const creerAvant = URL.createObjectURL;
  const revoquerAvant = URL.revokeObjectURL;
  globalDocument.document = {
    createElement(balise: string) {
      gestes.push(`élément ${balise}`);
      const lien: Lien = { href: '', download: '', click: () => { gestes.push(`clic ${lien.href} ${lien.download}`); } };
      return lien;
    },
  };
  URL.createObjectURL = (objet: Blob) => {
    objets.push(objet);
    rang += 1;
    const url = `blob:iris-test/${rang}`;
    gestes.push(`création ${url}`);
    return url;
  };
  URL.revokeObjectURL = (url: string) => { gestes.push(`révocation ${url}`); };
  return {
    gestes,
    objets,
    revocations: () => gestes.filter((geste) => geste.startsWith('révocation')),
    retirer() {
      if (documentAvant === undefined) delete globalDocument.document;
      else globalDocument.document = documentAvant;
      URL.createObjectURL = creerAvant;
      URL.revokeObjectURL = revoquerAvant;
    },
  };
}

// Minuterie injectée : note chaque demande (rappel, délai) sans l'exécuter.
function minuterieNotee() {
  const demandes: Array<{ rappel: () => void; ms: number }> = [];
  return { demandes, attendre: (rappel: () => void, ms: number) => { demandes.push({ rappel, ms }); } };
}

test('le délai de révocation de l’URL d’un fichier téléchargé est de 60 s (N2)', () => {
  assert.equal(DELAI_REVOCATION_URL_MS, 60_000);
});

test('le fichier se télécharge sous son nom ; son URL n’est pas révoquée au clic, mais confiée à la minuterie pour 60 s, puis révoquée une fois', () => {
  const bouchons = poserBouchons();
  try {
    const fichier = new Blob(['\uFEFFJournalCode;EcritureDate\n'], { type: 'text/csv' });
    const minuterie = minuterieNotee();
    telechargerFichier(fichier, 'export-ventes.csv', minuterie.attendre);
    // L'objet reçu du serveur est celui que l'URL désigne, et le lien porte cette URL et le nom au moment du clic.
    assert.equal(bouchons.objets.length, 1);
    assert.equal(bouchons.objets[0], fichier);
    assert.deepEqual(bouchons.gestes.filter((geste) => !geste.startsWith('création')), ['élément a', 'clic blob:iris-test/1 export-ventes.csv']);
    // #307 : rien n'est révoqué au clic (lecture écartée : révocation aussitôt après `click()`, comme avant le lot).
    assert.deepEqual(bouchons.revocations(), []);
    assert.equal(minuterie.demandes.length, 1);
    assert.equal(minuterie.demandes[0].ms, 60_000);
    // Le délai écoulé, l'URL du fichier, et elle seule, est révoquée, une fois.
    minuterie.demandes[0].rappel();
    assert.deepEqual(bouchons.revocations(), ['révocation blob:iris-test/1']);
    assert.equal(bouchons.gestes.at(-1), 'révocation blob:iris-test/1');
  } finally {
    bouchons.retirer();
  }
});

test('sans minuterie fournie, setTimeout révoque l’URL à 60 000 ms, et pas une milliseconde plus tôt', () => {
  const bouchons = poserBouchons();
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    telechargerFichier(new Blob(['%PDF-1.3'], { type: 'application/pdf' }), 'F-2026-0001.pdf');
    assert.deepEqual(bouchons.gestes.filter((geste) => geste.startsWith('clic')), ['clic blob:iris-test/1 F-2026-0001.pdf']);
    assert.deepEqual(bouchons.revocations(), []);
    mock.timers.tick(59_999);
    assert.deepEqual(bouchons.revocations(), [], 'pas encore révoquée à 59 999 ms');
    mock.timers.tick(1);
    assert.deepEqual(bouchons.revocations(), ['révocation blob:iris-test/1']);
  } finally {
    mock.timers.reset();
    bouchons.retirer();
  }
});

test('deux téléchargements successifs : le second ne révoque pas l’URL du premier, et chacun révoque la sienne à son délai', () => {
  const bouchons = poserBouchons();
  try {
    const minuterie = minuterieNotee();
    telechargerFichier(new Blob(['a']), 'journal-parametres-droits-30-11-2026.csv', minuterie.attendre);
    telechargerFichier(new Blob(['b']), 'D-2026-0001-v1.pdf', minuterie.attendre);
    // N2 : pas de révocation « à la prochaine demande » (lecture écartée par l'amendement).
    assert.deepEqual(bouchons.revocations(), []);
    assert.deepEqual(minuterie.demandes.map((demande) => demande.ms), [60_000, 60_000]);
    minuterie.demandes[1].rappel();
    assert.deepEqual(bouchons.revocations(), ['révocation blob:iris-test/2']);
    minuterie.demandes[0].rappel();
    assert.deepEqual(bouchons.revocations(), ['révocation blob:iris-test/2', 'révocation blob:iris-test/1']);
  } finally {
    bouchons.retirer();
  }
});
