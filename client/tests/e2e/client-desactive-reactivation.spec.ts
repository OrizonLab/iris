import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Planning et devis, suites » (#438 suite, #747). Décision de Nelson du 04-12-2026, 05:33:43 UTC : « Devis signé d'un
// client desactivé : A refusé il faudrzit alors reactivé le client avant de pouvoir passer en chantier, idem pour l'envoi, la
// signature et les changement de status du devis. » Cadrage : refus 409 de la conversion en chantier (N1 : « Le client de ce
// devis est désactivé : le chantier ne peut pas être ouvert. Réactivez d’abord sa fiche. ») ; R4 : la liste des clients offre
// le filtre « Clients désactivés » aux comptes qui gèrent les clients, et rend la fiche désactivée atteignable ; #747 : la
// fiche propose « Réactiver la fiche » (PUT { actif: true }). Parcours : refus à l'écran Devis, fiche retrouvée par le filtre,
// réactivation, puis le même devis ouvre son chantier.

type Devis = { id: string; numero: string; objet: string; client: { id: string }; conversions: Array<{ cibleType: string }> };

test('devis signé d’un client désactivé : « Ouvrir le chantier » affiche le refus sans rien créer ; la fiche, retrouvée par le filtre « Clients désactivés », se réactive ; le même devis ouvre alors son chantier', async ({ allerSurPageAdmin, creerClient, request, session, page: pageAdmin }) => {
  test.slow();
  const REFUS = 'Le client de ce devis est désactivé : le chantier ne peut pas être ouvert. Réactivez d’abord sa fiche.';
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'get' | 'post' | 'put' | 'delete', path: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const client = await creerClient(`client-desactive-reactivation-${suffixe}`);
  const devis = await envoyer<Devis>('post', '/devis', { clientId: client.id, objet: `E2E Devis signé, client désactivé ${suffixe}`, lignes: [{ designation: 'Pose et mise en service', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] });
  await envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
  await envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
  // Désactivé par la route de l'application, après la signature de son devis.
  await envoyer('delete', `/clients/${client.id}`);
  const relireDevis = async () => (await envoyer<Devis[]>('get', '/devis')).find((d) => d.id === devis.id)!;
  const fenetres: string[] = [];
  pageAdmin.on('dialog', (dialogue) => { fenetres.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.dismiss(); });

  // Écran Devis : « Ouvrir le chantier » est refusé (409), le message affiché, aucun chantier ouvert.
  const page = await allerSurPageAdmin('/devis');
  const ligne = page.locator('li', { hasText: devis.objet });
  await expect(ligne).toHaveCount(1);
  // Montants au format français.
  await expect(ligne).toContainText('HT 100,00 € · TVA 20,00 € · TTC 120,00 €');
  const conversionRefusee = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/devis/${devis.id}/convertir`);
  await ligne.getByRole('button', { name: 'Ouvrir le chantier', exact: true }).click();
  const refus = await conversionRefusee;
  expect(refus.status()).toBe(409);
  expect(await refus.json()).toEqual({ error: REFUS });
  await expect(page.getByRole('alert').filter({ hasText: REFUS })).toHaveText(REFUS);
  expect((await relireDevis()).conversions).toEqual([]);
  await expect(ligne.getByText('Chantier issu de ce devis')).toHaveCount(0);

  // Liste des clients : le client désactivé n'y est pas ; le filtre « Clients désactivés » le montre.
  await page.goto('/clients', { waitUntil: 'networkidle' });
  const filtre = page.getByRole('checkbox', { name: 'Clients désactivés' });
  await expect(filtre).toBeVisible();
  await expect(filtre).not.toBeChecked();
  await page.getByRole('searchbox', { name: 'Rechercher un client' }).fill(client.raisonSociale);
  await expect(page.getByText('Aucun client ne correspond à cette recherche.')).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(client.raisonSociale) })).toHaveCount(0);
  const listeDesactives = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/clients' && new URL(r.url()).searchParams.get('actif') === 'false');
  await filtre.check();
  expect((await listeDesactives).status()).toBe(200);
  const lien = page.getByRole('list', { name: 'Liste des clients' }).getByRole('link', { name: new RegExp(client.raisonSociale) });
  await expect(lien).toHaveCount(1);

  // Fiche du client désactivé : signalée, avec « Réactiver la fiche », sans « Désactiver la fiche ».
  await lien.click();
  await expect(page).toHaveURL(new RegExp(`/clients/${client.id}$`));
  await expect(page.getByRole('heading', { level: 1, name: client.raisonSociale })).toBeVisible();
  await expect(page.getByText('Client désactivé', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Désactiver la fiche', exact: true })).toHaveCount(0);
  const reactivation = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/clients/${client.id}`);
  await page.getByRole('button', { name: 'Réactiver la fiche', exact: true }).click();
  const reponseReactivation = await reactivation;
  expect(reponseReactivation.status()).toBe(200);
  expect(reponseReactivation.request().postDataJSON()).toEqual({ actif: true });
  // Relue : la fiche n'est plus signalée et propose de nouveau « Désactiver la fiche » ; aucune confirmation n'est demandée.
  await expect(page.getByText('Client désactivé', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Désactiver la fiche', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Réactiver la fiche', exact: true })).toHaveCount(0);
  expect((await envoyer<{ actif: boolean }>('get', `/clients/${client.id}`)).actif).toBe(true);
  expect(fenetres).toEqual([]);

  // Retour à l'écran Devis : le même devis ouvre son chantier (201), sans message de refus.
  await page.goto('/devis', { waitUntil: 'networkidle' });
  await expect(page.getByRole('alert').filter({ hasText: REFUS })).toHaveCount(0);
  const conversion = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/devis/${devis.id}/convertir`);
  await ligne.getByRole('button', { name: 'Ouvrir le chantier', exact: true }).click();
  expect((await conversion).status()).toBe(201);
  await expect(ligne.getByText('Chantier issu de ce devis')).toBeVisible();
  await expect(ligne.getByRole('button', { name: 'Ouvrir le chantier', exact: true })).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: REFUS })).toHaveCount(0);
  expect((await relireDevis()).conversions.map((c) => c.cibleType)).toEqual(['CHANTIER']);
  expect(fenetres).toEqual([]);
});
