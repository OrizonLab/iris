import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot FE-2d-3b, contrôle de la facture électronique avant le numéro (cadrage FE-2d-3b du 14-12-2026, section 3, points 1 à 4 ;
// critères 2 et 3 de la section 5 ; tests prévus, section 6 : « E2E : le réglage sur l'écran Société et un refus affiché à
// l'émission » ; ici, la case cochée puis relue après rechargement, le refus affiché et le brouillon resté brouillon).
// Décision appliquée : FE-2 Q1 A (réponse de Nelson du 06-12-2026), texte de l'option : « Les manques sont signalés sur le
// brouillon et dans « Prêt à facturer ». Le refus avant le numéro n'agit que si un réglage de la société est activé
// (désactivé par défaut, journalisé) ; le connecteur (FE-4) l'activera. » Le réglage est réservé au super administrateur et
// journalisé ; activé, l'émission d'une facture d'un client
// « B2B France » à laquelle manque une donnée est refusée avant le numéro, au message du serveur qui nomme les données et qui
// les complète. Libellé et aide de la case : choix d'affichage par défaut, à confirmer (IdentiteFiscaleSociete.tsx). Les
// règles (bornes de BR-CO-17, BR-O, RI-1, avoirs, autres types de client, comptes) sont prouvées par l'API
// (server/tests/controle-fe2d3b.test.mjs).
//
// Parcours dans Chromium, libellés français, dates JJ-MM-AAAA, montants au format français. Le parcours crée son client, sa
// correspondance d'unité, son compte d'administrateur et son brouillon, sans dépendre d'un autre fichier (parcours répartis en
// quatre parts). Il complète l'identité fiscale de la société le temps du parcours (SIREN tiré du SIRET en place, TVA,
// option pour les débits, adresse de réception des statuts) et rend la société telle qu'il l'a trouvée, réglage du contrôle
// compris, même en cas d'échec : le réglage est global, et aucun autre parcours ne doit le trouver activé (modèle :
// signal-facture-electronique.spec.ts).

// Textes de l'écran Société (IdentiteFiscaleSociete.tsx) et du serveur (server/src/domaines/factures/controleFactureElectronique.ts
// et modeleCanonique.ts), apostrophe typographique.
const CASE = 'Contrôler les données de la facture électronique avant le numéro';
// Aide de la case : texte de FE-2d-3c (N8 du contrôle du cadrage : les avoirs, et les refus toujours actifs), complété par le lot
// FE-3c-2 (précisions v2 de FE-3c, C3 : « la case fait aussi valider chaque pièce « B2B France » par le validateur officiel
// installé avec Iris ; s'il ne répond pas, la pièce n'est pas émise » ; micro-arbitrage d'affichage, choix par défaut, à confirmer),
// puis par le lot FE-3c-3 (carte R-1149-1, « Refus à l'émission avec remplacement » : signes que le Factur-X n'imprime pas, avec le
// remplacement proposé ; même choix d'affichage).
const AIDE = 'Activé, l’émission d’une facture ou d’un avoir d’un client « B2B France » à laquelle manque une donnée signalée sur le brouillon, ou dont la TVA est incohérente (écart de plus de 0,01 € sur un taux, catégorie hors champ mêlée à une autre), est refusée avant le numéro (un avoir, seulement pour un manque qui lui est propre) ; désactivé, ces manques sont seulement signalés. Activé, une telle pièce portant un signe que le Factur-X n’imprime pas (⌀, ℃, ㎡, émoji) est aussi refusée, avec le remplacement proposé (Ø, °C, m²) ; un avoir, seulement pour un signe absent de sa facture. La pièce est ensuite soumise au validateur officiel de la facture électronique, qui doit la juger conforme avant le numéro ; s’il ne répond pas, elle reste en brouillon, à émettre de nouveau à son retour. Le signal du brouillon et « Prêt à facturer » ne l’interrogent pas. Certains refus restent actifs dans les deux cas, comme le numéro de TVA d’un client « B2B UE » ou la catégorie d’opération.';
const REFUS_BT49_BT130 = 'Contrôle de la facture électronique : émission refusée, données manquantes : adresse électronique de facturation du client (BT-49) ; code d’unité de la ligne 1 (BT-130). À compléter : fiche du client ; unités des lignes du brouillon et leur correspondance (« TVA à 0 % et unités », administration).';
const DEBUT_REFUS = 'Contrôle de la facture électronique';
// Lot FE-3c-3 : refus d'une ligne portant ⌀ (texte du serveur, server/src/domaines/factures/signesFacturX.ts, refusSignes).
// Lot V1 de #352 : un brouillon émis à la main reste brouillon après le refus, qui renvoie à son abandon (SUITE_SIGNES_ABANDON).
const REFUS_SIGNE_DIAMETRE = 'Contrôle de la facture électronique : émission refusée, le Factur-X n’imprimerait pas ce signe : « ⌀ » (ligne 1), à remplacer par « Ø ». Corrigez le texte là où il se saisit, puis émettez de nouveau ; sur un brouillon, la désignation d’une ligne et la raison sociale du client, copiées à sa création, ne se corrigent pas : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.';

type Client = { id: string; raisonSociale: string; siren: string };
type Piece = { id: string; statut: string; numero: string | null; lignes: { id: string }[] };
type Societe = {
  siret: string | null; siren: string | null; tvaIntra: string | null; adresseReceptionStatuts: string | null; optionDebits: boolean | null;
  moyenPaiementAttendu: string | null; controleFactureElectronique: boolean;
};
type Mentions = { actif: boolean; publieeLe: string | null; penalites: string | null; escompte: string | null; indemniteForfaitaire: string | null };
type EntreeJournal = { domaine: string; type: string; action: string; avant: Record<string, unknown> | null; apres: Record<string, unknown> | null };

// --- Appels à l'API (accès de secours) ---
type Api = {
  lire: <T>(chemin: string) => Promise<T>;
  envoyer: <T>(methode: 'post' | 'put' | 'patch' | 'delete', chemin: string, data?: object, attendu?: number) => Promise<T>;
  creer: <T>(chemin: string, data: object) => Promise<{ status: number; body: T }>;
};
function outilsApi(request: APIRequestContext, token: string): Api {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    lire: async <T>(chemin: string) => {
      const reponse = await request.get(`${api}${chemin}`, { headers });
      expect(reponse.ok(), `GET ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      return reponse.json() as Promise<T>;
    },
    envoyer: async <T>(methode: 'post' | 'put' | 'patch' | 'delete', chemin: string, data?: object, attendu?: number) => {
      const reponse = await request[methode](`${api}${chemin}`, { headers, data });
      if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      else expect(reponse.status(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBe(attendu);
      return (reponse.status() === 204 ? null : reponse.json()) as Promise<T>;
    },
    creer: async <T>(chemin: string, data: object) => {
      const reponse = await request.post(`${api}${chemin}`, { headers, data });
      return { status: reponse.status(), body: await reponse.json() as T };
    },
  };
}
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;
const sirenAuHasard = () => String(randomInt(100_000_000, 1_000_000_000));

// Client « B2B France » sans adresse électronique de facturation (BT-49), sauf `bt49` (lot FE-3c-3 : client complet), avec son
// site de facturation en France ; SIREN tiré au hasard (un tirage déjà pris est retenté).
async function clientB2bFrance(a: Api, libelle: string, { bt49 = false } = {}): Promise<Client> {
  let cree: Client | null = null;
  for (let essai = 1; !cree; essai += 1) {
    const siren = sirenAuHasard();
    const { status, body } = await a.creer<Client>('/clients', { raisonSociale: `E2E FE-2d-3b ${libelle}`, typeClient: 'B2B_FRANCE', siren, ...(bt49 ? { adresseFacturationElectronique: siren } : {}) });
    if (status === 201) cree = body;
    else expect(status === 409 && essai < 5, `création du client : ${status} ${JSON.stringify(body)}`).toBeTruthy();
  }
  await a.envoyer('post', `/clients/${cree.id}/sites`, { nom: 'Facturation', adresse: '9 rue du Contrôle', codePostal: '14000', ville: 'Caen', codePays: 'FR', estSiteFacturation: true }, 201);
  return cree;
}

// Société complétée le temps du parcours (BT-34 compris : seuls BT-49 et BT-130 manqueront), réglage du contrôle désactivé au
// départ ; rendue telle qu'elle était, réglage compris, même en cas d'échec.
async function avecSocieteComplete(a: Api, parcours: () => Promise<void>) {
  const avant = await a.lire<Societe>('/company');
  expect(avant.siret, 'SIRET de la société (fixtures.ts)').toMatch(/^\d{14}$/);
  // Valeur par défaut du réglage (cadrage, section 3, point 1 : « désactivé par défaut »), sur une base E2E neuve.
  expect(avant.controleFactureElectronique, 'réglage désactivé au départ').toBe(false);
  const siren = avant.siret!.slice(0, 9);
  try {
    await a.envoyer('put', '/company', { siren, tvaIntra: `FR00${siren}`, optionDebits: false, moyenPaiementAttendu: null, adresseReceptionStatuts: `${siren}_STATUTS` });
    await parcours();
  } finally {
    await a.envoyer('put', '/company', {
      siren: avant.siren ?? '', tvaIntra: avant.tvaIntra ?? '', optionDebits: avant.optionDebits, moyenPaiementAttendu: avant.moyenPaiementAttendu,
      adresseReceptionStatuts: avant.adresseReceptionStatuts ?? '', controleFactureElectronique: avant.controleFactureElectronique,
    });
  }
}

// --- Écrans ---
const identiteFiscale = (page: Page) => page.getByRole('region', { name: 'Identité fiscale' });
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
// Les lignes d'un client, cherchées de page en page (modèle : signal-facture-electronique.spec.ts).
async function ligneDe(page: Page, raisonSociale: string): Promise<Locator> {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  while (await page.getByRole('button', { name: 'Page précédente' }).isEnabled()) {
    await page.getByRole('button', { name: 'Page précédente' }).click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  const ligne = page.locator('tbody tr', { hasText: raisonSociale });
  const presente = async () => {
    try { await expect(ligne.first()).toBeVisible({ timeout: 3_000 }); return true; } catch { return false; }
  };
  while (!(await presente())) {
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    expect(await suivante.isEnabled(), `pièce de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  return ligne;
}
// La pièce relue dans la liste complète (aucune route ne lit une pièce seule), et son journal.
async function pieceLue(a: Api, id: string): Promise<Piece> {
  const piece = (await a.lire<Piece[]>('/factures')).find((f) => f.id === id);
  expect(piece, `pièce ${id} dans la liste des factures`).toBeTruthy();
  return piece!;
}
const actionsDuJournal = async (a: Api, id: string) => (await a.lire<{ action: string }[]>(`/factures/${id}/journal`)).map((e) => e.action);
const reponseEmission = (page: Page, id: string) => page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/factures/${id}/emettre`);

test.describe('Contrôle de la facture électronique avant le numéro (lot FE-2d-3b)', () => {
  // Critère 2 : « Le super administrateur active le réglage ; l'activation est journalisée (avant, après) ; un autre compte ne
  // peut pas le modifier (403). » Critère 3 : « Réglage activé : une facture « B2B France » sans BT-49 ni code d'unité est
  // refusée (409) au message qui nomme les deux données et qui les complète ; aucun numéro n'est consommé, le brouillon reste
  // brouillon ; complétée, elle s'émet. » À l'écran : la case, décochée par défaut, est cochée par le super administrateur,
  // enregistrée, relue cochée après rechargement et journalisée ; un administrateur la voit cochée, sans pouvoir la changer.
  // Sur l'écran des factures, « Émettre » affiche en tête de page le refus du serveur, mot pour mot ; la ligne reste
  // « Brouillon », sans numéro, avec son bouton « Émettre ». BT-49 saisi et l'unité posée, la même ligne s'émet. Lectures
  // écartées : un réglage non enregistré ou non relu ; un refus recomposé par l'écran, ou absent ; un brouillon numéroté ou
  // passé « Émise » malgré le refus ; un refus qui demeurerait une fois les données complétées.
  test('le super administrateur coche le contrôle sur l’écran Société, relu après rechargement ; l’émission d’un brouillon « B2B France » sans BT-49 ni unité affiche le refus et le brouillon reste brouillon ; complété, il s’émet', async ({ connexion, request, session }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const mentions = (await a.lire<Mentions[]>('/mentions-legales')).find((v) => v.actif && v.publieeLe);
    expect(mentions && [mentions.penalites, mentions.escompte, mentions.indemniteForfaitaire].every((t) => t && t.trim()), 'mentions publiées avec pénalités, escompte et indemnité (fixtures.ts)').toBeTruthy();
    const unite = `E2E heure FE-2d-3b ${suffixe}`.slice(0, 40);
    const correspondance = await a.envoyer<{ id: string }>('post', '/correspondances-unites', { unite, uniteCode: 'HUR' }, 201);
    const creation = await request.post(`${api}/users`, { headers: { Authorization: `Bearer ${session.token}` }, data: { email: `fe2d3b.admin.${suffixe}@iris.test`, name: `Administrateur FE-2d-3b ${suffixe}`, role: 'ADMIN' } });
    expect(creation.ok(), await creation.text()).toBeTruthy();
    const administrateur = await creation.json() as { id: string };
    try {
      await avecSocieteComplete(a, async () => {
        const pro = await clientB2bFrance(a, `B2B France ${suffixe}`);
        const brouillon = await a.envoyer<Piece>('post', '/factures', {
          clientId: pro.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `FE-2d-3b contrôle ${suffixe}`, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
          lignes: [{ designation: `Maintenance ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
        }, 201);

        // 1. Écran Société : la case, décochée, modifiable, avec son aide ; cochée et enregistrée, relue après rechargement.
        const page = await connexion('SA');
        const erreursPage: string[] = [];
        page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
        await page.goto('/societe', { waitUntil: 'networkidle' });
        const caseControle = identiteFiscale(page).getByLabel(CASE);
        await expect(caseControle).not.toBeChecked();
        await expect(caseControle).toBeEnabled();
        await expect(caseControle).toHaveAccessibleDescription(AIDE);
        await caseControle.check();
        const enregistrement = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/company');
        await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
        const reponse = await enregistrement;
        expect(reponse.status()).toBe(200);
        expect(reponse.request().postDataJSON().controleFactureElectronique, 'la case part en booléen').toBe(true);
        await expect(page.getByText('Identité de la société enregistrée.')).toBeVisible();
        await page.reload({ waitUntil: 'networkidle' });
        await expect(identiteFiscale(page).getByLabel(CASE)).toBeChecked();
        expect((await a.lire<Societe>('/company')).controleFactureElectronique).toBe(true);
        // Activation journalisée (avant, après), dernière entrée « Société » du journal de l'administration.
        const { entrees } = await a.lire<{ entrees: EntreeJournal[] }>('/journal-administration?type=SOCIETE');
        expect(entrees[0], 'entrée du journal de l’administration').toBeTruthy();
        expect([entrees[0].domaine, entrees[0].action, entrees[0].avant?.controleFactureElectronique, entrees[0].apres?.controleFactureElectronique]).toEqual(['REGLAGES', 'MODIFICATION', false, true]);

        // 2. Un administrateur voit la case cochée, sans pouvoir la changer ni enregistrer.
        const pageAdmin = await connexion(administrateur);
        await pageAdmin.goto('/societe', { waitUntil: 'networkidle' });
        const caseLue = identiteFiscale(pageAdmin).getByLabel(CASE);
        await expect(caseLue).toBeChecked();
        await expect(caseLue).toBeDisabled();
        await expect(pageAdmin.getByRole('button', { name: 'Enregistrer' })).toHaveCount(0);

        // 3. Écran des factures : « Émettre » sur le brouillon incomplet affiche le refus du serveur ; le brouillon reste brouillon.
        await ouvrirFactures(page);
        const ligne = await ligneDe(page, pro.raisonSociale);
        await expect(ligne).toHaveCount(1);
        await expect(ligne).toContainText('Brouillon');
        await expect(ligne).toContainText(dateDuJour());
        await expect(ligne).toContainText(/120,00\s€/);
        const refus = reponseEmission(page, brouillon.id);
        await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
        expect((await refus).status()).toBe(409);
        await expect(page.getByRole('alert').filter({ hasText: DEBUT_REFUS })).toHaveText(REFUS_BT49_BT130);
        await expect(page.getByText(/émise et figée/)).toHaveCount(0);
        const apresRefus = await ligneDe(page, pro.raisonSociale);
        await expect(apresRefus).toHaveCount(1);
        await expect(apresRefus.locator('td').first()).toContainText('Brouillon');
        await expect(apresRefus.locator('td').first()).not.toContainText(/F\d{4}-\d{4}/);
        await expect(apresRefus.locator('td').nth(6)).toHaveText(/^Brouillon/);
        await expect(apresRefus.getByRole('button', { name: 'Émettre', exact: true })).toBeEnabled();
        const relu = await pieceLue(a, brouillon.id);
        expect([relu.statut, relu.numero]).toEqual(['BROUILLON', null]);
        // Aucune émission journalisée : le refus annule toute la transaction.
        expect(await actionsDuJournal(a, brouillon.id)).not.toContain('EMISSION');

        // 4. BT-49 saisi sur la fiche et l'unité posée sur la ligne : la même ligne s'émet, avec un numéro.
        await a.envoyer('put', `/clients/${pro.id}`, { adresseFacturationElectronique: pro.siren });
        await a.envoyer('patch', `/factures/${brouillon.id}/lignes/${brouillon.lignes[0].id}`, { unite });
        await ouvrirFactures(page);
        const complete = await ligneDe(page, pro.raisonSociale);
        const emission = reponseEmission(page, brouillon.id);
        await complete.getByRole('button', { name: 'Émettre', exact: true }).click();
        const emise = await emission;
        expect(emise.status()).toBe(200);
        const { numero } = await emise.json() as { numero: string };
        expect(numero).toMatch(/^F\d{4}-\d{4}$/);
        await expect(page.getByText(`Facture ${numero} émise et figée.`, { exact: true })).toBeVisible();
        await expect(page.getByRole('alert').filter({ hasText: DEBUT_REFUS })).toHaveCount(0);
        const emisePiece = await pieceLue(a, brouillon.id);
        expect([emisePiece.statut, emisePiece.numero]).toEqual(['EMISE', numero]);
        expect(await actionsDuJournal(a, brouillon.id)).toContain('EMISSION');
        await expect((await ligneDe(page, pro.raisonSociale)).locator('td').nth(6)).toHaveText(/^Émise/);
        expect(erreursPage, 'aucune erreur de la page').toEqual([]);
      });
    } finally {
      await a.envoyer('delete', `/correspondances-unites/${correspondance.id}`, undefined, 204);
    }
  });

  // Lot FE-3c-3 (#1146, précisions du cadrage de FE-3c-3, c. 8265591217, critère 1 ; réponse de Nelson du 31-12-2026 à la carte
  // R-1149-1, « Refus à l'émission avec remplacement »). Réglage activé, un brouillon « B2B France » complet (BT-49, unité) dont la
  // ligne porte « Tube ⌀ 22 » : « Émettre » affiche en tête de page le refus du serveur, mot pour mot (le signe, son lieu et « Ø »
  // proposé) ; la ligne reste « Brouillon », sans numéro, et aucune émission n'est journalisée. Le brouillon ressaisi en « Ø » (la
  // désignation d'une ligne ne se modifie pas sur un brouillon) s'émet depuis le même écran. Les règles (lieux, plafonds, émojis,
  // équivalents admis, avoirs, ordre avec le validateur) sont prouvées par l'API (server/tests/signes-facturx-fe3c3.test.mjs).
  // Lectures écartées : refus absent ou recomposé par l'écran ; brouillon numéroté malgré le refus ; Ø refusé à son tour.
  test('réglage activé, l’émission d’un brouillon « B2B France » dont la ligne porte « ⌀ » affiche le refus qui propose « Ø » et le brouillon reste brouillon ; ressaisi en « Ø », il s’émet', async ({ connexion, request, session }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const unite = `E2E heure FE-3c-3 ${suffixe}`.slice(0, 40);
    const correspondance = await a.envoyer<{ id: string }>('post', '/correspondances-unites', { unite, uniteCode: 'HUR' }, 201);
    try {
      await avecSocieteComplete(a, async () => {
        await a.envoyer('put', '/company', { controleFactureElectronique: true });
        const pro = await clientB2bFrance(a, `B2B France signes ${suffixe}`, { bt49: true });
        const brouillon = (designation: string, prixUnitaireHt: number) => a.envoyer<Piece>('post', '/factures', {
          clientId: pro.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `FE-3c-3 signes ${suffixe}`, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
          lignes: [{ designation, nature: 'PRESTATION', quantite: 1, prixUnitaireHt, tauxTva: 20, unite }],
        }, 201);
        const fautif = await brouillon('Tube ⌀ 22', 100);
        const page = await connexion('SA');
        const erreursPage: string[] = [];
        page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

        // 1. « Émettre » sur le brouillon à ⌀ : refus du serveur affiché, brouillon resté brouillon.
        await ouvrirFactures(page);
        const ligne = (await ligneDe(page, pro.raisonSociale)).filter({ hasText: /120,00\s€/ });
        await expect(ligne).toHaveCount(1);
        await expect(ligne).toContainText('Brouillon');
        await expect(ligne).toContainText(dateDuJour());
        const refus = reponseEmission(page, fautif.id);
        await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
        expect((await refus).status()).toBe(409);
        await expect(page.getByRole('alert').filter({ hasText: DEBUT_REFUS })).toHaveText(REFUS_SIGNE_DIAMETRE);
        await expect(page.getByText(/émise et figée/)).toHaveCount(0);
        const apresRefus = (await ligneDe(page, pro.raisonSociale)).filter({ hasText: /120,00\s€/ });
        await expect(apresRefus).toHaveCount(1);
        await expect(apresRefus.locator('td').first()).not.toContainText(/F\d{4}-\d{4}/);
        await expect(apresRefus.locator('td').nth(6)).toHaveText(/^Brouillon/);
        await expect(apresRefus.getByRole('button', { name: 'Émettre', exact: true })).toBeEnabled();
        expect(await pieceLue(a, fautif.id).then((p) => [p.statut, p.numero])).toEqual(['BROUILLON', null]);
        expect(await actionsDuJournal(a, fautif.id)).not.toContain('EMISSION');

        // 2. Le brouillon ressaisi en « Ø » (8,00 € HT, 9,60 € TTC) s'émet depuis le même écran, avec un numéro.
        const corrige = await brouillon('Tube Ø 22', 8);
        await ouvrirFactures(page);
        const ligneCorrigee = (await ligneDe(page, pro.raisonSociale)).filter({ hasText: /9,60\s€/ });
        await expect(ligneCorrigee).toHaveCount(1);
        const emission = reponseEmission(page, corrige.id);
        await ligneCorrigee.getByRole('button', { name: 'Émettre', exact: true }).click();
        const emise = await emission;
        expect(emise.status()).toBe(200);
        const { numero } = await emise.json() as { numero: string };
        expect(numero).toMatch(/^F\d{4}-\d{4}$/);
        await expect(page.getByText(`Facture ${numero} émise et figée.`, { exact: true })).toBeVisible();
        await expect(page.getByRole('alert').filter({ hasText: DEBUT_REFUS })).toHaveCount(0);
        expect(await pieceLue(a, corrige.id).then((p) => [p.statut, p.numero])).toEqual(['EMISE', numero]);
        expect(await pieceLue(a, fautif.id).then((p) => [p.statut, p.numero])).toEqual(['BROUILLON', null]);
        expect(erreursPage, 'aucune erreur de la page').toEqual([]);
      });
    } finally {
      await a.envoyer('delete', `/correspondances-unites/${correspondance.id}`, undefined, 204);
    }
  });
});
