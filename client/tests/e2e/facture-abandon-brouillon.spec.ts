import { randomInt, randomUUID } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, choisirClient, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot V1 de #352 : abandon de tout brouillon de facture, de toute origine, depuis l'écran Factures. Décision appliquée, mot
// pour mot : réponse de Nelson du 02-01-2027 à la carte A, « Oui, tout brouillon, motif au journal ». Cadrage du lot (#352) :
// le brouillon abandonné reste visible, sans numéro, avec le statut « Abandonnée », et ne compte plus comme facture de son
// origine ; la facture au temps passé de la même intervention se refait donc (index Facture_temps_passe_unique et filtre
// FACTURE_VIVANTE élargis). L'aide du dialogue rappelle que l'abandon ne dispense pas de facturer la prestation réalisée (avis
// de l'expert-comptable sur #352, § 5). Textes du client (components/AbandonBrouillonFacture.tsx, pages/Factures.tsx,
// components/FacturesListe.tsx) et du serveur (domaines/factures/tempsPasse.ts, abandon.ts), mot pour mot ; textes : choix par
// défaut, à confirmer.
//
// Parcours dans Chromium, libellés français, dates JJ-MM-AAAA, montants au format français. Chaque test crée son client, son
// devis, son intervention et ses brouillons, sans dépendre d'un autre fichier (parcours répartis en quatre parts) ; le pas et
// le minimum du temps passé sont rétablis en fin de test.
const BOUTON = 'Abandonner le brouillon';
const TITRE_DIALOGUE = 'Abandonner le brouillon';
const AIDE = 'L’abandon est définitif : le brouillon reste visible, sans numéro, avec le statut « Abandonnée », et ne compte plus comme facture de son origine. Il ne dispense pas de facturer la prestation réalisée : créez ensuite la facture juste. Le motif est écrit au journal de la facture.';
const SUCCES = 'Brouillon abandonné : créez la facture juste si la prestation reste due.';
const MOTIF_INVALIDE = 'Le motif doit compter de 3 à 500 caractères, sans retour à la ligne ni caractère de contrôle.';
const NUMERO_ABANDONNE = 'Brouillon abandonné';
const STATUT_ABANDONNEE = 'Abandonnée';
// Refus de l'aperçu tant que le brouillon vit (compte d'administration : le refus nomme la pièce, ici « brouillon ») ; depuis
// le lot, il renvoie à l'abandon (état d'avant : « (un brouillon s’émet d’abord) »).
const REFUS_UNIQUE = 'a déjà une facture (brouillon) : la facture au temps passé est unique. Pour la refaire, annulez d’abord la facture émise par son avoir total (un brouillon s’émet ou s’abandonne d’abord)';
const detailAbandon = (reference: string, motif: string) => `Brouillon abandonné, intervention ${reference}, au temps passé ; motif : ${motif}`;
// Boutons d'un brouillon actif ou d'une pièce numérotée, absents d'un brouillon abandonné (FacturesListe.tsx).
const BOUTONS_ABSENTS = ['PDF', 'Émettre', 'Émission impossible', 'Règlements', 'Envoyer', BOUTON, 'Créer un avoir partiel', 'Annuler la facture'];

type Facture = { id: string; numero: string | null; statut: string; type: string; origine: string; tempsPasse: boolean; interventionId: string | null; totalHt: number; totalTva: number; totalTtc: number };
type EntreeJournal = { action: string; detail: string | null; acteurId: string | null };
type Api = {
  lire: <T>(path: string) => Promise<T>;
  envoyer: <T>(methode: 'post' | 'put' | 'patch', path: string, data?: object, jeton?: string) => Promise<T>;
};

function outilsApi(request: APIRequestContext, token: string): Api {
  return {
    lire: async <T>(path: string) => {
      const reponse = await request.get(`${api}${path}`, { headers: { Authorization: `Bearer ${token}` } });
      expect(reponse.ok(), `GET ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      return reponse.json() as Promise<T>;
    },
    envoyer: async <T>(methode: 'post' | 'put' | 'patch', path: string, data?: object, jeton = token) => {
      const reponse = await request[methode](`${api}${path}`, { headers: { Authorization: `Bearer ${jeton}` }, data });
      expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      return reponse.json() as Promise<T>;
    },
  };
}
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

// Devis au temps passé (45,50 € HT de l'heure, minimum d'une heure, pas de 15 minutes, figés à la signature) avec une
// fourniture de 10 € HT, signé et converti en intervention ; le technicien y déclare ses heures (même procédé que
// facture-temps-passe.spec.ts).
async function interventionTempsPasse(a: Api, client: { id: string }, suffixe: string) {
  const technicien = await a.envoyer<{ id: string }>('post', '/users', { email: `abandon-tp.${suffixe}@iris.test`, name: `Technicien abandon ${suffixe}`, role: 'TECHNICIEN' });
  const fiche = await a.envoyer<{ id: string }>('post', '/intervenants', { nom: `Fiche abandon ${suffixe}`, role: 'Technicien', tauxHoraireCharge: 40 });
  await a.envoyer('put', `/intervenants/${fiche.id}/compte`, { userId: technicien.id });
  const mainOeuvre = await a.envoyer<{ id: string }>('post', '/catalogue/prestations', {
    estMainOeuvre: true, reference: `E2E-ABTP-${suffixe}`, nom: `Électricien abandon ${suffixe}`, tauxTva: '20',
    prixVenteHt: '45.50', prixJourHorsContratHt: '320', prixHeureSousContratHt: '40', prixJourSousContratHt: '280', heuresParJour: '7',
  });
  const devis = await a.envoyer<{ id: string }>('post', '/devis', { clientId: client.id, objet: `Dépannage abandon ${suffixe}`, auTempsPasse: true, lignes: [
    { tempsPasse: true, designation: 'Main d’œuvre au temps passé', quantite: 1, tarifTempsPasse: 'HORS_CONTRAT', catalogueFamille: 'prestations', catalogueId: mainOeuvre.id },
    { designation: 'Fourniture', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 },
  ] });
  await a.envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
  const intervention = await a.envoyer<{ id: string; reference: string }>('post', `/devis/${devis.id}/convertir`, { cible: 'INTERVENTION' });
  const jour = dateDuJour();
  const saisir = (heures: number) => a.envoyer('post', `/interventions/${intervention.id}/couts/heures`, { date: jour, nbrHeures: heures }, jetonPour(technicien.id));
  await a.envoyer('put', `/interventions/${intervention.id}/planning`, { dateDebut: jour.split('-').reverse().join('-'), creneau: 'HEURES', heureDebut: '08:30', heureFin: '09:30', intervenantIds: [fiche.id] });
  await saisir(0.75);
  await a.envoyer('patch', `/interventions/${intervention.id}/statut`, { statut: 'EN_COURS' });
  await a.envoyer('post', `/interventions/${intervention.id}/rapports`, { contenu: 'Dépannage fait.', cleEnvoi: randomUUID() });
  await a.envoyer('patch', `/interventions/${intervention.id}/statut`, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' });
  return { intervention, saisir };
}

// --- Écran Factures ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
}
// Lignes d'un client qui portent un texte, page après page depuis la première (liste triée par date d'émission décroissante).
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
const celluleNumero = (ligne: Locator) => ligne.locator('td').nth(0);
const celluleOrigine = (ligne: Locator) => ligne.locator('td').nth(3);
const celluleTtc = (ligne: Locator) => ligne.locator('td').nth(4);
const celluleStatut = (ligne: Locator) => ligne.locator('td').nth(6);
const dialogue = (page: Page) => page.getByRole('dialog', { name: TITRE_DIALOGUE, exact: true });
const champMotif = (boite: Locator) => boite.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true });
const reponseAbandon = (page: Page, factureId: string) => page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${factureId}/abandon` && r.request().method() === 'POST');
function suivreAbandons(page: Page) {
  const demandes: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /^\/api\/factures\/[^/]+\/abandon$/.test(new URL(r.url()).pathname)) demandes.push(r.postData() ?? ''); });
  return demandes;
}
async function ouvrirNouvelleFacture(page: Page, client: { id: string; raisonSociale: string }, interventionId: string) {
  await page.getByRole('button', { name: /Nouvelle facture/ }).click();
  await choisirClient(page, client);
  await page.locator('select[name="origine"]').selectOption('INTERVENTION');
  await page.getByRole('combobox', { name: 'Intervention facturée' }).selectOption(interventionId);
  return page.getByRole('region', { name: 'Facture au temps passé' });
}

test.describe('factures : abandon d’un brouillon de toute origine depuis l’écran Factures (lot V1 de #352)', () => {
  test.slow();

  // Critères observables du cadrage (lot V1 de #352) : l'administration abandonne depuis Factures le brouillon au temps passé
  // créé avant une saisie d'heures oubliée, avec un motif ; le brouillon reste visible, « Abandonnée », sans numéro, à son
  // montant ; la facture au temps passé de la même intervention se refait et reprend les heures à jour. Lectures écartées :
  //  - un bouton d'abandon réservé aux brouillons d'échéance (état d'avant le lot) ;
  //  - un motif trop court envoyé (l'écran ne doit rien envoyer) ;
  //  - un brouillon abandonné supprimé de la liste, affiché « Brouillon » ou « Annulée », ou qui garderait l'émission, le PDF,
  //    l'avoir ou un second bouton d'abandon ;
  //  - un brouillon abandonné qui suivrait les heures (93,90 € au lieu de 66,60 € : il reste figé à sa création) ;
  //  - une facture au temps passé toujours refusée après l'abandon (le brouillon compterait encore : index ou FACTURE_VIVANTE
  //    non élargis), ou refaite sur les heures d'avant (66,60 € au lieu de 93,90 €) ;
  //  - un journal sans motif, sans origine, ou au nom d'un autre compte.
  test('l’administration abandonne le brouillon au temps passé créé trop tôt, puis refait la facture de la même intervention sur les heures à jour', async ({ session, request, creerClient, connexion }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const moi = await a.lire<{ id: string }>('/me');
    const avant = await a.lire<{ pasTempsPasseMinutes: number | null; tempsMinimumMinutes: number }>('/parametres');
    await a.envoyer('put', '/parametres', { pasTempsPasseMinutes: 15, tempsMinimumMinutes: 60 });
    try {
      const suffixe = suffixeUnique();
      const client = await creerClient(`abandon temps passé ${suffixe}`);
      const { intervention, saisir } = await interventionTempsPasse(a, client, suffixe);
      // Brouillon au temps passé créé sur 0,75 h (minimum d'une heure) : 45,50 + 10,00 = 55,50 € HT, TVA 11,10 €, 66,60 € TTC.
      const apercu = await a.lire<{ totalHt: number }>(`/interventions/${intervention.id}/facture-temps-passe`);
      expect(apercu.totalHt).toBe(55.5);
      const trop = await a.envoyer<Facture>('post', `/interventions/${intervention.id}/facture-temps-passe`, { dateEmission: dateDuJour(), dateEcheance: dateDuJour(), totalHtAttendu: 55.5 });
      expect([trop.statut, trop.numero, trop.tempsPasse, trop.totalHt, trop.totalTva, trop.totalTtc]).toEqual(['BROUILLON', null, true, 55.5, 11.1, 66.6]);
      // Heures oubliées, saisies après le brouillon : 1,5 h en tout.
      await saisir(0.75);

      const page = await connexion('SA');
      const demandes = suivreAbandons(page);
      await ouvrirFactures(page);

      // Tant que le brouillon vit, l'aperçu d'une nouvelle facture au temps passé est refusé, avec le renvoi à l'abandon.
      const refus = await ouvrirNouvelleFacture(page, client, intervention.id);
      await expect(refus.getByRole('alert')).toContainText(REFUS_UNIQUE);
      await expect(page.getByRole('button', { name: 'Créer le brouillon au temps passé' })).toBeDisabled();
      await page.locator('form').getByRole('button', { name: 'Annuler', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Facture au temps passé' })).toHaveCount(0);

      // Le brouillon au temps passé offre l'abandon, sans période (ce n'est pas une échéance).
      const ligne = await ligneDe(page, client.raisonSociale, 'Au temps passé');
      await expect(ligne).toHaveCount(1);
      await expect(celluleNumero(ligne)).toHaveText('FactureBrouillon');
      await expect(celluleTtc(ligne)).toHaveText(/^66,60\s€$/);
      await expect(celluleStatut(ligne)).toHaveText('Brouillon');
      const bouton = ligne.getByRole('button', { name: BOUTON, exact: true });
      await expect(bouton).toHaveText(BOUTON);

      // Motif trop court, blancs compris : refusé par l'écran, sans requête ; le brouillon reste actif.
      await bouton.click();
      const boite = dialogue(page);
      await expect(boite).toBeVisible();
      await expect(boite.getByText(AIDE, { exact: true })).toBeVisible();
      await expect(champMotif(boite)).toBeFocused();
      await champMotif(boite).fill('  ab  ');
      await boite.getByRole('button', { name: 'Confirmer l’abandon', exact: true }).click();
      await expect(boite.getByRole('alert')).toHaveText(MOTIF_INVALIDE);
      expect(demandes).toEqual([]);

      // Motif valide : envoyé sans ses blancs, 200, message de succès, liste relue.
      const motif = `Heures oubliées à la création, parcours V1 ${suffixe}`;
      await champMotif(boite).fill(`  ${motif}  `);
      const abandon = reponseAbandon(page, trop.id);
      await boite.getByRole('button', { name: 'Confirmer l’abandon', exact: true }).click();
      const reponse = await abandon;
      expect(reponse.status(), await reponse.text()).toBe(200);
      expect(reponse.request().postDataJSON()).toEqual({ motif });
      expect(demandes).toHaveLength(1);
      await expect(boite).toHaveCount(0);
      await expect(page.getByText(SUCCES, { exact: true })).toBeVisible();

      // Le brouillon abandonné reste visible : « Brouillon abandonné », « Abandonnée », 66,60 € (figé, et non 93,90 €), au temps
      // passé, sans aucune action d'un brouillon actif ni d'une pièce numérotée.
      const abandonnee = await ligneDe(page, client.raisonSociale, NUMERO_ABANDONNE);
      await expect(abandonnee).toHaveCount(1);
      await expect(celluleNumero(abandonnee)).toHaveText(`Facture${NUMERO_ABANDONNE}`);
      await expect(celluleStatut(abandonnee)).toHaveText(STATUT_ABANDONNEE);
      await expect(celluleTtc(abandonnee)).toHaveText(/^66,60\s€$/);
      await expect(celluleOrigine(abandonnee)).toContainText('Au temps passé');
      for (const nom of BOUTONS_ABSENTS) await expect(abandonnee.getByRole('button', { name: nom, exact: true }), nom).toHaveCount(0);
      await expect(abandonnee.getByRole('button', { name: 'Voir l’origine', exact: true })).toBeVisible();

      // En base, par l'API : abandonné, sans numéro, montants inchangés ; une entrée d'abandon au nom du compte, avec l'origine
      // et le motif.
      const lue = (await a.lire<Facture[]>('/factures')).find((f) => f.id === trop.id);
      expect([lue?.statut, lue?.numero, lue?.totalHt, lue?.totalTva, lue?.totalTtc]).toEqual(['ABANDONNEE', null, 55.5, 11.1, 66.6]);
      const entrees = (await a.lire<EntreeJournal[]>(`/factures/${trop.id}/journal`)).filter((e) => e.action === 'ABANDON_BROUILLON');
      expect(entrees.map((e) => [e.detail, e.acteurId])).toEqual([[detailAbandon(intervention.reference, motif), moi.id]]);

      // La facture au temps passé de la même intervention se refait, sur les heures à jour : 1,5 h × 45,50 = 68,25 € + 10,00 €
      // = 78,25 € HT, TVA 15,65 €, 93,90 € TTC.
      const apercuNouveau = await ouvrirNouvelleFacture(page, client, intervention.id);
      await expect(apercuNouveau.getByLabel('Heures facturées')).toHaveText('1,5 h');
      await expect(apercuNouveau.getByRole('alert')).toHaveCount(0);
      await expect(apercuNouveau.getByLabel('Totaux de la facture au temps passé')).toHaveText(/Total HT 78,25\s€ · TVA 15,65\s€ · Total TTC 93,90\s€/);
      await page.getByRole('button', { name: 'Créer le brouillon au temps passé' }).click();
      await expect(page.getByText(/Brouillon créé/)).toBeVisible();
      const factures = (await a.lire<Facture[]>('/factures')).filter((f) => f.interventionId === intervention.id)
        .map((f) => [f.statut, f.numero, f.tempsPasse, f.totalHt, f.totalTva, f.totalTtc])
        .sort((x, y) => String(x[0]).localeCompare(String(y[0])));
      expect(factures).toEqual([['ABANDONNEE', null, true, 55.5, 11.1, 66.6], ['BROUILLON', null, true, 78.25, 15.65, 93.9]]);

      // Factures : le brouillon abandonné reste à côté du nouveau, qui offre à son tour l'abandon.
      const nouveau = await ligneDe(page, client.raisonSociale, /93,90\s€/);
      await expect(nouveau).toHaveCount(1);
      await expect(celluleNumero(nouveau)).toHaveText('FactureBrouillon');
      await expect(celluleStatut(nouveau)).toHaveText('Brouillon');
      await expect(celluleOrigine(nouveau)).toContainText('Au temps passé');
      await expect(nouveau.getByRole('button', { name: BOUTON, exact: true })).toBeVisible();
      await expect(await ligneDe(page, client.raisonSociale, NUMERO_ABANDONNE)).toHaveCount(1);
    } finally {
      await a.envoyer('put', '/parametres', { pasTempsPasseMinutes: avant.pasTempsPasseMinutes === null ? '' : avant.pasTempsPasseMinutes, tempsMinimumMinutes: avant.tempsMinimumMinutes });
    }
  });

  // Cadrage du lot V1 de #352 (textes de renvoi) : un brouillon que la chronologie ne laisse plus émettre renvoie à son abandon
  // (FacturesListe.tsx, état d'avant : « Date antérieure à la dernière facture numérotée du JJ-MM-AAAA », sans suite), et
  // l'abandon s'y offre, pour un brouillon hors affaire. Lectures écartées : un renvoi sans voie (aucun bouton d'abandon sur
  // ce brouillon) ; un abandon qui consommerait un numéro.
  test('un brouillon hors affaire daté d’avant la dernière facture numérotée : l’écran renvoie à son abandon, qui s’y fait sans numéro', async ({ session, request, creerClient, connexion }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`abandon chronologie ${suffixe}`);
    const [jour, mois, annee] = dateDuJour().split('-').map(Number);
    const veille = new Date(Date.UTC(annee, mois - 1, jour) - 86_400_000).toISOString().slice(0, 10).split('-').reverse().join('-');
    // Brouillon de la veille créé d'abord, puis une facture du jour émise : la chronologie refuse désormais ce brouillon.
    const ancien = await a.envoyer<Facture>('post', '/factures', {
      clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `Brouillon de la veille ${suffixe}`, dateEmission: veille, dateEcheance: veille,
      lignes: [{ designation: `Prestation de la veille ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 12.34, tauxTva: 20 }],
    });
    const duJour = await a.envoyer<Facture>('post', '/factures', {
      clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `Facture du jour ${suffixe}`, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
      lignes: [{ designation: `Prestation du jour ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 50, tauxTva: 20 }],
    });
    const emise = await a.envoyer<Facture & { numero: string }>('post', `/factures/${duJour.id}/emettre`, {});
    expect(emise.statut).toBe('EMISE');

    const page = await connexion('SA');
    await ouvrirFactures(page);
    const derniere = (await page.getByTestId('derniere-date-facture').innerText()).match(/\d{2}-\d{2}-\d{4}/)?.[0];
    expect(derniere, 'date de la dernière facture numérotée affichée').toBeTruthy();
    const ligne = await ligneDe(page, client.raisonSociale, `Brouillon de la veille ${suffixe}`);
    await expect(ligne).toHaveCount(1);
    // 12,34 € HT, TVA 2,47 € (2,468 arrondi), 14,81 € TTC.
    await expect(celluleTtc(ligne)).toHaveText(/^14,81\s€$/);
    await expect(ligne.getByRole('button', { name: 'Émission impossible', exact: true })).toBeDisabled();
    // Le texte suit le bouton désactivé, dans le même bloc (FacturesListe.tsx) : bloc entier, mot pour mot.
    const blocImpossible = ligne.locator('span').filter({ has: page.getByRole('button', { name: 'Émission impossible', exact: true }) });
    await expect(blocImpossible).toHaveCount(1);
    await expect(blocImpossible).toHaveText(new RegExp(`^\\s*Émission impossible\\s+Date antérieure à la dernière facture numérotée du ${derniere} : abandonnez le brouillon, puis recréez la facture\\.$`));
    await expect(ligne.getByRole('button', { name: 'Émettre', exact: true })).toHaveCount(0);

    await ligne.getByRole('button', { name: BOUTON, exact: true }).click();
    const boite = dialogue(page);
    await expect(boite.getByText(AIDE, { exact: true })).toBeVisible();
    const motif = `Chronologie dépassée, parcours V1 ${suffixe}`;
    await champMotif(boite).fill(motif);
    const abandon = reponseAbandon(page, ancien.id);
    await boite.getByRole('button', { name: 'Confirmer l’abandon', exact: true }).click();
    expect((await abandon).status()).toBe(200);
    await expect(page.getByText(SUCCES, { exact: true })).toBeVisible();

    const abandonnee = await ligneDe(page, client.raisonSociale, `Brouillon de la veille ${suffixe}`);
    await expect(celluleNumero(abandonnee)).toHaveText(`Facture${NUMERO_ABANDONNE}`);
    await expect(celluleStatut(abandonnee)).toHaveText(STATUT_ABANDONNEE);
    await expect(abandonnee.getByRole('button', { name: 'Émission impossible', exact: true })).toHaveCount(0);
    await expect(abandonnee.getByText(/abandonnez le brouillon/)).toHaveCount(0);
    const lue = (await a.lire<Facture[]>('/factures')).find((f) => f.id === ancien.id);
    expect([lue?.statut, lue?.numero, lue?.totalTtc]).toEqual(['ABANDONNEE', null, 14.81]);
  });
});
