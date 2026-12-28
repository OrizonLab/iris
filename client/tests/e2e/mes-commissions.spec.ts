import { randomInt, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (i), sous-lot I-3c-1 : « Mes commissions » du commercial, en tête de la page Résultat commercial. Cadrage d'I-3, version 2
// (#1080, commentaire 8157037985), § 2, I-3c : « "Mes commissions" dans Résultat commercial, pour le commercial et l'administrateur
// "aussi commercial" (même composant de relevé, masquage du serveur) » ; § 3, point 7 : « Tous les montants au centime » ; consigne
// de Claude Code du 28-12-2026 au rédacteur des tests (commit de code da87a367) : à l'arrivée, le mois de commission du jour ; mois
// précédent sans borne, suivant jusqu'au mois du jour, bouton « Mois du jour » ; bandeau de la page Commissions ; « Montant dû à ce
// jour » au mois ouvert, « Montant dû » ensuite ; relevé en lecture seule (ni case de suivi, ni « Annuler », ni saisie de
// régularisation, ni arrêté), sans l'alerte « Montant dû négatif : l'arrêté… », qui s'adresse à l'administration. Marge masquée
// par la société (M7 du cadrage d'I-2a ; Q-I-9, « Oui, comme aujourd'hui ») : base d'une affaire de marge « non communiquée », et
// la perte écrite « réduit la base du mois, sans part » grâce à l'indicateur du serveur (R-1102-4 a de l'avis de l'expert-comptable
// sur #1102 ; N-3 de l'avis sur #1110 ; N7 de #1111). Règle 9 : intitulé du relevé arrêté, montants figés.
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier ne dépend d'aucune donnée d'un autre et
// se rejoue sur une base conservée. Les arrêtés sont communs à toute la base, se suivent mois par mois et ne s'annulent pas :
// arrêter le mois qui précède le mois du jour laisserait le mois du jour, non terminé, comme prochain mois à arrêter, et ferait
// échouer les parcours qui arrêtent un mois (commissions-ecran.spec.ts). Comme ce fichier-là, le parcours arrête donc le prochain
// mois à arrêter que rend le serveur (01-2001 sur une base sans arrêté, sinon le suivant, toujours terminé), y pose ses affaires,
// et le commercial y remonte depuis le mois du jour par le bouton « Mois précédent », un mois par clic (environ trois cents clics :
// la navigation n'a pas de borne vers le passé, et chaque réponse dépassée est ignorée). Le premier mois ouvert, qui le suit, porte
// une régularisation négative (le montant dû y devient négatif) : elle est annulée en fin de parcours, même en cas d'échec, car un
// montant dû négatif laissé au mois ouvert bloquerait les arrêtés suivants. Le réglage de la marge commerciale et celui du fait
// générateur (Commande, sans jour de coupure) sont rendus à leur valeur d'avant après le parcours. Données en SQL, en mode réplica
// limité à la transaction (affaires signées ou closes à des jours passés ; plan et attribution datés du 01-01-2000), comme
// commissions-ecran.spec.ts.

type Compte = { id: string; name: string; email: string };
type Reglages = { faitGenerateur: string | null; jourCoupure: number | null; commercialObligatoireDevis: boolean };
type Prochain = { mois: string; premierJour: string; dernierJour: string; termine: boolean; moisDuJour: string; premier: boolean };
type Cible = { mois: string; premierJour: string; dernierJour: string; premier: boolean };

const TEXTE_MES_COMMISSIONS = 'Votre relevé par mois de commission, selon votre plan commercial : indicatif tant que le mois n’est pas arrêté, figé ensuite.';
const INTITULE = 'Relevé de commissions : état préparatoire à la paie, ne vaut pas bulletin de paie';
const METHODE = 'Prorata des affaires positives, réponse de Nelson du 28-12-2026 à R-1096-1';
const MENTION_INDICATIVE = 'Montants indicatifs, recalculés à chaque lecture avec les réglages et les données du jour : ils ne sont ni arrêtés ni versés en paie.';
const TEXTE_PERTE = 'réduit la base du mois, sans part';
const TEXTE_MONTANT_DU_NEGATIF = 'Montant dû négatif : l’arrêté de ce mois sera refusé tant qu’il le reste.';

const libelleMois = (cle: string) => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;
const fr = (iso: string) => iso.split('-').reverse().join('-');
const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
const moisSuivant = (cle: string) => { const [a, m] = cle.split('-').map(Number); return new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 7); };
const ecartMois = (a: string, b: string) => (Number(a.slice(0, 4)) - Number(b.slice(0, 4))) * 12 + (Number(a.slice(5, 7)) - Number(b.slice(5, 7)));
const finDuMois = (cle: string) => new Date(Date.UTC(Number(cle.slice(0, 4)), Number(cle.slice(5, 7)), 0)).toISOString().slice(0, 10);
// Montant au centime tel que l'affiche fmtEuroCentime (fr-FR) : espace fine insécable des milliers, insécable avant « € ».
const eur = (texte: string) => `${texte.replace(/ /g, '\u202f')}\u00a0€`;
// Montant négatif : signe « - » ou « − » selon la version d'ICU du navigateur.
const eurNegatif = (texte: string) => new RegExp(`^[-\u2212]${texte.replace(/ /g, '\u202f')}\u00a0€$`);
const suffixe = () => `${Date.now()}${randomInt(1000, 10000)}`;
const instantSociete = (iso: string) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Paris' })
  .format(new Date(iso)).replace(/(\d{2})\/(\d{2})\/(\d{4})/, '$1-$2-$3');
// Jour de la société (Europe/Paris, fuseau par défaut de la base des parcours), en AAAA-MM-JJ.
const aujourdhui = () => fr(dateDuJour());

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
const lire = (texte: string, valeurs: unknown[] = []) => avecBase(async (pg) => (await pg.query(texte, valeurs)).rows);
// Lignes des tables que la lecture du commercial ne doit jamais écrire.
const compter = async () => (await lire(`SELECT (SELECT count(*) FROM "ArreteCommission")::int AS arretes, (SELECT count(*) FROM "ReleveCommission")::int AS releves,
  (SELECT count(*) FROM "RegularisationCommission")::int AS regularisations, (SELECT count(*) FROM "JournalAdministration")::int AS journal,
  (SELECT count(*) FROM "PrimeMensuelleCommercial")::int AS primes`))[0];

// Données d'un parcours : client, catégorie et fournisseur à lui, plan à barème plat de 10 % daté du 01-01-2000 et attribué au
// commercial à cette date, affaires (structure de commissions-ecran.spec.ts).
async function preparer(auteurId: string) {
  const s = suffixe();
  const ref = { clientId: randomUUID(), clientNom: `TEST Client mes commissions ${s}`, categorieId: randomUUID(), fournisseurId: randomUUID() };
  await enReplica([
    ['INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, now())', [ref.clientId, ref.clientNom]],
    ['INSERT INTO "Categorie" ("id", "nom") VALUES ($1, $2)', [ref.categorieId, `TEST Catégorie mes commissions ${s}`]],
    ['INSERT INTO "Fournisseur" ("id", "nom", "updatedAt") VALUES ($1, $2, now())', [ref.fournisseurId, `TEST Fournisseur mes commissions ${s}`]],
  ]);
  const plan = async (commercial: Compte) => {
    const p = { id: randomUUID(), nom: `TEST Plan mes commissions ${suffixe()}` };
    await enReplica([
      ['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [p.id, p.nom, auteurId]],
      [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById")
        VALUES ($1, $2, '2000-01-01'::date, $3::jsonb, '[]'::jsonb, 0, 0, 0, 0, 0, $4)`, [randomUUID(), p.id, JSON.stringify([{ plafond: null, taux: 10 }]), auteurId]],
      ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, \'2000-01-01\'::date, $4)', [randomUUID(), commercial.id, p.id, auteurId]],
    ]);
    return p;
  };
  // Affaire : avec `signeLe`, devis accepté et signé ce jour-là (total HT), converti en chantier (chiffre d'affaires à la
  // commande) ; sans devis, chantier terminé, clos le jour `cloture`, vendu et achat de ce jour (base marge, Q-I-5).
  const affaire = async (o: { commercial: Compte; nom: string; signeLe?: string; totalHt?: string; cloture?: string; vendu?: string; achat?: string }) => {
    const n = suffixe();
    const chantier = { id: randomUUID(), nom: `TEST ${o.nom} ${n}`, numeroDevis: o.signeLe ? `TEST-MES-${n}` : '' };
    const jour = o.signeLe ?? o.cloture!;
    const requetes: Array<[string, unknown[]]> = [[
      `INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "dateFin", "premiereClotureLe", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5::timestamp, $6::timestamp, $6::date, $7, $8::numeric, false, $9, $5::timestamp, now())`,
      [chantier.id, chantier.nom, ref.clientNom, ref.clientId, `${jour}T00:00:00.000Z`, o.cloture ?? null, o.cloture ? 'TERMINE' : 'EN_COURS', o.vendu ?? o.totalHt ?? '0', o.commercial.id],
    ]];
    if (o.signeLe) {
      const devisId = randomUUID(), dossierId = randomUUID();
      requetes.push(
        [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "createdAt", "updatedAt")
          VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, $8::timestamp, now())`,
        [devisId, dossierId, chantier.numeroDevis, ref.clientId, `TEST Devis mes commissions ${n}`, o.totalHt, o.commercial.id, `${o.signeLe}T08:00:00.000Z`]],
        ['INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, \'TEST Signataire mes commissions\', $4, $5::timestamp, \'Europe/Paris\')',
          [randomUUID(), devisId, auteurId, `empreinte-mes-${n}`, `${o.signeLe}T09:00:00.000Z`]],
        ['INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, \'CHANTIER\', $4, 1)', [randomUUID(), devisId, dossierId, chantier.id]],
      );
    }
    if (o.achat) {
      requetes.push([`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById")
        VALUES ($1, $2, $3, $4, $5, $6::timestamp, 'TEST achat mes commissions', $7::numeric, now(), $5)`, [randomUUID(), chantier.id, ref.categorieId, ref.fournisseurId, auteurId, `${o.cloture}T00:00:00.000Z`, o.achat]]);
    }
    await enReplica(requetes);
    return chantier;
  };
  return { plan, affaire };
}

const creerCompte = (appel: Appel, libelle: string, role: string) => {
  const s = suffixe();
  return appel<Compte>('post', '/users', { email: `test.mes.commissions.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role });
};

// Mois arrêtable, comme commissions-ecran.spec.ts : fait générateur « Commande », sans jour de coupure ; sur une base sans arrêté,
// 01-2001 (plus ancien que toute donnée des autres fichiers), sinon le prochain mois à arrêter rendu par le serveur, terminé.
async function moisArretable(appel: Appel): Promise<Cible> {
  await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
  const p = await appel<Prochain>('get', '/commissions/prochain-arrete');
  if (p.premier && p.mois > '2001-01') return { mois: '2001-01', premierJour: '2001-01-01', dernierJour: '2001-01-31', premier: true };
  expect(p.termine, `prochain mois à arrêter ${p.mois} terminé`).toBe(true);
  return { mois: p.mois, premierJour: p.premierJour, dernierJour: p.dernierJour, premier: p.premier };
}

const carte = (page: Page): Locator => page.getByRole('region', { name: 'Mes commissions' });
const bandeau = (page: Page) => carte(page).locator('div.rounded-lg.border.bg-gray-50');
// Montant dû de la carte (ligne au-dessus du relevé) : libellé exact et montant voisin.
const montantDu = (page: Page, libelle: string) => carte(page).getByText(libelle, { exact: true }).locator('xpath=following-sibling::span');
const lignesDuMois = (page: Page) => carte(page).locator('table').first().locator('tbody tr');

// Lecture seule (consigne : « ni case de suivi, ni "Annuler", ni formulaire de régularisation, ni bouton d'arrêté ») et aucune
// alerte d'arrêté, sur toute la page.
async function lectureSeule(page: Page) {
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Annuler', exact: true })).toHaveCount(0);
  await expect(page.getByText('Saisir une régularisation')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Enregistrer la régularisation' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Arrêter le mois/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Prochain mois à arrêter/ })).toHaveCount(0);
  await expect(page.getByText(TEXTE_MONTANT_DU_NEGATIF)).toHaveCount(0);
}

test.describe('Mes commissions (I-3c-1) : relevé du commercial dans Résultat commercial', () => {
  let reglagesInitiaux: Reglages | null = null;
  test.beforeEach(async ({ request, session }) => {
    reglagesInitiaux = (await clientApi(request, session.token)<{ reglages: Reglages }>('get', '/plans-commerciaux')).reglages;
  });
  test.afterEach(async ({ request, session }) => {
    if (!reglagesInitiaux) return;
    await clientApi(request, session.token)('put', '/plans-commerciaux/reglages', reglagesInitiaux);
    reglagesInitiaux = null;
  });

  // Montants (barème plat de 10 %, Q-I-14 : barème du total du mois réparti au prorata des affaires positives, réponse de Nelson
  // du 28-12-2026 à R-1096-1), lus tels que le serveur les rend, au centime (B6) :
  //  - mois du jour M : A1, devis de 1 234,50 € HT signé le 1er (CA) ; A2, clos le 1er, vendu 1 000,00 €, achat 1 370,35 € (marge
  //    −370,35 €, perte) ; A3, clos le 1er, vendu 2 000,00 €, achat 1 382,75 € (marge 617,25 €). S = 1 481,40 € ; commission et
  //    montant dû à ce jour 148,14 € ; parts A1 = 148,14 × 1 234,50 / 1 851,75 = 98,76 €, A3 = 49,38 €. Lectures écartées : perte
  //    ignorée (185,175 €, « 185,18 € ») ; part de la perte écrite « 0,00 € » (marge masquée, sans l'indicateur du serveur) ou
  //    négative (−37,04 €) ; montant à l'euro (« 148 € », fmtEuro des statistiques voisines) ;
  //  - mois arrêté P : B1, devis de 845,60 € HT ; B2, vendu 100,00 €, achat 250,00 € (perte −150,00 €) : montant dû figé
  //    10 % × 695,60 = 69,56 € (lecture écartée : perte ignorée, 84,56 €) ;
  //  - premier mois ouvert P+1 : C1, devis de 100,00 € HT (10,00 €) et régularisation de −25,30 € : montant dû à ce jour −15,30 €
  //    (lectures écartées : régularisation ignorée, 10,00 € ; commission ignorée, −25,30 €), sans l'alerte d'arrêté.
  test('le commercial arrive sur « Mes commissions » au mois du jour (mois ouvert, montant dû à ce jour, marge masquée : base « non communiquée », perte « réduit la base du mois, sans part »), remonte au premier mois ouvert (montant dû négatif, sans alerte) puis au mois arrêté (intitulé, montant dû figé), revient par « Mois du jour » ; mois suivant désactivé au mois du jour ; lecture seule, rien n’est écrit', async ({ request, session, connexion }) => {
    test.setTimeout(240_000);
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string; name: string };
    const cible = await moisArretable(appel);
    const { plan, affaire } = await preparer(moi.id);
    const K = await creerCompte(appel, 'Commercial mes commissions', 'COMMERCIAL');
    const lePlan = await plan(K);
    const B1 = await affaire({ commercial: K, nom: 'Mes commissions B1 signée', signeLe: decaler(cible.premierJour, 4), totalHt: '845.60' });
    const B2 = await affaire({ commercial: K, nom: 'Mes commissions B2 en perte', cloture: decaler(cible.premierJour, 9), vendu: '100.00', achat: '250.00' });
    expect(await appel<Prochain>('get', '/commissions/prochain-arrete')).toMatchObject({ mois: cible.mois, premierJour: cible.premierJour, dernierJour: cible.dernierJour, termine: true, premier: cible.premier });
    await appel('post', '/commissions/arretes', { mois: cible.mois });
    expect(await lire('SELECT r."montantDu"::text AS du FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE r."commercialId" = $1 AND a."mois" = $2', [K.id, cible.mois])).toEqual([{ du: '69.56' }]);
    const arrete = await appel<{ arrete: { auteur: string; creeLe: string } }>('get', `/commissions?mois=${cible.mois}`);
    const ouvert = await appel<Prochain>('get', '/commissions/prochain-arrete');
    expect(ouvert).toMatchObject({ mois: moisSuivant(cible.mois), premierJour: decaler(cible.dernierJour, 1), termine: true, premier: false });
    await affaire({ commercial: K, nom: 'Mes commissions C1 signée', signeLe: decaler(ouvert.premierJour, 2), totalHt: '100.00' });
    const motif = `TEST trop-perçu du commercial ${suffixe()}`;
    const saisie = await appel<{ regularisation: { id: string }; alerte: string | null }>('post', '/commissions/regularisations', { commercialId: K.id, montant: '-25.30', motif, jour: dateDuJour() });
    const margeInitiale = (await appel<{ margeCommercialeActive: boolean }>('get', '/parametres')).margeCommercialeActive;
    try {
      expect(saisie.alerte).toBe(`Le montant dû de ${K.name} pour le mois ${libelleMois(ouvert.mois)} est négatif à ce jour (\u221215,30 €) : l'arrêté de ce mois sera refusé s'il le reste.`);
      const jour = aujourdhui();
      const M = jour.slice(0, 7);
      const premierDeM = `${M}-01`;
      const A1 = await affaire({ commercial: K, nom: 'Mes commissions A1 signée', signeLe: premierDeM, totalHt: '1234.50' });
      const A2 = await affaire({ commercial: K, nom: 'Mes commissions A2 en perte', cloture: premierDeM, vendu: '1000.00', achat: '1370.35' });
      const A3 = await affaire({ commercial: K, nom: 'Mes commissions A3 positive', cloture: premierDeM, vendu: '2000.00', achat: '1382.75' });
      await appel('put', '/parametres', { margeCommercialeActive: false });
      const avant = await compter();

      // Arrivée : le mois de commission du jour (appel sans mois), bandeau de la page Commissions, montant dû à ce jour.
      const page = await connexion(K);
      const premiereLecture = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/commissions/mes-commissions');
      await page.goto('/resultat-commercial', { waitUntil: 'networkidle' });
      const reponse = await premiereLecture;
      expect(new URL(reponse.url()).search, 'arrivée : lecture sans mois').toBe('');
      expect(reponse.status()).toBe(200);
      await expect(carte(page).getByRole('heading', { name: 'Mes commissions', level: 2 })).toBeVisible();
      await expect(carte(page).getByText(TEXTE_MES_COMMISSIONS, { exact: true })).toBeVisible();
      await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(M)} (du ${fr(premierDeM)} au ${fr(finDuMois(M))})`);
      await expect(bandeau(page)).toContainText(MENTION_INDICATIVE);
      await expect(bandeau(page)).toContainText('Fait générateur : Commande ; jour de coupure : aucun (mois civil).');
      await expect(montantDu(page, 'Montant dû à ce jour')).toHaveText(eur('148,14'));
      await expect(carte(page).getByText(`Montant dû (brut)${eur('148,14')}`, { exact: true })).toBeVisible();
      // Affaires du mois, toutes au 1er (tri par chantier à date égale) : date JJ-MM-AAAA et fait générateur ; marge masquée.
      const lignes = lignesDuMois(page);
      await expect(lignes).toHaveCount(3);
      await expect(lignes.nth(0)).toContainText(A1.nom);
      await expect(lignes.nth(0).locator('td').nth(0)).toHaveText(`${fr(premierDeM)}Commande`);
      await expect(lignes.nth(0).locator('td').nth(1)).toContainText(`Devis ${A1.numeroDevis}`);
      await expect(lignes.nth(0).locator('td').nth(2)).toHaveText(`${lePlan.nom}Version du 01-01-2000`);
      await expect(lignes.nth(0).locator('td').nth(3)).toHaveText(eur('1 234,50'));
      await expect(lignes.nth(0).locator('td').nth(4)).toHaveText(`${eur('1 234,50')}Chiffre d’affaires · Barème standard`);
      await expect(lignes.nth(0).locator('td').nth(5)).toHaveText(eur('98,76'));
      await expect(lignes.nth(1)).toContainText(A2.nom);
      await expect(lignes.nth(1).locator('td').nth(0)).toHaveText(`${fr(premierDeM)}Fin des travaux`);
      await expect(lignes.nth(1).locator('td').nth(3)).toHaveText(eur('1 000,00'));
      await expect(lignes.nth(1).locator('td').nth(4)).toHaveText('non communiquéeMarge · Barème standard');
      await expect(lignes.nth(1).locator('td').nth(5)).toHaveText(TEXTE_PERTE);
      await expect(lignes.nth(2)).toContainText(A3.nom);
      await expect(lignes.nth(2).locator('td').nth(4)).toHaveText('non communiquéeMarge · Barème standard');
      await expect(lignes.nth(2).locator('td').nth(5)).toHaveText(eur('49,38'));
      await expect(carte(page).getByText(/370,35|617,25/)).toHaveCount(0);
      // Navigation : suivant désactivé au mois du jour, et pas de bouton « Mois du jour » quand on y est.
      const precedent = carte(page).getByTitle('Mois précédent');
      const suivant = carte(page).getByTitle('Mois suivant');
      const duJour = carte(page).getByRole('button', { name: 'Mois du jour', exact: true });
      await expect(suivant).toBeDisabled();
      await expect(duJour).toHaveCount(0);
      await lectureSeule(page);

      // Remontée au premier mois ouvert P+1, un mois par clic : montant dû négatif, sans l'alerte d'arrêté.
      const clics = ecartMois(M, ouvert.mois);
      expect(clics, 'le premier mois ouvert est antérieur au mois du jour').toBeGreaterThan(0);
      for (let i = 0; i < clics; i += 1) await precedent.click();
      await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(ouvert.mois)} (du ${fr(ouvert.premierJour)} au ${fr(ouvert.dernierJour)})`, { timeout: 90_000 });
      await expect(montantDu(page, 'Montant dû à ce jour')).toHaveText(eurNegatif('15,30'));
      await expect(lignesDuMois(page)).toHaveCount(1);
      await expect(lignesDuMois(page).first().locator('td').nth(5)).toHaveText(eur('10,00'));
      await expect(carte(page).locator('li').filter({ hasText: motif })).toContainText(new RegExp(`[-\u2212]25,30\u00a0€ le ${dateDuJour()} : `));
      await expect(carte(page).getByRole('alert')).toHaveCount(0);
      await expect(suivant).toBeEnabled();
      await expect(duJour).toBeVisible();
      await lectureSeule(page);

      // Mois arrêté P : intitulé de la règle 9, données de l'arrêté, montant dû figé (« Montant dû », sans « à ce jour »).
      await precedent.click();
      await expect(bandeau(page)).toContainText(`Mois arrêté : mois de commission ${libelleMois(cible.mois)} (du ${fr(cible.premierJour)} au ${fr(cible.dernierJour)})`);
      await expect(bandeau(page)).toContainText(INTITULE);
      await expect(bandeau(page)).toContainText(`Arrêté par ${arrete.arrete.auteur} le ${instantSociete(arrete.arrete.creeLe)} ; méthode de répartition : ${METHODE}.`);
      await expect(bandeau(page)).not.toContainText('Mois ouvert');
      await expect(montantDu(page, 'Montant dû')).toHaveText(eur('69,56'));
      await expect(carte(page).getByText('Montant dû à ce jour', { exact: true })).toHaveCount(0);
      const figees = lignesDuMois(page);
      await expect(figees).toHaveCount(2);
      await expect(figees.nth(0)).toContainText(B1.nom);
      await expect(figees.nth(0).locator('td').nth(0)).toHaveText(`${fr(decaler(cible.premierJour, 4))}Commande`);
      await expect(figees.nth(0).locator('td').nth(4)).toHaveText(`${eur('845,60')}Chiffre d’affaires · Barème standard`);
      await expect(figees.nth(0).locator('td').nth(5)).toHaveText(eur('69,56'));
      await expect(figees.nth(1)).toContainText(B2.nom);
      await expect(figees.nth(1).locator('td').nth(0)).toHaveText(`${fr(decaler(cible.premierJour, 9))}Fin des travaux`);
      await expect(figees.nth(1).locator('td').nth(4)).toHaveText('non communiquéeMarge · Barème standard');
      await expect(figees.nth(1).locator('td').nth(5)).toHaveText(TEXTE_PERTE);
      await expect(carte(page).getByText(`Montant dû (brut)${eur('69,56')}`, { exact: true })).toBeVisible();
      await expect(suivant).toBeEnabled();
      await lectureSeule(page);

      // Retour au mois du jour par le bouton ; suivant de nouveau désactivé.
      await duJour.click();
      await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(M)}`);
      await expect(montantDu(page, 'Montant dû à ce jour')).toHaveText(eur('148,14'));
      await expect(suivant).toBeDisabled();
      await expect(duJour).toHaveCount(0);

      // Rien n'est écrit par la lecture du commercial ; le relevé figé reste à 69,56 €.
      expect(await compter()).toEqual(avant);
      expect(await lire('SELECT r."montantDu"::text AS du FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE r."commercialId" = $1 AND a."mois" = $2', [K.id, cible.mois])).toEqual([{ du: '69.56' }]);
    } finally {
      await appel('post', `/commissions/regularisations/${saisie.regularisation.id}/annulation`, { motif: 'TEST fin du parcours « Mes commissions »' });
      await appel('put', '/parametres', { margeCommercialeActive: margeInitiale });
    }
  });

  // Consigne : « "Aucun relevé pour ce mois." si commercial est null hors mois réputé arrêté » ; parcours mobile, à 375 px (le
  // commercial consulte la page sur téléphone). Commercial sans plan ni affaire : la carte, son texte et le bandeau du mois du
  // jour, « Aucun relevé pour ce mois. », sans montant dû ; navigation au mois précédent et retour, dans la largeur de l'écran.
  // Écarte : un relevé inventé ou un montant dû de 0,00 € affiché sans relevé ; une carte plus large que l'écran.
  test('à 375 px, un commercial sans plan ni affaire voit « Mes commissions » au mois du jour, « Aucun relevé pour ce mois. », sans montant dû, et navigue au mois précédent puis revient', async ({ request, session, connexion }) => {
    test.setTimeout(120_000);
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
    const sansPlan = await creerCompte(appel, 'Commercial sans relevé', 'COMMERCIAL');
    const M = aujourdhui().slice(0, 7);
    const precedentM = (() => { const [a, m] = M.split('-').map(Number); return new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 7); })();
    const page = await connexion(sansPlan, { viewport: { width: 375, height: 812 } });
    await page.goto('/resultat-commercial', { waitUntil: 'networkidle' });
    await expect(carte(page)).toBeVisible();
    await expect(carte(page).getByText(TEXTE_MES_COMMISSIONS, { exact: true })).toBeVisible();
    await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(M)} (du ${fr(`${M}-01`)} au ${fr(finDuMois(M))})`);
    await expect(carte(page).getByText('Aucun relevé pour ce mois.', { exact: true })).toBeVisible();
    await expect(carte(page).getByText(/^Montant dû/)).toHaveCount(0);
    const precedent = carte(page).getByTitle('Mois précédent');
    const suivant = carte(page).getByTitle('Mois suivant');
    await expect(suivant).toBeDisabled();
    for (const element of [carte(page), precedent, suivant]) {
      const boite = await element.boundingBox();
      expect(boite, 'élément affiché').not.toBeNull();
      expect(boite!.x + boite!.width, 'dans la largeur de l’écran').toBeLessThanOrEqual(375);
    }
    await precedent.click();
    await expect(bandeau(page)).toContainText(`mois de commission ${libelleMois(precedentM)}`);
    await expect(carte(page).getByText('Aucun relevé pour ce mois.', { exact: true })).toBeVisible();
    await carte(page).getByRole('button', { name: 'Mois du jour', exact: true }).click();
    await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(M)}`);
    await expect(suivant).toBeDisabled();
    await lectureSeule(page);
  });
});
