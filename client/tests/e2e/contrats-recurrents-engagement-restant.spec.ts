import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, creerClientAvecSiren, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot K-3a-3b : écran de la facture unique de l'engagement restant jusqu'au terme (serveur livré par #1016, K-3a-3a).
// Décisions appliquées : réponses de Nelson du 23-12-2026, « Une facture unique à la date d'effet », « Aussi pendant une
// reconduction » et « Oui, au même taux ». La mention de régularisation sur la facture unique (carte N-1016-1) est encore sans
// réponse : rien n'est éprouvé à son sujet. Cadrage K-3a-3b révisé après le contrôle de cohérence (mode 1) : B1 (panneau des
// mentions réduit aux deux dates, période et prestation en lecture ; l'E2E enregistre une nouvelle date de facture), B2 (case
// cochée : T7 masqué, aide RC-1 c ; confirmation d'une date passée adaptée), B4 (« l'engagement restant redevient à facturer »
// après l'abandon), N3 (seules les lignes à facturer), N6 (hors du périmètre du lecteur : statut seul, sans numéro ni lien), N9,
// N11. Textes de l'écran : choix par défaut de Claude Code, à confirmer.
//
// Parcours critique (montants, facture et brouillon figés, droits ; règle 2 de la méthode), dans Chromium, chaque écriture relue
// par l'API, chaque refus vérifié sans écriture :
//  1. l'assistante technique note, sur le contrat d'un professionnel à engagement de 12 mois, une résiliation ordinaire à
//     l'initiative du client, case « jusqu'au terme » cochée (T7 disparaît, l'aide s'affiche), date d'effet passée (dernier jour
//     du mois précédent, confirmée) ; le bloc « Résiliation notée » et l'historique disent le choix et le terme. L'administration
//     ouvre « Préparer la facture de l’engagement restant » (un seul panneau ouvert à la fois), voit l'aperçu (seule la ligne à
//     facturer, totaux, période, date de la prestation, mention, rappel), crée le brouillon ; l'échéancier le dit ; l'assistante,
//     hors du périmètre de cette pièce, voit son statut seul. Dans Factures, « Mentions de l’engagement restant » : période et
//     date de la prestation en lecture, deux champs seulement ; refus de l'écran et du serveur sans écriture ; une nouvelle date
//     de la facture enregistrée et relue. Puis l'abandon du brouillon : l'engagement restant redevient à facturer.
//     Montants : abonnement mensuel, une ligne de 1,5 × 33,33 € HT par mois à 20 %, et une option à 0,00 € ; terme = dernier jour
//     du 12e mois, effet = dernier jour du mois précédent : dix mois restent dus. Chaque mois vaut arrondi(1,5 × 33,33) =
//     arrondi(49,995) = 50,00 € ; total 500,00 € HT, TVA 100,00 €, TTC 600,00 €. Lectures écartées : l'arrondi unique sur les dix
//     mois (499,95 € HT, TVA 99,99 €, TTC 599,94 €), la troncature au centime de chaque mois (499,90 €), un engagement compté à
//     partir de la date d'effet incluse (un jour de plus, au prorata du mois de l'effet) au lieu de son lendemain, un terme exclu
//     (le dernier mois au prorata), la ligne à 0,00 € affichée ;
//  2. refus du serveur affiché tel quel pour une entité publique (case cochée), saisie gardée et rien d'écrit ; la case
//     décochée par un changement de nature ou d'initiative ; pour un particulier (régime « Oui » imposé), aucune case.
// Dates relatives au jour de la société (Europe/Paris, `dateDuJour`) : l'horloge du serveur n'est pas figée ; chaque test attend,
// au besoin, le passage de minuit (`horsDuPassageDeMinuit`). Données propres au fichier (clients, comptes, contrats et factures
// créés ici) : aucun autre parcours n'en dépend, ni lui d'un autre. L'option pour les débits de la société est posée à « Oui »
// (rappel de l'aperçu, sans refus) puis rétablie à sa valeur de départ.

// --- Dates (AAAA-MM-JJ ↔ JJ-MM-AAAA), au jour près, sans fuseau du processus ---
const isoDe = (jourFr: string) => jourFr.split('-').reverse().join('-');
const fr = (iso: string) => iso.split('-').reverse().join('-');
const decalerJours = (iso: string, jours: number) => new Date(Date.parse(`${iso}T00:00:00.000Z`) + jours * 86_400_000).toISOString().slice(0, 10);
const decalerMois = (iso: string, mois: number) => {
  const [annee, m, jour] = iso.split('-').map(Number);
  const cible = new Date(Date.UTC(annee, m - 1 + mois, 1));
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
  cible.setUTCDate(Math.min(jour, dernier));
  return cible.toISOString().slice(0, 10);
};
const premierDuMois = (iso: string, decalage: number) => decalerMois(`${iso.slice(0, 8)}01`, decalage);

// --- Textes attendus (client/src/lib/resiliationContrat.ts, engagementRestant.ts, factureEcheance.ts,
// components/AbandonBrouillonEcheance.tsx, pages/Factures.tsx ; server/src/domaines/contratsRecurrents/resiliation.ts,
// engagementRestant.ts, engagementRestantCalcul.ts), mot pour mot ---
const CASE = 'Facturer l’engagement restant jusqu’au terme (facture unique)';
const AIDE_CASE = 'Iris facturera, par une seule facture à partir de la date d’effet, l’engagement restant jusqu’au terme de l’engagement ou de la période reconduite en cours ; le terme s’affiche après l’enregistrement. À n’utiliser que si le contrat signé prévoit, en cas de résiliation anticipée par le client, le paiement des sommes restant dues jusqu’au terme.';
const T7 = (finFr: string) => `La date d’effet précède la fin de l’engagement (${finFr}) : la facturation s’arrête à la date d’effet et l’engagement restant n’est pas facturé.`;
// Depuis K-3a-4 (réponse de Nelson du 23-12-2026, « Oui, correction motivée » ; N6 du contrôle du cadrage) : plus « ni corrigée ».
const EFFET_PASSE_JUSQU_AU_TERME = (effetFr: string) => `La date d’effet, le ${effetFr}, est passée : une fois notée, la résiliation ne pourra plus être annulée (sa date d’effet se corrigera seulement avec un motif, tant qu’aucune part n’est créditée ni l’engagement restant facturé), et les échéances s’arrêteront à cette date ; l’engagement restant sera facturé jusqu’au terme par une facture unique.`;
const AVERTISSEMENT_TERME = (termeFr: string) => `Engagement restant facturé jusqu’au ${termeFr} par une facture unique, à partir de la date d’effet. À n’utiliser que si le contrat signé prévoit, en cas de résiliation anticipée par le client, le paiement des sommes restant dues jusqu’au terme.`;
const REFUS_ENTITE_PUBLIQUE = 'La facturation jusqu’au terme ne vaut pas pour une entité publique : la résiliation d’un marché public suit ses propres règles.';
const etatEngagement = (termeFr: string, suite: string) => `Engagement restant facturé jusqu’au terme, le ${termeFr}, par une facture unique : ${suite}`;
const BOUTON_PREPARER = 'Préparer la facture de l’engagement restant';
const REGION_PREPARATION = 'Préparation de la facture de l’engagement restant';
const AVERTISSEMENT_CREATION = 'Une fois créé, le brouillon fige la résiliation : elle ne s’annule plus, le contrat ne s’annule plus et aucune ligne ne s’ajoute. Un brouillon créé par erreur s’abandonne depuis l’écran Factures, avec un motif ; une facture émise fige la résiliation durablement.';
const SUCCES_CREATION = 'Brouillon créé : il ne porte aucun numéro tant qu’il n’est pas émis. Ses dates se modifient et il s’émet depuis Factures. Ouvrir Factures';
const RAPPEL_MENTION_DEBITS = 'La société a opté pour le paiement de la TVA d’après les débits : vérifiez que les mentions légales en vigueur portent la mention « Option pour le paiement de la taxe d’après les débits ».';
const MENTIONS = 'Mentions de l’engagement restant';
const REFUS_DATES = 'Les dates doivent être valides au format JJ-MM-AAAA.';
const refusDateAvantEffet = (effetFr: string) => `La facture de l’engagement restant est datée au plus tôt du ${effetFr}, date d’effet de la résiliation.`;
const AIDE_ABANDON = 'L’abandon est définitif : le brouillon reste visible, sans numéro, avec le statut « Abandonnée », et l’engagement restant redevient à facturer. Le motif est écrit au journal de la facture.';
const SUCCES_ABANDON = 'Brouillon abandonné : l’engagement restant redevient à facturer.';
const mentionResiliation = (libelle: string, receptionFr: string, effetFr: string, termeFr: string) => `Résiliation anticipée du contrat ${libelle} par le client, reçue le ${receptionFr}, avec effet au ${effetFr} (dernier jour du service). Sommes restant dues jusqu’au terme de l’engagement, le ${termeFr}, en application du contrat.`;
const ISO_OU_CODE = /\d{4}-\d{2}-\d{2}|T\d{2}:\d{2}|\d+\.\d{2}\s?€|\b(?:BROUILLON|EMISE|CLIENT|ORDINAIRE|null|undefined|NaN)\b/;

// --- Écran ---
const TITRE_ECHEANCIER = 'Échéancier de facturation (prévisionnel)';
const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: TITRE_ECHEANCIER, exact: true }) });
const blocEngagement = (page: Page) => sectionEcheancier(page).locator('[aria-label="Engagement restant"]');
const bouton = (portee: Page | Locator, nom: string) => portee.getByRole('button', { name: nom, exact: true });
const formulaireNoter = (page: Page) => page.getByRole('form', { name: 'Noter une résiliation' });
const champ = (portee: Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
const champReception = (f: Locator) => champ(f, 'Date de réception de la résiliation (JJ-MM-AAAA)');
const champEffet = (f: Locator) => champ(f, 'Date d’effet (dernier jour du service, inclus) (JJ-MM-AAAA)');
const champMotif = (f: Locator) => champ(f, 'Motif (obligatoire)');
const listeNature = (f: Locator) => f.getByRole('combobox', { name: 'Nature', exact: true });
// Lot K-3b-3 : canal obligatoire (option recommandée appliquée, choix par défaut, à confirmer) ; intitulé de la résiliation du client.
const listeCanal = (f: Locator) => f.getByRole('combobox', { name: 'Canal de réception de la résiliation', exact: true });
const caseTerme = (f: Locator) => f.getByRole('checkbox', { name: CASE, exact: true });
const blocResiliation = (page: Page) => page.locator('div[aria-labelledby="titre-resiliation"]');
const definitions = (portee: Locator) => portee.locator('dl > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? '']));
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
// Textes affichés, nœud par nœud (le textContent d'un bloc colle les cellules voisines).
const textesAffiches = (portee: Locator) => portee.evaluate((racine) => {
  const textes: string[] = [];
  const parcours = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
  for (let n = parcours.nextNode(); n; n = parcours.nextNode()) if (n.textContent?.trim()) textes.push(n.textContent);
  return textes;
});
// Requêtes d'écriture envoyées par la page, corps tels quels.
const ecoute = (page: Page, methode: string, chemin: RegExp) => {
  const envois: Record<string, unknown>[] = [];
  page.on('request', (r) => { if (r.method() === methode && chemin.test(new URL(r.url()).pathname)) envois.push(JSON.parse(r.postData() || '{}')); });
  return envois;
};
async function ouvrirFiche(page: Page, contratId: string) {
  const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/echeancier`);
  await page.goto(`/contrats-recurrents/${contratId}`, { waitUntil: 'networkidle' });
  expect((await lecture).status()).toBe(200);
  await expect(sectionEcheancier(page)).toBeVisible();
}
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
}
// Ligne d'un client qui porte un texte, page après page, depuis la première (comme contrats-recurrents-abandon-brouillon.spec.ts).
async function ligneDe(page: Page, raisonSociale: string, texte: string): Promise<Locator> {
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
    expect(await suivante.isEnabled(), `pièce ${texte} de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  return ligne;
}

type Contrat = { id: string; libelle: string };
type Facture = {
  id: string; numero: string | null; statut: string; type: string; origine: string; engagementRestant?: boolean; contratRecurrentId?: string | null;
  totalHt: number; totalTva: number; totalTtc: number; periodeDebut: string | null; periodeFin: string | null; datePrestation: string | null; dateEmission: string; dateEcheance: string;
};
type Echeancier = { finEngagement: string | null; engagementRestant: { terme: string; facture: { id: string | null; numero: string | null; statut: string } | null } | null };
type Apercu = { terme: string; effet: string; totalHt: number; lignes: { ligneId: string; designation: string | null; aFacturer: boolean; sousLigne: string | null; montantHt: number }[] };

// Outils d'API : la session de secours de la fixture (administration) écrit et relit les données.
function outils(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const envoyer = async <T>(methode: 'post' | 'put' | 'patch', path: string, data?: object, statut = 200): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.status(), `${methode.toUpperCase()} ${path} : ${await reponse.text()}`).toBe(statut);
    return reponse.json() as Promise<T>;
  };
  const lire = async <T>(path: string): Promise<T> => {
    const reponse = await request.get(`${api}${path}`, { headers });
    expect(reponse.ok(), `GET ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  // Abonnement mensuel à échoir d'un professionnel (régime « Non » sauf précision), engagement de 12 mois sans reconduction tacite,
  // sans préavis ; lignes données.
  const abonnement = (clientId: string, libelle: string, debut: string, lignes: object[], regimeConsommateur?: boolean) => envoyer<Contrat & { lignes: { id: string; designation: string }[] }>('post', '/contrats-recurrents', {
    clientId, type: 'ABONNEMENT', libelle, dateDebut: fr(debut), dateSignature: fr(debut), periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
    dureeEngagementMois: 12, reconductionTacite: false, preavisMois: 0, ...(regimeConsommateur === undefined ? {} : { regimeConsommateur }), lignes,
  }, 201);
  const resiliation = (id: string) => lire<Record<string, unknown>>(`/contrats-recurrents/${id}`).then((c) => [
    c.resiliationDemandeLe ?? null, c.resiliationInitiative ?? null, c.resiliationNature ?? null, c.resiliationEffetLe ?? null, c.resiliationJusquAuTerme ?? null, c.resiliationTermeLe ?? null,
  ]);
  const journal = (id: string) => lire<{ action: string }[]>(`/contrats-recurrents/${id}/journal-saisies`);
  const facturesDuContrat = async (id: string) => (await lire<Facture[]>('/factures')).filter((f) => f.contratRecurrentId === id);
  return { envoyer, lire, abonnement, resiliation, journal, facturesDuContrat };
}

test.describe('contrats récurrents : facture unique de l’engagement restant jusqu’au terme (lot K-3a-3b)', () => {
  test('résiliation jusqu’au terme notée par l’assistante technique (case, aide à la place de T7, date passée confirmée) ; l’administration prépare et crée la facture unique (500,00 € HT, TVA 100,00 €, TTC 600,00 €), l’assistante hors du périmètre voit son statut seul ; dans Factures, deux dates seulement, nouvelle date de la facture enregistrée et relue ; l’abandon rend l’engagement restant à facturer', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const { envoyer, lire, abonnement, resiliation, journal, facturesDuContrat } = outils(request, session.token);
    const optionDebits = (await lire<{ optionDebits: boolean | null }>('/company')).optionDebits;
    try {
      await envoyer('put', '/company', { optionDebits: true });
      const aujourdhui = isoDe(dateDuJour());
      const debut = premierDuMois(aujourdhui, -2);
      const effet = decalerJours(premierDuMois(aujourdhui, 0), -1);
      const lendemain = premierDuMois(aujourdhui, 0);
      const terme = decalerJours(decalerMois(debut, 12), -1);
      expect(effet < aujourdhui && effet < terme).toBe(true);
      const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
      const client = await creerClient(`engagement restant K3A3B ${suffixe}`);
      const designation = `Télésurveillance K3A3B ${suffixe}`;
      const option = `Option gratuite K3A3B ${suffixe}`;
      const libelle = `Abonnement résilié jusqu’au terme K3A3B ${suffixe}`;
      const contrat = await abonnement(client.id, libelle, debut, [
        { designation, nature: 'PRESTATION', quantite: '1.5', prixUnitaireHt: '33.33', periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(debut) },
        { designation: option, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '0', periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(debut) },
      ], false);
      expect((await lire<Echeancier>(`/contrats-recurrents/${contrat.id}/echeancier`)).finEngagement).toBe(terme);
      const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k3a3b.at.${suffixe}@iris.test`, name: `Assistante technique K3A3B ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);

      // 1. L'assistante technique note la résiliation, case cochée.
      const pageAssistante = await connexion(assistante);
      const envoisResiliation = ecoute(pageAssistante, 'POST', new RegExp(`^/api/contrats-recurrents/${contrat.id}/resiliation$`));
      await ouvrirFiche(pageAssistante, contrat.id);
      await expect(blocEngagement(pageAssistante)).toHaveCount(0);
      await bouton(pageAssistante, 'Noter une résiliation').click();
      const f = formulaireNoter(pageAssistante);
      await expect(f).toBeVisible();
      await expect(caseTerme(f)).toHaveCount(0);
      await f.getByRole('radio', { name: 'Le client', exact: true }).check();
      await expect(caseTerme(f), 'sans nature : pas de case').toHaveCount(0);
      await listeNature(f).selectOption('ORDINAIRE');
      // Proposée, décochée par défaut ; sans elle, T7 s'affiche.
      await expect(caseTerme(f)).toBeVisible();
      await expect(caseTerme(f)).not.toBeChecked();
      const motif = `Départ anticipé du client ${suffixe}`;
      await champReception(f).fill(fr(effet));
      await champEffet(f).fill(fr(effet));
      await champMotif(f).fill(motif);
      await listeCanal(f).selectOption('LETTRE_RECOMMANDEE');
      await expect(f).toContainText(T7(fr(terme)));
      await expect(f).not.toContainText(AIDE_CASE);
      // Cochée : T7 disparaît, l'aide RC-1 c le remplace (B2).
      await caseTerme(f).check();
      await expect(f).not.toContainText(T7(fr(terme)));
      await expect(f.getByText(AIDE_CASE, { exact: true })).toBeVisible();
      // Date d'effet passée : rien n'est envoyé sans la confirmation, dont le texte suit le choix (B2).
      await bouton(f, 'Noter la résiliation').click();
      await expect(f.getByRole('alert')).toHaveText(EFFET_PASSE_JUSQU_AU_TERME(fr(effet)));
      expect(envoisResiliation).toHaveLength(0);
      const note = pageAssistante.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/resiliation` && r.request().method() === 'POST');
      await bouton(f, 'Confirmer la date passée').click();
      expect((await note).status()).toBe(200);
      expect(envoisResiliation).toEqual([{ dateDemande: fr(effet), initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: fr(effet), motif, jusquAuTerme: true, canal: 'LETTRE_RECOMMANDEE' }]);
      expect(await resiliation(contrat.id)).toEqual([`${effet}T00:00:00.000Z`, 'CLIENT', 'ORDINAIRE', `${effet}T00:00:00.000Z`, true, `${terme}T00:00:00.000Z`]);
      await expect(f).toHaveCount(0);
      // Avertissement du serveur (RC-1 c), avec le terme.
      await expect(pageAssistante.getByRole('region', { name: 'Avertissements de la résiliation' })).toContainText(AVERTISSEMENT_TERME(fr(terme)));
      // Bloc « Résiliation notée » : la ligne « Facturation jusqu’au terme » ; historique : le choix et le terme (N12).
      await expect(blocResiliation(pageAssistante)).toBeVisible();
      // Canal juste après la date de réception (N2 du contrôle de cohérence de la PR #1029, commit 3e32040d).
      expect(await definitions(blocResiliation(pageAssistante))).toEqual([
        ['Date d’effet (dernier jour du service, inclus)', fr(effet)], ['Date de réception de la résiliation', fr(effet)],
        ['Reçue par', 'Lettre recommandée avec avis de réception (papier ou électronique)'], ['Initiative', 'Le client'],
        ['Nature', 'Ordinaire, avec le préavis du contrat'], ['Motif', motif], ['Facturation jusqu’au terme', `Oui, par une facture unique jusqu’au ${fr(terme)}`],
      ]);
      const entree = historique(pageAssistante).locator('li').nth(0);
      await expect(entree.locator('span').first()).toHaveText('Résiliation notée');
      await expect(entree).toContainText(`Engagement restant facturé jusqu’au terme, le ${fr(terme)}, par une facture unique`);
      // L'échéancier relu : le bloc « Engagement restant », pas encore facturé, et le bouton pour l'assistante (elle facture).
      await expect(blocEngagement(pageAssistante).locator('p').first()).toHaveText(etatEngagement(fr(terme), 'pas encore facturé.'));
      await expect(bouton(blocEngagement(pageAssistante), BOUTON_PREPARER)).toBeVisible();

      // 2. L'administration prépare la facture unique.
      const page = await connexion('SA');
      await ouvrirFiche(page, contrat.id);
      await expect(blocEngagement(page).locator('p').first()).toHaveText(etatEngagement(fr(terme), 'pas encore facturé.'));
      await expect(blocEngagement(page).getByRole('link', { name: 'Ouvrir Factures' })).toHaveCount(0);
      const preparer = bouton(blocEngagement(page), BOUTON_PREPARER);
      await expect(preparer).toHaveAttribute('aria-expanded', 'false');
      const apercuApi = await lire<Apercu>(`/contrats-recurrents/${contrat.id}/engagement-restant/apercu-facture`);
      expect(apercuApi.lignes.map((l) => [l.aFacturer, l.montantHt])).toEqual([[true, 500], [false, 0]]);
      const lectureApercu = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/engagement-restant/apercu-facture`);
      await preparer.click();
      expect((await lectureApercu).status()).toBe(200);
      await expect(preparer).toHaveAttribute('aria-expanded', 'true');
      const panneau = page.getByRole('region', { name: REGION_PREPARATION });
      await expect(panneau.getByRole('heading', { name: `Facture de l’engagement restant jusqu’au terme, le ${fr(terme)}`, exact: true })).toBeVisible();
      await expect(panneau).toContainText(`Date d’effet de la résiliation : ${fr(effet)} ; terme de l’engagement : ${fr(terme)}.`);
      // Seule la ligne à facturer (N3) : désignation du serveur, sous-ligne de quantité, « 1 période », PU HT = total HT (C2).
      const tableau = panneau.getByRole('table', { name: 'Lignes de la facture de l’engagement restant' });
      await expect(tableau.locator('thead th')).toHaveText(['Désignation', 'Qté', 'PU HT', 'TVA', 'Total HT']);
      const designationFacture = `${designation} (1,5) : sommes dues au titre de la période d’engagement restant à courir du ${fr(lendemain)} au ${fr(terme)} (résiliation anticipée au ${fr(effet)})`;
      expect(apercuApi.lignes[0].designation).toBe(designationFacture);
      expect(apercuApi.lignes[0].sousLigne).toBe('1,5 × 33,33 € HT par mois');
      expect(await tableau.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.firstChild?.textContent ?? '')))).toEqual([
        [designationFacture, '1 période', '500,00 €', '20 %', '500,00 €'],
      ]);
      await expect(tableau.locator('tbody tr td span')).toHaveText(['1,5 × 33,33 € HT par mois']);
      await expect(tableau).not.toContainText(option);
      // Totaux : 10 × arrondi(1,5 × 33,33) = 10 × 50,00 € ; écarte l'arrondi unique (499,95 €) et la troncature (499,90 €).
      await expect(panneau.locator('[aria-label="Totaux de la facture de l’engagement restant"] p')).toHaveText(['Total HT : 500,00 €', 'TVA 20 % sur 500,00 € : 100,00 €', 'TVA totale : 100,00 €', 'Total TTC : 600,00 €']);
      await expect(panneau).toContainText(`Période couverte : du ${fr(lendemain)} au ${fr(terme)}`);
      await expect(panneau).toContainText(`Date de la prestation (date d’effet de la résiliation) : ${fr(effet)}`);
      await expect(panneau).toContainText(`Mention imprimée sur la facture : ${mentionResiliation(libelle, fr(effet), fr(effet), fr(terme))}`);
      // Alertes : aucune ne refuse la création ni l'émission ; le rappel de l'option pour les débits « Oui ».
      await expect(panneau.getByRole('alert', { name: 'Refus de la création' })).toHaveCount(0);
      await expect(panneau.getByRole('status', { name: 'Refus de l’émission' })).toHaveCount(0);
      await expect(panneau.getByRole('status', { name: 'Rappels avant l’émission' })).toHaveText(`À vérifier avant l’émission :${RAPPEL_MENTION_DEBITS}`);
      expect((await textesAffiches(panneau)).filter((t) => ISO_OU_CODE.test(t) || /499,9|599,94|99,99/.test(t))).toEqual([]);
      // Un seul panneau ouvert à la fois : la préparation d'une échéance ferme celle de l'engagement restant, et inversement.
      await bouton(sectionEcheancier(page).locator('tbody'), 'Préparer la facture').first().click();
      await expect(page.getByRole('region', { name: 'Préparation de la facture de l’échéance' })).toBeVisible();
      await expect(panneau).toHaveCount(0);
      await expect(preparer).toHaveAttribute('aria-expanded', 'false');
      await preparer.click();
      await expect(panneau).toBeVisible();
      await expect(page.getByRole('region', { name: 'Préparation de la facture de l’échéance' })).toHaveCount(0);

      // Dates préremplies : la facture au jour de la société, l'échéance de paiement au délai par défaut ; avertissement N9.
      const { delaiPaiementJours } = await lire<{ delaiPaiementJours: number }>('/factures/reglages-paiement');
      const echeance = decalerJours(aujourdhui, delaiPaiementJours);
      await expect(champ(panneau, 'Date de la facture')).toHaveValue(fr(aujourdhui));
      await expect(champ(panneau, 'Échéance de paiement')).toHaveValue(fr(echeance));
      await expect(panneau.getByText(AVERTISSEMENT_CREATION, { exact: true })).toBeVisible();
      expect(await facturesDuContrat(contrat.id)).toEqual([]);
      const creation = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/engagement-restant/facture` && r.request().method() === 'POST');
      await bouton(panneau, 'Créer le brouillon').click();
      const reponseCreation = await creation;
      expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
      expect(reponseCreation.request().postDataJSON()).toEqual({ dateEmission: fr(aujourdhui), dateEcheance: fr(echeance), totalHtAttendu: 500 });
      await expect(panneau.getByRole('status').filter({ hasText: 'Brouillon créé' })).toHaveText(SUCCES_CREATION);
      // En base : un brouillon sans numéro, de l'engagement restant, aux montants de l'aperçu, période et prestation fixées.
      const [brouillon, ...autres] = await facturesDuContrat(contrat.id);
      expect(autres).toEqual([]);
      expect([brouillon.type, brouillon.origine, brouillon.statut, brouillon.numero, brouillon.engagementRestant, brouillon.totalHt, brouillon.totalTva, brouillon.totalTtc])
        .toEqual(['FACTURE', 'CONTRAT_RECURRENT', 'BROUILLON', null, true, 500, 100, 600]);
      expect([brouillon.periodeDebut?.slice(0, 10), brouillon.periodeFin?.slice(0, 10), brouillon.datePrestation?.slice(0, 10), brouillon.dateEmission.slice(0, 10), brouillon.dateEcheance.slice(0, 10)])
        .toEqual([lendemain, terme, effet, aujourdhui, echeance]);
      // L'échéancier relu : facture brouillon, lien vers Factures, plus de bouton.
      await expect(blocEngagement(page).locator('p').first()).toHaveText(etatEngagement(fr(terme), 'facture brouillon.'));
      await expect(blocEngagement(page).getByRole('link', { name: 'Ouvrir Factures' })).toBeVisible();
      await expect(bouton(page, BOUTON_PREPARER)).toHaveCount(0);
      expect((await lire<Echeancier>(`/contrats-recurrents/${contrat.id}/echeancier`)).engagementRestant).toEqual({ terme, facture: { id: brouillon.id, numero: null, statut: 'BROUILLON' } });

      // L'assistante technique : pièce de l'administration, hors de son poste ; statut seul, ni lien ni bouton (N6).
      await ouvrirFiche(pageAssistante, contrat.id);
      await expect(blocEngagement(pageAssistante).locator('p').first()).toHaveText(etatEngagement(fr(terme), 'facture brouillon.'));
      await expect(blocEngagement(pageAssistante).getByRole('link')).toHaveCount(0);
      await expect(bouton(pageAssistante, BOUTON_PREPARER)).toHaveCount(0);
      expect((await textesAffiches(blocEngagement(pageAssistante))).filter((t) => ISO_OU_CODE.test(t))).toEqual([]);

      // 3. Factures : panneau des mentions réduit aux deux dates (B1).
      const envoisBrouillon = ecoute(page, 'PATCH', new RegExp(`^/api/factures/${brouillon.id}/brouillon$`));
      await ouvrirFactures(page);
      const periode = `du ${fr(lendemain)} au ${fr(terme)}`;
      const ligne = await ligneDe(page, client.raisonSociale, `Période couverte : ${periode}`);
      await expect(ligne).toHaveCount(1);
      await expect(ligne.locator('td').nth(0)).toHaveText('FactureBrouillon');
      await expect(bouton(ligne, 'Mentions de l’échéance')).toHaveCount(0);
      await bouton(ligne, MENTIONS).click();
      const mentions = page.getByRole('region', { name: MENTIONS, exact: true });
      await expect(mentions.getByRole('heading', { name: MENTIONS, exact: true })).toBeVisible();
      await expect(mentions).toContainText(`Période couverte : ${periode}`);
      await expect(mentions).toContainText(`Date de la prestation (date d’effet de la résiliation) : ${fr(effet)}`);
      await expect(mentions).toContainText('Elles suivent la résiliation et ne se modifient pas.');
      await expect(mentions).not.toContainText('Période de l’échéancier');
      await expect(mentions.getByRole('textbox')).toHaveCount(2);
      const champDate = champ(mentions, 'Date de la facture');
      await expect(champDate).toHaveValue(fr(aujourdhui));
      await expect(champ(mentions, 'Échéance de paiement')).toHaveValue(fr(echeance));
      const enregistrer = bouton(mentions, 'Enregistrer les mentions');
      await expect(enregistrer).toBeDisabled();
      // Date illisible : refus de l'écran, sans requête.
      await champDate.fill('31-02-2026');
      await enregistrer.click();
      await expect(mentions.getByRole('alert')).toHaveText(REFUS_DATES);
      expect(envoisBrouillon).toEqual([]);
      // Date avant la date d'effet : refus du serveur affiché tel quel, rien d'écrit.
      await champDate.fill(fr(decalerJours(effet, -1)));
      const refus = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/brouillon` && r.request().method() === 'PATCH');
      await enregistrer.click();
      expect((await refus).status()).toBe(400);
      await expect(mentions.getByRole('alert')).toHaveText(refusDateAvantEffet(fr(effet)));
      expect(envoisBrouillon).toEqual([{ dateEmission: fr(decalerJours(effet, -1)) }]);
      expect((await facturesDuContrat(contrat.id))[0].dateEmission.slice(0, 10)).toBe(aujourdhui);
      // La date d'effet, au plus tôt : enregistrée ; seule la date de la facture part.
      await champDate.fill(fr(effet));
      const maj = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/brouillon` && r.request().method() === 'PATCH');
      await enregistrer.click();
      expect((await maj).status()).toBe(200);
      expect(envoisBrouillon.at(-1)).toEqual({ dateEmission: fr(effet) });
      await expect(mentions.getByRole('status').filter({ hasText: 'Mentions enregistrées.' })).toBeVisible();
      // Relue par l'API et après le rechargement de l'écran ; période, prestation et montants inchangés.
      const relu = (await facturesDuContrat(contrat.id))[0];
      expect([relu.dateEmission.slice(0, 10), relu.dateEcheance.slice(0, 10), relu.periodeDebut?.slice(0, 10), relu.periodeFin?.slice(0, 10), relu.datePrestation?.slice(0, 10), relu.totalHt, relu.totalTtc])
        .toEqual([effet, echeance, lendemain, terme, effet, 500, 600]);
      await ouvrirFactures(page);
      const ligneRelue = await ligneDe(page, client.raisonSociale, `Période couverte : ${periode}`);
      await expect(ligneRelue.locator('td').nth(2)).toHaveText(fr(effet));
      await bouton(ligneRelue, MENTIONS).click();
      await expect(champ(page.getByRole('region', { name: MENTIONS, exact: true }), 'Date de la facture')).toHaveValue(fr(effet));
      await bouton(page.getByRole('region', { name: MENTIONS, exact: true }), 'Fermer').click();

      // 4. Abandon du brouillon (B4) : l'engagement restant redevient à facturer.
      const titreAbandon = `Abandonner le brouillon (période ${periode})`;
      await bouton(ligneRelue, titreAbandon).click();
      const boite = page.getByRole('dialog', { name: titreAbandon, exact: true });
      await expect(boite.getByText(AIDE_ABANDON, { exact: true })).toBeVisible();
      const motifAbandon = `Brouillon créé pour le parcours K3A3B ${suffixe}`;
      await boite.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true }).fill(motifAbandon);
      const abandon = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/abandon` && r.request().method() === 'POST');
      await bouton(boite, 'Confirmer l’abandon').click();
      expect((await abandon).status()).toBe(200);
      await expect(page.getByText(SUCCES_ABANDON, { exact: true })).toBeVisible();
      const ligneAbandonnee = await ligneDe(page, client.raisonSociale, 'Brouillon abandonné');
      await expect(ligneAbandonnee.locator('td').nth(6)).toHaveText('Abandonnée');
      await expect(bouton(ligneAbandonnee, MENTIONS)).toHaveCount(0);
      // Journal de la facture : création, date modifiée, abandon nommé « engagement restant » avec sa période et le motif.
      const entrees = await lire<{ action: string; detail: string | null }[]>(`/factures/${brouillon.id}/journal`);
      expect(entrees.map((e) => e.action)).toEqual(['CREATION_BROUILLON', 'MODIFICATION_BROUILLON_ECHEANCE', 'ABANDON_BROUILLON']);
      expect(entrees[1].detail).toContain(`${fr(aujourdhui)} → ${fr(effet)}`);
      expect(entrees[2].detail).toBe(`Brouillon abandonné, contrat ${libelle}, engagement restant ${periode} ; motif : ${motifAbandon}`);
      expect((await facturesDuContrat(contrat.id)).map((x) => [x.statut, x.numero, x.totalHt])).toEqual([['ABANDONNEE', null, 500]]);
      // La fiche : pas encore facturé, le bouton revient.
      await ouvrirFiche(page, contrat.id);
      await expect(blocEngagement(page).locator('p').first()).toHaveText(etatEngagement(fr(terme), 'pas encore facturé.'));
      await expect(bouton(blocEngagement(page), BOUTON_PREPARER)).toBeVisible();
      expect((await lire<Echeancier>(`/contrats-recurrents/${contrat.id}/echeancier`)).engagementRestant).toEqual({ terme, facture: null });
      expect((await journal(contrat.id)).map((e) => e.action)[0]).toBe('RESILIATION');
    } finally {
      await envoyer('put', '/company', { optionDebits });
      expect((await lire<{ optionDebits: boolean | null }>('/company')).optionDebits, 'option pour les débits rétablie').toBe(optionDebits);
    }
  });

  test('case « jusqu’au terme » : refus du serveur affiché tel quel pour une entité publique, saisie gardée, rien d’écrit ; décochée par un changement de nature ou d’initiative ; aucune case pour un particulier (régime « Oui » imposé)', async ({ connexion, request, session }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const { envoyer, abonnement, resiliation, journal } = outils(request, session.token);
    const aujourdhui = isoDe(dateDuJour());
    const debut = premierDuMois(aujourdhui, -2);
    const terme = decalerJours(decalerMois(debut, 12), -1);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const ligne = (nom: string) => ({ designation: `Supervision ${nom} K3A3B ${suffixe}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(debut) });
    const publique = await creerClientAvecSiren(request, { Authorization: `Bearer ${session.token}` }, { raisonSociale: `E2E entité publique K3A3B ${suffixe}`, typeClient: 'ENTITE_PUBLIQUE' });
    const contratPublic = await abonnement(publique.id, `Marché K3A3B ${suffixe}`, debut, [ligne('marché')], false);
    const particulier = await envoyer<{ id: string }>('post', '/clients', { raisonSociale: `E2E particulier K3A3B ${suffixe}`, typeClient: 'PARTICULIER' }, 201);
    const contratParticulier = await abonnement(particulier.id, `Abonnement particulier K3A3B ${suffixe}`, debut, [ligne('particulier')]);
    const assistante = await envoyer<{ id: string }>('post', '/users', { email: `k3a3b.refus.${suffixe}@iris.test`, name: `Assistante technique K3A3B refus ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);
    const entreesAvant = (await journal(contratPublic.id)).length;

    const page = await connexion(assistante);
    const envois = ecoute(page, 'POST', new RegExp(`^/api/contrats-recurrents/${contratPublic.id}/resiliation$`));
    await ouvrirFiche(page, contratPublic.id);
    await bouton(page, 'Noter une résiliation').click();
    const f = formulaireNoter(page);
    await f.getByRole('radio', { name: 'Le client', exact: true }).check();
    await listeNature(f).selectOption('ORDINAIRE');
    await caseTerme(f).check();
    // Une autre nature masque la case ; revenir à l'ordinaire la montre décochée (cadrage, périmètre 1).
    await listeNature(f).selectOption('RETRACTATION');
    await expect(caseTerme(f)).toHaveCount(0);
    await listeNature(f).selectOption('ORDINAIRE');
    await expect(caseTerme(f)).not.toBeChecked();
    // « La société » masque la case ; revenir au client la montre décochée.
    await caseTerme(f).check();
    await f.getByRole('radio', { name: 'La société', exact: true }).check();
    await expect(caseTerme(f)).toHaveCount(0);
    await f.getByRole('radio', { name: 'Le client', exact: true }).check();
    await listeNature(f).selectOption('ORDINAIRE');
    await expect(caseTerme(f)).not.toBeChecked();
    // Cochée pour une entité publique : le serveur refuse, son texte est affiché, la saisie reste, rien n'est écrit.
    await caseTerme(f).check();
    const motif = `Fin du marché ${suffixe}`;
    await champReception(f).fill(fr(aujourdhui));
    await champEffet(f).fill(fr(aujourdhui));
    await champMotif(f).fill(motif);
    await listeCanal(f).selectOption('COURRIEL');
    await expect(f).not.toContainText(T7(fr(terme)));
    const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratPublic.id}/resiliation` && r.request().method() === 'POST');
    await bouton(f, 'Noter la résiliation').click();
    expect((await reponse).status()).toBe(400);
    await expect(f.getByRole('alert')).toHaveText(REFUS_ENTITE_PUBLIQUE);
    expect(envois).toEqual([{ dateDemande: fr(aujourdhui), initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: fr(aujourdhui), motif, jusquAuTerme: true, canal: 'COURRIEL' }]);
    await expect(caseTerme(f)).toBeChecked();
    await expect(champMotif(f)).toHaveValue(motif);
    await expect(champEffet(f)).toHaveValue(fr(aujourdhui));
    expect(await resiliation(contratPublic.id)).toEqual([null, null, null, null, false, null]);
    expect(await journal(contratPublic.id)).toHaveLength(entreesAvant);

    // Particulier : régime « Oui » imposé, la case n'est pas proposée ; T7 reste.
    await ouvrirFiche(page, contratParticulier.id);
    await bouton(page, 'Noter une résiliation').click();
    const g = formulaireNoter(page);
    await g.getByRole('radio', { name: 'Le client', exact: true }).check();
    await listeNature(g).selectOption('ORDINAIRE');
    await champEffet(g).fill(fr(aujourdhui));
    await expect(g).toContainText(T7(fr(terme)));
    await expect(caseTerme(g)).toHaveCount(0);
    await expect(g.getByRole('checkbox')).toHaveCount(0);
  });
});
