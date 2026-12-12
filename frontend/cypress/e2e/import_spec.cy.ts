describe("Import CSV/Excel - Colonnes COD, Fee et Axe éditables (Priorité 10)", () => {
  beforeEach(() => {
    cy.intercept("GET", "**/master/axes*", {
      statusCode: 200,
      body: [
        { code: "AXE_CENTRE_1", libelle: "Axe Centre 1", type_axe: "URBAIN", tarif_livraison: 3000 },
        { code: "AXE_NORD", libelle: "Axe Nord", type_axe: "URBAIN", tarif_livraison: 4500 },
      ],
    }).as("getAxes");

    cy.intercept("GET", "**/vendors*", {
      statusCode: 200,
      body: [{ id: 1, nom: "Boutique Test", type_expediteur: "CYBERMARCHAND" }],
    }).as("getVendors");

    cy.intercept("POST", "**/parcels/batch", {
      statusCode: 200,
      body: [{ id: 101, tracking_number: "BDR-001" }],
    }).as("batchImport");

    cy.visit("/import");
    cy.wait(["@getAxes", "@getVendors"]);
    cy.get('input[placeholder*="Donneur d\'ordre"]').type("Boutique Test").blur();
  });

  it("remplit cod=0 et fee depuis l'axe, permet de modifier axe/cod/fee avant enregistrement", () => {
    const csvContent = "nom,telephone,adresse,cod,fee\nJean Rakoto,0341234567,Analakely,,\n";

    cy.get('input[type="file"]').selectFile(
      {
        contents: Cypress.Buffer.from(csvContent, "utf-8"),
        fileName: "test_import.csv",
        mimeType: "text/csv",
      },
      { force: true }
    );

    // Vérifier cod = 0 et fee = 3000 (tarif_livraison de AXE_CENTRE_1)
    cy.get("tbody tr").first().within(() => {
      cy.get("select").should("have.value", "AXE_CENTRE_1");
      cy.get('input[type="number"]').eq(0).should("have.value", "0");
      cy.get('input[type="number"]').eq(1).should("have.value", "3000");

      // Changer d'axe -> fee passe à 4500
      cy.get("select").select("AXE_NORD");
      cy.get('input[type="number"]').eq(1).should("have.value", "4500");

      // Modifier cod et fee manuellement
      cy.get('input[type="number"]').eq(0).type("{selectall}25000");
      cy.get('input[type="number"]').eq(1).type("{selectall}5000");
      // Le total à encaisser est dans une cellule de la ligne (pas forcément la dernière)
      cy.contains("td", /30\s*000\s*Ar/).should("exist");
    });

    // Valider l'importation et vérifier le payload envoyé
    cy.contains("button", "Valider l'Importation").click();
    cy.wait("@batchImport").its("request.body").should((body) => {
      const parcels = Array.isArray(body) ? body : body.parcels;
      expect(parcels).to.have.length(1);
      expect(parcels[0].axis).to.eq("AXE_NORD");
      expect(parcels[0].merchandise_amount).to.eq(25000);
      expect(parcels[0].delivery_fee).to.eq(5000);
    });

    // Vérifier que la page d'import est vidée et n'affiche que le message réussi
    cy.get('[data-testid="import-success-alert"]').should("be.visible");
    cy.contains("Importation réussie").should("be.visible");
    cy.contains("BDR-001").should("be.visible");
    cy.contains("Prévisualisation des Données Ingestées").should("not.exist");

    // Bouton nouvelle importation réinitialise la page
    cy.get('[data-testid="new-import-btn"]').click();
    cy.get('[data-testid="import-success-alert"]').should("not.exist");
    cy.contains("Importation & Reconnaissance de Colis").should("be.visible");
  });

  it("affiche uniquement le message d'échec si la validation de colis échoue", () => {
    cy.intercept("POST", "**/parcels/batch", {
      statusCode: 500,
      body: { detail: "Erreur serveur lors de la validation du lot" },
    }).as("batchImportError");

    const csvContent = "nom,telephone,adresse,cod,fee\nJean Rakoto,0341234567,Analakely,10000,3000\n";

    cy.get('input[type="file"]').selectFile(
      {
        contents: Cypress.Buffer.from(csvContent, "utf-8"),
        fileName: "test_error_import.csv",
        mimeType: "text/csv",
      },
      { force: true }
    );

    cy.contains("button", "Valider l'Importation").click();
    cy.wait("@batchImportError");

    // Vérifier que la page est vidée et n'affiche que le message d'échec
    cy.get('[data-testid="import-error-alert"]').should("be.visible");
    cy.contains("Échec de l'importation").should("be.visible");
    cy.contains("Erreur serveur lors de la validation du lot").should("be.visible");
    cy.contains("Prévisualisation des Données Ingestées").should("not.exist");

    // Réessayer réinitialise la page
    cy.get('[data-testid="retry-import-btn"]').click();
    cy.get('[data-testid="import-error-alert"]').should("not.exist");
    cy.contains("Importation & Reconnaissance de Colis").should("be.visible");
  });
});
