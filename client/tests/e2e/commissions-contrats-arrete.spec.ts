import { randomInt, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Sous-lot I-4b-2a : arrêté des commissions sur contrats récurrents et contrat tardif (cadrage d'I-4, version 2, #1080,
// commentaire 8185095911, règles 11 et 12 ; avis de l'expert-comptable sur le cadrage, commentaire 8185077143, R-I4-3 et textes
// T23, T24 et T26 du § 5, repris mot pour mot).
//
// Parcours critique (règle 2 de la méthode : montants, rémunération, relevé figé), dans Chromium, en un test qui crée toutes ses
// données (préfixe TEST, suffixe unique) et ne dépend d'aucun autre fichier :
//  1. Un commercial, son plan (V1 du premier jour du mois cible : abonnements en développé à 1 % ; V2 du premier jour du mois
//     suivant : 2 %) et un abonnement A signé le 10e jour du mois cible, créé par l'API.
//  2. Le super administrateur ouvre « Commissions » au mois cible (ouvert) : A compté, sans T23 (contrat du mois) ni T24 (mois
//     ouvert) ; il arrête le mois après la confirmation (T26 compris, règle 11) : le relevé figé garde A, T24 sous les contrats
//     comptés, les totaux ; en base, le relevé et la ligne figée du contrat (source MOIS).
//  3. Un abonnement B, signé le 20e jour du mois cible mais créé après l'arrêté (règle 12) : au mois suivant, ouvert, B est compté
//     entier, selon la version du jour de signature, avec T23 ; A n'y est pas recompté ; aucune ligne écrite par la lecture.
//  4. Fiches des contrats (R-1136-1 de l'avis de l'expert-comptable sur #1136) : A, compté et figé à l'arrêté, montre T34 avec le
//     mois de l'arrêté, et non T28 ; B, signé dans le mois arrêté et pas encore compté, montre T28, et non T34.
//
// Montants (lus tels que le serveur les rend, affichés au centime) :
//  - A : 2 × 24,95 € par mois, engagement de 24 mois, 1 % en développé : prix de la période 49,90 € ; base 49,90 × 24 = 1 197,60 € ;
//    commission 1 % × 1 197,60 = 11,976, arrondie au centime : 11,98 €, seul montant du mois : montant dû 11,98 €.
//    Lectures écartées : quantité ignorée (24,95 × 24 = 598,80 €, 5,99 €) ; engagement compté sur 23 périodes (1 147,70 €,
//    11,48 €) ; commission tronquée (11,97 €) ; contrat hors du montant dû (0,00 €) ; contrat non figé à l'arrêté (aucune ligne,
//    total des contrats 0,00 €).
//  - B : 1 × 100,00 € par mois, engagement de 12 mois : base 1 200,00 € ; V1, version du jour de signature : 12,00 €.
//    Lectures écartées : version du mois ouvert (V2, 2 % : 24,00 €) ; contrat tardif non compté (0,00 €) ; A recompté au mois
//    suivant (montant dû 23,98 €).
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier se rejoue sur une base conservée. Un
// arrêté ne s'annule pas : le parcours arrête le prochain mois à arrêter que rend le serveur ; sur une base sans arrêté, 01-2001,
// plus ancien que toute donnée des autres fichiers (règle du premier arrêté), comme commissions-ecran.spec.ts. Le contrat B reste
// compté au mois suivant jusqu'à son arrêté par un autre parcours ou une autre exécution, qui ne lisent que leurs commerciaux.
// Plan, versions et attribution en SQL, en mode réplica limité à la transaction (versions datées du passé), comme
// commissions-ecran.spec.ts ; contrats par l'API. Le fait générateur et le jour de coupure sont rendus à leur valeur d'avant.

type Compte = { id: string; name: string };
type Reglages = { faitGenerateur: string | null; jourCoupure: number | null };
type Prochain = { mois: string; premierJour: string; dernierJour: string; termine: boolean; moisDuJour: string; premier: boolean };
type Cible = { mois: string; premierJour: string; dernierJour: string; premier: boolean };
type Contrat = { id: string; libelle: string };
type Fiche = { signatureMoisArrete: boolean; commissionCompteeMois: string | null };
type ReleveApi = {
  commercial: { id: string }; montantCalcule: number; totalContrats: number; montantDu: number;
  contrats: Array<{ contratId: string; commission: number; mode: string; valeur: number; moisOrigine: string | null; version: { id: string }; detail: { base: number | null } }>;
  contratsSansMontant: Array<{ contratId: string }>;
};
type MoisLu = { mois: string; statut: string; commerciaux: ReleveApi[] };

// Textes de l'écran (lib/commissionsContrats.ts, lib/commissions.ts), recopiés mot pour mot : T23 (contrat tardif), T24 (ligne
// figée), T25 (arrondi), T26 (ajouté à la confirmation de l'arrêté).
const texteTardif = (signeLe: string, moisOrigine: string, mois: string) =>
  `Contrat tardif : signé le ${fr(signeLe)}, dans le mois ${libelleMois(moisOrigine)} déjà arrêté ; compté au mois ${libelleMois(mois)}, selon la version du plan du jour de signature, hors barème.`;
const T24 = 'Figée à l’arrêté : ni une résiliation ni une modification du contrat ne la changent ensuite. Une erreur se corrige par une régularisation motivée.';
const T25 = 'Une commission de contrat est arrondie au centime, contrat par contrat, puis ajoutée au montant dû du mois.';
// Fiche du contrat (lib/commercialContrat.ts) : T28 de l'avis sur le cadrage d'I-4 et T34 de l'avis sur #1136 (R-1136-1).
const T28 = 'Contrat signé dans un mois déjà arrêté : sa commission sera comptée au premier mois ouvert. Vérifiez qu’elle n’a pas déjà été versée hors d’Iris.';
const texteT34 = (cle: string) => `Commission de ce contrat comptée au mois ${libelleMois(cle)} et figée à son arrêté : elle ne sera plus comptée.`;
const confirmationArrete = (cle: string) => `Arrêter les commissions de ${libelleMois(cle)} ? Le relevé de chaque commercial sera figé. La base de chaque affaire est prise à cet instant : les avoirs et coûts saisis ensuite ne la changent plus. Un arrêté ne s’annule pas : une erreur se corrige ensuite par une régularisation motivée ; une affaire de ce mois connue plus tard est reprise dans un complément calculé pour ce mois. La base de chaque contrat est prise de même ; un contrat signé ce mois et connu plus tard est compté au premier mois ouvert.`;

const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactement = (texte: string) => new RegExp(`^${echapper(texte)}$`);
const libelleMois = (cle: string) => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;
const fr = (iso: string) => iso.split('-').reverse().join('-');
const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
// Montant au centime tel que l'affiche fmtEuroCentime (fr-FR) : espace fine insécable des milliers, insécable avant « € ».
const eur = (texte: string) => `${texte.replace(/ /g, '\u202f')}\u00a0€`;
const suffixe = () => `${Date.now()}${randomInt(1000, 10000)}`;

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
// Écritures en mode réplica (déclencheurs muets : versions datées du passé), une ligne par requête, en une transaction.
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
// Relevés figés d'un commercial (mois, montant dû, total des contrats) et lignes de contrats figées sur ces relevés.
const relevesFiges = (commercialId: string) => lire(
  'SELECT a."mois", r."montantDu"::text AS "montantDu", r."totalContrats"::text AS "totalContrats" FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE r."commercialId" = $1 ORDER BY a."mois"',
  [commercialId],
);
const lignesFigees = (commercialId: string) => lire(
  `SELECT l."contratRecurrentId", l."contratCompteId", l."source", l."moisOrigine", l."versionId", l."mode", l."valeur"::text AS "valeur", l."commission"::text AS "commission", l."motifSansMontant"
   FROM "LigneContratCommission" l JOIN "ReleveCommission" r ON r."id" = l."releveId" WHERE r."commercialId" = $1 ORDER BY l."jourSignature"`,
  [commercialId],
);

// Mois arrêtable : fait générateur « Commande », sans jour de coupure ; sur une base sans arrêté, 01-2001 (plus ancien que toute
// donnée des autres fichiers), sinon le prochain mois à arrêter rendu par le serveur, qui doit être terminé (commissions-ecran.spec.ts).
async function moisArretable(appel: Appel): Promise<Cible> {
  await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
  const p = await appel<Prochain>('get', '/commissions/prochain-arrete');
  if (p.premier && p.mois > '2001-01') return { mois: '2001-01', premierJour: '2001-01-01', dernierJour: '2001-01-31', premier: true };
  expect(p.termine, `prochain mois à arrêter ${p.mois} terminé`).toBe(true);
  return { mois: p.mois, premierJour: p.premierJour, dernierJour: p.dernierJour, premier: p.premier };
}

const releveDe = (page: Page, compte: Compte): Locator => page.locator('details').filter({ has: page.locator('summary', { hasText: compte.name }) });
const bandeau = (page: Page) => page.locator('div.rounded-lg.border.bg-gray-50');
async function ouvrir(releve: Locator) {
  if ((await releve.getAttribute('open')) === null) await releve.locator(':scope > summary').click();
  await expect(releve).toHaveAttribute('open', '');
}
const messageArrete = (page: Page) => page.getByRole('status').filter({ hasText: /^Commissions de \d{2}-\d{4} arrêtées\.$/ });
// Montant d'un total du relevé (« Montant dû (brut) », « Commissions sur contrats »…) : libellé exact et montant voisin.
const total = (portee: Locator, libelle: string) => portee.locator('span').filter({ hasText: exactement(libelle) }).locator('xpath=following-sibling::span[1]');

// Rangées d'une table : texte de chaque cellule, espaces ASCII réduites (les espaces insécables du format monétaire restent).
async function rangees(table: Locator) {
  const lignes = table.locator('tr');
  const n = await lignes.count();
  const resultat: string[][] = [];
  for (let i = 0; i < n; i += 1) {
    const cellules = await lignes.nth(i).locator('th, td').allTextContents();
    resultat.push(cellules.map((c) => c.replace(/[ \t\n]+/g, ' ').trim()));
  }
  return resultat;
}

test.describe('Commissions sur contrats : arrêté et contrat tardif (sous-lot I-4b-2a)', () => {
  let reglagesInitiaux: Reglages | null = null;
  test.beforeEach(async ({ request, session }) => {
    reglagesInitiaux = (await clientApi(request, session.token)<{ reglages: Reglages }>('get', '/plans-commerciaux')).reglages;
  });
  test.afterEach(async ({ request, session }) => {
    if (!reglagesInitiaux) return;
    await clientApi(request, session.token)('put', '/plans-commerciaux/reglages', { faitGenerateur: reglagesInitiaux.faitGenerateur, jourCoupure: reglagesInitiaux.jourCoupure });
    reglagesInitiaux = null;
  });

  test('le super administrateur arrête un mois qui compte un abonnement (11,98 €, confirmation avec T26) et lit le relevé figé (T24, totaux, ligne figée en base) ; un abonnement signé dans ce mois et créé après l’arrêté est compté entier au mois suivant, selon la version du jour de signature (12,00 €, T23), sans que le premier soit recompté ; fiches : T34 pour le contrat compté et figé, T28 pour le contrat tardif pas encore compté', async ({ request, session, connexion, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string; name: string };
    const s = suffixe();
    const cible = await moisArretable(appel);
    const j = (n: number) => decaler(cible.premierJour, n);
    const suivantPremierJour = decaler(cible.dernierJour, 1);
    const moisSuivant = suivantPremierJour.slice(0, 7);

    // 1. Commercial, plan (V1 du premier jour du mois cible, V2 du premier jour du mois suivant), attribution du premier jour.
    const K = await appel<Compte>('post', '/users', { email: `test.i4b2a.commercial.${s}@iris.test`, name: `TEST Commercial arrêté contrats ${s}`, role: 'COMMERCIAL' });
    const plan = { id: randomUUID(), nom: `TEST Plan arrêté contrats ${s}`, v1: randomUUID(), v2: randomUUID() };
    const version = (id: string, dateEffet: string, valeur: string): [string, unknown[]] => [
      `INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel",
        "primeObjectifMarge", "primeSuiviAdministratif", "createdById", "recurrentAbonnementMode", "recurrentAbonnementValeur", "recurrentLocationMode", "recurrentLocationValeur",
        "retractationAnnuleCommission")
       VALUES ($1, $2, $3::date, '[]'::jsonb, '[]'::jsonb, 0, 0, 0, 0, 0, $4, 'DEVELOPPE', $5::numeric, 'AUCUNE', NULL, false)`,
      [id, plan.id, dateEffet, moi.id, valeur],
    ];
    await enReplica([
      ['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [plan.id, plan.nom, moi.id]],
      version(plan.v1, cible.premierJour, '1'),
      version(plan.v2, suivantPremierJour, '2'),
      ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, $4::date, $5)', [randomUUID(), K.id, plan.id, cible.premierJour, moi.id]],
    ]);
    const client = await creerClient(`arrêté contrats ${s}`, false);
    // Abonnement mensuel du commercial, à échoir, début au premier jour du mois suivant (lignes datées de ce début).
    const abonnement = (libelle: string, signeLe: string, engagement: number, ligne: { designation: string; quantite: string; prix: string }) => appel<Contrat>('post', '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle, dateDebut: fr(suivantPremierJour), dateSignature: fr(signeLe), periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
      dureeEngagementMois: engagement, reconductionTacite: false, tauxRemise: null, tauxAugmentation: '0', preavisMois: 1, regimeConsommateur: false, commercialId: K.id,
      lignes: [{ designation: ligne.designation, nature: 'PRESTATION', quantite: ligne.quantite, prixUnitaireHt: ligne.prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(suivantPremierJour) }],
    });
    const A = await abonnement(`TEST Vidéosurveillance du mois ${s}`, j(9), 24, { designation: 'Caméra connectée', quantite: '2', prix: '24,95' });
    const fiche = (c: Contrat) => appel<Fiche>('get', `/contrats-recurrents/${c.id}`).then((f) => ({ signatureMoisArrete: f.signatureMoisArrete, commissionCompteeMois: f.commissionCompteeMois }));
    expect(await fiche(A), 'fiche de A avant l’arrêté').toEqual({ signatureMoisArrete: false, commissionCompteeMois: null });
    expect(await appel<Prochain>('get', '/commissions/prochain-arrete')).toMatchObject({ mois: cible.mois, termine: true, premier: cible.premier });

    // Relevé de K au mois cible, ouvert (lecture du serveur, que l'écran affiche telle quelle).
    const releveOuvert = (await appel<MoisLu>('get', `/commissions?mois=${cible.mois}`)).commerciaux.find((c) => c.commercial.id === K.id)!;
    expect(releveOuvert, 'K au relevé du mois cible').toBeTruthy();
    expect({
      contrats: releveOuvert.contrats.map((c) => ({ id: c.contratId, version: c.version.id, mode: c.mode, valeur: c.valeur, base: c.detail.base, commission: c.commission, moisOrigine: c.moisOrigine })),
      sansMontant: releveOuvert.contratsSansMontant.length, montantCalcule: releveOuvert.montantCalcule, totalContrats: releveOuvert.totalContrats, montantDu: releveOuvert.montantDu,
    }).toEqual({
      contrats: [{ id: A.id, version: plan.v1, mode: 'DEVELOPPE', valeur: 1, base: 1197.6, commission: 11.98, moisOrigine: null }],
      sansMontant: 0, montantCalcule: 0, totalContrats: 11.98, montantDu: 11.98,
    });

    const contratCellule = (c: Contrat) => `${client.raisonSociale}Abonnement · ${c.libelle}`;
    const planCellule = `${plan.nom}Version du ${fr(cible.premierJour)}`;
    const rangeesA = [
      ['Signature', 'Contrat', 'Plan', 'Base', 'Commission'],
      [fr(j(9)), contratCellule(A), planCellule,
        `Contrat ${A.libelle}, signé le ${fr(j(9))} : 1 % de ${eur('1 197,60')} ; base : ${eur('49,90')} par période de 1 mois × 24 périodes (engagement de 24 mois).`
        + `Lignes en vigueur au début du contrat (${fr(suivantPremierJour)}), au prix de la période affiché sur le contrat : Caméra connectée (quantité 2) : ${eur('49,90')}.`,
        eur('11,98')],
    ];
    const verifierTotaux = async (releve: Locator, contrats: string) => {
      await expect(total(releve, 'Montant calculé (commission et primes)')).toHaveText(exactement(eur('0,00')));
      await expect(total(releve, 'Commissions sur contrats')).toHaveText(exactement(eur(contrats)));
      await expect(total(releve, 'Montant dû (brut)')).toHaveText(exactement(eur(contrats)));
    };

    // 2. Écran « Commissions » au mois cible : A compté, ni T23 (contrat du mois) ni T24 (mois ouvert).
    const page = await connexion('SA');
    await page.goto('/commissions', { waitUntil: 'networkidle' });
    await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(cible.mois)} (du ${fr(cible.premierJour)} au ${fr(cible.dernierJour)})`);
    const releve = releveDe(page, K);
    await expect(releve.locator(':scope > summary')).toContainText(`Montant dû : ${eur('11,98')}`);
    await ouvrir(releve);
    expect(await rangees(releve.getByRole('table', { name: 'Contrats comptés', exact: true }))).toEqual(rangeesA);
    await expect(releve.getByRole('note').filter({ hasText: exactement(T25) })).toHaveCount(1);
    await expect(releve.getByRole('note').filter({ hasText: exactement(T24) })).toHaveCount(0);
    await verifierTotaux(releve, '11,98');

    // Arrêté après la confirmation (T26 compris, mot pour mot).
    let confirmation = '';
    page.once('dialog', async (dialogue) => { confirmation = dialogue.message(); await dialogue.accept(); });
    await page.getByRole('button', { name: `Arrêter le mois ${libelleMois(cible.mois)}`, exact: true }).click();
    await expect(messageArrete(page)).toHaveText(`Commissions de ${libelleMois(cible.mois)} arrêtées.`);
    expect(confirmation).toBe(confirmationArrete(cible.mois));

    // Relevé figé (règle 11) : A et son détail, T25 puis T24 sous les contrats comptés, totaux ; plus de bouton d'arrêt.
    await expect(bandeau(page)).toContainText(`Mois arrêté : mois de commission ${libelleMois(cible.mois)} (du ${fr(cible.premierJour)} au ${fr(cible.dernierJour)})`);
    await expect(page.getByRole('button', { name: /^Arrêter le mois/ })).toHaveCount(0);
    await expect(releve.locator(':scope > summary')).toContainText(`Montant dû : ${eur('11,98')}`);
    await ouvrir(releve);
    expect(await rangees(releve.getByRole('table', { name: 'Contrats comptés', exact: true }))).toEqual(rangeesA);
    expect(await releve.getByRole('note').filter({ hasText: /^(Une commission de contrat|Figée à l’arrêté)/ }).allTextContents()).toEqual([T25, T24]);
    await verifierTotaux(releve, '11,98');
    expect((await releve.textContent()) ?? '').not.toContain('Contrat tardif');

    // En base : relevé figé au montant dû et au total des contrats affichés ; ligne figée de A (contrat compté, source MOIS).
    expect(await relevesFiges(K.id)).toEqual([{ mois: cible.mois, montantDu: '11.98', totalContrats: '11.98' }]);
    expect(await lignesFigees(K.id)).toEqual([{
      contratRecurrentId: A.id, contratCompteId: A.id, source: 'MOIS', moisOrigine: null, versionId: plan.v1, mode: 'DEVELOPPE', valeur: '1.00', commission: '11.98', motifSansMontant: null,
    }]);
    const fige = await appel<MoisLu>('get', `/commissions?mois=${cible.mois}`);
    expect(fige.statut).toBe('ARRETE');
    const releveFige = fige.commerciaux.find((c) => c.commercial.id === K.id)!;
    expect({ contrats: releveFige.contrats.map((c) => [c.contratId, c.commission]), totalContrats: releveFige.totalContrats, montantDu: releveFige.montantDu, montantCalcule: releveFige.montantCalcule })
      .toEqual({ contrats: [[A.id, 11.98]], totalContrats: 11.98, montantDu: 11.98, montantCalcule: 0 });
    expect(await fiche(A), 'fiche de A après l’arrêté : mois de l’arrêté').toEqual({ signatureMoisArrete: true, commissionCompteeMois: cible.mois });

    // 3. Abonnement B signé le 20e jour du mois arrêté, créé après l'arrêté (règle 12) : compté au mois suivant, premier mois ouvert.
    const B = await abonnement(`TEST Télésurveillance connue après l’arrêté ${s}`, j(19), 12, { designation: 'Télésurveillance', quantite: '1', prix: '100' });
    expect(await fiche(B), 'fiche de B : signé dans le mois arrêté, pas encore compté').toEqual({ signatureMoisArrete: true, commissionCompteeMois: null });
    const prochain = await appel<Prochain>('get', '/commissions/prochain-arrete');
    expect(prochain).toMatchObject({ mois: moisSuivant, premierJour: suivantPremierJour, premier: false });
    const releveSuivant = (await appel<MoisLu>('get', `/commissions?mois=${moisSuivant}`)).commerciaux.find((c) => c.commercial.id === K.id)!;
    expect(releveSuivant, 'K au relevé du mois suivant').toBeTruthy();
    expect({
      contrats: releveSuivant.contrats.map((c) => ({ id: c.contratId, version: c.version.id, valeur: c.valeur, base: c.detail.base, commission: c.commission, moisOrigine: c.moisOrigine })),
      totalContrats: releveSuivant.totalContrats, montantDu: releveSuivant.montantDu,
    }).toEqual({
      contrats: [{ id: B.id, version: plan.v1, valeur: 1, base: 1200, commission: 12, moisOrigine: cible.mois }],
      totalContrats: 12, montantDu: 12,
    });

    await page.getByRole('button', { name: `Prochain mois à arrêter (${libelleMois(moisSuivant)})`, exact: true }).click();
    await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(moisSuivant)} (du ${fr(suivantPremierJour)} au ${fr(prochain.dernierJour)})`);
    const releveB = releveDe(page, K);
    await expect(releveB.locator(':scope > summary')).toContainText(`Montant dû : ${eur('12,00')}`);
    await ouvrir(releveB);
    expect(await rangees(releveB.getByRole('table', { name: 'Contrats comptés', exact: true }))).toEqual([
      ['Signature', 'Contrat', 'Plan', 'Base', 'Commission'],
      [fr(j(19)), contratCellule(B), planCellule,
        `Contrat ${B.libelle}, signé le ${fr(j(19))} : 1 % de ${eur('1 200,00')} ; base : ${eur('100,00')} par période de 1 mois × 12 périodes (engagement de 12 mois).`
        + `Lignes en vigueur au début du contrat (${fr(suivantPremierJour)}), au prix de la période affiché sur le contrat : Télésurveillance (quantité 1) : ${eur('100,00')}.`
        + texteTardif(j(19), cible.mois, moisSuivant),
        eur('12,00')],
    ]);
    await expect(releveB.getByRole('note').filter({ hasText: exactement(T24) })).toHaveCount(0);
    await verifierTotaux(releveB, '12,00');
    expect((await releveB.textContent()) ?? '').not.toContain(A.libelle);
    // Aucune date technique ni code du serveur à l'écran.
    expect((await releveB.textContent()) ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}|DEVELOPPE|TARDIF|ABONNEMENT|1200|12\.00/);

    // La lecture n'écrit rien : toujours la seule ligne figée de A, sur le seul relevé du mois arrêté.
    expect(await relevesFiges(K.id)).toEqual([{ mois: cible.mois, montantDu: '11.98', totalContrats: '11.98' }]);
    expect((await lignesFigees(K.id)).map((l) => l.contratRecurrentId)).toEqual([A.id]);

    // 4. Fiches (R-1136-1) : A, compté et figé, montre T34 (mois de l'arrêté, MM-AAAA) et non T28 ; B, pas encore compté, T28 et non T34.
    const commissionComptee = /^Commission de ce contrat comptée au mois /;
    await page.goto(`/contrats-recurrents/${A.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: A.libelle, exact: true })).toBeVisible();
    await expect(page.getByText(texteT34(cible.mois), { exact: true })).toBeVisible();
    await expect(page.getByText(T28, { exact: true })).toHaveCount(0);
    await page.goto(`/contrats-recurrents/${B.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: B.libelle, exact: true })).toBeVisible();
    await expect(page.getByText(T28, { exact: true })).toBeVisible();
    await expect(page.getByText(commissionComptee)).toHaveCount(0);
  });
});
