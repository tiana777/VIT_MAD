"""Installation propre de TMS EXPRESS en mode production.

Ce qui est fait, dans l'ordre :
  1. Vérification de Python (3.10+), Node.js/npm (sauf --sans-frontend) et PostgreSQL joignable.
  2. Environnement Python backend\\.venv + dépendances (requirements.txt).
  3. backend\\.env : DATABASE_URL, SECRET_KEY générée (conservée si elle existe), CORS_ORIGINS.
  4. Base PostgreSQL neuve + schéma + données de départ (installation_production\\donnees).
     Une base déjà remplie n'est JAMAIS effacée sans --reinitialiser ET confirmation par retape du nom.
  5. Frontend : frontend\\.env.local, npm ci, npm run build (sauf --sans-frontend).

Usage (depuis la racine du projet) :
    python installation_production\\installer.py --db-name tms_express_prod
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
IDENTIFIANTS = ROOT / "installation_production" / "identifiants_initiaux.txt"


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


def ecrire_env_backend(db_url: str, host_front: str) -> None:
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
    origines = ",".join([
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        f"http://{host_front}:3000",
    ])
    contenu = [
        "# Généré par installation_production/installer.py — ne pas versionner",
        f"DATABASE_URL={db_url}",
        f"SECRET_KEY={cle}",
        f"CORS_ORIGINS={origines}",
        "ENVIRONMENT=production",
        "",
    ]
    env_path.write_text("\n".join(contenu), encoding="utf-8")
    print(f"   [OK] {env_path} écrit.")


def confirmer_reinitialisation(nom_base: str) -> None:
    print(
        f"\n   ⚠️  --reinitialiser : la base '{nom_base}' sera SUPPRIMÉE si elle contient des données."
    )
    saisie = input(f"   Pour confirmer, retapez exactement le nom de la base ({nom_base}) : ").strip()
    if saisie != nom_base:
        raise SystemExit("Confirmation incorrecte : aucune modification effectuée.")


def charger_base(db_url: str, reinitialiser: bool) -> None:
    etape("4. Base PostgreSQL, schéma et données de départ")
    env = os.environ.copy()
    env["DATABASE_URL"] = db_url
    env["PYTHONPATH"] = str(ROOT)
    env["PYTHONIOENCODING"] = "utf-8"
    cmd = [str(VENV_PY), "-W", "ignore", str(ROOT / "installation_production" / "outils" / "charger_donnees.py"),
           "--identifiants", str(IDENTIFIANTS)]
    if reinitialiser:
        cmd.append("--reinitialiser")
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


def verifier_frontend_libre() -> None:
    actifs = processus_node_actifs(FRONTEND)
    if actifs:
        raise SystemExit(
            "ERREUR : des processus Node utilisent encore le dossier frontend "
            f"(PID {', '.join(map(str, actifs))}).\n"
            "   Arrêtez le serveur frontend (fenêtre 'npm run dev' ou 'next start', ou Ctrl+C), "
            "puis relancez l'installation."
        )


def configurer_frontend(host_front: str) -> None:
    etape("5. Frontend (Next.js)")
    verifier_frontend_libre()
    (FRONTEND / ".env.local").write_text(
        f'NEXT_PUBLIC_API_URL="http://{host_front}:8000/api/v1"\n', encoding="utf-8"
    )
    print(f"   [OK] frontend\\.env.local : API = http://{host_front}:8000/api/v1")
    npm = shutil.which("npm") or "npm"
    # Le registre npm peut couper la connexion (ECONNRESET) : on réessaie avant d'abandonner
    reseaux = ["--fetch-retries=5", "--fetch-retry-mintimeout=20000", "--fetch-timeout=300000"]
    for essai in range(1, 4):
        # Production : pas de binaire Cypress (outil de test uniquement, téléchargement inutile)
        env_prod = {**os.environ, "CYPRESS_INSTALL_BINARY": "0"}
        res = subprocess.run([npm, "ci", "--no-audit", "--no-fund", *reseaux], cwd=str(FRONTEND), env=env_prod)
        if res.returncode == 0:
            break
        if essai == 3:
            raise SystemExit("ERREUR : 'npm ci' a échoué 3 fois (réseau ou registre npm). Relancez l'installation.")
        print(f"   ⚠️ 'npm ci' a échoué (essai {essai}/3) : nouvelle tentative dans 15 s...", flush=True)
        import time
        time.sleep(15)
    lancer([npm, "run", "build"], cwd=str(FRONTEND))
    print("   [OK] Frontend compilé pour la production.")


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
    parser.add_argument("--host", default="localhost", help="Adresse du serveur vue par les postes (IP ou nom)")
    parser.add_argument("--reinitialiser", action="store_true",
                        help="Autorise la suppression d'une base existante (confirmation demandée)")
    parser.add_argument("--sans-frontend", action="store_true")
    args = parser.parse_args()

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

    verifier_prerequis(not args.sans_frontend, args.db_host, args.db_port)
    preparer_venv()
    ecrire_env_backend(db_url, args.host)
    if args.reinitialiser:
        confirmer_reinitialisation(args.db_name)
    charger_base(db_url, args.reinitialiser)
    if not args.sans_frontend:
        configurer_frontend(args.host)

    print("\n" + "=" * 72)
    print("  INSTALLATION TERMINÉE")
    print("=" * 72)
    print(f"  Identifiants initiaux : {IDENTIFIANTS}")
    print("  -> Notez-les, changez les mots de passe, puis SUPPRIMEZ ce fichier.")
    print("  Démarrage : start.bat à la racine du projet.")


if __name__ == "__main__":
    main()
