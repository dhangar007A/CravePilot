param([ValidateSet('start','stop')][string]$Action = 'start')
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $bin = '.local/node_modules/@embedded-postgres/windows-x64/native/bin'
    $data = '.local/pgdata'
    if ($Action -eq 'stop') {
        & "$bin/pg_ctl.exe" -D $data -m fast -w stop
        if ($LASTEXITCODE) { throw 'Could not stop PostgreSQL' }
        return
    }
    if (!(Test-Path "$bin/pg_ctl.exe")) {
        npm.cmd install --prefix .local --no-save --ignore-scripts --no-audit --no-fund @embedded-postgres/windows-x64@17.12.0-beta.19
        if ($LASTEXITCODE) { throw 'PostgreSQL download failed' }
    }
    if (!(Test-Path "$data/PG_VERSION")) {
        if (Test-Path .env) { throw 'Existing .env detected. Configure your own PostgreSQL connection instead.' }
        $bytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        $rng.GetBytes($bytes)
        $rng.Dispose()
        $password = [BitConverter]::ToString($bytes).Replace('-', '')
        $password | Set-Content -Encoding ascii -Path .local/init-password
        try {
            & "$bin/initdb.exe" -D $data -U cravepilot --encoding=UTF8 --locale=C --auth=scram-sha-256 --pwfile=.local/init-password
            if ($LASTEXITCODE) { throw 'PostgreSQL initialization failed' }
        } finally {
            Remove-Item -LiteralPath .local/init-password
        }
        $url = "postgresql://cravepilot:$password@127.0.0.1:55432"
        @("DATABASE_URL=$url/postgres","TEST_DATABASE_URL=$url/cravepilot_test","PORT=3000") | Set-Content -Encoding ascii -Path .env
    }
    & "$bin/pg_ctl.exe" -D $data status
    if ($LASTEXITCODE) {
        & "$bin/pg_ctl.exe" -D $data -l .local/postgres.log -o "-p 55432 -h 127.0.0.1" -w start
        if ($LASTEXITCODE) { throw 'Could not start PostgreSQL. See .local/postgres.log' }
    }
    node --env-file=.env scripts/local-test-db.mjs
    if ($LASTEXITCODE) { throw 'Test database setup failed' }
} finally {
    Pop-Location
}
