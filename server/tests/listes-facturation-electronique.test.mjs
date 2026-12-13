// Sous-lot FE-2b-1 (serveur) : listes officielles gardées dans le code (cadrage FE-2b v3 du 13-12-2026, § 4.4 « Listes
// officielles, gardées dans le code », « Test : il vérifie le fichier généré, sans réseau » ; § 4.2, paires catégorie ↔ code,
// N-2 ; N-3 de l'avis de l'expert-comptable du 13-12-2026 : les 18 codes VATEX-ES-* écartés, choix par défaut, à confirmer).
//
// Test unitaire, sans base ni réseau : il lit le module compilé (dist/, par aides/lignes-tva-zero.mjs, `chargerListes`) et, pour
// la provenance, l'en-tête du fichier généré (texte du fichier source : une propriété du texte, comme environnement.test.mjs).
// Le cadrage nomme le fichier et le script « par exemple » ; les noms d'exports sont ceux d'aides/lignes-tva-zero.mjs
// (NOMS_LISTES), à aligner en un seul endroit si le code en choisit d'autres.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import test, { before, describe } from 'node:test';
import { CATEGORIES_CAS, FICHIER_LISTES, PAIRES_AVIS, chargerListes } from './aides/lignes-tva-zero.mjs';

const trie = (liste) => [...liste].sort();
const sansDoublon = (liste) => new Set(liste).size === liste.length;

describe('FE-2b-1 : listes officielles de la facturation électronique, gardées dans le code avec leur provenance (cadrage FE-2b v3, § 4.4)', () => {
  let listes;
  let source;
  before(async () => {
    listes = await chargerListes();
    source = readFileSync(new URL(`../${FICHIER_LISTES}`, import.meta.url), 'utf8');
  });

  // § 4.4 : 2 162 codes d'unité (BR-CL-23, UN/ECE Rec. 20 et Rec. 21), forme ^[A-Z0-9]{2,3}$, triés, sans doublon ; témoins
  // C62, HUR et LS (et DAY, employé par les tests des lignes). Codes seuls, sans nom officiel (N2, N3 du contrôle).
  test('unités : 2 162 codes de deux ou trois caractères, triés, sans doublon, témoins C62, HUR, LS et DAY présents', () => {
    const { unites } = listes;
    assert.ok(Array.isArray(unites), 'liste des unités : un tableau');
    assert.equal(unites.length, 2162);
    const horsForme = unites.filter((code) => typeof code !== 'string' || !/^[A-Z0-9]{2,3}$/.test(code));
    assert.deepEqual(horsForme, [], 'forme ^[A-Z0-9]{2,3}$ (codes seuls, sans nom)');
    assert.deepEqual(unites, trie(unites), 'codes triés');
    assert.ok(sansDoublon(unites), 'sans doublon');
    for (const temoin of ['C62', 'HUR', 'LS', 'DAY']) assert.ok(unites.includes(temoin), `témoin ${temoin} absent`);
    // Lectures écartées : une liste en minuscules ou augmentée d'un code inventé.
    assert.ok(!unites.includes('c62') && !unites.includes('C621'));
  });

  // § 4.4 et N-3 : 88 codes de motif VATEX-EU-* et VATEX-FR-*, ceux de [A], sans aucun VATEX-ES-* ; 87 admis pour un cas,
  // VATEX-FR-CNWVAT (réservé aux avoirs) étant exclu ; triés, sans doublon ; témoin VATEX-EU-AE.
  test('motifs : 88 codes VATEX-EU-* et VATEX-FR-*, aucun VATEX-ES-* ; 87 pour un cas, sans VATEX-FR-CNWVAT ; triés, sans doublon', () => {
    const { vatex, vatexCas } = listes;
    assert.ok(Array.isArray(vatex) && Array.isArray(vatexCas));
    assert.equal(vatex.length, 88);
    assert.equal(vatexCas.length, 87);
    assert.deepEqual(vatex.filter((code) => typeof code !== 'string' || !/^VATEX-(EU|FR)-[A-Z0-9][A-Z0-9-]*$/.test(code)), [], 'seuls des codes VATEX-EU-* et VATEX-FR-*');
    assert.deepEqual(vatex.filter((code) => code.startsWith('VATEX-ES-')), [], 'aucun VATEX-ES-* (N-3)');
    for (const liste of [vatex, vatexCas]) {
      assert.deepEqual(liste, trie(liste), 'codes triés');
      assert.ok(sansDoublon(liste), 'sans doublon');
    }
    assert.ok(vatex.includes('VATEX-EU-AE'), 'témoin VATEX-EU-AE');
    assert.ok(vatex.includes('VATEX-FR-CNWVAT'), 'VATEX-FR-CNWVAT dans la liste des motifs');
    assert.deepEqual(vatexCas, vatex.filter((code) => code !== 'VATEX-FR-CNWVAT'), 'les 87 codes d’un cas : les 88 sans VATEX-FR-CNWVAT, et rien d’autre');
  });

  // § 4.4 (BR-FR-15) : catégories S, E, AE, K, G, O et Z ; S exclue d'un cas (taux non nul). Comparées comme ensembles : le
  // cadrage ne fixe pas d'ordre.
  test('catégories : S, E, AE, K, G, O et Z ; celles d’un cas, sans S', () => {
    const { categories, categoriesCas } = listes;
    assert.deepEqual(trie(categories), trie(['S', 'E', 'AE', 'K', 'G', 'O', 'Z']));
    assert.ok(sansDoublon(categories));
    assert.deepEqual(trie(categoriesCas), trie(CATEGORIES_CAS));
    assert.ok(!categoriesCas.includes('S'));
  });

  // § 4.2 et N-2 : paires catégorie ↔ code égales à la liste de l'avis (codes réservés à une catégorie) ; chaque code est un
  // motif admis pour un cas et chaque catégorie une catégorie de cas.
  test('paires code ↔ catégorie égales à celles de l’avis, et cohérentes avec les listes', () => {
    assert.deepEqual(listes.paires, PAIRES_AVIS);
    for (const [code, categorie] of Object.entries(listes.paires)) {
      assert.ok(listes.vatexCas.includes(code), `${code} : motif admis pour un cas`);
      assert.ok(listes.categoriesCas.includes(categorie), `${categorie} : catégorie d’un cas`);
    }
  });

  // § 4.4, « Provenance » : l'en-tête du fichier généré porte, pour chaque source, son adresse, son étiquette, son commit et son
  // empreinte ; [EN] : validation-1.3.17, commit 6e35e0ab…, fichier cii/schematron/codelist/EN16931-CII-codes.sch, sha256
  // e9c574ac… ; [A] : annexe A de XP Z12-012 V1.4, étiquette v1.4.0.04, commit 97ba0f3d… (absent du cadrage, fixé par Claude Code
  // le 13-12-2026), sha256 53c449b4…. Chaque commit est cité par l'adresse de sa source.
  test('en-tête du fichier généré : adresse, étiquette, commit et empreinte de chaque source', () => {
    const entete = source.slice(0, source.indexOf('export '));
    assert.ok(entete.length > 0, 'en-tête en commentaire avant les listes');
    for (const attendu of [
      'validation-1.3.17', '6e35e0ab8b09eb183f7d84b282e24ef95f9f5715', 'cii/schematron/codelist/EN16931-CII-codes.sch',
      'e9c574ac66e083822b14f7e948a2ce188a817ee05412a0c02f3471ae5cf23958',
      'XP Z12-012', 'v1.4.0.04', '97ba0f3d4ef2abed5780e9490d5c3a2be832ab1d', '53c449b4926ed30bc85be19498b66e87fb14fc620b7a1927bf67ed4e78d8c559',
    ]) assert.ok(entete.includes(attendu), `en-tête : « ${attendu} » absent\n${entete}`);
    const adresses = entete.match(/https:\/\/\S+/g) ?? [];
    const commits = [...new Set(entete.match(/\b[0-9a-f]{40}\b/g) ?? [])];
    assert.deepEqual(commits.sort(), ['6e35e0ab8b09eb183f7d84b282e24ef95f9f5715', '97ba0f3d4ef2abed5780e9490d5c3a2be832ab1d'], `un commit par source : ${commits.join(', ')}`);
    for (const commit of commits) assert.ok(adresses.some((a) => a.includes(commit)), `adresse citant le commit ${commit}`);
    assert.ok(adresses.some((a) => a.includes('EN16931-CII-codes.sch')), 'adresse du fichier [EN]');
    assert.ok(adresses.some((a) => a.includes('Z12-012') && a.includes('97ba0f3d4ef2abed5780e9490d5c3a2be832ab1d')), 'adresse de l’annexe [A], à son commit');
  });

  // § 4.4 : un script versionné produit le fichier, sans réseau dans la CI, et n'ajoute aucune dépendance npm. L'en-tête nomme
  // le script ; le test vérifie qu'il existe et qu'il n'importe que des modules de Node. Si une dépendance devenait nécessaire
  // (classeur [A] illisible sans elle), la PR le dit et l'auditeur-droits-securite l'examine (cadrage, § 4.4) : ce test change
  // alors avec elle.
  test('script de génération nommé dans l’en-tête, versionné, sans dépendance npm', () => {
    const nomme = source.match(/server\/scripts\/[\w.-]+\.mjs/);
    assert.ok(nomme, 'script nommé dans l’en-tête');
    const chemin = new URL(`../${nomme[0].slice('server/'.length)}`, import.meta.url);
    assert.ok(existsSync(chemin), `${nomme[0]} : absent du dépôt`);
    const script = readFileSync(chemin, 'utf8');
    const modules = [...script.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    const nonNode = modules.filter((m) => !(m.startsWith('node:') || builtinModules.includes(m) || m.startsWith('./') || m.startsWith('../')));
    assert.deepEqual(nonNode, [], `${nomme[0]} : modules hors de Node importés`);
  });
});
