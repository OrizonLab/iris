import { useEffect, useRef, useState } from 'react';
import { FileDown, FilePlus2, Mail, RefreshCw } from 'lucide-react';
import { apiFetch } from '../api';
import { estEncadrementSav, gereLesContrats, gereLesContratsRecurrents, isAdminRole, litToutesLesAffaires, useCurrentUser, voitPrixAchatDevis } from '../roles';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { formatCompanyDateTime } from '../lib/dateFormatting';
import ConversionDevis, { type CibleConversionDevis } from '../components/ConversionDevis';
import { CiblesDuDevis } from '../components/CiblesDevis';
import { ciblesProposees, questionAnnulation, type ConversionEnregistree } from '../lib/ciblesDevis';
import { informationAcompte } from '../lib/acompteDevis';
import EnvoiDocument, { type DocumentAEnvoyer } from '../components/EnvoiDocument';
import JournalStatutsDevis from '../components/JournalStatutsDevis';
import { SelecteurClient } from '../components/SelecteurClient';
import { libelleStatutDevis } from '../lib/statutsDevis';
import { telechargerPdf } from '../lib/documentPdf';
import {
  LIBELLES_FAMILLES, MOTIF_PRIX_DEVIS, MOTIF_QUANTITE_DEVIS, MOTIF_TVA_DEVIS, TITRE_PRIX_DEVIS, TITRE_QUANTITE_DEVIS, TITRE_TVA_DEVIS,
  formatHeuresPrevues, ligneAEnvoyer, ligneDepuisCatalogue, ligneEnEdition, ligneVierge, type FicheCatalogueDevis, type LigneDevisSaisie,
} from '../lib/catalogueDevis';
import { ChoixTempsPasse, LigneTempsPasse } from '../components/DevisTempsPasse';
import { ChoixForfaitMainOeuvre, LigneForfaitMainOeuvre } from '../components/DevisForfaitMainOeuvre';
import { erreurTempsPasse, mentionTempsPasse, type ReglagesTempsPasse } from '../lib/tempsPasse';
import { erreurForfait } from '../lib/forfaitMainOeuvre';
import { fmtMontantDocument } from '../lib/formats';
import { AbonnementDevis } from '../components/AbonnementDevis';
import { AIDE_COMMERCIAL_DEVIS, LIBELLE_SANS_COMMERCIAL, MENTION_COMMERCIAL_VERROUILLE, MENTION_DEVIS_AUTRE_COMMERCIAL, commercialParDefaut, commercialVerrouille, optionsCommercialDevis, type CompteCommercial } from '../lib/commercialDevis';
import { abonnementEnEdition, abonnementVide, corpsAbonnementDevis, resumeAbonnementDevis, type AbonnementDevisLu, type SaisieAbonnementDevis } from '../lib/abonnementDevis';

type ClientContact = { id: string; prenom?: string | null; nom: string; estSignataire: boolean };
type Client = { id: string; raisonSociale: string; actif?: boolean; contacts: ClientContact[] };
type Ligne = LigneDevisSaisie;
// Ligne enregistrée, telle que le serveur la renvoie : ses champs chiffrés sont des nombres.
type LigneEnregistree = Omit<LigneDevisSaisie, 'ligneId' | 'prixAchatUnitaireHt' | 'quantite' | 'prixUnitaireHt' | 'tauxTva'> & {
  id: string; quantite: number; prixUnitaireHt: number; tauxTva: number; prixAchatUnitaireHt?: number | null;
};
type Signature = { signataire: string; empreinte: string; signeLe: string };
type Devis = {
  id: string; numero: string; dossierId: string; version: number; objet: string; statut: string;
  totalHt: number; totalTva: number; totalTtc: number; client: Client; lignes: LigneEnregistree[];
  conversions: ConversionEnregistree[];
  acompteExige: boolean; tauxAcompte: number | null; acompteRecuLe: string | null; acompteMontant: number | null;
  motifAnnulation: string | null; signature: Signature | null;
  // Devis au temps passé : marqueur et pas figé (minutes).
  auTempsPasse: boolean; pasTempsPasseMinutes: number | null; tempsMinimumMinutes: number | null;
  // Total des heures prévues, calculé par le serveur comme à la conversion en chantier.
  heuresPrevues: number;
  // Abonnement porté par le devis (lot K-5a-1), prix et totaux calculés par le serveur.
  abonnement: AbonnementDevisLu | null;
  // Commercial de l'affaire (sous-lot I-1c), repris au chantier à la conversion.
  commercial: CompteCommercial | null;
};
// `abonnement` : bloc « Abonnement » du formulaire (lot K-5b), null quand la case « Ce devis porte un abonnement » est décochée.
// `commercialId` : commercial du devis (sous-lot I-1c), vide pour aucun.
type Formulaire = { clientId: string; objet: string; commercialId: string; acompteExige: boolean; auTempsPasse: boolean; lignes: Ligne[]; abonnement: SaisieAbonnementDevis | null };

// Quantité, PU HT et TVA d'une ligne ordinaire : saisis en texte (cf. ChiffreSaisi).
const ligneVide: Ligne = { designation: '', nature: 'MAIN_OEUVRE', quantite: '1', prixUnitaireHt: '0', tauxTva: '20' };
// Case « Exiger un acompte » cochée d'office sur un nouveau devis (décision de Nelson du 17-11-2026) : le
// serveur applique le taux par défaut de la société, et n'exige aucun acompte s'il vaut 0 %. Un devis
// modifié reprend son propre état (cf. commencerEdition).
// Le commercial qui crée un devis y est proposé d'office (réponse de Nelson du 27-12-2026 à Q-I-13).
const formulaireVide = (commercialId = ''): Formulaire => ({ clientId: '', objet: '', commercialId, acompteExige: true, auTempsPasse: false, lignes: [{ ...ligneVide }], abonnement: null });

export default function Devis() {
  const utilisateur = useCurrentUser();
  // Horodatage de signature lu à l'heure de la société, et non à celle du navigateur.
  const fuseau = useCompanyTimezone();
  const role = utilisateur?.role;
  // Constater l'acompte et annuler : l'administration seulement, comme le serveur.
  const estAdmin = isAdminRole(role);
  // Périmètre des devis d'un commercial (#1080) : faux sur le devis d'un autre commercial, pour un compte commercial.
  const agit = (d: Devis) => !commercialVerrouille(role, utilisateur?.id, d.commercial?.id ?? '');
  // Prix d'achat prévu : lu et écrit par l'administration et l'assistante technique (réponses de Nelson
  // du 06-11-2026, 4 et 8 ; cf. voitPrixAchatDevis) ; le serveur ne le transmet à personne d'autre.
  const voitPrixAchat = voitPrixAchatDevis(role);
  // Conversions : l'intervention à l'encadrement SAV, le contrat à la gestion des contrats
  // (administration et assistante technique), comme le serveur.
  const creeIntervention = estEncadrementSav(role);
  const creeContrat = gereLesContrats(role);
  // Liens vers le chantier et l'intervention ouverts par le devis : à qui lit toutes les affaires
  // (administration et assistante technique) ; hors de son périmètre, un autre porteur du droit devis
  // tomberait sur une fiche « introuvable » (cf. CiblesDuDevis).
  const litTout = litToutesLesAffaires(role);
  // Lien vers l'abonnement issu du devis : à qui gère le registre des contrats récurrents (cf. CiblesDuDevis).
  const gereAbonnements = gereLesContratsRecurrents(role);
  const [devis, setDevis] = useState<Devis[]>([]);
  // Client du devis modifié, proposé par le sélecteur commun même s'il est désactivé ou au-delà des
  // 200 premiers ; le sélecteur est remonté (cleSelecteur) à chaque bascule du formulaire, pour vider
  // une recherche en cours qui cacherait ce client.
  const [clientActuel, setClientActuel] = useState<Client | null>(null);
  const [cleSelecteur, setCleSelecteur] = useState(0);
  const [clientSignataire, setClientSignataire] = useState<Client | null>(null);
  const [erreurClientSignataire, setErreurClientSignataire] = useState('');
  const [chargementSignataires, setChargementSignataires] = useState(false);
  const requeteSignataires = useRef(0);
  const [form, setForm] = useState<Formulaire>(formulaireVide());
  // Commerciaux actifs, pour le choix du commercial du devis (sous-lot I-1c), et commercial actuel du devis modifié.
  const [commerciaux, setCommerciaux] = useState<CompteCommercial[]>([]);
  const [commercialActuel, setCommercialActuel] = useState<CompteCommercial | null>(null);
  const commercialDuCompte = commercialParDefaut(role, utilisateur?.id);

  const [editionId, setEditionId] = useState<string | null>(null);
  // Le compte connecté se propose d'office dès qu'il est connu (getCurrentUser peut l'apporter après le premier rendu).
  useEffect(() => { if (!editionId && commercialDuCompte) setForm(f => (f.commercialId ? f : { ...f, commercialId: commercialDuCompte })); }, [commercialDuCompte, editionId]);
  // Brouillon modifié qui portait un abonnement : décocher la case le retire (`abonnement: null`) ; sans abonnement enregistré, la
  // clé n'est pas envoyée.
  const [abonnementEnregistre, setAbonnementEnregistre] = useState(false);
  // Bloc « Abonnement » qui montre l'abonnement enregistré du brouillon (il garde alors ses propres taux) ; faux pour un bloc
  // neuf, même sur un brouillon qui en portait un (case décochée puis recochée).
  const [blocEnregistre, setBlocEnregistre] = useState(false);
  const [reglagesEdition, setReglagesEdition] = useState<ReglagesTempsPasse | null>(null);
  const [devisASigner, setDevisASigner] = useState<Devis | null>(null);
  const [signataire, setSignataire] = useState('');
  const [confirmationSignature, setConfirmationSignature] = useState(false);
  // Intervention ou contrat à créer depuis un devis signé (lot pilote 4) : l'encadrement SAV pour
  // l'intervention, la gestion des contrats pour le contrat.
  const [conversion, setConversion] = useState<{ devis: Devis; cible: CibleConversionDevis } | null>(null);
  // Envoi par la messagerie (lot 6a-3) : le dialogue s'ouvre en haut de l'écran, comme la conversion.
  const [envoi, setEnvoi] = useState<(DocumentAEnvoyer & { devisId: string }) | null>(null);
  // Historique des statuts d'un devis (journal du cycle de vie) : ouvert en haut de l'écran, comme l'envoi.
  const [historiqueId, setHistoriqueId] = useState<string | null>(null);
  const [error, setError] = useState(''), [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  // Information après un enregistrement ou une duplication sans l'acompte demandé (cf. informationAcompte).
  const [information, setInformation] = useState('');
  // Recherche dans le catalogue : seule la dernière demande s'affiche.
  const [rechercheCatalogue, setRechercheCatalogue] = useState('');
  const [fichesCatalogue, setFichesCatalogue] = useState<FicheCatalogueDevis[] | null>(null);
  const [erreurCatalogue, setErreurCatalogue] = useState('');
  const requeteCatalogue = useRef(0);

  const load = async () => { setLoading(true); try {
    const devisRes = await apiFetch('/devis');
    const devisData = await devisRes.json();
    if (!devisRes.ok) throw new Error(devisData.error || 'Chargement des devis impossible.');
    setDevis(devisData);
    const commerciauxRes = await apiFetch('/commerciaux');
    if (commerciauxRes.ok) setCommerciaux(await commerciauxRes.json());
  } catch (e) { setError(e instanceof Error ? e.message : 'Chargement impossible.'); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, []);

  useEffect(() => {
    const q = rechercheCatalogue.trim();
    const requete = ++requeteCatalogue.current;
    if (!q) { setFichesCatalogue(null); setErreurCatalogue(''); return; }
    const minuteur = window.setTimeout(async () => {
      try {
        const response = await apiFetch(`/devis/catalogue?q=${encodeURIComponent(q)}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data?.error || 'Recherche dans le catalogue impossible.');
        if (requete === requeteCatalogue.current) { setFichesCatalogue(data); setErreurCatalogue(''); }
      } catch (e) {
        if (requete === requeteCatalogue.current) setErreurCatalogue(e instanceof Error ? e.message : 'Recherche dans le catalogue impossible.');
      }
    }, 250);
    return () => window.clearTimeout(minuteur);
  }, [rechercheCatalogue]);

  // Une ligne ajoutée (fiche du catalogue, main d'œuvre au jour ou à la demi-journée) remplace la seule ligne
  // encore vierge, ou suit les autres.
  const ajouterLigne = (ligne: Ligne) => setForm(f => ({ ...f, lignes: f.lignes.length === 1 && ligneVierge(f.lignes[0]) ? [ligne] : [...f.lignes, ligne] }));
  const ajouterDepuisCatalogue = (fiche: FicheCatalogueDevis) => {
    ajouterLigne(ligneDepuisCatalogue(fiche, voitPrixAchat));
    setRechercheCatalogue('');
  };

  const nouveauSelecteur = () => setCleSelecteur(cle => cle + 1);
  const resetForm = () => { nouveauSelecteur(); setClientActuel(null); setRechercheCatalogue(''); setEditionId(null); setAbonnementEnregistre(false); setBlocEnregistre(false); setReglagesEdition(null); setCommercialActuel(null); setForm(formulaireVide(commercialDuCompte)); };
  // Devis d'abonnement seul (lot K-5b) : sans ligne à prix unique, aucun acompte (le serveur le refuse : il porte sur les prix
  // uniques, réponse de Nelson du 24-12-2026, « Non, total et acompte à part »).
  const sansPrixUnique = !!form.abonnement && form.lignes.length === 0;
  const changerAbonnement = (maj: (s: SaisieAbonnementDevis) => SaisieAbonnementDevis) => setForm(f => (f.abonnement ? { ...f, abonnement: maj(f.abonnement) } : f));
  // Case décochée : le bloc est retiré ; un devis resté sans ligne retrouve une ligne à prix unique vide.
  const basculerAbonnement = (porte: boolean) => { setBlocEnregistre(false); setForm(f => ({ ...f, abonnement: porte ? abonnementVide() : null, lignes: porte || f.lignes.length ? f.lignes : [{ ...ligneVide }] })); };
  // Pas et minimum figés du devis modifié, s'il est déjà au temps passé et le reste ; sinon ceux de la
  // société, appliqués par le serveur (null).
  const reglagesTempsPasse = form.auTempsPasse ? reglagesEdition : null;
  const submit = async (event: React.FormEvent) => { event.preventDefault(); setError(''); setInformation('');
    // Devis au temps passé : une ligne au temps passé, au minimum puis au pas du devis (le serveur refuse
    // les mêmes cas, et contrôle seul ceux d'un nouveau devis).
    const refusTempsPasse = erreurTempsPasse(form.auTempsPasse, form.lignes, reglagesTempsPasse) ?? erreurForfait(form.auTempsPasse, form.lignes);
    if (refusTempsPasse) { setError(refusTempsPasse); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    setSaving(true); try {
    const route = editionId ? `/devis/${editionId}` : '/devis';
    const { abonnement, ...saisie } = form;
    const corps = {
      ...saisie, acompteExige: sansPrixUnique ? false : form.acompteExige, lignes: form.lignes.map(ligne => ligneAEnvoyer(ligne, voitPrixAchat)),
      ...(abonnement ? { abonnement: corpsAbonnementDevis(abonnement) } : abonnementEnregistre ? { abonnement: null } : {}),
    };
    const res = await apiFetch(route, { method: editionId ? 'PATCH' : 'POST', body: JSON.stringify(corps) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Enregistrement impossible.');
    resetForm(); setInformation(informationAcompte(corps.acompteExige, data)); await load();
  } catch (e) { setError(e instanceof Error ? e.message : 'Enregistrement impossible.'); } finally { setSaving(false); } };
  const commencerEdition = (d: Devis) => {
    if (d.signature || !['BROUILLON', 'ENVOYE'].includes(d.statut) || d.conversions.length) return;
    nouveauSelecteur();
    setClientActuel(d.client);
    setEditionId(d.id);
    setAbonnementEnregistre(!!d.abonnement);
    setBlocEnregistre(!!d.abonnement);
    setReglagesEdition(d.auTempsPasse ? { tempsMinimumMinutes: d.tempsMinimumMinutes, pasTempsPasseMinutes: d.pasTempsPasseMinutes } : null);
    setCommercialActuel(d.commercial);
    setForm({ clientId: d.client.id, objet: d.objet, commercialId: d.commercial?.id ?? '', acompteExige: d.acompteExige, auTempsPasse: d.auTempsPasse, lignes: d.lignes.map(ligne => ligneEnEdition(ligne, voitPrixAchat)), abonnement: d.abonnement ? abonnementEnEdition(d.abonnement) : null });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const creerRevision = async (id: string) => { setError(''); try {
    const res = await apiFetch(`/devis/${id}/revisions`, { method: 'POST' }), data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Révision impossible.');
    commencerEdition(data); await load();
  } catch (e) { setError(e instanceof Error ? e.message : 'Révision impossible.'); } };
  const ouvrirSignature = async (d: Devis) => {
    const requete = ++requeteSignataires.current;
    setError(''); setDevisASigner(d); setSignataire(''); setConfirmationSignature(false);
    setClientSignataire(null); setErreurClientSignataire(''); setChargementSignataires(true);
    try {
      const response = await apiFetch(`/clients/${d.client.id}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || 'Chargement des contacts impossible.');
      if (requete === requeteSignataires.current) setClientSignataire(data);
    } catch (e) {
      if (requete === requeteSignataires.current) setErreurClientSignataire(e instanceof Error ? e.message : 'Chargement des contacts impossible.');
    } finally {
      if (requete === requeteSignataires.current) setChargementSignataires(false);
    }
  };
  const signer = async (event: React.FormEvent) => { event.preventDefault(); if (!devisASigner) return; setError(''); setSaving(true); try {
    const res = await apiFetch(`/devis/${devisASigner.id}/signature`, { method: 'POST', body: JSON.stringify({ signataire, confirme: confirmationSignature }) }), data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Signature impossible.');
    setDevisASigner(null); setSignataire(''); setConfirmationSignature(false);
    await load();
  } catch (e) {
    // Le refus (identité de la société ou du client incomplète…) s'affiche au-dessus du formulaire :
    // on y remonte, sans quoi il resterait hors de vue à 375 px.
    setError(e instanceof Error ? e.message : 'Signature impossible.'); window.scrollTo({ top: 0, behavior: 'smooth' });
  } finally { setSaving(false); } };
  // Changements de statut du cycle de vie (« Marquer envoyé », « Repasser en brouillon », « Refuser »…).
  // « Repasser en brouillon » (lot 6a-3 bis, décision de Nelson du 23-10-2026) vaut pour tout devis
  // envoyé non signé, qu'il le soit par la préparation d'un envoi ou par « Marquer envoyé » (choix
  // par défaut, à confirmer) ; la transition existait déjà côté serveur.
  const statut = async (id: string, valeur: string) => { try {
    const res = await apiFetch(`/devis/${id}/statut`, { method: 'PUT', body: JSON.stringify({ statut: valeur }) }), data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Mise à jour impossible.'); await load();
  } catch (e) { setError(e instanceof Error ? e.message : 'Mise à jour impossible.'); } };
  const convertir = async (id: string) => { try {
    const res = await apiFetch(`/devis/${id}/convertir`, { method: 'POST', body: JSON.stringify({ cible: 'CHANTIER' }) }), data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Conversion impossible.'); await load();
  } catch (e) { setError(e instanceof Error ? e.message : 'Conversion impossible.'); } };
  const ouvrirConversion = (d: Devis, cible: CibleConversionDevis) => { setError(''); setConversion({ devis: d, cible }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const constaterAcompte = async (id: string) => { setError(''); try {
    const recuLe = window.prompt('Date de réception de l’acompte (JJ-MM-AAAA) ?')?.trim(); if (!recuLe) return;
    const montant = window.prompt('Montant reçu (€) ?')?.trim(); if (!montant) return;
    const reference = window.prompt('Référence du règlement ?')?.trim(); if (!reference) return;
    const res = await apiFetch(`/devis/${id}/acompte`, { method: 'POST', body: JSON.stringify({ recuLe, montant, reference }) }), data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Constatation impossible.'); await load();
  } catch (e) { setError(e instanceof Error ? e.message : 'Constatation impossible.'); } };
  // La question dit ce que l'annulation annule avec le devis (lot 4 suite) : chantier, contrat et ses
  // visites non réalisées, intervention.
  const annuler = async (d: Devis) => { setError(''); try {
    const motif = window.prompt(questionAnnulation(d.conversions))?.trim(); if (!motif) return;
    const res = await apiFetch(`/devis/${d.id}/annulation`, { method: 'POST', body: JSON.stringify({ motif }) }), data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Annulation impossible.'); await load();
  } catch (e) { setError(e instanceof Error ? e.message : 'Annulation impossible.'); } };
  // Le duplicata d'un devis qui exige un acompte prend le taux par défaut du jour : à 0 %, il naît sans.
  const dupliquer = async (d: Devis) => { setError(''); setInformation(''); try {
    const res = await apiFetch(`/devis/${d.id}/duplication`, { method: 'POST' }), data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Duplication impossible.');
    setInformation(informationAcompte(d.acompteExige, data)); await load();
  } catch (e) { setError(e instanceof Error ? e.message : 'Duplication impossible.'); } };
  // PDF du devis (lot 6a-2) : un devis signé s'imprime depuis les copies prises à sa signature,
  // les autres avec l'identité de la société et la fiche client actuelles.
  const telechargerDocument = async (d: Devis) => { setError(''); try {
    await telechargerPdf(`/devis/${d.id}/document.pdf`, `${d.numero}-v${d.version}.pdf`);
  } catch (e) {
    // Le message s'affiche en haut de l'écran : le bouton, dans la liste, peut en être loin (téléphone).
    setError(e instanceof Error ? e.message : 'Document indisponible.'); window.scrollTo({ top: 0, behavior: 'smooth' });
  } };
  const ouvrirEnvoi = (d: Devis) => { setError(''); setEnvoi({ devisId: d.id, libelle: `le devis ${d.numero} version ${d.version}`, chemin: `/devis/${d.id}`, nomFichier: `${d.numero}-v${d.version}.pdf` }); };
  // Préparer l'envoi d'un brouillon le passe « envoyé » (lot 6a-3 bis) : la liste prend le statut
  // renvoyé par le serveur, sans se recharger.
  const statutApresEnvoi = (devisId: string, statutDevis?: string) => {
    if (statutDevis) setDevis(liste => liste.map(d => d.id === devisId ? { ...d, statut: statutDevis } : d));
  };
  // Les champs chiffrés en texte (#394) gardent la saisie telle que tapée (« 18,75 »), envoyée brute : le
  // serveur lit la virgule. La quantité d'une ligne au forfait aussi : convertie par `Number` à chaque touche,
  // « 1. » devenait 1, puis « 15 », et « 1.5 » était enregistré 15 jours sans refus.
  const updateLine = (index: number, key: keyof Ligne, value: string) => setForm(f => ({ ...f, lignes: f.lignes.map((ligne, i) => i === index ? { ...ligne, [key]: value } as Ligne : ligne) }));
  const addLine = () => setForm(f => ({ ...f, lignes: [...f.lignes, { ...ligneVide }] }));
  const removeLine = (index: number) => setForm(f => ({ ...f, lignes: f.lignes.filter((_, i) => i !== index) }));
  const estDerniereVersion = (d: Devis, inclureAnnulees = true) => !devis.some(autre => autre.dossierId === d.dossierId && autre.version > d.version && (inclureAnnulees || autre.statut !== 'ANNULE'));
  // Conversions encore proposées (lot 4 suite) : jusqu'à deux, de types différents ; l'intervention à
  // l'encadrement SAV, le contrat à la gestion des contrats (cf. creeIntervention, creeContrat). L'acompte
  // exigé ne retient que le chantier (décision de Nelson du 17-11-2026, cf. ciblesProposees).
  const conversionsProposees = (d: Devis) => ciblesProposees(d, estDerniereVersion(d, false));

  return <div className="max-w-6xl mx-auto space-y-6">
    <div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between sm:items-center"><div><h1 className="text-2xl font-bold">Devis</h1><p className="text-gray-500">Éditables jusqu’à la signature du client, puis révisables par nouvelle version.</p></div><button className="btn border flex items-center gap-2" onClick={() => void load()}><RefreshCw size={16}/> Actualiser</button></div>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {information && <p role="status" className="text-amber-700">{information}</p>}
    {devisASigner && <form role="dialog" aria-label="Signature client" onSubmit={signer} className="bg-blue-50 border border-blue-200 rounded-xl p-5 space-y-3">
      <div><h2 className="font-semibold">Signature client</h2><p className="text-sm text-gray-600">Le client confirme le devis figé. L’employé connecté enregistre son acceptation.</p></div>
      <label className="text-sm font-medium block">Enregistré par<input aria-label="Enregistré par" readOnly className="mt-1 w-full border rounded px-3 py-2 bg-gray-100" value={utilisateur?.name || 'Session interne active'}/></label>
      <label className="text-sm font-medium block">Signataire client<select aria-label="Signataire client" className="mt-1 w-full border rounded px-3 py-2" value={signataire} onChange={e => setSignataire(e.target.value)} disabled={chargementSignataires || Boolean(erreurClientSignataire)}><option value="">Sélectionner un contact habilité…</option>{(clientSignataire?.contacts || []).filter(contact => contact.estSignataire).map(contact => { const nom = `${contact.prenom ? `${contact.prenom} ` : ''}${contact.nom}`; return <option key={contact.id} value={nom}>{nom}</option>; })}</select></label>
      {chargementSignataires && <p role="status">Chargement des contacts…</p>}
      {erreurClientSignataire && <p role="alert" className="text-red-600">{erreurClientSignataire}</p>}
      <label className="text-sm font-medium block">Ou saisir un autre signataire client<input aria-label="Autre signataire client" className="mt-1 w-full border rounded px-3 py-2" value={signataire} onChange={e => setSignataire(e.target.value)} placeholder="Nom complet du client"/></label>
      <label className="flex items-center gap-2 text-sm"><input aria-label="Confirmation du client" type="checkbox" checked={confirmationSignature} onChange={e => setConfirmationSignature(e.target.checked)}/><span>Le client confirme avoir lu et accepté ce devis.</span></label>
      <div className="flex gap-2"><button type="button" className="btn border" onClick={() => { requeteSignataires.current += 1; setDevisASigner(null); }}>Annuler</button><button disabled={saving || signataire.trim().length < 2 || !confirmationSignature} className="btn bg-blue-700 text-white">Enregistrer la signature client</button></div>
    </form>}
    {(() => {
      // Relu à chaque changement de statut du devis ouvert (clé), pour montrer l'entrée que ce changement vient d'écrire.
      const ouvert = historiqueId ? devis.find(d => d.id === historiqueId) : undefined;
      return ouvert && <JournalStatutsDevis key={`${ouvert.id}-${ouvert.statut}`} devisId={ouvert.id} numero={ouvert.numero} version={ouvert.version} onFermer={() => setHistoriqueId(null)}/>;
    })()}
    {envoi && <EnvoiDocument key={envoi.chemin} document={envoi} onFermer={() => setEnvoi(null)} onEnvoiPrepare={({ statutDevis }) => statutApresEnvoi(envoi.devisId, statutDevis)}/>}
    {conversion && <ConversionDevis key={`${conversion.devis.id}-${conversion.cible}`} devis={conversion.devis} cible={conversion.cible} onFermer={() => setConversion(null)} onConverti={() => { setConversion(null); void load(); }}/>}
    <form onSubmit={submit} className="bg-white border rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between"><h2 className="font-semibold flex gap-2 items-center"><FilePlus2 size={18}/>{editionId ? 'Modifier le brouillon' : 'Nouveau devis'}</h2>{editionId && <button type="button" className="btn border" onClick={resetForm}>Annuler l’édition</button>}</div>
      <div className="grid md:grid-cols-2 gap-3"><SelecteurClient key={cleSelecteur} id="clientId-devis" name="clientId" label="Client du devis" required valeur={form.clientId} onChange={client => setForm(f => ({ ...f, clientId: client?.id ?? '' }))} clientActuel={clientActuel}/><label className="text-sm font-medium">Objet<input required className="mt-1 w-full border rounded px-3 py-2" value={form.objet} onChange={e => setForm(f => ({ ...f, objet: e.target.value }))}/></label></div>
      {/* Commercial du devis (sous-lot I-1c) : un commercial ne choisit que lui-même ; un autre compte, tout commercial actif. */}
      <div className="grid md:grid-cols-2 gap-3">{commercialVerrouille(role, utilisateur?.id, form.commercialId)
        ? <p className="text-sm" data-testid="commercial-devis-verrouille"><span className="font-medium">Commercial</span> : {commercialActuel?.name ?? LIBELLE_SANS_COMMERCIAL}<span className="block text-gray-500">{MENTION_COMMERCIAL_VERROUILLE}</span></p>
        : <label className="text-sm font-medium">Commercial<select id="commercialId-devis" name="commercialId" className="mt-1 w-full border rounded px-3 py-2" value={form.commercialId} onChange={e => setForm(f => ({ ...f, commercialId: e.target.value }))}><option value="">{LIBELLE_SANS_COMMERCIAL}</option>{optionsCommercialDevis(role, utilisateur?.id ? { id: utilisateur.id, name: utilisateur.name ?? '' } : null, commerciaux, commercialActuel).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select><span className="mt-1 block text-xs font-normal text-gray-500">{AIDE_COMMERCIAL_DEVIS}</span></label>}</div>
      <div><label className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-4 h-4" checked={form.acompteExige && !sansPrixUnique} disabled={sansPrixUnique} onChange={e => setForm(f => ({ ...f, acompteExige: e.target.checked }))}/><span>Exiger un acompte avant l’ouverture du chantier</span></label>{form.abonnement && <p className="text-xs text-gray-500 mt-1">{sansPrixUnique ? 'L’acompte porte sur les prix uniques du devis : sans prix unique, aucun acompte.' : 'L’acompte porte sur les prix uniques du devis, hors abonnement.'}</p>}</div>
      <ChoixTempsPasse auTempsPasse={form.auTempsPasse} lignes={form.lignes} onChange={(auTempsPasse, lignes) => setForm(f => ({ ...f, auTempsPasse, lignes }))}/>
      {/* Ligne de main d'œuvre au jour ou à la demi-journée : pas sur un devis au temps passé (choix par défaut, à confirmer). */}
      {!form.auTempsPasse && <ChoixForfaitMainOeuvre onAjouter={ajouterLigne}/>}
      <div className="border rounded-lg p-3 bg-gray-50 space-y-2">
        <label htmlFor="recherche-catalogue-devis" className="text-sm font-medium">Ajouter depuis le catalogue</label>
        <input id="recherche-catalogue-devis" type="search" className="w-full border rounded px-3 py-2 bg-white" value={rechercheCatalogue} onChange={e => setRechercheCatalogue(e.target.value)} placeholder="Référence ou désignation d’une prestation, d’un article ou d’un équipement" aria-label="Rechercher dans le catalogue"/>
        <p className="text-xs text-gray-500">La ligne est copiée dans le devis : modifier ou retirer la fiche ensuite ne change pas ce devis.</p>
        {erreurCatalogue && <p role="alert" className="text-sm text-red-600">{erreurCatalogue}</p>}
        {fichesCatalogue && (fichesCatalogue.length === 0
          ? <p role="status" className="text-sm text-gray-500">Aucune fiche active trouvée.</p>
          : <ul aria-label="Fiches du catalogue" className="divide-y bg-white border rounded">{fichesCatalogue.map(fiche => <li key={`${fiche.famille}-${fiche.id}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm"><span className="min-w-0"><strong className="break-words">{fiche.nom}</strong> <span className="text-gray-500">· {LIBELLES_FAMILLES[fiche.famille]} · Réf. {fiche.reference} · {fmtMontantDocument(fiche.prixVenteHt)} HT{fiche.unite ? ` / ${fiche.unite}` : ''}{voitPrixAchat && fiche.prixAchatHt != null && <> · <span data-testid="prix-achat-fiche-catalogue">Prix d’achat {fmtMontantDocument(fiche.prixAchatHt)} HT</span></>}</span></span><button type="button" className="btn border shrink-0" aria-label={`Ajouter ${fiche.nom}`} onClick={() => ajouterDepuisCatalogue(fiche)}>Ajouter</button></li>)}</ul>)}
      </div>
      {/* Désignation sur toute la largeur, puis les champs chiffrés : la ligne tient dans la carte
          jusqu'à 768 px, colonne du prix d'achat prévu comprise. */}
      <div className="space-y-3">{form.lignes.map((ligne, index) => ligne.tempsPasse ? <LigneTempsPasse key={index} ligne={ligne} reglages={reglagesTempsPasse} onDesignation={valeur => updateLine(index, 'designation', valeur)} onQuantite={valeur => updateLine(index, 'quantite', valeur)}/> : ligne.forfaitMainOeuvre ? <LigneForfaitMainOeuvre key={index} ligne={ligne} onDesignation={valeur => updateLine(index, 'designation', valeur)} onQuantite={valeur => updateLine(index, 'quantite', valeur)} onRetirer={form.lignes.length > 1 || form.abonnement ? () => removeLine(index) : null}/> : <div key={index} className="space-y-2 border-b border-gray-100 pb-3"><label className="text-sm block">Désignation<input required className="mt-1 w-full border rounded px-2 py-2" value={ligne.designation} onChange={e => updateLine(index, 'designation', e.target.value)}/>{ligne.catalogueId && <span className="block text-xs text-gray-500 mt-0.5">Copiée du catalogue{ligne.reference ? ` · Réf. ${ligne.reference}` : ''}</span>}</label><div className={`grid gap-2 items-end ${voitPrixAchat ? 'md:grid-cols-[110px_80px_80px_100px_70px_100px_auto]' : 'md:grid-cols-[110px_80px_80px_100px_70px_auto]'}`}><label className="text-sm">Nature<select className="mt-1 w-full border rounded px-2 py-2" value={ligne.nature} onChange={e => updateLine(index, 'nature', e.target.value)}><option value="MAIN_OEUVRE">Main-d’œuvre</option><option value="FOURNITURE">Fourniture</option></select></label><label className="text-sm">Qté<input required type="text" inputMode="decimal" pattern={MOTIF_QUANTITE_DEVIS} title={TITRE_QUANTITE_DEVIS} className="mt-1 w-full border rounded px-2 py-2" value={ligne.quantite} onChange={e => updateLine(index, 'quantite', e.target.value)}/></label><label className="text-sm">Unité<input maxLength={40} className="mt-1 w-full border rounded px-2 py-2" value={ligne.unite ?? ''} onChange={e => updateLine(index, 'unite', e.target.value)}/></label><label className="text-sm">PU HT<input required type="text" inputMode="decimal" pattern={MOTIF_PRIX_DEVIS} title={TITRE_PRIX_DEVIS} className="mt-1 w-full border rounded px-2 py-2" value={ligne.prixUnitaireHt} onChange={e => updateLine(index, 'prixUnitaireHt', e.target.value)}/></label><label className="text-sm">TVA %<input required type="text" inputMode="decimal" pattern={MOTIF_TVA_DEVIS} title={TITRE_TVA_DEVIS} className="mt-1 w-full border rounded px-2 py-2" value={ligne.tauxTva} onChange={e => updateLine(index, 'tauxTva', e.target.value)}/></label>{voitPrixAchat && <label className="text-sm">Prix d’achat prévu<input inputMode="decimal" className="mt-1 w-full border rounded px-2 py-2" value={ligne.prixAchatUnitaireHt ?? ''} onChange={e => updateLine(index, 'prixAchatUnitaireHt', e.target.value)} placeholder="facultatif"/></label>}{(form.lignes.length > 1 || form.abonnement) && <button type="button" className="btn border" onClick={() => removeLine(index)}>Retirer</button>}</div></div>)}</div>
      {sansPrixUnique && <p className="text-sm text-gray-600" role="status">Aucune ligne à prix unique : le devis ne porte que son abonnement.</p>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-4 h-4" aria-label="Ce devis porte un abonnement" checked={!!form.abonnement} onChange={e => basculerAbonnement(e.target.checked)}/><span>Ce devis porte un abonnement</span></label>
      {form.abonnement && <AbonnementDevis key={editionId ?? 'nouveau'} saisie={form.abonnement} onChange={changerAbonnement} edition={blocEnregistre}/>}
      <div className="flex gap-2"><button type="button" className="btn border" onClick={addLine}>Ajouter une ligne</button><button disabled={saving} className="btn bg-blue-700 text-white">{saving ? 'Enregistrement…' : editionId ? 'Enregistrer le brouillon' : 'Créer le brouillon'}</button></div>
    </form>
    <section className="bg-white border rounded-xl overflow-hidden"><div className="p-5 border-b"><h2 className="font-semibold">Historique des devis</h2></div>{loading ? <p className="p-6 text-gray-500">Chargement…</p> : devis.length === 0 ? <p className="p-6 text-gray-500">Aucun devis créé.</p> : <ul className="divide-y">{devis.map(d => <li className="p-4 flex flex-col gap-3 sm:flex-row sm:justify-between sm:gap-4 sm:items-center" key={d.id}><div className="min-w-0 break-words"><p className="font-semibold">{d.numero} — {d.objet} <span className="text-sm text-gray-500">v{d.version} · {libelleStatutDevis(d.statut)}</span>{d.auTempsPasse && <span className="ml-2 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Au temps passé</span>}</p><p className="text-sm text-gray-500">{d.client.raisonSociale} · {d.abonnement && d.lignes.length === 0 ? 'Sans prix unique (abonnement seul)' : <>HT {fmtMontantDocument(d.totalHt)} · TVA {fmtMontantDocument(d.totalTva)} · TTC {fmtMontantDocument(d.totalTtc)} · <span data-testid="heures-prevues-devis">Heures prévues : {formatHeuresPrevues(d.heuresPrevues)}</span></>}</p><p className="text-sm text-gray-500" data-testid="commercial-devis">Commercial : {d.commercial?.name ?? LIBELLE_SANS_COMMERCIAL}</p>{!agit(d) && <p className="text-sm text-gray-600" data-testid="devis-autre-commercial">{MENTION_DEVIS_AUTRE_COMMERCIAL}</p>}{d.abonnement && <p className="text-sm text-gray-700" data-testid="abonnement-devis">{resumeAbonnementDevis(d.abonnement)}</p>}{mentionTempsPasse(d) && <p className="text-sm text-amber-800" data-testid="mention-temps-passe">{mentionTempsPasse(d)}</p>}{d.signature && <p className="text-sm text-blue-700">Signature client : {d.signature.signataire} le {formatCompanyDateTime(d.signature.signeLe, fuseau)} · empreinte SHA-256 conservée</p>}<CiblesDuDevis conversions={d.conversions} annule={d.statut === 'ANNULE'} litTout={litTout} gereContrats={creeContrat} gereAbonnements={gereAbonnements}/>{d.acompteExige && <p className="text-sm text-amber-700">{d.acompteRecuLe ? `Acompte de ${fmtMontantDocument(d.acompteMontant ?? 0)} constaté` : `Acompte de ${(d.tauxAcompte ?? 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} % exigé avant l’ouverture du chantier`}</p>}{d.statut === 'ANNULE' && d.motifAnnulation && <p className="text-sm text-red-700">Annulé : {d.motifAnnulation}</p>}</div><div className="flex gap-2 flex-wrap sm:justify-end"><button className="btn border flex items-center gap-2" aria-label={`PDF du devis ${d.numero} version ${d.version}`} onClick={() => void telechargerDocument(d)}><FileDown size={16}/> PDF</button>{agit(d) && !['ANNULE', 'REFUSE'].includes(d.statut) && <button className="btn border flex items-center gap-2" aria-label={`Envoyer le devis ${d.numero} version ${d.version}`} onClick={() => ouvrirEnvoi(d)}><Mail size={16}/> Envoyer</button>}{agit(d) && !d.signature && ['BROUILLON', 'ENVOYE'].includes(d.statut) && !d.conversions.length && <><button className="btn border" onClick={() => commencerEdition(d)}>Modifier</button><button className="btn border" onClick={() => ouvrirSignature(d)}>Faire signer le client</button></>}{agit(d) && d.signature && !d.conversions.length && d.statut !== 'ANNULE' && estDerniereVersion(d) && <button className="btn border" onClick={() => void creerRevision(d.id)}>Créer une révision</button>}<button className="btn border" onClick={() => void dupliquer(d)}>Dupliquer</button><button className="btn border" aria-label={`Historique des statuts du devis ${d.numero} version ${d.version}`} onClick={() => setHistoriqueId(d.id)}>Historique des statuts</button>{agit(d) && d.statut === 'BROUILLON' && <button className="btn border" onClick={() => void statut(d.id, 'ENVOYE')}>Marquer envoyé</button>}{agit(d) && d.statut === 'ENVOYE' && !d.signature && !d.conversions.length && <button className="btn border" onClick={() => void statut(d.id, 'BROUILLON')}>Repasser en brouillon</button>}{agit(d) && d.statut === 'ENVOYE' && <button className="btn border" onClick={() => void statut(d.id, 'REFUSE')}>Refuser</button>}{agit(d) && d.statut === 'ACCEPTE' && !d.conversions.length && d.acompteExige && !d.acompteRecuLe && <button className="btn border" onClick={() => void statut(d.id, 'EN_ATTENTE_ACOMPTE')}>Attendre l’acompte</button>}{d.acompteExige && !d.acompteRecuLe && d.statut !== 'ANNULE' && estAdmin && <button className="btn border" onClick={() => void constaterAcompte(d.id)}>Constater l’acompte</button>}{agit(d) && conversionsProposees(d).includes('CHANTIER') && <button className="btn border" onClick={() => void convertir(d.id)}>Ouvrir le chantier</button>}{creeIntervention && conversionsProposees(d).includes('INTERVENTION') && <button className="btn border" onClick={() => ouvrirConversion(d, 'INTERVENTION')}>Créer l’intervention</button>}{creeContrat && conversionsProposees(d).includes('CONTRAT') && <button className="btn border" onClick={() => ouvrirConversion(d, 'CONTRAT')}>Créer le contrat</button>}{gereAbonnements && conversionsProposees(d).includes('ABONNEMENT') && <button className="btn border" onClick={() => ouvrirConversion(d, 'ABONNEMENT')}>Créer l’abonnement</button>}{d.statut !== 'ANNULE' && estAdmin && <button className="btn border text-red-700" onClick={() => void annuler(d)}>Annuler</button>}</div></li>)}</ul>}</section>
  </div>;
}
