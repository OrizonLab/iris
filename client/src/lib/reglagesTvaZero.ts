// Réglages « Cas de TVA à 0 % » et « Codes d’unité » de la page « TVA à 0 % et unités » (lot FE-2b-2 ; cadrage, § 2.1).
// Logique du formulaire, sans import de api.ts, testable sous tsx --test. Le client ne recopie aucune règle de la norme :
// les codes VATEX proposés pour une catégorie sont ceux que rend GET /api/listes-officielles (categories[].codesVatex,
// jamais paires, qui ignore N-11), et un refus de l'API s'affiche tel quel.

export type CasTvaZero = {
  id: string; libelle: string; tvaCategorie: string; tvaMotifCode: string | null; tvaMotifTexte: string | null;
  tvaMention: string; actif: boolean; updatedAt: string;
};
export type CodeUnite = { id: string; unite: string; uniteCode: string; updatedAt: string };
export type CategorieOfficielle = { code: string; libelle: string; motifExige: boolean; codesVatex: string[]; mentionContient: string | null };
export type ListesOfficielles = { codesUnite: string[]; codesVatex: string[]; paires: Record<string, string>; categories: CategorieOfficielle[] };

export type FormulaireCas = { libelle: string; tvaCategorie: string; tvaMotifCode: string; tvaMotifTexte: string; tvaMention: string };
export const FORMULAIRE_CAS_VIDE: FormulaireCas = { libelle: '', tvaCategorie: '', tvaMotifCode: '', tvaMotifTexte: '', tvaMention: '' };

// Textes d'aide (avis sur le cadrage FE-2b, N-8 et N-5 ; M-16) et pages vides.
export const AIDE_CAS_AE = 'La mention doit contenir « Autoliquidation ». Un contrat de sous-traitance unique est autoliquidé en entier ; Iris ne vérifie pas le rattachement des lignes aux contrats.';
export const AIDE_UNITES = 'L’unité est comparée au texte exact, majuscules comprises : saisissez chaque graphie employée, par exemple « heure » et « Heure ».';
export const VIDE_CAS = 'Aucun cas saisi : le contenu se saisit à l’installation, sur avis du cabinet.';
export const VIDE_UNITES = 'Aucun code d’unité saisi : le contenu se saisit à l’installation, sur avis du cabinet.';

const categorieOfficielle = (listes: ListesOfficielles, categorie: string) => listes.categories.find((c) => c.code === categorie);

export const codesVatexPour = (listes: ListesOfficielles, categorie: string): string[] => categorieOfficielle(listes, categorie)?.codesVatex ?? [];
export const motifExige = (listes: ListesOfficielles, categorie: string): boolean => categorieOfficielle(listes, categorie)?.motifExige ?? false;
export const mentionContient = (listes: ListesOfficielles, categorie: string): string | null => categorieOfficielle(listes, categorie)?.mentionContient ?? null;

// Nouvelle catégorie : un champ masqué se vide (N9), sans quoi l'API refuserait une valeur invisible. Le motif (code et
// texte) quand la catégorie n'en exige pas ; le code VATEX quand il n'appartient pas à la nouvelle catégorie.
export function formulaireApresCategorie(form: FormulaireCas, listes: ListesOfficielles, categorie: string): FormulaireCas {
  const avecMotif = motifExige(listes, categorie);
  const codeGarde = avecMotif && codesVatexPour(listes, categorie).includes(form.tvaMotifCode) ? form.tvaMotifCode : '';
  return { ...form, tvaCategorie: categorie, tvaMotifCode: codeGarde, tvaMotifTexte: avecMotif ? form.tvaMotifTexte : '' };
}

// Corps de POST /api/cas-tva-zero et de PUT /api/cas-tva-zero/:id : textes nettoyés des espaces de bord ; code et texte du
// motif vides → null.
export function corpsCas(form: FormulaireCas) {
  return {
    libelle: form.libelle.trim(),
    tvaCategorie: form.tvaCategorie.trim(),
    tvaMotifCode: form.tvaMotifCode.trim() || null,
    tvaMotifTexte: form.tvaMotifTexte.trim() || null,
    tvaMention: form.tvaMention.trim(),
  };
}

export const formulaireDepuisCas = (cas: CasTvaZero): FormulaireCas => ({
  libelle: cas.libelle, tvaCategorie: cas.tvaCategorie, tvaMotifCode: cas.tvaMotifCode ?? '', tvaMotifTexte: cas.tvaMotifTexte ?? '', tvaMention: cas.tvaMention,
});

export const etatCas = (actif: boolean): 'Actif' | 'Désactivé' => (actif ? 'Actif' : 'Désactivé');
