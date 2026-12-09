@{
    RootModule        = 'Roll.psm1'
    ModuleVersion      = '1.0.0'
    FormatsToProcess   = @('Roll.Format.ps1xml')
    GUID               = '666b37cf-008f-44e2-b29d-33c8a29ac377'
    Author             = 'FallenGameR'
    Description        = 'Tabletop RPG vault toolkit: music library and ' +
                          'Winamp playlists, voice dictation, dice rolls, ' +
                          'PNG prompts and icons, Copilot control panel and ' +
                          'text-edit canvas, ' +
                          'file transfer to reMarkable via RCU, ' +
                          'PDF adventures to Obsidian markdown, ' +
                          'our Obsidian plugins and CSS snippets with an installer. ' +
                          'Standalone scripts for maps, players, audio and ' +
                          'vault checks live in Tools.'
    PowerShellVersion  = '5.1'
    FunctionsToExport  = @(
        'Save-YouTubePlaylist',
        'Update-MusicLibrary',
        'Resize-MusicThumbnail',
        'Split-YouTubeVideoByChapter',
        'Get-Track',
        'Set-Track',
        'Set-TrackText',
        'Export-Track',
        'Import-Track',
        'Export-Playlist',
        'Import-WinampPlaylist',
        'Sync-WinampPlaylist',
        'Start-WinampPlaylist',
        'Get-PngPrompt',
        'New-PrintSheet',
        'Get-ExeIcon',
        'Invoke-DiceRoll',
        'Install-Dictation',
        'Start-Dictation',
        'Stop-Dictation',
        'Get-Dictation',
        'Enable-DictationStartup',
        'Disable-DictationStartup',
        'Install-RollPanel',
        'Send-Remarkable',
        'Get-RemarkableDocument',
        'Get-RemarkableCollection',
        'Open-Remarkable',
        'Get-RemarkableConnection',
        'Set-RemarkableConnection',
        'New-RemarkableCollection',
        'Convert-PdfToMarkdown',
        'Get-ObsidianKit',
        'Install-ObsidianKit'
    )
    AliasesToExport    = @('roll')
    CmdletsToExport    = @()
    VariablesToExport  = @()
}
