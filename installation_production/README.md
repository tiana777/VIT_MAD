# Installation propre de TMS EXPRESS (production)

Ce dossier installe l'application **sur une machine neuve**, avec les données de départ :
axes urbains et province, zones et tarifs, 16 livreurs, partenaires, expéditeurs,
paramètres de l'entreprise, et les comptes du personnel.

Il ne contient **aucune donnée de test** (ni colis, ni tournée, ni encaissement) et **aucun mot de passe fixe** :
les mots de passe du personnel sont générés à l'installation.

## Prérequis sur la machine cible

| Logiciel | Version | Remarque |
|---|---|---|
| Python | 3.10 ou plus | Cochez « Add Python to PATH » à l'installation |
| Node.js + npm | LTS (20+) | Pour compiler le frontend (inutile avec `--sans-frontend`) |
| PostgreSQL | 14 ou plus (testé avec 18) | Service démarré, port 5432, mot de passe de l'utilisateur `postgres` connu |

## Lancer l'installation

1. Ouvrez le dossier du projet, puis double-cliquez sur **`installation_production\installer.bat`**.
   (Ou depuis un terminal à la racine : `python installation_production\installer.py --db-name tms_express_prod --host <IP-du-serveur>`)
2. Saisissez le mot de passe PostgreSQL (la saisie est masquée).
3. Attendez la fin : environnement Python, dépendances, base, données, puis compilation du frontend.

Options utiles :

| Option | Effet |
|---|---|
| `--db-name NOM` | Nom de la base (défaut `tms_express_prod`) |
| `--host IP` | Adresse du serveur vue par les postes du réseau (défaut `localhost`). Sert à régler l'API du frontend et les origines CORS. |
| `--sans-frontend` | N'installe pas ni ne compile le frontend |
| `--reinitialiser` | Autorise la **suppression** d'une base déjà remplie. Demande de retaper le nom de la base. |

## Ce que l'installation ne fait jamais sans votre accord

- Elle **n'efface jamais** une base qui contient déjà des tables. Si la base existe, elle s'arrête avec un message et ne touche à rien.
- Pour recréer une base existante, il faut `--reinitialiser` **et** retaper le nom exact de la base. Toutes ses données sont alors perdues.

## Après l'installation

1. Ouvrez **`installation_production\identifiants_initiaux.txt`** : il contient le nom d'utilisateur, le rôle et le mot de passe initial de chaque compte.
2. Connectez-vous avec chaque compte et changez le mot de passe.
3. **Supprimez `identifiants_initiaux.txt`** (il n'est pas versionné, mais il ne doit pas rester sur le poste).
4. Démarrez l'application avec **`start.bat`** à la racine du projet.

Les postes du réseau accèdent au site par `http://<IP-du-serveur>:3000`. Si cette adresse n'est pas dans `CORS_ORIGINS` (`backend\.env`), le navigateur bloque les appels : relancez l'installation avec `--host <IP>`, ou ajoutez l'adresse à la main.

## Contenu de ce dossier

| Fichier / dossier | Rôle |
|---|---|
| `installer.bat` | Lanceur Windows (cherche Python, puis lance `installer.py`) |
| `installer.py` | Orchestre l'installation (prérequis, `backend\.env`, venv, base, frontend) |
| `outils\charger_donnees.py` | Crée la base et son schéma, charge les données, crée les comptes |
| `outils\exporter_donnees.py` | Relit la base de référence (lecture seule) et met à jour `donnees\` |
| `donnees\*.json` | Données de départ (sans colis, sans tournée, sans mot de passe) |

## Mettre à jour les données de départ

Les fichiers `donnees\*.json` sont une photographie de la base de référence. Pour la mettre à jour après des changements (axes, livreurs, tarifs…) :

```
backend\.venv\Scripts\python.exe installation_production\outils\exporter_donnees.py
```

Vérifiez ensuite le diff Git avant de valider : un mot de passe ou une donnée personnelle ne doit pas s'y glisser.

## Limites connues

- Les mots de passe initiaux sont générés et écrits dans un fichier texte : il faut le supprimer après usage.
- Aucun changement de mot de passe n'est imposé à la première connexion (fonction non encore implémentée).
- Le schéma vient des modèles du code (`create_all`) : il n'y a pas encore de migrations versionnées.
- `install.bat` et `setup_server.py` à la racine sont **l'ancien installeur** : il efface les données métier et utilise des mots de passe fixes. Ne l'utilisez pas en production.
