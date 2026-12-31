import { randomInt, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { APIRequestContext, Locator, Page, Request } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Sous-lot I-4b-3 : état des commissions acquises à une date, avec les commissions de contrats. Cadrage d'I-4b-3, version 2 (#1080,
// commentaire 8239484092) : règles 1 (unité « Commission de contrat », même montant dans les deux estimations), 2 (retenue si la
// signature est au plus tard à la date, le jour même compris ; « exercice antérieur »), 5 (« Contrats sans montant », hors des
// totaux, chaque contrat une fois ; « à examiner » pour les seuls motifs levables ; contrat sans commercial d'un mois non arrêté ;
// contrat sans signature), 8 (T30 sous le titre du tableau des contrats, T32, T33 à la suite de T3, T25 ; état vide qui tient
// compte des contrats) ; critères observables 1, 4 et 5 (§ 4) ; § 5 : « parcours E2E de l'écran « État à une date » avec un
// contrat ». Textes de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080, commentaire 8185077143, § 5 : T21, T22, T30, T32,
// T33), repris mot pour mot ; libellés de Claude Code (lib/etatCommissions.ts).
//
// Parcours critique (règle 2 de la méthode : montants, rémunération), dans Chromium, en un test qui crée toutes ses données (préfixe
// TEST, suffixe unique) et ne dépend d'aucun autre fichier :
//  1. Un commercial K, son plan (version du 01-01-2023 : abonnements en développé à 2 %, posée en SQL comme
//     commissions-contrats-arrete.spec.ts) et cinq abonnements d'un même client, créés par l'API : B (signé le 20-09-2023, créé le
//     premier), A (12-09-2023), E (18-09-2023, sans engagement), N (22-09-2023, sans commercial) et U (sans date de signature).
//  2. Le super administrateur ouvre « État à une date » : notes T3 puis T33, lecture T32 ; au 11-09-2023, veille de A, aucun
//     contrat compté de K, seul U listé sans montant ; au 12-09-2023, jour de signature de A, A seul ; au 30-09-2023, A puis B
//     (triés par signature et non par création), E, N et U sans montant, T30, T25, unités « Commission de contrat » et totaux ; au
//     jour de la société, les deux contrats toujours retenus (mois non arrêté), « exercice antérieur » selon l'exercice de la base.
//  3. Au 31-12-1999, avant toute donnée des parcours : état vide qui tient compte des contrats (« Aucune commission retenue à cette
//     date. ») et, à part, le tableau « Contrats sans montant » avec U.
//  4. Les cinq contrats annulés : au 30-09-2023, ni comptés ni listés.
//
// Montants (lus tels que le serveur les rend, affichés au centime, chiffrés : mois 09-2023 jamais arrêté) :
//  - A : 3 × 12,45 € + 1 × 30,00 € par mois, engagement de 24 mois, 2 % en développé : prix de la période 37,35 + 30,00 = 67,35 € ;
//    base 67,35 × 24 = 1 616,40 € ; commission 2 % × 1 616,40 = 32,328, arrondie au centime : 32,33 €.
//    Lectures écartées : quantité ignorée ((12,45 + 30,00) × 24 = 1 018,80 €, 20,38 €) ; une seule ligne (896,40 €, 17,93 €) ;
//    engagement compté sur 23 périodes (1 549,05 €, 30,98 €) ; commission tronquée (32,32 €).
//  - B : 1 × 50,00 € par mois, engagement de 12 mois : base 600,00 € ; commission 12,00 €.
//  - Totaux de K : 32,33 € au 12-09-2023 (écarte B retenu avant sa signature, 44,33 €, et A écarté le jour de sa signature,
//    0,00 €) ; 44,33 € au 30-09-2023 dans les deux estimations (écarte un seul contrat retenu, 32,33 € ou 12,00 €, et les contrats
//    sans montant comptés pour un montant).
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier se rejoue sur une base conservée. Il
// ne laisse aucun état qui change les textes lus par les autres parcours :
//  - aucun arrêté ; contrats signés en 09-2023, mois qu'aucun parcours ne lit ni n'arrête (leurs arrêtés partent de 01-2001, un mois
//    par parcours ; règle du premier arrêté : 09-2023 suit 01-2001) ;
//  - les cinq contrats sont annulés à la fin (dans le test, et à défaut après lui) : un contrat annulé n'est ni compté ni listé
//    (domaines/commissions/contrats.ts), ni au relevé du mois du jour (U, sans signature, y serait listé), ni à l'état à aucune date
//    (U et N y seraient listés au 31-12-1999 ou après 09-2023, lus par commissions-etat.spec.ts) ;
//  - début des contrats au premier jour du mois suivant le jour de la société (aucune échéance due ni facture) ;
//  - lignes, montants et totaux des autres commerciaux et des autres clients ne sont pas lus ; l'exercice de la société n'est pas
//    modifié (d'autres fichiers le règlent) : « exercice antérieur » est comparé à la réponse du serveur ;
//  - le fait générateur (Commande, sans jour de coupure) est rendu à sa valeur d'avant après le parcours.

type Compte = { id: string; name: string };
type Reglages = { faitGenerateur: string | null; jourCoupure: number | null };
type Contrat = { id: string; libelle: string };
type Groupes = Record<'ARRETE_AU_PLUS_TARD' | 'ARRETE_APRES' | 'NON_ARRETE', number>;
type Totaux = { groupes: Groupes; total: number; dontExerciceAnterieur: number };
type Unite = {
  type: 'MOIS' | 'COMPLEMENT' | 'REGULARISATION' | 'CONTRAT'; commercialId: string; contratId?: string; mois: string | null; jour?: string | null; moisDu: string;
  groupe: string; arreteLe: string | null; exerciceAnterieur: boolean; montantMois: number; montantDate: number;
};
type ContratEtat = {
  contratId: string; libelle: string; type: string; client: { id: string; nom: string }; commercialId: string; commercial: string; jourSignature: string;
  jourSignatureFigee: string | null; signatureVidee: boolean; mode: string; valeur: number; commission: number; mois: string; moisDu: string; statutMois: string;
  tardif: boolean; fige: boolean; groupe: string; arreteLe: string | null; exerciceAnterieur: boolean;
  detail: { base: number | null; periodes: number | null; prixPeriode: number };
};
type SansMontantEtat = {
  contratId: string; client: { id: string; nom: string }; commercialId: string | null; commercial: string | null; jourSignature: string | null; motif: string;
  levable: boolean; mois: string | null; exerciceAnterieur: boolean;
};
type Etat = {
  date: string; aujourdhui: string; lectureLe: string; dateParDefaut: string; exercice: { debut: string; cloture: string } | null; avertissements: string[];
  unites: Unite[]; lignes: unknown[]; contrats: ContratEtat[]; contratsSansMontant: SansMontantEtat[];
  commerciaux: Array<{ commercialId: string; partMois: Totaux; partDate: Totaux }>;
};

// Textes de l'avis de l'expert-comptable (mot pour mot) et libellés de l'écran (lib/etatCommissions.ts, lib/commissionsContrats.ts).
const T3 = 'À la clôture d’un exercice, les commissions acquises et non versées, ainsi que les charges sociales qui s’y rapportent, s’inscrivent en charges à payer, que le mois soit arrêté ou non ; tant que leur montant n’est pas exactement déterminé, l’estimation peut relever d’une provision. Iris ne calcule ni ces charges sociales ni l’incidence éventuelle sur les congés payés : le cabinet de la société en arrête le montant.';
const T9 = 'Iris ne connaît pas la paie : un mois arrêté avant la date peut n’avoir pas encore été versé, et une avance a pu être versée sur un mois non arrêté. Rapprochez cet état des bulletins de paie.';
const T10 = 'Chaque part est arrondie au centime ; le montant de chaque commercial pour chaque mois est arrondi une seule fois, comme au relevé : la somme des parts affichées peut en différer de quelques centimes.';
const T25 = 'Une commission de contrat est arrondie au centime, contrat par contrat, puis ajoutée au montant dû du mois.';
const T30 = 'Commission de contrat : retenue si le contrat est signé au plus tard à la date ; hors barème, son montant est le même dans les deux estimations.';
const T32 = 'Les montants figés viennent des relevés arrêtés ; les montants indicatifs changent avec les affaires, contrats, avoirs et coûts saisis ensuite.';
const T33 = 'La commission d’un contrat signé au plus tard à la clôture est acquise à la signature pour son montant entier, même si les échéances ou les loyers courent sur les exercices suivants : elle relève de l’exercice de la signature. Un contrat listé sans montant (signature, loyer HT ou commercial à saisir) peut cacher une commission due : il est à examiner.';
const T21_SIGNATURE = 'Commission non calculée : date de signature à saisir. Elle sera comptée après la saisie, dans le mois de commission de la signature s’il est encore ouvert, sinon au premier mois ouvert.';
const T22_SANS_ENGAGEMENT = 'Aucune commission : contrat sans engagement, mode en développé.';
const TEXTE_COMMERCIAL_A_SAISIR = 'Commission non calculée : commercial à saisir. Tant que le mois de commission de la signature n’est pas arrêté (ou que la date de signature manque), un commercial peut encore être saisi sur le contrat ; sa commission est alors calculée selon le plan de ce commercial, si ce plan en prévoit une pour ce type de contrat.';
const N1_ETAT_VIDE = 'Aucune commission retenue à cette date.';
const TITRE_CONTRATS = 'Commissions de contrats, par date de signature';
const TITRE_SANS_MONTANT = 'Contrats sans montant';
const A_EXAMINER = 'à examiner';
const EXERCICE_ANTERIEUR = 'Exercice antérieur';

const fr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('-');
const premierDuMoisSuivant = (iso: string) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 1)).toISOString().slice(0, 10);
// Montant au centime tel que l'affiche fmtEuroCentime (fr-FR) : espace fine insécable des milliers, insécable avant « € ».
const eur = (texte: string) => `${texte.replace(/ /g, '\u202f')}\u00a0€`;
const suffixe = () => `${Date.now()}${randomInt(1000, 10000)}`;
// Jour civil (AAAA-MM-JJ) et heure (HH:MM) d'un instant au fuseau de la société.
const jourDans = (fuseau: string, instant: string) => new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
const heureDans = (fuseau: string, instant: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: fuseau, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant));

function clientApi(request: APIRequestContext, token: string) {
  return async <T>(methode: 'get' | 'post' | 'put' | 'patch', chemin: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return (reponse.status() === 204 ? null : await reponse.json()) as T;
  };
}

// Pilote PostgreSQL du serveur, sur la base des parcours (comme commissions-contrats-arrete.spec.ts) : plan, version datée du passé
// et attribution, en mode réplica limité à la transaction.
type ClientPg = { connect(): Promise<void>; query(texte: string, valeurs?: unknown[]): Promise<{ rowCount: number | null }>; end(): Promise<void> };
const { Client } = createRequire(new URL('../../../server/package.json', import.meta.url))('pg') as { Client: new (config: { connectionString: string }) => ClientPg };
async function enReplica(requetes: Array<[string, unknown[]]>) {
  expect(process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL vise la base des parcours').toBeTruthy();
  const pg = new Client({ connectionString: String(process.env.E2E_DATABASE_URL || '') });
  await pg.connect();
  try {
    await pg.query('BEGIN');
    await pg.query('SET LOCAL session_replication_role = replica');
    for (const [texte, valeurs] of requetes) expect((await pg.query(texte, valeurs)).rowCount, texte).toBe(1);
    await pg.query('COMMIT');
  } catch (erreur) {
    await pg.query('ROLLBACK').catch(() => undefined);
    throw erreur;
  } finally {
    await pg.end();
  }
}

// Saisie d'une date et lecture rendue au navigateur (la réponse de GET /api/commissions/etat est celle que l'écran affiche).
async function afficher(page: Page, saisie: string): Promise<Etat> {
  await page.getByLabel('Date de l’état').fill(saisie);
  const [reponse] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/commissions/etat') && r.request().method() === 'GET'),
    page.getByRole('button', { name: 'Afficher', exact: true }).click(),
  ]);
  expect(reponse.status(), `état au ${saisie}`).toBe(200);
  const corps = (await reponse.json()) as Etat;
  await expect(intitule(page)).toHaveText(`État des commissions acquises au ${saisie} : état préparatoire à la clôture des comptes ; il ne vaut ni écriture comptable ni bulletin de paie.`);
  return corps;
}
// Intitulé T1 de l'état affiché (seul titre de niveau 2 de l'onglet).
const intitule = (page: Page) => page.getByTestId('etat-commissions').getByRole('heading', { level: 2 });
// Ouvre l'onglet « État à une date » et attend la fin de toutes les lectures de l'état sans date (React en StrictMode lance deux
// fois la lecture initiale sur le serveur de développement : une réponse tardive remplacerait l'état d'une date saisie ensuite ;
// même procédé que commissions-etat.spec.ts). Rend la première réponse.
async function ouvrirEtat(page: Page): Promise<Etat> {
  const enVol = new Set<Request>();
  const suivre = (r: Request) => { if (r.url().includes('/api/commissions/etat')) enVol.add(r); };
  const finir = (r: Request) => { enVol.delete(r); };
  page.on('request', suivre);
  page.on('requestfinished', finir);
  page.on('requestfailed', finir);
  try {
    const [premiere] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/commissions/etat') && !r.url().includes('date=') && r.request().method() === 'GET'),
      page.getByRole('button', { name: 'État à une date', exact: true }).click(),
    ]);
    await expect.poll(() => enVol.size, { message: 'lectures initiales de l’état terminées' }).toBe(0);
    await expect(intitule(page)).toBeVisible();
    return (await premiere.json()) as Etat;
  } finally {
    page.off('request', suivre);
    page.off('requestfinished', finir);
    page.off('requestfailed', finir);
  }
}
const section = (page: Page, titre: string) => page.locator('section').filter({ has: page.getByRole('heading', { level: 3, name: titre, exact: true }) });
const tableauTotaux = (page: Page, titre: string) => page.locator('div.overflow-x-auto').filter({ has: page.getByRole('heading', { level: 4, name: titre, exact: true }) });
// Notes de l'état (bloc role="note" enfant direct de l'état : les alertes de remplacement des tableaux portent aussi ce rôle).
const notes = (page: Page) => page.getByTestId('etat-commissions').locator(':scope > [role="note"]');
const tableComptes = (page: Page) => page.getByRole('table', { name: 'Commissions de contrats', exact: true });
const tableSansMontant = (page: Page) => page.getByRole('table', { name: TITRE_SANS_MONTANT, exact: true });

// Texte de chaque cellule des rangées d'une table qui contiennent un texte, espaces ASCII réduites (les espaces insécables du format
// monétaire restent) ; [] si la table est absente.
async function rangees(table: Locator, filtre: string) {
  const lignes = table.locator('tbody tr').filter({ hasText: filtre });
  const n = await lignes.count();
  const resultat: string[][] = [];
  for (let i = 0; i < n; i += 1) {
    const cellules = await lignes.nth(i).locator('th, td').allTextContents();
    resultat.push(cellules.map((c) => c.replace(/[ \t\n]+/g, ' ').trim()));
  }
  return resultat;
}
const entetes = async (table: Locator) => (await table.locator('thead th').allTextContents()).map((c) => c.replace(/[ \t\n]+/g, ' ').trim());

test.describe('État des commissions à une date avec les commissions de contrats (sous-lot I-4b-3) : écran de l’administration', () => {
  let reglagesInitiaux: Reglages | null = null;
  // Contrats du parcours pas encore annulés : annulés après le test s'il s'arrête avant de le faire.
  const aAnnuler = new Set<string>();
  test.beforeEach(async ({ request, session }) => {
    const appel = clientApi(request, session.token);
    reglagesInitiaux = (await appel<{ reglages: Reglages }>('get', '/plans-commerciaux')).reglages;
    await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
  });
  test.afterEach(async ({ request, session }) => {
    const appel = clientApi(request, session.token);
    for (const id of [...aAnnuler]) {
      await appel('patch', `/contrats-recurrents/${id}/statut`, { statut: 'ANNULE', motif: 'TEST fin du parcours de l’état des commissions' });
      aAnnuler.delete(id);
    }
    if (!reglagesInitiaux) return;
    await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: reglagesInitiaux.faitGenerateur, jourCoupure: reglagesInitiaux.jourCoupure });
    reglagesInitiaux = null;
  });

  test('le super administrateur lit l’état à une date avec des abonnements chiffrés : contrat retenu à partir du jour de sa signature (32,33 € puis 44,33 €), triés par signature, unités « Commission de contrat » au même montant dans les deux estimations, T30, T25, T32, T33 à la suite de T3 ; « Contrats sans montant » hors des totaux (sans engagement, commercial à saisir, signature à saisir ; « à examiner » pour les seuls motifs levables) ; « exercice antérieur » selon l’exercice ; état vide qui tient compte des contrats ; contrats annulés ni comptés ni listés', async ({ request, session, connexion, creerClient }) => {
    test.setTimeout(180_000);
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string };
    const s = suffixe();
    const { fuseauHoraire } = await appel<{ fuseauHoraire?: string | null }>('get', '/company');
    const fuseau = fuseauHoraire || 'Europe/Paris';

    // 1. Commercial, plan (version du 01-01-2023 : abonnements en développé à 2 %), attribution du 01-01-2023.
    const K = await appel<Compte>('post', '/users', { email: `test.i4b3.commercial.${s}@iris.test`, name: `TEST Commercial état contrats ${s}`, role: 'COMMERCIAL' });
    const plan = { id: randomUUID(), nom: `TEST Plan état contrats ${s}` };
    await enReplica([
      ['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [plan.id, plan.nom, moi.id]],
      [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel",
        "primeObjectifMarge", "primeSuiviAdministratif", "createdById", "recurrentAbonnementMode", "recurrentAbonnementValeur", "recurrentLocationMode", "recurrentLocationValeur",
        "retractationAnnuleCommission")
       VALUES ($1, $2, '2023-01-01'::date, '[]'::jsonb, '[]'::jsonb, 0, 0, 0, 0, 0, $3, 'DEVELOPPE', 2, 'AUCUNE', NULL, false)`, [randomUUID(), plan.id, moi.id]],
      ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, \'2023-01-01\'::date, $4)', [randomUUID(), K.id, plan.id, moi.id]],
    ]);

    // Abonnements mensuels d'un client à lui, à échoir, début au premier jour du mois suivant le jour de la société (lignes datées
    // de ce début : aucune échéance due pendant le parcours).
    const client = await creerClient(`état contrats ${s}`, false);
    const jourSociete = (await appel<Etat>('get', '/commissions/etat')).aujourdhui;
    const debut = premierDuMoisSuivant(jourSociete);
    const ligne = (designation: string, quantite: string, prix: string) => ({
      designation, nature: 'PRESTATION', quantite, prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(debut),
    });
    const abonnement = async (libelle: string, o: { signeLe: string | null; engagement: number | null; commercial: Compte | null; lignes: object[] }) => {
      const c = await appel<Contrat>('post', '/contrats-recurrents', {
        clientId: client.id, type: 'ABONNEMENT', libelle, dateDebut: fr(debut), dateSignature: o.signeLe ? fr(o.signeLe) : null, periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
        dureeEngagementMois: o.engagement, ...(o.engagement === null ? {} : { reconductionTacite: false }), tauxRemise: null, tauxAugmentation: '0', preavisMois: 1,
        regimeConsommateur: false, commercialId: o.commercial?.id ?? null, lignes: o.lignes,
      });
      aAnnuler.add(c.id);
      return c;
    };
    // B créé avant A et signé après lui : le tableau suit la signature, non la création.
    const B = await abonnement(`TEST Maintenance état ${s}`, { signeLe: '2023-09-20', engagement: 12, commercial: K, lignes: [ligne('Maintenance', '1', '50')] });
    const A = await abonnement(`TEST Télésurveillance état ${s}`, {
      signeLe: '2023-09-12', engagement: 24, commercial: K, lignes: [ligne('Détecteur d’ouverture', '3', '12,45'), ligne('Télésurveillance', '1', '30')],
    });
    const E = await abonnement(`TEST Sans engagement état ${s}`, { signeLe: '2023-09-18', engagement: null, commercial: K, lignes: [ligne('Télésurveillance', '1', '30')] });
    const N = await abonnement(`TEST Sans commercial état ${s}`, { signeLe: '2023-09-22', engagement: 12, commercial: null, lignes: [ligne('Télésurveillance', '1', '30')] });
    const U = await abonnement(`TEST À signer état ${s}`, { signeLe: null, engagement: 12, commercial: K, lignes: [ligne('Télésurveillance', '1', '30')] });
    const nom = new Map([[A.id, 'A'], [B.id, 'B'], [E.id, 'E'], [N.id, 'N'], [U.id, 'U']]);
    const contratCellule = (c: Contrat) => `${client.raisonSociale}Abonnement · ${c.libelle}`;
    const signatureA = `Contrat ${A.libelle}, signé le 12-09-2023 : 2 % de ${eur('1 616,40')} ; base : ${eur('67,35')} par période de 1 mois × 24 périodes (engagement de 24 mois).`
      + `Lignes en vigueur au début du contrat (${fr(debut)}), au prix de la période affiché sur le contrat : Détecteur d’ouverture (quantité 3) : ${eur('37,35')} ; Télésurveillance (quantité 1) : ${eur('30,00')}.`;
    const signatureB = `Contrat ${B.libelle}, signé le 20-09-2023 : 2 % de ${eur('600,00')} ; base : ${eur('50,00')} par période de 1 mois × 12 périodes (engagement de 12 mois).`
      + `Lignes en vigueur au début du contrat (${fr(debut)}), au prix de la période affiché sur le contrat : Maintenance (quantité 1) : ${eur('50,00')}.`;

    // Lecture du serveur (corps rendu au navigateur) : contrats du client du parcours, unités et totaux de K. « Exercice antérieur »
    // (règle 2, N2 de la règle 5) : signature avant le premier jour de l'exercice de la date, quand un exercice la contient.
    const anterieur = (corps: Etat, jour: string | null) => corps.exercice !== null && jour !== null && jour < corps.exercice.debut;
    const marque = (corps: Etat, jour: string | null) => (anterieur(corps, jour) ? EXERCICE_ANTERIEUR : '');
    const lu = (corps: Etat) => ({
      comptes: corps.contrats.filter((k) => k.client.id === client.id).map((k) => ({
        k: nom.get(k.contratId), commercial: k.commercialId === K.id, jour: k.jourSignature, fige: k.fige, tardif: k.tardif, mois: k.mois, moisDu: k.moisDu, groupe: k.groupe,
        mode: k.mode, valeur: k.valeur, base: k.detail.base, periodes: k.detail.periodes, prixPeriode: k.detail.prixPeriode, commission: k.commission, anterieur: k.exerciceAnterieur,
      })),
      sansMontant: corps.contratsSansMontant.filter((k) => k.client.id === client.id).map((k) => [nom.get(k.contratId), k.motif, k.levable, k.jourSignature, k.commercialId, k.exerciceAnterieur]),
      unites: corps.unites.filter((u) => u.commercialId === K.id).map((u) => [u.type, nom.get(u.contratId ?? ''), u.mois, u.jour, u.moisDu, u.groupe, u.exerciceAnterieur, u.montantMois, u.montantDate]),
      totaux: corps.commerciaux.filter((c) => c.commercialId === K.id).map((c): [Totaux, Totaux] => [c.partMois, c.partDate]),
    });
    const compteA = (corps: Etat) => ({
      k: 'A', commercial: true, jour: '2023-09-12', fige: false, tardif: false, mois: '2023-09', moisDu: '2023-09', groupe: 'NON_ARRETE',
      mode: 'DEVELOPPE', valeur: 2, base: 1616.4, periodes: 24, prixPeriode: 67.35, commission: 32.33, anterieur: anterieur(corps, '2023-09-12'),
    });
    const compteB = (corps: Etat) => ({
      k: 'B', commercial: true, jour: '2023-09-20', fige: false, tardif: false, mois: '2023-09', moisDu: '2023-09', groupe: 'NON_ARRETE',
      mode: 'DEVELOPPE', valeur: 2, base: 600, periodes: 12, prixPeriode: 50, commission: 12, anterieur: anterieur(corps, '2023-09-20'),
    });
    // Totaux de K, identiques dans les deux estimations (part du mois, part à la date) : tout au groupe des mois non arrêtés.
    const totauxK = (montant: number, dontAnterieur: number) => {
      const t = { groupes: { ARRETE_AU_PLUS_TARD: 0, ARRETE_APRES: 0, NON_ARRETE: montant }, total: montant, dontExerciceAnterieur: dontAnterieur };
      return [[t, t]];
    };
    const sansMontantU = (corps: Etat) => ['U', 'SIGNATURE_A_SAISIR', true, null, K.id, anterieur(corps, null)];
    const rangeeU = ['à saisir', K.name, contratCellule(U), `${T21_SIGNATURE}${A_EXAMINER}`];

    // 2. « État à une date » du super administrateur.
    const page = await connexion('SA');
    await page.goto('/commissions', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Commissions', level: 1 })).toBeVisible();
    await ouvrirEtat(page);

    // Au 11-09-2023, veille de la signature de A (critère 1 : un contrat dont la signature suit la date n'est pas retenu) : aucun
    // contrat compté ni unité de K ; seul U (sans date de signature) est listé sans montant (critère 5) ; E et N, signés après la
    // date, ne le sont pas.
    let corps = await afficher(page, '11-09-2023');
    expect(lu(corps)).toEqual({ comptes: [], sansMontant: [sansMontantU(corps)], unites: [], totaux: [] });
    expect(await rangees(tableComptes(page), client.raisonSociale)).toEqual([]);
    expect(await rangees(tableSansMontant(page), client.raisonSociale)).toEqual([rangeeU]);
    // Ni montant dû ni total pour K (la section des primes du mois à cheval, 09-2023, liste chaque commercial doté d'un plan).
    expect(await rangees(section(page, 'Montants dus'), K.name)).toEqual([]);
    expect(await rangees(section(page, 'Totaux'), K.name)).toEqual([]);
    // Notes : T3, puis T33 à sa suite (règle 8), T9, T10 ; lecture : T32, seconde phrase.
    const p = notes(page).locator('p');
    expect((await p.allTextContents()).slice(0, 4)).toEqual([T3, T33, T9, T10]);
    await expect(page.getByText(`Lu le ${fr(jourDans(fuseau, corps.lectureLe))} à ${heureDans(fuseau, corps.lectureLe)}. ${T32}`, { exact: true })).toBeVisible();

    // Au 12-09-2023, jour de la signature de A (le jour même compris, règle 2) : A seul, 32,33 €, chiffré (mois 09-2023 non
    // arrêté), même montant dans les deux estimations (règle 1) ; B (20-09) n'est pas retenu ; seul U sans montant.
    corps = await afficher(page, '12-09-2023');
    expect(lu(corps)).toEqual({
      comptes: [compteA(corps)],
      sansMontant: [sansMontantU(corps)],
      unites: [['CONTRAT', 'A', null, '2023-09-12', '2023-09', 'NON_ARRETE', anterieur(corps, '2023-09-12'), 32.33, 32.33]],
      totaux: totauxK(32.33, anterieur(corps, '2023-09-12') ? 32.33 : 0),
    });
    expect(await rangees(tableComptes(page), client.raisonSociale)).toEqual([
      [`12-09-2023${marque(corps, '2023-09-12')}`, K.name, contratCellule(A), signatureA, '09-2023non arrêtée, indicative', eur('32,33')],
    ]);
    expect(await rangees(section(page, 'Montants dus'), K.name)).toEqual([
      [K.name, `Commission de contrat${A.libelle}${marque(corps, '2023-09-12')}`, '12-09-2023', '09-2023non arrêté, indicatif', eur('32,33'), eur('32,33')],
    ]);
    expect(await rangees(tableSansMontant(page), client.raisonSociale)).toEqual([rangeeU]);

    // Au 30-09-2023, mois terminé : A puis B (triés par signature), 44,33 € pour K dans les deux estimations, un seul tableau des
    // totaux ; E (sans engagement : motif définitif, sans « à examiner »), N (commercial à saisir, mois non arrêté) et U listés une
    // fois chacun, triés par signature, U en dernier, hors des totaux.
    corps = await afficher(page, '30-09-2023');
    const antA = anterieur(corps, '2023-09-12'), antB = anterieur(corps, '2023-09-20');
    expect(lu(corps)).toEqual({
      comptes: [compteA(corps), compteB(corps)],
      sansMontant: [
        ['E', 'SANS_ENGAGEMENT', false, '2023-09-18', K.id, anterieur(corps, '2023-09-18')],
        ['N', 'COMMERCIAL_A_SAISIR', true, '2023-09-22', null, anterieur(corps, '2023-09-22')],
        sansMontantU(corps),
      ],
      unites: expect.arrayContaining([
        ['CONTRAT', 'A', null, '2023-09-12', '2023-09', 'NON_ARRETE', antA, 32.33, 32.33],
        ['CONTRAT', 'B', null, '2023-09-20', '2023-09', 'NON_ARRETE', antB, 12, 12],
      ]),
      totaux: totauxK(44.33, (antA ? 32.33 : 0) + (antB ? 12 : 0)),
    });
    expect(lu(corps).unites).toHaveLength(2);
    const contrats = section(page, TITRE_CONTRATS);
    await expect(contrats.getByText(T30, { exact: true })).toBeVisible();
    expect(await entetes(tableComptes(page))).toEqual(['Signature', 'Commercial', 'Contrat', 'Base', 'Dû au mois', 'Commission']);
    expect(await rangees(tableComptes(page), client.raisonSociale)).toEqual([
      [`12-09-2023${marque(corps, '2023-09-12')}`, K.name, contratCellule(A), signatureA, '09-2023non arrêtée, indicative', eur('32,33')],
      [`20-09-2023${marque(corps, '2023-09-20')}`, K.name, contratCellule(B), signatureB, '09-2023non arrêtée, indicative', eur('12,00')],
    ]);
    expect(await entetes(tableSansMontant(page))).toEqual(['Signature', 'Commercial', 'Contrat', 'Sans montant']);
    expect(await rangees(tableSansMontant(page), client.raisonSociale)).toEqual([
      [`18-09-2023${marque(corps, '2023-09-18')}`, K.name, contratCellule(E), T22_SANS_ENGAGEMENT],
      [`22-09-2023${marque(corps, '2023-09-22')}`, 'à saisir', contratCellule(N), `${TEXTE_COMMERCIAL_A_SAISIR}${A_EXAMINER}`],
      rangeeU,
    ]);
    // Unités « Commission de contrat », dans l'ordre que rend le serveur, rattachées au jour de signature.
    const rangeeUnite = { A: [`Commission de contrat${A.libelle}${marque(corps, '2023-09-12')}`, '12-09-2023', eur('32,33')], B: [`Commission de contrat${B.libelle}${marque(corps, '2023-09-20')}`, '20-09-2023', eur('12,00')] };
    expect(await rangees(section(page, 'Montants dus'), K.name)).toEqual(lu(corps).unites.map(([, k]) => {
      const [libelle, jour, montant] = rangeeUnite[k as 'A' | 'B'];
      return [K.name, libelle, jour, '09-2023non arrêté, indicatif', montant, montant];
    }));
    // Totaux : un seul tableau (aucun mois à cheval sur un dernier jour de mois ; les contrats ont le même montant dans les deux
    // estimations), K à 44,33 € au groupe des mois non arrêtés.
    const zero = eur('0,00');
    await expect(tableauTotaux(page, 'Totaux selon la part du mois')).toHaveCount(0);
    const totaux = tableauTotaux(page, 'Totaux');
    expect(await entetes(totaux)).toEqual(['Commercial', 'Mois arrêtés au plus tard le 30-09-2023', 'Mois arrêtés après le 30-09-2023 : montant figé', 'Mois non arrêtés : montant indicatif', 'Total', 'Dont exercice antérieur']);
    const dontAnterieur = (antA ? 32.33 : 0) + (antB ? 12 : 0);
    expect(await rangees(totaux, K.name)).toEqual([[K.name, zero, zero, eur('44,33'), eur('44,33'), eur(dontAnterieur.toFixed(2).replace('.', ','))]]);
    // T25 à la suite de la phrase de l'arrondi quand l'état compte des contrats (règle 8).
    expect((await p.allTextContents()).slice(0, 5)).toEqual([T3, T33, T9, T10, T25]);
    // Aucune date technique ni code du serveur à l'écran (texte rendu, cellules séparées : un libellé à suffixe numérique suivi
    // d'une date JJ-MM-AAAA ne forme pas une date AAAA-MM-JJ).
    expect(await page.getByTestId('etat-commissions').innerText()).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b|SIGNATURE_A_SAISIR|SANS_ENGAGEMENT|COMMERCIAL_A_SAISIR|NON_ARRETE|DEVELOPPE|ABONNEMENT|1616\.4|32\.33|44\.33/);

    // Au jour de la société : A et B toujours retenus (mois 09-2023 non arrêté), quel que soit l'exercice ; « exercice antérieur »
    // si l'exercice de la date commence après leur signature (critère 4) ; E, N et U toujours listés (N : mois non arrêté).
    corps = await afficher(page, fr(jourSociete));
    expect(corps.date).toBe(jourSociete);
    const lus = lu(corps);
    expect({ comptes: lus.comptes, sansMontant: lus.sansMontant }).toEqual({
      comptes: [compteA(corps), compteB(corps)],
      sansMontant: [
        ['E', 'SANS_ENGAGEMENT', false, '2023-09-18', K.id, anterieur(corps, '2023-09-18')],
        ['N', 'COMMERCIAL_A_SAISIR', true, '2023-09-22', null, anterieur(corps, '2023-09-22')],
        sansMontantU(corps),
      ],
    });
    expect(await rangees(tableComptes(page), client.raisonSociale)).toEqual([
      [`12-09-2023${marque(corps, '2023-09-12')}`, K.name, contratCellule(A), signatureA, '09-2023non arrêtée, indicative', eur('32,33')],
      [`20-09-2023${marque(corps, '2023-09-20')}`, K.name, contratCellule(B), signatureB, '09-2023non arrêtée, indicative', eur('12,00')],
    ]);
    expect(await rangees(tableSansMontant(page), client.raisonSociale)).toEqual([
      [`18-09-2023${marque(corps, '2023-09-18')}`, K.name, contratCellule(E), T22_SANS_ENGAGEMENT],
      [`22-09-2023${marque(corps, '2023-09-22')}`, 'à saisir', contratCellule(N), `${TEXTE_COMMERCIAL_A_SAISIR}${A_EXAMINER}`],
      rangeeU,
    ]);
    // Unités et sous-total « exercice antérieur » de K selon l'exercice de la date (aucun sans exercice saisi).
    const antA2 = anterieur(corps, '2023-09-12'), antB2 = anterieur(corps, '2023-09-20');
    expect(lus.unites).toEqual(expect.arrayContaining([
      ['CONTRAT', 'A', null, '2023-09-12', '2023-09', 'NON_ARRETE', antA2, 32.33, 32.33],
      ['CONTRAT', 'B', null, '2023-09-20', '2023-09', 'NON_ARRETE', antB2, 12, 12],
    ]));
    expect(lus.unites).toHaveLength(2);
    expect(lus.totaux).toEqual(totauxK(44.33, (antA2 ? 32.33 : 0) + (antB2 ? 12 : 0)));

    // 3. Au 31-12-1999, avant tout plan et toute affaire des parcours : aucune unité, aucune affaire, aucun contrat compté ; l'état
    // vide le dit (« Aucune commission retenue à cette date. ») et liste à part les contrats sans montant, dont U.
    corps = await afficher(page, '31-12-1999');
    expect([corps.unites.length, corps.lignes.length, corps.contrats.length]).toEqual([0, 0, 0]);
    expect(lu(corps)).toEqual({ comptes: [], sansMontant: [sansMontantU(corps)], unites: [], totaux: [] });
    await expect(page.getByTestId('etat-commissions').getByText(N1_ETAT_VIDE, { exact: true })).toBeVisible();
    for (const titre of ['Totaux', 'Montants dus', TITRE_CONTRATS]) await expect(page.getByRole('heading', { level: 3, name: titre, exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 3, name: TITRE_SANS_MONTANT, exact: true })).toBeVisible();
    expect(await rangees(tableSansMontant(page), client.raisonSociale)).toEqual([rangeeU]);
    expect(await p.allTextContents()).not.toContain(T25);
    expect((await p.allTextContents()).slice(0, 2)).toEqual([T3, T33]);

    // 4. Les cinq contrats annulés (fin du parcours) : un contrat annulé n'est ni compté ni listé (domaines/commissions/contrats.ts ;
    // règle 5 c : contrat sans commercial « non annulé »).
    for (const c of [A, B, E, N, U]) {
      await appel('patch', `/contrats-recurrents/${c.id}/statut`, { statut: 'ANNULE', motif: 'TEST fin du parcours de l’état des commissions' });
      aAnnuler.delete(c.id);
    }
    corps = await afficher(page, '30-09-2023');
    expect(lu(corps)).toEqual({ comptes: [], sansMontant: [], unites: [], totaux: [] });
    await expect(page.getByTestId('etat-commissions').locator('tbody tr').filter({ hasText: client.raisonSociale })).toHaveCount(0);
    await expect(page.getByTestId('etat-commissions').locator('tbody tr').filter({ hasText: K.name })).toHaveCount(0);
  });
});
