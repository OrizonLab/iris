import { useCallback, useEffect, useId, useState } from 'react';
import { apiFetch } from '../api';
import { DialogueMotif } from './DialogueMotif';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { horodatageEntree, jourDe } from '../lib/contratsRecurrents';
import {
  AIDE_CONFIRMATION, corpsConfirmation, erreurSaisieConfirmation, LIBELLES_CANAL_CONFIRMATION, REFERENCE_CONFIRMATION_MAX, REFERENCE_CONFIRMATION_MIN,
  saisieConfirmationProposee, sectionConfirmationVisible, tonEtatConfirmation, type CanalConfirmationResiliation, type ConfirmationNotee,
  type EtatConfirmations, type SaisieConfirmation,
} from '../lib/confirmationResiliation';

// ---------------------------------------------------------------------------
// Confirmation de la résiliation au client, sur la fiche du contrat (lot K-3b-3 ; code de la consommation, art. L215-1-1) :
// état (à confirmer, à confirmer de nouveau après une correction de la date d'effet, confirmation notée), alerte du serveur pour
// un client consommateur ou non-professionnel, confirmations notées, « Noter une confirmation » et annulation motivée. Affichée
// pour une résiliation à l'initiative du client, ou dès qu'une confirmation est notée. Mêmes droits que la résiliation ; le
// serveur juge tout et l'écran affiche son refus.
// ---------------------------------------------------------------------------
export function ConfirmationResiliation({ contratId, statutContrat, version }: { contratId: string; statutContrat: string; version: number }) {
  const id = useId();
  const fuseau = useCompanyTimezone();
  const [lu, setLu] = useState<EtatConfirmations | null>(null);
  const [erreurLecture, setErreurLecture] = useState('');
  const [formulaire, setFormulaire] = useState(false);
  const [saisie, setSaisie] = useState<SaisieConfirmation>({ dateEnvoi: '', canal: '', reference: '' });
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [annulation, setAnnulation] = useState<ConfirmationNotee | null>(null);
  const base = `/contrats-recurrents/${encodeURIComponent(contratId)}/resiliation/confirmations`;

  const charger = useCallback(async () => {
    try {
      const reponse = await apiFetch(base);
      const data = await reponse.json().catch(() => null);
      if (!reponse.ok) throw new Error(data?.error || 'Lecture des confirmations de la résiliation impossible.');
      setLu(data as EtatConfirmations);
      setErreurLecture('');
    } catch (e) {
      setErreurLecture(e instanceof Error ? e.message : 'Lecture des confirmations de la résiliation impossible.');
    }
  }, [base]);
  useEffect(() => { void charger(); }, [charger, version]);

  if (erreurLecture) return <p role="alert" className="text-red-700">{erreurLecture}</p>;
  if (!lu || !sectionConfirmationVisible(lu)) return null;

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    const incomplet = erreurSaisieConfirmation(saisie);
    if (incomplet) { setErreur(incomplet); return; }
    setErreur('');
    setEnvoi(true);
    try {
      const reponse = await apiFetch(base, { method: 'POST', body: JSON.stringify(corpsConfirmation(saisie)) });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) { setErreur(data?.error || 'Enregistrement de la confirmation impossible.'); return; }
      setFormulaire(false);
      await charger();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  const peutNoter = saisieConfirmationProposee(lu, statutContrat);
  const modifiable = statutContrat !== 'ANNULE';
  return <section aria-labelledby={`${id}-titre`} className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0">
    <h2 id={`${id}-titre`} className="font-semibold text-gray-900 m-0">Confirmation de la résiliation au client</h2>
    <p className="text-sm text-gray-600 m-0">{AIDE_CONFIRMATION}</p>
    {lu.etat.code !== 'SANS_OBJET' && <p className="m-0 text-sm">État : <span className={tonEtatConfirmation(lu.etat.code)}>{lu.etat.libelle}</span>
      {lu.etat.dateFin && <> ; dernier jour du service noté : {jourDe(lu.etat.dateFin)}</>}</p>}
    {lu.etat.alerte && <p role="alert" className="text-sm text-red-700 m-0">{lu.etat.alerte}</p>}
    {lu.confirmations.length > 0 && <div className="overflow-x-auto">
      <table className="w-full text-sm" aria-label="Confirmations de la résiliation notées">
        <thead><tr className="text-left text-gray-500 border-b">
          <th className="py-2 pr-3">Dernier jour annoncé</th><th className="py-2 pr-3">Date d’envoi</th><th className="py-2 pr-3">Canal</th>
          <th className="py-2 pr-3">Référence</th><th className="py-2 pr-3">Notée</th><th className="py-2">État</th>
        </tr></thead>
        <tbody>{lu.confirmations.map((c) => (
          <tr key={c.id} className="border-b last:border-0 align-top">
            <td className="py-2 pr-3 whitespace-nowrap">{jourDe(c.dateFinAnnoncee)}</td>
            <td className="py-2 pr-3 whitespace-nowrap">{jourDe(c.dateEnvoi)}</td>
            <td className="py-2 pr-3">{LIBELLES_CANAL_CONFIRMATION[c.canal] ?? c.canal}</td>
            <td className="py-2 pr-3 break-words">{c.reference ?? '—'}</td>
            <td className="py-2 pr-3">{horodatageEntree(c, fuseau)} par {c.auteurNom}</td>
            <td className="py-2">{c.annulation
              ? <span className="text-gray-600">Annulée le {horodatageEntree({ createdAt: c.annulation.le }, fuseau)} par {c.annulation.parNom} : {c.annulation.motif}</span>
              : <span className="space-y-1 block"><span className="block">{c.portee}</span>
                {modifiable && <button type="button" className="btn btn-secondary" onClick={() => setAnnulation(c)}>Annuler la confirmation</button>}</span>}</td>
          </tr>))}</tbody>
      </table>
    </div>}
    {peutNoter && !formulaire && <button type="button" className="btn btn-secondary"
      onClick={() => { setSaisie({ dateEnvoi: '', canal: '', reference: '' }); setErreur(''); setFormulaire(true); }}>Noter une confirmation</button>}
    {peutNoter && formulaire && <form aria-label="Noter une confirmation de la résiliation" onSubmit={enregistrer} noValidate className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3">
      <label htmlFor={`${id}-date`} className="text-sm text-gray-700 block">Date de l’envoi (JJ-MM-AAAA)
        <input id={`${id}-date`} inputMode="numeric" className="form-input mt-1" value={saisie.dateEnvoi} onChange={(e) => setSaisie({ ...saisie, dateEnvoi: e.target.value })} />
      </label>
      <fieldset className="m-0 p-0 border-0">
        <legend className="text-sm text-gray-700">Canal</legend>
        <div className="flex flex-wrap gap-4 mt-1">{(Object.keys(LIBELLES_CANAL_CONFIRMATION) as CanalConfirmationResiliation[]).map((code) => (
          <label key={code} className="text-sm flex items-center gap-2">
            <input type="radio" name={`${id}-canal`} value={code} checked={saisie.canal === code} onChange={() => setSaisie({ ...saisie, canal: code })} />
            {LIBELLES_CANAL_CONFIRMATION[code]}
          </label>))}</div>
      </fieldset>
      <label htmlFor={`${id}-reference`} className="text-sm text-gray-700 block">Référence (facultative)
        <input id={`${id}-reference`} className="form-input mt-1" value={saisie.reference} onChange={(e) => setSaisie({ ...saisie, reference: e.target.value })}
          placeholder={`Numéro de la lettre, objet du courriel… (de ${REFERENCE_CONFIRMATION_MIN} à ${REFERENCE_CONFIRMATION_MAX} caractères)`} />
      </label>
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Enregistrement…' : 'Noter la confirmation'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={() => setFormulaire(false)}>Fermer</button>
      </div>
    </form>}
    {annulation && <DialogueMotif titre="Annuler la confirmation notée" aide="La confirmation reste dans la liste, marquée annulée, avec le motif de son annulation ; elle ne compte plus."
      libelleConfirmer="Annuler la confirmation" libelleEnvoi="Enregistrement…" libelleFermer="Fermer" echecParDefaut="Annulation de la confirmation impossible."
      envoyer={(motif) => apiFetch(`${base}/${encodeURIComponent(annulation.id)}/annulation`, { method: 'POST', body: JSON.stringify({ motif }) })}
      onClose={() => setAnnulation(null)} onFait={() => { setAnnulation(null); void charger(); }} />}
  </section>;
}
