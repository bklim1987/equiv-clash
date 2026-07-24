$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$template = Get-Content -Raw (Join-Path $root 'src/index.html')
$css = Get-Content -Raw (Join-Path $root 'src/styles.css')
$annotation = Get-Content -Raw (Join-Path $root 'src/annotation-controller.js')
$js = Get-Content -Raw (Join-Path $root 'src/app.js')
$output = $template.
  Replace('/*__INLINE_CSS__*/', $css).
  Replace('/*__INLINE_ANNOTATION__*/', $annotation).
  Replace('/*__INLINE_JS__*/', $js)
$dist = Join-Path $root 'dist'
$classroomName = '等值交易战-先备教学.html'
New-Item -ItemType Directory -Force $dist | Out-Null
Set-Content -Path (Join-Path $dist $classroomName) -Value $output -Encoding utf8 -NoNewline
Set-Content -Path (Join-Path $root $classroomName) -Value $output -Encoding utf8 -NoNewline
Write-Output "Built dist/$classroomName and learning/$classroomName."
