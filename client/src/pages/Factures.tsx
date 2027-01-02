import { useEffect, useRef, useState } from 'react';
import { Download, FilePlus2, RefreshCw } from 'lucide-react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import { telechargerFichier } from '../lib/telechargement';
import { isAdminRole, useCurrentUser } from '../roles';
import { gereLesContratsRecurrents, gereLesFactures } from '../lib/droits';
import { AbandonBrouillonEcheance } from '../components/AbandonBrouillonEcheance';
import { AbandonBrouillonFacture } from '../components/AbandonBrouillonFacture';
import { telechargerPdf } from '../lib/documentPdf';
import EnvoiDocument, { type DocumentAEnvoyer } from '../components/EnvoiDocument';
import { nombreFr, totauxApercuAvoir } from '../lib/apercuAvoir';
import ReglementsFacture from '../components/ReglementsFacture';
import IdentiteEmission from '../components/IdentiteEmission';
import LignesEtTva from '../components/LignesEtTva';
import EnTeteFacture from '../components/EnTeteFacture';
import TransmissionsFacture from '../components/TransmissionsFacture';
import { ligneAvecTaux, uniteEtCasEnvoyes, type LigneTva } from '../lib/lignesEtTva';
import { corpsFactureTempsPasse, type ApercuFactureTempsPasse } from '../lib/factureTempsPasse';
import { lireReglagesPaiement, type ReglagesPaiement } from '../lib/echeancePaiement';
import { sourcesFacturables } from '../lib/sourcesFacture';
import { fmtEuroCentime } from '../lib/formats';
import { nouvelleCleEnvoi } from '../lib/cleEnvoi';
import MentionsBrouillonEcheance from '../components/MentionsBrouillonEcheance';
import { periodeDuAu, periodeEcheancierDeTrace } from '../lib/factureEcheance';
import { confirmationEmissionLivraison, formatDate, nouvelleLigne, type Facture, type Ligne, type Origine, type Source, type Trace } from '../lib/ecranFactures';
import { FacturesAvoirPartiel } from '../components/FacturesAvoirPartiel';
import { FacturesNouveauBrouillon } from '../components/FacturesNouveauBrouillon';
import { FacturesListe } from '../components/FacturesListe';
import { FacturesOrigine } from '../components/FacturesOrigine';
import { AlerteFacturationAutomatique } from '../components/FacturationAutomatique';

export default function Factures() {
  // L'administration gère toutes les pièces. L'assistante technique (AT-3) ne reçoit que celles de son poste, crée
  // et émet ses brouillons, et lit les règlements reçus ; depuis AT-4, elle crée des avoirs partiels, annule par
  // l'avoir total et envoie tout avoir de son poste (périmètre : factures/droits.ts). Ni saisie de règlement, ni
  // export comptable (le serveur les refuse : requireAdmin).
  const role = useCurrentUser()?.role;
  const administration = isAdminRole(role);
  // Abandon d'un brouillon de facture (lot CR-S2 pour l'échéance, étendu à toute origine par le lot V1 de #352) : comptes de
  // la route (gestion des contrats récurrents et des factures, qui couvrent les mêmes comptes ; choix par défaut, à
  // confirmer), le serveur restant juge du périmètre.
  const peutAbandonner = gereLesContratsRecurrents(role) && gereLesFactures(role);
  const [factureAbandon, setFactureAbandon] = useState<Facture | null>(null);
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
  // Délai de paiement par défaut et seuil d'avertissement de l'échéance (lot « paramètres de facturation ») ; null tant qu'ils
  // ne sont pas lus, ou s'ils sont illisibles : les dates du nouveau brouillon restent alors désactivées.
  const [reglagesPaiement, setReglagesPaiement] = useState<ReglagesPaiement | null>(null);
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
  // Pièce dont le panneau « Lignes et TVA » est ouvert (lot FE-2b-2), lue dans la liste relue : sortie de la page, il se ferme.
  const [factureLignesId, setFactureLignesId] = useState<string | null>(null);
  // Pièce dont le panneau « En-tête de la facture » est ouvert (lot FE-2c-2), lue dans la liste relue : sortie de la page, il se ferme.
  const [factureEnTeteId, setFactureEnTeteId] = useState<string | null>(null);
  // Panneau « Transmissions » d'une pièce numérotée (lot K-2d).
  const [factureTransmissionsId, setFactureTransmissionsId] = useState<string | null>(null);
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
        factures: `/factures?page=${pageDemandee}&pageSize=${taillePage}`, chantiers: '/chantiers',
        interventions: '/interventions', contrats: '/contrats-maintenance',
        societe: '/company', chronologie: '/factures/chronologie', reglagesPaiement: '/factures/reglages-paiement',
      };
      const entrees = await Promise.all(Object.entries(chemins).map(async ([cle, path]) => {
        const reponse = await apiFetch(path);
        const donnee = await reponse.json();
        if (!reponse.ok) throw new Error(donnee?.error || 'Chargement impossible.');
        return [cle, donnee];
      }));
      if (requete !== requeteListe.current) return;
      const {
        factures: facturesData, chantiers: chantiersData,
        interventions: interventionsData, contrats: contratsData, societe: societeData,
        chronologie: chronologieData, reglagesPaiement: reglagesPaiementData,
      } = Object.fromEntries(entrees);
      // Réglages de paiement illisibles : traités comme un échec de la lecture (« Actualisez la liste »), sans repli sur un
      // délai inventé.
      const reglagesLus = lireReglagesPaiement(reglagesPaiementData);
      if (!reglagesLus) throw new Error('Réglages de l’échéance de paiement illisibles : actualisez la liste.');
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
      setChantiers(Array.isArray(chantiersData) ? chantiersData : []);
      setInterventions(Array.isArray(interventionsData) ? interventionsData : []);
      setContrats(Array.isArray(contratsData) ? contratsData : []);
      setFuseauHoraire(societeData?.fuseauHoraire || 'Europe/Paris');
      setDerniereDateEmission(chronologieData.derniereDateEmission);
      setReglagesPaiement(reglagesLus);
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
    setFactureLignesId(null);
    setFactureEnTeteId(null);
    void charger(nouvellePage);
  };

  useEffect(() => { void charger(); return () => { requeteListe.current += 1; }; }, []);

  const ouvrirFormulaire = () => {
    setErreur('');
    setSucces('');
    setClientSelection('');
    setOrigine('HORS_AFFAIRE');
    viderRattachements();
    setLignes([nouvelleLigne()]);
    setOuvert(true);
  };

  // Une TVA qui quitte 0 vide le cas choisi sur la ligne (lot FE-2b-2) : le serveur refuserait un cas sur une ligne taxée.
  const modifierLigne = <Champ extends keyof Ligne>(index: number, champ: Champ, valeur: Ligne[Champ]) => {
    setLignes((lignesActuelles) => lignesActuelles.map((ligne, ligneIndex) => (
      ligneIndex !== index ? ligne : champ === 'tauxTva' ? ligneAvecTaux(ligne, String(valeur)) : { ...ligne, [champ]: valeur }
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
        } else if (data.error && res.status === 503) {
          // Lot FE-3c-2 : validateur officiel muet ou délai de l'émission dépassé ; Iris dit l'avoir non émis. Son message
          // s'affiche tel quel ; la demande reste renvoyable avec sa clé, comme pour une issue inconnue (#247).
          setDemandeAvoirEnSuspens({ factureId, numeroFacture, corps });
          setErreur(data.error);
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
    // Unité envoyée (lot FE-2b-2) ; pas de cas, que l'avoir reprend de la facture (M-6). Montants inchangés.
    const lignesConverties = lignesAvoir.map((ligne) => ({ designation: ligne.designation.trim(), nature: ligne.nature, quantite: nombreFr(ligne.quantite), prixUnitaireHt: nombreFr(ligne.prixUnitaireHt), tauxTva: nombreFr(ligne.tauxTva), unite: ligne.unite.trim() || null }));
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
    if (!fuseauHoraire || !reglagesPaiement) return setErreur('Les paramètres de la société ne sont pas chargés : actualisez la liste avant de créer la facture, ses dates suivent le jour de la société et son délai de paiement.');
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
    const lignesConverties = lignes.map((ligne) => ({ ...ligne, quantite: nombreFr(ligne.quantite), prixUnitaireHt: nombreFr(ligne.prixUnitaireHt), tauxTva: nombreFr(ligne.tauxTva), ...uniteEtCasEnvoyes(ligne) }));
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
    // Location financée liée (lot K-6d-2), facultative : absente du corps si aucune n'est choisie.
    if (origine === 'HORS_AFFAIRE' && form.get('locationFinanceeId')) payload.locationFinanceeId = form.get('locationFinanceeId');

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
    // Facture B ou M liée à une location sans site de livraison (réponse de Nelson du 26-12-2026 à CE-1055-1) : l'émission
    // serait refusée ; le refus s'affiche en tête de page, sans confirmation ni appel.
    if (facture.refusLivraison) {
      setSucces('');
      setErreur(facture.refusLivraison);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    // Rappel de l'adresse de livraison d'une facture au financeur (lot K-6d-2 ; R-1055-1, point 2) : repris dans la
    // confirmation de l'émission, qui fige la pièce.
    if (facture.signalLivraison && !window.confirm(confirmationEmissionLivraison(facture.signalLivraison))) return;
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
  const factureLignes = factures.find((facture) => facture.id === factureLignesId);
  const factureEnTete = factures.find((facture) => facture.id === factureEnTeteId);
  const factureTransmissions = factures.find((facture) => facture.id === factureTransmissionsId && facture.statut !== 'BROUILLON' && facture.statut !== 'ABANDONNEE');
  // Lignes rendues par le PATCH d'une ligne : les soldes, que la réponse ne porte pas, restent ceux de la liste (N14).
  const remplacerLignes = (id: string, lignesRendues: LigneTva[]) => setFactures((liste) => liste.map((facture) => (facture.id === id ? { ...facture, lignes: lignesRendues } : facture)));
  const echeanceTracee = periodeEcheancierDeTrace(trace?.facture);
  const emissionImpossible = (facture: Facture) => !!derniereDateEmission && facture.dateEmission.slice(0, 10) < derniereDateEmission.slice(0, 10);
  // Ni affaire, ni contrat, ni intervention d'origine annulée : le serveur refuse leur facture.
  const sources = sourcesFacturables(origine === 'CHANTIER' ? chantiers : origine === 'INTERVENTION' ? interventions : contrats, contrats, clientSelection);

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

      {gereLesContratsRecurrents(role) && gereLesFactures(role) && <AlerteFacturationAutomatique />}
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
        <FacturesAvoirPartiel creerAvoirPartiel={creerAvoirPartiel} factureAvoir={factureAvoir} setFactureAvoir={setFactureAvoir}
          lignesAvoirFigees={lignesAvoirFigees} setLignesAvoir={setLignesAvoir} lignesAvoir={lignesAvoir} modifierLigneAvoir={modifierLigneAvoir}
          supprimerLigneAvoir={supprimerLigneAvoir} montantApercu={montantApercu} totauxAvoir={totauxAvoir} relectureRequise={relectureRequise}
          envoiAvoir={envoiAvoir} />
      )}

      {ouvert && (
        <FacturesNouveauBrouillon creer={creer} setOuvert={setOuvert}
          clientSelection={clientSelection} setClientSelection={setClientSelection} viderRattachements={viderRattachements}
          fuseauHoraire={fuseauHoraire} reglagesPaiement={reglagesPaiement} erreurListe={erreurListe} origine={origine} setOrigine={setOrigine} interventionChoisie={interventionChoisie}
          setInterventionChoisie={setInterventionChoisie} rattachementChoisi={rattachementChoisi} setRattachementChoisi={setRattachementChoisi}
          sources={sources} origineChoisie={origineChoisie} contrats={contrats} interventionTempsPasse={interventionTempsPasse}
          relectureTempsPasse={relectureTempsPasse} setApercuTempsPasse={setApercuTempsPasse} setLignes={setLignes} lignes={lignes}
          modifierLigne={modifierLigne} supprimerLigne={supprimerLigne} apercuTempsPasse={apercuTempsPasse} />
      )}

      <FacturesListe factures={factures} factureTraceId={factureTraceId} fermerTrace={fermerTrace} chargerTrace={chargerTrace}
        emissionImpossible={emissionImpossible} derniereDateEmission={derniereDateEmission} emettre={emettre} abandonner={peutAbandonner ? setFactureAbandon : null} factureMentionsId={factureMentionsId}
        setFactureMentionsId={setFactureMentionsId} chargement={chargement} ouvrirAvoirPartiel={ouvrirAvoirPartiel} administration={administration}
        annuler={annuler} telechargerDocument={telechargerDocument} factureReglements={factureReglements} setFactureReglements={setFactureReglements}
        libellePiece={libellePiece} ouvrirEnvoi={ouvrirEnvoi} factureIdentite={factureIdentite} setFactureIdentite={setFactureIdentite}
        factureLignesId={factureLignesId} setFactureLignesId={setFactureLignesId} factureEnTeteId={factureEnTeteId}
        setFactureEnTeteId={setFactureEnTeteId} factureTransmissionsId={factureTransmissionsId} setFactureTransmissionsId={setFactureTransmissionsId}
        erreurListe={erreurListe} />
      <nav data-testid="pagination-factures" aria-label="Pagination des factures" className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => changerPage(page - 1)}>Page précédente</button>
        <span>{total === null ? `Page ${page}` : `Page ${page} sur ${nombrePages} — ${total} document(s)`}</span>
        <button type="button" className="btn btn-secondary" disabled={page >= nombrePages} onClick={() => changerPage(page + 1)}>Page suivante</button>
      </nav>
      {factureAbandon && factureAbandon.origine !== 'CONTRAT_RECURRENT' && <AbandonBrouillonFacture key={factureAbandon.id} factureId={factureAbandon.id}
        onClose={() => setFactureAbandon(null)}
        onAbandonne={() => { setFactureAbandon(null); setErreur(''); setSucces('Brouillon abandonné : créez la facture juste si la prestation reste due.'); void charger(); }} />}
      {factureAbandon && factureAbandon.origine === 'CONTRAT_RECURRENT' && <AbandonBrouillonEcheance key={factureAbandon.id} factureId={factureAbandon.id}
        periode={factureAbandon.periodeDebut && factureAbandon.periodeFin ? periodeDuAu(factureAbandon.periodeDebut, factureAbandon.periodeFin) : null}
        engagementRestant={factureAbandon.engagementRestant === true} onClose={() => setFactureAbandon(null)}
        onAbandonne={() => { setFactureAbandon(null); setErreur(''); setSucces(factureAbandon.engagementRestant ? 'Brouillon abandonné : l’engagement restant redevient à facturer.' : 'Brouillon abandonné : son échéance redevient à facturer.'); void charger(); }} />}
      {factureMentions && <MentionsBrouillonEcheance key={factureMentions.id} facture={factureMentions} onFermer={() => setFactureMentionsId(null)} onEnregistre={() => void charger()} />}
      {factureEnTete && <EnTeteFacture key={factureEnTete.id} piece={factureEnTete} titre={`En-tête de ${libellePiece(factureEnTete)}`}
        onFermer={() => setFactureEnTeteId(null)} onRelire={() => void charger()} />}
      {factureLignes && <LignesEtTva key={factureLignes.id} piece={factureLignes} titre={`Lignes et TVA de ${libellePiece(factureLignes)}`} onFermer={() => setFactureLignesId(null)}
        onLignes={(lignesRendues) => remplacerLignes(factureLignes.id, lignesRendues)} onRelire={() => void charger()} />}
      {factureTransmissions && <TransmissionsFacture key={factureTransmissions.id} factureId={factureTransmissions.id} libellePiece={libellePiece(factureTransmissions)}
        onFermer={() => setFactureTransmissionsId(null)} />}
      {factureIdentite && <IdentiteEmission key={factureIdentite.id} piece={factureIdentite} onFermer={() => setFactureIdentite(null)} />}
      {factureReglements && <ReglementsFacture key={`${factureReglements.id}:${lecturesListe}`} factureId={factureReglements.id} numero={factureReglements.numero} fuseauHoraire={fuseauHoraire} onFermer={() => setFactureReglements(null)} />}
      {factureTraceId && (
        <FacturesOrigine fermerTrace={fermerTrace} traceCharge={traceCharge} traceErreur={traceErreur} chargerTrace={chargerTrace}
          factureTraceId={factureTraceId} trace={trace} echeanceTracee={echeanceTracee} />
      )}
    </div>
  );
}
