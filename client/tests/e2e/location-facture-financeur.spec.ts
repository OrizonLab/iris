import { createRequire } from 'node:module';
import { randomInt } from 'node:crypto';
import type { APIRequestContext, Dialog, Locator, Page, Request } from '@playwright/test';
import { test, expect, choisirClient, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot K-6d-2 : écrans de l'adresse de livraison du locataire sur la facture au financeur (cadrage K-6d-2 du 26-12-2026,
// périmètre points 1 à 6 et 8, critère « E2E Playwright »). Suite de K-6d-1 (#1055, serveur).
//
// Réserve R-1055-1 de l'avis de l'expert-comptable sur #1055 (https://github.com/OrizonLab/iris/pull/1055#issuecomment-8082337893) :
// point 1, choix de la location sur le brouillon hors affaire et du site de livraison sur la location ; point 2, rappels visibles
// sur le brouillon et dans la confirmation de l'émission ; point 5, « Factures au financeur (vente du matériel) » sur la fiche de
// la location. Réponse de Nelson du 25-12-2026 à Q-K6-3 : « Facture hors affaire au financeur ». Choix par défaut de K-6d (#1055),
// à confirmer : 1 site porté par la location, facultatif ; 2 lien facultatif ; 3 aucun refus d'émission sans site, un rappel ;
// 4 location annulée non liable, clôturée liable ; B1 : site copié par une facture émise non corrigeable. Depuis la réponse de
// Nelson du 26-12-2026 à la carte CE-1055-1 (« Oui, bloquer dans ce seul cas » ; réserve R-1059-2), le choix 3 ne vaut plus
// pour une facture B ou M liée à une location sans site : « Émettre » affiche le refus du serveur au lieu de la confirmation
// (parcours détaillé : location-emission-sans-site.spec.ts) ; le rappel du lien reste repris dans la confirmation.
//
// Parcours critiques (règle 2 de la méthode : factures figées), dans Chromium, libellés français, dates JJ-MM-AAAA. Aucun montant
// ne change : les montants saisis ne servent qu'à créer des pièces valides. Base conservée : chaque test crée ses clients, ses
// financeurs, ses locations et ses pièces, nommés d'un suffixe propre, sans dépendre d'un autre fichier (parcours répartis en
// quatre parts). Chaque écriture de l'écran est contrôlée par son corps de requête et relue par l'API.

// Textes du code (client/src/lib/financeurs.ts ; server/src/domaines/factures/locationFinancee.ts ;
// server/src/domaines/contratsRecurrents/locationFactures.ts), apostrophe typographique.
const MENTION = 'Les loyers sont facturés au client par le financeur : cette location n’a ni lignes de prix, ni échéancier, ni facture de loyer dans Iris.';
const TITRE_FACTURES = 'Factures au financeur (vente du matériel)';
const AIDE_FACTURES = 'Factures hors affaire qui vendent le matériel de cette location au financeur, et leurs avoirs. Les loyers ne se facturent pas dans Iris : le financeur les facture au client.';
const AUCUNE_FACTURE = 'Aucune facture au financeur liée.';
const AIDE_SITE = 'Site du client locataire où le matériel est livré : la facture du matériel au financeur, liée à cette location, l’imprime comme adresse de livraison. Une fois copié par une facture émise, il ne se corrige plus, sauf après l’annulation de cette facture par son avoir.';
const LISTE_LOCATION = 'Location financée (facultatif)';
const AIDE_LISTE_LOCATION = 'Si cette facture vend au financeur le matériel d’une de ses locations, choisissez-la : la facture imprimera le site de livraison de la location comme adresse de livraison.';
const SANS_SITE = 'Adresse de livraison absente : la location financée liée n’a pas de site de livraison ; renseignez-le sur la location (écran Contrats récurrents) : sans lui, Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).';
const SANS_LIEN = 'Ce client est le financeur d’une location financée : si cette facture lui vend le matériel d’une location, liez-la à cette location pour imprimer l’adresse de livraison chez le locataire.';
const QUESTION_EMISSION = 'Émettre cette facture telle quelle ? Une fois émise, elle est numérotée et figée.';
// Refus de l'émission d'une facture B ou M liée à une location active sans site (CE-1055-1 ; locationFinancee.ts).
const REFUS_SANS_SITE = 'Émission refusée : cette facture de livraison de biens (catégorie B ou M) est liée à une location financée sans site de livraison. Renseignez le site de livraison sur la location (écran Contrats récurrents), puis émettez.';
const refusEnTete = (page: Page) => page.getByRole('alert').filter({ hasText: /^Émission refusée/ });
const REFUS_SITE_COPIE = 'Une ou plusieurs factures émises et non annulées ont déjà copié ce site comme lieu : il ne se corrige qu’une fois chacune annulée par son avoir total (une facture émise à 0,00 € ne compte pas ; une facture émise ne change pas ; une facture qui a reçu un règlement ou un avoir partiel ne peut plus être annulée).';
const DEBUT_RAPPELS = /Adresse de livraison absente|Ce client est le financeur/;

type Client = { id: string; raisonSociale: string };
type Site = { id: string; nom: string };
type Location = { id: string; libelle: string; numeroDossier: string | null; statut: string; siteLivraisonId: string | null };
type Piece = { id: string; numero: string | null; statut: string; locationFinanceeId: string | null };

// --- Appels à l'API (accès de secours) ---
function outilsApi(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const lire = async <T>(chemin: string) => {
    const reponse = await request.get(`${api}${chemin}`, { headers });
    expect(reponse.ok(), `GET ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const envoyer = async <T>(methode: 'post' | 'patch', chemin: string, data?: object, attendu?: number) => {
    const reponse = await request[methode](`${api}${chemin}`, { headers, data });
    if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    else expect(reponse.status(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBe(attendu);
    return reponse.json() as Promise<T>;
  };
  return { lire, envoyer };
}
type Api = ReturnType<typeof outilsApi>;
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

// Dossier : un financeur (fiche client professionnelle complète), un locataire et ses deux sites de livraison (le site français
// porte un complément, le site belge un pays autre que la France).
async function dossier(a: Api, creerClient: (libelle: string, avecSite?: boolean) => Promise<Client>, libelle: string) {
  const clientFinanceur = await creerClient(`Financement K6D2 ${libelle}`);
  const financeur = await a.envoyer<{ id: string }>('post', '/financeurs', { clientId: clientFinanceur.id }, 201);
  const locataire = await creerClient(`Locataire K6D2 ${libelle}`, false);
  const siteFr = await a.envoyer<Site>('post', `/clients/${locataire.id}/sites`, { nom: `Dépôt K6D2 ${libelle}`, adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô' }, 201);
  const siteBe = await a.envoyer<Site>('post', `/clients/${locataire.id}/sites`, { nom: `Agence belge K6D2 ${libelle}`, adresse: '12 rue du Chantier', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' }, 201);
  return { clientFinanceur, financeur, locataire, siteFr, siteBe };
}
type Dossier = Awaited<ReturnType<typeof dossier>>;
const creerLocation = (a: Api, d: Dossier, libelle: string, extra: Record<string, unknown> = {}) => a.envoyer<Location>('post', '/contrats-recurrents', {
  clientId: d.locataire.id, type: 'LOCATION', libelle, dateDebut: '15-01-2027', dateSignature: '20-12-2026', periodiciteFacturationMois: 3, terme: 'A_ECHOIR',
  dureeEngagementMois: 36, financeurId: d.financeur.id, numeroDossier: `DOS-${libelle.replace(/\s+/g, '-')}`, loyerHt: '1234,56', ...extra,
}, 201);
const changerStatut = (a: Api, id: string, statut: 'TERMINE' | 'ANNULE') => a.envoyer('patch', `/contrats-recurrents/${id}/statut`, { statut, motif: `Passage à ${statut} du parcours K6D2` });
// Location clôturée sans site : depuis la réponse de Nelson du 26-12-2026 (13:28:01 UTC) à la carte « Location clôturée sans
// adresse : que faire, puisque l'émission sera bloquée ? » (« Refuser la clôture sans adresse » ; réserve R-1066-1), l'API et la
// base refusent cette clôture (location-cloture-sans-site.spec.ts). L'état n'existe plus qu'hérité ; l'écran garde pour lui
// l'état « terminé, sans site de livraison » de la liste : il est posé par une écriture directe en mode réplica (déclencheurs
// coupés), sur la base des parcours (E2E_DATABASE_URL), comme le vieillissement de contrats-recurrents-augmentation-pose.spec.ts.
type ResultatSql = { rowCount: number | null };
type ClientPg = { connect(): Promise<void>; query(texte: string, valeurs?: unknown[]): Promise<ResultatSql>; end(): Promise<void> };
// Pilote PostgreSQL du serveur : le client n'en dépend pas.
const { Client } = createRequire(new URL('../../../server/package.json', import.meta.url))('pg') as { Client: new (config: { connectionString: string }) => ClientPg };
async function clotureHeritee(locationId: string) {
  expect(process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL vise la base des parcours').toBeTruthy();
  const pg = new Client({ connectionString: String(process.env.E2E_DATABASE_URL || '') });
  await pg.connect();
  try {
    await pg.query('BEGIN');
    await pg.query('SET LOCAL session_replication_role = replica');
    expect((await pg.query('UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\' WHERE "id" = $1 AND "type" = \'LOCATION\' AND "siteLivraisonId" IS NULL', [locationId])).rowCount).toBe(1);
    await pg.query('COMMIT');
  } catch (erreur) {
    await pg.query('ROLLBACK').catch(() => undefined);
    throw erreur;
  } finally {
    await pg.end();
  }
}
// Brouillon hors affaire au financeur, d'une ligne d'article (catégorie B déduite : l'adresse de livraison s'imprime).
const brouillonApi = (a: Api, client: Client, motif: string, locationFinanceeId?: string) => a.envoyer<Piece>('post', '/factures', {
  clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
  lignes: [{ designation: `Matériel loué ${motif}`, nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 1500, tauxTva: 20 }],
  ...(locationFinanceeId ? { locationFinanceeId } : {}),
}, 201);
const pieceApi = async (a: Api, id: string) => {
  for (let page = 1; ; page += 1) {
    const { items, total } = await a.lire<{ items: Piece[]; total: number }>(`/factures?page=${page}&pageSize=100`);
    const trouvee = items.find((f) => f.id === id);
    if (trouvee) return trouvee;
    expect(page * 100 < total, `pièce ${id} absente de la liste`).toBeTruthy();
  }
};
// Option de la liste et ligne en lecture : « libellé — dossier n° X — locataire Y » (lib/financeurs.ts, locationLisible).
const lisible = (location: Location, locataire: Client) => `${location.libelle} — dossier n° ${location.numeroDossier} — locataire ${locataire.raisonSociale}`;
const cheminDe = (r: Request) => new URL(r.url()).pathname;

// --- Écran des contrats récurrents ---
const zone = (portee: Page | Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
const liste = (portee: Page | Locator, nom: string) => portee.getByRole('combobox', { name: nom, exact: true });
// Le libellé du site englobe son aide (et un éventuel refus de lecture des sites) : repérage par le début du libellé.
const listeSite = (portee: Locator) => portee.getByRole('combobox', { name: /^Site de livraison \(facultatif\)/ });
const selectFinanceur = (portee: Locator) => portee.locator('label').filter({ hasText: /^Financeur/ }).locator('select');
const options = (champ: Locator) => champ.locator('option').evaluateAll((items) => items.map((o) => (o.textContent || '').trim()));
const valeurFiche = (page: Page, terme: string) => page.locator('dl').first().locator(':scope > div').filter({ has: page.getByText(terme, { exact: true }) }).locator('dd');
const sectionFactures = (page: Page) => page.locator('[aria-labelledby="titre-factures-financeur"]');
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });

// --- Écran des factures (modèle : lieu-travaux-ql1.spec.ts) ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
// La ligne d'une pièce portant un texte (motif ou numéro), cherchée de page en page.
async function ligneDe(page: Page, raisonSociale: string, texte: string): Promise<Locator> {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  while (await page.getByRole('button', { name: 'Page précédente' }).isEnabled()) {
    await page.getByRole('button', { name: 'Page précédente' }).click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  const ligne = page.locator('tbody tr', { hasText: raisonSociale }).filter({ hasText: texte });
  const presente = async () => {
    try { await expect(ligne.first()).toBeVisible({ timeout: 3_000 }); return true; } catch { return false; }
  };
  while (!(await presente())) {
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    expect(await suivante.isEnabled(), `pièce ${texte} de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  await expect(ligne).toHaveCount(1);
  return ligne;
}
// Textes en petit sous l'origine (catégorie, signaux du brouillon).
const sousOrigine = (ligne: Locator) => ligne.locator('td').nth(3).locator('span');
async function ouvrirEnTete(ligne: Locator, libellePiece: string) {
  const bouton = ligne.getByRole('button', { name: `En-tête de ${libellePiece}`, exact: true });
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
  const panneau = ligne.page().getByRole('region', { name: 'En-tête de la facture', exact: true });
  await expect(panneau.getByRole('heading', { level: 2 })).toHaveText(`En-tête de ${libellePiece}`);
  return panneau;
}
// Formulaire « Nouveau brouillon » ouvert.
async function nouveauBrouillon(page: Page) {
  await page.getByRole('button', { name: /Nouvelle facture/ }).click();
  const formulaire = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouveau brouillon' }) });
  await expect(formulaire).toBeVisible();
  await expect(formulaire.locator('select[name="origine"]')).toHaveValue('HORS_AFFAIRE');
  return formulaire;
}
// Client choisi dans le nouveau brouillon, après la lecture du registre des locations que l'écran fait pour lui.
async function choisirClientDuBrouillon(page: Page, formulaire: Locator, client: Client) {
  const lecture = page.waitForResponse((r) => cheminDe(r.request()) === '/api/contrats-recurrents' && r.request().method() === 'GET');
  await choisirClient(formulaire, client);
  return lecture;
}
// Dialogues de l'émission : chaque dialogue est relevé, puis accepté ou refusé selon la file des décisions ; sans décision, il
// est refusé (aucune émission silencieuse).
function dialogues(page: Page) {
  const releves: { type: string; message: string }[] = [];
  const decisions: ('accepter' | 'refuser')[] = [];
  page.on('dialog', async (dialogue: Dialog) => {
    releves.push({ type: dialogue.type(), message: dialogue.message() });
    if (decisions.shift() === 'accepter') await dialogue.accept();
    else await dialogue.dismiss();
  });
  return { releves, decisions };
}

test.describe('Adresse de livraison du locataire sur la facture au financeur (lot K-6d-2)', () => {
  // Cadrage, points 1 à 3 ; B1 de K-6d-1. Une administratrice crée une location financée en choisissant son site de livraison
  // parmi ceux du locataire : la liste attend le locataire, propose « Aucun site de livraison » et ses sites, se vide quand le
  // locataire change ; le site part dans la création. La fiche montre le site (adresse ; pays en toutes lettres hors France), la
  // mention « … ni facture de loyer dans Iris. » et la section « Factures au financeur (vente du matériel) », vide. La
  // modification envoie le seul site changé, puis son retrait en null ; l'historique les dit en français. Une facture émise liée
  // ayant copié le site, la correction est refusée (409) et l'écran affiche le refus du serveur tel quel ; la section liste la
  // facture. Lectures écartées : un site proposé d'avance ou gardé d'un autre locataire ; un site renvoyé inchangé ; un retrait en
  // chaîne vide ; un refus recomposé par l'écran ; une fiche ou un historique qui montreraient un identifiant.
  test('location : site de livraison choisi parmi ceux du locataire (vidé au changement de locataire), lu sur la fiche avec la section des factures au financeur, modifié puis retiré (historique en français) ; refus du serveur affiché quand une facture émise l’a copié', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const d = await dossier(a, creerClient, `site ${suffixe}`);
    const autreLocataire = await creerClient(`Autre locataire K6D2 ${suffixe}`, false);
    const siteAutre = await a.envoyer<Site>('post', `/clients/${autreLocataire.id}/sites`, { nom: `Entrepôt K6D2 ${suffixe}`, adresse: '5 quai du Port', codePostal: '76000', ville: 'Rouen' }, 201);
    const administratrice = await a.envoyer<{ id: string }>('post', '/users', { email: `k6d2.admin.${suffixe}@iris.test`, name: `Administratrice K6D2 ${suffixe}`, role: 'ADMIN' });
    const page = await connexion(administratrice);
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

    // 1. Formulaire de création : la liste des sites attend le locataire.
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Nouvelle location financée', exact: true }).click();
    const formulaire = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouvelle location financée' }) });
    await expect(formulaire).toBeVisible();
    await expect(formulaire).toContainText('par une facture hors affaire liée à cette location, depuis l’écran Factures.');
    const site = listeSite(formulaire);
    await expect(site).toBeDisabled();
    expect(await options(site)).toEqual(['Choisissez d’abord le client locataire']);
    await expect(formulaire.getByText(AIDE_SITE, { exact: true })).toBeVisible();
    await choisirClient(formulaire, d.locataire);
    await expect(site).toBeEnabled();
    await expect(site).toHaveValue('');
    expect((await options(site)).sort()).toEqual(['Aucun site de livraison', `${d.siteFr.nom} — Saint-Lô`, `${d.siteBe.nom} — Bruxelles`].sort());
    expect((await options(site))[0], 'option vide en tête').toBe('Aucun site de livraison');
    await site.selectOption(d.siteFr.id);
    // Un autre locataire : la liste repart vide, avec ses seuls sites ; le site choisi ne le suit pas.
    await choisirClient(formulaire, autreLocataire);
    await expect(site).toBeEnabled();
    await expect(site).toHaveValue('');
    expect(await options(site)).toEqual(['Aucun site de livraison', `${siteAutre.nom} — Rouen`]);
    await choisirClient(formulaire, d.locataire);
    await expect(site).toBeEnabled();
    await expect(site).toHaveValue('');
    await site.selectOption(d.siteFr.id);

    const libelle = `Location du copieur K6D2 ${suffixe}`;
    const numeroDossier = `DOS-K6D2-${suffixe}`;
    await selectFinanceur(formulaire).selectOption(d.financeur.id);
    await zone(formulaire, 'Date de début (JJ-MM-AAAA)').fill('15-01-2027');
    await zone(formulaire, 'Libellé').fill(libelle);
    await zone(formulaire, 'Numéro de dossier chez le financeur').fill(numeroDossier);
    await zone(formulaire, 'Durée de la location (mois)').fill('36');
    await liste(formulaire, 'Périodicité des loyers').selectOption({ label: 'Mensuelle' });
    await liste(formulaire, 'Terme des loyers').selectOption({ label: 'À échoir' });
    const reponseCreation = page.waitForResponse((r) => cheminDe(r.request()) === '/api/contrats-recurrents' && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Créer la location', exact: true }).click();
    const creation = await reponseCreation;
    expect(creation.status(), await creation.text()).toBe(201);
    expect(creation.request().postDataJSON()).toEqual({
      type: 'LOCATION', clientId: d.locataire.id, financeurId: d.financeur.id, dateDebut: '15-01-2027', libelle, numeroDossier, loyerHt: null,
      periodiciteFacturationMois: '1', terme: 'A_ECHOIR', dureeEngagementMois: '36', siteLivraisonId: d.siteFr.id,
    });
    const cree = await creation.json() as Location;
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${cree.id}`);
    expect((await a.lire<Location>(`/contrats-recurrents/${cree.id}`)).siteLivraisonId, 'site relu par l’API').toBe(d.siteFr.id);

    // 2. Fiche : le site, la mention des loyers, la section des factures au financeur (vide).
    const adresseFr = `${d.siteFr.nom} — 8 allée des Travaux, Porte 2, 50000 Saint-Lô`;
    const adresseBe = `${d.siteBe.nom} — 12 rue du Chantier, 1000 Bruxelles, Belgique`;
    await expect(valeurFiche(page, 'Site de livraison')).toHaveText(adresseFr);
    await expect(page.getByText(MENTION, { exact: true })).toBeVisible();
    const section = sectionFactures(page);
    await expect(section.getByRole('heading', { level: 2 })).toHaveText(TITRE_FACTURES);
    await expect(section).toContainText(AIDE_FACTURES);
    await expect(section.getByText(AUCUNE_FACTURE, { exact: true })).toBeVisible();

    // 3. Modification : le seul site changé part, avec le motif et la version lue.
    const edition = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier la location financée' }) });
    const modifierSite = async (siteId: string, motif: string) => {
      await page.getByRole('button', { name: 'Modifier', exact: true }).click();
      await expect(edition).toBeVisible();
      await expect(listeSite(edition)).toBeEnabled();
      await listeSite(edition).selectOption(siteId);
      await zone(edition, 'Motif (obligatoire)').fill(motif);
      const reponse = page.waitForResponse((r) => cheminDe(r.request()) === `/api/contrats-recurrents/${cree.id}` && r.request().method() === 'PATCH');
      await edition.getByRole('button', { name: 'Enregistrer les modifications', exact: true }).click();
      return reponse;
    };
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    await expect(listeSite(edition)).toHaveValue(d.siteFr.id);
    expect((await options(listeSite(edition))).sort()).toEqual(['Aucun site de livraison', `${d.siteFr.nom} — Saint-Lô`, `${d.siteBe.nom} — Bruxelles`].sort());
    await edition.getByRole('button', { name: 'Fermer', exact: true }).click();
    const versBe = await modifierSite(d.siteBe.id, `Livraison à l’agence belge K6D2 ${suffixe}`);
    expect(versBe.status(), await versBe.text()).toBe(200);
    expect(Object.keys(versBe.request().postDataJSON()).sort()).toEqual(['expectedUpdatedAt', 'motif', 'siteLivraisonId']);
    expect(versBe.request().postDataJSON().siteLivraisonId).toBe(d.siteBe.id);
    await expect(edition).toHaveCount(0);
    await expect(valeurFiche(page, 'Site de livraison')).toHaveText(adresseBe);
    const retrait = await modifierSite('', `Site de livraison à confirmer K6D2 ${suffixe}`);
    expect(retrait.status(), await retrait.text()).toBe(200);
    expect(retrait.request().postDataJSON()).toMatchObject({ siteLivraisonId: null });
    expect(Object.keys(retrait.request().postDataJSON()).sort()).toEqual(['expectedUpdatedAt', 'motif', 'siteLivraisonId']);
    await expect(valeurFiche(page, 'Site de livraison')).toHaveText('Non renseigné');
    expect((await a.lire<Location>(`/contrats-recurrents/${cree.id}`)).siteLivraisonId, 'site retiré, relu par l’API').toBeNull();
    await expect(historique(page)).toContainText(`Site de livraison : ${d.siteFr.nom} → ${d.siteBe.nom}`);
    await expect(historique(page)).toContainText(`Site de livraison : ${d.siteBe.nom} → Non renseigné`);
    expect((await historique(page).textContent()) ?? '').not.toMatch(new RegExp(`${d.siteFr.id}|${d.siteBe.id}|siteLivraison|[{}]`));

    // 4. Le site renseigné de nouveau, une facture liée émise l'a copié : la correction est refusée, l'écran affiche le refus.
    await a.envoyer('patch', `/contrats-recurrents/${cree.id}`, { siteLivraisonId: d.siteFr.id, motif: `Site renseigné par l’API K6D2 ${suffixe}` });
    const facture = await brouillonApi(a, d.clientFinanceur, `Vente du copieur K6D2 ${suffixe}`, cree.id);
    const emise = await a.envoyer<Piece>('post', `/factures/${facture.id}/emettre`);
    expect(emise.numero, 'facture numérotée').toBeTruthy();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(valeurFiche(page, 'Site de livraison')).toHaveText(adresseFr);
    await expect(section.getByRole('listitem')).toHaveText([`Facture ${emise.numero} · Émise · ${dateDuJour()}`]);
    await expect(section.getByText(AUCUNE_FACTURE)).toHaveCount(0);
    const refus = await modifierSite(d.siteBe.id, `Correction refusée K6D2 ${suffixe}`);
    expect(refus.status(), await refus.text()).toBe(409);
    await expect(edition.getByText(REFUS_SITE_COPIE, { exact: true })).toBeVisible();
    await expect(edition).toBeVisible();
    expect((await a.lire<Location>(`/contrats-recurrents/${cree.id}`)).siteLivraisonId, 'site inchangé après le refus').toBe(d.siteFr.id);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });

  // Cadrage, points 4, 5 (lecture d'une pièce émise) et 8 ; choix par défaut 2 et 4. Sur un nouveau brouillon hors affaire, la
  // liste « Location financée (facultatif) » ne paraît que pour le financeur d'une location : rien pour un autre client ; elle
  // propose « Aucune location » et ses locations non annulées, avec leur état (terminée, sans site) ; un autre client la remet à
  // zéro. Le brouillon lié à une location qui a un site part avec `locationFinanceeId`, ne porte aucun rappel et s'émet sans
  // confirmation. La pièce émise dit sa location en lecture dans l'en-tête et dans « Origine de la facture », dont le lien mène à
  // la fiche de la location, qui liste la facture. Lectures écartées : une liste pour tout client ; une location annulée proposée ;
  // un choix gardé d'un client à l'autre ; une confirmation sans rappel ; un lien perdu à l'émission.
  test('facture au financeur : la liste « Location financée » ne paraît que pour le financeur (sans location annulée, états lisibles, remise à zéro au changement de client) ; brouillon lié à une location avec site, sans rappel, émis sans confirmation ; en-tête, origine et fiche de la location le relient', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const d = await dossier(a, creerClient, `liste ${suffixe}`);
    const ordinaire = await creerClient(`Client ordinaire K6D2 ${suffixe}`);
    const avecSite = await creerLocation(a, d, `Copieurs K6D2 avec site ${suffixe}`, { siteLivraisonId: d.siteFr.id });
    const sansSite = await creerLocation(a, d, `Traceur K6D2 sans site ${suffixe}`);
    const annulee = await creerLocation(a, d, `Plotter K6D2 annulé ${suffixe}`);
    await changerStatut(a, annulee.id, 'ANNULE');
    // Terminée sans site : état hérité (la clôture sans site est refusée depuis le 26-12-2026), posé en mode réplica.
    const terminee = await creerLocation(a, d, `Scanner K6D2 clôturé ${suffixe}`);
    await clotureHeritee(terminee.id);
    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    const { releves } = dialogues(page);
    const requetes: Request[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/')) requetes.push(r); });

    await ouvrirFactures(page);
    const formulaire = await nouveauBrouillon(page);
    const choix = liste(formulaire, LISTE_LOCATION);
    // Client sans location : aucune liste.
    expect((await (await choisirClientDuBrouillon(page, formulaire, ordinaire)).status())).toBe(200);
    await page.waitForLoadState('networkidle');
    await expect(choix).toHaveCount(0);
    // Le financeur : « Aucune location », puis ses locations non annulées, les plus récentes d'abord, avec leur état.
    await choisirClientDuBrouillon(page, formulaire, d.clientFinanceur);
    await expect(choix).toBeVisible();
    await expect(choix).toHaveValue('');
    expect(await options(choix)).toEqual([
      'Aucune location', `${lisible(terminee, d.locataire)} (terminé, sans site de livraison)`, `${lisible(sansSite, d.locataire)} (sans site de livraison)`, lisible(avecSite, d.locataire),
    ]);
    await expect(formulaire.getByText(AIDE_LISTE_LOCATION, { exact: true })).toBeVisible();
    await choix.selectOption(avecSite.id);
    // Un autre client retire la liste ; le financeur de nouveau : la liste repart sans choix.
    await choisirClientDuBrouillon(page, formulaire, ordinaire);
    await page.waitForLoadState('networkidle');
    await expect(choix).toHaveCount(0);
    await choisirClientDuBrouillon(page, formulaire, d.clientFinanceur);
    await expect(choix).toBeVisible();
    await expect(choix).toHaveValue('');
    await choix.selectOption(avecSite.id);

    const motif = `Vente des copieurs K6D2 ${suffixe}`;
    await formulaire.locator('input[name="motifHorsAffaire"]').fill(motif);
    await formulaire.getByRole('textbox', { name: 'Désignation ligne 1' }).fill(`Copieurs du siège K6D2 ${suffixe}`);
    await formulaire.getByRole('combobox', { name: 'Nature ligne 1' }).selectOption('ARTICLE');
    await formulaire.getByRole('textbox', { name: 'Prix unitaire HT ligne 1' }).fill('1500');
    const reponseCreation = page.waitForResponse((r) => cheminDe(r.request()) === '/api/factures' && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
    const creation = await reponseCreation;
    expect(creation.status(), await creation.text()).toBe(201);
    expect(creation.request().postDataJSON()).toMatchObject({ clientId: d.clientFinanceur.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, locationFinanceeId: avecSite.id });
    const brouillon = await creation.json() as Piece;
    expect((await pieceApi(a, brouillon.id)).locationFinanceeId, 'lien relu par l’API').toBe(avecSite.id);

    // Brouillon lié à une location avec site : aucun rappel, ni dans la liste ni dans l'en-tête ; le choix y est repris.
    await expect(page.getByText(/^Brouillon créé/)).toBeVisible();
    const ligne = await ligneDe(page, d.clientFinanceur.raisonSociale, motif);
    await expect(sousOrigine(ligne).filter({ hasText: DEBUT_RAPPELS })).toHaveCount(0);
    const panneau = await ouvrirEnTete(ligne, 'la facture');
    await expect(liste(panneau, LISTE_LOCATION)).toHaveValue(avecSite.id);
    await expect(panneau.getByText(DEBUT_RAPPELS)).toHaveCount(0);
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

    // Émission sans confirmation (aucun rappel).
    const reponseEmission = page.waitForResponse((r) => cheminDe(r.request()) === `/api/factures/${brouillon.id}/emettre` && r.request().method() === 'POST');
    await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
    const emission = await reponseEmission;
    expect(emission.status(), await emission.text()).toBe(200);
    expect(releves, 'aucune confirmation sans rappel').toEqual([]);
    const emise = await emission.json() as Piece;
    await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
    expect(await pieceApi(a, brouillon.id)).toMatchObject({ statut: 'EMISE', locationFinanceeId: avecSite.id });

    // Pièce émise : la location en lecture dans l'en-tête, sans liste.
    const ligneEmise = await ligneDe(page, d.clientFinanceur.raisonSociale, emise.numero!);
    const panneauEmise = await ouvrirEnTete(ligneEmise, `la facture ${emise.numero}`);
    await expect(panneauEmise.locator('p').filter({ hasText: /^Location financée : / })).toHaveText(`Location financée : ${lisible(avecSite, d.locataire)}`);
    await expect(liste(panneauEmise, LISTE_LOCATION)).toHaveCount(0);
    await panneauEmise.getByRole('button', { name: 'Fermer', exact: true }).click();
    // « Origine de la facture » : lien vers la fiche de la location, dossier et locataire.
    await ligneEmise.getByRole('button', { name: 'Voir l’origine', exact: true }).click();
    const origine = page.getByRole('region', { name: 'Origine de la facture', exact: true });
    const ligneOrigine = origine.locator('p').filter({ hasText: /^Location financée :/ });
    await expect(ligneOrigine).toHaveText(`Location financée : ${avecSite.libelle} — dossier n° ${avecSite.numeroDossier} — locataire ${d.locataire.raisonSociale}`);
    const lien = ligneOrigine.getByRole('link', { name: avecSite.libelle, exact: true });
    await expect(lien).toHaveAttribute('href', `/contrats-recurrents/${avecSite.id}`);
    await lien.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${avecSite.id}`);
    await expect(sectionFactures(page).getByRole('listitem')).toHaveText([`Facture ${emise.numero} · Émise · ${dateDuJour()}`]);
    expect(requetes.filter((r) => r.method() !== 'GET').map((r) => `${r.method()} ${cheminDe(r)}`), 'écritures de l’écran').toEqual([
      'POST /api/factures', `POST /api/factures/${brouillon.id}/emettre`,
    ]);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });

  // Cadrage, points 5 et 6 ; R-1055-1, point 2 ; choix par défaut 3, et, depuis la réponse de Nelson du 26-12-2026 à CE-1055-1,
  // refus de l'émission d'une facture B ou M liée à une location sans site. Un brouillon lié à une location sans site porte le
  // rappel « Adresse de livraison absente… » sous l'origine et dans l'en-tête ; « Émettre » y affiche le refus du serveur en tête
  // de page, sans confirmation ni requête, et la fiche de la location liste ce brouillon. Un brouillon du financeur non lié porte
  // le rappel du lien, que « Émettre » reprend dans la confirmation : refusée, aucune requête d'émission, la pièce reste
  // brouillon ; acceptée, la pièce est émise, sans rappel. Dans l'en-tête d'un brouillon, la location se change puis se retire
  // avec « Enregistrer l'en-tête » (clé `locationFinanceeId`, null pour « Aucune location », avec les autres champs changés) ; le
  // rappel suit. Lectures écartées : un rappel tu à l'émission ; une émission malgré le refus ; une confirmation demandée pour
  // une émission que le serveur refuserait ; un texte recomposé ; un retrait envoyé en chaîne vide ; un lien qui ne partirait pas
  // avec les autres champs.
  test('location sans site : rappel sous l’origine et dans l’en-tête, émission refusée en tête de page sans confirmation (brouillon listé sur la fiche) ; rappel du lien repris dans la confirmation de l’émission (refusée : rien n’est émis ; acceptée : émise) ; lien changé puis retiré dans l’en-tête du brouillon, le rappel suit', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const d = await dossier(a, creerClient, `rappel ${suffixe}`);
    const avecSite = await creerLocation(a, d, `Copieurs K6D2 avec site ${suffixe}`, { siteLivraisonId: d.siteFr.id });
    const sansSite = await creerLocation(a, d, `Traceur K6D2 sans site ${suffixe}`);
    const motifSansSite = `Vente du traceur K6D2 ${suffixe}`;
    const motifNonLie = `Vente sans lien K6D2 ${suffixe}`;
    const motifConfirme = `Vente confirmée sans lien K6D2 ${suffixe}`;
    const fSansSite = await brouillonApi(a, d.clientFinanceur, motifSansSite, sansSite.id);
    const fNonLie = await brouillonApi(a, d.clientFinanceur, motifNonLie);
    const fConfirme = await brouillonApi(a, d.clientFinanceur, motifConfirme);
    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    const { releves, decisions } = dialogues(page);
    const requetes: Request[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/')) requetes.push(r); });

    // Rappels sous l'origine et dans l'en-tête.
    await ouvrirFactures(page);
    let ligne = await ligneDe(page, d.clientFinanceur.raisonSociale, motifSansSite);
    await expect(sousOrigine(ligne).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_SITE]);
    const ligneNonLie = await ligneDe(page, d.clientFinanceur.raisonSociale, motifNonLie);
    await expect(sousOrigine(ligneNonLie).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_LIEN]);
    let panneau = await ouvrirEnTete(ligne, 'la facture');
    await expect(panneau.getByText(SANS_SITE, { exact: true })).toBeVisible();
    await expect(liste(panneau, LISTE_LOCATION)).toHaveValue(sansSite.id);
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

    // CE-1055-1 : brouillon B lié sans site, « Émettre » affiche le refus du serveur en tête de page, sans confirmation ni requête.
    await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
    await expect(refusEnTete(page)).toHaveText(REFUS_SANS_SITE);
    await page.waitForLoadState('networkidle');
    expect(releves, 'aucune confirmation pour une émission refusée').toEqual([]);
    expect(requetes.filter((r) => cheminDe(r).endsWith('/emettre')), 'aucune demande d’émission').toEqual([]);
    expect((await pieceApi(a, fSansSite.id)).statut, 'toujours brouillon').toBe('BROUILLON');
    await expect(sousOrigine(ligne).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_SITE]);

    // Rappel du lien : confirmation refusée, aucune émission.
    const ligneConfirme = await ligneDe(page, d.clientFinanceur.raisonSociale, motifConfirme);
    await expect(sousOrigine(ligneConfirme).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_LIEN]);
    decisions.push('refuser');
    await ligneConfirme.getByRole('button', { name: 'Émettre', exact: true }).click();
    await expect.poll(() => releves.length).toBe(1);
    expect(releves[0]).toEqual({ type: 'confirm', message: `${SANS_LIEN}\n\n${QUESTION_EMISSION}` });
    await page.waitForLoadState('networkidle');
    expect(requetes.filter((r) => cheminDe(r).endsWith('/emettre')), 'aucune demande d’émission après le refus').toEqual([]);
    expect((await pieceApi(a, fConfirme.id)).statut, 'toujours brouillon').toBe('BROUILLON');
    await expect(sousOrigine(ligneConfirme).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_LIEN]);

    // Confirmation acceptée : émise et figée, sans rappel ; le refus précédent est effacé.
    decisions.push('accepter');
    const reponseEmission = page.waitForResponse((r) => cheminDe(r.request()) === `/api/factures/${fConfirme.id}/emettre` && r.request().method() === 'POST');
    await ligneConfirme.getByRole('button', { name: 'Émettre', exact: true }).click();
    const emission = await reponseEmission;
    expect(emission.status(), await emission.text()).toBe(200);
    expect(releves).toHaveLength(2);
    expect(releves[1].message).toBe(`${SANS_LIEN}\n\n${QUESTION_EMISSION}`);
    const emise = await emission.json() as Piece;
    await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
    await expect(refusEnTete(page)).toHaveCount(0);
    expect((await pieceApi(a, fConfirme.id)).statut).toBe('EMISE');
    const ligneEmise = await ligneDe(page, d.clientFinanceur.raisonSociale, emise.numero!);
    await expect(ligneEmise.getByText(DEBUT_RAPPELS)).toHaveCount(0);

    // En-tête d'un brouillon : la location changée, puis retirée, puis posée avec un autre champ ; le rappel suit.
    ligne = await ligneDe(page, d.clientFinanceur.raisonSociale, motifNonLie);
    panneau = await ouvrirEnTete(ligne, 'la facture');
    const choix = liste(panneau, LISTE_LOCATION);
    await expect(choix).toHaveValue('');
    await expect(panneau.getByText(SANS_LIEN, { exact: true })).toBeVisible();
    const enregistrer = async (quoi: string) => {
      const reponse = page.waitForResponse((r) => cheminDe(r.request()) === `/api/factures/${fNonLie.id}/brouillon` && r.request().method() === 'PATCH');
      await panneau.getByRole('button', { name: 'Enregistrer l’en-tête', exact: true }).click();
      const res = await reponse;
      expect(res.status(), `${quoi} : ${await res.text()}`).toBe(200);
      await expect(panneau.getByRole('status')).toContainText('En-tête enregistré.');
      return res.request().postDataJSON();
    };
    await choix.selectOption(sansSite.id);
    expect(await enregistrer('lien posé')).toEqual({ locationFinanceeId: sansSite.id });
    expect((await pieceApi(a, fNonLie.id)).locationFinanceeId).toBe(sansSite.id);
    await expect(sousOrigine(ligne).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_SITE]);
    await expect(panneau.getByText(SANS_SITE, { exact: true })).toBeVisible();
    await expect(choix).toHaveValue(sansSite.id);
    await choix.selectOption('');
    expect(await enregistrer('lien retiré')).toEqual({ locationFinanceeId: null });
    expect((await pieceApi(a, fNonLie.id)).locationFinanceeId).toBeNull();
    await expect(sousOrigine(ligne).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_LIEN]);
    await expect(choix).toHaveValue('');
    await choix.selectOption(avecSite.id);
    await panneau.getByRole('textbox', { name: 'Référence du bon de commande', exact: true }).fill(`BC-K6D2-${suffixe}`);
    expect(await enregistrer('lien et référence')).toEqual({ referenceAchat: `BC-K6D2-${suffixe}`, locationFinanceeId: avecSite.id });
    expect((await pieceApi(a, fNonLie.id)).locationFinanceeId).toBe(avecSite.id);
    await expect(sousOrigine(ligne).filter({ hasText: DEBUT_RAPPELS })).toHaveCount(0);
    await expect(panneau.getByText(DEBUT_RAPPELS)).toHaveCount(0);

    // Fiche de la location sans site : le brouillon refusé y est listé, l'autre brouillon n'y est plus lié.
    await page.goto(`/contrats-recurrents/${sansSite.id}`, { waitUntil: 'networkidle' });
    await expect(sectionFactures(page).getByRole('listitem')).toHaveText([`Facture sans numéro · Brouillon · ${dateDuJour()}`]);
    await expect(valeurFiche(page, 'Site de livraison')).toHaveText('Non renseigné');
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });

  // Cadrage, point 4 ; choix par défaut 1 de #1049 (registre et factures : administration et assistante technique). Une
  // assistante technique crée le brouillon lié depuis l'écran ; sa location étant sans site, « Émettre » affiche le refus du
  // serveur (CE-1055-1), sans confirmation ; sans location choisie, `locationFinanceeId` ne part pas, le brouillon porte le rappel
  // du lien, et « Émettre » demande confirmation en le reprenant. Un compte qui
  // recevrait 403 du registre (simulé : aucun type de compte ne gère les factures sans le registre) ne voit aucune liste ni
  // erreur ; une autre panne de lecture s'affiche. Lectures écartées : une liste réservée à l'administration ; une clé envoyée vide
  // ou nulle sans choix ; une erreur affichée pour un refus de droits ; une panne tue.
  test('assistante technique : brouillon lié à une location sans site créé depuis l’écran, émission refusée en tête de page sans confirmation ; sans choix, aucune clé envoyée, rappel du lien repris dans la confirmation ; sans accès au registre (403 simulé), aucune liste ni erreur ; autre panne de lecture affichée', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const d = await dossier(a, creerClient, `assistante ${suffixe}`);
    const sansSite = await creerLocation(a, d, `Traceur K6D2 assistante ${suffixe}`);
    const assistante = await a.envoyer<{ id: string }>('post', '/users', { email: `k6d2.at.${suffixe}@iris.test`, name: `Assistante K6D2 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
    const page = await connexion(assistante);
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    const { releves, decisions } = dialogues(page);

    await ouvrirFactures(page);
    let formulaire = await nouveauBrouillon(page);
    await choisirClientDuBrouillon(page, formulaire, d.clientFinanceur);
    const choix = liste(formulaire, LISTE_LOCATION);
    await expect(choix).toBeVisible();
    expect(await options(choix)).toEqual(['Aucune location', `${lisible(sansSite, d.locataire)} (sans site de livraison)`]);
    await choix.selectOption(sansSite.id);
    const motif = `Vente du traceur par l’assistante K6D2 ${suffixe}`;
    await formulaire.locator('input[name="motifHorsAffaire"]').fill(motif);
    await formulaire.getByRole('textbox', { name: 'Désignation ligne 1' }).fill(`Traceur K6D2 ${suffixe}`);
    await formulaire.getByRole('combobox', { name: 'Nature ligne 1' }).selectOption('ARTICLE');
    await formulaire.getByRole('textbox', { name: 'Prix unitaire HT ligne 1' }).fill('900');
    const reponseCreation = page.waitForResponse((r) => cheminDe(r.request()) === '/api/factures' && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
    const creation = await reponseCreation;
    expect(creation.status(), await creation.text()).toBe(201);
    expect(creation.request().postDataJSON()).toMatchObject({ locationFinanceeId: sansSite.id });
    const brouillon = await creation.json() as Piece;
    const ligne = await ligneDe(page, d.clientFinanceur.raisonSociale, motif);
    await expect(sousOrigine(ligne).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_SITE]);
    // CE-1055-1 : le refus du serveur en tête de page, sans confirmation.
    await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
    await expect(refusEnTete(page)).toHaveText(REFUS_SANS_SITE);
    await page.waitForLoadState('networkidle');
    expect(releves, 'aucune confirmation pour une émission refusée').toEqual([]);
    expect((await pieceApi(a, brouillon.id)).statut, 'refus : toujours brouillon').toBe('BROUILLON');

    // Sans choix (« Aucune location ») : la clé est absente du corps ; le brouillon porte le rappel du lien.
    formulaire = await nouveauBrouillon(page);
    await choisirClientDuBrouillon(page, formulaire, d.clientFinanceur);
    await expect(liste(formulaire, LISTE_LOCATION)).toHaveValue('');
    const motifSansLien = `Vente sans lien par l’assistante K6D2 ${suffixe}`;
    await formulaire.locator('input[name="motifHorsAffaire"]').fill(motifSansLien);
    await formulaire.getByRole('textbox', { name: 'Désignation ligne 1' }).fill(`Accessoires K6D2 ${suffixe}`);
    await formulaire.getByRole('combobox', { name: 'Nature ligne 1' }).selectOption('ARTICLE');
    await formulaire.getByRole('textbox', { name: 'Prix unitaire HT ligne 1' }).fill('120');
    const reponseSansLien = page.waitForResponse((r) => cheminDe(r.request()) === '/api/factures' && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
    const sansLien = await reponseSansLien;
    expect(sansLien.status(), await sansLien.text()).toBe(201);
    expect(Object.prototype.hasOwnProperty.call(sansLien.request().postDataJSON(), 'locationFinanceeId'), 'aucune location choisie : clé absente').toBe(false);
    const pieceSansLien = await sansLien.json() as Piece;
    expect((await pieceApi(a, pieceSansLien.id)).locationFinanceeId).toBeNull();
    const ligneSansLien = await ligneDe(page, d.clientFinanceur.raisonSociale, motifSansLien);
    await expect(sousOrigine(ligneSansLien).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_LIEN]);
    // Le rappel du lien est repris dans la confirmation de l'émission ; refusée, la pièce reste brouillon.
    decisions.push('refuser');
    await ligneSansLien.getByRole('button', { name: 'Émettre', exact: true }).click();
    await expect.poll(() => releves.length).toBe(1);
    expect(releves[0].message).toBe(`${SANS_LIEN}\n\n${QUESTION_EMISSION}`);
    expect((await pieceApi(a, pieceSansLien.id)).statut, 'confirmation refusée : toujours brouillon').toBe('BROUILLON');

    // Registre refusé (403 simulé) : aucune liste, aucune erreur.
    const registre = (url: URL) => url.pathname === '/api/contrats-recurrents';
    await page.route(registre, (route) => route.fulfill({ status: 403, json: { error: 'Accès réservé à l’administration et à l’assistante technique.' } }));
    formulaire = await nouveauBrouillon(page);
    expect((await (await choisirClientDuBrouillon(page, formulaire, d.clientFinanceur)).status())).toBe(403);
    await page.waitForLoadState('networkidle');
    await expect(liste(formulaire, LISTE_LOCATION)).toHaveCount(0);
    await expect(formulaire.getByText('Accès réservé à l’administration et à l’assistante technique.')).toHaveCount(0);
    await expect(formulaire.getByText('Lecture des locations financées impossible.')).toHaveCount(0);
    // Autre panne : l'erreur s'affiche (message par défaut sans corps lisible).
    await page.unroute(registre);
    await page.route(registre, (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'panne' }));
    await formulaire.getByRole('button', { name: 'Annuler', exact: true }).click();
    formulaire = await nouveauBrouillon(page);
    expect((await (await choisirClientDuBrouillon(page, formulaire, d.clientFinanceur)).status())).toBe(500);
    await expect(formulaire.getByRole('alert').filter({ hasText: 'Lecture des locations financées impossible.' })).toBeVisible();
    await expect(liste(formulaire, LISTE_LOCATION)).toHaveCount(0);
    await page.unroute(registre);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });
});
