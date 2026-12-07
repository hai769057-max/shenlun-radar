$ErrorActionPreference = "Stop"

$Root = "C:\Users\gm\.gemini\antigravity\scratch\shenlun-radar"
$Proj = Join-Path $Root "android-standalone"
$Build = Join-Path $Proj "build"
$Dist = Join-Path $Root "dist"
$Sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$BuildTools = Join-Path $Sdk "build-tools\34.0.0"
$AndroidJar = Join-Path $Sdk "platforms\android-34\android.jar"

$JdkBin = (Get-ChildItem "C:\Users\gm\.gemini\antigravity\brain\e814b641-91c6-4cd6-ab77-83979ea91e44\scratch\jdk17" -Filter "javac.exe" -Recurse | Select-Object -First 1).DirectoryName
$JdkHome = Split-Path $JdkBin -Parent
$env:JAVA_HOME = $JdkHome
$env:PATH = "$JdkBin;$BuildTools;$env:PATH"

Write-Output "Using JAVA_HOME: $JdkHome"
Write-Output "Using BuildTools: $BuildTools"

# 1. Refresh standalone web assets
Set-Location $Root
node scripts/build-android-assets.js
if ($LASTEXITCODE -ne 0) { throw "Asset build failed" }

# 2. Clean build dirs
if (Test-Path $Build) { Remove-Item $Build -Recurse -Force }
New-Item -ItemType Directory -Force -Path "$Build\compiled_res", "$Build\gen", "$Build\classes", "$Build\dex", $Dist | Out-Null

# 3. Compile Android resources with aapt2
& "$BuildTools\aapt2.exe" compile --dir "$Proj\res" -o "$Build\compiled_res\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

# 4. Link resources + assets into base APK and generate R.java
& "$BuildTools\aapt2.exe" link `
  -I $AndroidJar `
  --manifest "$Proj\AndroidManifest.xml" `
  -A "$Proj\assets" `
  --java "$Build\gen" `
  -o "$Build\app-unaligned.apk" `
  "$Build\compiled_res\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

# 5. Compile Java sources (target Java 11 bytecode for Android D8)
$JavaFiles = @(
  "$Build\gen\com\shenlunradar\app\R.java",
  "$Proj\src\com\shenlunradar\app\MainActivity.java"
)
& "$JdkBin\javac.exe" -encoding UTF-8 --release 11 -classpath $AndroidJar -d "$Build\classes" @JavaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

# 6. Convert .class to classes.dex with D8
$ClassFiles = Get-ChildItem "$Build\classes" -Filter "*.class" -Recurse | ForEach-Object { $_.FullName }
& "$BuildTools\d8.bat" --min-api 24 --lib $AndroidJar --output "$Build\dex" @ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

# 7. Package classes.dex into APK using jar
Copy-Item "$Build\dex\classes.dex" "$Build\classes.dex" -Force
Push-Location $Build
& "$JdkBin\jar.exe" -uf "$Build\app-unaligned.apk" "classes.dex"
Pop-Location
if ($LASTEXITCODE -ne 0) { throw "jar add dex failed" }

# 8. Zipalign APK
& "$BuildTools\zipalign.exe" -f -p 4 "$Build\app-unaligned.apk" "$Build\app-aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

# 9. Generate signing keystore if missing
$Keystore = Join-Path $Proj "shenlun-release.jks"
if (-not (Test-Path $Keystore)) {
  & "$JdkBin\keytool.exe" -genkeypair -v `
    -keystore $Keystore `
    -alias shenlun `
    -keyalg RSA -keysize 2048 -validity 10000 `
    -storepass shenlun2027 -keypass shenlun2027 `
    -dname "CN=ShenlunRadar, OU=Study, O=Shenlun, L=Zhengzhou, ST=Henan, C=CN"
  if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

# 10. Sign APK with apksigner
$FinalApk = Join-Path $Dist "ShenlunRadar.apk"
& "$BuildTools\apksigner.bat" sign `
  --ks $Keystore `
  --ks-key-alias shenlun `
  --ks-pass pass:shenlun2027 `
  --key-pass pass:shenlun2027 `
  --out $FinalApk `
  "$Build\app-aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

# 11. Verify APK signature
& "$BuildTools\apksigner.bat" verify --print-certs $FinalApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

$Info = Get-Item $FinalApk
Write-Output "SUCCESS! Built & signed APK: $($Info.FullName) ($($Info.Length) bytes)"
