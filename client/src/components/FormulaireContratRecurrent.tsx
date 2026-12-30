import { useEffect, useRef, useState } from 'react';
import { SelecteurCommercialContrat } from './CommercialContrat';
import { TEXTE_DATE_SIGNATURE_CORRIGEE } from '../lib/commercialContrat';
import { apiFetch } from '../api';
import { SelecteurClient } from './SelecteurClient';
import { SaisieLigneContrat } from './SaisieLigneContrat';
import { MOTIF_ENTIER_POSITIF, MOTIF_TAUX_REMISE, TITRE_ENTIER_POSITIF, TITRE_TAUX_REMISE } from '../lib/saisiesDecimales';
import { motifInterventionValide, MOTIF_INTERVENTION_MAX, MOTIF_INTERVENTION_MIN } from '../lib/motifIntervention';
import { valeurSaisie } from '../lib/mainOeuvre';
import { AIDE_LOCATION_MATERIEL, AIDE_LOCATION_MATERIEL_FIGEE, LIBELLE_LOCATION_MATERIEL } from '../lib/locationMateriel';
import {
  AIDE_REGIME_ASSOCIATION, AIDE_REGIME_PARTICULIER, AVERTISSEMENT_PREAVIS_NUL_CONSOMMATEUR, AVERTISSEMENT_RECONDUCTION_CONSOMMATEUR, preavisNulConsommateur, LIBELLE_DUREE_RECONDUCTION, LIBELLE_PREAVIS, LIBELLE_REGIME,
  MOTIF_PREAVIS, reconductionLongueConsommateur, regimePropose, TITRE_PREAVIS,
  contratRemisable, corpsCreation, corpsModification, LIBELLE_AUGMENTATION, LIBELLE_REMISE, RAPPEL_CLAUSE_AUGMENTATION, TITRE_TAUX_AUGMENTATION, LIBELLES_PERIODICITE, LIBELLES_TERME, LIBELLES_TYPE, ligneVide, optionsDe,
  optionsVides, tauxRemiseSociete, type ContexteLigne, type ContratRecurrent, type LigneSaisie, type OptionsSaisies, type RemisesSociete,
  type TypeContratRecurrent,
} from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Création d'un contrat récurrent, ou modification de ses options (lot (k), écran K-1a-3). À la création, aucun
// champ n'est prérempli (lecture retenue de « pas de valeurs par defaut ») : listes sur « Choisir… », dates et nombres vides ; les
// lignes de prix sont facultatives. En modification, les valeurs en place s'affichent ; le client, le type et la
// date de début sont figés et ne se saisissent pas ; seuls les champs changés sont envoyés, avec un motif et la
// version lue (un autre poste a pu modifier le contrat entre-temps). La reconduction tacite ne se propose qu'avec
// un engagement. Les bornes de l'engagement sont des paramètres de la société : l'écran ne les écrit pas, le
// serveur les rappelle dans son refus.
// Remise pour paiement d'avance (correctif des montants du 05-12-2026) : montrée pour un abonnement à échoir trimestriel,
// semestriel ou annuel, préremplie depuis les taux de la société (GET /api/contrats-recurrents/remises, ouverte à
// l'assistante technique) et re-proposée quand la périodicité, le terme ou le type changent ; en modification, revenir à
// la périodicité et au terme en place rend le taux en place. Elle est toujours envoyée à la création, et à la
// modification quand la périodicité ou le terme changent (le serveur l'exige alors) ; vide : aucune remise.
// Augmentation annuelle (lot K-4a ; réponse de Nelson du 21-12-2026, « Copié sur chaque contrat ») : à la création d'un
// abonnement seulement, préremplie depuis le taux des paramètres (même lecture que les remises), toujours envoyée, avec le
// rappel de la clause du contrat signé. Elle ne se modifie pas ici : la fiche a sa propre action, avec un motif.
// Options du cycle de vie (lot K-3a-1 ; réponses de Nelson du 22-12-2026) : préavis (mois entiers, 0 pour aucun) et régime du
// client toujours saisis, durée de chaque reconduction avec une reconduction tacite, sans valeur proposée. Le régime est
// imposé pour un particulier et proposé pour une association, d'après le type du client lu à son choix (GET /api/clients/:id) ;
// sans cette lecture, il reste libre et le serveur tranche. Au-delà de 12 mois de reconduction pour un consommateur, un
// avertissement s'affiche, sans refus.
// ---------------------------------------------------------------------------
export function FormulaireContratRecurrent({ contrat, onFait, onAnnuler }: {
  contrat?: ContratRecurrent; onFait: (contrat: ContratRecurrent) => void; onAnnuler: () => void;
}) {
  const modification = !!contrat;
  // Valeurs et version lues à l'ouverture de l'éditeur, figées : une relecture de la fiche pendant l'édition (ajout ou
  // clôture d'une ligne, rattachement) ne change ni la base des champs changés ni la version envoyée. Une modification
  // faite entre-temps par un autre poste est alors refusée par le serveur (409), au lieu d'être écrasée en silence.
  const [initiales] = useState<OptionsSaisies>(() => (contrat ? optionsDe(contrat) : optionsVides()));
  const [versionLue] = useState(contrat?.updatedAt);
  const [options, setOptions] = useState<OptionsSaisies>(initiales);
  const [clientId, setClientId] = useState('');
  const [type, setType] = useState<TypeContratRecurrent | ''>('');
  const [dateDebut, setDateDebut] = useState('');
  const [lignes, setLignes] = useState<LigneSaisie[]>([]);
  const [motif, setMotif] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [remises, setRemises] = useState<RemisesSociete | null>(null);
  const [erreurRemises, setErreurRemises] = useState('');
  const [typeClient, setTypeClient] = useState<string | null>(null);
  // Vrai dès que l'utilisateur a saisi la remise : l'arrivée tardive des taux de la société ne l'écrase pas.
  const remiseSaisie = useRef(false);
  const [tauxAugmentation, setTauxAugmentation] = useState('');
  // Commercial du contrat (sous-lot I-4a) : abonnement seulement ici (la location financée a son propre formulaire) ; vide : aucun.
  const [commercialId, setCommercialId] = useState('');
  // Date de signature dans un mois de commission arrêté : corrigée avec le motif de la modification (réponse de Nelson du 30-12-2026,
  // « Correction motivée, sans second compte ») ; l'avertissement dit ce que la correction change ou non.
  const signatureArretee = contrat?.signatureMoisArrete === true;
  // Même garde pour l'augmentation annuelle : une saisie n'est jamais écrasée par l'arrivée du taux des paramètres.
  const augmentationSaisie = useRef(false);
  const option = <K extends keyof OptionsSaisies>(cle: K, valeur: OptionsSaisies[K]) => setOptions((o) => ({ ...o, [cle]: valeur }));
  const typeContrat: TypeContratRecurrent | '' = contrat ? contrat.type : type;
  const remisable = contratRemisable({ type: typeContrat, terme: options.terme, periodiciteFacturationMois: options.periodiciteFacturationMois });
  const contexteLignes: ContexteLigne = { type: typeContrat, terme: options.terme, periodiciteFacturationMois: options.periodiciteFacturationMois, tauxRemise: options.tauxRemise };

  // Remise proposée pour des options et un type : le taux en place si l'on revient à la périodicité et au terme en place
  // (modification), sinon le taux de la société pour la périodicité d'un contrat remisable, vide ailleurs.
  const proposer = (o: OptionsSaisies, t: TypeContratRecurrent | '', taux: RemisesSociete | null): OptionsSaisies => {
    if (contrat && o.periodiciteFacturationMois === initiales.periodiciteFacturationMois && o.terme === initiales.terme) return { ...o, tauxRemise: initiales.tauxRemise };
    const remisableApres = contratRemisable({ type: t, terme: o.terme, periodiciteFacturationMois: o.periodiciteFacturationMois });
    return { ...o, tauxRemise: remisableApres ? valeurSaisie(tauxRemiseSociete(taux, o.periodiciteFacturationMois)) : '' };
  };
  const changerFacturation = (cle: 'periodiciteFacturationMois' | 'terme', valeur: string) => {
    remiseSaisie.current = false;
    setOptions((o) => proposer({ ...o, [cle]: valeur }, typeContrat, remises));
  };
  const changerType = (t: TypeContratRecurrent | '') => {
    setType(t);
    remiseSaisie.current = false;
    setOptions((o) => proposer(o, t, remises));
  };

  // À l'arrivée des taux de la société, à la création comme à la modification, une périodicité déjà choisie reçoit le taux, sauf
  // remise déjà saisie ; en modification, la périodicité et le terme en place gardent le taux en place (`proposer`). Sans cela, une
  // périodicité changée avant leur arrivée laisserait la remise vide, que l'aide dit pourtant proposée (audit des montants de
  // #790). Référence relue à chaque rendu : l'effet, lancé une fois, appelle la version courante.
  const aLArriveeDesRemises = useRef((_taux: RemisesSociete) => {});
  aLArriveeDesRemises.current = (taux) => { if (!remiseSaisie.current) setOptions((o) => proposer(o, typeContrat, taux)); };

  useEffect(() => {
    let actif = true;
    (async () => {
      try {
        const reponse = await apiFetch('/contrats-recurrents/remises');
        const data = await reponse.json().catch(() => null);
        if (!actif) return;
        if (!reponse.ok) { setErreurRemises(data?.error || 'Lecture des remises de la société impossible.'); return; }
        setRemises(data as RemisesSociete);
        aLArriveeDesRemises.current(data as RemisesSociete);
        const tauxSociete = (data as RemisesSociete).tauxAugmentationAbonnements;
        if (!augmentationSaisie.current && typeof tauxSociete === 'number') setTauxAugmentation(valeurSaisie(tauxSociete));
      } catch {
        if (actif) setErreurRemises('Lecture des remises de la société impossible.');
      }
    })();
    return () => { actif = false; };
  }, []); // lecture unique à l'ouverture du formulaire

  // Type du client du contrat (lot K-3a-1), relu à chaque choix du client à la création, une fois en modification. À la
  // création, le régime reprend la valeur proposée pour ce client ; en modification, la valeur en place est gardée.
  const clientDuContrat = contrat ? contrat.clientId : clientId;
  useEffect(() => {
    let actif = true;
    setTypeClient(null);
    if (!clientDuContrat) return () => { actif = false; };
    (async () => {
      try {
        const reponse = await apiFetch(`/clients/${encodeURIComponent(clientDuContrat)}`);
        const data = await reponse.json().catch(() => null);
        if (!actif || !reponse.ok) return;
        const lu = typeof data?.typeClient === 'string' ? data.typeClient as string : null;
        setTypeClient(lu);
        if (!modification) setOptions((o) => ({ ...o, regimeConsommateur: regimePropose(lu) }));
      } catch {
        // Type inconnu : le régime reste libre, le serveur l'impose ou le refuse.
      }
    })();
    return () => { actif = false; };
  }, [clientDuContrat, modification]);

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErreur('');
    let chemin = '/contrats-recurrents';
    let methode = 'POST';
    let corps: Record<string, unknown>;
    if (contrat) {
      corps = corpsModification(initiales, options, contrat.type);
      if (Object.keys(corps).length === 0) { setErreur('Aucune modification à enregistrer.'); return; }
      const motifValide = motifInterventionValide(motif);
      if (!motifValide) { setErreur(`Le motif doit compter de ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères, sans retour à la ligne ni caractère de contrôle.`); return; }
      corps = { ...corps, motif: motifValide, expectedUpdatedAt: versionLue };
      chemin = `/contrats-recurrents/${encodeURIComponent(contrat.id)}`;
      methode = 'PATCH';
    } else {
      corps = corpsCreation({ clientId, type, dateDebut, tauxAugmentation }, options, lignes);
      if (type === 'ABONNEMENT' && commercialId) corps = { ...corps, commercialId };
    }
    setEnvoi(true);
    try {
      const reponse = await apiFetch(chemin, { method: methode, body: JSON.stringify(corps) });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) { setErreur(data?.error || 'Enregistrement du contrat récurrent impossible.'); return; }
      onFait(data as ContratRecurrent);
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <form onSubmit={enregistrer} className="rounded-xl border border-blue-200 bg-blue-50 p-5 space-y-3 min-w-0">
      <h2 className="font-semibold">{modification ? 'Modifier le contrat récurrent' : 'Nouveau contrat récurrent'}</h2>
      {!modification && <>
        <SelecteurClient id="client-contrat-recurrent" name="clientId" label="Client du contrat" required valeur={clientId} onChange={(c) => setClientId(c?.id ?? '')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-gray-700">Type
            <select required className="form-input mt-1" value={type} onChange={(e) => changerType(e.target.value as TypeContratRecurrent | '')}>
              <option value="">Choisir…</option>
              {/* La location financée a son propre formulaire (FormulaireLocation, lot K-6b). */}
              {Object.entries(LIBELLES_TYPE).filter(([code]) => code !== 'LOCATION').map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
            </select>
          </label>
          <label className="text-sm text-gray-700">Date de début (JJ-MM-AAAA)
            <input required inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" className="form-input mt-1" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} />
          </label>
        </div>
      </>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-gray-700 sm:col-span-2">Libellé
          <input required minLength={3} maxLength={200} className="form-input mt-1" value={options.libelle} onChange={(e) => option('libelle', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Date de signature (facultative, JJ-MM-AAAA)
          <input inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" className="form-input mt-1" value={options.dateSignature} onChange={(e) => option('dateSignature', e.target.value)} />
          {signatureArretee && <span className="block text-xs text-amber-800 mt-1">{TEXTE_DATE_SIGNATURE_CORRIGEE}</span>}
        </label>
        <label className="text-sm text-gray-700">Périodicité de facturation
          <select required className="form-input mt-1" value={options.periodiciteFacturationMois} onChange={(e) => changerFacturation('periodiciteFacturationMois', e.target.value)}>
            <option value="">Choisir…</option>
            {Object.entries(LIBELLES_PERIODICITE).map(([mois, libelle]) => <option key={mois} value={mois}>{libelle}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700">Terme
          <select required className="form-input mt-1" value={options.terme} onChange={(e) => changerFacturation('terme', e.target.value)}>
            <option value="">Choisir…</option>
            {Object.entries(LIBELLES_TERME).map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
          </select>
        </label>
        {remisable && <label className="text-sm text-gray-700">{LIBELLE_REMISE} (%)
          <input inputMode="decimal" pattern={MOTIF_TAUX_REMISE} title={TITRE_TAUX_REMISE} className="form-input mt-1" value={options.tauxRemise}
            onChange={(e) => { remiseSaisie.current = true; option('tauxRemise', e.target.value); }} />
          <span className="block text-xs text-gray-500 mt-1">
            {erreurRemises ? `${erreurRemises} Saisissez la remise, ou laissez vide pour aucune remise.` : 'Proposée depuis les réglages de la société pour cette périodicité ; vide : aucune remise.'}
          </span>
        </label>}
        {!modification && type === 'ABONNEMENT' && <label className="text-sm text-gray-700 sm:col-span-2">{LIBELLE_AUGMENTATION} (%)
          <input required inputMode="decimal" pattern={MOTIF_TAUX_REMISE} title={TITRE_TAUX_AUGMENTATION} className="form-input mt-1 sm:w-40" value={tauxAugmentation}
            onChange={(e) => { augmentationSaisie.current = true; setTauxAugmentation(e.target.value); }} />
          <span className="block text-xs text-gray-500 mt-1">
            {erreurRemises
              ? 'Le taux des paramètres n’a pas pu être lu : saisissez le taux, 0 pour aucune augmentation.'
              : 'Proposée depuis les paramètres de la société ; 0 : aucune augmentation. Modifiable ensuite depuis la fiche du contrat, avec un motif.'}
          </span>
          <span className="block text-xs text-amber-800 mt-1">{RAPPEL_CLAUSE_AUGMENTATION}</span>
        </label>}
        {!modification && type === 'ABONNEMENT' && <SelecteurCommercialContrat valeur={commercialId} onChange={setCommercialId} />}
        <label className="text-sm text-gray-700">Engagement
          <select required className="form-input mt-1" value={options.engagement} onChange={(e) => option('engagement', e.target.value as OptionsSaisies['engagement'])}>
            <option value="">Choisir…</option>
            <option value="SANS">Sans engagement</option>
            <option value="AVEC">Avec engagement</option>
          </select>
        </label>
        {options.engagement === 'AVEC' && <>
          <label className="text-sm text-gray-700">Durée d’engagement (mois)
            <input required inputMode="numeric" pattern={MOTIF_ENTIER_POSITIF} title={TITRE_ENTIER_POSITIF} className="form-input mt-1" value={options.dureeEngagementMois} onChange={(e) => option('dureeEngagementMois', e.target.value)} />
          </label>
          <label className="text-sm text-gray-700">Reconduction tacite
            <select required className="form-input mt-1" value={options.reconductionTacite} onChange={(e) => option('reconductionTacite', e.target.value as OptionsSaisies['reconductionTacite'])}>
              <option value="">Choisir…</option>
              <option value="OUI">Oui</option>
              <option value="NON">Non</option>
            </select>
          </label>
        </>}
        {options.engagement === 'AVEC' && options.reconductionTacite === 'OUI' && <label className="text-sm text-gray-700">{LIBELLE_DUREE_RECONDUCTION} (mois)
          <input required inputMode="numeric" pattern={MOTIF_ENTIER_POSITIF} title={TITRE_ENTIER_POSITIF} className="form-input mt-1" value={options.dureeReconductionMois} onChange={(e) => option('dureeReconductionMois', e.target.value)} />
          {reconductionLongueConsommateur(options) && <span className="block text-xs text-amber-800 mt-1">{AVERTISSEMENT_RECONDUCTION_CONSOMMATEUR}</span>}
        </label>}
        <label className="text-sm text-gray-700">{LIBELLE_PREAVIS} (mois)
          <input required inputMode="numeric" pattern={MOTIF_PREAVIS} title={TITRE_PREAVIS} className="form-input mt-1" value={options.preavisMois} onChange={(e) => option('preavisMois', e.target.value)} />
          <span className="block text-xs text-gray-500 mt-1">Un seul préavis pour le client et la société ; 0 : aucun préavis.</span>
          {preavisNulConsommateur(options) && <span className="block text-xs text-amber-800 mt-1">{AVERTISSEMENT_PREAVIS_NUL_CONSOMMATEUR}</span>}
        </label>
        <label className="text-sm text-gray-700">{LIBELLE_REGIME}
          <select required disabled={typeClient === 'PARTICULIER' && options.regimeConsommateur === 'OUI'} className="form-input mt-1" value={options.regimeConsommateur}
            onChange={(e) => option('regimeConsommateur', e.target.value as OptionsSaisies['regimeConsommateur'])}>
            <option value="">Choisir…</option>
            <option value="OUI">Oui</option>
            <option value="NON" disabled={typeClient === 'PARTICULIER'}>Non</option>
          </select>
          {typeClient === 'PARTICULIER' && <span className="block text-xs text-gray-500 mt-1">{AIDE_REGIME_PARTICULIER}</span>}
          {typeClient === 'ASSOCIATION' && <span className="block text-xs text-gray-500 mt-1">{AIDE_REGIME_ASSOCIATION}</span>}
        </label>
        {/* Location de matériel en propre (lot K-6c) : abonnement seulement ; modifiable tant qu'aucune facture d'échéance n'existe. */}
        {(contrat ? contrat.type : type) === 'ABONNEMENT' && <label className="text-sm text-gray-700 sm:col-span-2 flex items-start gap-2">
          <input type="checkbox" name="locationMateriel" className="mt-1" checked={options.locationMateriel} onChange={(e) => option('locationMateriel', e.target.checked)} />
          <span>{LIBELLE_LOCATION_MATERIEL}
            <span className="block text-xs text-gray-500 mt-1">{AIDE_LOCATION_MATERIEL} {AIDE_LOCATION_MATERIEL_FIGEE}</span>
          </span>
        </label>}
      </div>
      {!modification && <div className="space-y-2">
        <h3 className="font-medium text-gray-800 m-0">Lignes de prix (facultatives)</h3>
        {lignes.map((ligne, i) => (
          <SaisieLigneContrat key={i} ligne={ligne} contexte={contexteLignes} onChange={(l) => setLignes((ls) => ls.map((x, j) => (j === i ? l : x)))} onRetirer={() => setLignes((ls) => ls.filter((_, j) => j !== i))} />
        ))}
        <button type="button" className="btn btn-secondary" onClick={() => setLignes((ls) => [...ls, ligneVide()])}>Ajouter une ligne de prix</button>
      </div>}
      {modification && <label className="text-sm text-gray-700 block">Motif (obligatoire)
        <input className="form-input mt-1" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder={`De ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères`} />
      </label>}
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Enregistrement…' : modification ? 'Enregistrer les modifications' : 'Créer le contrat'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={onAnnuler}>Fermer</button>
      </div>
    </form>
  );
}
