import type { ReactNode } from 'react';
import { jourFrancais } from '../../lib/dateFormatting';
import { fmtEuroCentime } from '../../lib/formats';
import { LIBELLES_FAIT_GENERATEUR } from '../../lib/plansCommerciaux';
import { LIBELLES_NATURE, LIBELLES_STATUT_MOIS, TEXTE_APRES_FIN_CONTRAT, TEXTE_PERTE, TEXTE_PERTE_COMPLEMENT, TEXTE_SANS_PLAN, bornesLisibles, libelleMois } from '../../lib/commissions';
import {
  AIDE_PART_DATE, AIDE_PART_MOIS, GROUPES_ETAT, LIBELLES_UNITE, TEXTE_APRES_LA_DATE, TEXTE_AVANT_EXERCICE, TEXTE_COMPLEMENT_A_CHEVAL,
  TEXTE_MOIS_A_CHEVAL_DATE, TEXTE_ORIGINE_A_CHEVAL_DATE, TEXTE_PRIMES_A_CHEVAL, TEXTE_PRIMES_LUES, libelleGroupe, rattachementUnite, statutUnite, texteAChevalSurDebut, texteBase, texteRegularisation, texteTardive,
  type EtatCommissions, type LigneEtat, type TotauxEtat, type UniteEtat,
} from '../../lib/etatCommissions';

// Tableaux de l'état des commissions acquises à une date (lot (i), sous-lot I-3c-3b ; cadrage d'I-3c-3, version 2, #1080) :
// totaux par groupe, montants dus, affaires triées par jour du fait générateur, primes du mois à cheval sur la date. Les montants
// sont ceux du serveur, au centime ; aucun n'est calculé ici. Depuis I-4b-3, les montants dus comprennent les commissions de
// contrats (une unité par contrat, libellé du contrat) ; leurs tableaux sont dans ContratsEtat.tsx.

const cellule = 'px-2 py-1.5 align-top';
const entete = 'px-2 py-1.5 text-left font-semibold text-gray-600';
const montant = (m: number | null) => (m === null ? '—' : fmtEuroCentime(m));
const Marque = ({ children }: { children: ReactNode }) => <div className="text-xs text-amber-700">{children}</div>;

function TableTotaux({ titre, date, lignes, total }: { titre: string; date: string; lignes: Array<{ nom: string; t: TotauxEtat }>; total: TotauxEtat }) {
  return (
    <div className="overflow-x-auto">
      <h4 className="font-semibold text-gray-700 mb-1">{titre}</h4>
      <table className="w-full text-sm border-collapse">
        <thead><tr className="border-b border-gray-200">
          <th className={entete}>Commercial</th>
          {GROUPES_ETAT.map((g) => <th key={g} className={`${entete} text-right`}>{libelleGroupe(g, date)}</th>)}
          <th className={`${entete} text-right`}>Total</th>
          <th className={`${entete} text-right`}>Dont exercice antérieur</th>
        </tr></thead>
        <tbody>
          {[...lignes, { nom: 'Total général', t: total }].map(({ nom, t }, i) => (
            <tr key={`${nom}-${i}`} className={`border-b border-gray-100 ${i === lignes.length ? 'font-bold' : ''}`}>
              <td className={cellule}>{nom}</td>
              {GROUPES_ETAT.map((g) => <td key={g} className={`${cellule} text-right whitespace-nowrap`}>{fmtEuroCentime(t.groupes[g])}</td>)}
              <td className={`${cellule} text-right whitespace-nowrap`}>{fmtEuroCentime(t.total)}</td>
              <td className={`${cellule} text-right whitespace-nowrap`}>{fmtEuroCentime(t.dontExerciceAnterieur)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TotauxEtatCommissions({ etat, egales }: { etat: EtatCommissions; egales: boolean }) {
  const parCommercial = (cle: 'partMois' | 'partDate') => etat.commerciaux.map((c) => ({ nom: c.commercial, t: c[cle] }));
  if (egales) return <TableTotaux titre="Totaux" date={etat.date} lignes={parCommercial('partMois')} total={etat.totaux.partMois} />;
  return (
    <div className="space-y-4">
      <TableTotaux titre="Totaux selon la part du mois" date={etat.date} lignes={parCommercial('partMois')} total={etat.totaux.partMois} />
      <TableTotaux titre="Totaux selon la part à la date" date={etat.date} lignes={parCommercial('partDate')} total={etat.totaux.partDate} />
    </div>
  );
}

export function UnitesEtat({ etat }: { etat: EtatCommissions }) {
  const debut = etat.exercice?.debut ?? null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead><tr className="border-b border-gray-200">
          <th className={entete}>Commercial</th><th className={entete}>Montant dû</th><th className={entete}>Rattaché à</th>
          <th className={entete}>Dû au mois</th><th className={`${entete} text-right`}>Selon la part du mois</th><th className={`${entete} text-right`}>Selon la part à la date</th>
        </tr></thead>
        <tbody>
          {etat.unites.map((u: UniteEtat, i) => (
            <tr key={`${u.type}-${u.commercialId}-${u.mois ?? u.jour}-${u.regularisationId ?? ''}-${i}`} className="border-b border-gray-100">
              <td className={cellule}>{u.commercial}</td>
              <td className={cellule}>
                {LIBELLES_UNITE[u.type]}{u.annulee && ' (annulée, non comptée)'}
                {u.motif && <div className="text-xs text-gray-500">{u.motif}</div>}
                {u.type === 'REGULARISATION' && <div className="text-xs text-gray-500">{texteRegularisation(u.moisDu)}</div>}
                {u.type === 'CONTRAT' && <div className="text-xs text-gray-500">{etat.contrats.find((k) => k.contratId === u.contratId)?.libelle}</div>}
                {u.exerciceAnterieur && <Marque>Exercice antérieur</Marque>}
                {u.type === 'MOIS' && u.aChevalSurDebut && debut && <Marque>{texteAChevalSurDebut(debut)}</Marque>}
                {u.type === 'MOIS' && u.aChevalSurLaDate && <Marque>{TEXTE_MOIS_A_CHEVAL_DATE}</Marque>}
                {u.type === 'COMPLEMENT' && u.aChevalSurLaDate && <Marque>{TEXTE_COMPLEMENT_A_CHEVAL}</Marque>}
                {u.type === 'REGULARISATION' && u.aChevalSurLaDate && <Marque>{TEXTE_ORIGINE_A_CHEVAL_DATE}</Marque>}
              </td>
              <td className={cellule}>{rattachementUnite(u)}</td>
              <td className={cellule}>{libelleMois(u.moisDu)}<div className="text-xs text-gray-500">{statutUnite(u)}</div></td>
              <td className={`${cellule} text-right whitespace-nowrap ${u.annulee ? 'text-gray-400' : ''}`}>{fmtEuroCentime(u.montantMois)}</td>
              <td className={`${cellule} text-right whitespace-nowrap ${u.annulee ? 'text-gray-400' : ''}`}>{fmtEuroCentime(u.montantDate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NoteLigne({ l }: { l: LigneEtat }) {
  if (l.motifSansMontant === 'SANS_PLAN') return <div className="text-xs text-gray-500">{TEXTE_SANS_PLAN}</div>;
  if (l.motifSansMontant === 'APRES_FIN_CONTRAT') return <div className="text-xs text-gray-500">{TEXTE_APRES_FIN_CONTRAT}</div>;
  if (l.base < 0 && l.partMois === 0) return <div className="text-xs text-gray-500">{l.tardive ? TEXTE_PERTE_COMPLEMENT : TEXTE_PERTE}</div>;
  return null;
}

export function LignesEtat({ etat, fuseau }: { etat: EtatCommissions; fuseau: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead><tr className="border-b border-gray-200">
          <th className={entete}>Fait générateur</th><th className={entete}>Commercial</th><th className={entete}>Chantier</th>
          <th className={entete}>Mois de commission</th><th className={`${entete} text-right`}>Base</th>
          <th className={`${entete} text-right`} title={AIDE_PART_MOIS}>Part du mois</th>
          <th className={`${entete} text-right`} title={AIDE_PART_DATE}>Part à la date</th>
        </tr></thead>
        <tbody>
          {etat.lignes.map((l, i) => (
            <tr key={`${l.chantierId}-${l.mois}-${i}`} className="border-b border-gray-100">
              <td className={cellule}>
                {jourFrancais(l.jourFaitGenerateur)}
                <div className="text-xs text-gray-400">{LIBELLES_FAIT_GENERATEUR[l.faitGenerateur] ?? l.faitGenerateur}</div>
                {l.apresLaDate && <Marque>{TEXTE_APRES_LA_DATE}</Marque>}
                {l.avantDebutExercice && <Marque>{TEXTE_AVANT_EXERCICE}</Marque>}
              </td>
              <td className={cellule}>{l.commercial}</td>
              <td className={cellule}>
                <span className="font-semibold text-gray-800">{l.chantier}</span>
                <NoteLigne l={l} />
                {l.tardive && !(l.base < 0 && l.partMois === 0) && <div className="text-xs text-gray-500">{texteTardive(l.mois, l.moisDu)}</div>}
                {l.exerciceAnterieur && <Marque>Exercice antérieur</Marque>}
              </td>
              <td className={cellule}>{libelleMois(l.mois)}<div className="text-xs text-gray-500">{LIBELLES_STATUT_MOIS[l.statutMois]}</div></td>
              <td className={`${cellule} text-right whitespace-nowrap`}>
                {fmtEuroCentime(l.base)}
                <div className="text-xs text-gray-400">{LIBELLES_NATURE[l.nature]} · {texteBase(l, etat.lectureLe, fuseau)}</div>
              </td>
              <td className={`${cellule} text-right whitespace-nowrap`}>{montant(l.partMois)}</td>
              <td className={`${cellule} text-right whitespace-nowrap`}>{montant(l.partDate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PrimesEtat({ etat }: { etat: EtatCommissions }) {
  const m = etat.moisACheval;
  if (!etat.primes.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-600">{TEXTE_PRIMES_A_CHEVAL}</p>
      {m && (
        <p className="text-xs text-gray-600">
          Mois {libelleMois(m.mois)}, {bornesLisibles(m.premierJour, m.dernierJour)} : {m.joursEcoules} jours écoulés à la date sur {m.joursDuMois}.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead><tr className="border-b border-gray-200">
            <th className={entete}>Commercial</th><th className={entete}>Objectif de chiffre d’affaires</th><th className={entete}>Objectif de marge</th><th className={entete}>Prime de suivi</th>
          </tr></thead>
          <tbody>
            {etat.primes.map((p) => (
              <tr key={`${p.commercialId}-${p.mois}`} className="border-b border-gray-100">
                <td className={cellule}>{p.commercial}<div className="text-xs text-gray-500">{p.figees ? 'données figées par l’arrêté' : TEXTE_PRIMES_LUES}</div></td>
                <td className={cellule}>
                  Objectif {montant(p.objectifCa)}, prime {montant(p.primeObjectifCa)}
                  <div className="text-xs text-gray-500">Atteint à la date : {fmtEuroCentime(p.caALaDate)} ; sur le mois : {fmtEuroCentime(p.caDuMois)}</div>
                </td>
                <td className={cellule}>
                  {p.objectifMargeSansEffet ? <span className="text-gray-400">sans effet à la commande</span> : (
                    <>
                      Objectif {montant(p.objectifMarge)}, prime {montant(p.primeObjectifMarge)}
                      <div className="text-xs text-gray-500">Atteinte à la date : {fmtEuroCentime(p.margeALaDate)} ; sur le mois : {fmtEuroCentime(p.margeDuMois)}</div>
                    </>
                  )}
                </td>
                <td className={cellule}>{p.suiviMarque ? `marquée, ${montant(p.primeSuivi)}` : 'non marquée'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
