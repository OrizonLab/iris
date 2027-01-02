import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, creerClientAvecSiren, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot R-1157-2, signal sur le brouillon des signes que le PDF ordinaire imprime « ? » (issue #1146, cadrage v1, commentaire
// 8277374293, et v2 en vigueur, commentaire 8277580210 ; réponse de Nelson du 01-01-2027, « Signaler sur le brouillon » : « Le
// brouillon de toute facture signale ces signes et propose le remplacement (m², Ø), sans bloquer l'émission »). Cadrage v1,
// « Écrans » : FacturesListe.tsx et EnTeteFacture.tsx affichent `signalSignesPdf` (texte du serveur, GET /api/factures) sous le
// signal existant, même style ; tests : « unitaire client ou Playwright léger de l'affichage, au choix du rédacteur des tests ».
// Les règles du signal (textes examinés, lieux, marque du refus de FE-3c-3, PDF émis) sont prouvées par l'API
// (server/tests/signal-signes-pdf-r11572.test.mjs).
//
// Parcours dans Chromium, libellés français, dates JJ-MM-AAAA. Il crée son propre client et son brouillon, sans dépendre d'un
// autre fichier (parcours répartis en quatre parts), et ne change aucun réglage de la société.

// Texte du cadrage v2 (« Signal »), apostrophe typographique.
const DEBUT_SIGNAL = 'Le PDF de la facture imprimera « ? » à la place de ';
// Lot V1 de #352 : la suite renvoie à l'abandon du brouillon (SUITE_SIGNES_PDF, server/src/domaines/factures/signalSignesPdf.ts).
const SIGNAL_M2_LIGNE_2 = 'Le PDF de la facture imprimera « ? » à la place de ce signe : « ㎡ » (ligne 2), à remplacer par « m² ». Corrigez le texte là où il se saisit ; sur un brouillon, la désignation d’une ligne, la raison sociale du client et la mention de l’engagement restant, copiées à sa création, ne se corrigent pas : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.';

type Piece = { id: string; statut: string; numero: string | null; signalSignesPdf?: string | null };
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

async function envoyer<T>(request: APIRequestContext, token: string, methode: 'post' | 'put', chemin: string, data: object, attendu: number): Promise<T> {
  const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, data });
  expect(reponse.status(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBe(attendu);
  return reponse.json() as Promise<T>;
}

// --- Écran des factures (modèle : signal-facture-electronique.spec.ts) ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
// La ligne d'un client portant un texte, cherchée de page en page.
async function ligneDe(page: Page, raisonSociale: string, texte: string | RegExp): Promise<Locator> {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  while (await page.getByRole('button', { name: 'Page précédente' }).isEnabled()) {
    await page.getByRole('button', { name: 'Page précédente' }).click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  const ligne = page.locator('tbody tr', { hasText: raisonSociale }).filter({ hasText: texte });
  const presente = async () => {
    try { await expect(ligne.first()).toBeVisible({ timeout: 3_000 }); return true; } catch { return false; }
  };
  while (!(await presente())) {
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    expect(await suivante.isEnabled(), `pièce ${String(texte)} de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  return ligne;
}
// Textes en petit sous l'origine (catégorie d'opération, signaux du brouillon).
const sousOrigine = (ligne: Locator) => ligne.locator('td').nth(3).locator('span');

test.describe('Signal des signes que le PDF ordinaire imprime « ? » sur le brouillon (lot R-1157-2)', () => {
  // Critère 1 du cadrage (« Un brouillon dont une ligne porte « 12 ㎡ » montre le signal, qui propose « m² » ») et texte exact du
  // cadrage v2 : le brouillon d'un client, dont la ligne 2 porte « 12 ㎡ », affiche le texte du serveur sous l'origine, dans la
  // liste, et dans le panneau « En-tête de la facture », même style que les autres signaux (texte ambré) ; émis (option de Nelson :
  // « sans bloquer l'émission »), la pièce n'affiche plus le signal, ni dans la liste ni dans son en-tête. Lectures écartées : un
  // signal absent d'un des deux écrans ; un texte recomposé par l'écran ; un signal resté sur la pièce émise.
  test('brouillon dont la ligne 2 porte « 12 ㎡ » : le signal proposant « m² » s’affiche sous l’origine et dans « En-tête de la facture » ; émise, la pièce ne l’affiche plus', async ({ connexion, request, session }) => {
    await horsDuPassageDeMinuit();
    const suffixe = suffixeUnique();
    const client = await creerClientAvecSiren(request, { Authorization: `Bearer ${session.token}` }, { raisonSociale: `E2E R-1157-2 ${suffixe}` });
    await envoyer(request, session.token, 'post', `/clients/${client.id}/sites`, { nom: 'Facturation', adresse: '7 rue des Signes', codePostal: '14000', ville: 'Caen', codePays: 'FR', estSiteFacturation: true }, 201);
    const brouillon = await envoyer<Piece>(request, session.token, 'post', '/factures', {
      clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `R-1157-2 signes ${suffixe}`, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
      lignes: [
        { designation: `Pose ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 },
        { designation: 'Dalle 12 ㎡', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 },
      ],
    }, 201);

    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    await ouvrirFactures(page);
    const ligne = await ligneDe(page, client.raisonSociale, 'Brouillon');
    await expect(ligne).toHaveCount(1);
    const signal = sousOrigine(ligne).filter({ hasText: DEBUT_SIGNAL });
    await expect(signal).toHaveText(SIGNAL_M2_LIGNE_2);
    await expect(signal).toHaveClass(/text-amber-800/);

    const bouton = ligne.getByRole('button', { name: 'En-tête de la facture', exact: true });
    await bouton.click();
    await expect(bouton).toHaveAttribute('aria-expanded', 'true');
    const panneau = page.getByRole('region', { name: 'En-tête de la facture', exact: true });
    await expect(panneau.getByRole('heading', { level: 2 })).toHaveText('En-tête de la facture');
    const dansLePanneau = panneau.getByText(SIGNAL_M2_LIGNE_2, { exact: true });
    await expect(dansLePanneau).toBeVisible();
    await expect(dansLePanneau).toHaveClass(/text-amber-800/);
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

    // Émise par l'API (le signal ne bloque pas l'émission) : plus de signal dans la liste ni dans l'en-tête de la pièce.
    const emise = await envoyer<Piece>(request, session.token, 'post', `/factures/${brouillon.id}/emettre`, {}, 200);
    expect(emise.statut).toBe('EMISE');
    await ouvrirFactures(page);
    const ligneEmise = await ligneDe(page, client.raisonSociale, emise.numero!);
    await expect(ligneEmise).toHaveCount(1);
    await expect(ligneEmise.getByText(DEBUT_SIGNAL)).toHaveCount(0);
    await ligneEmise.getByRole('button', { name: `En-tête de la facture ${emise.numero}`, exact: true }).click();
    const panneauEmise = page.getByRole('region', { name: 'En-tête de la facture', exact: true });
    await expect(panneauEmise.getByRole('heading', { level: 2 })).toHaveText(`En-tête de la facture ${emise.numero}`);
    await expect(panneauEmise.getByText(DEBUT_SIGNAL)).toHaveCount(0);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });
});
