# Flux des statuts colis — TMS Express

> Récapitulatif du cycle de vie d'un colis tel qu'il est appliqué par le code au 2026-12-13.
> Source de vérité des transitions : `backend/app/domain/state_machine/parcel_fsm.py` (`ALLOWED_TRANSITIONS`).
> Boutons : `frontend/src/app/tracking/page.tsx` (Suivi), `dispatch/page.tsx` (Dispatch), `cash/page.tsx` (Caisse).

## Vue d'ensemble

```
                         ┌──────────────── Gare (province) ────────────────┐
                         │                                                  ▼
 Réception ─► EN_DEPOT ─► ASSIGNE ─► EN_COURS ─┬─► LIVRE ─► ENCAISSE ─┐  SOUS_TRAITE
   (Hub)        ▲   ▲      (dispatch)  (tournée │                      │
                │   │                 démarrée) ├─► LIVRE_ENCAISSE ────┼─► CLOTURE_CAISSE
                │   │                           │                      │      (fin)
                │   │                           ├─► REPORTE ◄──┐       │
                │   └──── Remis au bureau ──────┤      │       │       │
                │                               └─► ANNULE_RETOUR ─────┴─► RETOUR_BOUTIQUE
                └──────── Remis au bureau ─────────────────┘                  (fin)

 Tout statut non final (EN_DEPOT, ASSIGNE, EN_COURS, REPORTE, SOUS_TRAITE) ─► ANNULE (fin, colis au quai)
```

## Statut par statut

| Statut | Signification | Peut passer à | Où / comment |
|---|---|---|---|
| **EN_DEPOT** | Colis au Hub, sans livreur | ASSIGNE, SOUS_TRAITE | **Dispatch** : affecter un livreur. **Gare** : colis province confié à une coopérative |
| **ASSIGNE** | Affecté à un livreur et à une tournée, pas encore parti | EN_COURS, SOUS_TRAITE, ASSIGNE (autre livreur), EN_DEPOT | **Démarrer la tournée** passe en EN_COURS. **Réassigner** change de livreur |
| **EN_COURS** | Livreur parti en tournée | LIVRE, ENCAISSE, LIVRE_ENCAISSE, REPORTE, ANNULE_RETOUR, ASSIGNE, SOUS_TRAITE | **Suivi** : Livré, Encaisser, Déjà réglé, Reporter, Refus, Gare. Réassigner en urgence : Super Admin seulement |
| **REPORTE** | Client a demandé une autre date | REPORTE (**date seulement**), ASSIGNE, EN_DEPOT | **Changer la date** (le motif est conservé), **Remis au bureau**, ou réassignation directe au dispatch. ❌ Plus de refus possible |
| **ANNULE_RETOUR** | Refusé par le client | REPORTE, EN_DEPOT, RETOUR_BOUTIQUE | **Reporter**, **Remis au bureau**. ❌ Pas de second refus. Les frais de retour sont réclamés à l'expéditeur |
| **SOUS_TRAITE** | Confié à une gare ou coopérative (province) | LIVRE, ENCAISSE, LIVRE_ENCAISSE, REPORTE, ANNULE_RETOUR, EN_DEPOT, CLOTURE_CAISSE | Suivi de la gare |
| **LIVRE** | Remis au destinataire, argent pas encore encaissé | ENCAISSE, LIVRE_ENCAISSE, CLOTURE_CAISSE | **Encaisser COD** |
| **ENCAISSE** | Argent encaissé | CLOTURE_CAISSE | **Caisse** : validation |
| **LIVRE_ENCAISSE** | Livré et payé en une seule fois | CLOTURE_CAISSE | **Caisse** : validation |
| **CLOTURE_CAISSE** | Validé en comptabilité | — (statut final) | Plus aucune modification |
| **ANNULE** | Commande annulée : colis remis au quai | — (statut final) | **Suivi** : bouton **Annuler** (motif obligatoire) sur En dépôt, Assigné, En cours, Reporté, Sous-traité. Livreur et tournée restent mémorisés pour le relevé |
| **RETOUR_BOUTIQUE** | Rendu à l'expéditeur | — (statut final) | ⚠️ Aucun bouton dans l'interface (voir plus bas) |

## Reporté / Refusé

| Statut | Reporter | Refus | Remis au bureau |
|---|---|---|---|
| Reporté | ✅ date seulement | ❌ | ✅ |
| Refusé | ✅ | ❌ | ✅ |

- **Changer la date** d'un colis reporté : seule la date change, le motif du premier report est conservé. La même date ou une date absente est refusée. L'historique note « Changement de date du report : ancienne date -> nouvelle date ».
- **Refusé puis reporté** : la note de frais saisie au refus est remplacée par le motif du report. Ces frais ne sont donc plus comptés dans le règlement de l'expéditeur.

## Annulé (ANNULE)

- **Affiché, jamais compté** : le COD et les frais d'un colis annulé apparaissent pour information dans l'historique, le suivi, la caisse, la décharge de tournée, la feuille de route, le relevé expéditeur (CRM) et le tableau de bord. Ils n'entrent dans aucun total : ni caisse, ni dû livreur, ni reversement, ni frais réclamés à l'expéditeur.
- **Statut final** : pas de `RETOUR_BOUTIQUE` ensuite, car le reversement facture à l'expéditeur les frais de tout `RETOUR_BOUTIQUE` (règle du refus).
- **Historique** : la ligne d'annulation note « pour information : COD X Ar, frais Y Ar (non comptés) ». La ligne d'un refus note aussi COD et frais, sans changer sa règle.
- **Base existante** : au démarrage, le backend ajoute `ANNULE` à la contrainte `colis_statut_check` s'il manque (élargissement seul, aucune donnée modifiée).

## Règles transverses

- **Mise en attente (Mémo / Attente)** : tant qu'un colis est en attente, impossible de le livrer, l'encaisser, le refuser, le reporter, le sous-traiter ou le rendre à la boutique.
- **Remis au bureau** : possible uniquement pour un colis Reporté ou Refusé. Il repasse en dépôt (EN_DEPOT), sans livreur ni tournée, et **n'est jamais réassigné automatiquement**. Le total de son ancienne tournée est recalculé et l'historique enregistre une ligne `RETOUR_DEPOT`.
- **Réassignation d'un colis en cours (EN_COURS)** : réservée au Super Admin, avec un motif obligatoire.
- **Statuts finaux** : CLOTURE_CAISSE et RETOUR_BOUTIQUE. Plus rien n'est possible ensuite.

## Ce qui manque dans le projet

1. **RETOUR_BOUTIQUE n'a aucun bouton.** Le serveur sait faire passer un colis refusé en « rendu à l'expéditeur », mais aucun écran ne le propose. Les colis refusés s'arrêtent donc en dépôt.
2. **Sur un colis EN_DEPOT, l'écran de suivi affiche quand même Livré, Encaisser, Reporter et Refus.** Le serveur refuse ces actions tant que le colis n'est pas assigné, donc l'utilisateur obtient une erreur.
