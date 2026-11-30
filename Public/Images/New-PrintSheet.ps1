<#
.SYNOPSIS
    Lays images out on Letter sheets for printing and cutting.

.DESCRIPTION
    Portraits go six per sheet, 3.25" squares in a 2x3 grid; large images
    (locations, maps) get a sheet of their own, 7.5" on the long side.
    Every image has a dashed cut line around it. Non-square images keep
    their proportions inside the box. The PDF is printed by headless Edge
    from a temporary HTML page, the same way as the level-up handouts.

    The grid is 3.25" on purpose: at 3.5" three rows take exactly 11" and
    the bottom row slides onto the next sheet.

    With -Session the images come from the "# Распечатать" section of a
    session note: wiki links to png, jpg, jpeg or webp, resolved by file
    name across the vault the way Obsidian does. Images under _img\locations
    or _img\maps are printed large; the alias "крупно" or "мелко" in the
    link ([[x.png|крупно]]) overrides that. The PDF goes to
    <vault>\_img\print\<session name>.pdf and a link to it is added as the
    first item of the section, unless it is already there. The image links
    stay, so the command can be rerun after the list changes.

.PARAMETER Session
    Session note with a "# Распечатать" section.

.PARAMETER Path
    Image files to print, when there is no session note.

.PARAMETER Large
    Images from -Path to print large, each on its own sheet.

.PARAMETER OutFile
    Where to write the PDF. Required with -Path; with -Session defaults to
    <vault>\_img\print\<session name>.pdf.

.EXAMPLE
    New-PrintSheet -Session 'C:\vaults\Рудники Фанделвера\Adventure\Sessions\26-12-05 Замок Скальной Пасти.md'

.EXAMPLE
    New-PrintSheet -Path .\a.png, .\b.png -Large .\map.png -OutFile .\cut.pdf
#>
function New-PrintSheet
{
    [CmdletBinding(DefaultParameterSetName = 'Session')]
    param(
        [Parameter(Mandatory, Position = 0, ParameterSetName = 'Session')]
        [string] $Session,
        [Parameter(Mandatory, ParameterSetName = 'Path')]
        [string[]] $Path,
        [Parameter(ParameterSetName = 'Path')]
        [string[]] $Large = @(),
        [Parameter(ParameterSetName = 'Session')]
        [Parameter(Mandatory, ParameterSetName = 'Path')]
        [string] $OutFile
    )

    $heading = '# Распечатать'
    $small = [Collections.Generic.List[string]]::new()
    $big = [Collections.Generic.List[string]]::new()

    if( $PSCmdlet.ParameterSetName -eq 'Session' )
    {
        $Session = (Resolve-Path -LiteralPath $Session -ErrorAction Stop).ProviderPath
        $vault = Split-Path $Session
        while( $vault -and -not (Test-Path -LiteralPath (Join-Path $vault '.obsidian')) ) { $vault = Split-Path $vault }
        if( -not $vault ) { throw "Не нашла волт Обсидиана над $Session" }

        $text = [IO.File]::ReadAllText($Session)
        $nl = if( $text.Contains("`r`n") ) { "`r`n" } else { "`n" }
        $lines = $text -split '\r?\n'
        $start = [array]::IndexOf($lines, $heading)
        if( $start -lt 0 ) { throw "В $Session нет раздела '$heading'" }
        $end = $start + 1
        while( $end -lt $lines.Count -and $lines[$end] -notmatch '^#{1,6} ' ) { $end++ }

        $section = if( $end -gt $start + 1 ) { $lines[($start + 1)..($end - 1)] } else { @() }
        $links = foreach( $line in $section )
        {
            foreach( $m in [regex]::Matches($line, '!?\[\[([^\]|#]+\.(?:png|jpe?g|webp))(?:\|([^\]]*))?\]\]', 'IgnoreCase') )
            {
                [pscustomobject]@{ Target = $m.Groups[1].Value.Trim(); Alias = $m.Groups[2].Value.Trim() }
            }
        }
        if( -not $links ) { throw "В разделе '$heading' нет ссылок на картинки" }

        $index = @{}
        Get-ChildItem -LiteralPath $vault -Recurse -File -Include *.png, *.jpg, *.jpeg, *.webp |
            Where-Object { $_.FullName -notmatch '\\\.(git|obsidian|trash)\\' } |
            ForEach-Object { if( -not $index.ContainsKey($_.Name) ) { $index[$_.Name] = $_.FullName } }

        $missing = @()
        foreach( $link in $links )
        {
            $direct = Join-Path $vault $link.Target
            $file = if( Test-Path -LiteralPath $direct ) { $direct } else { $index[(Split-Path $link.Target -Leaf)] }
            if( -not $file ) { $missing += $link.Target; continue }

            $isBig = $file -match '\\_img\\(locations|maps)\\'
            if( $link.Alias -eq 'крупно' ) { $isBig = $true }
            if( $link.Alias -eq 'мелко' ) { $isBig = $false }
            if( $isBig ) { $big.Add($file) } else { $small.Add($file) }
        }
        if( $missing ) { throw "Не нашла в волте: $($missing -join ', ')" }

        if( -not $OutFile )
        {
            $OutFile = Join-Path $vault "_img\print\$([IO.Path]::GetFileNameWithoutExtension($Session)).pdf"
        }
    }
    else
    {
        foreach( $p in $Path ) { $small.Add((Resolve-Path -LiteralPath $p -ErrorAction Stop).ProviderPath) }
        foreach( $p in $Large ) { $big.Add((Resolve-Path -LiteralPath $p -ErrorAction Stop).ProviderPath) }
    }

    $OutFile = [IO.Path]::GetFullPath($OutFile, (Get-Location).ProviderPath)
    New-Item -ItemType Directory -Force -Path (Split-Path $OutFile) | Out-Null

    $img = { param($f) '<img src="' + ([uri] $f).AbsoluteUri + '">' }
    $pages = [Collections.Generic.List[string]]::new()
    for( $i = 0; $i -lt $small.Count; $i += 6 )
    {
        $cells = $small[$i..([Math]::Min($i + 5, $small.Count - 1))] | ForEach-Object { '<div class="c">' + (& $img $_) + '</div>' }
        $pages.Add('<div class="page"><div class="grid">' + ($cells -join '') + '</div></div>')
    }
    foreach( $f in $big ) { $pages.Add('<div class="page"><div class="big">' + (& $img $f) + '</div></div>') }

    $html = @'
<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: letter; margin: 0; }
body { margin: 0; }
.page { width: 8.5in; height: 11in; display: flex; align-items: center; justify-content: center; break-after: page; }
.page:last-child { break-after: auto; }
.grid { display: grid; grid-template-columns: repeat(2, 3.25in); grid-auto-rows: 3.25in; gap: 0.25in; }
.c { display: flex; align-items: center; justify-content: center; }
.c img { max-width: 3.25in; max-height: 3.25in; }
.big { display: flex; align-items: center; justify-content: center; width: 7.5in; height: 10in; }
.big img { max-width: 7.5in; max-height: 7.5in; }
img { display: block; outline: 1px dashed #999; outline-offset: 0.06in; }
</style></head><body>
'@ + ($pages -join "`n") + "`n</body></html>`n"

    $tmp = Join-Path ([IO.Path]::GetTempPath()) "print-sheet-$([guid]::NewGuid().ToString('N')).html"
    [IO.File]::WriteAllText($tmp, $html, [Text.UTF8Encoding]::new($false))
    try
    {
        $edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
                  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
            Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
        if( -not $edge ) { throw 'Не нашла Microsoft Edge' }
        if( Test-Path -LiteralPath $OutFile ) { Remove-Item -LiteralPath $OutFile }
        & $edge --headless --disable-gpu --no-pdf-header-footer --virtual-time-budget=10000 `
            "--print-to-pdf=$OutFile" ([uri] $tmp).AbsoluteUri 2>&1 | Out-Null
        if( -not (Test-Path -LiteralPath $OutFile) ) { throw "Edge не записал $OutFile" }
    }
    finally
    {
        Remove-Item -LiteralPath $tmp -ErrorAction SilentlyContinue
    }

    $printed = [regex]::Matches([IO.File]::ReadAllText($OutFile, [Text.Encoding]::Latin1), '/Type\s*/Page[^s]').Count
    if( $printed -ne $pages.Count ) { Write-Warning "Листов в PDF $printed, а должно быть $($pages.Count): что-то уехало на лишний лист" }

    if( $PSCmdlet.ParameterSetName -eq 'Session' )
    {
        $pdfLink = "- [[$(Split-Path $OutFile -Leaf)]]"
        if( $section -notcontains $pdfLink )
        {
            $rest = if( $start + 1 -lt $lines.Count ) { $lines[($start + 1)..($lines.Count - 1)] } else { @() }
            $lines = @($lines[0..$start]) + $pdfLink + @($rest)
            [IO.File]::WriteAllText($Session, ($lines -join $nl), [Text.UTF8Encoding]::new($false))
        }
    }

    [pscustomobject]@{ Pdf = $OutFile; Sheets = $printed; Small = $small.Count; Large = $big.Count }
}
