# Prints one JSON line each time the track that Windows reports as playing changes:
# { title, artist, album, app, thumb (the cover picture, base64) }
# It only reads what Windows already shows in its media controls. Nothing is sent anywhere.
# -Once prints the current track and exits (used for testing).
param([switch]$Once, [string]$Lease = '', [string]$LeaseId = '', [int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$last = ''
while ($true) {
	try {
		$s = $null
		# The one that is actually playing, Spotify first. If nothing is playing, the last one is kept and reported as paused.
		$playing = $false
		try {
			$all = @($mgr.GetSessions()); $on = @($all | Where-Object { $_.GetPlaybackInfo().PlaybackStatus -eq 'Playing' })
			if ($on.Count) { $playing = $true; $s = $on | Where-Object { $_.SourceAppUserModelId -match 'Spotify' } | Select-Object -First 1; if (-not $s) { $s = $on[0] } }
			else { $s = $all | Where-Object { $_.SourceAppUserModelId -match 'Spotify' } | Select-Object -First 1 }
		} catch {}
		if (-not $s) { $s = $mgr.GetCurrentSession() }
		if ($s) {
			$p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
			$key = "$($p.Title)|$($p.Artist)|$($p.AlbumTitle)"
			if ($key -ne $last) {
				$thumb = ''
				if ($p.Thumbnail) {
					$st = Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
					# PowerShell sees the stream as a bare COM object, so the conversion is called through reflection
					$net = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [type[]]@([Windows.Storage.Streams.IInputStream])).Invoke($null, @($st))
					$ms = New-Object System.IO.MemoryStream; $net.CopyTo($ms); $b = $ms.ToArray()
					$thumb = [Convert]::ToBase64String($b)
				}
				$dur = 0; $pos = 0
				try { $tl = $s.GetTimelineProperties(); $dur = [math]::Round(($tl.EndTime - $tl.StartTime).TotalSeconds, 1); $pos = [math]::Round(($tl.Position - $tl.StartTime).TotalSeconds, 1) } catch {}
				$o = @{ title = $p.Title; artist = $p.Artist; album = $p.AlbumTitle; app = $s.SourceAppUserModelId; thumb = $thumb; dur = $dur; pos = $pos } | ConvertTo-Json -Compress
				[Console]::Out.WriteLine($o); [Console]::Out.Flush(); $last = $key
			}
			# where in the track it is, about once a second
			try {
				$tl = $s.GetTimelineProperties(); $pos = ($tl.Position - $tl.StartTime).TotalSeconds
				if ($playing) { $pos += ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalSeconds }
				[Console]::Out.WriteLine('{"tick":1,"pos":' + ([math]::Round($pos, 2)).ToString([Globalization.CultureInfo]::InvariantCulture) + ',"playing":' + $(if ($playing) { 'true' } else { 'false' }) + '}'); [Console]::Out.Flush()
			} catch {}
		} elseif ($last -ne '') { [Console]::Out.WriteLine('{"title":"","artist":"","album":"","app":"","thumb":""}'); [Console]::Out.Flush(); $last = '' }
	} catch { if ($Once) { [Console]::Error.WriteLine($_.Exception.Message) } }
	if ($Once) { break }
	# stop when a newer one has taken over, or when the program that started this is gone
	if ($Lease -and (Test-Path $Lease) -and ((Get-Content $Lease -Raw).Trim() -ne $LeaseId)) { break }
	if ($ParentPid -gt 0 -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
	Start-Sleep -Seconds 1
}
