import { useEffect, useState } from 'react';
import { Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { companyDateInputValue } from '../lib/dateFormatting';
import { avertissementEcheancePaiement, echeancePreremplie, type ReglagesPaiement } from '../lib/echeancePaiement';
import FactureTempsPasse from './FactureTempsPasse';
import RepereDejaFacturee from './RepereDejaFacturee';
import type { ApercuFactureTempsPasse } from '../lib/factureTempsPasse';
import { designationContrat, nouvelleLigne, type Client, type Ligne, type NatureLigne, type Origine, type Source } from '../lib/ecranFactures';
import { libelleCategorie } from '../lib/categoriesTva';
import { AIDE_UN_CAS_PAR_FACTURE, aZero } from '../lib/lignesEtTva';
import { useCasActifs } from './useCasActifs';

export function FacturesNouveauBrouillon({ creer, requeteClients, setOuvert, rechercheClient, chercherClient, clientSelection, setClientSelection, viderRattachements, rechercheEnCours, erreurRechercheClient, resultatsClients, clients, fuseauHoraire, reglagesPaiement, erreurListe, origine, setOrigine, interventionChoisie, setInterventionChoisie, rattachementChoisi, setRattachementChoisi, sources, origineChoisie, contrats, interventionTempsPasse, relectureTempsPasse, setApercuTempsPasse, setLignes, lignes, modifierLigne, supprimerLigne, apercuTempsPasse }: {
  creer: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
  requeteClients: React.RefObject<number>;
  setOuvert: React.Dispatch<React.SetStateAction<boolean>>;
  rechercheClient: string;
  chercherClient: (valeur: string) => void;
  clientSelection: string;
  setClientSelection: React.Dispatch<React.SetStateAction<string>>;
  viderRattachements: () => void;
  rechercheEnCours: boolean;
  erreurRechercheClient: string;
  resultatsClients: Client[] | null;
  clients: Client[];
  fuseauHoraire: string | null;
  reglagesPaiement: ReglagesPaiement | null;
  erreurListe: string;
  origine: Origine;
  setOrigine: React.Dispatch<React.SetStateAction<Origine>>;
  interventionChoisie: string;
  setInterventionChoisie: React.Dispatch<React.SetStateAction<string>>;
  rattachementChoisi: string;
  setRattachementChoisi: React.Dispatch<React.SetStateAction<string>>;
  sources: Source[];
  origineChoisie: string;
  contrats: Source[];
  interventionTempsPasse: string;
  relectureTempsPasse: number;
  setApercuTempsPasse: React.Dispatch<React.SetStateAction<ApercuFactureTempsPasse | null>>;
  setLignes: React.Dispatch<React.SetStateAction<Ligne[]>>;
  lignes: Ligne[];
  modifierLigne: <Champ extends keyof Ligne>(index: number, champ: Champ, valeur: Ligne[Champ]) => void;
  supprimerLigne: (index: number) => void;
  apercuTempsPasse: ApercuFactureTempsPasse | null;
}) {
  // Le rattachement choisi ici est figé à l'émission : chaque origine se désigne par ce qui la distingue
  // d'une homonyme du même client. Une intervention par sa référence, comme dans sa liste, sa fiche, son
  // compte rendu et la file du planning (les visites d'un même contrat portent toutes le même titre,
  // « Maintenance préventive — … ») ; une affaire par son numéro de devis, comme dans « Origine de la
  // facture » ; un contrat, sans numéro, par son site et sa date de début, comme dans sa liste.
  // Unité et cas de TVA à 0 % de chaque ligne (lot FE-2b-2 ; cadrage, § 2.2) : la liste du cas ne s'affiche que sur une ligne
  // à 0 % et s'il existe un cas actif ; une lecture impossible n'empêche pas de créer le brouillon sans cas (MB-10).
  const { cas: casActifs, erreur: erreurCas, actualiser: actualiserCas } = useCasActifs();
  // Dates de la facture (lot « paramètres de facturation », RC-17 et QN-4) : préremplies au jour de la société et à ce jour
  // plus le délai de paiement par défaut, une fois le fuseau et les réglages de paiement lus (désactivées d'ici là, et
  // après un échec de lecture : jamais de repli sur un délai inventé). L'échéance de paiement suit la date de la facture
  // tant que l'utilisateur ne l'a pas modifiée lui-même (choix par défaut, à confirmer).
  const pretes = Boolean(fuseauHoraire && reglagesPaiement);
  const [dateFacture, setDateFacture] = useState('');
  const [echeance, setEcheance] = useState('');
  const [echeanceModifiee, setEcheanceModifiee] = useState(false);
  useEffect(() => {
    if (!fuseauHoraire || !reglagesPaiement) return;
    const jour = companyDateInputValue(fuseauHoraire);
    setDateFacture((actuelle) => actuelle || jour);
    setEcheance((actuelle) => actuelle || echeancePreremplie(jour, reglagesPaiement.delaiPaiementJours));
  }, [fuseauHoraire, reglagesPaiement]);
  const changerDateFacture = (valeur: string) => {
    setDateFacture(valeur);
    if (!echeanceModifiee && reglagesPaiement) {
      const suivie = echeancePreremplie(valeur, reglagesPaiement.delaiPaiementJours);
      if (suivie) setEcheance(suivie);
    }
  };
  const avertissementEcheance = pretes ? avertissementEcheancePaiement(dateFacture, echeance, reglagesPaiement?.seuilEcheancePaiementJours) : null;
  const attente = erreurListe ? 'Actualisez la liste' : 'Chargement…';
  const sourceName = (source: Source) => {
    if (source.reference) return `${source.reference} — ${source.titre ?? ''}`;
    if (source.nom) return source.numeroDevis ? `${source.nom} — ${source.numeroDevis}` : source.nom;
    if (source.titre) return designationContrat({ titre: source.titre, site: source.site, dateDebut: source.dateDebut });
    return source.id;
  };

  return (
        <form className="rounded-xl border bg-white p-5 space-y-4" onSubmit={creer}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Nouveau brouillon</h2>
            <button type="button" className="btn btn-secondary" onClick={() => { requeteClients.current += 1; setOuvert(false); }}>Annuler</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="recherche-client-facture" className="block text-sm font-medium">Rechercher un client</label>
              <input id="recherche-client-facture" type="search" className="form-input w-full" value={rechercheClient} onChange={(e) => chercherClient(e.target.value)} placeholder="Nom commercial, raison sociale ou SIREN" aria-controls="clientId-facture" />
              <select id="clientId-facture" required name="clientId" aria-label="Client de la facture" className="form-input w-full" value={clientSelection} onChange={(e) => { setClientSelection(e.target.value); viderRattachements(); }} disabled={rechercheEnCours || Boolean(erreurRechercheClient)}>
                <option value="">Client…</option>
                {(resultatsClients ?? clients).map((client) => <option key={client.id} value={client.id}>{client.raisonSociale}</option>)}
              </select>
              {rechercheEnCours && <p role="status" className="text-sm">Recherche en cours…</p>}
              {erreurRechercheClient && <p role="alert" className="text-sm text-red-700">{erreurRechercheClient}</p>}
              {resultatsClients?.length === 200 && !rechercheEnCours && !erreurRechercheClient && <p role="status" aria-label="Limite des résultats clients" className="text-sm">200 clients maximum affichés ; veuillez affiner votre recherche.</p>}
              {resultatsClients?.length === 0 && !rechercheEnCours && !erreurRechercheClient && <p role="status" className="text-sm">Aucun client actif trouvé.</p>}
            </div>
            {/* Préremplies une fois le fuseau de la société et les réglages de paiement connus (désactivées d'ici là). */}
            <input required name="dateEmission" disabled={!pretes} value={dateFacture} onChange={(e) => changerDateFacture(e.target.value)} pattern="\d{2}-\d{2}-\d{4}" className="form-input" placeholder={pretes ? 'Émission (JJ-MM-AAAA)' : attente} aria-label="Date d’émission" />
            <div className="space-y-1">
              <input required name="dateEcheance" disabled={!pretes} value={echeance} onChange={(e) => { setEcheance(e.target.value); setEcheanceModifiee(true); }} pattern="\d{2}-\d{2}-\d{4}" className="form-input w-full" placeholder={pretes ? 'Échéance (JJ-MM-AAAA)' : attente} aria-label="Date d’échéance" />
              {avertissementEcheance && <p role="status" aria-label="Avertissement sur l’échéance de paiement" className="text-sm text-amber-700 m-0">{avertissementEcheance}</p>}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <select name="origine" className="form-input" value={origine} onChange={(e) => { setOrigine(e.target.value as Origine); viderRattachements(); }}>
              <option value="HORS_AFFAIRE">Hors affaire — exception motivée</option>
              <option value="CHANTIER">Chantier / affaire</option>
              <option value="INTERVENTION">Intervention SAV</option>
              <option value="CONTRAT">Contrat de maintenance</option>
            </select>
            {origine === 'HORS_AFFAIRE' ? (
              <input required name="motifHorsAffaire" minLength={3} className="form-input" placeholder="Motif obligatoire" />
            ) : (
              <select key={origine} required name={origine === 'CHANTIER' ? 'chantierId' : origine === 'INTERVENTION' ? 'interventionId' : 'contratMaintenanceId'} className="form-input"
                {...(origine === 'INTERVENTION'
                  ? { value: interventionChoisie, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setInterventionChoisie(e.target.value), 'aria-label': 'Intervention facturée' }
                  : { value: rattachementChoisi, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setRattachementChoisi(e.target.value) })}>
                <option value="">Rattachement…</option>
                {sources.map((source) => <option key={source.id} value={source.id}>{sourceName(source)}{source.auTempsPasse ? ' — au temps passé' : ''}</option>)}
              </select>
            )}
          </div>
          {origine !== 'HORS_AFFAIRE' && origine !== 'CONTRAT_RECURRENT' && origineChoisie && <RepereDejaFacturee origine={origine} id={origineChoisie} />}
          {/* K-1b Q7 A, sans réponse : avertissement sans blocage, la facture manuelle reste possible. */}
          {origine === 'CONTRAT' && contrats.some((contrat) => contrat.id === rattachementChoisi && contrat.contratRecurrentId) && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">Ce contrat est facturé par les échéances du contrat récurrent.</p>}

          {interventionTempsPasse ? (
            <FactureTempsPasse key={`${interventionTempsPasse}-${relectureTempsPasse}`} interventionId={interventionTempsPasse} onApercu={setApercuTempsPasse} />
          ) : (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-medium">Lignes de facture</h3>
                  <p className="text-sm text-gray-500">Ajoutez prestations et articles. Au moins une ligne est obligatoire.</p>
                </div>
                <button type="button" className="btn btn-secondary" onClick={() => setLignes((lignesActuelles) => [...lignesActuelles, nouvelleLigne()])}>
                  <Plus size={16} /> Ajouter une ligne
                </button>
              </div>
              {erreurCas && (
                <div className="flex flex-wrap items-center gap-3">
                  <p role="alert" className="text-sm text-red-700">{erreurCas}</p>
                  <button type="button" className="btn btn-secondary" onClick={actualiserCas}><RefreshCw size={16} /> Actualiser la liste des cas</button>
                </div>
              )}
              {casActifs.length > 0 && lignes.some((ligne) => aZero(ligne.tauxTva)) && <p className="text-sm text-gray-500">{AIDE_UN_CAS_PAR_FACTURE}</p>}
              {lignes.map((ligne, index) => (
                <div key={index} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-12">
                  <input required className="form-input sm:col-span-4" value={ligne.designation} onChange={(e) => modifierLigne(index, 'designation', e.target.value)} placeholder="Désignation" aria-label={`Désignation ligne ${index + 1}`} />
                  <select className="form-input sm:col-span-2" value={ligne.nature} onChange={(e) => modifierLigne(index, 'nature', e.target.value as NatureLigne)} aria-label={`Nature ligne ${index + 1}`}>
                    <option value="PRESTATION">Prestation</option>
                    <option value="ARTICLE">Article</option>
                  </select>
                  <input required inputMode="decimal" className="form-input sm:col-span-1" value={ligne.quantite} onChange={(e) => modifierLigne(index, 'quantite', e.target.value)} placeholder="Qté" aria-label={`Quantité ligne ${index + 1}`} />
                  <input required inputMode="decimal" className="form-input sm:col-span-2" value={ligne.prixUnitaireHt} onChange={(e) => modifierLigne(index, 'prixUnitaireHt', e.target.value)} placeholder="PU HT" aria-label={`Prix unitaire HT ligne ${index + 1}`} />
                  <input required inputMode="decimal" className="form-input sm:col-span-1" value={ligne.tauxTva} onChange={(e) => modifierLigne(index, 'tauxTva', e.target.value)} placeholder="TVA %" aria-label={`TVA ligne ${index + 1}`} />
                  <button type="button" className="btn btn-secondary sm:col-span-2" disabled={lignes.length === 1} onClick={() => supprimerLigne(index)} title={lignes.length === 1 ? 'Une facture doit conserver au moins une ligne' : 'Supprimer cette ligne'}>
                    <Trash2 size={16} /> Supprimer
                  </button>
                  <input maxLength={40} className="form-input sm:col-span-3" value={ligne.unite} onChange={(e) => modifierLigne(index, 'unite', e.target.value)} placeholder="Unité (facultative)" aria-label={`Unité ligne ${index + 1}`} aria-describedby="aide-unite-brouillon" />
                  {aZero(ligne.tauxTva) && casActifs.length > 0 && (
                    <select className="form-input sm:col-span-6" value={ligne.casTvaZeroId} onChange={(e) => modifierLigne(index, 'casTvaZeroId', e.target.value)} aria-label={`Cas de TVA à 0 % ligne ${index + 1}`}>
                      <option value="">— non renseigné —</option>
                      {casActifs.map((cas) => <option key={cas.id} value={cas.id}>{cas.libelle} — {libelleCategorie(cas.tvaCategorie)}</option>)}
                    </select>
                  )}
                </div>
              ))}
              <p id="aide-unite-brouillon" className="text-xs text-gray-500">L’unité est exigée, avec sa correspondance (« TVA à 0 % et unités »), pour un client « B2B France » une fois le contrôle de la facture électronique activé.</p>
            </section>
          )}
          <button className="btn btn-primary" type="submit" disabled={Boolean(interventionTempsPasse) && !apercuTempsPasse}><Send size={16} /> {interventionTempsPasse ? 'Créer le brouillon au temps passé' : 'Créer le brouillon'}</button>
        </form>
  );
}
