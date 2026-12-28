import { useState } from 'react';
import { jourFrancais } from '../../lib/dateFormatting';
import { fmtEuroCentime } from '../../lib/formats';
import { LIBELLES_FAIT_GENERATEUR } from '../../lib/plansCommerciaux';
import {
  LIBELLES_NATURE, TEXTE_APRES_FIN_CONTRAT, TEXTE_CALCUL_SEUL, TEXTE_PERTE, TEXTE_PERTE_COMPLEMENT, TEXTE_SANS_PLAN, TEXTE_TARDIVE,
  estEnPerte, libelleBareme, montantParDifferenceLisible, triParFaitGenerateur, type LigneAffaire, type LigneComptee, type LigneSansMontant,
} from '../../lib/commissions';

// Affaires d'un relevé de commissions (lot (i), sous-lot I-3a ; cadrage d'I-3, version 2, #1080) : affaires comptées et affaires
// sans montant, du mois ou d'un complément. Chaque ligne garde la date du fait générateur et se trie par elle (règle 9) ; les
// montants sont ceux du serveur, au centime.

const cellule = 'px-2 py-1.5 align-top';

function Affaire({ ligne }: { ligne: LigneAffaire }) {
  return (
    <>
      <td className={cellule}>
        {jourFrancais(ligne.jourFaitGenerateur)}
        <div className="text-xs text-gray-400">{LIBELLES_FAIT_GENERATEUR[ligne.faitGenerateur] ?? ligne.faitGenerateur}</div>
      </td>
      <td className={cellule}>
        <span className="font-semibold text-gray-800">{ligne.chantier}</span>
        {ligne.devis && <div className="text-xs text-gray-400">Devis {ligne.devis.numero}</div>}
      </td>
    </>
  );
}

function Base({ ligne, libelleBaremeReduit }: { ligne: LigneAffaire; libelleBaremeReduit: string }) {
  return (
    <td className={`${cellule} text-right whitespace-nowrap`}>
      {ligne.base === null ? <span className="text-gray-400">non communiquée</span> : fmtEuroCentime(ligne.base)}
      <div className="text-xs text-gray-400">{LIBELLES_NATURE[ligne.nature]} · {libelleBareme(ligne.bareme, libelleBaremeReduit)}</div>
    </td>
  );
}

export function AffairesComptees({ lignes, complement, libelleBaremeReduit }: { lignes: LigneComptee[]; complement?: boolean; libelleBaremeReduit: string }) {
  const [sens, setSens] = useState<'asc' | 'desc'>('asc');
  if (!lignes.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm min-w-[640px]">
        <thead>
          <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
            <th className={cellule}>
              <button type="button" className="font-semibold hover:text-gray-800" onClick={() => setSens(sens === 'asc' ? 'desc' : 'asc')}
                title="Trier par date du fait générateur">
                Fait générateur {sens === 'asc' ? '↑' : '↓'}
              </button>
            </th>
            <th className={cellule}>Affaire</th>
            <th className={cellule}>Plan</th>
            <th className={`${cellule} text-right`}>Chiffre d’affaires</th>
            <th className={`${cellule} text-right`}>Base</th>
            <th className={`${cellule} text-right`}>Part indicative</th>
          </tr>
        </thead>
        <tbody>
          {triParFaitGenerateur(lignes, sens).map((l) => (
            <tr key={`${l.chantierId}-${l.jourFaitGenerateur}`} className="border-b border-gray-100">
              <Affaire ligne={l} />
              <td className={cellule}>
                {l.version.plan.nom}
                <div className="text-xs text-gray-400">Version du {jourFrancais(l.version.dateEffet)}</div>
              </td>
              <td className={`${cellule} text-right whitespace-nowrap`}>{fmtEuroCentime(l.chiffreAffaires)}</td>
              <Base ligne={l} libelleBaremeReduit={libelleBaremeReduit} />
              <td className={`${cellule} text-right`}>
                {estEnPerte(l)
                  ? <span className="text-xs text-red-700">{complement ? TEXTE_PERTE_COMPLEMENT : TEXTE_PERTE}</span>
                  : <span className="whitespace-nowrap">{fmtEuroCentime(l.montantIndicatif)}</span>}
                {complement && !estEnPerte(l) && <div className="text-xs text-gray-400">{TEXTE_TARDIVE}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AffairesSansMontant({ lignes, libelleBaremeReduit }: { lignes: LigneSansMontant[]; libelleBaremeReduit: string }) {
  if (!lignes.length) return null;
  const apresFin = lignes.some((l) => l.motif === 'APRES_FIN_CONTRAT');
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm min-w-[640px]">
        <thead>
          <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
            <th className={cellule}>Fait générateur</th>
            <th className={cellule}>Affaire</th>
            <th className={`${cellule} text-right`}>Chiffre d’affaires</th>
            <th className={`${cellule} text-right`}>Base</th>
            <th className={cellule}>Sans montant</th>
          </tr>
        </thead>
        <tbody>
          {triParFaitGenerateur(lignes).map((l) => (
            <tr key={`${l.chantierId}-${l.jourFaitGenerateur}`} className="border-b border-gray-100">
              <Affaire ligne={l} />
              <td className={`${cellule} text-right whitespace-nowrap`}>{fmtEuroCentime(l.chiffreAffaires)}</td>
              <Base ligne={l} libelleBaremeReduit={libelleBaremeReduit} />
              <td className={`${cellule} text-xs`}>
                {l.motif === 'SANS_PLAN' ? TEXTE_SANS_PLAN : (
                  <>
                    {TEXTE_APRES_FIN_CONTRAT}
                    <div className="font-semibold text-gray-700">{montantParDifferenceLisible(l.montantParDifferenceAffiche)}</div>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {apresFin && <p role="note" className="text-xs text-gray-500 mt-2">{TEXTE_CALCUL_SEUL}</p>}
    </div>
  );
}
