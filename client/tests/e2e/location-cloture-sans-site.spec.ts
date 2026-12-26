import { randomInt } from 'node:crypto';
import type { APIRequestContext, Page, Request } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « refus de la clôture d'une location financée sans site de livraison ». Réponse de Nelson du 26-12-2026 (13:28:01 UTC) à
// la carte « Location clôturée sans adresse : que faire, puisque l'émission sera bloquée ? » : « Refuser la clôture sans adresse » ;
// conséquence affichée : « Iris refuse de clôturer une location financée sans site de livraison ». Réserve R-1066-1 de l'avis de
// l'expert-comptable sur #1066 : une location clôturée ne se modifie plus, et sans site les factures de son matériel en livraison
// de biens seraient refusées sans remède.
//
// Parcours critique (règle 2 de la méthode : documents figés, refus côté API), dans Chromium, libellés français, dates JJ-MM-AAAA.
// Une assistante technique ouvre la fiche d'une location financée sans site de livraison, demande « Clôturer le contrat » avec un
// motif : le dialogue affiche le refus du serveur, reste ouvert avec la saisie, et la location reste active (fiche et API). Elle
// renseigne le site par « Modifier », avec un motif, puis clôture : la fiche dit « Terminé », l'historique la clôture, et plus
// aucune action n'est offerte. Aucun montant ne change. Base conservée : le test crée ses clients, son financeur, sa location et son
// compte, d'un suffixe propre, sans dépendre d'un autre fichier (parcours répartis en quatre parts). L'écran n'est pas changé par
// le lot : il affiche le refus du serveur (DialogueMotif), comme tout refus de la clôture.

// Texte du code (server/src/domaines/contratsRecurrents/locationFactures.ts, REFUS_CLOTURE_LOCATION_SANS_SITE), apostrophe
// typographique et guillemets français.
const REFUS_CLOTURE = 'Une location financée ne se clôture qu’avec son site de livraison : renseignez-le sur la location (« Modifier »), puis clôturez-la. Une location clôturée ne se modifie plus.';

type Site = { id: string; nom: string };
type Location = { id: string; libelle: string; statut: string; siteLivraisonId: string | null };
type Entree = { action: string; motif: string | null };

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
const cheminDe = (r: Request) => new URL(r.url()).pathname;
// Fiche : valeur d'un terme de la liste de définitions.
const valeurFiche = (page: Page, terme: string) => page.locator('dl').first().locator(':scope > div').filter({ has: page.getByText(terme, { exact: true }) }).locator('dd');
const ACTIONS = ['Modifier', 'Clôturer le contrat', 'Annuler le contrat'];

test.describe('Refus de la clôture d’une location financée sans site de livraison (réponse de Nelson du 26-12-2026, « Refuser la clôture sans adresse »)', () => {
  // Lectures écartées : une clôture admise sans site ; un refus que l'écran n'afficherait pas, ou qui fermerait le dialogue en
  // perdant le motif ; une location relue « Terminé » après le refus ; un refus figé après la pose du site ; une clôture qui
  // retirerait le site ; une écriture de l'écran autre que les trois attendues.
  test('assistante technique, location sans site : « Clôturer le contrat » avec un motif affiche le refus du serveur dans le dialogue, qui garde la saisie, et la location reste active ; le site posé par « Modifier », la clôture passe, la fiche dit « Terminé » et l’historique la clôture', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    const a = outilsApi(request, session.token);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const clientFinanceur = await creerClient(`Financement CLO ${suffixe}`);
    const financeur = await a.envoyer<{ id: string }>('post', '/financeurs', { clientId: clientFinanceur.id }, 201);
    const locataire = await creerClient(`Locataire CLO ${suffixe}`, false);
    const nomSite = `Dépôt CLO ${suffixe}`;
    const site = await a.envoyer<Site>('post', `/clients/${locataire.id}/sites`, { nom: nomSite, adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô' }, 201);
    const libelle = `Nacelle CLO ${suffixe}`;
    const location = await a.envoyer<Location>('post', '/contrats-recurrents', {
      clientId: locataire.id, type: 'LOCATION', libelle, dateDebut: '15-01-2027', dateSignature: '20-12-2026', periodiciteFacturationMois: 3, terme: 'A_ECHOIR',
      dureeEngagementMois: 36, financeurId: financeur.id, numeroDossier: `DOS-CLO-${suffixe}`, loyerHt: '1234,56',
    }, 201);
    expect([location.statut, location.siteLivraisonId], 'location active sans site').toEqual(['ACTIF', null]);
    const assistante = await a.envoyer<{ id: string }>('post', '/users', { email: `clo.at.${suffixe}@iris.test`, name: `Assistante CLO ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });

    const page = await connexion(assistante);
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    const requetes: Request[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/')) requetes.push(r); });
    const reponseStatut = () => page.waitForResponse((r) => cheminDe(r.request()) === `/api/contrats-recurrents/${location.id}/statut` && r.request().method() === 'PATCH');

    // 1. Fiche : location active, site « Non renseigné », dates en JJ-MM-AAAA.
    await page.goto(`/contrats-recurrents/${location.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: libelle })).toBeVisible();
    await expect(valeurFiche(page, 'Statut')).toHaveText('Actif');
    await expect(valeurFiche(page, 'Site de livraison')).toHaveText('Non renseigné');
    await expect(valeurFiche(page, 'Date de début')).toHaveText('15-01-2027');

    // 2. Clôture demandée sans site : le refus du serveur s'affiche dans le dialogue, qui reste ouvert avec le motif saisi.
    await page.getByRole('button', { name: 'Clôturer le contrat', exact: true }).click();
    const dialogue = page.getByRole('dialog', { name: 'Clôturer le contrat récurrent' });
    await expect(dialogue).toBeVisible();
    const champMotif = dialogue.getByRole('textbox', { name: 'Motif (obligatoire)' });
    const motif = `Fin de la location chez le financeur CLO ${suffixe}`;
    await champMotif.fill(motif);
    const attenteRefus = reponseStatut();
    await dialogue.getByRole('button', { name: 'Clôturer le contrat', exact: true }).click();
    const refus = await attenteRefus;
    expect(refus.status(), await refus.text()).toBe(409);
    expect(await refus.json()).toEqual({ error: REFUS_CLOTURE });
    expect(refus.request().postDataJSON()).toEqual({ statut: 'TERMINE', motif });
    await expect(dialogue.getByRole('alert')).toHaveText(REFUS_CLOTURE);
    await expect(champMotif, 'le motif saisi est gardé').toHaveValue(motif);
    expect(await a.lire<Location>(`/contrats-recurrents/${location.id}`), 'location relue par l’API : active, sans site').toMatchObject({ statut: 'ACTIF', siteLivraisonId: null });
    expect((await a.lire<Entree[]>(`/contrats-recurrents/${location.id}/journal-saisies`)).map((e) => e.action), 'aucune entrée de clôture').not.toContain('CLOTURE');
    await dialogue.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(dialogue).toHaveCount(0);
    await expect(valeurFiche(page, 'Statut')).toHaveText('Actif');
    for (const action of ACTIONS) await expect(page.getByRole('button', { name: action, exact: true }), `${action} : toujours offert`).toBeVisible();

    // 3. Site renseigné par « Modifier », avec un motif.
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const edition = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier la location financée' }) });
    await expect(edition).toBeVisible();
    const listeSite = edition.getByRole('combobox', { name: /^Site de livraison \(facultatif\)/ });
    await expect(listeSite).toHaveValue('');
    await listeSite.selectOption(site.id);
    await edition.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true }).fill(`Site de livraison renseigné CLO ${suffixe}`);
    const attenteSite = page.waitForResponse((r) => cheminDe(r.request()) === `/api/contrats-recurrents/${location.id}` && r.request().method() === 'PATCH');
    await edition.getByRole('button', { name: 'Enregistrer les modifications', exact: true }).click();
    const pose = await attenteSite;
    expect(pose.status(), await pose.text()).toBe(200);
    expect(pose.request().postDataJSON()).toMatchObject({ siteLivraisonId: site.id });
    await expect(edition).toHaveCount(0);
    await expect(valeurFiche(page, 'Site de livraison')).toHaveText(`${nomSite} — 8 allée des Travaux, Porte 2, 50000 Saint-Lô`);

    // 4. Clôture de nouveau demandée : elle passe ; plus aucune action ; la fiche et l'historique disent la clôture.
    await page.getByRole('button', { name: 'Clôturer le contrat', exact: true }).click();
    await expect(dialogue).toBeVisible();
    await expect(dialogue.getByRole('alert'), 'aucun refus resté affiché').toHaveCount(0);
    await champMotif.fill(motif);
    const attenteCloture = reponseStatut();
    await dialogue.getByRole('button', { name: 'Clôturer le contrat', exact: true }).click();
    const cloture = await attenteCloture;
    expect(cloture.status(), await cloture.text()).toBe(200);
    await expect(dialogue).toHaveCount(0);
    for (const action of ACTIONS) await expect(page.getByRole('button', { name: action, exact: true }), `${action} : plus offert`).toHaveCount(0);
    await expect(valeurFiche(page, 'Statut')).toHaveText('Terminé');
    await expect(valeurFiche(page, 'Site de livraison')).toHaveText(`${nomSite} — 8 allée des Travaux, Porte 2, 50000 Saint-Lô`);
    const historique = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
    await expect(historique).toContainText('Statut : Actif → Terminé');
    await expect(historique).toContainText(`Motif : ${motif}`);
    expect(await a.lire<Location>(`/contrats-recurrents/${location.id}`), 'location relue par l’API : terminée, site gardé').toMatchObject({ statut: 'TERMINE', siteLivraisonId: site.id });
    const actions = (await a.lire<Entree[]>(`/contrats-recurrents/${location.id}/journal-saisies`)).map((e) => e.action);
    expect(actions.filter((x) => x === 'CLOTURE'), 'une seule entrée de clôture').toHaveLength(1);

    expect(requetes.filter((r) => r.method() !== 'GET').map((r) => `${r.method()} ${cheminDe(r)}`), 'écritures de l’écran').toEqual([
      `PATCH /api/contrats-recurrents/${location.id}/statut`, `PATCH /api/contrats-recurrents/${location.id}`, `PATCH /api/contrats-recurrents/${location.id}/statut`,
    ]);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });
});
