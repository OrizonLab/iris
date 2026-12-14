import type { ClientSite, Prisma } from '@prisma/client';
import { SITE_FACTURATION_ORDRE } from '../factures/metier';
import { TYPE_CLIENT_PARTICULIER, sirenExige } from '../clients/metier';

// Identité minimale du client pour signer un devis et pour émettre une facture (lot 6a-2 bis), décidée par Nelson le
// 23-10-2026, portée depuis le lot FE-1c par le type de client, et, depuis le lot FE-2d-2, par la réponse « A » de Nelson du
// 13-12-2026 à la question Q1 de FE-1 (lecture retenue, à corriger par Nelson si besoin : SIREN exigé pour « B2B France » et
// « Entité publique », interdit pour « Particulier », facultatif pour les autres types ; elle remplace la règle du 23-10-2026,
// « un SIREN suffit », appliquée jusque-là à tout type sauf « Particulier ») :
//   - tout client porte un nom (raison sociale, ou nom complet pour un particulier) et une adresse de facturation (« L’identité
//     minimal d’un client sans siret, avoir le nom du client complet et de son adresse ») ;
//   - un client « B2B France » ou « Entité publique » porte en plus un SIREN (TYPES_CLIENT_SIREN_EXIGE, ../clients/metier).
// Aucune autre donnée de l'identité fiscale (SIRET, TVA, adresse électronique de facturation, code pays) n'est exigée
// ici. « Prêt à facturer » signale sans bloquer le SIREN manquant d'un client de ces deux types et l'adresse électronique de
// facturation manquante d'un client « B2B France », et rien d'autre (factures/controlesIdentiteFiscale.ts).
// L'adresse est celle du site retenu par SITE_FACTURATION_ORDRE, le même que celui copié sur le
// devis signé et sur la facture émise : un autre site complet ne la remplace pas.
// L'identité de la société émettrice suit sa propre règle (CHAMPS_IDENTITE_OBLIGATOIRES, identite.ts).
export const LIBELLE_SIREN_CLIENT_MANQUANT = 'SIREN (exigé pour un client « B2B France » ou « Entité publique »)';

type ClientLu = { raisonSociale: string | null; siren: string | null; typeClient: string };
type SiteLu = { adresse: string | null; codePostal: string | null; ville: string | null };

const renseigne = (valeur: string | null | undefined) => typeof valeur === 'string' && valeur.trim() !== '';

// Libellés des champs manquants, dans l'ordre de la fiche : nom, adresse, SIREN.
export function champsIdentiteClientManquants(client: ClientLu, siteFacturation: SiteLu | null | undefined): string[] {
  const manquants: string[] = [];
  const particulier = client.typeClient === TYPE_CLIENT_PARTICULIER;
  if (!renseigne(client.raisonSociale)) manquants.push(particulier ? 'nom complet' : 'raison sociale');
  if (!siteFacturation || !renseigne(siteFacturation.adresse) || !renseigne(siteFacturation.codePostal) || !renseigne(siteFacturation.ville)) {
    manquants.push('adresse de facturation');
  }
  if (sirenExige(client.typeClient) && !renseigne(client.siren)) manquants.push(LIBELLE_SIREN_CLIENT_MANQUANT);
  return manquants;
}

export class IdentiteClientIncompleteError extends Error {
  // `avant` complète le message : « d’émettre une facture », « d’enregistrer la signature d’un devis ».
  constructor(readonly manquants: string[], avant: string) {
    super(`Identité du client incomplète : renseignez ${manquants.join(', ')} sur la fiche client avant ${avant}.`);
  }
}

// Identité fiscale du client telle que la fiche la porte au moment du contrôle, copiée à l'émission d'une facture (lot
// FE-2a-2, factures/copiesEmission.ts).
export type IdentiteFiscaleClientLue = {
  typeClient: string; siren: string | null; siret: string | null; tvaIntra: string | null; adresseFacturationElectronique: string | null;
};

// Relit la fiche client et son site de facturation dans la transaction de l'appelant et refuse,
// sans rien écrire, une identité incomplète. Retourne ce que l'appelant copie : la raison sociale
// (ou le nom complet), le site retenu et l'identité fiscale de la fiche (lot FE-2a-2).
// Lecture sous verrou partagé (lot FE-2a-2) : la fiche, puis ses sites, dont les drapeaux décident du site retenu, sont
// verrouillés FOR SHARE avant d'être lus, jusqu'à la fin de la transaction, pour que le contrôle et la copie portent sur
// le même état. Une modification de la fiche ou d'un site, et la création d'un site (clients/routes.ts, qui verrouille
// d'abord la fiche FOR UPDATE), attendent la fin de l'émission ou de la signature d'un devis, qui les attendent de même :
// le verrou vaut pour les deux parcours.
export async function exigerIdentiteClient(
  tx: Prisma.TransactionClient, clientId: string, avant: string,
): Promise<{ raisonSociale: string; siteFacturation: ClientSite; identiteFiscale: IdentiteFiscaleClientLue }> {
  await tx.$queryRaw`SELECT 1 FROM "Client" WHERE "id" = ${clientId} FOR SHARE`;
  await tx.$queryRaw`SELECT 1 FROM "ClientSite" WHERE "clientId" = ${clientId} FOR SHARE`;
  const client = await tx.client.findUniqueOrThrow({
    where: { id: clientId },
    select: { raisonSociale: true, siren: true, typeClient: true, siret: true, tvaIntra: true, adresseFacturationElectronique: true },
  });
  const siteFacturation = await tx.clientSite.findFirst({ where: { clientId }, orderBy: SITE_FACTURATION_ORDRE });
  const manquants = champsIdentiteClientManquants(client, siteFacturation);
  if (manquants.length || !siteFacturation) throw new IdentiteClientIncompleteError(manquants, avant);
  const { raisonSociale, ...identiteFiscale } = client;
  return { raisonSociale: raisonSociale.trim(), siteFacturation, identiteFiscale };
}
