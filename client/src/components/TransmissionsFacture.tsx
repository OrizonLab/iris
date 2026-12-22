import { useEffect, useId, useRef, useState } from 'react';
import { Truck } from 'lucide-react';
import { apiFetch } from '../api';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { jourFrancais } from '../lib/dateFormatting';
import {
  CODE_AVERTISSEMENT_A_CONFIRMER, MOTIF_ANNULATION_MAX, MOTIF_ANNULATION_MIN, NOTE_SAISIE_TRANSMISSION, OPTIONS_CANAL_TRANSMISSION,
  PASTILLE_APRES_EMISSION, RAPPEL_DOUBLE_TRANSMISSION, libelleAnnulationTransmission, libelleTransmission, motifAnnulationValide,
  AIDE_RAISON_AVERTISSEMENT, LIBELLE_CHAMP_RAISON_AVERTISSEMENT, RAISON_AVERTISSEMENT_MAX, RAISON_AVERTISSEMENT_MIN, REFUS_RAISON_AVERTISSEMENT_ECRAN,
  libelleRaisonAvertissement, raisonAvertissementValide, type CanalTransmission, type TransmissionNotee,
} from '../lib/transmissionFacture';

// ---------------------------------------------------------------------------
// Panneau « Transmissions » d'une facture ou d'un avoir émis (lot K-2d), sous la liste des factures et sous la liste « à
// transmettre » de la facturation automatique : les transmissions notées (annulées comprises, barrées, avec leur motif), la
// saisie d'une transmission faite hors d'Iris (canal, date JJ-MM-AAAA, vide par défaut : N-989-8 de l'avis sur #989, choix
// d'affichage par défaut, à confirmer) et l'annulation motivée d'une
// transmission notée par erreur. Un avertissement du serveur (canal hors plateforme pour un client « B2B France » ou
// « Entité publique », choix 6) s'affiche avec la raison à saisir (K-2e, obligatoire ; champ d'une ligne, comme le motif d'une
// annulation : la règle refuse le retour à la ligne) et un bouton qui confirme la saisie ;
// changer le canal ou la date efface l'avertissement et la raison, gardée sinon si le serveur renvoie un autre avertissement. Une
// pièce qui a déjà une transmission non annulée porte un rappel sur les doubles (N-989-7).
// `onModifiee` : une transmission notée ou annulée, pour relire la liste qui a ouvert le panneau.
// ---------------------------------------------------------------------------
export function BoutonTransmissionsFacture({ libellePiece, ouvert, onBasculer }: { libellePiece: string; ouvert: boolean; onBasculer: () => void }) {
  return <button type="button" className="btn btn-secondary" aria-label={`Transmissions de ${libellePiece}`} aria-expanded={ouvert} aria-controls="transmissions-facture" onClick={onBasculer}><Truck size={16} /> Transmissions</button>;
}

export default function TransmissionsFacture({ factureId, libellePiece, onFermer, onModifiee }: {
  factureId: string; libellePiece: string; onFermer: () => void; onModifiee?: () => void;
}) {
  const id = useId();
  const fuseau = useCompanyTimezone();
  const [transmissions, setTransmissions] = useState<TransmissionNotee[] | null>(null);
  const [erreurLecture, setErreurLecture] = useState('');
  const [relecture, setRelecture] = useState(0);
  const [canal, setCanal] = useState<CanalTransmission | ''>('');
  const [date, setDate] = useState('');
  const [avertissement, setAvertissement] = useState<string | null>(null);
  const [raison, setRaison] = useState('');
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');
  const [annulationId, setAnnulationId] = useState<string | null>(null);
  const [motif, setMotif] = useState('');
  const envoiEnCours = useRef(false);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    let actif = true;
    setErreurLecture('');
    (async () => {
      try {
        const reponse = await apiFetch(`/factures/${encodeURIComponent(factureId)}/transmissions`);
        const lu = await reponse.json().catch(() => ({}));
        if (!reponse.ok) throw new Error(lu?.error || 'Lecture des transmissions impossible.');
        if (actif) setTransmissions((lu as { transmissions: TransmissionNotee[] }).transmissions);
      } catch (e) {
        if (actif) setErreurLecture(e instanceof Error ? e.message : 'Lecture des transmissions impossible.');
      }
    })();
    return () => { actif = false; };
  }, [factureId, relecture]);

  // Une saisie changée efface l'avertissement : il ne vaut que pour le canal et la date qui l'ont fait naître.
  useEffect(() => { setAvertissement(null); setRaison(''); }, [canal, date]);

  const envoyer = async (chemin: string, corps: unknown) => {
    if (envoiEnCours.current) return null;
    envoiEnCours.current = true;
    setEnvoi(true);
    setErreur('');
    setSucces('');
    try {
      const reponse = await apiFetch(chemin, { method: 'POST', body: JSON.stringify(corps) });
      const data = await reponse.json().catch(() => ({}));
      return { reponse, data };
    } catch {
      setErreur('Impossible de joindre le serveur.');
      return null;
    } finally {
      envoiEnCours.current = false;
      setEnvoi(false);
    }
  };

  const noter = async (e?: React.FormEvent, confirme?: string) => {
    e?.preventDefault();
    setSucces('');
    if (!canal) { setErreur('Choisissez le canal de la transmission.'); return; }
    if (!date.trim()) { setErreur('Indiquez la date de la transmission (JJ-MM-AAAA).'); return; }
    const raisonValide = confirme ? raisonAvertissementValide(raison) : null;
    if (confirme && !raisonValide) { setErreur(REFUS_RAISON_AVERTISSEMENT_ECRAN); return; }
    const resultat = await envoyer(`/factures/${encodeURIComponent(factureId)}/transmissions`, {
      canal, dateTransmission: date.trim(), ...(confirme ? { avertissementConfirme: confirme, raisonAvertissement: raisonValide } : {}),
    });
    if (!resultat) return;
    const { reponse, data } = resultat;
    if (reponse.status === 409 && data?.code === CODE_AVERTISSEMENT_A_CONFIRMER && typeof data.avertissement === 'string') {
      setAvertissement(data.avertissement);
      return;
    }
    if (!reponse.ok) { setErreur(data?.error || 'Enregistrement de la transmission impossible.'); return; }
    setAvertissement(null);
    setRaison('');
    setCanal('');
    setDate('');
    setSucces(`Transmission de ${libellePiece} notée.`);
    setRelecture((n) => n + 1);
    onModifiee?.();
  };

  const annuler = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annulationId) return;
    const motifValide = motifAnnulationValide(motif);
    if (!motifValide) { setErreur(`Le motif doit compter de ${MOTIF_ANNULATION_MIN} à ${MOTIF_ANNULATION_MAX} caractères, sans caractère de contrôle.`); return; }
    const resultat = await envoyer(`/factures/${encodeURIComponent(factureId)}/transmissions/${encodeURIComponent(annulationId)}/annulation`, { motif: motifValide });
    if (!resultat) return;
    const { reponse, data } = resultat;
    if (!reponse.ok) { setErreur(data?.error || 'Annulation de la transmission impossible.'); return; }
    setAnnulationId(null);
    setMotif('');
    setSucces('Transmission annulée : elle reste visible, barrée, avec son motif.');
    setRelecture((n) => n + 1);
    onModifiee?.();
  };

  return (
    <section id="transmissions-facture" role="region" aria-label={`Transmissions de ${libellePiece}`} className="rounded-xl border bg-white p-5 space-y-3 min-w-0">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold m-0">Transmissions de {libellePiece}</h2>
        <button type="button" className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
      <p className="text-sm text-gray-600 m-0">{NOTE_SAISIE_TRANSMISSION}</p>

      {!transmissions && !erreurLecture && <p role="status">Chargement des transmissions…</p>}
      {erreurLecture && <div role="alert"><p>{erreurLecture}</p><button type="button" className="btn btn-secondary" onClick={() => setRelecture((n) => n + 1)}>Réessayer</button></div>}
      {transmissions && !transmissions.length && <p className="text-sm text-gray-600 m-0">Aucune transmission notée.</p>}
      {transmissions && transmissions.length > 0 && (
        <ul aria-label="Transmissions notées" className="divide-y text-sm">
          {transmissions.map((transmission) => (
            <li key={transmission.id} className="py-2 wrap-anywhere">
              <p className={`m-0 ${transmission.annulation ? 'line-through text-gray-500' : ''}`}>{libelleTransmission(transmission, fuseau)}
                {transmission.apresEmission && <span className="ml-2 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 no-underline">{PASTILLE_APRES_EMISSION}</span>}
              </p>
              {transmission.avertissement && <p className="m-0 text-xs text-amber-800">Avertissement confirmé à la saisie : {transmission.avertissement}</p>}
              {transmission.raisonAvertissement && <p className="m-0 text-xs text-amber-800">{libelleRaisonAvertissement(transmission.raisonAvertissement)}</p>}
              {transmission.annulation
                ? <p className="m-0 text-xs text-red-700">{libelleAnnulationTransmission(transmission.annulation, fuseau)}</p>
                : annulationId !== transmission.id && <button type="button" className="mt-1 text-xs font-medium text-blue-700" disabled={envoi}
                  aria-label={`Annuler la transmission du ${jourFrancais(transmission.dateTransmission)}`}
                  onClick={() => { setAnnulationId(transmission.id); setMotif(''); setErreur(''); setSucces(''); }}>Annuler cette transmission</button>}
              {annulationId === transmission.id && (
                <form aria-label="Annuler la transmission" onSubmit={(e) => void annuler(e)} noValidate className="mt-2 flex flex-wrap items-end gap-2">
                  <label htmlFor={`${id}-motif`} className="text-sm text-gray-700">Motif de l’annulation (obligatoire)
                    <input id={`${id}-motif`} className="form-input mt-1" value={motif} onChange={(e) => setMotif(e.target.value)}
                      placeholder={`De ${MOTIF_ANNULATION_MIN} à ${MOTIF_ANNULATION_MAX} caractères`} />
                  </label>
                  <button type="submit" className="btn btn-secondary text-red-700" disabled={envoi}>{envoi ? 'Annulation…' : 'Confirmer l’annulation'}</button>
                  <button type="button" className="btn btn-secondary" disabled={envoi} onClick={() => setAnnulationId(null)}>Garder la transmission</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      <form aria-label="Noter une transmission" onSubmit={(e) => void noter(e)} noValidate className="space-y-3 border-t pt-3">
        <h3 className="text-sm font-semibold m-0">Noter une transmission faite hors d’Iris</h3>
        {transmissions?.some((transmission) => !transmission.annulation) && <p className="text-sm text-amber-800 m-0">{RAPPEL_DOUBLE_TRANSMISSION}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label htmlFor={`${id}-canal`} className="text-sm text-gray-700">Canal
            <select id={`${id}-canal`} className="form-input mt-1" value={canal} onChange={(e) => setCanal(e.target.value as CanalTransmission | '')}>
              <option value="">Choisir…</option>
              {OPTIONS_CANAL_TRANSMISSION.map((option) => <option key={option.valeur} value={option.valeur}>{option.libelle}</option>)}
            </select>
          </label>
          <label htmlFor={`${id}-date`} className="text-sm text-gray-700">Date de la transmission
            <input id={`${id}-date`} className="form-input mt-1" value={date} onChange={(e) => setDate(e.target.value)} pattern="\d{2}-\d{2}-\d{4}" placeholder="JJ-MM-AAAA" />
          </label>
        </div>
        {avertissement && (
          <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
            <p role="alert" className="m-0">{avertissement}</p>
            <label htmlFor={`${id}-raison`} className="block text-sm text-gray-700">{LIBELLE_CHAMP_RAISON_AVERTISSEMENT}
              <input id={`${id}-raison`} className="form-input mt-1 w-full" value={raison} onChange={(e) => setRaison(e.target.value)}
                aria-describedby={`${id}-raison-aide`} placeholder={`De ${RAISON_AVERTISSEMENT_MIN} à ${RAISON_AVERTISSEMENT_MAX} caractères`} />
            </label>
            <p id={`${id}-raison-aide`} className="m-0 text-xs text-gray-600">{AIDE_RAISON_AVERTISSEMENT}</p>
            <button type="button" className="btn btn-secondary" disabled={envoi} onClick={() => void noter(undefined, avertissement)}>Confirmer et noter la transmission</button>
          </div>
        )}
        {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
        {succes && <p role="status" className="text-sm text-emerald-700 m-0">{succes}</p>}
        <button type="submit" className="btn btn-primary" disabled={envoi || !!avertissement}>{envoi ? 'Enregistrement…' : 'Noter la transmission'}</button>
      </form>
    </section>
  );
}
