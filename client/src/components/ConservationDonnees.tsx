import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { ErreurReponseIllisible, ErreurReseau, messageRefus } from '../lib/appelServeur';
import {
  AVERTISSEMENT_CONSERVATION_SANS_EXERCICE, COLONNES_CONSERVATION, INTRODUCTION_CONSERVATION, lignesConservation,
  MESSAGE_CONSERVATION_IMPOSSIBLE, TEXTE_REGLAGES_CONSERVATION, TEXTE_VALIDATION_JURISTE, texteRegleDixAns, TITRE_CONSERVATION,
  type ValeursConservation,
} from '../lib/conservationDonnees';

/**
 * Onglet « Conservation » de l'Administration, en lecture seule (partie en lecture de C-4, avis de l'expert-comptable du
 * 18-12-2026, #953 ; lot choisi par Nelson le 19-12-2026). Ouvert aux mêmes comptes que l'onglet « Journal » (administrateur,
 * directeur, super administrateur) ; les trois durées réglables et le gel en cas de litige se modifient dans l'onglet « Journal ». Aucune route propre
 * (choix par défaut, à confirmer) : les durées viennent de GET /api/journal-administration, dont la lecture purge le journal
 * des paramètres et des droits comme celle de l'onglet « Journal », et l'avertissement de GET /api/company/exercices.
 */
export default function ConservationDonnees() {
  const [valeurs, setValeurs] = useState<ValeursConservation | null>(null);
  const [erreur, setErreur] = useState('');
  const [sansExercice, setSansExercice] = useState(false);

  useEffect(() => {
    let actif = true;
    void (async () => {
      try {
        const res = await apiFetch('/journal-administration');
        if (!res.ok) { if (actif) setErreur(await messageRefus(res, MESSAGE_CONSERVATION_IMPOSSIBLE)); return; }
        const donnees = (await res.json()) as ValeursConservation;
        if (actif) setValeurs(donnees);
      } catch (e) {
        if (actif) setErreur(e instanceof ErreurReseau || e instanceof ErreurReponseIllisible ? e.message : MESSAGE_CONSERVATION_IMPOSSIBLE);
      }
    })();
    // Avertissement : rien si la lecture des exercices échoue (comme la page Catalogue).
    void (async () => {
      try {
        const res = await apiFetch('/company/exercices');
        if (!res.ok) return;
        const etat = (await res.json()) as { renseigne?: unknown };
        if (actif) setSansExercice(etat.renseigne === false);
      } catch {
        // Lecture impossible : pas d'avertissement.
      }
    })();
    return () => { actif = false; };
  }, []);

  return (
    <section className="card space-y-4" data-testid="conservation-donnees">
      <h2 className="text-primary-dark">{TITRE_CONSERVATION}</h2>
      {sansExercice && <div role="note" className="p-3 bg-amber-50 text-amber-800 rounded text-sm">{AVERTISSEMENT_CONSERVATION_SANS_EXERCICE}</div>}
      {erreur && <div role="alert" className="p-3 bg-red-50 text-red-800 rounded text-sm">{erreur}</div>}
      {!valeurs && !erreur && <p className="text-sm text-gray-500">Chargement…</p>}
      {valeurs && (
        <>
          <p className="text-sm text-gray-700">{INTRODUCTION_CONSERVATION}</p>
          <p className="text-sm text-gray-700">{texteRegleDixAns(valeurs.conservationReferentielsAns)}</p>
          <p className="text-sm text-gray-700">{TEXTE_REGLAGES_CONSERVATION}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" aria-label={TITRE_CONSERVATION}>
              <thead>
                <tr className="text-left border-b">
                  {COLONNES_CONSERVATION.map((colonne) => <th key={colonne} scope="col" className="py-2 pr-3 align-bottom">{colonne}</th>)}
                </tr>
              </thead>
              <tbody>
                {lignesConservation(valeurs).map((ligne) => (
                  <tr key={ligne.donnee} className="border-b align-top">
                    <th scope="row" className="py-2 pr-3 text-left font-medium">{ligne.donnee}</th>
                    <td className="py-2 pr-3">{ligne.duree}</td>
                    <td className="py-2 pr-3">{ligne.depart}</td>
                    <td className="py-2 pr-3">{ligne.nature}</td>
                    <td className="py-2 pr-3">{ligne.source}</td>
                    <td className="py-2 pr-3">{ligne.application}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-gray-500">{TEXTE_VALIDATION_JURISTE}</p>
        </>
      )}
    </section>
  );
}
