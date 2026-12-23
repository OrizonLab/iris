import { apiFetch } from '../api';
import { DialogueMotif } from './DialogueMotif';

// ---------------------------------------------------------------------------
// Dialogue de l'abandon d'un brouillon de facture d'échéance (lot CR-S2 ; K-1b QN-5, réponse de Nelson du 13-12-2026,
// « QN-5: abandonn avec trace au journal »). Motif obligatoire (3 à 500 caractères, sans caractère de contrôle, comme le
// serveur), écrit au journal de la facture ; le brouillon reste visible, sans numéro, avec le statut « Abandonnée », et son
// échéance redevient à facturer. Textes : choix par défaut C6, à confirmer. Le serveur reste juge de tout refus.
// ---------------------------------------------------------------------------
// Facture de l'engagement restant (K-3a-3b, B4 du contrôle du cadrage) : « l'engagement restant » redevient à facturer.
export const AIDE_ABANDON_BROUILLON = 'L’abandon est définitif : le brouillon reste visible, sans numéro, avec le statut « Abandonnée », et son échéance redevient à facturer. Le motif est écrit au journal de la facture.';
export const AIDE_ABANDON_BROUILLON_ENGAGEMENT_RESTANT = 'L’abandon est définitif : le brouillon reste visible, sans numéro, avec le statut « Abandonnée », et l’engagement restant redevient à facturer. Le motif est écrit au journal de la facture.';

export const AbandonBrouillonEcheance = ({ factureId, periode, engagementRestant = false, onClose, onAbandonne }: {
  factureId: string; periode: string | null; engagementRestant?: boolean; onClose: () => void; onAbandonne: () => void;
}) => (
  <DialogueMotif
    titre={periode ? `Abandonner le brouillon (période ${periode})` : 'Abandonner le brouillon'}
    aide={engagementRestant ? AIDE_ABANDON_BROUILLON_ENGAGEMENT_RESTANT : AIDE_ABANDON_BROUILLON}
    libelleConfirmer="Confirmer l’abandon" libelleEnvoi="Abandon en cours…" libelleFermer="Fermer" echecParDefaut="Abandon du brouillon impossible."
    envoyer={(motif) => apiFetch(`/factures/${factureId}/abandon`, { method: 'POST', body: JSON.stringify({ motif }) })}
    onClose={onClose} onFait={onAbandonne}
  />
);
