import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, creerClientAvecSiren, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot FE-2a-2, copies figées à l'émission (cadrage v3 du 12-12-2026) : parcours du panneau « Identité à l'émission » de l'écran
// Factures, à 375 px. § 3.7, « Écran » : « sur la ligne d'une pièce émise qui porte des copies, un bouton « Identité à
// l'émission » ouvre un panneau [...]. Il montre les copies du client, le bloc paiement et l'option pour les débits, avec des
// libellés en français (type de client, moyen de paiement [...], option « Oui », « Non », « Non renseignée »), le pays par son
// nom tiré de la liste » ; choix par défaut 3, à confirmer (bouton seulement pour une pièce émise qui porte des copies).
// Critères 1 (copies relues, inchangées après une modification de la fiche), 4 (site belge : code BE copié, nom « Belgique »
// affiché), 5 (option du jour, « Oui »), 6 (virement : moyen, IBAN, BIC) et 7 (avoir : copies et option de l'origine, aucun
// bloc paiement ; questions Q2, Q3 et Q4, option A, appliquées sans réponse). Libellés français, date de la ligne en
// JJ-MM-AAAA, montant au format français, aucun défilement horizontal à 375 px.
//
// La base E2E est partagée par tous les parcours (fixtures.ts : SIRET sans SIREN) ; ce parcours ne dépend d'aucun autre. Il
// pose sur la société l'option pour les débits, le virement, l'IBAN et le BIC, et les rend tels qu'il les a lus, même en cas
// d'échec. Il ne pose pas de SIREN sur la société (un SIREN laissé ferait refuser le SIRET des autres parcours).
const IBAN = 'FR1420041010050500013M02606';
const BIC = 'BNPAFRPPXXX';

type Piece = { id: string; numero: string | null; type: string; statut: string; totalTtc: number; clientSiteCodePays?: string | null; paiementIban?: string | null; optionDebitsEmission?: string | null };
type Societe = { optionDebits: boolean | null; moyenPaiementAttendu: string | null; iban: string | null; bic: string | null };

async function appel<T>(request: APIRequestContext, methode: 'get' | 'post' | 'put', path: string, token: string, data?: object): Promise<T> {
  const reponse = await request[methode](`${api}${path}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
  expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
  return reponse.json() as Promise<T>;
}

// La ligne d'une pièce, cherchée de page en page (la base E2E est partagée et conservée ; même aide que
// assistante-technique-avoirs.spec.ts).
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

// Valeur affichée en face d'un libellé du panneau (liste de définitions : dt, puis dd).
const valeur = (panneau: Locator, libelle: string) => panneau.locator('dt', { hasText: new RegExp(`^${libelle}$`) }).locator('xpath=following-sibling::dd[1]');

async function sansDefilementHorizontal(page: Page, quoi: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${quoi} : page élargie à 375 px`).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => { const m = document.querySelector('main')!; return m.scrollWidth - m.clientWidth; }), `${quoi} : zone principale élargie`).toBeLessThanOrEqual(0);
}

test('identité à l’émission, 375 px : aucun bouton sur un brouillon ; la facture émise pour un site belge montre « Belgique », « Virement », l’IBAN, le BIC et l’option « Oui », figés après une modification de la fiche et de la société ; son avoir total garde les copies et l’option de l’origine, sans bloc paiement', async ({ connexion, request, session }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const jeton = session.token;
  const avant = await appel<Societe>(request, 'get', '/company', jeton);
  try {
    await appel(request, 'put', '/company', jeton, { optionDebits: true, moyenPaiementAttendu: 'VIREMENT', iban: IBAN, bic: BIC });

    // Client professionnel identifié par son SIREN, facturé à un site belge.
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClientAvecSiren(request, { Authorization: `Bearer ${jeton}` }, { raisonSociale: `E2E Identité à l’émission ${suffixe}` });
    const site = await appel<{ id: string }>(request, 'post', `/clients/${client.id}/sites`, jeton, { nom: 'Siège belge', adresse: '12 rue Principale', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE', estSiteFacturation: true });
    // 1 × 1 234,56 € HT à 20 % : TVA 246,912 → 246,91 €, TTC 1 481,47 €.
    const brouillon = await appel<Piece>(request, 'post', '/factures', jeton, {
      clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `Identité à l’émission ${suffixe}`, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
      lignes: [{ designation: 'Mise en service de la centrale', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 1234.56, tauxTva: 20 }],
    });

    const page = await connexion('SA', { viewport: { width: 375, height: 800 } });
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    await page.goto('/factures', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();

    // 1. Brouillon : aucune copie, aucun bouton (choix par défaut 3).
    const ligneBrouillon = await ligneDe(page, client.raisonSociale, 'Brouillon');
    await expect(ligneBrouillon.getByRole('button', { name: 'Identité à l’émission' })).toHaveCount(0);

    // 2. Émission depuis l'écran : la ligne porte le numéro, la date du jour en JJ-MM-AAAA, le total au format français, et le
    // bouton « Identité à l'émission ».
    const emission = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/emettre` && r.request().method() === 'POST');
    await ligneBrouillon.getByRole('button', { name: 'Émettre' }).click();
    const reponseEmission = await emission;
    expect(reponseEmission.status()).toBe(200);
    const emise = await reponseEmission.json() as Piece;
    expect([emise.clientSiteCodePays, emise.paiementIban, emise.optionDebitsEmission], 'copies rendues par l’émission').toEqual(['BE', IBAN, 'OUI']);
    await expect(page.getByText(`Facture ${emise.numero} émise et figée.`)).toBeVisible();
    const ligneFacture = (await ligneDe(page, client.raisonSociale, emise.numero!)).filter({ hasNotText: 'Origine :' });
    await expect(ligneFacture).toContainText(dateDuJour());
    await expect(ligneFacture).toContainText(/1\s481,47\s€/);
    const bouton = ligneFacture.getByRole('button', { name: 'Identité à l’émission' });
    await expect(bouton).toHaveAttribute('aria-expanded', 'false');
    await bouton.click();
    await expect(bouton).toHaveAttribute('aria-expanded', 'true');

    // 3. Le panneau : copies du client, site belge par son nom, virement avec IBAN et BIC, option « Oui ».
    const panneau = page.getByRole('region', { name: 'Identité à l’émission' });
    const verifierFacture = async (quand: string) => {
      await expect(panneau.getByRole('heading', { name: `Identité à l’émission — Facture ${emise.numero}` }), quand).toBeVisible();
      await expect(valeur(panneau, 'Type de client'), quand).toHaveText('B2B France');
      await expect(valeur(panneau, 'SIREN'), quand).toHaveText(client.siren);
      await expect(valeur(panneau, 'SIRET'), quand).toHaveText('Non renseigné');
      await expect(valeur(panneau, 'Adresse'), quand).toHaveText('12 rue Principale');
      await expect(valeur(panneau, 'Code postal et ville'), quand).toHaveText('1000 Bruxelles');
      await expect(valeur(panneau, 'Pays'), quand).toHaveText('Belgique');
      await expect(valeur(panneau, 'Moyen de paiement attendu'), quand).toHaveText('Virement');
      await expect(valeur(panneau, 'IBAN'), quand).toHaveText(IBAN);
      await expect(valeur(panneau, 'BIC'), quand).toHaveText(BIC);
      await expect(valeur(panneau, 'Option pour les débits'), quand).toHaveText('Oui');
      // Aucun code brut affiché.
      for (const code of ['BE', 'VIREMENT', 'B2B_FRANCE', 'OUI']) await expect(panneau.locator('dd', { hasText: new RegExp(`^${code}$`) }), `${quand} : code ${code}`).toHaveCount(0);
      // Le panneau s'ouvre sous la liste, comme « Voir l'origine » et « Règlements » (§ 3.7), sans défilement automatique :
      // l'utilisateur y descend, et il tient alors dans l'écran.
      await panneau.scrollIntoViewIfNeeded();
      await expect(panneau).toBeInViewport();
      const boite = await panneau.boundingBox();
      expect(boite!.x + boite!.width, `${quand} : panneau dans les 375 px`).toBeLessThanOrEqual(375);
      await sansDefilementHorizontal(page, quand);
    };
    await verifierFacture('à l’ouverture');

    // 4. Copie figée : le site passe en France et la société change d'option et de moyen ; après relecture de l'écran, le panneau
    // de la facture émise ne change pas.
    await appel(request, 'put', `/clients/${client.id}/sites/${site.id}`, jeton, { adresse: '8 rue du Client', codePostal: '75008', ville: 'Paris', codePays: 'FR' });
    await appel(request, 'put', '/company', jeton, { optionDebits: false, moyenPaiementAttendu: 'CHEQUE' });
    await page.reload({ waitUntil: 'networkidle' });
    const ligneRelue = (await ligneDe(page, client.raisonSociale, emise.numero!)).filter({ hasNotText: 'Origine :' });
    await ligneRelue.getByRole('button', { name: 'Identité à l’émission' }).click();
    await verifierFacture('après modification de la fiche et de la société');
    await panneau.getByRole('button', { name: 'Fermer' }).click();
    await expect(panneau).toHaveCount(0);

    // 5. Avoir total, émis après ces changements : copies du client et option de l'origine (« Belgique », « Oui »), aucun bloc
    // paiement (lectures écartées : copies et option du jour, « France » et « Non » ; bloc paiement de l'origine ou du jour).
    const { avoir } = await appel<{ avoir: Piece }>(request, 'post', `/factures/${emise.id}/annuler`, jeton, {});
    await page.reload({ waitUntil: 'networkidle' });
    const ligneAvoir = await ligneDe(page, client.raisonSociale, avoir.numero!);
    await expect(ligneAvoir).toContainText(`Origine : ${emise.numero}`);
    await expect(ligneAvoir).toContainText(dateDuJour());
    await ligneAvoir.getByRole('button', { name: 'Identité à l’émission' }).click();
    await expect(panneau.getByRole('heading', { name: `Identité à l’émission — Avoir ${avoir.numero}` })).toBeVisible();
    await expect(valeur(panneau, 'Pays')).toHaveText('Belgique');
    await expect(valeur(panneau, 'Code postal et ville')).toHaveText('1000 Bruxelles');
    await expect(valeur(panneau, 'SIREN')).toHaveText(client.siren);
    await expect(valeur(panneau, 'Option pour les débits')).toHaveText('Oui');
    await expect(panneau.getByText('Aucun bloc paiement sur un avoir.')).toBeVisible();
    await expect(valeur(panneau, 'IBAN')).toHaveCount(0);
    await expect(valeur(panneau, 'Moyen de paiement attendu')).toHaveCount(0);
    await expect(panneau).not.toContainText(IBAN);
    await sansDefilementHorizontal(page, 'avoir');
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  } finally {
    await appel(request, 'put', '/company', jeton, {
      optionDebits: avant.optionDebits, moyenPaiementAttendu: avant.moyenPaiementAttendu, iban: avant.iban ?? '', bic: avant.bic ?? '',
    });
  }
});
