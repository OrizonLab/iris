import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { SaisieLigneContrat } from './SaisieLigneContrat';
import { MOTIF_ENTIER_POSITIF, MOTIF_TAUX_REMISE, TITRE_ENTIER_POSITIF, TITRE_TAUX_REMISE } from '../lib/saisiesDecimales';
import { valeurSaisie } from '../lib/mainOeuvre';
import {
  LIBELLE_AUGMENTATION, LIBELLE_DUREE_RECONDUCTION, LIBELLE_PREAVIS, LIBELLE_REMISE, LIBELLES_PERIODICITE, LIBELLES_TERME, MOTIF_PREAVIS,
  RAPPEL_CLAUSE_AUGMENTATION, TITRE_PREAVIS, TITRE_TAUX_AUGMENTATION, tauxRemiseSociete, type LigneSaisie, type RemisesSociete,
} from '../lib/contratsRecurrents';
import {
  abonnementRemisable, contexteLignesAbonnement, ligneAbonnementModifiee, nouvelleLigneAbonnement, prixPeriodeEnvoyeDevis, type SaisieAbonnementDevis,
} from '../lib/abonnementDevis';

type MiseAJour = (maj: (s: SaisieAbonnementDevis) => SaisieAbonnementDevis) => void;

// ---------------------------------------------------------------------------
// Bloc « Abonnement » du formulaire d'un devis (lot K-5b ; serveur : lot K-5a-1). Mêmes champs et mêmes libellés que la
// création d'un contrat récurrent d'abonnement (FormulaireContratRecurrent), sans le client, le type, le libellé, la date de
// signature ni le régime du client (celui-ci se saisit à la conversion) ; une date de début facultative s'y ajoute.
// Aucun champ n'est prérempli, hors deux taux lus à l'ouverture du bloc (GET /api/devis/taux-abonnement, à qui écrit les
// devis) : la remise pour paiement d'avance de la périodicité, pour un abonnement à échoir trimestriel, semestriel ou annuel,
// re-proposée quand la périodicité ou le terme change, sauf saisie ; l'augmentation annuelle, sauf saisie. Un brouillon rouvert
// garde ses propres taux : seule une périodicité ou un terme changés re-proposent la remise de la société, et revenir à ceux
// du brouillon rend sa remise. Le bloc est démonté quand la case « Ce devis porte un abonnement » est décochée.
// ---------------------------------------------------------------------------
export function AbonnementDevis({ saisie, onChange, edition }: { saisie: SaisieAbonnementDevis; onChange: MiseAJour; edition: boolean }) {
  const [initiale] = useState(saisie);
  const [taux, setTaux] = useState<RemisesSociete | null>(null);
  const [erreurTaux, setErreurTaux] = useState('');
  // Vrai dès que l'utilisateur a saisi la remise ou l'augmentation : l'arrivée tardive des taux ne l'écrase pas.
  const remiseSaisie = useRef(false);
  const augmentationSaisie = useRef(false);
  const remisable = abonnementRemisable(saisie);
  const contexte = contexteLignesAbonnement(saisie);

  const champ = <K extends keyof SaisieAbonnementDevis>(cle: K, valeur: SaisieAbonnementDevis[K]) => onChange((s) => ({ ...s, [cle]: valeur }));
  // Remise proposée : celle du brouillon s'il revient à sa périodicité et à son terme, sinon le taux de la société pour un
  // abonnement remisable, vide ailleurs.
  const proposer = (s: SaisieAbonnementDevis, t: RemisesSociete | null): SaisieAbonnementDevis => {
    if (edition && s.periodiciteFacturationMois === initiale.periodiciteFacturationMois && s.terme === initiale.terme) return { ...s, tauxRemise: initiale.tauxRemise };
    return { ...s, tauxRemise: abonnementRemisable(s) ? valeurSaisie(tauxRemiseSociete(t, s.periodiciteFacturationMois)) : '' };
  };
  const changerFacturation = (cle: 'periodiciteFacturationMois' | 'terme', valeur: string) => {
    remiseSaisie.current = false;
    onChange((s) => proposer({ ...s, [cle]: valeur }, taux));
  };

  // Lecture unique des taux à l'ouverture du bloc ; référence relue à chaque rendu (l'effet, lancé une fois, appelle la version
  // courante de `proposer`).
  const aLArrivee = useRef((_t: RemisesSociete) => {});
  aLArrivee.current = (t) => {
    if (!remiseSaisie.current) onChange((s) => proposer(s, t));
    if (!edition && !augmentationSaisie.current && typeof t.tauxAugmentationAbonnements === 'number') onChange((s) => ({ ...s, tauxAugmentation: valeurSaisie(t.tauxAugmentationAbonnements) }));
  };
  useEffect(() => {
    let actif = true;
    (async () => {
      try {
        const reponse = await apiFetch('/devis/taux-abonnement');
        const data = await reponse.json().catch(() => null);
        if (!actif) return;
        if (!reponse.ok) { setErreurTaux(data?.error || 'Lecture des taux de l’abonnement impossible.'); return; }
        setTaux(data as RemisesSociete);
        aLArrivee.current(data as RemisesSociete);
      } catch {
        if (actif) setErreurTaux('Lecture des taux de l’abonnement impossible.');
      }
    })();
    return () => { actif = false; };
  }, []);

  const changerLigne = (i: number, ligne: LigneSaisie) => onChange((s) => ({ ...s, lignes: s.lignes.map((l, j) => (j === i ? ligneAbonnementModifiee(l, ligne) : l)) }));
  const retirerLigne = (i: number) => onChange((s) => ({ ...s, lignes: s.lignes.filter((_, j) => j !== i) }));

  return <fieldset className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-3 min-w-0">
    <legend className="px-1 font-medium">Abonnement</legend>
    <p className="text-xs text-gray-600 m-0">Ses lignes et ses conditions sont imprimées et signées avec le devis, à part de ses prix uniques : elles n’entrent ni dans son total ni dans son acompte.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm text-gray-700">Périodicité de facturation
        <select required className="form-input mt-1" value={saisie.periodiciteFacturationMois} onChange={(e) => changerFacturation('periodiciteFacturationMois', e.target.value)}>
          <option value="">Choisir…</option>
          {Object.entries(LIBELLES_PERIODICITE).map(([mois, libelle]) => <option key={mois} value={mois}>{libelle}</option>)}
        </select>
      </label>
      <label className="text-sm text-gray-700">Terme
        <select required className="form-input mt-1" value={saisie.terme} onChange={(e) => changerFacturation('terme', e.target.value)}>
          <option value="">Choisir…</option>
          {Object.entries(LIBELLES_TERME).map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
        </select>
      </label>
      {remisable && <label className="text-sm text-gray-700">{LIBELLE_REMISE} (%)
        <input inputMode="decimal" pattern={MOTIF_TAUX_REMISE} title={TITRE_TAUX_REMISE} className="form-input mt-1" value={saisie.tauxRemise}
          onChange={(e) => { remiseSaisie.current = true; champ('tauxRemise', e.target.value); }} />
        <span className="block text-xs text-gray-500 mt-1">
          {erreurTaux ? `${erreurTaux} Saisissez la remise, ou laissez vide pour aucune remise.` : 'Proposée depuis les réglages de la société pour cette périodicité ; vide : aucune remise.'}
        </span>
      </label>}
      <label className="text-sm text-gray-700 sm:col-span-2">{LIBELLE_AUGMENTATION} (%)
        <input required inputMode="decimal" pattern={MOTIF_TAUX_REMISE} title={TITRE_TAUX_AUGMENTATION} className="form-input mt-1 sm:w-40" value={saisie.tauxAugmentation}
          onChange={(e) => { augmentationSaisie.current = true; champ('tauxAugmentation', e.target.value); }} />
        <span className="block text-xs text-gray-500 mt-1">
          {erreurTaux && !edition ? 'Le taux des paramètres n’a pas pu être lu : saisissez le taux, 0 pour aucune augmentation.' : 'Proposée depuis les paramètres de la société ; 0 : aucune augmentation.'}
        </span>
        <span className="block text-xs text-amber-800 mt-1">{RAPPEL_CLAUSE_AUGMENTATION}</span>
      </label>
      <label className="text-sm text-gray-700">Engagement
        <select required className="form-input mt-1" value={saisie.engagement} onChange={(e) => champ('engagement', e.target.value as SaisieAbonnementDevis['engagement'])}>
          <option value="">Choisir…</option>
          <option value="SANS">Sans engagement</option>
          <option value="AVEC">Avec engagement</option>
        </select>
      </label>
      {saisie.engagement === 'AVEC' && <>
        <label className="text-sm text-gray-700">Durée d’engagement (mois)
          <input required inputMode="numeric" pattern={MOTIF_ENTIER_POSITIF} title={TITRE_ENTIER_POSITIF} className="form-input mt-1" value={saisie.dureeEngagementMois} onChange={(e) => champ('dureeEngagementMois', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Reconduction tacite
          <select required className="form-input mt-1" value={saisie.reconductionTacite} onChange={(e) => champ('reconductionTacite', e.target.value as SaisieAbonnementDevis['reconductionTacite'])}>
            <option value="">Choisir…</option>
            <option value="OUI">Oui</option>
            <option value="NON">Non</option>
          </select>
        </label>
      </>}
      {saisie.engagement === 'AVEC' && saisie.reconductionTacite === 'OUI' && <label className="text-sm text-gray-700">{LIBELLE_DUREE_RECONDUCTION} (mois)
        <input required inputMode="numeric" pattern={MOTIF_ENTIER_POSITIF} title={TITRE_ENTIER_POSITIF} className="form-input mt-1" value={saisie.dureeReconductionMois} onChange={(e) => champ('dureeReconductionMois', e.target.value)} />
      </label>}
      <label className="text-sm text-gray-700">{LIBELLE_PREAVIS} (mois)
        <input required inputMode="numeric" pattern={MOTIF_PREAVIS} title={TITRE_PREAVIS} className="form-input mt-1" value={saisie.preavisMois} onChange={(e) => champ('preavisMois', e.target.value)} />
        <span className="block text-xs text-gray-500 mt-1">Un seul préavis pour le client et la société ; 0 : aucun préavis.</span>
      </label>
      <label className="text-sm text-gray-700">Date de début de l’abonnement (JJ-MM-AAAA, facultative)
        <input inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" className="form-input mt-1" value={saisie.dateDebutPrevue} onChange={(e) => champ('dateDebutPrevue', e.target.value)} />
        <span className="block text-xs text-gray-500 mt-1">Obligatoire pour un client particulier avant la signature ; elle ne peut pas précéder le jour de la signature.</span>
      </label>
    </div>
    <div className="space-y-2">
      {saisie.lignes.map((ligne, i) => (
        <SaisieLigneContrat key={i} ligne={ligne} contexte={contexte} sansDate prixPeriodeEnvoye={(l, c) => prixPeriodeEnvoyeDevis({ ...l, ligneId: ligne.ligneId }, c)}
          onChange={(l) => changerLigne(i, l)} onRetirer={saisie.lignes.length > 1 ? () => retirerLigne(i) : undefined} />
      ))}
      <button type="button" className="btn border" onClick={() => onChange((s) => ({ ...s, lignes: [...s.lignes, nouvelleLigneAbonnement()] }))}>Ajouter une ligne d’abonnement</button>
    </div>
  </fieldset>;
}
