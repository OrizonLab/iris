// Validation officielle des fichiers de facture électronique d'Iris (lot FE-3a ; cadrage v2 de #1146, § 3). Lancé par
// valider-factures.mjs, dans l'image Java figée du job « Facturation électronique — validation » (ou en local, dans la même
// image) ; jamais par le serveur.
//
//   java -cp <Saxon-HE>:<xmlresolver> ValiderFactures.java --xsd <schéma> --bloquant <nom>=<xslt> … --avertissement
//     <nom>=<xslt> … --fichiers <dossier> [--temoin-invalide <fichier>]
//
// Pour chaque fichier .xml du dossier (ordre alphabétique) : validation du schéma XSD par le validateur du JDK, puis de
// chaque schematron compilé en XSLT par Saxon-HE (XSLT 2, et non saxon-js : cadrage de Nelson du 19-11-2026). Une règle
// en échec (svrl:failed-assert ou svrl:successful-report) est une erreur, sauf si son attribut flag vaut « warning » ou
// « information », ou si le schematron est déclaré --avertissement : elle est alors affichée sans faire échouer. Code de
// sortie 1 si un fichier est en erreur, si le dossier n'a aucun fichier (aucune pièce validée ne vaut pas réussite) ou si le
// témoin invalide passe (un validateur qui ne refuse rien ne prouve rien).
import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.xml.XMLConstants;
import javax.xml.transform.stream.StreamSource;
import javax.xml.validation.Schema;
import javax.xml.validation.SchemaFactory;
import javax.xml.validation.Validator;
import net.sf.saxon.s9api.Processor;
import net.sf.saxon.s9api.XPathCompiler;
import net.sf.saxon.s9api.XdmDestination;
import net.sf.saxon.s9api.XdmItem;
import net.sf.saxon.s9api.XdmNode;
import net.sf.saxon.s9api.XsltCompiler;
import net.sf.saxon.s9api.XsltExecutable;
import net.sf.saxon.s9api.XsltTransformer;
import org.xml.sax.ErrorHandler;
import org.xml.sax.SAXParseException;

public class ValiderFactures {
  record Regle(String nom, XsltExecutable xslt, boolean bloquant) {}

  public static void main(String[] args) throws Exception {
    String xsd = null, fichiers = null, temoin = null;
    Map<String, String> bloquants = new LinkedHashMap<>(), avertissements = new LinkedHashMap<>();
    for (int i = 0; i < args.length; i += 2) {
      String option = args[i], valeur = i + 1 < args.length ? args[i + 1] : null;
      if (valeur == null) throw new IllegalArgumentException("valeur manquante après " + option);
      switch (option) {
        case "--xsd" -> xsd = valeur;
        case "--fichiers" -> fichiers = valeur;
        case "--temoin-invalide" -> temoin = valeur;
        case "--bloquant", "--avertissement" -> {
          int egal = valeur.indexOf('=');
          if (egal <= 0) throw new IllegalArgumentException(option + " attend <nom>=<xslt>");
          (option.equals("--bloquant") ? bloquants : avertissements).put(valeur.substring(0, egal), valeur.substring(egal + 1));
        }
        default -> throw new IllegalArgumentException("option inconnue : " + option);
      }
    }
    if (xsd == null || fichiers == null || bloquants.isEmpty()) throw new IllegalArgumentException("--xsd, --fichiers et au moins un --bloquant sont exigés");

    SchemaFactory usine = SchemaFactory.newInstance(XMLConstants.W3C_XML_SCHEMA_NS_URI);
    Schema schema = usine.newSchema(new File(xsd));
    Processor saxon = new Processor(false);
    XsltCompiler compilateur = saxon.newXsltCompiler();
    List<Regle> regles = new ArrayList<>();
    for (var e : bloquants.entrySet()) regles.add(new Regle(e.getKey(), compilateur.compile(new StreamSource(new File(e.getValue()))), true));
    for (var e : avertissements.entrySet()) regles.add(new Regle(e.getKey(), compilateur.compile(new StreamSource(new File(e.getValue()))), false));
    XPathCompiler xpath = saxon.newXPathCompiler();
    xpath.declareNamespace("svrl", "http://purl.oclc.org/dsdl/svrl");

    File[] liste = new File(fichiers).listFiles((dossier, nom) -> nom.endsWith(".xml"));
    if (liste == null) liste = new File[0];
    Arrays.sort(liste);
    int enErreur = 0;
    for (File fichier : liste) {
      List<String> erreurs = valider(fichier, schema, regles, saxon, xpath, true);
      if (!erreurs.isEmpty()) enErreur++;
    }
    boolean echec = false;
    System.out.printf("%n%d fichier(s) validé(s), %d en erreur.%n", liste.length, enErreur);
    if (liste.length == 0) { System.out.println("ÉCHEC : aucun fichier à valider dans " + fichiers + " (aucune pièce validée ne vaut pas réussite)."); echec = true; }
    if (enErreur > 0) echec = true;
    if (temoin != null) {
      List<String> erreursTemoin = valider(new File(temoin), schema, regles, saxon, xpath, false);
      if (erreursTemoin.isEmpty()) { System.out.println("ÉCHEC : le témoin invalide " + temoin + " passe la validation."); echec = true; }
      else System.out.printf("Témoin invalide refusé comme attendu (%d erreur(s), dont %s).%n", erreursTemoin.size(), erreursTemoin.get(0));
    }
    System.exit(echec ? 1 : 0);
  }

  static List<String> valider(File fichier, Schema schema, List<Regle> regles, Processor saxon, XPathCompiler xpath, boolean afficher) throws Exception {
    List<String> erreurs = new ArrayList<>(), avertissements = new ArrayList<>();
    Validator validateur = schema.newValidator();
    validateur.setErrorHandler(new ErrorHandler() {
      public void warning(SAXParseException e) { avertissements.add("XSD ligne " + e.getLineNumber() + " : " + e.getMessage()); }
      public void error(SAXParseException e) { erreurs.add("XSD ligne " + e.getLineNumber() + " : " + e.getMessage()); }
      public void fatalError(SAXParseException e) { erreurs.add("XSD ligne " + e.getLineNumber() + " : " + e.getMessage()); }
    });
    try { validateur.validate(new StreamSource(fichier)); } catch (SAXParseException e) { /* déjà noté */ }
    if (erreurs.isEmpty()) {
      XdmNode document = saxon.newDocumentBuilder().build(fichier);
      for (Regle regle : regles) {
        XsltTransformer transformation = regle.xslt().load();
        transformation.setInitialContextNode(document);
        XdmDestination svrl = new XdmDestination();
        transformation.setDestination(svrl);
        transformation.transform();
        for (XdmItem echec : xpath.evaluate("//svrl:failed-assert | //svrl:successful-report", svrl.getXdmNode())) {
          XdmNode noeud = (XdmNode) echec;
          String id = noeud.getAttributeValue(new net.sf.saxon.s9api.QName("id"));
          String drapeau = noeud.getAttributeValue(new net.sf.saxon.s9api.QName("flag"));
          String texte = xpath.evaluate("normalize-space(string(svrl:text))", noeud).toString();
          String ligne = regle.nom() + " " + (id == null ? "?" : id) + " : " + texte;
          boolean avertissement = !regle.bloquant() || "warning".equals(drapeau) || "information".equals(drapeau);
          (avertissement ? avertissements : erreurs).add(ligne);
        }
      }
    }
    if (afficher) {
      System.out.println((erreurs.isEmpty() ? "VALIDE   " : "INVALIDE ") + fichier.getName());
      for (String e : erreurs) System.out.println("  erreur : " + e);
      for (String a : avertissements) System.out.println("  avertissement : " + a);
    }
    return erreurs;
  }
}
