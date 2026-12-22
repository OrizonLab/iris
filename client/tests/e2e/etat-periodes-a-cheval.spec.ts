import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

// Lot 6 de la passation, « État des périodes à cheval sur la clôture » (réponse de Nelson du 13-12-2026, « E5: A » ; RC-3 de
// l'avis de l'expert-comptable du 12-12-2026 sur #846, section 2.3). Cadrage, point 8 : dans le bloc « Exercice comptable » de la
// page Société, un sous-bloc « État des périodes à cheval sur la clôture » (phrase d'aide, choix de la clôture parmi les
// exercices clos et en cours en JJ-MM-AAAA, bouton « Télécharger l’état (CSV) », fichier etat-periodes-a-cheval-JJ-MM-AAAA.csv) ;
// tests prévus : « téléchargement depuis la page Société par un administrateur, contenu d'une ligne, refus affiché ». Textes des
// refus retenus après le contrôle avant code ; apostrophe typographique (N12).
//
// Données créées par l'API (session de secours), libellés suffixés (base conservée en local) :
//  - exercice en cours saisi par l'API, du 31-12 de l'année précédente au 30-12 de l'année du jour (douze mois) : sa clôture est
//    la seule proposée (aucun exercice clos : l'API refuse une clôture antérieure à aujourd'hui, et une clôture passée figerait
//    les dates de la base partagée, que exercice-comptable.spec.ts efface avant et après chaque parcours) ;
//  - abonnement annuel à échoir du 01-01 de l'année, 100,00 € HT par mois à 20 %, facture de l'année datée du jour de la société
//    (chronologie de la numérotation de la base partagée) et émise : sa ligne du 01-01 au 31-12 déborde d'un jour la clôture du
//    30-12 : « Facturé jusqu’à la clôture, jours après », 364 jours (365 une année bissextile) et 1 jour, « 11 mois + 30/31 » et
//    « 1/31 », 1200,00.
// Le 31-12 (jour de la société), la clôture du 30-12 ne peut plus se saisir (antérieure à aujourd'hui) et aucune facture
// d'échéance datée au plus tard du jour ne peut déborder une clôture d'exercice en cours : les périodes facturées sont des blocs
// civils qui finissent au plus tard le 31-12, et une échéance ne se facture pas avant sa date prévue. Ce jour-là, l'exercice est
// celui du 01-01 au 31-12 et la même ligne, qui finit le jour de la clôture, doit être absente (borne « fin après la clôture » du
// cadrage, point 3) : le fichier ne porte que l'en-tête. Le contenu d'une ligne est vérifié les 364 autres jours.
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; plusieurs fichiers partagent une même base. Ce
// fichier ne dépend d'aucune donnée d'un autre : il efface les dates de l'exercice avant et après chaque parcours, et rétablit
// l'option pour les débits de la société s'il a dû la renseigner.
const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const entete = (token: string) => ({ Authorization: `Bearer ${token}` });
const fr = (jour: string) => `${jour.slice(8, 10)}-${jour.slice(5, 7)}-${jour.slice(0, 4)}`;
const bissextile = (a: number) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;

const TITRE_SOUS_BLOC = 'État des périodes à cheval sur la clôture';
const BOUTON = 'Télécharger l’état (CSV)';
const ENTETE_CSV = 'Nature;Contrat;Type de contrat;Client;Pièce;Date de la pièce;Facture d’origine;Avoir d’annulation;Désignation;Début des jours couverts;Fin des jours couverts;Jours jusqu’à la clôture;Jours après la clôture;Fraction mensuelle jusqu’à la clôture;Fraction mensuelle après la clôture;Montant HT net;Remise HT;Taux de TVA (%);Régularisation';
const REFUS_PAS_UNE_CLOTURE = 'Cette date n’est pas la clôture d’un exercice clos ou en cours.';
const REFUS_SANS_EXERCICE = 'Renseignez d’abord la date de clôture de l’exercice.';

async function appeler(request: APIRequestContext, token: string, methode: 'get' | 'post' | 'put' | 'delete', chemin: string, data?: unknown) {
  const reponse = await request[methode](`${api}${chemin}`, { headers: entete(token), ...(data === undefined ? {} : { data }) });
  return reponse;
}
async function ok<T = Record<string, unknown>>(request: APIRequestContext, token: string, methode: 'get' | 'post' | 'put' | 'delete', chemin: string, data?: unknown, statut = 200): Promise<T> {
  const reponse = await appeler(request, token, methode, chemin, data);
  expect(reponse.status(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBe(statut);
  return reponse.json() as Promise<T>;
}
async function effacerExercices(request: APIRequestContext, token: string) {
  const reponse = await appeler(request, token, 'delete', '/company/exercices');
  // 409 : une clôture est passée dans une base conservée d'un autre jour (rien, dans ce fichier, ne laisse d'exercice clos).
  expect(reponse.status(), `effacement des dates de l’exercice : ${await reponse.text()}`).toBe(200);
}
async function aujourdhuiSociete(request: APIRequestContext, token: string) {
  const societe = await ok<{ fuseauHoraire?: string | null }>(request, token, 'get', '/company');
  const parties = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: societe.fuseauHoraire || 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, p.value]));
  return `${parties.year}-${parties.month}-${parties.day}`;
}
const bloc = (page: Page) => page.getByTestId('exercice-comptable');
const sousBloc = (page: Page) => page.getByTestId('etat-periodes-a-cheval');

test.describe('État des périodes à cheval sur la clôture (page Société)', () => {
  // Parcours sans exercice au départ ni à la fin, option pour les débits rétablie, même en cas d'échec.
  async function preparer(request: APIRequestContext, token: string, parcours: () => Promise<void>) {
    const societe = await ok<{ optionDebits: boolean | null }>(request, token, 'get', '/company');
    await effacerExercices(request, token);
    try {
      if (societe.optionDebits === null) await ok(request, token, 'put', '/company', { optionDebits: false });
      await parcours();
    } finally {
      await effacerExercices(request, token);
      if (societe.optionDebits === null) await ok(request, token, 'put', '/company', { optionDebits: null });
    }
  }

  // Cadrage, point 8, critères « Écran : choix limité aux clôtures des exercices clos et en cours ; téléchargement ; refus
  // affiché » ; critère observable 1 (ligne « Facturé jusqu'à la clôture, jours après », jours et fraction de part et d'autre,
  // montant « 1200,00 »). Lectures écartées : un exercice à venir proposé, une date en AAAA-MM-JJ dans la liste ou le nom du
  // fichier, un montant « 1 200,00 » ou « 1200.00 », un refus du serveur tu ou remplacé par un message générique.
  test('un administrateur choisit la clôture de l’exercice en cours et télécharge l’état ; un refus du serveur s’affiche dans le sous-bloc', async ({ connexion, creerClient, request, session }) => {
    await horsDuPassageDeMinuit();
    const token = session.token;
    const suffixe = Date.now();
    const administrateur = await ok<{ id: string }>(request, token, 'post', '/users', { email: `etat.periodes.${suffixe}@iris.test`, name: `Administrateur état ${suffixe}`, role: 'ADMIN' }, 201);
    await preparer(request, token, async () => {
      const T = await aujourdhuiSociete(request, token);
      const Y = Number(T.slice(0, 4));
      // Voir l'en-tête du fichier : le 31-12, la ligne finit le jour de la clôture et ne doit pas figurer dans l'état.
      const dernierJour = T === `${Y}-12-31`;
      const debut = dernierJour ? `${Y}-01-01` : `${Y - 1}-12-31`;
      const cloture = dernierJour ? `${Y}-12-31` : `${Y}-12-30`;
      const autreCloture = dernierJour ? `${Y + 1}-01-01` : `${Y}-12-31`;
      await ok(request, token, 'put', '/company/exercice-en-cours', { debut: fr(debut), cloture: fr(cloture) });

      // Facture de l'abonnement annuel, datée du jour, émise.
      const clientCree = await creerClient(`Client état ${suffixe}`);
      const libelle = `E2E Contrat état ${suffixe}`;
      const designation = `E2E Abonnement état ${suffixe}`;
      const contrat = await ok<{ id: string }>(request, token, 'post', '/contrats-recurrents', {
        clientId: clientCree.id, type: 'ABONNEMENT', libelle, dateDebut: fr(`${Y}-01-01`), periodiciteFacturationMois: 12, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
        lignes: [{ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(`${Y}-01-01`) }],
      }, 201);
      const apercu = await ok<{ totalHt: number }>(request, token, 'get', `/contrats-recurrents/${contrat.id}/echeances/${Y}-01-01/apercu-facture`);
      expect(apercu.totalHt).toBe(1200);
      const brouillon = await ok<{ id: string }>(request, token, 'post', `/contrats-recurrents/${contrat.id}/echeances/${Y}-01-01/facture`, { dateEmission: fr(T), dateEcheance: fr(T), totalHtAttendu: apercu.totalHt }, 201);
      const emise = await ok<{ numero: string }>(request, token, 'post', `/factures/${brouillon.id}/emettre`, {});
      expect(emise.numero).toBeTruthy();

      const page = await connexion(administrateur);
      const telechargements: string[] = [];
      page.on('download', (d) => telechargements.push(d.suggestedFilename()));
      await page.goto('/societe', { waitUntil: 'networkidle' });
      const etat = sousBloc(page);
      await expect(bloc(page).getByTestId('etat-periodes-a-cheval')).toBeVisible();
      await expect(etat.getByRole('heading', { name: TITRE_SOUS_BLOC })).toBeVisible();
      // Phrase d'aide (cadrage, point 8, et N9) : ce que l'état liste, qu'il ne calcule ni le produit constaté d'avance ni la facture
      // à établir, que les échéances non encore facturées n'y figurent pas, et qu'il faut l'extraire après avoir émis les factures.
      for (const fragment of ['factures d’échéance des contrats récurrents', 'ni produit constaté d’avance ni facture à établir', 'pas encore facturées n’y figurent pas', 'période à terme échu en cours à la clôture', 'après avoir émis les factures datées au plus tard de la clôture']) {
        await expect(etat.getByText(fragment)).toBeVisible();
      }
      // Seule la clôture de l'exercice en cours est proposée, en JJ-MM-AAAA ; l'exercice à venir ne l'est pas.
      const choix = etat.getByLabel('Clôture', { exact: true });
      await expect(choix.locator('option')).toHaveText([fr(cloture)]);
      await choix.selectOption({ label: fr(cloture) });
      await expect(etat.getByRole('alert')).toHaveCount(0);

      const telechargement = page.waitForEvent('download');
      await etat.getByRole('button', { name: BOUTON }).click();
      const fichier = await telechargement;
      expect(fichier.suggestedFilename()).toBe(`etat-periodes-a-cheval-${fr(cloture)}.csv`);
      const contenu = await readFile(await fichier.path() as string, 'utf8');
      expect(contenu.startsWith(`﻿${ENTETE_CSV}\n`)).toBeTruthy();
      // Une ligne du fichier, champ par champ : 364 jours du 01-01 au 30-12 (365 une année bissextile), 1 jour après (le 31-12).
      const joursAvant = bissextile(Y) ? 365 : 364;
      const ligne = [
        'Facturé jusqu’à la clôture, jours après', libelle, 'Abonnement', clientCree.raisonSociale, emise.numero, fr(T), '', '',
        `${designation} du 01-01-${Y} au 31-12-${Y}`, `01-01-${Y}`, `31-12-${Y}`, String(joursAvant), '1', '11 mois + 30/31', '1/31', '1200,00', '0,00', '20', 'Non',
      ].map((champ) => `"${champ}"`).join(';');
      if (dernierJour) expect(contenu).toBe(`\uFEFF${ENTETE_CSV}\n`);
      else expect(contenu.split('\n')).toContain(ligne);
      await expect(etat.getByRole('alert')).toHaveCount(0);

      // Refus du serveur affiché : la clôture de l'exercice en cours change par ailleurs (d'un jour, durée confirmée), l'écran
      // propose encore l'ancienne ; puis les dates sont effacées.
      await ok(request, token, 'put', '/company/exercice-en-cours', { debut: fr(debut), cloture: fr(autreCloture), confirmerDuree: true });
      await etat.getByRole('button', { name: BOUTON }).click();
      await expect(etat.getByRole('alert')).toHaveText(REFUS_PAS_UNE_CLOTURE);
      await effacerExercices(request, token);
      await etat.getByRole('button', { name: BOUTON }).click();
      await expect(etat.getByRole('alert')).toHaveText(REFUS_SANS_EXERCICE);
      await expect(etat.getByRole('button', { name: BOUTON })).toBeEnabled();
      expect(telechargements, 'aucun fichier téléchargé après un refus').toEqual([`etat-periodes-a-cheval-${fr(cloture)}.csv`]);
    });
  });

  // Cadrage, point 8 : le sous-bloc vit dans le bloc « Exercice comptable » ; sans exercice saisi, aucune clôture n'est à proposer.
  test('sans exercice saisi, le sous-bloc de l’état n’est pas affiché', async ({ connexion, request, session }) => {
    const token = session.token;
    const suffixe = Date.now();
    const administrateur = await ok<{ id: string }>(request, token, 'post', '/users', { email: `etat.periodes.vide.${suffixe}@iris.test`, name: `Administrateur état vide ${suffixe}`, role: 'ADMIN' }, 201);
    await preparer(request, token, async () => {
      for (const compte of [administrateur, 'SA' as const]) {
        const page = await connexion(compte);
        await page.goto('/societe', { waitUntil: 'networkidle' });
        await expect(bloc(page).getByText('Date de clôture de l’exercice : non renseignée', { exact: true })).toBeVisible();
        await expect(sousBloc(page)).toHaveCount(0);
        await expect(page.getByText(TITRE_SOUS_BLOC)).toHaveCount(0);
        await expect(page.getByRole('button', { name: BOUTON })).toHaveCount(0);
      }
    });
  });
});
