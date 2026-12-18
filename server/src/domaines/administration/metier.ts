import { prisma } from '../../db';
import { fuseauHoraireEntrepriseValide } from '../../commun/dates';
import { upsertSingleton } from '../parametres/metier';
import { REFUS_PAYS_SOCIETE, SaisieSocieteInvalide, identiteFiscalePayload, normaliserSiretSociete, normaliserTvaIntraSociete } from './identiteFiscale';
import { prefixesPayload } from './prefixesNumerotation';
import { couleursInterfacePayload } from './couleursInterface';

const COMPANY_TEXT_FIELDS = [
  'raisonSociale', 'nomCommercial', 'siret', 'tvaIntra', 'adresse', 'codePostal',
  'ville', 'telephone', 'email', 'siteWeb', 'logoUrl', 'piedFacture',
] as const;

const COULEUR_HEX = /^#[0-9a-fA-F]{6}$/;

// Corps de PUT /api/company. Un champ absent n'est pas modifié ; un refus lève SaisieSocieteInvalide, que la route rend en
// 400 avec son message. Les champs texte d'avant FE-1a refusent toujours `null` (l'écran envoie des chaînes vides) ; le
// SIRET et la TVA intracommunautaire y sont, depuis FE-1a, normalisés et contrôlés (identiteFiscale.ts), comme les champs
// nouveaux de l'identité fiscale. Les préfixes de facture et d'avoir ont, depuis FE-1b, leur propre lecture
// (prefixesNumerotation.ts) : majuscules, A-Z 0-9 - et 20 caractères au plus ; null ou vide vaut « non renseigné » (F ou A) ;
// leur différence et le garde-fou de l'année se contrôlent sous le verrou de la route. Depuis FE-2a-1, le pays se choisit par
// son code (`codePays`, identiteFiscale.ts) : la clé `pays`, retirée, est refusée avant tout autre contrôle.
// Les trois couleurs de l'interface (lot « couleurs paramétrables », 18-12-2026) ont leur propre lecture (couleursInterface.ts) :
// null ou vide remet la couleur d'Iris ; sinon #rrggbb au contraste suffisant. `couleurPrimaire` (documents PDF) et
// `couleurSecondaire` (lue par aucun traitement) gardent leur contrôle de forme seul.
export function companySettingsPayload(body: Record<string, unknown>): Record<string, string | boolean | null> {
  if (Object.prototype.hasOwnProperty.call(body, 'pays')) throw new SaisieSocieteInvalide(REFUS_PAYS_SOCIETE);
  const data: Record<string, string | boolean | null> = {};
  for (const field of COMPANY_TEXT_FIELDS) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== 'string' || body[field].length > 2000) {
      throw new SaisieSocieteInvalide(`Champ société invalide : ${field}`);
    }
    data[field] = body[field].trim() || null;
  }
  if ('siret' in data) data.siret = normaliserSiretSociete(data.siret as string | null);
  if ('tvaIntra' in data) data.tvaIntra = normaliserTvaIntraSociete(data.tvaIntra as string | null);
  for (const field of ['couleurPrimaire', 'couleurSecondaire'] as const) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== 'string' || !COULEUR_HEX.test(body[field])) {
      throw new SaisieSocieteInvalide(`Couleur invalide : ${field}`);
    }
    data[field] = body[field].toLowerCase();
  }
  if (body.fuseauHoraire !== undefined) {
    if (!fuseauHoraireEntrepriseValide(body.fuseauHoraire)) throw new SaisieSocieteInvalide('Fuseau horaire invalide.');
    data.fuseauHoraire = body.fuseauHoraire;
  }
  return { ...data, ...prefixesPayload(body), ...identiteFiscalePayload(body), ...couleursInterfacePayload(body) };
}

export async function getCompanySettings() {
  return upsertSingleton(() => prisma.companySettings.upsert({
    where: { id: 'singleton' },
    update: {},
    create: { id: 'singleton' },
  }));
}
