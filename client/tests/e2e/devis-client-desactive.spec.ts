import type { APIRequestContext } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Planning et devis : affaire annulée, client désactivé » (#438). Décision de Nelson du 30-11-2026, 18:29:01 UTC :
// « Devis pour un client desactivé : A refusée » (lecture retenue : aucun devis ne naît pour lui, comme la conversion).
// Cadrage, amendements : C1 (duplication et révision refusées aussi, choix par défaut, à confirmer) ; C2 (la modification qui
// garde un client devenu désactivé reste permise, choix par défaut déclaré) ; N1 (409, « … Réactivez d’abord sa fiche. »).
// À l'écran : le devis d'un client désactivé depuis s'enregistre toujours, son client gardé ; « Dupliquer » et « Créer une
// révision » affichent le refus, sans rien créer.

const REFUS = 'Ce client est désactivé : il ne reçoit plus de nouveau devis. Réactivez d’abord sa fiche.';
type Devis = { id: string; numero: string; version: number; objet: string; dossierId: string; client: { id: string }; origineDevisId?: string | null };

test('devis d’un client désactivé depuis : la modification qui garde le client s’enregistre ; « Dupliquer » et « Créer une révision » affichent le refus, sans rien créer', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'get' | 'post' | 'put', path: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const client = await creerClient(`devis-client-desactive-${suffixe}`);
  const lignes = [{ designation: 'Pose et mise en service', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }];
  const brouillon = await envoyer<Devis>('post', '/devis', { clientId: client.id, objet: `E2E Devis brouillon client désactivé ${suffixe}`, lignes });
  const signe = await envoyer<Devis>('post', '/devis', { clientId: client.id, objet: `E2E Devis signé client désactivé ${suffixe}`, lignes });
  await envoyer('put', `/devis/${signe.id}/statut`, { statut: 'ENVOYE' });
  await envoyer('post', `/devis/${signe.id}/signature`, { signataire: 'Client E2E', confirme: true });
  // Désactivé par la route de l'application, après la naissance de ses devis.
  const desactivation = await request.delete(`${api}/clients/${client.id}`, { headers });
  expect(desactivation.ok(), await desactivation.text()).toBeTruthy();
  const devisDuClient = async (r: APIRequestContext = request) => {
    const reponse = await r.get(`${api}/devis`, { headers });
    expect(reponse.ok()).toBeTruthy();
    return (await reponse.json() as Devis[]).filter((d) => d.client.id === client.id);
  };
  expect((await devisDuClient()).map((d) => d.id).sort()).toEqual([brouillon.id, signe.id].sort());

  const page = await allerSurPageAdmin('/devis');
  const ligne = (objet: string) => page.getByRole('listitem').filter({ hasText: objet });
  const select = page.getByRole('combobox', { name: 'Client du devis' });

  // Modification qui garde le client désactivé : le formulaire le présente, l'enregistrement passe (200), client gardé.
  await ligne(brouillon.objet).getByRole('button', { name: 'Modifier', exact: true }).click();
  await expect(select).toHaveValue(client.id);
  // Lot « Sélecteur de clients commun » (#139, choix C4, par défaut, à confirmer) : le client désactivé gardé en
  // modification est suffixé « (client désactivé) », comme sur la fiche chantier.
  await expect(select.locator(`option[value="${client.id}"]`)).toHaveText(`${client.raisonSociale} (client désactivé)`);
  const objetModifie = `E2E Devis brouillon modifié client désactivé ${suffixe}`;
  await page.getByRole('textbox', { name: 'Objet' }).fill(objetModifie);
  const edition = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/devis/${brouillon.id}`);
  await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  const editionRecue = await edition;
  expect(editionRecue.status(), await editionRecue.text()).toBe(200);
  await expect(ligne(objetModifie)).toBeVisible();
  expect((await devisDuClient()).find((d) => d.id === brouillon.id)).toMatchObject({ objet: objetModifie, client: { id: client.id } });
  await expect(page.getByRole('alert').filter({ hasText: REFUS })).toHaveCount(0);

  // « Dupliquer » : refusé (409), le message affiché, aucun duplicata.
  const duplication = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/devis/${brouillon.id}/duplication`);
  await ligne(objetModifie).getByRole('button', { name: 'Dupliquer', exact: true }).click();
  expect((await duplication).status()).toBe(409);
  await expect(page.getByRole('alert').filter({ hasText: REFUS })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: REFUS })).toHaveText(REFUS);
  await expect(ligne(objetModifie)).toHaveCount(1);
  expect((await devisDuClient()).map((d) => d.id).sort()).toEqual([brouillon.id, signe.id].sort());

  // « Créer une révision » du devis signé : refusée (409), le message affiché, aucune nouvelle version, pas d'édition ouverte.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('alert').filter({ hasText: REFUS })).toHaveCount(0);
  const revision = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/devis/${signe.id}/revisions`);
  await ligne(signe.objet).getByRole('button', { name: 'Créer une révision', exact: true }).click();
  expect((await revision).status()).toBe(409);
  await expect(page.getByRole('alert').filter({ hasText: REFUS })).toHaveText(REFUS);
  await expect(page.getByRole('heading', { name: 'Modifier le brouillon' })).toHaveCount(0);
  const apres = await devisDuClient();
  expect(apres.map((d) => d.id).sort()).toEqual([brouillon.id, signe.id].sort());
  expect(apres.filter((d) => d.dossierId === signe.dossierId).map((d) => d.version)).toEqual([1]);
});
