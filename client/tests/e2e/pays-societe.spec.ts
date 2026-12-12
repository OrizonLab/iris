import type { APIRequestContext, Page, Request } from '@playwright/test';
import { test, expect } from './fixtures';

// Lot FE-2a-1, pays codé de la société (cadrage FE-2a v3 du 06-12-2026, section « FE-2a-1 », « Tests » ; contrat commun du lot,
// « Écrans » ; réponses Q2 A et Q13 A de Nelson du 06-12-2026 ; option A de Q13, telle que posée : « Le code pays devient la
// seule source »). Écran Société : « le champ texte « Pays » devient une liste des pays (libellés français, PAYS_PAR_LIBELLE
// et libellePays de client/src/lib/pays.ts), « France » présélectionnée ; l'écran envoie codePays seul, jamais pays ; en
// lecture seule, il affiche le libellé du pays, jamais le code. Libellé du champ : « Pays ». » Critère 2 : « l'entrée SOCIETE
// porte codePays FR → BE et se lit à l'écran « Pays : France → Belgique » » (journal d'administration : « Pays : France »
// avant, « Pays : Belgique » après).
//
// La base E2E est partagée par tous les parcours (un seul à la fois) : chaque parcours remet la société en France à son
// départ et à sa fin, même en cas d'échec, pour que les documents des autres parcours gardent leur en-tête.
const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

type Societe = Record<string, unknown> & { codePays?: string };

async function lireSociete(request: APIRequestContext, token: string) {
  const reponse = await request.get(`${api}/company`, { headers: { Authorization: `Bearer ${token}` } });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
  return reponse.json() as Promise<Societe>;
}

async function ecrireCodePays(request: APIRequestContext, token: string, codePays: string) {
  const reponse = await request.put(`${api}/company`, { headers: { Authorization: `Bearer ${token}` }, data: { codePays } });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
}

async function enFrance(request: APIRequestContext, token: string, parcours: () => Promise<void>) {
  await ecrireCodePays(request, token, 'FR');
  try {
    await parcours();
  } finally {
    await ecrireCodePays(request, token, 'FR');
  }
}

const sansDefilementHorizontal = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
};
const estEnvoiSociete = (r: Request) => r.method() === 'PUT' && new URL(r.url()).pathname === '/api/company';

test.describe('Pays de la société (FE-2a-1)', () => {
  test('le super administrateur choisit le pays dans la liste, « France » présélectionnée ; l’écran envoie le code seul ; relu après rechargement ; le journal d’administration le lit « Pays : France » puis « Pays : Belgique », à 375 px', async ({ allerSurPageAdmin, request, session }) => {
    test.slow();
    await enFrance(request, session.token, async () => {
      const page = await allerSurPageAdmin('/societe');
      await page.setViewportSize({ width: 375, height: 800 });
      const pays = page.getByRole('combobox', { name: 'Pays', exact: true });
      await expect(pays).toHaveValue('FR');
      await expect(pays.locator('option:checked')).toHaveText('France');
      // Liste en clair, triée à la française, la même que celle des sites : 249 pays, aucun code brut.
      const libelles = await pays.locator('option').allTextContents();
      expect(libelles).toHaveLength(249);
      expect(new Set(libelles).size).toBe(249);
      expect([...libelles].sort(new Intl.Collator('fr', { sensitivity: 'base' }).compare)).toEqual(libelles);
      expect(libelles.filter((libelle) => /^[A-Z]{2}$/.test(libelle))).toEqual([]);
      expect(libelles).toEqual(expect.arrayContaining(['Belgique', 'France', 'Suisse', 'Côte d’Ivoire', 'La Réunion']));
      // L'ancien champ texte « Pays » a disparu : un seul champ de ce nom, la liste.
      await expect(page.getByLabel('Pays', { exact: true })).toHaveCount(1);

      // « Belgique » choisie : le corps envoyé porte codePays BE et aucune clé `pays`.
      await pays.selectOption({ label: 'Belgique' });
      const envoi = page.waitForRequest(estEnvoiSociete);
      const reponse = page.waitForResponse((r) => estEnvoiSociete(r.request()));
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      expect((await reponse).status()).toBe(200);
      const corps = (await envoi).postDataJSON() as Record<string, unknown>;
      expect(corps.codePays).toBe('BE');
      expect(corps).not.toHaveProperty('pays');
      await expect(page.getByText('Identité de la société enregistrée.')).toBeVisible();
      await sansDefilementHorizontal(page);

      // Relu après rechargement, et par l'API : le code BE, sans `pays`.
      await page.reload({ waitUntil: 'networkidle' });
      await expect(pays).toHaveValue('BE');
      await expect(pays.locator('option:checked')).toHaveText('Belgique');
      const societe = await lireSociete(request, session.token);
      expect(societe.codePays).toBe('BE');
      expect(societe).not.toHaveProperty('pays');

      // Journal d'administration : l'entrée « Société (identité et exercice comptable) » la plus récente porte le pays en clair, avant
      // et après (libellé du type SOCIETE depuis le lot « Date de clôture de l'exercice », cadrage v3, § 3).
      await page.goto('/admin', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Journal', exact: true }).click();
      const tableau = page.getByRole('table', { name: 'Entrées du journal' });
      const ligne = tableau.locator('tbody tr').filter({ hasText: 'Société (identité et exercice comptable)' }).first();
      // Colonnes : date, auteur, type, action, cible, avant, après. Avant « Pays : France », après « Pays : Belgique » (le sens
      // compte : l'entrée de la remise en France, d'un passage précédent, porterait l'inverse).
      const cellules = ligne.locator('td');
      await expect(cellules.nth(5).getByRole('listitem').filter({ hasText: /^Pays :/ })).toHaveText(['Pays : France']);
      await expect(cellules.nth(6).getByRole('listitem').filter({ hasText: /^Pays :/ })).toHaveText(['Pays : Belgique']);
      await expect(cellules.first()).toHaveText(/^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$/);
      await expect(ligne).not.toContainText(/codePays|Pays : (FR|BE)\b/);
    });
  });

  test('un administrateur voit le pays de la société en lecture seule, par son libellé et jamais par son code, sans pouvoir l’enregistrer, à 375 px', async ({ connexion, request, session }) => {
    const suffixe = Date.now();
    const creation = await request.post(`${api}/users`, { headers: { Authorization: `Bearer ${session.token}` }, data: { email: `fe2a1.admin.${suffixe}@iris.test`, name: `Administrateur FE-2a-1 ${suffixe}`, role: 'ADMIN' } });
    expect(creation.ok(), await creation.text()).toBeTruthy();
    const administrateur = await creation.json() as { id: string };
    await enFrance(request, session.token, async () => {
      await ecrireCodePays(request, session.token, 'BE');
      const page = await connexion(administrateur);
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto('/societe', { waitUntil: 'networkidle' });
      const pays = page.getByLabel('Pays', { exact: true });
      await expect(pays).toHaveValue('Belgique');
      await expect(pays).toBeDisabled();
      await expect(page.getByRole('combobox', { name: 'Pays', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Enregistrer' })).toHaveCount(0);
      await expect(page.getByText('Seul un super administrateur peut modifier ces informations.')).toBeVisible();
      await sansDefilementHorizontal(page);
      // Le code ne s'affiche nulle part, ni comme valeur d'un champ.
      await expect(page.getByText(/^(BE|FR)$/)).toHaveCount(0);
      expect(await page.locator('input').evaluateAll((champs) => champs.map((c) => (c as HTMLInputElement).value).filter((v) => v === 'BE'))).toEqual([]);
    });
  });
});
