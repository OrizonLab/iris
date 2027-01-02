import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot CR-S2 : abandon d'un brouillon de facture d'échéance d'un contrat récurrent, depuis l'écran Factures. Décision appliquée,
// mot pour mot : réponse de Nelson du 13-12-2026 à QN-5, « QN-5: abandonn avec trace au journal » (option A : un brouillon
// d'échéance non numéroté peut être abandonné, avec une trace au journal), lue avec K-1b Q6 e B (motif journalisé, échéance
// libérée). Cadrage CR-S2 et corrections B1 à B6 de son contrôle : statut « ABANDONNEE » sans numéro, visible en lecture
// seule (C1 : libellé « Abandonnée », « Brouillon abandonné » à la place du numéro) ; motif de 3 à 500 caractères (comme les
// autres motifs) ; ni PDF, ni règlement, ni envoi (C5) ; la période redevient « À facturer » et se refacture ; textes de
// l'écran : choix par défaut C6, à confirmer.
//
// Parcours critique (factures et documents figés, droits, journal ; règle 2 de la méthode), dans Chromium. Données créées par
// l'API, libellés suffixés (base conservée, fichier autonome : aucune donnée d'un autre fichier, CONFIGURATION-ENVIRONNEMENT,
// « Parcours répartis en quatre parts »), dates passées de 2025 ; la date du brouillon est le jour de la société. Aucun état
// partagé de la base n'est changé : la création d'un brouillon n'exige ni l'option pour les débits ni une version des mentions
// légales (seule l'émission les exige), et ce parcours n'émet rien.
//  - Abonnement trimestriel à échoir, remise du contrat 3 % (donnée de test, saisie sur le contrat), une ligne de 1 × 100,00 €
//    HT par mois à 20 %, close au 31-12-2025 : le trimestre vaut 291,00 € HT (base 300,00 €, remise 9,00 €), TVA 58,20 €,
//    TTC 349,20 €. Le brouillon abandonné garde ces montants (figé comme une pièce émise, cadrage), et le nouveau brouillon de
//    la même période les retrouve.

// Textes de l'écran (client/src/components/AbandonBrouillonEcheance.tsx, DialogueMotif.tsx, pages/Factures.tsx,
// FacturesListe.tsx, lib/lignesEtTva.ts) et du serveur (server/src/domaines/factures/abandon.ts), mot pour mot.
const BOUTON = 'Abandonner le brouillon';
const AIDE = 'L’abandon est définitif : le brouillon reste visible, sans numéro, avec le statut « Abandonnée », et son échéance redevient à facturer. Le motif est écrit au journal de la facture.';
const MOTIF_INVALIDE = 'Le motif doit compter de 3 à 500 caractères, sans retour à la ligne ni caractère de contrôle.';
const SUCCES = 'Brouillon abandonné : son échéance redevient à facturer.';
const NUMERO_ABANDONNE = 'Brouillon abandonné';
const STATUT_ABANDONNEE = 'Abandonnée';
const PHRASE_ABANDONNEE = 'Brouillon abandonné : jamais émis, il n’a aucune donnée copiée et ne se modifie plus.';
const PHRASE_BROUILLON = 'Unité et cas de TVA à 0 % modifiables tant que la pièce est un brouillon ; ils sont copiés à l’émission.';
const REFUS_DEJA_ABANDONNE = 'Ce brouillon est déjà abandonné.';
const ACTION_ABANDON = 'ABANDON_BROUILLON';
const detailAbandon = (libelle: string, debut: string, fin: string, motif: string) => `Brouillon abandonné, contrat ${libelle}, échéance du ${debut} au ${fin} ; motif : ${motif}`;
const TITRE_ECHEANCIER = 'Échéancier de facturation (prévisionnel)';
const T1 = 'du 01-01-2025 au 31-03-2025';
const T2 = 'du 01-04-2025 au 30-06-2025';
const TITRE_DIALOGUE_T1 = `${BOUTON} (période ${T1})`;
// Boutons d'une pièce numérotée ou d'un brouillon actif, absents d'un brouillon abandonné (FacturesListe.tsx, estNumerotee ;
// cadrage C5). « Voir l’origine », l'en-tête, les lignes et l'identité restent, en lecture.
const BOUTONS_ABSENTS = ['PDF', 'Émettre', 'Émission impossible', 'Règlements', 'Envoyer', BOUTON, 'Mentions de l’échéance', 'Créer un avoir partiel', 'Annuler la facture'];

type Client = { id: string; raisonSociale: string };
type Compte = { id: string; name: string };
type Contrat = { id: string; libelle: string; lignes: { id: string }[] };
type Facture = { id: string; numero: string | null; statut: string; type: string; origine: string; totalHt: number; totalTva: number; totalTtc: number; contratRecurrentId?: string | null; echeanceDebut?: string | null };
type EntreeJournal = { action: string; detail: string | null; acteurId: string | null };

// --- Appels à l'API (accès de secours, ou jeton d'un compte), comme contrats-recurrents-facture-echeance.spec.ts ---
type Api = {
  lire: <T>(path: string) => Promise<T>;
  envoyer: <T>(methode: 'post' | 'put' | 'patch', path: string, data?: object, attendu?: number) => Promise<T>;
};
function outilsApi(request: APIRequestContext, token: string): Api {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    lire: async <T>(path: string) => {
      const reponse = await request.get(`${api}${path}`, { headers });
      expect(reponse.ok(), `GET ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      return reponse.json() as Promise<T>;
    },
    envoyer: async <T>(methode: 'post' | 'put' | 'patch', path: string, data?: object, attendu?: number) => {
      const reponse = await request[methode](`${api}${path}`, { headers, data });
      if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      else expect(reponse.status(), `${methode.toUpperCase()} ${path} : ${await reponse.text()}`).toBe(attendu);
      return reponse.json() as Promise<T>;
    },
  };
}
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

async function abonnementTrimestriel(a: Api, client: Client, suffixe: string): Promise<Contrat> {
  const contrat = await a.envoyer<Contrat>('post', '/contrats-recurrents', {
    clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement trimestriel CRS2 ${suffixe}`, dateDebut: '01-01-2025',
    periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: '3', preavisMois: 1, regimeConsommateur: false,
    lignes: [{ designation: `Télésurveillance CRS2 ${suffixe}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025' }],
  });
  await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin de l’abonnement du parcours' });
  return contrat;
}
async function brouillonParApi(a: Api, contratId: string, debut: string) {
  const apercu = await a.lire<{ totalHt: number }>(`/contrats-recurrents/${contratId}/echeances/${debut}/apercu-facture`);
  return a.envoyer<Facture>('post', `/contrats-recurrents/${contratId}/echeances/${debut}/facture`, { dateEmission: dateDuJour(), dateEcheance: dateDuJour(), totalHtAttendu: apercu.totalHt }, 201);
}
const facturesDuContrat = async (a: Api, contratId: string) => (await a.lire<Facture[]>('/factures')).filter((f) => f.contratRecurrentId === contratId);
const etatDuContrat = async (a: Api, contratId: string) => (await facturesDuContrat(a, contratId))
  .map((f) => [f.statut, f.numero, f.echeanceDebut?.slice(0, 10), f.totalHt, f.totalTva, f.totalTtc])
  .sort((x, y) => String(x[0]).localeCompare(String(y[0])));
const journal = (a: Api, factureId: string) => a.lire<EntreeJournal[]>(`/factures/${factureId}/journal`);
const creerCompte = (a: Api, suffixe: string, cle: string, role: string) =>
  a.envoyer<Compte>('post', '/users', { email: `crs2.${cle}.${suffixe}@iris.test`, name: `CRS2 ${cle} ${suffixe}`, role });

// --- Fiche du contrat ---
const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: TITRE_ECHEANCIER, exact: true }) });
const rangEcheance = (page: Page, periode: string) => sectionEcheancier(page).locator('tbody tr').filter({ hasText: periode });
const celluleMontant = (rang: Locator) => rang.locator('td').nth(3);
const statutEcheance = (rang: Locator) => rang.locator('td').nth(4).locator('span').first();
const panneauApercu = (page: Page) => page.getByRole('region', { name: 'Préparation de la facture de l’échéance' });
async function ouvrirFiche(page: Page, contratId: string) {
  const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/echeancier`);
  await page.goto(`/contrats-recurrents/${contratId}`, { waitUntil: 'networkidle' });
  expect((await lecture).status()).toBe(200);
  await expect(sectionEcheancier(page)).toBeVisible();
}

// --- Écran Factures ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
}
// Lignes d'un client qui portent un texte (sauf un autre), page après page, depuis la première.
async function ligneDe(page: Page, raisonSociale: string, texte: string | RegExp, sauf?: string): Promise<Locator> {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  while (await page.getByRole('button', { name: 'Page précédente' }).isEnabled()) {
    await page.getByRole('button', { name: 'Page précédente' }).click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  let ligne = page.locator('tbody tr', { hasText: raisonSociale }).filter({ hasText: texte });
  if (sauf) ligne = ligne.filter({ hasNotText: sauf });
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
// Textes de toutes les lignes du client, page après page.
async function lignesDuClient(page: Page, raisonSociale: string) {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  while (await page.getByRole('button', { name: 'Page précédente' }).isEnabled()) {
    await page.getByRole('button', { name: 'Page précédente' }).click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  const textes: string[] = [];
  for (;;) {
    textes.push(...await page.locator('tbody tr', { hasText: raisonSociale }).allInnerTexts());
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    if (!await suivante.isEnabled()) return textes;
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
}
const celluleNumero = (ligne: Locator) => ligne.locator('td').nth(0);
const celluleOrigine = (ligne: Locator) => ligne.locator('td').nth(3);
const celluleTtc = (ligne: Locator) => ligne.locator('td').nth(4);
const celluleStatut = (ligne: Locator) => ligne.locator('td').nth(6);
const dialogue = (page: Page, titre: string) => page.getByRole('dialog', { name: titre, exact: true });
const champMotif = (boite: Locator) => boite.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true });
// Demandes d'abandon envoyées par la page (aucune ne doit partir sur un motif refusé par l'écran).
function suivreAbandons(page: Page) {
  const demandes: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /^\/api\/factures\/[^/]+\/abandon$/.test(new URL(r.url()).pathname)) demandes.push(r.postData() ?? ''); });
  return demandes;
}
const reponseAbandon = (page: Page, factureId: string) => page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${factureId}/abandon` && r.request().method() === 'POST');
// Ligne d'un brouillon abandonné : « Brouillon abandonné » à la place du numéro, statut « Abandonnée », montants inchangés, aucun
// des boutons d'une pièce numérotée ou d'un brouillon actif.
async function verifierLigneAbandonnee(ligne: Locator, periode: string) {
  await expect(ligne).toHaveCount(1);
  await expect(celluleNumero(ligne)).toHaveText(`Facture${NUMERO_ABANDONNE}`);
  await expect(celluleStatut(ligne)).toHaveText(STATUT_ABANDONNEE);
  // TTC du brouillon, inchangé (et non 0,00 € : l'abandon n'est pas un avoir ; ni 360,00 € : la remise reste copiée).
  await expect(celluleTtc(ligne)).toHaveText(/^349,20\s€$/);
  // Sous l'origine : la période couverte seule ; ni la catégorie d'opération proposée ni les signaux d'un brouillon actif.
  await expect(celluleOrigine(ligne).locator('span')).toHaveText([`Période couverte : ${periode}`]);
  for (const nom of BOUTONS_ABSENTS) await expect(ligne.getByRole('button', { name: nom, exact: true }), nom).toHaveCount(0);
  await expect(ligne.getByRole('button', { name: new RegExp(`^${BOUTON}`) })).toHaveCount(0);
  await expect(ligne.getByRole('button', { name: 'Voir l’origine', exact: true })).toBeVisible();
}

test.describe('contrats récurrents : abandon d’un brouillon de facture d’échéance depuis Factures (CR-S2)', () => {
  test.slow();

  // Critères observables du cadrage CR-S2 (1 à 4) : abandon par l'administration avec motif, écran Factures ; échéance libérée,
  // période « À facturer » ; nouveau brouillon de la même période. Lectures écartées :
  //  - un motif trop court envoyé quand même (le serveur le refuserait, mais l'écran ne doit rien envoyer : DialogueMotif) ;
  //    « Fermer » sans envoi ;
  //  - un brouillon abandonné supprimé de la liste (QN-5 A : « trace » ; cadrage : visible en lecture seule), ou affiché
  //    « Brouillon » / « Annulée » (statut voisin d'une facture émise annulée par un avoir) ;
  //  - un brouillon abandonné qui garderait le PDF, l'émission, les règlements, l'envoi ou les mentions (C5) ;
  //  - une période restée « Brouillon », figée par la facture abandonnée, ou passée « Annulée, à refacturer » (N14 : elle
  //    n'avait jamais été facturée) ; un nouveau brouillon refusé « déjà facturée » ;
  //  - un abandon d'une autre pièce que celle choisie : depuis le lot V1 de #352 (réponse de Nelson du 02-01-2027 à la carte A,
  //    « Oui, tout brouillon, motif au journal »), le témoin hors affaire du même client offre aussi l'abandon, sous son
  //    libellé sans période, et reste un brouillon actif après l'abandon du brouillon d'échéance.
  test('l’administration abandonne depuis Factures le brouillon créé par erreur : motif obligatoire, « Abandonnée » sans numéro ni PDF, montants inchangés, motif au journal ; la période redevient « À facturer » et un nouveau brouillon s’y crée', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const moi = await a.lire<{ id: string }>('/me');
    const suffixe = suffixeUnique();
    const client = await creerClient(`abandon CRS2 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    const brouillon = await brouillonParApi(a, contrat.id, '2025-01-01');
    expect([brouillon.statut, brouillon.numero, brouillon.totalHt, brouillon.totalTva, brouillon.totalTtc]).toEqual(['BROUILLON', null, 291, 58.2, 349.2]);
    // Témoin : un brouillon hors affaire du même client (depuis le lot V1 de #352, il offre aussi l'abandon, sans période).
    const temoin = await a.envoyer<Facture>('post', '/factures', {
      clientId: client.id, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), origine: 'HORS_AFFAIRE', motifHorsAffaire: `Témoin hors affaire CRS2 ${suffixe}`,
      lignes: [{ designation: `Prestation témoin CRS2 ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 50, tauxTva: 20 }],
    }, 201);
    expect(temoin.statut).toBe('BROUILLON');

    const page = await connexion('SA');
    const demandes = suivreAbandons(page);
    await ouvrirFiche(page, contrat.id);
    await expect(statutEcheance(rangEcheance(page, T1))).toHaveText('Brouillon');
    await expect(celluleMontant(rangEcheance(page, T1)).locator('span')).toHaveText('figé par la facture');

    await ouvrirFactures(page);
    const ligneTemoin = await ligneDe(page, client.raisonSociale, `Témoin hors affaire CRS2 ${suffixe}`);
    await expect(ligneTemoin.getByRole('button', { name: 'Émettre', exact: true })).toBeVisible();
    await expect(ligneTemoin.getByRole('button', { name: BOUTON, exact: true })).toBeVisible();
    const ligne = await ligneDe(page, client.raisonSociale, `Période couverte : ${T1}`);
    await expect(ligne).toHaveCount(1);
    await expect(celluleNumero(ligne)).toHaveText('FactureBrouillon');
    const bouton = ligne.getByRole('button', { name: TITRE_DIALOGUE_T1, exact: true });
    await expect(bouton).toHaveText(BOUTON);

    // « Fermer » : rien n'est envoyé, le brouillon reste actif.
    await bouton.click();
    const boite = dialogue(page, TITRE_DIALOGUE_T1);
    await expect(boite).toBeVisible();
    await expect(boite.getByText(AIDE, { exact: true })).toBeVisible();
    await expect(champMotif(boite)).toBeFocused();
    await boite.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(boite).toHaveCount(0);
    expect(demandes).toEqual([]);
    await expect(celluleNumero(ligne)).toHaveText('FactureBrouillon');

    // Motif trop court, blancs compris (« ab » une fois les blancs retirés) : refusé par l'écran, sans requête.
    await bouton.click();
    await champMotif(boite).fill('   ab   ');
    await boite.getByRole('button', { name: 'Confirmer l’abandon', exact: true }).click();
    await expect(boite.getByRole('alert')).toHaveText(MOTIF_INVALIDE);
    await expect(boite).toBeVisible();
    expect(demandes).toEqual([]);
    expect(await etatDuContrat(a, contrat.id)).toEqual([['BROUILLON', null, '2025-01-01', 291, 58.2, 349.2]]);

    // Motif valide : envoyé sans ses blancs, 200, message de succès, liste relue.
    const motif = `Brouillon créé par erreur, parcours CRS2 ${suffixe}`;
    await champMotif(boite).fill(`  ${motif}  `);
    const abandon = reponseAbandon(page, brouillon.id);
    await boite.getByRole('button', { name: 'Confirmer l’abandon', exact: true }).click();
    const reponse = await abandon;
    expect(reponse.status(), await reponse.text()).toBe(200);
    expect(reponse.request().postDataJSON()).toEqual({ motif });
    expect(demandes).toHaveLength(1);
    await expect(boite).toHaveCount(0);
    await expect(page.getByText(SUCCES, { exact: true })).toBeVisible();

    const ligneAbandonnee = await ligneDe(page, client.raisonSociale, NUMERO_ABANDONNE);
    await verifierLigneAbandonnee(ligneAbandonnee, T1);
    // Le témoin hors affaire est intact.
    await expect(celluleNumero(ligneTemoin)).toHaveText('FactureBrouillon');

    // Lignes et TVA d'une pièce abandonnée : sa propre phrase, aucune saisie (N8 du contrôle du cadrage).
    await ligneAbandonnee.getByRole('button', { name: 'Lignes et TVA de la facture', exact: true }).click();
    const panneauLignes = page.getByRole('region', { name: 'Lignes et TVA', exact: true });
    await expect(panneauLignes.getByText(PHRASE_ABANDONNEE, { exact: true })).toBeVisible();
    await expect(panneauLignes.getByText(PHRASE_BROUILLON, { exact: true })).toHaveCount(0);
    await expect(panneauLignes.getByRole('textbox')).toHaveCount(0);
    await expect(panneauLignes.getByRole('combobox')).toHaveCount(0);

    // En base, par l'API : statut abandonné, sans numéro, montants inchangés ; une seule entrée d'abandon, au nom de
    // l'administration, avec le contrat, la période de l'échéancier en JJ-MM-AAAA et le motif sans ses blancs.
    expect(await etatDuContrat(a, contrat.id)).toEqual([['ABANDONNEE', null, '2025-01-01', 291, 58.2, 349.2]]);
    const entrees = await journal(a, brouillon.id);
    expect(entrees.map((e) => e.action)).toEqual(['CREATION_BROUILLON', ACTION_ABANDON]);
    expect(entrees.at(-1)).toMatchObject({ action: ACTION_ABANDON, detail: detailAbandon(contrat.libelle, '01-01-2025', '31-03-2025', motif), acteurId: moi.id });

    // La fiche du contrat : la période redevient « À facturer », sans facture ni montant figé, et se prépare.
    await ouvrirFiche(page, contrat.id);
    const rangT1 = rangEcheance(page, T1);
    await expect(statutEcheance(rangT1)).toHaveText('À facturer');
    await expect(celluleMontant(rangT1).locator('span')).toHaveCount(0);
    await expect(rangT1.getByRole('link', { name: 'Ouvrir Factures' })).toHaveCount(0);
    await expect(statutEcheance(rangEcheance(page, T2))).toHaveText('À facturer');
    const lectureApercu = page.waitForResponse((r) => /\/apercu-facture$/.test(new URL(r.url()).pathname));
    await rangT1.getByRole('button', { name: 'Préparer la facture', exact: true }).click();
    expect((await lectureApercu).status()).toBe(200);
    const panneau = panneauApercu(page);
    await expect(panneau.getByRole('alert', { name: 'Refus de la création' })).toHaveCount(0);
    expect(await panneau.locator('[aria-label="Totaux de la facture de l’échéance"] p').allTextContents())
      .toEqual(['Total HT : 291,00 €', 'TVA 20 % sur 291,00 € : 58,20 €', 'TVA totale : 58,20 €', 'Total TTC : 349,20 €']);
    const creation = page.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
    await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
    const reponseCreation = await creation;
    expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
    const nouveau = await reponseCreation.json() as Facture;
    expect(nouveau.id).not.toBe(brouillon.id);
    await expect(statutEcheance(rangT1)).toHaveText('Brouillon');
    expect(await etatDuContrat(a, contrat.id)).toEqual([
      ['ABANDONNEE', null, '2025-01-01', 291, 58.2, 349.2],
      ['BROUILLON', null, '2025-01-01', 291, 58.2, 349.2],
    ]);

    // Factures : le brouillon abandonné reste à côté du nouveau, qui offre à son tour l'abandon.
    await ouvrirFactures(page);
    const textes = await lignesDuClient(page, client.raisonSociale);
    expect(textes, JSON.stringify(textes)).toHaveLength(3);
    await verifierLigneAbandonnee(await ligneDe(page, client.raisonSociale, NUMERO_ABANDONNE), T1);
    const ligneNouvelle = await ligneDe(page, client.raisonSociale, `Période couverte : ${T1}`, NUMERO_ABANDONNE);
    await expect(ligneNouvelle).toHaveCount(1);
    await expect(celluleNumero(ligneNouvelle)).toHaveText('FactureBrouillon');
    await expect(ligneNouvelle.getByRole('button', { name: TITRE_DIALOGUE_T1, exact: true })).toBeVisible();
    await expect(ligneNouvelle.getByRole('button', { name: 'Émettre', exact: true })).toBeVisible();
    expect(demandes).toHaveLength(1);
  });

  // Cadrage CR-S2, B4 (ordre des refus : déjà abandonné 409) et DialogueMotif (un refus du serveur s'affiche dans le dialogue,
  // qui reste ouvert avec la saisie). Le brouillon est abandonné par l'API pendant que la liste est ouverte (autre poste).
  // Lectures écartées : un second abandon admis (deux entrées au journal) ; un message générique (« Abandon du brouillon
  // impossible. ») à la place de celui du serveur ; un dialogue fermé, ou un succès affiché, sur un refus.
  test('un brouillon abandonné entre-temps par un autre poste : le refus du serveur s’affiche dans le dialogue, qui garde le motif ; aucune seconde entrée au journal', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`abandon concurrent CRS2 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    const brouillon = await brouillonParApi(a, contrat.id, '2025-01-01');

    const page = await connexion('SA');
    await ouvrirFactures(page);
    const ligne = await ligneDe(page, client.raisonSociale, `Période couverte : ${T1}`);
    await ligne.getByRole('button', { name: TITRE_DIALOGUE_T1, exact: true }).click();
    const boite = dialogue(page, TITRE_DIALOGUE_T1);
    await expect(boite).toBeVisible();

    const motifAutrePoste = `Abandon par un autre poste CRS2 ${suffixe}`;
    await a.envoyer('post', `/factures/${brouillon.id}/abandon`, { motif: motifAutrePoste });

    const motif = `Second abandon refusé CRS2 ${suffixe}`;
    await champMotif(boite).fill(motif);
    const abandon = reponseAbandon(page, brouillon.id);
    await boite.getByRole('button', { name: 'Confirmer l’abandon', exact: true }).click();
    const reponse = await abandon;
    expect(reponse.status(), await reponse.text()).toBe(409);
    await expect(boite.getByRole('alert')).toHaveText(REFUS_DEJA_ABANDONNE);
    await expect(boite).toBeVisible();
    await expect(champMotif(boite)).toHaveValue(motif);
    await expect(page.getByText(SUCCES, { exact: true })).toHaveCount(0);

    const entrees = await journal(a, brouillon.id);
    expect(entrees.map((e) => e.action)).toEqual(['CREATION_BROUILLON', ACTION_ABANDON]);
    expect(entrees.at(-1)?.detail).toBe(detailAbandon(contrat.libelle, '01-01-2025', '31-03-2025', motifAutrePoste));

    await boite.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(boite).toHaveCount(0);
    await ouvrirFactures(page);
    await verifierLigneAbandonnee(await ligneDe(page, client.raisonSociale, NUMERO_ABANDONNE), T1);
  });

  // Cadrage CR-S2, droits : la route suit la création du brouillon (requireGestionContratsRecurrents et requireGestionFactures,
  // périmètre du poste, pieceVisible). L'assistante technique abandonne le brouillon de son poste ; celui de l'administration
  // n'est pas dans sa liste (hors périmètre : 404 côté serveur, éprouvé par contrats-recurrents-abandon-brouillon.test.mjs).
  // Lectures écartées : un abandon réservé à l'administration ; un journal au nom de l'administration ou sans acteur ; un
  // brouillon de l'administration offert à l'abandon par l'assistante.
  test('l’assistante technique abandonne depuis Factures le brouillon de son poste ; le journal porte son nom ; le brouillon de l’administration n’est pas dans sa liste', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`abandon assistante CRS2 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    const assistante = await creerCompte(a, suffixe, 'at', 'ASSISTANTE_TECHNIQUE');
    const brouillonAdministration = await brouillonParApi(a, contrat.id, '2025-01-01');
    const brouillonAssistante = await brouillonParApi(outilsApi(request, jetonPour(assistante.id)), contrat.id, '2025-04-01');

    const page = await connexion(assistante);
    const demandes = suivreAbandons(page);
    await ouvrirFactures(page);
    const textes = await lignesDuClient(page, client.raisonSociale);
    expect(textes, JSON.stringify(textes)).toHaveLength(1);
    expect(textes[0]).toContain(`Période couverte : ${T2}`);
    const ligne = await ligneDe(page, client.raisonSociale, `Période couverte : ${T2}`);
    const titre = `${BOUTON} (période ${T2})`;
    await ligne.getByRole('button', { name: titre, exact: true }).click();
    const boite = dialogue(page, titre);
    const motif = `Brouillon de l’assistante créé par erreur CRS2 ${suffixe}`;
    await champMotif(boite).fill(motif);
    const abandon = reponseAbandon(page, brouillonAssistante.id);
    await boite.getByRole('button', { name: 'Confirmer l’abandon', exact: true }).click();
    const reponse = await abandon;
    expect(reponse.status(), await reponse.text()).toBe(200);
    await expect(page.getByText(SUCCES, { exact: true })).toBeVisible();
    await verifierLigneAbandonnee(await ligneDe(page, client.raisonSociale, NUMERO_ABANDONNE), T2);
    expect(demandes).toHaveLength(1);

    const entrees = await journal(a, brouillonAssistante.id);
    expect(entrees.at(-1)).toMatchObject({ action: ACTION_ABANDON, detail: detailAbandon(contrat.libelle, '01-04-2025', '30-06-2025', motif), acteurId: assistante.id });
    // Le brouillon de l'administration est intact ; la période de l'assistante redevient « À facturer », celle de
    // l'administration reste « Brouillon ».
    expect(await etatDuContrat(a, contrat.id)).toEqual([
      ['ABANDONNEE', null, '2025-04-01', 291, 58.2, 349.2],
      ['BROUILLON', null, '2025-01-01', 291, 58.2, 349.2],
    ]);
    expect((await journal(a, brouillonAdministration.id)).map((e) => e.action)).toEqual(['CREATION_BROUILLON']);
    await ouvrirFiche(page, contrat.id);
    await expect(statutEcheance(rangEcheance(page, T1))).toHaveText('Brouillon');
    await expect(statutEcheance(rangEcheance(page, T2))).toHaveText('À facturer');
  });
});
