#!/usr/bin/env python3
"""Importe les panoplies listées sur le wiki d'abrak.fr.

wiki.abrak.fr refuse les serveurs cloud : lancez ce script depuis chez vous (Pi).

Étape 1 — télécharger les 4 pages de liste :
    python3 tools/import_abrak_sets.py fetch
Étape 2 — afficher la structure d'une panoplie (à envoyer pour finaliser l'analyse) :
    python3 tools/import_abrak_sets.py show
"""
import html, os, re, sys, urllib.request

PAGES = ["panoplies-1-50", "panoplies-51-100", "panoplies-101-150", "panoplies-151-200"]
BASE = "https://wiki.abrak.fr/exclusif/panoplie/liste/"
ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "raw", "abrak", "wiki")
HEADERS = {"User-Agent": "Mozilla/5.0 (X11; Linux aarch64) GrimoireRetro/1.0", "Accept": "text/html"}


def fetch():
    os.makedirs(RAW, exist_ok=True)
    for p in PAGES:
        req = urllib.request.Request(BASE + p, headers=HEADERS)
        data = urllib.request.urlopen(req, timeout=30).read()
        with open(os.path.join(RAW, p + ".html"), "wb") as f:
            f.write(data)
        print(f"{p}: {len(data)} octets")


def show():
    path = os.path.join(RAW, PAGES[0] + ".html")
    s = open(path, encoding="utf-8", errors="replace").read()
    # Contenu principal sans scripts ni styles
    s = re.sub(r"(?is)<(script|style|svg|head)[^>]*>.*?</\1>", "", s)
    body = re.search(r"(?is)<main[^>]*>(.*)</main>", s) or re.search(r"(?is)<body[^>]*>(.*)</body>", s)
    s = body.group(1) if body else s
    # Repère la première panoplie : premier titre qui contient « Panoplie »
    m = re.search(r"(?is)<h[1-6][^>]*>[^<]*panoplie", s)
    start = m.start() if m else 0
    chunk = s[start:start + 6000]
    chunk = re.sub(r'\s(class|style|id|data-[\w-]+)="[^"]*"', lambda x: x.group(0) if x.group(1) == "class" else "", chunk)
    chunk = re.sub(r"\s+", " ", chunk)
    print(html.unescape(chunk))


if __name__ == "__main__":
    {"fetch": fetch, "show": show}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: print(__doc__))()
