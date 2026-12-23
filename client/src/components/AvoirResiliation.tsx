import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { fmtMontantDocument } from '../lib/formats';
import { jourDe, tvaLisible } from '../lib/contratsRecurrents';
import { nouvelleCleEnvoi } from '../lib/cleEnvoi';
import { avertissementAvoirsAnterieurs, messageApresAvoir, partCreditee, resteApresLisible, type ApercuAvoirResiliation } from '../lib/avoirResiliation';

// ---------------------------------------------------------------------------
// Avoir de la part d'une période facturée au-delà de la date d'effet d'une résiliation (lot K-3a-2b), sous l'échéancier de la
// fiche d'un contrat récurrent : aperçu calculé par le serveur (GET /api/factures/:id/avoir-resiliation, avec les avoirs
// désignés), puis émission (POST, avec la clé d'envoi tirée à l'ouverture et le total TTC lu : un montant changé entre les deux
// est refusé). Les avoirs déjà émis sur la facture sont listés ; aucun n'est déduit sans être désigné (QA de l'avis de
// l'expert-comptable sur le cadrage ; « Seulement ceux que je désigne », réponse de Nelson du 23-12-2026 à 15:29:43 UTC à la carte
// « Déduire un avoir déjà émis sur la facture quand on crédite la part après la résiliation ? »). Le serveur reste juge de
// tout refus. Depuis K-3a-3b : avec la facturation jusqu'au terme (aperçu qui rend `termeLe`), les textes parlent de la part après
// le terme de l'engagement (B3 du contrôle du cadrage).
// ---------------------------------------------------------------------------
type Props = { factureId: string; numeroFacture: string | null; onFermer: () => void; onFait: (message: string) => void };

export default function AvoirResiliation({ factureId, numeroFacture, onFermer, onFait }: Props) {
  const [designes, setDesignes] = useState<string[]>([]);
  const [apercu, setApercu] = useState<ApercuAvoirResiliation | null>(null);
  const [erreurLecture, setErreurLecture] = useState('');
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  // Verrou synchrone : un double clic n'envoie qu'une demande. Clé tirée une fois à l'ouverture : un nouvel envoi après une
  // réponse perdue rend l'avoir déjà émis.
  const envoiEnCours = useRef(false);
  const cleEnvoi = useRef(nouvelleCleEnvoi());
  const chemin = `/factures/${encodeURIComponent(factureId)}/avoir-resiliation`;

  useEffect(() => {
    let actif = true;
    setChargement(true);
    setErreurLecture('');
    (async () => {
      try {
        const res = await apiFetch(`${chemin}${designes.length ? `?designes=${designes.map(encodeURIComponent).join(',')}` : ''}`);
        const data = await res.json().catch(() => ({}));
        if (!actif) return;
        if (!res.ok) { setApercu(null); setErreurLecture(data.error || 'Aperçu de l’avoir impossible.'); return; }
        setApercu(data as ApercuAvoirResiliation);
      } catch (e) {
        if (actif) { setApercu(null); setErreurLecture(e instanceof Error && e.message ? e.message : 'Aperçu de l’avoir impossible.'); }
      } finally {
        if (actif) setChargement(false);
      }
    })();
    return () => { actif = false; };
  }, [chemin, designes]);

  const basculer = (id: string) => setDesignes((liste) => (liste.includes(id) ? liste.filter((x) => x !== id) : [...liste, id]));

  const emettre = async () => {
    if (!apercu || envoiEnCours.current) return;
    envoiEnCours.current = true;
    setEnvoi(true);
    setErreur('');
    try {
      const res = await apiFetch(chemin, { method: 'POST', body: JSON.stringify({ cleEnvoi: cleEnvoi.current, avoirsDesignes: designes, totalTtcAttendu: apercu.totalTtc }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { onFait(messageApresAvoir(data, apercu.termeLe)); return; }
      setErreur(data.error || 'L’émission de l’avoir n’a pas pu être confirmée : relisez l’échéancier avant de réessayer.');
      if (res.status === 409) setDesignes((liste) => [...liste]);
    } catch {
      setErreur('L’émission de l’avoir n’a pas pu être confirmée : relisez l’échéancier avant de réessayer.');
    } finally {
      envoiEnCours.current = false;
      setEnvoi(false);
    }
  };

  const terme = apercu?.termeLe ?? null;
  const avertissement = apercu ? avertissementAvoirsAnterieurs(apercu.avoirsAnterieurs, terme) : '';
  // Titre : « la part après la date d'effet » tant que l'aperçu n'est pas lu (choix par défaut, à confirmer).
  const titre = `Avoir de ${partCreditee(terme)}`;
  return (
    <section id="avoir-resiliation" role="region" aria-label={titre} className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold m-0">{titre}{numeroFacture ? ` (facture ${numeroFacture})` : ''}</h3>
        <button type="button" className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
      {chargement && <p role="status" className="text-sm m-0">Chargement de l’aperçu…</p>}
      {erreurLecture && <p role="alert" className="text-sm text-red-700 m-0">{erreurLecture}</p>}
      {apercu && <>
        {terme
          ? <p className="text-sm m-0">Date d’effet de la résiliation : {jourDe(apercu.effetLe)} ; engagement restant facturé jusqu’au terme, le {jourDe(terme)}. L’avoir crédite ce qui a été facturé après le terme, recalculé comme une facture de la période raccourcie au terme.</p>
          : <p className="text-sm m-0">Date d’effet de la résiliation : {jourDe(apercu.effetLe)}. L’avoir crédite ce qui a été facturé après cette date, recalculé comme une facture de la période raccourcie.</p>}
        {apercu.avoirsAnterieurs.length > 0 && <fieldset className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 space-y-1">
          <legend className="px-1 font-medium">Avoirs déjà émis sur la facture</legend>
          <p className="m-0">{avertissement}</p>
          {apercu.avoirsAnterieurs.map((a) => <label key={a.id} className="flex items-center gap-2">
            <input type="checkbox" checked={designes.includes(a.id)} onChange={() => basculer(a.id)} disabled={envoi} />
            <span>Avoir n° {a.numero ?? '—'} du {jourDe(a.dateEmission)} : {fmtMontantDocument(a.totalHt)} HT, {fmtMontantDocument(a.totalTva)} de TVA ; il crédite déjà cette part</span>
          </label>)}
        </fieldset>}
        {apercu.sansAvoir
          ? <p role="status" className="text-sm m-0">Rien à créditer : {partCreditee(terme)} sera notée créditée, sans avoir (Iris n’émet pas d’avoir à 0,00 €).</p>
          : <>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm" aria-label="Lignes de l’avoir">
                <thead className="bg-gray-50 text-left text-gray-500">
                  <tr><th className="p-2">Désignation</th><th className="p-2">TVA</th><th className="p-2">Total HT</th></tr>
                </thead>
                <tbody>{apercu.lignes.map((l) => <tr key={l.ordre} className="border-t align-top">
                  <td className="p-2 min-w-48">{l.designation}</td>
                  <td className="p-2 whitespace-nowrap">{tvaLisible(l.tauxTva)}</td>
                  <td className="p-2 whitespace-nowrap">{fmtMontantDocument(l.totalHt)}</td>
                </tr>)}</tbody>
              </table>
            </div>
            <div aria-label="Totaux de l’avoir" className="text-sm text-right space-y-0.5">
              <p className="m-0">Total HT : {fmtMontantDocument(apercu.totalHt)}</p>
              {apercu.ventilationTva.map((v) => <p key={v.tauxTva} className="m-0">TVA {tvaLisible(v.tauxTva)} sur {fmtMontantDocument(v.totalHt)} : {fmtMontantDocument(v.totalTva)}</p>)}
              <p className="m-0">TVA totale : {fmtMontantDocument(apercu.totalTva)}</p>
              <p className="m-0 font-semibold">Total TTC : {fmtMontantDocument(apercu.totalTtc)}</p>
            </div>
          </>}
        <p className="text-sm m-0">{resteApresLisible(apercu.resteDuApres)}</p>
        <p className="text-sm text-amber-800 m-0">{apercu.sansAvoir ? 'La part est notée créditée aussitôt, sans avoir' : 'L’avoir est émis et numéroté aussitôt'} ; la période n’est jamais refacturée, et la résiliation ne s’annule plus ensuite.</p>
        <button type="button" className="btn btn-primary" disabled={envoi || chargement} onClick={() => void emettre()}>
          {apercu.sansAvoir ? 'Noter la part créditée' : 'Émettre l’avoir'}
        </button>
      </>}
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
    </section>
  );
}
