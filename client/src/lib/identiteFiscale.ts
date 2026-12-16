// Identité fiscale de la société (lot FE-1a), écran Société : libellés et passage entre la réponse de GET /api/company et
// la saisie du formulaire. Module sans import de api.ts, testable sous tsx --test. Le serveur reste seul juge des formats
// (server/src/domaines/administration/identiteFiscale.ts) : l'écran affiche son refus.
import { jourFrancais } from './dateFormatting';
import { MOYENS_REGLEMENT, libelleMoyen } from './reglements';

export const NON_RENSEIGNE = 'Non renseigné';

// Catégories d'entreprise (choix par défaut 3 du cadrage, à confirmer) : codes enregistrés et libellés affichés.
export const CATEGORIES_ENTREPRISE = [
  { valeur: 'GE', libelle: 'Grande entreprise' },
  { valeur: 'ETI', libelle: 'Entreprise de taille intermédiaire (ETI)' },
  { valeur: 'PME', libelle: 'PME' },
  { valeur: 'MICRO', libelle: 'Micro-entreprise' },
] as const;

// Régimes de TVA de la société (réponse de Nelson du 13-12-2026 à FE-1 Q2, « A » : liste fermée, sans valeur par défaut, à
// confirmer par le cabinet, Q-10) : codes enregistrés et libellés de la question ; le régime simplifié, supprimé au 01-01-2027, est
// retiré (réserve R-932-1 de l'avis de l'expert-comptable sur #932).
export const REGIMES_TVA = [
  { valeur: 'REEL_NORMAL_MENSUEL', libelle: 'Réel normal mensuel' },
  { valeur: 'REEL_NORMAL_TRIMESTRIEL', libelle: 'Réel normal trimestriel' },
  { valeur: 'FRANCHISE_EN_BASE', libelle: 'Franchise en base' },
] as const;

// Option pour les débits : trois états, enregistrés null, true ou false.
export const OPTIONS_DEBITS = [
  { valeur: 'oui', libelle: 'Oui' },
  { valeur: 'non', libelle: 'Non' },
] as const;

// Moyens de paiement attendus : la liste des moyens de règlement, verrouillée jusqu'au lot P3 du paramétrage.
export const MOYENS_PAIEMENT_ATTENDUS = MOYENS_REGLEMENT;

// Libellé d'une catégorie ; un code inconnu reste tel quel, une valeur vide vaut « Non renseigné ».
export function libelleCategorieEntreprise(code: string | null | undefined): string {
  if (!code) return NON_RENSEIGNE;
  return CATEGORIES_ENTREPRISE.find((categorie) => categorie.valeur === code)?.libelle ?? code;
}

// Libellé d'un régime de TVA ; un code inconnu reste tel quel, une valeur vide vaut « Non renseigné ».
// Aide de la liste (texte proposé par l'avis de l'expert-comptable sur #932, section 5, point 4).
export const AIDE_REGIME_TVA = 'Régime d’imposition à la TVA déclaré à l’administration. Une entreprise au « mini-réel » choisit le réel normal. Le régime simplifié d’imposition à la TVA est supprimé à compter du 01-01-2027 (loi n° 2025-127 du 14 février 2025, art. 38). À communiquer aussi à la plateforme agréée, comme tout changement de régime.';

export function libelleRegimeTva(code: string | null | undefined): string {
  if (!code) return NON_RENSEIGNE;
  return REGIMES_TVA.find((regime) => regime.valeur === code)?.libelle ?? code;
}

export function libelleOptionDebits(valeur: boolean | null | undefined): string {
  if (valeur === true) return 'Oui';
  if (valeur === false) return 'Non';
  return NON_RENSEIGNE;
}

export function libelleMoyenPaiementAttendu(code: string | null | undefined): string {
  return code ? libelleMoyen(code) : NON_RENSEIGNE;
}

// Champs tels que GET /api/company les rend. L'IBAN et le BIC ne sont rendus qu'à l'administration : absents, l'écran ne
// les montre pas et ne les renvoie pas.
export type IdentiteFiscaleLue = {
  siren?: string | null; categorieEntreprise?: string | null; dateObligation?: string | null; optionDebits?: boolean | null;
  adresseReceptionStatuts?: string | null; adresseReceptionFactures?: string | null; iban?: string | null; bic?: string | null;
  moyenPaiementAttendu?: string | null; controleFactureElectronique?: boolean; regimeTva?: string | null;
};

// Saisie du formulaire : des chaînes, la date en JJ-MM-AAAA, l'option pour les débits en « oui », « non » ou vide.
export type SaisieIdentiteFiscale = {
  siren: string; categorieEntreprise: string; dateObligation: string; optionDebits: '' | 'oui' | 'non';
  adresseReceptionStatuts: string; adresseReceptionFactures: string; iban: string; bic: string; moyenPaiementAttendu: string;
  controleFactureElectronique: boolean; regimeTva: string;
};

export const avecCoordonneesBancaires = (societe: object) => 'iban' in societe || 'bic' in societe;

export function saisieIdentiteFiscale(societe: IdentiteFiscaleLue): SaisieIdentiteFiscale {
  return {
    siren: societe.siren ?? '',
    categorieEntreprise: societe.categorieEntreprise ?? '',
    // Date seule rendue à minuit UTC (…T00:00:00.000Z) : lue telle quelle, sans fuseau.
    dateObligation: societe.dateObligation ? jourFrancais(societe.dateObligation) : '',
    optionDebits: societe.optionDebits === true ? 'oui' : societe.optionDebits === false ? 'non' : '',
    adresseReceptionStatuts: societe.adresseReceptionStatuts ?? '',
    adresseReceptionFactures: societe.adresseReceptionFactures ?? '',
    iban: societe.iban ?? '',
    bic: societe.bic ?? '',
    moyenPaiementAttendu: societe.moyenPaiementAttendu ?? '',
    controleFactureElectronique: societe.controleFactureElectronique === true,
    regimeTva: societe.regimeTva ?? '',
  };
}

// Corps envoyé à PUT /api/company avec le reste de la fiche. Une liste laissée sur « Non renseigné », une date vide et
// l'option non renseignée partent à null ; les textes partent tels quels, le serveur ramenant un texte vide à null. L'IBAN
// et le BIC ne partent que s'ils ont été lus : sans eux, l'enregistrement ne les efface pas.
export function corpsIdentiteFiscale(saisie: SaisieIdentiteFiscale, coordonneesBancaires: boolean): Record<string, string | boolean | null> {
  const corps: Record<string, string | boolean | null> = {
    siren: saisie.siren,
    categorieEntreprise: saisie.categorieEntreprise || null,
    dateObligation: saisie.dateObligation.trim() || null,
    optionDebits: saisie.optionDebits === 'oui' ? true : saisie.optionDebits === 'non' ? false : null,
    adresseReceptionStatuts: saisie.adresseReceptionStatuts,
    adresseReceptionFactures: saisie.adresseReceptionFactures,
    moyenPaiementAttendu: saisie.moyenPaiementAttendu || null,
    controleFactureElectronique: saisie.controleFactureElectronique,
    regimeTva: saisie.regimeTva || null,
  };
  if (coordonneesBancaires) {
    corps.iban = saisie.iban;
    corps.bic = saisie.bic;
  }
  return corps;
}
