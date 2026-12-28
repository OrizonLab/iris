import { randomInt } from 'node:crypto';
import { createRequire } from 'node:module';
import type { APIRequestContext, Dialog, Page } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (i), sous-lot I-2a-1 : date de fin du contrat d'un commercial, préavis compris. Réponse de Nelson du 27-12-2026 à Q-I-16,
// « Fin du contrat, préavis compris » (#1080, commentaire 8129985425). Cadrage d'I-2a, version 1 (#1080, commentaire 8133709552,
// règle 3 : champ « Date de fin du contrat (préavis compris) » à la désactivation et à la sortie des commerciaux, au format
// JJ-MM-AAAA) et version 2 (commentaire 8133946390, B1 et M2 à M4) : « la désactivation n'est jamais refusée à l'administrateur
// ni au directeur […]. Celui qui désactive un compte, ou lui fait quitter les commerciaux, saisit la date de fin du contrat
// (préavis compris), exigée (400) quand le compte a eu une attribution avec plan […] ; journalisée avec le changement du compte
// (DROITS). Ensuite, seul le super administrateur la modifie. Elle est effacée quand le compte redevient actif et commercial ».
//
// Parcours critique (règle 2 de la méthode : droits, journal d'administration), dans Chromium, de bout en bout : un administrateur
// désactive un commercial qui a eu un plan (saisie annulée : rien n'est envoyé ; saisie vide : refus du serveur affiché ; date
// saisie : compte désactivé, date affichée en JJ-MM-AAAA, sans bouton de modification pour lui) ; le super administrateur modifie
// la date (saisie préremplie), voit ses refus affichés tels quels (date vide d'un compte qui a eu un plan, format), puis réactive
// le compte, et la date disparaît. Chaque écriture est relue par l'API, journal compris.
//
// Données propres au test (préfixe TEST, suffixe unique) : aucun autre fichier ni aucun autre test n'en dépend, ni l'inverse. Le
// plan commercial du compte « en vigueur aujourd'hui » figure un plan et une attribution enregistrés avant le sous-lot (règle 4 de
// la méthode ; Q-I-15 refuse désormais le jour même) : plan créé au lendemain par l'API, puis sa version ramenée au jour même et
// l'attribution du jour posée en SQL direct, en mode réplica limité à la transaction (SET LOCAL) : aucun réglage global de la base
// partagée n'est touché.

// Textes de l'écran (client/src/lib/finContrat.ts, pages/Admin.tsx) et du serveur (server/src/domaines/utilisateurs/
// finContrat.ts), recopiés : un changement de texte se voit ici.
const AIDE_FIN_CONTRAT = 'Un fait générateur au plus tard ce jour-là ouvre une commission ; laissez vide si ce compte n’a jamais eu de plan commercial.';
const QUESTION = (nom: string) => `Date de fin du contrat de ${nom}, préavis compris (JJ-MM-AAAA).\n\n${AIDE_FIN_CONTRAT}`;
const CONFIRMATION = (nom: string) => `Désactiver le compte de ${nom} ?\n\n`
  + "Il ne pourra plus se connecter et n'apparaîtra plus dans les listes d'attribution.\n"
  + 'Ses chantiers et son historique sont conservés. Vous pourrez le réactiver à tout moment.';
const REFUS_FIN_CONTRAT_REQUISE = 'Ce compte a eu un plan commercial : saisissez la date de fin de son contrat, préavis compris.';
const REFUS_FIN_CONTRAT_FORMAT = 'La date de fin du contrat est attendue au format JJ-MM-AAAA.';

type Compte = { id: string; name: string; email: string };
type CompteLu = Compte & { actif: boolean; dateFinContrat: string | null };
type Entree = { action: string; type: string; avant: unknown; apres: unknown; auteurId: string };

const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
const fr = (iso: string) => iso.split('-').reverse().join('-');

function clientApi(request: APIRequestContext, token: string) {
  return async <T>(methode: 'get' | 'post' | 'patch', chemin: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return (await reponse.json()) as T;
  };
}

// SQL direct sur la base des parcours, pilote PostgreSQL du serveur (même procédé que astreintes.spec.ts), mode réplica limité à la
// transaction ; chaque requête touche une ligne exactement.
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

// Boîtes de dialogue d'une page : chacune est notée (type, message, valeur proposée) et reçoit la réponse prévue, dans l'ordre
// (accepter, refuser, ou saisir un texte) ; une boîte imprévue est refusée et notée, ce qui fait échouer l'attendu.
type Reponse = 'accepter' | 'refuser' | { saisie: string };
function dialogues(page: Page) {
  const vus: Array<{ type: string; message: string; propose: string }> = [];
  const prevues: Reponse[] = [];
  page.on('dialog', (dialogue: Dialog) => {
    vus.push({ type: dialogue.type(), message: dialogue.message(), propose: dialogue.defaultValue() });
    const reponse = prevues.shift();
    if (reponse === 'accepter') void dialogue.accept();
    else if (reponse && reponse !== 'refuser') void dialogue.accept(reponse.saisie);
    else void dialogue.dismiss();
  });
  return {
    vus,
    prevoir: (...reponses: Reponse[]) => { vus.length = 0; prevues.length = 0; prevues.push(...reponses); },
  };
}

async function ouvrirUtilisateurs(page: Page) {
  await page.goto('/admin', { waitUntil: 'networkidle' });
  const liste = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/users' && r.request().method() === 'GET');
  await page.getByRole('button', { name: 'Utilisateurs', exact: true }).click();
  expect((await liste).ok()).toBeTruthy();
}

test.describe('Date de fin du contrat d’un commercial (lot (i), I-2a-1)', () => {
  test('administrateur : la désactivation d’un commercial qui a eu un plan demande la date de fin du contrat (annulée : rien n’est envoyé ; vide : refus du serveur affiché ; saisie : compte désactivé, « Fin du contrat : JJ-MM-AAAA ») ; super administrateur : date modifiée depuis la saisie préremplie, refus affichés tels quels, date effacée à la réactivation ; journal relu', async ({ request, session, connexion }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const secours = clientApi(request, session.token);
    const s = `${Date.now()}-${randomInt(1_000_000)}`;
    const { jour: j0 } = await secours<{ jour: string }>('get', '/plans-commerciaux');
    const admin = await secours<Compte>('post', '/users', { email: `test.fin.ad.${s}@iris.test`, name: `TEST Administrateur fin ${s}`, role: 'ADMIN' });
    const com = await secours<Compte>('post', '/users', { email: `test.fin.com.${s}@iris.test`, name: `TEST Commercial fin ${s}`, role: 'COMMERCIAL' });
    // Plan et attribution du jour, enregistrés avant le sous-lot (voir l'en-tête) : le compte « a eu un plan ».
    const plan = await secours<{ id: string; versions: Array<{ id: string }> }>('post', '/plans-commerciaux', {
      nom: `TEST Plan fin du contrat ${s}`,
      version: { dateEffet: fr(decaler(j0, 1)), baremeStandard: [{ plafond: null, taux: 3 }], baremeReduit: [], objectifCaMensuel: 0, primeObjectifCa: 0, objectifMargeMensuel: 0, primeObjectifMarge: 0, primeSuiviAdministratif: 0 },
    });
    await enReplica([
      ['UPDATE "VersionPlanCommercial" SET "dateEffet" = $2::date WHERE "id" = $1', [plan.versions[0].id, j0]],
      ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") SELECT gen_random_uuid(), $1, $2, $3::date, "createdById" FROM "PlanCommercial" WHERE "id" = $2', [com.id, plan.id, j0]],
    ]);
    const lireCompte = async () => (await secours<CompteLu[]>('get', '/users')).find((c) => c.id === com.id)!;
    const journal = async () => (await secours<{ entrees: Entree[] }>('get', `/journal-administration?cible=${com.id}`)).entrees.reverse();
    const sa = session.user as { id: string };

    // 1. Administrateur (cadrage v2 : la désactivation ne lui est jamais refusée ; il saisit la date).
    const pageAdmin = await connexion(admin);
    const boites = dialogues(pageAdmin);
    const envois: Array<{ chemin: string; corps: unknown }> = [];
    pageAdmin.on('request', (r) => { if (r.method() === 'PATCH' && new URL(r.url()).pathname.startsWith(`/api/users/${com.id}/`)) envois.push({ chemin: new URL(r.url()).pathname, corps: r.postDataJSON() }); });
    await ouvrirUtilisateurs(pageAdmin);
    const ligne = pageAdmin.locator('tr').filter({ hasText: com.email });
    // Case « Actif » : la seule case de la ligne sans libellé propre (administration-compte-actif.spec.ts).
    const caseActif = ligne.locator('input[type="checkbox"]:not([aria-label])');
    await expect(caseActif).toBeChecked();
    await expect(ligne.getByTestId('fin-contrat')).toHaveCount(0);

    // Saisie de la date annulée : rien n'est envoyé, la liste est relue, le compte reste actif.
    boites.prevoir('accepter', 'refuser');
    let relecture = pageAdmin.waitForResponse((r) => new URL(r.url()).pathname === '/api/users' && r.request().method() === 'GET');
    await caseActif.click();
    expect((await relecture).ok()).toBeTruthy();
    expect(boites.vus).toEqual([
      { type: 'confirm', message: CONFIRMATION(com.name), propose: '' },
      { type: 'prompt', message: QUESTION(com.name), propose: '' },
    ]);
    await expect(caseActif).toBeChecked();
    expect(envois, 'saisie annulée : aucun envoi').toEqual([]);
    expect(await lireCompte()).toMatchObject({ actif: true, dateFinContrat: null });

    // Saisie vide : envoyée sans date ; le serveur l'exige (le compte a eu un plan), son refus est affiché tel quel ; rien n'est
    // écrit.
    boites.prevoir('accepter', { saisie: '' }, 'accepter');
    let reponse = pageAdmin.waitForResponse((r) => new URL(r.url()).pathname === `/api/users/${com.id}/actif` && r.request().method() === 'PATCH');
    await caseActif.click();
    expect([(await reponse).status(), await (await reponse).json()]).toEqual([400, { error: REFUS_FIN_CONTRAT_REQUISE }]);
    await expect.poll(() => boites.vus.map((v) => `${v.type} : ${v.message}`)).toEqual([`confirm : ${CONFIRMATION(com.name)}`, `prompt : ${QUESTION(com.name)}`, `alert : ${REFUS_FIN_CONTRAT_REQUISE}`]);
    expect(envois).toEqual([{ chemin: `/api/users/${com.id}/actif`, corps: { actif: false } }]);
    await expect(caseActif).toBeChecked();
    expect(await lireCompte()).toMatchObject({ actif: true, dateFinContrat: null });
    expect((await journal()).map((e) => e.action), 'refus : rien de journalisé').toEqual(['CREATION']);

    // Date saisie (espaces de bord retirés) : compte désactivé, date posée, affichée en JJ-MM-AAAA ; l'administrateur n'a pas le
    // bouton de modification (super administrateur seul).
    envois.length = 0;
    boites.prevoir('accepter', { saisie: ' 31-01-2028 ' });
    reponse = pageAdmin.waitForResponse((r) => new URL(r.url()).pathname === `/api/users/${com.id}/actif` && r.request().method() === 'PATCH');
    await caseActif.click();
    expect((await reponse).status()).toBe(200);
    expect(envois).toEqual([{ chemin: `/api/users/${com.id}/actif`, corps: { actif: false, dateFinContrat: '31-01-2028' } }]);
    expect(boites.vus.map((v) => v.type)).toEqual(['confirm', 'prompt']);
    await expect(caseActif).not.toBeChecked();
    await expect(ligne.getByTestId('fin-contrat')).toHaveText('Fin du contrat : 31-01-2028');
    await expect(ligne.getByRole('button', { name: 'Modifier la fin du contrat' })).toHaveCount(0);
    expect(await lireCompte()).toMatchObject({ actif: false, dateFinContrat: '2028-01-31' });
    expect((await journal()).map((e) => [e.action, e.avant, e.apres, e.auteurId]).slice(1)).toEqual([
      ['DESACTIVATION', { actif: true, dateFinContrat: null }, { actif: false, dateFinContrat: '2028-01-31' }, admin.id],
    ]);

    // 2. Super administrateur (accès de secours) : seul à modifier la date, depuis la saisie préremplie.
    const pageSa = await connexion('SA');
    const boitesSa = dialogues(pageSa);
    await ouvrirUtilisateurs(pageSa);
    const ligneSa = pageSa.locator('tr').filter({ hasText: com.email });
    const modifier = ligneSa.getByRole('button', { name: 'Modifier la fin du contrat' });
    await expect(ligneSa.getByTestId('fin-contrat')).toHaveText('Fin du contrat : 31-01-2028');
    await expect(modifier).toBeVisible();

    // Nouvelle date : PATCH /users/:id/fin-contrat, date affichée relue, journalisée (action FIN_CONTRAT).
    boitesSa.prevoir({ saisie: '15-02-2028' });
    reponse = pageSa.waitForResponse((r) => new URL(r.url()).pathname === `/api/users/${com.id}/fin-contrat` && r.request().method() === 'PATCH');
    await modifier.click();
    expect([(await reponse).status(), (await reponse).request().postDataJSON()]).toEqual([200, { dateFinContrat: '15-02-2028' }]);
    expect(boitesSa.vus).toEqual([{ type: 'prompt', message: QUESTION(com.name), propose: '31-01-2028' }]);
    await expect(ligneSa.getByTestId('fin-contrat')).toHaveText('Fin du contrat : 15-02-2028');
    expect((await lireCompte()).dateFinContrat).toBe('2028-02-15');
    expect((await journal()).map((e) => [e.action, e.avant, e.apres, e.auteurId]).slice(2)).toEqual([
      ['FIN_CONTRAT', { dateFinContrat: '2028-01-31' }, { dateFinContrat: '2028-02-15' }, sa.id],
    ]);

    // Refus du serveur affichés tels quels, rien n'est écrit : date vide d'un compte qui a eu un plan, format inattendu.
    for (const [saisie, corps, refus] of [['', null, REFUS_FIN_CONTRAT_REQUISE], ['31/03/2028', '31/03/2028', REFUS_FIN_CONTRAT_FORMAT]] as const) {
      boitesSa.prevoir({ saisie }, 'accepter');
      reponse = pageSa.waitForResponse((r) => new URL(r.url()).pathname === `/api/users/${com.id}/fin-contrat` && r.request().method() === 'PATCH');
      await modifier.click();
      expect([(await reponse).status(), (await reponse).request().postDataJSON(), await (await reponse).json()], saisie).toEqual([400, { dateFinContrat: corps }, { error: refus }]);
      await expect.poll(() => boitesSa.vus.map((v) => `${v.type} : ${v.message}`), saisie).toEqual([`prompt : ${QUESTION(com.name)}`, `alert : ${refus}`]);
      expect(boitesSa.vus[0].propose, 'saisie préremplie de la date enregistrée').toBe('15-02-2028');
      await expect(ligneSa.getByTestId('fin-contrat')).toHaveText('Fin du contrat : 15-02-2028');
      expect((await lireCompte()).dateFinContrat, saisie).toBe('2028-02-15');
    }
    expect((await journal()).map((e) => e.action), 'refus : rien de journalisé').toEqual(['CREATION', 'DESACTIVATION', 'FIN_CONTRAT']);

    // Réactivation (sans confirmation ni saisie) : le compte redevient actif et commercial, la date est effacée et n'est plus
    // affichée ; l'effacement est journalisé avec l'activation.
    boitesSa.prevoir();
    reponse = pageSa.waitForResponse((r) => new URL(r.url()).pathname === `/api/users/${com.id}/actif` && r.request().method() === 'PATCH');
    await ligneSa.locator('input[type="checkbox"]:not([aria-label])').click();
    expect([(await reponse).status(), (await reponse).request().postDataJSON()]).toEqual([200, { actif: true }]);
    await expect(ligneSa.locator('input[type="checkbox"]:not([aria-label])')).toBeChecked();
    await expect(ligneSa.getByTestId('fin-contrat')).toHaveCount(0);
    await expect(ligneSa.getByRole('button', { name: 'Modifier la fin du contrat' })).toHaveCount(0);
    expect(boitesSa.vus, 'réactivation : aucune boîte de dialogue').toEqual([]);
    expect(await lireCompte()).toMatchObject({ actif: true, dateFinContrat: null });
    expect((await journal()).map((e) => [e.action, e.avant, e.apres]).slice(3)).toEqual([
      ['ACTIVATION', { actif: false, dateFinContrat: '2028-02-15' }, { actif: true, dateFinContrat: null }],
    ]);

    // 3. Journal à l'écran : l'entrée de la modification se lit en français, dates en JJ-MM-AAAA.
    await pageSa.getByRole('button', { name: 'Journal', exact: true }).click();
    const entree = pageSa.getByRole('table', { name: 'Entrées du journal' }).locator('tbody tr').filter({ hasText: com.email }).filter({ hasText: 'Date de fin du contrat' }).filter({ has: pageSa.locator('td:nth-child(4)', { hasText: /^Date de fin du contrat$/ }) });
    await expect(entree).toHaveCount(1);
    await expect(entree.locator('td').nth(5)).toHaveText('Date de fin du contrat : 31-01-2028');
    await expect(entree.locator('td').nth(6)).toHaveText('Date de fin du contrat : 15-02-2028');
  });
});
