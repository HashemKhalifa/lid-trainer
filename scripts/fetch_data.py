"""Download the official BAMF question catalogue (via bamf-lid-dataset) into public/data.

Usage: python3 scripts/fetch_data.py
"""
import hashlib
import json
import pathlib
import subprocess
import urllib.request

BASE = "https://yehoraltshuler.github.io/bamf-lid-dataset/"
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data"
CACHE = ROOT / ".cache" / "images"


def get(path: str) -> bytes:
    with urllib.request.urlopen(BASE + path, timeout=30) as r:
        return r.read()


def main() -> None:
    manifest = json.loads(get("manifest.json"))
    raw = get(manifest["questions"]["url"])
    assert hashlib.sha256(raw).hexdigest() == manifest["questions"]["sha256"], "questions.json hash mismatch"
    src = json.loads(raw)["questions"]
    assert len(src) == manifest["questions"]["count"] == 460

    (OUT / "images").mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    questions = []
    for q in src:
        images = []
        for img in q["images"]:
            name = pathlib.Path(img["path"]).name
            original = CACHE / name
            if not original.exists() or hashlib.sha256(original.read_bytes()).hexdigest() != img["sha256"]:
                data = get(img["path"])
                assert hashlib.sha256(data).hexdigest() == img["sha256"], f"image hash mismatch: {name}"
                original.write_bytes(data)
            # Full resolution, no quality loss: PNG becomes lossless WebP, JPEG is copied untouched.
            if img["mime_type"] == "image/png":
                target = OUT / "images" / (original.stem + ".webp")
                subprocess.run(["cwebp", "-quiet", "-lossless", "-z", "9", str(original), "-o", str(target)], check=True)
            else:
                target = OUT / "images" / name
                target.write_bytes(original.read_bytes())
            images.append(f"data/images/{target.name}")
        assert q["solution"] in q["answers"], q["id"]
        questions.append({
            "id": q["id"],
            "n": q["officialNumber"],
            "state": q["stateCode"],
            "q": q["question"],
            "a": [q["answers"][k] for k in "abcd"],
            "s": "abcd".index(q["solution"]),
            "img": images,
        })

    payload = {"version": manifest["datasetVersion"], "questions": questions}
    (OUT / "questions.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    general = sum(1 for q in questions if q["state"] is None)
    print(f"{len(questions)} questions ({general} general), {sum(len(q['img']) for q in questions)} images")


if __name__ == "__main__":
    main()
