import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Page, Request, Route } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot 6 du tri des issues du 30-11-2026, « écrans, échec réseau, réponses non JSON, téléchargements », écran Administration :
// - #239, points 1 et 2 (cadrage, périmètre 3, et amendement R1) : l'enregistrement du fuseau de la société, celui des
//   paramètres (Marges & Commissions) et celui de la durée de conservation du journal n'avaient pas de try/catch : une
//   coupure réseau laissait une promesse rejetée sans message. Ils affichent « Impossible de joindre le serveur. », et rien
//   n'est écrit ; un refus au corps non JSON affiche le message par défaut de l'écran ;
// - #307 : l'export du journal passe par telechargerFichier ; son contenu est lu (N10) ;
// - #730 N5 (amendement C3) : dans Utilisateurs, l'accès financier et la révocation relisent la liste après une coupure
//   réseau aussi (`fetchData()` hors du try), et le rattachement hiérarchique dit « Impossible de joindre le serveur. » au
//   lieu de « Erreur lors du rattachement hiérarchique. » ;
// - C5 : la suppression et la modification d'un référentiel (fournisseur, catégorie) relisent la liste après un refus,
//   y compris au corps non JSON (message par défaut : « Suppression impossible. », « Erreur lors de la modification. »).
// Chaque coupure (route.abort('failed')) et chaque refus (route.fulfill) sont joués par le navigateur : la requête n'atteint
// pas le serveur. Aucun « Failed to fetch » ne doit s'afficher.

const passerelleTexte = (route: Route) => route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' });
const passerelleHtml = (route: Route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<html><body><h1>502 Bad Gateway</h1></body></html>' });
const couper = (route: Route) => route.abort('failed');

// N'intercepte que la méthode visée sur ce chemin ; les lectures (GET) passent.
function intercepter(page: Page, methode: string, chemin: string, reponse: (route: Route) => Promise<void>) {
  const motif = `**/api${chemin}`;
  return {
    poser: () => page.route(motif, (route) => (route.request().method() === methode ? reponse(route) : route.continue())),
    retirer: () => page.unroute(motif),
  };
}

// Boîtes de dialogue notées (type et message), toutes acceptées.
function noterFenetres(page: Page) {
  const fenetres: string[] = [];
  page.on('dialog', (dialogue) => { fenetres.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.accept(); });
  return fenetres;
}

// Relecture d'une liste (GET `liste`) demandée APRÈS la requête de l'action (méthode et fin de chemin) : un chargement
// antérieur n'est pas compté. Suivi armé avant l'action.
function relectureApres(page: Page, methode: string, fin: string, liste: string) {
  let actionEnvoyee = false;
  const relectures: Request[] = [];
  const suivre = (requete: Request) => {
    const chemin = new URL(requete.url()).pathname;
    if (requete.method() === methode && chemin.endsWith(fin)) actionEnvoyee = true;
    else if (actionEnvoyee && requete.method() === 'GET' && chemin === `/api${liste}`) relectures.push(requete);
  };
  page.on('request', suivre);
  return async () => {
    try {
      await expect.poll(() => relectures.length, { timeout: 15_000, message: `${liste} relue après ${methode} ${fin}` }).toBeGreaterThan(0);
    } finally {
      page.off('request', suivre);
    }
  };
}

const lire = async <T,>(request: APIRequestContext, token: string, chemin: string) => {
  const reponse = await request.get(`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(reponse.ok(), `GET ${chemin} : ${reponse.status()}`).toBeTruthy();
  return reponse.json() as Promise<T>;
};

test('Société : une coupure réseau sur l’enregistrement du fuseau affiche « Impossible de joindre le serveur. », un refus en page HTML « Enregistrement impossible. » ; le fuseau reste inchangé', async ({ allerSurPageAdmin, request, session }) => {
  const avant = (await lire<{ fuseauHoraire: string | null }>(request, session.token, '/company')).fuseauHoraire;
  const autre = avant === 'Pacific/Gambier' ? 'Indian/Reunion' : 'Pacific/Gambier';
  const page = await allerSurPageAdmin('/admin');
  await page.getByRole('button', { name: 'Société', exact: true }).click();
  const formulaire = page.locator('form').filter({ has: page.locator('select[name="fuseauHoraire"]') });
  await formulaire.locator('select[name="fuseauHoraire"]').selectOption(autre);
  const enregistrement = intercepter(page, 'PUT', '/company', couper);

  await enregistrement.poser();
  await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(formulaire.getByText('Impossible de joindre le serveur.', { exact: true })).toBeVisible();
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  expect((await lire<{ fuseauHoraire: string | null }>(request, session.token, '/company')).fuseauHoraire).toBe(avant);
  await enregistrement.retirer();

  const refus = intercepter(page, 'PUT', '/company', passerelleHtml);
  await refus.poser();
  await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(formulaire.getByText('Enregistrement impossible.', { exact: true })).toBeVisible();
  await expect(formulaire.getByText('Impossible de joindre le serveur.', { exact: true })).toHaveCount(0);
  expect((await lire<{ fuseauHoraire: string | null }>(request, session.token, '/company')).fuseauHoraire).toBe(avant);
  await refus.retirer();
});

test('Marges & Commissions : une coupure réseau sur l’enregistrement des paramètres affiche « Impossible de joindre le serveur. », un refus en page HTML le message par défaut ; rien n’est écrit', async ({ allerSurPageAdmin, request, session }) => {
  const avant = await lire<Record<string, unknown> & { tauxAcompteDefaut: number }>(request, session.token, '/parametres');
  const autreTaux = avant.tauxAcompteDefaut === 37 ? '38' : '37';
  const page = await allerSurPageAdmin('/admin');
  const fenetres = noterFenetres(page);
  await page.getByRole('button', { name: 'Marges & Commissions' }).click();
  const groupe = page.getByRole('group', { name: 'Devis et acompte' });
  await groupe.getByRole('textbox', { name: /Taux d'acompte proposé par défaut/ }).fill(autreTaux);
  const bouton = page.locator('form').filter({ has: groupe }).getByRole('button', { name: 'Enregistrer', exact: true });

  const coupure = intercepter(page, 'PUT', '/parametres', couper);
  await coupure.poser();
  await bouton.click();
  await expect.poll(() => fenetres).toEqual(['alert : Impossible de joindre le serveur.']);
  expect(await lire(request, session.token, '/parametres')).toEqual(avant);
  await coupure.retirer();

  fenetres.length = 0;
  const refus = intercepter(page, 'PUT', '/parametres', passerelleHtml);
  await refus.poser();
  await bouton.click();
  await expect.poll(() => fenetres).toEqual(['alert : Erreur lors de l’enregistrement des paramètres.']);
  expect(await lire(request, session.token, '/parametres')).toEqual(avant);
  await refus.retirer();
});

test('Journal : la durée de conservation et l’export affichent « Impossible de joindre le serveur. » sur une coupure, le message par défaut sur un refus non JSON ; l’export ensuite téléchargé est lu', async ({ allerSurPageAdmin, request, session }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  // Une entrée récente et reconnaissable du journal : la création d'un compte, relue ensuite dans l'export.
  const courriel = `lot6.journal.${suffixe}@iris.test`;
  const compte = await request.post(`${api}/users`, { headers, data: { email: courriel, name: `Compte journal lot 6 ${suffixe}`, role: 'CONDUCTEUR_TRAVAUX' } });
  expect(compte.status(), await compte.text()).toBe(201);
  const conservationAvant = (await lire<{ conservationJours: number }>(request, session.token, '/journal-administration')).conservationJours;
  const autreDuree = conservationAvant === 45 ? '46' : '45';

  const page = await allerSurPageAdmin('/admin');
  await page.getByRole('button', { name: 'Journal', exact: true }).click();
  const journal = page.getByRole('region', { name: 'Journal des paramètres et des droits' });
  const alerte = journal.getByRole('alert');
  await expect(journal.getByRole('table', { name: 'Entrées du journal' })).toContainText(courriel);

  // 1. Durée de conservation : coupure, puis refus de passerelle en page HTML ; la durée reste inchangée.
  const conservation = page.getByRole('form', { name: 'Conservation du journal' });
  await conservation.getByLabel(/Durée de conservation/).fill(autreDuree);
  const coupureConservation = intercepter(page, 'PUT', '/journal-administration/conservation', couper);
  await coupureConservation.poser();
  await conservation.getByRole('button', { name: 'Enregistrer la durée' }).click();
  await expect(alerte).toHaveText('Impossible de joindre le serveur.');
  await expect(journal.getByRole('status')).toHaveCount(0);
  expect((await lire<{ conservationJours: number }>(request, session.token, '/journal-administration')).conservationJours).toBe(conservationAvant);
  await coupureConservation.retirer();
  const refusConservation = intercepter(page, 'PUT', '/journal-administration/conservation', passerelleHtml);
  await refusConservation.poser();
  await conservation.getByRole('button', { name: 'Enregistrer la durée' }).click();
  await expect(alerte).toHaveText('Enregistrement impossible.');
  expect((await lire<{ conservationJours: number }>(request, session.token, '/journal-administration')).conservationJours).toBe(conservationAvant);
  await refusConservation.retirer();

  // 2. Export : coupure, puis refus au corps texte, sans fichier ; puis le fichier, lu.
  const fichiers: string[] = [];
  page.on('download', (fichier) => { fichiers.push(fichier.suggestedFilename()); });
  const exporter = journal.getByRole('button', { name: 'Exporter en CSV' });
  const coupureExport = intercepter(page, 'GET', '/journal-administration/export.csv', couper);
  await coupureExport.poser();
  await exporter.click();
  await expect(alerte).toHaveText('Impossible de joindre le serveur.');
  expect(fichiers).toEqual([]);
  await coupureExport.retirer();
  const refusExport = intercepter(page, 'GET', '/journal-administration/export.csv', passerelleTexte);
  await refusExport.poser();
  await exporter.click();
  await expect(alerte).toHaveText('Export impossible.');
  expect(fichiers).toEqual([]);
  await refusExport.retirer();
  const telechargement = page.waitForEvent('download');
  await exporter.click();
  const fichier = await telechargement;
  expect(fichier.suggestedFilename()).toMatch(/^journal-parametres-droits-\d{2}-\d{2}-\d{4}\.csv$/);
  const contenu = await readFile(await fichier.path() as string, 'utf8');
  expect(contenu.startsWith('﻿Date;Heure;Auteur;Domaine;Type;Action;Cible;Avant;Après;Détail\n')).toBe(true);
  expect(contenu).toContain(courriel);
  await expect(alerte).toHaveCount(0);
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  await request.delete(`${api}/users/${(await compte.json()).id}`, { headers });
});

test('Utilisateurs (#730 N5) : une coupure sur l’accès financier, le rattachement hiérarchique ou la révocation dit « Impossible de joindre le serveur. » et relit la liste', async ({ allerSurPageAdmin, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  type Compte = { id: string; name: string; email: string };
  const creerCompte = async (cle: string) => {
    const reponse = await request.post(`${api}/users`, { headers, data: { email: `lot6.utilisateurs.${cle}.${suffixe}@iris.test`, name: `Compte lot 6 ${cle} ${suffixe}`, role: 'CONDUCTEUR_TRAVAUX' } });
    expect(reponse.status(), await reponse.text()).toBe(201);
    return reponse.json() as Promise<Compte>;
  };
  const compteLu = async (id: string) => (await lire<{ id: string; accesFinance: boolean; responsableHierarchique: { id: string } | null }[]>(request, session.token, '/users')).find((c) => c.id === id);
  const collaborateur = await creerCompte('collaborateur');
  const responsable = await creerCompte('responsable');
  try {
    const page = await allerSurPageAdmin('/admin');
    const fenetres = noterFenetres(page);
    await page.getByRole('button', { name: 'Utilisateurs', exact: true }).click();
    const ligne = page.locator('tr').filter({ hasText: collaborateur.email });
    await expect(ligne).toHaveCount(1);

    // 1. Accès financier : accordé ailleurs depuis le chargement (la case affichée reste décochée), puis une coupure sur la
    //    demande de l'écran. Le message est affiché et la liste relue montre la case cochée, valeur du serveur. Sans
    //    relecture après la coupure (avant le lot), la case resterait décochée.
    const case_ = page.getByRole('checkbox', { name: `Accès financier — ${collaborateur.name}` });
    await expect(case_).not.toBeChecked();
    const accorde = await request.patch(`${api}/users/${collaborateur.id}/acces-finance`, { headers, data: { accesFinance: true } });
    expect(accorde.ok(), await accorde.text()).toBeTruthy();
    const coupureFinance = intercepter(page, 'PATCH', `/users/${collaborateur.id}/acces-finance`, couper);
    await coupureFinance.poser();
    const relectureFinance = relectureApres(page, 'PATCH', `/users/${collaborateur.id}/acces-finance`, '/users');
    await case_.click();
    await relectureFinance();
    await expect.poll(() => fenetres).toEqual(['alert : Impossible de joindre le serveur.']);
    await expect(case_).toBeChecked();
    await coupureFinance.retirer();

    // 2. Rattachement hiérarchique : coupure, message réseau (lecture écartée : « Erreur lors du rattachement
    //    hiérarchique. », celle d'avant le lot), liste relue ; le compte reste sans responsable.
    fenetres.length = 0;
    const liste = page.getByRole('combobox', { name: `Responsable hiérarchique de ${collaborateur.name}` });
    await liste.focus();
    await expect(liste.locator('option', { hasText: responsable.name })).toHaveCount(1);
    const coupureRattachement = intercepter(page, 'PATCH', `/users/${collaborateur.id}/responsable-hierarchique`, couper);
    await coupureRattachement.poser();
    const relectureRattachement = relectureApres(page, 'PATCH', `/users/${collaborateur.id}/responsable-hierarchique`, '/users');
    await liste.selectOption(responsable.id);
    await relectureRattachement();
    await expect.poll(() => fenetres).toEqual(['alert : Impossible de joindre le serveur.']);
    await expect(liste).toHaveValue('');
    expect((await compteLu(collaborateur.id))?.responsableHierarchique ?? null).toBeNull();
    await coupureRattachement.retirer();

    // 3. Révocation : confirmation, coupure, message, liste relue ; le compte reste autorisé.
    fenetres.length = 0;
    const coupureRevocation = intercepter(page, 'DELETE', `/users/${collaborateur.id}`, couper);
    await coupureRevocation.poser();
    const relectureRevocation = relectureApres(page, 'DELETE', `/users/${collaborateur.id}`, '/users');
    await ligne.getByRole('button', { name: 'Révoquer' }).click();
    await relectureRevocation();
    await expect.poll(() => fenetres).toEqual([
      `confirm : Révoquer l'accès de ${collaborateur.name} ? Ce compte ne pourra plus se connecter.`,
      'alert : Impossible de joindre le serveur.',
    ]);
    await expect(ligne).toHaveCount(1);
    expect(await compteLu(collaborateur.id)).toBeTruthy();
    await coupureRevocation.retirer();
    await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  } finally {
    for (const compte of [collaborateur, responsable]) await request.delete(`${api}/users/${compte.id}`, { headers });
  }
});

test('Référentiels (C5) : un refus non JSON à la suppression d’un fournisseur ou à la modification d’une catégorie affiche le message par défaut et relit la liste ; rien n’est écrit', async ({ allerSurPageAdmin, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  const creer = async (chemin: string, data: Record<string, unknown>) => {
    const reponse = await request.post(`${api}${chemin}`, { headers, data });
    expect(reponse.ok(), await reponse.text()).toBeTruthy();
    return reponse.json() as Promise<{ id: string; nom: string }>;
  };
  const fournisseur = await creer('/fournisseurs', { nom: `Fournisseur lot 6 ${suffixe}` });
  const categorie = await creer('/categories', { nom: `Catégorie lot 6 ${suffixe}` });
  const page = await allerSurPageAdmin('/admin');
  const fenetres = noterFenetres(page);

  // 1. Fournisseur renommé ailleurs pendant l'affichage, puis suppression refusée par une passerelle (502, corps texte) :
  //    message par défaut, et la liste relue montre son nouveau nom ; le fournisseur existe toujours.
  await page.getByRole('button', { name: 'Fournisseurs', exact: true }).click();
  const ancienNom = fournisseur.nom;
  const nouveauNom = `Fournisseur relu lot 6 ${suffixe}`;
  const ligneFournisseur = page.locator('tr').filter({ hasText: ancienNom });
  await expect(ligneFournisseur).toHaveCount(1);
  const renomme = await request.put(`${api}/fournisseurs/${fournisseur.id}`, { headers, data: { nom: nouveauNom, contact: null } });
  expect(renomme.ok(), await renomme.text()).toBeTruthy();
  const suppression = intercepter(page, 'DELETE', `/fournisseurs/${fournisseur.id}`, passerelleTexte);
  await suppression.poser();
  const relectureFournisseurs = relectureApres(page, 'DELETE', `/fournisseurs/${fournisseur.id}`, '/fournisseurs');
  await ligneFournisseur.getByRole('button', { name: 'Supprimer' }).click();
  await relectureFournisseurs();
  await expect.poll(() => fenetres).toEqual([
    `confirm : Supprimer « ${ancienNom} » ? Cette action est définitive.`,
    'alert : Suppression impossible.',
  ]);
  await expect(page.locator('tr').filter({ hasText: nouveauNom })).toHaveCount(1);
  await expect(ligneFournisseur).toHaveCount(0);
  expect((await lire<{ id: string; nom: string }[]>(request, session.token, '/fournisseurs')).find((f) => f.id === fournisseur.id)?.nom).toBe(nouveauNom);
  await suppression.retirer();

  // 2. Catégorie : une autre catégorie est créée ailleurs pendant l'affichage, puis la modification est refusée par une
  //    passerelle en page HTML : message par défaut, et la liste relue montre la catégorie créée ailleurs ; la catégorie
  //    modifiée garde son nom en base.
  fenetres.length = 0;
  await page.getByRole('button', { name: 'Catégories', exact: true }).click();
  const ligneCategorie = page.locator('tr').filter({ hasText: categorie.nom });
  await expect(ligneCategorie).toHaveCount(1);
  const creeeAilleurs = await creer('/categories', { nom: `Catégorie créée ailleurs lot 6 ${suffixe}` });
  await expect(page.locator('tr').filter({ hasText: creeeAilleurs.nom })).toHaveCount(0);
  await ligneCategorie.getByRole('button', { name: 'Modifier' }).click();
  const tableau = page.locator('table').filter({ has: page.getByRole('columnheader', { name: 'Description' }) });
  await tableau.locator('tbody input.form-input').first().fill(`Catégorie modifiée lot 6 ${suffixe}`);
  const modification = intercepter(page, 'PUT', `/categories/${categorie.id}`, passerelleHtml);
  await modification.poser();
  const relectureCategories = relectureApres(page, 'PUT', `/categories/${categorie.id}`, '/categories');
  await tableau.locator('tbody').getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await relectureCategories();
  await expect.poll(() => fenetres).toEqual(['alert : Erreur lors de la modification.']);
  await expect(page.locator('tr').filter({ hasText: creeeAilleurs.nom })).toHaveCount(1);
  expect((await lire<{ id: string; nom: string }[]>(request, session.token, '/categories')).find((c) => c.id === categorie.id)?.nom).toBe(categorie.nom);
  await modification.retirer();
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);

  for (const [chemin, id] of [['/fournisseurs', fournisseur.id], ['/categories', categorie.id], ['/categories', creeeAilleurs.id]]) await request.delete(`${api}${chemin}/${id}`, { headers });
});

// Audit des droits et de la sécurité de #753 (T1) : les trois autres actions de #730 N5 que le lot fait relire après une
// coupure (`fetchData()` hors du try) : l'activation, les permissions individuelles et l'ajout d'un compte. Chaque fois, le
// compte change ailleurs pendant l'affichage ; sans relecture après la coupure, l'écran garderait la valeur périmée.
test('Utilisateurs (#730 N5, suite) : une coupure sur l’activation, les permissions ou l’ajout dit « Impossible de joindre le serveur. » et relit la liste', async ({ allerSurPageAdmin, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  type Compte = { id: string; name: string; email: string };
  const creerCompte = async (cle: string) => {
    const reponse = await request.post(`${api}/users`, { headers, data: { email: `lot6.audit.${cle}.${suffixe}@iris.test`, name: `Compte audit lot 6 ${cle} ${suffixe}`, role: 'CONDUCTEUR_TRAVAUX' } });
    expect(reponse.status(), await reponse.text()).toBe(201);
    return reponse.json() as Promise<Compte>;
  };
  const comptes: Compte[] = [];
  const actif = await creerCompte('actif');
  const permissions = await creerCompte('permissions');
  comptes.push(actif, permissions);
  try {
    const page = await allerSurPageAdmin('/admin');
    const fenetres = noterFenetres(page);
    await page.getByRole('button', { name: 'Utilisateurs', exact: true }).click();
    const ligneActif = page.locator('tr').filter({ hasText: actif.email });
    await expect(ligneActif).toHaveCount(1);

    // 1. Activation : compte désactivé ailleurs (la case affichée reste cochée), puis coupure sur la demande de l'écran.
    const caseActif = ligneActif.getByRole('checkbox').last();
    await expect(caseActif).toBeChecked();
    const desactive = await request.patch(`${api}/users/${actif.id}/actif`, { headers, data: { actif: false } });
    expect(desactive.ok(), await desactive.text()).toBeTruthy();
    const coupureActif = intercepter(page, 'PATCH', `/users/${actif.id}/actif`, couper);
    await coupureActif.poser();
    const relectureActif = relectureApres(page, 'PATCH', `/users/${actif.id}/actif`, '/users');
    await caseActif.click();
    await relectureActif();
    await expect.poll(() => fenetres.at(-1)).toBe('alert : Impossible de joindre le serveur.');
    expect(fenetres[0]).toMatch(/^confirm : Désactiver le compte de /);
    await expect(caseActif).not.toBeChecked();
    await expect(ligneActif).toContainText('Désactivé');
    await coupureActif.retirer();

    // 2. Permissions individuelles : « Archiver Travaux » accordé ailleurs (case affichée décochée), puis coupure.
    fenetres.length = 0;
    const caseArchive = page.getByRole('checkbox', { name: `Archiver Travaux — ${permissions.name}` });
    await expect(caseArchive).not.toBeChecked();
    const accorde = await request.put(`${api}/users/${permissions.id}/permissions`, { headers, data: { permissions: ['chantiers:archive'] } });
    expect(accorde.ok(), await accorde.text()).toBeTruthy();
    const coupurePermissions = intercepter(page, 'PUT', `/users/${permissions.id}/permissions`, couper);
    await coupurePermissions.poser();
    const relecturePermissions = relectureApres(page, 'PUT', `/users/${permissions.id}/permissions`, '/users');
    await caseArchive.click();
    await relecturePermissions();
    await expect.poll(() => fenetres).toEqual(['alert : Impossible de joindre le serveur.']);
    await expect(caseArchive).toBeChecked();
    await coupurePermissions.retirer();

    // 3. Ajout : un autre compte est autorisé ailleurs pendant l'affichage, puis l'ajout de l'écran est coupé ; la liste
    //    relue montre le compte autorisé ailleurs, et le compte saisi n'est pas créé.
    fenetres.length = 0;
    const ailleurs = await creerCompte('ailleurs');
    comptes.push(ailleurs);
    await expect(page.locator('tr').filter({ hasText: ailleurs.email })).toHaveCount(0);
    const saisi = `lot6.audit.saisi.${suffixe}@iris.test`;
    const formulaire = page.locator('form').filter({ has: page.locator('input[name="email"]') });
    await formulaire.locator('input[name="email"]').fill(saisi);
    await formulaire.locator('input[name="name"]').fill(`Compte audit lot 6 saisi ${suffixe}`);
    const coupureAjout = intercepter(page, 'POST', '/users', couper);
    await coupureAjout.poser();
    const relectureAjout = relectureApres(page, 'POST', '/users', '/users');
    await formulaire.getByRole('button', { name: 'Autoriser', exact: true }).click();
    await relectureAjout();
    await expect.poll(() => fenetres).toEqual(['alert : Impossible de joindre le serveur.']);
    await expect(page.locator('tr').filter({ hasText: ailleurs.email })).toHaveCount(1);
    expect((await lire<{ email: string }[]>(request, session.token, '/users')).some((c) => c.email === saisi)).toBe(false);
    await coupureAjout.retirer();
    await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  } finally {
    for (const compte of comptes) await request.delete(`${api}/users/${compte.id}`, { headers });
  }
});

// Audit des droits et de la sécurité de #753 (T2) : lectures partagées corrigées par R1 du contrôle (corps lu après le test
// du statut). Un refus de passerelle en page HTML au chargement de l'écran affiche le message par défaut de l'écran, et non
// « Réponse du serveur illisible : réessayez. » ; réseau rétabli, l'écran se charge sans message.
for (const { ecran, chemin, route, charge } of [
  { ecran: 'API d’intégration', chemin: '/administration/api', route: '/admin/api-keys', charge: 'Clés machine-à-machine' },
  { ecran: 'Prêt à facturer', chemin: '/prete-a-facturer', route: '/facturation/prete-a-facturer', charge: 'Configurer|Configuration prête|prérequis doivent' },
  { ecran: 'Mentions légales et CGV', chemin: '/mentions-legales', route: '/mentions-legales', charge: 'Version|Aucune version' },
]) test(`${ecran} : un refus de passerelle en page HTML au chargement affiche « Chargement impossible. »`, async ({ allerSurPageAdmin, page }) => {
  const motif = `**/api${route}`;
  await page.route(motif, (r) => (r.request().method() === 'GET' ? passerelleHtml(r) : r.continue()));
  await allerSurPageAdmin(chemin);
  await expect(page.getByText('Chargement impossible.', { exact: true })).toBeVisible();
  await expect(page.getByText('Réponse du serveur illisible : réessayez.')).toHaveCount(0);
  await expect(page.getByText('Impossible de joindre le serveur.')).toHaveCount(0);
  await page.unroute(motif);
  await page.reload();
  await expect(page.getByText(new RegExp(charge)).first()).toBeVisible();
  await expect(page.getByText('Chargement impossible.', { exact: true })).toHaveCount(0);
});

// Contrôle de cohérence avant fusion de #753 (T1, commentaire de #754 ; lot « Tests instables et tests de suivi ») : une
// réponse RÉUSSIE illisible (200 en page HTML, d'un portail réseau par exemple) au chargement d'un écran à lecture partagée
// (R1 du contrôle de #753 : corps lu après le test du statut) affiche le message d'apiFetch, « Réponse du serveur illisible :
// réessayez. », sans planter l'écran : ni « Application Crash » (ErrorBoundary), ni « Cannot read properties ». Réseau
// rétabli, l'écran se charge. Mutant tué : la lecture remise en `res.json().catch(() => ({}))`, qui rendait un diagnostic
// ou une liste vide et faisait planter le rendu.
for (const { ecran, chemin, route, charge } of [
  { ecran: 'Prêt à facturer', chemin: '/prete-a-facturer', route: '/facturation/prete-a-facturer', charge: 'Configuration prête|prérequis doivent' },
  { ecran: 'Mentions légales et CGV', chemin: '/mentions-legales', route: '/mentions-legales', charge: 'Version|Aucune version' },
]) test(`${ecran} : une réponse réussie illisible (200 en page HTML) au chargement affiche « Réponse du serveur illisible : réessayez. », sans planter l’écran`, async ({ allerSurPageAdmin, page }) => {
  const erreursPage: string[] = [];
  page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
  const motif = `**/api${route}`;
  await page.route(motif, (r) => (r.request().method() === 'GET'
    ? r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body><h1>Portail du réseau</h1></body></html>' })
    : r.continue()));
  await allerSurPageAdmin(chemin);
  await expect(page.getByText('Réponse du serveur illisible : réessayez.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: ecran, level: 1 })).toBeVisible();
  await expect(page.getByText('Application Crash')).toHaveCount(0);
  await expect(page.getByText(/Cannot read properties|is not a function/)).toHaveCount(0);
  await expect(page.getByText('Chargement impossible.', { exact: true })).toHaveCount(0);
  expect(erreursPage, 'aucune erreur non rattrapée dans la page').toEqual([]);
  await page.unroute(motif);
  await page.reload();
  await expect(page.getByText(new RegExp(charge)).first()).toBeVisible();
  await expect(page.getByText('Réponse du serveur illisible : réessayez.')).toHaveCount(0);
});
