import type { ReactNode } from 'react';
import { formatCompanyDateTime, jourFrancais } from '../../lib/dateFormatting';
import { fmtEuroCentime } from '../../lib/formats';
import {
  TEXTE_MONTANT_DU_NEGATIF, aRegularisationNegative, libelleMois, texteComplement, texteDateFin, type ReleveCommercial, type StatutMoisCommission,
} from '../../lib/commissions';
import { AffairesComptees, AffairesSansMontant } from './AffairesCommissions';

// Relevé de commissions d'un commercial pour un mois (lot (i), sous-lot I-3a ; cadrage d'I-3, version 2, #1080) : affaires
// comptées et sans montant, objectifs et primes, compléments des affaires tardives, régularisations en lecture, montant dû.
// Les montants sont lus tels que le serveur les rend, au centime ; aucun total n'est calculé ici (M12 du contrôle de cohérence).
// Composant commun à l'administration (I-3a) et au commercial (I-3c).

type Props = {
  releve: ReleveCommercial; statut: StatutMoisCommission; fuseau: string; libelleBaremeReduit: string;
  noteRegularisationNegative?: string;
  // Case de la prime de suivi (B2 du contrôle de cohérence), rendue par la page de l'administration au mois ouvert.
  actionSuivi?: ReactNode;
};

const ouiNon = (v: boolean) => (v ? 'oui' : 'non');
const Titre = ({ children }: { children: ReactNode }) => <h4 className="text-sm font-bold text-gray-700 mt-5 mb-2">{children}</h4>;

function Total({ libelle, montant, fort }: { libelle: string; montant: number; fort?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-1 ${fort ? 'border-t border-gray-300 font-bold text-gray-900' : 'text-gray-700'}`}>
      <span>{libelle}</span><span className="whitespace-nowrap">{fmtEuroCentime(montant)}</span>
    </div>
  );
}

export function ReleveCommissions({ releve, statut, fuseau, libelleBaremeReduit, noteRegularisationNegative, actionSuivi }: Props) {
  const o = releve.objectifs;
  const rien = !releve.lignes.length && !releve.sansMontant.length && !releve.complements.length;
  return (
    <div className="text-sm">
      {releve.dateFinContrat && <p className="text-xs text-gray-600 mb-2">{texteDateFin(releve.dateFinContrat)}</p>}
      {statut === 'OUVERT' && releve.montantDu < 0 && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded p-2 mb-2">{TEXTE_MONTANT_DU_NEGATIF}</p>
      )}

      <Titre>Affaires du mois</Titre>
      {rien && <p className="text-gray-400 italic">Aucune affaire ce mois-ci.</p>}
      <AffairesComptees lignes={releve.lignes} libelleBaremeReduit={libelleBaremeReduit} />
      {releve.sansMontant.length > 0 && <div className="mt-3"><AffairesSansMontant lignes={releve.sansMontant} libelleBaremeReduit={libelleBaremeReduit} /></div>}

      <Titre>Objectifs et primes</Titre>
      <ul className="space-y-1 text-gray-700">
        <li>
          Objectif de chiffre d’affaires : {o.objectifCaMensuel === null ? 'aucun' : fmtEuroCentime(o.objectifCaMensuel)}
          {o.objectifCaMensuel !== null && <> ; atteint : {ouiNon(o.caAtteint)} ; prime : {fmtEuroCentime(o.primeObjectifCa)}</>}
        </li>
        <li>
          Objectif de marge : {o.objectifMargeMensuel === null ? 'aucun' : fmtEuroCentime(o.objectifMargeMensuel)}
          {o.objectifMargeMensuel !== null && <> ; atteint : {ouiNon(o.margeAtteinte)} ; prime : {fmtEuroCentime(o.primeObjectifMarge)}</>}
        </li>
        <li className="flex flex-wrap items-center gap-2">
          <span>Suivi administratif marqué : {ouiNon(o.suiviAdministratif)} ; prime : {fmtEuroCentime(o.primeSuiviAdministratif)}</span>
          {actionSuivi}
        </li>
      </ul>

      {releve.complements.length > 0 && (
        <>
          <Titre>Compléments des affaires tardives</Titre>
          {releve.complements.map((k) => (
            <div key={k.moisOrigine} className="mb-3 rounded border border-gray-200 p-2">
              <p className="font-semibold text-gray-800 mb-1">{texteComplement(k)}</p>
              <AffairesComptees lignes={k.lignes} complement libelleBaremeReduit={libelleBaremeReduit} />
              {k.sansMontant.length > 0 && <div className="mt-2"><AffairesSansMontant lignes={k.sansMontant} libelleBaremeReduit={libelleBaremeReduit} /></div>}
            </div>
          ))}
        </>
      )}

      {releve.regularisations.length > 0 && (
        <>
          <Titre>Régularisations</Titre>
          <ul className="space-y-1">
            {releve.regularisations.map((g) => (
              <li key={g.id} className={g.annulation ? 'text-gray-400' : 'text-gray-700'}>
                <span className="whitespace-nowrap font-semibold">{fmtEuroCentime(g.montant)}</span> le {jourFrancais(g.jour)} : {g.motif}
                {g.moisOrigine && <> (mois d’origine {libelleMois(g.moisOrigine)})</>}
                {g.chantier && <> ; chantier {g.chantier.nom}</>}
                <span className="text-xs text-gray-400"> ; saisie par {g.auteur} le {formatCompanyDateTime(g.creeLe, fuseau)}</span>
                {g.annulation && <div className="text-xs">Annulée par {g.annulation.par} le {formatCompanyDateTime(g.annulation.le, fuseau)} : {g.annulation.motif}</div>}
              </li>
            ))}
          </ul>
          {noteRegularisationNegative && aRegularisationNegative(releve) && (
            <p role="note" className="text-xs text-gray-500 mt-2">{noteRegularisationNegative}</p>
          )}
        </>
      )}

      <Titre>Montant dû</Titre>
      <div className="max-w-md">
        <Total libelle="Montant calculé (commission et primes)" montant={releve.montantCalcule} />
        {releve.complements.length > 0 && <Total libelle="Compléments" montant={releve.totalComplements} />}
        {releve.regularisations.length > 0 && <Total libelle="Régularisations" montant={releve.totalRegularisations} />}
        <Total libelle="Montant dû (brut)" montant={releve.montantDu} fort />
      </div>
    </div>
  );
}
