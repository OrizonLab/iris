import { apiFetch } from '../api';
import { messageRefus } from './appelServeur';
import { telechargerFichier } from './telechargement';

// Télécharge le PDF d'un document (devis, facture, avoir, compte rendu, contrat de maintenance,
// rapport de chantier) sous le nom donné.
// Un refus du serveur est levé avec son message, ou « Document indisponible. » sans corps JSON
// (passerelle, proxy) : rien n'est alors téléchargé. Commun aux boutons « PDF » et « Rapport client
// (PDF) », et à l'envoi par la messagerie (lots 6a-3, 6a-4d et 6a-4e), qui télécharge le même fichier,
// à joindre à la main ; l'envoi par Microsoft 365 (lot 6b-1b), lui, part du serveur avec le PDF joint. Un échec
// réseau ou un fichier coupé en cours de transfert lève le message français d'apiFetch ; l'URL du fichier est
// révoquée après un délai (#307).
export async function telechargerPdf(chemin: string, nomFichier: string): Promise<void> {
  const res = await apiFetch(chemin);
  if (!res.ok) throw new Error(await messageRefus(res, 'Document indisponible.'));
  telechargerFichier(await res.blob(), nomFichier);
}

// Nom du fichier d'un document dont l'intitulé est saisi librement, calculé comme celui que donne le
// serveur (nomFichierPdf de server/src/domaines/documents/gabarit.ts) : `<préfixe>-<intitulé>.pdf`,
// l'intitulé réduit aux lettres sans accent, aux chiffres, au tiret et au tiret bas, toute autre suite
// de caractères devenant un tiret, sans tiret en tête ni en fin ; l'identifiant du document si rien
// n'en reste.
export function nomFichierPdf(prefixe: string, intitule: string, id: string): string {
  const reduit = intitule.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
  return `${prefixe}-${reduit || id}.pdf`;
}

// PDF d'un contrat de maintenance (lot 6a-4b) : `Contrat-<intitulé>.pdf`.
export function nomFichierContrat(contrat: { id: string; titre: string }): string {
  return nomFichierPdf('Contrat', contrat.titre, contrat.id);
}

// Rapport de chantier remis au client (lot 6a-4c) : `Rapport-chantier-<nom>.pdf`.
export function nomFichierRapportChantier(chantier: { id: string; nom: string }): string {
  return nomFichierPdf('Rapport-chantier', chantier.nom, chantier.id);
}
