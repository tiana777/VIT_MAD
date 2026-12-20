"""Installation propre de TMS EXPRESS en mode production.

Ce qui est fait, dans l'ordre :
  1. Vérification de Python (3.10+), Node.js/npm (sauf --sans-frontend) et PostgreSQL joignable.
  2. Environnement Python backend\\.venv + dépendances (requirements.txt).
  3. backend\\.env : DATABASE_URL, SECRET_KEY générée (conservée si elle existe), CORS_ORIGINS
     (localhost + IP locales détectées + --host + origines déjà présentes).
  4. Base PostgreSQL neuve + schéma + données de départ (installation\\donnees).
     Une base déjà remplie n'est JAMAIS effacée : elle est sauvegardée (pg_dump, dossier
     sauvegardes), puis mise à jour (tables et colonnes manquantes ajoutées),
     sans modifier les données enregistrées.
  5. Frontend : frontend\\.env.local (sans URL d'API figée, sauf --api-url), npm ci, npm run build (sauf --sans-frontend).
  6. Pare-feu Windows : ports 3000 et 8000 ouverts en réseau privé/domaine (sauf --sans-pare-feu).

Usage (depuis la racine du projet) :
    python installation\\installer.py --db-name tms_express_prod
Le mot de passe PostgreSQL est demandé en saisie masquée (ou variable TMS_PG_PASSWORD).
"""

import argparse
import getpass
import os
import secrets
import shutil
import socket
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote_plus

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"
VENV = BACKEND / ".venv"
IS_WINDOWS = os.name == "nt"
VENV_PY = VENV / ("Scripts/python.exe" if IS_WINDOWS else "bin/python")
IDENTIFIANTS = ROOT / "installation" / "identifiants_initiaux.txt"


def etape(titre: str) -> None:
    print(f"\n=== {titre} ===", flush=True)


def lancer(cmd, cwd=None, env=None) -> None:
    res = subprocess.run(cmd, cwd=cwd, env=env)
    if res.returncode != 0:
        raise SystemExit(f"ERREUR : la commande a échoué (code {res.returncode}) : {' '.join(map(str, cmd))}")


def verifier_prerequis(avec_frontend: bool, host_pg: str, port_pg: int) -> None:
    etape("1. Prérequis")
    if sys.version_info < (3, 10):
        raise SystemExit(f"ERREUR : Python 3.10+ requis (version actuelle {sys.version.split()[0]}).")
    print(f"   [OK] Python {sys.version.split()[0]}")
    if avec_frontend:
        for outil in ("node", "npm"):
            if not shutil.which(outil):
                raise SystemExit(f"ERREUR : '{outil}' introuvable. Installez Node.js LTS (https://nodejs.org) puis relancez.")
        print("   [OK] Node.js et npm")
    try:
        with socket.create_connection((host_pg, port_pg), timeout=5):
            print(f"   [OK] PostgreSQL joignable sur {host_pg}:{port_pg}")
    except OSError:
        raise SystemExit(
            f"ERREUR : PostgreSQL ne répond pas sur {host_pg}:{port_pg}. "
            "Démarrez le service (services.msc -> postgresql-x64-...) puis relancez."
        )


def preparer_venv() -> None:
    etape("2. Environnement Python et dépendances")
    if not VENV_PY.exists():
        lancer([sys.executable, "-m", "venv", str(VENV)])
        print("   [OK] Environnement virtuel créé.")
    lancer([str(VENV_PY), "-m", "pip", "install", "--quiet", "--upgrade", "pip"])
    lancer([str(VENV_PY), "-m", "pip", "install", "--quiet", "-r", str(BACKEND / "requirements.txt")])
    print("   [OK] Dépendances backend installées.")


def adresses_locales() -> list[str]:
    """Adresses IPv4 de cette machine (Wi-Fi, Ethernet, VPN type Tailscale) + son nom réseau.

    Les postes clients ouvrent http://<une de ces adresses>:3000 : chacune doit être une
    origine CORS autorisée, sinon le navigateur bloque les appels à l'API (« Failed to fetch »).
    """
    adresses: list[str] = []
    nom = socket.gethostname()
    try:
        for info in socket.getaddrinfo(nom, None, socket.AF_INET):
            ip = info[4][0]
            # Exclut le bouclage (déjà couvert par localhost) et les adresses APIPA (pas de DHCP)
            if not ip.startswith(("127.", "169.254.")) and ip not in adresses:
                adresses.append(ip)
    except OSError:
        pass
    # Adresse de la route par défaut (utile si le nom de machine ne résout pas toutes les cartes)
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))  # aucun paquet envoyé : sert seulement à choisir l'interface
            ip = s.getsockname()[0]
            if not ip.startswith(("127.", "169.254.")) and ip not in adresses:
                adresses.append(ip)
    except OSError:
        pass
    # Le navigateur envoie l'en-tête Origin en minuscules : la comparaison CORS est exacte
    if nom and nom.lower() not in adresses:
        adresses.append(nom.lower())
    return adresses


def ecrire_env_backend(db_url: str, hotes: list[str]) -> None:
    etape("3. Configuration backend (backend\\.env)")
    existant = {}
    env_path = BACKEND / ".env"
    if env_path.exists():
        for ligne in env_path.read_text(encoding="utf-8").splitlines():
            if "=" in ligne and not ligne.lstrip().startswith("#"):
                k, v = ligne.split("=", 1)
                existant[k.strip()] = v.strip()
    cle = existant.get("SECRET_KEY", "")
    if len(cle) < 32:
        cle = secrets.token_hex(32)
        print("   • SECRET_KEY générée (nouvelle).")
    else:
        print("   • SECRET_KEY existante conservée (les sessions actives restent valides).")
    liste = ["http://localhost:3000", "http://127.0.0.1:3000"]
    liste += [f"http://{h}:3000" for h in hotes]
    # Conserve les origines ajoutées à la main lors d'une installation précédente
    liste += [o.strip() for o in existant.get("CORS_ORIGINS", "").split(",") if o.strip()]
    liste = list(dict.fromkeys(o for o in liste if o != "*"))  # sans doublon, ordre conservé
    origines = ",".join(liste)
    print("   • Origines CORS autorisées (postes clients) :")
    for o in liste:
        print(f"       {o}")
    contenu = [
        "# Généré par installation/installer.py — ne pas versionner",
        f"DATABASE_URL={db_url}",
        f"SECRET_KEY={cle}",
        f"CORS_ORIGINS={origines}",
        "ENVIRONMENT=production",
        "",
    ]
    env_path.write_text("\n".join(contenu), encoding="utf-8")
    print(f"   [OK] {env_path} écrit.")


def choisir_sauvegarde(db_name: str) -> Path | None:
    """Propose de restaurer une sauvegarde du dossier sauvegardes (ou un fichier .dump indiqué).

    Entrée vide = installation / mise à jour normale, sans restauration.
    """
    dossier = ROOT / "sauvegardes"
    dumps = sorted(dossier.glob("*.dump"), key=lambda p: p.stat().st_mtime, reverse=True)[:15]
    print("\nRestaurer une sauvegarde (base avec ses colis) ?")
    for i, d in enumerate(dumps, 1):
        print(f"   {i:>2}. {d.name}  ({d.stat().st_size // 1024} Ko)")
    if not dumps:
        print(f"   (aucun fichier .dump dans {dossier})")
    print("   Tapez un numéro, ou le chemin complet d'un fichier .dump ;")
    choix = input("   Entrée seule = NE PAS restaurer (installation / mise à jour normale) : ").strip().strip('"')
    if not choix:
        return None
    if choix.isdigit() and 1 <= int(choix) <= len(dumps):
        fichier = dumps[int(choix) - 1]
    else:
        fichier = Path(choix)
    if not fichier.is_file():
        raise SystemExit(f"ERREUR : fichier introuvable : {fichier}")
    print(f"\n   La base '{db_name}' sera REMPLACÉE par : {fichier.name}")
    print("   (si elle contient déjà des données, elle est d'abord sauvegardée dans sauvegardes)")
    if input("   Tapez OUI pour confirmer : ").strip().upper() != "OUI":
        raise SystemExit("Restauration annulée : aucune modification effectuée.")
    return fichier.resolve()


def charger_base(db_url: str, restaurer: Path | None = None) -> None:
    if restaurer:
        etape(f"4. Base PostgreSQL : restauration de {restaurer.name}, puis mise à niveau du schéma")
    else:
        etape("4. Base PostgreSQL : création, ou sauvegarde puis mise à jour (données conservées)")
    env = os.environ.copy()
    env["DATABASE_URL"] = db_url
    env["PYTHONPATH"] = str(ROOT)
    env["PYTHONIOENCODING"] = "utf-8"
    cmd = [str(VENV_PY), "-W", "ignore", str(ROOT / "installation" / "outils" / "charger_donnees.py"),
           "--identifiants", str(IDENTIFIANTS)]
    if restaurer:
        cmd += ["--restaurer", str(restaurer)]
    lancer(cmd, cwd=str(ROOT), env=env)


def processus_node_actifs(dossier: Path) -> list[int]:
    """PIDs des processus Node dont la ligne de commande pointe vers `dossier`.

    Un serveur Next/Node ouvert dans frontend\\ verrouille des fichiers natifs (.node) :
    `npm ci` échoue alors en plein effacement de node_modules et le laisse cassé.
    Le chemin est passé par variable d'environnement pour éviter tout problème de guillemets.
    """
    if os.name != "nt":
        return []
    # Comparaison normalisée : séparateurs unifiés et casse ignorée (Windows)
    script = (
        "$d=$env:TMS_FRONT_DIR.Replace('\\','/').ToLower(); "
        "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | "
        "Where-Object { $_.CommandLine -and $_.CommandLine.Replace('\\','/').ToLower().Contains($d) } | "
        "ForEach-Object { $_.ProcessId }"
    )
    env = {**os.environ, "TMS_FRONT_DIR": str(dossier)}
    res = subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
        capture_output=True, text=True, env=env,
    )
    return [int(x) for x in res.stdout.split() if x.strip().isdigit()]


def modules_natifs_verrouilles(dossier: Path) -> list[Path]:
    """Fichiers natifs (.node) de node_modules\\@next qu'un processus a chargés.

    Complète `processus_node_actifs` : un serveur lancé en administrateur (ou par un autre
    utilisateur) a une ligne de commande illisible et passe inaperçu. Ici on tente
    d'ouvrir le fichier en écriture, sans le modifier : Windows refuse (erreur 32, partage)
    tant qu'il est chargé en mémoire, exactement ce qui ferait échouer `npm ci` (EPERM).
    """
    if os.name != "nt":
        return []
    import ctypes
    from ctypes import wintypes
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateFileW.restype = wintypes.HANDLE
    k32.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
                                wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    invalide = wintypes.HANDLE(-1).value
    verrouilles = []
    for f in (dossier / "node_modules" / "@next").glob("*/*.node"):
        # GENERIC_WRITE, partage lecture/écriture/suppression, OPEN_EXISTING
        h = k32.CreateFileW(str(f), 0x40000000, 0x7, None, 3, 0, None)
        if h == invalide:
            if ctypes.get_last_error() in (5, 32):
                verrouilles.append(f)
        else:
            k32.CloseHandle(h)
    return verrouilles


def verifier_frontend_libre() -> None:
    actifs = processus_node_actifs(FRONTEND)
    if actifs:
        raise SystemExit(
            "ERREUR : des processus Node utilisent encore le dossier frontend "
            f"(PID {', '.join(map(str, actifs))}).\n"
            "   Arrêtez le serveur frontend (fenêtre 'npm run dev' ou 'next start', ou Ctrl+C), "
            "puis relancez l'installation."
        )
    verrouilles = modules_natifs_verrouilles(FRONTEND)
    if verrouilles:
        raise SystemExit(
            "ERREUR : un serveur Next.js tourne encore et verrouille "
            f"{verrouilles[0].relative_to(FRONTEND)}.\n"
            "   'npm ci' ne pourrait pas remplacer node_modules (EPERM).\n"
            "   Fermez la fenêtre du serveur frontend (start_dev / npm run dev / next start), arrêtez le\n"
            "   service TMS-Frontend s'il tourne, ou lancez en administrateur :  taskkill /IM node.exe /F\n"
            "   puis relancez l'installation."
        )


def configurer_frontend(api_url: str | None) -> None:
    etape("5. Frontend (Next.js)")
    verifier_frontend_libre()
    # Par défaut, AUCUNE URL figée : le navigateur appelle http://<adresse tapée dans la barre>:8000/api/v1
    # (voir frontend/src/lib/api.ts). Figer "localhost" ici faisait échouer tous les autres postes,
    # car pour eux localhost désigne leur propre machine. NEXT_PUBLIC_* est intégré au build.
    if api_url:
        contenu = f'NEXT_PUBLIC_API_URL="{api_url}"\n'
        print(f"   [OK] frontend\\.env.local : API forcée = {api_url}")
    else:
        contenu = (
            "# Généré par installation/installer.py\n"
            "# NEXT_PUBLIC_API_URL absent : l'API est jointe à l'adresse du serveur vue par chaque poste (port 8000).\n"
            "# Pour forcer une URL : relancer l'installation avec --api-url http://serveur:8000/api/v1\n"
        )
        print("   [OK] frontend\\.env.local : API = adresse du serveur vue par chaque poste (port 8000)")
    (FRONTEND / ".env.local").write_text(contenu, encoding="utf-8")
    npm = shutil.which("npm") or "npm"
    # Le registre npm peut couper la connexion (ECONNRESET) : on réessaie avant d'abandonner
    reseaux = ["--fetch-retries=5", "--fetch-retry-mintimeout=20000", "--fetch-timeout=300000"]
    for essai in range(1, 4):
        # Production : pas de binaire Cypress (outil de test uniquement, téléchargement inutile)
        env_prod = {**os.environ, "CYPRESS_INSTALL_BINARY": "0"}
        res = subprocess.run([npm, "ci", "--no-audit", "--no-fund", *reseaux], cwd=str(FRONTEND), env=env_prod)
        if res.returncode == 0:
            break
        verifier_frontend_libre()  # un verrou n'est pas une erreur réseau : inutile de réessayer
        if essai == 3:
            raise SystemExit("ERREUR : 'npm ci' a échoué 3 fois (réseau ou registre npm). Relancez l'installation.")
        print(f"   ⚠️ 'npm ci' a échoué (essai {essai}/3) : nouvelle tentative dans 15 s...", flush=True)
        import time
        time.sleep(15)
    lancer([npm, "run", "build"], cwd=str(FRONTEND))
    print("   [OK] Frontend compilé pour la production.")


def ouvrir_pare_feu() -> None:
    """Autorise les ports 3000 (frontend) et 8000 (API) en entrée sur les réseaux privé/domaine.

    Sans ces règles, les autres postes n'atteignent pas le serveur même si tout est bien configuré.
    Nécessite les droits administrateur : en cas d'échec, la commande à lancer est affichée.
    """
    etape("6. Pare-feu Windows (ports 3000 et 8000)")
    if not IS_WINDOWS:
        print("   • Hors Windows : ouvrez les ports 3000 et 8000 dans votre pare-feu si besoin.")
        return
    for port, nom in ((3000, "TMS EXPRESS Frontend 3000"), (8000, "TMS EXPRESS API 8000")):
        # Supprime puis recrée : relancer l'installation ne duplique pas la règle
        subprocess.run(["netsh", "advfirewall", "firewall", "delete", "rule", f"name={nom}"],
                       capture_output=True)
        res = subprocess.run(
            ["netsh", "advfirewall", "firewall", "add", "rule", f"name={nom}", "dir=in", "action=allow",
             "protocol=TCP", f"localport={port}", "profile=private,domain"],
            capture_output=True,
        )
        if res.returncode == 0:
            print(f"   [OK] Port {port} ouvert (réseaux privé et domaine).")
        else:
            print(f"   ⚠️ Impossible d'ouvrir le port {port} (lancez l'installation en administrateur), ou exécutez :")
            print(f'       netsh advfirewall firewall add rule name="{nom}" dir=in action=allow '
                  f"protocol=TCP localport={port} profile=private,domain")
    print("   • Si le réseau Wi-Fi est classé « Public » dans Windows, passez-le en « Privé ».")


def main() -> None:
    # Console Windows (cp1252) : sans cela, les accents et symboles provoquent un UnicodeEncodeError
    for flux in (sys.stdout, sys.stderr):
        try:
            flux.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass

    parser = argparse.ArgumentParser(description="Installation propre TMS EXPRESS (production)")
    parser.add_argument("--db-host", default="localhost")
    parser.add_argument("--db-port", type=int, default=5432)
    parser.add_argument("--db-user", default="postgres")
    parser.add_argument("--db-name", default="tms_express_prod")
    parser.add_argument("--host", default="",
                        help="Adresse(s) supplémentaire(s) du serveur vue(s) par les postes, séparées par des virgules "
                             "(les IP locales sont détectées automatiquement)")
    parser.add_argument("--api-url", default="",
                        help="Force l'URL de l'API dans le frontend (déconseillé : détectée par chaque poste)")
    parser.add_argument("--sans-pare-feu", action="store_true", help="Ne pas créer les règles de pare-feu")
    parser.add_argument("--sans-frontend", action="store_true")
    parser.add_argument("--restaurer", default="",
                        help="Sauvegarde .dump à restaurer (remplace la base, puis mise à niveau du schéma)")
    parser.add_argument("--sans-restauration", action="store_true",
                        help="Ne pas proposer de restaurer une sauvegarde")
    args = parser.parse_args()

    # Journaux des services Windows (backend.log, frontend.log) : le dossier n'est pas versionné,
    # il doit exister avant que NSSM ne démarre les services.
    (ROOT / "logs").mkdir(exist_ok=True)

    print("=" * 72)
    print("  TMS EXPRESS — INSTALLATION PROPRE (PRODUCTION)")
    print("=" * 72)

    mot_de_passe = os.environ.get("TMS_PG_PASSWORD") or getpass.getpass(
        f"Mot de passe PostgreSQL de l'utilisateur '{args.db_user}' : "
    )
    if not mot_de_passe:
        raise SystemExit("Mot de passe PostgreSQL vide.")
    db_url = (
        f"postgresql+psycopg://{quote_plus(args.db_user)}:{quote_plus(mot_de_passe)}"
        f"@{args.db_host}:{args.db_port}/{args.db_name}"
    )

    if args.restaurer:
        restauration = Path(args.restaurer.strip('"')).resolve()
        if not restauration.is_file():
            raise SystemExit(f"ERREUR : sauvegarde introuvable : {restauration}")
    elif args.sans_restauration or not sys.stdin.isatty():
        restauration = None
    else:
        restauration = choisir_sauvegarde(args.db_name)

    hotes = adresses_locales()
    hotes += [h.strip().lower() for h in args.host.split(",") if h.strip() and h.strip().lower() not in hotes]

    verifier_prerequis(not args.sans_frontend, args.db_host, args.db_port)
    preparer_venv()
    ecrire_env_backend(db_url, hotes)
    charger_base(db_url, restauration)
    if not args.sans_frontend:
        configurer_frontend(args.api_url.strip() or None)
    if not args.sans_pare_feu:
        ouvrir_pare_feu()

    print("\n" + "=" * 72)
    print("  INSTALLATION TERMINÉE")
    print("=" * 72)
    print("  Accès depuis les autres postes :")
    for h in hotes:
        print(f"    http://{h}:3000")
    if restauration:
        print(f"  Base restaurée depuis : {restauration.name}")
        print("  Comptes et mots de passe : ceux de la sauvegarde (aucun identifiant généré).")
    else:
        print(f"  Identifiants initiaux : {IDENTIFIANTS}")
        print("  -> Notez-les, changez les mots de passe, puis SUPPRIMEZ ce fichier.")
    print("  Démarrage : TMS.bat à la racine du projet (option 1).")


if __name__ == "__main__":
    main()
