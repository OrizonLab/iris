import type { APIRequestContext, Page, Request, Response } from '@playwright/test';
import { test, expect } from './fixtures';

// Lot 5 « Administration, référentiels, intervenants et paramétrage de la TVA », #656 N3 (cadrage du 30-11-2026, amendement C1 du
// contrôle de cohérence de mode 1, mot pour mot : « Reste : encodeURIComponent du taux au PUT (Comptabilite.tsx:58, saisie libre) et
// au DELETE (uniformité) ; E2E « 5,5/ » refusé (400 « Taux de TVA invalide. »), rien d'écrit »). Avant le lot, l'écran Plan comptable
// plaçait le taux saisi tel quel dans le chemin : « 5,5/ » devenait /api/comptabilite/tva/5,5/ et « 5,5?x » /api/comptabilite/tva/5,5?x,
// que le serveur lisait comme 5,5 : une règle TVA à 5,5 % s'écrivait (ou, si elle existait, un autre refus répondait). Encodé, le taux
// arrive au serveur tel que saisi, qui le refuse. Le refus des taux hors des quatre taux légaux est retiré du lot (C1) : un taux à la
// virgule hors de ces taux (6,4) s'enregistre comme avant, et sert de témoin que l'encodage ne casse pas la saisie française.
// La preuve porte sur la requête que le navigateur envoie (chemin encodé, sans requête de recherche), sur la réponse, sur l'écran et
// sur l'état du paramétrage relu par l'API : règles TVA (taux, compte, version) et journal des règles, inchangés pour un refus.

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
type RegleTva = { taux: number; compteId: string; updatedAt: string };
type Plan = { comptes: Array<{ id: string; code: string }>; reglesTva: RegleTva[] };

async function lirePlan(request: APIRequestContext, token: string): Promise<Plan> {
  const reponse = await request.get(`${api}/comptabilite`, { headers: { Authorization: `Bearer ${token}` } });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
  return reponse.json();
}

// Ce que l'enregistrement d'une règle TVA peut écrire : les règles par taux et le journal des règles, relus par l'API.
async function etatTva(request: APIRequestContext, token: string) {
  const plan = await lirePlan(request, token);
  const journal = await request.get(`${api}/comptabilite/regles/journal`, { headers: { Authorization: `Bearer ${token}` } });
  expect(journal.ok(), await journal.text()).toBeTruthy();
  return {
    regles: plan.reglesTva.map((r) => `${r.taux}|${r.compteId}|${r.updatedAt}`).sort(),
    journal: ((await journal.json()) as Array<{ id: string }>).map((e) => e.id).sort(),
  };
}

const formulaireTva = (page: Page) => page.locator('form').filter({ has: page.getByRole('heading', { name: 'TVA par taux' }) });
const requeteTva = (methode: string) => (r: Request) => r.method() === methode && r.url().includes('/api/comptabilite/tva/');
const reponseTva = (methode: string) => (r: Response) => r.request().method() === methode && r.url().includes('/api/comptabilite/tva/');

// Saisit une règle TVA dans le formulaire et l'enregistre ; rend la requête envoyée et sa réponse.
async function enregistrerTva(page: Page, taux: string, compteId: string, motif: string) {
  const formulaire = formulaireTva(page);
  await formulaire.getByRole('textbox', { name: 'Taux de TVA (%)' }).fill(taux);
  await formulaire.getByRole('combobox', { name: 'Compte TVA à associer' }).selectOption(compteId);
  await formulaire.getByRole('textbox', { name: /Motif de création TVA/ }).fill(motif);
  const requete = page.waitForRequest(requeteTva('PUT'));
  const reponse = page.waitForResponse(reponseTva('PUT'));
  await formulaire.getByRole('button', { name: 'Enregistrer' }).click();
  return { requete: await requete, reponse: await reponse };
}

test('Plan comptable, TVA par taux : un taux saisi avec un caractère de trop (« 5,5/ », « 5,5?x ») part encodé dans le chemin, est refusé par le serveur (400 « Taux de TVA invalide. ») et rien n’est écrit ; « 6,4 » saisi à la virgule s’enregistre, puis se retire', async ({ allerSurPageAdmin, request, session }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const compteTva = (await lirePlan(request, session.token)).comptes.find((c) => c.code === '445710');
  expect(compteTva, 'compte TVA de la préparation des parcours').toBeTruthy();
  // Une exécution interrompue a pu laisser la règle du témoin : elle est retirée avant le parcours.
  const restante = (await lirePlan(request, session.token)).reglesTva.find((r) => r.taux === 6.4);
  if (restante) {
    const retrait = await request.delete(`${api}/comptabilite/tva/6.4`, { headers, data: { confirmation: '6.4', expectedCompteId: restante.compteId, expectedUpdatedAt: restante.updatedAt, motif: 'Nettoyage du parcours #656 N3' } });
    expect(retrait.status(), await retrait.text()).toBe(204);
  }

  const page = await allerSurPageAdmin('/comptabilite');
  for (const [saisi, cheminAttendu] of [['5,5/', '/api/comptabilite/tva/5%2C5%2F'], ['5,5?x', '/api/comptabilite/tva/5%2C5%3Fx']]) {
    const avant = await etatTva(request, session.token);
    const { requete, reponse } = await enregistrerTva(page, saisi, compteTva!.id, 'Saisie avec un caractère de trop');
    const url = new URL(requete.url());
    expect(url.pathname, `« ${saisi} » encodé dans le chemin`).toBe(cheminAttendu);
    expect(url.search, `« ${saisi} » : aucune requête de recherche`).toBe('');
    expect(reponse.status(), `« ${saisi} »`).toBe(400);
    expect(await reponse.json()).toEqual({ error: 'Taux de TVA invalide.' });
    await expect(page.getByText('Taux de TVA invalide.', { exact: true })).toBeVisible();
    await expect(page.getByText(/enregistrée\.$/)).toHaveCount(0);
    expect(await etatTva(request, session.token), `« ${saisi} » : ni règle ni journal écrits`).toEqual(avant);
  }

  // Témoin : un taux à la virgule, encodé (6%2C4), est lu comme 6,4 % et s'enregistre.
  const { requete, reponse } = await enregistrerTva(page, '6,4', compteTva!.id, 'Création du taux témoin #656 N3');
  expect(new URL(requete.url()).pathname).toBe('/api/comptabilite/tva/6%2C4');
  expect(reponse.status(), await reponse.text()).toBe(200);
  await expect(page.getByText(/^TVA 6,4\s?%\s?enregistrée\.$/)).toBeVisible();
  const ligne = page.getByRole('row', { name: /6,4 %/ });
  await expect(ligne).toContainText('445710');
  expect((await lirePlan(request, session.token)).reglesTva.find((r) => r.taux === 6.4)?.compteId).toBe(compteTva!.id);

  // Retrait par l'écran : le DELETE porte le taux encodé (6.4, inchangé par l'encodage) et aboutit.
  await ligne.getByRole('button', { name: 'Retirer' }).click();
  const dialogue = page.getByRole('dialog', { name: 'Retirer la règle TVA' });
  await dialogue.getByLabel('Confirmer le taux exact').fill('6,4');
  await dialogue.getByRole('textbox', { name: /Motif du retrait/ }).fill('Retrait du taux témoin #656 N3');
  const suppression = page.waitForRequest(requeteTva('DELETE'));
  const finSuppression = page.waitForResponse(reponseTva('DELETE'));
  await dialogue.getByRole('button', { name: 'Confirmer le retrait' }).click();
  expect(new URL((await suppression).url()).pathname).toBe('/api/comptabilite/tva/6.4');
  expect((await finSuppression).status()).toBe(204);
  await expect(ligne).toHaveCount(0);
  expect((await lirePlan(request, session.token)).reglesTva.some((r) => r.taux === 6.4)).toBe(false);
});
