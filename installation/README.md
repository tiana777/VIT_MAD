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

1. Ouvrez le dossier du projet, puis double-cliquez sur **`installation\installer.bat`**.
   (Ou depuis un terminal **administrateur** à la racine : `python installation\installer.py --db-name tms_express_prod`)
2. Saisissez le mot de passe PostgreSQL (la saisie est masquée).
3. Attendez la fin : environnement Python, dépendances, base, données, puis compilation du frontend.

Options utiles :

| Option | Effet |
|---|---|
| `--db-name NOM` | Nom de la base (défaut `tms_express_prod`) |
| `--host IP[,IP2]` | Adresse(s) **supplémentaire(s)** du serveur pour CORS (ex. nom DNS, IP publique). Les IP locales (Wi-Fi, Ethernet, Tailscale) et le nom de la machine sont **détectés automatiquement**. |
| `--api-url URL` | Force l'URL de l'API dans le frontend. Déconseillé : sans cette option, chaque poste joint l'API à l'adresse qu'il a tapée (port 8000). Ne jamais mettre `localhost` : les autres postes échoueraient (« Failed to fetch »). |
| `--sans-pare-feu` | Ne crée pas les règles de pare-feu Windows (ports 3000 et 8000) |
| `--sans-frontend` | N'installe pas ni ne compile le frontend |

## Ce que l'installation ne fait jamais sans votre accord

- Elle **n'efface jamais** une base qui contient déjà des tables, et ne la recharge pas : aucune réinitialisation n'est possible.
- Base déjà remplie = **mise à jour** (relancer `installer.bat` après une nouvelle version) :
  1. **sauvegarde complète** de la base avec `pg_dump`, dans `sauvegardes\<base>_avant_mise_a_jour_<date>.dump`, vérifiée avec `pg_restore --list`. Si la sauvegarde échoue, **rien n'est modifié** ;
  2. ajout des **tables et colonnes manquantes** seulement (rien n'est supprimé ni modifié) ;
  3. contrôle : chaque table doit garder **exactement** son nombre de lignes, sinon l'installation s'arrête.
- Les comptes et mots de passe existants sont conservés : `identifiants_initiaux.txt` n'est écrit qu'à la première installation.
- **Restaurer une sauvegarde** (base avec ses colis) : arrêtez l'application (`stop.bat`), placez le
  fichier `.dump` dans `sauvegardes\`, lancez `installer.bat`, puis tapez le **numéro** de la sauvegarde
  proposé dans la liste (ou le chemin complet d'un `.dump`) et confirmez par `OUI`. L'installateur :
  1. vérifie que la sauvegarde est lisible (sinon rien n'est modifié) ;
  2. sauvegarde la base actuelle si elle contient des données (`<base>_avant_restauration_<date>.dump`) ;
  3. remplace la base par la sauvegarde, puis ajoute les **tables et colonnes manquantes** (sauvegarde
     plus ancienne que le code), avec contrôle du nombre de lignes.
  Les comptes et mots de passe sont ceux de la sauvegarde. Sans menu : `installer.bat --restaurer "chemin\fichier.dump"` ;
  pour ne pas être interrogé : `--sans-restauration`.
- Les sauvegardes contiennent toutes les données : conservez-les en lieu sûr (elles ne sont pas versionnées).

## Après l'installation

1. Ouvrez **`installation\identifiants_initiaux.txt`** : il contient le nom d'utilisateur, le rôle et le mot de passe initial de chaque compte.
2. Connectez-vous avec chaque compte et changez le mot de passe.
3. **Supprimez `identifiants_initiaux.txt`** (il n'est pas versionné, mais il ne doit pas rester sur le poste).
4. Démarrez l'application avec **`TMS.bat`** à la racine du projet (option 1 : production).

Les postes du réseau accèdent au site par `http://<IP-du-serveur>:3000` (les adresses possibles sont affichées en fin d'installation).

En cas de « Failed to fetch » depuis un autre poste :
- l'adresse utilisée doit figurer dans `CORS_ORIGINS` (`backend\.env`) : relancez l'installation (les IP sont redétectées, les origines existantes sont conservées) ou ajoutez-la à la main, puis redémarrez le backend ;
- `frontend\.env.local` ne doit **pas** contenir `NEXT_PUBLIC_API_URL="http://localhost..."` (sinon : corriger puis `npm run build`) ;
- les ports 3000 et 8000 doivent être ouverts dans le pare-feu, et le réseau Windows classé « Privé » ;
- réservez l'IP du serveur dans la box (bail DHCP fixe) : si elle change, relancez l'installation.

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
backend\.venv\Scripts\python.exe installation\outils\exporter_donnees.py
```

Vérifiez ensuite le diff Git avant de valider : un mot de passe ou une donnée personnelle ne doit pas s'y glisser.

## Limites connues

- Les mots de passe initiaux sont générés et écrits dans un fichier texte : il faut le supprimer après usage.
- Aucun changement de mot de passe n'est imposé à la première connexion (fonction non encore implémentée).
- Le schéma vient des modèles du code (`create_all`) : il n'y a pas encore de migrations versionnées.
- `install.bat` et `setup_server.py` à la racine sont **l'ancien installeur** : il efface les données métier et utilise des mots de passe fixes. Ne l'utilisez pas en production.
