import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, Download, FilePlus2, HandCoins, Mail, Plus, Receipt, RefreshCw, Send, Trash2 } from 'lucide-react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import { telechargerFichier } from '../lib/telechargement';
import { isAdminRole, useCurrentUser } from '../roles';
import { companyDateInputValue, formatDateOnly } from '../lib/dateFormatting';
import { situationReglement } from '../lib/reglements';
import { libelleOrigineFacture, libelleStatutPiece } from '../lib/libellesFacture';
import { telechargerPdf } from '../lib/documentPdf';
import EnvoiDocument, { type DocumentAEnvoyer } from '../components/EnvoiDocument';
import { nombreFr, totauxApercuAvoir, type AvoirPrecedent } from '../lib/apercuAvoir';
import FactureTempsPasse from '../components/FactureTempsPasse';
import ReglementsFacture from '../components/ReglementsFacture';
import IdentiteEmission, { BoutonIdentiteEmission } from '../components/IdentiteEmission';
import RepereDejaFacturee from '../components/RepereDejaFacturee';
import { corpsFactureTempsPasse, type ApercuFactureTempsPasse } from '../lib/factureTempsPasse';
import { sourcesFacturables } from '../lib/sourcesFacture';
import { fmtEuroCentime } from '../lib/formats';
import { nouvelleCleEnvoi } from '../lib/cleEnvoi';
import MentionsBrouillonEcheance from '../components/MentionsBrouillonEcheance';
import { periodeCouverteLisible, periodeDuAu, periodeEcheancierDeTrace, type EcheanceTracee } from '../lib/factureEcheance';

type Client = { id: string; raisonSociale: string };
// CONTRAT_RECURRENT : facture d'une échéance (K-1b), créée depuis la fiche du contrat récurrent ; POST /api/factures la refuse.
type Origine = 'CHANTIER' | 'INTERVENTION' | 'CONTRAT' | 'HORS_AFFAIRE' | 'CONTRAT_RECURRENT';
type NatureLigne = 'PRESTATION' | 'ARTICLE';
type Source = {
  id: string; nom?: string; titre?: string; reference?: string; clientId?: string; client?: Client; auTempsPasse?: boolean;
  statut?: string; contratMaintenanceId?: string | null; chantier?: { statut?: string } | null;
  numeroDevis?: string | null; site?: { nom: string } | null; dateDebut?: string; contratRecurrentId?: string | null;
};
type Ligne = { designation: string; nature: NatureLigne; quantite: string; prixUnitaireHt: string; tauxTva: string };
type Trace = {
  facture: { id: string; origine: Origine; motifHorsAffaire: string | null; client: Client;
    chantier: { id: string; nom: string; numeroDevis: string | null; statut: string } | null;
    intervention: { id: string; reference: string; titre: string; chantierId: string | null } | null;
    contratMaintenance: { id: string; titre: string; dateDebut: string | null; site: { nom: string } | null } | null;
    // K-1b-3 : rendus au seul compte qui gère les contrats récurrents ; période de l'échéancier, et non période couverte (N5).
    contratRecurrent?: { id: string; libelle: string } | null; echeancesFacturees?: EcheanceTracee[] };
  devis: { id: string; numero: string; objet: string } | null;
  devisAmbigu: boolean;
  interventionsLiees: { id: string; reference: string; titre: string }[];
};
type Facture = {
  id: string;
  numero: string | null;
  statut: string;
  type: 'FACTURE' | 'AVOIR';
  factureOrigine?: { id: string; numero: string | null } | null;
  // Avec leur ventilation HT (ou leurs lignes, pour un document historique) : l'aperçu d'un nouvel
  // avoir en déduit sa TVA comme le serveur, d'après les bases déjà créditées (#236).
  avoirs?: ({ id: string; numero: string | null; estAvoirAnnulation: boolean } & AvoirPrecedent)[];
  dateEmission: string;
  dateEcheance: string;
  totalHt: number;
  totalTva: number;
  totalTtc: number;
  // Soldes déduits des règlements et des avoirs : null hors facture émise ou réglée.
  montantRegle?: number | null;
  montantAvoirs?: number | null;
  resteDu?: number | null;
  origine: Origine;
  motifHorsAffaire?: string | null;
  // Facture au temps passé d'une intervention : ses lignes reprennent le devis et les heures saisies.
  tempsPasse?: boolean;
  // Facture d'une échéance d'un contrat récurrent : période couverte et date de la prestation (modifiables sur le brouillon).
  contratRecurrentId?: string | null; echeanceDebut?: string | null; periodeDebut?: string | null; periodeFin?: string | null; datePrestation?: string | null;
  client: Client;
  lignes: Ligne[];
};

const nouvelleLigne = (): Ligne => ({ designation: '', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '', tauxTva: '20' });
const formatDate = (date: string) => formatDateOnly(date);
// Un contrat, sans numéro, se désigne par son titre, son site (omis en son absence) et sa date de début, comme dans sa
// liste (choix de #450, repris par le panneau d'origine, #452).
const designationContrat = (contrat: { titre: string; site?: { nom: string } | null; dateDebut?: string | null }) =>
  [contrat.titre, contrat.site?.nom, contrat.dateDebut ? `début le ${formatDate(contrat.dateDebut)}` : ''].filter(Boolean).join(' — ');
const avoirsPartiels = (facture: Facture) => (facture.avoirs || []).filter((avoir) => !avoir.estAvoirAnnulation);
// Iris n'émet pas d'avoir à 0,00 € (réponse de Nelson du 10-11-2026) : une facture à 0,00 € ne reçoit ni avoir partiel ni annulation.
const factureANulle = (facture: Facture) => facture.type === 'FACTURE' && Number(facture.totalTtc) === 0;
// Facture d'échéance : un avoir partiel ne libère pas l'échéance, qui reste facturée (N7 de #822, RC-7 ; choix C11).
const suiteEcheance = (facture: Facture) => (facture.origine === 'CONTRAT_RECURRENT' ? ' ; l’échéance reste facturée' : '');

export default function Factures() {
  // L'administration gère toutes les pièces. L'assistante technique (AT-3) ne reçoit que celles de son poste, crée
  // et émet ses brouillons, et lit les règlements reçus ; depuis AT-4, elle crée des avoirs partiels, annule par
  // l'avoir total et envoie tout avoir de son poste (périmètre : factures/droits.ts). Ni saisie de règlement, ni
  // export comptable (le serveur les refuse : requireAdmin).
  const administration = isAdminRole(useCurrentUser()?.role);
  const [factures, setFactures] = useState<Facture[]>([]);
  const [page, setPage] = useState(1);
  // Inconnu (null) jusqu'à la première réponse : la pagination ne donne pas de compte qu'elle n'a pas
  // reçu, « 0 document(s) » se lirait comme une liste vide (#211).
  const [total, setTotal] = useState<number | null>(null);
  // Vrai dès le premier rendu : la page ne montre jamais « Aucune facture » avant sa première réponse,
  // et les parcours qui attendent la fin du chargement attendent bien cette réponse (#211).
  const [chargement, setChargement] = useState(true);
  const pageCourante = useRef(1);
  const requeteListe = useRef(0);
  const taillePage = 25;
  const nombrePages = Math.max(1, Math.ceil((total ?? 0) / taillePage));
  // Inconnue (undefined) avant la réponse de la chronologie, absente (null) s'il n'y a encore aucune
  // facture numérotée : la page ne dit « aucune » qu'une fois la réponse reçue (#211).
  const [derniereDateEmission, setDerniereDateEmission] = useState<string | null | undefined>(undefined);
  const [clients, setClients] = useState<Client[]>([]);
  const [rechercheClient, setRechercheClient] = useState('');
  const [resultatsClients, setResultatsClients] = useState<Client[] | null>(null);
  const [rechercheEnCours, setRechercheEnCours] = useState(false);
  const [erreurRechercheClient, setErreurRechercheClient] = useState('');
  const requeteClients = useRef(0);
  const [chantiers, setChantiers] = useState<Source[]>([]);
  const [interventions, setInterventions] = useState<Source[]>([]);
  const [contrats, setContrats] = useState<Source[]>([]);
  const [erreur, setErreur] = useState('');
  const [erreurListe, setErreurListe] = useState('');
  const [succes, setSucces] = useState('');
  const [ouvert, setOuvert] = useState(false);
  // Envoi d'une pièce émise par la messagerie (lot 6a-3) : le dialogue s'ouvre en haut de l'écran.
  const [envoi, setEnvoi] = useState<DocumentAEnvoyer | null>(null);
  const [origine, setOrigine] = useState<Origine>('HORS_AFFAIRE');
  const [clientSelection, setClientSelection] = useState('');
  const [lignes, setLignes] = useState<Ligne[]>([nouvelleLigne()]);
  // Intervention choisie pour une facture d'intervention : au temps passé, l'aperçu calculé par le serveur
  // remplace la saisie des lignes ; une relecture le recalcule après un refus.
  const [interventionChoisie, setInterventionChoisie] = useState('');
  const [apercuTempsPasse, setApercuTempsPasse] = useState<ApercuFactureTempsPasse | null>(null);
  const [relectureTempsPasse, setRelectureTempsPasse] = useState(0);
  // Un autre client ou une autre origine écarte l'intervention choisie, qui n'est plus dans la liste.
  // Affaire ou contrat choisi, pour le repère « déjà facturée » (AT-4) ; écarté de même, et à chaque ouverture.
  const [rattachementChoisi, setRattachementChoisi] = useState('');
  // Vidés dans le gestionnaire même (#521 N5) : un effet les viderait après le rendu, qui aurait déjà demandé le repère
  // avec l'identifiant d'une autre origine ou d'un autre client.
  const viderRattachements = () => { setInterventionChoisie(''); setRattachementChoisi(''); };
  const origineChoisie = origine === 'INTERVENTION' ? interventionChoisie : origine === 'HORS_AFFAIRE' ? '' : rattachementChoisi;
  const interventionTempsPasse = origine === 'INTERVENTION' && interventions.some((source) => source.id === interventionChoisie && source.auTempsPasse) ? interventionChoisie : '';
  // Fuseau de la société, lu avec la liste : tant qu'il n'est pas connu, les dates d'émission et
  // d'échéance ne sont pas préremplies (un jour d'Europe/Paris par défaut serait faux ailleurs).
  const [fuseauHoraire, setFuseauHoraire] = useState<string | null>(null);
  const [factureAvoir, setFactureAvoir] = useState<Facture | null>(null);
  const [lignesAvoir, setLignesAvoir] = useState<Ligne[]>([nouvelleLigne()]);
  // Un avoir émis est figé : un double clic ou une touche Entrée répétée ne doit pas en émettre deux
  // (#247). L'indicateur synchrone arrête une seconde soumission du même instant, avant que l'état
  // n'ait désactivé le bouton ; l'état garde ce bouton désactivé jusqu'à la réponse et, après une issue
  // inconnue, jusqu'à la fin de la relecture de la liste.
  const envoiAvoirEnCours = useRef(false);
  const [envoiAvoir, setEnvoiAvoir] = useState(false);
  // Après une issue inconnue, le bouton reste désactivé tant que la liste n'a pas été relue avec
  // succès : si la relecture échoue aussi, la liste affichée est périmée et ne montrerait pas un
  // avoir déjà émis (#247). Toute relecture réussie et non dépassée par une plus récente, dont
  // « Actualiser », le libère.
  const [relectureRequise, setRelectureRequise] = useState(false);
  // Clé d'envoi de l'avoir partiel (lot X, #247) : tirée à l'ouverture du formulaire, gardée tant que l'issue d'un envoi
  // est inconnue, renouvelée après toute réponse définitive. Un renvoi de la même demande rend l'avoir déjà émis au lieu
  // d'en émettre un second (le serveur la compare à l'auteur, à la facture et aux lignes).
  const [cleAvoir, setCleAvoir] = useState('');
  // Demande dont l'issue est inconnue (réponse perdue, erreur serveur, réponse sans message) : gardée avec sa clé et son
  // corps, même si le formulaire se ferme (facture sortie de la page relue, #242), pour être renvoyée telle quelle.
  const [demandeAvoirEnSuspens, setDemandeAvoirEnSuspens] = useState<{ factureId: string; numeroFacture: string; corps: { lignes: unknown[]; cleEnvoi: string } } | null>(null);
  const [factureTraceId, setFactureTraceId] = useState<string | null>(null);
  // Brouillon d'échéance dont les mentions sont ouvertes sous la liste (K-1b-3).
  const [factureMentionsId, setFactureMentionsId] = useState<string | null>(null);
  // Facture dont les règlements reçus sont affichés, en lecture, sous la liste.
  const [factureReglements, setFactureReglements] = useState<Facture | null>(null);
  const [factureIdentite, setFactureIdentite] = useState<Facture | null>(null);
  // Lectures réussies de la liste : le panneau des règlements ouvert est relu avec elle (un avoir partiel créé ou une facture
  // annulée depuis cet écran, « Actualiser ») ; sinon ses lignes et son pied resteraient ceux d'avant, à côté du reste dû relu
  // de la liste (audit des montants de #534, R1).
  const [lecturesListe, setLecturesListe] = useState(0);
  const [trace, setTrace] = useState<Trace | null>(null);
  const [traceErreur, setTraceErreur] = useState('');
  const [traceCharge, setTraceCharge] = useState(false);
  const traceRequete = useRef(0);

  const chargerTrace = async (id: string) => {
    const requete = ++traceRequete.current;
    setFactureTraceId(id);
    setTrace(null);
    setTraceErreur('');
    setTraceCharge(true);
    try {
      const response = await apiFetch(`/factures/${id}/tracabilite`);
      const donnees = await response.json();
      if (!response.ok) throw new Error(donnees?.error || 'Lecture de l’origine impossible.');
      if (requete === traceRequete.current) setTrace(donnees as Trace);
    } catch (e) {
      if (requete === traceRequete.current) setTraceErreur(e instanceof Error ? e.message : 'Lecture de l’origine impossible.');
    } finally {
      if (requete === traceRequete.current) setTraceCharge(false);
    }
  };

  const fermerTrace = () => {
    traceRequete.current += 1;
    setFactureTraceId(null);
    setTrace(null);
  };

  const charger = async (pageDemandee = pageCourante.current) => {
    const requete = ++requeteListe.current;
    setErreurListe('');
    setChargement(true);
    try {
      const chemins = {
        factures: `/factures?page=${pageDemandee}&pageSize=${taillePage}`, clients: '/clients', chantiers: '/chantiers',
        interventions: '/interventions', contrats: '/contrats-maintenance',
        societe: '/company', chronologie: '/factures/chronologie',
      };
      const entrees = await Promise.all(Object.entries(chemins).map(async ([cle, path]) => {
        const reponse = await apiFetch(path);
        const donnee = await reponse.json();
        if (!reponse.ok) throw new Error(donnee?.error || 'Chargement impossible.');
        return [cle, donnee];
      }));
      if (requete !== requeteListe.current) return;
      const {
        factures: facturesData, clients: clientsData, chantiers: chantiersData,
        interventions: interventionsData, contrats: contratsData, societe: societeData,
        chronologie: chronologieData,
      } = Object.fromEntries(entrees);
      if (pageDemandee > 1 && facturesData.total <= (pageDemandee - 1) * taillePage) {
        changerPage(Math.max(1, Math.ceil(facturesData.total / taillePage)));
        return;
      }
      setFactures(facturesData.items);
      setLecturesListe((lectures) => lectures + 1);
      // Un avoir partiel en cours de saisie suit la facture rechargée : son aperçu compte alors les
      // avoirs créés depuis l'ouverture du formulaire. Une facture sortie de la page relue (poussée
      // en page suivante par l'avoir qu'elle vient de recevoir, par exemple) n'a pas été relue : son
      // formulaire se ferme plutôt que d'annoncer la TVA d'un instantané périmé.
      setFactureAvoir((ouverte) => ouverte && ((facturesData.items as Facture[]).find((facture) => facture.id === ouverte.id) ?? null));
      setTotal(facturesData.total);
      setChargement(false);
      setRelectureRequise(false);
      setClients(clientsData.clients || clientsData || []);
      setChantiers(Array.isArray(chantiersData) ? chantiersData : []);
      setInterventions(Array.isArray(interventionsData) ? interventionsData : []);
      setContrats(Array.isArray(contratsData) ? contratsData : []);
      setFuseauHoraire(societeData?.fuseauHoraire || 'Europe/Paris');
      setDerniereDateEmission(chronologieData.derniereDateEmission);
    } catch (e) {
      if (requete === requeteListe.current) {
        setChargement(false);
        setErreurListe(e instanceof Error ? e.message : 'Chargement impossible.');
      }
    }
  };

  const changerPage = (nouvellePage: number) => {
    if (nouvellePage === pageCourante.current) return;
    pageCourante.current = nouvellePage;
    setPage(nouvellePage);
    setFactures([]);
    fermerTrace();
    setFactureReglements(null);
    setFactureAvoir(null);
    void charger(nouvellePage);
  };

  useEffect(() => { void charger(); return () => { requeteListe.current += 1; }; }, []);

  useEffect(() => {
    const q = rechercheClient.trim();
    if (!ouvert || !q) return;
    const requete = requeteClients.current;
    const minuteur = window.setTimeout(async () => {
      try {
        const response = await apiFetch(`/clients?q=${encodeURIComponent(q)}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data?.error || 'Recherche impossible.');
        if (requete === requeteClients.current) setResultatsClients(data.clients);
      } catch (e) {
        if (requete === requeteClients.current) setErreurRechercheClient(e instanceof Error ? e.message : 'Recherche impossible.');
      } finally {
        if (requete === requeteClients.current) setRechercheEnCours(false);
      }
    }, 250);
    return () => window.clearTimeout(minuteur);
  }, [rechercheClient, ouvert]);

  const chercherClient = (valeur: string) => {
    requeteClients.current += 1;
    setRechercheClient(valeur);
    setClientSelection('');
    viderRattachements();
    setResultatsClients(valeur.trim() ? [] : null);
    setRechercheEnCours(Boolean(valeur.trim()));
    setErreurRechercheClient('');
  };

  const ouvrirFormulaire = () => {
    setErreur('');
    setSucces('');
    setClientSelection('');
    chercherClient('');
    setOrigine('HORS_AFFAIRE');
    viderRattachements();
    setLignes([nouvelleLigne()]);
    setOuvert(true);
  };

  const modifierLigne = <Champ extends keyof Ligne>(index: number, champ: Champ, valeur: Ligne[Champ]) => {
    setLignes((lignesActuelles) => lignesActuelles.map((ligne, ligneIndex) => (
      ligneIndex === index ? { ...ligne, [champ]: valeur } : ligne
    )));
  };

  const supprimerLigne = (index: number) => {
    setLignes((lignesActuelles) => lignesActuelles.length > 1
      ? lignesActuelles.filter((_, ligneIndex) => ligneIndex !== index)
      : lignesActuelles);
  };

  const ouvrirAvoirPartiel = (facture: Facture) => {
    setErreur('');
    setSucces('');
    setFactureAvoir(facture);
    setLignesAvoir([nouvelleLigne()]);
    setCleAvoir(nouvelleCleEnvoi());
  };

  const modifierLigneAvoir = <Champ extends keyof Ligne>(index: number, champ: Champ, valeur: Ligne[Champ]) => {
    setLignesAvoir((lignesActuelles) => lignesActuelles.map((ligne, ligneIndex) => (
      ligneIndex === index ? { ...ligne, [champ]: valeur } : ligne
    )));
  };

  const supprimerLigneAvoir = (index: number) => {
    setLignesAvoir((lignesActuelles) => lignesActuelles.length > 1
      ? lignesActuelles.filter((_, ligneIndex) => ligneIndex !== index)
      : lignesActuelles);
  };

  // Même arithmétique que le serveur, en entiers, y compris la TVA d'un avoir qui suit d'autres
  // avoirs de la facture : l'aperçu annonce le document émis.
  const totauxAvoir = totauxApercuAvoir(lignesAvoir, factureAvoir?.avoirs ?? []);
  // Les lignes d'une demande en suspens ne se modifient pas : un renvoi doit porter le même corps que sa clé.
  const lignesAvoirFigees = !!demandeAvoirEnSuspens && demandeAvoirEnSuspens.corps.cleEnvoi === cleAvoir;
  // Tant que la liste n'a pas été relue, la facture affichée peut ignorer un avoir déjà émis : l'aperçu
  // ne donne aucun montant qu'il ne peut garantir. De même pour une demande en suspens (lot X, #247) : son
  // envoi rend l'avoir qu'elle a peut-être déjà émis, que la liste relue compte parmi les avoirs précédents ;
  // l'aperçu annoncerait alors la TVA d'un second avoir aux mêmes lignes, que cet envoi n'émettra pas.
  const montantApercu = (montant: number) => (relectureRequise || lignesAvoirFigees ? '—' : fmtEuroCentime(montant));

  // Envoi d'une demande d'avoir partiel, depuis le formulaire ou par « Renvoyer la demande » (même corps, même clé).
  const envoyerDemandeAvoir = async (factureId: string, numeroFacture: string, corps: { lignes: unknown[]; cleEnvoi: string }) => {
    if (envoiAvoirEnCours.current) return;
    setErreur('');
    setSucces('');
    envoiAvoirEnCours.current = true;
    setEnvoiAvoir(true);
    let relire = false;
    // Une réponse définitive ne clôt que la demande en suspens de la même clé : celle d'une autre facture reste renvoyable.
    const clore = () => setDemandeAvoirEnSuspens((enCours) => (enCours?.corps.cleEnvoi === corps.cleEnvoi ? null : enCours));
    // Sans réponse exploitable de l'API (réponse perdue, erreur serveur, réponse sans message), l'avoir a
    // pu être émis : on ne l'affirme ni ne le nie, comme pour une réponse perdue à l'ouverture d'un
    // chantier. La liste est relue avant de libérer le formulaire, pour montrer un avoir émis avant toute
    // nouvelle soumission ; si cette relecture échoue, `relectureRequise` garde le bouton désactivé (#247).
    // La demande reste renvoyable avec sa clé : un renvoi n'émettra pas l'avoir deux fois (lot X).
    const issueInconnue = async (cause: string) => {
      setDemandeAvoirEnSuspens({ factureId, numeroFacture, corps });
      setErreur(`La création de l’avoir n’a pas pu être confirmée : ${cause}. Renvoyez la demande : l’avoir ne sera pas émis deux fois.`);
      setRelectureRequise(true);
      await charger();
    };
    try {
      const res = await apiFetch(`/factures/${factureId}/avoirs`, { method: 'POST', body: JSON.stringify(corps) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Un refus métier de l'API (4xx) porte son message : l'avoir n'a pas été émis, la demande est close et la clé
        // renouvelée ; un 409 (plafond, clé déjà servie pour une autre demande) relit la liste. Une erreur serveur (5xx),
        // même avec un message, ou une réponse sans message, d'une passerelle par exemple, ne dit pas si l'avoir a été émis.
        if (data.error && res.status < 500) {
          clore();
          setCleAvoir(nouvelleCleEnvoi());
          setErreur(data.error);
          relire = res.status === 409;
        } else await issueInconnue(`réponse inattendue du serveur (${res.status})`);
      } else {
        clore();
        setCleAvoir(nouvelleCleEnvoi());
        // Seul le formulaire de cette facture se ferme : celui d'une autre facture, ouvert pendant que la demande était
        // en suspens, garde sa saisie.
        setFactureAvoir((ouverte) => (ouverte && ouverte.id !== factureId ? ouverte : null));
        // Rejeu : la première demande avait abouti, l'écran nomme l'avoir déjà émis (#247, N5).
        setSucces(data.dejaEnregistre ? `Avoir ${data.numero} déjà émis : la première demande avait abouti.` : data.numero ? `Avoir ${data.numero} créé et émis.` : 'Avoir créé et émis.');
        // La liste affichée ne porte pas encore cet avoir : un formulaire rouvert sur cette facture
        // annoncerait la TVA sans lui. Le prochain envoi attend donc une relecture réussie (#236).
        setRelectureRequise(true);
        relire = true;
      }
    } catch {
      await issueInconnue('impossible de joindre le serveur');
    } finally {
      envoiAvoirEnCours.current = false;
      setEnvoiAvoir(false);
    }
    if (relire) await charger();
  };

  const creerAvoirPartiel = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!factureAvoir || envoiAvoirEnCours.current) return;
    setErreur('');
    setSucces('');
    const lignesConverties = lignesAvoir.map((ligne) => ({ ...ligne, designation: ligne.designation.trim(), quantite: nombreFr(ligne.quantite), prixUnitaireHt: nombreFr(ligne.prixUnitaireHt), tauxTva: nombreFr(ligne.tauxTva) }));
    const fautive = lignesConverties.findIndex((ligne) => !ligne.designation || ligne.quantite === null || ligne.quantite <= 0 || ligne.prixUnitaireHt === null || ligne.prixUnitaireHt < 0 || ligne.tauxTva === null || ligne.tauxTva < 0 || ligne.tauxTva > 100);
    if (fautive >= 0) return setErreur(`Ligne d’avoir ${fautive + 1} : désignation obligatoire, quantité supérieure à zéro et montants numériques attendus (TVA entre 0 et 100).`);
    await envoyerDemandeAvoir(factureAvoir.id, factureAvoir.numero ?? '', { lignes: lignesConverties, cleEnvoi: cleAvoir });
  };

  const creer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErreur('');
    setSucces('');
    // Champs de date désactivés tant que le fuseau n'est pas lu (chargement en échec, par exemple) :
    // le formulaire les omettrait, et le serveur ne refuserait qu'une « date invalide ».
    if (!fuseauHoraire) return setErreur('Les paramètres de la société ne sont pas chargés : actualisez la liste avant de créer la facture, ses dates suivent le jour de la société.');
    const form = new FormData(event.currentTarget);
    if (interventionTempsPasse) {
      if (!apercuTempsPasse) return setErreur('La facture au temps passé de cette intervention n’est pas disponible : lisez le motif affiché sous l’intervention.');
      const dates = { dateEmission: String(form.get('dateEmission') || ''), dateEcheance: String(form.get('dateEcheance') || '') };
      const res = await apiFetch(`/interventions/${interventionTempsPasse}/facture-temps-passe`, { method: 'POST', body: JSON.stringify(corpsFactureTempsPasse(dates, apercuTempsPasse)) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Les heures ou les suites ont pu changer : l'aperçu est relu, et l'utilisateur relit le nouveau total.
        if (res.status === 409) setRelectureTempsPasse((n) => n + 1);
        return setErreur(data.error || 'Création impossible.');
      }
      await brouillonCree();
      return;
    }
    const lignesConverties = lignes.map((ligne) => ({ ...ligne, quantite: nombreFr(ligne.quantite), prixUnitaireHt: nombreFr(ligne.prixUnitaireHt), tauxTva: nombreFr(ligne.tauxTva) }));
    const fautive = lignesConverties.findIndex((ligne) => ligne.quantite === null || ligne.quantite <= 0 || ligne.prixUnitaireHt === null || ligne.tauxTva === null || ligne.tauxTva > 100);
    if (fautive >= 0) return setErreur(`Ligne ${fautive + 1} : la quantité doit être supérieure à zéro, le prix et le taux de TVA doivent être des nombres (la virgule est acceptée, le taux ne dépasse pas 100).`);
    const payload: Record<string, unknown> = {
      clientId: form.get('clientId'),
      origine,
      dateEmission: form.get('dateEmission'),
      dateEcheance: form.get('dateEcheance'),
      lignes: lignesConverties,
    };
    if (origine === 'CHANTIER') payload.chantierId = form.get('chantierId');
    if (origine === 'INTERVENTION') payload.interventionId = form.get('interventionId');
    if (origine === 'CONTRAT') payload.contratMaintenanceId = form.get('contratMaintenanceId');
    if (origine === 'HORS_AFFAIRE') payload.motifHorsAffaire = form.get('motifHorsAffaire');

    const res = await apiFetch('/factures', { method: 'POST', body: JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok) return setErreur(data.error || 'Création impossible.');
    await brouillonCree();
  };

  const brouillonCree = async () => {
    setOuvert(false);
    setSucces('Brouillon créé : il ne porte aucun numéro tant qu’il n’est pas émis. La liste est triée par date d’émission décroissante : si le brouillon n’apparaît pas en page 1, parcourez les pages suivantes.');
    pageCourante.current = 1;
    setPage(1);
    setFactures([]);
    fermerTrace();
    await charger(1);
  };

  const emettre = async (facture: Facture) => {
    setErreur('');
    setSucces('');
    const res = await apiFetch(`/factures/${facture.id}/emettre`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      if (res.status === 409) await charger();
      // Le refus (identité de la société ou du client incomplète, chronologie…) s'affiche en tête de
      // page : on y remonte, sans quoi il resterait hors de vue sous une longue liste ou à 375 px.
      setErreur(data.error || 'Émission impossible.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setSucces(`Facture ${data.numero} émise et figée.`);
    await charger();
  };

  const annuler = async (facture: Facture) => {
    if (!window.confirm(`Annuler la facture ${facture.numero} ? Cette opération crée immédiatement un avoir total numéroté, conserve les deux documents et ne peut pas être annulée depuis cet écran.`)) return;
    setErreur('');
    setSucces('');
    const res = await apiFetch(`/factures/${facture.id}/annuler`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) return setErreur(data.error || 'Annulation impossible.');
    setSucces(`Facture ${data.numero} annulée ; avoir ${data.avoir?.numero || 'créé'} disponible.`);
    await charger();
  };

  // Export comptable (lot 6) : refus au message du serveur ou « Export impossible. », échec réseau au message d'apiFetch
  // (il n'était pas capturé), URL révoquée après un délai (#307).
  const exporter = async () => {
    setErreur('');
    try {
      const res = await apiFetch('/factures/export-comptable.csv');
      if (!res.ok) return setErreur(await messageRefus(res, 'Export impossible.'));
      telechargerFichier(await res.blob(), 'export-ventes.csv');
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Export impossible.');
    }
  };

  const telechargerDocument = async (facture: Facture) => {
    setErreur('');
    try {
      await telechargerPdf(`/factures/${facture.id}/document.pdf`, `${facture.numero || 'facture'}.pdf`);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Document indisponible.');
    }
  };
  const libellePiece = (facture: Facture) => `${facture.type === 'AVOIR' ? 'l’avoir' : 'la facture'} ${facture.numero || ''}`.trim();
  const ouvrirEnvoi = (facture: Facture) => { setErreur(''); setEnvoi({ libelle: libellePiece(facture), chemin: `/factures/${facture.id}`, nomFichier: `${facture.numero || 'facture'}.pdf` }); };

  // Panneau des mentions : le brouillon d'échéance tel que la liste relue le rend ; émis ou sorti de la page, il se ferme.
  const factureMentions = factures.find((facture) => facture.id === factureMentionsId && facture.type === 'FACTURE' && facture.statut === 'BROUILLON' && facture.origine === 'CONTRAT_RECURRENT');
  const echeanceTracee = periodeEcheancierDeTrace(trace?.facture);
  const emissionImpossible = (facture: Facture) => !!derniereDateEmission && facture.dateEmission.slice(0, 10) < derniereDateEmission.slice(0, 10);
  // Ni affaire, ni contrat, ni intervention d'origine annulée : le serveur refuse leur facture.
  const sources = sourcesFacturables(origine === 'CHANTIER' ? chantiers : origine === 'INTERVENTION' ? interventions : contrats, contrats, clientSelection);
  // Le rattachement choisi ici est figé à l'émission : chaque origine se désigne par ce qui la distingue
  // d'une homonyme du même client. Une intervention par sa référence, comme dans sa liste, sa fiche, son
  // compte rendu et la file du planning (les visites d'un même contrat portent toutes le même titre,
  // « Maintenance préventive — … ») ; une affaire par son numéro de devis, comme dans « Origine de la
  // facture » ; un contrat, sans numéro, par son site et sa date de début, comme dans sa liste.
  const sourceName = (source: Source) => {
    if (source.reference) return `${source.reference} — ${source.titre ?? ''}`;
    if (source.nom) return source.numeroDevis ? `${source.nom} — ${source.numeroDevis}` : source.nom;
    if (source.titre) return designationContrat({ titre: source.titre, site: source.site, dateDebut: source.dateDebut });
    return source.id;
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Factures</h1>
          <p className="text-gray-500">Facturation française native et numérotation attribuée à l’émission.</p>
        </div>
        <div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
          <button className="btn btn-secondary" onClick={() => void charger()}><RefreshCw size={16} /> Actualiser</button>
          {administration && <button className="btn btn-secondary" onClick={() => void exporter()}><Download size={16} /> Export comptable</button>}
          <button className="btn btn-primary" onClick={ouvrirFormulaire}><FilePlus2 size={16} /> Nouvelle facture</button>
        </div>
      </div>

      {erreur && <p role="alert" className="text-red-600">{erreur}</p>}
      {demandeAvoirEnSuspens && (
        <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-amber-800">
          <span>Demande d’avoir sur la facture {demandeAvoirEnSuspens.numeroFacture} en attente de confirmation.</span>
          <button type="button" className="btn btn-secondary" disabled={envoiAvoir} onClick={() => void envoyerDemandeAvoir(demandeAvoirEnSuspens.factureId, demandeAvoirEnSuspens.numeroFacture, demandeAvoirEnSuspens.corps)}>Renvoyer la demande</button>
        </div>
      )}
      {erreurListe && <p className="text-red-600">{erreurListe}</p>}
      <p data-testid="derniere-date-facture" className="text-sm text-gray-600">Dernière facture numérotée : {derniereDateEmission === undefined ? (erreurListe ? 'indisponible' : 'en cours de chargement') : derniereDateEmission ? formatDate(derniereDateEmission) : 'aucune'}.</p>
      {succes && <p className="text-emerald-700">{succes}</p>}

      {envoi && <EnvoiDocument key={envoi.chemin} document={envoi} onFermer={() => setEnvoi(null)} />}

      {factureAvoir && (
        <form className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-4" onSubmit={creerAvoirPartiel}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Nouvel avoir partiel</h2>
              <p className="text-sm text-gray-600">Facture {factureAvoir.numero} du {formatDate(factureAvoir.dateEmission)} — {factureAvoir.client.raisonSociale}</p>
            </div>
            <button type="button" className="btn btn-secondary" onClick={() => setFactureAvoir(null)}>Annuler</button>
          </div>
          <p className="text-sm text-gray-600">Les plafonds cumulés et les taux autorisés sont contrôlés par le serveur lors de la création.</p>
          {factureAvoir.origine === 'CONTRAT_RECURRENT' && <p className="text-sm text-amber-800">Un avoir partiel ne libère pas l’échéance : elle reste facturée et ne pourra pas être refacturée ; la facture ne pourra plus être annulée en totalité, seuls d’autres avoirs partiels resteront possibles.</p>}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-medium">Lignes à créditer</h3>
              <button type="button" className="btn btn-secondary" disabled={lignesAvoirFigees} onClick={() => setLignesAvoir((lignesActuelles) => [...lignesActuelles, nouvelleLigne()])}>
                <Plus size={16} /> Ajouter une ligne d’avoir
              </button>
            </div>
            <fieldset disabled={lignesAvoirFigees} className="m-0 min-w-0 space-y-3 border-0 p-0">
            {lignesAvoir.map((ligne, index) => (
              <div key={index} className="grid gap-3 rounded-lg border bg-white p-3 sm:grid-cols-12">
                <input required className="form-input sm:col-span-4" value={ligne.designation} onChange={(e) => modifierLigneAvoir(index, 'designation', e.target.value)} placeholder="Désignation" aria-label={`Désignation ligne avoir ${index + 1}`} />
                <select className="form-input sm:col-span-2" value={ligne.nature} onChange={(e) => modifierLigneAvoir(index, 'nature', e.target.value as NatureLigne)} aria-label={`Nature ligne avoir ${index + 1}`}>
                  <option value="PRESTATION">Prestation</option>
                  <option value="ARTICLE">Article</option>
                </select>
                <input required inputMode="decimal" className="form-input sm:col-span-1" value={ligne.quantite} onChange={(e) => modifierLigneAvoir(index, 'quantite', e.target.value)} placeholder="Qté" aria-label={`Quantité ligne avoir ${index + 1}`} />
                <input required inputMode="decimal" className="form-input sm:col-span-2" value={ligne.prixUnitaireHt} onChange={(e) => modifierLigneAvoir(index, 'prixUnitaireHt', e.target.value)} placeholder="PU HT" aria-label={`Prix unitaire HT ligne avoir ${index + 1}`} />
                <input required inputMode="decimal" className="form-input sm:col-span-1" value={ligne.tauxTva} onChange={(e) => modifierLigneAvoir(index, 'tauxTva', e.target.value)} placeholder="TVA %" aria-label={`TVA ligne avoir ${index + 1}`} />
                <button type="button" className="btn btn-secondary sm:col-span-2" disabled={lignesAvoir.length === 1} onClick={() => supprimerLigneAvoir(index)} aria-label={`Supprimer la ligne d’avoir ${index + 1}`}>
                  <Trash2 size={16} /> Supprimer
                </button>
              </div>
            ))}
            </fieldset>
          </section>
          <div data-testid="aperçu-avoir" className="grid gap-3 rounded-lg border bg-white p-3 text-sm sm:grid-cols-3">
            <span><strong>Total HT</strong><br />{montantApercu(totauxAvoir.totalHt)}</span>
            <span><strong>TVA</strong><br />{montantApercu(totauxAvoir.totalTva)}</span>
            <span><strong>Total TTC</strong><br />{montantApercu(totauxAvoir.totalTtc)}</span>
          </div>
          {relectureRequise && !envoiAvoir && <p role="status" className="text-sm text-amber-700">La liste n’a pas pu être relue : actualisez-la pour vérifier les avoirs de la facture avant de réessayer.</p>}
          <button className="btn btn-primary" type="submit" disabled={envoiAvoir || relectureRequise}><Send size={16} /> Créer l’avoir partiel</button>
        </form>
      )}

      {ouvert && (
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
            {/* Préremplies au jour de la société une fois son fuseau connu : la clé remonte les champs
                à son arrivée, quand le formulaire a été ouvert avant (ils restent désactivés d'ici là). */}
            <input key={`emission-${fuseauHoraire ?? ''}`} required name="dateEmission" disabled={!fuseauHoraire} defaultValue={fuseauHoraire ? companyDateInputValue(fuseauHoraire) : ''} pattern="\d{2}-\d{2}-\d{4}" className="form-input" placeholder={fuseauHoraire ? 'Émission (JJ-MM-AAAA)' : erreurListe ? 'Actualisez la liste' : 'Chargement…'} aria-label="Date d’émission" />
            <input key={`echeance-${fuseauHoraire ?? ''}`} required name="dateEcheance" disabled={!fuseauHoraire} defaultValue={fuseauHoraire ? companyDateInputValue(fuseauHoraire) : ''} pattern="\d{2}-\d{2}-\d{4}" className="form-input" placeholder={fuseauHoraire ? 'Échéance (JJ-MM-AAAA)' : erreurListe ? 'Actualisez la liste' : 'Chargement…'} aria-label="Date d’échéance" />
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
                </div>
              ))}
            </section>
          )}
          <button className="btn btn-primary" type="submit" disabled={Boolean(interventionTempsPasse) && !apercuTempsPasse}><Send size={16} /> {interventionTempsPasse ? 'Créer le brouillon au temps passé' : 'Créer le brouillon'}</button>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr><th className="p-3">Type / numéro</th><th className="p-3">Client</th><th className="p-3">Émission</th><th className="p-3">Origine</th><th className="p-3">Total TTC</th><th className="p-3">Reste dû</th><th className="p-3">Statut</th><th className="p-3">Actions</th></tr>
          </thead>
          <tbody>
            {factures.map((facture) => (
              <tr key={facture.id} className="border-t">
                <td className="p-3"><strong>{facture.type === 'AVOIR' ? 'Avoir' : 'Facture'}</strong><br />{facture.numero || 'Brouillon'}{facture.factureOrigine?.numero && <span className="block text-xs text-gray-500">Origine : {facture.factureOrigine.numero}</span>}</td>
                <td className="p-3">{facture.client.raisonSociale}</td>
                <td className="p-3">{formatDate(facture.dateEmission)}</td>
                <td className="p-3">{facture.origine === 'HORS_AFFAIRE' ? `Hors affaire — ${facture.motifHorsAffaire || ''}` : libelleOrigineFacture(facture.origine)}{facture.tempsPasse && <span className="block text-xs text-gray-600">Au temps passé</span>}
                  {facture.origine === 'CONTRAT_RECURRENT' && facture.periodeDebut && facture.periodeFin && <span className="block text-xs text-gray-600">{periodeCouverteLisible(facture.periodeDebut, facture.periodeFin)}</span>}</td>
                <td className="p-3">{fmtEuroCentime(facture.totalTtc)}</td>
                <td className="p-3">{facture.resteDu === null || facture.resteDu === undefined ? '—' : fmtEuroCentime(facture.resteDu)}</td>
                <td className="p-3">{libelleStatutPiece(facture.type, facture.statut)}{situationReglement(facture, fmtEuroCentime) && <span className="block text-xs text-gray-600">{situationReglement(facture, fmtEuroCentime)}</span>}</td>
                <td className="p-3"><div className="flex flex-wrap gap-2">
                  <button className="btn btn-secondary" aria-expanded={factureTraceId === facture.id} aria-controls="origine-facture" onClick={() => factureTraceId === facture.id ? fermerTrace() : void chargerTrace(facture.id)}>Voir l’origine</button>
                  {facture.type === 'FACTURE' && facture.statut === 'BROUILLON' && (emissionImpossible(facture)
                    ? <span className="text-sm text-amber-700"><button className="btn btn-secondary" disabled><Send size={16} /> Émission impossible</button> Date antérieure à la dernière facture numérotée du {formatDate(derniereDateEmission!)}</span>
                    : <button className="btn btn-secondary" onClick={() => void emettre(facture)}><Send size={16} /> Émettre</button>)}
                  {facture.type === 'FACTURE' && facture.statut === 'BROUILLON' && facture.origine === 'CONTRAT_RECURRENT' && <button className="btn btn-secondary" aria-expanded={factureMentionsId === facture.id} aria-controls="mentions-echeance" onClick={() => setFactureMentionsId(factureMentionsId === facture.id ? null : facture.id)}>Mentions de l’échéance</button>}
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
                  {facture.statut !== 'BROUILLON' && <button className="btn btn-secondary" onClick={() => void telechargerDocument(facture)}><Download size={16} /> PDF</button>}
                  {facture.type === 'FACTURE' && facture.statut !== 'BROUILLON' && <button className="btn btn-secondary" aria-expanded={factureReglements?.id === facture.id} aria-controls="reglements-facture" onClick={() => setFactureReglements(factureReglements?.id === facture.id ? null : facture)}><Receipt size={16} /> Règlements</button>}
                  {facture.statut !== 'BROUILLON' && <button className="btn btn-secondary" aria-label={`Envoyer ${libellePiece(facture)}`} onClick={() => ouvrirEnvoi(facture)}><Mail size={16} /> Envoyer</button>}
                  <BoutonIdentiteEmission piece={facture} ouvert={factureIdentite?.id === facture.id} onBasculer={() => setFactureIdentite(factureIdentite?.id === facture.id ? null : facture)} />
                </div></td>
              </tr>
            ))}
            {chargement && !factures.length && <tr><td colSpan={8} role="status" className="p-5 text-center text-gray-500">Chargement des factures…</td></tr>}
            {!chargement && !factures.length && <tr><td colSpan={8} className="p-5 text-center text-gray-500">{erreurListe ? 'Factures indisponibles. Réessayez avec Actualiser.' : 'Aucune facture.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <nav data-testid="pagination-factures" aria-label="Pagination des factures" className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => changerPage(page - 1)}>Page précédente</button>
        <span>{total === null ? `Page ${page}` : `Page ${page} sur ${nombrePages} — ${total} document(s)`}</span>
        <button type="button" className="btn btn-secondary" disabled={page >= nombrePages} onClick={() => changerPage(page + 1)}>Page suivante</button>
      </nav>
      {factureMentions && <MentionsBrouillonEcheance key={factureMentions.id} facture={factureMentions} onFermer={() => setFactureMentionsId(null)} onEnregistre={() => void charger()} />}
      {factureIdentite && <IdentiteEmission key={factureIdentite.id} piece={factureIdentite} onFermer={() => setFactureIdentite(null)} />}
      {factureReglements && <ReglementsFacture key={`${factureReglements.id}:${lecturesListe}`} factureId={factureReglements.id} numero={factureReglements.numero} fuseauHoraire={fuseauHoraire} onFermer={() => setFactureReglements(null)} />}
      {factureTraceId && (
        <section id="origine-facture" role="region" aria-label="Origine de la facture" className="rounded-xl border bg-white p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Origine de la facture</h2>
            <button type="button" className="btn btn-secondary" onClick={fermerTrace}>Fermer</button>
          </div>
          {traceCharge && <p role="status">Chargement de l’origine…</p>}
          {traceErreur && <div role="alert"><p>{traceErreur}</p><button type="button" className="btn btn-secondary" onClick={() => void chargerTrace(factureTraceId)}>Réessayer</button></div>}
          {trace && (
            <div className="space-y-2 text-sm">
              <p><strong>Origine :</strong> {libelleOrigineFacture(trace.facture.origine)}</p>
              <p><strong>Client :</strong> {trace.facture.client.raisonSociale}</p>
              {trace.facture.origine === 'HORS_AFFAIRE' && <p><strong>Motif :</strong> {trace.facture.motifHorsAffaire || 'Motif non renseigné'}</p>}
              {trace.facture.intervention && <p><strong>Intervention d’origine :</strong> {trace.facture.intervention.reference} — {trace.facture.intervention.titre}</p>}
              {trace.facture.contratMaintenance && <p><strong>Contrat :</strong> {designationContrat(trace.facture.contratMaintenance)}</p>}
              {trace.facture.contratRecurrent && <p><strong>Contrat récurrent :</strong> <Link className="text-emerald-700 underline" to={`/contrats-recurrents/${trace.facture.contratRecurrent.id}`}>{trace.facture.contratRecurrent.libelle}</Link>
                {echeanceTracee && ` — échéance ${periodeDuAu(echeanceTracee.debut, echeanceTracee.fin)}`}</p>}
              {trace.facture.chantier ? <p><strong>Affaire :</strong> {trace.facture.chantier.nom}{trace.facture.chantier.numeroDevis && ` — ${trace.facture.chantier.numeroDevis}`} <Link className="text-emerald-700 underline" to={`/chantiers/${trace.facture.chantier.id}`}>Voir l’affaire</Link></p>
                : <p>Aucune affaire liée.</p>}
              {trace.devisAmbigu ? <p role="alert"><strong>Devis :</strong> Plusieurs devis correspondent à cette origine ; aucun lien de devis fiable ne peut être affiché.</p>
                : <p><strong>Devis :</strong> {trace.devis ? `${trace.devis.numero} — ${trace.devis.objet}` : 'Aucun devis lié.'}</p>}
              {trace.facture.chantier && <div><strong>Interventions liées à l’affaire :</strong> {trace.interventionsLiees.length ? (
                <ul className="list-disc pl-5">{trace.interventionsLiees.map((item) => <li key={item.id}>{item.reference} — {item.titre}</li>)}</ul>
              ) : <span> Aucune intervention liée.</span>}</div>}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
