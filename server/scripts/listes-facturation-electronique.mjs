// Listes officielles de la facturation électronique (lot FE-2b-1 ; cadrage FE-2b v3 du 13-12-2026, § 4.4) : produit
// src/commun/listesFacturationElectronique.ts depuis les deux sources de la norme, épinglées ci-dessous (SOURCES) par leur
// étiquette, leur commit et leur empreinte sha256. Les listes de la norme restent dans le code, avec leur version (fiche
// docs/FACTURATION-ELECTRONIQUE-CIBLE.md, § 4.4 ; règle permanente 1 : règles fiscales) ; codes seuls, sans nom officiel.
//
// Le script n'ouvre aucune connexion : il lit les deux fichiers passés en argument, refuse tout fichier dont l'empreinte
// n'est pas celle de SOURCES, puis relève les listes. Il n'emploie que des modules de Node (aucune dépendance npm) : le
// classeur de l'annexe A est un fichier ZIP de feuilles XML, lu par zlib.
//
// Téléchargement des sources (adresses épinglées au commit de leur étiquette) :
//   curl -fsSLo EN16931-CII-codes.sch '<adresse de SOURCES.en>'
//   curl -fsSLo annexe-A.xlsx '<adresse de SOURCES.annexeA>'
// Depuis server/ :
//   node scripts/listes-facturation-electronique.mjs <EN16931-CII-codes.sch> <annexe-A.xlsx>             (ré)écrit le fichier
//   node scripts/listes-facturation-electronique.mjs --verifier <EN16931-CII-codes.sch> <annexe-A.xlsx>  le compare
//
// Ce que le fichier produit contient, et d'où chaque liste vient :
//   - CODES_UNITE : BR-CL-23 de [EN] (UN/ECE Rec. 20 et Rec. 21) ; la liste « Unit of Measure » de [A] doit être identique ;
//   - CODES_VATEX : BR-CL-22 de [EN], restreinte aux codes de la liste « CEF VATEX » de [A]. Les codes de [EN] absents de [A]
//     doivent tous être des VATEX-ES-* : ils sont écartés (note N-3 de l'avis de l'expert-comptable du 13-12-2026, choix par
//     défaut, à confirmer) ;
//   - CATEGORIES_TVA : BR-FR-15 de [A] (codes de catégorie admis en France), chacun présent dans BR-CL-18 de [EN] ;
//   - PAIRES_VATEX_CATEGORIE : remarque « Only use with VAT category code … » de la liste VATEX de [A] (code réservé → sa
//     catégorie) ;
//   - CODES_VATEX_AVOIRS_SEULS : remarque « For domestic Credit Notes only in France » de la liste VATEX de [A] ;
//   - deux listes déduites des précédentes, pour un cas de TVA à 0 % (cadrage, § 4.2) : CATEGORIES_TVA_CAS, les catégories
//     moins S, qui exige un taux non nul (BR-S-5 de [EN]) ; CODES_VATEX_CAS, les codes moins ceux réservés aux avoirs (un
//     cas se choisit sur une facture ; avis de l'expert-comptable du 13-12-2026).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

export const SOURCES = {
  en: {
    nom: '[EN] artefacts de validation EN 16931, fichier cii/schematron/codelist/EN16931-CII-codes.sch',
    depot: 'ConnectingEurope/eInvoicing-EN16931',
    etiquette: 'validation-1.3.17',
    commit: '6e35e0ab8b09eb183f7d84b282e24ef95f9f5715',
    adresse: 'https://raw.githubusercontent.com/ConnectingEurope/eInvoicing-EN16931/6e35e0ab8b09eb183f7d84b282e24ef95f9f5715/cii/schematron/codelist/EN16931-CII-codes.sch',
    sha256: 'e9c574ac66e083822b14f7e948a2ce188a817ee05412a0c02f3471ae5cf23958',
  },
  annexeA: {
    nom: '[A] annexe A de XP Z12-012, V1.4, fichier XP_Z12-012_Annexe_A_2026_V1.4_VF.xlsx',
    depot: 'fnfempe/France_RFE',
    etiquette: 'v1.4.0.04',
    commit: '97ba0f3d4ef2abed5780e9490d5c3a2be832ab1d',
    adresse: 'https://raw.githubusercontent.com/fnfempe/France_RFE/97ba0f3d4ef2abed5780e9490d5c3a2be832ab1d/FNFE_RFE_INVOICE/Z.notes_%26_docs/XP_Z12_012_Annex/XP_Z12-012_Annexe_A_2026_V1.4_VF.xlsx',
    sha256: '53c449b4926ed30bc85be19498b66e87fb14fc620b7a1927bf67ed4e78d8c559',
  },
};

const FEUILLE_LISTES = 'Codelists for XML Fx - 15 05 26';
const FEUILLE_REGLES_FRANCE = 'BR-France CTC';
const CODES_PAR_LIGNE = { unites: 16, vatex: 4 };
const ici = path.dirname(fileURLToPath(import.meta.url));
const CIBLE = path.join(ici, '..', 'src', 'commun', 'listesFacturationElectronique.ts');

function echec(message) {
  console.error(`Listes de la facturation électronique : ${message}`);
  process.exit(1);
}

function lireSource(chemin, source) {
  const contenu = readFileSync(chemin);
  const empreinte = createHash('sha256').update(contenu).digest('hex');
  if (empreinte !== source.sha256) echec(`${chemin} n'est pas ${source.nom} (sha256 ${empreinte}, attendu ${source.sha256}).`);
  return contenu;
}

// --- [EN] : listes des assertions du schématron, `contains(' A B C ', concat(' ', normalize-space(.), ' '))` ---
function listeDuSchematron(texte, regle) {
  const position = texte.indexOf(`id="${regle}"`);
  if (position < 0) echec(`règle ${regle} absente de [EN].`);
  const assertion = texte.slice(texte.lastIndexOf('<assert', position), position);
  const liste = assertion.match(/contains\('\s([^']*)\s'/);
  if (!liste) echec(`liste de la règle ${regle} illisible dans [EN].`);
  return liste[1].trim().split(/\s+/);
}

// --- [A] : classeur .xlsx (ZIP : répertoire central, puis entrées « deflate » ou stockées) ---
function entreesZip(octets) {
  const fin = octets.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (fin < 0) echec('[A] n’est pas un fichier ZIP.');
  const nombre = octets.readUInt16LE(fin + 10);
  let position = octets.readUInt32LE(fin + 16);
  const entrees = new Map();
  for (let rang = 0; rang < nombre; rang += 1) {
    if (octets.readUInt32LE(position) !== 0x02014b50) echec('répertoire central de [A] illisible.');
    const methode = octets.readUInt16LE(position + 10);
    const taille = octets.readUInt32LE(position + 20);
    const longueurNom = octets.readUInt16LE(position + 28);
    const longueurExtra = octets.readUInt16LE(position + 30);
    const longueurCommentaire = octets.readUInt16LE(position + 32);
    const debutLocal = octets.readUInt32LE(position + 42);
    entrees.set(octets.toString('utf8', position + 46, position + 46 + longueurNom), { methode, taille, debutLocal });
    position += 46 + longueurNom + longueurExtra + longueurCommentaire;
  }
  return (nom) => {
    const entree = entrees.get(nom);
    if (!entree) echec(`entrée ${nom} absente de [A].`);
    const debut = entree.debutLocal + 30 + octets.readUInt16LE(entree.debutLocal + 26) + octets.readUInt16LE(entree.debutLocal + 28);
    const donnees = octets.subarray(debut, debut + entree.taille);
    if (entree.methode === 0) return donnees.toString('utf8');
    if (entree.methode === 8) return inflateRawSync(donnees).toString('utf8');
    return echec(`méthode de compression ${entree.methode} inattendue dans [A].`);
  };
}

const decoderXml = (texte) => texte
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, hexa) => String.fromCodePoint(parseInt(hexa, 16)))
  .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number(decimal)))
  .replace(/&amp;/g, '&');
const textesXml = (fragment) => [...fragment.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => decoderXml(t[1])).join('');
const attribut = (attributs, nom) => attributs.match(new RegExp(`\\b${nom}="([^"]*)"`))?.[1];
const rangColonne = (reference) => [...reference.match(/^[A-Z]+/)[0]].reduce((rang, lettre) => rang * 26 + lettre.charCodeAt(0) - 64, 0) - 1;

// Feuilles du classeur, par leur nom : { numéro de ligne → { rang de colonne → texte } }.
function lireClasseur(octets) {
  const lire = entreesZip(octets);
  const partages = [...lire('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((si) => textesXml(si[1]));
  const cibles = new Map([...lire('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*?)\/?>/g)].map((r) => [attribut(r[1], 'Id'), attribut(r[1], 'Target')]));
  const feuilles = new Map([...lire('xl/workbook.xml').matchAll(/<sheet\b([^>]*?)\/?>/g)].map((s) => [decoderXml(attribut(s[1], 'name')), cibles.get(attribut(s[1], 'r:id'))]));
  return (nom) => {
    const cible = feuilles.get(nom);
    if (!cible) echec(`feuille « ${nom} » absente de [A].`);
    const lignes = new Map();
    for (const ligne of lire(`xl/${cible.replace(/^\/?xl\//, '')}`).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const cellules = {};
      for (const cellule of (ligne[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const type = attribut(cellule[1], 't');
        const interieur = cellule[2] ?? '';
        const valeur = interieur.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        const texte = type === 's' ? partages[Number(valeur)] : type === 'inlineStr' ? textesXml(interieur) : valeur === undefined ? undefined : decoderXml(valeur);
        if (texte !== undefined && texte !== '') cellules[rangColonne(attribut(cellule[1], 'r'))] = texte;
      }
      lignes.set(Number(attribut(ligne[1], 'r')), cellules);
    }
    return lignes;
  };
}

// Colonne d'une liste de la feuille des listes : celle dont l'en-tête (lignes 2 et 3) commence par `entete`.
function colonneDeListe(feuille, entete) {
  for (const numero of [2, 3]) {
    const trouvee = Object.entries(feuille.get(numero) ?? {}).find(([, texte]) => texte.trim().startsWith(entete));
    if (trouvee) return Number(trouvee[0]);
  }
  return echec(`liste « ${entete} » absente de la feuille « ${FEUILLE_LISTES} » de [A].`);
}

function exigerEntete(feuille, numero, rang, attendu) {
  if ((feuille.get(numero)?.[rang] ?? '').trim() !== attendu) echec(`en-tête « ${attendu} » attendu en ligne ${numero}, colonne ${rang + 1}, de [A].`);
}

const trie = (codes) => [...new Set(codes)].sort();

export function releverListes(cheminEn, cheminAnnexeA) {
  const en = lireSource(cheminEn, SOURCES.en).toString('utf8');
  const feuille = lireClasseur(lireSource(cheminAnnexeA, SOURCES.annexeA));
  const listes = feuille(FEUILLE_LISTES);

  // Unités : [EN] BR-CL-23, identique à la liste de [A] (colonne « Code », source rec20 ou rec21).
  const unitesEn = listeDuSchematron(en, 'BR-CL-23');
  const colonneUnites = colonneDeListe(listes, 'Unit of Measure');
  exigerEntete(listes, 5, colonneUnites - 1, 'Source');
  exigerEntete(listes, 5, colonneUnites, 'Code');
  const unitesA = [...listes].filter(([numero, cellules]) => numero > 5 && /^rec2[01]$/.test(cellules[colonneUnites - 1] ?? '')).map(([, cellules]) => cellules[colonneUnites].trim());
  if (new Set(unitesEn).size !== unitesEn.length) echec('BR-CL-23 de [EN] porte un doublon.');
  if (JSON.stringify(trie(unitesEn)) !== JSON.stringify(trie(unitesA)) || unitesA.length !== unitesEn.length) echec('les unités de [EN] et de [A] diffèrent.');

  // Codes VATEX : [EN] BR-CL-22, restreint aux codes de [A] ; les codes écartés sont tous des VATEX-ES-*.
  const vatexEn = listeDuSchematron(en, 'BR-CL-22');
  const colonneVatex = colonneDeListe(listes, 'CEF VATEX');
  exigerEntete(listes, 5, colonneVatex, 'Code');
  exigerEntete(listes, 5, colonneVatex + 3, 'Remark');
  const lignesVatex = [...listes].filter(([numero, cellules]) => numero > 5 && /^VATEX-/.test(cellules[colonneVatex]?.trim() ?? ''))
    .map(([, cellules]) => ({ code: cellules[colonneVatex].trim(), remarque: (cellules[colonneVatex + 3] ?? '').trim() }));
  const vatexA = lignesVatex.map((ligne) => ligne.code);
  const absentsDeEn = vatexA.filter((code) => !vatexEn.includes(code));
  if (absentsDeEn.length) echec(`codes VATEX de [A] absents de BR-CL-22 de [EN] : ${absentsDeEn.join(', ')}.`);
  const ecartes = vatexEn.filter((code) => !vatexA.includes(code));
  if (ecartes.some((code) => !code.startsWith('VATEX-ES-'))) echec(`codes de [EN] absents de [A] hors VATEX-ES-* : ${ecartes.filter((code) => !code.startsWith('VATEX-ES-')).join(', ')}.`);

  // Catégories : BR-FR-15 de [A] (description anglaise), avant « The following VAT category codes are not relevant ».
  const reglesFrance = feuille(FEUILLE_REGLES_FRANCE);
  const enteteRegles = [...reglesFrance].find(([, cellules]) => cellules[0] === 'CODE BR');
  if (!enteteRegles) echec(`en-tête de la feuille « ${FEUILLE_REGLES_FRANCE} » de [A] introuvable.`);
  exigerEntete(reglesFrance, enteteRegles[0], 4, 'Title');
  exigerEntete(reglesFrance, enteteRegles[0], 5, 'Description');
  const brFr15 = [...reglesFrance.values()].find((cellules) => cellules[0] === 'BR-FR-15');
  if (!brFr15) echec('règle BR-FR-15 absente de [A].');
  const admises = (brFr15[5] ?? '').split('The following VAT category codes are not relevant')[0];
  const categories = [...admises.matchAll(/^\s*([A-Z]{1,2}) = /gm)].map((m) => m[1]);
  const categoriesEn = listeDuSchematron(en, 'BR-CL-18');
  if (!categories.length || categories.some((code) => !categoriesEn.includes(code))) echec(`catégories de BR-FR-15 hors de BR-CL-18 de [EN] : ${categories.join(', ')}.`);

  // Paires et codes réservés aux avoirs : remarques de la liste VATEX de [A].
  const paires = Object.fromEntries(lignesVatex.flatMap((ligne) => {
    const categorie = ligne.remarque.match(/^Only use with VAT category code ([A-Z]{1,2})$/)?.[1];
    return categorie ? [[ligne.code, categorie]] : [];
  }).sort(([a], [b]) => (a < b ? -1 : 1)));
  if (Object.values(paires).some((categorie) => !categories.includes(categorie))) echec('une paire de [A] nomme une catégorie hors de BR-FR-15.');
  const avoirsSeuls = trie(lignesVatex.filter((ligne) => /^For domestic Credit Notes only/.test(ligne.remarque)).map((ligne) => ligne.code));

  return { unites: trie(unitesEn), vatex: trie(vatexA), ecartes: trie(ecartes), categories, paires, avoirsSeuls };
}

const enLignes = (codes, parLigne) => {
  const lignes = [];
  for (let debut = 0; debut < codes.length; debut += parLigne) lignes.push(`  ${codes.slice(debut, debut + parLigne).map((code) => `'${code}'`).join(', ')},`);
  return lignes.join('\n');
};

export function fichierGenere({ unites, vatex, ecartes, categories, paires, avoirsSeuls }) {
  const source = (s) => [
    `// - ${s.nom} :`,
    `//   dépôt ${s.depot}, étiquette ${s.etiquette}, commit ${s.commit},`,
    `//   sha256 ${s.sha256},`,
    `//   ${s.adresse}`,
  ].join('\n');
  return `// Fichier généré par server/scripts/listes-facturation-electronique.mjs : ne pas le modifier à la main (lot FE-2b-1 ; cadrage
// FE-2b v3 du 13-12-2026, § 4.4). Listes de la norme, gardées dans le code avec leur version (règle permanente 1 : règles
// fiscales) ; codes seuls, sans nom officiel. Les règles d'un cas de TVA à 0 % qui les emploient sont dans
// src/domaines/tvaZeroUnites/metier.ts.
//
// Sources, vérifiées par leur empreinte avant la lecture :
${source(SOURCES.en)}
${source(SOURCES.annexeA)}

// Unités (BT-130, BT-150) : BR-CL-23 de [EN] (UN/ECE Rec. 20 et Rec. 21), identique à la liste « Unit of Measure » de [A].
// ${unites.length} codes.
export const CODES_UNITE: readonly string[] = [
${enLignes(unites, CODES_PAR_LIGNE.unites)}
];

// Codes de motif d'exonération (BT-121) : BR-CL-22 de [EN], restreinte aux ${vatex.length} codes de la liste « CEF VATEX » de [A].
// Écartés, absents de [A] (note N-3 de l'avis de l'expert-comptable du 13-12-2026, choix par défaut, à confirmer) : les
// ${ecartes.length} codes VATEX-ES-*.
export const CODES_VATEX: readonly string[] = [
${enLignes(vatex, CODES_PAR_LIGNE.vatex)}
];

// Catégories de TVA admises en France (BT-118, BT-151) : BR-FR-15 de [A], dans son ordre ; chacune figure dans BR-CL-18 de [EN].
export const CATEGORIES_TVA: readonly string[] = [${categories.map((code) => `'${code}'`).join(', ')}];

// Code VATEX réservé à une catégorie (code → catégorie) : remarque « Only use with VAT category code … » de la liste VATEX
// de [A].
export const PAIRES_VATEX_CATEGORIE: Readonly<Record<string, string>> = {
${Object.entries(paires).map(([code, categorie]) => `  '${code}': '${categorie}',`).join('\n')}
};

// Codes VATEX réservés aux avoirs : remarque « For domestic Credit Notes only in France » de la liste VATEX de [A].
export const CODES_VATEX_AVOIRS_SEULS: readonly string[] = [${avoirsSeuls.map((code) => `'${code}'`).join(', ')}];

// Catégories d'un cas de TVA à 0 % : CATEGORIES_TVA moins S, qui exige un taux non nul (BR-S-5 de [EN]).
export const CATEGORIES_TVA_CAS: readonly string[] = CATEGORIES_TVA.filter((categorie) => categorie !== 'S');

// Codes VATEX d'un cas de TVA à 0 % : CODES_VATEX moins ceux réservés aux avoirs (un cas se choisit sur une facture ; avis
// de l'expert-comptable du 13-12-2026).
export const CODES_VATEX_CAS: readonly string[] = CODES_VATEX.filter((code) => !CODES_VATEX_AVOIRS_SEULS.includes(code));
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const verifier = process.argv.includes('--verifier');
  const chemins = process.argv.slice(2).filter((argument) => argument !== '--verifier');
  if (chemins.length !== 2) echec('usage : node scripts/listes-facturation-electronique.mjs [--verifier] <EN16931-CII-codes.sch> <annexe-A.xlsx>');
  const listes = releverListes(chemins[0], chemins[1]);
  const contenu = fichierGenere(listes);
  const bilan = `${listes.unites.length} unités, ${listes.vatex.length} codes VATEX (${listes.ecartes.length} écartés), ${listes.categories.length} catégories, ${Object.keys(listes.paires).length} paires, ${listes.avoirsSeuls.length} code(s) réservé(s) aux avoirs`;
  if (verifier) {
    if (readFileSync(CIBLE, 'utf8') !== contenu) echec(`${path.relative(process.cwd(), CIBLE)} diffère de ce que produisent les sources.`);
    console.log(`Fichier conforme aux sources : ${bilan}.`);
  } else {
    writeFileSync(CIBLE, contenu);
    console.log(`Fichier écrit : ${bilan}.`);
  }
}
