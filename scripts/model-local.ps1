param([ValidateSet('start','stop','download')][string]$Action = 'start')
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $dir = Join-Path (Get-Location) '.local\genie-model'
    $runtime = Join-Path $dir 'b13645'
    $model = Join-Path $dir 'Qwen3-0.6B-Q8_0.gguf'
    $archive = Join-Path $dir 'runtime.zip'
    $pidPath = Join-Path $dir 'server.pid'
    $health = 'http://127.0.0.1:18083/health'
    if (Test-Path -LiteralPath $pidPath) {
        $previous = Get-Process -Id (Get-Content -LiteralPath $pidPath) -ErrorAction SilentlyContinue
        if ($previous -and $previous.Path -and $previous.Path.StartsWith("$runtime\", [StringComparison]::OrdinalIgnoreCase) -and $previous.Name -eq 'llama-server') {
            if ($Action -eq 'stop') { Stop-Process -Id $previous.Id }
            else { Invoke-RestMethod $health }
            return
        }
    }
    if ($Action -eq 'stop') { return }
    New-Item -Type Directory -Force -Path $dir | Out-Null
    function Get-VerifiedGenieFile($Path, $Url, $Sha256) {
        if (!(Test-Path -LiteralPath $Path)) {
            # Each retry resumes from the last byte written. Never run an unverified partial download.
            for ($attempt = 0; $attempt -lt 3; $attempt++) {
                curl.exe --fail --silent --show-error --location --continue-at - --connect-timeout 30 --speed-limit 1024 --speed-time 120 --output "$Path.part" $Url
                if ($LASTEXITCODE -eq 0) { break }
                if ($attempt -eq 2) { throw 'Download interrupted. Run the same command to resume.' }
                Start-Sleep -Seconds 3
            }
            if ((Get-FileHash -LiteralPath "$Path.part").Hash -ne $Sha256) { throw 'Unexpected download digest' }
            Move-Item -LiteralPath "$Path.part" -Destination $Path
        }
        if ((Get-FileHash -LiteralPath $Path).Hash -ne $Sha256) { throw 'Local file digest differs from release' }
    }
    Get-VerifiedGenieFile $archive 'https://github.com/ggml-org/llama.cpp/releases/download/b13645/llama-b13645-bin-win-cpu-x64.zip' '6445cb7fa04b6ecb5011a8bd2496a8b7bf9aa6d315920fdc7a3c08e4f729a147'
    if (!(Test-Path -LiteralPath $runtime)) { Expand-Archive -LiteralPath $archive -DestinationPath $runtime }
    $binary = Get-ChildItem -LiteralPath $runtime -Filter llama-server.exe -Recurse | Select-Object -First 1
    if (!$binary) { throw 'llama-server.exe missing' }
    Get-VerifiedGenieFile $model 'https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/23749fefcc72300e3a2ad315e1317431b06b590a/Qwen3-0.6B-Q8_0.gguf' '9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031'
    if ($Action -eq 'download') { Write-Output 'Verified runtime and model'; return }
    $arguments = @('-m','Qwen3-0.6B-Q8_0.gguf','--alias','genie-qwen','--host','127.0.0.1','--port','18083','-t','4','-c','2048','--parallel','1','--jinja','--reasoning','off')
    $proc = Start-Process -FilePath $binary.FullName -WorkingDirectory $dir -ArgumentList $arguments -PassThru -WindowStyle Hidden -RedirectStandardOutput "$dir\stdout.log" -RedirectStandardError "$dir\stderr.log"
    $proc.Id | Set-Content -LiteralPath $pidPath
    for ($i=0; $i -lt 45; $i++) {
        Start-Sleep -Seconds 1
        if ($proc.HasExited) { break }
        try { if ((Invoke-RestMethod $health -TimeoutSec 2).status -eq 'ok') { Write-Output 'Genie model ready at 127.0.0.1:18083'; return } } catch {}
    }
    throw "Model not ready. Check $dir\stderr.log"
} finally { Pop-Location }
