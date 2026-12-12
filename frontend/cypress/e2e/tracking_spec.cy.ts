describe("Écran 05 : Pointage Terrain & Écran 06 : Cockpit KPIs - Tests E2E Cypress", () => {
  const mockParcels = [
    {
      id: 301,
      tracking_number: "0001",
      reception_date: "2026-11-08",
      vendor_id: 1,
      sender_name: "Mod'Tanà Boutique",
      sender_type: "CYBERMARCHAND",
      recipient_name: "Rasoa Nirina",
      recipient_phone: "0341234567",
      recipient_phone_formatted: "034 12 345 67",
      operator: "AIRTEL",
      delivery_address: "Itaosy Cité près Pharmacie",
      designation: "Robe de soirée en soie",
      axis: "AXE_ITAOSY",
      axis_label: "Axe Itaosy (67Ha / Itaosy / Bemasoandro)",
      flux_type: "COD",
      merchandise_amount: 45000,
      delivery_fee: 5000,
      total_to_collect: 50000,
      total_to_collect_formatted: "50 000 Ar",
      partner_fee: 0,
      status: "ASSIGNE",
      status_label: "Assigné en Tournée",
      tour_id: 1,
      courier_id: 1,
      receptionniste_id: 11,
      active: true,
    },
    {
      id: 302,
      tracking_number: "0002",
      reception_date: "2026-11-08",
      vendor_id: 2,
      sender_name: "Cabinet Juridique Tanà",
      sender_type: "ENTREPRISE",
      recipient_name: "Société Fiadanana",
      recipient_phone: "0325544332",
      recipient_phone_formatted: "032 55 443 32",
      operator: "ORANGE",
      delivery_address: "Zone Galaxy Andraharo Lot 4",
      designation: "Dossier audit & contrats",
      axis: "AXE_IVATO",
      axis_label: "Axe Ivato (RN4 Digue & Aéroport)",
      flux_type: "SIMPLE",
      merchandise_amount: 0,
      delivery_fee: 6000,
      total_to_collect: 6000,
      total_to_collect_formatted: "6 000 Ar",
      partner_fee: 0,
      status: "EN_COURS",
      status_label: "En Cours de Livraison",
      tour_id: 1,
      courier_id: 1,
      receptionniste_id: 12,
      active: true,
    },
    {
      id: 303,
      tracking_number: "0003",
      reception_date: "2026-11-08",
      vendor_id: 1,
      sender_name: "Mod'Tanà Boutique",
      sender_type: "CYBERMARCHAND",
      recipient_name: "M. Rakoto Andry",
      recipient_phone: "0331122334",
      recipient_phone_formatted: "033 11 223 34",
      operator: "AIRTEL",
      delivery_address: "Ankorondrano près BNI",
      designation: "Chaussures en cuir",
      axis: "AXE_SABOTSY_NAMEHANA",
      axis_label: "Axe Sabotsy Namehana (Ankadikely / RN3)",
      flux_type: "COD",
      merchandise_amount: 60000,
      delivery_fee: 5000,
      total_to_collect: 65000,
      total_to_collect_formatted: "65 000 Ar",
      partner_fee: 0,
      status: "EN_COURS",
      status_label: "En Cours de Livraison",
      tour_id: 1,
      courier_id: 1,
      receptionniste_id: 11,
      active: true,
    },
    {
      id: 304,
      tracking_number: "0004",
      reception_date: "2026-11-08",
      vendor_id: 3,
      sender_name: "Rasoamalala Hanta",
      sender_type: "PARTICULIER",
      recipient_name: "Paul Hery (Toamasina)",
      recipient_phone: "0348877665",
      recipient_phone_formatted: "034 88 776 65",
      operator: "AIRTEL",
      delivery_address: "Gare Ambodivona Guichet Cotisse vers Toamasina",
      designation: "Effets personnels et panier d'artisanat",
      axis: "AXE_PROVINCE",
      axis_label: "AXE PROVINCES & GARES ROUTIÈRES",
      flux_type: "PROVINCE",
      merchandise_amount: 30000,
      delivery_fee: 10000,
      total_to_collect: 40000,
      total_to_collect_formatted: "40 000 Ar",
      partner_fee: 10000,
      status: "ASSIGNE",
      status_label: "Assigné en Tournée",
      tour_id: 2,
      courier_id: 4,
      receptionniste_id: 12,
      active: true,
    },
  ];

  const mockTours = [
    {
      id: 1,
      tour_date: "2026-11-08",
      courier_id: 1,
      courier_name: "RAKOTO Jean",
      courier_phone: "0341122233",
      courier_phone_formatted: "034 11 222 33",
      courier_vehicle: "Moto Cross 150cc",
      status: "ASSIGNE",
      theoretical_total: 121000,
      actual_remitted: 0,
      discrepancy: -121000,
      parcels_count: 3,
    },
    {
      id: 2,
      tour_date: "2026-11-08",
      courier_id: 4,
      courier_name: "RAZAFI Paul (Livreur)",
      courier_phone: "0381020304",
      courier_phone_formatted: "038 10 203 04",
      courier_vehicle: "Moto 125cc",
      status: "ASSIGNE",
      theoretical_total: 40000,
      actual_remitted: 0,
      discrepancy: -40000,
      parcels_count: 1,
    },
  ];

  const mockCouriers = [
    {
      id: 1,
      name: "RAKOTO Jean",
      phone: "0341122233",
      phone_formatted: "034 11 222 33",
      vehicle_type: "Moto Cross 150cc",
      active: true,
    },
    {
      id: 4,
      name: "RAZAFI Paul (Livreur)",
      phone: "0381020304",
      phone_formatted: "038 10 203 04",
      vehicle_type: "Moto 125cc",
      active: true,
    },
  ];

  beforeEach(() => {
    // Intercept common endpoints
    cy.intercept("GET", "**/api/v1/parcels*", {
      statusCode: 200,
      body: mockParcels,
    }).as("getParcels");

    cy.intercept("GET", "**/api/v1/tours*", {
      statusCode: 200,
      body: mockTours,
    }).as("getTours");

    cy.intercept("GET", "**/api/v1/couriers*", {
      statusCode: 200,
      body: mockCouriers,
    }).as("getCouriers");

    cy.intercept("GET", "**/api/v1/auth/users*", {
      statusCode: 200,
      body: [
        {
          id: 11,
          username: "aina",
          email: "aina@example.test",
          role: "RECEPTIONNISTE",
          nom_complet: "Aina Razafy",
          actif: true,
        },
        {
          id: 12,
          username: "faly",
          email: "faly@example.test",
          role: "RECEPTIONNISTE",
          nom_complet: "Faly Rabe",
          actif: true,
        },
      ],
    }).as("getReceptionists");

    cy.intercept("POST", "**/api/v1/tours/1/start", {
      statusCode: 200,
      body: {
        ...mockTours[0],
        status: "EN_COURS",
      },
    }).as("startTour");

    cy.intercept("PATCH", "**/api/v1/parcels/301/status", (req) => {
      req.reply({
        statusCode: 200,
        body: {
          ...mockParcels[0],
          status: req.body.status,
          payment_method: req.body.payment_method || "MVOLA",
        },
      });
    }).as("deliverParcel");

    cy.intercept("POST", "**/api/v1/parcels/301/prepaid", (req) => {
      req.reply({
        statusCode: 200,
        body: {
          ...mockParcels[0],
          merchandise_amount: 0,
          delivery_fee: 0,
          total_to_collect: 0,
          total_to_collect_formatted: "0 Ar",
          flux_type: "SIMPLE",
          payment_method: req.body.payment_method || "MVOLA",
          observation: "Paiement anticipé intégral MVOLA (COD neutralisé)",
        },
      });
    }).as("prepayParcel301");

    cy.intercept("PATCH", "**/api/v1/parcels/302/status", {
      statusCode: 200,
      body: {
        ...mockParcels[1],
        status: "REPORTE",
        reschedule_date: "2026-11-10",
        incident_reason: "Client absent au rendez-vous",
      },
    }).as("rescheduleParcel");

    cy.intercept("PATCH", "**/api/v1/parcels/303/status", (req) => {
      if (req.body.status === "LIVRE") {
        req.reply({
          statusCode: 200,
          body: {
            ...mockParcels[2],
            status: "LIVRE",
            payment_method: null,
          },
        });
      } else if (req.body.status === "ENCAISSE") {
        req.reply({
          statusCode: 200,
          body: {
            ...mockParcels[2],
            status: "ENCAISSE",
            payment_method: req.body.payment_method || "ESPECES",
          },
        });
      } else {
        req.reply({
          statusCode: 200,
          body: {
            ...mockParcels[2],
            status: "ANNULE_RETOUR",
            incident_reason: req.body.incident_reason || "Refus client : article non conforme",
          },
        });
      }
    }).as("cancelParcel");

    cy.intercept("PATCH", "**/api/v1/parcels/304/status", (req) => {
      if (req.body.status === "SOUS_TRAITE") {
        req.reply({
          statusCode: 200,
          body: {
            ...mockParcels[3],
            status: "SOUS_TRAITE",
            partner_name: req.body.partner_name || "Cotisse Transport",
            partner_reference: req.body.partner_reference || "COT-99482",
            partner_fee: req.body.partner_fee || 10000,
            vehicle_plate: req.body.vehicle_plate || "1234 TAB",
            driver_contact: req.body.driver_contact || "Rakoto 034 11 222 33",
          },
        });
      } else if (req.body.status === "ENCAISSE" || req.body.status === "LIVRE_ENCAISSE") {
        req.reply({
          statusCode: 200,
          body: {
            ...mockParcels[3],
            status: "ENCAISSE",
            payment_method: req.body.payment_method || "MVOLA",
          },
        });
      }
    }).as("outsourceParcel");

    cy.intercept("PATCH", "**/api/v1/parcels/*/contact", (req) => {
      req.reply({
        statusCode: 200,
        body: {
          ...mockParcels[2],
          recipient_phone: req.body.recipient_phone || "0369988776",
          recipient_phone_formatted: "036 99 887 76",
          operator: "TELMA",
        },
      });
    }).as("updateParcelContact");
  });

  it("Test 1: Écran 06 Cockpit - Vérification de la Barre de Progression Segmentée et des 4 Métriques d'Activité", () => {
    cy.visit("/");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Vérifier le titre et le statut opérationnel
    cy.contains("Cockpit d'Exploitation Logistique").should("be.visible");
    cy.contains("Direct GMT+3").should("be.visible");

    // Vérifier la présence de la section de progression segmentée (CDC Écran 06)
    cy.get('[data-cy="segmented-progress-section"]').should("be.visible");
    cy.contains("Progression Globale de la Journée").should("be.visible");

    // Vérifier les 4 cartes de métriques d'activité
    cy.get('[data-cy="metric-total-shipments"]').within(() => {
      cy.contains("Expéditions Totales").should("be.visible");
      cy.contains("4").should("be.visible");
    });

    cy.get('[data-cy="metric-success-rate"]').within(() => {
      cy.contains("Taux de Succès").should("be.visible");
    });

    cy.get('[data-cy="metric-in-progress"]').within(() => {
      cy.contains("Colis en Distribution").should("be.visible");
      cy.contains("4").should("be.visible");
    });

    cy.get('[data-cy="metric-cod-recovered"]').within(() => {
      cy.contains("Montant COD Recouvré").should("be.visible");
    });

    // Vérifier les cartes des tournées en direct
    cy.get('[data-cy="tour-card-1"]').should("be.visible");
    cy.get('[data-cy="tour-card-1"]').within(() => {
      cy.contains("RAKOTO Jean").should("be.visible");
      cy.contains("Moto Cross 150cc").should("be.visible");
      cy.contains("Tournée #1").should("be.visible");
    });

    cy.get('[data-cy="tour-card-2"]').should("be.visible");
    cy.get('[data-cy="tour-card-2"]').within(() => {
      cy.contains("RAZAFI Paul (Livreur)").should("be.visible");
    });

    // ⏸️ PAUSE DE 3 SECONDES : Observer le Cockpit avec ses 4 métriques et ses tournées en direct
    cy.wait(3000);
  });

  it("affiche les filtres des agents avec le nombre de leurs colis et filtre leurs colis", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers", "@getReceptionists"]);

    cy.get('[data-cy="filter-agent-all"]').should("contain", "4");
    cy.get('[data-cy="filter-agent-11"]').should("contain", "Aina Razafy").and("contain", "2");
    cy.get('[data-cy="filter-agent-12"]').should("contain", "Faly Rabe").and("contain", "2");

    cy.get('[data-cy="filter-agent-11"]').click();
    cy.get('[data-cy="parcel-row-301"]').should("be.visible");
    cy.get('[data-cy="parcel-row-303"]').should("be.visible");
    cy.get('[data-cy="parcel-row-302"]').should("not.exist");
    cy.get('[data-cy="parcel-row-304"]').should("not.exist");

    cy.get('[data-cy="filter-agent-all"]').click();
    cy.get('[data-cy="parcel-row-304"]').should("be.visible");
  });

  it("Test 2: Écran 05 Pointage - Démarrage de Tournée et Validation de Livraison (LIVRE_ENCAISSE)", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    cy.contains("Écran 05 : Pointage Terrain & Suivi en Direct").should("be.visible");

    // Sélectionner la Tournée #1
    cy.get('[data-cy="tour-selector"]').select("1");

    // Le bouton de lancement de tournée est présent car la tournée est ASSIGNE
    cy.get('[data-cy="btn-start-tour"]').should("be.visible").click();
    cy.wait("@startTour");

    // Bannière de confirmation
    cy.get('[data-cy="feedback-banner"]')
      .should("be.visible")
      .and("contain", "Tournée #1 démarrée avec succès");

    // ⏸️ PAUSE DE 3 SECONDES : Observer le démarrage de la tournée #1
    cy.wait(3000);

    // Cliquer sur le bouton Livré & Encaissé pour le colis 301
    cy.get('[data-cy="btn-deliver-301"]').should("be.visible").click();

    // Modal de validation
    cy.get('[data-cy="modal-deliver"]').should("be.visible");
    cy.get('[data-cy="modal-deliver"]').within(() => {
      cy.contains("50 000 Ar").should("be.visible");
      // Encaissement par le livreur : espèces uniquement (pas de mobile money côté livreur)
      cy.get('[data-cy="btn-confirm-deliver"]').click();
    });

    cy.wait("@deliverParcel").its("request.body").should((body) => {
      expect(body.status).to.equal("LIVRE_ENCAISSE");
      expect(body.payment_method).to.equal("ESPECES");
    });

    // Vérifier la bannière et le badge mis à jour
    cy.get('[data-cy="feedback-banner"]')
      .should("be.visible")
      .and("contain", "Pointage validé");
    cy.get('[data-cy="parcel-row-301"]').within(() => {
      cy.contains("Livré & Encaissé").should("be.visible");
      cy.contains("Encaissé via ESPECES").should("be.visible");
    });

    // ⏸️ PAUSE DE 3 SECONDES : Observer le statut Livré & Encaissé (MVOLA)
    cy.wait(3000);
  });

  it("répartit le COD direct expéditeur et ne réclame au livreur que les frais", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);
    cy.get('[data-cy="tour-selector"]').select("1");
    cy.get('[data-cy="btn-start-tour"]').click();
    cy.wait("@startTour");

    cy.get('[data-cy="btn-deliver-301"]').click();
    cy.get('[data-cy="modal-deliver"]').within(() => {
      cy.get('[data-cy="collection-location-vendor"]').click();
      cy.get('[data-cy="vendor-split-cod_seul"]').click();
      cy.get('[data-cy="payment-method-mvola"]').click();
      // Référence de transaction obligatoire pour un encaissement virtuel (hors livreur)
      cy.get('input[placeholder^="Ex: Ref MVola"]').type("MVO-TEST-301");
      cy.get('[data-cy="btn-confirm-deliver"]').click();
    });

    cy.wait("@deliverParcel").its("request.body").should((body) => {
      expect(body.encaissement_lieu).to.equal("DIRECT_VENDEUR");
      expect(body.repartition_vendeur).to.equal("COD_SEUL");
      expect(body.montant_encaisse_livreur).to.equal(5000);
      expect(body.montant_encaisse_vendeur).to.equal(45000);
      expect(body.payment_method).to.equal("MVOLA");
    });
    cy.get('[data-cy="encaissement-lieu-badge-301"]')
      .should("be.visible")
      .and("contain", "COD Expéditeur");
  });

  it("Test 3: Écran 05 Pointage - Signalement de Report avec Date et Motif Circonstancié (REPORTE)", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Cliquer sur Reporter pour le colis 302
    cy.get('[data-cy="btn-reschedule-302"]').should("be.visible").click();

    cy.get('[data-cy="modal-reschedule"]').should("be.visible");
    cy.get('[data-cy="modal-reschedule"]').within(() => {
      cy.get('[data-cy="reschedule-date-input"]').clear().type("2026-11-10");
      cy.get('[data-cy="reschedule-reason-select"]').select("Client absent au rendez-vous");
      cy.get('[data-cy="btn-confirm-reschedule"]').click();
    });

    cy.wait("@rescheduleParcel").its("request.body").should((body) => {
      expect(body.status).to.equal("REPORTE");
      expect(body.reschedule_date).to.equal("2026-11-10");
      expect(body.incident_reason).to.equal("Client absent au rendez-vous");
    });

    cy.get('[data-cy="parcel-row-302"]').within(() => {
      cy.contains("Reporté").should("be.visible");
      cy.contains("Reporté au 2026-11-10").should("be.visible");
    });

    // ⏸️ PAUSE DE 3 SECONDES : Observer le colis reporté avec son motif
    cy.wait(3000);
  });

  it("Test 4: Écran 05 Pointage - Signalement de Refus / Annulation (ANNULE_RETOUR)", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Cliquer sur Refus pour le colis 303
    cy.get('[data-cy="btn-cancel-303"]').should("be.visible").click();

    cy.get('[data-cy="modal-cancel"]').should("be.visible");
    cy.get('[data-cy="modal-cancel"]').within(() => {
      cy.get('[data-cy="cancel-reason-select"]').select("Refus client : article non conforme");
      cy.get('[data-cy="btn-confirm-cancel"]').click();
    });

    cy.wait("@cancelParcel").its("request.body").should((body) => {
      expect(body.status).to.equal("ANNULE_RETOUR");
      // Règle : un colis avec frais => frais à réclamer chez l'expéditeur (ajouté au motif)
      expect(body.incident_reason).to.contain("Refus client : article non conforme");
      expect(body.incident_reason).to.contain("Frais à réclamer chez l'expéditeur");
    });

    cy.get('[data-cy="parcel-row-303"]').within(() => {
      cy.contains("Annulé / Retour").should("be.visible");
      cy.contains("Motif annulation : Refus client : article non conforme").should("be.visible");
    });

    // ⏸️ PAUSE DE 3 SECONDES : Observer le colis annulé / refusé
    cy.wait(3000);
  });

  it("Test 5: Écran 05 Pointage - Dépôt en Gare Routière Province (SOUS_TRAITE) & Encaissement COD après Réception Coordonnées Chauffeur", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Cliquer sur Gare pour le colis 304 (Province)
    cy.get('[data-cy="btn-outsource-304"]').should("be.visible").click();

    cy.get('[data-cy="modal-outsource"]').should("be.visible");
    cy.get('[data-cy="modal-outsource"]').within(() => {
      cy.get('[data-cy="outsource-partner-select"]').select("Cotisse Transport");
      cy.get('[data-cy="outsource-ref-input"]').clear().type("COT-99482");
      cy.get('[data-cy="outsource-plate-input"]').clear().type("1234 TAB");
      cy.get('[data-cy="outsource-driver-input"]').clear().type("Rakoto 034 11 222 33");
      cy.get('[data-cy="outsource-fee-input"]').clear().type("10000");
      cy.get('[data-cy="btn-confirm-outsource"]').click();
    });

    cy.wait("@outsourceParcel").its("request.body").should((body) => {
      expect(body.status).to.equal("SOUS_TRAITE");
      expect(body.partner_name).to.equal("Cotisse Transport");
      expect(body.partner_reference).to.equal("COT-99482");
      expect(body.partner_fee).to.be.at.least(10000);
      expect(body.vehicle_plate).to.equal("1234 TAB");
      expect(body.driver_contact).to.equal("Rakoto 034 11 222 33");
    });

    cy.get('[data-cy="parcel-row-304"]').within(() => {
      cy.contains("Sous-traité Gare").should("be.visible");
      cy.contains("Cotisse Transport").should("be.visible");
      cy.contains("COT-99482").should("be.visible");
      cy.contains("1234 TAB").should("be.visible");
      cy.contains("Rakoto 034 11 222 33").should("be.visible");
      // Le bouton d'encaissement COD est maintenant visible pour ce colis province sous-traité
      cy.get('[data-cy="btn-collect-province-cod-304"]').should("be.visible").click();
    });

    // Modale d'encaissement du COD Province
    cy.get('[data-cy="modal-deliver"]').should("be.visible");
    cy.get('[data-cy="modal-deliver"]').within(() => {
      cy.contains("40 000 Ar").should("be.visible");
      // Mobile money uniquement au siège (quai) ou chez l'expéditeur, jamais par le livreur
      cy.get('[data-cy="collection-location-siege"]').click();
      cy.get('[data-cy="payment-method-mvola"]').click();
      // Référence de transaction obligatoire pour un encaissement virtuel
      cy.get('input[placeholder^="Ex: Ref MVola"]').type("MVO-PROV-304");
      cy.get('[data-cy="btn-confirm-deliver"]').click();
    });

    cy.wait("@outsourceParcel").its("request.body").should((body) => {
      expect(body.status).to.equal("ENCAISSE");
      expect(body.payment_method).to.equal("MVOLA");
    });

    cy.get('[data-cy="parcel-row-304"]').within(() => {
      cy.contains("Encaissé").should("be.visible");
    });

    // ⏸️ PAUSE DE 3 SECONDES : Observer la sous-traitance province et l'encaissement
    cy.wait(3000);
  });

  it("Test 6: Écran 05 - Création Dynamique et Persistance d'un Nouveau Motif de Refus (Non codé en dur)", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Ouvrir la modale Refus sur le colis 303
    cy.get('[data-cy="btn-cancel-303"]').should("be.visible").click();
    cy.get('[data-cy="modal-cancel"]').should("be.visible");

    // Cliquer sur le bouton de création d'un motif
    cy.get('[data-cy="btn-toggle-create-cancel-reason"]').should("be.visible").click();
    cy.get('[data-cy="input-new-cancel-reason"]')
      .should("be.visible")
      .type("Client parti en voyage imprévu à Antsirabe");

    cy.get('[data-cy="btn-save-new-cancel-reason"]').click();

    // Vérifier que le nouveau motif est maintenant sélectionné dans le menu déroulant
    cy.get('[data-cy="cancel-reason-select"]').should(
      "have.value",
      "Client parti en voyage imprévu à Antsirabe"
    );

    // Valider le refus avec ce nouveau motif
    cy.get('[data-cy="btn-confirm-cancel"]').click();

    cy.wait("@cancelParcel").its("request.body").should((body) => {
      expect(body.status).to.equal("ANNULE_RETOUR");
      expect(body.incident_reason).to.contain("Client parti en voyage imprévu à Antsirabe");
      expect(body.incident_reason).to.contain("Frais à réclamer chez l'expéditeur");
    });

    // ⏸️ PAUSE DE 3 SECONDES : Observer la validation du refus avec motif personnalisé dynamique
    cy.wait(3000);
  });

  it("Test 7: Écran 05 - Vérification Regex Stricte des Numéros Malgaches (CDC 7.1) & Correction en Direct", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Ouvrir la modale de refus sur le colis 303
    cy.get('[data-cy="btn-cancel-303"]').should("be.visible").click();
    cy.get('[data-cy="phone-verification-box"]').should("be.visible");

    // 1. Tester un numéro avec préfixe invalide (039)
    cy.get('[data-cy="test-recipient-phone-input"]')
      .clear()
      .type("0391234567");
    cy.get('[data-cy="phone-regex-error"]')
      .should("be.visible")
      .and("contain", "039")
      .and("contain", "non valide");
    cy.get('[data-cy="btn-update-parcel-phone"]').should("be.disabled");

    // 2. Tester un numéro incomplet (trop court : 7 chiffres)
    cy.get('[data-cy="test-recipient-phone-input"]')
      .clear()
      .type("0341234");
    cy.get('[data-cy="phone-regex-error"]')
      .should("be.visible")
      .and("contain", "7/10 chiffres");
    cy.get('[data-cy="btn-update-parcel-phone"]').should("be.disabled");

    // 3. Tester un numéro valide Telma avec espaces et international (+261 36 99 887 76)
    cy.get('[data-cy="test-recipient-phone-input"]')
      .clear()
      .type("+261 36 99 887 76");
    cy.get('[data-cy="phone-regex-success"]')
      .should("be.visible")
      .and("contain", "036 99 887 76")
      .and("contain", "TELMA");
    cy.get('[data-cy="btn-update-parcel-phone"]').should("not.be.disabled");

    // ⏸️ PAUSE DE 3 SECONDES : Observer la détection du numéro Telma 036
    cy.wait(3000);

    // 4. Appliquer la correction du numéro sur le colis
    cy.get('[data-cy="btn-update-parcel-phone"]').click();
    cy.wait("@updateParcelContact").its("request.body").should((body) => {
      expect(body.recipient_phone).to.equal("0369988776");
    });

    cy.get('[data-cy="phone-update-success"]')
      .should("be.visible")
      .and("contain", "036 99 887 76");

    // ⏸️ PAUSE DE 3 SECONDES : Observer la mise à jour en direct du contact
    cy.wait(3000);
  });

  it("Test 8: Écran 05 - Encaissement Mobile Money avec Détection de l'Opérateur (Telma/Orange/Airtel)", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Ouvrir la modale d'encaissement sur le colis 301
    cy.get('[data-cy="btn-deliver-301"]').should("be.visible").click();
    // Le mobile money n'existe que pour un encaissement au siège ou chez le vendeur (pas par le livreur)
    cy.get('[data-cy="collection-location-siege"]').click();
    cy.get('[data-cy="payment-method-mvola"]').click();

    // La boîte de vérification Mobile Money s'affiche
    // La boîte est dans la modale, potentiellement sous la zone visible : on la fait défiler
    cy.get('[data-cy="mobile-money-verification-box"]').scrollIntoView().should("be.visible");

    // Saisir un numéro Orange (032) alors qu'on encaisse par MVola (Telma)
    cy.get('[data-cy="mobile-money-phone-input"]')
      .clear()
      .type("0321122334");
    cy.get('[data-cy="mm-phone-success"]')
      .should("be.visible")
      .and("contain", "ORANGE")
      .and("contain", "Attention");

    // Saisir un numéro Airtel (033) : 034 est Telma, Airtel = 033 / 035
    cy.get('[data-cy="mobile-money-phone-input"]')
      .clear()
      .type("0331234567");
    cy.get('[data-cy="mm-phone-success"]')
      .should("be.visible")
      .and("contain", "033 12 345 67")
      .and("contain", "AIRTEL")
      .and("contain", "Attention");

    // Airtel (035) est également reconnu
    cy.get('[data-cy="mobile-money-phone-input"]')
      .clear()
      .type("0351234567");
    cy.get('[data-cy="mm-phone-success"]')
      .should("be.visible")
      .and("contain", "035 12 345 67")
      .and("contain", "AIRTEL")
      .and("contain", "Attention");

    // Telma (036) doit correspondre à MVola sans avertissement d'opérateur
    cy.get('[data-cy="mobile-money-phone-input"]')
      .clear()
      .type("0361234567");
    cy.get('[data-cy="mm-phone-success"]')
      .should("be.visible")
      .and("contain", "036 12 345 67")
      .and("contain", "TELMA")
      .and("not.contain", "Attention");

    // ⏸️ PAUSE DE 3 SECONDES : Observer l'analyse Mobile Money de cohérence opérateur
    cy.wait(3000);
  });

  it("Test 9: Écran 05 - Remise physique seule (LIVRÉ) puis encaissement ultérieur (ENCAISSÉ)", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Sur le colis 303 (EN_COURS), cliquer sur le bouton "Livré"
    cy.get('[data-cy="btn-deliver-only-303"]').should("be.visible").click();

    // La modale de confirmation physique s'affiche
    cy.get('[data-cy="modal-mark-delivered"]').should("be.visible");
    cy.get('[data-cy="modal-mark-delivered"]').within(() => {
      cy.contains("Confirmation de Livraison Physique").should("be.visible");
      cy.get('[data-cy="btn-confirm-mark-delivered"]').click();
    });

    cy.wait("@cancelParcel").its("request.body").should((body) => {
      expect(body.status).to.equal("LIVRE");
    });

    // Le colis passe au statut Livré et affiche le bouton Encaisser
    cy.get('[data-cy="parcel-row-303"]').within(() => {
      cy.contains("Livré").should("be.visible");
      cy.get('[data-cy="btn-deliver-303"]').should("be.visible").and("contain", "Encaisser");
    });

    // ⏸️ PAUSE DE 3 SECONDES : Observer la scission remise physique puis encaissement
    cy.wait(3000);

    // Cliquer sur le bouton Encaisser
    cy.get('[data-cy="btn-deliver-303"]').click();
    cy.get('[data-cy="modal-deliver"]').should("be.visible");
    cy.get('[data-cy="modal-deliver"]').within(() => {
      cy.contains("Validation d'Encaissement").should("be.visible");
      // Encaissement par le livreur : espèces envoyées automatiquement, pas de choix de mode
      cy.get('[data-cy="btn-confirm-deliver"]').click();
    });

    cy.wait("@cancelParcel").its("request.body").should((body) => {
      expect(body.status).to.equal("ENCAISSE");
      expect(body.payment_method).to.equal("ESPECES");
    });

    cy.get('[data-cy="parcel-row-303"]').within(() => {
      cy.contains("Encaissé").should("be.visible");
    });

    // ⏸️ PAUSE DE 3 SECONDES : Observer le colis désormais Encaissé
    cy.wait(3000);
  });

  it("Test 10: Écran 05 - Paiement intégral au cybermarchand et remise physique à 0 Ar", () => {
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    // Le colis 301 a initialement 50 000 Ar à recouvrer et affiche le bouton "Déjà Réglé"
    cy.get('[data-cy="btn-prepaid-301"]').should("be.visible").click();

    // La modale de règlement anticipé s'affiche
    cy.get('[data-cy="modal-prepaid"]').should("be.visible");
    cy.get('[data-cy="modal-prepaid"]').within(() => {
      cy.contains("Règlement Anticipé Reçu").should("be.visible");
      cy.get('[data-cy="btn-prepaid-all-vendor"]').should("contain", "0 Ar restant").click();
      cy.get('[data-cy="prepaid-channel-mvola"]').click();
      cy.get('[data-cy="prepaid-reference-input"]').type("REF-MVOLA-7788");
      cy.get('[data-cy="btn-confirm-prepaid"]').click();
    });

    cy.wait("@prepayParcel301").its("request.body").should((body) => {
      expect(body.prepaid_type).to.equal("ALL_TO_VENDOR");
      expect(body.payment_method).to.equal("MVOLA");
      expect(body.payment_reference).to.equal("REF-MVOLA-7788");
    });

    // Le montant à recouvrer est maintenant à 0 Ar (Déjà Réglé)
    cy.get('[data-cy="prepaid-zero-badge-301"]')
      .should("be.visible")
      .and("contain", "0 Ar (Déjà Réglé)");

    // Le bouton "Encaisser" a disparu pour ce colis car plus aucun COD à percevoir
    cy.get('[data-cy="btn-deliver-301"]').should("not.exist");

    // ⏸️ PAUSE DE 3 SECONDES : Observer la neutralisation du COD (0 Ar Déjà Réglé)
    cy.wait(3000);

    // Le livreur clique sur "Livré"
    cy.get('[data-cy="btn-deliver-only-301"]').should("be.visible").click();
    cy.get('[data-cy="modal-mark-delivered"]').should("be.visible");
    cy.get('[data-cy="modal-mark-delivered"]').within(() => {
      cy.contains("0 Ar (Déjà Réglé)").should("be.visible");
      cy.get('[data-cy="btn-confirm-mark-delivered"]').click();
    });

    cy.wait("@deliverParcel").its("request.body").should((body) => {
      expect(body.status).to.equal("LIVRE");
    });

    // La ligne indique maintenant "Livré & Réglé (0 Ar)"
    cy.get('[data-cy="parcel-row-301"]').within(() => {
      cy.contains("Livré & Réglé (0 Ar)").should("be.visible");
    });

    // ⏸️ PAUSE DE 3 SECONDES : Observer la clôture de livraison physique à 0 Ar
    cy.wait(3000);
  });

  it("affiche la modale de paiement anticipé sur deux colonnes sans débordement", () => {
    cy.viewport(1536, 768);
    cy.visit("/tracking");
    cy.wait(["@getParcels", "@getTours", "@getCouriers"]);

    cy.get('[data-cy="btn-prepaid-301"]').click();
    cy.get('[data-cy="modal-prepaid"] > div').should(($panel) => {
      const bounds = $panel[0].getBoundingClientRect();
      expect(bounds.top).to.be.at.least(0);
      expect(bounds.bottom).to.be.at.most(768);
      expect($panel[0].scrollHeight).to.be.at.most($panel[0].clientHeight);
    });
    cy.get('[data-cy="btn-prepaid-delivery-fee-only"]').should("not.exist");
    cy.get('[data-cy="btn-confirm-prepaid"]').should("be.visible");
  });
});
