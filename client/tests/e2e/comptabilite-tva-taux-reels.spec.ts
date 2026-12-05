import type { APIRequestContext, Page, Request, Response } from '@playwright/test';
import { test, expect } from './fixtures';

// Lot « TVA aux taux réels » (#656). Réponse de Nelson du 04-12-2026, 05:33:43 UTC, mot pour mot : « #656 : oui, il ne fait se fier
// qu'au TVA qui existe reellement. » (lecture retenue, option A : refus de la création et du changement de compte d'une règle de TVA du
// plan comptable à un taux autre que 0, 5,5, 10 ou 20 %). Cadrage du lot, amendements du contrôle de cohérence compris :
// - écran Plan comptable, champ libre gardé : le refus du serveur (400 « Taux de TVA non accepté : 0 %, 5,5 %, 10 % ou 20 %. »)
//   s'affiche tel quel, et rien n'est écrit (T1 : « E2E « 6,4 » refusé à l'écran, rien d'écrit ») ;
// - N5 du contrôle de #739 : la règle courante est cherchée par la valeur du taux, et non par son texte ; « 5,50 » face à une règle à
//   5,5 % est un remappage (T1 : « « Motif du remappage TVA », version envoyée, 200 »), et non une création, que le serveur refusait
//   en 400 « Version de la règle TVA requise. ».
// T2 : aucune règle à 5,5 % ne reste entre deux parcours (retirée au début et à la fin) ; les règles à 10 et 20 % sont remises par la
// fixture `session`. Les lignes sont cherchées par une expression ancrée et les règles ne sont jamais comptées : une base locale
// conservée peut garder des règles d'avant le lot (7,7, 8,9, 6,4 %). La preuve porte sur la requête envoyée par le navigateur (chemin
// encodé, corps), sur la réponse, sur l'écran, et sur le paramétrage relu par l'API (règles TVA et journal des règles).

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const REFUS = 'Taux de TVA non accepté : 0 %, 5,5 %, 10 % ou 20 %.';
type RegleTva = { taux: number; compteId: string; updatedAt: string };
type Plan = { comptes: Array<{ id: string; code: string }>; reglesTva: RegleTva[] };
type Trace = { id: string; type: string; cible: string; action: string; avant: string | null; apres: string | null; motif: string };

async function lirePlan(request: APIRequestContext, token: string): Promise<Plan> {
  const reponse = await request.get(`${api}/comptabilite`, { headers: { Authorization: `Bearer ${token}` } });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
  return reponse.json();
}

async function lireJournal(request: APIRequestContext, token: string): Promise<Trace[]> {
  const reponse = await request.get(`${api}/comptabilite/regles/journal`, { headers: { Authorization: `Bearer ${token}` } });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
  return reponse.json();
}

// Ce que l'enregistrement d'une règle TVA peut écrire : les règles par taux (taux, compte, version) et le journal des règles.
async function etatTva(request: APIRequestContext, token: string) {
  return {
    regles: (await lirePlan(request, token)).reglesTva.map((r) => `${r.taux}|${r.compteId}|${r.updatedAt}`).sort(),
    journal: (await lireJournal(request, token)).map((e) => e.id).sort(),
  };
}

// Retire par l'API la règle à ce taux, si elle existe (le retrait reste permis, même pour un taux hors des quatre taux légaux).
async function retirerRegle(request: APIRequestContext, token: string, taux: number) {
  const restante = (await lirePlan(request, token)).reglesTva.find((r) => r.taux === taux);
  if (!restante) return;
  const retrait = await request.delete(`${api}/comptabilite/tva/${taux}`, { headers: { Authorization: `Bearer ${token}` }, data: { confirmation: String(taux), expectedCompteId: restante.compteId, expectedUpdatedAt: restante.updatedAt, motif: 'Nettoyage du parcours TVA aux taux réels #656' } });
  expect(retrait.status(), await retrait.text()).toBe(204);
}

const formulaireTva = (page: Page) => page.locator('form').filter({ has: page.getByRole('heading', { name: 'TVA par taux' }) });
const estPutTva = (r: Request) => r.method() === 'PUT' && r.url().includes('/api/comptabilite/tva/');
const estReponsePutTva = (r: Response) => r.request().method() === 'PUT' && r.url().includes('/api/comptabilite/tva/');

test('Plan comptable, TVA par taux : « 6,4 », hors des quatre taux légaux, part encodé et est refusé par le serveur (400 « Taux de TVA non accepté : 0 %, 5,5 %, 10 % ou 20 %. »), message affiché tel quel ; rien n’est écrit, aucune ligne à 6,4 %, la saisie reste à corriger', async ({ allerSurPageAdmin, request, session }) => {
  const compteTva = (await lirePlan(request, session.token)).comptes.find((c) => c.code === '445710');
  expect(compteTva, 'compte TVA de la préparation des parcours').toBeTruthy();
  // Une base locale d'avant le lot peut garder une règle à 6,4 % : elle est retirée, sinon la saisie serait un remappage.
  await retirerRegle(request, session.token, 6.4);
  const page = await allerSurPageAdmin('/comptabilite');
  const formulaire = formulaireTva(page);
  const avant = await etatTva(request, session.token);
  await formulaire.getByRole('textbox', { name: 'Taux de TVA (%)' }).fill('6,4');
  await formulaire.getByRole('combobox', { name: 'Compte TVA à associer' }).selectOption(compteTva!.id);
  await formulaire.getByRole('textbox', { name: /Motif de création TVA/ }).fill('Création refusée à 6,4 % #656');
  const requete = page.waitForRequest(estPutTva);
  const reponse = page.waitForResponse(estReponsePutTva);
  await formulaire.getByRole('button', { name: 'Enregistrer' }).click();
  expect(new URL((await requete).url()).pathname, '« 6,4 » encodé dans le chemin').toBe('/api/comptabilite/tva/6%2C4');
  expect((await reponse).status()).toBe(400);
  expect(await (await reponse).json()).toEqual({ error: REFUS });
  await expect(page.getByText(REFUS, { exact: true })).toBeVisible();
  await expect(page.getByText(/enregistrée\.$/)).toHaveCount(0);
  await expect(page.getByRole('row', { name: /^6,4 %/ })).toHaveCount(0);
  await expect(formulaire.getByRole('textbox', { name: 'Taux de TVA (%)' })).toHaveValue('6,4');
  expect(await etatTva(request, session.token), 'ni règle ni journal écrits').toEqual(avant);
});

test('Plan comptable, TVA par taux : « 5,50 » saisi face à une règle à 5,5 % est reconnu par sa valeur (libellé « Motif du remappage TVA »), la version de la règle part avec le remappage, qui aboutit (200) ; une seule ligne à 5,5 %, au nouveau compte, et une trace « REMAPPAGE » ; « 5.50 » vers le même compte répond « Règle inchangée. » sans appel au serveur', async ({ allerSurPageAdmin, request, session }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const code = `445${String(Date.now()).slice(-9)}`;
  const cree = await request.post(`${api}/comptabilite/comptes`, { headers, data: { code, libelle: 'TVA 5,5 avant remappage', nature: 'TVA' } });
  expect(cree.status(), await cree.text()).toBe(201);
  const ancienId = (await cree.json() as { id: string }).id;
  const compteTva = (await lirePlan(request, session.token)).comptes.find((c) => c.code === '445710');
  expect(compteTva, 'compte TVA de la préparation des parcours').toBeTruthy();
  await retirerRegle(request, session.token, 5.5);
  try {
    const creation = await request.put(`${api}/comptabilite/tva/5.5`, { headers, data: { compteId: ancienId, motif: 'Règle à 5,5 % du parcours #656' } });
    expect(creation.status(), await creation.text()).toBe(200);
    const regle = (await lirePlan(request, session.token)).reglesTva.find((r) => r.taux === 5.5)!;
    expect(regle.compteId).toBe(ancienId);
    const page = await allerSurPageAdmin('/comptabilite');
    const formulaire = formulaireTva(page);
    const ligne = page.getByRole('row', { name: /^5,5 %/ });
    await expect(ligne).toContainText(`${code} — TVA 5,5 avant remappage`);

    await formulaire.getByRole('textbox', { name: 'Taux de TVA (%)' }).fill('5,50');
    // Reconnue par sa valeur : le formulaire annonce un remappage, et non une création.
    await expect(formulaire.getByRole('textbox', { name: /Motif du remappage TVA/ })).toBeVisible();
    await expect(formulaire.getByText(/Motif de création TVA/)).toHaveCount(0);
    await formulaire.getByRole('combobox', { name: 'Compte TVA à associer' }).selectOption(compteTva!.id);
    await formulaire.getByRole('textbox', { name: /Motif du remappage TVA/ }).fill('Remappage saisi à 5,50 #656');
    const tracesAvant = (await lireJournal(request, session.token)).map((e) => e.id);
    const requete = page.waitForRequest(estPutTva);
    const reponse = page.waitForResponse(estReponsePutTva);
    await formulaire.getByRole('button', { name: 'Enregistrer' }).click();
    const envoyee = await requete;
    expect(new URL(envoyee.url()).pathname, '« 5,50 » encodé dans le chemin').toBe('/api/comptabilite/tva/5%2C50');
    expect(envoyee.postDataJSON(), 'version de la règle envoyée').toEqual({ compteId: compteTva!.id, motif: 'Remappage saisi à 5,50 #656', expectedCompteId: ancienId, expectedUpdatedAt: regle.updatedAt });
    expect((await reponse).status(), await (await reponse).text()).toBe(200);
    await expect(page.getByText(/^TVA 5,5\s?%\s?enregistrée\.$/)).toBeVisible();
    await expect(ligne).toHaveCount(1);
    await expect(ligne).toContainText('445710 — TVA collectée E2E');
    expect((await lirePlan(request, session.token)).reglesTva.filter((r) => r.taux === 5.5).map((r) => r.compteId)).toEqual([compteTva!.id]);
    const nouvelles = (await lireJournal(request, session.token)).filter((e) => !tracesAvant.includes(e.id));
    expect(nouvelles.map((e) => [e.type, e.cible, e.action, e.avant, e.apres, e.motif])).toEqual([['TVA', '5.5', 'REMAPPAGE', ancienId, compteTva!.id, 'Remappage saisi à 5,50 #656']]);

    // « 5.50 » vers le compte déjà associé : la règle courante, trouvée par sa valeur, rend « Règle inchangée. » sans appel.
    let appels = 0;
    page.on('request', (r) => { if (estPutTva(r)) appels += 1; });
    const avant = await etatTva(request, session.token);
    await formulaire.getByRole('textbox', { name: 'Taux de TVA (%)' }).fill('5.50');
    await formulaire.getByRole('combobox', { name: 'Compte TVA à associer' }).selectOption(compteTva!.id);
    await formulaire.getByRole('textbox', { name: /Motif du remappage TVA/ }).fill('Remappage sans changement #656');
    await formulaire.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Règle inchangée.', { exact: true })).toBeVisible();
    expect(appels, 'aucune requête PUT envoyée').toBe(0);
    expect(await etatTva(request, session.token), 'ni règle ni journal écrits').toEqual(avant);
  } finally {
    await retirerRegle(request, session.token, 5.5);
  }
});
