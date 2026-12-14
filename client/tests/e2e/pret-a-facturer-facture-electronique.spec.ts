import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot FE-2d-3c, « Prêt à facturer » et signal aligné sur le contrôle avant le numéro (cadrage FE-2d-3c du 14-12-2026, section 3,
// points 1 et 2 ; critères 1 et 2 de la section 5 ; tests prévus, section 6 : « E2E : le contrôle dans « Prêt à facturer » et
// le signal réglage activé » ; B4, N5 et N8 du contrôle de cohérence du cadrage). Décision appliquée : FE-2 Q1 A (réponse de
// Nelson du 06-12-2026), texte de l'option : « Les manques sont signalés sur le brouillon et dans « Prêt à facturer ». Le refus
// avant le numéro n'agit que si un réglage de la société est activé ». Le contrôle « Données de la facture électronique
// (brouillons) » est non bloquant, ne recopie aucune valeur et compte exactement les brouillons que nomme le signal (B4) ;
// réglage activé, le signal d'un brouillon « B2B France » nomme aussi les écarts du format et finit par une seule phrase de refus
// (N5), au lieu d'une marque par donnée. Textes : choix par défaut, à confirmer (code du lot). Les règles (décompte, droits,
// SIRET, copies de l'émission) sont prouvées par l'API (server/tests/fe2d3c-pret-a-facturer.test.mjs).
//
// Parcours dans Chromium, libellés français, dates JJ-MM-AAAA, montants au format français ; « Prêt à facturer » relu à 375 px.
// Chaque parcours crée son client, sa correspondance d'unité, son cas et ses pièces, sans dépendre d'un autre fichier (parcours
// répartis en quatre parts) : le décompte attendu est recalculé de la liste des factures au moment de la lecture, puisque
// d'autres fichiers de la même part laissent des brouillons. Le premier parcours complète l'identité fiscale de la société le
// temps du parcours et la rend telle qu'il l'a trouvée, réglage du contrôle compris, même en cas d'échec : le réglage est
// global, et aucun autre parcours ne doit le trouver activé (modèle : controle-facture-electronique.spec.ts).

// Textes du serveur (server/src/domaines/factures/signalFactureElectronique.ts, modeleCanonique.ts et
// controleFactureElectronique.ts) et des écrans (PreteAFacturer.tsx, FacturesNouveauBrouillon.tsx, FacturesAvoirPartiel.tsx),
// apostrophe typographique.
const LIBELLE_CONTROLE = 'Données de la facture électronique (brouillons)';
const DEBUT_SIGNAL = 'Données manquantes pour la facture électronique : ';
const BT49 = 'adresse électronique de facturation du client (BT-49)';
const ECARTS = 'Incohérences pour la facture électronique : catégorie hors champ (O) mêlée à une autre catégorie de TVA dans la ventilation (BR-O-11) ; catégorie hors champ (O) mêlée à des lignes d’une autre catégorie de TVA (BR-O-12).';
const PHRASE = 'L’émission sera refusée tant qu’elles demeurent (contrôle de la facture électronique avant le numéro activé).';
// Réglage désactivé : le texte de FE-2d-3a (BT-49 n'est pas refusé : aucune marque), aucun écart nommé (critère 2).
const SIGNAL_DESACTIVE = `${DEBUT_SIGNAL}${BT49}. À compléter : fiche du client.`;
// Réglage activé : les manques sans marque, les écarts, la phrase finale, puis qui complète (N5).
const SIGNAL_ACTIVE = `${DEBUT_SIGNAL}${BT49}. ${ECARTS} ${PHRASE} À compléter : fiche du client.`;
const AIDE_UNITE = 'L’unité est exigée, avec sa correspondance (« TVA à 0 % et unités »), pour un client « B2B France » une fois le contrôle de la facture électronique activé.';
const AIDE_UNITE_AVOIR = 'L’unité est exigée, avec sa correspondance (« TVA à 0 % et unités »), pour un client « B2B France » une fois le contrôle de la facture électronique activé, sauf si la facture d’origine en manquait déjà.';
const reglage = (actif: boolean) => (actif ? 'Contrôle avant le numéro activé.' : 'Contrôle avant le numéro désactivé (écran Société).');
const detailAttendu = (actif: boolean, { signales, refuses }: Decompte) => (signales === 0
  ? `${reglage(actif)} Aucun brouillon ne porte de signal de la facture électronique.`
  : `${reglage(actif)} ${signales} brouillon(s) portent un signal de la facture électronique, dont ${refuses} seront refusé(s) à l’émission tant que leur signal demeure ; le détail figure sur chaque brouillon.`);

type Client = { id: string; raisonSociale: string; siren: string };
type Piece = { id: string; statut: string; numero: string | null; signalFactureElectronique?: string | null; lignes: { id: string; casTvaZeroId: string | null }[] };
type Cas = { id: string; actif: boolean; updatedAt: string };
type Controle = { cle: string; libelle: string; detail: string; pret: boolean; bloquant: boolean; route: string | null };
type Diagnostic = { pret: boolean; controles: Controle[] };
type Decompte = { signales: number; refuses: number };
type Societe = {
  siret: string | null; siren: string | null; tvaIntra: string | null; adresseReceptionStatuts: string | null; optionDebits: boolean | null;
  moyenPaiementAttendu: string | null; controleFactureElectronique: boolean;
};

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

// Client « B2B France » sans adresse électronique de facturation (BT-49), avec son site de facturation en France ; SIREN tiré
// au hasard (un tirage déjà pris est retenté).
async function clientB2bFrance(a: Api, libelle: string): Promise<Client> {
  let cree: Client | null = null;
  for (let essai = 1; !cree; essai += 1) {
    const { status, body } = await a.creer<Client>('/clients', { raisonSociale: `E2E FE-2d-3c ${libelle}`, typeClient: 'B2B_FRANCE', siren: sirenAuHasard() });
    if (status === 201) cree = body;
    else expect(status === 409 && essai < 5, `création du client : ${status} ${JSON.stringify(body)}`).toBeTruthy();
  }
  await a.envoyer('post', `/clients/${cree.id}/sites`, { nom: 'Facturation', adresse: '11 rue du Prêt', codePostal: '14000', ville: 'Caen', codePays: 'FR', estSiteFacturation: true }, 201);
  return cree;
}

// Société complétée le temps du parcours (SIREN tiré du SIRET en place, TVA, option pour les débits, adresse de réception des
// statuts : seuls BT-49 et les écarts du format concerneront le brouillon), réglage désactivé au départ ; rendue telle
// qu'elle était, réglage compris, même en cas d'échec.
async function avecSocieteComplete(a: Api, parcours: () => Promise<void>) {
  const avant = await a.lire<Societe>('/company');
  expect(avant.siret, 'SIRET de la société (fixtures.ts)').toMatch(/^\d{14}$/);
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

// Décompte que le contrôle doit afficher, recalculé de la liste des factures (B4) : brouillons au signal non nul, dont ceux
// dont le signal annonce un refus de l'émission.
async function decompteDeLaListe(a: Api): Promise<Decompte> {
  const signales = (await a.lire<Piece[]>('/factures')).filter((f) => f.statut === 'BROUILLON' && f.signalFactureElectronique);
  return { signales: signales.length, refuses: signales.filter((f) => /émission sera refusée/i.test(f.signalFactureElectronique!)).length };
}
const controleLu = async (a: Api) => {
  const diagnostic = await a.lire<Diagnostic>('/facturation/prete-a-facturer');
  const controle = diagnostic.controles.find((c) => c.cle === 'FACTURE_ELECTRONIQUE');
  expect(controle, 'contrôle FACTURE_ELECTRONIQUE').toBeTruthy();
  return { diagnostic, controle: controle! };
};

// --- Écrans ---
async function ouvrirPretAFacturer(page: Page) {
  await page.goto('/prete-a-facturer', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Prêt à facturer', level: 1 })).toBeVisible();
  const article = page.locator('article').filter({ has: page.getByRole('heading', { name: LIBELLE_CONTROLE, level: 2 }) });
  await expect(article).toHaveCount(1);
  return article;
}
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
// Les lignes d'un client portant un texte, cherchées de page en page (modèle : signal-facture-electronique.spec.ts).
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
// Textes en petit sous l'origine (période couverte, catégorie d'opération, signaux du brouillon).
const sousOrigine = (ligne: Locator) => ligne.locator('td').nth(3).locator('span');

test.describe('« Prêt à facturer » et signal aligné sur le contrôle de la facture électronique (lot FE-2d-3c)', () => {
  // Critère 1 : « « Prêt à facturer » affiche le contrôle « Données de la facture électronique (brouillons) », non bloquant, avec
  // le décompte des brouillons signalés, dont ceux dont l'émission sera refusée, et le réglage ; aucune valeur. » Critère 2 :
  // « Réglage activé, le signal d'un brouillon « B2B France » nomme aussi les écarts du format, sans marque par donnée, et finit
  // par la phrase du refus. » Un brouillon « B2B France » sans BT-49, avec une ligne de 100,00 € à 20 % et une ligne de 50,00 € à
  // 0 % hors champ (O), unités codées : réglage désactivé, le contrôle affiche « désactivé », le badge « Non bloquant », le
  // détail du serveur mot pour mot, égal au décompte recalculé de la liste, et « Voir les factures » mène à la liste, où le
  // signal ne nomme que BT-49 ; réglage activé (par l'API), le détail dit « activé » et le signal nomme BR-O-11 et BR-O-12 puis
  // la phrase finale. À 375 px, le contrôle se lit sans défilement horizontal. Lectures écartées : un détail recomposé par
  // l'écran ou qui ne suit pas le réglage ; un contrôle bloquant (bandeau changé) ; un décompte qui diverge du signal ; un écart
  // signalé réglage désactivé ; une marque par donnée réglage activé.
  test('« Prêt à facturer » affiche le contrôle non bloquant des brouillons, son décompte et le réglage, et mène aux factures ; réglage activé, le signal nomme les écarts et finit par la phrase du refus ; lisible à 375 px', async ({ connexion, request, session }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const unite = `E2E heure FE-2d-3c ${suffixe}`.slice(0, 40);
    const correspondance = await a.envoyer<{ id: string }>('post', '/correspondances-unites', { unite, uniteCode: 'HUR' }, 201);
    const casO = await a.envoyer<Cas>('post', '/cas-tva-zero', {
      libelle: `E2E Hors champ FE-2d-3c ${suffixe}`, tvaCategorie: 'O', tvaMotifCode: 'VATEX-EU-O', tvaMotifTexte: `E2E motif hors champ ${suffixe}`, tvaMention: `E2E mention hors champ ${suffixe}`,
    }, 201);
    let brouillon: Piece | null = null;
    try {
      await avecSocieteComplete(a, async () => {
        const pro = await clientB2bFrance(a, `Prêt à facturer ${suffixe}`);
        brouillon = await a.envoyer<Piece>('post', '/factures', {
          clientId: pro.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `FE-2d-3c prêt à facturer ${suffixe}`, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
          lignes: [
            { designation: `Maintenance ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, unite },
            { designation: `Débours ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 50, tauxTva: 0, unite, casTvaZeroId: casO.id },
          ],
        }, 201);
        const page = await connexion('SA');
        const erreursPage: string[] = [];
        page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

        // 1. Réglage désactivé : le contrôle, non bloquant, au détail du serveur, égal au décompte recalculé de la liste.
        const article = await ouvrirPretAFacturer(page);
        const { diagnostic, controle } = await controleLu(a);
        const decompte = await decompteDeLaListe(a);
        expect(decompte.signales, 'au moins le brouillon du parcours').toBeGreaterThanOrEqual(1);
        expect(controle.detail).toBe(detailAttendu(false, decompte));
        expect([controle.libelle, controle.pret, controle.bloquant, controle.route]).toEqual([LIBELLE_CONTROLE, false, false, '/factures']);
        await expect(article.getByText('Non bloquant', { exact: true })).toBeVisible();
        await expect(article.locator('p')).toHaveText(controle.detail);
        await expect(page.getByText(diagnostic.pret ? 'Configuration prête pour la facturation.' : 'Des prérequis doivent encore être configurés.', { exact: true })).toBeVisible();
        const lien = article.getByRole('link', { name: 'Voir les factures', exact: true });
        await expect(lien).toBeVisible();
        await expect(article.getByRole('link', { name: 'Configurer' })).toHaveCount(0);

        // 2. « Voir les factures » mène à la liste ; le signal du brouillon ne nomme que BT-49, sans écart ni marque.
        await lien.click();
        await expect(page).toHaveURL(/\/factures$/);
        await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
        const ligne = await ligneDe(page, pro.raisonSociale, 'Brouillon');
        await expect(ligne).toHaveCount(1);
        await expect(ligne).toContainText(dateDuJour());
        await expect(ligne).toContainText(/170,00\s€/);
        await expect(sousOrigine(ligne).filter({ hasText: DEBUT_SIGNAL })).toHaveText(SIGNAL_DESACTIVE);

        // 3. Réglage activé : le détail le dit, le décompte suit le signal ; le bandeau ne change pas (contrôle non bloquant).
        await a.envoyer('put', '/company', { controleFactureElectronique: true });
        const articleActive = await ouvrirPretAFacturer(page);
        const lu = await controleLu(a);
        expect(lu.controle.detail).toBe(detailAttendu(true, await decompteDeLaListe(a)));
        expect(lu.diagnostic.pret, 'bandeau inchangé : le contrôle ne bloque pas').toBe(diagnostic.pret);
        await expect(articleActive.locator('p')).toHaveText(lu.controle.detail);
        await expect(articleActive.locator('p')).toContainText('Contrôle avant le numéro activé.');
        await ouvrirFactures(page);
        const ligneActive = await ligneDe(page, pro.raisonSociale, 'Brouillon');
        await expect(sousOrigine(ligneActive).filter({ hasText: DEBUT_SIGNAL })).toHaveText(SIGNAL_ACTIVE);

        // 4. À 375 px : le contrôle, son détail et son lien, sans défilement horizontal.
        await page.setViewportSize({ width: 375, height: 800 });
        const articleMobile = await ouvrirPretAFacturer(page);
        await articleMobile.scrollIntoViewIfNeeded();
        await expect(articleMobile.locator('p')).toHaveText(lu.controle.detail);
        await expect(articleMobile.getByRole('link', { name: 'Voir les factures', exact: true })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth), 'aucun défilement horizontal').toBeLessThanOrEqual(375);
        expect(erreursPage, 'aucune erreur de la page').toEqual([]);
      });
    } finally {
      // Remise en état (modèle : lignes-tva-zero.spec.ts) : cas retiré de la ligne du brouillon, cas désactivé, correspondance
      // retirée.
      const piece = brouillon as Piece | null;
      if (piece) {
        const relue = (await a.lire<Piece[]>('/factures')).find((f) => f.id === piece.id);
        for (const l of relue?.statut === 'BROUILLON' ? relue.lignes : []) {
          if (l.casTvaZeroId === casO.id) await a.envoyer('patch', `/factures/${piece.id}/lignes/${l.id}`, { casTvaZeroId: null });
        }
      }
      const cas = (await a.lire<Cas[]>('/cas-tva-zero')).find((c) => c.id === casO.id);
      if (cas?.actif) await a.envoyer('put', `/cas-tva-zero/${casO.id}`, { actif: false, expectedUpdatedAt: cas.updatedAt });
      await a.envoyer('delete', `/correspondances-unites/${correspondance.id}`, undefined, 204);
    }
  });

  // N8 du contrôle du cadrage : les champs « Unité » du nouveau brouillon et de l'avoir partiel portent l'aide qui dit quand
  // l'unité est exigée (aria-describedby). Lecture écartée : une aide affichée sans être reliée au champ (lecteur d'écran).
  test('les champs « Unité » du nouveau brouillon et de l’avoir partiel sont décrits par l’aide qui dit quand l’unité est exigée', async ({ connexion, creerClient, request, session }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`FE-2d-3c unité ${suffixe}`);
    const aEmettre = await a.envoyer<Piece>('post', '/factures', {
      clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `FE-2d-3c aide de l’unité ${suffixe}`, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
      lignes: [{ designation: `Maintenance ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
    }, 201);
    const emise = await a.envoyer<Piece>('post', `/factures/${aEmettre.id}/emettre`);
    expect(emise.numero).toMatch(/^F\d{4}-\d{4}$/);
    const page = await connexion('SA');

    await ouvrirFactures(page);
    await page.getByRole('button', { name: /Nouvelle facture/ }).click();
    await expect(page.getByRole('textbox', { name: 'Unité ligne 1' })).toHaveAccessibleDescription(AIDE_UNITE);
    await page.reload({ waitUntil: 'networkidle' });

    await (await ligneDe(page, client.raisonSociale, emise.numero!)).getByRole('button', { name: 'Créer un avoir partiel', exact: true }).click();
    const formAvoir = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouvel avoir partiel' }) });
    await expect(formAvoir.getByRole('textbox', { name: 'Unité ligne avoir 1' })).toHaveAccessibleDescription(AIDE_UNITE_AVOIR);
  });
});
