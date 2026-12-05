import type { APIRequestContext, Page, Request, Response } from '@playwright/test';
import { test, expect } from './fixtures';

// Lot 5 « Administration, référentiels, intervenants et paramétrage de la TVA », #656 N3 (cadrage du 30-11-2026, amendement C1 du
// contrôle de cohérence de mode 1, mot pour mot : « Reste : encodeURIComponent du taux au PUT (Comptabilite.tsx:58, saisie libre) et
// au DELETE (uniformité) ; E2E « 5,5/ » refusé (400 « Taux de TVA invalide. »), rien d'écrit »). Avant le lot, l'écran Plan comptable
// plaçait le taux saisi tel quel dans le chemin : « 5,5/ » devenait /api/comptabilite/tva/5,5/ et « 5,5?x » /api/comptabilite/tva/5,5?x,
// que le serveur lisait comme 5,5 : une règle TVA à 5,5 % s'écrivait (ou, si elle existait, un autre refus répondait). Encodé, le taux
// arrive au serveur tel que saisi, qui le refuse. Témoin que l'encodage ne casse pas la saisie française : « 5,5 », saisi à la virgule,
// part encodé (5%2C5), est lu 5,5 % et s'enregistre. Depuis le lot « TVA aux taux réels » (#656, réponse de Nelson du 04-12-2026,
// option A ; amendements C1 et T2 de son contrôle de cohérence), le témoin n'est plus 6,4 %, refusé : la règle à 5,5 % est retirée au
// début et à la fin du parcours (aucune règle à 5,5 % ne reste entre deux parcours). Le refus de 6,4 % à l'écran est éprouvé par
// comptabilite-tva-taux-reels.spec.ts.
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

// Aucune règle à 5,5 % entre deux parcours : elle est retirée par l'API si elle existe (retrait toujours permis).
async function retirerRegleTva55(request: APIRequestContext, token: string) {
  const restante = (await lirePlan(request, token)).reglesTva.find((r) => r.taux === 5.5);
  if (!restante) return;
  const retrait = await request.delete(`${api}/comptabilite/tva/5.5`, { headers: { Authorization: `Bearer ${token}` }, data: { confirmation: '5.5', expectedCompteId: restante.compteId, expectedUpdatedAt: restante.updatedAt, motif: 'Nettoyage du parcours #656 N3' } });
  expect(retrait.status(), await retrait.text()).toBe(204);
}

test('Plan comptable, TVA par taux : un taux saisi avec un caractère de trop (« 5,5/ », « 5,5?x ») part encodé dans le chemin, est refusé par le serveur (400 « Taux de TVA invalide. ») et rien n’est écrit ; « 5,5 » saisi à la virgule part encodé, s’enregistre à 5,5 %, puis se retire', async ({ allerSurPageAdmin, request, session }) => {
  const compteTva = (await lirePlan(request, session.token)).comptes.find((c) => c.code === '445710');
  expect(compteTva, 'compte TVA de la préparation des parcours').toBeTruthy();
  await retirerRegleTva55(request, session.token);
  try {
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

    // Témoin : un taux à la virgule, encodé (5%2C5), est lu comme 5,5 % et s'enregistre.
    const { requete, reponse } = await enregistrerTva(page, '5,5', compteTva!.id, 'Création du taux témoin #656 N3');
    expect(new URL(requete.url()).pathname).toBe('/api/comptabilite/tva/5%2C5');
    expect(reponse.status(), await reponse.text()).toBe(200);
    await expect(page.getByText(/^TVA 5,5\s?%\s?enregistrée\.$/)).toBeVisible();
    const ligne = page.getByRole('row', { name: /^5,5 %/ });
    await expect(ligne).toContainText('445710');
    expect((await lirePlan(request, session.token)).reglesTva.find((r) => r.taux === 5.5)?.compteId).toBe(compteTva!.id);

    // Retrait par l'écran : le DELETE porte le taux encodé (5.5, inchangé par l'encodage) et aboutit.
    await ligne.getByRole('button', { name: 'Retirer' }).click();
    const dialogue = page.getByRole('dialog', { name: 'Retirer la règle TVA' });
    await dialogue.getByLabel('Confirmer le taux exact').fill('5,5');
    await dialogue.getByRole('textbox', { name: /Motif du retrait/ }).fill('Retrait du taux témoin #656 N3');
    const suppression = page.waitForRequest(requeteTva('DELETE'));
    const finSuppression = page.waitForResponse(reponseTva('DELETE'));
    await dialogue.getByRole('button', { name: 'Confirmer le retrait' }).click();
    expect(new URL((await suppression).url()).pathname).toBe('/api/comptabilite/tva/5.5');
    expect((await finSuppression).status()).toBe(204);
    await expect(ligne).toHaveCount(0);
    expect((await lirePlan(request, session.token)).reglesTva.some((r) => r.taux === 5.5)).toBe(false);
  } finally {
    await retirerRegleTva55(request, session.token);
  }
});
