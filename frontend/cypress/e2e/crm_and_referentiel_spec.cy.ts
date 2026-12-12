describe("Écran 09 : CRM Expéditeurs & Écran 10 : Référentiel Logistique - Tests E2E Cypress", () => {
  const mockVendors = [
    {
      id: 1,
      nom: "Mod'Tanà Boutique",
      type_expediteur: "CYBERMARCHAND",
      telephone: "0345566778",
      adresse: "Box 14, Pavillon Analakely",
      contact_responsable: "Madame Voahirana",
      modalite_paiement: "COMPTANT",
    },
    {
      id: 2,
      nom: "Cabinet Juridique & Audit Tanà",
      type_expediteur: "ENTREPRISE",
      telephone: "0329988776",
      adresse: "Immeuble ARO, Antsakaviro",
      contact_responsable: "Maître Andry Rabemananjara",
      nif_stat: "4001234567 / 2021",
      modalite_paiement: "FACTURE_MENSUELLE",
    },
  ];

  const mockAxes = [
    {
      id: 1,
      code: "AXE_ITAOSY",
      libelle: "Axe Itaosy (67Ha, Itaosy & Ouest)",
      zones: ["Analakely", "Ampefiloha", "Anosibe", "Itaosy"],
    },
    {
      id: 2,
      code: "AXE_PROVINCE",
      libelle: "AXE PROVINCES & GARES ROUTIÈRES",
      zones: ["Gare Ambodivona", "Gare Andohatapenaka"],
    },
  ];

  const mockPartners = [
    {
      id: 1,
      nom: "Cotisse Transport",
      type: "COOPERATIVE",
      gare_rattachement: "Gare Routière Ambodivona",
      contact: "032 11 020 30",
    },
    {
      id: 2,
      nom: "Gare Routière Ambodivona",
      type: "GARE",
      gare_rattachement: "Ambodivona",
      contact: "Guichet Central",
    },
  ];

  beforeEach(() => {
    cy.intercept("GET", "**/api/v1/master/company-settings", {
      statusCode: 200,
      body: {
        id: 1,
        app_name: "VIT MAD LOGISTICS",
        company_name: "VIT MAD LOGISTICS SARL",
        nif: "NIF-TEST-123",
        stat: "STAT-TEST-456",
        rcs: "RCS-TEST-789",
        cif: "CIF-TEST-012",
        address: "Adresse du référentiel",
        phone: "+261 34 00 000 00",
        email: "contact@vitmad.test",
        website: "vitmad.test",
        currency: "MGA",
        footer_text: "Merci pour votre confiance.",
        logo_url: null,
      },
    }).as("getCompanySettings");

    cy.intercept("GET", "**/api/v1/master/vendors*", {
      statusCode: 200,
      body: mockVendors,
    }).as("getVendors");

    cy.intercept("GET", "**/api/v1/parcels*", (req) => {
      const historicalDeliveredParcel = {
          id: 100,
          tracking_number: "0001",
          vendor_id: 1,
          recipient_name: "Client Test",
          delivery_address: "Analakely",
          axis: "AXE_CENTRE_1",
          status: "LIVRE_ENCAISSE",
          merchandise_amount: 30000,
          delivery_fee: 4000,
        };
      const todayParcel = {
          id: 101,
          tracking_number: "0002",
          vendor_id: 1,
          courier_id: 1,
          recipient_name: "Client Test",
          delivery_address: "Analakely",
          axis: "AXE_CENTRE_1",
          status: "ASSIGNE",
          merchandise_amount: 30000,
          delivery_fee: 4000,
        };
      const anotherTodayParcel = {
          ...todayParcel,
          id: 103,
          tracking_number: "0004",
          courier_id: 2,
        };
      const todayDeliveredParcel = {
          ...todayParcel,
          id: 104,
          tracking_number: "0005",
          vendor_id: 2,
          status: "LIVRE",
        };
      const nextDayParcel = {
          ...todayParcel,
          id: 102,
          tracking_number: "0003",
          vendor_id: 2,
          status: "EN_DEPOT",
        };

      req.reply({
        statusCode: 200,
        body: req.query.date === "2026-11-29"
          ? [nextDayParcel]
          : req.query.date
          ? [todayParcel, anotherTodayParcel, todayDeliveredParcel]
          : [historicalDeliveredParcel, todayParcel, anotherTodayParcel, nextDayParcel],
      });
    }).as("getParcels");

    cy.intercept("GET", "**/api/v1/couriers*", {
      statusCode: 200,
      body: [
        {
          id: 1,
          name: "Bako",
          phone: "0340000001",
          phone_formatted: "034 00 000 01",
          vehicle_type: "Moto",
          security_deposit: 0,
          security_deposit_formatted: "0 Ar",
          active: true,
        },
        {
          id: 2,
          name: "Aina",
          phone: "0340000002",
          phone_formatted: "034 00 000 02",
          vehicle_type: "Moto",
          security_deposit: 0,
          security_deposit_formatted: "0 Ar",
          active: true,
        },
      ],
    }).as("getCouriers");

    cy.intercept("GET", "**/api/v1/master/axes*", {
      statusCode: 200,
      body: mockAxes,
    }).as("getAxes");

    cy.intercept("GET", "**/api/v1/master/partners*", {
      statusCode: 200,
      body: mockPartners,
    }).as("getPartners");

    cy.intercept("POST", "**/api/v1/master/vendors", {
      statusCode: 201,
      body: {
        id: 3,
        nom: "SuperStore Madagascar",
        type_expediteur: "CYBERMARCHAND",
        telephone: "0340011223",
        modalite_paiement: "COMPTANT",
      },
    }).as("createVendor");

    cy.intercept("POST", "**/api/v1/master/axes/1/zones", {
      statusCode: 200,
      body: {
        ...mockAxes[0],
        zones: [...mockAxes[0].zones, "Ampitatafika"],
      },
    }).as("addZone");
  });

  it("1. Écran 09 : Visualise le CRM, filtre et ouvre le relevé de compte", () => {
    cy.visit("/crm");
    cy.contains("Écran 09 : CRM Donneurs d'Ordre & Répertoire Expéditeurs").should("be.visible");
    cy.contains("Mod'Tanà Boutique").should("be.visible");
    cy.get('[data-cy="vendor-card-1"]').should("be.visible");
    cy.get('[data-cy="vendor-card-2"]').should("be.visible");
    // ⏸️ PAUSE DE 3 SECONDES : Observer le répertoire des donneurs d'ordre
    cy.wait(3000);

    // Open Statement Modal
    cy.contains("Relevé de Compte").click();
    cy.contains("Facture / Bordereau de Reversement Financier").should("be.visible");
    cy.contains("Facture / Bordereau de Reversement Financier")
      .closest(".fixed")
      .within(() => {
        cy.contains("NET À REVERSER AU DONNEUR D'ORDRE").should("exist");
        cy.contains("VIT MAD LOGISTICS SARL").should("be.visible");
        cy.contains("Adresse du référentiel").should("be.visible");
        cy.contains("NIF-TEST-123").should("exist");
        // Élément sous le pied de page fixe du bordereau : sa présence suffit
        cy.contains("Madame Voahirana").should("exist");
      })
      .then(($modal) => {
        expect(
          $modal.parents().filter((_, element) => element.classList.contains("print:hidden")),
        ).to.have.length(0);
      });
    // ⏸️ PAUSE DE 3 SECONDES : Observer le bordereau officiel de reversement
    cy.wait(3000);
    cy.contains("button", "Fermer").click();
  });

  it("affiche les expéditeurs avec colis du jour, même lorsqu'ils sont déjà livrés", () => {
    cy.visit("/crm");

    cy.get('[data-cy="vendor-delivery-date-filter"]').should("be.visible");
    cy.get('[data-cy="vendor-card-1"]').should("be.visible");
    cy.get('[data-cy="vendor-delivery-parcel-row-103"] td').eq(3).should("contain", "Aina");
    cy.get('[data-cy="vendor-delivery-parcel-row-101"] td').eq(3).should("contain", "Bako");
    cy.get('[data-cy="vendor-card-2"]').should("be.visible").click();
    cy.get('[data-cy="vendor-delivery-parcel-row-104"]')
      .should("contain", "LIVRE");

    cy.get('[data-cy="vendor-delivery-date-filter"]').clear().type("2026-11-29");
    cy.get('[data-cy="vendor-card-2"]').should("be.visible");
    cy.get('[data-cy="vendor-card-1"]').should("not.exist");
  });

  it("récupère les frais des colis entièrement payés au cybermarchand et reporte le solde", () => {
    cy.intercept("GET", "**/api/v1/parcels*", {
      statusCode: 200,
      body: [
        {
          id: 105,
          tracking_number: "0043",
          reception_date: "2026-11-28",
          vendor_id: 1,
          recipient_name: "Client Prépayé",
          recipient_phone: "0340000000",
          delivery_address: "Analakely",
          axis: "AXE_CENTRE_1",
          flux_type: "SIMPLE",
          status: "LIVRE",
          merchandise_amount: 0,
          delivery_fee: 4000,
          // Frais TMS non prépayés : à récupérer au donneur d'ordre (cf. observation)
          frais_prepayes_vendeur: false,
          payment_method: "MVOLA",
          observation: "Paiement intégral au cybermarchand MVOLA (COD initial 50000 Ar neutralisé; frais TMS à récupérer au donneur d'ordre 4000 Ar; 0 Ar à encaisser par le livreur)",
          remittance_status: "NON_REVERSE",
        },
      ],
    }).as("getVendorPrepaidFeeParcel");

    cy.viewport(1140, 760);
    cy.visit("/crm");
    cy.wait("@getVendorPrepaidFeeParcel");
    cy.contains("Relevé de Compte").click();

    cy.get('[data-cy="vendor-remittance-table-container"]').should(($container) => {
      expect($container[0].scrollWidth).to.be.at.most($container[0].clientWidth + 1);
    });
    cy.get('[data-cy="vendor-remittance-parcel-row-105"]').should(($row) => {
      expect($row.text().replace(/\s/g, "")).to.include("4000Ar");
      expect($row.text()).to.include("À récupérer");
    });
    cy.get('[data-cy="vendor-negative-balance"]')
      .should("contain", "compensé par les prochains COD");
    cy.get('[data-cy="vendor-net-settlement"]')
      .invoke("text")
      .should((text) => expect(text.replace(/\s/g, "")).to.include("4000Ar"));
    cy.get('[data-cy="vendor-payout-submit"]').should("be.disabled");
  });

  it("2. Écran 09 : Crée un nouveau donneur d'ordre", () => {
    cy.visit("/crm");
    cy.contains("Nouveau Donneur d'Ordre").click();
    cy.contains("Enregistrement d'un Nouveau Donneur d'Ordre").should("be.visible");

    cy.get("input[placeholder*='Mod\\'Tanà Boutique']").type("SuperStore Madagascar");
    cy.get("input[placeholder='0340000000']").type("0340011223");
    // ⏸️ PAUSE DE 3 SECONDES : Observer le formulaire de création de donneur d'ordre
    cy.wait(3000);
    cy.contains("button", "Créer le Donneur d'Ordre").click();
    cy.wait("@createVendor");
  });

  it("3. Écran 10 : Visualise le Référentiel Logistique (Axes & Gares/Coopératives)", () => {
    cy.visit("/referentiel");
    cy.contains("10. Référentiel Logistique").should("be.visible");

    // Tab 1 : Axes & Quartiers
    cy.contains("AXE_ITAOSY").should("be.visible");
    cy.contains("Analakely").should("be.visible");
    // ⏸️ PAUSE DE 3 SECONDES : Observer la cartographie des axes urbains
    cy.wait(3000);

    // Add Zone to Axis 1
    cy.get('[data-cy="btn-manage-zones-1"]').click();
    cy.contains("Quartiers Rattachés").should("be.visible");
    cy.get('[data-cy="input-new-zone-name"]').type("Ampitatafika");
    cy.get('[data-cy="btn-submit-add-zone"]').click();
    cy.wait("@addZone");
    cy.contains("button", "Fermer").click();

    // Tab 2 : Partners
    cy.contains("Gares Routières & Coopératives").click();
    cy.contains("Cotisse Transport").should("be.visible");
    cy.contains("Gare Routière Ambodivona").should("be.visible");
    // ⏸️ PAUSE DE 3 SECONDES : Observer les gares routières et coopératives
    cy.wait(3000);
  });
});
