import { randomInt, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Date de signature corrigée dans un mois de commission arrêté (réponse de Nelson du 30-12-2026 à la question N1 de #1133, option
// « Correction motivée, sans second compte », #1080, commentaire 8225451675), mot pour mot : « Le gestionnaire des contrats corrige
// la date avec un motif journalisé. Une commission déjà comptée reste figée et n'est jamais recomptée ; sinon le contrat compte
// selon la nouvelle date. » Le verrou de #1130 (#1132) est levé : le champ de la date reste modifiable dans « Modifier », avec un
// avertissement (lib/commercialContrat.ts, TEXTE_DATE_SIGNATURE_CORRIGEE).
//
// Parcours critique (règle 2 de la méthode : montants, rémunération, relevé figé, journal), dans Chromium, en un test qui crée toutes
// ses données (préfixe TEST, suffixe unique) et ne dépend d'aucun autre fichier :
//  1. Un commercial K, son plan (V1 du premier jour du mois cible : abonnements en développé à 1 %, locations financées à la prise de
//     commande à 150 % ; V2 du premier jour du mois suivant : 2 % et 100 %), un abonnement A signé le 10e jour du mois cible, compté
//     et figé à l'arrêté du mois cible (par l'API) ; puis une location financée B signée le 20e jour du mois cible, créée après
//     l'arrêté : contrat tardif du mois suivant.
//  2. Une assistante technique (gestionnaire des contrats) ouvre la fiche de A (T34, ni T28 ni « Changer le commercial »), puis
//     « Modifier » : le champ de la date est modifiable, à sa valeur, avec l'avertissement ; elle saisit une date du mois suivant et un
//     motif : la date part avec le motif, l'historique dit « Date de signature : avant → après » et le motif ; T34 reste, toujours
//     sans « Changer le commercial » ; A n'est pas recompté au mois suivant ; le relevé figé et sa ligne restent en base.
//  3. Fiche de B (T28, sans T34 ni bouton), « Modifier la location financée » : même champ et même avertissement ; une date du mois
//     suivant et un motif : B n'est plus un contrat tardif ; il compte au mois de la nouvelle date, selon la version de son jour ; T28
//     disparaît et « Changer le commercial » revient.
//
// Montants (lus tels que le serveur les rend) :
//  - A : 2 × 24,95 € par mois, engagement de 24 mois, V1 1 % : base 1 197,60 € → 11,98 €, figé au mois cible. Après la correction, au
//    mois suivant, rien pour A. Lectures écartées : A recompté selon la version de sa nouvelle date (V2 : 23,95 €) ou de sa date
//    d'origine (11,98 €) ; relevé figé relu (montant dû changé) ; ligne figée retirée.
//  - B : loyer 289,50 € par trimestre → 96,50 € par mois ; avant la correction, contrat tardif du mois suivant, V1 150 % : 144,75 €,
//    mois d'origine le mois cible ; après, compté au mois suivant, V2 100 % : 96,50 €, sans mois d'origine. Lectures écartées : B
//    encore lu comme contrat tardif (144,75 €, mois d'origine) ; selon la version de sa date d'origine (144,75 €) ; compté deux fois ;
//    A recompté à côté (total 120,45 €).
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier se rejoue sur une base conservée. Un
// arrêté ne s'annule pas : le parcours arrête le prochain mois à arrêter que rend le serveur ; sur une base sans arrêté, 01-2001,
// comme commissions-contrats-arrete.spec.ts. Plan, versions et attribution en SQL, en mode réplica limité à la transaction (versions
// datées du passé) ; contrats et arrêté par l'API. Le fait générateur et le jour de coupure sont rendus à leur valeur d'avant.

type Compte = { id: string; name: string };
type Reglages = { faitGenerateur: string | null; jourCoupure: number | null };
type Prochain = { mois: string; premierJour: string; dernierJour: string; termine: boolean; premier: boolean };
type Cible = { mois: string; premierJour: string; dernierJour: string; premier: boolean };
type Contrat = { id: string; libelle: string };
type Fiche = { dateSignature: string | null; signatureMoisArrete: boolean; commissionCompteeMois: string | null };
type ReleveApi = {
  commercial: { id: string }; totalContrats: number; montantDu: number;
  contrats: Array<{ contratId: string; commission: number; moisOrigine: string | null; version: { id: string } }>;
  contratsSansMontant: Array<{ contratId: string }>;
};
type MoisLu = { mois: string; statut: string; commerciaux: ReleveApi[] };

// Textes de l'écran, recopiés mot pour mot (lib/commercialContrat.ts) : avertissement de la correction, T28 (avis sur le cadrage
// d'I-4) et T34 (avis sur #1136, R-1136-1).
const DATE_CORRIGEE = 'Le mois de commission de la signature est arrêté : tant qu’aucune facture d’échéance n’existe, une date erronée se corrige avec le motif de la modification. Une commission déjà comptée reste figée et n’est jamais recomptée ; sinon, la commission est comptée selon la nouvelle date.';
const T28 = 'Contrat signé dans un mois déjà arrêté : sa commission sera comptée au premier mois ouvert. Vérifiez qu’elle n’a pas déjà été versée hors d’Iris.';
const texteT34 = (cle: string) => `Commission de ce contrat comptée au mois ${libelleMois(cle)} et figée à son arrêté : elle ne sera plus comptée.`;
const LIBELLE_DATE_SIGNATURE = 'Date de signature (facultative, JJ-MM-AAAA)';

const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const libelleMois = (cle: string) => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;
const fr = (iso: string) => iso.split('-').reverse().join('-');
const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
const suffixe = () => `${Date.now()}${randomInt(1000, 10000)}`;
const zone = (portee: Page | Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });

function clientApi(request: APIRequestContext, token: string) {
  return async <T>(methode: 'get' | 'post' | 'put', chemin: string, data?: object): Promise<T> => {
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
const lire = (texte: string, valeurs: unknown[] = []) => avecBase(async (pg) => (await pg.query(texte, valeurs)).rows);
const relevesFiges = (commercialId: string) => lire(
  'SELECT a."mois", r."montantDu"::text AS "montantDu", r."totalContrats"::text AS "totalContrats" FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE r."commercialId" = $1 ORDER BY a."mois"',
  [commercialId],
);
const lignesFigees = (commercialId: string) => lire(
  `SELECT l."contratRecurrentId", l."contratCompteId", to_char(l."jourSignature", 'YYYY-MM-DD') AS "jourSignature", l."source", l."commission"::text AS "commission"
   FROM "LigneContratCommission" l JOIN "ReleveCommission" r ON r."id" = l."releveId" WHERE r."commercialId" = $1 ORDER BY l."jourSignature"`,
  [commercialId],
);

// Mois arrêtable (comme commissions-contrats-arrete.spec.ts) : fait générateur « Commande », sans jour de coupure ; sur une base
// sans arrêté, 01-2001, sinon le prochain mois à arrêter rendu par le serveur, qui doit être terminé.
async function moisArretable(appel: Appel): Promise<Cible> {
  await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
  const p = await appel<Prochain>('get', '/commissions/prochain-arrete');
  if (p.premier && p.mois > '2001-01') return { mois: '2001-01', premierJour: '2001-01-01', dernierJour: '2001-01-31', premier: true };
  expect(p.termine, `prochain mois à arrêter ${p.mois} terminé`).toBe(true);
  return { mois: p.mois, premierJour: p.premierJour, dernierJour: p.dernierJour, premier: p.premier };
}

test.describe('Commissions sur contrats : date de signature corrigée dans un mois arrêté (réponse de Nelson du 30-12-2026)', () => {
  let reglagesInitiaux: Reglages | null = null;
  test.beforeEach(async ({ request, session }) => {
    reglagesInitiaux = (await clientApi(request, session.token)<{ reglages: Reglages }>('get', '/plans-commerciaux')).reglages;
  });
  test.afterEach(async ({ request, session }) => {
    if (!reglagesInitiaux) return;
    await clientApi(request, session.token)('put', '/plans-commerciaux/reglages', { faitGenerateur: reglagesInitiaux.faitGenerateur, jourCoupure: reglagesInitiaux.jourCoupure });
    reglagesInitiaux = null;
  });

  test('l’assistante technique corrige depuis « Modifier », avec un motif et sous l’avertissement, la date de signature d’un abonnement compté et figé à un arrêté (jamais recompté, T34 gardé, commercial toujours figé) puis celle d’une location financée pas encore comptée (comptée au mois de sa nouvelle date, 96,50 €, et plus comme contrat tardif) ; historique « Date de signature : avant → après » avec le motif', async ({ request, session, connexion, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string; name: string };
    const s = suffixe();
    const cible = await moisArretable(appel);
    const j = (n: number) => decaler(cible.premierJour, n);
    const suivantPremierJour = decaler(cible.dernierJour, 1);
    const moisSuivant = suivantPremierJour.slice(0, 7);

    // 1. Commercial, plan (V1 du premier jour du mois cible, V2 du premier jour du mois suivant), attribution, contrats, arrêté.
    const K = await appel<Compte>('post', '/users', { email: `test.datesig.commercial.${s}@iris.test`, name: `TEST Commercial date corrigée ${s}`, role: 'COMMERCIAL' });
    const plan = { id: randomUUID(), nom: `TEST Plan date corrigée ${s}`, v1: randomUUID(), v2: randomUUID() };
    const version = (id: string, dateEffet: string, abonnement: string, location: string): [string, unknown[]] => [
      `INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel",
        "primeObjectifMarge", "primeSuiviAdministratif", "createdById", "recurrentAbonnementMode", "recurrentAbonnementValeur", "recurrentLocationMode", "recurrentLocationValeur",
        "retractationAnnuleCommission")
       VALUES ($1, $2, $3::date, '[]'::jsonb, '[]'::jsonb, 0, 0, 0, 0, 0, $4, 'DEVELOPPE', $5::numeric, 'PRISE_COMMANDE', $6::numeric, false)`,
      [id, plan.id, dateEffet, moi.id, abonnement, location],
    ];
    await enReplica([
      ['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [plan.id, plan.nom, moi.id]],
      version(plan.v1, cible.premierJour, '1', '150'),
      version(plan.v2, suivantPremierJour, '2', '100'),
      ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, $4::date, $5)', [randomUUID(), K.id, plan.id, cible.premierJour, moi.id]],
    ]);
    const client = await creerClient(`date corrigée ${s}`, false);
    const clientFinanceur = await creerClient(`financeur date corrigée ${s}`);
    const financeur = await appel<{ id: string }>('post', '/financeurs', { clientId: clientFinanceur.id });
    const A = await appel<Contrat>('post', '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `TEST Vidéosurveillance date corrigée ${s}`, dateDebut: fr(suivantPremierJour), dateSignature: fr(j(9)), periodiciteFacturationMois: 1,
      terme: 'A_ECHOIR', dureeEngagementMois: 24, reconductionTacite: false, tauxRemise: null, tauxAugmentation: '0', preavisMois: 1, regimeConsommateur: false, commercialId: K.id,
      lignes: [{ designation: 'Caméra connectée', nature: 'PRESTATION', quantite: '2', prixUnitaireHt: '24,95', periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(suivantPremierJour) }],
    });
    await appel('post', '/commissions/arretes', { mois: cible.mois });
    const fiche = (c: Contrat) => appel<Fiche>('get', `/contrats-recurrents/${c.id}`)
      .then((f) => ({ dateSignature: f.dateSignature, signatureMoisArrete: f.signatureMoisArrete, commissionCompteeMois: f.commissionCompteeMois }));
    expect(await fiche(A), 'A compté et figé à l’arrêté').toEqual({ dateSignature: `${j(9)}T00:00:00.000Z`, signatureMoisArrete: true, commissionCompteeMois: cible.mois });
    const figesAvant = [{ mois: cible.mois, montantDu: '11.98', totalContrats: '11.98' }];
    const ligneA = [{ contratRecurrentId: A.id, contratCompteId: A.id, jourSignature: j(9), source: 'MOIS', commission: '11.98' }];
    expect(await relevesFiges(K.id)).toEqual(figesAvant);
    expect(await lignesFigees(K.id)).toEqual(ligneA);
    const B = await appel<Contrat>('post', '/contrats-recurrents', {
      clientId: client.id, type: 'LOCATION', libelle: `TEST Location date corrigée ${s}`, dateDebut: fr(suivantPremierJour), dateSignature: fr(j(19)), periodiciteFacturationMois: 3,
      terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: financeur.id, numeroDossier: `TEST-DOS-DATE-${s}`, loyerHt: '289,50', commercialId: K.id,
    });
    const releveSuivant = async () => {
      const releve = (await appel<MoisLu>('get', `/commissions?mois=${moisSuivant}`)).commerciaux.find((c) => c.commercial.id === K.id)!;
      expect(releve, 'K au relevé du mois suivant').toBeTruthy();
      return {
        contrats: releve.contrats.map((c) => ({ id: c.contratId, commission: c.commission, moisOrigine: c.moisOrigine, version: c.version.id })),
        sansMontant: releve.contratsSansMontant.length, totalContrats: releve.totalContrats, montantDu: releve.montantDu,
      };
    };
    expect(await releveSuivant(), 'B contrat tardif du mois suivant').toEqual({
      contrats: [{ id: B.id, commission: 144.75, moisOrigine: cible.mois, version: plan.v1 }], sansMontant: 0, totalContrats: 144.75, montantDu: 144.75,
    });

    // 2. L'assistante technique corrige la date de A depuis « Modifier », avec un motif.
    const assistante = await appel<Compte>('post', '/users', { email: `test.datesig.at.${s}@iris.test`, name: `TEST Assistante date corrigée ${s}`, role: 'ASSISTANTE_TECHNIQUE' });
    const page = await connexion(assistante);
    await page.goto(`/contrats-recurrents/${A.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: A.libelle, exact: true })).toBeVisible();
    await expect(page.getByText(texteT34(cible.mois), { exact: true })).toBeVisible();
    await expect(page.getByText(T28, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Changer le commercial', exact: true })).toHaveCount(0);
    const nouvelleA = decaler(suivantPremierJour, 2);
    const motifA = 'Date de signature erronée : contrat signé le mois suivant';
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const modification = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
    const champDate = modification.getByRole('textbox', { name: new RegExp(`^${echapper(LIBELLE_DATE_SIGNATURE)}`) });
    await expect(champDate).toBeEnabled();
    await expect(champDate).toHaveValue(fr(j(9)));
    await expect(modification.getByText(DATE_CORRIGEE, { exact: true })).toBeVisible();
    await champDate.fill(fr(nouvelleA));
    await zone(modification, 'Motif (obligatoire)').fill(motifA);
    const correctionA = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${A.id}` && r.request().method() === 'PATCH');
    await modification.getByRole('button', { name: 'Enregistrer les modifications', exact: true }).click();
    const reponseA = await correctionA;
    expect(reponseA.status(), await reponseA.text()).toBe(200);
    expect(reponseA.request().postDataJSON()).toMatchObject({ dateSignature: fr(nouvelleA), motif: motifA });
    expect(Object.keys(reponseA.request().postDataJSON()).sort(), 'seule la date part, avec le motif').toEqual(['dateSignature', 'expectedUpdatedAt', 'motif']);
    await expect(modification).toHaveCount(0);
    // Fiche : la nouvelle date ; T34 reste (commission figée), toujours sans « Changer le commercial » ; plus de T28.
    await expect(page.getByText(texteT34(cible.mois), { exact: true })).toBeVisible();
    await expect(page.getByText(T28, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Modifier', exact: true }), 'actions du contrat actif affichées').toBeVisible();
    await expect(page.getByRole('button', { name: 'Changer le commercial', exact: true }), 'commission comptée : commercial figé').toHaveCount(0);
    const entreesA = historique(page).locator('li');
    await expect(entreesA.first()).toContainText('Modification');
    await expect(entreesA.first()).toContainText(`Date de signature : ${fr(j(9))} → ${fr(nouvelleA)}`);
    await expect(entreesA.first()).toContainText(`Motif : ${motifA}`);
    await expect(entreesA.first()).toContainText(new RegExp(` · \\d{2}-\\d{2}-\\d{4} \\d{2}:\\d{2} · ${echapper(assistante.name)}`));
    expect((await historique(page).textContent()) ?? '').not.toMatch(/[{}]|\d{4}-\d{2}-\d{2}|dateSignature|MODIFICATION|null/);
    expect(await fiche(A)).toEqual({ dateSignature: `${nouvelleA}T00:00:00.000Z`, signatureMoisArrete: false, commissionCompteeMois: cible.mois });
    // Montants : A n'est pas recompté au mois de sa nouvelle date ; le relevé figé et sa ligne restent.
    expect(await releveSuivant(), 'A non recompté au mois suivant').toEqual({
      contrats: [{ id: B.id, commission: 144.75, moisOrigine: cible.mois, version: plan.v1 }], sansMontant: 0, totalContrats: 144.75, montantDu: 144.75,
    });
    expect(await relevesFiges(K.id)).toEqual(figesAvant);
    expect(await lignesFigees(K.id)).toEqual(ligneA);
    const fige = (await appel<MoisLu>('get', `/commissions?mois=${cible.mois}`)).commerciaux.find((c) => c.commercial.id === K.id)!;
    expect([fige.contrats.map((c) => [c.contratId, c.commission]), fige.totalContrats, fige.montantDu]).toEqual([[[A.id, 11.98]], 11.98, 11.98]);

    // 3. Location B, pas encore comptée : correction depuis « Modifier la location financée », avec un motif.
    await page.goto(`/contrats-recurrents/${B.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: B.libelle, exact: true })).toBeVisible();
    await expect(page.getByText(T28, { exact: true })).toBeVisible();
    await expect(page.getByText(/^Commission de ce contrat comptée au mois /)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Changer le commercial', exact: true })).toHaveCount(0);
    const nouvelleB = decaler(suivantPremierJour, 4);
    const motifB = 'Date de signature erronée : bon de commande du mois suivant';
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const modificationB = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier la location financée' }) });
    const champDateB = modificationB.getByRole('textbox', { name: new RegExp(`^${echapper(LIBELLE_DATE_SIGNATURE)}`) });
    await expect(champDateB).toBeEnabled();
    await expect(champDateB).toHaveValue(fr(j(19)));
    await expect(modificationB.getByText(DATE_CORRIGEE, { exact: true })).toBeVisible();
    await champDateB.fill(fr(nouvelleB));
    await zone(modificationB, 'Motif (obligatoire)').fill(motifB);
    const correctionB = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${B.id}` && r.request().method() === 'PATCH');
    await modificationB.getByRole('button', { name: 'Enregistrer les modifications', exact: true }).click();
    const reponseB = await correctionB;
    expect(reponseB.status(), await reponseB.text()).toBe(200);
    expect(reponseB.request().postDataJSON()).toMatchObject({ dateSignature: fr(nouvelleB), motif: motifB });
    await expect(modificationB).toHaveCount(0);
    // Fiche : plus signé dans un mois arrêté (plus de T28), pas compté (pas de T34) : le commercial se change de nouveau.
    await expect(page.getByRole('button', { name: 'Changer le commercial', exact: true })).toBeVisible();
    await expect(page.getByText(T28, { exact: true })).toHaveCount(0);
    await expect(page.getByText(/^Commission de ce contrat comptée au mois /)).toHaveCount(0);
    const entreesB = historique(page).locator('li');
    await expect(entreesB.first()).toContainText('Modification');
    await expect(entreesB.first()).toContainText(`Date de signature : ${fr(j(19))} → ${fr(nouvelleB)}`);
    await expect(entreesB.first()).toContainText(`Motif : ${motifB}`);
    expect(await fiche(B)).toEqual({ dateSignature: `${nouvelleB}T00:00:00.000Z`, signatureMoisArrete: false, commissionCompteeMois: null });
    // Montants : B compté au mois de sa nouvelle date, selon la version de ce jour (V2, 100 % : 96,50 €), sans mois d'origine.
    expect(await releveSuivant(), 'B compté selon la nouvelle date').toEqual({
      contrats: [{ id: B.id, commission: 96.5, moisOrigine: null, version: plan.v2 }], sansMontant: 0, totalContrats: 96.5, montantDu: 96.5,
    });
    expect(await relevesFiges(K.id)).toEqual(figesAvant);
    expect(await lignesFigees(K.id)).toEqual(ligneA);
  });
});
