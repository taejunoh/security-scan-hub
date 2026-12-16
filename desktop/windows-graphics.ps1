# Windows PowerShell 5.1. Observe only the test executable, including Chromium
# children. Never inject a DLL or override the application's loader settings.
$ErrorActionPreference = 'Stop'
$systemDll = Join-Path ([Environment]::SystemDirectory) 'd3dcompiler_47.dll'
$primary = [int]$env:HUB_GRAPHICS_PID
$observed = @{}
$loaded = @{}
for ($i = 0; $i -lt 60; $i++) {
  $running = $false
  foreach ($p in (Get-Process -Name 'Sec Hub' -ErrorAction SilentlyContinue)) {
    try {
      if ($p.Path -ine $env:HUB_GRAPHICS_EXE) { continue }
      $modules = @($p.Modules)
    } catch { continue } # Short-lived subprocesses can exit during enumeration.
    if (!$modules.Count) { continue }
    if ($p.Id -eq $primary) { $running = $true }
    $observed[$p.Id] = $true
    foreach ($module in $modules) {
      if ($module.ModuleName -ine 'd3dcompiler_47.dll') { continue }
      if ($module.FileName -ine $systemDll) { throw 'Unexpected app D3DCompiler module location' }
      $loaded[$p.Id] = $true
    }
  }
  if (!$running -and $observed.ContainsKey($primary)) { break }
  Start-Sleep -Milliseconds 150
}
if (!$observed.ContainsKey($primary)) { throw 'Could not observe the smoke app modules' }

# The Windows runner may use software rendering. Check the OS library and
# export independently, keeping this result distinct from actual app loads.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class HubCompiler {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
  public static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
  [DllImport("kernel32.dll", ExactSpelling=true, CharSet=CharSet.Ansi)]
  public static extern IntPtr GetProcAddress(IntPtr module, string name);
  [DllImport("kernel32.dll")]
  public static extern bool FreeLibrary(IntPtr module);
}
'@
$handle = [HubCompiler]::LoadLibraryEx($systemDll, [IntPtr]::Zero, 0x800)
if ($handle -eq [IntPtr]::Zero) { throw 'Cannot load System32 D3DCompiler' }
try {
  if ([HubCompiler]::GetProcAddress($handle, 'D3DCompile') -eq [IntPtr]::Zero) {
    throw 'D3DCompile export is missing'
  }
} finally { [void][HubCompiler]::FreeLibrary($handle) }
# Hosted shells can inherit a PSModulePath without the Get-FileHash module.
$sha = [System.Security.Cryptography.SHA256]::Create()
try {
  $stream = [System.IO.File]::OpenRead($systemDll)
  try { $digest = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '') }
  finally { $stream.Dispose() }
} finally { $sha.Dispose() }
[ordered]@{
  systemDll = $systemDll
  systemSha256 = $digest
  systemExport = 'D3DCompile'
  sampledProcesses = $observed.Count
  observedAppLoads = $loaded.Count
} | ConvertTo-Json -Compress
