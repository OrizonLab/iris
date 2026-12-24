import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot K-3a-4 : correction motivée de la date d'effet d'une résiliation passée, depuis la fiche du contrat récurrent (issue de
// cadrage #995). Réponse de Nelson du 23-12-2026 à 06:48:42 UTC, « Oui, correction motivée », à la carte « Permettre de corriger
// une date d'effet de résiliation passée, saisie par erreur ? ». Choix par défaut, à confirmer (cadrage révisé après le contrôle
// de cohérence) : bouton « Corriger la date d’effet » quand « Annuler la résiliation » ne l'est plus (B1 : date notée passée) ;
// formulaire prérempli avec la date notée, rappel de la réception, de l'initiative et de la nature ; même date refusée sans
// requête ; confirmation quand la date corrigée est passée (N6) ; refus du serveur affiché, saisie gardée ; avertissements du
// serveur affichés tels quels (B4 : jours qui relèvent des échéances) ; « Date d’effet corrigée le … par … (motif : …) » (N7) ; historique
// « Correction de la date d’effet de la résiliation ».
//
// Parcours critique (règle 2 : la date d'effet borne la facturation), dans Chromium, par une assistante technique (mêmes droits
// que noter et annuler), chaque écriture relue par l'API, chaque refus vérifié sans écriture :
//  1. corriger une date d'effet passée : même date refusée par l'écran, motif manquant refusé, date contraire aux règles de la
//     saisie refusée par le serveur après la confirmation (message affiché, saisie gardée, rien d'écrit) ; date corrigée après la
//     confirmation : avertissement des jours dus, bloc de la résiliation, ligne « Date d’effet corrigée le … », historique,
//     échéancier borné à la date corrigée, au montant du prorata ;
//  2. date d'effet notée aujourd'hui : « Annuler la résiliation » proposée, pas « Corriger la date d’effet ».
// Dates relatives au jour de la société (Europe/Paris, `dateDuJour`) : l'horloge du serveur n'est pas figée ; chaque test attend,
// au besoin, le passage de minuit (`horsDuPassageDeMinuit`). Données propres au fichier (clients, comptes et contrats créés ici) :
// aucun autre parcours n'en dépend, ni lui d'un autre.

// --- Dates (AAAA-MM-JJ ↔ JJ-MM-AAAA), au jour près, sans fuseau du processus ---
const isoDe = (jourFr: string) => jourFr.split('-').reverse().join('-');
const fr = (iso: string) => iso.split('-').reverse().join('-');
const premierDuMoisAvant = (iso: string, mois: number) => {
  const [annee, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(annee, m - 1 - mois, 1)).toISOString().slice(0, 10);
};
const joursDuMois = (iso: string) => {
  const [annee, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(annee, m, 0)).getUTCDate();
};
const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// --- Textes attendus (client/src/lib/resiliationContrat.ts, components/ResiliationContrat.tsx, pages/ContratRecurrentDetail.tsx ;
// server/src/domaines/contratsRecurrents/correctionResiliation.ts et resiliation.ts), mot pour mot ---
const BOUTON_CORRIGER = 'Corriger la date d’effet';
const AIDE_CORRECTION = 'Pour une date d’effet saisie par erreur. Seule la date d’effet (dernier jour du service, inclus) se corrige, avec un motif écrit au journal ; la réception, l’initiative et la nature notées restent, et la date corrigée suit les mêmes règles qu’à la saisie. La facturation suit la date corrigée. La correction est refusée si une part a été créditée après la date d’effet, si l’engagement restant est facturé, ou si une facture d’échéance ne concorderait plus (elle s’annule d’abord par un avoir total, ou son brouillon s’abandonne).';
const REFUS_MEME_DATE = 'La date d’effet corrigée est celle déjà notée : rien n’est corrigé.';
const MESSAGE_MOTIF = 'Le motif doit compter de 3 à 500 caractères, sans retour à la ligne ni caractère de contrôle.';
const EFFET_CORRIGE_PASSE = (effetFr: string) => `La date d’effet corrigée, le ${effetFr}, est passée : une fois corrigée, la facturation s’arrêtera à cette date.`;
const REFUS_AVANT_RECEPTION = (receptionFr: string) => `La date d’effet est au plus tôt le ${receptionFr} (le jour de la réception de la résiliation).`;
const JOURS_DUS = (depuisFr: string, jusquaFr: string) => `Les jours du ${depuisFr} au ${jusquaFr} relèvent désormais des échéances du contrat, au prix gelé à la résiliation : ceux qui ne sont pas encore facturés le seront par leur facture d’échéance. Vérifiez qu’elle est créée : la facturation automatique, si elle est activée, ne la crée qu’à partir de sa date de facturation prévue, jamais pour une période qui a déjà porté une facture (même abandonnée ou annulée) ou prévue avant son activation, ni tant que le client est désactivé.`;
const TITRE_AVERTISSEMENTS = 'Date d’effet corrigée. Points à vérifier :';
const LIBELLE_HISTORIQUE = 'Correction de la date d’effet de la résiliation';
// Actions de la fiche d'un contrat actif résilié, toutes masquées tant qu'un formulaire est ouvert (un seul formulaire à la fois).
const ACTIONS_FICHE = ['Modifier', 'Modifier l’augmentation annuelle', 'Noter une résiliation', 'Annuler la résiliation', BOUTON_CORRIGER, 'Clôturer le contrat', 'Annuler le contrat'];
const ISO_OU_CODE = /\d{4}-\d{2}-\d{2}|T\d{2}:\d{2}|\b(?:CLIENT|SOCIETE|ORDINAIRE|CORRECTION_RESILIATION|ACTIF|null|undefined)\b/;

// --- Écran ---
const formulaireCorriger = (page: Page) => page.getByRole('form', { name: BOUTON_CORRIGER });
const bouton = (portee: Page | Locator, nom: string) => portee.getByRole('button', { name: nom, exact: true });
const champ = (portee: Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
const champDate = (f: Locator) => champ(f, 'Date d’effet corrigée, dernier jour du service inclus (JJ-MM-AAAA)');
const champMotif = (f: Locator) => champ(f, 'Motif de la correction (obligatoire)');
const avertissements = (page: Page) => page.getByRole('region', { name: 'Avertissements de la résiliation' });
const blocResiliation = (page: Page) => page.locator('div[aria-labelledby="titre-resiliation"]');
const definitions = (portee: Locator) => portee.locator('dl > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? '']));
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
const echeancier = (page: Page) => page.locator('section[aria-labelledby="titre-echeancier"]');
// Requêtes de correction envoyées par la page (corps tels quels).
const ecoute = (page: Page, suffixe: string) => {
  const envois: { url: string; corps: Record<string, unknown> }[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes(suffixe)) envois.push({ url: r.url(), corps: JSON.parse(r.postData() || '{}') });
  });
  return envois;
};

type Contrat = { id: string; libelle: string };
type Journal = { action: string; motif: string | null }[];

// Outils d'API du parcours : la session de secours de la fixture écrit les données ; chaque écriture est relue.
function outils(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const envoyer = async <T>(methode: 'post' | 'patch', path: string, data?: object, statut = 200): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(statut);
    return reponse.json() as Promise<T>;
  };
  const lire = async <T>(path: string): Promise<T> => {
    const reponse = await request.get(`${api}${path}`, { headers });
    expect(reponse.ok(), `${path} : ${reponse.status()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  // Abonnement mensuel à échoir, 100,00 € HT par mois, sans engagement, sans préavis, régime « Non ».
  const abonnement = (clientId: string, libelle: string, debut: string) => envoyer<Contrat>('post', '/contrats-recurrents', {
    clientId, type: 'ABONNEMENT', libelle, dateDebut: fr(debut), dateSignature: fr(debut), periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
    dureeEngagementMois: null, reconductionTacite: null, preavisMois: 0, regimeConsommateur: false,
    lignes: [{ designation: `Télésurveillance ${libelle}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(debut) }],
  }, 201);
  const resilier = (id: string, reception: string, effet: string) => envoyer('post', `/contrats-recurrents/${id}/resiliation`, {
    dateDemande: fr(reception), initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: fr(effet), motif: 'Départ du client (E2E K-3a-4)',
    // Lot K-3b-3 : canal obligatoire (option recommandée appliquée, choix par défaut, à confirmer).
    canal: 'LETTRE_RECOMMANDEE',
  });
  const resiliation = (id: string) => lire<Record<string, unknown>>(`/contrats-recurrents/${id}`).then((c) => ({
    effet: c.resiliationEffetLe ?? null, corrigeeLe: c.resiliationCorrigeeLe ?? null, corrigeeParId: c.resiliationCorrigeeParId ?? null,
  }));
  const journal = (id: string) => lire<Journal>(`/contrats-recurrents/${id}/journal-saisies`);
  return { envoyer, lire, abonnement, resilier, resiliation, journal };
}

test.describe('contrats récurrents : correction motivée de la date d’effet d’une résiliation passée (lot K-3a-4)', () => {
  test('corriger une date d’effet passée depuis la fiche : même date refusée par l’écran, motif obligatoire, date contraire aux règles refusée par le serveur après confirmation (saisie gardée, rien d’écrit) ; corrigée après confirmation : jours dus signalés, « Date d’effet corrigée le … par … (motif : …) », historique, échéancier borné à la date corrigée', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const { envoyer, lire, abonnement, resilier, resiliation, journal } = outils(request, session.token);
    const aujourdhui = isoDe(dateDuJour());
    // Deux mois avant celui d'aujourd'hui : toutes les dates du parcours sont passées.
    const debut = premierDuMoisAvant(aujourdhui, 2);
    const mois = debut.slice(0, 7);
    const reception = `${mois}-10`;
    const effetNote = `${mois}-17`;
    const veilleReception = `${mois}-09`;
    const corrigee = `${mois}-20`;
    // Prorata du mois au jour près, arrondi une seule fois au centime (demi au-dessus) : 100,00 × 20 / jours du mois. Écarte : la
    // borne notée (17 jours), le mois entier, la date corrigée exclue ou le lendemain inclus (montants différents, vérifiés en
    // centimes exacts par contrats-recurrents-correction-resiliation.test.mjs).
    const jours = joursDuMois(debut);
    const centimes = Math.floor((2 * 10000 * 20 + jours) / (2 * jours));
    const montant = new RegExp(`${Math.floor(centimes / 100)},${String(centimes % 100).padStart(2, '0')}\\s€`);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`correction de la date d’effet ${suffixe}`);
    const contrat = await abonnement(client.id, `Abonnement à corriger ${suffixe}`, debut);
    await resilier(contrat.id, reception, effetNote);
    const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k3a4.corriger.${suffixe}@iris.test`, name: `Assistante technique K3A4 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);
    const entreesAvant = (await journal(contrat.id)).length;

    const page = await connexion(assistante);
    const envois = ecoute(page, `/contrats-recurrents/${contrat.id}/resiliation/correction`);
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: contrat.libelle })).toBeVisible();
    // Date notée passée : plus d'annulation, la correction est proposée (B1).
    await expect(bouton(page, 'Annuler la résiliation')).toHaveCount(0);
    await expect(bouton(page, BOUTON_CORRIGER)).toBeVisible();
    await expect(echeancier(page)).toContainText(`Facturation jusqu’au ${fr(effetNote)} inclus : date d’effet de la résiliation notée.`);

    // Formulaire : un seul ouvert à la fois ; prérempli avec la date notée ; aide ; rappel de la résiliation notée.
    await bouton(page, BOUTON_CORRIGER).click();
    const f = formulaireCorriger(page);
    await expect(f).toBeVisible();
    for (const nom of ACTIONS_FICHE.filter((n) => n !== BOUTON_CORRIGER)) await expect(bouton(page, nom), `${nom} masqué pendant la correction`).toHaveCount(0);
    // Le bouton de la fiche est masqué : le seul « Corriger la date d’effet » restant est l'envoi du formulaire.
    await expect(bouton(page, BOUTON_CORRIGER)).toHaveCount(1);
    await expect(bouton(f, BOUTON_CORRIGER)).toHaveCount(1);
    await expect(champDate(f)).toHaveValue(fr(effetNote));
    await expect(f).toContainText(AIDE_CORRECTION);
    await expect(f).toContainText(`Résiliation reçue le ${fr(reception)} ; initiative : le client ; nature : Ordinaire, avec le préavis du contrat ; dernier jour du service noté : ${fr(effetNote)}.`);
    await expect(f).not.toContainText(ISO_OU_CODE);

    // Même date : refusée par l'écran, sans requête.
    const motif = `Date d’effet saisie par erreur ${suffixe}`;
    await champMotif(f).fill(motif);
    await bouton(f, BOUTON_CORRIGER).click();
    await expect(f.getByRole('alert')).toHaveText(REFUS_MEME_DATE);
    // Motif manquant : refusé par l'écran, sans requête.
    await champDate(f).fill(fr(corrigee));
    await champMotif(f).fill('');
    await bouton(f, BOUTON_CORRIGER).click();
    await expect(f.getByRole('alert')).toHaveText(MESSAGE_MOTIF);
    expect(envois).toHaveLength(0);

    // Veille de la réception : date passée, confirmation d'abord (rien n'est envoyé sans elle), puis refus du serveur (mêmes règles
    // qu'à la saisie), affiché, saisie gardée, rien d'écrit.
    await champDate(f).fill(fr(veilleReception));
    await champMotif(f).fill(motif);
    await bouton(f, BOUTON_CORRIGER).click();
    await expect(f).toContainText(EFFET_CORRIGE_PASSE(fr(veilleReception)));
    await expect(bouton(f, 'Confirmer la date passée')).toBeVisible();
    expect(envois).toHaveLength(0);
    await bouton(f, 'Confirmer la date passée').click();
    await expect(f.getByRole('alert').filter({ hasText: REFUS_AVANT_RECEPTION(fr(reception)) })).toBeVisible();
    await expect(f).toBeVisible();
    await expect(champDate(f)).toHaveValue(fr(veilleReception));
    await expect(champMotif(f)).toHaveValue(motif);
    expect(envois).toHaveLength(1);
    expect(await resiliation(contrat.id)).toEqual({ effet: `${effetNote}T00:00:00.000Z`, corrigeeLe: null, corrigeeParId: null });
    expect((await journal(contrat.id)).length).toBe(entreesAvant);

    // Changer la date retire la confirmation ; la date corrigée, passée, la redemande ; corrigée après elle.
    await champDate(f).fill(fr(corrigee));
    await expect(bouton(f, 'Confirmer la date passée')).toHaveCount(0);
    await bouton(f, BOUTON_CORRIGER).click();
    await expect(f).toContainText(EFFET_CORRIGE_PASSE(fr(corrigee)));
    expect(envois).toHaveLength(1);
    await bouton(f, 'Confirmer la date passée').click();
    await expect(f).toHaveCount(0);
    expect(envois.map((e) => e.corps)).toEqual([{ dateEffet: fr(veilleReception), motif }, { dateEffet: fr(corrigee), motif }]);

    // Avertissements du serveur, titrés pour la correction (B4 : jours qui relèvent des échéances).
    const zone = avertissements(page);
    await expect(zone).toContainText(TITRE_AVERTISSEMENTS);
    await expect(zone.locator('li')).toHaveText([JOURS_DUS(fr(`${mois}-18`), fr(corrigee))]);
    // Bloc de la résiliation : date corrigée, « Notée le … » gardée, « Date d’effet corrigée le … par … (motif : …) ».
    const bloc = blocResiliation(page);
    expect(await definitions(bloc)).toContainEqual(['Date d’effet (dernier jour du service, inclus)', fr(corrigee)]);
    await expect(bloc).toContainText(/Notée le \d{2}-\d{2}-\d{4} \d{2}:\d{2} par /);
    await expect(bloc).toContainText(new RegExp(`Date d’effet corrigée le ${fr(aujourdhui)} \\d{2}:\\d{2} par ${echapper(assistante.name)} \\(motif : ${echapper(motif)}\\)`));
    await expect(bloc).not.toContainText(ISO_OU_CODE);
    // Historique : « Correction de la date d’effet de la résiliation », ancienne et nouvelle date, motif, auteur.
    const entrees = historique(page).locator('li');
    await expect(entrees.nth(0).locator('span').first()).toHaveText(LIBELLE_HISTORIQUE);
    await expect(entrees.nth(0)).toContainText(`Dernier jour du service : ${fr(effetNote)} → ${fr(corrigee)}`);
    await expect(entrees.nth(0)).toContainText(`Motif : ${motif}`);
    await expect(entrees.nth(0)).toContainText(assistante.name);
    // Échéancier borné à la date corrigée : dernière période du 1er au 20, au prorata.
    await expect(echeancier(page)).toContainText(`Facturation jusqu’au ${fr(corrigee)} inclus : date d’effet de la résiliation notée.`);
    const derniere = echeancier(page).locator('tbody tr').last();
    await expect(derniere).toContainText(fr(corrigee));
    await expect(derniere.locator('td').nth(3)).toHaveText(montant);
    // Toujours pas d'annulation ; la correction reste proposée (date corrigée passée).
    await expect(bouton(page, 'Annuler la résiliation')).toHaveCount(0);
    await expect(bouton(page, BOUTON_CORRIGER)).toBeVisible();
    await bouton(zone, 'Fermer les avertissements').click();
    await expect(zone).toHaveCount(0);

    // Relecture par l'API : date, horodatage et auteur de la correction ; une entrée de journal, avec le motif ; échéancier.
    const relu = await resiliation(contrat.id);
    expect(relu.effet).toBe(`${corrigee}T00:00:00.000Z`);
    expect(relu.corrigeeParId).toBe(assistante.id);
    expect(typeof relu.corrigeeLe).toBe('string');
    const apres = await journal(contrat.id);
    expect(apres.length).toBe(entreesAvant + 1);
    expect(apres[0]).toMatchObject({ action: 'CORRECTION_RESILIATION', motif });
    const e = await lire<{ finResiliation: string; periodes: { debut: string; fin: string; totalHt: number }[] }>(`/contrats-recurrents/${contrat.id}/echeancier`);
    expect(e.finResiliation).toBe(corrigee);
    expect(e.periodes.at(-1)).toMatchObject({ debut, fin: corrigee, totalHt: centimes / 100 });
  });

  test('date d’effet notée aujourd’hui : « Annuler la résiliation » est proposée, « Corriger la date d’effet » ne l’est pas (B1)', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const { envoyer, abonnement, resilier } = outils(request, session.token);
    const aujourdhui = isoDe(dateDuJour());
    const debut = premierDuMoisAvant(aujourdhui, 1);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`correction non proposée ${suffixe}`);
    const contrat = await abonnement(client.id, `Abonnement résilié aujourd’hui ${suffixe}`, debut);
    await resilier(contrat.id, aujourdhui, aujourdhui);
    const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k3a4.du-jour.${suffixe}@iris.test`, name: `Assistante technique K3A4 du jour ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);
    const page = await connexion(assistante);
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: contrat.libelle })).toBeVisible();
    await expect(bouton(page, 'Annuler la résiliation')).toBeVisible();
    await expect(bouton(page, BOUTON_CORRIGER)).toHaveCount(0);
  });
});
