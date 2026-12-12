describe("Dispatch - état initial sans livreur sélectionné", () => {
  beforeEach(() => {
    cy.intercept("GET", "**/couriers*", {
      statusCode: 200,
      body: [{
        id: 11,
        name: "Livreur Fonctionnel",
        phone: "0340000011",
        phone_formatted: "034 00 000 11",
        vehicle_type: "Moto",
        max_parcels: 10,
        active: true,
        today_parcels_count: 0,
      }],
    }).as("getCouriers");
    cy.intercept("GET", "**/master/axes*", { statusCode: 200, body: [] }).as("getAxes");
    cy.intercept("GET", "**/tours*", { statusCode: 200, body: [] }).as("getTours");
    cy.intercept("GET", "**/parcels*", {
      statusCode: 200,
      body: [{
        id: 501,
        tracking_number: "BDR-DISPATCH-501",
        vendor_id: 1,
        sender_name: "Boutique Test",
        recipient_name: "Client Dispatch",
        recipient_phone: "0340000501",
        delivery_address: "Analakely",
        axis: "AXE_CENTRE_1",
        axis_label: "Centre",
        flux_type: "COD",
        merchandise_amount: 10000,
        delivery_fee: 3000,
        total_to_collect: 13000,
        status: "EN_DEPOT",
        active: true,
      }],
    }).as("getParcels");

    cy.visit("/dispatch");
    cy.wait(["@getCouriers", "@getAxes", "@getTours", "@getParcels"]);
  });

  it("laisse le livreur vide et grise le colis tant qu'aucun livreur n'est choisi", () => {
    cy.get('[data-cy="select-courier"]').should("have.value", "");
    cy.get('[data-cy="parcel-row-501"]')
      .should("have.class", "opacity-50")
      .find('input[type="checkbox"]')
      .should("be.disabled");
    cy.get('[data-cy="assign-tour-btn"]').should("be.disabled");

    cy.get('[data-cy="select-courier"]').select("11");
    cy.get('[data-cy="parcel-row-501"] input[type="checkbox"]').should("not.be.disabled");
  });
});
