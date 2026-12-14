import { createHash, randomUUID } from 'crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { IdentiteImprimee } from './gabarit';
import { libellePays } from '../clients/pays';

// Identité de l'émetteur copiée et figée à l'émission d'une pièce (décision 6 de la proposition de
// paramétrage, lot 6a-1) et à la signature d'un devis (lot 6a-2). Champs exigés pour émettre :
// choix par défaut, à confirmer par le cabinet, qui confirmera aussi les champs imprimés.
export const CHAMPS_IDENTITE_OBLIGATOIRES = [
  ['raisonSociale', 'raison sociale'],
  ['siret', 'SIRET'],
  ['adresse', 'adresse'],
  ['codePostal', 'code postal'],
  ['ville', 'ville'],
] as const;

export const COULEUR_DOCUMENT_PAR_DEFAUT = '#1e3a8a';

export type SocieteLue = {
  raisonSociale: string | null; nomCommercial: string | null; siret: string | null; tvaIntra: string | null;
  adresse: string | null; codePostal: string | null; ville: string | null; codePays: string;
  telephone: string | null; email: string | null; siteWeb: string | null; piedFacture: string | null;
  couleurPrimaire: string | null; logoDocumentId: string | null; siren: string | null; adresseReceptionStatuts: string | null;
};

const texte = (valeur: string | null | undefined) => (typeof valeur === 'string' && valeur.trim() ? valeur.trim() : null);

export function champsIdentiteManquants(societe: Partial<SocieteLue> | null | undefined): string[] {
  return CHAMPS_IDENTITE_OBLIGATOIRES.filter(([cle]) => !texte(societe?.[cle])).map(([, libelle]) => libelle);
}

export class IdentiteEmetteurIncompleteError extends Error {
  // `avant` complète le message : « d’émettre » une pièce, « d’imprimer un devis »… L'identité de la société ne se
  // modifie que par le super administrateur (PUT /api/company, requireSuperAdmin) : le refus le nomme, pour
  // l'administration et l'assistante technique qui le reçoivent aussi (#518 N1).
  constructor(readonly manquants: string[], avant = 'd’émettre') {
    super(`Identité de la société incomplète : ${manquants.join(', ')} à renseigner par le super administrateur (écran Société) avant ${avant}.`);
  }
}

// Copie normalisée de l'identité de la société, telle qu'une pièce la fige et qu'un document
// l'imprime. Refusée si un champ exigé manque. Le pays copié est le libellé français du code pays de la
// société (lot FE-2a-1), « France » pour FR ; l'en-tête imprime le pays, « France » compris (gabarit.ts). Un
// code hors liste, que la contrainte et l'API écartent, ne copie aucun pays.
// Lot FE-2a-2 : la copie porte aussi le SIREN (BT-30), le code pays tel qu'il est saisi (BT-40, sans conversion des DOM
// ni de Monaco : avis du 12-12-2026, P3) et l'adresse de réception des statuts (BT-34), qui ne s'impriment pas (Q12 A).
// Ces clés viennent après les autres et entrent toujours dans l'empreinte (choix par défaut 2 du cadrage, à confirmer) :
// le code pays étant toujours renseigné, la première copie après le lot crée une ligne IdentiteEmetteur nouvelle, même
// pour une société inchangée ; les lignes d'avant le lot restent, immuables, avec leurs pièces (règle 4).
// IdentiteEmetteur_obligatoires_check ne change pas : ces données ne sont pas exigées (Q1 A ; signatures de devis).
export function copieIdentite(societe: SocieteLue | null, avant?: string) {
  const manquants = champsIdentiteManquants(societe);
  if (!societe || manquants.length) throw new IdentiteEmetteurIncompleteError(manquants.length ? manquants : CHAMPS_IDENTITE_OBLIGATOIRES.map(([, libelle]) => libelle), avant);
  const copie = identiteNormalisee(societe);
  // Les champs exigés, contrôlés plus haut, sont renseignés ; les réaffecter garde l'ordre des clés (empreinte).
  return { ...copie, raisonSociale: copie.raisonSociale!, siret: copie.siret!, adresse: copie.adresse!, codePostal: copie.codePostal!, ville: copie.ville! };
}

// Normalisation de l'identité de la société, sans refus (lot FE-2d-3a, extraction sans changement de comportement) : la
// copie figée (copieIdentite, qui refuse d'abord une identité incomplète) et la préfiguration d'un brouillon pour le modèle
// canonique (factures/signalFactureElectronique.ts), qui n'écrit rien et ne refuse rien. L'ordre des clés est celui de
// l'empreinte (empreinteIdentite) : ne pas le changer.
export function identiteNormalisee(societe: SocieteLue) {
  const couleur = (societe.couleurPrimaire || '').toLowerCase();
  return {
    raisonSociale: texte(societe.raisonSociale),
    nomCommercial: texte(societe.nomCommercial),
    siret: texte(societe.siret),
    tvaIntra: texte(societe.tvaIntra),
    adresse: texte(societe.adresse),
    codePostal: texte(societe.codePostal),
    ville: texte(societe.ville),
    pays: libellePays(societe.codePays) ?? null,
    telephone: texte(societe.telephone),
    email: texte(societe.email),
    siteWeb: texte(societe.siteWeb),
    piedDocument: texte(societe.piedFacture),
    couleurPrimaire: /^#[0-9a-f]{6}$/.test(couleur) ? couleur : COULEUR_DOCUMENT_PAR_DEFAUT,
    logoId: societe.logoDocumentId ?? null,
    siren: texte(societe.siren),
    codePays: texte(societe.codePays),
    adresseReceptionStatuts: texte(societe.adresseReceptionStatuts),
  };
}

// Empreinte d'une copie : SHA-256 de ses paires (clé, valeur), dans l'ordre des clés de copieIdentite (formule du lot
// 6a-1). Elle ne dépend que du contenu : deux copies identiques partagent la même ligne IdentiteEmetteur.
export function empreinteIdentite(copie: ReturnType<typeof copieIdentite>): string {
  return createHash('sha256').update(JSON.stringify(Object.entries(copie))).digest('hex');
}

// Verrou partagé sur la société, tenu jusqu'à la fin de la transaction : un changement d'identité, de logo ou de réglage
// (verrou exclusif de verrouillerReglage, PUT /api/company) attend la fin de l'émission, et tout ce que l'émission lit de
// la société (identité, préfixe, option pour les débits, bloc paiement) vient d'un même état déjà validé. Pris en tête de
// l'émission d'une facture (FE-2a-2), puis de nouveau, sans effet, par figerIdentiteEmetteur.
export async function verrouillerSocietePartage(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "CompanySettings" WHERE "id" = 'singleton' FOR SHARE`;
}

// Identité actuelle, à imprimer sur un document qui n'est pas encore figé (devis non signé,
// lot 6a-2) : mêmes champs exigés et même normalisation que la copie figée, logo compris, et même forme
// (SIREN, code pays et adresse de réception des statuts compris depuis FE-2a-2, sans impression).
export async function identiteActuelleImprimee(db: Prisma.TransactionClient | PrismaClient, avant: string): Promise<IdentiteImprimee> {
  const societe = await db.companySettings.findUnique({ where: { id: 'singleton' }, include: { logoDocument: { select: { contenu: true } } } });
  const { logoId: _logo, ...copie } = copieIdentite(societe, avant);
  return { ...copie, logo: societe?.logoDocument ? { contenu: societe.logoDocument.contenu } : null };
}

// Raison sociale actuelle, telle que l'imprime un document non figé : mêmes champs exigés et même
// normalisation que l'impression (lot 6a-3 : objet et texte de l'envoi d'un tel document).
export async function raisonSocialeActuelleImprimee(db: Prisma.TransactionClient | PrismaClient, avant: string): Promise<string> {
  return copieIdentite(await db.companySettings.findUnique({ where: { id: 'singleton' } }), avant).raisonSociale;
}

// Lit l'identité de la société dans la transaction de l'émission et retourne la ligne figée qui la
// porte : celle qui existe déjà pour un contenu identique, ou une nouvelle. Deux émissions
// simultanées d'une même identité nouvelle se rejoignent sur l'index unique de l'empreinte : la
// seconde attend la première, puis relit sa ligne.
export async function figerIdentiteEmetteur(tx: Prisma.TransactionClient, avant?: string): Promise<string> {
  // Verrou partagé sur la société (verrouillerSocietePartage) : un changement d'identité ou de logo attend la fin de
  // l'émission, et l'émission lit un état déjà validé. Un logo remplacé n'est ainsi jamais supprimé entre sa lecture ici
  // et la copie qui le référence.
  await verrouillerSocietePartage(tx);
  const copie = copieIdentite(await tx.companySettings.findUnique({ where: { id: 'singleton' } }), avant);
  const empreinte = empreinteIdentite(copie);
  await tx.$executeRaw`INSERT INTO "IdentiteEmetteur" ("id", "empreinte", "raisonSociale", "nomCommercial", "siret", "tvaIntra", "adresse", "codePostal", "ville", "pays", "telephone", "email", "siteWeb", "piedDocument", "couleurPrimaire", "logoId", "siren", "codePays", "adresseReceptionStatuts")
    VALUES (${randomUUID()}, ${empreinte}, ${copie.raisonSociale}, ${copie.nomCommercial}, ${copie.siret}, ${copie.tvaIntra}, ${copie.adresse}, ${copie.codePostal}, ${copie.ville}, ${copie.pays}, ${copie.telephone}, ${copie.email}, ${copie.siteWeb}, ${copie.piedDocument}, ${copie.couleurPrimaire}, ${copie.logoId}, ${copie.siren}, ${copie.codePays}, ${copie.adresseReceptionStatuts})
    ON CONFLICT ("empreinte") DO NOTHING`;
  const ligne = await tx.identiteEmetteur.findUniqueOrThrow({ where: { empreinte }, select: { id: true } });
  return ligne.id;
}
