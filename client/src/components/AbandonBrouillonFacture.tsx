import { apiFetch } from '../api';
import { DialogueMotif } from './DialogueMotif';

// ---------------------------------------------------------------------------
// Dialogue de l'abandon d'un brouillon de facture hors contrat récurrent (lot V1 de #352 ; réponse de Nelson du 02-01-2027 à
// la carte A, « Oui, tout brouillon, motif au journal »). Même route et même motif que l'abandon d'un brouillon d'échéance
// (AbandonBrouillonEcheance.tsx, lot CR-S2) : 3 à 500 caractères, sans caractère de contrôle, écrit au journal de la
// facture. Le brouillon reste visible, sans numéro, avec le statut « Abandonnée », et ne compte plus comme facture de son
// origine. L'aide rappelle que l'abandon ne dispense pas de facturer la prestation réalisée (avis de l'expert-comptable sur
// #352, § 5). Textes : choix par défaut, à confirmer. Le serveur reste juge de tout refus.
// ---------------------------------------------------------------------------
const AIDE_ABANDON_BROUILLON_FACTURE = 'L’abandon est définitif : le brouillon reste visible, sans numéro, avec le statut « Abandonnée », et ne compte plus comme facture de son origine. Il ne dispense pas de facturer la prestation réalisée : créez ensuite la facture juste. Le motif est écrit au journal de la facture.';

export const AbandonBrouillonFacture = ({ factureId, onClose, onAbandonne }: { factureId: string; onClose: () => void; onAbandonne: () => void }) => (
  <DialogueMotif
    titre="Abandonner le brouillon" aide={AIDE_ABANDON_BROUILLON_FACTURE}
    libelleConfirmer="Confirmer l’abandon" libelleEnvoi="Abandon en cours…" libelleFermer="Fermer" echecParDefaut="Abandon du brouillon impossible."
    envoyer={(motif) => apiFetch(`/factures/${factureId}/abandon`, { method: 'POST', body: JSON.stringify({ motif }) })}
    onClose={onClose} onFait={onAbandonne}
  />
);
