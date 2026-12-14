-- Bertfinity Fotobrücke: angepasste Fassung des Lightroom-Plugins aus lightroom-mcp
-- (Marcin Skalski, MIT, Stand dd61abf / 0.27.0). Änderungen siehe AENDERUNGEN.txt.
-- Eigener Name und eigene Kennung: Kein Adobe-Produktname im Namen (Adobe Developer Terms 8.2(D)).
return {
    LrSdkVersion = 8.0,
    LrSdkMinimumVersion = 8.0,

    LrToolkitIdentifier = 'com.bertfinity.lrbridge',
    LrPluginName = "Bertfinity Fotobrücke",

    LrPluginInfoUrl = "https://github.com/roberthinterberger-art/bertfinity",

    VERSION = { major=0, minor=27, revision=0, build=1 },

    LrPluginInfoProvider = 'PluginInfoProvider.lua',
    LrInitPlugin = 'PluginInit.lua',
    LrMetadataProvider = 'AiMetadataDefinition.lua',
    -- LrForceInitPlugin forces eager load on Lr launch, but ONLY if the
    -- plugin also exposes at least one menu item — see LrLibraryMenuItems
    -- below. Adobe's own remote_control_socket sample uses this pattern.
    LrForceInitPlugin = true,
    LrShutdownApp = 'PluginShutdown.lua',

    LrLibraryMenuItems = {
        {
            title = "Bertfinity Fotobrücke – Status",
            file = "MenuShowStatus.lua",
        },
    },
}
