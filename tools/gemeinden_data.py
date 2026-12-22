"""Erzeugt public/data/ch-2026.json (TopoJSON) und public/data/gemeinden-2026.json aus dem npm-Paket swiss-maps
(Grenzen: swisstopo/BFS, generalisierte Gemeindegrenzen; Lizenz BSD-3-Clause, Interactive Things GmbH).
Aufruf: python3 tools/gemeinden_data.py <pfad-zu-swiss-maps/package>"""
import json
import struct
import sys
from pathlib import Path

KT = ["", "ZH", "BE", "LU", "UR", "SZ", "OW", "NW", "GL", "ZG", "FR", "SO", "BS", "BL", "SH", "AR", "AI", "SG", "GR", "AG", "TG", "TI", "VD", "VS", "NE", "GE", "JU"]
# Fusionen 2025/2026 ohne Namen in den Quelldaten (BFS-Nummer → Name)
NEU = {2056: "Fétigny-Ménières", 2239: "Grolley-Ponthaux", 5395: "Lema", 6513: "Laténa", 6831: "Moutier"}


def dbf(fn: Path) -> list[dict]:
    b = fn.read_bytes()
    n, hl, rl = struct.unpack("<IHH", b[4:12])
    fields, pos = [], 32
    while b[pos] != 0x0D:
        fields.append((b[pos:pos + 11].split(b"\0")[0].decode(), b[pos + 16]))
        pos += 32
    out = []
    for i in range(n):
        r, o, d = b[hl + i * rl:hl + (i + 1) * rl], 1, {}
        for name, ln in fields:
            d[name] = r[o:o + ln].split(b"\0")[0].decode("utf-8").strip()
            o += ln
        out.append(d)
    return out


def main(pkg: Path, out: Path):
    kt26 = {int(r["id"]): int(r["KTNR"]) for r in dbf(pkg / "2026/municipalities.dbf")}
    names = {int(r["id"]): r["name"] for r in dbf(pkg / "2024/municipalities.dbf")}
    names.update(NEU)
    topo = json.loads((pkg / "2026/ch-combined.json").read_text())
    topo["objects"].pop("districts", None)
    liste = []
    for g in topo["objects"]["municipalities"]["geometries"]:
        bfs = int(g["id"])
        g["properties"] = {"n": names[bfs], "k": KT[kt26[bfs]]}
        liste.append({"b": bfs, "n": names[bfs], "k": KT[kt26[bfs]]})
    for g in topo["objects"]["cantons"]["geometries"]:
        g["properties"] = {"k": KT[int(g["id"])]}
    liste.sort(key=lambda x: (x["n"].lower(), x["k"]))
    out.mkdir(parents=True, exist_ok=True)
    meta = {"quelle": "swisstopo/BFS, generalisierte Gemeindegrenzen 2026 (swiss-maps 4.7.0)", "stand": "01.01.2026", "anzahl": len(liste)}
    topo["meta"] = meta
    (out / "ch-2026.json").write_text(json.dumps(topo, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (out / "gemeinden-2026.json").write_text(json.dumps({**meta, "gemeinden": liste}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(liste), "Gemeinden")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(__file__).resolve().parent.parent / "public" / "data")
