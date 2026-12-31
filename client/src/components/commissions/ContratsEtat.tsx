import type { ReactNode } from 'react';
import { jourFrancais } from '../../lib/dateFormatting';
import { fmtEuroCentime } from '../../lib/formats';
import { libelleMois } from '../../lib/commissions';
import { LIBELLES_TYPE_CONTRAT, texteContratTardif, texteLigneContrat, texteLignesRetenues } from '../../lib/commissionsContrats';
import { texteAlerteRemplacement, texteCalculRemplacement, texteContratRemplace } from '../../lib/remplacementContrat';
import {
  TEXTE_A_EXAMINER, TEXTE_CONTRAT_ETAT, ligneDeReleve, statutContratEtat, texteContratSansMontantEtat, texteSignatureCorrigee,
  type ContratEtat, type ContratSansMontantEtat,
} from '../../lib/etatCommissions';

// Commissions sur contrats de l'état à une date (lot (i), sous-lot I-4b-3 ; cadrage d'I-4b-3, version 2, #1080) : contrats
// comptés, figés ou chiffrés, retenus selon leur date de signature (R-I4-5, T30), et contrats sans montant, hors des totaux (T33,
// N-1136-2). Les textes du détail sont ceux du relevé (T19 à T23, T27 a) ; montants du serveur, aucun n'est calculé ici.

const cellule = 'px-2 py-1.5 align-top';
const entete = 'px-2 py-1.5 text-left font-semibold text-gray-600';
const Marque = ({ children }: { children: ReactNode }) => <div className="text-xs text-amber-700">{children}</div>;

function Contrat({ k }: { k: ContratEtat | ContratSansMontantEtat }) {
  return (
    <td className={cellule}>
      <span className="font-semibold text-gray-800">{k.client.nom}</span>
      <div className="text-xs text-gray-400">{LIBELLES_TYPE_CONTRAT[k.type]} · {k.libelle}</div>
    </td>
  );
}

export function ContratsComptesEtat({ contrats }: { contrats: ContratEtat[] }) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-600">{TEXTE_CONTRAT_ETAT}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse" aria-label="Commissions de contrats">
          <thead><tr className="border-b border-gray-200">
            <th className={entete}>Signature</th><th className={entete}>Commercial</th><th className={entete}>Contrat</th><th className={entete}>Base</th>
            <th className={entete}>Dû au mois</th><th className={`${entete} text-right`}>Commission</th>
          </tr></thead>
          <tbody>
            {contrats.map((k) => {
              const ligne = ligneDeReleve(k);
              const corrigee = texteSignatureCorrigee(k);
              return (
                <tr key={k.contratId} className="border-b border-gray-100">
                  <td className={cellule}>
                    {jourFrancais(k.jourSignature)}
                    {corrigee && <Marque>{corrigee}</Marque>}
                    {k.exerciceAnterieur && <Marque>Exercice antérieur</Marque>}
                  </td>
                  <td className={cellule}>{k.commercial}</td>
                  <Contrat k={k} />
                  <td className={`${cellule} text-xs text-gray-700`}>
                    {texteLigneContrat(ligne)}
                    {k.type === 'ABONNEMENT' && <div className="text-gray-400 mt-0.5">{texteLignesRetenues(ligne)}</div>}
                    {k.tardif && <div className="text-amber-700 mt-0.5">{texteContratTardif(ligne, k.moisDu)}</div>}
                    {k.detail.remplacement && <div className="text-gray-700 mt-0.5">{texteContratRemplace(k.detail.remplacement)} {texteCalculRemplacement(k.detail.remplacement)}</div>}
                    {k.alerteRemplacement && <div role="note" className="text-amber-800 mt-0.5">{texteAlerteRemplacement(k.alerteRemplacement)}</div>}
                  </td>
                  <td className={cellule}>{libelleMois(k.moisDu)}<div className="text-xs text-gray-500">{statutContratEtat(k)}</div></td>
                  <td className={`${cellule} text-right whitespace-nowrap`}>{fmtEuroCentime(k.commission)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ContratsSansMontantEtat({ contrats }: { contrats: ContratSansMontantEtat[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse" aria-label="Contrats sans montant">
        <thead><tr className="border-b border-gray-200">
          <th className={entete}>Signature</th><th className={entete}>Commercial</th><th className={entete}>Contrat</th><th className={entete}>Sans montant</th>
        </tr></thead>
        <tbody>
          {contrats.map((k) => (
            <tr key={k.contratId} className="border-b border-gray-100">
              <td className={cellule}>
                {k.jourSignature ? jourFrancais(k.jourSignature) : <span className="text-gray-400">à saisir</span>}
                {k.exerciceAnterieur && <Marque>Exercice antérieur</Marque>}
              </td>
              <td className={cellule}>{k.commercial ?? <span className="text-gray-400">à saisir</span>}</td>
              <Contrat k={k} />
              <td className={`${cellule} text-xs`}>
                {texteContratSansMontantEtat(k)}
                {k.levable && <Marque>{TEXTE_A_EXAMINER}</Marque>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
