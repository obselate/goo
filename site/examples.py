import html
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
templates = root / 'templates/Goo.Templates/content'
output = root / 'artifacts/web/wwwroot'
folder = output / 'examples'
folder.mkdir(exist_ok=True)
languages = {
    'csharp': ('C#', 'CSharp', 'Program.cs'),
    'fsharp': ('F#', 'FSharp', 'Program.fs'),
    'gsharp': ('G#', '', 'Program.gs'),
    'visual-basic': ('Visual Basic', 'VisualBasic', 'Program.vb'),
    'powershell': ('PowerShell', 'PowerShell', 'GooStarter/GooStarter.psm1'),
}
version = re.search('<GooReleaseVersion>(.+?)<', (root / 'Directory.Build.props').read_text())[1]
page = (root / 'site/page.html').read_text().replace('{{root}}', '../')
links = ''.join(f'<li><a href="{slug}.html">{name}</a></li>' for slug, (name, _, _) in languages.items())
page = page.replace('{{nav}}', f'<details open><summary>Counter</summary><ul>{links}</ul></details>')
preview = '''
<div class="captures">
<figure><img src="before.png" alt="Count 0 with an Add one button"><figcaption>On launch</figcaption></figure>
<figure><img src="after.png" alt="Count 1 with an Add one button"><figcaption>After one click</figcaption></figure>
</div>'''
intro = f'<p>Build the same desktop counter in five .NET languages. Each button click updates the count through a Goo callback.</p><ul>{links}</ul>{preview}'
(folder / 'index.html').write_text(page.replace('{{title}}', 'Examples').replace('{{content}}', intro))

for slug, (language, directory, filename) in languages.items():
    source = templates / directory
    project = next(source.glob('GooStarter.*proj'))
    files = [project.name, filename]
    if slug == 'powershell':
        files += ['GooStarter/GooStarter.psd1', 'Start.ps1']
    build = root / 'artifacts/starters' / slug
    build.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(folder / (slug + '.zip'), 'w', zipfile.ZIP_DEFLATED) as archive:
        for path in files:
            (build / path).parent.mkdir(exist_ok=True, parents=True)
            (build / path).write_text((source / path).read_text().replace('$(GooReleaseVersion)', version))
            archive.write(build / path, path)
        if slug == 'gsharp':
            shutil.copyfile(root / 'global.json', build / 'global.json')
            archive.write(build / 'global.json', 'global.json')
    subprocess.run(['dotnet', 'build', project.name, '-c', 'Release', '-warnaserror', '--nologo'], cwd=build, check=True)
    text = (build / filename).read_text()
    if slug == 'csharp':
        starter = 'using System;\nusing Goo;\n\n' + text[text.index('sealed class Counter'):]
    elif slug == 'fsharp':
        starter = 'module Playground\n\n' + text.split('[<EntryPoint>]')[0]
    elif slug == 'gsharp':
        starter = text.split('func Main()')[0]
    elif slug == 'visual-basic':
        starter = text.split('Module Program')[0]
    else:
        starter = text.split('function Show-GooApp')[0]
    (output / 'playground' / (slug + '.txt')).write_text(starter.rstrip() + '\n')
    if slug == 'powershell':
        command = 'dotnet build\npwsh -NoProfile -File Start.ps1'
        needs = '.NET 10 and PowerShell 7.6'
    else:
        command = 'dotnet run'
        needs = '.NET 11 SDK and .NET 10 runtime' if slug == 'gsharp' else '.NET 10'
    playground = f' · <a href="../playground/?lang={slug}">Edit in playground</a>'
    body = f'''<p><a href="{slug}.zip" download>Download project</a> · <a href="../docs/{slug}.html">{language} guide</a>{playground}</p>
{preview}
<h2 id="run">Run locally</h2>
<p>Install {needs} and check the <a href="../docs/requirements.html">requirements</a>. Extract the project and run these commands in its folder.</p>
<pre><code class="language-sh">{command}</code></pre>
<h2 id="source">{filename}</h2>
<pre><code class="language-{slug}">{html.escape(text, quote=False)}</code></pre>'''
    current = f'href="{slug}.html"'
    doc = page.replace(current, current+' aria-current="page"').replace('{{title}}', f'{language} counter')
    (folder / (slug + '.html')).write_text(doc.replace('{{content}}', body))
