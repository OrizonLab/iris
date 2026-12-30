import { useState } from 'react';
import { EditeurBareme } from './EditeurBareme';
import { MOTIF_PRIX_DEVIS, TITRE_PRIX_DEVIS } from '../lib/catalogueDevis';
import { affichageSaisie } from '../lib/saisiesDecimales';
import { toDateFrancaise } from '../lib/formats';
import {
  AIDE_DATE_EFFET_VERSION, CHAMPS_MONTANTS_VERSION, TYPES_RECURRENTS, lendemain, type ChampMontantVersion, type ModeRecurrent, type Tranche, type VersionPlan,
} from '../lib/plansCommerciaux';
import { ReglagesRecurrentsVersion, type SaisieRecurrente } from './ReglagesRecurrentsVersion';

// Saisie d'une version de plan commercial (lot (i), I-1b) : date d'effet (au plus tôt le lendemain, Q-I-15, contrôlée par le
// serveur), barèmes standard et réduit, objectifs et primes mensuels. Sert à la création d'un plan (avec son nom), à sa
// copie et à une nouvelle version ; la saisie part de la version de référence quand il y en a une (cadrage I-1b, M3).
export type CorpsVersion = {
  dateEffet: string; baremeStandard: Tranche[]; baremeReduit: Tranche[];
  recurrentAbonnementMode: ModeRecurrent; recurrentAbonnementValeur: string | number | null;
  recurrentLocationMode: ModeRecurrent; recurrentLocationValeur: string | number | null;
  retractationAnnuleCommission: boolean;
} & Record<ChampMontantVersion, string | number>;

export function FormulaireVersionPlan({ titre, avecNom, nomInitial = '', reference, jour, mention, libelleBaremeReduit, envoyer, annuler }: {
  titre: string;
  avecNom: boolean;
  nomInitial?: string;
  reference: VersionPlan | null;
  jour: string;
  mention?: string;
  libelleBaremeReduit?: string;
  envoyer: (corps: CorpsVersion, nom: string) => Promise<string | null>;
  annuler: () => void;
}) {
  const [nom, setNom] = useState(nomInitial);
  const [dateEffet, setDateEffet] = useState(toDateFrancaise(lendemain(jour)));
  const [baremeStandard, setBaremeStandard] = useState<Tranche[]>(reference?.baremeStandard.map((t) => ({ ...t })) ?? []);
  const [baremeReduit, setBaremeReduit] = useState<Tranche[]>(reference?.baremeReduit.map((t) => ({ ...t })) ?? []);
  const [montants, setMontants] = useState<Record<ChampMontantVersion, string | number>>(() => Object.fromEntries(
    CHAMPS_MONTANTS_VERSION.map(([cle]) => [cle, reference ? reference[cle] : '']),
  ) as Record<ChampMontantVersion, string | number>);
  // Commissions sur contrats (sous-lot I-4a), reprises de la version de référence, sinon « Aucune ».
  const [recurrentes, setRecurrentes] = useState<SaisieRecurrente>(() => Object.fromEntries(TYPES_RECURRENTS.map(([type]) => [type, {
    mode: reference?.[`${type}Mode`] ?? 'AUCUNE', valeur: reference?.[`${type}Valeur`] ?? '',
  }])) as SaisieRecurrente);
  // Case de la rétractation (sous-lot I-4b-1), reprise de la version de référence, sinon décochée.
  const [retractation, setRetractation] = useState(reference?.retractationAnnuleCommission ?? false);
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);

  const soumettre = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnCours(true); setErreur('');
    const corps: CorpsVersion = {
      dateEffet,
      baremeStandard: baremeStandard.map((t) => ({ plafond: t.plafond === '' ? null : t.plafond, taux: t.taux })),
      baremeReduit: baremeReduit.map((t) => ({ plafond: t.plafond === '' ? null : t.plafond, taux: t.taux })),
      ...montants,
      recurrentAbonnementMode: recurrentes.recurrentAbonnement.mode,
      recurrentAbonnementValeur: recurrentes.recurrentAbonnement.mode === 'AUCUNE' ? null : recurrentes.recurrentAbonnement.valeur,
      recurrentLocationMode: recurrentes.recurrentLocation.mode,
      recurrentLocationValeur: recurrentes.recurrentLocation.mode === 'AUCUNE' ? null : recurrentes.recurrentLocation.valeur,
      retractationAnnuleCommission: retractation,
    };
    const refus = await envoyer(corps, nom);
    setEnCours(false);
    if (refus) setErreur(refus);
  };

  return (
    <form onSubmit={soumettre} className="space-y-4 p-4 border rounded-lg bg-white" aria-label={titre}>
      <h4 className="font-semibold text-primary-dark">{titre}</h4>
      {mention && <p role="note" className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded p-3">{mention}</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {avecNom && (
          <div className="form-group">
            <label className="form-label" htmlFor="plan-nom">Nom du plan</label>
            <input id="plan-nom" className="form-input" required maxLength={80} value={nom} onChange={(e) => setNom(e.target.value)} />
          </div>
        )}
        <div className="form-group">
          <label className="form-label" htmlFor="plan-date-effet">En vigueur à partir du (JJ-MM-AAAA)</label>
          <input id="plan-date-effet" className="form-input" required type="text" inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}"
            placeholder="JJ-MM-AAAA" value={dateEffet} onChange={(e) => setDateEffet(e.target.value)} />
          <p className="text-xs text-muted mt-1">{AIDE_DATE_EFFET_VERSION}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <EditeurBareme titre="Barème standard" tranches={baremeStandard} modifiable onChange={setBaremeStandard} />
        <EditeurBareme titre={libelleBaremeReduit || 'Barème réduit'} tranches={baremeReduit} modifiable accent onChange={setBaremeReduit} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {CHAMPS_MONTANTS_VERSION.map(([cle, libelle]) => (
          <div className="form-group" key={cle}>
            <label className="form-label" htmlFor={`plan-${cle}`}>{libelle} (€)</label>
            <input id={`plan-${cle}`} type="text" inputMode="decimal" pattern={MOTIF_PRIX_DEVIS} title={TITRE_PRIX_DEVIS} className="form-input"
              value={affichageSaisie(montants[cle])} onChange={(e) => setMontants({ ...montants, [cle]: e.target.value })} />
          </div>
        ))}
      </div>
      <ReglagesRecurrentsVersion saisie={recurrentes} onChange={setRecurrentes} retractation={retractation} onRetractation={setRetractation} />
      {erreur && <p role="alert" className="text-sm text-red-600">{erreur}</p>}
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={enCours}>Enregistrer</button>
        <button type="button" className="btn bg-white" onClick={annuler}>Annuler</button>
      </div>
    </form>
  );
}
