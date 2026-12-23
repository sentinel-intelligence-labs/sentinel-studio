$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
New-Item -ItemType Directory -Path dist -Force | Out-Null
$common = @('server.js','scripts/studio-cli.cjs','README.md','docs/Studio-guide.md','docs/Template-review.md','docs/Product-review.md','docs/Customer-review.md','examples/Studio-Guide.json','studio.config.example.json','LICENSE','NOTICE','docs/Editions.md')
$runtime = '.pilot-build/node-v24.24.0-win-x64'
$nodeZip = '.pilot-build/node.zip'
$checksum = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
if (!(Test-Path -LiteralPath '.pilot-build')) { New-Item -ItemType Directory -Path '.pilot-build' | Out-Null }
if (!(Test-Path -LiteralPath $nodeZip)) {
  Invoke-WebRequest -Uri 'https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip' -OutFile $nodeZip
}
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $nodeZip).Hash -ne $checksum) { throw 'Node archive checksum mismatch.' }
tar.exe -xf $nodeZip -C .pilot-build node-v24.24.0-win-x64/node.exe node-v24.24.0-win-x64/LICENSE
if ($LASTEXITCODE) { throw 'Node extraction failed' }
foreach ($edition in 'Windows-x64','Team') {
  # The team edition is Sentinel Studio Pro, a separate private repository checked out in the pro folder.
  if ($edition -eq 'Team' -and -not (Test-Path -LiteralPath 'pro/team.js')) { Write-Host 'Skipping the team edition: Sentinel Studio Pro is not in the pro folder.'; continue }
  $folder=Join-Path '.pilot-build' ([guid]::NewGuid().ToString())
  New-Item -ItemType Directory -Path $folder | Out-Null
  # Both editions take the whole backend folder, so a new backend module needs no change here.
  # server.js chooses the desktop or team behaviour; desktop-only modules stay unused on the team server.
  $files=$common+@(Get-ChildItem -LiteralPath 'backend' -File | ForEach-Object { "backend/$($_.Name)" })
  if ($edition -eq 'Windows-x64') {
    $files+=@('docs/START HERE.txt','scripts/Start Sentinel Studio.cmd')
    $bin=New-Item -ItemType Directory -Path (Join-Path $folder 'runtime')
    Copy-Item -LiteralPath "$runtime/node.exe","$runtime/LICENSE" -Destination $bin.FullName
  } else {
    $pro=New-Item -ItemType Directory -Path (Join-Path $folder 'pro')
    Get-ChildItem -LiteralPath 'pro' -File | Where-Object { $_.Extension -in '.js','.cjs','.md' } | Copy-Item -Destination $pro.FullName
  }
  New-Item -ItemType Directory -Path (Join-Path $folder 'backend') | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $folder 'scripts') | Out-Null
  # The whole web folder: pages, scripts, tool modules and vendor files. local-chat.html serves local deployments,
  # which only the desktop edition has.
  Copy-Item -LiteralPath 'web' -Destination $folder -Recurse
  if ($edition -ne 'Windows-x64') { Remove-Item -LiteralPath (Join-Path $folder 'web/local-chat.html') }
  foreach ($file in $files) {
    if ($file -like 'backend/*') { Copy-Item -LiteralPath $file -Destination (Join-Path $folder 'backend') }
    elseif ($file -eq 'scripts/studio-cli.cjs') { Copy-Item -LiteralPath $file -Destination (Join-Path $folder 'scripts') }
    else { Copy-Item -LiteralPath $file -Destination $folder }
  }
  # The packaged guides sit beside the README.
  $readme = Join-Path $folder 'README.md'
  [IO.File]::WriteAllText($readme, [IO.File]::ReadAllText($readme).Replace('(docs/Studio-guide.md','(Studio-guide.md'))
  $zip="dist/Sentinel-Studio-$edition-pilot.zip"
  tar.exe -a -cf $zip -C $folder .
  if ($LASTEXITCODE) { throw "Could not package $edition" }
  Get-FileHash -LiteralPath $zip
}
