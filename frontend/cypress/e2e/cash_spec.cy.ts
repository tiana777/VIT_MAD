describe("Écran 07 : Caisse Centrale & Écran 08 : Décharge de Tournée - Tests E2E Cypress", () => {
  const mockParcels = [
    {
      id: 501,
      tracking_number: "0501",
      reception_date: "2026-11-08",
      vendor_id: 1,
      sender_name: "Mod'Tanà Boutique",
      recipient_name: "Rasoa Nirina",
      recipient_phone: "0341234567",
      recipient_phone_formatted: "034 12 345 67",
      delivery_address: "Itaosy Cité",
      axis: "AXE_ITAOSY",
      flux_type: "COD",
      merchandise_amount: 50000,
      delivery_fee: 5000,
      total_to_collect: 55000,
      total_to_collect_formatted: "55 000 Ar",
      status: "ENCAISSE",
      payment_method: "ESPECES",
      tour_id: 1,
    },
    {
      id: 502,
      tracking_number: "0502",
      reception_date: "2026-11-08",
      vendor_id: 1,
      sender_name: "Mod'Tanà Boutique",
      recipient_name: "Koto Félix",
      recipient_phone: "0325544332",
      recipient_phone_formatted: "032 55 443 32",
      delivery_address: "Analamahitsy",
      axis: "AXE_SABOTSY_NAMEHANA",
      flux_type: "COD",
      merchandise_amount: 30000,
      delivery_fee: 4000,
      total_to_collect: 34000,
      total_to_collect_formatted: "34 000 Ar",
      status: "LIVRE_ENCAISSE",
      payment_method: "MVOLA",
      tour_id: 1,
    },
    {
      id: 503,
      tracking_number: "0503",
      reception_date: "2026-11-08",
      vendor_id: 2,
      sender_name: "Cabinet Juridique & Audit",
      recipient_name: "Maître Hery",
      recipient_phone: "0331122334",
      recipient_phone_formatted: "033 11 223 34",
      delivery_address: "Antsakaviro",
      axis: "AXE_CENTRE_1",
      flux_type: "SIMPLE",
      merchandise_amount: 0,
      delivery_fee: 5000,
      total_to_collect: 0,
      total_to_collect_formatted: "0 Ar",
      frais_prepayes_vendeur: true,
      status: "CLOTURE_CAISSE",
      payment_method: "ESPECES",
      tour_id: 1,
    },
  ];

  const mockSiegeParcels = [
    {
      id: 504,
      tracking_number: "0504",
      reception_date: "2026-11-27",
      vendor_id: 3,
      sender_name: "Mada Boutique",
      recipient_name: "Ravo Ando",
      recipient_phone: "0344455667",
      recipient_phone_formatted: "034 44 556 67",
      delivery_address: "Analakely",
      axis: "AXE_CENTRE_1",
      flux_type: "COD",
      merchandise_amount: 25000,
      delivery_fee: 3000,
      total_to_collect: 28000,
      total_to_collect_formatted: "28 000 Ar",
      status: "CLOTURE_CAISSE",
      payment_method: "VIREMENT",
      encaissement_lieu: "SIEGE",
      courier_id: 1,
      tour_id: 1,
      payment_reference: "REF-QAI-0504",
    },
    {
      id: 505,
      tracking_number: "0505",
      reception_date: "2026-11-27",
      vendor_id: 4,
      sender_name: "Tanà Shop",
      recipient_name: "Lova Miora",
      recipient_phone: "0322233445",
      recipient_phone_formatted: "032 22 334 45",
      delivery_address: "Isoraka",
      axis: "AXE_CENTRE_2",
      flux_type: "COD",
      merchandise_amount: 15000,
      delivery_fee: 4000,
      total_to_collect: 19000,
      total_to_collect_formatted: "19 000 Ar",
      status: "CLOTURE_CAISSE",
      payment_method: "MVOLA",
      encaissement_lieu: "SIEGE",
    },
  ];

  const mockTours = [
    {
      id: 1,
      tour_date: "2026-11-08",
      courier_id: 1,
      courier_name: "Rakoto Jean (Livreur 01)",
      courier_phone: "0341234567",
      courier_phone_formatted: "034 12 345 67",
      courier_vehicle: "Scooter 110cc",
      status: "EN_COURS",
      theoretical_total: 89000,
      actual_remitted: 0,
      discrepancy: -89000,
      parcels_count: 3,
      parcels: mockParcels,
    },
  ];

  const visitCashPage = () => {
    cy.visit("/cash", {
      onBeforeLoad: (win) => {
        const payload = win.btoa(JSON.stringify({ exp: 4102444800 }));
        win.localStorage.setItem("tms_token", `e30.${payload}.test-signature`);
        win.localStorage.setItem("tms_user_role", "SUPER_ADMIN");
        win.localStorage.setItem("tms_username", "cash-test");
        win.localStorage.setItem("tms_user_nom", "Test Caisse");
      },
    });
  };

  beforeEach(() => {
    cy.intercept("GET", "**/api/v1/parcels*", {
      statusCode: 200,
      body: [...mockParcels, ...mockSiegeParcels],
    }).as("getParcels");

    cy.intercept("GET", "**/api/v1/tours?date=*", {
      statusCode: 200,
      body: mockTours,
    }).as("getTours");

    cy.intercept("GET", "**/api/v1/tours/1", {
      statusCode: 200,
      body: mockTours[0],
    }).as("getTourDetail");

    cy.intercept("GET", "**/api/v1/couriers", {
      statusCode: 200,
      body: [
        {
          id: 1,
          name: "Rakoto Jean (Livreur 01)",
          phone: "0341234567",
          phone_formatted: "034 12 345 67",
          vehicle_type: "Scooter 110cc",
          security_deposit: 150000,
          security_deposit_formatted: "150 000 Ar",
          active: true,
        },
      ],
    }).as("getCouriers");

    cy.intercept("PATCH", "**/api/v1/parcels/501/status", {
      statusCode: 200,
      body: {
        ...mockParcels[0],
        status: "CLOTURE_CAISSE",
      },
    }).as("closeParcel501");

    cy.intercept("POST", "**/api/v1/parcels/bulk-close-cash", {
      statusCode: 200,
      body: [
        { ...mockParcels[0], status: "CLOTURE_CAISSE" },
        { ...mockParcels[1], status: "CLOTURE_CAISSE" },
      ],
    }).as("bulkCloseCash");

    cy.intercept("POST", "**/api/v1/tours/1/close", (req) => {
      const remitted = req.body.cash_and_mobile_remitted;
      const discrepancy = remitted - 89000;
      req.reply({
        statusCode: 200,
        body: {
          ...mockTours[0],
          status: "CLOTURE",
          actual_remitted: remitted,
          discrepancy: discrepancy,
          closed_at: "2026-11-08T18:30:00Z",
        },
      });
    }).as("closeTour");
  });

  it("Test 1: Écran 07 - Affichage des KPIs de caisse et filtrage des paiements", () => {
    visitCashPage();
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Vérifier les onglets
    cy.get('[data-cy="tab-caisse"]').should("be.visible").and("contain", "07. Caisse Centrale COD");
    cy.get('[data-cy="tab-decharge"]')
      .should("be.visible")
      .and("contain", "08. Décharge au Quai & Clôture de Tournée");

    cy.get('[data-cy="cash-parcel-card-501"]')
      .should("contain", "Livreur : Rakoto Jean (Livreur 01)");

    // Basculer vers le tableau compact avant de vérifier ses lignes
    cy.contains("button", "Tableau").click();
    cy.get('[data-cy="cash-parcels-table"]').should("be.visible");
    cy.get('[data-cy="cash-parcel-row-501"]')
      .should("contain", "BDR-0501")
      .and("contain", "Livreur : Rakoto Jean (Livreur 01)");
    cy.get('[data-cy="cash-parcel-row-501"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.include("55000Ar");
    });
    cy.get('[data-cy="cash-parcel-row-502"]').should("contain", "BDR-0502");
    cy.get('[data-cy="cash-parcel-row-502"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.include("34000Ar");
    });

    // Filtrer la caisse par expéditeur
    cy.get('[data-cy="sender-cash-filter"]').select("Mada Boutique");
    cy.get('[data-cy="cash-parcel-row-504"]').should("be.visible");
    cy.get('[data-cy="cash-parcel-row-501"]').should("not.exist");
    cy.get('[data-cy="sender-cash-filter"]').select("ALL");

    // Filtrer par mode de paiement MVola
    cy.get('[data-cy="payment-cash-filter"]').select("MVOLA");
    cy.get('[data-cy="cash-parcel-row-502"]').should("be.visible");
    cy.get('[data-cy="cash-parcel-row-501"]').should("not.exist");

    // Remettre tous les modes
    cy.get('[data-cy="payment-cash-filter"]').select("ALL");
    cy.get('[data-cy="cash-parcel-row-501"]').should("be.visible");
  });

  it("affiche les filtres marchands sans débordement horizontal", () => {
    cy.viewport(1280, 800);
    visitCashPage();
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    cy.get('[data-cy="sender-list-search"]').should("be.visible").then(($search) => {
      const searchRect = $search[0].getBoundingClientRect();
      cy.get('[data-cy="sender-list-grid"]').should("be.visible").then(($grid) => {
        const grid = $grid[0];
        const gridRect = grid.getBoundingClientRect();
        expect(grid.scrollWidth).to.be.at.most(grid.clientWidth);
        expect(gridRect.top).to.be.greaterThan(searchRect.bottom);
        expect(gridRect.left).to.be.closeTo(searchRect.left, 2);
      });
    });
  });

  it("affiche le marchand même si son colis du jour est livré sans montant à encaisser", () => {
    const deliveredZeroAmountParcel = {
      ...mockParcels[0],
      id: 508,
      tracking_number: "0041",
      reception_date: "2026-11-28",
      vendor_id: 15,
      sender_name: "BENJAMIN",
      merchandise_amount: 0,
      delivery_fee: 0,
      total_to_collect: 0,
      status: "LIVRE",
    };

    cy.intercept("GET", "**/api/v1/parcels*", {
      statusCode: 200,
      body: [deliveredZeroAmountParcel],
    }).as("getBenjaminParcel");

    visitCashPage();
    cy.wait(["@getBenjaminParcel", "@getTours", "@getCouriers"]);

    cy.contains('[data-cy="sender-list-grid"] button', "BENJAMIN")
      .invoke("text")
      .should((text) => {
        const normalized = text.replace(/\s/g, "");
        expect(normalized).to.include("1colis");
        expect(normalized).to.include("CODencaisséparl'expéditeur");
        expect(normalized).to.include("0Ar");
      });
  });

  it("affiche le COD déjà payé au marchand pour ses colis prépayés", () => {
    const prepaidParcels = [
      {
        ...mockParcels[0],
        id: 509,
        tracking_number: "0041",
        vendor_id: 15,
        sender_name: "BENJAMIN",
        merchandise_amount: 0,
        delivery_fee: 0,
        total_to_collect: 0,
        status: "LIVRE",
        observation: "Paiement intégral au cybermarchand ORANGE_MONEY (COD initial 13000 Ar neutralisé; 0 Ar à encaisser par le livreur)",
      },
      {
        ...mockParcels[0],
        id: 510,
        tracking_number: "0042",
        vendor_id: 15,
        sender_name: "BENJAMIN",
        merchandise_amount: 0,
        delivery_fee: 0,
        total_to_collect: 0,
        status: "LIVRE",
        observation: "Paiement intégral au cybermarchand AIRTEL (COD initial 34000 Ar neutralisé; 0 Ar à encaisser par le livreur)",
      },
      {
        ...mockParcels[1],
        id: 512,
        tracking_number: "0512",
        sender_name: "Mada Boutique",
        status: "LIVRE_ENCAISSE",
      },
    ];

    cy.intercept("GET", "**/api/v1/parcels*", {
      statusCode: 200,
      body: prepaidParcels,
    }).as("getBenjaminPrepaidParcels");

    visitCashPage();
    cy.wait(["@getBenjaminPrepaidParcels", "@getTours", "@getCouriers"]);

    cy.contains('[data-cy="sender-list-grid"] button', "BENJAMIN")
      .invoke("text")
      .should((text) => {
        const normalized = text.replace(/\s/g, "");
        expect(normalized).to.include("2colis");
        expect(normalized).to.include("47000Ar");
        expect(normalized).to.include("CODencaisséparl'expéditeur:47000Ar");
      });

    cy.get('[data-cy="settlement-cash-filter"]').select("PREPAID_VENDOR");
    cy.get('[data-cy="cash-parcel-card-512"]').should("not.exist");
    cy.contains("Colis encaissés chez l'expéditeur").should("be.visible");
    cy.get('[data-cy="prepaid-vendor-parcel-509"]').should(($row) => {
      expect($row.text()).to.include("BDR-0041");
      expect($row.text().replace(/\s/g, "")).to.include("13000Ar");
    });
    cy.get('[data-cy="prepaid-vendor-parcel-510"]').should(($row) => {
      expect($row.text()).to.include("BDR-0042");
      expect($row.text().replace(/\s/g, "")).to.include("34000Ar");
    });
  });

  it("explique l'absence de colis caisse pour un marchand dont le COD a été prépayé", () => {
    const prepaidTestParcel = {
      ...mockParcels[0],
      id: 511,
      tracking_number: "0040",
      vendor_id: 1,
      sender_name: "test",
      merchandise_amount: 0,
      delivery_fee: 0,
      total_to_collect: 0,
      status: "LIVRE",
      payment_method: "MVOLA",
      observation: "Paiement intégral au cybermarchand MVOLA (COD initial 15000 Ar neutralisé; 0 Ar à encaisser par le livreur)",
    };

    cy.intercept("GET", "**/api/v1/parcels*", {
      statusCode: 200,
      body: [prepaidTestParcel],
    }).as("getPrepaidTestParcel");

    visitCashPage();
    cy.wait(["@getPrepaidTestParcel", "@getTours", "@getCouriers"]);
    cy.get('[data-cy="sender-list-test"]').click();

    cy.get('[data-cy="prepaid-vendor-parcel-511"]')
      .should("contain", "BDR-0040")
      .and("contain", "COD réglé au marchand")
      .and("contain", "MVola (Telma)")
      .should(($row) => {
        expect($row.text().replace(/\s/g, "")).to.include("15000Ar");
      });
  });

  it("distingue les frais restant à encaisser du COD payé à l'avance", () => {
    const feeOnlyParcel = {
      ...mockParcels[0],
      id: 506,
      tracking_number: "2026-0122",
      flux_type: "RETOUR",
      merchandise_amount: 0,
      delivery_fee: 3000,
      total_to_collect: 3000,
      status: "LIVRE_ENCAISSE",
      payment_method: "ESPECES",
      encaissement_lieu: "LIVREUR",
      observation: "Marchandise payée d'avance MVOLA; frais de port restants: 3000 Ar",
    };

    cy.intercept("GET", "**/api/v1/parcels*", {
      statusCode: 200,
      body: [feeOnlyParcel],
    }).as("getFeeOnlyParcel");

    visitCashPage();
    cy.wait(["@getFeeOnlyParcel", "@getTours", "@getCouriers"]);

    cy.get('[data-cy="cash-parcel-card-506"]').invoke("text").should((text) => {
      const normalized = text.replace(/\s/g, "");
      expect(normalized).to.include("CODencaissé0Ar");
      expect(normalized).to.include("Fraisencaissés3000Ar");
      expect(text).to.include("Montant encaissé (à valider en caisse)");
      expect(normalized).to.include("3000Ar");
    });
  });

  it("affiche le COD réellement encaissé par l'expéditeur", () => {
    const directVendorParcel = {
      ...mockParcels[0],
      id: 507,
      tracking_number: "2026-0999",
      status: "LIVRE_ENCAISSE",
      encaissement_lieu: "DIRECT_VENDEUR",
      repartition_vendeur: "COD_SEUL",
      montant_encaisse_livreur: 5000,
      montant_encaisse_vendeur: 50000,
    };

    cy.intercept("GET", "**/api/v1/parcels*", {
      statusCode: 200,
      body: [directVendorParcel],
    }).as("getDirectVendorParcel");

    visitCashPage();
    cy.wait(["@getDirectVendorParcel", "@getTours", "@getCouriers"]);

    cy.get('[data-cy="cash-parcel-card-507"]')
      .find('[data-cy="collection-source-vendor"]')
      .invoke("text")
      .should((text) => {
        const normalized = text.replace(/\s/g, "");
        expect(normalized).to.include("CODencaissé50000Ar");
        expect(normalized).to.include("Fraisencaissés0Ar");
      });
    cy.get('[data-cy="sender-list-all-cod"]')
      .invoke("text")
      .should((text) => expect(text.replace(/\s/g, "")).to.include("50000Ar"));
    cy.contains("button", "Mod'Tanà Boutique")
      .invoke("text")
      .should((text) => {
        const normalized = text.replace(/\s/g, "");
        expect(normalized).to.include("CODencaisséparl'expéditeur");
        expect(normalized).to.include("50000Ar");
      });
  });

  it("affiche le montant COD enregistré chez l'expéditeur même si le lieu historique manque", () => {
    const recordedVendorCollectionParcel = {
      ...mockParcels[0],
      id: 512,
      tracking_number: "0512",
      status: "LIVRE_ENCAISSE",
      montant_encaisse_livreur: 0,
      montant_encaisse_vendeur: 50000,
    };

    cy.intercept("GET", "**/api/v1/parcels*", {
      statusCode: 200,
      body: [recordedVendorCollectionParcel],
    }).as("getRecordedVendorCollectionParcel");

    visitCashPage();
    cy.wait(["@getRecordedVendorCollectionParcel", "@getTours", "@getCouriers"]);

    cy.contains('[data-cy="sender-list-grid"] button', "Mod'Tanà Boutique")
      .invoke("text")
      .should((text) => {
        expect(text.replace(/\s/g, "")).to.include("CODencaisséparl'expéditeur:50000Ar");
      });
  });

  it("affiche les encaissements au siège avec les bons montants", () => {
    visitCashPage();
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    cy.get('[data-cy="tab-siege"]').click();
    cy.get('[data-cy="view-siege-history"]').should("be.visible");
    cy.get('[data-cy="sender-siege-filter"]').select("Mada Boutique");
    cy.get('[data-cy="siege-total-amount"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.equal("28000Ar");
    });
    cy.get('[data-cy="siege-parcel-card-504"]').should("be.visible");
    cy.get('[data-cy="siege-parcel-card-505"]').should("not.exist");

    cy.get('[data-cy="sender-siege-filter"]').select("ALL");
    cy.get('[data-cy="siege-total-amount"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.equal("47000Ar");
    });
    cy.get('[data-cy="siege-parcels-cards"] > [data-cy^="siege-parcel-card-"]')
      .should("have.length", 2);
    cy.get('[data-cy="siege-parcel-card-504"]')
      .should("contain", "BDR-0504")
      .and("contain", "Ravo Ando")
      .and("contain", "Virement")
      .and("contain", "Rakoto Jean (Livreur 01)")
      .and("contain", "REF-QAI-0504");
    cy.get('[data-cy="siege-parcel-card-504"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.include("28000Ar");
    });
    cy.get('[data-cy="siege-parcel-card-505"]')
      .should("contain", "BDR-0505")
      .and("contain", "Lova Miora");
    cy.get('[data-cy="siege-parcel-card-505"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.include("19000Ar");
    });
  });

  it("affiche le livreur et la référence du paiement au quai dans le rapprochement", () => {
    const tourWithSiegeParcel = {
      ...mockTours[0],
      parcels: [...mockParcels, mockSiegeParcels[0]],
    };
    cy.intercept("GET", "**/api/v1/tours/1", {
      statusCode: 200,
      body: tourWithSiegeParcel,
    }).as("getTourDetailWithSiege");

    visitCashPage();
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);
    cy.get('[data-cy="tab-decharge"]').click();
    cy.wait("@getTourDetailWithSiege");

    cy.get('[data-cy="tour-siege-reconciliation-card"]')
      .should("contain", "Rakoto Jean (Livreur 01)")
      .and("contain", "REF-QAI-0504");
  });

  it("n'impute au livreur que les frais quand l'expéditeur encaisse le COD", () => {
    const directVendorParcel = {
      ...mockParcels[0],
      id: 506,
      tracking_number: "0506",
      status: "LIVRE_ENCAISSE",
      encaissement_lieu: "DIRECT_VENDEUR",
      repartition_vendeur: "COD_SEUL",
      montant_encaisse_livreur: 5000,
      montant_encaisse_vendeur: 50000,
    };

    cy.intercept("GET", "**/api/v1/tours/1", {
      statusCode: 200,
      body: { ...mockTours[0], parcels: [directVendorParcel] },
    }).as("getTourWithDirectVendor");

    visitCashPage();
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);
    cy.get('[data-cy="tab-decharge"]').click();
    cy.wait("@getTourWithDirectVendor");

    cy.get('[data-cy="tour-courier-due-total"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.equal("5000Ar");
    });
    cy.get('[data-cy="tour-vendor-direct-total"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.equal("50000Ar");
    });
    cy.contains("Encaissé par le livreur :")
      .parent()
      .invoke("text")
      .should((text) => expect(text.replace(/\s/g, "")).to.include("5000Ar"));
    cy.contains("Encaissé par l'expéditeur :")
      .parent()
      .invoke("text")
      .should((text) => expect(text.replace(/\s/g, "")).to.include("50000Ar"));
  });

  it("Test 2: Écran 07 - Validation individuelle d'un colis en caisse centrale", () => {
    visitCashPage();
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Cliquer sur le bouton Valider Caisse pour le colis 501
    cy.get('[data-cy="btn-validate-cash-501"]').scrollIntoView().should("be.visible").click();
    cy.wait("@closeParcel501").its("request.body").should((body) => {
      expect(body.status).to.equal("CLOTURE_CAISSE");
    });

    cy.get('[data-cy="cash-success-banner"]')
      .should("be.visible")
      .and("contain", "validé et clôturé en caisse");
  });

  it("Test 3: Écran 07 - Validation groupée de plusieurs colis en caisse centrale", () => {
    visitCashPage();
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Cocher le select all
    cy.get('[data-cy="select-all-cash-cards"]').click();

    // Le bouton d'action groupée apparaît
    cy.get('[data-cy="btn-bulk-validate-cash"]')
      .should("be.visible")
      .and("contain", "Valider la Caisse (2 colis)")
      .click();

    cy.wait("@bulkCloseCash").its("request.body").should((body) => {
      expect(body.parcel_ids).to.deep.equal([501, 502]);
    });

    cy.get('[data-cy="cash-success-banner"]')
      .should("be.visible")
      .and("contain", "2 colis validé(s) avec succès");
    // ⏸️ PAUSE DE 3 SECONDES : Observer la validation de caisse réussie
    cy.wait(3000);
  });

  it("Test 4: Écran 08 - Décharge de tournée, calcul d'écart parfait et clôture équilibrée", () => {
    visitCashPage();
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Basculer vers l'onglet Décharge
    cy.get('[data-cy="tab-decharge"]').click();
    cy.wait("@getTourDetail");

    // Vérifier la décharge de la tournée 1
    cy.get('[data-cy="tour-reconciliation-panel"]').should("be.visible");
    cy.contains("Décharge Financière — Tournée #1").should("be.visible");
    cy.contains("Rakoto Jean (Livreur 01)").should("be.visible");
    cy.get('[data-cy="tour-parcel-courier-501"]')
      .should("contain", "Rakoto Jean (Livreur 01)");

    // Total théorique attendu = 55 000 + 34 000 + 0 = 89 000 Ar
    cy.contains("89 000 Ar").should("be.visible");

    // Ajuster le cash à 55 000 et le mobile à 34 000 (total = 89 000 Ar, écart = 0 Ar)
    cy.get('[data-cy="input-remitted-cash"]').clear().type("55000");
    cy.get('[data-cy="input-remitted-mobile"]').clear().type("34000");
    cy.get('[data-cy="input-mobile-reference"]').type("TEST-MV-001");
    cy.get('[data-cy="input-remitted-expenses"]').clear().type("0");

    // Alerte Caisse Parfaitement Équilibrée
    cy.get('[data-cy="alert-balance-perfect"]').should("be.visible");
    cy.get('[data-cy="cash-discrepancy-value"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.equal("0Ar");
    });
    // ⏸️ PAUSE DE 3 SECONDES : Observer la caisse parfaitement équilibrée (Écart = 0 Ar)
    cy.wait(3000);

    // Valider la clôture
    cy.get('[data-cy="btn-confirm-close-tour"]').click();
    cy.wait("@closeTour").its("request.body").should((body) => {
      expect(body.cash_and_mobile_remitted).to.equal(89000);
    });

    // Le reçu de décharge s'ouvre
    cy.get('[data-cy="modal-discharge-receipt"]').should("be.visible");
    cy.get('[data-cy="modal-discharge-receipt"]').should(
      "contain",
      "Bordereau de Décharge au Quai"
    );
    cy.get('[data-cy="modal-discharge-receipt"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.include("89000Ar");
    });
    cy.get('[data-cy="modal-discharge-receipt"]').within(() => {
      // ⏸️ PAUSE DE 3 SECONDES : Observer le reçu officiel de décharge
      cy.wait(3000);
      cy.get('[data-cy="btn-close-receipt-modal"]').click();
    });
    cy.get('[data-cy="modal-discharge-receipt"]').should("not.exist");
  });

  it("Test 5: Écran 08 - Décharge avec déficit de caisse déclenchant l'alerte litige DEFICIT_COD", () => {
    visitCashPage();
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Basculer vers l'onglet Décharge
    cy.get('[data-cy="tab-decharge"]').click();
    cy.wait("@getTourDetail");

    // Le livreur ne remet que 70 000 Ar au lieu de 89 000 Ar (déficit de -19 000 Ar)
    cy.get('[data-cy="input-remitted-cash"]').clear().type("50000");
    cy.get('[data-cy="input-remitted-mobile"]').clear().type("20000");
    cy.get('[data-cy="input-mobile-reference"]').type("TEST-MV-002");
    cy.get('[data-cy="input-remitted-expenses"]').clear().type("0");

    // Alerte rouge de déficit
    cy.get('[data-cy="alert-balance-deficit"]')
      .should("be.visible")
      .and("contain", "DEFICIT_COD");
    cy.get('[data-cy="alert-balance-deficit"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.include("DéficitdeCaisse:19 000Ar".replace(/\s/g, ""));
    });

    cy.get('[data-cy="cash-discrepancy-value"]').invoke("text").should((text) => {
      expect(text.replace(/\s/g, "")).to.equal("-19000Ar");
    });
    // ⏸️ PAUSE DE 3 SECONDES : Observer l'alerte de déficit et calcul du litige
    cy.wait(3000);

    // Clôture avec litige
    cy.get('[data-cy="btn-confirm-close-tour"]').click();
    cy.wait("@closeTour").its("request.body").should((body) => {
      expect(body.cash_and_mobile_remitted).to.equal(70000);
    });

    // Reçu avec mention de l'écart
    cy.get('[data-cy="modal-discharge-receipt"]').should("be.visible").within(() => {
      cy.contains("-19 000 Ar").should("be.visible");
      cy.get('[data-cy="btn-close-receipt-modal"]').click();
    });
  });
});
