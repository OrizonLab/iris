import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot K-3a-2b : avoir de la part d'une période facturée au-delà de la date d'effet d'une résiliation (contrats récurrents).
// Décisions appliquées : réponse de Nelson du 22-12-2026 aux cartes de K-3 (issue #995), « La lister jusqu'à son avoir » (la
// période facturée au-delà reste listée jusqu'à l'avoir ; avoir possible à partir de la date d'effet : choix par défaut, à
// confirmer) ; avoirs déjà émis : option recommandée « Seulement ceux que je désigne » (un avoir déjà émis n'est déduit que s'il
// est désigné), codée en attendant la réponse de Nelson à la carte du 23-12-2026, choix par défaut, à confirmer ; avis de l'expert-comptable sur le
// cadrage (QF, exemple E1 : montants au centime, TVA par différence du reste de la facture). Textes de l'écran : choix par défaut
// de Claude Code, à confirmer (client/src/lib/avoirResiliation.ts, client/src/components/AvoirResiliation.tsx).
//
// Parcours critique (montants, avoir émis et figé, droits), dans Chromium :
//  1. exemple E1 de l'avis : abonnement annuel à 87,37 € HT par mois, remise de 8 %, 2026 facturée et émise (964,56 € HT, TVA
//     192,91 €, TTC 1 157,47 €), réglée en entier ; résiliation à l'initiative de la société reçue le 23-05-2026, à effet du
//     23-06-2026. L'assistante technique, hors du périmètre de la facture de l'administration, voit la période listée sans
//     bouton. L'administration ouvre « Créditer la part après la date d’effet » : l'aperçu montre la ligne (part du 24-06-2026
//     au 31-12-2026), 501,03 € HT, TVA 100,20 €, TTC 601,23 € et le trop-perçu de 601,23 €, au format français ; « Émettre
//     l’avoir » envoie la clé d'envoi et le total TTC lu ; le message donne le numéro de l'avoir et son TTC ; la période quitte
//     l'alerte et la ligne figée porte « part après le 23-06-2026 créditée par l’avoir n° … (501,03 € HT) ». Montants : la TVA
//     de 100,20 € écarte celle de la route générique ou calculée sur le crédit (tva(501,03) = 100,21 €, TTC 601,24 €) ; 501,03 €
//     écarte un dû tronqué (avoir 501,04 €), un prorata aux jours de l'année (504,74 €), la date d'effet exclue (503,71 €), un dû
//     sans remise (460,73 €) et l'avoir total (1 157,47 €) ;
//  2. avant la date d'effet (réponse simulée de l'échéancier, voir le test) : l'échéancier dit « possible à partir du » lendemain,
//     sans bouton.
// Données propres au fichier (client, comptes, contrats et factures créés ici) : aucun autre parcours n'en dépend. L'option pour
// les débits, exigée à l'émission (K-1b Q1 A), est posée à « Non » puis rétablie à sa valeur de départ.

const TITRE_ECHEANCIER = 'Échéancier de facturation (prévisionnel)';
const ALERTE = 'Périodes facturées au-delà de la résiliation';
const BOUTON = 'Créditer la part après la date d’effet';
const REGION = 'Avoir de la part après la date d’effet';
const factureeAuDela = (effet: string) => `facturée au-delà de la date d’effet de la résiliation (${effet}). À partir de cette date, créditez la part qui la suit (« Créditer la part après la date d’effet ») ; un brouillon s’abandonne, puis la période raccourcie se facture.`;
const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: TITRE_ECHEANCIER, exact: true }) });
const alerte = (page: Page) => sectionEcheancier(page).getByRole('alert', { name: ALERTE });
const plusJours = (jour: string, n: number) => {
  const [j, m, a] = jour.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + n));
  return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
};
const iso = (jour: string) => jour.split('-').reverse().join('-');

type Api = {
  lire: <T>(path: string) => Promise<T>;
  envoyer: <T>(methode: 'post' | 'put', path: string, data?: object, attendu?: number) => Promise<T>;
};
function outilsApi(request: APIRequestContext, token: string): Api {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    lire: async <T>(path: string) => {
      const reponse = await request.get(`${api}${path}`, { headers });
      expect(reponse.ok(), `GET ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      return reponse.json() as Promise<T>;
    },
    envoyer: async <T>(methode: 'post' | 'put', path: string, data?: object, attendu = 200) => {
      const reponse = await request[methode](`${api}${path}`, { headers, data });
      expect(reponse.status(), `${methode.toUpperCase()} ${path} : ${await reponse.text()}`).toBe(attendu);
      return reponse.json() as Promise<T>;
    },
  };
}
type Facture = { id: string; numero: string | null; statut: string; totalHt: number; totalTva: number; totalTtc: number };
type Contrat = { id: string; libelle: string };

// Abonnement annuel à échoir, une ligne au prix mensuel donné, sans engagement, client professionnel.
const abonnementAnnuel = (a: Api, clientId: string, libelle: string, designation: string, { dateDebut, prix, tauxRemise, preavisMois }: { dateDebut: string; prix: string; tauxRemise: string | null; preavisMois: number }) =>
  a.envoyer<Contrat>('post', '/contrats-recurrents', {
    clientId, type: 'ABONNEMENT', libelle, dateDebut, periodiciteFacturationMois: 12, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise, preavisMois, regimeConsommateur: false,
    lignes: [{ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut }],
  }, 201);
// Facture de l'échéance créée au total de son aperçu, datée du jour de la société, puis émise.
async function factureEmise(a: Api, contratId: string, debutIso: string, totalHt: number): Promise<Facture> {
  const apercu = await a.lire<{ totalHt: number }>(`/contrats-recurrents/${contratId}/echeances/${debutIso}/apercu-facture`);
  expect(apercu.totalHt, 'total HT de l’aperçu de la facture de l’échéance').toBe(totalHt);
  const brouillon = await a.envoyer<Facture>('post', `/contrats-recurrents/${contratId}/echeances/${debutIso}/facture`, { dateEmission: dateDuJour(), dateEcheance: dateDuJour(), totalHtAttendu: apercu.totalHt }, 201);
  return a.envoyer<Facture>('post', `/factures/${brouillon.id}/emettre`);
}
async function ouvrirFiche(page: Page, contratId: string) {
  const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/echeancier`);
  await page.goto(`/contrats-recurrents/${contratId}`, { waitUntil: 'networkidle' });
  expect((await lecture).status()).toBe(200);
  await expect(sectionEcheancier(page)).toBeVisible();
}
// Textes affichés, nœud par nœud : le textContent d'une section colle les cellules voisines (« 31-12-2026 » suivi de
// « 01-01-2026 » s'y lirait « …202601-01-2026 », faux air de date ISO).
const textesAffiches = (portee: Locator) => portee.evaluate((racine) => {
  const textes: string[] = [];
  const parcours = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
  for (let n = parcours.nextNode(); n; n = parcours.nextNode()) if (n.textContent?.trim()) textes.push(n.textContent);
  return textes;
});
// Rangées du tableau des lignes de l'aperçu : désignation, TVA, total HT, telles qu'affichées.
const lignesAvoir = (region: Locator) => region.getByRole('table', { name: 'Lignes de l’avoir' }).locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent ?? '')));

test('facture réglée au-delà de la date d’effet (E1) : l’administration crédite la part après le 23-06-2026 depuis la fiche ; aperçu 501,03 € HT, TVA 100,20 €, TTC 601,23 € et trop-perçu, avoir émis au même montant, période retirée de l’alerte et ligne figée créditée ; l’assistante technique, hors du périmètre de la facture, n’a pas le bouton', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const a = outilsApi(request, session.token);
  const optionDebits = (await a.lire<{ optionDebits: boolean | null }>('/company')).optionDebits;
  try {
    await a.envoyer('put', '/company', { optionDebits: false });
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`avoir de résiliation ${suffixe}`);
    const designation = `Télésurveillance annuelle K3A2B ${suffixe}`;
    const contrat = await abonnementAnnuel(a, client.id, `Abonnement annuel résilié K3A2B ${suffixe}`, designation, { dateDebut: '01-01-2026', prix: '87.37', tauxRemise: '8', preavisMois: 1 });
    // 87,37 × 12 × 0,92 = 964,5648 → 964,56 € HT ; TVA 192,91 € ; TTC 1 157,47 €.
    const facture = await factureEmise(a, contrat.id, '2026-01-01', 964.56);
    expect([facture.statut, Boolean(facture.numero), facture.totalHt, facture.totalTva, facture.totalTtc]).toEqual(['EMISE', true, 964.56, 192.91, 1157.47]);
    await a.envoyer('post', '/reglements', {
      clientId: client.id, dateReglement: dateDuJour(), montant: 1157.47, moyen: 'VIREMENT', reference: `VIR-K3A2B-${suffixe}`, affectations: [{ factureId: facture.id, montant: 1157.47 }],
    }, 201);
    expect((await a.lire<{ solde: { resteDu: number } }>(`/factures/${facture.id}/reglements`)).solde.resteDu, 'facture réglée en entier').toBe(0);
    const note = await a.envoyer<{ avertissements: string[] }>('post', `/contrats-recurrents/${contrat.id}/resiliation`, {
      dateDemande: '23-05-2026', initiative: 'SOCIETE', nature: 'ORDINAIRE', dateEffet: '23-06-2026', motif: `Fin du service du parcours ${suffixe}`,
      // Lot K-3b-3 : canal obligatoire (option recommandée appliquée, choix par défaut, à confirmer) ; une lettre recommandée
      // prouve la réception : aucun avertissement de canal ne s'ajoute à celui de la période facturée.
      canal: 'LETTRE_RECOMMANDEE',
    });
    expect(note.avertissements).toEqual(['Une période est déjà facturée au-delà de la date d’effet : à partir du 23-06-2026, créditez la part qui suit cette date depuis la fiche du contrat (« Créditer la part après la date d’effet »), ou abandonnez son brouillon puis facturez la période raccourcie.']);

    // L'assistante technique : la facture de l'administration est hors de son poste ; la période est listée, sans numéro ni bouton.
    const assistante = await a.envoyer<{ id: string }>('post', '/users', { email: `k3a2b.at.${suffixe}@iris.test`, name: `Assistante technique K3A2B ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);
    const pageAssistante = await connexion(assistante);
    await ouvrirFiche(pageAssistante, contrat.id);
    await expect(alerte(pageAssistante)).toHaveText(`Période du 01-01-2026 au 31-12-2026 ${factureeAuDela('23-06-2026')}`);
    await expect(sectionEcheancier(pageAssistante).getByRole('button', { name: BOUTON })).toHaveCount(0);

    // L'administration : la période, sa facture nommée et le bouton.
    const page = await connexion('SA');
    await ouvrirFiche(page, contrat.id);
    await expect(alerte(page).locator('p').first()).toHaveText(`Période du 01-01-2026 au 31-12-2026 (${facture.numero}) ${factureeAuDela('23-06-2026')}`);
    const bouton = alerte(page).getByRole('button', { name: `${BOUTON} (facture ${facture.numero})`, exact: true });
    await expect(bouton).toHaveText(`${BOUTON} (${facture.numero})`);
    await expect(bouton).toHaveAttribute('aria-expanded', 'false');

    // Aperçu calculé par le serveur, affiché tel quel (format français, dates JJ-MM-AAAA).
    const lectureApercu = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${facture.id}/avoir-resiliation` && r.request().method() === 'GET');
    await bouton.click();
    expect((await lectureApercu).status()).toBe(200);
    await expect(bouton).toHaveAttribute('aria-expanded', 'true');
    const region = page.getByRole('region', { name: REGION });
    await expect(region.getByRole('heading', { name: `${REGION} (facture ${facture.numero})`, exact: true })).toBeVisible();
    await expect(region).toContainText('Date d’effet de la résiliation : 23-06-2026. L’avoir crédite ce qui a été facturé après cette date, recalculé comme une facture de la période raccourcie.');
    expect(await lignesAvoir(region)).toEqual([[
      `${designation} du 01-01-2026 au 31-12-2026 : part du 24-06-2026 au 31-12-2026, après la date d’effet de la résiliation (23-06-2026)`, '20 %', '501,03 €',
    ]]);
    await expect(region.locator('[aria-label="Totaux de l’avoir"] p')).toHaveText(['Total HT : 501,03 €', 'TVA 20 % sur 501,03 € : 100,20 €', 'TVA totale : 100,20 €', 'Total TTC : 601,23 €']);
    await expect(region.getByText('Trop-perçu à rembourser au client après l’avoir : 601,23 €.', { exact: true })).toBeVisible();
    // Aucun avoir antérieur : ni liste à désigner, ni avertissement.
    await expect(region.locator('fieldset')).toHaveCount(0);
    expect((await textesAffiches(region)).filter((t) => /\d{4}-\d{2}-\d{2}|\d+\.\d{2}\s?€|100,21|601,24|1\s?157,47/.test(t))).toEqual([]);

    // Émission : clé d'envoi tirée à l'ouverture, aucun avoir désigné, total TTC lu dans l'aperçu.
    const emission = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${facture.id}/avoir-resiliation` && r.request().method() === 'POST');
    await region.getByRole('button', { name: 'Émettre l’avoir', exact: true }).click();
    const reponse = await emission;
    expect(reponse.status(), await reponse.text()).toBe(201);
    const corps = reponse.request().postDataJSON() as { cleEnvoi: string; avoirsDesignes: string[]; totalTtcAttendu: number };
    expect([corps.avoirsDesignes, corps.totalTtcAttendu]).toEqual([[], 601.23]);
    expect(corps.cleEnvoi).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    const resultat = await reponse.json() as { avoir: Facture & { type: string; factureOrigineId: string }; sansAvoir: boolean; echeancesCreditees: number };
    expect([resultat.sansAvoir, resultat.echeancesCreditees, resultat.avoir.type, resultat.avoir.statut, resultat.avoir.factureOrigineId, resultat.avoir.totalHt, resultat.avoir.totalTva, resultat.avoir.totalTtc])
      .toEqual([false, 1, 'AVOIR', 'EMISE', facture.id, 501.03, 100.2, 601.23]);
    expect(resultat.avoir.numero).toBeTruthy();
    const numeroAvoir = resultat.avoir.numero!;

    // Après l'émission : message, aperçu fermé, période retirée de l'alerte, ligne figée créditée.
    await expect(sectionEcheancier(page).getByRole('status')).toHaveText(`Avoir n° ${numeroAvoir} émis : 601,23 € TTC. Il se retrouve dans Factures.`);
    await expect(page.getByRole('region', { name: REGION })).toHaveCount(0);
    await expect(alerte(page)).toHaveCount(0);
    await expect(sectionEcheancier(page).getByRole('button', { name: BOUTON })).toHaveCount(0);
    const ligneFigee = sectionEcheancier(page).locator('tbody li').filter({ hasText: designation });
    await expect(ligneFigee).toContainText(`part après le 23-06-2026 créditée par l’avoir n° ${numeroAvoir} (501,03 € HT)`);
    expect((await textesAffiches(sectionEcheancier(page))).filter((t) => /\d{4}-\d{2}-\d{2}|T\d{2}:\d{2}|null|undefined/.test(t))).toEqual([]);

    // Relu par l'API : trop-perçu de 601,23 € à rembourser, plus aucune période facturée au-delà.
    expect((await a.lire<{ solde: { resteDu: number } }>(`/factures/${facture.id}/reglements`)).solde.resteDu, 'trop-perçu').toBe(-601.23);
    expect((await a.lire<{ periodesFactureesAuDelaResiliation: unknown[] }>(`/contrats-recurrents/${contrat.id}/echeancier`)).periodesFactureesAuDelaResiliation).toEqual([]);
    // Fiche rouverte : la mention reste, sans alerte.
    await ouvrirFiche(page, contrat.id);
    await expect(alerte(page)).toHaveCount(0);
    await expect(sectionEcheancier(page).locator('tbody li').filter({ hasText: designation })).toContainText(`part après le 23-06-2026 créditée par l’avoir n° ${numeroAvoir} (501,03 € HT)`);
  } finally {
    await a.envoyer('put', '/company', { optionDebits });
    expect((await a.lire<{ optionDebits: boolean | null }>('/company')).optionDebits, 'option pour les débits rétablie').toBe(optionDebits);
  }
});

// Avant la date d'effet, l'échéancier dit à partir de quel jour l'avoir est possible, sans bouton (avoir à partir de la date
// d'effet : choix par défaut, à confirmer). Réponse simulée (comme le scénario 4 du parcours de la facture d'une échéance) : le serveur du parcours tourne au jour
// réel, et un 30-12 ou un 31-12 aucune période civile facturée ne finit après le lendemain (une facture ne se date pas avant le
// début de sa période) ; le refus du serveur avant l'effet est éprouvé sous une horloge figée par
// server/tests/contrats-recurrents-avoir-resiliation.test.mjs. Ici, un vrai contrat résilié dont la période facturée dépasse la date
// d'effet ; l'échéancier relu du serveur (avoir possible) est rendu avec « possible » faux et la date du lendemain.
test('avant la date d’effet : l’échéancier dit à partir de quel jour l’avoir est possible, sans bouton (réponse simulée de l’échéancier)', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const a = outilsApi(request, session.token);
  const optionDebits = (await a.lire<{ optionDebits: boolean | null }>('/company')).optionDebits;
  try {
    await a.envoyer('put', '/company', { optionDebits: false });
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const demain = plusJours(dateDuJour(), 1);
    const client = await creerClient(`avoir avant l’effet ${suffixe}`);
    const contrat = await abonnementAnnuel(a, client.id, `Abonnement résilié avant l’effet K3A2B ${suffixe}`, `Supervision K3A2B ${suffixe}`, { dateDebut: '01-01-2025', prix: '100', tauxRemise: null, preavisMois: 1 });
    const facture = await factureEmise(a, contrat.id, '2025-01-01', 1200);
    await a.envoyer('post', `/contrats-recurrents/${contrat.id}/resiliation`, { dateDemande: '10-02-2025', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '17-03-2025', motif: `Résiliation du parcours ${suffixe}`, canal: 'LETTRE_RECOMMANDEE' });

    const page = await connexion('SA');
    await page.route(`**/api/contrats-recurrents/${contrat.id}/echeancier`, async (route) => {
      const reponse = await route.fetch();
      const corps = await reponse.json() as { periodesFactureesAuDelaResiliation: { factures: { id: string | null; avoirResiliation: { aPartirDu: string; possible: boolean } | null }[] }[] };
      // Réponse réelle d'abord : la facture de la période, avoir possible depuis la date d'effet.
      expect(corps.periodesFactureesAuDelaResiliation.map((p) => p.factures.map((f) => [f.id, f.avoirResiliation]))).toEqual([[[facture.id, { aPartirDu: '2025-03-17', possible: true }]]]);
      for (const p of corps.periodesFactureesAuDelaResiliation) for (const f of p.factures) f.avoirResiliation = { aPartirDu: iso(demain), possible: false };
      await route.fulfill({ response: reponse, json: corps });
    });
    await ouvrirFiche(page, contrat.id);
    await expect(alerte(page).locator('p')).toHaveText([
      `Période du 01-01-2025 au 31-12-2025 (${facture.numero}) ${factureeAuDela('17-03-2025')}`,
      `Facture ${facture.numero} : Avoir de la part après la date d’effet possible à partir du ${demain}.`,
    ]);
    await expect(sectionEcheancier(page).getByRole('button', { name: BOUTON })).toHaveCount(0);
  } finally {
    await a.envoyer('put', '/company', { optionDebits });
    expect((await a.lire<{ optionDebits: boolean | null }>('/company')).optionDebits, 'option pour les débits rétablie').toBe(optionDebits);
  }
});
