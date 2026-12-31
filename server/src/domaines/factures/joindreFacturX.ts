// Pièce jointe et métadonnées XMP du Factur-X (lot FE-3b ; cadrage, commentaire 8253494251 de #1146). Le fichier CII de FE-3a
// (./fichierCii.ts) est joint sous le nom que fixe Factur-X, et le XMP déclare le profil, avec le schéma d'extension que
// PDF/A exige pour un espace de noms hors de sa liste. Valeurs de la spécification Factur-X (traduction de norme, gardée dans le
// code) : nom « factur-x.xml », type INVOICE, version 1.0 de l'espace de noms, niveau « EN 16931 » (profil de FE-3a, BT-24).
// Relation du fichier joint : « Alternative », le XML et le PDF portant la même facture (à confirmer par l'avis de
// l'expert-comptable sur FE-3b).
export const NOM_FICHIER_FACTURX = 'factur-x.xml';
export const RELATION_FACTURX = 'Alternative';
export const NIVEAU_FACTURX = 'EN 16931';
const ESPACE_FX = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#';

const propriete = (nom: string, description: string) =>
  `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${nom}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType>`
  + `<pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${description}</pdfaProperty:description></rdf:li>`;

export const XMP_FACTURX = [
  '<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">',
  '<pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">',
  '<pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>',
  `<pdfaSchema:namespaceURI>${ESPACE_FX}</pdfaSchema:namespaceURI>`,
  '<pdfaSchema:prefix>fx</pdfaSchema:prefix>',
  '<pdfaSchema:property><rdf:Seq>',
  propriete('DocumentFileName', 'The name of the embedded XML document'),
  propriete('DocumentType', 'The type of the hybrid document in capital letters, e.g. INVOICE or ORDER'),
  propriete('Version', 'The actual version of the standard applying to the embedded XML document'),
  propriete('ConformanceLevel', 'The conformance level of the embedded XML document'),
  '</rdf:Seq></pdfaSchema:property>',
  '</rdf:li></rdf:Bag></pdfaExtension:schemas>',
  '</rdf:Description>',
  `<rdf:Description rdf:about="" xmlns:fx="${ESPACE_FX}">`,
  `<fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>${NOM_FICHIER_FACTURX}</fx:DocumentFileName>`,
  `<fx:Version>1.0</fx:Version><fx:ConformanceLevel>${NIVEAU_FACTURX}</fx:ConformanceLevel>`,
  '</rdf:Description>',
].join('');

export function joindreFacturX(pdf: PDFKit.PDFDocument, xml: string, date: Date): void {
  pdf.file(Buffer.from(xml, 'utf8'), {
    name: NOM_FICHIER_FACTURX, type: 'text/xml', description: 'Factur-X', relationship: RELATION_FACTURX,
    creationDate: date, modifiedDate: date,
  } as PDFKit.Mixins.PDFAttachmentOptions);
  pdf.appendXML(XMP_FACTURX);
}
