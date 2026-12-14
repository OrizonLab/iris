import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  LIBELLES_CHAMPS_IDENTITE_CLIENT, SAISIE_IDENTITE_CLIENT_VIDE, TYPES_CLIENT, TYPES_CLIENT_SIREN_EXIGE, TYPE_CLIENT_PAR_DEFAUT, changementPaysFacturation,
  changementsIdentiteClient, changerTypeClient, corpsIdentiteClient, estParticulier, libelleNomClient, libelleTypeClient, saisieIdentiteClient, sirenExige,
  type IdentiteClientSaisie,
} from '../src/lib/identiteClient.ts';
import { CODE_PAYS_PAR_DEFAUT, PAYS_ISO_3166, PAYS_PAR_LIBELLE, libellePays } from '../src/lib/pays.ts';
import {
  CODE_PAYS_PAR_DEFAUT as CODE_PAYS_PAR_DEFAUT_SERVEUR, PAYS_ISO_3166 as PAYS_ISO_3166_SERVEUR, libellePays as libellePaysServeur,
} from '../../server/src/domaines/clients/pays.ts';

// Lot FE-1c, identité fiscale des clients et des sites (cadrage FE-1, version 2 du 05-12-2026, section FE-1c ; contrat commun
// du lot, « Liste des pays » et « Écrans »). Libellés des six types : « B2B France », « B2B UE », « B2B hors UE », « Particulier »,
// « Entité publique », « Association » ; aucun code brut à l'écran. « Particulier » : ni SIREN, ni SIRET, ni adresse
// électronique de facturation (vidés au choix du type), « Nom complet » au lieu de « Raison sociale ». Liste des pays : codes
// ISO 3166-1 alpha-2 attribués, libellés français ; « Le client a besoin de la même liste pour son menu déroulant. Si elle y
// est recopiée, un test unitaire vérifie que les deux copies sont identiques. » `ZZ`, `EU`, `QO` et `XK` sont refusés ; `1A` et
// `XI`, de la liste BR-CL-14 mais non attribués par ISO 3166-1, sont écartés (choix par défaut, à confirmer).
//
// La liste des pays du serveur (server/src/domaines/clients/pays.ts, sans import) est importée telle quelle. Les types du
// serveur sont lus dans la source de server/src/domaines/clients/metier.ts, dont les imports (administration, règlements)
// sortent du périmètre d'un test du client : un écart entre l'écran et le serveur est vu par ce test.

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const metierServeur = readFileSync(path.join(racine, 'server', 'src', 'domaines', 'clients', 'metier.ts'), 'utf8');

// Constante texte ou tableau de textes de la source du serveur, lue par son nom.
function constanteServeur(nom: string): string | string[] {
  const tableau = metierServeur.match(new RegExp(`export const ${nom}\\b[^=]*= \\[([^\\]]*)\\]`));
  if (tableau) return [...tableau[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
  const texte = metierServeur.match(new RegExp(`export const ${nom}\\b[^=]*= '([^']*)'`));
  assert.ok(texte, `constante ${nom} introuvable dans server/src/domaines/clients/metier.ts`);
  return texte[1];
}

// Objet de textes de la source du serveur (clé: 'texte'), lu par son nom.
function objetServeur(nom: string): Record<string, string> {
  const objet = metierServeur.match(new RegExp(`export const ${nom}\\b[^=]*= \\{([^}]*)\\}`));
  assert.ok(objet, `objet ${nom} introuvable dans server/src/domaines/clients/metier.ts`);
  return Object.fromEntries([...objet[1].matchAll(/(\w+)\s*:\s*'([^']*)'/g)].map((m) => [m[1], m[2]]));
}

const CODES = ['B2B_FRANCE', 'B2B_UE', 'B2B_HORS_UE', 'PARTICULIER', 'ENTITE_PUBLIQUE', 'ASSOCIATION'];
const LIBELLES = ['B2B France', 'B2B UE', 'B2B hors UE', 'Particulier', 'Entité publique', 'Association'];

const saisie = (valeurs: Partial<IdentiteClientSaisie> = {}): IdentiteClientSaisie => ({
  raisonSociale: 'TEST Client', typeClient: 'B2B_FRANCE', siren: '845845845', siret: '84584584500017', tvaIntra: 'FR12845845845',
  adresseFacturationElectronique: '845845845_ACHATS', ...valeurs,
});

test('types de client : les six codes et libellés du cadrage, dans son ordre, égaux aux codes du serveur et nommés par son refus ; « B2B France » par défaut des deux côtés', () => {
  assert.deepEqual(TYPES_CLIENT.map((type) => type.valeur), CODES);
  assert.deepEqual(TYPES_CLIENT.map((type) => type.libelle), LIBELLES);
  assert.deepEqual(constanteServeur('TYPES_CLIENT'), CODES);
  assert.equal(TYPE_CLIENT_PAR_DEFAUT, 'B2B_FRANCE');
  assert.equal(constanteServeur('TYPE_CLIENT_PAR_DEFAUT'), 'B2B_FRANCE');
  assert.equal(SAISIE_IDENTITE_CLIENT_VIDE.typeClient, 'B2B_FRANCE');
  // Le refus du serveur nomme les types par les mêmes libellés, dans le même ordre.
  assert.equal(constanteServeur('REFUS_TYPE_CLIENT'), `Type de client inconnu : choisissez ${LIBELLES.slice(0, -1).join(', ')} ou ${LIBELLES.at(-1)}.`);
});

// Lot FE-2d-2 (Q1 A, cadrage v2, § 2.1 : « client/src/lib/identiteClient.ts (sirenExige, même liste, comparée à celle du serveur
// par un test unitaire, comme les pays) » ; N5 : « table LIBELLES_TYPE_CLIENT côté serveur (clients/metier.ts) », que le signal du
// type et du pays affiche). Écarte une copie de l'écran qui divergerait du serveur (règle C gardée à l'écran, Entité publique
// oubliée, Association ajoutée), et un libellé du signal différent de celui de la liste « Type de client ».
test('SIREN exigé selon le type : la liste de l’écran est celle du serveur, « B2B France » et « Entité publique » ; les libellés des types du serveur sont ceux de l’écran', () => {
  assert.deepEqual([...TYPES_CLIENT_SIREN_EXIGE], ['B2B_FRANCE', 'ENTITE_PUBLIQUE']);
  assert.deepEqual(constanteServeur('TYPES_CLIENT_SIREN_EXIGE'), ['B2B_FRANCE', 'ENTITE_PUBLIQUE']);
  for (const code of CODES) assert.equal(sirenExige(code), code === 'B2B_FRANCE' || code === 'ENTITE_PUBLIQUE', code);
  for (const autre of [null, undefined, '', 'b2b_france', 'INCONNU']) assert.equal(sirenExige(autre), false, String(autre));
  assert.deepEqual(objetServeur('LIBELLES_TYPE_CLIENT'), Object.fromEntries(TYPES_CLIENT.map((type) => [type.valeur, type.libelle])));
});

test('libellé d’un type : en clair pour chaque code ; « Non renseigné » pour une valeur vide ; « Type inconnu » pour un code hors liste, jamais le code brut', () => {
  CODES.forEach((code, rang) => assert.equal(libelleTypeClient(code), LIBELLES[rang]));
  for (const vide of [null, undefined, '']) assert.equal(libelleTypeClient(vide), 'Non renseigné');
  for (const inconnu of ['b2b_france', 'Particulier', 'PARTICULIERS', 'SANS_SIRET', ' B2B_FRANCE']) {
    assert.equal(libelleTypeClient(inconnu), 'Type inconnu', inconnu);
  }
});

test('particulier : « Nom complet » pour le seul type « Particulier », « Raison sociale » pour les cinq autres', () => {
  for (const code of CODES) {
    assert.equal(estParticulier(code), code === 'PARTICULIER', code);
    assert.equal(libelleNomClient(code), code === 'PARTICULIER' ? 'Nom complet' : 'Raison sociale', code);
  }
  for (const autre of [null, undefined, '', 'particulier']) assert.equal(estParticulier(autre), false);
});

test('saisie de la fiche : les valeurs nulles deviennent des champs vides, un type absent « B2B France », sans case « sansSiret »', () => {
  assert.deepEqual(saisieIdentiteClient({ raisonSociale: 'TEST A', typeClient: null, siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null }), {
    raisonSociale: 'TEST A', typeClient: 'B2B_FRANCE', siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '',
  });
  assert.deepEqual(saisieIdentiteClient({ raisonSociale: 'TEST B' }), {
    raisonSociale: 'TEST B', typeClient: 'B2B_FRANCE', siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '',
  });
  const lue = { raisonSociale: 'TEST C', typeClient: 'ENTITE_PUBLIQUE', siren: '845845845', siret: '84584584500017', tvaIntra: 'FR12845845845', adresseFacturationElectronique: '845845845' };
  assert.deepEqual(saisieIdentiteClient(lue), lue);
  assert.equal('sansSiret' in SAISIE_IDENTITE_CLIENT_VIDE, false);
});

// Lot FE-2d-2 (Q4 A (4), cadrage v2, § 2.3 : « Client : le champ TVA est retiré pour un particulier ; choisir « Particulier » vide
// la TVA (changerTypeClient, corpsIdentiteClient) »). Avant le lot, la TVA d'un particulier était gardée. Écarte une TVA gardée,
// que le serveur refuserait (REFUS_PARTICULIER_TVA), et une TVA vidée pour un autre type.
test('changement de type : « Particulier » vide le SIREN, le SIRET, la TVA et l’adresse électronique et garde le nom ; un autre type garde tout ; les champs vidés ne reviennent pas', () => {
  const avant = saisie();
  const particulier = changerTypeClient(avant, 'PARTICULIER');
  assert.deepEqual(particulier, {
    raisonSociale: 'TEST Client', typeClient: 'PARTICULIER', siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '',
  });
  // La saisie d'origine n'est pas modifiée.
  assert.deepEqual([avant.siren, avant.tvaIntra], ['845845845', 'FR12845845845']);
  for (const code of CODES.filter((c) => c !== 'PARTICULIER')) {
    assert.deepEqual(changerTypeClient(avant, code), { ...avant, typeClient: code }, code);
  }
  assert.deepEqual(changerTypeClient(particulier, 'B2B_UE'), { ...particulier, typeClient: 'B2B_UE' });
});

// Lot FE-2d-2 (Q4 A (4)) : la TVA d'un particulier part vide, comme son SIREN (cadrage v2, § 2.3).
test('corps envoyé : tous les champs de l’identité, sans « sansSiret » ; pour un particulier, SIREN, SIRET, TVA et adresse électronique partent vides, même restés dans la saisie', () => {
  const professionnel = corpsIdentiteClient(saisie({ typeClient: 'ASSOCIATION' }));
  assert.deepEqual(professionnel, saisie({ typeClient: 'ASSOCIATION' }));
  assert.deepEqual(Object.keys(professionnel).sort(), ['adresseFacturationElectronique', 'raisonSociale', 'siren', 'siret', 'tvaIntra', 'typeClient']);
  const particulier = corpsIdentiteClient(saisie({ typeClient: 'PARTICULIER' }));
  assert.deepEqual(particulier, {
    raisonSociale: 'TEST Client', typeClient: 'PARTICULIER', siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '',
  });
  // Une TVA étrangère d'un professionnel part telle quelle.
  assert.equal(corpsIdentiteClient(saisie({ typeClient: 'B2B_UE', siren: '', tvaIntra: 'BE0123456789' })).tvaIntra, 'BE0123456789');
  assert.equal('sansSiret' in particulier, false);
});

test('journal de la fiche : chaque donnée changée se lit « Libellé : avant → après » dans l’ordre de la fiche, le type et le pays en clair, une valeur vide « — », le site nommé', () => {
  assert.deepEqual(LIBELLES_CHAMPS_IDENTITE_CLIENT, {
    typeClient: 'Type de client', siren: 'SIREN', siret: 'SIRET', tvaIntra: 'TVA intracommunautaire',
    adresseFacturationElectronique: 'Adresse électronique de facturation', codePays: 'Pays du site',
  });
  // Clés données dans le désordre : l'affichage suit l'ordre de la fiche ; une clé hors identité (actif) est ignorée.
  assert.deepEqual(changementsIdentiteClient(
    { adresseFacturationElectronique: '845845845', siren: '845845845', typeClient: 'B2B_FRANCE', actif: true },
    { adresseFacturationElectronique: null, siren: null, typeClient: 'PARTICULIER', actif: false },
  ), [
    'Type de client : B2B France → Particulier',
    'SIREN : 845845845 → —',
    'Adresse électronique de facturation : 845845845 → —',
  ]);
  assert.deepEqual(changementsIdentiteClient({ siret: null, tvaIntra: '' }, { siret: '84584584500017', tvaIntra: 'BE0123456789' }), [
    'SIRET : — → 84584584500017',
    'TVA intracommunautaire : — → BE0123456789',
  ]);
  // Code pays d'un site : le site nommé s'il est connu de la fiche, le pays en clair ; un code hors liste, « Pays inconnu ».
  const sites = [{ id: 'site-1', nom: 'Siège de Bruxelles' }];
  assert.deepEqual(changementsIdentiteClient({ siteId: 'site-1', codePays: 'FR' }, { siteId: 'site-1', codePays: 'BE' }, sites), ['Pays du site « Siège de Bruxelles » : France → Belgique']);
  assert.deepEqual(changementsIdentiteClient({ siteId: 'site-2', codePays: 'FR' }, { siteId: 'site-2', codePays: 'CH' }, sites), ['Pays du site : France → Suisse']);
  assert.deepEqual(changementsIdentiteClient({ siteId: 'site-1', codePays: 'ZZ' }, { siteId: 'site-1', codePays: 'DE' }, sites), ['Pays du site « Siège de Bruxelles » : Pays inconnu → Allemagne']);
  // Type hors liste : « Type inconnu », jamais le code brut.
  assert.deepEqual(changementsIdentiteClient({ typeClient: 'SANS_SIRET' }, { typeClient: 'B2B_HORS_UE' }), ['Type de client : Type inconnu → B2B hors UE']);
  // Détail illisible : aucune ligne.
  for (const illisible of [null, undefined, 'texte', ['siren'], 42]) assert.deepEqual(changementsIdentiteClient({}, illisible), []);
});

test('liste des pays : la copie de l’écran est identique à celle du serveur (codes, libellés, ordre, code par défaut FR)', () => {
  assert.deepEqual(PAYS_ISO_3166.map(([code, libelle]) => [code, libelle]), PAYS_ISO_3166_SERVEUR.map(([code, libelle]) => [code, libelle]));
  assert.equal(CODE_PAYS_PAR_DEFAUT, 'FR');
  assert.equal(CODE_PAYS_PAR_DEFAUT_SERVEUR, 'FR');
  for (const [code] of PAYS_ISO_3166_SERVEUR) assert.equal(libellePays(code), libellePaysServeur(code), code);
  assert.equal(libellePays(CODE_PAYS_PAR_DEFAUT), 'France');
});

test('liste des pays : 249 codes ISO 3166-1 alpha-2 attribués, uniques, deux majuscules, triés ; ni ZZ, EU, QO, XK, ni 1A ni XI ; les 27 États membres et l’outre-mer français ; libellés français', () => {
  const codes: string[] = PAYS_ISO_3166_SERVEUR.map(([code]) => code);
  assert.equal(codes.length, 249);
  assert.equal(new Set(codes).size, 249);
  assert.deepEqual(codes.filter((code) => !/^[A-Z]{2}$/.test(code)), []);
  assert.deepEqual([...codes].sort(), codes);
  assert.equal(new Set(PAYS_ISO_3166_SERVEUR.map(([, libelle]) => libelle)).size, 249);
  // Refusés par le contrat (ZZ, EU, QO, XK) ; écartés de BR-CL-14 (1A, XI) ; codes d'usage qui ne sont pas ISO 3166-1 (UK, EL).
  for (const absent of ['ZZ', 'EU', 'QO', 'XK', '1A', 'XI', 'UK', 'EL', 'AA', 'QM', 'XA']) {
    assert.equal(codes.includes(absent), false, absent);
    assert.equal(libellePaysServeur(absent), undefined, absent);
  }
  const etatsMembres = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'];
  const outreMer = ['GP', 'MQ', 'GF', 'RE', 'YT', 'PM', 'BL', 'MF', 'WF', 'PF', 'NC', 'TF'];
  assert.deepEqual([...etatsMembres, ...outreMer].filter((code) => !codes.includes(code)), []);
  const attendus: Record<string, string> = {
    FR: 'France', BE: 'Belgique', DE: 'Allemagne', CH: 'Suisse', GB: 'Royaume-Uni', CI: 'Côte d’Ivoire', RE: 'La Réunion',
    US: 'États-Unis', EG: 'Égypte', LU: 'Luxembourg', GR: 'Grèce', NC: 'Nouvelle-Calédonie',
  };
  for (const [code, libelle] of Object.entries(attendus)) assert.equal(libellePaysServeur(code), libelle, code);
  // Aucun libellé n'est un code brut.
  assert.deepEqual(PAYS_ISO_3166_SERVEUR.filter(([code, libelle]) => (libelle as string) === code || /^[A-Z]{2}$/.test(libelle)), []);
});

test('libellé d’un pays à l’écran : « Non renseigné » pour une valeur vide, « Pays inconnu » pour un code hors liste ou en minuscules, jamais le code brut', () => {
  for (const vide of [null, undefined, '']) assert.equal(libellePays(vide), 'Non renseigné');
  for (const inconnu of ['ZZ', 'EU', 'XK', 'fr', 'Fr', 'FRA', '1A']) assert.equal(libellePays(inconnu), 'Pays inconnu', inconnu);
  assert.equal(libellePays('BE'), 'Belgique');
});

test('menu des pays : tous les pays de la liste, une fois chacun, triés à la française par libellé (« Égypte » entre « Danemark » et « Espagne », « États-Unis » entre « Estonie » et « Éthiopie »)', () => {
  assert.equal(PAYS_PAR_LIBELLE.length, 249);
  assert.deepEqual(
    PAYS_PAR_LIBELLE.map(({ code, libelle }) => [code, libelle]).sort(([a], [b]) => (a < b ? -1 : 1)),
    PAYS_ISO_3166_SERVEUR.map(([code, libelle]) => [code, libelle]),
  );
  const libelles = PAYS_PAR_LIBELLE.map(({ libelle }) => libelle);
  const collation = new Intl.Collator('fr', { sensitivity: 'base' });
  assert.deepEqual([...libelles].sort(collation.compare), libelles);
  const rang = (libelle: string) => {
    const trouve = libelles.indexOf(libelle);
    assert.notEqual(trouve, -1, libelle);
    return trouve;
  };
  assert.ok(rang('Danemark') < rang('Égypte') && rang('Égypte') < rang('Espagne'));
  assert.ok(rang('Estonie') < rang('États-Unis') && rang('États-Unis') < rang('Éthiopie'));
  // Un tri par point de code mettrait les initiales accentuées (É, Î) après « Zimbabwe ».
  assert.equal(libelles.at(-1), 'Zimbabwe');
  assert.equal(libelles[0], 'Afghanistan');
});

// Lot FE-2a-1, #801 (contrat de FE-2a-1, « Écrans », « Journal des clients ») : `changementPaysFacturation(avant, apres, sites)`
// rend la ligne de détail d'une entrée CHANGEMENT_PAYS_FACTURATION, `avant` et `apres` étant `{ siteId, codePays }` des sites
// retenus. Exemple du contrat : « Site de facturation : « Paris » (France) → « Berlin » (Allemagne) » ; « Site introuvable dans
// la fiche : le pays seul, sans guillemets ni nom (Site de facturation : France → Allemagne si aucun des deux n'est connu ;
// « Paris » (France) → Allemagne si seul le premier l'est) ». Le pays en clair par libellePays (« Pays inconnu » hors liste).
// Écarte : le code brut ; un siteId affiché à la place du nom ; un nom cherché ailleurs que par siteId (le premier site de la
// liste) ; un site introuvable nommé « — » ou « undefined » ; les deux côtés inversés.
test('journal de la fiche : le changement du pays du site de facturation se lit « Site de facturation : « nom » (pays) → « nom » (pays) », le pays seul pour un site absent de la fiche', () => {
  const sites = [{ id: 's0', nom: 'Lyon' }, { id: 's1', nom: 'Paris' }, { id: 's2', nom: 'Berlin' }];
  const paris = { siteId: 's1', codePays: 'FR' };
  const berlin = { siteId: 's2', codePays: 'DE' };
  assert.equal(changementPaysFacturation(paris, berlin, sites), 'Site de facturation : « Paris » (France) → « Berlin » (Allemagne)');
  assert.equal(changementPaysFacturation(berlin, paris, sites), 'Site de facturation : « Berlin » (Allemagne) → « Paris » (France)');
  // Aucun des deux sites dans la fiche (sites retirés, ou liste non transmise).
  assert.equal(changementPaysFacturation(paris, berlin, []), 'Site de facturation : France → Allemagne');
  assert.equal(changementPaysFacturation(paris, berlin), 'Site de facturation : France → Allemagne');
  // Seul le premier, puis seul le second.
  assert.equal(changementPaysFacturation(paris, { siteId: 'inconnu', codePays: 'DE' }, sites), 'Site de facturation : « Paris » (France) → Allemagne');
  assert.equal(changementPaysFacturation({ siteId: 'inconnu', codePays: 'FR' }, berlin, sites), 'Site de facturation : France → « Berlin » (Allemagne)');
  // Libellés de la liste, accents et apostrophe compris ; un code hors liste, « Pays inconnu », jamais le code.
  assert.equal(changementPaysFacturation({ siteId: 's0', codePays: 'CI' }, { siteId: 's2', codePays: 'RE' }, sites), 'Site de facturation : « Lyon » (Côte d’Ivoire) → « Berlin » (La Réunion)');
  assert.equal(changementPaysFacturation({ siteId: 's0', codePays: 'ZZ' }, { siteId: 'x', codePays: 'BE' }, sites), 'Site de facturation : « Lyon » (Pays inconnu) → Belgique');
});
