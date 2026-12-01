import type { APIRequestContext } from '@playwright/test';
import { test, expect, dateDuJour } from './fixtures';

// #313 T3 (premier audit de #311, lot 6a-3 ; cadrage du lot « Documents PDF et envois », section « Périmètre — tests », et
// amendement C3) : six mutants de l'écran survivaient aux E2E de l'envoi par la messagerie. Ce parcours les couvre, sauf C12
// (bouton « PDF » de l'écran Factures inerte), retiré par l'amendement C3 : le téléchargement et la lecture du PDF d'une
// facture sont déjà prouvés par echec-reseau-documents.spec.ts et reglements-avoirs-facture.spec.ts.
//  - C02 : pas de bouton « Envoyer » sur un devis annulé ou refusé (le serveur refuse leur envoi), qui garde son « PDF » ;
//  - C04 : le lien de la messagerie vise l'adresse enregistrée au journal, et non une saisie faite après la préparation ;
//  - C10 : « Préparer l’envoi » inactif tant que le destinataire est vide ;
//  - C11 : « Marquer envoyé » garde son effet, vérifié par l'API et par le changement des boutons (« Marquer envoyé »
//    disparaît, « Repasser en brouillon » apparaît), et non par le code brut ENVOYE (amendement C3) ;
//  - C14 : l'avoir s'envoie sous son nom (« Envoyer l’avoir … », objet « Avoir … – »), et non sous celui d'une facture.

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Devis = { id: string; numero: string; version: number; objet: string };

async function creerDevis(request: APIRequestContext, token: string, clientId: string, objet: string): Promise<Devis> {
  const cree = await request.post(`${api}/devis`, { headers: auth(token), data: { clientId, objet: `${objet} ${Date.now()}`, lignes: [{ designation: 'Diagnostic', quantite: 1, prixUnitaireHt: 80, tauxTva: 20 }] } });
  expect(cree.status(), await cree.text()).toBe(201);
  return await cree.json() as Devis;
}

async function statutDevis(request: APIRequestContext, token: string, id: string) {
  const reponse = await request.get(`${api}/devis`, { headers: auth(token) });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
  return (await reponse.json() as { id: string; statut: string }[]).find((d) => d.id === id)?.statut;
}

test('devis : le lien garde l’adresse enregistrée ; destinataire vide, préparation impossible ; ni « Envoyer » sur un devis annulé ou refusé ; « Marquer envoyé » fait passer le brouillon à « envoyé »', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  const token = session.token;
  const headers = auth(token);
  const client = await creerClient('envoi complements');
  const devis = await creerDevis(request, token, client.id, 'E2E Envoi complément');
  const annule = await creerDevis(request, token, client.id, 'E2E Envoi annulé');
  const annulation = await request.post(`${api}/devis/${annule.id}/annulation`, { headers, data: { motif: 'E2E annulation du devis' } });
  expect(annulation.ok(), await annulation.text()).toBeTruthy();
  const refuse = await creerDevis(request, token, client.id, 'E2E Envoi refusé');
  for (const statut of ['ENVOYE', 'REFUSE']) {
    const changement = await request.put(`${api}/devis/${refuse.id}/statut`, { headers, data: { statut } });
    expect(changement.ok(), await changement.text()).toBeTruthy();
  }
  const brouillon = await creerDevis(request, token, client.id, 'E2E Marquer envoyé');
  expect([await statutDevis(request, token, annule.id), await statutDevis(request, token, refuse.id), await statutDevis(request, token, brouillon.id)]).toEqual(['ANNULE', 'REFUSE', 'BROUILLON']);

  const page = await allerSurPageAdmin('/devis');
  // C02 : le devis annulé et le devis refusé gardent leur « PDF », sans « Envoyer ».
  for (const d of [annule, refuse]) {
    await expect(page.getByRole('button', { name: `PDF du devis ${d.numero} version 1`, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: `Envoyer le devis ${d.numero} version 1`, exact: true })).toHaveCount(0);
  }

  await page.getByRole('button', { name: `Envoyer le devis ${devis.numero} version 1`, exact: true }).click();
  const dialogue = page.getByRole('dialog', { name: `Envoyer le devis ${devis.numero} version 1` });
  await expect(dialogue).toBeVisible();
  const champ = dialogue.getByRole('textbox', { name: 'Destinataire' });
  const preparer = dialogue.getByRole('button', { name: 'Préparer l’envoi' });
  // C10 : un destinataire vide, ou fait de blancs, ne se prépare pas.
  await champ.fill('');
  await expect(preparer).toBeDisabled();
  await champ.fill('   ');
  await expect(preparer).toBeDisabled();
  const adresse = `enregistre.${Date.now()}@client-e2e.test`;
  await champ.fill(adresse);
  await expect(preparer).toBeEnabled();
  const telechargement = page.waitForEvent('download');
  await preparer.click();
  await telechargement;
  // C04 : le lien vise l'adresse enregistrée au journal ; une saisie faite après la préparation ne le change pas.
  const lien = dialogue.getByRole('link', { name: 'Ouvrir la messagerie' });
  const debutDuLien = new RegExp(`^mailto:${echapper(adresse)}\\?`);
  await expect(lien).toHaveAttribute('href', debutDuLien);
  await champ.fill(`autre.${Date.now()}@client-e2e.test`);
  await expect(lien).toHaveAttribute('href', debutDuLien);
  const journal = await request.get(`${api}/devis/${devis.id}/envois`, { headers });
  expect(journal.ok(), await journal.text()).toBeTruthy();
  expect((await journal.json() as { envois: { destinataire: string }[] }).envois.map((e) => e.destinataire)).toEqual([adresse]);
  await dialogue.getByRole('button', { name: 'Fermer' }).click();
  await expect(dialogue).toHaveCount(0);

  // C11 : « Marquer envoyé » fait passer le brouillon à « envoyé » : l'API le dit, et la ligne perd « Marquer envoyé » et gagne
  // « Repasser en brouillon ».
  const ligne = page.locator('li').filter({ hasText: brouillon.objet });
  await expect(ligne).toHaveCount(1);
  await expect(ligne.getByRole('button', { name: 'Repasser en brouillon', exact: true })).toHaveCount(0);
  await ligne.getByRole('button', { name: 'Marquer envoyé', exact: true }).click();
  await expect(ligne.getByRole('button', { name: 'Repasser en brouillon', exact: true })).toBeVisible();
  await expect(ligne.getByRole('button', { name: 'Marquer envoyé', exact: true })).toHaveCount(0);
  expect(await statutDevis(request, token, brouillon.id)).toBe('ENVOYE');
});

test('avoir : l’écran Factures l’envoie sous son nom, « Envoyer l’avoir … » et objet « Avoir … – », et non sous celui de sa facture', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  const headers = auth(session.token);
  const client = await creerClient('envoi avoir');
  const brouillon = await request.post(`${api}/factures`, { headers, data: { clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: 'E2E envoi de l’avoir', dateEmission: dateDuJour(), dateEcheance: dateDuJour(), lignes: [{ designation: 'Contrôle', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] } });
  expect(brouillon.status(), await brouillon.text()).toBe(201);
  const emise = await request.post(`${api}/factures/${(await brouillon.json() as { id: string }).id}/emettre`, { headers });
  expect(emise.status(), await emise.text()).toBe(200);
  const facture = await emise.json() as { id: string; numero: string };
  const avoir = await request.post(`${api}/factures/${facture.id}/avoirs`, { headers, data: { lignes: [{ designation: 'Geste commercial', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }] } });
  expect(avoir.status(), await avoir.text()).toBe(201);
  const { numero: numeroAvoir } = await avoir.json() as { numero: string };
  expect(numeroAvoir).toBeTruthy();
  expect(numeroAvoir).not.toBe(facture.numero);

  const page = await allerSurPageAdmin('/factures');
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  const boutonAvoir = page.getByRole('button', { name: `Envoyer l’avoir ${numeroAvoir}`, exact: true });
  // La pièce la plus récente est en tête ; elle peut être plus loin sur une base qui a servi.
  for (let essai = 0; essai < 20 && !(await boutonAvoir.count()); essai += 1) {
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    if (await suivante.isDisabled()) break;
    await suivante.click();
  }
  await expect(boutonAvoir).toBeVisible();
  await expect(page.getByRole('button', { name: `Envoyer la facture ${numeroAvoir}`, exact: true })).toHaveCount(0);
  await boutonAvoir.click();
  const dialogue = page.getByRole('dialog', { name: `Envoyer l’avoir ${numeroAvoir}` });
  await expect(dialogue).toBeVisible();
  await expect(dialogue).toContainText(`Objet : Avoir ${numeroAvoir} – `);
  await expect(dialogue).not.toContainText(`Objet : Facture ${numeroAvoir}`);
});
