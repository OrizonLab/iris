import { useEffect, useRef, useState } from 'react';
import { RefreshCw, Table2 } from 'lucide-react';
import { apiFetch } from '../api';
import { libelleCategorie } from '../lib/categoriesTva';
import { fmtPourcentage, fmtQuantite } from '../lib/formats';
import {
  AIDE_UN_CAS_PAR_FACTURE, PHRASE_ABANDONNEE, PHRASE_BROUILLON, PHRASE_COPIES, aZero, changementsLigne, copiesLigne, estBrouillon, signalCasTvaZero,
  type LigneTva,
} from '../lib/lignesEtTva';
import { useCasActifs } from './useCasActifs';

// Panneau « Lignes et TVA » d'une pièce (lot FE-2b-2 ; cadrage, § 2.3), sous la liste des factures, comme « Identité à
// l'émission ». Toute pièce, facture ou avoir, brouillon ou non (MB-6), dans les droits de la facture.
// - Brouillon : l'unité et le cas de TVA à 0 % de chaque ligne se modifient (PATCH /api/factures/:id/lignes/:ligneId, champs
//   changés seuls) ; le cas ne se propose que sur une ligne à 0 %. Un refus de l'API s'affiche tel quel. Lignes à 0 % enregistrées
//   avec et sans cas : signal permanent, l'émission étant refusée (correctif FE-2b Q2 A ; MQ-2, choix par défaut, à confirmer).
// - Autre pièce : les copies figées à l'émission, en lecture (copiesLigne) ; les réglages du jour ne sont jamais lus (D8).
export type PieceLignes = { id: string; statut: string; lignes: LigneTva[] };
type Saisie = { unite: string; casTvaZeroId: string };
const saisieDe = (ligne: LigneTva): Saisie => ({ unite: ligne.unite ?? '', casTvaZeroId: ligne.casTvaZeroId ?? '' });

export function BoutonLignesEtTva({ libellePiece, ouvert, onBasculer }: { libellePiece: string; ouvert: boolean; onBasculer: () => void }) {
  return <button type="button" className="btn btn-secondary" aria-label={`Lignes et TVA de ${libellePiece}`} aria-expanded={ouvert} aria-controls="lignes-et-tva" onClick={onBasculer}><Table2 size={16} /> Lignes et TVA</button>;
}

function Entete({ ligne, numero }: { ligne: LigneTva; numero: number }) {
  return (
    <p className="text-sm"><strong>Ligne {numero}</strong> — <span className="break-words">{ligne.designation}</span>
      <span className="block text-gray-600">Quantité {fmtQuantite(Number(ligne.quantite))} — TVA {fmtPourcentage(Number(ligne.tauxTva), 2)}</span></p>
  );
}

export default function LignesEtTva({ piece, titre, onFermer, onLignes, onRelire }: {
  piece: PieceLignes; titre: string; onFermer: () => void; onLignes: (lignes: LigneTva[]) => void; onRelire: () => void;
}) {
  const brouillon = estBrouillon(piece);
  const { cas, erreur: erreurCas, lue: casLus, actualiser } = useCasActifs(brouillon);
  // FE-2d-1 : signal du mélange ou d'une ligne à 0 % sans cas (refus de l'émission), avec l'ajout d'une liste lue vide.
  const signalCas = brouillon ? signalCasTvaZero(piece.lignes, casLus && !erreurCas ? cas : null) : null;
  const [saisies, setSaisies] = useState<Record<string, Saisie>>(() => Object.fromEntries(piece.lignes.map((l) => [l.id, saisieDe(l)])));
  const envoiEnCours = useRef(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');

  // Pièce relue (« Actualiser », émission) : les saisies repartent des lignes enregistrées.
  const signature = piece.lignes.map((l) => `${l.id}:${l.unite ?? ''}:${l.casTvaZeroId ?? ''}`).join('|');
  useEffect(() => {
    setSaisies(Object.fromEntries(piece.lignes.map((l) => [l.id, saisieDe(l)])));
    // La signature résume les lignes de la pièce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const enregistrer = async (ligne: LigneTva, numero: number) => {
    const corps = changementsLigne({ unite: ligne.unite ?? null, casTvaZeroId: ligne.casTvaZeroId ?? null }, saisies[ligne.id] ?? saisieDe(ligne));
    if (!corps || envoiEnCours.current) return;
    envoiEnCours.current = true;
    setEnvoi(true);
    setErreur('');
    setSucces('');
    try {
      const res = await apiFetch(`/factures/${encodeURIComponent(piece.id)}/lignes/${encodeURIComponent(ligne.id)}`, { method: 'PATCH', body: JSON.stringify(corps) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErreur(data?.error || 'Modification de la ligne impossible.');
        // Pièce émise ou sortie du périmètre entre-temps : la liste est relue, le panneau suit la pièce relue.
        if (res.status === 404 || res.status === 409) onRelire();
        return;
      }
      if (Array.isArray(data?.lignes)) onLignes(data.lignes as LigneTva[]);
      setSucces(`Ligne ${numero} enregistrée.`);
    } catch (e) {
      setErreur(e instanceof Error && e.message ? e.message : 'Modification de la ligne impossible.');
    } finally {
      envoiEnCours.current = false;
      setEnvoi(false);
    }
  };

  return (
    <section id="lignes-et-tva" role="region" aria-label="Lignes et TVA" className="rounded-xl border bg-white p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{titre}</h2>
        <button type="button" className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
      <p className="text-sm text-gray-600">{brouillon ? PHRASE_BROUILLON : piece.statut === 'ABANDONNEE' ? PHRASE_ABANDONNEE : PHRASE_COPIES}</p>
      {brouillon && <p className="text-sm text-gray-600">{AIDE_UN_CAS_PAR_FACTURE}</p>}
      {signalCas && <p className="text-sm text-amber-800">{signalCas}</p>}
      {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
      {succes && <p role="status" className="text-sm text-emerald-700">{succes}</p>}
      {brouillon && erreurCas && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-700">{erreurCas}</p>
          <button type="button" className="btn btn-secondary" onClick={actualiser}><RefreshCw size={16} /> Actualiser la liste des cas</button>
        </div>
      )}
      <ol className="space-y-3">
        {piece.lignes.map((ligne, index) => {
          const numero = index + 1;
          if (!brouillon) {
            return (
              <li key={ligne.id} className="space-y-2 rounded-lg border p-3">
                <Entete ligne={ligne} numero={numero} />
                <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
                  {copiesLigne(ligne).map((copie) => (
                    <div key={copie.libelle} className="contents">
                      <dt className="text-gray-500">{copie.libelle}</dt>
                      <dd className="break-words">{copie.valeur}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            );
          }
          const saisie = saisies[ligne.id] ?? saisieDe(ligne);
          const changements = changementsLigne({ unite: ligne.unite ?? null, casTvaZeroId: ligne.casTvaZeroId ?? null }, saisie);
          const choixCas = aZero(ligne.tauxTva) && cas.length > 0;
          return (
            <li key={ligne.id} className="space-y-2 rounded-lg border p-3">
              <Entete ligne={ligne} numero={numero} />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-sm">
                  <span className="block font-medium">Unité</span>
                  <input maxLength={40} className="form-input w-full" aria-label={`Unité de la ligne ${numero}`} value={saisie.unite}
                    onChange={(e) => setSaisies((avant) => ({ ...avant, [ligne.id]: { ...saisie, unite: e.target.value } }))} />
                </label>
                {choixCas && (
                  <label className="space-y-1 text-sm">
                    <span className="block font-medium">Cas de TVA à 0 %</span>
                    <select className="form-input w-full" aria-label={`Cas de TVA à 0 % de la ligne ${numero}`} value={saisie.casTvaZeroId}
                      onChange={(e) => setSaisies((avant) => ({ ...avant, [ligne.id]: { ...saisie, casTvaZeroId: e.target.value } }))}>
                      <option value="">— non renseigné —</option>
                      {cas.map((c) => <option key={c.id} value={c.id}>{c.libelle} — {libelleCategorie(c.tvaCategorie)}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <button type="button" className="btn btn-secondary" disabled={envoi || !changements} onClick={() => void enregistrer(ligne, numero)}>Enregistrer la ligne {numero}</button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
