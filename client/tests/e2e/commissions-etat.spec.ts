import { randomInt, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { APIRequestContext, Locator, Page, Request } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (i), sous-lot I-3c-3b : écran de l'état des commissions acquises à une date. Cadrage d'I-3c-3, version 2 (#1080,
// commentaire 8177113281) : § 2 (lecteurs de GET /api/commissions, commercial refusé ; date future refusée ; date par défaut :
// clôture du dernier exercice clos, sinon le jour de la société), § 4 (groupes T8), § 5 (mois à cheval : deux estimations, primes
// à part), § 6 (affaires au plus tard à la date, triées par jour du fait générateur puis commercial ; affaire tardive T7), § 8
// (onglets « Relevés du mois » et « État à une date » ; date JJ-MM-AAAA et clôtures proposées, les plus récentes d'abord ; intitulé
// T1, lecture T2, phrase T3, avertissement T9, note T10 ; montants au centime ; vue imprimable par le navigateur) et § 11 (E2E :
// onglet, date par défaut, tri, statuts, deux parts, groupes, textes). Textes de l'expert-comptable : avis sur le cadrage
// (commentaire 8177035121, § 5 : T1 à T11), avis sur #1125 (T13, T15) et avis sur #1127 (29-12-2026 : T12 corrigé, R-1127-1, avec
// le début de l'exercice puis sa veille ; retouches N1 à N3 retenues par Claude Code : état vide, marque du mois à cheval sur la
// date, « mois non arrêté, données lues »). Consignes de Claude Code du 29-12-2026 au rédacteur des tests (commits de code 8e1992ef,
// puis 6320db63), dont le test T1 du contrôle de cohérence de #1127 : un mois à cheval aux estimations égales.
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier ne dépend d'aucune donnée d'un autre et
// se rejoue sur une base conservée. Ses montants sont ceux d'un commercial créé par le parcours (nom unique) : les lignes, montants
// dus et totaux des autres commerciaux de la base ne sont pas lus. Données posées en SQL, en mode réplica limité à la transaction,
// comme commissions-ecran.spec.ts (affaires signées à des jours passés ; plan daté du 01-01-2000).
//  - Affaire tardive : il faut un mois arrêté à la commande ; sur une base qui n'en a pas, le parcours arrête le prochain mois à
//    arrêter (01-2001 sur une base sans arrêté, comme commissions-ecran.spec.ts), avec une affaire d'un commercial à lui. L'affaire
//    tardive est signée le lendemain du premier jour de ce mois arrêté ; son complément est dû au premier mois ouvert.
//  - Mois à cheval : 06-2025 (estimations différentes) et 04-2025 (estimations égales), jamais arrêtés par les parcours (leurs
//    arrêtés partent de 01-2001, un mois par parcours).
//  - L'exercice de la société n'est pas modifié (d'autres fichiers le règlent) : la date par défaut, les clôtures proposées, la
//    marque « exercice antérieur » et l'avertissement « sans exercice » sont comparés à ce que rend le serveur au même moment.
// Le réglage du fait générateur (Commande, sans jour de coupure) est rendu à sa valeur d'avant après chaque parcours.

type Compte = { id: string; name: string; email: string };
type Reglages = { faitGenerateur: string | null; jourCoupure: number | null; commercialObligatoireDevis: boolean };
type Prochain = { mois: string; premierJour: string; dernierJour: string; termine: boolean; premier: boolean };
type Arrete = { mois: string; premierJour: string; dernierJour: string; faitGenerateur: string; jourCoupure: number | null };
type Totaux = { groupes: Record<'ARRETE_AU_PLUS_TARD' | 'ARRETE_APRES' | 'NON_ARRETE', number>; total: number; dontExerciceAnterieur: number };
type Unite = {
  type: 'MOIS' | 'COMPLEMENT' | 'REGULARISATION'; commercialId: string; mois: string | null; moisDu: string; groupe: string; arreteLe: string | null;
  exerciceAnterieur: boolean; aChevalSurLaDate: boolean; aChevalSurDebut: boolean; montantMois: number; montantDate: number;
};
type Ligne = {
  commercialId: string; chantierId: string; jourFaitGenerateur: string; mois: string; moisDu: string; statutMois: string; tardive: boolean; base: number;
  baseFigeeLe: string | null; partMois: number | null; partDate: number | null; exerciceAnterieur: boolean; avantDebutExercice: boolean; apresLaDate: boolean;
};
type Etat = {
  date: string; aujourdhui: string; lectureLe: string; dateParDefaut: string; exercice: { debut: string; cloture: string } | null;
  reglages: { faitGenerateur: string | null; jourCoupure: number | null }; avertissements: string[]; unites: Unite[]; lignes: Ligne[];
  primes: Array<{ commercialId: string; mois: string; figees: boolean; caALaDate: number; caDuMois: number }>;
  moisACheval: { mois: string; premierJour: string; dernierJour: string; joursDuMois: number; joursEcoules: number } | null;
  commerciaux: Array<{ commercialId: string; partMois: Totaux; partDate: Totaux }>;
};
type Exercices = { exercices: Array<{ cloture: string; statut: string }> };

// Textes de l'avis de l'expert-comptable (gabarits JJ-MM-AAAA, MM-AAAA, HH:MM), repris caractère pour caractère.
const T1 = 'État des commissions acquises au JJ-MM-AAAA : état préparatoire à la clôture des comptes ; il ne vaut ni écriture comptable ni bulletin de paie.';
// T2, seconde phrase remplacée par T32 depuis I-4b-3 (avis sur le cadrage d'I-4, § 5).
const T2 = 'Lu le JJ-MM-AAAA à HH:MM. Les montants figés viennent des relevés arrêtés ; les montants indicatifs changent avec les affaires, contrats, avoirs et coûts saisis ensuite.';
const T3 = 'À la clôture d’un exercice, les commissions acquises et non versées, ainsi que les charges sociales qui s’y rapportent, s’inscrivent en charges à payer, que le mois soit arrêté ou non ; tant que leur montant n’est pas exactement déterminé, l’estimation peut relever d’une provision. Iris ne calcule ni ces charges sociales ni l’incidence éventuelle sur les congés payés : le cabinet de la société en arrête le montant.';
const T6 = 'Primes d’un mois à cheval sur la date : objectif, chiffre d’affaires atteint à la date et sur le mois, jours du mois écoulés à la date. Leur rattachement à l’exercice relève du cabinet de la société.';
const T7 = 'Affaire tardive : payée par le complément de son mois d’origine (MM-AAAA), au mois MM-AAAA. Sa part est indicative ; le montant dû est le complément, qui peut en différer.';
const T8_AU_PLUS_TARD = 'Mois arrêtés au plus tard le JJ-MM-AAAA';
const T8_APRES = 'Mois arrêtés après le JJ-MM-AAAA : montant figé';
const T8_NON_ARRETE = 'Mois non arrêtés : montant indicatif';
const T8_EXERCICE_ANTERIEUR = 'Exercice antérieur : commission acquise avant le JJ-MM-AAAA et non arrêtée à la date.';
const T9 = 'Iris ne connaît pas la paie : un mois arrêté avant la date peut n’avoir pas encore été versé, et une avance a pu être versée sur un mois non arrêté. Rapprochez cet état des bulletins de paie.';
const T10 = 'Chaque part est arrondie au centime ; le montant de chaque commercial pour chaque mois est arrondi une seule fois, comme au relevé : la somme des parts affichées peut en différer de quelques centimes.';
const T12 = 'Mois à cheval sur le début de l’exercice : repris entier, son montant étant une seule créance. Ses affaires antérieures au JJ-MM-AAAA relevaient de la clôture précédente, au JJ-MM-AAAA : l’état à cette date en donne l’estimation.';
const T15 = 'Le fait générateur des commissions a changé depuis cette date : les affaires non figées sont lues selon le réglage actuel, et leur rattachement à la date peut différer de celui qui valait alors. Le cabinet de la société en apprécie l’effet.';
// Avis sur #1127, § 3.4 : N1 à N3 et phrase des estimations égales (dite exacte).
const N1_ETAT_VIDE = 'Aucune commission retenue à cette date.';
// N2 remplacée par T31 depuis I-4b-3 (avis sur le cadrage d'I-4, § 5).
const N2_MOIS_A_CHEVAL_DATE = 'Mois à cheval sur la date : seuls ses affaires et ses contrats signés au plus tard à la date ; primes à part.';
const N3_PRIMES_LUES = 'mois non arrêté, données lues';
// Textes du serveur (I-3c-3a : etat.ts, http/gardes.ts) et de l'écran (textes de Claude Code, lib/etatCommissions.ts et lib/commissions.ts).
const REFUS_DATE = 'La date de l’état est invalide (JJ-MM-AAAA).';
const REFUS_DATE_FUTURE = 'La date de l’état ne peut pas suivre aujourd’hui : les affaires à venir ne sont pas connues.';
const REFUS_ADMINISTRATION = 'Accès réservé aux administrateurs';
const AVERTISSEMENT_SANS_EXERCICE = 'Aucun exercice renseigné ne contient cette date : l’état ne montre que les montants non arrêtés à la date. Pour y ajouter ceux de l’exercice, le super administrateur renseigne la date de clôture de l’exercice (écran Société).';
const TEXTE_ESTIMATIONS_EGALES = 'La part du mois et la part à la date donnent les mêmes totaux.';
const TEXTE_AVANT_EXERCICE = 'antérieure au début de l’exercice';
const TEXTE_APRES_LA_DATE = 'fait générateur après la date';
const MOIS_OUVERT = 'Mois ouvert (montants indicatifs)';
const MOIS_ARRETE = 'Mois arrêté';

const remplir = (texte: string, ...valeurs: string[]) => { let i = 0; return texte.replace(/JJ-MM-AAAA|MM-AAAA|HH:MM/g, () => valeurs[i++]); };
const libelleMois = (cle: string) => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;
const fr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('-');
const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
// Montant au centime tel que l'affiche fmtEuroCentime (fr-FR) : espace fine insécable des milliers, insécable avant « € ».
const eur = (texte: string) => `${texte.replace(/ /g, '\u202f')}\u00a0€`;
const suffixe = () => `${Date.now()}${randomInt(1000, 10000)}`;
// Jour civil (AAAA-MM-JJ) et heure (HH:MM) d'un instant au fuseau de la société.
const jourDans = (fuseau: string, instant: string) => new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
const heureDans = (fuseau: string, instant: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: fuseau, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant));

function clientApi(request: APIRequestContext, token: string) {
  return async <T>(methode: 'get' | 'post' | 'put', chemin: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return (reponse.status() === 204 ? null : await reponse.json()) as T;
  };
}
type Appel = ReturnType<typeof clientApi>;

// Pilote PostgreSQL du serveur, sur la base des parcours (comme commissions-ecran.spec.ts).
type Lignes = { rows: Array<Record<string, unknown>>; rowCount: number | null };
type ClientPg = { connect(): Promise<void>; query(texte: string, valeurs?: unknown[]): Promise<Lignes>; end(): Promise<void> };
const { Client } = createRequire(new URL('../../../server/package.json', import.meta.url))('pg') as { Client: new (config: { connectionString: string }) => ClientPg };
async function avecBase<T>(travail: (pg: ClientPg) => Promise<T>): Promise<T> {
  expect(process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL vise la base des parcours').toBeTruthy();
  const pg = new Client({ connectionString: String(process.env.E2E_DATABASE_URL || '') });
  await pg.connect();
  try {
    return await travail(pg);
  } finally {
    await pg.end();
  }
}
const enReplica = (requetes: Array<[string, unknown[]]>) => avecBase(async (pg) => {
  await pg.query('BEGIN');
  try {
    await pg.query('SET LOCAL session_replication_role = replica');
    for (const [texte, valeurs] of requetes) expect((await pg.query(texte, valeurs)).rowCount, texte).toBe(1);
    await pg.query('COMMIT');
  } catch (erreur) {
    await pg.query('ROLLBACK').catch(() => undefined);
    throw erreur;
  }
});

// Données d'un parcours : client à lui, plan daté du 01-01-2000 (barème, objectif de CA et sa prime) attribué à ses commerciaux à
// cette date ; affaires signées (devis accepté, signé ce jour-là à 09:00 UTC, converti en chantier : chiffre d'affaires à la commande).
async function preparer(auteurId: string) {
  const s = suffixe();
  const ref = { clientId: randomUUID(), clientNom: `TEST Client état des commissions ${s}` };
  await enReplica([['INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, now())', [ref.clientId, ref.clientNom]]]);
  const plan = async (bareme: Array<{ plafond: number | null; taux: number }>, objectifCa: string, primeObjectifCa: string, commerciaux: Compte[]) => {
    const p = { id: randomUUID(), nom: `TEST Plan état des commissions ${suffixe()}` };
    await enReplica([
      ['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [p.id, p.nom, auteurId]],
      [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById")
        VALUES ($1, $2, '2000-01-01'::date, $3::jsonb, '[]'::jsonb, $4::numeric, $5::numeric, 0, 0, 0, $6)`, [randomUUID(), p.id, JSON.stringify(bareme), objectifCa, primeObjectifCa, auteurId]],
      ...commerciaux.map((c): [string, unknown[]] => ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, \'2000-01-01\'::date, $4)', [randomUUID(), c.id, p.id, auteurId]]),
    ]);
    return p;
  };
  const affaire = async (o: { commercial: Compte; nom: string; signeLe: string; totalHt: string }) => {
    const n = suffixe();
    const chantier = { id: randomUUID(), nom: `TEST ${o.nom} ${n}` };
    const devisId = randomUUID(), dossierId = randomUUID();
    await enReplica([
      [`INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
        VALUES ($1, $2, $3, $4, $5::timestamp, 'EN_COURS', $6::numeric, false, $7, $5::timestamp, now())`,
      [chantier.id, chantier.nom, ref.clientNom, ref.clientId, `${o.signeLe}T00:00:00.000Z`, o.totalHt, o.commercial.id]],
      [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "createdAt", "updatedAt")
        VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, $8::timestamp, now())`,
      [devisId, dossierId, `TEST-ETAT-${n}`, ref.clientId, `TEST Devis état des commissions ${n}`, o.totalHt, o.commercial.id, `${o.signeLe}T08:00:00.000Z`]],
      ['INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, \'TEST Signataire état\', $4, $5::timestamp, \'Europe/Paris\')',
        [randomUUID(), devisId, auteurId, `empreinte-etat-${n}`, `${o.signeLe}T09:00:00.000Z`]],
      ['INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, \'CHANTIER\', $4, 1)', [randomUUID(), devisId, dossierId, chantier.id]],
    ]);
    return chantier;
  };
  return { plan, affaire };
}

const creerCompte = (appel: Appel, libelle: string, role: string) => {
  const s = suffixe();
  return appel<Compte>('post', '/users', { email: `test.commissions.etat.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role });
};

// Un mois arrêté à la commande : le plus récent de la base, sinon le prochain mois à arrêter (01-2001 sur une base sans arrêté,
// comme commissions-ecran.spec.ts), arrêté par l'API avec une affaire d'un commercial du parcours.
async function arreteALaCommande(appel: Appel, auteurId: string): Promise<Arrete> {
  await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
  const existant = (await appel<Arrete[]>('get', '/commissions/arretes')).find((a) => a.faitGenerateur === 'COMMANDE');
  if (existant) return existant;
  const p = await appel<Prochain>('get', '/commissions/prochain-arrete');
  const cible = p.premier && p.mois > '2001-01' ? { mois: '2001-01', premierJour: '2001-01-01' } : { mois: p.mois, premierJour: p.premierJour };
  if (!(p.premier && p.mois > '2001-01')) expect(p.termine, `prochain mois à arrêter ${p.mois} terminé`).toBe(true);
  const { plan, affaire } = await preparer(auteurId);
  const commercial = await creerCompte(appel, 'Commercial arrêté', 'COMMERCIAL');
  await plan([{ plafond: null, taux: 10 }], '0', '0', [commercial]);
  await affaire({ commercial, nom: 'Affaire arrêtée', signeLe: decaler(cible.premierJour, 4), totalHt: '100.00' });
  expect((await appel<Prochain>('get', '/commissions/prochain-arrete')).mois, 'mois à arrêter').toBe(cible.mois);
  await appel('post', '/commissions/arretes', { mois: cible.mois });
  const arrete = (await appel<Arrete[]>('get', '/commissions/arretes')).find((a) => a.mois === cible.mois);
  expect(arrete?.faitGenerateur).toBe('COMMANDE');
  return arrete!;
}

// Saisie d'une date et lecture rendue au navigateur (la réponse de GET /api/commissions/etat est celle que l'écran affiche).
async function afficher(page: Page, saisie: string): Promise<{ statut: number; corps: Etat & { error?: string } }> {
  await page.getByLabel('Date de l’état').fill(saisie);
  const [reponse] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/commissions/etat') && r.request().method() === 'GET'),
    page.getByRole('button', { name: 'Afficher', exact: true }).click(),
  ]);
  return { statut: reponse.status(), corps: await reponse.json() };
}
// Intitulé T1 de l'état affiché (seul titre de niveau 2 de l'onglet).
const intitule = (page: Page) => page.getByTestId('etat-commissions').getByRole('heading', { level: 2 });
// Ouvre l'onglet « État à une date » et attend la fin de toutes les lectures de l'état sans date : les parcours tournent sur le
// serveur de développement de Vite, où React (StrictMode) lance deux fois la lecture initiale ; une réponse tardive remplacerait
// l'état d'une date saisie aussitôt après. Rend la première réponse (état à la date par défaut).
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
const rangeesDe = (zone: Locator, nom: string) => zone.locator('tbody tr').filter({ hasText: nom });

test.describe('État des commissions acquises à une date (I-3c-3b) : écran de l’administration', () => {
  let reglagesInitiaux: Reglages | null = null;
  test.beforeEach(async ({ request, session }) => {
    reglagesInitiaux = (await clientApi(request, session.token)<{ reglages: Reglages }>('get', '/plans-commerciaux')).reglages;
  });
  test.afterEach(async ({ request, session }) => {
    if (!reglagesInitiaux) return;
    await clientApi(request, session.token)('put', '/plans-commerciaux/reglages', reglagesInitiaux);
    reglagesInitiaux = null;
  });

  // Montants (commercial K, barème 5 % jusqu'à 10 000 € puis 8 % ; objectif de CA 10 000 €, prime 300 €), lus tels que le
  // serveur les rend, au centime :
  //  - 06-2025, non arrêté : A1, 2 000,00 € le 03-06 ; A2, 4 000,00 € le 05-06 ; B, 9 000,00 € le 20-06. Commission du mois :
  //    5 % × 10 000 + 8 % × 5 000 = 900,00 ; prime 300,00 (objectif atteint sur le mois).
  //    Au 11-06-2025 (mois à cheval, 11 jours sur 30) : part du mois de A1 900 × 2 000 / 15 000 = 120,00, de A2 240,00 : 360,00 ;
  //    part à la date, sur A1 et A2 seules (6 000 € à 5 %) : 300,00, A1 100,00, A2 200,00 ; B n'est pas listée ; prime listée à
  //    part (CA 6 000,00 à la date, 15 000,00 sur le mois), hors des deux montants. Écarte : la prime ajoutée (660,00 ou 600,00) ;
  //    la commission entière (900,00) ; une seule estimation.
  //    Au 30-06-2025 (mois terminé) : 900,00 + 300,00 = 1 200,00 pour les deux parts ; B listée (540,00).
  //  - T, 1 000,00 € signée le lendemain du premier jour d'un mois arrêté à la commande, après son arrêté : affaire tardive, payée
  //    par le complément de ce mois (5 % × 1 000 = 50,00, K n'ayant aucun relevé de ce mois), dû au premier mois ouvert.
  //  - K : 410,00 (part du mois) et 350,00 (part à la date) au 11-06-2025, mois non arrêtés ; 1 250,00 au 30-06-2025, un seul
  //    tableau. Sous-total « exercice antérieur » : 50,00 (le complément) quand un exercice contient la date, 0,00 sinon.
  // Écarte aussi : l'euro près (« 410 € ») ; une date AAAA-MM-JJ ; un tri des affaires par nom ou par ordre de saisie (A2 est saisie
  // avant A1, et son nom la placerait avant).
  test('le super administrateur ouvre « État à une date » : date par défaut et clôtures proposées, intitulé T1, lecture T2, textes T3, T9 et T10 ; refus d’une date invalide ou future affichés ; mois à cheval en deux estimations avec primes à part, montants dus, affaires triées par jour et affaire tardive (T7) ; mois terminé en un seul tableau ; vue imprimable ; avertissement T15', async ({ request, session, connexion }) => {
    test.setTimeout(180_000);
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string };
    const { fuseauHoraire } = await appel<{ fuseauHoraire?: string | null }>('get', '/company');
    const fuseau = fuseauHoraire || 'Europe/Paris';

    const arrete = await arreteALaCommande(appel, moi.id);
    const ouvert = await appel<Prochain>('get', '/commissions/prochain-arrete');
    expect(ouvert.premier, 'un mois est arrêté').toBe(false);
    const { plan, affaire } = await preparer(moi.id);
    const K = await creerCompte(appel, 'Commercial état', 'COMMERCIAL');
    await plan([{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }], '10000', '300', [K]);
    const jourT = decaler(arrete.premierJour, 1) <= arrete.dernierJour ? decaler(arrete.premierJour, 1) : arrete.premierJour;
    const T = await affaire({ commercial: K, nom: 'Tardive', signeLe: jourT, totalHt: '1000.00' });
    const A2 = await affaire({ commercial: K, nom: 'Ardoise', signeLe: '2025-06-05', totalHt: '4000.00' });
    const A1 = await affaire({ commercial: K, nom: 'Zinc', signeLe: '2025-06-03', totalHt: '2000.00' });
    const B = await affaire({ commercial: K, nom: 'Bois', signeLe: '2025-06-20', totalHt: '9000.00' });

    const page = await connexion('SA');
    await page.goto('/commissions', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Commissions', level: 1 })).toBeVisible();
    const ongletReleves = page.getByRole('button', { name: 'Relevés du mois', exact: true });
    const ongletEtat = page.getByRole('button', { name: 'État à une date', exact: true });
    await expect(ongletReleves).toHaveAttribute('aria-pressed', 'true');
    await expect(ongletEtat).toHaveAttribute('aria-pressed', 'false');

    // Date par défaut (cadrage, § 2.3 ; choix par défaut 1) : la réponse sans date, rendue par le serveur, s'affiche en JJ-MM-AAAA.
    const defaut = await ouvrirEtat(page);
    expect(defaut.date).toBe(defaut.dateParDefaut);
    expect(defaut.dateParDefaut).toBe((await appel<Etat>('get', '/commissions/etat')).dateParDefaut);
    await expect(ongletEtat).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Date de l’état')).toHaveValue(fr(defaut.date));
    await expect(intitule(page)).toHaveText(remplir(T1, fr(defaut.date)));
    // T2 : jour et heure de la lecture au fuseau de la société.
    await expect(page.getByText(remplir(T2, fr(jourDans(fuseau, defaut.lectureLe)), heureDans(fuseau, defaut.lectureLe)), { exact: true })).toBeVisible();
    const notes = page.getByRole('note');
    for (const texte of [T3, T9, T10]) await expect(notes.getByText(texte, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Imprimer' })).toBeVisible();

    // Clôtures proposées (cadrage, § 8) : exercices clos et en cours, au plus tard au jour de la société, la plus récente d'abord.
    const exercices = await appel<Exercices>('get', '/company/exercices');
    const clotures = exercices.exercices.filter((e) => e.statut === 'CLOS' || e.statut === 'EN_COURS').map((e) => e.cloture.slice(0, 10))
      .sort((a, b) => (a < b ? 1 : -1)).filter((c) => c <= defaut.aujourdhui);
    await expect(page.getByRole('button', { name: /^Clôture du / })).toHaveText(clotures.map((c) => `Clôture du ${fr(c)}`));

    // Refus du serveur affichés tels quels (cadrage, § 2.2) ; l'état affiché reste le précédent.
    let lu = await afficher(page, '31-02-2025');
    expect(lu.statut).toBe(400);
    await expect(page.getByRole('alert').filter({ hasText: REFUS_DATE })).toHaveText(REFUS_DATE);
    await expect(intitule(page)).toHaveText(remplir(T1, fr(defaut.date)));
    lu = await afficher(page, fr(decaler(defaut.aujourdhui, 1)));
    expect(lu.statut).toBe(400);
    await expect(page.getByRole('alert').filter({ hasText: REFUS_DATE_FUTURE })).toHaveText(REFUS_DATE_FUTURE);
    await expect(page.getByRole('alert').filter({ hasText: REFUS_DATE })).toHaveCount(0);

    // Au 11-06-2025 : mois 06-2025 à cheval sur la date.
    lu = await afficher(page, '11-06-2025');
    expect(lu.statut).toBe(200);
    const e11 = lu.corps;
    await expect(page.getByRole('alert').filter({ hasText: REFUS_DATE_FUTURE })).toHaveCount(0);
    await expect(intitule(page)).toHaveText(remplir(T1, '11-06-2025'));
    await expect(page.getByLabel('Date de l’état')).toHaveValue('11-06-2025');
    const exo = e11.exercice;
    // Montants du serveur, calculés à la main dans le commentaire du test.
    const unitesK = e11.unites.filter((u) => u.commercialId === K.id);
    expect(unitesK.map((u) => [u.type, u.mois, u.moisDu, u.groupe, u.aChevalSurLaDate, u.montantMois, u.montantDate])).toEqual([
      ['COMPLEMENT', arrete.mois, ouvert.mois, 'NON_ARRETE', false, 50, 50],
      ['MOIS', '2025-06', '2025-06', 'NON_ARRETE', true, 360, 300],
    ]);
    const complement = unitesK[0];
    expect(complement.exerciceAnterieur, 'complément d’un mois de 2001 : exercice antérieur si un exercice contient la date').toBe(exo !== null);
    const anterieur = exo ? '50,00' : '0,00';
    if (exo) {
      await expect(page.getByText(`Exercice du ${fr(exo.debut)} au ${fr(exo.cloture)}.`, { exact: true })).toBeVisible();
      await expect(notes.getByText(remplir(T8_EXERCICE_ANTERIEUR, fr(exo.debut)), { exact: true })).toBeVisible();
    } else {
      expect(e11.avertissements).toContain(AVERTISSEMENT_SANS_EXERCICE);
    }
    for (const a of e11.avertissements) await expect(page.getByRole('alert').filter({ hasText: a })).toHaveText(a);
    await expect(page.getByText(T15, { exact: true })).toHaveCount(0);

    // Totaux en deux estimations (cadrage, § 4 et 5), groupes T8 à la date.
    await expect(page.getByText(TEXTE_ESTIMATIONS_EGALES, { exact: true })).toHaveCount(0);
    const enTetes = ['Commercial', remplir(T8_AU_PLUS_TARD, '11-06-2025'), remplir(T8_APRES, '11-06-2025'), T8_NON_ARRETE, 'Total', 'Dont exercice antérieur'];
    const zero = eur('0,00');
    for (const [titre, montantK] of [['Totaux selon la part du mois', '410,00'], ['Totaux selon la part à la date', '350,00']] as const) {
      const tableau = tableauTotaux(page, titre);
      await expect(tableau.locator('thead th')).toHaveText(enTetes);
      await expect(rangeesDe(tableau, K.name).locator('td')).toHaveText([K.name, zero, zero, eur(montantK), eur(montantK), eur(anterieur)]);
      await expect(tableau.locator('tbody tr').last().locator('td').first()).toHaveText('Total général');
    }
    await expect(tableauTotaux(page, 'Totaux')).toHaveCount(0);

    // Montants dus : complément (rattaché à son mois d'origine, dû au premier mois ouvert), commission du mois en deux montants,
    // marquée N2 (mois à cheval sur la date : avis sur #1127). Les marques qui dépendent de l'exercice de la base (exercice
    // antérieur, T12 avec le début de l'exercice puis sa veille) suivent la réponse du serveur.
    const marquesExercice = (u: Unite, ex = exo) => `${u.exerciceAnterieur ? 'Exercice antérieur' : ''}${u.type === 'MOIS' && u.aChevalSurDebut && ex ? remplir(T12, fr(ex.debut), fr(decaler(ex.debut, -1))) : ''}`;
    const dus = rangeesDe(section(page, 'Montants dus'), K.name);
    await expect(dus).toHaveCount(2);
    await expect(dus.nth(0).locator('td')).toHaveText([K.name, `Complément${marquesExercice(complement)}`, libelleMois(arrete.mois), `${libelleMois(ouvert.mois)}non arrêté, indicatif`, eur('50,00'), eur('50,00')]);
    await expect(dus.nth(1).locator('td')).toHaveText([K.name, `Commission du mois${marquesExercice(unitesK[1])}${N2_MOIS_A_CHEVAL_DATE}`, '06-2025', '06-2025non arrêté, indicatif', eur('360,00'), eur('300,00')]);

    // Primes du mois à cheval (T6), hors totaux : objectif, CA à la date et sur le mois, jours écoulés.
    expect(e11.moisACheval).toMatchObject({ mois: '2025-06', premierJour: '2025-06-01', dernierJour: '2025-06-30', joursDuMois: 30, joursEcoules: 11 });
    const primes = section(page, 'Primes du mois à cheval sur la date');
    await expect(primes.getByText(T6, { exact: true })).toBeVisible();
    await expect(primes.getByText('Mois 06-2025, du 01-06-2025 au 30-06-2025 : 11 jours écoulés à la date sur 30.', { exact: true })).toBeVisible();
    await expect(rangeesDe(primes, K.name).locator('td')).toHaveText([
      `${K.name}${N3_PRIMES_LUES}`, `Objectif ${eur('10 000,00')}, prime ${eur('300,00')}Atteint à la date : ${eur('6 000,00')} ; sur le mois : ${eur('15 000,00')}`,
      'sans effet à la commande', 'non marquée',
    ]);

    // Affaires au plus tard à la date, triées par jour du fait générateur : T, A1 (03-06), A2 (05-06) ; B (20-06) non listée.
    const lue = `lue le ${fr(jourDans(fuseau, e11.lectureLe))}`;
    const lignesK = (corps: Etat) => new Map(corps.lignes.filter((l) => l.commercialId === K.id).map((l) => [l.chantierId, l]));
    const parChantier = lignesK(e11);
    expect([...parChantier.keys()]).toEqual([T.id, A1.id, A2.id]);
    const ligneT = parChantier.get(T.id)!;
    expect([ligneT.tardive, ligneT.mois, ligneT.moisDu, ligneT.statutMois, ligneT.partMois, ligneT.partDate]).toEqual([true, arrete.mois, ouvert.mois, 'ARRETE', 50, null]);
    const marquesJour = (l: Ligne) => `${l.apresLaDate ? TEXTE_APRES_LA_DATE : ''}${l.avantDebutExercice ? TEXTE_AVANT_EXERCICE : ''}`;
    const affaires = rangeesDe(section(page, 'Affaires, par jour du fait générateur'), K.name);
    await expect(affaires).toHaveCount(3);
    await expect(affaires.nth(0).locator('td')).toHaveText([
      `${fr(jourT)}Commande${marquesJour(ligneT)}`, K.name, `${T.nom}${remplir(T7, libelleMois(arrete.mois), libelleMois(ouvert.mois))}${ligneT.exerciceAnterieur ? 'Exercice antérieur' : ''}`,
      `${libelleMois(arrete.mois)}${MOIS_ARRETE}`, `${eur('1 000,00')}Chiffre d’affaires · ${lue}`, eur('50,00'), '—',
    ]);
    await expect(affaires.nth(1).locator('td')).toHaveText([
      `03-06-2025Commande${marquesJour(parChantier.get(A1.id)!)}`, K.name, A1.nom, `06-2025${MOIS_OUVERT}`, `${eur('2 000,00')}Chiffre d’affaires · ${lue}`, eur('120,00'), eur('100,00'),
    ]);
    await expect(affaires.nth(2).locator('td')).toHaveText([
      `05-06-2025Commande${marquesJour(parChantier.get(A2.id)!)}`, K.name, A2.nom, `06-2025${MOIS_OUVERT}`, `${eur('4 000,00')}Chiffre d’affaires · ${lue}`, eur('240,00'), eur('200,00'),
    ]);

    // Vue imprimable (cadrage, § 8) : la saisie et les onglets ne s'impriment pas, l'état si.
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByLabel('Date de l’état')).toBeHidden();
    await expect(ongletEtat).toBeHidden();
    await expect(intitule(page)).toBeVisible();
    await expect(rangeesDe(section(page, 'Montants dus'), K.name)).toHaveCount(2);
    await page.emulateMedia({ media: 'screen' });
    await expect(page.getByLabel('Date de l’état')).toBeVisible();

    // Au 30-06-2025 : mois terminé, estimations égales, un seul tableau ; prime comprise dans la commission du mois (1 200,00).
    lu = await afficher(page, '30-06-2025');
    expect(lu.statut).toBe(200);
    await expect(intitule(page)).toHaveText(remplir(T1, '30-06-2025'));
    const unitesK30 = lu.corps.unites.filter((u) => u.commercialId === K.id);
    expect(unitesK30.map((u) => [u.type, u.aChevalSurLaDate, u.montantMois, u.montantDate])).toEqual([['COMPLEMENT', false, 50, 50], ['MOIS', false, 1200, 1200]]);
    expect(lu.corps.primes.filter((p) => p.commercialId === K.id), 'mois terminé : aucune prime listée à part').toEqual([]);
    await expect(page.getByText(TEXTE_ESTIMATIONS_EGALES, { exact: true })).toBeVisible();
    await expect(tableauTotaux(page, 'Totaux selon la part du mois')).toHaveCount(0);
    await expect(rangeesDe(tableauTotaux(page, 'Totaux'), K.name).locator('td')).toHaveText([K.name, zero, zero, eur('1 250,00'), eur('1 250,00'), eur(anterieur)]);
    // Mois terminé : plus de marque N2.
    await expect(rangeesDe(section(page, 'Montants dus'), K.name).nth(1).locator('td').nth(1)).toHaveText(`Commission du mois${marquesExercice(unitesK30[1], lu.corps.exercice)}`);
    await expect(rangeesDe(section(page, 'Montants dus'), K.name).nth(1).locator('td').nth(4)).toHaveText(eur('1 200,00'));
    await expect(rangeesDe(section(page, 'Montants dus'), K.name).nth(1).locator('td').nth(5)).toHaveText(eur('1 200,00'));
    const lue30 = `lue le ${fr(jourDans(fuseau, lu.corps.lectureLe))}`;
    const affaires30 = rangeesDe(section(page, 'Affaires, par jour du fait générateur'), K.name);
    await expect(affaires30).toHaveCount(4);
    await expect(affaires30.nth(1).locator('td').nth(5)).toHaveText(eur('120,00'));
    await expect(affaires30.nth(1).locator('td').nth(6)).toHaveText(eur('120,00'));
    await expect(affaires30.nth(3).locator('td')).toHaveText([
      `20-06-2025Commande${marquesJour(lignesK(lu.corps).get(B.id)!)}`, K.name, B.nom, `06-2025${MOIS_OUVERT}`, `${eur('9 000,00')}Chiffre d’affaires · ${lue30}`, eur('540,00'), eur('540,00'),
    ]);
    await expect(rangeesDe(page.locator('body'), K.name).filter({ hasText: N3_PRIMES_LUES })).toHaveCount(0);

    // Clôture proposée : un clic lit l'état à cette date.
    if (clotures.length) {
      const [reponse] = await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/commissions/etat?date=${clotures[0]}`)),
        page.getByRole('button', { name: `Clôture du ${fr(clotures[0])}`, exact: true }).click(),
      ]);
      expect(reponse.status()).toBe(200);
      await expect(intitule(page)).toHaveText(remplir(T1, fr(clotures[0])));
      await expect(page.getByLabel('Date de l’état')).toHaveValue(fr(clotures[0]));
    }

    // T15 (V-1125-1 de l'avis sur #1125) : réglage passé en fin des travaux ; au dernier jour du mois arrêté à la commande,
    // l'avertissement paraît ; au 30-06-2025, après le dernier jour de tous les mois arrêtés, non.
    const arretes = await appel<Arrete[]>('get', '/commissions/arretes');
    expect(arretes.every((a) => a.dernierJour < '2025-06-30'), 'tous les mois arrêtés finissent avant le 30-06-2025').toBe(true);
    await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'FIN_TRAVAUX', jourCoupure: null });
    lu = await afficher(page, fr(arrete.dernierJour));
    expect([lu.statut, lu.corps.reglages.faitGenerateur]).toEqual([200, 'FIN_TRAVAUX']);
    await expect(page.getByRole('alert').filter({ hasText: T15 })).toHaveText(T15);
    lu = await afficher(page, '30-06-2025');
    expect(lu.statut).toBe(200);
    await expect(intitule(page)).toHaveText(remplir(T1, '30-06-2025'));
    await expect(page.getByText(T15, { exact: true })).toHaveCount(0);
  });

  // Cadrage, § 2.1 et § 10, choix 4 : mêmes lecteurs que GET /api/commissions (administrateur, directeur, super administrateur) ;
  // le commercial n'a ni l'écran (route redirigée vers l'accueil, aucun lien au menu) ni la lecture (403). Écarte : l'onglet ouvert
  // au seul super administrateur ; un état servi au commercial.
  test('l’administrateur et le directeur ont l’onglet « État à une date » à la date par défaut ; le commercial n’a ni l’écran ni la lecture', async ({ request, session, connexion }) => {
    test.setTimeout(120_000);
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const administrateur = await creerCompte(appel, 'Administrateur état', 'ADMIN');
    const directeur = await creerCompte(appel, 'Directeur état', 'DIRECTEUR');
    const commercial = await creerCompte(appel, 'Commercial sans état', 'COMMERCIAL');
    const { dateParDefaut } = await appel<Etat>('get', '/commissions/etat');
    for (const compte of [administrateur, directeur]) {
      const page = await connexion(compte);
      await page.goto('/', { waitUntil: 'networkidle' });
      await page.locator('#menu-principal').getByRole('group', { name: 'Pilotage' }).getByRole('link', { name: 'Commissions', exact: true }).click();
      await expect(page).toHaveURL(/\/commissions$/);
      await page.getByRole('button', { name: 'État à une date', exact: true }).click();
      await expect(intitule(page)).toHaveText(remplir(T1, fr(dateParDefaut)));
      await expect(page.getByLabel('Date de l’état')).toHaveValue(fr(dateParDefaut));
      await expect(page.getByRole('note').getByText(T3, { exact: true })).toBeVisible();
    }
    const page = await connexion(commercial);
    await page.goto('/commissions', { waitUntil: 'networkidle' });
    await expect(page).not.toHaveURL(/\/commissions/);
    await expect(page.getByRole('button', { name: 'État à une date', exact: true })).toHaveCount(0);
    await expect(page.locator('#menu-principal').getByRole('link', { name: 'Commissions', exact: true })).toHaveCount(0);
    const refus = await request.get(`${api}/commissions/etat`, { headers: { Authorization: `Bearer ${jetonPour(commercial.id)}` } });
    expect([refus.status(), (await refus.json()).error]).toEqual([403, REFUS_ADMINISTRATION]);
  });

  // Test T1 du contrôle de cohérence de #1127 (consigne de Claude Code du 29-12-2026) : un mois à cheval sur la date dont les deux
  // estimations sont égales affiche la phrase des mêmes totaux (TEXTE_ESTIMATIONS_EGALES, corrigée par 725ae036 et dite exacte par
  // l'avis sur #1127, § 3.4) et la section des primes. Commercial K3, barème plat 10 % ; objectif de CA 5 000 €, prime 100 € ;
  // 04-2025, non arrêté : C1 2 000,00 € le 05-04, C2 1 000,00 € le 08-04, C3 3 000,00 € le 20-04, après la date.
  // Au 10-04-2025 (10 jours sur 30) : commission du mois 10 % × 6 000 = 600,00 ; part du mois de C1 600 × 2 000 / 6 000 = 200,00,
  // de C2 100,00 : 300,00 ; part à la date, sur C1 et C2 seules (3 000 € à 10 %) : 300,00, C1 200,00, C2 100,00. Prime atteinte sur
  // le mois (6 000 €) et non à la date (3 000 €), listée à part, hors des deux montants. Le mois reste à cheval (C3 le suit) et
  // marqué N2 ; un seul tableau « Totaux ».
  // Écarte : la phrase réservée à un état sans mois à cheval (ancien texte « Aucun mois n’est à cheval sur la date : … », C2 du
  // contrôle de cohérence) ; la section des primes masquée quand les estimations sont égales ; la prime comptée dans la part du mois
  // (400,00) ou la commission entière prise pour la part du mois (600,00), qui donneraient deux tableaux ; C3 listée ; « mois en
  // cours, données lues ».
  // Égalité : estimationsEgales compare tous les totaux de la base. Au 10-04-2025, seul 04-2025 est à cheval (aucun mois arrêté ne
  // le suit, vérifié ci-dessous) ; les K3 des passages précédents, au même barème plat, gardent l'égalité ; les données du premier
  // parcours (06-2025, mois de 2001) ne sont pas à cheval sur cette date.
  // Puis N1 de l'avis sur #1127 : au 31-12-1999, avant tout plan des parcours (datés du 01-01-2000) et toute affaire, « Aucune
  // commission retenue à cette date. » (écarte l'ancien « Aucune commission acquise à cette date. »).
  test('mois à cheval aux estimations égales (T1 du contrôle de cohérence) : phrase des mêmes totaux, un seul tableau, commission marquée « mois à cheval sur la date », primes à part « mois non arrêté, données lues » ; date sans commission retenue : « Aucune commission retenue à cette date. »', async ({ request, session, connexion }) => {
    test.setTimeout(120_000);
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string };
    const { fuseauHoraire } = await appel<{ fuseauHoraire?: string | null }>('get', '/company');
    const fuseau = fuseauHoraire || 'Europe/Paris';
    await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
    const arretes = await appel<Arrete[]>('get', '/commissions/arretes');
    expect(arretes.every((a) => a.dernierJour < '2025-04-01'), 'tous les mois arrêtés finissent avant le 01-04-2025').toBe(true);
    const { plan, affaire } = await preparer(moi.id);
    const K3 = await creerCompte(appel, 'Commercial estimations égales', 'COMMERCIAL');
    await plan([{ plafond: null, taux: 10 }], '5000', '100', [K3]);
    const C3 = await affaire({ commercial: K3, nom: 'Crépi', signeLe: '2025-04-20', totalHt: '3000.00' });
    const C1 = await affaire({ commercial: K3, nom: 'Cuivre', signeLe: '2025-04-05', totalHt: '2000.00' });
    const C2 = await affaire({ commercial: K3, nom: 'Chaume', signeLe: '2025-04-08', totalHt: '1000.00' });

    const page = await connexion('SA');
    await page.goto('/commissions', { waitUntil: 'networkidle' });
    await ouvrirEtat(page);
    let lu = await afficher(page, '10-04-2025');
    expect(lu.statut).toBe(200);
    await expect(intitule(page)).toHaveText(remplir(T1, '10-04-2025'));
    const e = lu.corps;
    // Montants du serveur, calculés à la main dans le commentaire du test.
    expect(e.moisACheval).toMatchObject({ mois: '2025-04', premierJour: '2025-04-01', dernierJour: '2025-04-30', joursDuMois: 30, joursEcoules: 10 });
    const unitesK3 = e.unites.filter((u) => u.commercialId === K3.id);
    expect(unitesK3.map((u) => [u.type, u.mois, u.moisDu, u.groupe, u.aChevalSurLaDate, u.exerciceAnterieur, u.montantMois, u.montantDate])).toEqual([
      ['MOIS', '2025-04', '2025-04', 'NON_ARRETE', true, false, 300, 300],
    ]);
    const lignesK3 = e.lignes.filter((l) => l.commercialId === K3.id);
    expect(lignesK3.map((l) => [l.chantierId, l.partMois, l.partDate])).toEqual([[C1.id, 200, 200], [C2.id, 100, 100]]);
    expect(e.primes.filter((p) => p.commercialId === K3.id).map((p) => [p.mois, p.figees, p.caALaDate, p.caDuMois])).toEqual([['2025-04', false, 3000, 6000]]);

    // Totaux : estimations égales, un seul tableau et la phrase des mêmes totaux, alors qu'un mois est à cheval.
    const zero = eur('0,00');
    await expect(section(page, 'Totaux').getByText(TEXTE_ESTIMATIONS_EGALES, { exact: true })).toBeVisible();
    await expect(tableauTotaux(page, 'Totaux selon la part du mois')).toHaveCount(0);
    await expect(tableauTotaux(page, 'Totaux selon la part à la date')).toHaveCount(0);
    await expect(rangeesDe(tableauTotaux(page, 'Totaux'), K3.name).locator('td')).toHaveText([K3.name, zero, zero, eur('300,00'), eur('300,00'), zero]);

    // Montants dus : la commission du mois porte la marque N2 (et T12 si l'exercice de la base commence dans le mois).
    const ex = e.exercice;
    const t12 = unitesK3[0].aChevalSurDebut && ex ? remplir(T12, fr(ex.debut), fr(decaler(ex.debut, -1))) : '';
    await expect(rangeesDe(section(page, 'Montants dus'), K3.name).locator('td')).toHaveText([
      K3.name, `Commission du mois${t12}${N2_MOIS_A_CHEVAL_DATE}`, '04-2025', '04-2025non arrêté, indicatif', eur('300,00'), eur('300,00'),
    ]);

    // Primes du mois à cheval (T6), listées malgré l'égalité des estimations.
    const primes = section(page, 'Primes du mois à cheval sur la date');
    await expect(primes.getByText(T6, { exact: true })).toBeVisible();
    await expect(primes.getByText('Mois 04-2025, du 01-04-2025 au 30-04-2025 : 10 jours écoulés à la date sur 30.', { exact: true })).toBeVisible();
    await expect(rangeesDe(primes, K3.name).locator('td')).toHaveText([
      `${K3.name}${N3_PRIMES_LUES}`, `Objectif ${eur('5 000,00')}, prime ${eur('100,00')}Atteint à la date : ${eur('3 000,00')} ; sur le mois : ${eur('6 000,00')}`,
      'sans effet à la commande', 'non marquée',
    ]);

    // Affaires au plus tard à la date : C1 (05-04), C2 (08-04), parts égales dans les deux colonnes ; C3 (20-04) non listée.
    const affaires = rangeesDe(section(page, 'Affaires, par jour du fait générateur'), K3.name);
    await expect(affaires).toHaveCount(2);
    await expect(affaires.filter({ hasText: C3.nom })).toHaveCount(0);
    await expect(affaires.nth(0).locator('td')).toHaveText([
      `05-04-2025Commande${lignesK3[0].avantDebutExercice ? TEXTE_AVANT_EXERCICE : ''}`, K3.name, C1.nom, `04-2025${MOIS_OUVERT}`,
      `${eur('2 000,00')}Chiffre d’affaires · lue le ${fr(jourDans(fuseau, e.lectureLe))}`, eur('200,00'), eur('200,00'),
    ]);
    await expect(affaires.nth(1).locator('td').nth(2)).toHaveText(C2.nom);
    await expect(affaires.nth(1).locator('td').nth(5)).toHaveText(eur('100,00'));
    await expect(affaires.nth(1).locator('td').nth(6)).toHaveText(eur('100,00'));

    // N1 : date sans commission retenue.
    lu = await afficher(page, '31-12-1999');
    expect([lu.statut, lu.corps.unites.length, lu.corps.lignes.length]).toEqual([200, 0, 0]);
    await expect(intitule(page)).toHaveText(remplir(T1, '31-12-1999'));
    await expect(page.getByTestId('etat-commissions').getByText(N1_ETAT_VIDE, { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Totaux', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 3, name: 'Montants dus', exact: true })).toHaveCount(0);
  });
});
