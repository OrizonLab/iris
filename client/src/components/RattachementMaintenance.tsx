import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api';
import { DialogueMotif } from './DialogueMotif';
import { motifInterventionValide, MOTIF_INTERVENTION_MAX, MOTIF_INTERVENTION_MIN } from '../lib/motifIntervention';
import { contratActif, detachementPossible, LIBELLES_STATUT_MAINTENANCE, type ContratRecurrent } from '../lib/contratsRecurrents';

type ContratMaintenanceResume = { id: string; titre: string; statut: string; clientId: string; contratRecurrentId: string | null };

// ---------------------------------------------------------------------------
// Contrat de maintenance (ses visites) rattaché au contrat récurrent qui porte son prix (lot (k), écran K-1a-3) :
// affichage, rattachement d'un contrat de maintenance actif du même client qui n'en a pas, détachement ; chacun
// avec un motif. Le choix vient de la liste des contrats de maintenance (même droit aujourd'hui que le registre).
// Un contrat de maintenance annulé avec son devis ne se détache pas (refus du serveur) : le bouton n'est pas
// proposé.
// ---------------------------------------------------------------------------
export function RattachementMaintenance({ contrat, onModifie }: { contrat: ContratRecurrent; onModifie: () => void }) {
  const [candidats, setCandidats] = useState<ContratMaintenanceResume[] | null>(null);
  const [choix, setChoix] = useState('');
  const [motif, setMotif] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [detachement, setDetachement] = useState(false);
  const peutRattacher = contratActif(contrat) && !contrat.contratMaintenance;

  useEffect(() => {
    if (!peutRattacher) return;
    let actif = true;
    void (async () => {
      try {
        const reponse = await apiFetch('/contrats-maintenance');
        const data = await reponse.json().catch(() => null);
        if (!reponse.ok) throw new Error(data?.error || 'Lecture des contrats de maintenance impossible.');
        if (actif) setCandidats((data as ContratMaintenanceResume[]).filter((c) => c.clientId === contrat.clientId && c.statut === 'ACTIF' && !c.contratRecurrentId));
      } catch (e) {
        if (actif) setErreur(e instanceof Error ? e.message : 'Lecture des contrats de maintenance impossible.');
      }
    })();
    return () => { actif = false; };
  }, [peutRattacher, contrat.clientId]);

  const rattacher = async (e: React.FormEvent) => {
    e.preventDefault();
    const motifValide = motifInterventionValide(motif);
    if (!motifValide) { setErreur(`Le motif doit compter de ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères, sans retour à la ligne ni caractère de contrôle.`); return; }
    setEnvoi(true);
    try {
      const reponse = await apiFetch(`/contrats-recurrents/${encodeURIComponent(contrat.id)}/rattachement`, { method: 'POST', body: JSON.stringify({ contratMaintenanceId: choix, motif: motifValide }) });
      if (!reponse.ok) { const data = await reponse.json().catch(() => ({})); setErreur(data?.error || 'Rattachement impossible.'); return; }
      setChoix(''); setMotif(''); setErreur(''); onModifie();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  return <section className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0">
    <h2 className="font-semibold text-gray-900 m-0">Contrat de maintenance rattaché</h2>
    {contrat.contratMaintenance
      ? <p className="m-0 text-sm"><Link to="/contrats-maintenance" className="underline">{contrat.contratMaintenance.titre}</Link>
        {' '}· {LIBELLES_STATUT_MAINTENANCE[contrat.contratMaintenance.statut] ?? contrat.contratMaintenance.statut}</p>
      : <p className="m-0 text-sm text-gray-500">Aucun.</p>}
    {detachementPossible(contrat) && <button type="button" className="btn btn-secondary" onClick={() => setDetachement(true)}>Détacher le contrat de maintenance</button>}
    {contrat.contratMaintenance?.statut === 'ANNULE' && <p className="m-0 text-sm text-gray-600">Annulé avec son devis, ce contrat de maintenance ne se modifie plus : il reste rattaché, et ce contrat récurrent n’en reçoit pas d’autre.</p>}
    {peutRattacher && candidats && (candidats.length === 0
      ? <p className="m-0 text-sm text-gray-500">Aucun contrat de maintenance actif de ce client ne peut être rattaché.</p>
      : <form onSubmit={rattacher} className="space-y-2">
        <label className="text-sm text-gray-700 block">Contrat de maintenance à rattacher
          <select required className="form-input mt-1" value={choix} onChange={(e) => setChoix(e.target.value)}>
            <option value="">Choisir…</option>
            {candidats.map((c) => <option key={c.id} value={c.id}>{c.titre}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700 block">Motif (obligatoire)
          <input className="form-input mt-1" value={motif} onChange={(e) => setMotif(e.target.value)} />
        </label>
        <button type="submit" disabled={envoi || !choix} className="btn btn-secondary">{envoi ? 'Rattachement…' : 'Rattacher'}</button>
      </form>)}
    {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
    {detachement && <DialogueMotif titre="Détacher le contrat de maintenance" aide="Le contrat de maintenance garde ses visites ; il ne sera plus facturé par ce contrat récurrent."
      libelleConfirmer="Détacher" libelleEnvoi="Détachement…" libelleFermer="Fermer" echecParDefaut="Détachement impossible."
      envoyer={(m) => apiFetch(`/contrats-recurrents/${encodeURIComponent(contrat.id)}/detachement`, { method: 'POST', body: JSON.stringify({ motif: m }) })}
      onClose={() => setDetachement(false)} onFait={() => { setDetachement(false); onModifie(); }} />}
  </section>;
}
