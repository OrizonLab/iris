import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot FE-2d-3a, signal des données obligatoires de la facture électronique manquantes sur le brouillon (cadrage FE-2d-3a v3 du
// 14-12-2026, section 3, point 4, critères 5 et 6 de la section 5, section 7 « Champ du signal » et « Textes » ; tests prévus,
// section 6 : « E2E du signal (liste et panneau) »). Décision appliquée : FE-2 Q1 A (réponse de Nelson du 06-12-2026), texte
// de l'option : « Les manques sont signalés sur le brouillon et dans « Prêt à facturer ». » Le signal est non bloquant ; les
// écrans affichent le texte du serveur (`signalFactureElectronique` de GET /api/factures) sous l'origine du brouillon, dans
// la liste, et dans le panneau « En-tête de la facture » (FacturesListe.tsx, EnTeteFacture.tsx). Textes et champ du signal :
// choix par défaut, à confirmer. Les règles du modèle canonique et de la liste des données manquantes sont prouvées par l'API
// (server/tests/modele-canonique-fe2d3a.test.mjs).
//
// Parcours dans Chromium, libellés français, dates JJ-MM-AAAA. Aucun montant ne change ; aucune pièce n'est émise. Chaque
// parcours crée ses propres clients, unités, cas et brouillons, sans dépendre d'un autre fichier (parcours répartis en quatre
// parts). Le premier parcours complète l'identité fiscale de la société le temps du parcours (SIREN tiré du SIRET en place,
// TVA, option pour les débits, adresse de réception des statuts), puis la rend telle qu'il l'a trouvée, même en cas d'échec ;
// les cas et les correspondances d'unités créés sont retirés à la fin (modèle : lignes-tva-zero.spec.ts).

// Textes du serveur (server/src/domaines/factures/signalFactureElectronique.ts et modeleCanonique.ts), apostrophe typographique.
const DEBUT_SIGNAL = 'Données manquantes pour la facture électronique : ';
const SIGNAL_BT34_BT49 = `${DEBUT_SIGNAL}adresse de réception des statuts de la société (BT-34) ; adresse électronique de facturation du client (BT-49). À compléter : réglages de la société (super administrateur) ; fiche du client.`;
const SIGNAL_BT34 = `${DEBUT_SIGNAL}adresse de réception des statuts de la société (BT-34). À compléter : réglages de la société (super administrateur).`;
// RI-1 : depuis FE-2d-3c (cadrage du 14-12-2026, section 3, point 2), le texte dit que l'émission sera refusée (refus toujours
// actif depuis #896).
const RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre ; l’émission sera refusée tant qu’il manque. À compléter : fiche du client.';
const DEBUT_RI1 = 'Mention obligatoire manquante';

type Client = { id: string; raisonSociale: string; siren: string | null };
type Piece = { id: string; statut: string; signalFactureElectronique?: string | null; lignes: { id: string; casTvaZeroId: string | null }[] };
type Societe = { siret: string | null; siren: string | null; tvaIntra: string | null; adresseReceptionStatuts: string | null; optionDebits: boolean | null; moyenPaiementAttendu: string | null };
type Mentions = { actif: boolean; publieeLe: string | null; penalites: string | null; escompte: string | null; indemniteForfaitaire: string | null };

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

// Client d'un type, sans adresse électronique de facturation ni TVA, avec son site de facturation (pays `codePays`) ; SIREN
// tiré au hasard pour un « B2B France » (un tirage déjà pris est retenté).
async function client(a: Api, typeClient: 'B2B_FRANCE' | 'B2B_UE', libelle: string, codePays: string): Promise<Client> {
  let cree: Client | null = null;
  for (let essai = 1; !cree; essai += 1) {
    const corps = { raisonSociale: `E2E FE-2d-3a ${libelle}`, typeClient, ...(typeClient === 'B2B_FRANCE' ? { siren: sirenAuHasard() } : {}) };
    const { status, body } = await a.creer<Client>('/clients', corps);
    if (status === 201) cree = body;
    else expect(status === 409 && essai < 5, `création du client : ${status} ${JSON.stringify(body)}`).toBeTruthy();
  }
  await a.envoyer('post', `/clients/${cree.id}/sites`, { nom: 'Facturation', adresse: '7 rue du Signal', codePostal: typeClient === 'B2B_UE' ? '10115' : '14000', ville: typeClient === 'B2B_UE' ? 'Berlin' : 'Caen', codePays, estSiteFacturation: true }, 201);
  return cree;
}
const brouillonHorsAffaire = (a: Api, clientId: string, motif: string, lignes: object[]) => a.envoyer<Piece>('post', '/factures', {
  clientId, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), lignes,
}, 201);

// Identité fiscale de la société complétée le temps du parcours, puis rendue telle qu'elle était, même en cas d'échec. Le
// SIREN est tiré du SIRET en place (fixtures.ts : SIRET posé sans SIREN), pour que ni le SIRET ni la TVA ne soient refusés.
async function avecSocieteFiscale(a: Api, parcours: (siren: string) => Promise<void>) {
  const avant = await a.lire<Societe>('/company');
  expect(avant.siret, 'SIRET de la société (fixtures.ts)').toMatch(/^\d{14}$/);
  const siren = avant.siret!.slice(0, 9);
  try {
    await a.envoyer('put', '/company', { siren, tvaIntra: `FR00${siren}`, optionDebits: false, moyenPaiementAttendu: null, adresseReceptionStatuts: '' });
    await parcours(siren);
  } finally {
    await a.envoyer('put', '/company', {
      siren: avant.siren ?? '', tvaIntra: avant.tvaIntra ?? '', optionDebits: avant.optionDebits, moyenPaiementAttendu: avant.moyenPaiementAttendu, adresseReceptionStatuts: avant.adresseReceptionStatuts ?? '',
    });
  }
}

// --- Écran des factures ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
// Les lignes d'un client portant un texte, cherchées de page en page (modèle : lieu-travaux-ql1.spec.ts).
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
async function ouvrirEnTete(ligne: Locator, libellePiece: string) {
  const bouton = ligne.getByRole('button', { name: `En-tête de ${libellePiece}`, exact: true });
  await expect(bouton).toHaveAttribute('aria-expanded', 'false');
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
  const panneau = ligne.page().getByRole('region', { name: 'En-tête de la facture', exact: true });
  await expect(panneau.getByRole('heading', { level: 2 })).toHaveText(`En-tête de ${libellePiece}`);
  return panneau;
}
const fermer = (panneau: Locator) => panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

// Le signal lu dans la liste et dans le panneau d'une même pièce : `attendu` (texte exact) ou aucun texte commençant par `debut`.
async function verifierSignal(page: Page, raisonSociale: string, attendu: string | null, debut: string) {
  await ouvrirFactures(page);
  const ligne = await ligneDe(page, raisonSociale, 'Brouillon');
  await expect(ligne).toHaveCount(1);
  if (attendu) await expect(sousOrigine(ligne).filter({ hasText: debut })).toHaveText(attendu);
  else await expect(ligne.getByText(debut)).toHaveCount(0);
  const panneau = await ouvrirEnTete(ligne, 'la facture');
  if (attendu) await expect(panneau.getByText(attendu, { exact: true })).toBeVisible();
  else await expect(panneau.getByText(debut)).toHaveCount(0);
  await fermer(panneau);
  return ligne;
}

test.describe('Signal des données manquantes pour la facture électronique sur le brouillon (lot FE-2d-3a)', () => {
  // Critère 5 : « Un brouillon « B2B France » sans adresse électronique de facturation du client (BT-49), ou une société sans
  // adresse de réception des statuts (BT-34), porte le signal qui nomme la donnée et qui la complète ; complété, le signal
  // disparaît. » Société complétée sauf BT-34, ligne avec une unité dont la correspondance existe, mentions publiées : le
  // brouillon d'un client « B2B France » sans BT-49 porte, sous l'origine et dans le panneau « En-tête de la facture », le
  // texte qui nomme BT-34 et BT-49 et leurs auteurs ; à 375 px, il reste lisible sans défilement horizontal. BT-49 saisi sur la
  // fiche : seul BT-34 reste ; BT-34 saisi dans les réglages : aucun signal, ni dans la liste ni dans le panneau. Lectures
  // écartées : un signal figé à la création du brouillon ; un texte recomposé par l'écran ; un signal restant sur un brouillon
  // complet ; un signal absent du panneau.
  test('brouillon « B2B France » : le signal nomme BT-34 et BT-49 et qui les complète, sous l’origine et dans « En-tête de la facture », lisible à 375 px ; complétées, il disparaît', async ({ connexion, request, session }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const mentions = (await a.lire<Mentions[]>('/mentions-legales')).find((v) => v.actif && v.publieeLe);
    expect(mentions && [mentions.penalites, mentions.escompte, mentions.indemniteForfaitaire].every((t) => t && t.trim()), 'mentions publiées avec pénalités, escompte et indemnité (fixtures.ts)').toBeTruthy();
    const unite = `E2E heure FE-2d-3a ${suffixe}`.slice(0, 40);
    const correspondance = await a.envoyer<{ id: string }>('post', '/correspondances-unites', { unite, uniteCode: 'HUR' }, 201);
    try {
      await avecSocieteFiscale(a, async (siren) => {
        const pro = await client(a, 'B2B_FRANCE', `B2B France ${suffixe}`, 'FR');
        await brouillonHorsAffaire(a, pro.id, `FE-2d-3a signal ${suffixe}`, [{ designation: `Maintenance ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20, unite }]);

        const page = await connexion('SA');
        const erreursPage: string[] = [];
        page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
        await verifierSignal(page, pro.raisonSociale, SIGNAL_BT34_BT49, DEBUT_SIGNAL);

        // À 375 px : le signal visible, sans défilement horizontal de la page.
        await page.setViewportSize({ width: 375, height: 800 });
        await ouvrirFactures(page);
        const ligneMobile = await ligneDe(page, pro.raisonSociale, 'Brouillon');
        const signalMobile = sousOrigine(ligneMobile).filter({ hasText: DEBUT_SIGNAL });
        await signalMobile.scrollIntoViewIfNeeded();
        await expect(signalMobile).toBeVisible();
        await expect(signalMobile).toHaveText(SIGNAL_BT34_BT49);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), 'aucun défilement horizontal').toBeLessThanOrEqual(375);
        await page.setViewportSize({ width: 1280, height: 800 });

        // BT-49 saisi sur la fiche du client (le SIREN seul) : seul BT-34 reste, avec le super administrateur.
        await a.envoyer('put', `/clients/${pro.id}`, { adresseFacturationElectronique: pro.siren });
        await verifierSignal(page, pro.raisonSociale, SIGNAL_BT34, DEBUT_SIGNAL);
        // BT-34 saisi dans les réglages de la société : aucun signal.
        await a.envoyer('put', '/company', { adresseReceptionStatuts: `${siren}_STATUTS` });
        await verifierSignal(page, pro.raisonSociale, null, DEBUT_SIGNAL);
        expect(erreursPage, 'aucune erreur de la page').toEqual([]);
      });
    } finally {
      await a.envoyer('delete', `/correspondances-unites/${correspondance.id}`, undefined, 204);
    }
  });

  // Critère 6 et R-B (section 7) : RI-1, « Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48) [...] »,
  // pour un client « B2B UE » dont une ligne porte une livraison intracommunautaire (cas K) sans numéro de TVA. La mention
  // s'affiche sous l'origine et dans le panneau, seule (le texte « B2B France » n'est pas donné à ce client, quels que soient les
  // réglages de la société) ; le numéro saisi sur la fiche, elle disparaît. Ce parcours ne dépend pas de l'état de la société.
  test('RI-1 : brouillon « B2B UE » avec une livraison intracommunautaire sans numéro de TVA du client, la mention s’affiche sous l’origine et dans « En-tête de la facture » ; le numéro saisi, elle disparaît', async ({ connexion, request, session }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const cas = await a.envoyer<{ id: string; updatedAt: string }>('post', '/cas-tva-zero', {
      libelle: `Livraison intracommunautaire E2E ${suffixe}`, tvaCategorie: 'K', tvaMotifCode: 'VATEX-EU-IC', tvaMotifTexte: 'Livraison intracommunautaire (parcours E2E)', tvaMention: 'Exonération de TVA, article 262 ter I du CGI (parcours E2E)',
    }, 201);
    let brouillon: Piece | null = null;
    try {
      const ue = await client(a, 'B2B_UE', `B2B UE ${suffixe}`, 'DE');
      brouillon = await brouillonHorsAffaire(a, ue.id, `FE-2d-3a RI-1 ${suffixe}`, [{ designation: `Fourniture livrée en Allemagne ${suffixe}`, nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 10, tauxTva: 0, casTvaZeroId: cas.id }]);
      const page = await connexion('SA');
      const erreursPage: string[] = [];
      page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
      const ligne = await verifierSignal(page, ue.raisonSociale, RI1, DEBUT_RI1);
      await expect(ligne.getByText(DEBUT_SIGNAL)).toHaveCount(0);
      await a.envoyer('put', `/clients/${ue.id}`, { tvaIntra: 'DE123456789' });
      await verifierSignal(page, ue.raisonSociale, null, DEBUT_RI1);
      expect(erreursPage, 'aucune erreur de la page').toEqual([]);
    } finally {
      // Remise en état : le cas retiré du brouillon, puis désactivé (modèle : lignes-tva-zero.spec.ts).
      if (brouillon) for (const l of brouillon.lignes) if (l.casTvaZeroId === cas.id) await a.envoyer('patch', `/factures/${brouillon.id}/lignes/${l.id}`, { casTvaZeroId: null });
      const actuel = (await a.lire<{ id: string; updatedAt: string; actif: boolean }[]>('/cas-tva-zero')).find((c) => c.id === cas.id);
      if (actuel?.actif) await a.envoyer('put', `/cas-tva-zero/${cas.id}`, { actif: false, expectedUpdatedAt: actuel.updatedAt });
    }
  });
});
