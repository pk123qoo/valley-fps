# Rebuilds every map asset with Blender. Usage: powershell -ExecutionPolicy Bypass -File tools\build-map.ps1 [-Quality low]
param([ValidateSet('low','high')][string]$Quality = 'high', [string]$Blender = 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe')
$dir = Join-Path $PSScriptRoot 'blender'
function Invoke-Stage { & $Blender -b --factory-startup --python-exit-code 1 -P (Join-Path $dir $args[0]) -- $args[1..9]; if ($LASTEXITCODE) { throw "Blender stage failed: $args" } }
Invoke-Stage textures.py $Quality
Invoke-Stage assets.py
Invoke-Stage tachi.py
Invoke-Stage hand.py
foreach ($job in 'sky', 'terrain', 'structures', 'cars', 'impostors') { Invoke-Stage bake.py $job $Quality }
