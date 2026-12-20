"""Inline web/* into a single HTML string header for the native overlay dylib."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
OUT = ROOT / "src" / "WebAssets.h"

html = (WEB / "index.html").read_text(encoding="utf-8")
css = (WEB / "styles.css").read_text(encoding="utf-8")
judge = (WEB / "judge.js").read_text(encoding="utf-8")
app = (WEB / "app.js").read_text(encoding="utf-8")
html = html.replace('<link rel="stylesheet" href="styles.css">', "<style>\n" + css + "\n</style>")
html = html.replace('<script src="judge.js"></script>', "<script>\n" + judge + "\n</script>")
html = html.replace('<script src="app.js"></script>', "<script>\n" + app + "\n</script>")
html = html.replace("<head>", "<head>\n<meta name=\"arc-tools-overlay\" content=\"1\">")

def c_string(s: str) -> str:
    return s.replace("\\", "\\\\").replace('"', '\\"').replace("\r", "").replace("\n", '\\n"\n"')

OUT.write_text('static const char *kArcToolsHTML =\n"' + c_string(html) + '";\n', encoding="utf-8")
print("wrote", OUT, OUT.stat().st_size, "bytes; html", len(html))
