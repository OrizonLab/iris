// Identité fiscale d'un client (lot FE-1c), fiche client et création : libellés des types de client, passage entre la fiche
// (GET /api/clients/:id) et la saisie du formulaire, libellés du journal de la fiche. Module sans import de api.ts, testable
// sous tsx --test. Le serveur reste seul juge (server/src/domaines/clients/metier.ts) : l'écran affiche son refus.
import { libellePays } from './pays';

// Six types de client (N-09) : codes enregistrés et libellés affichés ; aucun code n'est montré à l'écran.
export const TYPES_CLIENT = [
  { valeur: 'B2B_FRANCE', libelle: 'B2B France' },
  { valeur: 'B2B_UE', libelle: 'B2B UE' },
  { valeur: 'B2B_HORS_UE', libelle: 'B2B hors UE' },
  { valeur: 'PARTICULIER', libelle: 'Particulier' },
  { valeur: 'ENTITE_PUBLIQUE', libelle: 'Entité publique' },
  { valeur: 'ASSOCIATION', libelle: 'Association' },
] as const;
export type TypeClient = typeof TYPES_CLIENT[number]['valeur'];
// Type présélectionné à la création : celui que le serveur donne à un client créé sans type (choix par défaut 15, à confirmer).
export const TYPE_CLIENT_PAR_DEFAUT: TypeClient = 'B2B_FRANCE';
// Types dont le SIREN est exigé pour signer un devis ou émettre une facture (lot FE-2d-2, réponse Q1 A de Nelson du
// 13-12-2026) : copie de TYPES_CLIENT_SIREN_EXIGE du serveur (clients/metier.ts), comparée par un test.
export const TYPES_CLIENT_SIREN_EXIGE: readonly TypeClient[] = ['B2B_FRANCE', 'ENTITE_PUBLIQUE'];
export const sirenExige = (typeClient: unknown): boolean => (TYPES_CLIENT_SIREN_EXIGE as readonly unknown[]).includes(typeClient);

export const estParticulier = (type: string | null | undefined) => type === 'PARTICULIER';

// Libellé d'un type ; une valeur absente vaut « Non renseigné », un code inconnu « Type inconnu » (aucun code brut affiché).
export function libelleTypeClient(code: string | null | undefined): string {
  if (!code) return 'Non renseigné';
  return TYPES_CLIENT.find((type) => type.valeur === code)?.libelle ?? 'Type inconnu';
}

// Pour un particulier, le nom complet tient lieu de raison sociale.
export const libelleNomClient = (type: string) => (estParticulier(type) ? 'Nom complet' : 'Raison sociale');

// Identité telle que la fiche la rend.
export type IdentiteClientLue = {
  raisonSociale: string; typeClient?: string | null; siren?: string | null; siret?: string | null; tvaIntra?: string | null;
  adresseFacturationElectronique?: string | null;
};

// Saisie du formulaire : des chaînes, le type par son code.
export type IdentiteClientSaisie = {
  raisonSociale: string; typeClient: string; siren: string; siret: string; tvaIntra: string; adresseFacturationElectronique: string;
};

export const SAISIE_IDENTITE_CLIENT_VIDE: IdentiteClientSaisie = {
  raisonSociale: '', typeClient: TYPE_CLIENT_PAR_DEFAUT, siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '',
};

export function saisieIdentiteClient(client: IdentiteClientLue): IdentiteClientSaisie {
  return {
    raisonSociale: client.raisonSociale,
    typeClient: client.typeClient || TYPE_CLIENT_PAR_DEFAUT,
    siren: client.siren ?? '',
    siret: client.siret ?? '',
    tvaIntra: client.tvaIntra ?? '',
    adresseFacturationElectronique: client.adresseFacturationElectronique ?? '',
  };
}

// Changement de type : choisir « Particulier » vide le SIREN, le SIRET, la TVA (lot FE-2d-2, réponse Q4 A, point 4) et
// l'adresse électronique de facturation, que le serveur refuse à un particulier.
export function changerTypeClient(saisie: IdentiteClientSaisie, typeClient: string): IdentiteClientSaisie {
  if (!estParticulier(typeClient)) return { ...saisie, typeClient };
  return { ...saisie, typeClient, siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '' };
}

// Corps envoyé à POST /api/clients ou PUT /api/clients/:id : tous les champs de l'identité, une saisie vide valant
// « non renseigné » côté serveur. Pour un particulier, le SIREN, le SIRET, la TVA et l'adresse partent vides.
export function corpsIdentiteClient(saisie: IdentiteClientSaisie): IdentiteClientSaisie {
  if (!estParticulier(saisie.typeClient)) return { ...saisie };
  return { ...saisie, siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '' };
}

// ---------------------------------------------------------------------------
// Journal de la fiche (GET /api/clients/:id/journal-saisies) : changement d'identité fiscale, action
// MODIFICATION_IDENTITE_FISCALE. `avant` et `apres` ne portent que les données changées ; pour le code pays d'un site,
// `{ siteId, codePays }`. Chaque donnée se lit « Libellé : avant → après », le type et le pays en clair.
// ---------------------------------------------------------------------------
export const LIBELLES_CHAMPS_IDENTITE_CLIENT: Record<string, string> = {
  typeClient: 'Type de client',
  siren: 'SIREN',
  siret: 'SIRET',
  tvaIntra: 'TVA intracommunautaire',
  adresseFacturationElectronique: 'Adresse électronique de facturation',
  codePays: 'Pays du site',
};

function valeurJournal(champ: string, valeur: unknown): string {
  if (valeur === null || valeur === undefined || valeur === '') return '—';
  if (champ === 'typeClient') return libelleTypeClient(String(valeur));
  if (champ === 'codePays') return libellePays(String(valeur));
  return String(valeur);
}

const objet = (valeur: unknown): Record<string, unknown> => (valeur && typeof valeur === 'object' && !Array.isArray(valeur) ? valeur as Record<string, unknown> : {});

export function changementsIdentiteClient(avant: unknown, apres: unknown, sites: ReadonlyArray<{ id: string; nom: string }> = []): string[] {
  const a = objet(avant);
  const b = objet(apres);
  const siteId = typeof b.siteId === 'string' ? b.siteId : null;
  const site = siteId ? sites.find((s) => s.id === siteId) : undefined;
  return Object.keys(LIBELLES_CHAMPS_IDENTITE_CLIENT)
    .filter((champ) => champ in b)
    .map((champ) => {
      const libelle = champ === 'codePays' && site ? `${LIBELLES_CHAMPS_IDENTITE_CLIENT[champ]} « ${site.nom} »` : LIBELLES_CHAMPS_IDENTITE_CLIENT[champ];
      return `${libelle} : ${valeurJournal(champ, a[champ])} → ${valeurJournal(champ, b[champ])}`;
    });
}

// ---------------------------------------------------------------------------
// Journal de la fiche : changement du pays du site de facturation (lot FE-2a-1, #801), action CHANGEMENT_PAYS_FACTURATION.
// `avant` et `apres` portent `{ siteId, codePays }` du site de facturation retenu avant et après l'écriture. La ligne se lit
// « Site de facturation : « Paris » (France) → « Berlin » (Allemagne) », le pays en clair ; un site absent des sites de la
// fiche ne se nomme pas : son pays seul, sans guillemets (« Site de facturation : France → Allemagne »).
// ---------------------------------------------------------------------------
function sitePaysJournal(valeur: Record<string, unknown>, sites: ReadonlyArray<{ id: string; nom: string }>): string {
  const pays = typeof valeur.codePays === 'string' && valeur.codePays ? libellePays(valeur.codePays) : '—';
  const site = typeof valeur.siteId === 'string' ? sites.find((s) => s.id === valeur.siteId) : undefined;
  return site ? `« ${site.nom} » (${pays})` : pays;
}

export function changementPaysFacturation(avant: unknown, apres: unknown, sites: ReadonlyArray<{ id: string; nom: string }> = []): string {
  return `Site de facturation : ${sitePaysJournal(objet(avant), sites)} → ${sitePaysJournal(objet(apres), sites)}`;
}
