describe("Import - ajout d'un quartier non reconnu", () => {
  beforeEach(() => {
    cy.intercept("GET", "**/master/axes*", {
      statusCode: 200,
      body: [
        {
          code: "AXE_CENTRE_1",
          libelle: "Axe Centre 1",
          type_axe: "URBAIN",
          tarif_livraison: 3000,
        },
        {
          code: "AXE_CENTRE_2",
          libelle: "Axe Centre 2",
          type_axe: "URBAIN",
          tarif_livraison: 3000,
        },
      ],
    }).as("getAxes");

    cy.intercept("GET", "**/vendors*", {
      statusCode: 200,
      body: [{ id: 1, nom: "Boutique Test", type_expediteur: "CYBERMARCHAND" }],
    }).as("getVendors");

    cy.intercept("POST", "**/master/zones", (request) => {
      expect(request.body).to.deep.include({
        nom: "Quartier Inconnu",
        axe_code: "AXE_CENTRE_2",
        type: "quartier",
        tarif_livraison: 3000,
      });
      request.reply({
        statusCode: 201,
        body: {
          id: 901,
          nom: "Quartier Inconnu",
          type: "quartier",
          tarif_livraison: 3000,
          axe_code: "AXE_CENTRE_2",
        },
      });
    }).as("createZone");

    cy.visit("/import");
    cy.wait(["@getAxes", "@getVendors"]);
    cy.get("input[placeholder*=\"Donneur d'ordre\"]").type("Boutique Test").blur();
  });

  it("propose d'enregistrer le quartier et l'associe à un axe", () => {
    const csvContent = "nom,telephone,adresse,cod,fee\nJean Rakoto,0341234567,Quartier Inconnu,,\n";

    cy.get('input[type="file"]').selectFile(
      {
        contents: Cypress.Buffer.from(csvContent, "utf-8"),
        fileName: "quartier-inconnu.csv",
        mimeType: "text/csv",
      },
      { force: true }
    );

    cy.contains("Quartier non reconnu").scrollIntoView().should("be.visible");
    cy.get('[data-cy="add-unknown-zone-btn"]').click();

    cy.get('[data-cy="create-zone-modal"]').should("be.visible");
    cy.get('[data-cy="new-zone-name"]').clear().type("Quartier Inconnu");
    cy.get('[data-cy="new-zone-axis"]').select("AXE_CENTRE_2");
    cy.get('[data-cy="new-zone-type"]').select("quartier");
    cy.get('[data-cy="confirm-create-zone"]').click();

    cy.wait("@createZone");
    cy.get('[data-cy="create-zone-modal"]').should("not.exist");
    cy.get("tbody tr").first().within(() => {
      cy.get("select").should("have.value", "AXE_CENTRE_2");
      cy.contains("Quartier non reconnu").should("not.exist");
    });
  });

  it("détecte automatiquement une destination province sur l'axe de sa gare de départ", () => {
    const csvContent = "nom,telephone,adresse,cod,fee\nJean Rakoto,0341234567,Toamasina Bazar Be,,\n";

    cy.get('input[type="file"]').selectFile(
      {
        contents: Cypress.Buffer.from(csvContent, "utf-8"),
        fileName: "destination-province.csv",
        mimeType: "text/csv",
      },
      { force: true }
    );

    cy.get("tbody tr").first().within(() => {
      cy.get("select").should("have.value", "AXE_CENTRE_2");
    });
  });
});
