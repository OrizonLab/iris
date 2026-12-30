import { randomInt } from 'node:crypto';
import { createRequire } from 'node:module';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (i), sous-lot I-1b : écrans des plans commerciaux. Cadrage sur #1080, commentaire 8119647535 (version 1, points 1 à 8) et
// commentaire 8119895043 (version 2, corrections du contrôle de cohérence : B1 à B4, M3, M4, M6, M8, M10). Réponses de Nelson du
// 27-12-2026 (commentaire 8116943887 de #1080) : Q-I-1 « Règles actuelles, versions datées », Q-I-3 « Un seul jour pour la
// société », Q-I-5 « CA à la commande, marge sinon », Q-I-11 « Oui, telles quelles » (règles 2, 10 et 14 de la section 5 de
// #1080). API d'I-1a (#1081), inchangée : GET et écritures de /api/plans-commerciaux, GET /api/plans-commerciaux/mon-plan.
//
// Parcours critique (règle 2 de la méthode : droits, montants de la rémunération, journal), dans Chromium. Trois tests, chacun avec
// ses données (préfixe TEST et suffixe unique) : aucun ne dépend d'un autre fichier ni d'un autre test. Le fait générateur et le
// jour de coupure, réglages de la société, sont relus au départ et rétablis à la fin de chaque test. Les dates d'effet partent du
// jour de la société relu par l'API (champ `jour`) ; les parcours ne chevauchent pas minuit (horsDuPassageDeMinuit). Notation :
// J0 le jour de la société, Jn le jour J0 + n.
//
// Sous-lot I-2a-1 (cadrage d'I-2a sur #1080, commentaires 8133709552 et 8133946390) : réponse de Nelson du 27-12-2026 à Q-I-15,
// « Non, au plus tôt le lendemain ». Une version, une attribution ou un retrait prend effet au plus tôt à J1 : les formulaires
// proposent J1, le jour même est refusé (textes nouveaux) et l'aide de la date d'effet reprend la réserve A de l'avis de
// l'expert-comptable du 27-12-2026. Un plan ou une attribution « en vigueur aujourd'hui » figure un élément enregistré avant le
// lot, qui reste (règle 4 de la méthode) : créé à J1 par l'API, puis ramené à J0 en SQL direct, en mode réplica limité à la
// transaction (SET LOCAL : aucun réglage global de la base partagée), comme les tests du serveur.
//
// Sous-lot I-3d (cadrage d'I-3, version 2, #1080 commentaire 8157037985, § 2 ; consigne de Claude Code du 28-12-2026, commit de code
// 8fd901ff) : alerte au changement du jour de coupure (réponse de Nelson du 27-12-2026 à Q-I-19, « Mois ajusté, objectifs entiers » :
// « Le mois va jusqu'à la nouvelle coupure ; une alerte le signale au changement ») et mention d'accord dans les alertes des réglages ;
// aides de la date d'effet réécrites (réserve A, Q-I-20 « Ceux du premier jour du mois »), une par formulaire ; règles du calcul
// (fait générateur, mois de commission, base des barèmes, montants bruts, phrase R-1106-2 (d), base figée) dans l'onglet et dans
// « Mon plan » ; primes dites brutes (M12 du contrôle d'I-1). Commit de code 32be7488 (R-1102-4 (d) de l'avis de l'expert-comptable
// sur #1102 : « L'alerte au changement doit donner la durée ») : avec un mois arrêté, l'alerte donne le premier mois ouvert, ses
// dates et sa durée, d'après le dernier arrêté rendu par GET /api/plans-commerciaux. Le premier test pose, sur une base sans arrêté,
// l'arrêté de 01-2001 par l'API (mois sans affaire, plus ancien que toute donnée des autres fichiers, comme commissions-ecran.spec.ts) ;
// sur une base qui en a déjà un, il lit le dernier : l'attendu se calcule depuis ce dernier arrêté, quel que soit l'ordre des fichiers.

// Textes de l'écran (client/src/lib/plansCommerciaux.ts, PlansCommerciaux.tsx) et du serveur (server/src/domaines/
// plansCommerciaux/metier.ts), recopiés : un changement de texte se voit ici.
const TEXTE_SANS_CALCUL = 'Aucune commission calculée pour l’instant : le calcul selon les plans commerciaux n’est pas encore disponible.';
const MENTION_ATTRIBUTION = 'Attribuer un plan ne remplace pas l’accord écrit du salarié sur sa rémunération.';
const MENTION_VERSION = 'Une nouvelle version change la rémunération des commerciaux qui ont ce plan : elle ne remplace pas leur accord écrit.';
// Sous-lot I-3d : une aide par formulaire (version, attribution) ; textes de R-1118-1 de l'avis sur #1118 (mois de transition), avec
// « Ses barèmes valent » pour la version et, pour l'attribution, la règle de Q-I-17 (commit 68a0f357).
const AIDE_DATE_EFFET_VERSION = 'Les objectifs et les primes d’un mois de commission sont ceux de la version en vigueur le premier jour de ce mois (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure ; après un changement du jour de coupure, le premier mois ouvert commence le lendemain du dernier jour arrêté) : une version datée en cours de mois ne les change qu’à partir du mois suivant. Ses barèmes valent pour les affaires dont le devis est signé (à défaut, le chantier créé) à partir de sa date.';
const AIDE_DATE_EFFET_ATTRIBUTION = 'Les objectifs et les primes d’un mois de commission sont ceux du plan attribué le premier jour de ce mois (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure ; après un changement du jour de coupure, le premier mois ouvert commence le lendemain du dernier jour arrêté) : un plan attribué en cours de mois ne les change qu’à partir du mois suivant. Ses barèmes valent pour les affaires dont le devis est signé (à défaut, le chantier créé) à partir de sa date ; une affaire dont le devis est signé sans plan attribué suit le plan en vigueur à son fait générateur.';
// Sous-lot I-3d : alerte au changement du jour de coupure (Q-I-19, R-1102-4 (d)), mention d'accord, phrases du plan écrit (R-1106-2
// (d) de l'avis sur #1106, précisé par l'avis sur #1118, § 3.3 ; base figée, avis sur #1102, § 4.1).
const ALERTE_COUPURE_SANS_ARRETE = 'Aucun mois n’est encore arrêté : tous les mois de commission suivront la nouvelle coupure.';
const MENTION_REGLAGES = 'Ce changement touche la rémunération de tous les commerciaux : il ne remplace pas leur accord écrit.';
const TEXTE_COMMISSION_DU_MOIS = 'La commission d’un mois se calcule sur toutes les affaires dont le fait générateur tombe dans ce mois, y compris celles connues après son arrêté, pertes déduites ; celles-ci sont payées au premier mois ouvert par un complément égal à la différence, si elle est positive, entre ce calcul et les montants déjà arrêtés pour ce mois (arrêté et compléments antérieurs) ; les régularisations restent à part.';
// Ligne des règles du calcul montrée seulement à la commande (commit 68a0f357 ; N1 du contrôle de cohérence de #1118).
const OBJECTIF_MARGE_COMMANDE = 'sans effet, aucune prime : le fait générateur est la commande';
const TEXTE_BASE_FIGEE = 'La base de chaque affaire est prise au moment de l’arrêté : les avoirs et coûts saisis ensuite ne la changent plus.';
const ALERTE_GENERALE = 'Ce changement vaut à partir du premier mois ouvert ; une affaire n’est comptée qu’une fois.';
const ALERTE_NATURE = 'La base des commissions change de nature (CA HT à la commande, marge sinon) : revoyez les plans.';
const LECTURE_SEULE = 'Seul un super administrateur modifie les plans et leurs réglages.';
const PROPRE_PLAN = 'Votre propre plan s’attribue ou se change par un autre super administrateur.';
const REFUS_JOUR_COUPURE = 'Le jour de coupure est un jour du mois de 1 à 28, ou vide.';
const REFUS_VERSION_PASSEE = 'Une version prend effet au plus tôt demain : un plan ne change ni rétroactivement ni le jour même.';
const REFUS_VERSION_MEME_JOUR = 'Ce plan a déjà une version qui prend effet ce jour-là.';
const REFUS_VERSION_SOI = 'Ce plan vous est attribué, aujourd’hui ou à une date à venir : un autre super administrateur doit en changer les versions.';
const REFUS_PLAN_ATTRIBUE = 'Ce plan est attribué à un commercial, aujourd’hui ou à une date à venir : attribuez-lui un autre plan avant de le désactiver.';
const REFUS_PLAN_DESACTIVE = 'Ce plan est désactivé : réactivez-le d’abord.';
const REFUS_ATTRIBUTION_PASSEE = 'Une attribution prend effet au plus tôt demain : un changement de plan n’est ni rétroactif ni du jour même.';
const REFUS_ATTRIBUTION_MEME_JOUR = 'Ce commercial a déjà une attribution qui prend effet ce jour-là.';
// Boutons d'action de l'onglet, tous réservés au super administrateur (cadrage v1, point 1).
const BOUTONS_ACTION = ['Nouveau plan', 'Nouvelle version', 'Copier', 'Renommer', 'Désactiver', 'Réactiver', 'Supprimer cette version', 'Supprimer', 'Attribuer', 'Enregistrer les réglages'];

// Montants au format français (fmtMontantDocument) : espace fine insécable U+202F des milliers, espace ordinaire avant « € ».
// `toHaveText` avec une chaîne ramène toute espace à l'espace ordinaire : une expression ancrée compare le texte exact.
const F = '\u202f';
const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactement = (texte: string) => new RegExp(`^${echapper(texte)}$`);

type Tranche = { plafond: number | null; taux: number };
type Contenu = { baremeStandard: Tranche[]; baremeReduit: Tranche[]; objectifCaMensuel: number; primeObjectifCa: number; objectifMargeMensuel: number; primeObjectifMarge: number; primeSuiviAdministratif: number };
type Version = Contenu & { id: string; dateEffet: string };
type Plan = { id: string; nom: string; actif: boolean; versions: Version[] };
type Attribution = { id: string; dateEffet: string; commercial: { id: string; name: string }; plan: { id: string; nom: string } | null };
// `commercialObligatoireDevis` : réglage du sous-lot I-1c, désactivé pour tous les parcours par la préparation commune (fixtures.ts).
// `dernierArrete` : dernier mois arrêté, clé et dernier jour (sous-lot I-3d, commit 32be7488).
type DernierArrete = { mois: string; dernierJour: string } | null;
type Etat = { jour: string; reglages: { faitGenerateur: string | null; jourCoupure: number | null; commercialObligatoireDevis: boolean }; dernierArrete: DernierArrete; plans: Plan[]; attributions: Attribution[]; commerciaux: { id: string; name: string; actif: boolean }[] };
type Compte = { id: string; name: string; email: string };

const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
const fr = (iso: string) => iso.split('-').reverse().join('-');
// Alerte attendue au changement du jour de coupure (Q-I-19, R-1102-4 (d)) : sans arrêté, le texte sans arrêté ; sinon le premier
// mois ouvert, clé qui suit le dernier arrêté (MM-AAAA), du lendemain du dernier jour arrêté à la coupure saisie (ou à la fin du mois
// sans coupure), durée bornes comprises. Sur une base neuve, après l'arrêté de 01-2001 posé par le premier test : coupure 20 → « 02-2001,
// ira du 01-02-2001 au 20-02-2001, soit 20 jours » ; 15 → 15 jours ; vide → « au 28-02-2001, soit 28 jours ».
function alerteCoupureAttendue(dernier: DernierArrete, coupure: number | null): string {
  if (!dernier) return ALERTE_COUPURE_SANS_ARRETE;
  const [a, m] = dernier.mois.split('-').map(Number);
  const cle = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
  const du = decaler(dernier.dernierJour, 1);
  const au = `${cle}-${String(coupure ?? new Date(Date.UTC(Number(cle.slice(0, 4)), Number(cle.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`;
  const jours = Math.round((Date.parse(`${au}T00:00:00Z`) - Date.parse(`${du}T00:00:00Z`)) / 86_400_000) + 1;
  return `Avec ce réglage, le premier mois ouvert, ${fr(cle)}, ira du ${fr(du)} au ${fr(au)}, soit ${jours} jour${jours > 1 ? 's' : ''} ; ses objectifs restent entiers. Les mois suivants suivront la nouvelle coupure ; les mois arrêtés, et ceux qui précèdent le premier arrêté, gardent leurs dates.`;
}

function clientApi(request: APIRequestContext, token: string) {
  return async <T>(methode: 'get' | 'post' | 'put' | 'patch' | 'delete', chemin: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return (reponse.status() === 204 ? null : await reponse.json()) as T;
  };
}

// Éléments du jour enregistrés avant le sous-lot I-2a-1 (voir l'en-tête) : SQL direct sur la base des parcours, pilote PostgreSQL
// du serveur (même procédé que astreintes.spec.ts), mode réplica limité à la transaction.
type ClientPg = { connect(): Promise<void>; query(texte: string, valeurs?: unknown[]): Promise<{ rowCount: number | null }>; end(): Promise<void> };
const { Client } = createRequire(new URL('../../../server/package.json', import.meta.url))('pg') as { Client: new (config: { connectionString: string }) => ClientPg };
async function enReplica(texte: string, valeurs: unknown[]) {
  expect(process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL vise la base des parcours').toBeTruthy();
  const pg = new Client({ connectionString: String(process.env.E2E_DATABASE_URL || '') });
  await pg.connect();
  try {
    await pg.query('BEGIN');
    await pg.query('SET LOCAL session_replication_role = replica');
    const { rowCount } = await pg.query(texte, valeurs);
    expect(rowCount, texte).toBe(1);
    await pg.query('COMMIT');
  } catch (erreur) {
    await pg.query('ROLLBACK').catch(() => undefined);
    throw erreur;
  } finally {
    await pg.end();
  }
}
// Première version (seule à la création) d'un plan ramenée au jour même ; attribution du jour d'un plan, au nom de l'auteur du plan.
const versionAuJour = (versionId: string, j0: string) => enReplica('UPDATE "VersionPlanCommercial" SET "dateEffet" = $2::date WHERE "id" = $1', [versionId, j0]);
const attributionDuJour = (commercialId: string, planId: string, j0: string) => enReplica(
  'INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") SELECT gen_random_uuid(), $1, $2, $3::date, "createdById" FROM "PlanCommercial" WHERE "id" = $2',
  [commercialId, planId, j0],
);

// Réglages des commissions sur contrats (sous-lot I-4a) que le formulaire envoie quand ils restent à « Aucune », et case de la
// rétractation (sous-lot I-4b-1, réponse de Nelson C-5 du 30-12-2026 « Selon une case du plan »), décochée par défaut.
const SANS_RECURRENTES = {
  recurrentAbonnementMode: 'AUCUNE', recurrentAbonnementValeur: null, recurrentLocationMode: 'AUCUNE', recurrentLocationValeur: null,
  retractationAnnuleCommission: false,
};

const contenu = (standard: Tranche[], reduit: Tranche[], montants: [number, number, number, number, number]): Contenu => ({
  baremeStandard: standard, baremeReduit: reduit, objectifCaMensuel: montants[0], primeObjectifCa: montants[1], objectifMargeMensuel: montants[2],
  primeObjectifMarge: montants[3], primeSuiviAdministratif: montants[4],
});

// Valeur affichée d'un libellé du contenu d'une version (ContenuVersion : liste <dt>/<dd>).
const valeur = (portee: Locator, libelle: string) => portee.locator('dt').filter({ hasText: exactement(libelle) }).locator('xpath=following-sibling::dd[1]');
async function ouvrirOnglet(page: Page) {
  await page.goto('/admin', { waitUntil: 'networkidle' });
  const chargement = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/plans-commerciaux' && r.request().method() === 'GET');
  await page.getByRole('button', { name: 'Plans commerciaux', exact: true }).click();
  expect((await chargement).ok()).toBeTruthy();
  await expect(page.getByRole('form', { name: 'Réglages des commissions' })).toBeVisible();
}
const sectionPlan = (page: Page, nom: string) => page.getByRole('region', { name: `Plan ${nom}`, exact: true });
const ligneVersion = (section: Locator, jour: string) => section.locator('li').filter({ hasText: `À partir du ${fr(jour)}` });
// Carte d'un titre : le plus proche ancêtre de classe « card » du titre.
const carte = (page: Page, titre: string) => page.getByRole('heading', { name: titre, exact: true }).locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " card ")][1]');
const carteAttributions = (page: Page) => carte(page, 'Attributions');
const ligneCommercial = (page: Page, nom: string) => carteAttributions(page).locator('tbody tr').filter({ hasText: nom });
const bareme = (formulaire: Locator, titre: string) => formulaire.locator('div.p-4.rounded.border').filter({ hasText: titre });
// Règles du calcul (ReglesCalculCommissions, sous-lot I-3d) : section titrée, valeurs en <dt>/<dd>, puis les deux phrases du plan écrit.
// Base « avoirs partiels déduits » (Q-I-18, avis sur #1118, § 3.4) ; ligne « Objectif de marge » à la commande seulement, où il est
// sans effet (calcul.ts), absente pour un autre fait générateur.
async function verifierRegles(regles: Locator, attendu: { faitGenerateur: string; mois: string; base: string }) {
  await expect(regles).toBeVisible();
  await expect(valeur(regles, 'Fait générateur')).toHaveText(exactement(attendu.faitGenerateur));
  await expect(valeur(regles, 'Mois de commission')).toHaveText(exactement(attendu.mois));
  await expect(valeur(regles, 'Base et plafonds des barèmes')).toHaveText(exactement(attendu.base));
  if (attendu.faitGenerateur === 'Commande') await expect(valeur(regles, 'Objectif de marge')).toHaveText(exactement(OBJECTIF_MARGE_COMMANDE));
  else await expect(regles.locator('dt').filter({ hasText: exactement('Objectif de marge') }), `pas d’objectif de marge sans effet : ${attendu.faitGenerateur}`).toHaveCount(0);
  await expect(regles.getByText(OBJECTIF_MARGE_COMMANDE, { exact: true })).toHaveCount(attendu.faitGenerateur === 'Commande' ? 1 : 0);
  await expect(valeur(regles, 'Commissions et primes')).toHaveText(exactement('montants bruts'));
  await expect(regles.locator('li')).toHaveText([exactement(TEXTE_COMMISSION_DU_MOIS), exactement(TEXTE_BASE_FIGEE)]);
}

test.describe('Plans commerciaux (lot (i), I-1b)', () => {
  let reglagesInitiaux: Etat['reglages'] | null = null;
  test.afterEach(async ({ request, session }) => {
    if (!reglagesInitiaux) return;
    const appel = clientApi(request, session.token);
    await appel('put', '/plans-commerciaux/reglages', reglagesInitiaux);
    reglagesInitiaux = null;
  });

  // Cadrage v1, points 1 à 4 et 8 ; v2, B1, B3, B4, M3, M4, M8. Le super administrateur est un compte « aussi commercial » (case
  // des types ADMIN et SUPERADMIN), ouvert pour le test : le serveur lui refuse ce qui touche à sa propre rémunération (choix 8 de
  // #1081 et R1 de son audit de cohérence), et l'écran ne le propose pas (cadrage v1, point 4 ; v2, B1 : son plan est signalé
  // « vous »). Un autre super administrateur (l'accès de secours) lui attribue un plan, par l'API.
  test('super administrateur : réglages et alertes de la règle 2 et du jour de coupure avec la mention d’accord une seule fois, règles du calcul à reprendre dans le plan écrit selon les réglages enregistrés, plan créé au format français, primes brutes, aides de la date d’effet de la version et de l’attribution, nouvelle version avec sa mention, copie préremplie, version à venir supprimée (jamais la première), renommage, désactivation, attribution datée avec la mention de la règle 14, refus du serveur affichés tels quels, son propre compte « aussi commercial » non proposé, journal en français', async ({ request, session, connexion }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const secours = clientApi(request, session.token);
    const s = `${Date.now()}-${randomInt(1_000_000)}`;
    const etatInitial = await secours<Etat>('get', '/plans-commerciaux');
    reglagesInitiaux = etatInitial.reglages;
    const j0 = etatInitial.jour;
    // Au moins un mois arrêté (voir l'en-tête) : sur une base sans arrêté, 01-2001, à la commande, mois civil (fait générateur exigé
    // par l'arrêté, retiré juste après) ; le dernier arrêté donne l'alerte au changement du jour de coupure (commit 32be7488).
    let dernierArrete = etatInitial.dernierArrete;
    if (!dernierArrete) {
      await secours('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
      await secours('post', '/commissions/arretes', { mois: '2001-01' });
      dernierArrete = (await secours<Etat>('get', '/plans-commerciaux')).dernierArrete;
      expect(dernierArrete, 'arrêté de 01-2001 rendu par GET /api/plans-commerciaux').toEqual({ mois: '2001-01', dernierJour: '2001-01-31' });
    }
    // Premier réglage : le fait générateur part vide (installation), pour voir qu'aucune alerte ne s'affiche.
    await secours('put', '/plans-commerciaux/reglages', { faitGenerateur: null, jourCoupure: null });
    const { libelleBaremeReduit } = await secours<{ libelleBaremeReduit: string }>('get', '/parametres/remuneration');
    const libelleReduit = libelleBaremeReduit || 'Barème réduit';
    const moi = await secours<Compte>('post', '/users', { email: `test.plans.sa.${s}@iris.test`, name: `TEST Super commercial ${s}`, role: 'SUPERADMIN', estCommercial: true });
    const commercial = await secours<Compte>('post', '/users', { email: `test.plans.com.${s}@iris.test`, name: `TEST Commercial Atlantique ${s}`, role: 'COMMERCIAL' });
    // Commercial désactivé : listé « (désactivé) », jamais proposé à l'attribution (le serveur le refuserait : 400).
    const inactif = await secours<Compte>('post', '/users', { email: `test.plans.inactif.${s}@iris.test`, name: `TEST Commercial désactivé ${s}`, role: 'COMMERCIAL' });
    await secours('patch', `/users/${inactif.id}/actif`, { actif: false });
    // Plan dont toutes les versions sont à venir (J10, puis J50) : copie préremplie de la première à venir (M3).
    const futur = await secours<Plan>('post', '/plans-commerciaux', { nom: `TEST Plan Futur ${s}`, version: { dateEffet: fr(decaler(j0, 10)), ...contenu([{ plafond: 3000, taux: 2.5 }], [{ plafond: null, taux: 1 }], [1111.11, 22, 333, 44, 5]) } });
    await secours('post', `/plans-commerciaux/${futur.id}/versions`, { dateEffet: fr(decaler(j0, 50)), ...contenu([{ plafond: 9000, taux: 9 }], [{ plafond: null, taux: 9 }], [9999, 99, 999, 99, 9]) });

    const page = await connexion(moi);
    const fenetres: string[] = [];
    page.on('dialog', (fenetre) => { fenetres.push(fenetre.message()); void fenetre.accept(); });
    await ouvrirOnglet(page);
    // Texte transitoire d'I-1b retiré de l'onglet depuis I-3a : le calcul selon les plans est lu sur la page « Commissions ».
    await expect(page.getByText(TEXTE_SANS_CALCUL)).toHaveCount(0);

    // 1. Réglages (cadrage v1, point 2 ; v2, B3 et M4) : fait générateur et jour de coupure enregistrés ensemble ; « Non réglé »
    // proposé ; aucune alerte au premier réglage ; ensuite, la générale à tout changement, celle de la nature en plus en quittant
    // « Commande » (Q-I-5).
    const reglages = page.getByRole('form', { name: 'Réglages des commissions' });
    const fait = reglages.getByLabel('Fait générateur', { exact: true });
    const coupure = reglages.getByLabel('Jour de coupure (1 à 28 ; vide : mois civil)', { exact: true });
    const alertes = reglages.getByRole('note');
    await expect(fait).toHaveValue('');
    await expect(fait.locator('option')).toHaveText(['Non réglé', 'Commande', 'Fin des travaux', 'Paiement complet']);
    await fait.selectOption({ label: 'Commande' });
    await expect(alertes, 'premier réglage du fait générateur : aucune alerte').toHaveCount(0);
    // Sous-lot I-3d (Q-I-19) : jour de coupure vide → 20, c'est un changement des bornes des mois : l'alerte, avec les dates et la durée
    // du premier mois ouvert selon la coupure saisie (R-1102-4 (d)), puis la mention d'accord, une fois chacune.
    await coupure.fill('20');
    await expect(alertes).toHaveText([exactement(alerteCoupureAttendue(dernierArrete, 20)), exactement(MENTION_REGLAGES)]);
    let envoi = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/plans-commerciaux/reglages' && r.method() === 'PUT');
    await reglages.getByRole('button', { name: 'Enregistrer les réglages' }).click();
    // Sous-lot I-1c : le formulaire envoie aussi la case « Commercial obligatoire pour signer un devis », telle que lue (décochée :
    // la préparation commune des parcours désactive le réglage, fixtures.ts) ; ce parcours ne la change pas.
    expect((await envoi).postDataJSON()).toEqual({ faitGenerateur: 'COMMANDE', jourCoupure: '20', commercialObligatoireDevis: false });
    await expect(reglages.getByText('Réglages enregistrés.', { exact: true })).toBeVisible();
    expect((await secours<Etat>('get', '/plans-commerciaux')).reglages).toEqual({ faitGenerateur: 'COMMANDE', jourCoupure: 20, commercialObligatoireDevis: false });
    await expect(alertes, 'enregistré : plus d’alerte').toHaveCount(0);
    // Règles du calcul selon les réglages enregistrés (I-3d) : base au CA HT à la commande (Q-I-5).
    const regles = reglages.getByRole('region', { name: 'À reprendre dans le plan écrit', exact: true });
    await expect(regles.getByRole('heading', { name: 'À reprendre dans le plan écrit', exact: true })).toBeVisible();
    await verifierRegles(regles, { faitGenerateur: 'Commande', mois: 'du lendemain du 20 du mois précédent au 20 du mois', base: 'CA HT du mois, avoirs partiels déduits' });
    await fait.selectOption({ label: 'Fin des travaux' });
    await expect(alertes).toHaveText([exactement(ALERTE_GENERALE), exactement(ALERTE_NATURE), exactement(MENTION_REGLAGES)]);
    // Jour de coupure hors bornes : aucune alerte de coupure (le serveur la refusera), puis refusé par le serveur, son message affiché
    // tel quel, rien n'est écrit.
    await coupure.fill('29');
    await expect(alertes, 'saisie invalide : pas d’alerte de coupure').toHaveText([exactement(ALERTE_GENERALE), exactement(ALERTE_NATURE), exactement(MENTION_REGLAGES)]);
    await reglages.getByRole('button', { name: 'Enregistrer les réglages' }).click();
    await expect(reglages.getByRole('alert')).toHaveText(exactement(REFUS_JOUR_COUPURE));
    expect((await secours<Etat>('get', '/plans-commerciaux')).reglages, 'refus : rien d’écrit').toEqual({ faitGenerateur: 'COMMANDE', jourCoupure: 20, commercialObligatoireDevis: false });
    await coupure.fill('20');
    await reglages.getByRole('button', { name: 'Enregistrer les réglages' }).click();
    await expect(reglages.getByText('Réglages enregistrés.', { exact: true })).toBeVisible();
    expect((await secours<Etat>('get', '/plans-commerciaux')).reglages).toEqual({ faitGenerateur: 'FIN_TRAVAUX', jourCoupure: 20, commercialObligatoireDevis: false });
    // Entre deux faits générateurs de la marge : l'alerte générale seule, puis la mention ; revenu à la valeur enregistrée : aucune.
    await fait.selectOption({ label: 'Paiement complet' });
    await expect(alertes).toHaveText([exactement(ALERTE_GENERALE), exactement(MENTION_REGLAGES)]);
    await fait.selectOption({ label: 'Fin des travaux' });
    await expect(alertes).toHaveCount(0);
    // Sous-lot I-3d (Q-I-19) : changement du jour de coupure enregistré (20 → 15, puis 20 → vide) : l'alerte, selon la coupure saisie
    // (15 jours, puis la fin du mois, sur une base neuve), et la mention d'accord, une fois chacune ; revenu à la valeur enregistrée :
    // plus rien. Les règles du calcul restent celles des réglages enregistrés
    // (fin des travaux, coupure au 20 : base à la marge), et non de la saisie.
    await coupure.fill('15');
    await expect(alertes).toHaveText([exactement(alerteCoupureAttendue(dernierArrete, 15)), exactement(MENTION_REGLAGES)]);
    await verifierRegles(regles, { faitGenerateur: 'Fin des travaux', mois: 'du lendemain du 20 du mois précédent au 20 du mois', base: 'marge du mois, avoirs partiels déduits' });
    await coupure.fill('20');
    await expect(alertes, 'revenu à la valeur enregistrée').toHaveCount(0);
    await coupure.fill('');
    await expect(alertes).toHaveText([exactement(alerteCoupureAttendue(dernierArrete, null)), exactement(MENTION_REGLAGES)]);
    await coupure.fill('20');
    await expect(alertes, 'revenu à la valeur enregistrée').toHaveCount(0);

    // 2. Création d'un plan avec sa première version (cadrage v1, point 3 ; barèmes saisis avec EditeurBareme). Formulaire sans
    // mention de la règle 14 (elle accompagne la nouvelle version et l'attribution), avec l'aide de la date (M8, réserve A au
    // sous-lot I-2a-1) ; lendemain J1 prérempli en JJ-MM-AAAA (Q-I-15). Montants saisis à la virgule.
    const atlantique = `TEST Plan Atlantique ${s}`;
    await page.getByRole('button', { name: 'Nouveau plan', exact: true }).click();
    let formulaire = page.getByRole('form', { name: 'Nouveau plan' });
    await expect(formulaire.getByRole('note')).toHaveCount(0);
    await expect(formulaire.getByText(AIDE_DATE_EFFET_VERSION, { exact: true })).toBeVisible();
    await expect(formulaire.getByLabel('En vigueur à partir du (JJ-MM-AAAA)')).toHaveValue(fr(decaler(j0, 1)));
    await formulaire.getByLabel('Nom du plan', { exact: true }).fill(atlantique);
    const standard = bareme(formulaire, 'Barème standard');
    await standard.getByRole('button', { name: 'Ajouter une tranche' }).click();
    await standard.getByRole('button', { name: 'Ajouter une tranche' }).click();
    await standard.getByLabel('Plafond de la tranche 1').fill('10000');
    await standard.getByLabel('Taux de la tranche 1').fill('5');
    await standard.getByLabel('Taux de la tranche 2').fill('8');
    const reduit = bareme(formulaire, libelleReduit);
    await reduit.getByRole('button', { name: 'Ajouter une tranche' }).click();
    await reduit.getByLabel('Taux de la tranche 1').fill('3,5');
    for (const [libelle, saisie] of [['Objectif de CA mensuel (€)', '12345,50'], ['Prime brute si objectif CA atteint (€)', '250'], ['Objectif de marge mensuel (€)', '4000'], ['Prime brute si objectif marge atteint (€)', '150,75'], ['Prime brute de suivi administratif (€)', '80']]) {
      await formulaire.getByLabel(libelle, { exact: true }).fill(saisie);
    }
    envoi = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/plans-commerciaux' && r.method() === 'POST');
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    expect((await envoi).postDataJSON()).toMatchObject({ nom: atlantique, version: { dateEffet: fr(decaler(j0, 1)), baremeStandard: [{ plafond: '10000', taux: '5' }, { plafond: null, taux: '8' }], baremeReduit: [{ plafond: null, taux: '3,5' }], objectifCaMensuel: '12345,50', primeObjectifMarge: '150,75' } });
    let section = sectionPlan(page, atlantique);
    await expect(section).toBeVisible();
    await expect(page.getByRole('form', { name: 'Nouveau plan' })).toHaveCount(0);
    let plans = (await secours<Etat>('get', '/plans-commerciaux')).plans;
    const planAtlantique = plans.find((p) => p.nom === atlantique)!;
    expect(planAtlantique.versions.map(({ dateEffet, baremeStandard, baremeReduit, objectifCaMensuel, primeObjectifCa, objectifMargeMensuel, primeObjectifMarge, primeSuiviAdministratif }) => ({ dateEffet, baremeStandard, baremeReduit, objectifCaMensuel, primeObjectifCa, objectifMargeMensuel, primeObjectifMarge, primeSuiviAdministratif })))
      .toEqual([{ dateEffet: decaler(j0, 1), ...contenu([{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }], [{ plafond: null, taux: 3.5 }], [12345.5, 250, 4000, 150.75, 80]) }]);
    // Première version à J1 : à venir, et non supprimable (première version du plan).
    await expect(ligneVersion(section, decaler(j0, 1)).getByText('À venir', { exact: true })).toBeVisible();
    await expect(ligneVersion(section, decaler(j0, 1)).getByRole('button', { name: 'Supprimer cette version' })).toHaveCount(0);
    // Le plan figure ensuite un plan enregistré avant le sous-lot I-2a-1, en vigueur depuis J0 (voir l'en-tête) : sa version est
    // ramenée à J0, l'onglet relu.
    await versionAuJour(planAtlantique.versions[0].id, j0);
    await ouvrirOnglet(page);
    section = sectionPlan(page, atlantique);
    // Contenu lisible (point 3) : état, date d'effet en JJ-MM-AAAA, barèmes en tranches, objectifs et primes au centime au format
    // français. 12 345,50 € écarte « 12 346 € » (euro près), « 12345.5 » (brut) et « 12 345,5 € ». Le barème standard reprend
    // l'exemple du cadrage (point 8) mot pour mot : lecture écartée « au-delà de 10 000,00 € : 8 % » (vérification souple, pour que
    // la suite du parcours soit jouée quel que soit ce libellé).
    await expect(section.getByText('Actif', { exact: true })).toBeVisible();
    let ligne = ligneVersion(section, j0);
    await expect(ligne.getByText('En vigueur', { exact: true })).toBeVisible();
    expect.soft(await valeur(ligne, 'Barème standard').textContent(), 'barème lu comme l’exemple du cadrage (point 8)').toBe(`jusqu’à 10${F}000,00 € : 5 % ; au-delà : 8 %`);
    await expect(valeur(ligne, libelleReduit)).toHaveText(exactement('sans plafond : 3,5 %'));
    await expect(valeur(ligne, 'Objectif de CA mensuel')).toHaveText(exactement(`12${F}345,50 €`));
    await expect(valeur(ligne, 'Prime brute si objectif CA atteint')).toHaveText(exactement('250,00 €'));
    await expect(valeur(ligne, 'Objectif de marge mensuel')).toHaveText(exactement(`4${F}000,00 €`));
    await expect(valeur(ligne, 'Prime brute si objectif marge atteint')).toHaveText(exactement('150,75 €'));
    await expect(valeur(ligne, 'Prime brute de suivi administratif')).toHaveText(exactement('80,00 €'));
    // Première version, en vigueur : jamais supprimable.
    await expect(ligne.getByRole('button', { name: 'Supprimer cette version' })).toHaveCount(0);

    // 3. Nouvelle version, préremplie de la version en vigueur, avec la mention de la règle 14 étendue (v2, B4), en vigueur à J35.
    await section.getByRole('button', { name: 'Nouvelle version', exact: true }).click();
    formulaire = page.getByRole('form', { name: `Nouvelle version du plan « ${atlantique} »` });
    await expect(formulaire.getByRole('note')).toHaveText(exactement(MENTION_VERSION));
    await expect(formulaire.getByText(AIDE_DATE_EFFET_VERSION, { exact: true })).toBeVisible();
    await expect(formulaire.getByLabel('Nom du plan', { exact: true })).toHaveCount(0);
    const standardVersion = bareme(formulaire, 'Barème standard');
    await expect(standardVersion.getByLabel('Plafond de la tranche 1')).toHaveValue('10000');
    await expect(standardVersion.getByLabel('Taux de la tranche 2')).toHaveValue('8');
    await expect(formulaire.getByLabel('Objectif de CA mensuel (€)', { exact: true })).toHaveValue('12345,5');
    const dateVersion = formulaire.getByLabel('En vigueur à partir du (JJ-MM-AAAA)');
    // Lendemain prérempli (Q-I-15).
    await expect(dateVersion).toHaveValue(fr(decaler(j0, 1)));
    // Date passée, puis le jour même (Q-I-15) : refusées par le serveur, message affiché dans le formulaire, rien n'est écrit.
    await dateVersion.fill(fr(decaler(j0, -1)));
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(formulaire.getByRole('alert')).toHaveText(exactement(REFUS_VERSION_PASSEE));
    // Le jour même : même message, la réponse du serveur à ce second envoi est lue (400, ce message).
    await dateVersion.fill(fr(j0));
    const refusJour = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/plans-commerciaux/${planAtlantique.id}/versions` && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    const reponseJour = await refusJour;
    expect([reponseJour.status(), await reponseJour.json(), reponseJour.request().postDataJSON().dateEffet]).toEqual([400, { error: REFUS_VERSION_PASSEE }, fr(j0)]);
    await expect(formulaire.getByRole('alert')).toHaveText(exactement(REFUS_VERSION_PASSEE));
    expect((await secours<Etat>('get', '/plans-commerciaux')).plans.find((p) => p.id === planAtlantique.id)!.versions, 'refus : rien d’écrit').toHaveLength(1);
    await dateVersion.fill(fr(decaler(j0, 35)));
    await standardVersion.getByLabel('Taux de la tranche 2').fill('9');
    await formulaire.getByLabel('Objectif de CA mensuel (€)', { exact: true }).fill('15000');
    envoi = page.waitForRequest((r) => new URL(r.url()).pathname === `/api/plans-commerciaux/${planAtlantique.id}/versions` && r.method() === 'POST');
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    expect((await envoi).postDataJSON()).toMatchObject({ dateEffet: fr(decaler(j0, 35)), baremeStandard: [{ plafond: 10000, taux: 5 }, { plafond: null, taux: '9' }], objectifCaMensuel: '15000' });
    await expect(page.getByRole('form', { name: `Nouvelle version du plan « ${atlantique} »` })).toHaveCount(0);
    // Versions de la plus récente à la plus ancienne : J35 à venir (supprimable), J0 en vigueur.
    await expect(section.locator('li > div > span.font-medium')).toHaveText([`À partir du ${fr(decaler(j0, 35))}`, `À partir du ${fr(j0)}`]);
    ligne = ligneVersion(section, decaler(j0, 35));
    await expect(ligne.getByText('À venir', { exact: true })).toBeVisible();
    await expect(valeur(ligne, 'Objectif de CA mensuel')).toHaveText(exactement(`15${F}000,00 €`));
    await expect(ligne.getByRole('button', { name: 'Supprimer cette version' })).toBeVisible();
    // Même jour qu'une version existante (J35) : refusé, message affiché, rien n'est écrit.
    await section.getByRole('button', { name: 'Nouvelle version', exact: true }).click();
    formulaire = page.getByRole('form', { name: `Nouvelle version du plan « ${atlantique} »` });
    await formulaire.getByLabel('En vigueur à partir du (JJ-MM-AAAA)').fill(fr(decaler(j0, 35)));
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(formulaire.getByRole('alert')).toHaveText(exactement(REFUS_VERSION_MEME_JOUR));
    expect((await secours<Etat>('get', '/plans-commerciaux')).plans.find((p) => p.id === planAtlantique.id)!.versions, 'refus : rien d’écrit').toHaveLength(2);
    await formulaire.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(formulaire).toHaveCount(0);

    // 4. Copie (v1, point 3 ; v2, M3) : nouveau nom, contenu de la version en vigueur prérempli (J0 : 8 %, 12 345,5 €), et non de
    // la version à venir (J35 : 9 %, 15 000 €) ; aucune route nouvelle : le plan copié est créé par POST /api/plans-commerciaux.
    await section.getByRole('button', { name: 'Copier', exact: true }).click();
    formulaire = page.getByRole('form', { name: `Copie du plan « ${atlantique} »` });
    await expect(formulaire.getByLabel('Nom du plan', { exact: true })).toHaveValue(`${atlantique} (copie)`);
    await expect(formulaire.getByRole('note'), 'pas de mention de version sur une copie').toHaveCount(0);
    await expect(bareme(formulaire, 'Barème standard').getByLabel('Taux de la tranche 2')).toHaveValue('8');
    await expect(bareme(formulaire, libelleReduit).getByLabel('Taux de la tranche 1')).toHaveValue('3,5');
    await expect(formulaire.getByLabel('Objectif de CA mensuel (€)', { exact: true })).toHaveValue('12345,5');
    await expect(formulaire.getByLabel('Prime brute si objectif marge atteint (€)', { exact: true })).toHaveValue('150,75');
    const copie = `TEST Plan Copie ${s}`;
    await formulaire.getByLabel('Nom du plan', { exact: true }).fill(copie);
    const requetes: string[] = [];
    const suivre = (r: { method(): string; url(): string }) => { if (new URL(r.url()).pathname.startsWith('/api/plans-commerciaux') && r.method() !== 'GET') requetes.push(`${r.method()} ${new URL(r.url()).pathname}`); };
    page.on('request', suivre);
    envoi = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/plans-commerciaux' && r.method() === 'POST');
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    expect((await envoi).postDataJSON()).toEqual({ nom: copie, version: { dateEffet: fr(decaler(j0, 1)), ...contenu([{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }], [{ plafond: null, taux: 3.5 }], [12345.5, 250, 4000, 150.75, 80]), ...SANS_RECURRENTES } });
    await expect(sectionPlan(page, copie)).toBeVisible();
    page.off('request', suivre);
    expect(requetes, 'copie : une seule écriture, la création d’un plan').toEqual(['POST /api/plans-commerciaux']);
    // Plan dont aucune version n'est en vigueur : la copie part de la première à venir (J10 : 2,5 %, 1 111,11 €), et non de J50.
    await sectionPlan(page, `TEST Plan Futur ${s}`).getByRole('button', { name: 'Copier', exact: true }).click();
    formulaire = page.getByRole('form', { name: `Copie du plan « TEST Plan Futur ${s} »` });
    await expect(bareme(formulaire, 'Barème standard').getByLabel('Taux de la tranche 1')).toHaveValue('2,5');
    await expect(formulaire.getByLabel('Objectif de CA mensuel (€)', { exact: true })).toHaveValue('1111,11');
    await formulaire.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(formulaire).toHaveCount(0);
    // Plan dont la première version est à venir : elle n'est jamais supprimable (point 3) ; la suivante l'est.
    const sectionFutur = sectionPlan(page, `TEST Plan Futur ${s}`);
    await expect(ligneVersion(sectionFutur, decaler(j0, 10)).getByText('À venir', { exact: true })).toBeVisible();
    await expect(ligneVersion(sectionFutur, decaler(j0, 10)).getByRole('button', { name: 'Supprimer cette version' })).toHaveCount(0);
    await expect(ligneVersion(sectionFutur, decaler(j0, 50)).getByRole('button', { name: 'Supprimer cette version' })).toBeVisible();

    // 5. Suppression de la version à venir J35 d'Atlantique, après confirmation datée en JJ-MM-AAAA.
    const suppression = page.waitForResponse((r) => new URL(r.url()).pathname.startsWith(`/api/plans-commerciaux/${planAtlantique.id}/versions/`) && r.request().method() === 'DELETE');
    await ligneVersion(section, decaler(j0, 35)).getByRole('button', { name: 'Supprimer cette version' }).click();
    expect((await suppression).ok()).toBeTruthy();
    expect(fenetres).toEqual([`Supprimer la version du ${fr(decaler(j0, 35))} ?`]);
    await expect(section.locator('li > div > span.font-medium')).toHaveText([`À partir du ${fr(j0)}`]);
    expect((await secours<Etat>('get', '/plans-commerciaux')).plans.find((p) => p.id === planAtlantique.id)!.versions.map((v) => v.dateEffet)).toEqual([j0]);

    // 6. Renommage, désactivation et réactivation (point 3) : un plan désactivé n'a plus « Nouvelle version ».
    await sectionFutur.getByRole('button', { name: 'Renommer', exact: true }).click();
    const futurRenomme = `TEST Plan Futur renommé ${s}`;
    await sectionFutur.getByLabel('Nouveau nom du plan').fill(futurRenomme);
    await sectionFutur.getByRole('button', { name: 'Renommer', exact: true }).click();
    const sectionRenommee = sectionPlan(page, futurRenomme);
    await expect(sectionRenommee.getByRole('heading', { name: futurRenomme, exact: true })).toBeVisible();
    await sectionRenommee.getByRole('button', { name: 'Désactiver', exact: true }).click();
    await expect(sectionRenommee.getByText('Désactivé', { exact: true })).toBeVisible();
    await expect(sectionRenommee.getByRole('button', { name: 'Nouvelle version', exact: true })).toHaveCount(0);
    await sectionRenommee.getByRole('button', { name: 'Réactiver', exact: true }).click();
    await expect(sectionRenommee.getByText('Actif', { exact: true })).toBeVisible();
    expect((await secours<Etat>('get', '/plans-commerciaux')).plans.find((p) => p.id === futur.id)).toMatchObject({ nom: futurRenomme, actif: true });

    // 7. Attributions (point 4 ; v2, B1 et B4). Un autre super administrateur attribue au compte « aussi commercial » le plan copié
    // à partir de J20 : sa ligne est signalée « (vous) », sans « Supprimer » sur son attribution à venir ; il n'est pas proposé au
    // formulaire, qui porte la mention de la règle 14 et l'aide de la date.
    plans = (await secours<Etat>('get', '/plans-commerciaux')).plans;
    const planCopie = plans.find((p) => p.nom === copie)!;
    await secours('post', '/plans-commerciaux/attributions', { commercialId: moi.id, planId: planCopie.id, dateEffet: fr(decaler(j0, 20)) });
    await ouvrirOnglet(page);
    const maLigne = ligneCommercial(page, moi.name);
    await expect(maLigne.locator('td').nth(0)).toHaveText(`${moi.name} (vous)`);
    await expect(maLigne.locator('td').nth(1)).toHaveText('Sans plan');
    await expect(maLigne.locator('td').nth(2)).toHaveText(`${copie} à partir du ${fr(decaler(j0, 20))}`);
    await expect(maLigne.getByRole('button')).toHaveCount(0);
    const attribuer = page.getByRole('form', { name: 'Attribuer un plan' });
    await expect(attribuer.getByRole('note')).toHaveText(exactement(MENTION_ATTRIBUTION));
    await expect(attribuer.getByText(AIDE_DATE_EFFET_ATTRIBUTION, { exact: true })).toBeVisible();
    await expect(attribuer.getByText(AIDE_DATE_EFFET_VERSION, { exact: true }), 'l’aide de la version n’est pas celle de l’attribution').toHaveCount(0);
    await expect(attribuer.getByText(PROPRE_PLAN, { exact: true })).toBeVisible();
    const choixCommercial = attribuer.getByLabel('Commercial', { exact: true });
    await expect(choixCommercial.locator('option', { hasText: commercial.name })).toHaveCount(1);
    await expect(choixCommercial.locator('option', { hasText: moi.name }), 'son propre compte n’est pas proposé').toHaveCount(0);
    await expect(ligneCommercial(page, inactif.name).locator('td').nth(0)).toHaveText(`${inactif.name} (désactivé)`);
    await expect(choixCommercial.locator('option', { hasText: inactif.name }), 'un commercial désactivé n’est pas proposé').toHaveCount(0);
    await expect(attribuer.getByLabel('À partir du (JJ-MM-AAAA)')).toHaveValue(fr(decaler(j0, 1)));
    // Le serveur refuse une nouvelle version du plan qui lui est attribué ; le refus est affiché tel quel, rien n'est écrit.
    await sectionPlan(page, copie).getByRole('button', { name: 'Nouvelle version', exact: true }).click();
    formulaire = page.getByRole('form', { name: `Nouvelle version du plan « ${copie} »` });
    await formulaire.getByLabel('En vigueur à partir du (JJ-MM-AAAA)').fill(fr(decaler(j0, 40)));
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(formulaire.getByRole('alert')).toHaveText(exactement(REFUS_VERSION_SOI));
    await formulaire.getByRole('button', { name: 'Annuler', exact: true }).click();
    // Le plan copié, attribué à venir, ne se désactive pas : refus affiché tel quel, le plan reste actif.
    await sectionPlan(page, copie).getByRole('button', { name: 'Désactiver', exact: true }).click();
    await expect(carte(page, 'Plans').getByRole('alert')).toHaveText(exactement(REFUS_PLAN_ATTRIBUE));
    await expect(sectionPlan(page, copie).getByText('Actif', { exact: true })).toBeVisible();

    // Atlantique attribué au commercial à partir du lendemain J1 proposé (Q-I-15), puis « Sans plan » à partir de J60.
    const choixPlan = attribuer.getByLabel('Plan', { exact: true });
    const dateAttribution = attribuer.getByLabel('À partir du (JJ-MM-AAAA)');
    await choixCommercial.selectOption({ label: commercial.name });
    await choixPlan.selectOption({ label: atlantique });
    envoi = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/plans-commerciaux/attributions' && r.method() === 'POST');
    await attribuer.getByRole('button', { name: 'Attribuer', exact: true }).click();
    expect((await envoi).postDataJSON()).toEqual({ commercialId: commercial.id, planId: planAtlantique.id, dateEffet: fr(decaler(j0, 1)) });
    const saLigne = ligneCommercial(page, commercial.name);
    await expect(saLigne.locator('td').nth(1)).toHaveText('Sans plan');
    await expect(saLigne.locator('td').nth(2)).toHaveText(`${atlantique} à partir du ${fr(decaler(j0, 1))}Supprimer`);
    await choixCommercial.selectOption({ label: commercial.name });
    await choixPlan.selectOption({ label: 'Sans plan' });
    await dateAttribution.fill(fr(decaler(j0, 60)));
    await attribuer.getByRole('button', { name: 'Attribuer', exact: true }).click();
    await expect(saLigne.locator('td').nth(2).locator('li')).toHaveText([`${atlantique} à partir du ${fr(decaler(j0, 1))}Supprimer`, `Sans plan à partir du ${fr(decaler(j0, 60))}Supprimer`]);
    const avantRefus = (await secours<Etat>('get', '/plans-commerciaux')).attributions.filter((a) => a.commercial.id === commercial.id);
    expect(avantRefus.map((a) => [a.dateEffet, a.plan?.nom ?? null])).toEqual([[decaler(j0, 1), atlantique], [decaler(j0, 60), null]]);
    // Refus du serveur affichés tels quels (point 4), rien n'est écrit : même jour, le jour même (Q-I-15), date passée, plan
    // désactivé entre-temps.
    const alerteAttribution = carteAttributions(page).getByRole('alert');
    await choixCommercial.selectOption({ label: commercial.name });
    await choixPlan.selectOption({ label: copie });
    await dateAttribution.fill(fr(decaler(j0, 60)));
    await attribuer.getByRole('button', { name: 'Attribuer', exact: true }).click();
    await expect(alerteAttribution).toHaveText(exactement(REFUS_ATTRIBUTION_MEME_JOUR));
    // Le jour même, puis la veille : même message ; la réponse du serveur à chaque envoi est lue (400, ce message).
    for (const jour of [j0, decaler(j0, -1)]) {
      await dateAttribution.fill(fr(jour));
      const refus = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/plans-commerciaux/attributions' && r.request().method() === 'POST');
      await attribuer.getByRole('button', { name: 'Attribuer', exact: true }).click();
      const reponse = await refus;
      expect([reponse.status(), await reponse.json(), reponse.request().postDataJSON().dateEffet], jour).toEqual([400, { error: REFUS_ATTRIBUTION_PASSEE }, fr(jour)]);
      await expect(alerteAttribution).toHaveText(exactement(REFUS_ATTRIBUTION_PASSEE));
    }
    await choixPlan.selectOption({ label: futurRenomme });
    await dateAttribution.fill(fr(decaler(j0, 15)));
    await secours('patch', `/plans-commerciaux/${futur.id}`, { actif: false });
    await attribuer.getByRole('button', { name: 'Attribuer', exact: true }).click();
    await expect(alerteAttribution).toHaveText(exactement(REFUS_PLAN_DESACTIVE));
    expect((await secours<Etat>('get', '/plans-commerciaux')).attributions.filter((a) => a.commercial.id === commercial.id), 'refus : rien d’écrit').toEqual(avantRefus);
    // Suppression de l'attribution à venir (J60), après confirmation datée.
    fenetres.length = 0;
    const retrait = page.waitForResponse((r) => new URL(r.url()).pathname.startsWith('/api/plans-commerciaux/attributions/') && r.request().method() === 'DELETE');
    await saLigne.locator('li').filter({ hasText: 'Sans plan à partir du' }).getByRole('button', { name: 'Supprimer', exact: true }).click();
    expect((await retrait).status()).toBe(204);
    expect(fenetres).toEqual([`Supprimer l’attribution du ${fr(decaler(j0, 60))} ?`]);
    await expect(saLigne.locator('td').nth(2)).toHaveText(`${atlantique} à partir du ${fr(decaler(j0, 1))}Supprimer`);
    expect((await secours<Etat>('get', '/plans-commerciaux')).attributions.filter((a) => a.commercial.id === commercial.id).map((a) => a.dateEffet)).toEqual([decaler(j0, 1)]);

    // 8. Journal (point 8 ; v2, M10) : la création du plan se lit en français, montants au centime et date en JJ-MM-AAAA.
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    const entree = page.locator('tbody tr').filter({ hasText: `Plan commercial « ${atlantique} » créé` });
    await expect(entree).toHaveCount(1);
    const apres = entree.locator('td').nth(6);
    await expect(apres.locator('li').filter({ hasText: 'Objectif de CA mensuel :' })).toHaveText(exactement(`Objectif de CA mensuel : 12${F}345,50 €`));
    await expect(apres.locator('li').filter({ hasText: 'Prime d’objectif de marge :' })).toHaveText(exactement('Prime d’objectif de marge : 150,75 €'));
    // Entrée écrite à la création, première version à J1 (avant qu'elle soit ramenée à J0 en SQL direct).
    await expect(apres.locator('li').filter({ hasText: 'Date d’effet :' })).toHaveText(exactement(`Date d’effet : ${fr(decaler(j0, 1))}`));
    await expect(apres.locator('li').filter({ hasText: 'Barème réduit :' })).toHaveText(exactement('Barème réduit : sans plafond : 3,5 %'));
    expect.soft(await apres.locator('li').filter({ hasText: 'Barème standard :' }).textContent(), 'barème du journal lu comme l’exemple du cadrage (point 8)').toBe(`Barème standard : jusqu’à 10${F}000,00 € : 5 % ; au-delà : 8 %`);
  });

  // Cadrage v1, point 1 : onglet ouvert au super administrateur, à l'administrateur et au directeur (lecture) ; toutes les actions
  // réservées au super administrateur, comme l'API (règle 10 de #1080) : « les autres voient sans bouton ». Cadrage v2, B1 : dans
  // l'onglet, son propre plan est signalé (« vous ») ; l'administrateur « aussi commercial » n'a pas l'écran Résultat commercial.
  test('administrateur « aussi commercial » et directeur : l’onglet se lit, réglages, plans, versions et attributions au format français, sans aucun bouton d’action ni formulaire d’attribution ; l’administrateur voit son propre plan signalé « (vous) » et n’a pas Résultat commercial', async ({ request, session, connexion }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const secours = clientApi(request, session.token);
    const s = `${Date.now()}-${randomInt(1_000_000)}`;
    const etat = await secours<Etat>('get', '/plans-commerciaux');
    reglagesInitiaux = etat.reglages;
    const j0 = etat.jour;
    await secours('put', '/plans-commerciaux/reglages', { faitGenerateur: 'PAIEMENT_COMPLET', jourCoupure: 15 });
    const nom = `TEST Plan Lecture ${s}`;
    // Plan et attribution en vigueur depuis J0 : enregistrés avant le sous-lot I-2a-1 (voir l'en-tête).
    const plan = await secours<Plan>('post', '/plans-commerciaux', { nom, version: { dateEffet: fr(decaler(j0, 1)), ...contenu([{ plafond: 5000, taux: 4 }, { plafond: 15000, taux: 6.5 }], [{ plafond: null, taux: 2 }], [20000, 300.5, 6000, 0, 45]) } });
    await versionAuJour(plan.versions[0].id, j0);
    await secours('post', `/plans-commerciaux/${plan.id}/versions`, { dateEffet: fr(decaler(j0, 30)), ...contenu([{ plafond: null, taux: 7 }], [{ plafond: null, taux: 2 }], [25000, 300.5, 6000, 0, 45]) });
    const admin = await secours<Compte>('post', '/users', { email: `test.plans.ad.${s}@iris.test`, name: `TEST Administrateur commercial ${s}`, role: 'ADMIN', estCommercial: true });
    const directeur = await secours<Compte>('post', '/users', { email: `test.plans.dir.${s}@iris.test`, name: `TEST Directeur ${s}`, role: 'DIRECTEUR' });
    const commercial = await secours<Compte>('post', '/users', { email: `test.plans.lecture.${s}@iris.test`, name: `TEST Commercial lecture ${s}`, role: 'COMMERCIAL' });
    await attributionDuJour(commercial.id, plan.id, j0);
    await secours('post', '/plans-commerciaux/attributions', { commercialId: commercial.id, planId: null, dateEffet: fr(decaler(j0, 45)) });
    await secours('post', '/plans-commerciaux/attributions', { commercialId: admin.id, planId: plan.id, dateEffet: fr(decaler(j0, 5)) });

    for (const compte of [admin, directeur]) {
      const page = await connexion(compte);
      const ecritures: string[] = [];
      page.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/api/plans-commerciaux') && r.method() !== 'GET') ecritures.push(`${r.method()} ${new URL(r.url()).pathname}`); });
      await ouvrirOnglet(page);
      await expect(page.getByText(TEXTE_SANS_CALCUL)).toHaveCount(0);
      // Réglages lus, champs désactivés, aucune alerte, la phrase de la lecture seule à la place du bouton.
      const reglages = page.getByRole('form', { name: 'Réglages des commissions' });
      await expect(reglages.getByLabel('Fait générateur', { exact: true })).toHaveValue('PAIEMENT_COMPLET');
      await expect(reglages.getByLabel('Fait générateur', { exact: true })).toBeDisabled();
      await expect(reglages.getByLabel('Jour de coupure (1 à 28 ; vide : mois civil)', { exact: true })).toHaveValue('15');
      await expect(reglages.getByLabel('Jour de coupure (1 à 28 ; vide : mois civil)', { exact: true })).toBeDisabled();
      await expect(reglages.getByText(LECTURE_SEULE, { exact: true })).toBeVisible();
      await expect(reglages.getByRole('note'), 'aucune alerte en lecture').toHaveCount(0);
      // Règles du calcul (I-3d) lues aussi par l'administrateur et le directeur : paiement complet, coupure au 15, base à la marge.
      await verifierRegles(reglages.getByRole('region', { name: 'À reprendre dans le plan écrit', exact: true }), { faitGenerateur: 'Paiement complet', mois: 'du lendemain du 15 du mois précédent au 15 du mois', base: 'marge du mois, avoirs partiels déduits' });
      // Plan, versions et contenu lisibles : J30 à venir puis J0 en vigueur, dates en JJ-MM-AAAA, montants au centime.
      const section = sectionPlan(page, nom);
      await expect(section.locator('li > div > span.font-medium')).toHaveText([`À partir du ${fr(decaler(j0, 30))}`, `À partir du ${fr(j0)}`]);
      await expect(ligneVersion(section, decaler(j0, 30)).getByText('À venir', { exact: true })).toBeVisible();
      const enVigueur = ligneVersion(section, j0);
      await expect(enVigueur.getByText('En vigueur', { exact: true })).toBeVisible();
      await expect(valeur(enVigueur, 'Barème standard')).toHaveText(exactement(`jusqu’à 5${F}000,00 € : 4 % ; de 5${F}000,00 € à 15${F}000,00 € : 6,5 %`));
      await expect(valeur(enVigueur, 'Objectif de CA mensuel')).toHaveText(exactement(`20${F}000,00 €`));
      await expect(valeur(enVigueur, 'Prime brute si objectif CA atteint')).toHaveText(exactement('300,50 €'));
      await expect(valeur(enVigueur, 'Prime brute si objectif marge atteint')).toHaveText(exactement('0,00 €'));
      // Attributions lues : plan en vigueur et changements à venir datés.
      const ligne = ligneCommercial(page, commercial.name);
      await expect(ligne.locator('td').nth(1)).toHaveText(`${nom} depuis le ${fr(j0)}`);
      await expect(ligne.locator('td').nth(2)).toHaveText(`Sans plan à partir du ${fr(decaler(j0, 45))}`);
      await expect(ligneCommercial(page, admin.name).locator('td').nth(0)).toHaveText(compte === admin ? `${admin.name} (vous)` : admin.name);
      await expect(ligneCommercial(page, admin.name).locator('td').nth(2)).toHaveText(`${nom} à partir du ${fr(decaler(j0, 5))}`);
      // Aucun bouton d'action, aucun formulaire de saisie ni mention d'attribution.
      for (const nomBouton of BOUTONS_ACTION) await expect(page.locator('main').getByRole('button', { name: nomBouton, exact: true }), nomBouton).toHaveCount(0);
      await expect(reglages.getByRole('button')).toHaveCount(0);
      await expect(section.getByRole('button')).toHaveCount(0);
      await expect(carteAttributions(page).getByRole('button')).toHaveCount(0);
      await expect(page.getByRole('form', { name: 'Attribuer un plan' })).toHaveCount(0);
      await expect(page.getByText(MENTION_ATTRIBUTION, { exact: true })).toHaveCount(0);
      expect(ecritures, `${compte.name} : aucune écriture`).toEqual([]);
      // Résultat commercial : réservé au compte commercial (App.tsx) ; l'administrateur « aussi commercial » y est ramené à l'accueil.
      await page.goto('/resultat-commercial', { waitUntil: 'networkidle' });
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('region', { name: 'Mon plan commercial' })).toHaveCount(0);
    }
  });

  // Cadrage v1, point 5 ; v2, B1 : sur Résultat commercial, le commercial lit son plan en vigueur, sa version et ses changements à
  // venir ; les versions postérieures à un retrait déjà prévu ne sont pas montrées (#1082) ; pour une attribution à venir dont la
  // version est déjà en vigueur, seuls le nom du plan et la date sont montrés. Règle 10 de #1080 (le commercial lit son plan en
  // vigueur). Données (J0 le jour de la société) :
  //  - plan Nord : V1 à J0 (contenu lu), V2 à J10 (montrée), V3 à J40 (cachée : Sud le remplace à J30) ;
  //  - plan Sud : V1 à J0 (déjà en vigueur : nom et date seulement), V2 à J50 (montrée), V3 à J80 (cachée : retrait prévu à J70) ;
  //  - commercial : Nord à partir de J0, Sud à partir de J30, « Sans plan » à partir de J70.
  // Un second commercial, sans attribution, lit qu'aucun plan ne lui est attribué. Texte transitoire (point 7 ; v2, B2) : le texte
  // commun, jamais « Aucun plan commercial attribué ».
  // Sous-lot I-3d (M12 du contrôle d'I-1 : fait générateur et coupure dans « Mon plan ») : en fin de carte, « Règles du calcul »,
  // réglages de la société posés au départ par l'API (commande, coupure au 1er : base au CA HT), rétablis à la fin ; les mêmes pour le
  // commercial sans plan.
  test('commercial : Résultat commercial montre son plan en vigueur, sa version et ses changements à venir (versions et attributions datées en JJ-MM-AAAA, montants au format français), sans les versions qui ne vaudront pas pour lui, puis les règles du calcul selon les réglages de la société ; un commercial sans plan le lit', async ({ request, session, connexion }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const secours = clientApi(request, session.token);
    const s = `${Date.now()}-${randomInt(1_000_000)}`;
    const etat = await secours<Etat>('get', '/plans-commerciaux');
    reglagesInitiaux = etat.reglages;
    const j0 = etat.jour;
    await secours('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: 1 });
    const nord = `TEST Plan Nord ${s}`;
    const sud = `TEST Plan Sud ${s}`;
    const reduit = [{ plafond: null, taux: 1.5 }];
    // Plans Nord et Sud et attribution de Nord en vigueur depuis J0 : enregistrés avant le sous-lot I-2a-1 (voir l'en-tête).
    const planNord = await secours<Plan>('post', '/plans-commerciaux', { nom: nord, version: { dateEffet: fr(decaler(j0, 1)), ...contenu([{ plafond: 8000, taux: 4.25 }, { plafond: 16000, taux: 6 }], reduit, [18500.5, 400, 7000, 120, 60]) } });
    await versionAuJour(planNord.versions[0].id, j0);
    await secours('post', `/plans-commerciaux/${planNord.id}/versions`, { dateEffet: fr(decaler(j0, 10)), ...contenu([{ plafond: null, taux: 5.75 }], reduit, [21000, 400, 7000, 120, 60]) });
    await secours('post', `/plans-commerciaux/${planNord.id}/versions`, { dateEffet: fr(decaler(j0, 40)), ...contenu([{ plafond: null, taux: 11 }], reduit, [11111, 11, 11, 11, 11]) });
    const planSud = await secours<Plan>('post', '/plans-commerciaux', { nom: sud, version: { dateEffet: fr(decaler(j0, 1)), ...contenu([{ plafond: null, taux: 22 }], reduit, [22222, 22, 22, 22, 22]) } });
    await versionAuJour(planSud.versions[0].id, j0);
    await secours('post', `/plans-commerciaux/${planSud.id}/versions`, { dateEffet: fr(decaler(j0, 50)), ...contenu([{ plafond: 30000, taux: 3 }], reduit, [32000.75, 500, 9000, 0, 75.5]) });
    await secours('post', `/plans-commerciaux/${planSud.id}/versions`, { dateEffet: fr(decaler(j0, 80)), ...contenu([{ plafond: null, taux: 33 }], reduit, [33333, 33, 33, 33, 33]) });
    const commercial = await secours<Compte>('post', '/users', { email: `test.plans.mon.${s}@iris.test`, name: `TEST Commercial Mon plan ${s}`, role: 'COMMERCIAL' });
    await attributionDuJour(commercial.id, planNord.id, j0);
    await secours('post', '/plans-commerciaux/attributions', { commercialId: commercial.id, planId: planSud.id, dateEffet: fr(decaler(j0, 30)) });
    await secours('post', '/plans-commerciaux/attributions', { commercialId: commercial.id, planId: null, dateEffet: fr(decaler(j0, 70)) });
    const sansPlan = await secours<Compte>('post', '/users', { email: `test.plans.sans.${s}@iris.test`, name: `TEST Commercial sans plan ${s}`, role: 'COMMERCIAL' });

    const page = await connexion(commercial);
    const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/plans-commerciaux/mon-plan');
    await page.goto('/resultat-commercial', { waitUntil: 'networkidle' });
    expect((await lecture).status()).toBe(200);
    const monPlan = page.getByRole('region', { name: 'Mon plan commercial' });
    await expect(monPlan.getByRole('heading', { name: 'Mon plan commercial', exact: true })).toBeVisible();
    await expect(monPlan.locator('p').first()).toHaveText(`${nord}, attribué à partir du ${fr(j0)} ; version en vigueur depuis le ${fr(j0)}.`);
    // Contenu de la version en vigueur (V1 de Nord), au format français.
    const enVigueur = monPlan.locator('dl').first();
    await expect(valeur(enVigueur, 'Barème standard')).toHaveText(exactement(`jusqu’à 8${F}000,00 € : 4,25 % ; de 8${F}000,00 € à 16${F}000,00 € : 6 %`));
    await expect(valeur(enVigueur, 'Barème réduit')).toHaveText(exactement('sans plafond : 1,5 %'));
    await expect(valeur(enVigueur, 'Objectif de CA mensuel')).toHaveText(exactement(`18${F}500,50 €`));
    await expect(valeur(enVigueur, 'Prime brute si objectif CA atteint')).toHaveText(exactement('400,00 €'));
    await expect(valeur(enVigueur, 'Objectif de marge mensuel')).toHaveText(exactement(`7${F}000,00 €`));
    await expect(valeur(enVigueur, 'Prime brute si objectif marge atteint')).toHaveText(exactement('120,00 €'));
    await expect(valeur(enVigueur, 'Prime brute de suivi administratif')).toHaveText(exactement('60,00 €'));
    // Changements à venir : les deux attributions (nom et date seulement, Sud étant déjà en vigueur à J30 par sa V1), puis les
    // versions qui vaudront pour lui (Nord V2 à J10, Sud V2 à J50) ; ni Nord V3 (J40), ni Sud V3 (J80), ni Sud V1.
    // Liste des changements à venir, et non celle des phrases des règles du calcul, plus bas dans la carte (I-3d).
    const aVenir = monPlan.getByRole('heading', { name: 'Changements à venir', exact: true }).locator('xpath=following-sibling::ul[1]/li');
    await expect(aVenir).toHaveCount(4);
    await expect(aVenir.nth(0)).toHaveText(`À partir du ${fr(decaler(j0, 30))} : plan ${sud}.`);
    await expect(aVenir.nth(1)).toHaveText(`À partir du ${fr(decaler(j0, 70))} : sans plan.`);
    await expect(aVenir.nth(2).locator('p')).toHaveText(`Nouvelle version du plan ${nord} à partir du ${fr(decaler(j0, 10))} :`);
    await expect(valeur(aVenir.nth(2), 'Barème standard')).toHaveText(exactement('sans plafond : 5,75 %'));
    await expect(valeur(aVenir.nth(2), 'Objectif de CA mensuel')).toHaveText(exactement(`21${F}000,00 €`));
    await expect(aVenir.nth(3).locator('p')).toHaveText(`Nouvelle version du plan ${sud} à partir du ${fr(decaler(j0, 50))} :`);
    await expect(valeur(aVenir.nth(3), 'Barème standard')).toHaveText(exactement(`jusqu’à 30${F}000,00 € : 3 %`));
    await expect(valeur(aVenir.nth(3), 'Objectif de CA mensuel')).toHaveText(exactement(`32${F}000,75 €`));
    await expect(valeur(aVenir.nth(3), 'Prime brute de suivi administratif')).toHaveText(exactement('75,50 €'));
    for (const cache of [fr(decaler(j0, 40)), fr(decaler(j0, 80)), 'sans plafond : 11 %', 'sans plafond : 33 %', 'sans plafond : 22 %']) await expect(monPlan.getByText(cache), cache).toHaveCount(0);
    // Texte transitoire de la page : depuis I-3c-2 (cadrage d'I-3c-2, version 2, M3 et M5), ni la note de l'ancien calcul (I-3c-1,
    // C1 du contrôle de cohérence de #1116), ni le texte commun ; les affaires de la période renvoient aux parts de « Mes
    // commissions » ; jamais « aucun plan commercial attribué ».
    await expect(page.getByText(/Ces totaux suivent l.ancien calcul/)).toHaveCount(0);
    await expect(page.getByText('Les parts de chaque affaire sont dans « Mes commissions », plus haut.', { exact: true })).toBeVisible();
    await expect(page.getByText(TEXTE_SANS_CALCUL)).toHaveCount(0);
    await expect(page.getByText(/aucun plan commercial attribué/i)).toHaveCount(0);
    // Règles du calcul (I-3d), en fin de carte : réglages de la société lus par GET /api/plans-commerciaux/mon-plan.
    const regles = monPlan.getByRole('region', { name: 'Règles du calcul', exact: true });
    await expect(regles.getByRole('heading', { name: 'Règles du calcul', exact: true })).toBeVisible();
    await expect(regles.getByText('Réglages de la société, communs à tous les commerciaux.', { exact: true })).toBeVisible();
    await verifierRegles(regles, { faitGenerateur: 'Commande', mois: 'du lendemain du 1er du mois précédent au 1er du mois', base: 'CA HT du mois, avoirs partiels déduits' });

    // Commercial sans attribution : aucun plan aujourd'hui, aucun changement à venir ; les mêmes règles du calcul.
    const autre = await connexion(sansPlan);
    await autre.goto('/resultat-commercial', { waitUntil: 'networkidle' });
    const sonPlan = autre.getByRole('region', { name: 'Mon plan commercial' });
    await expect(sonPlan.getByText('Aucun plan commercial ne vous est attribué aujourd’hui.', { exact: true })).toBeVisible();
    await expect(sonPlan.getByText('Changements à venir', { exact: true })).toHaveCount(0);
    await verifierRegles(sonPlan.getByRole('region', { name: 'Règles du calcul', exact: true }), { faitGenerateur: 'Commande', mois: 'du lendemain du 1er du mois précédent au 1er du mois', base: 'CA HT du mois, avoirs partiels déduits' });
  });

  // Cadrage v1, point 6 ; v2, M6 : dans Marges & Commissions, l'éditeur des barèmes, objectifs et primes généraux est retiré,
  // remplacé par un renvoi à l'onglet « Plans commerciaux » ; le libellé du barème réduit, encore affiché sur les chantiers, reste
  // modifiable (super administrateur seul, comme la route). Lot (i), retrait en base des anciennes règles générales (M8 du cadrage
  // d'I-2, migration 20261229080000) : le texte annonce leur retrait comme fait, l'écran n'envoie que le libellé à
  // PUT /api/parametres/remuneration, et la route ne rend que lui. Libellé posé par l'API au départ, rétabli à la fin. Lectures
  // écartées : un texte qui annoncerait encore le retrait à venir ; d'anciennes valeurs envoyées avec le libellé, ou rendues par la
  // route ; un éditeur resté à l'écran ; un administrateur qui modifierait le libellé.
  test('Marges & Commissions : plus d’éditeur des règles générales, retirées, un renvoi aux plans ; le libellé du barème réduit reste modifiable par le super administrateur, seul envoyé et seul enregistré, et il nomme le barème réduit des plans ; l’administrateur le lit sans le modifier', async ({ request, session, connexion }) => {
    test.slow();
    const secours = clientApi(request, session.token);
    const s = `${Date.now()}-${randomInt(1_000_000)}`;
    type Regles = { libelleBaremeReduit: string };
    const avant = await secours<Regles>('get', '/parametres/remuneration');
    expect(Object.keys(avant), 'la route ne rend que le libellé').toEqual(['libelleBaremeReduit']);
    const regles: Regles = { libelleBaremeReduit: `TEST Barème réduit ${s}` };
    try {
      expect(await secours<Regles>('put', '/parametres/remuneration', regles), 'libellé de départ, seul rendu').toEqual(regles);
      const j0 = (await secours<Etat>('get', '/plans-commerciaux')).jour;
      const nomPlan = `TEST Plan libellé ${s}`;
      // Première version au lendemain (Q-I-15, sous-lot I-2a-1).
      await secours('post', '/plans-commerciaux', { nom: nomPlan, version: { dateEffet: fr(decaler(j0, 1)), ...contenu([{ plafond: null, taux: 4 }], [{ plafond: null, taux: 2 }], [0, 0, 0, 0, 0]) } });
      const page = await connexion('SA');
      await page.goto('/admin', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
      const remuneration = carte(page, 'Rémunération commerciale');
      await expect(remuneration).toContainText(/Les barèmes, objectifs et primes se règlent par plan commercial, dans l.onglet « Plans commerciaux »/);
      // Lot (i), M8 du cadrage d'I-2 : retrait des règles générales fait (annoncé par I-3d) ; plus « elles seront retirées », ni
      // « leur retrait suivra le calcul des commissions ».
      await expect(remuneration).toContainText('Les anciennes règles générales sont retirées.');
      await expect(remuneration.getByText(/restent enregistrées|seront retirées|leur retrait suivra/)).toHaveCount(0);
      for (const absent of ['Barème standard', 'Ajouter une tranche', 'Objectif de CA mensuel (€)', 'Prime de suivi administratif (€)', 'Enregistrer les règles']) {
        await expect(remuneration.getByText(absent, { exact: true }), absent).toHaveCount(0);
      }
      await expect(remuneration.getByRole('textbox')).toHaveCount(1);
      const libelle = remuneration.getByLabel('Libellé du barème réduit (affiché sur les chantiers, les écrans commerciaux et les plans)', { exact: true });
      await expect(libelle).toHaveValue(regles.libelleBaremeReduit);
      await expect(libelle).toBeEnabled();
      const nouveau = `TEST Dossier apporté ${s}`;
      await libelle.fill(nouveau);
      const envoi = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/parametres/remuneration' && r.method() === 'PUT');
      await remuneration.getByRole('button', { name: 'Enregistrer le libellé', exact: true }).click();
      expect((await envoi).postDataJSON(), 'seul le libellé est envoyé').toEqual({ libelleBaremeReduit: nouveau });
      await expect(remuneration.getByText('Libellé du barème réduit enregistré.', { exact: true })).toBeVisible();
      expect(await secours<Regles>('get', '/parametres/remuneration'), 'seul le libellé, enregistré').toEqual({ libelleBaremeReduit: nouveau });
      // Le libellé nomme le barème réduit d'une version dans la liste des plans.
      await ouvrirOnglet(page);
      await expect(valeur(ligneVersion(sectionPlan(page, nomPlan), decaler(j0, 1)), nouveau)).toHaveText(exactement('sans plafond : 2 %'));

      // Administrateur : le libellé se lit, champ désactivé, sans bouton ni écriture.
      const admin = await secours<Compte>('post', '/users', { email: `test.plans.libelle.${s}@iris.test`, name: `TEST Administrateur libellé ${s}`, role: 'ADMIN' });
      const pageAdmin = await connexion(admin);
      const ecritures: string[] = [];
      pageAdmin.on('request', (r) => { if (new URL(r.url()).pathname === '/api/parametres/remuneration' && r.method() !== 'GET') ecritures.push(r.method()); });
      await pageAdmin.goto('/admin', { waitUntil: 'networkidle' });
      await pageAdmin.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
      const remunerationAdmin = carte(pageAdmin, 'Rémunération commerciale');
      await expect(remunerationAdmin.getByLabel('Libellé du barème réduit (affiché sur les chantiers, les écrans commerciaux et les plans)', { exact: true })).toBeDisabled();
      await expect(remunerationAdmin.getByText('Seul un super administrateur peut modifier ce libellé.')).toBeVisible();
      await expect(remunerationAdmin.getByRole('button')).toHaveCount(0);
      expect(ecritures).toEqual([]);
    } finally {
      await secours('put', '/parametres/remuneration', avant);
    }
  });
});
