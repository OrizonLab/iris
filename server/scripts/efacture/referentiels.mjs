// Référentiels officiels de la validation des fichiers de facture électronique (lot FE-3a ; cadrage v2 de #1146, § 1 :
// « Chaque artefact est figé à son étiquette, avec son empreinte sha256 »). Téléchargés par valider-factures.mjs dans
// server/.cache-efacture/ (hors dépôt), vérifiés par leur empreinte avant chaque usage : un fichier du cache qui diffère est
// retéléchargé, et un téléchargement qui diffère arrête tout.
// Versions vérifiées le 31-12-2026 ; tout changement de version passe par une PR qui met à jour l'URL et l'empreinte.
//
// - Image : eclipse-temurin:21-jdk-noble, figée par l'empreinte de son index (21-12-2026). Un JDK, et non un JRE : le
//   validateur est un fichier source Java lancé sans compilation préalable.
// - Saxon-HE 13.1 (Mozilla Public License 2.0) et sa dépendance xmlresolver 6.1.0 (Apache 2.0), depuis Maven Central :
//   XSLT 2 des schematrons compilés (cadrage de Nelson du 19-11-2026 : validateurs officiels, et non saxon-js).
// - EN 16931, règles de la syntaxe CII : ConnectingEurope/eInvoicing-EN16931, étiquette validation-1.3.17 (EUPL 1.2).
// - France_RFE (FNFE-MPE, Apache 2.0), étiquette v1.4.0.04 : schéma XSD de Factur-X 1.09.2 profil EN 16931, schematron
//   Factur-X EN 16931, règles EN 16931 1.3.16 jointes au paquet (validées aussi tant que le paquet ne suit pas la 1.3.17),
//   règles françaises BR-FR (erreurs) et leur pendant d'avertissements.
// Factur-X 1.10 (entrée en vigueur annoncée au 04-01-2027) : ses artefacts s'obtiennent contre une adresse électronique (réserve V-FE3-2) ;
// ils s'ajouteront ici une fois obtenus.

export const IMAGE = 'eclipse-temurin@sha256:94b1944cddd1829ecf6adec6f7b0dd9eb8727320d91309cf053ee9429baf5630';
// Même contenu, adressé par la même empreinte, si le registre Docker Hub refuse le tirage (« toomanyrequests »).
export const IMAGE_MIROIR = 'mirror.gcr.io/library/eclipse-temurin@sha256:94b1944cddd1829ecf6adec6f7b0dd9eb8727320d91309cf053ee9429baf5630';
// veraPDF 1.30.4 (lot FE-3b), image officielle du projet veraPDF, figée par l'empreinte de son index (amd64 et arm64) : valide le
// PDF/A-3b de chaque Factur-X. Licence GPL-3.0-or-later ou MPL-2.0 : outil de CI, ni distribué ni lié à Iris. Le miroir ne sert
// que si Docker Hub refuse le tirage, à la même empreinte.
export const VERAPDF_IMAGE = 'verapdf/cli@sha256:63368707c56282f201d51c04b6697e0f25ba80fae48a855955cecb31512f2d88';
export const VERAPDF_IMAGE_MIROIR = 'mirror.gcr.io/verapdf/cli@sha256:63368707c56282f201d51c04b6697e0f25ba80fae48a855955cecb31512f2d88';

const MAVEN = 'https://repo1.maven.org/maven2';
const EN16931 = 'https://raw.githubusercontent.com/ConnectingEurope/eInvoicing-EN16931/d0dea7300c2ad60d50af4a4f31e122fdbf7c0ed3';
const FRFE = 'https://raw.githubusercontent.com/fnfempe/France_RFE/97ba0f3d4ef2abed5780e9490d5c3a2be832ab1d/FNFE_RFE_INVOICE';
const FX_XSD = `${FRFE}/Factur-X/EN16931/1xsd`;
const FX_XSLT = `${FRFE}/Factur-X/EN16931/2xslt`;

// `fichier` : chemin dans le cache ; les fichiers d'un même schéma ou d'un même schematron partagent un dossier, pour que
// leurs inclusions relatives se résolvent.
export const FICHIERS = [
  { fichier: 'outils/Saxon-HE-13.1.jar', url: `${MAVEN}/net/sf/saxon/Saxon-HE/13.1/Saxon-HE-13.1.jar`, sha256: '91986ee8d80c4bafce10decfff01e618c00bd6368f0103da59b2b88b19cf75d3' },
  { fichier: 'outils/xmlresolver-6.1.0.jar', url: `${MAVEN}/org/xmlresolver/xmlresolver/6.1.0/xmlresolver-6.1.0.jar`, sha256: 'bf787a469cfc591e3a896dc8ef388c2c8bce11500cc7d37aed16113728382033' },
  { fichier: 'facturx-1.09.2-xsd/Factur-X_EN16931.xsd', url: `${FX_XSD}/Factur-X_EN16931.xsd`, sha256: 'cb98b34e59398fcd8d48f29963a3fd6f4c49af9a8307569f4a1ced634f1aa885' },
  { fichier: 'facturx-1.09.2-xsd/Factur-X_1.09.2_EN16931_urn_un_unece_uncefact_data_standard_QualifiedDataType_100.xsd', url: `${FX_XSD}/Factur-X_1.09.2_EN16931_urn_un_unece_uncefact_data_standard_QualifiedDataType_100.xsd`, sha256: '4bd1753b1f078ecc50468ec90e505a63a72c6c1f2449a893f37c72a2e933fe04' },
  { fichier: 'facturx-1.09.2-xsd/Factur-X_1.09.2_EN16931_urn_un_unece_uncefact_data_standard_ReusableAggregateBusinessInformationEntity_100.xsd', url: `${FX_XSD}/Factur-X_1.09.2_EN16931_urn_un_unece_uncefact_data_standard_ReusableAggregateBusinessInformationEntity_100.xsd`, sha256: 'd6bf8e38c3d5595c670655ccb7ee89655ae244943aaf09a31758160caabc7894' },
  { fichier: 'facturx-1.09.2-xsd/Factur-X_1.09.2_EN16931_urn_un_unece_uncefact_data_standard_UnqualifiedDataType_100.xsd', url: `${FX_XSD}/Factur-X_1.09.2_EN16931_urn_un_unece_uncefact_data_standard_UnqualifiedDataType_100.xsd`, sha256: '60ee4d11da40c7ec42a4da1fb77b5d7bbffcdce42afd863fcd9da9334765315c' },
  { fichier: 'en16931-1.3.17/EN16931-CII-validation.xslt', url: `${EN16931}/cii/xslt/EN16931-CII-validation.xslt`, sha256: '0757f07909938b1b297b8356ab7b66406c89f1b342325385d6a2def998c817f0' },
  { fichier: 'en16931-1.3.16/EN16931-CII-validation.xslt', url: `${FRFE}/CII/EN16931/2xslt/EN16931-CII-validation.xslt`, sha256: '0b234dea2bbfee739b7761e607a992c17fab88773014ef56355b6158cfb1cc53' },
  { fichier: 'facturx-1.09.2-xslt/FACTUR-X_EN16931.xslt', url: `${FX_XSLT}/FACTUR-X_EN16931.xslt`, sha256: '67f03050e3add4c83dc93de36e4501f6a11aae1ac790b3f9558feb0581019bcb' },
  { fichier: 'facturx-1.09.2-xslt/FACTUR-X_EN16931_codedb.xml', url: `${FX_XSLT}/FACTUR-X_EN16931_codedb.xml`, sha256: '70339a41d71b02bb97683f8eea04acbd764e077a88a446b32860d89c3351b62f' },
  { fichier: 'br-fr-1.4.0.04/BR-FR-Flux2-Schematron-CII.xslt', url: `${FX_XSLT}/BR-FR-Flux2-Schematron-CII.xslt`, sha256: '02c9b97965438c1f587269a07daa5191b15efd3408f913b57bd35570f439ef10' },
  { fichier: 'br-fr-1.4.0.04/BR-FR-Flux2-Schematron-CII_WARNING.xslt', url: `${FX_XSLT}/BR-FR-Flux2-Schematron-CII_WARNING.xslt`, sha256: 'cc76195015e9f2ef522ac303b8fb6521f1b7ce40852bd280bd1f55c211a8c026' },
];

export const CLASSPATH = ['outils/Saxon-HE-13.1.jar', 'outils/xmlresolver-6.1.0.jar'];
export const XSD = 'facturx-1.09.2-xsd/Factur-X_EN16931.xsd';
// Une règle en échec d'un schematron bloquant fait échouer le fichier (sauf drapeau « warning ») ; celles des
// avertissements sont affichées sans le faire échouer.
export const BLOQUANTS = {
  'EN16931-1.3.17': 'en16931-1.3.17/EN16931-CII-validation.xslt',
  'EN16931-1.3.16': 'en16931-1.3.16/EN16931-CII-validation.xslt',
  'Factur-X-1.09.2': 'facturx-1.09.2-xslt/FACTUR-X_EN16931.xslt',
  'BR-FR-1.4.0.04': 'br-fr-1.4.0.04/BR-FR-Flux2-Schematron-CII.xslt',
};
export const AVERTISSEMENTS = {
  'BR-FR-1.4.0.04-avertissements': 'br-fr-1.4.0.04/BR-FR-Flux2-Schematron-CII_WARNING.xslt',
};
