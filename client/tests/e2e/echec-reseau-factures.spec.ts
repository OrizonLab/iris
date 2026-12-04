import { readFile } from 'node:fs/promises';
import type { Locator, Page, Route } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot 6 du tri des issues du 30-11-2026, « écrans, échec réseau, réponses non JSON, téléchargements » :
// - #258, point 1 (cadrage, périmètre 4, et amendement N10) : la liste des factures affichait les messages bruts du
//   navigateur. Une coupure réseau y affiche « Impossible de joindre le serveur. », et une réponse de passerelle en page HTML
//   « Réponse du serveur illisible : réessayez. » (choix par défaut, à confirmer), et non « Failed to fetch » ni
//   « Unexpected token '<' » ;
// - #307 (périmètre 6) : l'export comptable passe par telechargerFichier, sous try/catch (la coupure n'y était pas
//   capturée) ; son refus non JSON affiche « Export impossible. » (C2) ; le contenu du fichier téléchargé est lu (N10).

const passerelleHtml = (route: Route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<html><head><title>502 Bad Gateway</title></head><body><h1>502 Bad Gateway</h1></body></html>' });
const listeFactures = (url: URL) => url.pathname === '/api/factures' && url.searchParams.has('page');

async function attendreListe(page: Page) {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
}

test('liste des factures : une coupure réseau affiche « Impossible de joindre le serveur. », une passerelle en page HTML « Réponse du serveur illisible : réessayez. », puis Actualiser recharge la liste', async ({ allerSurPageAdmin, page }) => {
  // 1. Coupure dès le chargement de l'écran.
  await page.route(listeFactures, (route) => route.abort('failed'));
  await allerSurPageAdmin('/factures');
  await expect(page.getByText('Impossible de joindre le serveur.', { exact: true })).toBeVisible();
  await expect(page.getByText('Factures indisponibles. Réessayez avec Actualiser.')).toBeVisible();
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  await page.unroute(listeFactures);

  // 2. Passerelle qui répond une page HTML (502) : la réponse est arrivée, le serveur n'est pas dit injoignable.
  await page.route(listeFactures, passerelleHtml);
  await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
  await expect(page.getByText('Réponse du serveur illisible : réessayez.', { exact: true })).toBeVisible();
  await expect(page.getByText('Impossible de joindre le serveur.', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Unexpected token|is not valid JSON/)).toHaveCount(0);
  await expect(page.getByText('Factures indisponibles. Réessayez avec Actualiser.')).toBeVisible();
  await page.unroute(listeFactures);

  // 3. Réseau rétabli : la liste se charge et le message s'efface.
  await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
  await attendreListe(page);
  await expect(page.getByText('Réponse du serveur illisible : réessayez.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Factures indisponibles. Réessayez avec Actualiser.')).toHaveCount(0);
});

test('export comptable : une coupure réseau affiche « Impossible de joindre le serveur. », un refus non JSON « Export impossible. », sans fichier ; le fichier exporté ensuite porte les écritures de la facture émise', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  await horsDuPassageDeMinuit();
  const headers = { Authorization: `Bearer ${session.token}` };
  const client = await creerClient('lot6 export comptable');
  const jour = dateDuJour();
  const brouillon = await request.post(`${api}/factures`, { headers, data: { clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: 'Lot 6, export comptable', dateEmission: jour, dateEcheance: jour, lignes: [{ designation: 'Contrôle exporté', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] } });
  expect(brouillon.ok(), await brouillon.text()).toBeTruthy();
  const emission = await request.post(`${api}/factures/${(await brouillon.json()).id}/emettre`, { headers });
  expect(emission.ok(), await emission.text()).toBeTruthy();
  const facture = await emission.json() as { numero: string; totalTtc: number };
  expect(facture.totalTtc).toBe(120);

  const page = await allerSurPageAdmin('/factures');
  await attendreListe(page);
  const fichiers: string[] = [];
  page.on('download', (fichier) => { fichiers.push(fichier.suggestedFilename()); });
  const bouton = page.getByRole('button', { name: /Export comptable/ });
  const chemin = '**/api/factures/export-comptable.csv';

  // 1. Coupure : message français (avant le lot, la promesse rejetée n'affichait rien).
  await page.route(chemin, (route) => route.abort('failed'));
  await bouton.click();
  await expect(page.getByRole('alert')).toHaveText('Impossible de joindre le serveur.');
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  expect(fichiers).toEqual([]);
  await page.unroute(chemin);

  // 2. Refus de passerelle au corps texte : message par défaut de l'export (avant le lot, la lecture sans garde levait).
  await page.route(chemin, (route) => route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' }));
  await bouton.click();
  await expect(page.getByRole('alert')).toHaveText('Export impossible.');
  expect(fichiers).toEqual([]);
  await page.unroute(chemin);

  // 3. Réseau rétabli : le fichier est lu. En-tête du journal des ventes, BOM pour le tableur, et les écritures de la
  //    facture émise, équilibrées (débit = crédit = 120.00, son total TTC), à sa date d'émission.
  const telechargement = page.waitForEvent('download');
  await bouton.click();
  const fichier = await telechargement;
  expect(fichier.suggestedFilename()).toBe('export-ventes.csv');
  const contenu = await readFile(await fichier.path() as string, 'utf8');
  expect(contenu.startsWith('﻿JournalCode;EcritureDate;PieceRef;CompteNum;CompteLib;Libelle;Debit;Credit\n')).toBe(true);
  const lignes = contenu.split('\n').filter((ligne) => ligne.includes(`"${facture.numero}"`));
  expect(lignes.length, `écritures de la facture ${facture.numero}`).toBeGreaterThanOrEqual(2);
  const champs = lignes.map((ligne) => ligne.split(';').map((champ) => champ.replace(/^"|"$/g, '')));
  const [j, m, a] = jour.split('-');
  for (const ligne of champs) {
    expect(ligne[1]).toBe(`${a}${m}${j}`);
    expect(ligne[5]).toBe(`Facture ${facture.numero} — ${client.raisonSociale}`);
  }
  const somme = (index: number) => champs.reduce((total, ligne) => total + Math.round(Number(ligne[index]) * 100), 0) / 100;
  expect([somme(6), somme(7)]).toEqual([120, 120]);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

// #733 T3 (T1 du contrôle de cohérence de #732 ; #258, point 2 ; lot « Tests instables et tests de suivi », amendement N9) :
// une réponse 201 à la création d'un avoir partiel qui ne porte pas de numéro affiche « Avoir créé et émis. », avec un seul
// espace (Factures.tsx), et non « Avoir  créé et émis. » ni « Avoir undefined créé et émis. ». Deux formes : 201 en JSON
// sans `numero`, et 201 au corps non JSON (lu `{}`). Le serveur crée réellement l'avoir (route.fetch) : seule la réponse
// rendue à l'écran est modifiée. Le texte est comparé par `textContent`, sans la normalisation des espaces de Playwright.
// Mutants tués : `Avoir ${data.numero ?? ''} créé et émis.` (deux espaces) et `Avoir ${data.numero} créé et émis.`.
// Aucun montant n'est vérifié ici : l'avoir de 10,00 € HT n'est que le support du message.

// La ligne d'une pièce, cherchée de page en page (la base E2E est partagée et conservée ; modèle : avoir-non-nul).
async function ligneDe(page: Page, raisonSociale: string, texte: string): Promise<Locator> {
  await attendreListe(page);
  while (await page.getByRole('button', { name: 'Page précédente' }).isEnabled()) {
    await page.getByRole('button', { name: 'Page précédente' }).click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  const ligne = page.locator('tbody tr', { hasText: raisonSociale }).filter({ hasText: texte }).filter({ hasNotText: 'Origine :' });
  const presente = async () => {
    try { await expect(ligne.first()).toBeVisible({ timeout: 3_000 }); return true; } catch { return false; }
  };
  while (!(await presente())) {
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    expect(await suivante.isEnabled(), `pièce ${texte} de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  return ligne;
}

type Piece = { id: string; numero: string | null; type: string; statut: string; factureOrigine?: { id: string; numero: string | null } | null };

for (const { forme, rendre } of [
  {
    forme: 'JSON sans numéro',
    rendre: async (route: Route, reponse: Awaited<ReturnType<Route['fetch']>>) => {
      const { numero: _numero, ...sansNumero } = await reponse.json() as Record<string, unknown>;
      await route.fulfill({ response: reponse, status: 201, json: sansNumero });
    },
  },
  {
    forme: 'corps non JSON',
    rendre: (route: Route, reponse: Awaited<ReturnType<Route['fetch']>>) => route.fulfill({ response: reponse, status: 201, contentType: 'text/html', body: '<!doctype html><html><body>Créé</body></html>' }),
  },
]) test(`avoir partiel : une réponse 201 sans numéro (${forme}) affiche « Avoir créé et émis. », avec un seul espace ; l’avoir créé par le serveur apparaît à la relecture`, async ({ allerSurPageAdmin, creerClient, request, session }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const headers = { Authorization: `Bearer ${session.token}` };
  const client = await creerClient(`avoir sans numero ${forme}`);
  const jour = dateDuJour();
  const brouillon = await request.post(`${api}/factures`, { headers, data: { clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `Avoir sans numéro, ${forme}`, dateEmission: jour, dateEcheance: jour, lignes: [{ designation: 'Contrôle annuel', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] } });
  expect(brouillon.ok(), await brouillon.text()).toBeTruthy();
  const emission = await request.post(`${api}/factures/${(await brouillon.json()).id}/emettre`, { headers });
  expect(emission.ok(), await emission.text()).toBeTruthy();
  const facture = await emission.json() as Piece;

  const page = await allerSurPageAdmin('/factures');
  const ligne = await ligneDe(page, client.raisonSociale, facture.numero!);
  await ligne.getByRole('button', { name: 'Créer un avoir partiel', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Nouvel avoir partiel' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Désignation ligne avoir 1' }).fill('Geste commercial');
  await page.getByRole('combobox', { name: 'Nature ligne avoir 1' }).selectOption('PRESTATION');
  await page.getByRole('textbox', { name: 'Quantité ligne avoir 1' }).fill('1');
  await page.getByRole('textbox', { name: 'Prix unitaire HT ligne avoir 1' }).fill('10');
  await page.getByRole('textbox', { name: 'TVA ligne avoir 1' }).fill('20');

  // Le serveur crée l'avoir (201, avec son numéro) ; l'écran reçoit la réponse modifiée.
  const statutsServeur: number[] = [];
  const chemin = `**/api/factures/${facture.id}/avoirs`;
  await page.route(chemin, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const reponse = await route.fetch();
    statutsServeur.push(reponse.status());
    await rendre(route, reponse);
  });
  await page.getByRole('button', { name: 'Créer l’avoir partiel', exact: true }).click();
  const succes = page.getByText(/créé et émis\.$/);
  await expect(succes).toBeVisible();
  expect(await succes.evaluate((element) => element.textContent), 'message exact, un seul espace').toBe('Avoir créé et émis.');
  expect(statutsServeur).toEqual([201]);
  await page.unroute(chemin);
  await expect(page.getByRole('heading', { name: 'Nouvel avoir partiel' })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);

  // L'avoir a bien été créé et émis par le serveur, une seule fois, et la liste relue le montre sous son numéro.
  const avoirs = (await (await request.get(`${api}/factures`, { headers })).json() as Piece[]).filter((p) => p.factureOrigine?.id === facture.id);
  expect(avoirs.map((a) => [a.type, a.statut])).toEqual([['AVOIR', 'EMISE']]);
  expect(avoirs[0].numero).toBeTruthy();
  await expect(page.locator('tbody tr', { hasText: `Origine : ${facture.numero}` }).filter({ hasText: avoirs[0].numero! })).toHaveCount(1);
});
