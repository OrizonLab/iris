import type { APIRequestContext } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

// Lot FE-1b, préfixes et numérotation des factures et des avoirs, écran Société (cadrage FE-1, version 2 du 05-12-2026, « FE-1b »,
// « Écrans » : « maxLength de 20 ; aide : « Lettres, chiffres et tirets ; 20 caractères au plus ; facture et avoir différents ;
// inchangeable dans l'année après le premier numéro » ; refus du serveur affiché » ; « Tests » : « Playwright sur l'écran
// Société »). Règles 1 à 4 du cadrage (choix par défaut 10, à confirmer) : un caractère hors A-Z 0-9 - est refusé ; préfixes
// effectifs différents (critère 2 : « y compris prefixeFacture: 'A' avec un préfixe d'avoir vide ») ; garde-fou de la décision 1
// du paramétrage cible (critère 3 : « Après une facture numérotée dans l'année, le préfixe de facture ne change plus ») ; critère
// 4 : « Un renvoi sans changement est accepté ».
//
// La base E2E est partagée par tous les parcours, et ses factures de l'année en cours sont numérotées sous le préfixe en place :
// aucun parcours ne change ici un préfixe. Chacun relit les préfixes au départ et rend la société à cet état à la fin, même en
// cas d'échec.
const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const AIDE = 'Lettres, chiffres et tirets ; 20 caractères au plus ; facture et avoir différents ; inchangeable dans l’année après le premier numéro.';
const ENREGISTREE = 'Identité de la société enregistrée.';
const REFUS_INVALIDE = 'Préfixe de facture invalide : lettres sans accent, chiffres et tirets seulement, sans espace.';
const REFUS_IDENTIQUES = 'Les préfixes des factures et des avoirs doivent être différents.';
const refusInchangeable = (annee: number) => `Préfixe de facture inchangeable : des factures ont déjà été numérotées en ${annee}. Il pourra changer pour l’année suivante, avant la première facture.`;

// Lot FE-2d-2 (Q3 A, avoirs compris ; cadrage v2, § 2.2, messages choix par défaut, à confirmer) : refus de numérotation quand
// le préfixe diffère de celui des pièces déjà numérotées dans l'année de la pièce.
const refusNumerotationFacture = (annee: number, ancien: string, nouveau: string) => `Numérotation refusée : les factures de ${annee} portent le préfixe « ${ancien} », différent du préfixe de facture en vigueur, « ${nouveau} » (un seul préfixe par année). Datez la facture dans l’année en cours : la date d’un brouillon ne se modifie que sur une facture d’échéance ; pour une autre facture, créez un nouveau brouillon daté de l’année en cours. Une facture au temps passé, unique, n’admet pas de second brouillon : tant qu’aucune facture de l’année en cours n’est numérotée, le super administrateur peut rétablir le préfixe « ${ancien} » le temps d’émettre ce brouillon, puis remettre « ${nouveau} ».`;
const refusNumerotationAvoir = (annee: number, ancien: string, nouveau: string) => `Numérotation refusée : les avoirs de ${annee} portent le préfixe « ${ancien} », différent du préfixe d’avoir en vigueur, « ${nouveau} » (un seul préfixe par année). Le préfixe d’avoir ne pouvant plus changer en ${annee}, aucun avoir ne sera numéroté avant le 01-01-${annee + 1} : prévenez le super administrateur.`;

type Prefixes = { prefixeFacture: string | null; prefixeAvoir: string | null };

async function lirePrefixes(request: APIRequestContext, token: string): Promise<Prefixes> {
  const reponse = await request.get(`${api}/company`, { headers: { Authorization: `Bearer ${token}` } });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
  const { prefixeFacture, prefixeAvoir } = await reponse.json() as Prefixes;
  return { prefixeFacture, prefixeAvoir };
}

// Préfixes relus au départ, puis rendus à la fin s'ils ont changé ; la société finit dans son état initial.
async function avecPrefixesRendus(request: APIRequestContext, token: string, parcours: (avant: Prefixes) => Promise<void>) {
  const avant = await lirePrefixes(request, token);
  try {
    await parcours(avant);
  } finally {
    const apres = await lirePrefixes(request, token);
    if (apres.prefixeFacture !== avant.prefixeFacture || apres.prefixeAvoir !== avant.prefixeAvoir) {
      const remise = await request.put(`${api}/company`, { headers: { Authorization: `Bearer ${token}` }, data: { prefixeFacture: avant.prefixeFacture ?? '', prefixeAvoir: avant.prefixeAvoir ?? '' } });
      expect(remise.ok(), await remise.text()).toBeTruthy();
    }
    expect(await lirePrefixes(request, token)).toEqual(avant);
  }
}

test.describe('Préfixes de numérotation sur l’écran Société (FE-1b)', () => {
  test('les préfixes sont bornés à 20 caractères et décrits par leur aide ; l’écran affiche le refus du serveur pour un caractère hors liste et pour deux préfixes identiques, sans rien enregistrer', async ({ allerSurPageAdmin, request, session }) => {
    await avecPrefixesRendus(request, session.token, async (avant) => {
      const page = await allerSurPageAdmin('/societe');
      const facture = page.getByLabel('Préfixe de facture', { exact: true });
      const avoir = page.getByLabel('Préfixe d’avoir', { exact: true });
      await expect(page.getByText(AIDE)).toBeVisible();
      for (const champ of [facture, avoir]) {
        await expect(champ).toHaveAttribute('maxlength', '20');
        await expect(champ).toHaveAccessibleDescription(AIDE);
        await expect(champ).toBeEditable();
      }
      await expect(facture).toHaveValue(avant.prefixeFacture ?? '');
      await expect(avoir).toHaveValue(avant.prefixeAvoir ?? '');

      // Vingt et un caractères tapés : le champ en garde vingt (règle 2, numéro de 35 caractères au plus).
      await facture.fill('');
      await facture.pressSequentially('ABCDEFGHIJ0123456789K');
      await expect(facture).toHaveValue('ABCDEFGHIJ0123456789');

      // Un caractère hors A-Z 0-9 - est refusé par le serveur, et non retiré en silence : le refus s'affiche, la saisie reste à
      // l'écran pour être corrigée, rien n'est enregistré.
      await facture.fill('F_A');
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await expect(page.getByText(REFUS_INVALIDE)).toBeVisible();
      await expect(page.getByText(ENREGISTREE)).toHaveCount(0);
      await expect(facture).toHaveValue('F_A');
      expect(await lirePrefixes(request, session.token)).toEqual(avant);

      // Critère 2 : préfixe de facture « A » et préfixe d'avoir vide, qui vaut « A ».
      await facture.fill('A');
      await avoir.fill('');
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await expect(page.getByText(REFUS_IDENTIQUES)).toBeVisible();
      await expect(page.getByText(REFUS_INVALIDE)).toHaveCount(0);
      await expect(page.getByText(ENREGISTREE)).toHaveCount(0);
      expect(await lirePrefixes(request, session.token)).toEqual(avant);
    });
  });

  test('après une facture numérotée dans l’année, l’écran affiche le refus du garde-fou et garde le préfixe ; le renvoi du même préfixe est enregistré', async ({ allerSurPageAdmin, creerClient, request, session }) => {
    await horsDuPassageDeMinuit();
    await avecPrefixesRendus(request, session.token, async (avant) => {
      // Une facture émise aujourd'hui : l'année en cours compte au moins une facture numérotée.
      const headers = { Authorization: `Bearer ${session.token}` };
      const client = await creerClient('préfixes FE-1b');
      const creation = await request.post(`${api}/factures`, { headers, data: {
        clientId: client.id, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'Parcours des préfixes FE-1b',
        lignes: [{ designation: 'Maintenance préfixes', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
      } });
      expect(creation.status(), await creation.text()).toBe(201);
      const emission = await request.post(`${api}/factures/${(await creation.json() as { id: string }).id}/emettre`, { headers, data: {} });
      expect(emission.ok(), await emission.text()).toBeTruthy();
      const facture = await emission.json() as { numero: string; annee: number };
      const prefixeEnCours = avant.prefixeFacture || 'F';
      expect(facture.numero.startsWith(`${prefixeEnCours}${facture.annee}-`), facture.numero).toBeTruthy();

      const page = await allerSurPageAdmin('/societe');
      const champ = page.getByLabel('Préfixe de facture', { exact: true });
      await expect(champ).toHaveValue(avant.prefixeFacture ?? '');
      const autre = prefixeEnCours === 'FAC' ? 'FACT' : 'FAC';
      await champ.fill(autre.toLowerCase());
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await expect(page.getByText(refusInchangeable(facture.annee))).toBeVisible();
      await expect(page.getByText(ENREGISTREE)).toHaveCount(0);
      await expect(champ).toHaveValue(autre.toLowerCase());
      expect(await lirePrefixes(request, session.token)).toEqual(avant);

      // Critère 4 : le préfixe en place, renvoyé avec toute la fiche, est enregistré.
      await champ.fill(avant.prefixeFacture ?? '');
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await expect(page.getByText(ENREGISTREE)).toBeVisible();
      await expect(page.getByText(refusInchangeable(facture.annee))).toHaveCount(0);
      expect(await lirePrefixes(request, session.token)).toEqual(avant);
    });
  });

  // Audit des droits de #798 (T1) : l'écran Société reste en lecture seule hors super administrateur (cadrage FE-1b, « Routes et
  // droits » : « PUT /api/company, SUPERADMIN seul, inchangé »). Les préfixes ont quitté CHAMPS_TEXTE pour leur propre bloc
  // (Societe.tsx) : rien d'autre ne vérifie que ce bloc garde `disabled={!modifiable}`. Un administrateur voit les deux préfixes,
  // désactivés, et aucun bouton « Enregistrer » ; la société est inchangée.
  test('un administrateur voit les préfixes en lecture seule, sans bouton pour les enregistrer', async ({ connexion, request, session }) => {
    const suffixe = Date.now();
    const creation = await request.post(`${api}/users`, { headers: { Authorization: `Bearer ${session.token}` }, data: { email: `fe1b.admin.${suffixe}@iris.test`, name: `Administrateur FE-1b ${suffixe}`, role: 'ADMIN' } });
    expect(creation.ok(), await creation.text()).toBeTruthy();
    const administrateur = await creation.json() as { id: string };
    const avant = await lirePrefixes(request, session.token);
    const page = await connexion(administrateur);
    await page.goto('/societe', { waitUntil: 'networkidle' });
    for (const [libelle, valeur] of [['Préfixe de facture', avant.prefixeFacture], ['Préfixe d’avoir', avant.prefixeAvoir]] as const) {
      const champ = page.getByLabel(libelle, { exact: true });
      await expect(champ).toHaveValue(valeur ?? '');
      await expect(champ).toBeDisabled();
    }
    await expect(page.getByText(AIDE)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enregistrer' })).toHaveCount(0);
    await expect(page.getByText('Seul un super administrateur peut modifier ces informations.')).toBeVisible();
    expect(await lirePrefixes(request, session.token)).toEqual(avant);
  });

  // Lot FE-2d-2 (Q3 A ; cadrage v2, § 2.2 : « Chaque route rend le 409 avec le message » ; l'écran Factures affiche tel quel le
  // refus de l'émission et de l'annulation, Factures.tsx, inchangé). Le refus ne s'atteint pas sur la base partagée des
  // parcours : la facture refusée est datée d'une année passée, dont la chronologie refuse d'abord l'émission dès qu'une
  // facture plus récente est numérotée, et l'avoir refusé ne se produit que par la manœuvre du fuseau du 31 décembre (cadrage,
  // § 2.2). La règle du serveur, 409 sans rien écrire, est prouvée par identite-fe2d2.test.mjs sur sa base propre ; ce parcours
  // prouve son affichage : la réponse 409 du serveur est remplacée par celle du cadrage (page.route), et l'écran l'affiche en
  // tête de page, la pièce inchangée (brouillon sans numéro ; facture émise non annulée, sans avoir).
  test('refus de numérotation : l’écran Factures affiche tel quel le refus du serveur à l’émission d’un brouillon et à l’annulation d’une facture, sans rien changer', async ({ allerSurPageAdmin, creerClient, request, session }) => {
    await horsDuPassageDeMinuit();
    const headers = { Authorization: `Bearer ${session.token}` };
    const client = await creerClient('numérotation refusée FE-2d-2');
    const brouillon = async (motif: string) => {
      const creation = await request.post(`${api}/factures`, { headers, data: {
        clientId: client.id, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), origine: 'HORS_AFFAIRE', motifHorsAffaire: motif,
        lignes: [{ designation: 'Maintenance numérotation', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
      } });
      expect(creation.status(), await creation.text()).toBe(201);
      return creation.json() as Promise<{ id: string }>;
    };
    // Pièce relue dans la liste paginée de l'API (aucune route ne lit une facture seule).
    type PieceLue = { id: string; statut: string; numero: string | null; avoirs?: unknown[]; factureOrigineId: string | null };
    const lirePieces = async () => {
      const pieces: PieceLue[] = [];
      for (let rang = 1; ; rang += 1) {
        const reponse = await request.get(`${api}/factures?page=${rang}&pageSize=100`, { headers });
        expect(reponse.ok(), await reponse.text()).toBeTruthy();
        const { items, total } = await reponse.json() as { items: PieceLue[]; total: number };
        pieces.push(...items);
        if (rang * 100 >= total) return pieces;
      }
    };
    const lireFacture = async (id: string) => {
      const pieces = await lirePieces();
      const piece = pieces.find((p) => p.id === id);
      expect(piece, `pièce ${id} absente de la liste`).toBeTruthy();
      return { ...piece!, avoirsEnBase: pieces.filter((p) => p.factureOrigineId === id).length };
    };
    const aEmettre = await brouillon('Numérotation refusée à l’émission');
    const aAnnuler = await brouillon('Numérotation refusée à l’annulation');
    const emission = await request.post(`${api}/factures/${aAnnuler.id}/emettre`, { headers, data: {} });
    expect(emission.ok(), await emission.text()).toBeTruthy();
    const emise = await emission.json() as { numero: string; annee: number };
    const annee = emise.annee;
    const messageFacture = refusNumerotationFacture(annee - 1, 'FA', 'FB');
    const messageAvoir = refusNumerotationAvoir(annee, 'AA', 'AB');

    const page = await allerSurPageAdmin('/factures');
    await page.route(`**/api/factures/${aEmettre.id}/emettre`, (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: messageFacture }) }));
    await page.route(`**/api/factures/${aAnnuler.id}/annuler`, (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: messageAvoir }) }));
    const ligneDe = async (texte: string) => {
      await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
      await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
      const precedente = page.getByRole('button', { name: 'Page précédente' });
      while (await precedente.isEnabled()) {
        await precedente.click();
        await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
      }
      const ligne = page.locator('tbody tr', { hasText: client.raisonSociale }).filter({ hasText: texte });
      while (!(await ligne.count())) {
        const suivante = page.getByRole('button', { name: 'Page suivante' });
        expect(await suivante.isEnabled(), `pièce ${texte} de ${client.raisonSociale} absente de la pagination`).toBeTruthy();
        await suivante.click();
        await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
      }
      return ligne;
    };

    // Émission refusée : le message du serveur en tête de page, le brouillon sans numéro.
    const reponseEmission = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${aEmettre.id}/emettre` && r.request().method() === 'POST');
    await (await ligneDe('Brouillon')).getByRole('button', { name: 'Émettre', exact: true }).click();
    expect((await reponseEmission).status()).toBe(409);
    const alerte = page.getByRole('alert');
    await expect(alerte).toHaveText(messageFacture);
    await expect(alerte).toBeInViewport();
    await expect(page.getByText(/émise et figée/)).toHaveCount(0);
    expect(await lireFacture(aEmettre.id)).toMatchObject({ statut: 'BROUILLON', numero: null });

    // Annulation refusée : le message du serveur, la facture émise, sans avoir.
    page.once('dialog', (dialogue) => dialogue.accept());
    const reponseAnnulation = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${aAnnuler.id}/annuler` && r.request().method() === 'POST');
    await (await ligneDe(emise.numero)).getByRole('button', { name: 'Annuler la facture', exact: true }).click();
    expect((await reponseAnnulation).status()).toBe(409);
    await expect(page.getByRole('alert')).toHaveText(messageAvoir);
    await expect(page.getByText(/annulée ; avoir/)).toHaveCount(0);
    const relue = await lireFacture(aAnnuler.id);
    expect([relue.statut, relue.numero, relue.avoirsEnBase]).toEqual(['EMISE', emise.numero, 0]);
  });
});
