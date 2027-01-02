import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../api';
import { useCurrentUser } from '../roles';
import { gereLesFactures } from '../lib/droits';
import { DialogueMotif } from '../components/DialogueMotif';
import { FormulaireContratRecurrent } from '../components/FormulaireContratRecurrent';
import { FormulaireLocation } from '../components/FormulaireLocation';
import { LIBELLE_LOCATION_MATERIEL, libelleLocationMateriel } from '../lib/locationMateriel';
import { AIDE_FACTURES_FINANCEUR, LIBELLE_FACTURES_FINANCEUR, lignesFicheLocation, MENTION_LOYERS_LOCATION, pieceFinanceurLisible } from '../lib/financeurs';
import { LignesContratRecurrent } from '../components/LignesContratRecurrent';
import { HistoriqueContratRecurrent } from '../components/HistoriqueContratRecurrent';
import { RattachementMaintenance } from '../components/RattachementMaintenance';
import { EcheancierContrat } from '../components/EcheancierContrat';
import { AugmentationContrat } from '../components/AugmentationContrat';
import { ChangerCommercialContrat } from '../components/CommercialContrat';
import { RemplacementContrat } from '../components/RemplacementContrat';
import { TEXTE_COMMERCIAL_REMPLACEMENT } from '../lib/remplacementContrat';
import { avecCommercial, commercialLisible, LIBELLE_COMMERCIAL_CONTRAT, TEXTE_COMMERCIAL_FIGE, TEXTE_SIGNATURE_MOIS_ARRETE, texteCommissionComptee } from '../lib/commercialContrat';
import { AnnulerResiliation, AvertissementsResiliation, CorrigerDateEffet, NoterResiliation } from '../components/ResiliationContrat';
import { InformationReconduction } from '../components/InformationReconduction';
import { ConfirmationResiliation } from '../components/ConfirmationResiliation';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { annulationProposee, correctionNotee, correctionProposee, LIBELLE_BOUTON_CORRECTION, notationResiliation } from '../lib/resiliationContrat';
import {
  augmentationLisible, contratActif, contratRemisable, jourDe, LIBELLE_AUGMENTATION, LIBELLE_REMISE, libelleEngagement, libellePeriodicite, libelleReconduction, libelleRemiseContrat,
  LIBELLE_DUREE_RECONDUCTION, LIBELLE_PREAVIS, LIBELLE_REGIME, libelleDureeReconduction, libellePreavis, libelleRegime,
  LIBELLES_STATUT, LIBELLES_TERME, LIBELLES_TYPE, lignesResiliation, resiliationNotee, type ContratRecurrent, type Echeancier, type EntreeJournalContrat,
} from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Fiche d'un contrat récurrent (lot (k), écran K-1a-3) : options en français, lignes de prix, échéancier de
// facturation prévisionnel (K-1a-4, calculé par le serveur), contrat de maintenance rattaché, historique. Sur un contrat actif : modifier les options, clôturer, annuler, rattacher ou
// détacher un contrat de maintenance, ajouter ou clôturer une ligne, chacun avec un motif. Les règles (clôture
// refusée tant qu'il reste à facturer ou qu'un contrat de maintenance vivant est rattaché, etc.) restent celles
// du serveur : l'écran affiche son refus. Après chaque écriture, la fiche, l'échéancier et l'historique sont relus
// (seule la fiche porte les lignes). Facture d'une échéance (K-1b-3) : « Préparer la facture » dans l'échéancier, pour un
// compte qui gère aussi les factures (gereLesFactures, miroir de la garde du serveur) ; fiche et échéancier relus après une
// création ou un refus. Augmentation annuelle d'un abonnement (K-4a) : affichée avec les options, modifiable sur un
// abonnement actif par sa propre action, avec un motif (AugmentationContrat). Résiliation notée (K-3a-2a) : affichée en lecture
// sous les options ; les options et le taux d'augmentation ne se modifient plus tant qu'elle l'est (refus du serveur), d'où les
// actions masquées. Depuis K-3b-1 : « Noter une résiliation » sur un contrat actif sans résiliation, « Annuler la résiliation »
// jusqu'au jour de sa date d'effet (jour de la société rendu par l'échéancier ; inconnu : proposé, le serveur juge), avertissements
// du serveur affichés jusqu'à leur fermeture, et « Notée le … par … » lu dans l'historique. Un seul formulaire ouvert à la fois.
// Information avant reconduction (K-3b-2, L215-1) : section propre, relue avec la fiche (InformationReconduction).
// Correction motivée de la date d'effet (K-3a-4) : « Corriger la date d’effet » quand « Annuler » ne l'est plus (date notée
// passée) ; « Date d’effet corrigée le … par … (motif : …) » lu dans l'historique ; avertissements titrés pour la correction.
// Location financée (K-6b) : financeur, dossier, date de fin et loyer indicatif ; ni lignes, ni échéancier (non demandé au
// serveur, qui le refuse), ni résiliation, ni augmentation, ni reconduction, ni maintenance rattachée ; modification
// (FormulaireLocation), clôture et annulation motivées. Depuis K-6d-2 : site de livraison et factures au financeur liées.
// ---------------------------------------------------------------------------
export default function ContratRecurrentDetail() {
  const { id = '' } = useParams();
  const peutFacturer = gereLesFactures(useCurrentUser()?.role);
  const [contrat, setContrat] = useState<ContratRecurrent | null>(null);
  const [journal, setJournal] = useState<EntreeJournalContrat[]>([]);
  const [erreurJournal, setErreurJournal] = useState('');
  const [echeancier, setEcheancier] = useState<Echeancier | null>(null);
  const [erreurEcheancier, setErreurEcheancier] = useState('');
  const [aujourdhui, setAujourdhui] = useState<string | undefined>(undefined);
  const [erreur, setErreur] = useState('');
  const [chargement, setChargement] = useState(true);
  const [edition, setEdition] = useState(false);
  const [editionAugmentation, setEditionAugmentation] = useState(false);
  const [editionCommercial, setEditionCommercial] = useState(false);
  const [formulaireResiliation, setFormulaireResiliation] = useState<'NOTER' | 'ANNULER' | 'CORRIGER' | null>(null);
  const [avertissements, setAvertissements] = useState<string[]>([]);
  const [titreAvertissements, setTitreAvertissements] = useState<string | undefined>(undefined);
  // Relecture de l'information avant reconduction (K-3b-2) à chaque relecture de la fiche.
  const [version, setVersion] = useState(0);
  const fuseau = useCompanyTimezone();
  const [dialogue, setDialogue] = useState<'TERMINE' | 'ANNULE' | null>(null);

  const charger = useCallback(async () => {
    try {
      const [reponseFiche, reponseJournal] = await Promise.all([
        apiFetch(`/contrats-recurrents/${encodeURIComponent(id)}`),
        apiFetch(`/contrats-recurrents/${encodeURIComponent(id)}/journal-saisies`),
      ]);
      const fiche = await reponseFiche.json().catch(() => null);
      if (!reponseFiche.ok) throw new Error(fiche?.error || 'Lecture du contrat récurrent impossible.');
      const entrees = await reponseJournal.json().catch(() => null);
      setContrat(fiche as ContratRecurrent);
      setJournal(reponseJournal.ok ? entrees as EntreeJournalContrat[] : []);
      setErreurJournal(reponseJournal.ok ? '' : (entrees?.error || 'Lecture de l’historique impossible.'));
      // Une location financée n'a pas d'échéancier (refus du serveur) : il n'est pas demandé.
      if ((fiche as ContratRecurrent).type === 'LOCATION') {
        setEcheancier(null);
        setErreurEcheancier('');
        setAujourdhui(undefined);
      } else {
        const reponseEcheancier = await apiFetch(`/contrats-recurrents/${encodeURIComponent(id)}/echeancier`);
        const calcul = await reponseEcheancier.json().catch(() => null);
        setEcheancier(reponseEcheancier.ok ? calcul as Echeancier : null);
        setErreurEcheancier(reponseEcheancier.ok ? '' : (calcul?.error || 'Calcul de l’échéancier impossible.'));
        setAujourdhui(typeof calcul?.aujourdhui === 'string' ? calcul.aujourdhui : undefined);
      }
      setVersion((v) => v + 1);
      setErreur('');
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Lecture du contrat récurrent impossible.');
    } finally {
      setChargement(false);
    }
  }, [id]);
  useEffect(() => { void charger(); }, [charger]);

  if (chargement) return <p className="text-gray-500">Chargement…</p>;
  if (!contrat) return <div className="space-y-3"><p role="alert" className="text-red-700">{erreur || 'Contrat récurrent introuvable.'}</p><Link to="/contrats-recurrents" className="underline">Retour aux contrats récurrents</Link></div>;

  const actif = contratActif(contrat);
  const location = contrat.type === 'LOCATION';
  const resilie = resiliationNotee(contrat);
  const formulaireOuvert = edition || editionAugmentation || editionCommercial || formulaireResiliation !== null;
  // Commercial du contrat (sous-lot I-4a) : jamais sur un contrat de maintenance ; changé tant que le mois de la signature n'est pas arrêté.
  const commercialPorte = avecCommercial(contrat);
  // Depuis I-4b-2b : pas sur un contrat qui désigne le contrat qu'il remplace (refus du serveur) ; la désignation se retire d'abord.
  // Ni sur un contrat compté à un arrêté, même après une correction de sa date de signature (refus du serveur ; T34 l'explique).
  const commercialModifiable = actif && commercialPorte && contrat.signatureMoisArrete !== true && !contrat.remplacement && !contrat.commissionCompteeMois;
  const notation = resilie ? notationResiliation(journal, fuseau) : null;
  const correction = resilie ? correctionNotee(journal, fuseau, contrat) : null;
  const ligneCommercial: [string, string][] = commercialPorte ? [[LIBELLE_COMMERCIAL_CONTRAT, commercialLisible(contrat.commercial)]] : [];
  const options: [string, string][] = location ? [...lignesFicheLocation(contrat), ...ligneCommercial] : [
    ['Client', contrat.client.raisonSociale], ['Type', LIBELLES_TYPE[contrat.type]], ['Statut', LIBELLES_STATUT[contrat.statut]],
    ['Date de début', jourDe(contrat.dateDebut)], ['Date de signature', jourDe(contrat.dateSignature) || '—'],
    ['Périodicité de facturation', libellePeriodicite(contrat.periodiciteFacturationMois)], ['Terme', LIBELLES_TERME[contrat.terme]],
    ['Engagement', libelleEngagement(contrat)], ['Reconduction tacite', libelleReconduction(contrat)],
    // Options du cycle de vie (lot K-3a-1) : « Non renseigné » sur un contrat créé avant le lot.
    [LIBELLE_DUREE_RECONDUCTION, libelleDureeReconduction(contrat)], [LIBELLE_PREAVIS, libellePreavis(contrat)], [LIBELLE_REGIME, libelleRegime(contrat)],
    // Remise pour paiement d'avance : abonnement seulement (« — » s'il n'est pas à échoir et trimestriel, semestriel ou annuel).
    ...(contrat.type === 'ABONNEMENT' ? [[LIBELLE_REMISE, libelleRemiseContrat(contrat)] as [string, string]] : []),
    // Augmentation annuelle (K-4a) : abonnement seulement ; 0 : aucune augmentation.
    ...(contrat.type === 'ABONNEMENT' ? [[LIBELLE_AUGMENTATION, augmentationLisible(contrat.tauxAugmentation)] as [string, string]] : []),
    // Location de matériel en propre (K-6c) : abonnement seulement.
    ...(contrat.type === 'ABONNEMENT' ? [[LIBELLE_LOCATION_MATERIEL, libelleLocationMateriel(contrat)] as [string, string]] : []),
    ...ligneCommercial,
  ];
  const contexte = { type: contrat.type, terme: contrat.terme, periodiciteFacturationMois: contrat.periodiciteFacturationMois, tauxRemise: contrat.tauxRemise };

  return <div className="space-y-6 min-w-0">
    <div className="space-y-1">
      <Link to="/contrats-recurrents" className="text-sm underline">Contrats récurrents</Link>
      <h1 className="text-2xl font-bold text-gray-900 break-words">{contrat.libelle}</h1>
    </div>
    {erreur && <p role="alert" className="text-red-700">{erreur}</p>}
    <AvertissementsResiliation avertissements={avertissements} titre={titreAvertissements} onFermer={() => setAvertissements([])} />
    <section className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 m-0">{options.map(([terme, valeur]) => (
        <div key={terme} className="min-w-0"><dt className="text-sm text-gray-500">{terme}</dt><dd className="m-0 break-words">{valeur}</dd></div>))}</dl>
      {resilie && <div aria-labelledby="titre-resiliation" className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2">
        <h2 id="titre-resiliation" className="text-base font-semibold text-amber-900 m-0">Résiliation notée</h2>
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 m-0">{lignesResiliation(contrat).map(([terme, valeur]) => (
          <div key={terme} className="min-w-0"><dt className="text-sm text-gray-600">{terme}</dt><dd className="m-0 break-words">{valeur}</dd></div>))}</dl>
        {notation && <p className="text-sm text-gray-600 m-0">{notation}</p>}
        {correction && <p className="text-sm text-gray-600 m-0 break-words">{correction}</p>}
      </div>}
      {commercialPorte && contrat.statut !== 'ANNULE' && contrat.signatureMoisArrete === true && contrat.commercial && !contrat.commissionCompteeMois
        && <p className="text-sm text-amber-800 m-0">{TEXTE_SIGNATURE_MOIS_ARRETE}</p>}
      {commercialPorte && contrat.commissionCompteeMois && <p className="text-sm text-gray-600 m-0">{texteCommissionComptee(contrat.commissionCompteeMois)}</p>}
      {actif && commercialPorte && contrat.signatureMoisArrete === true && <p className="text-sm text-gray-600 m-0">{TEXTE_COMMERCIAL_FIGE}</p>}
      {actif && commercialPorte && contrat.signatureMoisArrete !== true && contrat.remplacement && <p className="text-sm text-gray-600 m-0">{TEXTE_COMMERCIAL_REMPLACEMENT}</p>}
      {commercialPorte && !formulaireOuvert && <RemplacementContrat contrat={contrat} onModifie={() => void charger()} />}
      {location && <p className="text-sm text-gray-600 m-0">{MENTION_LOYERS_LOCATION}</p>}
      {/* Lot K-6d-2 (R-1055-1, point 5) : pièces au financeur liées, que le compte voit, sous un libellé distinct du loyer indicatif. */}
      {location && <div aria-labelledby="titre-factures-financeur" className="space-y-1">
        <h2 id="titre-factures-financeur" className="text-base font-semibold m-0">{LIBELLE_FACTURES_FINANCEUR}</h2>
        <p className="text-sm text-gray-600 m-0">{AIDE_FACTURES_FINANCEUR}</p>
        {contrat.facturesFinanceur && contrat.facturesFinanceur.length > 0
          ? <ul className="list-disc pl-5 text-sm m-0">{contrat.facturesFinanceur.map((piece) => <li key={piece.id}>{pieceFinanceurLisible(piece)}</li>)}</ul>
          : <p className="text-sm m-0">Aucune facture au financeur liée.</p>}
      </div>}
      {actif && !formulaireOuvert && location && <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary" onClick={() => setEdition(true)}>Modifier</button>
        {commercialModifiable && <button type="button" className="btn btn-secondary" onClick={() => setEditionCommercial(true)}>Changer le commercial</button>}
        <button type="button" className="btn btn-secondary" onClick={() => setDialogue('TERMINE')}>Clôturer le contrat</button>
        <button type="button" className="btn btn-secondary" onClick={() => setDialogue('ANNULE')}>Annuler le contrat</button>
      </div>}
      {actif && !formulaireOuvert && !location && <div className="flex flex-wrap gap-2">
        {!resilie && <button type="button" className="btn btn-secondary" onClick={() => setEdition(true)}>Modifier</button>}
        {contrat.type === 'ABONNEMENT' && !resilie
          && <button type="button" className="btn btn-secondary" onClick={() => setEditionAugmentation(true)}>Modifier l’augmentation annuelle</button>}
        {commercialModifiable && <button type="button" className="btn btn-secondary" onClick={() => setEditionCommercial(true)}>Changer le commercial</button>}
        {!resilie && <button type="button" className="btn btn-secondary" onClick={() => { setAvertissements([]); setTitreAvertissements(undefined); setFormulaireResiliation('NOTER'); }}>Noter une résiliation</button>}
        {annulationProposee(contrat, aujourdhui)
          && <button type="button" className="btn btn-secondary" onClick={() => setFormulaireResiliation('ANNULER')}>Annuler la résiliation</button>}
        {correctionProposee(contrat, aujourdhui)
          && <button type="button" className="btn btn-secondary" onClick={() => { setAvertissements([]); setFormulaireResiliation('CORRIGER'); }}>{LIBELLE_BOUTON_CORRECTION}</button>}
        <button type="button" className="btn btn-secondary" onClick={() => setDialogue('TERMINE')}>Clôturer le contrat</button>
        <button type="button" className="btn btn-secondary" onClick={() => setDialogue('ANNULE')}>Annuler le contrat</button>
      </div>}
    </section>
    {actif && formulaireResiliation === 'NOTER' && !resilie && <NoterResiliation contrat={contrat} echeancier={echeancier} aujourdhui={aujourdhui}
      onFermer={() => setFormulaireResiliation(null)} onFait={(liste) => { setFormulaireResiliation(null); setAvertissements(liste); void charger(); }} />}
    {actif && formulaireResiliation === 'CORRIGER' && resilie && <CorrigerDateEffet contrat={contrat} aujourdhui={aujourdhui}
      onFermer={() => setFormulaireResiliation(null)}
      onFait={(liste) => { setFormulaireResiliation(null); setTitreAvertissements('Date d’effet corrigée. Points à vérifier :'); setAvertissements(liste); void charger(); }} />}
    {actif && formulaireResiliation === 'ANNULER' && resilie && <AnnulerResiliation contrat={contrat}
      onFermer={() => setFormulaireResiliation(null)} onFait={() => { setFormulaireResiliation(null); setAvertissements([]); void charger(); }} />}
    {actif && editionAugmentation && <AugmentationContrat contrat={contrat} onFermer={() => setEditionAugmentation(false)}
      onFait={() => { setEditionAugmentation(false); void charger(); }} />}
    {commercialModifiable && editionCommercial && <ChangerCommercialContrat contrat={contrat} onFermer={() => setEditionCommercial(false)}
      onFait={() => { setEditionCommercial(false); void charger(); }} />}
    {edition && location && <FormulaireLocation contrat={contrat} onAnnuler={() => setEdition(false)} onFait={() => { setEdition(false); void charger(); }} />}
    {edition && !location && <FormulaireContratRecurrent contrat={contrat} onAnnuler={() => setEdition(false)} onFait={() => { setEdition(false); void charger(); }} />}
    {!location && <>
      {contrat.signalSignesPdf && <p role="note" className="text-sm text-amber-800 m-0">{contrat.signalSignesPdf}</p>}
      <LignesContratRecurrent contratId={contrat.id} lignes={contrat.lignes ?? []} modifiable={actif} onModifie={() => void charger()}
        texteCorrigeable={contrat.statut === 'ACTIF' || contrat.statut === 'TERMINE'} aujourdhui={aujourdhui} contratAnnule={contrat.statut === 'ANNULE'} contexte={contexte} />
      <EcheancierContrat echeancier={echeancier} erreur={erreurEcheancier} contratAnnule={contrat.statut === 'ANNULE'} remisable={contratRemisable(contrat)}
        contratId={contrat.id} peutFacturer={peutFacturer} contratActif={actif} onModifie={() => void charger()} />
      <InformationReconduction contratId={contrat.id} actif={actif} version={version} />
      <ConfirmationResiliation contratId={contrat.id} statutContrat={contrat.statut} version={version} />
      <RattachementMaintenance contrat={contrat} onModifie={() => void charger()} />
    </>}
    {erreurJournal ? <p role="alert" className="text-red-700">{erreurJournal}</p> : <HistoriqueContratRecurrent entrees={journal} />}
    {dialogue && <DialogueMotif
      titre={dialogue === 'TERMINE' ? 'Clôturer le contrat récurrent' : 'Annuler le contrat récurrent'}
      aide={location
        ? (dialogue === 'TERMINE' ? 'Le contrat passera « Terminé » et ne se modifiera plus. Une location financée ne se clôture qu’avec son site de livraison.' : 'Le contrat passera « Annulé » et ne se modifiera plus ; son numéro de dossier pourra resservir pour une autre location du même financeur.')
        : dialogue === 'TERMINE' && resilie && contrat.resiliationJusquAuTerme === true
        ? 'Le contrat passera « Terminé » et ne se modifiera plus. La date d’effet de la résiliation doit être atteinte, la facture de l’engagement restant doit être émise (sauf s’il n’y a rien à facturer jusqu’au terme), et aucune facture ne doit couvrir un jour après le terme de l’engagement. Ses lignes encore ouvertes prendront pour date de fin le terme (la veille de leur début pour une ligne qui commence après) ; une ligne déjà clôturée garde sa date. Un contrat de maintenance actif ou suspendu rattaché doit d’abord être détaché ou clôturé.'
        : dialogue === 'TERMINE' && resilie
        ? 'Le contrat passera « Terminé » et ne se modifiera plus. La date d’effet de la résiliation doit être atteinte, et aucune facture ne doit couvrir un jour après elle. Ses lignes encore ouvertes prendront pour date de fin la date d’effet (la veille de leur début pour une ligne qui commence après) ; une ligne déjà clôturée garde sa date. Un contrat de maintenance actif ou suspendu rattaché doit d’abord être détaché ou clôturé.'
        : dialogue === 'TERMINE'
        ? 'Le contrat passera « Terminé » et ne se modifiera plus. Il ne doit plus rien rester à facturer : toutes ses lignes doivent avoir une date de fin, et son dernier jour facturé doit être atteint. Un contrat de maintenance actif ou suspendu rattaché doit d’abord être détaché ou clôturé.'
        : 'Le contrat passera « Annulé » et ne se modifiera plus. Un contrat de maintenance actif ou suspendu rattaché doit d’abord être détaché ou clôturé.'}
      libelleConfirmer={dialogue === 'TERMINE' ? 'Clôturer le contrat' : 'Annuler le contrat'}
      libelleEnvoi="Enregistrement…" libelleFermer="Fermer" echecParDefaut="Changement de statut impossible."
      envoyer={(motif) => apiFetch(`/contrats-recurrents/${encodeURIComponent(contrat.id)}/statut`, { method: 'PATCH', body: JSON.stringify({ statut: dialogue, motif }) })}
      onClose={() => setDialogue(null)} onFait={() => { setDialogue(null); void charger(); }} />}
  </div>;
}
