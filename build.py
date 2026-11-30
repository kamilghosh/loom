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
    exported = re.findall(r'^export\s+(?:async\s+)?(?:const|let|function|class)\s+(\w+)', src, re.M)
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
# Guard: every module must hand back what other modules import from it.
for name in ORDER:
    for m in re.finditer(r"^import\s+\{([^}]*)\}\s+from\s+'\./(\w+)\.js';", (ROOT / f'{name}.js').read_text(), re.M):
        dep = (ROOT / f'{m.group(2)}.js').read_text()
        have = set(re.findall(r'^export\s+(?:async\s+)?(?:const|let|function|class)\s+(\w+)', dep, re.M))
        for want in [w.split(' as ')[0].strip() for w in m.group(1).split(',') if w.strip()]:
            if want not in have:
                raise SystemExit(f'build error: {name}.js imports {want} from {m.group(2)}.js, which does not export it')
out.write_text(page)
print(f'wrote {out} ({len(page):,} bytes)')
