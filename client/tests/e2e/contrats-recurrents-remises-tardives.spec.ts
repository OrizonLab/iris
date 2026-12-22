import { randomInt } from 'node:crypto';
import type { Locator } from '@playwright/test';
import { test, expect } from './fixtures';

// Audit des montants de #790 (R1) : la remise pour paiement d'avance re-proposée au changement de périodicité vient des taux de
// la société, lus par GET /api/contrats-recurrents/remises à l'ouverture du formulaire. Si cette lecture arrive après le changement
// de périodicité, la remise doit encore être proposée à son arrivée, à la modification comme à la création (règle des montants de
// Nelson du 05-12-2026, « Ils préremplissent le contrat à sa création » ; même lecture que le formulaire : remise re-proposée quand la périodicité change), tant que
// l'utilisateur ne l'a pas saisie. La lecture des taux est retardée dans le navigateur (page.route) pour rendre la course
// déterministe. Écarte : un champ resté vide alors que l'aide dit la remise « proposée depuis les réglages de la société »
// (enregistré tel quel, le contrat passerait sans remise), et une remise saisie écrasée par l'arrivée tardive des taux.
// Ajout du rédacteur des tests : juste après le changement de périodicité, le champ est vide, ce qui prouve que les taux ne sont
// pas encore arrivés (sinon ils y seraient déjà, 5 % ou 3 %) et que chaque partie joue bien la course qu'elle décrit.

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const REMISES_VIDES = { tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null };
const champRemise = (portee: Locator) => portee.getByRole('textbox', { name: /^Remise pour paiement d’avance \(%\)/ });

test('modification d’un abonnement remisable : les taux de la société arrivés après le changement de périodicité préremplissent encore la remise, sans écraser une remise saisie', async ({ connexion, request, session, creerClient }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async (methode: 'post' | 'put', path: string, data?: object) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json();
  };
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  await envoyer('put', '/parametres', { tauxRemiseTrimestrielle: '3', tauxRemiseSemestrielle: '5', tauxRemiseAnnuelle: '10' });
  try {
    const client = await creerClient(`remises tardives ${suffixe}`, false);
    const contrat = await envoyer('post', '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Remises tardives ${suffixe}`, dateDebut: '01-01-2099', periodiciteFacturationMois: '12',
      terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: '10', preavisMois: 1, regimeConsommateur: false,
    }) as { id: string };
    const page = await connexion('SA');
    // Lecture des taux de la société retardée de 3 s : elle arrive après le changement de périodicité.
    await page.route('**/api/contrats-recurrents/remises', async (route) => {
      await new Promise((r) => setTimeout(r, 3000));
      await route.continue();
    });
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const edition = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
    await expect(champRemise(edition)).toHaveValue('10');
    const arrivee = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents/remises');
    await edition.getByRole('combobox', { name: 'Périodicité de facturation', exact: true }).selectOption({ label: 'Semestrielle' });
    await expect(champRemise(edition), 'taux de la société pas encore arrivés').toHaveValue('');
    await arrivee;
    // Les taux arrivés, la remise semestrielle de la société est proposée.
    await expect(champRemise(edition)).toHaveValue('5', { timeout: 5000 });

    // Une remise saisie avant l'arrivée des taux n'est pas écrasée.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const edition2 = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
    const arrivee2 = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents/remises');
    await edition2.getByRole('combobox', { name: 'Périodicité de facturation', exact: true }).selectOption({ label: 'Trimestrielle' });
    await expect(champRemise(edition2), 'taux de la société pas encore arrivés').toHaveValue('');
    await champRemise(edition2).fill('2,5');
    await arrivee2;
    await page.waitForTimeout(500);
    await expect(champRemise(edition2)).toHaveValue('2,5');
  } finally {
    await envoyer('put', '/parametres', REMISES_VIDES);
  }
});
