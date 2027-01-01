import { useEffect, useId, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { apiFetch } from '../api';
import {
  AIDE_CATEGORIE, AIDE_DATE_PRESTATION, categoriesOffertes, CHAMPS_DATES_EN_TETE, LIBELLES_CATEGORIE, OPTION_PROPOSITION, RAPPEL_A_CHOISIR,
  RAPPEL_ECART, RENVOI_MENTIONS_ECHEANCE, RENVOI_MENTIONS_ENGAGEMENT_RESTANT, champsEnTeteModifies, controleEnTete, estCategorie, etatCategorie, lectureEnTete, libelleProposition,
  naturesDesLignes, saisieDeLaPiece, type PieceEnTete, type SaisieEnTete,
} from '../lib/enTeteFacture';
import { LIBELLES_MENTIONS } from '../lib/factureEcheance';
import { ChoixLocationFinancee, LocationFinanceeLue } from './ChoixLocationFinancee';
import { AIDE_CATEGORIE_IMPOSEE } from '../lib/locationMateriel';

// Panneau « En-tête de la facture » d'une pièce (lot FE-2c-2 ; cadrage v2, § 2), sous la liste des factures, comme « Lignes et
// TVA » : toute pièce, brouillon ou non (MC-23, choix par défaut, à confirmer).
// - Brouillon de facture : catégorie d'opération (proposition d'après les lignes, choix, rappel d'écart, « à choisir »), référence
//   du bon de commande, période couverte et date de la prestation, envoyées par PATCH /api/factures/:id/brouillon (droits et
//   route inchangés), champs changés seuls ; brouillon d'échéance : catégorie et référence seulement, les dates restant dans
//   « Mentions de l’échéance » (MC-26). Contrôles des dates avant l'envoi, aux messages du serveur ; un refus de l'API s'affiche
//   tel quel, et un 404 ou un 409 relit la liste (pièce émise ou sortie du périmètre entre-temps).
// - Autre pièce : catégorie retenue à l'émission, référence, période et date, en lecture.
// - Depuis K-6d-2 : location financée liée d'une pièce hors affaire, au choix sur le brouillon (clé `locationFinanceeId` de la
//   même route, null pour retirer le lien), en lecture sinon ; rappel de l'adresse de livraison (`signalLivraison`).
export type PieceAvecEnTete = PieceEnTete & { id: string; type: string; statut: string; origine: string; lignes: { nature?: string | null }[]; signalLieuTravaux?: string | null; signalTypePays?: string | null; signalFactureElectronique?: string | null; signalSignesPdf?: string | null; signalLivraison?: string | null; categorieImposee?: string | null; engagementRestant?: boolean; locationFinanceeId?: string | null; client?: { id: string } };

export function BoutonEnTeteFacture({ libellePiece, ouvert, onBasculer }: { libellePiece: string; ouvert: boolean; onBasculer: () => void }) {
  return <button type="button" className="btn btn-secondary" aria-label={`En-tête de ${libellePiece}`} aria-expanded={ouvert} aria-controls="en-tete-facture" onClick={onBasculer}><FileText size={16} /> En-tête</button>;
}

export default function EnTeteFacture({ piece, titre, onFermer, onRelire }: {
  piece: PieceAvecEnTete; titre: string; onFermer: () => void; onRelire: () => void;
}) {
  const id = useId();
  const brouillon = piece.type === 'FACTURE' && piece.statut === 'BROUILLON';
  const echeance = piece.origine === 'CONTRAT_RECURRENT';
  const initiales = saisieDeLaPiece(piece);
  const cleInitiales = JSON.stringify(initiales);
  const [saisie, setSaisie] = useState<SaisieEnTete>(initiales);
  const envoiEnCours = useRef(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [enregistre, setEnregistre] = useState<string[] | null>(null);
  const horsAffaire = piece.origine === 'HORS_AFFAIRE';
  const locationInitiale = piece.locationFinanceeId ?? '';
  const [location, setLocation] = useState(locationInitiale);
  useEffect(() => { setLocation(locationInitiale); }, [locationInitiale]);

  // Pièce relue (enregistrement, « Actualiser », émission) : la saisie repart de ses valeurs.
  useEffect(() => {
    setSaisie(saisieDeLaPiece(piece));
    // cleInitiales résume les cinq valeurs de la pièce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleInitiales]);

  // Pièce émise pendant que le panneau est ouvert : le message d'un enregistrement précédent ne reste pas sur la lecture seule
  // (un refus reste affiché).
  useEffect(() => { if (!brouillon) setEnregistre(null); }, [brouillon]);

  const natures = naturesDesLignes(piece.lignes);
  const etat = etatCategorie(natures, saisie.categorieOperation || null);
  // Rappel du refus (lot RI-2/C) : d'après la catégorie enregistrée, que l'émission lira.
  const aChoisirEnregistre = etatCategorie(natures, piece.categorieOperation ?? null).aChoisir;
  const modifications: Record<string, unknown> = {
    ...champsEnTeteModifies(initiales, saisie, echeance),
    ...(horsAffaire && location !== locationInitiale ? { locationFinanceeId: location || null } : {}),
  };
  const rienAEnvoyer = Object.keys(modifications).length === 0;

  const enregistrer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (envoiEnCours.current || rienAEnvoyer) return;
    setErreur('');
    setEnregistre(null);
    const refus = controleEnTete(saisie, echeance);
    if (refus) return setErreur(refus);
    envoiEnCours.current = true;
    setEnvoi(true);
    try {
      const res = await apiFetch(`/factures/${encodeURIComponent(piece.id)}/brouillon`, { method: 'PATCH', body: JSON.stringify(modifications) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErreur(data?.error || 'Enregistrement de l’en-tête impossible.');
        if (res.status === 404 || res.status === 409) onRelire();
        return;
      }
      const avertissements = Array.isArray(data.avertissements) ? (data.avertissements as { message?: unknown }[]).map((a) => String(a?.message ?? '')).filter(Boolean) : [];
      setEnregistre(avertissements);
      onRelire();
    } catch (e) {
      setErreur(e instanceof Error && e.message ? e.message : 'Enregistrement de l’en-tête impossible.');
    } finally {
      envoiEnCours.current = false;
      setEnvoi(false);
    }
  };

  return (
    <section id="en-tete-facture" role="region" aria-label="En-tête de la facture" className="rounded-xl border bg-white p-5 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold m-0">{titre}</h2>
        <button type="button" className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
      {/* FE-2d-1 (QF-2 A) et lot QL-1 : lieu des travaux absent d'un brouillon d'un particulier, ou rappel hors affaire ; texte du serveur, non bloquant. */}
      {piece.statut === 'BROUILLON' && piece.signalLieuTravaux && <p className="text-sm text-amber-800">{piece.signalLieuTravaux}</p>}
      {piece.statut === 'BROUILLON' && piece.signalTypePays && <p className="text-sm text-amber-800">{piece.signalTypePays}</p>}
      {piece.statut === 'BROUILLON' && piece.signalFactureElectronique && <p className="text-sm text-amber-800">{piece.signalFactureElectronique}</p>}
      {/* Signes que le PDF ordinaire imprimera « ? » (R-1157-2) ; texte du serveur, non bloquant. */}
      {piece.statut === 'BROUILLON' && piece.signalSignesPdf && <p className="text-sm text-amber-800">{piece.signalSignesPdf}</p>}
      {piece.statut === 'BROUILLON' && piece.signalLivraison && <p className="text-sm text-amber-800">{piece.signalLivraison}</p>}
      {!brouillon && horsAffaire && piece.client && <LocationFinanceeLue clientId={piece.client.id} locationId={piece.locationFinanceeId} />}
      {!brouillon && (
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
          {lectureEnTete(piece).map((entree) => (
            <div key={entree.libelle} className="contents">
              <dt className="text-gray-500">{entree.libelle}</dt>
              <dd className="break-words">{entree.valeur}</dd>
            </div>
          ))}
        </dl>
      )}
      {brouillon && (
        <form onSubmit={enregistrer} className="space-y-4" noValidate>
          <fieldset className="space-y-2 min-w-0">
            <legend className="text-sm font-medium">Catégorie d’opération</legend>
            <p className="text-sm m-0">Proposition d’après les lignes : {libelleProposition(etat.proposition)}</p>
            <label htmlFor={`${id}-categorie`} className="sr-only">Catégorie d’opération</label>
            <select id={`${id}-categorie`} className="form-input w-full sm:w-auto" value={saisie.categorieOperation}
              onChange={(e) => setSaisie((actuelle) => ({ ...actuelle, categorieOperation: estCategorie(e.target.value) ? e.target.value : '' }))}>
              <option value="">{OPTION_PROPOSITION}</option>
              {categoriesOffertes(piece.categorieImposee).map((code) => <option key={code} value={code}>{LIBELLES_CATEGORIE[code]}</option>)}
            </select>
            {piece.categorieImposee && <p className="text-sm text-gray-600 m-0">{AIDE_CATEGORIE_IMPOSEE}</p>}
            {etat.ecart && <p className="text-sm text-amber-800 m-0">{RAPPEL_ECART}</p>}
            {aChoisirEnregistre && <p className="text-sm text-amber-800 m-0">{RAPPEL_A_CHOISIR}</p>}
            <p className="text-sm text-gray-600 m-0">{AIDE_CATEGORIE}</p>
          </fieldset>
          {horsAffaire && piece.client && <ChoixLocationFinancee clientId={piece.client.id} valeur={location} onChange={setLocation} />}
          <div className="space-y-1 min-w-0">
            <label htmlFor={`${id}-reference`} className="block text-sm font-medium">Référence du bon de commande</label>
            <input id={`${id}-reference`} className="form-input w-full" value={saisie.referenceAchat}
              onChange={(e) => setSaisie((actuelle) => ({ ...actuelle, referenceAchat: e.target.value }))} />
          </div>
          {echeance
            ? <p className="text-sm text-gray-600 m-0">{piece.engagementRestant ? RENVOI_MENTIONS_ENGAGEMENT_RESTANT : RENVOI_MENTIONS_ECHEANCE}</p>
            : (
              <div className="space-y-2">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {CHAMPS_DATES_EN_TETE.map((champ) => (
                    <div key={champ} className="space-y-1 min-w-0">
                      <label htmlFor={`${id}-${champ}`} className="block text-sm font-medium">{LIBELLES_MENTIONS[champ]}</label>
                      <input id={`${id}-${champ}`} inputMode="numeric" placeholder="JJ-MM-AAAA" className="form-input w-full" value={saisie[champ]}
                        aria-describedby={champ === 'datePrestation' ? `${id}-aide-date` : undefined}
                        onChange={(e) => setSaisie((actuelle) => ({ ...actuelle, [champ]: e.target.value }))} />
                    </div>
                  ))}
                </div>
                <p id={`${id}-aide-date`} className="text-sm text-gray-600 m-0">{AIDE_DATE_PRESTATION}</p>
              </div>
            )}
          <button type="submit" className="btn btn-primary" disabled={envoi || rienAEnvoyer}>Enregistrer l’en-tête</button>
        </form>
      )}
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      {enregistre && <div role="status" className="text-sm text-emerald-700 space-y-0.5">
        <p className="m-0">En-tête enregistré.</p>
        {enregistre.map((message) => <p key={message} className="m-0 text-amber-800">{message}</p>)}
      </div>}
    </section>
  );
}
