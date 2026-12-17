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
};

// Noms des types protégés dans la phrase de conservation : minuscule initiale, sans la précision entre parenthèses
// du filtre.
const NOMS_TYPES_PROTEGES: Record<string, string> = {
  SOCIETE: 'identité et exercice comptable de la société',
  PARAMETRES: 'paramètres',
  MAIN_OEUVRE: 'mains d’œuvre',
  CONSERVATION_JOURNAL: 'conservation du journal',
};

const NOMBRES_EN_LETTRES = ['un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix'];

// Un type inconnu de la table : son libellé du filtre en minuscule initiale, ou à défaut son code.
function nomTypeProtege(type: string): string {
  const nom = NOMS_TYPES_PROTEGES[type];
  if (nom) return nom;
  const libelle = LIBELLES_TYPES_JOURNAL[type];
  return libelle ? libelle.charAt(0).toLowerCase() + libelle.slice(1) : type;
}

// De un à dix en lettres, au-delà en chiffres ; « an » au singulier pour un.
function dureeEnAns(ans: number): string {
  const nombre = Number.isInteger(ans) && ans >= 1 && ans <= NOMBRES_EN_LETTRES.length ? NOMBRES_EN_LETTRES[ans - 1] : String(ans);
  return `${nombre} ${ans === 1 ? 'an' : 'ans'}`;
}

// Phrase de conservation de l'en-tête du journal (NC-2, réponse de Nelson « QC3 : A » du 06-12-2026) : les types qui
// tracent un référentiel de facturation, reçus de l'API dans leur ordre, sont gardés plus longtemps que la durée
// réglée, depuis le 31-12 de l'année de l'entrée ou, si elle est plus tardive, depuis la clôture de l'exercice qui la contient (E6 (2),
// réponse « E6: ok » du 13-12-2026, puis réponse de Nelson du 17-12-2026 « Oui, la date la plus tardive »). Sans type protégé, le texte d'avant NC-2.
export function texteConservationJournal(conservationJours: number, typesProteges: readonly string[], ans: number): string {
  if (!typesProteges.length) return `Les entrées sont conservées ${conservationJours} jours.`;
  const noms = typesProteges.map(nomTypeProtege).join(', ');
  return `Les entrées sont conservées ${conservationJours} jours, sauf celles qui tracent un référentiel de facturation (${noms}), conservées ${dureeEnAns(ans)} comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (obligation fiscale) ; tant que cet exercice n’est pas connu (date de clôture non renseignée dans le bloc « Exercice comptable » de la page Société, ou entrée antérieure au premier exercice), elles ne sont pas supprimées.`;
}

// Avertissement sous le réglage de la durée, réservé au super administrateur. La durée des types protégés est celle
// que rend l'API (conservationReferentielsAns), seule source, jamais écrite ici.
export function texteReductionConservation(ans: number): string {
  return `Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées ${dureeEnAns(ans)} comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient. La durée conforme au RGPD reste à faire valider par le cabinet juridique.`;
}
