import { randomInt } from 'node:crypto';
import type { Locator, Page, Request } from '@playwright/test';
import { test, expect, choisirClient } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot K-6b : écrans des financeurs et de la location financée (suite de K-6a, #1050, partie serveur). Cadrage de l'issue #1049 et
// réponses de Nelson du 25-12-2026 (commentaire 8074960371), mot pour mot :
//  - 19:45:59 UTC, « Quand un financeur loue le matériel à votre client, qui facture les loyers ? » : « Le financeur » ;
//  - 19:46:05 UTC, « Que faut-il voir d'une location financée dans Iris ? » : « L'essentiel du contrat ».
// Lectures retenues (même commentaire) : type LOCATION du registre, financeur obligatoire ; suivi de l'essentiel (financeur, numéro
// de dossier, début, durée, date de fin, loyer et périodicité indicatifs) ; aucune facture de loyer, aucun calendrier des loyers,
// ni augmentation, ni remise, ni résiliation, ni information avant reconduction. Choix par défaut de #1049, à confirmer : 1 droits
// du registre (administration et assistante technique) ; 2 libellés ; 3 financeur lié à une fiche client, désactivable, qui reste
// sur ses contrats ; 4 financeur figé ; 8 clôture motivée à tout moment. Condition C-K6-1 de l'avis de l'expert-comptable : le loyer
// affiché est indicatif. Points N-1 à N-4 de l'issue de suivi #1051 : type et historique lisibles, date de fin dans la liste, loyer
// envoyé avec une périodicité changée (le serveur l'exige), libellé « Financeurs des locations financées ».
//
// Parcours critique, dans Chromium. Un administrateur ouvre « Contrats récurrents », ajoute un financeur depuis sa fiche client
// (section « Financeurs des locations financées »), crée une location financée (aucune valeur proposée), la voit dans le registre
// (financeur, dossier, début et fin en JJ-MM-AAAA, sans facturation) et sur sa fiche (loyer au format français « … € HT par
// mois », mention indicative, aucune section de lignes, d'échéancier, de résiliation, de reconduction ni de maintenance, et aucune
// requête de ces sections) ; la modifie avec un motif (numéro de dossier, périodicité et loyer ; puis la seule périodicité, le
// loyer en place part avec elle) et lit l'historique en français ; désactive le financeur (il disparaît de la liste du formulaire de
// création, et la fiche le dit désactivé) ; clôture la location, une fois son site de livraison posé par l'API (refus de la
// clôture sans site, réponse de Nelson du 26-12-2026 : « Refuser la clôture sans adresse »). Une assistante technique fait le même chemin court : financeur,
// location sans loyer, registre et fiche. Chaque écriture est relue par l'API. Aucune donnée d'un autre fichier n'est lue : chaque
// test crée ses clients, ses comptes et ses financeurs, nommés d'un suffixe propre.

const NBSP = '\u00a0'; // espace insécable d'Intl avant « € »
const NNBSP = '\u202f'; // espace fine insécable d'Intl, séparateur des milliers en fr-FR
// Lot K-6d-2 (N-D de #1056) : « ni facture de loyer dans Iris », la vente du matériel au financeur se facturant dans Iris depuis K-6d.
const MENTION = 'Les loyers sont facturés au client par le financeur : cette location n’a ni lignes de prix, ni échéancier, ni facture de loyer dans Iris.';
const AIDE_LOYER = 'Indicatif, par période : les loyers sont facturés au client par le financeur, pas par Iris.';
const SECTIONS_ABSENTES = ['Lignes de prix', 'Échéancier de facturation (prévisionnel)', 'Information avant reconduction', 'Confirmation de la résiliation au client', 'Contrat de maintenance rattaché'];
const ACTIONS_ABSENTES = ['Noter une résiliation', 'Modifier l’augmentation annuelle', 'Ajouter une ligne', 'Rattacher', 'Annuler la résiliation'];
const OPTIONS_ABSENTES = ['Engagement', 'Reconduction tacite', 'Préavis de résiliation', 'Durée de chaque reconduction', 'Client consommateur ou non-professionnel', 'Périodicité de facturation', 'Remise pour paiement d’avance', 'Augmentation annuelle'];

type Compte = { id: string };
type Financeur = { id: string; actif: boolean; client: { id: string; raisonSociale: string }; _count?: { contratsRecurrents: number } };
type Location = { id: string; type: string; statut: string; libelle: string; numeroDossier: string | null; loyerHt: number | null; periodiciteFacturationMois: number; dateFinLocation: string | null; financeurId: string };

// Champs par leur libellé (les listes sont des combobox nommées par leur libellé, sans l'option choisie).
const liste = (portee: Page | Locator, nom: string) => portee.getByRole('combobox', { name: nom, exact: true });
const zone = (portee: Page | Locator, nom: string | RegExp) => portee.getByRole('textbox', typeof nom === 'string' ? { name: nom, exact: true } : { name: nom });
const champLoyer = (portee: Locator) => zone(portee, /^Loyer indicatif HT \(facultatif, €\)/);
// Liste des financeurs : son libellé englobe aussi l'aide « Aucun financeur actif… » quand la liste est vide, d'où un repérage par
// le début du libellé plutôt que par le nom exact.
const selectFinanceur = (portee: Locator) => portee.locator('label').filter({ hasText: /^Financeur/ }).locator('select');
const valeurs = (portee: Locator) => portee.evaluate((racine) => [...racine.querySelectorAll('input, select')].map((e) => [(e as HTMLInputElement).name || e.closest('label')?.firstChild?.textContent?.trim() || e.id, (e as HTMLInputElement).value]));
const options = (champ: Locator) => champ.locator('option').evaluateAll((items) => items.map((o) => (o.textContent || '').trim()));
// Fiche : couples terme, valeur de la liste de définitions.
const lignesFiche = (page: Page) => page.locator('dl').first().evaluate((dl) => [...dl.querySelectorAll(':scope > div')].map((d) => [d.querySelector('dt')?.textContent?.trim() ?? '', d.querySelector('dd')?.textContent?.trim() ?? ''] as [string, string]));
const valeurFiche = (page: Page, terme: string) => page.locator('dl').first().locator(':scope > div').filter({ has: page.getByText(terme, { exact: true }) }).locator('dd');
const euros = (texte: string) => texte.replace(/_/g, NNBSP).replace(/ €/g, `${NBSP}€`);
const cheminDe = (r: Request) => new URL(r.url()).pathname;

function outils(request: import('@playwright/test').APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const envoyer = async (methode: 'post' | 'patch', path: string, data?: object) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json();
  };
  const lire = async (path: string) => {
    const reponse = await request.get(`${api}${path}`, { headers });
    expect(reponse.ok(), `${path} : ${reponse.status()}`).toBeTruthy();
    return reponse.json();
  };
  return { envoyer, lire };
}

// Ajout d'un financeur depuis la section de l'écran : sa fiche client choisie par la recherche, POST /api/financeurs relu.
async function ajouterFinanceur(page: Page, client: { id: string; raisonSociale: string }) {
  const section = page.getByRole('region', { name: 'Financeurs des locations financées' });
  await section.getByRole('button', { name: 'Ajouter un financeur', exact: true }).click();
  const formulaire = section.locator('form');
  await expect(formulaire).toBeVisible();
  await expect(formulaire.getByLabel('Fiche client du financeur')).toHaveValue('');
  await choisirClient(formulaire, client);
  const reponse = page.waitForResponse((r) => cheminDe(r.request()) === '/api/financeurs' && r.request().method() === 'POST');
  await formulaire.getByRole('button', { name: 'Ajouter le financeur', exact: true }).click();
  const res = await reponse;
  expect(res.status(), await res.text()).toBe(201);
  expect(res.request().postDataJSON()).toEqual({ clientId: client.id });
  await expect(formulaire).toHaveCount(0);
  const ligne = section.getByRole('listitem').filter({ hasText: client.raisonSociale });
  await expect(ligne).toContainText('Actif · 0 location');
  await expect(ligne.getByRole('button', { name: 'Désactiver', exact: true })).toBeVisible();
  return { section, ligne, financeur: await res.json() as Financeur };
}

test('location financée : l’administration ajoute un financeur depuis sa fiche client, crée une location sans valeur proposée, la lit au registre et sur sa fiche (JJ-MM-AAAA, loyer « … € HT par mois » indicatif, ni lignes, ni échéancier, ni résiliation, ni reconduction, ni maintenance), la modifie avec un motif (historique en français), désactive le financeur (retiré du formulaire de création) et clôture la location', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  const { envoyer, lire } = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const locataire = await creerClient(`locataire K6B ${suffixe}`);
  const clientFinanceur = await creerClient(`Financement K6B ${suffixe}`);
  const administrateur = await envoyer('post', '/users', { email: `k6b.admin.${suffixe}@iris.test`, name: `Administrateur K6B ${suffixe}`, role: 'ADMIN' }) as Compte;
  const page = await connexion(administrateur);
  // Requêtes envoyées par l'écran : écritures (contrôle des corps, et aucune sur un refus de l'écran) et lectures (aucune
  // section de facturation demandée pour une location).
  const requetes: Request[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) requetes.push(r); });

  // 1. Registre : la section des financeurs, titrée « Financeurs des locations financées » (N-4 de #1051).
  await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Contrats récurrents' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Financeurs des locations financées' })).toBeVisible();

  // 2. Ajout du financeur depuis sa fiche client.
  const { section, ligne: ligneFinanceur, financeur } = await ajouterFinanceur(page, clientFinanceur);
  expect((await lire('/financeurs') as Financeur[]).find((f) => f.id === financeur.id), 'financeur relu par l’API').toMatchObject({ actif: true, client: { id: clientFinanceur.id, raisonSociale: clientFinanceur.raisonSociale } });

  // 3. Nouvelle location financée : treize champs (dont le site de livraison, lot K-6d-2, et le commercial, sous-lot I-4a), aucun prérempli (« pas de valeurs par
  // defaut ») ; le financeur ajouté est proposé.
  await page.getByRole('button', { name: 'Nouvelle location financée', exact: true }).click();
  const formulaire = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouvelle location financée' }) });
  await expect(formulaire).toBeVisible();
  await expect(formulaire).toContainText('Le financeur achète le matériel, le loue au client et lui facture les loyers.');
  await expect(formulaire).toContainText(AIDE_LOYER);
  await expect(selectFinanceur(formulaire).locator(`option[value="${financeur.id}"]`)).toHaveCount(1);
  const champsCreation = await valeurs(formulaire);
  expect(champsCreation.length, JSON.stringify(champsCreation)).toBe(13);
  for (const [nom, valeur] of champsCreation) expect(valeur, `création : ${nom} non prérempli`).toBe('');
  expect(await options(liste(formulaire, 'Périodicité des loyers'))).toEqual(['Choisir…', 'Mensuelle', 'Trimestrielle', 'Semestrielle', 'Annuelle']);
  expect(await options(liste(formulaire, 'Terme des loyers'))).toEqual(['Choisir…', 'À échoir', 'Échu']);
  for (const nom of ['Reconduction tacite', 'Engagement', 'Client consommateur ou non-professionnel', 'Type']) await expect(liste(formulaire, nom), `${nom} : absent`).toHaveCount(0);
  await expect(formulaire.getByRole('button', { name: 'Ajouter une ligne de prix' })).toHaveCount(0);

  const libelle = `Location du four K6B ${suffixe}`;
  const dossier = `DOS-K6B-${suffixe}`;
  await choisirClient(formulaire, locataire);
  await selectFinanceur(formulaire).selectOption(financeur.id);
  await zone(formulaire, 'Date de début (JJ-MM-AAAA)').fill('15-01-2027');
  await zone(formulaire, 'Libellé').fill(libelle);
  await zone(formulaire, 'Numéro de dossier chez le financeur').fill(dossier);
  await zone(formulaire, 'Date de signature (facultative, JJ-MM-AAAA)').fill('20-12-2026');
  await zone(formulaire, 'Durée de la location (mois)').fill('36');
  await liste(formulaire, 'Périodicité des loyers').selectOption({ label: 'Mensuelle' });
  await liste(formulaire, 'Terme des loyers').selectOption({ label: 'À échoir' });
  await champLoyer(formulaire).fill('1234,56');
  const reponseCreation = page.waitForResponse((r) => cheminDe(r.request()) === '/api/contrats-recurrents' && r.request().method() === 'POST');
  await formulaire.getByRole('button', { name: 'Créer la location', exact: true }).click();
  const creation = await reponseCreation;
  expect(creation.status(), await creation.text()).toBe(201);
  // Corps : la saisie, sans aucune option d'abonnement.
  expect(creation.request().postDataJSON()).toEqual({
    type: 'LOCATION', clientId: locataire.id, financeurId: financeur.id, dateDebut: '15-01-2027', libelle, numeroDossier: dossier, loyerHt: '1234,56',
    periodiciteFacturationMois: '1', terme: 'A_ECHOIR', dureeEngagementMois: '36', dateSignature: '20-12-2026',
  });
  const cree = await creation.json() as Location;
  await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${cree.id}`);
  expect(await lire(`/contrats-recurrents/${cree.id}`)).toMatchObject({ type: 'LOCATION', statut: 'ACTIF', financeurId: financeur.id, numeroDossier: dossier, loyerHt: 1234.56, periodiciteFacturationMois: 1, dateFinLocation: '2030-01-14' });

  // 4. Fiche : l'essentiel du contrat, au format français ; la mention indicative ; rien de la facturation d'un abonnement.
  await expect(page.getByRole('heading', { level: 1, name: libelle })).toBeVisible();
  await expect(valeurFiche(page, 'Type')).toHaveText('Location financée');
  const fiche = new Map(await lignesFiche(page));
  expect(Object.fromEntries(fiche)).toMatchObject({
    Client: locataire.raisonSociale, Type: 'Location financée', Financeur: clientFinanceur.raisonSociale, 'Numéro de dossier': dossier,
    'Date de début': '15-01-2027', 'Date de fin': '14-01-2030', 'Durée de la location': '36 mois', 'Date de signature': '20-12-2026',
    'Loyer indicatif HT': euros('1_234,56 € HT par mois'), 'Périodicité des loyers': 'Mensuelle', 'Terme des loyers': 'À échoir',
  });
  for (const terme of OPTIONS_ABSENTES) expect(fiche.has(terme), `${terme} : absent de la fiche d’une location`).toBe(false);
  await expect(page.getByText(MENTION, { exact: true })).toBeVisible();
  // Statut : la fiche de tout contrat récurrent le montre (« Statut »). Vérification souple : le parcours continue s'il manque.
  await expect.soft(valeurFiche(page, 'Statut'), 'la fiche d’une location dit son statut').toHaveText('Actif', { timeout: 2_000 });
  for (const titre of SECTIONS_ABSENTES) await expect(page.getByRole('heading', { name: titre }), `${titre} : section absente`).toHaveCount(0);
  for (const action of ACTIONS_ABSENTES) await expect(page.getByRole('button', { name: action, exact: true }), `${action} : action absente`).toHaveCount(0);
  for (const action of ['Modifier', 'Clôturer le contrat', 'Annuler le contrat']) await expect(page.getByRole('button', { name: action, exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const lecturesFiche = requetes.filter((r) => r.method() === 'GET' && cheminDe(r).startsWith(`/api/contrats-recurrents/${cree.id}/`)).map(cheminDe);
  expect(lecturesFiche.filter((c) => !c.endsWith('/journal-saisies')), 'ni échéancier, ni reconduction, ni confirmation de résiliation demandés').toEqual([]);
  // Historique de la création, en français.
  const historique = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
  await expect(historique).toContainText(`Location financée « ${libelle} » créée, financeur ${clientFinanceur.raisonSociale}, dossier n° ${dossier}.`);

  // 5. Registre : la location, son type, son financeur, son dossier, son début et sa fin ; aucune ligne de facturation.
  await page.getByRole('link', { name: 'Contrats récurrents', exact: true }).first().click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/contrats-recurrents');
  const article = page.locator('article').filter({ has: page.getByRole('link', { name: libelle, exact: true }) });
  await expect(article).toContainText(`${locataire.raisonSociale} · Location financée`);
  await expect(article).toContainText(`Financeur : ${clientFinanceur.raisonSociale} · Dossier n° ${dossier} · Début : 15-01-2027 · Fin : 14-01-2030`);
  await expect(article).not.toContainText('Facturation');
  await expect(article).not.toContainText('Sans engagement');
  await expect(article.getByText('Actif', { exact: true })).toBeVisible();
  // La liste de l'API porte la date de fin que l'écran affiche (N-2 de #1051).
  expect((await lire('/contrats-recurrents') as Location[]).find((c) => c.id === cree.id)?.dateFinLocation).toBe('2030-01-14');
  await expect(ligneFinanceur).toContainText('Actif · 1 location');

  // 6. Modification avec un motif : le formulaire reprend la location ; le client, le financeur et la date de début sont figés.
  await article.getByRole('link', { name: libelle, exact: true }).click();
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  const edition = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier la location financée' }) });
  await expect(edition).toBeVisible();
  await expect(zone(edition, 'Libellé')).toHaveValue(libelle);
  await expect(zone(edition, 'Numéro de dossier chez le financeur')).toHaveValue(dossier);
  await expect(zone(edition, 'Date de signature (facultative, JJ-MM-AAAA)')).toHaveValue('20-12-2026');
  await expect(zone(edition, 'Durée de la location (mois)')).toHaveValue('36');
  await expect(liste(edition, 'Périodicité des loyers')).toHaveValue('1');
  await expect(liste(edition, 'Terme des loyers')).toHaveValue('A_ECHOIR');
  await expect(champLoyer(edition)).toHaveValue('1234,56');
  await expect(selectFinanceur(edition)).toHaveCount(0);
  await expect(zone(edition, 'Date de début (JJ-MM-AAAA)')).toHaveCount(0);
  await expect(edition.getByRole('searchbox', { name: 'Rechercher un client' })).toHaveCount(0);
  const dossierB = `${dossier}-B`;
  await zone(edition, 'Numéro de dossier chez le financeur').fill(dossierB);
  await liste(edition, 'Périodicité des loyers').selectOption({ label: 'Trimestrielle' });
  await champLoyer(edition).fill('3600');
  // Sans motif : refus de l'écran, aucune requête.
  const ecrituresAvant = requetes.filter((r) => r.method() !== 'GET').length;
  await edition.getByRole('button', { name: 'Enregistrer les modifications', exact: true }).click();
  await expect(edition.getByRole('alert')).toHaveText('Le motif doit compter de 3 à 500 caractères, sans retour à la ligne ni caractère de contrôle.');
  expect(requetes.filter((r) => r.method() !== 'GET').length, 'aucune écriture sans motif').toBe(ecrituresAvant);
  const motif = `Avenant du financeur K6B ${suffixe}`;
  await zone(edition, 'Motif (obligatoire)').fill(motif);
  const reponseModification = page.waitForResponse((r) => cheminDe(r.request()) === `/api/contrats-recurrents/${cree.id}` && r.request().method() === 'PATCH');
  await edition.getByRole('button', { name: 'Enregistrer les modifications', exact: true }).click();
  const modification = await reponseModification;
  expect(modification.status(), await modification.text()).toBe(200);
  expect(modification.request().postDataJSON()).toMatchObject({ numeroDossier: dossierB, periodiciteFacturationMois: '3', loyerHt: '3600', motif });
  expect(Object.keys(modification.request().postDataJSON()).sort()).toEqual(['expectedUpdatedAt', 'loyerHt', 'motif', 'numeroDossier', 'periodiciteFacturationMois']);
  await expect(edition).toHaveCount(0);
  await expect(valeurFiche(page, 'Numéro de dossier')).toHaveText(dossierB);
  await expect(valeurFiche(page, 'Loyer indicatif HT')).toHaveText(euros('3_600,00 € HT par trimestre'));
  await expect(valeurFiche(page, 'Périodicité des loyers')).toHaveText('Trimestrielle');
  expect(await lire(`/contrats-recurrents/${cree.id}`)).toMatchObject({ numeroDossier: dossierB, loyerHt: 3600, periodiciteFacturationMois: 3 });

  // La seule périodicité changée : le loyer en place part avec elle (N-3 de #1051 : le serveur l'exige), inchangé.
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  await liste(edition, 'Périodicité des loyers').selectOption({ label: 'Annuelle' });
  await zone(edition, 'Motif (obligatoire)').fill(`Loyer désormais annuel K6B ${suffixe}`);
  const reponsePeriodicite = page.waitForResponse((r) => cheminDe(r.request()) === `/api/contrats-recurrents/${cree.id}` && r.request().method() === 'PATCH');
  await edition.getByRole('button', { name: 'Enregistrer les modifications', exact: true }).click();
  const periodicite = await reponsePeriodicite;
  expect(periodicite.status(), await periodicite.text()).toBe(200);
  expect(periodicite.request().postDataJSON()).toMatchObject({ periodiciteFacturationMois: '12', loyerHt: '3600' });
  await expect(valeurFiche(page, 'Loyer indicatif HT')).toHaveText(euros('3_600,00 € HT par an'));

  // Historique : chaque modification en français, avec son motif ; ni « { », ni date ISO, ni code de champ.
  await expect(historique).toContainText(`Numéro de dossier : ${dossier} → ${dossierB}`);
  await expect(historique).toContainText('Mensuelle → Trimestrielle');
  await expect(historique).toContainText(euros('Loyer indicatif HT : 1_234,56 € → 3_600,00 €'));
  await expect(historique).toContainText('Trimestrielle → Annuelle');
  await expect(historique).toContainText(`Motif : ${motif}`);
  const texteHistorique = (await historique.textContent()) ?? '';
  expect(texteHistorique).not.toMatch(/[{}]|numeroDossier|loyerHt|\d{4}-\d{2}-\d{2}|T\d{2}:\d{2}/);

  // 7. Désactivation du financeur : il reste sur la location (« (désactivé) ») et disparaît du formulaire de création.
  await page.getByRole('link', { name: 'Contrats récurrents', exact: true }).first().click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/contrats-recurrents');
  const reponseDesactivation = page.waitForResponse((r) => cheminDe(r.request()) === `/api/financeurs/${financeur.id}` && r.request().method() === 'PATCH');
  await section.getByRole('listitem').filter({ hasText: clientFinanceur.raisonSociale }).getByRole('button', { name: 'Désactiver', exact: true }).click();
  const desactivation = await reponseDesactivation;
  expect(desactivation.status(), await desactivation.text()).toBe(200);
  expect(desactivation.request().postDataJSON()).toEqual({ actif: false });
  const ligneDesactivee = section.getByRole('listitem').filter({ hasText: clientFinanceur.raisonSociale });
  await expect(ligneDesactivee).toContainText('Désactivé : ne reçoit plus de nouvelle location · 1 location');
  await expect(ligneDesactivee.getByRole('button', { name: 'Réactiver', exact: true })).toBeVisible();
  expect((await lire('/financeurs') as Financeur[]).find((f) => f.id === financeur.id)?.actif).toBe(false);
  await page.getByRole('button', { name: 'Nouvelle location financée', exact: true }).click();
  const nouvelle = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouvelle location financée' }) });
  await expect(nouvelle).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(selectFinanceur(nouvelle)).toHaveCount(1);
  await expect(selectFinanceur(nouvelle).locator(`option[value="${financeur.id}"]`), 'financeur désactivé : plus proposé').toHaveCount(0);
  expect(await options(selectFinanceur(nouvelle))).not.toContain(clientFinanceur.raisonSociale);
  await nouvelle.getByRole('button', { name: 'Fermer', exact: true }).click();
  // Depuis la réponse de Nelson du 26-12-2026 (13:28:01 UTC) à la carte « Location clôturée sans adresse : que faire, puisque
  // l'émission sera bloquée ? » (« Refuser la clôture sans adresse »), une location financée ne se clôture qu'avec son site de
  // livraison : il est posé ici par l'API, avec un motif, avant d'ouvrir la fiche (le refus et la pose du site par l'écran sont
  // le parcours de location-cloture-sans-site.spec.ts).
  const siteLivraison = await envoyer('post', `/clients/${locataire.id}/sites`, { nom: `Atelier du locataire K6B ${suffixe}`, adresse: '4 rue des Fours', codePostal: '14000', ville: 'Caen' }) as { id: string };
  await envoyer('patch', `/contrats-recurrents/${cree.id}`, { siteLivraisonId: siteLivraison.id, motif: `Site de livraison renseigné K6B ${suffixe}` });
  await page.locator('article').filter({ has: page.getByRole('link', { name: libelle, exact: true }) }).getByRole('link', { name: libelle, exact: true }).click();
  await expect(valeurFiche(page, 'Financeur')).toHaveText(`${clientFinanceur.raisonSociale} (désactivé)`);
  await expect(valeurFiche(page, 'Site de livraison')).toHaveText(`Atelier du locataire K6B ${suffixe} — 4 rue des Fours, 14000 Caen`);

  // 8. Clôture motivée (choix par défaut 8 : à tout moment, même avant le début ; site de livraison posé, que la clôture exige
  // depuis le 26-12-2026) : plus aucune action ; l'historique la dit.
  await page.getByRole('button', { name: 'Clôturer le contrat', exact: true }).click();
  const dialogue = page.getByRole('dialog', { name: 'Clôturer le contrat récurrent' });
  await expect(dialogue).toContainText('Le contrat passera « Terminé » et ne se modifiera plus.');
  await expect(dialogue).not.toContainText('lignes');
  await expect(dialogue).not.toContainText('résiliation');
  await dialogue.getByRole('textbox', { name: 'Motif (obligatoire)' }).fill(`Fin de la location chez le financeur K6B ${suffixe}`);
  const reponseCloture = page.waitForResponse((r) => cheminDe(r.request()) === `/api/contrats-recurrents/${cree.id}/statut` && r.request().method() === 'PATCH');
  await dialogue.getByRole('button', { name: 'Clôturer le contrat', exact: true }).click();
  expect((await reponseCloture).status()).toBe(200);
  await expect(dialogue).toHaveCount(0);
  for (const action of ['Modifier', 'Clôturer le contrat', 'Annuler le contrat']) await expect(page.getByRole('button', { name: action, exact: true }), `${action} : plus proposé`).toHaveCount(0);
  await expect(historique).toContainText('Statut : Actif → Terminé');
  await expect.soft(valeurFiche(page, 'Statut'), 'la fiche d’une location clôturée dit « Terminé »').toHaveText('Terminé', { timeout: 2_000 });
  expect(await lire(`/contrats-recurrents/${cree.id}`)).toMatchObject({ statut: 'TERMINE' });
  await page.getByRole('link', { name: 'Contrats récurrents', exact: true }).first().click();
  await expect(page.locator('article').filter({ has: page.getByRole('link', { name: libelle, exact: true }) }).getByText('Terminé', { exact: true })).toBeVisible();
  // Aucune requête de facturation pour la location pendant tout le parcours.
  expect(requetes.map(cheminDe).filter((c) => c.startsWith(`/api/contrats-recurrents/${cree.id}/`) && /echeancier|echeances|reconduction|resiliation|lignes|rattachement/.test(c))).toEqual([]);
});

test('location financée : l’assistante technique ajoute un financeur, crée une location sans loyer ni signature, la lit au registre et sur sa fiche (« Non renseigné ») ; le formulaire d’un contrat récurrent ne propose pas la location', async ({ connexion, request, session, creerClient }) => {
  const { envoyer, lire } = outils(request, session.token);
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const locataire = await creerClient(`locataire AT K6B ${suffixe}`, false);
  const clientFinanceur = await creerClient(`Financement AT K6B ${suffixe}`, false);
  const assistante = await envoyer('post', '/users', { email: `k6b.at.${suffixe}@iris.test`, name: `Assistante technique K6B ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }) as Compte;
  const page = await connexion(assistante);
  await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });

  // Le formulaire d'un abonnement ou d'une maintenance ne propose pas « Location financée » : elle a son propre formulaire.
  await page.getByRole('button', { name: 'Nouveau contrat récurrent', exact: true }).click();
  const formulaireContrat = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouveau contrat récurrent' }) });
  expect(await options(liste(formulaireContrat, 'Type'))).toEqual(['Choisir…', 'Abonnement', 'Maintenance']);
  await formulaireContrat.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(formulaireContrat).toHaveCount(0);

  const { financeur } = await ajouterFinanceur(page, clientFinanceur);
  await page.getByRole('button', { name: 'Nouvelle location financée', exact: true }).click();
  const formulaire = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouvelle location financée' }) });
  const libelle = `Location du copieur K6B ${suffixe}`;
  const dossier = `AT-K6B-${suffixe}`;
  await choisirClient(formulaire, locataire);
  await selectFinanceur(formulaire).selectOption(financeur.id);
  await zone(formulaire, 'Date de début (JJ-MM-AAAA)').fill('29-02-2028');
  await zone(formulaire, 'Libellé').fill(libelle);
  await zone(formulaire, 'Numéro de dossier chez le financeur').fill(dossier);
  await zone(formulaire, 'Durée de la location (mois)').fill('12');
  await liste(formulaire, 'Périodicité des loyers').selectOption({ label: 'Annuelle' });
  await liste(formulaire, 'Terme des loyers').selectOption({ label: 'Échu' });
  const reponseCreation = page.waitForResponse((r) => cheminDe(r.request()) === '/api/contrats-recurrents' && r.request().method() === 'POST');
  await formulaire.getByRole('button', { name: 'Créer la location', exact: true }).click();
  const creation = await reponseCreation;
  expect(creation.status(), await creation.text()).toBe(201);
  // Loyer vide : null (« non connu ») ; signature vide : absente.
  expect(creation.request().postDataJSON()).toEqual({
    type: 'LOCATION', clientId: locataire.id, financeurId: financeur.id, dateDebut: '29-02-2028', libelle, numeroDossier: dossier, loyerHt: null,
    periodiciteFacturationMois: '12', terme: 'ECHU', dureeEngagementMois: '12',
  });
  const cree = await creation.json() as Location;
  await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${cree.id}`);
  expect(await lire(`/contrats-recurrents/${cree.id}`)).toMatchObject({ loyerHt: null, dateFinLocation: '2029-02-27' });
  // Fin : veille de l'anniversaire, le 28-02-2029 pour un début au 29-02-2028 (anniversaire ramené au 28-02), soit le 27-02-2029.
  expect(Object.fromEntries(await lignesFiche(page))).toMatchObject({
    Type: 'Location financée', Financeur: clientFinanceur.raisonSociale, 'Numéro de dossier': dossier, 'Date de début': '29-02-2028', 'Date de fin': '27-02-2029',
    'Durée de la location': '12 mois', 'Date de signature': '—', 'Loyer indicatif HT': 'Non renseigné', 'Périodicité des loyers': 'Annuelle', 'Terme des loyers': 'Échu',
  });
  await expect(page.getByText(MENTION, { exact: true })).toBeVisible();
  for (const titre of SECTIONS_ABSENTES) await expect(page.getByRole('heading', { name: titre }), `${titre} : section absente`).toHaveCount(0);

  await page.getByRole('link', { name: 'Contrats récurrents', exact: true }).first().click();
  const article = page.locator('article').filter({ has: page.getByRole('link', { name: libelle, exact: true }) });
  await expect(article).toContainText(`${locataire.raisonSociale} · Location financée`);
  await expect(article).toContainText(`Financeur : ${clientFinanceur.raisonSociale} · Dossier n° ${dossier} · Début : 29-02-2028 · Fin : 27-02-2029`);
  await expect(article).not.toContainText('Facturation');
});
