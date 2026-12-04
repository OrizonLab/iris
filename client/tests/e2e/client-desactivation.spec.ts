import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Planning et devis, suites » (#747 et N4 du cadrage). Décision de Nelson du 04-12-2026 : un client désactivé doit être
// réactivé avant que ses devis soient passés en chantier, signés, envoyés ou changent de statut ; les messages « Réactivez
// d’abord sa fiche » renvoient donc à une action réelle. La fiche propose « Désactiver la fiche » (DELETE, avec confirmation)
// et « Réactiver la fiche » (PUT { actif: true }) aux comptes qui gèrent les clients (gereLesClients : administration,
// directeur, assistante technique), et le filtre « Clients désactivés » de la liste leur est réservé ; les autres comptes
// consultent la fiche sans ces actions. Refuser la confirmation ne désactive rien.

type Compte = { id: string };

test('« Désactiver la fiche » demande confirmation : refusée, rien ne change ; acceptée, la fiche est désactivée et sort de la liste ; l’assistante technique la réactive ; le conducteur n’a ni le filtre ni ces actions', async ({ allerSurPageAdmin, creerClient, request, session, connexion, page: pageAdmin }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'get' | 'post', path: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const client = await creerClient(`client-desactivation-${suffixe}`);
  const actif = async () => (await envoyer<{ actif: boolean }>('get', `/clients/${client.id}`)).actif;
  const assistante = await envoyer<Compte>('post', '/users', { email: `client-desactivation.assistante.${suffixe}@iris.test`, name: `Assistante technique ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
  const conducteur = await envoyer<Compte>('post', '/users', { email: `client-desactivation.conducteur.${suffixe}@iris.test`, name: `Conducteur ${suffixe}`, role: 'CONDUCTEUR_TRAVAUX' });

  // Confirmation : refusée d'abord, acceptée ensuite.
  const fenetres: string[] = [];
  let accepter = false;
  pageAdmin.on('dialog', (dialogue) => { fenetres.push(`${dialogue.type()} : ${dialogue.message()}`); void (accepter ? dialogue.accept() : dialogue.dismiss()); });
  const suppressions: string[] = [];
  pageAdmin.on('request', (r) => { if (r.method() === 'DELETE' && new URL(r.url()).pathname.startsWith('/api/clients/')) suppressions.push(r.url()); });

  const page = await allerSurPageAdmin(`/clients/${client.id}`);
  await expect(page.getByRole('heading', { level: 1, name: client.raisonSociale })).toBeVisible();
  await expect(page.getByText('Client désactivé', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Réactiver la fiche', exact: true })).toHaveCount(0);
  const desactiver = page.getByRole('button', { name: 'Désactiver la fiche', exact: true });
  await expect(desactiver).toBeVisible();

  // Confirmation refusée : aucune requête, la fiche reste active.
  await desactiver.click();
  await expect.poll(() => fenetres.length).toBe(1);
  expect(fenetres[0]).toMatch(/^confirm : Désactiver la fiche de /);
  expect(fenetres[0]).toContain(client.raisonSociale);
  expect(suppressions).toEqual([]);
  expect(await actif()).toBe(true);
  await expect(page.getByText('Client désactivé', { exact: true })).toHaveCount(0);
  await expect(desactiver).toBeVisible();

  // Confirmation acceptée : DELETE (200), fiche signalée « Client désactivé », « Réactiver la fiche » proposé.
  accepter = true;
  const desactivation = page.waitForResponse((r) => r.request().method() === 'DELETE' && new URL(r.url()).pathname === `/api/clients/${client.id}`);
  await desactiver.click();
  expect((await desactivation).status()).toBe(200);
  expect(fenetres).toHaveLength(2);
  expect(fenetres[1]).toMatch(/^confirm : Désactiver la fiche de /);
  await expect(page.getByText('Client désactivé', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Réactiver la fiche', exact: true })).toBeVisible();
  await expect(desactiver).toHaveCount(0);
  expect(suppressions).toHaveLength(1);
  expect(await actif()).toBe(false);

  // Liste : hors de la liste ordinaire, présente avec le filtre « Clients désactivés ».
  await page.goto('/clients', { waitUntil: 'networkidle' });
  await page.getByRole('searchbox', { name: 'Rechercher un client' }).fill(client.raisonSociale);
  await expect(page.getByText('Aucun client ne correspond à cette recherche.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Clients désactivés' }).check();
  await expect(page.getByRole('list', { name: 'Liste des clients' }).getByRole('link', { name: new RegExp(client.raisonSociale) })).toHaveCount(1);

  // Le conducteur lit les clients sans les gérer : ni filtre « Clients désactivés », ni « Désactiver la fiche » ou « Réactiver
  // la fiche », sur la fiche désactivée comme sur une fiche active.
  const actifTemoin = await creerClient(`client-desactivation-temoin-${suffixe}`);
  const vueConducteur = await connexion(conducteur);
  await vueConducteur.goto('/clients', { waitUntil: 'networkidle' });
  await expect(vueConducteur.getByRole('searchbox', { name: 'Rechercher un client' })).toBeVisible();
  await expect(vueConducteur.getByRole('checkbox', { name: 'Clients désactivés' })).toHaveCount(0);
  for (const id of [client.id, actifTemoin.id]) {
    await vueConducteur.goto(`/clients/${id}`, { waitUntil: 'networkidle' });
    await expect(vueConducteur.getByRole('note').filter({ hasText: 'Consultation seule' })).toBeVisible();
    await expect(vueConducteur.getByRole('button', { name: 'Désactiver la fiche', exact: true })).toHaveCount(0);
    await expect(vueConducteur.getByRole('button', { name: 'Réactiver la fiche', exact: true })).toHaveCount(0);
  }

  // L'assistante technique gère les clients : elle a le filtre et réactive la fiche (PUT, 200), sans confirmation.
  const vueAssistante = await connexion(assistante);
  const fenetresAssistante: string[] = [];
  vueAssistante.on('dialog', (dialogue) => { fenetresAssistante.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.dismiss(); });
  await vueAssistante.goto('/clients', { waitUntil: 'networkidle' });
  await expect(vueAssistante.getByRole('checkbox', { name: 'Clients désactivés' })).toBeVisible();
  await vueAssistante.goto(`/clients/${client.id}`, { waitUntil: 'networkidle' });
  await expect(vueAssistante.getByText('Client désactivé', { exact: true })).toBeVisible();
  const reactivation = vueAssistante.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/clients/${client.id}`);
  await vueAssistante.getByRole('button', { name: 'Réactiver la fiche', exact: true }).click();
  expect((await reactivation).status()).toBe(200);
  await expect(vueAssistante.getByText('Client désactivé', { exact: true })).toHaveCount(0);
  await expect(vueAssistante.getByRole('button', { name: 'Désactiver la fiche', exact: true })).toBeVisible();
  expect(fenetresAssistante).toEqual([]);
  expect(await actif()).toBe(true);
});
