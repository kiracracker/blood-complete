"""Build an offline VSIX and a source archive using Python 3, without npm."""
import json
from pathlib import Path
import sys
from zipfile import ZipFile, ZIP_DEFLATED
from xml.sax.saxutils import escape
from xml.etree import ElementTree as ET

root = Path(__file__).resolve().parent
out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / 'dist'
out.mkdir(parents=True, exist_ok=True)
p = json.loads((root / 'package.json').read_text(encoding='utf-8'))
name, version = p['name'], p['version']
basename = name + '-' + version
manifest = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="{name}" Version="{version}" Publisher="{p['publisher']}" />
    <DisplayName>{escape(p['displayName'])}</DisplayName>
    <Description xml:space="preserve">{escape(p['description'])}</Description>
    <Tags>{','.join(p['keywords'])},__ext_blood</Tags>
    <Categories>{','.join(p['categories'])}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="{escape(p['repository']['url'])}" />
      <Property Id="Microsoft.VisualStudio.Services.Links.GitHub" Value="{escape(p['repository']['url'])}" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Support" Value="{escape(p['bugs']['url'])}" />
      <Property Id="Microsoft.VisualStudio.Services.Content.Pricing" Value="Free" />
      <Property Id="Microsoft.VisualStudio.Services.Branding.Color" Value="{p['galleryBanner']['color']}" />
      <Property Id="Microsoft.VisualStudio.Services.Branding.Theme" Value="{p['galleryBanner']['theme']}" />
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{p['engines']['vscode']}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
      <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true" />
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/icon.png</Icon>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/icon.png" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
  </Assets>
</PackageManifest>"""
types = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json" />
  <Default Extension="js" ContentType="application/javascript" />
  <Default Extension="vsixmanifest" ContentType="text/xml" />
  <Default Extension="md" ContentType="text/markdown" />
  <Default Extension="txt" ContentType="text/plain" />
  <Default Extension="blood" ContentType="text/plain" />
  <Default Extension="svg" ContentType="image/svg+xml" />
  <Default Extension="png" ContentType="image/png" />
</Types>"""
for data in (manifest, types):
    ET.fromstring(data)
files = ['package.json','README.md','CHANGELOG.md','LICENSE.txt','BLOOD-LICENSE.txt','snippets.json','icon.png','blood.svg',
         'toolchain.js','start.js','welcome.js','siblings.js','format.js','server.js','rpc.js','tasks.js','runner.js','bindings.js','native.js','winlibs.js','impact.js','issues.js','symbols.js','explorer.js','help.js','catalog.js','context.js','extension.js','stdlib.json',
         'model.js','editor.js','language-configuration.json','blood.tmLanguage.json',
         'playground.blood']
vsix = out / (basename + '.vsix')
with ZipFile(vsix, 'w', ZIP_DEFLATED, compresslevel=9) as z:
    z.writestr('[Content_Types].xml', types)
    z.writestr('extension.vsixmanifest', manifest)
    for rel in files:
        z.write(root / rel, 'extension/' + rel)
source = out / (basename + '-source.zip')
with ZipFile(source, 'w', ZIP_DEFLATED, compresslevel=9) as z:
    extras = ['start.test.js','workflow.test.js','features.test.js','runner.test.js','server.test.js','tools.test.js','adapter.test.js','core.test.js','model.test.js','check-examples.js','check-grammar.js',
              'host-package.json','host-test.js','index-stdlib.js','package.py']
    for rel in files + extras + ['blood-complete-4.png', 'blood-complete-4.gif', 'blood-complete-4.mp4', 'preview.png', 'demo.gif', 'blood-complete-demo.mp4', '.gitignore', '.vscodeignore']:
        z.write(root / rel, name + '/' + rel)
for f in (vsix,source):
    with ZipFile(f) as z:
        assert z.testzip() is None
        print(f.name, f.stat().st_size, 'bytes', len(z.namelist()), 'entries')
