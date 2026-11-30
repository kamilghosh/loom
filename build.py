#!/usr/bin/env python3
"""Bundle Loom into one self-contained page for claude.ai (dist/loom.html).

The GitHub Pages build serves the source files as they are; a claude.ai page
can't load sibling scripts reliably, so each module is wrapped in its own
scope and inlined here.
"""
import re
from pathlib import Path

ROOT = Path(__file__).parent
ORDER = ['db', 'ink', 'surface', 'ai', 'home', 'app']


def wrap(name: str) -> str:
    src = (ROOT / f'{name}.js').read_text()
    exported = re.findall(r'^export\s+(?:async\s+)?(?:const|let|function)\s+(\w+)', src, re.M)
    src = re.sub(r'^export\s+', '', src, flags=re.M)
    src = re.sub(r"^import\s+\{([^}]*)\}\s+from\s+'\./(\w+)\.js';",
                 lambda m: f'const {{{re.sub(r"\s+as\s+", ": ", m.group(1))}}} = __{m.group(2)};', src, flags=re.M)
    ret = f"return {{ {', '.join(exported)} }};" if exported else ''
    return f'const __{name} = (() => {{\n{src}\n{ret}\n}})();\n'


html = (ROOT / 'index.html').read_text()
body = html[html.index('<body>') + 6: html.index('<script type="module"')].strip()
css = (ROOT / 'style.css').read_text()
js = '\n'.join(wrap(n) for n in ORDER).replace('</script', '<\\/script')

page = f"""<title>Loom</title>
<style>
{css}
</style>
{body}
<script type="module">
{js}
</script>
"""
out = ROOT / 'dist' / 'loom.html'
out.parent.mkdir(exist_ok=True)
out.write_text(page)
print(f'wrote {out} ({len(page):,} bytes)')
