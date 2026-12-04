#!/usr/bin/env python3
"""Importe les panoplies listées sur le wiki d'abrak.fr.

Le wiki (https://wiki.abrak.fr) est un site Docusaurus dont les sources sont
publiques : https://github.com/Miht42-pro/wiki-abrak. On lit directement les
fichiers sources des pages « exclusif/panoplie/liste/panoplies-*.mdx ».

Étape 1 — récupérer (ou mettre à jour) les sources du wiki :
    python3 tools/import_abrak_sets.py fetch
Étape 2 — afficher les fichiers trouvés et le début d'une page (à envoyer pour
finaliser l'analyse) :
    python3 tools/import_abrak_sets.py show
"""
import glob, os, subprocess, sys

REPO = "https://github.com/Miht42-pro/wiki-abrak.git"
ROOT = os.path.join(os.path.dirname(__file__), "..")
SRC = os.path.join(ROOT, "raw", "wiki-abrak")


def fetch():
    # Dépôt public : ne jamais demander d'identifiants (échoue proprement s'il est privé)
    os.environ["GIT_TERMINAL_PROMPT"] = "0"
    if os.path.isdir(os.path.join(SRC, ".git")):
        subprocess.run(["git", "-C", SRC, "pull", "--ff-only", "-q"], check=True)
    else:
        os.makedirs(os.path.dirname(SRC), exist_ok=True)
        r = subprocess.run(["git", "clone", "--depth", "1", "-q", REPO, SRC])
        if r.returncode:
            sys.exit("Impossible de cloner " + REPO + " : le dépôt est sans doute privé ou a été renommé.")
    print("Sources du wiki dans", os.path.normpath(SRC))


def set_pages():
    files = glob.glob(os.path.join(SRC, "**", "*panopli*"), recursive=True)
    return sorted(f for f in files if os.path.isfile(f))


def show():
    files = set_pages()
    if not files:
        sys.exit("Aucun fichier « panoplie » trouvé : lancez d'abord « fetch ».")
    print(f"{len(files)} fichiers :")
    for f in files[:40]:
        print("  ", os.path.relpath(f, SRC), os.path.getsize(f), "octets")
    page = next((f for f in files if "1-50" in f), files[0])
    print("\n===== début de", os.path.relpath(page, SRC), "=====")
    with open(page, encoding="utf-8", errors="replace") as fh:
        print(fh.read(4000))


if __name__ == "__main__":
    {"fetch": fetch, "show": show}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: print(__doc__))()
