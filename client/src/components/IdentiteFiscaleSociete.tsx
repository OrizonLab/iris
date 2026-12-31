import { useId } from 'react';
import { Landmark } from 'lucide-react';
import {
  CATEGORIES_ENTREPRISE, MOYENS_PAIEMENT_ATTENDUS, NON_RENSEIGNE, OPTIONS_DEBITS, REGIMES_TVA, AIDE_REGIME_TVA, type SaisieIdentiteFiscale,
} from '../lib/identiteFiscale';

/**
 * Identité fiscale de la société (lot FE-1a), section de l'écran Société, enregistrée avec le reste de la fiche
 * (PUT /api/company, super administrateur seul). En lecture seule pour l'administration. Ces données sont attendues pour
 * la facturation électronique : aucune n'est exigée pour émettre une facture aujourd'hui (« Prêt à facturer » les signale
 * sans bloquer), sauf l'option pour les débits, à renseigner pour émettre une facture d'échéance d'un contrat récurrent
 * (K-1b-1 ; aide et texte de K-1b-3, choix C14, à confirmer). Avec « Oui », la facture d'échéance s'émet et copie le réglage ;
 * la mention de l'option s'écrit dans les mentions légales, et se retire avec « Non » (K-1b Q5, réponse C de Nelson du
 * 13-12-2026 ; lot CR-S1 ; texte de l'aide : recommandation RC-A de l'avis de l'expert-comptable sur #918). Aide
 * de sa date d'effet (QN-3, réponse « recommandée » de Nelson du 13-12-2026), qui ne dit que sa source. L'IBAN et le BIC ne sont montrés que s'ils ont été lus
 * (administration seule, côté serveur). Leur copie sur une facture émise (lot FE-2a-2, moyen « virement ») se lit avec la
 * facture : l'aide le dit (docs/MODELE-DROITS-COMPTES.md, bloc « Identité fiscale de la société »).
 */
// QN-3 (réponse « recommandée » de Nelson du 13-12-2026 ; lot CR-S1) : aide près du réglage, qui ne dit que sa source
// (BOI-TVA-BASE-20-50-10 § 50 ; texte de la question précisé par la recommandation RC-B de l'avis de l'expert-comptable sur
// #918, au plus près de la source : l'option vise les opérations réalisées à compter de cette date).
const AIDE_DATE_EFFET_DEBITS = 'L’option s’applique aux opérations réalisées à compter du premier jour du mois qui suit celui où elle a été exercée (BOI-TVA-BASE-20-50-10 § 50).';

export default function IdentiteFiscaleSociete({ valeurs, onChange, modifiable, coordonneesBancaires }: {
  valeurs: SaisieIdentiteFiscale;
  onChange: (valeurs: SaisieIdentiteFiscale) => void;
  modifiable: boolean;
  coordonneesBancaires: boolean;
}) {
  const id = useId();
  const maj = <K extends keyof SaisieIdentiteFiscale>(cle: K, valeur: SaisieIdentiteFiscale[K]) => onChange({ ...valeurs, [cle]: valeur });
  const texte = (cle: 'siren' | 'adresseReceptionStatuts' | 'adresseReceptionFactures' | 'iban' | 'bic', libelle: string, aide?: string, options: { inputMode?: 'numeric' } = {}) => (
    <div className="form-group min-w-0" key={cle}>
      <label className="form-label" htmlFor={`${id}-${cle}`}>{libelle}</label>
      <input
        id={`${id}-${cle}`}
        type="text"
        autoComplete="off"
        inputMode={options.inputMode}
        value={valeurs[cle]}
        disabled={!modifiable}
        aria-describedby={aide ? `${id}-${cle}-aide` : undefined}
        onChange={(e) => maj(cle, e.target.value)}
        className="form-input"
      />
      {aide && <p id={`${id}-${cle}-aide`} className="mt-1 text-xs text-gray-500">{aide}</p>}
    </div>
  );

  return (
    <section aria-labelledby={`${id}-titre`} className="space-y-3">
      <div>
        <h2 id={`${id}-titre`} className="font-semibold flex items-center gap-2 text-gray-800"><Landmark size={18} /> Identité fiscale</h2>
        <p className="text-sm text-gray-500 mt-1">
          Données attendues pour la facturation électronique. Iris n’en exige aucune pour émettre une facture, sauf
          l’option pour les débits pour une facture d’échéance d’un contrat récurrent ; « Prêt à facturer » signale celles qui manquent.
        </p>
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        {texte('siren', 'SIREN', '9 chiffres ; le SIRET doit commencer par le SIREN.', { inputMode: 'numeric' })}

        <div className="form-group min-w-0">
          <label className="form-label" htmlFor={`${id}-categorie`}>Catégorie d’entreprise</label>
          <select id={`${id}-categorie`} value={valeurs.categorieEntreprise} disabled={!modifiable} onChange={(e) => maj('categorieEntreprise', e.target.value)} className="form-input">
            <option value="">{NON_RENSEIGNE}</option>
            {CATEGORIES_ENTREPRISE.map((categorie) => <option key={categorie.valeur} value={categorie.valeur}>{categorie.libelle}</option>)}
          </select>
        </div>

        <div className="form-group min-w-0">
          <label className="form-label" htmlFor={`${id}-date`}>Date d’obligation d’émission électronique</label>
          <input
            id={`${id}-date`}
            type="text"
            inputMode="numeric"
            pattern="\d{2}-\d{2}-\d{4}"
            placeholder="JJ-MM-AAAA"
            autoComplete="off"
            value={valeurs.dateObligation}
            disabled={!modifiable}
            aria-describedby={`${id}-date-aide`}
            onChange={(e) => maj('dateObligation', e.target.value)}
            className="form-input"
          />
          <p id={`${id}-date-aide`} className="mt-1 text-xs text-gray-500">Au format JJ-MM-AAAA ; à saisir, elle n’est pas déduite de la catégorie.</p>
        </div>

        <div className="form-group min-w-0">
          <label className="form-label" htmlFor={`${id}-regime`}>Régime de TVA</label>
          <select id={`${id}-regime`} value={valeurs.regimeTva} disabled={!modifiable} aria-describedby={`${id}-regime-aide`} onChange={(e) => maj('regimeTva', e.target.value)} className="form-input">
            <option value="">{NON_RENSEIGNE}</option>
            {REGIMES_TVA.map((regime) => <option key={regime.valeur} value={regime.valeur}>{regime.libelle}</option>)}
          </select>
          <p id={`${id}-regime-aide`} className="mt-1 text-xs text-gray-500">{AIDE_REGIME_TVA}</p>
        </div>

        <div className="form-group min-w-0">
          <label className="form-label" htmlFor={`${id}-debits`}>Option pour les débits</label>
          <select id={`${id}-debits`} value={valeurs.optionDebits} disabled={!modifiable} aria-describedby={`${id}-debits-aide ${id}-debits-source`} onChange={(e) => maj('optionDebits', e.target.value as SaisieIdentiteFiscale['optionDebits'])} className="form-input">
            <option value="">{NON_RENSEIGNE}</option>
            {OPTIONS_DEBITS.map((option) => <option key={option.valeur} value={option.valeur}>{option.libelle}</option>)}
          </select>
          <p id={`${id}-debits-aide`} className="mt-1 text-xs text-gray-500">À renseigner pour émettre une facture d’échéance d’un contrat récurrent ; avec « Oui », écrivez dans les mentions légales la mention « Option pour le paiement de la taxe d’après les débits » ; avec « Non », retirez-la.</p>
          <p id={`${id}-debits-source`} className="mt-1 text-xs text-gray-500">{AIDE_DATE_EFFET_DEBITS}</p>
        </div>

        {texte('adresseReceptionStatuts', 'Adresse de réception des statuts (BT-34)')}
        {texte('adresseReceptionFactures', 'Adresse de réception des factures')}
        <p className="md:col-span-2 -mt-2 text-xs text-gray-500">
          Ces deux adresses sont des identifiants d’adressage de la facturation électronique, et non des adresses e-mail.
        </p>

        {coordonneesBancaires ? (
          <>
            {texte('iban', 'IBAN', 'Contrôlé par sa clé. Lu ici par l’administration seule. Copié sur chaque facture émise quand le moyen attendu est le virement, il se lit avec la facture.')}
            {texte('bic', 'BIC', '8 ou 11 caractères. Lu ici par l’administration seule. Copié sur chaque facture émise quand le moyen attendu est le virement, il se lit avec la facture.')}
          </>
        ) : (
          <p className="md:col-span-2 text-sm text-gray-500">L’IBAN et le BIC de la société sont réservés à l’administration ; ceux copiés sur une facture émise se lisent avec la facture.</p>
        )}

        <div className="form-group min-w-0">
          <label className="form-label" htmlFor={`${id}-moyen`}>Moyen de paiement attendu</label>
          <select id={`${id}-moyen`} value={valeurs.moyenPaiementAttendu} disabled={!modifiable} onChange={(e) => maj('moyenPaiementAttendu', e.target.value)} className="form-input">
            <option value="">{NON_RENSEIGNE}</option>
            {MOYENS_PAIEMENT_ATTENDUS.map((moyen) => <option key={moyen.valeur} value={moyen.valeur}>{moyen.libelle}</option>)}
          </select>
        </div>

        {/* Lot FE-2d-3b (FE-2 Q1 A) : réglage désactivé par défaut, journalisé ; libellé et aide : choix d'affichage par défaut, à confirmer.
            Lot FE-3c-2 : activé, le fichier est aussi soumis au validateur officiel (N-15, « Service dédié, refus si absent » ;
            panne : « Suspendre l'émission B2B », réponses de Nelson du 31-12-2026). Lot FE-3c-3 : signes que le Factur-X
            n'imprime pas (carte R-1149-1, « Refus à l'émission avec remplacement »). */}
        <div className="form-group min-w-0 md:col-span-2">
          <label className="flex items-start gap-2 text-sm" htmlFor={`${id}-controle`}>
            <input
              id={`${id}-controle`}
              type="checkbox"
              className="mt-1"
              checked={valeurs.controleFactureElectronique}
              disabled={!modifiable}
              aria-describedby={`${id}-controle-aide`}
              onChange={(e) => maj('controleFactureElectronique', e.target.checked)}
            />
            <span>Contrôler les données de la facture électronique avant le numéro</span>
          </label>
          <p id={`${id}-controle-aide`} className="mt-1 text-xs text-gray-500">Activé, l’émission d’une facture ou d’un avoir d’un client « B2B France » à laquelle manque une donnée signalée sur le brouillon, ou dont la TVA est incohérente (écart de plus de 0,01 € sur un taux, catégorie hors champ mêlée à une autre), est refusée avant le numéro (un avoir, seulement pour un manque qui lui est propre) ; désactivé, ces manques sont seulement signalés. Activé, une telle pièce portant un signe que le Factur-X n’imprime pas (⌀, ℃, ㎡, émoji) est aussi refusée, avec le remplacement proposé (Ø, °C, m²) ; un avoir, seulement pour un signe absent de sa facture. La pièce est ensuite soumise au validateur officiel de la facture électronique, qui doit la juger conforme avant le numéro ; s’il ne répond pas, elle reste en brouillon, à émettre de nouveau à son retour. Le signal du brouillon et « Prêt à facturer » ne l’interrogent pas. Certains refus restent actifs dans les deux cas, comme le numéro de TVA d’un client « B2B UE » ou la catégorie d’opération.</p>
        </div>
      </div>
    </section>
  );
}
