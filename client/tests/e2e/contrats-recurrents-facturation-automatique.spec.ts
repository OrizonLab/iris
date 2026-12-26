import { randomInt } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-2b (PR #984) : écrans de la facturation automatique des contrats récurrents (serveur : K-2a, #981).
// Réponses de Nelson du 22-12-2026 aux cartes du cadrage de K-2 (#980), mot pour mot : « Préparer et émettre » (07:06:41 UTC),
// « Le jour de la date prévue » (07:06:48), « La date du jour de l'émission » (07:07:01), « Tous les contrats récurrents »
// (07:07:06), « Les lister, à facturer à la main » (07:07:11). Choix par défaut de K-2b, à confirmer (corps de la PR) : C1 (la
// section suit la liste des contrats récurrents ; l'alerte seule s'affiche aussi en tête de l'écran « Factures ») ; C2 (l'activation
// demande une confirmation après le texte qui dit ce qu'elle déclenche ; la désactivation n'en demande pas) ; C4 (« transmettre »,
// « par le canal exigé pour ce client », jamais « envoyer par courriel ») ; réglage par l'administration, état et passage lancé à
// la main par l'administration et l'assistante technique (gardes de GET /api/contrats-recurrents/facturation-automatique ; C6 de
// K-2a).
//
// Parcours critique (factures émises et leurs montants, droits), dans Chromium. Le serveur des parcours tourne avec
// FACTURATION_AUTOMATIQUE=0 (playwright.config.ts) : aucun passage automatique, et la section le dit une fois le réglage actif.
// Données créées par l'API, libellés suffixés (base conservée entre deux passages). Les dates se déduisent du jour de la
// société (Europe/Paris, dateDuJour) : le parcours ne dépend pas de la date réelle.
//  - Contrat « du jour » : abonnement mensuel à échoir commencé aujourd'hui (J), une ligne de 30 × (jours du mois × 41,15 €) HT
//    par mois, TVA 20 % ; sa période du J à la fin du mois est due aujourd'hui (date prévue = début de période, à échoir). Prix
//    choisi pour que le prorata des jours du mois tombe juste : HT = 30 × 41,15 × jours couverts = jours couverts × 1 234,50 €,
//    TVA = HT × 20 % exacte (HT multiple de 5 centimes), TTC = jours couverts × 1 481,40 € (au moins 1 481,40 € : séparateur
//    des milliers toujours présent). Lectures écartées par l'attendu du TTC : le HT affiché comme TTC (jours couverts ×
//    1 234,50 €) ; le mois entier sans prorata (jours du mois × 1 481,40 €, égal seulement un 1er du mois) ; le prix unitaire ; le
//    point décimal, une seule décimale ou l'absence de séparateur des milliers.
//  - Contrat « d'avant » : abonnement mensuel à échoir commencé le premier jour du mois précédent, 2 × 617,25 € HT par mois : sa
//    période du mois précédent (mois entier : 1 234,50 € HT) est prévue avant le jour d'activation (aujourd'hui) et reste « À
//    facturer à la main ». Lectures écartées : le TTC (1 481,40 €) ou le prix unitaire (617,25 €) affichés comme total HT.
//  - Contrat « refusé » (R-984-2 de l'avis de l'expert-comptable sur #984) : comme le contrat du jour, pour un second client,
//    désactivé après l'activation ; le passage refuse sa période (« Client introuvable. », C5 de K-2a), qui reste due.
// Étapes :
//  1. l'administration voit, sous la liste, la section « Facturation automatique » et son en-tête « Une fois activée, … »
//     (N-984-2) : « Désactivée. », « Lancer la facturation maintenant » inactif, les deux périodes « À facturer à la main » ;
//  2. « Activer… » montre le texte d'activation (N-984-1, N-984-3, N-984-4) et la note du minuteur arrêté (N-984-1) sans rien
//     enregistrer (« Annuler » les referme) ; « Confirmer l'activation » donne « Activée depuis le JJ-MM-AAAA. », la note du
//     minuteur arrêté, « Désactiver » ; les périodes du jour deviennent « Facturée par Iris au prochain jour ouvré » ;
//  3. « Lancer la facturation maintenant » émet la facture de la période du jour, au nom d'Iris, datée du jour : elle apparaît
//     dans « Factures émises par Iris à transmettre au client » (numéro, date, client, contrat, TTC au format français), sous la
//     note de R-984-1, et quitte les « Périodes dues sans facture » ; la période refusée y reste, « Refusée au dernier passage :
//     corrigez la cause ; Iris la reprend chaque jour ouvré », et figure, en JJ-MM-AAAA avec son motif, sous le titre des refus de
//     R-984-2 ; la période d'avant reste « À facturer à la main » ; un envoi enregistré fait sortir la facture de la liste ;
//  4. l'assistante technique voit la section et « Lancer la facturation maintenant », sans « Activer… » ni « Désactiver » ;
//     le directeur voit le réglage (« Désactiver ») et le passage, comme l'administration ;
//  5. « Désactiver », sans confirmation : « Désactivée. », passage inactif, la période refusée de nouveau « À facturer à la
//     main » ; le journal d'administration dit « Facturation automatique depuis : désactivée » → « … : JJ-MM-AAAA » et l'inverse ;
//  6. un technicien n'a ni l'écran (retour à l'accueil, aucune lecture de l'état) ni la route (403).
// État partagé (les autres parcours partagent la base) : le réglage est remis à vide à la fin, l'option pour les débits de la
// société rétablie, et chaque facture émise par Iris encore à transmettre reçoit un envoi enregistré (sinon l'alerte des factures
// non transmises s'afficherait le lendemain sur une base conservée ; seul ce parcours lance la facturation automatique).
//
// Lot K-2c (PR #986) : réponses de Nelson du 22-12-2026 « Le jour ouvré suivant » (10:32:22 UTC) et « Ne pas l'émettre, la
// lister » (10:32:11 UTC, signal du brouillon) ; décision Q-981-4 (conservation) hors de ce parcours. Adaptations :
//  - calendrier : le parcours ne dépend pas du jour où il tourne (consigne de Claude Code) : tous les jours ouvrés et aucun jour
//    férié retenu au départ, calendrier d'origine rétabli à la fin ; l'écran le dit (depuis le lot J-1 : « Jours ouvrés de la
//    société : tous les jours, hors jours fériés retenus (aucun). La facturation automatique n’émet rien un jour non ouvré ; le
//    planning grise ces jours. », suivi en lecture de « Réglés par l’administration (Administration → Calendrier). »). Le jour non
//    ouvré a son propre parcours (contrats-recurrents-jours-ouvres.spec.ts) ;
//  - clients « Association » (et non « B2B France ») pour les contrats facturés : un brouillon « B2B France » porte, dans la base
//    des parcours, le signal des données de la facture électronique (identité de la société et adresse de facturation
//    électronique du client non saisies), et K-2c ne l'émet plus ;
//  - contrat « refusé » : refusé pour un signal du brouillon (client « B2B UE » dont le site de facturation est en France, signal
//    du type et du pays), motif « Iris n’émet pas une facture dont le brouillon porte un signal ; à corriger : … », sans
//    facture ni numéro ; il reste « Refusée au dernier passage » (R-984-2) ;
//  - contrat « désactivé » : son client est désactivé après l'activation ; le passage refuse sa période sous le motif du client
//    désactivé (texte du code, MOTIF_CLIENT_DESACTIVE) et l'écran dit « Client désactivé : réactivez-le pour la facturer » (et
//    non « Refusée… Iris la reprend chaque jour ouvré », faux tant que le client reste désactivé) ;
//  - en-tête et texte d'activation de K-2c ; titre des refus une fois la facturation désactivée (N6 de #985) ; période d'un seul
//    jour écrite « le JJ-MM-AAAA » (le dernier jour du mois, la période du jour n'a qu'un jour : le parcours en dépendait).
//  - textes de l'avis de l'expert-comptable sur #986 : texte d'activation (procédure écrite, phrase du signal : N-986-9) ; texte
//    du calendrier (« La facturation automatique n’émet… » : N-986-4) ; motif du client désactivé (N-986-6) ; motif d'un signal
//    (N-986-7) ; « au prochain jour ouvré » et « chaque jour ouvré » (N-986-8). Lectures écartées : les textes d'avant l'avis.

type Facture = { id: string; numero: string | null; statut: string; type: string; contratRecurrentId: string | null; totalHt: number; totalTva: number; totalTtc: number; dateEmission: string; createdById: string; creeParType: string; echeanceDebut: string | null };
type FactureATransmettre = { id: string; numero: string | null; dateEmission: string; client: { id: string; raisonSociale: string }; contrat: { id: string; libelle: string } | null; totalTtc: number; enRetard: boolean };
type PeriodeSansFacture = { contrat: { id: string }; periodeDebut: string; dateFacturationPrevue: string; statutFacturation: string; totalHt: number; avantActivation: boolean; repriseAutomatique: boolean; clientDesactive: boolean };
type Calendrier = { joursOuvres: number[]; joursFeries: string[] };
type Etat = { facturationAutomatiqueDepuis: string | null; minuteurActif: boolean; alerte: string | null; facturesAEnvoyer: FactureATransmettre[]; periodesSansFacture: PeriodeSansFacture[]; jourOuvre: boolean; prochainJourOuvre: string | null; calendrier: Calendrier };

const COMPTE_SYSTEME = { id: '00000000-0000-4000-8000-000000000001', type: 'SYSTEME' };
// Textes de l'écran (client/src/lib/facturationAutomatique.ts et components/FacturationAutomatique.tsx), mot pour mot ; ceux de
// l'avis de l'expert-comptable sur #984 : en-tête (N-984-2), texte d'activation (N-984-1, N-984-3, N-984-4), note de la liste des
// factures à transmettre (R-984-1, seul texte de la section qui parle de courriel), suite d'une période refusée et titre des refus
// (R-984-2).
// Lot K-2c : en-tête et texte d'activation disent les jours ouvrés (« Le jour ouvré suivant ») et le refus d'un brouillon qui
// porte un signal (« Ne pas l'émettre, la lister ») ; le texte d'activation s'ouvre sur la procédure écrite et nomme les signaux
// (N-986-9 de l'avis sur #986). Lectures écartées : les textes de K-2b (« chaque jour », sans jour ouvré) ; le texte
// d'activation d'avant l'avis sur #986 (sans procédure écrite ; « Une facture dont le brouillon porte un signal à vérifier
// n’est pas émise : sa période est listée parmi les refus. »).
const EN_TETE = 'Une fois activée, Iris crée et émet chaque jour ouvré la facture de chaque période dont la date prévue est arrivée, depuis le jour d’activation ; une période prévue un jour non ouvré est facturée le jour ouvré suivant. Iris n’envoie rien : chaque facture émise se transmet au client le jour même, par le canal exigé pour ce client.';
const TEXTE_ACTIVATION = 'Avant d’activer, adoptez une procédure écrite : qui transmet les factures chaque jour ouvré, et qui traite les périodes refusées. Une fois activée, Iris crée et émet, les jours ouvrés, la facture de chaque période dont la date prévue arrive à partir d’aujourd’hui : en général dans les 15 minutes pour celles du jour si c’est un jour ouvré, puis chaque jour ouvré vers minuit, ou quand un passage est lancé ici. Une période prévue un jour non ouvré est facturée le jour ouvré suivant, à la date de ce jour. Iris n’émet pas la facture d’une période dont le brouillon porterait un signal à vérifier (lieu des travaux, type de client et pays, données de la facture électronique) : il n’en garde rien et liste la période parmi les refus, chaque jour ouvré jusqu’à correction. Le journal en donne pour auteur le compte « Iris (automatique) ». Les périodes prévues avant aujourd’hui restent à facturer à la main. Une facture émise ne se modifie plus : une erreur se corrige par un avoir et, au besoin, une nouvelle facture. Chaque facture se transmet au client le jour même, par le canal exigé pour ce client.';
// Calendrier du parcours (tous les jours ouvrés, aucun jour férié), tel que l'écran le dit (CalendrierSociete.tsx). Lot J-1 (#1065 ;
// cadrage de Claude Code) : la facturation automatique l'affiche en lecture pour tous, administration comprise (il se règle dans
// Administration → Calendrier, seul éditeur).
const TEXTE_CALENDRIER = 'Jours ouvrés de la société : tous les jours, hors jours fériés retenus (aucun). La facturation automatique n’émet rien un jour non ouvré ; le planning grise ces jours.';
const REGLES_PAR_ADMINISTRATION = ' Réglés par l’administration (Administration → Calendrier).';
const NOTE_MINUTEUR = 'La facturation automatique est arrêtée sur ce serveur : seules les facturations lancées ici s’exécutent.';
// Lot K-2d : note de la liste, texte de N-989-1 de l'avis de l'expert-comptable sur #989 (cinq canaux, entité publique par Chorus
// Pro), mot pour mot ; il remplace celui de l'avis sur #986 (section 7, point 6, quatre canaux), venu remplacer celui de R-984-1.
const NOTE_TRANSMISSION = 'Une facture sort de cette liste dès que sa transmission est enregistrée : envoi par courriel depuis l’écran Factures, ou transmission notée ici avec sa date et son canal (plateforme agréée, Chorus Pro, courrier, remise en main propre, courriel envoyé hors d’Iris). Le courriel ne convient qu’à un client qui peut recevoir ses factures par courriel ; une facture à un client assujetti établi en France se transmet par une plateforme agréée à partir de la date d’obligation de la société, et une facture à une entité publique, par Chorus Pro.';
const TITRE_FACTURES = 'Factures émises par Iris à transmettre au client';
const TITRE_PERIODES = 'Périodes dues sans facture';
const TITRE_PERIODES_REFUSEES = 'Périodes refusées : corrigez la cause ; Iris les reprend chaque jour ouvré, ou facturez-les à la main';
// Titre des mêmes refus une fois la facturation automatique désactivée (N6 de #985, lot K-2c).
const TITRE_PERIODES_REFUSEES_DESACTIVEE = 'Périodes refusées au dernier passage : la facturation automatique est désactivée, facturez-les à la main';
const A_LA_MAIN = 'À facturer à la main';
const PAR_IRIS = 'Facturée par Iris au prochain jour ouvré';
const REFUSEE = 'Refusée au dernier passage : corrigez la cause ; Iris la reprend chaque jour ouvré';
// Lot K-2c : période d'un client désactivé, ni facturée ni reprise avant sa réactivation (suitePeriode), et motif de son refus
// au passage (serveur, MOTIF_CLIENT_DESACTIVE, texte du code). Lecture écartée : « Client introuvable. » (motif de K-2a).
const CLIENT_DESACTIVE = 'Client désactivé : réactivez-le pour la facturer';
const MOTIF_CLIENT_DESACTIVE = 'Client désactivé : réactivez-le pour qu’Iris facture cette période ; une prestation due se facture sans attendre.';
// Signal du type et du pays d'un client « B2B UE » dont le site de facturation est en France (enTete.ts, signalTypePays), et
// motif du refus d'une période dont le brouillon le porte (lot K-2c, signalDuBrouillon).
const SIGNAL_UE_FRANCE = 'Type de client « B2B UE » et pays du site de facturation « France » incohérents : vérifiez la fiche client avant d’émettre.';
const MOTIF_SIGNAL = `Iris n’émet pas une facture dont le brouillon porte un signal ; à corriger : ${SIGNAL_UE_FRANCE}`;
// Alerte des factures non transmises le jour de leur émission (serveur, alerteFacturationAutomatique ; R-981-5, C4).
const ALERTE_SINGULIER = 'Une facture émise par Iris n’a pas été transmise au client le jour de son émission : transmettez-la sans attendre, par le canal exigé pour ce client.';

const pad = (n: number) => String(n).padStart(2, '0');
const enJour = (d: Date) => `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
const isoDe = (jjmmaaaa: string) => `${jjmmaaaa.slice(6, 10)}-${jjmmaaaa.slice(3, 5)}-${jjmmaaaa.slice(0, 2)}`;
// Montant au format français des documents : séparateur des milliers, virgule, deux décimales, « € » (espaces insécables lues
// comme des espaces par les comparaisons de texte de Playwright, qui normalisent les blancs).
const euros = (centimes: number) => `${String(Math.floor(centimes / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${pad(centimes % 100)} €`;
// Prix saisi : « 1275,65 » (virgule décimale, comme à la saisie).
const saisie = (centimes: number) => `${Math.floor(centimes / 100)},${pad(centimes % 100)}`;
// Nom d'un compte lu tel quel dans une expression régulière.
const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const section = (page: Page) => page.getByRole('region', { name: 'Facturation automatique' });
const bloc = (page: Page, titre: string) => section(page).locator('div', { has: page.getByRole('heading', { level: 3, name: titre, exact: true }) });
// Période écrite comme l'écran (periodeLisible) : « le JJ-MM-AAAA » pour un seul jour (période du jour un dernier jour du mois).
const periodeTexte = (du: string, au: string) => (du === au ? `le ${du}` : `du ${du} au ${au}`);
const rangPeriode = (page: Page, libelle: string, du: string, au: string) => bloc(page, TITRE_PERIODES).locator('li')
  .filter({ has: page.getByRole('link', { name: libelle, exact: true }) }).filter({ hasText: periodeTexte(du, au) });
const rangFacture = (page: Page, libelle: string) => bloc(page, TITRE_FACTURES).locator('li').filter({ hasText: libelle });
// Second élément d'une facture à transmettre : le TTC, puis (lot K-2d) le bouton « Noter la transmission » de la facture.
const montantFacture = (rang: Locator) => rang.locator(':scope > span').nth(1);
const NOTER = 'Noter la transmission';
// Rang d'une période : [contrat · client · période, date prévue · statut], puis [montant, suite].
async function attendrePeriode(rang: Locator, texte: string, montant: string, suite: string) {
  await expect(rang).toHaveCount(1);
  await expect(rang.locator(':scope > span').first()).toHaveText(texte);
  await expect(rang.locator(':scope > span').nth(1).locator('span')).toHaveText([montant, suite]);
}

test('facturation automatique : l’administration active le réglage après le texte d’activation, lance la facturation, retrouve la facture émise par Iris à transmettre (TTC au format français), la période refusée pour un signal du brouillon « Refusée au dernier passage », sans facture ni numéro, celle d’un client désactivé à réactiver et la période d’avant l’activation à facturer à la main, puis désactive ; l’assistante technique voit la section et lance sans régler ; un technicien n’a pas l’écran', async ({ connexion, request, session }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'post' | 'put' | 'delete', path: string, data?: object, statut?: number) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    if (statut) expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(statut);
    else expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const lire = async <T>(path: string) => {
    const reponse = await request.get(`${api}${path}`, { headers });
    expect(reponse.ok(), `${path} : ${reponse.status()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };

  // --- Jours et montants (voir l'en-tête) ---
  const aujourdhui = dateDuJour();
  const [jj, mm, aaaa] = aujourdhui.split('-').map(Number);
  const joursDuMois = new Date(Date.UTC(aaaa, mm, 0)).getUTCDate();
  const finDuMois = enJour(new Date(Date.UTC(aaaa, mm, 0)));
  const debutMoisPrecedent = enJour(new Date(Date.UTC(aaaa, mm - 2, 1)));
  const finMoisPrecedent = enJour(new Date(Date.UTC(aaaa, mm - 1, 0)));
  const couverts = joursDuMois - jj + 1;
  const parJour = 4115; // 41,15 € par jour du mois, pour chacune des 30 unités
  const htJour = 30 * couverts * parJour; // centimes
  const tvaJour = htJour / 5; // 20 %, exacte en centimes
  const ttcJour = htJour + tvaJour;
  expect(htJour % 5, 'HT multiple de 5 centimes : TVA à 20 % exacte').toBe(0);
  expect(ttcJour).toBeGreaterThanOrEqual(148_140);

  // --- État partagé, lu puis préparé ---
  const societe = await lire<{ optionDebits: boolean | null }>('/company');
  expect(Object.hasOwn(societe, 'optionDebits'), 'GET /api/company rend l’option pour les débits').toBe(true);
  const optionDebits = societe.optionDebits;
  // Lot K-2c : calendrier d'origine, rétabli à la fin.
  const calendrierOrigine = await lire<Calendrier>('/parametres');
  expect(Array.isArray(calendrierOrigine.joursOuvres) && Array.isArray(calendrierOrigine.joursFeries), 'GET /api/parametres rend le calendrier').toBe(true);
  try {
    // Émission possible : l'option pour les débits renseignée (K-1b Q1 A ; la version active des mentions légales porte
    // l'escompte, fixture session).
    await envoyer('put', '/company', { optionDebits: false });
    // Réglage vide au départ, comme à l'installation (un passage interrompu de ce parcours peut l'avoir laissé actif).
    await envoyer('put', '/parametres', { facturationAutomatique: false });
    // Lot K-2c : tous les jours ouvrés, aucun jour férié retenu : aujourd'hui est ouvré, quel que soit le jour du parcours.
    await envoyer('put', '/parametres', { joursOuvres: [1, 2, 3, 4, 5, 6, 7], joursFeries: [] });

    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    // Client d'un type donné, avec son site de facturation (en France) : « Association » pour les contrats facturés (aucun
    // signal du brouillon), « B2B UE » pour le contrat refusé (signal du type et du pays).
    const creerClientDeType = async (typeClient: 'ASSOCIATION' | 'B2B_UE', libelle: string) => {
      const cree = await envoyer<{ id: string; raisonSociale: string }>('post', '/clients', { raisonSociale: `E2E ${libelle} ${suffixe}`, typeClient }, 201);
      await envoyer('post', `/clients/${cree.id}/sites`, { nom: 'Facturation', adresse: '2 rue du Parcours', codePostal: '14000', ville: 'Caen', codePays: 'FR', estSiteFacturation: true }, 201);
      return cree;
    };
    const client = await creerClientDeType('ASSOCIATION', 'facturation automatique K2B');
    const libelleJour = `Télésurveillance du jour K2B ${suffixe}`;
    const libelleAvant = `Télésurveillance d’avant K2B ${suffixe}`;
    // Lot K-3a-1 : le préavis est exigé ; le régime de consommation l'est pour le client « B2B UE » (non pour une association,
    // où « oui » est proposé si la clé est absente).
    const contrat = (libelle: string, dateDebut: string, quantite: string, prix: string, clientId = client.id, regimeConsommateur?: boolean) => envoyer<{ id: string }>('post', '/contrats-recurrents', {
      clientId, type: 'ABONNEMENT', libelle, dateDebut, periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1,
      ...(regimeConsommateur === undefined ? {} : { regimeConsommateur }),
      lignes: [{ designation: `Ligne ${libelle}`, nature: 'PRESTATION', quantite, prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut }],
    });
    const contratJour = await contrat(libelleJour, aujourdhui, '30', saisie(joursDuMois * parJour));
    const contratAvant = await contrat(libelleAvant, debutMoisPrecedent, '2', '617,25');
    // Contrat « refusé » (R-984-2 ; lot K-2c) : client « B2B UE » au site de facturation en France, son brouillon porte un signal.
    const clientRefus = await creerClientDeType('B2B_UE', 'facturation automatique refusée K2C');
    const libelleRefus = `Télésurveillance refusée K2C ${suffixe}`;
    const contratRefus = await contrat(libelleRefus, aujourdhui, '30', saisie(joursDuMois * parJour), clientRefus.id, false);
    // Contrat « désactivé » (lot K-2c) : son client sera désactivé après l'activation, avant le passage.
    const clientDesactive = await creerClientDeType('ASSOCIATION', 'facturation automatique désactivée K2C');
    const libelleDesactive = `Télésurveillance désactivée K2C ${suffixe}`;
    const contratDesactive = await contrat(libelleDesactive, aujourdhui, '30', saisie(joursDuMois * parJour), clientDesactive.id);
    // Hypothèses du parcours, relues sur l'échéancier du serveur (qui fait foi) : période du jour due aujourd'hui, au HT attendu.
    const echeancier = await lire<{ periodes: { debut: string; fin: string; dateFacturationPrevue: string; totalHt: number }[] }>(`/contrats-recurrents/${contratJour.id}/echeancier`);
    expect(echeancier.periodes[0]).toMatchObject({ debut: isoDe(aujourdhui), fin: isoDe(finDuMois), dateFacturationPrevue: isoDe(aujourdhui), totalHt: htJour / 100 });
    const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k2b.at.${suffixe}@iris.test`, name: `Assistante technique K2B ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
    const technicien = await envoyer<{ id: string }>('post', '/users', { email: `k2b.tech.${suffixe}@iris.test`, name: `Technicien K2B ${suffixe}`, role: 'TECHNICIEN' });
    const moi = await lire<{ name: string }>('/me');

    const texteJour = `${libelleJour} · ${client.raisonSociale} · ${periodeTexte(aujourdhui, finDuMois)}, prévue le ${aujourdhui} · À facturer`;
    const texteAvant = `${libelleAvant} · ${client.raisonSociale} · du ${debutMoisPrecedent} au ${finMoisPrecedent}, prévue le ${debutMoisPrecedent} · À facturer`;
    const texteRefus = `${libelleRefus} · ${clientRefus.raisonSociale} · ${periodeTexte(aujourdhui, finDuMois)}, prévue le ${aujourdhui} · À facturer`;
    const texteDesactive = `${libelleDesactive} · ${clientDesactive.raisonSociale} · ${periodeTexte(aujourdhui, finDuMois)}, prévue le ${aujourdhui} · À facturer`;
    // Suite d'une période (second texte de la colonne de droite d'un rang).
    const suiteDe = (rang: Locator) => rang.locator(':scope > span').nth(1).locator('span').nth(1);

    // 1. Administration : la section, sous la liste, réglage vide.
    const page = await connexion('SA');
    const reglages: string[] = [];
    page.on('request', (r) => { if (r.method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres') reglages.push(r.postData() ?? ''); });
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const zone = section(page);
    await expect(zone.getByRole('heading', { level: 2, name: 'Facturation automatique' })).toBeVisible();
    // Sous la liste (C1) : après la carte du contrat du jour dans le document.
    const carte = page.locator('article').filter({ has: page.getByRole('link', { name: libelleJour, exact: true }) });
    await expect(carte).toHaveCount(1);
    expect(await carte.evaluate((article) => {
      const zoneSection = document.querySelector('section[aria-labelledby="titre-facturation-automatique"]');
      return !!zoneSection && !!(article.compareDocumentPosition(zoneSection) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), 'la section suit la liste des contrats').toBe(true);
    // En-tête (N-984-2 de l'avis sur #984) : « Une fois activée, … », réglage vide compris. Lecture écartée : « Chaque jour,
    // Iris crée et émet… », qui laisse croire que la facturation tourne alors qu'elle est désactivée.
    await expect(zone.getByText(EN_TETE, { exact: true })).toBeVisible();
    // Lot K-2c : le calendrier de la société, sous le réglage ; aujourd'hui ouvré, pas de note. Lot J-1 : en lecture, même pour
    // l'administration (« Modifier les jours ouvrés… » est dans Administration → Calendrier).
    await expect(zone.getByText(`${TEXTE_CALENDRIER}${REGLES_PAR_ADMINISTRATION}`, { exact: true })).toBeVisible();
    await expect(zone.getByRole('button', { name: 'Modifier les jours ouvrés…' })).toHaveCount(0);
    await expect(zone.getByText(/^Aujourd’hui n’est pas un jour ouvré/)).toHaveCount(0);
    await expect(zone.getByText('Désactivée.', { exact: true })).toBeVisible();
    await expect(zone.getByRole('button', { name: 'Lancer la facturation maintenant' })).toBeDisabled();
    await expect(zone.getByRole('button', { name: 'Désactiver' })).toHaveCount(0);
    await expect(zone.getByText(NOTE_MINUTEUR)).toHaveCount(0);
    await attendrePeriode(rangPeriode(page, libelleJour, aujourdhui, finDuMois), texteJour, `${euros(htJour)} HT`, A_LA_MAIN);
    await attendrePeriode(rangPeriode(page, libelleAvant, debutMoisPrecedent, finMoisPrecedent), texteAvant, '1 234,50 € HT', A_LA_MAIN);

    // 2. Activation : le texte d'abord, sans rien enregistrer ; « Annuler » le referme ; puis « Confirmer l'activation ». Pendant la
    // confirmation, la note du minuteur arrêté (FACTURATION_AUTOMATIQUE=0) s'affiche aussi : « en général dans les 15 minutes »
    // n'y vaut pas (N-984-1). Lecture écartée : la note montrée seulement une fois le réglage actif.
    await zone.getByRole('button', { name: 'Activer…', exact: true }).click();
    await expect(zone.getByText(TEXTE_ACTIVATION, { exact: true })).toBeVisible();
    await expect(zone.getByText(NOTE_MINUTEUR, { exact: true })).toBeVisible();
    await zone.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(zone.getByText(TEXTE_ACTIVATION, { exact: true })).toHaveCount(0);
    await expect(zone.getByText(NOTE_MINUTEUR)).toHaveCount(0);
    await expect(zone.getByText('Désactivée.', { exact: true })).toBeVisible();
    expect(reglages, 'aucun réglage enregistré avant la confirmation').toEqual([]);
    await zone.getByRole('button', { name: 'Activer…', exact: true }).click();
    await expect(zone.getByText(NOTE_MINUTEUR, { exact: true })).toBeVisible();
    const activation = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
    await zone.getByRole('button', { name: 'Confirmer l’activation', exact: true }).click();
    expect((await activation).status()).toBe(200);
    expect(reglages.map((corps) => JSON.parse(corps))).toEqual([{ facturationAutomatique: true }]);
    await expect(zone.getByRole('status')).toHaveText(`Facturation automatique activée depuis le ${aujourdhui}.`);
    await expect(zone.getByText(`Activée depuis le ${aujourdhui}.`, { exact: true })).toBeVisible();
    await expect(zone.getByText(TEXTE_ACTIVATION, { exact: true })).toHaveCount(0);
    await expect(zone.getByText(NOTE_MINUTEUR, { exact: true })).toBeVisible();
    await expect(zone.getByRole('button', { name: 'Activer…', exact: true })).toHaveCount(0);
    await expect(zone.getByRole('button', { name: 'Désactiver', exact: true })).toBeEnabled();
    await expect(zone.getByRole('button', { name: 'Lancer la facturation maintenant' })).toBeEnabled();
    expect((await lire<{ facturationAutomatiqueDepuis: string | null }>('/parametres')).facturationAutomatiqueDepuis).toBe(isoDe(aujourdhui));
    // La période du jour (prévue le jour d'activation) sera facturée par Iris ; celle d'avant l'activation reste à la main.
    await attendrePeriode(rangPeriode(page, libelleJour, aujourdhui, finDuMois), texteJour, `${euros(htJour)} HT`, PAR_IRIS);
    await attendrePeriode(rangPeriode(page, libelleRefus, aujourdhui, finDuMois), texteRefus, `${euros(htJour)} HT`, PAR_IRIS);
    await attendrePeriode(rangPeriode(page, libelleDesactive, aujourdhui, finDuMois), texteDesactive, `${euros(htJour)} HT`, PAR_IRIS);
    await attendrePeriode(rangPeriode(page, libelleAvant, debutMoisPrecedent, finMoisPrecedent), texteAvant, '1 234,50 € HT', A_LA_MAIN);

    // Client du contrat « désactivé » désactivé (route de l'application) : le passage refusera sa période (C5 de K-2a, motif de
    // K-2c) ; relu à la relecture de la page, la période n'est plus « Facturée par Iris au prochain jour ouvré ».
    await envoyer('delete', `/clients/${clientDesactive.id}`);
    await page.reload({ waitUntil: 'networkidle' });
    await attendrePeriode(rangPeriode(page, libelleDesactive, aujourdhui, finDuMois), texteDesactive, `${euros(htJour)} HT`, CLIENT_DESACTIVE);

    // 3. Passage lancé à la main : la facture de la période du jour, créée et émise par Iris, datée du jour.
    const passage = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/contrats-recurrents/facturation-automatique/passages');
    await zone.getByRole('button', { name: 'Lancer la facturation maintenant' }).click();
    const reponsePassage = await passage;
    expect(reponsePassage.status(), await reponsePassage.text()).toBe(201);
    const { execution, etat } = await reponsePassage.json() as { execution: { statut: string; declenchement: string; auteurNom: string; periodesRefusees: { contratId: string; periodeDebut: string | null; motif: string }[] }; etat: Etat };
    expect([execution.statut, execution.declenchement, execution.auteurNom]).toEqual(['REUSSIE', 'MANUEL', moi.name]);
    await expect(zone.getByRole('status')).toHaveText(/^Facturation terminée : \d+ factures? émises?, \d+ périodes? refusées?\.$/);
    await expect(zone.getByText(/^Dernier passage : /)).toHaveText(new RegExp(`^Dernier passage : ${aujourdhui} \\d{2}:\\d{2}:\\d{2} \\(lancé par ${echapper(moi.name)}, périodes prévues jusqu’au ${aujourdhui}\\) : \\d+ factures? émises?, \\d+ périodes? refusées?\\.$`));
    const factures = (await lire<Facture[]>('/factures')).filter((f) => f.contratRecurrentId === contratJour.id);
    expect(factures.map((f) => [f.type, f.statut, f.creeParType, f.createdById, f.echeanceDebut?.slice(0, 10), f.dateEmission.slice(0, 10), f.totalHt, f.totalTva, f.totalTtc]))
      .toEqual([['FACTURE', 'EMISE', COMPTE_SYSTEME.type, COMPTE_SYSTEME.id, isoDe(aujourdhui), isoDe(aujourdhui), htJour / 100, tvaJour / 100, ttcJour / 100]]);
    const facture = factures[0];
    expect(facture.numero, 'facture numérotée').toBeTruthy();
    expect(etat.facturesAEnvoyer.filter((f) => f.contrat?.id === contratJour.id).map((f) => [f.id, f.numero, f.totalTtc, f.enRetard])).toEqual([[facture.id, facture.numero, ttcJour / 100, false]]);
    // Factures à transmettre : numéro, date JJ-MM-AAAA, client, contrat, TTC au format français ; pas « Non transmise » le jour même.
    const rang = rangFacture(page, libelleJour);
    await expect(rang).toHaveCount(1);
    await expect(rang.locator(':scope > span').first()).toHaveText(`${facture.numero} du ${aujourdhui} · ${client.raisonSociale} · ${libelleJour}`);
    await expect(montantFacture(rang)).toHaveText(`${euros(ttcJour)} TTC${NOTER}`);
    await expect(montantFacture(rang).getByRole('button', { name: `Noter la transmission de la facture ${facture.numero}`, exact: true })).toHaveText(NOTER);
    await expect(rang.getByText('Non transmise le jour de son émission')).toHaveCount(0);
    await expect(zone.getByRole('alert')).toHaveCount(0);
    // Note de la liste (lot K-2d, N-989-1 de l'avis sur #989 ; avis sur #986 et R-984-1 avant lui), suivie du lien vers l'écran
    // « Factures ». Lectures écartées : la note de R-984-1 (« ne s'enregistre pas encore dans Iris »), fausse depuis K-2d ;
    // l'ancienne note « Une facture sort de cette liste dès qu'un envoi est enregistré… », muette sur la transmission notée ; la
    // note de l'avis sur #986, sans le courriel envoyé hors d'Iris ni l'entité publique.
    await expect(bloc(page, TITRE_FACTURES).locator('p')).toHaveText(`${NOTE_TRANSMISSION} Factures`);
    await expect(bloc(page, TITRE_FACTURES).getByRole('link', { name: 'Factures', exact: true })).toHaveAttribute('href', '/factures');
    // Périodes dues sans facture : celle du jour est sortie ; celle d'avant l'activation reste à la main.
    await expect(rangPeriode(page, libelleJour, aujourdhui, finDuMois)).toHaveCount(0);
    await attendrePeriode(rangPeriode(page, libelleAvant, debutMoisPrecedent, finMoisPrecedent), texteAvant, '1 234,50 € HT', A_LA_MAIN);
    const avant = etat.periodesSansFacture.find((p) => p.contrat.id === contratAvant.id && p.periodeDebut === isoDe(debutMoisPrecedent));
    expect(avant && [avant.statutFacturation, avant.totalHt, avant.avantActivation, avant.repriseAutomatique]).toEqual(['A_FACTURER', 1234.5, true, false]);
    // Période refusée (R-984-2 ; lot K-2c, « Ne pas l'émettre, la lister ») : le brouillon de sa facture porte le signal du type
    // et du pays ; le passage la refuse sous le motif « Iris n’émet pas une facture dont le brouillon porte un signal ; à
    // corriger : … » sans rien garder (ni brouillon, ni facture, ni numéro) ; elle reste due et le serveur la dit toujours
    // reprise par Iris (`repriseAutomatique`). L'écran rapproche le refus du dernier passage (même contrat, même début de
    // période, AAAA-MM-JJ des deux côtés) et la dit « Refusée au dernier passage… », en orangé. La liste des refus du dernier passage porte le titre de R-984-2 et la période en
    // JJ-MM-AAAA, avec son motif. Lectures écartées : un brouillon à signal émis quand même (K-2b) ; un brouillon gardé ou une
    // facture abandonnée ; « Facturée par Iris au prochain jour ouvré » pour une période refusée (écran d'avant l'avis) ; l'ancien
    // titre « Périodes refusées, à facturer à la main après correction » ; un rapprochement qui ne trouve jamais la période.
    expect(execution.periodesRefusees.filter((p) => p.contratId === contratRefus.id).map((p) => [p.periodeDebut, p.motif]))
      .toEqual([[isoDe(aujourdhui), MOTIF_SIGNAL]]);
    const facturesApres = await lire<Facture[]>('/factures');
    expect(facturesApres.filter((f) => f.contratRecurrentId === contratRefus.id || f.contratRecurrentId === contratDesactive.id), 'aucune pièce pour les périodes refusées').toEqual([]);
    const refusee = etat.periodesSansFacture.filter((p) => p.contrat.id === contratRefus.id);
    expect(refusee.map((p) => [p.periodeDebut, p.statutFacturation, p.avantActivation, p.repriseAutomatique, p.clientDesactive])).toEqual([[isoDe(aujourdhui), 'A_FACTURER', false, true, false]]);
    const rangRefus = rangPeriode(page, libelleRefus, aujourdhui, finDuMois);
    await attendrePeriode(rangRefus, texteRefus, `${euros(htJour)} HT`, REFUSEE);
    await expect(suiteDe(rangRefus)).toHaveClass(/text-amber-700/);
    const titreRefus = zone.getByText(TITRE_PERIODES_REFUSEES, { exact: true });
    await expect(titreRefus).toBeVisible();
    const refusListe = titreRefus.locator('xpath=following-sibling::ul[1]/li').filter({ hasText: libelleRefus });
    await expect(refusListe).toHaveText(`${libelleRefus} (${clientRefus.raisonSociale}, période du ${aujourdhui}) : ${MOTIF_SIGNAL}`);
    // Client désactivé (lot K-2c ; N2 et N5 de #985) : sa période est refusée sous le motif du client désactivé, reste due, n'est
    // plus reprise par Iris (`repriseAutomatique` faux, `clientDesactive` vrai) ; l'écran dit de réactiver le client, en orangé.
    // Lectures écartées : « Client introuvable. » (motif de K-2a) ; « Refusée au dernier passage : … Iris la reprend à chaque
    // passage », faux tant que le client reste désactivé.
    expect(execution.periodesRefusees.filter((p) => p.contratId === contratDesactive.id).map((p) => [p.periodeDebut, p.motif]))
      .toEqual([[isoDe(aujourdhui), MOTIF_CLIENT_DESACTIVE]]);
    const desactivee = etat.periodesSansFacture.filter((p) => p.contrat.id === contratDesactive.id);
    expect(desactivee.map((p) => [p.periodeDebut, p.statutFacturation, p.avantActivation, p.repriseAutomatique, p.clientDesactive])).toEqual([[isoDe(aujourdhui), 'A_FACTURER', false, false, true]]);
    const rangDesactive = rangPeriode(page, libelleDesactive, aujourdhui, finDuMois);
    await attendrePeriode(rangDesactive, texteDesactive, `${euros(htJour)} HT`, CLIENT_DESACTIVE);
    await expect(suiteDe(rangDesactive)).toHaveClass(/text-amber-700/);
    await expect(titreRefus.locator('xpath=following-sibling::ul[1]/li').filter({ hasText: libelleDesactive }))
      .toHaveText(`${libelleDesactive} (${clientDesactive.raisonSociale}, période du ${aujourdhui}) : ${MOTIF_CLIENT_DESACTIVE}`);
    // Ni date ISO, ni point décimal, ni code technique dans ce que la section dit du réglage, du passage et des rangs de ce parcours
    // (la section liste aussi les contrats des autres parcours, dont les libellés ne sont pas relus ici).
    const textes = await Promise.all([zone.locator(':scope > p').allInnerTexts(), zone.getByText(/^Dernier passage : /).allInnerTexts(),
      rang.allInnerTexts(), rangPeriode(page, libelleAvant, debutMoisPrecedent, finMoisPrecedent).allInnerTexts(),
      rangRefus.allInnerTexts(), rangDesactive.allInnerTexts(), titreRefus.allInnerTexts(), refusListe.allInnerTexts()]);
    expect(textes.flat().join('\n').replace(/[\u00a0\u202f]/g, ' ')).not.toMatch(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|\d\.\d{2}(?!\d)|NaN|undefined|null|A_FACTURER|REUSSIE|MANUEL|envoy|courriel/);

    // Complément (C3 de K-2b ; audit des montants de #984) : une ligne ajoutée aujourd'hui dans la période du jour, déjà facturée
    // par Iris, remet cette période dans les « Périodes dues sans facture », au statut « Complément à facturer ». L'écran n'en
    // affiche aucun montant (son total HT serait celui de toute la période, et non le reste à facturer : N1 de l'audit des
    // montants de #981) et la renvoie à la main (`repriseAutomatique` faux, alors qu'elle est prévue le jour d'activation).
    // Lectures écartées par cet attendu : l'écran qui affiche le total HT de chaque période, complément compris ; la suite
    // déduite de `avantActivation` (« Facturée par Iris au prochain jour ouvré »).
    await envoyer('post', `/contrats-recurrents/${contratJour.id}/lignes`, {
      designation: `Ligne ajoutée ${libelleJour}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20',
      dateDebut: aujourdhui, motif: 'TEST K2B complément de la période du jour',
    }, 201);
    await page.reload({ waitUntil: 'networkidle' });
    const rangComplement = rangPeriode(page, libelleJour, aujourdhui, finDuMois);
    await attendrePeriode(rangComplement, `${libelleJour} · ${client.raisonSociale} · ${periodeTexte(aujourdhui, finDuMois)}, prévue le ${aujourdhui} · Complément à facturer`,
      'Complément : voir la fiche', A_LA_MAIN);
    await expect(rangComplement).not.toContainText('€');
    const complement = (await lire<Etat>('/contrats-recurrents/facturation-automatique')).periodesSansFacture.filter((p) => p.contrat.id === contratJour.id);
    expect(complement.map((p) => [p.periodeDebut, p.statutFacturation, p.avantActivation, p.repriseAutomatique])).toEqual([[isoDe(aujourdhui), 'COMPLEMENT_A_FACTURER', false, false]]);
    await expect(montantFacture(rangFacture(page, libelleJour))).toHaveText(`${euros(ttcJour)} TTC${NOTER}`);

    // 4. Assistante technique : la section et le passage, sans le réglage ; elle voit la facture émise par Iris (C4 de K-2a).
    const pageAssistante = await connexion(assistante);
    await pageAssistante.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const zoneAssistante = section(pageAssistante);
    await expect(zoneAssistante.getByText(`Activée depuis le ${aujourdhui}. Réglée par l’administration.`, { exact: true })).toBeVisible();
    await expect(zoneAssistante.getByRole('button', { name: 'Lancer la facturation maintenant' })).toBeEnabled();
    await expect(zoneAssistante.getByRole('button', { name: 'Activer…' })).toHaveCount(0);
    await expect(zoneAssistante.getByRole('button', { name: 'Désactiver' })).toHaveCount(0);
    await expect(zoneAssistante.getByText(NOTE_MINUTEUR, { exact: true })).toBeVisible();
    // Lot K-2c : le calendrier en lecture seule, sans bouton de modification (lot J-1 : « Réglés par l’administration
    // (Administration → Calendrier). »).
    await expect(zoneAssistante.getByText(`${TEXTE_CALENDRIER}${REGLES_PAR_ADMINISTRATION}`, { exact: true })).toBeVisible();
    await expect(zoneAssistante.getByRole('button', { name: 'Modifier les jours ouvrés…' })).toHaveCount(0);
    await expect(montantFacture(rangFacture(pageAssistante, libelleJour))).toHaveText(`${euros(ttcJour)} TTC${NOTER}`);
    await expect(suiteDe(rangPeriode(pageAssistante, libelleRefus, aujourdhui, finDuMois))).toHaveText(REFUSEE);

    // 4 bis. Directeur (droits de l'administration : isAdminRole côté client, requireAdmin côté serveur) : la section, le réglage
    // (« Désactiver », sans « Réglée par l'administration ») et le passage, comme l'administration. Écarte un miroir du réglage
    // réservé au seul super administrateur ou à l'administration sans le directeur (audit des droits de #984, T1).
    const directeur = await envoyer<{ id: string }>('post', '/users', { email: `k2b.dir.${suffixe}@iris.test`, name: `Directeur K2B ${suffixe}`, role: 'DIRECTEUR' });
    const pageDirecteur = await connexion(directeur);
    await pageDirecteur.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const zoneDirecteur = section(pageDirecteur);
    await expect(zoneDirecteur.getByText(`Activée depuis le ${aujourdhui}.`, { exact: true })).toBeVisible();
    await expect(zoneDirecteur.getByRole('button', { name: 'Désactiver', exact: true })).toBeEnabled();
    await expect(zoneDirecteur.getByRole('button', { name: 'Lancer la facturation maintenant' })).toBeEnabled();

    // Envoi enregistré (hors de cet écran) : la facture sort de la liste à la relecture.
    await envoyer('post', `/factures/${facture.id}/envois`, { destinataire: 'compta@client-k2b.test', canal: 'MESSAGERIE' }, 201);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(section(page).getByText(`Activée depuis le ${aujourdhui}.`, { exact: true })).toBeVisible();
    await expect(rangFacture(page, libelleJour)).toHaveCount(0);

    // 5. Désactivation, sans confirmation (C2).
    reglages.length = 0;
    const desactivation = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
    await section(page).getByRole('button', { name: 'Désactiver', exact: true }).click();
    expect((await desactivation).status()).toBe(200);
    expect(reglages.map((corps) => JSON.parse(corps))).toEqual([{ facturationAutomatique: false }]);
    await expect(section(page).getByRole('status')).toHaveText('Facturation automatique désactivée.');
    await expect(section(page).getByText('Désactivée.', { exact: true })).toBeVisible();
    await expect(section(page).getByRole('button', { name: 'Lancer la facturation maintenant' })).toBeDisabled();
    await expect(section(page).getByRole('button', { name: 'Activer…', exact: true })).toBeVisible();
    await expect(section(page).getByText(NOTE_MINUTEUR)).toHaveCount(0);
    expect((await lire<{ facturationAutomatiqueDepuis: string | null }>('/parametres')).facturationAutomatiqueDepuis).toBeNull();
    await attendrePeriode(rangPeriode(page, libelleAvant, debutMoisPrecedent, finMoisPrecedent), texteAvant, '1 234,50 € HT', A_LA_MAIN);
    // La période refusée au dernier passage n'est plus reprise par Iris (réglage vide) : « À facturer à la main », même refusée.
    // Lecture écartée : « Refusée… Iris la reprend chaque jour ouvré » alors qu'aucun passage ne la reprendra. Titre des refus de
    // K-2c une fois la facturation désactivée (N6 de #985) ; lecture écartée : le titre qui dit qu'Iris les reprend.
    await expect(section(page).getByText(TITRE_PERIODES_REFUSEES_DESACTIVEE, { exact: true })).toBeVisible();
    await expect(section(page).getByText(TITRE_PERIODES_REFUSEES, { exact: true })).toHaveCount(0);
    await attendrePeriode(rangPeriode(page, libelleRefus, aujourdhui, finDuMois), texteRefus, `${euros(htJour)} HT`, A_LA_MAIN);
    // Client désactivé : la même suite, réglage actif ou non (lot K-2c).
    await attendrePeriode(rangPeriode(page, libelleDesactive, aujourdhui, finDuMois), texteDesactive, `${euros(htJour)} HT`, CLIENT_DESACTIVE);
    // Journal d'administration : le réglage sous son libellé, la date en JJ-MM-AAAA, « désactivée » quand il est vide.
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    const lignesJournal = page.getByRole('table', { name: 'Entrées du journal' }).locator('tbody tr');
    const entree = (avantTexte: string, apresTexte: string) => lignesJournal
      .filter({ has: page.locator('td:nth-child(6)', { hasText: `Facturation automatique depuis : ${avantTexte}` }) })
      .filter({ has: page.locator('td:nth-child(7)', { hasText: `Facturation automatique depuis : ${apresTexte}` }) });
    await expect(entree('désactivée', aujourdhui).first()).toBeVisible();
    await expect(entree(aujourdhui, 'désactivée').first()).toBeVisible();
    await expect(page.getByRole('table', { name: 'Entrées du journal' })).not.toContainText('facturationAutomatiqueDepuis');

    // 6. Technicien : ni l'écran (retour à l'accueil, aucune lecture de l'état) ni la route (403).
    const pageTechnicien = await connexion(technicien);
    const lectures: string[] = [];
    pageTechnicien.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/api/contrats-recurrents')) lectures.push(r.url()); });
    await pageTechnicien.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    await expect.poll(() => new URL(pageTechnicien.url()).pathname).toBe('/');
    await expect(pageTechnicien.getByRole('region', { name: 'Facturation automatique' })).toHaveCount(0);
    expect(lectures, 'aucune lecture des contrats récurrents ni de l’état pour le technicien').toEqual([]);
    const refus = await request.get(`${api}/contrats-recurrents/facturation-automatique`, { headers: { Authorization: `Bearer ${jetonPour(technicien.id)}` } });
    expect(refus.status()).toBe(403);
  } finally {
    // État partagé rétabli : réglage vide, factures d'Iris transmises, option pour les débits d'origine.
    const retour = await request.put(`${api}/parametres`, { headers, data: { facturationAutomatique: false } });
    expect(retour.ok(), await retour.text()).toBeTruthy();
    const restantes = await request.get(`${api}/contrats-recurrents/facturation-automatique`, { headers });
    expect(restantes.ok(), await restantes.text()).toBeTruthy();
    for (const f of (await restantes.json() as Etat).facturesAEnvoyer) {
      const envoi = await request.post(`${api}/factures/${f.id}/envois`, { headers, data: { destinataire: 'compta@client-k2b.test', canal: 'MESSAGERIE' } });
      expect(envoi.status(), await envoi.text()).toBe(201);
    }
    const societeRetablie = await request.put(`${api}/company`, { headers, data: { optionDebits } });
    expect(societeRetablie.ok(), await societeRetablie.text()).toBeTruthy();
    const calendrierRetabli = await request.put(`${api}/parametres`, { headers, data: { joursOuvres: calendrierOrigine.joursOuvres, joursFeries: calendrierOrigine.joursFeries } });
    expect(calendrierRetabli.ok(), await calendrierRetabli.text()).toBeTruthy();
  }
});

// C1 : l'alerte seule s'affiche en tête de l'écran « Factures », avec un lien vers « Contrats récurrents », pour les comptes qui
// gèrent les contrats récurrents et les factures (comme celle de la génération des visites en tête des interventions). L'alerte
// est calculée par le serveur, qui la teste (server/tests/contrats-recurrents-facturation-automatique.test.mjs, texte de K-2b) :
// ici, la réponse de l'état est complétée de son texte au singulier, mot pour mot, et l'écran la montre.
test('l’alerte des factures émises par Iris non transmises s’affiche en tête de l’écran « Factures », avec un lien vers « Contrats récurrents », pour l’administration et l’assistante technique', async ({ connexion, request, session }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const creation = await request.post(`${api}/users`, { headers, data: { email: `k2b.alerte.${suffixe}@iris.test`, name: `Assistante alerte K2B ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' } });
  expect(creation.status(), await creation.text()).toBe(201);
  const assistante = await creation.json() as { id: string };
  for (const compte of ['SA', assistante] as const) {
    const page = await connexion(compte);
    await page.route('**/api/contrats-recurrents/facturation-automatique', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const reponse = await route.fetch();
      await route.fulfill({ response: reponse, json: { ...(await reponse.json()), alerte: ALERTE_SINGULIER } });
    });
    await page.goto('/factures', { waitUntil: 'networkidle' });
    const alerte = page.getByRole('alert').filter({ hasText: ALERTE_SINGULIER });
    await expect(alerte).toHaveText(`${ALERTE_SINGULIER} Contrats récurrents`);
    await alerte.getByRole('link', { name: 'Contrats récurrents', exact: true }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/contrats-recurrents');
    await expect(section(page).getByRole('alert')).toHaveText(ALERTE_SINGULIER);
  }
});
