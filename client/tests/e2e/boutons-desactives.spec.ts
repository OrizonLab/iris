import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';

// Lot 6 du tri des issues du 30-11-2026, #303 (cadrage, périmètre 7, facultatif retenu, et amendement N3) : un bouton
// désactivé n'avait pas d'aspect distinct. `.btn:disabled` prend une opacité de 0,5 et un curseur interdit, en mode clair
// comme sombre, et le survol de `.btn-primary` et `.btn-secondary` est neutralisé sur un bouton désactivé (sans couleur
// nouvelle ; pas d'`[aria-disabled]`). Le style calculé est lu dans Chromium (toHaveCSS), sur deux écrans : la pagination
// des factures (`btn btn-secondary`) et celle du journal d'administration (`btn bg-white`), toutes deux en première page.

// Fond calculé d'un élément, lu tel que le navigateur l'affiche.
const fond = (element: Locator) => element.evaluate((noeud) => getComputedStyle(noeud).backgroundColor);

// Sans transition, le style du survol s'applique aussitôt : sa lecture ne dépend pas d'un délai.
async function sansTransition(page: Page) {
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
}

test('bouton désactivé d’aspect distinct : opacité 0,5 et curseur interdit, en mode clair comme sombre ; son survol ne change pas son fond', async ({ allerSurPageAdmin }) => {
  const page = await allerSurPageAdmin('/factures');
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await sansTransition(page);
  const precedente = page.getByRole('button', { name: 'Page précédente' });
  const actualiser = page.getByRole('button', { name: 'Actualiser', exact: true });
  await expect(precedente).toBeDisabled();
  await expect(actualiser).toBeEnabled();

  // Mode clair : désactivé à 0,5 et curseur interdit ; un bouton actif de la même classe reste opaque, au curseur de main.
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  await expect(precedente).toHaveCSS('opacity', '0.5');
  await expect(precedente).toHaveCSS('cursor', 'not-allowed');
  await expect(actualiser).toHaveCSS('opacity', '1');
  await expect(actualiser).toHaveCSS('cursor', 'pointer');

  // Survol : le bouton actif change de fond (le survol est bien joué) ; le bouton désactivé garde le sien.
  const fondActif = await fond(actualiser);
  await actualiser.hover();
  expect(await fond(actualiser), 'survol d’un bouton actif').not.toBe(fondActif);
  const fondDesactive = await fond(precedente);
  await precedente.hover();
  expect(await fond(precedente), 'survol d’un bouton désactivé').toBe(fondDesactive);

  // Mode sombre (classe .dark sur <html>, comme le sélecteur de thème) : même opacité, même curseur, même survol neutre.
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await expect(precedente).toHaveCSS('opacity', '0.5');
  await expect(precedente).toHaveCSS('cursor', 'not-allowed');
  await expect(actualiser).toHaveCSS('opacity', '1');
  const fondDesactiveSombre = await fond(precedente);
  await precedente.hover();
  expect(await fond(precedente), 'survol d’un bouton désactivé, mode sombre').toBe(fondDesactiveSombre);
});

test('bouton désactivé d’aspect distinct hors des classes principale et secondaire : « Précédente » du journal d’administration', async ({ allerSurPageAdmin }) => {
  const page = await allerSurPageAdmin('/admin');
  await page.getByRole('button', { name: 'Journal', exact: true }).click();
  const journal = page.getByRole('region', { name: 'Journal des paramètres et des droits' });
  const precedente = journal.getByRole('button', { name: 'Précédente' });
  await expect(precedente).toBeDisabled();
  await expect(precedente).toHaveCSS('opacity', '0.5');
  await expect(precedente).toHaveCSS('cursor', 'not-allowed');
  await expect(journal.getByRole('button', { name: 'Filtrer' })).toHaveCSS('opacity', '1');
});
