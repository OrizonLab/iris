import { readFile } from 'node:fs/promises';
import type { Page, Route } from '@playwright/test';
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
