import { randomInt } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot R-1165-1, signal sur la fiche du contrat récurrent des signes que le PDF ordinaire de ses factures imprimerait « ? »
// (issue #1146, cadrage v1, commentaire 8291944797, et v2, commentaire 8292187473 ; réponse de Nelson du 01-01-2027, 21:56:55 UTC,
// « Signal sur le contrat, consigne avoir » : « Un petit lot signale les signes sur l'écran du contrat récurrent ; pour l'avoir
// partiel, une consigne d'installation demande de relire ses lignes. »). Cadrage v1, point 3 : « Fiche du contrat récurrent
// (ContratRecurrentDetail.tsx) : texte ambre au-dessus des lignes, comme le signal du brouillon ; rien si null » ; tests :
// « parcours Playwright sur la fiche ». Les règles du signal (lignes lues, textes lus, lieux, droits, passage automatique, PDF
// émis) sont prouvées par l'API (server/tests/signal-signes-contrat-r11651.test.mjs).
//
// Parcours dans Chromium, libellés français. Il crée son propre client, ses contrats (datés de 2099 : aucune période due, aucune
// facture) et son assistante technique, sans dépendre d'un autre fichier (parcours répartis en quatre parts), et ne change aucun
// réglage de la société ni aucune version des mentions légales.

// Texte du cadrage v2 (points 2 et 4), apostrophe typographique, pour « ㎡ » à la ligne 2 du contrat. Suite du signal depuis le lot
// R-1168-1 (réponse de Nelson du 02-01-2027, « Corriger le seul texte de la ligne » ; cadrage v2 de ce lot, #1146 c. 8295463027,
// point 6, texte exact ; C2 de son contrôle de cohérence) : inversion voulue du texte cité. Le parcours ci-dessous (ligne retirée
// puis ligne corrigée) reste valable ; la correction par « Corriger le texte » est le parcours de
// contrats-recurrents-correction-texte-ligne.spec.ts.
const DEBUT_SIGNAL = 'Les factures de ce contrat imprimeraient « ? » à la place de ';
const SIGNAL_M2_LIGNE_2 = 'Les factures de ce contrat imprimeraient « ? » à la place de ce signe : « ㎡ » (ligne 2 du contrat), à remplacer par « m² ». Corrigez le texte là où il se saisit : la désignation et l’unité d’une ligne du contrat par « Corriger le texte », sur cette fiche ; le client, et le site du contrat de maintenance rattaché, sur la fiche du client ; la société, les mentions légales et la mention de régularisation dans l’administration.';

type Ligne = { id: string; ordre: number; designation: string };
type Contrat = { id: string; libelle: string; lignes: Ligne[]; signalSignesPdf?: string | null };
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

async function envoyer<T>(request: APIRequestContext, token: string, chemin: string, data: object, attendu: number): Promise<T> {
  const reponse = await request.post(`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, data });
  expect(reponse.status(), `POST ${chemin} : ${await reponse.text()}`).toBe(attendu);
  return reponse.json() as Promise<T>;
}
async function lire<T>(request: APIRequestContext, token: string, chemin: string): Promise<T> {
  const reponse = await request.get(`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(reponse.status(), `GET ${chemin} : ${await reponse.text()}`).toBe(200);
  return reponse.json() as Promise<T>;
}

// Ligne de prestation au prix mensuel, quantité 1, à partir du 01-01-2099 (aucune valeur par défaut côté serveur).
const ligne = (designation: string, dateDebut = '01-01-2099') => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '10', periodePrix: 'MOIS', tauxTva: '20', dateDebut });

// Fiche ouverte : le titre « Lignes de prix » dit que le contrat et ses lignes sont chargés.
async function ouvrirFiche(page: Page, contrat: Contrat) {
  await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Lignes de prix', exact: true })).toBeVisible();
  await expect(page.getByText(contrat.lignes[0].designation).first()).toBeVisible();
}

test.describe('Signal des signes que les factures d’un contrat récurrent imprimeraient « ? » (lot R-1165-1)', () => {
  // Critère 1 du cadrage (« Un contrat dont une ligne facturable porte « 12 ㎡ » affiche le signal avec « ligne n du contrat » et
  // « à remplacer par m² » ; après clôture de la ligne et ajout d'une ligne corrigée, le signal disparaît ») et texte exact du cadrage
  // v2 : l'assistante technique (garde inchangée) ouvre la fiche d'un contrat dont la ligne 2 porte « Dalle 12 ㎡ » : le texte du
  // serveur s'affiche tel quel, en note ambrée, au-dessus du tableau des lignes ; un contrat sans signe n'affiche aucune note ; la
  // ligne retirée (rien n'est facturé : fin la veille de son début) et une ligne corrigée ajoutée à partir du lendemain, la fiche
  // rouverte n'affiche plus le signal. Lectures écartées : un texte recomposé par l'écran ; un signal placé sous les lignes ou sans
  // le style des signaux ; un signal affiché sans signe ; un signal resté après la correction.
  test('fiche d’un contrat dont la ligne 2 porte « 12 ㎡ » : le signal proposant « m² » s’affiche au-dessus des lignes ; contrat sans signe : rien ; ligne retirée et ligne corrigée : le signal disparaît', async ({ connexion, request, session, creerClient }) => {
    const suffixe = suffixeUnique();
    const client = await creerClient(`R-1165-1 ${suffixe}`);
    const contratDe = (designations: string[], nom: string) => envoyer<Contrat>(request, session.token, '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Contrat ${nom} R-1165-1 ${suffixe}`, dateDebut: '01-01-2099', periodiciteFacturationMois: 1,
      terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false, lignes: designations.map((d) => ligne(d)),
    }, 201);
    const signe = await contratDe([`Pose R-1165-1 ${suffixe}`, 'Dalle 12 ㎡'], 'signalé');
    const propre = await contratDe([`Pose R-1165-1 ${suffixe}`, 'Dalle 12 m²'], 'sans signe');
    // Le serveur rend le texte du cadrage, puis null sans signe (règles prouvées par l'API).
    expect((await lire<Contrat>(request, session.token, `/contrats-recurrents/${signe.id}`)).signalSignesPdf).toBe(SIGNAL_M2_LIGNE_2);
    expect((await lire<Contrat>(request, session.token, `/contrats-recurrents/${propre.id}`)).signalSignesPdf).toBeNull();

    const assistante = await envoyer<{ id: string }>(request, session.token, '/users', { email: `r11651.at.${suffixe}@iris.test`, name: `Assistante technique R-1165-1 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);
    const page = await connexion(assistante);
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

    await ouvrirFiche(page, signe);
    const note = page.getByRole('note').filter({ hasText: DEBUT_SIGNAL });
    await expect(note).toHaveCount(1);
    await expect(note).toHaveText(SIGNAL_M2_LIGNE_2);
    await expect(note).toHaveClass(/text-amber-800/);
    const titreLignes = page.getByRole('heading', { name: 'Lignes de prix', exact: true });
    const [boiteNote, boiteTitre] = [await note.boundingBox(), await titreLignes.boundingBox()];
    expect(boiteNote && boiteTitre && boiteNote.y < boiteTitre.y, 'le signal est au-dessus du tableau des lignes').toBeTruthy();
    await expect(page.getByText('Dalle 12 ㎡', { exact: true })).toBeVisible();

    await ouvrirFiche(page, propre);
    await expect(page.getByText(DEBUT_SIGNAL)).toHaveCount(0);

    // Correction comme la suite du signal la décrit : rien n'est facturé, la ligne se retire (fin la veille de son début) et une
    // ligne corrigée commence le lendemain.
    const fautive = signe.lignes.find((l) => l.designation === 'Dalle 12 ㎡');
    expect(fautive, 'ligne « Dalle 12 ㎡ » créée').toBeTruthy();
    await envoyer(request, session.token, `/contrats-recurrents/${signe.id}/lignes/${fautive!.id}/cloture`, { dateFin: '31-12-2098', motif: 'Ligne retirée : signe « ㎡ » (E2E R-1165-1)' }, 200);
    await envoyer(request, session.token, `/contrats-recurrents/${signe.id}/lignes`, { ...ligne('Dalle 12 m²'), motif: 'Ligne corrigée (E2E R-1165-1)' }, 201);
    expect((await lire<Contrat>(request, session.token, `/contrats-recurrents/${signe.id}`)).signalSignesPdf).toBeNull();
    await ouvrirFiche(page, signe);
    await expect(page.getByText('Dalle 12 m²', { exact: true })).toBeVisible();
    await expect(page.getByText(DEBUT_SIGNAL)).toHaveCount(0);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });
});
