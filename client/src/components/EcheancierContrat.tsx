import { useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtMontantDocument } from '../lib/formats';
import { jourDe, periodeLisible, phrasesAugmentation, tvaLisible, type Echeancier } from '../lib/contratsRecurrents';
import { libelleStatutFacturation, peutPreparer, type FactureDeLaPeriode } from '../lib/factureEcheance';
import PreparationFactureEcheance from './PreparationFactureEcheance';
import PreparationFactureEngagementRestant from './PreparationFactureEngagementRestant';
import { LIBELLE_BOUTON_ENGAGEMENT_RESTANT, etatEngagementRestant, preparationEngagementRestantProposee } from '../lib/engagementRestant';
import AvoirResiliation from './AvoirResiliation';
import { LIBELLE_BOUTON_AVOIR_RESILIATION, aPartirDuLisible, mentionCreditee } from '../lib/avoirResiliation';

// ---------------------------------------------------------------------------
// Échéancier de facturation de la fiche d'un contrat récurrent (lot (k), sous-lot K-1a-4) : une ligne par période, avec sa
// date de facturation prévue, le montant HT de chaque ligne du contrat et le montant de l'échéance (total HT de la
// période). Le serveur calcule tout (server/src/domaines/contratsRecurrents/echeancier.ts) ; l'écran n'additionne rien.
// Correctif des montants (05-12-2026) : la période qui porte l'écart d'arrondi d'une année entière à prix annuel est
// signalée « régularisation de fin d'année » (mots de QK-01 A ; maintenance) ; pour un abonnement remisable, la base et
// la remise de chaque ligne de la période sont montrées, telles que les rend le serveur.
// Facture d'une échéance (K-1b-3, écrans de K-1b-1) : colonne « Facture », en dernière position (statut de facturation,
// numéro et lien vers Factures si la facture est dans le périmètre du lecteur, sinon le statut seul ; choix 2) ; montants
// d'une échéance qui a une facture, brouillon compris, recopiés de la facture par le serveur (« figé par la facture ») ;
// message de concordance V-1 au-dessus du tableau ; « Préparer la facture » ouvre l'aperçu sous le tableau, un seul à la
// fois. Choix d'affichage par défaut, à confirmer (cadrage K-1b-3, C1 à C6). Facture complémentaire (lot CR-S3, K-1b Q3 A ;
// choix C5) : la colonne « Facture » liste chaque facture de la période ; une période en partie facturée montre le statut
// de chaque ligne, « en partie figé par les factures », et « Préparer la facture complémentaire ».
// Trois sens du mot « échéance » dans le client (N3 du contrôle de cohérence de K-1b-3), à ne pas confondre :
// - l'échéance d'un contrat récurrent, ici : une période de l'échéancier, facturée par une facture d'échéance (« Montant de
//   l’échéance (HT) », « Facture de l’échéance du … au … ») ;
// - l'échéance de paiement d'une facture : « Échéance de paiement » sur les écrans de K-1b, « Date d’échéance » au
//   formulaire générique de Factures, « Échéance : » au PDF (choix 7) ;
// - l'échéance des visites d'un contrat de maintenance (GenerationVisites, « Anticipation (jours avant l’échéance) »).
// D'où « Échéancier de facturation » et « date de facturation prévue » pour la période et sa date.
// Augmentation annuelle d'un abonnement (K-4b) : phrases sous l'en-tête (taux, prochaine date d'effet, augmentation due déjà
// comprise) et alertes des lignes exclues cette année, telles que les rend le serveur ; lien vers la liste des augmentations.
// Avoir de la part après la date d'effet d'une résiliation (K-3a-2b) : pour chaque facture émise ou réglée listée au-delà de la
// date d'effet, le bouton « Créditer la part après la date d’effet » (comptes qui facturent) ouvre l'aperçu sous le tableau ;
// avant la date d'effet, la date à partir de laquelle il le sera. Une ligne figée créditée le mentionne. Un seul panneau à la
// fois (préparation d'une facture ou avoir).
// Engagement restant facturé jusqu'au terme (K-3a-3b, écran de #1016) : sous l'en-tête, le terme et l'état de la facture unique
// (statut, numéro et lien si elle est dans le périmètre du lecteur ; N6 et N8 du contrôle du cadrage) ; « Préparer la facture de
// l'engagement restant » (comptes qui facturent, contrat actif, aucune facture vivante ; N11) ouvre l'aperçu sous le tableau,
// toujours un seul panneau à la fois. Avec ce choix, la part créditée par l'avoir est celle qui suit le terme (B3).
// ---------------------------------------------------------------------------
// Pièces d'une période facturée au-delà de la date d'effet : numéro, ou « brouillon » pour un brouillon (sans numéro) ; une pièce
// hors du périmètre du lecteur n'est pas nommée.
const piecesLisibles = (factures: FactureDeLaPeriode[]) => {
  const noms = factures.map((f) => f.numero ?? (f.id && f.statut === 'BROUILLON' ? 'brouillon' : null)).filter(Boolean);
  return noms.length ? ` (${noms.join(', ')})` : '';
};

export function EcheancierContrat({ echeancier, erreur, contratAnnule, remisable = false, contratId, peutFacturer = false, contratActif = false, onModifie }: {
  echeancier: Echeancier | null; erreur: string; contratAnnule: boolean; remisable?: boolean;
  // Facture d'une échéance : identifiant du contrat, droit du compte (gereLesFactures ; le serveur reste juge) et relecture
  // de la fiche et de l'échéancier après une création ou un refus. `contratActif` : statut ACTIF (facture de l'engagement restant).
  contratId: string; peutFacturer?: boolean; contratActif?: boolean; onModifie: () => void;
}) {
  const [periodeOuverte, setPeriodeOuverte] = useState<{ debut: string; fin: string } | null>(null);
  const [avoirOuvert, setAvoirOuvert] = useState<{ id: string; numero: string | null } | null>(null);
  const [engagementOuvert, setEngagementOuvert] = useState(false);
  const engagementRestant = echeancier?.engagementRestant ?? null;
  const terme = engagementRestant?.terme ?? null;
  const [messageAvoir, setMessageAvoir] = useState('');
  // Le panneau de préparation suit la section, hors d'elle : le tableau de l'échéancier reste le seul de la section.
  return <><section className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0" aria-labelledby="titre-echeancier">
    <h2 id="titre-echeancier" className="text-lg font-semibold m-0">Échéancier de facturation (prévisionnel)</h2>
    {erreur ? <p role="alert" className="text-red-700 m-0">{erreur}</p> : !echeancier ? null : <>
      <div className="text-sm text-gray-600 space-y-1">
        <p className="m-0">Montants hors taxes. Ceux d’une ligne sans facture sont calculés depuis les options et les lignes du contrat ; ceux d’une ligne qui a une facture non annulée, brouillon compris (sauf un brouillon abandonné), sont figés par elle.</p>
        {echeancier.finFacturation && <p className="m-0">Facturation jusqu’au {jourDe(echeancier.finFacturation)} inclus : {echeancier.finResiliation && echeancier.finResiliation === echeancier.finFacturation ? 'date d’effet de la résiliation notée' : 'fin de l’engagement, sans reconduction tacite'}.</p>}
        {echeancier.finEngagement && !echeancier.finFacturation && <p className="m-0">Engagement jusqu’au {jourDe(echeancier.finEngagement)} inclus, puis reconduction tacite.</p>}
        {engagementRestant && <div aria-label="Engagement restant" className="space-y-1 text-gray-700">
          <p className="m-0">{etatEngagementRestant(engagementRestant)}</p>
          {engagementRestant.facture?.id && <p className="m-0"><Link to="/factures" className="underline">Ouvrir Factures</Link></p>}
          {preparationEngagementRestantProposee(engagementRestant, peutFacturer, contratActif) && <p className="m-0">
            <button type="button" className="btn btn-secondary" aria-expanded={engagementOuvert} aria-controls="preparation-facture-engagement-restant"
              onClick={() => { setMessageAvoir(''); setPeriodeOuverte(null); setAvoirOuvert(null); setEngagementOuvert(!engagementOuvert); }}>{LIBELLE_BOUTON_ENGAGEMENT_RESTANT}</button>
          </p>}
        </div>}
        {echeancier.sansFinConnue && echeancier.calculeJusquAu && <p className="m-0">Une ligne court sans date de fin : l’échéancier est calculé jusqu’au {jourDe(echeancier.calculeJusquAu)}.</p>}
      </div>
      {echeancier.augmentation && <div aria-label="Augmentation annuelle" className="text-sm text-gray-700 space-y-1">
        {phrasesAugmentation(echeancier.augmentation).map((phrase) => <p key={phrase} className="m-0">{phrase}</p>)}
        {echeancier.augmentation.alertes.map((a) => <p key={a.ligneId} className="m-0 rounded-lg border border-amber-300 bg-amber-50 p-2 text-amber-900">
          Ligne « {a.designation} », augmentation du {jourDe(a.dateEffet)} : {a.message}</p>)}
        <p className="m-0"><Link to="/contrats-recurrents/augmentations" className="underline">Voir les augmentations à venir</Link></p>
      </div>}
      {(echeancier.periodesFactureesAuDelaResiliation ?? []).length > 0 && <div role="alert" aria-label="Périodes facturées au-delà de la résiliation" className="m-0 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 space-y-1">
        {echeancier.periodesFactureesAuDelaResiliation!.map((p) => <div key={p.periodeDebut} className="space-y-1">
          <p className="m-0">Période {periodeLisible(p.periodeDebut, p.fin)}{piecesLisibles(p.factures)} {p.message}</p>
          {p.factures.filter((f) => f.id && f.avoirResiliation).map((f) => <p key={f.id} className="m-0">
            {f.avoirResiliation!.possible
              ? peutFacturer && <button type="button" className="btn btn-secondary" aria-expanded={avoirOuvert?.id === f.id} aria-controls="avoir-resiliation"
                aria-label={`${LIBELLE_BOUTON_AVOIR_RESILIATION}${f.numero ? ` (facture ${f.numero})` : ''}`}
                onClick={() => { setMessageAvoir(''); setPeriodeOuverte(null); setEngagementOuvert(false); setAvoirOuvert(avoirOuvert?.id === f.id ? null : { id: f.id!, numero: f.numero }); }}>
                {LIBELLE_BOUTON_AVOIR_RESILIATION}{f.numero ? ` (${f.numero})` : ''}</button>
              : <span>{f.numero ? `Facture ${f.numero} : ` : ''}{aPartirDuLisible(f.avoirResiliation!.aPartirDu, terme)}</span>}
          </p>)}
        </div>)}
      </div>}
      {messageAvoir && <p role="status" className="m-0 text-sm text-emerald-700">{messageAvoir}</p>}
      {echeancier.ecartConcordance && <p role="alert" className="m-0 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">{echeancier.ecartConcordance}</p>}
      {echeancier.periodes.length === 0
        ? <p className="text-gray-600 m-0">{contratAnnule ? 'Contrat annulé : aucune facturation prévue.' : 'Aucune période à facturer.'}</p>
        : <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-500 border-b">
              <th className="py-2 pr-3">Période</th><th className="py-2 pr-3">Date de facturation prévue</th>
              <th className="py-2 pr-3">Détail par ligne (HT)</th><th className="py-2 pr-3 text-right">Montant de l’échéance (HT)</th>
              <th className="py-2">Facture</th>
            </tr></thead>
            <tbody>{echeancier.periodes.map((p) => {
              const ouverte = periodeOuverte?.debut === p.debut;
              const factures = p.factures ?? (p.facture ? [p.facture] : []);
              return <tr key={p.debut} className="border-b last:border-0 align-top">
                <td className="py-2 pr-3 whitespace-nowrap">{periodeLisible(p.debut, p.fin)}</td>
                <td className="py-2 pr-3 whitespace-nowrap">{jourDe(p.dateFacturationPrevue)}</td>
                <td className="py-2 pr-3"><ul className="m-0 p-0 list-none space-y-0.5">{p.lignes.map((l) => (
                  <li key={l.ligneId}>
                    {l.designation} : <span className="whitespace-nowrap">{fmtMontantDocument(l.montantHt)}</span>
                    <span className="text-gray-500"> (TVA {tvaLisible(l.tauxTva)}{l.debut !== p.debut || l.fin !== p.fin ? `, ${periodeLisible(l.debut, l.fin)}` : ''}{l.regularisation ? ', régularisation de fin d’année' : ''}{remisable ? `, base ${fmtMontantDocument(l.montantBaseHt)}, remise ${fmtMontantDocument(l.remiseHt)}` : ''}{p.montantsFigesEnPartie && l.statutFacturation ? `, ${libelleStatutFacturation(l.statutFacturation).toLowerCase()}` : ''}{l.creditee ? `, ${mentionCreditee(l.creditee)}` : ''})</span>
                  </li>))}</ul></td>
                <td className="py-2 pr-3 text-right whitespace-nowrap font-medium">{fmtMontantDocument(p.totalHt)}{p.montantsFiges && <span className="block text-xs font-normal text-gray-500">{factures.length > 1 ? 'figé par les factures' : 'figé par la facture'}</span>}{p.montantsFigesEnPartie && <span className="block text-xs font-normal text-gray-500">en partie figé par les factures</span>}</td>
                <td className="py-2 space-y-1">
                  {factures.length > 1 || p.montantsFigesEnPartie
                    ? <>
                      {factures.map((f, i) => <span key={f.id ?? `hors-perimetre-${i}`} className="block whitespace-nowrap">{libelleStatutFacturation(f.statut === 'BROUILLON' ? 'BROUILLON' : 'FACTUREE')}{f.numero ? ` ${f.numero}` : ''}</span>)}
                      {p.montantsFigesEnPartie && <span className="block whitespace-nowrap">{libelleStatutFacturation(p.statutFacturation)}</span>}
                    </>
                    : <span className="block whitespace-nowrap">{libelleStatutFacturation(p.statutFacturation)}{p.facture?.numero ? ` ${p.facture.numero}` : ''}</span>}
                  {factures.some((f) => f.id) && <Link to="/factures" className="block text-sm underline whitespace-nowrap">Ouvrir Factures</Link>}
                  {peutFacturer && peutPreparer(p.statutFacturation, contratAnnule) && <button type="button" className="btn btn-secondary whitespace-nowrap"
                    aria-expanded={ouverte} aria-controls="preparation-facture-echeance"
                    onClick={() => { setAvoirOuvert(null); setEngagementOuvert(false); setPeriodeOuverte(ouverte ? null : { debut: p.debut, fin: p.fin }); }}>{p.statutFacturation === 'COMPLEMENT_A_FACTURER' ? 'Préparer la facture complémentaire' : 'Préparer la facture'}</button>}
                </td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
    </>}
  </section>
  {periodeOuverte && echeancier && !erreur && <PreparationFactureEcheance key={periodeOuverte.debut} contratId={contratId} periode={periodeOuverte}
    onFermer={() => setPeriodeOuverte(null)} onModifie={onModifie} />}
  {engagementOuvert && engagementRestant && !erreur && <PreparationFactureEngagementRestant contratId={contratId}
    onFermer={() => setEngagementOuvert(false)} onModifie={onModifie} />}
  {avoirOuvert && echeancier && !erreur && <AvoirResiliation key={avoirOuvert.id} factureId={avoirOuvert.id} numeroFacture={avoirOuvert.numero}
    onFermer={() => setAvoirOuvert(null)} onFait={(message) => { setAvoirOuvert(null); setMessageAvoir(message); onModifie(); }} />}
  </>;
}
