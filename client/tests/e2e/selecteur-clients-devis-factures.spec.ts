import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, creerClientAvecSiren } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

// Lot « Sélecteur de clients commun pour Devis et Factures » (#139). Recommandation de Claude Code acceptée par Nelson le
// 13-12-2026 (« ok pour toutes tes recommandations »), mot pour mot : « les écrans Factures et Devis passent au sélecteur
// de clients commun. » Cadrage du lot, périmètre 2 à 5 et critères observables :
//  - Devis et Factures emploient `SelecteurClient`, qui demande la réponse allégée (`vue=selecteur`, choix C1, par défaut, à
//    confirmer) pour la liste initiale et la recherche ; les pages ne chargent plus la liste complète `/clients` ;
//  - la liste initiale de 200 clients est annoncée : « Seuls les 200 premiers clients sont listés : recherchez les autres
//    par leur nom ou leur SIREN. » ; option vide « Client concerné » (C3) ;
//  - un client au-delà des 200 premiers est trouvé par la recherche, choisi et enregistré ;
//  - en modification d'un devis, le client du devis est gardé, même désactivé (suffixe « (client désactivé) », C4) ou
//    au-delà des 200 premiers ; B1 du contrôle de cohérence : le sélecteur est remonté à chaque bascule du formulaire, pour
//    qu'une recherche en cours sur un autre client ne cache pas le client du devis ouvert par « Modifier » ou « Créer une
//    révision ».
// Chaque test prépare ses propres données (parts E2E réparties sur des bases neuves) ; la base E2E est conservée entre
// deux passages.

const ANNONCE = 'Seuls les 200 premiers clients sont listés : recherchez les autres par leur nom ou leur SIREN.';
type ClientCree = { id: string; raisonSociale: string };

const listeInitiale = async (request: APIRequestContext, headers: Record<string, string>) => {
  const reponse = await request.get(`${api}/clients?vue=selecteur`, { headers });
  expect(reponse.status(), await reponse.text()).toBe(200);
  return (await reponse.json() as { clients: ClientCree[] }).clients;
};
const creerParLots = async (request: APIRequestContext, headers: Record<string, string>, nombre: number, libelle: string) => {
  for (let i = 0; i < nombre; i += 20) {
    const reponses = await Promise.all(Array.from({ length: Math.min(20, nombre - i) }, (_, j) =>
      request.post(`${api}/clients`, { headers, data: { raisonSociale: `E2E selecteur ${libelle} ${Date.now()} ${String(i + j).padStart(3, '0')}` } })));
    for (const reponse of reponses) expect(reponse.status(), await reponse.text()).toBe(201);
  }
};
// Au moins 200 clients actifs, quelle que soit la base E2E (vierge ou conservée).
async function auMoins200Actifs(request: APIRequestContext, headers: Record<string, string>) {
  const manquants = 200 - (await listeInitiale(request, headers)).length;
  if (manquants > 0) await creerParLots(request, headers, manquants, 'remplissage');
  expect((await listeInitiale(request, headers)).length).toBe(200);
}
// Le client (classé en « ZZZ ») sort de la liste initiale : tant qu'il y figure, 20 clients classés avant lui (« E2E … »)
// s'ajoutent, au plus cinq fois.
async function horsDeLaListeInitiale(request: APIRequestContext, headers: Record<string, string>, clientId: string) {
  const dansLaListe = async () => (await listeInitiale(request, headers)).some((c) => c.id === clientId);
  for (let lot = 0; lot < 5 && await dansLaListe(); lot += 1) await creerParLots(request, headers, 20, `complement ${lot}`);
  expect(await dansLaListe(), 'témoin : client hors de la liste initiale').toBe(false);
}
async function ajouterSiteFacturation(request: APIRequestContext, headers: Record<string, string>, clientId: string) {
  const site = await request.post(`${api}/clients/${clientId}/sites`, { headers, data: { nom: 'Facturation', adresse: '2 rue du Parcours', codePostal: '14000', ville: 'Caen', estSiteFacturation: true } });
  expect(site.status(), await site.text()).toBe(201);
}
// Lectures de la liste des clients émises par la page (chemin `/api/clients`, méthode GET) : leurs paramètres.
function relever(page: Page) {
  const lectures: URLSearchParams[] = [];
  page.on('request', (requete) => {
    const url = new URL(requete.url());
    if (requete.method() === 'GET' && url.pathname === '/api/clients') lectures.push(url.searchParams);
  });
  return lectures;
}
const estListeAllegee = (url: URL) => url.pathname === '/api/clients' && url.searchParams.get('vue') === 'selecteur' && !url.searchParams.has('q');
// Réponse allégée : `{ clients }`, chaque client réduit à son identifiant et sa raison sociale (C1).
async function verifierReponseAllegee(reponse: { status: () => number; json: () => Promise<unknown> }) {
  expect(reponse.status()).toBe(200);
  const corps = await reponse.json() as { clients: Record<string, unknown>[] };
  expect(Object.keys(corps)).toEqual(['clients']);
  expect(corps.clients).toHaveLength(200);
  for (const client of corps.clients) expect(Object.keys(client).sort()).toEqual(['id', 'raisonSociale']);
}

// Cadrage, périmètre 5 : « L'annonce de la limite de la liste initiale (« Seuls les 200 premiers clients sont listés :
// recherchez les autres par leur nom ou leur SIREN. ») apparaît donc aussi dans Devis et Factures » ; périmètres 3 et 4 :
// « La page ne charge plus /clients à son ouverture » ; C3 : option vide « Client concerné ». Écarte : une liste tronquée à
// 200 sans le dire (avant le lot) ; la liste complète encore chargée par la page (fiche entière de 200 clients) ; une
// liste initiale sans la vue allégée ; Factures qui charge les clients avant l'ouverture du formulaire.
test('Devis et Factures annoncent la limite de la liste initiale quand 200 clients actifs existent, et ne chargent que la vue allégée (identifiant et raison sociale)', async ({ allerSurPageAdmin, page, request, session }) => {
  test.slow();
  const headers = auth(session.token);
  await auMoins200Actifs(request, headers);
  const lectures = relever(page);

  // Devis : le formulaire est affiché dès l'ouverture, son sélecteur charge la liste initiale allégée.
  const initialeDevis = page.waitForResponse((r) => estListeAllegee(new URL(r.url())));
  await allerSurPageAdmin('/devis');
  await verifierReponseAllegee(await initialeDevis);
  const selectDevis = page.getByRole('combobox', { name: 'Client du devis' });
  await expect(selectDevis).toBeEnabled();
  await expect(selectDevis.locator('option')).toHaveCount(201); // option vide + 200 clients
  await expect(selectDevis.locator('option').first()).toHaveText('Client concerné');
  await expect(page.getByRole('status', { name: 'Limite des résultats clients' })).toHaveText(ANNONCE);
  expect(lectures.length, 'Devis : la liste initiale est chargée').toBeGreaterThan(0);
  expect(lectures.map((p) => p.toString()).filter((p) => p !== 'vue=selecteur'), 'Devis : aucune lecture de la liste complète').toEqual([]);

  // Factures : rien n'est chargé avant « Nouvelle facture » ; le formulaire charge la liste initiale allégée.
  lectures.length = 0;
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: /Nouvelle facture/ })).toBeVisible();
  expect(lectures.map((p) => p.toString()), 'Factures : aucune lecture des clients à l’ouverture de la page').toEqual([]);
  const initialeFactures = page.waitForResponse((r) => estListeAllegee(new URL(r.url())));
  await page.getByRole('button', { name: /Nouvelle facture/ }).click();
  await verifierReponseAllegee(await initialeFactures);
  const selectFacture = page.getByRole('combobox', { name: 'Client de la facture' });
  await expect(selectFacture).toBeEnabled();
  await expect(selectFacture.locator('option')).toHaveCount(201);
  await expect(selectFacture.locator('option').first()).toHaveText('Client concerné');
  await expect(page.getByRole('status', { name: 'Limite des résultats clients' })).toHaveText(ANNONCE);
  expect(lectures.length, 'Factures : la liste initiale est chargée').toBeGreaterThan(0);
  expect(lectures.map((p) => p.toString()).filter((p) => p !== 'vue=selecteur'), 'Factures : aucune lecture de la liste complète').toEqual([]);
});

// Cadrage, périmètre 3 et B1 du contrôle de cohérence : « rechercher un autre client, puis « Modifier » un devis dont le
// client est au-delà des 200 ou désactivé ; client gardé, option affichée, enregistrement 200 » ; « Créer une révision »
// passe par la même bascule (commencerEdition). Décision de Nelson du 30-11-2026 (#438, « Devis pour un client desactivé :
// A refusée ») et choix C2 de #438 : la modification qui garde un client devenu désactivé reste permise. Écarte : un
// sélecteur qui garde la recherche d'un devis à l'autre (le client du devis n'est plus proposé, la liste affiche une valeur
// sans option et le `required` bloque l'enregistrement) ; le client du devis remplacé par celui de la recherche ; un client
// désactivé sans sa mention (C4) ; un client gardé après « Annuler l'édition ».
test('B1 : dans Devis, une recherche en cours sur un autre client ne cache pas le client du devis ouvert par « Modifier » ou « Créer une révision » : client au-delà des 200 premiers ou désactivé gardé, option affichée, enregistrement 200', async ({ allerSurPageAdmin, request, session }) => {
  test.slow();
  const headers = auth(session.token);
  const envoyer = async <T>(methode: 'post' | 'put' | 'delete', chemin: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${chemin}`, { headers, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  await auMoins200Actifs(request, headers);
  const prefixe = `ZZZ E2E selecteur B1 ${Date.now()}`;
  // Client au-delà des 200 premiers, identifié (SIREN et site de facturation) : son devis se signe, puis se révise.
  const loin = await creerClientAvecSiren(request, headers, { raisonSociale: `${prefixe} loin` });
  await ajouterSiteFacturation(request, headers, loin.id);
  const desactive = await envoyer<ClientCree>('post', '/clients', { raisonSociale: `${prefixe} desactive` });
  const autre = await envoyer<ClientCree>('post', '/clients', { raisonSociale: `${prefixe} autre` });
  const lignes = [{ designation: 'Pose B1', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }];
  type Devis = { id: string; objet: string; version: number; client: { id: string } };
  const devisLoin = await envoyer<Devis>('post', '/devis', { clientId: loin.id, objet: `${prefixe} devis loin`, lignes });
  const devisDesactive = await envoyer<Devis>('post', '/devis', { clientId: desactive.id, objet: `${prefixe} devis desactive`, lignes });
  const devisSigne = await envoyer<Devis>('post', '/devis', { clientId: loin.id, objet: `${prefixe} devis signe`, lignes });
  await envoyer('put', `/devis/${devisSigne.id}/statut`, { statut: 'ENVOYE' });
  await envoyer('post', `/devis/${devisSigne.id}/signature`, { signataire: 'Client E2E', confirme: true });
  // Désactivé par la route de l'application, après la naissance de son devis.
  await envoyer('delete', `/clients/${desactive.id}`);
  await horsDeLaListeInitiale(request, headers, loin.id);
  const relireDevis = async (id: string) => {
    const reponse = await request.get(`${api}/devis`, { headers });
    expect(reponse.ok()).toBeTruthy();
    return (await reponse.json() as Devis[]).find((d) => d.id === id);
  };

  const page = await allerSurPageAdmin('/devis');
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un client' });
  const select = page.getByRole('combobox', { name: 'Client du devis' });
  const objet = page.getByRole('textbox', { name: 'Objet' });
  const ligne = (texte: string) => page.getByRole('listitem').filter({ hasText: texte });
  // Une recherche sur un autre client, son résultat choisi : état interne du sélecteur que la bascule doit vider.
  const rechercherAutre = async () => {
    await recherche.fill(`${prefixe} autre`);
    await expect(select.locator(`option[value="${autre.id}"]`)).toHaveCount(1);
    await expect(select).toBeEnabled();
    await select.selectOption(autre.id);
    await expect(select).toHaveValue(autre.id);
    await expect(select.locator(`option[value="${loin.id}"]`)).toHaveCount(0);
  };
  // Le formulaire présente le client du devis, et l'enregistrement le garde (200, corps et base).
  const enregistrerEnGardant = async (devisId: string, client: ClientCree, libelle: string, nouvelObjet: string) => {
    await expect(page.getByRole('heading', { name: 'Modifier le brouillon' })).toBeVisible();
    await expect(recherche).toHaveValue('');
    await expect(select).toHaveValue(client.id);
    await expect(select.locator(`option[value="${client.id}"]`)).toHaveText(libelle);
    await expect(select).toBeEnabled();
    await expect(select).toHaveValue(client.id);
    await objet.fill(nouvelObjet);
    const envoi = page.waitForRequest((r) => r.method() === 'PATCH' && new URL(r.url()).pathname === `/api/devis/${devisId}`);
    const reponse = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/devis/${devisId}`);
    await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
    expect(JSON.parse((await envoi).postData() || '{}').clientId, `${libelle} : client envoyé`).toBe(client.id);
    const recue = await reponse;
    expect(recue.status(), await recue.text()).toBe(200);
    await expect(ligne(nouvelObjet)).toBeVisible();
    expect(await relireDevis(devisId)).toMatchObject({ objet: nouvelObjet, client: { id: client.id } });
  };

  // 1. « Modifier » le devis d'un client au-delà des 200 premiers, après une recherche sur un autre client.
  await rechercherAutre();
  await ligne(devisLoin.objet).getByRole('button', { name: 'Modifier', exact: true }).click();
  await enregistrerEnGardant(devisLoin.id, loin, loin.raisonSociale, `${prefixe} devis loin modifie`);

  // 2. « Modifier » le devis d'un client désactivé depuis, après une recherche sur un autre client : mention C4.
  await rechercherAutre();
  await ligne(devisDesactive.objet).getByRole('button', { name: 'Modifier', exact: true }).click();
  await enregistrerEnGardant(devisDesactive.id, desactive, `${desactive.raisonSociale} (client désactivé)`, `${prefixe} devis desactive modifie`);

  // 3. « Créer une révision » du devis signé du client au-delà des 200 premiers, après une recherche sur un autre client.
  await rechercherAutre();
  const revision = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/devis/${devisSigne.id}/revisions`);
  await ligne(devisSigne.objet).getByRole('button', { name: 'Créer une révision', exact: true }).click();
  const revisionRecue = await revision;
  expect(revisionRecue.status(), await revisionRecue.text()).toBe(201);
  const revisionCreee = await revisionRecue.json() as Devis;
  expect(revisionCreee).toMatchObject({ version: 2, client: { id: loin.id } });
  await enregistrerEnGardant(revisionCreee.id, loin, loin.raisonSociale, `${prefixe} devis signe revise`);

  // 4. « Annuler l'édition » : le formulaire revient à un nouveau devis, sans client ; le client au-delà des 200 premiers
  //    n'est plus proposé hors de la modification de son devis.
  await ligne(`${prefixe} devis loin modifie`).getByRole('button', { name: 'Modifier', exact: true }).click();
  await expect(select).toHaveValue(loin.id);
  await page.getByRole('button', { name: 'Annuler l’édition' }).click();
  await expect(page.getByRole('heading', { name: 'Nouveau devis' })).toBeVisible();
  await expect(select).toHaveValue('');
  await expect(select.locator(`option[value="${loin.id}"]`)).toHaveCount(0);
});

// Cadrage, « Après le contrôle du cadrage », N9 : « Devis et Factures ne tombent plus en entier si /clients échoue ;
// l'erreur s'affiche dans le sélecteur. » La liste initiale des clients répond 503 ; la liste des devis et celle des
// factures restent affichées, le message est dans le sélecteur, désactivé. Écarte : la page entière en erreur (avant le
// lot, `Promise.all` de Devis et de Factures) ; un sélecteur resté actif sans liste ; le message perdu.
test('N9 : une liste des clients en échec reste dans le sélecteur ; Devis et Factures restent affichés, avec leur liste', async ({ allerSurPageAdmin, creerClient, page, request, session }) => {
  const headers = auth(session.token);
  const client = await creerClient(`selecteur N9 ${Date.now()}`);
  const objet = `E2E selecteur N9 devis ${Date.now()}`;
  const devis = await request.post(`${api}/devis`, { headers, data: { clientId: client.id, objet, lignes: [{ designation: 'Pose N9', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] } });
  expect(devis.status(), await devis.text()).toBe(201);
  const MESSAGE = 'Liste des clients indisponible E2E N9';
  await page.route((url) => estListeAllegee(url), (route) => route.fulfill({ status: 503, json: { error: MESSAGE } }));

  await allerSurPageAdmin('/devis');
  const selectDevis = page.getByRole('combobox', { name: 'Client du devis' });
  await expect(page.getByRole('alert').filter({ hasText: MESSAGE })).toHaveText(MESSAGE);
  await expect(selectDevis).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Historique des devis' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: objet })).toBeVisible();
  // La recherche, elle, reste possible et rend le sélecteur utilisable.
  await page.getByRole('searchbox', { name: 'Rechercher un client' }).fill(client.raisonSociale);
  await expect(selectDevis.locator(`option[value="${client.id}"]`)).toHaveCount(1);
  await expect(selectDevis).toBeEnabled();

  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await page.getByRole('button', { name: /Nouvelle facture/ }).click();
  await expect(page.getByRole('alert').filter({ hasText: MESSAGE })).toHaveText(MESSAGE);
  await expect(page.getByRole('combobox', { name: 'Client de la facture' })).toBeDisabled();
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
});

// Cadrage, critères observables : « Devis et Factures : liste initiale de 200 clients annoncée ; client au-delà des 200
// premiers trouvé par la recherche, choisi et enregistré » ; N3 : la recherche part en `q=…&vue=selecteur`. Écarte : une
// recherche en vue complète ; un client hors de la liste initiale impossible à choisir ; un brouillon créé pour un autre
// client.
test('Factures : un client au-delà des 200 premiers, absent de la liste initiale annoncée, est trouvé par la recherche, choisi, et son brouillon créé à son nom', async ({ allerSurPageAdmin, request, session }) => {
  test.slow();
  const headers = auth(session.token);
  await auMoins200Actifs(request, headers);
  const client = await creerClientAvecSiren(request, headers, { raisonSociale: `ZZZ E2E selecteur facture ${Date.now()}` });
  await ajouterSiteFacturation(request, headers, client.id);
  await horsDeLaListeInitiale(request, headers, client.id);

  const page = await allerSurPageAdmin('/factures');
  await page.getByRole('button', { name: /Nouvelle facture/ }).click();
  const select = page.getByRole('combobox', { name: 'Client de la facture' });
  await expect(select).toBeEnabled();
  await expect(page.getByRole('status', { name: 'Limite des résultats clients' })).toHaveText(ANNONCE);
  await expect(select.locator('option')).toHaveCount(201);
  await expect(select.locator(`option[value="${client.id}"]`)).toHaveCount(0);

  const envoiRecherche = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/clients' && new URL(r.url()).searchParams.get('q') === client.raisonSociale);
  await page.getByRole('searchbox', { name: 'Rechercher un client' }).fill(client.raisonSociale);
  const parametres = new URL((await envoiRecherche).url()).searchParams;
  expect([...parametres.keys()], 'recherche : q en tête, puis la vue allégée').toEqual(['q', 'vue']);
  expect(parametres.get('vue')).toBe('selecteur');
  await expect(select.locator(`option[value="${client.id}"]`)).toHaveText(client.raisonSociale);
  await expect(select).toBeEnabled();
  await expect(page.getByRole('status', { name: 'Limite des résultats clients' })).toHaveCount(0);
  await select.selectOption(client.id);
  await expect(select).toHaveValue(client.id);

  await page.locator('input[name="motifHorsAffaire"]').fill('Client au-delà des 200 premiers');
  await page.getByRole('textbox', { name: 'Désignation ligne 1' }).fill('Prestation sélecteur commun');
  await page.getByRole('textbox', { name: 'Prix unitaire HT ligne 1' }).fill('10');
  const envoiCreation = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/factures');
  const creation = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/factures');
  await page.getByRole('button', { name: /Créer le brouillon/ }).click();
  expect(JSON.parse((await envoiCreation).postData() || '{}').clientId, 'client envoyé').toBe(client.id);
  const recue = await creation;
  expect(recue.status(), await recue.text()).toBe(201);
  const factureId = (await recue.json() as { id: string }).id;
  await expect(page.getByText(/Brouillon créé/)).toBeVisible();
  let clientEnregistre: string | undefined;
  for (let numeroPage = 1; ; numeroPage += 1) {
    const liste = await request.get(`${api}/factures?page=${numeroPage}&pageSize=100`, { headers });
    expect(liste.ok()).toBeTruthy();
    const donnees = await liste.json() as { total: number; items: { id: string; clientId: string }[] };
    clientEnregistre = donnees.items.find((item) => item.id === factureId)?.clientId;
    if (clientEnregistre || numeroPage * 100 >= donnees.total) break;
  }
  expect(clientEnregistre, 'brouillon enregistré au nom du client choisi').toBe(client.id);
});
