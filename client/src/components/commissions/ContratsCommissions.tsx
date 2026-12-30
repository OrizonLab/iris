import { jourFrancais } from '../../lib/dateFormatting';
import { fmtEuroCentime } from '../../lib/formats';
import {
  LIBELLES_TYPE_CONTRAT, TEXTE_ARRONDI_CONTRATS, TEXTE_CONTRAT_FIGE, texteContratSansMontant, texteContratTardif, texteLigneContrat, texteLignesRetenues,
  type LigneContrat, type LigneContratSansMontant,
} from '../../lib/commissionsContrats';
import { texteAlerteRemplacement, texteCalculRemplacement, texteContratRemplace } from '../../lib/remplacementContrat';

// Contrats récurrents d'un relevé de commissions (lot (i), sous-lot I-4b-1 ; cadrage d'I-4, version 2, #1080) : contrats comptés,
// avec le détail de leur base (T19, T20) et leur commission au centime, et contrats sans montant (T21, T22). Montants du serveur ;
// aucun total n'est calculé ici. Commun à l'administration et au commercial, qui lit le client, le libellé, la signature et le
// détail de la base de ses contrats (règle 15). Depuis I-4b-2a : contrat tardif (T23) et, au relevé arrêté, lignes figées (T24).
// Depuis I-4b-2b : contrat qui en remplace un autre (T27 a, détail de la différence) et alerte d'un contrat peut-être recréé.

const cellule = 'px-2 py-1.5 align-top';

function Contrat({ ligne }: { ligne: LigneContrat | LigneContratSansMontant }) {
  return (
    <>
      <td className={cellule}>{ligne.jourSignature ? jourFrancais(ligne.jourSignature) : <span className="text-gray-400">à saisir</span>}</td>
      <td className={cellule}>
        <span className="font-semibold text-gray-800">{ligne.client.nom}</span>
        <div className="text-xs text-gray-400">{LIBELLES_TYPE_CONTRAT[ligne.type]} · {ligne.libelle}</div>
      </td>
    </>
  );
}

export function ContratsCommissions({ lignes, sansMontant, mois, fige }: { lignes: LigneContrat[]; sansMontant: LigneContratSansMontant[]; mois: string; fige: boolean }) {
  if (!lignes.length && !sansMontant.length) return null;
  return (
    <div className="space-y-3">
      {lignes.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]" aria-label="Contrats comptés">
            <thead>
              <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                <th className={cellule}>Signature</th>
                <th className={cellule}>Contrat</th>
                <th className={cellule}>Plan</th>
                <th className={cellule}>Base</th>
                <th className={`${cellule} text-right`}>Commission</th>
              </tr>
            </thead>
            <tbody>
              {lignes.map((l) => (
                <tr key={l.contratId} className="border-b border-gray-100">
                  <Contrat ligne={l} />
                  <td className={cellule}>
                    {l.version.plan.nom}
                    <div className="text-xs text-gray-400">Version du {jourFrancais(l.version.dateEffet)}</div>
                  </td>
                  <td className={`${cellule} text-xs text-gray-700`}>
                    {texteLigneContrat(l)}
                    {l.type === 'ABONNEMENT' && <div className="text-gray-400 mt-0.5">{texteLignesRetenues(l)}</div>}
                    {l.moisOrigine && <div className="text-amber-700 mt-0.5">{texteContratTardif(l, mois)}</div>}
                    {l.detail.remplacement && <div className="text-gray-700 mt-0.5">{texteContratRemplace(l.detail.remplacement)} {texteCalculRemplacement(l.detail.remplacement)}</div>}
                    {l.alerteRemplacement && <div role="note" className="text-amber-800 mt-0.5">{texteAlerteRemplacement(l.alerteRemplacement)}</div>}
                  </td>
                  <td className={`${cellule} text-right whitespace-nowrap`}>{fmtEuroCentime(l.commission)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p role="note" className="text-xs text-gray-500 mt-2">{TEXTE_ARRONDI_CONTRATS}</p>
          {fige && <p role="note" className="text-xs text-gray-500 mt-1">{TEXTE_CONTRAT_FIGE}</p>}
        </div>
      )}
      {sansMontant.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]" aria-label="Contrats sans montant">
            <thead>
              <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                <th className={cellule}>Signature</th>
                <th className={cellule}>Contrat</th>
                <th className={cellule}>Sans montant</th>
              </tr>
            </thead>
            <tbody>
              {sansMontant.map((l) => (
                <tr key={l.contratId} className="border-b border-gray-100">
                  <Contrat ligne={l} />
                  <td className={`${cellule} text-xs`}>{texteContratSansMontant(l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
