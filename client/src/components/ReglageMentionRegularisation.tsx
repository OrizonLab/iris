import { useId, useState } from 'react';
import { apiFetch } from '../api';
import { fmtMontantDocument } from '../lib/formats';
import { apercuMentionRegularisation, PRIX_ANNUEL_APERCU, REPERE_PRIX_ANNUEL } from '../lib/factureEcheance';

// ---------------------------------------------------------------------------
// Texte de la mention de régularisation de fin d'année d'une facture d'échéance (lot (k), K-1b-3 ; paramètre de K-1b-1 ;
// défaut en base : texte (a') de l'avis de l'expert-comptable sur #821, retenu par Nelson le 13-12-2026, K-1b Q2, lot
// CR-S1). Rendu dans la section « Contrats récurrents » des réglages de
// l'administration (choix 11 de la passation), dans son propre formulaire, qui n'envoie que ce texte (PUT /api/parametres ;
// choix C13, à confirmer). Le serveur contrôle le texte (1 à 300 caractères, seul repère {prix annuel}, une fois au plus)
// et journalise le changement ; l'écran affiche son refus tel quel. Aucun texte n'est proposé : l'aperçu remplace le repère
// par un prix annuel d'exemple de 1 000,00 €, comme l'impression (mentionRegularisationImprimee).
// ---------------------------------------------------------------------------
export default function ReglageMentionRegularisation({ valeur, onEnregistre }: {
  valeur: string; onEnregistre: (mentionRegularisation: string) => void;
}) {
  const id = useId();
  const [texte, setTexte] = useState(valeur);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');

  const enregistrer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setEnCours(true); setErreur(''); setSucces('');
    try {
      const res = await apiFetch('/parametres', { method: 'PUT', body: JSON.stringify({ mentionRegularisation: texte }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setErreur(data.error || 'Enregistrement du texte de la mention de régularisation impossible.');
      const enregistre = typeof data.mentionRegularisation === 'string' ? data.mentionRegularisation : texte;
      setTexte(enregistre);
      onEnregistre(enregistre);
      setSucces('Texte de la mention de régularisation enregistré.');
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnCours(false);
    }
  };

  return <form aria-label="Mention de régularisation de fin d’année" onSubmit={enregistrer} className="mt-6 border-t pt-4 space-y-2">
    <h3 className="text-base font-semibold text-primary-dark m-0">Mention de régularisation de fin d’année</h3>
    {erreur && <p role="alert" className="text-red-600 m-0">{erreur}</p>}
    {succes && <p role="status" className="text-emerald-700 m-0">{succes}</p>}
    <label htmlFor={`${id}-texte`} className="block text-sm font-semibold text-gray-700">Texte de la mention de régularisation de fin d’année</label>
    <textarea id={`${id}-texte`} maxLength={300} rows={2} className="form-input w-full" value={texte}
      aria-describedby={`${id}-aide`} onChange={(e) => setTexte(e.target.value)} />
    <div id={`${id}-aide`} className="text-xs text-muted space-y-0.5">
      <p className="m-0">{REPERE_PRIX_ANNUEL} est remplacé par le prix annuel de la ligne.</p>
      <p className="m-0">Ce texte s’imprime sous chaque ligne régularisée de la facture de la dernière échéance de l’année. Faites-le valider par votre cabinet comptable.</p>
      <p className="m-0">Le texte en vigueur à l’émission est figé sur la facture ; un changement ne touche pas les factures déjà émises.</p>
    </div>
    <div aria-label="Aperçu de la mention de régularisation" className="rounded-lg border bg-gray-50 p-3 text-sm">
      <p className="m-0 text-gray-600">Aperçu pour un prix annuel de {fmtMontantDocument(PRIX_ANNUEL_APERCU)} :</p>
      <p className="m-0 break-words">{apercuMentionRegularisation(texte)}</p>
    </div>
    <button type="submit" className="btn btn-primary" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer le texte'}</button>
  </form>;
}
