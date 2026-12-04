import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Audit des droits de #764 (lot « Planning et devis, suites ») : un refus du serveur à « Désactiver la fiche » ou à
// « Réactiver la fiche » doit rester affiché. Le refus est simulé (403, message de la garde requireGestionClients) : il
// survient en vrai quand la session a perdu la gestion des clients, l'écran ouvert. La fiche relue reste inchangée.
test('refus du serveur à « Désactiver la fiche » et à « Réactiver la fiche » : message affiché, fiche inchangée', async ({ allerSurPageAdmin, creerClient, request, session, page: pageAdmin }) => {
  const REFUS = 'Accès réservé à l’administration et à l’assistante technique.';
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const actif = await creerClient(`client-desactivation-refus-actif-${suffixe}`);
  const desactive = await creerClient(`client-desactivation-refus-desactive-${suffixe}`);
  const headers = { Authorization: `Bearer ${session.token}` };
  expect((await request.delete(`${api}/clients/${desactive.id}`, { headers })).ok()).toBeTruthy();
  pageAdmin.on('dialog', (dialogue) => { void dialogue.accept(); });
  for (const [client, bouton, methode, signalee] of [
    [actif, 'Désactiver la fiche', 'DELETE', false],
    [desactive, 'Réactiver la fiche', 'PUT', true],
  ] as const) {
    const page = await allerSurPageAdmin(`/clients/${client.id}`);
    await page.route(`**/api/clients/${client.id}`, (route) => route.request().method() === methode
      ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: REFUS }) })
      : route.continue());
    await expect(page.getByRole('heading', { level: 1, name: client.raisonSociale })).toBeVisible();
    const refus = page.waitForResponse((r) => r.request().method() === methode && new URL(r.url()).pathname === `/api/clients/${client.id}`);
    await page.getByRole('button', { name: bouton, exact: true }).click();
    expect((await refus).status()).toBe(403);
    await expect(page.getByText(REFUS, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: bouton, exact: true })).toBeVisible();
    await expect(page.getByText('Client désactivé', { exact: true })).toHaveCount(signalee ? 1 : 0);
    await page.unroute(`**/api/clients/${client.id}`);
  }
});
