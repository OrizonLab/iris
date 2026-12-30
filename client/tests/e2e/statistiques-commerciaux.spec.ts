import { randomInt, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { APIRequestContext, Locator } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (i), sous-lot I-3c-2 : statistiques des commerciaux rebranchées sur le calcul des plans, à l'écran. Cadrage d'I-3c-2 sur #1080,
// version 1 (commentaire 8167961111), § 3, choix 1 (période en mois de commission, libellé MM-AAAA, bornes JJ-MM-AAAA), 2
// (commission = somme des montants dus, mention « indicatif ») et 3 (le commercial ne lit que sa ligne ; marge masquée) ; § 4, E2E
// (« Résultat commercial, Mes commerciaux, tableau de bord, montants au centime, dates JJ-MM-AAAA ») ; version 2 (commentaire
// 8168089002) : définitions de l'option (A), M1 (marge masquée par la société ; la commission reste), M2 (montants au centime,
// fmtEuroCentime, sur ces écrans), Q3, M4 et M6 (« Affaires de la période » : jour et nature du fait générateur, chantier, CA, marge
// si visible ; lien vers le relevé, qui porte les parts), choix 6 (la case « Encaissé » quitte Mes commerciaux). Réponse de Nelson
// du 29-12-2026 : option (A), « Ceux des affaires du mois ». Le tableau de bord reste à l'euro près (fmtEuro : une famille par
// fichier ; choix par défaut de Claude Code, à confirmer, écrit dans le corps de la PR).
//
// Montants (plan à barème plat de 10 %, daté du 01-01-2000 ; fait générateur « Commande », sans jour de coupure ; mois du jour M,
// toujours ouvert : il ne peut être arrêté avant d'être terminé) :
//  - A1 : devis de 1 234,56 € HT signé le 1er de M, vendu 1 234,56 €, sans achat : CA 1 234,56 €, marge 1 234,56 €, base CA ;
//  - A2 : chantier sans devis, clos le 1er de M (fait « fin des travaux », repli du fait « commande » sans devis signé), vendu
//    2 000,10 €, achat 234,00 € : CA 2 000,10 €, marge 1 766,10 €, base marge (Q-I-5 A) ;
//  - totaux : CA 3 234,66 €, marge 3 000,66 €, commission 10 % × (1 234,56 + 1 766,10) = 300,066 → 300,07 €.
//  Lectures écartées : commission sur le CA des deux affaires (323,466 → 323,47 €) ; troncature (300,06 €) ; montants à l'euro près
//  sur ces écrans (« 3 235 € », « 300 € ») ; CA d'A2 lu sur la marge (CA 3 000,66 €).
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier ne dépend d'aucune donnée d'un autre et
// se rejoue sur une base conservée (chaque parcours crée son commercial, son plan et ses affaires). Données en SQL, en mode réplica
// limité à la transaction (affaires signées ou closes le 1er du mois du jour, plan et attribution datés du 01-01-2000), comme
// mes-commissions.spec.ts. Les réglages des commissions et celui de la marge commerciale sont rendus à leur valeur d'avant.

type Compte = { id: string; name: string; email: string };
type Reglages = { faitGenerateur: string | null; jourCoupure: number | null; commercialObligatoireDevis: boolean };

const TEXTE_PARTS_ADMINISTRATION = 'Les parts de chaque affaire sont dans le relevé de l’écran « Commissions ».';
const TEXTE_PARTS_COMMERCIAL = 'Les parts de chaque affaire sont dans « Mes commissions », plus haut.';
const TEXTE_CA_MARGE_LECTURE = 'CA et marge des affaires dont le fait générateur tombe dans la période, à la date de lecture.';
// Sous-lot I-4b-1 (cadrage d'I-4 v2, règle 15) : les commissions sur contrats comptent dans le montant dû de la période.
const TEXTE_COMMISSION_PERIODE = 'Somme des montants dus (bruts) des mois de commission de la période, commissions sur affaires et sur contrats, primes, compléments des affaires tardives et régularisations compris ; un complément compte au mois où il est dû, et non au mois de son affaire.';
const TEXTE_PERIODE_INDICATIVE = 'Indicatif : la période compte un mois qui n’est pas encore arrêté.';

const fr = (iso: string) => iso.split('-').reverse().join('-');
const finDuMois = (cle: string) => new Date(Date.UTC(Number(cle.slice(0, 4)), Number(cle.slice(5, 7)), 0)).toISOString().slice(0, 10);
// Montant au centime tel que l'affiche fmtEuroCentime (fr-FR) : espace fine insécable des milliers, insécable avant « € ».
const eur = (texte: string) => `${texte.replace(/ /g, '\u202f')}\u00a0€`;
// Montant à l'euro près tel que l'affiche fmtEuro (tableau de bord) : espace fine insécable des milliers, espace ordinaire avant « € ».
const euro = (texte: string) => `${texte.replace(/ /g, '\u202f')} €`;
const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactement = (texte: string) => new RegExp(`^${echapper(texte)}$`);
const suffixe = () => `${Date.now()}${randomInt(1000, 10000)}`;

function clientApi(request: APIRequestContext, token: string) {
  return async <T>(methode: 'get' | 'post' | 'put', chemin: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return (reponse.status() === 204 ? null : await reponse.json()) as T;
  };
}
type Appel = ReturnType<typeof clientApi>;

// Pilote PostgreSQL du serveur, sur la base des parcours (comme mes-commissions.spec.ts).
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

// Jeu d'un parcours : un commercial, son plan à 10 %, ses deux affaires du 1er du mois du jour (A1 signée, A2 close).
async function preparer(appel: Appel, auteurId: string) {
  const s = suffixe();
  const jour = fr(dateDuJour());
  const mois = jour.slice(0, 7);
  const premier = `${mois}-01`;
  const commercial = await appel<Compte>('post', '/users', { email: `test.stats.commerciaux.${s}@iris.test`, name: `TEST Commercial statistiques ${s}`, role: 'COMMERCIAL' });
  const ref = { clientId: randomUUID(), clientNom: `TEST Client statistiques ${s}`, categorieId: randomUUID(), fournisseurId: randomUUID(), planId: randomUUID() };
  const a1 = { id: randomUUID(), nom: `TEST Statistiques A1 signée ${s}`, devisId: randomUUID(), dossierId: randomUUID() };
  const a2 = { id: randomUUID(), nom: `TEST Statistiques A2 close ${s}` };
  await enReplica([
    ['INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, now())', [ref.clientId, ref.clientNom]],
    ['INSERT INTO "Categorie" ("id", "nom") VALUES ($1, $2)', [ref.categorieId, `TEST Catégorie statistiques ${s}`]],
    ['INSERT INTO "Fournisseur" ("id", "nom", "updatedAt") VALUES ($1, $2, now())', [ref.fournisseurId, `TEST Fournisseur statistiques ${s}`]],
    ['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [ref.planId, `TEST Plan statistiques ${s}`, auteurId]],
    [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById")
      VALUES ($1, $2, '2000-01-01'::date, $3::jsonb, '[]'::jsonb, 0, 0, 0, 0, 0, $4)`, [randomUUID(), ref.planId, JSON.stringify([{ plafond: null, taux: 10 }]), auteurId]],
    ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, \'2000-01-01\'::date, $4)', [randomUUID(), commercial.id, ref.planId, auteurId]],
    // A1 : devis accepté, signé le 1er à 10 h à Paris, converti en chantier en cours.
    [`INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, $4, $5::timestamp, 'EN_COURS', 1234.56, false, $6, $5::timestamp, now())`, [a1.id, a1.nom, ref.clientNom, ref.clientId, `${premier}T00:00:00.000Z`, commercial.id]],
    [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', 1234.56, 246.91, 1481.47, $6, $7::timestamp, now())`, [a1.devisId, a1.dossierId, `TEST-STATS-${s}`, ref.clientId, `TEST Devis statistiques ${s}`, commercial.id, `${premier}T08:00:00.000Z`]],
    ['INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, \'TEST Signataire statistiques\', $4, $5::timestamp, \'Europe/Paris\')',
      [randomUUID(), a1.devisId, auteurId, `empreinte-stats-${s}`, `${premier}T09:00:00.000Z`]],
    ['INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, \'CHANTIER\', $4, 1)', [randomUUID(), a1.devisId, a1.dossierId, a1.id]],
    // A2 : chantier terminé, première clôture le 1er, vendu 2 000,10 €, achat de 234,00 €.
    [`INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "dateFin", "premiereClotureLe", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, $4, $5::timestamp, $5::timestamp, $5::date, 'TERMINE', 2000.10, false, $6, $5::timestamp, now())`, [a2.id, a2.nom, ref.clientNom, ref.clientId, `${premier}T00:00:00.000Z`, commercial.id]],
    [`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById")
      VALUES ($1, $2, $3, $4, $5, $6::timestamp, 'TEST achat statistiques', 234.00, now(), $5)`, [randomUUID(), a2.id, ref.categorieId, ref.fournisseurId, auteurId, `${premier}T00:00:00.000Z`]],
  ]);
  return { commercial, ref, a1, a2, mois, premier };
}

// Rangées du tableau « Affaires de la période » d'une portée : texte de chaque cellule, espaces ASCII réduites (les espaces
// insécables du format monétaire restent).
async function rangees(portee: Locator) {
  const lignes = portee.locator('tr');
  const n = await lignes.count();
  const resultat: string[][] = [];
  for (let i = 0; i < n; i += 1) {
    const cellules = await lignes.nth(i).locator('th, td').allTextContents();
    resultat.push(cellules.map((c) => c.replace(/[ \t\n]+/g, ' ').trim()));
  }
  return resultat;
}

test.describe('Statistiques des commerciaux (I-3c-2) : Mes commerciaux, Résultat commercial et tableau de bord selon le calcul des plans', () => {
  let reglagesInitiaux: Reglages | null = null;
  let margeInitiale: boolean | null = null;
  test.beforeEach(async ({ request, session }) => {
    const appel = clientApi(request, session.token);
    reglagesInitiaux = (await appel<{ reglages: Reglages }>('get', '/plans-commerciaux')).reglages;
    margeInitiale = (await appel<{ margeCommercialeActive: boolean }>('get', '/parametres')).margeCommercialeActive;
    await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
    await appel('put', '/parametres', { margeCommercialeActive: true });
  });
  test.afterEach(async ({ request, session }) => {
    const appel = clientApi(request, session.token);
    if (reglagesInitiaux) await appel('put', '/plans-commerciaux/reglages', reglagesInitiaux);
    if (margeInitiale !== null) await appel('put', '/parametres', { margeCommercialeActive: margeInitiale });
    reglagesInitiaux = null;
    margeInitiale = null;
  });

  test('« Mes commerciaux » (administration) : carte du commercial au centime (CA 3 234,66 €, marge 3 000,66 €, commission 300,07 €), période MM-AAAA et bornes JJ-MM-AAAA, détail « Affaires de la période » trié par CA, jour JJ-MM-AAAA et nature du fait générateur, lien vers « Commissions » ; aucune case « Encaissé »', async ({ page, request, session, allerSurPageAdmin }) => {
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const { commercial, ref, a1, a2, mois, premier } = await preparer(appel, (session.user as { id: string }).id);
    // Recoupement avec l'écran « Commissions » : le montant dû du mois est 300,07 €.
    const calcul = await appel<{ commerciaux: Array<{ commercial: { id: string }; montantDu: number }> }>('get', `/commissions?mois=${mois}`);
    expect(calcul.commerciaux.find((c) => c.commercial.id === commercial.id)?.montantDu).toBe(300.07);

    await allerSurPageAdmin('/commerciaux');
    await expect(page.getByText(`${mois.slice(5, 7)}-${mois.slice(0, 4)}`, { exact: true })).toBeVisible();
    await expect(page.getByText(`Mois de commission du ${fr(premier)} au ${fr(finDuMois(mois))}.`, { exact: true })).toBeVisible();
    for (const note of [TEXTE_CA_MARGE_LECTURE, TEXTE_COMMISSION_PERIODE, TEXTE_PERIODE_INDICATIVE]) await expect(page.getByRole('note').filter({ hasText: note }), note).toHaveText(note);
    const carte = page.locator('div.bg-white.rounded-xl', { hasText: commercial.email });
    await expect(carte).toHaveCount(1);
    await expect(carte).toContainText(`${commercial.email} · 2 affaires`);
    const montant = (libelle: string) => carte.locator('div.text-right', { has: page.getByText(libelle, { exact: true }) }).locator('div.font-bold').last();
    await expect(montant('CA')).toHaveText(exactement(eur('3 234,66')));
    await expect(montant('Marge')).toHaveText(exactement(eur('3 000,66')));
    await expect(montant('Commission')).toHaveText(exactement(eur('300,07')));
    await carte.locator('button[aria-expanded]').click();
    const affaires = carte.getByRole('region', { name: 'Affaires de la période' });
    expect(await rangees(affaires)).toEqual([
      ['Fait générateur', 'Chantier', 'CA', 'Marge'],
      [`${fr(premier)}Fin des travaux`, `${a2.nom} (${ref.clientNom})`, eur('2 000,10'), eur('1 766,10')],
      [`${fr(premier)}Commande`, `${a1.nom} (${ref.clientNom})`, eur('1 234,56'), eur('1 234,56')],
    ]);
    await expect(affaires.getByText(TEXTE_PARTS_ADMINISTRATION, { exact: true })).toBeVisible();
    // Choix 6 : ni case ni bouton « Encaissé » sur la page.
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByText(/Encaiss/)).toHaveCount(0);
    await carte.getByRole('link', { name: 'Ouvrir l’écran « Commissions »' }).click();
    await expect(page).toHaveURL(/\/commissions$/);
  });

  test('« Résultat commercial » du commercial, sur un téléphone (375 px) : ses tuiles au centime (CA 3 234,66 €, marge 3 000,66 €, commission 300,07 €), ses affaires de la période, le renvoi à « Mes commissions » ; tableau de bord à l’euro près pour son mois de commission, indicatif', async ({ request, session, connexion }) => {
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const { commercial, ref, a1, a2, mois, premier } = await preparer(appel, (session.user as { id: string }).id);
    const page = await connexion(commercial, { viewport: { width: 375, height: 812 } });
    await page.goto('/resultat-commercial', { waitUntil: 'networkidle' });
    const tuile = (libelle: string) => page.locator('div.bg-gray-50.rounded-xl', { hasText: libelle }).locator('div.text-2xl');
    await expect(tuile('Chiffre d\'affaires (période)')).toHaveText(exactement(eur('3 234,66')));
    await expect(tuile('Marge commerciale (période)')).toHaveText(exactement(eur('3 000,66')));
    await expect(tuile('Commission (période)')).toHaveText(exactement(eur('300,07')));
    // Sur 375 px, chaque tuile se lit entière, sans débordement horizontal de la page.
    for (const libelle of ['Chiffre d\'affaires (période)', 'Marge commerciale (période)', 'Commission (période)']) {
      await tuile(libelle).scrollIntoViewIfNeeded();
      await expect(tuile(libelle)).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByText(`Mois de commission du ${fr(premier)} au ${fr(finDuMois(mois))}.`, { exact: true })).toBeVisible();
    const affaires = page.getByRole('region', { name: 'Affaires de la période' });
    expect(await rangees(affaires)).toEqual([
      ['Fait générateur', 'Chantier', 'CA', 'Marge'],
      [`${fr(premier)}Fin des travaux`, `${a2.nom} (${ref.clientNom})`, eur('2 000,10'), eur('1 766,10')],
      [`${fr(premier)}Commande`, `${a1.nom} (${ref.clientNom})`, eur('1 234,56'), eur('1 234,56')],
    ]);
    await expect(affaires.getByText(TEXTE_PARTS_COMMERCIAL, { exact: true })).toBeVisible();
    await expect(page.getByText(/Encaiss/)).toHaveCount(0);

    await page.goto('/', { waitUntil: 'networkidle' });
    const carte = (libelle: string) => page.locator('div.bg-white.p-4', { hasText: libelle }).last();
    // Tableau de bord à l'euro près (choix par défaut, à confirmer) : 300,07 € → « 300 € » ; 3 000,66 € → « 3 001 € ».
    await expect(carte('Ma commission').locator('div.text-2xl')).toHaveText(exactement(euro('300')));
    await expect(carte('Marge totale').locator('div.text-2xl')).toHaveText(exactement(euro('3 001')));
    await expect(carte('Ma commission').locator('div.text-xs.text-gray-400')).toHaveText(`${mois.slice(5, 7)}-${mois.slice(0, 4)} (mois de commission) · indicatif`);
    await expect(carte('Ma commission').locator('div.text-xs.text-gray-400')).toHaveAttribute('title', `Mois de commission du ${fr(premier)} au ${fr(finDuMois(mois))}`);
    await expect(page.getByText('CA Vendu', { exact: true })).toHaveCount(0);
  });

  test('marge masquée par la société : ni colonne ni tuile ni carte Marge (Mes commerciaux, Résultat commercial, tableau de bord du commercial) ; CA et commission restent au centime', async ({ page, request, session, connexion, allerSurPageAdmin }) => {
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const { commercial, ref, a1, a2, premier } = await preparer(appel, (session.user as { id: string }).id);
    await appel('put', '/parametres', { margeCommercialeActive: false });

    await allerSurPageAdmin('/commerciaux');
    const carteAdmin = page.locator('div.bg-white.rounded-xl', { hasText: commercial.email });
    const montant = (libelle: string) => carteAdmin.locator('div.text-right', { has: page.getByText(libelle, { exact: true }) }).locator('div.font-bold').last();
    await expect(montant('CA')).toHaveText(exactement(eur('3 234,66')));
    await expect(montant('Commission')).toHaveText(exactement(eur('300,07')));
    await expect(carteAdmin.getByText('Marge', { exact: true })).toHaveCount(0);
    await carteAdmin.locator('button[aria-expanded]').click();
    expect(await rangees(carteAdmin.getByRole('region', { name: 'Affaires de la période' }))).toEqual([
      ['Fait générateur', 'Chantier', 'CA'],
      [`${fr(premier)}Fin des travaux`, `${a2.nom} (${ref.clientNom})`, eur('2 000,10')],
      [`${fr(premier)}Commande`, `${a1.nom} (${ref.clientNom})`, eur('1 234,56')],
    ]);

    const vue = await connexion(commercial);
    await vue.goto('/resultat-commercial', { waitUntil: 'networkidle' });
    const tuile = (libelle: string) => vue.locator('div.bg-gray-50.rounded-xl', { hasText: libelle }).locator('div.text-2xl');
    await expect(tuile('Chiffre d\'affaires (période)')).toHaveText(exactement(eur('3 234,66')));
    await expect(tuile('Commission (période)')).toHaveText(exactement(eur('300,07')));
    await expect(vue.getByText('Marge commerciale (période)', { exact: true })).toHaveCount(0);
    await expect(vue.getByRole('region', { name: 'Affaires de la période' }).getByRole('columnheader', { name: 'Marge' })).toHaveCount(0);
    await vue.goto('/', { waitUntil: 'networkidle' });
    await expect(vue.locator('div.bg-white.p-4', { hasText: 'Ma commission' }).last().locator('div.text-2xl')).toHaveText(exactement(euro('300')));
    await expect(vue.getByText('Marge totale', { exact: true })).toHaveCount(0);
  });
});
