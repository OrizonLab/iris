import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { SelecteurClient, type ClientResume } from './SelecteurClient';
import {
  AIDE_GELS, AUCUN_GEL, BOUTON_GELER, BOUTON_LEVER, CONFIRMATION_LEVEE, LIBELLE_CLIENTS_DESACTIVES, LIBELLE_MOTIF_GEL, MOTIF_GEL_MAX,
  TITRE_GELS, texteGelPose, type GelConservation,
} from '../lib/gelsConservation';

const CHEMIN = '/journal-administration/gels-conservation';

// Gel en cas de litige (lot C-b des durées de conservation) : bloc de l'onglet « Journal », monté pour le seul super
// administrateur ; les routes refusent tout autre compte. Pose sur un client actif ou désactivé, levée avec confirmation.
export default function GelsConservation() {
  const fuseau = useCompanyTimezone();
  const [gels, setGels] = useState<GelConservation[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [desactives, setDesactives] = useState(false);
  const [client, setClient] = useState<ClientResume | null>(null);
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(async () => {
    try {
      const res = await apiFetch(CHEMIN);
      if (!res.ok) {
        setErreur(await messageRefus(res, 'Les gels n’ont pas pu être chargés.'));
        return;
      }
      const data = await res.json();
      setGels(Array.isArray(data?.gels) ? data.gels : []);
    } catch {
      setErreur('Impossible de joindre le serveur.');
    }
  }, []);

  useEffect(() => { void charger(); }, [charger]);

  const geler = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client) return;
    setEnvoi(true);
    setErreur(null);
    setMessage(null);
    try {
      const res = await apiFetch(CHEMIN, { method: 'POST', body: JSON.stringify({ clientId: client.id, motif }) });
      if (!res.ok) {
        setErreur(await messageRefus(res, 'Le gel n’a pas pu être posé.'));
        return;
      }
      setMessage(`Client gelé : ${client.raisonSociale}.`);
      setClient(null);
      setMotif('');
      await charger();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  const lever = async (gel: GelConservation) => {
    if (!window.confirm(CONFIRMATION_LEVEE)) return;
    setErreur(null);
    setMessage(null);
    try {
      const res = await apiFetch(`${CHEMIN}/${encodeURIComponent(gel.id)}`, { method: 'DELETE' });
      if (!res.ok) {
        setErreur(await messageRefus(res, 'Le gel n’a pas pu être levé.'));
        await charger();
        return;
      }
      setMessage(`Gel levé : ${gel.clientNom}.`);
      await charger();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    }
  };

  return (
    <section aria-label={TITRE_GELS} className="space-y-3 border-t pt-4">
      <h3 className="font-semibold">{TITRE_GELS}</h3>
      <p className="text-xs text-gray-500">{AIDE_GELS}</p>
      {erreur && <p role="alert" className="p-3 bg-red-50 text-red-800 rounded text-sm">{erreur}</p>}
      {message && <p role="status" className="p-3 bg-green-50 text-green-800 rounded text-sm">{message}</p>}
      <form onSubmit={geler} className="space-y-2">
        <label className="text-sm flex items-center gap-2">
          <input type="checkbox" checked={desactives} onChange={(e) => { setDesactives(e.target.checked); setClient(null); }} />
          {LIBELLE_CLIENTS_DESACTIVES}
        </label>
        <SelecteurClient key={desactives ? 'desactives' : 'actifs'} id="gel-conservation-client" label="Client à geler" valeur={client?.id ?? ''}
          onChange={setClient} required desactives={desactives} />
        <label className="text-sm block">{LIBELLE_MOTIF_GEL}
          <textarea className="form-input mt-1" required maxLength={MOTIF_GEL_MAX} rows={2} value={motif} onChange={(e) => setMotif(e.target.value)} />
        </label>
        <button className="btn bg-white" type="submit" disabled={envoi || !client || !motif.trim()}>{BOUTON_GELER}</button>
      </form>
      {gels && !gels.length && <p className="text-sm text-gray-600">{AUCUN_GEL}</p>}
      {gels && gels.length > 0 && (
        <ul className="divide-y text-sm">
          {gels.map((gel) => (
            <li key={gel.id} className="py-2 flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-medium">{gel.clientNom}</div>
                <div className="break-words">{gel.motif}</div>
                <div className="text-xs text-gray-500">{texteGelPose(gel.poseLe, gel.poseParNom, fuseau)}</div>
              </div>
              <button className="btn bg-white" type="button" onClick={() => void lever(gel)} aria-label={`${BOUTON_LEVER} le gel de ${gel.clientNom}`}>{BOUTON_LEVER}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
