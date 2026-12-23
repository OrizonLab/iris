import { useCallback, useEffect, useId, useState } from 'react';
import { apiFetch } from '../api';
import { DialogueMotif } from './DialogueMotif';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { horodatageEntree, jourDe } from '../lib/contratsRecurrents';
import {
  AIDE_CANAL_INFORMATION, corpsEnvoi, erreurSaisieEnvoi, LIBELLES_CANAL_INFORMATION, REFERENCE_MAX, REFERENCE_MIN, sectionReconductionVisible,
  tonStatutReconduction, type CalendrierReconduction, type CanalInformationReconduction, type EnvoiInformation, type SaisieEnvoi,
} from '../lib/reconductionContrat';

// ---------------------------------------------------------------------------
// Information avant reconduction d'un contrat récurrent, sur sa fiche (lot K-3b-2 ; code de la consommation, art. L215-1 ;
// réponse de Nelson du 22-12-2026, « Oui, liste et envoi noté »). Affichée pour un contrat concerné (reconduction tacite, client
// consommateur ou non-professionnel) ou dont les options sont incomplètes : reconductions suivies (date, date limite de
// non-reconduction, fenêtre légale, statut et alerte, calculés par le serveur), envois notés, « Noter un envoi » (avertissement
// d'un envoi hors de la fenêtre à confirmer, comme une transmission de facture) et annulation motivée d'un envoi. Le tableau des
// envois montre la date limite que chacun annonçait (R-1006-1 de l'avis de l'expert-comptable sur la PR #1006). Mêmes droits
// que le registre ; le serveur juge tout et l'écran affiche son refus.
// ---------------------------------------------------------------------------
export function InformationReconduction({ contratId, actif, version }: { contratId: string; actif: boolean; version: number }) {
  const id = useId();
  const fuseau = useCompanyTimezone();
  const [calendrier, setCalendrier] = useState<CalendrierReconduction | null>(null);
  const [erreurLecture, setErreurLecture] = useState('');
  const [formulaire, setFormulaire] = useState(false);
  const [saisie, setSaisie] = useState<SaisieEnvoi>({ dateReconduction: '', dateEnvoi: '', canal: '', reference: '' });
  const [avertissement, setAvertissement] = useState<string | null>(null);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [annulation, setAnnulation] = useState<EnvoiInformation | null>(null);
  const base = `/contrats-recurrents/${encodeURIComponent(contratId)}/reconduction`;

  const charger = useCallback(async () => {
    try {
      const reponse = await apiFetch(base);
      const data = await reponse.json().catch(() => null);
      if (!reponse.ok) throw new Error(data?.error || 'Lecture de l’information avant reconduction impossible.');
      setCalendrier(data as CalendrierReconduction);
      setErreurLecture('');
    } catch (e) {
      setErreurLecture(e instanceof Error ? e.message : 'Lecture de l’information avant reconduction impossible.');
    }
  }, [base]);
  useEffect(() => { void charger(); }, [charger, version]);

  if (erreurLecture) return <p role="alert" className="text-red-700">{erreurLecture}</p>;
  if (!calendrier || !sectionReconductionVisible(calendrier)) return null;

  const modifier = (s: SaisieEnvoi) => { setSaisie(s); setAvertissement(null); };
  const ouvrir = () => {
    const premiere = calendrier.reconductions.find((r) => r.code === 'A_INFORMER') ?? calendrier.reconductions[calendrier.reconductions.length - 1];
    setSaisie({ dateReconduction: premiere?.dateReconduction ?? '', dateEnvoi: '', canal: '', reference: '' });
    setAvertissement(null);
    setErreur('');
    setFormulaire(true);
  };

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    const incomplet = erreurSaisieEnvoi(saisie);
    if (incomplet) { setErreur(incomplet); return; }
    setErreur('');
    setEnvoi(true);
    try {
      const reponse = await apiFetch(`${base}/envois`, { method: 'POST', body: JSON.stringify(corpsEnvoi(saisie, avertissement ?? undefined)) });
      const data = await reponse.json().catch(() => ({}));
      if (reponse.status === 409 && data?.code === 'AVERTISSEMENT_A_CONFIRMER' && typeof data.avertissement === 'string') {
        setAvertissement(data.avertissement);
        return;
      }
      if (!reponse.ok) { setErreur(data?.error || 'Enregistrement de l’envoi impossible.'); return; }
      setFormulaire(false);
      setAvertissement(null);
      await charger();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  const peutNoter = actif && calendrier.concerne && calendrier.reconductions.length > 0;
  return <section aria-labelledby={`${id}-titre`} className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0">
    <h2 id={`${id}-titre`} className="font-semibold text-gray-900 m-0">Information avant reconduction</h2>
    <p className="text-sm text-gray-600 m-0">
      Client consommateur ou non-professionnel : informez-le par écrit, de trois mois à un mois avant la date limite de
      non-reconduction, de la possibilité de ne pas reconduire le contrat (code de la consommation, art. L215-1). Iris note l’envoi ;
      le courrier lui-même se prépare hors d’Iris.
    </p>
    {calendrier.alerteOptions && <p role="alert" className="text-sm text-red-700 m-0">{calendrier.alerteOptions}</p>}
    {calendrier.reconductions.map((r) => (
      <div key={r.dateReconduction} className="rounded-lg border p-3 space-y-2 min-w-0">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 m-0">
          <div><dt className="text-sm text-gray-500">Reconduction le</dt><dd className="m-0">{jourDe(r.dateReconduction)}</dd></div>
          <div><dt className="text-sm text-gray-500">Date limite de non-reconduction</dt><dd className="m-0">{jourDe(r.dateLimite)}</dd></div>
          <div><dt className="text-sm text-gray-500">Fenêtre d’information</dt><dd className="m-0">du {jourDe(r.fenetreDebut)} au {jourDe(r.fenetreFin)}</dd></div>
          <div><dt className="text-sm text-gray-500">Statut</dt><dd className={`m-0 ${tonStatutReconduction(r.code)}`}>{r.libelle}</dd></div>
        </dl>
        {r.alerte && <p role="alert" className="text-sm text-red-700 m-0">{r.alerte}</p>}
      </div>))}
    {calendrier.envois.length > 0 && <div className="overflow-x-auto">
      <table className="w-full text-sm" aria-label="Envois de l’information notés">
        <thead><tr className="text-left text-gray-500 border-b">
          <th className="py-2 pr-3">Reconduction</th><th className="py-2 pr-3">Date limite annoncée</th><th className="py-2 pr-3">Date d’envoi</th><th className="py-2 pr-3">Canal</th>
          <th className="py-2 pr-3">Référence</th><th className="py-2 pr-3">Noté</th><th className="py-2">État</th>
        </tr></thead>
        <tbody>{calendrier.envois.map((e) => (
          <tr key={e.id} className="border-b last:border-0 align-top">
            <td className="py-2 pr-3 whitespace-nowrap">{jourDe(e.dateReconduction)}</td>
            <td className="py-2 pr-3 whitespace-nowrap">{jourDe(e.dateLimite)}</td>
            <td className="py-2 pr-3 whitespace-nowrap">{jourDe(e.dateEnvoi)}</td>
            <td className="py-2 pr-3">{LIBELLES_CANAL_INFORMATION[e.canal] ?? e.canal}</td>
            <td className="py-2 pr-3 break-words">{e.reference ?? '—'}</td>
            <td className="py-2 pr-3">{horodatageEntree(e, fuseau)} par {e.auteurNom}{e.avertissement && <span className="block text-xs text-amber-800">Avertissement confirmé : {e.avertissement}</span>}</td>
            <td className="py-2">{e.annulation
              ? <span className="text-gray-600">Annulé le {horodatageEntree({ createdAt: e.annulation.le }, fuseau)} par {e.annulation.parNom} : {e.annulation.motif}</span>
              : actif && <button type="button" className="btn btn-secondary" onClick={() => setAnnulation(e)}>Annuler l’envoi</button>}</td>
          </tr>))}</tbody>
      </table>
    </div>}
    {peutNoter && !formulaire && <button type="button" className="btn btn-secondary" onClick={ouvrir}>Noter un envoi</button>}
    {peutNoter && formulaire && <form aria-label="Noter un envoi de l’information" onSubmit={enregistrer} noValidate className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${id}-reconduction`} className="text-sm text-gray-700">Reconduction visée
          <select id={`${id}-reconduction`} className="form-input mt-1" value={saisie.dateReconduction} onChange={(e) => modifier({ ...saisie, dateReconduction: e.target.value })}>
            {calendrier.reconductions.map((r) => <option key={r.dateReconduction} value={r.dateReconduction}>{jourDe(r.dateReconduction)}</option>)}
          </select>
        </label>
        <label htmlFor={`${id}-date`} className="text-sm text-gray-700">Date de l’envoi (JJ-MM-AAAA)
          <input id={`${id}-date`} inputMode="numeric" className="form-input mt-1" value={saisie.dateEnvoi} onChange={(e) => modifier({ ...saisie, dateEnvoi: e.target.value })} />
        </label>
      </div>
      <fieldset className="m-0 p-0 border-0">
        <legend className="text-sm text-gray-700">Canal</legend>
        <div className="flex flex-wrap gap-4 mt-1">{(Object.keys(LIBELLES_CANAL_INFORMATION) as CanalInformationReconduction[]).map((code) => (
          <label key={code} className="text-sm flex items-center gap-2">
            <input type="radio" name={`${id}-canal`} value={code} checked={saisie.canal === code} onChange={() => modifier({ ...saisie, canal: code })} />
            {LIBELLES_CANAL_INFORMATION[code]}
          </label>))}</div>
      </fieldset>
      <p className="text-sm text-gray-700 m-0">{AIDE_CANAL_INFORMATION}</p>
      <label htmlFor={`${id}-reference`} className="text-sm text-gray-700 block">Référence (facultative)
        <input id={`${id}-reference`} className="form-input mt-1" value={saisie.reference} onChange={(e) => modifier({ ...saisie, reference: e.target.value })}
          placeholder={`Numéro de la lettre recommandée, remise en main propre contre signature, objet du courriel… (de ${REFERENCE_MIN} à ${REFERENCE_MAX} caractères)`} />
      </label>
      {avertissement && <p role="alert" className="text-sm text-amber-900 font-medium m-0">{avertissement}</p>}
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Enregistrement…' : avertissement ? 'Confirmer l’envoi' : 'Noter l’envoi'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={() => setFormulaire(false)}>Fermer</button>
      </div>
    </form>}
    {annulation && <DialogueMotif titre="Annuler l’envoi noté" aide="L’envoi reste dans la liste, marqué annulé, avec le motif de son annulation ; il ne compte plus comme information."
      libelleConfirmer="Annuler l’envoi" libelleEnvoi="Enregistrement…" libelleFermer="Fermer" echecParDefaut="Annulation de l’envoi impossible."
      envoyer={(motif) => apiFetch(`${base}/envois/${encodeURIComponent(annulation.id)}/annulation`, { method: 'POST', body: JSON.stringify({ motif }) })}
      onClose={() => setAnnulation(null)} onFait={() => { setAnnulation(null); void charger(); }} />}
  </section>;
}
