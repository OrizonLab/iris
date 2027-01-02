import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot R-1168-1, correction du seul texte d'une ligne de contrat récurrent (réserve R-1168-1 ; réponse de Nelson du 02-01-2027,
// « Corriger le seul texte de la ligne » ; cadrage v2, issue #1146, commentaire 8295463027). Cadrage v2 : bouton « Corriger le
// texte » sur chaque ligne d'un contrat actif ou terminé, ligne close comprise (point 5) ; désignation et unité seules, motif
// obligatoire, entrée « Correction du texte d’une ligne » au journal du contrat (points 2 et 4) ; suite du signal des signes
// (point 6, texte exact) ; tests : « parcours Playwright sur la fiche ». Les règles (droits, ordre des refus, unité, lignes
// corrigeables, factures et montants inchangés, déclencheur) sont prouvées par l'API
// (server/tests/contrats-recurrents-texte-ligne.test.mjs).
//
// Parcours dans Chromium, libellés français, dates JJ-MM-AAAA. Il crée son propre client, ses contrats (l'actif daté de 2099 :
// aucune période due ; le terminé couvrant janvier 2025, jamais facturé : la facturation automatique est coupée pendant les
// parcours) et ses assistantes techniques, sans dépendre d'un autre fichier (parcours répartis en quatre parts), et ne change
// aucun réglage de la société ni aucune version des mentions légales.

const DEBUT_SIGNAL = 'Les factures de ce contrat imprimeraient « ? » à la place de ';
// Texte exact du signal (cadrage v2 de R-1165-1, points 2 et 4) avec la suite du cadrage v2 de R-1168-1 (point 6).
const SUITE = 'Corrigez le texte là où il se saisit : la désignation et l’unité d’une ligne du contrat par « Corriger le texte », sur cette fiche ; le client, et le site du contrat de maintenance rattaché, sur la fiche du client ; la société, les mentions légales et la mention de régularisation dans l’administration.';
const signalM2 = (n: number) => `${DEBUT_SIGNAL}ce signe : « ㎡ » (ligne ${n} du contrat), à remplacer par « m² ». ${SUITE}`;
// Règle d'usage affichée sous l'aide (réponse de Nelson du 02-01-2027, « Règle d'usage écrite » ; cadrage #1146 c. 8303923168).
const REGLE = 'La correction change la façon d’écrire la prestation, jamais la prestation elle-même : pour changer ce qui est vendu (autre prestation, autre unité de mesure), il faut l’accord du client, et, pour un contrat issu d’un devis signé, un nouveau devis signé.';
// Texte d'aide du formulaire (LignesContratRecurrent.tsx, cadrage v2, point 5).
const AIDE = 'Seules la désignation et l’unité changent, pour les factures à venir. L’unité ne s’imprime que dans la désignation, quand la quantité n’est pas 1. Les factures émises gardent leur texte, et un brouillon déjà créé aussi : abandonnez-le depuis l’écran Factures, puis recréez-le (la facturation automatique ne reprend pas une période abandonnée).';

type Ligne = { id: string; ordre: number; designation: string; unite: string | null; quantite: string | number; prixUnitaireHt: string | number; dateDebut: string; dateFin: string | null };
type Contrat = { id: string; libelle: string; statut: string; lignes: Ligne[]; signalSignesPdf?: string | null };
type Entree = { action: string; motif: string | null; auteurNom: string };
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

async function appel<T>(request: APIRequestContext, token: string, methode: 'post' | 'patch', chemin: string, data: object, attendu: number): Promise<T> {
  const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, data });
  expect(reponse.status(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBe(attendu);
  return reponse.json() as Promise<T>;
}
async function lire<T>(request: APIRequestContext, token: string, chemin: string): Promise<T> {
  const reponse = await request.get(`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(reponse.status(), `GET ${chemin} : ${await reponse.text()}`).toBe(200);
  return reponse.json() as Promise<T>;
}

// Ligne de prestation au prix mensuel, quantité 1, sans unité, à partir du 01-01-2099 (aucune valeur par défaut côté serveur).
const ligne = (designation: string) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '10', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2099' });

async function ouvrirFiche(page: Page, contrat: Contrat) {
  await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Lignes de prix', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Historique', exact: true })).toBeVisible();
}
const tableauDesLignes = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Lignes de prix', exact: true }) }).getByRole('table');
const rangee = (page: Page, designation: string) => tableauDesLignes(page).getByRole('row').filter({ has: page.getByRole('cell', { name: designation, exact: true }) });
const formulaire = (page: Page, designation: string): Locator => page.locator('form').filter({ has: page.getByRole('heading', { name: `Corriger le texte de la ligne « ${designation} »`, exact: true }) });
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });

test.describe('Correction du seul texte d’une ligne de contrat récurrent (lot R-1168-1)', () => {
  // Critères du cadrage v2 : l'assistante technique (garde de l'ajout et de la clôture) ouvre la fiche d'un contrat actif dont la
  // ligne 2 porte « Dalle 12 ㎡ » ; la note des signes s'affiche avec la nouvelle suite ; « Corriger le texte » sur cette ligne
  // ouvre un formulaire prérempli (désignation, unité vide), avec son texte d'aide ; un envoi sans changement est refusé au
  // message du serveur (409 « La ligne est inchangée. ») ; la désignation « Dalle 12 m² » et l'unité « m² » envoyées avec un
  // motif, la note disparaît, la ligne affiche le texte corrigé (quantité « 1 m² »), et l'historique montre l'entrée
  // « Correction du texte d’une ligne » datée JJ-MM-AAAA, au nom de l'assistante, avec ce qui change et le motif. Lectures
  // écartées : un bouton réservé à l'administration ; un formulaire vide ou qui enverrait d'autres colonnes (prix, quantité,
  // dates inchangés) ; un refus affiché sans le texte du serveur ; une note restée après la correction ; une correction faite par
  // clôture et ligne nouvelle (le tableau garderait deux lignes « Dalle ») ; un journal sans libellé français ou sans motif.
  test('contrat actif : « Corriger le texte » sur la ligne portant « ㎡ » ; envoi sans changement refusé « La ligne est inchangée. » ; désignation et unité corrigées, la note des signes disparaît et l’historique montre « Correction du texte d’une ligne » avec le motif', async ({ connexion, request, session, creerClient }) => {
    const suffixe = suffixeUnique();
    const client = await creerClient(`R-1168-1 ${suffixe}`);
    const contrat = await appel<Contrat>(request, session.token, 'post', '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Contrat R-1168-1 ${suffixe}`, dateDebut: '01-01-2099', periodiciteFacturationMois: 1,
      terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
      lignes: [ligne(`Pose R-1168-1 ${suffixe}`), ligne('Dalle 12 ㎡')],
    }, 201);
    expect((await lire<Contrat>(request, session.token, `/contrats-recurrents/${contrat.id}`)).signalSignesPdf).toBe(signalM2(2));
    const fautive = contrat.lignes.find((l) => l.designation === 'Dalle 12 ㎡');
    expect(fautive, 'ligne « Dalle 12 ㎡ » créée').toBeTruthy();

    const nomAssistante = `Assistante technique R-1168-1 ${suffixe}`;
    const assistante = await appel<{ id: string }>(request, session.token, 'post', '/users', { email: `r11681.at.${suffixe}@iris.test`, name: nomAssistante, role: 'ASSISTANTE_TECHNIQUE' }, 201);
    const page = await connexion(assistante);
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

    await ouvrirFiche(page, contrat);
    const note = page.getByRole('note').filter({ hasText: DEBUT_SIGNAL });
    await expect(note).toHaveText(signalM2(2));
    await expect(rangee(page, `Pose R-1168-1 ${suffixe}`).getByRole('button', { name: 'Corriger le texte', exact: true })).toBeVisible();
    await expect(rangee(page, `Pose R-1168-1 ${suffixe}`).getByRole('button', { name: 'Clôturer la ligne', exact: true })).toBeVisible();

    await rangee(page, 'Dalle 12 ㎡').getByRole('button', { name: 'Corriger le texte', exact: true }).click();
    const form = formulaire(page, 'Dalle 12 ㎡');
    await expect(form).toBeVisible();
    await expect(form.getByText(AIDE, { exact: true })).toBeVisible();
    await expect(form.getByText(REGLE, { exact: true })).toBeVisible();
    const designation = form.getByLabel('Désignation', { exact: true });
    const unite = form.getByLabel('Unité (facultative)', { exact: true });
    const motif = form.getByLabel('Motif (obligatoire)', { exact: true });
    await expect(designation).toHaveValue('Dalle 12 ㎡');
    await expect(unite).toHaveValue('');
    await expect(motif).toHaveValue('');

    // Envoi sans changement : le serveur refuse, la page affiche son message et garde le formulaire ouvert.
    await motif.fill('Texte relu sans changement (E2E R-1168-1)');
    await form.getByRole('button', { name: 'Corriger le texte', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'La ligne est inchangée.' })).toHaveText('La ligne est inchangée.');
    await expect(form).toBeVisible();
    await expect(note).toHaveText(signalM2(2));

    await designation.fill('Dalle 12 m²');
    await unite.fill('m²');
    const motifCorrection = `Signe « ㎡ » remplacé par « m² » (E2E R-1168-1 ${suffixe})`;
    await motif.fill(motifCorrection);
    await form.getByRole('button', { name: 'Corriger le texte', exact: true }).click();

    await expect(form).toHaveCount(0);
    await expect(page.getByText(DEBUT_SIGNAL)).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(tableauDesLignes(page).getByRole('row')).toHaveCount(3);
    const corrigee = rangee(page, 'Dalle 12 m²');
    await expect(corrigee).toHaveCount(1);
    await expect(corrigee.getByRole('cell', { name: '1 m²', exact: true })).toBeVisible();
    await expect(corrigee.getByRole('cell', { name: '01-01-2099', exact: true })).toBeVisible();
    await expect(rangee(page, 'Dalle 12 ㎡')).toHaveCount(0);

    const entree = historique(page).getByRole('listitem').first();
    await expect(entree.getByText('Correction du texte d’une ligne', { exact: true })).toBeVisible();
    await expect(entree).toContainText(nomAssistante);
    await expect(entree.locator('p').first()).toHaveText(new RegExp(`^Correction du texte d’une ligne · \\d{2}-\\d{2}-\\d{4} \\d{2}:\\d{2} · ${nomAssistante}$`));
    await expect(entree.getByText('Ligne « Dalle 12 ㎡ » : désignation → « Dalle 12 m² » ; unité — → « m² »', { exact: true })).toBeVisible();
    await expect(entree.getByText(`Motif : ${motifCorrection}`, { exact: true })).toBeVisible();

    // Le serveur confirme : texte corrigé, seules ces colonnes changées, plus de signal ; une seule entrée, au nom de l'assistante.
    const relu = await lire<Contrat>(request, session.token, `/contrats-recurrents/${contrat.id}`);
    expect(relu.signalSignesPdf).toBeNull();
    const reluLigne = relu.lignes.find((l) => l.id === fautive!.id);
    expect(reluLigne && { designation: reluLigne.designation, unite: reluLigne.unite, quantite: Number(reluLigne.quantite), prix: Number(reluLigne.prixUnitaireHt), dateDebut: reluLigne.dateDebut, dateFin: reluLigne.dateFin })
      .toEqual({ designation: 'Dalle 12 m²', unite: 'm²', quantite: 1, prix: 10, dateDebut: fautive!.dateDebut, dateFin: null });
    const journal = await lire<Entree[]>(request, session.token, `/contrats-recurrents/${contrat.id}/journal-saisies`);
    expect(journal.filter((e) => e.action === 'CORRECTION_TEXTE_LIGNE').map((e) => [e.auteurNom, e.motif])).toEqual([[nomAssistante, motifCorrection]]);

    // Fiche rouverte : la note reste absente, le texte corrigé reste affiché.
    await ouvrirFiche(page, contrat);
    await expect(page.getByText(DEBUT_SIGNAL)).toHaveCount(0);
    await expect(rangee(page, 'Dalle 12 m²')).toHaveCount(1);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });

  // Cadrage v2, point 5 : le bouton est présent sur un contrat terminé, ligne close comprise, où la clôture et l'ajout d'une ligne ne
  // s'offrent plus. Contrat du 01-01-2025 dont l'unique ligne, portant « ㎡ », est close au 31-01-2025 (une ligne retirée, sans
  // jour couvert, ne se facture pas et n'est pas signalée), puis clôturé par l'API (le dernier jour facturable est passé) ;
  // l'assistante corrige la désignation seule : la note disparaît, l'unité reste absente, la ligne reste close et le contrat
  // terminé. Lectures écartées : un bouton limité aux contrats actifs (modifiable) ; un bouton limité aux lignes ouvertes ; une
  // clôture ou un ajout offerts sur un contrat terminé ; une correction qui rouvrirait la ligne ou le contrat.
  test('contrat terminé : « Corriger le texte » reste offert sur la ligne close, sans « Clôturer la ligne » ni « Ajouter une ligne » ; la désignation corrigée, la note des signes disparaît et le contrat reste terminé', async ({ connexion, request, session, creerClient }) => {
    const suffixe = suffixeUnique();
    const client = await creerClient(`R-1168-1 terminé ${suffixe}`);
    const contrat = await appel<Contrat>(request, session.token, 'post', '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Contrat terminé R-1168-1 ${suffixe}`, dateDebut: '01-01-2025', periodiciteFacturationMois: 1,
      terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
      lignes: [{ ...ligne('Chape 20 ㎡'), dateDebut: '01-01-2025' }],
    }, 201);
    const [seule] = contrat.lignes;
    await appel(request, session.token, 'post', `/contrats-recurrents/${contrat.id}/lignes/${seule.id}/cloture`, { dateFin: '31-01-2025', motif: 'Ligne close avant la clôture du contrat (E2E R-1168-1)' }, 200);
    await appel(request, session.token, 'patch', `/contrats-recurrents/${contrat.id}/statut`, { statut: 'TERMINE', motif: 'Contrat clôturé (E2E R-1168-1)' }, 200);
    const termine = await lire<Contrat>(request, session.token, `/contrats-recurrents/${contrat.id}`);
    expect([termine.statut, termine.signalSignesPdf]).toEqual(['TERMINE', signalM2(1)]);
    const finPosee = termine.lignes[0].dateFin;
    expect(finPosee?.slice(0, 10), 'ligne close au 31-01-2025').toBe('2025-01-31');

    const assistante = await appel<{ id: string }>(request, session.token, 'post', '/users', { email: `r11681.at2.${suffixe}@iris.test`, name: `Assistante technique R-1168-1 bis ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);
    const page = await connexion(assistante);
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

    await ouvrirFiche(page, termine);
    await expect(page.getByRole('note').filter({ hasText: DEBUT_SIGNAL })).toHaveText(signalM2(1));
    const ligneClose = rangee(page, 'Chape 20 ㎡');
    await expect(ligneClose.getByRole('cell', { name: 'Jusqu’au 31-01-2025 inclus', exact: true })).toBeVisible();
    await expect(ligneClose.getByRole('button', { name: 'Corriger le texte', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clôturer la ligne', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ajouter une ligne', exact: true })).toHaveCount(0);

    await ligneClose.getByRole('button', { name: 'Corriger le texte', exact: true }).click();
    const form = formulaire(page, 'Chape 20 ㎡');
    await form.getByLabel('Désignation', { exact: true }).fill('Chape 20 m²');
    await form.getByLabel('Motif (obligatoire)', { exact: true }).fill(`Signe « ㎡ » remplacé sur un contrat terminé (E2E R-1168-1 ${suffixe})`);
    await form.getByRole('button', { name: 'Corriger le texte', exact: true }).click();

    await expect(form).toHaveCount(0);
    await expect(page.getByText(DEBUT_SIGNAL)).toHaveCount(0);
    await expect(rangee(page, 'Chape 20 m²')).toHaveCount(1);
    await expect(historique(page).getByRole('listitem').first().getByText('Ligne « Chape 20 ㎡ » : désignation → « Chape 20 m² »', { exact: true })).toBeVisible();

    const relu = await lire<Contrat>(request, session.token, `/contrats-recurrents/${contrat.id}`);
    expect([relu.statut, relu.signalSignesPdf, relu.lignes.map((l) => [l.designation, l.unite, l.dateFin])]).toEqual(['TERMINE', null, [['Chape 20 m²', null, finPosee]]]);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });
});
