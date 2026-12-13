// Lot FE-2c-1 : écran « Mentions & CGV » — indemnité forfaitaire pour frais de recouvrement et conditions d'escompte
// obligatoires, aide sous l'indemnité, création, consultation et publication d'une version, entrées du journal des paramètres
// et des droits (cadrage FE-2c v2 du 13-12-2026, § 2.5 et § 8.2 ; Q10 A de Nelson du 06-12-2026 ; MC-8, choix par défaut, à
// confirmer : journal de la création et de la publication). Lot FE-2c-1b (« QF-1: A » de Nelson du 13-12-2026 ; cadrage
// FE-2c-1b v2, périmètre 4, MC-22, choix d'affichage par défaut, à confirmer) : l'indemnité est imprimée sur les factures et les
// avoirs, sauf ceux d'un client particulier ; l'aide le dit, demande de ne pas la répéter dans « Pénalités » et ne réserve
// « Sans objet » qu'à une société qui ne facture que des particuliers (texte de l'avis de l'expert-comptable, réserve RB-2).
//
// Parcours critique (règle 2 : documents figés et mentions des factures) joué dans un vrai navigateur, libellés en français,
// dates en JJ-MM-AAAA. L'état partagé (version active des mentions légales) est relu au début et rétabli à la fin.
import type { APIRequestContext, Page } from '@playwright/test';
import { dateDuJour, expect, horsDuPassageDeMinuit, test } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const entetes = (token: string) => ({ Authorization: `Bearer ${token}` });
const REFUS_TEXTES = 'Les mentions, les CGV, les pénalités, les conditions d’escompte et l’indemnité forfaitaire sont obligatoires.';
const AIDE_INDEMNITE = 'Ce texte est imprimé sur les factures et les avoirs de tout client qui n’est pas un particulier (professionnel, entité publique, association) : ne le répétez pas dans « Pénalités ». N’écrivez « Sans objet » que si vous ne facturez que des particuliers, et publiez une nouvelle version avant de facturer un autre client.';
type Version = { id: string; version: number; actif: boolean; publieeLe: string | null; indemniteForfaitaire: string | null };

async function versions(request: APIRequestContext, token: string): Promise<Version[]> {
  const reponse = await request.get(`${api}/mentions-legales`, { headers: entetes(token) });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
  return reponse.json();
}
const champ = (page: Page, libelle: string) => page.getByLabel(libelle, { exact: true });

test.describe('mentions légales : indemnité forfaitaire et escompte obligatoires, journal des versions (FE-2c-1)', () => {
  // Q10 A : les cinq textes sont obligatoires. Le navigateur refuse un texte vide (attribut `required`) sans rien envoyer ; un
  // texte fait d'espaces passe le navigateur et le serveur le refuse, son message affiché tel quel, sans version créée.
  // L'aide de l'indemnité (MC-22) est la description accessible du champ, en entier. Puis la version se crée, se consulte
  // (indemnité sous son libellé), se publie : « Active », « Publiée le JJ-MM-AAAA ». Le journal des paramètres et des droits
  // montre la création (texte de l'indemnité) et la publication (« Publiée le » en JJ-MM-AAAA), sous « Mentions légales,
  // version N ». Lectures écartées : un escompte ou une indemnité facultatifs, un avertissement absent, la clé brute ou la
  // date ISO au journal, l'aide d'avant FE-2c-1b (« pas encore imprimé ») restée à l'écran.
  test('l’administration crée une version avec l’indemnité forfaitaire, la voit refusée sans elle, la consulte, la publie et la retrouve au journal', async ({ connexion, request, session }) => {
    await horsDuPassageDeMinuit();
    const depart = await versions(request, session.token);
    const active = depart.find((v) => v.actif && v.publieeLe);
    expect(active, 'une version active publiée (fixture session)').toBeTruthy();
    const suffixe = `${Date.now()}`;
    const textes = {
      'Mentions légales': `Mentions du parcours FE-2c-1 ${suffixe}`,
      'Conditions générales de vente': `CGV du parcours FE-2c-1 ${suffixe}`,
      'Pénalités de retard': `Pénalités du parcours FE-2c-1 ${suffixe}`,
      'Conditions d’escompte': `Escompte du parcours FE-2c-1 ${suffixe}`,
    };
    const indemnite = `Indemnité du parcours FE-2c-1 ${suffixe}`;
    try {
      const page = await connexion('SA');
      await page.goto('/mentions-legales', { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { name: 'Mentions légales et CGV', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Nouvelle version' }).click();

      // Les cinq champs, sous leur libellé ; l'escompte et l'indemnité sont obligatoires ; l'aide décrit l'indemnité.
      for (const libelle of [...Object.keys(textes), 'Indemnité forfaitaire pour frais de recouvrement']) {
        await expect(champ(page, libelle), libelle).toBeVisible();
        await expect(champ(page, libelle), `${libelle} : obligatoire`).toHaveAttribute('required', '');
      }
      await expect(champ(page, 'Indemnité forfaitaire pour frais de recouvrement')).toHaveAttribute('name', 'indemniteForfaitaire');
      await expect(champ(page, 'Indemnité forfaitaire pour frais de recouvrement')).toHaveAccessibleDescription(AIDE_INDEMNITE);
      await expect(page.locator('#aide-indemnite')).toHaveText(AIDE_INDEMNITE);
      await expect(page.getByText('pas encore imprimé', { exact: false })).toHaveCount(0);

      // Indemnité vide : le navigateur bloque l'envoi.
      for (const [libelle, valeur] of Object.entries(textes)) await champ(page, libelle).fill(valeur);
      let envois = 0;
      page.on('request', (requete) => { if (requete.method() === 'POST' && requete.url().endsWith('/api/mentions-legales')) envois += 1; });
      await page.getByRole('button', { name: 'Créer', exact: true }).click();
      expect(await champ(page, 'Indemnité forfaitaire pour frais de recouvrement').evaluate((el) => (el as HTMLTextAreaElement).validity.valueMissing), 'indemnité manquante').toBe(true);
      expect(envois, 'aucun envoi sans indemnité').toBe(0);

      // Indemnité faite d'espaces : refus du serveur, affiché tel quel ; aucune version créée.
      await champ(page, 'Indemnité forfaitaire pour frais de recouvrement').fill('   ');
      const refus = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/mentions-legales'));
      await page.getByRole('button', { name: 'Créer', exact: true }).click();
      expect((await refus).status()).toBe(400);
      await expect(page.getByText(REFUS_TEXTES, { exact: true })).toBeVisible();
      expect((await versions(request, session.token)).length, 'aucune version créée').toBe(depart.length);

      // Création.
      await champ(page, 'Indemnité forfaitaire pour frais de recouvrement').fill(indemnite);
      const creation = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/mentions-legales'));
      await page.getByRole('button', { name: 'Créer', exact: true }).click();
      const creee = await (await creation).json() as Version;
      expect(creee.indemniteForfaitaire).toBe(indemnite);
      await expect(page.getByText(`Version ${creee.version} créée en brouillon.`, { exact: true })).toBeVisible();
      const carte = page.locator('article').filter({ has: page.getByRole('heading', { name: new RegExp(`^Version ${creee.version}\\b`) }) });
      await expect(carte).toHaveCount(1);
      await expect(carte).toContainText('Brouillon non publié');
      await carte.getByText('Consulter le contenu').click();
      await expect(carte.locator('p').filter({ hasText: 'Indemnité forfaitaire pour frais de recouvrement' })).toContainText(indemnite);
      await expect(carte.locator('p').filter({ hasText: 'Conditions d’escompte' })).toContainText(textes['Conditions d’escompte']);

      // Publication : active, publiée du jour.
      await carte.getByRole('button', { name: 'Publier et activer' }).click();
      await expect(page.getByText(`Version ${creee.version} publiée et activée.`, { exact: true })).toBeVisible();
      await expect(carte.getByRole('heading', { name: new RegExp(`^Version ${creee.version}`) })).toContainText('Active');
      await expect(carte).toContainText(`Publiée le ${dateDuJour()}`);
      await expect(carte.getByRole('button', { name: 'Publier et activer' })).toHaveCount(0);

      // Journal des paramètres et des droits : création et publication sous « Mentions légales, version N ».
      await page.goto('/admin', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Journal', exact: true }).click();
      const tableau = page.getByRole('table', { name: 'Entrées du journal' });
      const lignes = tableau.locator('tbody tr').filter({ hasText: `Mentions légales, version ${creee.version}` });
      const ligneCreation = lignes.filter({ hasText: 'Création' }).first();
      await expect(ligneCreation).toContainText(`Indemnité forfaitaire pour frais de recouvrement : ${indemnite}`);
      await expect(ligneCreation).toContainText(`Conditions d’escompte : ${textes['Conditions d’escompte']}`);
      const lignePublication = lignes.filter({ hasText: 'Publication' }).first();
      await expect(lignePublication).toContainText(`Publiée le : ${dateDuJour()}`);
      await expect(lignePublication).toContainText('Actif : oui');
      for (const texte of await lignes.allInnerTexts()) expect(texte).not.toMatch(/indemniteForfaitaire|publieeLe|T00:00/);
    } finally {
      const reponse = await request.post(`${api}/mentions-legales/${active!.version}/publier`, { headers: entetes(session.token) });
      expect(reponse.ok(), await reponse.text()).toBeTruthy();
      expect((await versions(request, session.token)).find((v) => v.actif)?.version, 'version active rétablie').toBe(active!.version);
    }
  });
});
