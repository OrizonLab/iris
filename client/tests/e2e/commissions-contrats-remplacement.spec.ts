import { randomInt, randomUUID } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Sous-lot I-4b-2b : contrat annulé puis recréé, le nouveau contrat désigne celui qu'il remplace (réponse de Nelson du 30-12-2026 à
// R-I4-4, « Le nouveau désigne l'ancien », option (a) de l'avis de l'expert-comptable sur le cadrage d'I-4 ; texte T27 a du § 5, repris
// mot pour mot : « Remplace le contrat [libellé], déjà compté au mois [MM-AAAA] : seule la différence est versée. »).
//
// Parcours critique (règle 2 de la méthode : montants, rémunération), dans Chromium, en un test qui crée toutes ses données (préfixe
// TEST, suffixe unique) et ne dépend d'aucun autre fichier :
//  1. Un commercial, son plan (abonnements en développé à 1 %, du premier jour du mois cible) ; un abonnement A signé le 10e jour du
//     mois cible ; le mois cible arrêté (A compté et figé), puis A annulé ; un abonnement B, signé le 20e jour du mois cible et créé
//     après l'arrêté (contrat tardif, compté au mois suivant), pour le même client.
//  2. Le super administrateur ouvre « Commissions » (mois suivant, ouvert) : B compté entier, avec l'alerte du contrat peut-être recréé
//     (A, mois cible).
//  3. Sur la fiche de B, il désigne A (liste « Contrat remplacé », motif) : T27 a ; historique « Désignation du contrat remplacé ».
//  4. Le relevé du mois suivant ne compte que la différence, avec son détail, et plus d'alerte.
//  5. Il retire la désignation avec un motif : la fiche revient à l'aide, l'historique note le retrait, le relevé recompte B entier
//     avec l'alerte.
//  6. B est annulé par l'API : aucune alerte ne reste au mois ouvert, qu'un autre fichier arrête en lisant la confirmation de
//     l'arrêté mot pour mot (commissions-ecran.spec.ts ; rappel des alertes de R-1138-1).
//
// Montants (lus tels que le serveur les rend, affichés au centime) :
//  - A : 2 × 24,95 € par mois, engagement de 24 mois : base 1 197,60 € ; 1 % : 11,976, arrondi au centime : 11,98 € (figé à l'arrêté).
//  - B : 1 × 150,00 € par mois, engagement de 12 mois : base 1 800,00 € ; 1 % : 18,00 €.
//  - B désignant A : 18,00 − 11,98 = 6,02 €. Lectures écartées : pas de déduction (18,00 €) ; commission de A reprise (11,98 €) ; somme
//    (29,98 €) ; différence inversée (−6,02 € ou 0,00 €) ; commission de A non arrondie (18,00 − 11,976 = 6,024, affichée 6,02 € mais
//    écartée par le détail « déjà comptée 11,98 € »).
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier se rejoue sur une base conservée. Un arrêté
// ne s'annule pas : le parcours arrête le prochain mois à arrêter que rend le serveur ; sur une base sans arrêté, 01-2001, comme
// commissions-contrats-arrete.spec.ts. Le contrat B reste compté au mois suivant jusqu'à son arrêté par un autre parcours ou une autre
// exécution, qui ne lisent que leurs commerciaux. Plan, version et attribution en SQL, en mode réplica limité à la transaction ;
// contrats par l'API. Le fait générateur et le jour de coupure sont rendus à leur valeur d'avant.

type Compte = { id: string; name: string };
type Reglages = { faitGenerateur: string | null; jourCoupure: number | null };
type Prochain = { mois: string; premierJour: string; dernierJour: string; termine: boolean; premier: boolean };
type Cible = { mois: string; premierJour: string; dernierJour: string; premier: boolean };
type Contrat = { id: string; libelle: string };
type ReleveApi = {
  commercial: { id: string }; totalContrats: number; montantDu: number;
  contrats: Array<{ contratId: string; commission: number; moisOrigine: string | null; alerteRemplacement?: { libelle: string; mois: string }; detail: { remplacement?: Record<string, unknown> } }>;
};
type MoisLu = { mois: string; statut: string; commerciaux: ReleveApi[] };

// Textes de l'écran (lib/remplacementContrat.ts), recopiés mot pour mot : T27 a de l'avis, puis les textes de Claude Code (choix par
// défaut, à confirmer).
const libelleMois = (cle: string) => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;
const fr = (iso: string) => iso.split('-').reverse().join('-');
const texteT27a = (libelle: string, cle: string) => `Remplace le contrat ${libelle}, déjà compté au mois ${libelleMois(cle)} : seule la différence est versée.`;
const AIDE = 'Si ce contrat remplace un contrat annulé déjà compté pour le même commercial (contrat recréé pour changer une donnée qui ne se modifie plus), désignez-le avant l’arrêté qui comptera sa commission : seule la différence de commission sera versée.';
const texteAlerte = (libelle: string, cle: string) => `Un contrat annulé du même client, ${libelle}, a déjà été compté au mois ${libelleMois(cle)} : s’il s’agit du même contrat, il doit être désigné sur la fiche de ce contrat avant l’arrêté, sinon sa commission serait versée deux fois.`;

const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactement = (texte: string) => new RegExp(`^${echapper(texte)}$`);
const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
// Montant au centime tel que l'affiche fmtEuroCentime (fr-FR) : espace fine insécable des milliers, insécable avant « € ».
const eur = (texte: string) => `${texte.replace(/ /g, '\u202f')}\u00a0€`;
const suffixe = () => `${Date.now()}${randomInt(1000, 10000)}`;

function clientApi(request: APIRequestContext, token: string) {
  return async <T>(methode: 'get' | 'post' | 'put' | 'patch', chemin: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return (reponse.status() === 204 ? null : await reponse.json()) as T;
  };
}
type Appel = ReturnType<typeof clientApi>;

// Pilote PostgreSQL du serveur, sur la base des parcours (comme commissions-contrats-arrete.spec.ts).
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
const remplaceEnBase = (id: string) => avecBase(async (pg) => (await pg.query('SELECT "remplaceContratId" FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0]?.remplaceContratId ?? null);

// Mois arrêtable : fait générateur « Commande », sans jour de coupure ; sur une base sans arrêté, 01-2001, sinon le prochain mois à
// arrêter rendu par le serveur, qui doit être terminé (commissions-contrats-arrete.spec.ts).
async function moisArretable(appel: Appel): Promise<Cible> {
  await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
  const p = await appel<Prochain>('get', '/commissions/prochain-arrete');
  if (p.premier && p.mois > '2001-01') return { mois: '2001-01', premierJour: '2001-01-01', dernierJour: '2001-01-31', premier: true };
  expect(p.termine, `prochain mois à arrêter ${p.mois} terminé`).toBe(true);
  return { mois: p.mois, premierJour: p.premierJour, dernierJour: p.dernierJour, premier: p.premier };
}

const releveDe = (page: Page, compte: Compte): Locator => page.locator('details').filter({ has: page.locator('summary', { hasText: compte.name }) });
async function ouvrir(releve: Locator) {
  if ((await releve.getAttribute('open')) === null) await releve.locator(':scope > summary').click();
  await expect(releve).toHaveAttribute('open', '');
}
const total = (portee: Locator, libelle: string) => portee.locator('span').filter({ hasText: exactement(libelle) }).locator('xpath=following-sibling::span[1]');
const zoneRemplacement = (page: Page) => page.locator('[aria-labelledby="titre-remplacement"]');
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });

test.describe('Commissions sur contrats : contrat annulé puis recréé (sous-lot I-4b-2b)', () => {
  let reglagesInitiaux: Reglages | null = null;
  test.beforeEach(async ({ request, session }) => {
    reglagesInitiaux = (await clientApi(request, session.token)<{ reglages: Reglages }>('get', '/plans-commerciaux')).reglages;
  });
  test.afterEach(async ({ request, session }) => {
    if (!reglagesInitiaux) return;
    await clientApi(request, session.token)('put', '/plans-commerciaux/reglages', { faitGenerateur: reglagesInitiaux.faitGenerateur, jourCoupure: reglagesInitiaux.jourCoupure });
    reglagesInitiaux = null;
  });

  test('le super administrateur voit l’alerte du contrat recréé, désigne sur sa fiche le contrat annulé déjà compté (motif, T27 a, historique) : le relevé ne compte plus que la différence (18,00 − 11,98 = 6,02 €), puis la désignation se retire avec un motif et le contrat est recompté entier', async ({ request, session, connexion, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string; name: string };
    const s = suffixe();
    const cible = await moisArretable(appel);
    const j = (nombre: number) => decaler(cible.premierJour, nombre);
    const suivantPremierJour = decaler(cible.dernierJour, 1);
    const moisSuivant = suivantPremierJour.slice(0, 7);

    // 1. Commercial, plan (1 % en développé), attribution du premier jour du mois cible ; contrats par l'API.
    const K = await appel<Compte>('post', '/users', { email: `test.i4b2b.commercial.${s}@iris.test`, name: `TEST Commercial contrat recréé ${s}`, role: 'COMMERCIAL' });
    const plan = { id: randomUUID(), nom: `TEST Plan contrat recréé ${s}`, v1: randomUUID() };
    await enReplica([
      ['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [plan.id, plan.nom, moi.id]],
      [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel",
        "primeObjectifMarge", "primeSuiviAdministratif", "createdById", "recurrentAbonnementMode", "recurrentAbonnementValeur", "recurrentLocationMode", "recurrentLocationValeur",
        "retractationAnnuleCommission")
       VALUES ($1, $2, $3::date, '[]'::jsonb, '[]'::jsonb, 0, 0, 0, 0, 0, $4, 'DEVELOPPE', 1, 'AUCUNE', NULL, false)`, [plan.v1, plan.id, cible.premierJour, moi.id]],
      ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, $4::date, $5)', [randomUUID(), K.id, plan.id, cible.premierJour, moi.id]],
    ]);
    const client = await creerClient(`contrat recréé ${s}`, false);
    const abonnement = (libelle: string, signeLe: string, engagement: number, ligne: { designation: string; quantite: string; prix: string }) => appel<Contrat>('post', '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle, dateDebut: fr(suivantPremierJour), dateSignature: fr(signeLe), periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
      dureeEngagementMois: engagement, reconductionTacite: false, tauxRemise: null, tauxAugmentation: '0', preavisMois: 1, regimeConsommateur: false, commercialId: K.id,
      lignes: [{ designation: ligne.designation, nature: 'PRESTATION', quantite: ligne.quantite, prixUnitaireHt: ligne.prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(suivantPremierJour) }],
    });
    const A = await abonnement(`TEST Vidéosurveillance annulée ${s}`, j(9), 24, { designation: 'Caméra connectée', quantite: '2', prix: '24,95' });
    await appel('post', '/commissions/arretes', { mois: cible.mois });
    await appel('patch', `/contrats-recurrents/${A.id}/statut`, { statut: 'ANNULE', motif: 'TEST contrat annulé pour être recréé' });
    const B = await abonnement(`TEST Vidéosurveillance recréée ${s}`, j(19), 12, { designation: 'Caméra connectée', quantite: '1', prix: '150' });
    const releveApi = async () => (await appel<MoisLu>('get', `/commissions?mois=${moisSuivant}`)).commerciaux.find((c) => c.commercial.id === K.id)!;
    const avant = await releveApi();
    expect({ contrats: avant.contrats.map((c) => [c.contratId, c.commission, c.moisOrigine, c.alerteRemplacement ?? null]), total: avant.totalContrats })
      .toEqual({ contrats: [[B.id, 18, cible.mois, { libelle: A.libelle, mois: cible.mois }]], total: 18 });

    // 2. « Commissions » au mois suivant (prochain mois à arrêter, affiché d'office) : B compté entier, alerte du contrat recréé.
    const page = await connexion('SA');
    await page.goto('/commissions', { waitUntil: 'networkidle' });
    const releve = releveDe(page, K);
    await expect(releve.locator(':scope > summary')).toContainText(`Montant dû : ${eur('18,00')}`);
    await ouvrir(releve);
    const ligneB = releve.getByRole('table', { name: 'Contrats comptés', exact: true }).locator('tr').filter({ hasText: B.libelle });
    await expect(ligneB.getByRole('note')).toHaveText(exactement(texteAlerte(A.libelle, cible.mois)));
    await expect(ligneB.locator('td').last()).toHaveText(eur('18,00'));

    // 3. Fiche de B : aide, désignation de A avec un motif (liste : libellé, client, signature, mois compté), T27 a, historique.
    await page.goto(`/contrats-recurrents/${B.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: B.libelle, exact: true })).toBeVisible();
    const zone = zoneRemplacement(page);
    await expect(zone.getByRole('heading', { level: 2, name: 'Contrat remplacé', exact: true })).toBeVisible();
    await expect(zone.getByText(AIDE, { exact: true })).toBeVisible();
    await expect(zone.getByRole('button', { name: 'Retirer la désignation', exact: true })).toHaveCount(0);
    await zone.getByRole('button', { name: 'Désigner le contrat remplacé', exact: true }).click();
    const formulaire = zone.getByRole('form', { name: 'Désigner le contrat remplacé' });
    const liste = formulaire.getByRole('combobox', { name: 'Contrat remplacé', exact: true });
    const option = `${A.libelle} · ${client.raisonSociale} · signé le ${fr(j(9))} · compté au mois ${libelleMois(cible.mois)}`;
    expect(await liste.locator('option').allTextContents()).toEqual(['Choisir…', option]);
    await liste.selectOption({ label: option });
    await formulaire.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true }).fill('Contrat recréé pour changer le client facturé');
    const route = `/api/contrats-recurrents/${B.id}/remplacement`;
    const designation = page.waitForResponse((r) => new URL(r.url()).pathname === route && r.request().method() === 'PATCH');
    await formulaire.getByRole('button', { name: 'Désigner ce contrat', exact: true }).click();
    const reponse = await designation;
    expect(reponse.status(), await reponse.text()).toBe(200);
    expect(reponse.request().postDataJSON()).toEqual({ remplaceContratId: A.id, motif: 'Contrat recréé pour changer le client facturé' });
    await expect(formulaire).toHaveCount(0);
    await expect(zone.getByText(texteT27a(A.libelle, cible.mois), { exact: true })).toBeVisible();
    await expect(zone.getByText(AIDE, { exact: true })).toHaveCount(0);
    await expect(zone.getByRole('button', { name: 'Désigner le contrat remplacé', exact: true })).toHaveCount(0);
    expect(await remplaceEnBase(B.id)).toBe(A.id);
    const entrees = historique(page).locator('li');
    await expect(entrees.first()).toContainText('Désignation du contrat remplacé');
    await expect(entrees.first()).toContainText(`Contrat remplacé : Aucun → ${A.libelle}`);
    await expect(entrees.first()).toContainText('Motif : Contrat recréé pour changer le client facturé');
    expect((await historique(page).textContent()) ?? '').not.toMatch(/[{}]|\d{4}-\d{2}-\d{2}|remplaceContratId|remplaceLibelle|REMPLACEMENT|null/);

    // 4. Relevé du mois suivant : la seule différence (6,02 €), T27 a et le détail du calcul ; plus d'alerte.
    const apres = await releveApi();
    expect({ contrats: apres.contrats.map((c) => [c.contratId, c.commission, c.alerteRemplacement ?? null, c.detail.remplacement]), total: apres.totalContrats, montantDu: apres.montantDu }).toEqual({
      contrats: [[B.id, 6.02, null, { contratId: A.id, libelle: A.libelle, mois: cible.mois, commissionCalculee: 18, commissionComptee: 11.98, difference: 6.02 }]], total: 6.02, montantDu: 6.02,
    });
    await page.goto('/commissions', { waitUntil: 'networkidle' });
    await expect(releve.locator(':scope > summary')).toContainText(`Montant dû : ${eur('6,02')}`);
    await ouvrir(releve);
    await expect(ligneB).toContainText(`${texteT27a(A.libelle, cible.mois)} Commission calculée ${eur('18,00')} − déjà comptée ${eur('11,98')} = ${eur('6,02')}.`);
    await expect(ligneB.getByRole('note')).toHaveCount(0);
    await expect(ligneB.locator('td').last()).toHaveText(eur('6,02'));
    await expect(total(releve, 'Commissions sur contrats')).toHaveText(exactement(eur('6,02')));
    await expect(total(releve, 'Montant dû (brut)')).toHaveText(exactement(eur('6,02')));
    expect((await releve.textContent()) ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}|commissionComptee|difference|6\.02|11\.98/);

    // 5. Retrait de la désignation, avec un motif : la fiche revient à l'aide ; le relevé recompte B entier, avec l'alerte.
    await page.goto(`/contrats-recurrents/${B.id}`, { waitUntil: 'networkidle' });
    await zone.getByRole('button', { name: 'Retirer la désignation', exact: true }).click();
    const dialogue = page.getByRole('dialog', { name: 'Retirer la désignation du contrat remplacé' });
    await dialogue.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true }).fill('Désignation faite par erreur');
    const retrait = page.waitForResponse((r) => new URL(r.url()).pathname === route && r.request().method() === 'PATCH');
    await dialogue.getByRole('button', { name: 'Retirer la désignation', exact: true }).click();
    const reponseRetrait = await retrait;
    expect(reponseRetrait.status(), await reponseRetrait.text()).toBe(200);
    expect(reponseRetrait.request().postDataJSON()).toEqual({ remplaceContratId: null, motif: 'Désignation faite par erreur' });
    await expect(dialogue).toHaveCount(0);
    await expect(zone.getByText(AIDE, { exact: true })).toBeVisible();
    await expect(zone.getByText(texteT27a(A.libelle, cible.mois), { exact: true })).toHaveCount(0);
    await expect(entrees.first()).toContainText(`Contrat remplacé : ${A.libelle} → Aucun`);
    await expect(entrees.first()).toContainText('Motif : Désignation faite par erreur');
    expect(await remplaceEnBase(B.id)).toBeNull();
    const retire = await releveApi();
    expect(retire.contrats.map((c) => [c.contratId, c.commission, c.alerteRemplacement ?? null, c.detail.remplacement ?? null]))
      .toEqual([[B.id, 18, { libelle: A.libelle, mois: cible.mois }, null]]);

    // 6. B annulé (pas encore compté) : le mois suivant ne garde ni B ni son alerte pour les fichiers joués ensuite sur la même base.
    await appel('patch', `/contrats-recurrents/${B.id}/statut`, { statut: 'ANNULE', motif: 'TEST fin du parcours, aucune alerte laissée' });
    const fin = (await appel<MoisLu>('get', `/commissions?mois=${moisSuivant}`)).commerciaux.find((c) => c.commercial.id === K.id);
    expect(fin?.contrats ?? []).toEqual([]);
  });
});
