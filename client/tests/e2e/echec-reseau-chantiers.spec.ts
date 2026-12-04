import type { APIRequestContext, Page, Route } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot 6 du tri des issues du 30-11-2026, « écrans, échec réseau, réponses non JSON, téléchargements » : #696 N3 (cadrage,
// périmètre 2, et amendement N7). Un refus de clôture ou de réouverture au corps non JSON (502 d'un proxy) affichait
// « Impossible de joindre le serveur. », trompeur, et sautait la relecture de la liste prévue par #451 : la lecture du corps,
// sans garde, levait dans le `catch`. Depuis le lot, le message par défaut de l'écran s'affiche (« Erreur lors de la clôture
// du chantier. », « Erreur lors de la réouverture du chantier. ») et la liste est relue. Une coupure réseau affiche
// « Impossible de joindre le serveur. », jamais « Failed to fetch », et rien n'est écrit.
//
// Chaque refus est rendu par le navigateur (route.fulfill), sans atteindre le serveur. Pour que la relecture soit observable
// à l'écran, et pas seulement dans le réseau, l'état du chantier change côté serveur pendant que la liste est affichée : sans
// relecture, la ligne périmée resterait affichée avec son bouton.

type Envoyer = <T = unknown>(methode: 'post' | 'put' | 'patch', chemin: string, data: object) => Promise<T>;
const envoyeur = (request: APIRequestContext, token: string): Envoyer => async (methode, chemin, data) => {
  const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, data });
  expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
  return reponse.json();
};

// Chantier ouvert comme dans l'application : devis envoyé, signé, puis converti.
async function ouvrirChantier(envoyer: Envoyer, clientId: string, objet: string) {
  const devis = await envoyer<{ id: string }>('post', '/devis', { clientId, objet, lignes: [
    { designation: 'Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 },
  ] });
  await envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
  await envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
  return envoyer<{ id: string; nom: string }>('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' });
}

function noterFenetres(page: Page) {
  const fenetres: string[] = [];
  page.on('dialog', (dialogue) => { fenetres.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.accept(); });
  return fenetres;
}

// Relecture de la liste (GET /api/chantiers) demandée après la demande de statut : suivie avant le clic.
function relectureApres(page: Page, chantierId: string) {
  let demande = false;
  let relectures = 0;
  page.on('request', (requete) => {
    const chemin = new URL(requete.url()).pathname;
    if (requete.method() === 'PATCH' && chemin === `/api/chantiers/${chantierId}/statut`) demande = true;
    else if (demande && requete.method() === 'GET' && chemin === '/api/chantiers') relectures += 1;
  });
  return () => relectures;
}

const passerelleTexte = (route: Route) => route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' });
const passerelleHtml = (route: Route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<html><body><h1>502 Bad Gateway</h1></body></html>' });

test('clôture d’un chantier : un refus au corps non JSON affiche le message par défaut et relit la liste ; une coupure réseau dit « Impossible de joindre le serveur. » sans rien écrire', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  test.slow();
  const envoyer = envoyeur(request, session.token);
  const suffixe = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  const client = await creerClient('lot6-cloture-non-json');
  const coupe = await ouvrirChantier(envoyer, client.id, `Lot 6 clôture coupée ${suffixe}`);
  const refuse = await ouvrirChantier(envoyer, client.id, `Lot 6 clôture refusée non JSON ${suffixe}`);
  const statutDe = async (id: string) => ((await (await request.get(`${api}/chantiers/${id}`, { headers: { Authorization: `Bearer ${session.token}` } })).json()) as { statut: string }).statut;

  const page = await allerSurPageAdmin('/chantiers');
  const fenetres = noterFenetres(page);
  const ligneCoupe = page.locator(`tr[data-chantier="${coupe.id}"]`);
  const ligneRefuse = page.locator(`tr[data-chantier="${refuse.id}"]`);
  await expect(ligneCoupe.getByRole('button', { name: 'Clôturer' })).toBeVisible();
  await expect(ligneRefuse.getByRole('button', { name: 'Clôturer' })).toBeVisible();

  // 1. Coupure réseau sur la demande de statut : message français, jamais celui du navigateur ; le chantier reste en cours.
  await page.route(`**/api/chantiers/${coupe.id}/statut`, (route) => route.abort('failed'));
  await ligneCoupe.getByRole('button', { name: 'Clôturer' }).click();
  await expect.poll(() => fenetres.length).toBe(2);
  expect(fenetres).toEqual([
    `confirm : Clôturer « ${coupe.nom} » ? Il passera en Terminé/Archivé et il ne sera plus possible d'y ajouter des heures ou des dépenses.`,
    'alert : Impossible de joindre le serveur.',
  ]);
  expect(await statutDe(coupe.id)).toBe('EN_COURS');
  await expect(ligneCoupe.getByRole('button', { name: 'Clôturer' })).toBeVisible();
  await page.unroute(`**/api/chantiers/${coupe.id}/statut`);

  // 2. Chantier clôturé ailleurs pendant l'affichage, puis refus de passerelle au corps texte (502) : message par défaut de
  //    l'écran (et non « Impossible de joindre le serveur. », lecture écartée : celle d'avant le lot), puis liste relue, qui
  //    range le chantier parmi les terminés. Sans relecture, la ligne resterait avec son bouton « Clôturer ».
  fenetres.length = 0;
  await envoyer('patch', `/chantiers/${refuse.id}/statut`, { statut: 'TERMINE' });
  await expect(ligneRefuse.getByRole('button', { name: 'Clôturer' })).toBeVisible();
  await page.route(`**/api/chantiers/${refuse.id}/statut`, passerelleTexte);
  const relectures = relectureApres(page, refuse.id);
  await ligneRefuse.getByRole('button', { name: 'Clôturer' }).click();
  await expect.poll(relectures, { message: 'liste des chantiers relue après le refus' }).toBeGreaterThan(0);
  await expect(ligneRefuse).toHaveCount(0);
  expect(fenetres).toEqual([
    `confirm : Clôturer « ${refuse.nom} » ? Il passera en Terminé/Archivé et il ne sera plus possible d'y ajouter des heures ou des dépenses.`,
    'alert : Erreur lors de la clôture du chantier.',
  ]);
  await page.getByRole('button', { name: /Chantiers Terminés \/ Archivés/ }).click();
  await expect(ligneRefuse).toBeVisible();
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
});

test('réouverture d’un chantier : un refus de passerelle en page HTML affiche le message par défaut et relit la liste', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  test.slow();
  const envoyer = envoyeur(request, session.token);
  const suffixe = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  const client = await creerClient('lot6-reouverture-non-json');
  const chantier = await ouvrirChantier(envoyer, client.id, `Lot 6 réouverture refusée non JSON ${suffixe}`);
  await envoyer('patch', `/chantiers/${chantier.id}/statut`, { statut: 'TERMINE' });

  const page = await allerSurPageAdmin('/chantiers');
  const fenetres = noterFenetres(page);
  await page.getByRole('button', { name: /Chantiers Terminés \/ Archivés/ }).click();
  const ligne = page.locator(`tr[data-chantier="${chantier.id}"]`);
  await expect(ligne.getByRole('button', { name: 'Réouvrir' })).toBeVisible();

  // Chantier rouvert ailleurs pendant l'affichage, puis 502 en page HTML : message par défaut, liste relue sans la ligne
  // périmée des terminés.
  await envoyer('patch', `/chantiers/${chantier.id}/statut`, { statut: 'EN_COURS' });
  await page.route(`**/api/chantiers/${chantier.id}/statut`, passerelleHtml);
  const relectures = relectureApres(page, chantier.id);
  await ligne.getByRole('button', { name: 'Réouvrir' }).click();
  await expect.poll(relectures, { message: 'liste des chantiers relue après le refus' }).toBeGreaterThan(0);
  // La liste relue le range parmi les chantiers en cours (une seule ligne à son nom), avec « Clôturer » et sans « Réouvrir ».
  await expect(ligne).toHaveCount(1);
  await expect(ligne.getByRole('button', { name: 'Clôturer' })).toBeVisible();
  await expect(ligne.getByRole('button', { name: 'Réouvrir' })).toHaveCount(0);
  expect(fenetres).toEqual([
    `confirm : Réouvrir « ${chantier.nom} » ? Il repassera en cours.`,
    'alert : Erreur lors de la réouverture du chantier.',
  ]);
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
});

// Audit des droits et de la sécurité de #753 (T2) : un des sept refus gardés de la fiche du chantier (messageRefus), joué
// sur l'encaissement d'un chantier terminé : un refus de passerelle au corps texte affiche le message par défaut, et non
// « Réponse du serveur illisible : réessayez. » ni « Impossible de joindre le serveur. » ; rien n'est écrit.
test('fiche du chantier : un refus de passerelle sur l’encaissement affiche « Erreur lors de la mise à jour de l’encaissement. » sans rien écrire', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  test.slow();
  const envoyer = envoyeur(request, session.token);
  const client = await creerClient('lot6-encaissement-non-json');
  const chantier = await ouvrirChantier(envoyer, client.id, `Lot 6 encaissement refusé ${Date.now()}`);
  await envoyer('patch', `/chantiers/${chantier.id}/statut`, { statut: 'TERMINE' });
  const encaisse = async () => ((await (await request.get(`${api}/chantiers/${chantier.id}`, { headers: { Authorization: `Bearer ${session.token}` } })).json()) as { encaisse: boolean }).encaisse;
  expect(await encaisse()).toBe(false);

  const page = await allerSurPageAdmin(`/chantiers/${chantier.id}`);
  const fenetres = noterFenetres(page);
  await page.route(`**/api/chantiers/${chantier.id}/encaisse`, passerelleTexte);
  await page.getByRole('button', { name: 'Non encaissé' }).first().click();
  await expect.poll(() => fenetres).toEqual(["alert : Erreur lors de la mise à jour de l'encaissement."]);
  expect(await encaisse()).toBe(false);
  await page.unroute(`**/api/chantiers/${chantier.id}/encaisse`);
});
