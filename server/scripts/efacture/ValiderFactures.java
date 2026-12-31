// Validation officielle des fichiers de facture électronique d'Iris (lot FE-3a ; cadrage v2 de #1146, § 3). Deux modes, un
// seul jugement (lot FE-3c-1 ; précisions du cadrage de FE-3c, versions 1 et 2, c. 8257231683 et 8257512119 de #1146) :
//
// - en ligne de commande, lancé par valider-factures.mjs dans l'image Java figée du job « Facturation électronique —
//   validation » (ou en local) :
//   java -cp <Saxon-HE>:<xmlresolver> ValiderFactures.java --xsd <schéma> --bloquant <nom>=<xslt> … --avertissement
//     <nom>=<xslt> … --fichiers <dossier> [--temoin-invalide <fichier> …]
// - en service HTTP (`--service <port>` au lieu de `--fichiers`), dans le conteneur `efacture-validateur` de
//   docker-compose.yml (./Dockerfile.validateur), que le serveur d'Iris appellera à l'émission (FE-3c-2) :
//   GET /sante : 200 quand le schéma et les schematrons sont compilés ;
//   POST /valider : corps XML CII (10 Mio au plus, sinon 413), validé tel quel et dans sa variante portant la note BAR
//   « B2B » (N-FE3-1 de l'avis sur le cadrage, comme la CI ; la variante est jugée même quand le fichier est en échec,
//   lot FE-3c-2, P-1152-1 : la liste des règles d'une facture d'origine sert à la règle des avoirs) ; réponse JSON { valide, erreurs, avertissements,
//   referentiels }, chaque constat portant sa règle (identifiant du schematron, ou « XSD »), son message et sa variante.
//   Le service ne garde rien et n'écrit dans son journal aucun contenu de facture. Ses arguments, dans l'image, sont
//   écrits par `valider-factures.mjs --referentiels-seulement` (service.args).
//
// Pour chaque fichier : validation du schéma XSD par le validateur du JDK, puis de chaque schematron compilé en XSLT par
// Saxon-HE (XSLT 2, et non saxon-js : cadrage de Nelson du 19-11-2026). Une règle en échec (svrl:failed-assert ou
// svrl:successful-report) est une erreur, sauf si son attribut flag vaut « warning » ou « information », ou si le
// schematron est déclaré --avertissement : elle est alors rendue sans faire échouer. Un document qui déclare un DOCTYPE est
// refusé (règle « XSD »), et aucune ressource externe n'est lue (#1148, droits N3). En ligne de commande : code de sortie 1
// si un fichier est en erreur, si le dossier n'a aucun fichier (aucune pièce validée ne vaut pas réussite) ou si le témoin
// invalide passe (un validateur qui ne refuse rien ne prouve rien).
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import javax.xml.XMLConstants;
import javax.xml.parsers.SAXParserFactory;
import javax.xml.transform.Source;
import javax.xml.transform.sax.SAXSource;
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
import org.xml.sax.InputSource;
import org.xml.sax.SAXParseException;
import org.xml.sax.XMLReader;

public class ValiderFactures {
  record Regle(String nom, XsltExecutable xslt, boolean bloquant) {}
  // Constat d'une validation : règle (identifiant du schematron, ou « XSD »), schematron qui l'a rendue (vide pour le
  // schéma), texte officiel, et variante du document (« fichier » ou « note-bar-b2b »).
  record Constat(String regle, String source, String message, String variante) {
    String ligne() { return (source.isEmpty() ? "XSD" : source + " " + regle) + " : " + message; }
  }
  record Resultat(List<Constat> erreurs, List<Constat> avertissements) {}
  record Validateur(Schema schema, List<Regle> regles, Processor saxon, XPathCompiler xpath) {}

  // Note BAR « B2B » insérée avant la fin de l'en-tête du document (même texte que NOTE_BAR_B2B de valider-factures.mjs).
  static final String NOTE_BAR_B2B = "<ram:IncludedNote><ram:Content>B2B</ram:Content><ram:SubjectCode>BAR</ram:SubjectCode></ram:IncludedNote>";
  static final int TAILLE_MAX = 10 * 1024 * 1024;
  static final Pattern DOCTYPE = Pattern.compile("<!DOCTYPE", Pattern.CASE_INSENSITIVE);

  public static void main(String[] args) throws Exception {
    String xsd = null, fichiers = null, referentiels = "";
    List<String> temoins = new ArrayList<>();
    Integer port = null;
    Map<String, String> bloquants = new LinkedHashMap<>(), avertissements = new LinkedHashMap<>();
    for (int i = 0; i < args.length; i += 2) {
      String option = args[i], valeur = i + 1 < args.length ? args[i + 1] : null;
      if (valeur == null) throw new IllegalArgumentException("valeur manquante après " + option);
      switch (option) {
        case "--xsd" -> xsd = valeur;
        case "--fichiers" -> fichiers = valeur;
        case "--temoin-invalide" -> temoins.add(valeur);
        case "--service" -> port = Integer.parseInt(valeur);
        case "--referentiels" -> referentiels = valeur;
        case "--bloquant", "--avertissement" -> {
          int egal = valeur.indexOf('=');
          if (egal <= 0) throw new IllegalArgumentException(option + " attend <nom>=<xslt>");
          (option.equals("--bloquant") ? bloquants : avertissements).put(valeur.substring(0, egal), valeur.substring(egal + 1));
        }
        default -> throw new IllegalArgumentException("option inconnue : " + option);
      }
    }
    if (xsd == null || bloquants.isEmpty() || (fichiers == null) == (port == null)) throw new IllegalArgumentException("--xsd, au moins un --bloquant, et --fichiers ou --service (l'un des deux) sont exigés");
    Validateur v = compiler(xsd, bloquants, avertissements);
    if (port != null) { servir(v, port, referentiels); return; }

    File[] liste = new File(fichiers).listFiles((dossier, nom) -> nom.endsWith(".xml"));
    if (liste == null) liste = new File[0];
    Arrays.sort(liste);
    int enErreur = 0;
    for (File fichier : liste) {
      Resultat r = valider(Files.readAllBytes(fichier.toPath()), v, "fichier");
      if (!r.erreurs().isEmpty()) enErreur++;
      System.out.println((r.erreurs().isEmpty() ? "VALIDE   " : "INVALIDE ") + fichier.getName());
      for (Constat e : r.erreurs()) System.out.println("  erreur : " + e.ligne());
      for (Constat a : r.avertissements()) System.out.println("  avertissement : " + a.ligne());
    }
    boolean echec = false;
    System.out.printf("%n%d fichier(s) validé(s), %d en erreur.%n", liste.length, enErreur);
    if (liste.length == 0) { System.out.println("ÉCHEC : aucun fichier à valider dans " + fichiers + " (aucune pièce validée ne vaut pas réussite)."); echec = true; }
    if (enErreur > 0) echec = true;
    for (String temoin : temoins) {
      List<Constat> erreursTemoin = valider(Files.readAllBytes(new File(temoin).toPath()), v, "fichier").erreurs();
      if (erreursTemoin.isEmpty()) { System.out.println("ÉCHEC : le témoin invalide " + temoin + " passe la validation."); echec = true; }
      else System.out.printf("Témoin invalide refusé comme attendu (%d erreur(s), dont %s).%n", erreursTemoin.size(), erreursTemoin.get(0).ligne());
    }
    System.exit(echec ? 1 : 0);
  }

  static Validateur compiler(String xsd, Map<String, String> bloquants, Map<String, String> avertissements) throws Exception {
    SchemaFactory usine = SchemaFactory.newInstance(XMLConstants.W3C_XML_SCHEMA_NS_URI);
    Schema schema = usine.newSchema(new File(xsd));
    Processor saxon = new Processor(false);
    XsltCompiler compilateur = saxon.newXsltCompiler();
    List<Regle> regles = new ArrayList<>();
    for (var e : bloquants.entrySet()) regles.add(new Regle(e.getKey(), compilateur.compile(new StreamSource(new File(e.getValue()))), true));
    for (var e : avertissements.entrySet()) regles.add(new Regle(e.getKey(), compilateur.compile(new StreamSource(new File(e.getValue()))), false));
    XPathCompiler xpath = saxon.newXPathCompiler();
    xpath.declareNamespace("svrl", "http://purl.oclc.org/dsdl/svrl");
    return new Validateur(schema, regles, saxon, xpath);
  }

  // Lecture sans DOCTYPE ni entité externe, pour le schéma comme pour Saxon.
  static Source source(byte[] octets) throws Exception {
    SAXParserFactory usine = SAXParserFactory.newInstance();
    usine.setNamespaceAware(true);
    usine.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
    usine.setFeature("http://xml.org/sax/features/external-general-entities", false);
    usine.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
    XMLReader lecteur = usine.newSAXParser().getXMLReader();
    return new SAXSource(lecteur, new InputSource(new ByteArrayInputStream(octets)));
  }

  static Resultat valider(byte[] octets, Validateur v, String variante) throws Exception {
    List<Constat> erreurs = new ArrayList<>(), avertissements = new ArrayList<>();
    if (DOCTYPE.matcher(new String(octets, StandardCharsets.UTF_8)).find()) {
      erreurs.add(new Constat("XSD", "", "Document refusé : un DOCTYPE est déclaré.", variante));
      return new Resultat(erreurs, avertissements);
    }
    Validator validateur = v.schema().newValidator();
    validateur.setProperty(XMLConstants.ACCESS_EXTERNAL_DTD, "");
    validateur.setProperty(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
    validateur.setErrorHandler(new ErrorHandler() {
      public void warning(SAXParseException e) { avertissements.add(new Constat("XSD", "", "ligne " + e.getLineNumber() + " : " + e.getMessage(), variante)); }
      public void error(SAXParseException e) { erreurs.add(new Constat("XSD", "", "ligne " + e.getLineNumber() + " : " + e.getMessage(), variante)); }
      public void fatalError(SAXParseException e) { erreurs.add(new Constat("XSD", "", "ligne " + e.getLineNumber() + " : " + e.getMessage(), variante)); }
    });
    try { validateur.validate(source(octets)); } catch (SAXParseException e) { /* déjà noté */ }
    if (erreurs.isEmpty()) {
      XdmNode document = v.saxon().newDocumentBuilder().build(source(octets));
      for (Regle regle : v.regles()) {
        XsltTransformer transformation = regle.xslt().load();
        transformation.setInitialContextNode(document);
        // Le rapporteur par défaut de Saxon écrirait le message d'une erreur XSLT, qui peut citer une valeur de la facture.
        transformation.setErrorReporter(erreur -> { });
        XdmDestination svrl = new XdmDestination();
        transformation.setDestination(svrl);
        transformation.transform();
        for (XdmItem echec : v.xpath().evaluate("//svrl:failed-assert | //svrl:successful-report", svrl.getXdmNode())) {
          XdmNode noeud = (XdmNode) echec;
          String id = noeud.getAttributeValue(new net.sf.saxon.s9api.QName("id"));
          String drapeau = noeud.getAttributeValue(new net.sf.saxon.s9api.QName("flag"));
          String texte = v.xpath().evaluate("normalize-space(string(svrl:text))", noeud).toString();
          Constat constat = new Constat(id == null ? "?" : id, regle.nom(), texte, variante);
          boolean avertissement = !regle.bloquant() || "warning".equals(drapeau) || "information".equals(drapeau);
          (avertissement ? avertissements : erreurs).add(constat);
        }
      }
    }
    return new Resultat(erreurs, avertissements);
  }

  // Document et sa variante à note BAR, toujours jugée (lot FE-3c-2, P-1152-1) ; sans fin d'en-tête, la variante n'existe
  // pas : seul le document est jugé.
  static Resultat validerAvecVariante(byte[] octets, Validateur v) throws Exception {
    Resultat r = valider(octets, v, "fichier");
    String xml = new String(octets, StandardCharsets.UTF_8);
    String fin = "</rsm:ExchangedDocument>";
    if (!xml.contains(fin)) return r;
    Resultat bar = valider(xml.replaceFirst(Pattern.quote(fin), NOTE_BAR_B2B + fin).getBytes(StandardCharsets.UTF_8), v, "note-bar-b2b");
    List<Constat> erreurs = new ArrayList<>(r.erreurs()), avertissements = new ArrayList<>(r.avertissements());
    erreurs.addAll(bar.erreurs());
    avertissements.addAll(bar.avertissements());
    return new Resultat(erreurs, avertissements);
  }

  static void servir(Validateur v, int port, String referentiels) throws IOException {
    HttpServer serveur = HttpServer.create(new InetSocketAddress(port), 0);
    serveur.setExecutor(Executors.newFixedThreadPool(4));
    serveur.createContext("/sante", echange -> {
      if (!echange.getRequestURI().getPath().equals("/sante")) { repondre(echange, 404, "{\"erreur\":\"introuvable\"}"); return; }
      if (!echange.getRequestMethod().equals("GET")) { repondre(echange, 405, "{\"erreur\":\"méthode non admise\"}"); return; }
      repondre(echange, 200, "{\"etat\":\"pret\",\"referentiels\":" + json(referentiels) + "}");
    });
    serveur.createContext("/valider", echange -> {
      try {
        // Un contexte du JDK répond à tout chemin qui commence par le sien : seul /valider est servi.
        if (!echange.getRequestURI().getPath().equals("/valider")) { repondre(echange, 404, "{\"erreur\":\"introuvable\"}"); return; }
        if (!echange.getRequestMethod().equals("POST")) { repondre(echange, 405, "{\"erreur\":\"méthode non admise\"}"); return; }
        byte[] corps = lire(echange.getRequestBody());
        if (corps == null) { repondre(echange, 413, "{\"erreur\":\"document de plus de 10 Mo\"}"); return; }
        Resultat r = validerAvecVariante(corps, v);
        repondre(echange, 200, "{\"valide\":" + r.erreurs().isEmpty() + ",\"erreurs\":" + constats(r.erreurs()) + ",\"avertissements\":" + constats(r.avertissements()) + ",\"referentiels\":" + json(referentiels) + "}");
      } catch (Exception e) {
        // Aucun contenu de facture au journal : la seule classe de l'erreur.
        System.err.println("validation impossible : " + e.getClass().getSimpleName());
        repondre(echange, 500, "{\"erreur\":\"validation impossible\"}");
      }
    });
    serveur.start();
    System.out.println("Service de validation prêt sur le port " + port + " (" + referentiels + ").");
  }

  static byte[] lire(InputStream entree) throws IOException {
    byte[] octets = entree.readNBytes(TAILLE_MAX + 1);
    return octets.length > TAILLE_MAX ? null : octets;
  }

  static void repondre(HttpExchange echange, int statut, String json) throws IOException {
    byte[] octets = json.getBytes(StandardCharsets.UTF_8);
    echange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
    echange.sendResponseHeaders(statut, octets.length);
    try (OutputStream sortie = echange.getResponseBody()) { sortie.write(octets); }
  }

  static String constats(List<Constat> liste) {
    StringBuilder b = new StringBuilder("[");
    for (Constat c : liste) {
      if (b.length() > 1) b.append(',');
      b.append("{\"regle\":").append(json(c.regle())).append(",\"source\":").append(json(c.source())).append(",\"message\":").append(json(c.message())).append(",\"variante\":").append(json(c.variante())).append('}');
    }
    return b.append(']').toString();
  }

  static String json(String texte) {
    StringBuilder b = new StringBuilder("\"");
    for (char c : texte.toCharArray()) {
      switch (c) {
        case '"' -> b.append("\\\"");
        case '\\' -> b.append("\\\\");
        case '\n' -> b.append("\\n");
        case '\r' -> b.append("\\r");
        case '\t' -> b.append("\\t");
        default -> { if (c < 0x20) b.append(String.format("\\u%04x", (int) c)); else b.append(c); }
      }
    }
    return b.append('"').toString();
  }
}
