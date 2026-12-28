// Types et conservation du journal des paramètres et des droits (JournalAdministration.tsx), sortis du composant
// pour être testés sous tsx --test (NC-2) : aucun import, ni d'api.ts ni d'import.meta.env.

// Libellés des types d'entrées, au filtre « Type » et dans la colonne du même nom ; un type absent de la liste garde
// son code.
export const LIBELLES_TYPES_JOURNAL: Record<string, string> = {
  COMPTE: 'Droits d’un compte',
  // Cas de TVA à 0 % et codes d'unité (lots FE-2b-1 et FE-2b-2), journalisés sous le même type.
  PARAMETRES: 'Paramètres (marge, acompte, alertes, destinataires, cas de TVA à 0 %, codes d’unité)',
  MODULES: 'Modules',
  REMUNERATION: 'Rémunération commerciale',
  PRIME_COMMERCIAL: 'Prime mensuelle d’un commercial',
  SOCIETE: 'Société (identité et exercice comptable)',
  CLE_INTEGRATION: 'Clés d’intégration',
  PARTAGE_PLANNING: 'Partage public du planning',
  CONSERVATION_JOURNAL: 'Conservation du journal',
  MAIN_OEUVRE: 'Mains d’œuvre (prix de vente)',
  INTERVENANT: 'Fiche intervenant',
  // Lot C-b des durées de conservation : pose et levée d'un gel, entrées réservées au super administrateur.
  GEL_CONSERVATION: 'Gel en cas de litige',
  // Lot K-6a : ajout, désactivation et réactivation d'un financeur d'une location financée.
  FINANCEUR: 'Financeurs des locations financées',
  // Lot J-2 : liste du roulement, proposition, changement de technicien, échange, publication et suppression d'une astreinte.
  ASTREINTE: 'Astreintes',
};

// Type des entrées d'un gel en cas de litige (pose et levée) : gardées comme les entrées sans lien comptable, et jamais
// supprimées tant que le client est gelé (réponse de Nelson du 21-12-2026 à la question QN-964-1, « Cinq ans, gardée pendant
// le gel » ; même code que TYPE_JOURNAL_TRACE_GEL du serveur, recopié ici : ce fichier n'importe rien).
export const TYPE_JOURNAL_GEL = 'GEL_CONSERVATION';

// Types dont les entrées sont réservées au super administrateur : absents du filtre « Type » des autres comptes.
export const TYPES_JOURNAL_RESERVES_SUPER_ADMIN: readonly string[] = ['CLE_INTEGRATION', TYPE_JOURNAL_GEL];

// Noms des types protégés dans la phrase de conservation : minuscule initiale, sans la précision entre parenthèses
// du filtre.
const NOMS_TYPES_PROTEGES: Record<string, string> = {
  SOCIETE: 'identité et exercice comptable de la société',
  PARAMETRES: 'paramètres',
  MAIN_OEUVRE: 'mains d’œuvre',
  CONSERVATION_JOURNAL: 'conservation du journal',
};

const NOMBRES_EN_LETTRES = ['un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix'];

// Un type inconnu de la table : son libellé du filtre en minuscule initiale, ou à défaut son code. Exportée pour l'onglet
// « Conservation » (lib/conservationDonnees.ts), qui nomme aussi les autres types.
export function nomTypeProtege(type: string): string {
  const nom = NOMS_TYPES_PROTEGES[type];
  if (nom) return nom;
  const libelle = LIBELLES_TYPES_JOURNAL[type];
  return libelle ? libelle.charAt(0).toLowerCase() + libelle.slice(1) : type;
}

// De un à dix en lettres, au-delà en chiffres ; « an » au singulier pour un. Exportée pour l'onglet « Conservation ».
export function dureeEnAns(ans: number): string {
  const nombre = Number.isInteger(ans) && ans >= 1 && ans <= NOMBRES_EN_LETTRES.length ? NOMBRES_EN_LETTRES[ans - 1] : String(ans);
  return `${nombre} ${ans === 1 ? 'an' : 'ans'}`;
}

// Phrase de conservation de l'en-tête du journal (NC-2, réponse de Nelson « QC3 : A » du 06-12-2026) : les types qui
// tracent un référentiel de facturation, reçus de l'API dans leur ordre, sont gardés plus longtemps que la durée
// réglée, depuis le 31-12 de l'année de l'entrée ou, si elle est plus tardive, depuis la clôture de l'exercice qui la contient (E6 (2),
// réponse « E6: ok » du 13-12-2026, puis réponse de Nelson du 17-12-2026 « Oui, la date la plus tardive »). Sans type protégé, le texte d'avant NC-2.
// Suivie, dans les deux cas, de la phrase des entrées d'un gel en cas de litige, gardées la durée des entrées sans lien
// comptable (ansSansLien, lue de l'API : conservationSansLienComptableAns) et tant que le client est gelé (réponse du 21-12-2026).
export function texteConservationJournal(conservationJours: number, typesProteges: readonly string[], ans: number, ansSansLien: number, typesRemuneration: readonly string[] = []): string {
  const gel = phraseConservationGel(ansSansLien);
  const nomsRemuneration = typesRemuneration.map(nomTypeProtege).join(', ');
  if (!typesProteges.length) {
    const remunerationSeule = typesRemuneration.length ? ` Celles de la rémunération des commerciaux (${nomsRemuneration}) sont conservées ${dureeEnAns(ans)} comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient.` : '';
    return `Les entrées sont conservées ${conservationJours} jours.${remunerationSeule} ${gel}`;
  }
  const remuneration = typesRemuneration.length ? ` Celles de la rémunération des commerciaux (${nomsRemuneration}) sont conservées de même.` : '';
  const noms = typesProteges.map(nomTypeProtege).join(', ');
  return `Les entrées sont conservées ${conservationJours} jours, sauf celles qui tracent un référentiel de facturation (${noms}), conservées ${dureeEnAns(ans)} comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (obligation fiscale) ; tant que cet exercice n’est pas connu (date de clôture non renseignée dans le bloc « Exercice comptable » de la page Société, ou entrée antérieure au premier exercice), elles ne sont pas supprimées.${remuneration} ${gel}`;
}

// « compté » au singulier pour un an, comme à l'onglet « Conservation » (relecture de #958).
function comptesDepuis(ans: number): string {
  return `${dureeEnAns(ans)} ${ans === 1 ? 'compté' : 'comptés'}`;
}

function phraseConservationGel(ansSansLien: number): string {
  return `Les entrées d’un gel en cas de litige sont conservées ${comptesDepuis(ansSansLien)} depuis le 31-12 de leur année, et jamais supprimées tant que le client est gelé.`;
}

// Avertissement sous le réglage de la durée, réservé au super administrateur. La durée des types protégés est celle
// que rend l'API (conservationReferentielsAns), seule source, jamais écrite ici ; de même pour celle des entrées d'un gel
// (conservationSansLienComptableAns).
// Types de la rémunération des commerciaux (typesRemuneration de l'API, I-2b-1) : gardés comme les référentiels, nommés aussi.
export function texteReductionConservation(ans: number, ansSansLien: number, typesRemuneration: readonly string[] = []): string {
  const remuneration = typesRemuneration.length ? ` ; celles de la rémunération des commerciaux (${typesRemuneration.map(nomTypeProtege).join(', ')}) de même` : '';
  return `Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées ${dureeEnAns(ans)} comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient${remuneration} ; celles d’un gel en cas de litige restent conservées ${comptesDepuis(ansSansLien)} depuis le 31-12 de leur année, et tant que le client est gelé. La durée conforme au RGPD reste à faire valider par le cabinet juridique.`;
}

// Durée des entrées de journal sans lien comptable (lot B des durées de conservation ; QN-C4 A, réponse de Nelson du
// 18-12-2026 « Oui, toutes les recommandations » : cinq ans à l'installation). Bornes du réglage : celles de l'API (1 à 5 ans, plafond retenu pour lever la réserve RB-955-1 de l'avis de l'expert-comptable sur #955 ;
// confirmé par Nelson le 19-12-2026, « Oui, cinq ans au plus »). Libellé et aide : N11 du contrôle de cohérence du cadrage ; textes : choix par défaut, à
// confirmer.
// Libellé du réglage de la durée du journal (onglet « Journal »), sorti en constante pour être éprouvé par les tests.
export const LIBELLE_CONSERVATION_JOURNAL_JOURS = 'Durée de conservation des autres entrées (jours, 90 au plus)';
export const CONSERVATION_SANS_LIEN_ANS_MIN = 1;
export const CONSERVATION_SANS_LIEN_ANS_MAX = 5;
export const LIBELLE_CONSERVATION_SANS_LIEN = 'Conservation des entrées de journal sans lien comptable (années)';
export const AIDE_CONSERVATION_SANS_LIEN = 'Désactivations et réactivations de fiches clients, passages de la génération des visites, historique d’une chaîne d’interventions sans facture ni avoir émis, une fois close, entrées d’un gel en cas de litige (jamais supprimées tant que le client est gelé) : durée comptée depuis le 31-12 de l’année de l’entrée (de la dernière activité, pour une chaîne d’interventions). Les entrées liées à la comptabilité sont gardées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (règle légale). Aucune fiche, pièce, intervention ni aucun compte rendu n’est supprimé.';
// Avertissement sous l'aide, comme celui de la durée du journal (texteReductionConservation). Aide et avertissement : textes de
// la note N-955-4 de l'avis de l'expert-comptable du 18-12-2026 sur #955.
export const AVERTISSEMENT_REDUCTION_SANS_LIEN = 'Réduire la durée supprime aussitôt les entrées sans lien comptable devenues plus anciennes que la nouvelle durée. La durée conforme au RGPD reste à faire valider par le cabinet juridique.';

// Message affiché après l'enregistrement de la durée.
export function texteDureeSansLienEnregistree(ans: number): string {
  return `Conservation des entrées sans lien comptable : ${dureeEnAns(ans)}.`;
}

// Durée supplémentaire de conservation des comptes rendus (lot C-a des durées de conservation ; QN-C3 A, réponse de Nelson
// du 18-12-2026 « Oui, toutes les recommandations » : 0 à l'installation ; signés ou non depuis le lot C-b, réponse de Nelson
// du 19-12-2026 « Comme un compte rendu signé »). Bornes du réglage : celles de l'API (0 à 10 ans, choix par défaut, à
// confirmer). Libellé, aide et avertissement : choix par défaut, à confirmer ; l'aide ne cite pas la durée légale, que
// l'onglet « Conservation » lit de l'API (N6 du contrôle avant la fusion de #962).
export const CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MIN = 0;
export const CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MAX = 10;
export const LIBELLE_CONSERVATION_COMPTES_RENDUS = 'Durée supplémentaire des comptes rendus (années)';
export const AIDE_CONSERVATION_COMPTES_RENDUS = 'Ajoutée à la durée de la règle légale, qu’elle ne réduit jamais : un compte rendu, sa signature éventuelle et leurs entrées du journal sont supprimés ensemble à son échéance. Utile, par exemple, pour des travaux couverts par une garantie (à voir avec le juriste et l’assureur de la société). Aucune à l’installation.';
export const AVERTISSEMENT_REDUCTION_COMPTES_RENDUS = 'Réduire la durée supprime aussitôt les comptes rendus dont la nouvelle échéance est passée.';

// Message affiché après l'enregistrement de la durée supplémentaire.
export function texteDureeComptesRendusEnregistree(ans: number): string {
  return `Durée supplémentaire de conservation des comptes rendus : ${ans === 0 ? 'aucune' : dureeEnAns(ans)}.`;
}
