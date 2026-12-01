import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Download, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

// Lot 6 du tri des issues du 30-11-2026, « écrans, échec réseau, réponses non JSON, téléchargements » :
// - #399 (cadrage, périmètre 5) : une coupure réseau sur un bouton PDF ou sur la préparation d'un envoi affichait
//   « Failed to fetch », le texte anglais du navigateur ; elle affiche « Impossible de joindre le serveur. » (message déjà en
//   place, choix par défaut, à confirmer), et rien n'est enregistré ;
// - #307 (périmètre 6, amendement N10) : l'URL du fichier n'est plus révoquée aussitôt après le clic ; chaque parcours lit le
//   contenu du fichier téléchargé, et pas seulement son nom (commentaire de #307) : le PDF d'un devis, d'une facture depuis
//   l'écran Factures, et d'une facture depuis la fiche du chantier, qui passe désormais par telechargerPdf ;
// - C2 : un refus au corps non JSON sur un PDF affiche « Document indisponible. », le message par défaut de telechargerPdf.
// Chaque coupure est jouée par le navigateur (route.abort('failed')) : la requête n'atteint pas le serveur.

type Piece = { id: string; numero: string };

// Le fichier téléchargé : son nom, puis ses octets (en-tête PDF et titre du document qu'il porte).
async function pdfLu(fichier: Download, nomAttendu: string, titre: string) {
  expect(fichier.suggestedFilename()).toBe(nomAttendu);
  const octets = await readFile(await fichier.path() as string);
  expect(octets.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(octets.includes(Buffer.from(`(${titre})`)), `titre « ${titre} » dans le PDF`).toBe(true);
}

// Téléchargements de la page, notés : une coupure ne doit en produire aucun.
function noterTelechargements(page: Page) {
  const fichiers: string[] = [];
  page.on('download', (fichier) => { fichiers.push(fichier.suggestedFilename()); });
  return fichiers;
}

async function creerDevis(request: APIRequestContext, token: string, clientId: string, objet: string) {
  const cree = await request.post(`${api}/devis`, { headers: auth(token), data: { clientId, objet: `${objet} ${Date.now()}`, lignes: [{ designation: 'Diagnostic', quantite: 1, prixUnitaireHt: 80, tauxTva: 20 }] } });
  expect(cree.status(), await cree.text()).toBe(201);
  return await cree.json() as Piece & { objet: string };
}

async function emettreFacture(request: APIRequestContext, token: string, data: Record<string, unknown>) {
  const brouillon = await request.post(`${api}/factures`, { headers: auth(token), data: { dateEmission: dateDuJour(), dateEcheance: dateDuJour(), lignes: [{ designation: 'Contrôle annuel', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }], ...data } });
  expect(brouillon.ok(), await brouillon.text()).toBeTruthy();
  const emise = await request.post(`${api}/factures/${(await brouillon.json()).id}/emettre`, { headers: auth(token) });
  expect(emise.ok(), await emise.text()).toBeTruthy();
  return await emise.json() as Piece;
}

// La liste des factures est paginée : la ligne du client est cherchée de page en page.
async function ligneFacture(page: Page, raisonSociale: string): Promise<Locator> {
  const ligne = page.locator('tbody tr', { hasText: raisonSociale });
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  while (!(await ligne.count())) {
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    expect(await suivante.isEnabled(), `facture de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  return ligne;
}

test('PDF d’un devis : une coupure réseau affiche « Impossible de joindre le serveur. » sans fichier ; le fichier téléchargé ensuite est celui du devis, lu jusqu’à son titre', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  const client = await creerClient('lot6 PDF devis');
  const devis = await creerDevis(request, session.token, client.id, 'E2E lot 6 PDF devis');
  const page = await allerSurPageAdmin('/devis');
  const fichiers = noterTelechargements(page);
  const bouton = page.getByRole('button', { name: `PDF du devis ${devis.numero} version 1` });
  const chemin = `**/api/devis/${devis.id}/document.pdf`;

  await page.route(chemin, (route) => route.abort('failed'));
  await bouton.click();
  await expect(page.getByRole('alert')).toHaveText('Impossible de joindre le serveur.');
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  expect(fichiers).toEqual([]);

  await page.unroute(chemin);
  const telechargement = page.waitForEvent('download');
  await bouton.click();
  await pdfLu(await telechargement, `${devis.numero}-v1.pdf`, `Devis ${devis.numero} version 1`);
  // Le message de la coupure s'efface à la nouvelle demande.
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('envoi d’un devis par la messagerie : une coupure sur le PDF, puis sur l’enregistrement de l’envoi, affiche « Impossible de joindre le serveur. » ; aucun envoi n’est noté et le devis reste brouillon', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  const client = await creerClient('lot6 envoi devis');
  const devis = await creerDevis(request, session.token, client.id, 'E2E lot 6 envoi devis');
  const destinataire = `lot6.envoi.${Date.now()}@client-e2e.test`;
  const envois = async () => {
    const lu = await request.get(`${api}/devis/${devis.id}/envois`, { headers: auth(session.token) });
    expect(lu.status(), await lu.text()).toBe(200);
    return (await lu.json() as { envois: { destinataire: string }[] }).envois.map((envoi) => envoi.destinataire);
  };
  const statut = async () => ((await (await request.get(`${api}/devis`, { headers: auth(session.token) })).json()) as { id: string; statut: string }[]).find((d) => d.id === devis.id)?.statut;

  const page = await allerSurPageAdmin('/devis');
  const fichiers = noterTelechargements(page);
  await page.getByRole('button', { name: `Envoyer le devis ${devis.numero} version 1`, exact: true }).click();
  const dialogue = page.getByRole('dialog', { name: `Envoyer le devis ${devis.numero} version 1` });
  await dialogue.getByRole('textbox', { name: 'Destinataire' }).fill(destinataire);
  const preparer = dialogue.getByRole('button', { name: 'Préparer l’envoi' });

  // 1. Coupure sur le PDF : message français, ni fichier, ni envoi noté, statut inchangé.
  const cheminPdf = `**/api/devis/${devis.id}/document.pdf`;
  await page.route(cheminPdf, (route) => route.abort('failed'));
  await preparer.click();
  await expect(dialogue.getByRole('alert')).toHaveText('Impossible de joindre le serveur.');
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  expect(fichiers).toEqual([]);
  expect(await envois()).toEqual([]);
  expect(await statut()).toBe('BROUILLON');
  await page.unroute(cheminPdf);

  // 2. Coupure sur l'enregistrement de l'envoi (POST), après le PDF : le fichier est arrivé (lu), l'envoi n'est pas noté.
  const cheminEnvois = `**/api/devis/${devis.id}/envois`;
  await page.route(cheminEnvois, (route) => (route.request().method() === 'POST' ? route.abort('failed') : route.continue()));
  const telechargement = page.waitForEvent('download');
  await preparer.click();
  await pdfLu(await telechargement, `${devis.numero}-v1.pdf`, `Devis ${devis.numero} version 1`);
  await expect(dialogue.getByRole('alert')).toHaveText('Impossible de joindre le serveur.');
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  await expect(dialogue.getByRole('link', { name: 'Ouvrir la messagerie' })).toHaveCount(0);
  expect(await envois()).toEqual([]);
  expect(await statut()).toBe('BROUILLON');
  await page.unroute(cheminEnvois);

  // 3. Réseau rétabli : l'envoi se prépare, est noté une fois, et le devis passe « envoyé » (lot 6a-3 bis).
  const telechargementRetabli = page.waitForEvent('download');
  await preparer.click();
  await pdfLu(await telechargementRetabli, `${devis.numero}-v1.pdf`, `Devis ${devis.numero} version 1`);
  await expect(dialogue.getByRole('link', { name: 'Ouvrir la messagerie' })).toBeVisible();
  await expect(dialogue.getByRole('alert')).toHaveCount(0);
  expect(await envois()).toEqual([destinataire]);
  expect(await statut()).toBe('ENVOYE');
});

test('PDF d’une facture depuis l’écran Factures : une coupure réseau affiche « Impossible de joindre le serveur. » sans fichier ; le fichier téléchargé ensuite est celui de la facture', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  await horsDuPassageDeMinuit();
  const client = await creerClient('lot6 PDF facture');
  const facture = await emettreFacture(request, session.token, { clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: 'Lot 6, PDF d’une facture' });
  const page = await allerSurPageAdmin('/factures');
  const fichiers = noterTelechargements(page);
  const ligne = await ligneFacture(page, client.raisonSociale);
  const bouton = ligne.getByRole('button', { name: 'PDF', exact: true });
  const chemin = `**/api/factures/${facture.id}/document.pdf`;

  await page.route(chemin, (route) => route.abort('failed'));
  await bouton.click();
  await expect(page.getByRole('alert')).toHaveText('Impossible de joindre le serveur.');
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  expect(fichiers).toEqual([]);

  await page.unroute(chemin);
  const telechargement = page.waitForEvent('download');
  await bouton.click();
  await pdfLu(await telechargement, `${facture.numero}.pdf`, `Facture ${facture.numero}`);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('PDF d’une facture depuis la fiche du chantier : une coupure réseau dit « Impossible de joindre le serveur. », un refus non JSON « Document indisponible. », sans fichier ; puis le fichier de la facture est lu', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const headers = auth(session.token);
  const client = await creerClient('lot6 PDF fiche chantier');
  const devis = await request.post(`${api}/devis`, { headers, data: { clientId: client.id, objet: `Lot 6 affaire facturée ${Date.now()}`, lignes: [{ designation: 'Pose facturée', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] } });
  expect(devis.ok(), await devis.text()).toBeTruthy();
  const { id: devisId } = await devis.json() as { id: string };
  expect((await request.put(`${api}/devis/${devisId}/statut`, { headers, data: { statut: 'ENVOYE' } })).ok()).toBeTruthy();
  expect((await request.post(`${api}/devis/${devisId}/signature`, { headers, data: { signataire: 'Signataire E2E', confirme: true } })).ok()).toBeTruthy();
  const conversion = await request.post(`${api}/devis/${devisId}/convertir`, { headers, data: { cible: 'CHANTIER' } });
  expect(conversion.ok(), await conversion.text()).toBeTruthy();
  const { id: chantierId } = await conversion.json() as { id: string };
  const facture = await emettreFacture(request, session.token, { clientId: client.id, origine: 'CHANTIER', chantierId, lignes: [{ designation: 'Pose facturée', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] });

  const page = await allerSurPageAdmin(`/chantiers/${chantierId}`);
  const fenetres: string[] = [];
  page.on('dialog', (dialogue) => { fenetres.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.accept(); });
  const fichiers = noterTelechargements(page);
  const bouton = page.getByRole('region', { name: 'Factures liées' }).locator('tr', { hasText: facture.numero }).getByRole('button', { name: 'PDF' });
  await expect(bouton).toBeVisible();
  const chemin = `**/api/factures/${facture.id}/document.pdf`;

  await page.route(chemin, (route) => route.abort('failed'));
  await bouton.click();
  await expect.poll(() => fenetres).toEqual(['alert : Impossible de joindre le serveur.']);
  expect(fichiers).toEqual([]);
  await page.unroute(chemin);

  // Refus de passerelle au corps texte : message par défaut de telechargerPdf, ni « Impossible de joindre le serveur. »
  // (lecture d'avant le lot pour une lecture sans garde), ni « Réponse du serveur illisible : réessayez. ».
  fenetres.length = 0;
  await page.route(chemin, (route) => route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' }));
  await bouton.click();
  await expect.poll(() => fenetres).toEqual(['alert : Document indisponible.']);
  expect(fichiers).toEqual([]);
  await page.unroute(chemin);

  fenetres.length = 0;
  const telechargement = page.waitForEvent('download');
  await bouton.click();
  await pdfLu(await telechargement, `${facture.numero}.pdf`, `Facture ${facture.numero}`);
  expect(fenetres).toEqual([]);
});
