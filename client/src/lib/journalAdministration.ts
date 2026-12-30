// Libellés du journal des paramètres et des droits (JournalAdministration.tsx), sortis du composant pour
// être testés sous tsx --test (lot 6b-2, N3) : pas d'import de roles.ts, qui charge api.ts et
// import.meta.env, mais de lib/droits.ts, où roleLabel est défini (V-N6).
import { libelleJourSemaine, libelleJoursFeries, libelleJoursOuvres } from './calendrier';
import { roleLabel } from './droits';
import { LIBELLES_MODE_ENVOI } from './envoiMicrosoft365';
import { CHAMPS_MONTANTS_VERSION, LIBELLES_FAIT_GENERATEUR, LIBELLES_MODE_RECURRENT, baremeLisible, montantLisible, type ModeRecurrent } from './plansCommerciaux';

import { formatCompanyDateTime, jourFrancais } from './dateFormatting';
import { libelleCategorieEntreprise, libelleMoyenPaiementAttendu, libelleRegimeTva } from './identiteFiscale';
import { libellePays } from './pays';
import { libelleCategorie } from './categoriesTva';

// Montants des règles de rémunération (générales et versions des plans) : format français au journal (cadrage I-1b, M10 ;
// entrées `REMUNERATION` seulement, le reste de #816 suit son lot).
const CHAMPS_MONTANTS_REMUNERATION = new Set<string>(CHAMPS_MONTANTS_VERSION.map(([cle]) => cle));

// Libellés des actions journalisées ; une action absente de la liste garde son code. Sorties du composant avec
// les deux actions de la connexion Microsoft (#264), écrites au nom du compte lui-même.
export const ACTIONS_JOURNAL: Record<string, string> = {
  CREATION: 'Création',
  SUPPRESSION: 'Suppression',
  MODIFICATION: 'Modification',
  TYPE_COMPTE: 'Type de compte',
  RATTACHEMENT: 'Rattachement hiérarchique',
  AUSSI_COMMERCIAL: '« Aussi commercial »',
  // Date de fin du contrat d'un commercial modifiée par le super administrateur (lot (i), I-2a-1).
  FIN_CONTRAT: 'Date de fin du contrat',
  PERMISSIONS: 'Permissions',
  ACCES_FINANCE: 'Accès financier',
  ACTIVATION: 'Activation',
  DESACTIVATION: 'Désactivation',
  REVOCATION: 'Révocation',
  // Lot C-b des durées de conservation : levée d'un gel en cas de litige (type GEL_CONSERVATION).
  LEVEE: 'Levée',
  PUBLICATION: 'Publication',
  NOUVEAU_LIEN: 'Nouveau lien',
  FICHE_INTERVENANT: 'Fiche intervenant',
  LOGO_DOCUMENTS: 'Logo des documents',
  LOGO_DOCUMENTS_RETIRE: 'Logo des documents retiré',
  REACTIVATION: 'Réactivation',
  PASSAGE_MAIN_OEUVRE: 'Prestation passée en main d’œuvre',
  RETRAIT_MAIN_OEUVRE: 'Main d’œuvre redevenue prestation',
  RATTACHEMENT_MAIN_OEUVRE: 'Main d’œuvre rattachée',
  // Première connexion Microsoft d'un compte : ses identifiants immuables lui sont liés (ils ne sont pas journalisés).
  LIAISON_MICROSOFT: 'Liaison Microsoft enregistrée',
  // Connexion d'un compte lié sous une autre adresse que la sienne : avant, l'adresse du compte Iris, qui ne
  // change pas ; après, celle que Microsoft a renvoyée.
  ADRESSE_MICROSOFT_CHANGEE: 'Changement d’adresse Microsoft détecté',
  // Astreintes (lot J-2a, type ASTREINTE).
  ROULEMENT: 'Liste du roulement',
  PROPOSITION: 'Proposition du roulement',
  ECHANGE: 'Échange de techniciens',
  // Remplacement en cours de période (lot J-2b).
  REMPLACEMENT: 'Remplacement en cours de période',
  // Plans commerciaux (lot (i), I-1a, type REMUNERATION).
  VERSION_PLAN: 'Nouvelle version d’un plan commercial',
  ATTRIBUTION_PLAN: 'Attribution d’un plan commercial',
  RETRAIT_PLAN: 'Retrait du plan commercial',
  // Arrêté des commissions d'un mois (lot (i), I-2b-1, type REMUNERATION).
  ARRETE: 'Arrêté des commissions',
  // Régularisations motivées des commissions (lot (i), I-2b-2a, type REMUNERATION).
  REGULARISATION: 'Régularisation des commissions',
  ANNULATION_REGULARISATION: 'Annulation d’une régularisation des commissions',
  // Date de fin du contrat saisie dans un mois arrêté, portée au premier jour ouvert (R-1104-1, type REMUNERATION).
  FIN_CONTRAT_PORTEE: 'Date de fin du contrat portée au mois ouvert',
};

// Libellés des champs journalisés ; un champ absent de la liste garde son nom technique.
export const CHAMPS_JOURNAL: Record<string, string> = {
  role: 'Type de compte',
  estCommercial: 'Aussi commercial',
  dateFinContrat: 'Date de fin du contrat',
  accesFinance: 'Accès financier',
  permissions: 'Permissions',
  actif: 'Actif',
  // Financeur d'une location financée (lot K-6a) : sa fiche client, à l'ajout.
  client: 'Fiche client',
  responsableHierarchique: 'Responsable hiérarchique',
  ficheIntervenant: 'Fiche intervenant',
  // Changement d'adresse Microsoft détecté (#264).
  email: 'Adresse e-mail',
  margeCommercialeActive: 'Marge commerciale',
  tauxAcompteDefaut: 'Acompte par défaut (%)',
  seuilMargeFaible: 'Seuil de marge faible (%)',
  joursSansSaisie: 'Jours sans saisie',
  anticipationVisitesJours: 'Anticipation des visites (jours)',
  // Échéance de paiement des factures (lot « paramètres de facturation » ; RC-17 et QN-4).
  delaiPaiementJours: 'Délai de paiement par défaut (jours)',
  seuilEcheancePaiementJours: 'Seuil d’avertissement de l’échéance de paiement (jours)',
  // Bornes de la durée d'engagement d'un contrat récurrent (lot (k), K-1a-1).
  engagementMinMois: 'Engagement minimal (mois)',
  engagementMaxMois: 'Engagement maximal (mois)',
  // Remises pour paiement d'avance d'un abonnement à échoir (correctif des montants des contrats récurrents, 05-12-2026).
  tauxRemiseTrimestrielle: 'Remise pour paiement d’avance : trimestrielle (%)',
  tauxRemiseSemestrielle: 'Remise pour paiement d’avance : semestrielle (%)',
  tauxRemiseAnnuelle: 'Remise pour paiement d’avance : annuelle (%)',
  // Taux d'augmentation annuelle des abonnements (lot K-4a, NK-16).
  tauxAugmentationAbonnements: 'Augmentation annuelle des abonnements (%)',
  // Facturation automatique des contrats récurrents (lots K-2a et K-2b) : jour d'activation, vide quand elle est désactivée.
  facturationAutomatiqueDepuis: 'Facturation automatique depuis',
  // Calendrier de la société (lot K-2c) : jours de la semaine ouvrés et jours fériés retenus.
  joursOuvres: 'Jours ouvrés',
  joursFeries: 'Jours fériés retenus',
  // Horaires de la société (lot J-1) : début et fin du matin et de l'après-midi, vides quand ils ne sont pas réglés.
  horaireMatinDebut: 'Horaires : début du matin',
  horaireMatinFin: 'Horaires : fin du matin',
  horaireApresMidiDebut: 'Horaires : début de l’après-midi',
  horaireApresMidiFin: 'Horaires : fin de l’après-midi',
  // Astreintes (lot J-2) : module, relève hebdomadaire, liste du roulement et technicien d'une astreinte.
  astreintesActives: 'Astreintes',
  releveAstreinteJour: 'Relève des astreintes : jour',
  releveAstreinteHeure: 'Relève des astreintes : heure',
  roulement: 'Liste du roulement',
  technicien: 'Technicien d’astreinte',
  // Texte de la mention de régularisation d'une facture d'échéance (lot (k), K-1b-1 ; libellé de K-1b-3, choix C13).
  mentionRegularisation: 'Mention de régularisation de fin d’année',
  pasTempsPasseMinutes: 'Pas du temps passé (minutes)',
  tempsMinimumMinutes: 'Temps minimum facturé (minutes)',
  rentabiliteConducteur: 'Rentabilité : conducteur',
  rentabiliteHierarchie: 'Rentabilité : hiérarchie',
  rentabiliteDirecteurs: 'Rentabilité : directeurs',
  rentabiliteAssistantesTechniques: 'Rentabilité : assistantes techniques',
  planningActif: 'Planning',
  // Mode d'envoi des documents (lot 6b-1b, C-N1 de #411).
  modeEnvoi: 'Mode d’envoi des documents',
  suiviAdministratif: 'Prime de suivi administratif',
  // Plans commerciaux (lot (i), I-1a) : fait générateur, jour de coupure, plan, contenu d'une version et date d'effet ; `version` garde le libellé commun, plus bas.
  commissionFaitGenerateur: 'Fait générateur des commissions',
  commissionJourCoupure: 'Jour de coupure des commissions',
  commercialObligatoireDevis: 'Commercial obligatoire pour signer un devis',
  plan: 'Plan commercial',
  dateEffet: 'Date d’effet',
  attributionsAVenir: 'Attributions à venir',
  baremeStandard: 'Barème standard',
  baremeReduit: 'Barème réduit',
  objectifCaMensuel: 'Objectif de CA mensuel',
  primeObjectifCa: 'Prime d’objectif de CA',
  objectifMargeMensuel: 'Objectif de marge mensuel',
  primeObjectifMarge: 'Prime d’objectif de marge',
  primeSuiviAdministratif: 'Prime de suivi administratif (montant)',
  recurrentAbonnementMode: 'Commissions sur abonnements (mode)',
  recurrentAbonnementValeur: 'Commissions sur abonnements (pourcentage)',
  recurrentLocationMode: 'Commissions sur locations financées (mode)',
  recurrentLocationValeur: 'Commissions sur locations financées (pourcentage)',
  retractationAnnuleCommission: 'La rétractation du client annule la commission',
  libelleBaremeReduit: 'Libellé du barème réduit',
  journalConservationJours: 'Conservation (jours)',
  conservationSansLienComptableAns: 'Conservation des entrées de journal sans lien comptable (années)',
  conservationComptesRendusSupplementAns: 'Durée supplémentaire des comptes rendus (années)',
  // Gel en cas de litige (lot C-b) : client gelé, motif et date de pose.
  clientId: 'Client (identifiant)',
  motif: 'Motif',
  poseLe: 'Posé le',
  logoDocuments: 'Logo des documents',
  estMainOeuvre: 'Main d’œuvre',
  reference: 'Référence',
  nom: 'Nom',
  description: 'Description',
  categorie: 'Catégorie',
  tauxTva: 'TVA (%)',
  prixVenteHt: 'Prix de vente HT à l’heure, hors contrat',
  prixJourHorsContratHt: 'Prix de vente HT au forfait jour, hors contrat',
  prixHeureSousContratHt: 'Prix de vente HT à l’heure, sous contrat',
  prixJourSousContratHt: 'Prix de vente HT au forfait jour, sous contrat',
  prixDemiJourneeHorsContratHt: 'Prix de vente HT à la demi-journée, hors contrat',
  prixDemiJourneeSousContratHt: 'Prix de vente HT à la demi-journée, sous contrat',
  heuresParJour: 'Heures par jour',
  unite: 'Unité',
  prixAchatHt: 'Prix d’achat HT',
  dureeIndicativeMin: 'Durée indicative (min)',
  mainOeuvre: 'Main d’œuvre',
  // Identité de la société (PUT /api/company, type SOCIETE) ; `email` garde le libellé commun, plus haut. Champs de
  // l'identité fiscale depuis le lot FE-1a.
  raisonSociale: 'Raison sociale',
  nomCommercial: 'Nom commercial',
  siret: 'SIRET',
  tvaIntra: 'TVA intracommunautaire',
  adresse: 'Adresse',
  codePostal: 'Code postal',
  ville: 'Ville',
  // Code pays de la société depuis le lot FE-2a-1, lu en clair ; `pays`, le libellé en texte retiré par ce lot, garde son
  // libellé pour les entrées écrites avant lui.
  codePays: 'Pays',
  pays: 'Pays',
  telephone: 'Téléphone',
  siteWeb: 'Site web',
  logoUrl: 'URL du logo',
  prefixeFacture: 'Préfixe de facture',
  prefixeAvoir: 'Préfixe d’avoir',
  piedFacture: 'Pied de page des documents',
  // Couleurs de la société (lot « couleurs paramétrables », 18-12-2026) : cinq libellés distincts ; la couleur « principale »
  // d'avant le lot est celle des documents PDF, la secondaire n'est lue par aucun traitement.
  couleurPrimaire: 'Couleur des documents PDF',
  couleurSecondaire: 'Couleur secondaire (inutilisée)',
  couleurInterfaceFoncee: 'Couleur foncée de l’interface',
  couleurInterfacePrincipale: 'Couleur principale de l’interface',
  couleurInterfaceAccent: 'Couleur d’accent de l’interface',
  fuseauHoraire: 'Fuseau horaire',
  siren: 'SIREN',
  categorieEntreprise: 'Catégorie d’entreprise',
  regimeTva: 'Régime de TVA',
  dateObligation: 'Date d’obligation d’émission électronique',
  optionDebits: 'Option pour les débits',
  adresseReceptionStatuts: 'Adresse de réception des statuts (BT-34)',
  adresseReceptionFactures: 'Adresse de réception des factures',
  iban: 'IBAN',
  bic: 'BIC',
  moyenPaiementAttendu: 'Moyen de paiement attendu',
  controleFactureElectronique: 'Contrôle de la facture électronique avant le numéro',
  // Exercice comptable de la société (lot « Date de clôture de l'exercice »), journalisé sous le même type SOCIETE.
  exerciceDebut: 'Début de l’exercice',
  exerciceCloture: 'Clôture de l’exercice',
  exerciceFinFevrier: 'Clôture en fin février',
  // Cas de TVA à 0 % et codes d'unité (lot FE-2b-2 ; #862, N5), sous le type PARAMETRES ; `unite` et `actif` gardent les
  // libellés communs, plus haut.
  libelle: 'Libellé',
  tvaCategorie: 'Catégorie de TVA',
  tvaMotifCode: 'Code VATEX',
  tvaMotifTexte: 'Motif d’exonération',
  tvaMention: 'Mention imprimée',
  uniteCode: 'Code d’unité',
  // Versions des mentions légales et CGV (lot FE-2c-1, type PARAMETRES : création, publication, activation) ; `actif` garde
  // le libellé commun, plus haut.
  version: 'Version',
  mentions: 'Mentions légales',
  cgv: 'CGV',
  penalites: 'Pénalités',
  escompte: 'Conditions d’escompte',
  indemniteForfaitaire: 'Indemnité forfaitaire pour frais de recouvrement',
  publieeLe: 'Publiée le',
};

// Valeur lisible d'un champ journalisé. Le type de compte et le mode d'envoi s'affichent par leur
// libellé (« Microsoft 365 », « Messagerie seule »), et non par leur code ; un code inconnu reste tel quel,
// et un type de compte vide s'affiche « — » comme toute valeur vide (#206, choix par défaut, à confirmer).
// Lot FE-1a : la catégorie d'entreprise et le moyen de paiement attendu s'affichent par leur libellé, la date
// d'obligation en JJ-MM-AAAA ; l'option pour les débits, booléen, se lit « oui » ou « non ». Lot FE-2a-1 : le code pays de
// la société se lit par le libellé de son pays (« Pays inconnu » hors liste), jamais par son code. Lot « Date de clôture de
// l'exercice » : les dates de l'exercice en JJ-MM-AAAA, et sa règle de fin février par « Dernier jour de février » ou
// « 28 février ». Lot FE-2b-2 : la catégorie de TVA d'un cas se lit « libellé (code) », comme à l'écran. Lot FE-2c-1 : le jour
// de première publication d'une version des mentions légales en JJ-MM-AAAA.
// Valeurs des commissions sur contrats d'une version de plan (sous-lot I-4a) : pourcentages, écrits avec la virgule.
const CHAMPS_TAUX_DECIMAUX = new Set(['tauxRemiseTrimestrielle', 'tauxRemiseSemestrielle', 'tauxRemiseAnnuelle', 'tauxAugmentationAbonnements',
  'recurrentAbonnementValeur', 'recurrentLocationValeur']);
export function lisible(valeur: unknown, champ?: string, fuseau?: string): string {
  // Date de pose d'un gel (lot C-b) : instant enregistré, affiché en JJ-MM-AAAA au fuseau de la société.
  if (champ === 'poseLe' && fuseau && typeof valeur === 'string' && !Number.isNaN(Date.parse(valeur))) {
    return formatCompanyDateTime(valeur, fuseau, { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  if (champ === 'role' && typeof valeur === 'string' && valeur !== '') return roleLabel(valeur) || valeur;
  // Couleur de l'interface vide : la couleur d'Iris reprend (lot « couleurs paramétrables »), et non une couleur retirée.
  if ((champ === 'couleurInterfaceFoncee' || champ === 'couleurInterfacePrincipale' || champ === 'couleurInterfaceAccent')
    && (valeur === null || valeur === undefined || valeur === '')) return 'couleur d’Iris';
  if (champ === 'facturationAutomatiqueDepuis' && (valeur === null || valeur === undefined || valeur === '')) return 'désactivée';
  if (champ === 'joursOuvres' && Array.isArray(valeur)) return libelleJoursOuvres(valeur.filter((v): v is number => typeof v === 'number'));
  if (champ === 'joursFeries' && Array.isArray(valeur)) return libelleJoursFeries(valeur.filter((v): v is string => typeof v === 'string'));
  if (champ === 'roulement' && Array.isArray(valeur)) return valeur.length ? valeur.map((v, i) => `${i + 1}. ${String(v)}`).join(', ') : 'vide';
  if (champ === 'releveAstreinteJour' && typeof valeur === 'number') return libelleJourSemaine(valeur);
  if (valeur === null || valeur === undefined || valeur === '') return '—';
  if (champ === 'modeEnvoi' && typeof valeur === 'string') return Object.hasOwn(LIBELLES_MODE_ENVOI, valeur) ? LIBELLES_MODE_ENVOI[valeur] : valeur;
  if (champ === 'categorieEntreprise' && typeof valeur === 'string') return libelleCategorieEntreprise(valeur);
  if (champ === 'regimeTva' && typeof valeur === 'string') return libelleRegimeTva(valeur);
  if (champ === 'moyenPaiementAttendu' && typeof valeur === 'string') return libelleMoyenPaiementAttendu(valeur);
  if (champ === 'codePays' && typeof valeur === 'string') return libellePays(valeur);
  if (champ === 'dateObligation' && typeof valeur === 'string' && /^\d{4}-\d{2}-\d{2}/.test(valeur)) return jourFrancais(valeur);
  if ((champ === 'exerciceDebut' || champ === 'exerciceCloture' || champ === 'publieeLe' || champ === 'facturationAutomatiqueDepuis' || champ === 'dateEffet' || champ === 'dateFinContrat') && typeof valeur === 'string' && /^\d{4}-\d{2}-\d{2}/.test(valeur)) return jourFrancais(valeur);
  // Plans commerciaux (lot (i), I-1a) : fait générateur en clair, attributions annulées « JJ-MM-AAAA : plan ».
  if (champ === 'commissionFaitGenerateur' && typeof valeur === 'string') return Object.hasOwn(LIBELLES_FAIT_GENERATEUR, valeur) ? LIBELLES_FAIT_GENERATEUR[valeur] : valeur;
  // Mode des commissions sur contrats (sous-lot I-4a) : en clair, jamais sous son code.
  if ((champ === 'recurrentAbonnementMode' || champ === 'recurrentLocationMode') && typeof valeur === 'string') {
    return Object.hasOwn(LIBELLES_MODE_RECURRENT, valeur) ? LIBELLES_MODE_RECURRENT[valeur as ModeRecurrent] : valeur;
  }
  if (champ === 'attributionsAVenir' && Array.isArray(valeur)) {
    return valeur.map((a) => {
      const { dateEffet, plan } = (a ?? {}) as { dateEffet?: unknown; plan?: unknown };
      const jour = typeof dateEffet === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateEffet) ? jourFrancais(dateEffet) : String(dateEffet ?? '');
      return `${jour} : ${typeof plan === 'string' && plan ? plan : 'aucun plan'}`;
    }).join(', ') || 'aucune';
  }
  if ((champ === 'baremeStandard' || champ === 'baremeReduit') && Array.isArray(valeur)) return baremeLisible(valeur);
  if (CHAMPS_MONTANTS_REMUNERATION.has(champ ?? '') && (typeof valeur === 'number' || typeof valeur === 'string')) return montantLisible(valeur);
  if (champ === 'tvaCategorie' && typeof valeur === 'string') return libelleCategorie(valeur);
  if (champ === 'exerciceFinFevrier' && typeof valeur === 'boolean') return valeur ? 'Dernier jour de février' : '28 février';
  if (typeof valeur === 'boolean') return valeur ? 'oui' : 'non';
  // Taux en pourcentage des contrats récurrents (remises, augmentation annuelle : lot K-4a) : virgule décimale, comme à la
  // saisie (« 2,5 » et non « 2.5 » ; micro-arbitrage d'affichage, choix par défaut, à confirmer).
  if (CHAMPS_TAUX_DECIMAUX.has(champ ?? '') && typeof valeur === 'number') return String(valeur).replace('.', ',');
  if (Array.isArray(valeur)) return valeur.length ? valeur.map((v) => lisible(v)).join(', ') : 'aucune';
  if (typeof valeur === 'object') return JSON.stringify(valeur);
  return String(valeur);
}
