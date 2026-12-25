import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page, Request } from '@playwright/test';
import { test, expect, choisirClient, dateDuJour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot K-5b : écrans de l'abonnement porté par un devis et de sa conversion (lot K-5 choisi par Nelson le 24-12-2026, « Devis
// converti en abonnement (K-5) », #1033 ; serveur livré par K-5a-1, #1034, et K-5a-2, #1040). Décisions appliquées : « Tout sur le
// devis, signé » ; « Non, total et acompte à part » ; « Oui, trois avec un abonnement » (24-12-2026) ; « Date de début obligatoire »
// pour un particulier (25-12-2026). Avis de l'expert-comptable sur #1040, N-1040-8 : avertissement sur la date annoncée.
//
// Critères observables du cadrage K-5b, chacun un test ci-dessous, dans Chromium, libellés exacts du cadrage :
//  1. « Un administrateur crée un devis avec prix uniques et abonnement trimestriel à échoir : remise et augmentation préremplies
//     depuis les paramètres ; la liste affiche le résumé avec les montants du serveur » (section 2 : remise re-proposée quand la
//     périodicité ou le terme change, même après une saisie, au taux de la société pour la nouvelle périodicité ; section 3 :
//     résumé de la liste) ;
//  2. « Un commercial crée un devis d'abonnement seul : aucune ligne à prix unique, acompte désactivé ; « Sans prix unique
//     (abonnement seul) » ; il ne voit pas « Créer l’abonnement » » ;
//  3. « Un brouillon avec abonnement se modifie (conditions et lignes retrouvées), et la case décochée retire l'abonnement » ;
//  4. « Après signature, l'administrateur crée l'abonnement : date annoncée reprise, avertissement affiché, régime choisi ;
//     « Abonnement issu de ce devis » mène à la fiche du contrat récurrent » (section 4 : sans date annoncée, date exigée ; régime
//     imposé pour un particulier, proposé pour une association).
// S'y ajoutent trois règles du cadrage, section 2, sans critère observable propre :
//  5. « Envoi : nouveau devis sans abonnement, clé `abonnement` absente » (case jamais cochée, ou cochée puis décochée) ;
//  6. remise et augmentation préremplies « sauf saisie » : des taux arrivés après la saisie ne l'écrasent pas (lecture de Claude
//     Code du 25-12-2026 : « sauf saisie » s'entend de l'arrivée tardive des taux ; un changement de périodicité ou de terme
//     re-propose le taux de la société, comme la création d'un contrat récurrent, `FormulaireContratRecurrent.tsx`, car un taux
//     saisi pour une périodicité ne vaut pas pour une autre : test 1) ;
//  7. « Cochée : un bloc `fieldset` de légende « Abonnement » ; décochée : l'abonnement est retiré du formulaire » ; « aucun champ
//     prérempli sauf la remise et l'augmentation » ; « Augmentation annuelle (%) », « préremplie par le taux de la société » : sur
//     un brouillon qui porte un abonnement, la case décochée puis recochée rouvre un bloc neuf, augmentation et remise préremplies
//     depuis les paramètres (lecture retenue par Claude Code le 25-12-2026 : le bloc recoché est un abonnement nouveau, et non
//     l'abonnement enregistré rendu).
// Le test 4 montre aussi le régime exigé, à la conversion, pour un client ni particulier ni association (section 4 ; « exigé
// sinon », `lireRegimeConsommateur`, refus du serveur prouvé par server/tests/devis-conversion-abonnement.test.mjs).
// Dates en JJ-MM-AAAA, montants au format français. Les dates de début sont dans l'avenir (le 01-03 de l'année qui suit, au
// fuseau de la société) : une date passée est refusée à la signature (K-5a-2).
//
// Montants (règle 2) : jeu A de server/tests/devis-abonnement.test.mjs, recalculé hors de l'application en décimal exact,
// demi-centime au-dessus ; ce sont les montants du serveur (`totaux.periode`) que la liste affiche. Trimestriel à échoir, remise
// 2,5 % : 0,5 × 30,17 € (TVA 20 %) → 44,12 € la période ; 1 × 12,05 € (TVA 10 %) → 35,25 € ; 1,5 × 22,22 € au prix de période saisi
// 63,31 € (TVA 20 %) → 94,97 €. Période : 174,34 € HT, TVA 27,82 € + 3,53 € = 31,35 €, 205,69 € TTC. Lectures écartées : total
// d'un mois affiché (71,36 € TTC, 60,47 € HT) ; mois × 3 (214,08 € TTC) ; TVA ligne par ligne (205,68 € TTC) ; prix de période saisi
// non envoyé (176,86 € HT) ; remise non envoyée, donc prise des paramètres à 5 % dans le test 3 (voir ce test).
//
// Les taux de la société sont réglés au début de chaque test et rendus à leur valeur par défaut (remises vides, augmentation 0)
// à la fin : aucun autre fichier n'en dépend, et chaque test crée ses propres comptes, clients et devis.

// Début annoncé : le 1er mars de l'année qui suit (jour civil de Paris, fuseau de la société de la base E2E).
const AN = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric' }).format(new Date())) + 1;
const DEBUT_FR = `01-03-${AN}`;
const TAUX_SOCIETE = { tauxRemiseTrimestrielle: '2,5', tauxRemiseSemestrielle: '4', tauxRemiseAnnuelle: '7,5', tauxAugmentationAbonnements: '2,75' };
const TAUX_DEFAUT = { tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null, tauxAugmentationAbonnements: '0' };
const TEXTES = {
  sansPrixUnique: 'Aucune ligne à prix unique : le devis ne porte que son abonnement.',
  acompteSansPrixUnique: 'L’acompte porte sur les prix uniques du devis : sans prix unique, aucun acompte.',
  acompteHorsAbonnement: 'L’acompte porte sur les prix uniques du devis, hors abonnement.',
  aideDate: 'Obligatoire pour un client particulier avant la signature ; elle ne peut pas précéder le jour de la signature.',
  rappelClause: 'Le contrat signé avec le client doit prévoir cette augmentation',
  avertissement: 'Les échéances courent depuis cette date : si le service commence plus tard, faites signer une nouvelle version du devis avant de créer l’abonnement.',
  aideDateConversion: 'Au plus tôt le jour de la signature du devis.',
  regimeParticulier: 'Imposé pour un client particulier.',
  regimeAssociation: 'Proposé pour une association : modifiable.',
};

type Abonnement = {
  periodiciteFacturationMois: number; terme: string; tauxRemise: number | null; tauxAugmentation: number; dureeEngagementMois: number | null;
  reconductionTacite: boolean | null; dureeReconductionMois: number | null; preavisMois: number; dateDebutPrevue: string | null;
  lignes: { id: string; designation: string; quantite: number; prixUnitaireHt: number; prixPeriodeHt: number | null }[];
  totaux: { mensuel: { totalHt: number; totalTva: number; totalTtc: number }; periode: { totalHt: number; totalTva: number; totalTtc: number } };
};
type DevisLu = { id: string; objet: string; statut: string; totalHt: number; acompteExige: boolean; lignes: unknown[]; abonnement: Abonnement | null; conversions: { cibleType: string; cibleId: string }[] };
type CorpsAbonnement = Record<string, unknown> & { lignes: Record<string, unknown>[] };

// Outils communs : appels de l'API par la session du super administrateur (préparation et relecture seulement).
function outils(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const envoyer = async <T = unknown>(methode: 'post' | 'put' | 'patch', path: string, data: object): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json();
  };
  const lire = async <T = unknown>(path: string): Promise<T> => {
    const reponse = await request.get(`${api}${path}`, { headers });
    expect(reponse.ok(), `GET ${path} : ${reponse.status()}`).toBeTruthy();
    return reponse.json();
  };
  const devis = async (id: string) => {
    const trouve = (await lire<DevisLu[]>('/devis')).find((d) => d.id === id);
    expect(trouve, `devis ${id} absent de GET /api/devis`).toBeTruthy();
    return trouve!;
  };
  const devisParObjet = async (objet: string) => {
    const trouve = (await lire<DevisLu[]>('/devis')).find((d) => d.objet === objet);
    expect(trouve, `devis « ${objet} » absent de GET /api/devis`).toBeTruthy();
    return trouve!;
  };
  const signer = async (id: string) => {
    await envoyer('put', `/devis/${id}/statut`, { statut: 'ENVOYE' });
    await envoyer('post', `/devis/${id}/signature`, { signataire: 'Client E2E K-5b', confirme: true });
  };
  // Client typé (particulier ou association), identifié pour la signature : site de facturation.
  const clientType = async (typeClient: 'PARTICULIER' | 'ASSOCIATION', raisonSociale: string) => {
    const client = await envoyer<{ id: string; raisonSociale: string }>('post', '/clients', { raisonSociale, typeClient });
    await envoyer('post', `/clients/${client.id}/sites`, { nom: 'Facturation', adresse: '7 rue des Abonnements', codePostal: '14000', ville: 'Caen', estSiteFacturation: true });
    return client;
  };
  const compte = (role: string, nom: string, suffixe: string) => envoyer<{ id: string; name: string }>('post', '/users', { email: `k5b.${nom.toLowerCase()}.${suffixe}@iris.test`, name: `${nom} K-5b ${suffixe}`, role });
  return { headers, envoyer, lire, devis, devisParObjet, signer, clientType, compte };
}

// Abonnement du jeu A envoyé à l'API (préparation des tests 3 et 4), au format de l'écran (virgule, JJ-MM-AAAA).
const abonnementApi = (extra: Record<string, unknown> = {}) => ({
  periodiciteFacturationMois: 3, terme: 'A_ECHOIR', tauxRemise: '2,5', tauxAugmentation: '2,75', dureeEngagementMois: 12, reconductionTacite: true,
  dureeReconductionMois: 12, preavisMois: 1, dateDebutPrevue: DEBUT_FR,
  lignes: [
    { designation: 'Télésurveillance', nature: 'PRESTATION', quantite: '0,5', prixUnitaireHt: '30,17', tauxTva: '20', unite: 'mois' },
    { designation: 'Maintenance du détecteur', nature: 'PRESTATION', quantite: '1,5', prixUnitaireHt: '22,22', prixPeriodeHt: '63,31', tauxTva: '20' },
  ],
  ...extra,
});
const PRIX_UNIQUE_API = { designation: 'Pose du transmetteur', nature: 'MAIN_OEUVRE', quantite: 2, prixUnitaireHt: 45, tauxTva: 20 };

// Repères de l'écran.
const formulaireDevis = (page: Page, titre: 'Nouveau devis' | 'Modifier le brouillon') => page.locator('form').filter({ has: page.getByRole('heading', { name: titre, exact: true }) });
const caseAbonnement = (portee: Locator) => portee.getByRole('checkbox', { name: 'Ce devis porte un abonnement', exact: true });
const blocAbonnement = (portee: Locator) => portee.getByRole('group', { name: 'Abonnement', exact: true });
const lignesAbonnement = (portee: Locator) => portee.getByRole('group', { name: 'Ligne de prix', exact: true });
const caseAcompte = (portee: Locator) => portee.getByRole('checkbox', { name: /^Exiger un acompte avant l’ouverture du chantier/ });
const liste = (portee: Locator, nom: string | RegExp) => portee.getByRole('combobox', typeof nom === 'string' ? { name: nom, exact: true } : { name: nom });
const zone = (portee: Locator, nom: string | RegExp) => portee.getByRole('textbox', typeof nom === 'string' ? { name: nom, exact: true } : { name: nom });
// Champs dont le libellé porte aussi une aide : désignés par le début de leur libellé.
const champ = {
  remise: (b: Locator) => zone(b, /^Remise pour paiement d’avance \(%\)/),
  augmentation: (b: Locator) => zone(b, /^Augmentation annuelle \(%\)/),
  dureeEngagement: (b: Locator) => zone(b, /^Durée d’engagement \(mois\)/),
  dureeReconduction: (b: Locator) => zone(b, /^Durée de chaque reconduction \(mois\)/),
  preavis: (b: Locator) => zone(b, /^Préavis de résiliation \(mois\)/),
  dateDebut: (b: Locator) => zone(b, /^Date de début de l’abonnement \(JJ-MM-AAAA, facultative\)/),
  prixPeriode: (l: Locator) => zone(l, /^Prix de la période \(par unité, € HT\)/),
};
const ligneDeListe = (page: Page, objet: string) => page.locator('li', { hasText: objet });
const requeteVers = (page: Page, methode: string, chemin: string | RegExp) => page.waitForRequest((r: Request) => r.method() === methode
  && (typeof chemin === 'string' ? new URL(r.url()).pathname === chemin : chemin.test(new URL(r.url()).pathname)));
// Entiers des conditions relus en texte : le cadrage fixe leur valeur, pas leur type.
const conditionsLues = (a: CorpsAbonnement) => ({
  periodicite: String(a.periodiciteFacturationMois), terme: a.terme, tauxRemise: a.tauxRemise, tauxAugmentation: a.tauxAugmentation,
  engagement: a.dureeEngagementMois === null || a.dureeEngagementMois === undefined ? a.dureeEngagementMois : String(a.dureeEngagementMois),
  reconduction: a.reconductionTacite ?? null, dureeReconduction: a.dureeReconductionMois === undefined || a.dureeReconductionMois === null ? null : String(a.dureeReconductionMois),
  preavis: String(a.preavisMois), dateDebutPrevue: a.dateDebutPrevue,
});

// Taux de la société rendus à leur valeur par défaut après chaque test, même interrompu (un `finally` dans le test tournerait
// après la fermeture de son contexte de requêtes).
test.afterEach(async ({ request, session }) => {
  await outils(request, session.token).envoyer('put', '/parametres', TAUX_DEFAUT);
});

// Une ligne d'abonnement saisie dans son groupe « Ligne de prix ».
async function saisirLigne(l: Locator, v: { designation: string; nature: 'Prestation' | 'Article'; unite?: string; quantite: string; prix: string; tva: string }) {
  await zone(l, 'Désignation').fill(v.designation);
  await liste(l, 'Nature').selectOption({ label: v.nature });
  if (v.unite) await zone(l, 'Unité (facultative)').fill(v.unite);
  await zone(l, 'Quantité').fill(v.quantite);
  await zone(l, 'Prix unitaire HT (€)').fill(v.prix);
  await zone(l, 'Taux de TVA (%)').fill(v.tva);
}

test('un administrateur crée un devis avec prix uniques et abonnement trimestriel à échoir : remise et augmentation préremplies depuis les paramètres, remise re-proposée au taux de la société quand la périodicité ou le terme change, même saisie, lignes sans date de début ; la liste affiche le résumé avec les montants du serveur', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  await o.envoyer('put', '/parametres', TAUX_SOCIETE);
  const client = await creerClient(`K-5b abonnement ${suffixe}`, true);
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const objet = `Télésurveillance avec pose ${suffixe}`;
  const page = await connexion(admin);
  const lectures: string[] = [];
  page.on('request', (r) => { if (r.method() === 'GET' && new URL(r.url()).pathname === '/api/devis/taux-abonnement') lectures.push(r.url()); });
  await page.goto('/devis', { waitUntil: 'networkidle' });
  const formulaire = formulaireDevis(page, 'Nouveau devis');
  await choisirClient(formulaire, client);
  await zone(formulaire, 'Objet').fill(objet);
  // Prix unique (2 × 45,00 €, TVA 20 %), saisi avant de cocher l'abonnement : seule ligne de désignation du formulaire.
  await zone(formulaire, 'Désignation').fill('Pose du transmetteur');
  await zone(formulaire, 'Qté').fill('2');
  await zone(formulaire, 'PU HT').fill('45');
  await zone(formulaire, 'TVA %').fill('20');
  // Sans abonnement, la seule ligne à prix unique ne se retire pas, et aucun bloc n'est affiché.
  await expect(formulaire.getByRole('button', { name: 'Retirer', exact: true })).toHaveCount(0);
  await expect(blocAbonnement(formulaire)).toHaveCount(0);
  await expect(caseAbonnement(formulaire)).not.toBeChecked();

  await caseAbonnement(formulaire).check();
  const bloc = blocAbonnement(formulaire);
  await expect(bloc).toBeVisible();
  // Aucun champ prérempli sauf l'augmentation (et la remise, dès que l'abonnement est remisable) ; rappel de la clause.
  await expect(liste(bloc, 'Périodicité de facturation')).toHaveValue('');
  await expect(liste(bloc, 'Terme')).toHaveValue('');
  await expect(liste(bloc, 'Engagement')).toHaveValue('');
  await expect(champ.preavis(bloc)).toHaveValue('');
  await expect(champ.dateDebut(bloc)).toHaveValue('');
  await expect(bloc).toContainText(TEXTES.aideDate);
  await expect(champ.remise(bloc)).toHaveCount(0);
  await expect(champ.augmentation(bloc)).toHaveValue('2,75');
  await expect(bloc).toContainText(TEXTES.rappelClause);
  for (const [nom, options] of [
    ['Périodicité de facturation', ['Choisir…', 'Mensuelle', 'Trimestrielle', 'Semestrielle', 'Annuelle']],
    ['Terme', ['Choisir…', 'À échoir', 'Échu']],
    ['Engagement', ['Choisir…', 'Sans engagement', 'Avec engagement']],
  ] as const) await expect(liste(bloc, nom).locator('option')).toHaveText([...options]);
  expect(lectures.length, 'taux lus par GET /api/devis/taux-abonnement').toBeGreaterThan(0);
  // Avec un abonnement, la dernière ligne à prix unique peut être retirée ; l'acompte porte sur les seuls prix uniques.
  await expect(formulaire.getByRole('button', { name: 'Retirer', exact: true })).toHaveCount(1);
  await expect(caseAcompte(formulaire)).toBeChecked();
  await expect(caseAcompte(formulaire)).toBeEnabled();
  await expect(formulaire).toContainText(TEXTES.acompteHorsAbonnement);

  // Remise : proposée pour un abonnement à échoir trimestriel, semestriel ou annuel, au taux de la périodicité ; absente en
  // mensuel et à terme échu ; re-proposée au changement de périodicité ou de terme.
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Trimestrielle' });
  await liste(bloc, 'Terme').selectOption({ label: 'À échoir' });
  await expect(champ.remise(bloc)).toHaveValue('2,5');
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Annuelle' });
  await expect(champ.remise(bloc)).toHaveValue('7,5');
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Semestrielle' });
  await expect(champ.remise(bloc)).toHaveValue('4');
  await liste(bloc, 'Terme').selectOption({ label: 'Échu' });
  await expect(champ.remise(bloc)).toHaveCount(0);
  await liste(bloc, 'Terme').selectOption({ label: 'À échoir' });
  await expect(champ.remise(bloc)).toHaveValue('4');
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Mensuelle' });
  await expect(champ.remise(bloc)).toHaveCount(0);
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Trimestrielle' });
  await expect(champ.remise(bloc)).toHaveValue('2,5');
  // Remise saisie, puis périodicité ou terme changés : le taux de la société pour la nouvelle périodicité est re-proposé, car un
  // taux saisi pour une périodicité ne vaut pas pour une autre (lecture de Claude Code du 25-12-2026, comme la création d'un
  // contrat récurrent). La saisie de 3 % écarte un taux saisi gardé (3 au lieu de 7,5, puis de 2,5).
  await champ.remise(bloc).fill('3');
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Annuelle' });
  await expect(champ.remise(bloc)).toHaveValue('7,5');
  await champ.remise(bloc).fill('3');
  await liste(bloc, 'Terme').selectOption({ label: 'Échu' });
  await liste(bloc, 'Terme').selectOption({ label: 'À échoir' });
  await expect(champ.remise(bloc)).toHaveValue('7,5');
  await champ.remise(bloc).fill('3');
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Trimestrielle' });
  await expect(champ.remise(bloc)).toHaveValue('2,5');

  // Engagement de 12 mois reconduit tacitement par périodes de 12 mois ; préavis d'un mois ; début annoncé.
  await expect(champ.dureeEngagement(bloc)).toHaveCount(0);
  await liste(bloc, 'Engagement').selectOption({ label: 'Avec engagement' });
  await champ.dureeEngagement(bloc).fill('12');
  await expect(liste(bloc, 'Reconduction tacite').locator('option')).toHaveText(['Choisir…', 'Oui', 'Non']);
  await expect(champ.dureeReconduction(bloc)).toHaveCount(0);
  await liste(bloc, 'Reconduction tacite').selectOption({ label: 'Oui' });
  await champ.dureeReconduction(bloc).fill('12');
  await champ.preavis(bloc).fill('1');
  await champ.dateDebut(bloc).fill(DEBUT_FR);

  // Lignes : une ligne vide à l'ouverture, sans date de début ni bouton de retrait.
  const lignes = lignesAbonnement(formulaire);
  await expect(lignes).toHaveCount(1);
  await expect(lignes.first().getByRole('textbox', { name: /Date de début/ })).toHaveCount(0);
  await expect(lignes.first().getByRole('button', { name: 'Retirer cette ligne', exact: true })).toHaveCount(0);
  await expect(zone(lignes.first(), 'Désignation')).toHaveValue('');
  await saisirLigne(lignes.nth(0), { designation: 'Télésurveillance', nature: 'Prestation', unite: 'mois', quantite: '0,5', prix: '30,17', tva: '20' });
  await formulaire.getByRole('button', { name: 'Ajouter une ligne d’abonnement', exact: true }).click();
  await expect(lignes).toHaveCount(2);
  await expect(lignes.nth(0).getByRole('button', { name: 'Retirer cette ligne', exact: true })).toBeVisible();
  await saisirLigne(lignes.nth(1), { designation: 'Location du transmetteur', nature: 'Article', quantite: '1', prix: '12,05', tva: '10' });
  await formulaire.getByRole('button', { name: 'Ajouter une ligne d’abonnement', exact: true }).click();
  await saisirLigne(lignes.nth(2), { designation: 'Maintenance du détecteur', nature: 'Prestation', quantite: '1,5', prix: '22,22', tva: '20' });
  // Prix de la période prérempli avec la remise proposée (22,22 × 3 × 0,975 = 64,9935 → 64,99), passé à 63,31.
  await expect(champ.prixPeriode(lignes.nth(2))).toHaveValue('64,99');
  await champ.prixPeriode(lignes.nth(2)).fill('63,31');
  // Une quatrième ligne ajoutée puis retirée.
  await formulaire.getByRole('button', { name: 'Ajouter une ligne d’abonnement', exact: true }).click();
  await expect(lignes).toHaveCount(4);
  await lignes.nth(3).getByRole('button', { name: 'Retirer cette ligne', exact: true }).click();
  await expect(lignes).toHaveCount(3);
  for (const i of [0, 1, 2]) await expect(lignes.nth(i).getByRole('textbox', { name: /Date de début/ })).toHaveCount(0);

  const [requete] = await Promise.all([requeteVers(page, 'POST', '/api/devis'), formulaire.getByRole('button', { name: 'Créer le brouillon', exact: true }).click()]);
  const corps = requete.postDataJSON() as { acompteExige: boolean; lignes: unknown[]; abonnement: CorpsAbonnement };
  expect([corps.acompteExige, corps.lignes.length]).toEqual([true, 1]);
  expect(conditionsLues(corps.abonnement)).toEqual({
    periodicite: '3', terme: 'A_ECHOIR', tauxRemise: '2,5', tauxAugmentation: '2,75', engagement: '12', reconduction: true, dureeReconduction: '12', preavis: '1', dateDebutPrevue: DEBUT_FR,
  });
  expect(corps.abonnement.lignes.map((l) => [l.designation, l.ligneId, 'dateDebut' in l, l.prixPeriodeHt ?? null])).toEqual([
    ['Télésurveillance', null, false, null], ['Location du transmetteur', null, false, null], ['Maintenance du détecteur', null, false, '63,31'],
  ]);

  // Liste : résumé de l'abonnement (montants du serveur, total d'une période), prix uniques inchangés.
  const ligne = ligneDeListe(page, objet);
  await expect(ligne.getByTestId('abonnement-devis')).toHaveText(`Abonnement trimestriel à échoir : 205,69 € TTC par trimestre (174,34 € HT) · début le ${DEBUT_FR}`);
  await expect(ligne).toContainText('HT 90,00 € · TVA 18,00 € · TTC 108,00 €');
  await expect(ligne.getByTestId('heures-prevues-devis')).toHaveCount(1);
  // Relecture : l'abonnement enregistré est celui saisi, avec les taux préremplis par la société.
  const enregistre = await o.devisParObjet(objet);
  expect([enregistre.totalHt, enregistre.acompteExige]).toEqual([90, true]);
  const a = enregistre.abonnement!;
  expect([a.periodiciteFacturationMois, a.terme, a.tauxRemise, a.tauxAugmentation, a.dureeEngagementMois, a.reconductionTacite, a.dureeReconductionMois, a.preavisMois, a.dateDebutPrevue])
    .toEqual([3, 'A_ECHOIR', 2.5, 2.75, 12, true, 12, 1, `${AN}-03-01T00:00:00.000Z`]);
  expect(a.totaux).toEqual({ mensuel: { totalHt: 60.47, totalTva: 10.89, totalTtc: 71.36 }, periode: { totalHt: 174.34, totalTva: 31.35, totalTtc: 205.69 } });
  expect(a.lignes.map((l) => [l.designation, l.quantite, l.prixUnitaireHt, l.prixPeriodeHt])).toEqual([
    ['Télésurveillance', 0.5, 30.17, null], ['Location du transmetteur', 1, 12.05, null], ['Maintenance du détecteur', 1.5, 22.22, 63.31],
  ]);
});

test('un commercial crée un devis d’abonnement seul : la dernière ligne à prix unique retirée, acompte décoché et désactivé ; la liste dit « Sans prix unique (abonnement seul) » ; signé, il ne voit pas « Créer l’abonnement », que l’administrateur voit', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  await o.envoyer('put', '/parametres', TAUX_SOCIETE);
  const client = await creerClient(`K-5b abonnement seul ${suffixe}`, true);
  const commercial = await o.compte('COMMERCIAL', 'Commercial', suffixe);
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const objet = `Location seule ${suffixe}`;
  const page = await connexion(commercial);
  await page.goto('/devis', { waitUntil: 'networkidle' });
  const formulaire = formulaireDevis(page, 'Nouveau devis');
  await choisirClient(formulaire, client);
  await zone(formulaire, 'Objet').fill(objet);
  await caseAbonnement(formulaire).check();
  const bloc = blocAbonnement(formulaire);
  // Le commercial, qui ne lit pas les taux des contrats récurrents, reçoit l'augmentation de la société.
  await expect(champ.augmentation(bloc)).toHaveValue('2,75');
  await formulaire.getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(formulaire).toContainText(TEXTES.sansPrixUnique);
  await expect(caseAcompte(formulaire)).not.toBeChecked();
  await expect(caseAcompte(formulaire)).toBeDisabled();
  await expect(formulaire).toContainText(TEXTES.acompteSansPrixUnique);
  await expect(formulaire).not.toContainText(TEXTES.acompteHorsAbonnement);

  // Mensuel à échoir (aucune remise proposée), sans engagement (ni durée ni reconduction), aucun préavis, sans date de début.
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Mensuelle' });
  await liste(bloc, 'Terme').selectOption({ label: 'À échoir' });
  await expect(champ.remise(bloc)).toHaveCount(0);
  await liste(bloc, 'Engagement').selectOption({ label: 'Sans engagement' });
  await expect(champ.dureeEngagement(bloc)).toHaveCount(0);
  await expect(liste(bloc, 'Reconduction tacite')).toHaveCount(0);
  await champ.preavis(bloc).fill('0');
  await saisirLigne(lignesAbonnement(formulaire).first(), { designation: 'Location du transmetteur', nature: 'Article', quantite: '1', prix: '19,90', tva: '20' });
  const [requete] = await Promise.all([requeteVers(page, 'POST', '/api/devis'), formulaire.getByRole('button', { name: 'Créer le brouillon', exact: true }).click()]);
  const corps = requete.postDataJSON() as { acompteExige: boolean; lignes: unknown[]; abonnement: CorpsAbonnement };
  expect([corps.acompteExige, corps.lignes]).toEqual([false, []]);
  expect(conditionsLues(corps.abonnement)).toEqual({
    periodicite: '1', terme: 'A_ECHOIR', tauxRemise: null, tauxAugmentation: '2,75', engagement: null, reconduction: null, dureeReconduction: null, preavis: '0', dateDebutPrevue: null,
  });

  // 19,90 € HT par mois, TVA 20 % : 23,88 € TTC.
  const ligne = ligneDeListe(page, objet);
  await expect(ligne.getByTestId('abonnement-devis')).toHaveText('Abonnement mensuel à échoir : 23,88 € TTC par mois (19,90 € HT)');
  await expect(ligne).toContainText('Sans prix unique (abonnement seul)');
  await expect(ligne.getByTestId('heures-prevues-devis')).toHaveCount(0);
  await expect(ligne).not.toContainText('TTC 0,00 €');
  await expect(ligne).not.toContainText('Acompte de');
  const enregistre = await o.devisParObjet(objet);
  expect([enregistre.lignes.length, enregistre.acompteExige, enregistre.abonnement?.totaux.periode]).toEqual([0, false, { totalHt: 19.9, totalTva: 3.98, totalTtc: 23.88 }]);

  // Signé (accepté) : le commercial ne gère pas les contrats récurrents, il ne voit pas « Créer l’abonnement » ; un devis
  // d'abonnement seul n'ouvre pas de chantier. L'administrateur, témoin, voit le bouton sur le même devis.
  await o.signer(enregistre.id);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(ligne).toContainText('Accepté');
  for (const action of ['Créer l’abonnement', 'Ouvrir le chantier']) await expect(ligne.getByRole('button', { name: action, exact: true })).toHaveCount(0);
  const pageAdmin = await connexion(admin);
  await pageAdmin.goto('/devis', { waitUntil: 'networkidle' });
  await expect(ligneDeListe(pageAdmin, objet).getByRole('button', { name: 'Créer l’abonnement', exact: true })).toBeVisible();
  await expect(ligneDeListe(pageAdmin, objet).getByRole('button', { name: 'Ouvrir le chantier', exact: true })).toHaveCount(0);
  // L'assistante technique gère aussi les contrats récurrents (gereLesContratsRecurrents, comme le serveur) : elle voit le bouton.
  // Écarte un bouton réservé à l'administration (isAdminRole au lieu de gereLesContratsRecurrents).
  const assistante = await o.compte('ASSISTANTE_TECHNIQUE', 'Assistante', suffixe);
  const pageAssistante = await connexion(assistante);
  await pageAssistante.goto('/devis', { waitUntil: 'networkidle' });
  await expect(ligneDeListe(pageAssistante, objet).getByRole('button', { name: 'Créer l’abonnement', exact: true })).toBeVisible();
});

// Les taux de la société sont réglés à d'autres valeurs que celles du brouillon (remise trimestrielle 5 %, augmentation 1 %) :
// le brouillon rouvert montre les siens, et non ceux des paramètres. Résumé après la modification (deux lignes du jeu A,
// trimestriel à 2,5 %) : 44,12 € + 94,97 € = 139,09 € HT, TVA 20 % 27,818 → 27,82 €, 166,91 € TTC. Lectures écartées : remise
// re-proposée à 5 % à l'ouverture (42,99 € + 94,97 € = 137,96 € HT, 165,55 € TTC) ; prix de période enregistré non renvoyé
// (44,12 € + 97,49 € = 141,61 € HT).
test('un brouillon avec abonnement se modifie : conditions et lignes retrouvées (taux du brouillon, pas ceux des paramètres ; ligneId et prix de période renvoyés), puis la case décochée retire l’abonnement', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const client = await creerClient(`K-5b brouillon ${suffixe}`, true);
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const objet = `Brouillon à modifier ${suffixe}`;
  const cree = await o.envoyer<{ id: string }>('post', '/devis', { clientId: client.id, objet, acompteExige: false, lignes: [PRIX_UNIQUE_API], abonnement: abonnementApi() });
  const idsEnregistres = (await o.devis(cree.id)).abonnement!.lignes.map((l) => l.id);
  expect(idsEnregistres).toHaveLength(2);
  await o.envoyer('put', '/parametres', { tauxRemiseTrimestrielle: '5', tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null, tauxAugmentationAbonnements: '1' });

  const page = await connexion(admin);
  await page.goto('/devis', { waitUntil: 'networkidle' });
  await ligneDeListe(page, objet).getByRole('button', { name: 'Modifier', exact: true }).click();
  const formulaire = formulaireDevis(page, 'Modifier le brouillon');
  await expect(caseAbonnement(formulaire)).toBeChecked();
  const bloc = blocAbonnement(formulaire);
  await expect(liste(bloc, 'Périodicité de facturation')).toHaveValue('3');
  await expect(liste(bloc, 'Terme')).toHaveValue('A_ECHOIR');
  await expect(champ.remise(bloc)).toHaveValue('2,5');
  await expect(champ.augmentation(bloc)).toHaveValue('2,75');
  await expect(liste(bloc, 'Engagement')).toHaveValue('AVEC');
  await expect(champ.dureeEngagement(bloc)).toHaveValue('12');
  await expect(liste(bloc, 'Reconduction tacite')).toHaveValue('OUI');
  await expect(champ.dureeReconduction(bloc)).toHaveValue('12');
  await expect(champ.preavis(bloc)).toHaveValue('1');
  await expect(champ.dateDebut(bloc)).toHaveValue(DEBUT_FR);
  const lignes = lignesAbonnement(formulaire);
  await expect(lignes).toHaveCount(2);
  await expect(zone(lignes.nth(0), 'Désignation')).toHaveValue('Télésurveillance');
  await expect(zone(lignes.nth(0), 'Quantité')).toHaveValue('0,5');
  await expect(zone(lignes.nth(0), 'Prix unitaire HT (€)')).toHaveValue('30,17');
  await expect(zone(lignes.nth(0), 'Unité (facultative)')).toHaveValue('mois');
  await expect(zone(lignes.nth(1), 'Quantité')).toHaveValue('1,5');
  await expect(zone(lignes.nth(1), 'Prix unitaire HT (€)')).toHaveValue('22,22');
  await expect(champ.prixPeriode(lignes.nth(1))).toHaveValue('63,31');
  await expect(zone(lignes.nth(1), 'Taux de TVA (%)')).toHaveValue('20');

  // Modification : préavis de deux mois, désignation de la première ligne.
  await champ.preavis(bloc).fill('2');
  await zone(lignes.nth(0), 'Désignation').fill('Télésurveillance 24 h sur 24');
  const [requete] = await Promise.all([requeteVers(page, 'PATCH', `/api/devis/${cree.id}`), formulaire.getByRole('button', { name: 'Enregistrer le brouillon', exact: true }).click()]);
  const corps = requete.postDataJSON() as { abonnement: CorpsAbonnement };
  expect(conditionsLues(corps.abonnement)).toEqual({
    periodicite: '3', terme: 'A_ECHOIR', tauxRemise: '2,5', tauxAugmentation: '2,75', engagement: '12', reconduction: true, dureeReconduction: '12', preavis: '2', dateDebutPrevue: DEBUT_FR,
  });
  expect(corps.abonnement.lignes.map((l) => [l.designation, l.ligneId, 'dateDebut' in l, l.prixPeriodeHt ?? null])).toEqual([
    ['Télésurveillance 24 h sur 24', idsEnregistres[0], false, null], ['Maintenance du détecteur', idsEnregistres[1], false, '63,31'],
  ]);
  const ligne = ligneDeListe(page, objet);
  await expect(ligne.getByTestId('abonnement-devis')).toHaveText(`Abonnement trimestriel à échoir : 166,91 € TTC par trimestre (139,09 € HT) · début le ${DEBUT_FR}`);
  const modifie = (await o.devis(cree.id)).abonnement!;
  expect([modifie.preavisMois, modifie.tauxRemise, modifie.tauxAugmentation, modifie.lignes.map((l) => [l.designation, l.prixPeriodeHt])]).toEqual([
    2, 2.5, 2.75, [['Télésurveillance 24 h sur 24', null], ['Maintenance du détecteur', 63.31]],
  ]);

  // La case décochée retire l'abonnement : la modification envoie `abonnement: null` ; les prix uniques restent.
  await ligne.getByRole('button', { name: 'Modifier', exact: true }).click();
  await expect(caseAbonnement(formulaire)).toBeChecked();
  await caseAbonnement(formulaire).uncheck();
  await expect(blocAbonnement(formulaire)).toHaveCount(0);
  await expect(lignesAbonnement(formulaire)).toHaveCount(0);
  const [retrait] = await Promise.all([requeteVers(page, 'PATCH', `/api/devis/${cree.id}`), formulaire.getByRole('button', { name: 'Enregistrer le brouillon', exact: true }).click()]);
  const corpsRetrait = retrait.postDataJSON() as Record<string, unknown>;
  expect('abonnement' in corpsRetrait && corpsRetrait.abonnement === null, `abonnement: null attendu, reçu ${JSON.stringify(corpsRetrait.abonnement)}`).toBeTruthy();
  await expect(ligne.getByTestId('abonnement-devis')).toHaveCount(0);
  await expect(ligne).toContainText('HT 90,00 € · TVA 18,00 € · TTC 108,00 €');
  const sansAbonnement = await o.devis(cree.id);
  expect([sansAbonnement.abonnement, sansAbonnement.lignes.length]).toEqual([null, 1]);
});

// Conversion (cadrage, section 4) : corps `{ cible: 'ABONNEMENT', titre, dateDebut?, regimeConsommateur? }`. Trois devis signés :
//  - client professionnel, début annoncé : date reprise et non envoyée, avertissement N-1040-8, régime choisi (« Non ») ;
//  - association, sans date annoncée : « Date de début (JJ-MM-AAAA) » exigée, vide, au plus tôt le jour de la signature (le jour
//    même, ici) ; régime proposé « Oui », modifiable ;
//  - particulier, début annoncé (obligatoire avant la signature) : régime imposé « Oui », désactivé, non envoyé ;
//  - témoin : un devis signé sans abonnement ne propose pas « Créer l’abonnement » (les autres conversions, si).
test('après signature, l’administrateur crée l’abonnement : date annoncée reprise avec l’avertissement, régime choisi ; sans date annoncée, date exigée ; régime imposé pour un particulier, proposé pour une association ; « Abonnement issu de ce devis » mène à la fiche du contrat récurrent ; un devis signé sans abonnement ne le propose pas', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const professionnel = await creerClient(`K-5b conversion ${suffixe}`, true);
  const association = await o.clientType('ASSOCIATION', `E2E K-5b association ${suffixe}`);
  const particulier = await o.clientType('PARTICULIER', `E2E K-5b Camille Martin ${suffixe}`);
  const devisSigne = async (clientId: string, objet: string, abonnement: object) => {
    const devis = await o.envoyer<{ id: string }>('post', '/devis', { clientId, objet, acompteExige: false, lignes: [PRIX_UNIQUE_API], abonnement });
    await o.signer(devis.id);
    return devis;
  };
  const objetPro = `Abonnement annoncé ${suffixe}`;
  const objetAsso = `Abonnement sans date ${suffixe}`;
  const objetParticulier = `Abonnement particulier ${suffixe}`;
  const devisPro = await devisSigne(professionnel.id, objetPro, abonnementApi());
  const devisAsso = await devisSigne(association.id, objetAsso, abonnementApi({ dateDebutPrevue: null }));
  const devisParticulier = await devisSigne(particulier.id, objetParticulier, abonnementApi());
  // Témoin (cadrage, section 4 : « cible `ABONNEMENT` proposée seulement si le devis porte un abonnement ») : devis signé sans
  // abonnement, du même client professionnel.
  const objetSansAbonnement = `Pose sans abonnement ${suffixe}`;
  const devisSansAbonnement = await o.envoyer<{ id: string }>('post', '/devis', { clientId: professionnel.id, objet: objetSansAbonnement, acompteExige: false, lignes: [PRIX_UNIQUE_API] });
  await o.signer(devisSansAbonnement.id);

  const page = await connexion(admin);
  await page.goto('/devis', { waitUntil: 'networkidle' });
  const dialogue = page.getByRole('dialog', { name: 'Créer l’abonnement du devis' });
  // Libellés qui peuvent porter une aide : désignés par leur début.
  const regime = liste(dialogue, /^Client consommateur ou non-professionnel/);
  const champLibelle = zone(dialogue, /^Libellé/);
  // Devis signé sans abonnement : les autres conversions sont proposées à l'administrateur, jamais « Créer l’abonnement ».
  const ligneSansAbonnement = ligneDeListe(page, objetSansAbonnement);
  await expect(ligneSansAbonnement.getByRole('button', { name: 'Créer le contrat', exact: true })).toBeVisible();
  await expect(ligneSansAbonnement.getByRole('button', { name: 'Créer l’abonnement', exact: true })).toHaveCount(0);
  const convertir = async (devisId: string) => {
    const [requete] = await Promise.all([requeteVers(page, 'POST', `/api/devis/${devisId}/convertir`), dialogue.getByRole('button', { name: 'Créer l’abonnement', exact: true }).click()]);
    await expect(dialogue).toHaveCount(0);
    return requete.postDataJSON() as Record<string, unknown>;
  };

  // 1. Client professionnel, début annoncé par le devis signé.
  const lignePro = ligneDeListe(page, objetPro);
  await lignePro.getByRole('button', { name: 'Créer l’abonnement', exact: true }).click();
  await expect(dialogue).toBeVisible();
  await expect(champLibelle).toHaveValue(objetPro);
  await expect(champLibelle).toHaveAttribute('name', 'titre');
  await expect(champLibelle).toHaveAttribute('maxlength', '200');
  await expect(dialogue).toContainText(`Début de l’abonnement : le ${DEBUT_FR}, date signée sur le devis.`);
  await expect(dialogue).toContainText(TEXTES.avertissement);
  await expect(dialogue.getByRole('textbox', { name: /^Date de début/ })).toHaveCount(0);
  await expect(regime).toHaveValue('');
  await expect(regime).toBeEnabled();
  await expect(regime.locator('option')).toHaveText(['Choisir…', 'Oui', 'Non']);
  const libelle = `Abonnement télésurveillance ${suffixe}`;
  await champLibelle.fill(libelle);
  // Régime exigé pour un client ni particulier ni association (cadrage, section 4 ; « exigé sinon », `lireRegimeConsommateur`) :
  // sans choix, le formulaire ne part pas et le devis reste sans abonnement. Écarte un régime laissé vide envoyé, ou pris à « Oui ».
  await expect(regime).toHaveAttribute('required', '');
  const envoisSansRegime: string[] = [];
  const surEnvoi = (r: Request) => { if (r.method() === 'POST' && new URL(r.url()).pathname === `/api/devis/${devisPro.id}/convertir`) envoisSansRegime.push(r.url()); };
  page.on('request', surEnvoi);
  await dialogue.getByRole('button', { name: 'Créer l’abonnement', exact: true }).click();
  expect(await regime.evaluate((e) => (e as HTMLSelectElement).validity.valueMissing), 'régime manquant signalé').toBe(true);
  await expect(dialogue).toBeVisible();
  page.off('request', surEnvoi);
  expect(envoisSansRegime, 'aucune conversion envoyée sans régime').toEqual([]);
  expect((await o.devis(devisPro.id)).conversions, 'aucune conversion écrite').toEqual([]);
  await regime.selectOption({ label: 'Non' });
  expect(await convertir(devisPro.id)).toEqual({ cible: 'ABONNEMENT', titre: libelle, regimeConsommateur: false });
  // La liste se recharge : la cible est affichée avec son lien, le bouton disparaît.
  await expect(lignePro).toContainText('Abonnement issu de ce devis');
  await expect(lignePro.getByRole('button', { name: 'Créer l’abonnement', exact: true })).toHaveCount(0);
  const cibles = Object.fromEntries((await o.devis(devisPro.id)).conversions.map((c) => [c.cibleType, c.cibleId]));
  expect(Object.keys(cibles)).toEqual(['ABONNEMENT']);
  const contrat = await o.lire<{ libelle: string; type: string; statut: string; dateDebut: string; regimeConsommateur: boolean; tauxRemise: number; preavisMois: number }>(`/contrats-recurrents/${cibles.ABONNEMENT}`);
  expect([contrat.libelle, contrat.type, contrat.statut, contrat.dateDebut, contrat.regimeConsommateur, contrat.tauxRemise, contrat.preavisMois])
    .toEqual([libelle, 'ABONNEMENT', 'ACTIF', `${AN}-03-01T00:00:00.000Z`, false, 2.5, 1]);
  const lien = lignePro.getByRole('link', { name: 'voir la fiche de l’abonnement' });
  await expect(lien).toHaveAttribute('href', `/contrats-recurrents/${cibles.ABONNEMENT}`);

  // 2. Association, sans date annoncée : date exigée (vide), régime proposé « Oui ».
  const ligneAsso = ligneDeListe(page, objetAsso);
  await ligneAsso.getByRole('button', { name: 'Créer l’abonnement', exact: true }).click();
  await expect(dialogue).toBeVisible();
  await expect(dialogue).not.toContainText('date signée sur le devis');
  await expect(dialogue).not.toContainText(TEXTES.avertissement);
  const dateDebut = dialogue.getByRole('textbox', { name: /^Date de début \(JJ-MM-AAAA\)/ });
  await expect(dateDebut).toHaveValue('');
  await expect(dateDebut).toHaveAttribute('required', '');
  await expect(dialogue).toContainText(TEXTES.aideDateConversion);
  await expect(regime).toHaveValue('OUI');
  await expect(regime).toBeEnabled();
  await expect(dialogue).toContainText(TEXTES.regimeAssociation);
  const jourSignature = dateDuJour();
  await dateDebut.fill(jourSignature);
  expect(await convertir(devisAsso.id)).toEqual({ cible: 'ABONNEMENT', titre: objetAsso, dateDebut: jourSignature, regimeConsommateur: true });
  await expect(ligneAsso).toContainText('Abonnement issu de ce devis');

  // 3. Particulier, début annoncé : régime imposé « Oui », désactivé, et non envoyé.
  const ligneParticulier = ligneDeListe(page, objetParticulier);
  await ligneParticulier.getByRole('button', { name: 'Créer l’abonnement', exact: true }).click();
  await expect(dialogue).toBeVisible();
  await expect(dialogue).toContainText(`Début de l’abonnement : le ${DEBUT_FR}, date signée sur le devis.`);
  await expect(regime).toHaveValue('OUI');
  await expect(regime).toBeDisabled();
  await expect(dialogue).toContainText(TEXTES.regimeParticulier);
  expect(await convertir(devisParticulier.id)).toEqual({ cible: 'ABONNEMENT', titre: objetParticulier });
  await expect(ligneParticulier).toContainText('Abonnement issu de ce devis');
  const contratParticulier = await o.lire<{ regimeConsommateur: boolean; dateDebut: string }>(`/contrats-recurrents/${(await o.devis(devisParticulier.id)).conversions[0].cibleId}`);
  expect([contratParticulier.regimeConsommateur, contratParticulier.dateDebut]).toEqual([true, `${AN}-03-01T00:00:00.000Z`]);

  // Le lien de la première conversion mène à la fiche du contrat récurrent.
  await lien.click();
  await expect(page).toHaveURL(new RegExp(`/contrats-recurrents/${cibles.ABONNEMENT}$`));
  await expect(page.getByRole('heading', { level: 1, name: libelle, exact: true })).toBeVisible();
});

// Règle 5 (cadrage, section 2, « Envoi » : « nouveau devis sans abonnement, clé `abonnement` absente ») : un devis à prix uniques
// créé sans toucher à la case, puis un second où la case est cochée puis décochée. Écarte `abonnement: null` envoyé à la création
// (réservé à la modification d'un brouillon qui en portait un) et un bloc décoché envoyé quand même.
test('nouveau devis sans abonnement, case jamais cochée ou cochée puis décochée : la clé « abonnement » n’est pas envoyée, et le devis enregistré n’en porte pas', async ({ connexion, request, session, creerClient }) => {
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  await o.envoyer('put', '/parametres', TAUX_SOCIETE);
  const client = await creerClient(`K-5b sans abonnement ${suffixe}`, true);
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const page = await connexion(admin);
  await page.goto('/devis', { waitUntil: 'networkidle' });
  for (const [cas, cocherPuisDecocher] of [['case jamais cochée', false], ['case cochée puis décochée', true]] as const) {
    const objet = `Pose seule ${cas} ${suffixe}`;
    const formulaire = formulaireDevis(page, 'Nouveau devis');
    await choisirClient(formulaire, client);
    await zone(formulaire, 'Objet').fill(objet);
    await zone(formulaire, 'Désignation').fill('Pose du transmetteur');
    await zone(formulaire, 'Qté').fill('2');
    await zone(formulaire, 'PU HT').fill('45');
    await zone(formulaire, 'TVA %').fill('20');
    if (cocherPuisDecocher) {
      await caseAbonnement(formulaire).check();
      await expect(blocAbonnement(formulaire)).toBeVisible();
      await caseAbonnement(formulaire).uncheck();
      await expect(blocAbonnement(formulaire)).toHaveCount(0);
      await expect(formulaire).not.toContainText(TEXTES.acompteHorsAbonnement);
    }
    const [requete] = await Promise.all([requeteVers(page, 'POST', '/api/devis'), formulaire.getByRole('button', { name: 'Créer le brouillon', exact: true }).click()]);
    const corps = requete.postDataJSON() as Record<string, unknown>;
    expect('abonnement' in corps, `${cas} : clé abonnement envoyée (${JSON.stringify(corps.abonnement)})`).toBe(false);
    await expect(ligneDeListe(page, objet)).toContainText('HT 90,00 € · TVA 18,00 € · TTC 108,00 €');
    await expect(ligneDeListe(page, objet).getByTestId('abonnement-devis')).toHaveCount(0);
    expect((await o.devisParObjet(objet)).abonnement, `${cas} : devis enregistré sans abonnement`).toBeNull();
  }
});

// Règle 6 (cadrage, section 2 : remise « préremplie depuis `GET /api/devis/taux-abonnement` pour la périodicité, re-proposée
// quand la périodicité ou le terme change, sauf saisie » ; augmentation « préremplie par le taux de la société ») : la lecture des
// taux est retenue le temps d'une saisie ; à son arrivée, la saisie reste. Deux ouvertures du bloc (la case décochée puis recochée
// relit les taux) : d'abord la remise saisie seule, l'augmentation non saisie servant de témoin de l'arrivée (2,75) ; puis
// l'augmentation saisie seule, la remise non saisie servant de témoin (2,5). Écarte des taux arrivés tard qui écrasent la saisie
// (remise 2,5 au lieu de 3, augmentation 2,75 au lieu de 4). « Sauf saisie » s'entend de cette arrivée tardive (lecture de Claude
// Code du 25-12-2026) ; un changement de périodicité ou de terme re-propose le taux de la société (test 1). En développement, React
// lance deux fois l'effet de lecture : toutes les lectures sont retenues, puis rendues ensemble.
test('taux de la société arrivés après la saisie : la remise saisie, puis l’augmentation saisie, sont gardées et envoyées telles quelles', async ({ connexion, request, session, creerClient }) => {
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  await o.envoyer('put', '/parametres', TAUX_SOCIETE);
  const client = await creerClient(`K-5b taux tardifs ${suffixe}`, true);
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const objet = `Taux tardifs ${suffixe}`;
  const page = await connexion(admin);
  let lectures = 0;
  let liberer = () => {};
  let retenue = Promise.resolve();
  const retenir = () => { retenue = new Promise<void>((resolve) => { liberer = resolve; }); };
  await page.route('**/api/devis/taux-abonnement', async (route) => { lectures += 1; await retenue; await route.continue(); });
  await page.goto('/devis', { waitUntil: 'networkidle' });
  const formulaire = formulaireDevis(page, 'Nouveau devis');
  await choisirClient(formulaire, client);
  await zone(formulaire, 'Objet').fill(objet);
  await zone(formulaire, 'Désignation').fill('Pose du transmetteur');
  await zone(formulaire, 'PU HT').fill('45');
  const bloc = blocAbonnement(formulaire);

  // 1. Remise saisie avant l'arrivée des taux ; l'augmentation, non saisie, reçoit le taux de la société.
  retenir();
  await caseAbonnement(formulaire).check();
  await expect.poll(() => lectures, { message: 'lecture des taux lancée et retenue' }).toBeGreaterThan(0);
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Trimestrielle' });
  await liste(bloc, 'Terme').selectOption({ label: 'À échoir' });
  await expect(champ.remise(bloc)).toHaveValue('');
  await expect(champ.augmentation(bloc)).toHaveValue('');
  await champ.remise(bloc).fill('3');
  liberer();
  await expect(champ.augmentation(bloc), 'témoin : taux arrivés').toHaveValue('2,75');
  await expect(champ.remise(bloc), 'remise saisie gardée à l’arrivée des taux').toHaveValue('3');

  // 2. Bloc rouvert : augmentation saisie avant l'arrivée des taux ; la remise, non saisie, reçoit le taux trimestriel.
  await caseAbonnement(formulaire).uncheck();
  const avant = lectures;
  retenir();
  await caseAbonnement(formulaire).check();
  await expect.poll(() => lectures, { message: 'taux relus et retenus à la réouverture du bloc' }).toBeGreaterThan(avant);
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Trimestrielle' });
  await liste(bloc, 'Terme').selectOption({ label: 'À échoir' });
  await expect(champ.augmentation(bloc)).toHaveValue('');
  await champ.augmentation(bloc).fill('4');
  liberer();
  await expect(champ.remise(bloc), 'témoin : taux arrivés').toHaveValue('2,5');
  await expect(champ.augmentation(bloc), 'augmentation saisie gardée à l’arrivée des taux').toHaveValue('4');

  await liste(bloc, 'Engagement').selectOption({ label: 'Sans engagement' });
  await champ.preavis(bloc).fill('0');
  await saisirLigne(lignesAbonnement(formulaire).first(), { designation: 'Télésurveillance', nature: 'Prestation', quantite: '1', prix: '30', tva: '20' });
  const [requete] = await Promise.all([requeteVers(page, 'POST', '/api/devis'), formulaire.getByRole('button', { name: 'Créer le brouillon', exact: true }).click()]);
  const corps = requete.postDataJSON() as { abonnement: CorpsAbonnement };
  expect([corps.abonnement.tauxRemise, corps.abonnement.tauxAugmentation]).toEqual(['2,5', '4']);
  // Enregistré : la liste rechargée montre son abonnement (30,00 € HT par mois, remise de 2,5 % : 87,75 € HT le trimestre).
  await expect(ligneDeListe(page, objet).getByTestId('abonnement-devis')).toHaveText('Abonnement trimestriel à échoir : 105,30 € TTC par trimestre (87,75 € HT)');
  const a = (await o.devisParObjet(objet)).abonnement!;
  expect([a.tauxRemise, a.tauxAugmentation]).toEqual([2.5, 4]);
});

// Règle 7 (cadrage, section 2 : « Cochée : un bloc `fieldset` de légende « Abonnement » ; décochée : l'abonnement est retiré du
// formulaire » ; « aucun champ prérempli sauf la remise et l'augmentation » ; augmentation « préremplie par le taux de la
// société » ; remise préremplie pour un abonnement remisable). Brouillon enregistré à 2,5 % de remise et 2,75 % d'augmentation,
// paramètres de la société à 5 % (trimestrielle) et 1 % : la case décochée puis recochée rouvre un bloc neuf (lecture retenue par
// Claude Code le 25-12-2026, code corrigé dans d6b20ec7), augmentation à 1 et remise trimestrielle à échoir à 5. Écarte : une augmentation laissée vide (le bloc recoché
// traité comme l'abonnement enregistré, dont l'augmentation n'est pas re-préremplie, sans pour autant reprendre ses valeurs) ;
// les valeurs enregistrées gardées dans un bloc qui se dit neuf.
test('brouillon avec abonnement, case décochée puis recochée : bloc neuf, sans condition reprise, augmentation et remise préremplies depuis les paramètres de la société', async ({ connexion, request, session, creerClient }) => {
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const client = await creerClient(`K-5b recoché ${suffixe}`, true);
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const objet = `Brouillon recoché ${suffixe}`;
  await o.envoyer('post', '/devis', { clientId: client.id, objet, acompteExige: false, lignes: [PRIX_UNIQUE_API], abonnement: abonnementApi() });
  await o.envoyer('put', '/parametres', { tauxRemiseTrimestrielle: '5', tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null, tauxAugmentationAbonnements: '1' });
  const page = await connexion(admin);
  await page.goto('/devis', { waitUntil: 'networkidle' });
  await ligneDeListe(page, objet).getByRole('button', { name: 'Modifier', exact: true }).click();
  const formulaire = formulaireDevis(page, 'Modifier le brouillon');
  await expect(champ.augmentation(blocAbonnement(formulaire))).toHaveValue('2,75');
  await caseAbonnement(formulaire).uncheck();
  await expect(blocAbonnement(formulaire)).toHaveCount(0);
  const relecture = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/devis/taux-abonnement');
  await caseAbonnement(formulaire).check();
  expect((await relecture).status(), 'taux relus à l’ouverture du bloc recoché').toBe(200);
  const bloc = blocAbonnement(formulaire);
  await expect(liste(bloc, 'Périodicité de facturation')).toHaveValue('');
  await expect(liste(bloc, 'Terme')).toHaveValue('');
  await expect(liste(bloc, 'Engagement')).toHaveValue('');
  await expect(champ.preavis(bloc)).toHaveValue('');
  await expect(champ.dateDebut(bloc)).toHaveValue('');
  await expect(lignesAbonnement(formulaire)).toHaveCount(1);
  await expect(zone(lignesAbonnement(formulaire).first(), 'Désignation')).toHaveValue('');
  await expect(champ.augmentation(bloc)).toHaveValue('1');
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Trimestrielle' });
  await liste(bloc, 'Terme').selectOption({ label: 'À échoir' });
  await expect(champ.remise(bloc)).toHaveValue('5');
});

// --- Audit des montants de K-5b (dca78d1b) ---

// Aperçu d'une ligne enregistrée dont le prix de période égale le prix prérempli : le corps renvoie ce prix (ligne gardée), donc
// l'aperçu chiffre ce que le serveur enregistrera. Brouillon à 2,6 % de remise, ligne 2 × 22,22 € au prix de période saisi 64,99 € ;
// remise ramenée à 2,5 % : le prérempli d'une unité devient 64,99 €. Serveur : 2 × 64,99 = 129,98 € ; et non 2 × 22,22 × 3 × 0,975
// = 129,987 → 129,99 €, ce que l'aperçu montrait en suivant la remise.
test('brouillon : l’aperçu d’une ligne enregistrée au prix de période égal au prérempli montre le montant enregistré', async ({ connexion, request, session, creerClient }) => {
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const client = await creerClient(`K-5b aperçu ${suffixe}`, true);
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const objet = `Aperçu prix enregistré ${suffixe}`;
  const cree = await o.envoyer<{ id: string }>('post', '/devis', { clientId: client.id, objet, acompteExige: false, lignes: [PRIX_UNIQUE_API], abonnement: abonnementApi({
    tauxRemise: '2,6', lignes: [{ designation: 'Détecteur', nature: 'PRESTATION', quantite: '2', prixUnitaireHt: '22,22', prixPeriodeHt: '64,99', tauxTva: '20' }],
  }) });
  const page = await connexion(admin);
  await page.goto('/devis', { waitUntil: 'networkidle' });
  await ligneDeListe(page, objet).getByRole('button', { name: 'Modifier', exact: true }).click();
  const formulaire = formulaireDevis(page, 'Modifier le brouillon');
  const bloc = blocAbonnement(formulaire);
  await champ.remise(bloc).fill('2,5');
  const ligne = lignesAbonnement(formulaire).first();
  await expect(champ.prixPeriode(ligne)).toHaveValue('64,99');
  await expect(ligne).toContainText(/Prix de la période : 129,98\s€ · Équivalent par mois : 43,33\s€ · Remise : 2,51\s%/);
  const [requete] = await Promise.all([requeteVers(page, 'PATCH', `/api/devis/${cree.id}`), formulaire.getByRole('button', { name: 'Enregistrer le brouillon', exact: true }).click()]);
  expect((requete.postDataJSON() as { abonnement: CorpsAbonnement }).abonnement.lignes[0].prixPeriodeHt).toBe('64,99');
  await expect(ligneDeListe(page, objet).getByTestId('abonnement-devis')).toHaveText(`Abonnement trimestriel à échoir : 155,98 € TTC par trimestre (129,98 € HT) · début le ${DEBUT_FR}`);
});

// Fiche du catalogue d'une ligne enregistrée : le serveur garde la copie d'une ligne reprise par son identifiant (K-5a-1, choix 6).
// Une autre fiche reprise, ou la fiche déliée, doit donc partir comme une ligne nouvelle : la référence enregistrée (et imprimée)
// est celle que l'écran montrait. Une ligne restée sur sa fiche, même désactivée depuis, garde sa copie.
test('brouillon : fiche du catalogue reprise ou déliée sur une ligne enregistrée, référence enregistrée conforme à l’écran ; ligne restée sur sa fiche désactivée, copie gardée', async ({ connexion, request, session, creerClient }) => {
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const fiche = (lettre: string) => o.envoyer<{ id: string; reference: string; nom: string }>('post', '/catalogue/prestations', { reference: `K5B-${lettre}-${suffixe}`, nom: `Fiche ${lettre} ${suffixe}`, prixVenteHt: '80', tauxTva: '20' });
  const [a, b, c] = [await fiche('A'), await fiche('B'), await fiche('C')];
  const client = await creerClient(`K-5b fiches ${suffixe}`, true);
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const objet = `Fiches reprises ${suffixe}`;
  const repriseDe = (f: { id: string; nom: string }) => ({ designation: f.nom, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '10', tauxTva: '20', catalogueFamille: 'prestations', catalogueId: f.id });
  const cree = await o.envoyer<{ id: string }>('post', '/devis', { clientId: client.id, objet, acompteExige: false, lignes: [PRIX_UNIQUE_API], abonnement: abonnementApi({ lignes: [repriseDe(a), repriseDe(a), repriseDe(c)] }) });
  const resp = await request.delete(`${api}/catalogue/prestations/${c.id}`, { headers: o.headers });
  expect(resp.ok(), `fiche C désactivée : ${resp.status()}`).toBeTruthy();
  const page = await connexion(admin);
  await page.goto('/devis', { waitUntil: 'networkidle' });
  await ligneDeListe(page, objet).getByRole('button', { name: 'Modifier', exact: true }).click();
  const formulaire = formulaireDevis(page, 'Modifier le brouillon');
  const lignes = lignesAbonnement(formulaire);
  await zone(lignes.nth(0), 'Reprendre une fiche du catalogue (facultatif)').fill(b.reference);
  await lignes.nth(0).getByRole('button', { name: new RegExp(`^${b.nom}`) }).click();
  await expect(lignes.nth(0)).toContainText(`Copiée du catalogue · Réf. ${b.reference}`);
  await lignes.nth(1).getByRole('button', { name: 'Délier de la fiche', exact: true }).click();
  await expect(lignes.nth(1)).not.toContainText('Copiée du catalogue');
  await zone(lignes.nth(2), 'Désignation').fill(`${c.nom} modifiée`);
  await formulaire.getByRole('button', { name: 'Enregistrer le brouillon', exact: true }).click();
  await expect(ligneDeListe(page, objet).getByTestId('abonnement-devis')).toBeVisible();
  const enregistre = (await o.devis(cree.id)).abonnement!.lignes as unknown as { designation: string; reference: string | null; catalogueId: string | null }[];
  expect(enregistre.map((l) => [l.designation, l.reference, l.catalogueId])).toEqual([
    [b.nom, b.reference, b.id], [a.nom, null, null], [`${c.nom} modifiée`, c.reference, c.id],
  ]);
});

// Remise d'un brouillon rouvert (cadrage : « re-proposée quand la périodicité ou le terme change ») : un terme changé re-propose
// le taux de la société, même si la périodicité reste celle du brouillon ; revenir à la périodicité et au terme du brouillon rend
// sa remise. Écarte la lecture « le brouillon garde sa remise tant que sa périodicité ne change pas » (brouillon trimestriel à
// terme échu, sans remise : passé à échoir, 5 % proposé, et non vide).
test('brouillon rouvert : un terme changé re-propose la remise de la société ; revenir aux conditions du brouillon rend sa remise', async ({ connexion, request, session, creerClient }) => {
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const client = await creerClient(`K-5b terme ${suffixe}`, true);
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const echu = `Brouillon échu ${suffixe}`;
  const aEchoir = `Brouillon à échoir ${suffixe}`;
  await o.envoyer('post', '/devis', { clientId: client.id, objet: echu, acompteExige: false, lignes: [PRIX_UNIQUE_API], abonnement: abonnementApi({ terme: 'ECHU', tauxRemise: null, lignes: [abonnementApi().lignes[0]] }) });
  await o.envoyer('post', '/devis', { clientId: client.id, objet: aEchoir, acompteExige: false, lignes: [PRIX_UNIQUE_API], abonnement: abonnementApi({ lignes: [abonnementApi().lignes[0]] }) });
  await o.envoyer('put', '/parametres', { tauxRemiseTrimestrielle: '5', tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: '8', tauxAugmentationAbonnements: '1' });
  const page = await connexion(admin);
  await page.goto('/devis', { waitUntil: 'networkidle' });
  const formulaire = formulaireDevis(page, 'Modifier le brouillon');
  const bloc = blocAbonnement(formulaire);

  const taux = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/devis/taux-abonnement');
  await ligneDeListe(page, echu).getByRole('button', { name: 'Modifier', exact: true }).click();
  await taux;
  await expect(champ.remise(bloc)).toHaveCount(0);
  await liste(bloc, 'Terme').selectOption({ label: 'À échoir' });
  await expect(champ.remise(bloc), 'terme changé : taux trimestriel de la société').toHaveValue('5');
  const [requete] = await Promise.all([requeteVers(page, 'PATCH', /^\/api\/devis\/[^/]+$/), formulaire.getByRole('button', { name: 'Enregistrer le brouillon', exact: true }).click()]);
  expect((requete.postDataJSON() as { abonnement: CorpsAbonnement }).abonnement.tauxRemise).toBe('5');

  const taux2 = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/devis/taux-abonnement');
  await ligneDeListe(page, aEchoir).getByRole('button', { name: 'Modifier', exact: true }).click();
  await taux2;
  await expect(champ.remise(bloc)).toHaveValue('2,5');
  await liste(bloc, 'Terme').selectOption({ label: 'Échu' });
  await liste(bloc, 'Terme').selectOption({ label: 'À échoir' });
  await expect(champ.remise(bloc), 'retour aux conditions du brouillon : sa remise').toHaveValue('2,5');
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Annuelle' });
  await expect(champ.remise(bloc), 'périodicité changée : taux annuel de la société').toHaveValue('8');
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Trimestrielle' });
  await expect(champ.remise(bloc), 'retour aux conditions du brouillon : sa remise').toHaveValue('2,5');
});

// Remise saisie avant l'arrivée des taux, puis périodicité changée : la saisie ne vaut plus (cadrage : re-proposée au changement
// de périodicité), et les taux arrivés ensuite remplissent la remise de la nouvelle périodicité (comme la création d'un contrat,
// audit des montants de #790). Écarte une remise laissée vide, alors que l'aide la dit proposée.
test('taux arrivés après une remise saisie puis une périodicité changée : la remise de la nouvelle périodicité est proposée', async ({ connexion, request, session, creerClient }) => {
  const o = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  await o.envoyer('put', '/parametres', TAUX_SOCIETE);
  const client = await creerClient(`K-5b taux tardifs 2 ${suffixe}`, true);
  const admin = await o.compte('ADMIN', 'Administrateur', suffixe);
  const page = await connexion(admin);
  let liberer = () => {};
  const retenue = new Promise<void>((resolve) => { liberer = resolve; });
  let lectures = 0;
  await page.route('**/api/devis/taux-abonnement', async (route) => { lectures += 1; await retenue; await route.continue(); });
  await page.goto('/devis', { waitUntil: 'networkidle' });
  const formulaire = formulaireDevis(page, 'Nouveau devis');
  await choisirClient(formulaire, client);
  await caseAbonnement(formulaire).check();
  await expect.poll(() => lectures, { message: 'lecture des taux lancée et retenue' }).toBeGreaterThan(0);
  const bloc = blocAbonnement(formulaire);
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Trimestrielle' });
  await liste(bloc, 'Terme').selectOption({ label: 'À échoir' });
  await champ.remise(bloc).fill('3');
  await liste(bloc, 'Périodicité de facturation').selectOption({ label: 'Annuelle' });
  await expect(champ.remise(bloc)).toHaveValue('');
  liberer();
  await expect(champ.augmentation(bloc), 'témoin : taux arrivés').toHaveValue('2,75');
  await expect(champ.remise(bloc), 'remise annuelle de la société proposée').toHaveValue('7,5');
});
