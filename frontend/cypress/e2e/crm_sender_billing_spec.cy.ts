const formatAr = (amount: number) => `${amount.toLocaleString("fr-FR")} Ar`;

describe("CRM expéditeur - facturation selon le bénéficiaire COD / frais", () => {
  beforeEach(() => {
    cy.intercept("GET", "**/master/vendors*", {
      statusCode: 200,
      body: [{
        id: 1,
        nom: "Boutique Test",
        type_expediteur: "CYBERMARCHAND",
        modalite_paiement: "COMPTANT",
      }],
    }).as("getVendors");

    cy.intercept("GET", "**/parcels*", {
      statusCode: 200,
      body: [
        {
          id: 1,
          tracking_number: "BDR-COD-SEUL",
          vendor_id: 1,
          recipient_name: "Client COD seul",
          recipient_phone: "0340000001",
          delivery_address: "Analakely",
          axis: "AXE_CENTRE_1",
          axis_label: "Centre",
          flux_type: "COD",
          merchandise_amount: 50000,
          delivery_fee: 5000,
          total_to_collect: 55000,
          status: "LIVRE_ENCAISSE",
          courier_id: 7,
          encaissement_lieu: "DIRECT_VENDEUR",
          repartition_vendeur: "COD_SEUL",
          montant_encaisse_vendeur: 50000,
          montant_encaisse_livreur: 5000,
          remittance_status: "NON_REVERSE",
          active: true,
        },
        {
          id: 2,
          tracking_number: "BDR-COD-FEE",
          vendor_id: 1,
          recipient_name: "Client COD et frais",
          recipient_phone: "0340000002",
          delivery_address: "Toamasina",
          axis: "AXE_CENTRE_2",
          axis_label: "Centre Ville 2 (Antanimena / Ankorondrano)",
          flux_type: "PROVINCE",
          merchandise_amount: 30000,
          delivery_fee: 4000,
          total_to_collect: 34000,
          status: "LIVRE_ENCAISSE",
          courier_id: 7,
          encaissement_lieu: "DIRECT_VENDEUR",
          repartition_vendeur: "TOUT_VENDEUR",
          montant_encaisse_vendeur: 34000,
          montant_encaisse_livreur: 0,
          remittance_status: "NON_REVERSE",
          active: true,
        },
        {
          id: 3,
          tracking_number: "BDR-LIVREUR",
          vendor_id: 1,
          recipient_name: "Client livreur",
          recipient_phone: "0340000003",
          delivery_address: "Itaosy",
          axis: "AXE_ITAOSY",
          axis_label: "Itaosy",
          flux_type: "COD",
          merchandise_amount: 20000,
          delivery_fee: 3000,
          total_to_collect: 23000,
          status: "LIVRE_ENCAISSE",
          courier_id: 7,
          encaissement_lieu: "LIVREUR",
          montant_encaisse_vendeur: 0,
          montant_encaisse_livreur: 23000,
          remittance_status: "NON_REVERSE",
          active: true,
        },
      ],
    }).as("getParcels");

    cy.intercept("GET", "**/couriers*", {
      statusCode: 200,
      body: [{ id: 7, name: "Livreur Test", active: true }],
    }).as("getCouriers");

    cy.intercept("GET", "**/payouts*", {
      statusCode: 200,
      body: [],
    }).as("getPayouts");

    cy.visit("/crm");
    cy.wait(["@getVendors", "@getParcels", "@getCouriers"]);
    cy.wait(2000);
  });

  it("calcule le net et affiche qui a reçu le COD et les frais", () => {
    cy.get('[data-cy="open-vendor-statement"]').click();
    // Pause visuelle pour inspecter le détail de la facture avant les assertions.
    cy.wait(1500);

    cy.get('[data-cy="vendor-remittance-table-container"]')
      .should("be.visible")
      .and("contain", "À reverser : 0 Ar")
      .and("contain", "À récupérer : 0 Ar")
      .and("contain", `À récupérer : ${formatAr(4000)}`)
      .and("contain", `À récupérer : ${formatAr(3000)}`)
      .and("contain", `À reverser : ${formatAr(20000)}`)
      .and("contain", "Reçu par : Expéditeur")
      .and("contain", "Reçu par : Livreur");

    cy.wait(2000);
    cy.get('[data-cy="vendor-net-settlement"]')
      .and("contain", formatAr(13000));

    cy.get('[data-cy="vendor-statement-modal"]')
      .should("contain", "COD déjà reçu directement par l'expéditeur")
      .and("contain", formatAr(50000))
      .and("contain", "Frais déjà reçus par livreur / quai")
      .and("contain", formatAr(8000));
  });

  it("facture aussi les frais d'un colis encaissé au quai", () => {
    cy.intercept("GET", "**/parcels*", {
      statusCode: 200,
      body: [{
        id: 21,
        tracking_number: "BDR-QUAI",
        vendor_id: 1,
        recipient_name: "Client quai",
        recipient_phone: "0340000021",
        delivery_address: "Gare routière",
        axis: "AXE_CENTRE_2",
        axis_label: "Centre Ville 2 (Antanimena / Ankorondrano)",
        flux_type: "PROVINCE",
        merchandise_amount: 40000,
        delivery_fee: 6000,
        total_to_collect: 46000,
        status: "LIVRE_ENCAISSE",
        courier_id: 7,
        encaissement_lieu: "SIEGE",
        montant_encaisse_vendeur: 0,
        montant_encaisse_livreur: 0,
        remittance_status: "NON_REVERSE",
        active: true,
      }],
    }).as("getQuaiParcel");
    cy.reload();
    cy.wait("@getQuaiParcel");
    cy.wait(2500);

    cy.get('[data-cy="open-vendor-statement"]').click();
    cy.wait(2500);
    cy.get('[data-cy="vendor-remittance-table-container"]')
      .should("be.visible")
      .and("contain", `À reverser : ${formatAr(40000)}`)
      .and("contain", `À récupérer : ${formatAr(6000)}`)
      .and("contain", "Reçu par : Quai");

    cy.wait(2500);
    cy.get('[data-cy="vendor-net-settlement"]')
      .should("be.visible")
      .and("contain", formatAr(34000));
  });

  it("facture les frais de tous les colis lorsque le livreur encaisse tout", () => {
    const allCourierParcels = [
      {
        id: 11,
        tracking_number: "BDR-LIVREUR-1",
        vendor_id: 1,
        recipient_name: "Client livreur 1",
        recipient_phone: "0340000011",
        delivery_address: "Analakely",
        axis: "AXE_CENTRE_1",
        axis_label: "Centre",
        flux_type: "COD",
        merchandise_amount: 50000,
        delivery_fee: 5000,
        total_to_collect: 55000,
        status: "LIVRE_ENCAISSE",
        courier_id: 7,
        encaissement_lieu: "LIVREUR",
        montant_encaisse_vendeur: 0,
        montant_encaisse_livreur: 55000,
        remittance_status: "NON_REVERSE",
        active: true,
      },
      {
        id: 12,
        tracking_number: "BDR-LIVREUR-2",
        vendor_id: 1,
        recipient_name: "Client livreur 2",
        recipient_phone: "0340000012",
        delivery_address: "Toamasina",
        axis: "AXE_CENTRE_2",
        axis_label: "Centre Ville 2 (Antanimena / Ankorondrano)",
        flux_type: "PROVINCE",
        merchandise_amount: 30000,
        delivery_fee: 4000,
        total_to_collect: 34000,
        status: "LIVRE_ENCAISSE",
        courier_id: 7,
        encaissement_lieu: "LIVREUR",
        montant_encaisse_vendeur: 0,
        montant_encaisse_livreur: 34000,
        remittance_status: "NON_REVERSE",
        active: true,
      },
      {
        id: 13,
        tracking_number: "BDR-LIVREUR-3",
        vendor_id: 1,
        recipient_name: "Client livreur 3",
        recipient_phone: "0340000013",
        delivery_address: "Itaosy",
        axis: "AXE_ITAOSY",
        axis_label: "Itaosy",
        flux_type: "COD",
        merchandise_amount: 20000,
        delivery_fee: 3000,
        total_to_collect: 23000,
        status: "LIVRE_ENCAISSE",
        courier_id: 7,
        encaissement_lieu: "LIVREUR",
        montant_encaisse_vendeur: 0,
        montant_encaisse_livreur: 23000,
        remittance_status: "NON_REVERSE",
        active: true,
      },
    ];

    cy.intercept("GET", "**/parcels*", {
      statusCode: 200,
      body: allCourierParcels,
    }).as("getAllCourierParcels");
    cy.reload();
    cy.wait("@getAllCourierParcels");
    cy.wait(2500);

    cy.get('[data-cy="open-vendor-statement"]').click();
    cy.wait(2500);

    cy.get('[data-cy="vendor-remittance-table-container"]')
      .should("be.visible")
      .and("contain", "BDR-LIVREUR-1")
      .and("contain", "BDR-LIVREUR-2")
      .and("contain", "BDR-LIVREUR-3")
      .and("contain", `À récupérer : ${formatAr(5000)}`)
      .and("contain", `À récupérer : ${formatAr(4000)}`)
      .and("contain", `À récupérer : ${formatAr(3000)}`)
      .and("contain", "Reçu par : Livreur");

    cy.wait(2500);
    cy.get('[data-cy="vendor-net-settlement"]')
      .and("contain", formatAr(88000));

    cy.get('[data-cy="vendor-statement-modal"]')
      .should("contain", "Frais déjà reçus par livreur / quai")
      .and("contain", formatAr(12000));
  });
});
