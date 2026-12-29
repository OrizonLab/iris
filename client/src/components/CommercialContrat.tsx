import { useEffect, useId, useState } from 'react';
import { apiFetch } from '../api';
import { motifInterventionValide, MOTIF_INTERVENTION_MAX, MOTIF_INTERVENTION_MIN } from '../lib/motifIntervention';
import { AIDE_COMMERCIAL_CONTRAT, LIBELLE_COMMERCIAL_CONTRAT, commercialLisible, type Commercial } from '../lib/commercialContrat';
import type { ContratRecurrent } from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Commercial d'un contrat récurrent (lot (i), sous-lot I-4a) : choix à la création d'un abonnement ou d'une location financée,
// puis changement motivé depuis la fiche (PATCH /api/contrats-recurrents/:id/commercial, mêmes droits que le registre). La liste
// est celle des commerciaux actifs (GET /api/commerciaux) ; le serveur contrôle le compte, le type du contrat et le mois arrêté.
// ---------------------------------------------------------------------------

function useCommerciaux(): { commerciaux: Commercial[] | null; erreur: string } {
  const [commerciaux, setCommerciaux] = useState<Commercial[] | null>(null);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    let actif = true;
    apiFetch('/commerciaux')
      .then(async (reponse) => {
        const data = await reponse.json().catch(() => null);
        if (!actif) return;
        if (reponse.ok && Array.isArray(data)) setCommerciaux(data as Commercial[]);
        else setErreur('La liste des commerciaux n’a pas pu être lue.');
      })
      .catch(() => { if (actif) setErreur('La liste des commerciaux n’a pas pu être lue.'); });
    return () => { actif = false; };
  }, []);
  return { commerciaux, erreur };
}

// Sélecteur du formulaire de création (vide : aucun commercial).
export function SelecteurCommercialContrat({ valeur, onChange }: { valeur: string; onChange: (id: string) => void }) {
  const { commerciaux, erreur } = useCommerciaux();
  return (
    <label className="text-sm text-gray-700">{LIBELLE_COMMERCIAL_CONTRAT}
      <select name="commercialId" className="form-input mt-1" value={valeur} onChange={(e) => onChange(e.target.value)}>
        <option value="">Aucun</option>
        {(commerciaux ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <span className="block text-xs text-gray-500 mt-1">{AIDE_COMMERCIAL_CONTRAT}</span>
      {erreur && <span role="alert" className="block text-xs text-red-700 mt-1">{erreur}</span>}
    </label>
  );
}

// Changement depuis la fiche : nouveau commercial (ou aucun) et motif obligatoire.
export function ChangerCommercialContrat({ contrat, onFait, onFermer }: { contrat: ContratRecurrent; onFait: () => void; onFermer: () => void }) {
  const id = useId();
  const { commerciaux, erreur: erreurListe } = useCommerciaux();
  const [commercialId, setCommercialId] = useState(contrat.commercial?.id ?? '');
  const [motif, setMotif] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    const motifValide = motifInterventionValide(motif);
    if (!motifValide) {
      setErreur(`Le motif doit compter de ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères, sans retour à la ligne ni caractère de contrôle.`);
      return;
    }
    setErreur('');
    setEnvoi(true);
    try {
      const reponse = await apiFetch(`/contrats-recurrents/${encodeURIComponent(contrat.id)}/commercial`, {
        method: 'PATCH', body: JSON.stringify({ commercialId: commercialId || null, motif: motifValide }),
      });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) { setErreur(data?.error || 'Changement du commercial du contrat impossible.'); return; }
      onFait();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  // Un commercial désactivé depuis reste affiché comme valeur en place, sans pouvoir être choisi de nouveau.
  const actuelHorsListe = contrat.commercial && commerciaux && !commerciaux.some((c) => c.id === contrat.commercial!.id);
  return (
    <form aria-label="Changer le commercial du contrat" onSubmit={enregistrer} noValidate className="rounded-xl border border-blue-200 bg-blue-50 p-5 space-y-3 min-w-0">
      <h2 className="font-semibold m-0">Changer le commercial du contrat</h2>
      <p className="text-sm text-gray-700 m-0">Commercial en place : {commercialLisible(contrat.commercial)}.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${id}-commercial`} className="text-sm text-gray-700">Nouveau commercial
          <select id={`${id}-commercial`} className="form-input mt-1" value={commercialId} onChange={(e) => setCommercialId(e.target.value)}>
            <option value="">Aucun</option>
            {actuelHorsListe && <option value={contrat.commercial!.id} disabled>{contrat.commercial!.name} (désactivé)</option>}
            {(commerciaux ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {erreurListe && <span role="alert" className="block text-xs text-red-700 mt-1">{erreurListe}</span>}
        </label>
        <label htmlFor={`${id}-motif`} className="text-sm text-gray-700">Motif (obligatoire)
          <input id={`${id}-motif`} className="form-input mt-1" value={motif} onChange={(e) => setMotif(e.target.value)}
            placeholder={`De ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères`} />
        </label>
      </div>
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Enregistrement…' : 'Enregistrer le commercial'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
    </form>
  );
}
