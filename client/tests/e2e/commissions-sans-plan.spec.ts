import { createHmac } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
// Textes retirés par le sous-lot I-3c-2 (cadrage d'I-3c-2 sur #1080, version 1, § 3, choix 5 : « Avis « Aucune commission calculée
// pour l'instant… » retiré de Mes commerciaux, du tableau de bord et de « Ma commission » ; note de l'ancien calcul retirée de
// Résultat commercial » ; version 2, M3 et M5 : constantes TEXTE_SANS_CALCUL, AvisSansPlanCommercial, TEXTE_ANCIEN_CALCUL et
// TEXTE_TUILE_ANCIEN_CALCUL retirées). Ils ne paraissent plus sur aucun écran.
const MESSAGE = 'Aucune commission calculée pour l’instant : le calcul selon les plans commerciaux n’est pas encore disponible.';
const TEXTE_ANCIEN_CALCUL = 'Ces totaux suivent l’ancien calcul : seuls les chantiers Terminés et Encaissés y comptent (voir la colonne « Statut » ci-dessous). Vos commissions selon votre plan commercial sont dans « Mes commissions », plus haut.';
const TUILE_ANCIEN_CALCUL = 'Selon votre plan : voir « Mes commissions »';
// Textes de l'écran depuis I-3c-2 (client/src/lib/statistiquesCommerciales.ts), recopiés : un changement de texte se voit ici.
const TEXTE_AUCUNE_AFFAIRE = 'Aucune affaire sur la période.';
const TEXTE_PARTS_ADMINISTRATION = 'Les parts de chaque affaire sont dans le relevé de l’écran « Commissions ».';
const TEXTE_PARTS_COMMERCIAL = 'Les parts de chaque affaire sont dans « Mes commissions », plus haut.';

// Décision de Nelson du 17-10-2026 : sans plan commercial, un commercial ne touche aucune commission ni prime. Depuis le sous-lot
// I-3c-2 (réponse de Nelson du 29-12-2026, option (A), « Ceux des affaires du mois »), les statistiques des commerciaux lisent le
// calcul des plans : le commercial sans plan a une commission de 0,00 €, sans avis « pas encore disponible » ; les écrans n'affichent
// ni barème, ni primes, ni commission par chantier, ni case « Encaissé » (choix 6 du cadrage d'I-3c-2). Fait générateur « Commande »
// réglé pour chaque parcours (mois du jour ouvert, donc indicatif), sans jour de coupure, puis rendu à sa valeur d'avant.
// Base : ce fichier ne dépend d'aucune donnée d'un autre ; le commercial de chaque parcours est créé par lui, sans affaire.

type Reglages = { faitGenerateur: string | null; jourCoupure: number | null; commercialObligatoireDevis: boolean };

const base64url = (valeur: object) => Buffer.from(JSON.stringify(valeur)).toString('base64url');
function jetonPour(userId: string) {
  const corps = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ id: userId })}`;
  return `${corps}.${createHmac('sha256', 'secret-e2e-uniquement').update(corps).digest('base64url')}`;
}
// Montant au centime tel que l'affiche fmtEuroCentime (fr-FR) : espace insécable avant « € ».
const eur = (texte: string) => `${texte.replace(/ /g, '\u202f')}\u00a0€`;
const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactement = (texte: string) => new RegExp(`^${echapper(texte)}$`);
// Mois du jour de la société (Europe/Paris, fuseau par défaut de la base des parcours), libellé MM-AAAA.
const moisDuJour = () => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
  return `${parts.find((p) => p.type === 'month')!.value}-${parts.find((p) => p.type === 'year')!.value}`;
};

async function creerCommercial(request: APIRequestContext, token: string) {
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const creation = await request.post(`${api}/users`, { headers: { Authorization: `Bearer ${token}` }, data: { email: `sans.plan.${suffixe}@iris.test`, name: `Commercial sans plan ${suffixe}`, role: 'COMMERCIAL' } });
  expect(creation.ok(), await creation.text()).toBeTruthy();
  return creation.json() as Promise<{ id: string; name: string; email: string }>;
}

function ouvrirCommeCommercial(page: Page, commercial: { id: string; name: string; email: string }) {
  return page.addInitScript(([jeton, utilisateur]) => {
    localStorage.setItem('token', jeton as string);
    localStorage.setItem('user', utilisateur as string);
  }, [jetonPour(commercial.id), JSON.stringify({ ...commercial, role: 'COMMERCIAL', permissions: [] })]);
}

async function reglerCommande(request: APIRequestContext, token: string) {
  const reponse = await request.put(`${api}/plans-commerciaux/reglages`, { headers: { Authorization: `Bearer ${token}` }, data: { faitGenerateur: 'COMMANDE', jourCoupure: null } });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
}

test.describe('Commissions sans plan commercial (I-3c-2 : statistiques selon le calcul des plans)', () => {
  let reglagesInitiaux: Reglages | null = null;
  test.beforeEach(async ({ request, session }) => {
    const lecture = await request.get(`${api}/plans-commerciaux`, { headers: { Authorization: `Bearer ${session.token}` } });
    expect(lecture.ok(), await lecture.text()).toBeTruthy();
    reglagesInitiaux = (await lecture.json() as { reglages: Reglages }).reglages;
    await reglerCommande(request, session.token);
  });
  test.afterEach(async ({ request, session }) => {
    if (!reglagesInitiaux) return;
    await request.put(`${api}/plans-commerciaux/reglages`, { headers: { Authorization: `Bearer ${session.token}` }, data: reglagesInitiaux });
    reglagesInitiaux = null;
  });

  test('« Résultat commercial » : le commercial sans plan lit ses tuiles de la période au centime (CA et commission à 0,00 €), « Aucune affaire sur la période. », sans avis « pas encore disponible », sans note de l’ancien calcul, sans barème, primes ni commission par chantier', async ({ page, request, session }) => {
    const commercial = await creerCommercial(request, session.token);
    await ouvrirCommeCommercial(page, commercial);
    await page.goto('/resultat-commercial', { waitUntil: 'networkidle' });
    const tuile = (libelle: string) => page.locator('div.bg-gray-50.rounded-xl', { hasText: libelle }).locator('div.text-2xl');
    await expect(tuile('Chiffre d\'affaires (période)')).toHaveText(exactement(eur('0,00')));
    await expect(tuile('Commission (période)')).toHaveText(exactement(eur('0,00')));
    // Libellé de la période des statistiques (le relevé « Mes commissions », plus haut, porte aussi le mois du jour).
    const statistiques = page.locator('div.card').filter({ has: page.getByText('Commission (période)', { exact: true }) });
    await expect(statistiques.getByText(moisDuJour(), { exact: true })).toBeVisible();
    const affaires = page.getByRole('region', { name: 'Affaires de la période' });
    await expect(affaires.getByText(TEXTE_AUCUNE_AFFAIRE, { exact: true })).toBeVisible();
    await expect(affaires.getByText(TEXTE_PARTS_COMMERCIAL, { exact: true })).toBeVisible();
    for (const absent of [MESSAGE, TEXTE_ANCIEN_CALCUL, TUILE_ANCIEN_CALCUL, 'Barème standard', '16 / 20 / 25', 'Primes sur objectifs mensuels', 'Suivi administratif validé', 'CA vendu (validé, période)', 'Rémunération variable (période)']) {
      await expect(page.getByText(absent, { exact: true }), absent).toHaveCount(0);
    }
    await expect(page.getByText(/aucun plan commercial attribué/i)).toHaveCount(0);
    // L'ancien tableau « Mes chantiers » (colonnes Chantier, Client, Statut, CA vendu, Marge commerciale) n'existe plus.
    await expect(page.getByRole('columnheader', { name: 'CA vendu' })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'Statut' })).toHaveCount(0);
  });

  test('« Mes commerciaux » : ni avis « pas encore disponible », ni « Sans plan commercial », ni case « Encaissé » ; la carte du commercial sans plan porte une commission de 0,00 €, son détail « Aucune affaire sur la période. » et le lien vers « Commissions »', async ({ page, allerSurPageAdmin, request, session }) => {
    const commercial = await creerCommercial(request, session.token);
    await allerSurPageAdmin('/commerciaux');
    await expect(page.getByText(MESSAGE)).toHaveCount(0);
    const carte = page.locator('div.bg-white.rounded-xl', { hasText: commercial.email });
    await expect(carte).toHaveCount(1);
    const montant = (libelle: string) => carte.locator('div.text-right', { has: page.getByText(libelle, { exact: true }) }).locator('div.font-bold').last();
    await expect(montant('CA')).toHaveText(exactement(eur('0,00')));
    await expect(montant('Commission')).toHaveText(exactement(eur('0,00')));
    await expect(carte).toContainText(`${commercial.email} · 0 affaire`);
    await expect(carte.getByText('Sans plan commercial', { exact: true })).toHaveCount(0);
    await expect(carte.getByText('Rémunération variable', { exact: true })).toHaveCount(0);
    const bouton = carte.locator('button[aria-expanded]');
    await expect(bouton).toHaveAttribute('aria-expanded', 'false');
    await bouton.click();
    await expect(bouton).toHaveAttribute('aria-expanded', 'true');
    const affaires = carte.getByRole('region', { name: 'Affaires de la période' });
    await expect(affaires.getByText(TEXTE_AUCUNE_AFFAIRE, { exact: true })).toBeVisible();
    await expect(affaires.getByText(TEXTE_PARTS_ADMINISTRATION, { exact: true })).toBeVisible();
    await expect(carte.getByRole('link', { name: 'Ouvrir l’écran « Commissions »' })).toHaveAttribute('href', '/commissions');
    // Choix 6 du cadrage d'I-3c-2 : la case « Encaissé » quitte Mes commerciaux (elle reste sur la fiche du chantier).
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByText(/Encaiss/)).toHaveCount(0);
    for (const absent of ['Barème standard', '16 / 20 / 25', 'Primes sur objectifs mensuels', 'Suivi administratif validé', 'Commission (quote-part)']) {
      await expect(page.getByText(absent), absent).toHaveCount(0);
    }
  });

  test('tableau de bord de l’administrateur et administration : la carte « Commission commerciale » dit son mois de commission, indicatif, sans avis « pas encore disponible » ; Marges & Commissions renvoie aux plans commerciaux', async ({ allerSurPageAdmin }) => {
    const admin = await allerSurPageAdmin('/');
    const carte = admin.locator('div.bg-white.p-4', { hasText: 'Commission commerciale' }).last();
    await expect(carte.locator('div.text-2xl')).toHaveText(/^-?[\d\u202f]+ €$/);
    await expect(carte.locator('div.text-xs.text-gray-400')).toHaveText(`${moisDuJour()} (mois de commission) · indicatif`);
    await expect(carte.locator('div.text-xs.text-gray-400')).toHaveAttribute('title', /^Mois de commission du \d{2}-\d{2}-\d{4} au \d{2}-\d{2}-\d{4}$/);
    await expect(admin.getByText(MESSAGE)).toHaveCount(0);
    await expect(admin.getByText('Commission commerciale versée')).toHaveCount(0);

    await admin.goto('/admin', { waitUntil: 'networkidle' });
    await admin.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
    // Rémunération commerciale : renvoi à l'onglet « Plans commerciaux », plus d'éditeur des barèmes ni d'avis des règles générales.
    const remuneration = admin.getByRole('heading', { name: 'Rémunération commerciale', exact: true }).locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " card ")][1]');
    await expect(remuneration).toContainText(/Les barèmes, objectifs et primes se règlent par plan commercial, dans l.onglet « Plans commerciaux »/);
    await expect(remuneration.getByText('Barème standard')).toHaveCount(0);
    await expect(remuneration.getByRole('note')).toHaveCount(0);
    await expect(admin.getByText('Ces règles générales ne sont plus appliquées')).toHaveCount(0);
    // Le document de référence d'une politique de rémunération écrite en dur est retiré.
    await expect(admin.getByText('Politique de Rémunération Commerciale')).toHaveCount(0);
    await expect(admin.getByText('Aucune commission ne sera calculée')).toHaveCount(0);
    await admin.getByRole('button', { name: 'Plans commerciaux', exact: true }).click();
    await expect(admin.getByText(MESSAGE)).toHaveCount(0);
  });

  test('tableau de bord du commercial sans plan : « Ma commission » à 0 € pour son mois de commission, indicatif, sans avis « pas encore disponible »', async ({ page, request, session }) => {
    const commercial = await creerCommercial(request, session.token);
    await ouvrirCommeCommercial(page, commercial);
    await page.goto('/', { waitUntil: 'networkidle' });
    const carte = page.locator('div.bg-white.p-4', { hasText: 'Ma commission' }).last();
    // Tableau de bord à l'euro près (fmtEuro, choix par défaut de Claude Code, à confirmer) : « 0 € », espace ordinaire.
    await expect(carte.locator('div.text-2xl')).toHaveText(exactement('0 €'));
    await expect(carte.locator('div.text-xs.text-gray-400')).toHaveText(`${moisDuJour()} (mois de commission) · indicatif`);
    await expect(page.getByText(MESSAGE)).toHaveCount(0);
    await expect(page.getByText('Ma commission gagnée')).toHaveCount(0);
  });
});
