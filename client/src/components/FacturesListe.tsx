import { Link } from 'react-router-dom';
import { Ban, Download, FilePlus2, HandCoins, Mail, Receipt, Send } from 'lucide-react';
import { BoutonIdentiteEmission } from './IdentiteEmission';
import { BoutonLignesEtTva } from './LignesEtTva';
import { BoutonEnTeteFacture } from './EnTeteFacture';
import { BoutonTransmissionsFacture } from './TransmissionsFacture';
import { libelleOrigineFacture, libelleStatutPiece } from '../lib/libellesFacture';
import { situationReglement } from '../lib/reglements';
import { fmtEuroCentime } from '../lib/formats';
import { periodeCouverteLisible, periodeDuAu, titreMentions } from '../lib/factureEcheance';
import { formatDate, type Facture } from '../lib/ecranFactures';
import { ligneCategorieListe, naturesDesLignes } from '../lib/enTeteFacture';

const avoirsPartiels = (facture: Facture) => (facture.avoirs || []).filter((avoir) => !avoir.estAvoirAnnulation);
// Iris n'émet pas d'avoir à 0,00 € (réponse de Nelson du 10-11-2026) : une facture à 0,00 € ne reçoit ni avoir partiel ni annulation.
const factureANulle = (facture: Facture) => facture.type === 'FACTURE' && Number(facture.totalTtc) === 0;
// Facture d'échéance : un avoir partiel ne libère pas l'échéance, qui reste facturée (N7 de #822, RC-7 ; choix C11).
// Facture de l'engagement restant (K-3a-3b, B4) : rien n'est dit, elle n'a pas d'échéance.
const suiteEcheance = (facture: Facture) => (facture.origine === 'CONTRAT_RECURRENT' && !facture.engagementRestant ? ' ; l’échéance reste facturée' : '');
// Pièce numérotée : ni brouillon, ni brouillon abandonné (lot CR-S2 : sans numéro, ni PDF, ni règlement, ni envoi).
const estNumerotee = (facture: Facture) => facture.statut !== 'BROUILLON' && facture.statut !== 'ABANDONNEE';

export function FacturesListe({ factures, factureTraceId, fermerTrace, chargerTrace, emissionImpossible, derniereDateEmission, emettre, abandonner, factureMentionsId, setFactureMentionsId, chargement, ouvrirAvoirPartiel, administration, annuler, telechargerDocument, factureReglements, setFactureReglements, libellePiece, ouvrirEnvoi, factureIdentite, setFactureIdentite, factureLignesId, setFactureLignesId, factureEnTeteId, setFactureEnTeteId, factureTransmissionsId, setFactureTransmissionsId, erreurListe }: {
  factures: Facture[];
  factureTraceId: string | null;
  fermerTrace: () => void;
  chargerTrace: (id: string) => Promise<void>;
  emissionImpossible: (facture: Facture) => boolean;
  derniereDateEmission: string | null | undefined;
  emettre: (facture: Facture) => Promise<void>;
  // Abandon d'un brouillon de facture, de toute origine (lot CR-S2, étendu par le lot V1 de #352), pour les comptes de la
  // route ; null sinon.
  abandonner: ((facture: Facture) => void) | null;
  factureMentionsId: string | null;
  setFactureMentionsId: React.Dispatch<React.SetStateAction<string | null>>;
  chargement: boolean;
  ouvrirAvoirPartiel: (facture: Facture) => void;
  administration: boolean;
  annuler: (facture: Facture) => Promise<void>;
  telechargerDocument: (facture: Facture) => Promise<void>;
  factureReglements: Facture | null;
  setFactureReglements: React.Dispatch<React.SetStateAction<Facture | null>>;
  libellePiece: (facture: Facture) => string;
  ouvrirEnvoi: (facture: Facture) => void;
  factureIdentite: Facture | null;
  setFactureIdentite: React.Dispatch<React.SetStateAction<Facture | null>>;
  // Panneau « Lignes et TVA » (lot FE-2b-2) : toute pièce, brouillon ou non (MB-6).
  factureLignesId: string | null;
  setFactureLignesId: React.Dispatch<React.SetStateAction<string | null>>;
  // Panneau « En-tête de la facture » (lot FE-2c-2) : toute pièce, brouillon ou non (MC-23).
  factureEnTeteId: string | null;
  setFactureEnTeteId: React.Dispatch<React.SetStateAction<string | null>>;
  // Panneau « Transmissions » (lot K-2d) : pièce numérotée seulement.
  factureTransmissionsId: string | null;
  setFactureTransmissionsId: React.Dispatch<React.SetStateAction<string | null>>;
  erreurListe: string;
}) {
  return (
      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr><th className="p-3">Type / numéro</th><th className="p-3">Client</th><th className="p-3">Émission</th><th className="p-3">Origine</th><th className="p-3">Total TTC</th><th className="p-3">Reste dû</th><th className="p-3">Statut</th><th className="p-3">Actions</th></tr>
          </thead>
          <tbody>
            {factures.map((facture) => (
              <tr key={facture.id} className="border-t">
                <td className="p-3"><strong>{facture.type === 'AVOIR' ? 'Avoir' : 'Facture'}</strong><br />{facture.numero || (facture.statut === 'ABANDONNEE' ? 'Brouillon abandonné' : 'Brouillon')}{facture.factureOrigine?.numero && <span className="block text-xs text-gray-500">Origine : {facture.factureOrigine.numero}</span>}</td>
                <td className="p-3">{facture.client.raisonSociale}</td>
                <td className="p-3">{formatDate(facture.dateEmission)}</td>
                <td className="p-3">{facture.origine === 'HORS_AFFAIRE' ? `Hors affaire — ${facture.motifHorsAffaire || ''}` : libelleOrigineFacture(facture.origine)}{facture.tempsPasse && <span className="block text-xs text-gray-600">Au temps passé</span>}
                  {facture.origine === 'CONTRAT_RECURRENT' && facture.periodeDebut && facture.periodeFin && <span className="block text-xs text-gray-600">{periodeCouverteLisible(facture.periodeDebut, facture.periodeFin)}</span>}
                  {/* Catégorie que l'émission retiendra, visible avant « Émettre » (RF-1a de l'avis sur #876 ; MC-29, choix par défaut, à confirmer). */}
                  {facture.type === 'FACTURE' && facture.statut === 'BROUILLON' && <span className="block text-xs text-gray-600">{ligneCategorieListe(naturesDesLignes(facture.lignes), facture.categorieOperation, facture.categorieImposee ?? null)}</span>}
                  {/* Lieu des travaux d'un brouillon d'un particulier : absent (FE-2d-1, QF-2 A) ou rappel hors affaire (lot QL-1) ; texte du serveur, non bloquant. */}
                  {facture.statut === 'BROUILLON' && facture.signalLieuTravaux && <span className="block text-xs text-amber-800">{facture.signalLieuTravaux}</span>}
                  {facture.statut === 'BROUILLON' && facture.signalTypePays && <span className="block text-xs text-amber-800">{facture.signalTypePays}</span>}
                  {facture.statut === 'BROUILLON' && facture.signalFactureElectronique && <span className="block text-xs text-amber-800">{facture.signalFactureElectronique}</span>}
                  {/* Signes que le PDF ordinaire imprimera « ? » (R-1157-2) ; texte du serveur, non bloquant. */}
                  {facture.statut === 'BROUILLON' && facture.signalSignesPdf && <span className="block text-xs text-amber-800">{facture.signalSignesPdf}</span>}
                  {/* Adresse de livraison d'une facture au financeur (lot K-6d-1, affichée par K-6d-2) ; texte du serveur, repris à l'émission. */}
                  {facture.statut === 'BROUILLON' && facture.signalLivraison && <span className="block text-xs text-amber-800">{facture.signalLivraison}</span>}</td>
                <td className="p-3">{fmtEuroCentime(facture.totalTtc)}</td>
                <td className="p-3">{facture.resteDu === null || facture.resteDu === undefined ? '—' : fmtEuroCentime(facture.resteDu)}</td>
                <td className="p-3">{libelleStatutPiece(facture.type, facture.statut)}{situationReglement(facture, fmtEuroCentime) && <span className="block text-xs text-gray-600">{situationReglement(facture, fmtEuroCentime)}</span>}</td>
                <td className="p-3"><div className="flex flex-wrap gap-2">
                  <button className="btn btn-secondary" aria-expanded={factureTraceId === facture.id} aria-controls="origine-facture" onClick={() => factureTraceId === facture.id ? fermerTrace() : void chargerTrace(facture.id)}>Voir l’origine</button>
                  {facture.type === 'FACTURE' && facture.statut === 'BROUILLON' && (emissionImpossible(facture)
                    ? <span className="text-sm text-amber-700"><button className="btn btn-secondary" disabled><Send size={16} /> Émission impossible</button> Date antérieure à la dernière facture numérotée du {formatDate(derniereDateEmission!)} : abandonnez le brouillon, puis recréez la facture.</span>
                    : <button className="btn btn-secondary" onClick={() => void emettre(facture)}><Send size={16} /> Émettre</button>)}
                  {facture.type === 'FACTURE' && facture.statut === 'BROUILLON' && facture.origine === 'CONTRAT_RECURRENT' && <button className="btn btn-secondary" aria-expanded={factureMentionsId === facture.id} aria-controls="mentions-echeance" onClick={() => setFactureMentionsId(factureMentionsId === facture.id ? null : facture.id)}>{titreMentions(facture.engagementRestant)}</button>}
                  {abandonner && facture.type === 'FACTURE' && facture.statut === 'BROUILLON' && <button className="btn btn-secondary" aria-label={`Abandonner le brouillon${facture.periodeDebut && facture.periodeFin ? ` (période ${periodeDuAu(facture.periodeDebut, facture.periodeFin)})` : ''}`} onClick={() => abandonner(facture)}><Ban size={16} /> Abandonner le brouillon</button>}
                  {facture.type === 'FACTURE' && ['EMISE', 'REGLEE'].includes(facture.statut) && !factureANulle(facture) && <button className="btn btn-secondary" disabled={chargement} title={chargement ? 'Liste en cours de chargement' : undefined} onClick={() => ouvrirAvoirPartiel(facture)}><FilePlus2 size={16} /> Créer un avoir partiel</button>}
                  {facture.type === 'FACTURE' && facture.statut === 'EMISE' && <>
                    {administration && (facture.resteDu ?? 0) > 0 && <Link className="btn btn-secondary" to={`/reglements?facture=${facture.id}`}><HandCoins size={16} /> Enregistrer un règlement</Link>}
                    {factureANulle(facture)
                      ? <span className="self-center text-xs text-gray-500">Aucun avoir possible : facture à 0,00 €{suiteEcheance(facture)}</span>
                      : avoirsPartiels(facture).length
                        ? <span className="self-center text-xs text-gray-500">Annulation totale impossible : {avoirsPartiels(facture).length} avoir(s) partiel(s) déjà émis{suiteEcheance(facture)}</span>
                        : (facture.montantRegle ?? 0) > 0
                          ? <span className="self-center text-xs text-gray-500">Annulation totale impossible : un règlement a été reçu{suiteEcheance(facture)}</span>
                          : <button className="btn btn-secondary" onClick={() => void annuler(facture)}><Ban size={16} /> Annuler la facture</button>}
                  </>}
                  {estNumerotee(facture) && <button className="btn btn-secondary" onClick={() => void telechargerDocument(facture)}><Download size={16} /> PDF</button>}
                  {facture.type === 'FACTURE' && estNumerotee(facture) && <button className="btn btn-secondary" aria-expanded={factureReglements?.id === facture.id} aria-controls="reglements-facture" onClick={() => setFactureReglements(factureReglements?.id === facture.id ? null : facture)}><Receipt size={16} /> Règlements</button>}
                  {estNumerotee(facture) && <button className="btn btn-secondary" aria-label={`Envoyer ${libellePiece(facture)}`} onClick={() => ouvrirEnvoi(facture)}><Mail size={16} /> Envoyer</button>}
                  {estNumerotee(facture) && <BoutonTransmissionsFacture libellePiece={libellePiece(facture)} ouvert={factureTransmissionsId === facture.id} onBasculer={() => setFactureTransmissionsId(factureTransmissionsId === facture.id ? null : facture.id)} />}
                  <BoutonEnTeteFacture libellePiece={libellePiece(facture)} ouvert={factureEnTeteId === facture.id} onBasculer={() => setFactureEnTeteId(factureEnTeteId === facture.id ? null : facture.id)} />
                  <BoutonLignesEtTva libellePiece={libellePiece(facture)} ouvert={factureLignesId === facture.id} onBasculer={() => setFactureLignesId(factureLignesId === facture.id ? null : facture.id)} />
                  <BoutonIdentiteEmission piece={facture} ouvert={factureIdentite?.id === facture.id} onBasculer={() => setFactureIdentite(factureIdentite?.id === facture.id ? null : facture)} />
                </div></td>
              </tr>
            ))}
            {chargement && !factures.length && <tr><td colSpan={8} role="status" className="p-5 text-center text-gray-500">Chargement des factures…</td></tr>}
            {!chargement && !factures.length && <tr><td colSpan={8} className="p-5 text-center text-gray-500">{erreurListe ? 'Factures indisponibles. Réessayez avec Actualiser.' : 'Aucune facture.'}</td></tr>}
          </tbody>
        </table>
      </div>
  );
}
